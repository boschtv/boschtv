import type { AppContainer } from '../App'
import { mkvTracks } from '../core/MkvTracks'
import type { FileInfo } from '../core/FileInfo'
import { defaultLocale } from '../core/Language'
import { SubtitleCheck } from '../core/SubtitleCheck'
import { SubtitlePick } from '../core/SubtitlePick'
import type { Version } from '../data/Catalog'
import { FileInfos } from '../data/FileInfos'
import { DownloadResult, SubtitleWanted } from '../data/OnlineSubtitles'
import { KIND_MOVIE, type EpisodeEntity, type TitleEntity } from '../data/db/Entities'
import { activities } from '../kit/activity'
import { distinct } from '../kit/collections'
import { platform } from '../platform'
import { downloads, type DownloadInfo, type DownloadSubs } from '../platform/downloads'
import { Playback } from '../player/Playback'
import { copiesOf, languageName } from '../player/PlayerActivity'
import { format, Texts } from '../ui/Texts'

/** What the start of a file tells: how large all of it is, and what is in it. */
interface Peek {
  readonly bytes: number
  /** Null: this kind of file does not say. */
  readonly sounds: readonly string[] | null
  readonly texts: readonly string[] | null
  /** The picture's frames a second. */
  readonly fps: number | null
}

/** One of the files of a film or episode, to choose from. */
export interface FileChoice extends Peek, Weight {
  /** Its place in Catalog.allVersions. */
  readonly at: number
  /** A film's stream or a series' listing. */
  readonly id: number
  readonly address: string
  readonly file: FileInfo | null
  readonly read: boolean
}

const FIRST = 256 * 1024
const peeked = new Map<string, Peek>()

/** How large a file is, in bytes (0: not known). [about]: worked out from its bitrate and length, not told by the provider. */
export interface Weight {
  readonly bytes: number
  readonly about: boolean
}

/** What is known of the size of the file at [address] without asking for it: that would take the provider's connection. */
export function weigh(address: string | null, file: FileInfo | null, secs: number): Weight {
  const had = address === null ? undefined : peeked.get(address)
  if (had !== undefined && had.bytes > 0) return { bytes: had.bytes, about: false }
  // [FileInfo.rate] leaves out what cannot be a film's bitrate.
  return { bytes: file !== null && file.rate !== null && secs > 0 ? file.kbps * 125 * secs : 0, about: true }
}

export const size = (bytes: number): string =>
  bytes >= 1e9 ? format(Texts.language, '%.1f GB', [bytes / 1e9]) : Math.round(bytes / 1e6) + ' MB'

/** "4.2 GB", "± 4.2 GB" when worked out, null when not known. */
export const weightLine = (w: Weight): string | null => (w.bytes === 0 ? null : (w.about ? '± ' : '') + size(w.bytes))

/** The file Play starts for film [x], as the player picks it: the one watched last, else the one it starts on. */
export function filmFile(c: AppContainer, x: TitleEntity, savedStream: number | null): Version {
  const all = c.catalog.allVersions(x)
  const id = all.some((it) => it.streamId === savedStream) ? savedStream : Playback.startVersion(c.catalog, x)
  return all.find((it) => it.streamId === id) ?? all[0]!
}

/** How large file [v] of film [x] is. */
export const filmWeight = (c: AppContainer, x: TitleEntity, v: Version, secs: number): Weight =>
  weigh(c.prefs.source.value.movie(v.streamId, v.container), c.catalog.files.get(FileInfos.film(v.streamId)).info, secs)

