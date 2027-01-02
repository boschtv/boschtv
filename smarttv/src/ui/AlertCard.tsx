/** ui/AlertCard.kt: a match alert on screen, looking like the top of the match's own panel: as a card, or as one small line. */
import { useMemo, useState } from 'react'
import { Circuits } from '../data/sport/Circuits'
import { MatchAlerts } from '../data/sport/MatchAlerts'
import { EventState, Goal, Leagues, SportKind, type SportEvent, type Team } from '../data/sport/Model'
import { RaceBoard } from '../data/sport/RaceBoard'
import { Scores } from '../data/sport/Scores'
import { SportTile } from '../data/sport/SportTile'
import type { Bout, Face } from '../data/sport/Tournament'
import { distinct } from '../kit/collections'
import { withEmoji } from '../kit/Emoji'
import { useLaunched } from '../kit/hooks'
import { Image } from '../kit/Image'
import { Lines } from '../kit/Lines'
import { ifBlank } from '../kit/strings'
import { hm } from '../player/TimelineClock'
import { OkHint } from './Alerts'
import { CircuitLine, DriverPhoto } from './Cameras'
import { useContainer } from './Components'
import { PlayerPhoto } from './DartsPanel'
import { goalText } from './MatchStats'
import { LeagueLogo } from './Moments'
import { halves, look, signOf, sportLabel } from './SportArt'
import { SymIcon } from './Sym'
import { t } from './Texts'
import css from './AlertCard.module.css'

const { Change } = MatchAlerts

/** An alert in the words of its card: what happened ("⚽ Goal"), and who or what it is about ("23' Bakker"). */
export function alertWords(a: MatchAlerts.Alert): [string, string] {
  const e = a.event
  const c = a.change
  if (c === Change.Soon) return [t('reminder_now', hm(e.start)), about(e)]
  if (c === Change.KickOff) return [t(e.f1 !== null || e.tournament !== null ? 'alert_started' : 'alert_kickoff'), about(e)]
  if (c instanceof Change.Scored) {
    // Who, when ESPN has said; until then whose goal it is.
    const m = c.moment
    const who = m.player.trim() !== '' ? goalText(new Goal(m.minute, m.player, m.home, m.penalty, m.ownGoal)) : ((m.home ? e.home : e.away)?.name ?? about(e))
    return ['⚽ ' + t('alert_goal'), who]
  }
  if (c instanceof Change.SentOff) {
    const m = c.moment
    const who = ifBlank(m.player, () => (m.home ? e.home : e.away)?.name ?? '')
    return ['🟥 ' + t('alert_red_card'), [m.minute, who].filter((it) => it.trim() !== '').join(' ')]
  }
  if (c === Change.HalfTime) return [t('break_half_time'), about(e)]
  if (c === Change.Resumed) return [t('alert_second_half'), about(e)]
  if (c === Change.FullTime) return [t('break_full_time'), about(e)]
  const f = c as MatchAlerts.Change.Finished
  return [f.winner !== null ? t('alert_won', f.winner.name) : t('break_full_time'), about(e)]
}

/** The darts match an evening is about, whose players are on the card. */
export function boutOf(e: SportEvent): Bout | null {
  const b = e.tournament !== null && e.tournament.kind === SportKind.DARTS ? e.tournament.featured(Date.now()) : null
  return b !== null && b.one !== null && b.two !== null ? b : null
}

function about(e: SportEvent): string {
  const b = boutOf(e)
  return b !== null ? b.sides.map((it) => it.name).join(' - ') : e.title
}

/** What stands between the two sides: their score, or "vs" before the start and when it was asked for without the score. */
export function scoreOf(a: MatchAlerts.Alert): [string, string] | null {
  const e = a.event
  if (!a.score || a.change === Change.Soon || a.change === Change.KickOff || !Scores.visible(e)) return null
  const b = boutOf(e)
  const one = b !== null ? b.one?.score : e.home?.score
  const two = b !== null ? b.two?.score : e.away?.score
  return one == null || two == null ? null : [String(one), String(two)]
}

/** True: it happened to the home side; null when it is about both. */
export const sideOf = (a: MatchAlerts.Alert): boolean | null => MatchAlerts.momentOf(a.change)?.home ?? null

const winnerPhoto = (a: MatchAlerts.Alert): string | null => (a.change instanceof Change.Finished && a.change.winner !== null ? RaceBoard.photo(a.change.winner.name) : null)

