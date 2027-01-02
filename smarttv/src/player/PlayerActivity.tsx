/**
 * player/PlayerActivity.kt: the film and series player.
 *
 * What is different from Android (each place has a short note too):
 *  - ExoPlayer is the TV's [Engine] (Playback.player). Its vocabulary is Media3's, so the rules port line by
 *    line. Media3 picks the sound and subtitle tracks itself from preferred languages; an engine has no such
 *    setting, so [applyPreferred] makes the same choice once per file.
 *  - Left out, Android only (PORTING.md "What only Android has"): FrameRateMatch, SoundRoute and the FFmpeg
 *    audio decoder (a speed change does not reopen the file), the MediaSession for voice assistants, the
 *    Watch Next row, Coil's image prefetch (a plain Image() load stands in).
 *  - `finishAffinity()` (sleep timer, nobody answering "Still watching") closes every activity, which leaves
 *    the app as on Android.
 */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { App, type AppContainer } from '../App'
import { ContentIds } from '../data/db/UserDatabase'
import { KIND_MOVIE, type EpisodeEntity, type TitleEntity } from '../data/db/Entities'
import { pictureSubs, splitByAudio, spokenIn, versionParts, type PictureSubs } from '../data/AudioSplit'
import { backdrop, dubbedIn, soundOf, type Version } from '../data/Catalog'
import { DownloadResult, SubtitleWanted, type SavedSubtitles } from '../data/OnlineSubtitles'
import type { Segments } from '../data/SkipTimes'
import type { Given, Room } from '../data/household/Room'
import { FileInfos, KnownFile } from '../data/FileInfos'
import { resumeMs } from '../data/Library'
import { formatInt } from '../data/Sync'
import { Copies, EpisodeCopy } from '../core/Copies'
import { FileInfo } from '../core/FileInfo'
import type { JsonObj } from '../core/Json'
import { defaultLocale } from '../core/Language'
import { ISO3, LOCALES } from '../core/LocaleData'
import { PlayTime } from '../core/PlayTime'
import { SubtitleCheck } from '../core/SubtitleCheck'
import { SubtitleCues } from '../core/SubtitleCues'
import { SubtitlePick, type SubCandidate } from '../core/SubtitlePick'
import { TrackInfo, TrackList } from '../core/TrackList'
import { Activity, activities } from '../kit/activity'
import { AnimatedVisibility } from '../kit/anim'
import { Lines } from '../kit/Lines'
import { distinct, distinctBy } from '../kit/collections'
import { MutableStateFlow } from '../kit/flow'
import { Cancel, focusEngine, type FocusProps, type FocusRequester } from '../kit/focus/engine'
import { playerMouse } from './mouse'
import { FocusGroup, Focusable, useFocusRequester } from '../kit/focus/react'
import { useConst, useFlow } from '../kit/hooks'
import { Image } from '../kit/Image'
import { Key, now, type KeyEvent } from '../kit/keys'
import type { Scope } from '../kit/scope'
import { VerticalScroll } from '../kit/scroll'
import { DP } from '../kit/stage'
import { AlertToast, ReminderCard, ReplayCard, alertKey, reminderKey } from '../ui/Alerts'
import { ChoiceRow, IconAction, MainButton, PanelHeader, PanelSection, PanelTabs, Pill, TabFocus, floatingPanel, floatingPanelFocus, sized, Art } from '../ui/components/Basics'
import { TitleOrLogo } from '../ui/HeroArt'
import { SymIcon, type Sym } from '../ui/Sym'
import { t, Texts, versionLabel, versionNames, type StringKey } from '../ui/Texts'
import { TIME_UNSET, language as trackLanguage, maybeRefused, type Cue, type Engine, type PlaybackState, type PlayerError, type Tracks, type VideoFormat } from './engine/Engine'
import { VideoSurface } from './engine/VideoSurface'
import { Elsewhere, type ElsewhereWindow } from './Elsewhere'
import { NextGuard, seenToCredits } from './EpisodeRules'
import { LiveSession } from './LiveSession'
import { Playback, clock, countAsWatching, keepScreenOnWhilePlaying } from './Playback'
import { Replays } from './Replays'
import { OnlineSubs, Subtitles } from './Subtitles'
import { WatchingElsewhere } from './WatchingElsewhere'
import css from './PlayerActivity.module.css'

/**
 * What the player is opened with: the extras of Playback.title() (KEY, EPISODE, RESTART, LISTING,
 * STREAM, CONTAINER).
 */
export interface PlayerIntent {
  key: string
  episode?: string | null
  restart?: boolean
  /** A series played from another of its listings (a sharper one). */
  listing?: number | null
  stream?: number | null
  container?: string | null
}

/** What OpenSubtitles has in one language: a tab of the panel. [language]: "Persian", as the viewer reads it. */
export interface OnlineTab {
  readonly language: string
  readonly files: TrackOption[]
}

/** [folded]: not in the viewer's languages, so it sits behind "More languages" until asked for. */
/** [detail]: a second, smaller line. [badges]: what it is in a word or two each ("5.1", "HDR"), at the end of the line. */
export class TrackOption {
  constructor(
    readonly label: string,
    readonly selected: boolean,
    readonly folded: boolean = false,
    readonly detail: string | null = null,
    readonly select: () => void = () => {},
    readonly badges: readonly string[] = [],
  ) {}

  /** [detail] and [badges] as one line of text: the phone's lists. */
  get line(): string | null {
    return [this.detail, ...this.badges].filter((it) => it !== null && it !== '').join(' \u00b7 ') || null
  }

  /** Kotlin's data class `copy(selected = …, select = …)`. */
  copy(changes: { label?: string; selected?: boolean; folded?: boolean; detail?: string | null; select?: () => void }): TrackOption {
    return new TrackOption(
      changes.label ?? this.label,
      changes.selected ?? this.selected,
      changes.folded ?? this.folded,
      changes.detail !== undefined ? changes.detail : this.detail,
      changes.select ?? this.select,
      this.badges,
    )
  }
}

/** A switch to another version for the subtitles in its picture, or for a picture without ([PlayerActivity.leavePicture]). */
interface PictureMove {
  /** [PlayerActivity.fileGen] when it was asked for: the file after that one is the version. */
  gen: number
  to: number
  /** What to try after [to], and the version it began in. */
  readonly rest: number[]
  readonly from: number
  /** Going to a version that is known: nothing to check. */
  back: boolean
  /** Its sound is not named yet: looked at once more. */
  waiting?: boolean
  /** The sound that was heard, and what the viewer had chosen until then. */
  readonly sound: string | null
  readonly wantAudio: string | null
  /** The language of the subtitles in the picture. */
  readonly lang: string
  readonly position: number
  readonly then: (() => void) | null
}

/** Kotlin's `Floating.Skip`: "Skip intro" / "Skip recap", and where it jumps to. */
export class FloatingSkip {
  readonly kind = 'skip'
  constructor(
    readonly label: StringKey,
    readonly to: number,
  ) {}
}

/** Kotlin's `Floating.Next`. [inSeconds] null: no countdown yet (credits started), the button just offers the next episode. */
export class FloatingNext {
  readonly kind = 'next'
  constructor(readonly inSeconds: number | null) {}
}

export type Floating = FloatingSkip | FloatingNext
export const Floating = { Skip: FloatingSkip, Next: FloatingNext }

/** How long "Skip intro" / "Skip recap" stays up by itself before it steps out of the way. */
export const SKIP_SHOWN_MS = 8_000
/** This many stops to load within [STALL_WINDOW_MS] and the file is arriving slower than it plays. */
export const STALLS_TOO_MANY = 3
export const STALL_WINDOW_MS = 120_000
/** How long a starting stream gets to name its subtitle tracks before the player decides they are missing. */
export const SETTLE_MS = 4_000
/** How many versions are tried for a picture without subtitles: each is a request to the provider. */
const MOVE_TRIES = 2
/** The second look at a file that names other sounds than the one wanted. */
const NAMED_MS = 1_000
/** In how many of the viewer's languages OpenSubtitles is searched, besides English. */
export const ONLINE_LANGUAGES = 3
/** So many different lines like "[door slams]" make subtitles for the hard of hearing. */
export const SOUND_LINES = 3
/** How many of OpenSubtitles' files the panel lists per language. */
export const ONLINE_SHOWN = 12
/** One press left or right on "Subtitle timing", and how far it goes at most. */
export const TIMING_STEP_MS = 100
export const TIMING_MAX_MS = 60_000
export const STALL_TOO_LONG_MS = 20_000
/** How long the episodes of a season keep starting on the lighter copy before the best one is tried again. */
export const LIGHTER_FOR_MS = 30 * 60_000
/** How long the credits countdown runs before the next episode starts. */
export const AUTO_NEXT_MS = 10_000

/** Observable state of the film/series player. */
export class VodUi {
  readonly title = new MutableStateFlow('')
  readonly subtitle = new MutableStateFlow<string | null>(null)
  readonly playing = new MutableStateFlow(false)
  readonly buffering = new MutableStateFlow(true)
  readonly position = new MutableStateFlow(0)
  readonly duration = new MutableStateFlow(0)
  readonly visible = new MutableStateFlow(true)
  /** While skipping: where we will land. The video itself only jumps once, when you stop pressing. */
  readonly scrubTo = new MutableStateFlow<number | null>(null)
  get scrubbing(): boolean {
    return this.scrubTo.value !== null
  }
  /** When a key was last pressed. Nothing draws it, so it is a plain field. */
  touched = 0
  readonly error = new MutableStateFlow<string | null>(null)
  /** A short line about what the player just did by itself; goes away again. */
  readonly notice = new MutableStateFlow<string | null>(null)
  readonly next = new MutableStateFlow<EpisodeEntity | null>(null)
  /** Episodes of this season still to come after this one; said above the next-episode button when 1 or 2. */
  readonly seasonLeft = new MutableStateFlow(0)
  readonly tracksOpen = new MutableStateFlow(false)
  /** The panel shows what OpenSubtitles has, in place of the tabs; Back goes back to those. */
  readonly onlineOpen = new MutableStateFlow(false)
  /** How fast it plays: one of [Playback.SPEEDS]. */
  readonly speed = new MutableStateFlow(1)
  readonly speedOpen = new MutableStateFlow(false)
  /** A side panel is open (subtitles and audio, or speed): it has the remote. */
  get panelOpen(): boolean {
    return this.tracksOpen.value || this.speedOpen.value
  }
  readonly audio = new MutableStateFlow<TrackOption[]>([])
  /** Sound that only another version has ("Persian (dubbed)"): choosing it switches to that version. */
  readonly otherAudio = new MutableStateFlow<TrackOption[]>([])
  /** Every version there is, whatever its sound and subtitles: the phone's one list to go back and forth in. */
  readonly allVersions = new MutableStateFlow<TrackOption[]>([])
  readonly text = new MutableStateFlow<TrackOption[]>([])
  /** The copies with the sound that is heard now ("4K", another file): switched to on the spot. */
  readonly versions = new MutableStateFlow<TrackOption[]>([])
  /** After skipping, left/right keep skipping until Up or Down goes to the buttons (as in the big streaming apps). */
  readonly seeking = new MutableStateFlow(false)
  /** Intro, recap and credits of the current episode, from TheIntroDB; null when unknown. */
  readonly segments = new MutableStateFlow<Segments | null>(null)
  /** Any key during the credits countdown keeps you in the credits. */
  readonly stayInCredits = new MutableStateFlow(false)
  /**
   * The next episode is being opened: the old one's end is still in the player for a moment, while [next]
   * already names the episode after that. Nothing about "next" shows until the new one is loaded.
   */
  readonly switching = new MutableStateFlow(false)
  /** The remote is on "Keep watching" under the next-episode card: OK presses that, not the card. Nothing draws it. */
  onKeep = false
  /** What the film or episode is about; shown while paused. */
  readonly plot = new MutableStateFlow<string | null>(null)
  /** The title's own picture, in front of the black screen until the film's first picture is there. */
  readonly image = new MutableStateFlow<string | null>(null)
  /** The series' own wide picture: stands in for a next episode that has no still of its own. */
  readonly seriesImage = new MutableStateFlow<string | null>(null)
  /** TMDB's title logo, shown instead of the name in text; "" = none. */
  readonly logo = new MutableStateFlow('')
  readonly curtain = new MutableStateFlow(true)
  /** Playing an episode of a series (not a film): the player offers its episode list. */
  readonly episodes = new MutableStateFlow(false)
  /** Several episodes went by without anyone touching the remote: ask before starting another. */
  readonly stillWatching = new MutableStateFlow(false)
  /** The stream is on another device, or wanted there. [stillWatching] is on as well: a question, and nothing else on screen. */
  readonly elsewhere = new MutableStateFlow<ElsewhereWindow | null>(null)
  /** Subtitles downloaded from OpenSubtitles for this file (the file had none in the viewer's language). */
  readonly online = new MutableStateFlow<OnlineSubs | null>(null)
  /** The downloaded subtitles are the ones on screen (not a track of the file, not off). */
  readonly onlineOn = new MutableStateFlow(false)
  /** The viewer's timing correction for the downloaded subtitles, in ms. */
  readonly subOffset = new MutableStateFlow(0)
  /** Moves the downloaded subtitles one step earlier (-1) or later (+1). */
  readonly shiftSubs = new MutableStateFlow<((step: number) => void) | null>(null)
  /** "Play the Dutch version": back from a sharper file shown with downloaded subtitles to the regular one. */
  readonly useRegular = new MutableStateFlow<TrackOption | null>(null)
  /** Subtitles in the viewer's language or English that another version of this title has (seen when it played). */
  readonly otherSubs = new MutableStateFlow<TrackOption[]>([])
  /** "Search online…" in the subtitle panel; null when OpenSubtitles is off or this is not a film or episode. */
  readonly searchOnline = new MutableStateFlow<(() => void) | null>(null)
  /** What OpenSubtitles offers in each language asked for, once asked; empty while it is being asked. */
  readonly onlineResults = new MutableStateFlow<OnlineTab[] | null>(null)
  /** Which language of [onlineResults] is shown. */
  readonly onlineTab = new MutableStateFlow(0)
  readonly onlineSearching = new MutableStateFlow(false)

  /** The "Skip intro" / "Skip recap" button while one is playing: its text and where it jumps to. */
  get skip(): [StringKey, number] | null {
    const s = this.segments.value
    if (s === null) return null
    const position = this.position.value
    const r = s.recap
    if (r !== null && position >= r.first && position < r.last - 1500) return ['skip_recap', r.last]
    const i = s.intro
    if (i !== null && position >= i.first && position < i.last - 1500) return ['skip_intro', i.last]
    return null
  }
  /** The intro or recap only just began: its button is up by itself for a few seconds ([SKIP_SHOWN_MS]). */
  readonly skipFresh = new MutableStateFlow(false)
  /**
   * The single button that floats over the picture: skip the intro or recap, or go to the next episode
   * during the credits. It has the focus, so OK presses it. A skip button comes up by itself when its
   * part begins and steps aside after a few seconds; any key brings it back, together with the controls,
   * for as long as that part lasts.
   */
  get floating(): Floating | null {
    const skip = this.skip
    if (skip !== null && (this.skipFresh.value || this.visible.value)) return new FloatingSkip(skip[0], skip[1])
    if (this.nearEnd && !this.stayInCredits.value) return new FloatingNext(this.nextIn)
    return null
  }
  get creditsAt(): number | null {
    return this.segments.value?.creditsAt ?? null
  }
  get inCredits(): boolean {
    const at = this.creditsAt
    return !this.switching.value && this.next.value !== null && at !== null && this.position.value >= at
  }
  get nearEnd(): boolean {
    return !this.switching.value && this.next.value !== null && this.duration.value > 0 && (this.inCredits || this.duration.value - this.position.value < AUTO_NEXT_MS)
  }
  /** Seconds until the next episode starts by itself. */
  get nextIn(): number {
    if (this.inCredits && !this.stayInCredits.value) return Math.max(Math.trunc((AUTO_NEXT_MS - (this.position.value - (this.creditsAt as number))) / 1000), 0)
    return Math.max(Math.trunc((this.duration.value - this.position.value) / 1000), 0)
  }
}

/** Every activity closes, which leaves the app, as Android's finishAffinity() from the player. */
function finishAffinity(): void {
  const list = activities.stack.value.slice()
  for (let i = list.length - 1; i >= 0; i--) list[i]!.finish()
}

