import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Give, Given, Other, Room, Using } from '../data/household/Room'
import { Elsewhere } from './Elsewhere'

const TV: Other = { id: 'tv', name: 'Living room TV', quiet: false }
const PAGE: Other = { id: 'page', name: 'Bedroom TV', quiet: true }
const PLACE: Given = { what: 'm:1', who: 'floris', at: 61_000 }

function setup(o: { others?: Other[]; quiet?: boolean; possible?: boolean } = {}) {
  const seen = { uses: 'nothing' as Using, took: [] as string[], stops: 0, went: [] as Array<[Given | null, boolean]>, left: 0, asked: 0 }
  const world = { others: o.others ?? [], quiet: o.quiet ?? false, give: null as Give | null, given: PLACE as Given | null }
  const room = {
    possible: o.possible ?? true,
    get taken() { return world.others.some((it) => !it.quiet) },
    enter(give: Give) {
      world.give = give
      return { uses: (what: Using) => { seen.uses = what }, leave: () => { seen.left++ } }
    },
    inTheWay: () => { seen.asked++; return Promise.resolve(world.others) },
    take: (others: Other[]) => { seen.took.push(...others.map((it) => it.id)); world.others = []; return Promise.resolve(world.given) },
  }
  const e = new Elsewhere(room as unknown as Room, {
    quiet: () => world.quiet,
    stop: () => { seen.stops++; e.playback('idle'); return PLACE },
    go: (given, back) => { seen.went.push([given, back]) },
  })
  return { e, seen, world }
}

