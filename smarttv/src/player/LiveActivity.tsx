/**
 * player/LiveActivity.kt: the live TV player in full screen.
 *
 * SKELETON: the class and what it is opened with are fixed, so the rest of the app can be written against
 * them. The player itself is still to be ported into this file.
 */
import { Activity } from '../kit/activity'
import { Todo } from '../ui/Todo'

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

export class LiveActivity extends Activity<LiveIntent> {
  override onCreate(): void {
    this.setContent(() => <Todo name="LiveActivity" detail={String(this.intent.channel ?? '')} />)
  }
}
