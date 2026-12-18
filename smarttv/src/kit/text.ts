/**
 * Compose's `fontSize = 13.sp` for a text whose size is set in code: `style={{ ...fontSize(13) }}`.
 *
 * Always use this, never `fontSize:` in a style object (`npm run lint` refuses one). A text's font file
 * depends on its size: every letter is as wide as Android draws it at that size ("Text: the width of a line"
 * in PORTING.md), and the CSS build gives every rule with a `font-size` the font of that size
 * (scripts/postcss-weight.mjs). A size set here gets the same three parts of the font's name. Write the sp
 * number itself, not a sum, where you can: `npm run gen` finds `fontSize(13)` in the code and makes the
 * files for that size. A size worked out at run time (an avatar's letter) has no file of its own and keeps
 * the widths a browser gives it.
 *
 * And the box of a text (`useTextBox`, at the end): Compose makes it a whole number of pixels wide, a browser
 * does not.
 */
import { useLayoutEffect, useRef, type CSSProperties, type DependencyList, type RefObject } from 'react'
import { DP } from './stage'

/** The family a size or weight writes; the same as GRID_FAMILY in scripts/postcss-weight.mjs (a test checks it). */
export const GRID_FAMILY = "var(--f) var(--w) var(--z), Symbols var(--z), var(--f) var(--w), Symbols, 'Helvetica Neue', Arial, sans-serif"

/** A text size in sp (the same number as dp), as a style. */
export function fontSize(sp: number): CSSProperties {
  return fontSizePx(Math.round(sp * DP * 1000) / 1000)
}

/** A text size in stage pixels, for a size measured in pixels (subtitles, scaled to the video). */
export function fontSizePx(px: number): CSSProperties {
  const style: Record<string, string> = { fontSize: px + 'px' } // lint-compat: allow the one place that sets a text size in code
  if (__TEXT_GRID__) {
    style['--z'] = Number.isInteger(px) ? 'Z' + px : 'Zx'
    style.fontFamily = GRID_FAMILY
  }
  return style as CSSProperties
}

/** The fonts the CSS declares (`@font-face`), by family name. Empty where the browser cannot list them. */
function declaredFonts(): FontFace[] {
  const set = typeof document !== 'undefined' ? document.fonts : undefined
  const out: FontFace[] = []
  if (set && typeof set.forEach === 'function') set.forEach((face) => { out.push(face) })
  return out
}

