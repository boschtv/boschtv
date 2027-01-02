import './gen/fonts.css'
import './gen/theme.css'
import './global.css'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ActivityHost, activities, startActivity } from './kit/activity'
import { focusEngine } from './kit/focus/engine'
import { FocusRoot } from './kit/focus/react'
import { setKeyMap } from './kit/keys'
import { starter } from './kit/ownFile'
import { orDefault } from './kit/scope'
import { fitStage } from './kit/stage'
import { loadTextFonts } from './kit/text'
import { followTextDirection } from './kit/textDirection'
import { Type } from './gen/theme'
import { MainActivity } from './MainActivity'
import { platform } from './platform'
import type { Device } from './platform/Platform'
import { alertsToNotices } from './ui/Alerts'
import { Texts } from './ui/Texts'

async function main(): Promise<void> {
  const stage = document.getElementById('stage') as HTMLElement
  // A computer: the stage fills its window, whatever its shape (kit/stage.ts; a TV's screen is 16:9), and
  // the pointer is a mouse that selects on a click, not on passing over (kit/focus/engine.ts, mouse).
  const computer = platform.name === 'desktop'
  fitStage(stage, computer)
  if (computer) focusEngine.mouse = 'computer'
  // A Persian or Arabic text reads from the right, as in Compose: see kit/textDirection.
  followTextDirection(document.body)
  setKeyMap(platform.keys)
  Texts.init()
  // TEXT_GRID: the fonts of the type scale (and of the body text) before the first screen, the others right
  // after it, so no text is drawn late. See loadTextFonts.
  const fonts = __TEXT_GRID__ ? loadTextFonts(firstFonts()) : Promise.resolve()
  await platform.init()
  await fonts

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
  activities.onLeave = () => platform.exit()
  // Another app or the TV's home screen in front: the screens stop, as Android's do.
  platform.onVisibility((visible) => {
    activities.setVisible(visible)
    if (visible) {
      App.container.household.look()
      App.container.calendar.look()
    } else App.container.household.rested()
  })
  startActivity(MainActivity, {})
  // Samsung: tells the starter that this version works, or it goes back to the one before (src/boot/boot.ts).
  // React takes everything off the stage when a screen breaks.
  const s = starter()
  if (s) setTimeout(() => (stage.childElementCount > 0 ? s.opened() : s.failed()), 4000)
}

/** The font families of the type scale and the body (14sp, 400), with the symbols at those sizes. */
function firstFonts(): string[] {
  const styles = Object.keys(Type).map((k) => Type[k as keyof typeof Type])
  const sizes = [28].concat(styles.map((t) => t.fontSize * 2))
  return ['Geist W400 Z28']
    .concat(styles.map((t) => `${t.fontFamily} W${t.fontWeight} Z${t.fontSize * 2}`))
    .concat(sizes.map((px) => 'Symbols Z' + px))
}

main().catch((e: unknown) => {
  const s = starter()
  if (s) s.failed()
  throw e
})