/** Asks for the first piece of a file, and no more of it: the provider's connection is free again right after. */
async function peek(address: string, ends?: AbortSignal): Promise<Peek | null> {
  const had = peeked.get(address)
  if (had) return had
  const stop = typeof AbortController === 'undefined' ? null : new AbortController()
  const end = () => stop?.abort()
  const timer = setTimeout(end, 8000)
  if (ends?.aborted) end()
  ends?.addEventListener('abort', end)
  try {
    const r = await platform.fetch(platform.url(address), { headers: { Range: `bytes=0-${FIRST - 1}` }, signal: stop?.signal })
    if (!r.ok || !r.body) return null
    const reader = r.body.getReader()
    const parts: Uint8Array[] = []
    let n = 0
    while (n < FIRST) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value)
      n += value.length
    }
    const all = new Uint8Array(n)
    let to = 0
    for (const p of parts) {
      all.set(p, to)
      to += p.length
    }
    const tracks = mkvTracks(all)
    const languages = (type: 'audio' | 'text') =>
      tracks === null ? null : distinct(tracks.filter((x) => x.type === type && !x.forced).map((x) => SubtitleCheck.norm(x.language)).filter((x): x is string => x !== null))
    const size = /\/(\d+)$/.exec(r.headers.get('content-range') ?? '')
    const it: Peek = { bytes: size ? Number(size[1]) : 0, sounds: languages('audio'), texts: languages('text'), fps: tracks?.find((x) => x.type === 'video')?.fps ?? null }
    peeked.set(address, it)
    return it
  } catch (_e) {
    return null
  } finally {
    clearTimeout(timer)
    ends?.removeEventListener('abort', end)
    // A provider that sends all of it, whatever was asked, stops here.
    end()
  }
}

/** Nothing else has the provider's connection, which may be the only one. */
const free = (): boolean => activities.stack.value.length === 0 && !downloads.list.value.items.some((d) => d.state === 'loading')

/**
 * The files there are of film [x], or of its episode [e]: at once what is known, then ([onEach]) more as the start of
 * each is read, one after another. [ends] stops that, also halfway: a download may want the connection.
 */
export async function fileChoices(c: AppContainer, x: TitleEntity, e: EpisodeEntity | null, onEach: (all: FileChoice[]) => void, ends?: AbortSignal): Promise<void> {
  const go = () => ends?.aborted !== true
  const src = c.prefs.source.value
  const all = c.catalog.allVersions(x)
  const secs = e?.durationSecs || x.durationSecs || (x.tRuntime ?? 0) * 60
  const make = (at: number, id: number, address: string, file: FileInfo | null): FileChoice => {
    const key = (e === null ? 'm:' : 's:') + id
    const had = peeked.get(address)
    const texts = Array.from(Playback.seenText(key))
    const sounds = Array.from(Playback.seenText('a:' + key))
    return {
      at, id, address, file,
      ...weigh(address, file, secs),
      sounds: had?.sounds ?? (sounds.length > 0 ? sounds : null),
      texts: had?.texts ?? (texts.length > 0 ? texts : null),
      fps: had?.fps ?? null,
      read: had !== undefined,
    }
  }
  let list: FileChoice[]
  if (e === null) {
    const films = () => all.map((v, at) => make(at, v.streamId, src.movie(v.streamId, v.container), c.catalog.files.get(FileInfos.film(v.streamId)).info))
    list = films()
    onEach(list)
    await c.catalog.askFiles(x, go, () => onEach((list = films())))
    list = films()
  } else {
    const copies = all.length > 1 ? ((await copiesOf(c, e)) ?? []) : []
    const own = copies.find((it) => it.id === e.id)
    list = all.flatMap((v, at) => {
      const it = at === 0 ? { id: e.id, container: e.container, file: own?.file ?? null } : copies.find((y) => y.listing === v.streamId)
      return it === undefined ? [] : [make(at, v.streamId, src.episode(it.id, it.container), it.file ?? null)]
    })
  }
  if (!go()) return
  onEach(list)
  for (const [i, one] of list.entries()) {
    if (one.read) continue
    if (!go() || !free()) return
    const got = await peek(one.address, ends)
    if (got === null) continue
    const key = (x.kind === KIND_MOVIE ? 'm:' : 's:') + one.id
    // The player offers another version's subtitles by this, without having played it.
    if (got.texts !== null) Playback.seenText(key, got.texts)
    if (got.sounds !== null && got.sounds.length > 0) Playback.seenText('a:' + key, got.sounds)
    list = list.map((it, n) => (n === i ? make(it.at, it.id, it.address, it.file) : it))
    if (go()) onEach(list)
  }
}

