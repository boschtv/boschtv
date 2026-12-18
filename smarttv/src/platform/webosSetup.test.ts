import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import net from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Source } from '../data/xtream/Xtream'
import { esc, SetupServer } from '../setup/SetupServer'
import { Texts, t } from '../ui/Texts'
import type { PhoneSetup } from './Platform'
import { createPhoneSetup, pickAddress, type LunaBridge, type WebosEnv } from './webos'

// The phone setup on LG, as far as this laptop can prove it: the service code (platforms/webos/service)
// runs here under plain Node.js with a stand-in for webOS's `webos-service` module; the page side
// (createPhoneSetup) talks to it through a stand-in for PalmServiceBridge that delivers Luna calls to the
// service's handlers; the phone is `curl` and plain sockets on this machine. What only a TV can show:
// that the TV runs the service at all, lets it listen on the home network, and keeps it alive.
const require_ = createRequire(import.meta.url)
const service = require_('../../platforms/webos/service/service.js') as {
  register(s: { register(name: string, fn: (m: Msg) => void): void }): void
}
const setupJs = require_('../../platforms/webos/service/setup.js') as {
  addresses(i: Record<string, Array<{ address: string; family: string | number; internal: boolean }>>): string[]
  isSiteLocal(ip: string): boolean
  timeouts: { read: number; answer: number }
}

interface Msg {
  payload: Record<string, unknown>
  isSubscription: boolean
  respond(a: Record<string, unknown>): void
  on(event: string, f: () => void): void
}

/** One running "service" with its handlers, and a bridge factory that calls it like Luna does. */
function luna(network: object | null = { wired: { state: 'disconnected' }, wifi: { state: 'connected', ipAddress: '127.0.0.1' } }) {
  const handlers: Record<string, (m: Msg) => void> = {}
  service.register({ register: (name, fn) => void (handlers[name] = fn) })
  const calls: string[] = []
  function newBridge(): LunaBridge {
    const cancels: Array<() => void> = []
    let cancelled = false
    const bridge: LunaBridge = {
      onservicecallback: null,
      call(uri, json) {
        calls.push(uri)
        const payload = JSON.parse(json) as Record<string, unknown>
        const deliver = (a: object) => setTimeout(() => !cancelled && bridge.onservicecallback?.(JSON.stringify(a)), 0)
        if (uri === 'luna://com.webos.service.connectionmanager/getStatus') {
          return deliver(network ? { returnValue: true, ...network } : { returnValue: false, errorText: 'denied' })
        }
        const name = uri.replace('luna://nl.boschtv.tv.relay/', '')
        handlers[name]!({ payload, isSubscription: payload.subscribe === true, respond: deliver, on: (_e, f) => cancels.push(f) })
      },
      cancel() {
        if (cancelled) return
        cancelled = true
        cancels.forEach((f) => f())
      },
    }
    return bridge
  }
  let n = 0
  const env = { newBridge, token: () => 'tokentokentoken' + n++ + 'abc' } as unknown as WebosEnv
  return { handlers, env, calls }
}

function curl(args: string[]): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile('curl', ['-s', '-m', '10', ...args], (error, stdout) => resolve({ code: error ? Number((error as { code?: number }).code ?? 1) : 0, out: stdout }))
  })
}

const settle = (ms = 50) => new Promise((r) => setTimeout(r, ms))

let phone: PhoneSetup
let sent: Source[]
let address: string | null

beforeEach(async () => {
  Texts.init('en')
  sent = []
  phone = createPhoneSetup(luna().env)
  const server = SetupServer.iptv((s) => sent.push(s))
  // Port 0: a free port, so the test never meets another program on 8765.
  address = await phone.start(0, (r) => server.handle(r))
})

afterEach(async () => {
  phone.stop()
  await settle()
  setupJs.timeouts.read = 8000
  setupJs.timeouts.answer = 8000
})

