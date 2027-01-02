import type { Key } from '../kit/keys'
import type { Engine } from '../player/engine/Engine'

/**
 * What differs between TVs. Everything else in the app is the same code on every platform.
 *
 * One implementation per platform lives next to this file (web.ts for a desktop browser, webos.ts,
 * tizen.ts, vidaa.ts, desktop.ts for the desktop app, phone.ts for the phone app); index.ts picks the one this
 * build is for.
 */
export interface Platform {
  readonly name: 'web' | 'webos' | 'tizen' | 'vidaa' | 'desktop' | 'phone'

  /** The remote's own key numbers, laid over the ones every TV shares (kit/keys.ts). */
  readonly keys: Record<number, Key>

  /** Runs once before the first screen: registers remote buttons, waits for the TV's own script. */
  init(): Promise<void>

  /** Leaves the app (Back on the first screen, pressed twice). */
  exit(): void

  /**
   * The address to really ask for [url]. A TV app may call a provider's plain-HTTP address directly;
   * a page in a desktop browser may not, so there it goes through the development proxy.
   */
  url(url: string): string

  /**
   * The inverse of [url]: the address a call to [address] (what [url] gave, or where such a call ended up
   * after redirects) was really for. Only a platform whose [url] changes addresses has it (the desktop
   * browser's proxy); without it an address is its own answer.
   */
  original?(address: string): string

  /**
   * Makes the call itself: the browser's fetch, or on a TV whose page may not call a provider
   * directly, that TV's own way around (a helper inside the app). Callers pass an address that
   * already went through [url]. `kit/http.ts` is the only caller.
   */
  fetch(address: string, init?: RequestInit): Promise<Response>

  /**
   * Tells [listener] when the app goes to the background and when it comes back
   * (Android: onStop / onStart). Returns the function that stops it.
   * [playsOn]: what plays goes on in a small window meanwhile (the phone app), so nothing has to stop or start.
   */
  onVisibility(listener: (visible: boolean, playsOn?: boolean) => void): () => void

  /** Keeps the TV's screensaver away while a video plays. */
  keepAwake(on: boolean): void

  /**
   * A computer's window: fill the whole screen, or give it back (a double click on a playing film).
   * Missing on a TV, whose app always fills the screen.
   */
  toggleFullScreen?(): void

  /**
   * A phone: hold the screen sideways and filled while a player is open ([on]), and give it back after.
   * As the phone apps of the streaming services do: the players are drawn for a wide screen. Missing on a
   * TV and a computer.
   */
  holdSideways?(on: boolean): void

  /**
   * The phone app: turn the screen itself, however the phone is held ('wide', 'upright'), or leave it to the
   * phone again ('free'). False: it cannot (a browser).
   */
  turnScreen?(to: 'wide' | 'upright' | 'free'): boolean

  /** What this TV is and can show. */
  device(): Promise<Device>

  /**
   * A new video player for this TV (player/engine): Html5Engine on webOS and VIDAA, AvplayEngine on
   * Tizen, MseEngine in a desktop browser. Each screen that plays makes its own and releases it.
   * [smallWindow]: its picture may go to a small window over other apps, where there is one.
   */
  createEngine(smallWindow?: boolean): Engine

  /**
   * The small web server on the home network that lets a phone type the login (setup/SetupServer):
   * on Android the app serves it itself. Null where the TV cannot serve a page: a browser, VIDAA, and
   * every TV whose app has no background service of its own (only LG's has one so far).
   */
  readonly phoneSetup?: PhoneSetup | null

  /**
   * How this TV takes a new version of the app (system/Updater). Null where the app does not look for one:
   * a browser and VIDAA. See [SelfUpdate].
   */
  readonly selfUpdate?: SelfUpdate | null
}

/**
 * A new version on this TV. On LG the app's own service downloads the package and hands it to the TV's
 * installer, as Homebrew Channel does ([installs] true; not tried on a real TV). On Samsung a package must
 * be signed for that one TV by its owner, so the package stays as it is and the app keeps the newer version
 * itself ([fetchNext]; src/boot/versions.ts). A package from before that can only say that a new version is out:
 * it is installed again as the first one was (docs/install/samsung.md).
 */
export interface SelfUpdate {
  readonly installs: boolean
  /**
   * Downloads [url], checks that its sha256 is [sha256] and installs it. [progress] gets 0..1 while it
   * downloads, then [onInstalling] once the TV has the file. The TV ends the app while it installs, so a
   * success may never be heard. Rejects with an [UpdateRefused] when the download or the TV's installer
   * said no.
   */
  install(url: string, sha256: string, progress: (p: number) => void, onInstalling: () => void): Promise<void>
  /**
   * Opens the TV's own way to update by hand (LG: Homebrew Channel, docs/install/lg.md). False when there
   * is none or it could not be opened.
   */
  openStore(): Promise<boolean>
  /**
   * Looks for a newer version and gets it ready, without anything on screen: it opens at the next start.
   * [progress] is only heard when there is something to download. Rejects when it could not look or download.
   * Undefined where the app cannot do that.
   */
  readonly fetchNext?: (progress: (versionName: string, p: number) => void) => Promise<NextVersion>
}

/** What [SelfUpdate.fetchNext] found. */
export type NextVersion =
  | { found: 'nothing' }
  /** Opens at the next start. */
  | { found: 'ready'; versionName: string }
  /** It did not open properly on this TV: the app went back, and waits for the version after it. */
  | { found: 'broken'; versionName: string }
  /** The installed package is too old to open it: to be installed by hand once. */
  | { found: 'reinstall'; versionName: string }

/** The download or the TV's installer said no: [stage] says which, [message] what it said. */
export class UpdateRefused extends Error {
  constructor(
    readonly stage: 'download' | 'install',
    message: string,
  ) {
    super(message)
    this.name = 'UpdateRefused'
  }
}

/** What a phone sent to the setup page: one HTTP request. */
export interface PhoneRequest {
  /** "GET", "POST", ... as the phone wrote it. */
  method: string
  path: string
  /** The body as text, at most 16 384 characters (what SetupServer.kt reads). */
  body: string
}

/** The answer to a [PhoneRequest]. */
export interface PhoneResponse {
  status: number
  headers: Record<string, string>
  body: string
}

/** The phone-setup server of a TV (Android: SetupServer's socket). */
export interface PhoneSetup {
  /**
   * Starts listening on [port] on the home network, while a screen that asks for it is open. Every
   * request from a phone goes to [answer]; null from it closes the connection without an answer (as a
   * broken request does on Android). Gives the address to show under the QR code
   * ("http://192.168.1.20:8765"), or null when no phone could reach it (no network address, the port
   * is taken, the service did not start).
   */
  start(port: number, answer: (request: PhoneRequest) => PhoneResponse | null): Promise<string | null>
  /** Stops listening. Safe to call when it never started. */
  stop(): void
}

export interface Device {
  /** The TV's model name, for the error log and for subtitle services that ask for a user agent. */
  model: string
  /** The platform's version, e.g. "webOS 6.0" or "Tizen 7.0". */
  os: string
  /** The panel can show 4K. */
  uhd: boolean
  /** The TV can show HDR. */
  hdr: boolean
}
