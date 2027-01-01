import { useRef, useState } from 'react'
import type { TitleQuery, Card } from '../data/Catalog'
import { useLaunched } from '../kit/hooks'
import { useContainer } from '../ui/Components'
import type { BrowseArgs } from '../ui/Home'
import { plural, t } from '../ui/Texts'
import { FilmSeriesPage } from './FilmSeries'
import { Empty, Grid, Loading, PageBar, Picture, Scroller, Tint } from './parts'
import css from './Browse.module.css'

/** Titles asked for at a time, as on the TV. */
const PAGE = 60

/**
 * See all, a service, or (with a person) what the catalog has with one actor. Sixty titles at a time,
 * the next sixty when the end comes on screen.
 */
export function BrowsePage(p: { args: BrowseArgs; photo?: string }): JSX.Element {
  if (p.args.series != null) return <FilmSeriesPage key={p.args.series} id={p.args.series} />
  // Another set of arguments starts the page over, as on the TV.
  return <Browse key={p.args.title + '/' + (p.args.person ?? '')} args={p.args} photo={p.photo} />
}

function Browse(p: { args: BrowseArgs; photo?: string }): JSX.Element {
  const { args } = p
  const c = useContainer()
  const [query, setQuery] = useState<TitleQuery>(() => args.query.copy({ limit: PAGE, offset: 0 }))
  const [items, setItems] = useState<Card[] | null>(null)
  const [exhausted, setExhausted] = useState(false)
  const latest = useRef({ query, items })
  latest.current = { query, items }
  const [scrolled, setScrolled] = useState(false)
  // A person's page is a fixed list of titles; the others are paged from the catalog.
  const person = args.person

  useLaunched(
    async (s) => {
      if (person != null) {
        let keys: string[] = []
        try {
          keys = await s.guard(c.trends.personTitles(person))
        } catch (e) {
          s.ensureActive()
        }
        const found = await s.guard(c.catalog.byKeys(keys))
        const out: Card[] = []
        for (const k of keys) {
          const f = found.get(k)
          if (f) out.push(f)
        }
        setItems(out)
        setExhausted(true)
        return
      }
      const page = await s.guard(c.catalog.cards(query))
      const base = query.offset === 0 ? [] : (latest.current.items ?? [])
      const known = new Set(base.map((it) => it.key))
      setItems(base.concat(page.filter((it) => !known.has(it.key))))
      setExhausted(page.length < PAGE)
    },
    [query, person],
  )

  const more = () => {
    const q = latest.current.query
    if (!exhausted && latest.current.items != null) setQuery(q.copy({ offset: q.offset + PAGE }))
  }

  return (
    <Scroller onScroll={(top) => setScrolled(top > 120)}>
      {p.photo ? (
        <>
          <Tint src={p.photo} />
          <PageBar clear={!scrolled} title={scrolled ? args.title : undefined} />
          <div className={css.person}>
            <span className={css.portrait}>
              <Picture src={p.photo} />
            </span>
            <h1 className={css.personName}>{args.title}</h1>
            <p className={css.personFacts}>{items === null ? '\u00a0' : plural('n_titles', items.length)}</p>
          </div>
        </>
      ) : (
        <PageBar title={args.title} />
      )}
      {items == null ? <Loading /> : items.length === 0 ? <Empty text={t('nothing_found_filter')} /> : <Grid cards={items} onEnd={exhausted ? undefined : more} />}
    </Scroller>
  )
}
