/** ui/FightPanel.kt: a fight night of the UFC or boxing, with one of its fights large at the top. */
import { useMemo, useRef, useState, type ReactNode } from 'react'
import type { End, Ending, Fight, Fighter, FightNumbers, Stance, Tries } from '../data/sport/Fight'
import type { LiveSport } from '../data/sport/LiveSport'
import { EventState } from '../data/sport/Model'
import { type Bout, type Face, type Session, type Side, type Tournament } from '../data/sport/Tournament'
import { distinct, mapNotNull } from '../kit/collections'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { useLaunched } from '../kit/hooks'
import { LazyColumn } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { LiveBadge } from '../player/LiveActivity'
import { dayTime, hm } from '../player/TimelineClock'
import { ChoiceRow, floatingPanel, floatingPanelFocus } from './components/Basics'
import { useContainer } from './Components'
import { PlayerPhoto } from './DartsPanel'
import { languageName } from './LiveHome'
import { DuelLine, FactLine, MatchSection, oneDecimal, PanelFoot, PanelTabs, readsOn, share, VersusMiddle } from './MatchParts'
import { t, type StringKey } from './Texts'
import { type Add, addBouts } from './TournamentPanel'
import css from './FightPanel.module.css'

/** The two in a fight, everywhere in its panel. */
const ONE = '#e0823d'
const TWO = '#5b9bff'

type FightTab = 'CHANNELS' | 'OVERVIEW' | 'NUMBERS' | 'CARD'

const ENDINGS: Record<Ending, StringKey> = {
  KO: 'end_ko',
  TKO: 'end_tko',
  STOPPED: 'end_stopped',
  DOCTOR: 'end_doctor',
  SUBMISSION: 'end_submission',
  RETIRED: 'end_retired',
  DISQUALIFIED: 'end_disqualified',
  UNANIMOUS: 'end_unanimous',
  MAJORITY: 'end_majority',
  SPLIT: 'end_split',
  DECISION: 'end_decision',
  DRAW: 'end_draw',
  NO_CONTEST: 'end_no_contest',
}

const ON_POINTS: Ending[] = ['UNANIMOUS', 'MAJORITY', 'SPLIT', 'DECISION', 'DRAW']

const STANCES: Record<Stance, StringKey> = { ORTHODOX: 'stance_orthodox', SOUTHPAW: 'stance_southpaw', SWITCH: 'stance_switch' }

/** "Split decision": how a fight ended. */
export const endingText = (how: Ending): string => t(ENDINGS[how])

/**
 * A fight night: one fight large at the top, the main event until you pick another from the card, and under it how
 * the two compare. Who won, the judges and the numbers stay hidden until you ask: you may still want to watch it.
 * From the tile ([channels]) the first tab has the channels it is on.
 */
