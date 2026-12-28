import { memo, useEffect, useMemo, useState } from 'react'
import { TitleQuery, type Card } from '../data/Catalog'
import { KIND_MOVIE, KIND_SERIES } from '../data/db/Entities'
import { CALENDAR_ROW, RowStyle, SERIES_ROW, type HomeRow } from '../data/Recommender'
import { Genre, type Service } from '../core/Taxonomy'
import { useFlow, useLaunched, useProduce, useScope } from '../kit/hooks'
import { Playback } from '../player/Playback'
import { useContainer } from '../ui/Components'
import { BrowseArgs, serviceLogoOf } from '../ui/Home'
import { genreLine, t } from '../ui/Texts'
import { haptic } from '../platform/phone'
import { useNav } from './nav'
import { Hero, HeroButton, HeroSlide, type HeroPicture } from './Hero'
import { ClearChip, Empty, firstPicture, Icon, Loading, PageBar, Poster, RankedPoster, Row, Scroller, TabTop, TopTab, WideTile } from './parts'
import css from './Home.module.css'

/**
 * The Home tab: a few titles to start with at the top, then the TV app's rows (Recommender.home), each moved
 * sideways with a finger. The words in the top line choose films or series only (the TV app's Movies and
 * Series tabs) or open the genres.
 */
export function HomeTab(p: { toTop: number }): JSX.Element {
  const nav = useNav()
  const [kind, setKind] = useState<number | null>(null)
  const rows = useHomeRows(kind, null)
  const [scrolled, setScrolled] = useState(false)

  return (
    <Scroller tabs toTop={p.toTop} onScroll={(top) => setScrolled(top > 8)}>
      <TabTop scrolled={scrolled}>
        <KindWords kind={kind} setKind={setKind} />
        <TopTab label={t('tab_genres')} onTap={() => nav.open({ kind: 'genres' })} />
      </TabTop>
      <HomeFeed rows={rows} />
    </Scroller>
  )
}

/**
 * A streaming service's page, as the TV's Home with a service chosen: the same Home (the titles at the top,
 * Top 10, new, popular and the rest) with only what that service has; Movies and Series narrow it further.
 */
export function ServicePage(p: { service: Service }): JSX.Element {
  const [kind, setKind] = useState<number | null>(null)
  const rows = useHomeRows(kind, p.service)
  const [scrolled, setScrolled] = useState(false)
  const picks = useMemo(() => heroCards(rows ?? []).length > 0, [rows])
  return (
    <Scroller onScroll={(top) => setScrolled(top > 8)}>
      <PageBar
        clear={picks && !scrolled}
        title={p.service.label}
        icon={<ServiceIcon service={p.service} small />}
        right={
          <span className={css.pageWords} role="group">
            <KindWords kind={kind} setKind={setKind} />
          </span>
        }
      />
      <HomeFeed rows={rows} />
    </Scroller>
  )
}

/** Movies and Series in the top line: as Netflix's phone app, once one is chosen a ✕ before it goes back to everything, and the other goes. */
function KindWords(p: { kind: number | null; setKind: (kind: number | null) => void }): JSX.Element {
  const { kind, setKind } = p
  const choose = (k: number) => setKind(kind === k ? null : k)
  return (
    <>
      {kind != null ? <ClearChip onTap={() => setKind(null)} /> : null}
      {kind !== KIND_SERIES ? <TopTab label={t('tab_movies')} on={kind === KIND_MOVIE} onTap={() => choose(KIND_MOVIE)} /> : null}
      {kind !== KIND_MOVIE ? <TopTab label={t('tab_series')} on={kind === KIND_SERIES} onTap={() => choose(KIND_SERIES)} /> : null}
    </>
  )
}

/** The titles at the top and the rows under them; while they load, the loading sign. */
const HomeFeed = memo(function HomeFeed(p: { rows: readonly HomeRow[] | null }): JSX.Element {
  const { rows } = p
  const picks = useMemo(() => heroCards(rows ?? []), [rows])
  if (rows == null) return <Loading />
  // As the TV's Home: a row needs a few titles, and a small catalog may have none that do.
  if (rows.length === 0) return <Empty text={t('nothing_yet')} />
  return (
    <>
      {picks.length > 0 ? (
        <Hero testId="featured">
          {picks.map((card) => (
            <HomeSlide key={card.key} card={card} />
          ))}
        </Hero>
      ) : null}
      {rows.map((row) => (
        <HomeRowView key={row.id} row={row} />
      ))}
    </>
  )
})

