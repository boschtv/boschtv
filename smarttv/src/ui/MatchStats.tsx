/**
 * ui/MatchStats.kt: a football match as a panel: the score large at the top, and under it who was on top when, all
 * the numbers, where the shots came from and who plays.
 */
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Scores } from '../data/sport/Scores'
import { SportTile } from '../data/sport/SportTile'
import { Game, type GameStats } from '../data/sport/Game'
import { EventState, Form, Leagues, MatchStats, MomentKind, type Goal, type Moment, type SideStats, type SportEvent, type SportKind, type Team, type Tries } from '../data/sport/Model'
import type { LiveSport } from '../data/sport/LiveSport'
import { Football } from '../data/sport/Football'
import { useFlow, useLaunched } from '../kit/hooks'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { EmojiText } from '../kit/Emoji'
import { Image } from '../kit/Image'
import { LazyColumn } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { coerceIn } from '../kit/collections'
import { ifBlank, isNotBlank } from '../kit/strings'
import { dayLabel } from '../player/TimelineClock'
import { LiveBadge } from '../player/LiveActivity'
import { ChoiceRow, floatingPanel, floatingPanelFocus, solidPanel } from './components/Basics'
import { ordinal } from './DartsPanel'
import { addGame, addPlayers, gameGroups, Records } from './GameStats'
import { LineUps, type Fielded } from './LineUps'
import { AWAY_BAR, HOME_BAR, OnTopChart, ShooterLine, ShotKey, ShotMap } from './MatchCharts'
import { DuelLine, MatchSection, PanelFoot, PanelTabs, readsOn, VersusMiddle } from './MatchParts'
import { scoreLine, useScoreShown } from './LiveHome'
import { useContainer } from './Components'
import { t } from './Texts'
import type { StringKey } from './Texts'
import css from './MatchStats.module.css'

/**
 * One line of the numbers: the label, each side's value, and which part of both together is the home side's. [left] and
 * [right] are the lengths of the bars, 0 to 1: a percentage as it is, a count against the larger of the two.
 */
export interface StatLine {
  label: string
  home: string
  away: string
  homeShare: number
  left: number
  right: number
}

export type Labels = (key: StringKey) => string

const isLine = (x: StatLine | null): x is StatLine => x !== null

export const line = (label: string, home: string, away: string, h: number, a: number, of: number = Math.max(h, a)): StatLine => ({
  label,
  home,
  away,
  homeShare: h + a <= 0 ? 0.5 : h / (h + a),
  left: of <= 0 ? 0 : h / of,
  right: of <= 0 ? 0 : a / of,
})

const count = (label: string, x: number | null, y: number | null): StatLine | null => (x === null && y === null ? null : line(label, String(x ?? 0), String(y ?? 0), x ?? 0, y ?? 0))

/** "28/41": how many worked and how many were tried, with the bars for what worked. */
function tries(label: string, x: Tries | null, y: Tries | null): StatLine | null {
  if (x === null && y === null) return null
  const text = (it: Tries | null) => `${it?.good ?? 0}/${it?.all ?? 0}`
  return line(label, text(x), text(y), x?.good ?? 0, y?.good ?? 0)
}

function possession(h: SideStats, a: SideStats, label: string): StatLine | null {
  // In the first minute ESPN says 0 and 0: no number yet, not "0% - 100%".
  if ((h.possession ?? 0) + (a.possession ?? 0) <= 0) return null
  // Rounded so the two add up to 100 (63.5 / 36.5 is 64% / 36%, not 64% / 37%).
  const hp = coerceIn(Math.round(h.possession ?? 100 - (a.possession ?? 50)), 0, 100)
  return line(label, `${hp}%`, `${100 - hp}%`, h.possession ?? 0, a.possession ?? 0, 100)
}

/** The lines worth showing first: those ESPN has a number for on at least one side. */
export function statLines(h: SideStats, a: SideStats, labels: Labels): StatLine[] {
  return [
    possession(h, a, labels('stat_possession')),
    count(labels('stat_shots'), h.shots, a.shots),
    count(labels('stat_on_target'), h.onTarget, a.onTarget),
    count(labels('stat_corners'), h.corners, a.corners),
    count(labels('stat_fouls'), h.fouls, a.fouls),
    count(labels('stat_yellow'), h.yellowCards, a.yellowCards),
  ].filter(isLine)
}

