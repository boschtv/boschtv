/**
 * Compose's `Text(maxLines = n, overflow = TextOverflow.Ellipsis)`.
 *
 * Android cuts such a text in its own way: the lines before the last one wrap between words as always, and
 * the LAST line takes all that is left and is cut where the room ends, inside a word if it must, with "…".
 * A browser's own way (`-webkit-line-clamp`) ends the last line after a whole word, and the browsers of
 * older TVs give such a box another height. So this finds where the last line starts and draws that line as
 * a line of its own that may not wrap. Do not use `-webkit-line-clamp` in a screen's CSS: use this.
 *
 * Give the text style in `className` ("text-bodyLarge"). With more than one line the element also gets the
 * theme's `lines` class (Android's distance between lines, see "Text: the height of a line" in PORTING.md),
 * so it must stay a plain block: lay it out through a parent, not with `display` of its own.
 *
 * The text is measured when it is first drawn, and again when the text, the style, the width found at a
 * later render, or the fonts that have arrived change. An element with no width (not laid out) is not
 * measured and shows its whole text until it is drawn again.
 *
 * In a box that takes its width from its text (an inline-block, a flex item that does not stretch) the cut
 * text can be another width than the whole one. That is no reason to measure again, so the width is
 * compared with the one the cut text was first seen in. Such a box is as wide as the room allows once its
 * last line is cut (Compose makes it as wide as its widest line): give the text a width of its own where
 * that shows.
 */
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type HTMLAttributes } from 'react'
import { sortedBy } from './collections'
import css from './Lines.module.css'

export interface LinesProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Compose's maxLines. */
  max: number
  children: string
}

/**
 * Where line [line] (0 for the first) starts in a text of [length] characters, when [lineOf] tells the line
 * of each character and never goes down along the text. null: the text has no such line.
 */
export function lineStart(length: number, lineOf: (index: number) => number, line: number): number | null {
  if (length === 0 || lineOf(length - 1) < line) return null
  let lo = 0
  let hi = length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (lineOf(mid) >= line) hi = mid
    else lo = mid + 1
  }
  return lo
}

/** The tops of the lines these pieces of text lie on, from the first line down. Lines are many pixels apart. */
export function lineTops(rects: ArrayLike<{ top: number; width: number }>): number[] {
  const tops: number[] = []
  for (let i = 0; i < rects.length; i++) {
    const top = rects[i].top
    let known = false
    for (let j = 0; j < tops.length; j++) if (Math.abs(tops[j] - top) < 2) known = true
    if (!known) tops.push(top)
  }
  return sortedBy(tops, (top) => top)
}

/** Where the last line that may show starts, or null when the whole text fits in [max] lines. */
function lastLineStart(el: HTMLElement, max: number): number | null {
  const node = el.firstChild
  if (node === null || node.nodeType !== 3 || typeof document.createRange !== 'function') return null
  const length = (node as Text).length
  const range = document.createRange()
  range.selectNodeContents(node)
  if (typeof range.getClientRects !== 'function') return null
  const tops = lineTops(range.getClientRects())
  if (tops.length <= max) return null
  const lastTop = tops[max - 1]
  // The line of a character: that of the first piece of text from it on (a space a line ends with has no place of its own).
  const lineOf = (index: number): number => {
    range.setStart(node, index)
    range.setEnd(node, length)
    const rects = range.getClientRects()
    for (let i = 0; i < rects.length; i++) if (rects[i].width > 0) return rects[i].top >= lastTop - 2 ? 1 : 0
    return 1
  }
  return lineStart(length, lineOf, 1)
}

// Fonts that arrive change where lines break: every Lines measures again then.
let fontsArrived = 0
const waiting = new Set<() => void>()
if (typeof document !== 'undefined' && document.fonts && typeof document.fonts.addEventListener === 'function') {
  document.fonts.addEventListener('loadingdone', () => {
    fontsArrived++
    waiting.forEach((tell) => tell())
  })
}
const onFonts = (tell: () => void): (() => void) => {
  waiting.add(tell)
  return () => { waiting.delete(tell) }
}
const fonts = (): number => fontsArrived

// What was found before, for a text that comes back (a row that is built again, the hero of a tile visited twice).
const REMEMBERED = 300
const remembered = new Map<string, number | null>()

interface Found { key: string; width: number; at: number | null }
const NOTHING: Found = { key: '', width: -1, at: null }

export function Lines(props: LinesProps): JSX.Element {
  const { max, children: text, className, ...rest } = props
  const ref = useRef<HTMLDivElement>(null)
  const epoch = useSyncExternalStore(onFonts, fonts)
  const key = max + '\n' + (className ?? '') + '\n' + epoch + '\n' + text
  const [found, setFound] = useState<Found>(NOTHING)
  const fresh = found.key === key
  // The width the element has with what was found drawn in it: -1 until that has been laid out once.
  const shown = useRef({ of: NOTHING, width: -1 })

  useLayoutEffect(() => {
    const el = ref.current
    if (el === null || max <= 1) return
    const width = el.clientWidth
    if (fresh) {
      if (shown.current.of !== found) {
        // The first layout with this result drawn. A box that takes its width from its text is another
        // width now than when the whole text was measured: that is this result's own width, not a change.
        shown.current = { of: found, width }
        return
      }
      // The same text in another width: draw it whole once more and measure again.
      if (shown.current.width !== width) setFound(NOTHING)
      return
    }
    if (width === 0) return
    const id = key + '\n' + width
    let at = remembered.get(id)
    if (at === undefined) {
      at = lastLineStart(el, max)
      if (remembered.size >= REMEMBERED) remembered.delete(remembered.keys().next().value as string)
      remembered.set(id, at)
    }
    setFound({ key, width, at })
  })

  if (max <= 1) {
    return <div dir="auto" {...rest} ref={ref} className={join(className, css.only)}>{text}</div>
  }
  const at = fresh ? found.at : null
  return (
    // dir="auto": the direction of the whole text's first letter, which the cut last line follows (Compose
    // decides it for the whole text too). See kit/textDirection.
    <div dir="auto" {...rest} ref={ref} className={join(className, 'lines')}>
      {at === null ? text : <>{text.slice(0, at)}<span className={css.last}>{text.slice(at).replace(/^\s+/, '')}</span></>}
    </div>
  )
}

function join(a: string | undefined, b: string): string {
  return a ? a + ' ' + b : b
}
