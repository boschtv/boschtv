import { AlertChoice } from '../data/sport/AlertChoice'
import { SportKind } from '../data/sport/Model'
import { SportTile } from '../data/sport/SportTile'
import { Scores } from '../data/sport/Scores'
import { useFlow } from '../kit/hooks'
import { alertKindName, AlertPanel, type AlertShown, alertTitle, LOOK_TEXTS, sportOf } from '../ui/AlertPanel'
import { useContainer } from '../ui/Components'
import { startOrScore } from '../ui/AlertCard'
import { useScoreShown } from '../ui/LiveHome'
import { SportPicture } from '../ui/Popup'
import { t } from '../ui/Texts'
import { ClubsTop, clubsTone, FromTv, Sheet, SheetLine, SheetSection, toneOf } from './parts'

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
  const e = s.event
  const visible = useScoreShown(e)
  return (
    <Sheet
      title={title}
      subtitle={subtitle}
      picture={sport !== null ? <FromTv><SportPicture kind={sport} /></FromTv> : null}
      head={e !== null && e.home !== null && e.away !== null ? <ClubsTop one={e.home} two={e.away} large={startOrScore(e, visible)} line={subtitle} /> : undefined}
      tone={e !== null && e.teams ? clubsTone(e.home, e.away) : sport !== null ? toneOf(SportTile.look(sport)[0]) : null}
      onClose={() => (AlertPanel.shown.value = null)}
    >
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
