import { useContext, createContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { RaceTeam } from '../core/Cameras'
import { Clubs, type Club as FollowedClub, type Member } from '../data/sport/Clubs'
import { Follows } from '../data/sport/Follows'
import { Game } from '../data/sport/Game'
import { LiveSport } from '../data/sport/LiveSport'
import { EventState, Leagues, SportKind, type League, type SportEvent, type TableRow, type Team } from '../data/sport/Model'
import type { RaceBoard } from '../data/sport/RaceBoard'
import { Scores } from '../data/sport/Scores'
import { StatsLeagues } from '../data/sport/StatsLeagues'
import type { Bout, Face, Side, Tournament } from '../data/sport/Tournament'
import { groupBy, maxOfOrNull, sortedBy, sortedByDescending } from '../kit/collections'
import { useFlow, useLaunched, useProduce } from '../kit/hooks'
import { haptic } from '../platform/phone'
import { dayName, dayNumber, hm } from '../player/TimelineClock'
import { DriverDot, teamColour } from '../ui/Cameras'
import { initial, roleName, useClub, type ClubTab } from '../ui/ClubPanel'
import { nameOf } from '../ui/ClubsPanel'
import { useContainer } from '../ui/Components'
import { DartsPanel } from '../ui/DartsPanel'
import { figures, type TableFigure } from '../ui/LeaguePanel'
import { useScoreShown } from '../ui/LiveHome'
import { LeagueLogo } from '../ui/Moments'
import type { RacePart } from '../ui/SeasonPanel'
import { stageName, startText } from '../ui/TournamentPanel'
import { t } from '../ui/Texts'
import { around, cardOf, colourOf, figure, isMine, NIGHT, placeOf, span, top, useSportStats, whenOf, wonLost, type ClubFacts, type LeagueFacts, type SportStats } from '../ui/useSportStats'
import { useNav } from './nav'
import { Chip, Icon, Loading, PageBar, PageTone, Row, Scroller, Sheet, SheetLine, SheetSection, toneOf } from './parts'
import { DriverTable, RaceBody, TeamTable } from './Sport'
import { OnPhone } from './SportPanel'
import css from './SportStats.module.css'

/*
 * Standings and results, as on the TV (ui/SportStatsPage.tsx, LeaguePanel, SeasonPanel) and by the same rules
 * (ui/useSportStats.ts): a row of cards per sport, each in the colour of its league and leading to a page of its own.
 */

/** The Stats page of Live TV. */
export function SportStatsPage(): JSX.Element {
  const s = useSportStats()
  const nav = useNav()
  const [choosing, setChoosing] = useState<SportKind | null>(null)
  const darts = s.worlds
  return (
    <Scroller>
      <PageBar title={t('sport_stats')} />
      <div className={css.page} data-testid="sport-stats">
        {!s.ready ? <Loading /> : null}
        {s.ready && s.today.length > 0 ? (
          <Row title={t('today')}>
            {s.today.map((e) => <MatchCard key={e.id} e={e} channel={s.channels.get(e.id) ?? null} onTap={() => nav.open({ kind: 'match', m: new LiveSport.Match(e, []) })} />)}
          </Row>
        ) : null}
        {s.ready && s.followed.length > 0 ? (
          <Row title={t('sport_stats_clubs')}>
            {s.followed.map((club) => {
              const facts = s.seasons.get(club.key) ?? null
              return <ClubCard key={club.key} club={club} facts={facts} onTap={() => nav.open({ kind: 'club', club, facts })} />
            })}
          </Row>
        ) : null}
        {s.rows.map((k) =>
          k === SportKind.DARTS ? (
            <Bouts key={k.name} tour={darts!} onOpen={(b) => nav.open({ kind: 'darts', tour: darts!, players: b.sides.map((it) => it.name) })} />
          ) : k === SportKind.MOTORSPORT ? (
            <Row key={k.name} title={Leagues.f1.name}>{raceCards(s.board, (part) => s.board !== null && nav.open({ kind: 'season', board: s.board, part }))}</Row>
          ) : (
            <Row key={k.name} title={t(nameOf(k))}>{leagueCards(s, k, (league, group) => nav.open({ kind: 'league', league, group, facts: s.facts.get(league.code) ?? null }), () => setChoosing(k))}</Row>
          ),
        )}
      </div>
      {choosing !== null ? <ChooseLeagues s={s} kind={choosing} onClose={() => setChoosing(null)} /> : null}
    </Scroller>
  )
}

/** A card in [colour], running into the night of the app. */
function Card(p: { colour: string; id: string; onTap: () => void; children: ReactNode }): JSX.Element {
  return (
    <button className={css.card} style={{ background: `linear-gradient(150deg, ${p.colour}, color-mix(in srgb, ${p.colour} 34%, #12123a) 74%)` }} onClick={p.onTap} data-testid={'stats-' + p.id}>
      {p.children}
    </button>
  )
}

function CardHead(p: { league: League; name: string }): JSX.Element {
  return (
    <span className={css.head}>
      <LeagueLogo league={p.league} size={13} />
      <span className={css.name}>{p.name}</span>
    </span>
  )
}

const Foot = (p: { text: string; end?: string }): JSX.Element => (
  <span className={css.foot}>
    <span className={css.footText}>{p.text}</span>
    {p.end !== undefined ? <span className={css.footEnd}>{p.end}</span> : null}
  </span>
)

function Line(p: { rank: number; logo?: string | null; name: string; figure: string; mine?: boolean; children?: ReactNode }): JSX.Element {
  return (
    <span className={css.line}>
      <span className={css.rank}>{p.rank}</span>
      {p.children ?? <Crest logo={p.logo ?? null} />}
      <span className={css.team + (p.mine ? ' ' + css.mine : '')}>{p.name}</span>
      <span className={css.figure}>{p.figure}</span>
    </span>
  )
}

function Crest(p: { logo: string | null; large?: boolean; huge?: boolean }): JSX.Element {
  const [failed, setFailed] = useState(false)
  const cls = p.huge ? css.crestHuge : p.large ? css.crestLarge : css.crest
  return p.logo !== null && !failed ? <img className={cls} src={p.logo} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)} /> : <span className={cls} />
}

