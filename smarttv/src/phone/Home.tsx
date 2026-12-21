import { useEffect, useMemo, useState } from 'react'
import { TitleQuery, type Card } from '../data/Catalog'
import { KIND_MOVIE, KIND_SERIES } from '../data/db/Entities'
import { RowStyle, type HomeRow } from '../data/Recommender'
import { Genre } from '../core/Taxonomy'
import { useFlow, useLaunched, useProduce, useScope } from '../kit/hooks'
import { Playback } from '../player/Playback'
import { useContainer } from '../ui/Components'
import { BrowseArgs, serviceLogoOf } from '../ui/Home'
import { genreLine, t } from '../ui/Texts'
import { useNav } from './nav'
import { Featured, type FeaturedPicture } from './Featured'
import { Button, Chip, ClearChip, Empty, firstPicture, Loading, Poster, RankedPoster, Row, Scroller, TabTop, WideTile } from './parts'
import css from './Home.module.css'

/**
 * The Home tab: a few titles to start with at the top, then the TV app's rows (Recommender.home), each moved
 * sideways with a finger. The chips choose films or series only (the TV app's Movies and Series tabs) or open
 * the genres.
 */
export function HomeTab(p: { toTop: number }): JSX.Element {
  const nav = useNav()
  const [kind, setKind] = useState<number | null>(null)
  const rows = useHomeRows(kind)
  const [scrolled, setScrolled] = useState(false)
  const featured = useMemo(() => featuredCard(rows ?? []), [rows])
  const choose = (k: number) => setKind(kind === k ? null : k)

  return (
    <Scroller tabs toTop={p.toTop} onScroll={(top) => setScrolled(top > 8)}>
      <TabTop scrolled={scrolled}>
        {/* As Netflix's phone app: once one is chosen, a ✕ before it goes back to everything, and the other goes. */}
        {kind != null ? <ClearChip onTap={() => setKind(null)} /> : null}
        {kind !== KIND_SERIES ? <Chip label={t('tab_movies')} on={kind === KIND_MOVIE} onTap={() => choose(KIND_MOVIE)} /> : null}
        {kind !== KIND_MOVIE ? <Chip label={t('tab_series')} on={kind === KIND_SERIES} onTap={() => choose(KIND_SERIES)} /> : null}
        <Chip label={t('tab_genres')} onTap={() => nav.open({ kind: 'genres' })} />
      </TabTop>
      {rows == null ? (
        <Loading />
      ) : rows.length === 0 ? (
        // As the TV's Home: a row needs a few titles, and a small catalog may have none that do.
        <Empty text={t('nothing_yet')} />
      ) : (
        <>
          {featured != null ? <FeaturedTitle card={featured} /> : null}
          {rows.map((row) => (
            <HomeRowView key={row.id} row={row} />
          ))}
        </>
      )}
    </Scroller>
  )
}

/**
 * The rows for [kind] (null: films and series), as the TV app's HomeScreen gets them: the ones of the last
 * visit at once (HomeCache), then fresh ones, again whenever the catalog or what was watched changes.
 */
function useHomeRows(kind: number | null): readonly HomeRow[] | null {
  const c = useContainer()
  const catalogVersion = useFlow(c.sync.version)
  const libraryVersion = useFlow(c.library.version)
  const kids = useFlow(c.profiles.active)?.kids ?? false
  const [rows, setRows] = useState<{ kind: number | null; rows: readonly HomeRow[] } | null>(null)
  useLaunched(
    async (s) => {
      const name = 's' + c.subscription + '-p' + (await s.guard(c.profiles.id())) + '-' + (kind ?? 'all') + '-any-' + (kids ? 'kids' : 'main')
      const kept = c.homeRows.get(name) ?? (await s.guard(c.homeCache.load(name)))
      if (kept && kept.length > 0) setRows((o) => (o && o.kind === kind ? o : { kind, rows: kept }))
      const built = await s.guard(c.recommender.home(kind, 0, kids))
      setRows({ kind, rows: built })
      c.homeRows.set(name, built)
      await s.guard(c.homeCache.save(name, built))
    },
    [kind, kids, catalogVersion, libraryVersion],
  )
  return rows && rows.kind === kind ? rows.rows : null
}