export class PlayerActivity extends Activity<PlayerIntent> {
  private get c(): AppContainer {
    return App.container
  }
  private player!: Engine
  readonly ui = new VodUi()
  /**
   * A phone's own small controls (phone/Player.tsx), over the film while it plays in a box at the top of a
   * page: play/pause and the remote's left and right, and a jump to a place on the bar.
   */
  readonly touch = {
    /** The title playing (a series' key for its episodes). */
    key: (): string => this.intent.key,
    toggle: (): void => this.toggle(),
    skip: (forward: boolean): void => this.scrub(forward, 0),
    seekTo: (ms: number): void => {
      if (this.released) return
      this.ui.scrubTo.value = Math.max(0, ms)
      this.commitScrub()
    },
    /** The controls stay a little longer (a finger is on them). */
    keep: (): void => {
      if (!this.released) this.show()
    },
    /** A tap beside the buttons: they go. */
    hide: (): void => this.pointerHides(),
    speeds: (): readonly number[] => (this.released ? [] : this.player.capabilities.speeds),
    setSpeed: (speed: number): void => this.setSpeed(speed),
    /** The film over the whole screen, cutting off what sticks out; else all of it. */
    fill: (on: boolean): void => {
      if (!this.released) this.player.setPictureSize(on ? 'zoom' : 'fit')
    },
    /** The episode playing (null for a film): its season opens in the phone's episode list. */
    episode: (): EpisodeEntity | null => this.episode,
    /** The file behind each of [ui]'s allVersions, in the same order; no address where it is not known yet. */
    files: (): Array<{ address: string | null; file: FileInfo | null }> => this.versionFiles(),
    engine: (): Engine => this.player,
    /** The next episode now, as the remote's next button. */
    next: (): void => this.playNext(),
  }
  private title: TitleEntity | null = null
  private episode: EpisodeEntity | null = null
  /**
   * The episode whose file the player holds. [episode] is already the next one while its file is still being
   * looked up; what the player says until then is about the one before, or about nothing yet.
   */
  private inPlayer: EpisodeEntity | null = null
  private segmentsFor: string | null = null
  private readonly nextGuard = new NextGuard()
  private streamId = 0
  private container: string | null = null
  private retries = 0
  // The line allows one stream. A player that is not on screen must hold no connection, and must never
  // reconnect by itself: otherwise it steals the stream from whatever is being watched now.
  private released = false
  /** Whether it was playing when the screen was left (Home, the TV's screensaver): only then does it play on return. */
  private wasPlaying = true
  private onScreen = false
  private scrubJob: Scope | null = null
  private scrubStreak = 0
  private frameWatch: Scope | null = null
  private awaitingFrame = false
  private lastScrubAt = 0
  private sleepCheck = true
  /** Episodes that started by themselves since the remote was last touched. */
  private unattended = 0
  private stillJob: Scope | null = null
  private skipKind: StringKey | null = null
  /** The viewer's languages for subtitles and sound, most wanted first: these head the track lists. */
  private languages: string[] = distinct([defaultLocale().language, 'en'])
  private skipSince = 0
  /** The picture has been running since the last start or skip: loading from here on is a stall. */
  private settled = false
  /** When the picture stopped to load in the middle of playing, most recent last. */
  private readonly stalls: number[] = []
  /** The provider's files for the current episode; asked for once it stalls. */
  private copies: EpisodeCopy[] | null = null
  /** The file in use when it is not the episode's own. */
  private copy: EpisodeCopy | null = null
  private readonly triedCopies = new Set<string>()
  /** Kotlin's `lighterJob?.isActive`: a launched scope here stays "active" after it ends, so this says it. */
  private lighterRunning = false
  private longStall: Scope | null = null
  /** The file that was playing before the last switch, while the new one has yet to show a picture. */
  private previous: EpisodeCopy | null = null
  private unproven = false
  private noticeJob: Scope | null = null
  private toldSlow = false
  /** The series listing chosen on the detail page (a sharper one); null plays the series' own. */
  private chosen: number | null = null
  /**
   * The sharper version was picked by the player itself (nobody chose it): once its file is read, it is
   * checked for the viewer's subtitles, and a stall or a file this TV cannot show sends it back to the regular one.
   */
  private autoSharp = false
  /** The file now starting is an automatic sharper one whose subtitles are still to be checked. */
  private checkSubs = false
  /** Moved to the regular file for want of subtitles: if that one has none either, the move is not remembered. */
  private checkRegular = false
  /** The playing file was checked for missing subtitles (see [fillGap]). */
  private gapChecked = false
  /** Counts the files started, so a download that finishes after a switch is not put on the next file. */
  private fileGen = 0
  /** Text tracks were switched off to show downloaded subtitles instead: on again for the next file. */
  private offForOnline = false
  private toldNoneLeft = false
  /** A subtitle language chosen from another version: switched on once that version's file is read. */
  private pendingText: string | null = null
  /** The sound the viewer chose in the panel (SubtitleCheck.norm); other versions and next episodes keep it. */
  private wantAudio: string | null = null
  /** Every version of the title, as [showVersions] made them; the panel lists those with the sound that is heard. */
  private choices: TrackOption[] = []
  /** Subtitles that are part of the picture, here and in the other versions with this sound ([showVersions]). */
  private picture: PictureSubs | null = null
  /** On the way to a version for its picture: without the subtitles that are in this one, or with them. */
  private move: PictureMove | null = null
  /** A version is being chosen by [move], not by the viewer. */
  private moving = false
  /** The playing file's own subtitle tracks, as [readTracks] made them. */
  private fileText: TrackOption[] = []
  /** The downloaded subtitles on screen were put there by the player itself, not picked by the viewer. */
  private autoOnline = false
  /** The file whose sound and subtitles were chosen by [applyPreferred] (fileGen), per kind. */
  private audioPreferredFor = -1
  private textPreferredFor = -1
  private lastState: PlaybackState = 'idle'
  private stops: Array<() => void> = []
  /** Other devices with the same subscription (one stream). Null without them (tests). */
  private elsewhere: Elsewhere | null = null
  /** This film or episode has been on screen here: its place here counts, not the one on another device. */
  private playedHere = false
  /** The stream was given up for another device and the place kept: from there on that device knows better. */
  private handed = false

  override onCreate(): void {
    countAsWatching(this)
    const player = Playback.player(false, true)
    this.player = player
    this.shareStream()
    keepScreenOnWhilePlaying(this, player)
    // FrameRateMatch and the MediaSession ("pause the TV" by voice) are Android's: left out.
    const ui = this.ui
    this.stops.push(
      player.isPlaying.subscribe((isPlaying) => {
        const was = ui.playing.value
        ui.playing.value = isPlaying
        if (was && !isPlaying && !player.playWhenReady) this.paused()
      }),
      player.playbackState.subscribe((state) => this.onPlaybackStateChanged(state)),
      // Loading after a skip is expected; only loading in the middle of playing counts as a stall.
      player.seeking.subscribe((seeking) => {
        if (seeking) this.settled = false
      }),
      player.tracks.subscribe((tracks) => this.onTracksChanged(tracks)),
      // Some engines know the picture's size only after they listed the tracks: a file counts as read from then.
      player.videoFormat.subscribe((f) => {
        if (f !== null && player.tracks.value.video.length === 0) this.onTracksChanged(player.tracks.value)
        // The versions are named by their size.
        else if (f !== null && f.width > 0 && this.title !== null && this.inFile === this.playingListing(this.title) && this.fileOf(this.title, this.inFile)?.resolution !== fileInfoOf(f, 0).resolution) this.showVersions()
      }),
      player.cues.subscribe((cues) => this.hear(cues)),
      player.loadFailed.collect((e) => {
        if (maybeRefused(e)) this.elsewhere?.loadFailed()
      }),
      player.renderedFirstFrame.collect(() => {
        this.awaitingFrame = false
        ui.curtain.value = false
      }),
      player.error.subscribe((e) => {
        if (e !== null) this.onPlayerError(e)
      }),
    )
    this.setContent(() => (
      <VodScreen
        player={player}
        ui={ui}
        onToggle={() => this.toggle()}
        onPointer={() => this.pointerShows()}
        onHide={() => this.pointerHides()}
        onRestart={() => this.restart()}
        onNext={() => this.nextPressed()}
        onSeek={(it) => this.scrub(it > 0, 0)}
        actions={new VodActions(() => this.keepWatching(), (s) => this.setSpeed(s), () => this.watchHere())}
        onClose={() => this.finish()}
      />
    ))
    this.lifecycleScope.launch((s) => this.load(s))
    this.lifecycleScope.launch(() => {
      this.sleepCheck = this.c.prefs.sleepCheck.value
    })
    this.lifecycleScope.launch(async (s) => {
      const content = await s.guard(this.c.prefs.contentNow())
      this.languages = distinct([...content.steps.map((it) => it.iso), defaultLocale().language, 'en'])
      // The file's subtitles in the viewer's own language (Dutch is only the starting point of the player).
      if (!this.released) {
        this.textPreferredFor = -1
        this.applyPreferred(player.tracks.value)
        this.readTracks(player.tracks.value)
      }
    })
    this.lifecycleScope.launch(async (s) => {
      let tick = 0
      for (;;) {
        await s.delay(500)
        if (this.released || !this.onScreen) continue
        this.played.tick(this.title?.key ?? null, ui.playing.value && !this.handed)
        // The sleep timer ran out: stop and leave the app, so the TV can go to sleep by itself.
        if (this.c.sleep.due()) {
          this.save()
          finishAffinity()
          continue
        }
        if (ui.stillWatching.value || ui.switching.value) continue
        if (ui.playing.value) this.nextGuard.playing(now())
        ui.position.value = Math.max(player.currentPosition, 0)
        const d = player.duration
        ui.duration.value = d !== TIME_UNSET && d > 0 && isFinite(d) ? d : 0
        // A skip button is "fresh" for a few seconds from the moment its intro or recap begins.
        const kind = ui.skip?.[0] ?? null
        const at = Date.now()
        if (kind !== this.skipKind) {
          this.skipKind = kind
          this.skipSince = at
        }
        ui.skipFresh.value = kind !== null && at - this.skipSince < SKIP_SHOWN_MS
        // Credits reached and nobody pressed Back: on to the next episode after the countdown.
        const credits = ui.creditsAt
        if (ui.inCredits && !ui.stayInCredits.value && credits !== null && ui.position.value - credits >= AUTO_NEXT_MS) this.autoNext()
        // Skip times need the file's length to pick the right release: ask once it is known.
        const ep = this.episode
        if (ep !== null && ui.duration.value > 0 && this.segmentsFor !== ep.id) {
          this.segmentsFor = ep.id
          const length = ui.duration.value
          s.launch(async (inner) => {
            const found = await inner.guard(this.c.skips.forEpisode(ep.titleKey, ep.season, ep.number, length))
            if (this.episode?.id === ep.id) ui.segments.value = found // not the next one's, when that came first
          })
        }
        if (ui.visible.value && !ui.panelOpen && ui.playing.value && !ui.scrubbing && Date.now() - ui.touched > 4500) {
          ui.visible.value = false
          ui.seeking.value = false
        }
        if (++tick % 20 === 0 && ui.playing.value) this.save()
      }
    })
  }

  /* ---------- the player's events (Player.Listener) ---------- */

  private onPlaybackStateChanged(state: PlaybackState): void {
    if (state === this.lastState) return
    this.lastState = state
    if (state === 'ready') {
      this.playedHere = true
      this.handed = false
    }
    this.elsewhere?.playback(state)
    const ui = this.ui
    ui.buffering.value = state === 'buffering'
    if (state === 'buffering' && this.settled && this.player.playWhenReady) this.stalled()
    // Media3 keeps an error in STATE_IDLE; an engine has a state of its own for it.
    if (state === 'idle' || state === 'ended' || state === 'error') this.settled = false
    if (state === 'ready') {
      this.settled = true
      this.unproven = false
      this.longStall?.cancel()
      this.retries = 0
      ui.error.value = null
    }
    if (state === 'ended') this.onEnded()
  }

  private onTracksChanged(tracks: Tracks): void {
    this.rememberTracks(tracks)
    const lang = this.pendingText
    if (lang !== null && this.hasVideo(tracks) && !tracks.textPending) {
      // Chosen from another version: that language, and nothing downloaded on top.
      this.pendingText = null
      this.gapChecked = true
      this.checkSubs = false
      this.textPreferredFor = this.fileGen
      this.fileTrack(lang, tracks)
    }
    if (this.move !== null && this.fileGen === this.move.gen + 1) {
      // For its picture: no other subtitles on top by themselves.
      this.gapChecked = true
      this.checkSubs = false
      this.textPreferredFor = this.fileGen
    }
    this.applyPreferred(tracks)
    // A track chosen just now was already told (the engine reported the new list at once): that call did the rest.
    if (this.player.tracks.value !== tracks) return
    // The file's own track in the viewer's language turned up after all: it beats a download the
    // player put on by itself (the viewer's own pick stays).
    const ui = this.ui
    if (ui.onlineOn.value && this.autoOnline && SubtitleCheck.fits(this.textInfos(tracks), this.languages[0]!)) {
      ui.onlineOn.value = false
      this.autoOnline = false
      this.offForOnline = false
      this.fileTrack(this.languages[0]!, tracks)
    }
    this.readTracks(tracks)
    this.fillGap(tracks)
    this.checkSubtitles(tracks)
    // What the playing file really is, now that the player has read it.
    this.showVersions()
    this.arrived(tracks)
  }

  private onPlayerError(error: PlayerError): void {
    if (!this.onScreen || this.released) return
    const others = this.elsewhere
    if (others === null || !maybeRefused(error)) return this.failed()
    const gen = this.fileGen
    void others.refusal().then((theirs) => {
      if (!theirs && gen === this.fileGen) this.failed()
    })
  }

  /** The file does not play, and not because another device has the stream. */
  private failed(): void {
    // Network hiccups are common on IPTV lines: retry from where we were a few times before giving up.
    if (!this.onScreen || this.released) return
    const player = this.player
    // A lighter copy that will not play at all (a kind of video this TV cannot show): back to
    // the one before, and never offer it again for this episode.
    const back = this.previous
    const ep = this.episode
    if (this.filmSharp() && this.unproven) {
      this.toRegularFilm(null)
      return
    }
    if (this.unproven && back !== null && ep !== null) {
      this.unproven = false
      this.previous = null
      // This TV cannot show it: not for the next episodes either.
      const cp = this.copy
      if (cp !== null) {
        this.triedCopies.add(cp.id)
        if (cp.listing === this.chosen) {
          this.chosen = null
          const ti = this.title
          if (this.autoSharp && ti !== null) Playback.Quality.choose(ti.key, Playback.Quality.REGULAR)
        }
      }
      this.showVersions()
      Playback.lighter.delete(this.seasonKey(ep))
      this.copy = back.id !== ep.id ? back : null
      this.ui.notice.value = null
      const at = player.currentPosition
      this.lifecycleScope.launch(async () => this.start(this.c.prefs.source.value.episode(back.id, back.container), at))
      return
    }
    if (this.retries++ < 3) {
      const at = player.currentPosition
      const wait = 1200 * this.retries
      this.lifecycleScope.launch(async (s) => {
        await s.delay(wait)
        if (this.onScreen && !this.released && this.ui.elsewhere.value === null) {
          player.prepare()
          player.seekTo(at)
          player.play()
        }
      })
    } else if (this.move !== null && !this.move.back) this.tryVersion()
    else this.ui.error.value = t('play_failed')
  }

  /** A track list with the picture in it: the file has been read (Media3: a group of TRACK_TYPE_VIDEO). */
  private hasVideo(tracks: Tracks): boolean {
    return tracks.video.length > 0 || this.player.videoFormat.value !== null
  }

  /**
   * Media3's own choice from the preferred languages (Playback.kt: films in English sound; subtitles in the
   * viewer's language in all its spellings, [codes]; never an undetermined one). An engine has no such
   * setting, so the same choice is made here, once per file and kind, leaving the viewer's picks alone.
   */
  private applyPreferred(tracks: Tracks): void {
    const player = this.player
    if (tracks.audio.length > 0 && this.audioPreferredFor !== this.fileGen) {
      this.audioPreferredFor = this.fileGen
      // A dubbed version plays its dub, also when the file has the English sound too (Kotlin's startDub).
      const dub = dubbedIn(this.playingSound())
      const english = codes('en')
      const sounds = tracks.audio.filter((it) => it.supported)
      const at = dub === null ? null : TrackList.dub(sounds.map((it) => new TrackInfo(it.language, it.label)), codes(dub))
      // The sound chosen in the panel, now or when this file (or series) played before.
      const wanted = this.wantAudio ?? this.keptSound()
      if (this.wantAudio !== null) this.keepSound(this.wantAudio)
      const wish = wanted === null ? undefined : sounds.find((it) => SubtitleCheck.norm(it.language) === wanted)
      const pick =
        wish !== undefined ? wish : dub === null ? sounds.find((it) => it.language !== null && english.indexOf(it.language.toLowerCase()) >= 0) : at === null ? undefined : sounds[at]
      if (pick && !pick.selected && tracks.audio.length > 1) player.selectTrack('audio', pick.id)
    }
    if (tracks.text.length > 0 && this.textPreferredFor !== this.fileGen && !this.ui.onlineOn.value) {
      this.textPreferredFor = this.fileGen
      const want = codes(this.languages[0]!)
      const pick = tracks.text.find((it) => it.supported && !it.forced && it.language !== null && want.indexOf(it.language.toLowerCase()) >= 0)
      if (pick && !pick.selected) player.selectTrack('text', pick.id)
    }
  }

  /* ---------- opening ---------- */

  private async load(s: Scope): Promise<void> {
    const c = this.c
    const key = this.intent.key
    if (!key) return this.finish()
    const ti = await s.guard(c.catalog.title(key))
    if (ti === null) return this.finish()
    this.title = ti
    const ui = this.ui
    ui.image.value = backdrop(ti) ?? ti.poster
    ui.seriesImage.value = backdrop(ti)
    ui.logo.value = ti.tLogo ?? ''
    const restart = this.intent.restart ?? false
    // Started with a listing, or else the one chosen for this series before (its page, or this player), or
    // else the sharpest this TV shows in the same language, with the same subtitles.
    const asked = this.intent.listing ? this.intent.listing : null
    const stored = Playback.Quality.of(key)
    const all = c.catalog.allVersions(ti)
    if (ti.kind !== KIND_MOVIE) {
      if (asked !== null) Playback.seenText('w:s:' + asked, [])
      const pick = asked ?? Playback.startVersion(c.catalog, ti)
      this.chosen = pick !== null && all.slice(1).some((it) => it.streamId === pick) ? pick : null
      this.autoSharp = asked === null && stored === null && this.chosen !== null
    }
    if (ti.kind === KIND_MOVIE) {
      const saved = await s.guard(c.library.progress(ContentIds.movie(ti.key)))
      // The version watched last time, as long as the provider still has it (another provider numbers them differently).
      const savedStream = saved?.streamId != null && all.some((it) => it.streamId === saved.streamId) ? saved.streamId : null
      const sharpId = Playback.startVersion(c.catalog, ti)
      const sharp = sharpId === null ? null : (all.find((it) => it.streamId === sharpId) ?? null)
      const given = this.intent.stream ? this.intent.stream : null
      // Its own button was pressed ("Persian (dubbed)"): that sound, not the one chosen in this file before.
      if (given !== null) Playback.seenText('w:m:' + given, [])
      this.streamId = given ?? savedStream ?? sharp?.streamId ?? ti.sourceId
      this.container =
        this.intent.container ??
        (saved !== null && savedStream === this.streamId ? saved.container : null) ??
        (sharp !== null && sharp.streamId === this.streamId ? sharp.container : null) ??
        ti.container
      // Picked by the player itself: checked for subtitles, and the regular file is there to go back to.
      this.autoSharp = sharp !== null && this.streamId === sharp.streamId && stored === null && given === null && savedStream === null
      this.checkSubs = this.autoSharp
      this.unproven = this.autoSharp
      ui.title.value = ti.name
      ui.subtitle.value = ti.year !== null ? String(ti.year) : null
      ui.plot.value = ti.lPlot ?? ti.dPlot ?? ti.pPlot
      this.start(c.prefs.source.value.movie(this.streamId, this.container), restart || !saved ? 0 : resumeMs(saved))
      this.showVersions()
    } else {
      if ((await s.guard(c.catalog.episodes(key))).length === 0) await s.guard(c.catalog.detail(key, 0))
      const wanted = this.intent.episode ? await s.guard(c.catalog.episode(this.intent.episode)) : null
      let ep: EpisodeEntity
      let pos: number
      if (wanted !== null) {
        const p = await s.guard(c.library.progress(ContentIds.of(wanted)))
        ep = wanted
        pos = restart || !p ? 0 : resumeMs(p)
      } else {
        const point = await s.guard(c.library.resumePoint(key))
        if (point === null) return this.finish()
        ep = point[0]
        pos = point[1]
      }
      await s.guard(this.startEpisode(ep, restart ? 0 : pos))
      this.showVersions()
    }
  }

