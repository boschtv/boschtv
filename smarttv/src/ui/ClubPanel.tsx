/** ui/ClubPanel.kt: all of one followed club, what it played, what it plays next and who plays there. */
import { useRef, useState, type ReactNode } from 'react'
import { Clubs, type Club, type Member, type Role } from '../data/sport/Clubs'
import { Game } from '../data/sport/Game'
import { LiveSport } from '../data/sport/LiveSport'
import { EventState, SportKind, type SportEvent } from '../data/sport/Model'
import { Scores } from '../data/sport/Scores'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { useConst, useFlow, useLaunched, useProduce } from '../kit/hooks'
import { Image } from '../kit/Image'
import { LazyColumn } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { dayName } from '../player/TimelineClock'
import { floatingPanel, floatingPanelFocus, solidPanel, useContainer } from './Components'
import { PanelHead, ScoreLine } from './LeaguePanel'
import { MatchSection, PanelTabs, readsOn } from './MatchParts'
import { MatchPanel } from './MatchStats'
import { PanelOver } from './Notifications'
import { t } from './Texts'
import { placeOf, type ClubFacts } from './useSportStats'
import css from './LeaguePanel.module.css'

export type ClubTab = 'RESULTS' | 'COMING' | 'SQUAD'

/** The season of [club], again every minute while it plays, and its players. */
export function useClub(club: Club, facts: ClubFacts | null): { season: SportEvent[] | null; squad: Member[] } {
  const c = useContainer()
  const [season, setSeason] = useState<SportEvent[] | null>(facts !== null && facts.season.length > 0 ? facts.season : null)
  useLaunched(
    async (s) => {
      for (;;) {
        const all = await s.guard(c.sport.season(club))
        setSeason(all)
        if (!all.some((it) => it.state === EventState.LIVE)) break
        await s.delay(60_000)
      }
    },
    [club.key],
  )
  const squad = useProduce<Member[]>([], async (s, set) => set(await s.guard(c.sport.squad(club))), [club.key])
  return { season, squad }
}

export const roleName = (role: Role | null): string =>
  t(role === 'KEEPER' ? 'sport_stats_keepers' : role === 'DEFENDER' ? 'sport_stats_defenders' : role === 'MIDFIELDER' ? 'sport_stats_midfielders' : role === 'FORWARD' ? 'sport_stats_forwards' : 'sport_stats_players')

/** What stands in the place of a photo: the first letter of the last name. */
export const initial = (m: Member): string => m.name.slice(m.name.lastIndexOf(' ') + 1).slice(0, 1)

export function ClubPanel(p: { club: Club; facts: ClubFacts | null; onDone: () => void }): JSX.Element {
  const { club } = p
  const { season, squad } = useClub(club, p.facts)
  const tabs: Array<[ClubTab, string]> = [['RESULTS', t('sport_stats_results')], ['COMING', t('sport_stats_coming')]]
  if (squad.length > 0) tabs.push(['SQUAD', t('sport_stats_squad')])
  const [tab, setTab] = useState<ClubTab>('RESULTS')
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
  const lists = useConst(() => ({ RESULTS: new LazyListState(), COMING: new LazyListState(), SQUAD: new LazyListState() }))
  const list = lists[tab]
  const hiding = useFlow(Scores.hide)
  const opens = club.kind === SportKind.FOOTBALL || Game.has(club.kind)
  const picks = tab !== 'SQUAD' && (opens || (tab === 'RESULTS' && hiding))

  const items: Array<{ key: string; size: number; node: ReactNode }> = []
  const add = (key: string, size: number, node: ReactNode) => items.push({ key, size, node })
  if (tab === 'SQUAD') {
    const photos = squad.some((it) => it.photo !== null)
    const scorers = Clubs.scorers(squad)
    if (scorers.length > 0) add('scorers', 30, <MatchSection text={t('sport_stats_scorers')} />)
    scorers.forEach((m) => add('goals ' + m.id, 36, <MemberLine m={m} photos={photos} end={String(m.goals)} />))
    Clubs.byRole(squad).forEach(([role, members]) => {
      add('role ' + role, 30, <MatchSection text={roleName(role)} />)
      members.forEach((m) => add(m.id, 36, <MemberLine m={m} photos={photos} end={role === null ? m.position ?? '' : ''} />))
    })
  } else if (season !== null) {
    const shown = tab === 'RESULTS' ? Clubs.results(season) : Clubs.coming(season)
    if (shown.length === 0) add('nothing', 65, <div className={css.nothing}>{t('sport_stats_nothing')}</div>)
    shown.forEach((e) => {
      add('day ' + e.id, 30, <MatchSection text={dayName(e.start)} note={e.leagueName} />)
      add(
        e.id,
        34,
        <ScoreLine
          e={e}
          picks={picks}
          mine={false}
          focus={e.id === left ? line : null}
          onClick={() => {
            if (!opens) return void Scores.toggle(e)
            setLeft(e.id)
            setMatch(e)
          }}
        />,
      )
    })
  }
  return (
    <PanelOver onDone={() => (match === null ? p.onDone() : setMatch(null))}>
      {match !== null ? (
        <MatchPanel match={new LiveSport.Match(match, [])} solid />
      ) : (
        <FocusGroup className={floatingPanel + ' ' + solidPanel + ' ' + css.panel} focus={{ ...floatingPanelFocus, onPreviewKey: readsOn(list, () => onTabs.current && !picks) }} data-testid="club-panel">
          <PanelHead colour={club.color} logo={club.logo} name={club.name} line={placeOf(club, p.facts)}>
            <Image src={club.logo} scale="fit" className={css.sign} fallback={<div className={css.sign} />} />
          </PanelHead>
          <PanelTabs
            tabs={tabs}
            selected={tab}
            focus={chip}
            onFocus={(it) => void (onTabs.current = it)}
            onSelect={(it) => {
              if (tab === it) return
              setTab(it)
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

/** A player: the number, the photo ([photos]: the club has them) and the name, with [end] at the right. */
function MemberLine(p: { m: Member; photos: boolean; end: string }): JSX.Element {
  const { m } = p
  return (
    <div className={css.member}>
      <div className={css.number}>{m.number ?? ''}</div>
      {p.photos ? <div className={css.photo}>{m.photo !== null ? <Image src={m.photo} className={css.portrait} /> : initial(m)}</div> : null}
      <div className={css.memberName}>{m.name}</div>
      <div className={css.memberEnd}>{p.end}</div>
    </div>
  )
}
