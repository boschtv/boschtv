import { describe, expect, it } from 'vitest'
import { forget, giveUp, opened, parseState, pick, ready, type State } from './versions'

const none: State = { bad: [] }
const kept = (code: number, tries = 0) => ({ code, name: '2.' + code, tries })

/** Starts the app over and over without it ever saying that it opened: what runs each time (0: the package). */
function starts(s: State, pkg: number, times: number): number[] {
  const out: number[] = []
  for (let i = 0; i < times; i++) {
    const p = pick(s, pkg)
    s = p.state
    out.push(p.run ? p.run.code : 0)
  }
  return out
}

describe('which version opens', () => {
  it('the package, when nothing was downloaded', () => {
    expect(pick(none, 10)).toEqual({ state: none })
  })
  it('a downloaded one, which stays once it opened', () => {
    const p = pick(ready(none, 11, '2.11'), 10)
    expect(p.run!.code).toBe(11)
    const s = opened(p.state, 11)
    expect(s.cur).toEqual(kept(11))
    expect(s.next).toBeUndefined()
    expect(pick(s, 10).run!.code).toBe(11)
  })
  it('one that never opens is tried three times, then the one before it is back, for good', () => {
    const s = ready({ cur: kept(11), bad: [] }, 12, '2.12')
    expect(starts(s, 10, 4)).toEqual([12, 12, 12, 11])
    const after = pick(pick(pick(pick(s, 10).state, 10).state, 10).state, 10).state
    expect(after.bad).toEqual([12])
    expect(after.wentBack).toBe('2.12')
  })
  it('when no downloaded one opens any more, the package', () => {
    expect(starts({ cur: kept(11), bad: [] }, 10, 6)).toEqual([11, 11, 11, 11, 0, 0])
  })
  it('a newer package, installed by hand, over everything downloaded before it', () => {
    const p = pick({ cur: kept(11), next: kept(12), bad: [9] }, 12)
    expect(p.run).toBeUndefined()
    expect(p.state.cur).toBeUndefined()
    expect(p.state.next).toBeUndefined()
    expect(pick({ cur: kept(11), next: kept(13), bad: [] }, 12).run!.code).toBe(13)
  })
})

describe('the state', () => {
  it('reads back what was written, and anything else as empty', () => {
    const s: State = { cur: kept(11, 1), next: kept(12), bad: [7], wentBack: '2.7' }
    expect(parseState(JSON.stringify(s))).toEqual(s)
    for (const x of [null, '', '{', '3', '"x"', 'null', '{"cur":4,"bad":"x"}']) expect(parseState(x)).toMatchObject({ bad: [] })
  })
  it('forgets a version without holding it against it', () => {
    expect(forget({ cur: kept(11), next: kept(12), bad: [] }, 12)).toMatchObject({ cur: kept(11), next: undefined, bad: [] })
  })
  it('remembers ten versions that did not work', () => {
    let s = none
    for (let i = 1; i <= 12; i++) s = giveUp(s, i)
    expect(s.bad).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  })
  it('a word from a version that was given up changes nothing', () => {
    expect(opened({ cur: kept(11), bad: [12] }, 12)).toEqual({ cur: kept(11), bad: [12] })
  })
})
