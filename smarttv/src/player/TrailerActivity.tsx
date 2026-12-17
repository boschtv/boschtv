/**
 * player/TrailerActivity.kt: a YouTube trailer, full screen inside the app.
 *
 * SKELETON: the class and what it is opened with are fixed. The screen is still to be ported into this file.
 */
import { Activity } from '../kit/activity'
import { Todo } from '../ui/Todo'

/** The extras VIDEO, NAME and IMAGE. */
export interface TrailerIntent {
  /** YouTube's id of the video (11 characters). */
  video: string
  name?: string | null
  image?: string | null
}

export class TrailerActivity extends Activity<TrailerIntent> {
  override onCreate(): void {
    this.setContent(() => <Todo name="TrailerActivity" detail={this.intent.video} />)
  }
}