/* ---------- subtitles to go with it ---------- */

/** The languages the viewer reads, the first one first (as the player: PlayerActivity.languages). */
export async function wantedLanguages(c: AppContainer): Promise<string[]> {
  const content = await c.prefs.contentNow()
  return distinct([...content.steps.map((it) => it.iso), defaultLocale().language, 'en'])
}

export const has = (list: readonly string[], language: string): boolean => list.indexOf(SubtitleCheck.norm(language) ?? language) >= 0

/** "Dutch, English +34": the viewer's own first, and no more than fit on a line. */
export function inOrder(list: readonly string[], languages: readonly string[]): string {
  const own = languages.map((it) => SubtitleCheck.norm(it)).filter((it): it is string => it !== null && list.indexOf(it) >= 0)
  const all = distinct([...own, ...list])
  return all.slice(0, 3).map(languageName).join(', ') + (all.length > 3 ? ' +' + (all.length - 3) : '')
}

/** What to ask OpenSubtitles for. */
function asked(x: Pick<DownloadInfo, 'titleKey' | 'name' | 'season' | 'number' | 'episodeId'>, subs: Pick<DownloadSubs, 'contentKey' | 'language' | 'year'>): SubtitleWanted {
  const m = /^[ms]:t(\d+)/.exec(x.titleKey)
  const it = { contentKey: subs.contentKey, tmdbId: m ? m[1]! : null, name: x.name, year: subs.year, language: subs.language }
  return x.episodeId === null ? SubtitleWanted({ ...it, episode: false }) : SubtitleWanted({ ...it, episode: true, season: x.season, number: x.number })
}

/** What subtitles of a film or episode are kept under: the player's own way (PlayerActivity.wanted). */
export const contentKey = (x: TitleEntity, e: EpisodeEntity | null): string => (e === null ? x.key : `${e.titleKey}:${e.season}:${e.number}`)

/** Whether OpenSubtitles has any in [language] that are good enough to take. Asking is free. */
export async function offered(c: AppContainer, x: TitleEntity, e: EpisodeEntity | null, language: string): Promise<boolean> {
  const w = asked({ titleKey: x.key, name: x.name, season: e?.season ?? 0, number: e?.number ?? 0, episodeId: e?.id ?? null }, { contentKey: contentKey(x, e), language, year: x.year })
  return (await c.onlineSubs.saved(w.contentKey, language)) !== null || SubtitlePick.best(await c.onlineSubs.search(w), null, null) !== null
}

let filling = false
let more = false

/**
 * Gets the subtitles that go with what is kept, where the player looks for them, also without internet. Those that
 * did not come (no internet, today's used up) are asked for again the next time this is called. One at a time: each
 * counts for the day.
 */
export async function fillSubtitles(c: AppContainer): Promise<void> {
  more = true
  if (filling) return
  filling = true
  try {
    await c.onlineSubs.ready
    while (more) {
      more = false
      for (const { info, state } of downloads.list.value.items) {
        const subs = info.subs
        if (subs === undefined || state === 'failed' || (await c.onlineSubs.saved(subs.contentKey, subs.language)) !== null) continue
        if (!c.onlineSubs.enabled || !c.onlineSubs.downloadsLeft()) return
        const w = asked(info, subs)
        const pick = SubtitlePick.best(await c.onlineSubs.search(w), subs.fps, subs.uhd ? '4K' : null)
        if (pick !== null && (await c.onlineSubs.download(w, pick)) === DownloadResult.NoneLeft) return
      }
    }
  } finally {
    filling = false
  }
}
