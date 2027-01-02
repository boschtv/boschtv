import { BuildConfig } from '../BuildConfig'
import { Key } from '../kit/keys'
import { starter } from '../kit/ownFile'
import { AvplayEngine } from '../player/engine/AvplayEngine'
import { directFirst, type Fetcher } from './directFirst'
import { UpdateRefused, type Device, type Platform, type SelfUpdate } from './Platform'
import { fetchNextFor } from './tizenUpdate'

/**
 * Samsung Tizen TV. Facts and what is still unproven are in platforms/tizen/README.md.
 *
 * Provider calls: tried directly first. If the TV blocks the cross-origin call, a GET goes through the
 * TV's Download API (public privilege, no CORS: the platform downloads the file itself), is read back
 * from the file system as text and handed over as a normal Response. POST cannot go that way.
 * The video player is AVPlay (player/engine/AvplayEngine).
 */

export const TIZEN_KEYS: Record<number, Key> = {
  10009: Key.BACK,
  10182: Key.EXIT,
  10252: Key.MEDIA_PLAY_PAUSE,
  10232: Key.MEDIA_PREVIOUS,
  10233: Key.MEDIA_NEXT,
  427: Key.CHANNEL_UP,
  428: Key.CHANNEL_DOWN,
  10073: Key.GUIDE, // the channel list
  10190: Key.LAST_CHANNEL,
  457: Key.INFO,
  458: Key.GUIDE,
  18: Key.MENU,
  10135: Key.MENU, // Tools
}

/**
 * The buttons that arrive only after the app asks for them (the arrows, OK and Back are always sent).
 * Volume and mute stay with the TV.
 */
export const TIZEN_REGISTER = [
  'MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaRewind', 'MediaFastForward',
  'MediaTrackPrevious', 'MediaTrackNext', 'ChannelUp', 'ChannelDown', 'ChannelList', 'PreviousChannel',
  'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue', 'Info', 'Guide', 'Exit',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
]

/** The parts of Tizen's `tizen` object and Samsung's `webapis` that the shell uses. */
export interface TizenApi {
  tvinputdevice?: {
    getSupportedKeys(): Array<{ name: string; code: number }>
    registerKey(name: string): void
  }
  application?: { getCurrentApplication(): { exit(): void } }
  systeminfo?: { getCapability(name: string): unknown }
  download?: {
    start(request: unknown, listener: DownloadListener): number
    cancel(id: number): void
  }
  DownloadRequest?: new (url: string, destination: string, fileName: string, networkType: string, headers?: Record<string, string>) => unknown
  filesystem?: {
    resolve(
      path: string,
      ok: (dir: TizenFile) => void,
      fail: (e: unknown) => void,
      mode?: string,
    ): void
  }
}

export interface DownloadListener {
  oncompleted?(id: number, path: string): void
  onfailed?(id: number, error: unknown): void
}

export interface TizenFile {
  fullPath: string
  openStream(
    mode: string,
    ok: (stream: { bytesAvailable: number; read(count: number): string; close(): void }) => void,
    fail: (e: unknown) => void,
    encoding?: string,
  ): void
  deleteFile?(path: string, ok: () => void, fail: (e: unknown) => void): void
}

export interface WebApis {
  productinfo?: { getRealModel(): string; getFirmware(): string; isUdPanelSupported(): boolean }
  avinfo?: { isHdrTvSupport(): boolean }
  appcommon?: { setScreenSaver(state: number, ok?: () => void, fail?: (e: unknown) => void): void; AppCommonScreenSaverState: { SCREEN_SAVER_ON: number; SCREEN_SAVER_OFF: number } }
}

export interface TizenEnv {
  tizen(): TizenApi | null
  webapis(): WebApis | null
  fetch: Fetcher
  online(): boolean
  /** Part of a file name that is not used twice. */
  unique(): string
  document(): Pick<Document, 'addEventListener' | 'removeEventListener' | 'hidden'>
  userAgent(): string
  screenWidth(): number
  /** See [SelfUpdate.fetchNext]. */
  fetchNext?: SelfUpdate['fetchNext']
}

const DOWNLOAD_TIMEOUT_MS = 180000

function abortError(): Error {
  const e = new Error('aborted')
  e.name = 'AbortError'
  return e
}

function realEnv(): TizenEnv {
  const w = () => window as unknown as { tizen?: TizenApi; webapis?: WebApis }
  return {
    tizen: () => w().tizen ?? null,
    webapis: () => w().webapis ?? null,
    fetch: (a, i) => fetch(a, i),
    online: () => navigator.onLine !== false,
    unique: () => Date.now().toString(36) + Math.floor(Math.random() * 1e9).toString(36),
    document: () => document,
    userAgent: () => navigator.userAgent,
    screenWidth: () => window.screen.width,
    fetchNext: fetchNextFor(starter(), BuildConfig.SAMSUNG_UPDATES),
  }
}

