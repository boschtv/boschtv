/** ui/ClubsPanel.kt: your clubs and drivers. */
import { useEffect, useState, type ReactNode } from 'react'
import type { Follow } from '../data/sport/Follows'
import { Follows } from '../data/sport/Follows'
import { Leagues, SportKind, type League } from '../data/sport/Model'
import { AlertChoice } from '../data/sport/AlertChoice'
import { MatchAlerts } from '../data/sport/MatchAlerts'
import { RaceBoard } from '../data/sport/RaceBoard'
import { useConst, useFlow, useLaunched, useProduce, useScope } from '../kit/hooks'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { LazyColumn } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { StatsLeagues } from '../data/sport/StatsLeagues'
import { Scores } from '../data/sport/Scores'
import { alertChoiceLines } from './AlertPanel'
import { DriverDot } from './Cameras'
import { ChoiceRow, floatingPanel, floatingPanelFocus, PanelSection, solidPanel } from './components/Basics'
import { useContainer } from './Components'
import { Crest, LeagueLogo } from './Moments'
import { PanelOver } from './Notifications'
import { signOf } from './SportArt'
import { t } from './Texts'
import css from './ClubsPanel.module.css'

/** Where the panel is: what you follow, the sports to show, one you follow, a sport's competitions, or a competition to choose from. */
type ClubsPage = { page: 'mine' } | { page: 'sports' } | { page: 'one'; key: string } | { page: 'in'; kind: SportKind } | { page: 'of'; league: League }

/** One to choose: a club, or a driver. */
interface Choice {
  key: string
  name: string
  logo: string | null
}

/**
 * Your sports, clubs and drivers. The sports you want to see first are one line on top; then who you follow, each
 * with its own switch for alerts (off until you put it on); below it the sports with clubs to follow. A sport opens
 * its competitions (the only one it has at once), to follow whole or to pick a club from.
 */
export function ClubsPanel(p: { onDone: () => void }): JSX.Element {
  const c = useContainer()
  const mine = useFlow(c.follows.mine)
  const [page, setPage] = useState<ClubsPage>({ page: 'mine' })
  /** The line that opened the page you come back from. */
  const [from, setFrom] = useState<string | null>(null)
  const [league, setLeague] = useState<string | null>(null)
  const back = () => {
    if (page.page === 'mine') p.onDone()
    else setPage(page.page === 'of' && StatsLeagues.of(page.league.kind).length > 1 ? { page: 'in', kind: page.league.kind } : { page: 'mine' })
  }
  const followed = page.page === 'one' ? mine.find((it) => it.key === page.key) : undefined
  const gone = page.page === 'one' && followed === undefined
  useEffect(() => {
    if (gone) setPage({ page: 'mine' })
  }, [gone])
  return (
    <PanelOver onDone={back}>
      {page.page === 'mine' ? (
        <Mine
          follows={mine}
          from={from}
          onPage={(key, to) => {
            setFrom(key)
            setLeague(null)
            setPage(to)
          }}
        />
      ) : page.page === 'sports' ? (
        <Sports follows={mine} />
      ) : page.page === 'in' ? (
        <Competitions
          kind={page.kind}
          from={league}
          onPick={(it) => {
            setLeague(it.code)
            setPage({ page: 'of', league: it })
          }}
        />
      ) : page.page === 'of' ? (
        <Pick key={page.league.code} league={page.league} mine={mine} onWhole={() => setPage({ page: 'one', key: Follows.leagueKey(page.league) })} />
      ) : followed !== undefined ? (
        <One f={followed} onGone={() => setPage({ page: 'mine' })} />
      ) : null}
    </PanelOver>
  )
}

interface Item {
  key: string
  size: number
  node: ReactNode
}

