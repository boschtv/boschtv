import { useEffect, useMemo, useState } from 'react'
import { TitleQuery, type Card } from '../data/Catalog'
import { KIND_MOVIE, KIND_SERIES } from '../data/db/Entities'
import { RowStyle, type HomeRow } from '../data/Recommender'
import { Genre } from '../core/Taxonomy'
import { useFlow, useLaunched } from '../kit/hooks'
import { Playback } from '../player/Playback'
import { useContainer } from '../ui/Components'
import { BrowseArgs, serviceLogoOf } from '../ui/Home'
import { Avatar } from '../ui/Profiles'
import { genreLine, t } from '../ui/Texts'
import { useNav } from './nav'
import { Button, Chip, Empty, firstPicture, Icon, Loading, Logo, Picture, Poster, RankedPoster, Row, Scroller, WideTile } from './parts'
import css from './Home.module.css'

/**
 * The Home tab: a few titles to start with at the top, then the TV app's rows (Recommender.home), each moved
 * sideways with a finger. The chips choose films or series only (the TV app's Movies and Series tabs) or open
 * the genres.
 */
export function HomeTab(p: { toTop: number }): JSX.Element {
  const c = useContainer()
  const nav = useNav()
  const [kind, setKind] = useState<number | null>(null)
  const rows = useHomeRows(kind)
  const [scrolled, setScrolled] = useState(false)
  const me = useFlow(c.profiles.active)
  const hero = useMemo(() => heroCards(rows ?? []), [rows])

  return (
    <Scroller tabs toTop={p.toTop} onScroll={(top) => setScrolled(top > 8)}>
      <header className={css.top + (scrolled ? ' ' + css.topSolid : '')}>
        <div className={css.topLine}>
          <Logo size={30} />
          <span className={css.space} />
          <button className={css.topButton} onClick={() => nav.open({ kind: 'settings' })} aria-label={t('settings')}>
            <Icon sym="Settings" size={24} />
          </button>
          {me ? (
            <button className={css.topButton} onClick={() => nav.open({ kind: 'profiles' })} aria-label={t('switch_profile')}>
              {/* Avatar counts in dp: 15 is 30 CSS pixels. */}
              <Avatar avatar={me.avatar} color={me.color} size={15} name={me.name} />
            </button>
          ) : null}
        </div>
        <div className={css.chips}>
          <Chip label={t('tab_movies')} on={kind === KIND_MOVIE} onTap={() => setKind(kind === KIND_MOVIE ? null : KIND_MOVIE)} />
          <Chip label={t('tab_series')} on={kind === KIND_SERIES} onTap={() => setKind(kind === KIND_SERIES ? null : KIND_SERIES)} />
          <Chip label={t('tab_genres')} onTap={() => nav.open({ kind: 'genres' })} />
        </div>
      </header>
      {rows == null ? (
        <Loading />
      ) : rows.length === 0 ? (
        // As the TV's Home: a row needs a few titles, and a small catalog may have none that do.
        <Empty text={t('nothing_yet')} />
      ) : (
        <>
          {hero.length > 0 ? <Hero cards={hero} /> : null}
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

/** The titles at the top: the first ones of the first row that recommends (not Continue watching, not My List). */
function heroCards(rows: readonly HomeRow[]): Card[] {
  const row = rows.find((r) => r.id !== 'continue' && r.id !== 'mylist' && (r.style === RowStyle.POSTER || r.style === RowStyle.TOP) && r.cards.length > 0)
  return row ? row.cards.slice(0, 5) : []
}

/** A few titles side by side, a whole one at a time: their picture, name or logo, genres, Play and More info. */
function Hero(p: { cards: readonly Card[] }): JSX.Element {
  const c = useContainer()
  const nav = useNav()
  // Their wide picture, logo and genres are looked up when the catalog lacks them (Prefetch), as on the TV.
  const filled = useFlow(c.prefetch.filled)
  const posters = useFlow(c.prefetch.posters)
  const keys = p.cards.map((x) => x.key).join(',')
  useEffect(() => {
    const list = keys.split(',')
    c.prefetch.want(list)
    for (const key of list) c.prefetch.needArt(key, true)
  }, [c, keys])
  return (
    <div className={css.hero}>
      {p.cards.map((card0) => {
        const card = filled.get(card0.key) ?? card0
        // Key art has the title in the picture; other pictures get the logo, or the name, over them.
        const picture = firstPicture(card.keyArt, card.backdrop, card.altBackdrop, card.poster, posters.get(card.key))
        const logo = card.keyArt ? null : firstPicture(card.logo)
        return (
          <article key={card.key} className={css.slide}>
            <button className={css.slideImage} onClick={() => nav.openTitle(card.key)}>
              <Picture src={picture} />
              <div className={css.slideShade} />
              {card.keyArt ? null : logo ? <img className={css.slideLogo} src={logo} alt={card.title} /> : <span className={css.slideName}>{card.title}</span>}
            </button>
            <p className={css.slideGenres}>{genreLine(Genre.of(card.genres).map((g) => g.name))}</p>
            <div className={css.slideButtons}>
              <Button kind="main" icon="PlayArrow" label={t('play')} onTap={() => Playback.title(card.key)} />
              <Button kind="plain" icon="Info" label={t('more_info')} onTap={() => nav.openTitle(card.key)} />
            </div>
          </article>
        )
      })}
    </div>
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
