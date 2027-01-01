/**
 * ui/FilmSeries.kt: the page of a film series, made like Home: the big picture with its preview on top, and
 * under it the films in the order they came out, the one the remote is on larger.
 */
import { useMemo, useState } from 'react'
import type { Card } from '../data/Catalog'
import { ContentIds } from '../data/db/UserDatabase'
import { HomeRow } from '../data/Recommender'
import { SeriesList } from '../data/SeriesList'
import { MutableStateFlow } from '../kit/flow'
import type { FocusRequester } from '../kit/focus/engine'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { useConst, useEvent, useFlow, useLaunched } from '../kit/hooks'
import { CardRow, useContainer } from './Components'
import { FocusedHero, type Nav, useHeroAhead, useRowsTint } from './Home'
import { plural, t } from './Texts'
import css from './Home.module.css'

/** [active]: this page is in front, so its preview may play. [back]: the film the remote comes back to from a film's page. */
export function FilmSeriesScreen(p: { id: number; nav: Nav; focus: FocusRequester; back: FocusRequester; active: boolean }): JSX.Element | null {
  const c = useContainer()
  const libraryVersion = useFlow(c.library.version)
  const [found, setFound] = useState<{ row: HomeRow; start: number } | null>(null)
  const focused = useConst(() => new MutableStateFlow<Card | null>(null))
  const first = useFocusRequester()
  const { pageTint, box } = useRowsTint()
  const ahead = useHeroAhead()
  useLaunched(
    async (s) => {
      const [name, films] = await s.guard(c.recommender.seriesFilms(p.id))
      const seen = (await Promise.all(films.map((f) => s.guard(c.library.progressOf(f.key))))).flat()
      const done = new Set(seen.filter((it) => it.finished).map((it) => it.contentId))
      const cards = films.map((f) => (done.has(ContentIds.movie(f.key)) ? f.copy({ label: t('watched') }) : f))
      const title = [SeriesList.shortName(name), plural('n_films', films.length)].filter((x) => x !== '').join(' · ')
      const row = new HomeRow('series-' + p.id, title, cards)
      // Where you are in it is looked up once: watching a film from here does not move the remote.
      setFound((was) => ({ row, start: was?.start ?? SeriesList.at(films.map((f) => f.key), seen) }))
      // The film on top says at once that it has been watched.
      const now = focused.value
      if (now !== null) focused.value = cards.find((x) => x.key === now.key) ?? now
    },
    [p.id, libraryVersion],
  )
  const loaded = found !== null
  useLaunched(
    async (s) => {
      if (!loaded) return
      await s.delay(60)
      first.requestFocus()
    },
    [loaded],
  )
  const onFocus = useEvent((card: Card | null) => {
    if (card === null || found === null) return
    focused.value = card
    ahead(found.row, card)
  })
  const enter = useMemo(() => ({ requester: p.focus, enter: () => (focused.value !== null ? p.back : first) }), [p.focus, p.back, first, focused])
  if (found === null) return null
  const { row, start } = found
  return (
    <div className={css.screen} data-testid="film-series">
      <FocusedHero focused={focused} fallback={row.cards[start] ?? null} preview={p.active} showService compact={false} textShown={p.active} tintOut={pageTint} />
      <div ref={box} className={css.rails}>
        {row.cards.length === 0 ? (
          <div className={'text-titleLarge ' + css.nothing}>{t('nothing_found_filter')}</div>
        ) : (
          <FocusGroup focus={enter}>
            <CardRow row={row} start={start} ends firstFocus={first} restore={p.back} onFocus={onFocus} onClick={(card) => p.nav.openTitle(card.key)} testId="row-film-series" />
          </FocusGroup>
        )}
      </div>
    </div>
  )
}
