/** ui/SportStatsPage.kt: the Stats page of Live TV. */
import { createContext, useContext, useRef, useState, type ReactNode } from 'react'
import { RaceTeam } from '../core/Cameras'
import { Follows } from '../data/sport/Follows'
import { LiveSport } from '../data/sport/LiveSport'
import { EventState, Leagues, SessionKind, SportKind, type League, type SportEvent, type TableGroup, type TableRow } from '../data/sport/Model'
import type { RaceBoard } from '../data/sport/RaceBoard'
import { StatsLeagues } from '../data/sport/StatsLeagues'
import type { Bout, Face, Side, Tournament } from '../data/sport/Tournament'
import { coerceIn, sortedBy, takeLast } from '../kit/collections'
import { useBackHandler } from '../kit/focus/back'
import { Cancel, type FocusRequester } from '../kit/focus/engine'
import { FocusGroup, focusRestorerAroundList, useFocusRequester } from '../kit/focus/react'
import { useFlow, useLaunched, useProduce, useScope } from '../kit/hooks'
import { Image } from '../kit/Image'
import { LazyColumn, LazyRow } from '../kit/lazy/LazyList'
import { Lines } from '../kit/Lines'
import { dayName, dayNumber, hm } from '../player/TimelineClock'
import { DriverDot, teamColour } from './Cameras'
import { nameOf } from './ClubsPanel'
import { CALM_TILE, CALM_TILE_HI, ChoiceRow, CORNER, EDGE, floatingPanel, floatingPanelFocus, solidPanel, PanelHeader, PanelSection, Tile, useContainer, WithPivot } from './Components'
import { ROW_PAD_BOTTOM, ROW_PAD_TOP, ROW_TITLE_H } from './components/Rows'
import { LeaguePanel } from './LeaguePanel'
import { useScoreShown } from './LiveHome'
import { LeagueLogo } from './Moments'
import { PanelOver } from './Notifications'
import { SeasonPanel, type RacePart } from './SeasonPanel'
import { SymIcon } from './Sym'
import { Texts, t } from './Texts'
import { stageName, startText, TournamentPanel } from './TournamentPanel'
import css from './SportStatsPage.module.css'

/** What a league shows: its tables (none for a cup) and the round it plays now or next. */
export interface LeagueFacts {
  readonly tables: TableGroup[]
  readonly round: SportEvent[]
}

/** What is open over the page. */
type Opened =
  | { readonly kind: 'league'; readonly league: League; readonly group: number | null }
  | { readonly kind: 'choosing'; readonly sport: SportKind }
  /** The match of these two, by name. */
  | { readonly kind: 'darts'; readonly players: string[] }
  | { readonly kind: 'race'; readonly part: RacePart }

const CARD_H = 159
const WAIT = 2_500

/** Above the title of the row at the top. */
const ROW_TOP = 6
/** Room above and below the cards for the ring of the one the remote is on: a row cuts off what sticks out. */
const RING = 6

/** The sports with something to show, in the order of the page. */
const SHOWN: readonly SportKind[] = [SportKind.DARTS, SportKind.FOOTBALL, SportKind.MOTORSPORT].concat(StatsLeagues.SPORTS.slice(1))

/** The requesters a card answers to, by its key and whether it is the first of its row. */
type Place = (key: string, first: boolean) => FocusRequester[]

