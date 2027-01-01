import { useState } from 'react'
import type { ContentPrefs } from '../core/Taxonomy'
import { HouseholdSetup } from '../data/household/Setup'
import { SyncRunning } from '../data/Sync'
import { Source } from '../data/xtream/Xtream'
import { useFlow, useLaunched, useScope } from '../kit/hooks'
import { useContainer } from '../ui/Components'
import { t } from '../ui/Texts'
import { CountryChoices, LanguageChoices } from './Choices'
import { SetupSteps } from './Devices'
import { Button, Logo, PhoneIcon, Progress } from './parts'
import css from './Login.module.css'

/** `e.message` of anything that was thrown. */
function messageOf(e: unknown): string | null {
  if (e instanceof Error) return e.message === '' ? null : e.message
  return null
}

/**
 * Logging in, as on the TV (ui/Login.tsx): the provider's address, name and password; the login is checked
 * first, then the viewer's language is asked, then the catalog is built. With [add] it adds a subscription next
 * to the one in use (from Settings), and the cross goes back without adding one.
 */
export function LoginScreen(p: { add?: boolean }): JSX.Element {
  const add = p.add ?? false
  const c = useContainer()
  const scope = useScope()
  const [host, setHost] = useState('')
  const [user, setUser] = useState('')
  const [pass, setPass] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // The provider took the login: now the viewer's language, before the catalog is loaded in it.
  const [accepted, setAccepted] = useState<Source | null>(null)
  // After the language: whether this phone goes on with the profiles of the other devices.
  const [setup, setSetup] = useState<HouseholdSetup | null>(null)
  const [languageDone, setLanguageDone] = useState(false)
  const sync = useFlow(c.sync.state)

  const load = (src: Source) => {
    setBusy(true)
    setStatus(t('logging_in'))
    scope.launch(async () => {
      const result = await c.sync.sync(src)
      if (result.isSuccess) {
        await c.prefs.saveSource(src)
        c.refreshIfStale()
      } else {
        setStatus(t('login_failed', messageOf(result.error) ?? t('unknown_error')))
        setAccepted(null)
        setLanguageDone(false)
      }
      setBusy(false)
    })
  }

  const login = () => {
    const src = Source.of(host, user, pass)
    if (busy || accepted !== null) return
    if (!src.isConfigured) {
      setStatus(t('fill_in'))
      return
    }
    setBusy(true)
    setStatus(t('logging_in'))
    scope.launch(async () => {
      if (add) {
        // Only checked here: its catalog is built after the app has switched to it.
        try {
          await c.addSubscription(src)
        } catch (e) {
          setStatus(t('login_failed', messageOf(e) ?? t('unknown_error')))
        }
        setBusy(false)
        return
      }
      let account: Awaited<ReturnType<typeof c.client.account>> | null = null
      let failure: unknown = null
      try {
        account = await c.client.account(src)
      } catch (e) {
        failure = e
      }
      setBusy(false)
      if (account !== null && account.active) {
        setStatus(null)
        setAccepted(src)
        // Looked up while the language is chosen, so nobody has to wait for it.
        const s = new HouseholdSetup(c.household, src, scope, false)
        s.begin()
        setSetup(s)
      } else {
        setStatus(t('login_failed', account?.message ?? messageOf(failure) ?? t('unknown_error')))
      }
    })
  }

  if (accepted !== null && !busy && status === null) {
    if (!languageDone || setup === null) return <LanguageStep onDone={() => setLanguageDone(true)} />
    return <DevicesStep setup={setup} onDone={() => load(accepted)} />
  }

  const running = busy && sync instanceof SyncRunning ? sync : null
  return (
    <div className={css.screen}>
      {add ? (
        <button className={css.close} onClick={() => (c.adding.value = false)} aria-label={t('cancel')}>
          <PhoneIcon name="close" />
        </button>
      ) : null}
      <form
        className={css.form}
        onSubmit={(e) => {
          e.preventDefault()
          login()
        }}
      >
        <div className={css.brand}>
          <Logo size={44} />
          <span className={css.brandName}>boschtv</span>
        </div>
        <h1 className={css.title}>{t(add ? 'add_subscription_title' : 'login_title')}</h1>
        <input className={css.field} value={host} onChange={(e) => setHost(e.target.value)} placeholder={t('server_hint')} type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="next" data-testid="login-server" />
        <input className={css.field} value={user} onChange={(e) => setUser(e.target.value)} placeholder={t('username')} autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="username" enterKeyHint="next" data-testid="login-username" />
        <input className={css.field} value={pass} onChange={(e) => setPass(e.target.value)} placeholder={t('password')} type="password" autoComplete="current-password" enterKeyHint="go" data-testid="login-password" />
        <button type="submit" className={css.submit} disabled={busy} data-testid="login-submit">
          {busy ? t('busy') : t('log_in')}
        </button>
        {running !== null ? (
          <>
            <span className={css.status}>{running.message + '  ' + Math.trunc(running.progress * 100) + '%'}</span>
            <Progress value={Math.max(0.02, running.progress)} />
            <span className={css.note}>{t('first_time')}</span>
          </>
        ) : status !== null ? (
          <span className={css.status} data-testid="login-status">
            {status}
          </span>
        ) : null}
      </form>
    </div>
  )
}

