/**
 * ui/Settings.kt: a list of subjects on the left, the chosen one on the right.
 *
 * Left out, because only Android has them (PORTING.md): the "Google TV home screen" lines (WatchNext).
 * "Check for updates" is there where the TV has a way to take a new version (system/Updater.ts): on LG it
 * installs it, or offers Homebrew Channel when the TV refuses; on Samsung it only says one is out. The phone sign-in for
 * OpenSubtitles (QR code) is there on a TV that can listen for a phone (`platform.phoneSetup`).
 */
import { useState, type ReactNode } from 'react'
import { ContentPrefs } from '../core/Taxonomy'
import { SignIn, type Quota } from '../data/OnlineSubtitles'
import { SyncFailed, SyncRunning } from '../data/Sync'
import { BuildConfig } from '../BuildConfig'
import { FocusRequester } from '../kit/focus/engine'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { useConst, useFlow, useLaunched, useLatest, useScope } from '../kit/hooks'
import { VerticalScroll } from '../kit/scroll'
import { CountryChoices, LanguageChoices } from './Choices'
import { Pill, Tile, useContainer } from './Components'
import { Field } from './Login'
import { DevicesSection } from './household/DevicesSection'
import { Questions, WindowIcon } from './Popup'
import { Avatar } from './Profiles'
import { Sym } from './Sym'
import { LANGS } from '../gen/strings'
import { LANGUAGE_NAMES, Texts, plural, t, type StringKey } from './Texts'
import { Ink } from './Theme'
import { Lines } from '../kit/Lines'
import { UpdaterAvailable, UpdaterChecking, UpdaterDownloading, UpdaterFailed, UpdaterInstalling, UpdaterRefused, UpdaterUpToDate } from '../system/Updater'
import { QrCode, useSetupServer } from '../setup/PhoneSetupView'
import { SubtitlesForm } from '../setup/SetupServer'
import css from './Settings.module.css'

/** The subjects of the settings page, in the order of the list. */
const SECTIONS: ReadonlyArray<{ id: string; title: StringKey }> = [
  { id: 'SUBSCRIPTION', title: 'subscription' },
  { id: 'DEVICES', title: 'devices_title' },
  { id: 'CATALOG', title: 'catalog' },
  { id: 'CONTENT', title: 'what_to_see' },
  { id: 'PLAYBACK', title: 'playback' },
  { id: 'SUBTITLES', title: 'os_section' },
  { id: 'LANGUAGE', title: 'app_language' },
  { id: 'DATA', title: 'data' },
  { id: 'APP', title: 'app' },
]

const pad2 = (n: number) => (n < 10 ? '0' : '') + n
/** "d MMMM yyyy" */
// SimpleDateFormat fixes the order of the parts; only the month's name follows the language.
const monthName = (d: Date, style: 'long' | 'short') => d.toLocaleDateString(Texts.language, { month: style })
const dateText = (ms: number) => {
  const d = new Date(ms)
  return d.getDate() + ' ' + monthName(d, 'long') + ' ' + d.getFullYear()
}
/** "HH:mm" */
const clock = (d: Date) => pad2(d.getHours()) + ':' + pad2(d.getMinutes())
/** "d MMM HH:mm" */
const timeText = (ms: number) => {
  const d = new Date(ms)
  return d.getDate() + ' ' + monthName(d, 'short') + ' ' + clock(d)
}

