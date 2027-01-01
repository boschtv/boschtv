/**
 * ui/Search.kt: search over the whole catalog, with the app's own on-screen keyboard on the left and the
 * live results on the right: far quicker with a remote than the TV's own keyboard.
 *
 * Voice search (the microphone key, Android's RecognizerIntent) is left out: PORTING.md, "What only Android has".
 * The results are one list of lines (Kotlin: a grid whose live rows span the whole width), because the shared
 * grid has cells of one size only.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Alphabet } from '../core/Alphabet'
import type { Service } from '../core/Taxonomy'
import type { Card } from '../data/Catalog'
import { Hit } from '../data/LiveSearch'
import { Wanted } from '../data/Wanted'
import { MutableStateFlow } from '../kit/flow'
import { chunked } from '../kit/collections'
import { focusEngine, FocusRequester, type FocusNode, type FocusProps } from '../kit/focus/engine'
import { useFocusRequester } from '../kit/focus/react'
import { useConst, useFlow, useFlowAfterStep, useLaunched } from '../kit/hooks'
import { adaptiveCells } from '../kit/lazy/LazyVerticalGrid'
import { LazyColumn, type LazyItems } from '../kit/lazy/LazyList'
import { LazyListState } from '../kit/lazy/LazyListState'
import { DP } from '../kit/stage'
import { Playback } from '../player/Playback'
import { EDGE, POSTER_H, POSTER_W, PosterCard, Tile, useContainer, useRingHost } from './Components'
import { PageTint } from './HeroArt'
import type { Nav } from './Home'
import { liveRows, LiveRow, useLiveHits, type LiveRowItem } from './LiveSearch'
import { isImeCancel, isImeDone, useKeyboardHidden } from './components/Ime'
import { SymIcon } from './Sym'
import { t } from './Texts'
import css from './Search.module.css'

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

// ---- the results ------------------------------------------------------------------------------

type Line =
  | { kind: 'live'; key: string; row: LiveRowItem }
  | { kind: 'heading'; key: string }
  | { kind: 'posters'; key: string; cards: Card[] }
  | { kind: 'none'; key: string }

/** Search over the whole catalog, or with [service] only within that streaming service. */
export function SearchScreen(p: { nav: Nav; focus: FocusRequester; service?: Service | null; initial?: string | null }): JSX.Element {
  const { nav } = p
  const service = p.service ?? null
  const initial = p.initial ?? ''
  const c = useContainer()
  const [text, setText] = useState(initial)
  const [titles, setTitles] = useState<Card[]>([])
  // Live TV too (not within one streaming service): channels, and matches and shows on now, later or from catch-up.
  const found = useLiveHits(service == null ? text : '')
  const live = service == null ? found : null
  const firstKey = useFocusRequester()
  useEffect(() => setText(initial), [initial])
  useLaunched(async (s) => {
    if (text.trim().length < 2) {
      setTitles([])
      return
    }
    await s.delay(180)
    const wanted = new Wanted({ text, services: service?.bit ?? 0 })
    setTitles(wanted.typed ? await s.guard(c.catalog.find(wanted)) : [])
  }, [text])
  useLaunched(async (s) => {
    await s.delay(120)
    firstKey.requestFocus()
  }, [])

  const { tint, setArt } = useArtTint()
  const ring = useRingHost()
  const area = useRef<HTMLDivElement | null>(null)
  const list = useConst(() => new LazyListState())
  // Live TV is found after the films and goes above them. The list keeps the first item it shows in place,
  // which would leave the live rows out of sight above: while the remote is not in the results they show
  // from the top. With the remote on a result, that result stays where it is.
  const inResults = useRef(false)
  const resultsFocus = useConst<FocusProps>(() => ({ onFocusChanged: (st) => { inResults.current = st.hasFocus } }))
  useEffect(() => {
    if (!inResults.current) void list.scrollToItem(0)
  }, [live, list])
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const w = area.current ? area.current.clientWidth : 0
    if (w !== width) setWidth(w)
  })
  // Compose's Adaptive cells are wider than the minimum: the poster fills its cell (size() gives way to the tight width).
  const cellWidths = useMemo(() => (width > 0 ? adaptiveCells(width - (28 + EDGE) * DP, POSTER_W * DP, 12 * DP) : [POSTER_W * DP]), [width])
  const columns = cellWidths.length

  const lines = useMemo(() => {
    const out: Line[] = []
    const rows = live ? liveRows(live, 10) : []
    rows.forEach(([key, row]) => out.push({ kind: 'live', key, row }))
    if (rows.length > 0 && titles.length > 0) out.push({ kind: 'heading', key: 'films' })
    chunked(titles, columns).forEach((cards, i) => out.push({ kind: 'posters', key: 'p' + i + '/' + columns, cards }))
    if (text.trim().length >= 2 && titles.length === 0 && (service != null || live?.isEmpty === true)) out.push({ kind: 'none', key: 'none' })
    return out
  }, [live, titles, columns, text, service])

  // In Kotlin all of this is ONE grid: the live rows and the heading take a whole line each, the posters a
  // cell. Compose keeps that grid on its first ITEM in sight, found again by its key when the results
  // change, so the list of lines says which items its lines hold. The heading and the "nothing found" line
  // have no key in Kotlin: Compose then tells them apart by their place.
  const items = useMemo((): LazyItems => {
    const posters = lines.findIndex((l) => l.kind === 'posters')
    const before = posters < 0 ? lines.length : posters
    const count = before + titles.length + (posters < 0 ? 0 : lines.length - before - Math.ceil(titles.length / columns))
    const keyOfLine = (line: number, item: number) => (lines[line].kind === 'live' ? lines[line].key : '#' + item)
    return {
      count,
      key: (item) => (item < before ? keyOfLine(item, item) : item < before + titles.length ? titles[item - before].key : '#' + item),
      first: (line) => (line < before ? line : Math.min(before + (line - before) * columns, count - 1)),
      line: (item) => (item < before ? item : before + Math.floor((item - before) / columns)),
    }
  }, [lines, titles, columns])

  const playLive = (ch: { main: { id: number } }) => Playback.live(ch.main.id)
  const render = (i: number): ReactNode => {
    const line = lines[i]
    switch (line.kind) {
      case 'live':
        return <LiveRow row={line.row} onChannel={(ch) => playLive(ch)} onAiring={nav.openProgramme} />
      case 'heading':
        return <div className={'text-titleLarge ' + css.heading}>{t('films_and_series')}</div>
      case 'none':
        return <div className={'text-titleLarge ' + css.none}>{t('nothing_found_for', text)}</div>
      default:
        return (
          <div className={css.line} data-poster-line="">
            {line.cards.map((card, ci) => (
              <div key={card.key} className={css.cell} data-cell={card.key} style={{ width: cellWidths[ci] + 'px' }}>
                <PosterCard card={card} onClick={() => nav.openTitle(card.key)} onFocus={() => setArt(card.poster)} hostedRing />
              </div>
            ))}
          </div>
        )
    }
  }
  // The height each line has when drawn, in dp, so that nothing has to be put right after measuring:
  // a titleLarge line is 22 high (the heading has 10 above it, a part's name 10 above and 2 under),
  // a channel 60, a programme 64 (LiveSearch.kt).
  const sizeOf = (i: number): number => {
    const l = lines[i]
    if (l.kind === 'posters') return POSTER_H
    if (l.kind === 'heading') return 32
    if (l.kind === 'none') return 22
    return typeof l.row === 'string' ? 34 : l.row instanceof Hit ? 64 : 60
  }
  const onFocusItem = (_i: number, node: FocusNode) => {
    const el = node.element
    const track = el ? (el.closest('[data-track]') as HTMLElement | null) : null
    // A live row has no ring of this grid: the ring goes when the remote moves onto one.
    if (el && track && el.closest('[data-poster-line]')) ring.onFocusTile(node, el, track)
    else ring.host.left(null)
  }
  return (
    <div className={css.page}>
      {tint}
      <SearchKeyboard
        text={text}
        onText={setText}
        firstKey={firstKey}
        hint={service != null ? t('search_in', service.label) : t('search_hint')}
        className={css.keyboard}
        focus={{ requester: p.focus }}
      />
      <div ref={area} className={css.results}>
        <LazyColumn
          className={css.fill}
          state={list}
          count={lines.length}
          itemKey={(i) => lines[i].key}
          items={items}
          focus={resultsFocus}
          itemSize={sizeOf}
          spacing={16}
          contentPadding={{ start: 28, end: EDGE, top: 22, bottom: 48 }}
          onFocusItem={onFocusItem}
          onFocusLeft={() => ring.host.left(null)}
          overlay={ring.ring}
        >
          {render}
        </LazyColumn>
      </div>
    </div>
  )
}

