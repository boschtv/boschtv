/**
 * player/LiveActivity.kt: live TV in full screen.
 *
 * What is different from Android:
 *  - No MediaSession: a TV web app gets the remote's media keys as keys (dispatchKeyEvent), which steer
 *    live TV through the same pause and resume. No FrameRateMatch (the TV matches the frame rate itself).
 *  - Clips of goals and cards: Android fetches them into files on the box and plays those over the
 *    programme, which goes on underneath without sound or picture. A web app cannot keep a file, so a clip
 *    plays its catch-up address ([ClipFetch.resolve] finds it and the window). On a line with one stream
 *    the programme therefore stays stopped for the whole clip (not only for the fetch), and comes back
 *    where it was when the clip closes ([LiveSession.hold] / [LiveSession.release]). With a spare stream
 *    the programme goes on muted underneath, as on Android.
 *  - Holding OK: Android's second key repeat, or LONG_PRESS_MS + 100 ms, whichever comes first (TVs repeat
 *    a held button at different moments).
 *  - The keys Android has and TVs do not send (Settings, Zoom, Page up/down) are left out; the desktop
 *    keyboard's Page up/down are the channel keys already.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { App } from '../App'
import { KEnum } from '../core/Kt'
import { hms, liveBar } from './LiveBar'
import type { ProgrammeEntity, Airing } from '../data/db/Entities'
import { on as airingOn } from '../data/LiveLibrary'
import { ChannelVersion, type LiveChannel } from '../data/LiveChannels'
import { CameraKind, Cameras, type CameraSet } from '../core/Cameras'
import { Reminders } from '../data/Reminders'
import { SleepTimer } from '../data/SleepTimer'
import { LiveSport } from '../data/sport/LiveSport'
import { RaceBoard } from '../data/sport/RaceBoard'
import { MatchAlerts } from '../data/sport/MatchAlerts'
import { Scores } from '../data/sport/Scores'
import { SportTile } from '../data/sport/SportTile'
import { EventState, MomentKind, Sport } from '../data/sport/Model'
import { Activity } from '../kit/activity'
import { AnimatedVisibility } from '../kit/anim'
import { firstOrNull } from '../kit/collections'
import { Lines } from '../kit/Lines'
import { MutableStateFlow } from '../kit/flow'
import { LONG_PRESS_MS, focusEngine } from '../kit/focus/engine'
import type { FocusRequester } from '../kit/focus/engine'
import { FocusGroup, Focusable, useFocusRequester } from '../kit/focus/react'
import { useFlow, useLaunched, useProduce } from '../kit/hooks'
import { useTextBox } from '../kit/text'
import { preloadEmoji, withEmoji } from '../kit/Emoji'
import { Image } from '../kit/Image'
import { Key, digitOf, type KeyEvent } from '../kit/keys'
import { LazyColumn } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { orDefault, orNull, type Scope } from '../kit/scope'
import { px } from '../kit/stage'
import { VerticalScroll } from '../kit/scroll'
import { substringBefore } from '../kit/strings'
import { platform } from '../platform'
import { playerMouse } from './mouse'
import { AlertPanel, AlertPanelHost } from '../ui/AlertPanel'
import { ALERT_LINE_MS, AlertBell, alertText } from '../ui/Alerts'
import { AlertCard, AlertLine } from '../ui/AlertCard'
import { cameraIcon, cameraTitle, CamerasPanel, DriverPhoto, spotLine } from '../ui/Cameras'
import { ChoiceRow, IconAction, MainButton, PanelHeader, PanelSection, Tile, floatingPanel, floatingPanelFocus, useContainer } from '../ui/Components'
import { useFinished } from '../ui/Finished'
import { GuideImage } from '../ui/GuideImage'
import { languageName, languageNames, languageOnly, scoreLine, useScoreShown } from '../ui/LiveHome'
import { MatchPanel, momentText } from '../ui/MatchStats'
import { RacePanel } from '../ui/RacePanel'
import { TournamentPanel } from '../ui/TournamentPanel'
import { MomentsPanel } from '../ui/Moments'
import { LiveSearchPanel } from '../ui/LiveSearch'
import { NotificationsPanel } from '../ui/Notifications'
import { AfterLine, LogoPicture, PictureHeader } from '../ui/Popup'
import popup from '../ui/Popup.module.css'
import { ProgrammePage } from '../ui/ProgrammePage'
import { SymIcon, type Sym } from '../ui/Sym'
import { t } from '../ui/Texts'
import { ClipFetch, ClipTries } from './ClipFetch'
import { GROUP_ALL, GROUP_FAVORITES, PictureSize, type Clip, type LiveState } from './LiveSession'
import { Playback, clock, keepScreenOnWhilePlaying } from './Playback'
import { Spinner } from './PlayerActivity'
import { Replays } from './Replays'
import { Subtitles } from './Subtitles'
import { Timeline, TimelineUi, dayTime, hm } from './Timeline'
import { WatchingElsewhere } from './WatchingElsewhere'
import type { Engine, PictureMode } from './engine/Engine'
import { VideoSurface } from './engine/VideoSurface'
import css from './LiveActivity.module.css'

/** The red of "LIVE", a live match's clock and a red card. */
export const LiveRed = '#E5484D'

export function LiveBadge(p: { className?: string }): JSX.Element {
  const text = t('live_badge')
  const box = useTextBox([text, p.className])
  return <span ref={box} className={'text-labelMedium ' + css.liveBadge + (p.className ? ' ' + p.className : '')}>{text}</span>
}

export function Tag(p: { text: string; className?: string }): JSX.Element {
  const box = useTextBox([p.text, p.className])
  return <span ref={box} className={'text-labelMedium ' + css.tag + (p.className ? ' ' + p.className : '')}>{p.text}</span>
}

/** How far into the programme it is, as a thin bar. */
export function ProgressLine(p: { p: ProgrammeEntity; className?: string }): JSX.Element {
  const f = Math.min(1, Math.max(0, (Date.now() - p.p.start) / Math.max(p.p.stop - p.p.start, 1)))
  return (
    <div className={css.progress + (p.className ? ' ' + p.className : '')}>
      <div className={css.progressDone} style={{ width: f * 100 + '%' }} />
    </div>
  )
}

/** What the live player is opened with: the extras of Playback.live(), liveMoment() and liveReplay(). */
export interface LiveIntent {
  /** CHANNEL: the channel to open on; without, the one watched last. */
  channel?: number | null
  /** PANEL: a panel to open straight away (see Playback's PANEL_ constants). */
  panel?: string | null
  /** EVENT and MOMENT: a goal or card of a match, played again at once. */
  event?: string | null
  moment?: string | null
  /** REPLAY_START: a programme that already aired, from the channel's archive (when it began). */
  replayStart?: number
}

type PanelName = 'NONE' | 'CHANNELS' | 'SETTINGS' | 'INFO' | 'GUIDE' | 'MATCH' | 'MOMENTS' | 'SEARCH' | 'NOTICES' | 'CAMERAS' | 'OTHERS'

/** What is over the picture right now. Only one of the panels is open at a time. */
export class LivePanel extends KEnum<PanelName> {
  static readonly NONE = new LivePanel('NONE', 0)
  static readonly CHANNELS = new LivePanel('CHANNELS', 1)
  static readonly SETTINGS = new LivePanel('SETTINGS', 2)
  static readonly INFO = new LivePanel('INFO', 3)
  static readonly GUIDE = new LivePanel('GUIDE', 4)
  static readonly MATCH = new LivePanel('MATCH', 5)
  static readonly MOMENTS = new LivePanel('MOMENTS', 6)
  static readonly SEARCH = new LivePanel('SEARCH', 7)
  static readonly NOTICES = new LivePanel('NOTICES', 8)
  static readonly CAMERAS = new LivePanel('CAMERAS', 9)
  static readonly OTHERS = new LivePanel('OTHERS', 10)
}

type PageName = 'MAIN' | 'VERSION' | 'SOUND' | 'SUBTITLES' | 'SIZE' | 'SLEEP'

/** The settings panel's pages: its main list, and the list each line opens. */
export class SettingsPage extends KEnum<PageName> {
  static readonly MAIN = new SettingsPage('MAIN', 0)
  static readonly VERSION = new SettingsPage('VERSION', 1)
  static readonly SOUND = new SettingsPage('SOUND', 2)
  static readonly SUBTITLES = new SettingsPage('SUBTITLES', 3)
  static readonly SIZE = new SettingsPage('SIZE', 4)
  static readonly SLEEP = new SettingsPage('SLEEP', 5)
}

let nextId = 1

/**
 * One clip: what it is ("⚽ 23' Pavlidis · AZ – Sturm Graz") and where it plays from. Android has a file
 * here; a TV plays the catch-up address [url] from [from] to [to] (ms into it).
 */
export class ClipItem {
  constructor(readonly label: string, readonly url: string, readonly from: number, readonly to: number) {}
}

/** Clips played one after the other in a window over the programme ([ClipSize]) or full screen. */
export class ClipShow {
  constructor(readonly items: ClipItem[], readonly id: number = nextId++) {}
}

/** A short line top right ("⚽ 23' Pavlidis · added to Moments"); OK while it shows does [action]. */
/** [alert]: a match alert, which has a card or a small line of its own. */
export class LiveNote {
  constructor(readonly title: string, readonly text: string, readonly action: (() => void) | null, readonly alert: MatchAlerts.Alert | null = null, readonly id: number = nextId++) {}
}

/** Moments saved for the break: at half time of the match being watched, or when the programme ends ([until]). */
export class BreakQueue {
  constructor(
    readonly moments: LiveSport.MatchMoment[],
    readonly halfTime: boolean,
    readonly until: number,
    readonly offered: boolean = false,
    /** The show it waits for ("ESPN Classics"): its end is the break. */
    readonly show: string = '',
    /** Kept in the second half: offered at full time, not at the half time already past. */
    readonly fullTime: boolean = false,
  ) {}

  copy(change: { offered?: boolean }): BreakQueue {
    return new BreakQueue(this.moments, this.halfTime, this.until, change.offered ?? this.offered, this.show, this.fullTime)
  }
}

export class ClipSize extends KEnum<'SMALL' | 'BIG' | 'FULL'> {
  static readonly SMALL = new ClipSize('SMALL', 0, 0.4)
  static readonly BIG = new ClipSize('BIG', 1, 0.6)
  static readonly FULL = new ClipSize('FULL', 2, 1)
  private constructor(name: 'SMALL' | 'BIG' | 'FULL', ordinal: number, readonly width: number) {
    super(name, ordinal)
  }
}

export class LiveScreenUi {
  readonly note = new MutableStateFlow<LiveNote | null>(null)
  /** Goals and cards of the matches on the viewer's channels with catch-up, newest match first. */
  readonly moments = new MutableStateFlow<LiveSport.MatchMoment[]>([])
  readonly queue = new MutableStateFlow<BreakQueue | null>(null)
  readonly clipShow = new MutableStateFlow<ClipShow | null>(null)
  readonly clipSize = new MutableStateFlow<ClipSize>(ClipSize.FULL)
  /** The clip's player while one plays, and the clip in it: Left and Right skip in it. */
  clipPlayer: Engine | null = null
  clipItem: ClipItem | null = null
  /** The clip being fetched ("⚽ 23' Pavlidis"), while the programme waits. */
  readonly clipLoading = new MutableStateFlow<string | null>(null)
  readonly panel = new MutableStateFlow<LivePanel>(LivePanel.NONE)
  readonly page = new MutableStateFlow<SettingsPage>(SettingsPage.MAIN)
  readonly banner = new MutableStateFlow(false)
  /** The playback bar (the film player's): while paused, and a few seconds after a key. */
  readonly bar = new MutableStateFlow(false)
  readonly digits = new MutableStateFlow('')
  /** A programme whose actions are open (Watch later, Remind me, Follow). */
  readonly actions = new MutableStateFlow<[LiveChannel, ProgrammeEntity] | null>(null)
  readonly grid = new TimelineUi()
  /** A key this app does not know, last pressed: shown in the info panel, to find out what a remote sends. */
  readonly unknownKey = new MutableStateFlow<string | null>(null)
  /** The match, race or tournament on the channel being watched: the settings offer its other channels. */
  readonly event = new MutableStateFlow<LiveSport.Match | null>(null)
  /** The match on the channel being watched, also before kick-off (its line-ups come in then): its stats are a button in the bar. */
  readonly match = new MutableStateFlow<LiveSport.Match | null>(null)
  /** The cameras of the race on the channel being watched (drivers, track map): a button in the bar. */
  readonly cameras = new MutableStateFlow<CameraSet<LiveChannel> | null>(null)
  /** Where that race and the championship stand. */
  readonly race = new MutableStateFlow<RaceBoard | null>(null)
  /** The darts or tennis tournament or the fight night on the channel being watched: its schedule and results are a button in the bar. */
  readonly tournament = new MutableStateFlow<LiveSport.Match | null>(null)
  /** What is on is a match shown again (its programme's start): said in the banner and the bar. */
  readonly repeatAt = new MutableStateFlow<number | null>(null)
}

/** ui/LiveHome.kt's `Airing.programme()`: the guide's own form of a programme from the Live TV page. */
export function programmeOf(a: Airing): ProgrammeEntity {
  return {
    channelId: a.channelId,
    start: a.start,
    stop: a.stop,
    title: a.title,
    description: a.description,
    subtitle: a.subtitle,
    categories: a.categories,
    genres: a.genres,
    episode: a.episode,
    image: a.image,
    year: a.year,
    source: 0,
  }
}