function Panel(p: { items: Item[]; state?: LazyListState; testId: string }): JSX.Element {
  const { items } = p
  return (
    <FocusGroup className={floatingPanel + ' ' + solidPanel + ' ' + css.panel} focus={floatingPanelFocus} data-testid={p.testId}>
      <LazyColumn
        state={p.state}
        count={items.length}
        itemKey={(i) => items[i].key}
        itemSize={(i) => items[i].size}
        spacing={5}
        contentPadding={{ start: 22, end: 22, top: 22, bottom: 22 }}
        className={css.list}
      >
        {(i) => items[i].node}
      </LazyColumn>
    </FocusGroup>
  )
}

function Mine(p: { follows: Follow[]; from: string | null; onPage: (key: string, to: ClubsPage) => void }): JSX.Element {
  const { follows, from } = p
  const mine = follows.filter((it) => !Follows.isSport(it))
  const chosen = Follows.sports(follows)
  const sports = SPORTS.filter((it) => chosen.has(it)).map((it) => t(nameOf(it)))
  const first = useFocusRequester()
  const keys = [SPORTS_LINE].concat(mine.map((it) => it.key)).concat(FOLLOWED_IN.map((it) => it.name))
  const start = from !== null && keys.indexOf(from) >= 0 ? from : keys[0]
  const list = useConst(() => new LazyListState())
  useLaunched(async (s) => {
    // The line may be further down than what is on screen: there first, else there is nothing to focus.
    const at = keys.indexOf(start) + 2
    if (at > 8) void list.scrollToItem(at - 3)
    await s.delay(80)
    first.requestFocus()
  }, [])
  const items: Item[] = [
    { key: 'title', size: 36, node: <div className="text-headlineMedium" style={{ color: 'var(--ink-text)' }}>{t('clubs')}</div> },
    { key: 'detail', size: 28, node: <div className={'text-bodyMedium lines ' + css.detail}>{t('clubs_detail')}</div> },
  ]
  items.push({
    key: SPORTS_LINE,
    size: 42,
    node: (
      <ChoiceRow
        text={t('clubs_sports')}
        selected={false}
        onClick={() => p.onPage(SPORTS_LINE, { page: 'sports' })}
        focus={start === SPORTS_LINE ? { requester: first } : undefined}
        icon="SportFootball"
        opens
        value={sports.length === 0 ? t('clubs_sports_all') : sports.length <= 2 ? sports.join(', ') : String(sports.length)}
      />
    ),
  })
  for (const f of mine) {
    items.push({
      key: f.key,
      size: 42,
      node: (
        <ChoiceRow
          text={f.name}
          selected={false}
          onClick={() => p.onPage(f.key, { page: 'one', key: f.key })}
          focus={f.key === start ? { requester: first } : undefined}
          leading={Follows.isLeague(f) ? <LeagueLogo league={Follows.leagueOf(f)} /> : <Face id={f.key} name={f.name} logo={f.logo} />}
          opens
          value={f.alerts ? t('clubs_alerts_on') : undefined}
        />
      ),
    })
  }
  items.push({ key: 'choose', size: 20, node: <PanelSection text={t('clubs_choose')} /> })
  for (const k of FOLLOWED_IN) {
    const leagues = StatsLeagues.of(k)
    const only = leagues.length === 1 ? leagues[0]! : null
    items.push({
      key: k.name,
      size: 42,
      node: (
        <ChoiceRow
          text={t(nameOf(k))}
          selected={false}
          onClick={() => p.onPage(k.name, only !== null ? { page: 'of', league: only } : { page: 'in', kind: k })}
          focus={k.name === start ? { requester: first } : undefined}
          icon={signOf(k)}
          opens
          value={only?.name}
        />
      ),
    })
  }
  return <Panel items={items} state={list} testId="clubs-panel" />
}

