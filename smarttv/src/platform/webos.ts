import { Key } from '../kit/keys'
import { Html5Engine } from '../player/engine/Html5Engine'
import { createTvText } from './webosText'
import { directFirst, type Fetcher } from './directFirst'
import { UpdateRefused, type Device, type PhoneRequest, type PhoneResponse, type PhoneSetup, type Platform, type SelfUpdate } from './Platform'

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
const SETUP = 'luna://nl.boschtv.tv.relay/setup'
const SETUP_REPLY = 'luna://nl.boschtv.tv.relay/setupReply'
const SETUP_STOP = 'luna://nl.boschtv.tv.relay/setupStop'
const NETWORK = 'luna://com.webos.service.connectionmanager/getStatus'
const UPDATE = 'luna://nl.boschtv.tv.relay/update'
const LAUNCH = 'luna://com.webos.applicationManager/launch'
/** webOS Homebrew Channel's app id: the way to update by hand when the app's own update is refused. */
export const HOMEBREW_CHANNEL = 'org.webosbrew.hbchannel'
/** How long the service may stay silent while it downloads before the update counts as failed. */
const UPDATE_SILENCE_MS = 90_000
/** How long the network's own answer may take before the service's list of addresses is used. */
const NETWORK_TIMEOUT_MS = 2000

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

/** One Luna call that is answered once; null when there is no answer (refused, unreadable, too late). */
export function callOnce<T>(env: WebosEnv, uri: string, payload: object, timeoutMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    const bridge = env.newBridge()
    if (!bridge) return resolve(null)
    let done = false
    const finish = (r: T | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      bridge.cancel()
      resolve(r)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    bridge.onservicecallback = (json) => {
      let r: (T & { returnValue?: boolean }) | null = null
      try {
        r = JSON.parse(json)
      } catch (_ignored) {
        // Handled as no answer.
      }
      finish(r && r.returnValue !== false ? r : null)
    }
    bridge.call(uri, JSON.stringify(payload))
  })
}

interface NetworkStatus {
  wired?: { state?: string; ipAddress?: string }
  wifi?: { state?: string; ipAddress?: string }
}

/**
 * The address a phone reaches the TV at: the network's own answer first (the cable when it is
 * connected, as the TV then uses it, else Wi-Fi), else the first of the service's list (cable first).
 */
export function pickAddress(status: NetworkStatus | null, fromService: readonly string[] | undefined): string | null {
  if (status) {
    if (status.wired && status.wired.state === 'connected' && status.wired.ipAddress) return status.wired.ipAddress
    if (status.wifi && status.wifi.state === 'connected' && status.wifi.ipAddress) return status.wifi.ipAddress
  }
  return fromService && fromService.length > 0 ? fromService[0]! : null
}

/**
 * The phone setup on webOS: the app's service (platforms/webos/service/setup.js) listens on the home
 * network and passes every request of a phone here, through a Luna call that stays open as long as the
 * screen does; the answer goes back with `setupReply`. A token made at every start keeps other callers out.
 */
