/**
 * player/Replays.kt: a goal or card played again from a notification, wherever you are: it is looked up
 * while you stay on your screen (a small card says so), then plays full screen in [ClipActivity]; Back there
 * is back where you were. The live player plays its replays itself, over the channel.
 *
 * Android downloads the clip into a file here. On a TV the player opens the catch-up address itself, so
 * the "fetch" is: work out the address and window ([ClipFetch.resolve]) and check the provider has it.
 * Everything around it (the waiting for catch-up, the sources in order, the holder that gives the line's
 * one stream up and takes it back, the card and its messages) is the Kotlin flow.
 */
import { App } from '../App'
import type { AppContainer } from '../App'
import type { LiveChannel } from '../data/LiveChannels'
import { LiveSport } from '../data/sport/LiveSport'
import { MatchAlerts } from '../data/sport/MatchAlerts'
import { MutableStateFlow, type StateFlow } from '../kit/flow'
import { startActivity } from '../kit/activity'
import { Cancelled, orNull, type Scope } from '../kit/scope'
import { isBlank } from '../core/Kt'
import { momentText } from '../ui/MatchStats'
import { t } from '../ui/Texts'
import { ClipActivity } from './ClipActivity'
import { ClipFetch, ClipTries } from './ClipFetch'

let nextId = 1

export class Replays {
  private static readonly flow = new MutableStateFlow<Replays.Fetching | null>(null)
  /** What is being fetched (or that it could not be), for the card on screen. */
  static readonly state: StateFlow<Replays.Fetching | null> = Replays.flow

  /**
   * What gives up the stream while a replay is looked up, set by the screen in front: the line may allow one
   * stream, and the box has one video decoder. [hold] stops the screen's own stream, [release] starts it
   * again (nothing came), [forget] leaves it stopped for the screen to pick up when it is back (the replay
   * plays in front of it).
   */
  static holder: Replays.Holder | null = null

  private static job: Scope | null = null

  /** The goal or card [moment] ([MatchAlerts.momentKey]) of match [event], and the channel to fetch it from. */
  static async find(c: AppContainer, event: string, moment: string, channel: LiveChannel | null): Promise<Replays.Found> {
    const m = (await orNull(() => c.sport.today()))?.find((it) => it.event.id === event)
    if (m === undefined) return Replays.Found.Gone
    const parts = moment.split('|')
    const kind = parts[0] ?? ''
    const minute = parts[1] ?? ''
    const player = parts[2] ?? ''
    const ofKind = m.event.moments.filter((it) => it.kind.name === kind)
    // The same goal, also when ESPN has since changed its minute ("45'" to "45'+2'") or written the name
    // in full; one ESPN had not named yet: the latest of its kind.
    const lastOfKind = ofKind.length > 0 ? ofKind[ofKind.length - 1]! : null
    const mo =
      ofKind.find((it) => MatchAlerts.momentKey(it) === moment) ??
      ofKind.find((it) => !isBlank(player) && (it.player === player || it.player.endsWith(player.slice(player.lastIndexOf(' ') + 1)))) ??
      ofKind.find((it) => !isBlank(minute) && it.minute.split("'")[0] === minute.split("'")[0]) ??
      (lastOfKind !== null && (isBlank(player) || ofKind.length === 1) ? lastOfKind : null)
    if (mo === null) return Replays.Found.Gone
    // Only from a channel known to show the match: from a guess it could be another match.
    const sure = m.versions.filter((it) => !it.guess && it.channel.archive)
    if (sure.length === 0) return new Replays.Found.Unsure(m.event.title)
    const ch = (channel !== null && sure.some((it) => it.channel.family === channel.family) ? channel : null) ?? sure[0]!.channel
    return new Replays.Found.Moment(new LiveSport.MatchMoment(m, mo, ch))
  }

