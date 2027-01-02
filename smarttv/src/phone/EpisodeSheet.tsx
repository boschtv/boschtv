import { fullDay, soonWord, today, type Soon } from '../data/EpisodeDates'
import { useFlow } from '../kit/hooks'
import { useTint } from '../ui/HeroArt'
import { t } from '../ui/Texts'
import { Ink } from '../ui/Theme'
import type { Card } from '../data/Catalog'
import { episodeSheet } from './heldTitle'
import { useNav } from './nav'
import { firstPicture, Sheet, SheetLine } from './parts'
import css from './parts.module.css'

/** A tap on an episode you cannot watch yet: when it comes, and the way to its series, as on the TV (ui/EpisodePanel.tsx). */
export function EpisodeSheet(): JSX.Element | null {
  const s = useFlow(episodeSheet.shown)
  return s === null ? null : <When key={s.card.key} card={s.card} soon={s.soon} />
}

function When(p: { card: Card; soon: Soon }): JSX.Element {
  const nav = useNav()
  const close = () => (episodeSheet.shown.value = null)
  const on = p.soon.day
  const picture = firstPicture(p.card.wideImage, p.card.backdrop, p.card.poster)
  const colour = useTint(picture, Ink.Bg)
  return (
    <Sheet title={p.card.title} subtitle={[p.soon.code, p.soon.name].filter((x) => x !== '').join(' · ')} picture={picture !== null ? <img src={picture} alt="" /> : null} tone={colour === Ink.Bg ? null : colour} onClose={close}>
      <div className={css.sheetWhen} data-testid="episode-when">
        <span className={css.sheetWhenWord}>{soonWord(p.soon, today())}</span>
        <span className={css.sheetWhenDay}>{on > today() ? fullDay(on) : t('episode_came_out', fullDay(on))}</span>
      </div>
      <SheetLine
        icon="List"
        label={t('go_to_series')}
        testId="episode-series"
        onTap={() => {
          close()
          // The sheet's place in the phone's Back goes first, then the page takes its own.
          setTimeout(() => nav.openTitle(p.card.key), 60)
        }}
      />
    </Sheet>
  )
}
