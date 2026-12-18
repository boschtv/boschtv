import { DESKTOP_KEYS } from '../kit/keys'
import { MseEngine } from '../player/engine/MseEngine'
import { directFirst } from './directFirst'
import type { Platform } from './Platform'

/** The development proxy of `npm run dev` and `npm run preview` (scripts/dev-proxy.mjs). */
const PROXY = '/__proxy?url='

/**
 * An https server that sends no CORS headers (the free TV guide's) may not be read by a page either:
 * when the browser blocks the call, it goes through the proxy too. Only when the page itself came from
 * the preview or dev server; a build opened from its files has no proxy to ask.
 */
const aroundBlocked = directFirst({
  direct: (address, init) => fetch(address, init),
  around: (address, init) => fetch(PROXY + encodeURIComponent(address), init),
  online: () => typeof navigator === 'undefined' || navigator.onLine !== false,
  canGoAround: (address) => address.indexOf(PROXY) !== 0 && typeof location !== 'undefined' && location.protocol.indexOf('http') === 0,
})

/**
 * A desktop browser: for developing, for the automatic tests, and for trying the build in old
 * browser engines. The keyboard is the remote (see DESKTOP_KEYS).
 */
export const web: Platform = {
  name: 'web',
  keys: DESKTOP_KEYS,

  async init() {},

  exit() {
    // A browser tab cannot close itself; on a TV this leaves the app.
  },

  url(url) {
    // Providers answer over plain HTTP without CORS headers: only the proxy can fetch that for a page.
    return url.slice(0, 5) === 'http:' ? PROXY + encodeURIComponent(url) : url
  },

  original(address) {
    // The proxy keeps redirects inside itself, so an answer's address is the proxy's with the real one in it.
    const at = address.indexOf(PROXY)
    if (at < 0) return address
    try {
      return decodeURIComponent(address.slice(at + PROXY.length))
    } catch (_ignored) {
      return address
    }
  },

  fetch(address, init) {
    return aroundBlocked(address, init)
  },

  onVisibility(listener) {
    const changed = () => listener(!document.hidden)
    document.addEventListener('visibilitychange', changed)
    return () => document.removeEventListener('visibilitychange', changed)
  },

  keepAwake() {},

  async device() {
    return { model: 'Browser', os: navigator.userAgent, uhd: window.screen.width >= 3840, hdr: false }
  },

  createEngine() {
    return new MseEngine({ resolve: (u) => web.url(u) })
  },

  // A page in a browser cannot listen for a phone: the login screen shows what Android shows without a
  // network address. The workbench fakes one (#bench/login?qr=1).
  phoneSetup: null,
}
