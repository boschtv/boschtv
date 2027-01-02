/** ui/TournamentPanel.kt: a tournament, everything about it in one panel; darts and fight nights have their own. */
import { useState, type ReactNode } from 'react'
import { Bout, Session, Side, Stage, type Tournament } from '../data/sport/Tournament'
import { EventState, SportKind } from '../data/sport/Model'
import type { LiveSport } from '../data/sport/LiveSport'
import { distinctBy, sortedBy } from '../kit/collections'
import { useConst, useLaunched } from '../kit/hooks'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { Image } from '../kit/Image'
import { Key, type KeyEvent } from '../kit/keys'
import { LazyColumn } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { Lines } from '../kit/Lines'
import { DP } from '../kit/stage'
import { LiveBadge } from '../player/LiveActivity'
import { dayTime, hm } from '../player/TimelineClock'
import { ChoiceRow, floatingPanel, floatingPanelFocus, PanelSection, solidPanel } from './components/Basics'
import { useContainer } from './Components'
import { DartsPanel } from './DartsPanel'
import { endingText, FightPanel } from './FightPanel'
import { languageName } from './LiveHome'
import { oneDecimal } from './MatchParts'
import { Tap } from './PanelShell'
import { t } from './Texts'
import css from './TournamentPanel.module.css'

/**
 * A tournament or fight night: the channels it is on (from its tile; the player leaves them out), what is played
 * now and next, and the results, averages and rounds. What is over stays hidden until you ask for it: you may
 * still want to watch it.
 */
export function TournamentPanel(p: { m: LiveSport.Match; channels: boolean; players?: string[]; /** Over a page, not over video. */ solid?: boolean; onPick?: (version: LiveSport.Version) => void }): JSX.Element | null {
  const c = useContainer()
  const [match, setMatch] = useState(p.m)
  useLaunched(async (s) => {
    let cur = match
    for (;;) {
      await s.delay(60_000)
      cur = await s.guard(c.sport.fresh(cur))
      setMatch(cur)
    }
  }, [p.m.event.id])
  const [shown, setShown] = useState(false)
  const [onSwitch, setOnSwitch] = useState(false)
  const first = useFocusRequester()
  useLaunched(async (s) => {
    await s.delay(80)
    first.requestFocus()
  }, [])
  const list = useConst(() => new LazyListState())
  const e = match.event
  const tour = e.tournament
  if (tour === null) return null
  const now = Date.now()
  const versions = p.channels ? match.versions : []
  const session = tour.sessions.find((it) => it.start === e.start) ?? tour.session(now)
  if (tour.kind === SportKind.DARTS) return <DartsPanel match={match} tour={tour} session={session} channels={p.channels} players={p.players} solid={p.solid} onPick={p.onPick} />
  if (tour.kind === SportKind.FIGHTING) return <FightPanel match={match} tour={tour} session={session} channels={p.channels} solid={p.solid} onPick={p.onPick} />
  const items: Array<{ key: string; size: number; node: ReactNode }> = []
  const add: Add = (key, size, node) => items.push({ key, size, node })
  const main = session?.bouts[session.bouts.length - 1]
  add(
    'head',
    100,
    <div className={css.head}>
      <div className={css.kicker}>
        {e.state === EventState.LIVE ? <LiveBadge className={css.badge} /> : null}
        <span className={'text-labelLarge ' + css.kickerText}>{[main !== undefined ? stageName(main) : null, dayTime(e.start)].filter((x) => x !== null).join(' · ').toUpperCase()}</span>
      </div>
      <Lines max={2} className={'text-headlineMedium ' + css.title}>{tour.name}</Lines>
      {tour.place !== null ? <div className={'text-bodyMedium ' + css.place}>{tour.place}</div> : null}
    </div>,
  )
  versions.forEach((v, i) => {
    add(
      'v/' + v.channel.family,
      56,
      <ChoiceRow
        text={v.name}
        selected={false}
        onClick={() => p.onPick?.(v)}
        focus={i === 0 ? { requester: first } : undefined}
        icon="PlayArrow"
        opens
        detail={[languageName(v.language)?.replace(/^[()]+|[()]+$/g, '') ?? null, `${hm(v.start)} – ${hm(v.stop)}`].filter((x) => x !== null).join(' · ')}
      />,
    )
  })
  if (tour.known) {
    add(
      'results',
      56,
      <ChoiceRow
        text={t('results_show')}
        selected={false}
        onClick={() => setShown(!shown)}
        focus={{ requester: versions.length === 0 ? first : null, onFocusChanged: (it) => setOnSwitch(it.hasFocus) }}
        icon="Trophy"
        toggle={shown}
        detail={shown ? undefined : t('results_hidden')}
      />,
    )
  }
  const order = (b: Bout) => (b.state === EventState.LIVE ? 0 : b.state === EventState.PRE ? 1 : 2)
  const bouts = sortedBy(session?.bouts ?? [], order)
  if (bouts.length > 0) {
    add('session', 20, <PanelSection text={t('tournament_session')} />)
    addBouts(add, 'b', bouts.slice(0, MOST), shown, false, session, tour)
  }
  const ahead: Bout[] = []
  tour.sessions.filter((it) => it.start > (session?.start ?? now)).forEach((it) => ahead.push(...it.bouts.filter((b) => b.sides.length === 2)))
  if (ahead.length > 0) {
    add('aheadTitle', 20, <PanelSection text={t('tournament_ahead')} />)
    ahead.slice(0, 8).forEach((b, i) => add('ahead' + i, 24, <BoutLine b={b} tour={tour} />))
  }
  if (shown) {
    const averages = tour.averages.slice(0, 10)
    if (averages.length > 0) {
      add('avgTitle', 20, <PanelSection text={t('tournament_averages')} />)
      const best = averages[0]!.average
      averages.forEach((a, i) => add('avg' + i, 24, <AverageLine place={i + 1} name={a.name} average={a.average} best={best} />))
    }
    // The latest round first: who is still in it.
    for (const [[stage, round], all] of tour.rounds.slice().reverse()) {
      const done = all.filter((b) => b.state === EventState.DONE && !(session?.bouts.some((it) => it.id === b.id) ?? false) && b.sides.length === 2)
      if (done.length === 0) continue
      add('r' + stage.ordinal + '/' + round, 20, <PanelSection text={stageName(stage, round)} />)
      addBouts(add, 'r' + stage.ordinal + '/' + round + '/', done.slice(0, MOST), true, false, null)
    }
  }
  const source = tour.credit ?? 'ESPN'
  if (tour.known) add('source', 30, <div className={'text-labelMedium lines ' + css.source}>{t('tournament_source', source)}</div>)
  // The switch is the last line to select. From there Down reads on, and Up comes back before it moves.
  const onPreviewKey = (k: KeyEvent): boolean => {
    const dir = k.key === Key.DPAD_DOWN ? 1 : k.key === Key.DPAD_UP ? -1 : 0
    if (dir === 0) return false
    if (!onSwitch || (dir < 0 && list.scroll <= 0)) return false
    if (k.action === 'down') list.animateScrollToItem(0, (list.scroll + dir * 320) / DP)
    return true
  }
  return (
    <FocusGroup className={floatingPanel + ' ' + css.panel + (p.solid === true ? ' ' + solidPanel : '')} focus={{ ...floatingPanelFocus, onPreviewKey }} data-testid="tournament-panel">
      <LazyColumn
        state={list}
        count={items.length}
        itemKey={(i) => items[i].key}
        itemSize={(i) => items[i].size}
        spacing={6}
        contentPadding={{ start: 24, end: 24, top: 22, bottom: 22 }}
        className={css.list}
      >
        {(i) => items[i].node}
      </LazyColumn>
    </FocusGroup>
  )
}

