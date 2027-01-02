/**
 * player/LiveSession.kt: the live TV player shared by the Live TV page and the full-screen live player.
 *
 * What is different from Android:
 *  - The player is an [Engine] (Playback.player(true)). ExoPlayer's listeners are subscriptions to its
 *    flows: onPlaybackStateChanged → playbackState, onPlayerError → error, onTracksChanged → tracks.
 *    Media3 reports an error as STATE_IDLE plus onPlayerError; an engine as 'error' plus [Engine.error].
 *  - `Handler.post` is a timer; `Job`s are child scopes of the session's [Scope].
 *  - Track overrides are [Engine.selectTrack]. Where the TV cannot switch the sound of a stream
 *    (Capabilities.audioSwitch) only the playing track is listed; where it cannot switch the picture off
 *    (Capabilities.videoOff) [picture] leaves it on.
 *  - [close] is new: the app keeps one session for good, as Android does; a test or a bench ends its own.
 */
import type { AppContainer } from '../App'
import { Containers } from '../core/Containers'
import { ISO3, LOCALES } from '../core/LocaleData'
import { defaultLocale } from '../core/Language'
import { KEnum } from '../core/Kt'
import { PlayTime } from '../core/PlayTime'
import { TrackInfo, TrackList } from '../core/TrackList'
import type { ChannelVersion, LiveChannel } from '../data/LiveChannels'
import type { ProgrammeEntity } from '../data/db/Entities'
import { Watching } from '../data/Watching'
import type { Given, Room } from '../data/household/Room'
import { coerceAtLeast, coerceIn, distinct, distinctBy, firstOrNull, maxByOrNull } from '../kit/collections'
import { MutableStateFlow } from '../kit/flow'
import { now as running } from '../kit/keys'
import { Scope } from '../kit/scope'
import { substringAfter } from '../kit/strings'
import { t, Texts, type StringKey } from '../ui/Texts'
import { TIME_UNSET, can, language, maybeRefused, refuses, undecodable, type Engine, type PlaybackState, type PlayerError, type Track, type Tracks } from './engine/Engine'
import { Elsewhere, type ElsewhereWindow } from './Elsewhere'
import { Playback } from './Playback'
import { TrackOption } from './PlayerActivity'

export const GROUP_FAVORITES = '__fav'
export const GROUP_ALL = '__all'

/** How the picture fills the screen. Remembered per channel. */
export class PictureSize extends KEnum<'ORIGINAL' | 'WIDE' | 'STANDARD' | 'STRETCH' | 'ZOOM'> {
  static readonly ORIGINAL = new PictureSize('ORIGINAL', 0, 'size_original', 'size_original_detail')
  static readonly WIDE = new PictureSize('WIDE', 1, 'size_16_9', null)
  static readonly STANDARD = new PictureSize('STANDARD', 2, 'size_4_3', 'size_4_3_detail')
  static readonly STRETCH = new PictureSize('STRETCH', 3, 'size_stretch', 'size_stretch_detail')
  static readonly ZOOM = new PictureSize('ZOOM', 4, 'size_zoom', 'size_zoom_detail')
  static get entries(): PictureSize[] {
    return [PictureSize.ORIGINAL, PictureSize.WIDE, PictureSize.STANDARD, PictureSize.STRETCH, PictureSize.ZOOM]
  }

  private constructor(
    name: 'ORIGINAL' | 'WIDE' | 'STANDARD' | 'STRETCH' | 'ZOOM',
    ordinal: number,
    readonly label: StringKey,
    readonly detail: StringKey | null,
  ) {
    super(name, ordinal)
  }
}

/** What the stream on screen is: for the info panel ("1920×1080 · 50 fps · H.264 · 7.8 Mbit/s"). */
export class StreamStats {
  constructor(
    readonly width: number,
    readonly height: number,
    readonly fps: number,
    readonly videoCodec: string | null,
    readonly audio: string | null,
    readonly bitrate: number,
    readonly buffered: number,
    readonly stalls: number,
  ) {}
}

/** A picture that plays this long has really started; one that freezes sooner counts as a failed attempt. */
const STEADY_S = 10
/** With no version left to try, the screen says the channel is down after this many attempts (and goes on trying). */
const GIVE_UP = 6
/** The wait between attempts from then on: a provider that is asked too often shuts the whole line. */
const DOWN_WAIT_MS = 20_000
/**
 * A channel the provider refuses (403) is asked for this many times, its versions included, and then no more: the
 * first two because the channel before it may still count for a moment.
 */
const REFUSALS = 5
/** Opened again this long after the app moved to a lighter version by itself, a channel starts on its sharpest one again. */
const SHARP_AGAIN_MS = 120_000
/**
 * Minutes on something less than the best (a lighter version, the other container) before the best is tried again
 * while watching. Each try that fails stops the picture for a moment, so the next one waits longer, and after the
 * last the channel has to be opened again.
 */
const BEST_AGAIN_MIN = [10, 20, 40]
/** The best that gives no picture within this many seconds is left again. */
const BEST_WAIT_S = 6

/**
 * How far the picture runs behind ESPN's clock: ESPN gives the moment a goal fell, the TV shows it later
 * (broadcast, then the provider's own restream), and the provider's catch-up has it at that later time.
 * A clip of 20 s before to 25 s after the goal by ESPN's clock showed the chance before it, not the goal.
 */
export const CLIP_LAG_MS = 30_000
/** A clip starts this long before the moment as it is on TV, and ends this long after. */
export const CLIP_BEFORE_MS = 25_000
export const CLIP_AFTER_MS = 30_000
/** Failed clip requests after which a run of clips stops asking the provider. */
export const CLIP_MISSES = 3

/** A moment of a match played again ("⚽ 23' Pavlidis"): from [from] to [to], clock times; then live again. */
export class Clip {
  constructor(readonly label: string, readonly from: number, readonly to: number) {}
}

/** Where a clip of the moment at [at] comes from: the catch-up list, and the clip's span in it (ms). */
export class ClipSource {
  constructor(readonly copy: number, readonly url: string, readonly from: number, readonly to: number) {}
}

/** Everything about live TV that outlives one screen: the Live TV page and the full screen share it. */
export class LiveState {
  /** A goal or a card being played again: a short piece from catch-up, back to live when it ends. */
  readonly clip = new MutableStateFlow<Clip | null>(null)
  readonly current = new MutableStateFlow<LiveChannel | null>(null)
  readonly version = new MutableStateFlow<ChannelVersion | null>(null)
  readonly versions = new MutableStateFlow<ChannelVersion[]>([])
  /** What is on now (first) and next, as far as the guide knows. */
  readonly programmes = new MutableStateFlow<ProgrammeEntity[]>([])
  /** Watching behind live: the programme on screen, which may be over on TV. */
  readonly passed = new MutableStateFlow<ProgrammeEntity | null>(null)
  readonly buffering = new MutableStateFlow(true)
  /**
   * The stream opened last has played. Until then the picture still shows what played before it (another
   * channel's last frame), also between the attempts at a channel that keeps failing.
   */
  readonly started = new MutableStateFlow(false)
  readonly problem = new MutableStateFlow<string | null>(null)
  /** The provider refuses this channel: nothing is tried any more until the viewer asks for it ([LiveSession.tryAgain]). */
  readonly refused = new MutableStateFlow(false)
  /** The stream is on another device, or wanted there: a question, and nothing else on screen. */
  readonly elsewhere = new MutableStateFlow<ElsewhereWindow | null>(null)
  /** Set while watching a programme from its beginning instead of live. */
  readonly replay = new MutableStateFlow<ProgrammeEntity | null>(null)
  /** Paused or rewound: no longer at the live moment until Back, To live or another channel. */
  readonly behind = new MutableStateFlow(false)
  readonly paused = new MutableStateFlow(false)
  /** How far behind live the picture is, while [behind]. */
  readonly lagMs = new MutableStateFlow(0)
  /** A short remark for the banner ("this channel cannot be rewound", "moved to the HD version"). */
  readonly hint = new MutableStateFlow<string | null>(null)
  /** The list up and down zap through. */
  readonly zapGroup = new MutableStateFlow(GROUP_ALL)
  readonly zapList = new MutableStateFlow<LiveChannel[]>([])
  readonly audio = new MutableStateFlow<TrackOption[]>([])
  readonly text = new MutableStateFlow<TrackOption[]>([])
  readonly size = new MutableStateFlow<PictureSize>(PictureSize.ORIGINAL)
  readonly stats = new MutableStateFlow<StreamStats | null>(null)
  /** Families starred by the profile watching. */
  readonly favorites = new MutableStateFlow<ReadonlySet<string>>(new Set())
  /** The channel before this one: the "last channel" key goes back to it. */
  readonly previous = new MutableStateFlow<LiveChannel | null>(null)
  /** While a camera of a race is on (a driver, the track map): the broadcast it was picked from, one press away. */
  readonly broadcast = new MutableStateFlow<LiveChannel | null>(null)
  /** Changes whenever the picture starts again: a host can wait for the first frame. */
  readonly opened = new MutableStateFlow(0)
}

