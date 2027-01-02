/**
 * The engine for TVs whose own media pipeline plays IPTV streams from a plain <video> element: LG webOS
 * and VIDAA. The TV decodes MPEG-TS, HLS, MKV and MP4 with AC3/EAC3/DTS sound itself; this file only
 * turns the element's events into the Engine's state, the way Media3's listener calls come in on Android.
 *
 * MseEngine builds on it for the desktop browser: it only changes how an address is loaded.
 */
import { cleanCueText } from './Cues'
import {
  EngineFlows,
  FrameRateMeter,
  LoadRetry,
  NO_TRACKS,
  TIME_UNSET,
  containerOf,
  forcedLabel,
  language,
  pictureBox,
  sdhLabel,
  track,
  type Capabilities,
  type Container,
  type Cue,
  type Engine,
  type EngineStats,
  type MediaItem,
  type PictureMode,
  type PlayerError,
  type Track,
  type TrackType,
  type Tracks,
  type VideoFormat,
} from './Engine'

export interface Html5Options {
  /** The address to really ask for (Platform.url: the development proxy in a desktop browser). */
  resolve?: (url: string) => string
  /** Speeds that keep their sound on this platform; [1] hides the speed choice until a TV proves more. */
  speeds?: readonly number[]
  /** Containers whose own subtitles this TV hands to the page as text tracks. */
  embeddedText?: readonly Container[]
  /**
   * Asks the address once more after a failure, to tell an HTTP refusal (a full line, an expired
   * account) from a broken connection: <video> itself does not say. Returns the status, or 0.
   */
  probe?: ((url: string) => Promise<number>) | null
  /** Subtitles inside a file that the TV reads and draws itself, where it keeps them from the page (LG). */
  tvText?: (video: HTMLVideoElement) => TvText
}

/** A subtitle track of the file as the TV's own player lists it; its place in the list is its number. */
export interface TvTextTrack {
  language: string | null
  /** A picture track (PGS, VobSub), which the TV does not draw. */
  bitmap: boolean
}

/** The TV's own player, for the subtitles it does not hand to the page (platform/webosText.ts). */
export interface TvText {
  /** The element was given a new file. [onTracks]: once, when the TV has read it; never when the TV does not say. */
  open(onTracks: (tracks: TvTextTrack[]) => void): void
  /** Draws track [index], or nothing (null). [refused]: the TV did not do it. */
  select(index: number | null, refused: () => void): void
  /** The element let go of the file. */
  close(): void
}

/** How long after a file opened the TV may take to list its subtitles, before it counts as not saying. */
const TV_TEXT_MS = 4_000
/** Marks the TV's own tracks among the ids of the element's. */
const TV_ID = 'tv'

const ALL: readonly Container[] = ['hls', 'ts', 'mp4', 'mkv', 'other']

/**
 * Playback.player's load control (`setBufferDurationsMs(…, 1_500, 4_000)`, live and films alike): ExoPlayer
 * starts playing, and reports READY, once 1.5 s of picture is loaded ahead, and after a stall once 4 s is.
 * A browser starts on the first frames; held back the same way, a live stream plays as far behind the
 * signal as on Android (the info panel's buffer: 1 s there, 0 s without this) and rides out the same
 * hiccups.
 */
const START_AHEAD_MS = 1_500
const RESTART_AHEAD_MS = 4_000

/** Containers whose frame rate Media3 reads from the file (MP4, Matroska, AVI ...): the measured one stands in. */
const RATE_IN_FILE: readonly Container[] = ['mp4', 'mkv', 'other']

/** The element's track lists, where the engine has them (webOS, VIDAA; Chrome only behind a flag). */
interface MediaTrackLike {
  id: string
  kind: string
  label: string
  language: string
  enabled?: boolean
  selected?: boolean
}
interface TrackListLike<T> {
  readonly length: number
  [index: number]: T
  addEventListener?(type: string, fn: () => void): void
  removeEventListener?(type: string, fn: () => void): void
}

type VideoWithExtras = HTMLVideoElement & {
  audioTracks?: TrackListLike<MediaTrackLike>
  videoTracks?: TrackListLike<MediaTrackLike>
  webkitDecodedFrameCount?: number
  webkitDroppedFrameCount?: number
  webkitAudioDecodedByteCount?: number
  webkitVideoDecodedByteCount?: number
  mozHasAudio?: boolean
  requestVideoFrameCallback?: (fn: (now: number, meta: { mediaTime: number }) => void) => number
  cancelVideoFrameCallback?: (handle: number) => void
}