// Today, and the followed clubs

/** A match of today: its competition and how far it is, the two clubs, and the channel it is on. */
function MatchCard(p: { e: SportEvent; channel: string | null; onTap: () => void }): JSX.Element {
  const { e } = p
  const seen = useScoreShown(e)
  const live = e.state === EventState.LIVE
  const league = Leagues.of(e.league)
  const sides = [e.home, e.away].filter((it): it is Team => it !== null)
  return (
    <Card colour={league === null ? NIGHT : colourOf(league)} id={'match-' + e.id} onTap={p.onTap}>
      <span className={css.head}>
        <LeagueLogo league={league} size={11} />
        <span className={css.competition}>{e.leagueName}</span>
        <span className={css.at + (live ? ' ' + css.atLive : e.state === EventState.DONE ? ' ' + css.atOver : '')}>{e.state === EventState.PRE ? hm(e.start) : live ? (seen && e.clock !== '' ? e.clock : t('live_badge')) : t('match_done')}</span>
      </span>
      {sides.map((it, i) => (
        <span key={i} className={css.opponent}>
          <Crest logo={it.logo} large />
          <span className={css.team}>{it.shortName}</span>
          <span className={css.goals}>{seen && e.state !== EventState.PRE ? it.score ?? 0 : ''}</span>
        </span>
      ))}
      <span className={css.room} />
      {p.channel !== null ? <Foot text={p.channel} /> : null}
    </Card>
  )
}

/** A followed club: where it stands, its last matches and the next one. */
function ClubCard(p: { club: FollowedClub; facts: ClubFacts | null; onTap: () => void }): JSX.Element {
  const { club, facts } = p
  const season = facts?.season ?? []
  const next = Clubs.coming(season)[0]
  return (
    <Card colour={club.color} id={club.key} onTap={p.onTap}>
      <span className={css.head + ' ' + css.clubHead}>
        <Crest logo={club.logo} large />
        <span className={css.clubText}>
          <span className={css.name}>{club.name}</span>
          <span className={css.clubPlace}>{placeOf(club, facts)}</span>
        </span>
      </span>
      {Clubs.results(season).slice(0, 3).map((e) => <CupLine key={e.id} e={e} />)}
      <span className={css.room} />
      {next !== undefined ? <Foot text={t('sport_stats_next', (next.home?.shortName ?? '') + ' – ' + (next.away?.shortName ?? ''))} end={' · ' + whenOf(next.start)} /> : null}
    </Card>
  )
}