/** Kotlin's Job: a launched piece of work that knows when it has finished (isActive). */
class Job {
  done = false
  constructor(readonly scope: Scope) {}
  get isActive(): boolean {
    return !this.done && this.scope.active
  }
  cancel(): void {
    this.scope.cancel()
  }
}

/** Media3's STATE_IDLE: nothing loaded, stopped, or failed (an error leaves the player idle). */
function idle(p: Engine): boolean {
  const s: PlaybackState = p.playbackState.value
  return s === 'idle' || s === 'error'
}

/**
 * The live TV player, one for the whole app: the Live TV page plays the channel in its big picture, OK
 * takes that same picture full screen, and Back brings it back to the page, without opening the stream
 * again. A provider line usually allows one stream at a time: the moment nothing shows live TV (the app
 * goes to the background, a film starts) the stream is closed, and opened again when live TV is back.
 */
export class LiveSession {
  static readonly ClipSource = ClipSource

  readonly state = new LiveState()
  private readonly scope = new Scope()
  private made: Engine | null = null
  private tuneJob: Job | null = null
  private attempt = 0
  /** Times in a row the provider refused the channel. */
  private refusals = 0
  /** When the app last moved to another version by itself; 0 on the one the channel started with. */
  private movedAt = 0
  private tried = new Set<number>()
  private ext = 'ts'
  private readonly containers = new Containers()
  /** What played before the best was tried again, until that has proven itself: the way back. */
  private before: { version: ChannelVersion | null; container: string } | null = null
  /** When the best is tried again (0: what plays is the best), and how often it was on this channel. */
  private bestAt = 0
  private bestTries = 0
  /** The container the player has open now: [ext] may already be the one to try next. */
  private container = 'ts'
  private shiftStart: number | null = null
  /** The moment catch-up is being opened at, until the player has it: its own position is still the old one's. */
  private opening: number | null = null
  private wentOnAt = 0
  private askedAt = 0
  private lookedAt = 0
  private lag = 0
  private pausedAt = 0
  private readonly hosts = new Set<unknown>()
  private readonly watchers = new Set<unknown>()
  private counted = false
  /** Times the picture stopped to load since the version started: too many, and a lighter version takes over. */
  private stalls: number[] = []
  private wasReady = false
  /** Seconds the picture has played on without stopping, since it last came. */
  private steadyFor = 0
  private retryJob: Job | null = null
  /** Other devices with the same subscription (one stream), while live TV is shown. */
  private others: Elsewhere | null = null

  /** [makePlayer]: the engine to play in; a test gives a FakeEngine. */
  constructor(
    private readonly c: AppContainer,
    private readonly makePlayer: () => Engine = () => Playback.player(true, true),
  ) {
    this.scope.launch(async (s) => {
      for (;;) {
        await s.delay(1000)
        this.tick()
      }
    })
    let asked = 0
    const favorites = c.library.favoriteChannelIds()
    const follow = (ids: ReadonlySet<number>) => {
      const mine = ++asked
      void c.live.snapshot().then((snap) => {
        if (mine !== asked || !this.scope.active) return
        const out = new Set<string>()
        for (const ch of snap.all) if (ch.copies.some((it) => ids.has(it.id))) out.add(ch.family)
        this.state.favorites.value = out
      })
    }
    follow(favorites.value)
    this.scope.invokeOnCancel(favorites.subscribe(follow))
  }

  private launch(block: (s: Scope) => Promise<void> | void): Job {
    let job: Job | null = null
    const s = this.scope.launch(async (inner) => {
      try {
        await block(inner)
      } finally {
        if (job) job.done = true
      }
    })
    job = new Job(s)
    return job
  }

  /** The player, made the first time live TV is shown. */
  get player(): Engine {
    if (this.made) return this.made
    const p = this.makePlayer()
    this.made = p
    const state = this.state
    const stops = [
      p.playbackState.subscribe((s) => {
        state.buffering.value = s === 'buffering'
        this.others?.playback(s)
        if (s === 'ready') {
          if (this.attempt <= GIVE_UP) state.problem.value = null
          state.refused.value = false
          state.started.value = true
          this.wasReady = true
          if (state.replay.value === null && this.shiftStart === null) {
            // It came after all, while the next try was waiting: that one is off.
            this.retryJob?.cancel()
            this.ext = this.container
            const ch = state.current.value
            if (ch !== null) this.containers.played(this.container, ch.family, Date.now())
          }
          state.opened.value = state.opened.value + 1
        }
        if (s === 'buffering' && this.wasReady && !state.paused.value) this.stalled()
        if (s === 'ended') {
          if (this.replayDone()) this.goLive()
          else if (!this.goesOn()) this.retry()
        }
      }),
      p.error.subscribe((e) => {
        if (e === null) return
        if (undecodable(e)) this.beyondBox()
        else if (!maybeRefused(e)) this.retry()
        else if (this.others === null) this.askAgain(e)
        else {
          const ch = state.current.value
          void this.others.refusal().then((theirs) => {
            if (!theirs && idle(p) && state.current.value === ch) this.askAgain(e)
          })
        }
      }),
      p.loadFailed.collect((e) => {
        if (maybeRefused(e)) this.others?.loadFailed()
      }),
      p.tracks.subscribe((tracks) => {
        // A picture this box can't decode (a real 8K copy): the next copy at once, not after three tries.
        if (tracks.video.length > 0 && !tracks.video.some((it) => it.supported)) this.beyondBox()
        else this.readTracks(tracks)
      }),
    ]
    // Paused in the small window over other apps is paused as with the button here.
    if (p.askedOutside) stops.push(p.askedOutside.collect((on) => (on ? this.resume() : this.pause())))
    this.scope.invokeOnCancel(() => stops.forEach((s) => s()))
    return p
  }

  /** Whether something on screen shows live TV right now. */
  get shown(): boolean {
    return this.hosts.size > 0
  }

  /**
   * A screen showing live TV came up ([host]: anything that stands for it). The stream opens again if it
   * was closed while nothing showed it.
   */
  attach(host: unknown, watching: boolean = true): void {
    const first = this.hosts.size === 0
    this.hosts.add(host)
    if (watching) this.watchers.add(host)
    this.shareStream()
    this.count()
    this.others?.seen()
    if (watching && this.others !== null && this.others.wanted()) return
    if (this.state.elsewhere.value !== null) return
    const ch = this.state.current.value
    if (first && this.made !== null && idle(this.made) && ch !== null && this.state.replay.value === null) {
      this.attempt = 0
      if (this.movedAt !== 0) this.tune(ch, true, null, this.state.broadcast.value)
      else {
        this.ext = this.containers.first(Date.now())
        this.launch(() => this.open(ch))
      }
    }
  }