/** What a file calls its track, unless that is only the program that made it ("SoundHandler", "Core Media Audio"). */
export function ownLabel(label: string | null | undefined): string | null {
  return label && !/handler|^core media|^iso media|^gpac/i.test(label) ? label : null
}

export class Html5Engine implements Engine {
  readonly name: string = 'html5'
  readonly capabilities: Capabilities
  protected readonly f = new EngineFlows()
  protected readonly video: VideoWithExtras
  protected readonly resolve: (url: string) => string
  protected item: MediaItem | null = null
  /** Prepared and not stopped since: the element holds (or is opening) a connection. */
  protected prepared = false
  private host: HTMLElement | null = null
  private mode: PictureMode = 'fit'
  private wantPlay = false
  /**
   * Where the item is while the element cannot say: before its file is open, after [stop], and while a lost
   * connection is opened again. [currentPosition] gives it meanwhile and [load] starts there.
   */
  protected pendingStart = 0
  /** A library starts at [pendingStart] itself: no seek after the metadata. */
  private startHandled = false
  private firstFrameArmed = false
  private frameHandle = 0
  private readonly meter = new FrameRateMeter()
  private textTrack: TextTrack | null = null
  private readonly tvText: TvText | null
  /** What the TV said this file has; null while it has not. */
  private tvTracks: TvTextTrack[] | null = null
  private tvPending = false
  private tvTimer: ReturnType<typeof setTimeout> | null = null
  /** The TV's track to show: kept when the same item is opened again, so a lost connection never loses the subtitles. */
  private tvWanted: number | null = null
  /** The one asked of the TV since the file was opened. */
  private tvAsked: number | null = null
  /** The file played since it was opened: a choice made before that is lost on the TV. */
  private tvStarted = false
  private readonly probe: ((url: string) => Promise<number>) | null
  /** Bumped on every prepare and stop: an answer for an earlier stream is dropped. */
  protected generation = 0
  private readonly listeners: Array<[EventTarget, string, () => void]> = []
  /** Failed loads of this stream in a row: retried as Media3's loader does, buffering meanwhile. */
  protected readonly retry = new LoadRetry()
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  /** Checks the playhead while playing: see [watchPlayhead]. */
  private playheadTimer: ReturnType<typeof setInterval> | null = null
  private playheadAt = -1
  /** Paused by the load control ([enough]), not by the viewer: plays once enough is loaded. */
  private held = false
  /** Buffering after a stall (not after a start or a seek): the longer amount is wanted. */
  private rebuffering = false
  private holdTimer: ReturnType<typeof setInterval> | null = null

  constructor(options: Html5Options = {}, video?: HTMLVideoElement) {
    this.resolve = options.resolve ?? ((u) => u)
    this.probe = options.probe === undefined ? xhrStatus : options.probe
    this.video = (video ?? document.createElement('video')) as VideoWithExtras
    const v = this.video
    v.setAttribute('playsinline', '')
    v.preload = 'auto'
    v.style.position = 'absolute'
    v.style.background = '#000'
    this.tvText = options.tvText ? options.tvText(this.video) : null
    this.capabilities = this.makeCapabilities(options)
    this.listen()
  }

  /** What this engine can do; MseEngine states its own. */
  protected makeCapabilities(options: Html5Options): Capabilities {
    const v = this.video
    return {
      speeds: options.speeds ?? [1],
      // Only where the TV gives the element its sound tracks (webOS does; VIDAA is not confirmed).
      audioSwitch: v.audioTracks ? ALL : [],
      embeddedText: options.embeddedText ?? ['hls'],
      bitmapSubtitles: false,
      // A TV has one video decoder for apps; a second <video> stops or stutters the first.
      twoVideos: false,
      videoOff: false,
      volume: true,
      pictureModes: ['fit', 'wide', 'standard', 'fill', 'zoom'],
      frameRate: typeof v.requestVideoFrameCallback === 'function',
      rectangle: true,
    }
  }

  /* ---------- the picture ---------- */

  setDisplay(host: HTMLElement | null): void {
    if (this.host === host) return
    if (this.video.parentNode) this.video.parentNode.removeChild(this.video)
    this.host = host
    if (host) {
      host.appendChild(this.video)
      this.relayout()
    }
  }

  relayout(): void {
    const host = this.host
    if (!host) return
    const b = pictureBox(host.clientWidth, host.clientHeight, this.mode)
    const s = this.video.style
    s.left = b.left + 'px'
    s.top = b.top + 'px'
    s.width = b.width + 'px'
    s.height = b.height + 'px'
    s.objectFit = b.fit
  }

