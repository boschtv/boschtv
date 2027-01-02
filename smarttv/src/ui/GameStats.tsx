/**
 * ui/GameStats.kt: what the panel of a basketball, American football, ice hockey or rugby game shows: who was likely to win
 * when, the best players, the score by period, all the numbers and every player.
 */
import type { ReactNode } from 'react'
import type { BestPair, BestPlayer, Chance, GameScore, GameSide, GameStats, PlayerRow, PlayerTable, Scored } from '../data/sport/Game'
import { SportKind, type SportEvent, type Team } from '../data/sport/Model'
import { Image } from '../kit/Image'
import { DP } from '../kit/stage'
import { AWAY_BAR, HOME_BAR, WIDE, Words } from './MatchCharts'
import { MatchSection } from './MatchParts'
import { line, type Add, type Labels, type StatGroup, type StatLine } from './MatchStats'
import { t, type StringKey } from './Texts'
import css from './GameStats.module.css'

/** "10-17" or "20/31": how many worked and how many were tried. */
function pair(text: string | undefined): [number, number] | null {
  const m = /^(\d+)[-/](\d+)$/.exec(text ?? '')
  return m === null ? null : [Number(m[1]), Number(m[2])]
}

/** "39:10" as minutes, or the number there is. */
function amount(text: string): number {
  const clock = /^(\d+):(\d+)$/.exec(text)
  const n = clock === null ? parseFloat(text) : Number(clock[1]) + Number(clock[2]) / 60
  return n !== n ? 0 : n
}

/** All the numbers there are of [g], by what they say. */
export function gameGroups(g: GameStats, labels: Labels): StatGroup[] {
  const plain = (label: StringKey, name: string): StatLine | null => {
    const [h, a] = [g.home.numbers[name], g.away.numbers[name]]
    return h === undefined || a === undefined ? null : line(labels(label), h, a, amount(h), amount(a))
  }
  const of = (label: StringKey, h: [number, number] | null, a: [number, number] | null): StatLine | null => {
    if (h === null || a === null || h[1] + a[1] === 0) return null
    const part = (x: [number, number]): number => (x[1] === 0 ? 0 : x[0] / x[1])
    return line(labels(label), h.join('/'), a.join('/'), part(h), part(a), 1)
  }
  const tried = (label: StringKey, name: string): StatLine | null => of(label, pair(g.home.numbers[name]), pair(g.away.numbers[name]))
  const both = (side: GameSide, one: string, two: string): [number, number] | null => pair(`${side.numbers[one]}/${side.numbers[two]}`)
  // ESPN counts the sacks a side suffered: those are the other side's.
  const sacks = (): StatLine | null => {
    const [h, a] = [pair(g.home.numbers['sacksYardsLost']), pair(g.away.numbers['sacksYardsLost'])]
    return h === null || a === null ? null : line(labels('game_sacks'), String(a[0]), String(h[0]), a[0], h[0])
  }
  const penalties = (): StatLine | null => {
    const [h, a] = [pair(g.home.numbers['totalPenaltiesYards']), pair(g.away.numbers['totalPenaltiesYards'])]
    return h === null || a === null ? null : line(labels('game_penalty_yards'), String(h[1]), String(a[1]), h[1], a[1])
  }
  /** "0.440" is 44 per cent. */
  const percent = (label: StringKey, name: string): StatLine | null => {
    const [h, a] = [g.home.numbers[name], g.away.numbers[name]]
    if (h === undefined || a === undefined) return null
    const [x, y] = [Math.round(amount(h) * 100), Math.round(amount(a) * 100)]
    return line(labels(label), x + '%', y + '%', x, y, 100)
  }
  const group = (title: StringKey, lines: Array<StatLine | null>, note?: StringKey): StatGroup => ({
    title: labels(title),
    lines: lines.filter((it): it is StatLine => it !== null),
    note: note === undefined ? undefined : labels(note),
  })
  const all =
    g.kind === SportKind.RUGBY
      ? [
          group('rugby_scores', [plain('game_tries', 'tries'), plain('game_conversions', 'conversionGoals'), plain('game_penalty_goals', 'penaltyGoals')]),
          group('group_attack', [
            percent('stat_possession', 'possession'),
            percent('game_territory', 'territory'),
            plain('game_metres', 'metres'),
            plain('game_carries', 'runs'),
            plain('game_clean_breaks', 'cleanBreaks'),
            plain('game_defenders_beaten', 'defendersBeaten'),
            plain('stat_passes', 'passes'),
            plain('game_offloads', 'offload'),
          ]),
          group('group_defence', [plain('stat_tackles', 'tackles'), plain('game_missed_tackles', 'missedTackles'), plain('game_turnovers', 'turnoversConceded')]),
          group('game_set_pieces', [
            of('game_scrums', both(g.home, 'scrumsWon', 'scrumsTotal'), both(g.away, 'scrumsWon', 'scrumsTotal')),
            of('game_lineouts', both(g.home, 'lineoutsWon', 'totalLineouts'), both(g.away, 'lineoutsWon', 'totalLineouts')),
          ], 'game_won_of'),
          group('group_discipline', [plain('game_penalties_conceded', 'penaltiesConceded'), plain('stat_yellow', 'yellowCards'), plain('alerts_red_cards', 'redCards')]),
        ]
      : g.kind === SportKind.BASKETBALL
      ? [
          group('game_shooting', [
            tried('game_field_goals', 'fieldGoalsMade-fieldGoalsAttempted'),
            tried('game_threes', 'threePointFieldGoalsMade-threePointFieldGoalsAttempted'),
            tried('game_free_throws', 'freeThrowsMade-freeThrowsAttempted'),
          ], 'game_made'),
          group('game_points', [plain('game_in_paint', 'pointsInPaint'), plain('game_fast_break', 'fastBreakPoints'), plain('game_largest_lead', 'largestLead')]),
          group('game_play', [
            plain('game_rebounds', 'totalRebounds'),
            plain('game_offensive_rebounds', 'offensiveRebounds'),
            plain('game_assists', 'assists'),
            plain('game_steals', 'steals'),
            plain('game_blocks', 'blocks'),
            plain('game_turnovers', 'totalTurnovers'),
            plain('stat_fouls', 'fouls'),
          ]),
        ]
      : g.kind === SportKind.AMERICAN_FOOTBALL
        ? [
            group('game_yards', [
              plain('game_total_yards', 'totalYards'),
              plain('game_passing_yards', 'netPassingYards'),
              plain('game_rushing_yards', 'rushingYards'),
              plain('game_yards_per_play', 'yardsPerPlay'),
            ]),
            group('game_downs', [
              plain('game_first_downs', 'firstDowns'),
              tried('game_third_downs', 'thirdDownEff'),
              tried('game_fourth_downs', 'fourthDownEff'),
              tried('game_red_zone', 'redZoneAttempts'),
            ], 'game_made'),
            group('game_play', [plain('game_ball_time', 'possessionTime'), plain('game_turnovers', 'turnovers'), sacks(), penalties()]),
          ]
        : [
            group('group_attack', [
              plain('stat_shots', 'shotsTotal'),
              of('game_power_play', both(g.home, 'powerPlayGoals', 'powerPlayOpportunities'), both(g.away, 'powerPlayGoals', 'powerPlayOpportunities')),
              plain('game_faceoffs', 'faceoffsWon'),
            ]),
            group('game_play', [
              plain('game_hits', 'hits'),
              plain('game_blocked', 'blockedShots'),
              plain('game_takeaways', 'takeaways'),
              plain('game_giveaways', 'giveaways'),
              plain('game_penalty_minutes', 'penaltyMinutes'),
            ]),
          ]
  return all.filter((it) => it.lines.length > 0)
}

