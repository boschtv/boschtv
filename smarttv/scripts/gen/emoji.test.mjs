import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkEmoji, emojiIn, emojiKey, emojiModule, filesPresent, usedEmoji, withoutComments } from './emoji.mjs'

describe('which emoji the Android sources use', () => {
  it('names a file by its code points, without the variation selector', () => {
    expect(emojiKey('\u26bd')).toBe('26bd')
    expect(emojiKey('\u2744\ufe0f')).toBe('2744')
    expect(emojiKey('\u{1f9d1}\u{1f3fd}\u200d\u{1f4bb}')).toBe('1f9d1_1f3fd_200d_1f4bb')
    expect(emojiKey('\u{1f1f3}\u{1f1f1}')).toBe('1f1f3_1f1f1')
  })

  it('finds pictures and leaves the symbols Android draws as text', () => {
    const keys = (t) => emojiIn(t).map((e) => e.key)
    expect(keys('\u26bd 23\' \u{1f7e8} \u2744\ufe0f \u2b50 \u26a1')).toEqual(['26bd', '1f7e8', '2744', '2b50', '26a1'])
    expect(keys('\u25c0 \u25b6 \u23ee \u23ed \u2605 skip')).toEqual([])
    expect(keys('\u{1f469}\u200d\u{1f680} \u{1f1f3}\u{1f1f1} 1\ufe0f\u20e3 \u{1f44d}\u{1f3fd}')).toEqual(['1f469_200d_1f680', '1f1f3_1f1f1', '31_20e3', '1f44d_1f3fd'])
  })

  it('ignores comments but not a string that holds two slashes', () => {
    const kt = '/** \u26bd in a doc */\nval a = "\u{1f525}" // \u{1f9ca}\nval u = "http://x/\u{1f680}"\n/* \u{1f319}\n \u{1f30a} */'
    expect(emojiIn(withoutComments(kt)).map((e) => e.key)).toEqual(['1f525', '1f680'])
  })

  it('reads the real sources: the profile pictures and the match signs are in', () => {
    const used = usedEmoji()
    for (const k of ['26bd', '1f7e8', '1f7e5', '1f98a', '2744', '26a1']) expect(used.has(k), k).toBe(true)
    expect(used.size).toBeGreaterThanOrEqual(98)
    expect(used.has('25b6')).toBe(false)
  })
})

describe('the pictures that ship', () => {
  it('has a file for every emoji the app uses', () => {
    expect(() => checkEmoji(usedEmoji(), filesPresent())).not.toThrow()
  })

  it('stops the build, naming the emoji and where it is, when a file is missing', () => {
    const used = usedEmoji()
    const have = filesPresent().filter((k) => k !== '1f7e8')
    expect(() => checkEmoji(used, have)).toThrow(/1f7e8.*MatchStats\.kt:\d+/)
    expect(() => checkEmoji(used, have)).toThrow(/fetch_emoji/)
  })

  it('lists only well named files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'emoji-'))
    writeFileSync(join(dir, '26bd.svg'), '<svg/>')
    writeFileSync(join(dir, '1f9d1_1f3fd.svg'), '<svg/>')
    writeFileSync(join(dir, 'emoji_u26bd.svg'), '<svg/>')
    writeFileSync(join(dir, 'notes.txt'), 'x')
    expect(filesPresent(dir)).toEqual(['1f9d1_1f3fd', '26bd'])
  })

  it('writes the list the app asks', () => {
    expect(emojiModule(['26bd'])).toContain('export const emojiFiles: readonly string[] = ["26bd"]')
  })
})
