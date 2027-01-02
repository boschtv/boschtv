import { useState } from 'react'
import { KIND_SERIES } from '../data/db/Entities'
import { SeriesList } from '../data/SeriesList'
import { useFlow, useLaunched, useScope } from '../kit/hooks'
import { haptic } from '../platform/phone'
import { Playback } from '../player/Playback'
import { useContainer } from '../ui/Components'
import { useTint } from '../ui/HeroArt'
import { Ink } from '../ui/Theme'
import { t } from '../ui/Texts'
import type { Card } from '../data/Catalog'
import { useNav } from './nav'
import { firstPicture, Sheet, SheetButtons, SheetLine, type SheetButton } from './parts'
import { titleMenu } from './heldTitle'
import { WatchedLines } from './WatchedLines'

/** Holding a poster or a tile, or the dots beside one: what can be done with it, the TV's menu (ui/CardMenu.tsx) as a sheet. */
export function TitleMenu(): JSX.Element | null {
  const s = useFlow(titleMenu.shown)
  return s === null ? null : <TitleSheet key={s.card.key} card={s.card} row={s.row} />
}

function TitleSheet(p: { card: Card; row?: string }): JSX.Element {
  const { card } = p
  const c = useContainer()
  const nav = useNav()
  const scope = useScope()
  const [inList, setInList] = useState(false)
  const [liked, setLiked] = useState<boolean | null>(null)
  const [marking, setMarking] = useState(false)
  useLaunched(
    async (s) => {
      setInList(await s.guard(c.library.inList(card.key)))
      setLiked(await s.guard(c.library.rating(card.key)))
    },
    [card.key],
  )
  const picture = firstPicture(card.backdrop, card.wideImage, card.poster)
  const colour = useTint(picture, Ink.Bg)
  const close = () => (titleMenu.shown.value = null)
  // The sheet's place in the phone's Back goes first, then a page or the player takes its own.
  const then = (what: () => void) => () => {
    close()
    setTimeout(what, 60)
  }
  const rate = (to: boolean) => () => {
    const next = liked === to ? null : to
    setLiked(next)
    scope.launch(() => c.library.rate(card.key, next))
  }
  // A film series is no title of its own.
  const series = SeriesList.idOf(card.key) !== null
  if (marking) {
    return (
      <Sheet title={t('mark_watched')} subtitle={card.title} onClose={close}>
        <WatchedLines titleKey={card.key} />
      </Sheet>
    )
  }
  const buttons: SheetButton[] = series ? [] : [
    { icon: 'PlayArrow', label: t('play'), onTap: then(() => Playback.title(card.key)) },
    { icon: 'BookmarkAdd', label: t('tab_my_list'), on: inList, onTap: () => void scope.launch(async () => setInList(await c.library.toggleList(card.key))) },
    { icon: 'ThumbUp', label: t('like'), on: liked === true, onTap: rate(true) },
    { icon: 'ThumbDown', label: t('dislike'), on: liked === false, onTap: rate(false) },
  ]
  return (
    <Sheet
      title={card.title}
      subtitle={[t(card.kind === KIND_SERIES ? 'kind_series' : 'kind_movie'), card.year?.toString(), card.label].filter((x) => !!x).join(' · ')}
      picture={picture !== null ? <img src={picture} alt="" /> : null}
      tone={colour === Ink.Bg ? null : colour}
      onClose={close}
    >
      {series ? null : <SheetButtons buttons={buttons} />}
      <SheetLine icon="Info" label={t('more_info')} onTap={then(() => nav.openTitle(card.key))} />
      {!series && card.kind === KIND_SERIES ? <SheetLine icon="Check" label={t('mark_watched')} testId="mark-watched" onTap={() => setMarking(true)} /> : null}
      {p.row === 'continue' || (!series && card.progress != null) ? (
        <SheetLine
          icon="Delete"
          label={t('remove_from_continue')}
          testId="remove-continue"
          onTap={() => {
            close()
            haptic('tick')
            void takeOut(card.key, () => c.library.removeFromContinue(card.key))
          }}
        />
      ) : null}
    </Sheet>
  )
}

/** The tile fades and the ones after it close up; then it is taken out for good, and Home makes the row without it. */
async function takeOut(key: string, remove: () => Promise<void>): Promise<void> {
  const tile = Array.from(document.querySelectorAll<HTMLElement>('[data-tile]')).find((it) => it.dataset.tile === key && it.offsetWidth > 0)
  let gone: Animation | null = null
  if (tile !== undefined && typeof tile.animate === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const gap = parseFloat(getComputedStyle(tile.parentElement!).columnGap) || 0
    const was = tile.offsetWidth
    gone = tile.animate(
      [
        { width: was + 'px', opacity: 1, transform: 'none', marginRight: '0px' },
        { width: was + 'px', opacity: 0, transform: 'scale(0.86)', marginRight: '0px', offset: 0.45 },
        { width: '0px', opacity: 0, transform: 'scale(0.86)', marginRight: -gap + 'px' },
      ],
      { duration: 380, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'forwards' },
    )
    // Not on `finished` alone: an animation of something not drawn may never end.
    await Promise.race([gone.finished.catch(() => undefined), new Promise((done) => setTimeout(done, 500))])
  }
  try {
    await remove()
  } catch (_e) {
    gone?.cancel()
  }
}
