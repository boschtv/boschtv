/**
 * ui/SportArt.kt: what a sport tile on the Live TV page shows when the guide has no picture: the two clubs in
 * their own colours, the drivers in front, or the sport's own design. The rules (which colours, which sport)
 * are in [SportTile]. Drawn for a tile of [WIDE_W] by [WIDE_H].
 */
import { GuideGenre } from '../core/GuideGenre'
import type { Airing } from '../data/db/Entities'
import { Circuits } from '../data/sport/Circuits'
import type { LiveSport } from '../data/sport/LiveSport'
import type { Side, Tournament } from '../data/sport/Tournament'
import { EventState, SportKind, type SportEvent, type SportKindName, type Team } from '../data/sport/Model'
import { RaceBoard } from '../data/sport/RaceBoard'
import { SportTile } from '../data/sport/SportTile'
import { Image } from '../kit/Image'
import { hm } from '../player/TimelineClock'
import { CircuitLine, DriverPhoto } from './Cameras'
import { GuideImage } from './GuideImage'
import { scoreLine, useScoreShown } from './LiveHome'
import type { DrawableName } from '../gen/icons'
import { DrawableIcon, SymIcon, type Sym } from './Sym'
import { t } from './Texts'
import css from './SportArt.module.css'

/** The sport a programme is about, for its own design; null for anything that is not sport. */
export function sportOf(a: Airing): SportKind | null {
  if (!GuideGenre.any(a.genres, GuideGenre.SPORT) || GuideGenre.any(a.genres, GuideGenre.FILM)) return null
  return SportTile.kindOf((a.categories ?? '').split('|'), a.title, a.subtitle) ?? SportKind.OTHER
}

/** A match or a session, as a picture. [picture]: the guide's own of a tournament, over the drawn one, which stays when it does not come. */
export function SportArt(p: { event: SportEvent; picture?: string | null }): JSX.Element {
  const e = p.event
  if (e.home !== null && e.away !== null) return <ClubsArt home={e.home} away={e.away} />
  const drawn = e.tournament !== null ? <TournamentArt tournament={e.tournament} /> : <RaceArt event={e} />
  if (p.picture == null) return drawn
  return (
    <>
      {drawn}
      <div className={css.art} data-testid="art-picture">
        <GuideImage url={p.picture} wide width={640} className={css.guide} contentDescription={e.title} />
        <div className={css.shade + ' ' + css.shadePicture} />
      </div>
    </>
  )
}

/** A tournament or fight night as its poster: the two who meet, large, over the sport's own design. */
function TournamentArt(p: { tournament: Tournament }): JSX.Element {
  const kind = p.tournament.kind
  const b = p.tournament.featured(Date.now())
  const one = b?.one ?? null
  const two = b?.two ?? null
  if (one === null || two === null) return <KindArt kind={kind} />
  return (
    <div className={css.art} data-testid="art-tournament" style={{ background: look(kind) }}>
      <div className={css.deeper} />
      <FieldLines kind={kind} poster />
      <div className={css.shade + ' ' + css.shadeKind} />
      <div className={css.poster}>
        <div className={css.posterNames}>
          <PosterName side={one} />
          <PosterName side={two} />
        </div>
      </div>
    </div>
  )
}

function PosterName({ side }: { side: Side }): JSX.Element {
  return (
    <div className={css.posterName}>
      {side.flag !== null ? (
        <span className={css.flagBox}>
          <Image src={side.flag} alt={side.country ?? undefined} scale="crop" className={css.flag} />
        </span>
      ) : null}
      <span className={'text-titleLarge ' + css.posterLast}>{side.last.toUpperCase()}</span>
    </div>
  )
}

/** What the event belongs to: its league or tournament; a night known by its two fighters says what kind of night it is. */
export function sportLabel(e: SportEvent): string {
  return e.tournament?.known === false ? t('fight_night') : e.leagueName
}

/**
 * A match or session as the big picture at the top of the Live TV page: the clubs' halves with their crests large,
 * a race's circuit, a sport's sign. The left of it fades into the page and carries the text, so all of it stands right.
 * [picture]: as in [SportArt].
 */