/** All of one followed club: what it played, what it plays next and who plays there. */
export function ClubPage(p: { club: FollowedClub; facts: ClubFacts | null }): JSX.Element {
  const nav = useNav()
  const { club } = p
  const { season, squad } = useClub(club, p.facts)
  const hiding = useFlow(Scores.hide)
  const tabs: Array<[ClubTab, string]> = [['RESULTS', t('sport_stats_results')], ['COMING', t('sport_stats_coming')]]
  if (squad.length > 0) tabs.push(['SQUAD', t('sport_stats_squad')])
  const [tab, setTab] = useState<ClubTab>('RESULTS')
  const opens = club.kind === SportKind.FOOTBALL || Game.has(club.kind)
  const shown = tab === 'RESULTS' ? Clubs.results(season ?? []) : Clubs.coming(season ?? [])
  const tap = (e: SportEvent): (() => void) | null => (opens ? () => nav.open({ kind: 'match', m: new LiveSport.Match(e, []) }) : e.state !== EventState.PRE && hiding ? () => void Scores.toggle(e) : null)
  const scorers = Clubs.scorers(squad)
  const photos = squad.some((it) => it.photo !== null)
  return (
    <ColourPage colour={club.color} name={club.name}>
      <Top logo={club.logo} name={club.name} line={placeOf(club, p.facts)}><Crest logo={club.logo} huge /></Top>
      <Tabs tabs={tabs} tab={tab} onTab={setTab} />
      <div className={css.body} data-testid="club-page">
        {tab === 'SQUAD' ? (
          <>
            {scorers.length > 0 ? <Members title={t('sport_stats_scorers')} members={scorers} photos={photos} end={(it) => String(it.goals)} /> : null}
            {Clubs.byRole(squad).map(([role, members]) => <Members key={role ?? ''} title={roleName(role)} members={members} photos={photos} end={(it) => (role === null ? it.position ?? '' : '')} />)}
          </>
        ) : season === null ? (
          <Loading />
        ) : shown.length === 0 ? (
          <p className={css.empty}>{t('sport_stats_nothing')}</p>
        ) : (
          shown.map((e) => (
            <section key={e.id}>
              <h2 className={css.section + ' ' + css.split}><span>{dayName(e.start)}</span><span className={css.note}>{e.leagueName}</span></h2>
              <div className={css.panel}><Score e={e} mine={false} onTap={tap(e)} /></div>
            </section>
          ))
        )}
      </div>
    </ColourPage>
  )
}

/** Players under each other: the number, the photo ([photos]: the club has them) and the name, with [end] at the right. */
function Members(p: { title: string; members: Member[]; photos: boolean; end: (m: Member) => string }): JSX.Element {
  return (
    <section>
      <h2 className={css.section}>{p.title}</h2>
      <div className={css.panel}>
        {p.members.map((m) => (
          <div key={m.id} className={css.row}>
            <span className={css.place}>{m.number ?? ''}</span>
            {p.photos ? <span className={css.photo}>{m.photo !== null ? <img src={m.photo} alt="" loading="lazy" decoding="async" draggable={false} /> : initial(m)}</span> : null}
            <span className={css.club}>{m.name}</span>
            <span className={css.cell}>{p.end(m)}</span>
          </div>
        ))}
      </div>
    </section>
  )
}

// Leagues

function leagueCards(s: SportStats, k: SportKind, onOpen: (l: League, group: number | null) => void, onChoose: () => void): JSX.Element[] {
  const on = s.leagues(k)
  const out: JSX.Element[] = []
  const add = (l: League, group: number | null) => {
    const id = l.code + (group !== null && group > 0 ? group : '')
    out.push(<LeagueCard key={id} id={id} league={l} group={group} facts={s.facts.get(l.code) ?? null} mine={s.mine} onTap={() => onOpen(l, group)} />)
  }
  // The halves of an American league are a card each: they have a table of their own.
  on.forEach((l) => (s.facts.get(l.code)?.tables.length === 2 ? [0, 1].forEach((it) => add(l, it)) : add(l, null)))
  const all = StatsLeagues.of(k).length
  if (all > 1) {
    out.push(
      <button key="choose" className={css.choose} onClick={onChoose} data-testid={'stats-choose-' + k.name}>
        <Icon sym="List" size={24} />
        <span className={css.chooseName}>{t('sport_stats_choose')}</span>
        <span className={css.chooseCount}>{t('sport_stats_n_on', on.length, all)}</span>
      </button>,
    )
  }
  return out
}

