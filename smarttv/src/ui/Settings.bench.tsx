/** Bench of the settings page. */
import { useEffect } from 'react'
import { useFocusRequester } from '../kit/focus/react'
import { useConst } from '../kit/hooks'
import type { PhoneSetup } from '../platform/Platform'
import type { Benches } from '../workbench'
import { PhoneSetupContext } from '../setup/PhoneSetupView'
import { benchNav } from './Browse.bench'
import { SettingsScreen } from './Settings'

/** A phone-setup server that lives in the page (as Login.bench's), at a made-up address. */
const fakePhone: PhoneSetup = {
  async start() {
    return 'http://192.168.1.23:8765'
  },
  stop() {},
}

const nothing = (): void => {}

function Bench(): JSX.Element {
  const focus = useFocusRequester()
  const nav = useConst(benchNav)
  useEffect(() => {
    focus.requestFocus()
  }, [focus])
  return (
    <SettingsScreen nav={nav} focus={focus} onDeep={nothing} />
  )
}

export const benches: Benches = {
  /** #bench/settings */
  settings: () => <Bench />,
  /** #bench/settings-phone: the same, with a phone server (the QR card in Settings > Subtitles). */
  'settings-phone': () => (
    <PhoneSetupContext.Provider value={fakePhone}>
      <Bench />
    </PhoneSetupContext.Provider>
  ),
}
