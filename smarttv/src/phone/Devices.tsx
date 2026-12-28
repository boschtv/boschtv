import { useState } from 'react'
import { HouseholdSetup, type SetupView } from '../data/household/Setup'
import { MutableStateFlow } from '../kit/flow'
import { useFlow, useLaunched, useScope } from '../kit/hooks'
import { useContainer } from '../ui/Components'
import { setupPage } from '../ui/household/setupPage'
import { stateText, useDevices } from '../ui/household/useDevices'
import { t } from '../ui/Texts'
import { Button, Icon, PhoneIcon } from './parts'
import { Confirm } from './Profiles'
import { Row, Section } from './rows'
import css from './Devices.module.css'
import login from './Login.module.css'

const NONE = new MutableStateFlow<SetupView>({ at: 'checking' })

/** The question at login and in Settings, for a finger. */
export function SetupSteps(p: { setup: HouseholdSetup }): JSX.Element | null {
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
      <h1 className={login.title}>{page.title}</h1>
      {page.text ? <p className={login.text}>{page.text}</p> : null}
      {page.code ? <p className={css.code}>{page.code}</p> : null}
      {page.ask ? (
        <>
          <input className={login.field} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={page.title} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go" data-testid="recovery-code" />
          {page.ask.problem !== null ? <p className={login.status}>{page.ask.problem}</p> : null}
        </>
      ) : null}
      {page.choices.map((it, i) => (
        <Button key={it.text} kind={i === 0 ? 'main' : 'plain'} wide label={it.text} onTap={page.ask && i === 0 ? send : it.run} />
      ))}
      {page.note ? <p className={login.note}>{page.note}</p> : null}
    </form>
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
          onTap={() => {
            const s = new HouseholdSetup(c.household, c.prefs.source.value, scope, true)
            setSetup(s)
            s.begin()
          }}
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