/** Numbers that belong together, under a heading; [note] says how a pair of them reads. */
export interface StatGroup {
  title: string | null
  lines: StatLine[]
  note?: string
}

/** All the numbers there are, by what they say: the ball, the attack, the passing, the defence and the cards. */
export function statGroups(h: SideStats, a: SideStats, labels: Labels): StatGroup[] {
  const n = (label: StringKey, x: number | null, y: number | null) => count(labels(label), x, y)
  const hp = h.passes?.percent ?? null
  const ap = a.passes?.percent ?? null
  const accuracy = hp === null && ap === null ? null : line(labels('stat_accuracy'), `${hp ?? 0}%`, `${ap ?? 0}%`, hp ?? 0, ap ?? 0, 100)
  const reds = (h.redCards ?? 0) + (a.redCards ?? 0) > 0 ? n('stat_red', h.redCards, a.redCards) : null
  const pairs = [tries(labels('stat_crosses'), h.crosses, a.crosses), tries(labels('stat_long_balls'), h.longBalls, a.longBalls)].filter(isLine)
  const group = (title: string | null, lines: Array<StatLine | null>, note?: string): StatGroup => ({ title, lines: lines.filter(isLine), note })
  return [
    group(null, [possession(h, a, labels('stat_possession'))]),
    group(labels('group_attack'), [
      n('stat_shots', h.shots, a.shots),
      n('stat_on_target', h.onTarget, a.onTarget),
      n('stat_blocked', h.blocked, a.blocked),
      n('stat_corners', h.corners, a.corners),
      n('stat_offsides', h.offsides, a.offsides),
    ]),
    group(labels('group_passing'), [n('stat_passes', h.passes?.all ?? null, a.passes?.all ?? null), accuracy, ...pairs], pairs.length === 0 ? undefined : labels('numbers_arrived')),
    group(labels('group_defence'), [
      n('stat_tackles', h.tackles?.all ?? null, a.tackles?.all ?? null),
      n('stat_interceptions', h.interceptions, a.interceptions),
      n('stat_clearances', h.clearances, a.clearances),
      n('stat_saves', h.saves, a.saves),
    ]),
    group(labels('group_discipline'), [n('stat_fouls', h.fouls, a.fouls), n('stat_yellow', h.yellowCards, a.yellowCards), reds]),
  ].filter((it) => it.lines.length > 0)
}

const words = (m: Moment): string => [m.minute, m.player].filter((x) => isNotBlank(x)).join(' ')

/** "⚽ 23' Pavlidis", "🟨 41' Tchouaméni": a goal or a card in the list to watch again. */
export function momentText(m: Moment): string {
  if (m.kind === MomentKind.GOAL) return '⚽ ' + goalText({ minute: m.minute, scorer: m.player, home: m.home, penalty: m.penalty, ownGoal: m.ownGoal })
  if (m.kind === MomentKind.YELLOW) return '🟨 ' + words(m)
  return '🟥 ' + words(m)
}

/** "23' Pavlidis (pen.)": a goal as the panel and the Live TV page write it. */
export function goalText(g: Goal): string {
  let s = g.minute
  if (s.length > 0) s += ' '
  s += ifBlank(g.scorer, () => '?')
  if (g.penalty) s += ' (P)'
  if (g.ownGoal) s += ' (OG)'
  return s
}

type MatchTab = 'OVERVIEW' | 'NUMBERS' | 'SHOTS' | 'LINE_UPS'
type Replay = ((moment: Moment) => void) | null
type Places = readonly [number | null, number | null]
/** Puts a line in the list of a panel: its key, how high it is in dp, and what it shows. */
export type Add = (key: string, size: number, node: ReactNode) => void

/**
 * A football match, kept up to date while it is open: ESPN's summary is cached for a minute. [solid]: over a page full
 * of words. [replay]: a goal or a card can be watched again on this channel.
 */
export function MatchPanel(p: { match: LiveSport.Match; solid?: boolean; replay?: Replay }): JSX.Element {
  const kind = Leagues.of(p.match.event.league)?.kind
  if (kind !== undefined && Game.has(kind)) return <GamePanelBody key={p.match.event.id} match={p.match} kind={kind} solid={p.solid === true} />
  return <MatchPanelBody key={p.match.event.id} match={p.match} solid={p.solid === true} replay={p.replay ?? null} />
}