/**
 * The title at the top: the first one of the first row that recommends (not Continue watching, not My List),
 * the one the TV's big picture shows before the remote moves.
 */
function featuredCard(rows: readonly HomeRow[]): Card | null {
  const row = rows.find((r) => r.id !== 'continue' && r.id !== 'mylist' && (r.style === RowStyle.POSTER || r.style === RowStyle.TOP) && r.cards.length > 0)
  return row ? row.cards[0] : null
}

/** The featured title: its poster upright, its wide picture sideways, its genres, Play and My List. */
function FeaturedTitle(p: { card: Card }): JSX.Element {
  const c = useContainer()
  const nav = useNav()
  const scope = useScope()
  // Its wide picture, logo and genres are looked up when the catalog lacks them (Prefetch), as on the TV.
  const filled = useFlow(c.prefetch.filled)
  const posters = useFlow(c.prefetch.posters)
  const libraryVersion = useFlow(c.library.version)
  const key = p.card.key
  useEffect(() => {
    c.prefetch.want([key])
    c.prefetch.needArt(key, true)
  }, [c, key])
  const card = filled.get(key) ?? p.card
  const inList = useProduce(false, () => c.library.inList(key), [key, libraryVersion])
  const poster = firstPicture(card.poster, posters.get(key))
  const wide = firstPicture(card.keyArt, card.backdrop, card.altBackdrop)
  const logo = firstPicture(card.logo)
  // Key art has the name in it. A poster mostly does too: its logo goes over it when there is one, else nothing.
  const tall: FeaturedPicture = poster ? { urls: [poster], named: logo == null } : { urls: wide ? [wide] : [], named: !!card.keyArt }
  return (
    <Featured
      tall={tall}
      wide={wide ? { urls: [wide], named: !!card.keyArt } : tall}
      logo={logo}
      name={card.title}
      meta={genreLine(Genre.of(card.genres).map((g) => g.name))}
      onTap={() => nav.openTitle(key)}
      testId="featured"
    >
      <Button kind="main" icon="PlayArrow" label={t('play')} onTap={() => Playback.title(key)} />
      <Button
        kind="plain"
        icon={inList ? 'Check' : 'Add'}
        label={t('tab_my_list')}
        onTap={() => scope.launch(async () => {
          await c.library.toggleList(key)
        })}
      />
    </Featured>
  )
}

function HomeRowView(p: { row: HomeRow }): JSX.Element | null {
  const c = useContainer()
  const nav = useNav()
  const row = p.row
  const more = row.more
  const onMore = more ? () => nav.open({ kind: 'browse', args: new BrowseArgs(row.title, more.copy({ limit: 60 })) }) : null
  if (row.style === RowStyle.SERVICES) {
    if (row.services.length === 0) return null
    return (
      <Row title={row.title}>
        {row.services.map((service) => {
          const logo = serviceLogoOf(c, service)
          return (
            <button key={service.name} className={css.service} onClick={() => nav.open({ kind: 'browse', args: new BrowseArgs(service.label, new TitleQuery({ services: service.bit })) })}>
              {logo ? <img className={css.serviceLogo} src={logo} alt={service.label} /> : <span>{service.label}</span>}
            </button>
          )
        })}
      </Row>
    )
  }
  if (row.cards.length === 0) return null
  if (row.id === 'continue' || row.style === RowStyle.WIDE) {
    const resume = row.id === 'continue'
    return (
      <Row title={row.title} cards={row.cards} onMore={onMore}>
        {row.cards.map((card) => (
          <WideTile
            key={card.key}
            card={card}
            onTap={() => {
              nav.openTitle(card.key)
              // Continue watching plays on at once, over the title's page, as on the TV.
              if (resume) Playback.title(card.key)
            }}
          />
        ))}
      </Row>
    )
  }
  return (
    <Row title={row.title} cards={row.cards} onMore={onMore}>
      {row.style === RowStyle.TOP ? row.cards.map((card, i) => <RankedPoster key={card.key} card={card} rank={i + 1} />) : row.cards.map((card) => <Poster key={card.key} card={card} />)}
    </Row>
  )
}
