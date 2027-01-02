/**
 * ui/Search.kt and ui/SearchKeyboard.kt: the one place to look for something. At the left the field with the
 * filters under it (or the app's own keyboard: far quicker with a remote than the TV's), at the right what is found.
 *
 * Voice search (the microphone key, Android's RecognizerIntent) is left out: PORTING.md, "What only Android has".
 * The results are one list of lines (Kotlin: a grid of five, with items that span the whole width), because the
 * shared grid has cells of one size only.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Alphabet } from '../core/Alphabet'
import { KEnum, maskHas } from '../core/Kt'
import { Genre, Mix, type Service } from '../core/Taxonomy'
import { Sort, type Card, type Catalog, type Elsewhere } from '../data/Catalog'
import type { LiveChannel } from '../data/LiveChannels'
import { Hit, type Hits } from '../data/LiveSearch'
import { KIND_MOVIE, KIND_SERIES } from '../data/db/Entities'
import { sameYears, Wanted, type Part, type Years } from '../data/Wanted'
import { Image } from '../kit/Image'
import { chunked, sortedBy, sortedWith } from '../kit/collections'
import { MutableStateFlow } from '../kit/flow'
import { FocusRequester, type FocusNode, type FocusProps } from '../kit/focus/engine'
import { useBackHandler } from '../kit/focus/back'
import { FocusGroup, useFocusRequester, useFocusRestorer } from '../kit/focus/react'
import { useConst, useFlow, useFlowAfterStep, useLaunched, useProduce } from '../kit/hooks'
import { LazyColumn, LazyRow, type LazyItems } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { Lines } from '../kit/Lines'
import { orNull } from '../kit/scope'
import { Playback } from '../player/Playback'
import { dayTime, hm } from '../player/Timeline'
import { ChoiceRow, CORNER, EDGE, Pill, PosterCard, sized, Tile, TileEdge, useContainer, useRingHost } from './Components'
import { PageTint } from './HeroArt'
import { nextLine, useFinished } from './Finished'
import type { Nav } from './Home'
import { useLiveHits } from './LiveSearch'
import { panelNote, SidePanel } from './Notifications'
import { isImeCancel, isImeDone, useKeyboardHidden } from './components/Ime'
import { SymIcon, type Sym } from './Sym'
import { counted, genreTitle, kindTitle, mixTitle, partTitle, plural, sortTitle, spokenIn, t, Texts, wantedTitle, yearsTitle, type StringKey } from './Texts'
import css from './Search.module.css'

const PAGE = 60
/** Five posters (104 dp wide) beside the field and the filters. */
const COLUMNS = 5
const GAP = 16
/** How many genres beside each other. */
const GENRES_WIDE = 3
/** How many live channels and programmes stand above the films before "Show all". */
const LIVE_FIRST = 4

/** The page takes on the colour of the poster the remote is on: held in a flow, so only the tint re-renders. */
export function useArtTint(): { tint: ReactNode; setArt: (art: string | null) => void } {
  const art = useConst(() => new MutableStateFlow<string | null>(null))
  const setArt = useCallback((a: string | null) => {
    art.value = a
  }, [art])
  return { tint: <FlowTint art={art} />, setArt }
}

