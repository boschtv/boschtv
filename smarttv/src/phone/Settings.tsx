import { useState, type ReactNode } from 'react'
import { BuildConfig } from '../BuildConfig'
import { Language } from '../core/Language'
import type { ContentPrefs } from '../core/Taxonomy'
import { SyncFailed, SyncRunning } from '../data/Sync'
import { useFlow, useScope } from '../kit/hooks'
import { useContainer } from '../ui/Components'
import { Avatar } from '../ui/Profiles'
import { languageTitle, t } from '../ui/Texts'
import { useNav } from './nav'
import { Chip, PageBar, PhoneIcon, Scroller } from './parts'
import { Confirm } from './Profiles'
import css from './Settings.module.css'

/** "d MMM HH:mm", as the TV's catalog line. */
function timeText(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => (n < 10 ? '0' : '') + n
  const month = d.toLocaleDateString(typeof navigator === 'undefined' ? undefined : navigator.language, { month: 'short' })
  return d.getDate() + ' ' + month + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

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
  const sync = useFlow(c.sync.state)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [note, setNote] = useState<string | null>(null)

  // As the TV: a changed language rebuilds the catalog.
  const setContent = (next: ContentPrefs) =>
    scope.launch(async () => {
      await c.prefs.saveContent(next)
      setNote(t('settings_changed'))
      c.refreshIfStale(true)
    })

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
      </Section>

      <Section title={t('content_language')}>
        <div className={css.chips}>
          {Language.choices.map((l) => (
            <Chip key={l.name} label={languageTitle(l)} on={l === content.home} onTap={() => l !== content.home && setContent(content.copy({ home: l }))} />
          ))}
        </div>
        <p className={css.hint}>{t('other_langs_left_out')}</p>
        {content.home !== Language.ENGLISH ? (
          <>
            <Row
              label={t('english_fallback')}
              hint={t('english_fallback_hint', languageTitle(content.home).split(' (')[0])}
              on={content.english}
              onTap={() => setContent(content.copy({ english: !content.english }))}
            />
            <Row label={t('english_live')} hint={t('english_live_hint')} on={content.englishLive} onTap={() => setContent(content.copy({ englishLive: !content.englishLive }))} />
          </>
        ) : null}
        {content.home === Language.DUTCH ? <Row label={t('flemish')} on={content.belgian} onTap={() => setContent(content.copy({ belgian: !content.belgian }))} /> : null}
        {note !== null ? <p className={css.note}>{note}</p> : null}
      </Section>

      <Section title={t('subscription')}>
        {subs.map((sub) =>
          sub.id === c.subscription ? (
            <Row key={sub.id} label={sub.label} value={t('active')} />
          ) : (
            <div key={sub.id} className={css.group}>
              <Row label={t('switch_to', sub.label)} chevron onTap={() => scope.launch(async () => c.switchTo(sub.id))} />
              <Row
                label={t('forget') + ' ' + sub.label}
                muted
                onTap={() => setAsk({ title: t('forget') + ' ' + sub.label, yes: t('forget'), run: async () => c.forget(sub.id) })}
              />
            </div>
          ),
        )}
        <Row label={t('add_subscription')} chevron onTap={() => (c.adding.value = true)} />
      </Section>

      <Section title={t('catalog')}>
        <Row label={t('update_catalog')} onTap={running ? undefined : () => c.refreshIfStale(true)} />
        <p className={css.hint}>{status}</p>
        {running ? (
          <div className={css.progress}>
            <div className={css.progressDone} style={{ width: Math.max(0, Math.min(1, sync.progress)) * 100 + '%' }} />
          </div>
        ) : null}
        <p className={css.hint}>{t('auto_updates')}</p>
      </Section>

      <Section title={t('data')}>
        <Row label={t('log_out')} onTap={() => setAsk({ title: t('log_out'), yes: t('log_out'), run: async () => c.logout() })} />
      </Section>

      <Section title={t('app')}>
        <Row label={t('version')} value={BuildConfig.VERSION_NAME} />
        {/* Required by TMDB's API terms. */}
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

/** A titled block of rows. */
function Section(p: { title: string; children: ReactNode }): JSX.Element {
  return (
    <section className={css.section}>
      <h2 className={css.sectionTitle}>{p.title}</h2>
      <div className={css.rows}>{p.children}</div>
    </section>
  )
}

/**
 * One 52px row: label on the left; a value, a switch ([on] given) or a chevron on the right. A row without
 * [onTap] is only information.
 */
function Row(p: { label: string; hint?: string; value?: string; lead?: ReactNode; on?: boolean; chevron?: boolean; muted?: boolean; onTap?: () => void }): JSX.Element {
  const inner = (
    <>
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
