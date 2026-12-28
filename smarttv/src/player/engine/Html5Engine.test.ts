// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { TIME_UNSET } from './Engine'
import { Html5Engine, cueTop, mediaError, type TvText, type TvTextTrack } from './Html5Engine'

/** A <video> whose state the test sets, and whose events the test fires, as a TV's media pipeline would. */
function fakeVideo() {
  const v = document.createElement('video')
  const s = {
    readyState: 0,
    currentTime: 0,
    duration: NaN,
    videoWidth: 0,
    videoHeight: 0,
    paused: true,
    error: null as MediaError | null,
    buffered: [] as Array<[number, number]>,
    seekable: [] as Array<[number, number]>,
    src: '',
  }
  const ranges = (list: Array<[number, number]>) => ({ length: list.length, start: (i: number) => list[i]![0], end: (i: number) => list[i]![1] })
  for (const k of ['readyState', 'duration', 'videoWidth', 'videoHeight', 'paused', 'error'] as const) {
    Object.defineProperty(v, k, { get: () => s[k] })
  }
  Object.defineProperty(v, 'currentTime', { get: () => s.currentTime, set: (t: number) => (s.currentTime = t) })
  Object.defineProperty(v, 'buffered', { get: () => ranges(s.buffered) })
  Object.defineProperty(v, 'seekable', { get: () => ranges(s.seekable) })
  Object.defineProperty(v, 'src', { get: () => s.src, set: (u: string) => (s.src = u) })
  v.play = vi.fn(() => {
    s.paused = false
    return Promise.resolve()
  })
  v.pause = vi.fn(() => {
    s.paused = true
  })
  v.load = vi.fn()
  const fire = (type: string) => v.dispatchEvent(new Event(type))
  return { v, s, fire }
}

function make(probe: ((url: string) => Promise<number>) | null = null) {
  const f = fakeVideo()
  const engine = new Html5Engine({ resolve: (u) => '/proxy?' + u, probe }, f.v)
  return { ...f, engine }
}