/** "Q3" or "2", and what comes after the normal periods: "OT", "2OT" and the shoot-out of ice hockey. */
export function periodName(kind: SportKind, n: number, quarter: (n: number) => string = (it) => t('game_quarter', it)): string {
  if (kind === SportKind.RUGBY) return String(n)
  const normal = kind === SportKind.ICE_HOCKEY ? 3 : 4
  if (n <= normal) return normal === 3 ? String(n) : quarter(n)
  if (normal === 3 && n === 5) return 'SO'
  return n === normal + 1 ? 'OT' : n - normal + 'OT'
}

/** How many periods the drawing and the table have room for: the normal ones, and overtime once it is there. */
export const periodsOf = (g: GameStats): number => Math.max(g.kind === SportKind.RUGBY ? 2 : g.kind === SportKind.ICE_HOCKEY ? 3 : 4, g.home.periods.length, g.away.periods.length)

const BEST: { [what: string]: StringKey } = {
  points: 'game_points',
  rebounds: 'game_rebounds',
  assists: 'game_assists',
  passingYards: 'game_passing_yards',
  rushingYards: 'game_rushing_yards',
  receivingYards: 'game_receiving_yards',
  saves: 'stat_saves',
}

const TABLE: { [what: string]: StringKey } = {
  passing: 'group_passing',
  rushing: 'game_rushing',
  receiving: 'game_receiving',
  defending: 'group_defence',
  skaters: 'game_skaters',
  goalies: 'game_goalies',
}

