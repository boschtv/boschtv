/**
 * A development screen that shows every shared component in every state, with made-up data and no
 * network (pictures are drawn as SVG data addresses), to look at on a TV and to test against.
 * Open the app with #gallery behind the address.
 *
 * For the tests it puts `window.__gallery` in place: tile render counts and the hold state.
 */
import { useEffect, useMemo, useRef, type CSSProperties } from 'react'
import { FocusGroup, useFocusRequester } from '../kit/focus/react'
import { focusEngine } from '../kit/focus/engine'
import { MutableStateFlow } from '../kit/flow'
import { useConst } from '../kit/hooks'
import { LazyColumn, LocalBringIntoViewSpec } from '../kit/lazy/LazyList'
import { LazyVerticalGrid } from '../kit/lazy/LazyVerticalGrid'
import { TvBringIntoViewSpec } from '../kit/lazy/layout'
import { DP } from '../kit/stage'
import { CardMenu, CardMenuHost, type CardMenuLibrary } from './CardMenu'
import {
  CardRow,
  ChoiceRow,
  EDGE,
  floatingPanel,
  HoldPacer,
  Holding,
  IconAction,
  MainButton,
  MetaLine,
  NavItem,
  PanelHeader,
  PanelSection,
  Pill,
  POSTER_H,
  POSTER_W,
  PosterCard,
  RenderCount,
  ROW_PAD_TOP,
  ROW_TITLE_H,
  RowStyle,
  useRingHost,
  WithPivot,
  duration,
  Card,
  HomeRow,
  KIND_SERIES,
  Service,
} from './Components'
import { TitleQuery } from '../data/Catalog'
import { WhatsNew } from '../data/NewEpisodes'
import { TitleOrLogo } from './HeroArt'
import css from './Gallery.module.css'

// ---- made-up pictures ----------------------------------------------------------------------------

const HUES = [210, 340, 28, 140, 265, 190, 8, 52, 300, 165]

function svg(w: number, h: number, body: string): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '">' + body + '</svg>')
}

function gradient(id: string, hue: number): string {
  return (
    '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="hsl(' + hue + ',70%,55%)"/><stop offset="1" stop-color="hsl(' + ((hue + 60) % 360) + ',60%,22%)"/>' +
    '</linearGradient></defs>'
  )
}

/** A poster: a coloured gradient with the number in it. */
export function posterPicture(n: number): string {
  const hue = HUES[n % HUES.length]
  return svg(
    236,
    354,
    gradient('g', hue) +
      '<rect width="236" height="354" fill="url(#g)"/>' +
      '<circle cx="180" cy="80" r="46" fill="rgba(255,255,255,0.18)"/>' +
      '<text x="20" y="320" font-family="Arial" font-weight="700" font-size="64" fill="white">' + n + '</text>',
  )
}

/** A wide picture (key art): wider, darker, with its own mark. */
export function widePicture(n: number, withTitle: boolean): string {
  const hue = HUES[(n + 3) % HUES.length]
  return svg(
    780,
    439,
    gradient('w', hue) +
      '<rect width="780" height="439" fill="url(#w)"/>' +
      '<rect x="420" y="40" width="300" height="300" rx="150" fill="rgba(255,255,255,0.12)"/>' +
      (withTitle ? '<text x="40" y="400" font-family="Arial" font-weight="800" font-size="72" fill="white">TITLE ' + n + '</text>' : ''),
  )
}

function logoPicture(n: number): string {
  return svg(300, 100, '<text x="0" y="80" font-family="Georgia" font-style="italic" font-weight="700" font-size="76" fill="#f5e6c8">Logo ' + n + '</text>')
}

/** What a row of the gallery wants different on its tiles. */
interface CardExtra {
  wideImage?: string | null
  progress?: number | null
  label?: string | null
}