/** The competitions of one sport; [from] is the one you come back from. */
function Competitions(p: { kind: SportKind; from: string | null; onPick: (league: League) => void }): JSX.Element {
  const first = useFocusRequester()
  const leagues = StatsLeagues.of(p.kind)
  const at = Math.max(leagues.findIndex((it) => it.code === p.from), 0)
  const list = useConst(() => new LazyListState())
  useLaunched(async (s) => {
    if (at + 1 > 8) void list.scrollToItem(at - 2)
    await s.delay(80)
    first.requestFocus()
  }, [])
  const items: Item[] = [{ key: 'title', size: 46, node: <div className="text-headlineMedium" style={{ color: 'var(--ink-text)' }}>{t(nameOf(p.kind))}</div> }]
  leagues.forEach((l, i) =>
    items.push({
      key: l.code,
      size: 42,
      node: <ChoiceRow text={l.name} selected={false} onClick={() => p.onPick(l)} focus={i === at ? { requester: first } : undefined} leading={<LeagueLogo league={l} />} opens />,
    }),
  )
  return <Panel items={items} state={list} testId="clubs-in" />
}

/** The sports to put first; none chosen is all of them alike. */
function Sports(p: { follows: Follow[] }): JSX.Element {
  const c = useContainer()
  const first = useFocusRequester()
  const chosen = Follows.sports(p.follows)
  useLaunched(async (s) => {
    await s.delay(80)
    first.requestFocus()
  }, [])
  const items: Item[] = [
    { key: 'title', size: 36, node: <div className="text-headlineMedium" style={{ color: 'var(--ink-text)' }}>{t('clubs_sports')}</div> },
    { key: 'detail', size: 28, node: <div className={'text-bodyMedium lines ' + css.detail}>{t('clubs_sports_detail')}</div> },
  ]
  SPORTS.forEach((k, i) => {
    items.push({
      key: k.name,
      size: 42,
      node: (
        <ChoiceRow
          text={t(nameOf(k))}
          selected={chosen.has(k)}
          onClick={() => void c.follows.toggle(Follows.sportKey(k), k.name, null)}
          focus={i === 0 ? { requester: first } : undefined}
          icon={signOf(k)}
        />
      ),
    })
  })
  return <Panel items={items} testId="clubs-panel" />
}

const SPORTS_LINE = 'sports'

/** The sports to choose from, the most watched first. */
export const SPORTS = SportKind.entries.filter((it) => it !== SportKind.OTHER)

/** The sports with competitions to follow. */
export const FOLLOWED_IN = SPORTS.filter((it) => StatsLeagues.of(it).length > 0)

export function nameOf(k: SportKind): Parameters<typeof t>[0] {
  switch (k) {
    case SportKind.FOOTBALL: return 'sport_football'
    case SportKind.MOTORSPORT: return 'sport_motorsport'
    case SportKind.TENNIS: return 'sport_tennis'
    case SportKind.DARTS: return 'sport_darts'
    case SportKind.SNOOKER: return 'sport_snooker'
    case SportKind.CYCLING: return 'sport_cycling'
    case SportKind.GOLF: return 'sport_golf'
    case SportKind.BASKETBALL: return 'sport_basketball'
    case SportKind.ICE_HOCKEY: return 'sport_ice_hockey'
    case SportKind.HOCKEY: return 'sport_hockey'
    case SportKind.RUGBY: return 'sport_rugby'
    case SportKind.AMERICAN_FOOTBALL: return 'sport_american_football'
    case SportKind.FIGHTING: return 'sport_fighting'
    case SportKind.WINTER: return 'sport_winter'
    case SportKind.ATHLETICS: return 'sport_athletics'
    default: return 'sport_other'
  }
}

