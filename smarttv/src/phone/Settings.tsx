import { useState, type ReactNode } from 'react'
import { BuildConfig } from '../BuildConfig'
import type { ContentPrefs } from '../core/Taxonomy'
import { SignIn, type Quota } from '../data/OnlineSubtitles'
import { SyncRunning } from '../data/Sync'
import { useFlow, useLaunched, useScope } from '../kit/hooks'
import { hm } from '../player/TimelineClock'
import { useContainer } from '../ui/Components'
import { moment } from '../ui/dates'
import { stateText } from '../ui/household/useDevices'
import { Avatar } from '../ui/Profiles'
import { languageTitle, t, Texts } from '../ui/Texts'
import { APP_LANGUAGES, appLanguage, hostOf, SECTIONS, useLibraryLine, useSubscriptionLine } from '../ui/useSettings'
import { CountryChoices, LanguageChoices } from './Choices'
import { DevicesPart } from './Devices'
import { useNav, type SettingsSubject } from './nav'
import { Icon, PageBar, Scroller, Sheet, SheetLine } from './parts'
import { Confirm } from './Profiles'
import { Row, Section } from './rows'
import { StatsPart } from './Stats'
import css from './Settings.module.css'

/** What a page can ask "Sure?" about. */
type Ask = { title: string; text?: string; yes: string; run: () => Promise<void> }

/**
 * Settings, the phone's way: the TV's subjects as a calm list, each a page of its own. They have what the TV's
 * have, minus what makes no sense on a phone (remote, previews, picture, TV updates, the phone sign-in QR).
 */
export function SettingsPage(): JSX.Element {
  const c = useContainer()
  const nav = useNav()
  const me = useFlow(c.profiles.active)
  const content = useFlow(c.prefs.content)
  const source = useFlow(c.prefs.source)
  const shared = useFlow(c.household.state)
  const now: { readonly [id in SettingsSubject]?: string | null } = {
    CONTENT: content.languages.map(languageTitle).join(', '),
    SUBSCRIPTION: hostOf(source.host),
    DEVICES: stateText(shared, moment),
    APP: BuildConfig.VERSION_NAME,
  }
  return (
    <Scroller>
      <PageBar title={t('settings')} />
      <Section title="">
        <Row
          label={me?.name ?? ''}
          hint={t('switch_profile')}
          lead={me ? <Avatar avatar={me.avatar} color={me.color} size={18} name={me.name} /> : undefined}
          chevron
          onTap={() => nav.open({ kind: 'profiles' })}
        />
      </Section>
      <Section title="">
        {SECTIONS.filter((s) => s.id !== 'DEVICES' || c.household.available).map((s) => (
          <Row
            key={s.id}
            icon={<Icon sym={s.icon} size={20} filled />}
            label={t(s.title)}
            hint={now[s.id] ?? undefined}
            chevron
            onTap={() => nav.open({ kind: 'settings', part: s.id })}
          />
        ))}
      </Section>
    </Scroller>
  )
}

const TITLES = { SUBTITLES: 'os_account', LANGUAGE: 'app_language' } as const

/** A subject of the settings on a page of its own. */
export function SettingsPart(p: { part: SettingsSubject }): JSX.Element {
  const { part } = p
  const title = part === 'SUBTITLES' || part === 'LANGUAGE' ? TITLES[part] : SECTIONS.find((s) => s.id === part)!.title
  return (
    <Scroller>
      <PageBar title={t(title)} />
      {part === 'CONTENT' ? <ContentPart /> : null}
      {part === 'PLAYBACK' ? <PlaybackPart /> : null}
      {part === 'STATS' ? <StatsPart /> : null}
      {part === 'SUBSCRIPTION' ? <SubscriptionPart /> : null}
      {part === 'DEVICES' ? <DevicesPart /> : null}
      {part === 'APP' ? <AppPart /> : null}
      {part === 'SUBTITLES' ? <SubtitlesAccount /> : null}
      {part === 'LANGUAGE' ? <LanguagePart /> : null}
    </Scroller>
  )
}

function ContentPart(): JSX.Element {
  const c = useContainer()
  const nav = useNav()
  const scope = useScope()
  const content = useFlow(c.prefs.content)
  const languageCounts = useFlow(c.prefs.languageCounts)
  const countryCounts = useFlow(c.prefs.countryCounts)
  const hideScores = useFlow(c.prefs.hideScores)
  const save = (next: ContentPrefs) =>
    scope.launch(async () => {
      await c.prefs.saveContent(next)
      c.contentChanged()
    })
  return (
    <>
      <Titled title={t('languages_title')} hint={t('languages_hint')}>
        <LanguageChoices content={content} counts={languageCounts} onChange={save} />
      </Titled>
      <Titled title={t('countries_title')} hint={t('countries_hint')}>
        <CountryChoices content={content} counts={countryCounts} onChange={save} />
      </Titled>
      <Section title="">
        <Row icon={<Icon sym="Trophy" size={20} filled />} label={t('clubs')} chevron onTap={() => nav.open({ kind: 'clubs' })} />
        <Row label={t('scores_hide')} hint={t('scores_hide_hint')} on={hideScores} onTap={() => scope.launch(async () => c.prefs.setHideScores(!hideScores))} />
      </Section>
    </>
  )
}

