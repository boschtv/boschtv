/**
 * Samsung Tizen's `webapis.avplay`, written against its documented API (platforms/tizen/AVPLAY.md; the
 * section numbers below point there). It cannot run on a laptop: the unit tests drive it with a fake
 * that enforces the documented state machine, so a call in the wrong state throws there as on a TV.
 *
 * AVPlay draws on a video plane under the web page. The page marks the place with an
 * <object type="application/avplayer"> and tells the plane the same rectangle with setDisplayRect, in
 * 1920 × 1080 units whatever the page's own size (2.2, 2.3). Everything above that area must be see-through.
 *
 * What it cannot do: speeds other than 1 with sound (6), zoom (no crop on TV models), the picture off
 * with the sound on, its own volume (only mute from Tizen 6.5), two pictures before Tizen 7.0 (9).
 */
import { cleanCueText, assTop } from './Cues'
import {
  EngineFlows,
  LoadRetry,
  NO_TRACKS,
  TIME_UNSET,
  containerOf,
  language,
  track,
  type Capabilities,
  type Engine,
  type EngineStats,
  type MediaItem,
  type PictureMode,
  type PlayerError,
  type Track,
  type TrackType,
  type Tracks,
} from './Engine'

/* ---------- the part of webapis.avplay this engine uses (4) ---------- */

export type AvState = 'NONE' | 'IDLE' | 'READY' | 'PLAYING' | 'PAUSED'

export interface AvStreamInfo {
  index: number
  type: 'VIDEO' | 'AUDIO' | 'TEXT'
  extra_info: string
}

export interface AvListener {
  onbufferingstart?(): void
  onbufferingprogress?(percent: number): void
  onbufferingcomplete?(): void
  oncurrentplaytime?(ms: number): void
  onstreamcompleted?(): void
  onevent?(eventid: string, data: string): void
  onerror?(eventid: string): void
  onerrormsg?(eventid: string, message: string): void
  onsubtitlechange?(duration: string | number, text: string, type: string | number, attributes?: unknown): void
}

export interface AvPlay {
  open(url: string): void
  close(): void
  prepareAsync(ok?: () => void, fail?: (e: { name: string; message?: string }) => void): void
  play(): void
  pause(): void
  stop(): void
  seekTo(ms: number, ok?: () => void, fail?: (e: { name: string; message?: string }) => void): void
  getState(): AvState
  getDuration(): number
  getCurrentTime(): number
  setListener(listener: AvListener): void
  setDisplayRect(x: number, y: number, w: number, h: number): void
  setDisplayMethod(mode: string): void
  setStreamingProperty(type: string, value: string): void
  getStreamingProperty(type: string): string
  setTimeoutForBuffering(seconds: number): void
  setBufferingParam(option: string, unit: string, amount: number): void
  setSpeed(speed: number): void
  getTotalTrackInfo(): AvStreamInfo[]
  getCurrentStreamInfo(): AvStreamInfo[]
  setSelectTrack(type: 'AUDIO' | 'TEXT', index: number): void
  setSilentSubtitle(off: boolean): void
  enableAudioStream?(): void
  disableAudioStream?(): void
}

export interface AvplayOptions {
  /** webapis.avplay; the tests give a fake. */
  av?: AvPlay
  /** The address to really ask for (Platform.url). */
  resolve?: (url: string) => string
  /** Sent with every request where the TV takes it (Playback.player's USER_AGENT; spelling not confirmed, 4.7). */
  userAgent?: string
  /** How long a prepare or a seek may stay unanswered before it counts as failed (some firmware never answers). */
  prepareTimeoutMs?: number
  seekTimeoutMs?: number
  /** For tests: the page width the 1920-unit rectangle is worked out from. */
  pageWidth?: () => number
}

declare const webapis: { avplay: AvPlay } | undefined

