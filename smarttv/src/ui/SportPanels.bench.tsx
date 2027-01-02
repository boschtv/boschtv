/**
 * Benches of the panels behind the Live TV page's sport tiles, with the recorded data of data/sport/fixtures
 * and the demo provider's channels: nothing here calls ESPN or Wikipedia. What a bench does is written to
 * `window.__alerts`, as in Alerts.bench.tsx.
 *
 *     #bench/line-ups      a match whose line-ups are known
 *     #bench/tournament    an evening of darts (?quarters=1: the last eight, ?night=1: a fight night of the UFC,
 *                          ?night=box: a boxing night from the guide, ?night=tennis)
 *     #bench/weekend       a Grand Prix with its race on
 *     #bench/clubs         the clubs and drivers to follow
 *     #bench/sport-stats   the Stats page with every sport on it (?follow=1: following PSV; ?today=1: with matches today; ?phone=1: on the phone)
 *     #bench/sport-art     every sport's own design: as a tile, as a small sign and (?wide=darts) as the big picture;
 *                          ?fan=1: the tile of all sports
 */
import type { ReactNode } from 'react'
import type { AppContainer } from '../App'
import type { LiveChannel } from '../data/LiveChannels'
import { asObj } from '../core/Json'
import { BoxingParser } from '../data/sport/BoxingParser'
import { DartsParser } from '../data/sport/DartsParser'
import { EspnParser, onDark } from '../data/sport/EspnParser'
import { type Fight, UfcParser } from '../data/sport/Fight'
import { fixture } from '../data/sport/Fixtures'
import boxing from '../data/sport/fixtures/boxing_fury_usyk.json'
import ufcFight from '../data/sport/fixtures/ufc_fight.json'
import { Game } from '../data/sport/Game'
import quarters from '../data/sport/fixtures/quarters.txt?raw'
import worlds from '../data/sport/fixtures/worlds.txt?raw'
import { Clubs } from '../data/sport/Clubs'
import { LiveSport } from '../data/sport/LiveSport'
import { EventState, type League, Leagues, Sport, SportEvent, SportKind, Team } from '../data/sport/Model'
import { type Follow, Follows, follow } from '../data/sport/Follows'
import { RaceBoard } from '../data/sport/RaceBoard'
import { Bout, Session, Side, Stage, Tournament } from '../data/sport/Tournament'
import { MutableStateFlow } from '../kit/flow'
import { DP } from '../kit/stage'
import type { Benches } from '../workbench'
import { ClubsPanel } from './ClubsPanel'
import { LocalContainer } from './Components'
import { type ShortcutTile, SportsFan } from './LiveHome'
import { phoneFrame } from './phoneFrame'
import { MatchPanel } from './MatchStats'
import { SportStatsPage } from './SportStatsPage'
import { KindArt, signOf, SportArt, SportWide } from './SportArt'
import { SymIcon } from './Sym'
import { TournamentPanel } from './TournamentPanel'
import { WeekendPanel } from './WeekendPanel'

const log = (line: string): void => {
  const a = window.__alerts ?? (window.__alerts = { log: [] })
  a.log.push(line)
}

const HOUR = 3_600_000

/** The container with a sport part of the bench's own; the rest is the app's. */
function withSport(c: AppContainer, sport: object): AppContainer {
  const fake = Object.create(c) as AppContainer
  Object.defineProperty(fake, 'sport', { value: { fresh: async (m: LiveSport.Match) => m, stats: async () => null, faces: async () => new Map(), ...sport } })
  return fake
}

const over = (c: AppContainer, node: ReactNode): JSX.Element => <LocalContainer.Provider value={c}>{node}</LocalContainer.Provider>

/** Where the panels sit in the live player: on the right, in the middle of the height. */
const right = (node: ReactNode): JSX.Element => (
  <div style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, display: 'flex', justifyContent: 'flex-end', alignItems: 'center' }}>{node}</div>
)

/** The phone's page of the same match (`?phone=1`, in the phone's build). */
async function onPhone(c: AppContainer, m: LiveSport.Match): Promise<ReactNode> {
  if (__PLATFORM__ !== 'phone') return null
  const { SportPage } = await import('../phone/Sport')
  return phoneFrame(c, <SportPage m={m} />)
}

const versions = (chs: LiveChannel[], e: SportEvent, n: number) => chs.slice(0, n).map((ch) => new LiveSport.Version(ch, null, e.start, e.end))

const TABLES: { [code: string]: string } = { nba: 'nba', nfl: 'nfl', nhl: 'nhl', 'rugby.prem': 'rugby-prem', 'rugby.top14': 'rugby-top14' }