/** The Stats page of Live TV: a row per sport with its leagues, and everything about one behind OK. */
export function SportStatsPage(p: { onBack: () => void }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const follows = useFlow(c.follows.mine)
  const switched = useFlow(c.statsLeagues.mine)
  const [facts, setFacts] = useState<ReadonlyMap<string, LeagueFacts>>(new Map<string, LeagueFacts>())
  const [worlds, setWorlds] = useState<Tournament | null>(null)
  const [board, setBoard] = useState<RaceBoard | null>(null)
  const [clubs, setClubs] = useState<ReadonlyMap<SportKind, Map<string, string>>>(new Map<SportKind, Map<string, string>>())
  const [home, setHome] = useState('')
  const [ready, setReady] = useState(false)
  // The rows go by these: known first, for no row to appear above the one the remote is on. A slow line does not hold the page up.
  useLaunched(
    async (s) => {
      setHome((await s.guard(c.prefs.contentNow())).home.iso.split('-')[0]!)
      const asked = Promise.all([
        c.sport.worlds().then((it) => s.active && setWorlds(it)),
        Promise.all(StatsLeagues.SPORTS.map(async (k): Promise<[SportKind, Map<string, string>]> => [k, await c.sport.leaguesOf(k, follows)])).then((it) => s.active && setClubs(new Map(it))),
      ])
      await s.guard(Promise.race([asked, s.delay(WAIT)])) // what answers later still comes in
      setReady(true)
    },
    [follows],
  )
  useLaunched(async (s) => setBoard(await s.guard(c.sport.race())), [])
  const chosen = Follows.sports(follows)
  const mine = SHOWN.filter((it) => chosen.has(it))
  const picked = mine.length > 0 ? mine : SHOWN
  const own: ReadonlySet<string> = new Set(follows.map((it) => it.key))
  const leagues = (k: SportKind): League[] => {
    const starts = StatsLeagues.starts(k, follows, Array.from((clubs.get(k) ?? new Map<string, string>()).keys()), home)
    return StatsLeagues.of(k).filter((it) => switched.get(it.code) ?? starts.indexOf(it.code) >= 0)
  }
  const shown = ready ? ([] as League[]).concat(...picked.filter((it) => StatsLeagues.SPORTS.indexOf(it) >= 0).map(leagues)) : []
  const asked = useRef(new Set<string>())
  useLaunched(
    async () => {
      shown.forEach((l) => {
        if (asked.current.has(l.code)) return
        asked.current.add(l.code)
        scope.launch(async (s) => {
          const [tables, round] = await s.guard(Promise.all([c.sport.tables(l), c.sport.round(l)]))
          setFacts((old) => new Map(old).set(l.code, { tables, round }))
        })
      })
    },
    [shown.map((it) => it.code).join()],
  )

  const [opened, setOpened] = useState<Opened | null>(null)
  const first = useFocusRequester()
  // The tile that opened what lies over the page: closed, the remote goes back to it.
  const back = useFocusRequester()
  const [from, setFrom] = useState<string | null>(null)
  const open = (key: string, what: Opened) => {
    setFrom(key)
    setOpened(what)
  }
  const close = () => setOpened(null)
  useLaunched(
    async (s) => {
      if (!ready) return
      await s.delay(80)
      first.requestFocus()
    },
    [ready],
  )
  const wasOpen = useRef(false)
  useLaunched(
    async (s) => {
      if (opened !== null) {
        wasOpen.current = true
        return
      }
      if (!wasOpen.current) return
      wasOpen.current = false
      await s.delay(60)
      back.requestFocus()
      setFrom(null)
    },
    [opened],
  )
  useBackHandler(opened === null, p.onBack)

  const rows = ready ? picked.filter((it) => it !== SportKind.DARTS || (worlds !== null && pairs(worlds).length > 0)) : []
  const row = (i: number): ReactNode => {
    const k = rows[i]!
    const place: Place = (key, isFirst) => (i === 0 && isFirst ? [first] : []).concat(key === from ? [back] : [])
    if (k === SportKind.DARTS) {
      return (
        <StatsRow title={t(nameOf(k))}>
          <DartsCard t={worlds!} place={place} onOpen={(key, b) => worlds!.event(Date.now()) !== null && open(key, { kind: 'darts', players: b.sides.map((it) => it.name) })} />
        </StatsRow>
      )
    }
    if (k === SportKind.MOTORSPORT) {
      return (
        <StatsRow title={Leagues.f1.name}>
          <RaceCards board={board} place={place} onOpen={(key, part) => board !== null && open(key, { kind: 'race', part })} />
        </StatsRow>
      )
    }
    return (
      <StatsRow title={t(nameOf(k))}>
        <LeagueCards
          kind={k}
          leagues={leagues(k)}
          facts={facts}
          mine={own}
          place={place}
          onOpen={(key, league, group) => open(key, { kind: 'league', league, group })}
          onChoose={(key) => open(key, { kind: 'choosing', sport: k })}
        />
      </StatsRow>
    )
  }
  const darts = opened?.kind === 'darts' ? worlds?.event(Date.now()) ?? null : null
  const players = opened?.kind === 'darts' ? opened.players : []
  return (
    <>
      <FocusGroup className={css.page} focus={opened !== null ? { enter: () => Cancel } : { enter: () => (from !== null ? back : undefined), exit: () => Cancel }} data-testid="sport-stats">
        <div className={'text-headlineMedium ' + css.title}>{t('sport_stats')}</div>
        {ready ? (
          <BackTo.Provider value={from !== null ? back : null}>
            <WithPivot pivot={ROW_TOP + ROW_TITLE_H + ROW_PAD_TOP}>
              {/* Below the last row just enough for it and the one before it to fill the page. */}
              <LazyColumn
                className={css.rows}
                count={rows.length}
                itemKey={(i) => rows[i]!.name}
                itemSize={(i) => ROW_TITLE_H + ROW_PAD_TOP + (rows[i] === SportKind.DARTS ? CARD_H + 1 : CARD_H) + ROW_PAD_BOTTOM}
                contentPadding={{ top: ROW_TOP, bottom: 62 }}
              >
                {row}
              </LazyColumn>
            </WithPivot>
          </BackTo.Provider>
        ) : null}
      </FocusGroup>
      {opened?.kind === 'league' ? <LeaguePanel league={opened.league} facts={facts.get(opened.league.code) ?? null} group={opened.group} mine={own} onDone={close} /> : null}
      {opened?.kind === 'choosing' ? (
        <ChooseLeagues kind={opened.sport} on={new Set(leagues(opened.sport).map((it) => it.code))} clubs={clubs.get(opened.sport) ?? new Map<string, string>()} onDone={close} />
      ) : null}
      {darts !== null ? <PanelOver onDone={close}><TournamentPanel m={new LiveSport.Match(darts, [])} channels={false} players={players} solid /></PanelOver> : null}
      {opened?.kind === 'race' && board !== null ? <SeasonPanel first={board} part={opened.part} onDone={close} /> : null}
    </>
  )
}