function LeagueCard(p: { id: string; league: League; group: number | null; facts: LeagueFacts | null; mine: ReadonlySet<string>; onTap: () => void }): JSX.Element {
  const { league: l, facts, group, mine } = p
  const { table, coming } = cardOf(l, facts, group, mine)
  return (
    <Card colour={colourOf(l)} id={p.id} onTap={p.onTap}>
      <CardHead league={l} name={table !== null && group !== null ? l.name + ' ' + table.short : l.name} />
      {facts === null ? (
        <span className={css.wait} />
      ) : table !== null ? (
        top(table.rows, l, mine).map((r) => <Line key={r.rank + r.team} rank={r.rank} logo={r.logo} name={r.shortName} figure={figure(l.kind, r)} mine={isMine(l, r, mine)} />)
      ) : facts.round.length > 0 ? (
        facts.round.slice(0, 3).map((e) => <CupLine key={e.id} e={e} />)
      ) : (
        <span className={css.nothing}>{t('sport_stats_nothing')}</span>
      )}
      <span className={css.room} />
      {table === null ? null : wonLost(l.kind) ? <Foot text={t('sport_stats_won_lost')} /> : coming !== null ? <Foot text={t('sport_stats_next', coming.home!.shortName + ' – ' + coming.away!.shortName)} end={' · ' + whenOf(coming.start)} /> : null}
    </Card>
  )
}

/** A match of a cup, which has no table. */
function CupLine(p: { e: SportEvent }): JSX.Element {
  const { e } = p
  const seen = useScoreShown(e)
  return (
    <span className={css.line}>
      <span className={css.team}>{(e.home?.shortName ?? '') + ' – ' + (e.away?.shortName ?? '')}</span>
      <span className={css.said}>{e.state === EventState.PRE ? whenOf(e.start) : seen ? `${e.home?.score ?? 0} – ${e.away?.score ?? 0}` : e.state === EventState.LIVE ? t('live_badge') : t('match_done')}</span>
    </span>
  )
}

/** Every league of a sport with a switch: what the page shows of it. */
function ChooseLeagues(p: { s: SportStats; kind: SportKind; onClose: () => void }): JSX.Element {
  const c = useContainer()
  const { s, kind } = p
  const follows = useFlow(c.follows.mine)
  const on = new Set(s.leagues(kind).map((it) => it.code))
  const clubs = s.clubs.get(kind)
  const all = StatsLeagues.of(kind)
  const dutch = (l: League): boolean => l.code.indexOf('ned.') === 0
  const europe = (l: League): boolean => l.code.indexOf('uefa.') === 0
  const parts: Array<[string | null, League[]]> = kind !== SportKind.FOOTBALL ? [[null, all]] : [
    [t('sport_stats_netherlands'), all.filter(dutch)],
    [t('sport_stats_europe'), all.filter(europe)],
    [t('sport_stats_countries'), all.filter((it) => !dutch(it) && !europe(it))],
  ]
  return (
    <Sheet title={t('sport_stats_choose')} subtitle={t('sport_stats_choose_line')} onClose={p.onClose} testId="choose-leagues">
      {parts.map(([name, leagues]) => (
        <div key={name ?? ''}>
          {name !== null ? <SheetSection title={name} /> : null}
          {leagues.map((l) => {
            const club = clubs?.get(l.code)
            return (
              <SheetLine
                key={l.code}
                leading={<LeagueLogo league={l} size={12} />}
                label={l.name}
                detail={follows.some((it) => Follows.leagueOf(it)?.code === l.code) ? t('sport_stats_following') : club !== undefined ? t('sport_stats_follow', club) : null}
                on={on.has(l.code)}
                onTap={() => {
                  haptic('tick')
                  void c.statsLeagues.set(l.code, !on.has(l.code))
                }}
              />
            )
          })}
        </div>
      ))}
    </Sheet>
  )
}