function One(p: { f: Follow; onGone: () => void }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const first = useFocusRequester()
  const { f } = p
  useLaunched(async (s) => {
    await s.delay(80)
    first.requestFocus()
  }, [])
  const key = MatchAlerts.followKey(f)
  const choice = useFlow(c.alerts.choices).get(key) ?? new AlertChoice()
  const hidden = useFlow(Scores.hide)
  const choices: Item[] = f.alerts
    ? alertChoiceLines(choice, Follows.sportOf(f), hidden, null, (it) => void scope.launch(() => c.alerts.choose(key, it))).map((node) => ({ key: String(node.key), size: 38, node }))
    : []
  const items: Item[] = [
    { key: 'title', size: 46, node: <div className={'text-headlineMedium ' + css.title}>{f.name}</div> },
    {
      key: 'alerts',
      size: 56,
      node: (
        <ChoiceRow
          text={t(Follows.isLeague(f) ? 'clubs_whole_alerts' : 'clubs_alerts')}
          selected={false}
          onClick={() =>
            scope.launch(async () => {
              if (!f.alerts) await c.alerts.begin(f)
              await c.follows.alerts(f.key, !f.alerts)
            })
          }
          focus={{ requester: first }}
          icon="Notifications"
          toggle={f.alerts}
          detail={f.alerts ? null : t('clubs_alerts_detail')}
        />
      ),
    },
    ...choices,
    {
      key: 'unfollow',
      size: 42,
      node: (
        <ChoiceRow
          text={t('unfollow')}
          selected={false}
          onClick={() => {
            p.onGone()
            void c.follows.toggle(f.key, f.name, f.logo)
          }}
          icon="Star"
        />
      ),
    },
  ]
  return <Panel items={items} testId="clubs-panel" />
}

/** A competition: all of it on top ([onWhole] once it is followed), then its clubs. */
function Pick(p: { league: League; mine: Follow[]; onWhole: () => void }): JSX.Element {
  const c = useContainer()
  const scope = useScope()
  const first = useFocusRequester()
  const { league, mine } = p
  const choices = useProduce<Choice[] | null>(
    null,
    async () => {
      if (league === Leagues.f1) {
        const drivers = (await c.sport.race()).standings?.drivers ?? []
        return drivers.map((it) => ({ key: Follows.driverKey(it.name), name: it.name, logo: RaceBoard.photo(it.name) }))
      }
      return (await c.sport.teams(league)).map((it) => ({ key: Follows.key(league.kind, it), name: it.name, logo: it.logo }))
    },
    [league],
  )
  useLaunched(async (s) => {
    await s.delay(80)
    first.requestFocus()
  }, [])
  const whole = Follows.leagueKey(league)
  const followed = mine.some((it) => it.key === whole)
  const items: Item[] = [{ key: 'title', size: 46, node: <div className={'text-headlineMedium ' + css.title}>{league.name}</div> }]
  items.push({
    key: 'whole',
    size: 42,
    node: (
      <ChoiceRow
        text={t('clubs_whole')}
        selected={false}
        onClick={() =>
          scope.launch(async () => {
            if (!followed) await c.follows.toggle(whole, league.name, null)
            p.onWhole()
          })
        }
        focus={{ requester: first }}
        leading={<LeagueLogo league={league} />}
        opens
      />
    ),
  })
  if (choices === null || choices.length === 0) {
    items.push({ key: 'wait', size: 28, node: <div className={'text-bodyMedium ' + css.detail}>{t(choices === null ? 'loading' : 'clubs_none')}</div> })
  }
  choices?.forEach((it) => {
    items.push({
      key: it.key,
      size: 42,
      node: (
        <ChoiceRow
          text={it.name}
          selected={mine.some((f) => f.key === it.key)}
          onClick={() => void c.follows.toggle(it.key, it.name, it.logo)}
          leading={<Face id={it.key} name={it.name} logo={it.logo} />}
        />
      ),
    })
  })
  return <Panel items={items} testId="clubs-panel" />
}

/** A club's crest, or a driver's face. */
function Face(p: { id: string; name: string; logo: string | null }): JSX.Element {
  return p.id.startsWith('DRIVER:') ? <DriverDot name={p.name} team="var(--ink-muted)" className={css.face} /> : <Crest logo={p.logo} />
}
