// Playback.kt's own rules. PlaybackTest.kt itself tests core rules (lighter copy, frame rate, guide file,
// track lists): those are ported in core/Playback.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Catalog, Version } from '../data/Catalog'
import type { TitleEntity } from '../data/db/Entities'
import { MemoryStorage } from '../data/Prefs'
import { Watching } from '../data/Watching'
import { Lifecycle, type Activity } from '../kit/activity'
import { platform } from '../platform'
import { Texts } from '../ui/Texts'
import { FakeEngine } from './engine/FakeEngine'
import { clock, countAsWatching, keepScreenOnWhilePlaying, Playback } from './Playback'

function v(streamId: number, label: string): Version {
  return { streamId, container: 'mkv', label, desc: null } as Version
}

const title = { key: 'm:1', kind: 'movie' } as unknown as TitleEntity

function catalog(sharper: Version[], all: Version[]): Catalog {
  return { sharper: () => sharper, allVersions: () => all } as unknown as Catalog
}

function fakeActivity(): Activity<unknown> {
  return { lifecycle: new Lifecycle() } as unknown as Activity<unknown>
}

describe('Playback', () => {
  beforeEach(() => {
    Playback.storage = new MemoryStorage()
    Playback.Quality.reset()
    Playback.Screen.uhd = true
    Playback.Screen.dv = false
  })

  it('writesClockTimes', () => {
    expect(clock(0)).toBe('0:00')
    expect(clock(-5000)).toBe('0:00')
    expect(clock(65_000)).toBe('1:05')
    expect(clock(3_599_999)).toBe('59:59')
    expect(clock(3_600_000)).toBe('1:00:00')
    expect(clock(3_725_000)).toBe('1:02:05')
  })

  it('writesSpeedsWithTheLanguagesComma', () => {
    Texts.init('en')
    expect(Playback.speedLabel(1.5)).toBe('1.5×')
    expect(Playback.speedLabel(1)).toBe('1×')
    expect(Playback.speedLabel(1.25)).toBe('1.25×')
    Texts.init('nl')
    expect(Playback.speedLabel(1.75)).toBe('1,75×')
    Texts.init('en')
  })

  it('makesItems', () => {
    expect(Playback.item('http://h/live/u/p/1.m3u8?x=1', 'NPO 1')).toEqual({ uri: 'http://h/live/u/p/1.m3u8?x=1', live: false, title: 'NPO 1', container: 'hls' })
    expect(Playback.item('http://h/movie/u/p/1.mkv', '  ', 'sub')).toEqual({ uri: 'http://h/movie/u/p/1.mkv', live: false })
    expect(Playback.item('http://h/live/u/p/1.ts', 'A', 'B', true)).toEqual({ uri: 'http://h/live/u/p/1.ts', live: true, title: 'A', subtitle: 'B' })
  })

  it('remembersSeenSubtitleLanguages', () => {
    expect(Playback.seenText('f:1')).toEqual(new Set())
    Playback.seenText('f:1', ['nl', 'en'])
    expect(Playback.seenText('f:1')).toEqual(new Set(['nl', 'en']))
    Playback.seenText('f:1', [])
    expect(Playback.seenText('f:1')).toEqual(new Set())
  })

  it('keepsAtMost3000SeenEntries', () => {
    const s = Playback.storage
    s.setItem('boschtv.other', 'x') // the settings share the storage: never trimmed away
    for (let i = 0; i < 3005; i++) Playback.seenText('f:' + i, ['nl'])
    let seen = 0
    for (let i = 0; i < s.length; i++) if ((s.key(i) as string).indexOf('boschtv.seen_tracks.') === 0) seen++
    expect(seen).toBe(3000)
    expect(s.getItem('boschtv.other')).toBe('x')
    expect(Playback.seenText('f:3004')).toEqual(new Set(['nl']))
  })

  it('startsOnTheSharpestVersionThisScreenShows', () => {
    const uhd = v(2, '4K')
    const dv = v(3, 'Dolby Vision')
    const c = catalog([dv, uhd], [v(1, 'regular'), dv, uhd])
    expect(Playback.startVersion(c, title)).toBe(2) // no Dolby Vision on this TV
    Playback.Screen.dv = true
    expect(Playback.startVersion(c, title)).toBe(3)
    Playback.Screen.uhd = false
    expect(Playback.startVersion(c, title)).toBeNull() // a Full HD screen: the regular one
  })

  it('aChoiceSticks', () => {
    const uhd = v(2, '4K')
    const c = catalog([uhd], [v(1, 'regular'), uhd, v(5, 'copy')])
    Playback.Quality.choose(title.key, Playback.Quality.REGULAR)
    expect(Playback.startVersion(c, title)).toBeNull()
    Playback.Quality.choose(title.key, 5)
    expect(Playback.startVersion(c, title)).toBe(5)
    // A version that is gone: the sharpest again.
    Playback.Quality.choose(title.key, 9)
    expect(Playback.startVersion(c, title)).toBe(2)
    Playback.Quality.choose(title.key, null)
    expect(Playback.Quality.of(title.key)).toBeNull()
    // Kept in the storage: read again after a restart.
    Playback.Quality.choose(title.key, 5)
    Playback.Quality.reset()
    expect(Playback.Quality.of(title.key)).toBe(5)
  })

  it('countsAsWatchingWhileShown', () => {
    const a = fakeActivity()
    const before = Watching.open.value
    countAsWatching(a)
    a.lifecycle.handleLifecycleEvent('ON_CREATE')
    a.lifecycle.handleLifecycleEvent('ON_START')
    expect(Watching.open.value).toBe(before + 1)
    a.lifecycle.handleLifecycleEvent('ON_STOP')
    expect(Watching.open.value).toBe(before)
  })

  describe('keepScreenOnWhilePlaying', () => {
    let awake: boolean[]
    beforeEach(() => {
      awake = []
      vi.spyOn(platform, 'keepAwake').mockImplementation((on) => void awake.push(on))
    })
    afterEach(() => vi.restoreAllMocks())

    it('onlyWhilePlayingOrLoadingToPlay', () => {
      const a = fakeActivity()
      a.lifecycle.handleLifecycleEvent('ON_CREATE')
      const e = new FakeEngine()
      keepScreenOnWhilePlaying(a, e)
      expect(awake).toEqual([false])
      e.playWhenReady = true
      e.state('buffering')
      expect(awake).toEqual([false, true])
      e.state('ready')
      e.pause()
      expect(awake).toEqual([false, true, false])
      e.play()
      e.state('ended')
      expect(awake).toEqual([false, true, false, true, false])
      e.state('ready')
      a.lifecycle.handleLifecycleEvent('ON_DESTROY')
      expect(awake[awake.length - 1]).toBe(false)
    })
  })
})
