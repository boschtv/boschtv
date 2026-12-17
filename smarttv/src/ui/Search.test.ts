import { describe, expect, it } from 'vitest'
import { clearText, deleteLast, KEYS, typeKey, typeSpace } from './Search'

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
    expect(KEYS.length).toBe(36)
    expect(KEYS.slice(0, 3)).toEqual(['a', 'b', 'c'])
    expect(KEYS[25]).toBe('z')
    expect(KEYS[35]).toBe('0')
    expect(Math.ceil(KEYS.length / 6)).toBe(6)
  })
})