  /**
   * What this episode's file is in each listing (resolution, codec, HDR, weight), by listing ([fileFor]: the
   * episode it was asked for), as far as known: the provider's word, and what the player saw. Until it is, what
   * is remembered of the listing will do. A film's files are all in [Catalog.files].
   */
  private readonly files = new Map<number, KnownFile>()
  /** The provider is being asked about the versions. */
  private asking = false
  /** The version in the player: a newly chosen one only counts once its own file is started. */
  private inFile: number | null = null
  private fileFor: string | null = null
  private filesJob: Scope | null = null

  /** The details of all versions for the film or the current episode, in the background; the list is redrawn when they arrive. */
  private askFiles(ti: TitleEntity): void {
    const forWhat = ti.kind === KIND_MOVIE ? ti.key : (this.episode?.id ?? null)
    if (forWhat === null || forWhat === this.fileFor) return
    this.fileFor = forWhat
    this.files.clear()
    this.filesJob?.cancel()
    const c = this.c
    this.asking = ti.kind !== KIND_MOVIE || c.catalog.filesMissing(ti)
    if (!this.asking) return
    this.filesJob = this.lifecycleScope.launch(async (s) => {
      const mine = (): boolean => s.active && this.fileFor === forWhat && !this.released
      if (ti.kind === KIND_MOVIE) {
        await s.guard(c.catalog.askFiles(ti, mine, () => {
          if (mine()) this.showVersions()
        }))
      } else {
        const ep = this.episode
        const got = this.copies ?? (ep === null ? null : await s.guard(copiesOf(c, ep)))
        if (mine())
          got?.forEach((cp) => {
            const id = cp.listing === 0 ? ti.sourceId : cp.listing
            this.files.set(id, (this.files.get(id) ?? KnownFile.NOTHING).told(cp.file))
          })
      }
      if (!mine()) return
      this.asking = false
      this.showVersions()
    })
  }

  /** What is known of the file of version [id]. */
  private fileOf(ti: TitleEntity, id: number): FileInfo | null {
    const kept = this.c.catalog.files
    if (ti.kind === KIND_MOVIE) return kept.get(FileInfos.film(id)).info
    return this.files.get(id)?.info ?? kept.get(FileInfos.series(id)).info
  }

  private versionFiles(): Array<{ address: string | null; file: FileInfo | null }> {
    const ti = this.title
    if (ti === null) return []
    const src = this.c.prefs.source.value
    return this.c.catalog.allVersions(ti).map((v, i) => {
      const file = this.fileOf(ti, v.streamId)
      if (ti.kind === KIND_MOVIE) return { address: src.movie(v.streamId, v.container), file }
      const it = i === 0 ? this.episode : (this.copies?.find((y) => y.listing === v.streamId) ?? null)
      return { address: it === null ? null : src.episode(it.id, it.container), file }
    })
  }

  /** Keeps what the player sees of the playing file: right, where the provider's word may be missing or off. */
  private rememberFile(ti: TitleEntity): void {
    const vf = this.player.videoFormat.value
    if (vf === null || vf.width <= 0) return
    // Only the desktop app's player tells the file's weight; elsewhere it stays the provider's word.
    const seen = fileInfoOf(vf, Math.round((vf.fileBitrate ?? 0) / 1000))
    const id = this.playingListing(ti)
    const kept = this.c.catalog.files
    if (ti.kind === KIND_MOVIE) kept.change(FileInfos.film(id), (it) => it.seen(seen))
    else {
      this.files.set(id, (this.files.get(id) ?? KnownFile.NOTHING).seen(seen))
      kept.change(FileInfos.series(id), (it) => it.seen(fileInfoOf(vf, 0)))
    }
  }

  /** "Subtitles: Dutch, English +12": what a copy with several languages turned out to have when it played, yours first. */
  private subsLine(has: ReadonlySet<string>): string | null {
    if (has.size === 0) return null
    const yours = distinct([...this.languages, 'en'].map((it) => SubtitleCheck.norm(it)).filter((it): it is string => it !== null)).filter((it) => has.has(it))
    const named = yours.concat(Array.from(has).filter((it) => yours.indexOf(it) < 0)).slice(0, Math.min(Math.max(2, yours.length), 3))
    const more = has.size - named.length
    return t('subs_list', named.map((it) => capitalize(languageName(it))).join(', ') + (more > 0 ? ' +' + more : ''))
  }

  /** What the film or series was made in ("eng", as SubtitleCheck.norm writes it); null: not known (yet). */
  private original: string | null = null
  private originalFor: string | null = null

  /** Asks TMDB for [original], once, for a title with a choice of sound or version; the lists are redrawn when it is known. */
  private askOriginal(ti: TitleEntity): void {
    if (this.originalFor === ti.key) return
    this.originalFor = ti.key
    this.original = null
    this.lifecycleScope.launch(async (s) => {
      const lang = SubtitleCheck.norm(await s.guard(this.c.trends.originalLanguage(ti.key, ti.name, ti.year)))
      if (lang === null || this.released) return
      this.original = lang
      this.showVersions()
      this.readTracks(this.player.tracks.value)
    })
  }

  /** What a version's file is, leaving out what its name already says (no "4K" next to "4K"); the codec only when there is nothing else to say. */
  private fileBadges(name: string, f: FileInfo | null | undefined): string[] {
    if (!f) return []
    const unsaid = (parts: Array<string | null>): string[] => parts.filter((p): p is string => p !== null && name.toLowerCase().indexOf(p.toLowerCase()) < 0)
    const out = unsaid([f.resolution, f.hdr, f.rate])
    return out.length > 0 ? out : unsaid([f.codec])
  }

  /**
   * The choices of sound and version in the subtitles panel ([splitByAudio]). A series: its regular listing or a sharper one, which then
   * stays the choice for the series (also on its page). A film: any of its files. Either way the switch
   * happens where you are, at the same moment in the episode or film.
   */
  private showVersions(): void {
    const ti = this.title
    if (ti === null) return
    const ui = this.ui
    const c = this.c
    const all = c.catalog.allVersions(ti)
    if (all.length < 2) {
      this.choices = []
      ui.versions.value = []
      ui.allVersions.value = []
      ui.otherSubs.value = []
      ui.otherAudio.value = []
      this.picture = pictureSubs(all, 0, [0], null, () => new Set(), () => Playback.seenText(this.versionKey(ti, all, 0)), () => true)
      this.showText()
      return
    }
    this.askFiles(ti)
    this.askOriginal(ti)
    const [track, tracks] = this.heardNow(this.player.tracks.value)
    // A series: the listing chosen for it, which counts at once; a film: its file.
    const at = ti.kind === KIND_MOVIE ? all.findIndex((it) => it.streamId === this.streamId) : this.chosen === null ? 0 : all.findIndex((it) => it.streamId === this.chosen)
    const own = at >= 0 && all[at]!.streamId === this.playingListing(ti) && this.hasVideo(this.player.tracks.value)
    const wanted = this.languages.map((it) => SubtitleCheck.norm(it)).filter((it): it is string => it !== null)
    const split = splitByAudio(
      all, at, own ? track : this.wantAudio, own ? tracks : [], (i) => Playback.seenText('a:' + this.versionKey(ti, all, i)), wanted, (q) => Playback.Screen.shows(q), this.original,
    )
    const texts = (i: number): Set<string> => Playback.seenText(this.versionKey(ti, all, i))
    const shows = (q: string): boolean => Playback.Screen.shows(q)
    const seenSounds = (i: number): Set<string> => Playback.seenText('a:' + this.versionKey(ti, all, i))
    const spoken = (own ? track : this.wantAudio) ?? (at < 0 ? null : spokenIn(soundOf(all, at))) ?? this.original
    const picture = pictureSubs(all, at, split.versions, spoken, seenSounds, texts, shows)
    this.picture = picture
    if (own && this.inFile === this.playingListing(ti)) this.rememberFile(ti)
    const known = all.map((it) => this.fileOf(ti, it.streamId))
    const open = all.map((it) => this.asking && !(ti.kind === KIND_MOVIE ? c.catalog.files.get(FileInfos.film(it.streamId)) : (this.files.get(it.streamId) ?? KnownFile.NOTHING)).asked)
    const names = new Map<number, string>()
    // Copies without subtitles in the picture may have some of their own.
    const clean = picture.without.filter((i) => split.versions.indexOf(i) >= 0)
    for (const which of [picture.alike, clean]) versionNames(all, which, (i) => known[i] ?? null, (i) => open[i] === true).forEach((n, at) => names.set(which[at]!, n))
    const lines = all.map((_, i) => (versionParts(all, i)[0] === 'multi' ? this.subsLine(texts(i)) : null))
    const badges = all.map((_, i) => this.fileBadges(names.get(i) ?? '', known[i]))
    this.choices =
      ti.kind === KIND_MOVIE
        ? all.map(
            (v, i) =>
              new TrackOption(names.get(i) ?? '', v.streamId === this.streamId, false, lines[i] ?? null, () => {
                if (!this.moving) this.move = null
                if (v.streamId !== this.streamId) {
                  this.autoSharp = false
                  this.checkSubs = false
                  this.unproven = false
                  this.streamId = v.streamId
                  this.container = v.container
                  const at = this.whereToGoOn()
                  this.lifecycleScope.launch(async () => this.start(c.prefs.source.value.movie(v.streamId, v.container), at))
                  this.showVersions()
                }
              }, badges[i]),
          )
        : all.map((v, i) => {
            const listing = i === 0 ? null : v.streamId
            return new TrackOption(names.get(i) ?? '', listing === this.chosen, false, lines[i] ?? null, () => {
              const ep = this.episode
              if (!this.moving) this.move = null
              if (listing !== this.chosen && ep !== null) {
                this.chosen = listing
                this.autoSharp = false
                Playback.Quality.choose(ti.key, listing ?? Playback.Quality.REGULAR)
                Playback.lighter.delete(this.seasonKey(ep))
                const at = this.whereToGoOn()
                this.lifecycleScope.launch(async (s) => s.guard(this.startEpisode(ep, at)))
                this.showVersions()
              }
            }, badges[i])
          })
    ui.versions.value = picture.alike.map((i) => this.choices[i]!)
    const full = versionNames(all, all.map((_, i) => i), (i) => known[i] ?? null, (i) => open[i] === true)
    ui.allVersions.value = this.choices.map((o, i) => {
      const what = versionParts(all, i)[0]
      const name = (what.startsWith('dub') ? versionLabel(what) + ' \u00b7 ' : '') + full[i]!
      return new TrackOption(name, o.selected, false, this.subsLine(texts(i)), o.select, this.fileBadges(name, known[i]))
    })
    ui.otherAudio.value = split.others.map(
      (o) =>
        new TrackOption(soundLabel(all[o.at]!.sound, o.lang, this.original), false, false, null, () => {
          this.wantAudio = o.lang
          this.choices[o.at]?.select()
        }),
    )
    // One without a name yet is not offered for its subtitles.
    this.otherVersionSubs(new Map(Array.from(names).filter(([, name]) => name !== t('loading'))), all)
    this.showText()
  }

  /* ---------- subtitles in the picture ---------- */

  /**
   * Off, or downloaded subtitles ([then] puts them on), while the picture has subtitles in it: they are part of
   * the film there, so a version without them plays on from the same moment, with the same sound. False when
   * there is none.
   */
  private leavePicture(then: (() => void) | null): boolean {
    const pic = this.picture
    const ti = this.title
    if (pic === null || pic.here === null || pic.without.length === 0 || ti === null) return false
    const all = this.c.catalog.allVersions(ti)
    const id = this.playingListing(ti)
    const [track] = this.heardNow(this.player.tracks.value)
    this.move = {
      gen: this.fileGen, to: -1, rest: pic.without.slice(0, MOVE_TRIES), from: all.findIndex((it) => it.streamId === id), back: false,
      sound: track ?? spokenIn(this.playingSound()) ?? this.original, wantAudio: this.wantAudio, lang: pic.here, position: this.player.currentPosition, then,
    }
    this.tryVersion()
    return true
  }

  /** The next version that may have the picture without subtitles; none left: back to where the viewer was. */
  private tryVersion(): void {
    const m = this.move
    const ti = this.title
    if (m === null || ti === null) return
    const next = m.rest.shift()
    if (next === undefined) {
      this.wantAudio = m.wantAudio
      this.notice(t('subs_in_picture_only', capitalize(languageName(m.lang))))
      this.goTo(m.from)
      return
    }
    this.wantAudio = m.sound
    this.goTo(next, false)
  }

  /** To the version at [at] for its picture. [back]: whatever it turns out to be; else [arrived] checks its sound. */
  private goTo(at: number, back: boolean = true): void {
    const m = this.move
    if (m === null) return
    m.gen = this.fileGen
    m.to = at
    m.back = back
    m.waiting = false
    this.moving = true
    this.choices[at]?.select()
    this.moving = false
  }

  /** The version chosen for its picture is read: does it have the sound that was heard? */
  private arrived(tracks: Tracks): void {
    const m = this.move
    const ti = this.title
    if (m === null || ti === null || this.fileGen === m.gen || !this.hasVideo(tracks)) return
    if (this.fileGen > m.gen + 1) {
      this.move = null // something else plays by now
      return
    }
    const done = (): void => {
      this.move = null
      if (m.then !== null) m.then()
      else if (tracks.text.some((it) => it.selected)) this.player.selectTrack('text', null)
    }
    if (m.back) return done()
    // A series whose other listing does not have this episode: its own file plays.
    const here = this.c.catalog.allVersions(ti)[m.to]?.streamId === this.playingListing(ti)
    const [track, sounds] = this.heardNow(tracks)
    const known = this.picture !== null && this.picture.here === null
    if (here && (m.sound === null || sounds.indexOf(m.sound) >= 0)) {
      if (m.sound !== null && track !== m.sound) {
        const f = tracks.audio.find((it) => it.supported && SubtitleCheck.norm(it.language) === m.sound)
        if (f) this.player.selectTrack('audio', f.id)
      }
      return done()
    }
    if (m.waiting) return
    // Some files name their sounds a moment after the picture starts.
    const look = sounds.length === 0 ? SETTLE_MS : NAMED_MS
    m.waiting = true
    const gen = this.fileGen
    this.lifecycleScope.launch(async (s) => {
      await s.delay(look)
      if (this.released || this.move !== m || gen !== this.fileGen) return
      const late = this.heardNow(this.player.tracks.value)[1]
      // A file that names no sound at all: the provider's word, unless it is a dub.
      if (here && known && (m.sound === null || late.indexOf(m.sound) >= 0 || (late.length === 0 && dubbedIn(this.playingSound()) === null))) return done()
      this.tryVersion()
    })
  }

  /** The moment in the film for the next file: a version that never started has none of its own. */
  private whereToGoOn(): number {
    const at = this.player.currentPosition
    return this.move === null ? at : Math.max(at, this.move.position)
  }

  /** The sound chosen in the panel for the playing file or series, kept for the next time it plays. */
  private keepSound(lang: string): void {
    const key = this.tracksKey()
    if (key !== null) Playback.seenText('w:' + key, [lang])
  }

  private keptSound(): string | null {
    const key = this.tracksKey()
    return key === null ? null : (Array.from(Playback.seenText('w:' + key))[0] ?? null)
  }