  /** The screen went. When none is left (checked once the next screen had its chance to come up) the stream closes. */
  detach(host: unknown): void {
    this.hosts.delete(host)
    this.watchers.delete(host)
    setTimeout(() => {
      if (!this.scope.active) return
      this.count()
      this.others?.seen()
      if (this.hosts.size > 0) return
      this.others?.leave()
      this.tuneJob?.cancel()
      this.retryJob?.cancel()
      this.before = null
      this.made?.stop() // closes the connection; pausing would keep the stream slot occupied
    }, 0)
  }

  /**
   * Counts as watching (catalog updates and app updates wait) only in full screen: the picture on the Live
   * TV page is a preview, and the page may be left on for hours.
   */
  private count(): void {
    const now = this.watchers.size > 0
    if (now && !this.counted) {
      this.counted = true
      Watching.started()
    }
    if (!now && this.counted) {
      this.counted = false
      Watching.stopped()
    }
  }

  /** The channel to show when live TV opens: [channelId] if given, else the last one watched, else the first. */
  async start(channelId: number | null = null): Promise<void> {
    const c = this.c
    const state = this.state
    const snap = await c.live.snapshot()
    this.containers.begin(await c.prefs.liveExt())
    const [lastId, lastGroup] = await c.prefs.lastChannel()
    const wanted = channelId !== null ? snap.of(channelId) : null
    const lastFamily = await c.prefs.lastFamily()
    const byFamily = (family: string | null | undefined): LiveChannel | null => (family ? (snap.byFamily.get(family) ?? null) : null)
    const last = byFamily(lastFamily) ?? (lastId !== null ? snap.of(lastId) : null)
    const ch = wanted ?? byFamily(state.current.value?.family) ?? last ?? firstOrNull(snap.all)
    if (ch === null) {
      state.problem.value = t('no_channels')
      return
    }
    const group = (state.zapList.value.length > 0 ? state.zapGroup.value : null) ?? lastGroup ?? GROUP_ALL
    const list = await this.channelsOf(group)
    if (list.some((it) => it.family === ch.family)) {
      state.zapGroup.value = group
      state.zapList.value = list
    } else {
      state.zapGroup.value = GROUP_ALL
      state.zapList.value = snap.listed
    }
    if (
      ch.family === state.current.value?.family &&
      (this.made === null || !idle(this.made)) &&
      (wanted === null || ch.has(wanted.main.id)) &&
      !this.sharpAgain()
    ) return
    this.tune(ch, true)
  }

  /** The app moved to a lighter version by itself, long enough ago to try the sharpest one again. */
  private sharpAgain(): boolean {
    return this.movedAt !== 0 && Date.now() - this.movedAt > SHARP_AGAIN_MS && this.state.replay.value === null && !this.state.behind.value
  }

  async channelsOf(group: string): Promise<LiveChannel[]> {
    const snap = await this.c.live.snapshot()
    switch (group) {
      case GROUP_FAVORITES:
        return snap.all.filter((it) => this.state.favorites.value.has(it.family))
      case GROUP_ALL:
        return snap.listed
      default:
        return snap.group(group)?.channels ?? snap.listed
    }
  }

  /**
   * Switches to [ch] ([version]: a chosen copy, else the one to try first). Held up/down waits a beat before
   * opening. [broadcast]: [ch] is a camera of what is on that channel; it is not remembered as the last one
   * watched, as there is no picture on it once the race is over.
   */
  tune(ch: LiveChannel, immediate: boolean = false, version: ChannelVersion | null = null, broadcast: LiveChannel | null = null): void {
    const c = this.c
    const state = this.state
    const cur = state.current.value
    if (cur !== null && cur.family !== ch.family) state.previous.value = cur
    state.replay.value = null
    this.others?.dismiss()
    this.toLive()
    state.broadcast.value = broadcast
    state.current.value = ch
    state.problem.value = null
    state.refused.value = false
    this.refusals = 0
    state.buffering.value = true
    state.started.value = false
    state.hint.value = null
    if (version === null || state.version.value?.copy.id !== version.copy.id) {
      this.tried.clear()
      this.stalls = []
      this.movedAt = 0
      this.wasReady = false
      this.bestTries = 0
    }
    this.bestAt = 0
    this.tuneJob?.cancel()
    this.retryJob?.cancel()
    this.before = null
    this.tuneJob = this.launch(async (s) => {
      const main = broadcast ?? (await s.guard(c.live.broadcastOf(ch)))
      state.broadcast.value = main
      if (!immediate) await s.delay(280)
      this.attempt = 0
      this.ext = this.containers.first(Date.now())
      const versions = await s.guard(c.live.versions(ch))
      state.versions.value = c.live.offered(ch)
      state.version.value = version ?? firstOrNull(versions, (it) => !this.tried.has(it.copy.id)) ?? firstOrNull(versions)
      const aspect = (await s.guard(c.live.setting(ch.family)))?.aspect
      state.size.value = (aspect !== undefined && aspect !== null ? PictureSize.entries[aspect] : undefined) ?? PictureSize.ORIGINAL
      this.open(ch)
      if (main === null) {
        await s.guard(c.prefs.saveLastFamily(ch.family, state.zapGroup.value))
        const v = state.version.value
        if (v !== null) await s.guard(c.prefs.saveLastChannel(v.copy.id, state.zapGroup.value))
      }
      state.programmes.value = await s.guard(this.schedule(ch, 2))
    })
  }

  /** The viewer picked a version: it plays now and is remembered for this channel. */
  chooseVersion(v: ChannelVersion): void {
    const ch = this.state.current.value
    if (ch === null) return
    this.launch(() => this.c.live.saveSetting(ch.family, (it) => ({ ...it, version: v.label })))
    this.tune(ch, true, v)
  }

  setSize(size: PictureSize): void {
    this.state.size.value = size
    const ch = this.state.current.value
    if (ch === null) return
    this.launch(() => this.c.live.saveSetting(ch.family, (it) => ({ ...it, aspect: size.ordinal })))
  }

  private open(ch: LiveChannel): void {
    if (!this.shown || this.state.elsewhere.value !== null || this.others?.makesWay()) return
    const copy = this.state.version.value?.copy ?? ch.main
    this.toLive()
    this.state.started.value = false
    this.container = this.ext
    const player = this.player
    player.setMediaItem(Playback.item(this.c.prefs.source.value.live(copy.id, this.ext), ch.name, null, true))
    player.prepare()
    player.playWhenReady = true
  }

  /** A channel's guide, with a programme cut in two by the guide joined again. */
  async schedule(ch: LiveChannel, limit: number, from: number = Date.now()): Promise<ProgrammeEntity[]> {
    const out: ProgrammeEntity[] = []
    for (const p of await this.c.epg.upcoming(ch.main, limit + 2, from)) {
      const last = out.length > 0 ? out[out.length - 1] : null
      // One show cut in two parts is one; two matches under one title ("UEFA Europa League") are not.
      if (last && last.title === p.title && last.subtitle === p.subtitle && p.start - last.stop < 60_000) out[out.length - 1] = { ...last, stop: p.stop }
      else out.push(p)
    }
    return out.slice(0, limit)
  }

  /*
   * Streams drop; a TV keeps trying. The second attempt switches container format; after that the next
   * version of the channel is tried (another copy, often on another server), and only when every version
   * failed does the screen say the channel is down. A picture that comes and freezes a second later has
   * failed too: the count starts over only once it has played on for a while (`steady`). (Which errors are `undecodable`: engine/Engine.ts.)
   */