/** An alert as a card: the match with its score on top, and who, where and what OK does ([opens]) underneath. */
export function AlertCard(p: { a: MatchAlerts.Alert; opens: boolean; testId?: string }): JSX.Element {
  const { a } = p
  const c = useContainer()
  const e = a.event
  const [what, who] = alertWords(a)
  const bout = useMemo(() => boutOf(e), [e])
  const [faces, setFaces] = useState<ReadonlyMap<string, Face>>(new Map())
  useLaunched(
    async (s) => {
      setFaces(new Map())
      if (bout !== null) setFaces(await s.guard(c.sport.faces(bout.sides.map((it) => it.name))))
    },
    [bout],
  )
  const by: string[] = []
  faces.forEach((it) => by.push(`${it.by} (${it.licence})`))
  // A goal changes one of the two numbers; a red card neither.
  const middle = <Middle what={what} score={scoreOf(a)} home={a.change instanceof Change.Scored ? sideOf(a) : null} />
  return (
    <div className={css.card} data-testid={p.testId ?? 'alert-toast'}>
      <div className={css.head}>
        {e.home !== null && e.away !== null ? (
          <>
            <ClubsBehind one={e.home} two={e.away} home={sideOf(a)} />
            {middle}
          </>
        ) : bout !== null ? (
          <div className={css.fill} style={{ background: look(SportKind.DARTS) }}>
            <PlayerPhoto s={bout.one!} face={faces.get(bout.one!.name)} right={false} lost={false} width={112} foot={false} />
            <PlayerPhoto s={bout.two!} face={faces.get(bout.two!.name)} right lost={false} width={112} foot={false} />
            {middle}
          </div>
        ) : (
          <Alone a={a} what={what} />
        )}
      </div>
      <div className={css.foot}>
        <div className={css.texts}>
          <div className={'text-titleSmall ' + css.who}>{withEmoji(who)}</div>
          <div className={css.where}>
            <LeagueLogo league={Leagues.of(e.league)} kind={SportTile.kindOfEvent(e)} size={20} />
            <span className={'text-bodySmall ' + css.soft}>{[sportLabel(e), a.sure ? (a.channel?.name ?? '') : ''].filter((it) => it.trim() !== '').join(' · ')}</span>
          </div>
          {/* A photo that is free to use names who made it. */}
          {by.length > 0 ? <div className={css.by}>{t('photos_by', distinct(by).join(', '))}</div> : null}
        </div>
        {p.opens ? <OkHint label={t(MatchAlerts.momentOf(a.change) !== null && a.channel?.archive === true ? 'match_moments' : 'watch_now')} /> : null}
      </div>
    </div>
  )
}

/** What happened, over the score; the number of the side that scored ([home]) stands out. */
function Middle(p: { what: string; score: [string, string] | null; home: boolean | null }): JSX.Element {
  const { score, home } = p
  return (
    <div className={css.middle}>
      <div className={css.what}>{withEmoji(p.what)}</div>
      {score === null ? (
        <div className={css.versus}>{t('versus')}</div>
      ) : (
        <div className={css.score}>
          <span className={home === false ? css.back : undefined}>{score[0]}</span>
          <span className={css.dash + ' ' + css.back}>–</span>
          <span className={home === true ? css.back : undefined}>{score[1]}</span>
        </div>
      )}
    </div>
  )
}

export function clubColours(one: Team, two: Team, home: boolean | null): string {
  const [h, a] = SportTile.colours(one, two)
  return halves(home === false ? SportTile.faded(h) : h, home === true ? SportTile.faded(a) : a, false)
}

/** Both clubs in their own colours; when it is about one of them ([home]), the other one steps back. */
/** [fades]: their colours run out at the bottom, into what is under it. */
function ClubsBehind(p: { one: Team; two: Team; home: boolean | null; fades?: boolean }): JSX.Element {
  const { one, two, home } = p
  return (
    <div className={css.fill} data-testid="alert-clubs">
      <div className={css.fill + (p.fades ? ' ' + css.fades : '')} style={{ background: clubColours(one, two, home) }}>
      {home !== false && one.logo !== null ? <div className={css.faint + ' ' + css.faintLeft}><Image src={one.logo} scale="fit" className={css.faintPicture} /></div> : null}
      {home !== true && two.logo !== null ? <div className={css.faint + ' ' + css.faintRight}><Image src={two.logo} scale="fit" className={css.faintPicture} /></div> : null}
      </div>
      <Club team={one} back={home === false} className={css.clubLeft} />
      <Club team={two} back={home === true} className={css.clubRight} />
    </div>
  )
}

