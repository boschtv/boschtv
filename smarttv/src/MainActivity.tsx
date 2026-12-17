/**
 * MainActivity.kt: the browsing app (tabs, pages, what opens over them).
 *
 * SKELETON: the class is here so the app starts. Root, Main, the top bar and the pages are still to be
 * ported into this file.
 */
import { App } from './App'
import { Watching } from './data/Watching'
import { Activity } from './kit/activity'
import { Todo } from './ui/Todo'

/** What the app is opened with. [data]: a link such as boschtv://search?q=Dune; nothing sends one yet. */
export interface MainIntent {
  data?: string | null
}

export class MainActivity extends Activity<MainIntent> {
  static readonly launchMode = 'singleTask' as const

  override onCreate(): void {
    App.container.refreshIfStale()
    this.setContent(() => <Todo name="MainActivity" />)
  }

  override onStart(): void {
    super.onStart()
    Watching.opened()
  }
}
