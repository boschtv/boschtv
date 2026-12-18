// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Http, HttpError, NetworkError, TimeoutError, formBody, withQuery } from './http'
import { Cancelled, Scope } from './scope'

let server: Server
let base = ''
const seen: Array<{ method: string; url: string; body: string; type: string }> = []
let flaky = 0

function cors(res: ServerResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', '*')
}

beforeAll(async () => {
  server = createServer((req, res) => {
    cors(res)
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      seen.push({ method: req.method ?? '', url: req.url ?? '', body, type: String(req.headers['content-type'] ?? '') })
      const url = req.url ?? ''
      if (url.startsWith('/json')) {
        res.setHeader('Content-Type', 'application/json')
        res.end('{"a":1}')
      } else if (url.startsWith('/empty')) {
        res.end('')
      } else if (url.startsWith('/missing')) {
        res.writeHead(404)
        res.end('nothing here')
      } else if (url.startsWith('/huge-error')) {
        res.writeHead(500)
        res.end('x'.repeat(100000))
      } else if (url.startsWith('/split')) {
        // "é" and an emoji, cut in the middle of their bytes.
        const bytes = Buffer.from('aé😀z', 'utf8')
        res.write(bytes.subarray(0, 2))
        setTimeout(() => {
          res.write(bytes.subarray(2, 5))
          setTimeout(() => res.end(bytes.subarray(5)), 5)
        }, 5)
      } else if (url.startsWith('/redirect')) {
        res.writeHead(302, { Location: '/json?moved=1' })
        res.end()
      } else if (url.startsWith('/slow')) {
        // Never answers.
      } else if (url.startsWith('/stall')) {
        res.write('start')
        // Then nothing.
      } else if (url.startsWith('/drop-once')) {
        if (flaky++ === 0) req.socket.destroy()
        else res.end('second time')
      } else if (url.startsWith('/echo')) {
        res.end(body)
      } else {
        res.end('ok')
      }
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
})

afterAll(() => {
  server.closeAllConnections()
  server.close()
})

const identity = (u: string) => u

for (const transport of ['fetch', 'xhr'] as const) {
  describe('Http over ' + transport, () => {
    const http = new Http({ transport, rewrite: identity, timeoutMs: 2000 })

    it('reads text and json', async () => {
      expect(await http.text(base + '/plain')).toBe('ok')
      expect(await http.json(base + '/json')).toEqual({ a: 1 })
      expect(await http.json(base + '/empty')).toBeNull()
    })

    it('throws HttpError with the status and the start of the body', async () => {
      const e = await http.text(base + '/missing').catch((x) => x)
      expect(e).toBeInstanceOf(HttpError)
      expect((e as HttpError).status).toBe(404)
      expect((e as HttpError).body).toBe('nothing here')
      const big = await http.text(base + '/huge-error').catch((x) => x)
      expect((big as HttpError).status).toBe(500)
      expect((big as HttpError).body.length).toBe(2000)
    })

    it('posts a form and JSON', async () => {
      const f = await http.post(base + '/echo', { body: formBody({ a: 'x y', b: 2 }) })
      expect(await f.text()).toBe('a=x%20y&b=2')
      expect(seen[seen.length - 1].type).toBe('application/x-www-form-urlencoded')
      const j = await http.post(base + '/echo', { json: { k: [1] } })
      expect(await j.text()).toBe('{"k":[1]}')
      expect(seen[seen.length - 1].type).toBe('application/json')
    })

    // jsdom's own XMLHttpRequest decodes every piece alone; a real browser keeps the characters whole.
    it.skipIf(transport === 'xhr')('keeps multi-byte characters whole across pieces', async () => {
      let all = ''
      await http.stream(base + '/split', (s) => {
        all += s
      })
      expect(all).toBe('aé😀z')
    })

    it('waits for a slow reader (the next piece is read after onChunk is done)', async () => {
      const order: string[] = []
      await http.stream(base + '/split', async () => {
        order.push('in')
        await new Promise((r) => setTimeout(r, 15))
        order.push('out')
      })
      expect(order.length % 2).toBe(0)
      order.forEach((x, i) => expect(x).toBe(i % 2 === 0 ? 'in' : 'out'))
    })

    it('times out when nothing arrives', async () => {
      const fast = http.withTimeout(150)
      await expect(fast.text(base + '/slow')).rejects.toBeInstanceOf(TimeoutError)
    })

    it('times out in the middle of a body that stops coming', async () => {
      const fast = http.withTimeout(150)
      const got: string[] = []
      const e = await fast.stream(base + '/stall', (s) => void got.push(s)).catch((x) => x)
      expect(e).toBeInstanceOf(TimeoutError)
      expect(got.join('')).toBe('start')
    })

    it('stops when its scope is cancelled', async () => {
      const scope = new Scope()
      const p = http.text(base + '/slow', { scope })
      setTimeout(() => scope.cancel(), 30)
      await expect(p).rejects.toBeInstanceOf(Cancelled)
      await expect(http.text(base + '/plain', { scope })).rejects.toBeInstanceOf(Cancelled)
    })

    it('stops a body being read when the scope is cancelled', async () => {
      const scope = new Scope()
      const p = http.stream(base + '/stall', () => void setTimeout(() => scope.cancel(), 20), { scope })
      await expect(p).rejects.toBeInstanceOf(Cancelled)
    })

    it('tries a stale connection once more, silently, and a status never', async () => {
      flaky = 0
      expect(await http.text(base + '/drop-once')).toBe('second time')
      flaky = 0
      const n = seen.length
      await expect(http.text(base + '/drop-once', { retry: false })).rejects.toBeInstanceOf(NetworkError)
      expect(flaky).toBe(1) // asked once, and not again
      expect(seen.length).toBe(n + 1)
      const before = seen.length
      await http.text(base + '/missing').catch(() => {})
      expect(seen.length - before).toBe(1)
    })

    it('reports a closed port as NetworkError', async () => {
      await expect(http.text('http://127.0.0.1:1/x', { retry: false })).rejects.toBeInstanceOf(NetworkError)
    })
  })
}

describe('Http without AbortController (Chromium before 66)', () => {
  it('drops a late answer instead of aborting', async () => {
    const cancelled = vi.fn()
    // An answer that comes after 300 ms, whatever happened to the request meanwhile.
    vi.stubGlobal('fetch', () => new Promise((r) => setTimeout(() => r({ status: 200, headers: { get: () => null }, body: { cancel: cancelled } }), 300)))
    vi.stubGlobal('AbortController', undefined)
    try {
      const http = new Http({ transport: 'fetch', rewrite: identity, timeoutMs: 100 })
      await expect(http.text('http://x/a')).rejects.toBeInstanceOf(TimeoutError)
      const scope = new Scope()
      const p = http.text('http://x/b', { scope })
      setTimeout(() => scope.cancel(), 20)
      await expect(p).rejects.toBeInstanceOf(Cancelled)
      await new Promise((r) => setTimeout(r, 400))
      expect(cancelled).toHaveBeenCalledTimes(2) // both late answers were thrown away
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

for (const transport of ['fetch', 'xhr'] as const) {
  describe('Http answer address over ' + transport, () => {
    const http = new Http({ transport, rewrite: identity, timeoutMs: 2000 })

    it('is the address asked when nothing redirected', async () => {
      const r = await http.get(base + '/json')
      expect(r.address).toBe(base + '/json')
      r.close()
    })

    it('is the address the answer came from after a redirect', async () => {
      const r = await http.get(base + '/redirect')
      expect(r.url).toBe(base + '/redirect')
      expect(r.address).toBe(base + '/json?moved=1')
      expect(await r.text()).toBe('{"a":1}')
    })
  })
}

describe('Http answer address through the development proxy', () => {
  it('reads the real address out of the proxy address a redirect ended at', async () => {
    vi.stubGlobal('fetch', async () => {
      const r = new Response('x')
      Object.defineProperty(r, 'url', { value: 'http://localhost:5184/__proxy?url=' + encodeURIComponent('http://other.example/c/list.m3u8?t=1') })
      return r
    })
    try {
      const r = await new Http({ transport: 'fetch' }).get('http://provider.example/list.m3u8')
      expect(r.url).toBe('http://provider.example/list.m3u8')
      expect(r.address).toBe('http://other.example/c/list.m3u8?t=1')
      r.close()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('falls back to the address asked when the engine says none', async () => {
    vi.stubGlobal('fetch', async () => new Response('x'))
    try {
      const r = await new Http({ transport: 'fetch' }).get('http://provider.example/a')
      expect(r.address).toBe('http://provider.example/a')
      r.close()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('Http addresses', () => {
  it('goes through platform.url by default (the development proxy for plain HTTP)', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', async (u: string) => {
      calls.push(u)
      return new Response('x')
    })
    await new Http({ transport: 'fetch' }).text('http://provider.example/player_api.php?a=1')
    expect(calls[0]).toBe('/__proxy?url=' + encodeURIComponent('http://provider.example/player_api.php?a=1'))
    await new Http({ transport: 'fetch' }).text('https://api.example/x')
    expect(calls[1]).toBe('https://api.example/x')
    vi.unstubAllGlobals()
  })

  it('builds queries and forms', () => {
    expect(withQuery('http://h/p', { a: 'x y', b: 1, c: null, d: undefined })).toBe('http://h/p?a=x%20y&b=1')
    expect(withQuery('http://h/p?z=1', { a: 'b' })).toBe('http://h/p?z=1&a=b')
    expect(withQuery('http://h/p', {})).toBe('http://h/p')
  })
})
