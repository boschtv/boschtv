// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TIME_UNSET } from './Engine'
import { NativeEngine, type NativePlayers, type NativeTick } from './NativeEngine'

type Ears = Parameters<NativePlayers['listen']>[1]

function make() {
  const calls: Array<[string, Record<string, unknown> | undefined]> = []
  let ears!: Ears
  let now = 0
  const engine = new NativeEngine({
    userAgent: 'UA',
    now: () => now,
    players: { call: (_id, what, more) => void calls.push([what, more]), listen: (_id, to) => ((ears = to), () => {}) },
  })
  const gen = () => calls.filter((c) => c[0] === 'open').pop()![1]!.gen as number
  const tick = (t: Partial<NativeTick>, ms = 250) => {
    now += ms
    ears.tick({ id: 1, gen: gen(), time: 0, length: 0, playing: true, paused: false, seekable: true, shown: 0, decoded: 0, lost: 0, read: 0, bitrate: 0, ...t })
  }
  const did = (what: string) => calls.filter((c) => c[0] === what).map((c) => c[1])
  return { engine, calls, did, tick, gen, ears: () => ears, pass: (ms: number) => (now += ms) }
}

const FILM = { uri: 'http://x/film.mkv', live: false }

describe('NativeEngine', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('opens where the film was left, and plays once the clock runs', () => {
    const t = make()
    let frames = 0
    t.engine.renderedFirstFrame.collect(() => frames++)
    t.engine.setMediaItem({ ...FILM, startPositionMs: 60_000 })
    t.engine.prepare()
    t.engine.play()
    expect(t.did('open')[0]).toMatchObject({ url: FILM.uri, value: 60_000, live: false, userAgent: 'UA' })
    t.tick({})
    expect(t.engine.playbackState.value).toBe('buffering')
    expect(t.engine.currentPosition).toBe(60_000)
    t.tick({ time: 60_100, shown: 3, length: 600_000 })
    expect(t.engine.playbackState.value).toBe('ready')
    expect(t.engine.isPlaying.value).toBe(true)
    expect(t.engine.duration).toBe(600_000)
    expect(frames).toBe(1)
    t.pass(100)
    expect(t.engine.currentPosition).toBe(60_200)
  })

  it('is loading when the clock stands still, and ready when it goes on', () => {
    const t = make()
    t.engine.setMediaItem(FILM)
    t.engine.prepare()
    t.engine.play()
    t.tick({ time: 1000, shown: 9 })
    t.tick({ time: 1000, shown: 9 }, 1300)
    expect(t.engine.playbackState.value).toBe('buffering')
    t.tick({ time: 1300, shown: 12 })
    expect(t.engine.playbackState.value).toBe('ready')
  })

  it('a film opened paused is paused as soon as it runs', () => {
    const t = make()
    t.engine.setMediaItem(FILM)
    t.engine.prepare()
    t.tick({ time: 100, shown: 1 })
    expect(t.did('pause').length).toBe(1)
    expect(t.engine.isPlaying.value).toBe(false)
    expect(t.engine.playbackState.value).toBe('ready')
  })

  it('keeps the place it seeks to until the film is there', () => {
    const t = make()
    t.engine.setMediaItem(FILM)
    t.engine.prepare()
    t.engine.play()
    t.tick({ time: 1000, shown: 9, length: 600_000 })
    t.engine.seekTo(300_000)
    t.tick({ time: 1250, shown: 12, length: 600_000 })
    expect(t.engine.currentPosition).toBe(300_000)
    expect(t.engine.seeking.value).toBe(true)
    t.tick({ time: 298_000, shown: 13, length: 600_000 })
    expect(t.engine.seeking.value).toBe(false)
    expect(t.engine.currentPosition).toBe(298_000)
  })

  it('the tracks VLC tells before the first picture are not lost', () => {
    const t = make()
    t.engine.setMediaItem(FILM)
    t.engine.prepare()
    t.engine.play()
    t.tick({ tracks: [{ type: 'audio', id: 1, on: true }, { type: 'text', id: 2, on: false, language: 'dut' }] })
    t.tick({ time: 200, shown: 3 })
    expect(t.engine.tracks.value.text.map((x) => x.language)).toEqual(['dut'])
  })

  it('subtitles VLC turns on by itself go off; a chosen one stays', () => {
    const t = make()
    const text = (on: number) => [3, 4].map((id) => ({ type: 'text' as const, id, on: id === on, language: 'nld' }))
    t.engine.setMediaItem(FILM)
    t.engine.prepare()
    t.engine.play()
    t.tick({ time: 100, shown: 1, tracks: text(3) })
    expect(t.did('text')).toEqual([{ value: -1 }])
    expect(t.engine.tracks.value.text.some((x) => x.selected)).toBe(false)
    t.engine.selectTrack('text', '4')
    t.tick({ time: 200, shown: 2, tracks: text(4) })
    expect(t.did('text')).toEqual([{ value: -1 }, { value: 4 }])
    expect(t.engine.tracks.value.text.find((x) => x.selected)?.id).toBe('4')
  })

  it('a dropped connection opens again where it was; a file VLC cannot read is an error at once', () => {
    const t = make()
    t.engine.setMediaItem(FILM)
    t.engine.prepare()
    t.engine.play()
    t.tick({ time: 5000, shown: 90, length: 600_000 })
    t.ears().failed({ id: 1, gen: t.gen(), status: 206, dropped: true })
    expect(t.engine.playbackState.value).toBe('buffering')
    vi.advanceTimersByTime(10)
    expect(t.did('open').length).toBe(2)
    expect(t.did('open')[1]!.value).toBe(5000)
    t.ears().failed({ id: 1, gen: t.gen(), status: 200 })
    expect(t.engine.error.value?.kind).toBe('format')
  })

  it('a refusal is told as one after the loader\u2019s tries, and what an earlier opening says is not heard', () => {
    const t = make()
    t.engine.setMediaItem({ uri: 'http://x/1.ts', live: true })
    t.engine.prepare()
    const old = t.gen()
    for (let i = 0; i < 13; i++) {
      t.ears().failed({ id: 1, gen: t.gen(), status: 403 })
      vi.advanceTimersByTime(1000)
    }
    expect(t.engine.error.value).toMatchObject({ kind: 'http', status: 403 })
    t.engine.prepare()
    t.ears().ended(old)
    expect(t.engine.playbackState.value).toBe('buffering')
    expect(t.engine.duration).toBe(TIME_UNSET)
  })

  it('the page is see-through over the film only while it is shown', () => {
    const t = make()
    const host = document.createElement('div')
    document.body.appendChild(host)
    t.engine.setDisplay(host)
    expect(document.body.hasAttribute('data-see-through')).toBe(true)
    t.engine.release()
    expect(document.body.hasAttribute('data-see-through')).toBe(false)
    expect(t.calls[t.calls.length - 1]![0]).toBe('release')
  })

  it('the page is back too when the film\u2019s box left it before the player heard of it (live TV keeps its player)', () => {
    const t = make()
    const screen = document.createElement('div')
    const host = screen.appendChild(document.createElement('div'))
    document.body.appendChild(screen)
    t.engine.setDisplay(host)
    screen.remove()
    t.engine.setDisplay(null)
    expect(document.querySelectorAll('[data-see-through]').length).toBe(0)
    // And once more on the next channel.
    document.body.appendChild(screen)
    t.engine.setDisplay(host)
    expect(document.body.hasAttribute('data-see-through')).toBe(true)
    screen.remove()
    t.engine.setDisplay(null)
    expect(document.body.hasAttribute('data-see-through')).toBe(false)
  })

  it('follows play and pause in the small window without telling the player again', () => {
    const t = make()
    const asked: boolean[] = []
    t.engine.askedOutside.collect((on) => asked.push(on))
    t.engine.setMediaItem(FILM)
    t.engine.prepare()
    t.engine.play()
    t.tick({ time: 1000, shown: 9, pip: 'on' })
    expect(t.engine.smallWindow.value).toBe('on')
    t.ears().wanted(t.gen() - 1, false)
    expect(t.engine.playWhenReady).toBe(true)
    t.ears().wanted(t.gen(), false)
    expect(t.engine.playWhenReadyFlow.value).toBe(false)
    expect(t.engine.isPlaying.value).toBe(false)
    t.tick({ time: 1200, shown: 9, playing: false, paused: true, pip: 'on' })
    t.ears().wanted(t.gen(), true)
    t.tick({ time: 1500, shown: 14, pip: 'on' })
    expect(t.engine.isPlaying.value).toBe(true)
    expect(asked).toEqual([false, true])
    expect(t.did('pause')).toEqual([])
    expect(t.did('play')).toEqual([])
  })

  it('goes on where the shell stopped it off screen', () => {
    const t = make()
    t.engine.setMediaItem(FILM)
    t.engine.prepare()
    t.engine.play()
    t.tick({ time: 1000, shown: 9, pip: 'ready' })
    const gen = t.gen()
    expect(t.ears().left({ id: 1, gen, time: 42_000 })).toBe(true)
    expect(t.engine.isPlaying.value).toBe(false)
    expect(t.engine.smallWindow.value).toBe('no')
    t.engine.stop()
    expect(t.ears().left({ id: 1, gen, time: 50_000 })).toBe(false)
    t.engine.prepare()
    expect(t.did('open').pop()).toMatchObject({ value: 42_000 })
  })
})
