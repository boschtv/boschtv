import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createSelfUpdate, HOMEBREW_CHANNEL, type LunaBridge, type WebosEnv } from './webos'
import { UpdateRefused } from './Platform'

// The app's own update on LG (platforms/webos/service/update.js): downloaded for real from a small server on
// this machine; the TV's installer (luna-send-pub) is a stand-in that prints what the real one is said to.
const require_ = createRequire(import.meta.url)
const update = require_('../../platforms/webos/service/update.js') as {
  run(url: string, sha: string, say: (s: Record<string, unknown>) => void, opts?: { tmp?: string; spawn?: unknown; allowHttp?: boolean }): void
  installState(a: unknown): string | null
  allowed(a: string): boolean
}

const FILE = Buffer.from('an ipk, more or less '.repeat(5000))
const SHA = createHash('sha256').update(FILE).digest('hex')
let server: http.Server
let base = ''
let tmp = ''

beforeEach(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'boschtv-update-'))
  server = http.createServer((req, res) => {
    if (req.url === '/latest') {
      res.writeHead(302, { location: '/v2/boschtv-lg.ipk' })
      return res.end()
    }
    if (req.url === '/v2/boschtv-lg.ipk') {
      res.writeHead(200, { 'content-length': String(FILE.length) })
      return res.end(FILE)
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
})

afterEach(() => {
  server.close()
})

/** A luna-send-pub that answers with [lines] and remembers how it was called. */
function fakeInstaller(lines: object[], calls: string[][]) {
  return (cmd: string, args: string[]) => {
    calls.push([cmd].concat(args))
    const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter; kill(): void }
    child.stdout = new EventEmitter()
    child.kill = () => {}
    setTimeout(() => child.stdout.emit('data', lines.map((l) => JSON.stringify(l)).join('\n') + '\n'), 5)
    return child
  }
}

function runUpdate(url: string, sha: string, installer: unknown): Promise<Record<string, unknown>[]> {
  return new Promise((resolve) => {
    const said: Record<string, unknown>[] = []
    update.run(url, sha, (s) => {
      said.push(s)
      if (s.failed || s.installed) resolve(said)
    }, { tmp, spawn: installer, allowHttp: true })
  })
}

describe('webOS service: update.js', () => {
  it('downloads through a redirect, checks the sha256 and hands the file to the installer', async () => {
    const calls: string[][] = []
    const said = await runUpdate(base + '/latest', SHA, fakeInstaller([{ returnValue: true, subscribed: true }, { statusValue: 30, details: { packageId: 'nl.boschtv.tv' } }], calls))
    expect(said[said.length - 1]).toEqual({ installed: true })
    expect(said.some((s) => s.installing)).toBe(true)
    expect(said.some((s) => typeof s.progress === 'number')).toBe(true)
    expect(calls[0]![0]).toBe('luna-send-pub')
    expect(calls[0]![1]).toBe('-i')
    expect(calls[0]![2]).toBe('luna://com.webos.appInstallService/dev/install')
    const payload = JSON.parse(calls[0]![3]!)
    expect(payload.id).toBe('testing')
    expect(payload.subscribe).toBe(true)
    expect(payload.ipkUrl.indexOf(tmp)).toBe(0)
    // The file is gone afterwards.
    expect(readdirSync(tmp)).toEqual([])
  })

  it('refuses a file whose sha256 is not the listed one, before the installer sees it', async () => {
    const calls: string[][] = []
    const said = await runUpdate(base + '/latest', 'b'.repeat(64), fakeInstaller([], calls))
    expect(said[said.length - 1]!.failed).toBe('download')
    expect(calls.length).toBe(0)
    expect(readdirSync(tmp)).toEqual([])
  })

  it('passes on what the installer refuses with', async () => {
    const said = await runUpdate(base + '/latest', SHA, fakeInstaller([{ returnValue: false, errorCode: -1, errorText: 'Denied method call' }], []))
    expect(said[said.length - 1]).toEqual({ failed: 'install', errorText: 'Denied method call' })
  })

  it('reads the installer the way Homebrew Channel does', () => {
    expect(update.installState({ statusValue: 30 })).toBe('installed')
    expect(update.installState({ returnValue: false, errorText: 'no' })).toBe('no')
    expect(update.installState({ details: { errorCode: -5, reason: 'bad package' } })).toBe('bad package')
    expect(update.installState({ returnValue: true, statusValue: 21 })).toBeNull()
  })

  it('takes only https addresses on the TV', async () => {
    expect(update.allowed('https://github.com/x/releases/download/v1/boschtv-lg.ipk')).toBe(true)
    expect(update.allowed('http://github.com/x')).toBe(false)
    expect(update.allowed('file:///etc/passwd')).toBe(false)
    const said = await new Promise<Record<string, unknown>>((r) => update.run('http://example.org/x.ipk', SHA, r, { tmp }))
    expect(said.failed).toBe('download')
    expect(existsSync(tmp)).toBe(true)
  })
})