const SCORED: Record<Scored, StringKey> = {
  TRY: 'rugby_try',
  CONVERTED_TRY: 'rugby_converted',
  PENALTY_TRY: 'rugby_penalty_try',
  CONVERSION: 'rugby_conversion',
  PENALTY: 'rugby_penalty',
  DROP_GOAL: 'rugby_drop_goal',
}

const nameOf = (team: Team | null): string => team?.shortName ?? team?.name ?? ''

/** What the first tab shows under the switch for results. Only called with the score in sight. */
export function addGame(add: Add, e: SportEvent, g: GameStats): void {
  if (g.chance.length > 1)
    add(
      'chance',
      126,
      <>
        <MatchSection text={t('game_chance')} note={t('game_chance_note')} />
        <ChanceChart e={e} g={g} />
      </>,
    )
  if (g.best.length > 0) add('best', 30, <MatchSection text={t('game_best')} />)
  g.best.forEach((b) => add('best-' + b.what, 36, <BestLine b={b} />))
  if (g.home.periods.length > 0) add('periods', 72, <Periods e={e} g={g} />)
  if (g.scores.length > 0) add('scores', 30, <MatchSection text={t(g.kind === SportKind.RUGBY ? 'rugby_scores' : g.kind === SportKind.ICE_HOCKEY ? 'game_goals' : 'game_scores')} />)
  g.scores.forEach((s, i) => add('score' + i, 22, <ScoreLine e={e} g={g} s={s} />))
}

/** The players of both sides, the home side's first. */
export function addPlayers(add: Add, e: SportEvent, g: GameStats): void {
  ;[g.home, g.away].forEach((side, i) => {
    const team = nameOf(i === 0 ? e.home : e.away)
    side.tables.forEach((table) => {
      const what = TABLE[table.what]
      add(i + table.what, 30, <PlayerHead text={what === undefined ? team : `${team} · ${t(what)}`} table={table} />)
      table.rows.forEach((row, n) => add(i + table.what + n, 32, <PlayerLine row={row} columns={table.columns} />))
    })
  })
}

/** How wide the line of a [ChanceChart] is, in dp; the names stand to its right. */
const PLOT = 374
const MID = 41
const HIGH = 34

/** The chance each side had to win all through the game: above the middle the home side's, under it the away side's. */
function ChanceChart({ e, g }: { e: SportEvent; g: GameStats }): JSX.Element {
  const periods = periodsOf(g)
  const x = (c: Chance): number => (Math.min(c.at, periods) / periods) * PLOT
  const y = (c: Chance): number => MID - (c.home - 0.5) * 2 * HIGH
  const points = g.chance.map((c) => `${x(c).toFixed(1)},${y(c).toFixed(1)}`).join(' ')
  const last = g.chance[g.chance.length - 1]!
  const numbers: number[] = []
  for (let i = 1; i <= periods; i++) numbers.push(i)
  const halves = [
    { id: 'chance-home', from: 0, color: HOME_BAR },
    { id: 'chance-away', from: MID, color: AWAY_BAR },
  ]
  return (
    <div className={css.chance} data-wide>
      <svg className={css.drawing} width={WIDE * DP} height={94 * DP}>
        <g transform={`scale(${DP})`}>
          {numbers.slice(1).map((n) => (
            <line key={n} x1={((n - 1) / periods) * PLOT} x2={((n - 1) / periods) * PLOT} y1={4} y2={78} stroke="#ffffff" strokeOpacity={0.12} strokeWidth={1} />
          ))}
          {halves.map((h) => (
            <g key={h.id}>
              <clipPath id={h.id}>
                <rect x={0} y={h.from} width={PLOT + 4} height={MID} />
              </clipPath>
              <g clipPath={`url(#${h.id})`}>
                <polygon points={`${x(g.chance[0]!).toFixed(1)},${MID} ${points} ${x(last).toFixed(1)},${MID}`} fill={h.color} fillOpacity={0.24} />
                <polyline points={points} fill="none" stroke={h.color} strokeWidth={2} strokeLinejoin="round" />
              </g>
            </g>
          ))}
          <line x1={0} x2={PLOT} y1={MID} y2={MID} stroke="#ffffff" strokeOpacity={0.28} strokeWidth={1} />
        </g>
        <Words x={WIDE} y={14} size={11} anchor="end" className={css.team}>{e.home?.abbreviation ?? ''}</Words>
        <Words x={WIDE} y={MID + 3.5} size={10} anchor="end" className={css.axis}>50%</Words>
        <Words x={WIDE} y={76} size={11} anchor="end" className={css.team}>{e.away?.abbreviation ?? ''}</Words>
        {numbers.map((n) => (
          <Words key={n} x={((n - 0.5) / periods) * PLOT} y={91} size={10} anchor="middle" className={css.axis}>{periodName(g.kind, n)}</Words>
        ))}
      </svg>
    </div>
  )
}