describe('LG phone setup, end to end on this laptop', () => {
  it('gives the address the network reports, with the port it listens on', () => {
    expect(address).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
  })

  it('serves the page to a phone (curl GET)', async () => {
    const r = await curl(['-i', address + '/'])
    expect(r.out).toContain('HTTP/1.1 200 OK')
    expect(r.out.toLowerCase()).toContain('content-type: text/html; charset=utf-8')
    expect(r.out).toContain('<form method="post" action="/">')
  })

  it('takes the login a phone sends (curl POST, form-encoded) and says it was sent', async () => {
    const r = await curl([address + '/', '--data-urlencode', 'link=', '--data-urlencode', 'host=http://demo.example:8189', '--data-urlencode', 'user=demo', '--data-urlencode', 'pass=s3cret&more'])
    expect(r.out).toContain(esc(t('setup_sent')))
    expect(sent).toHaveLength(1)
    expect(sent[0]!.host).toBe('http://demo.example:8189')
    expect(sent[0]!.password).toBe('s3cret&more')
  })

  it('answers two phones at once', async () => {
    const [a, b] = await Promise.all([
      curl([address + '/', '--data-urlencode', 'host=http://a.example', '--data-urlencode', 'user=a', '--data-urlencode', 'pass=a']),
      curl([address + '/', '--data-urlencode', 'host=http://b.example', '--data-urlencode', 'user=b', '--data-urlencode', 'pass=b']),
    ])
    expect(a.out).toContain('<form')
    expect(b.out).toContain('<form')
    expect(sent.map((s) => s.username).sort()).toEqual(['a', 'b'])
  })

  it('closes rubbish without an answer and keeps serving', async () => {
    const port = Number(address!.split(':')[2])
    const answer = await new Promise<string>((resolve) => {
      const s = net.connect(port, '127.0.0.1', () => s.write('\x00\x01 not http at all\r\n\r\n'))
      let got = ''
      s.on('data', (d) => (got += d.toString()))
      s.on('close', () => resolve(got))
      s.on('error', () => resolve(got))
    })
    expect(answer).not.toContain('<form')
    expect((await curl([address + '/'])).out).toContain('<form')
  })

  it('closes a form URLDecoder cannot read, as Android does', async () => {
    const r = await curl([address + '/', '--data-binary', 'host=%zz'])
    expect(r.out).toBe('')
    expect(sent).toHaveLength(0)
  })

  it('reads at most 16 384 bytes of a body', async () => {
    const big = 'host=http%3A%2F%2Fa.example&user=u&pass=' + 'x'.repeat(40000)
    const r = await curl([address + '/', '--data-binary', big])
    expect(r.out).toContain('<form')
    expect(sent[0]!.password.length).toBe(16384 - 'host=http%3A%2F%2Fa.example&user=u&pass='.length)
  })

  it('stops listening when the screen stops it', async () => {
    phone.stop()
    await settle(100)
    const r = await curl([address + '/'])
    expect(r.code).toBe(7) // curl: could not connect
  })
})

