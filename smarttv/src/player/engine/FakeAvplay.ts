/**
 * A stand-in for Samsung's `webapis.avplay` for the unit tests. It keeps the documented state machine
 * (platforms/tizen/AVPLAY.md section 3): a call in a state the API reference does not allow throws an
 * InvalidStateError, as on a TV, and nothing else may be called while an asynchronous seek runs.
 * Asynchronous answers wait until the test gives them ([finishPrepare], [finishSeek]).
 */
import type { AvListener, AvPlay, AvState, AvStreamInfo } from './AvplayEngine'

type Fail = (e: { name: string; message?: string }) => void

const ANY: AvState[] = ['NONE', 'IDLE', 'READY', 'PLAYING', 'PAUSED']
const OPEN: AvState[] = ['IDLE', 'READY', 'PLAYING', 'PAUSED']

class WebAPIException extends Error {
  constructor(name: string, message: string) {
    super(message)
    this.name = name
  }
}

export class FakeAvplay implements AvPlay {
  state: AvState = 'NONE'
  /** Every call, by name with its arguments, for checking the order. */
  readonly calls: Array<[string, ...unknown[]]> = []
  listener: AvListener = {}
  url: string | null = null
  time = 0
  durationMs = 0
  tracks: AvStreamInfo[] = []
  current: AvStreamInfo[] = []
  liveDuration = ''
  private prepareAnswer: { ok?: () => void; fail?: Fail } | null = null
  private seekAnswer: { ok?: () => void; fail?: Fail; ms: number } | null = null

  private check(name: string, allowed: AvState[]): void {
    this.calls.push([name])
    if (this.seekAnswer && name !== 'getState' && name !== 'getCurrentTime' && name !== 'getDuration' && name !== 'stop' && name !== 'close') {
      throw new WebAPIException(name === 'pause' ? 'InvalidAccessError' : 'InvalidStateError', `${name} during an asynchronous seek`)
    }
    if (allowed.indexOf(this.state) < 0) throw new WebAPIException('InvalidStateError', `${name} in state ${this.state}`)
  }

  private log(name: string, ...args: unknown[]): void {
    this.calls[this.calls.length - 1] = [name, ...args]
  }

  /** Names of the calls, in order. */
  names(): string[] {
    return this.calls.map((c) => c[0])
  }

  /** Samsung's TV Simulator: open() takes the page's AVPlay object away and puts a video element in its place. */
  swapsObject = false

  open(url: string): void {
    this.check('open', ['NONE', 'IDLE'])
    this.log('open', url)
    this.url = url
    this.state = 'IDLE'
    if (this.swapsObject) {
      const object = document.querySelector('object[type="application/avplayer"]')
      if (object && object.parentNode) object.parentNode.replaceChild(document.createElement('video'), object)
    }
  }

  close(): void {
    this.check('close', ANY)
    this.state = 'NONE'
    this.prepareAnswer = null
    this.seekAnswer = null
  }

  prepareAsync(ok?: () => void, fail?: Fail): void {
    this.check('prepareAsync', ['IDLE', 'READY'])
    this.prepareAnswer = { ok, fail }
    // "When the AVPlay instance starts preparing the media, the onbufferingstart() event handler is invoked".
    this.listener.onbufferingstart?.()
  }

  /** The TV finished preparing (or failed with [error]). */
  finishPrepare(error?: string): void {
    const a = this.prepareAnswer
    if (!a) throw new Error('no prepare is waiting')
    this.prepareAnswer = null
    if (error) return a.fail?.({ name: error, message: error })
    this.state = 'READY'
    this.listener.onbufferingcomplete?.()
    a.ok?.()
  }

  play(): void {
    this.check('play', ['READY', 'PLAYING', 'PAUSED'])
    this.state = 'PLAYING'
  }

  pause(): void {
    this.check('pause', ['PLAYING', 'PAUSED'])
    this.state = 'PAUSED'
  }

  stop(): void {
    this.check('stop', ANY)
    if (this.state !== 'NONE') this.state = 'IDLE'
    this.seekAnswer = null
  }