  /** The copy playing is more than this box decodes: the next one in line, without retrying this one. */
  private beyondBox(): void {
    const state = this.state
    const ch = state.current.value
    if (ch === null) return
    const cur = state.version.value
    if (cur === null) return
    if (!this.shown || state.replay.value !== null || this.tried.has(cur.copy.id)) return
    this.tried.add(cur.copy.id)
    if (this.backToBefore(ch)) {
      this.bestTries = BEST_AGAIN_MIN.length // this box will not play it later either
      return
    }
    const next = firstOrNull(state.versions.value, (it) => !this.tried.has(it.copy.id))
    if (next === null) return this.retry()
    // eslint-disable-next-line no-console
    console.info(`live: ${cur.label} is beyond this box, ${next.label} instead`)
    this.attempt = 0
    this.movedAt = Date.now()
    state.version.value = next
    state.hint.value = t('version_moved', next.label)
    this.launch(() => {
      if (this.shown && state.current.value?.family === ch.family) this.open(ch)
    })
  }

  /** The stream did not come, and no other device has it. */
  private askAgain(e: PlayerError): void {
    const state = this.state
    const ch = state.current.value
    if (!refuses(e) || ch === null || state.replay.value !== null || state.behind.value) return this.retry()
    if (!this.shown || state.elsewhere.value !== null || this.others?.yielded) return
    if (this.backToBefore(ch)) return
    this.refusals++
    if (this.refusals === 2) this.ext = Containers.other(this.ext)
    if (this.refusals >= 3) {
      this.ext = this.containers.first(Date.now())
      const v = state.version.value
      if (v !== null) this.tried.add(v.copy.id)
      const next = this.refusals < REFUSALS ? firstOrNull(state.versions.value, (it) => !this.tried.has(it.copy.id)) : null
      if (next === null) {
        this.retryJob?.cancel()
        state.hint.value = null
        state.refused.value = true
        state.problem.value = t(state.broadcast.value !== null ? 'camera_off' : 'channel_refused')
        return
      }
      this.attempt = 0
      this.movedAt = Date.now()
      state.version.value = next
    }
    this.openIn(ch, this.refusals < 3 ? 1200 * this.refusals : 900)
  }

  /** The viewer asks for a channel that was refused once more. */
  tryAgain(): void {
    const ch = this.state.current.value
    if (ch !== null) this.tune(ch, true, null, this.state.broadcast.value)
  }

  private openIn(ch: LiveChannel, wait: number): void {
    this.retryJob?.cancel()
    this.retryJob = this.launch(async (s) => {
      if (wait > 0) await s.delay(wait)
      if (this.shown && this.state.current.value?.family === ch.family) this.open(ch)
    })
  }

  private retry(waited = false): void {
    const state = this.state
    const ch = state.current.value
    if (ch === null) return
    if (state.elsewhere.value !== null || this.others?.yielded) return
    if (!this.shown) return // never reconnect from the background: it would steal the single stream
    if (state.replay.value !== null) {
      state.problem.value = t('replay_failed')
      return
    }
    // The archive piece ran out (caught up with live), or the memory of a pause is used up: live again.
    if (state.behind.value) {
      this.attempt = 0
      this.launch(() => {
        if (this.shown && state.current.value?.family === ch.family) this.open(ch)
      })
      return
    }
    if (this.backToBefore(ch)) return
    this.attempt++
    if (this.attempt === 2) this.ext = Containers.other(this.ext)
    if (this.attempt >= 3) {
      this.ext = this.containers.first(Date.now()) // the other container was no better
      const v = state.version.value
      if (v !== null) this.tried.add(v.copy.id)
      const next = firstOrNull(state.versions.value, (it) => !this.tried.has(it.copy.id))
      if (next !== null) {
        this.attempt = 0
        this.movedAt = Date.now()
        state.version.value = next
        state.hint.value = t('version_moved', next.label)
      } else if (this.attempt > GIVE_UP) state.problem.value = t(state.broadcast.value !== null ? 'camera_off' : 'channel_down')
    }
    const wait = waited && this.attempt === 1 ? 0 : this.attempt > GIVE_UP ? DOWN_WAIT_MS : Math.min(8000, 900 * coerceAtLeast(this.attempt, 1))
    this.openIn(ch, wait)
  }

  /**
   * The picture stopped to load again. Three times within two minutes on a sharp version: the next lighter
   * one takes over (4K to Full HD), as a TV box would rather keep playing than keep the extra sharpness.
   * Without a lighter one, another copy that is as sharp: it is often on another server.
   */
  private stalled(): void {
    const state = this.state
    const now = Date.now()
    this.others?.stalled()
    if (state.elsewhere.value !== null) return
    this.stalls.push(now)
    while (this.stalls.length > 0 && now - (this.stalls[0] as number) > 120_000) this.stalls.shift()
    const cur = state.version.value
    if (cur === null) return
    if (this.stalls.length < 3 || state.behind.value || state.replay.value !== null) return
    const playing = state.current.value
    if (playing !== null && this.backToBefore(playing)) {
      this.stalls = []
      return
    }
    const lighter =
      maxByOrNull(
        state.versions.value.filter((it) => it.tier < cur.tier && !this.tried.has(it.copy.id)),
        (it) => it.tier,
      ) ?? firstOrNull(state.versions.value, (it) => it.tier === cur.tier && it.copy.id !== cur.copy.id && !this.tried.has(it.copy.id))
    if (lighter === null) return
    this.stalls = []
    this.tried.add(cur.copy.id)
    this.movedAt = now
    state.version.value = lighter
    state.hint.value = t('version_moved', lighter.label)
    const ch = state.current.value
    if (ch !== null) {
      this.attempt = 0
      this.launch(() => this.open(ch))
    }
  }

  /* ---------- back to the best ---------- */

  /** The app plays less than the best by itself: a lighter version, or the other container where the line's own works. */
  private lowered(): boolean {
    return this.movedAt !== 0 || (this.container !== this.containers.preferred && this.containers.plays)
  }

  /**
   * Once a second. What the app moved to by itself is for the moment, not for the evening: after a while the best
   * is tried again. Only in full screen with the picture playing well at the live moment; there is one stream, so
   * the picture stands still until the best comes in.
   */
  private async backToBest(): Promise<void> {
    const state = this.state
    if (this.before !== null) return
    if (!this.lowered()) {
      this.bestAt = 0
      return
    }
    const now = Date.now()
    if (this.bestAt === 0) {
      const wait = BEST_AGAIN_MIN[this.bestTries]
      if (wait !== undefined) this.bestAt = now + wait * 60_000
      return
    }
    const ready = () => this.before === null && !state.behind.value && !state.paused.value && state.replay.value === null
    if (now < this.bestAt || this.steadyFor < STEADY_S || !this.counted || !ready()) return
    if (state.elsewhere.value !== null || this.others?.yielded || this.tuneJob?.isActive || this.retryJob?.isActive) return
    const ch = state.current.value
    if (ch === null) return
    const best = firstOrNull(await this.c.live.versions(ch))
    if (best === null || !this.scope.active || state.current.value?.family !== ch.family || !ready() || this.tuneJob?.isActive) return
    if (best.copy.id === state.version.value?.copy.id && this.container === this.containers.preferred) {
      this.movedAt = 0 // it plays already
      return
    }
    // eslint-disable-next-line no-console
    console.info(`live: trying ${best.label} (${this.containers.preferred}) again`)
    this.before = { version: state.version.value, container: this.container }
    this.bestTries++
    this.bestAt = 0
    this.tried.delete(best.copy.id)
    this.stalls = []
    this.wasReady = false
    this.steadyFor = 0
    this.attempt = 0
    this.refusals = 0
    state.version.value = best
    this.ext = this.containers.preferred
    this.open(ch)
  }

  /** The best did not come: what played before it, at once. False when nothing was being tried. */
  private backToBefore(ch: LiveChannel): boolean {
    const before = this.before
    if (before === null) return false
    this.before = null
    const v = this.state.version.value
    if (v !== null && v.copy.id !== before.version?.copy.id) this.tried.add(v.copy.id)
    this.state.version.value = before.version
    this.ext = before.container
    if (this.movedAt !== 0) this.movedAt = Date.now()
    this.openIn(ch, 900)
    return true
  }