// ---- the keyboard -----------------------------------------------------------------------------

/** What the text becomes when a key is pressed, and for the four keys under them. */
export const typeKey = (text: string, key: string): string => text + key
export const typeSpace = (text: string): string => text + ' '
export const deleteLast = (text: string): string => text.slice(0, -1)
export const clearText = (_text: string): string => ''

/**
 * The letters and numbers as keys, with speak, space, delete and clear: far quicker with a remote than the TV's
 * own keyboard. What was typed shows above it ([hint] while nothing is). [focus]'s requester is the screen's
 * own way to ask for the remote ([SearchScreen]'s `focus`).
 *
 * Like Kotlin's Column this is NOT a focus group: its `focusRestorer { firstKey }` sits on a Column without
 * `focusGroup()`, so it never acts for an arrow move (its properties land on each key, which nothing comes
 * "into"). Every key is a plain candidate beside the results and the top bar, nothing remembers the last key,
 * and the screen asking for the remote (`requestFocus`) lands on the first key. Compose's own search by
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
export function SearchKeyboard(p: { text: string; onText: (s: string) => void; firstKey: FocusRequester; hint: string; className?: string; focus?: FocusProps }): JSX.Element {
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
  const own = p.focus?.requester
  const ownRequesters = Array.isArray(own) ? own : own ? [own as FocusRequester] : []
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
  const speakFocus: FocusProps = {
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
  return (
    <div className={css.keyboardColumn + (p.className ? ' ' + p.className : '')}>
      <div className={css.typed}>
        {speaking ? (
          <input
            ref={input}
            className={'text-headlineMedium ' + css.typedInput}
            type="text"
            value={text}
            placeholder={p.hint}
            tabIndex={-1}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            onChange={(e) => onText(e.target.value)}
            onBlur={() => setSpeaking(false)}
          />
        ) : (
          <span className={'text-headlineMedium ' + css.typedText + (text === '' ? ' ' + css.hint : '')}>{text === '' ? p.hint : text}</span>
        )}
      </div>
      {alphabet.rows.map((line, r) => (
        <div key={r} className={css.keyRow}>
          {line.map((k, i) => {
            // Left on the first key jumps to the last key of the row. Right on the last key goes to the results.
            const reqs: FocusRequester[] = []
            if (r === 0 && i === alphabet.first) reqs.push(p.firstKey, ...ownRequesters)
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
        <Tile onClick={() => setSpeaking(true)} className={bottomKey} scale={1} ring={false} color="var(--ink-accent)" focus={speakFocus} focusedColor="var(--ink-text)" focusedContent="var(--ink-bg)" testId="search-speak">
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
