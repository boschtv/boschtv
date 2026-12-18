import { Key } from '../kit/keys'
import { Html5Engine } from '../player/engine/Html5Engine'
import type { Device, Platform } from './Platform'

/**
 * VIDAA (Hisense, Toshiba, Sharp). Facts and what is still unproven are in platforms/vidaa/README.md.
 *
 * The app is a hosted page: the TV opens a web address. There is no packaged app, no helper and no
 * way around inside the page, so a provider call is the browser's own fetch. If the TV blocks the
 * provider's cross-origin answer, only a provider that sends CORS headers works (README, "Network").
 */

/** Back is the Backspace key (8); the other numbers are the ones every TV shares. Subtitle, Info, Menu and Exit never reach the page. */
export const VIDAA_KEYS: Record<number, Key> = {
  8: Key.BACK,
  463: Key.MEDIA_PLAY_PAUSE,
  427: Key.CHANNEL_UP,
  428: Key.CHANNEL_DOWN,
}

/** The functions VIDAA's own page script adds to `window` (Hisense_*), where the TV has them. */
interface HisenseApi {
  Hisense_GetModelName?: () => string
  Hisense_GetFirmWareVersion?: () => string
  Hisense_Get4KSupport?: () => boolean
  Hisense_GetSupportForHDR?: () => number
}

/** What the shell needs from the page; tests give fakes. */
export interface VidaaEnv {
  fetch(address: string, init?: RequestInit): Promise<Response>
  hisense(): HisenseApi
  document(): Pick<Document, 'addEventListener' | 'removeEventListener' | 'hidden'>
  close(): void
  userAgent(): string
  screenWidth(): number
}

function realEnv(): VidaaEnv {
  return {
    fetch: (a, i) => fetch(a, i),
    hisense: () => window as unknown as HisenseApi,
    document: () => document,
    close: () => window.close(),
    userAgent: () => navigator.userAgent,
    screenWidth: () => window.screen.width,
  }
}

export function createVidaa(env: VidaaEnv): Platform {
  const platform: Platform = {
    name: 'vidaa',
    keys: VIDAA_KEYS,

    async init() {
      // Nothing to wait for or register: the keys arrive as normal keydown events.
    },

    exit() {
      // On the start page Back must leave the app with window.close() (VIDAA's rule).
      env.close()
    },

    url(url) {
      return url
    },

    fetch(address, init) {
      return env.fetch(address, init)
    },

    onVisibility(listener) {
      const d = env.document()
      const changed = () => listener(!d.hidden)
      d.addEventListener('visibilitychange', changed)
      return () => d.removeEventListener('visibilitychange', changed)
    },

    keepAwake() {
      // Not documented; a playing video keeps the TV awake.
    },

    async device(): Promise<Device> {
      const h = env.hisense()
      const call = <T>(fn: (() => T) | undefined): T | undefined => {
        try {
          return fn ? fn.call(h) : undefined
        } catch (_ignored) {
          return undefined
        }
      }
      const agent = env.userAgent()
      // VIDAA's user agent: VIDAA/4.0(Hisense;SmartTV;model;chip/firmware;UHD)
      const fromAgent = /VIDAA\/([\d.]+)/i.exec(agent)
      const model = call(h.Hisense_GetModelName) || 'VIDAA TV'
      const hdr = call(h.Hisense_GetSupportForHDR)
      return {
        model,
        os: fromAgent ? 'VIDAA ' + fromAgent[1] : 'VIDAA',
        uhd: call(h.Hisense_Get4KSupport) ?? env.screenWidth() >= 3840,
        hdr: typeof hdr === 'number' && hdr > 0,
      }
    },

    createEngine() {
      return new Html5Engine({ resolve: (u) => platform.url(u) })
    },

    // A hosted page with no service next to it: nothing can listen for a phone. The login screen shows
    // what Android shows without a network address (no QR card).
    phoneSetup: null,
  }
  return platform
}

// Marked pure so a build for another platform drops this shell's code (index.ts picks one).
export const vidaa: Platform = /* @__PURE__ */ createVidaa(realEnv())