/** AVPlay's onerror names (10) → the kinds the Kotlin code tells apart. */
export function avError(name: string, message?: string): PlayerError {
  const m = message || name
  switch (name) {
    case 'PLAYER_ERROR_CONNECTION_FAILED':
      return { kind: 'network', message: m, code: name }
    case 'PLAYER_ERROR_NOT_SUPPORTED_FILE':
    case 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT':
      return { kind: 'format', message: m, code: name }
    case 'PLAYER_ERROR_NO_SUCH_FILE':
    case 'PLAYER_ERROR_INVALID_URI':
      return { kind: 'source', message: m, code: name }
    case 'PLAYER_ERROR_GENEREIC':
      // "Failed to create the display window": the decoder or the plane could not start.
      return { kind: 'decoder', message: m, code: name }
    case 'InvalidAccessError':
      // prepareAsync: "valid, but not exist or not accessible due to Network Issue" (4.1).
      return { kind: 'network', message: m, code: name }
    case 'InvalidValuesError':
      return { kind: 'source', message: m, code: name }
    case 'NotSupportedError':
      return { kind: 'format', message: m, code: name }
    case 'timeout':
      return { kind: 'timeout', message: m, code: name }
    default:
      return { kind: 'unknown', message: m, code: name }
  }
}

/** onerrormsg's JSON (Tizen 6.0+) may carry the HTTP answer: "http_response_header": "HTTP/1.1 403 …". */
export function httpStatusIn(json: string): number {
  const m = /HTTP\/\d(?:\.\d)?\s+(\d{3})/.exec(json)
  return m ? Number(m[1]) : 0
}