export function SettingsScreen(p: { focus: FocusRequester }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const [note, setNote] = useState<string | null>(null)
  const setContent = (next: ContentPrefs) =>
    scope.launch(async () => {
      await c.prefs.saveContent(next)
      setNote(t('settings_changed'))
      c.contentChanged()
    })

  // A list of subjects on the left, the chosen one on the right: one thing at a time instead of a wall of options.
  const [section, setSection] = useState('SUBSCRIPTION')
  const requesters = useConst(() => {
    const m: { [id: string]: FocusRequester } = {}
    for (const s of SECTIONS) m[s.id] = new FocusRequester()
    return m
  })

  return (
    <div className={css.screen}>
      <FocusGroup
        className={css.subjects}
        // Coming back from the right (or down from the menu bar) lands on the subject that is open.
        focus={{ requester: p.focus, enter: () => requesters[section] }}
      >
        <span className={'text-headlineLarge ' + css.heading1}>{t('settings')}</span>
        {SECTIONS.filter((s) => s.id !== 'DEVICES' || c.household.available).map((s) => (
          <Tile
            key={s.id}
            onClick={() => setSection(s.id)}
            onFocus={() => setSection(s.id)}
            className={css.subject}
            focus={{ requester: requesters[s.id] }}
            scale={1.02}
            color={s.id === section ? Ink.SurfaceHi : 'transparent'}
            focusedColor={Ink.Text}
            ring={false}
            focusedContent={Ink.Bg}
          >
            <div className={css.subjectBox}>
              <span className="text-titleMedium">{t(s.title)}</span>
            </div>
          </Tile>
        ))}
      </FocusGroup>
      <VerticalScroll className={css.content} margin={8}>
        <div className={css.stack}>
          {section === 'SUBSCRIPTION' ? <SubscriptionSection /> : null}
          {section === 'DEVICES' ? <DevicesSection time={timeText} date={dateText} /> : null}
          {section === 'CATALOG' ? <CatalogSection /> : null}
          {section === 'CONTENT' ? <ContentSection setContent={setContent} /> : null}
          {section === 'PLAYBACK' ? <PlaybackSection /> : null}
          {section === 'SUBTITLES' ? <OnlineSubtitlesSettings /> : null}
          {section === 'LANGUAGE' ? <LanguageSection /> : null}
          {section === 'DATA' ? <DataSection note={note} setNote={setNote} /> : null}
          {section === 'APP' ? <AppSection /> : null}
        </div>
      </VerticalScroll>
    </div>
  )
}

function Heading(p: { text: string }): JSX.Element {
  return <span className={'text-labelSmall ' + css.heading}>{p.text.toUpperCase()}</span>
}

function Info(p: { label: string; value: string }): JSX.Element {
  return (
    <div className={css.info}>
      <span className={'text-titleMedium ' + css.infoLabel}>{p.label}</span>
      <span className={'text-titleMedium ' + css.infoValue}>{p.value}</span>
    </div>
  )
}

function Toggle(p: { title: string; hint: string; on: boolean; onClick: () => void }): JSX.Element {
  return (
    <div className={css.toggle}>
      <Pill text={t(p.on ? 'on' : 'off')} onClick={p.onClick} className={css.on} selected primary={p.on} />
      <div>
        <div className={'text-titleMedium ' + css.text}>{p.title}</div>
        {p.hint !== '' ? <div className={'text-bodyMedium lines ' + css.muted}>{p.hint}</div> : null}
      </div>
    </div>
  )
}

function Flow(p: { children?: ReactNode }): JSX.Element {
  return <div className={css.flow}>{p.children}</div>
}

