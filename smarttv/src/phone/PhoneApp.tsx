import { useEffect, useState } from 'react'
import { SyncState } from '../data/Sync'
import { useFlow, useLaunched } from '../kit/hooks'
import { useContainer } from '../ui/Components'
import { phoneGestures } from './gestures'
import { CatalogProgress, LoginScreen } from './Login'
import { PhonePlayerContext, PlayerLayer, UnderFilm, usePhonePlayer } from './Player'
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
  const player = usePhonePlayer()
  useEffect(phoneGestures, [])
  return (
    <PhonePlayerContext.Provider value={player}>
      <div className={'phone-screens' + (player.small ? ' under-player' : '')}>
        <UnderFilm />
        {screen}
      </div>
      <PlayerLayer />
    </PhonePlayerContext.Provider>
  )
}