function parse(extra: string): Record<string, string> {
  try {
    // The reference's own example leaves the first key unquoted (4.4): quote it.
    return JSON.parse(extra.replace(/\{\s*([A-Za-z_]+)\s*:/, '{"$1":')) || {}
  } catch {
    return {}
  }
}

/** AVPlay's tracks (getTotalTrackInfo, selected from getCurrentStreamInfo) as the Engine's. */
export function readAvTracks(all: AvStreamInfo[], current: AvStreamInfo[], textOn: number | null): Tracks {
  const selected = (type: string, index: number) => current.some((c) => c.type === type && c.index === index)
  const out: Tracks = { audio: [], video: [], text: [] }
  for (const t of all) {
    const x = parse(t.extra_info)
    if (t.type === 'AUDIO') {
      out.audio.push(track('audio', String(t.index), { language: language(x.language), codec: x.fourCC || null, channels: Number(x.channels) || null, bitrate: Number(x.bit_rate) || null, selected: selected('AUDIO', t.index) }))
    } else if (t.type === 'VIDEO') {
      out.video.push(track('video', String(t.index), { codec: x.fourCC || null, width: Number(x.Width) || null, height: Number(x.Height) || null, bitrate: Number(x.Bit_rate) || null, selected: selected('VIDEO', t.index) }))
    } else if (t.type === 'TEXT') {
      out.text.push(track('text', String(t.index), { language: language(x.track_lang), codec: x.fourCC || null, selected: textOn === t.index }))
    }
  }
  return out
}

export class AvplayEngine implements Engine {
  readonly name = 'avplay'
  readonly capabilities: Capabilities = {
    // setSpeed takes whole numbers only and is silent above 1 (6): no speed choice.
    speeds: [1],
    audioSwitch: ['mp4', 'mkv', 'ts', 'hls'],
    // Through onsubtitlechange (5.7). Which embedded formats arrive is not confirmed on a TV (14.5).
    embeddedText: ['mp4', 'mkv', 'ts', 'hls'],
    bitmapSubtitles: false,
    // Tizen 7.0+ only, with avplaystore and IN_APP_MULTIVIEW (9); one picture is the baseline.
    twoVideos: false,
    videoOff: false,
    volume: false,
    // No crop on TV models (setVideoRoi is for signage): no zoom.
    pictureModes: ['fit', 'wide', 'standard', 'fill'],
    frameRate: false,
    rectangle: true,
  }

  private readonly f = new EngineFlows()
  private readonly av: AvPlay
  private readonly options: AvplayOptions
  private readonly object: HTMLElement
  private host: HTMLElement | null = null
  private mode: PictureMode = 'fit'
  private item: MediaItem | null = null
  private opened = false
  private wantPlay = false
  private gen = 0
  private lastTime = 0
  private muted = false
  /** One seek at a time (3: "the other API would not be allowed"); the newest target waits. */
  private seekBusy = false
  private seekNext: number | null = null
  private pendingPlayPause = false
  private pendingAudio: number | null = null
  private textOn: number | null = null
  private cueTimer: ReturnType<typeof setTimeout> | null = null
  private bufferingSince = 0
  /** Failed opens of this stream in a row: retried as Media3's loader does, buffering meanwhile. */
  private readonly retry = new LoadRetry()
  private retryTimer: ReturnType<typeof setTimeout> | null = null

  constructor(options: AvplayOptions = {}) {
    this.options = options
    this.av = options.av ?? (typeof webapis !== 'undefined' ? webapis!.avplay : (null as unknown as AvPlay))
    const o = document.createElement('object')
    o.setAttribute('type', 'application/avplayer')
    o.style.position = 'absolute'
    this.object = o
  }

  /* ---------- the picture (2.2–2.4) ---------- */

  setDisplay(host: HTMLElement | null): void {
    if (this.host === host) return
    if (this.object.parentNode) this.object.parentNode.removeChild(this.object)
    this.host = host
    if (host) {
      host.appendChild(this.object)
      this.relayout()
    }
  }

  relayout(): void {
    const host = this.host
    if (!host) return
    const w = host.clientWidth
    const h = host.clientHeight
    // 16:9 and 4:3 are boxes of that shape, stretched; fit keeps the picture's shape inside the host.
    let left = 0
    let top = 0
    let bw = w
    let bh = h
    if (this.mode === 'wide' || this.mode === 'standard') {
      const aspect = this.mode === 'wide' ? 16 / 9 : 4 / 3
      bw = Math.min(w, h * aspect)
      bh = bw / aspect
      left = (w - bw) / 2
      top = (h - bh) / 2
    }
    const s = this.object.style
    s.left = Math.round(left) + 'px'
    s.top = Math.round(top) + 'px'
    s.width = Math.round(bw) + 'px'
    s.height = Math.round(bh) + 'px'
    this.applyRect()
  }

  /** The object's place on the page, in AVPlay's 1920 × 1080 units (2.3: the guide's ratio formula). */
  private applyRect(): void {
    if (!this.opened) return
    const r = this.box()
    const page = this.options.pageWidth ? this.options.pageWidth() : document.documentElement.clientWidth
    const k = 1920 / (page || 1920)
    const x = Math.max(0, Math.round(r.left * k))
    const y = Math.max(0, Math.round(r.top * k))
    const w = Math.max(1, Math.min(1920 - x, Math.round(r.width * k)))
    const h = Math.max(1, Math.min(1080 - y, Math.round(r.height * k)))
    this.call(() => this.av.setDisplayRect(x, y, w, h))
    this.call(() => this.av.setDisplayMethod(this.mode === 'fit' ? 'PLAYER_DISPLAY_MODE_LETTER_BOX' : 'PLAYER_DISPLAY_MODE_FULL_SCREEN'))
  }

  /**
   * The object's box on the page. Samsung's TV Simulator takes the object off the page in open() and puts a
   * video element of its own in its place; the box is then where the host and the object's place in it say
   * (putting the object back would make the simulator's next open() fail). On a TV the object stays.
   */
  private box(): { left: number; top: number; width: number; height: number } {
    const o = this.object
    if (o.parentNode !== null || this.host === null) return o.getBoundingClientRect()
    const h = this.host.getBoundingClientRect()
    const s = o.style
    return {
      left: h.left + (parseFloat(s.left) || 0),
      top: h.top + (parseFloat(s.top) || 0),
      width: parseFloat(s.width) || h.width,
      height: parseFloat(s.height) || h.height,
    }
  }

  setPictureSize(mode: PictureMode): void {
    this.mode = this.capabilities.pictureModes.indexOf(mode) >= 0 ? mode : 'fit'
    this.relayout()
  }

  /* ---------- playing (5.2, 5.3) ---------- */

  get mediaItem(): MediaItem | null {
    return this.item
  }

  setMediaItem(item: MediaItem): void {
    if (this.opened) this.stop()
    this.item = item
    this.lastTime = item.live ? 0 : (item.startPositionMs ?? 0)
  }

  prepare(): void {
    if (!this.item) return
    this.retry.reset()
    this.cancelRetry()
    this.open(true)
  }

  /** Opens the item: for a prepare ([fresh]), or again after a failed open (the state stays buffering). */
  private open(fresh: boolean): void {
    const item = this.item
    if (!item) return
    this.teardown()
    const gen = ++this.gen
    if (fresh) this.f.reset()
    // Where it was when it was opened before (stopped, or the connection lost), else the item's own start.
    if (item.live) this.lastTime = 0
    this.f.position.value = this.lastTime
    this.f.playbackState.value = 'buffering'
    this.frameArmed = true
    const av = this.av
    try {
      av.open(this.options.resolve ? this.options.resolve(item.uri) : item.uri)
      this.opened = true
      av.setListener(this.listener(gen))
      this.applyRect()
      if (this.options.userAgent) this.call(() => av.setStreamingProperty('USER_AGENT', this.options.userAgent!))
      if (item.live) {
        // Start after a short buffer: the 10 s default makes zapping slow (8).
        this.call(() => av.setTimeoutForBuffering(10))
        // A live stream offered in several qualities starts on the sharpest (setForceHighestSupportedBitrate).
        if (containerOf(item) === 'hls') this.call(() => av.setStreamingProperty('ADAPTIVE_INFO', 'STARTBITRATE=HIGHEST'))
      } else {
        this.call(() => av.setBufferingParam('PLAYER_BUFFER_FOR_PLAY', 'PLAYER_BUFFER_SIZE_IN_SECOND', 4))
        this.call(() => av.setBufferingParam('PLAYER_BUFFER_FOR_RESUME', 'PLAYER_BUFFER_SIZE_IN_SECOND', 4))
        // The start position is a seek while IDLE (4.2); 0 and the very start cannot be sought (FAQ).
        if (this.lastTime >= 1000) av.seekTo(this.lastTime)
      }
    } catch (e) {
      this.fail(avError(nameOf(e), messageOf(e)))
      return
    }
    let done = false
    const timer = setTimeout(() => {
      if (done || gen !== this.gen) return
      done = true
      this.fail(avError('timeout', 'prepare did not answer'))
    }, this.options.prepareTimeoutMs ?? (item.live ? 20_000 : 30_000))
    av.prepareAsync(
      () => {
        if (done || gen !== this.gen) return
        done = true
        clearTimeout(timer)
        this.prepared()
      },
      (err) => {
        if (done || gen !== this.gen) return
        done = true
        clearTimeout(timer)
        this.fail(avError(err.name, err.message))
      },
    )
  }

  /** READY: the stream is open. Tracks and switches only count from PLAYING when prepared asynchronously (3). */
  private prepared(): void {
    // The stream got somewhere: a later failure starts counting again (Media3 resets its count then).
    this.retry.reset()
    this.readDuration()
    this.f.playbackState.value = 'ready'
    if (this.wantPlay) this.startPlaying()
  }

  private startPlaying(): void {
    if (this.seekBusy) {
      this.pendingPlayPause = true
      return
    }
    const st = this.state()
    if (st !== 'READY' && st !== 'PAUSED' && st !== 'PLAYING') return
    if (st !== 'PLAYING' && !this.call(() => this.av.play())) return
    this.f.isPlaying.value = true
    this.resumeCues()
    this.afterPlaying()
  }

  /** Things AVPlay only takes while PLAYING: the sound track asked for before, the track list. */
  private afterPlaying(): void {
    if (this.pendingAudio !== null) {
      const index = this.pendingAudio
      this.pendingAudio = null
      this.call(() => this.av.setSelectTrack('AUDIO', index))
    }
    this.readTracks()
    if (this.muted) this.call(() => this.av.disableAudioStream?.())
  }

  play(): void {
    this.playWhenReady = true
  }

  pause(): void {
    this.playWhenReady = false
  }

  get playWhenReady(): boolean {
    return this.wantPlay
  }

  set playWhenReady(on: boolean) {
    this.wantPlay = on
    this.f.playWhenReady.value = on
    if (!this.opened) return
    if (on) this.startPlaying()
    else if (this.seekBusy) this.pendingPlayPause = true
    else if (this.state() === 'PLAYING' && this.call(() => this.av.pause())) {
      this.f.isPlaying.value = false
      this.pauseCues()
    }
  }

  /** 5.4: one seek at a time, the newest target wins, a seek that never answers is given up on. */
  seekTo(positionMs: number): void {
    if (!this.opened) {
      this.lastTime = positionMs
      return
    }
    let ms = Math.max(1000, Math.floor(positionMs))
    const dur = this.durationRaw()
    // Seeking into the very last second races the end of the stream.
    if (dur > 2000) ms = Math.min(ms, dur - 1000)
    this.f.position.value = ms
    this.lastTime = ms
    this.f.seeking.value = true
    this.f.playbackState.value = 'buffering'
    this.frameArmed = true
    this.clearCues()
    if (this.seekBusy) {
      this.seekNext = ms
      return
    }
    this.runSeek(ms)
  }

  private runSeek(ms: number): void {
    const gen = this.gen
    let answered = false
    const finish = () => {
      if (answered || gen !== this.gen) return
      answered = true
      clearTimeout(guard)
      this.seekBusy = false
      if (this.seekNext !== null) {
        const n = this.seekNext
        this.seekNext = null
        this.runSeek(n)
        return
      }
      this.f.seeking.value = false
      this.f.playbackState.value = 'ready'
      if (this.pendingPlayPause) {
        this.pendingPlayPause = false
        this.playWhenReady = this.wantPlay
      }
      // Some firmware leaves the pipeline parked after a seek (5.4): play again if it should be playing.
      setTimeout(() => {
        if (gen !== this.gen || !this.wantPlay || this.seekBusy) return
        const st = this.state()
        if (st === 'READY' || st === 'PAUSED') this.startPlaying()
      }, 250)
    }
    this.seekBusy = true
    const guard = setTimeout(finish, this.options.seekTimeoutMs ?? 10_000)
    try {
      this.av.seekTo(ms, finish, finish)
    } catch {
      finish()
    }
  }

  stop(): void {
    this.cancelRetry()
    if (this.opened) this.lastTime = this.currentPosition
    this.teardown()
    this.gen++
    this.f.reset()
  }

  release(): void {
    this.stop()
    this.setDisplay(null)
  }

  /** 5.9: stop and close are allowed in every state; close lets the decoder go. */
  private teardown(): void {
    this.seekBusy = false
    this.seekNext = null
    this.pendingPlayPause = false
    this.clearCues()
    this.textOn = null
    if (!this.opened) return
    this.opened = false
    this.call(() => this.av.stop())
    this.call(() => this.av.close())
  }

  setPlaybackSpeed(_speed: number): void {
    // Not offered (capabilities.speeds is [1]): AVPlay plays other speeds without sound or not at all.
  }

  get volume(): number {
    return this.muted ? 0 : 1
  }

  /** AVPlay has no volume of its own; the TV's volume is the viewer's. Mute where the TV can (6.5+). */
  set volume(v: number) {
    const mute = v <= 0
    if (mute === this.muted) return
    this.muted = mute
    if (!this.opened) return
    this.call(() => (mute ? this.av.disableAudioStream?.() : this.av.enableAudioStream?.()))
  }

  /* ---------- reading ---------- */

  private state(): AvState {
    try {
      return this.av.getState()
    } catch {
      return 'NONE'
    }
  }

  private durationRaw(): number {
    try {
      return this.av.getDuration()
    } catch {
      return 0
    }
  }

  get currentPosition(): number {
    if (!this.opened) return this.item?.live ? 0 : this.lastTime
    if (this.seekBusy) return this.lastTime
    try {
      return this.av.getCurrentTime()
    } catch {
      return this.lastTime
    }
  }

  get duration(): number {
    // An endless live stream reports nothing meaningful (8).
    if (!this.opened || this.item?.live) return TIME_UNSET
    const d = this.durationRaw()
    return d > 0 ? d : TIME_UNSET
  }

  /** AVPlay has no way to read the buffer (4.6): the position is the best there is. */
  get bufferedPosition(): number {
    return this.currentPosition
  }

  get isSeekable(): boolean {
    if (!this.opened) return false
    if (!this.item?.live) return this.duration !== TIME_UNSET
    const w = this.f.liveWindow.value
    return w !== null && w.endMs - w.startMs > 10_000
  }

  readonly playbackState = this.f.playbackState
  readonly error = this.f.error
  readonly isPlaying = this.f.isPlaying
  readonly playWhenReadyFlow = this.f.playWhenReady
  readonly position = this.f.position
  readonly durationFlow = this.f.duration
  readonly buffered = this.f.buffered
  readonly liveWindow = this.f.liveWindow
  readonly seeking = this.f.seeking
  readonly tracks = this.f.tracks
  readonly videoFormat = this.f.videoFormat
  readonly cues = this.f.cues
  readonly renderedFirstFrame = this.f.renderedFirstFrame
  readonly loadFailed = this.f.loadFailed

  stats(): EngineStats {
    const pos = this.currentPosition
    return {
      bufferedPositionMs: pos,
      totalBufferedMs: 0,
      decodedFrames: null,
      droppedFrames: null,
      loadedBytes: null,
      bitrate: this.f.videoFormat.value?.bitrate || null,
    }
  }

  private readDuration(): void {
    this.f.duration.value = this.duration
    if (!this.item?.live) return
    // A live HLS window: "start|end" in ms (4.7). A live MPEG-TS stream keeps none.
    try {
      const parts = this.av.getStreamingProperty('GET_LIVE_DURATION').split('|')
      const startMs = Number(parts[0])
      const endMs = Number(parts[1])
      if (endMs > startMs) this.f.liveWindow.value = { startMs, endMs }
    } catch {
      // Not there on Tizen 2.3, or not in this state.
    }
  }

  private readTracks(): void {
    let all: AvStreamInfo[] = []
    let current: AvStreamInfo[] = []
    try {
      all = this.av.getTotalTrackInfo()
      current = this.av.getCurrentStreamInfo()
    } catch {
      return
    }
    const t = readAvTracks(all, current, this.textOn)
    this.f.tracks.value = t.audio.length + t.video.length + t.text.length === 0 ? NO_TRACKS : t
    const v = t.video.find((x) => x.selected) ?? t.video[0]
    if (v && v.width && v.height) this.f.videoFormat.value = { width: v.width, height: v.height, frameRate: 0, codec: v.codec, bitrate: v.bitrate ?? 0 }
  }

  selectTrack(type: TrackType, id: string | null): void {
    if (type === 'audio' && id !== null) {
      const index = Number(id)
      // Sound tracks only switch while PLAYING (4.4); a choice made before waits for it.
      if (this.state() !== 'PLAYING') this.pendingAudio = index
      else this.call(() => this.av.setSelectTrack('AUDIO', index))
      this.markSelected('audio', id)
    } else if (type === 'text') {
      this.clearCues()
      if (id === null) {
        this.textOn = null
        this.call(() => this.av.setSilentSubtitle(true))
      } else {
        this.textOn = Number(id)
        this.call(() => this.av.setSilentSubtitle(false))
        this.call(() => this.av.setSelectTrack('TEXT', Number(id)))
      }
      this.markSelected('text', id)
    }
  }

  private markSelected(type: 'audio' | 'text', id: string | null): void {
    const t = this.f.tracks.value
    const mark = (list: Track[]) => list.map((x) => (x.selected === (x.id === id) ? x : { ...x, selected: x.id === id }))
    this.f.tracks.value = type === 'audio' ? { ...t, audio: mark(t.audio) } : { ...t, text: mark(t.text) }
  }

  setVideoEnabled(_on: boolean): void {
    // Not available (capabilities.videoOff): AVPlay has no switch for the picture alone.
  }

  /* ---------- AVPlay's events (4.3, 10) ---------- */

  private listener(gen: number): AvListener {
    const live = () => gen === this.gen
    return {
      onbufferingstart: () => {
        if (!live()) return
        this.bufferingSince = Date.now()
        if (this.f.playbackState.value !== 'error') this.f.playbackState.value = 'buffering'
      },
      onbufferingcomplete: () => {
        if (!live()) return
        this.bufferingSince = 0
        if (this.f.playbackState.value === 'buffering' && !this.seekBusy) this.f.playbackState.value = 'ready'
      },
      oncurrentplaytime: (ms) => {
        if (!live()) return
        this.lastTime = ms
        if (this.seekBusy) return
        this.f.position.value = ms
        // The first time the clock runs after a start or a seek, a picture is on screen.
        if (this.frameArmed) {
          this.frameArmed = false
          this.f.renderedFirstFrame.emit(undefined)
        }
        if (this.item?.live) this.readDuration()
      },
      onstreamcompleted: () => {
        if (!live()) return
        // The guide stops here, or the last picture stays on screen (4.1).
        this.call(() => this.av.stop())
        this.f.isPlaying.value = false
        this.f.playbackState.value = 'ended'
      },
      onerror: (name) => {
        if (!live() || name === 'PLAYER_ERROR_NONE') return
        if (name === 'PLAYER_ERROR_SEEK_FAILED') return // keeps playing where it was
        this.fail(avError(name))
      },
      onerrormsg: (name, json) => {
        if (!live()) return
        const status = httpStatusIn(json)
        if (status >= 400) this.fail({ kind: 'http', status, message: `HTTP ${status}`, code: name })
      },
      onevent: (id, data) => {
        if (!live() || id !== 'PLAYER_MSG_RESOLUTION_CHANGED') return
        // The picture changed size in an adaptive stream: read the tracks again.
        void data
        if (this.state() === 'PLAYING') this.readTracks()
      },
      onsubtitlechange: (duration, text, type) => {
        if (!live()) return
        this.showCue(duration, text, type)
      },
    }
  }

  /** Set by a start or a seek: the next clock tick means a picture is there (onRenderedFirstFrame). */
  private frameArmed = false

  private fail(e: PlayerError): void {
    // An HTTP status from onerrormsg is the better reason: keep it when onerror follows.
    if (this.f.error.value?.kind === 'http' && e.kind !== 'http') return
    // The same failure told twice (onerrormsg, then onerror): the retry is already on its way.
    if (this.retryTimer !== null) return
    this.teardown()
    const wait = this.item ? this.retry.next(e, this.item.live) : null
    if (wait === null) {
      this.f.fail(e)
      return
    }
    // Tried again as Media3's loader would (Engine.LoadRetry): ExoPlayer stays buffering all that time.
    this.f.isPlaying.value = false
    this.f.playbackState.value = 'buffering'
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      this.open(false)
    }, wait)
    this.f.loadFailed.emit(e)
  }

  private cancelRetry(): void {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer)
    this.retryTimer = null
  }

  /* ---------- the stream's own subtitles (5.7) ---------- */

  private cueEnds = 0
  private cueLeft = 0

  private showCue(duration: string | number, text: string, type: string | number): void {
    if (this.textOn === null) return
    // A new line replaces the one on screen. '1' is a picture: not drawn (capabilities.bitmapSubtitles).
    this.clearCues()
    if (String(type) === '1') return
    const plain = cleanCueText(String(text || '')).replace(/<(?!\/?[ibu]>)[^>]+>/gi, '')
    if (!plain.trim()) return
    this.f.cues.value = [{ text: plain.replace(/\{\\[^}]*\}/g, ''), top: assTop(plain) }]
    const ms = parseInt(String(duration), 10) || 0
    // No "clear" event exists: the line goes after its duration.
    if (ms > 0) {
      this.cueEnds = Date.now() + ms
      this.cueTimer = setTimeout(() => this.clearCues(), ms)
    }
  }

  /** Paused: the line stays, its timer waits (5.7). */
  private pauseCues(): void {
    if (!this.cueTimer) return
    clearTimeout(this.cueTimer)
    this.cueTimer = null
    this.cueLeft = Math.max(0, this.cueEnds - Date.now())
  }

  private resumeCues(): void {
    if (this.cueTimer || this.cueLeft <= 0 || this.f.cues.value.length === 0) return
    this.cueEnds = Date.now() + this.cueLeft
    this.cueTimer = setTimeout(() => this.clearCues(), this.cueLeft)
    this.cueLeft = 0
  }

  private clearCues(): void {
    if (this.cueTimer) clearTimeout(this.cueTimer)
    this.cueTimer = null
    this.cueLeft = 0
    if (this.f.cues.value.length > 0) this.f.cues.value = []
  }

  /** Runs one synchronous AVPlay call; false when it threw (a call in the wrong state, an old firmware). */
  private call(fn: () => void): boolean {
    try {
      fn()
      return true
    } catch {
      return false
    }
  }

  /** For the watchdog of a host: seconds the player has been loading, 0 when not. */
  get bufferingForMs(): number {
    return this.bufferingSince ? Date.now() - this.bufferingSince : 0
  }

  /** For tests: the object element that marks the picture's place. */
  get element(): HTMLElement {
    return this.object
  }
}

function nameOf(e: unknown): string {
  const name = e && typeof e === 'object' ? (e as { name?: unknown }).name : undefined
  return name ? String(name) : 'UnknownError'
}

function messageOf(e: unknown): string {
  const message = e && typeof e === 'object' ? (e as { message?: unknown }).message : undefined
  return message ? String(message) : ''
}