function SubscriptionSection(): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const source = useFlow(c.prefs.source)
  const account = useFlow(c.prefs.account)
  const subs = useFlow(c.prefs.subscriptions)
  const [forgetting, setForgetting] = useState<number | null>(null)
  const validUntil =
    account.expiresAt !== null ? (account.trial ? t('trial_suffix', dateText(account.expiresAt)) : dateText(account.expiresAt)) : t('unknown')
  return (
    <>
      <Info label={t('server')} value={source.host.replace(/^http:\/\//, '').replace(/^https:\/\//, '')} />
      <Info label={t('user')} value={source.username} />
      <Info label={t('valid_until')} value={validUntil} />
      <Info label={t('screens')} value={plural('n_screens', account.maxConnections)} />
      {account.problem !== null ? <span className={'text-titleMedium ' + css.accentSoft}>{account.problem}</span> : null}
      {/* More than one subscription (a second line, a backup): switch here. History and My List go along. */}
      <Flow>
        {subs.map((sub) =>
          sub.id !== c.subscription ? (
            <Fragment2 key={sub.id}>
              <Pill text={t('switch_to', sub.label)} onClick={() => scope.launch(async () => c.switchTo(sub.id))} selected icon={Sym.SwapHoriz} />
              <Pill
                text={forgetting === sub.id ? t('sure_again') : t('forget')}
                onClick={() => {
                  if (forgetting === sub.id)
                    scope.launch(async () => {
                      await c.forget(sub.id)
                      setForgetting(null)
                    })
                  else setForgetting(sub.id)
                }}
                selected
                primary={forgetting === sub.id}
              />
            </Fragment2>
          ) : null,
        )}
        <Pill text={t('add_subscription')} onClick={() => (c.adding.value = true)} selected icon={Sym.Add} />
      </Flow>
    </>
  )
}

function Fragment2(p: { children?: ReactNode }): JSX.Element {
  return <>{p.children}</>
}

function CatalogSection(): JSX.Element {
  const c = useContainer()
  const lastSync = useFlow(c.prefs.lastSync)
  const sync = useFlow(c.sync.state)
  const report = useFlow(c.prefs.syncReport)
  const status =
    sync instanceof SyncRunning
      ? sync.message + ' (' + Math.trunc(sync.progress * 100) + '%)'
      : sync instanceof SyncFailed
        ? t('failed_msg', sync.message)
        : lastSync > 0
          ? t('last_updated', timeText(lastSync))
          : t('not_updated')
  return (
    <>
      <div className={css.line}>
        <Pill text={t('update_catalog')} onClick={() => c.refreshIfStale(true)} selected />
        <span className={'text-titleMedium ' + css.soft}>{status}</span>
      </div>
      <span className={'text-bodyMedium lines ' + css.muted}>{t('auto_updates')}</span>
      {report !== null ? (
        <Lines max={2} className={'text-bodyMedium ' + css.soft}>
          {report}
        </Lines>
      ) : null}
    </>
  )
}

function ContentSection(p: { setContent: (c: ContentPrefs) => void }): JSX.Element {
  const c = useContainer()
  const content = useFlow(c.prefs.content)
  const { setContent } = p
  const counts = useFlow(c.prefs.countryCounts)
  const languageCounts = useFlow(c.prefs.languageCounts)
  return (
    <>
      <Heading text={t('languages_title')} />
      <LanguageChoices content={content} counts={languageCounts} onChange={setContent} />
      <span className={'text-bodyMedium lines ' + css.muted}>{t('languages_hint')}</span>
      <Heading text={t('countries_title')} />
      <CountryChoices content={content} counts={counts} onChange={setContent} />
      <span className={'text-bodyMedium lines ' + css.muted}>{t('countries_hint')}</span>
    </>
  )
}

function PlaybackSection(): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const sleepCheck = useFlow(c.prefs.sleepCheck)
  const previews = useFlow(c.prefs.previews)
  const hideScores = useFlow(c.prefs.hideScores)
  return (
    <>
      <Toggle
        title={t('still_watching_setting')}
        hint={t('still_watching_hint')}
        on={sleepCheck}
        onClick={() => scope.launch(async () => c.prefs.setSleepCheck(!sleepCheck))}
      />
      <span className={'text-bodyMedium lines ' + css.muted}>{t('frame_rate_note')}</span>

      <Heading text={t('previews')} />
      <Toggle title={t('previews_on')} hint="" on={previews[0]} onClick={() => scope.launch(async () => c.prefs.setPreviews(!previews[0], previews[1]))} />
      {previews[0] ? <Toggle title={t('previews_sound')} hint="" on={previews[1]} onClick={() => scope.launch(async () => c.prefs.setPreviews(true, !previews[1]))} /> : null}

      <Heading text={t('cat_sport')} />
      <Toggle title={t('scores_hide')} hint={t('scores_hide_hint')} on={hideScores} onClick={() => scope.launch(async () => c.prefs.setHideScores(!hideScores))} />
    </>
  )
}

