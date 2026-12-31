import '../gen/fonts.css'
import '../gen/theme.css'
import '../global.css'
import './phone.css'
import { createRoot } from 'react-dom/client'
import { App } from '../App'
import { SyncState } from '../data/Sync'
import { CatalogUpdate } from '../data/Watching'
import { activities } from '../kit/activity'
import { focusEngine } from '../kit/focus/engine'
import { FocusRoot } from '../kit/focus/react'
import { setKeyMap } from '../kit/keys'
import { orDefault } from '../kit/scope'
import { followTextDirection } from '../kit/textDirection'
import { platform } from '../platform'
import type { Device } from '../platform/Platform'
import { alertsToNotices } from '../ui/Alerts'
import { Texts } from '../ui/Texts'
import { PhoneApp } from './PhoneApp'

/**
 * The phone app: the TV app's start (src/main.tsx) with the phone's own screens. Everything behind the
 * screens is the same: the container (App.ts), the data, the texts, and the players, which open over the
 * screens on the stage, as on a TV.
 */
async function main(): Promise<void> {
  const root = document.getElementById('app') as HTMLElement
  // The players' buttons: a tap presses what it lands on, every time (kit/focus/engine.ts, player/mouse.ts).
  focusEngine.mouse = 'touch'
  followTextDirection(document.body)
  setKeyMap(platform.keys)
  Texts.init()
  await platform.init()
  // One screen on its own, for the tests (#bench/line-ups?phone=1): see workbench.tsx.
  const hash = window.location.hash
  if (hash.indexOf('#bench/') === 0) {
    const { workbench } = await import('../workbench')
    if (await workbench(root, hash)) return
  }
  const unknown: Device = { model: '', os: '', uhd: false, hdr: false }
  const c = await App.onCreate({ device: await orDefault(unknown, () => platform.device()) })
  alertsToNotices(c)
  // Back on the last player closes it: under it are the phone's screens, not the end of the app.
  activities.onLeave = () => activities.top?.finish()
  // As the TV app does when it opens: what is old is fetched again, and an update that was cut off is finished.
  c.refreshIfStale()
  let askedAt = Date.now()
  const goOn = async () => {
    void c.refreshFreeGuide()
    // An update that still runs goes on by itself. At most one each few minutes: the provider is asked for it.
    if (c.sync.state.value instanceof SyncState.Running || Date.now() - askedAt < 3 * 60_000) return
    if ((await c.catalogUpdate()) === CatalogUpdate.NOT_DUE) return
    askedAt = Date.now()
    c.refreshIfStale()
  }
  // A phone app is open for minutes, not evenings: what is lacking is fetched shortly after each opening, and
  // looked at again while it stays open.
  c.guideRetryMs = 0
  let soon = 0
  const guideSoon = () => {
    window.clearTimeout(soon)
    soon = window.setTimeout(() => void goOn(), 5000)
  }
  guideSoon()
  window.setInterval(() => {
    if (!document.hidden) void goOn()
  }, 10 * 60_000)
  platform.onVisibility((visible, playsOn) => {
    if (!playsOn) activities.setVisible(visible)
    else if (!visible) activities.top?.onUserLeaveHint()
    if (visible) {
      App.container.household.look()
      App.container.calendar.look()
      guideSoon()
    } else {
      App.container.leaveFreeGuide()
      App.container.household.rested()
    }
  })
  createRoot(root).render(
    <FocusRoot>
      <PhoneApp />
    </FocusRoot>,
  )
}

void main()