function StatsRow(p: { title: string; children: ReactNode }): JSX.Element {
  return (
    <div className={css.row}>
      <div className={css.rowTitle}><div className={'text-titleLarge ' + css.rowTitleText}>{p.title}</div></div>
      <div className={css.rowCards}>{p.children}</div>
    </div>
  )
}

/** A card of the page: the colour of its league, running into the night of the app. */
function StatsCard(p: { colour: string; onClick: () => void; focus: FocusRequester[]; id: string; children: ReactNode }): JSX.Element {
  return (
    <Tile onClick={p.onClick} focus={{ requester: p.focus }} scale={1} ring={false} color="transparent" focusedColor="transparent" focusRing={CORNER} className={css.card} testId={'stats-' + p.id}>
      <div className={css.cardIn} style={{ background: `linear-gradient(124.3deg, ${p.colour}, #12123a 62%)` }}>{p.children}</div>
      <div className={css.edge} />
    </Tile>
  )
}

interface CardItem {
  readonly key: string
  readonly size: number
  /** [focus]: for the first card, where a move in from another row goes. */
  readonly node: (focus: FocusRequester[]) => ReactNode
}

/** The tile the remote goes back to while a panel closes: a row then lets it through instead of sending it to its first tile. */
const BackTo = createContext<FocusRequester | null>(null)

/** The cards of a sport, side by side. Coming in from another row goes to the first one. */
function CardRow(p: { items: CardItem[] }): JSX.Element {
  const inner = useFocusRequester()
  const backTo = useContext(BackTo)
  const { items } = p
  return (
    <WithPivot pivot={EDGE}>
      <LazyRow
        className={css.cards}
        count={items.length}
        itemKey={(i) => items[i]!.key}
        itemSize={(i) => items[i]!.size}
        spacing={12}
        contentPadding={{ start: EDGE, end: EDGE, top: RING, bottom: RING }}
        focus={focusRestorerAroundList(backTo ?? inner)}
      >
        {(i) => items[i]!.node(i === 0 ? [inner] : [])}
      </LazyRow>
    </WithPivot>
  )
}

