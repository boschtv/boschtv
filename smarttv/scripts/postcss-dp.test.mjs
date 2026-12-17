import postcss from 'postcss'
import { describe, expect, it } from 'vitest'
import { convert, dpUnits } from './postcss-dp.mjs'

describe('convert', () => {
  it('turns dp into pixels at two per dp', () => {
    expect(convert('118dp')).toBe('236px')
    expect(convert('1dp')).toBe('2px')
    expect(convert('0.5dp')).toBe('1px')
    expect(convert('.5dp')).toBe('1px')
    expect(convert('15sp')).toBe('30px')
    expect(convert('12.25dp')).toBe('24.5px')
  })

  it('handles several values in one declaration and negative numbers', () => {
    expect(convert('4dp 8dp 0 -2dp')).toBe('8px 16px 0 -4px')
    expect(convert('calc(100% - 20dp)')).toBe('calc(100% - 40px)')
    expect(convert('translate(-10dp, 5dp)')).toBe('translate(-20px, 10px)')
    expect(convert('0dp')).toBe('0')
    expect(convert('0.0dp 3dp')).toBe('0 6px')
  })

  it('leaves what is not a dp or sp length alone', () => {
    expect(convert('12px')).toBe('12px')
    expect(convert('100%')).toBe('100%')
    expect(convert('var(--dp)')).toBe('var(--dp)')
    expect(convert('red')).toBe('red')
    expect(convert('#fdp')).toBe('#fdp')
    expect(convert('1.5em')).toBe('1.5em')
    expect(convert('')).toBe('')
  })

  it('does not touch words that end in dp or sp, or numbers inside names', () => {
    expect(convert('url(a2dp.png)')).toBe('url(a2dp.png)')
    expect(convert('foo10dp')).toBe('foo10dp')
    expect(convert('10dpi')).toBe('10dpi')
    expect(convert('1sprite')).toBe('1sprite')
  })

  it('rounds to three decimals', () => {
    expect(convert('0.3333dp')).toBe('0.667px')
    expect(convert('0.0004dp')).toBe('0.001px')
  })

  it('takes another scale', () => {
    expect(convert('10dp', 3)).toBe('30px')
    expect(convert('10dp', 1)).toBe('10px')
  })
})

describe('the PostCSS plugin', () => {
  const run = async (css, options) => (await postcss([dpUnits(options)]).process(css, { from: undefined })).css

  it('converts declarations in rules and in media queries', async () => {
    expect(await run('.a { width: 118dp; font-size: 15sp }')).toBe('.a { width: 236px; font-size: 30px }')
    expect(await run('@media (min-width: 10px) { .a { margin: 4dp 0 } }')).toBe('@media (min-width: 10px) { .a { margin: 8px 0 } }')
  })

  it('converts inside keyframes and shorthand lists', async () => {
    expect(await run('@keyframes k { from { transform: translateX(-5dp) } to { transform: none } }')).toBe(
      '@keyframes k { from { transform: translateX(-10px) } to { transform: none } }',
    )
    expect(await run('.a { box-shadow: 0 2dp 4dp rgba(0, 0, 0, 0.5) }')).toBe('.a { box-shadow: 0 4px 8px rgba(0, 0, 0, 0.5) }')
  })

  it('keeps !important and custom properties working', async () => {
    expect(await run('.a { width: 10dp !important }')).toBe('.a { width: 20px !important }')
    expect(await run(':root { --pad: 8dp } .a { padding: var(--pad) }')).toBe(':root { --pad: 16px } .a { padding: var(--pad) }')
  })

  it('does not change CSS without dp', async () => {
    const css = '.a { width: 10px; color: red }\n/* 5dp in a comment */\n'
    expect(await run(css)).toBe(css)
  })

  it('takes the scale as an option', async () => {
    expect(await run('.a { width: 10dp }', { scale: 3 })).toBe('.a { width: 30px }')
  })

  it('is a PostCSS plugin', () => {
    expect(dpUnits.postcss).toBe(true)
    expect(dpUnits().postcssPlugin).toBe('boschtv-dp-units')
  })
})
