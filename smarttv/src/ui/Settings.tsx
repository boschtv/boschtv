/**
 * ui/Settings.kt: a list of subjects on the left, the chosen one on the right, and a panel for what needs more room.
 *
 * "Check for updates" is there where the TV has a way to take a new version (system/Updater.ts): on LG it
 * installs it, or offers Homebrew Channel when the TV refuses; on Samsung it only says one is out. The phone sign-in for
 * OpenSubtitles (QR code) is there on a TV that can listen for a phone (`platform.phoneSetup`).
 */
import { useEffect, useState, type ReactNode } from 'react'
import { BuildConfig } from '../BuildConfig'
import { ContentPrefs } from '../core/Taxonomy'
import { SignIn, type Quota } from '../data/OnlineSubtitles'
import { Cancel, FocusRequester } from '../kit/focus/engine'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { useConst, useFlow, useLatest, useLaunched, useScope } from '../kit/hooks'
import { VerticalScroll } from '../kit/scroll'
import { hm } from '../player/TimelineClock'
import { QrCode, useSetupServer } from '../setup/PhoneSetupView'
import { SubtitlesForm } from '../setup/SetupServer'
import {
  UpdaterAvailable,
  UpdaterChecking,
  UpdaterDownloading,
  UpdaterFailed,
  UpdaterFetching,
  UpdaterInstalling,
  UpdaterReady,
  UpdaterRefused,
  UpdaterUpToDate,
  UpdaterWentBack,
} from '../system/Updater'
import { Aside, CountryChoices, LanguageChoices, useMoving, usePanels, type Moving, type Panels } from './Choices'
import { ChoiceRow, Pill, Tile, useContainer } from './Components'
import { DevicesSection } from './household/DevicesSection'
import { Field } from './Login'
import type { Nav } from './Home'
import { SidePanel, panelNote } from './Notifications'
import { WindowIcon } from './Popup'
import { Avatar } from './Profiles'
import { Asks, Group, Opens, TextPanel } from './SettingsParts'
import { StatsSection } from './StatsPage'
import { Sym, SymIcon } from './Sym'
import { Texts, t } from './Texts'
import { Ink } from './Theme'
import { APP_LANGUAGES, SECTIONS, appLanguage, hostOf, useLibraryLine, useSubscriptionLine, type Section } from './useSettings'
import css from './Settings.module.css'

export function SettingsScreen(p: { nav: Nav; focus: FocusRequester; onDeep: (deep: boolean) => void }): JSX.Element {
  const c = useContainer()
  const panels = usePanels()
  const moving = useMoving()
  const open = panels.open !== null
  const { onDeep } = p
  useEffect(() => onDeep(open), [open, onDeep])
  const [section, setSection] = useState<Section>('CONTENT')
  const items = useConst(() => {
    const m: { [id: string]: FocusRequester } = {}
    for (const s of SECTIONS) m[s.id] = new FocusRequester()
    return m
  })
  // To the right is the first line of the subject, whatever stands beside the remote; only a closing panel goes back to its own.
  const first = useFocusRequester()
  const own = section === 'DEVICES'

  return (
    <>
      <div className={css.screen}>
        <FocusGroup
          className={css.subjects}
          // Coming back from the right (or down from the menu bar) lands on the subject that is open.
          focus={{ requester: p.focus, enter: () => (moving.block !== null ? Cancel : items[section]) }}
        >
          <span className={'text-headlineLarge ' + css.heading}>{t('settings')}</span>
          {SECTIONS.filter((s) => s.id !== 'DEVICES' || c.household.available).map((s) => (
            <Tile
              key={s.id}
              onClick={() => setSection(s.id)}
              onFocus={() => setSection(s.id)}
              className={css.subject}
              focus={{ requester: items[s.id] }}
              scale={1.02}
              color={s.id === section ? Ink.SurfaceHi : 'transparent'}
              focusedColor={Ink.Text}
              ring={false}
              focusedContent={Ink.Bg}
            >
              <div className={css.subjectBox}>
                <SymIcon sym={s.icon} size={18} />
                <span className={'text-titleMedium ' + css.subjectText}>{t(s.title)}</span>
              </div>
            </Tile>
          ))}
        </FocusGroup>
        <VerticalScroll key={section} className={css.content} pivot focus={{ enter: () => (own || panels.going ? undefined : first) }}>
          <div className={css.stack}>
            {section === 'CONTENT' ? <ContentSection panels={panels} moving={moving} first={first} /> : null}
            {section === 'PLAYBACK' ? <PlaybackSection panels={panels} first={first} /> : null}
            {section === 'STATS' ? <StatsSection nav={p.nav} first={first} /> : null}
            {section === 'SUBSCRIPTION' ? <SubscriptionSection panels={panels} first={first} /> : null}
            {section === 'DEVICES' ? <DevicesSection panels={panels} /> : null}
            {section === 'APP' ? <AppSection panels={panels} first={first} /> : null}
          </div>
        </VerticalScroll>
      </div>
      {panels.open}
    </>
  )
}

