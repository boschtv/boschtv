import { useState, type ReactNode } from 'react'
import { BuildConfig } from '../BuildConfig'
import type { ContentPrefs } from '../core/Taxonomy'
import { SignIn, type Quota } from '../data/OnlineSubtitles'
import { SyncFailed, SyncRunning } from '../data/Sync'
import { useFlow, useLaunched, useScope } from '../kit/hooks'
import { useContainer } from '../ui/Components'
import { Avatar } from '../ui/Profiles'
import { LANGS } from '../gen/strings'
import { countryTitle, LANGUAGE_NAMES, languageTitle, plural, t, Texts } from '../ui/Texts'
import { CountryChoices, LanguageChoices } from './Choices'
import { useNav } from './nav'
import { Icon, PageBar, PhoneIcon, Scroller } from './parts'
import { Confirm } from './Profiles'
import css from './Settings.module.css'

/** "d MMM HH:mm", as the TV's catalog line. */
function timeText(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => (n < 10 ? '0' : '') + n
  const month = d.toLocaleDateString(Texts.language, { month: 'short' })
  return d.getDate() + ' ' + month + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

const pad2 = (n: number) => (n < 10 ? '0' : '') + n
/** "d MMMM yyyy" */
function dateText(ms: number): string {
  const d = new Date(ms)
  return d.getDate() + ' ' + d.toLocaleDateString(Texts.language, { month: 'long' }) + ' ' + d.getFullYear()
}
/** "HH:mm" */
const clock = (d: Date) => pad2(d.getHours()) + ':' + pad2(d.getMinutes())

/** What the page can ask "Sure?" about. */
type Ask = { title: string; text?: string; yes: string; run: () => Promise<void> }

/**
 * Settings, the phone's way: calm lists of rows. It has what the TV's settings have, minus what makes no
 * sense on a phone (remote, picture size, TV updates, the phone sign-in QR). Anything that cannot be undone
 * (log out, forget a subscription) asks first in a small sheet.
 */
export function SettingsPage(): JSX.Element {
  const c = useContainer()
  const nav = useNav()
  const scope = useScope()
  const me = useFlow(c.profiles.active)
  const content = useFlow(c.prefs.content)
  const subs = useFlow(c.prefs.subscriptions)
  const lastSync = useFlow(c.prefs.lastSync)
  const source = useFlow(c.prefs.source)
  const account = useFlow(c.prefs.account)
  const sleepCheck = useFlow(c.prefs.sleepCheck)
  const hideScores = useFlow(c.prefs.hideScores)
  const [historyNote, setHistoryNote] = useState<string | null>(null)
  const sync = useFlow(c.sync.state)
  const [ask, setAsk] = useState<Ask | null>(null)

  const validUntil =
    account.expiresAt !== null ? (account.trial ? t('trial_suffix', dateText(account.expiresAt)) : dateText(account.expiresAt)) : t('unknown')

  const running = sync instanceof SyncRunning
  const status = running
    ? sync.message + ' ' + Math.trunc(sync.progress * 100) + '%'
    : sync instanceof SyncFailed
      ? t('failed_msg', sync.message)
      : lastSync > 0
        ? t('last_updated', timeText(lastSync))
        : t('not_updated')

  return (
    <Scroller>
      <PageBar title={t('settings')} />

      <Section title={t('switch_profile')}>
        <Row
          label={me?.name ?? ''}
          lead={me ? <Avatar avatar={me.avatar} color={me.color} size={16} name={me.name} /> : undefined}
          chevron
          onTap={() => nav.open({ kind: 'profiles' })}
        />
        <Row
          icon={<PhoneIcon name="globe" size={20} />}
          label={t('app_language')}
          hint={Texts.chosen === null ? t('app_language_device') : LANGUAGE_NAMES[Texts.chosen]}
          chevron
          onTap={() => nav.open({ kind: 'settings', part: 'app-language' })}
        />
      </Section>

      <Section title={t('what_to_see')}>
        <Row icon={<PhoneIcon name="globe" size={20} />} label={t('languages_title')} hint={content.languages.map(languageTitle).join(', ')} chevron onTap={() => nav.open({ kind: 'settings', part: 'languages' })} />
        <Row icon={<Icon sym="LiveTv" size={20} filled />} label={t('countries_title')} hint={content.tv.map((it) => countryTitle(it.country)).join(', ')} chevron onTap={() => nav.open({ kind: 'settings', part: 'countries' })} />
        <Row icon={<Icon sym="Trophy" size={20} filled />} label={t('clubs')} chevron onTap={() => nav.open({ kind: 'clubs' })} />
        <Row icon={<Icon sym="Subtitles" size={20} filled />} label={t('os_section')} chevron onTap={() => nav.open({ kind: 'settings', part: 'subtitles' })} />
      </Section>

      <Section title={t('subscription')}>
        <Row label={t('server')} value={source.host.replace(/^http:\/\//, '').replace(/^https:\/\//, '')} />
        <Row label={t('user')} value={source.username} />
        <Row label={t('valid_until')} value={validUntil} />
        <Row label={t('screens')} value={plural('n_screens', account.maxConnections)} />
        {account.problem !== null ? <p className={css.note}>{account.problem}</p> : null}
        {subs.map((sub) =>
          sub.id === c.subscription ? (
            <Row key={sub.id} label={sub.label} value={t('active')} />
          ) : (
            <div key={sub.id} className={css.group}>
              <Row icon={<Icon sym="SwapHoriz" size={20} filled />} label={t('switch_to', sub.label)} chevron onTap={() => scope.launch(async () => c.switchTo(sub.id))} />
              <Row
                icon={<Icon sym="Delete" size={20} filled />} danger label={t('forget') + ' ' + sub.label}
                muted
                onTap={() => setAsk({ title: t('forget') + ' ' + sub.label, yes: t('forget'), run: async () => c.forget(sub.id) })}
              />
            </div>
          ),
        )}
        <Row icon={<Icon sym="Add" size={20} filled />} label={t('add_subscription')} chevron onTap={() => (c.adding.value = true)} />
      </Section>

      <Section title={t('playback')}>
        <Row
          icon={<Icon sym="Bedtime" size={20} filled />} label={t('still_watching_setting')}
          hint={t('still_watching_hint')}
          on={sleepCheck}
          onTap={() => scope.launch(async () => c.prefs.setSleepCheck(!sleepCheck))}
        />
        <Row
          icon={<Icon sym="Trophy" size={20} filled />} label={t('scores_hide')}
          hint={t('scores_hide_hint')}
          on={hideScores}
          onTap={() => scope.launch(async () => c.prefs.setHideScores(!hideScores))}
        />
      </Section>

      <Section title={t('catalog')}>
        <Row icon={<Icon sym="Replay" size={20} filled />} label={t('update_catalog')} onTap={running ? undefined : () => c.refreshIfStale(true)} />
        <p className={css.hint}>{status}</p>
        {running ? (
          <div className={css.progress}>
            <div className={css.progressDone} style={{ width: Math.max(0, Math.min(1, sync.progress)) * 100 + '%' }} />
          </div>
        ) : null}
        <p className={css.hint}>{t('auto_updates')}</p>
      </Section>

      <Section title={t('data')}>
        <Row
          icon={<Icon sym="History" size={20} filled />} danger label={t('clear_history')}
          onTap={() =>
            setAsk({
              title: t('clear_history'),
              text: t('sure_again'),
              yes: t('clear_history'),
              run: async () => {
                await c.library.clearHistory()
                setHistoryNote(t('history_cleared'))
              },
            })
          }
        />
        <Row icon={<PhoneIcon name="logout" size={20} />} danger label={t('log_out')} onTap={() => setAsk({ title: t('log_out'), yes: t('log_out'), run: async () => c.logout() })} />
        {historyNote !== null ? <p className={css.note}>{historyNote}</p> : null}
      </Section>

      <Section title={t('app')}>
        <Row icon={<Icon sym="Info" size={20} filled />} label={t('version')} value={BuildConfig.VERSION_NAME} />
        {/* Required by TMDB's API terms. */}
        <p className={css.hint}>{t('open_source')}</p>
        <p className={css.hint}>{t('tmdb_credit')}</p>
        <p className={css.hint}>{t('avatar_credit')}</p>
      </Section>

      {ask !== null ? (
        <Confirm
          title={ask.title}
          text={ask.text}
          yes={ask.yes}
          onNo={() => setAsk(null)}
          onYes={() =>
            scope.launch(async () => {
              setAsk(null)
              await ask.run()
            })
          }
        />
      ) : null}
    </Scroller>
  )
}

/** A subject of the settings on a page of its own. */
export function SettingsPart(p: { part: 'languages' | 'countries' | 'subtitles' | 'app-language' }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const content = useFlow(c.prefs.content)
  const languageCounts = useFlow(c.prefs.languageCounts)
  const countryCounts = useFlow(c.prefs.countryCounts)
  const [note, setNote] = useState<string | null>(null)
  // As the TV: a changed language rebuilds the catalog.
  const setContent = (next: ContentPrefs) =>
    scope.launch(async () => {
      await c.prefs.saveContent(next)
      setNote(t('settings_changed'))
      c.refreshIfStale(true)
    })

  if (p.part === 'app-language')
    return (
      <Scroller>
        <PageBar title={t('app_language')} />
        <Section title="">
          {[null, ...LANGS].map((it) => (
            <Row
              key={it ?? ''}
              label={it === null ? t('app_language_device') : LANGUAGE_NAMES[it]}
              value={it === Texts.chosen ? '✓' : undefined}
              onTap={() => scope.launch(async () => c.setLanguage(it))}
            />
          ))}
          <p className={css.hint}>{t('app_language_hint')}</p>
        </Section>
      </Scroller>
    )
  if (p.part === 'subtitles')
    return (
      <Scroller>
        <PageBar title={t('os_section')} />
        <OnlineSubtitles />
      </Scroller>
    )
  const languages = p.part === 'languages'
  return (
    <Scroller>
      <PageBar title={t(languages ? 'languages_title' : 'countries_title')} />
      <Section title="">
        {languages ? (
          <LanguageChoices content={content} counts={languageCounts} onChange={setContent} />
        ) : (
          <CountryChoices content={content} counts={countryCounts} onChange={setContent} />
        )}
        <p className={css.hint}>{t(languages ? 'languages_hint' : 'countries_hint')}</p>
        {note !== null ? <p className={css.note}>{note}</p> : null}
      </Section>
    </Scroller>
  )
}

/**
 * Subtitles from OpenSubtitles: on or off, and the viewer's own account. Without one, downloads count
 * against the household's daily share; with an account, against its own. Typed in here, no QR code.
 */
function OnlineSubtitles(): JSX.Element {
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

  if (!subs.available)
    return (
      <Section title={t('os_section')}>
        <p className={css.hint}>{t('os_not_in_build')}</p>
      </Section>
    )

  return (
    <Section title={t('os_section')}>
      <Row label={t('os_download')} hint={t('os_download_hint')} on={on} onTap={() => void subs.setOn(!on)} />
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
      {!subs.downloadsLeft() ? <p className={css.note}>{t('os_none_left_until', clock(new Date(subs.noneLeftUntil)))}</p> : null}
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

/** A titled block of rows. */
function Section(p: { title: string; children: ReactNode }): JSX.Element {
  return (
    <section className={css.section}>
      {p.title ? <h2 className={css.sectionTitle}>{p.title}</h2> : null}
      <div className={css.rows}>{p.children}</div>
    </section>
  )
}

/**
 * One 52px row: label on the left; a value, a switch ([on] given) or a chevron on the right. A row without
 * [onTap] is only information.
 */
function Row(p: { icon?: ReactNode; danger?: boolean; label: string; hint?: string; value?: string; lead?: ReactNode; on?: boolean; chevron?: boolean; muted?: boolean; onTap?: () => void }): JSX.Element {
  const inner = (
    <>
      {p.icon ? (
        <span className={css.tile + (p.danger ? ' ' + css.tileDanger : '')}>
          {p.icon}
        </span>
      ) : null}
      {p.lead ? <span className={css.lead}>{p.lead}</span> : null}
      <span className={css.rowText}>
        <span className={css.rowLabel + (p.muted ? ' ' + css.muted : '')}>{p.label}</span>
        {p.hint ? <span className={css.rowHint}>{p.hint}</span> : null}
      </span>
      {p.value !== undefined ? <span className={css.value}>{p.value}</span> : null}
      {p.on !== undefined ? (
        <span className={css.switch + (p.on ? ' ' + css.switchOn : '')} role="switch" aria-checked={p.on}>
          <span className={css.knob} />
        </span>
      ) : null}
      {p.chevron ? <PhoneIcon name="chevron" size={22} style={{ color: 'var(--ink-muted)' }} /> : null}
    </>
  )
  return p.onTap ? (
    <button className={css.row} onClick={p.onTap}>
      {inner}
    </button>
  ) : (
    <div className={css.row}>{inner}</div>
  )
}