function LeagueCards(p: {
  kind: SportKind
  leagues: League[]
  facts: ReadonlyMap<string, LeagueFacts>
  mine: ReadonlySet<string>
  place: Place
  onOpen: (key: string, league: League, group: number | null) => void
  onChoose: (key: string) => void
}): JSX.Element {
  const all = StatsLeagues.of(p.kind)
  const items: CardItem[] = []
  const card = (l: League, group: number | null) => {
    const key = l.code + (group !== null && group > 0 ? group : '')
    const isFirst = items.length === 0
    items.push({
      key,
      size: 233,
      node: (focus) => (
        <StatsCard colour={colourOf(l)} onClick={() => p.onOpen(key, l, group)} focus={focus.concat(p.place(key, isFirst))} id={key}>
          <LeagueCard league={l} facts={p.facts.get(l.code) ?? null} group={group} mine={p.mine} />
        </StatsCard>
      ),
    })
  }
  // The halves of an American league are a card each: they have a table of their own.
  p.leagues.forEach((l) => {
    if (p.facts.get(l.code)?.tables.length === 2) [0, 1].forEach((it) => card(l, it))
    else card(l, null)
  })
  if (all.length > 1) {
    const key = 'choose ' + p.kind.name
    const isFirst = items.length === 0
    items.push({
      key,
      size: 129,
      node: (focus) => (
        <Tile onClick={() => p.onChoose(key)} focus={{ requester: focus.concat(p.place(key, isFirst)) }} scale={1} ring={false} color={CALM_TILE} focusedColor={CALM_TILE_HI} focusRing={CORNER} className={css.choose} testId={'stats-' + key.replace(' ', '-')}>
          <div className={css.chooseIn}>
            <SymIcon sym="List" size={22} style={{ color: 'var(--ink-soft)' }} />
            <Lines max={2} className={css.chooseName}>{t('sport_stats_choose')}</Lines>
            <div className={css.chooseCount}>{t('sport_stats_n_on', p.leagues.length, all.length)}</div>
          </div>
        </Tile>
      ),
    })
  }
  return <CardRow items={items} />
}

const isMine = (l: League, r: TableRow, mine: ReadonlySet<string>): boolean => mine.has(l.kind.name + ':' + r.teamId)

function LeagueCard(p: { league: League; facts: LeagueFacts | null; group: number | null; mine: ReadonlySet<string> }): JSX.Element {
  const { league: l, facts, group, mine } = p
  const tables = facts?.tables ?? []
  const table = (group !== null ? tables[group] : tables.find((g) => g.rows.some((it) => isMine(l, it, mine))) ?? tables[0]) ?? null
  const coming = table !== null && facts !== null && !wonLost(l.kind) ? next(facts.round, l, mine) : null
  return (
    <>
      <div className={css.head}>
        <LeagueLogo league={l} size={24} />
        {/* "NBA East": a half by its short name. */}
        <div className={css.name}>{table !== null && group !== null ? l.name + ' ' + table.short : l.name}</div>
      </div>
      {facts === null ? null : table !== null ? (
        top(table.rows, l, mine).map((r) => <TableLine key={r.rank + r.team} rank={r.rank} logo={r.logo} name={r.shortName} figure={figure(l.kind, r)} mine={isMine(l, r, mine)} />)
      ) : facts.round.length > 0 ? (
        facts.round.slice(0, 3).map((e) => <EventLine key={e.id} e={e} />)
      ) : (
        <Lines max={3} className={css.nothing}>{t('sport_stats_nothing')}</Lines>
      )}
      <div className={css.room} />
      {table === null ? null : wonLost(l.kind) ? <CardFoot text={t('sport_stats_won_lost')} /> : coming !== null ? (
        <CardFoot text={t('sport_stats_next', coming.home!.shortName + ' – ' + coming.away!.shortName)} end={' · ' + whenOf(coming.start)} />
      ) : null}
    </>
  )
}

/** [end] stays when [text] is too long. */
function CardFoot(p: { text: string; end?: string }): JSX.Element {
  return (
    <div className={css.foot}>
      <div className={css.footText}>{p.text}</div>
      {p.end !== undefined ? <div className={css.footEnd}>{p.end}</div> : null}
    </div>
  )
}

/** The first three, with a followed club further down in place of the third. */
function top(rows: TableRow[], l: League, mine: ReadonlySet<string>): TableRow[] {
  const three = rows.slice(0, 3)
  const own = rows.slice(3).find((it) => isMine(l, it, mine))
  return own === undefined || three.some((it) => isMine(l, it, mine)) ? three : rows.slice(0, 2).concat(own)
}

