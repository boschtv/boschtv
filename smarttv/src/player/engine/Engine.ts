/**
 * The one video player every screen uses: the film player, the live player and the small preview on a
 * page. It is shaped after what the Kotlin code asks of Media3's ExoPlayer (Playback.kt, PlayerActivity.kt,
 * LiveSession.kt), with the same words, so those screens port line by line:
 *
 *   player.setMediaItem(Playback.item(url), startMs)   → engine.setMediaItem({ uri, live, startPositionMs })
 *   player.prepare(); player.playWhenReady = true      → engine.prepare(); engine.playWhenReady = true
 *   player.currentPosition, duration, bufferedPosition → the same getters (and the StateFlows below)
 *   onPlaybackStateChanged, onPlayerError              → engine.playbackState, engine.error (StateFlows)
 *   onTracksChanged, setOverrideForType(…)             → engine.tracks, engine.selectTrack(…)
 *   onRenderedFirstFrame                               → engine.renderedFirstFrame (a SharedFlow)
 *   PlayerView.resizeMode, Surface size                → engine.setPictureSize(…), the host element
 *
 * Three engines implement it: Html5Engine (a plain <video>, LG webOS and VIDAA), AvplayEngine (Samsung's
 * webapis.avplay) and MseEngine (hls.js and mpegts.js in a desktop browser). What one of them cannot do
 * is in its [Capabilities], so a screen hides an option instead of offering one that fails.
 */
import { MutableStateFlow, SharedFlow, type StateFlow } from '../../kit/flow'
import { substringBefore } from '../../kit/strings'

/** Media3's C.TIME_UNSET: a duration or position nobody knows yet (a live stream has no duration). */
export const TIME_UNSET = -9007199254740991

/** Player.STATE_*, plus the error state that Media3 keeps in `playerError` next to STATE_IDLE. */
export type PlaybackState = 'idle' | 'buffering' | 'ready' | 'ended' | 'error'

/** How the address is played: HLS (.m3u8), MPEG-TS (live channels, .ts) or a file (MP4, MKV, …). */
export type Container = 'hls' | 'ts' | 'mp4' | 'mkv' | 'other'

/** Playback.item(): what to play. */
export interface MediaItem {
  uri: string
  /** A live channel: plays at its own speed, has no duration, may have a window to seek back in. */
  live: boolean
  /** Where to start, in ms (`setMediaItem(item, startPositionMs)`). */
  startPositionMs?: number
  /** For the TV's now-playing display, where the platform has one. */
  title?: string
  subtitle?: string
  /** Overrides what the address says (an Xtream address without an extension). */
  container?: Container
}

/** The container an address points at: Playback.item's `.m3u8` check, and the file extension. */
export function containerOf(item: Pick<MediaItem, 'uri' | 'container'>): Container {
  if (item.container) return item.container
  const path = substringBefore(substringBefore(item.uri, '?'), '#').toLowerCase()
  const ext = path.slice(path.lastIndexOf('.') + 1)
  if (ext === 'm3u8' || ext === 'm3u') return 'hls'
  if (ext === 'ts' || ext === 'mts' || ext === 'm2ts') return 'ts'
  if (ext === 'mp4' || ext === 'm4v' || ext === 'mov') return 'mp4'
  if (ext === 'mkv' || ext === 'webm') return 'mkv'
  return 'other'
}

/**
 * The kinds of failure the Kotlin code tells apart (PlaybackException error codes and the exceptions
 * behind them): a dropped or refused connection is retried, an HTTP status says why the provider
 * refused, a picture this TV cannot decode moves to another copy at once (LiveSession.undecodable).
 */
export type ErrorKind =
  /** No connection, a timeout, the connection dropped (ERROR_CODE_IO_NETWORK_CONNECTION_*). */
  | 'network'
  /** The provider answered with an HTTP error ([PlayerError.status]; ERROR_CODE_IO_BAD_HTTP_STATUS). */
  | 'http'
  /** The decoder could not start or failed while decoding (ERROR_CODE_DECODER_INIT_FAILED, DECODING_FAILED). */
  | 'decoder'
  /** The file or its codec is not something this TV plays (DECODING_FORMAT_UNSUPPORTED / EXCEEDS_CAPABILITIES, parsing errors). */
  | 'format'
  /** Live: the position fell out of the window the stream keeps (BehindLiveWindowException). */
  | 'behindLiveWindow'
  /** The address is wrong or the file is gone (ERROR_CODE_IO_FILE_NOT_FOUND, an invalid URI). */
  | 'source'
  /** The engine never answered (a prepare or seek that hangs on some TVs). */
  | 'timeout'
  | 'unknown'

