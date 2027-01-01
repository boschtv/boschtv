/**
 * ui/Alerts.kt: match alerts as they reach the viewer. The two lines an alert is written in (alertText),
 * the bell beside a match, the card in the corner outside the live player (AlertToast), the cards for a
 * replay being fetched and for a reminder that is due, and the keys of those cards.
 */
import { withEmoji } from '../kit/Emoji'
import { useEffect, type ReactNode } from 'react'
import type { AppContainer } from '../App'
import type { LiveChannel } from '../data/LiveChannels'
import { MatchAlerts } from '../data/sport/MatchAlerts'
import { Goal, type SportEvent, type SportKind } from '../data/sport/Model'
import { Scores } from '../data/sport/Scores'
import { MutableStateFlow } from '../kit/flow'
import { useFocusRequester } from '../kit/focus/react'
import { useFlow, useScope } from '../kit/hooks'
import { Image } from '../kit/Image'
import { Key, type KeyEvent } from '../kit/keys'
import { hm } from '../player/TimelineClock'
import { Playback } from '../player/Playback'
import { Replays } from '../player/Replays'
import { AlertPanel } from './AlertPanel'
import { IconAction, MainButton } from './components/Basics'
import { useContainer } from './Components'
import { goalText, momentText } from './MatchStats'
import { t } from './Texts'
import { Lines } from '../kit/Lines'
import { ifBlank } from '../kit/strings'
import css from './Alerts.module.css'

/** "AZ 1 – 0 STU": the score of a match as an alert writes it; the session's name for F1. */
export function scoreLine(e: SportEvent): string {
  const h = e.home
  const a = e.away
  if (h === null || a === null || !Scores.visible(e)) return e.title
  return `${ifBlank(h.shortName, () => h.name)} ${h.score ?? 0} – ${a.score ?? 0} ${ifBlank(a.shortName, () => a.name)}`
}

const joinNotNull = (parts: Array<string | null | undefined>): string => parts.filter((x): x is string => x != null).join(' · ')

/** An alert in two lines: what happened, and the score (or the match, asked for without the score) with its channel. */
export function alertText(a: MatchAlerts.Alert): [string, string] {
  const e = a.event
  const score = a.score ? scoreLine(e) : e.title
  const where = a.sure ? (a.channel?.name ?? null) : null
  const c = a.change
  if (c === MatchAlerts.Change.KickOff) {
    return [
      t(e.f1 !== null ? 'alert_started' : 'alert_kickoff') + ' · ' + e.title,
      joinNotNull([e.leagueName.trim() === '' ? null : e.leagueName, where]),
    ]
  }
  if (c instanceof MatchAlerts.Change.Scored) {
    // "⚽ Goal Heracles · 23' Bakker": which side always (from the score), who when ESPN has said.
    const side = c.moment.home ? e.home : e.away
    const team = side ? ifBlank(side.shortName, () => side.name) : null
    const who = c.moment.player.trim() !== '' ? goalText(new Goal(c.moment.minute, c.moment.player, c.moment.home, c.moment.penalty, c.moment.ownGoal)) : null
    return [joinNotNull(['⚽ ' + [t('alert_goal'), team].filter((x): x is string => x !== null).join(' '), who]), joinNotNull([score, where])]
  }
  if (c instanceof MatchAlerts.Change.SentOff) return [momentText(c.moment), joinNotNull([score, where])]
  if (c === MatchAlerts.Change.HalfTime) return [t('break_half_time'), score]
  if (c === MatchAlerts.Change.Resumed) return [t('alert_second_half'), joinNotNull([score, where])]
  if (c === MatchAlerts.Change.FullTime) return [t('break_full_time'), score]
  const f = c as MatchAlerts.Change.Finished
  return [f.winner !== null ? t('alert_won', f.winner.name) : t('break_full_time'), e.title]
}

/**
 * The bell beside a match: OK switches its alerts on and opens what you want to be told and how (AlertPanel), where
 * they go off again too. [key_] and [until] from [MatchAlerts]; [event] when it is known already, else its sport ([kind]).
 */
