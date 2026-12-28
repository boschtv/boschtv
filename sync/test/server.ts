/** The Worker in Cloudflare's own engine with real D1 databases, all on this computer; and a TV to talk to it. */
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'
import { toBase64 } from '../format/bytes'
import { random } from '../format/crypto'

const here = fileURLToPath(import.meta.resolve('..')).replace(/\/?$/, '/')

export async function startServer(databases = 1, vars: Record<string, string> = {}, limits = false) {
  const bundle = await build({
    entryPoints: [here + 'src/worker.ts'], bundle: true, write: false, format: 'esm', target: 'es2022', external: ['node:*', 'cloudflare:*'],
  })
  const names = Array.from({ length: databases }, (_, i) => `DB${i + 1}`)
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: bundle.outputFiles[0]!.text,
    compatibilityDate: '2026-12-01', compatibilityFlags: ['nodejs_compat'],
    d1Databases: Object.fromEntries(names.map((n) => [n, n])), bindings: vars,
    durableObjects: { ROOMS: { className: 'Room', useSQLite: true } },
    ...(limits ? { ratelimits: { STRANGERS: { namespace_id: '1', simple: { limit: 5, period: 60 as const } } } } : {}),
  }))
  const db = async (n = 1) => (await mf.getD1Database(`DB${n}`)) as unknown as D1Database
  for (let n = 1; n <= databases; n++) {
    for (const f of readdirSync(here + 'migrations').sort()) {
      const sql = readFileSync(here + 'migrations/' + f, 'utf8').replace(/--.*$/gm, '')
      for (const s of sql.split(';')) if (s.trim()) await (await db(n)).prepare(s).run()
    }
  }
  const url = await mf.ready
  const raw = (name: string, init: RequestInit) => fetch(new URL('/v1/' + name, url), init)
  const call = async (name: string, body: object): Promise<any> => {
    const r = await raw(name, { method: 'POST', body: JSON.stringify(body) })
    return { status: r.status, ...((await r.json()) as object) }
  }
  /** A socket at an address of /v1/live/. [next] waits for the next message, [closed] for the reason it ended. */
  const socket = async (ticket: string) => {
    const ws = new WebSocket(new URL('/v1/live/' + ticket, url).href.replace(/^http/, 'ws'))
    const got: any[] = [], waiting: Array<(m: any) => void> = []
    ws.onmessage = (e) => { const m = e.data === 'pong' ? 'pong' : JSON.parse(e.data as string); const w = waiting.shift(); if (w) w(m); else got.push(m) }
    const closed = new Promise<string>((done) => { ws.onclose = (e) => done(e.reason) })
    await new Promise<void>((done, fail) => { ws.onopen = () => done(); ws.onerror = () => fail(new Error('refused')) })
    return {
      got, closed, close: () => ws.close(),
      say: (m: object | string) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
      next: () => (got.length > 0 ? Promise.resolve(got.shift()) : new Promise<any>((done) => waiting.push(done))),
    }
  }
  return { mf, db, raw, call, socket, stop: () => mf.dispose() }
}

export type Server = Awaited<ReturnType<typeof startServer>>

export const bytes = (n: number) => toBase64(random(n))

/** A TV in a new household. */
export async function newTv(s: Server, extra: object = {}) {
  const secret = bytes(32)
  const made = await s.call('create', { secret, ...extra })
  return tv(s, made.device, secret)
}

export function tv(s: Server, device: string, secret: string) {
  return { device, secret, call: (name: string, body: object = {}) => s.call(name, { ...body, device, secret }) }
}
