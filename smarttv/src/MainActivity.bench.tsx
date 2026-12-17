/** Bench of the shell: the whole browsing app, logged in to the demo provider. */
import { activities, startActivity } from './kit/activity'
import { MainActivity } from './MainActivity'
import type { Benches } from './workbench'

declare global {
  interface Window {
    /** Set when the last activity closed (Back on the first tab, twice): the app would leave here. */
    __shellLeft?: boolean
  }
}

export const benches: Benches = {
  /**
   * #bench/main: MainActivity itself, as the app starts it. The bench's own (empty) activity goes once
   * MainActivity is in front, so Back on Home leaves through activities.onEmpty as in the app.
   */
  main: () => {
    setTimeout(() => {
      const bench = activities.top
      activities.onEmpty = () => {
        window.__shellLeft = true
      }
      startActivity(MainActivity, {})
      if (bench && !(bench instanceof MainActivity)) bench.finish()
    }, 0)
    return null
  },
}