export interface PlayerError {
  kind: ErrorKind
  /** The engine's own words, for the error log (no address in it: it carries the login). */
  message: string
  /** The HTTP status, for [kind] 'http'. */
  status?: number
  /** The engine's own code or name (MediaError code, hls.js details, AVPlay error name). */
  code?: string
}

/**
 * Whether [e] can be a provider that gives no second stream: they answer with all kinds of statuses, or just
 * hang up. Not a file that is gone, nor one this TV cannot play.
 */
export function maybeRefused(e: PlayerError): boolean {
  if (e.kind === 'http') return e.status !== 404 && e.status !== 416
  return e.kind === 'network' || e.kind === 'timeout' || e.kind === 'unknown'
}

/** The provider has the channel but does not give it on this line. Other statuses are of a line in use (458, 509) or a server in trouble. */
export function refuses(e: PlayerError): boolean {
  return e.kind === 'http' && (e.status === 401 || e.status === 403 || e.status === 407)
}

/** LiveSession.undecodable: errors after which the next copy is tried at once instead of retrying. */
export function undecodable(e: PlayerError | null): boolean {
  return e !== null && (e.kind === 'decoder' || e.kind === 'format')
}

/**
 * Playback.player's `patient` load-error policy, as Media3's Loader applies it to every load of a stream
 * (the playlist, a piece, an MPEG-TS connection): `DefaultLoadErrorHandlingPolicy(12)` retries a failed
 * load 12 times before the player reports the error, the first retry at once and every next one after
 * `min((errorCount - 1) * 1000, 5000)` ms, capped at 900 ms by `patient`. All that time the player stays
 * STATE_BUFFERING. An HTTP refusal (404 too: Media3's InvalidResponseCodeException is not one of the
 * exceptions it gives up on at once), a broken connection and a timeout are retried; a stream that cannot
 * be read or decoded is not. So a channel that answers 404 is asked 13 times in about 10 seconds per
 * open, with the spinner on, before LiveSession.retry() even counts one attempt (seen on the reference
 * emulator: every attempt of the demo's 2007 keeps the spinner up for about 10 s, .ts and .m3u8 alike).
 * The engines keep to this, so the session's own counts and delays mean what they mean on Android.
 */
export const LOAD_RETRIES = 12
/** A channel has its own ladder of attempts (LiveSession): more here, and a dead one is asked for every second without end. */
export const LIVE_LOAD_RETRIES = 3

/** The wait before the retry after the [errorCount]th failed load in a row (1 for the first). */
export function loadRetryDelayMs(errorCount: number): number {
  return Math.min((errorCount - 1) * 1000, 5000, 900)
}

/** Whether Media3's loader would retry a load that failed with [e]. */
export function retriedByLoader(e: PlayerError): boolean {
  if (e.kind === 'network' || e.kind === 'timeout') return true
  // 416 is DataSourceException POSITION_OUT_OF_RANGE, which Media3 does not retry.
  return e.kind === 'http' && e.status !== 416
}

/**
 * Counts the failed loads of one stream in a row. [next] gives the wait before the next try, or null when
 * the error is to be reported: not one the loader retries, or the 13th in a row. [reset] when the stream
 * makes progress (it played: Media3 resets the count when a load got further) and on every new prepare.
 */
export class LoadRetry {
  private errors = 0

  reset(): void {
    this.errors = 0
  }

  /** [live]: a channel. One the provider refuses is for LiveSession to ask again, sparingly. */
  next(e: PlayerError, live: boolean = false): number | null {
    if (!retriedByLoader(e) || (live && refuses(e)) || this.errors >= (live ? LIVE_LOAD_RETRIES : LOAD_RETRIES)) return null
    this.errors++
    return loadRetryDelayMs(this.errors)
  }

  /** The failed loads so far, for tests and the lab. */
  get count(): number {
    return this.errors
  }
}

export type TrackType = 'audio' | 'video' | 'text'