interface SectionProps {
  panels: Panels
  first: FocusRequester
}

function ContentSection(p: SectionProps & { moving: Moving }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const content = useFlow(c.prefs.content)
  const counts = useFlow(c.prefs.countryCounts)
  const languageCounts = useFlow(c.prefs.languageCounts)
  const hideScores = useFlow(c.prefs.hideScores)
  const save = (next: ContentPrefs): void => {
    scope.launch(async () => {
      await c.prefs.saveContent(next)
      c.contentChanged()
    })
  }
  return (
    <>
      <div className={css.sides}>
        <LanguageChoices content={content} counts={languageCounts} panels={p.panels} moving={p.moving} first={p.first} onChange={save} />
        <div className={css.rule} />
        <CountryChoices content={content} counts={counts} panels={p.panels} moving={p.moving} onChange={save} />
        <div className={css.rule + ' ' + css.lastRule} />
      </div>
      <Aside moving={p.moving} className={css.full}>
        <ChoiceRow text={t('scores_hide')} selected={false} onClick={() => scope.launch(async () => c.prefs.setHideScores(!hideScores))} detail={t('scores_hide_hint')} toggle={hideScores} />
      </Aside>
    </>
  )
}

function PlaybackSection(p: SectionProps): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const { panels } = p
  const sleepCheck = useFlow(c.prefs.sleepCheck)
  const previews = useFlow(c.prefs.previews)
  return (
    <>
      <Group text={t('watching')} first />
      <ChoiceRow
        text={t('still_watching_setting')}
        selected={false}
        onClick={() => scope.launch(async () => c.prefs.setSleepCheck(!sleepCheck))}
        focus={{ requester: p.first }}
        detail={t('still_watching_hint')}
        toggle={sleepCheck}
      />
      <Opens
        panels={panels}
        text={t('frame_rate')}
        detail={t('frame_rate_hint')}
        panel={() => <TextPanel title={t('frame_rate')} onDone={() => panels.close()} text={[t('frame_rate_note')]} />}
      />

      <Group text={t('previews')} />
      <ChoiceRow text={t('previews_on')} selected={false} onClick={() => scope.launch(async () => c.prefs.setPreviews(!previews[0], previews[1]))} toggle={previews[0]} />
      {previews[0] ? (
        <ChoiceRow text={t('previews_sound')} selected={false} onClick={() => scope.launch(async () => c.prefs.setPreviews(true, !previews[1]))} toggle={previews[1]} />
      ) : null}

      <Group text={t('os_section')} />
      <SubtitleLines panels={panels} />
    </>
  )
}

function SubtitleLines(p: { panels: Panels }): JSX.Element {
  const subs = useContainer().onlineSubs
  const on = useFlow(subs.on)
  const account = useFlow(subs.account)
  if (!subs.available) return <span className={'text-bodyMedium lines ' + css.muted + ' ' + css.side}>{t('os_not_in_build')}</span>
  return (
    <>
      <ChoiceRow text={t('os_download')} selected={false} onClick={() => void subs.setOn(!on)} detail={t('os_download_hint')} toggle={on} />
      <Opens
        panels={p.panels}
        text={t('os_account')}
        detail={t('os_account_short')}
        value={account ?? t('not_signed_in')}
        panel={() => <SubtitlesAccount onDone={() => p.panels.close()} />}
      />
    </>
  )
}

/**
 * The viewer's own OpenSubtitles account. Without one, downloads count against the household's 5 a day; with a free
 * account, against its 20. Signing in works on the phone (scan the code) or with the remote.
 */
function SubtitlesAccount(p: { onDone: () => void }): JSX.Element {
  const account = useFlow(useContainer().onlineSubs.account)
  return account !== null ? <SignedIn account={account} onDone={p.onDone} /> : <SignedOut onDone={p.onDone} />
}

function SignedIn(p: { account: string; onDone: () => void }): JSX.Element {
  const scope = useContainer().scope
  const subs = useContainer().onlineSubs
  const first = useFocusRequester()
  const [quota, setQuota] = useState<Quota | null>(null)
  useLaunched(async (s) => setQuota(await s.guard(subs.quota())), [p.account])
  return (
    <SidePanel title={t('os_account')} onDone={p.onDone} subtitle={p.account} first={first}>
      {[
        <div key="today">{panelNote(t('os_today') + ': ' + (quota !== null ? t('os_left', quota.remaining, quota.allowed) : '\u2026'))}</div>,
        <ChoiceRow
          key="out"
          text={t('os_sign_out')}
          selected={false}
          onClick={() => {
            p.onDone()
            scope.launch(async () => subs.signOut())
          }}
          focus={{ requester: first }}
        />,
      ]}
    </SidePanel>
  )
}

