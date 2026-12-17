import { describe, expect, it, vi } from 'vitest'
import { Key } from '../kit/keys'
import { createWebos, WEBOS_KEYS, type LunaBridge, type WebosEnv } from './webos'

class FakeBridge implements LunaBridge {
  onservicecallback: ((json: string) => void) | null = null
  calls: Array<{ uri: string; params: Record<string, unknown> }> = []
  cancelled = false
  constructor(private answer: string | null) {}
  call(uri: string, json: string): void {
    this.calls.push({ uri, params: JSON.parse(json) })
    if (this.answer !== null) setTimeout(() => this.onservicecallback?.(this.answer!), 0)
  }
  cancel(): void {
    this.cancelled = true
  }
}

function fakeEnv(over: Partial<WebosEnv> & { relayAnswer?: string | null; info?: string } = {}) {
  const bridges: FakeBridge[] = []
  const windowListeners = new Map<string, Array<() => void>>()
  const docListeners = new Map<string, Array<() => void>>()
  const doc = { hidden: false }
  const system = { deviceInfo: over.info, activate: vi.fn(), platformBack: vi.fn() }
  const add = (m: Map<string, Array<() => void>>) => (type: string, fn: () => void) => {
    m.set(type, [...(m.get(type) ?? []), fn])
  }
  const remove = (m: Map<string, Array<() => void>>) => (type: string, fn: () => void) => {
    m.set(type, (m.get(type) ?? []).filter((x) => x !== fn))
  }
  const env: WebosEnv = {
    system: () => system,
    newBridge: () => {
      const b = new FakeBridge(over.relayAnswer === undefined ? '{"returnValue":true,"subscribed":true,"port":4711}' : over.relayAnswer)
      bridges.push(b)
      return b
    },
    fetch: vi.fn(async () => new Response('direct')),
    online: () => true,
    token: () => 'tok123',
    document: () => ({
      get hidden() {
        return doc.hidden
      },
      addEventListener: add(docListeners),
      removeEventListener: remove(docListeners),
    }),
    window: () => ({ addEventListener: add(windowListeners), removeEventListener: remove(windowListeners), close: vi.fn() }),
    screenWidth: () => 1920,
    ...over,
  } as WebosEnv
  return { env, bridges, system, windowListeners, docListeners, doc }
}

describe('webOS shell', () => {
  it('maps the LG remote on top of the shared keys', () => {
    expect(WEBOS_KEYS[461]).toBe(Key.BACK)
    expect(WEBOS_KEYS[427]).toBe(Key.CHANNEL_UP)
  })

  it('passes stream addresses on unchanged', () => {
    const { env } = fakeEnv()
    expect(createWebos(env).url('http://p.example/live/1.ts')).toBe('http://p.example/live/1.ts')
  })

  it('asks the provider directly first', async () => {
    const { env, bridges } = fakeEnv()
    const p = createWebos(env)
    expect(await (await p.fetch('http://p.example/player_api.php')).text()).toBe('direct')
    expect(bridges).toHaveLength(0)
  })

  it('starts the relay once and sends blocked calls through it', async () => {
    const calls: string[] = []
    const { env, bridges } = fakeEnv({
      fetch: vi.fn(async (a: string) => {
        calls.push(a)
        if (a.indexOf('127.0.0.1') < 0) throw new TypeError('Failed to fetch')
        return new Response('via relay')
      }),
    })
    const p = createWebos(env)
    const target = 'http://p.example/player_api.php?username=a&password=b'
    expect(await (await p.fetch(target)).text()).toBe('via relay')
    expect(await (await p.fetch(target)).text()).toBe('via relay')
    expect(bridges).toHaveLength(1)
    expect(bridges[0]!.calls[0]).toEqual({
      uri: 'luna://nl.boschtv.tv.relay/start',
      params: { token: 'tok123', subscribe: true },
    })
    expect(calls[1]).toBe('http://127.0.0.1:4711/tok123/?url=' + encodeURIComponent(target))
    // The second call went straight to the relay: the host is remembered.
    expect(calls.filter((c) => c.indexOf('127.0.0.1') < 0)).toHaveLength(1)
  })

  it('shows the direct error when the relay cannot start', async () => {
    const { env } = fakeEnv({
      relayAnswer: '{"returnValue":false,"errorText":"nope"}',
      fetch: vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    })
    await expect(createWebos(env).fetch('http://p.example/a')).rejects.toBeInstanceOf(TypeError)
  })

  it('does not hang when the service never answers', async () => {
    vi.useFakeTimers()
    try {
      const { env } = fakeEnv({
        relayAnswer: null,
        fetch: vi.fn(async () => {
          throw new TypeError('Failed to fetch')
        }),
      })
      const result = createWebos(env).fetch('http://p.example/a').catch((e) => e)
      await vi.advanceTimersByTimeAsync(9000)
      expect(await result).toBeInstanceOf(TypeError)
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves through webOS own back, and brings itself forward after a relaunch', async () => {
    const { env, system, windowListeners } = fakeEnv()
    const p = createWebos(env)
    await p.init()
    p.exit()
    expect(system.platformBack).toHaveBeenCalled()
    windowListeners.get('webOSRelaunch')![0]!()
    expect(system.activate).toHaveBeenCalled()
  })

  it('reports hide and show, and stops listening', () => {
    const { env, docListeners, doc } = fakeEnv()
    const seen: boolean[] = []
    const stop = createWebos(env).onVisibility((v) => seen.push(v))
    doc.hidden = true
    docListeners.get('visibilitychange')![0]!()
    doc.hidden = false
    docListeners.get('visibilitychange')![0]!()
    expect(seen).toEqual([false, true])
    stop()
    expect(docListeners.get('visibilitychange')).toHaveLength(0)
  })

  it('reads the device', async () => {
    const { env } = fakeEnv({ info: JSON.stringify({ modelName: 'OLED55C1', version: '6.0.0', screenWidth: 3840, hdr: true }) })
    expect(await createWebos(env).device()).toEqual({ model: 'OLED55C1', os: 'webOS 6.0.0', uhd: true, hdr: true })
    const { env: bare } = fakeEnv({ info: 'not json' })
    expect(await createWebos(bare).device()).toEqual({ model: 'LG TV', os: 'webOS', uhd: false, hdr: false })
  })
})