/** One track of the stream: what readTracks reads from a Media3 Format. */
export interface Track {
  /** The engine's own handle, given back to [Engine.selectTrack]. */
  id: string
  type: TrackType
  /** ISO 639 code as the file has it ("en", "eng", "nld"); null when unknown or "und". */
  language: string | null
  label: string | null
  /** As the engine names it ("avc1.64001f", "mp4a.40.2", "AC3", "H264"). */
  codec: string | null
  /** Audio: 1 mono, 2 stereo, 6 is 5.1. */
  channels: number | null
  width: number | null
  height: number | null
  bitrate: number | null
  frameRate: number | null
  selected: boolean
  /** Format.isTrackSupported: false for a track the TV lists but cannot play. */
  supported: boolean
  /** C.SELECTION_FLAG_FORCED. */
  forced: boolean
  /** C.ROLE_FLAG_DESCRIBES_MUSIC_AND_SOUND (SDH). */
  hearingImpaired: boolean
}

export interface Tracks {
  audio: Track[]
  video: Track[]
  text: Track[]
  /** The TV has not said yet which subtitles the file has: an empty [text] means nothing until this is gone. */
  textPending?: true
}

export const NO_TRACKS: Tracks = { audio: [], video: [], text: [] }

/** A subtitle line of the stream's own subtitles, to draw ourselves (Media3's Cue). */
export interface Cue {
  /** Keeps <i>, <b> and <u>; other markup is gone. */
  text: string
  /** The file places the line in the top half (Subtitles.kt nearTop). */
  top: boolean
}

/** The picture of the playing stream (Media3's videoFormat). */
export interface VideoFormat {
  width: number
  height: number
  /** 0 when the platform does not tell. */
  frameRate: number
  codec: string | null
  bitrate: number
  /** The whole file's weight, bits a second, worked out from its size; left out when the platform does not tell. */
  fileBitrate?: number
}

/** LiveActivity's PictureSize: ORIGINAL fit, WIDE 16:9, STANDARD 4:3, STRETCH fill, ZOOM crop. */
export type PictureMode = 'fit' | 'wide' | 'standard' | 'fill' | 'zoom'

/** The live window: from where to where a live stream can be sought, in the engine's position ms. */
export interface LiveWindow {
  startMs: number
  endMs: number
}

/**
 * What the live watchdog (LiveSession.unstick) and the info panel (readStats) read once a second. A
 * field the platform cannot tell is null. "Data arrives but no frames": [bufferedPositionMs] or
 * [loadedBytes] grows while [decodedFrames] stands still.
 */
export interface EngineStats {
  bufferedPositionMs: number
  /** Buffered ahead of the position (Media3 totalBufferedDuration). */
  totalBufferedMs: number
  decodedFrames: number | null
  droppedFrames: number | null
  loadedBytes: number | null
  /** The stream's bitrate, bits a second, when known. */
  bitrate: number | null
}

/** What an engine can do here. The screens read this and hide what is not there. */
export interface Capabilities {
  /** Speeds that play with sound (Playback.SPEEDS where possible). [1] means no speed choice. */
  speeds: readonly number[]
  /** Containers in which another sound track can be chosen. */
  audioSwitch: readonly Container[]
  /** Containers whose own (embedded) text subtitles reach [Engine.cues]. */
  embeddedText: readonly Container[]
  /** Subtitles that are pictures (PGS, VobSub, DVB). */
  bitmapSubtitles: boolean
  /** Two engines can show a picture at the same time (a clip over the programme). */
  twoVideos: boolean
  /** The picture can be switched off while the sound goes on (LiveSession.picture). */
  videoOff: boolean
  /** The volume can be set (0..1) inside the app; false: only mute or not at all. */
  volume: boolean
  /** Picture modes the engine can show. */
  pictureModes: readonly PictureMode[]
  /** The video frame rate is reported (frame-rate fix of downloaded subtitles, FrameRateMatch). */
  frameRate: boolean
  /** The video can be drawn in a rectangle with page content over it (the in-page preview). */
  rectangle: boolean
}

export function can(list: readonly Container[], item: MediaItem | null): boolean {
  return item !== null && list.indexOf(containerOf(item)) >= 0
}

/** The small window over other apps: not here (now), possible, or open. */
export type SmallWindow = 'no' | 'ready' | 'on'

export interface Engine {
  readonly name: string
  readonly capabilities: Capabilities