  private async startEpisode(ep: EpisodeEntity, positionMs: number): Promise<void> {
    const c = this.c
    const ui = this.ui
    this.episode = ep
    ui.episodes.value = true
    ui.plot.value = ep.plot
    ui.title.value = this.title?.name ?? ''
    ui.subtitle.value = t('episode_line', ep.season, ep.number, ep.name)
    ui.next.value = await c.library.nextEpisode(ep.titleKey, ep.id)
    // Its still is fetched now, so the next-episode card shows it the moment it comes up.
    const still = ui.next.value?.image ?? ui.seriesImage.value
    if (still) prefetch(sized(still, 'w780'))
    ui.seasonLeft.value = await c.library.leftInSeason(ep)
    ui.segments.value = null
    ui.stayInCredits.value = false
    this.segmentsFor = null
    this.lighterRunning = false
    this.longStall?.cancel()
    this.copies = null
    this.copy = null
    this.triedCopies.clear()
    this.stalls.length = 0
    this.toldSlow = false
    this.checkSubs = false
    this.previous = null
    this.unproven = false
    // The episode before this one arrived too slowly a moment ago: start on the listing that did work.
    // After [LIGHTER_FOR_MS] the best copy gets another go, so one slow spell does not cost the evening.
    const light = Playback.lighter.get(this.seasonKey(ep))
    if (light && now() < light[1]) {
      const listing = light[0]
      this.copies = await copiesOf(c, ep)
      this.copy = this.copies?.find((it) => it.listing === listing && it.id !== ep.id) ?? null
      if (this.copy !== null) {
        this.previous = new EpisodeCopy(0, ep.id, ep.container, 0)
        this.unproven = true
      }
    }
    // The sharper listing chosen on the detail page, also for the episodes after this one. When it does not
    // have this episode, the series' own file plays and the viewer is told.
    const pick = this.chosen
    if (this.copy === null && pick !== null) {
      this.copies = await copiesOf(c, ep)
      this.copy = this.copies?.find((it) => it.listing === pick && it.id !== ep.id) ?? null
      if (this.copy !== null) {
        this.previous = new EpisodeCopy(0, ep.id, ep.container, 0)
        this.unproven = true
        this.checkSubs = this.autoSharp
      } else if (!this.autoSharp) this.notice(t('choice_missing'))
    }
    const cp = this.copy
    this.start(c.prefs.source.value.episode(cp?.id ?? ep.id, cp !== null ? cp.container : ep.container), positionMs)
  }

  private seasonKey(ep: EpisodeEntity): string {
    return `${ep.titleKey}:${ep.season}`
  }

  /* ---------- stalls and lighter copies ---------- */

  /**
   * The picture stopped to load while it was playing. Once is a hiccup; [STALLS_TOO_MANY] times in
   * [STALL_WINDOW_MS], or once for longer than [STALL_TOO_LONG_MS], means the file arrives slower than
   * it plays, and no amount of waiting fixes that.
   * The same episode from another of the provider's listings is usually lighter and on another server:
   * carry on there, at the same spot.
   */
  private stalled(): void {
    const player = this.player
    this.elsewhere?.stalled()
    if (this.ui.elsewhere.value !== null) return
    // A film started on its sharper file by the player itself: the regular one, at the same moment.
    if (this.episode === null && this.filmSharp()) {
      this.countStall()
      this.longStall?.cancel()
      this.longStall = this.lifecycleScope.launch(async (s) => {
        await s.delay(STALL_TOO_LONG_MS)
        if (this.settled && player.playWhenReady && player.playbackState.value === 'buffering') this.toRegularFilm('lighter_copy')
      })
      if (this.stalls.length >= STALLS_TOO_MANY) this.toRegularFilm('lighter_copy')
      return
    }
    const ep = this.episode
    if (ep === null) return
    this.countStall()
    // One stop that does not end is the same trouble as several short ones.
    this.longStall?.cancel()
    this.longStall = this.lifecycleScope.launch(async (s) => {
      await s.delay(STALL_TOO_LONG_MS)
      if (this.settled && player.playWhenReady && player.playbackState.value === 'buffering') this.lighter(ep)
    })
    if (this.stalls.length >= STALLS_TOO_MANY) this.lighter(ep)
  }

  private countStall(): void {
    const at = now()
    this.stalls.push(at)
    while (this.stalls.length > 0 && this.stalls[0]! < at - STALL_WINDOW_MS) this.stalls.shift()
  }

  private lighter(ep: EpisodeEntity): void {
    if (this.lighterRunning) return
    this.stalls.length = 0
    this.lighterRunning = true
    this.lifecycleScope.launch(async (s) => {
      try {
        let all = this.copies
        if (all === null) {
          all = (await s.guard(copiesOf(this.c, ep))) ?? []
          this.copies = all
        }
        if (this.released || !this.onScreen || this.episode?.id !== ep.id) return
        const current = this.copy ?? all.find((it) => it.id === ep.id) ?? new EpisodeCopy(0, ep.id, ep.container, 0)
        this.triedCopies.add(current.id)
        const next = Copies.lighter(all, current, this.triedCopies)
        if (next === null) {
          if (!this.toldSlow) {
            this.toldSlow = true
            this.notice(t('slow_provider'))
          }
          return
        }
        this.previous = current
        this.unproven = true
        this.copy = next
        Playback.lighter.set(this.seasonKey(ep), [next.listing, now() + LIGHTER_FOR_MS])
        this.segmentsFor = null // another release: its intro and credits sit elsewhere
        const at = this.player.currentPosition
        this.start(this.c.prefs.source.value.episode(next.id, next.container), at)
        this.notice(t('lighter_copy'))
      } finally {
        this.lighterRunning = false
      }
    })
  }

  /** Playing a film's sharper file that the player picked by itself. */
  private filmSharp(): boolean {
    const ti = this.title
    return this.autoSharp && this.episode === null && ti !== null && this.streamId !== ti.sourceId
  }

  /**
   * Back from the film's sharper file to its regular one, at the same moment. [why]: what the viewer is told
   * (null: nothing, it never showed). It stays that way for this film when the subtitles were the reason.
   */
  private toRegularFilm(why: StringKey | null, remember: boolean = why === null): void {
    const ti = this.title
    if (ti === null) return
    if (!this.filmSharp()) return
    this.autoSharp = false
    this.checkSubs = false
    this.unproven = false
    this.longStall?.cancel()
    this.stalls.length = 0
    if (remember) Playback.Quality.choose(ti.key, Playback.Quality.REGULAR)
    this.streamId = ti.sourceId
    this.container = ti.container
    const at = this.player.currentPosition
    this.lifecycleScope.launch(async () => {
      this.start(this.c.prefs.source.value.movie(ti.sourceId, ti.container), at)
      this.showVersions()
    })
    if (why !== null) this.notice(t(why))
  }

  /* ---------- subtitles: the sharper file's check, the gap, downloads ---------- */

  /**
   * The sharper file the player picked by itself, now read: without the viewer's subtitles (see
   * [SubtitleCheck]) the regular one plays from the same moment, and stays the one for this film or series.
   */
  private checkSubtitles(tracks: Tracks): void {
    if ((!this.checkSubs && !this.checkRegular) || !this.hasVideo(tracks) || tracks.textPending) return
    const fits = SubtitleCheck.fits(this.textInfos(tracks), this.languages[0]!)
    if (this.checkRegular) {
      this.checkRegular = false
      // No better here: the sharper one may play again next time.
      if (!fits && this.title !== null) Playback.Quality.choose(this.title.key, null)
      return
    }
    this.checkSubs = false
    if (fits) return
    // Subtitles from OpenSubtitles keep the sharp picture, when kept on the TV from before or when a
    // match is good enough to fit this file. Otherwise the regular file, which has them for sure.
    const gen = this.fileGen
    this.lifecycleScope.launch(async (s) => {
      // Tracks named a moment late (see [SETTLE_MS]): the sharp file may have the subtitles after all.
      await s.delay(SETTLE_MS)
      if (gen !== this.fileGen || this.released) return
      if (SubtitleCheck.fits(this.textInfos(this.player.tracks.value), this.languages[0]!)) return
      this.autoOnline = true
      if (await s.guard(this.online(this.languages[0]!, true, gen))) return
      if (gen !== this.fileGen || this.released) return
      // Only today's downloads ran out: the sharper version gets another go tomorrow.
      this.toRegular('sharper_no_subs', !this.c.onlineSubs.enabled || this.c.onlineSubs.downloadsLeft())
    })
  }

  /** Back from a sharper file the player picked by itself to the regular one, at the same moment. */
  private toRegular(why: StringKey | null, remember: boolean): void {
    const ti = this.title
    if (ti === null) return
    this.checkRegular = remember
    if (this.episode === null) {
      this.toRegularFilm(why, remember)
      return
    }
    const ep = this.episode
    this.chosen = null
    this.autoSharp = false
    if (remember) Playback.Quality.choose(ti.key, Playback.Quality.REGULAR)
    const at = this.player.currentPosition
    this.lifecycleScope.launch(async (s) => {
      await s.guard(this.startEpisode(ep, at))
      this.showVersions()
    })
    if (why !== null) this.notice(t(why))
  }

  /** Playing a sharper file the player picked by itself (a film's, or a series' listing). */
  private autoSharper(): boolean {
    const listing = this.copy?.listing ?? null
    return this.filmSharp() || (this.episode !== null && this.autoSharp && listing !== null && listing === this.chosen)
  }

  private textInfos(tracks: Tracks): TrackInfo[] {
    // Pictures the desktop app cannot draw are no subtitles here: a download may stand in.
    return tracks.text.filter((f) => f.supported).map((f) => new TrackInfo(f.language, f.label, f.forced || TrackList.forced(f.label)))
  }

  /** The sound playing is in [lang]. */
  private audioIn(tracks: Tracks, lang: string): boolean {
    const want = SubtitleCheck.norm(lang)
    if (want === null) return false
    return tracks.audio.some((f) => f.selected && SubtitleCheck.norm(f.language) === want)
  }

  /**
   * A file without subtitles in the viewer's language, and not in their language either: the best that is
   * there, in this order. Their language from OpenSubtitles; then English, from the file itself or else
   * from OpenSubtitles (English beats nothing). A file of a listing made for the viewer's language that has
   * no subtitle tracks at all is left alone: its subtitles are part of the picture.
   */
  private fillGap(tracks: Tracks): void {
    if (this.gapChecked || !this.hasVideo(tracks) || tracks.textPending) return
    this.gapChecked = true
    if (this.checkSubs) return // a sharper file the player picked: [checkSubtitles] decides
    const ti = this.title
    if (ti === null) return
    const home = this.languages[0]!
    if (this.audioIn(tracks, home)) return
    // They are in the picture already.
    const inside = this.pictureLanguage(ti)
    if (inside !== null && SubtitleCheck.norm(inside) === SubtitleCheck.norm(home)) return
    const text = this.textInfos(tracks)
    // Burned-in subtitles are only expected in the title's own listing for the viewer's language, not in
    // another version of it (an English-audio copy of a film that also has a Dutch listing has none).
    if (text.length === 0) {
      if (ti.lang === 0 && this.playingOwnListing(ti)) return
    } else if (SubtitleCheck.fits(text, home)) return
    const gen = this.fileGen
    this.lifecycleScope.launch(async (s) => {
      // A stream often names its subtitle tracks a moment after the picture starts: look again first,
      // so a file that does have them never costs a download.
      await s.delay(SETTLE_MS)
      if (gen !== this.fileGen || this.released) return
      if (SubtitleCheck.fits(this.textInfos(this.player.tracks.value), home)) return
      this.autoOnline = true
      if (await s.guard(this.online(home, false, gen))) return
      const english = SubtitleCheck.norm('en')
      if (gen !== this.fileGen || this.released || SubtitleCheck.norm(home) === english) return
      if (this.fileTrack('en', this.player.tracks.value) || (await s.guard(this.online('en', false, gen)))) {
        this.notice(t('online_subs_english', languageName(home)))
      }
    })
  }

  /** The language of the subtitles in the playing file's picture, or null. */
  private pictureLanguage(ti: TitleEntity): string | null {
    const all = this.c.catalog.allVersions(ti)
    const id = this.playingListing(ti)
    const at = all.findIndex((it) => it.streamId === id)
    return pictureSubs(all, at, [at], null, () => new Set(), (i) => Playback.seenText(this.versionKey(ti, all, i)), () => true).here
  }

  /** Switches on the file's own (not forced) subtitle track in [lang]; false when it has none. */
  private fileTrack(lang: string, tracks: Tracks): boolean {
    const want = SubtitleCheck.norm(lang)
    for (const f of tracks.text) {
      if (!f.supported || f.forced) continue
      if (SubtitleCheck.norm(f.language) !== want) continue
      this.player.selectTrack('text', f.id)
      return true
    }
    return false
  }

  /**
   * Subtitles in [lang] from OpenSubtitles for what is playing: the ones kept on the TV, or else a download.
   * [strict]: only a match good enough to fit a sharper file (the regular file is the alternative).
   */
  private async online(lang: string, strict: boolean, gen: number): Promise<boolean> {
    const w = this.wanted(lang)
    if (w === null) return false
    const subs = this.c.onlineSubs
    const kept = await subs.saved(w.contentKey, lang)
    if (kept !== null) {
      if (gen === this.fileGen && !this.released) this.showOnline(kept, w)
      return gen === this.fileGen
    }
    if (!subs.enabled) return false
    if (!subs.downloadsLeft()) {
      if (!strict) this.noneLeft()
      return false
    }
    const found = await subs.search(w)
    if (gen !== this.fileGen || this.released) return false
    const vf = this.player.videoFormat.value
    const fps = vf !== null && vf.frameRate > 0 ? vf.frameRate : null
    const quality = (vf?.height ?? 0) >= 1700 ? '4K' : null
    const pick = strict ? SubtitlePick.good(found, fps, quality) : SubtitlePick.best(found, fps, quality)
    if (pick === null) return false
    const r = await subs.download(w, pick)
    if (r instanceof DownloadResult.Done) {
      if (gen === this.fileGen && !this.released) this.showOnline(r.saved, w)
      return gen === this.fileGen
    }
    if (r === DownloadResult.NoneLeft && !strict) this.noneLeft()
    return false
  }

  private noneLeft(): void {
    if (this.toldNoneLeft) return
    this.toldNoneLeft = true
    this.notice(t('online_subs_none_left'))
  }

  /** What to ask OpenSubtitles for: the film, or the episode, by TMDB id when the catalog has one. */
  private wanted(lang: string): SubtitleWanted | null {
    const ti = this.title
    if (ti === null) return null
    const m = /^[ms]:t(\d+)/.exec(ti.key)
    const tmdb = m ? (m[1] as string) : null
    const ep = this.episode
    return ep === null
      ? SubtitleWanted({ contentKey: ti.key, tmdbId: tmdb, episode: false, name: ti.name, year: ti.year, language: lang })
      : SubtitleWanted({ contentKey: `${ep.titleKey}:${ep.season}:${ep.number}`, tmdbId: tmdb, episode: true, name: ti.name, year: ti.year, season: ep.season, number: ep.number, language: lang })
  }

  private showOnline(saved: SavedSubtitles, w: SubtitleWanted): void {
    const ui = this.ui
    const c = this.c
    const vf = this.player.videoFormat.value
    const fps = vf !== null && vf.frameRate > 0 ? vf.frameRate : null
    ui.online.value = new OnlineSubs(saved.cues, SubtitleCues.scale(saved.fps, fps), w.language, w.contentKey)
    // The stored offset is read from storage, which is not instant here: 0 until it is.
    ui.subOffset.value = 0
    this.lifecycleScope.launch(async (s) => {
      const kept = await s.guard(c.onlineSubs.offset(w.contentKey))
      if (ui.online.value?.contentKey === w.contentKey) ui.subOffset.value = kept
    })
    ui.shiftSubs.value = (step: number) => {
      ui.subOffset.value = Math.min(Math.max(ui.subOffset.value + step * TIMING_STEP_MS, -TIMING_MAX_MS), TIMING_MAX_MS)
      void c.onlineSubs.setOffset(w.contentKey, ui.subOffset.value)
    }
    ui.useRegular.value =
      !this.autoSharper() || this.title === null
        ? null
        : new TrackOption(t('use_version', languageName(this.languages[0]!)), false, false, null, () => this.toRegular(null, true))
    this.setOnline(true)
    if (w.language === this.languages[0]) this.notice(t('online_subs_found', languageName(w.language)))
  }

  /** Downloaded subtitles on screen, or not; the file's own tracks go off while they are. */
  private setOnline(on: boolean): void {
    this.ui.onlineOn.value = on
    if (on) {
      this.offForOnline = true
      this.player.selectTrack('text', null)
    }
    this.readTracks(this.player.tracks.value)
  }

  /** A new file: downloaded subtitles belonged to the one before. */
  private dropOnline(): void {
    const ui = this.ui
    ui.online.value = null
    ui.onlineOn.value = false
    ui.shiftSubs.value = null
    ui.useRegular.value = null
    this.autoOnline = false
    // Media3 turns the text track type on again here; an engine has no such switch: the next file's
    // subtitles are chosen anew ([applyPreferred]).
    if (this.offForOnline) this.offForOnline = false
  }

  /** The file playing is the title's own listing, not one of its other versions. */
  private playingOwnListing(ti: TitleEntity): boolean {
    if (ti.kind === KIND_MOVIE) {
      const first = this.c.catalog.allVersions(ti)[0]
      return first === undefined ? true : first.streamId === this.streamId
    }
    return this.copy === null
  }

  /** [tracksKey] of the version at [i], as when it plays. */
  private versionKey(ti: TitleEntity, all: Version[], i: number): string {
    return ti.kind === KIND_MOVIE ? `m:${all[i]!.streamId}` : `s:${i === 0 ? ti.sourceId : all[i]!.streamId}`
  }

  /**
   * The language that is heard, and all the languages the playing file has. In a dubbed version the only
   * track, or one without a language, is the dub, whatever the file says ("eng" is what many are marked).
   */
  private heardNow(tracks: Tracks): [string | null, string[]] {
    const dub = SubtitleCheck.norm(dubbedIn(this.playingSound()))
    const sounds = tracks.audio.filter((it) => it.supported)
    const lang = (it: { language: string | null }): string | null => (dub !== null && sounds.length === 1 ? dub : (SubtitleCheck.norm(it.language) ?? dub))
    const on = sounds.find((it) => it.selected)
    return [on === undefined ? null : lang(on), distinct(sounds.map(lang).filter((it): it is string => it !== null))]
  }

  /** Where the subtitle languages of the playing file are kept: per film file, or per series listing (its episodes are alike). */
  private tracksKey(): string | null {
    const ti = this.title
    if (ti === null) return null
    return ti.kind === KIND_MOVIE ? `m:${this.streamId}` : `s:${this.copy?.listing ?? ti.sourceId}`
  }

