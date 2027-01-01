/**
 * ui/CardMenu.kt: holding OK on a film or series: what can be done with it without opening its page
 * (play it, put it on My List, say whether you like it, tick off a series seen before; in Continue watching, take it
 * out of there).
 * The tile gets the remote back when the menu closes.
 */
import { useEffect, useState } from 'react'
import { SeriesList } from '../data/SeriesList'
import type { FocusRequester } from '../kit/focus/engine'
import { useFocusRequester } from '../kit/focus/react'
import { MutableStateFlow } from '../kit/flow'
import { useFlow, useScope } from '../kit/hooks'
import { reportError } from '../kit/scope'
import { ChoiceRow } from './components/Basics'
import { KIND_SERIES, type Card } from './components/types'
import type { Sym } from './Sym'
import { t } from './Texts'
import { SidePanel } from './Notifications'
import { WatchedPanel, type WatchedLibrary } from './WatchedPanel'

export const CardMenu = {
  shown: new MutableStateFlow<CardMenuShown | null>(null),
  open(card: Card, row: string | null, tile: FocusRequester | null): void {
    // A film series is no title: there is nothing to play, rate or put on a list.
    if (SeriesList.idOf(card.key) !== null) return
    this.shown.value = { card, row, tile }
  },
}

export interface CardMenuShown {
  card: Card
  row: string | null
  tile: FocusRequester | null
}

/** What the menu reads and changes in the profile's library (data/Library.kt, ported with the data layer). */
export interface CardMenuLibrary extends WatchedLibrary {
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
  const [marking, setMarking] = useState(false)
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
  if (card.kind === KIND_SERIES) lines.push({ label: t('mark_watched'), icon: 'Check', run: () => setMarking(true) })
  if (inContinue) {
    lines.push({
      label: t('remove_from_continue'),
      icon: 'Delete',
      run: () => {
        // Not work of this menu: that is cancelled the moment the menu closes.
        // The remote goes back to the tile first; Home moves it on when the tile is gone.
        close()
        lib.removeFromContinue(card.key).catch(reportError)
      },
    })
  }
  const first = useFocusRequester()
  if (marking) return <WatchedPanel key="watched" library={lib} titleKey={card.key} name={card.title} onDone={() => close()} />
  const kind = t(card.kind === KIND_SERIES ? 'kind_series' : 'kind_movie')
  const subtitle = [kind, card.year != null ? String(card.year) : null].filter((x) => x != null).join(' · ')
  return (
    <SidePanel key="menu" title={card.title} onDone={() => close()} subtitle={subtitle} first={first} ready={ready} icon={card.kind === KIND_SERIES ? 'List' : 'Movie'}>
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