/** A day of a Grand Slam has some sixty matches: the ones after these say little. */
const MOST = 32

/** Puts a line in a panel's list: its key, about how high it is in dp, and what it shows. */
export type Add = (key: string, size: number, node: ReactNode) => void

/** [session]: what is played now; without it these are the matches of a round that is over, and the heading above them has said so. With [onOpen] a match can be selected. */
export function addBouts(
  add: Add,
  key: string,
  all: Bout[],
  shown: boolean,
  card: boolean,
  session: Session | null,
  tour: Tournament | null = null,
  onOpen?: (b: Bout) => void,
): void {
  const mixed = distinctBy(all, (it) => it.stage.ordinal + '/' + it.round).length > 1
  all.forEach((b, i) => {
    const main = card && i === 0
    // Only what the headings above do not say yet: a session of one round needs no "Round 3" on every match.
    const about = [main ? t('main_event') : null, b.group ?? (session !== null && mixed && b.stage !== Stage.CARD ? stageName(b) : null), b.court].filter((x) => x !== null)
    const how = shown ? (b.card?.ending?.how ?? null) : null
    const time =
      session === null || b.state === EventState.LIVE ? null : b.state === EventState.DONE ? (how !== null ? endingText(how) : t('race_done')) : tour?.kind === SportKind.DARTS ? startText(tour, b) : b.start !== session.start ? hm(b.start) : null
    add(key + i, main ? 104 : 80, <BoutCard b={b} shown={shown} big={main} about={about.join(' · ')} time={time} onOpen={b.sides.length === 2 ? onOpen : undefined} />)
  })
}