/** A crest on a soft light patch, so a dark one stands out on a dark half too, with the club's short name under it. */
/** The top of a panel about a match: both clubs on their own colours, with [large] (when it starts, or the score) and [line] between them. */
export function ClubsHeader(p: { one: Team; two: Team; large: string; line: string | null }): JSX.Element {
  return (
    <div className={css.header} data-testid="clubs-header">
      <ClubsBehind one={p.one} two={p.two} home={null} fades />
      <div className={css.headerMiddle}>
        <div className={css.versus}>{p.large}</div>
        {p.line !== null && p.line.trim() !== '' ? <Lines max={2} className={css.headerLine}>{p.line}</Lines> : null}
      </div>
    </div>
  )
}

/** When [e] starts; once it is on its score, unless scores are hidden ([visible]). */
export function startOrScore(e: SportEvent, visible: boolean): string {
  const one = e.home?.score ?? null
  const two = e.away?.score ?? null
  if (e.state === EventState.PRE || e.start > Date.now()) return hm(e.start)
  return one !== null && two !== null && visible ? `${one} – ${two}` : t('versus')
}

function Club(p: { team: Team; back: boolean; className: string }): JSX.Element {
  const { team } = p
  return (
    <div className={css.club + ' ' + p.className} style={{ opacity: p.back ? 0.5 : 1 }}>
      {team.logo !== null ? (
        <div className={css.crest}>
          <span className={css.light} />
          <Image src={team.logo} scale="fit" className={css.crestPicture} />
        </div>
      ) : null}
      <div className={css.clubName}>{ifBlank(team.shortName, () => team.name)}</div>
    </div>
  )
}

/** A race, or a day without two sides to show: what happened large, beside the winner or the sport's own design. */
function Alone(p: { a: MatchAlerts.Alert; what: string }): JSX.Element {
  const e = p.a.event
  const kind = SportTile.kindOfEvent(e)
  const circuit = e.f1 !== null ? Circuits.of(e.f1.circuit, e.f1.grandPrix) : null
  const photo = winnerPhoto(p.a)
  return (
    <div className={css.fill} style={{ background: look(kind) }}>
      {circuit !== null ? (
        <CircuitLine circuit={circuit} width={photo !== null ? 72 : 130} height={80} line={2} colour="rgba(255, 255, 255, 0.3)" className={css.track} />
      ) : (
        <span className={css.sign}><SymIcon sym={signOf(kind)} filled size={130} /></span>
      )}
      {photo !== null ? <div className={css.winner}><DriverPhoto url={photo} className={css.winnerPicture} /></div> : null}
      <div className={css.alone + (photo !== null ? ' ' + css.beside : '')}><Lines max={2}>{p.what}</Lines></div>
    </div>
  )
}

/** An alert as one small line: the two crests with the score on their own colours, what happened and who. Nothing to press. */
export function AlertLine(p: { a: MatchAlerts.Alert }): JSX.Element {
  const { a } = p
  const e = a.event
  const [what, who] = alertWords(a)
  const home = sideOf(a)
  const score = scoreOf(a)
  const photo = winnerPhoto(a)
  return (
    <div className={css.line} data-testid="alert-line">
      {e.home !== null && e.away !== null ? (
        <div className={css.clubs} style={{ background: clubColours(e.home, e.away, home) }}>
          <SmallCrest team={e.home} back={home === false} />
          <span className={css.smallScore}>{score === null ? t('versus') : `${score[0]} – ${score[1]}`}</span>
          <SmallCrest team={e.away} back={home === true} />
        </div>
      ) : (
        <div className={css.chip} style={{ background: look(SportTile.kindOfEvent(e)) }}>
          {photo !== null ? <DriverPhoto url={photo} className={css.round} /> : <LeagueLogo league={Leagues.of(e.league)} kind={SportTile.kindOfEvent(e)} size={24} />}
        </div>
      )}
      <span className={'text-labelLarge ' + css.lineWhat}>{withEmoji(what)}</span>
      <span className={'text-labelMedium ' + css.lineWho}>{withEmoji(who)}</span>
    </div>
  )
}

function SmallCrest(p: { team: Team; back: boolean }): JSX.Element {
  const { team } = p
  return (
    <span className={css.smallCrest} style={{ opacity: p.back ? 0.5 : 1 }}>
      {team.logo !== null ? <Image src={team.logo} alt={team.name} scale="fit" className={css.smallPicture} /> : ifBlank(team.abbreviation, () => team.shortName)}
    </span>
  )
}