function MatchPanelBody(p: { match: LiveSport.Match; solid: boolean; replay: Replay }): JSX.Element {
  const c = useContainer()
  const [m, setM] = useState(p.match)
  const [stats, setStats] = useState<MatchStats | null>(null)
  const [places, setPlaces] = useState<Places>([null, null])
  const [loaded, setLoaded] = useState(false)
  useLaunched(async (s) => {
    let cur = p.match
    for (;;) {
      cur = await s.guard(c.sport.fresh(cur))
      setM(cur)
      const st = await s.guard(c.sport.stats(cur))
      if (st !== null) setStats(st)
      setLoaded(true)
      if (cur.event.state === EventState.DONE) break
      await s.delay(30_000)
    }
  }, [])
  useLaunched(async (s) => {
    const league = Leagues.of(p.match.event.league)
    if (league === null) return
    const tables = await s.guard(c.sport.tables(league))
    const place = (team: Team | null): number | null => {
      for (const g of tables) for (const r of g.rows) if (r.teamId && team !== null && r.teamId === team.id) return r.rank
      return null
    }
    setPlaces([place(p.match.event.home), place(p.match.event.away)])
  }, [])
  const e = m.event
  const shown = useScoreShown(e)
  const groups = useMemo(() => (stats === null ? [] : statGroups(stats.home, stats.away, (k) => t(k))), [stats])
  const tabs: Array<[MatchTab, string]> = [['OVERVIEW', t('match_overview')]]
  if (shown && groups.length > 0) tabs.push(['NUMBERS', t('match_numbers')])
  if (shown && stats !== null && stats.shots.length > 0) tabs.push(['SHOTS', t('stat_shots')])
  if (stats !== null && (stats.homeLineUp ?? stats.awayLineUp) !== null) tabs.push(['LINE_UPS', t('lineups')])
  const [wanted, setWanted] = useState<MatchTab>('OVERVIEW')
  const tab: MatchTab = tabs.some((it) => it[0] === wanted) ? wanted : 'OVERVIEW'
  return (
    <MatchFrame
      m={m}
      shown={shown}
      solid={p.solid}
      tabs={tabs}
      tab={tab}
      onTab={setWanted}
      arrived={(stats !== null ? 1 : 0) + (shown && stats !== null && stats.shots.length > 0 ? 1 : 0)}
      ownKeys={tab === 'LINE_UPS'}
      foot={e.state === EventState.LIVE ? 'stats_source' : tab === 'SHOTS' ? 'shots_espn' : 'numbers_espn'}
      fill={(add) => {
        if (tab === 'OVERVIEW') addOverview(add, e, stats, shown, loaded, shown || e.state === EventState.PRE ? places : [null, null], p.replay)
        else if (tab === 'NUMBERS') addNumbers(add, groups)
        else if (tab === 'SHOTS') {
          add('map', 253, <ShotMap e={e} s={stats!} />)
          add('key', 27, <ShotKey />)
          const most = Football.shooters(stats!)
          if (most.length > 0) add('most', 30, <MatchSection text={t('shots_most')} />)
          most.forEach((it, i) => add('most' + i, 21, <ShooterLine p={it} />))
        } else add('line-ups', 800, <LineUps e={e} stats={stats!} shown={shown} />)
      }}
    />
  )
}

type GameTab = 'OVERVIEW' | 'NUMBERS' | 'PLAYERS' | 'LINE_UPS'