type LeagueTab = 'TABLE' | 'RESULTS' | 'COMING'

/** All of one league: its table, what it played and what it plays next. [group]: only that half of it. */
export function LeaguePage(p: { league: League; group: number | null; facts: LeagueFacts | null }): JSX.Element {
  const c = useContainer()
  const nav = useNav()
  const { league, group } = p
  const mine: ReadonlySet<string> = new Set(useFlow(c.follows.mine).map((it) => it.key))
  const hiding = useFlow(Scores.hide)
  // Tapped before its card had them: asked for here.
  const facts = useProduce<LeagueFacts | null>(
    p.facts,
    async () => {
      if (p.facts !== null) return p.facts
      const [tables, round] = await Promise.all([c.sport.tables(league), c.sport.round(league)])
      return { tables, round }
    },
    [league.code],
  )
  const [matches, setMatches] = useState<SportEvent[] | null>(null)
  useLaunched(
    async (s) => {
      for (;;) {
        const all = await s.guard(c.sport.matches(league))
        setMatches(all)
        if (!all.some((it) => it.state === EventState.LIVE)) break
        await s.delay(60_000)
      }
    },
    [league.code],
  )
  const every = facts?.tables ?? []
  const tables = group !== null ? every.slice(group, group + 1) : every
  const tabs: Array<[LeagueTab, string]> = []
  if (tables.length > 0) tabs.push(['TABLE', t('sport_stats_table')])
  tabs.push(['RESULTS', t('sport_stats_results')], ['COMING', t('sport_stats_coming')])
  const [wanted, setWanted] = useState<LeagueTab | null>(null)
  const tab: LeagueTab = wanted ?? (facts === null || tables.length > 0 ? 'TABLE' : 'COMING')
  const g = tables[0]
  const name = group !== null && g !== undefined ? league.name + ' ' + g.short : league.name
  const round = league.kind === SportKind.FOOTBALL && g !== undefined ? maxOfOrNull(g.rows, (it) => it.played) ?? 0 : 0
  const about = [g?.seasonName, round > 0 ? t('sport_stats_round', round) : null].filter((it) => it != null && it !== '').join(' · ')
  // A match with numbers opens its page; elsewhere a tap shows a result that is hidden.
  const opens = league.kind === SportKind.FOOTBALL || Game.has(league.kind)
  const done = tab === 'RESULTS'
  const all = (matches ?? []).filter((it) => (it.state === EventState.PRE) !== done && it.home !== null && it.away !== null)
  const shown = done ? sortedByDescending(all, (it) => it.start) : sortedBy(all, (it) => it.start)
  const next = sortedBy((facts?.round ?? []).filter((it) => it.state === EventState.PRE && it.home !== null && it.away !== null), (it) => it.start)
  const tap = (e: SportEvent): (() => void) | null => (opens ? () => nav.open({ kind: 'match', m: new LiveSport.Match(e, []) }) : e.state !== EventState.PRE && hiding ? () => void Scores.toggle(e) : null)
  const followed = (e: SportEvent) => mine.has(Follows.key(league.kind, e.home!)) || mine.has(Follows.key(league.kind, e.away!))
  return (
    <ColourPage colour={colourOf(league)} name={name}>
      <LeagueTop league={league} name={name} line={about} />
      <Tabs tabs={tabs} tab={tab} onTab={setWanted} />
      <div className={css.body} data-testid="league-page">
        {tab === 'TABLE' ? (
          <>
            {facts === null ? <Loading /> : null}
            {tables.map((it, i) => (
              <Table key={i} name={tables.length > 1 ? it.name : ''} rows={it.rows} league={league} mine={mine} />
            ))}
            {next.length > 0 ? <h2 className={css.section}>{t('sport_stats_next_round')}</h2> : null}
            {next.length > 0 ? <div className={css.panel}>{next.map((e) => <Score key={e.id} e={e} day mine={followed(e)} onTap={tap(e)} />)}</div> : null}
          </>
        ) : matches === null ? (
          <Loading />
        ) : shown.length === 0 ? (
          <p className={css.empty}>{t('sport_stats_nothing')}</p>
        ) : (
          Array.from(groupBy(shown, (it) => dayNumber(it.start))).map(([day, events]) => (
            <section key={day}>
              <h2 className={css.section}>{dayName(events[0]!.start)}</h2>
              <div className={css.panel}>{events.map((e) => <Score key={e.id} e={e} mine={followed(e)} onTap={tap(e)} />)}</div>
            </section>
          ))
        )}
      </div>
    </ColourPage>
  )
}

