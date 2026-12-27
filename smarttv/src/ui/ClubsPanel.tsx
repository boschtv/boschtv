/** ui/ClubsPanel.kt: your clubs and drivers. */
import { useEffect, useState, type ReactNode } from 'react'
import type { Follow } from '../data/sport/Follows'
import { Follows } from '../data/sport/Follows'
import { Leagues, type League } from '../data/sport/Model'
import { RaceBoard } from '../data/sport/RaceBoard'
import { useConst, useFlow, useLaunched, useProduce, useScope } from '../kit/hooks'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { LazyColumn } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { DriverDot } from './Cameras'
import { ChoiceRow, floatingPanel, floatingPanelFocus, PanelSection } from './components/Basics'
import { useContainer } from './Components'
import { Crest } from './Moments'
import { PanelOver } from './Notifications'
import { signOf } from './SportArt'
import { t } from './Texts'
import css from './ClubsPanel.module.css'

/** Where the panel is: what you follow, one of those, or a competition to choose from. */
type ClubsPage = { page: 'mine' } | { page: 'one'; key: string } | { page: 'of'; league: League }

/** One to choose: a club, or a driver. */
interface Choice {
  key: string
  name: string
  logo: string | null
}

/**
 * Your clubs and drivers. What you follow stands on top, each with its own switch for alerts (off until you put it
 * on); below it the competitions, to pick a club from.
 */
export function ClubsPanel(p: { onDone: () => void }): JSX.Element {
  const c = useContainer()
  const mine = useFlow(c.follows.mine)
  const [page, setPage] = useState<ClubsPage>({ page: 'mine' })
  /** The line that opened the page you come back from. */
  const [from, setFrom] = useState<string | null>(null)
  const followed = page.page === 'one' ? mine.find((it) => it.key === page.key) : undefined
  const gone = page.page === 'one' && followed === undefined
  useEffect(() => {
    if (gone) setPage({ page: 'mine' })
  }, [gone])
  return (
    <PanelOver onDone={() => (page.page === 'mine' ? p.onDone() : setPage({ page: 'mine' }))}>
      {page.page === 'mine' ? (
        <Mine
          mine={mine}
          from={from}
          onPage={(key, to) => {
            setFrom(key)
            setPage(to)
          }}
        />
      ) : page.page === 'of' ? (
        <Pick key={page.league.code} league={page.league} mine={mine} />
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
    <FocusGroup className={floatingPanel + ' ' + css.panel} focus={floatingPanelFocus} data-testid={p.testId}>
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

function Mine(p: { mine: Follow[]; from: string | null; onPage: (key: string, to: ClubsPage) => void }): JSX.Element {
  const { mine, from } = p
  const first = useFocusRequester()
  const keys = mine.map((it) => it.key).concat(Leagues.toFollow.map((it) => it.code))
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
          leading={<Face id={f.key} name={f.name} logo={f.logo} />}
          opens
          value={f.alerts ? t('clubs_alerts_on') : undefined}
        />
      ),
    })
  }
  items.push({ key: 'choose', size: 20, node: <PanelSection text={t('clubs_choose')} /> })
  for (const l of Leagues.toFollow) {
    items.push({
      key: l.code,
      size: 42,
      node: (
        <ChoiceRow
          text={l.name}
          selected={false}
          onClick={() => p.onPage(l.code, { page: 'of', league: l })}
          focus={l.code === start ? { requester: first } : undefined}
          icon={signOf(l.kind)}
          opens
        />
      ),
    })
  }
  return <Panel items={items} state={list} testId="clubs-panel" />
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
  const items: Item[] = [
    { key: 'title', size: 46, node: <div className={'text-headlineMedium ' + css.title}>{f.name}</div> },
    {
      key: 'alerts',
      size: 56,
      node: (
        <ChoiceRow
          text={t('clubs_alerts')}
          selected={false}
          onClick={() => scope.launch(() => c.follows.alerts(f.key, !f.alerts))}
          focus={{ requester: first }}
          icon="Notifications"
          toggle={f.alerts}
          detail={t('clubs_alerts_detail')}
        />
      ),
    },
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

function Pick(p: { league: League; mine: Follow[] }): JSX.Element {
  const c = useContainer()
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
  }, [choices])
  const items: Item[] = [{ key: 'title', size: 46, node: <div className={'text-headlineMedium ' + css.title}>{league.name}</div> }]
  // Something for the remote to stand on while the list comes, or when it does not.
  if (choices === null || choices.length === 0) {
    items.push({ key: 'wait', size: 42, node: <ChoiceRow text={t(choices === null ? 'loading' : 'clubs_none')} selected={false} onClick={() => {}} focus={{ requester: first }} /> })
  }
  choices?.forEach((it, i) => {
    items.push({
      key: it.key,
      size: 42,
      node: (
        <ChoiceRow
          text={it.name}
          selected={mine.some((f) => f.key === it.key)}
          onClick={() => void c.follows.toggle(it.key, it.name, it.logo)}
          focus={i === 0 ? { requester: first } : undefined}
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