/** The recorded game of a league: the Six Nations has the numbers, the rugby clubs only what was scored. */
const recorded = (l: League): string => 'summary-' + (l.code === 'rugby.sixnations' ? 'rugby' : l.kind === SportKind.RUGBY ? 'rugby-club' : l.code) + '.json'

/** The recorded table of [l]; the football leagues all have the Eredivisie's. */
const tablesOf = (l: League) => EspnParser.tables(fixture((TABLES[l.code] ?? 'eredivisie') + '-table.json'))

/** What [l] played and plays, made up from the clubs of its table: one result a day back, one on now and one a day on. */
function roundOf(l: League): SportEvent[] {
  const rows = tablesOf(l)[0]?.rows ?? []
  const day = new Date()
  day.setHours(20, 0, 0, 0)
  const team = (i: number, score: number | null) => new Team(rows[i]!.teamId, rows[i]!.team, rows[i]!.shortName, rows[i]!.abbreviation, [], rows[i]!.logo, score)
  return [-9, -3, -2, -1, 0, 1, 2, 4, 8, 15].filter((_, i) => i * 2 + 1 < rows.length).map((d, i) => {
    const start = day.getTime() + d * 24 * HOUR
    const state = d < 0 ? EventState.DONE : d === 0 ? EventState.LIVE : EventState.PRE
    return new SportEvent(l.code + i, l.kind === SportKind.FOOTBALL ? Sport.SOCCER : Sport.OTHER, l.code, l.name, start, start + 2 * HOUR, state, d === 0 ? "61'" : '', team(i * 2, d > 0 ? null : 3 - (i % 3)), team(i * 2 + 1, d > 0 ? null : i % 2))
  })
}

