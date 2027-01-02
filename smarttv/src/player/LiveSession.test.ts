// LiveSession's rules, played against a FakeEngine: tuning, the retry ladder, stalls, pause into catch-up,
// replays, skipping, holding the one stream, counting as watching, and the track lists.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppContainer } from '../App'
import { CopyFact } from '../core/ChannelCopies'
import { ChannelEntity, type ProgrammeEntity } from '../data/db/Entities'
import type { ChannelSettingEntity } from '../data/db/LiveUser'
import { ChannelVersion, LiveChannel, Snapshot } from '../data/LiveChannels'
import { Watching } from '../data/Watching'
import { Source } from '../data/xtream/Xtream'
import { MutableStateFlow } from '../kit/flow'
import { t, Texts } from '../ui/Texts'
import { track, type PlayerError, type VideoFormat } from './engine/Engine'
import { FakeEngine } from './engine/FakeEngine'
import { CLIP_LAG_MS, LiveSession, PictureSize } from './LiveSession'

const HOST = 'http://p'

function copy(id: number, name: string, archive: boolean): ChannelEntity {
  return ChannelEntity({ id, name, search: name.toLowerCase(), logo: null, groupId: 'g', epgId: null, num: id, sort: id, archive, gen: 0 })
}

/** Channel "a" in two versions (Full HD first, then HD) with catch-up; channel "b" without. */
const a1 = copy(1, 'A FHD', true)
const a2 = copy(2, 'A HD', true)
const b1 = copy(3, 'B HD', false)
const A = new LiveChannel('a', 'A', null, [a1, a2], 1, ['g'])
const B = new LiveChannel('b', 'B', null, [b1], 2, ['g'])
/** What the viewer said is spoken, by copy. */
const spoken = new Map<number, string | null>()
const versionsOf = (ch: LiveChannel) =>
  ch.copies.map((it) => new ChannelVersion(it, it.name.split(' ')[1] as string, it.name.indexOf('FHD') >= 0 ? 3 : 2, it.name, new CopyFact(0, [], spoken.get(it.id) ?? null)))

const network: PlayerError = { kind: 'network', message: 'dropped' }

function container() {
  const settings = new Map<string, ChannelSettingEntity>()
  const saved: unknown[] = []
  const learned: unknown[][] = []
  const programmes: ProgrammeEntity[] = []
  const c = {
    live: {
      snapshot: async () => new Snapshot([A, B], []),
      versions: async (ch: LiveChannel) => versionsOf(ch),
      broadcastOf: async () => null,
      offered: (ch: LiveChannel) => versionsOf(ch),
      setting: async (family: string) => settings.get(family) ?? null,
      learned: async (ch: LiveChannel, v: ChannelVersion, lines: number, heard: readonly string[]) => {
        learned.push([ch.family, v.copy.id, lines, heard.join(',')])
        return true
      },
      speaks: async (_ch: LiveChannel, v: ChannelVersion, l: string | null) => {
        spoken.set(v.copy.id, l)
        return true
      },
      choose: async (ch: LiveChannel, v: ChannelVersion) => c.live.saveSetting(ch.family, (it: ChannelSettingEntity) => ({ ...it, version: v.label })),
      saveSetting: async (family: string, change: (s: ChannelSettingEntity) => ChannelSettingEntity) => {
        settings.set(family, change(settings.get(family) ?? { family, aspect: 0, version: null, audio: null, subtitles: null, updatedAt: 0 }))
      },
    },
    prefs: {
      liveExt: async () => 'ts',
      lastChannel: async () => [null, null],
      lastFamily: async () => null,
      saveLastFamily: async () => {},
      saveLastChannel: async () => {},
      source: new MutableStateFlow(new Source(HOST, 'u', 'pw')),
      serverZone: async () => 'UTC',
    },
    epg: { upcoming: async () => programmes },
    library: { favoriteChannelIds: () => new MutableStateFlow<ReadonlySet<number>>(new Set([3])), playedLive: async () => {} },
    scope: { launch: (block: () => unknown) => void block() },
    user: { live: () => ({ watch: async () => null, saveWatch: async (h: unknown) => void saved.push(h) }) },
    profiles: { id: async () => 1 },
    liveLibrary: { changed: () => {} },
  }
  return { c: c as unknown as AppContainer, settings, saved, learned, programmes }
}

