/** ui/DartsPanel.kt: a darts tournament with one of its matches large at the top. */
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { DartsParser } from '../data/sport/DartsParser'
import type { LiveSport } from '../data/sport/LiveSport'
import { EventState } from '../data/sport/Model'
import { type Bout, type Face, type Run, type Session, type Side, Stage, type Tournament } from '../data/sport/Tournament'
import { distinct, distinctBy, mapNotNull, sortedBy, sortedWith, sumOf } from '../kit/collections'
import { Focusable, FocusGroup, useFocusRequester } from '../kit/focus/react'
import { useLaunched } from '../kit/hooks'
import { Image } from '../kit/Image'
import { LazyColumn } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { DP } from '../kit/stage'
import { LiveBadge } from '../player/LiveActivity'
import { dayTime, hm } from '../player/TimelineClock'
import { ChoiceRow, floatingPanel, floatingPanelFocus } from './components/Basics'
import { useContainer } from './Components'
import { languageName } from './LiveHome'
import { DuelLine, FactLine, MatchSection, oneDecimal, PanelFoot, PanelTabs, readsOn, share, TrendChart, VersusMiddle } from './MatchParts'
import { Texts, t } from './Texts'
import { AverageLine, BoutLine, type Add, addBouts, stageName, startText } from './TournamentPanel'
import css from './DartsPanel.module.css'

/** The two sides of a darts match, everywhere in its panel. */
const ONE = '#e0823d'
const TWO = '#5b9bff'

type DartsTab = 'CHANNELS' | 'OVERVIEW' | 'SETS' | 'DRAW' | 'AVERAGES'

const sameTwo = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((it) => b.indexOf(it) >= 0)
const names = (b: Bout): string[] => b.sides.map((it) => it.name)

/**
 * A darts tournament: one match large at the top, and under it how both got there, the sets, the draw and the best
 * averages. Another match, from the draw or a list, takes its place there. From the tile ([channels]) the first tab
 * has the channels it is on. Everything that gives a result away stays hidden until you ask for it.
 */
