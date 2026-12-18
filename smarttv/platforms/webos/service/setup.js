// The phone setup of the webOS app: the socket half of the Android app's SetupServer.kt. A small HTTP
// server on port 8765 of the home network, so a phone can open the page and send the login.
//
// It only carries requests: every request from a phone goes to the app's page (through the Luna
// subscription that service.js holds open), and the page's answer goes back to the phone. The page
// itself, its texts and its rules are the app's own code (src/setup/SetupServer.ts), the same on every TV.
// So this file decides nothing about logins; it reads a request the way SetupServer.kt reads one:
//  - the body only of a POST, at most 16 384 bytes, as long as Content-Length says;
//  - 8 seconds to send it (Kotlin: soTimeout = 8000), then the connection is closed;
//  - every path gets an answer; a request that is not HTTP at all is closed without one.
//
// Written in plain ES5 with core modules only, like relay.js: webOS 4 TVs (2018) run Node.js 0.12.

var http = require('http')

var MAX_BODY = 16384
/** read: time to send the request; answer: how long the page may take before the phone gets "503". Tests shorten them. */
var timeouts = { read: 8000, answer: 8000 }

/** Java's Inet4Address.isSiteLocalAddress: 10/8, 172.16/12, 192.168/16. */
function isSiteLocal(ip) {
  var m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip || '')
  if (!m) return false
  var a = +m[1]
  var b = +m[2]
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

/**
 * The TV's home-network addresses from os.networkInterfaces(), the cable first: when a TV has both, it
 * talks over the cable, and so does a phone that reaches it. Android takes the first site-local IPv4
 * address of an interface that is up; this does the same, ordered.
 */
function addresses(interfaces) {
  var wired = []
  var other = []
  for (var name in interfaces) {
    if (!Object.prototype.hasOwnProperty.call(interfaces, name)) continue
    var list = interfaces[name] || []
    for (var i = 0; i < list.length; i++) {
      var a = list[i]
      // Node.js 18.0-18.3 says 4 instead of 'IPv4'.
      if (a.internal || (a.family !== 'IPv4' && a.family !== 4) || !isSiteLocal(a.address)) continue
      ;(/^(eth|en)/.test(name) ? wired : other).push(a.address)
    }
  }
  return wired.concat(other)
}

/** A header value the page may set: text without line breaks (a line break would start a header of its own). */
function cleanHeaders(from) {
  var out = {}
  for (var k in from) {
    if (!Object.prototype.hasOwnProperty.call(from, k)) continue
    var v = from[k]
    if (typeof v !== 'string' || /[\r\n]/.test(v) || /[\r\n:]/.test(k)) continue
    if (k.toLowerCase() === 'content-length') continue
    out[k] = v
  }
  return out
}

/**
 * Starts listening on `port` on every interface (Java's ServerSocket(port) does the same).
 * `ask(request)` gets every request ({ id, method, path, body }); the answer is given later with
 * `server.reply(id, answer)`: { status, headers, body }, or null to close the connection unanswered.
 * `done(error, port, server)`; error.code is 'EADDRINUSE' when another app has the port.
 */
function start(port, ask, done) {
  var waiting = {}
  var next = 1
  var server = http.createServer(function (req, res) {
    var id = String(next++)
    var isPost = String(req.method).slice(0, 4) === 'POST'
    var length = parseInt(req.headers['content-length'], 10)
    var limit = isPost && length > 0 ? Math.min(length, MAX_BODY) : 0
    var chunks = []
    var got = 0
    var asked = false
    var reading = setTimeout(function () {
      if (!asked) req.socket.destroy()
    }, timeouts.read)

    function askPage() {
      if (asked) return
      asked = true
      clearTimeout(reading)
      var body = limit > 0 ? Buffer.concat(chunks, got).slice(0, limit).toString('utf8') : ''
      var timer = setTimeout(function () {
        if (!waiting[id]) return
        delete waiting[id]
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', Connection: 'close' })
        res.end()
      }, timeouts.answer)
      waiting[id] = { res: res, timer: timer }
      ask({ id: id, method: String(req.method), path: String(req.url || '/'), body: body })
    }

    // The phone went away before the answer: nothing to send it to.
    res.on('close', function () {
      var w = waiting[id]
      if (w) clearTimeout(w.timer)
      delete waiting[id]
    })
    if (limit === 0) {
      req.resume()
      return askPage()
    }
    req.on('data', function (chunk) {
      if (asked) return
      chunks.push(chunk)
      got += chunk.length
      if (got >= limit) askPage()
    })
    req.on('end', askPage)
  })

  server.reply = function (id, answer) {
    var w = waiting[String(id)]
    if (!w) return false
    delete waiting[String(id)]
    clearTimeout(w.timer)
    if (!answer || typeof answer !== 'object') {
      w.res.socket && w.res.socket.destroy()
      return true
    }
    var body = typeof answer.body === 'string' ? answer.body : ''
    var status = typeof answer.status === 'number' && answer.status >= 100 && answer.status < 600 ? Math.floor(answer.status) : 500
    var headers = cleanHeaders(answer.headers || {})
    headers['Content-Length'] = String(Buffer.byteLength(body, 'utf8'))
    w.res.writeHead(status, headers)
    w.res.end(body)
    return true
  }

  server.stop = function () {
    for (var id in waiting) {
      if (!Object.prototype.hasOwnProperty.call(waiting, id)) continue
      clearTimeout(waiting[id].timer)
      if (waiting[id].res.socket) waiting[id].res.socket.destroy()
    }
    waiting = {}
    try {
      server.close()
    } catch (e) {
      // Already closed.
    }
  }

  // Not HTTP at all (a scanner, rubbish): close it, as Android's server does when reading fails.
  server.on('clientError', function (e, socket) {
    if (socket && socket.destroy) socket.destroy()
  })
  var started = false
  server.on('error', function (e) {
    if (!started) done(e)
  })
  server.listen(port, '0.0.0.0', function () {
    started = true
    done(null, server.address().port, server)
  })
  return server
}

module.exports = { start: start, addresses: addresses, isSiteLocal: isSiteLocal, MAX_BODY: MAX_BODY, timeouts: timeouts }
