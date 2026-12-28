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
    entryPoints: [here + 'src/worker.ts'], bundle: true, write: false, format: 'esm', target: 'es2022', external: ['node:*'],
  })
  const names = Array.from({ length: databases }, (_, i) => `DB${i + 1}`)
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: bundle.outputFiles[0]!.text,
    compatibilityDate: '2026-12-01', compatibilityFlags: ['nodejs_compat'],
    d1Databases: Object.fromEntries(names.map((n) => [n, n])), bindings: vars,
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
  return { mf, db, raw, call, stop: () => mf.dispose() }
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