  /** Notes which sounds and subtitle languages this file has, so the other versions' panels can offer them. */
  private rememberTracks(tracks: Tracks): void {
    if (!this.hasVideo(tracks)) return
    const key = this.tracksKey()
    if (key === null) return
    const langs = distinct(
      this.textInfos(tracks)
        .filter((it) => !it.forced)
        .map((it) => SubtitleCheck.norm(it.language))
        .filter((it): it is string => it !== null),
    )
    if (!tracks.textPending) Playback.seenText(key, langs)
    const heard = this.heardNow(tracks)[1]
    if (heard.length > 0) Playback.seenText('a:' + key, heard)
  }

  /**
   * "Dutch · Several languages": subtitles in the viewer's language (or English) that another version of
   * this title has and the playing file has not. Known only for versions that played before on this TV;
   * choosing one switches to that version at the same moment and turns the subtitles on. Only versions with
   * the sound that is heard now ([names]): subtitles never change what you hear.
   */
  private otherVersionSubs(names: ReadonlyMap<number, string>, all: Version[]): void {
    const ui = this.ui
    if (this.title === null) {
      ui.otherSubs.value = []
      return
    }
    const ti = this.title
    const here = new Set(
      this.textInfos(this.player.tracks.value)
        .filter((it) => !it.forced)
        .map((it) => SubtitleCheck.norm(it.language))
        .filter((it): it is string => it !== null),
    )
    const wanted = distinct([this.languages[0]!, 'en'].map((it) => SubtitleCheck.norm(it)).filter((it): it is string => it !== null))
    const out: TrackOption[] = []
    names.forEach((name, i) => {
      if (this.choices[i]?.selected === true) return
      const has = Playback.seenText(this.versionKey(ti, all, i))
      wanted
        .filter((it) => has.has(it) && !here.has(it))
        .forEach((lang) => {
          out.push(
            new TrackOption(t('subs_in_version', capitalize(languageName(lang)), name), false, false, null, () => {
              this.pendingText = lang
              this.choices[i]?.select()
            }),
          )
        })
    })
    ui.otherSubs.value = out
  }

  /** Fills the panel's list with what OpenSubtitles has for this film or episode: a tab for each of the viewer's first languages and English. */
  private searchOnline(): void {
    const ui = this.ui
    const langs = distinctBy([...this.languages.slice(0, ONLINE_LANGUAGES), 'en'], (it) => SubtitleCheck.norm(it))
    const gen = this.fileGen
    ui.onlineResults.value = []
    ui.onlineSearching.value = true
    this.lifecycleScope.launch(async (s) => {
      const vf = this.player.videoFormat.value
      const fps = vf !== null && vf.frameRate > 0 ? vf.frameRate : null
      const quality = (vf?.height ?? 0) >= 1700 ? '4K' : null
      const tabs: OnlineTab[] = []
      for (const lang of langs) {
        const w = this.wanted(lang)
        if (w === null) continue
        const found = await s.guard(this.c.onlineSubs.search(w))
        const name = capitalize(languageName(lang))
        const files = SubtitlePick.ranked(found, fps, quality)
          .slice(0, ONLINE_SHOWN)
          .map((cand, i) => {
            // The likeliest first, and named as such; the file's own name only says something to some.
            const badges = [
              fps === null ? null : t(SubtitlePick.fpsFits(cand.fps, fps) ? 'sub_fits' : 'sub_other_speed'),
              cand.hearingImpaired ? t('sub_hearing') : cand.downloads > 0 ? formatInt(cand.downloads) + '×' : null,
            ].filter((it): it is string => it !== null)
            return new TrackOption(i === 0 ? t('best_match') : t('option_n', i + 1), false, false, cand.release.trim() === '' ? name : cand.release, () => this.pickOnline(w, cand), badges)
          })
        tabs.push({ language: name, files })
      }
      if (gen !== this.fileGen || this.released) return
      ui.onlineTab.value = Math.max(0, tabs.findIndex((it) => it.files.length > 0))
      ui.onlineResults.value = tabs
      ui.onlineSearching.value = false
    })
  }

  /** A subtitle file the viewer picked from the online list: downloaded (one of today's) and shown. */
  private pickOnline(w: SubtitleWanted, cand: SubCandidate): void {
    const gen = this.fileGen
    this.lifecycleScope.launch(async (s) => {
      const r = await s.guard(this.c.onlineSubs.download(w, cand))
      if (r instanceof DownloadResult.Done) {
        if (gen === this.fileGen && !this.released) {
          const show = (): void => {
            this.autoOnline = false
            this.showOnline(r.saved, w)
          }
          if (!this.leavePicture(show)) show()
        }
      } else if (r === DownloadResult.NoneLeft) {
        this.toldNoneLeft = false
        this.noneLeft()
      } else this.notice(t('online_failed'))
    })
  }

  private notice(text: string): void {
    const ui = this.ui
    ui.notice.value = text
    this.noticeJob?.cancel()
    this.noticeJob = this.lifecycleScope.launch(async (s) => {
      await s.delay(8000)
      ui.notice.value = null
    })
  }

  /* ---------- playing ---------- */

  private playingListing(ti: TitleEntity): number {
    return ti.kind === KIND_MOVIE ? this.streamId : (this.copy?.listing ?? ti.sourceId)
  }

  /** What is heard in the version that plays, as far as the provider says ("original", "dub:fa"). */
  private playingSound(): string | null {
    const ti = this.title
    if (ti === null) return null
    const all = this.c.catalog.allVersions(ti)
    const id = this.playingListing(ti)
    return soundOf(all, all.findIndex((it) => it.streamId === id))
  }

  private start(url: string, positionMs: number): void {
    const ui = this.ui
    this.playedHere = false
    this.handed = false
    this.retries = 0
    ui.error.value = null
    this.settled = false
    this.gapChecked = false
    this.fileGen++
    this.dropOnline()
    ui.onlineResults.value = null
    ui.onlineOpen.value = false
    this.inPlayer = this.episode
    this.inFile = this.title === null ? null : this.playingListing(this.title)
    const player = this.player
    player.setMediaItem({ ...Playback.item(url, ui.title.value, ui.subtitle.value), startPositionMs: Math.max(positionMs, 0) })
    // The stream went to another device while this file was being looked up: it waits behind the question.
    const here = ui.elsewhere.value === null
    if (here) player.prepare()
    ui.position.value = Math.max(positionMs, 0)
    ui.duration.value = 0
    ui.switching.value = false
    player.playWhenReady = true
    if (here) this.show()
  }

  /* ---------- one stream, several devices ---------- */

  private shareStream(): void {
    const room = this.c.room as Room | undefined
    if (room === undefined) return
    const ui = this.ui
    const others = new Elsewhere(room, {
      quiet: () => false,
      stop: () => {
        const at = this.place()
        if (at !== null) ui.position.value = at.at ?? 0
        if (this.playedHere) this.save()
        this.handed = true
        this.scrubJob?.cancel()
        this.longStall?.cancel()
        ui.scrubTo.value = null
        ui.notice.value = null
        ui.error.value = null
        ui.visible.value = false
        ui.tracksOpen.value = false
        ui.speedOpen.value = false
        this.player.stop()
        return at
      },
      go: (given, back) => {
        this.lifecycleScope.launch((s) => this.goOn(s, given, back))
      },
    })
    this.elsewhere = others
    this.stops.push(
      others.shown.subscribe((it) => {
        ui.elsewhere.value = it
        ui.stillWatching.value = it !== null
        if (it !== null) this.stillJob?.cancel()
      }),
    )
  }

  watchHere(): void {
    void this.elsewhere?.here()
  }

  /** What is on, for the device that takes over. */
  private place(): Given | null {
    const what = this.contentId()
    if (what === null) return null
    const now = this.playedHere ? this.player.currentPosition : 0
    // The next episode is on its way, and the player still holds the one before.
    const at = this.episode?.id !== this.inPlayer?.id ? 0 : now > 0 ? now : this.ui.position.value
    return { what, who: this.c.profiles.active.value?.syncId ?? null, at: Math.max(0, Math.round(at)) }
  }

  private contentId(): string | null {
    if (this.episode !== null) return ContentIds.of(this.episode)
    return this.title === null ? null : ContentIds.movie(this.title.key)
  }

  /** The stream is this device's (again): on from where the other one was, when that was the same title and person. */
  private async goOn(s: Scope, given: Given | null, back: boolean): Promise<void> {
    const c = this.c
    const ti = this.title
    if (ti === null) return
    const mine = given !== null && given.at !== null && given.who === (c.profiles.active.value?.syncId ?? null) ? given : null
    const own = this.ui.position.value
    let ep = this.episode
    let at = own
    if (mine !== null && mine.what === this.contentId()) {
      if (back || (!this.playedHere && !(this.intent.restart ?? false))) at = mine.at as number
    } else if (back && ep !== null) {
      // They went on to another episode, or have closed it by now.
      const there = mine === null ? undefined : (await s.guard(c.catalog.episodes(ti.key))).find((it) => ContentIds.of(it) === mine.what)
      const next = there === undefined && mine === null ? await s.guard(this.later(() => c.library.resumePoint(ti.key))) : null
      if (there !== undefined) {
        ep = there
        at = (mine as Given).at as number
      } else if (next !== null) {
        ep = next[0]
        at = next[1]
      }
    } else if (back && mine === null) {
      const saved = await s.guard(this.later(() => c.library.progress(ContentIds.movie(ti.key))))
      if (saved !== null && saved.positionMs > own) at = resumeMs(saved)
    }
    if (this.released) return
    if (ep !== null && ep.id !== this.episode?.id) return this.startEpisode(ep, at)
    this.ui.position.value = at
    this.retries = 0
    this.settled = false
    this.player.prepare()
    this.player.seekTo(at)
    this.player.play()
    this.show()
  }

  /** [read] once what the other devices watched has come in, or without it when that takes long. */
  private async later<T>(read: () => Promise<T>): Promise<T> {
    await Promise.race([this.c.household.sync().catch(() => {}), new Promise((done) => setTimeout(done, 2500))])
    return read()
  }

  private onEnded(): void {
    // The next episode is on its way already: this is the end of the one before.
    if (this.ui.switching.value) return
    this.save(true)
    if (this.ui.next.value !== null) this.autoNext()
    else this.finish()
  }

  /** The next episode starting by itself. After three in a row that nobody touched the remote for, ask first. */
  private autoNext(): void {
    const ui = this.ui
    if (ui.stillWatching.value) return
    if (this.sleepCheck && ++this.unattended >= 3) {
      this.save(true)
      ui.stillWatching.value = true
      this.player.pause()
      ui.visible.value = false
      ui.tracksOpen.value = false
      ui.speedOpen.value = false
      // Nobody answers: they are asleep or gone. Leave the app so the stream is freed and the TV can sleep.
      this.stillJob?.cancel()
      this.stillJob = this.lifecycleScope.launch(async (s) => {
        await s.delay(5 * 60_000)
        if (ui.stillWatching.value) finishAffinity()
      })
      return
    }
    this.playNext()
  }

  private keepWatching(): void {
    this.stillJob?.cancel()
    this.ui.stillWatching.value = false
    this.unattended = 0
    this.playNext()
  }

  /** "Next episode" pressed by the viewer. Pressed again while it is on its way, it does nothing more. */
  private nextPressed(): void {
    if (this.ui.error.value === null && this.nextGuard.holdsNext(now())) return
    this.playNext()
  }

  private playNext(): void {
    const ui = this.ui
    const n = ui.next.value
    if (n === null) return
    if (ui.switching.value) return
    this.nextGuard.begin(now())
    this.save(true)
    ui.switching.value = true
    ui.visible.value = false
    // Every film and episode starts at normal speed. (Android also gives the TV its own sound back here.)
    ui.speed.value = 1
    this.player.setPlaybackSpeed(1)
    this.lifecycleScope.launch(async (s) => s.guard(this.startEpisode(n, 0)))
  }

  private restart(): void {
    this.player.seekTo(0)
    this.player.play()
    this.show()
  }

  /**
   * Plays at [speed] for the rest of this film or episode; the next one starts at normal speed. (Android
   * also opens the file again with its sound decoded in the app, as Dolby and DTS sent to the TV as they
   * are cannot change speed; here the TV's player does the sound, and the speeds offered are the ones it
   * plays: Engine.capabilities.speeds.)
   */
  private setSpeed(speed: number): void {
    if (this.released || speed === this.ui.speed.value) return
    this.ui.speed.value = speed
    this.player.setPlaybackSpeed(speed)
    this.show()
  }

  private toggle(): void {
    if (this.player.isPlaying.value) this.player.pause()
    else this.player.play()
    this.show()
  }

  private show(): void {
    this.ui.visible.value = true
    this.ui.touched = Date.now()
  }

  /** A computer's mouse moved over the film (player/mouse.ts): the controls come, as at a key. */
  private pointerShows(): void {
    if (this.ui.stillWatching.value || this.ui.panelOpen) return
    this.unattended = 0
    this.show()
  }

  /** A tap beside the controls on a phone (player/mouse.ts): they go, as at Back. */
  private pointerHides(): void {
    if (this.ui.stillWatching.value || this.ui.panelOpen || this.ui.scrubbing) return
    this.ui.visible.value = false
  }

  /**
   * Skipping, the way streaming apps do it: the bar and the clock move instantly and speed up the longer
   * you keep going; the stream is only asked to jump once, shortly after the last press (or on OK).
   */
  private scrub(forward: boolean, repeat: number): void {
    const player = this.player
    const dur = player.duration
    if (dur === TIME_UNSET || !(dur > 0) || !isFinite(dur)) return
    const at = Date.now()
    this.scrubStreak = at - this.lastScrubAt < 450 ? this.scrubStreak + 1 : 0
    this.lastScrubAt = at
    const pace = Math.max(repeat, this.scrubStreak)
    const step = pace < 4 ? 10_000 : pace < 10 ? 30_000 : pace < 20 ? 60_000 : 180_000
    const ui = this.ui
    const from = ui.scrubTo.value ?? player.currentPosition
    ui.scrubTo.value = Math.min(Math.max(from + (forward ? step : -step), 0), Math.max(dur - 3000, 0))
    this.show()
    this.scrubJob?.cancel()
    this.scrubJob = this.lifecycleScope.launch(async (s) => {
      await s.delay(900)
      this.commitScrub()
    })
  }

  private commitScrub(): void {
    this.scrubJob?.cancel()
    const ui = this.ui
    const to = ui.scrubTo.value
    if (to === null) return
    this.player.seekTo(to)
    ui.position.value = to
    ui.scrubTo.value = null
    this.player.play()
    this.show()
    ui.seeking.value = true
    this.watchForPicture()
  }

  /**
   * After a jump the picture sometimes does not come back: the TV's decoder fails to restart (sound and
   * clock continue, screen black), or the stream stays stuck loading. If no frame shows up within a few
   * seconds, reopen the stream at that position, once.
   */
  private watchForPicture(): void {
    this.awaitingFrame = true
    this.frameWatch?.cancel()
    const player = this.player
    this.frameWatch = this.lifecycleScope.launch(async (s) => {
      const stuck = () => this.awaitingFrame && this.onScreen && !this.released && !this.ui.scrubbing && this.ui.elsewhere.value === null
      await s.delay(5000)
      if (!stuck()) return
      // Decoder came back without a picture: rebuild it. Still loading: give the stream a little longer.
      if (player.playbackState.value !== 'ready') {
        await s.delay(8000)
        if (!stuck()) return
      }
      const at = player.currentPosition
      player.stop()
      player.prepare()
      player.seekTo(at)
      player.play()
    })
  }

  private cancelScrub(): void {
    this.scrubJob?.cancel()
    this.ui.scrubTo.value = null
  }

  /** Paused, not loading or stopped: the place is kept and passed on, to go on with on another device. */
  private paused(): void {
    // "Are you still watching?" pauses too: that episode was kept as finished.
    if (!this.ui.stillWatching.value) this.save()
    this.c.household.paused()
  }

  /** What plays counts for the stats. */
  private readonly played = new PlayTime(now, (key, ms) => this.c.scope.launch(() => this.c.library.played(key, ms)))

  private save(ended: boolean = false): void {
    if (this.released || this.handed || (this.ui.elsewhere.value !== null && !this.playedHere)) return
    const ti = this.title
    if (ti === null) return
    const ep = this.inPlayer
    if (ep === null && this.episode !== null) return // still being looked up: there is no place to keep yet
    const player = this.player
    const d = player.duration
    const dur = d !== TIME_UNSET && d > 0 && isFinite(d) ? d : 0
    const at = player.currentPosition
    const seen = ended || (ep !== null && ep.id === this.segmentsFor && seenToCredits(at, dur, this.ui.creditsAt))
    const pos = seen && dur > 0 ? dur : at
    const c = this.c
    const streamId = this.streamId
    const container = this.container
    c.scope.launch(async () => {
      if (ep !== null) await c.library.saveEpisode(ep, pos, dur)
      else await c.library.saveMovie(ti, streamId, container, pos, dur)
    })
  }

  /** The lines of the subtitles that are on which only the hard of hearing need, and which track that is. */
  private readonly soundLines = new Set<string>()
  private soundLinesOf: string | null = null

  /** One subtitle track of this file, or of the same listing's next episode: its place among the others and its language. */
  private textId(tracks: Tracks, i: number): string {
    return `${i}/${tracks.text.length}/${tracks.text[i]?.language ?? 'und'}`
  }