describe('LG phone setup, the hard cases', () => {
  it('gives no address when the port is taken', async () => {
    const taken = net.createServer()
    await new Promise<void>((r) => taken.listen(0, '0.0.0.0', r))
    const port = (taken.address() as net.AddressInfo).port
    const other = createPhoneSetup(luna().env)
    expect(await other.start(port, () => null)).toBeNull()
    other.stop()
    await new Promise((r) => taken.close(r))
  })

  it('falls back to the service\'s own list when the network call is refused', async () => {
    const l = luna(null)
    const other = createPhoneSetup(l.env)
    const a = await other.start(0, () => null)
    other.stop()
    // This laptop may or may not have a home-network address; either way it is not the network call's.
    if (a !== null) expect(setupJs.isSiteLocal(a.slice(7).split(':')[0]!)).toBe(true)
  })

  it('closes the connection when the page breaks on a request', async () => {
    const broken = createPhoneSetup(luna().env)
    const a = await broken.start(0, () => {
      throw new Error('broken page')
    })
    expect((await curl([a + '/'])).out).toBe('')
    broken.stop()
  })

  it('answers 503 when the page does not answer in time (8 s; shortened here)', async () => {
    setupJs.timeouts.answer = 200
    const l = luna()
    const answers: Array<Record<string, unknown>> = []
    let cancel = () => {}
    // A page that holds the call but never says setupReply.
    l.handlers.setup!({ payload: { token: 'abcdefghijklmnop1234', port: 0 }, isSubscription: true, respond: (a) => answers.push(a), on: (_e, f) => (cancel = f) })
    await settle(100)
    const port = answers[0]!.port as number
    const r = await curl(['-o', '/dev/null', '-w', '%{http_code}', `http://127.0.0.1:${port}/`])
    expect(r.out).toBe('503')
    expect(answers.some((a) => a.request !== undefined)).toBe(true)
    cancel()
  })

  it('closes a phone that sends its body too slowly (8 s on Android; shortened here)', async () => {
    setupJs.timeouts.read = 200
    const port = Number(address!.split(':')[2])
    const closed = await new Promise<boolean>((resolve) => {
      const s = net.connect(port, '127.0.0.1', () => s.write('POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n\r\nhost='))
      s.on('close', () => resolve(true))
      s.on('error', () => resolve(true))
      setTimeout(() => resolve(false), 3000)
    })
    expect(closed).toBe(true)
  })

  it('refuses a bad token, a call that is not a subscription, a bad port, and a reply from another caller', async () => {
    const l = luna()
    const answers: Array<Record<string, unknown>> = []
    const msg = (payload: Record<string, unknown>, isSubscription = true): Msg => ({ payload, isSubscription, respond: (a) => answers.push(a), on: () => {} })
    l.handlers.setup!(msg({ token: 'short' }))
    l.handlers.setup!(msg({ token: 'abcdefghijklmnop1234' }, false))
    l.handlers.setup!(msg({ token: 'abcdefghijklmnop1234', port: 70000 }))
    l.handlers.setupReply!(msg({ token: 'someoneelse12345678', id: '1', answer: null }, false))
    expect(answers.map((a) => a.returnValue)).toEqual([false, false, false, false])
  })
})

describe('which address to show', () => {
  it('prefers the cable, then Wi-Fi, then the service\'s list', () => {
    const both = { wired: { state: 'connected', ipAddress: '192.168.1.10' }, wifi: { state: 'connected', ipAddress: '192.168.1.20' } }
    expect(pickAddress(both, ['10.0.0.1'])).toBe('192.168.1.10')
    expect(pickAddress({ wired: { state: 'disconnected' }, wifi: both.wifi }, [])).toBe('192.168.1.20')
    expect(pickAddress(null, ['10.0.0.1'])).toBe('10.0.0.1')
    expect(pickAddress({}, [])).toBeNull()
  })

  it('the service lists site-local IPv4 addresses only, the cable first', () => {
    expect(
      setupJs.addresses({
        lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
        wlan0: [{ address: '192.168.1.20', family: 'IPv4', internal: false }, { address: 'fe80::1', family: 'IPv6', internal: false }],
        eth0: [{ address: '192.168.1.10', family: 4, internal: false }],
        tun0: [{ address: '8.8.8.8', family: 'IPv4', internal: false }],
      }),
    ).toEqual(['192.168.1.10', '192.168.1.20'])
    expect(['10.1.2.3', '172.16.0.1', '172.31.9.9', '192.168.0.1'].every(setupJs.isSiteLocal)).toBe(true)
    expect(['172.32.0.1', '11.0.0.1', '192.169.0.1', 'x'].some(setupJs.isSiteLocal)).toBe(false)
  })
})

describe('the service code', () => {
  it('is plain ES5, which Node.js 0.12 on webOS 4 TVs can read', async () => {
    // acorn comes with the build tools; a trailing comma in a call (ES2017) once slipped into relay.js.
    const acorn = require_('acorn') as { parse(code: string, o: { ecmaVersion: number }): unknown }
    const fs = require_('node:fs') as typeof import('node:fs')
    for (const f of ['setup.js', 'service.js', 'relay.js']) {
      const code = fs.readFileSync(new URL('../../platforms/webos/service/' + f, import.meta.url), 'utf8')
      expect(() => acorn.parse(code, { ecmaVersion: 5 }), f).not.toThrow()
    }
  })
})
