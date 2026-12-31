/**
 * Programme guide, fetched per channel on demand and cached for a few hours (Epg.kt).
 *
 * Differences from Kotlin:
 *  - `db.withTransaction { clear; insert }` is the two steps one after the other: another screen can read
 *    between them. A channel's listings are then empty or partial for a moment, not wrong.
 *  - The XML comes in text pieces from `XtreamClient.xmltv` and the free guide's gzip file ([gunzipText]);
 *    `runBlocking` is gone because the reader is async: the rows are stored between two pieces, never in
 *    the middle of one.
 *  - Base64 is `atob` plus a UTF-8 decode (Android's `Base64.DEFAULT` skips line breaks, as `atob` does).
 */
import { ChannelCopies } from '../core/ChannelCopies'
import { GuideGenre } from '../core/GuideGenre'
import { asObj } from '../core/Json'
import { BE, BS, Regex } from '../core/Kt'
import type { ContentPrefs } from '../core/Taxonomy'
import { SportTitles } from '../core/SportTitles'
import { XmlTv, XmlTvProgramme } from '../core/XmlTv'
import { chunked, distinct, distinctBy, take } from '../kit/collections'
import { orNull } from '../kit/scope'
import { ifBlank, isBlank } from '../kit/strings'
import type { AppDatabase } from './db/AppDatabase'
import { ProgrammeEntity, type ChannelEntity, type GuideHit } from './db/Entities'
import { ExtraGuide, gunzipText } from './ExtraGuide'
import type { Prefs } from './Prefs'
import { Watching } from './Watching'
import type { XtreamClient } from './xtream/Xtream'

/** Kotlin's `Semaphore(n)`: [withPermit] waits while [n] others are inside. */
export class Semaphore {
  private free: number
  private readonly waiting: Array<() => void> = []

  constructor(n: number) {
    this.free = n
  }

  async withPermit<T>(fn: () => Promise<T>): Promise<T> {
    if (this.free > 0) this.free--
    else await new Promise<void>((resolve) => this.waiting.push(resolve))
    try {
      return await fn()
    } finally {
      const next = this.waiting.shift()
      if (next) next()
      else this.free++
    }
  }
}

/**
 * What a push-style reader (`read(onChunk)`) gives as text pieces to pull. The reader is held back until a
 * piece is taken, so the download never runs further ahead than one piece.
 */
async function* pieces(read: (onChunk: (text: string) => void | Promise<void>) => Promise<void>): AsyncGenerator<string> {
  let waiting: { text: string; release: () => void } | null = null
  let wake: (() => void) | null = null
  let finished = false
  let failure: { error: unknown } | null = null
  const poke = (): void => {
    const w = wake
    wake = null
    if (w) w()
  }
  read((text) => new Promise<void>((release) => {
    waiting = { text, release }
    poke()
  })).then(
    () => { finished = true; poke() },
    (error) => { failure = { error }; poke() },
  )
  for (;;) {
    const w = waiting as { text: string; release: () => void } | null
    if (w) {
      waiting = null
      w.release()
      yield w.text
      continue
    }
    const f = failure as { error: unknown } | null
    if (f) throw f.error
    if (finished) return
    await new Promise<void>((resolve) => { wake = resolve })
  }
}

export class Epg {
  private readonly fetchedAt = new Map<number, number>()

  /** At most two guide downloads at once: the provider throttles when a whole screen of rows asks together. */
  private readonly gate = new Semaphore(2)

  constructor(
    private readonly db: AppDatabase,
    private readonly client: XtreamClient,
    private readonly prefs: Prefs,
    private readonly extra: ExtraGuide | null = null,
  ) {}

