// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AvplayEngine, avError, httpStatusIn, readAvTracks } from './AvplayEngine'
import { LIVE_LOAD_RETRIES, TIME_UNSET } from './Engine'
import { FakeAvplay } from './FakeAvplay'

const FILM = { uri: 'http://host/movie/u/p/1.mkv', live: false }
const LIVE = { uri: 'http://host/live/u/p/7.ts', live: true }

const TRACKS = [
  { index: 0, type: 'VIDEO' as const, extra_info: '{fourCC:"H264","Width":"1920","Height":"1080","Bit_rate":" 4770000"}' },
  { index: 1, type: 'AUDIO' as const, extra_info: '{"language":"en","channels":"6","sample_rate":"48000","bit_rate":"640000","fourCC":"AC3"}' },
  { index: 2, type: 'AUDIO' as const, extra_info: '{"language":"nl","channels":"2","sample_rate":"48000","bit_rate":"128000","fourCC":"AACL"}' },
  { index: 3, type: 'TEXT' as const, extra_info: '{"track_num":"0","track_lang":"nl","subtitle_type":"-1","fourCC":"SRT"}' },
]

let av: FakeAvplay
let engine: AvplayEngine

beforeEach(() => {
  vi.useFakeTimers()
  av = new FakeAvplay()
  av.tracks = TRACKS
  av.current = [TRACKS[0]!, TRACKS[1]!]
  av.durationMs = 5_400_000
  engine = new AvplayEngine({ av, pageWidth: () => 1920 })
})

afterEach(() => {
  engine.release()
  vi.useRealTimers()
})

function startFilm(startPositionMs = 0): void {
  engine.setMediaItem({ ...FILM, startPositionMs })
  engine.prepare()
  engine.playWhenReady = true
  av.finishPrepare()
}

