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
 */
import type { CSSProperties } from 'react'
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