export function AlertBell(p: {
  key_: string
  until: number
  event?: SportEvent | null
  kind?: SportKind | null
  plain?: boolean
  labelled?: boolean
  name?: string | null
}): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const on = useFlow(c.alerts.on).has(p.key_)
  const bell = useFocusRequester()
  const open = () => {
    scope.launch(() => AlertPanel.start(c, { key: p.key_, until: p.until, event: p.event ?? null, name: p.name ?? null, kind: p.kind, back: bell }))
  }
  // On a match's own page: a button with its name on it, next to Remind me, so it is found before kick-off.
  if (p.labelled) {
    return <MainButton text={t(on ? 'clubs_alerts_on' : 'alerts_for_match')} onClick={open} focus={{ requester: bell }} icon="Notifications" primary={false} />
  }
  return <IconAction icon="Notifications" label={t(on ? 'clubs_alerts_on' : 'alerts_for_match')} onClick={open} focus={{ requester: bell }} active={on} plain={p.plain} />
}

/** The alert on screen outside the live player, for the screen's keys (see [alertKey]). */
export const AlertOnScreen = { shown: new MutableStateFlow<MatchAlerts.Alert | null>(null) }

/** How long an alert card stays. */
const ALERT_SHOWN_MS = 20_000

/** How long an alert asked for as a small line stays. */
export const ALERT_LINE_MS = 8_000

/**
 * Alerts as they come in, on a page that is not the live player (that shows them as its own notes):
 * a card in the corner for 20 seconds. It takes no focus, so whatever you were doing goes on; OK on it
 * plays a goal or card again (or goes to the match), Back puts it away. [top]: over a film or series,
 * at the top, where it covers no subtitles. Asked for as a small line, it is one at the top for a few seconds.
 */
export function AlertToast(p: { top?: boolean }): JSX.Element | null {
  const c = useContainer()
  useEffect(() => {
    const timers: Array<ReturnType<typeof setTimeout>> = []
    const stop = c.alerts.alerts.collect((it) => {
      if (it.look === 'LIST') return
      AlertOnScreen.shown.value = it
      timers.push(
        setTimeout(() => {
          if (AlertOnScreen.shown.value === it) AlertOnScreen.shown.value = null
        }, it.look === 'LINE' ? ALERT_LINE_MS : ALERT_SHOWN_MS),
      )
    })
    return () => {
      stop()
      timers.forEach(clearTimeout)
    }
  }, [c])
  const a = useFlow(AlertOnScreen.shown)
  if (a === null) return null
  const [title, line] = alertText(a)
  if (a.look === 'LINE') return <AlertLine title={title} line={line} />
  const goal = MatchAlerts.momentOf(a.change) !== null && a.channel?.archive === true && a.sure
  return (
    <Corner top={p.top} testId="alert-toast">
      {a.channel?.logo && a.channel.logo.trim() !== '' ? <Image src={a.channel.logo} scale="fit" className={css.logo} /> : null}
      <div className={css.texts}>
        <div className={'text-titleSmall wrap ' + css.title + ' ' + css.oneLine}>{withEmoji(title)}</div>
        <div className={'text-bodySmall wrap ' + css.line + ' ' + css.oneLine}>{withEmoji(line)}</div>
      </div>
      {a.channel !== null && a.sure && a.change !== MatchAlerts.Change.FullTime ? <OkHint label={t(goal ? 'match_moments' : 'watch_now')} /> : null}
    </Corner>
  )
}

/** An alert as one small line: what happened and the score, nothing to press. [left]: the corner a panel leaves free. */
export function AlertLine(p: { title: string; line: string; left?: boolean }): JSX.Element {
  return (
    <div className={css.corner + ' ' + css.top} style={p.left ? { justifyContent: 'flex-start' } : undefined}>
      <div className={css.small} data-testid="alert-line">
        <span className={'text-labelLarge ' + css.title + ' ' + css.oneLine}>{withEmoji(p.title)}</span>
        <span className={'text-labelMedium ' + css.line + ' ' + css.oneLine}>{withEmoji(p.line)}</span>
      </div>
    </div>
  )
}

/** The card's frame, the same for every card: in the corner, 28 dp from the edge, 440 dp at most. */
function Corner(p: { top?: boolean; testId?: string; children: ReactNode }): JSX.Element {
  return (
    <div className={css.corner + ' ' + (p.top ? css.top : css.bottom)}>
      <div className={css.card} data-testid={p.testId}>
        {p.children}
      </div>
    </div>
  )
}

function OkHint(p: { label: string }): JSX.Element {
  return (
    <div className={css.okHint}>
      <span className={'text-labelSmall ' + css.okKey}>OK</span>
      <span className={'text-labelMedium ' + css.okLabel}>{p.label}</span>
    </div>
  )
}

/**
 * Opens what a notification is about: a goal or card again (the live player fetches it from catch-up), or
 * else its channel. From any screen; a film or series keeps its place.
 */
