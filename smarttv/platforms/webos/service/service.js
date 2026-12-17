// The service the app starts: it runs the provider relay (relay.js) for as long as the app listens.
//
// The app calls `luna://nl.boschtv.tv.relay/start` with { token } and keeps that call open (a
// subscription). webOS ends a service that nobody listens to after about five seconds, so the relay
// goes away when the app closes, or when the page is killed. Nothing keeps it running longer.

var relay = require('./relay')

var ID = 'nl.boschtv.tv.relay'

function setup(service) {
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
    if (typeof token !== 'string' || token.length < 16 || !/^[A-Za-z0-9]+$/.test(token)) {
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
  return service
}

// On the TV the webos-service module exists; in the unit tests it does not and `setup` is called by hand.
var Service = null
try {
  Service = require('webos-service')
} catch (e) {
  Service = null
}
if (Service) setup(new Service(ID))

module.exports = { setup: setup, ID: ID }