/** A basketball, American football, ice hockey or rugby game: who was likely to win when, all the numbers, every player. */
function GamePanelBody(p: { match: LiveSport.Match; kind: SportKind; solid: boolean }): JSX.Element {
  const c = useContainer()
  const [m, setM] = useState(p.match)
  const [stats, setStats] = useState<GameStats | null>(null)
  const [loaded, setLoaded] = useState(false)
  useLaunched(async (s) => {
    let cur = p.match
    for (;;) {
      cur = await s.guard(c.sport.fresh(cur))
      setM(cur)
      const st = await s.guard(c.sport.game(cur))
      if (st !== null) setStats(st)
      setLoaded(true)
      if (cur.event.state === EventState.DONE) break
      await s.delay(30_000)
    }
  }, [])
  const e = m.event
  const shown = useScoreShown(e)
  const groups = useMemo(() => (stats === null ? [] : gameGroups(stats, (k) => t(k))), [stats])
  const tabs: Array<[GameTab, string]> = [['OVERVIEW', t('match_overview')]]
  const playing = shown && e.state !== EventState.PRE && stats !== null
  if (playing && groups.length > 0) tabs.push(['NUMBERS', t('match_numbers')])
  if (playing && stats.home.tables.length + stats.away.tables.length > 0) tabs.push(['PLAYERS', t('game_players')])
  const lineUps: Fielded = { homeLineUp: stats?.home.lineUp ?? null, awayLineUp: stats?.away.lineUp ?? null }
  if ((lineUps.homeLineUp ?? lineUps.awayLineUp) !== null) tabs.push(['LINE_UPS', t('lineups')])
  const [wanted, setWanted] = useState<GameTab>('OVERVIEW')
  const tab: GameTab = tabs.some((it) => it[0] === wanted) ? wanted : 'OVERVIEW'
  return (
    <MatchFrame
      m={m}
      shown={shown}
      solid={p.solid}
      tabs={tabs}
      tab={tab}
      onTab={setWanted}
      arrived={(stats !== null ? 1 : 0) + (playing && stats.chance.length > 1 ? 1 : 0)}
      ownKeys={tab === 'LINE_UPS'}
      foot={e.state === EventState.LIVE ? 'stats_source' : 'numbers_espn'}
      fill={(add) => {
        if (tab === 'NUMBERS') addNumbers(add, groups)
        else if (tab === 'PLAYERS') addPlayers(add, e, stats!)
        else if (tab === 'LINE_UPS') add('line-ups', 800, <LineUps e={e} stats={lineUps} shown={shown} rugby />)
        else {
          if (playing) addGame(add, e, stats)
          const [homeForm, awayForm] = [stats?.home.form ?? [], stats?.away.form ?? []]
          if (homeForm.length + awayForm.length > 0) add('form', 56, <FormLine home={homeForm} away={awayForm} places={[null, null]} />)
          // How many they won and lost says who won this one too.
          const records: [string | null, string | null] = [stats?.home.record ?? null, stats?.away.record ?? null]
          if (shown && (records[0] ?? records[1]) !== null) add('record', 56, <Records kind={p.kind} home={records[0]} away={records[1]} />)
          else if (shown && !playing && homeForm.length + awayForm.length === 0) add('none', 41, <div className={css.none}>{loaded ? t('no_stats_yet') : '…'}</div>)
        }
      }}
    />
  )
}

/** The panel every match has: its header, the tabs, and under them what [fill] adds, which Down and Up read. */
function MatchFrame<T extends string>(p: {
  m: LiveSport.Match
  shown: boolean
  solid: boolean
  /** The first one has the large header, and the switch for results. */
  tabs: Array<[T, string]>
  tab: T
  onTab: (tab: T) => void
  fill: (add: Add) => void
  /** Goes up with everything that comes in later, above what is there already. */
  arrived: number
  /** What is under the tabs takes the remote itself. */
  ownKeys: boolean
  foot: StringKey
}): JSX.Element {
  const e = p.m.event
  const first = p.tab === p.tabs[0]![0]
  const hiding = useFlow(Scores.hide)
  const chip = useFocusRequester()
  const onTabs = useRef(false)
  useLaunched(async (s) => {
    await s.delay(80)
    chip.requestFocus()
  }, [])
  const list = useMemo(() => new LazyListState(), [p.tab])
  // What comes in later lands above what is there already, and a list stays with the line it was on: back to the top.
  useLayoutEffect(() => {
    void list.scrollToItem(0)
  }, [p.arrived])

  const items: Array<{ key: string; size: number; node: ReactNode }> = []
  const add: Add = (key, size, node) => items.push({ key, size, node })
  if (first && hiding && e.state !== EventState.PRE)
    add(
      'results',
      62,
      <div className={css.switch}>
        <ChoiceRow text={t('scores_show')} selected={false} onClick={() => Scores.toggle(e)} icon="Trophy" toggle={p.shown} detail={p.shown ? undefined : t('results_hidden')} />
      </div>,
    )
  p.fill(add)
  return (
    <FocusGroup
      className={floatingPanel + ' ' + css.panel + (p.solid ? ' ' + solidPanel : '')}
      focus={{ ...floatingPanelFocus, onPreviewKey: readsOn(list, () => onTabs.current || p.ownKeys, () => p.ownKeys) }}
      data-testid="match-panel"
    >
      <MatchHeader m={p.m} shown={p.shown} big={first} />
      <PanelTabs tabs={p.tabs} selected={p.tab} focus={chip} onSelect={p.onTab} onFocus={(it) => void (onTabs.current = it)} />
      <LazyColumn
        key={p.tab}
        state={list}
        count={items.length}
        itemKey={(i) => items[i]!.key}
        itemSize={(i) => items[i]!.size}
        contentPadding={{ bottom: 10 }}
        className={css.list}
      >
        {(i) => items[i]!.node}
      </LazyColumn>
      <PanelFoot text={t(p.foot)} />
    </FocusGroup>
  )
}