/** Keys the system handles itself: not reported as unknown. */
const passOn: ReadonlySet<Key> = new Set([Key.SEARCH, Key.EXIT])

/** Whether OK is held long enough to be a long press: Android's second repeat, or the kit's long press. */
/** [m] once it has begun. */
const begun = (m: LiveSport.Match | null): LiveSport.Match | null => (m !== null && m.event.state !== EventState.PRE ? m : null)

/** [m] when there are numbers to show for it. */
const withStats = (m: LiveSport.Match | null): LiveSport.Match | null => (m !== null && LiveSport.hasStats(m.event) ? m : null)

/** How long the cameras wait for the guide of a channel just opened, to know what is on. */
const GUIDE_WAIT_MS = 1_500

const OK_LONG_MS = LONG_PRESS_MS + 100

/**
 * Live TV full screen. OK opens the channel list, holding OK (or Menu) the settings; Info, Guide, the
 * channel keys, the numbers, the colour keys and the media keys do what they say. Back closes what is
 * open, goes back to live after a pause, and then returns to the Live TV page, which keeps playing the
 * channel in its big picture: the stream is not opened again ([LiveSession]).
 */
export class LiveActivity extends Activity<LiveIntent> {
  readonly c = App.container
  readonly session = this.c.liveSession
  get s(): LiveState {
    return this.session.state
  }
  readonly ui = new LiveScreenUi()
  private bannerJob: Scope | null = null
  private barJob: Scope | null = null
  private digitJob: Scope | null = null
  /** OK is down: a short press opens the playback bar, a long one the settings. */
  private okDown = false
  private okLong = false
  /** OK went down in the guide: only then is its release for the guide (not that of the button that opened it). */
  private gridOk = false
  private okTimer: ReturnType<typeof setTimeout> | null = null
  /** The line's one stream is given up for a clip: it comes back when the clip closes. */
  private clipHeld = false

  override onCreate(): void {
    const player = this.session.player
    player.volume = 1
    // The goal and card pictures of the sport parts, in the cache before a note or a moment shows them.
    preloadEmoji(['⚽', '🟨', '🟥'])
    keepScreenOnWhilePlaying(this, player)
    this.setContent(() => <LiveScreen a={this} />)
    const wanted = this.intent.channel ? this.intent.channel : null
    this.session.attach(this)
    const replayAt = this.intent.replayStart ?? 0
    const s = this.s
    this.lifecycleScope.launch(async (sc) => {
      await sc.guard(this.session.start(wanted))
      // Opened to watch a programme that already aired, from the archive.
      const ch = s.current.value
      let p: ProgrammeEntity | null = null
      if (replayAt > 0 && ch !== null) {
        const l = await sc.guard(this.session.schedule(ch, 4, replayAt - 1))
        p = firstOrNull(l, (it) => it.start === replayAt) ?? firstOrNull(l, (it) => replayAt >= it.start && replayAt < it.stop)
      }
      if (ch !== null && p !== null) {
        this.session.replay(ch, p)
        this.showBar()
      } else this.showBanner()
      // Opened from a goal's notification: that goal again, at once.
      const ev = this.intent.event
      const mk = this.intent.moment
      if (ev && mk && !(await sc.guard(this.replayMoment(ev, mk, s.current.value)))) this.note(new LiveNote(t('no_clip'), '', null))
      // Opened from the Live TV page's "TV guide" or "All channels".
      switch (this.intent.panel) {
        case 'guide':
          this.open(LivePanel.GUIDE)
          break
        case 'channels':
          this.open(LivePanel.CHANNELS)
          break
      }
    })
    this.lifecycleScope.launch(async (sc) => {
      for (;;) {
        await sc.delay(1000)
        // The sleep timer ran out: stop and leave the app, so the TV can go to sleep by itself.
        if (this.c.sleep.due()) platform.exit()
        const ui = this.ui
        // Paused, the bar is there, also after a panel closes. Playing it stays away until a key, behind live too.
        if (ui.clipShow.value === null && s.paused.value && !ui.bar.value && ui.panel.value === LivePanel.NONE) this.showBar()
      }
    })
  }

  override onStart(): void {
    this.session.attach(this)
  }

  override onStop(): void {
    this.closeClip()
    if (this.isFinishing) this.session.notHere()
    this.session.detach(this)
  }

  override onDestroy(): void {
    if (this.okTimer !== null) clearTimeout(this.okTimer)
  }

  /** "⚽ 23' Pavlidis", with the match when it is not the one on this channel. */
  momentLabel(mm: LiveSport.MatchMoment): string {
    const text = momentText(mm.moment)
    if (mm.channel.family === this.s.current.value?.family) return text
    const e = mm.match.event
    return `${text} · ${e.home?.shortName ?? ''} ${e.home?.score ?? 0}–${e.away?.score ?? 0} ${e.away?.shortName ?? ''}`
  }

  private noteJob: Scope | null = null

  /** A note for [ms]; a newer one takes its place. */
  note(n: LiveNote, ms: number = 8_000): void {
    this.ui.note.value = n
    this.noteJob?.cancel()
    this.noteJob = this.lifecycleScope.launch(async (s) => {
      await s.delay(ms)
      if (this.ui.note.value?.id === n.id) this.ui.note.value = null
    })
  }

  /** Keeps [mm] for the break (again: takes it out). Offered at half time of the match on, else when the programme ends. */
  saveForBreak(mm: LiveSport.MatchMoment): void {
    const ui = this.ui
    const s = this.s
    const q = ui.queue.value
    const l = q?.moments ?? []
    const list = l.some((it) => it.key === mm.key) ? l.filter((it) => it.key !== mm.key) : l.concat([mm])
    const match = begun(ui.match.value)
    const now = s.programmes.value[0]
    ui.queue.value =
      list.length === 0
        ? null
        : new BreakQueue(
            list,
            q?.halfTime ?? match?.event.sport === Sport.SOCCER,
            q?.until ?? now?.stop ?? Date.now() + 45 * 60_000,
            false,
            q?.show ?? now?.title ?? '',
            q?.fullTime ?? match?.event.secondHalf === true,
          )
  }

  private clipJob: Scope | null = null

  /**
   * Goals or cards, from catch-up, played one after the other over the programme. Only ever on request.
   * On a line with one stream the programme stops while they play, then goes on where it was. (Android
   * fetches them to the box first; see the top of this file.)
   */
  watchClips(list: LiveSport.MatchMoment[]): void {
    if (list.length === 0) return
    this.closeClip()
    const c = this.c
    const ui = this.ui
    const session = this.session
    this.clipJob = this.lifecycleScope.launch(async (s) => {
      ui.clipLoading.value = list.length === 1 ? this.momentLabel(list[0] as LiveSport.MatchMoment) : t('n_moments', list.length)
      // The clock times first (from ESPN), while the programme still plays.
      const times: Array<[LiveSport.MatchMoment, number]> = []
      for (const mm of list) {
        const at = await s.guard(orNull(() => c.sport.timeOf(mm)))
        if (at !== null) times.push([mm, at])
      }
      // A goal just scored is not in catch-up yet (the TV shows it later than it fell): wait for it,
      // up to a few minutes, with "Fetching" on screen; the programme plays on meanwhile.
      const ready = times.reduce((m, it) => Math.max(m, session.clipReadyAt(it[1])), 0)
      const wait = ready - Date.now()
      if (wait >= 1 && wait <= 4 * 60_000) await s.delay(wait)
      const wanted: Array<[LiveSport.MatchMoment, Awaited<ReturnType<typeof session.clipSources>>]> = []
      for (const [mm, at] of times) {
        const sources = await s.guard(session.clipSources(at, mm.channel))
        if (sources.length > 0) wanted.push([mm, sources])
      }
      if (wanted.length === 0) {
        ui.clipLoading.value = null
        this.note(new LiveNote(t('no_clip'), this.momentLabel(list[0] as LiveSport.MatchMoment), null))
        return
      }
      const spare = c.prefs.account.value.maxConnections > 1
      if (!spare) {
        session.hold()
        this.clipHeld = true
      }
      const tries = new ClipTries()
      const items: ClipItem[] = []
      for (const [mm, sources] of wanted) {
        let play: { url: string; from: number; to: number } | null = null
        const ok = await s.guard(
          tries.first(sources, async (src) => {
            const got = await orNull(() => ClipFetch.resolve(c.http, src.url, src.from, src.to, s))
            if (got === null) {
              // eslint-disable-next-line no-console
              console.warn(`clip: no catch-up from copy ${src.copy}`)
              return false
            }
            play = got
            return true
          }),
        )
        const got = play as { url: string; from: number; to: number } | null
        if (ok && got !== null) items.push(new ClipItem(this.momentLabel(mm), got.url, got.from, got.to))
      }
      ui.clipLoading.value = null
      if (items.length > 0) {
        // One picture at a time: the clip takes the whole screen and the box's video decoder.
        ui.clipSize.value = ClipSize.FULL
        if (spare) {
          session.picture(false)
          session.mute(true)
        }
        ui.clipShow.value = new ClipShow(items)
      } else {
        if (this.clipHeld) {
          this.clipHeld = false
          session.release()
        }
        this.note(new LiveNote(t('no_clip'), this.momentLabel((wanted[0] as [LiveSport.MatchMoment, unknown])[0]), null))
      }
    })
  }

  /** A goal or card of a match again, as a clip (from a notification). False when it is not to be found. */
  async replayMoment(event: string, moment: string, channel: LiveChannel | null): Promise<boolean> {
    const f = await Replays.find(this.c, event, moment, channel)
    if (f instanceof Replays.Found.Moment) {
      this.watchClips([f.mm])
      return true
    }
    if (f instanceof Replays.Found.Unsure) {
      this.note(new LiveNote(t('no_clip_unsure'), f.title, null))
      return true
    }
    return false
  }

  closeClip(): void {
    const ui = this.ui
    this.clipJob?.cancel()
    this.clipJob = null
    if (ui.clipLoading.value !== null) ui.clipLoading.value = null
    const show = ui.clipShow.value
    if (show !== null) {
      ui.clipShow.value = null
      ui.clipPlayer = null
      ui.clipItem = null
      this.session.picture(true)
      this.session.mute(false)
    }
    if (this.clipHeld) {
      this.clipHeld = false
      this.session.release()
    }
  }

  showBanner(): void {
    this.ui.banner.value = true
    this.bannerJob?.cancel()
    this.bannerJob = this.lifecycleScope.launch(async (s) => {
      await s.delay(5000)
      this.ui.banner.value = false
      this.s.hint.value = null
    })
  }

  /** A computer's mouse moved over the picture (player/mouse.ts): the playback bar, as at OK. */
  pointerShows(): void {
    if (this.ui.panel.value !== LivePanel.NONE || this.ui.actions.value !== null) return
    if (!this.ui.bar.value) this.barOnPlay = true
    this.showBar()
  }

  /** A tap beside the bar on a phone (player/mouse.ts): the bar and the banner go, as at Back. */
  pointerHides(): void {
    if (this.ui.panel.value !== LivePanel.NONE || this.ui.actions.value !== null) return
    this.barJob?.cancel()
    this.ui.bar.value = false
    this.ui.banner.value = false
  }

  /** A click on the picture: pause or play, as the remote's play button does. */
  pointerClicked(): void {
    if (this.ui.panel.value !== LivePanel.NONE || this.ui.actions.value !== null) return
    this.session.togglePause()
    this.showBar()
  }

  /** The playback bar, away again a few seconds after the last key unless paused. */
  showBar(): void {
    this.ui.bar.value = true
    this.barJob?.cancel()
    this.barJob = this.lifecycleScope.launch(async (s) => {
      await s.delay(6000)
      while (this.s.paused.value) await s.delay(1000)
      this.ui.bar.value = false
    })
  }

  open(panel: LivePanel, page: SettingsPage = SettingsPage.MAIN): void {
    const ui = this.ui
    ui.panel.value = panel
    ui.page.value = page
    ui.banner.value = false
    ui.bar.value = false
    if (panel === LivePanel.GUIDE) {
      const g = ui.grid
      g.show(this.s.zapGroup.value, this.s.zapList.value, this.onChannel())
      g.open(g.row.value)
      this.lifecycleScope.launch(async (sc) => {
        g.lists.value = await sc.guard(this.guideLists())
      })
    }
  }

  /** The channel you are on; with a camera of a race on screen that is the broadcast it belongs to. */
  onChannel(): string | null {
    return (this.s.broadcast.value ?? this.s.current.value)?.family ?? null
  }

  /** Every list there is something in, as in the list of channels. */
  private async guideLists(): Promise<Array<[string, string]>> {
    const s = this.s
    const favorites: Array<[string, string]> = s.favorites.value.size === 0 && s.zapGroup.value !== GROUP_FAVORITES ? [] : [[GROUP_FAVORITES, t('favorites')]]
    const groups = (await this.c.live.snapshot()).groups.map((it): [string, string] => [it.id, it.name])
    return favorites.concat(groups, [[GROUP_ALL, t('all_channels')]])
  }

  private listJob: Scope | null = null

