import { useState } from 'react'
import { Follows } from '../data/sport/Follows'
import { Leagues, type League } from '../data/sport/Model'
import { RaceBoard } from '../data/sport/RaceBoard'
import { useFlow, useProduce } from '../kit/hooks'
import { nameOf, SPORTS } from '../ui/ClubsPanel'
import { useContainer } from '../ui/Components'
import { signOf } from '../ui/SportArt'
import { t } from '../ui/Texts'
import choices from './Choices.module.css'
import { Chip, Loading, PageBar, Scroller, Sheet, SheetLine, SheetSection } from './parts'

/** Your sports, clubs and drivers: the TV's panel (ui/ClubsPanel.tsx) as a page. */
export function ClubsPage(): JSX.Element {
  const c = useContainer()
  const mine = useFlow(c.follows.mine)
  const sports = Follows.sports(mine)
  const [one, setOne] = useState<string | null>(null)
  const [league, setLeague] = useState<League | null>(null)
  const followed = mine.find((it) => it.key === one)
  return (
    <Scroller>
      <PageBar title={t('clubs')} />
      <SheetSection title={t('clubs_sports')} />
      <div className={choices.chips}>
        {SPORTS.map((k) => (
          <Chip key={k.name} label={t(nameOf(k))} on={sports.has(k)} onTap={() => void c.follows.toggle(Follows.sportKey(k), k.name, null)} />
        ))}
      </div>
      {mine
        .filter((it) => !Follows.isSport(it))
        .map((it) => (
          <SheetLine key={it.key} icon="Star" label={it.name} detail={it.alerts ? t('clubs_alerts_on') : null} onTap={() => setOne(it.key)} />
        ))}
      <SheetSection title={t('clubs_choose')} />
      {Leagues.toFollow.map((it) => (
        <SheetLine key={it.code} icon={signOf(it.kind)} label={it.name} onTap={() => setLeague(it)} />
      ))}
      {followed !== undefined ? (
        <Sheet title={followed.name} onClose={() => setOne(null)}>
          <SheetLine icon="Notifications" label={t('clubs_alerts')} detail={t('clubs_alerts_detail')} on={followed.alerts} onTap={() => void c.follows.alerts(followed.key, !followed.alerts)} />
          <SheetLine
            icon="Star"
            label={t('unfollow')}
            on={false}
            onTap={() => {
              setOne(null)
              void c.follows.toggle(followed.key, followed.name, followed.logo)
            }}
          />
        </Sheet>
      ) : null}
      {league !== null ? <LeagueSheet league={league} onClose={() => setLeague(null)} /> : null}
    </Scroller>
  )
}

/** The clubs of a competition, or Formula 1's drivers: a tap follows one, or no longer. */
function LeagueSheet(p: { league: League; onClose: () => void }): JSX.Element {
  const c = useContainer()
  const { league } = p
  const mine = useFlow(c.follows.mine)
  const list = useProduce<Array<{ key: string; name: string; logo: string | null }> | null>(
    null,
    async () => {
      if (league === Leagues.f1) {
        return ((await c.sport.race()).standings?.drivers ?? []).map((it) => ({ key: Follows.driverKey(it.name), name: it.name, logo: RaceBoard.photo(it.name) }))
      }
      return (await c.sport.teams(league)).map((it) => ({ key: Follows.key(league.kind, it), name: it.name, logo: it.logo }))
    },
    [league],
  )
  return (
    <Sheet title={league.name} onClose={p.onClose}>
      {list === null ? <Loading /> : null}
      {list?.length === 0 ? <SheetLine label={t('clubs_none')} on={false} onTap={p.onClose} /> : null}
      {list?.map((it) => (
        <SheetLine key={it.key} label={it.name} on={mine.some((f) => f.key === it.key)} onTap={() => void c.follows.toggle(it.key, it.name, it.logo)} />
      ))}
    </Sheet>
  )
}
