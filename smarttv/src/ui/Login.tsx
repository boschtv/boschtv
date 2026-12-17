/**
 * ui/Login.kt: first run (type the server, user name and password), the viewer's language after the first
 * login, the catalog progress screen and [Field], the text field every screen uses.
 *
 * Left out, because only Android has them (PORTING.md): the phone sign-in (the QR code, `qrBitmap`,
 * `SetupServer`). A pasted link or "server: / user: / pass:" text in the server field fills all three
 * fields instead, which is what the phone page did with its link box.
 */
import { useEffect, useRef, useState } from 'react'
import { Language } from '../core/Language'
import { CredentialParser } from '../data/xtream/CredentialParser'
import { Source } from '../data/xtream/Xtream'
import { SyncRunning } from '../data/Sync'
import { useBackHandler } from '../kit/focus/back'
import { focusEngine, type FocusProps } from '../kit/focus/engine'
import { Focusable, useFocusRequester } from '../kit/focus/react'
import { useFlow, useLaunched, useScope } from '../kit/hooks'
import { Key } from '../kit/keys'
import { orNull } from '../kit/scope'
import { px } from '../kit/stage'
import { Pill, useContainer } from './Components'
import { DrawableIcon } from './Sym'
import { languageTitle, t } from './Texts'
import css from './Login.module.css'

/** Compose's `KeyboardType`: what the on-screen keyboard offers. */
export type KeyboardType = 'Text' | 'Uri' | 'Number' | 'Password' | 'Email'

/** `e.message` of anything that was thrown. */
function messageOf(e: unknown): string | null {
  if (e instanceof Error) return e.message === '' ? null : e.message
  return null
}

/**
 * First run: type the login here. With [add] it saves a second subscription next to the one in use (from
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
      } else {
        setStatus(t('login_failed', account?.message ?? messageOf(failure) ?? t('unknown_error')))
      }
    })
  }

  useLaunched(async (s) => {
    await s.delay(200)
    first.requestFocus()
  }, [])
  const sync = useFlow(c.sync.state)
  useBackHandler(add, () => {
    c.adding.value = false
  })

  // The phone's link box, as a paste into the server field: a link or "server / user / pass" text.
  const pasted = (text: string): boolean => {
    const src = CredentialParser.parse(text)
    if (src === null) return false
    setHost(src.host)
    setUser(src.username)
    setPass(src.password)
    return true
  }

  if (accepted !== null && !busy) return <LanguageStep onDone={() => load(accepted)} />

  const running = sync instanceof SyncRunning ? sync : null
  return (
    <div className={css.screen}>
      <div className={css.form}>
        <div className={css.logoRow}>
          <DrawableIcon name="ic_logo" size={52} />
          <span className={'text-displayMedium ' + css.pre}>{'  boschtv'}</span>
        </div>
        <span className={'text-titleLarge ' + css.title}>{t(add ? 'add_subscription_title' : 'login_title')}</span>
        <Field value={host} onChange={setHost} hint={t('server_hint')} type="Uri" onPaste={pasted} />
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
            <span className={'text-titleMedium ' + css.accentSoft + ' ' + css.pre}>{running.message + '  ' + Math.trunc(running.progress * 100) + '%'}</span>
            <ProgressBar progress={running.progress} />
            <span className={'text-bodyMedium ' + css.muted}>{t('first_time')}</span>
          </>
        ) : status !== null ? (
          <span className={'text-titleMedium ' + css.accentSoft}>{status}</span>
        ) : null}
      </div>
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

/**
 * After the first login: the viewer's language. It is the language of the subtitles and of the provider's
 * listings, not of the sound, which stays as the film was made; said plainly, because someone who watches
 * English films with Dutch subtitles would otherwise answer "English". The TV's own language is chosen first.
 */
