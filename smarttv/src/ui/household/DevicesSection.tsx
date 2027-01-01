import { useRef, useState } from 'react'
import type { OwnDevice } from '../../data/household/Household'
import { HouseholdSetup } from '../../data/household/Setup'
import type { FocusRequester } from '../../kit/focus/engine'
import { useFocusRequester } from '../../kit/focus/react'
import { useFlow, useLaunched, useScope } from '../../kit/hooks'
import type { Panels } from '../Choices'
import { ChoiceRow, Pill, useContainer } from '../Components'
import { SidePanel, panelNote } from '../Notifications'
import { Group, Opens } from '../SettingsParts'
import { t } from '../Texts'
import { longDate, moment } from '../dates'
import { SetupSteps } from './SetupSteps'
import { stateText, useDevices } from './useDevices'
import css from './Household.module.css'

/** Settings > Your devices: the same profiles and history on every device, and who has them. */
export function DevicesSection(p: { panels: Panels }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const m = useDevices()
  const [setup, setSetup] = useState<HouseholdSetup | null>(null)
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

  if (setup !== null)
    return (
      <div className={css.sides}>
        <Turning setup={setup} onDone={() => { setSetup(null); scope.launch(async (s) => { await s.delay(100); top.requestFocus() }) }} />
      </div>
    )

  const s = m.state
  const calm = s.on && s.problem === null
  const synced = s.on && calm && s.syncedAt > 0 ? t('devices_synced', moment(s.syncedAt)) : null
  const line = synced === null ? stateText(s, moment) : null
  /** The panel goes first and the remote is back on this page, before lines here disappear. */
  const after = (run: () => void, to?: FocusRequester) => () => {
    p.panels.close(to)
    scope.launch(async (it) => {
      await it.delay(250)
      run()
    })
  }
  const leave = (run: () => void) =>
    after(() => {
      leaving.current = true
      run()
    })
  return (
    <>
      <Group text={t('share_same')} first end={synced} />
      {line !== null ? <span className={'text-bodyMedium lines ' + css.sides + ' ' + css.max640 + ' ' + (calm ? css.muted : css.accentSoft)}>{line}</span> : null}
      {!s.on ? (
        <div className={css.sides}>
          <span className={'text-bodyMedium lines ' + css.soft + ' ' + css.max640}>{t('devices_about')}</span>
          <div className={css.turnOn}>
            <Pill text={t('devices_turn_on')} onClick={start} selected focus={{ requester: top }} />
          </div>
        </div>
      ) : (
        <>
          {(m.details?.devices ?? []).filter((d) => d.me).map((d) => (
            <ChoiceRow key={d.id} text={d.name ?? 'BoschTV'} selected onClick={() => {}} focus={{ requester: top }} detail={t('devices_this')} />
          ))}
          {(m.details?.devices ?? []).filter((d) => !d.me).map((d) => (
            <Opens key={d.id} panels={p.panels} text={d.name ?? 'BoschTV'} detail={t('devices_last_used', longDate(d.used))}
              panel={() => <RemoveDevice of={d} onDone={() => p.panels.close()} onRemove={after(() => m.remove(d), top)} />} />
          ))}
          <span className={'text-note lines ' + css.muted + ' ' + css.hint}>{t('devices_add_hint')}</span>
          {m.note !== null ? <span className={'text-bodyMedium lines ' + css.accentSoft + ' ' + css.sides}>{m.note}</span> : null}
          <Group text={t('more')} />
          <Opens panels={p.panels} text={t('devices_new_code')} detail={t('devices_new_code_hint')} panel={() => <RecoveryCode onDone={() => p.panels.close()} />} />
          <Opens panels={p.panels} text={t('stop_syncing')} detail={t('stop_syncing_hint')}
            panel={() => <StopSyncing onDone={() => p.panels.close()} onStop={leave(m.stop)} onErase={leave(m.erase)} />} />
        </>
      )}
    </>
  )
}

function RemoveDevice(p: { of: OwnDevice; onDone: () => void; onRemove: () => void }): JSX.Element {
  const first = useFocusRequester()
  const name = p.of.name ?? 'BoschTV'
  return (
    <SidePanel title={name} onDone={p.onDone} subtitle={t('devices_last_used', longDate(p.of.used))} first={first}>
      {[
        <ChoiceRow key="remove" text={t('remove_named', name)} selected={false} onClick={p.onRemove} focus={{ requester: first }} icon="Close" />,
        panelNote(t('remove_device_hint')),
      ]}
    </SidePanel>
  )
}

function StopSyncing(p: { onDone: () => void; onStop: () => void; onErase: () => void }): JSX.Element {
  const first = useFocusRequester()
  return (
    <SidePanel title={t('stop_syncing')} onDone={p.onDone} first={first}>
      {[
        panelNote(t('devices_keep')),
        <ChoiceRow key="cancel" text={t('cancel')} selected={false} onClick={p.onDone} focus={{ requester: first }} />,
        <ChoiceRow key="stop" text={t('devices_stop')} selected={false} onClick={p.onStop} />,
        <ChoiceRow key="erase" text={t('devices_erase')} selected={false} onClick={p.onErase} />,
      ]}
    </SidePanel>
  )
}

/** A code to get in with when no other device is at hand: made here, and shown this once. */
function RecoveryCode(p: { onDone: () => void }): JSX.Element {
  const { household } = useContainer()
  const scope = useScope()
  const first = useFocusRequester()
  const [code, setCode] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const make = () =>
    scope.launch(async () => {
      try {
        setCode(await household.newRecoveryCode())
        setFailed(false)
      } catch (e) {
        setFailed(true)
      }
    })
  return (
    <SidePanel title={t('devices_new_code')} onDone={p.onDone} first={first}>
      {[
        panelNote(t(code !== null ? 'devices_write_down' : 'devices_new_code_hint')),
        code !== null ? <div key="code" className={'text-titleLarge ' + css.codeLong + ' ' + css.panelCode}>{code}</div> : null,
        failed ? panelNote(t('devices_offline')) : null,
        // One line that stays, so the remote does too.
        <ChoiceRow key="do" text={t(code !== null ? 'done' : 'devices_new_code')} selected={false} onClick={code !== null ? p.onDone : make} focus={{ requester: first }} />,
      ]}
    </SidePanel>
  )
}

function Turning(p: { setup: HouseholdSetup; onDone: () => void }): JSX.Element {
  const view = useFlow(p.setup.view)
  useLaunched(() => {
    if (view.at === 'done') p.onDone()
  }, [view.at])
  return <SetupSteps setup={p.setup} heading="text-titleLarge" />
}
