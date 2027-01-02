import { useState } from 'react'
import { AlertChoice } from '../data/sport/AlertChoice'
import { MatchAlerts } from '../data/sport/MatchAlerts'
import { Follows, type Follow } from '../data/sport/Follows'
import { Leagues, type League, type SportKind } from '../data/sport/Model'
import { RaceBoard } from '../data/sport/RaceBoard'
import { SportTile } from '../data/sport/SportTile'
import { useFlow, useProduce } from '../kit/hooks'
import { StatsLeagues } from '../data/sport/StatsLeagues'
import { FOLLOWED_IN, nameOf, SPORTS } from '../ui/ClubsPanel'
import { useContainer } from '../ui/Components'
import { LeagueLogo } from '../ui/Moments'
import { SportPicture } from '../ui/Popup'
import { signOf } from '../ui/SportArt'
import { t } from '../ui/Texts'
import { colourOf } from '../ui/useSportStats'
import css from './Choices.module.css'
import { AlertLines } from './AlertSheet'
import { Chip, FromTv, Loading, PageBar, Scroller, Sheet, SheetLine, SheetSection, toneOf } from './parts'

/** Your sports, clubs and drivers: the TV's panel (ui/ClubsPanel.tsx) as a page. */
export function ClubsPage(): JSX.Element {
  const c = useContainer()
  const mine = useFlow(c.follows.mine)
  const sports = Follows.sports(mine)
  const [one, setOne] = useState<string | null>(null)
  /** The sport whose competitions are open; a competition lies over it, and closing that one comes back to it. */
  const [kind, setKind] = useState<SportKind | null>(null)
  const [league, setLeague] = useState<League | null>(null)
  const followed = mine.find((it) => it.key === one)
  const choices = useFlow(c.alerts.choices)
  const toggleAlerts = async (f: Follow) => {
    if (!f.alerts) await c.alerts.begin(f)
    await c.follows.alerts(f.key, !f.alerts)
  }
  return (
    <Scroller>
      <PageBar title={t('clubs')} />
      <div className={css.section}><SheetSection title={t('clubs_sports')} /></div>
      <div className={css.chips}>
        {SPORTS.map((k) => (
          <Chip key={k.name} label={t(nameOf(k))} on={sports.has(k)} onTap={() => void c.follows.toggle(Follows.sportKey(k), k.name, null)} />
        ))}
      </div>
      {mine.some((it) => !Follows.isSport(it)) ? <div className={css.panel}>
      {mine
        .filter((it) => !Follows.isSport(it))
        .map((it) => (
          <SheetLine key={it.key} icon="Star" leading={Follows.isLeague(it) ? <LeagueLogo league={Follows.leagueOf(it)} size={22} /> : undefined} label={it.name} detail={it.alerts ? t('clubs_alerts_on') : null} onTap={() => setOne(it.key)} />
        ))}
      </div> : null}
      <div className={css.section}><SheetSection title={t('clubs_choose')} /></div>
      <div className={css.panel}>
      {FOLLOWED_IN.map((it) => {
        const leagues = StatsLeagues.of(it)
        const only = leagues.length === 1 ? leagues[0]! : null
        return <SheetLine key={it.name} icon={signOf(it)} label={t(nameOf(it))} detail={only?.name ?? null} onTap={() => (only !== null ? setLeague(only) : setKind(it))} />
      })}
      </div>
      {kind !== null && league === null ? (
        <Sheet title={t(nameOf(kind))} picture={<FromTv><SportPicture kind={kind} /></FromTv>} tone={toneOf(SportTile.look(kind)[0])} onClose={() => setKind(null)}>
          {StatsLeagues.of(kind).map((it) => (
            <SheetLine key={it.code} leading={<LeagueLogo league={it} size={22} />} label={it.name} onTap={() => setLeague(it)} />
          ))}
        </Sheet>
      ) : null}
      {followed !== undefined ? (
        <Sheet title={followed.name} onClose={() => setOne(null)}>
          <SheetLine icon="Notifications" label={t(Follows.isLeague(followed) ? 'clubs_whole_alerts' : 'clubs_alerts')} detail={followed.alerts ? null : t('clubs_alerts_detail')} on={followed.alerts} onTap={() => void toggleAlerts(followed)} />
          {followed.alerts ? (
            <AlertLines
              choice={choices.get(MatchAlerts.followKey(followed)) ?? new AlertChoice()}
              sport={Follows.sportOf(followed)}
              onChoose={(it) => void c.alerts.choose(MatchAlerts.followKey(followed), it)}
            />
          ) : null}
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
      {league !== null ? (
        <LeagueSheet
          league={league}
          onClose={() => setLeague(null)}
          onWhole={() => {
            setLeague(null)
            setKind(null)
            setOne(Follows.leagueKey(league))
          }}
        />
      ) : null}
    </Scroller>
  )
}

/**
 * A competition: all of it on top (followed, and [onWhole] opens its alerts), then its clubs, or Formula 1's drivers:
 * a tap follows one, or no longer.
 */
function LeagueSheet(p: { league: League; onClose: () => void; onWhole: () => void }): JSX.Element {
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
  const whole = async () => {
    const key = Follows.leagueKey(league)
    if (!mine.some((it) => it.key === key)) await c.follows.toggle(key, league.name, null)
    p.onWhole()
  }
  return (
    <Sheet title={league.name} tone={toneOf(colourOf(league))} onClose={p.onClose}>
      <SheetLine leading={<LeagueLogo league={league} size={22} />} label={t('clubs_whole')} onTap={() => void whole()} />
      {list === null ? <Loading /> : null}
      {list?.length === 0 ? <SheetLine label={t('clubs_none')} on={false} onTap={p.onClose} /> : null}
      {list?.map((it) => (
        <SheetLine key={it.key} label={it.name} on={mine.some((f) => f.key === it.key)} onTap={() => void c.follows.toggle(it.key, it.name, it.logo)} />
      ))}
    </Sheet>
  )
}