function SignedOut(p: { onDone: () => void }): JSX.Element {
  const scope = useScope()
  const subs = useContainer().onlineSubs
  const first = useFocusRequester()
  const [user, setUser] = useState('')
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const signIn = (u: string, pw: string): void => {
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
  const lines: ReactNode[] = [panelNote(t('os_account_hint'))]
  if (!subs.downloadsLeft()) lines.push(panelNote(t('os_none_left_until', hm(subs.noneLeftUntil))))
  lines.push(
    <div key="user" className={css.pad6}>
      <Field value={user} onChange={setUser} hint={t('os_username')} focus={{ requester: first }} />
    </div>,
    <div key="pass" className={css.pad4}>
      <Field value={pass} onChange={setPass} hint={t('password')} type="Password" last secret />
    </div>,
    <div key="go" className={css.pad6}>
      <Pill text={busy ? t('busy') : t('os_sign_in')} onClick={() => signIn(user, pass)} selected primary />
    </div>,
  )
  if (status !== null)
    lines.push(
      <span key="status" className={'text-bodyMedium lines ' + css.accentSoft + ' ' + css.status}>
        {status}
      </span>,
    )
  if (address !== null)
    lines.push(
      // undefined: the TV is still starting its server; the room is kept so nothing jumps when it comes.
      <div key="phone" className={css.phoneCard} style={address === undefined ? { visibility: 'hidden' } : undefined}>
        {address !== undefined ? <QrCode text={address} size={110} padding={8} corner={12} contentDescription={t('qr_to', address)} /> : null}
        <span className={'text-bodyMedium lines ' + css.phoneText}>{t('os_scan')}</span>
      </div>,
    )
  return (
    <SidePanel title={t('os_account')} onDone={p.onDone} first={first}>
      {lines}
    </SidePanel>
  )
}

function SubscriptionSection(p: SectionProps): JSX.Element {
  const c = useContainer()
  const { panels } = p
  const source = useFlow(c.prefs.source)
  const account = useFlow(c.prefs.account)
  const subs = useFlow(c.prefs.subscriptions)
  const report = useFlow(c.prefs.syncReport)
  const line = useSubscriptionLine()
  const library = useLibraryLine()
  return (
    <>
      <Group text={t('your_subscriptions')} first />
      <ChoiceRow text={hostOf(source.host)} selected onClick={() => {}} focus={{ requester: p.first }} detail={line} />
      {account.problem !== null ? <span className={'text-bodyMedium lines ' + css.accentSoft + ' ' + css.side + ' ' + css.problem}>{account.problem}</span> : null}
      {/* More than one subscription (a second line, a backup): switch here. History and My List go along. */}
      {subs
        .filter((sub) => sub.id !== c.subscription)
        .map((sub) => (
          <Opens
            key={sub.id}
            panels={panels}
            text={hostOf(sub.source.host)}
            detail={t('sub_user', sub.source.username) + ' \u00b7 ' + t('sub_other')}
            panel={() => (
              <OtherSubscription
                host={hostOf(sub.source.host)}
                user={sub.source.username}
                onDone={() => panels.close()}
                onSwitch={() => c.scope.launch(async () => c.switchTo(sub.id))}
                onForget={() => {
                  panels.close(p.first)
                  c.scope.launch(async () => c.forget(sub.id))
                }}
              />
            )}
          />
        ))}
      <ChoiceRow text={t('add_subscription')} selected={false} onClick={() => (c.adding.value = true)} icon={Sym.Add} />

      <Group text={t('library')} />
      <ChoiceRow text={t('update_catalog')} selected={false} onClick={() => c.refreshIfStale(true)} value={library.value} valueMax={220} detail={library.detail} />
      {report !== null ? (
        <Opens
          panels={panels}
          text={t('what_found')}
          detail={t('what_found_hint')}
          panel={() => <TextPanel title={t('what_found')} onDone={() => panels.close()} text={[report]} />}
        />
      ) : null}

      <Group text={t('devices_this')} />
      <Asks
        panels={panels}
        text={t('log_out')}
        detail={t('asks_first')}
        question={{
          title: t('log_out_sure'),
          about: t('log_out_keeps'),
          picture: <WindowIcon icon="Devices" />,
          answers: [{ label: t('log_out'), onYes: () => void c.scope.launch(async () => c.logout()) }],
        }}
      />
    </>
  )
}

/** A subscription that is not the one in use: go over to it, or take it off this device. */
function OtherSubscription(p: { host: string; user: string; onDone: () => void; onSwitch: () => void; onForget: () => void }): JSX.Element {
  const first = useFocusRequester()
  return (
    <SidePanel title={p.host} onDone={p.onDone} subtitle={t('sub_user', p.user)} first={first}>
      {[
        <ChoiceRow key="switch" text={t('sub_switch')} selected={false} onClick={p.onSwitch} focus={{ requester: first }} icon={Sym.SwapHoriz} detail={t('sub_switch_hint')} />,
        <ChoiceRow key="forget" text={t('sub_forget')} selected={false} onClick={p.onForget} icon={Sym.Close} detail={t('sub_forget_hint')} />,
      ]}
    </SidePanel>
  )
}

function AppSection(p: SectionProps): JSX.Element {
  const c = useContainer()
  const { panels } = p
  const profile = useFlow(c.profiles.active)
  return (
    <>
      <Group text={t('this_app')} first />
      {/* The app's own texts; what is watched has its own languages (ContentSection). */}
      <Opens
        panels={panels}
        text={t('app_language')}
        detail={t('app_language_hint')}
        value={appLanguage(Texts.chosen)}
        first={p.first}
        panel={() => <LanguagePanel onDone={() => panels.close()} />}
      />
      {c.updater.enabled ? <AppUpdate /> : <ChoiceRow text={t('version')} selected={false} onClick={() => {}} value={BuildConfig.VERSION_NAME} />}

      <Group text={t('history')} />
      <Asks
        panels={panels}
        text={t('clear_history')}
        detail={t('asks_first')}
        question={{
          title: t('clear_sure', profile ? profile.name : ''),
          about: t('clear_about'),
          goes: [t('continue_watching'), t('clear_seen'), t('clear_stats')],
          stays: [t('tab_my_list')],
          picture: profile !== null ? <Avatar avatar={profile.avatar} color={profile.color} size={42} name={profile.name} /> : <WindowIcon icon="History" />,
          answers: [
            {
              label: t('clear_history'),
              onYes: () => void c.scope.launch(async () => c.library.clearHistory()),
            },
          ],
        }}
      />

      <Group text={t('about')} />
      <Opens
        panels={panels}
        text={t('credits')}
        // The second is required by TMDB's API terms.
        panel={() => <TextPanel title={t('credits')} onDone={() => panels.close()} text={[t('open_source'), t('tmdb_credit'), t('avatar_credit')]} />}
      />
    </>
  )
}

function LanguagePanel(p: { onDone: () => void }): JSX.Element {
  const c = useContainer()
  const now = useFocusRequester()
  return (
    <SidePanel title={t('app_language')} onDone={p.onDone} first={now}>
      {APP_LANGUAGES.map((code) => {
        const on = code === Texts.chosen
        return (
          <ChoiceRow
            key={code ?? 'device'}
            text={appLanguage(code)}
            selected={on}
            onClick={() => {
              p.onDone()
              if (!on) c.scope.launch(async () => c.setLanguage(code))
            }}
            focus={on ? { requester: now } : undefined}
          />
        )
      })}
    </SidePanel>
  )
}

/** "Check for updates", or "Update to 2.34.0", with what the updater is doing underneath. */
function AppUpdate(): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const up = useFlow(c.updater.state)
  const [storeFailed, setStoreFailed] = useState(false)
  // Samsung with an older package: the new version is only named; it is installed the way the first one was.
  const offer = up instanceof UpdaterAvailable && c.updater.installs ? up : null
  const named = up instanceof UpdaterAvailable && !c.updater.installs ? up : null
  const refused = up instanceof UpdaterRefused
  const ready = up instanceof UpdaterReady
  const status =
    up instanceof UpdaterChecking
      ? t('checking')
      : up instanceof UpdaterUpToDate
        ? t('up_to_date')
        : up instanceof UpdaterDownloading || up instanceof UpdaterFetching
          ? t('downloading_pct', Math.trunc(up.progress * 100))
          : up instanceof UpdaterInstalling
            ? t('update_installing', up.versionName)
            : up instanceof UpdaterFailed
              ? up.message
              : ready
                ? t('update_ready', up.versionName)
                : up instanceof UpdaterWentBack
                  ? t('update_went_back', up.versionName)
                  : named
                    ? t('update_available', named.versionName)
                    : null
  return (
    <>
      <ChoiceRow
        text={refused ? t('open_homebrew') : offer ? t('update_to', offer.versionName) : ready ? t('update_restart') : t('check_updates')}
        selected={false}
        onClick={() =>
          scope.launch(async () => {
            if (refused) setStoreFailed(!(await c.updater.openStore()))
            else if (offer) await c.updater.install()
            else if (ready) window.location.reload()
            else await c.updater.check(true)
          })
        }
        value={BuildConfig.VERSION_NAME}
        detail={status}
      />
      {refused || named ? (
        <span className={'text-note lines ' + css.muted + ' ' + css.side}>{t(named ? 'update_reinstall' : storeFailed ? 'homebrew_failed' : 'update_refused')}</span>
      ) : null}
    </>
  )
}