/** A list of the viewer's own, with what it is for above it. */
function Titled(p: { title: string; hint: string; children: ReactNode }): JSX.Element {
  return (
    <section className={css.section}>
      <h2 className={css.listTitle}>{p.title}</h2>
      <p className={css.listHint}>{p.hint}</p>
      {p.children}
    </section>
  )
}

function PlaybackPart(): JSX.Element {
  const c = useContainer()
  const nav = useNav()
  const scope = useScope()
  const sleepCheck = useFlow(c.prefs.sleepCheck)
  const subs = c.onlineSubs
  const on = useFlow(subs.on)
  const account = useFlow(subs.account)
  return (
    <>
      <Section title={t('watching')}>
        <Row label={t('still_watching_setting')} hint={t('still_watching_hint')} on={sleepCheck} onTap={() => scope.launch(async () => c.prefs.setSleepCheck(!sleepCheck))} />
      </Section>
      <Section title={t('os_section')}>
        {subs.available ? (
          <>
            <Row label={t('os_download')} hint={t('os_download_hint')} on={on} onTap={() => void subs.setOn(!on)} />
            <Row label={t('os_account')} hint={account ?? t('os_account_short')} chevron onTap={() => nav.open({ kind: 'settings', part: 'SUBTITLES' })} />
          </>
        ) : (
          <p className={css.hint}>{t('os_not_in_build')}</p>
        )}
      </Section>
    </>
  )
}

function SubscriptionPart(): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const source = useFlow(c.prefs.source)
  const account = useFlow(c.prefs.account)
  const subs = useFlow(c.prefs.subscriptions)
  const report = useFlow(c.prefs.syncReport)
  const sync = useFlow(c.sync.state)
  const line = useSubscriptionLine()
  const library = useLibraryLine()
  const [other, setOther] = useState<number | null>(null)
  const [found, setFound] = useState(false)
  const [ask, setAsk] = useState<Ask | null>(null)
  const running = sync instanceof SyncRunning
  const picked = subs.find((it) => it.id === other)
  return (
    <>
      <Section title={t('your_subscriptions')}>
        <Row label={hostOf(source.host)} hint={line} ticked />
        {account.problem !== null ? <p className={css.note}>{account.problem}</p> : null}
        {subs
          .filter((sub) => sub.id !== c.subscription)
          .map((sub) => (
            <Row key={sub.id} label={hostOf(sub.source.host)} hint={t('sub_user', sub.source.username)} chevron onTap={() => setOther(sub.id)} />
          ))}
        <Row icon={<Icon sym="Add" size={20} filled />} label={t('add_subscription')} chevron onTap={() => (c.adding.value = true)} />
      </Section>

      <Section title={t('library')}>
        <Row icon={<Icon sym="Replay" size={20} filled />} label={t('update_catalog')} hint={library.value} onTap={running ? undefined : () => c.refreshIfStale(true)} />
        {running ? (
          <div className={css.progress}>
            <div className={css.progressDone} style={{ width: Math.max(0, Math.min(1, sync.progress)) * 100 + '%' }} />
          </div>
        ) : null}
        <p className={css.hint}>{library.detail}</p>
        {report !== null ? <Row label={t('what_found')} hint={t('what_found_hint')} chevron onTap={() => setFound(true)} /> : null}
      </Section>

      <Section title={t('devices_this')}>
        <Row
          icon={<Icon sym="Close" size={20} filled />}
          danger
          label={t('log_out')}
          hint={t('asks_first')}
          onTap={() => setAsk({ title: t('log_out_sure'), text: t('log_out_keeps'), yes: t('log_out'), run: async () => c.logout() })}
        />
      </Section>

      {picked !== undefined ? (
        <Sheet title={hostOf(picked.source.host)} subtitle={t('sub_user', picked.source.username)} onClose={() => setOther(null)}>
          <SheetLine icon="SwapHoriz" label={t('sub_switch')} detail={t('sub_switch_hint')} on={false} onTap={() => scope.launch(async () => c.switchTo(picked.id))} />
          <SheetLine
            icon="Delete"
            label={t('sub_forget')}
            detail={t('sub_forget_hint')}
            on={false}
            onTap={() => {
              setOther(null)
              setAsk({ title: t('sub_forget'), text: t('sub_forget_hint'), yes: t('forget'), run: async () => c.forget(picked.id) })
            }}
          />
        </Sheet>
      ) : null}
      {found && report !== null ? (
        <Sheet title={t('what_found')} onClose={() => setFound(false)}>
          <p className={css.report}>{report}</p>
        </Sheet>
      ) : null}
      <Sure ask={ask} onClose={() => setAsk(null)} />
    </>
  )
}