export function createPhoneSetup(env: WebosEnv): PhoneSetup {
  let bridge: LunaBridge | null = null
  let token = ''
  /** Counts starts, so the answer of a start that was stopped meanwhile is dropped. */
  let generation = 0

  function reply(id: string, answer: PhoneResponse | null): void {
    const b = env.newBridge()
    if (!b) return
    b.onservicecallback = () => b.cancel()
    b.call(SETUP_REPLY, JSON.stringify({ token, id, answer }))
  }

  return {
    start(port, answer) {
      const mine = ++generation
      return new Promise<string | null>((resolve) => {
        const b = env.newBridge()
        if (!b) return resolve(null)
        bridge = b
        token = env.token()
        let started = false
        const timer = setTimeout(() => {
          if (started) return
          started = true
          b.cancel()
          resolve(null)
        }, RELAY_TIMEOUT_MS)
        b.onservicecallback = (json) => {
          let r: { returnValue?: boolean; port?: number; addresses?: string[]; request?: PhoneRequest & { id: string } } = {}
          try {
            r = JSON.parse(json)
          } catch (_ignored) {
            // Handled as a refusal (first message) or ignored (later ones).
          }
          if (!started) {
            started = true
            clearTimeout(timer)
            if (!r.returnValue || !r.port || mine !== generation) {
              b.cancel()
              return resolve(null)
            }
            const served = r.port
            const list = r.addresses
            void callOnce<NetworkStatus>(env, NETWORK, {}, NETWORK_TIMEOUT_MS).then((status) => {
              const ip = pickAddress(status, list)
              resolve(ip && mine === generation ? 'http://' + ip + ':' + served : null)
            })
            return
          }
          const request = r.request
          if (!request || mine !== generation) return
          let response: PhoneResponse | null = null
          try {
            response = answer({ method: String(request.method), path: String(request.path), body: String(request.body || '') })
          } catch (_ignored) {
            // A page that breaks on a request closes that connection, as Android's server does.
          }
          reply(String(request.id), response)
        }
        b.call(SETUP, JSON.stringify({ token, port, subscribe: true }))
      })
    },
    stop() {
      generation++
      if (!bridge) return
      const b = env.newBridge()
      if (b) {
        // Said out loud as well as by ending the call: a TV whose service misses the end of a call would
        // otherwise keep listening until the whole app closes.
        b.onservicecallback = () => b.cancel()
        b.call(SETUP_STOP, JSON.stringify({ token }))
      }
      bridge.cancel()
      bridge = null
    },
  }
}

/**
 * The app's own update on webOS: the service (platforms/webos/service/update.js) downloads the package,
 * checks it and hands it to the TV's installer, as Homebrew Channel does. When that is refused the page
 * offers Homebrew Channel itself ([openStore]).
 */
export function createSelfUpdate(env: WebosEnv): SelfUpdate {
  return {
    installs: true,
    install(url, sha256, progress, onInstalling) {
      return new Promise<void>((resolve, reject) => {
        const b = env.newBridge()
        if (!b) return reject(new UpdateRefused('install', 'no Luna bridge: not a webOS TV'))
        let done = false
        let installing = false
        let timer: ReturnType<typeof setTimeout> | null = null
        const end = (error: UpdateRefused | null) => {
          if (done) return
          done = true
          if (timer) clearTimeout(timer)
          b.cancel()
          if (error) reject(error)
          else resolve()
        }
        // Quiet for too long while downloading: the service is gone. Once installing, the TV ends the app
        // anyway, so silence then is what success looks like.
        const watch = () => {
          if (timer) clearTimeout(timer)
          timer = installing ? null : setTimeout(() => end(new UpdateRefused('download', 'no answer from the service')), UPDATE_SILENCE_MS)
        }
        b.onservicecallback = (json) => {
          let r: { returnValue?: boolean; progress?: number; installing?: boolean; installed?: boolean; failed?: string; errorText?: string } = {}
          try {
            r = JSON.parse(json)
          } catch (_ignored) {
            // Handled as a refusal below.
          }
          if (r.returnValue === false || r.failed) {
            return end(new UpdateRefused(r.failed === 'install' ? 'install' : 'download', r.errorText || 'refused'))
          }
          if (r.installed) return end(null)
          if (r.installing) {
            installing = true
            onInstalling()
          } else if (typeof r.progress === 'number') progress(r.progress)
          watch()
        }
        watch()
        b.call(UPDATE, JSON.stringify({ token: env.token(), url, sha256, subscribe: true }))
      })
    },
    async openStore() {
      const r = await callOnce<{ returnValue?: boolean }>(env, LAUNCH, { id: HOMEBREW_CHANNEL }, RELAY_TIMEOUT_MS)
      return r !== null
    },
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
      return new Html5Engine({ resolve: (u) => platform.url(u), tvText: (video) => createTvText(env, video) })
    },

    phoneSetup: createPhoneSetup(env),

    selfUpdate: createSelfUpdate(env),
  }
  return platform
}

// Marked pure so a build for another platform drops this shell's code (index.ts picks one).
export const webos: Platform = /* @__PURE__ */ createWebos(realEnv())
