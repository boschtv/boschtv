import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Emoji, EmojiText, splitEmoji } from './Emoji'

const HAVE: Record<string, true> = { '26bd': true, '1f7e8': true, '2744': true, '1f44d': true, '1f44d_1f3fd': true, '1f469_200d_1f680': true, '1f1f3_1f1f1': true, '31_20e3': true }

describe('splitEmoji', () => {
  it('leaves a text without emoji alone', () => {
    expect(splitEmoji('Pavlidis 23\' 1-0')).toEqual(['Pavlidis 23\' 1-0'])
    expect(splitEmoji('\u25b6 skip \u2605 7.3', HAVE)).toEqual(['\u25b6 skip \u2605 7.3'])
  })

  it('cuts the emoji out of a line', () => {
    expect(splitEmoji('\u26bd 23\' Pavlidis', HAVE)).toEqual([{ key: '26bd' }, ' 23\' Pavlidis'])
    expect(splitEmoji('\u{1f7e8} 41\' \u26bd', HAVE)).toEqual([{ key: '1f7e8' }, ' 41\' ', { key: '26bd' }])
  })

  it('takes the variation selector along', () => {
    expect(splitEmoji('a\u2744\ufe0fb', HAVE)).toEqual(['a', { key: '2744' }, 'b'])
    expect(splitEmoji('\u2744b', HAVE)).toEqual([{ key: '2744' }, 'b'])
  })

  it('takes the longest match: skin tones, joiners, flags, keycaps', () => {
    expect(splitEmoji('\u{1f44d}\u{1f3fd}', HAVE)).toEqual([{ key: '1f44d_1f3fd' }])
    expect(splitEmoji('\u{1f44d}', HAVE)).toEqual([{ key: '1f44d' }])
    expect(splitEmoji('\u{1f469}\u200d\u{1f680}!', HAVE)).toEqual([{ key: '1f469_200d_1f680' }, '!'])
    expect(splitEmoji('\u{1f1f3}\u{1f1f1}', HAVE)).toEqual([{ key: '1f1f3_1f1f1' }])
    expect(splitEmoji('1\ufe0f\u20e3 1', HAVE)).toEqual([{ key: '31_20e3' }, ' 1'])
  })

  it('leaves an emoji without a picture as text, and a half sequence as what it has', () => {
    expect(splitEmoji('\u{1f98a}', HAVE)).toEqual(['\u{1f98a}'])
    expect(splitEmoji('\u{1f469}\u200d\u{1f4bb}', HAVE)).toEqual(['\u{1f469}\u200d\u{1f4bb}'])
    expect(splitEmoji('\u{1f1f3}', HAVE)).toEqual(['\u{1f1f3}'])
  })

  it('does not choke on a lone surrogate', () => {
    expect(splitEmoji('a\ud83d b', HAVE)).toEqual(['a\ud83d b'])
  })
})

describe('Emoji', () => {
  it('draws the picture for the real set, in line, sized by em', () => {
    const html = renderToStaticMarkup(<Emoji>{'\u26bd'}</Emoji>)
    expect(html).toContain('src="emoji/26bd.svg"')
    expect(html).toContain('alt="\u26bd"')
    expect(renderToStaticMarkup(<Emoji code="1f7e8" />)).toContain('src="emoji/1f7e8.svg"')
  })

  it('shows the text when there is no picture', () => {
    expect(renderToStaticMarkup(<Emoji>{'\u{1f9ca}'}</Emoji>)).toBe('\u{1f9ca}')
    expect(renderToStaticMarkup(<Emoji code="ffff" />)).toBe('')
  })

  it('replaces emoji inside a text', () => {
    const html = renderToStaticMarkup(<EmojiText>{'\u26bd 23\' Pavlidis \u25b6'}</EmojiText>)
    expect(html).toContain('src="emoji/26bd.svg"')
    expect(html).toContain(' 23&#x27; Pavlidis \u25b6')
    expect(renderToStaticMarkup(<EmojiText>plain</EmojiText>)).toBe('plain')
  })
})