function makeCard(n: number, extra: CardExtra = {}): Card {
  // One in six is new (added yesterday, from this year), one in thirteen a series with a new season.
  const fresh = n % 6 === 1
  const newSeason = n % 13 === 2
  const kind = n % 3 === 0 || newSeason ? KIND_SERIES : 0
  const key = 'k' + n
  if (newSeason) {
    const seasons = new Set<string>()
    WhatsNew.seasons.forEach((k) => seasons.add(k))
    seasons.add(key)
    WhatsNew.seasons = seasons
  }
  // Some tiles have key art, some a backdrop with a logo laid on it, some no wide picture at all,
  // and one in eleven no poster: every way a tile can look.
  const look = n % 4
  return new Card(
    key,
    kind,
    'Title number ' + n + (n % 5 === 0 ? ' with a rather long name that runs on' : ''),
    fresh ? new Date().getFullYear() : 2020 + (n % 7),
    n % 11 === 10 ? null : posterPicture(n),
    look === 1 ? widePicture(n, false) : null,
    6 + (n % 4) * 0.7,
    0,
    0,
    0,
    0,
    fresh ? Math.floor(Date.now() / 1000) - 86400 : 0,
    'What it is about, in a few lines.',
    extra.progress ?? null,
    extra.label ?? null,
    extra.wideImage ?? null,
    look === 1 ? logoPicture(n) : '',
    look === 0 ? widePicture(n, true) : look === 1 ? '' : null,
  )
}

function cards(from: number, count: number, extra?: (n: number) => CardExtra): Card[] {
  const out: Card[] = []
  for (let n = from; n < from + count; n++) out.push(makeCard(n, extra ? extra(n) : {}))
  return out
}

function makeRows(): HomeRow[] {
  const continueCards = cards(100, 12, (n) => ({
    wideImage: widePicture(n, false),
    progress: n % 4 === 0 ? 1 : n % 4 === 1 ? 0.42 : n % 4 === 2 ? 0.01 : null,
    label: n % 2 === 0 ? 'S2 E' + (n % 9) : null,
  }))
  return [
    new HomeRow('continue', 'Continue watching', continueCards, RowStyle.WIDE),
    new HomeRow('top10-movies', 'Top 10 movies this week', cards(200, 10), RowStyle.TOP),
    new HomeRow('popular', 'Popular right now (40 titles, loops)', cards(1, 40), RowStyle.POSTER, [], new TitleQuery()),
    new HomeRow('short', 'A short row (6 titles, does not loop)', cards(300, 6)),
    new HomeRow('services', 'Choose your streaming service', [], RowStyle.SERVICES, Service.entries.slice(0, 6)),
    new HomeRow('genre-action', 'Action (45 titles)', cards(400, 45), RowStyle.POSTER, [], new TitleQuery()),
    new HomeRow('new-movies', 'Recently added (no New badges)', cards(500, 20)),
  ]
}

// ---- the test hooks ----------------------------------------------------------------------------

declare global {
  interface Window {
    __gallery?: { renders: typeof RenderCount; holding: typeof Holding; menu: typeof CardMenu }
  }
}

/** A library in memory, for the card menu. */
function memoryLibrary(): CardMenuLibrary {
  const list = new Set<string>()
  const ratings = new Map<string, boolean | null>()
  return {
    inList: async (k) => list.has(k),
    rating: async (k) => ratings.get(k) ?? null,
    toggleList: async (k) => {
      if (list.has(k)) list.delete(k)
      else list.add(k)
      return list.has(k)
    },
    rate: async (k, v) => {
      ratings.set(k, v)
    },
    removeFromContinue: async () => {},
    watchedSeasons: async () => null,
    progressOf: async () => [],
    version: new MutableStateFlow(0),
  }
}

// ---- the screen ----------------------------------------------------------------------------------

type Section = { kind: 'row'; row: HomeRow } | { kind: 'grid' } | { kind: 'controls' } | { kind: 'panel' } | { kind: 'logos' }