describe('LiveSession', () => {
  let engine: FakeEngine
  let session: LiveSession
  let fixture: ReturnType<typeof container>
  const host = {}

  /** Lets launched work and timers run. */
  const run = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
  const opened = () => engine.callsOf('setMediaItem').map((it) => it.slice('setMediaItem '.length))

  beforeEach(async () => {
    vi.useFakeTimers()
    spoken.clear()
    vi.setSystemTime(new Date('2026-12-17T20:00:00Z'))
    Texts.init('en')
    engine = new FakeEngine()
    fixture = container()
    session = new LiveSession(fixture.c, () => engine)
    session.attach(host)
    await session.start(1)
    await run()
  })

  afterEach(() => {
    session.close()
    vi.useRealTimers()
  })

  it('tunesAndPlays', () => {
    expect(opened()).toEqual([`${HOST}/live/u/pw/1.ts`])
    expect(engine.mediaItem?.live).toBe(true)
    expect(engine.playWhenReady).toBe(true)
    expect(session.state.current.value).toBe(A)
    expect(session.state.version.value?.copy.id).toBe(1)
    expect(session.state.buffering.value).toBe(true)
    engine.state('ready')
    expect(session.state.buffering.value).toBe(false)
    expect(session.state.opened.value).toBe(1)
    expect(session.state.favorites.value).toEqual(new Set(['b']))
  })

  it('startedIsTrueOnlyOnceTheStreamOpenedLastHasPlayed', async () => {
    expect(session.state.started.value).toBe(false)
    engine.state('ready')
    expect(session.state.started.value).toBe(true)
    // A channel that is tuned, and every attempt at it that fails, is not started: the picture still holds the last frame before.
    session.tune(B, true)
    expect(session.state.started.value).toBe(false)
    await run(100)
    engine.fail(network)
    await run(900)
    expect(session.state.started.value).toBe(false)
    engine.state('ready')
    expect(session.state.started.value).toBe(true)
    // Watching a programme from its start is a stream of its own.
    session.replay(B, { channelId: 3, start: Date.now() - 3600_000, stop: Date.now(), title: 'News', subtitle: null } as ProgrammeEntity)
    expect(session.state.started.value).toBe(false)
  })

  it('learnsWhatAVersionSendsWhileItPlaysLive', async () => {
    const wide = (width: number, height: number) => {
      engine.flows.videoFormat.value = { width, height } as VideoFormat
    }
    wide(1920, 1080)
    await run(1000)
    expect(fixture.learned).toEqual([]) // still loading: the format can be of the stream before
    engine.state('ready')
    await run(3000)
    expect(fixture.learned).toEqual([['a', 1, 1080, '']])
    engine.flows.tracks.value = {
      audio: [track('audio', '1', { language: 'nl-NL', selected: true }), track('audio', '2', { language: 'en' }), track('audio', '3', { language: 'und' })],
      video: [],
      text: [],
    }
    await run(1000)
    expect(fixture.learned[1]).toEqual(['a', 1, 1080, 'nl,en'])
    // A replay can come from another copy.
    session.replay(A, { channelId: 1, start: Date.now() - 3600_000, stop: Date.now(), title: 'News', subtitle: null } as ProgrammeEntity)
    await run(100)
    wide(1280, 720)
    engine.state('ready')
    await run(2000)
    expect(fixture.learned.length).toBe(2)
  })

  it('theLanguageSaidOfAVersionShowsAtOnceAndTheSameAgainTakesItBack', async () => {
    engine.state('ready')
    session.setSpoken('nl')
    await run()
    expect(session.state.version.value?.languages).toEqual(['nl'])
    session.setSpoken('nl')
    await run()
    expect(session.state.version.value?.languages).toEqual([])
    expect(opened().length).toBe(1)
  })

  it('zapsWithAPauseAndRemembersThePrevious', async () => {
    session.tune(B)
    await run(200)
    expect(opened().length).toBe(1) // held up/down waits a beat
    await run(100)
    expect(opened()[1]).toBe(`${HOST}/live/u/pw/3.ts`)
    expect(session.state.previous.value).toBe(A)
  })

  it('retriesThenSwitchesFormatThenVersionThenGivesUp', async () => {
    engine.fail(network)
    await run(900)
    expect(opened()[1]).toBe(`${HOST}/live/u/pw/1.ts`)
    engine.fail(network)
    await run(1800)
    expect(opened()[2]).toBe(`${HOST}/live/u/pw/1.m3u8`) // the second attempt switches container format
    engine.fail(network)
    expect(session.state.version.value?.copy.id).toBe(2) // after that the next version
    expect(session.state.hint.value).toBe(t('version_moved', 'HD'))
    await run(900)
    expect(opened()[3]).toBe(`${HOST}/live/u/pw/2.ts`) // and every version starts on the best container
    for (let i = 1; i <= 6; i++) {
      engine.fail(network)
      await run(8000)
      expect(session.state.problem.value).toBeNull()
    }
    engine.fail(network)
    expect(session.state.problem.value).toBe(t('channel_down'))
    // Still trying: a channel may come back. Less often, not to be shut out by the provider.
    await run(19_000)
    expect(opened().length).toBe(10)
    await run(1000)
    expect(opened().length).toBe(11)
  })

  it('aSlowChannelThatComesWhileTheNextTryWaitsKeepsItsFormat', async () => {
    engine.state('buffering')
    while (opened().length < 2) await run(1000) // stuck: opened again
    engine.state('buffering')
    await run(15_500) // stuck again: the other format is next, after a short wait
    expect(opened().length).toBe(2)
    engine.state('ready')
    await run(5000)
    expect(opened().length).toBe(2)
    session.tune(B, true)
    await run(100)
    expect(opened()[2]).toBe(`${HOST}/live/u/pw/3.ts`)
  })

  it('aPictureBeyondTheBoxMovesOnAtOnce', async () => {
    engine.fail({ kind: 'decoder', message: '' })
    expect(session.state.version.value?.copy.id).toBe(2)
    await run()
    expect(opened()[1]).toBe(`${HOST}/live/u/pw/2.ts`)
    // Tracks that say the same: the last version left is retried, not skipped.
    engine.flows.tracks.value = { audio: [], video: [track('video', 'v', { supported: false })], text: [] }
    await run(900)
    expect(opened()[2]).toBe(`${HOST}/live/u/pw/2.ts`)
  })

  it('threeStallsInTwoMinutesMoveToALighterVersion', async () => {
    engine.state('ready')
    engine.state('buffering')
    engine.state('ready')
    await run(30_000)
    engine.state('buffering')
    engine.state('ready')
    expect(session.state.version.value?.copy.id).toBe(1)
    engine.state('buffering')
    expect(session.state.version.value?.copy.id).toBe(2)
    expect(session.state.hint.value).toBe(t('version_moved', 'HD'))
    await run()
    expect(opened()[opened().length - 1]).toBe(`${HOST}/live/u/pw/2.ts`)
  })

  it('stallsSpreadOverMoreThanTwoMinutesDoNot', async () => {
    engine.state('ready')
    for (let i = 0; i < 3; i++) {
      engine.state('buffering')
      engine.state('ready')
      await run(70_000)
    }
    expect(session.state.version.value?.copy.id).toBe(1)
  })

  it('aShortPausePlaysOnFromMemory', async () => {
    engine.state('ready')
    session.pause()
    expect(session.state.paused.value).toBe(true)
    expect(session.state.behind.value).toBe(true)
    await run(10_000)
    session.resume()
    expect(engine.callsOf('play').length).toBe(1)
    expect(opened().length).toBe(1)
    await run(1000)
    expect(session.state.lagMs.value).toBeGreaterThanOrEqual(10_000)
    expect(session.state.behind.value).toBe(true)
  })

  it('aLongPauseGoesOnFromCatchUp', async () => {
    engine.state('ready')
    const pausedAt = Date.now()
    session.pause()
    await run(45_000)
    session.resume()
    await run()
    const from = pausedAt - (pausedAt % 60_000)
    expect(opened()[1]).toMatch(new RegExp(`^${HOST}/timeshift/u/pw/\\d+/[^/]+/1\\.m3u8$`))
    expect(engine.mediaItem?.startPositionMs).toBe(pausedAt - from)
    expect(engine.mediaItem?.live).toBe(false)
    expect(session.state.behind.value).toBe(true)
    expect(session.state.paused.value).toBe(false)
    expect(session.position()).toBe(pausedAt)
    // The picture plays on from there: the lag stays the length of the pause.
    engine.state('ready')
    engine.currentPosition += 5000
    await run(5000)
    expect(session.state.lagMs.value).toBe(45_000)
    session.goLive()
    await run()
    expect(session.state.behind.value).toBe(false)
    expect(opened()[2]).toBe(`${HOST}/live/u/pw/1.ts`)
  })

  it('aChannelWithoutCatchUpRewindsOnlyAsFarAsTheStream', async () => {
    session.tune(B, true)
    await run()
    engine.state('ready')
    engine.currentPosition = 3000
    session.skip(-30_000)
    expect(session.state.hint.value).toBe(t('no_rewind'))
    engine.currentPosition = 60_000
    session.skip(-30_000)
    expect(engine.callsOf('seekTo')).toEqual(['seekTo 30000'])
    expect(session.state.behind.value).toBe(true)
    expect(session.state.lagMs.value).toBe(30_000)
    // Ahead past the live moment: live again.
    session.skip(30_000)
    await run()
    expect(session.state.behind.value).toBe(false)
  })

  it('skipsBackIntoCatchUp', async () => {
    engine.state('ready')
    session.skip(-30_000)
    await run()
    expect(opened()[1]).toContain('/timeshift/')
    expect(session.state.behind.value).toBe(true)
    // Within the piece already open: a seek, not a new address.
    engine.state('ready')
    session.skip(-30_000)
    expect(opened().length).toBe(2)
    expect(engine.callsOf('seekTo').length).toBe(1)
  })

  it('replaysAProgrammeFromItsStart', async () => {
    const start = Date.now() - 2 * 3600_000
    const p = { channelId: 1, start, stop: start + 3600_000, title: 'News', subtitle: null } as ProgrammeEntity
    session.replay(A, p)
    await run()
    expect(session.state.replay.value).toBe(p)
    // The time is the programme's own, not the clock's.
    engine.currentPosition = 90_000
    expect(session.position()).toBe(p.start + 90_000)
    engine.currentPosition = 0
    expect(opened()[1]).toBe(`${HOST}/timeshift/u/pw/65/2026-12-17:18-00/1.m3u8`)
    engine.state('ready')
    session.skip(30_000)
    expect(engine.callsOf('seekTo')).toEqual(['seekTo 30000'])
    engine.fail(network)
    expect(session.state.problem.value).toBe(t('replay_failed'))
  })

  it('aReplayThatPlayedToItsEndGoesToLive', async () => {
    const start = Date.now() - 2 * 3600_000
    const p = { channelId: 1, start, stop: start + 3600_000, title: 'News', subtitle: null } as ProgrammeEntity
    session.replay(A, p)
    await run()
    engine.state('ready')
    engine.currentPosition = 3600_000
    engine.state('ended')
    await run()
    expect(session.state.problem.value).toBeNull()
    expect(session.state.replay.value).toBeNull()
    expect(opened()[opened().length - 1]).not.toContain('/timeshift/')
  })

  it('aReplayThatStopsHalfwayIsAProblem', async () => {
    const start = Date.now() - 2 * 3600_000
    const p = { channelId: 1, start, stop: start + 3600_000, title: 'News', subtitle: null } as ProgrammeEntity
    session.replay(A, p)
    await run()
    engine.state('ready')
    engine.currentPosition = 600_000
    engine.state('ended')
    expect(session.state.problem.value).toBe(t('replay_failed'))
  })

  it('aProgrammeStillOnTvGoesOnWithANewPieceWhenTheFirstRunsOut', async () => {
    const start = Date.now() - 30 * 60_000
    const p = { channelId: 1, start, stop: start + 3600_000, title: 'News', subtitle: null } as ProgrammeEntity
    session.replay(A, p)
    await run()
    engine.state('ready')
    await run(10 * 60_000)
    engine.currentPosition = 30 * 60_000
    engine.state('ended')
    await run()
    expect(session.state.problem.value).toBeNull()
    expect(session.state.behind.value).toBe(true)
    expect(opened()[opened().length - 1]).toContain('/timeshift/')
    expect(opened().length).toBe(3)
  })

  it('skippingAReplayPastTheLiveMomentGoesToLive', async () => {
    const start = Date.now() - 60_000
    const p = { channelId: 1, start, stop: start + 3600_000, title: 'News', subtitle: null } as ProgrammeEntity
    session.replay(A, p)
    await run()
    engine.state('ready')
    engine.currentPosition = 40_000
    session.skip(30_000)
    await run()
    expect(session.state.replay.value).toBeNull()
    expect(opened()[opened().length - 1]).not.toContain('/timeshift/')
  })

  it('theGuideIsReadLaterWhenThePageClosedBeforeItWas', async () => {
    const on = { channelId: 1, start: Date.now() - 10_000, stop: Date.now() + 3600_000, title: 'On now', subtitle: null } as ProgrammeEntity
    fixture.programmes.push(on)
    session.tune(B, true)
    session.detach(host)
    await run()
    session.state.guideOf = 'a'
    session.state.programmes.value = []
    session.attach(host)
    await run()
    engine.state('ready')
    await run(1000)
    expect(session.state.programmes.value.map((it) => it.title)).toEqual(['On now'])
    expect(session.state.guideOf).toBe('b')
  })

  it('anEmptyGuideIsLookedAtAgain', async () => {
    engine.state('ready')
    await run(2000)
    expect(session.state.programmes.value).toEqual([])
    fixture.programmes.push({ channelId: 1, start: Date.now() - 10_000, stop: Date.now() + 3600_000, title: 'On now', subtitle: null } as ProgrammeEntity)
    await run(21_000)
    expect(session.state.programmes.value.map((it) => it.title)).toEqual(['On now'])
  })

  it('behindLiveTheProgrammeOnScreenIsTheOneOfThatMoment', async () => {
    const now = Date.now()
    const before = { channelId: 1, start: now - 3600_000, stop: now - 10_000, title: 'Before', subtitle: null } as ProgrammeEntity
    const on = { channelId: 1, start: now - 10_000, stop: now + 3600_000, title: 'On now', subtitle: null } as ProgrammeEntity
    fixture.programmes.push(before, on)
    session.skip(-30_000)
    await run()
    expect(session.state.passed.value?.title).toBe('Before')
    session.goLive()
    await run()
    expect(session.state.passed.value).toBeNull()
  })

  it('aClipPlaysFromCatchUpAndReturnsToLive', async () => {
    const at = Date.now() - 10 * 60_000
    expect(session.playClip(at, 'goal')).toBe(true)
    await run()
    expect(opened()[1]).toContain('/timeshift/')
    expect(session.state.clip.value?.from).toBe(at + CLIP_LAG_MS - 25_000)
    engine.state('ready')
    engine.currentPosition += 60_000
    await run(1000)
    expect(session.state.clip.value).toBeNull()
    expect(opened()[2]).toBe(`${HOST}/live/u/pw/1.ts`)
    // Too recent, or a channel without catch-up: no clip.
    expect(session.playClip(Date.now(), 'goal')).toBe(false)
    expect(await session.clipSources(at, B)).toEqual([])
    const sources = await session.clipSources(at)
    expect(sources.map((it) => it.copy)).toEqual([1, 2])
  })

  it('holdsAndReleasesTheOneStream', async () => {
    engine.state('ready')
    session.hold()
    expect(engine.callsOf('stop').length).toBe(1)
    session.release()
    await run()
    expect(opened()[1]).toBe(`${HOST}/live/u/pw/1.ts`)
    session.hold()
    session.forgetHold()
    session.release()
    await run()
    expect(opened().length).toBe(2)
  })

  it('countsAsWatchingOnlyInFullScreenAndClosesWhenNothingShowsIt', async () => {
    const before = Watching.open.value
    session.detach(host)
    await run()
    expect(Watching.open.value).toBe(before - 1)
    expect(engine.callsOf('stop').length).toBe(1)
    const page = {}
    session.attach(page, false)
    expect(Watching.open.value).toBe(before - 1)
    await run()
    expect(opened().length).toBe(2) // opened again
    session.attach(host)
    expect(Watching.open.value).toBe(before)
  })

  it('aStreamStuckLoadingOpensAgain', async () => {
    engine.state('ready')
    engine.state('buffering')
    await run(4000)
    expect(opened().length).toBe(2)
  })

  /** The picture comes, plays [seconds] and freezes until the session does something about it. */
  const freezesAfter = async (seconds: number) => {
    engine.state('ready')
    await run(seconds * 1000)
    engine.state('buffering')
    await run(4000 + 20_000)
  }

  it('aPictureThatKeepsFreezingMovesOnToAnotherCopyThenSaysTheChannelIsDown', async () => {
    await freezesAfter(1)
    expect(session.state.version.value?.copy.id).toBe(1) // once is a hiccup
    await freezesAfter(1)
    await freezesAfter(1)
    expect(session.state.version.value?.copy.id).toBe(2)
    for (let i = 0; i < 7; i++) await freezesAfter(1)
    expect(session.state.problem.value).toBe(t('channel_down'))
    // A second of picture does not take the message away, a picture that stays does.
    engine.state('ready')
    await run(5000)
    expect(session.state.problem.value).toBe(t('channel_down'))
    await run(6000)
    expect(session.state.problem.value).toBeNull()
  })

  it('goesBackToTheContainerThatGaveAPictureAndAsksLessOnceTheChannelIsDown', async () => {
    engine.state('ready')
    await run(1000)
    const from = opened().length
    engine.state('buffering')
    await run(4000)
    // From here on every address is refused, as soon as it is asked for.
    let answered = from
    const refuse = async (seconds: number) => {
      for (let s = 0; s < seconds; s++) {
        if (opened().length > answered) {
          answered = opened().length
          engine.fail(network)
        }
        await run(1000)
      }
    }
    await refuse(60)
    expect(session.state.problem.value).toBe(t('channel_down'))
    const asked = opened().slice(from).map(String)
    expect(asked.filter((url) => url.endsWith('.m3u8')).length).toBeLessThanOrEqual(2) // once per copy
    expect(asked[asked.length - 1]).toMatch(/\.ts$/)
    const before = opened().length
    await refuse(60)
    expect(opened().length - before).toBeLessThanOrEqual(3)
  })

  const refused: PlayerError = { kind: 'http', status: 403, message: 'refused' }

  /** Every address is refused as soon as it is asked for, for [seconds]. */
  const refuseAll = async (seconds: number, e: PlayerError = refused) => {
    let answered = opened().length - 1
    for (let i = 0; i < seconds; i++) {
      if (opened().length > answered) {
        answered = opened().length
        engine.fail(e)
      }
      await run(1000)
    }
  }

  it('aRefusedChannelIsLeftAloneAfterAFewTriesUntilTheViewerAsks', async () => {
    await refuseAll(15)
    expect(session.state.refused.value).toBe(true)
    expect(session.state.problem.value).toBe(t('channel_refused'))
    const asked = opened().length
    expect(asked).toBeLessThanOrEqual(5)
    expect(opened().some((it) => it.includes('/2.'))).toBe(true) // the other version was tried too
    await run(10 * 60_000)
    expect(opened().length).toBe(asked)
    session.tryAgain()
    expect(session.state.refused.value).toBe(false)
    expect(session.state.problem.value).toBeNull()
    await run(100)
    expect(opened().length).toBe(asked + 1)
    expect(opened()[asked]).toContain('/1.')
    engine.state('ready')
    expect(session.state.refused.value).toBe(false)
  })

  it('anotherChannelStartsAfreshAfterARefusedOne', async () => {
    await refuseAll(15)
    session.tune(B, true)
    expect(session.state.refused.value).toBe(false)
    expect(session.state.problem.value).toBeNull()
    await run(100)
    expect(opened()[opened().length - 1]).toContain('/3.')
  })

  it('aChannelThatIsMissingIsStillTriedForLonger', async () => {
    await refuseAll(15, { kind: 'http', status: 404, message: 'missing' })
    expect(session.state.refused.value).toBe(false)
  })

  /** Three freezes: the app moves to the lighter version by itself. */
  const movesDown = async () => {
    for (let i = 0; i < 3; i++) await freezesAfter(1)
    expect(session.state.version.value?.copy.id).toBe(2)
    engine.state('ready')
  }

  it('reopenedLaterAChannelTheAppMadeLighterStartsOnItsSharpestAgain', async () => {
    await movesDown()
    await session.start(1)
    expect(session.state.version.value?.copy.id).toBe(2) // just now: it would only freeze again
    await run(125_000)
    await session.start(1)
    await run(100)
    expect(session.state.version.value?.copy.id).toBe(1)
    expect(opened()[opened().length - 1]).toContain('/1.')
  })

  it('aStreamThatWasClosedComesBackOnItsSharpestVersion', async () => {
    await movesDown()
    session.detach(host)
    await run(60_000)
    session.attach(host)
    await run(400)
    expect(session.state.version.value?.copy.id).toBe(1)
  })

  const last = () => opened()[opened().length - 1]
  const MIN = 60_000
  it('aLighterVersionThatPlaysWellIsNeverInterrupted', async () => {
    await movesDown()
    const asked = opened().length
    await run(120 * MIN)
    expect(opened().length).toBe(asked)
    expect(session.state.version.value?.copy.id).toBe(2)
    session.goLive() // opens again anyway: on the best
    await run(100)
    expect(session.state.version.value?.copy.id).toBe(1)
  })

  /** The stream in MPEG-TS fails twice, the other container plays. */
  const fallsToHls = async () => {
    engine.fail(network)
    await run(900)
    engine.fail(network)
    await run(1800)
    expect(last()).toMatch(/\.m3u8$/)
    engine.state('ready')
  }

  it('theOtherContainerIsForThatChannelOnly', async () => {
    engine.state('ready') // this line plays MPEG-TS
    await run(11_000)
    await fallsToHls()
    session.tune(B, true)
    await run(100)
    expect(last()).toBe(`${HOST}/live/u/pw/3.ts`)
  })

  it('aLineWithoutMpegTsKeepsTheOtherContainerAndIsNotInterrupted', async () => {
    await fallsToHls()
    session.tune(B, true)
    await run(100)
    expect(last()).toBe(`${HOST}/live/u/pw/3.m3u8`)
    engine.state('ready')
    const asked = opened().length
    await run(60 * MIN)
    expect(opened().length).toBe(asked)
    session.tune(A, true) // now and then a channel finds out whether it has come back
    await run(100)
    expect(last()).toMatch(/\.ts$/)
  })

  it('aVersionTheViewerPickedStays', async () => {
    const hd = session.state.versions.value.find((it) => it.copy.id === 2)!
    session.chooseVersion(hd)
    await run(400)
    engine.state('ready')
    await run(300_000)
    await session.start(1)
    await run(100)
    expect(session.state.version.value?.copy.id).toBe(2)
  })

  it('aStreamThatNeverSendsAnythingMovesOnToo', async () => {
    for (let i = 0; i < 3; i++) await run(15_000 + 2700)
    expect(session.state.version.value?.copy.id).toBe(2)
  })

  it('aPictureThatPlaysOnStartsTheCountOver', async () => {
    for (let i = 0; i < 4; i++) await freezesAfter(60)
    expect(session.state.version.value?.copy.id).toBe(1)
  })

  it('stallsMoveToACopyAsSharpWhenNoneIsLighter', async () => {
    const c1 = copy(11, 'C HD', false)
    const c2 = copy(12, 'C HD', false)
    session.tune(new LiveChannel('c', 'C', null, [c1, c2], 4, ['g']), true)
    await run()
    for (let i = 0; i < 3; i++) {
      engine.state('ready')
      engine.state('buffering')
    }
    expect(session.state.version.value?.copy.id).toBe(12)
  })

  it('aStreamStillArrivingIsNotStuck', async () => {
    engine.state('ready')
    engine.state('buffering')
    for (let i = 0; i < 6; i++) {
      engine.bufferedPosition += 500
      await run(1000)
    }
    expect(opened().length).toBe(1)
  })

  it('listsSoundAndSubtitles', async () => {
    engine.flows.tracks.value = {
      audio: [track('audio', 'a-nl', { language: 'nl', codec: 'ac-3', channels: 6, selected: true }), track('audio', 'a-en', { language: 'en', codec: 'mp4a.40.2', channels: 2 })],
      video: [track('video', 'v', {})],
      text: [track('text', 't-en', { language: 'en', label: 'English SDH' })],
    }
    const audio = session.state.audio.value
    expect(audio.map((it) => it.label)).toEqual(['English', 'Dutch'])
    expect(audio.map((it) => it.badges)).toEqual([['Stereo'], ['Dolby', '5.1']])
    expect(audio[1]?.selected).toBe(true)
    const text = session.state.text.value
    expect(text.map((it) => it.label)).toEqual([t('off'), 'English (CC)'])
    expect(text[0]?.selected).toBe(true)
    expect(text[1]?.detail).toBeNull()
    session.toggleSubtitles()
    expect(engine.callsOf('selectTrack')).toEqual(['selectTrack text t-en'])
    session.nextAudio()
    await run()
    expect(fixture.settings.get('a')?.subtitles).toBe('en')
    expect(engine.callsOf('selectTrack')[1]).toBe('selectTrack audio a-en')
    expect(fixture.settings.get('a')?.audio).toBe('en')
  })

  it('oneSoundTrackIsTheOriginalSound', () => {
    engine.flows.tracks.value = { audio: [track('audio', 'a', { language: 'nl', selected: true })], video: [], text: [] }
    expect(session.state.audio.value.map((it) => it.label)).toEqual([t('sound_original')])
    expect(session.state.text.value).toEqual([])
    session.toggleSubtitles()
    expect(session.state.hint.value).toBe(t('no_subtitles'))
  })

  it('appliesTheSoundChosenBefore', async () => {
    fixture.settings.set('a', { family: 'a', aspect: 4, version: null, audio: 'en', subtitles: null, updatedAt: 0 })
    engine.flows.tracks.value = {
      audio: [track('audio', 'a-nl', { language: 'nl', selected: true }), track('audio', 'a-en', { language: 'en' })],
      video: [],
      text: [],
    }
    await run()
    expect(engine.callsOf('selectTrack')).toEqual(['selectTrack audio a-en'])
    session.goLive()
    await run()
    expect(session.state.size.value).toBe(PictureSize.ZOOM)
  })

  it('aTvThatCannotSwitchSoundListsOnlyWhatPlays', () => {
    engine.capabilities = { ...engine.capabilities, audioSwitch: [] }
    engine.flows.tracks.value = {
      audio: [track('audio', 'a-nl', { language: 'nl', selected: true }), track('audio', 'a-en', { language: 'en' })],
      video: [],
      text: [],
    }
    expect(session.state.audio.value.length).toBe(1)
  })

  it('readsStats', async () => {
    engine.flows.videoFormat.value = { width: 1920, height: 1080, frameRate: 50, codec: 'avc1.64002a', bitrate: 0 }
    engine.statsNow = { ...engine.statsNow, bitrate: 7_800_000, totalBufferedMs: 2500 }
    await run(1000)
    const s = session.state.stats.value
    expect(s?.videoCodec).toBe('H.264')
    expect(s?.bitrate).toBe(7_800_000)
    expect(s?.buffered).toBe(2500)
    expect(LiveSession.codecName('video/hevc')).toBe('HEVC')
    expect(LiveSession.codecName('video/x-unknown')).toBe('x-unknown')
    expect(LiveSession.audioName({ codec: null, channels: null })).toBe('Audio')
    expect(LiveSession.audioName({ codec: 'ec-3', channels: 8 })).toBe('Dolby Digital Plus 7.1')
  })
})
