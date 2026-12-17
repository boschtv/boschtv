/**
 * ui/CardMenu.kt: holding OK on a film or series: what can be done with it without opening its page
 * (play it, put it on My List, say whether you like it; in Continue watching, take it out of there).
 * The tile gets the remote back when the menu closes.
 *
 * Also SidePanel from ui/Notifications.kt, the frame the menu is drawn in: Notifications.kt is not ported
 * yet; when it is, SidePanel moves there and this file imports it.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useBackHandler } from '../kit/focus/back'
import { Cancel, focusEngine, type FocusRequester } from '../kit/focus/engine'
import { FocusGroup, Focusable, useFocusRequester } from '../kit/focus/react'
import { MutableStateFlow } from '../kit/flow'
import { useFlow, useScope } from '../kit/hooks'
import { Key, OK_KEYS } from '../kit/keys'
import { LazyColumn } from '../kit/lazy/LazyList'
import { DP } from '../kit/stage'
import { ChoiceRow, floatingPanel, PanelHeader } from './components/Basics'
import { KIND_SERIES, type Card } from './components/types'
import type { Sym } from './Sym'
import { t } from './Texts'
import css from './CardMenu.module.css'

export const CardMenu = {
  shown: new MutableStateFlow<CardMenuShown | null>(null),
  open(card: Card, row: string | null, tile: FocusRequester | null): void {
    this.shown.value = { card, row, tile }
  },
}

export interface CardMenuShown {
  card: Card
  row: string | null
  tile: FocusRequester | null
}

/** What the menu reads and changes in the profile's library (data/Library.kt, ported with the data layer). */
export interface CardMenuLibrary {
  inList(key: string): Promise<boolean>
  rating(key: string): Promise<boolean | null>
  toggleList(key: string): Promise<boolean>
  rate(key: string, liked: boolean | null): Promise<void>
  removeFromContinue(key: string): Promise<void>
}

/** Where the menu's lines go (MainActivity's Nav). */
export interface CardMenuNav {
  resumeTitle(key: string): void
  openTitle(key: string): void
}

export function CardMenuHost(p: { nav: CardMenuNav; library: CardMenuLibrary }): JSX.Element | null {
  const s = useFlow(CardMenu.shown)
  if (!s) return null
  return <CardMenuPanel key={s.card.key} shown={s} nav={p.nav} library={p.library} />
}

function CardMenuPanel(p: { shown: CardMenuShown; nav: CardMenuNav; library: CardMenuLibrary }): JSX.Element {
  const s = p.shown
  const card = s.card
  const lib = p.library
  const scope = useScope()
  const [inList, setInList] = useState<boolean | null>(null)
  const [liked, setLiked] = useState<boolean | null>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    scope.launch(async (sc) => {
      const l = await sc.guard(lib.inList(card.key))
      const r = await sc.guard(lib.rating(card.key))
      setInList(l)
      setLiked(r)
      setReady(true)
    })
  }, [card.key, lib, scope])
  // Closed: the tile it came from has the remote again. Gone somewhere else: nothing to give back.
  const close = (back = true) => {
    CardMenu.shown.value = null
    if (back && s.tile) {
      const tile = s.tile
      setTimeout(() => tile.requestFocus(), 60)
    }
  }
  const inContinue = s.row === 'continue' || card.progress != null
  interface Line {
    label: string
    icon: Sym
    toggle?: boolean | null
    detail?: string | null
    run: () => void
  }
  const lines: Line[] = [
    { label: t('play'), icon: 'PlayArrow', detail: card.progress != null ? card.label : null, run: () => (close(false), p.nav.resumeTitle(card.key)) },
    { label: t('more_info'), icon: 'Info', run: () => (close(false), p.nav.openTitle(card.key)) },
    { label: t('tab_my_list'), icon: 'BookmarkAdd', toggle: inList === true, run: () => scope.launch(async () => setInList(await lib.toggleList(card.key))) },
    {
      label: t('like'),
      icon: 'ThumbUp',
      toggle: liked === true,
      run: () => {
        const next = liked === true ? null : true
        setLiked(next)
        scope.launch(() => lib.rate(card.key, next))
      },
    },
    {
      label: t('dislike'),
      icon: 'ThumbDown',
      toggle: liked === false,
      run: () => {
        const next = liked === false ? null : false
        setLiked(next)
        scope.launch(() => lib.rate(card.key, next))
      },
    },
  ]
  if (inContinue) {
    lines.push({
      label: t('remove_from_continue'),
      icon: 'Delete',
      run: () => {
        close(false)
        scope.launch(() => lib.removeFromContinue(card.key))
      },
    })
  }
  const first = useFocusRequester()
  const kind = t(card.kind === KIND_SERIES ? 'kind_series' : 'kind_movie')
  const subtitle = [kind, card.year != null ? String(card.year) : null].filter((x) => x != null).join(' · ')
  return (
    <SidePanel title={card.title} onDone={() => close()} subtitle={subtitle} first={first} ready={ready} icon={card.kind === KIND_SERIES ? 'List' : 'Movie'}>
      {lines.map((l, i) => (
        <ChoiceRow
          key={l.label}
          text={l.label}
          selected={false}
          onClick={l.run}
          focus={i === 0 ? { requester: first } : undefined}
          icon={l.icon}
          iconOn={l.toggle === true}
          toggle={l.toggle ?? null}
          opens={l.toggle == null && l.icon !== 'Delete'}
          detail={l.detail}
          testId={'card-menu-' + i}
        />
      ))}
    </SidePanel>
  )
}