  /**
   * Many files do not mark which subtitles are for the hard of hearing. Their lines give them away ("[door
   * slams]"): after three different ones the track is called "(CC)" from then on. Only its name: which
   * subtitles come on by themselves does not change by it.
   */
  private hear(cues: readonly Cue[]): void {
    const lines = cues.map((it) => it.text).filter((it) => TrackList.soundLine(it))
    if (lines.length === 0) return
    const tracks = this.player.tracks.value
    const at = tracks.text.findIndex((it) => it.selected)
    const key = this.tracksKey()
    if (at < 0 || key === null) return
    const id = this.textId(tracks, at)
    if (`${key} ${id}` !== this.soundLinesOf) {
      this.soundLinesOf = `${key} ${id}`
      this.soundLines.clear()
    }
    if (this.soundLines.size < SOUND_LINES) lines.forEach((it) => this.soundLines.add(it))
    // Names do not change under the viewer's eyes: with the panel open, the next such line does it.
    if (this.soundLines.size < SOUND_LINES || this.ui.tracksOpen.value) return
    const known = Playback.seenText('c:' + key)
    if (known.has(id)) return
    Playback.seenText('c:' + key, Array.from(known).concat(id))
    this.readTracks(tracks)
  }

  private readTracks(tracks: Tracks): void {
    const ui = this.ui
    const player = this.player
    const key = this.tracksKey()
    const learned = key === null ? new Set<string>() : Playback.seenText('c:' + key)
    // The only sound of a file that does not name it: what the version is ("Original", "Persian (dubbed)").
    const heard = this.playingSound()
    const dub = SubtitleCheck.norm(dubbedIn(heard))
    const isDub = (info: TrackInfo, only: boolean): boolean => dub !== null && (only || (SubtitleCheck.norm(info.language) ?? (info.name === null ? dub : null)) === dub)
    const said = spokenIn(heard)
    const unnamed = (info: TrackInfo, only: boolean): boolean => only && info.language === null && info.name === null
    // "English (original)": the sound it was made with, not someone talking about it or describing it.
    const original = this.original
    const isOriginal = (info: TrackInfo): boolean => original !== null && SubtitleCheck.norm(info.language) === original && !info.hearingImpaired && !TrackList.spokenOver(info.name)
    const options = (type: 'audio' | 'text'): TrackOption[] => {
      interface Found {
        info: TrackInfo
        label: string
        kind: string | null
        badges: string[]
        selected: boolean
        select: () => void
      }
      const found: Found[] = []
      tracks[type].forEach((f, i) => {
        if (!f.supported) return
        const info = new TrackInfo(f.language, f.label, f.forced || TrackList.forced(f.label), f.hearingImpaired || TrackList.hearingImpaired(f.label) || (type === 'text' && learned.has(this.textId(tracks, i))))
        const shown = displayLanguage(trackLanguage(f.language))
        const lang = shown !== null ? capitalize(shown) : null
        // What kind of track it is in our own words; otherwise the file's own name when it adds something.
        const kind = info.forced
          ? t('track_forced')
          : info.hearingImpaired
            ? type === 'audio' ? t('track_sdh') : null
            : lang !== null && f.language !== null
              ? TrackList.extra(f.label, languageNames(f.language).concat(type === 'audio' && isOriginal(info) ? TrackList.ORIGINAL : []))
              : null
        // "English (CC)": how streaming services mark subtitles that also say what you would hear.
        const plain = lang ?? f.label ?? t('track_n', i + 1)
        const name = type === 'text' && info.hearingImpaired && !TrackList.hearingImpaired(plain) ? plain + ' (CC)' : plain
        const label = [name, kind].filter((it): it is string => it !== null).join(' · ')
        found.push({ info, label, kind, badges: type === 'audio' ? LiveSession.audioBadges(f) : [], selected: f.selected, select: () => {
          if (type === 'audio') {
            const lang = SubtitleCheck.norm(f.language)
            this.wantAudio = lang
            if (lang !== null) this.keepSound(lang)
          }
          player.selectTrack(type, f.id)
        } })
      })
      const infos = found.map((it) => it.info)
      const folded = TrackList.folded(infos, this.languages)
      const order = TrackList.order(infos, this.languages)
      const labels = TrackList.distinct(
        order.map((i) => {
          const f = found[i]!
          if (type !== 'audio') return f.label
          if (isDub(f.info, found.length === 1)) return soundLabel(heard, dub, original)
          if (unnamed(f.info, found.length === 1)) return soundLabel(heard, said, original)
          return isOriginal(f.info) ? [soundLabel(null, original, original), f.kind].filter((it) => it !== null).join(' · ') : f.label
        }),
      )
      return order.map((i, n) => new TrackOption(labels[n]!, found[i]!.selected, folded.has(i), null, found[i]!.select, found[i]!.badges))
    }
    ui.audio.value = options('audio')
    if (ui.audio.value.length > 0 && this.title !== null) this.askOriginal(this.title)
    ui.searchOnline.value = this.c.onlineSubs.enabled && this.title !== null ? () => this.searchOnline() : null
    this.fileText = options('text')
    this.showText()
  }

  /**
   * The choices under Subtitles: Off, those in the picture, the file's own, a download. The ones in the picture
   * go off by playing another version; without one they stay, and the line says so.
   */
  private showText(): void {
    const ui = this.ui
    const player = this.player
    const online = ui.online.value
    // The file's own tracks: choosing one puts the downloaded subtitles away.
    const text = this.fileText.map((o) =>
      online === null
        ? o
        : o.copy({
            selected: o.selected && !ui.onlineOn.value,
            select: () => {
              ui.onlineOn.value = false
              o.select()
              this.readTracks(player.tracks.value)
            },
          }),
    )
    const downloaded =
      online === null
        ? []
        : [
            new TrackOption(t('track_online', capitalize(languageName(online.language))), ui.onlineOn.value, false, null, () => {
              this.autoOnline = false
              this.setOnline(true)
            }),
          ]
    const own = text.concat(downloaded)
    const none = !own.some((it) => it.selected)
    const off = (): void => {
      ui.onlineOn.value = false
      player.selectTrack('text', null)
      this.readTracks(player.tracks.value)
    }
    const pic = this.picture
    const inside = pic === null ? null : pic.here
    const label = (lang: string): string => t('subs_in_picture', capitalize(languageName(lang)))
    const picture =
      inside !== null
        ? [new TrackOption(label(inside), none, false, pic!.without.length === 0 ? t('subs_in_picture_stay') : null, off)]
        : (pic?.others ?? []).map((o) => new TrackOption(label(o.lang), false, false, null, () => this.toPicture(o.at, o.lang)))
    const all = picture.concat(own)
    ui.text.value =
      all.length === 0
        ? []
        : inside !== null && pic!.without.length === 0
          ? all
          : [
              new TrackOption(t('off'), inside === null && none, false, null, () => {
                if (!this.leavePicture(null)) off()
              }),
            ].concat(all)
  }

  /** The version that has subtitles in [lang] in its picture, with the sound that is heard. */
  private toPicture(at: number, lang: string): void {
    const [track] = this.heardNow(this.player.tracks.value)
    this.move = { gen: this.fileGen, to: at, rest: [], from: at, back: true, sound: track, wantAudio: this.wantAudio, lang, position: this.player.currentPosition, then: null }
    this.wantAudio = track ?? this.wantAudio
    this.goTo(at)
  }

  override dispatchKeyEvent(event: KeyEvent): boolean {
    const ui = this.ui
    const c = this.c
    // A reminder in the corner ("Remind me"): OK goes to its channel (where you were stays saved), Back puts it away.
    if (!ui.stillWatching.value && reminderKey(c, event, (ch) => Playback.live(ch.main.id))) return true
    // A match alert in the corner: OK plays the goal again (or goes to the match), Back puts it away.
    if (!ui.stillWatching.value && alertKey(event)) return true
    if (event.action !== 'down') return super.dispatchKeyEvent(event)
    this.unattended = 0
    const key = event.key
    if (ui.stillWatching.value) {
      if (key === Key.BACK) {
        this.finish()
        return true
      }
      return super.dispatchKeyEvent(event)
    }
    // Presses after "Next episode", while that one is on its way: none of them is for the new episode.
    if (key === Key.DPAD_CENTER) {
      if (ui.error.value === null && this.nextGuard.holdsOk(now())) return true
    } else if (key !== Key.MEDIA_NEXT) this.nextGuard.move()
    const wasVisible = ui.visible.value
    const floating = ui.floating // as it was before this key
    ui.touched = Date.now()
    const player = this.player
    // The floating button: OK presses it; Back during the credits keeps you in the credits.
    if (floating !== null && !wasVisible && !ui.scrubbing) {
      const ok = key === Key.DPAD_CENTER
      if (ok && floating instanceof FloatingSkip) {
        player.seekTo(floating.to)
        ui.position.value = floating.to
        return true
      }
      if (ok && floating instanceof FloatingNext && !ui.onKeep) {
        this.nextPressed()
        return true
      }
      if (key === Key.BACK && floating instanceof FloatingNext) {
        ui.stayInCredits.value = true
        return true
      }
    }
    // An intro or recap is playing but its button has stepped aside: the first OK, Up or Down only brings
    // it back (with the controls), already selected, so a second OK skips.
    if (floating === null && !wasVisible && !ui.scrubbing && ui.skip !== null && (key === Key.DPAD_CENTER || key === Key.DPAD_UP || key === Key.DPAD_DOWN)) {
      this.show()
      return true
    }
    const arrow = key === Key.DPAD_UP || key === Key.DPAD_DOWN || key === Key.DPAD_LEFT || key === Key.DPAD_RIGHT
    if (floating instanceof FloatingNext && !wasVisible && arrow) return super.dispatchKeyEvent(event)
    if (ui.inCredits) ui.stayInCredits.value = true
    switch (key) {
      case Key.MEDIA_PLAY_PAUSE:
      case Key.MEDIA_PLAY:
      case Key.MEDIA_PAUSE:
        this.toggle()
        return true
      case Key.MEDIA_FAST_FORWARD:
        this.scrub(true, event.repeatCount)
        return true
      case Key.MEDIA_REWIND:
        this.scrub(false, event.repeatCount)
        return true
      case Key.MEDIA_NEXT:
        if (event.repeatCount === 0) this.nextPressed()
        return true
      case Key.BACK:
        if (ui.tracksOpen.value && ui.onlineOpen.value) {
          ui.onlineOpen.value = false
          return true
        }
        if (ui.tracksOpen.value) {
          ui.tracksOpen.value = false
          return true
        }
        if (ui.speedOpen.value) {
          ui.speedOpen.value = false
          return true
        }
        if (ui.scrubbing) {
          this.cancelScrub()
          return true
        }
        // On a phone a tap puts the controls away, and Back (its gesture) leaves the film at once.
        if (wasVisible && player.isPlaying.value && focusEngine.mouse !== 'touch') {
          ui.visible.value = false
          return true
        }
        break
      default:
        break
    }
    if (ui.panelOpen) return super.dispatchKeyEvent(event)
    if (!wasVisible || ui.scrubbing || ui.seeking.value) {
      switch (key) {
        case Key.DPAD_LEFT:
          this.scrub(false, event.repeatCount)
          return true
        case Key.DPAD_RIGHT:
          this.scrub(true, event.repeatCount)
          return true
        case Key.DPAD_CENTER:
          if (ui.scrubbing) {
            this.commitScrub()
            return true
          }
          if (!wasVisible || ui.seeking.value) {
            this.toggle()
            return true
          }
          break
        case Key.DPAD_UP:
        case Key.DPAD_DOWN:
          if (ui.scrubbing) this.commitScrub()
          ui.seeking.value = false // to the buttons
          if (!wasVisible) {
            this.show()
            return true
          }
          break
        default:
          break
      }
    }
    ui.visible.value = true
    return super.dispatchKeyEvent(event)
  }

  /** The film goes on without the app: iOS may end the app meanwhile. */
  override onUserLeaveHint(): void {
    this.played.stop()
    this.save()
  }

  private releasePlayer(): void {
    if (this.released) return
    this.played.stop()
    this.save()
    this.released = true
    this.elsewhere?.leave()
    this.scrubJob?.cancel()
    this.stops.forEach((s) => s())
    this.stops = []
    this.player.release()
  }

  /** A replay fetched from a notification: the film stops for the download, and goes on after the replay. */
  private readonly replayHolder: Replays.Holder = {
    hold: () => {
      if (!this.released) {
        this.wasPlaying = this.player.playWhenReady
        this.save()
        this.player.stop()
      }
    },
    release: () => {
      const state = this.player.playbackState.value
      if (!this.released && this.ui.elsewhere.value === null && (state === 'idle' || state === 'error')) {
        this.player.playWhenReady = this.wasPlaying
        this.player.prepare()
      }
    },
    forget: () => {}, // onStart picks it up when the replay is closed
  }

  override onStart(): void {
    super.onStart()
    this.onScreen = true
    if (!this.released) this.elsewhere?.enter()
    Replays.holder = this.replayHolder
    // Coming back to a player that was stopped in the background: pick the stream up again.
    const state = this.player.playbackState.value
    if (!this.released && this.ui.elsewhere.value === null && this.title !== null && (state === 'idle' || state === 'error') && this.player.mediaItem !== null) {
      // Paused when the screensaver came on: back on the same frame, still paused.
      this.player.playWhenReady = this.wasPlaying
      this.player.prepare()
    }
  }

  override onPause(): void {
    super.onPause()
    // Closing the player frees the stream right away, before the next screen asks for one.
    if (this.isFinishing) this.releasePlayer()
  }

  override onStop(): void {
    super.onStop()
    this.onScreen = false
    if (Replays.holder === this.replayHolder) Replays.holder = null
    this.played.stop()
    // Stop, not pause: pause keeps the connection open.
    if (!this.released) {
      this.wasPlaying = this.player.playWhenReady
      this.save()
      this.player.stop()
      this.elsewhere?.leave()
    }
    // c.watchNext.publish(): Google TV's "Continue watching" row, Android only.
  }

  override onDestroy(): void {
    super.onDestroy()
    this.releasePlayer()
  }
}

export class VodActions {
  constructor(
    readonly keepWatching: () => void,
    readonly speed: (speed: number) => void,
    readonly watchHere: () => void = () => {},
  ) {}
}

/* ---------- helpers that Kotlin gets from Media3, Locale and Coil ---------- */

/** Kotlin's `FileInfo.of(format, kbps)`: what the player itself sees in the playing file. */
export function fileInfoOf(f: VideoFormat, kbps: number): FileInfo {
  const codec = LiveSession.codecName(f.codec)
  const known = codec === 'HEVC' || codec === 'H.264' || codec === 'AV1' || codec === 'VP9' || codec === 'MPEG-2' ? codec : null
  // Dolby Vision shows in the codec string; an engine does not tell HDR10 or HLG (Media3's colorInfo).
  const dv = f.codec !== null && /^dv[he1]/i.test(f.codec)
  return new FileInfo(Math.max(f.width, 0), Math.max(f.height, 0), dv ? 'HEVC' : known, dv ? 'Dolby Vision' : null, kbps)
}

/** The provider's files for an episode; null when it cannot be asked (runCatching { }.getOrNull()). */
export async function copiesOf(c: AppContainer, ep: EpisodeEntity, asked?: Map<number, JsonObj | null>): Promise<EpisodeCopy[] | null> {
  try {
    return await c.catalog.episodeCopies(ep, asked)
  } catch (_e) {
    return null
  }
}

/** Coil's enqueue: the picture is loaded now, so it is in the browser's cache when it is shown. */
function prefetch(url: string | null): void {
  if (url === null || typeof window === 'undefined' || typeof window.Image === 'undefined') return
  const img = new window.Image()
  img.src = url
}

function capitalize(s: string): string {
  return s.length === 0 ? s : s.charAt(0).toUpperCase() + s.slice(1)
}

/** "nl" in the TV's own language ("Dutch", "Nederlands", "néerlandais"). */
export function languageName(code: string): string {
  return displayLanguage(code) ?? code
}

/** A language as files write it: "nl", "nld" and the older "dut" alike. */
export function codes(lang: string): string[] {
  const l = lang.toLowerCase()
  const three = Object.prototype.hasOwnProperty.call(ISO3, l) ? (ISO3[l] as string) : null
  const OLD: Record<string, string> = { nld: 'dut', deu: 'ger', fra: 'fre', zho: 'chi', fas: 'per', ces: 'cze', ell: 'gre', ron: 'rum', slk: 'slo', sqi: 'alb' }
  const old = three !== null ? (OLD[three] ?? null) : null
  return distinct([l, three, old].filter((it): it is string => it !== null))
}

/**
 * A line under Audio: "Persian (dubbed)" for a dub, "English (original)" for the sound it was made with
 * ([original]), else the language ([lang]), else "Original".
 */
function soundLabel(sound: string | null, lang: string | null, original: string | null): string {
  if (sound !== null && sound.startsWith('dub') && (lang === null || SubtitleCheck.norm(dubbedIn(sound)) === lang)) return versionLabel(sound === 'dub' ? 'dub:nl' : sound)
  const heard = lang ?? original
  if (heard === null) return t('version_original')
  const name = capitalize(languageName(heard))
  return heard === original ? t('version_original_in', name) : name
}

/**
 * Java's `Locale.forLanguageTag(code).getDisplayLanguage(Locale.getDefault())`: the language's name in the
 * app's language. Old TVs have no Intl.DisplayNames; there the language's own name is used ("Nederlands").
 * (The same as LiveSession's, which keeps it to itself.)
 */
function displayLanguage(code: string | null): string | null {
  if (code === null) return null
  const base = twoLetters(code)
  const Display = (Intl as unknown as { DisplayNames?: new (l: string[], o: { type: string }) => { of(c: string): string | undefined } }).DisplayNames
  if (Display) {
    try {
      const name = new Display([Texts.language], { type: 'language' }).of(base)
      if (name && name !== base) return name
    } catch (_e) {
      // An unknown code: falls through.
    }
  }
  for (const [c2, english, own] of LOCALES) if (c2 === base) return Texts.language === 'en' ? english : own
  return base.length === 3 || base.length === 2 ? code : null
}

/** What a file may call the language [tag] itself: in the TV's language, in English, in its own, or by its codes. */
function languageNames(tag: string): string[] {
  const base = twoLetters(tag)
  const out = [languageName(tag), tag].concat(codes(base))
  for (const [c2, english, own] of LOCALES) if (c2 === base) out.push(english, own)
  return out
}