  /* ---------- pause, rewind, from the start ---------- */

  /** The clock time of the picture on screen. */
  position(): number {
    if (this.opening !== null) return this.opening
    const start = this.state.replay.value?.start ?? this.shiftStart
    if (start !== null) return start + this.player.currentPosition
    if (this.state.paused.value) return this.pausedAt - this.lag
    return Date.now() - this.lag
  }

  /** A replay that played to its end, or up to the live moment: nothing went wrong, live TV goes on. */
  private replayDone(): boolean {
    const p = this.state.replay.value
    return p !== null && this.state.started.value && this.position() >= Math.min(p.stop, Date.now()) - 60_000
  }

  private toLive(): void {
    this.shiftStart = null
    this.opening = null
    this.state.passed.value = null
    this.lookedAt = 0
    this.lag = 0
    this.state.behind.value = false
    this.state.paused.value = false
    this.state.lagMs.value = 0
    this.state.clip.value = null
  }

  /** Back to the live moment of the current channel. */
  goLive(): void {
    const ch = this.state.current.value
    if (ch === null) return
    // The stream opens again anyway: on the best, when the app left that a while ago.
    const lighter = this.movedAt !== 0 && Date.now() - this.movedAt > SHARP_AGAIN_MS
    this.tune(ch, true, lighter ? null : this.state.version.value)
  }

  pause(): void {
    const state = this.state
    if (state.paused.value) return
    if (state.replay.value === null && !state.behind.value) state.lagMs.value = 0
    state.paused.value = true
    if (state.replay.value === null) state.behind.value = true
    this.pausedAt = Date.now()
    this.player.pause()
  }

  resume(): void {
    const state = this.state
    if (!state.paused.value) return
    const ch = state.current.value
    if (ch === null) return
    const onLiveStream = this.shiftStart === null && state.replay.value === null
    const gap = Date.now() - this.pausedAt
    if (onLiveStream) this.lag += gap
    state.paused.value = false
    // A short pause plays on from memory. After a longer one the stream has moved on: a channel with
    // an archive goes on from there; one without plays what is still in memory and then returns to live.
    if (onLiveStream && ch.archive && gap > 20_000) this.openShift(ch, Date.now() - this.lag)
    else this.player.play()
  }

  togglePause(): void {
    if (this.state.paused.value) this.resume()
    else this.pause()
  }

  /** Watch a programme from its start through the provider's catch-up. */
  replay(ch: LiveChannel, p: ProgrammeEntity): void {
    const c = this.c
    const state = this.state
    const cur = state.current.value
    if (cur !== null && cur.family !== ch.family) state.previous.value = cur
    this.toLive() // a pause or a place behind live from before is over
    this.opening = p.start
    state.current.value = ch
    state.replay.value = p
    state.problem.value = null
    state.buffering.value = true
    state.started.value = false
    this.tuneJob?.cancel()
    this.retryJob?.cancel()
    this.before = null
    this.tuneJob = this.launch(async (s) => {
      const v = state.version.value
      if (state.versions.value.length === 0 || v === null || !ch.has(v.copy.id)) {
        state.versions.value = c.live.offered(ch)
        const versions = await s.guard(c.live.versions(ch))
        state.version.value = firstOrNull(versions, (it) => it.copy.archive) ?? firstOrNull(versions)
      }
      const playing = state.version.value?.copy
      const copy = (playing && playing.archive ? playing : null) ?? firstOrNull(ch.copies, (it) => it.archive) ?? ch.main
      const minutes = coerceIn(Math.floor((p.stop - p.start) / 60_000), 5, 360) + 5
      const zone = await s.guard(c.prefs.serverZone())
      const player = this.player
      this.askedAt = Date.now()
      player.setMediaItem(Playback.item(c.prefs.source.value.timeshift(copy.id, p.start, minutes, zone)))
      player.prepare()
      player.playWhenReady = true
      this.opening = null
      state.programmes.value = await s.guard(this.schedule(ch, 2))
    })
  }

  /** Goes on from the provider's archive at [fromMs] (clock time): after a long pause, or when rewinding live TV. */
  private openShift(ch: LiveChannel, fromMs: number): void {
    const c = this.c
    const state = this.state
    const start = fromMs - (fromMs % 60_000) // catch-up addresses count in whole minutes
    const minutes = coerceIn(Math.floor((Date.now() - start) / 60_000), 2, 360) + 3
    this.shiftStart = start
    this.opening = fromMs
    this.lag = 0
    state.behind.value = true
    state.paused.value = false
    state.problem.value = null
    state.buffering.value = true
    const playing = state.version.value?.copy
    const copy = (playing && playing.archive ? playing : null) ?? firstOrNull(ch.copies, (it) => it.archive) ?? ch.main
    this.tuneJob?.cancel()
    this.retryJob?.cancel()
    this.before = null
    this.tuneJob = this.launch(async (s) => {
      const zone = await s.guard(c.prefs.serverZone())
      const player = this.player
      player.setMediaItem({ ...Playback.item(c.prefs.source.value.timeshift(copy.id, start, minutes, zone)), startPositionMs: fromMs - start })
      player.prepare()
      player.playWhenReady = true
      this.opening = null
      await s.guard(this.onScreen())
    })
  }

  /**
   * The piece of catch-up ran out before the live moment: it holds what there was when it was asked for.
   * It goes on from there with a new piece; false when that is no use (nothing of the last one played).
   */
  private goesOn(): boolean {
    const state = this.state
    const ch = state.current.value
    if (ch === null || !state.started.value || state.clip.value !== null || !ch.archive) return false
    if ((state.replay.value === null && this.shiftStart === null) || !this.shown || state.elsewhere.value !== null) return false
    // A programme that was over already came whole: that it stops halfway is a fault.
    if (state.replay.value !== null && state.replay.value.stop <= this.askedAt) return false
    const at = this.position()
    if (at > Date.now() - 60_000 || at - this.wentOnAt < 20_000) return false
    this.wentOnAt = at
    state.replay.value = null
    this.openShift(ch, at)
    return true
  }

  /** Looks up the programme on screen while behind live: the guide at hand begins with what is on now. */
  private async onScreen(): Promise<void> {
    const state = this.state
    const ch = state.current.value
    if (ch === null) return
    const behind = () => state.behind.value && state.replay.value === null
    if (!behind()) {
      state.passed.value = null
      return
    }
    const at = this.position()
    const has = (it: ProgrammeEntity) => it.start <= at && it.stop > at
    if (state.passed.value !== null && has(state.passed.value)) return
    const known = firstOrNull(state.programmes.value, has)
    const minute = Math.floor(at / 60_000)
    if (known === null && minute === this.lookedAt) return
    this.lookedAt = minute
    const found = known ?? firstOrNull(await this.schedule(ch, 2, at), has)
    if (behind() && state.current.value?.family === ch.family) state.passed.value = found
  }

  /**
   * A goal or a card of the match on the channel playing, as a short clip from the provider's catch-up:
   * [before] ms before the moment ([at], clock time) to [after] ms after it, then live again by itself.
   * False when the channel has no catch-up.
   */
  playClip(at: number, label: string, before: number = CLIP_BEFORE_MS, after: number = CLIP_AFTER_MS): boolean {
    const ch = this.state.current.value
    if (ch === null) return false
    const onTv = at + CLIP_LAG_MS
    if (!ch.archive || onTv >= Date.now() - 10_000) return false
    this.state.hint.value = null
    this.openShift(ch, onTv - before)
    this.state.clip.value = new Clip(label, onTv - before, Math.min(onTv + after, Date.now() - 5_000))
    return true
  }

