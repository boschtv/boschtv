/** Bench of the settings page. */
import { useEffect } from 'react'
import { useFocusRequester } from '../kit/focus/react'
import type { Benches } from '../workbench'
import { SettingsScreen } from './Settings'

function Bench(): JSX.Element {
  const focus = useFocusRequester()
  useEffect(() => {
    focus.requestFocus()
  }, [focus])
  return <SettingsScreen focus={focus} />
}

export const benches: Benches = {
  /** #bench/settings */
  settings: () => <Bench />,
}
