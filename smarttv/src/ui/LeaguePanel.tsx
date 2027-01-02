/** ui/LeaguePanel.kt: all of one league, its table, its results and what it plays next. */
import { useRef, useState, type ReactNode } from 'react'
import { Follows } from '../data/sport/Follows'
import { Game } from '../data/sport/Game'
import { LiveSport } from '../data/sport/LiveSport'
import { EventState, SportKind, type League, type SportEvent, type TableRow, type Team } from '../data/sport/Model'
import { Scores } from '../data/sport/Scores'
import { groupBy, maxOfOrNull, sortedBy, sortedByDescending } from '../kit/collections'
import type { FocusRequester } from '../kit/focus/engine'
import { Focusable, FocusGroup, useFocusRequester } from '../kit/focus/react'
import { useConst, useFlow, useLaunched } from '../kit/hooks'
import { Image } from '../kit/Image'
import { LazyColumn } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { DP } from '../kit/stage'
import { dayName, dayNumber, hm } from '../player/TimelineClock'
import { floatingPanel, floatingPanelFocus, solidPanel, useContainer } from './Components'
import { useScoreShown } from './LiveHome'
import { MatchSection, PanelTabs, readsOn } from './MatchParts'
import { MatchPanel } from './MatchStats'
import { LeagueLogo } from './Moments'
import { PanelOver } from './Notifications'
import { colourOf, type LeagueFacts } from './useSportStats'
import { t } from './Texts'
import css from './LeaguePanel.module.css'

type LeagueTab = 'TABLE' | 'RESULTS' | 'COMING'

/** A column of figures: what stands above it, how wide it is, and the figure of a club. */
export interface TableFigure {
  readonly head: string
  readonly width: number
  readonly strong?: boolean
  readonly of: (r: TableRow) => string
}

const signed = (n: number): string => (n > 0 ? '+' + n : String(n).replace('-', '−'))

/** What counts in a table differs by sport. */
export function figures(k: SportKind): TableFigure[] {
  const played: TableFigure = { head: t('sport_stats_played'), width: 62, of: (r) => String(r.played) }
  const points: TableFigure = { head: t('sport_stats_points'), width: 52, strong: true, of: (r) => String(r.points) }
  const won = (width: number, strong: boolean): TableFigure => ({ head: t('sport_stats_won'), width, strong, of: (r) => String(r.won) })
  const lost = (width: number): TableFigure => ({ head: t('sport_stats_lost'), width, of: (r) => String(r.lost) })
  if (k === SportKind.FOOTBALL) return [played, { head: t('sport_stats_goals'), width: 52, of: (r) => signed(r.goalDifference) }, points]
  if (k === SportKind.BASKETBALL) return [played, won(52, true), lost(52)]
  if (k === SportKind.AMERICAN_FOOTBALL) return [won(56, true), lost(56), { head: t('sport_stats_tied'), width: 52, of: (r) => String(r.drawn) }]
  return [played, won(52, false), points]
}

