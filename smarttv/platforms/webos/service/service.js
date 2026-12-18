// The service the app starts: it runs the provider relay (relay.js) for as long as the app listens, and
// the phone setup (setup.js) for as long as the login screen (or another screen with a QR code) listens.
//
// The app calls `luna://nl.boschtv.tv.relay/start` with { token } and keeps that call open (a
// subscription). webOS ends a service that nobody listens to after about five seconds, so the relay
// goes away when the app closes, or when the page is killed. Nothing keeps it running longer.

var os = require('os')
var relay = require('./relay')
var setup = require('./setup')
// The update must never take the relay down with it: without it the app only cannot update itself.
var update = null
try {
  update = require('./update')
} catch (e) {
  update = null
}

var ID = 'nl.boschtv.tv.relay'

function validToken(token) {
  return typeof token === 'string' && token.length >= 16 && /^[A-Za-z0-9]+$/.test(token)
}

function register(service) {
  var server = null
  var port = 0
  var listeners = 0

  function stopWhenAlone() {
    listeners = Math.max(0, listeners - 1)
    if (listeners === 0 && server) {
      server.close()
      server = null
    }
  }

  service.register('start', function (message) {
    var token = message.payload && message.payload.token
    if (!validToken(token)) {
      return message.respond({ returnValue: false, errorText: 'token must be 16 or more letters and digits' })
    }
    if (!message.isSubscription) {
      return message.respond({ returnValue: false, errorText: 'subscribe: true is needed: the relay lives as long as the call' })
    }
    listeners++
    if (typeof message.on === 'function') message.on('cancel', stopWhenAlone)
    if (server) {
      // The app started again before the old call ended: the new token replaces the old one.
      server.setToken(token)
      return message.respond({ returnValue: true, subscribed: true, port: port })
    }
    relay.start(token, function (error, listening, started) {
      if (error) {
        listeners = Math.max(0, listeners - 1)
        return message.respond({ returnValue: false, errorText: String(error.message || error) })
      }
      server = started
      port = listening
      message.respond({ returnValue: true, subscribed: true, port: port })
    })
  })

  registerSetup(service)
  registerUpdate(service)
  return service
}

/**
 * The app's own update (update.js): `luna://nl.boschtv.tv.relay/update` with { token, url, sha256,
 * subscribe: true } downloads the new package, checks it and hands it to the TV's installer. It answers
 * { progress } while downloading, { installing: true }, then { installed: true } or
 * { returnValue: false, failed: 'download' | 'install', errorText }. One at a time.
 */
function registerUpdate(service) {
  var busy = false
  service.register('update', function (message) {
    var p = message.payload || {}
    if (!validToken(p.token)) {
      return message.respond({ returnValue: false, failed: 'download', errorText: 'token must be 16 or more letters and digits' })
    }
    if (!update) return message.respond({ returnValue: false, failed: 'install', errorText: 'the update code did not load' })
    if (busy) return message.respond({ returnValue: false, failed: 'download', errorText: 'an update is already running' })
    busy = true
    update.run(p.url, p.sha256, function (state) {
      if (state.failed || state.installed) busy = false
      state.returnValue = !state.failed
      state.subscribed = !state.failed && !state.installed
      message.respond(state)
    })
  })
}

/**
 * The phone setup: `luna://nl.boschtv.tv.relay/setup` with { token, port, subscribe: true } starts the
 * server (port 8765 in the app) and answers { returnValue, port, addresses } once, then one message
 * { request: { id, method, path, body } } per request of a phone. The page answers each with
 * `setupReply` { token, id, answer }. The server stops when the page ends the call or says `setupStop`
 * { token }. Only the page that holds the newest call is asked and may answer: a token made by the page
 * at every start, as with the relay.
 */
function registerSetup(service) {
  var phone = null
  var starting = []
  /** The calls that hold the server open, newest last; the newest one gets the requests. */
  var owners = []

  function owner() {
    return owners.length ? owners[owners.length - 1] : null
  }

  function stopWhenAlone() {
    if (owners.length === 0 && phone) {
      phone.server.stop()
      phone = null
    }
  }

  function drop(token) {
    for (var i = owners.length - 1; i >= 0; i--) if (owners[i].token === token) owners.splice(i, 1)
    stopWhenAlone()
  }

  function started(message) {
    message.respond({ returnValue: true, subscribed: true, port: phone.port, addresses: setup.addresses(os.networkInterfaces()) })
  }

  service.register('setup', function (message) {
    var p = message.payload || {}
    if (!validToken(p.token)) {
      return message.respond({ returnValue: false, errorText: 'token must be 16 or more letters and digits' })
    }
    if (!message.isSubscription) {
      return message.respond({ returnValue: false, errorText: 'subscribe: true is needed: the server lives as long as the call' })
    }
    var port = p.port === undefined ? 8765 : p.port
    if (typeof port !== 'number' || port < 0 || port > 65535 || Math.floor(port) !== port) {
      return message.respond({ returnValue: false, errorText: 'port must be a number from 0 to 65535' })
    }
    var me = { token: p.token, message: message }
    owners.push(me)
    if (typeof message.on === 'function') {
      message.on('cancel', function () {
        drop(me.token)
      })
    }
    if (phone) return started(message)
    starting.push(message)
    if (starting.length > 1) return
    setup.start(
      port,
      function ask(request) {
        var o = owner()
        if (!o || !phone) return phone && phone.server.reply(request.id, null)
        o.message.respond({ returnValue: true, subscribed: true, request: request })
      },
      function (error, listening, server) {
        var waiting = starting
        starting = []
        if (error) {
          for (var i = 0; i < waiting.length; i++) {
            drop(tokenOf(waiting[i]))
            waiting[i].respond({ returnValue: false, errorText: String(error.code || error.message || error) })
          }
          return
        }
        phone = { server: server, port: listening }
        // Everybody gave up while it was starting.
        if (owners.length === 0) return stopWhenAlone()
        for (var j = 0; j < waiting.length; j++) started(waiting[j])
      }
    )
  })

  function tokenOf(message) {
    return (message.payload && message.payload.token) || ''
  }

  service.register('setupReply', function (message) {
    var p = message.payload || {}
    var o = owner()
    if (!o || o.token !== p.token || !phone) return message.respond({ returnValue: false, errorText: 'not the page that asked' })
    message.respond({ returnValue: phone.server.reply(p.id, p.answer || null) })
  })

  service.register('setupStop', function (message) {
    var p = message.payload || {}
    if (validToken(p.token)) drop(p.token)
    message.respond({ returnValue: true })
  })
}

// On the TV the webos-service module exists; in the unit tests it does not and `setup` is called by hand.
var Service = null
try {
  Service = require('webos-service')
} catch (e) {
  Service = null
}
if (Service) register(new Service(ID))

// `setup` is the old name of `register`, kept for the relay's tests.
module.exports = { register: register, setup: register, ID: ID }
