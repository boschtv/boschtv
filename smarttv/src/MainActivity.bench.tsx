/** Bench of the shell: the whole browsing app, logged in to the demo provider. */
import { activities, startActivity } from './kit/activity'
import { MainActivity } from './MainActivity'
import { Updater, UpdaterAvailable, UpdaterDownloading, UpdaterRefused, type UpdaterState } from './system/Updater'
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
  main: (params, c) => {
    // ?update=lg|samsung|downloading|refused: the update window as an LG or Samsung TV shows it.
    const show = params.get('update')
    if (show) {
      const installs = show !== 'samsung'
      const tv = { installs, install: () => new Promise<void>(() => {}), openStore: async () => false }
      const u = new Updater(c.http, tv, 'bench', '2.33.0')
      ;(c as unknown as { updater: Updater }).updater = u
      const state: UpdaterState =
        show === 'downloading' ? new UpdaterDownloading('2.34.0', 0.42) : show === 'refused' ? new UpdaterRefused('2.34.0', 'Denied method call') : new UpdaterAvailable('2.34.0', null, 'x', 'a'.repeat(64))
      ;(u as unknown as { _state: { value: UpdaterState } })._state.value = state
    }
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