  setPictureSize(mode: PictureMode): void {
    this.mode = mode
    this.relayout()
  }

  /* ---------- playing ---------- */

  get mediaItem(): MediaItem | null {
    return this.item
  }

  setMediaItem(item: MediaItem): void {
    if (this.prepared) this.stop()
    this.item = item
    this.tvWanted = null
    this.pendingStart = item.live ? 0 : (item.startPositionMs ?? 0)
  }

  prepare(): void {
    const item = this.item
    if (!item) return
    this.keepPlace()
    if (this.prepared) this.unload()
    this.generation++
    this.prepared = true
    this.retry.reset()
    this.cancelRetry()
    this.unhold()
    this.rebuffering = false
    this.f.reset()
    this.f.position.value = this.pendingStart
    this.f.playbackState.value = 'buffering'
    this.startHandled = false
    this.firstFrameArmed = true
    this.meter.reset()
    this.load(item, this.generation)
  }

  /** The element is about to let go of the stream: where it is becomes where to go on. Live has no such place. */
  private keepPlace(): void {
    if (this.prepared) this.pendingStart = this.item?.live ? 0 : this.currentPosition
  }

  /** Points the element at [item]. MseEngine hands HLS and MPEG-TS to a library instead. */
  protected load(item: MediaItem, _generation: number): void {
    this.video.src = this.resolve(item.uri)
    this.video.load()
    this.openTvText(item)
    if (this.wantPlay) this.startPlaying()
  }

  /** The library took the start position itself: no seek after the metadata. */
  protected setStartHandled(): void {
    this.startHandled = true
  }

  /** Lets go of the stream (closes the connection). */
  protected unload(): void {
    const v = this.video
    this.closeTvText()
    v.pause()
    v.removeAttribute('src')
    try {
      v.load()
    } catch {
      // An element that never had a source may refuse; nothing is open then.
    }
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
    if (!this.prepared) return
    if (on) this.startPlaying()
    else this.video.pause()
  }

  private startPlaying(): void {
    // The load control lets it play once enough is loaded.
    if (this.held) return
    const v = this.video
    const p = v.play() as Promise<void> | undefined
    if (p && typeof p.catch === 'function') {
      p.catch((e: { name?: string }) => {
        // A desktop browser refuses to start sound without a click: start silent rather than not at all.
        // TVs allow it; the test browser is started with the rule off.
        if (e && e.name === 'NotAllowedError' && !v.muted && this.wantPlay) {
          v.muted = true
          void (v.play() as Promise<void> | undefined)?.catch?.(() => {})
        }
      })
    }
  }

  seekTo(positionMs: number): void {
    if (!this.prepared) {
      this.pendingStart = positionMs
      return
    }
    const v = this.video
    if (v.readyState < 1) {
      this.pendingStart = positionMs
      return
    }
    this.pendingStart = 0
    this.f.seeking.value = true
    this.firstFrameArmed = true
    this.meter.reset()
    this.rebuffering = false
    if (this.f.playbackState.value !== 'error') this.f.playbackState.value = 'buffering'
    v.currentTime = Math.max(0, positionMs) / 1000
    this.f.position.value = Math.max(0, positionMs)
  }

  stop(): void {
    this.generation++
    this.keepPlace()
    if (this.prepared) this.unload()
    this.prepared = false
    this.cancelRetry()
    this.stopPlayhead()
    this.unhold()
    this.stopFrames()
    this.setTextTrack(null)
    this.f.reset()
    this.f.position.value = this.pendingStart
  }

  release(): void {
    this.stop()
    for (const [t, type, fn] of this.listeners) t.removeEventListener(type, fn)
    this.listeners.length = 0
    this.setDisplay(null)
  }

  setPlaybackSpeed(speed: number): void {
    // Live plays at its own speed (Playback.item: LiveConfiguration 1..1).
    this.video.playbackRate = this.item?.live ? 1 : speed
  }

  get volume(): number {
    return this.video.muted ? 0 : this.video.volume
  }

  set volume(v: number) {
    this.video.muted = v <= 0
    this.video.volume = Math.max(0, Math.min(1, v))
  }

  /* ---------- reading ---------- */

  get currentPosition(): number {
    const v = this.video
    // Open, but a library still has to move it to its start ([startHandled]): not at 0.
    if (!this.prepared || v.readyState < 1 || (this.pendingStart > 0 && v.currentTime === 0)) return this.pendingStart
    return Math.round(v.currentTime * 1000)
  }

