import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppContainer } from '../App'
import { Service } from '../core/Taxonomy'
import { HomeCache } from '../data/HomeCache'
import { MemoryKeyValue } from '../data/KeyValue'
import { HomeRow } from '../data/Recommender'
import { Scope } from '../kit/scope'

const live = vi.hoisted(() => ({ made: 0, sport: 0 }))
vi.mock('./LiveHome', () => ({ warmLiveTv: async () => void live.made++, warmSport: () => (live.sport++, new Promise(() => {})) }))
import { WarmPages } from './WarmPages'

function container(home: (kind: number | null, service: number) => Promise<HomeRow[]>): AppContainer {
  return {
    scope: new Scope(),
    subscription: 0,
    profiles: { id: async () => 7 },
    catalog: { services: async () => [Service.NETFLIX] },
    homeCache: new HomeCache(new MemoryKeyValue()),
    recommender: { home },
  } as unknown as AppContainer
}

const row = (id: string): HomeRow => new HomeRow(id, id, [])

describe('WarmPages', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    live.made = 0
    live.sport = 0
  })
  afterEach(() => {
    WarmPages.pause()
    vi.useRealTimers()
  })

  it('makes Live TV, Films, Series and each service, and leaves alone what it made a while ago', async () => {
    const made: string[] = []
    const c = container(async (kind, service) => (made.push(kind + '/' + service), [row('a')]))
    WarmPages.start(c, false)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(live.made + live.sport + made.length).toBe(0) // the page in front first
    await vi.advanceTimersByTimeAsync(20_000)
    expect(live.made).toBe(1)
    expect(live.sport).toBe(1) // and a slow scoreboard holds up nothing
    expect(made).toEqual(['0/0', '1/0', 'null/' + Service.NETFLIX.bit])
    expect(await c.homeCache.load('s0-p7-0-any-main')).toHaveLength(1)
    WarmPages.start(c, false)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(made).toHaveLength(3)
  })

  it('goes on when one page cannot be made, and stops when a page in front needs its rows', async () => {
    const made: string[] = []
    const c = container(async (kind) => {
      made.push(String(kind))
      if (kind === 0) throw new Error('no')
      return [row('a')]
    })
    WarmPages.start(c, false)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(made).toEqual(['0', '1', 'null'])
    WarmPages.start(c, true)
    WarmPages.pause()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(made).toHaveLength(3)
  })
})