/** A league's logo and name over the top of its page, the logo once more, faint, behind them. */
function LeagueTop(p: { league: League; name: string; line: string }): JSX.Element {
  return <Top logo={p.league.logo(true)} name={p.name} line={p.line}><LeagueLogo league={p.league} size={30} /></Top>
}

function Top(p: { logo: string | null; name: string; line: string; children: ReactNode }): JSX.Element {
  return (
    <div className={css.top}>
      {p.logo !== null ? <div className={css.behind}><img className={css.faint} src={p.logo} alt="" aria-hidden /></div> : null}
      {p.children}
      <div className={css.topText}>
        <h1 className={css.title}>{p.name}</h1>
        {p.line !== '' ? <p className={css.about}>{p.line}</p> : null}
      </div>
    </div>
  )
}

const Scrolled = createContext(false)

/** A page in [colour], brighter at the top, where nothing lies behind its bar; further down the bar has its [name]. */
function ColourPage(p: { colour: string; name: string; children: ReactNode }): JSX.Element {
  const [at, setAt] = useState<0 | 1 | 2>(0)
  return (
    <Scroller onScroll={(y) => setAt(y > 64 ? 2 : y > 6 ? 1 : 0)}>
      <PageTone colour={toneOf(p.colour)} glow={p.colour} />
      <PageBar clear={at === 0} title={at === 2 ? p.name : ''} />
      <Scrolled.Provider value={at === 2}>{p.children}</Scrolled.Provider>
    </Scroller>
  )
}