function LanguageStep(p: { onDone: () => void }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const content = useFlow(c.prefs.content)
  const go = useFocusRequester()
  useLaunched(async (s) => {
    await c.prefs.startFromDeviceLanguage()
    await s.delay(200)
    go.requestFocus()
  }, [])
  return (
    <div className={css.language}>
      <div className={css.logoRow}>
        <DrawableIcon name="ic_logo" size={52} />
        <span className={'text-displayMedium ' + css.pre}>{'  boschtv'}</span>
      </div>
      <span className={'text-headlineMedium ' + css.text}>{t('your_language_title')}</span>
      <span className={'text-bodyLarge ' + css.soft + ' ' + css.max760}>{t('your_language_hint')}</span>
      <span className={'text-bodyLarge ' + css.accentSoft + ' ' + css.max760}>{t('your_language_example')}</span>
      <div className={css.choices}>
        {Language.choices.map((l) => (
          <Pill
            key={l.name}
            text={languageTitle(l)}
            onClick={() => {
              if (l !== content.home) scope.launch(async () => void (await c.prefs.saveContent(content.copy({ home: l }))))
            }}
            selected
            primary={l === content.home}
          />
        ))}
      </div>
      <Pill text={t('language_continue')} onClick={p.onDone} className={css.continueButton} focus={{ requester: go }} primary height={40} />
      <span className={'text-bodyMedium ' + css.muted}>{t('language_later')}</span>
    </div>
  )
}

/**
 * A subscription whose catalog is being built for the first time: the same bar as at the first login.
 */
export function CatalogProgress(p: { running: SyncRunning }): JSX.Element {
  return (
    <div className={css.progress}>
      <span className={'text-headlineLarge ' + css.text}>{t('building_catalog')}</span>
      <span className={'text-titleMedium ' + css.accentSoft + ' ' + css.pre}>{p.running.message + '  ' + Math.trunc(p.running.progress * 100) + '%'}</span>
      <ProgressBar progress={p.running.progress} />
      <span className={'text-bodyMedium ' + css.muted}>{t('first_time')}</span>
    </div>
  )
}

/*
 * The text field. The one place where the browser's own focus is used: the remote moves over the field
 * like over a button (a Focusable); OK puts the browser's focus in the <input>, which opens the TV's
 * on-screen keyboard; while it is open the keys belong to the field (kit/focus/react.tsx lets typing
 * keys through). Done (Enter on the keyboard) and Cancel/Back give the remote back.
 *
 * What the TVs send, for the one place to fix when a real TV differs (none of it could be tried here):
 *  - Samsung Tizen: the IME's "Done" key arrives as keydown 65376, "Cancel" as 65385; other IME keys are
 *    229. A connected keyboard's Enter also gives 65376 and Escape 65385. The input must be blurred or
 *    the IME stays open. Tizen 6.0 on has no Cancel key but sends Back (10009) for it.
 *    https://developer.samsung.com/smarttv/develop/guides/user-interaction/keyboardime.html
 *  - LG webOS: Enter on the virtual keyboard is keydown 13, Back closes it with keydown 461 (both reach
 *    the page, other keys do not), and from webOS TV 3.0 `document` gets `keyboardStateChange` with
 *    `detail.visibility === false` when the keyboard goes away, however it went (the input keeps the
 *    browser's focus then, so it is blurred here).
 *    https://webostv.developer.lge.com/develop/guides/system-ui-visibility
 *  - Desktop Chrome (the tests): Enter is 13, Escape is 27 (Back).
 */
const IME_DONE = 65376
const IME_CANCEL = 65385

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
    if (!p.last) focusEngine.moveFocus('down')
    else p.onDone?.()
  }
  const latest = useRef(finish)
  latest.current = finish

  useEffect(() => {
    // webOS: the keyboard went away (any way); the input would keep the browser's focus.
    const hidden = (e: Event) => {
      const detail = (e as CustomEvent<{ visibility?: boolean }>).detail
      if (detail && detail.visibility === false && typing()) input.current?.blur()
    }
    document.addEventListener('keyboardStateChange', hidden)
    return () => document.removeEventListener('keyboardStateChange', hidden)
  }, [])

  const focus: FocusProps = {
    ...p.focus,
    onFocusChanged: (s) => {
      p.focus?.onFocusChanged?.(s)
      // The remote moved on (up/down between fields): the keyboard goes with it.
      if (!s.isFocused && typing()) input.current?.blur()
    },
    onPreviewKey: (e) => {
      const r = p.focus?.onPreviewKey?.(e)
      if (r === true) return true
      if (!typing()) return false
      if (e.key === Key.DPAD_CENTER || e.keyCode === IME_DONE) {
        if (e.action === 'down') latest.current(true)
        return true
      }
      if (e.key === Key.BACK || e.keyCode === IME_CANCEL) {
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
    </Focusable>
  )
}

