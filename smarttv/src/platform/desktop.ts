import { DESKTOP_KEYS } from '../kit/keys'
import { MseEngine } from '../player/engine/MseEngine'
import { directFirst } from './directFirst'
import type { Platform } from './Platform'

/**
 * What the desktop app's main process hands the page (platforms/desktop/preload.js). Missing when this
 * build is opened in a plain browser: then it behaves like one.
 */
export interface DesktopBridge {
  /** "macOS 15.2", "Windows 11", "Linux". */
  readonly os: string
  /** "Mac", "Windows PC", "Linux PC". */
  readonly model: string
  keepAwake(on: boolean): void
  quit(): void
}

const bridge = (): DesktopBridge | null =>
  typeof window === 'undefined' ? null : ((window as unknown as { boschtvDesktop?: DesktopBridge }).boschtvDesktop ?? null)

/**
 * The relay in the app's main process (platforms/desktop/relay.js): the same contract as the development
 * proxy (scripts/dev-proxy.mjs) and LG's relay. The page comes from the app's own files, so a provider's
 * plain-HTTP answers without CORS headers go through it.
 */
export const RELAY = 'boschtv-relay://fetch/?url='

/** An https server without CORS headers (the free TV guide's): tried directly, through the relay when refused. */
const aroundBlocked = directFirst({
  direct: (address, init) => fetch(address, init),
  around: (address, init) => fetch(RELAY + encodeURIComponent(address), init),
  online: () => typeof navigator === 'undefined' || navigator.onLine !== false,
  canGoAround: (address) => address.indexOf(RELAY) !== 0 && bridge() !== null,
})

/**
 * The desktop app (Mac, Windows, Linux): this build inside Electron, whose Chromium is a desktop browser, so
 * it plays the way the browser build does (MseEngine). The keyboard is the remote (DESKTOP_KEYS); the mouse
 * and trackpad work as on LG's pointer remote (kit/focus).
 */
export const desktop: Platform = {
  name: 'desktop',
  keys: DESKTOP_KEYS,

  async init() {},

  exit() {
    bridge()?.quit()
  },

  url(url) {
    return url.slice(0, 5) === 'http:' && bridge() !== null ? RELAY + encodeURIComponent(url) : url
  },

  original(address) {
    // The relay keeps redirects inside itself, so an answer's address is the relay's with the real one in it.
    const at = address.indexOf(RELAY)
    if (at < 0) return address
    try {
      return decodeURIComponent(address.slice(at + RELAY.length))
    } catch (_ignored) {
      return address
    }
  },

  fetch(address, init) {
    return aroundBlocked(address, init)
  },

  onVisibility(listener) {
    // Minimised (or the Mac's Hide): the app goes to the background, as a TV app does when another app opens.
    const changed = () => listener(!document.hidden)
    document.addEventListener('visibilitychange', changed)
    return () => document.removeEventListener('visibilitychange', changed)
  },

  keepAwake(on) {
    bridge()?.keepAwake(on)
  },

  async device() {
    const b = bridge()
    const ratio = window.devicePixelRatio || 1
    return {
      model: b ? b.model : 'Desktop',
      os: b ? b.os : navigator.userAgent,
      uhd: window.screen.width * ratio >= 3840,
      hdr: typeof window.matchMedia === 'function' && window.matchMedia('(dynamic-range: high)').matches,
    }
  },

  createEngine() {
    return new MseEngine({ resolve: (u) => desktop.url(u) })
  },

  // Later: the main process can serve the phone page as LG's service does.
  phoneSetup: null,
}