  seekTo(ms: number, ok?: () => void, fail?: Fail): void {
    this.check('seekTo', OPEN)
    this.log('seekTo', ms)
    // In IDLE it only sets the start position (no callbacks needed: the guide calls prepare straight after).
    if (this.state === 'IDLE') {
      this.time = ms
      ok?.()
      return
    }
    this.seekAnswer = { ok, fail, ms }
  }

  /** The TV finished the seek that is running. */
  finishSeek(): void {
    const a = this.seekAnswer
    if (!a) throw new Error('no seek is running')
    this.seekAnswer = null
    this.time = a.ms
    a.ok?.()
  }

  get seeking(): boolean {
    return this.seekAnswer !== null
  }

  getState(): AvState {
    this.calls.push(['getState'])
    return this.state
  }

  getDuration(): number {
    this.calls.push(['getDuration'])
    return this.durationMs
  }

  getCurrentTime(): number {
    this.calls.push(['getCurrentTime'])
    return this.time
  }

  setListener(listener: AvListener): void {
    this.check('setListener', ANY)
    this.listener = listener
  }

  setDisplayRect(x: number, y: number, w: number, h: number): void {
    this.check('setDisplayRect', OPEN)
    if (x < 0 || y < 0 || w < 0 || h < 0) throw new WebAPIException('InvalidValuesError', 'negative rectangle')
    this.log('setDisplayRect', x, y, w, h)
  }

  setDisplayMethod(mode: string): void {
    this.check('setDisplayMethod', OPEN)
    if (['PLAYER_DISPLAY_MODE_LETTER_BOX', 'PLAYER_DISPLAY_MODE_FULL_SCREEN', 'PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO'].indexOf(mode) < 0) {
      throw new WebAPIException('TypeMismatchError', mode)
    }
    this.log('setDisplayMethod', mode)
  }

  setStreamingProperty(type: string, value: string): void {
    this.check('setStreamingProperty', ['IDLE'])
    this.log('setStreamingProperty', type, value)
  }

  getStreamingProperty(type: string): string {
    this.check('getStreamingProperty', ['READY', 'PLAYING', 'PAUSED'])
    return type === 'GET_LIVE_DURATION' ? this.liveDuration : ''
  }

  setTimeoutForBuffering(seconds: number): void {
    this.check('setTimeoutForBuffering', OPEN)
    this.log('setTimeoutForBuffering', seconds)
  }

  setBufferingParam(option: string, unit: string, amount: number): void {
    this.check('setBufferingParam', ['IDLE'])
    if (amount < 4) throw new WebAPIException('TypeMismatchError', 'at least 4 seconds')
    this.log('setBufferingParam', option, unit, amount)
  }

  setSpeed(speed: number): void {
    this.check('setSpeed', ['READY', 'PLAYING', 'PAUSED'])
    this.log('setSpeed', speed)
  }

  getTotalTrackInfo(): AvStreamInfo[] {
    // READY only counts after a synchronous prepare; this engine prepares asynchronously.
    this.check('getTotalTrackInfo', ['PLAYING', 'PAUSED'])
    return this.tracks
  }

  getCurrentStreamInfo(): AvStreamInfo[] {
    this.check('getCurrentStreamInfo', ['READY', 'PLAYING', 'PAUSED'])
    return this.current
  }

  setSelectTrack(type: 'AUDIO' | 'TEXT', index: number): void {
    this.check('setSelectTrack', type === 'AUDIO' ? ['PLAYING'] : ['PLAYING', 'PAUSED'])
    this.log('setSelectTrack', type, index)
    this.current = this.current.filter((c) => c.type !== type)
    const t = this.tracks.find((x) => x.type === type && x.index === index)
    if (t) this.current.push(t)
  }

  setSilentSubtitle(off: boolean): void {
    this.check('setSilentSubtitle', OPEN)
    this.log('setSilentSubtitle', off)
  }

  enableAudioStream(): void {
    this.check('enableAudioStream', OPEN)
  }

  disableAudioStream(): void {
    this.check('disableAudioStream', OPEN)
  }
}
