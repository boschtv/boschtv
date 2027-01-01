/** The cards and bars of "Your stats" (StatsPage.kt). */
import type { ReactNode } from 'react'
import type { FocusRequester } from '../kit/focus/engine'
import { Tile } from './Components'
import { about, howLong, type Bars, type Figure } from './useStats'
import css from './StatsPage.module.css'

/** Only to look at: the remote stops on it, OK does nothing. */
function Card(p: { first?: FocusRequester; className?: string; children: ReactNode }): JSX.Element {
  return (
    <Tile onClick={() => {}} className={css.card} shape={12} scale={1} focus={p.first ? { requester: p.first } : undefined} testId="stats-card">
      <div className={css.inside + (p.className ? ' ' + p.className : '')}>{p.children}</div>
    </Tile>
  )
}

export function Figures(p: { figures: Figure[]; first?: FocusRequester }): JSX.Element {
  return (
    <div className={css.cards}>
      {p.figures.map((f, i) => (
        <Card key={f.name} first={i === 0 ? p.first : undefined} className={css.figure}>
          <div className={'text-titleLarge ' + css.value}>{f.value}</div>
          <div className={'text-note ' + css.name}>{f.name}</div>
          {f.about !== undefined ? <div className={'text-note ' + css.about}>{f.about}</div> : null}
        </Card>
      ))}
    </div>
  )
}

export const most = (b: Bars): number => Math.max(1, ...b.bars.map((it) => it[1]))

/** Standing bars, over time; the highest in periwinkle. */
export function Columns(p: { of: Bars }): JSX.Element {
  const top = most(p.of)
  return (
    <Card>
      <div className={'text-titleMedium ' + css.title}>{p.of.title}</div>
      <div className={css.columns}>
        {p.of.bars.map(([name, minutes], i) => (
          <div key={i} className={css.column}>
            {minutes > 0 && (p.of.labels || minutes === top) ? <span className={'text-note ' + css.amount}>{about(minutes)}</span> : null}
            <div className={css.bar + (minutes === 0 ? ' ' + css.none : minutes === top ? ' ' + css.top : '')} style={minutes === 0 ? undefined : { height: `calc(${minutes / top} * var(--bars))` }} />
            <div className={css.ground} />
            <span className={'text-note ' + css.under}>{name}</span>
          </div>
        ))}
      </div>
    </Card>
  )
}

/** Lying bars, from the most to the least; the longest in periwinkle. */
export function Lines(p: { of: Bars }): JSX.Element {
  const top = most(p.of)
  return (
    <Card>
      <div className={'text-titleMedium ' + css.title}>{p.of.title}</div>
      {p.of.bars.map(([name, minutes]) => (
        <div key={name} className={css.line}>
          <span className={'text-bodyMedium ' + css.lineName}>{name}</span>
          <div className={css.lineRoom}>
            <div className={css.lineBar + (minutes === top ? ' ' + css.top : '')} style={{ width: Math.max(2, (100 * minutes) / top) + '%' }} />
          </div>
          <span className={'text-note ' + css.lineAmount}>{howLong(minutes)}</span>
        </div>
      ))}
    </Card>
  )
}