export function Gallery(): JSX.Element {
  const rows = useConst(makeRows)
  const first = useFocusRequester()
  const pacer = useConst(() => new HoldPacer((e) => focusEngine.handleKey(e)))
  const library = useConst(memoryLibrary)
  const log = useRef<HTMLDivElement | null>(null)
  const say = (text: string) => {
    if (log.current) log.current.textContent = text
  }
  useEffect(() => {
    window.__gallery = { renders: RenderCount, holding: Holding, menu: CardMenu }
    const timer = setTimeout(() => first.requestFocus(), 60)
    return () => clearTimeout(timer)
  }, [first])

  const sections: Section[] = useMemo(
    () => [...rows.map((row) => ({ kind: 'row' as const, row })), { kind: 'grid' }, { kind: 'controls' }, { kind: 'panel' }, { kind: 'logos' }],
    [rows],
  )
  const rootFocus = useMemo(() => ({ onPreviewKey: (e: Parameters<HoldPacer['onPreviewKey']>[0]) => pacer.onPreviewKey(e) }), [pacer])
  const pageStyle = { '--page-tint': '#0a0d22', '--page-tint-clear': 'rgba(10, 13, 34, 0)' } as CSSProperties

  const render = (i: number) => {
    const s = sections[i]
    if (s.kind === 'row') {
      return (
        <CardRow
          row={s.row}
          testId={'row-' + s.row.id}
          firstFocus={i === 0 ? first : null}
          onFocus={(c) => say(c ? 'Focus ' + c.title : 'Focus')}
          onClick={(c) => say('Click ' + c.title)}
          onMore={s.row.more ? () => say('See all ' + s.row.title) : null}
          onService={(sv) => say('Service ' + sv.label)}
        />
      )
    }
    if (s.kind === 'grid') return <GridSection say={say} />
    if (s.kind === 'controls') return <Controls say={say} />
    if (s.kind === 'logos') return <Logos />
    return <PanelDemo say={say} />
  }

  return (
    <div className={css.page} style={pageStyle} data-testid="gallery">
      <FocusGroup className={css.fill} focus={rootFocus}>
        <WithPivot pivot={ROW_TITLE_H + ROW_PAD_TOP}>
          <LazyColumn
            className={css.fill}
            count={sections.length}
            itemKey={(i) => i}
            itemSize={(i) => (sections[i].kind === 'grid' ? 470 : sections[i].kind === 'row' ? 221 : 200)}
            contentPadding={{ top: 20, bottom: 300 }}
            data-testid="gallery-column"
          >
            {render}
          </LazyColumn>
        </WithPivot>
      </FocusGroup>
      <div ref={log} className={css.log} data-testid="log" />
      <CardMenuHost nav={{ resumeTitle: (k) => say('Play ' + k), openTitle: (k) => say('Open ' + k) }} library={library} />
    </div>
  )
}

/** A Browse-style grid: posters with one sliding ring, Compose's own TV scroll rule. */
function GridSection(p: { say: (s: string) => void }): JSX.Element {
  const items = useConst(() => cards(600, 60))
  const ringHost = useRingHost()
  const content = (i: number) => {
    const c = items[i]
    return <PosterCard card={c} onClick={() => p.say('Click ' + c.title)} hostedRing />
  }
  return (
    <div className={css.section} data-testid="grid-section">
      <div className={css.heading}>Grid (60 posters, one sliding ring)</div>
      <LocalBringIntoViewSpec.Provider value={TvBringIntoViewSpec}>
        <LazyVerticalGrid
          className={css.grid}
          count={items.length}
          itemKey={(i) => items[i].key}
          minSize={POSTER_W}
          cellHeight={POSTER_H}
          horizontalSpacing={12}
          verticalSpacing={16}
          contentPadding={{ start: EDGE, end: EDGE, top: 22, bottom: 64 }}
          onFocusItem={(_, node) => {
            const track = node.element?.closest('[data-track]') as HTMLElement | null
            if (node.element && track) ringHost.onFocusTile(node, node.element, track)
          }}
          onFocusLeft={() => ringHost.host.left(null)}
          overlay={ringHost.ring}
          data-testid="grid"
        >
          {content}
        </LazyVerticalGrid>
      </LocalBringIntoViewSpec.Provider>
    </div>
  )
}