/** The language of "nld-NL", "dut" or "nl": "nl"; three letters when it has no shorter code. */
function twoLetters(code: string): string {
  let base = (code.split('-')[0] as string).toLowerCase()
  if (base.length === 3) {
    for (const two in ISO3) {
      if (ISO3[two] === base) {
        base = two
        break
      }
    }
    // The bibliographic codes some files use ("dut", "ger", "fre").
    const B: Record<string, string> = { dut: 'nl', ger: 'de', fre: 'fr', chi: 'zh', cze: 'cs', gre: 'el', per: 'fa', rum: 'ro', slo: 'sk', alb: 'sq', arm: 'hy', baq: 'eu', bur: 'my', geo: 'ka', ice: 'is', mac: 'mk', mao: 'mi', may: 'ms', tib: 'bo', wel: 'cy' }
    if (B[base]) base = B[base] as string
  }
  return base
}

/* ---------- the screen ---------- */

function VodScreen(p: {
  player: Engine
  ui: VodUi
  onToggle: () => void
  /** A computer's mouse moved over the film. */
  onPointer: () => void
  onHide: () => void
  onRestart: () => void
  onNext: () => void
  onSeek: (step: number) => void
  actions: VodActions
  onClose: () => void
}): JSX.Element {
  const { player, ui } = p
  const playFocus = useFocusRequester()
  const nextFocus = useFocusRequester()
  const seekFocus = useFocusRequester()
  const moreFocus = useFocusRequester()
  const floatFocus = useFocusRequester()
  const online = useFlow(ui.online)
  const onlineOn = useFlow(ui.onlineOn)
  const subOffset = useFlow(ui.subOffset)
  const playing = useFlow(ui.playing)
  const curtain = useFlow(ui.curtain)
  const error = useFlow(ui.error)
  const image = useFlow(ui.image)
  const buffering = useFlow(ui.buffering)
  const notice = useFlow(ui.notice)
  const visible = useFlow(ui.visible)
  const tracksOpen = useFlow(ui.tracksOpen)
  const speedOpen = useFlow(ui.speedOpen)
  const elsewhere = useFlow(ui.elsewhere)
  const stillWatching = useFlow(ui.stillWatching)
  // A file without a picture (sound only) never shows a first one: the curtain goes once it plays.
  useEffect(() => {
    if (!playing) return
    const timer = setTimeout(() => {
      ui.curtain.value = false
    }, 4000)
    return () => clearTimeout(timer)
  }, [playing, ui])
  return (
    <div
      className={css.screen}
      data-testid="vod-player"
      {...playerMouse(visible || tracksOpen || speedOpen || stillWatching, {
        moved: p.onPointer,
        hide: p.onHide,
        clicked: () => {
          if (!tracksOpen && !speedOpen && !stillWatching) p.onToggle()
        },
      })}
    >
      <VideoSurface engine={player} className={css.fill} testId="vod-video" />
      <Subtitles player={player} online={onlineOn ? online : null} offsetMs={subOffset} className={css.fill} />
      {/* Until the first picture: the title's own picture, dimmed, so pressing Play does not cut to black. */}
      <AnimatedVisibility visible={curtain && error === null} enter={0} exit={450} fill>
        <div className={css.curtain} data-testid="vod-curtain">
          {image !== null && (
            <div className={css.curtainImage}>
              <Image src={image} scale="crop" />
            </div>
          )}
          <div className={css.curtainShade} />
        </div>
      </AnimatedVisibility>
      {buffering && error === null && <Spinner className={css.centre} />}
      {notice !== null && <div className={'text-titleMedium ' + css.notice} data-testid="vod-notice">{notice}</div>}
      <AnimatedVisibility visible={visible || error !== null} fill>
        <Controls ui={ui} p={p} playFocus={playFocus} nextFocus={nextFocus} seekFocus={seekFocus} moreFocus={moreFocus} />
      </AnimatedVisibility>
      <FocusDirector ui={ui} playFocus={playFocus} seekFocus={seekFocus} floatFocus={floatFocus} />
      <FloatingLayer ui={ui} player={player} onNext={p.onNext} floatFocus={floatFocus} />
      {tracksOpen && <TrackPanel ui={ui} />}
      {speedOpen && <SpeedPanel ui={ui} onPick={p.actions.speed} speeds={player.capabilities.speeds} />}
      {stillWatching && elsewhere === null && <StillWatching ui={ui} onContinue={p.actions.keepWatching} onStop={p.onClose} />}
      {elsewhere !== null && <WatchingElsewhere shown={elsewhere} title={ui.title.value} onHere={p.actions.watchHere} onStop={p.onClose} />}
      {/* A match you asked alerts for: a goal, the score, also while a film plays. At the top: over a film
          or series the subtitles are at the bottom. */}
      <AlertToast top />
      <ReminderCard top />
      <ReplayCard top />
    </div>
  )
}

/**
 * After skipping the time bar keeps the remote (left/right go on skipping); otherwise Play/Pause has it.
 * While an intro or recap can be skipped, its button has it: that is what the key was for.
 */