  /** Programmes still running at [from] and after it (current one first when [from] is now). */
  async upcoming(channel: ChannelEntity, limit: number = 12, from: number = Date.now()): Promise<ProgrammeEntity[]> {
    // The guide is kept once per channel, on its first copy (see ChannelDao.gatherProgrammes), whichever
    // copy the provider has it under: the 4K / cable / other-quality ones often come without a guide id.
    const copies = await this.copiesOf(channel)
    const home = copies[0].id
    const withId = distinctBy([channel].concat(copies).filter((it) => !isBlank(it.epgId)), (it) => (it.epgId as string).toLowerCase())
    // No copy has a guide id: borrow from a channel of the same name that has one. Without such a twin, ask
    // for the channel's own listings anyway: some providers have them under the stream itself.
    if (withId.length === 0 && !(await this.db.channels().hasSource(home, ExtraGuide.SOURCE))) {
      const twin = await this.twinWithGuide(channel)
      if (twin !== null) return this.upcoming(twin, limit, from)
    }
    const now = Date.now()
    let list = await this.db.channels().programmes(home, from, limit)
    const last = this.fetchedAt.get(home) ?? 0
    const stale = list.length === 0 || (list[list.length - 1] as ProgrammeEntity).stop < now + 3 * 3600_000
    if ((stale && now - last > 30 * 60_000) || (now - last > 6 * 3600_000 && last !== 0)) {
      this.fetchedAt.set(home, now)
      // Listings from the free guide are fuller than the provider's: not replaced by them.
      if (list.length > 0 && (await this.db.channels().hasSource(home, ExtraGuide.SOURCE))) return list
      await orNull(() => this.gatherOnce())
      // A copy can have a guide id and still no listings: then the next one is asked.
      const ask = withId.length > 0 ? take(withId, 3) : [channel]
      for (const copy of ask) {
        if ((await orNull(() => this.gate.withPermit(() => this.fetch(copy.id, home)))) === true) break
      }
      list = await this.db.channels().programmes(home, from, limit)
    }
    return list
  }

  /** Every copy of [channel] in channel order: its guide is kept on the first. */
  private async copiesOf(channel: ChannelEntity): Promise<ChannelEntity[]> {
    const copies = isBlank(channel.family) ? [] : await this.db.channels().family(channel.family)
    return copies.length > 0 ? copies : [channel]
  }

  private gathering: Promise<void> | null = null

  /** Listings an older version kept on every copy, brought together before the first one is fetched on its own. */
  private gatherOnce(): Promise<void> {
    return (this.gathering ??= this.db.channels().gatherProgrammes())
  }

  /**
   * The whole guide in one go: the provider's XMLTV file, for every channel we keep, from an hour ago
   * to a day and a half ahead. This is what lets the guide be searched across channels; a provider
   * without such a file keeps working per channel as before. Returns how many programmes were stored.
   */
  /** [interruptible]: stops (with [Watching.Started]) the moment something starts playing; what came in stays. */
  async fillAll(interruptible: boolean = false): Promise<number> {
    const src = await this.prefs.sourceNow()
    if (!src.isConfigured) return 0
    await this.db.channels().gatherProgrammes()
    // Several copies of a channel (HD, 4K) share one guide: it is stored once, on the first copy, whichever
    // of them has the guide id.
    const all = await this.db.channels().all()
    const homeOf = homes(all)
    const byGuideId = new Map<string, number[]>()
    for (const it of all) {
      if (isBlank(it.epgId)) continue
      const k = (it.epgId as string).toLowerCase()
      const home = homeOf(it)
      const list = byGuideId.get(k)
      if (!list) byGuideId.set(k, [home])
      else if (list.indexOf(home) < 0) list.push(home)
    }
    // Channels the free guide covers keep its listings: the provider's are not written over them. Only while
    // those still reach well ahead: when the free guide stops coming, the provider's take over again.
    const covered = new Set(await this.db.channels().withSource(ExtraGuide.SOURCE, Date.now() + 12 * 3600_000))
    if (byGuideId.size === 0) return 0
    const from = Date.now() - 3600_000
    const to = from + 37 * 3600_000
    // Channels the provider keeps an archive of also keep what already aired: to watch back what was missed.
    const archived = new Set(all.filter((it) => it.archive).map(homeOf))
    const past = from - 7 * 86_400_000
    const store = this.store(from)
    await this.client.xmltv(src, async (read) => {
      let n = 0
      await XmlTv.read(store.flushing(pieces(read)), {
        wanted: (id) => byGuideId.has(id.toLowerCase()),
        onProgramme: (p) => {
          if (interruptible && ++n % 500 === 0) Watching.interruptIfActive()
          if (p.stop < past || p.start > to) return
          const aired = p.stop < from
          for (const id of byGuideId.get(p.channel.toLowerCase()) as number[]) {
            if (!covered.has(id) && (!aired || archived.has(id))) store.add(this.entity(id, p, 0))
          }
        },
      })
      await store.flush()
    })
    // These channels are complete now: no need to ask for them one by one for a while.
    const now = Date.now()
    store.cleared.forEach((it) => this.fetchedAt.set(it, now))
    return store.stored
  }

