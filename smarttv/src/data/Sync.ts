import { t } from '../ui/Texts'
import { Categories, CategoryInfo, ContentPrefs, Flags, Genre, ProviderProfile } from '../core/Taxonomy'
import { ChannelCopies } from '../core/ChannelCopies'
import { JsonObj } from '../core/Json'
import { Lang, Tags, Titles } from '../core/Text'
import { maskOr, trim } from '../core/Kt'
import { MutableStateFlow } from '../kit/flow'
import { distinctBy, sortedBy } from '../kit/collections'
import { isBlank, toIntOrNull, toLongOrNull } from '../kit/strings'
import { Cancelled, TimeSlicer } from '../kit/scope'
import type { AppDatabase } from './db/AppDatabase'
import {
  ChannelEntity, KIND_MOVIE, KIND_SERIES, TitleCore, fingerprint,
  type ChannelGroupEntity, type TitleEntity,
} from './db/Entities'
import { AuthException, type Source, type XtreamClient } from './xtream/Xtream'
import type { Prefs } from './Prefs'
import { COPY, SAME } from './Catalog'

/**
 * How the catalog update reads the provider's lists: names, labels, languages, genres, versions. Raise it
 * when a change makes the same list come out differently, so every TV redoes its catalog right after
 * updating the app instead of at its next regular update (within a few hours). CatalogFormatTest fails
 * when the reading changes and this number did not.
 */
export const CATALOG_FORMAT = 3

export class SyncIdle {
  readonly kind = 'idle'
}

/** [shown]: asked for by the viewer (Settings), so its progress shows on every screen; a background update shows nowhere but Settings. */
export class SyncRunning {
  readonly kind = 'running'
  constructor(
    readonly progress: number,
    readonly message: string,
    readonly shown: boolean = false,
  ) {}
}

export class SyncFailed {
  readonly kind = 'failed'
  constructor(readonly message: string) {}
}

/** Kotlin's sealed `SyncState`: `SyncState.Idle`, `new SyncState.Running(..)`, `s instanceof SyncState.Failed`. */
export const SyncState = { Idle: new SyncIdle(), Running: SyncRunning, Failed: SyncFailed }
export type SyncState = SyncIdle | SyncRunning | SyncFailed

/** What Kotlin's `Result<Unit>` tells the caller of [SyncManager.sync]. */
export interface SyncResult {
  readonly isSuccess: boolean
  readonly isFailure: boolean
  readonly error: unknown | null
}

/** A film/series while it is being merged across provider categories. */
class Candidate {
  /** label -> "id;ext;label" */
  readonly alts = new Map<string, string>()
  /** A series' other listings, with what they are; turned into [alts] once every listing has been seen. */
  readonly copies: Listing[] = []

  constructor(
    readonly key: string,
    readonly kind: number,
    public sourceId: number,
    public name: string,
    readonly year: number | null,
    public poster: string | null,
    public container: string | null,
    public addedTs: number,
    public rating: number,
    public lang: number,
    public genres: number,
    public services: number,
    public flags: number,
    public topRank: number,
    public dubbed: boolean,
    public quality: string | null,
    public plot: string | null,
    public backdrop: string | null,
    /** Its category or its own name says which language it is for (a "MULTI" listing says nothing). */
    public labelled: boolean = true,
    /** The language exactly: Flemish and Dutch both count as [lang] 0, but are not the same listing. */
    public exact: Lang = Lang.HOME,
  ) {}

  // Lowest wins, in this order: the viewer's language before English; a listing made for that language
  // before one that names none ("MULTI" carries every dub at once, is several times heavier and its
  // subtitles are a guess), whatever its quality; then undubbed before dubbed; then plain before 4K/HEVC.
  get score(): number {
    return listingScore(this.lang, this.labelled, this.dubbed, this.quality)
  }

  get altLabel(): string | null {
    return this.dubbed ? 'dub' : this.quality
  }

  listing(): Listing {
    return new Listing(this.sourceId, this.exact, this.labelled, this.quality)
  }
}

/** Which of a title's listings is shown and played; lowest wins. [lang]: 0 home language, 1 English. */
export function listingScore(lang: number, labelled: boolean, dubbed: boolean, quality: string | null): number {
  return lang * 100 + (labelled ? 0 : 50) + (dubbed ? 10 : 0) + (quality !== null ? 4 : 0)
}

