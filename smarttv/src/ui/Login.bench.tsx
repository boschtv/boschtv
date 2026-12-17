/** Benches of the login screens. `login=no` (the address) keeps the workbench from logging in first. */
import { useEffect, useState } from 'react'
import { SyncRunning } from '../data/Sync'
import { useFlow } from '../kit/hooks'
import type { Benches } from '../workbench'
import { CatalogProgress, LoginScreen } from './Login'
import { useContainer } from './Components'

/** Says in the corner when the login was kept, which is what the screen's job is. */
function Saved(): JSX.Element | null {
  const c = useContainer()
  const source = useFlow(c.prefs.source)
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  if (!ready || !source.isConfigured) return null
  return (
    <div data-testid="bench-source" style={{ position: 'absolute', right: 24, bottom: 24, color: '#9096B5', font: '24px monospace' }}>
      {'saved: ' + source.host + ' ' + source.username}
    </div>
  )
}

export const benches: Benches = {
  /** #bench/login?login=no: the first-run login. */
  login: () => (
    <>
      <LoginScreen />
      <Saved />
    </>
  ),
  /** #bench/login-add: "add a subscription" from Settings. */
  'login-add': () => <LoginScreen add />,
  /** #bench/catalog-progress?p=0.4: the first catalog being built. */
  'catalog-progress': (params) => <CatalogProgress running={new SyncRunning(Number(params.get('p') ?? '0.4'), 'Reading the films', true)} />,
}
