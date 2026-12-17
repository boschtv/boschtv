import './gen/fonts.css'
import './gen/theme.css'
import './global.css'
import { createRoot } from 'react-dom/client'
import { FocusRoot } from './kit/focus/react'
import { setKeyMap } from './kit/keys'
import { Sandbox } from './kit/Sandbox'
import { fitStage } from './kit/stage'
import { Lab } from './player/Lab'
import { platform } from './platform'
import { Gallery } from './ui/Gallery'
import { Texts } from './ui/Texts'

async function main(): Promise<void> {
  const stage = document.getElementById('stage') as HTMLElement
  fitStage(stage)
  setKeyMap(platform.keys)
  Texts.init()
  await platform.init()
  // Development screens, until the real ones are in: #gallery (components), #player-lab (video).
  const hash = window.location.hash
  const screen = hash === '#gallery' ? <Gallery /> : hash === '#player-lab' ? <Lab /> : <Sandbox />
  createRoot(stage).render(<FocusRoot>{screen}</FocusRoot>)
}

void main()
