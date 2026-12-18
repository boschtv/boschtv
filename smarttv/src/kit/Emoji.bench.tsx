/**
 * #bench/emoji?login=no : the emoji pictures as the screens use them.
 *
 *   - the 96 profile emoji in a grid, each in a tile the size of the picker's choice (48 dp) with the emoji at
 *     0.62 x the tile, laid out as the profile screen's Emoji lays a glyph out (a block, line height = font size);
 *   - the three match signs in a line of bodyMedium text, and a football in a titleMedium line.
 *
 * When the pictures are in, the bench writes the boxes it measured to `window.__probe` (stage pixels, 1920 wide):
 * per picture its left, top, width, height, and for the text lines the baseline of a plain letter next to it, so
 * the lab can check the numbers of Emoji.module.css (square 1.171875 em, bottom 0.2441 em under the baseline).
 */
import { useEffect } from 'react'
import type { Benches } from '../workbench'
import { Emoji, EmojiText } from './Emoji'
import { fontSizePx } from './text'

const PROFILE = [
  '🦊🐼🐯🦁🐸🐙🦄🐻🐨🐶🐱🦉🐧🐵🦖🦈',
  '🐲👽🤖👻🎃🤡🧙🧛🧜🧚🦸🦹💀👾🧞🤠',
  '😎🤓🥳😺😈🤩🥶🤯😇🙃😴🤪🥰😜🤗😏',
  '🍕🍔🌮🍩🍦🍓🍉🍿🥑🍣🧁🍪🥨🍫🍒🥥',
  '⚽🏀🏈🎾🏐🎮🎲🎸🎧🎨🛹🏆🥊🎯🏓🎳',
  '🚀🌈🌵🌙⭐🔥⚡🌊🌸🌻🍀🌍❄️🌋🍄💎',
]
const ALL: string[] = []
for (let i = 0; i < PROFILE.length; i++) for (const ch of Array.from(PROFILE[i].replace(/\ufe0f/g, ''))) ALL.push(ch)
// ❄ is stored with its variation selector in the app.
const GLYPHS = ALL.map((c) => (c === '\u2744' ? '\u2744\ufe0f' : c))

const TILE = 96
const FONT = TILE * 0.62

function rel(el: Element, stage: HTMLElement): { left: number; top: number; width: number; height: number } {
  const s = stage.getBoundingClientRect()
  const r = el.getBoundingClientRect()
  const k = 1920 / s.width
  return { left: (r.left - s.left) * k, top: (r.top - s.top) * k, width: r.width * k, height: r.height * k }
}

function measure(): Record<string, unknown> {
  const stage = document.getElementById('stage') as HTMLElement
  const found: Record<string, unknown> = {}
  const imgs = document.querySelectorAll('img[src^="emoji/"]')
  let loaded = 0
  for (let i = 0; i < imgs.length; i++) if ((imgs[i] as HTMLImageElement).complete && (imgs[i] as HTMLImageElement).naturalWidth > 0) loaded++
  found.pictures = imgs.length
  found.loaded = loaded
  const tiles = document.querySelectorAll('[data-tile]')
  const grid: unknown[] = []
  for (let i = 0; i < tiles.length; i++) {
    const img = tiles[i].querySelector('img')
    grid.push({ tile: tiles[i].getAttribute('data-tile'), tileBox: rel(tiles[i], stage), img: img ? rel(img, stage) : null })
  }
  found.grid = grid
  for (const name of ['body', 'title']) {
    const line = document.querySelector('[data-line="' + name + '"]') as HTMLElement
    const imgsIn = line.querySelectorAll('img')
    const marker = line.querySelector('[data-baseline]') as HTMLElement
    const fontSize = parseFloat(getComputedStyle(line).fontSize) * (1920 / stage.getBoundingClientRect().width)
    // The marker is an empty inline-block of 0 height sitting on the baseline.
    found[name] = {
      fontSize,
      line: rel(line, stage),
      baseline: rel(marker, stage).top + rel(marker, stage).height,
      pictures: Array.prototype.map.call(imgsIn, (im: Element) => rel(im, stage)),
    }
  }
  return found
}

function Report(): null {
  useEffect(() => {
    const w = window as unknown as { __probe?: unknown; __probeDone?: boolean }
    let tries = 0
    const timer = setInterval(() => {
      const imgs = document.querySelectorAll('img[src^="emoji/"]')
      let all = imgs.length > 0
      for (let i = 0; i < imgs.length; i++) if (!(imgs[i] as HTMLImageElement).complete) all = false
      tries++
      if (all || tries > 40) {
        clearInterval(timer)
        const fonts = document.fonts
        const go = (): void => { setTimeout(() => { w.__probe = measure(); w.__probeDone = true }, 300) }
        if (fonts && fonts.ready) fonts.ready.then(go)
        else go()
      }
    }, 250)
    return () => clearInterval(timer)
  }, [])
  return null
}

const marker = <span data-baseline="" style={{ display: 'inline-block', width: 0, height: 0, verticalAlign: 'baseline' }} />

export const benches: Benches = {
  emoji: () => (
    <div style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, background: '#101014', color: '#fff' }}>
      <div style={{ position: 'absolute', left: 96, top: 60, width: TILE * 16 + 8 * 16 }}>
        {GLYPHS.map((g, i) => (
          <div key={i} data-tile={g} style={{ display: 'inline-block', width: TILE, height: TILE, margin: '0 8px 8px 0', background: '#1c1c24', borderRadius: 28, verticalAlign: 'top', position: 'relative' }}>
            <div style={{ position: 'absolute', left: 0, right: 0, top: '50%', marginTop: -FONT / 2, ...fontSizePx(FONT), lineHeight: FONT + 'px', textAlign: 'center', whiteSpace: 'nowrap' }}>
              <Emoji>{g}</Emoji>
            </div>
          </div>
        ))}
      </div>
      <div style={{ position: 'absolute', left: 96, top: 760 }} className="text-bodyMedium" data-line="body">
        {marker}<EmojiText>{"⚽ 23' Pavlidis   🟨 41' Tchouaméni   🟥 88' Rüdiger"}</EmojiText>
      </div>
      <div style={{ position: 'absolute', left: 96, top: 860 }} className="text-titleMedium" data-line="title">
        {marker}<EmojiText>{"⚽ 23' Pavlidis   ▶ skip"}</EmojiText>
      </div>
      <Report />
    </div>
  ),
}