export function SportWide({ event: e, picture }: { event: SportEvent; picture?: string | null }): JSX.Element {
  if (e.home !== null && e.away !== null) {
    const [left, right] = SportTile.colours(e.home, e.away)
    return (
      <div className={css.art} data-testid="wide-clubs" style={{ background: left }}>
        {/* Leans over as on the tile, where the part you see is in the middle: two thirds along. */}
        <div className={css.wideRight} style={{ background: right, borderLeftColor: HALVES }} />
        <WideCrest team={e.home} at={53} />
        <WideCrest team={e.away} at={85} />
      </div>
    )
  }
  const kind = e.tournament?.kind ?? SportKind.MOTORSPORT
  const circuit = e.f1 !== null ? Circuits.of(e.f1.circuit, e.f1.grandPrix) : null
  return (
    <div className={css.art} data-testid="wide-kind" data-kind={kind.name} style={{ background: look(kind) }}>
      {circuit !== null ? (
        <CircuitLine circuit={circuit} width={300} height={200} line={3} colour="var(--ink-text)" className={css.wideTrack} />
      ) : (
        // Its middle where the middle of the two halves is for a match: the left is for the text.
        <div className={css.wideKind}>
          <div className={css.wideLines}>
            <FieldLines kind={kind} />
          </div>
          <SymIcon sym={signOf(kind)} filled size={200} className={css.wideSign} />
        </div>
      )}
      {picture != null ? <GuideImage url={picture} wide width={1280} className={css.guide} /> : null}
    </div>
  )
}

/** A crest of 126 dp with its middle [at] so many hundredths from the left, and once more faint behind it. */
function WideCrest({ team, at }: { team: Team; at: number }): JSX.Element {
  return (
    <>
      {team.logo !== null ? (
        <div className={css.wideFaint} style={{ left: at + '%' }}>
          <Image src={team.logo} scale="fit" className={css.wideFaintPicture} />
        </div>
      ) : null}
      <div className={css.wideCrest} style={{ left: at + '%' }}>
        {team.logo !== null ? (
          <Image src={team.logo} alt={team.name} scale="fit" className={css.wideCrestPicture} />
        ) : (
          <span className={'text-displayMedium ' + css.wideCrestName}>{team.abbreviation.trim() !== '' ? team.abbreviation : team.shortName}</span>
        )}
      </div>
    </>
  )
}

/** The line between two clubs. */
const HALVES = 'rgba(255, 255, 255, 0.35)'

/** Two halves behind what is in front, leaning over a little. [line]: a light one between them. */
export const halves = (left: string, right: string, line: boolean = true): string =>
  `linear-gradient(102deg, ${left} 0%, ${left} 49.6%, ${line ? HALVES : left} 49.7%, ${line ? HALVES : right} 50.2%, ${right} 50.3%, ${right} 100%)`