/** The tint's two fades carry z-indexes of their own: the wrapper keeps them under the page's content. */
const TINT_HOST: CSSProperties = { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', zIndex: 0 }

function FlowTint(p: { art: MutableStateFlow<string | null> }): JSX.Element {
  return (
    <div style={TINT_HOST}>
      <PageTint art={useFlowAfterStep(p.art)} />
    </div>
  )
}

/** One answer of the catalog: what was asked, and what there is. */
export interface Found {
  w: Wanted
  cards: readonly Card[]
  total: number
  /** Nothing at all: how many there are with only the text, and the one filter that is in the way. */
  plain: readonly Card[]
  plainTotal: number
  drop: Part | null
}

/** Shared with the phone's search page. */
export async function look(catalog: Catalog, w: Wanted): Promise<Found> {
  const cards = await catalog.find(w, PAGE)
  const total = cards.length < PAGE ? cards.length : await catalog.total(w)
  if (total > 0 || w.parts.length === 0) return { w, cards, total, plain: [], plainTotal: 0, drop: null }
  const plain = w.typed ? await catalog.find(w.plain(), PAGE) : []
  const plainTotal = plain.length < PAGE ? plain.length : await catalog.total(w.plain())
  let drop: Part | null = null
  // With one filter, leaving it out is the same as leaving all of them out.
  if (w.parts.length > 1) {
    for (const part of w.parts) {
      if ((await catalog.total(w.without(part))) > 0) {
        drop = part
        break
      }
    }
  }
  return { w, cards, total: 0, plain, plainTotal, drop }
}

/** The same answer with the next titles behind it. */
export async function lookFurther(catalog: Catalog, f: Found): Promise<Found> {
  const known = new Set(f.cards.map((it) => it.key))
  const more = ((await orNull(() => catalog.find(f.w, PAGE, f.cards.length))) ?? []).filter((it) => !known.has(it.key))
  // Nothing new any more: then this is all there is, whatever the count said.
  return { ...f, cards: f.cards.concat(more), total: more.length === 0 ? f.cards.length : f.total }
}

/** Looking in the languages the viewer does not follow. */
export interface Others {
  asked: boolean
  /** What is there; null until it is known. */
  there: readonly Elsewhere[] | null
  ask: () => void
}

/** Asked for one search at a time: another text or filter starts without. Shared with the phone's search page. */
export function useOthers(w: Wanted, catalog: Catalog): Others {
  const id = JSON.stringify([w.text, w.kind, w.genres, w.years])
  const [at, setAt] = useState<{ id: string; there: readonly Elsewhere[] | null } | null>(null)
  const now = at !== null && at.id === id ? at : null
  const asked = now !== null
  useLaunched(
    async (s) => {
      if (!asked) return
      const there = (await s.guard(orNull(() => catalog.elsewhere(w)))) ?? []
      setAt({ id, there })
    },
    [id, asked],
  )
  return useMemo(() => ({ asked, there: now?.there ?? null, ask: () => setAt((was) => (was?.id === id ? was : { id, there: null })) }), [asked, now, id])
}

/** All there is in the viewer's own languages is on the page, and the same can be looked for in the others. */
export const othersToo = (f: Found): boolean => f.w.typed && f.w.genres === 0 && f.w.services === 0 && !f.w.kids && f.cards.length >= f.total

/** The lines under the field (on a phone: the chips). Sort is the one that is no [Part]. */
export class Line extends KEnum<'KIND' | 'GENRES' | 'YEARS' | 'SORT'> {
  static readonly entries: Line[] = []
  private constructor(name: 'KIND' | 'GENRES' | 'YEARS' | 'SORT', readonly label: StringKey, readonly icon: Sym) {
    super(name, Line.entries.length)
    Line.entries.push(this)
  }
  static readonly KIND = new Line('KIND', 'filter_kind', 'Kind')
  static readonly GENRES = new Line('GENRES', 'filter_genres', 'Tag')
  static readonly YEARS = new Line('YEARS', 'filter_year', 'Calendar')
  static readonly SORT = new Line('SORT', 'filter_sort', 'Sort')

  /** What is set now, short: a mix by its name, two by their names, more as a number. */
  value(w: Wanted): string {
    if (this === Line.KIND) return kindTitle(w.kind)
    if (this === Line.SORT) return sortTitle(w.order.name)
    if (this === Line.YEARS) return short(w.years.map(yearsTitle))
    const mix = Mix.of(w.genres)
    return mix ? mixTitle(mix.name) : short(Genre.of(w.genres).map((it) => genreTitle(it.name)))
  }
}

const short = (names: readonly string[]): string => (names.length === 0 ? t('any') : names.length > 2 ? t('n_chosen', names.length) : names.join(', '))

/** What can be sorted by: what fits best only means something with a text. */
export const sortChoices = (w: Wanted): Sort[] => (w.typed ? [Sort.MATCH] : []).concat([Sort.NEW, Sort.RATING, Sort.YEAR, Sort.AZ])
/** [s] chosen; the order that goes without saying is not remembered as a choice. */
export const sortedAs = (w: Wanted, s: Sort): Wanted => w.copy({ sort: s === new Wanted({ text: w.text }).order ? null : s })

/** The genres to choose from: what gives a title now, and what was chosen already, by name. */
export const genreChoices = (w: Wanted, counts: ReadonlyMap<Genre, number> | null): Genre[] =>
  counts === null ? [] : sortedBy(Genre.entries.filter((it) => counts.has(it) || maskHas(w.genres, it.bit)), (it) => genreTitle(it.name))

/** One genre, or two that go together ([Mix]): its name, which titles are meant, and a picture of one of them. */
export interface GenreTile {
  name: string
  bits: number
  art: string | null
}

/** Every genre there is something of, and the mixes of them, by name. Shared with the phone's search page. */
export function useGenreTiles(services: number, kids: boolean): readonly GenreTile[] {
  const c = useContainer()
  return useProduce<readonly GenreTile[]>(
    [],
    async (_s, set) => {
      const some = (await orNull(() => c.catalog.genreCounts(new Wanted({ services, kids })))) ?? new Map<Genre, number>()
      const tiles = Array.from(some.keys())
        .map((it): GenreTile => ({ name: genreTitle(it.name), bits: it.bit, art: null }))
        .concat(Mix.entries.filter((it) => some.has(it.a) && some.has(it.b)).map((it) => ({ name: mixTitle(it.name), bits: it.bits, art: null })))
      const all = sortedWith(tiles, (a, b) => a.name.localeCompare(b.name, Texts.language))
      // The names stand at once, the pictures come in after them.
      set(all)
      const art = await orNull(() => c.recommender.genreArt(all.map((it) => it.bits), services, kids))
      return art ? all.map((it) => ({ ...it, art: art.get(it.bits) ?? null })) : all
    },
    [services, kids],
  )
}

/** The page's own lines. */
type Row =
  | { kind: 'whole'; key: string; size: number; draw: () => ReactNode }
  | { kind: 'posters'; key: string; cards: readonly Card[]; first: boolean; near: boolean; words?: ReadonlyArray<string | null> }

/**
 * Type a name, choose kinds, genres and years, or both at once. Before anything was asked it shows what is popular and
 * every genre. Within [service] only what that service has.
 */
export function SearchScreen(p: { nav: Nav; focus: FocusRequester; service?: Service | null; kids?: boolean; initial?: string | null; onDeep?: (deep: boolean) => void }): JSX.Element {
  const { nav } = p
  const service = p.service ?? null
  const services = service?.bit ?? 0
  const kids = p.kids === true
  const initial = p.initial ?? ''
  const c = useContainer()
  const [chosen, setChosen] = useState(() => new Wanted({ text: initial }))
  const w = useMemo(() => chosen.copy({ services, kids }), [chosen, services, kids])
  const [typing, setTyping] = useState(false)
  /** The filter whose panel is open. */
  const [panel, setPanel] = useState<Line | null>(null)
  const [found, setFound] = useState<Found | null>(null)
  const field = useFocusRequester()
  const firstKey = useFocusRequester()
  const firstFound = useFocusRequester()
  const firstElsewhere = useFocusRequester()
  const lines = useConst(() => new Map(Line.entries.map((it) => [it, new FocusRequester()])))
  // Asked for by name, tried until it is there: what it goes to is only drawn after the choice that asks for it.
  const [go, setGo] = useState<{ to: FocusRequester } | null>(null)
  const goTo = (to: FocusRequester) => setGo({ to })
  useLaunched(
    async (s) => {
      if (go === null) return
      for (let i = 0; i < 60; i++) {
        if (go.to.requestFocus()) return
        await s.delay(30)
      }
    },
    [go],
  )
  useEffect(() => setChosen((was) => (was.text === initial && was.parts.length === 0 && was.sort === null ? was : new Wanted({ text: initial }))), [initial])
  useLaunched(async (s) => {
    await s.delay(120)
    goTo(field)
  }, [])
  const onDeep = p.onDeep
  useEffect(() => onDeep?.(panel !== null), [panel, onDeep])

  // Live TV too (not within one streaming service): channels, and matches and shows on now, later or from catch-up.
  // A genre or a year says nothing about a channel, so with a filter on only films and series are meant.
  const hits = useLiveHits(service === null ? w.text : '')
  const only = w.typed && w.parts.length === 0
  const live = service === null && only ? hits : null
  const text = useRef(w.text)
  const renamed = useFlow(c.catalog.renamed)
  useLaunched(
    async (s) => {
      const typed = w.text !== text.current
      text.current = w.text
      if (!w.asked) return setFound(null)
      if (typed) await s.delay(180)
      const it = await s.guard(orNull(() => look(c.catalog, w)))
      if (!it) return
      setFound(it)
      // Not for what is found on the way to the word that is being typed.
      await s.delay(600)
      if (w.typed) await orNull(() => c.catalog.settleNames(it.cards))
    },
    [w.id, renamed],
  )
  // A genre chosen on the page itself is gone with the page: the remote goes to the first title of it.
  const toFirst = useRef(false)
  useEffect(() => {
    if (!toFirst.current || found === null) return
    toFirst.current = false
    goTo(found.total > 0 ? firstFound : field)
  }, [found, firstFound, field])

  const others = useOthers(w, c.catalog)

  const popular = useProduce<readonly Card[]>([], async () => (await orNull(() => c.recommender.popular(services, kids))) ?? [], [services, kids])
  const genres = useGenreTiles(services, kids)

  const { tint, setArt } = useArtTint()
  const ring = useRingHost()
  const list = useConst(() => new LazyListState())
  // Live TV is found after the films and goes above them, and what is popular comes in above the genres. The list keeps
  // the first item it shows in place, which would leave it out of sight above: while the remote is not in there it
  // shows from the top.
  const inFound = useRef(false)
  const foundFocus = useConst<FocusProps>(() => ({
    onFocusChanged: (st) => {
      inFound.current = st.hasFocus
      // With the remote among the titles there is nothing to type: the filters come back.
      if (st.hasFocus) setTyping(false)
    },
  }))
  const answer = found?.w.id
  useEffect(() => {
    if (!inFound.current) void list.scrollToItem(0)
  }, [live, answer, popular, list])
  // The remote goes to the field before the keys go: taken away from under it, it would land on a filter.
  useBackHandler(typing && panel === null, () => {
    field.requestFocus()
    setTyping(false)
  })

  // More titles come in before the last ones are reached; asked for once per answer, whatever line says so.
  const further = useRef<Found | null>(null)
  const more = (f: Found) => {
    if (further.current === f) return
    further.current = f
    void lookFurther(c.catalog, f).then((it) => setFound((now) => (now === f ? it : now)))
  }

  const rows = useMemo((): Row[] => {
    const out: Row[] = []
    const whole = (key: string, size: number, draw: () => ReactNode) => out.push({ kind: 'whole', key, size, draw })
    const sub = (key: string, label: string, top: number) => whole(key, 20 + top, () => <div className={'text-titleMedium ' + css.sub} data-top={top}>{label}</div>)
    const posters = (cards: readonly Card[], total: number) =>
      chunked(cards, COLUMNS).forEach((five, i) => out.push({ kind: 'posters', key: 'p' + i, cards: five, first: i === 0, near: cards.length < total && (i + 1) * COLUMNS > cards.length - 15 }))
    const f = found
    if (f === null || !w.asked) {
      if (popular.length > 0) {
        whole('popular', 31, () => <Heading text={t('popular_now')} />)
        whole('popular-row', 156, () => <PopularRow cards={popular} nav={nav} onArt={setArt} />)
      }
      if (genres.length > 0) {
        whole('genres', 39, () => <div className={css.genresHeading}><Heading text={t('filter_genres')} /></div>)
        whole('genres-tiles', Math.ceil(genres.length / GENRES_WIDE) * (64 + GAP) - GAP, () => (
          <GenreTiles
            all={genres}
            onArt={setArt}
            onGenres={(bits) => {
              toFirst.current = true
              setChosen((was) => was.copy({ genres: bits }))
            }}
          />
        ))
      }
      return out
    }
    const onLive = live !== null && !live.isEmpty
    if (onLive) whole('live', 250, () => <LiveBlock hits={live!} filmsToo={f.total > 0} nav={nav} />)
    if (f.total > 0) {
      whole('heading', 31, () => <Heading text={wantedTitle(f.w)} count={counted(f.w, f.total)} />)
      posters(f.cards, f.total)
    } else if (onLive || (service === null && only && live === null)) {
      // Still looking on live TV: saying "nothing" now would be too soon.
    } else if (f.plainTotal === 0 && f.drop === null) {
      whole('nothing', 22, () => <div className={'text-titleLarge ' + css.none}>{f.w.typed ? t('nothing_found_for', f.w.text.trim()) : t('nothing_found_filter')}</div>)
    } else {
      whole('heading', 31, () => <Heading text={wantedTitle(f.w)} count={counted(f.w, 0)} />)
      whole('help', 66, () => (
        <Help
          f={f}
          onPlain={() => {
            toFirst.current = true
            setChosen((was) => new Wanted({ text: was.text }))
          }}
          onDrop={(part) => {
            toFirst.current = true
            setChosen((was) => was.without(part))
          }}
        />
      ))
      if (f.plain.length > 0) {
        sub('plain', t('without_filters'), 12)
        posters(f.plain.slice(0, 10), 0)
      }
    }
    if (!othersToo(f)) return out
    const there = others.there
    if (there === null || there.length === 0) {
      // The button stays where it is, also when there is nothing: the remote is on it.
      whole('everywhere', 48, () => (
        <div className={css.everywhere}>
          <Pill text={t(others.asked && there === null ? 'loading' : 'search_all_languages')} onClick={others.ask} selected />
          {there !== null ? <div className={'text-bodyLarge ' + css.noneElsewhere}>{t('nothing_other_languages')}</div> : null}
        </div>
      ))
      return out
    }
    whole('elsewhere', 39, () => <div className={css.elsewhere}><Heading text={t('in_other_languages')} /></div>)
    chunked(there, COLUMNS).forEach((five, i) =>
      out.push({ kind: 'posters', key: 'o' + i, cards: five.map((it) => it.card), first: i === 0, near: false, words: five.map((it) => spokenIn(it.languages)) }),
    )
    return out
  }, [found, w, popular, genres, live, only, service, nav, setArt, others])

  // In Kotlin all of this is one grid: a line of its own for the headings, a cell for each poster. Compose keeps
  // that grid on its first ITEM in sight, so the list of lines says which items its lines hold.
  const items = useMemo((): LazyItems => {
    const keys: string[] = []
    const lineOf: number[] = []
    const first: number[] = []
    rows.forEach((row, i) => {
      first.push(keys.length)
      for (const key of row.kind === 'posters' ? row.cards.map((it) => (row.words ? 'other ' : '') + it.key) : ['#' + row.key]) {
        keys.push(key)
        lineOf.push(i)
      }
    })
    return { count: keys.length, key: (item) => keys[item], first: (line) => first[line], line: (item) => lineOf[item] }
  }, [rows])

  // What was found may still be below the screen, where there is nothing to go to yet.
  const there = others.there
  useEffect(() => {
    if (there === null || there.length === 0) return
    const at = items.count - there.length - 1
    if (at < 0 || items.key(at) !== '#elsewhere') return
    void list.scrollToItem(at)
    goTo(firstElsewhere)
    // Only when they come in, not with every change of the list above them.
  }, [there])

  const draw = (i: number): ReactNode => {
    const row = rows[i]
    if (row.kind === 'whole') return row.draw()
    return (
      <div className={css.line} data-poster-line="">
        {row.near && found ? <Near f={found} more={more} /> : null}
        {row.cards.map((card, n) => (
          <div key={card.key} className={css.cell} data-cell={card.key}>
            <PosterCard card={card} small onClick={() => nav.openTitle(card.key)} onFocus={() => setArt(card.poster)} focus={row.first && n === 0 ? { requester: row.words ? firstElsewhere : firstFound } : undefined} word={row.words?.[n]} hostedRing />
          </div>
        ))}
      </div>
    )
  }
  const onFocusItem = (_i: number, node: FocusNode) => {
    const el = node.element
    const track = el ? (el.closest('[data-track]') as HTMLElement | null) : null
    // Only the posters have the ring of this list: it goes when the remote moves onto something else.
    if (el && track && el.closest('[data-poster-line]')) ring.onFocusTile(node, el, track)
    else ring.host.left(null)
  }

  const restorer = useFocusRestorer(field)
  const speech = useSpeech(w.text, (it) => setChosen((was) => was.copy({ text: it })))
  return (
    <div className={css.page}>
      {tint}
      <FocusGroup className={css.side} focus={{ ...restorer.focus, requester: [p.focus, restorer.requester] }}>
        <SearchField
          text={w.text}
          typing={typing}
          service={service}
          speech={speech}
          focus={{ requester: field }}
          onClick={() => {
            setTyping(!typing)
            goTo(typing ? field : firstKey)
          }}
        />
        {typing ? (
          <SearchKeyboard text={w.text} onText={(it) => setChosen((was) => was.copy({ text: it }))} firstKey={firstKey} speech={speech} className={css.keys} />
        ) : (
          <div className={css.filters}>
            {Line.entries.map((it) => (
              <div key={it.name} className={css.filter}>
                <ChoiceRow text={t(it.label)} selected={false} onClick={() => setPanel(it)} icon={it.icon} value={it.value(w)} valueMax={124} opens focus={{ requester: lines.get(it)! }} testId={'filter-' + it.name} />
              </div>
            ))}
            {w.parts.length > 0 || w.sort !== null ? (
              <>
                <div className={css.divider} />
                <ChoiceRow
                  text={t('clear_filters')}
                  selected={false}
                  onClick={() => {
                    field.requestFocus()
                    setChosen((was) => new Wanted({ text: was.text }))
                  }}
                  icon="Close"
                  testId="filter-clear"
                />
              </>
            ) : null}
          </div>
        )}
      </FocusGroup>
      <div className={css.results}>
        <LazyColumn
          className={css.fill}
          state={list}
          count={rows.length}
          itemKey={(i) => rows[i].key}
          items={items}
          focus={foundFocus}
          itemSize={(i) => {
            const row = rows[i]
            return row.kind === 'posters' ? 156 : row.size
          }}
          spacing={GAP}
          contentPadding={{ start: 32, end: EDGE, bottom: 64 }}
          onFocusItem={onFocusItem}
          onFocusLeft={() => ring.host.left(null)}
          overlay={ring.ring}
        >
          {draw}
        </LazyColumn>
      </div>
      {panel ? (
        <FilterPanel
          line={panel}
          w={w}
          total={found !== null && found.w.id === w.id ? found.total : null}
          onChange={setChosen}
          onDone={() => {
            setPanel(null)
            goTo(lines.get(panel)!)
          }}
        />
      ) : null}
    </div>
  )
}

/** Drawn with the lines near the end of what was found so far. */
function Near(p: { f: Found; more: (f: Found) => void }): null {
  useEffect(() => p.more(p.f))
  return null
}

/** What is typed. White with the remote on it; OK opens the keyboard under it. */
function SearchField(p: { text: string; typing: boolean; service: Service | null; speech: Speech; focus: FocusProps; onClick: () => void }): JSX.Element {
  const [focused, setFocused] = useState(false)
  // That it can be typed in is said where the remote is.
  const caret = p.typing && !p.speech.on
  const hint = focused && !p.typing ? t('search_press_ok') : p.service !== null ? t('search_in', p.service.label) : t('search_field')
  return (
    <Tile
      onClick={p.onClick}
      className={css.field + (p.typing ? ' ' + css.open : '')}
      scale={1}
      ring={false}
      color="var(--ink-surface)"
      focusedColor="var(--ink-text)"
      focusedContent="var(--ink-bg)"
      focus={{ ...p.focus, onFocusChanged: (st) => setFocused(st.isFocused) }}
      testId="search-field"
    >
      <div className={css.fieldRow}>
        <SymIcon sym="Search" size={18} />
        {/* Where the next letter comes: with nothing typed that is before the hint, not after it. */}
        {caret && p.text === '' ? <div className={css.caret + ' ' + css.caretFirst} data-testid="search-caret" /> : null}
        {p.speech.on ? (
          <div className={css.fieldInput}>{p.speech.input('text-titleMedium ' + css.typedInput, hint)}</div>
        ) : p.text === '' ? (
          <div className={'text-titleMedium ' + css.fieldHint}>{hint}</div>
        ) : (
          <div className={'text-titleMedium ' + css.fieldText}>
            <span>{p.text}</span>
          </div>
        )}
        {caret && p.text !== '' ? <div className={css.caret} data-testid="search-caret" /> : null}
        {p.typing ? null : <SymIcon sym="Keyboard" size={20} className={css.fieldKeys} />}
      </div>
    </Tile>
  )
}

function Heading(p: { text: string; count?: string }): JSX.Element {
  return (
    <div className={css.heading}>
      <div className={'text-headlineMedium ' + css.headingText}>{p.text}</div>
      {p.count !== undefined ? <div className={'text-bodyMedium ' + css.count} data-testid="search-count">{p.count}</div> : null}
    </div>
  )
}

/** What is popular, in one line that scrolls sideways. */
function PopularRow(p: { cards: readonly Card[]; nav: Nav; onArt: (art: string | null) => void }): JSX.Element {
  const list = useConst(() => new LazyListState())
  return (
    <LazyRow className={css.popular} state={list} count={p.cards.length} itemKey={(i) => p.cards[i].key} itemSize={104} spacing={GAP}>
      {(i) => <PosterCard card={p.cards[i]} small onClick={() => p.nav.openTitle(p.cards[i].key)} onFocus={() => p.onArt(p.cards[i].poster)} />}
    </LazyRow>
  )
}

/** Every genre, three beside each other: its name on its picture, which runs out of the tile's own colour. */
function GenreTiles(p: { all: readonly GenreTile[]; onArt: (art: string | null) => void; onGenres: (bits: number) => void }): JSX.Element {
  return (
    <div>
      {chunked(p.all, GENRES_WIDE).map((line) => (
        <div key={line[0].bits} className={css.genreLine}>
          {line.map((g) => (
            <Tile key={g.bits} onClick={() => p.onGenres(g.bits)} onFocus={() => p.onArt(g.art)} className={css.genre} scale={1} ring={false} color="var(--ink-surface)" focusedColor="var(--ink-surface)" focusRing={CORNER}>
              <div className={css.genreFace}>
                {g.art !== null ? (
                  <div className={css.genreArt}>
                    <Image src={sized(g.art, 'w300')} alt="" scale="crop" className={css.fill} />
                    <div className={css.genreShade} />
                  </div>
                ) : null}
                <TileEdge />
                <Lines max={2} className={'text-labelLarge ' + css.genreName}>{g.name}</Lines>
              </div>
            </Tile>
          ))}
        </div>
      ))}
    </div>
  )
}

/** Nothing matches: what there would be without the filters, and the ways to get there. */
function Help(p: { f: Found; onPlain: () => void; onDrop: (part: Part) => void }): JSX.Element {
  const { w, plainTotal, drop } = p.f
  return (
    <div>
      <div className={'text-bodyLarge lines ' + css.why}>{withoutFilters(p.f)}</div>
      <div className={css.ways}>
        {plainTotal > 0 ? <Pill text={plural('show_those', plainTotal)} onClick={p.onPlain} selected className={css.way} /> : null}
        {drop !== null ? <Pill text={t('only_drop', partTitle(w, drop))} onClick={() => p.onDrop(drop)} selected className={css.way} /> : null}
      </div>
    </div>
  )
}

/** "Nothing is all of this together. Without the filters there are 12 titles for 'bat'." */
export const withoutFilters = (f: Found): string => (f.plainTotal > 0 ? t('nothing_all') + ' ' + plural('without_filters_n', f.plainTotal, f.w.text.trim()) : t('nothing_all'))

/** What was found on live TV, two beside each other; above films only the first few until "Show all". */
function LiveBlock(p: { hits: Hits; filmsToo: boolean; nav: Nav }): JSX.Element {
  const { hits } = p
  // Kotlin's remember(hits): something else found starts with the first few again.
  const [all, setAll] = useState<Hits | null>(null)
  const first = useFocusRequester()
  useLaunched(
    async (s) => {
      if (all === null) return
      await s.delay(60)
      first.requestFocus()
    },
    [all],
  )
  const now: ReadonlyArray<LiveChannel | Hit> = [...hits.channels, ...hits.onNow]
  const many = now.length + hits.later.length + hits.again.length
  // Something has to be seen of each part before the films; all of it when there are no films.
  const cut = p.filmsToo && all !== hits && many > LIVE_FIRST
  const room = (left: number) => Math.min(Math.max(left, 0), 2)
  const groups: ReadonlyArray<readonly [StringKey | null, ReadonlyArray<LiveChannel | Hit>]> = !cut
    ? [[null, now], ['later', hits.later], ['watch_again', hits.again]]
    : [
        [null, now.slice(0, LIVE_FIRST)],
        ['later', hits.later.slice(0, room(LIVE_FIRST - now.length))],
        ['watch_again', hits.again.slice(0, room(LIVE_FIRST - now.length - hits.later.length))],
      ]
  let n = 0
  return (
    <div className={css.live} data-testid="search-live">
      <Heading text={t('tab_live')} count={hits.onNow.length > 0 ? plural('n_on_now', hits.onNow.length) : undefined} />
      {groups.map(([label, those]) =>
        those.length === 0 ? null : (
          <div key={label ?? 'now'}>
            {label !== null ? <div className={'text-titleMedium ' + css.part}>{t(label)}</div> : null}
            {chunked(those, 2).map((two, i) => (
              <div key={i} className={css.two}>
                {two.map((one) => {
                  const focus = n++ === 0 ? { requester: first } : undefined
                  return one instanceof Hit ? (
                    <AiringTile key={one.channel.family + one.airing.start} hit={one} focus={focus} onClick={() => p.nav.openProgramme(one.channel, one.airing)} />
                  ) : (
                    <ChannelTile key={one.family} ch={one} focus={focus} onClick={() => Playback.live(one.main.id)} />
                  )
                })}
              </div>
            ))}
          </div>
        ),
      )}
      {cut ? (
        <div className={css.showAll}>
          <Pill text={plural('show_all_n', many)} onClick={() => setAll(hits)} selected />
        </div>
      ) : null}
    </div>
  )
}

function LiveTile(p: { logo: string | null; name: string; title: string; line: string; progress?: number | null; focus?: FocusProps; onClick: () => void }): JSX.Element {
  return (
    <Tile onClick={p.onClick} className={css.liveTile} scale={1} ring={false} focusedColor="var(--ink-text)" focusedContent="var(--ink-bg)" focus={p.focus}>
      <div className={css.liveFace}>
        <div className={css.logo}>
          {p.logo !== null && p.logo.trim() !== '' ? (
            <Image src={p.logo} scale="fit" />
          ) : (
            <Lines max={2} className="text-labelSmall">
              {p.name}
            </Lines>
          )}
        </div>
        <div className={css.liveText}>
          <div className={'text-labelLarge ' + css.cut}>{p.title}</div>
          <div className={'text-note ' + css.cut}>{p.line === '' ? '\u00a0' : p.line}</div>
          {p.progress != null ? (
            <div className={css.bar}>
              <div style={{ width: Math.min(Math.max(p.progress, 0), 1) * 100 + '%' }} />
            </div>
          ) : null}
        </div>
      </div>
    </Tile>
  )
}

function ChannelTile(p: { ch: LiveChannel; focus?: FocusProps; onClick: () => void }): JSX.Element {
  const c = useContainer()
  const now = useProduce<string | null>(
    null,
    async (s, set) => {
      await s.delay(250)
      set((await s.guard(orNull(() => c.liveSession.schedule(p.ch, 1))))?.[0]?.title ?? null)
    },
    [p.ch.family],
  )
  return <LiveTile logo={p.ch.logo} name={String(p.ch.number)} title={p.ch.name} line={now ?? ''} focus={p.focus} onClick={p.onClick} />
}

function AiringTile(p: { hit: Hit; focus?: FocusProps; onClick: () => void }): JSX.Element {
  const a = p.hit.airing
  const ch = p.hit.channel
  const now = Date.now()
  const onNow = a.start <= now && a.stop > now
  const finished = useFinished(ch.family, a.start, a.stop)
  const over = onNow ? finished : null
  return (
    <LiveTile
      logo={ch.logo ?? a.logo}
      name={ch.name}
      title={a.title}
      line={over != null ? [t('race_done'), nextLine(over)].filter((x) => x != null).join(' · ') : onNow ? t('on_now_until', hm(a.stop)) : dayTime(a.start) + ' · ' + ch.name}
      progress={onNow && over == null ? (now - a.start) / Math.max(a.stop - a.start, 1) : null}
      focus={p.focus}
      onClick={p.onClick}
    />
  )
}

/** One filter, in the panel at the right: every choice with how many titles it gives. */
function FilterPanel(p: { line: Line; w: Wanted; total: number | null; onChange: (w: Wanted) => void; onDone: () => void }): JSX.Element {
  const { line, w, onChange, onDone } = p
  const catalog = useContainer().catalog
  const first = useFocusRequester()
  // The number stays while the next one is looked up, so nothing flickers.
  const n = useRef(p.total)
  if (p.total !== null) n.current = p.total
  const many = n.current === null ? '\u00a0' : plural('choose_many', n.current)
  const thisYear = useConst(() => new Date().getFullYear())
  const kinds = useProduce<Map<number | null, number> | null>(null, async () => (line === Line.KIND ? ((await orNull(() => catalog.kindCounts(w))) ?? new Map()) : null), [])
  const genres = useProduce<Map<Genre, number> | null>(null, async () => (line === Line.GENRES ? ((await orNull(() => catalog.genreCounts(w))) ?? new Map()) : null), [w.id])
  const years = useProduce<Array<[Years, number]> | null>(null, async () => (line === Line.YEARS ? ((await orNull(() => catalog.yearCounts(w, thisYear))) ?? []) : null), [])
  // Where the remote starts: the first line that is on. Kept, so it does not jump while lines go on and off.
  const at = useRef<number | null>(null)
  const title = t(line.label)
  const row = (key: string, text: string, on: boolean, isFirst: boolean, onClick: () => void, value?: number) => (
    <ChoiceRow key={key} text={text} selected={on} onClick={onClick} value={value === undefined ? null : String(value)} focus={isFirst ? { requester: first } : undefined} testId={'choice-' + key} />
  )
  if (line === Line.KIND) {
    const all = [null, KIND_MOVIE, KIND_SERIES]
    return (
      <SidePanel title={title} onDone={onDone} first={first} ready={kinds !== null}>
        {all.map((k) =>
          row(k === null ? 'all' : String(k), kindTitle(k), w.kind === k, w.kind === k, () => {
            onChange(w.copy({ kind: k }))
            onDone()
          }, kinds?.get(k) ?? 0),
        )}
      </SidePanel>
    )
  }
  if (line === Line.SORT) {
    return (
      <SidePanel title={title} onDone={onDone} first={first}>
        {sortChoices(w).map((it) =>
          row(it.name, sortTitle(it.name), w.order === it, w.order === it, () => {
            onChange(sortedAs(w, it))
            onDone()
          }),
        )}
      </SidePanel>
    )
  }
  if (line === Line.GENRES) {
    const all = genreChoices(w, genres)
    const on = all.findIndex((it) => maskHas(w.genres, it.bit))
    if (genres !== null && at.current === null) at.current = on + 1
    return (
      <SidePanel title={title} subtitle={many} onDone={onDone} first={first} ready={genres !== null} startAt={at.current ?? 0}>
        {[row('any', t('all_genres'), w.genres === 0, on < 0, () => onChange(w.copy({ genres: 0 })))].concat(
          all.map((it, i) => row(it.name, genreTitle(it.name), maskHas(w.genres, it.bit), i === on, () => onChange(w.toggleGenre(it)), genres?.get(it) ?? 0)),
        )}
      </SidePanel>
    )
  }
  const all = (years ?? []).map((it) => it[0])
  w.years.forEach((it) => {
    if (!all.some((y) => sameYears(y, it))) all.push(it)
  })
  const on = all.findIndex((it) => w.has(it))
  if (years !== null && at.current === null) at.current = on + 1
  return (
    <SidePanel title={title} subtitle={many} onDone={onDone} first={first} ready={years !== null} startAt={at.current ?? 0}>
      {[row('any', t('any_year'), w.years.length === 0, on < 0, () => onChange(w.copy({ years: [] })))]
        .concat(all.map((it, i) => row(String(it.from), yearsTitle(it), w.has(it), i === on, () => onChange(w.toggleYears(it)), years?.find((y) => sameYears(y[0], it))?.[1] ?? 0)))
        .concat([panelNote(t('only_years_with'))])}
    </SidePanel>
  )
}

// ---- the keyboard -----------------------------------------------------------------------------

/** What the text becomes when a key is pressed, and for the four keys under them. */
export const typeKey = (text: string, key: string): string => text + key
export const typeSpace = (text: string): string => text + ' '
export const deleteLast = (text: string): string => text.slice(0, -1)
export const clearText = (_text: string): string => ''

/** The TV's own keyboard, with its voice typing where it has that: see [SearchKeyboard]. */
export interface Speech {
  on: boolean
  start: () => void
  /** For the key that starts it: the remote stays there until the TV's keyboard is done. */
  focus: FocusProps
  /** Stands where the typed text is while it is on. */
  input: (className: string, hint: string) => JSX.Element
}

export function useSpeech(text: string, onText: (s: string) => void): Speech {
  const [speaking, setSpeaking] = useState(false)
  const speakingNow = useRef(false)
  speakingNow.current = speaking
  const input = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (speaking) input.current?.focus()
  }, [speaking])
  const stop = () => {
    input.current?.blur()
    setSpeaking(false)
  }
  useKeyboardHidden(() => {
    if (speakingNow.current) stop()
  })
  const focus: FocusProps = {
    onFocusChanged: (st) => {
      if (!st.isFocused && speakingNow.current) stop()
    },
    onPreviewKey: (e) => {
      if (!speakingNow.current) return false
      if (isImeDone(e) || isImeCancel(e)) {
        if (e.action === 'down') stop()
        return true
      }
      return false
    },
  }
  return {
    on: speaking,
    start: () => setSpeaking(true),
    focus,
    input: (className, hint) => (
      <input
        ref={input}
        className={className}
        type="text"
        value={text}
        placeholder={hint}
        tabIndex={-1}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        onChange={(e) => onText(e.target.value)}
        onBlur={() => setSpeaking(false)}
      />
    ),
  }
}

