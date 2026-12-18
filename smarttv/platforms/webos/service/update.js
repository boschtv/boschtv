// The LG app's own update: downloads the new .ipk, checks its sha256 and hands it to the TV's installer, the
// way webOS Homebrew Channel does it on a TV that is not rooted (services/service.ts there, read 2026-12-18):
// the file goes to /tmp, then `luna-send-pub -i luna://com.webos.appInstallService/dev/install
// {"id":"testing","ipkUrl":<file>,"subscribe":true}`; statusValue 30 means installed, returnValue false or
// details.errorCode means refused.
//
// Not tried on a real TV. Unproven: that the TV lets this app's service call the installer (Homebrew Channel
// does it from a service just like this one), and what a 2018 TV's Node.js makes of GitHub's certificates.
// When either fails, the page offers Homebrew Channel instead (system/Updater.ts).
//
// While it installs, webOS ends the running app and its services (Homebrew Channel's code says so). The
// installer goes on by itself: it is the TV's, not ours.
//
// Plain ES5 with core modules only, as relay.js: webOS 4 TVs run Node.js 0.12.

var childProcess = require('child_process')
var crypto = require('crypto')
var fs = require('fs')
var http = require('http')
var https = require('https')
var urlLib = require('url')

var MAX_REDIRECTS = 5
var INSTALL = 'luna://com.webos.appInstallService/dev/install'

/** Only https, and only addresses that can hold a release: the token keeps other callers out as well. */
function allowed(address) {
  var u = urlLib.parse(String(address || ''))
  return u.protocol === 'https:' && !!u.hostname
}

/**
 * Downloads [address] to [file], following redirects (GitHub's release links redirect once or twice).
 * progress(fraction) while it comes in; done(error, sha256 in lower-case hex).
 */
function download(address, file, progress, done, redirects) {
  redirects = redirects || 0
  var u = urlLib.parse(address)
  var lib = u.protocol === 'http:' ? http : https
  var finished = false
  function finish(error, sha) {
    if (finished) return
    finished = true
    done(error, sha)
  }
  var req = lib.get({ protocol: u.protocol, hostname: u.hostname, port: u.port, path: u.path, headers: { 'user-agent': 'BoschTV' } }, function (res) {
    var status = res.statusCode
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume()
      if (redirects >= MAX_REDIRECTS) return finish(new Error('too many redirects'))
      var next = urlLib.resolve(address, res.headers.location)
      if (urlLib.parse(next).protocol !== u.protocol && urlLib.parse(next).protocol !== 'https:') return finish(new Error('redirected away from https'))
      return download(next, file, progress, finish, redirects + 1)
    }
    if (status !== 200) {
      res.resume()
      return finish(new Error('HTTP ' + status))
    }
    var total = Number(res.headers['content-length']) || 0
    var got = 0
    var hash = crypto.createHash('sha256')
    var out = fs.createWriteStream(file)
    var lastShown = -1
    res.on('data', function (chunk) {
      got += chunk.length
      hash.update(chunk)
      if (total > 0) {
        var p = Math.min(1, got / total)
        // Every whole per cent is enough for a progress bar; the Luna bus need not carry each chunk.
        if (Math.floor(p * 100) !== lastShown) {
          lastShown = Math.floor(p * 100)
          progress(p)
        }
      }
    })
    res.on('error', function (e) {
      finish(e)
    })
    out.on('error', function (e) {
      finish(e)
    })
    out.on('finish', function () {
      finish(null, hash.digest('hex'))
    })
    res.pipe(out)
  })
  req.on('error', function (e) {
    finish(e)
  })
  req.setTimeout(60000, function () {
    req.abort()
    finish(new Error('the download stopped'))
  })
}

/**
 * Reads what the installer says, one JSON answer per line (luna-send -i prints them as they come):
 * 'installed', an error text, or null while it is still busy.
 */
function installState(answer) {
  if (!answer || typeof answer !== 'object') return null
  if (answer.returnValue === false) return String(answer.errorText || answer.errorCode || 'refused')
  var d = answer.details
  if (d && typeof d === 'object' && d.errorCode !== undefined) return String(d.reason || d.errorCode)
  if (answer.statusValue === 30) return 'installed'
  return null
}

/** Asks the TV to install [file]. done(null) once it says installed; done(error) when it refuses. */
function install(file, done, spawn) {
  spawn = spawn || childProcess.spawn
  var finished = false
  function finish(error) {
    if (finished) return
    finished = true
    done(error)
  }
  var child
  try {
    // luna-send-pub: the public bus, which a service that is not root may use. (-a needs root.)
    child = spawn('luna-send-pub', ['-i', INSTALL, JSON.stringify({ id: 'testing', ipkUrl: file, subscribe: true })])
  } catch (e) {
    return finish(e)
  }
  var buffered = ''
  child.stdout.on('data', function (chunk) {
    buffered += String(chunk)
    var lines = buffered.split('\n')
    buffered = lines.pop()
    for (var i = 0; i < lines.length; i++) {
      var answer = null
      try {
        answer = JSON.parse(lines[i])
      } catch (e) {
        answer = null
      }
      var state = installState(answer)
      if (state === 'installed') {
        finish(null)
        child.kill()
      } else if (state !== null) {
        finish(new Error(state))
        child.kill()
      }
    }
  })
  child.on('error', function (e) {
    finish(e)
  })
  child.on('exit', function (code) {
    finish(new Error('the installer stopped (' + code + ')'))
  })
}

/**
 * One update: [say] gets { progress }, then { installing: true }, then { installed: true }, or an error as
 * { failed: 'download' | 'install', errorText }. [tmp] is where the file goes (tests give their own).
 */
function run(address, sha256, say, opts) {
  opts = opts || {}
  // Plain http only for the unit tests, which serve the file from this machine.
  if (!allowed(address) && !(opts.allowHttp && /^http:\/\//.test(String(address)))) return say({ failed: 'download', errorText: 'not an https address' })
  if (!/^[0-9a-fA-F]{64}$/.test(String(sha256 || ''))) return say({ failed: 'download', errorText: 'no sha256' })
  var file = (opts.tmp || '/tmp') + '/.boschtv-update-' + Date.now() + '.ipk'
  function remove() {
    try {
      fs.unlinkSync(file)
    } catch (e) {
      // Already gone, or never made.
    }
  }
  download(address, file, function (p) {
    say({ progress: p })
  }, function (error, got) {
    if (error) {
      remove()
      return say({ failed: 'download', errorText: String(error.message || error) })
    }
    if (got !== String(sha256).toLowerCase()) {
      remove()
      return say({ failed: 'download', errorText: 'the file is not the one the list names (sha256 ' + got + ')' })
    }
    say({ installing: true })
    install(file, function (e) {
      remove()
      if (e) say({ failed: 'install', errorText: String(e.message || e) })
      else say({ installed: true })
    }, opts.spawn)
  })
}

module.exports = { run: run, installState: installState, allowed: allowed }