/** What a listing of a series is to the one that plays: [lang] is the exact language, [quality] null for plain. */
export class Listing {
  constructor(
    readonly id: number,
    readonly lang: Lang,
    readonly labelled: boolean,
    readonly quality: string | null,
  ) {}

  /** A data class: equal when every field is. */
  equals(o: Listing): boolean {
    return this.id === o.id && this.lang === o.lang && this.labelled === o.labelled && this.quality === o.quality
  }
}

/** The qualities sharper than a plain listing, best first. */
export const SHARPER: readonly string[] = ['Dolby Vision', '4K']

/**
 * The alts lines of a series: a listing in exactly the same language that is sharper ("4K", "Dolby Vision")
 * is offered as a choice, labelled with its quality; every other listing is a [COPY] the player may fall
 * back on when an episode arrives too slowly, and that can be picked in the player's version list. A copy
 * says what it is next to the one that plays ([copyDesc]): "en 4K", "multi", or nothing (the same, elsewhere).
 */
export function seriesAlts(main: Listing, others: readonly Listing[], max: number): string[] {
  const choices: Listing[] = !main.labelled
    ? []
    : distinctBy(
        sortedBy(
          others.filter((it) => it.labelled && it.lang === main.lang && it.quality !== null && SHARPER.indexOf(it.quality) >= 0 && it.quality !== main.quality),
          (it) => (it.quality === 'Dolby Vision' ? 0 : 1),
        ),
        (it) => it.quality,
      ).filter((it) => it.id !== main.id)
  const rest = distinctBy(others.filter((it) => !choices.some((c) => c.equals(it)) && it.id !== main.id), (it) => it.id)
  return choices
    .map((it) => `${it.id};;${it.quality}`)
    .concat(rest.slice(0, Math.max(max - choices.length, 0)).map((it) => `${it.id};;${COPY};${copyDesc(it, main)}`))
}

/**
 * A film's alts lines, with ";same" after a sharper version ("4K", "Dolby Vision") that comes from a listing
 * made for exactly the language of the one that plays: the same subtitles, so it may play first.
 * A "MULTI" listing or another language is never marked: its subtitles may not be there.
 */
export function filmAlts(lines: readonly string[], main: Listing, others: readonly Listing[]): string[] {
  return lines.map((line) => {
    const p = line.split(';')
    const id = toLongOrNull(p[0] ?? null)
    const l = others.find((it) => it.id === id) ?? null
    const label = p[2]
    if (label !== undefined && SHARPER.indexOf(label) >= 0 && p.length <= 3 && l !== null && main.labelled && l.labelled && l.lang === main.lang && l.quality === label) {
      return [p[0], p[1] ?? '', label, SAME].join(';')
    }
    return line
  })
}

/** What a copy is next to the listing that plays: its language when another ("en", "multi", "other"), its quality. */
export function copyDesc(l: Listing, main: Listing): string {
  let what: string | null
  if (!l.labelled) what = main.labelled ? 'multi' : null
  else if (l.lang === main.lang && main.labelled) what = null
  else if (l.lang === Lang.EN) what = 'en'
  else what = 'other'
  const parts: string[] = []
  if (what !== null) parts.push(what)
  if (l.quality !== null) parts.push(l.quality)
  return parts.join(' ')
}

const ENGLISH = 'en'
const MAX_COPIES = 4

/** Whole numbers the way `NumberFormat.getIntegerInstance()` writes them for this TV's language. */
function formatInt(n: number): string {
  try {
    return n.toLocaleString()
  } catch (_e) {
    return String(n)
  }
}

/** A row of the catalog compared with another: every column equal (Kotlin's data class `==`). */
function sameRow(a: object, b: object): boolean {
  const x = a as Record<string, unknown>
  const y = b as Record<string, unknown>
  const keys = Object.keys(x)
  if (keys.length !== Object.keys(y).length) return false
  for (const k of keys) if (x[k] !== y[k]) return false
  return true
}