  /** Collects rows and writes them 2000 at a time, between two pieces of the file. */
  private store(from: number) {
    const batch: ProgrammeEntity[] = []
    const self = {
      stored: 0,
      cleared: new Set<number>(),
      add: (row: ProgrammeEntity): void => {
        batch.push(row)
      },
      flush: async (): Promise<void> => {
        if (batch.length === 0) return
        const rows = batch.splice(0, batch.length)
        // The first time a channel shows up its old listings go, so a changed schedule leaves no leftovers.
        const fresh = distinct(rows.map((it) => it.channelId)).filter((it) => {
          if (self.cleared.has(it)) return false
          self.cleared.add(it)
          return true
        })
        for (const ids of chunked(fresh, 500)) await this.db.channels().clearProgrammesAfter(ids, from)
        await this.db.channels().insertProgrammes(rows)
        self.stored += rows.length
      },
      /** Passes the pieces on, and writes what the reader collected from the last one when it asks for the next. */
      flushing: async function* (input: AsyncIterable<string>): AsyncGenerator<string> {
        for await (const text of input) {
          yield text
          if (batch.length >= 2000) await self.flush()
        }
      },
    }
    return self
  }

  private entity(channelId: number, p: XmlTvProgramme, source: number): ProgrammeEntity {
    const genres = GuideGenre.of(p.categories, p.title, p.subtitle)
    const [title, subtitle] = SportTitles.of(p.title, p.subtitle, genres, p.description, p.categories.join(' '))
    return ProgrammeEntity({
      channelId, start: p.start, stop: p.stop, title: title.substring(0, 160), description: p.description === null ? null : p.description.substring(0, 400),
      subtitle: subtitle === null ? null : subtitle.substring(0, 160),
      categories: ifBlankNull(p.categories.join('|').substring(0, 120)),
      genres,
      episode: p.episode === null ? null : p.episode.substring(0, 24), image: p.image === null ? null : p.image.substring(0, 400), year: p.year, source,
    })
  }

  /** The countries (by the code of their file) of whose channels none has listings of the free guide. */
  async withoutExtra(content: ContentPrefs): Promise<Set<string>> {
    const covered = new Set(await this.db.channels().withSource(ExtraGuide.SOURCE, Date.now()))
    const families = (await this.db.channels().all()).filter((it) => covered.has(it.id)).map((it) => ifBlank(it.family, () => ChannelCopies.family('0', it.name)))
    const without = (this.extra?.files(content) ?? []).filter((f) => !families.some((it) => it.indexOf(content.prefix(f.country) + '/') === 0))
    return new Set(without.map((it) => it.code))
  }

