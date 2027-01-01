// PlayerActivity's rules, played against a FakeEngine: which file opens and where, retries and errors,
// stalls and lighter copies, the sharper film falling back, versions, skipping with the remote, Back at
// every level, saving, the skip and next-episode offers, "Still watching", the track lists, and online
// subtitles filling a gap.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../App'
import { EpisodeCopy } from '../core/Copies'
import { FileInfo } from '../core/FileInfo'
import { SubCandidate } from '../core/SubtitlePick'
import { SubtitleCues } from '../core/SubtitleCues'
import { Version } from '../data/Catalog'
import type { EpisodeEntity, TitleEntity } from '../data/db/Entities'
import { FileInfos } from '../data/FileInfos'
import type { Given } from '../data/household/Room'
import { DownloadResult, SavedSubtitles } from '../data/OnlineSubtitles'
import { MemoryStorage } from '../data/Prefs'
import { Segments } from '../data/SkipTimes'
import { Source } from '../data/xtream/Xtream'
import { ContentPrefs } from '../core/Taxonomy'
import { Language } from '../core/Language'
import { activities, startActivity } from '../kit/activity'
import { MutableStateFlow } from '../kit/flow'
import { focusEngine } from '../kit/focus/engine'
import { Key, type KeyEvent } from '../kit/keys'
import { Scope } from '../kit/scope'
import { platform } from '../platform'
import { t, Texts } from '../ui/Texts'
import { track, type Cue, type Track } from './engine/Engine'
import { FakeEngine } from './engine/FakeEngine'
import { Elsewhere } from './Elsewhere'
import { Playback } from './Playback'
import { AUTO_NEXT_MS, FloatingNext, FloatingSkip, PlayerActivity, type PlayerIntent, SETTLE_MS, STALL_TOO_LONG_MS, VodUi, codes, fileInfoOf } from './PlayerActivity'

const HOST = 'http://p'
const source = new Source(HOST, 'u', 'pw')
const movieUrl = (id: number, ext = 'mp4') => source.movie(id, ext)
const episodeUrl = (id: string) => source.episode(id, 'mp4')

const film = {
  key: 'm:t100',
  kind: 0,
  sourceId: 1000,
  name: 'Big Film',
  year: 2008,
  poster: 'http://img/poster.jpg',
  container: 'mp4',
  lang: 0,
  tLogo: null,
  lPlot: null,
  dPlot: 'A film.',
  pPlot: null,
  pBackdrop: 'http://img/back.jpg',
  dBackdrop: null,
  tBackdrop: null,
} as unknown as TitleEntity

const series = { ...film, key: 's:t200', kind: 1, sourceId: 2000, name: 'A Series' } as unknown as TitleEntity

const ep = (n: number, season = 1): EpisodeEntity => ({
  id: 'e' + season + n,
  titleKey: series.key,
  season,
  number: n,
  name: 'Episode ' + n,
  container: 'mp4',
  durationSecs: 1800,
  image: null,
  plot: 'Plot ' + n,
  addedTs: 0,
  airedYear: 0,
})

interface Fake {
  versions: Version[]
  sharper: Version[]
  progress: Map<string, unknown>
  saved: string[]
  /** How often a pause was passed on to the other devices. */
  pauses: number
  episodes: EpisodeEntity[]
  copies: EpisodeCopy[]
  /** How long the provider takes to answer with [copies]. */
  copiesWaitMs: number
  files: FileInfos
  /** What the provider says of a film's files when asked, 100 ms each. */
  fileAnswers: Map<number, FileInfo | null>
  segments: Segments | null
  online: { enabled: boolean; candidates: SubCandidate[]; downloads: string[] }
  sleepCheck: boolean
  /** What TMDB says the title was made in. */
  made: string | null
}

let fake: Fake
let engine: FakeEngine
let engines: FakeEngine[]

function container(): void {
  fake = {
    versions: [],
    sharper: [],
    progress: new Map(),
    saved: [],
    pauses: 0,
    episodes: [ep(1), ep(2), ep(3)],
    copies: [],
    copiesWaitMs: 0,
    files: new FileInfos(),
    fileAnswers: new Map(),
    segments: null,
    online: { enabled: false, candidates: [], downloads: [] },
    sleepCheck: true,
    made: null,
  }
  App.container = {
    scope: new Scope(),
    catalog: {
      title: async (key: string) => (key === film.key ? film : key === series.key ? series : null),
      allVersions: (ti: TitleEntity) => (fake.versions.length > 0 ? fake.versions : [new Version(ti.sourceId, ti.container, '')]),
      sharper: () => fake.sharper,
      episodes: async () => fake.episodes,
      detail: async () => series,
      episode: async (id: string) => fake.episodes.find((e) => e.id === id) ?? null,
      files: fake.files,
      filesMissing: () => fake.fileAnswers.size > 0,
      askFiles: async (_t: TitleEntity, go: () => boolean, onEach: () => void) => {
        for (const [id, f] of Array.from(fake.fileAnswers)) {
          await new Promise((r) => setTimeout(r, 100))
          if (!go()) return
          fake.fileAnswers.delete(id)
          fake.files.change(FileInfos.film(id), (it) => it.told(f))
          onEach()
        }
      },
      episodeCopies: async () => {
        if (fake.copiesWaitMs > 0) await new Promise((r) => setTimeout(r, fake.copiesWaitMs))
        return fake.copies
      },
    },
    library: {
      played: async () => {},
      progress: async (id: string) => fake.progress.get(id) ?? null,
      saveMovie: async (_t: TitleEntity, streamId: number, _c: string | null, pos: number, dur: number) => {
        fake.saved.push(`movie ${streamId} ${pos}/${dur}`)
      },
      saveEpisode: async (e: EpisodeEntity, pos: number, dur: number) => {
        fake.saved.push(`episode ${e.id} ${pos}/${dur}`)
      },
      nextEpisode: async (_k: string, after: string) => {
        const i = fake.episodes.findIndex((e) => e.id === after)
        return fake.episodes[i + 1] ?? null
      },
      leftInSeason: async (e: EpisodeEntity) => fake.episodes.filter((x) => x.season === e.season && x.number > e.number).length,
      resumePoint: async () => [fake.episodes[0], 0],
    },
    trends: { originalLanguage: async () => fake.made },
    skips: { forEpisode: async () => fake.segments },
    onlineSubs: {
      get enabled() {
        return fake.online.enabled
      },
      downloadsLeft: () => true,
      saved: async () => null,
      search: async (w: { language: string }) => fake.online.candidates.filter((it) => it.language === w.language),
      download: async (_w: unknown, c: SubCandidate) => {
        fake.online.downloads.push(c.release)
        return new DownloadResult.Done(new SavedSubtitles(SubtitleCues.parseSrt('1\n00:00:01,000 --> 00:00:02,000\nHallo\n'), 25, c.release))
      },
      offset: async () => 0,
      setOffset: async () => {},
    },
    household: { sync: async () => {}, paused: () => void fake.pauses++ },
    sleep: { due: () => false },
    reminders: { due: new MutableStateFlow(null) },
    prefs: {
      get sleepCheck() {
        return new MutableStateFlow(fake.sleepCheck)
      },
      contentNow: async () => new ContentPrefs([Language.DUTCH, Language.FLEMISH, Language.ENGLISH]),
      source: new MutableStateFlow(source),
    },
  } as never
}