/** Each side's best at one thing, with what it is between them and the better of the two in white. */
function BestLine({ b }: { b: BestPair }): JSX.Element {
  const [h, a] = [amount(b.home?.value ?? '0'), amount(b.away?.value ?? '0')]
  const label = BEST[b.what]
  return (
    <div className={css.best}>
      <Photo of={b.home} />
      <span className={css.bestName}>{b.home?.name ?? ''}</span>
      <span className={css.bestValue + ' ' + css.end + (h >= a ? ' ' + css.top : '')}>{b.home?.value ?? '–'}</span>
      <span className={css.bestWhat}>{label === undefined ? '' : t(label)}</span>
      <span className={css.bestValue + (a >= h ? ' ' + css.top : '')}>{b.away?.value ?? '–'}</span>
      <span className={css.bestName + ' ' + css.end}>{b.away?.name ?? ''}</span>
      <Photo of={b.away} />
    </div>
  )
}

/** A player cut out of his photo, standing on the line under him. */
const Photo = ({ of }: { of: BestPlayer | PlayerRow | null }): JSX.Element => <span className={css.photo}><Image src={of?.photo ?? null} scale="fit" className={css.fill} /></span>

/** How many each side won and lost this season. */
export function Records(p: { kind: SportKind; home: string | null; away: string | null }): JSX.Element {
  return (
    <>
      <MatchSection text={t('game_record')} note={t(p.kind === SportKind.ICE_HOCKEY ? 'game_record_hockey' : 'game_record_note')} />
      <div className={css.records}>
        <span>{(p.home ?? '').replace(/-/g, ' – ')}</span>
        <span>{(p.away ?? '').replace(/-/g, ' – ')}</span>
      </div>
    </>
  )
}

/** The points of both sides in every period, those of the side that won it in white. */
function Periods({ e, g }: { e: SportEvent; g: GameStats }): JSX.Element {
  const numbers: number[] = []
  for (let i = 0; i < periodsOf(g); i++) numbers.push(i)
  const row = (team: Team | null, mine: number[], other: number[]): ReactNode => (
    <div className={css.period}>
      <span className={css.periodTeam}>{nameOf(team)}</span>
      {numbers.map((i) => (
        <span key={i} className={css.points + (mine[i] !== undefined && mine[i]! > (other[i] ?? 0) ? ' ' + css.won : '')}>{mine[i] ?? '–'}</span>
      ))}
    </div>
  )
  return (
    <>
      <div className={css.head}>
        <span className={css.headText}>{t(g.kind === SportKind.RUGBY ? 'game_by_half' : g.kind === SportKind.ICE_HOCKEY ? 'game_by_period' : 'game_by_quarter').toUpperCase()}</span>
        {numbers.map((i) => <span key={i} className={css.headPeriod}>{periodName(g.kind, i + 1)}</span>)}
      </div>
      {row(e.home, g.home.periods, g.away.periods)}
      {row(e.away, g.away.periods, g.home.periods)}
    </>
  )
}

/** When a goal or touchdown came, whose it was and what it made the score. */
function ScoreLine({ e, g, s }: { e: SportEvent; g: GameStats; s: GameScore }): JSX.Element {
  return (
    <div className={css.scoreLine}>
      <span className={css.when}>{s.what === undefined ? periodName(g.kind, s.period) + ' · ' + s.clock : s.clock}</span>
      <span className={css.whose}>{(s.home ? e.home : e.away)?.abbreviation ?? ''}</span>
      <span className={css.by}>{[s.player, s.what === undefined ? '' : t(SCORED[s.what])].filter((it) => it !== '').join(' · ')}</span>
      <span className={css.now}>{`${s.homeScore} – ${s.awayScore}`}</span>
    </div>
  )
}

/** Minutes and seconds take more room than a count does. */
const TIME = 'TOI'

function PlayerHead({ text, table }: { text: string; table: PlayerTable }): JSX.Element {
  return (
    <div className={css.head}>
      <span className={css.headText + ' ' + css.headWide}>{text.toUpperCase()}</span>
      {table.columns.map((c) => <span key={c} className={css.column + (c === TIME ? ' ' + css.time : '')}>{c}</span>)}
    </div>
  )
}

function PlayerLine({ row, columns }: { row: PlayerRow; columns: readonly string[] }): JSX.Element {
  return (
    <div className={css.player}>
      <Photo of={row} />
      <span className={css.playerNumber}>{row.number ?? ''}</span>
      <span className={css.playerName}>{row.name}</span>
      {row.values.map((v, i) => <span key={i} className={css.value + (columns[i] === TIME ? ' ' + css.time : '')}>{v}</span>)}
    </div>
  )
}