export function DartsPanel(p: { match: LiveSport.Match; tour: Tournament; session: Session | null; channels: boolean; onPick?: (version: LiveSport.Version) => void }): JSX.Element {
  const c = useContainer()
  const { match, tour, session } = p
  const versions = p.channels ? match.versions : []
  const [shown, setShown] = useState(false)
  // The match picked by who play it: read again every minute, it is another object each time.
  const [picked, setPicked] = useState<string[] | null>(null)
  const all = tour.bracket.slice()
  tour.sessions.forEach((it) => all.push(...it.bouts))
  const bout = (picked !== null ? all.find((b) => sameTwo(names(b), picked)) : undefined) ?? tour.opening(session)
  const result = shown && bout !== null && bout.state !== EventState.PRE && bout.one !== null && bout.one.score !== null && bout.two !== null && bout.two.score !== null

  const tabs: Array<[DartsTab, string]> = []
  if (versions.length > 0) tabs.push(['CHANNELS', t('channels')])
  if (tour.known) {
    tabs.push(['OVERVIEW', t('match_overview')])
    if (result && bout.one!.parts.length > 0) tabs.push(['SETS', t('darts_sets')])
    tabs.push(['DRAW', t('darts_draw')])
    if (tour.averages.length > 0) tabs.push(['AVERAGES', t('darts_averages')])
  }
  const [wanted, setWanted] = useState<DartsTab>(versions.length > 0 ? 'CHANNELS' : 'OVERVIEW')
  const tab: DartsTab = tabs.some((it) => it[0] === wanted) ? wanted : wanted === 'SETS' || tabs.length === 0 ? 'OVERVIEW' : tabs[0]![0]
  const first = useFocusRequester()
  const chip = useFocusRequester()
  useLaunched(async (s) => {
    await s.delay(80)
    ;(versions.length > 0 ? first : chip).requestFocus()
  }, [])
  const wantedFaces = distinct((bout === null ? [] : names(bout)).concat(...(shown ? tour.bracket.map(names) : [])))
  const [faces, setFaces] = useState<ReadonlyMap<string, Face>>(new Map<string, Face>())
  useLaunched(
    async (s) => {
      const more = await s.guard(c.sport.faces(wantedFaces))
      setFaces((old) => {
        const both = new Map(old)
        more.forEach((face, name) => both.set(name, face))
        return both
      })
    },
    [wantedFaces.join('|'), tour],
  )

  const list = useMemo(() => new LazyListState(), [tab, picked, shown])
  // Back to the tabs after something that changes what is under them.
  const [again, setAgain] = useState(0)
  useLaunched(
    async (s) => {
      if (again === 0) return
      await s.delay(40)
      chip.requestFocus()
      list.scrollToItem(0)
    },
    [again],
  )
  const onSwitch = useRef(false)
  const open = (b: Bout) => {
    setPicked(names(b))
    setWanted('OVERVIEW')
    setAgain((n) => n + 1)
  }

  const items: Array<{ key: string; size: number; node: ReactNode }> = []
  const add: Add = (key, size, node) => items.push({ key, size, node })
  const results = () =>
    add(
      'results',
      50,
      <div className={css.choice + ' ' + css.choiceFirst}>
        <ChoiceRow
          text={t('results_show')}
          selected={false}
          onClick={() => {
            setShown(!shown)
            if (tab !== 'CHANNELS') setAgain((n) => n + 1)
          }}
          focus={{ onFocusChanged: (it) => void (onSwitch.current = it.hasFocus) }}
          icon="Trophy"
          toggle={shown}
          detail={shown ? undefined : t('results_hidden')}
        />
      </div>,
    )

  if (tab === 'CHANNELS') {
    versions.forEach((v, i) =>
      add(
        'v/' + v.channel.family,
        i === 0 ? 50 : 44,
        <div className={css.choice + (i === 0 ? ' ' + css.choiceFirst : '')}>
          <ChoiceRow
            text={v.name}
            selected={false}
            onClick={() => p.onPick?.(v)}
            focus={i === 0 ? { requester: first } : undefined}
            icon="PlayArrow"
            opens
            detail={[languageName(v.language)?.replace(/^[()]+|[()]+$/g, '') ?? null, `${hm(v.start)} – ${hm(v.stop)}`].filter((x) => x !== null).join(' · ')}
          />
        </div>,
      ),
    )
    if (tour.known) results()
    addSession(add, tour, session, shown, open)
  } else if (!shown) {
    results()
    if (tab !== 'AVERAGES') addSession(add, tour, session, false, open)
  } else {
    if (tab === 'OVERVIEW') addOverview(add, tour, bout, result, session, open)
    else if (tab === 'SETS') addSets(add, bout!)
    else if (tab === 'DRAW') addDraw(add, tour, session, faces, open)
    else {
      const averages = tour.averages.slice(0, 16)
      add('avgTitle', 30, <MatchSection text={t('tournament_averages')} note={t('darts_three')} />)
      averages.forEach((a, i) =>
        add('avg' + i, 24, <div className={css.line}><AverageLine place={i + 1} name={a.name} average={a.average} best={averages[0]!.average} /></div>),
      )
    }
    results()
  }

  const onScreen = tab === 'DRAW' ? (shown ? ([] as string[]).concat(...tour.bracket.map(names)) : []) : tab === 'AVERAGES' || bout === null ? [] : names(bout)
  const slim = tab === 'DRAW' || tab === 'AVERAGES' || bout === null
  return (
    <FocusGroup
      className={floatingPanel + ' ' + css.panel}
      focus={{ ...floatingPanelFocus, onPreviewKey: readsOn(list, () => onSwitch.current && tab !== 'CHANNELS' && tab !== 'DRAW') }}
      data-testid="tournament-panel"
    >
      {slim ? <SlimHeader match={match} tour={tour} /> : <MatchHeader tour={tour} b={bout} result={result} shown={shown} faces={faces} />}
      {tabs.length > 1 ? <PanelTabs tabs={tabs} selected={tab} focus={chip} onSelect={setWanted} /> : null}
      <LazyColumn
        state={list}
        count={items.length}
        itemKey={(i) => items[i]!.key}
        itemSize={(i) => items[i]!.size}
        contentPadding={{ top: tabs.length > 1 ? 0 : 10, bottom: 10 }}
        className={css.list}
      >
        {(i) => items[i]!.node}
      </LazyColumn>
      {tour.known ? <PanelFoot text={footer(tour, mapNotNull(onScreen, (it) => faces.get(it) ?? null))} /> : null}
    </FocusGroup>
  )
}