export function FightPanel(p: { match: LiveSport.Match; tour: Tournament; session: Session | null; channels: boolean; onPick?: (version: LiveSport.Version) => void }): JSX.Element {
  const c = useContainer()
  const { match } = p
  const versions = p.channels ? match.versions : []
  const [shown, setShown] = useState(false)

  // A boxing night comes from the guide: who fight there is looked up here.
  const [night, setNight] = useState<Tournament | null>(null)
  useLaunched(async (s) => setNight(await s.guard(c.sport.night(p.tour))), [p.tour])
  const tour = night ?? p.tour
  const session = tour.sessions.find((it) => it.start === p.session?.start) ?? tour.sessions[0] ?? null
  const bouts = (session?.bouts ?? []).filter((it) => it.sides.length === 2)
  const main = bouts[bouts.length - 1] ?? null
  const [picked, setPicked] = useState<string | null>(null)
  const bout = bouts.find((it) => it.id === picked) ?? main

  const [facts, setFacts] = useState<[string, Fight | null] | null>(null)
  useLaunched(
    async (s) => {
      if (bout === null) return
      const known = await s.guard(c.sport.fight(tour, bout))
      setFacts([bout.id, known])
    },
    [bout?.id, tour],
  )
  const fight = bout !== null && facts !== null && facts[0] === bout.id ? facts[1] : null
  const [faces, setFaces] = useState<ReadonlyMap<string, Face>>(new Map<string, Face>())
  const boxers = tour.id.indexOf('fight.') === 0 && main !== null ? main.sides.map((it) => it.name) : []
  useLaunched(async (s) => {
    if (boxers.length > 0) setFaces(await s.guard(c.sport.faces(boxers, 'boxer')))
  }, [boxers.join('|')])

  const begun = bouts.some((it) => it.state !== EventState.PRE)
  const tabs: Array<[FightTab, string]> = []
  if (versions.length > 0) tabs.push(['CHANNELS', t('channels')])
  if (bout !== null) {
    tabs.push(['OVERVIEW', t('match_overview')])
    if (shown && fight !== null && fight.numbers !== null) tabs.push(['NUMBERS', t('match_numbers')])
    tabs.push(['CARD', t('fight_card')])
  }
  const [wanted, setWanted] = useState<FightTab>(versions.length > 0 ? 'CHANNELS' : 'OVERVIEW')
  const tab: FightTab = tabs.some((it) => it[0] === wanted) ? wanted : 'OVERVIEW'
  const first = useFocusRequester()
  const chip = useFocusRequester()
  // Without channels there is nothing to select until the card is in.
  const ready = versions.length > 0 || bout !== null
  useLaunched(async (s) => {
    if (!ready) return
    await s.delay(80)
    ;(versions.length > 0 ? first : chip).requestFocus()
  }, [ready])

  const list = useMemo(() => new LazyListState(), [tab, picked])
  // Back to the tabs after choosing another fight.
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
  const onTabs = useRef(false)
  const open = (b: Bout) => {
    setPicked(b.id)
    setWanted('OVERVIEW')
    setAgain((n) => n + 1)
  }

  const items: Array<{ key: string; size: number; node: ReactNode }> = []
  const add: Add = (key, size, node) => items.push({ key, size, node })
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
  } else if (bout !== null && tab !== 'NUMBERS' && begun) {
    add(
      'results',
      50,
      <div className={css.choice}>
        <ChoiceRow text={t('results_show')} selected={false} onClick={() => setShown(!shown)} icon="Trophy" toggle={shown} detail={shown ? undefined : t('results_hidden')} />
      </div>,
    )
  }
  if (bout === null) {
    if (night !== null) add('nothing', 41, <Nothing />)
  } else if (tab === 'OVERVIEW') addOverview(add, bout, fight, shown)
  else if (tab === 'NUMBERS') addNumbers(add, fight!.numbers![0], fight!.numbers![1])
  else if (tab === 'CARD') {
    const card: Add = (key, size, node) => add(key, size + 6, <div className={css.card}>{node}</div>)
    addBouts(card, 'b', bouts.slice().reverse(), shown, true, session, tour, open)
  }

  const large = bout !== null && tab !== 'CARD'
  return (
    <FocusGroup
      className={floatingPanel + ' ' + css.panel}
      focus={{ ...floatingPanelFocus, onPreviewKey: readsOn(list, () => onTabs.current) }}
      data-testid="tournament-panel"
    >
      {large ? <FightHeader b={bout} main={bout === main} fight={fight} faces={faces} shown={shown} /> : <NightHeader match={match} tour={tour} />}
      {tabs.length > 1 ? <PanelTabs tabs={tabs} selected={tab} focus={chip} onSelect={setWanted} onFocus={(it) => void (onTabs.current = it)} /> : null}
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
      {bout !== null ? <PanelFoot text={footer(tour, large ? mapNotNull(bout.sides, (it) => faces.get(it.name) ?? null) : [])} /> : null}
    </FocusGroup>
  )
}

/** "Updated 13:54 · Wikipedia, CC BY-SA 4.0 · Photos: Jane (CC BY 4.0)": only of the photos on screen. */
function footer(tour: Tournament, faces: Face[]): string {
  const by = distinct(faces.map((it) => `${it.by} (${it.licence})`))
  return [tour.updated !== null ? t('updated_at', dayTime(tour.updated)) : null, tour.credit ?? 'ESPN', by.length > 0 ? t('photos_by', by.join(', ')) : null].filter((x) => x !== null).join(' · ')
}

/* The header. */

