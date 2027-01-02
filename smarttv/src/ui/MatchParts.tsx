/**
 * ui/MatchParts.kt: what the panels about a match are made of, whatever the sport: tabs, two-sided bars, a line
 * for each side.
 */
import type { ReactNode } from 'react'
import { focusEngine } from '../kit/focus/engine'
import { Focusable, FocusGroup } from '../kit/focus/react'
import type { FocusRequester } from '../kit/focus/engine'
import { Key, type KeyEvent } from '../kit/keys'
import type { LazyListState } from '../kit/lazy/LazyListState'
import { DP } from '../kit/stage'
import css from './MatchParts.module.css'

/** One decimal, with a point everywhere as on the scoreboard, and a five rounded up. */
export function oneDecimal(v: number): string {
  // 95.55 is a little less than that in binary: counted in hundredths first, as it is written.
  return (Math.round(Math.round(v * 1000) / 100) / 10).toFixed(1)
}

/** The tabs of a match panel. Going over one shows it: no OK needed. [focus] is asked for on the one that is [selected]; [onFocus]: whether one of them has the focus. */
export function PanelTabs<T extends string>(p: { tabs: ReadonlyArray<readonly [T, string]>; selected: T; focus: FocusRequester; onSelect: (tab: T) => void; onFocus?: (on: boolean) => void }): JSX.Element {
  return (
    // Coming from below goes to the tab that is open, not to the one that happens to be above.
    <FocusGroup className={css.tabs} focus={{ enter: () => p.focus, onFocusChanged: (it) => p.onFocus?.(it.hasFocus) }}>
      {p.tabs.map(([tab, name]) => (
        <Focusable
          key={tab}
          className={css.tab + (tab === p.selected ? ' ' + css.on : '')}
          onClick={() => p.onSelect(tab)}
          focus={{
            requester: tab === p.selected ? p.focus : null,
            onFocusChanged: (it) => {
              if (it.isFocused) p.onSelect(tab)
            },
          }}
        >
          {name}
        </Focusable>
      ))}
    </FocusGroup>
  )
}

/**
 * Up and Down in a match panel: to the next thing that can be selected, and where there is none the list itself
 * moves, so all of it can be read. [reading] is true on a line with nothing above it but text: Up then reads back first.
 * [rest] is true where only text is left below: once it moves, Down keeps reading.
 */
export function readsOn(list: LazyListState, reading: () => boolean, rest: () => boolean = () => false): (k: KeyEvent) => boolean {
  return (k) => {
    const dir = k.key === Key.DPAD_DOWN ? 1 : k.key === Key.DPAD_UP ? -1 : 0
    if (dir === 0 || k.action !== 'down') return false
    const back = dir < 0 && list.scroll > 0 && reading()
    const on = dir > 0 && list.scroll > 0 && rest()
    if (back || on || !focusEngine.moveFocus(dir > 0 ? 'down' : 'up')) list.animateScrollToItem(0, (list.scroll + dir * 320) / DP)
    return true
  }
}

/** A heading in a match panel, with what it is counted in at the other end. */
export function MatchSection(p: { text: string; note?: string }): JSX.Element {
  return (
    <div className={css.section}>
      <span className={css.sectionText}>{p.text.toUpperCase()}</span>
      {p.note !== undefined ? <span className={css.sectionNote}>{p.note}</span> : null}
    </div>
  )
}

/**
 * One number of both sides, each with a bar from the middle outwards. [left] and [right] are how long those are,
 * 0 to 1; the longer one's number is the brighter.
 */
export function DuelLine(p: { label: string; leftText: string; rightText: string; left: number; right: number; leftColor: string; rightColor: string }): JSX.Element {
  const bar = (part: number, color: string, side: string) => (
    <span className={css.track + ' ' + side}>{part > 0 ? <span className={css.fill} style={{ width: Math.min(part, 1) * 100 + '%', background: color }} /> : null}</span>
  )
  return (
    <div className={css.duel}>
      <span className={css.number + (p.left >= p.right ? ' ' + css.best : '')}>{p.leftText}</span>
      {bar(p.left, p.leftColor, css.toLeft)}
      <span className={css.duelLabel}>{p.label}</span>
      {bar(p.right, p.rightColor, '')}
      <span className={css.number + ' ' + css.atEnd + (p.right >= p.left ? ' ' + css.best : '')}>{p.rightText}</span>
    </div>
  )
}

/** What part of both together [a] is. */
export const share = (a: number, b: number): number => (a + b === 0 ? 0 : a / (a + b))

/** Something worth knowing about one of the two: the first words stand out. */
export function FactLine(p: { lead: string; text: string }): JSX.Element {
  return (
    <div className={css.factRoom}>
      <div className={css.fact}>
        <span className={css.lead}>{p.lead}</span> {p.text}
      </div>
    </div>
  )
}