/** The language of the app's own texts; what is watched has its own (ContentSection). */
function LanguageSection(): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  return (
    <>
      <FocusGroup className={css.flow}>
        {[null, ...LANGS].map((it) => (
          <Pill
            key={it ?? ''}
            text={it === null ? t('app_language_device') : LANGUAGE_NAMES[it]}
            onClick={() => scope.launch(async () => c.setLanguage(it))}
            selected
            primary={it === Texts.chosen}
          />
        ))}
      </FocusGroup>
      <span className={'text-bodyMedium lines ' + css.muted}>{t('app_language_hint')}</span>
    </>
  )
}

function DataSection(p: { note: string | null; setNote: (n: string | null) => void }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const profile = useFlow(c.profiles.active)
  const history = useFocusRequester()
  const out = useFocusRequester()
  return (
    <>
      <div className={css.buttons}>
        <Pill
          text={t('clear_history')}
          onClick={() =>
            Questions.ask({
              title: t('clear_sure', profile?.name ?? ''),
              about: t('clear_about'),
              goes: [t('continue_watching'), t('clear_seen'), t('clear_stats')],
              stays: [t('tab_my_list')],
              picture: profile !== null ? <Avatar avatar={profile.avatar} color={profile.color} size={42} name={profile.name} /> : <WindowIcon icon="History" />,
              back: history,
              answers: [{
                label: t('clear_history'),
                onYes: () => {
                  history.requestFocus()
                  scope.launch(async () => {
                    await c.library.clearHistory()
                    p.setNote(t('history_cleared'))
                  })
                },
              }],
            })
          }
          focus={{ requester: history }}
          selected
        />
        <Pill
          text={t('log_out')}
          onClick={() =>
            Questions.ask({
              title: t('log_out_sure'),
              about: t('log_out_keeps'),
              picture: <WindowIcon icon="Devices" />,
              back: out,
              answers: [{ label: t('log_out'), onYes: () => void scope.launch(async () => c.logout()) }],
            })
          }
          focus={{ requester: out }}
          selected
        />
      </div>
      {p.note !== null ? <span className={'text-titleMedium ' + css.accentSoft + ' ' + css.note}>{p.note}</span> : null}
    </>
  )
}

function AppSection(): JSX.Element {
  return (
    <>
      <Info label={t('version')} value={BuildConfig.VERSION_NAME} />
      <span className={'text-bodySmall lines ' + css.small}>{t('open_source')}</span>
      {/* Required by TMDB's API terms. */}
      <span className={'text-bodySmall lines ' + css.small}>{t('tmdb_credit')}</span>
      <span className={'text-bodySmall lines ' + css.small}>{t('avatar_credit')}</span>
      {useContainer().updater.enabled ? <AppUpdate /> : null}
    </>
  )
}

/** "Check for updates", or "Update to 2.34.0", with what the updater is doing next to it. */
function AppUpdate(): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const up = useFlow(c.updater.state)
  const [storeFailed, setStoreFailed] = useState(false)
  // Samsung: the new version is only named; it is installed the way the first one was.
  const offer = up instanceof UpdaterAvailable && c.updater.installs ? up : null
  const refused = up instanceof UpdaterRefused
  const status =
    up instanceof UpdaterChecking
      ? t('checking')
      : up instanceof UpdaterUpToDate
        ? t('up_to_date')
        : up instanceof UpdaterDownloading
          ? t('downloading_pct', Math.trunc(up.progress * 100))
          : up instanceof UpdaterInstalling
            ? t('update_installing', up.versionName)
            : up instanceof UpdaterFailed
              ? up.message
              : up instanceof UpdaterAvailable && !c.updater.installs
                ? t('update_available', up.versionName)
                : ''
  return (
    <>
      <div className={css.line}>
        <Pill
          text={refused ? t('open_homebrew') : offer ? t('update_to', offer.versionName) : t('check_updates')}
          onClick={() =>
            scope.launch(async () => {
              if (refused) setStoreFailed(!(await c.updater.openStore()))
              else if (offer) await c.updater.install()
              else await c.updater.check(true)
            })
          }
          selected
          primary={offer !== null || refused}
        />
        <span className={'text-titleMedium ' + css.soft}>{status}</span>
      </div>
      {refused ? <span className={'text-bodyMedium lines ' + css.muted}>{storeFailed ? t('homebrew_failed') : t('update_refused')}</span> : null}
      {up instanceof UpdaterAvailable && !c.updater.installs ? <span className={'text-bodyMedium lines ' + css.muted}>{t('update_reinstall')}</span> : null}
    </>
  )
}

