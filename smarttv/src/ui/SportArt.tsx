/**
 * ui/SportArt.kt: what a sport tile on the Live TV page shows when the guide has no picture: the two clubs in
 * their own colours, the drivers in front, or the sport's own design. The rules (which colours, which sport)
 * are in [SportTile]. Drawn for a tile of [WIDE_W] by [WIDE_H].
 */
import { GuideGenre } from '../core/GuideGenre'
import type { Airing } from '../data/db/Entities'
import { Circuits } from '../data/sport/Circuits'
import type { LiveSport } from '../data/sport/LiveSport'
import { EventState, SportKind, type SportEvent, type SportKindName, type Team } from '../data/sport/Model'
import { RaceBoard } from '../data/sport/RaceBoard'
import { SportTile } from '../data/sport/SportTile'
import { Image } from '../kit/Image'
import { hm } from '../player/TimelineClock'
import { CircuitLine, DriverPhoto } from './Cameras'
import { scoreLine } from './LiveHome'
import { SymIcon, type Sym } from './Sym'
import { t } from './Texts'
import css from './SportArt.module.css'

/** The sport a programme is about, for its own design; null for anything that is not sport. */
export function sportOf(a: Airing): SportKind | null {
  if (!GuideGenre.any(a.genres, GuideGenre.SPORT) || GuideGenre.any(a.genres, GuideGenre.FILM)) return null
  return SportTile.kindOf((a.categories ?? '').split('|'), a.title, a.subtitle) ?? SportKind.OTHER
}

/** A match or a session, as a picture. */
export function SportArt(p: { event: SportEvent }): JSX.Element {
  const e = p.event
  return e.home !== null && e.away !== null ? <ClubsArt home={e.home} away={e.away} /> : <RaceArt event={e} />
}

/** The line between two clubs. */
const HALVES = 'rgba(255, 255, 255, 0.35)'

/** Each club's half in its own colour, with its crest: large, and once more faint behind it. */
function ClubsArt(p: { home: Team; away: Team }): JSX.Element {
  const { home, away } = p
  const [left, right] = SportTile.colours(home, away)
  return (
    // The line between the halves leans over a little.
    <div className={css.art} data-testid="art-clubs" style={{ background: `linear-gradient(102deg, ${left} 0%, ${left} 49.6%, ${HALVES} 49.7%, ${HALVES} 50.2%, ${right} 50.3%, ${right} 100%)` }}>
      {home.logo !== null ? <div className={css.faint + ' ' + css.faintLeft}><Image src={home.logo} scale="fit" className={css.faintPicture} /></div> : null}
      {away.logo !== null ? <div className={css.faint + ' ' + css.faintRight}><Image src={away.logo} scale="fit" className={css.faintPicture} /></div> : null}
      <TileCrest team={home} className={css.crestLeft} />
      <TileCrest team={away} className={css.crestRight} />
      <div className={css.shade + ' ' + css.shadeClubs} />
    </div>
  )
}

/** A crest of 74 dp on a soft light patch, so a dark one stands out on a dark half too; without a crest the club's short name. */
function TileCrest(p: { team: Team; className: string }): JSX.Element {
  const { team } = p
  return (
    <div className={css.crest + ' ' + p.className}>
      {team.logo !== null ? (
        <Image src={team.logo} alt={team.name} scale="fit" className={css.crestPicture} />
      ) : (
        <span className={'text-headlineMedium ' + css.crestName}>{team.abbreviation.trim() !== '' ? team.abbreviation : team.shortName}</span>
      )}
    </div>
  )
}

/** A Formula 1 session: the first three in front of the circuit; before the start the circuit alone. */
function RaceArt(p: { event: SportEvent }): JSX.Element {
  const f = p.event.f1
  const circuit = f !== null ? Circuits.of(f.circuit, f.grandPrix) : null
  const top = f !== null ? f.top : []
  if (circuit === null && top.length === 0) return <KindArt kind={SportKind.MOTORSPORT} />
  return (
    <div className={css.art} data-testid="art-race" style={{ background: look(SportKind.MOTORSPORT) }}>
      {circuit !== null && top.length === 0 ? <CircuitLine circuit={circuit} width={150} height={86} line={2.5} colour="var(--ink-text)" className={css.track} /> : null}
      {circuit !== null && top.length > 0 ? <CircuitLine circuit={circuit} width={150} height={150} line={2.5} colour="rgba(255, 255, 255, 0.302)" className={css.trackBehind} /> : null}
      {top.length > 1 ? <DriverPhoto url={RaceBoard.photo(top[1].name)} className={css.driver + ' ' + css.second} /> : null}
      {top.length > 2 ? <DriverPhoto url={RaceBoard.photo(top[2].name)} className={css.driver + ' ' + css.third} /> : null}
      {top.length > 0 ? <DriverPhoto url={RaceBoard.photo(top[0].name)} className={css.driver + ' ' + css.first} /> : null}
      <div className={css.shade + ' ' + css.shadeRace} />
    </div>
  )
}

/** A sport's own design: its colours and its sign, for a programme without a picture. */
export function KindArt(p: { kind: SportKind }): JSX.Element {
  const sign = signs[p.kind.name]
  return (
    <div className={css.art} data-testid="art-kind" data-kind={p.kind.name} style={{ background: look(p.kind) }}>
      <span className={css.signBehind}>
        <SymIcon sym={sign} filled size={176} />
      </span>
      <span className={css.sign}>
        <SymIcon sym={sign} filled size={54} />
      </span>
      <div className={css.shade + ' ' + css.shadeKind} />
    </div>
  )
}

const signs: { readonly [K in SportKindName]: Sym } = {
  FOOTBALL: 'SportFootball',
  MOTORSPORT: 'SportMotor',
  TENNIS: 'SportTennis',
  DARTS: 'SportDarts',
  CYCLING: 'SportCycling',
  GOLF: 'SportGolf',
  BASKETBALL: 'SportBasketball',
  ICE_HOCKEY: 'SportHockey',
  HOCKEY: 'SportHockey',
  RUGBY: 'SportRugby',
  AMERICAN_FOOTBALL: 'SportGridiron',
  FIGHTING: 'SportFighting',
  WINTER: 'SportSkiing',
  ATHLETICS: 'SportRunning',
  SNOOKER: 'Trophy',
  OTHER: 'Trophy',
}

/**
 * The score (or kick-off) in the middle at the bottom of a [SportArt]. [clock]: with the minute, where no
 * tag above says it. [raised]: above the bar that shows how far the programme is.
 */
export function SportScore(p: { m: LiveSport.Match; clock: boolean; raised: boolean }): JSX.Element {
  const e = p.m.event
  const said = e.teams ? scoreLine(p.m) : e.state === EventState.PRE ? hm(e.start) : null
  return (
    <div className={css.score + (p.raised ? ' ' + css.raised : '')} data-testid="art-score">
      {said !== null ? <span className={css.scoreText}>{said}</span> : null}
      {p.clock && e.state === EventState.LIVE && e.clock.trim() !== '' ? <span className={'text-labelLarge ' + css.clock}>{e.clock}</span> : null}
      {e.state === EventState.DONE ? <span className={'text-labelMedium ' + css.done}>{t('match_done')}</span> : null}
    </div>
  )
}

function look(kind: SportKind): string {
  const [a, b] = SportTile.look(kind)
  return `linear-gradient(120deg, ${a}, ${b})`
}
