import { createRequire } from 'node:module'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// The relay runs inside the app on the TV (platforms/webos/service). Here it is started for real on this
// machine, with a small server standing in for the provider.
const require_ = createRequire(import.meta.url)
const relay = require_('../../platforms/webos/service/relay.js') as {
  start(token: string, done: (e: Error | null, port?: number, server?: http.Server & { setToken(t: string): void }) => void, allowLocal?: boolean): void
  isLocalHost(h: string): boolean
}
const service = require_('../../platforms/webos/service/service.js') as {
  setup(s: { register(name: string, fn: (m: unknown) => void): void }): void
}

const TOKEN = 'abcdefghijklmnop1234'
let provider: http.Server
let providerPort = 0
let relayServer: http.Server & { setToken(t: string): void }
let relayPort = 0
let seenHeaders: http.IncomingHttpHeaders = {}

beforeEach(async () => {
  provider = http.createServer((req, res) => {
    seenHeaders = req.headers
    if (req.url === '/redirect') {
      res.writeHead(302, { location: '/data' })
      return res.end()
    }
    if (req.url === '/cut') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.write('[{"a":1},')
      setTimeout(() => res.destroy(), 20)
      return
    }
    if (req.url === '/data' && req.headers.range) {
      res.writeHead(206, { 'content-range': 'bytes 0-3/10', 'content-type': 'video/mp4' })
      return res.end('0123')
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end('{"ok":true}')
  })
  await new Promise<void>((r) => provider.listen(0, '127.0.0.1', r))
  providerPort = (provider.address() as AddressInfo).port
  await new Promise<void>((resolve, reject) =>
    relay.start(TOKEN, (e, port, server) => {
      if (e) return reject(e)
      relayPort = port!
      relayServer = server!
      resolve()
    }, true),
  )
})

afterEach(async () => {
  await new Promise((r) => relayServer.close(r))
  await new Promise((r) => provider.close(r))
})

const target = (path: string) => `http://127.0.0.1:${providerPort}${path}`
const viaRelay = (address: string, token = TOKEN) => `http://127.0.0.1:${relayPort}/${token}/?url=${encodeURIComponent(address)}`

describe('webOS relay', () => {
  it('passes an answer on with CORS headers', async () => {
    const r = await fetch(viaRelay(target('/api')))
    expect(r.status).toBe(200)
    expect(r.headers.get('access-control-allow-origin')).toBe('*')
    expect(await r.json()).toEqual({ ok: true })
  })

  it('refuses an address without the right token', async () => {
    expect((await fetch(viaRelay(target('/api'), 'wrongwrongwrongwrong'))).status).toBe(403)
    expect((await fetch(`http://127.0.0.1:${relayPort}/?url=${encodeURIComponent(target('/api'))}`)).status).toBe(403)
  })

  it('takes a new token after a restart of the app', async () => {
    relayServer.setToken('newtokennewtokennew1')
    expect((await fetch(viaRelay(target('/api')))).status).toBe(403)
    expect((await fetch(viaRelay(target('/api'), 'newtokennewtokennew1'))).status).toBe(200)
  })

  it('refuses local addresses (unless a test allows them) and non-http ones', async () => {
    await new Promise<void>((resolve) =>
      relay.start('zzzzzzzzzzzzzzzzzzzz', (_e, port, server) => {
        void fetch(`http://127.0.0.1:${port}/zzzzzzzzzzzzzzzzzzzz/?url=${encodeURIComponent(target('/api'))}`).then((r) => {
          expect(r.status).toBe(400)
          server!.close(() => resolve())
        })
      }),
    )
    expect((await fetch(viaRelay('file:///etc/passwd'))).status).toBe(400)
    expect(relay.isLocalHost('localhost')).toBe(true)
    expect(relay.isLocalHost('192.168.1.5')).toBe(false)
  })

  it('answers a preflight', async () => {
    const r = await fetch(viaRelay(target('/api')), { method: 'OPTIONS' })
    expect(r.status).toBe(204)
    expect(r.headers.get('access-control-allow-methods')).toContain('GET')
  })

  it('passes Range on and the partial answer back', async () => {
    const r = await fetch(viaRelay(target('/data')), { headers: { Range: 'bytes=0-3' } })
    expect(seenHeaders.range).toBe('bytes=0-3')
    expect(r.status).toBe(206)
    expect(r.headers.get('content-range')).toBe('bytes 0-3/10')
    expect(await r.text()).toBe('0123')
  })

  it('keeps a redirect inside the relay', async () => {
    const r = await fetch(viaRelay(target('/redirect')))
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ok: true })
  })

  it('hangs up when the provider hangs up halfway', async () => {
    const r = await fetch(viaRelay(target('/cut')))
    expect(r.status).toBe(200)
    await expect(r.text()).rejects.toThrow()
  })

  it('answers 502 with its own mark when the provider is not there', async () => {
    const r = await fetch(viaRelay('http://127.0.0.1:1/x'))
    expect(r.status).toBe(502)
    expect(r.headers.get('x-relay-error')).toBe('1')
    // A page may only read a header the answer names: an old TV does not know `*` there.
    expect(r.headers.get('access-control-expose-headers')).toContain('x-relay-error')
    expect(r.headers.get('access-control-expose-headers')).toContain('content-range')
  })

  it('does not mark an answer of the provider itself', async () => {
    const r = await fetch(viaRelay(target('/api')))
    expect(r.headers.get('x-relay-error')).toBe(null)
  })
})

describe('webOS service', () => {
  type Msg = { payload: { token?: string }; isSubscription: boolean; respond: (a: Record<string, unknown>) => void; on?: (e: string, f: () => void) => void }
  function register() {
    let handler!: (m: Msg) => void
    service.setup({ register: (n, fn) => void (n === 'start' && (handler = fn as (m: Msg) => void)) })
    return handler
  }
  function message(token: string | undefined, isSubscription: boolean) {
    const answers: Array<Record<string, unknown>> = []
    const cancels: Array<() => void> = []
    const m: Msg = { payload: { token }, isSubscription, respond: (a) => answers.push(a), on: (_e, f) => cancels.push(f) }
    return { m, answers, cancels }
  }
  const settle = () => new Promise((r) => setTimeout(r, 50))

  it('refuses a short token and a call that is not a subscription', () => {
    const start = register()
    const a = message('short', true)
    start(a.m)
    expect(a.answers[0]!.returnValue).toBe(false)
    const b = message('abcdefghijklmnop1234', false)
    start(b.m)
    expect(b.answers[0]!.returnValue).toBe(false)
  })

  it('starts the relay, and closes it when the last listener is gone', async () => {
    const start = register()
    const a = message('abcdefghijklmnop1234', true)
    start(a.m)
    await settle()
    const port = a.answers[0]!.port as number
    expect(a.answers[0]!.returnValue).toBe(true)
    expect((await fetch(`http://127.0.0.1:${port}/x/`)).status).toBe(403)
    a.cancels[0]!()
    await settle()
    await expect(fetch(`http://127.0.0.1:${port}/x/`)).rejects.toBeInstanceOf(TypeError)
  })
})