  /** Another list of channels in the guide. Up and Down while watching follow it once a channel is chosen there. */
  guideList(id: string): void {
    const g = this.ui.grid
    g.list.value = id
    this.listJob?.cancel()
    this.listJob = this.lifecycleScope.launch(async (sc) => {
      const channels = await sc.guard(this.session.channelsOf(id))
      g.show(id, channels, this.onChannel())
    })
  }

  /** A channel was chosen in the guide: Up and Down go through the list it was chosen from. */
  zapAsGuide(): void {
    if (this.ui.panel.value !== LivePanel.GUIDE) return
    this.s.zapGroup.value = this.ui.grid.listShown
    this.s.zapList.value = this.ui.grid.channels.value
  }

  close(): void {
    this.ui.panel.value = LivePanel.NONE
    this.ui.page.value = SettingsPage.MAIN
  }

  zap(delta: number): void {
    const s = this.s
    const list = s.zapList.value
    if (list.length === 0) return
    // On a camera of a race the channel is still the broadcast it belongs to.
    const on = (s.broadcast.value ?? s.current.value)?.family
    const i = list.findIndex((it) => it.family === on)
    this.session.tune(list[((((i < 0 ? 0 : i + delta) % list.length) + list.length) % list.length) as number] as LiveChannel)
    this.showBanner()
  }

  /** The other channels with what is on this one, the ones that only may have it last. A race has its cameras for that. */
  others(): LiveSport.Version[] {
    if (this.ui.cameras.value !== null) return []
    const family = this.session.state.current.value?.family ?? null
    return (this.ui.event.value?.channelsNow(family) ?? []).filter((it) => it.channel.family !== family)
  }

  /** The versions of this channel with another commentary: the same picture, in another language. */
  commentary(): ChannelVersion[] {
    const s = this.session.state
    return this.ui.cameras.value !== null || s.versions.value.length < 2 ? [] : ChannelVersion.otherLanguages(s.versions.value, s.version.value)
  }

  /** Asks the provider once more for the channel it refused. */
  again(): void {
    this.close()
    this.ui.bar.value = false
    this.session.tryAgain()
  }

  /** Shows a camera of the race in place of the broadcast; [ch] can be a broadcast itself, the same one or another. */
  camera(ch: LiveChannel, immediate: boolean = true): void {
    const main = this.ui.cameras.value?.broadcast ?? null
    this.session.tune(ch, immediate, null, (this.ui.cameras.value?.feeds ?? []).some((it) => it.family === ch.family) ? null : main)
  }

  camerasSaid = false

  /** The next camera ([delta] -1: the one before), round and round, the broadcast included. */
  private nextCamera(delta: number): void {
    const list = this.ui.cameras.value?.all ?? []
    if (list.length === 0) return
    const i = list.findIndex((it) => it.family === this.s.current.value?.family)
    this.camera(list[((((i < 0 ? 0 : i + delta) % list.length) + list.length) % list.length) as number] as LiveChannel, false)
    this.showBanner()
  }

  pick(group: string, list: LiveChannel[], ch: LiveChannel): void {
    const s = this.s
    s.zapGroup.value = group
    s.zapList.value = list
    this.close()
    if (ch.family !== s.current.value?.family || s.replay.value !== null || s.behind.value) this.session.tune(ch, true)
    this.showBanner()
  }

  digit(d: number): void {
    const ui = this.ui
    const s = this.s
    ui.digits.value = (ui.digits.value + d).slice(-4)
    this.digitJob?.cancel()
    this.digitJob = this.lifecycleScope.launch(async (sc) => {
      await sc.delay(1400)
      const n = /^\d+$/.test(ui.digits.value) ? Number(ui.digits.value) : null
      ui.digits.value = ''
      // The number on the channel (its place in the full list), whatever list is being zapped.
      const all = await sc.guard(this.session.channelsOf(GROUP_ALL))
      const ch = firstOrNull(all, (it) => it.number === n)
      if (ch === null) return
      if (!s.zapList.value.some((it) => it.family === ch.family)) {
        s.zapGroup.value = GROUP_ALL
        s.zapList.value = all
      }
      this.session.tune(ch, true)
      this.showBanner()
    })
  }

  toggleFavorite(ch: LiveChannel | null = this.s.current.value): void {
    if (ch === null) return
    this.lifecycleScope.launch(() => this.c.library.toggleFavorite(ch.copies))
  }

  /** OK on a programme in the guide: watch it now, from the start, or see what can be done with it. */
  guideOk(): void {
    const g = this.ui.grid
    const s = this.s
    const channels = g.channels.value
    const ch = channels[g.row.value]
    if (ch === undefined) return
    const p = g.selected(channels)
    const now = Date.now()
    if (p === null || (p.start <= now && p.stop > now)) {
      this.zapAsGuide()
      this.close()
      if (ch.family !== s.current.value?.family || s.replay.value !== null || s.behind.value) this.session.tune(ch, true)
      this.showBanner()
    } else this.ui.actions.value = [ch, p]
  }

  watchHere(): void {
    this.session.watchHere()
  }

  /** Whether the playback bar's Play button has the remote (then Left and Right skip). */
  barOnPlay = true

  override dispatchKeyEvent(event: KeyEvent): boolean {
    const ui = this.ui
    const s = this.s
    const session = this.session
    const code = event.key
    const ok = code === Key.DPAD_CENTER
    const down = event.action === 'down'
    const panel = ui.panel.value
    const actions = ui.actions.value
    const bar = ui.bar.value
    const clipShow = ui.clipShow.value
    // The stream is on another device: the question has the remote.
    if (s.elsewhere.value !== null) {
      if (code !== Key.BACK) return super.dispatchKeyEvent(event)
      if (down) this.finish()
      return true
    }
    // What to be told of a match and how: that panel has every key, its Back too.
    if (AlertPanel.shown.value !== null) return super.dispatchKeyEvent(event)
    // Watching with nothing open: a short OK brings up the playback bar (pause, back and forward: a Google
    // TV remote has no play key), a long one the settings. Decided on release (or once it is held), so
    // the press never lands on the first button of what it opened. Left opens the channel list.
    // A note with something to do (open Moments, watch the saved ones): OK does it, Back closes the note.
    const n = ui.note.value
    if (n !== null && n.action !== null && clipShow === null && panel === LivePanel.NONE && !bar && actions === null) {
      if (ok) {
        if (!down) {
          ui.note.value = null
          n.action()
        }
        return true
      }
      if (code === Key.BACK) {
        if (down) ui.note.value = null
        return true
      }
    }
    // A clip playing: Left and Right 10 seconds back and on (the moment may fall a little earlier or later
    // than the clip expects), OK pause, Back or Down the programme again.
    if (clipShow !== null && panel === LivePanel.NONE && !bar && actions === null) {
      const cp = ui.clipPlayer
      const item = ui.clipItem
      if (ok) {
        if (!down && cp !== null) cp.playWhenReady = !cp.playWhenReady
        return true
      }
      if (code === Key.BACK && !down) return true
      if (down) {
        switch (code) {
          case Key.BACK:
          case Key.DPAD_DOWN:
            this.closeClip()
            return true
          case Key.DPAD_LEFT:
          case Key.MEDIA_REWIND:
            if (cp !== null) cp.seekTo(Math.max(cp.currentPosition - 10_000, item?.from ?? 0))
            return true
          case Key.DPAD_RIGHT:
          case Key.MEDIA_FAST_FORWARD:
            if (cp !== null) {
              const end = item !== null && item.to > 0 ? item.to : cp.duration
              if (end > 0 && cp.currentPosition + 10_000 >= end) this.closeClip()
              else cp.seekTo(cp.currentPosition + 10_000)
            }
            return true
          case Key.DPAD_UP:
            return true
        }
      }
    }
    if (ok && panel === LivePanel.NONE && !bar && actions === null) {
      if (down) {
        if (event.repeatCount === 0) {
          this.okDown = true
          this.okLong = false
          if (this.okTimer !== null) clearTimeout(this.okTimer)
          this.okTimer = setTimeout(() => {
            this.okTimer = null
            this.okHeld()
          }, OK_LONG_MS)
        } else if (event.repeatCount >= 2) this.okHeld()
      } else {
        if (this.okTimer !== null) clearTimeout(this.okTimer)
        this.okTimer = null
        if (this.okDown && !this.okLong) {
          this.barOnPlay = true
          this.showBar()
        }
        this.okDown = false
      }
      return true
    }
    // In the guide too: a short OK is the programme, a long one goes to the strip of days.
    if (ok && panel === LivePanel.GUIDE && actions === null && !this.okDown) {
      if (down) {
        if (event.repeatCount === 0) {
          this.gridOk = true
          this.okLong = false
          if (this.okTimer !== null) clearTimeout(this.okTimer)
          this.okTimer = setTimeout(() => {
            this.okTimer = null
            this.gridHeld()
          }, OK_LONG_MS)
        } else if (event.repeatCount >= 2) this.gridHeld()
      } else {
        if (this.okTimer !== null) clearTimeout(this.okTimer)
        this.okTimer = null
        if (this.gridOk && !this.okLong) {
          if (ui.grid.onDays.value) ui.grid.leaveStrips()
          else this.guideOk()
        }
        this.gridOk = false
      }
      return true
    }
    // The OK that opened a panel is still held: its repeats and release are not for the panel.
    if (ok && this.okDown) {
      if (!down) {
        this.okDown = false
        if (this.okTimer !== null) clearTimeout(this.okTimer)
        this.okTimer = null
      }
      return true
    }
    // Back acts on the press here, as Android's dispatchKeyEvent does; its release is nobody's.
    if (code === Key.BACK && !down) return true
    if (!down) return super.dispatchKeyEvent(event)

    if (actions !== null) {
      if (code === Key.BACK) {
        ui.actions.value = null
        return true
      }
      return super.dispatchKeyEvent(event)
    }
    // Keys that do the same wherever you are.
    switch (code) {
      case Key.INFO:
        if (panel === LivePanel.INFO) this.close()
        else this.open(LivePanel.INFO)
        return true
      case Key.GUIDE:
        if (panel === LivePanel.GUIDE) this.close()
        else this.open(LivePanel.GUIDE)
        return true
      case Key.SEARCH:
        if (panel !== LivePanel.SEARCH) this.open(LivePanel.SEARCH)
        return true
      case Key.MENU:
        if (panel === LivePanel.SETTINGS) this.close()
        else this.open(LivePanel.SETTINGS)
        return true
      case Key.CAPTIONS:
        session.toggleSubtitles()
        this.showBanner()
        return true
      case Key.MEDIA_AUDIO_TRACK:
        session.nextAudio()
        s.hint.value = firstOrNull(s.audio.value, (it) => it.selected)?.label ?? null
        this.showBanner()
        return true
      case Key.PROG_RED:
        this.toggleFavorite()
        this.showBanner()
        return true
      case Key.PROG_GREEN:
        this.open(LivePanel.SETTINGS, SettingsPage.VERSION)
        return true
      case Key.PROG_YELLOW:
        this.open(LivePanel.SETTINGS, SettingsPage.SOUND)
        return true
      case Key.PROG_BLUE:
        this.open(LivePanel.SETTINGS, SettingsPage.SIZE)
        return true
      case Key.LAST_CHANNEL: {
        const prev = s.previous.value
        if (prev !== null) {
          session.tune(prev, true)
          this.showBanner()
        }
        return true
      }
      case Key.MEDIA_STOP:
        this.finish()
        return true
    }
    if (panel === LivePanel.GUIDE) {
      const g = ui.grid
      const list = g.channels.value
      if (g.onLists.value) {
        switch (code) {
          case Key.DPAD_LEFT:
          case Key.MEDIA_PREVIOUS:
          case Key.DPAD_RIGHT:
          case Key.MEDIA_NEXT: {
            const id = g.nextList(code === Key.DPAD_LEFT || code === Key.MEDIA_PREVIOUS ? -1 : 1)
            if (id !== null) this.guideList(id)
            return true
          }
          case Key.DPAD_UP:
            g.onLists.value = false
            return true
        }
      }
      if (g.onDays.value) {
        switch (code) {
          case Key.DPAD_LEFT:
          case Key.MEDIA_PREVIOUS:
            g.pickDay(g.dayShown() - 1)
            return true
          case Key.DPAD_RIGHT:
          case Key.MEDIA_NEXT:
            g.pickDay(g.dayShown() + 1)
            return true
          case Key.DPAD_UP:
          case Key.BACK:
            g.leaveStrips()
            return true
          case Key.DPAD_DOWN:
            g.toLists()
            return true
          case Key.CHANNEL_UP:
          case Key.CHANNEL_DOWN:
            g.leaveStrips()
        }
      }
      switch (code) {
        case Key.DPAD_UP:
          g.move(list, 0, -1)
          break
        case Key.DPAD_DOWN:
          if (g.row.value < list.length - 1) g.move(list, 0, 1)
          else g.onDays.value = true
          break
        case Key.CHANNEL_UP:
          g.move(list, 0, 6)
          break
        case Key.CHANNEL_DOWN:
          g.move(list, 0, -6)
          break
        case Key.DPAD_LEFT:
        case Key.MEDIA_REWIND:
          g.move(list, -1, 0)
          break
        case Key.DPAD_RIGHT:
        case Key.MEDIA_FAST_FORWARD:
          g.move(list, 1, 0)
          break
        case Key.MEDIA_NEXT:
          g.day(list, 1)
          break
        case Key.MEDIA_PREVIOUS:
          g.day(list, -1)
          break
        case Key.BACK:
          this.close()
          break
        default:
          return super.dispatchKeyEvent(event)
      }
      return true
    }
    if (panel !== LivePanel.NONE) {
      if (code === Key.BACK) {
        if (panel === LivePanel.SETTINGS && ui.page.value !== SettingsPage.MAIN) ui.page.value = SettingsPage.MAIN
        else this.close()
        return true
      }
      return super.dispatchKeyEvent(event)
    }
    const shifted = s.replay.value !== null || s.behind.value
    // The playback bar is up: its buttons take OK and the arrows; Left and Right on Play skip.
    if (bar) {
      switch (code) {
        case Key.BACK:
          // On a phone a tap puts the bar away, and Back (its gesture) leaves live TV, unless it first
          // brings a programme that was paused or replayed back to live, as on the TV.
          if (!shifted && focusEngine.mouse === 'touch') {
            this.finish()
            return true
          }
          ui.bar.value = false
          // Playing behind live it only puts the bar away, as in a film; the next Back goes to live.
          if (shifted && (s.paused.value || focusEngine.mouse === 'touch')) {
            session.goLive()
            this.showBanner()
          }
          return true
        case Key.MEDIA_PLAY_PAUSE:
        case Key.MEDIA_PLAY:
        case Key.MEDIA_PAUSE:
          if (event.repeatCount === 0) session.togglePause()
          this.showBar()
          return true
        case Key.MEDIA_REWIND:
          session.skip(-30_000)
          this.showBar()
          return true
        case Key.MEDIA_FAST_FORWARD:
          session.skip(30_000)
          this.showBar()
          return true
        case Key.DPAD_LEFT:
          if (this.barOnPlay) {
            session.skip(-30_000)
            this.showBar()
            return true
          }
          break
        case Key.DPAD_RIGHT:
          if (this.barOnPlay) {
            session.skip(30_000)
            this.showBar()
            return true
          }
          break
        // Up and down still zap while watching live; behind live they would lose your place.
        case Key.CHANNEL_UP:
        case Key.CHANNEL_DOWN:
          if (shifted) return true
          ui.bar.value = false
          break
      }
      this.showBar()
      return super.dispatchKeyEvent(event)
    }
    const d = digitOf(code)
    switch (code) {
      case Key.MEDIA_PLAY_PAUSE:
      case Key.MEDIA_PAUSE:
        if (event.repeatCount === 0) {
          session.togglePause()
          this.showBar()
        }
        break
      case Key.MEDIA_PLAY:
        if (s.paused.value) session.resume()
        if (shifted) this.showBar()
        break
      case Key.MEDIA_REWIND:
        session.skip(-30_000)
        this.showBar()
        break
      case Key.MEDIA_FAST_FORWARD:
        if (shifted) {
          session.skip(30_000)
          this.showBar()
        }
        break
      // Arrows follow the channel list: down is the next channel (1 -> 2), up the previous one.
      // On a camera of a race they go from camera to camera; the channel keys still change the channel.
      case Key.DPAD_DOWN:
      case Key.MEDIA_NEXT:
        if (!shifted) {
          if (s.broadcast.value !== null) this.nextCamera(1)
          else this.zap(1)
        }
        break
      case Key.DPAD_UP:
      case Key.MEDIA_PREVIOUS:
        if (!shifted) {
          if (s.broadcast.value !== null) this.nextCamera(-1)
          else this.zap(-1)
        }
        break
      case Key.CHANNEL_UP:
        if (!shifted) this.zap(1)
        break
      case Key.CHANNEL_DOWN:
        if (!shifted) this.zap(-1)
        break
      case Key.DPAD_LEFT:
        if (shifted) {
          session.skip(-30_000)
          this.showBar()
        } else this.open(LivePanel.CHANNELS)
        break
      case Key.DPAD_RIGHT:
        if (shifted) {
          session.skip(30_000)
          this.showBar()
        } else this.open(LivePanel.GUIDE)
        break
      case Key.BACK:
        if (shifted) {
          session.goLive()
          this.showBanner()
        } else if (s.broadcast.value !== null) {
          session.tune(s.broadcast.value, true)
          this.showBanner()
        } else if (ui.banner.value && focusEngine.mouse !== 'touch') ui.banner.value = false
        else this.finish()
        break
      default:
        if (d !== null) {
          this.digit(d)
          break
        }
        if (!passOn.has(code)) {
          const name = code === Key.UNKNOWN ? `${event.keyCode}` : code
          ui.unknownKey.value = name
          // eslint-disable-next-line no-console
          console.info(`live: unhandled key ${name} (${event.keyCode})`)
        }
        return super.dispatchKeyEvent(event)
    }
    return true
  }

