import { createServer, type Server as Site } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startServer, type Server } from './server'

const KEY = 'app-key-for-tests'
const MADE = Date.UTC(2026, 11, 31, 11, 39, 40)
const FILE = Buffer.from(Array.from({ length: 300_000 }, (_, i) => i % 251))
const asked: string[] = []
let site: Site, s: Server

beforeAll(async () => {
  site = createServer((q, a) => {
    asked.push(q.url!)
    if (q.url!.includes('NL1')) {
      const since = Date.parse(q.headers['if-modified-since'] ?? '')
      if (since >= MADE) a.writeHead(304).end()
      else a.writeHead(200, { 'content-type': 'application/octet-stream' }).end(FILE)
    } else if (q.url!.includes('GB1')) a.writeHead(302, { location: '/epg_ripper_NL1.xml.gz' }).end()
    else a.writeHead(404).end('no')
  })
  await new Promise<void>((done) => site.listen(0, '127.0.0.1', done))
  s = await startServer(1, { APP_KEYS: KEY, GUIDES: `http://127.0.0.1:${(site.address() as AddressInfo).port}` })
})
afterAll(async () => { await s.stop(); site.close() })

const ask = (body: object) => s.raw('guide', { method: 'POST', body: JSON.stringify({ app: KEY, ...body }) })

describe('the TV guide passed on', () => {
  it('is the file as it was, also for one that has an older one', async () => {
    for (const more of [{}, { since: MADE - 1000 }]) {
      const r = await ask({ code: 'NL1', ...more })
      expect(r.status).toBe(200)
      expect(r.headers.get('access-control-allow-origin')).toBe('*')
      expect(Buffer.from(await r.arrayBuffer()).equals(FILE)).toBe(true)
    }
  })

  it('is not sent again to one that has it', async () => {
    expect((await ask({ code: 'NL1', since: MADE + 1000 })).status).toBe(304)
  })

  it('is a country and nothing else', async () => {
    const before = asked.length
    for (const code of [undefined, '', 'NL', 'nl1', 'NL1/../x', 'NL1\n', 'https://example.com/', '../x', 5, ['NL1']]) {
      expect((await s.call('guide', { app: KEY, code })).error).toBe('bad_request')
    }
    for (const since of [-1, 'x', null, 1e99]) expect((await s.call('guide', { app: KEY, code: 'NL1', since })).error).toBe('bad_request')
    expect(asked.length).toBe(before)
    expect(await s.call('guide', { app: KEY, code: 'XX1' })).toMatchObject({ status: 404, error: 'guide_unknown' })
    // Never led somewhere else.
    expect(await s.call('guide', { app: KEY, code: 'GB1' })).toMatchObject({ status: 503, error: 'busy' })
  })

  it('is for our apps only', async () => {
    const before = asked.length
    expect(await s.call('guide', { code: 'NL1' })).toMatchObject({ status: 403, error: 'app_unknown' })
    expect((await s.raw('guide', {})).status).toBe(405)
    expect(asked.length).toBe(before)
  })
})
