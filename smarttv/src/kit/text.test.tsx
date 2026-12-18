// @vitest-environment jsdom
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// jsdom lays nothing out and knows no fonts. Here an element is as wide as its `data-w` says while it has no
// width of its own, and its style is what `data-*` says: `data-ls` letter spacing, `data-pad` padding on each
// side, `data-font` the font family, `data-cut` how much of its text does not fit.
interface Fake { family: string; unicodeRange: string; status: string; load: () => Promise<unknown> }
let fonts: Fake[] = []
let reads = 0
let root: Root
let host: HTMLElement
let useTextBox: typeof import('./text').useTextBox

beforeEach(async () => {
  fonts = []
  reads = 0
  vi.resetModules()
  ;(document as unknown as { fonts: unknown }).fonts = { forEach: (cb: (f: Fake) => void) => fonts.forEach(cb) }
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
    const e = el as HTMLElement
    const pad = e.getAttribute('data-pad') ?? '0'
    return {
      fontFamily: e.getAttribute('data-font') ?? 'Geist W600 Z28, Geist W600, sans-serif',
      fontSize: '28px',
      letterSpacing: e.getAttribute('data-ls') ?? 'normal',
      boxSizing: 'border-box',
      paddingLeft: pad + 'px',
      paddingRight: pad + 'px',
      borderLeftWidth: '0px',
      borderRightWidth: '0px',
      get width() {
        reads++
        return e.style.width !== '' ? e.style.width : (e.getAttribute('data-w') ?? 'auto')
      },
    } as unknown as CSSStyleDeclaration
  })
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get(this: HTMLElement) { return 100 + Number(this.getAttribute('data-cut') ?? 0) } })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 100 } })
  useTextBox = (await import('./text')).useTextBox
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollWidth
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth
  delete (document as unknown as { fonts?: unknown }).fonts
})

function Label(p: { text: string; attrs?: Record<string, string>; bold?: boolean }): JSX.Element {
  const box = useTextBox<HTMLSpanElement>([p.text, p.bold])
  return h('span', { ref: box, 'data-testid': p.text, ...p.attrs }, p.text)
}

const show = (...labels: Array<{ text: string; attrs?: Record<string, string>; bold?: boolean }>) =>
  act(() => root.render(h('div', null, labels.map((l) => h(Label, { key: l.text + JSON.stringify(l.attrs ?? {}), ...l })))))
const widthOf = (text: string) => (host.querySelector(`[data-testid="${text}"]`) as HTMLElement).style.width

describe('the box of a text is a whole number of pixels wide, as Compose makes it', () => {
  it('a width with a fraction goes up to the next pixel', () => {
    show({ text: 'Movies', attrs: { 'data-w': '103.969px' } }, { text: 'Series', attrs: { 'data-w': '91.5938px' } })
    expect(widthOf('Movies')).toBe('104px')
    expect(widthOf('Series')).toBe('92px')
  })

  it('a width that is whole already stays, also with a rounding error behind the comma', () => {
    show({ text: 'A', attrs: { 'data-w': '86px' } }, { text: 'B', attrs: { 'data-w': '86.0000001px' } })
    expect(widthOf('A')).toBe('86px')
    expect(widthOf('B')).toBe('86px')
  })

  it('the smallest step a browser lays out with (1/64 px) above a whole number counts', () => {
    show({ text: 'Home', attrs: { 'data-w': '85.0156px' } })
    expect(widthOf('Home')).toBe('86px')
  })

  it('letter spacing of either sign gives one pixel more', () => {
    show(
      { text: 'LIVE', attrs: { 'data-w': '57.3125px', 'data-ls': '1.6px' } },
      { text: 'Darts Night', attrs: { 'data-w': '369.641px', 'data-ls': '-1.6px' } },
      { text: 'YEAR', attrs: { 'data-w': '66px', 'data-ls': '2px' } },
      { text: 'Play', attrs: { 'data-w': '59.2px', 'data-ls': '0px' } },
    )
    expect(widthOf('LIVE')).toBe('59px')
    expect(widthOf('Darts Night')).toBe('371px')
    expect(widthOf('YEAR')).toBe('67px')
    expect(widthOf('Play')).toBe('60px')
  })

  it('padding on the element is kept around the text', () => {
    // The LIVE badge: 7 dp on each side of a text of 57.31 px: 14 + 59 + 14.
    show({ text: 'LIVE', attrs: { 'data-w': '85.3125px', 'data-ls': '1.6px', 'data-pad': '14' } })
    expect(widthOf('LIVE')).toBe('87px')
  })

  it('a text its row cuts short keeps the width the row gives it', () => {
    show({ text: 'A very long name', attrs: { 'data-w': '100px', 'data-cut': '40' } })
    expect(widthOf('A very long name')).toBe('')
  })

  it('an element that is not laid out, or is no box of its own, is left alone', () => {
    show({ text: 'hidden', attrs: { 'data-w': '0px' } }, { text: 'inline' })
    expect(widthOf('hidden')).toBe('')
    expect(widthOf('inline')).toBe('')
  })

  it('the same text in the same font is measured once', () => {
    show({ text: 'LIVE', attrs: { 'data-w': '57.3125px', 'data-ls': '1.6px', 'data-n': '1' } })
    const first = reads
    expect(first).toBeGreaterThan(0)
    show(
      { text: 'LIVE', attrs: { 'data-w': '57.3125px', 'data-ls': '1.6px', 'data-n': '1' } },
      { text: 'LIVE', attrs: { 'data-w': '57.3125px', 'data-ls': '1.6px', 'data-n': '2' } },
      // The same word in another font is another width.
      { text: 'LIVE', attrs: { 'data-w': '61.2px', 'data-ls': '1.6px', 'data-font': 'Geist W700 Z24', 'data-n': '3' } },
    )
    const all = Array.from(host.querySelectorAll('span')).map((e) => e.style.width)
    expect(all).toEqual(['59px', '59px', '63px'])
    expect(reads).toBe(first + 1)
  })

  it('a changed text, or a font that changed with a dependency, is measured again', () => {
    show({ text: 'Home', attrs: { 'data-w': '85.0156px' } })
    expect(widthOf('Home')).toBe('86px')
    // Selected: the same word in bold is wider.
    act(() => root.render(h('div', null, h(Label, { key: 'Home{"data-w":"85.0156px"}', text: 'Home', bold: true, attrs: { 'data-w': '88.4px', 'data-font': 'Geist W700 Z30' } }))))
    expect(widthOf('Home')).toBe('89px')
  })
})