function sameRows(a: readonly object[], b: readonly object[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (!sameRow(a[i] as object, b[i] as object)) return false
  return true
}

/** The screen gets a turn after this many items at the latest, whatever the clock says (a test has no screen). */
const SLICE_ITEMS = 2000

export class SyncManager {
  readonly state = new MutableStateFlow<SyncState>(SyncState.Idle)
  /** Bumped whenever the catalog changed, so screens know to reload. */
  readonly version = new MutableStateFlow(0)
  private locked = false
  private shown = false
  // Kotlin runs the update on its own low-priority thread (`background`); there are no threads here, so every
  // long loop gives the screen a turn with a TimeSlicer instead.

  constructor(
    private readonly db: AppDatabase,
    private readonly client: XtreamClient,
    private readonly prefs: Prefs,
    private readonly onChanged: () => void = () => {},
  ) {}

  /**
   * Full refresh. The old catalog stays usable until the new one is completely in; only titles that
   * changed are written. Once started it is finished, also when something starts playing: it runs at
   * low priority and is mostly a download, so starting it over later would only cost more. [shown]:
   * the viewer asked for it, so its progress shows on every screen.
   */
  async sync(src: Source, shown: boolean = false): Promise<SyncResult> {
    if (this.locked) return { isSuccess: true, isFailure: false, error: null }
    this.locked = true
    try {
      this.shown = shown
      let changed: boolean
      try {
        changed = await this.run(src)
      } catch (e) {
        if (e instanceof Cancelled) throw e
        const message = e instanceof Error ? e.message : String(e)
        if (e instanceof AuthException) await this.prefs.setProblem(message)
        this.state.value = new SyncState.Failed(message !== '' ? message : t('sync_failed'))
        return { isSuccess: false, isFailure: true, error: e }
      }
      this.state.value = SyncState.Idle
      // Nothing new: the screens keep what they show, nothing rebuilds.
      if (changed) {
        this.onChanged()
        this.version.value = this.version.value + 1
      }
      return { isSuccess: true, isFailure: false, error: null }
    } finally {
      this.locked = false
    }
  }

  /**
   * A provider sometimes answers with a stripped list (no posters, no TMDB ids), seen when the line was
   * busy elsewhere. Storing that would blank the artwork and duplicate titles, so the update is dropped
   * and the catalog we have stays. Judged against the catalog already stored, not a fixed limit: a
   * provider that always lacks many posters keeps working; only a sudden jump is refused.
   */
  private async complete(items: readonly Candidate[], kind: number): Promise<void> {
    if (items.length < 500) return
    const before = await this.db.catalog().missingPosterPercent(kind)
    if (before === null) return // first sync: nothing to compare with
    let blank = 0
    for (const it of items) if (it.poster === null || isBlank(it.poster)) blank++
    const now = Math.floor((blank * 100) / items.length)
    if (now > before + 25) throw new Error(t('incomplete_list'))
  }

  /**
   * The provider gave no titles of this [kind] at all, or no categories to put them in. Providers do that when a
   * line is busy, so what is stored counts as [seen] and stays; the rest of the update goes on.
   */
  private keepStored(kind: number, stored: ReadonlyMap<string, number>, seen: Set<string>): Candidate[] {
    const prefix = kind === KIND_MOVIE ? 'm:' : 's:'
    stored.forEach((_h, key) => {
      if (key.indexOf(prefix) === 0) seen.add(key)
    })
    return []
  }

  private step(p: number, msg: string): void {
    this.state.value = new SyncState.Running(p, msg, this.shown)
  }

  /** @return whether anything in the catalog changed. */
  private async run(src: Source): Promise<boolean> {
    this.step(0.02, t('step_connect'))
    const account = await this.client.account(src)
    await this.prefs.saveAccount(account)
    if (!account.active) throw new AuthException(account.message)
    const content = await this.prefs.contentNow()
    const gen = Date.now()
    await this.prefs.markSyncStarted()
    const slice = new TimeSlicer()
    // What is stored now, by fingerprint: unchanged titles are not written again.
    const stored = new Map<string, number>()
    const hashes = await this.db.catalog().hashes()
    for (let i = 0; i < hashes.length; i++) {
      if (i % SLICE_ITEMS === 0 && slice.due()) await slice.rest()
      const h = hashes[i] as { key: string; coreHash: number }
      stored.set(h.key, h.coreHash)
    }
    const seen = new Set<string>()
    // Titles stored under their TMDB number, by kind, name and year: a list that leaves the number out
    // (providers do, now and then) keeps them under the same key instead of making them new titles.
    const known = new Map<string, string>()
    ;(await this.db.catalog().withTmdbKey()).forEach((it) => {
      const id = `${it.key[0]}|${it.search}|${it.year ?? 0}`
      known.set(id, known.has(id) ? '' : it.key) // two titles alike: not guessed
    })
    let changed = 0

    this.step(0.06, t('step_categories'))
    const vodCats = await this.client.categories(src, 'get_vod_categories')
    const seriesCats = await this.client.categories(src, 'get_series_categories')
    const liveCats = await this.client.categories(src, 'get_live_categories')
    // How does this provider write its catalog? Decided once, before anything is classified.
    const profile = ProviderProfile.of(vodCats.concat(seriesCats, liveCats).map((it) => it.name))
    const liveInfo = new Map<string, CategoryInfo>()
    liveCats.forEach((c) => liveInfo.set(c.id, Categories.classify(c.name, true, content, profile)))
    const vodInfo = new Map<string, CategoryInfo>()
    vodCats.forEach((c) => vodInfo.set(c.id, Categories.classify(c.name, false, content, profile)))
    const seriesInfo = new Map<string, CategoryInfo>()
    seriesCats.forEach((c) => seriesInfo.set(c.id, Categories.classify(c.name, false, content, profile)))

    this.step(0.12, t('step_movies'))
    const movies = (await this.collect(src, 'get_vod_streams', KIND_MOVIE, vodInfo, content, known)) ?? this.keepStored(KIND_MOVIE, stored, seen)
    await this.complete(movies, KIND_MOVIE)
    this.step(0.5, t('step_save_movies'))
    changed += await this.store(movies, gen, stored, seen)

    this.step(0.55, t('step_series'))
    const series = (await this.collect(src, 'get_series', KIND_SERIES, seriesInfo, content, known)) ?? this.keepStored(KIND_SERIES, stored, seen)
    await this.complete(series, KIND_SERIES)
    this.step(0.82, t('step_save_series'))
    changed += await this.store(series, gen, stored, seen)

    this.step(0.86, t('step_channels'))
    const [channelCount, channelsChanged] = await this.syncChannels(src, liveCats.map((it) => it.id), liveInfo, gen, content)

    this.step(0.97, t('step_finish'))
    // Gone from the provider: no longer shown. Only now, with both lists completely in.
    const gone: string[] = []
    stored.forEach((_h, key) => {
      if (!seen.has(key)) gone.push(key)
    })
    if (gone.length > 0) {
      const added: string[] = []
      seen.forEach((key) => {
        if (!stored.has(key)) added.push(key)
      })
      await this.carryOver(gone, added)
    }
    // Kotlin does these in one transaction; the memory tables have none, and nothing in between waits for the network.
    for (let i = 0; i < gone.length; i += 500) {
      const part = gone.slice(i, i + 500)
      await this.db.catalog().deleteTitles(part)
      await this.db.catalog().deleteEpisodesOf(part)
      if (slice.due()) await slice.rest()
    }
    await this.db.catalog().refreshGenres()
    if (channelsChanged) await this.db.channels().pruneChannels(gen)
    await this.db.channels().pruneProgrammes(Date.now() - 6 * 3600_000, Date.now() - 8 * 86_400_000)
    await this.prefs.markSynced(CATALOG_FORMAT)
    await this.prefs.saveSyncReport(
      this.report(profile, Array.from(vodInfo.values()).concat(Array.from(seriesInfo.values())), Array.from(liveInfo.values()), movies.concat(series), channelCount),
    )
    return changed > 0 || gone.length > 0 || channelsChanged
  }

  /** "1,204 of 1,402 categories used · 92% with a genre · …" for Settings. */
  private report(profile: ProviderProfile, vod: readonly CategoryInfo[], live: readonly CategoryInfo[], titles: readonly Candidate[], channels: number): string {
    const all = vod.concat(live)
    const used = all.filter((it) => it.lang !== null).length
    let withGenreCount = 0
    for (const it of titles) if (it.genres !== 0) withGenreCount++
    const withGenre = titles.length === 0 ? 0 : Math.floor((withGenreCount * 100) / titles.length)
    const services = vod.filter((it) => it.lang !== null && it.services !== 0).length
    const out: string[] = []
    out.push(t('report_categories', formatInt(used), formatInt(all.length)))
    out.push(t(profile.labelsLanguages ? 'report_langs' : 'report_no_langs'))
    out.push(t('report_titles', formatInt(titles.length), withGenre))
    out.push(t('report_channels', formatInt(channels)))
    if (services === 0) out.push(t('report_no_services'))
    return out.join(' · ')
  }

  /** The provider's titles of one kind that the viewer wants to see; null when it gave none at all. */
  private async collect(
    src: Source, action: string, kind: number, cats: ReadonlyMap<string, CategoryInfo>, content: ContentPrefs, known: ReadonlyMap<string, string>,
  ): Promise<Candidate[] | null> {
    const out = new Map<string, Candidate>()
    const topCounters = new Map<string, number>()
    const prefix = kind === KIND_MOVIE ? 'm' : 's'
    // "NL┃ 4K SERIES": what the category says about quality counts when the name itself says nothing.
    const catQuality = new Map<string, string | null>()
    const given = await this.client.forEach(src, action, (o) => {
      const catId = o.str('category_id')
      if (catId === null) return
      const cat = cats.get(catId)
      if (!cat) return
      let catLang = cat.lang
      if (catLang === null) return
      const tag = Tags.of(o.str('name') ?? '')
      // "MULTI Landman" names no language of its own, even inside a Dutch category.
      let labelled = cat.labelled && tag !== Tags.MULTI
      // The category says nothing about language: the title's own label decides ("NL: Dune", "DE Dune").
      if (!cat.labelled) {
        const l = Tags.language(tag)
        if (l !== null) {
          const rel = content.relate(l)
          if (!content.wants(rel, false)) return
          catLang = rel
          labelled = true
        }
      }
      if (o.bool('is_adult')) return
      const id = kind === KIND_MOVIE ? o.long('stream_id') : o.long('series_id')
      if (id === null) return
      const rawName = o.str('name')
      if (rawName === null) return
      const clean = Titles.clean(rawName)
      const releasedText = o.str('releaseDate') ?? o.str('release_date') ?? o.str('year')
      const released = releasedText === null ? null : toIntOrNull(releasedText.slice(0, 4))
      const year = clean.year ?? released
      // A long-running series is listed per season ("Goede Tijden, Slechte Tijden (2026)"): the year it
      // started is the earlier one, and that is what decides whether it counts as new.
      const shownYear = kind === KIND_SERIES && year !== null && released !== null && released >= 1900 && released <= year ? released : year
      const tmdb = Titles.tmdbId(o.str('tmdb')) ?? Titles.tmdbId(o.str('tmdb_id'))
      const seriesDub = kind === KIND_SERIES && clean.dubbed
      const name = seriesDub ? `${clean.name} (NL gesproken)` : clean.name
      let key: string | null = null
      if (tmdb === null) {
        const k = known.get(`${prefix}|${Titles.fold(name)}|${shownYear ?? 0}`)
        if (k !== undefined && k !== '') key = k
      }
      if (key === null) {
        key = prefix + ':' + (tmdb !== null ? 't' + tmdb : 'n:' + Titles.fold(clean.name) + ':' + (year ?? 0)) + (seriesDub ? ':nl' : '')
      }
      let topRank = 0
      if ((cat.flags & Flags.TOP) !== 0) {
        const n = (topCounters.get(catId) ?? 0) + 1
        topCounters.set(catId, n)
        topRank = n + (catLang === Lang.EN ? 1000 : 0)
      }
      let quality = clean.quality
      if (quality === null) {
        if (!catQuality.has(catId)) catQuality.set(catId, Titles.clean(cat.label).quality)
        quality = catQuality.get(catId) ?? null
      }
      const rating0 = o.double('rating') ?? 0
      const plot = o.str('plot')
      const cand = new Candidate(
        key, kind, id, name, shownYear,
        o.str('stream_icon') ?? o.str('cover'),
        o.str('container_extension'),
        o.long('added') ?? o.long('last_modified') ?? 0,
        rating0 >= 0.1 && rating0 <= 9.4 ? rating0 : 0, // 9.5+ on this kind of line is a placeholder, not a score
        catLang === Lang.EN ? 1 : 0,
        maskOr(cat.genres, Genre.mask(o.str('genre'))),
        cat.services, cat.flags & ~Flags.TOP, topRank,
        clean.dubbed && kind === KIND_MOVIE,
        quality,
        plot === null ? null : plot.slice(0, 700), o.firstString('backdrop_path'),
        labelled, catLang,
      )
      const existing = out.get(key)
      if (!existing) out.set(key, cand)
      else this.merge(existing, cand)
    })
    return given > 0 && cats.size > 0 ? Array.from(out.values()) : null
  }

  /** Same title seen again (other category, other language, other quality): keep the best, merge signals. */
  private merge(a: Candidate, b: Candidate): void {
    const primaryLang = Math.min(a.lang, b.lang)
    const alt = (c: Candidate): void => {
      // A film's other listings too, so a sharper one can be marked as the same language ([filmAlts]).
      if (c.kind === KIND_MOVIE && a.copies.length < 3 * MAX_COPIES) a.copies.push(c.listing())
      if (c.kind !== KIND_MOVIE) {
        // Another listing of the same series has its own files, often on another server: the player
        // falls back on those when an episode of the preferred listing arrives too slowly, and a
        // sharper one in the same language can be chosen. Which is which is settled in [store].
        if (a.copies.length < 3 * MAX_COPIES) a.copies.push(c.listing()) // a snapshot: [a] itself is overwritten below
        return
      }
      // Every other file of the film stays available in the player's version list, as a [COPY] that says
      // what it is (another language, a quality, or the same film on another server).
      const copy = (desc: string): void => {
        let copies = 0
        a.alts.forEach((_v, k) => {
          if (k.indexOf(COPY) === 0) copies++
        })
        const k = `${COPY}:${c.sourceId}`
        if (copies < MAX_COPIES && !a.alts.has(k)) a.alts.set(k, `${c.sourceId};${c.container ?? ''};${COPY};${desc}`)
      }
      if (c.lang > primaryLang) {
        // The provider's Dutch copy can be dubbed with no other audio track (children's films),
        // so the English copy stays available as a version; its other copies are in the list.
        const label0 = c.altLabel
        const en = ENGLISH + ' ' + (label0 !== null && label0 !== 'dub' ? label0 : '')
        if (!c.dubbed && c.quality === null && !a.alts.has(ENGLISH)) a.alts.set(ENGLISH, `${c.sourceId};${c.container ?? ''};${ENGLISH}`)
        else copy(trim(en))
        return
      }
      const label = c.altLabel
      if (label !== null && !a.alts.has(label)) a.alts.set(label, `${c.sourceId};${c.container ?? ''};${label}`)
      else copy(label ?? '')
    }
    if (b.score < a.score) {
      alt(a)
      a.sourceId = b.sourceId
      a.container = b.container
      a.name = b.name
      a.lang = b.lang
      a.dubbed = b.dubbed
      a.quality = b.quality
      a.labelled = b.labelled
      a.exact = b.exact
      a.poster = b.poster ?? a.poster
    } else {
      alt(b)
      if (a.poster === null) a.poster = b.poster
    }
    a.genres = maskOr(a.genres, b.genres)
    a.services = maskOr(a.services, b.services)
    a.flags = a.flags | b.flags
    a.addedTs = Math.max(a.addedTs, b.addedTs)
    a.rating = Math.max(a.rating, b.rating)
    if (b.topRank !== 0 && (a.topRank === 0 || b.topRank < a.topRank)) a.topRank = b.topRank
    if (a.plot === null) a.plot = b.plot
    if (a.backdrop === null) a.backdrop = b.backdrop
  }

  /**
   * Writes the titles that are new or changed since [stored] and adds every key to [seen].
   * @return how many were written.
   */
  private async store(items: readonly Candidate[], gen: number, stored: ReadonlyMap<string, number>, seen: Set<string>): Promise<number> {
    let written = 0
    let chunk: TitleCore[] = []
    const slice = new TimeSlicer()
    const write = async (): Promise<void> => {
      const part = chunk
      chunk = []
      written += part.length
      // A title that now points at another entry of the provider (another language version, a
      // re-upload): its stored episode list belongs to the old entry and must not be used again.
      const moved = await this.db.catalog().movedTitles(part.map((it) => it.key), part.map((it) => `${it.key}|${it.sourceId}`))
      await this.db.catalog().upsertTitles(await this.keepProviderArt(part))
      if (moved.length > 0) {
        await this.db.catalog().deleteEpisodesOf(moved)
        await this.db.catalog().expireDetail(moved)
      }
    }
    for (let i = 0; i < items.length; i++) {
      if (i % 256 === 0 && slice.due()) await slice.rest()
      const c = items[i] as Candidate
      const lines =
        c.kind === KIND_MOVIE ? filmAlts(Array.from(c.alts.values()), c.listing(), c.copies) : seriesAlts(c.listing(), c.copies, MAX_COPIES)
      const core0 = TitleCore({
        key: c.key, kind: c.kind, sourceId: c.sourceId, name: c.name, search: Titles.fold(c.name),
        year: c.year, poster: c.poster, container: c.container, addedTs: c.addedTs, rating: c.rating,
        lang: c.lang, pGenres: c.genres, services: c.services,
        flags: c.flags | (c.topRank > 0 ? Flags.TOP : 0), topRank: c.topRank,
        alts: lines.length > 0 ? lines.join('\n') : null,
        pPlot: c.plot, pBackdrop: c.backdrop, gen,
      })
      const core = { ...core0, coreHash: fingerprint(core0) }
      seen.add(core.key)
      if (stored.get(core.key) === core.coreHash) continue
      chunk.push(core)
      if (chunk.length === 400) await write()
    }
    if (chunk.length > 0) await write()
    return written
  }

  /**
   * A list that leaves out a title's poster, picture or description does not blank what an earlier list
   * gave. Its fingerprint stays the provider's own, so an unchanged title is still not written again.
   */
  private async keepProviderArt(chunk: TitleCore[]): Promise<TitleCore[]> {
    const lacking = chunk.filter((it) => it.poster === null || isBlank(it.poster) || it.pBackdrop === null || it.pPlot === null).map((it) => it.key)
    if (lacking.length === 0) return chunk
    const had = new Map((await this.db.catalog().providerArt(lacking)).map((it) => [it.key, it] as const))
    return chunk.map((c) => {
      const h = had.get(c.key)
      if (!h) return c
      return {
        ...c,
        poster: c.poster !== null && !isBlank(c.poster) ? c.poster : h.poster,
        pBackdrop: c.pBackdrop ?? h.pBackdrop,
        pPlot: c.pPlot ?? h.pPlot,
      }
    })
  }

  /**
   * Titles about to be removed that came back under another key (same kind, name and year): typically a
   * new film the provider first listed without its TMDB number. Their pictures and descriptions move to the
   * new entry, so it does not show as a blank tile until TMDB is asked again.
   */
  private async carryOver(gone: readonly string[], added: readonly string[]): Promise<void> {
    if (added.length === 0) return
    const id = (it: TitleEntity): string => `${it.kind}|${it.search}|${it.year ?? 0}`
    const fresh = new Map<string, string>()
    for (let i = 0; i < added.length; i += 500) {
      ;(await this.db.catalog().titles(added.slice(i, i + 500))).forEach((it) => fresh.set(id(it), it.key))
    }
    const old: Array<[string, TitleEntity]> = []
    for (let i = 0; i < gone.length; i += 500) {
      ;(await this.db.catalog().titles(gone.slice(i, i + 500))).forEach((it) => {
        const key = fresh.get(id(it))
        if (key !== undefined) old.push([key, it])
      })
    }
    if (old.length === 0) return
    for (const [key, it] of old) {
      await this.db.catalog().carryOver(
        key, it.poster, it.pBackdrop, it.pPlot, it.tPoster !== null && it.tPoster !== '' ? it.tPoster : null, it.tBackdrop, it.tGenres,
        it.dPlot, it.dBackdrop, it.lPlot, it.lPlotLocale,
      )
    }
  }

  /** @return the number of channels kept, and whether anything about them changed. */
  private async syncChannels(
    src: Source, order: readonly string[], cats: ReadonlyMap<string, CategoryInfo>, gen: number, content: ContentPrefs,
  ): Promise<[number, boolean]> {
    const byGroup = new Map<string, JsonObj[]>()
    const given = await this.client.forEach(src, 'get_live_streams', (o) => {
      const catId = o.str('category_id')
      if (catId === null) return
      const info = cats.get(catId)
      if (!info) return
      if (info.lang === null) return
      if (Titles.isDivider(o.str('name') ?? '')) return
      // Unlabelled group: the channel's own label decides ("DE: ZDF" goes, "NL: NPO 1" stays).
      if (!info.labelled) {
        const l = Tags.language(Tags.of(o.str('name') ?? ''))
        if (l !== null && !content.wants(content.relate(l), true)) return
      }
      const list = byGroup.get(catId)
      if (list) list.push(o)
      else byGroup.set(catId, [o])
    })
    // No channels at all, or no groups: as with the titles (keepStored), the stored ones stay.
    if (given === 0 || cats.size === 0) {
      const kept = (await this.db.channels().all()).length
      if (kept > 0) return [kept, false]
    }
    // Home-language groups first, then the regional ones (Flemish), then English; provider order inside each.
    const groupIds = sortedBy(
      order.filter((it) => byGroup.has(it)),
      (it) => {
        const l = cats.get(it)?.lang
        return l === Lang.HOME ? 0 : l === Lang.REGIONAL ? 1 : 2
      },
    )
    const channels: ChannelEntity[] = []
    const groups: ChannelGroupEntity[] = []
    let sort = 0
    const slice = new TimeSlicer()
    for (let gi = 0; gi < groupIds.length; gi++) {
      const gid = groupIds[gi] as string
      const info = cats.get(gid) as CategoryInfo
      const prefix =
        info.lang === Lang.REGIONAL ? trimEndText(t('group_regional')) + ' ' : info.lang === Lang.EN ? trimEndText(t('group_english')) + ' ' : ''
      groups.push({ id: gid, name: prefix + info.label, sort: gi })
      const list = byGroup.get(gid) as JsonObj[]
      for (let i = 0; i < list.length; i++) {
        if (i % 256 === 0 && slice.due()) await slice.rest()
        const o = list[i] as JsonObj
        const id = o.long('stream_id')
        if (id === null) continue
        const name = Titles.channel(o.str('name') ?? '')
        const archive = o.bool('tv_archive')
        const days = o.long('tv_archive_duration')
        channels.push(
          ChannelEntity({
            id, name, search: Titles.fold(name), logo: o.str('stream_icon'), groupId: gid,
            epgId: o.str('epg_channel_id'), num: i + 1, sort: sort++, archive, gen,
            family: ChannelCopies.family(info.lang?.ordinal ?? 0, name),
            archiveDays: archive ? Math.min(Math.max(days === null ? 0 : (days | 0), 0), 30) : 0,
          }),
        )
      }
    }
    // "ESPN" and "ESPN 1" with one guide: one channel.
    const one = ChannelCopies.numberOne(channels.map((it) => [it.family, it.epgId] as [string, string | null]))
    if (one.size > 0) for (let i = 0; i < channels.length; i++) {
      const c = channels[i] as ChannelEntity
      channels[i] = { ...c, family: one.get(c.family) ?? c.family }
    }
    // The same channels in the same groups and order as stored: nothing is written.
    const same =
      sameRows(await this.db.channels().groups(), groups) &&
      sameRows((await this.db.channels().all()).map((it) => ({ ...it, gen: 0 })), channels.map((it) => ({ ...it, gen: 0 })))
    if (same) return [channels.length, false]
    // (Kotlin: one transaction.)
    await this.db.channels().clearGroups()
    await this.db.channels().insertGroups(groups)
    for (let i = 0; i < channels.length; i += 500) await this.db.channels().insertChannels(channels.slice(i, i + 500))
    return [channels.length, true]
  }
}

function trimEndText(s: string): string {
  return s.replace(/\s+$/, '')
}

// SyncWorker (the WorkManager job that updates the catalog while the app is closed) is not ported: a web app
// has no background job. The app updates the catalog on start and on a timer by the rule in [catalogUpdate]
// (Watching.ts); the lead wires that in App.ts.