  /** OK held in the guide: to the strip of days, or back from it. */
  private gridHeld(): void {
    if (!this.gridOk || this.okLong) return
    if (this.ui.panel.value !== LivePanel.GUIDE || this.ui.actions.value !== null) return
    this.okLong = true
    const g = this.ui.grid
    if (g.onDays.value) g.leaveStrips()
    else g.onDays.value = true
  }

  /** OK held with nothing open: the settings. */
  private okHeld(): void {
    if (!this.okDown || this.okLong) return
    if (this.ui.panel.value !== LivePanel.NONE || this.ui.bar.value || this.ui.actions.value !== null) return
    this.okLong = true
    this.open(LivePanel.SETTINGS)
  }
}

/** The engine's picture modes for each picture size (Kotlin's resize modes and fixed shapes). */
const MODES: Record<string, PictureMode> = { ORIGINAL: 'fit', WIDE: 'wide', STANDARD: 'standard', STRETCH: 'fill', ZOOM: 'zoom' }

/** The panels on the right: a note then goes on the left, the side they leave free. */
const RIGHT_PANELS: ReadonlyArray<LivePanel> = [LivePanel.SETTINGS, LivePanel.INFO, LivePanel.MATCH, LivePanel.MOMENTS, LivePanel.NOTICES, LivePanel.CAMERAS, LivePanel.OTHERS]

/** Slides in from a third of its width on the left (slideInHorizontally { -it / 3 } + fadeIn), and out again. */
const FROM_LEFT = ' ' + css.slideLeft
/** The same from the right (slideInHorizontally { it / 3 }). */
const FROM_RIGHT = ' ' + css.slideRight

