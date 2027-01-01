import { useStats, about, howLong, type Bars, type Figure } from '../ui/useStats'
import { t } from '../ui/Texts'
import { Loading, Poster, Row } from './parts'
import css from './Stats.module.css'

/** Settings > Your stats, as on the TV (ui/StatsPage.tsx), under each other. */
export function StatsPart(): JSX.Element {
  const s = useStats()
  if (s === null) return <Loading />
  return (
    <div className={css.page} data-testid="stats">
      <header className={css.head}>
        <h2 className={css.name}>{s.name}</h2>
        <p className={css.since}>{s.since}</p>
      </header>
      {s.empty ? (
        <p className={css.empty}>{t('stats_empty')}</p>
      ) : (
        <>
          <Figures figures={s.totals} />
          {s.times.map((it) => (
            <Columns key={it.title} of={it} />
          ))}
          {s.most.length > 0 ? (
            <Row title={t('stats_most')} cards={s.most.map((it) => it[0])}>
              {s.most.map(([card, time]) => (
                <div key={card.key}>
                  <Poster card={card} />
                  <p className={css.time}>{time}</p>
                </div>
              ))}
            </Row>
          ) : null}
          {s.kinds.map((it) => (
            <Lines key={it.title} of={it} />
          ))}
          {s.facts.length > 0 ? <Figures figures={s.facts} /> : null}
        </>
      )}
    </div>
  )
}

function Figures(p: { figures: readonly Figure[] }): JSX.Element {
  return (
    <div className={css.figures}>
      {p.figures.map((f) => (
        <div key={f.name} className={css.figure}>
          <span className={css.value}>{f.value}</span>
          <span className={css.what}>{f.name}</span>
          {f.about !== undefined ? <span className={css.about}>{f.about}</span> : null}
        </div>
      ))}
    </div>
  )
}

const most = (b: Bars): number => Math.max(1, ...b.bars.map((it) => it[1]))

/** Standing bars, over time; the highest in periwinkle. */
function Columns(p: { of: Bars }): JSX.Element {
  const top = most(p.of)
  return (
    <section className={css.card}>
      <h3 className={css.title}>{p.of.title}</h3>
      <div className={css.columns}>
        {p.of.bars.map(([name, minutes], i) => (
          <div key={i} className={css.column}>
            {minutes > 0 && (p.of.labels || minutes === top) ? <span className={css.amount}>{about(minutes)}</span> : null}
            <div className={css.bar + (minutes === top ? ' ' + css.top : '')} style={{ height: minutes === 0 ? 0 : Math.max(4, (110 * minutes) / top) }} />
            <span className={css.under}>{name}</span>
          </div>
        ))}
      </div>
    </section>
  )
}

/** Lying bars, from the most to the least; the longest in periwinkle. */
function Lines(p: { of: Bars }): JSX.Element {
  const top = most(p.of)
  return (
    <section className={css.card}>
      <h3 className={css.title}>{p.of.title}</h3>
      {p.of.bars.map(([name, minutes]) => (
        <div key={name} className={css.line}>
          <span className={css.lineName}>{name}</span>
          <span className={css.lineAmount}>{howLong(minutes)}</span>
          <div className={css.lineBar + (minutes === top ? ' ' + css.top : '')} style={{ width: Math.max(2, (100 * minutes) / top) + '%' }} />
        </div>
      ))}
    </section>
  )
}
