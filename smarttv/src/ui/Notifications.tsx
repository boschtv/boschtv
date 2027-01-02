/**
 * ui/Notifications.kt: the side panel every list of choices is drawn in (SidePanel), and the list of
 * notifications itself (NotificationsPanel): what is switched on, and what came in over the last days.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { LiveChannel, Snapshot } from '../data/LiveChannels'
import type { ReminderEntity } from '../data/db/LiveUser'
import { MatchAlerts } from '../data/sport/MatchAlerts'
import type { Notice } from '../data/Notices'
import { hm } from '../player/TimelineClock'
import { groupBy, sortedBy } from '../kit/collections'
import { useBackHandler } from '../kit/focus/back'
import { Cancel, focusEngine, type FocusRequester } from '../kit/focus/engine'
import { FocusGroup, Focusable, useFocusRequester } from '../kit/focus/react'
import { useConst, useFlow, useLaunched, useProduce, useScope } from '../kit/hooks'
import { Key, OK_KEYS, type KeyEvent } from '../kit/keys'
import { LazyColumn } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { orNull } from '../kit/scope'
import { DP } from '../kit/stage'
import { substringAfter, substringBefore } from '../kit/strings'
import { ChoiceRow, floatingPanel, solidPanel, PanelHeader, PanelSection } from './components/Basics'
import { useContainer } from './Components'
import type { Sym } from './Sym'
import { t, Texts } from './Texts'
import css from './Notifications.module.css'

/**
 * A panel on the right, over a dimmed page, as the film player's: a title, then lines to choose from.
 * The first line takes the focus; Back closes it. The lines are [children], each with its own React key
 * (`LazyListScope.item(key = …)`).
 */
export function SidePanel(p: {
  title: string
  onDone: () => void
  subtitle?: string | null
  first?: FocusRequester
  ready?: boolean
  /** Shown in a blue tile next to the title (the Kotlin code passes it; the calm panels show none). */
  icon?: Sym
  /** The line [first] is on, to scroll to before it takes the focus (a list longer than the screen). */
  startAt?: number
  /** The first and last lines: with both, Up on the first goes to the last and Down on the last to the first. */
  top?: FocusRequester | null
  last?: FocusRequester | null
  /** In place of the title and subtitle: a picture with the title over it (PictureHeader, ClubsHeader), up to the edges of the panel. */
  header?: ReactNode
  children: ReactNode[]
}): JSX.Element {
  const frame = useFocusRequester()
  const ownFirst = useFocusRequester()
  const first = p.first ?? ownFirst
  const ready = p.ready ?? true
  const startAt = p.startAt ?? 0
  // The panel's own holding place for the remote: reachable by requestFocus only, as the Kotlin list that is
  // focusable itself is: an arrow from a line never steps onto it.
  const frameFocus = useConst(() => ({ requester: frame, canFocus: true }))
  const state = useConst(() => new LazyListState())
  const scope = useScope()
  const above = 1
  const header = p.header ?? null
  useEffect(() => {
    // Until its lines are there the panel itself holds the focus, so nothing underneath moves.
    if (!ready) {
      frameFocus.canFocus = true
      frame.requestFocus()
      return
    }
    if (startAt > 0) state.scrollToItem(Math.max(startAt + above - 2, 0))
    const timer = setTimeout(() => {
      if (first.requestFocus()) frameFocus.canFocus = false
      else {
        frameFocus.canFocus = true
        frame.requestFocus()
      }
    }, 80)
    return () => clearTimeout(timer)
  }, [ready, first, frame, frameFocus, startAt, state])
  const latest = useRef(p)
  latest.current = p
  const keys = (e: KeyEvent): boolean => {
    const q = latest.current
    const up = e.key === Key.DPAD_UP
    if (!q.top || !q.last || e.action !== 'down' || (!up && e.key !== Key.DPAD_DOWN)) return false
    if (focusEngine.moveFocus(up ? 'up' : 'down')) return true
    // Past the end: to the other end, scrolled into view first (its line may not be built yet).
    const down = !up
    state.scrollToItem(down ? 0 : Math.max(state.layoutInfo.totalItemsCount - 1, 0))
    scope.launch(async (s) => {
      await s.delay(60)
      ;(down ? q.top : q.last)?.requestFocus()
    })
    return true
  }
  const items: ReactNode[] = [header !== null ? <div key="header">{header}</div> : <PanelHeader key="header" title={p.title} subtitle={p.subtitle} />]
  p.children.forEach((c) => items.push(c))
  return (
    <PanelOver onDone={p.onDone} keys={keys}>
      <div className={floatingPanel + ' ' + solidPanel + ' ' + css.panel} style={{ width: 360 * DP + 'px' }}>
        <Focusable className={css.frame} focus={frameFocus} />
        <LazyColumn
          state={state}
          count={items.length}
          itemKey={(i) => {
            const k = (items[i] as { key?: string | number | null } | null)?.key
            return k === undefined || k === null ? i : k
          }}
          itemSize={(i) => (i === 0 ? (header !== null ? 150 : 40) : 34)}
          spacing={3}
          contentPadding={{ start: 18, end: 18, top: header !== null ? 0 : 22, bottom: 22 }}
          className={css.lines}
        >
          {(i) => items[i]}
        </LazyColumn>
      </div>
    </PanelOver>
  )
}