/** All of one league: its table, what it played and what it plays next. [group]: only that half of it. */
export function LeaguePanel(p: { league: League; facts: LeagueFacts | null; group: number | null; mine: ReadonlySet<string>; onDone: () => void }): JSX.Element {
  const c = useContainer()
  const { league, facts, group, mine } = p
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
  const tab: LeagueTab = wanted ?? (tables.length > 0 ? 'TABLE' : 'COMING')
  const onTabs = useRef(true)
  const chip = useFocusRequester()
  const [match, setMatch] = useState<SportEvent | null>(null)
  const [left, setLeft] = useState<string | null>(null)
  const line = useFocusRequester()
  useLaunched(
    async (s) => {
      if (match !== null) return
      await s.delay(80)
      ;(left !== null ? line : chip).requestFocus()
    },
    [match],
  )
  const lists = useConst(() => ({ TABLE: new LazyListState(), RESULTS: new LazyListState(), COMING: new LazyListState() }))
  const list = lists[tab]
  const hiding = useFlow(Scores.hide)
  // A match with numbers opens its own panel; elsewhere OK is only there to see a result that is hidden.
  const opens = league.kind === SportKind.FOOTBALL || Game.has(league.kind)
  const picks = tab !== 'TABLE' && (opens || (tab === 'RESULTS' && hiding))

  const items: Array<{ key: string; size: number; node: ReactNode }> = []
  const add = (key: string, size: number, node: ReactNode) => items.push({ key, size, node })
  if (tab === 'TABLE') {
    const columns = figures(league.kind)
    tables.forEach((g, i) => {
      add('head' + i, 28, <TableHead name={tables.length > 1 ? g.name : ''} figures={columns} />)
      g.rows.forEach((r) => add(i + '/' + (r.teamId ?? r.team), 33, <TableRowLine r={r} figures={columns} mine={mine.has(league.kind.name + ':' + r.teamId)} />))
    })
    const next = sortedBy((facts?.round ?? []).filter((it) => it.state === EventState.PRE), (it) => it.start)
    if (next.length > 0) add('next', 30, <MatchSection text={t('sport_stats_next_round')} />)
    next.forEach((e) => add(e.id, 26, <NextLine e={e} />))
  } else if (matches !== null) {
    const done = tab === 'RESULTS'
    const all = matches.filter((it) => (it.state === EventState.PRE) !== done && it.home !== null && it.away !== null)
    const shown = done ? sortedByDescending(all, (it) => it.start) : sortedBy(all, (it) => it.start)
    if (shown.length === 0) add('nothing', 65, <div className={css.nothing}>{t('sport_stats_nothing')}</div>)
    groupBy(shown, (it) => dayNumber(it.start)).forEach((events, day) => {
      add('day' + day, 30, <MatchSection text={dayName(events[0]!.start)} />)
      events.forEach((e) =>
        add(
          e.id,
          34,
          <ScoreLine
            e={e}
            picks={picks}
            mine={mine.has(Follows.key(league.kind, e.home!)) || mine.has(Follows.key(league.kind, e.away!))}
            focus={e.id === left ? line : null}
            onClick={() => {
              if (!opens) return void Scores.toggle(e)
              setLeft(e.id)
              setMatch(e)
            }}
          />,
        ),
      )
    })
  }
  return (
    <PanelOver onDone={() => (match === null ? p.onDone() : setMatch(null))}>
      {match !== null ? (
        <MatchPanel match={new LiveSport.Match(match, [])} solid />
      ) : (
        <FocusGroup className={floatingPanel + ' ' + solidPanel + ' ' + css.panel} focus={{ ...floatingPanelFocus, onPreviewKey: readsOn(list, () => onTabs.current && !picks) }} data-testid="league-panel">
          <LeagueHeader league={league} facts={facts} group={group} />
          <PanelTabs
            tabs={tabs}
            selected={tab}
            focus={chip}
            onFocus={(it) => void (onTabs.current = it)}
            onSelect={(it) => {
              if (wanted === it) return
              setWanted(it)
              setLeft(null)
            }}
          />
          <LazyColumn
            key={tab}
            className={css.list}
            state={list}
            count={items.length}
            itemKey={(i) => items[i]!.key}
            itemSize={(i) => items[i]!.size}
            contentPadding={{ bottom: 14 }}
          >
            {(i) => items[i]!.node}
          </LazyColumn>
        </FocusGroup>
      )}
    </PanelOver>
  )
}

function LeagueHeader(p: { league: League; facts: LeagueFacts | null; group: number | null }): JSX.Element {
  const { league: l, group } = p
  const g = p.facts?.tables[group ?? 0]
  const round = l.kind === SportKind.FOOTBALL && g !== undefined ? maxOfOrNull(g.rows, (it) => it.played) ?? 0 : 0
  const line = [g?.seasonName, round > 0 ? t('sport_stats_round', round) : null].filter((it) => it != null && it !== '')
  return <LeagueHead league={l} name={group !== null && g !== undefined ? l.name + ' ' + g.short : l.name} line={line.join(' · ')} />
}

