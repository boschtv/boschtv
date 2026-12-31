import { describe, expect, it } from 'vitest'
import { Alphabet } from '../core/Alphabet'
import { Key, type KeyEvent } from '../kit/keys'
import { IME_CANCEL, IME_DONE, isImeCancel, isImeDone } from './components/Ime'
import { clearText, deleteLast, typeKey, typeSpace } from './Search'

describe('the keyboard text rules', () => {
  it('types a key at the end', () => {
    expect(typeKey('bi', 'g')).toBe('big')
  })
  it('types a space', () => {
    expect(typeSpace('big')).toBe('big ')
  })
  it('deletes the last character, and nothing from empty text', () => {
    expect(deleteLast('big')).toBe('bi')
    expect(deleteLast('')).toBe('')
  })
  it('clears all', () => {
    expect(clearText('big buck')).toBe('')
  })
  it('has the letters then the digits, six to a row', () => {
    const KEYS = Alphabet.LATIN.rows.reduce((a, b) => a.concat(b), [])
    expect(KEYS.length).toBe(36)
    expect(KEYS.slice(0, 3)).toEqual(['a', 'b', 'c'])
    expect(KEYS[25]).toBe('z')
    expect(KEYS[35]).toBe('0')
    expect(Alphabet.LATIN.rows.map((it) => it.length)).toEqual([6, 6, 6, 6, 6, 6])
  })
})

describe('what the TVs send around their keyboard (components/Ime.ts)', () => {
  const ev = (key: Key, keyCode: number) => ({ key, keyCode, action: 'down', repeatCount: 0 }) as unknown as KeyEvent
  it('takes Enter, OK and Samsung 65376 as Done', () => {
    expect(isImeDone(ev(Key.DPAD_CENTER, 13))).toBe(true)
    expect(isImeDone(ev(Key.UNKNOWN, IME_DONE))).toBe(true)
    expect(isImeDone(ev(Key.UNKNOWN, 65))).toBe(false)
  })
  it('takes Back and Samsung 65385 as Cancel', () => {
    expect(isImeCancel(ev(Key.BACK, 27))).toBe(true)
    expect(isImeCancel(ev(Key.UNKNOWN, IME_CANCEL))).toBe(true)
    expect(isImeCancel(ev(Key.DPAD_CENTER, 13))).toBe(false)
  })
})