/**
 * Subtitles from OpenSubtitles: on or off, and the viewer's own account. Without one, downloads count
 * against the household's 5 a day; with a free account, against its 20. Signing in works with the remote.
 */
function OnlineSubtitlesSettings(): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const subs = c.onlineSubs
  const on = useFlow(subs.on)
  const account = useFlow(subs.account)
  const [quota, setQuota] = useState<Quota | null>(null)
  useLaunched(async (s) => {
    if (account === null) return
    setQuota(null)
    setQuota(await s.guard(subs.quota()))
  }, [account])

  if (!subs.available) return <span className={'text-bodyMedium lines ' + css.muted}>{t('os_not_in_build')}</span>

  const download = <Toggle title={t('os_download')} hint={t('os_download_hint')} on={on} onClick={() => void subs.setOn(!on)} />
  if (account !== null) {
    return (
      <>
        {download}
        <Heading text={t('os_account')} />
        <Info label={t('user')} value={account} />
        <Info label={t('os_today')} value={quota !== null ? t('os_left', quota.remaining, quota.allowed) : '…'} />
        <Pill text={t('os_sign_out')} onClick={() => scope.launch(async () => subs.signOut())} className={css.padTop8} selected />
      </>
    )
  }
  return <SignedOut download={download} />
}

/** The signed-out view of the OpenSubtitles settings: the fields, and the phone card (a QR code) when there is a phone server. */
function SignedOut(p: { download: JSX.Element }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const subs = c.onlineSubs
  const [user, setUser] = useState('')
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const signIn = (u: string, pw: string) => {
    if (busy) return
    // OpenSubtitles signs apps in by username only; an email address is refused as a wrong password.
    if (u.indexOf('@') >= 0) {
      setStatus(t('os_no_email'))
      return
    }
    setBusy(true)
    setStatus(t('logging_in'))
    scope.launch(async () => {
      const r = await subs.signIn(u, pw)
      setStatus(r === SignIn.OK ? null : r === SignIn.WRONG ? t('os_wrong') : t('os_failed'))
      setBusy(false)
    })
  }
  // The phone answers outside a render: it goes to the sign-in of the latest one.
  const latestSignIn = useLatest(signIn)
  const address = useSetupServer(
    () =>
      new SubtitlesForm((u, pw) => {
        setUser(u)
        setPass(pw)
        latestSignIn.current(u, pw)
      }),
  )
  return (
    <>
      {p.download}
      <Heading text={t('os_account')} />
      <span className={'text-bodyMedium lines ' + css.muted}>{t('os_account_hint')}</span>
      {!subs.downloadsLeft() ? <span className={'text-bodyMedium ' + css.accentSoft}>{t('os_none_left_until', clock(new Date(subs.noneLeftUntil)))}</span> : null}
      <div className={css.signIn}>
        <div className={css.signInForm}>
          <Field value={user} onChange={setUser} hint={t('os_username')} />
          <Field value={pass} onChange={setPass} hint={t('password')} type="Password" last secret />
          <Pill text={busy ? t('busy') : t('os_sign_in')} onClick={() => signIn(user, pass)} selected primary />
          {status !== null ? <span className={'text-titleMedium ' + css.accentSoft}>{status}</span> : null}
        </div>
        {address !== null ? (
          // undefined: the TV is still starting its server; the room is kept so nothing jumps when it comes.
          <div className={css.phoneCard} style={address === undefined ? { visibility: 'hidden' } : undefined}>
            {address !== undefined ? <QrCode text={address} size={150} padding={10} corner={12} contentDescription={t('qr_to', address)} /> : null}
            <span className={'text-bodyMedium lines ' + css.small}>{t('os_scan')}</span>
          </div>
        ) : null}
      </div>
    </>
  )
}