  /**
   * Where the picture goes: the engine fills [host] with its video (an element under the page, sized
   * and placed by the screen's CSS). Null takes it away. Call [relayout] after the host moved or changed size.
   */
  setDisplay(host: HTMLElement | null): void
  relayout(): void
  setPictureSize(mode: PictureMode): void

  setMediaItem(item: MediaItem): void
  readonly mediaItem: MediaItem | null
  /**
   * Opens the item (and the connection). Again after [stop] or an error: opens it once more, where it was, as
   * Media3 does. [MediaItem.startPositionMs] only counts for the first time.
   */
  prepare(): void
  play(): void
  pause(): void
  playWhenReady: boolean
  seekTo(positionMs: number): void
  /** Closes the connection; the item and [currentPosition] stay, [prepare] opens it again (a one-stream line). */
  stop(): void
  /** Lets go of everything; the engine cannot be used after this. */
  release(): void
  setPlaybackSpeed(speed: number): void

  /** 0..1. Where [Capabilities.volume] is false, 0 mutes and anything else unmutes. */
  volume: number

  readonly currentPosition: number
  /** [TIME_UNSET] when unknown or live. */
  readonly duration: number
  readonly bufferedPosition: number
  /** Media3's isCurrentMediaItemSeekable. */
  readonly isSeekable: boolean

  readonly playbackState: StateFlow<PlaybackState>
  readonly error: StateFlow<PlayerError | null>
  readonly isPlaying: StateFlow<boolean>
  readonly playWhenReadyFlow: StateFlow<boolean>
  /** Updated a few times a second while playing; read [currentPosition] for an exact value. */
  readonly position: StateFlow<number>
  readonly durationFlow: StateFlow<number>
  readonly buffered: StateFlow<number>
  readonly liveWindow: StateFlow<LiveWindow | null>
  /** True from a seek until the picture is there again: loading then is not a stall (onPositionDiscontinuity). */
  readonly seeking: StateFlow<boolean>
  readonly tracks: StateFlow<Tracks>
  readonly videoFormat: StateFlow<VideoFormat | null>
  /** The stream's own subtitle lines now on screen (empty when off or when the platform draws them). */
  readonly cues: StateFlow<Cue[]>
  /** Emits when the first picture after a prepare or a seek is on screen (onRenderedFirstFrame). */
  readonly renderedFirstFrame: SharedFlow<void>
  /** A load failed and is tried again (Media3's AnalyticsListener.onLoadError): the player is still buffering. */
  readonly loadFailed: SharedFlow<PlayerError>

  /** Chooses a track ([id] from [tracks]); null for 'text' turns subtitles off. */
  selectTrack(type: TrackType, id: string | null): void
  /** LiveSession.picture: the picture off while the sound goes on, where [Capabilities.videoOff]. */
  setVideoEnabled(on: boolean): void

  stats(): EngineStats

  /** Only an engine whose picture can leave the app (the iPhone's picture in picture) has these three. */
  readonly smallWindow?: StateFlow<SmallWindow>
  showSmallWindow?(on: boolean): void
  /** The viewer paused (false) or went on (true) in that window; [playWhenReady] says so already. */
  readonly askedOutside?: SharedFlow<boolean>
}

/* ---------- shared by the engines ---------- */

/** The StateFlows every engine keeps; an engine sets them, the screens read them. */
export class EngineFlows {
  readonly playbackState = new MutableStateFlow<PlaybackState>('idle')
  readonly error = new MutableStateFlow<PlayerError | null>(null)
  readonly isPlaying = new MutableStateFlow(false)
  readonly playWhenReady = new MutableStateFlow(false)
  readonly position = new MutableStateFlow(0)
  readonly duration = new MutableStateFlow(TIME_UNSET)
  readonly buffered = new MutableStateFlow(0)
  readonly liveWindow = new MutableStateFlow<LiveWindow | null>(null)
  readonly seeking = new MutableStateFlow(false)
  readonly tracks = new MutableStateFlow<Tracks>(NO_TRACKS)
  readonly videoFormat = new MutableStateFlow<VideoFormat | null>(null)
  readonly cues = new MutableStateFlow<Cue[]>([])
  readonly renderedFirstFrame = new SharedFlow<void>()
  readonly loadFailed = new SharedFlow<PlayerError>()

  fail(e: PlayerError): void {
    this.error.value = e
    this.playbackState.value = 'error'
    this.isPlaying.value = false
  }