  /**
   * The free guide for this viewer's country over the provider's ([ExtraGuide]): for each channel it
   * knows by name, its listings replace the provider's, four days ahead. Returns how many were stored.
   * [due]: which countries to read. [onStart] and [onDone] are told of each: done is only one that came in whole.
   */
  async fillExtra(
    content: ContentPrefs, interruptible: boolean = false, due: (code: string) => boolean = () => true,
    onStart: (code: string) => Promise<void> = async () => {}, onDone: (code: string, whole: boolean) => Promise<void> = async () => {},
  ): Promise<number> {
    const guide = this.extra
    if (guide === null) return 0
    const sources = guide.files(content).filter((it) => due(it.code))
    if (sources.length === 0) return 0
    const all = await this.db.channels().all()
    if (all.length === 0) return 0
    await this.db.channels().gatherProgrammes()
    const homeOf = homes(all)
    // Our channels by country and name: "0/npo1" -> the copy of NPO 1 its guide is kept on.
    const byFamily = new Map<string, number[]>()
    for (const it of all) {
      const k = ifBlank(it.family, () => ChannelCopies.family('0', it.name))
      const home = homeOf(it)
      const list = byFamily.get(k)
      if (!list) byFamily.set(k, [home])
      else if (list.indexOf(home) < 0) list.push(home)
    }
    const from = Date.now() - 3600_000
    const to = from + 4 * 86_400_000
    const archived = new Set(all.filter((it) => it.archive).map(homeOf))
    const past = from - 7 * 86_400_000
    let stored = 0
    for (const source of sources) {
      await onStart(source.code)
      const file = await guide.fetch(source)
      if (file === null) {
        await onDone(source.code, false)
        continue
      }
      let whole = false
      const ids = new Map<string, number[]>()
      const firstOf = new Map<string, number[]>()
      const store = this.store(from)
      try {
        let n = 0
        const ours = (name: string): number[] | undefined => byFamily.get(ChannelCopies.family(content.prefix(source.country), name))
        await XmlTv.read(store.flushing(gunzipText(file.bytes)), {
          wanted: (id) => ids.has(id),
          // "NPO.1.nl" with the name "NPO 1": found among our channels by its name, else by its id.
          onChannel: (id, names) => {
            const candidates = names.concat([id.substring(0, id.lastIndexOf('.') < 0 ? id.length : id.lastIndexOf('.')).split('.').join(' ')])
            let exact: number[] | undefined
            for (const c of candidates) {
              exact = ours(c)
              if (exact !== undefined) break
            }
            if (exact !== undefined) {
              ids.set(id, exact)
              // A channel guessed earlier as this one ("ESPN" as "ESPN 1") gives way to the real one.
              for (const [gid, l] of Array.from(firstOf.entries())) {
                if (l === exact) {
                  firstOf.delete(gid)
                  ids.delete(gid)
                }
              }
            } else {
              // "ESPN" in the guide, "ESPN 1" here: a first channel the guide names without its number.
              for (const c of candidates) {
                const t = c.replace(/\s+$/, '')
                if (t.length > 0 && /[0-9]/.test(t.charAt(t.length - 1))) continue
                const l = ours(c + ' 1')
                if (l === undefined) continue
                if (!Array.from(ids.values()).some((it) => it === l)) {
                  ids.set(id, l)
                  firstOf.set(id, l)
                }
                break
              }
            }
          },
          onProgramme: (p) => {
            if (interruptible && ++n % 500 === 0) Watching.interruptIfActive()
            if (p.stop < past || p.start > to) return
            const aired = p.stop < from
            for (const id of ids.get(p.channel) as number[]) if (!aired || archived.has(id)) store.add(this.entity(id, p, ExtraGuide.SOURCE))
          },
        })
        await store.flush()
        // An old file, as the server can't be reached: better than nothing, but still due.
        whole = store.stored > 0 && ExtraGuide.fresh(file)
      } catch (e) {
        if (e instanceof Watching.Started) throw e
      }
      stored += store.stored
      const now = Date.now()
      store.cleared.forEach((it) => this.fetchedAt.set(it, now))
      await onDone(source.code, whole)
    }
    return stored
  }

