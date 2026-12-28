import { useRef, useState } from 'react'
import { HouseholdSetup } from '../../data/household/Setup'
import { useFocusRequester } from '../../kit/focus/react'
import { useFlow, useLaunched, useScope } from '../../kit/hooks'
import { Pill, useContainer } from '../Components'
import { t } from '../Texts'
import { SetupSteps } from './SetupSteps'
import { stateText, useDevices } from './useDevices'
import css from './Household.module.css'

/** Settings > Your devices: the same profiles and history on every device, and who has them. */
export function DevicesSection(p: { time: (ms: number) => string; date: (ms: number) => string }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const m = useDevices()
  const [setup, setSetup] = useState<HouseholdSetup | null>(null)
  /** The button to press again: 'stop', 'erase' or a device. */
  const [sure, setSure] = useState<string | null>(null)
  const top = useFocusRequester()
  /** Stopped here: the page is about to become the one that offers it. */
  const leaving = useRef(false)

  const start = () => {
    const s = new HouseholdSetup(c.household, c.prefs.source.value, scope, true)
    setSetup(s)
    s.begin()
  }
  useLaunched((s) => void s.invokeOnCancel(() => setup?.close()), [setup])
  // Who is who was not answered yet: that comes before anything else here.
  const unsure = useFlow(c.household.unsure) !== null
  useLaunched(() => {
    if (m.state.on && unsure && setup === null) start()
  }, [m.state.on, unsure])

  useLaunched(async (s) => {
    if (m.state.on || !leaving.current) return
    leaving.current = false
    await s.delay(100)
    top.requestFocus()
  }, [m.state.on])

  if (setup !== null) return <Turning setup={setup} onDone={() => { setSetup(null); scope.launch(async (s) => { await s.delay(100); top.requestFocus() }) }} />

  const line = stateText(m.state, p.time)
  if (!m.state.on)
    return (
      <>
        {line !== null ? <span className={'text-titleMedium lines ' + css.accentSoft + ' ' + css.max640}>{line}</span> : null}
        <span className={'text-bodyMedium lines ' + css.soft + ' ' + css.max640}>{t('devices_about')}</span>
        <Pill text={t('devices_turn_on')} onClick={start} selected focus={{ requester: top }} />
      </>
    )

  // The button goes away with what it was for: the remote moves on first, or it would land in the menu.
  const andGo = (run: () => void) => () => {
    top.requestFocus()
    run()
  }
  const leave = (run: () => void) => () => {
    leaving.current = true
    run()
  }
  const twice = (what: string, run: () => void) => () => {
    if (sure === what) {
      setSure(null)
      run()
    } else setSure(what)
  }
  return (
    <>
      <span className={'text-titleMedium lines ' + css.max640 + ' ' + (m.state.problem === null ? css.muted : css.accentSoft)}>{line}</span>
      {m.asking.map((a) => (
        <div key={a.join} className={css.asks}>
          <span className={'text-titleMedium lines ' + css.text}>{t('devices_asks', a.name)}</span>
          <span className={'text-bodyMedium lines ' + css.soft}>{t('devices_asks_code', a.code)}</span>
          <div className={css.choices}>
            <Pill text={t('devices_allow')} onClick={andGo(() => m.allow(a))} selected primary />
            <Pill text={t('devices_refuse')} onClick={andGo(() => m.refuse(a))} selected />
          </div>
        </div>
      ))}
      {(m.details?.devices ?? []).map((d) => (
        <div key={d.id} className={css.device}>
          <div className={css.deviceText}>
            <div className={'text-titleMedium ' + css.text}>{d.name ?? 'BoschTV'}</div>
            <div className={'text-bodyMedium ' + css.muted}>{d.me ? t('devices_this') : t('devices_last_used', p.date(d.used))}</div>
          </div>
          {d.me ? null : <Pill text={t(sure === d.id ? 'sure_again' : 'devices_remove')} onClick={twice(d.id, andGo(() => m.remove(d)))} selected primary={sure === d.id} />}
        </div>
      ))}
      <span className={'text-bodyMedium lines ' + css.muted + ' ' + css.max640}>{t('devices_add_hint')}</span>
      {m.note !== null ? <span className={'text-titleMedium lines ' + css.accentSoft + ' ' + css.max640}>{m.note}</span> : null}
      {m.code !== null ? (
        <>
          <span className={'text-headlineMedium ' + css.codeLong}>{m.code}</span>
          <span className={'text-bodyMedium lines ' + css.accentSoft}>{t('devices_write_down')}</span>
        </>
      ) : null}
      <Pill text={t('devices_new_code')} onClick={m.makeCode} selected focus={{ requester: top }} />
      <span className={'text-bodyMedium lines ' + css.muted + ' ' + css.max640}>{t('devices_new_code_hint')}</span>
      <div className={css.choices}>
        <Pill text={t(sure === 'stop' ? 'sure_again' : 'devices_stop')} onClick={twice('stop', leave(m.stop))} selected primary={sure === 'stop'} />
        <Pill text={t(sure === 'erase' ? 'sure_again' : 'devices_erase')} onClick={twice('erase', leave(m.erase))} selected primary={sure === 'erase'} />
      </div>
      <span className={'text-bodyMedium lines ' + css.muted}>{t('devices_keep')}</span>
    </>
  )
}

function Turning(p: { setup: HouseholdSetup; onDone: () => void }): JSX.Element {
  const view = useFlow(p.setup.view)
  useLaunched(() => {
    if (view.at === 'done') p.onDone()
  }, [view.at])
  return <SetupSteps setup={p.setup} heading="text-titleLarge" />
}