  get duration(): number {
    const d = this.video.duration
    return this.prepared && isFinite(d) && d > 0 && !this.item?.live ? Math.round(d * 1000) : TIME_UNSET
  }

  get bufferedPosition(): number {
    const v = this.video
    const t = v.currentTime
    const b = v.buffered
    for (let i = 0; i < b.length; i++) {
      if (b.start(i) <= t + 0.5 && b.end(i) >= t) return Math.round(b.end(i) * 1000)
    }
    return Math.round(t * 1000)
  }

  get isSeekable(): boolean {
    if (!this.prepared) return false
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
    const v = this.video
    const q = typeof v.getVideoPlaybackQuality === 'function' ? v.getVideoPlaybackQuality() : null
    const decoded = q ? q.totalVideoFrames : v.webkitDecodedFrameCount
    const dropped = q ? q.droppedVideoFrames : v.webkitDroppedFrameCount
    const pos = this.prepared ? Math.round(v.currentTime * 1000) : 0
    const buffered = this.prepared ? this.bufferedPosition : 0
    return {
      bufferedPositionMs: buffered,
      totalBufferedMs: Math.max(0, buffered - pos),
      decodedFrames: typeof decoded === 'number' ? decoded : null,
      droppedFrames: typeof dropped === 'number' ? dropped : null,
      loadedBytes: this.loadedBytes(),
      bitrate: this.f.videoFormat.value?.bitrate || null,
    }
  }

  /** Bytes taken in so far, where the engine counts them. */
  protected loadedBytes(): number | null {
    const v = this.video
    if (typeof v.webkitVideoDecodedByteCount !== 'number') return null
    return v.webkitVideoDecodedByteCount + (v.webkitAudioDecodedByteCount ?? 0)
  }

  /* ---------- tracks ---------- */

  /** Reads the tracks the element knows. MseEngine adds the ones its libraries know. */
  protected readTracks(): Tracks {
    const v = this.video
    const audio: Track[] = []
    const video: Track[] = []
    const text: Track[] = []
    const at = v.audioTracks
    if (at) {
      for (let i = 0; i < at.length; i++) {
        const t = at[i]!
        audio.push(track('audio', String(i), { language: language(t.language), label: ownLabel(t.label), selected: !!t.enabled, hearingImpaired: sdhLabel(t.label) || t.kind === 'descriptions' }))
      }
    } else if (this.hasAudio()) {
      // No track list here: the one sound track there is.
      audio.push(track('audio', '0', { selected: true }))
    }
    const vt = v.videoTracks
    if (vt && vt.length > 0) {
      for (let i = 0; i < vt.length; i++) {
        const t = vt[i]!
        const sel = !!t.selected
        video.push(track('video', String(i), { language: language(t.language), label: ownLabel(t.label), selected: sel, width: sel ? v.videoWidth || null : null, height: sel ? v.videoHeight || null : null, frameRate: sel ? this.f.videoFormat.value?.frameRate || null : null }))
      }
    } else if (v.videoWidth > 0) {
      video.push(track('video', '0', { selected: true, width: v.videoWidth, height: v.videoHeight, frameRate: this.f.videoFormat.value?.frameRate || null }))
    }
    const tt = v.textTracks
    for (let i = 0; i < tt.length; i++) {
      const t = tt[i]!
      if (t.kind !== 'subtitles' && t.kind !== 'captions') continue
      text.push(
        track('text', String(i), {
          language: language(t.language),
          label: t.label || null,
          selected: t === this.textTrack,
          forced: forcedLabel(t.label),
          hearingImpaired: t.kind === 'captions' || sdhLabel(t.label),
        }),
      )
    }
    // The TV that does hand them to the page after all: those, which our own subtitle layer draws.
    if (text.length > 0 || this.tvText === null) return { audio, video, text }
    this.tvTracks?.forEach((t, i) => {
      text.push(track('text', TV_ID + i, { language: language(t.language), selected: i === this.tvWanted, supported: !t.bitmap }))
    })
    return this.tvPending ? { audio, video, text, textPending: true } : { audio, video, text }
  }

  /* ---------- subtitles the TV draws ---------- */

