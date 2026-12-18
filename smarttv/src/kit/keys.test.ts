import { describe, it, expect, beforeEach } from 'vitest'
import { DESKTOP_KEYS, Key, KeyTracker, digitOf, keyOf, setKeyMap } from './keys'

const ev = (keyCode: number) => ({ keyCode, which: keyCode }) as KeyboardEvent

beforeEach(() => setKeyMap({ ...DESKTOP_KEYS }))

describe('keyOf', () => {
  it('knows arrows, OK, digits and the colour keys', () => {
    expect(keyOf(37)).toBe(Key.DPAD_LEFT)
    expect(keyOf(38)).toBe(Key.DPAD_UP)
    expect(keyOf(39)).toBe(Key.DPAD_RIGHT)
    expect(keyOf(40)).toBe(Key.DPAD_DOWN)
    expect(keyOf(13)).toBe(Key.DPAD_CENTER)
    expect(keyOf(48)).toBe(Key.NUM_0)
    expect(keyOf(105)).toBe(Key.NUM_9)
    expect(keyOf(403)).toBe(Key.PROG_RED)
  })

  it('knows the next and previous track keys of a keyboard (the guide jumps a day with them)', () => {
    expect(keyOf(176)).toBe(Key.MEDIA_NEXT)
    expect(keyOf(177)).toBe(Key.MEDIA_PREVIOUS)
  })

  it('gives UNKNOWN for a number nobody named', () => {
    expect(keyOf(9999)).toBe(Key.UNKNOWN)
  })
})

describe('setKeyMap', () => {
  it('lays the platform map over the shared keys', () => {
    setKeyMap({ 461: Key.BACK, 10009: Key.BACK })
    expect(keyOf(461)).toBe(Key.BACK)
    expect(keyOf(10009)).toBe(Key.BACK)
    expect(keyOf(37)).toBe(Key.DPAD_LEFT)
  })

  it('a platform entry beats the shared one', () => {
    setKeyMap({ 19: Key.CHANNEL_UP })
    expect(keyOf(19)).toBe(Key.CHANNEL_UP)
  })

  it('replaces the previous platform map and drops the desktop keys', () => {
    setKeyMap({ 461: Key.BACK })
    setKeyMap({ 10009: Key.BACK })
    expect(keyOf(461)).toBe(Key.UNKNOWN)
    expect(keyOf(27)).toBe(Key.UNKNOWN)
  })
})

describe('digitOf', () => {
  it('reads number keys only', () => {
    expect(digitOf(Key.NUM_0)).toBe(0)
    expect(digitOf(Key.NUM_7)).toBe(7)
    expect(digitOf(Key.DPAD_CENTER)).toBeNull()
    expect(digitOf(Key.UNKNOWN)).toBeNull()
  })
})

describe('KeyTracker', () => {
  it('counts repeats while a key is held: 0, 1, 2, then 0 again after release', () => {
    const t = new KeyTracker()
    expect(t.down(ev(39)).repeatCount).toBe(0)
    expect(t.down(ev(39)).repeatCount).toBe(1)
    expect(t.down(ev(39)).repeatCount).toBe(2)
    const up = t.up(ev(39))
    expect(up.action).toBe('up')
    expect(up.repeatCount).toBe(0)
    expect(t.down(ev(39)).repeatCount).toBe(0)
  })

  it('counts each key on its own', () => {
    const t = new KeyTracker()
    t.down(ev(39))
    t.down(ev(39))
    expect(t.down(ev(40)).repeatCount).toBe(0)
    expect(t.down(ev(39)).repeatCount).toBe(2)
  })

  it('reset forgets held keys', () => {
    const t = new KeyTracker()
    t.down(ev(13))
    t.down(ev(13))
    t.reset()
    expect(t.down(ev(13)).repeatCount).toBe(0)
  })

  it('carries key, code and the native event', () => {
    const t = new KeyTracker()
    const native = ev(13)
    const e = t.down(native)
    expect(e.key).toBe(Key.DPAD_CENTER)
    expect(e.keyCode).toBe(13)
    expect(e.native).toBe(native)
    expect(e.action).toBe('down')
    expect(typeof e.eventTime).toBe('number')
  })

  it('falls back to `which` when keyCode is 0', () => {
    const t = new KeyTracker()
    expect(t.down({ keyCode: 0, which: 37 } as KeyboardEvent).key).toBe(Key.DPAD_LEFT)
  })
})