describe('a text whose font is still on its way is measured when the font is in', () => {
  const face = (family: string, status: string, unicodeRange = 'U+0-10FFFF'): Fake & { done: () => void } => {
    let done = () => {}
    const f = { family, unicodeRange, status, load: () => new Promise<unknown>((ok) => { done = () => { f.status = 'loaded'; ok(f) } }), done: () => done() }
    return f
  }

  it('waits for the first font in the list that has every letter', async () => {
    const own = face('Geist W600 Z28', 'unloaded')
    fonts = [own, face('Geist W600', 'unloaded')]
    show({ text: 'Movies', attrs: { 'data-w': '110.5px' } })
    // Measured now it would be the width of the TV's own font.
    expect(widthOf('Movies')).toBe('')
    const el = host.querySelector('[data-testid="Movies"]') as HTMLElement
    el.setAttribute('data-w', '103.969px')
    await act(async () => { own.done(); await new Promise((r) => setTimeout(r, 0)) })
    expect(widthOf('Movies')).toBe('104px')
  })

  it('a font for a few letters counts only when the text has one of them', async () => {
    const star = face('Symbols Z28', 'unloaded', 'U+2605, U+23ED-23EE')
    fonts = [face('Geist W600 Z28', 'loaded'), star]
    show(
      { text: '2010', attrs: { 'data-w': '71.3px', 'data-font': 'Geist W600 Z28, Symbols Z28, Geist W600' } },
      { text: '\u2605 7.3', attrs: { 'data-w': '80px', 'data-font': 'Symbols Z28, Geist W600 Z28, Geist W600' } },
    )
    expect(widthOf('2010')).toBe('72px')
    expect(widthOf('\u2605 7.3')).toBe('')
    ;(host.querySelector('[data-testid="\u2605 7.3"]') as HTMLElement).setAttribute('data-w', '73.25px')
    await act(async () => { star.done(); await new Promise((r) => setTimeout(r, 0)) })
    expect(widthOf('\u2605 7.3')).toBe('74px')
  })

  it('a name the CSS has no font for is skipped: the next one in the list is the one that counts', () => {
    fonts = [face('Geist W600', 'loaded')]
    show({ text: 'Odd size', attrs: { 'data-w': '120.2px', 'data-font': 'Geist W600 Zx, Symbols Zx, Geist W600, sans-serif' } })
    expect(widthOf('Odd size')).toBe('121px')
  })

  it('a font that failed to load does not hold the text up', () => {
    fonts = [face('Geist W600 Z28', 'error'), face('Geist W600', 'loaded')]
    show({ text: 'Genres', attrs: { 'data-w': '103.031px' } })
    expect(widthOf('Genres')).toBe('104px')
  })
})
