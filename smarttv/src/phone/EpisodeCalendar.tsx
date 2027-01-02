import { useEffect, useMemo, useRef, useState } from 'react'
import { EpisodeDates, dayWord, episodeCard, fullDay, today as todayDay, type DayTile } from '../data/EpisodeDates'
import { useFlow, useLaunched } from '../kit/hooks'
import { useContainer } from '../ui/Components'
import { t } from '../ui/Texts'
import { useNav } from './nav'
import { Empty, Loading, PageBar, Row, Scroller, WideTile } from './parts'
import css from './parts.module.css'

/**
 * The episode calendar, as on the TV (ui/EpisodeCalendar.tsx): a row per day with something new. It opens on
 * today or else the next day with an episode; the days before it are above.
 */
export function CalendarPage(): JSX.Element {
  const c = useContainer()
  const nav = useNav()
  const version = useFlow(c.library.version)
  const today = useMemo(() => todayDay(), [version])
  const [days, setDays] = useState<Array<[number, DayTile[]]> | null>(null)
  useLaunched(
    async (s) => {
      setDays(EpisodeDates.days(await s.guard(c.calendar.list()), today))
    },
    [version],
  )
  // Only when it opens: a date that comes in later must not move the page under the finger.
  const start = useRef<HTMLDivElement | null>(null)
  const loaded = days !== null
  useEffect(() => {
    const el = start.current
    const scroller = el?.closest<HTMLElement>('[data-scroller]')
    // Not scrollIntoView: in Safari that moves the whole app sideways while the page slides in.
    if (el && scroller) scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - parseFloat(getComputedStyle(el).scrollMarginTop)
  }, [loaded])
  const from = days?.findIndex((d) => d[0] >= today) ?? -1
  return (
    <Scroller>
      <PageBar title={t('episode_calendar')} />
      {days === null ? (
        <Loading />
      ) : days.length === 0 ? (
        <Empty text={t('nothing_yet')} />
      ) : (
        days.map(([day, tiles], i) => {
          const near = dayWord(day, today)
          const full = fullDay(day)
          return (
            <div key={day} ref={i === from ? start : undefined} className={css.underBar} data-testid="calendar-day">
              <Row title={Math.abs(day - today) <= 1 ? near + ' \u00b7 ' + full : full}>
                {tiles.map((tile) => (
                  <WideTile key={tile.series.key} card={episodeCard(tile, today)} onTap={(from) => nav.openTitle(tile.series.key, from)} />
                ))}
              </Row>
            </div>
          )
        })
      )}
    </Scroller>
  )
}
