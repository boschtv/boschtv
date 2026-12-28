import { useState } from 'react'
import type { Asking } from '../data/household/Household'
import { HouseholdSetup, type SetupView } from '../data/household/Setup'
import { MutableStateFlow } from '../kit/flow'
import { useFlow, useLaunched, useScope } from '../kit/hooks'
import { useContainer } from '../ui/Components'
import { setupPage } from '../ui/household/setupPage'
import { stateText, useDevices } from '../ui/household/useDevices'
import { t } from '../ui/Texts'
import { useDevicesWindow } from '../ui/household/useDevicesWindow'
import { Button, Icon, PhoneIcon, Sheet } from './parts'
import { Confirm } from './Profiles'
import { Row, Section } from './rows'
import css from './Devices.module.css'
import login from './Login.module.css'

const NONE = new MutableStateFlow<SetupView>({ at: 'checking' })

/** The question at login and in Settings, for a finger. */
export function SetupSteps(p: { setup: HouseholdSetup; sheet?: boolean }): JSX.Element | null {
  const view = useFlow(p.setup.view)
  const page = setupPage(view, p.setup)
  const [typed, setTyped] = useState('')
  if (page === null) return null
  const send = () => {
    if (typed.trim() !== '') p.setup.enter(typed)
  }
  return (
    <form
      className={css.steps}
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
    >
      {p.sheet ? null : <h1 className={login.title}>{page.title}</h1>}
      {page.text ? <p className={login.text}>{page.text}</p> : null}
      {page.code ? <p className={css.code}>{page.code}</p> : null}
      {page.ask ? (
        <>
          <input className={login.field} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={page.title} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go" data-testid="recovery-code" />
          {page.ask.problem !== null ? <p className={login.status}>{page.ask.problem}</p> : null}
        </>
      ) : null}
      {page.choices.map((it, i) => (
        <Button key={i + it.text} kind={i === 0 ? 'main' : 'plain'} wide label={it.text} onTap={page.ask && i === 0 ? send : it.run} />
      ))}
      {page.note ? <p className={login.note}>{page.note}</p> : null}
    </form>
  )
}

/** The windows the app opens by itself (ui/household/DevicesPrompt.tsx), as a sheet over the tabs. */
export function DevicesSheet(p: { quiet: boolean }): JSX.Element | null {
  const c = useContainer()
  const kids = useFlow(c.profiles.active)?.kids ?? false
  const [fresh, setFresh] = useState(true)
  useLaunched(async (s) => {
    await s.delay(45_000)
    setFresh(false)
  }, [])
  const window = useDevicesWindow(p.quiet && !kids, fresh)
  if (window === null) return null
  return window.kind === 'setup' ? <SetupSheet setup={window.setup} /> : <JoinSheet key={window.who.join} who={window.who} failed={window.failed} />
}

function SetupSheet(p: { setup: HouseholdSetup }): JSX.Element | null {
  const windows = useContainer().devicesWindows
  const page = setupPage(useFlow(p.setup.view), p.setup)
  if (page === null) return null
  return (
    <Sheet title={page.title} onClose={() => windows.close()}>
      <div className={css.inSheet} data-testid="devices-window">
        <SetupSteps setup={p.setup} sheet />
      </div>
    </Sheet>
  )
}

function JoinSheet(p: { who: Asking; failed: boolean }): JSX.Element {
  const windows = useContainer().devicesWindows
  return (
    <Sheet title={t('devices_asks', p.who.name)} onClose={() => windows.close()}>
      <div className={css.inSheet} data-testid="devices-window">
        <p className={login.text}>{t('devices_asks_same')}</p>
        <p className={css.code}>{p.who.code}</p>
        {p.failed ? <p className={login.status}>{t('devices_offline')}</p> : null}
        <Button kind="main" wide label={t('devices_allow')} onTap={() => windows.answer(p.who, true)} />
        <Button wide label={t('devices_refuse')} onTap={() => windows.answer(p.who, false)} />
        <Button wide label={t('devices_not_now')} onTap={() => windows.close()} />
      </div>
    </Sheet>
  )
}

