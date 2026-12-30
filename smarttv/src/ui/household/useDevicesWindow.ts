import { useRef } from 'react'
import type { DevicesWindow } from '../../data/household/Windows'
import { useFlow, useLaunched } from '../../kit/hooks'
import { useContainer } from '../Components'

/**
 * The window the app opens by itself about other devices; null when there is none, or it has to wait. [quiet]: nothing
 * else is going on. [fresh]: the app was only just opened; later the question whether to share would interrupt.
 */
export function useDevicesWindow(quiet: boolean, fresh: boolean): DevicesWindow | null {
  const c = useContainer()
  const window = useFlow(c.devicesWindows.window)
  const open = useRef<DevicesWindow | null>(null)
  useLaunched(() => c.devicesWindows.start(), [c])
  const at = window?.setup.view.value.at
  const may = quiet && (fresh || (at !== 'first' && at !== 'used'))
  // Once it is open it stays, whatever step it is at.
  open.current = window !== null && (may || open.current?.setup === window.setup) ? window : null
  return open.current
}