/**
 * ui/Notifications.kt's SidePanel: a panel on the right, over a dimmed page, as the film player's: a
 * title, then lines to choose from. The first line takes the focus; Back closes it.
 */
export function SidePanel(p: {
  title: string
  onDone: () => void
  subtitle?: string | null
  first?: FocusRequester
  ready?: boolean
  /** Shown next to the title (the Kotlin code passes it; the calm panels show none). */
  icon?: Sym
  /** The first and last lines: with both, Up on the first goes to the last and Down on the last to the first. */
  top?: FocusRequester | null
  last?: FocusRequester | null
  children: ReactNode[]
}): JSX.Element {
  const frame = useFocusRequester()
  const ownFirst = useFocusRequester()
  const first = p.first ?? ownFirst
  const ready = p.ready ?? true
  useEffect(() => {
    // Until its lines are there the panel itself holds the focus, so nothing underneath moves.
    if (!ready) {
      frame.requestFocus()
      return
    }
    const timer = setTimeout(() => {
      if (!first.requestFocus()) frame.requestFocus()
    }, 80)
    return () => clearTimeout(timer)
  }, [ready, first, frame])
  // Opened by holding OK: until OK is pressed anew, its repeats and its release do not press the first line.
  const armed = useRef(false)
  const latest = useRef(p)
  latest.current = p
  const focus = useMemo(
    () => ({
      exit: () => Cancel,
      onPreviewKey: (e: { key: Key; action: 'down' | 'up'; repeatCount: number }) => {
        if (!armed.current && OK_KEYS.has(e.key)) {
          if (e.action === 'down' && e.repeatCount === 0) armed.current = true
          else return true
        }
        // Back closes it at once, when the button is let go.
        if (e.key === Key.BACK) {
          if (e.action === 'up') latest.current.onDone()
          return true
        }
        const q = latest.current
        const up = e.key === Key.DPAD_UP
        if (!q.top || !q.last || e.action !== 'down' || (!up && e.key !== Key.DPAD_DOWN)) return false
        if (focusEngine.moveFocus(up ? 'up' : 'down')) return true
        ;(up ? q.last : q.top).requestFocus()
        return true
      },
    }),
    [],
  )
  useBackHandler(true, () => latest.current.onDone())
  const header = <PanelHeader title={p.title} subtitle={p.subtitle} />
  const items = [header, ...p.children]
  return (
    <FocusGroup className={css.scrim} focus={focus} data-testid="side-panel">
      <div className={floatingPanel + ' ' + css.panel} style={{ width: 360 * DP + 'px' }}>
        <Focusable className={css.frame} focus={{ requester: frame }} />
        <LazyColumn
          count={items.length}
          itemKey={(i) => i}
          itemSize={(i) => (i === 0 ? 40 : 34)}
          spacing={3}
          contentPadding={{ start: 18, end: 18, top: 22, bottom: 22 }}
          className={css.lines}
        >
          {(i) => items[i]}
        </LazyColumn>
      </div>
    </FocusGroup>
  )
}