function addNumbers(add: Add, groups: StatGroup[]): void {
  groups.forEach((g, i) => {
    add('g' + i, g.title === null ? 8 : 30, g.title === null ? <div className={css.air} /> : <MatchSection text={g.title} note={g.note} />)
    g.lines.forEach((l) => add('g' + i + l.label, 23, <NumberLine l={l} />))
  })
}

function addOverview(add: Add, e: SportEvent, s: MatchStats | null, shown: boolean, loaded: boolean, places: Places, replay: Replay): void {
  const lines = shown && s !== null ? statLines(s.home, s.away, (k) => t(k)).slice(0, 3) : []
  if (shown && s !== null) {
    if (s.shots.length > 0)
      add(
        'top',
        153,
        <>
          <MatchSection text={t(e.state === EventState.LIVE ? 'match_on_top_live' : 'match_on_top')} note={t('match_on_top_note')} />
          <OnTopChart s={s} />
        </>,
      )
    // Newest first: the goal just scored is the one to see again.
    const again = replay !== null && s.moments.some((it) => it.at !== null) ? s.moments.slice().reverse() : []
    if (again.length > 0) {
      add('again', 30, <MatchSection text={t('match_moments')} />)
      again.forEach((mo, i) => {
        const team = mo.home ? e.home : e.away
        add(
          'm' + i,
          42,
          <div className={css.choice}>
            <ChoiceRow
              text={momentText(mo)}
              selected={false}
              onClick={() => {
                if (mo.at !== null) replay?.(mo)
              }}
              detail={team?.shortName ?? team?.name}
              icon="Replay"
              opens={mo.at !== null}
            />
          </div>,
        )
      })
    } else if (s.goals.length > 0 || s.redCards.length > 0)
      add(
        'events',
        40,
        <div className={css.events}>
          <Events s={s} home={true} />
          <Events s={s} home={false} />
        </div>,
      )
    if (lines.length > 0) add('three', 30, <MatchSection text={t('match_three')} />)
    lines.forEach((l, i) => add('three' + i, 23, <NumberLine l={l} />))
  }
  const placed = places[0] !== null || places[1] !== null
  if (placed || (s !== null && (s.homeForm.length > 0 || s.awayForm.length > 0)))
    add('form', 56, <FormLine home={s?.homeForm ?? []} away={s?.awayForm ?? []} places={places} />)
  if (shown && lines.length === 0) add('none', 42, <div className={css.none}>{loaded ? t('no_stats_yet') : '…'}</div>)
}

const NumberLine = ({ l }: { l: StatLine }): JSX.Element => (
  <DuelLine label={l.label} leftText={l.home} rightText={l.away} left={l.left} right={l.right} leftColor={HOME_BAR} rightColor={AWAY_BAR} />
)

/** Both sides' last matches, and their places in the table where those are known. */
function FormLine(p: { home: readonly Form[]; away: readonly Form[]; places: Places }): JSX.Element {
  const { places } = p
  return (
    <>
      <MatchSection text={t(places[0] !== null || places[1] !== null ? 'match_place_form' : 'match_last_five')} />
      <div className={css.form}>
        {places[0] !== null ? <span className={css.place + ' ' + css.placeHome}>{ordinal(places[0])}</span> : null}
        <FormChips form={p.home} />
        <span className={css.weight} />
        <FormChips form={p.away} />
        {places[1] !== null ? <span className={css.place + ' ' + css.placeAway}>{ordinal(places[1])}</span> : null}
      </div>
    </>
  )
}

