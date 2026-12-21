import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { SyncState } from '../data/Sync'
import { ActivityHost, activities } from '../kit/activity'
import { useFlow, useLaunched } from '../kit/hooks'
import { fitStage } from '../kit/stage'
import { platform } from '../platform'
import { useContainer } from '../ui/Components'
import { CatalogProgress, LoginScreen } from './Login'
import { Shell } from './Shell'

/**
 * What the phone shows, as the TV app's MainActivity Root decides it: the login until there is a
 * subscription, the catalog being built for a new one, then the tabs for the profile in use. The players
 * open over all of it.
 */
export function PhoneApp(): JSX.Element {
  const c = useContainer()
  const src = useFlow(c.prefs.source)
  const adding = useFlow(c.adding)
  const syncing = useFlow(c.sync.state)
  const version = useFlow(c.sync.version)
  const [empty, setEmpty] = useState(false)
  useLaunched(
    async (s) => {
      setEmpty(await s.guard(c.catalog.isEmpty()))
    },
    [version],
  )
  const active = useFlow(c.profiles.active)

  let screen: JSX.Element | null
  if (!src.isConfigured) screen = <LoginScreen />
  else if (adding) screen = <LoginScreen add />
  else if (syncing instanceof SyncState.Running && empty) screen = <CatalogProgress running={syncing} />
  // Another profile, or one turned into a child's: its own tabs and rows, from the start.
  else if (active != null) screen = <Shell key={active.id + '/' + active.kids} />
  else screen = null
  return (
    <>
      {screen}
      <PlayerLayer />
    </>
  )
}

/**
 * The players are the TV app's (PlayerActivity, LiveActivity, TrailerActivity: Playback.ts starts them), drawn
 * on the stage over the phone's screens. They are drawn for a wide screen, so while one is open the phone is
 * held sideways where it can be (Platform.holdSideways), and the stage fills the screen as the desktop
 * app's window. A phone that is still upright shows the stage as wide as the phone until it is turned.
 */
function PlayerLayer(): JSX.Element {
  const open = useFlow(activities.stack).length > 0
  const sideways = useSideways()
  const stage = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!open) return
    platform.holdSideways?.(true)
    return () => platform.holdSideways?.(false)
  }, [open])
  useLayoutEffect(() => {
    const el = stage.current
    if (!open || !el) return
    return fitStage(el, sideways)
  }, [open, sideways])
  return (
    <div className="phone-player" hidden={!open}>
      <div id="stage" ref={stage}>
        <ActivityHost />
      </div>
    </div>
  )
}

/** Whether the phone is held sideways (wider than tall). */
function useSideways(): boolean {
  const [sideways, setSideways] = useState(() => window.innerWidth > window.innerHeight)
  useEffect(() => {
    const changed = () => setSideways(window.innerWidth > window.innerHeight)
    window.addEventListener('resize', changed)
    return () => window.removeEventListener('resize', changed)
  }, [])
  return sideways
}
