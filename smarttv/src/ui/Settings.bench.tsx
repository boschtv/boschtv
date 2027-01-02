/** Bench of the settings page. */
import { useEffect } from 'react'
import { useFocusRequester } from '../kit/focus/react'
import { useConst } from '../kit/hooks'
import type { PhoneSetup, SelfUpdate } from '../platform/Platform'
import type { Benches } from '../workbench'
import { PhoneSetupContext } from '../setup/PhoneSetupView'
import { benchNav } from './Browse.bench'
import { Updater, UpdaterFetching, UpdaterReady, UpdaterWentBack, type UpdaterState } from '../system/Updater'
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
  /** #bench/settings. ?update=fetching|ready|back: the app's own row as a Samsung TV shows it. */
  settings: (params, c) => {
    const show = params.get('update')
    if (show) {
      const tv: SelfUpdate = { installs: false, install: async () => {}, openStore: async () => false, fetchNext: async () => ({ found: 'nothing' }) }
      const u = new Updater(c.http, tv, '', '2.50.0')
      ;(c as unknown as { updater: Updater }).updater = u
      const state: UpdaterState = show === 'fetching' ? new UpdaterFetching('2.51.0', 0.42) : show === 'ready' ? new UpdaterReady('2.51.0') : new UpdaterWentBack('2.51.0')
      ;(u as unknown as { _state: { value: UpdaterState } })._state.value = state
    }
    return <Bench />
  },
  /** #bench/settings-phone: the same, with a phone server (the QR card in Settings > Subtitles). */
  'settings-phone': () => (
    <PhoneSetupContext.Provider value={fakePhone}>
      <Bench />
    </PhoneSetupContext.Provider>
  ),
}
