/**
 * player/LiveActivity.kt: the live TV player in full screen.
 *
 * SKELETON: the class and what it is opened with are fixed, so the rest of the app can be written against
 * them. The player itself is still to be ported into this file.
 */
import { Activity } from '../kit/activity'
import type { ProgrammeEntity } from '../data/db/Entities'
import { t } from '../ui/Texts'
import { Todo } from '../ui/Todo'
import css from './LiveActivity.module.css'

/** The red of "LIVE", a live match's clock and a red card. */
export const LiveRed = '#E5484D'

export function LiveBadge(p: { className?: string }): JSX.Element {
  return <span className={'text-labelMedium ' + css.liveBadge + (p.className ? ' ' + p.className : '')}>{t('live_badge')}</span>
}

export function Tag(p: { text: string; className?: string }): JSX.Element {
  return <span className={'text-labelMedium ' + css.tag + (p.className ? ' ' + p.className : '')}>{p.text}</span>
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

export class LiveActivity extends Activity<LiveIntent> {
  override onCreate(): void {
    this.setContent(() => <Todo name="LiveActivity" detail={String(this.intent.channel ?? '')} />)
  }
}