const key = (k: Key, action: 'down' | 'up' = 'down', repeatCount = 0): KeyEvent => ({ key: k, action, repeatCount, eventTime: 0, keyCode: 0, native: null })

/** Opens the player and lets it load. */
async function open(intent: PlayerIntent): Promise<PlayerActivity> {
  startActivity(PlayerActivity, intent)
  await vi.advanceTimersByTimeAsync(1)
  return activities.top as unknown as PlayerActivity
}

/** The engine reports the file read: picture, sound and the given subtitle tracks, then ready and playing. */
function read(e: FakeEngine, text: Track[] = [], audio: Track[] = [track('audio', 'a0', { language: 'en', selected: true })]): void {
  e.duration = 600_000
  e.flows.tracks.value = { audio, video: [track('video', 'v0', { selected: true, width: 1920, height: 1080 })], text }
  e.state('ready')
}

beforeEach(() => {
  vi.useFakeTimers()
  Texts.init('en')
  Playback.storage = new MemoryStorage()
  Playback.Quality.reset()
  Playback.lighter.clear()
  Playback.Screen.uhd = false
  Playback.Screen.dv = false
  engines = []
  vi.spyOn(platform, 'createEngine').mockImplementation(() => {
    engine = new FakeEngine()
    engines.push(engine)
    return engine
  })
  container()
  activities.reset()
})

