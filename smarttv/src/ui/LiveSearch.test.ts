import { describe, expect, it } from 'vitest'
import { Hit, Hits } from '../data/LiveSearch'
import { LiveChannel } from '../data/LiveChannels'
import { liveRows } from './LiveSearch'

const ch = (family: string) => new LiveChannel(family, family, null, [], 1, [])
const hit = (family: string, start: number) => new Hit(ch(family), { start, end: start + 60 } as never)

describe('liveRows', () => {
  it('is empty for no hits', () => {
    expect(liveRows(new Hits([], [], [], []), 5)).toEqual([])
  })
  it('puts a label before each part that has rows, with keys', () => {
    const rows = liveRows(new Hits([ch('a'), ch('b')], [hit('a', 1)], [], [hit('b', 2)]), 5)
    expect(rows.map((r) => r[0])).toEqual(['h:ch', 'ch:a', 'ch:b', 'h:now', 'now:a:1', 'h:again', 'again:b:2'])
    expect(rows[0][1]).toBe('channels')
    expect(rows[3][1]).toBe('on_now')
    expect(rows[5][1]).toBe('watch_again')
  })
  it('keeps at most max rows of each part', () => {
    const rows = liveRows(new Hits([ch('a'), ch('b'), ch('c')], [], [hit('a', 1), hit('b', 2), hit('c', 3)], []), 2)
    expect(rows.map((r) => r[0])).toEqual(['h:ch', 'ch:a', 'ch:b', 'h:later', 'later:a:1', 'later:b:2'])
  })
})