  private openTvText(item: MediaItem): void {
    // In HLS the TV lists none that it can switch to; live channels are left as they are.
    if (this.tvText === null || item.live || containerOf(item) === 'hls') return
    const gen = this.generation
    this.tvPending = true
    this.tvText.open((tracks) => {
      if (gen !== this.generation || !this.prepared) return
      this.tvTracks = tracks
      this.tvPending = false
      // Before the file is open there is no other track to tell: 'loadedmetadata' reads them all.
      if (this.video.readyState >= 1) this.refreshTracks()
      this.showTvText()
    })
  }

  private closeTvText(): void {
    if (this.tvTimer !== null) clearTimeout(this.tvTimer)
    this.tvTimer = null
    this.tvTracks = null
    this.tvPending = false
    this.tvAsked = null
    this.tvStarted = false
    this.tvText?.close()
  }

  /** The file is open: from here the TV gets [TV_TEXT_MS] to list its subtitles. */
  private awaitTvText(): void {
    if (!this.tvPending || this.tvTimer !== null) return
    this.tvTimer = setTimeout(() => {
      this.tvTimer = null
      this.tvPending = false
      this.refreshTracks()
    }, TV_TEXT_MS)
  }

  /** Asks the TV for [tvWanted] once it can: playing, and not on its way to the start position. */
  private showTvText(): void {
    if (this.tvText === null || this.tvTracks === null || !this.tvStarted || this.video.seeking) return
    const want = this.tvWanted
    if (want === this.tvAsked) return
    this.tvAsked = want
    const tracks = this.tvTracks
    this.tvText.select(want, () => {
      if (want === null || tracks !== this.tvTracks || this.tvWanted !== want) return
      // Never listed as on while nothing shows; choosing it again asks again.
      this.tvWanted = null
      this.tvAsked = null
      this.refreshTracks()
    })
  }

  private hasAudio(): boolean {
    const v = this.video
    if (typeof v.mozHasAudio === 'boolean') return v.mozHasAudio
    return (v.webkitAudioDecodedByteCount ?? 0) > 0
  }

  /** Reads the tracks again and tells the screens when anything changed (onTracksChanged). */
  protected refreshTracks(): void {
    if (!this.prepared) return
    const next = this.readTracks()
    if (!sameTracks(this.f.tracks.value, next)) this.f.tracks.value = next.audio.length + next.video.length + next.text.length === 0 && !next.textPending ? NO_TRACKS : next
  }

  selectTrack(type: TrackType, id: string | null): void {
    const v = this.video
    if (type === 'audio' && v.audioTracks && id !== null) {
      const at = v.audioTracks
      const n = Number(id)
      // Enable the new one first: a moment with no track enabled stops the sound on some engines.
      if (at[n]) at[n]!.enabled = true
      for (let i = 0; i < at.length; i++) if (i !== n) at[i]!.enabled = false
    } else if (type === 'video' && v.videoTracks && id !== null) {
      const t = v.videoTracks[Number(id)]
      if (t) t.selected = true
    } else if (type === 'text') {
      const own = id !== null && id.indexOf(TV_ID) === 0
      this.tvWanted = own ? Number(id!.slice(TV_ID.length)) : null
      this.setTextTrack(id === null || own ? null : v.textTracks[Number(id)] ?? null)
      this.showTvText()
    }
    this.refreshTracks()
  }

  /** Subtitles of the stream: the TV does not draw them ('hidden'); our subtitle layer does. */
  private setTextTrack(t: TextTrack | null): void {
    const tt = this.video.textTracks
    for (let i = 0; i < tt.length; i++) {
      const x = tt[i]!
      if (x !== t && x.mode !== 'disabled') x.mode = 'disabled'
    }
    if (this.textTrack) this.textTrack.oncuechange = null
    this.textTrack = t
    this.f.cues.value = []
    if (t) {
      t.mode = 'hidden'
      t.oncuechange = () => this.readCues()
    }
  }

  private readCues(): void {
    const t = this.textTrack
    const active = t?.activeCues
    const out: Cue[] = []
    if (active) {
      for (let i = 0; i < active.length; i++) {
        const c = active[i] as TextTrackCue & { text?: string; line?: number | 'auto'; snapToLines?: boolean; lineAlign?: string }
        if (!c.text) continue
        out.push({ text: cleanCueText(c.text), top: cueTop(c.line, c.snapToLines, c.lineAlign) })
      }
    }
    this.f.cues.value = out
  }

  setVideoEnabled(on: boolean): void {
    // Hides the picture only: a <video> keeps its decoder (capabilities.videoOff is false).
    this.video.style.visibility = on ? '' : 'hidden'
  }

  /* ---------- the element's events ---------- */

  private on(target: EventTarget, type: string, fn: () => void): void {
    target.addEventListener(type, fn)
    this.listeners.push([target, type, fn])
  }