afterEach(() => {
  for (const a of activities.stack.value.slice().reverse()) a.finish()
  activities.reset()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('opening a film', () => {
  it('starts at the saved position, at 0 when finished or when started over', async () => {
    fake.progress.set('m:' + film.key, { positionMs: 60_000, finished: false, streamId: null, container: null })
    await open({ key: film.key })
    expect(engine.mediaItem?.uri).toBe(movieUrl(1000))
    expect(engine.mediaItem?.startPositionMs).toBe(60_000)
    expect(engine.playWhenReady).toBe(true)

    activities.reset()
    await open({ key: film.key, restart: true })
    expect(engine.mediaItem?.startPositionMs).toBe(0)

    activities.reset()
    fake.progress.set('m:' + film.key, { positionMs: 590_000, finished: true, streamId: null, container: null })
    await open({ key: film.key })
    expect(engine.mediaItem?.startPositionMs).toBe(0)
  })

  it('closes when the title is unknown', async () => {
    startActivity(PlayerActivity, { key: 'm:nothing' })
    await vi.advanceTimersByTimeAsync(1)
    expect(activities.stack.value.length).toBe(0)
  })

  it('takes the stream it was given, else the one watched last time, else the sharpest this TV shows', async () => {
    fake.versions = [new Version(1000, 'mp4', ''), new Version(1001, 'mkv', '4K')]
    fake.sharper = [new Version(1001, 'mkv', '4K')]
    Playback.Screen.uhd = true
    await open({ key: film.key })
    expect(engine.mediaItem?.uri).toBe(movieUrl(1001, 'mkv'))

    activities.reset()
    fake.progress.set('m:' + film.key, { positionMs: 5_000, finished: false, streamId: 1000, container: 'mp4' })
    await open({ key: film.key })
    expect(engine.mediaItem?.uri).toBe(movieUrl(1000))

    activities.reset()
    await open({ key: film.key, stream: 1001, container: 'mkv' })
    expect(engine.mediaItem?.uri).toBe(movieUrl(1001, 'mkv'))
  })
})

describe('errors', () => {
  it('retries three times, 1.2, 2.4 and 3.6 s apart, then says it plainly', async () => {
    const a = await open({ key: film.key })
    read(engine)
    engine.currentPosition = 42_000
    engine.clearCalls()
    for (const wait of [1200, 2400, 3600]) {
      engine.fail({ kind: 'network', message: 'x' })
      await vi.advanceTimersByTimeAsync(wait - 1)
      expect(engine.callsOf('prepare')).toEqual([])
      await vi.advanceTimersByTimeAsync(1)
      expect(engine.calls).toEqual(['prepare', 'seekTo 42000', 'play'])
      engine.clearCalls()
      engine.flows.error.value = null
    }
    engine.fail({ kind: 'network', message: 'x' })
    expect(a.ui.error.value).toBe(t('play_failed'))
  })

  it('an automatic sharper film that never showed a picture goes back to the regular one and stays there', async () => {
    fake.versions = [new Version(1000, 'mp4', ''), new Version(1001, 'mkv', '4K')]
    fake.sharper = [new Version(1001, 'mkv', '4K')]
    Playback.Screen.uhd = true
    await open({ key: film.key })
    engine.currentPosition = 7_000
    engine.fail({ kind: 'format', message: 'hevc' })
    await vi.advanceTimersByTimeAsync(1)
    expect(engine.mediaItem?.uri).toBe(movieUrl(1000))
    expect(engine.mediaItem?.startPositionMs).toBe(7_000)
    expect(Playback.Quality.of(film.key)).toBe(Playback.Quality.REGULAR)
  })
})

describe('stalls', () => {
  it('an automatic sharper film that stalls three times in two minutes plays the regular file, told, not remembered', async () => {
    fake.versions = [new Version(1000, 'mp4', ''), new Version(1001, 'mkv', '4K')]
    fake.sharper = [new Version(1001, 'mkv', '4K')]
    Playback.Screen.uhd = true
    const a = await open({ key: film.key })
    read(engine)
    for (let i = 0; i < 2; i++) {
      engine.state('buffering')
      await vi.advanceTimersByTimeAsync(10_000)
      engine.state('ready')
    }
    expect(engine.mediaItem?.uri).toBe(movieUrl(1001, 'mkv'))
    engine.state('buffering')
    await vi.advanceTimersByTimeAsync(1)
    expect(engine.mediaItem?.uri).toBe(movieUrl(1000))
    expect(a.ui.notice.value).toBe(t('lighter_copy'))
    expect(Playback.Quality.of(film.key)).toBe(null)
  })

  it('loading after a skip is no stall', async () => {
    fake.versions = [new Version(1000, 'mp4', ''), new Version(1001, 'mkv', '4K')]
    fake.sharper = [new Version(1001, 'mkv', '4K')]
    Playback.Screen.uhd = true
    await open({ key: film.key })
    read(engine)
    for (let i = 0; i < 4; i++) {
      engine.flows.seeking.value = true
      engine.state('buffering')
      engine.flows.seeking.value = false
      engine.state('ready')
    }
    await vi.advanceTimersByTimeAsync(1)
    expect(engine.mediaItem?.uri).toBe(movieUrl(1001, 'mkv'))
  })

  it('an episode stuck loading for 20 s moves to a lighter copy at the same spot; the season keeps it', async () => {
    fake.copies = [new EpisodeCopy(0, 'e11', 'mp4', 8000), new EpisodeCopy(7, 'x11', 'mp4', 3000), new EpisodeCopy(8, 'y11', 'mp4', 7000)]
    const a = await open({ key: series.key, episode: 'e11' })
    expect(engine.mediaItem?.uri).toBe(episodeUrl('e11'))
    read(engine)
    engine.currentPosition = 300_000
    engine.state('buffering')
    await vi.advanceTimersByTimeAsync(STALL_TOO_LONG_MS + 1)
    expect(engine.mediaItem?.uri).toBe(episodeUrl('x11'))
    expect(engine.mediaItem?.startPositionMs).toBe(300_000)
    expect(a.ui.notice.value).toBe(t('lighter_copy'))
    expect(Playback.lighter.get(series.key + ':1')?.[0]).toBe(7)
    // The next episode starts on that listing straight away.
    fake.copies = [new EpisodeCopy(0, 'e12', 'mp4', 8000), new EpisodeCopy(7, 'x12', 'mp4', 3000)]
    a.dispatchKeyEvent(key(Key.MEDIA_NEXT))
    await vi.advanceTimersByTimeAsync(1)
    expect(engine.mediaItem?.uri).toBe(episodeUrl('x12'))
    expect(engine.mediaItem?.startPositionMs).toBe(0)
  })

  it('with no lighter copy the viewer is told once that the provider is slow', async () => {
    fake.copies = [new EpisodeCopy(0, 'e11', 'mp4', 3000)]
    const a = await open({ key: series.key, episode: 'e11' })
    read(engine)
    for (let i = 0; i < 6; i++) {
      engine.state('buffering')
      await vi.advanceTimersByTimeAsync(1000)
      engine.state('ready')
    }
    expect(a.ui.notice.value).toBe(t('slow_provider'))
    expect(engine.mediaItem?.uri).toBe(episodeUrl('e11'))
  })
})

describe('versions', () => {
  it('lists the film files and switches at the same moment', async () => {
    fake.versions = [new Version(1000, 'mp4', ''), new Version(1001, 'mkv', '4K')]
    const a = await open({ key: film.key })
    read(engine)
    const v = a.ui.versions.value
    expect(v.map((it) => it.selected)).toEqual([true, false])
    engine.currentPosition = 123_000
    v[1]!.select()
    await vi.advanceTimersByTimeAsync(1)
    expect(engine.mediaItem?.uri).toBe(movieUrl(1001, 'mkv'))
    expect(engine.mediaItem?.startPositionMs).toBe(123_000)
    expect(a.ui.versions.value.map((it) => it.selected)).toEqual([false, true])
  })

  it('a series listing chosen in the player is remembered for the series and plays every episode', async () => {
    fake.versions = [new Version(2000, null, ''), new Version(2001, null, '4K')]
    fake.copies = [new EpisodeCopy(0, 'e11', 'mp4', 0), new EpisodeCopy(2001, 'k11', 'mkv', 0)]
    const a = await open({ key: series.key, episode: 'e11' })
    read(engine)
    a.ui.versions.value[1]!.select()
    await vi.advanceTimersByTimeAsync(1)
    expect(engine.mediaItem?.uri).toBe(source.episode('k11', 'mkv'))
    expect(Playback.Quality.of(series.key)).toBe(2001)
  })

  it('another sound is one line under Audio, and the versions are the copies with the sound that is heard', async () => {
    fake.versions = [new Version(1000, 'mp4', 'sub:fa'), new Version(1001, 'mkv', 'dub:fa'), new Version(1002, 'mkv', 'copy', 'dub:fa 4K')]
    const a = await open({ key: film.key })
    read(engine)
    // The subtitled film plays: one copy of that sound, and the dub beside it.
    expect(a.ui.audio.value.map((it) => it.label)).toEqual(['English'])
    expect(a.ui.otherAudio.value.map((it) => it.label)).toEqual(['Persian (dubbed)'])
    expect(a.ui.versions.value).toHaveLength(1)
    engine.currentPosition = 123_000
    a.ui.otherAudio.value[0]!.select()
    await vi.advanceTimersByTimeAsync(1)
    // No 4K on this screen: the regular copy of the dub, where the film was.
    expect(engine.mediaItem?.uri).toBe(movieUrl(1001, 'mkv'))
    expect(engine.mediaItem?.startPositionMs).toBe(123_000)
    // Marked English in the file, as many dubs are: it is the dub all the same.
    read(engine)
    expect(a.ui.audio.value.map((it) => it.label)).toEqual(['Persian (dubbed)'])
    expect(a.ui.versions.value.map((it) => [it.label, it.selected])).toEqual([['Regular', true], ['4K', false]])
    // Back: the sound the first file turned out to have.
    expect(a.ui.otherAudio.value.map((it) => it.label)).toEqual(['English'])
  })

  it('every version stays in the full list (the phone), also when the file switched to says it sounds different', async () => {
    fake.versions = [new Version(1000, 'mp4', 'sub:nl'), new Version(1001, 'mkv', 'copy', 'multi')]
    const a = await open({ key: film.key, stream: 1001 })
    const full = () => a.ui.allVersions.value.map((it) => [it.label, it.selected])
    read(engine, [track('text', 's0', { language: 'nl' })], [track('audio', 'a0', { language: 'en', selected: true }), track('audio', 'a1', { language: 'fr' })])
    expect(full()).toEqual([['Dutch subtitles', false], ['Several languages', true]])
    expect(a.ui.allVersions.value[1]!.detail).toContain('Dutch')
    a.ui.allVersions.value[0]!.select()
    await vi.advanceTimersByTimeAsync(1)
    expect(engine.mediaItem?.uri).toBe(movieUrl(1000, 'mp4'))
    // An English film whose one sound is marked Dutch: no copy with this sound is left.
    read(engine, [], [track('audio', 'a0', { language: 'nl', selected: true })])
    expect(a.ui.versions.value).toHaveLength(1)
    expect(full()).toEqual([['Dutch subtitles', true], ['Several languages', false]])
    engine.currentPosition = 123_000
    a.ui.allVersions.value[1]!.select()
    await vi.advanceTimersByTimeAsync(1)
    expect(engine.mediaItem?.uri).toBe(movieUrl(1001, 'mkv'))
    expect(engine.mediaItem?.startPositionMs).toBe(123_000)
  })

  it('the sound a film was made with says so, and its copies are one list', async () => {
    fake.made = 'en'
    fake.versions = [new Version(1000, 'mp4', 'sub:fa'), new Version(1001, 'mkv', 'en'), new Version(1002, 'mkv', 'dub:fa')]
    const a = await open({ key: film.key })
    read(engine)
    await vi.advanceTimersByTimeAsync(1)
    expect(a.ui.audio.value.map((it) => it.label)).toEqual(['English (original)'])
    expect(a.ui.otherAudio.value.map((it) => it.label)).toEqual(['Persian (dubbed)'])
    expect(a.ui.versions.value.map((it) => [it.label, it.selected])).toEqual([['Regular', true]])
    expect(a.ui.text.value.map((it) => [it.label, it.selected])).toEqual([['Off', false], ['Persian (burned in)', true]])
    // A file that does not say what is spoken: the same line.
    read(engine, [], [track('audio', 'a0', { selected: true })])
    expect(a.ui.audio.value.map((it) => it.label)).toEqual(['English (original)'])
    a.ui.text.value[0]!.select()
    await vi.advanceTimersByTimeAsync(1)
    expect(engine.mediaItem?.uri).toBe(movieUrl(1001, 'mkv'))
    read(engine, [], [track('audio', 'a0', { selected: true })])
    // It does not name its sound: the provider's word, after a second look.
    await vi.advanceTimersByTimeAsync(SETTLE_MS + 1)
    expect(engine.mediaItem?.uri).toBe(movieUrl(1001, 'mkv'))
    expect(a.ui.audio.value.map((it) => it.label)).toEqual(['English (original)'])
    expect(a.ui.text.value.map((it) => [it.label, it.selected])).toEqual([['Off', true], ['Persian (burned in)', false]])
    a.ui.otherAudio.value[0]!.select()
    await vi.advanceTimersByTimeAsync(1)
    read(engine, [], [track('audio', 'a0', { selected: true })])
    expect(a.ui.audio.value.map((it) => it.label)).toEqual(['Persian (dubbed)'])
    expect(a.ui.otherAudio.value.map((it) => it.label)).toEqual(['English (original)'])
  })

  it('a copy the provider says nothing about sounds like the film, and the copies go by their size', async () => {
    fake.versions = [new Version(1000, 'mp4', 'sub:fa'), new Version(1001, 'mkv', 'copy', ''), new Version(1002, 'mkv', 'dub:fa')]
    const a = await open({ key: film.key, stream: 1001 })
    const size = (width: number, height: number) => (engine.flows.videoFormat.value = { width, height, frameRate: 0, codec: null, bitrate: 0 })
    const silent = () => read(engine, [], [track('audio', 'a0', { selected: true })])
    const names = () => a.ui.versions.value.map((it) => [it.label, it.selected])
    silent()
    expect(a.ui.audio.value.map((it) => it.label)).toEqual(['Original'])
    expect(names()).toEqual([['Regular', false], ['Other copy', true]])
    // The size is known a moment after the tracks.
    size(1280, 720)
    expect(names()).toEqual([['Regular', false], ['720p', true]])
    a.ui.versions.value[0]!.select()
    // Chosen, not read yet: the size of the file before is not its own.
    expect(names()).toEqual([['Regular', true], ['720p', false]])
    await vi.advanceTimersByTimeAsync(1)
    silent()
    size(1920, 800)
    expect(names()).toEqual([['1080p', true], ['720p', false]])
  })

  it('says it is loading while the provider is asked, shows each answer, and the next time knows them at once', async () => {
    fake.versions = [new Version(1000, 'mp4', ''), new Version(1001, 'mkv', 'copy', ''), new Version(1002, 'mkv', 'copy', 'multi')]
    fake.fileAnswers = new Map([[1000, new FileInfo(1920, 1080, 'H.264', null, 0)], [1001, new FileInfo(1920, 1080, 'HEVC', null, 0)], [1002, new FileInfo(3840, 2160, 'HEVC', null, 0)]])
    const a = await open({ key: film.key })
    const names = () => a.ui.versions.value.map((it) => it.label)
    read(engine, [], [track('audio', 'a0', { selected: true })])
    expect(names()).toEqual([t('loading'), t('loading'), 'Several languages'])
    await vi.advanceTimersByTimeAsync(101)
    expect(names()).toEqual(['1080p', t('loading'), 'Several languages'])
    await vi.advanceTimersByTimeAsync(201)
    expect(names()).toEqual(['1080p · H.264', '1080p · HEVC', 'Several languages · 4K'])
    // What the player sees is right, whatever the provider said.
    engine.flows.videoFormat.value = { width: 1280, height: 720, frameRate: 0, codec: null, bitrate: 0 }
    expect(names()[0]).toBe('720p')
    expect(fake.files.get(FileInfos.film(1000)).played).toBe(true)
  })

  /** The film as many are listed: Persian subtitles in the picture, and a dub. */
  async function subtitled(): Promise<PlayerActivity> {
    fake.made = 'en'
    fake.versions = [new Version(1000, 'mp4', 'sub:fa'), new Version(1001, 'mkv', 'dub:fa')]
    const a = await open({ key: film.key })
    read(engine, [], [track('audio', 'a0', { language: 'en', selected: true })])
    await vi.advanceTimersByTimeAsync(1)
    engine.currentPosition = 123_000
    return a
  }
  const lines = (a: PlayerActivity): unknown[] => a.ui.text.value.map((it) => [it.label, it.selected])
  const persian = 'Persian (burned in)'

  it('subtitles in the picture go off by playing the dub in its original sound', async () => {
    const a = await subtitled()
    expect(lines(a)).toEqual([['Off', false], [persian, true]])
    a.ui.text.value[0]!.select()
    await vi.advanceTimersByTimeAsync(1)
    expect(engine.mediaItem?.uri).toBe(movieUrl(1001, 'mkv'))
    expect(engine.mediaItem?.startPositionMs).toBe(123_000)
    read(engine, [], [track('audio', 'a0', { language: 'fa', selected: true }), track('audio', 'a1', { language: 'en' })])
    expect(engine.callsOf('selectTrack audio')).toEqual(['selectTrack audio a1'])
    read(engine, [], [track('audio', 'a0', { language: 'fa' }), track('audio', 'a1', { language: 'en', selected: true })])
    expect(lines(a)).toEqual([['Off', true], [persian, false]])
    // And on again, in the sound that is heard.
    engine.currentPosition = 200_000
    a.ui.text.value[1]!.select()
    await vi.advanceTimersByTimeAsync(1)
    expect(engine.mediaItem?.uri).toBe(movieUrl(1000, 'mp4'))
    expect(engine.mediaItem?.startPositionMs).toBe(200_000)
    read(engine, [], [track('audio', 'a0', { language: 'en', selected: true })])
    expect(lines(a)).toEqual([['Off', false], [persian, true]])
    // The dub is still a line under Audio.
    expect(a.ui.otherAudio.value.map((it) => it.label)).toEqual(['Persian (dubbed)'])
  })

  it('a dub without the original sound: back to the picture with subtitles, and never tried again', async () => {
    const a = await subtitled()
    a.ui.text.value[0]!.select()
    await vi.advanceTimersByTimeAsync(1)
    engine.currentPosition = 0
    read(engine, [], [track('audio', 'a0', { language: 'fa', selected: true })])
    await vi.advanceTimersByTimeAsync(SETTLE_MS + 1)
    expect(engine.mediaItem?.uri).toBe(movieUrl(1000, 'mp4'))
    expect(engine.mediaItem?.startPositionMs).toBe(123_000)
    expect(a.ui.notice.value).toBe(t('subs_in_picture_only', 'Persian'))
    read(engine, [], [track('audio', 'a0', { language: 'en', selected: true })])
    expect(lines(a)).toEqual([[persian, true]])
    expect(a.ui.text.value[0]!.detail).toBe(t('subs_in_picture_stay'))
  })

  it('the sound chosen in a dub is there the next time, unless its own button is pressed', async () => {
    fake.made = 'en'
    fake.versions = [new Version(1000, 'mp4', 'dub:fa')]
    const both = (): Track[] => [track('audio', 'a0', { language: 'fa', selected: true }), track('audio', 'a1', { language: 'en' })]
    const a = await open({ key: film.key })
    read(engine, [], both())
    a.ui.audio.value.find((it) => it.label.indexOf('English') === 0)!.select()
    await open({ key: film.key })
    read(engine, [], both())
    expect(engine.callsOf('selectTrack audio')).toEqual(['selectTrack audio a1'])
    await open({ key: film.key, stream: 1000 })
    read(engine, [], both())
    expect(engine.callsOf('selectTrack audio')).toEqual([])
  })

  it('several sounds in one file: the one it was made with says so, commentary does not', async () => {
    fake.made = 'en'
    const a = await open({ key: film.key })
    read(engine, [], [track('audio', 'a0', { language: 'en', selected: true }), track('audio', 'a1', { language: 'nl' }), track('audio', 'a2', { language: 'en', label: 'Commentary' })])
    await vi.advanceTimersByTimeAsync(1)
    const labels = a.ui.audio.value.map((it) => it.label)
    expect(labels.filter((it) => it.indexOf('(original)') >= 0)).toEqual(['English (original)'])
    expect(labels).toContain('Dutch')
  })

  it('the sound chosen in the panel stays when another copy is taken', async () => {
    fake.versions = [new Version(1000, 'mp4', 'nl'), new Version(1001, 'mkv', '4K', 'same')]
    const a = await open({ key: film.key })
    const both = (): Track[] => [track('audio', 'a0', { language: 'en', selected: true }), track('audio', 'a1', { language: 'nl' })]
    read(engine, [], both())
    expect(engine.callsOf('selectTrack')).toEqual([])
    a.ui.audio.value.find((it) => it.label === 'Dutch')!.select()
    expect(engine.callsOf('selectTrack')).toEqual(['selectTrack audio a1'])
    a.ui.versions.value[1]!.select()
    await vi.advanceTimersByTimeAsync(1)
    read(engine, [], both())
    expect(engine.callsOf('selectTrack audio')).toEqual(['selectTrack audio a1', 'selectTrack audio a1'])
  })

  it('the file the player reads describes itself, leaving out what its name says', () => {
    const f = fileInfoOf({ width: 3840, height: 2160, frameRate: 24, codec: 'hvc1.2.4.L150', bitrate: 0 }, 18_000)
    expect(f.describe()).toBe('4K · HEVC · 18.0 Mbps')
    expect(fileInfoOf({ width: 3840, height: 2160, frameRate: 24, codec: 'dvh1.05.06', bitrate: 0 }, 0).describe()).toBe('4K · HEVC · Dolby Vision')
  })
})

describe('the remote', () => {
  it('skipping speeds up the longer you hold, jumps once 0.9 s after the last press, and plays on the bar', async () => {
    const a = await open({ key: film.key })
    read(engine)
    engine.currentPosition = 100_000
    a.ui.visible.value = false
    engine.clearCalls()
    a.dispatchKeyEvent(key(Key.DPAD_RIGHT))
    expect(a.ui.scrubTo.value).toBe(110_000)
    for (let i = 1; i <= 5; i++) a.dispatchKeyEvent(key(Key.DPAD_RIGHT, 'down', i))
    // Four steps of 10 s (repeat 0..3), then 30 s steps (repeat 4, 5).
    expect(a.ui.scrubTo.value).toBe(100_000 + 4 * 10_000 + 2 * 30_000)
    expect(engine.callsOf('seekTo')).toEqual([])
    await vi.advanceTimersByTimeAsync(900)
    expect(engine.callsOf('seekTo')).toEqual(['seekTo 200000'])
    expect(a.ui.scrubTo.value).toBe(null)
    expect(a.ui.seeking.value).toBe(true)
    // Left and right go on skipping; Up goes to the buttons.
    a.dispatchKeyEvent(key(Key.DPAD_LEFT))
    expect(a.ui.scrubTo.value).toBe(190_000)
    a.dispatchKeyEvent(key(Key.DPAD_UP))
    expect(a.ui.seeking.value).toBe(false)
    expect(engine.callsOf('seekTo')).toEqual(['seekTo 200000', 'seekTo 190000'])
  })

  it('keeps the target between 0 and 3 s before the end', async () => {
    const a = await open({ key: film.key })
    read(engine)
    engine.currentPosition = 595_000
    a.ui.visible.value = false
    a.dispatchKeyEvent(key(Key.MEDIA_FAST_FORWARD))
    expect(a.ui.scrubTo.value).toBe(597_000)
  })

  it('Back closes a panel, then cancels a skip, then hides the controls, then leaves', async () => {
    const a = await open({ key: film.key })
    read(engine)
    engine.play()
    a.ui.tracksOpen.value = true
    expect(a.dispatchKeyEvent(key(Key.BACK))).toBe(true)
    expect(a.ui.tracksOpen.value).toBe(false)
    a.ui.visible.value = false
    a.dispatchKeyEvent(key(Key.DPAD_RIGHT))
    expect(a.dispatchKeyEvent(key(Key.BACK))).toBe(true)
    expect(a.ui.scrubTo.value).toBe(null)
    expect(a.ui.visible.value).toBe(true)
    expect(a.dispatchKeyEvent(key(Key.BACK))).toBe(true)
    expect(a.ui.visible.value).toBe(false)
    // Hidden: Back goes on to the screen, whose Back handler closes the activity when the button is let go.
    const back = vi.spyOn(focusEngine, 'onBack')
    a.dispatchKeyEvent(key(Key.BACK))
    a.dispatchKeyEvent(key(Key.BACK, 'up'))
    expect(back).toHaveBeenCalledTimes(1)
  })

  it('OK with the controls hidden pauses and plays; the media keys do too', async () => {
    const a = await open({ key: film.key })
    read(engine)
    a.ui.visible.value = false
    a.dispatchKeyEvent(key(Key.DPAD_CENTER))
    expect(engine.playWhenReady).toBe(false)
    expect(a.ui.visible.value).toBe(true)
    a.dispatchKeyEvent(key(Key.MEDIA_PLAY_PAUSE))
    expect(engine.playWhenReady).toBe(true)
  })

  it('the controls hide 4.5 s after the last key while playing, not while paused', async () => {
    const a = await open({ key: film.key })
    read(engine)
    a.dispatchKeyEvent(key(Key.DPAD_DOWN))
    await vi.advanceTimersByTimeAsync(4000)
    expect(a.ui.visible.value).toBe(true)
    await vi.advanceTimersByTimeAsync(1100)
    expect(a.ui.visible.value).toBe(false)
    engine.pause()
    a.dispatchKeyEvent(key(Key.DPAD_DOWN))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(a.ui.visible.value).toBe(true)
  })
})

describe('saving', () => {
  it('saves every 10 s while playing, and on leaving', async () => {
    const a = await open({ key: film.key })
    read(engine)
    engine.currentPosition = 30_000
    await vi.advanceTimersByTimeAsync(9_998)
    expect(fake.saved).toEqual([])
    await vi.advanceTimersByTimeAsync(2)
    expect(fake.saved).toEqual(['movie 1000 30000/600000'])
    a.finish()
    await vi.advanceTimersByTimeAsync(1)
    expect(fake.saved.length).toBe(2)
    expect(engine.released).toBe(true)
  })

  it('a pause is saved and passed on at once; loading, stopping and the end are no pause', async () => {
    await open({ key: film.key })
    read(engine)
    engine.currentPosition = 30_000
    engine.state('buffering')
    engine.state('ready')
    await vi.advanceTimersByTimeAsync(1)
    expect(fake.pauses).toBe(0)
    engine.pause()
    await vi.advanceTimersByTimeAsync(1)
    expect(fake.saved).toEqual(['movie 1000 30000/600000'])
    expect(fake.pauses).toBe(1)
    engine.play()
    activities.setVisible(false)
    activities.setVisible(true)
    read(engine)
    engine.state('ended')
    await vi.advanceTimersByTimeAsync(1)
    expect(fake.pauses).toBe(1)
  })

  it('stops (closing the connection) when the screen is left, and picks up on return as it was', async () => {
    await open({ key: film.key })
    read(engine)
    activities.setVisible(false)
    expect(engine.callsOf('stop')).toEqual(['stop'])
    engine.clearCalls()
    activities.setVisible(true)
    expect(engine.calls).toEqual(['prepare'])
    expect(engine.playWhenReady).toBe(true)
  })
})

describe('one stream, several devices', () => {
  const others = [{ id: 'phone', name: 'iPhone', quiet: false }]
  let give: (by: string) => Given | null
  let given: Given | null
  let there: typeof others

  beforeEach(() => {
    Elsewhere.forget()
    given = null
    there = []
    Object.assign(App.container, {
      profiles: { active: new MutableStateFlow({ syncId: 'floris' }) },
      room: {
        possible: true,
        get taken() {
          return there.length > 0
        },
        enter: (g: typeof give) => {
          give = g
          return { uses: () => {}, leave: () => {} }
        },
        inTheWay: async () => there,
        take: async () => {
          there = []
          return given
        },
      },
    })
  })

  it('gives the stream away with its place, and keeps that place only once', async () => {
    const a = await open({ key: film.key })
    read(engine)
    engine.currentPosition = 30_000
    expect(give('iPhone')).toEqual({ what: 'm:' + film.key, who: 'floris', at: 30_000 })
    expect(a.ui.elsewhere.value).toMatchObject({ kind: 'gone', name: 'iPhone' })
    expect(engine.callsOf('stop')).toEqual(['stop'])
    engine.state('idle')
    await vi.advanceTimersByTimeAsync(1)
    expect(fake.saved).toEqual(['movie 1000 30000/600000'])
    // The iPhone is further by now: closing this one must not put the old place back.
    a.finish()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(fake.saved.length).toBe(1)
  })

  it('"Not now" on a film that never played here leaves its saved place alone', async () => {
    there = others
    const a = await open({ key: film.key })
    engine.fail({ kind: 'http', status: 403 } as never)
    await vi.advanceTimersByTimeAsync(1)
    expect(a.ui.elsewhere.value).toMatchObject({ kind: 'ask', name: 'iPhone' })
    a.dispatchKeyEvent(key(Key.BACK))
    await vi.advanceTimersByTimeAsync(10)
    expect(fake.saved).toEqual([])
  })

  it('goes on here where the other one was, and saves again from there', async () => {
    const a = await open({ key: film.key })
    read(engine)
    engine.currentPosition = 30_000
    give('iPhone')
    engine.state('idle')
    there = others
    given = { what: 'm:' + film.key, who: 'floris', at: 90_000 }
    engine.clearCalls()
    void (a as unknown as { elsewhere: Elsewhere }).elsewhere.here()
    await vi.advanceTimersByTimeAsync(10)
    expect(a.ui.elsewhere.value).toBeNull()
    expect(engine.callsOf('prepare').length).toBe(1)
    expect(engine.callsOf('seekTo')).toEqual(['seekTo 90000'])
    engine.currentPosition = 95_000
    engine.state('ready')
    a.finish()
    await vi.advanceTimersByTimeAsync(1)
    expect(fake.saved[fake.saved.length - 1]).toBe('movie 1000 95000/600000')
  })

  it('an episode found after the stream went to another device does not open one', async () => {
    fake.versions = [new Version(2000, null, ''), new Version(2001, null, '4K')]
    fake.copies = [new EpisodeCopy(2001, 'k11', 'mkv', 0)]
    fake.copiesWaitMs = 5000
    Playback.Quality.choose(series.key, 2001)
    const a = await open({ key: series.key, episode: 'e11' })
    give('iPhone')
    await vi.advanceTimersByTimeAsync(6000)
    expect(engine.callsOf('prepare')).toEqual([])
    expect(a.ui.elsewhere.value).toMatchObject({ kind: 'gone' })
    a.finish()
    await vi.advanceTimersByTimeAsync(10)
    expect(fake.saved).toEqual([])
  })
})

describe('an episode whose sharper file is still being looked up', () => {
  beforeEach(() => {
    fake.versions = [new Version(2000, null, ''), new Version(2001, null, '4K')]
    fake.copies = [new EpisodeCopy(2001, 'k11', 'mkv', 0)]
    fake.copiesWaitMs = 5000
    Playback.Quality.choose(series.key, 2001)
  })

  it('closed meanwhile: its saved place is left alone', async () => {
    const a = await open({ key: series.key, episode: 'e11' })
    expect(engine.mediaItem).toBe(null)
    a.finish()
    await vi.advanceTimersByTimeAsync(6000)
    expect(fake.saved).toEqual([])
  })

  it('the one before reaches its end meanwhile: the new one is not marked as seen, nor skipped', async () => {
    const a = await open({ key: series.key, episode: 'e11' })
    await vi.advanceTimersByTimeAsync(5000)
    read(engine)
    engine.currentPosition = 595_000
    await vi.advanceTimersByTimeAsync(600)
    a.ui.visible.value = false
    expect(a.ui.floating).toBeInstanceOf(FloatingNext)
    fake.copies = [] // the chosen listing lacks the next episode: its own file, once that is known
    a.dispatchKeyEvent(key(Key.DPAD_CENTER))
    await vi.advanceTimersByTimeAsync(1000)
    expect(a.ui.switching.value).toBe(true)
    engine.state('ended')
    activities.setVisible(false)
    await vi.advanceTimersByTimeAsync(1)
    // Whatever is saved is about the episode the player holds.
    expect(fake.saved.length).toBeGreaterThan(0)
    expect(fake.saved.every((it) => it.indexOf('episode e11 ') === 0)).toBe(true)
    activities.setVisible(true)
    await vi.advanceTimersByTimeAsync(5000)
    expect(a.ui.subtitle.value).toContain('2')
    expect(engine.mediaItem?.uri).toBe(episodeUrl('e12'))
  })
})

describe('skip intro and next episode', () => {
  const ui = () => {
    const u = new VodUi()
    u.next.value = ep(2)
    u.duration.value = 1_800_000
    return u
  }

  it('offers "Skip recap" before "Skip intro", until 1.5 s before its end, by itself for 8 s and then on a key', () => {
    const u = ui()
    u.segments.value = new Segments({ first: 60_000, last: 120_000 }, { first: 0, last: 30_000 }, 1_700_000)
    u.position.value = 10_000
    u.skipFresh.value = true
    expect(u.floating).toEqual(new FloatingSkip('skip_recap', 30_000))
    u.position.value = 28_600
    expect(u.floating).toBe(null)
    u.position.value = 61_000
    expect(u.floating).toEqual(new FloatingSkip('skip_intro', 120_000))
    u.skipFresh.value = false
    u.visible.value = false
    expect(u.floating).toBe(null)
    u.visible.value = true
    expect(u.floating).toBeInstanceOf(FloatingSkip)
  })

  it('counts down 10 s from the credits, or the last seconds of a file without credits', () => {
    const u = ui()
    u.segments.value = new Segments(null, null, 1_700_000)
    u.position.value = 1_703_000
    expect(u.inCredits).toBe(true)
    expect(u.floating).toEqual(new FloatingNext(7))
    u.stayInCredits.value = true
    expect(u.floating).toBe(null)
    const v = ui()
    v.position.value = 1_800_000 - 6_500
    expect(v.nearEnd).toBe(true)
    expect(v.nextIn).toBe(6)
    v.switching.value = true
    expect(v.floating).toBe(null)
  })

  it('looks up skip times once the length is known, and the countdown starts the next episode', async () => {
    fake.segments = new Segments(null, null, 1_000_000)
    const a = await open({ key: series.key, episode: 'e11' })
    read(engine)
    engine.duration = 1_800_000
    engine.currentPosition = 999_000
    await vi.advanceTimersByTimeAsync(600)
    expect(a.ui.segments.value?.creditsAt).toBe(1_000_000)
    engine.currentPosition = 1_000_000 + AUTO_NEXT_MS
    await vi.advanceTimersByTimeAsync(500)
    expect(engine.mediaItem?.uri).toBe(episodeUrl('e12'))
    expect(fake.saved).toContain('episode e11 1800000/1800000')
  })

  it('Back during the credits card keeps you in the episode; OK starts the next one', async () => {
    fake.segments = new Segments(null, null, 1_000_000)
    const a = await open({ key: series.key, episode: 'e11' })
    read(engine)
    engine.duration = 1_800_000
    engine.currentPosition = 1_002_000
    await vi.advanceTimersByTimeAsync(1000)
    a.ui.visible.value = false
    expect(a.ui.floating).toBeInstanceOf(FloatingNext)
    a.dispatchKeyEvent(key(Key.BACK))
    expect(a.ui.stayInCredits.value).toBe(true)
    expect(a.ui.floating).toBe(null)
    expect(activities.stack.value.length).toBe(1)
    a.ui.stayInCredits.value = false
    a.dispatchKeyEvent(key(Key.DPAD_CENTER))
    await vi.advanceTimersByTimeAsync(1)
    expect(engine.mediaItem?.uri).toBe(episodeUrl('e12'))
  })

  it('OK pressed many times on "Next episode" goes one episode on, and leaves the new one alone', async () => {
    fake.segments = new Segments(null, null, 1_000_000)
    const a = await open({ key: series.key, episode: 'e11' })
    read(engine)
    engine.duration = 1_800_000
    engine.currentPosition = 1_002_000
    await vi.advanceTimersByTimeAsync(1000)
    a.ui.visible.value = false
    for (let i = 0; i < 8; i++) {
      a.dispatchKeyEvent(key(Key.DPAD_CENTER))
      a.dispatchKeyEvent(key(Key.MEDIA_NEXT))
      await vi.advanceTimersByTimeAsync(250)
    }
    expect(engine.mediaItem?.uri).toBe(episodeUrl('e12'))
    expect(engine.playWhenReady).toBe(true)
    expect(fake.saved.some((it) => it.indexOf('episode e12') === 0)).toBe(false)
    // It plays for a while: Next is a choice again.
    read(engine)
    engine.currentPosition = 5_000
    await vi.advanceTimersByTimeAsync(3000)
    a.dispatchKeyEvent(key(Key.MEDIA_NEXT))
    await vi.advanceTimersByTimeAsync(1)
    expect(engine.mediaItem?.uri).toBe(episodeUrl('e13'))
  })

  it('left while the credits roll, an episode is saved as seen', async () => {
    fake.segments = new Segments(null, null, 1_600_000)
    const a = await open({ key: series.key, episode: 'e11' })
    read(engine)
    engine.duration = 1_800_000
    engine.currentPosition = 1_602_000
    await vi.advanceTimersByTimeAsync(1000)
    a.finish()
    await vi.advanceTimersByTimeAsync(1)
    expect(fake.saved[fake.saved.length - 1]).toBe('episode e11 1800000/1800000')
  })

  it('asks "Still watching?" before the third episode in a row that nobody touched the remote for', async () => {
    fake.episodes = [ep(1), ep(2), ep(3), ep(4), ep(5)]
    const a = await open({ key: series.key, episode: 'e11' })
    for (let i = 0; i < 2; i++) {
      read(engine)
      engine.state('ended')
      await vi.advanceTimersByTimeAsync(1)
    }
    expect(engine.mediaItem?.uri).toBe(episodeUrl('e13'))
    read(engine)
    engine.state('ended')
    await vi.advanceTimersByTimeAsync(1)
    expect(a.ui.stillWatching.value).toBe(true)
    expect(engine.mediaItem?.uri).toBe(episodeUrl('e13'))
    // A key is someone: Keep watching plays on and starts the count again.
    ;(a as unknown as { keepWatching(): void }).keepWatching()
    await vi.advanceTimersByTimeAsync(1)
    expect(a.ui.stillWatching.value).toBe(false)
    expect(engine.mediaItem?.uri).toBe(episodeUrl('e14'))
  })

  it('a film ends: saved as finished, and the player closes', async () => {
    await open({ key: film.key })
    read(engine)
    engine.state('ended')
    await vi.advanceTimersByTimeAsync(1)
    expect(fake.saved).toContain('movie 1000 600000/600000')
    expect(activities.stack.value.length).toBe(0)
  })
})

describe('sound and subtitles', () => {
  const sub = (id: string, language: string | null, fields: Partial<Track> = {}) => track('text', id, { language, ...fields })

  it('lists Off first, the viewer\'s languages first, folds the rest of a long list, and picks Dutch by itself', async () => {
    const a = await open({ key: film.key })
    await vi.advanceTimersByTimeAsync(1)
    read(engine, [
      sub('t0', 'de'),
      sub('t1', 'en', { label: 'English SDH', hearingImpaired: true }),
      sub('t2', 'fr'),
      sub('t3', 'nl'),
      sub('t4', 'es'),
      sub('t5', 'it'),
      sub('t6', 'nl', { forced: true }),
      sub('t7', 'pl', { supported: false }),
    ])
    expect(engine.callsOf('selectTrack')).toEqual(['selectTrack text t3'])
    const text = a.ui.text.value
    expect(text.map((o) => o.label)).toEqual(['Off', 'Dutch', 'Dutch · ' + t('track_forced'), 'English (CC)', 'German', 'French', 'Spanish', 'Italian'])
    expect(text.map((o) => o.selected)).toEqual([false, true, false, false, false, false, false, false])
    expect(text.map((o) => o.folded)).toEqual([false, false, false, false, true, true, true, true])
    text[0]!.select()
    expect(a.ui.text.value[0]!.selected).toBe(true)
  })

  it('names subtitles for the hard of hearing (CC): when the file says so, or once their lines have been seen', async () => {
    const a = await open({ key: film.key })
    await vi.advanceTimersByTimeAsync(1)
    const names = () => a.ui.text.value.map((o) => o.label)
    const tracks = [sub('t0', 'en', { selected: true }), sub('t1', 'en'), sub('t2', 'nl', { label: 'Nederlands' }), sub('t3', 'de', { hearingImpaired: true }), sub('t4', 'fr', { label: 'French commentary by the whole cast' })]
    read(engine, tracks)
    expect(names().filter((it) => it.startsWith('English'))).toEqual(['English', 'English 2'])
    expect(names()).toContain('Dutch')
    expect(names()).toContain('German (CC)')
    expect(names().find((it) => it.startsWith('French'))).toContain('ommentary')
    engine.selectTrack('text', 't0')
    const show = (...text: string[]) => (engine.flows.cues.value = text.map((it) => ({ text: it }) as Cue))
    show('Hello', '[door slams]')
    show('[door slams]')
    show('(SIGHS) No.')
    expect(names()).toContain('English 2')
    // Not under the viewer's eyes: the panel is open.
    a.ui.tracksOpen.value = true
    show('[MAN] Hello')
    expect(names()).toContain('English 2')
    a.ui.tracksOpen.value = false
    show('Yes')
    expect(names()).toContain('English 2')
    show('[MAN] Bye')
    expect(names().filter((it) => it.startsWith('English'))).toEqual(expect.arrayContaining(['English', 'English (CC)']))
  })

  it('prefers English sound when the file has it', async () => {
    await open({ key: film.key })
    read(engine, [], [track('audio', 'a0', { language: 'nl', selected: true }), track('audio', 'a1', { language: 'eng' })])
    expect(engine.callsOf('selectTrack')).toEqual(['selectTrack audio a1'])
  })

  it('a file without the viewer\'s subtitles gets them from OpenSubtitles after 4 s, the file\'s own tracks off', async () => {
    fake.online.enabled = true
    fake.online.candidates = [new SubCandidate(1, 'nl', 'Big.Film.2008.1080p', 25, 900, true)]
    const a = await open({ key: film.key })
    await vi.advanceTimersByTimeAsync(1)
    read(engine, [sub('t0', 'de')])
    await vi.advanceTimersByTimeAsync(3_999)
    expect(fake.online.downloads).toEqual([])
    await vi.advanceTimersByTimeAsync(10)
    expect(fake.online.downloads).toEqual(['Big.Film.2008.1080p'])
    expect(a.ui.onlineOn.value).toBe(true)
    expect(a.ui.online.value?.language).toBe('nl')
    expect(engine.callsOf('selectTrack text')).toEqual(['selectTrack text null'])
    expect(a.ui.notice.value).toBe(t('online_subs_found', 'Dutch'))
    expect(a.ui.text.value.map((o) => o.label)).toEqual(['Off', 'German', t('track_online', 'Dutch')])
    // Timing: 0.1 s a step, at most a minute.
    const shift = a.ui.shiftSubs.value!
    shift(1)
    shift(1)
    expect(a.ui.subOffset.value).toBe(200)
    for (let i = 0; i < 700; i++) shift(-1)
    expect(a.ui.subOffset.value).toBe(-60_000)
  })

  it('waits for a TV that has yet to tell the subtitles inside the file: no download when they turn out to be there', async () => {
    fake.online.enabled = true
    fake.online.candidates = [new SubCandidate(1, 'nl', 'Big.Film.2008.1080p', 25, 900, true)]
    const a = await open({ key: film.key })
    await vi.advanceTimersByTimeAsync(1)
    read(engine)
    engine.flows.tracks.value = { ...engine.flows.tracks.value, text: [], textPending: true }
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fake.online.downloads).toEqual([])
    engine.flows.tracks.value = { audio: engine.flows.tracks.value.audio, video: engine.flows.tracks.value.video, text: [sub('tv0', 'en'), sub('tv1', 'dut')] }
    await vi.advanceTimersByTimeAsync(10_000)
    expect(engine.callsOf('selectTrack text')).toEqual(['selectTrack text tv1'])
    expect(fake.online.downloads).toEqual([])
    expect(a.ui.onlineOn.value).toBe(false)
  })

  it('searching online gives a tab per language, opened at the first with something in it', async () => {
    fake.online.enabled = true
    fake.online.candidates = [new SubCandidate(1, 'en', 'Big.Film.A', 25, 900, true), new SubCandidate(2, 'en', 'Big.Film.B', 25, 9, false)]
    const a = await open({ key: film.key })
    read(engine)
    a.ui.searchOnline.value!()
    await vi.advanceTimersByTimeAsync(1)
    expect(a.ui.onlineResults.value!.map((it) => [it.language, it.files.length])).toEqual([['Dutch', 0], ['English', 2]])
    expect(a.ui.onlineTab.value).toBe(1)
    // The tab says the language: the line does not repeat it.
    expect(a.ui.onlineResults.value![1]!.files.map((it) => [it.label, it.detail])).toEqual([[t('best_match'), 'Big.Film.A'], [t('option_n', 2), 'Big.Film.B']])
    expect(a.ui.onlineResults.value![1]!.files[0]!.badges).toContain('900×')
    expect(a.ui.onlineResults.value![1]!.files[0]!.detail).not.toContain('English')
  })

  it('a file whose sound is already the viewer\'s language gets nothing added', async () => {
    fake.online.enabled = true
    fake.online.candidates = [new SubCandidate(1, 'nl', 'x', 25, 900, true)]
    await open({ key: film.key })
    await vi.advanceTimersByTimeAsync(1)
    read(engine, [], [track('audio', 'a0', { language: 'nld', selected: true })])
    await vi.advanceTimersByTimeAsync(5_000)
    expect(fake.online.downloads).toEqual([])
  })

  it('names a language in all its spellings', () => {
    expect(codes('nl')).toEqual(['nl', 'nld', 'dut'])
    expect(codes('en')).toEqual(['en', 'eng'])
  })
})