/** The match to come: that of a followed club when there is one. */
function next(round: SportEvent[], l: League, mine: ReadonlySet<string>): SportEvent | null {
  const coming = sortedBy(round.filter((it) => it.state === EventState.PRE && it.home !== null && it.away !== null), (it) => it.start)
  return coming.find((e) => mine.has(Follows.key(l.kind, e.home!)) || mine.has(Follows.key(l.kind, e.away!))) ?? coming[0] ?? null
}

/** Basketball and American football are told by matches won and lost, not by points. */
const wonLost = (k: SportKind): boolean => k === SportKind.BASKETBALL || k === SportKind.AMERICAN_FOOTBALL

const figure = (k: SportKind, r: TableRow): string => (wonLost(k) ? `${r.won}–${r.lost}` : String(r.points))

function TableLine(p: { rank: number; logo?: string | null; name: string; figure: string; mine?: boolean; children?: ReactNode }): JSX.Element {
  return (
    <div className={css.line}>
      <div className={css.rank}>{p.rank}</div>
      {p.children ?? <Image src={p.logo ?? null} scale="fit" className={css.logo} fallback={<div className={css.logo} />} />}
      <div className={css.team + (p.mine === true ? ' ' + css.mine : '')}>{p.name}</div>
      <div className={css.figure}>{p.figure}</div>
    </div>
  )
}

/** A match of a cup, which has no table. */
function EventLine(p: { e: SportEvent }): JSX.Element {
  const { e } = p
  const seen = useScoreShown(e)
  // "2 – 1" once it may be seen, "Full time" when it may not; before the start the day.
  const said = e.state === EventState.PRE ? whenOf(e.start) : seen ? `${e.home?.score ?? 0} – ${e.away?.score ?? 0}` : e.state === EventState.LIVE ? t('live_badge') : t('match_done')
  return (
    <div className={css.line}>
      <div className={css.sides}>{(e.home?.shortName ?? '') + ' – ' + (e.away?.shortName ?? '')}</div>
      <div className={css.said}>{said}</div>
    </div>
  )
}

/** When on a card, which has room for little: the time for today, the day for later. */
const whenOf = (ms: number): string => (dayNumber(ms) === dayNumber(Date.now()) ? hm(ms) : dayName(ms))

const COLOURS: { [code: string]: string } = {
  'ned.1': '#3b1a52',
  'ned.2': '#4a2a14',
  'ned.cup': '#5a2a10',
  'eng.1': '#3a1550',
  'esp.1': '#52201e',
  'ger.1': '#521420',
  'ita.1': '#12405e',
  'fra.1': '#1c3a4a',
  'uefa.champions': '#16306e',
  'uefa.europa': '#5a3210',
  'uefa.europa.conf': '#12482e',
  'uefa.nations': '#1e3a5e',
  f1: '#4a1420',
  nba: '#1b2f63',
  nfl: '#14294e',
  nhl: '#2a3440',
}

/** The colour a league is known by. */
export function colourOf(l: League): string {
  return COLOURS[l.code] ?? '#173f34'
}

// Darts

/** Its matches with both players known, in the order they are played. */
const pairs = (tour: Tournament): Bout[] =>
  sortedBy(([] as Bout[]).concat(...tour.sessions.map((it) => it.bouts)).filter((it) => it.one !== null && it.two !== null), (it) => it.start)

