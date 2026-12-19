/**
 * Every text reads in the direction of its first letter, as a Compose Text does (TextDirection.ContentOrLtr,
 * its default in an app laid out left to right): a Persian, Arabic or Hebrew title reads from the right, and
 * when it does not fit on its line it is cut at its end, on the left, with the … there.
 *
 * `unicode-bidi: plaintext` in global.css gives a text the right direction for its letters and its
 * alignment. A browser from before 2019 (Chromium 53 to 76: the TVs of 2018 to 2020) still cuts a line that
 * does not fit by the direction of its element, which stays left to right: it showed the end of a Persian
 * title instead of its beginning. So an element that holds such letters also gets `dir="auto"`: the browser
 * then gives it the direction of its first letter, and keeps doing so when its text changes.
 *
 * Left alone:
 * - an element with a `dir` of its own, and the elements right inside it. Lines puts `dir="auto"` on its
 *   text, and the cut last line in it follows the whole text, as in Compose.
 * - a row or grid (`display: flex` or `grid`): `dir` would turn its items around, and Compose keeps a Row
 *   as it is. Its text still reads from the right by `plaintext`.
 * A text in Latin letters, digits only, or no text at all changes nothing.
 */

import { sortedBy } from './collections'

/** Letters written from right to left: Hebrew, Arabic, Syriac, Thaana, N'Ko, Samaritan, Mandaic and their presentation forms. */
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/

/** Whether [text] holds a letter written from right to left. */
export function hasRightToLeft(text: string | null): boolean {
  return text !== null && RIGHT_TO_LEFT.test(text)
}

/** The element [text] is in, when it should get `dir="auto"`; else null. */
function target(text: Node): HTMLElement | null {
  const el = text.parentElement
  if (el === null || el.hasAttribute('dir')) return null
  const up = el.parentElement
  if (up !== null && up.hasAttribute('dir')) return null
  return el
}

/** The texts in [node] (itself when it is one) that hold right-to-left letters, added to [into]. */
function collect(node: Node, into: Node[]): void {
  if (node.nodeType === 3) {
    if (hasRightToLeft(node.nodeValue)) into.push(node)
    return
  }
  if (node.nodeType !== 1 || !hasRightToLeft(node.textContent)) return
  const walker = document.createTreeWalker(node, 4 /* NodeFilter.SHOW_TEXT */)
  for (let t = walker.nextNode(); t !== null; t = walker.nextNode()) if (hasRightToLeft(t.nodeValue)) into.push(t)
}

function depth(el: Element): number {
  let n = 0
  for (let p = el.parentElement; p !== null; p = p.parentElement) n++
  return n
}

/** Gives the elements of [texts] that need it `dir="auto"`: the outer ones first, rows and grids left out. */
function mark(texts: Node[]): void {
  const found: HTMLElement[] = []
  for (const t of texts) {
    const el = target(t)
    if (el !== null && found.indexOf(el) < 0) found.push(el)
  }
  if (found.length === 0) return
  // Read every style before the first `dir` is written, so the page is styled once and not once per text.
  const rows = found.map((el) => /flex|grid/.test(getComputedStyle(el).display))
  const order = sortedBy(found.map((el, i) => ({ el, i, depth: depth(el) })), (o) => o.depth)
  for (const { el, i } of order) {
    if (rows[i]) continue
    // An outer element of this same round may have got its `dir` just now.
    const up = el.parentElement
    if (up !== null && up.hasAttribute('dir')) continue
    el.setAttribute('dir', 'auto')
  }
}

/**
 * Keeps every text under [root] reading in the direction of its first letter, now and as texts come and
 * change. Call once, before anything is drawn. Gives back a function that stops it.
 */
export function followTextDirection(root: Node): () => void {
  if (typeof MutationObserver !== 'function') return () => {}
  const found: Node[] = []
  collect(root, found)
  mark(found)
  const observer = new MutationObserver((records) => {
    const texts: Node[] = []
    for (const r of records) {
      if (r.type === 'characterData') collect(r.target, texts)
      else for (let i = 0; i < r.addedNodes.length; i++) collect(r.addedNodes[i], texts)
    }
    mark(texts)
  })
  observer.observe(root, { childList: true, characterData: true, subtree: true })
  return () => observer.disconnect()
}
