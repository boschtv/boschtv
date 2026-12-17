import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Cancelled, Scope } from '../kit/scope'
import type { LiveChannel } from '../data/LiveChannels'
import { EventState, Moment, MomentKind } from '../data/sport/Model'
import { Replays } from './Replays'

const calls: string[] = []
vi.mock('../kit/activity', async (orig) => ({
  ...(await orig<typeof import('../kit/activity')>()),
  startActivity: (_cls: unknown, intent: unknown) => calls.push('start ' + JSON.stringify(intent)),
}))
vi.mock('./ClipActivity', () => ({ ClipActivity: class {} }))
vi.mock('../ui/MatchStats', () => ({ momentText: (m: Moment) => '⚽ ' + m.minute + ' ' + m.player }))
vi.mock('./ClipFetch', async (orig) => {
  const real = await orig<typeof import('./ClipFetch')>()
  return { ...real, ClipFetch: { ...real.ClipFetch, resolve: (...a: unknown[]) => resolveHook(...a) } }
})
let resolveHook: (...a: unknown[]) => Promise<unknown> = async () => null

const channel = (family: string, archive = true) => ({ family, name: family, archive }) as unknown as LiveChannel
const goal = new Moment(MomentKind.GOAL, "23'", 'Bakker', true, 1_000_000)
const match = (versions: Array<{ guess: boolean; channel: LiveChannel }>) =>
  ({
    event: { id: 'e1', title: 'Heracles - Ajax', state: EventState.LIVE, moments: [goal], home: { shortName: 'Heracles', score: 1 }, away: { shortName: 'Ajax', score: 0 } },
    versions,
  }) as never

const holder: Replays.Holder = { hold: () => calls.push('hold'), release: () => calls.push('release'), forget: () => calls.push('forget') }

async function container(m: unknown, opts: { sources?: unknown[]; ready?: number } = {}) {
  const { App } = await import('../App')
  App.container = {
    scope: new Scope(),
    http: {},
    sport: { today: async () => [m], timeOf: async () => 1_000_000 },
    liveSession: {
      clipReadyAt: () => Date.now() - 1,
      clipSources: async () => opts.sources ?? [{ copy: 1, url: 'http://p/1', from: 5_000, to: 50_000 }],
    },
  } as never
}

beforeEach(() => {
  calls.length = 0
  resolveHook = async () => null
  Replays.holder = holder
})
afterEach(() => {
  Replays.cancel()
  Replays.holder = null
})

const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0))
}

describe('Replays', () => {
  it('finds the moment again, also when the minute changed, and takes the channel that surely shows the match', async () => {
    await container(match([{ guess: true, channel: channel('g') }, { guess: false, channel: channel('a') }]))
    const { App } = await import('../App')
    const f = await Replays.find(App.container, 'e1', 'GOAL|23\'+2\'|Bakker', null)
    expect(f).toBeInstanceOf(Replays.Found.Moment)
    expect((f as Replays.Found.Moment).mm.channel.family).toBe('a')
    expect(Replays.label((f as Replays.Found.Moment).mm)).toBe('⚽ 23\' Bakker · Heracles 1–0 Ajax')
    // The channel the viewer is on wins when it shows the match too.
    const own = await Replays.find(App.container, 'e1', "GOAL|23'|Bakker", channel('a'))
    expect((own as Replays.Found.Moment).mm.channel.family).toBe('a')
  })

  it('says unsure when only guesses show the match, gone when the match or goal is not on the scoreboard', async () => {
    await container(match([{ guess: true, channel: channel('g') }]))
    const { App } = await import('../App')
    const u = await Replays.find(App.container, 'e1', "GOAL|23'|Bakker", null)
    expect(u).toBeInstanceOf(Replays.Found.Unsure)
    expect((u as Replays.Found.Unsure).title).toBe('Heracles - Ajax')
    expect(await Replays.find(App.container, 'other', "GOAL|23'|Bakker", null)).toBe(Replays.Found.Gone)
    expect(await Replays.find(App.container, 'e1', "RED|10'|Someone Else", null)).toBe(Replays.Found.Gone)
  })

  it('holds the screen stream, resolves, lets the stream go and opens the clip', async () => {
    await container(match([{ guess: false, channel: channel('a') }]))
    resolveHook = async () => {
      calls.push('resolve')
      return { url: 'http://p/1', from: 2_000, to: 52_000 }
    }
    const seen: Array<string | undefined> = []
    Replays.state.subscribe((f) => seen.push(f?.label))
    Replays.start('e1', "GOAL|23'|Bakker", null)
    await settle()
    expect(calls).toEqual(['hold', 'resolve', 'forget', 'start {"file":"http://p/1","label":"⚽ 23\' Bakker · Heracles 1–0 Ajax","fromMs":2000,"toMs":52000}'])
    expect(Replays.state.value).toBeNull()
    expect(seen[0]).toBe('Fetching …')
  })

  it('gives the stream back and says so when the provider has nothing', async () => {
    await container(match([{ guess: false, channel: channel('a') }]))
    Replays.start('e1', "GOAL|23'|Bakker", null)
    await settle()
    expect(calls).toEqual(['hold', 'release'])
    expect(Replays.state.value?.failed).toBe(true)
    expect(Replays.state.value?.label).toBe('This moment can\'t be fetched')
  })

  it('gives the stream back when Back cancels while it looks', async () => {
    await container(match([{ guess: false, channel: channel('a') }]))
    // A request tied to the scope ends with Cancelled when the scope is cancelled (kit/http).
    resolveHook = (...a) => new Promise((_, reject) => (a[4] as Scope).invokeOnCancel(() => reject(new Cancelled())))
    Replays.start('e1', "GOAL|23'|Bakker", null)
    await settle()
    expect(calls).toEqual(['hold'])
    Replays.cancel()
    await settle()
    expect(calls).toEqual(['hold', 'release'])
    expect(Replays.state.value).toBeNull()
  })

  it('does not touch the stream when no source has catch-up', async () => {
    await container(match([{ guess: false, channel: channel('a') }]), { sources: [] })
    Replays.start('e1', "GOAL|23'|Bakker", null)
    await settle()
    expect(calls).toEqual([])
    expect(Replays.state.value?.failed).toBe(true)
  })
})
