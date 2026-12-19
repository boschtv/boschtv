// The provider relay of the desktop app: the main process fetches an address for the app's page and passes
// the answer on with CORS headers. A provider's plain-HTTP API sends none, and a page may not read an answer
// without them. The same job, by the same rules, as scripts/dev-proxy.mjs (the browser build while
// developing) and platforms/webos/service/relay.js (LG's app on the TV).
//
// The page asks boschtv-relay://fetch/?url=<address> (src/platform/desktop.ts); main.js hands each such
// request to `handle`. No network port is opened: only this app's page can reach it.
//
// Node's own http, not Chromium's: Chromium refuses some ports a provider may use (ERR_UNSAFE_PORT).

'use strict'

const http = require('node:http')
const https = require('node:https')
const { Readable } = require('node:stream')

const SCHEME = 'boschtv-relay'
const PREFIX = SCHEME + '://fetch/?url='
const PASS_UP = ['range', 'accept', 'accept-language', 'content-type', 'authorization', 'api-key', 'if-none-match', 'if-modified-since']
const PASS_DOWN = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified', 'cache-control', 'x-ratelimit-remaining', 'ratelimit-remaining']
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, POST, HEAD, OPTIONS',
  'access-control-expose-headers': PASS_DOWN.concat(['x-relay-error']).join(', '),
}

/** The provider's address inside a relay address, or null when it is not an http(s) address. */
function targetOf(relayUrl) {
  try {
    const t = new URL(new URL(relayUrl).searchParams.get('url') || '')
    return t.protocol === 'http:' || t.protocol === 'https:' ? t : null
  } catch (_ignored) {
    return null
  }
}

/** One request of the page (a fetch Request, as protocol.handle gives it) -> the provider's answer. */
async function handle(request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  const target = targetOf(request.url)
  if (!target) return new Response('The url parameter must be an http or https address.', { status: 400, headers: CORS })

  const headers = { 'user-agent': request.headers.get('x-user-agent') || request.headers.get('user-agent') || 'BoschTV' }
  for (const name of PASS_UP) {
    const v = request.headers.get(name)
    if (v) headers[name] = v
  }
  const body = request.method === 'GET' || request.method === 'HEAD' ? null : Buffer.from(await request.arrayBuffer())

  return new Promise((resolve) => {
    const lib = target.protocol === 'https:' ? https : http
    const upstream = lib.request(target, { method: request.method, headers }, (answer) => {
      const out = new Headers(CORS)
      for (const name of PASS_DOWN) {
        const v = answer.headers[name]
        if (v !== undefined) out.set(name, Array.isArray(v) ? v.join(', ') : String(v))
      }
      // Providers often send a stream on to another host: the redirect stays inside the relay, so the page
      // (and hls.js, which finds a playlist's pieces next to it) learns where it ended up.
      if (answer.headers.location) out.set('location', PREFIX + encodeURIComponent(new URL(answer.headers.location, target).href))
      const status = answer.statusCode || 502
      const empty = request.method === 'HEAD' || status === 204 || status === 304
      if (empty) answer.resume()
      // The page stops reading (another channel, the player closed): the stream ends, and with it the
      // connection to the provider. Lines that allow one stream at a time depend on that.
      resolve(new Response(empty ? null : Readable.toWeb(answer), { status, headers: out }))
    })
    upstream.on('error', (e) => {
      // The address could not be reached at all. Marked, so the page does not take this 502 for an answer of
      // the provider's own (src/platform/directFirst.ts).
      resolve(new Response(String(e && e.message), { status: 502, headers: { ...CORS, 'x-relay-error': '1' } }))
    })
    if (request.signal) request.signal.addEventListener('abort', () => upstream.destroy())
    upstream.end(body || undefined)
  })
}

module.exports = { SCHEME, PREFIX, handle, targetOf }