/** The page dimmed, with a panel at its right that keeps the remote until Back. [keys]: what the panel does with a key itself. */
export function PanelOver(p: { onDone: () => void; keys?: (e: KeyEvent) => boolean; children: ReactNode }): JSX.Element {
  // Opened by holding OK: until OK is pressed anew, its repeats and its release do not press the first line.
  const armed = useRef(false)
  const latest = useRef(p)
  latest.current = p
  const focus = useMemo(
    () => ({
      exit: () => Cancel,
      onPreviewKey: (e: KeyEvent) => {
        if (!armed.current && OK_KEYS.has(e.key)) {
          if (e.action === 'down' && e.repeatCount === 0) armed.current = true
          else return true
        }
        // Back closes it at once, when the button is let go: left to the focus system, the first Back
        // would only step out of the line to the panel around it.
        if (e.key === Key.BACK) {
          if (e.action === 'up') latest.current.onDone()
          return true
        }
        return latest.current.keys?.(e) ?? false
      },
    }),
    [],
  )
  useBackHandler(true, () => latest.current.onDone())
  return (
    <FocusGroup className={css.scrim} focus={focus} data-testid="side-panel">
      {p.children}
    </FocusGroup>
  )
}

/** A small heading between the groups of a [SidePanel]. */
export function panelHeading(text: string): JSX.Element {
  return <PanelSection key={'h/' + text} text={text} />
}

/** A line of explanation in a [SidePanel]. */
export function panelNote(text: string): JSX.Element {
  return (
    <div key={'n/' + text} className={'text-note lines ' + css.note}>
      {text}
    </div>
  )
}

const weekdays: { [lang: string]: Intl.DateTimeFormat } = {}

/** A calendar day as a number that grows by one a day in the TV's time zone (a day with a clock change is not 24 hours). */
function dayNumber(ms: number): number {
  const d = new Date(ms)
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)
}

/** When a notification came: "20:15", "Yesterday 20:15", "Tue 20:15". */
export function noticeTime(at: number, now: number = Date.now()): string {
  const days = dayNumber(at) - dayNumber(now)
  if (days === 0) return hm(at)
  if (days === -1) return t('yesterday_at', hm(at))
  const lang = Texts.language
  const format = weekdays[lang] || (weekdays[lang] = new Intl.DateTimeFormat(lang, { weekday: 'short' }))
  const name = format.format(new Date(at))
  return name.charAt(0).toUpperCase() + name.slice(1) + ' ' + hm(at)
}

/** A line of what is switched on: a match ("Ziggo Sport 2 · 21:00" below it) or a reminder. */
export interface SwitchedOn {
  readonly key: string
  readonly text: string
  readonly detail: string | null
  readonly on: boolean
  readonly toggle: () => void
}

