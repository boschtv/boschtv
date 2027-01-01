import { useRef, useState } from 'react'
import { HouseholdSetup } from '../../data/household/Setup'
import { useFocusRequester } from '../../kit/focus/react'
import { FocusRequester } from '../../kit/focus/engine'
import { useConst, useFlow, useLaunched, useScope } from '../../kit/hooks'
import { Pill, useContainer } from '../Components'
import { Questions, WindowIcon } from '../Popup'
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
  const top = useFocusRequester()
  const stop = useFocusRequester()
  /** Each device's own button, for when the answer is no. */
  const buttons = useConst(() => new Map<string, FocusRequester>())
  const buttonOf = (id: string): FocusRequester => {
    const r = buttons.get(id) ?? new FocusRequester()
    buttons.set(id, r)
    return r
  }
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
  const askRemove = (id: string, name: string, onYes: () => void) =>
    Questions.ask({
      title: t('remove_named', name) + '?',
      about: t('remove_device_hint'),
      picture: <WindowIcon icon="Devices" />,
      back: buttonOf(id),
      answers: [{ label: t('remove_named', name), onYes }],
    })
  const askStop = () =>
    Questions.ask({
      title: t('stop_syncing') + '?',
      about: t('devices_keep'),
      picture: <WindowIcon icon="Devices" />,
      back: stop,
      answers: [
        { label: t('devices_stop'), onYes: leave(m.stop) },
        { label: t('devices_erase'), onYes: leave(m.erase) },
      ],
    })
  return (
    <>
      <span className={'text-titleMedium lines ' + css.max640 + ' ' + (m.state.problem === null ? css.muted : css.accentSoft)}>{line}</span>
      {(m.details?.devices ?? []).map((d) => (
        <div key={d.id} className={css.device}>
          <div className={css.deviceText}>
            <div className={'text-titleMedium ' + css.text}>{d.name ?? 'BoschTV'}</div>
            <div className={'text-bodyMedium ' + css.muted}>{d.me ? t('devices_this') : t('devices_last_used', p.date(d.used))}</div>
          </div>
          {d.me ? null : <Pill text={t('devices_remove')} onClick={() => askRemove(d.id, d.name ?? 'BoschTV', andGo(() => m.remove(d)))} focus={{ requester: buttonOf(d.id) }} selected />}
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
      <Pill text={t('stop_syncing')} onClick={askStop} focus={{ requester: stop }} selected />
      <span className={'text-bodyMedium lines ' + css.muted}>{t('stop_syncing_hint')}</span>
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