/** Each club's half in its own colour, with its crest: large, and once more faint behind it. */
function ClubsArt(p: { home: Team; away: Team }): JSX.Element {
  const { home, away } = p
  const [left, right] = SportTile.colours(home, away)
  return (
    <div className={css.art} data-testid="art-clubs" style={{ background: halves(left, right) }}>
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

/** A sport's own design: its colours, the lines of its field and its sign, for a programme without a picture. */
export function KindArt(p: { kind: SportKind }): JSX.Element {
  return (
    <div className={css.art} data-testid="art-kind" data-kind={p.kind.name} style={{ background: look(p.kind) }}>
      <div className={css.deeper} />
      <FieldLines kind={p.kind} />
      <div className={css.shade + ' ' + css.shadeKind} />
      <SymIcon sym={signOf(p.kind)} filled size={89} className={css.sign} />
    </div>
  )
}

/** One of the cards on the tile of all sports (Fan): the sport's colours, the lines of its field and its sign. */
export function SportCard(p: { kind: SportKind }): JSX.Element {
  return (
    <div className={css.card} data-kind={p.kind.name} style={{ background: look(p.kind) }}>
      <FieldLines kind={p.kind} />
      <SymIcon sym={signOf(p.kind)} filled size={34} className={css.cardSign} />
    </div>
  )
}

/** Behind those cards: the colours of the sports on them, much darker. */
export function sportsLook(kinds: readonly SportKind[]): string {
  const dark = kinds.map((k) => SportTile.look(k)[0])
  if (dark.length === 1) dark.push('#23233a')
  return `linear-gradient(rgba(8, 8, 26, 0.55), rgba(8, 8, 26, 0.55)), linear-gradient(120deg, ${dark.join(', ')})`
}

export function signOf(kind: SportKind): Sym {
  return signs[kind.name]
}

const signs: { readonly [K in SportKindName]: Sym } = {
  FOOTBALL: 'SportFootball',
  MOTORSPORT: 'SportMotor',
  TENNIS: 'SportTennis',
  DARTS: 'SportDarts',
  CYCLING: 'SportCycling',
  GOLF: 'SportGolf',
  BASKETBALL: 'SportBasketball',
  ICE_HOCKEY: 'SportIceHockey',
  HOCKEY: 'SportHockey',
  RUGBY: 'SportRugby',
  AMERICAN_FOOTBALL: 'SportGridiron',
  FIGHTING: 'SportFighting',
  WINTER: 'SportSkiing',
  ATHLETICS: 'SportRunning',
  SNOOKER: 'SportSnooker',
  OTHER: 'SportOther',
}

/** The lines of the sport's own field, track or table: thin and faint, and gone in the middle, where the sign stands. */
const fields: { readonly [K in SportKindName]: DrawableName } = {
  FOOTBALL: 'field_football',
  MOTORSPORT: 'field_motor',
  TENNIS: 'field_tennis',
  DARTS: 'field_darts',
  CYCLING: 'field_cycling',
  GOLF: 'field_golf',
  BASKETBALL: 'field_basketball',
  ICE_HOCKEY: 'field_ice_hockey',
  HOCKEY: 'field_hockey',
  RUGBY: 'field_rugby',
  AMERICAN_FOOTBALL: 'field_gridiron',
  FIGHTING: 'field_fighting',
  WINTER: 'field_skiing',
  ATHLETICS: 'field_running',
  SNOOKER: 'field_snooker',
  OTHER: 'field_other',
}

/** [fields] over the whole picture. */
export function FieldLines({ kind, poster }: { kind: SportKind; poster?: boolean }): JSX.Element {
  return <DrawableIcon name={(poster ? posters[kind.name] : undefined) ?? fields[kind.name]} crop className={css.art} />
}

/** The same lines whole, for the poster of two players: no sign stands in the middle of it. */
const posters: { readonly [K in SportKindName]?: DrawableName } = {
  DARTS: 'poster_darts',
  TENNIS: 'poster_tennis',
  FIGHTING: 'poster_fighting',
}

/**
 * The score (or kick-off) in the middle at the bottom of a [SportArt]. [clock]: with the minute, where no
 * tag above says it. [raised]: above the bar that shows how far the programme is.
 */
export function SportScore(p: { m: LiveSport.Match; clock: boolean; raised: boolean }): JSX.Element {
  const e = p.m.event
  const shown = useScoreShown(e)
  const said = e.teams ? scoreLine(p.m, shown) : e.state === EventState.PRE ? hm(e.start) : null
  // Two names fill the middle of a tournament's tile: above the bar the time goes in the corner, clear of them.
  const corner = p.raised && e.tournament !== null
  return (
    <div className={css.score + (p.raised ? ' ' + css.raised : '') + (corner ? ' ' + css.corner : '')} data-testid="art-score">
      {said !== null ? <span className={css.scoreText}>{said}</span> : null}
      {p.clock && e.state === EventState.LIVE && e.clock.trim() !== '' ? <span className={'text-labelLarge ' + css.clock}>{e.clock}</span> : null}
      {e.state === EventState.DONE ? <span className={'text-labelMedium ' + css.done}>{t('match_done')}</span> : null}
    </div>
  )
}

export function look(kind: SportKind): string {
  const [a, b] = SportTile.look(kind)
  return `linear-gradient(120deg, ${a}, ${b})`
}