describe('Html5Engine', () => {
  it('maps the element events onto Media3 states', () => {
    const { v, s, fire, engine } = make()
    engine.setMediaItem({ uri: 'http://h/movie/1.mp4', live: false, startPositionMs: 120_000 })
    engine.prepare()
    engine.playWhenReady = true
    expect(v.src).toBe('/proxy?http://h/movie/1.mp4')
    expect(engine.playbackState.value).toBe('buffering')
    expect(engine.currentPosition).toBe(120_000)

    s.readyState = 1
    s.duration = 5400
    s.videoWidth = 1920
    s.videoHeight = 1080
    fire('loadedmetadata')
    // The start position is set once the file's length is known.
    expect(s.currentTime).toBe(120)
    expect(engine.duration).toBe(5_400_000)
    expect(engine.videoFormat.value).toMatchObject({ width: 1920, height: 1080 })
    expect(engine.tracks.value.video[0]).toMatchObject({ width: 1920, selected: true })

    s.readyState = 4
    fire('canplay')
    fire('playing')
    expect(engine.playbackState.value).toBe('ready')
    expect(engine.isPlaying.value).toBe(true)

    fire('waiting')
    expect(engine.playbackState.value).toBe('buffering')
    expect(engine.seeking.value).toBe(false)

    fire('canplay')
    fire('ended')
    expect(engine.playbackState.value).toBe('ended')
  })

  it('marks a seek, so loading after it is not a stall, until the picture plays again', () => {
    const { s, fire, engine } = make()
    engine.setMediaItem({ uri: 'http://h/1.mp4', live: false })
    engine.prepare()
    s.readyState = 4
    s.duration = 100
    fire('loadedmetadata')
    fire('canplay')
    engine.seekTo(50_000)
    expect(s.currentTime).toBe(50)
    expect(engine.seeking.value).toBe(true)
    expect(engine.playbackState.value).toBe('buffering')
    fire('seeking')
    fire('seeked')
    expect(engine.seeking.value).toBe(false)
    expect(engine.playbackState.value).toBe('ready')
    expect(engine.position.value).toBe(50_000)
  })

  it('pause and play follow playWhenReady', () => {
    const { v, engine } = make()
    engine.setMediaItem({ uri: 'http://h/1.mp4', live: false })
    engine.play()
    expect(v.play).not.toHaveBeenCalled() // not prepared yet
    engine.prepare()
    expect(v.play).toHaveBeenCalled()
    engine.pause()
    expect(v.pause).toHaveBeenCalled()
    expect(engine.playWhenReadyFlow.value).toBe(false)
  })

  it('live: no duration, the seekable range is the live window, speed stays 1', () => {
    const { v, s, fire, engine } = make()
    engine.setMediaItem({ uri: 'http://h/live/1.m3u8', live: true })
    engine.prepare()
    s.readyState = 3
    s.duration = Infinity
    s.seekable = [[100, 400]]
    s.currentTime = 390
    fire('loadedmetadata')
    fire('timeupdate')
    expect(engine.duration).toBe(TIME_UNSET)
    expect(engine.liveWindow.value).toEqual({ startMs: 100_000, endMs: 400_000 })
    expect(engine.isSeekable).toBe(true)
    engine.setPlaybackSpeed(1.5)
    expect(v.playbackRate).toBe(1)
  })

  it('stop lets go of the source and resets the state; prepare opens it again', () => {
    const { v, s, fire, engine } = make()
    engine.setMediaItem({ uri: 'http://h/1.mp4', live: false })
    engine.prepare()
    s.readyState = 4
    fire('canplay')
    engine.stop()
    expect(v.getAttribute('src')).toBeNull()
    expect(engine.playbackState.value).toBe('idle')
    // Late events of the closed stream change nothing.
    fire('playing')
    expect(engine.isPlaying.value).toBe(false)
    engine.prepare()
    expect(engine.playbackState.value).toBe('buffering')
  })

  it('goes on where it was after a stop, not where the film was first opened (Media3 keeps its position)', () => {
    const { s, fire, engine } = make()
    engine.setMediaItem({ uri: 'http://h/1.mp4', live: false, startPositionMs: 60_000 })
    const opened = () => {
      s.currentTime = 0
      s.readyState = 4
      s.duration = 5400
      fire('loadedmetadata')
      fire('canplay')
    }
    engine.prepare()
    opened()
    s.currentTime = 2700
    engine.stop()
    // The place is still known (it is what the player saves), and nothing else is.
    expect(engine.currentPosition).toBe(2_700_000)
    expect(engine.playbackState.value).toBe('idle')
    s.readyState = 0
    engine.prepare()
    expect(engine.currentPosition).toBe(2_700_000)
    opened()
    expect(s.currentTime).toBe(2700)
    // Another film starts at its own place.
    engine.setMediaItem({ uri: 'http://h/2.mp4', live: false })
    expect(engine.currentPosition).toBe(0)
  })

  it('goes on where it was after a lost connection, and says so while it loads again', async () => {
    vi.useFakeTimers()
    try {
      const { s, fire, engine } = make()
      engine.setMediaItem({ uri: 'http://h/1.mp4', live: false, startPositionMs: 1_200_000 })
      engine.prepare()
      s.readyState = 4
      s.duration = 5400
      fire('loadedmetadata')
      fire('canplay')
      s.currentTime = 2400
      s.error = { code: 2, message: 'network' } as MediaError
      fire('error')
      await vi.advanceTimersByTimeAsync(1)
      s.readyState = 0
      s.currentTime = 0
      s.error = null
      await vi.advanceTimersByTimeAsync(1000)
      expect(engine.playbackState.value).toBe('buffering')
      expect(engine.currentPosition).toBe(2_400_000)
      s.readyState = 1
      fire('loadedmetadata')
      expect(s.currentTime).toBe(2400)
    } finally {
      vi.useRealTimers()
    }
  })

  it('turns an element error into a kind, asks the address for its HTTP status, and retries it as Media3 does', async () => {
    vi.useFakeTimers()
    try {
      const { v, s, fire, engine } = make(async (url) => (url === '/proxy?http://h/gone.mp4' ? 404 : 200))
      engine.setMediaItem({ uri: 'http://h/gone.mp4', live: false })
      engine.prepare()
      const fail = async () => {
        s.error = { code: 4, message: 'MEDIA_ELEMENT_ERROR: Format error' } as MediaError
        fire('error')
        await Promise.resolve()
        await Promise.resolve()
      }
      // 12 retries (Engine.LoadRetry), buffering all the while and the address asked again each time.
      for (let i = 0; i < 12; i++) {
        await fail()
        expect(engine.playbackState.value).toBe('buffering')
        expect(engine.error.value).toBeNull()
        s.src = ''
        vi.advanceTimersByTime(900)
        expect(v.src).toBe('/proxy?http://h/gone.mp4')
      }
      await fail()
      expect(engine.playbackState.value).toBe('error')
      expect(engine.error.value).toMatchObject({ kind: 'http', status: 404 })
    } finally {
      vi.useRealTimers()
    }
  })

  it('a stream that stops delivering without a waiting event is buffering once the playhead stands still', () => {
    vi.useFakeTimers()
    try {
      const { s, fire, engine } = make()
      engine.setMediaItem({ uri: 'http://h/live/8.ts', live: true })
      engine.prepare()
      engine.playWhenReady = true
      s.readyState = 4
      s.currentTime = 10
      fire('canplay')
      fire('playing')
      expect(engine.playbackState.value).toBe('ready')
      // The data stops: the element has the current frame only, and the playhead stops.
      s.readyState = 2
      vi.advanceTimersByTime(1000)
      expect(engine.playbackState.value).toBe('buffering')
    } finally {
      vi.useRealTimers()
    }
  })

  it('starts playing once 1.5 s is loaded ahead, and after a stall once 4 s is (Playback.player load control)', () => {
    vi.useFakeTimers()
    try {
      const { v, s, fire, engine } = make()
      engine.setMediaItem({ uri: 'http://h/live/1.ts', live: true })
      engine.prepare()
      engine.playWhenReady = true
      s.readyState = 4
      s.currentTime = 0
      s.buffered = [[0, 0.5]]
      fire('canplay')
      fire('playing')
      // Held: still buffering, the element paused by the engine.
      expect(engine.playbackState.value).toBe('buffering')
      expect(s.paused).toBe(true)
      s.buffered = [[0, 1.6]]
      vi.advanceTimersByTime(200)
      expect(engine.playbackState.value).toBe('ready')
      expect(s.paused).toBe(false)
      // A stall: now 4 s is wanted before it plays on.
      s.currentTime = 1.6
      fire('waiting')
      expect(engine.playbackState.value).toBe('buffering')
      s.buffered = [[0, 4]]
      fire('canplay')
      expect(engine.playbackState.value).toBe('buffering')
      s.buffered = [[0, 5.7]]
      vi.advanceTimersByTime(200)
      expect(engine.playbackState.value).toBe('ready')
      expect(v.play).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('a decoder error needs no question to the provider', () => {
    const { s, fire, engine } = make(() => Promise.reject(new Error('should not ask')))
    engine.setMediaItem({ uri: 'http://h/1.mkv', live: false })
    engine.prepare()
    s.error = { code: 3, message: 'PIPELINE_ERROR_DECODE' } as MediaError
    fire('error')
    expect(engine.error.value).toMatchObject({ kind: 'decoder' })
  })

  it('places the picture for each picture mode inside its host', () => {
    const { v, engine } = make()
    const host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { value: 1920 })
    Object.defineProperty(host, 'clientHeight', { value: 1080 })
    engine.setDisplay(host)
    expect(v.parentNode).toBe(host)
    expect(v.style.objectFit).toBe('contain')
    engine.setPictureSize('standard')
    expect([v.style.left, v.style.width, v.style.height, v.style.objectFit]).toEqual(['240px', '1440px', '1080px', 'fill'])
    engine.setPictureSize('zoom')
    expect(v.style.objectFit).toBe('cover')
    engine.setDisplay(null)
    expect(v.parentNode).toBeNull()
  })

  it('volume 0 mutes', () => {
    const { v, engine } = make()
    engine.volume = 0
    expect(v.muted).toBe(true)
    expect(engine.volume).toBe(0)
    engine.volume = 0.5
    expect(v.muted).toBe(false)
    expect(engine.volume).toBe(0.5)
  })
})

describe('subtitles the TV draws', () => {
  function tv() {
    const f = fakeVideo()
    let tell: (tracks: TvTextTrack[]) => void = () => undefined
    let refuse: () => void = () => undefined
    const text = {
      open: vi.fn<TvText['open']>((onTracks) => void (tell = onTracks)),
      select: vi.fn<TvText['select']>((_index, refused) => void (refuse = refused)),
      close: vi.fn<TvText['close']>(),
    }
    const engine = new Html5Engine({ resolve: (u) => u, tvText: () => text }, f.v)
    const open = (uri = 'http://h/movie/1.mkv', live = false) => {
      engine.setMediaItem({ uri, live })
      engine.prepare()
      engine.playWhenReady = true
    }
    const loaded = () => {
      f.s.readyState = 4
      f.s.duration = 5400
      f.s.videoWidth = 1920
      f.s.videoHeight = 1080
      f.fire('loadedmetadata')
    }
    const names = () => engine.tracks.value.text.map((it) => [it.id, it.language, it.selected, it.supported])
    const asked = () => text.select.mock.calls.map((it) => it[0])
    return { ...f, engine, text, open, loaded, names, asked, tell: (t: TvTextTrack[]) => tell(t), refuse: () => refuse() }
  }
  const DUTCH = { language: 'dut', bitmap: false }
  const ENGLISH = { language: 'eng', bitmap: false }

  it('lists what the TV tells, and says until then that it is not known', () => {
    const t = tv()
    t.open()
    t.loaded()
    expect(t.engine.tracks.value).toMatchObject({ text: [], textPending: true })
    t.tell([DUTCH, { language: null, bitmap: true }])
    expect(t.engine.tracks.value.textPending).toBeUndefined()
    expect(t.names()).toEqual([['tv0', t.engine.tracks.value.text[0]!.language, false, true], ['tv1', null, false, false]])
    expect(t.engine.tracks.value.text[0]!.language).toMatch(/^(nl|dut|nld)$/)
  })

  it('a TV that stays silent counts as a file without them after a few seconds', () => {
    vi.useFakeTimers()
    try {
      const t = tv()
      t.open()
      t.loaded()
      vi.advanceTimersByTime(3_900)
      expect(t.engine.tracks.value.textPending).toBe(true)
      vi.advanceTimersByTime(200)
      expect(t.engine.tracks.value.textPending).toBeUndefined()
      expect(t.engine.tracks.value.text).toEqual([])
      // Late is still welcome.
      t.tell([DUTCH])
      expect(t.names()).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks the TV only once the film plays, and again after the same film is opened anew', () => {
    const t = tv()
    t.open()
    t.loaded()
    t.tell([ENGLISH, DUTCH])
    t.engine.selectTrack('text', 'tv1')
    expect(t.names().map((it) => it[2])).toEqual([false, true])
    expect(t.asked()).toEqual([])
    t.fire('playing')
    expect(t.asked()).toEqual([1])
    t.fire('playing')
    expect(t.asked()).toEqual([1])

    // The connection was lost: the subtitles come back by themselves.
    t.engine.prepare()
    t.loaded()
    t.tell([ENGLISH, DUTCH])
    t.fire('playing')
    expect(t.asked()).toEqual([1, 1])
    t.engine.selectTrack('text', null)
    expect(t.asked()).toEqual([1, 1, null])

    // Another film starts without a choice.
    t.engine.selectTrack('text', 'tv0')
    t.open('http://h/movie/2.mkv')
    t.loaded()
    t.tell([ENGLISH])
    t.fire('playing')
    expect(t.names().map((it) => it[2])).toEqual([false])
  })

  it('a track the TV refuses is not shown as on, and can be tried again', () => {
    const t = tv()
    t.open()
    t.loaded()
    t.tell([DUTCH])
    t.fire('playing')
    t.engine.selectTrack('text', 'tv0')
    t.refuse()
    expect(t.names()[0]![2]).toBe(false)
    t.engine.selectTrack('text', 'tv0')
    expect(t.asked()).toEqual([0, 0])
  })

  it('leaves live channels and HLS alone', () => {
    const t = tv()
    t.open('http://h/live/1.ts', true)
    t.open('http://h/movie/1.m3u8')
    t.loaded()
    expect(t.text.open).not.toHaveBeenCalled()
    expect(t.engine.tracks.value.textPending).toBeUndefined()
  })
})

describe('helpers', () => {
  it('mediaError kinds', () => {
    expect(mediaError({ code: 2, message: '' } as MediaError).kind).toBe('network')
    expect(mediaError({ code: 4, message: 'DEMUXER_ERROR_COULD_NOT_OPEN' } as MediaError).kind).toBe('source')
    expect(mediaError({ code: 4, message: 'Format error' } as MediaError).kind).toBe('format')
  })

  it('a VTT line counted from the top is a top line', () => {
    expect(cueTop('auto', true)).toBe(false)
    expect(cueTop(0, true)).toBe(true)
    expect(cueTop(-1, true)).toBe(false)
    expect(cueTop(10, false)).toBe(true)
    expect(cueTop(90, false)).toBe(false)
    // Anchored at its end (Kotlin's nearTop): a line that ends at that height is not near the top.
    expect(cueTop(10, false, 'end')).toBe(false)
    expect(cueTop(10, false, 'start')).toBe(true)
    expect(cueTop(10, false, 'center')).toBe(true)
    expect(cueTop(0, true, 'end')).toBe(true) // a line number is not a height
  })
})
