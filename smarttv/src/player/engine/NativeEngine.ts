/**
 * The phone app's engine on an iPhone: VLC (VLCKit), which plays what Apple's own player does not (MKV, live
 * MPEG-TS, Dolby and DTS sound). It runs in the app, not in the page (platforms/phone/player): it draws under
 * the page, which is see-through in that place, and tells how it stands a few times a second. This class turns
 * that into what the screens ask of a player.
 *
 * The film's own subtitles VLC draws itself, in the picture (so also those that are pictures): [cues] is empty.
 */
import {
  EngineFlows,
  LoadRetry,
  TIME_UNSET,
  forcedLabel,
  language,
  pictureBox,
  sdhLabel,
  snapRate,
  track,
  type Capabilities,
  type Engine,
  type EngineStats,
  type MediaItem,
  type PictureMode,
  type PlayerError,
  type SmallWindow,
  type Track,
  type TrackType,
  type Tracks,
} from './Engine'
import { MutableStateFlow, SharedFlow } from '../../kit/flow'

/** A track as VLC tells it (Player.swift). */
export interface NativeTrack {
  type: TrackType
  id: number
  on: boolean
  name?: string
  title?: string
  language?: string
  codec?: string
  channels?: number
  width?: number
  height?: number
  bitrate?: number
  frameRate?: number
}

/** How a player stands. [gen]: of which [Engine.prepare]; one of an earlier is too late. */
export interface NativeTick {
  id: number
  gen: number
  time: number
  length: number
  playing: boolean
  paused: boolean
  seekable: boolean
  shown: number
  decoded: number
  lost: number
  read: number
  bitrate: number
  pip?: SmallWindow
  tracks?: NativeTrack[]
}

/** The app is off screen and no small window shows the film: the shell stopped it at [time]. */
export interface NativeLeft {
  id: number
  gen: number
  time: number
}

export interface NativeFailure {
  id: number
  gen: number
  /** What the server answered when asked again; 0: nothing. */
  status: number
  dropped?: boolean
  badAddress?: boolean
}

/** The app's side (platform/phone.ts gives the real one, the tests a fake). */
export interface NativePlayers {
  call(id: number, what: string, more?: Record<string, unknown>): void
  /** Tells [to] about player [id] until the returned function is called. */
  listen(
    id: number,
    to: {
      tick(t: NativeTick): void
      ended(gen: number): void
      failed(f: NativeFailure): void
      /** Play or pause in the small window. */
      wanted(gen: number, on: boolean): void
      /** False: about something it no longer plays. */
      left(e: NativeLeft): boolean
    },
  ): () => void
}

export interface NativeOptions {
  players: NativePlayers
  userAgent: string
  /** Its picture may go to the small window over other apps. */
  smallWindow?: boolean
  /** For tests. */
  now?: () => number
}

/** Without a new picture for this long while it should play: it is loading. */
const STALL_MS = 1200
const SEEK_GUARD_MS = 10_000

/** Told (with a duration in ms) when the film's box has its new place and the page moves it there from the old one. */
export const FILM_MOVES = 'film-moves'

let ids = 0

/** How many players a page element is over: it is see-through while there is one. */
const seeThrough = new Map<Element, number>()

/** [host] and all it is in. */
function upFrom(host: Element): Element[] {
  const list: Element[] = []
  for (let el: Element | null = host; el !== null; el = el.parentElement) list.push(el)
  return list
}

function lookThrough(els: readonly Element[], by: 1 | -1): void {
  for (const el of els) {
    const n = (seeThrough.get(el) ?? 0) + by
    if (n > 0) {
      seeThrough.set(el, n)
      el.setAttribute('data-see-through', '')
    } else {
      seeThrough.delete(el)
      el.removeAttribute('data-see-through')
    }
  }
}

export function readNativeTracks(list: readonly NativeTrack[]): Tracks {
  const out: Tracks = { audio: [], video: [], text: [] }
  for (const t of list) {
    const label = t.title ?? t.name ?? null
    out[t.type].push(
      track(t.type, String(t.id), {
        language: language(t.language),
        label,
        codec: t.codec ?? null,
        channels: t.channels || null,
        width: t.width || null,
        height: t.height || null,
        bitrate: t.bitrate || null,
        frameRate: t.frameRate ? snapRate(t.frameRate) : null,
        selected: t.on,
        forced: forcedLabel(label),
        hearingImpaired: sdhLabel(label),
      }),
    )
  }
  return out
}

