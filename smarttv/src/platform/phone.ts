import { USER_AGENT } from '../data/xtream/Xtream'
import { NativeEngine, type NativeFailure, type NativeLeft, type NativePlayers, type NativeTick } from '../player/engine/NativeEngine'
import { directFirst } from './directFirst'
import { downloads } from './downloads'
import type { Platform } from './Platform'
import { web } from './web'

/** What the app shell puts on the page (Capacitor's bridge). */
interface Shell {
  isNativePlatform?(): boolean
  isPluginAvailable?(name: string): boolean
  nativePromise(plugin: string, method: string, options?: unknown): Promise<unknown>
  addListener(plugin: string, event: string, listener: (data: never) => void): unknown
}

function shell(): Shell | null {
  const it = (window as unknown as { Capacitor?: Shell }).Capacitor
  return it?.isNativePlatform?.() === true ? it : null
}

/** Whether the page runs in the app shell (platforms/phone) and not in a browser. */
const inShell = (): boolean => shell() !== null

/** The shell's own player and connections (platforms/phone/player). */
const PLUGIN = 'BoschPlayer'
const native = (): Shell | null => {
  const it = shell()
  return it?.isPluginAvailable?.(PLUGIN) === true ? it : null
}

/** A tick you feel: a tab chosen ('select'), something switched on or off ('tick'), a menu that opens under a finger ('press'). */
export function haptic(kind: 'select' | 'tick' | 'press'): void {
  void native()?.nativePromise(PLUGIN, 'haptic', { kind }).catch(() => {})
}

/** An address through the shell's own connections: a page may not read a provider's plain-HTTP answers. */
const NET = '/__net?url='
/** Those are there when the page is the app's own copy; one from a computer (developing) has that one's proxy. */
const ownNet = (): boolean => native() !== null && location.protocol === 'capacitor:'

const aroundBlocked = /* @__PURE__ */ directFirst({
  direct: (address, init) => fetch(address, init),
  around: (address, init) => fetch(NET + encodeURIComponent(address), init),
  online: () => navigator.onLine !== false,
  canGoAround: (address) => address.indexOf(NET) !== 0,
})

type Ears = Parameters<NativePlayers['listen']>[1]
let players: NativePlayers | null = null
/** How each player that is open last stood. */
const standing = new Map<number, NativeTick>()
/** Something plays that iOS shows in the small window over other apps, or will when the app goes. */
const playsOn = (): boolean => Array.from(standing.values()).some((t) => t.pip === 'on' || (t.pip === 'ready' && t.playing && !t.paused))
/** The shell stopped a film because the app is off screen without a small window. */
let onLeft = (): void => {}

/** The shell's players: one line to it, shared by all engines. */
function nativePlayers(it: Shell): NativePlayers {
  if (players !== null) return players
  const ears = new Map<number, Ears>()
  it.addListener(PLUGIN, 'tick', (t: NativeTick) => {
    const ear = ears.get(t.id)
    if (!ear) return
    standing.set(t.id, t)
    ear.tick(t)
  })
  it.addListener(PLUGIN, 'ended', (e: { id: number; gen: number }) => ears.get(e.id)?.ended(e.gen))
  it.addListener(PLUGIN, 'failed', (e: NativeFailure) => ears.get(e.id)?.failed(e))
  it.addListener(PLUGIN, 'wanted', (e: { id: number; gen: number; on: boolean }) => ears.get(e.id)?.wanted(e.gen, e.on))
  it.addListener(PLUGIN, 'left', (e: NativeLeft) => {
    standing.delete(e.id)
    if (ears.get(e.id)?.left(e) === true) onLeft()
  })
  players = {
    call(id, what, more) {
      if (what === 'open' || what === 'stop' || what === 'release') standing.delete(id)
      // A film or episode kept on the phone plays from there.
      const file = what === 'open' ? downloads.fileFor(String(more?.url), navigator.onLine !== false) : null
      void it.nativePromise(PLUGIN, 'call', { ...more, ...(file !== null ? { file } : {}), id, do: what }).catch(() => {})
    },
    listen(id, to) {
      ears.set(id, to)
      return () => void ears.delete(id)
    },
  }
  return players
}

