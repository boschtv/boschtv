/**
 * The sync server of BoschTV. It keeps what TVs send it, locked with a key it never gets, and hands it to the
 * other TVs of the same household. README.md has the whole story.
 *
 * Every call is `POST /v1/<name>` with JSON in it and the TV's `device` and `secret` among it, sent as text/plain.
 * That is on purpose: a browser asks permission first (an extra request) for an Authorization header or a JSON
 * content type, and requests are what the free plan counts. Every answer has `now`, the server's time.
 */
import * as d from './devices'
import { Refusal, type Env, type RateLimiter } from './env'
import { same, sha256, type Body } from './input'
import { pull, push } from './items'

const MAX_BODY = 1_000_000

/** Calls of a TV that is in no household yet. */
const strangers: Record<string, (env: Env, body: Body, now: number) => Promise<object>> = {
  lookup: d.lookup, create: d.create, join: d.join, joinState: d.joinState, cancelJoin: d.cancelJoin, recover: d.recover,
}

const members: Record<string, (env: Env, me: d.Device, body: Body, now: number) => Promise<object>> = {
  pull: (_, me, body) => pull(me, body),
  push,
  joins: d.joins, approve: d.approve, refuse: d.refuse, setRecovery: d.setRecovery,
  household: d.household, rename: (_, me, body) => d.rename(me, body), removeDevice: d.removeDevice,
  link: d.link, unlink: d.unlink,
  erase: async (env, me) => { await d.erase(env, me.shard, me.db, me.household); return {} },
}

async function allow(limiter: RateLimiter | undefined, key: string) {
  if (limiter && !(await limiter.limit({ key })).success) throw new Refusal(429, 'slow_down')
}

/**
 * Keeps out whoever finds the address. It is in every copy of the app, so it is no more than that: what protects a
 * household is the secret of each TV and the key the server never gets.
 */
async function fromOurApp(env: Env, body: Body) {
  if (!env.APP_KEYS) return
  const sent = await sha256(typeof body.app === 'string' ? body.app.slice(0, 100) : '')
  for (const key of env.APP_KEYS.split(',')) if (key && same(sent, await sha256(key))) return
  throw new Refusal(403, 'app_unknown')
}

/** The body, given up on as soon as it is too long. */
async function read(request: Request): Promise<Body> {
  const parts: Uint8Array[] = []
  let size = 0
  if (request.body) {
    for await (const part of request.body as unknown as AsyncIterable<Uint8Array>) {
      if ((size += part.length) > MAX_BODY) throw new Refusal(413, 'too_big')
      parts.push(part)
    }
  }
  let body: unknown
  try { body = JSON.parse(Buffer.concat(parts).toString('utf8')) } catch { body = null }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Refusal(400, 'bad_request')
  return body as Body
}

async function answer(request: Request, env: Env, now: number): Promise<object> {
  const name = /^\/v1\/([a-zA-Z]+)$/.exec(new URL(request.url).pathname)?.[1] ?? ''
  const open = Object.hasOwn(strangers, name) ? strangers[name] : undefined
  const member = Object.hasOwn(members, name) ? members[name] : undefined
  if (!open && !member) throw new Refusal(404, 'unknown_call')
  if (request.method !== 'POST') throw new Refusal(405, 'post_only')
  if (open) {
    await allow(env.STRANGERS, request.headers.get('CF-Connecting-IP') ?? '')
    const body = await read(request)
    await fromOurApp(env, body)
    return open(env, body, now)
  }
  const body = await read(request)
  await fromOurApp(env, body)
  await allow(env.DEVICES, String(body.device).slice(0, 20))
  return member!(env, await d.signIn(env, body, now), body, now)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const now = Date.now()
    let status = 200, result: object
    try {
      result = await answer(request, env, now)
    } catch (e) {
      // Not a word about what went wrong inside: the TV keeps its changes and tries again later.
      const refusal = e instanceof Refusal ? e : new Refusal(503, 'busy')
      status = refusal.status
      result = { error: refusal.code }
    }
    return new Response(JSON.stringify({ ...result, now }), {
      status,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        // Any page may ask, as any program can: nothing is given on cookies, only on a TV's own secret.
        'Access-Control-Allow-Origin': '*',
      },
    })
  },

  async scheduled(_: unknown, env: Env): Promise<void> {
    await d.tidy(env, Date.now())
  },
}