describe('AvplayEngine', () => {
  it('opens a film in the documented order and starts at the resume point with a seek while IDLE', () => {
    startFilm(600_000)
    const names = av.names().filter((n) => n !== 'getState' && n !== 'getDuration' && n !== 'getCurrentTime')
    expect(names.slice(0, 4)).toEqual(['open', 'setListener', 'setDisplayRect', 'setDisplayMethod'])
    expect(names.indexOf('seekTo')).toBeLessThan(names.indexOf('prepareAsync'))
    expect(av.calls).toContainEqual(['seekTo', 600_000])
    expect(av.calls).toContainEqual(['setBufferingParam', 'PLAYER_BUFFER_FOR_PLAY', 'PLAYER_BUFFER_SIZE_IN_SECOND', 4])
    expect(av.state).toBe('PLAYING')
    expect(engine.playbackState.value).toBe('ready')
    expect(engine.isPlaying.value).toBe(true)
    expect(engine.duration).toBe(5_400_000)
  })

  it('does not seek to the very start (AVPlay cannot), and is buffering until prepared', () => {
    engine.setMediaItem(FILM)
    engine.prepare()
    expect(engine.playbackState.value).toBe('buffering')
    expect(av.names()).not.toContain('seekTo')
  })

  it('reads the tracks once playing, with language, codec and channels', () => {
    startFilm()
    const t = engine.tracks.value
    expect(t.audio.map((a) => [a.id, a.language, a.codec, a.channels, a.selected])).toEqual([
      ['1', 'en', 'AC3', 6, true],
      ['2', 'nl', 'AACL', 2, false],
    ])
    expect(t.video[0]).toMatchObject({ width: 1920, height: 1080, codec: 'H264', bitrate: 4_770_000, selected: true })
    expect(t.text[0]).toMatchObject({ id: '3', language: 'nl', selected: false })
    expect(engine.videoFormat.value).toMatchObject({ width: 1920, height: 1080 })
  })

  it('keeps a sound track chosen before playing until PLAYING, where AVPlay takes it', () => {
    engine.setMediaItem(FILM)
    engine.prepare()
    av.finishPrepare()
    expect(av.state).toBe('READY')
    engine.selectTrack('audio', '2') // the fake throws if setSelectTrack('AUDIO') comes in READY
    expect(av.names()).not.toContain('setSelectTrack')
    engine.play()
    expect(av.calls).toContainEqual(['setSelectTrack', 'AUDIO', 2])
    expect(engine.tracks.value.audio.find((a) => a.selected)?.id).toBe('2')
  })

  it('runs one seek at a time: the newest target waits, pause waits until the seek answered', () => {
    startFilm()
    engine.seekTo(60_000)
    engine.seekTo(90_000)
    engine.seekTo(120_000)
    engine.pause() // pause() during a seek throws InvalidAccessError on a TV
    expect(av.calls.filter((c) => c[0] === 'seekTo')).toEqual([['seekTo', 60_000]])
    expect(engine.seeking.value).toBe(true)
    expect(engine.currentPosition).toBe(120_000)
    av.finishSeek()
    expect(av.calls.filter((c) => c[0] === 'seekTo')).toEqual([['seekTo', 60_000], ['seekTo', 120_000]])
    av.finishSeek()
    expect(engine.seeking.value).toBe(false)
    expect(av.state).toBe('PAUSED')
    expect(engine.isPlaying.value).toBe(false)
  })

  it('clamps a seek away from 0 and from the last second', () => {
    startFilm()
    engine.seekTo(0)
    expect(av.calls).toContainEqual(['seekTo', 1000])
    av.finishSeek()
    engine.seekTo(9_999_999)
    expect(av.calls).toContainEqual(['seekTo', 5_399_000])
  })

  it('gives up on a seek that never answers and plays on', () => {
    startFilm()
    engine.seekTo(60_000)
    vi.advanceTimersByTime(10_000)
    expect(engine.seeking.value).toBe(false)
    expect(engine.playbackState.value).toBe('ready')
  })

  it('reports the first picture when the clock runs after a start and after a seek', () => {
    let frames = 0
    engine.renderedFirstFrame.collect(() => frames++)
    startFilm()
    av.listener.oncurrentplaytime?.(500)
    av.listener.oncurrentplaytime?.(1000)
    expect(frames).toBe(1)
    expect(engine.position.value).toBe(1000)
    engine.seekTo(30_000)
    av.listener.oncurrentplaytime?.(1500) // a tick of the old place while the seek runs: no picture yet
    expect(frames).toBe(1)
    av.finishSeek()
    av.listener.oncurrentplaytime?.(30_040)
    expect(frames).toBe(2)
  })

  it('retries a broken connection as Media3\'s loader does, buffering, and reports it at the 13th failure in a row', () => {
    startFilm()
    av.listener.onerror?.('PLAYER_ERROR_CONNECTION_FAILED')
    // ExoPlayer stays STATE_BUFFERING while its loader retries (Engine.LoadRetry): closed, opened again at once.
    expect(engine.playbackState.value).toBe('buffering')
    expect(engine.error.value).toBeNull()
    expect(av.state).toBe('NONE')
    vi.advanceTimersByTime(0)
    expect(av.state).toBe('IDLE')
    for (let i = 0; i < 11; i++) {
      av.finishPrepare('InvalidAccessError')
      expect(engine.playbackState.value).toBe('buffering')
      vi.advanceTimersByTime(900)
    }
    av.finishPrepare('InvalidAccessError')
    expect(engine.playbackState.value).toBe('error')
    expect(engine.error.value).toMatchObject({ kind: 'network', code: 'InvalidAccessError' })
    expect(av.state).toBe('NONE')
    // prepare() opens it again (LiveSession.retry), counting from the start.
    engine.prepare()
    expect(av.state).toBe('IDLE')
    expect(engine.error.value).toBeNull()
  })

  it('a stream that opened starts counting again: Media3 resets the count when a load got further', () => {
    startFilm()
    for (let i = 0; i < 20; i++) {
      av.listener.onerror?.('PLAYER_ERROR_CONNECTION_FAILED')
      vi.advanceTimersByTime(900)
      av.finishPrepare()
    }
    expect(engine.error.value).toBeNull()
    expect(engine.playbackState.value).toBe('ready')
  })

  it('takes the HTTP status from onerrormsg and keeps it over the onerror that follows', () => {
    startFilm()
    const refuse = () => {
      av.listener.onerrormsg?.('PLAYER_ERROR_CONNECTION_FAILED', '{"error_code": "PLAYER_ERROR_CONNECTION_FAILED","http_response_header": "HTTP/1.1 403 Forbidden"}')
      av.listener.onerror?.('PLAYER_ERROR_CONNECTION_FAILED')
    }
    // Told twice, counted once: the 13th refusal is reported, not the 7th.
    for (let i = 0; i < 12; i++) {
      refuse()
      expect(engine.playbackState.value).toBe('buffering')
      vi.advanceTimersByTime(900)
    }
    refuse()
    expect(engine.error.value).toMatchObject({ kind: 'http', status: 403 })
  })

  it('retries a prepare that gets no answer; a refused format is reported at once', () => {
    engine.setMediaItem(LIVE)
    engine.prepare()
    for (let i = 0; i < LIVE_LOAD_RETRIES; i++) {
      vi.advanceTimersByTime(20_000)
      expect(engine.playbackState.value).toBe('buffering')
      vi.advanceTimersByTime(900)
    }
    vi.advanceTimersByTime(20_000)
    expect(engine.error.value?.kind).toBe('timeout')
    engine.prepare()
    av.finishPrepare('NotSupportedError')
    expect(engine.error.value?.kind).toBe('format')
  })

  it('is buffering while AVPlay buffers mid-stream (a stream that stops delivering) and ready again after', () => {
    startFilm()
    av.listener.onbufferingstart?.()
    expect(engine.playbackState.value).toBe('buffering')
    av.listener.onbufferingcomplete?.()
    expect(engine.playbackState.value).toBe('ready')
  })

  it('stops at the end of a film so the last picture does not stay', () => {
    startFilm()
    av.listener.onstreamcompleted?.()
    expect(engine.playbackState.value).toBe('ended')
    expect(av.state).toBe('IDLE')
  })

  it('opens live without a seek, with a short buffering time, no duration and the live window of HLS', () => {
    engine.setMediaItem({ uri: 'http://host/live/u/p/7.m3u8', live: true })
    engine.prepare()
    av.liveDuration = '1000|61000'
    av.finishPrepare()
    expect(av.calls).toContainEqual(['setTimeoutForBuffering', 10])
    expect(av.calls).toContainEqual(['setStreamingProperty', 'ADAPTIVE_INFO', 'STARTBITRATE=HIGHEST'])
    expect(av.names()).not.toContain('seekTo')
    expect(engine.duration).toBe(TIME_UNSET)
    expect(engine.liveWindow.value).toEqual({ startMs: 1000, endMs: 61000 })
    expect(engine.isSeekable).toBe(true)
  })

  it('stop closes the connection and keeps the item; release takes the object away', () => {
    const host = document.createElement('div')
    engine.setDisplay(host)
    expect(host.querySelector('object[type="application/avplayer"]')).not.toBeNull()
    startFilm()
    engine.stop()
    expect(av.state).toBe('NONE')
    expect(engine.playbackState.value).toBe('idle')
    expect(engine.mediaItem).not.toBeNull()
    engine.release()
    expect(host.querySelector('object')).toBeNull()
  })

  it('goes on where it was after a stop and after a lost connection, not where the film was first opened', () => {
    startFilm(60_000)
    av.time = 2_700_000
    av.listener.oncurrentplaytime?.(2_700_000)
    engine.stop()
    expect(engine.currentPosition).toBe(2_700_000)
    av.calls.length = 0
    engine.prepare()
    expect(engine.currentPosition).toBe(2_700_000)
    expect(av.calls).toContainEqual(['seekTo', 2_700_000])
    av.finishPrepare()
    av.time = 2_800_000
    av.listener.oncurrentplaytime?.(2_800_000)
    av.calls.length = 0
    av.listener.onerror?.('PLAYER_ERROR_CONNECTION_FAILED')
    expect(engine.currentPosition).toBe(2_800_000)
    vi.advanceTimersByTime(1000)
    expect(av.calls).toContainEqual(['seekTo', 2_800_000])
  })

  it('shows the stream subtitles as cues and takes them away after their duration', () => {
    startFilm()
    engine.selectTrack('text', '3')
    expect(av.calls).toContainEqual(['setSilentSubtitle', false])
    expect(av.calls).toContainEqual(['setSelectTrack', 'TEXT', 3])
    av.listener.onsubtitlechange?.('2000', '<font color="red">Hallo</font><br><i>daar</i>', '0')
    expect(engine.cues.value).toEqual([{ text: 'Hallo\n<i>daar</i>', top: false }])
    av.listener.onsubtitlechange?.('2000', 'image-data', '1') // a picture subtitle: not drawn
    expect(engine.cues.value).toEqual([])
    av.listener.onsubtitlechange?.('2000', '{\\an8}Bord', '0')
    expect(engine.cues.value).toEqual([{ text: 'Bord', top: true }])
    vi.advanceTimersByTime(2000)
    expect(engine.cues.value).toEqual([])
    engine.selectTrack('text', null)
    expect(av.calls).toContainEqual(['setSilentSubtitle', true])
    av.listener.onsubtitlechange?.('2000', 'Nothing', '0')
    expect(engine.cues.value).toEqual([])
  })

  it('places the picture in 1920 units whatever the page size, letterboxed when fitting', () => {
    engine = new AvplayEngine({ av, pageWidth: () => 1280 })
    const host = document.createElement('div')
    Object.defineProperty(host, 'clientWidth', { value: 640 })
    Object.defineProperty(host, 'clientHeight', { value: 360 })
    engine.setDisplay(host)
    engine.element.getBoundingClientRect = () => ({ left: 640, top: 0, width: 640, height: 360 }) as DOMRect
    startFilm()
    expect(av.calls).toContainEqual(['setDisplayRect', 960, 0, 960, 540])
    expect(av.calls).toContainEqual(['setDisplayMethod', 'PLAYER_DISPLAY_MODE_LETTER_BOX'])
    engine.setPictureSize('fill')
    expect(av.calls).toContainEqual(['setDisplayMethod', 'PLAYER_DISPLAY_MODE_FULL_SCREEN'])
    // No zoom on AVPlay: it falls back to fit.
    engine.setPictureSize('zoom')
    expect(av.calls[av.calls.length - 1]).toEqual(['setDisplayMethod', 'PLAYER_DISPLAY_MODE_LETTER_BOX'])
  })

  it('still places the picture where Samsung\'s TV Simulator swaps the object for a video element of its own', () => {
    av.swapsObject = true
    const host = document.createElement('div')
    document.body.appendChild(host)
    Object.defineProperty(host, 'clientWidth', { value: 1920 })
    Object.defineProperty(host, 'clientHeight', { value: 1080 })
    // jsdom lays nothing out: the host has its box, an object taken off the page has none.
    host.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1920, height: 1080 }) as DOMRect
    engine.element.getBoundingClientRect = () =>
      (engine.element.parentNode === host ? { left: 0, top: 0, width: 1920, height: 1080 } : { left: 0, top: 0, width: 0, height: 0 }) as DOMRect
    engine.setDisplay(host)
    startFilm()
    expect(host.querySelector('video')).not.toBeNull()
    // Not put back: the simulator's next open() would fail on it.
    expect(engine.element.parentNode).toBeNull()
    expect(av.calls).toContainEqual(['setDisplayRect', 0, 0, 1920, 1080])
    expect(av.calls).not.toContainEqual(['setDisplayRect', 0, 0, 1, 1])
    host.remove()
  })

  it('mutes through the audio stream switch, has no speeds but 1', () => {
    startFilm()
    engine.volume = 0
    expect(av.names()).toContain('disableAudioStream')
    engine.volume = 1
    expect(av.names()).toContain('enableAudioStream')
    expect(engine.capabilities.speeds).toEqual([1])
    engine.setPlaybackSpeed(2)
    expect(av.names()).not.toContain('setSpeed')
  })
})

describe('AVPlay helpers', () => {
  it('maps the error names', () => {
    expect(avError('PLAYER_ERROR_NOT_SUPPORTED_FORMAT').kind).toBe('format')
    expect(avError('PLAYER_ERROR_GENEREIC').kind).toBe('decoder')
    expect(avError('PLAYER_ERROR_INVALID_URI').kind).toBe('source')
    expect(avError('InvalidAccessError').kind).toBe('network')
  })

  it('finds the HTTP status in onerrormsg', () => {
    expect(httpStatusIn('{"http_response_header": "HTTP/1.1 404 Not Found"}')).toBe(404)
    expect(httpStatusIn('{"error_code": "x"}')).toBe(0)
  })

  it('reads broken extra_info without failing', () => {
    const t = readAvTracks([{ index: 0, type: 'AUDIO', extra_info: 'not json' }], [], null)
    expect(t.audio[0]).toMatchObject({ id: '0', language: null, selected: false })
  })
})