  private listen(): void {
    const v = this.video
    const f = this.f
    const active = () => this.prepared
    this.on(v, 'loadedmetadata', () => {
      if (!active()) return
      if (this.pendingStart > 0 && !this.startHandled && !this.item?.live) {
        const at = this.pendingStart
        this.pendingStart = 0
        v.currentTime = at / 1000
      }
      this.readFormat()
      this.readTimes()
      this.awaitTvText()
      this.refreshTracks()
    })
    this.on(v, 'durationchange', () => active() && this.readTimes())
    this.on(v, 'resize', () => active() && this.readFormat())
    this.on(v, 'loadeddata', () => active() && this.refreshTracks())
    this.on(v, 'waiting', () => {
      if (!active() || f.playbackState.value === 'error') return
      if (f.playbackState.value === 'ready' && !f.seeking.value) this.rebuffering = true
      f.playbackState.value = 'buffering'
    })
    this.on(v, 'seeking', () => {
      if (!active()) return
      f.seeking.value = true
      if (f.playbackState.value !== 'error') f.playbackState.value = 'buffering'
    })
    const ready = () => {
      if (!active() || f.playbackState.value === 'error') return
      if (v.readyState >= 3 || (v.readyState >= 2 && (!v.paused || this.held))) {
        if (!this.enough()) {
          this.hold()
          return
        }
        this.unhold()
        this.rebuffering = false
        if (this.wantPlay && v.paused) this.startPlaying()
        f.playbackState.value = 'ready'
        f.seeking.value = false
        // The stream got somewhere: a later failure starts counting again (Media3 resets its count then).
        this.retry.reset()
      }
    }
    this.on(v, 'canplay', ready)
    this.on(v, 'canplaythrough', ready)
    this.on(v, 'seeked', () => {
      if (!active()) return
      this.readTimes()
      ready()
      this.showTvText()
    })
    this.on(v, 'playing', () => {
      if (!active()) return
      f.isPlaying.value = true
      ready()
      this.refreshTracks()
      this.tvStarted = true
      this.showTvText()
      this.startFrames()
      this.watchPlayhead()
    })
    this.on(v, 'pause', () => {
      f.isPlaying.value = false
      this.stopFrames()
      this.stopPlayhead()
    })
    this.on(v, 'timeupdate', () => {
      if (!active()) return
      this.readTimes()
      // Without frame callbacks: the first time update after a start or seek is the first picture.
      if (this.firstFrameArmed && typeof v.requestVideoFrameCallback !== 'function' && v.readyState >= 2 && !v.paused) this.firstFrame()
      if (!v.paused && v.readyState >= 3 && f.playbackState.value === 'buffering') ready()
    })
    this.on(v, 'progress', () => {
      if (!active()) return
      f.buffered.value = this.bufferedPosition
      if (this.held) ready()
    })
    this.readyCheck = ready
    this.on(v, 'ended', () => {
      if (!active()) return
      f.isPlaying.value = false
      f.playbackState.value = 'ended'
    })
    this.on(v, 'error', () => {
      if (!active() || !v.error) return
      this.failWith(mediaError(v.error))
    })
    const tracks = () => this.refreshTracks()
    for (const list of [v.audioTracks, v.videoTracks, v.textTracks as unknown as TrackListLike<unknown>]) {
      if (list && typeof list.addEventListener === 'function') {
        for (const type of ['addtrack', 'removetrack', 'change']) this.on(list as unknown as EventTarget, type, tracks)
      }
    }
  }

  /**
   * Reports [e]. A failure that may be the provider refusing is checked first ([Html5Options.probe]), so
   * the screen can tell "your line is full" from "no connection".
   */
  protected failWith(e: PlayerError, retry = true): void {
    const gen = this.generation
    const url = this.item ? this.resolve(this.item.uri) : null
    if (this.probe && url && (e.kind === 'network' || e.kind === 'source' || e.kind === 'format')) {
      this.probe(url)
        .then((status) => {
          if (gen !== this.generation) return
          this.report(status >= 400 ? { kind: 'http', status, message: `HTTP ${status}`, code: e.code } : e, retry)
        })
        .catch(() => gen === this.generation && this.report(e, retry))
    } else this.report(e, retry)
  }

  /**
   * A load failed with [e]: tried again the way Media3's loader does ([LoadRetry]: up to 12 times, buffering
   * all the while, which is what ExoPlayer reports then), or reported as the error once that is used up.
   * [retry] false: the library already retried it under the same policy (hls.js's pieces).
   */
  /** The element's readiness check, for the load control's timer. */
  private readyCheck: () => void = () => {}