/** The parts of a page, under its bar while the page goes by. */
function Tabs<T extends string>(p: { tabs: ReadonlyArray<readonly [T, string]>; tab: T; onTab: (tab: T) => void }): JSX.Element {
  const box = useRef<HTMLDivElement | null>(null)
  const over = useContext(Scrolled)
  useEffect(() => {
    const el = box.current!
    const on = el.querySelector<HTMLElement>('[aria-pressed="true"]')
    // Only the row itself: scrollIntoView moves all around it too, in Safari the whole app while the page slides in.
    if (on) el.scrollTo({ left: on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' })
  }, [p.tab])
  return (
    <div ref={box} className={css.tabs + (over ? ' ' + css.tabsOver : '')} role="group">
      {p.tabs.map(([tab, name]) => (
        <Chip
          key={tab}
          label={name}
          on={tab === p.tab}
          onTap={() => {
            if (tab !== p.tab) haptic('select')
            p.onTab(tab)
          }}
        />
      ))}
    </div>
  )
}

/** How wide a column of figures is on a phone; its name above it is shortened by the phone, never the clubs. */
const column = (f: TableFigure) => ({ width: Math.max(40, Math.round(f.width * 0.72)) })

function Table(p: { name: string; rows: TableRow[]; league: League; mine: ReadonlySet<string> }): JSX.Element {
  const columns = figures(p.league.kind)
  return (
    <div className={css.panel} data-testid="league-table">
      <div className={css.tableHead}>
        <span className={css.group}>{p.name}</span>
        {columns.map((f) => <span key={f.head} className={css.column} style={column(f)}>{f.head}</span>)}
      </div>
      {p.rows.map((r) => (
        <div key={r.teamId ?? r.team} className={css.row + (isMine(p.league, r, p.mine) ? ' ' + css.own : '')}>
          <span className={css.place}>{r.rank}</span>
          <Crest logo={r.logo} large />
          <span className={css.club}>{r.team}</span>
          {columns.map((f) => <span key={f.head} className={css.cell + (f.strong ? ' ' + css.strong : '')} style={column(f)}>{f.of(r)}</span>)}
        </div>
      ))}
    </div>
  )
}

/** A match: a club on either side, its score or the time it starts between them. [day]: and the day. */
function Score(p: { e: SportEvent; mine: boolean; day?: boolean; onTap: (() => void) | null }): JSX.Element {
  const { e } = p
  const seen = useScoreShown(e)
  const live = e.state === EventState.LIVE
  const content = (
    <>
      <Club team={e.home} home />
      <span className={css.middle}>
        {p.day ? <span className={css.day}>{dayName(e.start)}</span> : null}
        <span className={css.score}>{e.state === EventState.PRE ? hm(e.start) : seen ? `${e.home?.score ?? 0} – ${e.away?.score ?? 0}` : live ? t('live_badge') : '•  –  •'}</span>
        {live && seen ? <span className={css.clock}>{e.clock}</span> : null}
      </span>
      <Club team={e.away} />
    </>
  )
  const cls = css.match + (p.mine ? ' ' + css.own : '')
  return p.onTap !== null ? <button className={cls} onClick={p.onTap} data-testid="league-match">{content}</button> : <div className={cls}>{content}</div>
}

function Club(p: { team: Team | null; home?: boolean }): JSX.Element {
  return (
    <span className={css.side + (p.home ? ' ' + css.home : '')}>
      <Crest logo={p.team?.logo ?? null} large />
      <span className={css.sideName}>{p.team?.shortName ?? ''}</span>
    </span>
  )
}

// Darts

/** The row of the matches around now, each with both players; a tap opens that match. */
function Bouts(p: { tour: Tournament; onOpen: (b: Bout) => void }): JSX.Element {
  const c = useContainer()
  const { shown } = around(p.tour)
  const names = ([] as string[]).concat(...shown.map((b) => b.sides.map((it) => it.name)))
  const faces = useProduce<Map<string, Face>>(new Map<string, Face>(), async (s, set) => set(await s.guard(c.sport.faces(names))), [names.join('|')])
  return (
    <Row title={p.tour.name}>
      {shown.map((b) => (
        <button key={b.id} className={css.bout} onClick={() => p.onOpen(b)} data-testid="stats-bout">
          <span className={css.stage}>{b.state === EventState.LIVE ? <span className={css.live}>{t('live_badge')}</span> : null}{stageName(b)}</span>
          <span className={css.throwers}>
            <Thrower side={b.one!} face={faces.get(b.one!.name)} lost={b.state === EventState.DONE && b.two!.winner} />
            <span className={css.sets}>{b.state === EventState.PRE ? t('versus') : `${b.one!.score ?? 0} – ${b.two!.score ?? 0}`}</span>
            <Thrower side={b.two!} face={faces.get(b.two!.name)} lost={b.state === EventState.DONE && b.one!.winner} />
          </span>
          <span className={css.when}>{b.state === EventState.PRE ? startText(p.tour, b) : b.state === EventState.DONE ? t('match_done') : ''}</span>
        </button>
      ))}
    </Row>
  )
}

function Thrower(p: { side: Side; face: Face | undefined; lost: boolean }): JSX.Element {
  return (
    <span className={css.thrower + (p.lost ? ' ' + css.lost : '')}>
      <span className={css.face}>{p.face !== undefined ? <img src={p.face.url} alt="" loading="lazy" draggable={false} /> : p.side.last.slice(0, 1)}</span>
      <span className={css.last}>{p.side.last}</span>
    </span>
  )
}

/** A tournament of darts, open on the match of [players]. */
export function DartsPage(p: { tour: Tournament; players: string[] }): JSX.Element {
  const c = useContainer()
  const [match, setMatch] = useState(() => {
    const e = p.tour.event(Date.now())
    return e === null ? null : new LiveSport.Match(e, [])
  })
  useLaunched(async (s) => {
    let cur = match
    while (cur !== null) {
      await s.delay(60_000)
      cur = await s.guard(c.sport.fresh(cur))
      setMatch(cur)
    }
  }, [])
  const tour = match?.event.tournament ?? p.tour
  return (
    <ColourPage colour="#0d5a41" name={tour.name}>
      <div className={css.darts} data-testid="sport-page">
        {match !== null ? (
          <OnPhone>
            <DartsPanel match={match} tour={tour} session={tour.sessions.find((it) => it.start === match.event.start) ?? tour.session(Date.now())} channels={false} players={p.players} />
          </OnPhone>
        ) : (
          <p className={css.empty}>{t('sport_stats_nothing')}</p>
        )}
      </div>
    </ColourPage>
  )
}

// Formula 1

function raceCards(board: RaceBoard | null, onOpen: (part: RacePart) => void): JSX.Element[] {
  const red = colourOf(Leagues.f1)
  const race = board?.race ?? null
  const final = board?.over === true ? <Foot text={t('sport_stats_final')} /> : null
  const starts = (board?.weekend ?? []).map((it) => it.start)
  const out = [
    <Card key="drivers" colour={red} id="drivers" onTap={() => onOpen('DRIVERS')}>
      <CardHead league={Leagues.f1} name={t('sport_stats_drivers')} />
      {(board?.standings?.drivers ?? []).slice(0, 3).map((d) => (
        <Line key={d.name} rank={d.rank} name={d.name} figure={String(d.points)}><DriverDot name={d.name} team={teamColour(board!.team(d.name))} className={css.driver} /></Line>
      ))}
      <span className={css.room} />
      {final}
    </Card>,
    <Card key="teams" colour={red} id="teams" onTap={() => onOpen('TEAMS')}>
      <CardHead league={Leagues.f1} name={t('sport_stats_teams')} />
      {(board?.standings?.constructors ?? []).slice(0, 3).map((d) => (
        <Line key={d.name} rank={d.rank} name={d.name} figure={String(d.points)}><span className={css.teamDot} style={{ background: teamColour(RaceTeam.of(d.name)) }} /></Line>
      ))}
      <span className={css.room} />
      {final}
    </Card>,
  ]
  if (race !== null) {
    out.push(
      <Card key="next" colour={red} id="next" onTap={() => onOpen('WEEKEND')}>
        <CardHead league={Leagues.f1} name={t(race.state === EventState.DONE ? 'sport_stats_last_race' : 'sport_stats_next_race')} />
        <span className={css.prix}>{race.f1?.grandPrix ?? ''}</span>
        {race.f1?.circuit != null ? <span className={css.circuit}>{race.f1.circuit}</span> : null}
        <span className={css.raceDay}>{dayName(race.start) + ' · ' + hm(race.start)}</span>
        <span className={css.room} />
        <Foot text={span(Math.min(...starts), Math.max(...starts))} />
      </Card>,
    )
  }
  return out
}

/** The season of Formula 1: all drivers, all teams and the race weekend, each on its own tab. Opens on [part]. */
export function SeasonPage(p: { board: RaceBoard; part: RacePart }): JSX.Element {
  const c = useContainer()
  const [board, setBoard] = useState(p.board)
  useLaunched(async (s) => {
    for (;;) {
      await s.delay(30_000)
      const fresh = await s.guard(c.sport.race())
      if (fresh.weekend.length > 0) setBoard(fresh)
    }
  }, [])
  const red = colourOf(Leagues.f1)
  const tabs: Array<[RacePart, string]> = []
  if ((board.standings?.drivers ?? []).length > 0) tabs.push(['DRIVERS', t('sport_stats_drivers')])
  if ((board.standings?.constructors ?? []).length > 0) tabs.push(['TEAMS', t('sport_stats_teams')])
  tabs.push(['WEEKEND', t(board.race?.state === EventState.DONE ? 'sport_stats_last_race' : 'sport_stats_next_race')])
  const [wanted, setWanted] = useState<RacePart>(p.part)
  const tab = tabs.some((it) => it[0] === wanted) ? wanted : tabs[0]![0]
  return (
    <ColourPage colour={red} name={Leagues.f1.name}>
      <LeagueTop league={Leagues.f1} name={Leagues.f1.name} line={board.over ? t('sport_stats_final') : board.race !== null ? String(new Date(board.race.start).getFullYear()) : ''} />
      <Tabs tabs={tabs} tab={tab} onTab={setWanted} />
      <div className={css.season} data-testid="season-page">
        {tab === 'WEEKEND' ? (
          <RaceBody first={board} drivers={[]} standings={false} />
        ) : (
          <>
            <div className={css.panel + ' ' + css.standings}>{tab === 'DRIVERS' ? <DriverTable board={board} /> : <TeamTable board={board} />}</div>
            <p className={css.source}>{t('stats_source')}</p>
          </>
        )}
      </div>
    </ColourPage>
  )
}