/** The world championship across the page: the matches around now, with the players. Each is a button; coming in goes to the one played now or next. */
function DartsCard(p: { t: Tournament; place: Place; onOpen: (key: string, b: Bout) => void }): JSX.Element {
  const c = useContainer()
  const tour = p.t
  const all = pairs(tour)
  const at = all.findIndex((it) => it.state !== EventState.DONE)
  const skip = coerceIn(at - 2, 0, Math.max(all.length - 4, 0))
  const shown = at < 0 ? takeLast(all, 4) : all.slice(skip, skip + 4)
  const names = ([] as string[]).concat(...shown.map((b) => b.sides.map((it) => it.name)))
  const faces = useProduce<Map<string, Face>>(new Map<string, Face>(), async (s, set) => set(await s.guard(c.sport.faces(names))), [names.join('|')])
  const b = all[at]
  const inner = useFocusRequester()
  const backTo = useContext(BackTo)
  const start = b ?? shown[shown.length - 1]
  return (
    <div className={css.darts} data-scrolls-whole="" data-testid="stats-darts">
      <div className={css.dartsIn}>
        <div className={css.dartsHead}>
          <div className={css.dartsName}>{tour.name}</div>
          {b !== undefined ? <div className={css.dartsWhen}>{stageName(b) + ' · ' + (b.state === EventState.LIVE ? t('live_badge') : startText(tour, b))}</div> : null}
        </div>
        <FocusGroup className={css.bouts} focus={focusRestorerAroundList(backTo ?? inner)}>
          {shown.map((it) => {
            const key = 'darts ' + it.id
            return (
              <Tile key={it.id} onClick={() => p.onOpen(key, it)} focus={{ requester: (it === start ? [inner] : []).concat(p.place(key, it === start)) }} shape={10} scale={1} ring={false} color="rgba(0, 0, 0, 0.24)" focusedColor="rgba(0, 0, 0, 0.4)" focusRing={10} className={css.boutTile} testId="stats-bout">
                <BoutBox b={it} t={tour} faces={faces} />
              </Tile>
            )
          })}
        </FocusGroup>
      </div>
      <div className={css.edge} />
    </div>
  )
}

function BoutBox(p: { b: Bout; t: Tournament; faces: ReadonlyMap<string, Face> }): JSX.Element {
  const { b, faces } = p
  const one = b.one!
  const two = b.two!
  const done = b.state === EventState.DONE
  return (
    <div className={css.bout}>
      <Thrower side={one} face={faces.get(one.name)} lost={done && two.winner} />
      <div className={css.between}>
        <div className={css.sets}>{b.state === EventState.PRE ? t('versus') : `${one.score ?? 0} – ${two.score ?? 0}`}</div>
        <Lines max={2} className={css.state}>{b.state === EventState.PRE ? startText(p.t, b) : done ? t('match_done') : t('live_badge')}</Lines>
      </div>
      <Thrower side={two} face={faces.get(two.name)} lost={done && one.winner} />
    </div>
  )
}

function Thrower(p: { side: Side; face: Face | undefined; lost: boolean }): JSX.Element {
  return (
    <div className={css.thrower + (p.lost ? ' ' + css.lost : '')}>
      <div className={css.face}>
        {p.face !== undefined ? <Image src={p.face.url} scale="crop" position="50% 12%" className={css.photo} /> : <div className={css.initial}>{p.side.last.slice(0, 1)}</div>}
      </div>
      <div className={css.last}>{p.side.last}</div>
    </div>
  )
}

// Formula 1

function RaceCards(p: { board: RaceBoard | null; place: Place; onOpen: (key: string, part: RacePart) => void }): JSX.Element {
  const { board } = p
  const red = colourOf(Leagues.f1)
  const days = board?.weekend ?? []
  const race = board?.race ?? null
  const foot = board?.over === true ? t('sport_stats_final') : undefined
  const card = (key: string, part: RacePart, node: ReactNode): CardItem => ({
    key,
    size: 233,
    node: (focus) => <StatsCard colour={red} onClick={() => p.onOpen(key, part)} focus={focus.concat(p.place(key, key === 'drivers'))} id={key}>{node}</StatsCard>,
  })
  const items = [
    card(
      'drivers',
      'DRIVERS',
      <RaceCard title={t('sport_stats_drivers')} foot={foot}>
        {(board?.standings?.drivers ?? []).slice(0, 3).map((d) => (
          <TableLine key={d.name} rank={d.rank} name={d.name} figure={String(d.points)}><DriverDot name={d.name} team={teamColour(board!.team(d.name))} className="" /></TableLine>
        ))}
      </RaceCard>,
    ),
    card(
      'teams',
      'TEAMS',
      <RaceCard title={t('sport_stats_teams')} foot={foot}>
        {(board?.standings?.constructors ?? []).slice(0, 3).map((d) => (
          <TableLine key={d.name} rank={d.rank} name={d.name} figure={String(d.points)}><div className={css.teamDot} style={{ background: teamColour(RaceTeam.of(d.name)) }} /></TableLine>
        ))}
      </RaceCard>,
    ),
  ]
  if (race !== null) {
    const starts = days.map((it) => it.start)
    items.push(
      card(
        'next',
        'WEEKEND',
        <RaceCard title={t(race.state === EventState.DONE ? 'sport_stats_last_race' : 'sport_stats_next_race')} foot={span(Math.min(...starts), Math.max(...starts))}>
          <Lines max={2} className={css.prix}>{race.f1?.grandPrix ?? ''}</Lines>
          {race.f1?.circuit != null ? <div className={css.circuit}>{race.f1.circuit}</div> : null}
          <div className={css.raceDay}>{dayName(race.start) + ' · ' + hm(race.start)}</div>
        </RaceCard>,
      ),
    )
  }
  return <CardRow items={items} />
}

