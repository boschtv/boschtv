/**
 * player/PlayerActivity.kt: the film and series player.
 *
 * SKELETON: the class, what it is opened with and [TrackOption] are fixed, so the rest of the app can be
 * written against them. The player itself is still to be ported into this file.
 */
import { Activity } from '../kit/activity'
import { Todo } from '../ui/Todo'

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

/** [folded]: not in the viewer's languages, so it sits behind "More languages" until asked for. */
/** [detail]: a second, smaller line, what the file is ("1080p · HEVC · 3.1 Mbps"). */
export class TrackOption {
  constructor(
    readonly label: string,
    readonly selected: boolean,
    readonly folded: boolean = false,
    readonly detail: string | null = null,
    readonly select: () => void = () => {},
  ) {}
}

export class PlayerActivity extends Activity<PlayerIntent> {
  override onCreate(): void {
    this.setContent(() => <Todo name="PlayerActivity" detail={this.intent.key} />)
  }
}
