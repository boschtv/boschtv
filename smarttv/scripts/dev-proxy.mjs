// A proxy for developing in a desktop browser.
//
// IPTV providers serve a plain-HTTP API without CORS headers. A TV app may call that directly, a page
// in a desktop browser may not. So `npm run dev` and `npm run preview` answer
// /__proxy?url=<address> by fetching that address and passing the answer on. TV builds never use it.

import http from 'node:http'
import https from 'node:https'

const PASS_UP = ['range', 'accept', 'accept-language', 'content-type', 'authorization', 'api-key', 'if-none-match', 'if-modified-since']
const PASS_DOWN = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified', 'cache-control', 'x-ratelimit-remaining', 'ratelimit-remaining']

export const PROXY_PATH = '/__proxy'

function handle(req, res, next) {
  if (!req.url || !req.url.startsWith(PROXY_PATH + '?')) return next()
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET, POST, HEAD, OPTIONS',
    // Named one by one, as the TV's relay does (platforms/webos/service/relay.js): an old browser does not know `*` here.
    'access-control-expose-headers': [...PASS_DOWN, 'x-relay-error'].join(', '),
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors)
    return res.end()
  }
  let target
  try {
    target = new URL(new URL(req.url, 'http://localhost').searchParams.get('url') ?? '')
    if (target.protocol !== 'http:' && target.protocol !== 'https:') throw new Error('protocol')
  } catch {
    res.writeHead(400, cors)
    return res.end('The url parameter must be an http or https address.')
  }
  const headers = { 'user-agent': req.headers['x-user-agent'] || req.headers['user-agent'] || 'BoschTV' }
  for (const name of PASS_UP) if (req.headers[name]) headers[name] = req.headers[name]
  const lib = target.protocol === 'https:' ? https : http
  const upstream = lib.request(target, { method: req.method, headers }, (answer) => {
    const out = { ...cors }
    for (const name of PASS_DOWN) if (answer.headers[name] !== undefined) out[name] = answer.headers[name]
    // Providers often redirect a stream to another host: keep the redirect inside the proxy.
    if (answer.headers.location) {
      out.location = PROXY_PATH + '?url=' + encodeURIComponent(new URL(answer.headers.location, target).href)
    }
    res.writeHead(answer.statusCode ?? 502, out)
    answer.pipe(res)
  })
  upstream.on('error', (e) => {
    // The address could not be reached at all. Marked, so the page does not take this 502 for an answer
    // of the provider's own (src/platform/directFirst.ts).
    if (!res.headersSent) res.writeHead(502, { ...cors, 'x-relay-error': '1' })
    res.end(String(e && e.message))
  })
  res.on('close', () => upstream.destroy())
  req.pipe(upstream)
}

export function devProxy() {
  return {
    name: 'boschtv-dev-proxy',
    configureServer(server) {
      server.middlewares.use(handle)
    },
    configurePreviewServer(server) {
      server.middlewares.use(handle)
    },
  }
}