/** Every notification in one place, whatever it is drawn on: what is switched on, and what came in ([channel]: where it leads). Seen from now on. */
export function useNotifications(): { ready: boolean; alerts: SwitchedOn[]; reminders: SwitchedOn[]; came: Array<{ notice: Notice; channel: LiveChannel | null }> } {
  const c = useContainer()
  const scope = useScope()
  useLaunched(() => {
    c.notices.markSeen()
  }, [])
  const alertsOn = useFlow(c.alerts.on)
  const names = useFlow(c.alerts.names)
  const notices = useFlow(c.notices.list)
  const version = useFlow(c.liveLibrary.version)
  // What was on when the panel opened stays in the list, ticked or not, so a line switched off by mistake
  // is switched on again with the same OK.
  const alertsAtOpen = useConst(() => alertsOn)
  // Names stay once seen: a line switched off keeps its name.
  const [shownNames, setShownNames] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    setShownNames((prev) => {
      const next = new Map(prev)
      names.forEach((v, k) => next.set(k, v))
      return next
    })
  }, [names])
  useLaunched(async () => {
    await orNull(() => c.alerts.fillNames())
  }, [])
  const matchOf = useFlow(c.alerts.matchOf)
  const remindersAtOpen = useProduce<ReminderEntity[] | null>(null, async () => sortedBy(await c.liveLibrary.reminded(), (it) => it.start), [])
  const reminders = useProduce<ReminderEntity[]>([], () => c.liveLibrary.reminded(), [version])
  const snap = useProduce<Snapshot | null>(null, () => c.live.snapshot(), [])
  // One line per match: a match switched on from its tile and from its airing has two keys.
  const alertLines = Array.from(
    groupBy(
      sortedBy(Array.from(alertsAtOpen.entries()), (it) => MatchAlerts.soonest(new Map([[it[0], it[1]]]))),
      (it) => matchOf.get(it[0]) ?? it[0],
    ).values(),
  )
  const alerts = alertLines.map((group): SwitchedOn => {
    const keys = group.map((it) => it[0])
    const on = keys.some((k) => alertsOn.has(k))
    // "Elche - Sevilla" with "Ziggo Sport 2 · 21:00" below it.
    const name = keys.map((k) => shownNames.get(k)).find((n) => n !== undefined && n.trim() !== '') ?? null
    const detail = name !== null ? substringAfter(name, ' · ', '') : ''
    return {
      key: 'a/' + keys[0],
      text: name !== null ? substringBefore(name, ' · ') : t('alerts_for_match'),
      detail: detail.trim() === '' ? null : detail,
      on,
      toggle: () => {
        scope.launch(async () => {
          for (const [k, until] of group) {
            if (c.alerts.on.value.has(k) === on) await c.alerts.toggle(k, until, null, shownNames.get(k) ?? null)
          }
        })
      },
    }
  })
  const reminded = (remindersAtOpen ?? []).map((r): SwitchedOn => {
    const on = reminders.some((it) => it.family === r.family && it.start === r.start)
    return {
      key: 'r/' + r.family + '/' + r.start,
      text: r.title,
      detail: [t('reminder'), r.channelName, noticeTime(r.start)].join(' · '),
      on,
      toggle: () => {
        scope.launch(async () => {
          if (on) await c.liveLibrary.dismissReminder(r)
          else await c.liveLibrary.restoreReminder(r)
        })
      },
    }
  })
  return { ready: remindersAtOpen !== null, alerts, reminders: reminded, came: notices.map((notice) => ({ notice, channel: notice.family !== null ? (snap?.byFamily.get(notice.family) ?? null) : null })) }
}

/**
 * Every notification in one place: what is switched on (match alerts and reminders, each switched off
 * with OK, and on again), and what came in over the last days (OK plays a goal again, or goes to the channel).
 */
export function NotificationsPanel(p: { onDone: () => void; onOpen: (notice: Notice, channel: LiveChannel) => void }): JSX.Element {
  const c = useContainer()
  const { ready, alerts, reminders, came } = useNotifications()
  const first = useFocusRequester()
  const lines: ReactNode[] = []
  lines.push(panelHeading(t('notifications_on')))
  if (alerts.length === 0 && reminders.length === 0) lines.push(panelNote(t('notifications_none_on')))
  if (alerts.length > 0) lines.push(panelNote(t('alerts_what')))
  let firstDone = false
  const takeFirst = (): boolean => {
    const was = firstDone
    firstDone = true
    return !was
  }
  const switched = (it: SwitchedOn, icon: Sym) =>
    lines.push(<ChoiceRow key={it.key} text={it.text} selected={it.on} onClick={it.toggle} focus={takeFirst() ? { requester: first } : undefined} icon={icon} iconOn={it.on} toggle={it.on} detail={it.detail} />)
  alerts.forEach((it) => switched(it, 'Notifications'))
  reminders.forEach((it) => switched(it, 'Bedtime'))

  lines.push(panelHeading(t('notifications_recent')))
  if (came.length === 0) lines.push(panelNote(t('notifications_none')))
  came.forEach(({ notice: n, channel: ch }, i) => {
    const isFirst = takeFirst()
    lines.push(
      // A goal or card: OK plays it again; anything else: its channel.
      <ChoiceRow
        key={'n/' + n.at + '/' + i}
        text={n.title}
        selected={false}
        onClick={() => {
          if (ch !== null) {
            p.onDone()
            p.onOpen(n, ch)
          }
        }}
        focus={isFirst ? { requester: first } : undefined}
        icon={n.moment !== null ? 'Replay' : 'LiveTv'}
        detail={[n.line, noticeTime(n.at)].filter((x) => x.trim() !== '').join(' · ')}
        opens={ch !== null}
      />,
    )
  })
  if (came.length > 0) {
    lines.push(
      <div key="clear" className={css.clear}>
        <ChoiceRow
          text={t('notifications_clear')}
          selected={false}
          onClick={() => {
            c.notices.clear()
          }}
          icon="Delete"
        />
      </div>,
    )
  }

  return (
    <SidePanel title={t('notifications')} onDone={p.onDone} first={first} ready={ready} icon="Notifications">
      {lines}
    </SidePanel>
  )
}