/**
 * The rows for [kind] (null: films and series) and [service] (null: all of them), as the TV app's HomeScreen
 * gets them: the ones of the last visit at once (HomeCache), then fresh ones, again whenever the catalog or
 * what was watched changes.
 */
/** Home's rows as they are now (or as last kept): nothing is worked out for whoever asks. */
function useKeptRows(): readonly HomeRow[] {
  const c = useContainer()
  const kids = useFlow(c.profiles.active)?.kids ?? false
  const [rows, setRows] = useState<readonly HomeRow[]>([])
  useLaunched(
    async (s) => {
      const name = pageName(c.subscription, await s.guard(c.profiles.id()), null, null, kids)
      setRows(c.homeRows.get(name) ?? (await s.guard(c.homeCache.load(name))) ?? [])
    },
    [kids],
  )
  return rows
}

/** What is popular, for the Search tab. */
export function usePopular(): readonly Card[] {
  const rows = useKeptRows()
  return useMemo(() => (rows.find((r) => r.id === 'top') ?? rows.find((r) => r.id === 'top10-films'))?.cards ?? [], [rows])
}

/** Every title Home shows, for the genres' pictures. */
export function useHomeCards(): readonly Card[] {
  const rows = useKeptRows()
  return useMemo(() => rows.flatMap((r) => r.cards), [rows])
}

const pageName = (subscription: number, profile: number | string, kind: number | null, service: Service | null, kids: boolean) =>
  's' + subscription + '-p' + profile + '-' + (kind ?? 'all') + '-' + (service?.name ?? 'any') + '-' + (kids ? 'kids' : 'main')

function useHomeRows(kind: number | null, service: Service | null): readonly HomeRow[] | null {
  const c = useContainer()
  const catalogVersion = useFlow(c.sync.version)
  const libraryVersion = useFlow(c.library.version)
  const kids = useFlow(c.profiles.active)?.kids ?? false
  const page = String(kind) + '/' + (service?.name ?? '')
  const [rows, setRows] = useState<{ page: string; rows: readonly HomeRow[] } | null>(null)
  useLaunched(
    async (s) => {
      const name = pageName(c.subscription, await s.guard(c.profiles.id()), kind, service, kids)
      const kept = c.homeRows.get(name) ?? (await s.guard(c.homeCache.load(name)))
      if (kept && kept.length > 0) setRows((o) => (o && o.page === page ? o : { page, rows: kept }))
      const built = await s.guard(c.recommender.home(kind, service?.bit ?? 0, kids))
      setRows({ page, rows: built })
      c.homeRows.set(name, built)
      await s.guard(c.homeCache.save(name, built))
    },
    [page, kids, catalogVersion, libraryVersion],
  )
  return rows && rows.page === page ? rows.rows : null
}

/** Each of these, as far as it goes: Top 10 and popular rows, the rows of new titles. */
const POPULAR = ['top10-films', 'top10-series', 'top', 'svcpop', 'cinema']
const FRESH = ['new-movies', 'new-series']

/**
 * The few titles at the top: what is popular now (the Top 10, the popular row) taken in turns with what came
 * in lately and is liked (popular ones first, then by rating), each once. When the rows have neither, the
 * first ones of the first row that recommends (not Continue watching, not My List).
 */
export function heroCards(rows: readonly HomeRow[], max = 6): Card[] {
  const of = (ids: readonly string[]) => ids.map((id) => rows.find((r) => r.id === id)?.cards ?? [])
  const [films, series, ...rest] = of(POPULAR)
  // Films and series of the Top 10 in turns, then the rest of what is popular.
  const popular: Card[] = []
  for (let i = 0; i < Math.max(films.length, series.length); i++) {
    if (i < films.length) popular.push(films[i])
    if (i < series.length) popular.push(series[i])
  }
  for (const list of rest) popular.push(...list)
  const known = new Set(popular.map((c) => c.key))
  const fresh = of(FRESH)
    .flat()
    .filter((c) => known.has(c.key) || c.rating >= 6.5)
    .sort((a, b) => Number(known.has(b.key)) - Number(known.has(a.key)) || b.rating - a.rating)
  const out: Card[] = []
  const seen = new Set<string>()
  const take = (c: Card | undefined) => {
    if (c === undefined || seen.has(c.key) || out.length >= max) return
    seen.add(c.key)
    out.push(c)
  }
  for (let i = 0; out.length < max && (i < popular.length || i < fresh.length); i++) {
    take(popular[i])
    take(fresh[i])
  }
  if (out.length < 3) {
    const row = rows.find((r) => r.id !== 'continue' && r.id !== 'mylist' && r.id !== SERIES_ROW && (r.style === RowStyle.POSTER || r.style === RowStyle.TOP) && r.cards.length > 0)
    for (const c of row?.cards ?? []) take(c)
  }
  return out
}

