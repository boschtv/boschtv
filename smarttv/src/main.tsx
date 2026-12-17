import './gen/fonts.css'
import './gen/theme.css'
import './global.css'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ActivityHost, activities, startActivity } from './kit/activity'
import { FocusRoot } from './kit/focus/react'
import { setKeyMap } from './kit/keys'
import { orDefault } from './kit/scope'
import { fitStage } from './kit/stage'
import { MainActivity } from './MainActivity'
import { platform } from './platform'
import type { Device } from './platform/Platform'
import { alertsToNotices } from './ui/Alerts'
import { Texts } from './ui/Texts'

async function main(): Promise<void> {
  const stage = document.getElementById('stage') as HTMLElement
  fitStage(stage)
  setKeyMap(platform.keys)
  Texts.init()
  await platform.init()

  // One part or one screen on its own (#gallery, #bench/detail, ...): see workbench.tsx.
  const hash = window.location.hash
  if (hash.length > 1) {
    const { workbench } = await import('./workbench')
    if (await workbench(stage, hash)) return
  }

  // Application.onCreate(): one of everything, before the first screen is drawn.
  const unknown: Device = { model: '', os: '', uhd: false, hdr: false }
  const c = await App.onCreate({ device: await orDefault(unknown, () => platform.device()) })
  // Every alert also goes in the list of notifications. Here and not in App.ts, which draws no text.
  alertsToNotices(c)

  // The app in one page: MainActivity, and the players that open over it.
  createRoot(stage).render(
    <FocusRoot>
      <ActivityHost />
    </FocusRoot>,
  )
  // Back on the first screen leaves the app, as on Android.
  activities.onEmpty = () => platform.exit()
  // Another app or the TV's home screen in front: the screens stop, as Android's do.
  platform.onVisibility((visible) => activities.setVisible(visible))
  startActivity(MainActivity, {})
}

void main()