  /** Enough loaded ahead to play (see [START_AHEAD_MS]). An element that tells nothing about it decides itself. */
  private enough(): boolean {
    const v = this.video
    if (!v.buffered || v.buffered.length === 0) return true
    const pos = Math.round(v.currentTime * 1000)
    const buf = this.bufferedPosition
    const d = this.duration
    // A film loaded to its end plays whatever is left.
    if (d !== TIME_UNSET && buf >= d - 250) return true
    return buf - pos >= (this.rebuffering ? RESTART_AHEAD_MS : START_AHEAD_MS)
  }

  /** Keeps the picture still until [enough] is loaded; checks again as it loads. */
  private hold(): void {
    const v = this.video
    if (!v.paused) {
      this.held = true
      v.pause()
    } else if (this.wantPlay) this.held = true
    // Checked again as it loads, also for a paused player: ExoPlayer is READY only once enough is loaded,
    // whether it plays or not.
    if (this.holdTimer === null) this.holdTimer = setInterval(() => (this.held || this.f.playbackState.value === 'buffering') && this.readyCheck(), 200)
  }

  private unhold(): void {
    this.held = false
    if (this.holdTimer !== null) clearInterval(this.holdTimer)
    this.holdTimer = null
  }

  private report(e: PlayerError, retry: boolean): void {
    const item = this.item
    const wait = retry && item && this.prepared ? this.retry.next(e, item.live) : null
    if (wait === null || !item) {
      this.f.fail(e)
      return
    }
    // A new generation: whatever the failed connection still sends is dropped.
    const gen = ++this.generation
    this.stopPlayhead()
    this.unhold()
    this.keepPlace()
    this.unload()
    this.startHandled = false
    this.f.isPlaying.value = false
    this.f.playbackState.value = 'buffering'
    this.cancelRetry()
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      if (gen !== this.generation || !this.prepared) return
      this.load(item, gen)
    }, wait)
    this.f.loadFailed.emit(e)
  }

  private cancelRetry(): void {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer)
    this.retryTimer = null
  }

  /**
   * While it plays: a playhead that stands still with too little picture loaded is buffering, as ExoPlayer
   * reports STATE_BUFFERING when its renderer runs out. The element's own 'waiting' says so in a desktop
   * browser, but not every TV sends it when a live stream simply stops delivering (the demo's 2008).
   */
  private watchPlayhead(): void {
    if (this.playheadTimer !== null) return
    const v = this.video
    this.playheadAt = -1
    this.playheadTimer = setInterval(() => {
      if (!this.prepared || v.paused) return
      const t = v.currentTime
      const still = t === this.playheadAt
      this.playheadAt = t
      if (still && v.readyState < 3 && this.f.playbackState.value === 'ready' && !this.f.seeking.value) {
        this.rebuffering = true
        this.f.playbackState.value = 'buffering'
      }
    }, 500)
  }

  private stopPlayhead(): void {
    if (this.playheadTimer !== null) clearInterval(this.playheadTimer)
    this.playheadTimer = null
  }

  protected readTimes(): void {
    const f = this.f
    f.position.value = this.currentPosition
    f.duration.value = this.duration
    f.buffered.value = this.bufferedPosition
    const s = this.video.seekable
    if (this.item?.live && s && s.length > 0) {
      const w = f.liveWindow.value
      const startMs = Math.round(s.start(0) * 1000)
      const endMs = Math.round(s.end(s.length - 1) * 1000)
      if (!w || w.startMs !== startMs || w.endMs !== endMs) f.liveWindow.value = { startMs, endMs }
    }
  }

  /** TranscodingEngine: what was read from the file before it opened; told along with the picture's size. */
  protected fromFile: Partial<VideoFormat> = {}

  protected readFormat(): void {
    const v = this.video
    if (v.videoWidth <= 0) return
    const old = this.f.videoFormat.value
    if (old && old.width === v.videoWidth && old.height === v.videoHeight) return
    this.f.videoFormat.value = { width: v.videoWidth, height: v.videoHeight, frameRate: old?.frameRate ?? 0, codec: old?.codec ?? null, bitrate: old?.bitrate ?? 0, ...this.fromFile }
  }

  /** MseEngine: what hls.js or mpegts.js read from the stream itself. */
  protected mergeFormat(part: Partial<VideoFormat>): void {
    const old: VideoFormat = this.f.videoFormat.value ?? { width: 0, height: 0, frameRate: 0, codec: null, bitrate: 0 }
    const next = { ...old }
    for (const k of Object.keys(part) as Array<keyof typeof part>) {
      const val = part[k]
      if (val !== undefined && val !== null && val !== 0) (next as Record<string, unknown>)[k] = val
    }
    if (next.width !== old.width || next.height !== old.height || next.frameRate !== old.frameRate || next.codec !== old.codec || next.bitrate !== old.bitrate) this.f.videoFormat.value = next
  }

  private firstFrame(): void {
    this.firstFrameArmed = false
    this.f.renderedFirstFrame.emit(undefined)
  }

  /** Frame callbacks (Chromium 83+): the first picture, and the frame rate measured from picture times. */
  private startFrames(): void {
    const v = this.video
    if (typeof v.requestVideoFrameCallback !== 'function' || this.frameHandle) return
    const gen = this.generation
    const tick = (_now: number, meta: { mediaTime: number }) => {
      this.frameHandle = 0
      if (gen !== this.generation || !this.prepared) return
      if (this.firstFrameArmed) this.firstFrame()
      const fps = this.meter.add(meta.mediaTime)
      // Only where Media3 knows it from the file: its MPEG-TS readers never set a frame rate, and in HLS it
      // is the playlist's FRAME-RATE (MseEngine). Kotlin shows what Media3 knows, nothing measured.
      if (fps > 0 && this.item !== null && RATE_IN_FILE.indexOf(containerOf(this.item)) >= 0) this.mergeFormat({ frameRate: fps })
      if (!v.paused) this.frameHandle = v.requestVideoFrameCallback!(tick)
    }
    this.frameHandle = v.requestVideoFrameCallback(tick)
  }

  private stopFrames(): void {
    if (this.frameHandle && typeof this.video.cancelVideoFrameCallback === 'function') this.video.cancelVideoFrameCallback(this.frameHandle)
    this.frameHandle = 0
  }

  /** For tests and the lab: the element itself. */
  get element(): HTMLVideoElement {
    return this.video
  }
}