beforeEach(() => { Elsewhere.forget(); vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('one stream, several devices', () => {
  it('asks nothing while both streams play', async () => {
    const { e, seen } = setup({ others: [TV] })
    e.playback('buffering')
    await vi.advanceTimersByTimeAsync(3_000)
    e.playback('ready')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(e.shown.value).toBeNull()
    expect(seen).toMatchObject({ uses: 'watching', stops: 0, asked: 0 })
  })

  it('leaves an error alone when nobody else watches', async () => {
    const { e, seen } = setup()
    expect(await e.refusal()).toBe(false)
    expect(seen.stops).toBe(0)
  })

  it('asks when the provider refuses, and goes on where the other one was', async () => {
    const { e, seen } = setup({ others: [TV] })
    e.playback('error')
    expect(await e.refusal()).toBe(true)
    expect(e.shown.value).toEqual({ kind: 'ask', name: 'Living room TV', busy: false })
    expect(seen.took).toEqual([])
    await e.here()
    expect(seen.took).toEqual(['tv'])
    expect(seen.went).toEqual([[PLACE, false]])
    expect(e.shown.value).toBeNull()
  })

  it('asks when the picture does not come, sooner once the provider is known to refuse', async () => {
    const { e, seen } = setup({ others: [TV] })
    e.playback('buffering')
    await vi.advanceTimersByTimeAsync(11_900)
    expect(e.shown.value).toBeNull()
    await vi.advanceTimersByTimeAsync(200)
    expect(e.shown.value?.kind).toBe('ask')
    expect(seen.stops).toBe(0)
    expect(await e.refusal()).toBe(true)
    const second = setup({ others: [TV] })
    second.e.playback('buffering')
    await vi.advanceTimersByTimeAsync(4_100)
    expect(second.e.shown.value?.kind).toBe('ask')
  })

  it('asks after a few refusals in a row, while the player still tries', async () => {
    const { e, seen } = setup({ others: [TV] })
    e.playback('buffering')
    e.loadFailed()
    e.loadFailed()
    await vi.advanceTimersByTimeAsync(100)
    expect(e.shown.value).toBeNull()
    e.loadFailed()
    await vi.advanceTimersByTimeAsync(100)
    expect(e.shown.value?.kind).toBe('ask')
    expect(seen.stops).toBe(0)
    e.playback('ready')
    expect(e.shown.value).toBeNull()
    // Counted anew after a picture.
    e.playback('buffering')
    e.loadFailed()
    e.loadFailed()
    await vi.advanceTimersByTimeAsync(100)
    expect(e.shown.value).toBeNull()
  })

  it('asks as soon as somebody starts to watch while the player still tries', async () => {
    const { e, world } = setup()
    e.playback('buffering')
    for (let i = 0; i < 4; i++) e.loadFailed()
    await vi.advanceTimersByTimeAsync(100)
    expect(e.shown.value).toBeNull()
    world.others = [TV]
    e.loadFailed()
    await vi.advanceTimersByTimeAsync(100)
    expect(e.shown.value?.kind).toBe('ask')
  })

  it('takes the question back when the provider was only slow', async () => {
    const { e, seen } = setup({ others: [TV] })
    e.playback('buffering')
    await vi.advanceTimersByTimeAsync(12_100)
    expect(e.shown.value?.kind).toBe('ask')
    e.playback('ready')
    expect(e.shown.value).toBeNull()
    expect(seen).toMatchObject({ stops: 0, uses: 'watching' })
  })

  it('stops loading itself before the other one is asked', async () => {
    const { e, seen } = setup({ others: [TV] })
    e.playback('buffering')
    await vi.advanceTimersByTimeAsync(12_100)
    await e.here()
    expect(seen.stops).toBe(1)
    expect(seen.went).toEqual([[PLACE, false]])
  })

  it('asks when two devices keep taking the stream from each other', async () => {
    const { e } = setup({ others: [TV] })
    for (let i = 0; i < 3; i++) {
      e.playback('ready')
      e.playback('buffering')
      e.stalled()
      await vi.advanceTimersByTimeAsync(1_000)
    }
    expect(e.shown.value?.kind).toBe('ask')
  })

  it('gives its stream away, says so, and takes it back', async () => {
    const { e, seen, world } = setup()
    e.playback('ready')
    expect(world.give?.('iPhone')).toEqual(PLACE)
    expect(e.shown.value).toEqual({ kind: 'gone', name: 'iPhone', busy: false })
    expect(seen).toMatchObject({ stops: 1, uses: 'nothing' })
    world.others = [{ id: 'phone', name: 'iPhone', quiet: false }]
    await e.here()
    expect(seen.took).toEqual(['phone'])
    expect(seen.went).toEqual([[PLACE, true]])
  })

  it('takes the stream of a silent picture without a question', async () => {
    const { e, seen } = setup({ others: [PAGE] })
    expect(await e.refusal()).toBe(false)
    expect(seen.took).toEqual(['page'])
    expect(e.shown.value).toBeNull()
  })

  it('a silent picture makes way without a word, and comes when somebody watches it', async () => {
    const { e, seen, world } = setup({ others: [TV], quiet: true })
    expect(await e.refusal()).toBe(true)
    expect(e.shown.value).toBeNull()
    expect(e.yielded).toBe(true)
    world.quiet = false
    expect(e.wanted()).toBe(true)
    expect(seen.went).toEqual([[null, false]])
  })

  it('a silent picture does not take the stream back from the one it was given to', () => {
    const { e, world } = setup()
    e.playback('ready')
    world.give?.('iPhone')
    world.others = [TV]
    world.quiet = true
    e.notHere()
    expect(e.shown.value).toBeNull()
    expect(e.makesWay()).toBe(true)
    e.dismiss()
    expect(e.makesWay()).toBe(true)
    world.others = []
    e.dismiss()
    expect(e.makesWay()).toBe(false)
  })

  it('keeps the question while the app is away', async () => {
    const { e, seen, world } = setup()
    e.playback('ready')
    world.give?.('iPhone')
    e.leave()
    expect(seen.left).toBe(1)
    expect(await e.refusal()).toBe(false)
    e.enter()
    expect(e.shown.value?.kind).toBe('gone')
  })
})