const familyName = (face: FontFace): string => face.family.replace(/^["']|["']$/g, '')

/**
 * Loads the text fonts before they are needed, so no text is drawn late or jumps when it arrives (TEXT_GRID:
 * a file per weight and size, about a hundred). A browser loads a font only when a text first uses it, and
 * draws that text invisible until it is there: on a screen opened for the first time that is a flash, and
 * Chromium 53 (2018 TVs) has no `font-display` to change it. So: the families in [first] (those of the type
 * scale, which the first screen uses) are loaded before the first screen is drawn, waiting at most [waitMs];
 * every other font follows right after, a few at a time, so the remote stays quick meanwhile.
 */
export async function loadTextFonts(first: readonly string[], waitMs = 3000): Promise<void> {
  const all = declaredFonts()
  if (all.length === 0) return
  const wanted = new Set(first)
  const now = all.filter((f) => wanted.has(familyName(f)))
  const later = all.filter((f) => !wanted.has(familyName(f)))
  const load = (faces: FontFace[]): Promise<unknown> => Promise.all(faces.map((f) => f.load().catch(() => null)))
  await Promise.race([load(now), new Promise((done) => setTimeout(done, waitMs))])
  const next = (): void => {
    const batch = later.splice(0, 4)
    if (batch.length) void load(batch).then(() => { setTimeout(next, 0) })
  }
  setTimeout(next, 0)
}

// ---- the box of a text ---------------------------------------------------------------------------------

/** Boxes worked out so far, by font and text: a label that is on screen forty times ("LIVE") is measured once. */
const boxes = new Map<string, number>()

let faces: Record<string, FontFace> | null = null

/** The fonts the CSS declares, by family name. */
function declared(): Record<string, FontFace> {
  if (faces !== null) return faces
  const all: Record<string, FontFace> = {}
  let any = false
  for (const f of declaredFonts()) { all[familyName(f)] = f; any = true }
  // Kept only once the CSS is in: before that the list is empty.
  if (any) faces = all
  return all
}

/** Whether [text] has a letter that a font with this `unicode-range` is for. A range in a form not known here counts. */
function covers(range: string, text: string): boolean {
  const spans: Array<[number, number]> = []
  for (const part of range.split(',')) {
    const m = /^U\+([0-9A-F?]+)(?:-([0-9A-F]+))?$/i.exec(part.trim())
    if (!m) return true
    spans.push([parseInt(m[1].replace(/\?/g, '0'), 16), m[2] ? parseInt(m[2], 16) : parseInt(m[1].replace(/\?/g, 'F'), 16)])
  }
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    for (const span of spans) if (c >= span[0] && c <= span[1]) return true
  }
  return false
}

/**
 * The fonts [text] is drawn in, of this `font-family` list, that are not loaded yet: the first one in the list
 * that has every letter, and before it those that are only for a few letters this text has (the ★). A name
 * the CSS declares no font for is skipped, as a browser skips it.
 */
function waitingFor(family: string, text: string): FontFace[] {
  const all = declared()
  const out: FontFace[] = []
  for (const part of family.split(',')) {
    const face = all[part.trim().replace(/^["']|["']$/g, '')]
    if (!face) continue
    const whole = /^U\+0+-10FFFF$/i.test(face.unicodeRange.replace(/\s/g, ''))
    if (!whole && !covers(face.unicodeRange, text)) continue
    if (face.status !== 'loaded' && face.status !== 'error') out.push(face)
    if (whole) break
  }
  return out
}

const pxOf = (v: string): number => parseFloat(v) || 0

/** Gives [el] the width Compose would give its text (see [useTextBox]). [again]: its fonts were waited for already. */
function fit(el: HTMLElement, again: boolean): void {
  // Without this the width read below would be the one set here last time.
  el.style.width = ''
  const text = el.textContent ?? ''
  if (text === '') return
  const cs = getComputedStyle(el)
  if (!again) {
    const wait = waitingFor(cs.fontFamily, text)
    if (wait.length > 0) {
      // Its letters are not in yet, so the width it has now is that of another font. Measured when they are:
      // that is also when the browser first draws the text.
      void Promise.all(wait.map((f) => f.load().catch(() => null))).then(() => { if (document.contains(el)) fit(el, true) })
      return
    }
  }
  // global.css makes every box count its padding and border in its width.
  const edges = cs.boxSizing === 'border-box' ? pxOf(cs.paddingLeft) + pxOf(cs.paddingRight) + pxOf(cs.borderLeftWidth) + pxOf(cs.borderRightWidth) : 0
  const key = cs.fontFamily + '|' + cs.fontSize + '|' + cs.letterSpacing + '|' + text
  let box = boxes.get(key)
  if (box === undefined) {
    // The width as laid out, in stage pixels: unlike getBoundingClientRect it does not grow with the stage's
    // scale or with a button that is enlarged while the remote is on it.
    const width = parseFloat(cs.width)
    // Not laid out (a hidden page, a test without a browser), or not a box of its own (an inline element).
    if (!(width > 0)) return
    // Cut short by its row: then its box is what the row gives it, in Compose as well.
    if (el.scrollWidth - el.clientWidth > 1) return
    // The 0.005: a width that is a whole number must not be rounded up for a rounding error behind the comma.
    box = Math.ceil(width - edges - 0.005) + (parseFloat(cs.letterSpacing) ? 1 : 0)
    // A TV app stays open for weeks, and every film has facts of its own: start again rather than grow for ever.
    if (boxes.size >= 2000) boxes.clear()
    boxes.set(key, box)
  }
  el.style.width = box + edges + 'px'
}

/**
 * Compose's box for a text that is as wide as its words: **the next whole pixel**, and one pixel more when
 * the text has letter spacing ("Text: the width of a line" in PORTING.md). A browser keeps the fraction, so
 * texts that stand side by side (the tabs of the top bar, the parts of a facts line) and everything that is
 * as wide as its label (a button, the LIVE badge) came out up to a pixel narrower each, and a row of them
 * drifted to the left.
 *
 *     const box = useTextBox<HTMLSpanElement>([p.text])
 *     <span ref={box} className="text-labelLarge">{p.text}</span>
 *
 * Give [deps] everything that changes the text or its font (the text, a `selected` that makes it bold). The
 * element must hold only the text and be a box of its own: a flex item, a block or an inline-block (padding
 * and a border on it are kept). Not for a text that fills its parent or wraps: those are as wide as their
 * room on Android too. The shared buttons, tabs, facts line and badges use it already; a screen needs it only
 * for a row of texts of its own.
 */
export function useTextBox<T extends HTMLElement = HTMLSpanElement>(deps: DependencyList): RefObject<T> {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    if (__TEXT_GRID__ && ref.current) fit(ref.current, false)
    // The caller says what the text and its font depend on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return ref
}
