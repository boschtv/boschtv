import { Key } from '../kit/keys'
import { Html5Engine } from '../player/engine/Html5Engine'
import { directFirst, type Fetcher } from './directFirst'
import type { Device, Platform } from './Platform'

/**
 * LG webOS TV. Facts and what is still unproven are in platforms/webos/README.md.
 *
 * Provider calls: tried directly first. A packaged app is a file:// page and the provider sends no CORS
 * headers, so the TV is expected to block them. Then the call goes through the relay: a small JS service
 * inside the app (platforms/webos/service) that listens on 127.0.0.1 and passes the answer on with CORS
 * headers. It is started with a Luna call and ends when the app closes. Streams (<video>) never need it.
 */

/** The LG remote's own key numbers, laid over the shared ones. Back only arrives with disableBackHistoryAPI. */
export const WEBOS_KEYS: Record<number, Key> = {
  461: Key.BACK,
  427: Key.CHANNEL_UP,
  428: Key.CHANNEL_DOWN,
  457: Key.INFO,
  458: Key.GUIDE,
}

const RELAY = 'luna://nl.boschtv.tv.relay/start'
const RELAY_TIMEOUT_MS = 8000

/** webOS's way to call a service: PalmServiceBridge, what webOSTV.js wraps. */
export interface LunaBridge {
  onservicecallback: ((json: string) => void) | null
  call(uri: string, json: string): void
  cancel(): void
}

/** What the shell needs from the page and the TV; tests give fakes. */
export interface WebosEnv {
  /** webOSSystem (webOS 5+) or PalmSystem (older). */
  system(): WebosSystem | null
  newBridge(): LunaBridge | null
  fetch: Fetcher
  online(): boolean
  /** A random token for this start of the relay. */
  token(): string
  document(): Pick<Document, 'addEventListener' | 'removeEventListener' | 'hidden'>
  window(): Pick<Window, 'addEventListener' | 'removeEventListener' | 'close'>
  screenWidth(): number
}

export interface WebosSystem {
  deviceInfo?: string
  activate?: () => void
  platformBack?: () => void
}

interface DeviceInfo {
  modelName?: string
  version?: string
  screenWidth?: number
  uhd?: boolean | string
  hdr?: boolean | string
}

function truthy(v: unknown): boolean {
  return v === true || v === 'true'
}

function randomToken(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const bytes: number[] = []
  const c = (typeof crypto !== 'undefined' ? crypto : null) as Crypto | null
  if (c && c.getRandomValues) {
    const a = new Uint8Array(24)
    c.getRandomValues(a)
    for (let i = 0; i < a.length; i++) bytes.push(a[i]!)
  } else {
    for (let i = 0; i < 24; i++) bytes.push(Math.floor(Math.random() * 256))
  }
  let out = ''
  for (let i = 0; i < bytes.length; i++) out += chars.charAt(bytes[i]! % chars.length)
  return out
}

function realEnv(): WebosEnv {
  // Read when needed: this file is also loaded by the unit tests, where there is no window.
  const w = () =>
    window as unknown as {
      webOSSystem?: WebosSystem
      PalmSystem?: WebosSystem
      PalmServiceBridge?: new () => LunaBridge
    }
  return {
    system: () => w().webOSSystem ?? w().PalmSystem ?? null,
    newBridge: () => (w().PalmServiceBridge ? new (w().PalmServiceBridge!)() : null),
    fetch: (a, i) => fetch(a, i),
    online: () => navigator.onLine !== false,
    token: randomToken,
    document: () => document,
    window: () => window,
    screenWidth: () => window.screen.width,
  }
}

export function createWebos(env: WebosEnv): Platform {
  let relay: Promise<string> | null = null
  let relayBridge: LunaBridge | null = null

  /** The start of every relay address: `http://127.0.0.1:<port>/<token>/?url=`. */
  function relayBase(): Promise<string> {
    if (relay) return relay
    const started = new Promise<string>((resolve, reject) => {
      const bridge = env.newBridge()
      if (!bridge) return reject(new Error('no Luna bridge: not a webOS TV'))
      const token = env.token()
      let done = false
      const timer = setTimeout(() => {
        if (done) return
        done = true
        bridge.cancel()
        reject(new Error('the relay did not start'))
      }, RELAY_TIMEOUT_MS)
      bridge.onservicecallback = (json) => {
        // Later messages of the open call carry nothing new.
        if (done) return
        done = true
        clearTimeout(timer)
        let r: { returnValue?: boolean; port?: number; errorText?: string } = {}
        try {
          r = JSON.parse(json)
        } catch (_ignored) {
          // Handled as a refusal below.
        }
        if (r.returnValue && r.port) {
          relayBridge = bridge
          resolve('http://127.0.0.1:' + r.port + '/' + token + '/?url=')
        } else {
          bridge.cancel()
          reject(new Error(r.errorText || 'the relay refused to start'))
        }
      }
      // The call stays open (subscribe): the service lives as long as the app listens.
      bridge.call(RELAY, JSON.stringify({ token, subscribe: true }))
    })
    relay = started
    started.catch(() => {
      // Try again at the next call: the service may just have been slow.
      if (relay === started) relay = null
    })
    return started
  }

  const fetchAround: Fetcher = async (address, init) => {
    const base = await relayBase()
    return env.fetch(base + encodeURIComponent(address), init)
  }

  const callProvider = directFirst({ direct: env.fetch, around: fetchAround, online: env.online })

  function onPageHide(): void {
    // Closing the call lets webOS end the service now instead of after its idle time.
    if (relayBridge) relayBridge.cancel()
    relayBridge = null
    relay = null
  }

  const platform: Platform = {
    name: 'webos',
    keys: WEBOS_KEYS,

    async init() {
      const w = env.window()
      // handlesRelaunch is true in appinfo.json: after a relaunch the app must bring itself to the front.
      w.addEventListener('webOSRelaunch', () => env.system()?.activate?.())
      w.addEventListener('pagehide', onPageHide)
    },

    exit() {
      const system = env.system()
      // webOS shows its own "leave?" behaviour for a Back at the first screen.
      if (system?.platformBack) system.platformBack()
      else env.window().close()
    },

    url(url) {
      // Streams are media elements, which need no CORS: they go straight out. Only fetch() goes around.
      return url
    },

    fetch: callProvider,

    onVisibility(listener) {
      const d = env.document()
      const w = env.window()
      const changed = () => listener(!d.hidden)
      const relaunched = () => listener(true)
      d.addEventListener('visibilitychange', changed)
      w.addEventListener('webOSRelaunch', relaunched)
      return () => {
        d.removeEventListener('visibilitychange', changed)
        w.removeEventListener('webOSRelaunch', relaunched)
      }
    },

    keepAwake() {
      // webOS keeps the screensaver away while a video plays full screen, and has no call to switch it off.
    },

    async device(): Promise<Device> {
      let info: DeviceInfo = {}
      try {
        info = JSON.parse(env.system()?.deviceInfo ?? '{}') as DeviceInfo
      } catch (_ignored) {
        // An unreadable answer is shown as an unknown TV.
      }
      return {
        model: info.modelName || 'LG TV',
        os: info.version ? 'webOS ' + info.version : 'webOS',
        uhd: truthy(info.uhd) || (info.screenWidth ?? env.screenWidth()) >= 3840,
        hdr: truthy(info.hdr),
      }
    },

    createEngine() {
      return new Html5Engine({ resolve: (u) => platform.url(u) })
    },
  }
  return platform
}

// Marked pure so a build for another platform drops this shell's code (index.ts picks one).
export const webos: Platform = /* @__PURE__ */ createWebos(realEnv())