  /** Back to nothing loaded (stop, a new item). */
  reset(): void {
    this.playbackState.value = 'idle'
    this.error.value = null
    this.isPlaying.value = false
    this.position.value = 0
    this.duration.value = TIME_UNSET
    this.buffered.value = 0
    this.liveWindow.value = null
    this.seeking.value = false
    this.tracks.value = NO_TRACKS
    this.videoFormat.value = null
    this.cues.value = []
  }
}

/** A track with every optional field empty: engines fill in what they know. */
export function track(type: TrackType, id: string, fields: Partial<Track>): Track {
  return {
    id,
    type,
    language: null,
    label: null,
    codec: null,
    channels: null,
    width: null,
    height: null,
    bitrate: null,
    frameRate: null,
    selected: false,
    supported: true,
    forced: false,
    hearingImpaired: false,
    ...fields,
  }
}

/** "und", "" and the like are no language. */
export function language(code: string | null | undefined): string | null {
  if (!code) return null
  const c = code.trim()
  return c === '' || c === 'und' || c === 'unk' || c === 'zxx' || c === 'mis' ? null : c
}

/** A track name that says it is for the hard of hearing (TrackList.hearingImpaired, the common markers). */
export function sdhLabel(label: string | null | undefined): boolean {
  return !!label && /\b(sdh|cc|hoh|hearing impaired)\b/i.test(label)
}

export function forcedLabel(label: string | null | undefined): boolean {
  return !!label && /\bforced\b/i.test(label)
}

export interface Box {
  left: number
  top: number
  width: number
  height: number
  /** How the picture fills the box: CSS object-fit. */
  fit: 'contain' | 'fill' | 'cover'
}

/**
 * Where the picture goes inside a host of [w] × [h] for [mode] (LiveActivity.Picture): fit and zoom use
 * the whole host and keep the picture's shape (zoom cuts off the edges), fill stretches it, 16:9 and 4:3
 * stretch it into a centred box of that shape.
 */
export function pictureBox(w: number, h: number, mode: PictureMode): Box {
  if (mode === 'wide' || mode === 'standard') {
    const aspect = mode === 'wide' ? 16 / 9 : 4 / 3
    const bw = Math.min(w, h * aspect)
    const bh = bw / aspect
    return { left: Math.round((w - bw) / 2), top: Math.round((h - bh) / 2), width: Math.round(bw), height: Math.round(bh), fit: 'fill' }
  }
  return { left: 0, top: 0, width: w, height: h, fit: mode === 'fill' ? 'fill' : mode === 'zoom' ? 'cover' : 'contain' }
}

/**
 * The frame rate from picture times (FrameRateMeter in the Kotlin core): the middle of the last gaps
 * between frames, snapped to the common rates. 0 until enough frames were seen.
 */
export class FrameRateMeter {
  private last = -1
  private gaps: number[] = []

  reset(): void {
    this.last = -1
    this.gaps = []
  }

  /** [mediaTimeS]: the picture's own time in seconds. Returns the rate once it is known, else 0. */
  add(mediaTimeS: number): number {
    if (this.last >= 0) {
      const gap = mediaTimeS - this.last
      // A skipped frame or a seek is not a frame gap.
      if (gap > 0.005 && gap < 0.1) {
        this.gaps.push(gap)
        if (this.gaps.length > 30) this.gaps.shift()
      }
    }
    this.last = mediaTimeS
    if (this.gaps.length < 12) return 0
    const sorted = this.gaps.slice(0)
    // Insertion sort: Array.sort is not stable on old TVs, and this list is short.
    for (let i = 1; i < sorted.length; i++) {
      const v = sorted[i]!
      let j = i - 1
      while (j >= 0 && sorted[j]! > v) {
        sorted[j + 1] = sorted[j]!
        j--
      }
      sorted[j + 1] = v
    }
    return snapRate(1 / sorted[sorted.length >> 1]!)
  }
}

const RATES = [23.976, 24, 25, 29.97, 30, 47.952, 48, 50, 59.94, 60]

/** FrameRates.snap: the nearest common rate, when within 1.5%. */
export function snapRate(fps: number): number {
  let best = fps
  let diff = Infinity
  for (const r of RATES) {
    const d = Math.abs(r - fps)
    if (d < diff) {
      diff = d
      best = r
    }
  }
  return diff / best < 0.015 ? best : Math.round(fps * 1000) / 1000
}
