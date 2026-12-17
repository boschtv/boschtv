/**
 * player/ClipActivity.kt: a goal or a card played again, full screen.
 *
 * SKELETON: the class and what it is opened with are fixed. The screen is still to be ported into this file.
 */
import { Activity } from '../kit/activity'
import { Todo } from '../ui/Todo'

/** The extras FILE and LABEL. */
export interface ClipIntent {
  /** What to play. On Android a file the clip was saved in; here an address the TV's player can open. */
  file: string
  label?: string
}

export class ClipActivity extends Activity<ClipIntent> {
  override onCreate(): void {
    this.setContent(() => <Todo name="ClipActivity" detail={this.intent.label} />)
  }
}
