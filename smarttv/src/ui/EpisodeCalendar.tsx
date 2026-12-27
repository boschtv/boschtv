/** ui/EpisodeCalendar.kt: the episode calendar, a page by day. */
import { useMemo, useState } from 'react'
import { EpisodeDates, dayName, dayWord, episodeCard, today as todayDay, type DayTile } from '../data/EpisodeDates'
import type { FocusRequester } from '../kit/focus/engine'
import { useConst, useFlow, useLaunched } from '../kit/hooks'
import { LazyColumn, LazyRow } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { Lines } from '../kit/Lines'
import { EDGE, railEdge, useContainer, WIDE_W, WideCard, WithPivot } from './Components'
import { PageTint } from './HeroArt'
import type { Nav } from './Home'
import { t } from './Texts'
import css from './EpisodeCalendar.module.css'

/** The date beside the tiles of a day, and the height of a day: its tiles with two lines under them. */
const DAY_H = 206

type Days = Array<[number, DayTile[]]>

/**
 * The episode calendar: a line per day with something new, the date on the left and a tile per series beside it. It
 * opens on today, or else the next day with an episode; the days before it are above, as you may have missed one.
 */
export function EpisodeCalendarScreen(p: { nav: Nav; focus: FocusRequester; back: FocusRequester }): JSX.Element | null {
  const c = useContainer()
  const version = useFlow(c.library.version)
  const today = useMemo(() => todayDay(), [version])
  const [days, setDays] = useState<Days | null>(null)
  useLaunched(
    async (s) => {
      setDays(EpisodeDates.days(await s.guard(c.calendar.list()), today))
    },
    [version],
  )
  return days != null ? <Calendar list={days} today={today} {...p} /> : null
}

function Calendar(p: { list: Days; today: number; nav: Nav; focus: FocusRequester; back: FocusRequester }): JSX.Element {
  const { list, today, nav } = p
  // Where it opened: a new date that comes in later must not move the page under the remote.
  const start = useConst(() => {
    const i = list.findIndex((d) => d[0] >= today)
    return i < 0 ? Math.max(list.length - 1, 0) : i
  })
  const state = useConst(() => new LazyListState(start))
  const [opened, setOpened] = useState<string | null>(null)
  const [art, setArt] = useState<string | null>(null)
  useLaunched(async (s) => {
    for (let n = 0; n < 40; n++) {
      if (p.focus.requestFocus()) return
      await s.delay(50)
    }
  }, [])
  const render = (row: number) => {
    const [day, tiles] = list[row]
    // The number leads, as on a calendar on the wall; today stands out, what is past steps back.
    const tone = day < today ? ' ' + css.past : ''
    const near = dayWord(day, today)
    const weekday = dayName(day, 'weekday')
    return (
      <div className={css.day}>
        <div className={css.date}>
          <Lines max={1} className={'text-displayMedium' + (day === today ? ' ' + css.today : tone)}>
            {String(new Date(day * 86_400_000).getUTCDate())}
          </Lines>
          <Lines max={1} className={'text-titleMedium' + tone}>
            {/^\d/.test(near) ? weekday.charAt(0).toUpperCase() + weekday.slice(1) : near}
          </Lines>
          <Lines max={1} className={'text-bodyMedium ' + css.month}>
            {dayName(day, 'month')}
          </Lines>
        </div>
        <div className={css.tiles}>
          <WithPivot pivot={14}>
            <LazyRow count={tiles.length} itemKey={(i) => tiles[i].series.key} itemSize={WIDE_W} spacing={16} contentPadding={{ start: 14, end: EDGE }}>
              {(i) => {
                const tile = tiles[i]
                const card = episodeCard(tile, today)
                const id = `${day}/${tile.series.key}`
                return (
                  <WideCard
                    card={card}
                    onClick={() => {
                      setOpened(id)
                      nav.openTitle(tile.series.key)
                    }}
                    focus={railEdge(i, tiles.length, { requester: [row === start && i === 0 ? p.focus : null, id === opened ? p.back : null] })}
                    onFocus={() => setArt(card.wideImage ?? card.backdrop)}
                    menuRow="calendar"
                  />
                )
              }}
            </LazyRow>
          </WithPivot>
        </div>
      </div>
    )
  }
  return (
    <div className={css.page} data-testid="episode-calendar">
      <PageTint art={art} />
      <span className={'text-headlineLarge ' + css.heading}>{t('episode_calendar')}</span>
      <div className={css.list}>
        <WithPivot pivot={14}>
          <LazyColumn className={css.list} state={state} count={list.length} itemKey={(i) => String(list[i][0])} itemSize={() => DAY_H} contentPadding={{ bottom: 240 }}>
            {render}
          </LazyColumn>
        </WithPivot>
      </div>
    </div>
  )
}