  /** "⚽ 23' Bakker · Heracles 1–0 Ajax". */
  static label(mm: LiveSport.MatchMoment): string {
    const e = mm.match.event
    return `${momentText(mm.moment)} · ${e.home?.shortName ?? ''} ${e.home?.score ?? 0}–${e.away?.score ?? 0} ${e.away?.shortName ?? ''}`
  }

  /** Looks the moment up and plays it full screen; meanwhile you stay where you are. */
  static start(event: string, moment: string, channel: LiveChannel | null): void {
    const c = App.container
    Replays.job?.cancel()
    Replays.job = c.scope.launch(async (s) => {
      Replays.flow.value = new Replays.Fetching(t('clip_fetching', ''))
      const f = await Replays.find(c, event, moment, channel)
      if (!s.active) return
      if (f instanceof Replays.Found.Unsure) return Replays.fail(s, t('no_clip_unsure'))
      if (!(f instanceof Replays.Found.Moment)) return Replays.fail(s, t('no_clip'))
      const mm = f.mm
      const label = Replays.label(mm)
      Replays.flow.value = new Replays.Fetching(label)
      const at = await s.guard(orNull(() => c.sport.timeOf(mm)))
      if (at === null) return Replays.fail(s, t('no_clip'))
      const session = c.liveSession
      // A goal just scored is not in catch-up yet (the TV shows it later than it fell): wait for it.
      const wait = session.clipReadyAt(at) - Date.now()
      if (wait >= 1 && wait <= 4 * 60_000) await s.delay(wait)
      const sources = await s.guard(session.clipSources(at, mm.channel))
      if (sources.length === 0) return Replays.fail(s, t('no_clip'))
      // The screen's own stream stops for the few seconds of the look-up: one stream on the line, one
      // video decoder in the box (the replay then gets the hardware one).
      const h = Replays.holder
      h?.hold()
      let play: { url: string; from: number; to: number } | null = null
      try {
        await s.guard(
          new ClipTries().first(sources, async (src) => {
            const got = await orNull(() => ClipFetch.resolve(c.http, src.url, src.from, src.to, s))
            if (got === null) return false
            play = got
            return true
          }),
        )
      } catch (e) {
        // Back while it looked: the screen's stream comes back.
        if (e instanceof Cancelled || !s.active) {
          h?.release()
        }
        throw e
      }
      if (!s.active) {
        h?.release()
        return
      }
      if (play === null) {
        h?.release()
        return Replays.fail(s, t('no_clip'))
      }
      const got: { url: string; from: number; to: number } = play
      h?.forget()
      Replays.flow.value = null
      startActivity(ClipActivity, { file: got.url, label, fromMs: got.from, toMs: got.to })
    })
  }

  /** Back while it looks: never mind. */
  static cancel(): void {
    Replays.job?.cancel()
    Replays.job = null
    Replays.flow.value = null
  }

  private static async fail(s: Scope, text: string): Promise<void> {
    const f = new Replays.Fetching(text, true)
    Replays.flow.value = f
    await s.delay(6_000)
    if (Replays.flow.value === f) Replays.flow.value = null
  }
}

export namespace Replays {
  /** What is being fetched (or that it could not be), for the card on screen. */
  export class Fetching {
    readonly id: number
    constructor(readonly label: string, readonly failed: boolean = false, id: number = nextId++) {
      this.id = id
    }
  }

  export interface Holder {
    hold(): void
    release(): void
    forget(): void
  }

  /** What a notification points at, found again on today's scoreboard. Tell them apart by `kind` or `instanceof`. */
  export type Found = Found.Moment | Found.Unsure | Found.GoneType
  export namespace Found {
    export class Moment {
      readonly kind = 'moment' as const
      constructor(readonly mm: LiveSport.MatchMoment) {}
    }
    /** The guide names only the match's league: which channel shows it is not known. */
    export class Unsure {
      readonly kind = 'unsure' as const
      constructor(readonly title: string) {}
    }
    export interface GoneType {
      readonly kind: 'gone'
    }
    export const Gone: GoneType = { kind: 'gone' }
  }
}