function FocusDirector(p: { ui: VodUi; playFocus: FocusRequester; seekFocus: FocusRequester; floatFocus: FocusRequester }): null {
  const { ui } = p
  const visible = useFlow(ui.visible)
  const scrubbing = useFlow(ui.scrubTo) !== null
  // Both read every time: a hook may not be skipped.
  const tracksOpen = useFlow(ui.tracksOpen)
  const speedOpen = useFlow(ui.speedOpen)
  const panelOpen = tracksOpen || speedOpen
  const seeking = useFlow(ui.seeking)
  const stillWatching = useFlow(ui.stillWatching)
  useFlow(ui.position)
  useFlow(ui.segments)
  useFlow(ui.skipFresh)
  useFlow(ui.next)
  useFlow(ui.stayInCredits)
  useFlow(ui.switching)
  const floating = ui.floating
  const skippable = floating instanceof FloatingSkip
  useEffect(() => {
    if (!(visible && !scrubbing && !panelOpen && !stillWatching)) return
    let inner: ReturnType<typeof setTimeout> | null = null
    const outer = setTimeout(() => {
      if (skippable && !seeking) inner = setTimeout(() => p.floatFocus.requestFocus(), 60)
      else (seeking ? p.seekFocus : p.playFocus).requestFocus()
    }, 80)
    return () => {
      clearTimeout(outer)
      if (inner !== null) clearTimeout(inner)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, scrubbing, panelOpen, seeking, skippable])
  // While the bar is hidden the floating button has the focus (white), so a single OK presses it.
  const kind = floating === null ? null : floating.kind
  useEffect(() => {
    if (kind === null || visible) return
    const timer = setTimeout(() => p.floatFocus.requestFocus(), 120)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, visible])
  return null
}

const Controls = memo(function Controls(q: {
  ui: VodUi
  p: Parameters<typeof VodScreen>[0]
  playFocus: FocusRequester
  nextFocus: FocusRequester
  seekFocus: FocusRequester
  moreFocus: FocusRequester
}): JSX.Element {
  const { ui, p } = q
  const title = useFlow(ui.title)
  const logo = useFlow(ui.logo)
  const subtitle = useFlow(ui.subtitle)
  const playing = useFlow(ui.playing)
  const buffering = useFlow(ui.buffering)
  const error = useFlow(ui.error)
  const plot = useFlow(ui.plot)
  const scrubbing = useFlow(ui.scrubTo) !== null
  const next = useFlow(ui.next)
  const episodes = useFlow(ui.episodes)
  const text = useFlow(ui.text)
  const audio = useFlow(ui.audio)
  const otherAudio = useFlow(ui.otherAudio)
  const versions = useFlow(ui.versions)
  const searchOnline = useFlow(ui.searchOnline)
  const speed = useFlow(ui.speed)
  const speeds = p.player.capabilities.speeds
  return (
    <div className={css.controls} data-testid="vod-controls">
      <div className={css.heading}>
        <TitleOrLogo title={title} logo={logo} textClass="text-headlineLarge" maxLines={1} />
        {subtitle !== null && <div className={'text-titleMedium ' + css.subtitle}>{subtitle}</div>}
        {/* Paused: what this film or episode is about. */}
        {!playing && !buffering && error === null && plot !== null && <Lines max={3} className={'text-bodyLarge ' + css.plot} data-testid="vod-plot">{plot}</Lines>}
      </div>
      {error !== null && (
        <div className={css.error} data-testid="vod-error">
          <div className="text-titleLarge lines">{error}</div>
          <div className={css.errorGap} />
          <MainButton text={t('back')} onClick={p.onClose} />
        </div>
      )}
      <div className={css.bottom}>
        {/* Play sits in front of the time bar; the few other things are plain icons underneath, which
            name themselves when the remote is on them. */}
        <SeekBar ui={ui} onSeek={p.onSeek} focus={q.seekFocus} below={q.moreFocus}>
          <IconAction
            icon={playing ? 'Pause' : 'PlayArrow'}
            label={t(playing ? 'pause' : 'play')}
            onClick={p.onToggle}
            focus={{ requester: q.playFocus, down: q.moreFocus }}
            size={40}
            caption={false}
          />
        </SeekBar>
        {!scrubbing && (
          <div className={css.buttons} data-testid="vod-buttons">
            <IconAction icon="Replay" label={t('from_start')} onClick={p.onRestart} focus={{ requester: q.moreFocus }} plain />
            {next !== null && <NextButton ui={ui} onNext={p.onNext} focus={q.nextFocus} />}
            {/* A series: straight to its episode list (the page under the player). */}
            {episodes && <IconAction icon="List" label={t('episodes')} onClick={p.onClose} plain />}
            {/* Also for a film that has nothing to choose itself: subtitles can be searched online. */}
            {(text.length > 0 || audio.length + otherAudio.length > 1 || versions.length > 1 || searchOnline !== null) && (
              <IconAction
                icon="Subtitles"
                label={t(versions.length > 1 ? 'subs_audio_version' : 'subs_audio')}
                onClick={() => {
                  ui.onlineOpen.value = false
                  ui.tracksOpen.value = true
                }}
                plain
              />
            )}
            {/* The speed itself is the button: "1×", "1.5×". Only where the TV's player can change it. */}
            {speeds.length > 1 && (
              <IconAction
                icon="PlayArrow"
                label={t('speed')}
                onClick={() => {
                  ui.speedOpen.value = true
                }}
                plain
                glyph={Playback.speedLabel(speed)}
              />
            )}
          </div>
        )}
      </div>
    </div>
  )
})

function NextButton(p: { ui: VodUi; onNext: () => void; focus: FocusRequester }): JSX.Element {
  const { ui } = p
  useFlow(ui.position)
  useFlow(ui.duration)
  useFlow(ui.segments)
  useFlow(ui.switching)
  const stay = useFlow(ui.stayInCredits)
  const counting = ui.nearEnd && !(ui.inCredits && stay)
  return (
    <IconAction
      icon="SkipNext"
      label={counting ? t('next_ep_in', ui.nextIn) : t('next_episode')}
      onClick={p.onNext}
      focus={{ requester: p.focus }}
      pinned={counting}
      plain
    />
  )
}

function SeekBar(p: { ui: VodUi; onSeek: (step: number) => void; focus: FocusRequester; below: FocusRequester; children: JSX.Element }): JSX.Element {
  const { ui } = p
  const position = useFlow(ui.position)
  const duration = useFlow(ui.duration)
  const scrubTo = useFlow(ui.scrubTo)
  const shown = scrubTo ?? position
  const f = duration > 0 ? Math.min(Math.max(shown / duration, 0), 1) : 0
  const onSeek = useRef(p.onSeek)
  onSeek.current = p.onSeek
  const barFocus = useConst(() => ({
    requester: p.focus,
    // Down goes to the first button, not to whichever button happens to sit under the middle of the bar.
    down: p.below,
    onKey: (e: KeyEvent) => {
      if (e.action !== 'down') return false
      if (e.key === Key.DPAD_LEFT) {
        onSeek.current(-1)
        return true
      }
      if (e.key === Key.DPAD_RIGHT) {
        onSeek.current(1)
        return true
      }
      return false
    },
  }))
  const delta = scrubTo !== null ? scrubTo - position : 0
  return (
    <>
      {scrubTo !== null && (
        <div className={css.target} data-testid="vod-target">
          <span className="text-displayMedium">{clock(scrubTo)}</span>
          <span className={'text-titleLarge ' + css.delta}>{(delta >= 0 ? '+' : '−') + clock(Math.abs(delta))}</span>
        </div>
      )}
      <div className={css.seekRow}>
        {p.children}
        <span className={'text-titleMedium ' + css.time} data-testid="vod-elapsed">
          {clock(shown)}
        </span>
        <Focusable className={css.bar + (scrubTo !== null ? ' ' + css.big : '')} focus={barFocus} data-testid="vod-bar">
          <div className={css.track} />
          <div className={css.progress} style={{ transform: 'scaleX(' + f + ')' }} data-testid="vod-fill" />
          {/* Where you are, while the bar has the remote: left/right move it, Down goes to the buttons. */}
          <div className={css.knob} style={{ left: f * 100 + '%' }} />
        </Focusable>
        <span className={'text-titleMedium ' + css.left}>{duration > 0 ? '-' + clock(duration - shown) : ''}</span>
      </div>
    </>
  )
}

/** Skip intro / Skip recap / Next episode: one button over the picture, without the control bar. */
function FloatingLayer(p: { ui: VodUi; player: Engine; onNext: () => void; floatFocus: FocusRequester }): JSX.Element {
  const { ui, player } = p
  const visible = useFlow(ui.visible)
  const scrubbing = useFlow(ui.scrubTo) !== null
  // Both read every time: a hook may not be skipped.
  const tracksOpen = useFlow(ui.tracksOpen)
  const speedOpen = useFlow(ui.speedOpen)
  const panelOpen = tracksOpen || speedOpen
  const stillWatching = useFlow(ui.stillWatching)
  const seasonLeft = useFlow(ui.seasonLeft)
  const next = useFlow(ui.next)
  const seriesImage = useFlow(ui.seriesImage)
  useFlow(ui.position)
  useFlow(ui.duration)
  useFlow(ui.segments)
  useFlow(ui.skipFresh)
  useFlow(ui.stayInCredits)
  useFlow(ui.switching)
  const floating = ui.floating
  const show = floating !== null && !scrubbing && !panelOpen && !stillWatching
  let shown: JSX.Element | null = null
  if (floating instanceof FloatingSkip) {
    const to = floating.to
    shown = (
      <OverPicture
        text={t(floating.label)}
        seconds={null}
        onClick={() => {
          player.seekTo(to)
          ui.position.value = to
        }}
        focus={{ requester: p.floatFocus }}
      />
    )
  } else if (floating instanceof FloatingNext) {
    // Near the end of a season, the way Netflix says it: "2 episodes left", "1 episode left".
    const left: StringKey | null = seasonLeft === 2 ? 'episodes_left_two' : seasonLeft === 1 ? 'episodes_left_one' : null
    shown = (
      <div className={css.nextColumn}>
        {left !== null && <div className={'text-labelLarge ' + css.leftPill}>{t(left)}</div>}
        {next !== null ? (
          <NextCard next={next} image={next.image} seriesImage={seriesImage} seconds={floating.inSeconds} onClick={p.onNext} focus={{ requester: p.floatFocus }} />
        ) : (
          <OverPicture text={t('next_episode')} seconds={floating.inSeconds} onClick={p.onNext} focus={{ requester: p.floatFocus }} />
        )}
        {/* The credits were guessed too early, or you want to see them: stay in this episode. */}
        <div className={css.keepGap} />
        <MainButton
          text={t('keep_watching_this')}
          onClick={() => {
            ui.stayInCredits.value = true
            ui.onKeep = false
          }}
          focus={{
            onFocusChanged: (s) => {
              ui.onKeep = s.isFocused
            },
          }}
          primary={false}
        />
      </div>
    )
  }
  // What the button last said: AnimatedVisibility keeps drawing it while it fades out.
  return (
    <AnimatedVisibility visible={show} className={css.floating} style={{ bottom: (visible ? 150 : 48) * DP + 'px' }}>
      {shown}
    </AnimatedVisibility>
  )
}

/** A line of the track panel: a heading ([section]), the timing of the subtitles ([timing]), or something to choose. */
interface PanelLine {
  text: string
  on?: boolean
  detail?: string | null
  badges?: readonly string[]
  opens?: boolean
  section?: boolean
  timing?: boolean
  act?: () => void
}

/** About how high it is, in dp: for a panel that keeps its size when another tab opens. */
function lineHeight(it: PanelLine): number {
  return it.section ? 35 : !it.detail ? 37 : 45
}

type TrackTab = 'audio' | 'subtitles' | 'version'

/** The most a panel of the player can be high: the screen with its edges left free. */
const PANEL_MAX = 484

/**
 * What you hear, the subtitles and which copy of the film plays: a tab each, which already says what is on.
 * Left and right switch, down goes to the choices. "Search online" opens [OnlinePanel] in its place.
 */
function TrackPanel(p: { ui: VodUi }): JSX.Element | null {
  const { ui } = p
  // The languages you did not ask for stay folded away until you open them.
  const [allText, setAllText] = useState(false)
  const [allAudio, setAllAudio] = useState(false)
  const [picked, setPicked] = useState<TrackTab | null>(null)
  const versions = useFlow(ui.versions)
  const text = useFlow(ui.text)
  const audio = useFlow(ui.audio)
  const otherAudio = useFlow(ui.otherAudio)
  const shiftSubs = useFlow(ui.shiftSubs)
  const onlineOn = useFlow(ui.onlineOn)
  const useRegular = useFlow(ui.useRegular)
  const otherSubs = useFlow(ui.otherSubs)
  const searchOnline = useFlow(ui.searchOnline)
  const online = useFlow(ui.onlineOpen)
  // Back from what OpenSubtitles has: on the line that opened it.
  const back = useRef(false)
  const choose = (o: TrackOption): PanelLine => ({
    text: o.label,
    on: o.selected,
    detail: o.detail,
    badges: o.badges,
    act: () => {
      o.select()
      ui.tracksOpen.value = false
    },
  })
  const choices = (all: readonly TrackOption[], open: boolean, onOpen: () => void): PanelLine[] => {
    const shown = all.filter((it) => open || !it.folded || it.selected)
    const hidden = all.length - shown.length
    const out = shown.map(choose)
    if (hidden > 0) out.push({ text: t('more_languages', hidden), opens: true, act: onOpen })
    return out
  }
  // A sound can be a track of this file or another version; which one is the player's business.
  const sounds = audio.concat(otherAudio)
  const lines = new Map<TrackTab, PanelLine[]>()
  // What you hear is always there, also when there is no other: then it only tells.
  if (sounds.length > 0) lines.set('audio', choices(sounds, allAudio, () => setAllAudio(true)))
  const subs = choices(text, allText, () => setAllText(true))
  // The way back to the file that has subtitles of its own; subtitles another version has (it switches).
  if (useRegular !== null) subs.push({ ...choose(useRegular), on: false })
  if (otherSubs.length > 0) subs.push({ text: t('in_other_versions'), section: true }, ...choices(otherSubs, true, () => {}))
  const shifts = shiftSubs !== null && onlineOn
  if (subs.length > 0 && (shifts || searchOnline !== null)) subs.push({ text: t('subs_not_right'), section: true })
  if (shifts) subs.push({ text: t('subs_timing'), timing: true })
  if (searchOnline !== null)
    subs.push({
      text: t('search_online'),
      opens: true,
      act: () => {
        if (ui.onlineResults.value === null) searchOnline()
        back.current = true
        ui.onlineOpen.value = true
      },
    })
  if (subs.length > 0) lines.set('subtitles', subs)
  if (versions.length > 1) lines.set('version', choices(versions, true, () => {}))
  const tabs = Array.from(lines.keys())
  // Opens on the first real choice: the subtitles, else another sound, else another version.
  const tab: TrackTab | undefined =
    picked !== null && lines.has(picked)
      ? picked
      : text.length > 0 || useRegular !== null || otherSubs.length > 0
        ? 'subtitles'
        : sounds.length > 1
          ? 'audio'
          : lines.has('version')
            ? 'version'
            : lines.has('subtitles')
              ? 'subtitles'
              : tabs[0]
  useEffect(() => {
    if (picked === null && tab !== undefined) setPicked(tab)
  }, [picked, tab])
  const value = (it: TrackTab): string =>
    it === 'audio'
      ? (sounds.filter((o) => o.selected)[0] ?? sounds[0])?.label ?? ''
      : it === 'subtitles'
        ? text.filter((o) => o.selected)[0]?.label ?? t('off')
        : versions.filter((o) => o.selected)[0]?.label ?? ''
  if (tab === undefined) return null
  // As high as its longest tab, so that nothing moves when another one opens.
  let longest = 0
  lines.forEach((l) => (longest = Math.max(longest, l.reduce((sum, it) => sum + lineHeight(it), 0))))
  return (
    <FocusGroup className={css.panelHolder} focus={floatingPanelFocus} data-testid="vod-tracks">
      <div className={floatingPanel + ' ' + css.panel + ' ' + css.panelColumn} style={{ width: 360 * DP + 'px', minHeight: Math.min(36 + 60 + longest, PANEL_MAX) * DP + 'px' }}>
        {online ? (
          <OnlineLines ui={ui} />
        ) : (
          <TrackTabs
            ui={ui}
            tabs={tabs.map((it) => ({ id: it, value: value(it) }))}
            tab={tab}
            rows={lines.get(tab)!}
            back={back.current}
            onTab={(it) => {
              back.current = false
              setPicked(it)
            }}
          />
        )}
      </div>
    </FocusGroup>
  )
}

const TAB_ICONS: { readonly [k in TrackTab]: Sym } = { audio: 'Audio', subtitles: 'Subtitles', version: 'Hd' }

function TrackTabs(p: { ui: VodUi; tabs: Array<{ id: TrackTab; value: string }>; tab: TrackTab; rows: PanelLine[]; back: boolean; onTab: (it: TrackTab) => void }): JSX.Element {
  const { tabs, tab, rows } = p
  const focus = useConst(() => new TabFocus(3))
  const lead = useFocusRequester()
  useEffect(() => {
    const timer = setTimeout(() => lead.requestFocus(), 80)
    return () => clearTimeout(timer)
  }, [lead])
  const open = tabs.findIndex((it) => it.id === tab)
  const on = rows.findIndex((it) => it.on === true)
  const at = p.back && tab === 'subtitles' ? rows.length - 1 : Math.max(0, on)
  return (
    <>
      {tabs.length > 1 ? (
        <PanelTabs
          tabs={tabs.map((it) => ({ title: t(it.id), value: it.value, icon: TAB_ICONS[it.id] }))}
          open={open}
          onClick={() => lead.requestFocus()}
          focus={focus}
          onFocus={(i) => {
            const to = tabs[i]
            if (to && to.id !== tab) p.onTab(to.id)
          }}
          testId="vod-track-tabs"
        />
      ) : (
        <PanelHeader title={t(tab)} />
      )}
      <PanelLines
        key={tab}
        ui={p.ui}
        rows={rows}
        at={at}
        lead={lead}
        below={tabs.length > 1}
        side={(step) => {
          if (tabs[open + step]) focus.go(open + step)
        }}
      />
    </>
  )
}

/**
 * The lines under the tabs. [lead]: on the one that is on ([at]); coming down from the tabs goes there.
 * Left and right go to the tab next to this one ([side]).
 */
function PanelLines(p: { ui: VodUi; rows: PanelLine[]; at: number; lead: FocusRequester; below: boolean; side: (step: number) => void }): JSX.Element {
  const { lead, at } = p
  const box = useRef<HTMLDivElement | null>(null)
  const tickRoom = p.rows.some((o) => o.on === true) && p.rows.some((o) => (o.badges ?? []).length > 0)
  // A long list starts with the one that is on in sight.
  useLayoutEffect(() => {
    const lines = box.current
    const row = lines?.children[Math.max(0, at - 4)] as HTMLElement | undefined
    const scroller = lines?.parentElement
    if (lines && row && scroller) scroller.scrollTop = row.offsetTop - lines.offsetTop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <FocusGroup
      className={css.panelList + (p.below ? ' ' + css.belowTabs : '')}
      style={{ display: 'flex', flexDirection: 'column' }}
      focus={{
        enter: () => lead,
        onKey: (e) => {
          const step = e.key === Key.DPAD_LEFT ? -1 : e.key === Key.DPAD_RIGHT ? 1 : 0
          if (step === 0) return false
          if (e.action === 'down') p.side(step)
          return true
        },
      }}
    >
      <VerticalScroll>
        <div className={css.panelLines} ref={box}>
          {p.rows.map((o, i) =>
            o.section ? (
              <PanelSection key={i} text={o.text} />
            ) : o.timing ? (
              <TimingRow key={i} text={o.text} ui={p.ui} />
            ) : (
              <ChoiceRow
                key={i}
                text={o.text}
                selected={o.on === true}
                onClick={o.act ?? (() => {})}
                focus={i === at ? { requester: lead } : undefined}
                detail={o.detail}
                badges={o.badges}
                opens={o.opens}
                tickRoom={tickRoom}
              />
            ),
          )}
        </div>
      </VerticalScroll>
    </FocusGroup>
  )
}

/** What OpenSubtitles has for this film or episode, the best match first: a pill per language, each with how many there are. */
function OnlineLines(p: { ui: VodUi }): JSX.Element {
  const { ui } = p
  const results = useFlow(ui.onlineResults) ?? []
  const searching = useFlow(ui.onlineSearching)
  const tab = useFlow(ui.onlineTab)
  const lead = useFocusRequester()
  const count = results.length
  const focus = useMemo(() => new TabFocus(count), [count])
  // The remote is on "Searching…", and then on the best match.
  useEffect(() => {
    const timer = setTimeout(() => lead.requestFocus(), 80)
    return () => clearTimeout(timer)
  }, [lead, searching])
  const files = results[tab]?.files ?? []
  const rows: PanelLine[] = searching
    ? [{ text: t('searching_online') }]
    : files.length === 0
      ? [{ text: t('online_none_found') }]
      : files.map((o) => ({
          text: o.label,
          detail: o.detail,
          badges: o.badges,
          act: () => {
            o.select()
            ui.tracksOpen.value = false
          },
        }))
  const choice = !searching && results.length > 1 && results.some((it) => it.files.length > 0)
  return (
    <>
      <PanelHeader title={t('subs_online')} subtitle={t('opensubtitles')} />
      {choice ? (
        <FocusGroup className={css.onlineTabs} focus={{ enter: () => focus.enter(tab) }} data-testid="vod-online-tabs">
          {results.map((it, i) => (
            <Pill
              key={it.language}
              text={it.language + ' \u00b7 ' + it.files.length}
              selected={i === tab}
              height={28}
              onClick={() => {
                ui.onlineTab.value = i
              }}
              focus={{
                requester: focus.requesters[i],
                onFocusChanged: (s) => {
                  if (s.isFocused) ui.onlineTab.value = i
                },
              }}
            />
          ))}
        </FocusGroup>
      ) : null}
      <PanelLines
        key={tab}
        ui={ui}
        rows={rows}
        at={0}
        lead={lead}
        below={false}
        side={(step) => {
          if (choice && results[tab + step]) focus.go(tab + step)
        }}
      />
    </>
  )
}

/** How fast it plays: normal, or one of the quicker speeds, next to each other. Opens on the one that is set. */
function SpeedPanel(p: { ui: VodUi; onPick: (speed: number) => void; speeds: readonly number[] }): JSX.Element {
  const { ui } = p
  const speed = useFlow(ui.speed)
  const speeds = Playback.SPEEDS.filter((s) => p.speeds.indexOf(s) >= 0)
  const at = Math.max(0, speeds.indexOf(speed))
  const focus = useConst(() => new TabFocus(Playback.SPEEDS.length))
  useEffect(() => {
    const timer = setTimeout(() => focus.go(at), 80)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <FocusGroup className={css.panelHolder} focus={floatingPanelFocus} data-testid="vod-speed">
      <div className={floatingPanel + ' ' + css.panel} style={{ width: 360 * DP + 'px' }}>
        <PanelHeader title={t('speed')} />
        <div style={{ height: 6 * DP + 'px' }} />
        <PanelTabs
          tabs={speeds.map((s) => ({ title: null, value: s === 1 ? t('speed_normal') : Playback.speedLabel(s) }))}
          open={at}
          onClick={(i) => {
            p.onPick(speeds[i]!)
            ui.speedOpen.value = false
          }}
          focus={focus}
        />
      </div>
    </FocusGroup>
  )
}

/** "Timing  ‹ +0.3 s ›": left makes the lines come earlier, right later; OK does nothing. */
function TimingRow(p: { text: string; ui: VodUi }): JSX.Element {
  const offsetMs = useFlow(p.ui.subOffset)
  const tenths = Math.trunc(Math.abs(offsetMs) / 100)
  const value = (offsetMs > 0 ? '+' : offsetMs < 0 ? '−' : '') + `${Math.trunc(tenths / 10)}.${tenths % 10} s`
  const shift = useConst(() => (step: number) => p.ui.shiftSubs.value?.(step))
  const focus = useConst(() => ({
    onPreviewKey: (e: KeyEvent) => {
      if (e.action !== 'down' || (e.key !== Key.DPAD_LEFT && e.key !== Key.DPAD_RIGHT)) return false
      shift(e.key === Key.DPAD_LEFT ? -1 : 1)
      return true
    },
  }))
  return <ChoiceRow text={p.text} selected={false} onClick={() => {}} focus={focus} value={value} steps={shift} testId="vod-timing" />
}

/**
 * The one button that lies over the picture: "Skip intro", "Skip recap", "Next episode". Small, and as
 * wide as its words: it does not change while it is up. Dark glass with a thin outline while the control bar has the remote, white once
 * it has it itself. A countdown ([seconds] until the next episode starts) fills it from the left and
 * shows its number where the arrow otherwise is.
 */
function OverPicture(p: { text: string; seconds: number | null; onClick: () => void; focus?: { requester: FocusRequester } }): JSX.Element {
  const filled = p.seconds === null ? 0 : Math.min(Math.max(1 - (p.seconds * 1000) / AUTO_NEXT_MS, 0), 1)
  return (
    <Focusable className={css.over} onClick={p.onClick} focus={p.focus} data-testid="vod-over">
      {p.seconds !== null && <div className={css.overFill} style={{ transform: 'scaleX(' + filled + ')' }} />}
      <div className={css.overRow}>
        <span className={'text-labelLarge ' + css.bold}>{p.text}</span>
        {/* The same slot for the arrow and for the countdown's number, so the button never changes width. */}
        <span className={css.slot}>{p.seconds !== null ? <span className="text-labelLarge">{p.seconds}</span> : <SymIcon sym="SkipNext" size={18} />}</span>
      </div>
    </Focusable>
  )
}

/**
 * The next episode, the way the big streaming apps show it near the end: its still, "Next episode" and
 * which one it is. A countdown ([seconds] until it starts) runs along the bottom of the picture. Dark glass
 * while the control bar has the remote, white once it has it itself.
 */
function NextCard(p: { next: EpisodeEntity; image: string | null; seriesImage: string | null; seconds: number | null; onClick: () => void; focus?: { requester: FocusRequester } }): JSX.Element {
  const filled = p.seconds === null ? 0 : Math.min(Math.max(1 - (p.seconds * 1000) / AUTO_NEXT_MS, 0), 1)
  return (
    <Focusable className={css.nextCard} onClick={p.onClick} focus={p.focus} data-testid="vod-next-card">
      <div className={css.still}>
        {/* As sharp as the card is wide on a 4K screen; w300 looked soft. */}
        <Art url={p.image || p.seriesImage} title={p.next.name} size="w780" className={css.fill} instead={p.seriesImage} />
        {p.seconds !== null && (
          <div className={css.stillBar}>
            <div className={css.stillFill} style={{ transform: 'scaleX(' + filled + ')' }} />
          </div>
        )}
      </div>
      <div className={css.nextText}>
        <div className={css.nextRow}>
          <span className={'text-labelLarge ' + css.bold + ' ' + css.grow}>{t('next_episode')}</span>
          {p.seconds !== null && <span className="text-labelLarge">{p.seconds}</span>}
        </div>
        <div className={'text-bodySmall ' + css.nextName}>{t('episode_line', p.next.season, p.next.number, p.next.name)}</div>
      </div>
    </Focusable>
  )
}

/** "Are you still watching?": the picture dimmed, the next episode waiting for a yes. */
function StillWatching(p: { ui: VodUi; onContinue: () => void; onStop: () => void }): JSX.Element {
  const { ui } = p
  const focus = useFocusRequester()
  const title = useFlow(ui.title)
  const next = useFlow(ui.next)
  useEffect(() => {
    const timer = setTimeout(() => focus.requestFocus(), 120)
    return () => clearTimeout(timer)
  }, [focus])
  const line = [title, next !== null ? t('episode_line', next.season, next.number, next.name) : null].filter((it): it is string => it !== null).join('  ·  ')
  return (
    <FocusGroup className={css.still_watching} focus={{ exit: () => Cancel }} data-testid="vod-still-watching">
      <div className={css.stillColumn}>
        <span className="text-displayMedium">{t('still_watching')}</span>
        <span className={'text-titleLarge ' + css.stillLine}>{line}</span>
        <div className={css.stillButtons}>
          <MainButton text={t('keep_watching')} onClick={p.onContinue} focus={{ requester: focus }} icon="PlayArrow" />
          <div className={css.buttonGap} />
          <MainButton text={t('stop_watching')} onClick={p.onStop} primary={false} />
        </div>
      </div>
    </FocusGroup>
  )
}

/**
 * Loading indicator: a comet. A bright head with a tail that fades out behind it, going round.
 * The tail grows and shrinks as it goes (110° to 280°), which reads as effort rather than as a clock hand.
 * Compose draws it with a sweep gradient; SVG has none, so a straight gradient across the circle stands in.
 */
export function Spinner(p: { className?: string; size?: number } = {}): JSX.Element {
  const size = p.size ?? 46
  // In a 46 box with a 3.5 stroke, as Kotlin's Canvas: the circle runs through the middle of the stroke.
  const r = (46 - 3.5) / 2
  const round = 2 * Math.PI * r
  const arc = (deg: number) => (round * deg) / 360
  // The head stays put while the tail grows: the dash's end is held at the same spot.
  const dash = (deg: number) => `${arc(deg)} ${round}`
  const offset = (deg: number) => String(arc(deg) - arc(280))
  const spline = '0.4 0 0.2 1;0.4 0 0.2 1'
  return (
    <svg className={css.spinner + (p.className ? ' ' + p.className : '')} style={{ width: size * DP + 'px', height: size * DP + 'px' }} viewBox="0 0 46 46" aria-hidden data-testid="spinner">
      <defs>
        <linearGradient id="vod-comet" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#3B6CFF" stopOpacity="0" />
          <stop offset="0.6" stopColor="#3B6CFF" />
          <stop offset="1" stopColor="#F1F0FF" />
        </linearGradient>
      </defs>
      <circle cx="23" cy="23" r={r} fill="none" stroke="url(#vod-comet)" strokeWidth="3.5" strokeLinecap="round" strokeDasharray={dash(110)} strokeDashoffset={offset(110)}>
        <animate attributeName="stroke-dasharray" values={`${dash(110)};${dash(280)};${dash(110)}`} dur="2800ms" repeatCount="indefinite" calcMode="spline" keySplines={spline} />
        <animate attributeName="stroke-dashoffset" values={`${offset(110)};${offset(280)};${offset(110)}`} dur="2800ms" repeatCount="indefinite" calcMode="spline" keySplines={spline} />
      </circle>
    </svg>
  )
}