function LiveScreen(p: { a: LiveActivity }): JSX.Element {
  const a = p.a
  const { ui, session } = a
  const s = session.state
  const c = useContainer()
  const player = session.player
  const current = useFlow(s.current)
  const buffering = useFlow(s.buffering)
  const started = useFlow(s.started)
  const problem = useFlow(s.problem)
  const refused = useFlow(s.refused)
  const elsewhere = useFlow(s.elsewhere)
  const clip = useFlow(s.clip)
  const size = useFlow(s.size)
  const panel = useFlow(ui.panel)
  const banner = useFlow(ui.banner)
  const bar = useFlow(ui.bar)
  const digits = useFlow(ui.digits)
  const note = useFlow(ui.note)
  const clipShow = useFlow(ui.clipShow)
  const clipSize = useFlow(ui.clipSize)
  const clipLoading = useFlow(ui.clipLoading)
  const actions = useFlow(ui.actions)
  const match = useFlow(ui.match)
  const cameras = useFlow(ui.cameras)
  const race = useFlow(ui.race)
  const tournament = useFlow(ui.tournament)
  const moments = useFlow(ui.moments)
  const queue = useFlow(ui.queue)
  const repeatAt = useFlow(ui.repeatAt)
  const zapList = useFlow(s.zapList)
  const guideChannels = useFlow(ui.grid.channels)
  const family = current?.family ?? null

  useLaunched(async (sc) => {
    // What the Live TV page knew already, at once: looking again can take a while, and until then there was no other channel to switch to.
    sc.invokeOnCancel(() => c.alerts.left())
    ui.event.value = family !== null ? c.sport.knownOn(family) : null
    ui.match.value = withStats(ui.event.value)
    // What the guide says is on: a channel named after Formula 1 shows darts too.
    for (let waited = 0; s.guideOf !== family && waited < GUIDE_WAIT_MS; waited += 100) await sc.delay(100)
    for (;;) {
      const m = family !== null ? await sc.guard(orNull(() => c.sport.onChannel(family))) : null
      ui.event.value = m
      const ch = s.current.value
      const racing = m !== null && m.event.sport === Sport.F1 ? m : null
      ui.cameras.value = ch !== null ? await sc.guard(orNull(() => c.live.cameras(ch, racing !== null, s.broadcast.value, racing !== null ? racing.versions.map((it) => it.channel) : [], SportTile.otherSport(m?.event ?? null, s.guideOf === family ? (s.passed.value ?? s.programmes.value[0] ?? null) : null)))) : null
      if (ui.cameras.value === null && ui.panel.value === LivePanel.CAMERAS) a.close()
      if (ui.panel.value === LivePanel.OTHERS && !s.refused.value && a.others().length === 0 && a.commentary().length === 0) a.close()
      // Said once, the first time there are any: OK opens them.
      if (ui.cameras.value !== null && !a.camerasSaid && s.broadcast.value === null && ui.panel.value === LivePanel.NONE && ui.note.value === null) {
        a.camerasSaid = true
        a.note(new LiveNote(t('cameras'), t('cameras_note'), () => a.open(LivePanel.CAMERAS)))
      }
      ui.match.value = withStats(m)
      c.alerts.watching(s.replay.value === null ? begun(ui.match.value)?.event ?? null : null, s.current.value)
      if (ui.cameras.value === null && racing === null) ui.race.value = null
      else {
        // The last answer stays when the scoreboard doesn't give one now.
        const board = await sc.guard(c.sport.race())
        if (board.weekend.length > 0 || board.standings !== null) ui.race.value = board
      }
      // A boxing night is from the guide: only once its card is found there is something to show.
      const tour = m?.event.tournament ?? null
      const known = tour !== null && (tour.known || (await sc.guard(c.sport.night(tour))).known)
      ui.tournament.value = known ? m : null
      if (ui.match.value === null && ui.race.value === null && ui.tournament.value === null && ui.panel.value === LivePanel.MATCH) a.close()
      const at = Date.now()
      ui.repeatAt.value = family !== null ? ((await sc.guard(orNull(() => c.sport.repeatOn(family, at, at + 1))))?.start ?? null) : null
      await sc.delay(c.sport.settled ? 60_000 : 10_000)
    }
  }, [family])
  // Refused by the provider: straight to where else it can be seen. A moment later, as opening the channel again clears it.
  useLaunched(async (sc) => {
    if (!refused) return
    await sc.delay(400)
    if (ui.panel.value === LivePanel.NONE && ui.actions.value === null && ui.clipShow.value === null) a.open(LivePanel.OTHERS)
  }, [refused])
  // The Moments list, once a minute (today's scoreboard is fetched once a minute anyway). A goal or red
  // card that is new gets a short note; nothing is fetched or stopped for it.
  useLaunched(async (sc) => {
    let seen: Set<string> | null = null
    for (;;) {
      const list = await sc.guard(orDefault(ui.moments.value, () => c.sport.moments()))
      ui.moments.value = list
      const old: Set<string> | null = seen
      // A match with alerts on says so itself (below), with the score: not twice. Nor with its score hidden.
      // And only while a football match is on here: anyone watching something else did not ask for football.
      if (old !== null && begun(ui.match.value)?.event.sport === Sport.SOCCER) {
        const on = c.alerts.on.value
        const mm = firstOrNull(list, (it) => !old.has(it.key) && Scores.visible(it.match.event) && it.moment.kind !== MomentKind.YELLOW && !MatchAlerts.keysOf(it.match).some((k) => on.has(k)) && !c.alerts.followed(it.match.event))
        if (mm !== null) a.note(new LiveNote(a.momentLabel(mm), t('moment_added'), () => a.open(LivePanel.MOMENTS)))
      }
      seen = new Set(list.map((it) => it.key))
      await sc.delay(60_000)
    }
  }, [])
  // Alerts for a match you asked them for: a note, and OK goes to its channel when it is on another one.
  useEffect(
    () =>
      c.alerts.alerts.collect((al) => {
        if (al.look === 'LIST') return
        const small = al.look === 'LINE'
        const [title, line] = alertText(al)
        const mo = MatchAlerts.momentOf(al.change)
        const ch = al.channel !== null && al.channel.family !== s.current.value?.family && al.change !== MatchAlerts.Change.FullTime ? al.channel : null
        // A goal or a card: OK plays it again (fetched as soon as catch-up has it). Anything else: OK goes to the match.
        let action: (() => void) | null = null
        if (small) action = null
        else if (mo !== null && al.channel?.archive === true) {
          const where = al.channel
          action = () => {
            a.lifecycleScope.launch(async (sc) => {
              if (!(await sc.guard(a.replayMoment(al.event.id, MatchAlerts.momentKey(mo), where))) && ch !== null) {
                session.tune(ch, true)
                a.showBanner()
              }
            })
          }
        } else if (ch !== null) {
          action = () => {
            session.tune(ch, true)
            a.showBanner()
          }
        }
        a.note(new LiveNote(title, line, action, al), small ? ALERT_LINE_MS : 20_000)
      }),
    [],
  )
  // A reminder ("Remind me") for another channel: a note, OK goes there. On that channel already: nothing to say.
  useEffect(
    () =>
      c.reminders.due.subscribe((d) => {
        if (d === null) return
        if (d.channel.family === s.current.value?.family) {
          c.reminders.done()
          return
        }
        a.note(
          new LiveNote(t('reminder_now', hm(d.reminder.start)), `${d.reminder.title} · ${d.channel.name}`, () => {
            c.reminders.done()
            session.tune(d.channel, true)
            a.showBanner()
          }),
          Reminders.SHOWN_MS,
        )
      }),
    [],
  )
  // The break: saved moments are offered (not started) at half time, or when the programme ends.
  useLaunched(async (sc) => {
    for (;;) {
      const q = ui.queue.value
      if (q === null) break
      const e = begun(ui.match.value)?.event ?? null
      const due = q.halfTime ? e === null || (q.fullTime ? e.state === EventState.DONE : e.atBreak) : Date.now() >= q.until
      if (due && !q.offered) {
        ui.queue.value = q.copy({ offered: true })
        const title = q.fullTime ? t('break_full_time') : q.halfTime ? t('break_half_time') : t('show_ended', q.show.trim() !== '' ? q.show : (s.current.value?.name ?? ''))
        a.note(
          new LiveNote(title, t('break_ready', q.moments.length), () => {
            ui.queue.value = null
            a.watchClips(q.moments)
          }),
          30_000,
        )
        break
      }
      await sc.delay(5_000)
    }
  }, [queue?.moments, match?.event.clock])

  const right = RIGHT_PANELS.indexOf(panel) >= 0
  const breakLabel = begun(match)?.event.secondHalf === true ? t('at_full_time') : begun(match)?.event.sport === Sport.SOCCER ? t('at_half_time') : t('at_show_end')

  return (
    <div
      className={css.screen}
      data-testid="live-screen"
      data-panel={panel.name}
      {...playerMouse(bar || banner || panel !== LivePanel.NONE || actions !== null, { moved: () => a.pointerShows(), clicked: () => a.pointerClicked(), hide: () => a.pointerHides() })}
    >
      <Picture player={player} mode={MODES[size.name] ?? 'fit'} size={size} />
      {/* The last picture of the channel before would look like the one that was refused. */}
      {refused ? <div className={css.blank} /> : null}
      <Subtitles player={player} />
      {/* Also between the attempts at a channel that does not start: it is still being tried. */}
      {(buffering || !started) && problem === null && elsewhere === null && panel !== LivePanel.GUIDE ? (
        <div className={css.center}>
          <Spinner />
        </div>
      ) : null}
      <AlertPanelHost />
      {elsewhere !== null ? <WatchingElsewhere shown={elsewhere} title={current?.name ?? ''} onHere={() => a.watchHere()} onStop={() => a.finish()} /> : null}
      {problem !== null ? (
        // Next to the other channels, which open by themselves when the provider refuses this one.
        <div className={css.center} style={panel === LivePanel.OTHERS ? { paddingLeft: px(48), paddingRight: px(420) } : undefined}>
          <div className={'text-headlineMedium lines ' + css.problem} data-testid="live-problem">
            {problem}
          </div>
        </div>
      ) : null}
      {digits !== '' ? <div className={'text-displayLarge ' + css.digits} data-testid="live-digits">{digits}</div> : null}

      {/* At the bottom, as on (almost) every TV; the notes go at the top, as the subtitles are at the bottom. */}
      <AnimatedVisibility visible={banner && panel === LivePanel.NONE && !bar} className={css.bottom}>
        {current !== null ? <Banner ch={current} s={s} repeatAt={repeatAt} race={race} /> : null}
      </AnimatedVisibility>
      <AnimatedVisibility visible={bar && panel === LivePanel.NONE} className={css.fill}>
        <PlaybackBar a={a} />
      </AnimatedVisibility>
      {clip !== null && panel === LivePanel.NONE && !bar ? <ClipBadge clip={clip} /> : null}
      {clipShow !== null ? (
        <ClipWindow
          show={clipShow}
          size={clipSize}
          onEnd={() => a.closeClip()}
          onPlayer={(pl, item) => {
            ui.clipPlayer = pl
            ui.clipItem = item
          }}
        />
      ) : null}
      {clipLoading !== null ? <ClipLoading label={clipLoading} /> : null}
      {/* Notes at the top: the subtitles are at the bottom. Also while a panel is open (a goal is not
          missed because the stats are up), then on the side the panel leaves free. */}
      {note === null ? null : note.alert === null ? <NoteCard n={note} left={right} /> : (
        <div className={css.alertAt + ' ' + (right ? css.alertLeft : css.alertRight)}>
          {note.alert.look === 'LINE' ? <AlertLine a={note.alert} /> : <AlertCard a={note.alert} opens={note.action !== null} testId="live-note" />}
        </div>
      )}
      <AnimatedVisibility visible={panel === LivePanel.CAMERAS && cameras !== null} className={css.centerEnd}>
        {cameras !== null ? (
          <CamerasPanel
            set={cameras}
            board={race}
            current={family}
            onPick={(ch) => a.camera(ch)}
            onDone={() => {
              if (ui.panel.value === LivePanel.CAMERAS) a.close()
            }}
          />
        ) : null}
      </AnimatedVisibility>
      <AnimatedVisibility visible={panel === LivePanel.OTHERS} className={css.centerEnd + FROM_RIGHT}>
        <OthersPanel a={a} />
      </AnimatedVisibility>
      <AnimatedVisibility visible={panel === LivePanel.MOMENTS} className={css.centerEnd}>
        <MomentsPanel
          moments={moments}
          current={current?.family ?? null}
          queued={new Set((queue?.moments ?? []).map((it) => it.key))}
          breakLabel={breakLabel}
          onWatch={(list) => {
            a.close()
            ui.bar.value = false
            a.watchClips(list)
          }}
          onLater={(mm) => a.saveForBreak(mm)}
        />
      </AnimatedVisibility>
      <AnimatedVisibility visible={panel === LivePanel.CHANNELS} className={css.fill + FROM_LEFT}>
        <ChannelList
          s={s}
          channelsOf={(g) => session.channelsOf(g)}
          onPick={(g, l, ch) => a.pick(g, l, ch)}
          onFavorite={(ch) => a.toggleFavorite(ch)}
          onReplay={(ch, pr) => {
            a.close()
            session.replay(ch, pr)
            a.showBar()
          }}
          onActions={(ch, pr) => {
            ui.actions.value = [ch, pr]
          }}
          onGuide={() => a.open(LivePanel.GUIDE)}
          onSearch={() => a.open(LivePanel.SEARCH)}
        />
      </AnimatedVisibility>
      {/* Search: a channel plays at once, a programme opens its page (watch, from the start, remind me). */}
      <AnimatedVisibility visible={panel === LivePanel.SEARCH} className={css.fill}>
        <LiveSearchPanel
          onChannel={(ch) => {
            a.close()
            session.tune(ch, true)
            a.showBanner()
          }}
          onAiring={(ch, air) => {
            ui.actions.value = [ch, programmeOf(air)]
          }}
          covered={actions !== null}
        />
      </AnimatedVisibility>
      <AnimatedVisibility visible={panel === LivePanel.SETTINGS} className={css.centerEnd + FROM_RIGHT}>
        <SettingsPanel a={a} />
      </AnimatedVisibility>
      <AnimatedVisibility visible={panel === LivePanel.INFO} className={css.centerEnd + FROM_RIGHT}>
        <InfoPanel s={s} unknownKey={ui.unknownKey} />
      </AnimatedVisibility>
      <AnimatedVisibility visible={panel === LivePanel.MATCH} className={css.centerEnd + FROM_RIGHT}>
        {match !== null ? (
          <MatchPanel
            match={match}
            // A goal or a card again, as a short clip; live again when it ends.
            replay={
              current?.archive === true
                ? (mo) => {
                    a.close()
                    ui.bar.value = false
                    const ch = s.current.value
                    if (ch !== null) a.watchClips([new LiveSport.MatchMoment(match, mo, ch)])
                  }
                : null
            }
          />
        ) : race !== null ? (
          <RacePanel first={race} drivers={cameras?.drivers ?? []} />
        ) : tournament !== null ? (
          <TournamentPanel m={tournament} channels={false} />
        ) : null}
      </AnimatedVisibility>
      {panel === LivePanel.NOTICES ? (
        <NotificationsPanel
          onDone={() => a.close()}
          onOpen={(n, ch) => {
            a.close()
            a.lifecycleScope.launch(async (sc) => {
              const replayed = n.event !== null && n.moment !== null && (await sc.guard(a.replayMoment(n.event, n.moment, ch)))
              if (!replayed && ch.family !== s.current.value?.family) {
                session.tune(ch, true)
                a.showBanner()
              }
            })
          }}
        />
      ) : null}
      <AnimatedVisibility visible={panel === LivePanel.GUIDE} className={css.fill}>
        <Timeline t={ui.grid} channels={guideChannels} playing={a.onChannel()} onList={(id) => a.guideList(id)} load={(ch) => session.schedule(ch, 600, ui.grid.earliest)} />
      </AnimatedVisibility>
      {actions !== null ? (
        <ProgrammePage
          ch={actions[0]}
          airing={airingOn(actions[1], actions[0])}
          onDone={() => {
            ui.actions.value = null
          }}
          onWatch={(och) => {
            ui.actions.value = null
            a.zapAsGuide()
            a.close()
            session.tune(och, true)
            a.showBanner()
          }}
          onReplay={(och, oa) => {
            ui.actions.value = null
            a.zapAsGuide()
            a.close()
            session.replay(och, programmeOf(oa))
            a.showBar()
          }}
        />
      ) : null}
    </div>
  )
}

/** The picture, in the size chosen for this channel. */
function Picture(p: { player: Engine; mode: PictureMode; size: PictureSize }): JSX.Element {
  return <VideoSurface engine={p.player} mode={p.mode} className={css.picture} testId="live-video" />
}

/** A clock that goes on by itself: produceState with a loop. */
function useNow(every: number): number {
  return useProduce(Date.now(), async (sc, set) => {
    for (;;) {
      await sc.delay(every)
      set(Date.now())
    }
  }, [every])
}

