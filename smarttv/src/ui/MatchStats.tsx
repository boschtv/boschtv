/**
 * ui/MatchStats.kt: the match on the channel you are watching, as a panel: score, clock, who scored, red
 * cards, the goals and cards to watch again, and the numbers (possession, shots, corners ...).
 */
import { useState, type ReactNode } from 'react'
import { Scores } from '../data/sport/Scores'
import { EventState, MatchStats, MomentKind, type Goal, type Moment, type SideStats } from '../data/sport/Model'
import type { LiveSport } from '../data/sport/LiveSport'
import { useConst, useFlow, useLaunched } from '../kit/hooks'
import { FocusGroup, Focusable, useFocusRequester } from '../kit/focus/react'
import { EmojiText } from '../kit/Emoji'
import { Image } from '../kit/Image'
import { LazyColumn } from '../kit/lazy/LazyList'
import { Lines } from '../kit/Lines'
import { LazyListState } from '../kit/lazy/LazyListState'
import { coerceIn } from '../kit/collections'
import { DP } from '../kit/stage'
import { ifBlank, isNotBlank } from '../kit/strings'
import { dayLabel } from '../player/TimelineClock'
import { LiveBadge } from '../player/LiveActivity'
import { ChoiceRow, floatingPanel, floatingPanelFocus, PanelSection } from './components/Basics'
import { LineUpPanel, scrollsPast, type PanelBack } from './LineUps'
import { scoreLine, useScoreShown } from './LiveHome'
import { useContainer } from './Components'
import { t } from './Texts'
import type { StringKey } from './Texts'
import css from './MatchStats.module.css'

/** One line of the numbers: the label in the middle, each side's value, and a bar split by their share. */
export interface StatLine {
  label: string
  home: string
  away: string
  homeShare: number
}

