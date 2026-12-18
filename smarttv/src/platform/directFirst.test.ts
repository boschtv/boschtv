import { describe, expect, it, vi } from 'vitest'
import { directFirst, originOf } from './directFirst'

const ok = (text: string, status = 200) => new Response(text, { status })

describe('directFirst', () => {
  it('uses the direct answer when it works and never goes around', async () => {
    const around = vi.fn()
    const f = directFirst({ direct: async () => ok('direct'), around, online: () => true })
    expect(await (await f('http://p.example/a')).text()).toBe('direct')
    expect(around).not.toHaveBeenCalled()
  })

  it('goes around when a direct call is blocked, and remembers the host', async () => {
    const direct = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    const around = vi.fn(async () => ok('around'))
    const f = directFirst({ direct, around, online: () => true })
    expect(await (await f('http://p.example/a')).text()).toBe('around')
    expect(await (await f('http://p.example/b?x=1')).text()).toBe('around')
    expect(direct).toHaveBeenCalledTimes(1)
    // Another host is asked directly again.
    await f('http://other.example/a')
    expect(direct).toHaveBeenCalledTimes(2)
  })

  it('does not go around when the TV is offline', async () => {
    const around = vi.fn(async () => ok('around'))
    const f = directFirst({
      direct: async () => {
        throw new TypeError('Failed to fetch')
      },
      around,
      online: () => false,
    })
    await expect(f('http://p.example/a')).rejects.toBeInstanceOf(TypeError)
    expect(around).not.toHaveBeenCalled()
  })

  it('does not go around for a cancelled call or an answer with a status', async () => {
    const around = vi.fn(async () => ok('around'))
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' })
    const f = directFirst({
      direct: async () => {
        throw abort
      },
      around,
      online: () => true,
    })
    await expect(f('http://p.example/a')).rejects.toBe(abort)
    const g = directFirst({ direct: async () => ok('no', 404), around, online: () => true })
    expect((await g('http://p.example/a')).status).toBe(404)
    expect(around).not.toHaveBeenCalled()
  })

  it('throws the direct error when the way around fails too, and tries again next time', async () => {
    const blockedError = new TypeError('Failed to fetch')
    const around = vi.fn(async () => {
      throw new Error('no relay')
    })
    const f = directFirst({
      direct: async () => {
        throw blockedError
      },
      around,
      online: () => true,
    })
    await expect(f('http://p.example/a')).rejects.toBe(blockedError)
    await expect(f('http://p.example/a')).rejects.toBe(blockedError)
    expect(around).toHaveBeenCalledTimes(2)
  })

  it('does not remember a host when the relay says the host did not answer (502)', async () => {
    const direct = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    const f = directFirst({ direct, around: async () => ok('down', 502), online: () => true })
    await f('http://p.example/a')
    await f('http://p.example/a')
    expect(direct).toHaveBeenCalledTimes(2)
  })

  it('gives a failed call, not an answer, when the relay says it could not reach the host', async () => {
    const blockedError = new TypeError('Failed to fetch')
    const direct = vi.fn(async () => {
      throw blockedError
    })
    const down = () => new Response('connect ECONNREFUSED', { status: 502, headers: { 'x-relay-error': '1' } })
    const f = directFirst({ direct, around: async () => down(), online: () => true })
    await expect(f('http://p.example/a')).rejects.toBe(blockedError)
    // Not remembered as blocked: the next call asks directly again.
    await expect(f('http://p.example/a')).rejects.toBe(blockedError)
    expect(direct).toHaveBeenCalledTimes(2)
  })

  it('does the same for a host that is known to need the way around', async () => {
    let up = true
    const around = vi.fn(async () => (up ? ok('around') : new Response('down', { status: 502, headers: { 'x-relay-error': '1' } })))
    const f = directFirst({
      direct: async () => {
        throw new TypeError('Failed to fetch')
      },
      around,
      online: () => true,
    })
    expect(await (await f('http://p.example/a')).text()).toBe('around')
    up = false
    await expect(f('http://p.example/a')).rejects.toBeInstanceOf(TypeError)
    // A 502 of the provider's own (no mark) is still an answer.
    const g = directFirst({
      direct: async () => {
        throw new TypeError('Failed to fetch')
      },
      around: async () => ok('bad gateway', 502),
      online: () => true,
    })
    expect((await g('http://q.example/a')).status).toBe(502)
  })

  it('skips the way around for calls it cannot carry', async () => {
    const around = vi.fn(async () => ok('around'))
    const f = directFirst({
      direct: async () => {
        throw new TypeError('Failed to fetch')
      },
      around,
      online: () => true,
      canGoAround: (_a, init) => (init?.method ?? 'GET') === 'GET',
    })
    await expect(f('http://p.example/a', { method: 'POST' })).rejects.toBeInstanceOf(TypeError)
    expect(around).not.toHaveBeenCalled()
  })

  it('reads the origin', () => {
    expect(originOf('HTTP://Host.example:8080/a?b#c')).toBe('http://host.example:8080')
    expect(originOf('data:text/plain,hi')).toBe('')
  })
})