export class NativeEngine implements Engine {
  readonly name = 'vlc'
  readonly capabilities: Capabilities = {
    speeds: [1, 1.25, 1.5, 1.75, 2],
    audioSwitch: ['mp4', 'mkv', 'ts', 'hls', 'other'],
    embeddedText: ['mp4', 'mkv', 'ts', 'hls', 'other'],
    bitmapSubtitles: true,
    twoVideos: true,
    videoOff: true,
    volume: true,
    pictureModes: ['fit', 'wide', 'standard', 'fill', 'zoom'],
    frameRate: true,
    rectangle: true,
  }

  private readonly id = ++ids
  private readonly f = new EngineFlows()
  private readonly unlisten: () => void
  private host: HTMLElement | null = null
  /** What is see-through for this player. Kept: a host that has left the page is no longer in any of it. */
  private through: readonly Element[] = []
  private follow = 0
  private placed = ''
  /** Until then the film is on its way, and the page's own movement is not followed. */
  private movesUntil = 0
  private readonly moves = (e: Event) => this.relayout((e as CustomEvent<number>).detail)
  private mode: PictureMode = 'fit'
  private item: MediaItem | null = null
  private opened = false
  private released = false
  private gen = 0
  private wantPlay = false
  private speed = 1
  private vol = 1
  private videoOn = true
  /** The subtitles chosen; null: off. VLC would turn some on by itself. */
  private textOn: string | null = null
  /** What VLC told of the tracks and is not read yet. */
  private pendingTracks: readonly NativeTrack[] | null = null
  private audioOn: string | null = null
  private last: NativeTick | null = null
  private lastTime = 0
  /** When the clock last moved, for the time between two ticks. */
  private movedAt = 0
  private moving = false
  private frameArmed = false
  private seekTarget: number | null = null
  private seekAt = 0
  private openedAt = 0
  private readonly retry = new LoadRetry()
  private retryTimer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly o: NativeOptions) {
    this.unlisten = o.players.listen(this.id, {
      tick: (t) => this.tick(t),
      ended: (gen) => this.ended(gen),
      failed: (e) => this.failed(e),
      wanted: (gen, on) => this.wanted(gen, on),
      left: (e) => this.left(e),
    })
  }

  private now(): number {
    return this.o.now ? this.o.now() : performance.now()
  }

  private call(what: string, more?: Record<string, unknown>): void {
    if (!this.released) this.o.players.call(this.id, what, more)
  }

  /* ---------- the picture ---------- */

  setDisplay(host: HTMLElement | null): void {
    if (this.host === host) return
    lookThrough(this.through, -1)
    this.through = host ? upFrom(host) : []
    cancelAnimationFrame(this.follow)
    window.removeEventListener(FILM_MOVES, this.moves)
    this.host = host
    if (!host) {
      this.placed = ''
      this.call('place', { w: 0, h: 0 })
      return
    }
    lookThrough(this.through, 1)
    window.addEventListener(FILM_MOVES, this.moves)
    // The box moves with a finger, an animation or a turned phone, without anybody saying so.
    const step = () => {
      this.relayout()
      this.follow = requestAnimationFrame(step)
    }
    step()
  }

  /** [ms]: how long the film takes to get there; 0: at once. */
  relayout(ms = 0): void {
    const host = this.host
    if (!host || (ms === 0 && performance.now() < this.movesUntil)) return
    const r = host.getBoundingClientRect()
    // Full screen on a phone held upright is a quarter turn (phone.css).
    const turn = host.closest('.phone-player-turned') !== null ? 90 : 0
    const w = turn ? r.height : r.width
    const h = turn ? r.width : r.height
    const inner = pictureBox(w, h, this.mode)
    const at = {
      x: r.left + r.width / 2, y: r.top + r.height / 2, w, h, turn,
      ix: inner.left, iy: inner.top, iw: inner.width, ih: inner.height, fit: inner.fit,
    }
    const key = JSON.stringify(at)
    if (key === this.placed) return
    this.placed = key
    if (ms > 0) this.movesUntil = performance.now() + ms
    this.call('place', ms > 0 ? { ...at, ms } : at)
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
    if (this.opened) this.stop()
    this.item = item
    this.audioOn = null
    this.textOn = null
    this.pendingTracks = null
    this.lastTime = item.live ? 0 : (item.startPositionMs ?? 0)
  }

  prepare(): void {
    if (!this.item) return
    this.retry.reset()
    this.cancelRetry()
    this.open(true)
  }

  private open(fresh: boolean): void {
    const item = this.item
    if (!item || this.released) return
    this.gen++
    if (fresh) this.f.reset()
    if (item.live) this.lastTime = 0
    this.f.position.value = this.lastTime
    this.f.playbackState.value = 'buffering'
    this.last = null
    this.moving = false
    this.frameArmed = true
    this.seekTarget = null
    this.opened = true
    this.openedAt = this.now()
    this.call('open', { url: item.uri, gen: this.gen, value: this.lastTime, live: item.live, smallWindow: this.o.smallWindow === true, userAgent: this.o.userAgent })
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
    if (!on) {
      this.lastTime = this.currentPosition
      this.moving = false
      this.f.isPlaying.value = false
    }
    // Not before it runs: VLC opens nothing while paused (tick pauses it then).
    if (this.last !== null) this.call(on ? 'play' : 'pause')
  }

  seekTo(positionMs: number): void {
    let ms = Math.max(0, Math.floor(positionMs))
    const length = this.last?.length ?? 0
    // Into the very last second is the end of it.
    if (length > 2000) ms = Math.min(ms, length - 1000)
    this.lastTime = ms
    if (!this.opened) return
    this.moving = false
    this.f.position.value = ms
    this.f.seeking.value = true
    this.f.playbackState.value = 'buffering'
    this.frameArmed = true
    this.seekTarget = ms
    this.seekAt = this.now()
    if (this.last !== null) this.call('seek', { value: ms })
  }

  stop(): void {
    this.cancelRetry()
    if (this.opened) this.lastTime = this.currentPosition
    this.opened = false
    this.moving = false
    this.seekTarget = null
    this.last = null
    this.gen++
    this.call('stop')
    this.smallWindow.value = 'no'
    this.f.reset()
  }

  release(): void {
    if (this.released) return
    this.stop()
    this.setDisplay(null)
    this.call('release')
    this.released = true
    this.unlisten()
  }

  setPlaybackSpeed(speed: number): void {
    this.speed = speed
    if (this.last !== null) this.call('rate', { value: speed })
  }

  get volume(): number {
    return this.vol
  }

  set volume(v: number) {
    this.vol = v
    if (this.last !== null) this.call('volume', { value: v })
  }

  /* ---------- reading ---------- */

  get currentPosition(): number {
    if (!this.opened || this.seekTarget !== null || !this.moving) return this.lastTime
    // Between two ticks the film goes on: subtitles come from this.
    return this.lastTime + Math.min(400, this.now() - this.movedAt) * this.speed
  }

  get duration(): number {
    const length = this.last?.length ?? 0
    return !this.opened || this.item?.live || length <= 0 ? TIME_UNSET : length
  }

  /** VLC does not say how much it has loaded ahead. */
  get bufferedPosition(): number {
    return this.currentPosition
  }

  get isSeekable(): boolean {
    return this.opened && !this.item?.live && this.last?.seekable === true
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
  readonly smallWindow = new MutableStateFlow<SmallWindow>('no')
  readonly askedOutside = new SharedFlow<boolean>()

  showSmallWindow(on: boolean): void {
    this.call('pip', { value: on ? 1 : 0 })
  }

  stats(): EngineStats {
    const t = this.last
    return {
      bufferedPositionMs: this.currentPosition,
      totalBufferedMs: 0,
      decodedFrames: t?.decoded ?? null,
      droppedFrames: t?.lost ?? null,
      loadedBytes: t?.read ?? null,
      bitrate: t && t.bitrate > 0 ? Math.round(t.bitrate) : null,
    }
  }

  selectTrack(type: TrackType, id: string | null): void {
    if (type === 'audio' && id !== null) {
      this.audioOn = id
      this.call('audio', { value: Number(id) })
    } else if (type === 'text') {
      this.textOn = id
      this.call('text', { value: id === null ? -1 : Number(id) })
    } else return
    const mark = (list: Track[]) => list.map((x) => (x.selected === (x.id === id) ? x : { ...x, selected: x.id === id }))
    const t = this.f.tracks.value
    this.f.tracks.value = type === 'audio' ? { ...t, audio: mark(t.audio) } : { ...t, text: mark(t.text) }
  }

  setVideoEnabled(on: boolean): void {
    this.videoOn = on
    this.call('video', { value: on ? 1 : 0 })
  }

  /* ---------- what the app tells ---------- */

  private tick(t: NativeTick): void {
    if (t.gen !== this.gen || !this.opened) return
    this.smallWindow.value = t.pip ?? 'no'
    const before = this.last
    const now = this.now()
    const running = t.time > 0 || t.shown > 0
    // They come once, when they change: also before the first picture.
    if (t.tracks) this.pendingTracks = t.tracks
    if (!running) {
      // VLC keeps trying without a word: after this long it counts as no answer.
      if (now - this.openedAt > (this.item?.live ? 20_000 : 30_000)) this.fail({ kind: 'timeout', message: 'VLC did not start' })
      return
    }
    this.last = t
    if (before === null) this.started()
    if (this.pendingTracks !== null) this.readTracks(this.pendingTracks)
    this.pendingTracks = null
    if (t.length > 0) this.f.duration.value = this.duration
    const moved = before === null || t.time !== before.time || t.shown !== before.shown
    if (this.seekTarget !== null) {
      // There once the clock runs near the target (VLC lands on a keyframe), or, paused, once it has had the time.
      const near = moved && t.time !== before?.time && Math.abs(t.time - this.seekTarget) < 15_000
      const waited = now - this.seekAt
      if (!near && waited < (this.wantPlay ? SEEK_GUARD_MS : 600)) return
      if (this.wantPlay || near) this.lastTime = t.time
      this.seekTarget = null
      this.f.seeking.value = false
    } else if (moved && this.wantPlay) {
      if (t.time > 0) this.lastTime = t.time
    }
    if (moved) this.movedAt = now
    if (!this.wantPlay) {
      if (t.playing && !t.paused) this.call('pause')
      this.moving = false
      this.f.isPlaying.value = false
      this.f.playbackState.value = 'ready'
    } else if (moved) {
      this.retry.reset()
      this.moving = true
      this.f.playbackState.value = 'ready'
      this.f.isPlaying.value = true
    } else if (now - this.movedAt > STALL_MS) {
      this.moving = false
      this.f.isPlaying.value = false
      this.f.playbackState.value = 'buffering'
      if (t.paused) this.call('play')
    }
    this.f.position.value = this.lastTime
    this.f.buffered.value = this.lastTime
    if (this.frameArmed) {
      this.frameArmed = false
      this.f.renderedFirstFrame.emit(undefined)
    }
  }

  /** It runs: now VLC takes what was chosen before. */
  private started(): void {
    if (this.speed !== 1) this.call('rate', { value: this.speed })
    if (this.vol !== 1) this.call('volume', { value: this.vol })
    if (!this.videoOn) this.call('video', { value: 0 })
    if (this.audioOn !== null) this.call('audio', { value: Number(this.audioOn) })
    if (this.seekTarget !== null) this.call('seek', { value: this.seekTarget })
  }

  private readTracks(list: readonly NativeTrack[]): void {
    const t = readNativeTracks(list)
    const on = t.text.find((x) => x.selected)?.id ?? null
    // Subtitles only when somebody chose them, and those.
    if (on !== this.textOn && (this.textOn === null || t.text.some((x) => x.id === this.textOn))) {
      this.call('text', { value: this.textOn === null ? -1 : Number(this.textOn) })
      t.text = t.text.map((x) => ({ ...x, selected: x.id === this.textOn }))
    }
    this.f.tracks.value = t
    const v = t.video.find((x) => x.selected) ?? t.video[0]
    if (v?.width && v.height) this.f.videoFormat.value = { width: v.width, height: v.height, frameRate: v.frameRate ?? 0, codec: v.codec, bitrate: v.bitrate ?? 0 }
  }

  private ended(gen: number): void {
    if (gen !== this.gen || !this.opened) return
    this.moving = false
    this.f.seeking.value = false
    this.f.isPlaying.value = false
    this.f.playbackState.value = 'ended'
  }

  /** The shell did it already: only what this side thinks has to follow. */
  private wanted(gen: number, on: boolean): void {
    if (gen !== this.gen || !this.opened) return
    if (!on) {
      this.lastTime = this.currentPosition
      this.moving = false
      this.f.isPlaying.value = false
    }
    this.wantPlay = on
    this.f.playWhenReady.value = on
    this.askedOutside.emit(on)
  }

  private left(e: NativeLeft): boolean {
    if (e.gen !== this.gen || !this.opened) return false
    if (this.seekTarget === null && !this.item?.live && e.time > 0) this.lastTime = e.time
    this.moving = false
    this.smallWindow.value = 'no'
    this.f.isPlaying.value = false
    return true
  }

  private failed(e: NativeFailure): void {
    if (e.gen !== this.gen || !this.opened) return
    if (e.badAddress) return this.fail({ kind: 'source', message: 'not an address' })
    if (e.status >= 400) return this.fail({ kind: 'http', status: e.status, message: `HTTP ${e.status}` })
    // It answers, but VLC never got a picture out of a whole file: not something it plays.
    if (e.status > 0 && !this.item?.live && !e.dropped && this.last === null) return this.fail({ kind: 'format', message: 'VLC cannot play this' })
    this.fail({ kind: 'network', message: e.status > 0 ? 'the connection dropped' : 'no connection' })
  }

  private fail(e: PlayerError): void {
    this.lastTime = this.item?.live ? 0 : this.currentPosition
    this.moving = false
    this.gen++
    this.call('stop')
    const wait = this.retry.next(e, this.item?.live)
    this.f.isPlaying.value = false
    if (wait === null) {
      this.opened = false
      this.f.seeking.value = false
      this.f.fail(e)
      return
    }
    // As Media3's loader does: buffering all that time.
    this.f.playbackState.value = 'buffering'
    this.cancelRetry()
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
}