export function openNotice(event: string | null, moment: string | null, channel: LiveChannel): void {
  // A goal or card: fetched while you stay where you are, then played full screen (Back: back here).
  if (event !== null && moment !== null && channel.archive) Replays.start(event, moment, channel)
  else Playback.live(channel.main.id)
}

/**
 * A replay being fetched ([Replays]): a small card in the corner, as the alerts; Back cancels it. Or that
 * it could not be fetched, for a few seconds.
 */
export function ReplayCard(p: { top?: boolean }): JSX.Element | null {
  const f = useFlow(Replays.state)
  if (f === null) return null
  return (
    <Corner top={p.top} testId="replay-card">
      {!f.failed ? <div className={css.pulse} /> : null}
      <div className={css.texts}>
        <Lines max={2} className={'text-titleSmall ' + css.title}>
          {f.failed ? f.label : t('replay_fetching')}
        </Lines>
        {!f.failed && f.label.trim() !== '' ? <div className={'text-bodySmall ' + css.line + ' ' + css.oneLine}>{f.label}</div> : null}
      </div>
      {!f.failed ? <div className={'text-labelMedium ' + css.cancel + ' ' + css.oneLine}>{t('back_cancel')}</div> : null}
    </Corner>
  )
}

const isOk = (e: KeyEvent): boolean => e.key === Key.DPAD_CENTER

/** The keys of an alert card on screen: OK opens it, Back puts it away. True when the key was the card's. */
export function alertKey(e: KeyEvent): boolean {
  // A replay being fetched: Back cancels it.
  if (e.key === Key.BACK && Replays.state.value?.failed === false) {
    if (e.action === 'down') Replays.cancel()
    return true
  }
  const a = AlertOnScreen.shown.value
  if (a === null || a.look !== 'CARD') return false
  const ch = a.change !== MatchAlerts.Change.FullTime && a.sure ? a.channel : null
  if (isOk(e) && ch !== null) {
    if (e.action === 'up') {
      AlertOnScreen.shown.value = null
      const mo = MatchAlerts.momentOf(a.change)
      openNotice(mo !== null ? a.event.id : null, mo !== null ? MatchAlerts.momentKey(mo) : null, ch)
    }
    return true
  }
  if (e.key === Key.BACK) {
    if (e.action === 'down') AlertOnScreen.shown.value = null
    return true
  }
  return false
}

/**
 * A reminder that is due ("Remind me"): a small card bottom right, as the alerts, on every screen. It takes no
 * focus; the screen sends OK (watch now) and Back (put away) to [Reminders] while it shows.
 */
export function ReminderCard(p: { top?: boolean }): JSX.Element | null {
  const c = useContainer()
  const d = useFlow(c.reminders.due)
  if (d === null) return null
  return (
    <Corner top={p.top} testId="reminder-card">
      {d.channel.logo && d.channel.logo.trim() !== '' ? <Image src={d.channel.logo} scale="fit" className={css.logo} /> : null}
      <div className={css.texts}>
        <div className={'text-labelSmall ' + css.due + ' ' + css.oneLine}>{t('reminder_now', hm(d.reminder.start)).toUpperCase()}</div>
        <div className={'text-titleSmall wrap ' + css.title + ' ' + css.oneLine}>{d.reminder.title}</div>
        <div className={'text-bodySmall wrap ' + css.line + ' ' + css.oneLine}>{d.channel.name}</div>
      </div>
      <OkHint label={t('watch_now')} />
    </Corner>
  )
}

/**
 * The keys of a due reminder, for a screen's own key handling: OK watches it ([watch]), Back puts it away.
 * True when the key was the reminder's.
 */
export function reminderKey(c: AppContainer, e: KeyEvent, watch: (channel: LiveChannel) => void): boolean {
  const d = c.reminders.due.value
  if (d === null) return false
  if (isOk(e)) {
    if (e.action === 'up') {
      c.reminders.done()
      watch(d.channel)
    }
    return true
  }
  if (e.key === Key.BACK) {
    if (e.action === 'down') c.reminders.done()
    return true
  }
  return false
}

/**
 * App.kt's "Every alert also goes in the list of notifications": what the lead starts in main.tsx.
 * Returns the function that stops it.
 */
export function alertsToNotices(c: AppContainer): () => void {
  return c.alerts.alerts.collect((a) => {
    const [title, line] = alertText(a)
    const m = MatchAlerts.momentOf(a.change)
    c.notices.add(
      title,
      line,
      a.sure ? (a.channel?.family ?? null) : null,
      m !== null && a.sure ? a.event.id : null,
      m !== null && a.sure ? MatchAlerts.momentKey(m) : null,
    )
  })
}