function AppPart(): JSX.Element {
  const c = useContainer()
  const nav = useNav()
  const me = useFlow(c.profiles.active)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [note, setNote] = useState<string | null>(null)
  return (
    <>
      <Section title={t('this_app')}>
        <Row label={t('app_language')} hint={appLanguage(Texts.chosen)} chevron onTap={() => nav.open({ kind: 'settings', part: 'LANGUAGE' })} />
        <Row label={t('version')} value={BuildConfig.VERSION_NAME} />
      </Section>
      <Section title={t('history')}>
        <Row
          icon={<Icon sym="History" size={20} filled />}
          danger
          label={t('clear_history')}
          hint={t('asks_first')}
          onTap={() =>
            setAsk({
              title: t('clear_sure', me?.name ?? ''),
              text: t('clear_what'),
              yes: t('clear_history'),
              run: async () => {
                await c.library.clearHistory()
                setNote(t('history_cleared'))
              },
            })
          }
        />
        {note !== null ? <p className={css.note}>{note}</p> : null}
      </Section>
      <Section title={t('credits')}>
        {/* The second is required by TMDB's API terms. */}
        <p className={css.hint}>{t('open_source')}</p>
        <p className={css.hint}>{t('tmdb_credit')}</p>
        <p className={css.hint}>{t('avatar_credit')}</p>
      </Section>
      <Sure ask={ask} onClose={() => setAsk(null)} />
    </>
  )
}

/** What cannot be undone asks first. */
function Sure(p: { ask: Ask | null; onClose: () => void }): JSX.Element | null {
  const scope = useScope()
  const { ask } = p
  if (ask === null) return null
  return (
    <Confirm
      title={ask.title}
      text={ask.text}
      yes={ask.yes}
      onNo={p.onClose}
      onYes={() => {
        p.onClose()
        scope.launch(ask.run)
      }}
    />
  )
}

/** The app's own texts; what is watched has its own languages (ContentPart). */
function LanguagePart(): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  return (
    <Section title="">
      {APP_LANGUAGES.map((it) => (
        <Row key={it ?? ''} label={appLanguage(it)} ticked={it === Texts.chosen} onTap={() => scope.launch(async () => c.setLanguage(it))} />
      ))}
      <p className={css.hint}>{t('app_language_hint')}</p>
    </Section>
  )
}

/**
 * The viewer's own OpenSubtitles account. Without one, downloads count against the household's daily share; with an
 * account, against its own. Typed in here, no QR code.
 */
function SubtitlesAccount(): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const subs = c.onlineSubs
  const account = useFlow(subs.account)
  const [quota, setQuota] = useState<Quota | null>(null)
  useLaunched(async (s) => {
    if (account === null) return
    setQuota(null)
    setQuota(await s.guard(subs.quota()))
  }, [account])

  return (
    <Section title={t('os_account')}>
      {account !== null ? (
        <>
          <Row label={t('user')} value={account} />
          <Row label={t('os_today')} value={quota !== null ? t('os_left', quota.remaining, quota.allowed) : '…'} />
          <Row label={t('os_sign_out')} onTap={() => scope.launch(async () => subs.signOut())} />
        </>
      ) : (
        <SignedOut />
      )}
    </Section>
  )
}

/** The signed-out part: account hint, the two fields and the sign-in button. */
function SignedOut(): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const subs = c.onlineSubs
  const [user, setUser] = useState('')
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const signIn = () => {
    if (busy) return
    // OpenSubtitles signs apps in by username only; an email address is refused as a wrong password.
    if (user.indexOf('@') >= 0) {
      setStatus(t('os_no_email'))
      return
    }
    setBusy(true)
    setStatus(t('logging_in'))
    scope.launch(async () => {
      const r = await subs.signIn(user, pass)
      setStatus(r === SignIn.OK ? null : r === SignIn.WRONG ? t('os_wrong') : t('os_failed'))
      setBusy(false)
    })
  }
  return (
    <>
      <p className={css.hint}>{t('os_account_hint')}</p>
      {!subs.downloadsLeft() ? <p className={css.note}>{t('os_none_left_until', hm(subs.noneLeftUntil))}</p> : null}
      <form
        className={css.form}
        onSubmit={(e) => {
          e.preventDefault()
          signIn()
        }}
      >
        <input
          className={css.input}
          type="text"
          value={user}
          onChange={(e) => setUser(e.target.value)}
          placeholder={t('os_username')}
          aria-label={t('os_username')}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="username"
          spellCheck={false}
        />
        <input
          className={css.input}
          type="password"
          value={pass}
          onChange={(e) => setPass(e.target.value)}
          placeholder={t('password')}
          aria-label={t('password')}
          autoComplete="current-password"
        />
        {status !== null ? <p className={css.formNote}>{status}</p> : null}
      </form>
      <Row label={busy ? t('busy') : t('os_sign_in')} onTap={busy ? undefined : signIn} />
    </>
  )
}