/**
 * The letters and numbers as keys, with speak, space, delete and clear: far quicker with a remote than the TV's
 * own keyboard. With a [hint] what was typed shows above it; without, the page shows it itself (and the TV's
 * keyboard there too: [speech]).
 *
 * Like Kotlin's Column this is NOT a focus group: its `focusRestorer { firstKey }` sits on a Column without
 * `focusGroup()`, so it never acts for an arrow move (its properties land on each key, which nothing comes
 * "into"). Every key is a plain candidate beside the results and the top bar, and nothing remembers the last key. Compose's own search by
 * position decides the rest. (A restorer that does act is `useFocusRestorer` in kit/focus/react.tsx.)
 *
 * Speak: Android starts the TV's speech recognition. Here the TV's own keyboard takes that place: an <input>
 * stands where the typed text is and gets the browser's focus, which opens the keyboard (voice typing where
 * the TV has it). What is typed or spoken there is the search text as it changes; Done or Cancel (what each
 * TV sends: components/Ime.ts) ends it and the remote is still on the key.
 *
 * Who watches in a language with an alphabet of its own has one more key, that switches the letters
 * ([Alphabet.offered]); the text stays.
 */
export function SearchKeyboard(p: { text: string; onText: (s: string) => void; firstKey: FocusRequester; hint?: string; speech?: Speech; className?: string }): JSX.Element {
  const { text, onText } = p
  const c = useContainer()
  const content = useFlow(c.prefs.content)
  const profile = useFlow(c.profiles.active)?.id ?? null
  const lastUsed = useFlow(c.prefs.keyboards)
  const alphabets = useMemo(() => Alphabet.offered(content), [content])
  // What this profile typed with last time; setKeyboard writes it at once. Without a profile only this keyboard knows.
  const [pressed, setPressed] = useState<string | null>(null)
  const alphabet = Alphabet.chosen((profile === null ? pressed : lastUsed.get(profile)) ?? null, alphabets)
  const next = alphabets[(alphabets.indexOf(alphabet) + 1) % alphabets.length] as Alphabet
  const rowEnds = useMemo(() => alphabet.rows.map(() => new FocusRequester()), [alphabet])
  // As wide as the letters together: four keys, or five of which the last has the room of two letters.
  const more = alphabets.length > 1
  const bottomKey = more ? css.key : css.wideKey
  const own = useSpeech(text, onText)
  const speech = p.speech ?? own
  return (
    <div className={css.keyboardColumn + (p.className ? ' ' + p.className : '')}>
      {p.hint !== undefined ? (
        <div className={css.typed}>
          {speech.on ? (
            speech.input('text-headlineMedium ' + css.typedInput, p.hint)
          ) : (
            <span className={'text-headlineMedium ' + css.typedText + (text === '' ? ' ' + css.hint : '')}>{text === '' ? p.hint : text}</span>
          )}
        </div>
      ) : null}
      {alphabet.rows.map((line, r) => (
        <div key={r} className={css.keyRow}>
          {line.map((k, i) => {
            // Left on the first key jumps to the last key of the row. Right on the last key goes to the results.
            const reqs: FocusRequester[] = []
            if (r === 0 && i === alphabet.first) reqs.push(p.firstKey)
            if (i === line.length - 1) reqs.push(rowEnds[r])
            const f: FocusProps = { requester: reqs, left: i === 0 && line.length > 1 ? rowEnds[r] : undefined }
            return (
              <Tile key={k} onClick={() => onText(typeKey(text, k))} className={css.key} scale={1} ring={false} focus={f} focusedColor="var(--ink-text)" focusedContent="var(--ink-bg)">
                <div className={css.keyFace}>
                  <span className="text-titleMedium">{k.toUpperCase()}</span>
                </div>
              </Tile>
            )
          })}
        </div>
      ))}
      <div className={css.keyRow + ' ' + css.lastRow}>
        {more && (
          <Tile onClick={() => (profile === null ? setPressed(next.name) : void c.prefs.setKeyboard(profile, next.name))} className={css.key} scale={1} ring={false} focusedColor="var(--ink-text)" focusedContent="var(--ink-bg)" testId="search-alphabet">
            <div className={css.keyFace}>
              <span className="text-labelLarge">{next.label}</span>
            </div>
          </Tile>
        )}
        <Tile onClick={speech.start} className={bottomKey} scale={1} ring={false} focus={speech.focus} focusedColor="var(--ink-text)" focusedContent="var(--ink-bg)" testId="search-speak">
          <div className={css.keyFace}>
            <SymIcon sym="Mic" />
          </div>
        </Tile>
        <Tile onClick={() => onText(typeSpace(text))} className={bottomKey} scale={1} ring={false} focusedColor="var(--ink-text)" focusedContent="var(--ink-bg)">
          <div className={css.keyFace}>
            <SymIcon sym="SpaceBar" />
          </div>
        </Tile>
        <Tile onClick={() => onText(deleteLast(text))} className={bottomKey} scale={1} ring={false} focusedColor="var(--ink-text)" focusedContent="var(--ink-bg)">
          <div className={css.keyFace}>
            <SymIcon sym="Backspace" />
          </div>
        </Tile>
        <Tile onClick={() => onText(clearText(text))} className={more ? css.doubleKey : css.wideKey} scale={1} ring={false} focusedColor="var(--ink-text)" focusedContent="var(--ink-bg)">
          <div className={css.keyFace}>
            <span className="text-labelLarge">{t('key_clear')}</span>
          </div>
        </Tile>
      </div>
    </div>
  )
}