  /**
   * Where a moment can be fetched from, best first: the copy playing, then the channel's other copies with
   * catch-up. A provider can mark catch-up that its servers then do not have, so one copy is not enough.
   * [channel]: where the match is on, which need not be the channel playing.
   */
  async clipSources(
    at: number,
    channel: LiveChannel | null = this.state.current.value,
    before: number = CLIP_BEFORE_MS,
    after: number = CLIP_AFTER_MS,
  ): Promise<ClipSource[]> {
    const ch = channel
    if (ch === null) return []
    const onTv = at + CLIP_LAG_MS
    // Catch-up has a moment once it is over on TV.
    if (!ch.archive || onTv + after >= Date.now() - 5_000) return []
    const v = this.state.version.value?.copy
    const playing = v && v.archive && ch.family === this.state.current.value?.family ? v : null
    const copies = distinctBy((playing ? [playing] : []).concat(ch.copies.filter((it) => it.archive)), (it) => it.id)
    const from = onTv - before
    const start = from - (from % 60_000)
    const minutes = Math.floor((onTv + after - start) / 60_000) + 2
    const source = this.c.prefs.source.value
    const zone = await this.c.prefs.serverZone()
    return copies.map((it) => new ClipSource(it.id, source.timeshift(it.id, start, minutes, zone), from - start, onTv + after - start))
  }

  /* ---------- one stream, several devices ---------- */

  private shareStream(): void {
    const room = this.c.room as Room | undefined
    if (room === undefined) return
    if (this.others !== null) return this.others.enter()
    let back: (() => void) | null = null
    const others = new Elsewhere(room, {
      quiet: () => this.watchers.size === 0,
      stop: () => {
        const ch = this.state.current.value
        const at = this.place()
        back = ch === null ? null : this.sameAgain(ch)
        this.tuneJob?.cancel()
        this.retryJob?.cancel()
        this.before = null
        this.attempt = 0
        this.state.problem.value = null
        this.state.started.value = false
        this.made?.stop()
        return at
      },
      go: (given) => {
        const ch = this.state.current.value
        const what = given === null ? null : given.what
        if (ch !== null && given !== null && given.at !== null && what === 'c:' + ch.family && ch.archive) this.openShift(ch, given.at)
        else if (back !== null) back()
        else this.goLive()
      },
    })
    this.others = others
    others.shown.subscribe((it) => {
      this.state.elsewhere.value = it
    })
  }

  watchHere(): void {
    void this.others?.here()
  }

  /** The full screen was closed with the question still there. */
  notHere(): void {
    this.others?.notHere()
  }

  /** What is on, for the device that takes over. */
  private place(): Given | null {
    const { current, replay, behind } = this.state
    const ch = current.value
    if (ch === null) return null
    const programme = replay.value
    const at = programme !== null ? programme.start + this.player.currentPosition : behind.value ? this.position() : null
    return { what: 'c:' + ch.family, who: this.c.profiles.active.value?.syncId ?? null, at }
  }

  /** Opens the stream again where it was: live at the live moment, behind it or in a replay from the same place. */
  private sameAgain(ch: LiveChannel): () => void {
    const p = this.player
    const pos = p.currentPosition
    if (this.state.replay.value !== null) {
      return () => {
        p.prepare()
        p.seekTo(pos)
        p.play()
      }
    }
    if (this.shiftStart !== null) {
      const at = this.position()
      return () => this.openShift(ch, at)
    }
    return () => this.goLive()
  }

  private held: (() => void) | null = null

  /**
   * Frees the line's one stream for a moment (a clip being fetched): the picture stops, and [release]
   * opens it again where it was. Live at the live moment goes on live; behind live or from the start,
   * from the same place.
   */
  hold(): void {
    const p = this.made
    if (p === null) return
    const ch = this.state.current.value
    if (ch === null) return
    this.held = this.sameAgain(ch)
    this.tuneJob?.cancel()
    this.retryJob?.cancel()
    this.before = null
    p.stop()
  }

  release(): void {
    const h = this.held
    this.held = null
    if (h) h()
  }

  /** A replay plays in front: the stream stays stopped, and the screen opens it again when it is back. */
  forgetHold(): void {
    this.held = null
  }

  /** The programme's sound off while a clip plays over it. */
  mute(on: boolean): void {
    if (this.made) this.made.volume = on ? 0 : 1
  }

  /**
   * The programme's picture off (a clip plays): its video decoder is let go, so the clip gets the box's
   * hardware one. A box has one, and a second picture on the software decoder stutters. The programme
   * itself goes on (live stays live), without sound and picture until the clip is closed.
   * A TV that cannot switch the picture off (Capabilities.videoOff) leaves it on.
   */
  picture(on: boolean): void {
    const p = this.made
    if (p === null || !p.capabilities.videoOff) return
    p.setVideoEnabled(on)
  }

  /** When a moment at [at] (ESPN's clock) will be in catch-up, whole. */
  clipReadyAt(at: number, after: number = CLIP_AFTER_MS): number {
    return at + CLIP_LAG_MS + after + 5_000
  }

  /** 30 seconds back or ahead ([ms]); ahead past the live moment is live again. */
  skip(ms: number): void {
    const state = this.state
    const ch = state.current.value
    if (ch === null) return
    state.hint.value = null
    const player = this.player
    const now = Date.now()
    const target = this.position() + ms
    const length = player.duration !== TIME_UNSET && player.duration > 0 ? player.duration : null
    const p = state.replay.value
    if (p !== null) {
      if (target >= now - 10_000) this.goLive()
      // Still on TV: what was broadcast since it was opened is in a new piece.
      else if (ms > 0 && length !== null && target - p.start >= length && target < p.stop && ch.archive) {
        state.replay.value = null
        this.openShift(ch, target)
      } else {
        player.seekTo(coerceAtLeast(player.currentPosition + ms, 0))
        if (state.paused.value) {
          state.paused.value = false
          player.play()
        }
      }
      return
    }
    const start = this.shiftStart
    if (target >= now - 10_000) {
      this.goLive() // caught up: live again
      return
    } else if (start !== null && target >= start && (length === null || target - start < length)) {
      player.seekTo(target - start)
      player.play()
      state.paused.value = false
    } else if (ch.archive) this.openShift(ch, target)
    // No archive: only as far as the stream itself reaches back (a few seconds to a few minutes).
    else if (ms < 0 && player.isSeekable && player.currentPosition > 5_000) {
      const back = Math.min(-ms, player.currentPosition)
      if (state.paused.value) {
        this.lag += now - this.pausedAt
        state.paused.value = false
      }
      player.seekTo(player.currentPosition - back)
      player.play()
      this.lag += back
      state.behind.value = true
    } else if (ms > 0 && start === null && player.isSeekable) {
      if (state.paused.value) {
        this.lag += now - this.pausedAt
        state.paused.value = false
      }
      player.seekTo(player.currentPosition + ms)
      player.play()
      this.lag = coerceAtLeast(this.lag - ms, 0)
    } else state.hint.value = t('no_rewind')
    state.lagMs.value = coerceAtLeast(Date.now() - this.position(), 0)
    this.launch((s) => s.guard(this.onScreen()))
  }

  /* ---------- once a second ---------- */

  private stuckFor = 0
  private lastBuffered = 0

  /**
   * Loading while the connection should be delivering (not paused, nothing else being tried) and nothing
   * comes in. A stream that played and then froze (it happens when the picture moves between the page and
   * full screen on some boxes) opens again after four seconds; one that never started gets fifteen, as
   * some channels are simply slow to start. A stream that is still arriving is only filling up again:
   * many lines send live TV at exactly the speed it plays, so after a hiccup that takes a few seconds,
   * and opening it again then started the same wait over, again and again.
   */
  private unstick(): void {
    const p = this.made
    if (p === null) return
    const buffered = p.bufferedPosition
    const arriving = buffered > this.lastBuffered
    this.lastBuffered = buffered
    const loading =
      p.playbackState.value === 'buffering' && p.playWhenReady && !this.state.paused.value && !(this.tuneJob?.isActive ?? false) && !arriving
    this.stuckFor = loading ? this.stuckFor + 1 : 0
    // A channel that is starting, also again, gets the longer wait.
    if (this.stuckFor < (this.wasReady && this.state.started.value ? 4 : this.before !== null ? BEST_WAIT_S : 15)) return
    this.stuckFor = 0
    this.wasReady = false // a stream that stays stuck after this gets the longer wait, not a reopen every 4 s
    const ch = this.state.current.value
    if (ch === null) return
    // eslint-disable-next-line no-console
    console.info(`live: stuck loading, opening ${ch.name} again`)
    if (this.state.replay.value !== null || this.shiftStart !== null) {
      const at = p.currentPosition
      p.stop()
      p.prepare()
      p.seekTo(at)
      return
    }
    this.retry(true)
  }