/** The logo of a league in front of its colour, with [name] and a [line] under it. */
export function LeagueHead(p: { league: League; name: string; line: string }): JSX.Element {
  return <PanelHead colour={colourOf(p.league)} logo={p.league.logo(true)} name={p.name} line={p.line}><LeagueLogo league={p.league} size={40} /></PanelHead>
}

/** The top of a panel in [colour]: its sign, with [name] and a [line] under it, and [logo] once more, faint, behind them. */
export function PanelHead(p: { colour: string; logo: string | null; name: string; line: string; children: ReactNode }): JSX.Element {
  return (
    <div className={css.header} style={{ background: `linear-gradient(100.8deg, ${p.colour}, #12123a)` }}>
      <div className={css.shade}><Image src={p.logo} scale="fit" className={css.shadeLogo} /></div>
      {p.children}
      <div className={css.headText}>
        <div className={css.name}>{p.name}</div>
        {p.line !== '' ? <div className={css.season}>{p.line}</div> : null}
      </div>
    </div>
  )
}

const width = (f: TableFigure) => ({ width: f.width * DP + 'px' })

function TableHead(p: { name: string; figures: TableFigure[] }): JSX.Element {
  return (
    <div className={css.tableHead}>
      <div className={css.group}>{p.name}</div>
      {p.figures.map((f) => <div key={f.head} className={css.columnName} style={width(f)}>{f.head}</div>)}
    </div>
  )
}

function TableRowLine(p: { r: TableRow; figures: TableFigure[]; mine: boolean }): JSX.Element {
  const { r } = p
  return (
    <div className={css.tableRow + (p.mine ? ' ' + css.mine : '')}>
      <div className={css.rank}>{r.rank}</div>
      <Image src={r.logo} scale="fit" className={css.crest} fallback={<div className={css.crest} />} />
      <div className={css.team}>{r.team}</div>
      {p.figures.map((f) => <div key={f.head} className={css.figure + (f.strong === true ? ' ' + css.strong : '')} style={width(f)}>{f.of(r)}</div>)}
    </div>
  )
}

/** "Fri 8 Jan 20:00   FC Twente – Fortuna Sittard". */
function NextLine(p: { e: SportEvent }): JSX.Element {
  const { e } = p
  return (
    <div className={css.next}>
      <div className={css.nextWhen}>{dayName(e.start) + ' ' + hm(e.start)}</div>
      <div className={css.nextSides}>{(e.home?.name ?? '') + ' – ' + (e.away?.name ?? '')}</div>
    </div>
  )
}

/** A match with its score, or the time it starts, in the middle. */
export function ScoreLine(p: { e: SportEvent; picks: boolean; mine: boolean; focus: FocusRequester | null; onClick: () => void }): JSX.Element {
  const { e } = p
  const seen = useScoreShown(e)
  const middle = e.state === EventState.PRE ? hm(e.start) : seen ? `${e.home?.score ?? 0} – ${e.away?.score ?? 0}` : e.state === EventState.LIVE ? t('live_badge') : '•  –  •'
  const cls = css.score + (p.mine ? ' ' + css.own : '')
  const content = (
    <>
      <TeamName team={e.home} left />
      <div className={css.middle}>
        {middle}
        {/* Still being played: how far it is. */}
        {e.state === EventState.LIVE && seen ? <div className={css.clock}>{e.clock}</div> : null}
      </div>
      <TeamName team={e.away} left={false} />
    </>
  )
  return p.picks ? <Focusable className={cls} focus={{ requester: p.focus }} onClick={p.onClick}>{content}</Focusable> : <div className={cls}>{content}</div>
}

function TeamName(p: { team: Team | null; left: boolean }): JSX.Element {
  const crest = <Image src={p.team?.logo ?? null} scale="fit" className={css.crest} fallback={<div className={css.crest} />} />
  return (
    <div className={css.side}>
      {p.left ? null : crest}
      <div className={css.sideName + ' ' + (p.left ? css.toMiddle : css.fromMiddle)}>{p.team?.shortName ?? ''}</div>
      {p.left ? crest : null}
    </div>
  )
}
