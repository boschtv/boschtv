import { DESKTOP_KEYS } from '../kit/keys'
import { MseEngine } from '../player/engine/MseEngine'
import type { Platform } from './Platform'

/** The development proxy of `npm run dev` and `npm run preview` (scripts/dev-proxy.mjs). */
const PROXY = '/__proxy?url='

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

  fetch(address, init) {
    return fetch(address, init)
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
}