/** One match: both players under each other with their sets, and the legs or games of each set. [shown]: with the result. */
function BoutCard(p: { b: Bout; shown: boolean; big: boolean; about: string; time: string | null; onOpen?: (b: Bout) => void }): JSX.Element {
  const { b, about, time, onOpen } = p
  const result = p.shown && b.state !== EventState.PRE
  const cls = css.card + (p.big ? ' ' + css.bigCard : '')
  const lines = (
    <>
      {b.state === EventState.LIVE || about.length > 0 || time !== null ? (
        <div className={css.about}>
          {b.state === EventState.LIVE ? <LiveBadge className={css.badge} /> : null}
          <span className={'text-labelMedium ' + css.aboutText}>{about}</span>
          {time !== null ? <span className={'text-labelMedium ' + css.time}>{time}</span> : null}
        </div>
      ) : null}
      <SideLine s={b.one} other={b.two} result={result} big={p.big} />
      <SideLine s={b.two} other={b.one} result={result} big={p.big} />
    </>
  )
  return onOpen ? <Tap className={cls} onTap={() => onOpen(b)}>{lines}</Tap> : <div className={cls}>{lines}</div>
}

function SideLine(p: { s: Side | null; other: Side | null; result: boolean; big: boolean }): JSX.Element {
  const { s, other, result, big } = p
  const lost = result && other?.winner === true
  return (
    <div className={css.side + (big ? ' ' + css.bigSide : '')}>
      {s !== null && s.flag !== null ? <Image src={s.flag} alt={s.country ?? ''} scale="crop" className={big ? css.bigFlag : css.flag} /> : null}
      <span className={(big ? 'text-titleLarge ' : 'text-bodyMedium ') + css.name} style={{ color: lost || s === null ? 'var(--ink-muted)' : 'var(--ink-text)', fontWeight: result && s?.winner === true ? 700 : undefined }}>
        {s?.name ?? '–'}
      </span>
      {s !== null && s.record !== null ? <span className={'text-bodyMedium ' + css.record}>{s.record}</span> : null}
      {result && s !== null ? (
        <>
          {s.average !== null ? <span className={'text-bodySmall ' + css.average}>{oneDecimal(s.average)}</span> : null}
          {s.parts.map((n, i) => (
            <span key={i} className={'text-bodyMedium ' + css.part + ((s.tiebreaks[i] ?? null) !== null ? ' ' + css.broken : '')} style={{ color: n > (other?.parts[i] ?? 0) ? 'var(--ink-soft)' : 'var(--ink-muted)' }}>
              {n}
              {(s.tiebreaks[i] ?? null) !== null ? <span className={css.tiebreak}>{s.tiebreaks[i]}</span> : null}
            </span>
          ))}
          {s.score !== null ? (
            <span className={'text-titleMedium ' + css.total} style={{ color: lost ? 'var(--ink-muted)' : 'var(--ink-text)' }}>
              {s.score}
            </span>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

/** When [b] starts: a time, or for a match that waits for another one on the same stage that it comes after it. [full]: with the names of that one. */
export function startText(tour: Tournament, b: Bout, full = false): string {
  const before = tour.before(b)
  if (before === null) return dayTime(b.start)
  if (before.state === EventState.DONE) return t('bout_next')
  if (full && before.one !== null && before.two !== null) return t('bout_after', `${before.one.last} – ${before.two.last}`)
  return t('bout_after_that')
}

/** A match of a later session: when, and who. */
export function BoutLine({ b, tour }: { b: Bout; tour: Tournament }): JSX.Element {
  return (
    <div className={css.line}>
      <span className={'text-bodyMedium ' + css.who}>{b.sides.map((it) => it.last).join(' – ')}</span>
      <span className={'text-bodyMedium ' + css.time}>{startText(tour, b)}</span>
    </div>
  )
}

/** A player's average over the tournament, with a bar against the best one's; all are close, so the bar starts at 70. */
export function AverageLine(p: { place: number; name: string; average: number; best: number }): JSX.Element {
  const width = Math.min(Math.max((p.average - 70) / Math.max(p.best - 70, 1), 0.04), 1)
  return (
    <div className={css.line}>
      <span className={'text-bodyMedium ' + css.rank}>{p.place}</span>
      <span className={'text-bodyMedium ' + css.playerName}>{p.name}</span>
      <span className={css.track}>
        <span className={css.fill} style={{ width: width * 100 + '%' }} />
      </span>
      <span className={'text-bodyMedium ' + css.value}>{oneDecimal(p.average)}</span>
    </div>
  )
}

/** "Round 2", "Quarter-finals": how far the tournament is. */
export function stageName(stage: Bout | Stage, round = 0): string {
  if (stage instanceof Bout) return stageName(stage.stage, stage.round)
  switch (stage) {
    case Stage.QUALIFYING:
      return t('stage_qualifying')
    case Stage.ROUND:
      return t('stage_round', round)
    case Stage.QUARTER_FINAL:
      return t('stage_quarter')
    case Stage.SEMI_FINAL:
      return t('stage_semi')
    case Stage.FINAL:
      return t('stage_final')
    default:
      return t('fight_card')
  }
}