/** One title at the top: its wide picture with its logo, its genres, Play and My List. */
function HomeSlide(p: { card: Card }): JSX.Element {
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
  const logo = firstPicture(card.logo)
  // A clean picture with the logo or the name written over it: it fills a phone held upright. Key art (wide, the
  // name in it) only when none of those loads; the poster last.
  const clean = [card.backdrop, card.altBackdrop].filter((u): u is string => !!u).map((url) => ({ url, named: false }))
  const art = card.keyArt ? [{ url: card.keyArt, named: true }] : []
  const poster = firstPicture(card.poster, posters.get(key))
  const pictures: HeroPicture[] = [...clean, ...art, ...(poster ? [{ url: poster, named: false }] : [])]
  return (
    <HeroSlide pictures={pictures} logo={logo} name={card.title} meta={genreLine(Genre.of(card.genres).map((g) => g.name))} onTap={() => nav.openTitle(key)}>
      <HeroButton main icon={<Icon sym="PlayArrow" size={20} />} label={t('play')} onTap={() => Playback.title(key)} />
      <HeroButton
        icon={<Icon sym={inList ? 'Check' : 'Add'} size={20} />}
        label={t('tab_my_list')}
        onTap={() => scope.launch(async () => {
          haptic('tick')
          await c.library.toggleList(key)
        })}
      />
    </HeroSlide>
  )
}

/**
 * A streaming service as its app's icon: the owner's own logo when this build has one, else TMDB's, else its name
 * on its colour (as the TV's ServiceCard). A drawing (svg) is a word, not an icon: it stands whole on a dark tile.
 */
export function ServiceIcon(p: { service: Service; small?: boolean }): JSX.Element {
  const c = useContainer()
  useFlow(c.trends.logos)
  const { service } = p
  const [failed, setFailed] = useState(false)
  const own = __OWN_LOGOS__.find((f) => f.slice(0, f.indexOf('.')) === service.name.toLowerCase())
  const logo = own !== undefined ? 'logos/' + own : serviceLogoOf(c, service)
  const word = own !== undefined && own.endsWith('.svg')
  const colour = word ? '#111' : '#' + (service.color & 0xffffff).toString(16).padStart(6, '0')
  return (
    <span className={css.serviceIcon + (p.small ? ' ' + css.serviceSmall : '')} style={{ backgroundColor: colour }}>
      {logo !== null && !failed ? <img className={word ? css.serviceWord : css.serviceLogo} src={logo} alt="" onError={() => setFailed(true)} /> : <span className={css.serviceText}>{service.label}</span>}
    </span>
  )
}

export const HomeRowView = memo(function HomeRowView(p: { row: HomeRow }): JSX.Element | null {
  const c = useContainer()
  const nav = useNav()
  const row = p.row
  const more = row.more
  const onMore = row.id === CALENDAR_ROW ? () => nav.open({ kind: 'browse', args: new BrowseArgs(row.title, new TitleQuery(), false, null, null, true) }) : more ? () => nav.open({ kind: 'browse', args: new BrowseArgs(row.title, more.copy({ limit: 60 })) }) : null
  if (row.style === RowStyle.SERVICES) {
    if (row.services.length === 0) return null
    return (
      <Row title={row.title}>
        {row.services.map((service) => (
          <button key={service.name} className={css.service} onClick={() => nav.open({ kind: 'service', service })} aria-label={service.label}>
            <ServiceIcon service={service} />
            <span className={css.serviceName}>{service.label}</span>
          </button>
        ))}
      </Row>
    )
  }
  if (row.cards.length === 0) return null
  if (row.id === 'continue' || row.style === RowStyle.WIDE) {
    const resume = row.id === 'continue'
    return (
      <Row title={row.title} cards={row.cards} onMore={onMore} calendar={row.id === CALENDAR_ROW}>
        {row.cards.map((card) => (
          <WideTile
            key={card.key}
            card={card}
            row={resume ? row.id : undefined}
            onTap={(tile) => {
              // The film comes up over it at once: then the page has no time to grow.
              nav.openTitle(card.key, resume ? undefined : tile)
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
})