  /** Once a second. The picture has played on for STEADY_S seconds: the copy works, and earlier failures no longer count. */
  private steady(): void {
    const p = this.made
    if (p === null) return
    if (p.playbackState.value !== 'ready') {
      this.steadyFor = 0
      return
    }
    if (!p.playWhenReady || ++this.steadyFor !== STEADY_S) return
    this.attempt = 0
    this.refusals = 0
    if (this.before !== null && this.state.replay.value === null && !this.state.behind.value) {
      // The best plays again.
      this.before = null
      this.movedAt = 0
      this.tried.clear()
      this.state.hint.value = null
    }
    if (this.state.replay.value === null) this.state.problem.value = null
  }

  /** What plays counts for the stats. */
  private readonly played = new PlayTime(running, (channel, ms) => this.c.scope.launch(() => this.c.library.playedLive(channel, ms)))

  private lastSaved = 0
  private watchedSince = 0

  /** The body of Kotlin's once-a-second loop in `init`. */
  private tick(): void {
    const state = this.state
    if (state.behind.value && state.replay.value === null) state.lagMs.value = coerceAtLeast(Date.now() - this.position(), 0)
    if (state.behind.value) this.launch((s) => s.guard(this.onScreen()))
    // A clip that has played to its end goes back to live.
    const clip = state.clip.value
    if (clip !== null && !state.paused.value && !state.buffering.value && this.position() >= clip.to) this.goLive()
    // What is watched later than it was on counts too.
    this.played.tick(state.current.value?.name ?? null, this.shown && this.counted && this.made !== null && this.made.isPlaying.value)
    if (!this.shown || this.made === null) {
      this.watchedSince = 0
      this.stuckFor = 0
      return
    }
    this.readStats()
    this.unstick()
    this.steady()
    this.launch(() => this.backToBest())
    // What is on changed (the next programme began): the banner and the page follow.
    const now = state.programmes.value[0]
    const ch = state.current.value
    if (now !== undefined && now.stop < Date.now() && ch !== null) {
      this.launch(async (s) => {
        state.programmes.value = await s.guard(this.schedule(ch, 2))
      })
    }
    this.remember()
  }

  /**
   * Keeps what this profile watches, in full screen only (the page's picture is a preview). A channel is in
   * "Continue watching" after a minute (zapping past it does not count); after that every half minute adds up, and a programme counts as
   * one of "your shows" once it was watched for a while (a quick zap past it does not).
   */
  private savedFamily: string | null = null
  private remember(): void {
    const c = this.c
    const ch = this.state.current.value
    if (ch === null) return
    const playing = (this.made?.isPlaying.value ?? false) && this.state.replay.value === null && this.counted
    const now = Date.now()
    if (!playing) {
      this.watchedSince = 0
      return
    }
    if (this.watchedSince === 0) {
      this.watchedSince = now
      this.lastSaved = now
    }
    const step = this.savedFamily !== ch.family ? 60_000 : 30_000
    if (now - this.lastSaved < step) return
    const add = now - this.lastSaved
    const first = this.savedFamily !== ch.family
    this.lastSaved = now
    this.savedFamily = ch.family
    const pos = this.position()
    const p = this.state.replay.value ?? firstOrNull(this.state.programmes.value.slice(0, 1), (it) => it.start <= pos && it.stop > pos)
    this.launch(async (s) => {
      const profile = await s.guard(c.profiles.id())
      const dao = c.user.live()
      const start = p?.start ?? 0
      const had = await s.guard(dao.watch(profile, ch.family, start))
      await s.guard(
        dao.saveWatch({ profileId: profile, family: ch.family, channelName: ch.name, title: p?.title ?? null, start, watchedMs: (had?.watchedMs ?? 0) + add, updatedAt: now }),
      )
      if (first) c.liveLibrary.changed() // the Live TV page shows it in Continue watching
    })
  }

  private readStats(): void {
    const p = this.made
    if (p === null) return
    const v = p.videoFormat.value
    const a = firstOrNull(p.tracks.value.audio, (it) => it.selected)
    const stats = p.stats()
    this.state.stats.value = new StreamStats(
      v?.width ?? 0,
      v?.height ?? 0,
      v?.frameRate ?? 0,
      LiveSession.codecName(v?.codec ?? null),
      a !== null ? LiveSession.audioName(a) : null,
      // The video format's bitrate first; the engine's measured one stands in for Media3's average bitrate.
      firstOrNull([v?.bitrate ?? 0, stats.bitrate ?? 0], (it) => it > 0) ?? 0,
      coerceAtLeast(stats.totalBufferedMs, 0),
      this.stalls.length,
    )
  }

  /* ---------- sound and subtitles ---------- */

  /** The same sound and subtitle choice is applied once per stream, so a TV that does not report it cannot loop. */
  private appliedFor = ''

  private readTracks(tracks: Tracks): void {
    const p = this.made
    if (p === null) return
    const c = this.c
    const languages = distinct([defaultLocale().language, 'nl', 'en'])
    const options = (type: 'audio' | 'text'): TrackOption[] => {
      interface Found {
        info: TrackInfo
        label: string
        badges: string[]
        selected: boolean
        select: () => void
      }
      let list: Track[] = tracks[type]
      // A TV that cannot change the sound of this stream: only what plays is listed, nothing to choose.
      if (type === 'audio' && !can(p.capabilities.audioSwitch, p.mediaItem) && list.some((it) => it.selected)) list = list.filter((it) => it.selected)
      const found: Found[] = []
      list.forEach((f, i) => {
        if (!f.supported) return
        const info = new TrackInfo(f.language, f.label, f.forced, f.hearingImpaired || TrackList.hearingImpaired(f.label))
        const shown = displayLanguage(language(f.language))
        const lang = shown !== null ? shown.charAt(0).toUpperCase() + shown.slice(1) : null
        const plain = lang ?? f.label ?? t('track_n', i + 1)
        const name = type === 'text' && info.hearingImpaired && !TrackList.hearingImpaired(plain) ? plain + ' (CC)' : plain
        // Sound: what it is (Stereo, Dolby 5.1), the thing to change when a soundbar stays silent.
        const badges = type === 'audio' ? LiveSession.audioBadges(f) : []
        found.push({
          info,
          label: name,
          badges,
          selected: f.selected,
          select: () => {
            p.selectTrack(type, f.id)
            const ch = this.state.current.value
            if (ch !== null) {
              this.launch(() => c.live.saveSetting(ch.family, (it) => (type === 'audio' ? { ...it, audio: f.language } : { ...it, subtitles: f.language })))
            }
          },
        })
      })
      const order = TrackList.order(found.map((it) => it.info), languages)
      // One sound track: its language tag is often the channel's country, not what is spoken (Comedy
      // Central NL is tagged Dutch and speaks English, with Dutch subtitles in the picture).
      const labels =
        type === 'audio' && found.length === 1 ? [t('sound_original')] : TrackList.distinct(order.map((i) => (found[i] as Found).label))
      return order.map((i, n) => {
        const f = found[i] as Found
        return new TrackOption(labels[n] as string, f.selected, false, null, f.select, f.badges)
      })
    }
    this.state.audio.value = options('audio')
    const text = options('text')
    this.state.text.value =
      text.length === 0
        ? []
        : [
            new TrackOption(t('off'), !text.some((it) => it.selected), false, null, () => {
              p.selectTrack('text', null)
              const ch = this.state.current.value
              if (ch !== null) this.launch(() => c.live.saveSetting(ch.family, (it) => ({ ...it, subtitles: null })))
            }),
          ].concat(text)
    this.applySaved()
  }