/**
 * After the first login: the viewer's language (of the subtitles and the provider's listings, not of the
 * sound), as on the TV. The phone's own language is chosen first.
 */
function LanguageStep(p: { onDone: () => void }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const content = useFlow(c.prefs.content)
  const save = (next: ContentPrefs) => scope.launch(async () => void (await c.prefs.saveContent(next)))
  useLaunched(async () => {
    await c.prefs.startFromDeviceLanguage()
  }, [])
  return (
    <div className={css.screen}>
      <div className={css.form}>
        <div className={css.brand}>
          <Logo size={44} />
          <span className={css.brandName}>boschtv</span>
        </div>
        <h1 className={css.title}>{t('your_language_title')}</h1>
        <div>
          <h2 className={css.listTitle}>{t('languages_title')}</h2>
          <p className={css.text}>{t('languages_hint')}</p>
        </div>
        <LanguageChoices content={content} onChange={save} />
        <div>
          <h2 className={css.listTitle}>{t('countries_title')}</h2>
          <p className={css.text}>{t('countries_hint')}</p>
        </div>
        <CountryChoices content={content} onChange={save} />
        <Button kind="main" wide label={t('language_continue')} onTap={p.onDone} />
        <p className={css.note}>{t('language_later')}</p>
      </div>
    </div>
  )
}

/** The last question before the catalog: the same profiles as on the other devices? Nothing to see when there is nothing to ask. */
function DevicesStep(p: { setup: HouseholdSetup; onDone: () => void }): JSX.Element {
  const c = useContainer()
  const view = useFlow(p.setup.view)
  useLaunched(() => {
    if (view.at !== 'done') return
    if (p.setup.wasAsked) void c.prefs.saveDevicesAsked()
    p.onDone()
  }, [view.at])
  return (
    <div className={css.screen}>
      {view.at !== 'done' ? (
        <div className={css.form}>
          <div className={css.brand}>
            <Logo size={44} />
            <span className={css.brandName}>boschtv</span>
          </div>
          <SetupSteps setup={p.setup} />
        </div>
      ) : null}
    </div>
  )
}

/** A subscription whose catalog is being built for the first time: the same bar as at the first login. */
export function CatalogProgress(p: { running: SyncRunning }): JSX.Element {
  return (
    <div className={css.screen}>
      <div className={css.form}>
        <h1 className={css.title}>{t('building_catalog')}</h1>
        <span className={css.status}>{p.running.message + '  ' + Math.trunc(p.running.progress * 100) + '%'}</span>
        <Progress value={Math.max(0.02, p.running.progress)} />
        <span className={css.note}>{t('first_time')}</span>
      </div>
    </div>
  )
}
