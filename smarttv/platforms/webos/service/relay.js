// The provider relay of the webOS app: a tiny HTTP server on 127.0.0.1 that fetches an address for the
// app's page and passes the answer on with CORS headers. A provider's JSON API sends none, and a page
// may not read an answer without them.
//
// It runs inside the app, on the TV itself: there is no server of ours. It is the same job as
// scripts/dev-proxy.mjs, which does it for a desktop browser while developing.
//
// Written in plain ES5 with core modules only: webOS 4 TVs (2018) run Node.js 0.12, where `const`,
// arrow functions and `new URL` do not exist. No `startsWith`, no `Object.assign`.

var http = require('http')
var https = require('https')
// url.parse, not new URL: Node.js 0.12 on 2018 TVs has no WHATWG URL.
var urlLib = require('url')

var PASS_UP = ['range', 'accept', 'accept-language', 'content-type', 'authorization', 'api-key', 'if-none-match', 'if-modified-since']
var PASS_DOWN = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified', 'cache-control']
// The headers are named one by one: a 2018 TV's browser does not know `*` here and would show the page none.
var CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, POST, HEAD, OPTIONS',
  'access-control-expose-headers': PASS_DOWN.concat(['x-relay-error']).join(', '),
}

function copy(from) {
  var out = {}
  for (var k in from) if (Object.prototype.hasOwnProperty.call(from, k)) out[k] = from[k]
  return out
}

function startsWith(text, prefix) {
  return text.slice(0, prefix.length) === prefix
}

/** The relay only serves this app, and never the TV's own services next to it. */
function isLocalHost(host) {
  return host === 'localhost' || host === '::1' || host === '[::1]' || /^127\./.test(host) || host === '0.0.0.0'
}

/**
 * The request handler for one start. `token` is made by the app at every start; every address the
 * relay serves begins with `/<token>/`.
 */
function createHandler(getToken, allowLocal) {
  return function handle(req, res) {
    var token = getToken()
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS)
      return res.end()
    }
    var prefix = '/' + token + '/'
    if (!token || !startsWith(req.url || '', prefix)) {
      res.writeHead(403, CORS)
      return res.end('Not this app.')
    }
    var query = urlLib.parse(req.url.slice(prefix.length - 1), true).query
    var target = typeof query.url === 'string' ? urlLib.parse(query.url) : null
    if (!target || (target.protocol !== 'http:' && target.protocol !== 'https:') || !target.hostname) {
      res.writeHead(400, CORS)
      return res.end('The url parameter must be an http or https address.')
    }
    if (!allowLocal && isLocalHost(target.hostname)) {
      res.writeHead(400, CORS)
      return res.end('Local addresses are not served.')
    }
    var headers = { 'user-agent': req.headers['x-user-agent'] || req.headers['user-agent'] || 'BoschTV' }
    for (var i = 0; i < PASS_UP.length; i++) {
      if (req.headers[PASS_UP[i]]) headers[PASS_UP[i]] = req.headers[PASS_UP[i]]
    }
    var lib = target.protocol === 'https:' ? https : http
    var upstream = lib.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port,
        path: target.path,
        method: req.method,
        headers: headers,
      },
      function (answer) {
        var out = copy(CORS)
        for (var j = 0; j < PASS_DOWN.length; j++) {
          if (answer.headers[PASS_DOWN[j]] !== undefined) out[PASS_DOWN[j]] = answer.headers[PASS_DOWN[j]]
        }
        // Providers often send a stream to another host: keep the redirect inside the relay.
        if (answer.headers.location) {
          out.location = prefix + '?url=' + encodeURIComponent(urlLib.resolve(query.url, answer.headers.location))
        }
        res.writeHead(answer.statusCode || 502, out)
        // The provider hung up halfway: so does the relay, or the page would wait for the rest until its timeout.
        var cut = function () {
          res.destroy()
        }
        answer.on('aborted', cut)
        answer.on('error', cut)
        answer.pipe(res)
      }
    )
    upstream.on('error', function (e) {
      // The provider could not be reached at all. Marked, so the page does not take this 502 for an
      // answer of the provider's own (src/platform/directFirst.ts).
      if (!res.headersSent) {
        var failed = copy(CORS)
        failed['x-relay-error'] = '1'
        res.writeHead(502, failed)
      }
      res.end(String(e && e.message))
    })
    // The page stopped listening (a seek, a closed screen): stop the download too.
    res.on('close', function () {
      upstream.abort()
    })
    req.pipe(upstream)
  }
}

/**
 * Starts listening on 127.0.0.1 on a free port. `done(error, port)`.
 * `allowLocal` is for the unit tests only (the stand-in provider runs on this machine).
 * The token can be replaced while running (the app started again): `server.token = '…'`.
 */
function start(token, done, allowLocal) {
  var state = { token: token }
  var server = http.createServer(createHandler(function () { return state.token }, allowLocal))
  server.setToken = function (t) { state.token = t }
  server.on('error', function (e) { done(e) })
  server.listen(0, '127.0.0.1', function () {
    done(null, server.address().port, server)
  })
  return server
}


module.exports = { start: start, createHandler: createHandler, isLocalHost: isLocalHost }