/** The lines worth showing: those ESPN has a number for on at least one side. */
export function statLines(h: SideStats, a: SideStats, labels: (key: StringKey) => string): StatLine[] {
  function share(x: number | null, y: number | null): number {
    const hx = x ?? 0
    const ay = y ?? 0
    return hx + ay <= 0 ? 0.5 : hx / (hx + ay)
  }
  function count(label: StringKey, x: number | null, y: number | null): StatLine | null {
    return x === null && y === null ? null : { label: labels(label), home: String(x ?? 0), away: String(y ?? 0), homeShare: share(x, y) }
  }
  let possession: StatLine | null = null
  // In the first minute ESPN says 0 and 0: no number yet, not "0% - 100%".
  if ((h.possession ?? 0) + (a.possession ?? 0) > 0) {
    // Rounded so the two add up to 100 (63.5 / 36.5 is 64% / 36%, not 64% / 37%).
    const hp = coerceIn(Math.round(h.possession ?? 100 - (a.possession ?? 50)), 0, 100)
    possession = { label: labels('stat_possession'), home: `${hp}%`, away: `${100 - hp}%`, homeShare: share(h.possession, a.possession) }
  }
  const all = [
    possession,
    count('stat_shots', h.shots, a.shots),
    count('stat_on_target', h.onTarget, a.onTarget),
    count('stat_corners', h.corners, a.corners),
    count('stat_fouls', h.fouls, a.fouls),
    count('stat_yellow', h.yellowCards, a.yellowCards),
  ]
  return all.filter((x): x is StatLine => x !== null)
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

/**
 * The match on the channel you are watching: score, clock, who scored, red cards, and the numbers
 * (possession, shots, corners ...). Kept up to date while it is open: ESPN's summary is cached for a minute.
 */
export function MatchPanel(p: { match: LiveSport.Match; back: PanelBack; replay?: ((moment: Moment) => void) | null }): JSX.Element {
  return <MatchPanelBody key={p.match.event.id} match={p.match} back={p.back} replay={p.replay ?? null} />
}

interface PanelProps {
  match: LiveSport.Match
  back: PanelBack
  replay: ((moment: Moment) => void) | null
}

function MatchPanelBody(p: PanelProps): JSX.Element {
  const c = useContainer()
  const [lineUps, setLineUps] = useState(false)
  const [m, setM] = useState(p.match)
  const [stats, setStats] = useState<MatchStats | null>(null)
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
  if (stats !== null && lineUps) return <LineUpPanel e={m.event} stats={stats} />
  const openLineUps = () => {
    setLineUps(true)
    p.back.step = () => setLineUps(false)
  }
  return <MatchList m={m} stats={stats} loaded={loaded} replay={p.replay} onLineUps={openLineUps} />
}

function MatchList(p: {
  m: LiveSport.Match
  stats: MatchStats | null
  loaded: boolean
  replay: ((moment: Moment) => void) | null
  onLineUps: () => void
}): JSX.Element {
  const { m, stats, loaded, replay } = p
  const first = useFocusRequester()
  const firstMoment = useFocusRequester()
  const toResults = useFocusRequester()
  const hiding = useFlow(Scores.hide)
  const toLineUps = useFocusRequester()
  const e = m.event
  const shown = useScoreShown(e)
  const hasLineUps = stats !== null && (stats.homeLineUp ?? stats.awayLineUp) !== null
  // Newest first: the goal just scored is the one to see again.
  const moments = stats !== null ? stats.moments.slice().reverse() : []
  const canReplay = shown && replay !== null && moments.some((it) => it.at !== null)
  const results = hiding && e.state !== EventState.PRE
  useLaunched(async (s) => {
    await s.delay(80)
    ;(hasLineUps ? toLineUps : results ? toResults : canReplay ? firstMoment : first).requestFocus()
  }, [hasLineUps, canReplay && !hiding])
  const list = useConst(() => new LazyListState())
  const items: Array<{ key: string; size: number; node: ReactNode }> = []
  const add = (key: string, size: number, node: ReactNode) => items.push({ key, size, node })
  add(
    'head',
    20,
    <div className={css.head}>
      {e.state === EventState.LIVE ? <LiveBadge className={css.badge} /> : null}
      <div className={'text-labelLarge ' + css.league}>{[e.leagueName, m.versions[0]?.name].filter((it) => it !== undefined).join(' · ').toUpperCase()}</div>
    </div>,
  )
  add(
    'score',
    110,
    <div className={css.score}>
      <TeamSide logo={e.home?.logo ?? null} name={e.home?.shortName ?? e.home?.name ?? ''} />
      <div className={css.middle}>
        <div className={'text-displayMedium ' + css.scoreLine}>{scoreLine(m, shown)}</div>
        <div className={'text-titleMedium ' + css.clock} style={{ color: e.state === EventState.LIVE ? '#E5484D' : 'var(--ink-muted)' }}>
          {e.state === EventState.LIVE ? e.clock : e.state === EventState.DONE ? t('match_done') : dayLabel(e.start).trim() || t('today') /* the time stands above it */}
        </div>
      </div>
      <TeamSide logo={e.away?.logo ?? null} name={e.away?.shortName ?? e.away?.name ?? ''} />
    </div>,
  )
  if (shown && stats !== null && (stats.goals.length > 0 || stats.redCards.length > 0)) {
    add(
      'events',
      40,
      <div className={css.events}>
        <Events s={stats} home={true} />
        <span style={{ width: 16 * DP + 'px', flexShrink: 0 }} />
        <Events s={stats} home={false} />
      </div>,
    )
  }
  if (hasLineUps) {
    const formations = [stats?.homeLineUp?.formation, stats?.awayLineUp?.formation].filter((x): x is string => x !== null && x !== undefined).join(' – ')
    add(
      'lineups',
      56,
      <ChoiceRow text={t('lineups')} selected={false} onClick={p.onLineUps} focus={{ requester: toLineUps }} icon="Group" opens detail={formations.length > 0 ? formations : undefined} />,
    )
  }
  if (results) {
    add(
      'results',
      56,
      <ChoiceRow
        text={t('scores_show')}
        selected={false}
        onClick={() => Scores.toggle(e)}
        focus={hasLineUps ? undefined : { requester: toResults }}
        icon="Trophy"
        toggle={shown}
        detail={shown ? undefined : t('results_hidden')}
      />,
    )
  }
  if (canReplay) {
    add('moments', 20, <PanelSection text={t('match_moments')} />)
    moments.forEach((mo, i) => {
      const team = mo.home ? e.home : e.away
      add(
        'm' + i,
        42,
        <ChoiceRow
          text={momentText(mo)}
          selected={false}
          onClick={() => {
            if (mo.at !== null) replay?.(mo)
          }}
          focus={i === 0 ? { requester: firstMoment } : undefined}
          detail={team?.shortName ?? team?.name}
          icon="Replay"
          opens={mo.at !== null}
        />,
      )
    })
  }
  if (shown) {
    add('statsTitle', 30, <div className={'text-titleMedium ' + css.statsTitle}>{t('match_stats')}</div>)
    const lines = stats !== null ? statLines(stats.home, stats.away, (k) => t(k)) : []
    if (lines.length === 0) {
      add('none', 22, <div className={'text-bodyLarge lines ' + css.none}>{loaded ? t('no_stats_yet') : '…'}</div>)
    } else {
      lines.forEach((l, i) => add('s' + i, 30, <StatRow l={l} />))
    }
  }
  add('source', 30, <div className={'text-labelMedium lines ' + css.source}>{t('stats_source')}</div>)
  return (
    <FocusGroup className={floatingPanel + ' ' + css.panel} focus={{ ...floatingPanelFocus, onPreviewKey: scrollsPast(list) }} data-testid="match-panel">
      {/* Nothing to select: the panel itself holds the remote. */}
      <Focusable className={css.frame} focus={{ requester: first, canFocus: !hasLineUps && !results && !canReplay }} />
      <LazyColumn
        state={list}
        count={items.length}
        itemKey={(i) => items[i].key}
        keyless
        itemSize={(i) => items[i].size}
        spacing={6}
        contentPadding={{ start: 24, end: 24, top: 22, bottom: 22 }}
        className={css.lines}
      >
        {(i) => items[i].node}
      </LazyColumn>
    </FocusGroup>
  )
}

function TeamSide(p: { logo: string | null; name: string }): JSX.Element {
  return (
    <div className={css.team}>
      {p.logo !== null ? <Image src={p.logo} scale="fit" className={css.crest} /> : <div className={css.crest} />}
      <Lines max={2} className={'text-titleMedium ' + css.teamName}>{p.name}</Lines>
    </div>
  )
}

/** One side's goals and red cards, in the order they happened. */
function Events(p: { s: MatchStats; home: boolean }): JSX.Element {
  const rows: ReactNode[] = []
  p.s.goals.forEach((g, i) => {
    if (g.home === p.home)
      rows.push(
        <div key={'g' + i} className={'text-bodyMedium ' + css.event}>
          <EmojiText>{'⚽ ' + goalText(g)}</EmojiText>
        </div>,
      )
  })
  p.s.redCards.forEach((r, i) => {
    if (r.home === p.home)
      rows.push(
        <div key={'r' + i} className={css.red}>
          <div className={css.redCard} />
          <div className={'text-bodyMedium ' + css.event}>{[r.minute, r.player].filter((x) => isNotBlank(x)).join(' ')}</div>
        </div>,
      )
  })
  return <div className={css.sideEvents + ' ' + (p.home ? css.homeEvents : css.awayEvents)}>{rows}</div>
}

function StatRow(p: { l: StatLine }): JSX.Element {
  const h = coerceIn(p.l.homeShare, 0.02, 0.98)
  return (
    <div className={css.statRow}>
      <div className={css.statValues}>
        <div className={'text-titleSmall ' + css.statHome}>{p.l.home}</div>
        <div className={'text-bodySmall ' + css.statLabel}>{p.l.label}</div>
        <div className={'text-titleSmall ' + css.statAway}>{p.l.away}</div>
      </div>
      <div className={css.bar}>
        <div className={css.barHome} style={{ flexGrow: h }} />
        <div className={css.barAway} style={{ flexGrow: 1 - h }} />
      </div>
    </div>
  )
}
