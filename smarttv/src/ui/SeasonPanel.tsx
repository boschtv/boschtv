/** ui/SeasonPanel.kt: the season of Formula 1, opened from the stats page. */
import { useRef, useState } from 'react'
import { EventState, Leagues } from '../data/sport/Model'
import type { RaceBoard } from '../data/sport/RaceBoard'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { useConst, useLaunched } from '../kit/hooks'
import { Key, type KeyEvent } from '../kit/keys'
import { LazyColumn } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { teamColour } from './Cameras'
import { floatingPanel, floatingPanelFocus, solidPanel, useContainer } from './Components'
import { LeagueHead } from './LeaguePanel'
import { PanelTabs, readsOn } from './MatchParts'
import { PanelOver } from './Notifications'
import { driverLines, raceLines, raceTimed, sourceLine, teamLines, type RaceLine } from './RacePanel'
import { t } from './Texts'
import css from './SeasonPanel.module.css'

/** What the panel of the season opens on: a card of the stats page each. */
export type RacePart = 'DRIVERS' | 'TEAMS' | 'WEEKEND'

/** The season of Formula 1: all drivers, all teams and the race weekend, each on its own tab. Opens on [part]. */
export function SeasonPanel(p: { first: RaceBoard; part: RacePart; onDone: () => void }): JSX.Element {
  const c = useContainer()
  const [board, setBoard] = useState(p.first)
  useLaunched(async (s) => {
    for (;;) {
      await s.delay(30_000)
      const fresh = await s.guard(c.sport.race())
      if (fresh.weekend.length > 0) setBoard(fresh)
    }
  }, [])
  const colour = (name: string): string => teamColour(board.team(name))
  const drivers = board.standings?.drivers ?? []
  const teams = board.standings?.constructors ?? []
  const tabs: Array<[RacePart, string]> = []
  if (drivers.length > 0) tabs.push(['DRIVERS', t('sport_stats_drivers')])
  if (teams.length > 0) tabs.push(['TEAMS', t('sport_stats_teams')])
  tabs.push(['WEEKEND', t(board.race?.state === EventState.DONE ? 'sport_stats_last_race' : 'sport_stats_next_race')])
  const [wanted, setWanted] = useState<RacePart>(p.part)
  const tab = tabs.some((it) => it[0] === wanted) ? wanted : tabs[0]![0]
  const onTabs = useRef(true)
  const chip = useFocusRequester()
  useLaunched(async (s) => {
    await s.delay(80)
    chip.requestFocus()
  }, [])
  const lists = useConst(() => ({ DRIVERS: new LazyListState(), TEAMS: new LazyListState(), WEEKEND: new LazyListState() }))
  const list = lists[tab]
  const [interval, setInterval] = useState(false)
  const switches = tab === 'WEEKEND' && raceTimed(board)
  const scrolls = readsOn(list, () => onTabs.current)
  const onPreviewKey = (k: KeyEvent): boolean => {
    if (!switches || k.key !== Key.DPAD_CENTER) return scrolls(k)
    if (k.action === 'down' && k.repeatCount === 0) setInterval(!interval)
    return true
  }
  const items: RaceLine[] = []
  const add = (key: string, size: number, node: RaceLine['node']) => items.push({ key, size, node })
  if (tab === 'DRIVERS') driverLines(add, board, drivers, colour)
  else if (tab === 'TEAMS') teamLines(add, teams)
  else raceLines(add, board, colour, interval, setInterval)
  sourceLine(add, board)
  // The lines of a table bring their own room at the sides.
  const side = tab === 'WEEKEND' ? 24 : 10
  return (
    <PanelOver onDone={p.onDone}>
      <FocusGroup className={floatingPanel + ' ' + solidPanel + ' ' + css.panel} focus={{ ...floatingPanelFocus, onPreviewKey }} data-testid="season-panel">
        <LeagueHead league={Leagues.f1} name={Leagues.f1.name} line={board.over ? t('sport_stats_final') : board.race !== null ? String(new Date(board.race.start).getFullYear()) : ''} />
        <PanelTabs tabs={tabs} selected={tab} focus={chip} onSelect={setWanted} onFocus={(on) => (onTabs.current = on)} />
        <LazyColumn
          key={tab}
          state={list}
          count={items.length}
          itemKey={(i) => items[i]!.key}
          itemSize={(i) => items[i]!.size}
          spacing={5}
          contentPadding={{ start: side, end: side, top: 10, bottom: 16 }}
          className={css.list}
        >
          {(i) => items[i]!.node}
        </LazyColumn>
      </FocusGroup>
    </PanelOver>
  )
}