export const benches: Benches = {
  'sport-stats': async (params, c) => {
    const now = Date.parse('2027-01-01T15:50:00Z')
    const all = EspnParser.f1(fixture('f1-abu-dhabi.json')).map((it) => it.copy({ state: EventState.PRE, start: it.start + 95 * 24 * HOUR, end: it.end + 95 * 24 * HOUR }))
    const fake = withSport(c, {
      tables: async (l: League) => tablesOf(l),
      round: async (l: League) => roundOf(l),
      matches: async (l: League) => roundOf(l),
      stats: async () => EspnParser.summary(fixture('summary-shots.json')),
      game: async (m: LiveSport.Match) => Game.read(fixture(recorded(Leagues.of(m.event.league)!)), Leagues.of(m.event.league)!.kind),
      worlds: async () => DartsParser.worlds(2027, quarters, now, now - 5 * 60_000),
      race: async () => new RaceBoard(all, EspnParser.f1Standings(fixture('f1-standings.json')), Date.now()),
      leaguesOf: async () => new Map(),
      // ?today=1: with the matches of today above it.
      todays: async () => (params.get('today') === '1' ? [Leagues.of('ned.1')!, Leagues.of('eng.1')!].map((l) => roundOf(l).find((it) => it.state === EventState.LIVE)!) : []),
      today: async () => [],
      clubs: async (follows: Follow[]) => Clubs.of(follows).map((it) => ({ ...it, leagues: [Leagues.of('ned.1')!] })),
      place: async () => ({ league: Leagues.of('ned.1')!, row: tablesOf(Leagues.of('ned.1')!)[0]!.rows[0]! }),
      season: async () => roundOf(Leagues.of('ned.1')!),
      squad: async () => EspnParser.squad(fixture('club-squad.json')),
    })
    if (params.get('follow') === '1') {
      const psv = tablesOf({ code: 'ned.1' } as League)[0]!.rows.find((it) => it.team.indexOf('PSV') >= 0)!
      const mine = [follow(1, Follows.key(SportKind.FOOTBALL, new Team(psv.teamId, psv.team, psv.shortName, psv.abbreviation, [], psv.logo, null)), psv.team, psv.logo)]
      Object.defineProperty(fake, 'follows', { value: { mine: new MutableStateFlow(mine) } })
    }
    // The phone's page, or what it leads to: ?phone=1&page=ned.1 (a league), season or darts.
    if (params.get('phone') === '1' && __PLATFORM__ === 'phone') {
      const phone = await import('../phone/SportStats')
      const to = params.get('page')
      const league = to !== null ? Leagues.of(to) : null
      if (league !== null) return phoneFrame(fake, <phone.LeaguePage league={league} group={params.get('half') !== null ? Number(params.get('half')) : null} facts={{ tables: tablesOf(league), round: roundOf(league) }} />)
      if (to === 'club') {
        const club = (await fake.sport.clubs(fake.follows.mine.value))[0]!
        return phoneFrame(fake, <phone.ClubPage club={club} facts={{ place: await fake.sport.place(club), season: await fake.sport.season(club) }} />)
      }
      if (to === 'season') return phoneFrame(fake, <phone.SeasonPage board={await fake.sport.race()} part="DRIVERS" />)
      const tour = (await fake.sport.worlds())!
      if (to === 'darts') return phoneFrame(fake, <phone.DartsPage tour={tour} players={tour.sessions[0]!.bouts.find((it) => it.sides.length === 2)!.sides.map((it) => it.name)} />)
      return phoneFrame(fake, <phone.SportStatsPage />)
    }
    return over(fake, <SportStatsPage onBack={() => log('back')} />)
  },

  'line-ups': async (params, c) => {
    const chs = (await c.live.snapshot()).all
    const now = Date.now()
    const team = (id: string, name: string, score: number) => new Team(id, name, name, name.slice(0, 3).toUpperCase(), [], 'https://a.espncdn.com/i/teamlogos/soccer/500/' + id + '.png', score)
    const e = new SportEvent('lineups', Sport.SOCCER, 'ned.2', 'Keuken Kampioen Divisie', now - 70 * 60_000, now + 40 * 60_000, EventState.LIVE, "61'", team('3735', 'Almere City', 1), team('156', 'Willem II', 1))
    const stats = EspnParser.summary(fixture('summary-lineups.json'))
    if (params.get('phone') === '1') return onPhone(withSport(c, { stats: async () => stats }), new LiveSport.Match(e, versions(chs, e, 1)))
    return over(withSport(c, { stats: async () => stats }), right(<MatchPanel match={new LiveSport.Match(e, versions(chs, e, 1))} />))
  },

  football: async (params, c) => {
    const chs = (await c.live.snapshot()).all
    const live = params.get('live') === '1'
    const start = Date.now() - (live ? 80 * 60_000 : 26 * 3_600_000)
    const team = (id: string, name: string, color: string, score: number) => new Team(id, name, name, name.slice(0, 3).toUpperCase(), [], 'https://a.espncdn.com/i/teamlogos/soccer/500/' + id + '.png', score, color)
    const stats = EspnParser.summary(fixture('summary-shots.json'))!
    const home = stats.homeLineUp
    const away = stats.awayLineUp
    const e = new SportEvent('shots', Sport.SOCCER, 'ned.1', 'Eredivisie', start, start + 110 * 60_000, live ? EventState.LIVE : EventState.DONE, live ? "78'" : '', team(home?.teamId ?? '142', 'Feyenoord', 'e6001a', 1), team(away?.teamId ?? '152', 'FC Twente', 'e2001a', 4))
    // The numbers after the place in the league, as they come in on a TV.
    const late = async (it: typeof stats) => (params.get('late') === '1' ? new Promise<typeof stats>((done) => setTimeout(() => done(it), 700)) : it)
    const replay = params.get('replay') === '1' ? () => log('replay') : null
    const sport = withSport(c, { stats: async () => late(stats), tables: async (l: League) => tablesOf(l) })
    if (params.get('phone') === '1') return onPhone(sport, new LiveSport.Match(e, versions(chs, e, 1)))
    return over(sport, right(<MatchPanel match={new LiveSport.Match(e, versions(chs, e, 1))} replay={replay} />))
  },

  // ?of=nba, nfl, nhl, rugby.sixnations or rugby.prem; ?before=1: it has yet to begin; ?live=1: it is on.
  game: async (params, c) => {
    const chs = (await c.live.snapshot()).all
    const league = Leagues.of(params.get('of') ?? 'nba')!
    const before = params.get('before') === '1'
    const live = params.get('live') === '1'
    const start = Date.now() + (before ? 2 : live ? -2 : -26) * HOUR
    const team = (name: string, code: string, color: string, score: number) =>
      new Team(code, name, name, code.toUpperCase(), [], `https://a.espncdn.com/i/teamlogos/${league.code}/500-dark/scoreboard/${code}.png`, before ? null : score, color)
    const rugby = (id: string, name: string, code: string, color: string, score: number) =>
      new Team(id, name, name, code, [], onDark(`https://a.espncdn.com/i/teamlogos/rugby/teams/500/${id}.png`), before ? null : score, color || null)
    const sides: { [code: string]: [Team, Team] } = {
      nba: [team('Pistons', 'det', '1d428a', 115), team('Pelicans', 'no', '0a2240', 97)],
      nfl: [team('Falcons', 'atl', 'a71930', 9), team('Buccaneers', 'tb', 'bd1c36', 26)],
      'rugby.sixnations': [rugby('3', 'Ireland', 'IRE', '009900', 43), rugby('2', 'Scotland', 'SCO', '003366', 21)],
      'rugby.prem': [rugby('25900', 'Gloucester Rugby', 'GLO', 'ff0000', 34), rugby('25899', 'Bristol Rugby', 'BRI', '', 5)],
      nhl: [team('Islanders', 'nyi', '00529b', 2), team('Capitals', 'wsh', 'd71830', 4)],
    }
    const [home, away] = sides[league.code]!
    const e = new SportEvent('game', Sport.OTHER, league.code, league.name, start, start + 150 * 60_000, before ? EventState.PRE : live ? EventState.LIVE : EventState.DONE, live ? (league.kind === SportKind.RUGBY ? "61'" : '4:12 - 3rd') : '', home, away)
    const all = Game.read(fixture(before && league.kind === SportKind.RUGBY ? 'summary-rugby-before.json' : recorded(league)), league.kind)!
    const stats = before ? { ...all, home: { ...all.home, numbers: {}, periods: [], tables: [] }, away: { ...all.away, numbers: {}, periods: [], tables: [] }, chance: [], best: [], scores: [] } : all
    const sport = withSport(c, { game: async () => stats, fresh: async (m: LiveSport.Match) => m })
    if (params.get('phone') === '1') return onPhone(sport, new LiveSport.Match(e, versions(chs, e, 1)))
    return over(sport, right(<MatchPanel match={new LiveSport.Match(e, versions(chs, e, 1))} />))
  },

  tournament: async (params, c) => {
    const chs = (await c.live.snapshot()).all
    let e: SportEvent
    let sport: object = {}
    if (params.get('night') === 'box') {
      const at = Date.parse('2024-05-18T18:00:00Z')
      const tour = new Tournament('fight.fury usyk', 'Boxing: Fury vs. Usyk', SportKind.FIGHTING, null, ['fury usyk'], [new Session(at, at + 4 * HOUR, [])])
      e = tour.event(at + HOUR)!
      const known = BoxingParser.night(asObj(boxing)!, tour)!
      const last = known.tour.sessions[0]!.bouts.slice(-1)[0]!
      sport = { night: async () => known.tour, fight: async (_: Tournament, b: Bout) => (b.id === last.id ? known.main : null) }
    } else if (params.get('night') === 'tennis') {
      const cup = EspnParser.tennis(fixture('tennis.json'))[0]
      e = cup.event(cup.sessions.filter((it) => it.bouts.some((b) => b.sides.some((w) => w.tiebreaks.some((n) => n !== null))))[0].start + HOUR)!
      sport = { night: async () => cup }
    } else if (params.get('night') === '1') {
      const night = EspnParser.ufc(fixture('ufc.json'))[0]
      e = night.event(night.sessions[0].start + HOUR)!
      const one = { nickname: 'Do Bronxs', record: null, age: 37, height: 178, reach: 188, weight: 70.5, stance: 'ORTHODOX', photo: 'https://a.espncdn.com/i/headshots/mma/players/full/2504169.png' }
      const two = { nickname: null, record: null, age: 31, height: 180, reach: 184, weight: 70.3, stance: 'SOUTHPAW', photo: 'https://a.espncdn.com/i/headshots/mma/players/full/4881999.png' }
      const numbers = UfcParser.numbers(asObj(ufcFight.statistics)!)!
      const fight = { one, two, end: UfcParser.end(asObj(ufcFight.status)!), numbers: [numbers, { ...numbers, strikes: [71, 190], head: 30, control: 192, takedowns: [2, 5] }], titles: [] } as unknown as Fight
      sport = { night: async (t: Tournament) => t, fight: async () => fight }
    } else if (params.get('quarters') === '1') {
      const now = Date.parse('2027-01-01T15:50:00Z')
      e = DartsParser.worlds(2027, quarters, now, now - 5 * 60_000)!.event(now)!
    } else {
      const now = Date.parse('2026-12-11T20:00:00Z')
      e = DartsParser.worlds(2027, worlds, now)!.event(now)!
    }
    const m = new LiveSport.Match(e, versions(chs, e, 2))
    if (params.get('phone') === '1') return onPhone(withSport(c, sport), m)
    return over(withSport(c, sport), right(<TournamentPanel m={m} channels onPick={(v) => log('watch ' + v.channel.name)} />))
  },

  weekend: async (params, c) => {
    const snap = await c.live.snapshot()
    const now = Date.now()
    const all = EspnParser.f1(fixture('f1-abu-dhabi.json'))
    const race = all[all.length - 1].copy({ state: EventState.LIVE, start: now - HOUR, end: now + HOUR })
    const board = new RaceBoard(all.slice(0, -1).concat(race), EspnParser.f1Standings(fixture('f1-standings.json')), now)
    const chs = [snap.of(2101) ?? snap.all[0]].concat(snap.all.filter((it) => it.archive).slice(0, 1))
    const earlier = all.slice(3, 4).map((it) => new LiveSport.Match(it, versions(chs.slice(-1), it, 1)))
    const m = new LiveSport.Match(race, versions(chs, race, 2), earlier)
    if (params.get('phone') === '1') return onPhone(withSport(c, { race: async () => board }), m)
    return over(
      withSport(c, { race: async () => board }),
      <WeekendPanel
        m={m}
        onDone={() => log('done')}
        onWatch={(v) => log('watch ' + v.channel.name)}
        onCamera={(ch) => log('camera ' + ch.name)}
        onReplay={(v) => log('replay ' + v.channel.name)}
      />,
    )
  },

  'sport-art': async (params) => {
    const wide = SportKind.entries.find((k) => k.name.toLowerCase() === params.get('wide'))
    if (wide) {
      const night = new Tournament('x', 'x', wide, null, [], [])
      return <div style={{ position: 'absolute', left: 0, top: 0, width: 1920, height: 760 }}><SportWide event={new SportEvent('x', Sport.TOURNAMENT, 'x', 'x', 0, 0, EventState.PRE, '', null, null, null, night)} /></div>
    }
    if (params.get('posters')) {
      const names: [SportKind, string, string][] = [[SportKind.DARTS, 'Luke Littler', 'Rob Cross'], [SportKind.TENNIS, 'Carlos Alcaraz', 'Jannik Sinner'], [SportKind.FIGHTING, 'Islam Makhachev', 'Ilia Topuria']]
      return (
        <div style={{ position: 'absolute', left: 40, top: 30, width: 1860 }}>
          {names.map(([kind, one, two]) => {
            const bout = new Bout('b', Stage.FINAL, 1, Date.now(), EventState.LIVE, new Side(one), new Side(two))
            const t = new Tournament('x', 'x', kind, null, [], [new Session(Date.now(), Date.now() + 3_600_000, [bout])])
            return (
              <div key={kind.name} style={{ position: 'relative', display: 'inline-block', width: 236 * DP, height: 133 * DP, margin: 12, borderRadius: 14 * DP, overflow: 'hidden' }}>
                <SportArt event={new SportEvent('x', Sport.TOURNAMENT, 'x', 'x', 0, 0, EventState.LIVE, '', null, null, null, t)} picture={null} />
              </div>
            )
          })}
        </div>
      )
    }
    if (params.get('fan')) {
      const fans = [0, 3, 6, 9, 12, 15].map((i) => SportKind.entries.slice(i, i + 3)).concat([[SportKind.DARTS, SportKind.FOOTBALL]])
      return (
        <div style={{ position: 'absolute', left: 40, top: 30, width: 1860 }}>
          {fans.map((kinds, i) => (
            <div key={i} data-testid="sports-fan" style={{ display: 'inline-block', width: 236 * DP, height: 133 * DP, margin: 12, borderRadius: 14 * DP, overflow: 'hidden' }}>
              <SportsFan item={{ kinds, count: i } as unknown as ShortcutTile} />
            </div>
          ))}
        </div>
      )
    }
    return (
      <div style={{ position: 'absolute', left: 40, top: 30, width: 1860 }}>
        {SportKind.entries.map((k) => (
          <div key={k.name} data-kind={k.name} style={{ position: 'relative', display: 'inline-block', width: 440, height: 248, marginRight: 20, marginBottom: 16, borderRadius: 20, overflow: 'hidden' }}>
            <KindArt kind={k} />
            <SymIcon sym={signOf(k)} size={40} style={{ position: 'absolute', left: 16, bottom: 12 }} />
            <SymIcon sym={signOf(k)} size={26} style={{ position: 'absolute', left: 108, bottom: 18 }} />
          </div>
        ))}
      </div>
    )
  },

  clubs: async (_, c) => {
    const names = ['Ajax', 'AZ Alkmaar', 'FC Den Bosch', 'Feyenoord', 'PSV Eindhoven']
    const board = new RaceBoard([], EspnParser.f1Standings(fixture('f1-standings.json')), Date.now())
    const teams = names.map((name, i) => new Team(String(9000 + i), name, name, name.slice(0, 3).toUpperCase(), [], null, null))
    return over(withSport(c, { race: async () => board, teams: async () => teams }), <ClubsPanel onDone={() => log('done')} />)
  },
}
