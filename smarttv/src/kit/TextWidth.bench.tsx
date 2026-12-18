/**
 * #bench/textwidth?login=no : the width of text, for the browser test of the text-size fonts (TEXT_GRID, see
 * "Text: the width of a line" in PORTING.md and scripts/postcss-weight.mjs).
 *
 * When the fonts are in, the bench writes to `window.__probe`: per case the font family the browser settled on
 * (size and weight set by different rules, inherited, `inherit`, Roboto, a size set in code), and per measured
 * text the box Android makes from the text's width (the next whole pixel, one more with letter spacing), next to
 * the width measured on the Android TV emulator.
 */
import { useEffect } from 'react'
import type { Benches } from '../workbench'
import { fontSize } from './text'
import css from './TextWidth.module.css'

/** Texts and their box width on Android (uiautomator, BoschTV 2.32.3 on the reference emulator). */
const MEASURED: Array<[string, string, number]> = [
  ['rowTitle', 'Recently added movies', 341],
  ['rowTitle', 'Popular right now', 258],
  ['rowTitle', 'More like this', 196],
  ['text-bodyMedium', 'With Halina Reijn, Thom Hoffman', 388],
  ['text-labelSmall', 'MOVIE', 83],
  ['text-labelSmall', 'COMBINATIONS', 198],
  ['text-titleSmall', 'Newest', 97],
  ['text-titleSmall', 'All years', 111],
  ['text-headlineLarge', 'All genres', 269],
]

const familyOf = (el: Element): string => getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, '').trim()

function measure(): { families: Record<string, string>; widths: Array<[string, number, number]> } {
  const families: Record<string, string> = {}
  const cases = document.querySelectorAll('[data-case]')
  for (let i = 0; i < cases.length; i++) families[cases[i].getAttribute('data-case') as string] = familyOf(cases[i])
  const widths: Array<[string, number, number]> = []
  const texts = document.querySelectorAll('[data-android]')
  for (let i = 0; i < texts.length; i++) {
    const el = texts[i] as HTMLElement
    const range = document.createRange()
    range.selectNodeContents(el)
    const spaced = getComputedStyle(el).letterSpacing !== 'normal' && parseFloat(getComputedStyle(el).letterSpacing) !== 0
    widths.push([el.textContent ?? '', Math.ceil(range.getBoundingClientRect().width - 1e-6) + (spaced ? 1 : 0), Number(el.getAttribute('data-android'))])
  }
  return { families, widths }
}

function Report(): null {
  useEffect(() => {
    const w = window as unknown as { __probe?: unknown; __probeDone?: boolean }
    const write = (): void => {
      w.__probe = measure()
      w.__probeDone = true
    }
    const fonts = document.fonts
    const timer = setTimeout(write, 4000)
    if (fonts && fonts.ready) fonts.ready.then(() => setTimeout(() => { clearTimeout(timer); write() }, 500))
    return () => clearTimeout(timer)
  }, [])
  return null
}

export const benches: Benches = {
  textwidth: () => (
    <div style={{ position: 'absolute', left: 96, top: 60, right: 0, bottom: 0, background: '#101014' }}>
      <div className={css.weight}><span className={css.size} data-case="weight-parent size-own">Aa</span></div>
      <div className={css.size}><span className={css.weight} data-case="size-parent weight-own">Aa</span></div>
      <div><span className={css.size + ' ' + css.weight} data-case="two-classes">Aa</span></div>
      <div className={css.weight}><div className={css.size}><span data-case="both-inherited">Aa</span></div></div>
      <div className={css.both}><span className={css.inheritWeight + ' ' + css.weight} data-case="inherit-after-weight">Aa</span></div>
      <div className={css.both}><span className={css.inheritSize + ' ' + css.size} data-case="inherit-after-size">Aa</span></div>
      <div className={css.roboto}><span data-case="roboto">Aa</span><span className={css.weight} data-case="weight-in-roboto">Aa</span></div>
      <div className={css.weight}><span style={fontSize(15)} data-case="size-in-code">Aa</span></div>
      <div className="text-labelSmall"><b data-case="bold-in-style">Aa</b></div>
      <div style={{ marginTop: 24 }}>
        {MEASURED.map(([style, text, width]) => (
          <div key={text} className={css.row}><span className={css[style] ?? style} data-android={width}>{text}</span></div>
        ))}
      </div>
      <Report />
    </div>
  ),
}