  /** The sound and subtitle language chosen before for this channel, once its tracks are known. */
  private applySaved(): void {
    const ch = this.state.current.value
    if (ch === null) return
    this.launch(async (s) => {
      const saved = await s.guard(this.c.live.setting(ch.family))
      if (saved === null) return
      const p = this.made
      if (p === null) return
      const tracks = p.tracks.value
      const pairs: Array<['audio' | 'text', string | null]> = [
        ['audio', saved.audio],
        ['text', saved.subtitles],
      ]
      for (const [type, lang] of pairs) {
        if (lang === null) continue
        const list = tracks[type]
        if (!list.some((it) => it.language === lang)) continue
        if (list.some((it) => it.selected && it.language === lang)) continue
        const mark = `${p.mediaItem?.uri ?? ''}|${type}|${lang}`
        if (this.appliedFor.indexOf(mark) >= 0) continue
        this.appliedFor = mark + '\n' + this.appliedFor.slice(0, 2000)
        const it = list.filter((x) => x.language === lang)[0] as Track
        p.selectTrack(type, it.id)
      }
    })
  }

  /** Next sound track (the remote's audio key). */
  nextAudio(): void {
    const l = this.state.audio.value
    if (l.length > 1) (l[(l.findIndex((it) => it.selected) + 1) % l.length] as TrackOption).select()
  }

  /** Subtitles on and off (the remote's subtitle key): on is the first track in the viewer's language. */
  toggleSubtitles(): void {
    const l = this.state.text.value
    if (l.length < 2) {
      this.state.hint.value = t('no_subtitles')
      return
    }
    if ((l[0] as TrackOption).selected) (l[1] as TrackOption).select()
    else (l[0] as TrackOption).select()
  }

  /** Ends the session: the loop stops and the player is let go. The app's own session lives as long as the app. */
  close(): void {
    this.scope.cancel()
    this.tuneJob?.cancel()
    this.retryJob?.cancel()
    this.before = null
    if (this.counted) {
      this.counted = false
      Watching.stopped()
    }
    this.made?.release()
    this.made = null
  }

  static codecName(mime: string | null): string | null {
    if (mime === null) return null
    // Media3 gives a mime type ("video/avc"); an engine gives a codec string ("avc1.64001f", "H264").
    const m = mime.toLowerCase()
    if (m.indexOf('avc') >= 0 || m.indexOf('h264') >= 0) return 'H.264'
    if (m.indexOf('hevc') >= 0 || m.indexOf('hvc') >= 0 || m.indexOf('hev') >= 0 || m.indexOf('h265') >= 0) return 'HEVC'
    if (m.indexOf('mpeg2') >= 0) return 'MPEG-2'
    if (m.indexOf('av01') >= 0 || m.indexOf('av1') >= 0) return 'AV1'
    if (m.indexOf('vp9') >= 0 || m.indexOf('vp09') >= 0) return 'VP9'
    return substringAfter(mime, '/')
  }

  /** The same in a word or two each, for a line in a list: "Dolby", "5.1". Only what makes a difference to your speakers. */
  static audioBadges(f: Pick<Track, 'codec' | 'channels'>): string[] {
    const kinds: { [mime: string]: string } = {
      'audio/ac3': 'Dolby', 'audio/eac3': 'Dolby+', 'audio/eac3-joc': 'Dolby Atmos', 'audio/ac4': 'Dolby AC-4', 'audio/vnd.dts': 'DTS', 'audio/vnd.dts.hd': 'DTS',
    }
    const n = f.channels
    const layout = n === null ? null : n === 1 ? 'Mono' : n === 2 ? 'Stereo' : n === 6 ? '5.1' : n === 8 ? '7.1' : `${n} ch`
    return [kinds[audioMime(f.codec) ?? ''] ?? null, layout].filter((it): it is string => it !== null)
  }

  static audioName(f: Pick<Track, 'codec' | 'channels'>): string {
    let codec: string | null
    switch (audioMime(f.codec)) {
      case 'audio/ac3':
        codec = 'Dolby Digital'
        break
      case 'audio/eac3':
      case 'audio/eac3-joc':
        codec = 'Dolby Digital Plus'
        break
      case 'audio/ac4':
        codec = 'Dolby AC-4'
        break
      case 'audio/mp4a-latm':
        codec = 'AAC'
        break
      case 'audio/mpeg':
      case 'audio/mpeg-L2':
        codec = 'MPEG'
        break
      case 'audio/vnd.dts':
      case 'audio/vnd.dts.hd':
        codec = 'DTS'
        break
      default:
        codec = null
    }
    const n = f.channels
    const layout = n === null ? null : n === 1 ? 'Mono' : n === 2 ? 'Stereo' : n === 6 ? '5.1' : n === 8 ? '7.1' : `${n} ch`
    const out = [codec, layout].filter((it) => it !== null).join(' ')
    return out.trim() === '' ? 'Audio' : out
  }
}

/** Media3's sampleMimeType for the codec string an engine reports ("mp4a.40.2", "ac-3", "EAC3", "dts"). */
function audioMime(codec: string | null): string | null {
  if (codec === null) return null
  const c = codec.toLowerCase()
  if (c.indexOf('audio/') === 0) return c
  if (c === 'ac-3' || c === 'ac3') return 'audio/ac3'
  if (c === 'ec-3' || c === 'eac3' || c === 'e-ac-3') return 'audio/eac3'
  if (c === 'ac-4' || c === 'ac4') return 'audio/ac4'
  // mp4a.40.34 and mp4a.6b/69 are MPEG layer 3 in an MP4 wrapper; other mp4a codes are AAC.
  if (c === 'mp3' || c === 'mpeg' || c === 'mp2' || c === 'mp4a.40.34' || c === 'mp4a.6b' || c === 'mp4a.69') return 'audio/mpeg'
  if (c.indexOf('mp4a') === 0 || c === 'aac') return 'audio/mp4a-latm'
  if (c.indexOf('dts') === 0 || c === 'dtsc' || c === 'dtsh') return 'audio/vnd.dts'
  return null
}

/**
 * Java's `Locale.forLanguageTag(code).getDisplayLanguage(Locale.getDefault())`: the language's name in the
 * app's language. Old TVs have no Intl.DisplayNames; there the language's own name is used ("Nederlands").
 */
function displayLanguage(code: string | null): string | null {
  if (code === null) return null
  let base = (code.split('-')[0] as string).toLowerCase()
  if (base.length === 3) {
    for (const two in ISO3) if (ISO3[two] === base) { base = two; break }
    // The bibliographic codes some files use ("dut", "ger", "fre").
    const B: Record<string, string> = { dut: 'nl', ger: 'de', fre: 'fr', chi: 'zh', cze: 'cs', gre: 'el', per: 'fa', rum: 'ro', slo: 'sk', alb: 'sq', arm: 'hy', baq: 'eu', bur: 'my', geo: 'ka', ice: 'is', mac: 'mk', mao: 'mi', may: 'ms', tib: 'bo', wel: 'cy' }
    if (B[base]) base = B[base] as string
  }
  const Display = (Intl as unknown as { DisplayNames?: new (l: string[], o: { type: string }) => { of(c: string): string | undefined } }).DisplayNames
  if (Display) {
    try {
      const name = new Display([Texts.language], { type: 'language' }).of(base)
      if (name && name !== base) return name
    } catch (_e) {
      // An unknown code: falls through.
    }
  }
  for (const [c, english, own] of LOCALES) if (c === base) return Texts.language === 'en' ? english : own
  return base.length === 3 || base.length === 2 ? code : null
}
