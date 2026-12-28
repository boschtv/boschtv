/**
 * ui/Login.kt: first run (scan the QR code and paste the line on your phone, or type it here), the
 * viewer's language after the first login, the catalog progress screen and [Field], the text field every
 * screen uses.
 *
 * The phone page itself is setup/SetupServer.ts; the TV serves it where it can (`platform.phoneSetup`:
 * LG so far). Where it cannot, the card on the right is left out, which is what Android shows when the TV
 * has no network address.
 */
import { useRef, useState } from 'react'
import type { Country } from '../core/Country'
import type { Language } from '../core/Language'
import type { ContentPrefs } from '../core/Taxonomy'
import { HouseholdSetup } from '../data/household/Setup'
import { Source } from '../data/xtream/Xtream'
import { SyncRunning } from '../data/Sync'
import { useBackHandler } from '../kit/focus/back'
import { focusEngine, type FocusProps } from '../kit/focus/engine'
import { Focusable, useFocusRequester } from '../kit/focus/react'
import { useFlow, useLatest, useLaunched, useScope } from '../kit/hooks'
import { orNull } from '../kit/scope'
import { VerticalScroll } from '../kit/scroll'
import { px } from '../kit/stage'
import { QrCode, useSetupServer } from '../setup/PhoneSetupView'
import { IptvForm } from '../setup/SetupServer'
import { CountryChoices, LanguageChoices } from './Choices'
import { Pill, useContainer } from './Components'
import { isImeCancel, isImeDone, useKeyboardHidden } from './components/Ime'
import { SetupSteps } from './household/SetupSteps'
import { DrawableIcon } from './Sym'
import { t } from './Texts'
import css from './Login.module.css'

/** Compose's `KeyboardType`: what the on-screen keyboard offers. */
export type KeyboardType = 'Text' | 'Uri' | 'Number' | 'Password' | 'Email'

/** `e.message` of anything that was thrown. */
function messageOf(e: unknown): string | null {
  if (e instanceof Error) return e.message === '' ? null : e.message
  return null
}

/**
 * First run: scan the QR code and paste the line on your phone, or type it here. With [add] it saves a second subscription next to the one in use (from
 * Settings); Back returns without adding one.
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
  const first = useFocusRequester()
  /** The provider took the login: now the viewer's language, before the catalog is loaded in it. */
  const [accepted, setAccepted] = useState<Source | null>(null)
  /** After the language: whether this TV goes on with the profiles of the other devices. */
  const [setup, setSetup] = useState<HouseholdSetup | null>(null)
  const [languageDone, setLanguageDone] = useState(false)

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

  const login = (src: Source) => {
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
      // A quick check of the login first; the long catalog load waits for the viewer's language,
      // because that decides which of the provider's listings it keeps.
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

  // The phone's answer arrives outside this render: it goes to the login of the latest one.
  const latestLogin = useLatest(login)
  const address = useSetupServer(
    () =>
      new IptvForm((src) => {
        setHost(src.host)
        setUser(src.username)
        setPass(src.password)
        latestLogin.current(src)
      }),
  )
  useLaunched(async (s) => {
    await s.delay(200)
    first.requestFocus()
  }, [])
  const sync = useFlow(c.sync.state)
  useBackHandler(add, () => {
    c.adding.value = false
  })

  if (accepted !== null && !busy) {
    if (!languageDone || setup === null) return <LanguageStep onDone={() => setLanguageDone(true)} />
    return <DevicesStep setup={setup} onDone={() => load(accepted)} />
  }

  const running = sync instanceof SyncRunning ? sync : null
  return (
    <div className={css.screen}>
      <div className={css.form}>
        <div className={css.logoRow}>
          <DrawableIcon name="ic_logo" size={52} />
          <span className={'text-displayMedium ' + css.pre}>{'  boschtv'}</span>
        </div>
        <span className={'text-titleLarge ' + css.title}>{t(add ? 'add_subscription_title' : 'login_title')}</span>
        <Field value={host} onChange={setHost} hint={t('server_hint')} type="Uri" />
        <Field value={user} onChange={setUser} hint={t('username')} />
        <Field value={pass} onChange={setPass} hint={t('password')} type="Password" last secret />
        <Pill
          text={busy ? t('busy') : t('log_in')}
          onClick={() => login(Source.of(host, user, pass))}
          className={css.loginButton}
          focus={{ requester: first }}
          primary
          height={40}
        />
        {busy && running !== null ? (
          <>
            <span className={'text-titleMedium ' + css.accentSoft + ' ' + css.pre}>{running.message + ' (' + Math.trunc(running.progress * 100) + '%)'}</span>
            <ProgressBar progress={running.progress} />
            <span className={'text-bodyMedium lines ' + css.muted}>{t('first_time')}</span>
          </>
        ) : status !== null ? (
          <span className={'text-titleMedium lines ' + css.accentSoft}>{status}</span>
        ) : null}
      </div>
      {address !== null ? (
        // undefined: the TV is still starting its server; the room is kept so nothing jumps when it comes.
        <div className={css.phone} style={address === undefined ? { visibility: 'hidden' } : undefined}>
          {address !== undefined ? <QrCode text={address} size={220} padding={14} corner={16} contentDescription={t('qr_to', address)} /> : null}
          <span className={'text-titleLarge ' + css.text}>{t('easier_phone')}</span>
          <span className={'text-bodyMedium lines ' + css.muted}>{t('phone_paste', address ?? '')}</span>
        </div>
      ) : null}
    </div>
  )
}