function RaceCard(p: { title: string; foot: string | undefined; children: ReactNode }): JSX.Element {
  return (
    <>
      <div className={css.head}>
        <LeagueLogo league={Leagues.f1} size={24} />
        <div className={css.name}>{p.title}</div>
      </div>
      {p.children}
      <div className={css.room} />
      {p.foot !== undefined ? <CardFoot text={p.foot} /> : null}
    </>
  )
}

/** "12 – 14 March". */
function span(from: number, to: number): string {
  const a = new Date(from)
  const b = new Date(to)
  const month = new Intl.DateTimeFormat(Texts.language, { month: 'long' })
  const full = (d: Date): string => d.getDate() + ' ' + month.format(d)
  if (dayNumber(from) === dayNumber(to)) return full(b)
  return (a.getMonth() === b.getMonth() ? String(a.getDate()) : full(a)) + ' – ' + full(b)
}

// Which leagues

/** Every league of [kind] with a switch: what the page shows of it. [clubs]: the followed club that plays in one. */
function ChooseLeagues(p: { kind: SportKind; on: ReadonlySet<string>; clubs: ReadonlyMap<string, string>; onDone: () => void }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const follows = useFlow(c.follows.mine)
  const first = useFocusRequester()
  useLaunched(async (s) => {
    await s.delay(80)
    first.requestFocus()
  }, [])
  const all = StatsLeagues.of(p.kind)
  const dutch = (l: League): boolean => l.code.indexOf('ned.') === 0
  const europe = (l: League): boolean => l.code.indexOf('uefa.') === 0
  const parts: Array<[string | null, League[]]> = p.kind !== SportKind.FOOTBALL ? [[null, all]] : [
    [t('sport_stats_netherlands'), all.filter(dutch)],
    [t('sport_stats_europe'), all.filter(europe)],
    [t('sport_stats_countries'), all.filter((it) => !dutch(it) && !europe(it))],
  ]
  const top = parts[0]![1][0]
  const items: Array<{ key: string; size: number; node: ReactNode }> = [
    { key: 'title', size: 48, node: <PanelHeader title={t('sport_stats_choose')} subtitle={t('sport_stats_choose_line')} /> },
  ]
  parts.forEach(([name, leagues]) => {
    if (name !== null) items.push({ key: name, size: 26, node: <PanelSection text={name} /> })
    leagues.forEach((l) => {
      const followed = follows.some((it) => Follows.leagueOf(it)?.code === l.code)
      const club = p.clubs.get(l.code)
      items.push({
        key: l.code,
        size: 34,
        node: (
          <ChoiceRow
            text={l.name}
            selected={false}
            onClick={() => scope.launch(async () => c.statsLeagues.set(l.code, !p.on.has(l.code)))}
            focus={l === top ? { requester: first } : undefined}
            value={followed ? t('sport_stats_following') : club !== undefined ? t('sport_stats_follow', club) : undefined}
            toggle={p.on.has(l.code)}
            leading={<LeagueLogo league={l} size={22} />}
          />
        ),
      })
    })
  })
  return (
    <PanelOver onDone={p.onDone}>
      <FocusGroup className={floatingPanel + ' ' + solidPanel + ' ' + css.panel} focus={floatingPanelFocus} data-testid="choose-leagues">
        <LazyColumn
          className={css.panelList}
          count={items.length}
          itemKey={(i) => items[i]!.key}
          itemSize={(i) => items[i]!.size}
          spacing={2}
          contentPadding={{ start: 18, end: 18, top: 18, bottom: 18 }}
        >
          {(i) => items[i]!.node}
        </LazyColumn>
      </FocusGroup>
    </PanelOver>
  )
}
