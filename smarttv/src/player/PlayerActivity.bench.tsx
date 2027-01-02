/**
 * The film and series player with the demo provider (tools/demo-provider), opened the way the app opens it:
 * `Playback.title(key, …)` over the bench's own empty screen.
 *
 *   #bench/vod                       Sintel from where it was left (another film: ?name=Tears, or ?key=…)
 *   #bench/vod?restart=1             from the start
 *   #bench/vod?versions=1            the film with a second version (see below)
 *   #bench/vod?versions=1&files=1    the same with what the files are, so every version has its Mbps
 *   #bench/vod-series                the demo series' first episode (&episode=2 for another)
 *   #bench/vod-series?skips=1        the same with stand-in skip times: an intro from 0:05 to 0:40, credits at 1:20
 *   #bench/vod?name=Subtitle&subs=1  the demo's "Subtitle test" film with its English and Dutch subtitle tracks
 *
 * The demo provider has one file per film, so `versions=1` gives this bench's container a second version of
 * the film (Tears of Steel's file, labelled "4K") for the version choice in the panel. `skips=1` answers the skip
 * time lookup with fixed times, as the episodes of the demo series are in no skip time database. Both only
 * change what this bench's container answers; the player itself is the app's.
 *
 * `subs=1`: in Chrome a page cannot see the subtitle tracks inside a film file (on the TVs the TV's own
 * player hands them over), so the engine the player gets is wrapped: it lists the test film's two subtitle
 * tracks (English, Dutch) and gives the lines of the chosen one at the film's position, the same lines the
 * file has (Subtitles.bench.tsx FILM). Everything else is the real engine.
 */
import type { AppContainer } from '../App'
import { TitleQuery, Version } from '../data/Catalog'
import { ContentPrefs } from '../core/Taxonomy'
import { FileInfo } from '../core/FileInfo'
import { KnownFile } from '../data/FileInfos'
import { Language } from '../core/Language'
import { SubCandidate } from '../core/SubtitlePick'
import { Segments } from '../data/SkipTimes'
import type { TitleEntity } from '../data/db/Entities'
import type { Benches } from '../workbench'
import { MutableStateFlow } from '../kit/flow'
import { assTop } from './engine/Cues'
import type { Cue, Engine, Track, Tracks, TrackType } from './engine/Engine'
import { Playback } from './Playback'
import { FILM, STARTS } from './Subtitles.bench'

function fileTrack(id: string, language: string, label: string, selected: boolean): Track {
  return { id, type: 'text', language, label, codec: 'subrip', channels: null, width: null, height: null, bitrate: null, frameRate: null, selected, supported: true, forced: false, hearingImpaired: false }
}

/** [e] with the test film's own subtitle tracks, as a TV's player would list them (see the header). */
function withFileSubtitles(e: Engine): Engine {
  let chosen: string | null = 'eng'
  const tracks = new MutableStateFlow<Tracks>(e.tracks.value)
  const cues = new MutableStateFlow<Cue[]>([])
  const merge = (t: Tracks) => {
    tracks.value = { ...t, text: [fileTrack('eng', 'eng', 'English', chosen === 'eng'), fileTrack('dut', 'dut', 'Nederlands', chosen === 'dut')] }
  }
  e.tracks.subscribe(merge)
  merge(e.tracks.value)
  const timer = setInterval(() => {
    const lines = chosen === 'dut' ? FILM.nl : FILM.en
    const second = (e.currentPosition / 1000) % 60
    const n = STARTS.findIndex((s) => second >= s && second < s + 6)
    const text = chosen !== null && n >= 0 ? lines[n] : null
    if ((cues.value[0]?.text ?? null) !== text) cues.value = text === null ? [] : [{ text, top: assTop(text) }]
  }, 100)
  return new Proxy(e, {
    get(target, name) {
      if (name === 'tracks') return tracks
      if (name === 'cues') return cues
      if (name === 'selectTrack')
        return (type: TrackType, id: string | null) => {
          if (type !== 'text') return target.selectTrack(type, id)
          chosen = id
          merge(target.tracks.value)
        }
      if (name === 'release')
        return () => {
          clearInterval(timer)
          target.release()
        }
      const v = (target as unknown as Record<string | symbol, unknown>)[name]
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v
    },
  })
}