  /** "When is the race on?": programmes by title across all channels, each one once (not per HD/4K copy). */
  async search(text: string, limit: number = 24): Promise<GuideHit[]> {
    const q = text.trim()
    if (q.length < 3) return []
    const hits = await this.db.channels().searchProgrammes(q, Date.now(), 300)
    return take(distinctBy(hits, (it) => it.title.toLowerCase() + '\u0000' + it.start), limit)
  }

  private baseName(search: string): string {
    return spaces.replace(quality.replace(search, ' '), ' ').trim()
  }

  /** A channel of the same name with a guide id, kept apart from [channel]'s own copies by its language group. */
  private async twinWithGuide(channel: ChannelEntity): Promise<ChannelEntity | null> {
    const base = this.baseName(channel.search)
    if (base.length < 3) return null
    return (await this.db.channels().search(base, 40)).find((it) => !isBlank(it.epgId) && this.baseName(it.search) === base) ?? null
  }

  /** Asks the provider for the listings of the copy [streamId] and stores them on [channelId]. False when it has none. */
  private async fetch(streamId: number, channelId: number): Promise<boolean> {
    const src = await this.prefs.sourceNow()
    const root = await this.client.obj(src, 'get_simple_data_table', [['stream_id', String(streamId)]])
    if (root === null) return false
    const cutoff = Date.now() - 3600_000
    const items: ProgrammeEntity[] = []
    for (const raw of root.list('epg_listings')) {
      const o = asObj(raw)
      if (o === null) continue
      const startSeconds = o.long('start_timestamp')
      const stopSeconds = o.long('stop_timestamp')
      if (startSeconds === null || stopSeconds === null) continue
      const start = startSeconds * 1000
      const stop = stopSeconds * 1000
      if (stop < cutoff) continue
      const title = this.decode(o.str('title'))
      if (title === null) continue
      const description = this.decode(o.str('description'))
      const genres = GuideGenre.of([], title)
      const [shown, subtitle] = SportTitles.of(title, null, genres, description)
      items.push(ProgrammeEntity({
        channelId, start, stop, title: shown.substring(0, 160), description: description === null ? null : description.substring(0, 400),
        subtitle: subtitle === null ? null : subtitle.substring(0, 160), genres,
      }))
    }
    if (items.length === 0) return false
    await this.db.channels().clearProgrammesAfter([channelId], cutoff)
    for (const part of chunked(items, 300)) await this.db.channels().insertProgrammes(part)
    return true
  }

  /** Xtream sends EPG text base64-encoded; some panels send it plain. */
  private decode(s: string | null): string | null {
    if (isBlank(s)) return null
    const decoded = fromBase64(s as string)
    const ok = decoded !== null && !isBlank(decoded) && decoded.indexOf('\uFFFD') < 0
    const text = (ok ? decoded : s) as string
    return ifBlankNull(text.trim())
  }
}

const quality = new Regex(`${BS}(8k|4k|uhd|fhd|hd|sd|hevc|50fps|raw|dolby)${BE}`)
const spaces = new Regex('\\s+')

/** The copy a channel's guide is kept on: the first of its family in channel order ([all] is in that order), else the channel itself. */
function homes(all: readonly ChannelEntity[]): (channel: ChannelEntity) => number {
  const first = new Map<string, number>()
  for (const it of all) if (!isBlank(it.family) && !first.has(it.family)) first.set(it.family, it.id)
  return (channel) => first.get(channel.family) ?? channel.id
}

const ifBlankNull = (s: string): string | null => (isBlank(s) ? null : s)

/** The text of a base64 string, or null when it is not base64 or not UTF-8 (Kotlin: `runCatching { String(Base64.decode(..)) }`). */
function fromBase64(s: string): string | null {
  try {
    const bin = atob(s)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    // Android replaces bytes that are not UTF-8 with U+FFFD, which the caller then rejects: so does a non-fatal decoder.
    return new TextDecoder('utf-8').decode(bytes)
  } catch (_e) {
    return null
  }
}
