/**
 * `LazyVerticalGrid(columns = GridCells.Adaptive(minSize))` as Browse and Search use it: as many columns
 * as fit, every cell stretched to share the width (as Compose does: a 118 dp poster gets the cell's width),
 * built a line at a time near the screen, scrolled by the BringIntoViewSpec in force (Compose's own TV
 * default when no `WithPivot` is around it: the focused line goes to 30 % of the grid's height).
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { FocusNode, FocusProps } from '../focus/engine'
import { DP } from '../stage'
import { LazyList, type LazyItems, type PaddingValues } from './LazyList'
import type { LazyListState } from './LazyListState'

/**
 * GridCells.Adaptive: how many columns of at least [minSize] fit in [available] (pixels) and how wide each
 * is. The pixels left over go one each to the first columns, as Compose hands them out.
 */
export function adaptiveCells(available: number, minSize: number, spacing: number): number[] {
  const count = Math.max(Math.floor((available + spacing) / (minSize + spacing)), 1)
  const without = available - spacing * (count - 1)
  const size = Math.floor(without / count)
  const rest = without - size * count
  const out: number[] = []
  for (let i = 0; i < count; i++) out.push(size + (i < rest ? 1 : 0))
  return out
}

export interface LazyVerticalGridProps {
  count: number
  itemKey: (index: number) => string | number
  /** GridCells.Adaptive(minSize), dp. */
  minSize: number
  /** Height of a cell, dp (the tiles of a grid are all the same height). */
  cellHeight: number
  horizontalSpacing?: number
  verticalSpacing?: number
  contentPadding?: PaddingValues
  state?: LazyListState
  focus?: FocusProps
  gate?: boolean
  className?: string
  style?: CSSProperties
  children: (index: number) => ReactNode
  onFocusItem?: (index: number, node: FocusNode) => void
  onFocusLeft?: () => void
  /** Drawn inside the moving content (a RingHost's ring). */
  overlay?: ReactNode
  'data-testid'?: string
}

export function LazyVerticalGrid(p: LazyVerticalGridProps): JSX.Element {
  const root = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const w = root.current?.clientWidth ?? 0
    if (w !== width) setWidth(w)
  })
  const pad = p.contentPadding ?? {}
  const hs = (p.horizontalSpacing ?? 0) * DP
  const available = Math.max(0, width - ((pad.start ?? 0) + (pad.end ?? 0)) * DP)
  const cells = useMemo(() => (width > 0 ? adaptiveCells(available, p.minSize * DP, hs) : []), [available, p.minSize, hs, width])
  const columns = Math.max(1, cells.length)
  const lines = width > 0 ? Math.ceil(p.count / columns) : 0
  const latest = useRef(p)
  latest.current = p

  const renderLine = useCallback(
    (line: number) => {
      const q = latest.current
      const out: ReactNode[] = []
      for (let c = 0; c < columns; c++) {
        const i = line * columns + c
        if (i >= q.count) break
        out.push(
          <div key={q.itemKey(i)} data-cell={i} style={{ position: 'relative', flexShrink: 0, width: cells[c] + 'px', marginRight: c < columns - 1 ? hs + 'px' : 0 }}>
            {q.children(i)}
          </div>,
        )
      }
      return <div style={{ display: 'flex', flexDirection: 'row', height: q.cellHeight * DP + 'px' }}>{out}</div>
    },
    // A new list of items (paging) draws its lines again; a step of the remote does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [columns, cells, hs, p.children, p.count],
  )
  // Compose follows the first item in sight by its key, and the line that item is in then comes first.
  const items: LazyItems = { count: p.count, key: p.itemKey, first: (line) => line * columns, line: (item) => Math.floor(item / columns) }
  const onFocusItem = useCallback(
    (line: number, node: FocusNode) => {
      let el: HTMLElement | null = node.element
      while (el && !el.hasAttribute('data-cell')) el = el.parentElement
      const i = el ? Number(el.getAttribute('data-cell')) : line * columns
      latest.current.onFocusItem?.(i, node)
    },
    [columns],
  )
  return (
    <div ref={root} className={p.className} style={{ position: 'relative', ...p.style }} data-testid={p['data-testid']}>
      {width > 0 ? (
        <LazyList
          orientation="vertical"
          state={p.state}
          count={lines}
          itemKey={(line) => 'line' + line + '/' + columns}
          items={items}
          itemSize={p.cellHeight}
          spacing={p.verticalSpacing}
          contentPadding={pad}
          focus={p.focus}
          gate={p.gate}
          style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}
          onFocusItem={onFocusItem}
          onFocusLeft={p.onFocusLeft}
          overlay={p.overlay}
        >
          {renderLine}
        </LazyList>
      ) : null}
    </div>
  )
}