function Controls(p: { say: (s: string) => void }): JSX.Element {
  return (
    <div className={css.section} data-testid="controls">
      <div className={css.heading}>Buttons, pills, bar items</div>
      <FocusGroup className={css.line}>
        <MainButton text="Play" icon="PlayArrow" onClick={() => p.say('Play')} />
        <span className={css.gap} />
        <MainButton text="Trailer" primary={false} onClick={() => p.say('Trailer')} />
        <span className={css.gap} />
        <IconAction icon="BookmarkAdd" label="My List" onClick={() => p.say('My List')} />
        <span className={css.gap} />
        <IconAction icon="ThumbUp" label="I like this" active onClick={() => p.say('Like')} />
        <span className={css.gap} />
        <Pill text="Season 1" selected onClick={() => p.say('Season 1')} />
        <span className={css.gap} />
        <Pill text="Season 2" onClick={() => p.say('Season 2')} />
        <span className={css.gap} />
        <Pill text="Primary" primary onClick={() => p.say('Primary')} />
        <span className={css.gap} />
        <Pill text="" icon="Info" onClick={() => p.say('Info')} />
      </FocusGroup>
      <FocusGroup className={css.line}>
        <NavItem label="" icon="Info" selected={false} description="Search" onClick={() => p.say('Search')} />
        <span className={css.gapSmall} />
        <NavItem label="Home" selected onClick={() => p.say('Home')} />
        <span className={css.gapSmall} />
        <NavItem label="Movies" selected={false} onClick={() => p.say('Movies')} />
        <span className={css.gapSmall} />
        <NavItem label="Series" selected={false} dot onClick={() => p.say('Series')} />
        <span className={css.gapSmall} />
        <NavItem label="Live TV" icon="PlayArrow" selected={false} onClick={() => p.say('Live')} />
      </FocusGroup>
      <div className={css.line}>
        <MetaLine parts={['2024', '★ 7.4', duration(6540), 'Comedy, Romance', '', null]} />
      </div>
    </div>
  )
}

function PanelDemo(p: { say: (s: string) => void }): JSX.Element {
  return (
    <div className={css.section} data-testid="panel">
      <div className={css.heading}>Panel lines (hold OK on a tile for the card menu)</div>
      <FocusGroup className={floatingPanel + ' ' + css.panel}>
        <PanelHeader title="Audio and subtitles" subtitle="Title number 7 · 2024" />
        <PanelSection text="Audio" />
        <ChoiceRow text="English" detail="5.1 · Dolby Digital" selected onClick={() => p.say('English')} />
        <ChoiceRow text="Dutch" selected={false} onClick={() => p.say('Dutch')} />
        <PanelSection text="Settings" />
        <ChoiceRow text="Previews" selected={false} icon="PlayArrow" toggle onClick={() => p.say('Previews')} />
        <ChoiceRow text="Sound in previews" selected={false} icon="Info" toggle={false} onClick={() => p.say('Sound')} />
        <ChoiceRow text="Subtitle size" selected={false} value="Large" opens onClick={() => p.say('Size')} />
      </FocusGroup>
    </div>
  )
}

function Logos(): JSX.Element {
  return (
    <div className={css.section} data-testid="logos">
      <div className={css.heading}>Title as logo or text</div>
      <div className={css.logoLine}>
        <TitleOrLogo title="A title shown as its logo" logo={logoPicture(5)} />
        <span className={css.gap} />
        <TitleOrLogo title="A title without a logo, in text over two lines at most" logo="" />
      </div>
    </div>
  )
}

/** For the e2e test: where the focused element is. */
export function focusedKey(): string | null {
  return focusEngine.active?.element?.getAttribute('data-key') ?? null
}

export const GALLERY_DP = DP