/** The bar of the catalog: [progress] of it, at least 2 %. */
function ProgressBar(p: { progress: number }): JSX.Element {
  const w = Math.min(1, Math.max(0.02, p.progress))
  return (
    <div className={css.bar}>
      <div className={css.barFill} style={{ width: w * 100 + '%' }} />
    </div>
  )
}

/** Before the first catalog: how much the provider has per country and language is not known yet. */
const NO_COUNTS: Map<Country, number> = new Map()
const NO_LANGUAGE_COUNTS: Map<Language, number> = new Map()

/**
 * After the first login: the languages of films and series, and the countries of the TV channels. The first
 * language is that of the subtitles, not of the sound, which stays as the film was made; said plainly,
 * because someone who watches English films with Dutch subtitles would otherwise put "English" first. The
 * TV's own language and country are there to start with.
 */
function LanguageStep(p: { onDone: () => void }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const content = useFlow(c.prefs.content)
  const go = useFocusRequester()
  const save = (next: ContentPrefs): void => {
    scope.launch(async () => void (await c.prefs.saveContent(next)))
  }
  useLaunched(async (s) => {
    await c.prefs.startFromDeviceLanguage()
    await s.delay(200)
    go.requestFocus()
  }, [])
  return (
    <VerticalScroll className={css.language} margin={8}>
      <div className={css.languageStack}>
        <div className={css.logoRow}>
          <DrawableIcon name="ic_logo" size={52} />
          <span className={'text-displayMedium ' + css.pre}>{'  boschtv'}</span>
        </div>
        <span className={'text-headlineMedium ' + css.text}>{t('your_language_title')}</span>
        <span className={'text-titleLarge ' + css.text + ' ' + css.languages}>{t('languages_title')}</span>
        <LanguageChoices content={content} counts={NO_LANGUAGE_COUNTS} onChange={save} />
        <span className={'text-bodyMedium lines ' + css.soft + ' ' + css.max760}>{t('languages_hint')}</span>
        <span className={'text-bodyMedium lines ' + css.accentSoft + ' ' + css.max760}>{t('your_language_example')}</span>
        <span className={'text-titleLarge ' + css.text + ' ' + css.countries}>{t('countries_title')}</span>
        <CountryChoices content={content} counts={NO_COUNTS} onChange={save} />
        <span className={'text-bodyMedium lines ' + css.soft + ' ' + css.max760}>{t('countries_hint')}</span>
        <Pill text={t('language_continue')} onClick={p.onDone} className={css.continueButton} focus={{ requester: go }} primary height={40} />
        <span className={'text-bodyMedium lines ' + css.muted}>{t('language_later')}</span>
      </div>
    </VerticalScroll>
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
    <VerticalScroll className={css.language} margin={8}>
      {view.at !== 'done' ? (
        <div className={css.languageStack}>
          <div className={css.logoRow}>
            <DrawableIcon name="ic_logo" size={52} />
            <span className={'text-displayMedium ' + css.pre}>{'  boschtv'}</span>
          </div>
          <SetupSteps setup={p.setup} heading="text-headlineMedium" />
        </div>
      ) : null}
    </VerticalScroll>
  )
}

/**
 * A subscription whose catalog is being built for the first time: the same bar as at the first login.
 */
export function CatalogProgress(p: { running: SyncRunning }): JSX.Element {
  return (
    <div className={css.progress}>
      <span className={'text-headlineLarge ' + css.text}>{t('building_catalog')}</span>
      <span className={'text-titleMedium ' + css.accentSoft + ' ' + css.pre}>{p.running.message + ' (' + Math.trunc(p.running.progress * 100) + '%)'}</span>
      <ProgressBar progress={p.running.progress} />
      <span className={'text-bodyMedium lines ' + css.muted}>{t('first_time')}</span>
    </div>
  )
}