/** MediaError → the kinds the Kotlin code tells apart. */
export function mediaError(e: MediaError): PlayerError {
  const message = e.message || ''
  switch (e.code) {
    case 1:
      return { kind: 'unknown', message: message || 'aborted', code: 'MEDIA_ERR_ABORTED' }
    case 2:
      return { kind: 'network', message: message || 'network error', code: 'MEDIA_ERR_NETWORK' }
    case 3:
      return { kind: 'decoder', message: message || 'decode error', code: 'MEDIA_ERR_DECODE' }
    case 4:
      // Chromium says "Format error" or DEMUXER_ERROR_*; an address that does not answer also lands here.
      return { kind: /DEMUXER_ERROR_COULD_NOT_OPEN|404|not found/i.test(message) ? 'source' : 'format', message: message || 'not supported', code: 'MEDIA_ERR_SRC_NOT_SUPPORTED' }
    default:
      return { kind: 'unknown', message, code: String(e.code) }
  }
}

/**
 * A cue line counted from the top (VTT `line`): in the top half of the picture. As `nearTop` in Subtitles.tsx
 * (Kotlin): a line in percent counts only when its end is not what sits at that height ([lineAlign] "end":
 * the line ends there, so it hangs above it, which is the bottom half's way of asking), a line number from
 * 0 up counts from the top, a negative one from the bottom.
 */
export function cueTop(line: number | 'auto' | undefined, snapToLines: boolean | undefined, lineAlign?: string): boolean {
  if (typeof line !== 'number') return false
  if (snapToLines === false) return lineAlign !== 'end' && line < 50
  return line >= 0
}

function sameTracks(a: Tracks, b: Tracks): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** The status the address answers with now (one byte asked), 0 when nothing answers. */
export function xhrStatus(url: string): Promise<number> {
  return new Promise((resolve) => {
    try {
      const x = new XMLHttpRequest()
      x.open('GET', url)
      x.setRequestHeader('Range', 'bytes=0-0')
      x.timeout = 5000
      let done = false
      x.onreadystatechange = () => {
        if (done || x.readyState < 2) return
        // The status is all we want: stop the download. abort() calls this handler again, with status 0.
        done = true
        resolve(x.status)
        x.abort()
      }
      x.onerror = () => resolve(0)
      x.ontimeout = () => resolve(0)
      x.send()
    } catch {
      resolve(0)
    }
  })
}