/** A Luna bridge that answers a call with [answers], one after the other. */
function env(answers: object[], calls: Array<[string, string]>): WebosEnv {
  return {
    system: () => null,
    newBridge: (): LunaBridge => {
      const b: LunaBridge = {
        onservicecallback: null,
        call(uri, json) {
          calls.push([uri, json])
          let i = 0
          const next = () => {
            if (i >= answers.length || !b.onservicecallback) return
            b.onservicecallback(JSON.stringify(answers[i++]))
            setTimeout(next, 1)
          }
          setTimeout(next, 1)
        },
        cancel() {
          b.onservicecallback = null
        },
      }
      return b
    },
    fetch: async () => new Response(''),
    online: () => true,
    token: () => 'abcdefghijklmnop1234',
    document: () => ({ addEventListener() {}, removeEventListener() {}, hidden: false }),
    window: () => ({ addEventListener() {}, removeEventListener() {}, close() {} }),
    screenWidth: () => 1920,
  } as unknown as WebosEnv
}

describe('webOS shell: selfUpdate', () => {
  it('reports progress, then installing, and ends when the TV says installed', async () => {
    const calls: Array<[string, string]> = []
    const u = createSelfUpdate(env([{ returnValue: true, progress: 0.25 }, { returnValue: true, installing: true }, { returnValue: true, installed: true }], calls))
    const seen: string[] = []
    await u.install('https://x/boschtv-lg.ipk', SHA, (p) => seen.push('p' + p), () => seen.push('installing'))
    expect(seen).toEqual(['p0.25', 'installing'])
    expect(calls[0]![0]).toBe('luna://nl.boschtv.tv.relay/update')
    expect(JSON.parse(calls[0]![1])).toEqual({ token: 'abcdefghijklmnop1234', url: 'https://x/boschtv-lg.ipk', sha256: SHA, subscribe: true })
  })

  it('rejects with what the service refused', async () => {
    const u = createSelfUpdate(env([{ returnValue: false, failed: 'install', errorText: 'Denied method call' }], []))
    const e = await u.install('https://x', SHA, () => {}, () => {}).catch((x) => x)
    expect(e).toBeInstanceOf(UpdateRefused)
    expect(e.stage).toBe('install')
  })

  it('opens Homebrew Channel', async () => {
    const calls: Array<[string, string]> = []
    const u = createSelfUpdate(env([{ returnValue: true }], calls))
    expect(await u.openStore()).toBe(true)
    expect(calls[0]).toEqual(['luna://com.webos.applicationManager/launch', JSON.stringify({ id: HOMEBREW_CHANNEL })])
  })
})

describe('webOS service: the update method', () => {
  const service = require_('../../platforms/webos/service/service.js') as {
    register(s: { register(name: string, fn: (m: unknown) => void): void }): void
  }
  it('is registered next to the relay, and refuses a call without a token', () => {
    const handlers: Record<string, (m: unknown) => void> = {}
    service.register({ register: (n, fn) => void (handlers[n] = fn) })
    expect(Object.keys(handlers).sort()).toEqual(['setup', 'setupReply', 'setupStop', 'start', 'update'])
    let answer: Record<string, unknown> = {}
    handlers.update!({ payload: { url: 'https://x' }, respond: (a: Record<string, unknown>) => (answer = a) })
    expect(answer.returnValue).toBe(false)
  })
})