async function find(c: AppContainer, kind: number, name: string | null): Promise<{ key: string; title: string }> {
  const all = await c.catalog.cards(new TitleQuery({ kind, limit: 200 }))
  const hit = name === null ? all[0] : all.find((it) => it.title.toLowerCase().indexOf(name.toLowerCase()) >= 0)
  if (!hit) throw new Error('the demo catalog has no ' + (name ?? 'title of kind ' + kind))
  return hit
}

/** After the workbench has put its own (empty) activity down, or the player would lie under it. */
function later(fn: () => void): null {
  setTimeout(fn, 0)
  return null
}

export const benches: Benches = {
  vod: async (params, c) => {
    const key = params.get('key') ?? (await find(c, 0, params.get('name') ?? 'Sintel')).key
    if (params.get('versions') === '1') {
      const other = await find(c, 0, 'Tears of Steel')
      const otherTitle = await c.catalog.title(other.key)
      const allVersions = c.catalog.allVersions.bind(c.catalog)
      c.catalog.allVersions = (t: TitleEntity) =>
        t.key === key && otherTitle !== null ? [new Version(t.sourceId, t.container, ''), new Version(otherTitle.sourceId, otherTitle.container, '4K')] : allVersions(t)
    }
    if (params.get('files') === '1') {
      let n = 0
      const ids = new Map<string, KnownFile>()
      c.catalog.files.get = (id) => {
        if (!ids.has(id)) ids.set(id, new KnownFile(n++ === 0 ? new FileInfo(1920, 1080, 'hevc', null, 5400) : new FileInfo(3840, 2160, 'hevc', null, 12800), true, true))
        return ids.get(id)!
      }
    }
    // The film with Persian subtitles in the picture, and its dub in two files.
    if (params.get('dub') === '1') {
      const other = await c.catalog.title((await find(c, 0, 'Tears of Steel')).key)
      const allVersions = c.catalog.allVersions.bind(c.catalog)
      c.catalog.allVersions = (t: TitleEntity) =>
        t.key === key && other !== null
          ? [new Version(t.sourceId, t.container, 'sub:fa'), new Version(other.sourceId, other.container, 'dub:fa'), new Version(-1, 'mp4', 'copy', 'dub:fa 4K')]
          : allVersions(t)
    }
    // What the film was made in, without asking TMDB.
    c.trends.originalLanguage = async () => params.get('made')
    // What OpenSubtitles has: nothing in the first language, a few in the others.
    if (params.get('online') === '1') {
      const content = new ContentPrefs([Language.PERSIAN, Language.ENGLISH])
      c.prefs.contentNow = async () => content
      c.onlineSubs.search = async (w) =>
        w.language === 'en' ? [1, 2, 3].map((n) => new SubCandidate(n, 'en', 'Sintel.2010.1080p.BluRay-' + n, 24, 900 - n, n === 1)) : []
    }
    if (params.get('subs') === '1') {
      const player = Playback.player.bind(Playback)
      Playback.player = (live: boolean) => withFileSubtitles(player(live))
    }
    return later(() => Playback.title(key, null, null, null, params.get('restart') === '1'))
  },
  'vod-series': async (params, c) => {
    const key = params.get('key') ?? (await find(c, 1, null)).key
    if (params.get('skips') === '1') c.skips.forEpisode = async () => new Segments({ first: 5_000, last: 40_000 }, null, 80_000)
    await c.catalog.detail(key, 0)
    const episodes = await c.catalog.episodes(key)
    const n = Number(params.get('episode') ?? 1)
    const ep = episodes[n - 1] ?? null
    return later(() => Playback.title(key, ep?.id ?? null, null, null, params.get('restart') === '1'))
  },
}