/** The matches before this one, the last one at the right. */
function FormChips({ form }: { form: readonly Form[] }): JSX.Element {
  return (
    <>
      {form.map((f, i) => (
        <span key={i} className={css.chip + ' ' + (f === Form.WON ? css.won : f === Form.LOST ? css.lost : css.drawn)}>
          {t(f === Form.WON ? 'form_won' : f === Form.LOST ? 'form_lost' : 'form_drawn')}
        </span>
      ))}
    </>
  )
}

/** Each club's half in its own colour with the score between them; [big] on the first tab, one line on the others. */
function MatchHeader(p: { m: LiveSport.Match; shown: boolean; big: boolean }): JSX.Element {
  const { m, shown, big } = p
  const e = m.event
  const [left, right] = SportTile.colours(e.home, e.away)
  const day = dayLabel(e.start).trim() || t('today')
  const below = e.state === EventState.LIVE ? e.clock : e.state === EventState.DONE ? t('match_done') : day
  return (
    <div className={big ? css.header : css.slim} style={{ background: left }}>
      <svg className={css.half} viewBox="0 0 100 100" preserveAspectRatio="none">
        <polygon points="53.5,0 101,0 101,100 46.5,100" fill={right} />
      </svg>
      {big ? (
        <>
          <span className={css.faint + ' ' + css.faintHome}><Image src={e.home?.logo ?? null} scale="fit" className={css.fill} /></span>
          <span className={css.faint + ' ' + css.faintAway}><Image src={e.away?.logo ?? null} scale="fit" className={css.fill} /></span>
          <Club team={e.home} at={css.clubHome!} />
          <Club team={e.away} at={css.clubAway!} />
          <VersusMiddle
            above={e.state === EventState.LIVE ? <LiveBadge /> : <span className={css.above}>{e.state === EventState.PRE ? e.leagueName : `${e.leagueName} · ${day}`}</span>}
            score={scoreLine(m, shown)}
            big={shown || e.state === EventState.PRE}
            below={[below]}
          />
        </>
      ) : (
        <div className={css.slimRow}>
          <span className={css.slimCrest}><Image src={e.home?.logo ?? null} scale="fit" className={css.fill} /></span>
          <span className={css.slimName + ' ' + css.slimHome}>{e.home?.shortName ?? ''}</span>
          <span className={css.slimMiddle}>
            <span className={css.slimScore}>{scoreLine(m, shown)}</span>
            <span className={css.slimBelow}>{below}</span>
          </span>
          <span className={css.slimName + ' ' + css.slimAway}>{e.away?.shortName ?? ''}</span>
          <span className={css.slimCrest}><Image src={e.away?.logo ?? null} scale="fit" className={css.fill} /></span>
        </div>
      )}
    </div>
  )
}

function Club(p: { team: Team | null; at: string }): JSX.Element {
  return (
    <div className={css.club + ' ' + p.at}>
      <span className={css.crest}>{p.team?.logo ? <Image src={p.team.logo} scale="fit" className={css.fill} /> : p.team?.abbreviation ?? ''}</span>
      <span className={css.clubName}>{p.team?.shortName ?? p.team?.name ?? ''}</span>
    </div>
  )
}

/** One side's goals and red cards, in the order they happened. */
function Events(p: { s: MatchStats; home: boolean }): JSX.Element {
  return (
    <div className={css.side + ' ' + (p.home ? css.homeEvents : css.awayEvents)}>
      {p.s.goals
        .filter((it) => it.home === p.home)
        .map((g, i) => (
          <div key={'g' + i} className={css.event}>
            <EmojiText>{'⚽ ' + goalText(g)}</EmojiText>
          </div>
        ))}
      {p.s.redCards
        .filter((it) => it.home === p.home)
        .map((r, i) => (
          <div key={'r' + i} className={css.red}>
            <span className={css.redCard} />
            <span className={css.event}>{[r.minute, r.player].filter((x) => isNotBlank(x)).join(' ')}</span>
          </div>
        ))}
    </div>
  )
}