function NightHeader({ match, tour }: { match: LiveSport.Match; tour: Tournament }): JSX.Element {
  return (
    <div className={css.slim}>
      <div className={css.slimTop}>
        {match.event.state === EventState.LIVE ? <LiveBadge className={css.badge} /> : null}
        <span className={css.name}>{tour.name}</span>
      </div>
      <div className={css.soft}>{[tour.place, dayTime(match.event.start)].filter((x) => x !== null).join(' · ')}</div>
    </div>
  )
}

function FightHeader(p: { b: Bout; main: boolean; fight: Fight | null; faces: ReadonlyMap<string, Face>; shown: boolean }): JSX.Element {
  const { b, fight, shown } = p
  const one = b.one!
  const two = b.two!
  const end = ended(b, fight)
  const rounds = b.card?.rounds ?? null
  const below = [[b.group, rounds !== null ? t('fight_rounds', rounds) : null].filter((x) => x !== null).join(' · ')].filter((x) => x.length > 0)
  if (b.state === EventState.PRE) below.push(dayTime(b.start))
  else {
    const last = (shown ? whenText(end) : null) ?? (b.state === EventState.DONE ? t('race_done') : null)
    if (last !== null) below.push(last)
  }
  return (
    <div data-testid="fight-header" className={css.header}>
      <FighterSide s={one} of={fight?.one ?? null} face={p.faces.get(one.name)} right={false} lost={shown && two.winner} />
      <FighterSide s={two} of={fight?.two ?? null} face={p.faces.get(two.name)} right lost={shown && one.winner} />
      <VersusMiddle above={b.state === EventState.LIVE ? <LiveBadge /> : <span className={css.soft}>{p.main ? t('main_event') : ''}</span>} score={t('versus')} big={false} below={below} />
    </div>
  )
}

/** A fighter at their side of the header: ESPN's cut-out or a photo from Wikipedia, with the name over its dark foot. */
function FighterSide(p: { s: Side; of: Fighter | null; face: Face | undefined; right: boolean; lost: boolean }): JSX.Element {
  const { s, right } = p
  const photo = p.of?.photo ?? null
  return (
    <>
      <PlayerPhoto s={s} face={p.face ?? (photo !== null ? { url: photo, by: '', licence: '' } : undefined)} right={right} lost={p.lost} />
      <div className={css.who + ' ' + (right ? css.whoRight : css.whoLeft)}>
        <div className={css.name}>{s.last}</div>
        {s.record !== null ? <div className={css.soft}>{s.record}</div> : null}
      </div>
    </>
  )
}

/* The tabs. */

/** How [b] ended or how far it is: boxing has that on the card, the UFC per fight. */
const ended = (b: Bout, fight: Fight | null) => fight?.end ?? b.card?.ending ?? null

/** "Round 2, 2:31": when it ended or how far it is. Null for one that went all the way. */
function whenText(end: End | null): string | null {
  if (end === null || end.round === null || (end.how !== null && ON_POINTS.indexOf(end.how) >= 0)) return null
  return t('fight_round', end.round) + (end.clock !== null ? ', ' + end.clock : '')
}

/** Who won and what the judges gave, when [shown]; then the two next to each other. */
function addOverview(add: Add, b: Bout, fight: Fight | null, shown: boolean): void {
  const one = b.one!
  const two = b.two!
  const end = ended(b, fight)
  if (shown && b.state === EventState.DONE) {
    const winner = one.winner ? one : two.winner ? two : null
    const how = end !== null && end.how !== null ? endingText(end.how) : null
    const lead = winner?.name ?? how
    if (lead !== null) {
      const text = [winner !== null ? how : null, whenText(end)].filter((x) => x !== null).join(' · ')
      add('result', 71, <div><MatchSection text={t('fight_result')} /><FactLine lead={lead} text={text} /></div>)
    }
    const judges = b.card?.judges ?? []
    if (judges.length > 0) {
      add(
        'judges',
        30 + judges.length * 23,
        <div>
          <MatchSection text={t('fight_judges')} />
          {judges.map((it, i) => <PairLine key={i} label={t('fight_judge', i + 1)} left={String(it[0])} right={String(it[1])} best={it[0] - it[1]} />)}
        </div>,
      )
    }
  }
  const tape = compared(b, fight)
  if (tape.length > 0) {
    add(
      'tape',
      30 + tape.length * 23,
      <div>
        <MatchSection text={t('fight_tape')} />
        {tape.map((it) => <PairLine key={it[0]} label={t(it[0])} left={it[1] ?? '–'} right={it[2] ?? '–'} best={0} />)}
      </div>,
    )
  }
  if (fight !== null && fight.titles.length > 0) add('titles', 41, <FactLine lead={t('fight_titles')} text={fight.titles.join(', ')} />)
  // Of the other fights of a boxing night often only the names.
  if (!shown && tape.length === 0) add('nothing', 41, <Nothing />)
}

