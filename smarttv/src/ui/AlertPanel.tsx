/**
 * ui/AlertPanel.kt: alerts for a match: on or off, what to be told of it, and how that shows. Switching them on
 * opens it, so one OK and Back is enough; it lies over whatever page that was done on.
 */
import { useEffect } from 'react'
import type { AppContainer } from '../App'
import { AlertChoice, type AlertKind, type AlertLook } from '../data/sport/AlertChoice'
import { SportKind, type SportEvent } from '../data/sport/Model'
import { Scores } from '../data/sport/Scores'
import { SportTile } from '../data/sport/SportTile'
import { activities, useActivity } from '../kit/activity'
import { MutableStateFlow } from '../kit/flow'
import type { FocusRequester } from '../kit/focus/engine'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { useFlow, useScope } from '../kit/hooks'
import { substringAfter, substringBefore } from '../kit/strings'
import type { StringKey } from '../gen/strings'
import { clubColours, ClubsHeader, startOrScore } from './AlertCard'
import { ChoiceRow } from './components/Basics'
import { useContainer } from './Components'
import { useScoreShown } from './LiveHome'
import { panelHeading, panelNote, SidePanel } from './Notifications'
import { LookScreens, PictureHeader, PLAIN_COLOURS, SportPicture, TickChip } from './Popup'
import popup from './Popup.module.css'
import { t } from './Texts'

/** The alert ([key], [until], [event], [name] and [kind] as for AlertBell); [back] gets the remote when the panel closes. */
export interface AlertShown {
  key: string
  until: number
  event: SportEvent | null
  name: string | null
  /** The sport, when [event] is not known. */
  kind?: SportKind | null
  back?: FocusRequester
}

export const AlertPanel = {
  shown: new MutableStateFlow<AlertShown | null>(null),
  /** Switches the alerts on if they are off, and opens the panel. */
  async start(c: AppContainer, s: AlertShown): Promise<void> {
    if (!c.alerts.on.value.has(s.key)) await c.alerts.toggle(s.key, s.until, s.event, s.name, sportOf(s))
    this.shown.value = s
  },
}

export function sportOf(s: AlertShown): SportKind | null {
  return s.event !== null ? SportTile.kindOfEvent(s.event) : (s.kind ?? null)
}

/** The panel's title and the line under it: the match, then its channel and time. */
export function alertTitle(s: AlertShown): [string, string | null] {
  const title = s.event?.title ?? (s.name !== null ? substringBefore(s.name, ' · ') : null)
  // A race's own title has a " · " in it ("Abu Dhabi Grand Prix · Race").
  const own = title + ' · '
  const rest = s.name === null ? '' : s.name.indexOf(own) === 0 ? s.name.slice(own.length) : substringAfter(s.name, ' · ', '')
  const league = s.event !== null && s.event.leagueName.trim() !== '' ? s.event.leagueName : null
  return [title ?? t('alerts_for_match'), rest.trim() !== '' ? rest : league]
}

/** In the home screen and in the live player: only the one in front shows it, and it goes with that screen. */
export function AlertPanelHost(): JSX.Element | null {
  const s = useFlow(AlertPanel.shown)
  const here = useActivity()
  const stack = useFlow(activities.stack)
  useEffect(() => () => {
    AlertPanel.shown.value = null
  }, [])
  return s !== null && stack[stack.length - 1] === here ? <Panel key={s.key} s={s} /> : null
}