/*
 * The text field. The one place where the browser's own focus is used: the remote moves over the field
 * like over a button (a Focusable); OK puts the browser's focus in the <input>, which opens the TV's
 * on-screen keyboard; while it is open the keys belong to the field (kit/focus/react.tsx lets typing
 * keys through). Done (Enter on the keyboard) and Cancel/Back give the remote back. What each TV sends
 * for Done and Cancel is described in components/Ime.ts.
 */

/**
 * Set while "Next" on the keyboard moves the remote to the field below: that field takes the keyboard
 * at once, as Compose's ImeAction.Next does (the keyboard stays open and the typing goes on there).
 */
let typingMovesOn = false

/** Tab, from a computer's keyboard (no TV remote has it). */
const TAB = 9

export function Field(p: {
  value: string
  onChange: (v: string) => void
  hint: string
  /** Width in dp; the whole line when left out (Kotlin's `Modifier.width`). */
  width?: number
  focus?: FocusProps
  type?: KeyboardType
  last?: boolean
  secret?: boolean
  onDone?: () => void
  /** The text of a paste; true: used, the field does not get it. */
  onPaste?: (text: string) => boolean
}): JSX.Element {
  const input = useRef<HTMLInputElement | null>(null)
  const type = p.type ?? 'Text'
  const typing = () => input.current !== null && document.activeElement === input.current

  /** The keyboard is done: the remote is ours again. [done]: Done/Enter, not Cancel/Back. */
  const finish = (done: boolean) => {
    input.current?.blur()
    if (!done) return
    // Next on a field that is not the last, Done on the last one.
    if (!p.last) {
      typingMovesOn = true
      focusEngine.moveFocus('down')
      typingMovesOn = false
    } else p.onDone?.()
  }
  const latest = useRef(finish)
  latest.current = finish

  useKeyboardHidden(() => {
    if (typing()) input.current?.blur()
  })

  const focus: FocusProps = {
    ...p.focus,
    onFocusChanged: (s) => {
      p.focus?.onFocusChanged?.(s)
      // The remote moved on (up/down between fields): the keyboard goes with it.
      if (!s.isFocused && typing()) input.current?.blur()
      if (s.isFocused && typingMovesOn) input.current?.focus()
    },
    onPreviewKey: (e) => {
      const r = p.focus?.onPreviewKey?.(e)
      if (r === true) return true
      // Tab and Shift+Tab, as in any form on a computer: to the field below or above, typing on there (on
      // the last field, Tab goes on to the button below it).
      if (e.keyCode === TAB) {
        if (e.action === 'down') {
          typingMovesOn = true
          try {
            focusEngine.moveFocus(e.native?.shiftKey === true ? 'up' : 'down')
          } finally {
            typingMovesOn = false
          }
        }
        return true
      }
      if (!typing()) return false
      if (isImeDone(e)) {
        if (e.action === 'down') latest.current(true)
        return true
      }
      if (isImeCancel(e)) {
        if (e.action === 'down') latest.current(false)
        return true
      }
      return false
    },
  }

  const inputType = p.secret ? 'password' : type === 'Uri' ? 'url' : type === 'Email' ? 'email' : 'text'
  const mode = type === 'Number' ? 'numeric' : undefined
  return (
    <Focusable
      className={css.field}
      style={p.width !== undefined ? { width: px(p.width), alignSelf: 'flex-start' } : undefined}
      focus={focus}
      onClick={() => input.current?.focus()}
    >
      {p.value === '' ? <span className={'text-titleMedium ' + css.hint}>{p.hint}</span> : null}
      <input
        ref={input}
        className={'text-titleLarge ' + css.input}
        type={inputType}
        // Browsers' own number/url checks would refuse what is typed half way: the field says what it is
        // through inputmode instead.
        {...(mode ? { inputMode: mode } : {})}
        value={p.value}
        tabIndex={-1}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint={p.last ? 'done' : 'next'}
        onChange={(e) => p.onChange(e.target.value)}
        onPaste={(e) => {
          if (p.onPaste && p.onPaste(e.clipboardData.getData('text'))) e.preventDefault()
        }}
      />
      {/* Compose shows the blinking cursor in a field that has the remote, keyboard open or not; the
          browser only while the <input> has its own focus. This draws it the rest of the time: an
          invisible copy of the text with the cursor after it (CSS hides it while typing). */}
      <span className={'text-titleLarge ' + css.mirror + (p.secret ? ' ' + css.secret : '')} aria-hidden="true">
        {p.value}
        <span className={css.caret} />
      </span>
    </Focusable>
  )
}