/**
 * The phone app (src/phone/): its own screens, made for touch, on the same data, player and texts as the TV
 * app. In the app shell (platforms/phone) it plays with VLC and reaches providers over the shell's own
 * connections. In a browser, while developing, it does both the way the browser build does (the development
 * proxy). No remote and no keys: a phone is touched.
 */
const create = (): Platform => ({
  ...web,
  name: 'phone',
  keys: {},

  async init() {
    // A page that loads again: the players of the one before it are still there.
    await native()?.nativePromise(PLUGIN, 'reset').catch(() => {})
    void native()?.nativePromise(PLUGIN, 'fullScreen', { on: false }).catch(() => {})
    const it = native()
    if (it === null) return
    await downloads.start({
      list: () => it.nativePromise(PLUGIN, 'downloads'),
      listen: (changed) => void it.addListener(PLUGIN, 'downloads', changed),
      ask: (what, more) => void it.nativePromise(PLUGIN, 'download', { ...more, do: what }).catch(() => {}),
    })
  },

  url(url) {
    return !ownNet() ? web.url(url) : url.slice(0, 5) === 'http:' ? NET + encodeURIComponent(url) : url
  },

  original(address) {
    if (address.indexOf(NET) !== 0) return web.original!(address)
    try {
      return decodeURIComponent(address.slice(NET.length))
    } catch (_ignored) {
      return address
    }
  },

  fetch(address, init) {
    return !ownNet() ? web.fetch(address, init) : aroundBlocked(address, init)
  },

  onVisibility(listener) {
    let on = false
    onLeft = () => {
      on = false
      // As if the app went only now. Told late, when the page woke up with the app: then it is back at once.
      listener(false)
      if (!document.hidden) listener(true)
    }
    return web.onVisibility((visible) => {
      if (!visible) on = playsOn()
      listener(visible, on)
      if (visible) on = false
    })
  },

  createEngine(smallWindow) {
    const it = native()
    return it === null ? web.createEngine() : new NativeEngine({ players: nativePlayers(it), userAgent: USER_AGENT, smallWindow })
  },

  keepAwake(on) {
    void native()?.nativePromise(PLUGIN, 'keepAwake', { on }).catch(() => {})
  },

  async device() {
    return { model: 'Phone', os: navigator.userAgent, uhd: false, hdr: false }
  },

  turnScreen(to) {
    const it = native()
    void it?.nativePromise(PLUGIN, 'turn', { to }).catch(() => {})
    return it !== null
  },

  holdSideways(on) {
    // In the app shell the page fills the screen already. Asking for more moves the web view to a window of
    // WebKit's own, and iOS ends the app over it (UIViewControllerHierarchyInconsistency): never ask there.
    if (inShell()) {
      void native()?.nativePromise(PLUGIN, 'fullScreen', { on }).catch(() => {})
      return
    }
    // A page may only lock the screen's turn while it fills the screen (Android's Chrome, as YouTube's site
    // does). An iPhone's browser can do neither: there the phone is turned by hand.
    const doc = document.documentElement
    const turn = screen.orientation as ScreenOrientation & { lock?: (to: string) => Promise<void> }
    const quiet = (p: Promise<unknown> | undefined) => void p?.catch(() => {})
    if (on) {
      if (document.fullscreenElement || !doc.requestFullscreen) quiet(turn?.lock?.('landscape'))
      else quiet(doc.requestFullscreen({ navigationUI: 'hide' }).then(() => turn?.lock?.('landscape')))
    } else {
      try {
        turn?.unlock()
      } catch {
        // Nothing was locked.
      }
      if (document.fullscreenElement) quiet(document.exitFullscreen())
    }
  },
})

/** Marked pure, so the bundler leaves the phone's code out of every other build. */
export const phone: Platform = /* @__PURE__ */ create()
