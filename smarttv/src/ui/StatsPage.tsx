import type { FocusRequester } from '../kit/focus/engine'
import { PosterCard } from './Components'
import type { Nav } from './Home'
import { Columns, Figures, Lines } from './StatsBars'
import { t } from './Texts'
import { useStats } from './useStats'
import css from './StatsPage.module.css'

/** Settings > Your stats: what this profile watched, on all its devices together. Every card is a stop for the remote: that is how the page scrolls. */
export function StatsSection(p: { nav: Nav; first: FocusRequester }): JSX.Element | null {
  const s = useStats()
  if (s === null) return null
  return (
    <div className={css.page}>
      <div className={css.head}>
        <div className={'text-titleMedium ' + css.value}>{s.name}</div>
        <div className={'text-bodyMedium ' + css.about}>{s.since}</div>
      </div>
      {s.empty ? (
        <span className={'text-bodyMedium lines ' + css.name}>{t('stats_empty')}</span>
      ) : (
        <>
          <Figures figures={s.totals} first={p.first} />
          <div className={css.cards}>{s.times.map((it) => <Columns key={it.title} of={it} />)}</div>
          {s.kinds.length > 0 ? <div className={css.cards}>{s.kinds.map((it) => <Lines key={it.title} of={it} />)}</div> : null}
          {s.facts.length > 0 ? <Figures figures={s.facts} /> : null}
          {s.most.length > 0 ? (
            <div className={css.mostBlock}>
              <div className={'text-titleMedium ' + css.title}>{t('stats_most')}</div>
              <div className={css.most}>
                {s.most.map(([card, time]) => (
                  <div key={card.key} className={css.mostTitle}>
                    <PosterCard card={card} onClick={() => p.nav.openTitle(card.key)} badge={false} small="stats" />
                    <div className={'text-bodyMedium ' + css.mostTime}>{time}</div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}