export function createTizen(env: TizenEnv): Platform {
  /** Downloads [address] with the TV's Download API and reads it back as text. */
  function downloadAround(address: string, init?: RequestInit): Promise<Response> {
    const t = env.tizen()
    if (!t || !t.download || !t.DownloadRequest || !t.filesystem) return Promise.reject(new Error('no Download API'))
    const dl = t.download
    const fsApi = t.filesystem
    const headers: Record<string, string> = {}
    const given = init?.headers as Record<string, string> | undefined
    if (given && typeof given === 'object' && !Array.isArray(given)) {
      for (const k of Object.keys(given)) headers[k] = String(given[k])
    }
    const name = 'boschtv-' + env.unique() + '.tmp'
    return new Promise<Response>((resolve, reject) => {
      let id = -1
      let finished = false
      const finish = (fn: () => void) => {
        if (finished) return
        finished = true
        clearTimeout(timer)
        fn()
      }
      const cancel = () => {
        if (id >= 0) {
          try {
            dl.cancel(id)
          } catch (_ignored) {
            // Already over.
          }
        }
      }
      const timer = setTimeout(() => finish(() => (cancel(), reject(new Error('download timeout')))), DOWNLOAD_TIMEOUT_MS)
      const signal = init?.signal
      if (signal) {
        if (signal.aborted) return finish(() => reject(abortError()))
        signal.addEventListener('abort', () => finish(() => (cancel(), reject(abortError()))))
      }
      const readBack = (path: string) => {
        fsApi.resolve(
          path,
          (file) => {
            file.openStream(
              'r',
              (stream) => {
                let text = ''
                try {
                  text = stream.bytesAvailable > 0 ? stream.read(stream.bytesAvailable) : ''
                } finally {
                  stream.close()
                }
                // The copy has done its job: do not fill the TV's storage with catalogs.
                fsApi.resolve(
                  'downloads',
                  (dir) => dir.deleteFile?.(file.fullPath, () => {}, () => {}),
                  () => {},
                  'rw',
                )
                finish(() => resolve(new Response(text, { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } })))
              },
              (e) => finish(() => reject(new TypeError('cannot read the download: ' + String(e)))),
              'UTF-8',
            )
          },
          (e) => finish(() => reject(new TypeError('cannot open the download: ' + String(e)))),
          'r',
        )
      }
      try {
        id = dl.start(new t.DownloadRequest!(address, 'downloads', name, 'ALL', headers), {
          oncompleted: (_id, path) => readBack(path),
          onfailed: (_id, e) => finish(() => reject(new TypeError('download failed: ' + String(e)))),
        })
      } catch (e) {
        finish(() => reject(e))
      }
    })
  }

  const callProvider = directFirst({
    direct: env.fetch,
    around: downloadAround,
    online: env.online,
    // The Download API only fetches; a POST would lose its body.
    canGoAround: (_a, init) => (init?.method ?? 'GET').toUpperCase() === 'GET',
  })

  const platform: Platform = {
    name: 'tizen',
    keys: TIZEN_KEYS,

    async init() {
      const input = env.tizen()?.tvinputdevice
      if (!input) return
      try {
        const supported: Record<string, boolean> = {}
        for (const k of input.getSupportedKeys()) supported[k.name] = true
        for (const name of TIZEN_REGISTER) {
          if (supported[name]) input.registerKey(name)
        }
      } catch (_ignored) {
        // Without registered keys the arrows, OK and Back still work.
      }
    },

    exit() {
      try {
        env.tizen()?.application?.getCurrentApplication().exit()
      } catch (_ignored) {
        // Not on a TV.
      }
    },

    url(url) {
      return url
    },

    fetch: callProvider,

    onVisibility(listener) {
      const d = env.document()
      const changed = () => listener(!d.hidden)
      d.addEventListener('visibilitychange', changed)
      return () => d.removeEventListener('visibilitychange', changed)
    },

    keepAwake(on) {
      const c = env.webapis()?.appcommon
      if (!c) return
      try {
        c.setScreenSaver(on ? c.AppCommonScreenSaverState.SCREEN_SAVER_OFF : c.AppCommonScreenSaverState.SCREEN_SAVER_ON)
      } catch (_ignored) {
        // A TV that refuses keeps its own screensaver.
      }
    },

    async device(): Promise<Device> {
      const p = env.webapis()?.productinfo
      let model = 'Samsung TV'
      let uhd = env.screenWidth() >= 3840
      try {
        if (p) {
          model = p.getRealModel() || model
          uhd = p.isUdPanelSupported() || uhd
        }
      } catch (_ignored) {
        // Needs the productinfo privilege; the defaults stand.
      }
      let hdr = false
      try {
        hdr = !!env.webapis()?.avinfo?.isHdrTvSupport()
      } catch (_ignored) {
        // Not on this TV.
      }
      let version = ''
      try {
        const v = env.tizen()?.systeminfo?.getCapability('http://tizen.org/feature/platform.version')
        if (typeof v === 'string') version = v
      } catch (_ignored) {
        // Fall back to the user agent.
      }
      if (!version) {
        const m = /Tizen[ /](\d+(?:\.\d+)?)/.exec(env.userAgent())
        version = m ? m[1]! : ''
      }
      return { model, os: version ? 'Tizen ' + version : 'Tizen', uhd, hdr }
    },

    createEngine() {
      // Streams go straight to AVPlay, which has no CORS rule: nothing to resolve.
      return new AvplayEngine()
    },

    // Not yet: a Tizen web app would need a "web service application" next to it to listen for a phone.
    // Samsung's papers leave it doubtful for a store app (src/setup/SetupServer.ts, "Samsung"), and
    // nobody could try it on a Samsung TV, so the login screen shows no QR card here.
    phoneSetup: null,

    // A Samsung TV installs only a package signed for it by its owner, so the app keeps newer versions itself
    // (tizenUpdate.ts). A package without the starter for that can only say that a new version is out.
    selfUpdate: {
      installs: false,
      install: () => Promise.reject(new UpdateRefused('install', 'a Samsung TV installs only what its owner signed')),
      openStore: async () => false,
      fetchNext: env.fetchNext,
    },
  }
  return platform
}

// Marked pure so a build for another platform drops this shell's code (index.ts picks one).
export const tizen: Platform = /* @__PURE__ */ createTizen(realEnv())