/** The film player's controls, for live TV: the programme's title top left, Play in front of the time bar. */
function PlaybackBar(p: { a: LiveActivity }): JSX.Element | null {
  const a = p.a
  const { ui, session } = a
  const s = session.state
  const now = useNow(500)
  const ch = useFlow(s.current)
  const replay = useFlow(s.replay)
  const programmes = useFlow(s.programmes)
  const paused = useFlow(s.paused)
  const behind = useFlow(s.behind)
  const match = useFlow(ui.match)
  const cameras = useFlow(ui.cameras)
  const race = useFlow(ui.race)
  const tournament = useFlow(ui.tournament)
  const broadcast = useFlow(s.broadcast)
  const moments = useFlow(ui.moments)
  const repeatAt = useFlow(ui.repeatAt)
  const passed = useFlow(s.passed)
  const refused = useFlow(s.refused)
  useFlow(ui.event)
  const others = a.others()
  const play = useFocusRequester()
  useLaunched(async (sc) => {
    await sc.delay(80)
    play.requestFocus()
  }, [])
  // The button the remote was on went away ("Start over" once watching from the start): Android's
  // Compose gives the remote to the bar's first button, Play (reference emulator, shots/live-player
  // k1-replay); the focus engine leaves it nowhere, so ask for it here.
  useEffect(() => {
    if (focusEngine.active === null) play.requestFocus()
  }, [replay, behind])
  if (ch === null) return null
  const at = session.position()
  const has = (it: ProgrammeEntity) => it.start <= at && it.stop > at
  const pr = replay ?? firstOrNull(programmes, has) ?? (passed !== null && has(passed) ? passed : behind ? null : firstOrNull(programmes))
  const later = behind || replay !== null
  const line = liveBar(pr?.start ?? null, pr?.stop ?? null, at, now, replay !== null)
  const camera = broadcast !== null ? Cameras.read(ch.name) : null
  const sub = (camera !== null ? [camera.team?.title, race !== null ? spotLine(race, race.spot(camera.driver)) : null, pr?.title] : [pr?.episode, pr?.subtitle]).filter((it): it is string => !!it).join(' · ')
  const top = [camera !== null ? (broadcast?.name ?? null) : ch.name, pr !== null ? `${hm(pr.start)} – ${hm(pr.stop)}` : null].filter((it) => it !== null).join(' · ').toUpperCase()
  return (
    <div className={css.bar} data-testid="live-bar">
      <div className={css.barTop}>
        <div className={css.barTopRow}>
          {pr !== null && repeatAt === pr.start ? <Tag text={t('repeat').toUpperCase()} className={css.barTag} /> : null}
          <span className={'text-labelLarge ' + css.barChannel}>{top}</span>
        </div>
        <div className={'text-headlineLarge ' + css.oneLine} data-testid="bar-title">{camera !== null ? cameraTitle(camera) : (pr?.title ?? ch.name)}</div>
        {sub.trim() !== '' ? <div className={'text-titleMedium ' + css.oneLine + ' ' + css.soft}>{sub}</div> : null}
        {paused && pr?.description ? <Lines max={3} className={'text-bodyLarge ' + css.barDescription}>{pr.description}</Lines> : null}
      </div>
      <div className={css.barBottom}>
        <div className={css.barSeek}>
          <IconAction
            icon={paused ? 'PlayArrow' : 'Pause'}
            label={t(paused ? 'play' : 'pause')}
            onClick={() => {
              session.togglePause()
              a.showBar()
            }}
            focus={{
              requester: play,
              onFocusChanged: (st) => {
                a.barOnPlay = st.isFocused
              },
            }}
            size={40}
            caption={false}
          />
          <span className={'text-titleMedium ' + css.barTime} data-testid="bar-time">{later ? hms(at) : hm(at)}</span>
          {/* The programme from start to end; the part up to the live moment is there, the rest is still to come. */}
          <div className={css.track}>
            <div className={css.trackAll} />
            {line.live !== null ? <div className={css.trackLive} style={{ width: line.live * 100 + '%' }} /> : null}
            <div className={css.trackPos} style={{ width: line.at * 100 + '%' }} data-testid="bar-pos" />
            {/* Where the programme on screen ends, when live is past it. */}
            {line.end !== null ? <div className={css.endMark} style={{ left: 'calc(' + line.end * 100 + '% - ' + px(2) + ')' }} data-testid="bar-end" /> : null}
            {line.live !== null ? <div className={css.liveMark} style={{ left: 'calc(' + line.live * 100 + '% - ' + px(3) + ')' }} data-testid="bar-live" /> : null}
          </div>
          {/* How far behind live; of a programme that is over, how much of it is left. */}
          {later ? <span className={'text-titleMedium ' + css.soft + ' ' + css.barBadge} data-testid="bar-behind">{'−' + clock(line.left)}</span> : null}
          {/* Red is live; behind it the same word in grey stands for the line at the live moment. */}
          {line.live !== null ? <LiveBadge className={css.barBadge + (later ? ' ' + css.badgeOff : '')} /> : null}
        </div>
        <div className={css.barActions}>
          {/* Everything reachable from here with OK and the arrows: a Google TV remote has no Info, Guide
              or colour keys. What fits the moment comes first: back to live, the match with its other
              channels and moments, from the start; then the guide and the channels (search is in there), settings last. */}
          {refused ? <IconAction icon="Replay" label={t('download_again')} onClick={() => a.again()} plain /> : null}
          {behind || replay !== null ? (
            <IconAction
              icon="LiveTv"
              label={t('to_live')}
              onClick={() => {
                ui.bar.value = false
                session.goLive()
                a.showBanner()
              }}
              plain
            />
          ) : null}
          {match !== null ? <IconAction icon="Leaderboard" label={t('match_stats')} onClick={() => a.open(LivePanel.MATCH)} plain /> : null}
          {match === null && race !== null ? <IconAction icon="Leaderboard" label={t('race_standings')} onClick={() => a.open(LivePanel.MATCH)} plain /> : null}
          {match === null && race === null && tournament !== null ? <IconAction icon="Leaderboard" label={t('tournament_panel')} onClick={() => a.open(LivePanel.MATCH)} plain /> : null}
          {cameras !== null ? <IconAction icon="Videocam" label={t('cameras')} onClick={() => a.open(LivePanel.CAMERAS)} plain /> : null}
          {others.length > 0 || a.commentary().length > 0 ? <IconAction icon="SwapHoriz" label={t('others_button')} onClick={() => a.open(LivePanel.OTHERS)} plain /> : null}
          {moments.length > 0 && begun(match)?.event.sport === Sport.SOCCER ? <IconAction icon="History" label={t('moments')} onClick={() => a.open(LivePanel.MOMENTS)} plain /> : null}
          {match !== null ? <AlertBell key_={MatchAlerts.key(match.event)} until={MatchAlerts.until(match.event)} event={match.event} plain /> : null}
          {ch.archive && pr !== null && replay?.start !== pr.start ? (
            <IconAction
              icon="Replay"
              label={t('from_start')}
              onClick={() => {
                session.replay(ch, pr)
                a.showBar()
              }}
              plain
            />
          ) : null}
          <IconAction icon="Calendar" label={t('tv_guide')} onClick={() => a.open(LivePanel.GUIDE)} plain />
          <IconAction icon="List" label={t('channels')} onClick={() => a.open(LivePanel.CHANNELS)} plain />
          {pr !== null ? (
            <IconAction
              icon="Info"
              label={t('about_programme')}
              onClick={() => {
                ui.bar.value = false
                ui.actions.value = [ch, pr]
              }}
              plain
            />
          ) : null}
          <IconAction icon="Settings" label={t('settings')} onClick={() => a.open(LivePanel.SETTINGS)} plain />
        </div>
      </div>
    </div>
  )
}

/** One line of the settings panel's main page. */
class Line {
  constructor(
    readonly label: string,
    readonly icon: Sym,
    readonly value: string | null,
    readonly toggle: boolean | null,
    readonly go: () => void,
    /** Gets the remote back from the panel it opens. */
    readonly back: FocusRequester | null = null,
  ) {}
}

/** Its commentary and when the match is on there. */
export function otherChannelDetail(v: LiveSport.Version): string {
  return [languageName(v.language)?.replace(/^[()]+|[()]+$/g, '') ?? null, `${hm(v.start)} – ${hm(v.stop)}`].filter((x) => x !== null).join(' · ')
}

function OtherChannel(p: { a: LiveActivity; v: LiveSport.Version; requester?: FocusRequester }): JSX.Element {
  const { a, v } = p
  return (
    <ChoiceRow
      text={v.name}
      selected={false}
      onClick={() => {
        a.close()
        a.session.tune(v.channel, true)
        a.showBanner()
      }}
      focus={p.requester ? { requester: p.requester } : undefined}
      detail={otherChannelDetail(v)}
    />
  )
}

/** Where else the match can be seen: another country, another commentary. Also what a refused channel opens with. */
function OthersPanel(p: { a: LiveActivity }): JSX.Element {
  const a = p.a
  const s = a.session.state
  const first = useFocusRequester()
  useLaunched(async (sc) => {
    await sc.delay(80)
    first.requestFocus()
  }, [])
  const event = useFlow(a.ui.event)
  const current = useFlow(s.current)
  const programmes = useFlow(s.programmes)
  const refused = useFlow(s.refused)
  useFlow(a.ui.cameras)
  const all = a.others()
  const sure = all.filter((it) => !it.guess)
  const maybe = all.filter((it) => it.guess)
  useFlow(s.versions)
  useFlow(s.version)
  const spoken = a.commentary()
  const start = (spoken[0] ?? sure[0] ?? maybe[0] ?? null) as unknown
  const row = (v: LiveSport.Version) => <OtherChannel key={v.channel.family} a={a} v={v} requester={start === v ? first : undefined} />
  return (
    <FocusGroup className={floatingPanel + ' ' + css.settingsPanel} focus={floatingPanelFocus} data-testid="live-others">
      <VerticalScroll className={css.panelScroll} margin={18}>
        <div className={css.settingsLines}>
        {start === null ? (
          <PanelHeader title={current?.name ?? ''} subtitle={programmes[0]?.title} />
        ) : all.length === 0 ? (
          <PanelHeader title={t('others_button')} subtitle={programmes[0]?.title} />
        ) : (
          <PanelHeader title={t(event?.event.sport === Sport.F1 ? 'other_channels' : 'others_title')} subtitle={event?.event.title} />
        )}
        {spoken.map((v) => (
          <ChoiceRow
            key={'v' + v.copy.id}
            text={current?.name ?? ''}
            selected={false}
            onClick={() => {
              a.close()
              a.session.chooseVersion(v)
              a.showBanner()
            }}
            focus={start === v ? { requester: first } : undefined}
            detail={languageNames(v) + ' · ' + v.label}
          />
        ))}
        {sure.map(row)}
        {maybe.length > 0 ? <PanelSection text={t('channel_unsure')} /> : null}
        {maybe.map(row)}
        {refused ? (
          <div style={start === null ? undefined : { paddingTop: px(8) }}>
            <ChoiceRow text={t('download_again')} selected={false} onClick={() => a.again()} focus={start === null ? { requester: first } : undefined} icon="Replay" />
          </div>
        ) : null}
        </div>
      </VerticalScroll>
    </FocusGroup>
  )
}

/** Settings for what is on screen, in the film player's panel: each line shows what is set and opens its list. */
function SettingsPanel(p: { a: LiveActivity }): JSX.Element {
  const a = p.a
  const { ui, session, c } = a
  const s = session.state
  const page = useFlow(ui.page)
  const first = useFocusRequester()
  useLaunched(async (sc) => {
    await sc.delay(80)
    first.requestFocus()
  }, [page])
  const [spokenChoices, setSpokenChoices] = useState<string[]>([])
  useLaunched(async (sc) => setSpokenChoices(await sc.guard(c.live.spoken())), [])
  const ch = useFlow(s.current)
  const alertsOn = useFlow(c.alerts.on)
  const alertLine = useFocusRequester()
  const programmes = useFlow(s.programmes)
  const versions = useFlow(s.versions)
  const version = useFlow(s.version)
  const audio = useFlow(s.audio)
  const text = useFlow(s.text)
  const size = useFlow(s.size)
  const favorites = useFlow(s.favorites)
  const match = useFlow(ui.match)
  const event = useFlow(ui.event)
  useFlow(c.sleep.until)
  // Every page: its icon, its name, and the channel with what is on it.
  const about = [ch?.name, programmes[0]?.title].filter((it): it is string => !!it).join(' · ')
  const rows: ReactNode[] = []
  const title = (txt: string) => rows.push(<PanelHeader key="title" title={txt} subtitle={about} />)
  const req = (yes: boolean) => (yes ? { requester: first } : undefined)
  // The same match or tournament on other channels: another country, another commentary.
  const showing = event?.channelsNow(ch?.family ?? null) ?? []
  switch (page) {
    case SettingsPage.MAIN: {
      title(t('settings'))
      const lines: Line[] = []
      if (versions.length > 1) lines.push(new Line(t('version'), 'Hd', version?.label ?? null, null, () => (ui.page.value = SettingsPage.VERSION)))
      lines.push(new Line(t('sound'), 'Audio', firstOrNull(audio, (it) => it.selected)?.label ?? null, null, () => (ui.page.value = SettingsPage.SOUND)))
      lines.push(new Line(t('subtitles'), 'Subtitles', firstOrNull(text, (it) => it.selected)?.label ?? t('off'), null, () => (ui.page.value = SettingsPage.SUBTITLES)))
      lines.push(new Line(t('picture_size'), 'AspectRatio', t(size.label), null, () => (ui.page.value = SettingsPage.SIZE)))
      const left = c.sleep.minutesLeft()
      lines.push(new Line(t('sleep_timer'), 'Bedtime', left > 0 ? t('sleep_in', left) : t('off'), null, () => (ui.page.value = SettingsPage.SLEEP)))
      lines.push(new Line(t('favorite_channel'), 'Star', null, ch !== null && favorites.has(ch.family), () => a.toggleFavorite()))
      // The match on this channel: its alerts on or off, here too.
      const e = match?.event
      if (e && e.state !== EventState.DONE) {
        const key = MatchAlerts.key(e)
        lines.push(
          new Line(t('alerts_for_match'), 'Notifications', t(alertsOn.has(key) ? 'on' : 'off'), null, () => {
            a.lifecycleScope.launch(() => AlertPanel.start(c, { key, until: MatchAlerts.until(e), event: e, name: [e.title, ch?.name].filter((it): it is string => !!it).join(' · '), back: alertLine }))
          }, alertLine),
        )
      }
      lines.push(new Line(t('programme_info'), 'Info', null, null, () => a.open(LivePanel.INFO)))
      lines.push(new Line(t('notifications'), 'Notifications', null, null, () => a.open(LivePanel.NOTICES)))
      lines.forEach((l, i) =>
        rows.push(
          <ChoiceRow key={'l' + i} text={l.label} selected={false} onClick={l.go} focus={l.back !== null ? { requester: l.back } : req(i === 0)} icon={l.icon} iconOn={l.toggle === true} value={l.value} toggle={l.toggle} opens={l.toggle === null} />,
        ),
      )
      break
    }
    case SettingsPage.VERSION:
      title(t('version'))
      versions.forEach((v, i) => {
        const on = v.copy.id === version?.copy.id
        rows.push(
          <ChoiceRow
            key={'v' + v.copy.id}
            text={v.label}
            selected={on}
            onClick={() => {
              a.close()
              session.chooseVersion(v)
              a.showBanner()
            }}
            focus={req(on || (i === 0 && version === null))}
            detail={v.copy.name !== ch?.name ? v.copy.name : null}
            badges={v.languages.map(languageOnly)}
            tickRoom
          />,
        )
      })
      // One sound track: only the viewer knows what it speaks. With more of them the tracks say so.
      if (audio.length < 2 && version !== null) {
        rows.push(<PanelSection key="spoken" text={t('version_language')} />)
        spokenChoices.forEach((l) => rows.push(<ChoiceRow key={'s' + l} text={languageOnly(l)} selected={version.fact.spoken === l} onClick={() => session.setSpoken(l)} />))
      }
      break
    case SettingsPage.SOUND:
      title(t('sound'))
      if (audio.length === 0) {
        rows.push(
          <Focusable key="none" className={'text-bodyLarge ' + css.muted} focus={{ requester: first }}>
            {t('no_choice')}
          </Focusable>,
        )
      }
      audio.forEach((o, i) =>
        rows.push(
          <ChoiceRow
            key={'a' + i}
            text={o.label}
            selected={o.selected}
            onClick={() => {
              o.select()
              a.close()
            }}
            focus={req(o.selected || (i === 0 && !audio.some((it) => it.selected)))}
            badges={o.badges}
            tickRoom={audio.some((it) => it.selected)}
          />,
        ),
      )
      // Another language is often another channel, not another track of this one.
      if (showing.length > 0) {
        rows.push(<PanelSection key="others" text={t('other_channels')} />)
        showing.filter((v) => v.channel.family !== ch?.family).forEach((v) => rows.push(<OtherChannel key={'c' + v.channel.family} a={a} v={v} />))
      }
      break
    case SettingsPage.SUBTITLES:
      title(t('subtitles'))
      if (text.length === 0) rows.push(<ChoiceRow key="none" text={t('no_subtitles')} selected onClick={() => (ui.page.value = SettingsPage.MAIN)} focus={{ requester: first }} />)
      text.forEach((o, i) =>
        rows.push(
          <ChoiceRow
            key={'s' + i}
            text={o.label}
            selected={o.selected}
            onClick={() => {
              o.select()
              a.close()
            }}
            focus={req(o.selected)}
            detail={o.detail}
          />,
        ),
      )
      break
    case SettingsPage.SIZE:
      title(t('picture_size'))
      // Stays open: the picture next to it changes at once, so the sizes can be compared.
      PictureSize.entries.forEach((sz) =>
        rows.push(
          <ChoiceRow key={sz.name} text={t(sz.label)} selected={sz === size} onClick={() => session.setSize(sz)} focus={req(sz === size)} detail={sz.detail !== null ? t(sz.detail) : null} />,
        ),
      )
      break
    case SettingsPage.SLEEP: {
      title(t('sleep_timer'))
      const left = c.sleep.minutesLeft()
      const options = [0].concat(SleepTimer.STEPS)
      options.forEach((m) => {
        // The step the timer was set to: the first one at or above what is left.
        const at = options.filter((it) => it >= left)
        const on = m === 0 ? left === 0 : left > 0 && at.length > 0 && Math.min(...at) === m
        rows.push(
          <ChoiceRow
            key={'m' + m}
            text={m === 0 ? t('off') : t('minutes_n', m)}
            selected={on}
            onClick={() => {
              c.sleep.set(m)
              ui.page.value = SettingsPage.MAIN
            }}
            focus={req(m === 0)}
          />,
        )
      })
      break
    }
  }
  return (
    <FocusGroup className={floatingPanel + ' ' + css.settingsPanel} focus={floatingPanelFocus} data-testid="live-settings">
      <VerticalScroll className={css.panelScroll} margin={18}>
        <div className={css.settingsLines}>{rows}</div>
      </VerticalScroll>
    </FocusGroup>
  )
}