function Panel(p: { s: AlertShown }): JSX.Element {
  const { s } = p
  const c = useContainer()
  const scope = useScope()
  const on = useFlow(c.alerts.on).has(s.key)
  const choices = useFlow(c.alerts.choices)
  const hidden = useFlow(Scores.hide)
  const first = useFocusRequester()
  const close = () => {
    AlertPanel.shown.value = null
    if (s.back) setTimeout(() => s.back?.requestFocus(), 60)
  }
  const sport = sportOf(s)
  const [title, subtitle] = alertTitle(s)
  const lines = [
    <ChoiceRow
      key="on"
      text={t('alerts_for_match')}
      selected={false}
      onClick={() => void scope.launch(() => c.alerts.toggle(s.key, s.until, s.event, s.name, sport).then(() => undefined))}
      focus={{ requester: first }}
      icon="Notifications"
      iconOn={on}
      toggle={on}
      testId="alert-on"
    />,
  ]
  const e = s.event
  const visible = useScoreShown(e)
  const sides = e !== null && e.home !== null && e.away !== null ? { one: e.home, two: e.away } : null
  const line = s.name !== null && subtitle !== null ? substringBefore(subtitle, ' · ') : subtitle
  const header =
    e !== null && sides !== null ? <ClubsHeader one={sides.one} two={sides.two} large={startOrScore(e, visible)} line={line} />
    : sport !== null ? <PictureHeader title={title} subtitle={subtitle} height={110} picture={<SportPicture kind={sport} />} />
    : null
  const colours = sides !== null ? clubColours(sides.one, sides.two, null) : null
  return (
    <SidePanel title={title} onDone={close} subtitle={subtitle} first={first} header={header}>
      {on ? lines.concat(alertChoiceLines(choices.get(s.key) ?? new AlertChoice(), sport, hidden, colours, (it) => void scope.launch(() => c.alerts.choose(s.key, it)))) : lines}
    </SidePanel>
  )
}

export const LOOK_TEXTS: { readonly [k in AlertLook]: readonly [StringKey, StringKey] } = {
  CARD: ['alerts_card', 'alerts_card_detail'],
  LINE: ['alerts_line', 'alerts_line_detail'],
  LIST: ['alerts_list', 'alerts_list_detail'],
}

/** What to be told and how, as lines of a panel: of a match, or of a club or driver you follow. [colours]: the clubs', for the little screens. */
export function alertChoiceLines(choice: AlertChoice, sport: SportKind | null, hidden: boolean, colours: string | null, onChoose: (it: AlertChoice) => void): JSX.Element[] {
  const out: JSX.Element[] = [panelHeading(t('alerts_tell'))]
  out.push(
    <FocusGroup key="kinds" className={popup.chips}>
      {AlertChoice.offered(sport).map((k) => (
        <TickChip key={k} text={t(alertKindName(k, sport))} on={choice.has(k)} onClick={() => onChoose(choice.with(k, !choice.has(k)))} testId={'alert-' + k} />
      ))}
    </FocusGroup>,
  )
  out.push(panelHeading(t('alerts_how')))
  out.push(<LookScreens key="looks" chosen={choice.look} colours={colours ?? PLAIN_COLOURS} onPick={(l) => onChoose(choice.withLook(l))} />)
  // A winner without who won is no news, so a race has no such line.
  if (sport !== SportKind.MOTORSPORT) {
    out.push(
      <div key="score" className={popup.apart}>
        <ChoiceRow text={t('alerts_no_score')} selected={false} onClick={() => onChoose(choice.withScore(!choice.score))} toggle={!choice.score} detail={t('alerts_no_score_detail')} testId="alert-score" />
      </div>,
    )
  }
  if (hidden) out.push(panelNote(t('alerts_scores_hidden')))
  return out
}

/** What an [AlertKind] is called in a sport: a race has a winner, darts no kick-off. */
export function alertKindName(k: AlertKind, sport: SportKind | null): StringKey {
  const football = sport === null || sport === SportKind.FOOTBALL
  switch (k) {
    case 'BEFORE':
      return 'alerts_before'
    case 'START':
      return football ? 'alert_kickoff' : 'alerts_start'
    case 'GOALS':
      return 'alerts_goals'
    case 'RED_CARDS':
      return 'alerts_red_cards'
    case 'HALF_TIME':
      return 'break_half_time'
    case 'END':
      return football ? 'break_full_time' : sport === SportKind.MOTORSPORT ? 'alerts_winner' : 'alerts_end'
  }
}