/** "Updated 13:54 · Wikipedia, CC BY-SA 4.0 · Photos: Oche180 (CC BY 4.0)": only of the photos on screen. */
function footer(tour: Tournament, faces: Face[]): string {
  const by = distinct(faces.map((it) => `${it.by} (${it.licence})`))
  return [tour.updated !== null ? t('updated_at', dayTime(tour.updated)) : null, tour.credit, by.length > 0 ? t('photos_by', by.join(', ')) : null].filter((x) => x !== null).join(' · ')
}

/** What is played in this session and who meet after it. */
function addSession(add: Add, tour: Tournament, s: Session | null, shown: boolean, onOpen: (b: Bout) => void): void {
  const bouts = sortedBy(s?.bouts ?? [], (b) => (b.state === EventState.LIVE ? 0 : b.state === EventState.PRE ? 1 : 2))
  if (bouts.length > 0) {
    add('session', 30, <MatchSection text={t('tournament_session')} />)
    addBouts(card(add), 'b', bouts, shown, false, s, tour, onOpen)
  }
  const ahead: Bout[] = []
  tour.sessions.filter((it) => it.start > (s?.start ?? 0)).forEach((it) => ahead.push(...it.bouts.filter((b) => b.sides.length === 2)))
  if (ahead.length > 0) {
    add('aheadTitle', 30, <MatchSection text={t('tournament_ahead')} />)
    ahead.slice(0, 8).forEach((b, i) => add('ahead' + i, 24, <div className={css.line}><BoutLine b={b} tour={tour} /></div>))
  }
}

/** Lines that fill a whole panel elsewhere, here with the margin of a match panel and a little room between them. */
const card = (add: Add): Add => (key, size, node) => add(key, size + 6, <div className={css.card}>{node}</div>)

/* The header. */

function SlimHeader({ match, tour }: { match: LiveSport.Match; tour: Tournament }): JSX.Element {
  const last = tour.sessions[tour.sessions.length - 1]
  return (
    <div className={css.slim}>
      <div className={css.slimTop}>
        {match.event.state === EventState.LIVE ? <LiveBadge className={css.badge} /> : null}
        <span className={css.slimName}>{tour.name}</span>
      </div>
      <div className={css.slimPlace}>{[tour.place, last !== undefined ? t('until_day', dayOf(last.start)) : null].filter((x) => x !== null).join(' · ')}</div>
    </div>
  )
}

const days: { [lang: string]: Intl.DateTimeFormat } = {}

/** "3 Jan", the day first in every language, as in the Android app. */
function dayOf(ms: number): string {
  const lang = Texts.language
  const month = days[lang] || (days[lang] = new Intl.DateTimeFormat(lang, { month: 'short' }))
  const d = new Date(ms)
  return d.getDate() + ' ' + month.format(d)
}

function MatchHeader(p: { tour: Tournament; b: Bout; result: boolean; shown: boolean; faces: ReadonlyMap<string, Face> }): JSX.Element | null {
  const { tour, b, result, faces } = p
  const { one, two } = b
  if (one === null || two === null) return null
  const of = t('best_of_sets', 2 * DartsParser.toWin(b.stage, b.round) - 1)
  const below = [`${stageOne(b)} · ${of}`]
  // A score that people type in during the match: as of when.
  if (result && b.state === EventState.LIVE) {
    if (tour.updated !== null) below.push(t('updated_at', dayTime(tour.updated)))
  } else if (b.state === EventState.PRE && b.start > 0) below.push(b.id.indexOf('draw.') === 0 ? dayOf(b.start) : startText(tour, b, true))
  else if (b.state === EventState.DONE && !p.shown) below.push(t('race_done'))
  return (
    <div className={css.header}>
      <HeaderSide s={one} face={faces.get(one.name)} right={false} lost={result && two.winner} tour={tour} />
      <HeaderSide s={two} face={faces.get(two.name)} right lost={result && one.winner} tour={tour} />
      <VersusMiddle
        above={b.state === EventState.LIVE ? <LiveBadge /> : <span className={css.above}>{tour.name}</span>}
        score={result ? `${one.score} – ${two.score}` : t('versus')}
        big={result}
        below={below}
      />
    </div>
  )
}