/** What is on and the stream itself, for when something looks or sounds wrong. */
function InfoPanel(p: { s: LiveState; unknownKey: MutableStateFlow<string | null> }): JSX.Element {
  const { s } = p
  const first = useFocusRequester()
  useLaunched(async (sc) => {
    await sc.delay(80)
    first.requestFocus()
  }, [])
  const ch = useFlow(s.current)
  const replay = useFlow(s.replay)
  const programmes = useFlow(s.programmes)
  const version = useFlow(s.version)
  const st = useFlow(s.stats)
  const unknownKey = useFlow(p.unknownKey)
  const pr = replay ?? firstOrNull(programmes)
  const chips = [
    version?.label ?? null,
    st !== null && st.height > 0 ? `${st.height}p` : null,
    st !== null && st.fps > 0 ? `${st.fps.toFixed(0)} fps` : null,
    st?.videoCodec ?? null,
    st !== null && st.bitrate > 0 ? `${(st.bitrate / 1_000_000).toFixed(1)} Mbit/s` : null,
    st?.audio ?? null,
    st !== null ? t('seconds_buffer', Math.trunc(st.buffered / 1000)) : null,
  ].filter((it, i, l): it is string => it !== null && it.trim() !== '' && l.indexOf(it) === i)
  // Only when something was wrong: what, for a question about it.
  const lines: Array<[string, string]> = []
  if (version !== null && version.copy.name !== ch?.name) lines.push([t('version'), version.copy.name])
  if (st !== null && st.stalls > 0) lines.push([t('stalls'), `${st.stalls}`])
  if (unknownKey !== null) lines.push([t('last_unknown_key'), unknownKey])
  const next = pr !== null ? programmes.find((it) => it.start >= pr.stop - 60_000) : undefined
  const about =
    pr === null
      ? t('no_guide_channel')
      : [[ch?.number != null ? String(ch.number) : null, ch?.name].filter((it) => !!it).join(' '), `${dayTime(pr.start)} – ${hm(pr.stop)}`, pr.episode, pr.subtitle].filter((it) => !!it).join(' · ')
  const picture = pr?.image ? <GuideImage url={pr.image} wide width={800} className={popup.fill} /> : ch?.logo ? <LogoPicture url={ch.logo} /> : null
  return (
    <FocusGroup className={floatingPanel + ' ' + css.infoPanel} focus={floatingPanelFocus} data-testid="live-info">
      {/* The list itself holds the remote (focusRequester on the LazyColumn). */}
      <Focusable className={css.frame} focus={{ requester: first }} />
      <div className={css.infoLines}>
        <PictureHeader title={pr?.title ?? ch?.name ?? ''} subtitle={about} start={pr?.start} stop={pr?.stop} height={pr?.image ? 210 : 110} picture={picture} />
        {pr !== null && pr.description !== null ? <Lines max={8} className={css.infoText}>{pr.description}</Lines> : null}
        <div className={css.infoChips}>
          {chips.map((it) => (
            <div key={it} className={css.infoChip} data-testid="info-line"><Tag text={it} /></div>
          ))}
        </div>
        {lines.map(([k, v]) => (
          <div key={k} className={css.infoRow}>
            <span className={css.muted + ' ' + css.infoKey}>{k}</span>
            <span>{v}</span>
          </div>
        ))}
        {next !== undefined ? <PanelSection text={t('popup_after')} /> : null}
        {next !== undefined ? <AfterLine p={next} /> : null}
      </div>
    </FocusGroup>
  )
}

function BannerScore(p: { m: LiveSport.Match }): JSX.Element {
  const shown = useScoreShown(p.m.event)
  return <span className={'text-headlineMedium'}>{scoreLine(p.m, shown)}</span>
}

/** Number, logo, name and what is on, at the bottom: shown for a few seconds after each switch. */
function Banner(p: { ch: LiveChannel; s: LiveState; repeatAt: number | null; race: RaceBoard | null }): JSX.Element {
  const { ch, s, repeatAt, race } = p
  const c = useContainer()
  const versions = useFlow(s.versions)
  const version = useFlow(s.version)
  const favorites = useFlow(s.favorites)
  const replay = useFlow(s.replay)
  const behind = useFlow(s.behind)
  const paused = useFlow(s.paused)
  const lagMs = useFlow(s.lagMs)
  const programmes = useFlow(s.programmes)
  const hint = useFlow(s.hint)
  const broadcast = useFlow(s.broadcast)
  // A camera of a race, picked as one; zapped to, it is a channel as any other.
  const camera = broadcast !== null ? Cameras.read(ch.name) : null
  const spot = camera !== null && race !== null ? race.spot(camera.driver) : null
  // A match on this channel: the score, from ESPN.
  const match = useProduce<LiveSport.Match | null>(null, () => orNull(() => c.sport.onChannel(ch.family)), [ch.family])
  const m = match !== null && LiveSport.hasStats(match.event) && match.event.state !== EventState.PRE ? match : null
  const now = programmes[0]
  const next = programmes[1]
  // The guide still has it on, the match or session is over.
  const over = useFinished(ch.family, now?.start, now?.stop)
  let line: ReactNode = null
  if (replay !== null) line = <div className={'text-titleLarge ' + css.oneLine}>{t('from_start_banner', hm(replay.start), replay.title)}</div>
  else if (behind) {
    const minutes = Math.trunc(lagMs / 60_000)
    line = <div className={'text-titleLarge ' + css.oneLine}>{paused ? t('live_paused') : minutes < 1 ? t('behind_live_short') : t('behind_live', minutes)}</div>
  } else if (now !== undefined) {
    line = (
      <>
        <div className={'text-titleLarge ' + css.oneLine + ' ' + css.spaces} data-testid="banner-now">
          {`${hm(now.start)}  ${now.title}` + (now.subtitle !== null ? `  ·  ${now.subtitle}` : '')}
        </div>
        <ProgressLine p={now} className={css.half} />
        {next !== undefined ? <div className={'text-titleMedium ' + css.oneLine + ' ' + css.muted}>{t('up_next', hm(next.start), next.title)}</div> : null}
      </>
    )
  }
  return (
    <div className={css.banner} data-testid="live-banner">
      {/* A camera of a race: the driver as on the timing tower, in the place of the channel number. */}
      {camera === null ? (
        <div className={'text-displayLarge ' + css.accentSoft + ' ' + css.bannerItem}>{ch.number}</div>
      ) : camera.kind === CameraKind.DRIVER ? (
        <>
          {spot !== null ? <DriverPhoto url={RaceBoard.photo(spot.name, 3)} className={css.bannerPhoto + ' ' + css.bannerItem} /> : null}
          <div className={'text-displayLarge ' + css.bannerItem}>{camera.code}</div>
        </>
      ) : (
        <SymIcon sym={cameraIcon(camera.kind)} size={44} className={css.accentSoft + ' ' + css.bannerItem} />
      )}
      {camera === null && ch.logo && ch.logo.trim() !== '' ? <Image src={ch.logo} scale="fit" className={css.bannerLogo + ' ' + css.bannerItem} /> : null}
      <div className={css.bannerText + ' ' + css.bannerItem}>
        <div className={css.bannerName}>
          <span className={'text-headlineMedium ' + css.oneLine} data-testid="banner-name">{camera !== null ? cameraTitle(camera) : ch.name}</span>
          {versions.length > 1 && version !== null ? <Tag text={version.label} className={css.nameItem} /> : null}
          {favorites.has(ch.family) ? <SymIcon sym="Star" filled size={20} className={css.nameItem + ' ' + css.accent} /> : null}
          {replay === null && repeatAt !== null && repeatAt === now?.start ? <Tag text={t('repeat')} className={css.nameItem} /> : null}
          {replay === null && !behind && over !== null ? <Tag text={t('race_done')} className={css.nameItem} /> : null}
        </div>
        {camera !== null ? <div className={'text-titleLarge ' + css.oneLine + ' ' + css.soft}>{[spotLine(race, spot), camera.team?.title].filter((it) => !!it).join('  ·  ')}</div> : null}
        {line}
        {hint !== null ? <div className={'text-titleMedium ' + css.oneLine + ' ' + css.accentSoft}>{hint}</div> : null}
      </div>
      {m !== null ? (
        <div className={css.score + ' ' + css.bannerItem}>
          <div className={css.scoreRow}>
            {m.event.home?.logo ? <Image src={m.event.home.logo} scale="fit" className={css.crest} /> : null}
            <BannerScore m={m} />
            {m.event.away?.logo ? <Image src={m.event.away.logo} scale="fit" className={css.crest} /> : null}
          </div>
          <span className={'text-labelLarge ' + (m.event.state === EventState.LIVE ? css.red : css.muted)}>{m.event.state === EventState.LIVE ? m.event.clock : t('match_done')}</span>
        </div>
      ) : null}
      {replay === null && !behind ? <div className={'text-labelLarge ' + css.muted + ' ' + css.bannerItem + (match !== null ? ' ' + css.keysNarrow : '')}>{t(camera !== null ? 'live_keys_camera' : match !== null ? 'live_keys_match' : 'live_keys')}</div> : null}
    </div>
  )
}

/** A short note top right; with "OK" when it leads somewhere. */
function NoteCard(p: { n: LiveNote; left: boolean }): JSX.Element {
  const { n } = p
  return (
    <div className={css.note + ' ' + (p.left ? css.noteLeft : css.noteRight)} data-testid="live-note">
      <div className={'text-titleSmall ' + css.oneLine}>{withEmoji(n.title)}</div>
      <div className={css.noteRow}>
        <span className={'text-bodySmall ' + css.oneLine + ' ' + css.soft + ' ' + css.noteText}>{withEmoji(n.text)}</span>
        {n.action !== null ? <span className={'text-labelSmall ' + css.ok}>OK</span> : null}
      </div>
    </div>
  )
}

/** While a clip is fetched: what it is, where its window will be. */
function ClipLoading(p: { label: string }): JSX.Element {
  return (
    <div className={css.clipLoading} data-testid="clip-loading">
      <div className={css.pulse} />
      <span className={'text-titleMedium'}>{withEmoji(t('clip_fetching', p.label))}</span>
    </div>
  )
}