/** Settings > Your devices, as on the TV (ui/household/DevicesSection.tsx). */
export function DevicesPart(p: { time: (ms: number) => string; date: (ms: number) => string }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const m = useDevices()
  const [setup, setSetup] = useState<HouseholdSetup | null>(null)
  const [ask, setAsk] = useState<{ title: string; text?: string; yes: string; run: () => void } | null>(null)
  const view = useFlow(setup?.view ?? NONE)
  useLaunched((s) => void s.invokeOnCancel(() => setup?.close()), [setup])
  useLaunched(() => {
    if (view.at === 'done') setSetup(null)
  }, [view.at])
  const start = () => {
    const s = new HouseholdSetup(c.household, c.prefs.source.value, scope, true)
    setSetup(s)
    s.begin()
  }
  // Who is who was not answered yet: that comes before anything else here.
  const unsure = useFlow(c.household.unsure) !== null
  useLaunched(() => {
    if (m.state.on && unsure && setup === null) start()
  }, [m.state.on, unsure])

  if (setup !== null)
    return (
      <div className={css.inSettings}>
        <SetupSteps setup={setup} />
      </div>
    )
  const line = stateText(m.state, p.time)
  if (!m.state.on)
    return (
      <div className={css.inSettings}>
        {line !== null ? <p className={login.status}>{line}</p> : null}
        <p className={login.text}>{t('devices_about')}</p>
        <Button
          kind="main"
          wide
          label={t('devices_turn_on')}
          onTap={start}
        />
      </div>
    )
  return (
    <>
      <div className={css.inSettings}>
        <p className={m.state.problem === null ? login.note : login.status}>{line}</p>
        {m.asking.map((a) => (
          <div key={a.join} className={css.asks}>
            <p className={css.asksTitle}>{t('devices_asks', a.name)}</p>
            <p className={login.text}>{t('devices_asks_code', a.code)}</p>
            <div className={css.answers}>
              <Button wide label={t('devices_refuse')} onTap={() => m.refuse(a)} />
              <Button kind="main" wide label={t('devices_allow')} onTap={() => m.allow(a)} />
            </div>
          </div>
        ))}
        {m.note !== null ? <p className={login.status}>{m.note}</p> : null}
      </div>
      {m.details !== null ? (
        <Section title="">
          {m.details.devices.map((d) => {
            const name = d.name ?? 'BoschTV'
            return d.me ? (
              <Row key={d.id} icon={<PhoneIcon name="devices" size={20} />} label={name} hint={t('devices_this')} />
            ) : (
              <Row
                key={d.id}
                icon={<PhoneIcon name="devices" size={20} />}
                label={name}
                hint={t('devices_last_used', p.date(d.used))}
                value={t('devices_remove')}
                onTap={() => setAsk({ title: t('devices_remove') + ' ' + name, text: t('devices_keep'), yes: t('devices_remove'), run: () => m.remove(d) })}
              />
            )
          })}
        </Section>
      ) : null}
      <div className={css.inSettings}>
        <p className={login.note}>{t('devices_add_hint')}</p>
        {m.code !== null ? (
          <>
            <p className={css.codeLong}>{m.code}</p>
            <p className={login.status}>{t('devices_write_down')}</p>
          </>
        ) : null}
      </div>
      <Section title="">
        <Row icon={<Icon sym="Replay" size={20} filled />} label={t('devices_new_code')} hint={t('devices_new_code_hint')} onTap={m.makeCode} />
        <Row
          icon={<PhoneIcon name="logout" size={20} />}
          danger
          label={t('devices_stop')}
          onTap={() => setAsk({ title: t('devices_stop'), text: t('devices_keep'), yes: t('devices_stop'), run: m.stop })}
        />
        <Row
          icon={<Icon sym="Delete" size={20} filled />}
          danger
          label={t('devices_erase')}
          onTap={() => setAsk({ title: t('devices_erase'), text: t('devices_keep'), yes: t('devices_erase'), run: m.erase })}
        />
      </Section>
      {ask !== null ? (
        <Confirm
          title={ask.title}
          text={ask.text}
          yes={ask.yes}
          onNo={() => setAsk(null)}
          onYes={() => {
            setAsk(null)
            ask.run()
          }}
        />
      ) : null}
    </>
  )
}