/** A player at their side of the header: the photo fades out to the middle, the name over its dark foot. */
function HeaderSide(p: { s: Side; face: Face | undefined; right: boolean; lost: boolean; tour: Tournament }): JSX.Element {
  const { s, face, right, tour } = p
  const seeded = tour.bracket.some((b) => b.sides.some((it) => it.seed !== null))
  const big = <span className={css.initials}>{initials(s.name)}</span>
  return (
    <>
      <div className={css.photo + ' ' + (right ? css.photoRight : css.photoLeft)} style={{ opacity: p.lost ? 0.6 : 1 }}>
        {face !== undefined ? <Image src={face.url} alt={s.name} scale="crop" position="50% 12%" className={css.fill} fallback={big} /> : big}
        <span className={css.shade} />
      </div>
      <div className={css.who + ' ' + (right ? css.whoRight : css.whoLeft)}>
        <div className={css.name}>{s.last}</div>
        {s.seed !== null ? <div className={css.seed}>{t('seed_n', ordinal(s.seed))}</div> : seeded ? <div className={css.seed}>{t('unseeded')}</div> : null}
      </div>
    </>
  )
}

/** "27th", and "27e" in Dutch; the other languages say it with the number itself. */
function ordinal(n: number): string {
  if (Texts.language === 'nl') return n + 'e'
  if (Texts.language !== 'en') return String(n)
  const teen = n % 100 >= 11 && n % 100 <= 13
  return n + (teen ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th')
}

function initials(name: string): string {
  const words = name.split(' ').filter((it) => it.length > 0)
  return (words.length < 2 ? name.slice(0, 1) : words[0]!.slice(0, 1) + words[words.length - 1]!.slice(0, 1)).toUpperCase()
}

/** "Quarter-final": one match of it. */
const stageOne = (b: Bout): string => (b.stage === Stage.QUARTER_FINAL ? t('stage_quarter_one') : b.stage === Stage.SEMI_FINAL ? t('stage_semi_one') : stageName(b))

/* The tabs. */

/** How the two did: this match when it has a score, and the way both came to it. */
function addOverview(add: Add, tour: Tournament, b: Bout | null, result: boolean, session: Session | null, onOpen: (b: Bout) => void): void {
  const one = b?.one ?? null
  const two = b?.two ?? null
  if (b === null || one === null || two === null) return addSession(add, tour, session, true, onOpen)
  const a = tour.run(one.name, b)
  const z = tour.run(two.name, b)
  if (result) {
    if (one.parts.length > 0) {
      add('grid', 125, <div><MatchSection text={t('darts_set_by_set')} note={t('darts_legs_won')} /><SetGrid one={one} two={two} /></div>)
    }
    add(
      'match',
      52,
      <div className={css.match}>
        {one.parts.length > 0 ? <Legs a={sumOf(one.parts, (it) => it)} b={sumOf(two.parts, (it) => it)} /> : null}
        {one.average !== null && two.average !== null ? <Averages x={one.average} y={two.average} /> : null}
      </div>,
    )
  }
  const at = (it: Bout) => it.stage.ordinal + '/' + it.round
  const rounds = sortedWith(distinctBy(a.played.concat(z.played).map((it) => it.bout), at), (x, y) => x.stage.ordinal - y.stage.ordinal || x.round - y.round)
  const line = (r: Run) => rounds.map((round) => r.played.find((it) => at(it.bout) === at(round))?.own.average ?? null)
  const la = line(a)
  const lz = line(z)
  if (la.concat(lz).some((it) => it !== null)) {
    add(
      'chart',
      result ? 112 : 134,
      <div>
        <MatchSection text={t('darts_by_round')} note={t('darts_three')} />
        <TrendChart
          one={{ name: one.last, color: ONE, values: la }}
          two={{ name: two.last, color: TWO, values: lz }}
          labels={rounds.map((it) => shortStage(it.stage, it.round))}
          height={result ? 82 : 104}
        />
      </div>,
    )
  }
  if (a.played.length > 0 && z.played.length > 0) {
    add(
      'run',
      99,
      <div>
        <MatchSection text={t('darts_tournament')} />
        {a.average !== null && z.average !== null ? <Averages x={a.average} y={z.average} /> : null}
        <Totals label={t('darts_sets')} a={a.sets} b={z.sets} />
        {a.legs !== null && z.legs !== null ? <Totals label={t('darts_legs')} a={a.legs} b={z.legs} /> : null}
      </div>,
    )
  }
  const known = fact(tour, one, two)
  if (known !== null) add('fact', 41, <FactLine lead={known[0]} text={known[1]} />)
}

const Averages = (p: { x: number; y: number }): JSX.Element => (
  <DuelLine label={t('darts_average')} leftText={oneDecimal(p.x)} rightText={oneDecimal(p.y)} left={p.x / 110} right={p.y / 110} leftColor={ONE} rightColor={TWO} />
)

const Legs = (p: { a: number; b: number; label?: string }): JSX.Element => (
  <DuelLine label={p.label ?? t('darts_legs')} leftText={String(p.a)} rightText={String(p.b)} left={share(p.a, p.b)} right={share(p.b, p.a)} leftColor={ONE} rightColor={TWO} />
)

/** Won and lost by each: "14–3". */
const Totals = (p: { label: string; a: [number, number]; b: [number, number] }): JSX.Element => (
  <DuelLine
    label={p.label}
    leftText={p.a[0] + '–' + p.a[1]}
    rightText={p.b[0] + '–' + p.b[1]}
    left={share(p.a[0], p.a[1])}
    right={share(p.b[0], p.b[1])}
    leftColor={ONE}
    rightColor={TWO}
  />
)

/** The rarest thing one of the two did this tournament. */
function fact(tour: Tournament, one: Side, two: Side): [string, string] | null {
  const nine = [one, two].find((it) => tour.perfect.has(it.name))
  if (nine !== undefined) return [t('fact_nine_lead'), t('fact_nine', nine.last)]
  const best = (tour.highest.get(two.name) ?? 0) > (tour.highest.get(one.name) ?? 0) ? two : one
  const times = tour.highest.get(best.name)
  if (times === undefined) return null
  return times > 1 ? [t('fact_high_times_lead', times), t('fact_high_times', best.last, times)] : [t('fact_high_lead'), t('fact_high', best.last)]
}

/** Under a chart there is little room: "Last 16" is the fourth of the rounds with a number. */
function shortStage(stage: Stage, round: number): string {
  if (stage === Stage.ROUND && round === 4) return t('stage_last16')
  if (stage === Stage.QUARTER_FINAL) return t('stage_quarter_short')
  if (stage === Stage.SEMI_FINAL) return t('stage_semi_short')
  return stageName(stage, round)
}

/** The legs of each set, in the colour of who won it. */
function SetGrid({ one, two }: { one: Side; two: Side }): JSX.Element {
  const n = Math.max(one.parts.length, two.parts.length)
  const sets: number[] = []
  for (let i = 0; i < n; i++) sets.push(i)
  return (
    <div className={css.grid}>
      <div className={css.gridRow}>
        <span className={css.gridName} />
        {sets.map((i) => <span key={i} className={css.gridHead}>{n > 7 ? i + 1 : t('darts_set', i + 1)}</span>)}
      </div>
      {([[one, two, ONE], [two, one, TWO]] as const).map(([s, other, color]) => (
        <div key={s.name} className={css.gridRow}>
          <span className={css.gridName}>{s.last}</span>
          {sets.map((i) => {
            const legs = s.parts[i] ?? 0
            const won = legs > (other.parts[i] ?? 0)
            return <span key={i} className={css.cell + (won ? ' ' + css.won : '') + (n > 9 ? ' ' + css.many : '')} style={won ? { background: color } : undefined}>{legs}</span>
          })}
        </div>
      ))}
    </div>
  )
}

/** Every set on its own line, with the score of the match after it. */
function addSets(add: Add, b: Bout): void {
  const one = b.one!.parts
  const two = b.two!.parts
  add('setsTitle', 30, <MatchSection text={t('darts_set_by_set')} note={t('darts_legs_won')} />)
  let x = 0
  let y = 0
  one.forEach((l, i) => {
    const r = two[i] ?? 0
    // A set that is still being played counts for nobody yet.
    if (Math.max(l, r) >= 3) {
      if (l > r) x++
      else y++
    }
    add('set' + i, 23, <Legs a={l} b={r} label={t('darts_set', i + 1) + ' · ' + x + '–' + y} />)
  })
  add('whole', 53, <div><MatchSection text={t('darts_whole_match')} /><Legs a={sumOf(one, (it) => it)} b={sumOf(two, (it) => it)} /></div>)
  if (b.one!.average !== null && b.two!.average !== null) add('wholeAverage', 23, <Averages x={b.one!.average} y={b.two!.average} />)
}

/** The draw from the last eight on, and under it the rounds before. */
function addDraw(add: Add, tour: Tournament, session: Session | null, faces: ReadonlyMap<string, Face>, onOpen: (b: Bout) => void): void {
  const drawn = tour.bracket.map(names)
  if (drawn.length > 0) add('bracket', 348, <Bracket all={tour.bracket} faces={faces} onOpen={onOpen} />)
  else addSession(add, tour, session, true, onOpen)
  tour.rounds.slice().reverse().forEach(([[stage, round], played]) => {
    const done = played.filter(
      (b) =>
        b.state === EventState.DONE &&
        b.sides.length === 2 &&
        !drawn.some((it) => sameTwo(it, names(b))) &&
        (drawn.length > 0 || !(session?.bouts.some((it) => it.id === b.id) ?? false)),
    )
    if (done.length === 0) return
    const key = 'r' + stage.ordinal + '/' + round
    add(key, 30, <MatchSection text={stageName(stage, round)} />)
    addBouts(card(add), key + '/', done, true, false, null, null, onOpen)
  })
}

const BOX_W = 122
const BOX_H = 66
const COLUMNS = [0, 145, 290]
/** Column and top of the four quarter-finals, the semi-finals and the final. */
const PLACES: ReadonlyArray<readonly [number, number]> = [[0, 30], [0, 110], [0, 190], [0, 270], [1, 70], [1, 230], [2, 150]]
const MEETS: ReadonlyArray<readonly [number, number, number]> = [[0, 1, 4], [2, 3, 5], [4, 5, 6]]

/** Quarter-finals, semi-finals and the final from left to right, with lines to who meets whom. */
function Bracket(p: { all: readonly Bout[]; faces: ReadonlyMap<string, Face>; onOpen: (b: Bout) => void }): JSX.Element {
  const middle = (i: number) => PLACES[i]![1] + BOX_H / 2
  const px = (dp: number) => dp * DP + 'px'
  const heads = [[0, t('stage_quarters_short')], [4, t('stage_semis_short')], [6, t('stage_final')]] as const
  return (
    <div className={css.bracket}>
      {heads.map(([i, name], column) => {
        const start = p.all[i]!.start
        return <span key={i} className={css.column} style={{ left: px(COLUMNS[column]!) }}>{start > 0 ? name + ' · ' + dayOf(start) : name}</span>
      })}
      <svg className={css.links} width={412 * DP} height={340 * DP} viewBox="0 0 412 340">
        {MEETS.map(([a, b, next]) => {
          const from = COLUMNS[PLACES[a]![0]]! + BOX_W
          const to = COLUMNS[PLACES[next]![0]]!
          const half = (from + to) / 2
          return <path key={next} d={`M${from} ${middle(a)}H${half}V${middle(b)}M${from} ${middle(b)}H${half}M${half} ${middle(next)}H${to}`} fill="none" stroke="#6f76a3" strokeWidth={1.5} />
        })}
      </svg>
      {p.all.map((b, i) => {
        const style = { left: px(COLUMNS[PLACES[i]![0]]!), top: px(PLACES[i]![1]) }
        const sides = (
          <>
            <BracketSide s={b.one} b={b} faces={p.faces} />
            <div className={css.rule} />
            <BracketSide s={b.two} b={b} faces={p.faces} />
          </>
        )
        return b.sides.length < 2 ? (
          <div key={i} className={css.box} style={style}>{sides}</div>
        ) : (
          <Focusable key={i} className={css.box} style={style} onClick={() => p.onOpen(b)}>{sides}</Focusable>
        )
      })}
    </div>
  )
}

function BracketSide({ s, b, faces }: { s: Side | null; b: Bout; faces: ReadonlyMap<string, Face> }): JSX.Element {
  if (s === null) {
    return (
      <div className={css.boxSide}>
        <span className={css.nobody} />
        <span className={css.toCome}>{t('to_come')}</span>
      </div>
    )
  }
  const lost = b.state === EventState.DONE && !s.winner
  const face = faces.get(s.name)
  // The score, and until there is one how high each was seeded.
  const score = b.state !== EventState.PRE ? s.score : null
  const small = <span className={css.small}>{initials(s.name)}</span>
  return (
    <div className={css.boxSide + (lost ? ' ' + css.lost : '')}>
      <span className={css.round}>{face !== undefined ? <Image src={face.url} scale="crop" position="50% 8%" className={css.fill} fallback={small} /> : small}</span>
      <span className={css.boxName}>{s.last}</span>
      {score !== null ? <span className={css.boxScore}>{score}</span> : s.seed !== null ? <span className={css.boxSeed}>{s.seed}</span> : null}
    </div>
  )
}