const Nothing = (): JSX.Element => <div className={css.nothing}>{t('fight_nothing')}</div>

/** What is known of at least one of the two. */
function compared(b: Bout, fight: Fight | null): Array<[StringKey, string | null, string | null]> {
  const line = (label: StringKey, of: (f: Fighter) => string | null): [StringKey, string | null, string | null] => [
    label,
    fight !== null && fight.one !== null ? of(fight.one) : null,
    fight !== null && fight.two !== null ? of(fight.two) : null,
  ]
  const all: Array<[StringKey, string | null, string | null]> = [
    ['tape_record', b.one!.record, b.two!.record],
    line('tape_nickname', (f) => f.nickname),
    line('tape_age', (f) => (f.age !== null ? String(f.age) : null)),
    line('tape_height', (f) => (f.height !== null ? f.height + ' cm' : null)),
    line('tape_reach', (f) => (f.reach !== null ? f.reach + ' cm' : null)),
    line('tape_weight', (f) => (f.weight !== null ? oneDecimal(f.weight) + ' kg' : null)),
    line('tape_stance', (f) => (f.stance !== null ? t(STANCES[f.stance]) : null)),
  ]
  return all.filter((it) => it[1] !== null || it[2] !== null)
}

/** Something of both, with what it is in the middle. [best] above 0: the left one is ahead, below 0 the right one. */
function PairLine(p: { label: string; left: string; right: string; best: number }): JSX.Element {
  return (
    <div className={css.pair}>
      <span className={css.value + (p.best < 0 ? ' ' + css.less : '')}>{p.left}</span>
      <span className={css.label}>{p.label}</span>
      <span className={css.value + ' ' + css.end + (p.best > 0 ? ' ' + css.less : '')}>{p.right}</span>
    </div>
  )
}

/** What both did in the fight; only the UFC counts that. */
function addNumbers(add: Add, a: FightNumbers, z: FightNumbers): void {
  const count = (label: StringKey, x: number, y: number, text: (n: number) => string = String) => (
    <DuelLine label={t(label)} leftText={text(x)} rightText={text(y)} left={share(x, y)} right={share(y, x)} leftColor={ONE} rightColor={TWO} />
  )
  const part = (it: Tries) => (it[1] > 0 ? it[0] / it[1] : 0)
  const percent = (it: Tries) => Math.round(part(it) * 100) + '%'
  add(
    'strikes',
    168,
    <div>
      <MatchSection text={t('fight_strikes')} note={t('fight_significant')} />
      {count('fight_landed', a.strikes[0], z.strikes[0])}
      <DuelLine label={t('stat_accuracy')} leftText={percent(a.strikes)} rightText={percent(z.strikes)} left={part(a.strikes)} right={part(z.strikes)} leftColor={ONE} rightColor={TWO} />
      {count('fight_head', a.head, z.head)}
      {count('fight_body', a.body, z.body)}
      {count('fight_leg', a.leg, z.leg)}
      {count('fight_knockdowns', a.knockdowns, z.knockdowns)}
    </div>,
  )
  const clock = (n: number) => Math.floor(n / 60) + ':' + (n % 60 < 10 ? '0' : '') + (n % 60)
  add(
    'ground',
    99,
    <div>
      <MatchSection text={t('fight_ground')} />
      {count('fight_takedowns', a.takedowns[0], z.takedowns[0])}
      {count('fight_submissions', a.submissions, z.submissions)}
      {count('fight_control', a.control, z.control, clock)}
    </div>,
  )
}
