/**
 * ui/EpisodePanel.kt: OK on an episode you cannot watch yet: when it comes, and the way to the series if you want
 * that. The tile gets the remote back when the panel closes.
 */
import { fullDay, soonWord, today, type Soon } from '../data/EpisodeDates'
import type { FocusRequester } from '../kit/focus/engine'
import { useFocusRequester } from '../kit/focus/react'
import { MutableStateFlow } from '../kit/flow'
import { useFlow } from '../kit/hooks'
import { ChoiceRow } from './components/Basics'
import type { Card } from './components/types'
import { SidePanel } from './Notifications'
import { t } from './Texts'
import css from './EpisodePanel.module.css'

interface Shown {
  card: Card
  soon: Soon
  tile: FocusRequester
  toSeries: () => void
}

export const EpisodePanel = {
  shown: new MutableStateFlow<Shown | null>(null),
  open(card: Card, soon: Soon, tile: FocusRequester, toSeries: () => void): void {
    this.shown.value = { card, soon, tile, toSeries }
  },
}

export function EpisodePanelHost(): JSX.Element | null {
  const s = useFlow(EpisodePanel.shown)
  return s ? <Panel key={s.card.key} shown={s} /> : null
}

function Panel(p: { shown: Shown }): JSX.Element {
  const s = p.shown
  const first = useFocusRequester()
  const close = (back = true) => {
    EpisodePanel.shown.value = null
    if (back) setTimeout(() => s.tile.requestFocus(), 60)
  }
  const now = today()
  const on = s.soon.day
  return (
    <SidePanel title={s.card.title} onDone={() => close()} subtitle={[s.soon.code, s.soon.name].filter((x) => x !== '').join(' · ')} first={first}>
      {[
        <div key="when" className={css.when} data-testid="episode-when">
          <div className={'text-headlineMedium ' + css.word}>{soonWord(s.soon, now)}</div>
          <div className={'text-bodyMedium ' + css.day}>{on > now ? fullDay(on) : t('episode_came_out', fullDay(on))}</div>
        </div>,
        <ChoiceRow key="series" text={t('go_to_series')} selected={false} onClick={() => (close(false), s.toSeries())} focus={{ requester: first }} icon="List" opens testId="episode-series" />,
      ]}
    </SidePanel>
  )
}