/** One side of a [TrendChart]: a value for each of its labels, null where there is none. */
export interface Trend {
  readonly name: string
  readonly color: string
  readonly values: ReadonlyArray<number | null>
}

/** The least a [TrendChart] spans from top to bottom. */
const MIN_RANGE = 20

/** How wide a [TrendChart] is, in dp: the panel less its margins. */
const WIDTH = 412

/**
 * How two sides did from one of [labels] to the next: a line each, with the last value and the name at its end. The
 * scale fits what there is, but never so closely that a small difference looks large. [height] is in dp.
 */
export function TrendChart(p: { one: Trend; two: Trend; labels: string[]; height: number }): JSX.Element | null {
  const { labels, height } = p
  const all = p.one.values.concat(p.two.values).filter((it): it is number => it !== null)
  if (all.length === 0) return null
  const min = Math.min(...all)
  const max = Math.max(...all)
  const room = Math.max((MIN_RANGE - (max - min + 4)) / 2, 0)
  const lo = Math.floor(min - 2 - room)
  const hi = Math.ceil(max + 2 + room)
  const left = 44
  const right = WIDTH - 114
  const top = 10
  const bottom = height - 20
  const x = (i: number) => (labels.length < 2 ? (left + right) / 2 : left + (i * (right - left)) / (labels.length - 1))
  const y = (v: number) => top + ((hi - v) / (hi - lo)) * (bottom - top)
  const tens: number[] = []
  for (let ten = Math.ceil(lo / 10) * 10; ten <= hi; ten += 10) tens.push(ten)
  const sides = [p.one, p.two]
    .map((side) => {
      const points: Array<[number, number, number]> = []
      side.values.forEach((v, i) => {
        if (v !== null) points.push([x(i), y(v), v])
      })
      return { side, points }
    })
    .filter((it) => it.points.length > 0)
  // The names at the ends keep clear of each other.
  const ends = sides.map((it) => it.points[it.points.length - 1]![1])
  if (ends.length === 2 && Math.abs(ends[0]! - ends[1]!) < 16) {
    const middle = (ends[0]! + ends[1]!) / 2
    const d = ends[0]! >= ends[1]! ? 8 : -8
    ends[0] = middle + d
    ends[1] = middle - d
  }
  const px = (dp: number) => dp * DP + 'px'
  return (
    <div className={css.chart} data-wide style={{ height: px(height) }}>
      <svg className={css.lines} width={WIDTH * DP} height={height * DP} viewBox={`0 0 ${WIDTH} ${height}`}>
        {tens.map((ten) => (
          <line key={ten} x1={30} x2={right + 32} y1={y(ten)} y2={y(ten)} stroke="#ffffff" strokeOpacity={0.09} strokeWidth={1} />
        ))}
        {sides.map(({ side, points }) => (
          <g key={side.name}>
            <polyline points={points.map(([a, b]) => a + ',' + b).join(' ')} fill="none" stroke={side.color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
            {points.map(([a, b], i) => (
              <g key={i}>
                <circle cx={a} cy={b} r={5.5} fill="#12123a" />
                <circle cx={a} cy={b} r={3.5} fill={side.color} />
              </g>
            ))}
          </g>
        ))}
      </svg>
      {tens.map((ten) => (
        <span key={ten} className={css.ten} style={{ top: px(y(ten) - 7) }}>{ten}</span>
      ))}
      {sides.map(({ side, points }, i) => {
        const last = points[points.length - 1]!
        return (
          <span key={side.name} className={css.end} style={{ left: px(last[0] + 11), top: px(ends[i]! - 8) }}>
            <span className={css.endValue}>{oneDecimal(last[2])}</span>
            <span className={css.endName}>{side.name}</span>
          </span>
        )
      })}
      {labels.map((l, i) => (
        <span key={i} className={css.label} style={{ left: px(Math.max(x(i) - 40, 0)) }}>{l}</span>
      ))}
    </div>
  )
}

/** The line at the bottom of a match panel that always stays: how fresh it is and whose work it shows. */
export function PanelFoot(p: { text: string }): JSX.Element {
  return <div className={css.foot}>{p.text}</div>
}

/** What stands between the two sides in the header of a match panel: what it is, the score and how far it is. */
export function VersusMiddle(p: { above: ReactNode; score: string; big: boolean; below: string[] }): JSX.Element {
  return (
    <div className={css.middle}>
      {p.above}
      <div className={css.score + (p.big ? ' ' + css.big : '')}>{p.score}</div>
      {p.below.map((line, i) => (
        <div key={i} className={i === 0 ? css.stage : css.under}>{line}</div>
      ))}
    </div>
  )
}
