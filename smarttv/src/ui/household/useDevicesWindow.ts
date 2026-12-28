import { useRef } from 'react'
import type { DevicesWindow } from '../../data/household/Windows'
import { useLifecycle } from '../../kit/activity'
import { useFlow, useLaunched } from '../../kit/hooks'
import { useContainer } from '../Components'

const same = (a: DevicesWindow | null, b: DevicesWindow | null) =>
  a !== null && b !== null && (a.kind === 'join' ? a.who.join : a.setup) === (b.kind === 'join' ? b.who.join : b.setup)

/**
 * The window the app opens by itself about other devices; null when there is none, or it has to wait. [quiet]: nothing
 * else is going on. [fresh]: the app was only just opened; later the question whether to share would interrupt.
 */
export function useDevicesWindow(quiet: boolean, fresh: boolean): DevicesWindow | null {
  const c = useContainer()
  const window = useFlow(c.devicesWindows.window)
  const lifecycle = useLifecycle()
  const open = useRef<DevicesWindow | null>(null)
  useLaunched((s) => {
    c.devicesWindows.start()
    // Not behind a film, or with the app in the background.
    let looking: ReturnType<typeof s.child> | null = null
    const look = (e: string) => {
      if (e === 'ON_RESUME' && looking === null) {
        looking = s.child()
        c.household.watchAsking(looking, false)
      } else if (e === 'ON_PAUSE') {
        looking?.cancel()
        looking = null
      }
    }
    lifecycle.addObserver(look)
    s.invokeOnCancel(() => lifecycle.removeObserver(look))
  }, [c, lifecycle])
  const at = window?.kind === 'setup' ? window.setup.view.value.at : null
  const may = quiet && (fresh || (at !== 'first' && at !== 'used'))
  // Once it is open it stays, whatever step it is at.
  open.current = window !== null && (may || same(open.current, window)) ? window : null
  return open.current
}