/** Over a clip: what it is, how far it has got, and that Back goes live. */
function ClipBadge(p: { clip: Clip }): JSX.Element {
  const session = useContainer().liveSession
  const { clip } = p
  const f = useProduce(0, async (sc, set) => {
    for (;;) {
      set(Math.min(Math.max((session.position() - clip.from) / Math.max(clip.to - clip.from, 1), 0), 1))
      await sc.delay(250)
    }
  }, [clip])
  return (
    <div className={css.clipBadge} data-testid="clip-badge">
      <div className={css.clipBadgeRow}>
        <span className={'text-labelMedium ' + css.replayBadge}>{t('replay_badge')}</span>
        <span className={'text-titleMedium ' + css.oneLine}>{withEmoji(clip.label)}</span>
      </div>
      <div className={css.clipBadgeTrack}>
        <div className={css.progressDone} style={{ width: f * 100 + '%' }} />
      </div>
      <span className={'text-labelMedium ' + css.muted}>{t('clip_back_live')}</span>
    </div>
  )
}

/**
 * The clip over the show: a window bottom right, or the whole screen. Its items play one after the other,
 * each from its catch-up address between [ClipItem.from] and [ClipItem.to].
 */
function ClipWindow(p: { show: ClipShow; size: ClipSize; onEnd: () => void; onPlayer: (player: Engine, item: ClipItem) => void }): JSX.Element {
  const { show, size } = p
  const end = useRef(p.onEnd)
  end.current = p.onEnd
  const onPlayer = useRef(p.onPlayer)
  onPlayer.current = p.onPlayer
  const [index, setIndex] = useState(0)
  const [progress, setProgress] = useState(0)
  const [player, setPlayer] = useState<Engine | null>(null)
  useEffect(() => {
    const pl = Playback.player(false)
    setPlayer(pl)
    let i = 0
    let done = false
    const startItem = (n: number) => {
      const it = show.items[n] as ClipItem
      i = n
      setIndex(n)
      onPlayer.current(pl, it)
      pl.setMediaItem({ ...Playback.item(it.url), ...(it.from > 0 ? { startPositionMs: it.from } : {}) })
      pl.prepare()
      pl.playWhenReady = true
    }
    // The end of one clip: the next, or back to the programme after the last.
    const next = () => {
      if (done) return
      if (i + 1 < show.items.length) startItem(i + 1)
      else {
        done = true
        end.current()
      }
    }
    const stops = [
      pl.playbackState.subscribe((st) => {
        if (st === 'ended') next()
      }),
      pl.error.subscribe((e) => {
        if (e !== null && !done) {
          done = true
          end.current()
        }
      }),
    ]
    startItem(0)
    const timer = setInterval(() => {
      const it = show.items[i] as ClipItem
      const length = it.to > 0 ? it.to - it.from : pl.duration
      setProgress(length > 0 ? Math.min(1, Math.max(0, (pl.currentPosition - (it.to > 0 ? it.from : 0)) / length)) : 0)
      if (it.to > 0 && pl.currentPosition >= it.to) next()
    }, 250)
    return () => {
      done = true
      clearInterval(timer)
      stops.forEach((s) => s())
      pl.release()
    }
  }, [show.id])
  const item = show.items[index]
  const label = (item?.label ?? '') + (show.items.length > 1 ? `  ·  ${index + 1}/${show.items.length}` : '')
  const full = size === ClipSize.FULL
  return (
    <div className={css.clipWindow + (full ? ' ' + css.clipFull : '')} style={full ? undefined : { width: size.width * 100 + '%' }} data-testid="clip-window">
      <div className={css.clipPicture}>
        {player !== null ? <VideoSurface engine={player} className={css.picture} /> : null}
        <div className={css.clipLabel + (full ? ' ' + css.clipLabelFull : '')}>
          <span className={'text-labelMedium ' + css.replaySmall}>{t('replay_badge')}</span>
          <span className={'text-titleSmall ' + css.oneLine + ' ' + css.spaces}>{withEmoji(label)}</span>
        </div>
        <div className={css.clipTrack}>
          <div className={css.progressDone} style={{ width: progress * 100 + '%' }} />
        </div>
        {/* Full screen: the keys over the picture, as the window's strip below it would be off screen. */}
        {full ? <div className={'text-labelLarge ' + css.clipKeysFull}>{t('clip_keys_full')}</div> : null}
      </div>
      {!full ? <div className={'text-labelMedium ' + css.clipKeys}>{t('clip_keys')}</div> : null}
    </div>
  )
}

/**
 * Three panes: lists, channels (each once, with what is on now), and the focused channel's schedule.
 * OK watches, holding OK stars a channel.
 */
function ChannelList(p: {
  s: LiveState
  channelsOf: (group: string) => Promise<LiveChannel[]>
  onPick: (group: string, list: LiveChannel[], ch: LiveChannel) => void
  onFavorite: (ch: LiveChannel) => void
  onReplay: (ch: LiveChannel, p: ProgrammeEntity) => void
  onActions: (ch: LiveChannel, p: ProgrammeEntity) => void
  onGuide: () => void
  onSearch: () => void
}): JSX.Element {
  const { s } = p
  const c = useContainer()
  const [group, setGroup] = useState(() => s.zapGroup.value)
  const [channels, setChannels] = useState(() => s.zapList.value)
  const [focused, setFocused] = useState(() => s.current.value)
  const current = useFlow(s.current)
  const favorites = useFlow(s.favorites)
  const currentFocus = useFocusRequester()
  const [startIndex] = useState(() => Math.max(s.zapList.value.findIndex((it) => it.family === s.current.value?.family), 0))
  const [listState] = useState(() => new LazyListState(Math.max(startIndex - 2, 0)))
  const groups = useProduce<Array<[string, string]>>(
    [],
    async () => {
      const snap = await c.live.snapshot()
      return ([[GROUP_FAVORITES, t('favorites')]] as Array<[string, string]>).concat(snap.groups.map((it) => [it.id, it.name] as [string, string]), [[GROUP_ALL, t('all_channels')]])
    },
    [],
  )

  useLaunched(async (sc) => {
    if (group !== s.zapGroup.value || channels.length === 0 || group === GROUP_FAVORITES) setChannels(await sc.guard(p.channelsOf(group)))
  }, [group, favorites])
  // Another list: it opens at the channel you are watching when it is in there, otherwise at its top
  // (not where the list before happened to be, which on a long list is past the end of a short one).
  const shownGroup = useRef(group)
  useEffect(() => {
    if (group === shownGroup.current) return
    shownGroup.current = group
    const i = channels.findIndex((it) => it.family === s.current.value?.family)
    void listState.scrollToItem(i >= 0 ? Math.max(i - 2, 0) : 0)
  }, [channels])
  useLaunched(async (sc) => {
    await sc.delay(120)
    currentFocus.requestFocus()
  }, [])

  const noneCurrent = !channels.some((it) => it.family === current?.family)
  return (
    <div className={css.channelList} data-testid="live-channels">
      <VerticalScroll className={css.groupsPane}>
        <div className={css.fillButton}>
          <MainButton text={t('tv_guide')} onClick={p.onGuide} icon="Calendar" />
        </div>
        <div className={css.fillButton + ' ' + css.searchButton}>
          <MainButton text={t('search')} onClick={p.onSearch} icon="Search" primary={false} />
        </div>
        {groups.map(([id, name]) => (
          <div key={id} className={css.groupRow}>
            <ChoiceRow
              text={name}
              selected={id === group}
              onClick={() => {
                setGroup(id)
                if (id === s.zapGroup.value) setChannels(s.zapList.value)
              }}
            />
          </div>
        ))}
      </VerticalScroll>
      <div className={css.channelsPane}>
        {channels.length === 0 ? <div className={'text-titleMedium lines ' + css.muted + ' ' + css.noChannels}>{t(group === GROUP_FAVORITES ? 'no_favorites' : 'no_channels_list')}</div> : null}
        <LazyColumn
          state={listState}
          count={channels.length}
          itemKey={(i) => (channels[i] as LiveChannel).family}
          itemSize={60}
          spacing={6}
          contentPadding={{ start: 12, end: 12, top: 36, bottom: 36 }}
          className={css.channelsList}
          data-testid="channel-rows"
        >
          {(i) => {
            const ch = channels[i] as LiveChannel
            const isCurrent = ch.family === current?.family
            return (
              <Tile
                onClick={() => p.onPick(group, channels, ch)}
                onLongClick={() => p.onFavorite(ch)}
                onFocus={() => setFocused(ch)}
                focus={isCurrent || (startIndex === 0 && i === 0 && noneCurrent) ? { requester: currentFocus } : undefined}
                className={css.channelTile}
                scale={1.03}
                color={isCurrent ? 'var(--ink-surface-hi)' : 'transparent'}
                focusedColor="var(--ink-text)"
                ring={false}
                focusedContent="var(--ink-bg)"
                data={{ 'data-current': isCurrent ? 'true' : undefined, 'data-family': ch.family }}
              >
                <ChannelLine ch={ch} favorite={favorites.has(ch.family)} />
              </Tile>
            )
          }}
        </LazyColumn>
      </div>
      <div className={css.schedulePane}>{focused !== null ? <Schedule ch={focused} onReplay={p.onReplay} onActions={p.onActions} /> : null}</div>
    </div>
  )
}

function ChannelLine(p: { ch: LiveChannel; favorite: boolean }): JSX.Element {
  const { ch } = p
  const c = useContainer()
  const now = useProduce<ProgrammeEntity | null>(null, async (sc) => {
    await sc.delay(350)
    return firstOrNull(await sc.guard(c.liveSession.schedule(ch, 1)))
  }, [ch.family])
  return (
    <div className={css.channelLine}>
      <span className={'text-titleMedium ' + css.channelNumber}>{ch.number}</span>
      {ch.logo && ch.logo.trim() !== '' ? <Image src={ch.logo} scale="fit" className={css.channelLogo} /> : null}
      <div className={css.channelName}>
        <div className={'text-titleMedium ' + css.oneLine}>{ch.name}</div>
        {now !== null ? <div className={'text-bodyMedium ' + css.oneLine}>{now.title}</div> : null}
      </div>
      {/* More than one version: the one that plays on this TV says what to expect ("Full HD"), not
          the highest the provider lists (an "8K" copy is never played on a TV box). */}
      {ch.copies.length > 1 ? <span className={'text-labelSmall ' + css.channelVersion}>{substringBefore(c.live.playsFirst(ch).label, ' ·')}</span> : null}
      {p.favorite ? <SymIcon sym="Star" filled size={18} className={css.accent + ' ' + css.channelStar} /> : null}
    </div>
  )
}

/** The focused channel's next programmes, the first one large with what can be done with it. */
function Schedule(p: { ch: LiveChannel; onReplay: (ch: LiveChannel, p: ProgrammeEntity) => void; onActions: (ch: LiveChannel, p: ProgrammeEntity) => void }): JSX.Element {
  const { ch } = p
  const c = useContainer()
  const [list, setList] = useState<ProgrammeEntity[] | null>(null)
  useLaunched(async (sc) => {
    setList(null)
    await sc.delay(300)
    setList(await sc.guard(c.liveSession.schedule(ch, 8)))
  }, [ch.family])
  let body: ReactNode = null
  if (list !== null && list.length === 0) body = <div className={'text-titleMedium ' + css.muted + ' ' + css.noGuide}>{t('no_guide_channel')}</div>
  else if (list !== null) {
    const shown = list.slice(0, 8)
    body = shown.map((pr, i) => {
      const twice = i > 0 && shown.filter((it) => it.title === pr.title).length > 1 ? (pr.subtitle ?? pr.episode) : null
      return (
        <div key={pr.start} className={css.scheduleRow} style={{ paddingTop: px(i === 0 ? 16 : 10) }}>
          <span className={'text-titleMedium ' + css.scheduleTime + ' ' + (i === 0 ? css.accentSoft : css.muted)}>{hm(pr.start)}</span>
          <div className={css.scheduleText}>
            <Lines max={2} className={(i === 0 ? 'text-titleLarge ' : 'text-titleMedium ') + (i === 0 ? '' : css.soft)}>{pr.title}</Lines>
            {/* A title on more than once (a biathlon day, a series): which one each is. */}
            {twice !== null ? <div className={'text-titleSmall ' + css.muted + ' ' + css.oneLine}>{twice}</div> : null}
            {i === 0 ? (
              <>
                {pr.subtitle !== null ? <div className={'text-titleSmall ' + css.soft + ' ' + css.oneLine}>{pr.subtitle}</div> : null}
                <ProgressLine p={pr} className={css.scheduleProgress} />
                {pr.description !== null ? <Lines max={3} className={'text-bodyMedium ' + css.muted}>{pr.description}</Lines> : null}
                <div className={css.scheduleButtons}>
                  {/* Channels with catch-up: start the current programme from its beginning.
                      Beside that wide button the actions fit only as a round one, as on a film's page. */}
                  {ch.archive && pr.start < Date.now() ? (
                    <>
                      <MainButton text={t('watch_from_start')} onClick={() => p.onReplay(ch, pr)} primary={false} icon="Replay" />
                      <span className={css.gap10} />
                      <IconAction icon="BookmarkAdd" label={t('more_actions')} onClick={() => p.onActions(ch, pr)} />
                    </>
                  ) : (
                    <MainButton text={t('more_actions')} onClick={() => p.onActions(ch, pr)} primary={false} icon="BookmarkAdd" />
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )
    })
  }
  return (
    <>
      <div className={'text-headlineLarge ' + css.oneLine}>{ch.name}</div>
      {body}
      <div className={'text-labelLarge ' + css.muted + ' ' + css.guideKeys}>{t('guide_keys')}</div>
    </>
  )
}
