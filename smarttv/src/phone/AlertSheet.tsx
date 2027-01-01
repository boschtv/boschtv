import { AlertChoice } from '../data/sport/AlertChoice'
import { SportKind } from '../data/sport/Model'
import { Scores } from '../data/sport/Scores'
import { useFlow } from '../kit/hooks'
import { alertKindName, AlertPanel, type AlertShown, alertTitle, LOOK_TEXTS, sportOf } from '../ui/AlertPanel'
import { useContainer } from '../ui/Components'
import { t } from '../ui/Texts'
import { Sheet, SheetLine, SheetSection } from './parts'

/** Alerts for a match: on or off, what to be told and how, the TV's panel (ui/AlertPanel.tsx) as a sheet. */
export function AlertSheet(): JSX.Element | null {
  const s = useFlow(AlertPanel.shown)
  return s === null ? null : <Alerts key={s.key} s={s} />
}

function Alerts(p: { s: AlertShown }): JSX.Element {
  const { s } = p
  const c = useContainer()
  const on = useFlow(c.alerts.on).has(s.key)
  const choices = useFlow(c.alerts.choices)
  const sport = sportOf(s)
  const [title, subtitle] = alertTitle(s)
  return (
    <Sheet title={title} subtitle={subtitle} onClose={() => (AlertPanel.shown.value = null)}>
      <SheetLine icon="Notifications" label={t('alerts_for_match')} on={on} onTap={() => void c.alerts.toggle(s.key, s.until, s.event, s.name, sport)} testId="alert-on" />
      {on ? <AlertLines choice={choices.get(s.key) ?? new AlertChoice()} sport={sport} onChoose={(it) => void c.alerts.choose(s.key, it)} /> : null}
    </Sheet>
  )
}

/** What to be told and how, as lines of a sheet. */
export function AlertLines(p: { choice: AlertChoice; sport: SportKind | null; onChoose: (it: AlertChoice) => void }): JSX.Element {
  const { choice, sport, onChoose } = p
  const hidden = useFlow(Scores.hide)
  return (
    <>
      <SheetSection title={t('alerts_tell')} />
      {AlertChoice.offered(sport).map((k) => (
        <SheetLine key={k} label={t(alertKindName(k, sport))} on={choice.has(k)} onTap={() => onChoose(choice.with(k, !choice.has(k)))} testId={'alert-' + k} />
      ))}
      {sport !== SportKind.MOTORSPORT ? (
        <SheetLine label={t('alerts_no_score')} detail={t(hidden ? 'alerts_scores_hidden' : 'alerts_no_score_detail')} on={!choice.score} onTap={() => onChoose(choice.withScore(!choice.score))} testId="alert-score" />
      ) : null}
      <SheetSection title={t('alerts_how')} />
      {AlertChoice.looks.map((l) => (
        <SheetLine key={l} label={t(LOOK_TEXTS[l][0])} detail={t(LOOK_TEXTS[l][1])} on={choice.look === l} onTap={() => onChoose(choice.withLook(l))} testId={'alert-' + l} />
      ))}
    </>
  )
}
