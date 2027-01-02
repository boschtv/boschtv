/**
 * system/Updater.kt for the LG and Samsung app: keeps a copy that was installed by hand up to date.
 *
 * The app reads the list LG's Homebrew Channel reads (docs/install/lg.json, rewritten by tools/release.sh
 * for every release; the version is the same for every TV) and, when it names a newer version:
 *  - LG ([SelfUpdate.installs]): downloads that package with the app's own service and hands it to the TV's
 *    installer, as Homebrew Channel does. The TV closes the app while it installs. When the TV refuses (not
 *    tried on a real TV yet), the app offers Homebrew Channel, where Update does the same by hand.
 *  - Samsung: only says that a new version is out. A Samsung TV installs only a package its owner signed
 *    for it, so it is installed again the way the first one was.
 *  - Desktop ([SelfUpdate.find]): its main process looks in the release itself, with the release notes, and
 *    replaces the app (platforms/desktop/update.js).
 *
 * What differs from Android: the version is compared by name (the list has no versionCode), nothing goes in
 * by itself in the background (the TV would close the app under the viewer), and there are no release notes
 * (the list carries none). Off when the build has no list address, or the TV has no [SelfUpdate].
 */
import { orNull } from '../kit/scope'
import { MutableStateFlow, type StateFlow } from '../kit/flow'
import type { Http } from '../kit/http'
import { UpdateRefused, type SelfUpdate } from '../platform/Platform'
import { t, type StringKey } from '../ui/Texts'

export class UpdaterIdle {
  readonly kind = 'idle'
}
export class UpdaterChecking {
  readonly kind = 'checking'
}
export class UpdaterUpToDate {
  readonly kind = 'upToDate'
}
export class UpdaterAvailable {
  readonly kind = 'available'
  constructor(
    readonly versionName: string,
    readonly notes: string | null,
    /** The package (.ipk) of exactly this version, and its sha256. */
    readonly ipk: string,
    readonly sha256: string,
  ) {}
}
export class UpdaterDownloading {
  readonly kind = 'downloading'
  constructor(
    readonly versionName: string,
    readonly progress: number,
  ) {}
}
/** The TV has the file and installs it: it closes the app meanwhile. */
export class UpdaterInstalling {
  readonly kind = 'installing'
  constructor(readonly versionName: string) {}
}
/** The TV did not let the app install it (or the download failed where Homebrew Channel may not): by hand. */
export class UpdaterRefused {
  readonly kind = 'refused'
  constructor(
    readonly versionName: string,
    readonly reason: string,
  ) {}
}
export class UpdaterFailed {
  readonly kind = 'failed'
  constructor(readonly message: string) {}
}

/** Kotlin's sealed `Updater.State`. */
export const UpdaterState = {
  Idle: new UpdaterIdle(),
  Checking: new UpdaterChecking(),
  UpToDate: new UpdaterUpToDate(),
  Available: UpdaterAvailable,
  Downloading: UpdaterDownloading,
  Installing: UpdaterInstalling,
  Refused: UpdaterRefused,
  Failed: UpdaterFailed,
}
export type UpdaterState =
  | UpdaterIdle
  | UpdaterChecking
  | UpdaterUpToDate
  | UpdaterAvailable
  | UpdaterDownloading
  | UpdaterInstalling
  | UpdaterRefused
  | UpdaterFailed

/** The app's id in the list (appinfo.json). */
export const APP_ID = 'nl.boschtv.tv'

/** True when version [a] ("2.34.0") is newer than [b]. Parts that are not numbers count as 0. */
export function isNewer(a: string, b: string): boolean {
  const pa = a.split('.').map((x) => parseInt(x, 10) || 0)
  const pb = b.split('.').map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0
    const y = pb[i] ?? 0
    if (x !== y) return x > y
  }
  return false
}

interface ListedApp {
  id?: unknown
  manifest?: { version?: unknown; ipkUrl?: unknown; ipkHash?: { sha256?: unknown } }
}

/** This app's version, package and sha256 in a Homebrew Channel list, or null when it is not in it. */
export function readList(list: unknown): { versionName: string; ipk: string; sha256: string } | null {
  const packages = (list as { packages?: unknown } | null)?.packages
  if (!Array.isArray(packages)) return null
  for (const p of packages as ListedApp[]) {
    const m = p && p.id === APP_ID ? p.manifest : undefined
    if (!m || typeof m.version !== 'string' || typeof m.ipkUrl !== 'string') continue
    const sha = m.ipkHash && typeof m.ipkHash.sha256 === 'string' ? m.ipkHash.sha256 : ''
    if (!/^[0-9a-fA-F]{64}$/.test(sha)) continue
    return { versionName: m.version, ipk: m.ipkUrl, sha256: sha }
  }
  return null
}

/** The names of the update window's texts that differ between a TV and a computer. */
export interface UpdateTexts {
  /** Under "BoschTV 2.50.0 is here". */
  readonly offered: StringKey
  /** While it downloads and installs. */
  readonly running: StringKey
  /** It was not allowed to, the button to do it by hand, and when that did not open either. */
  readonly refused: StringKey
  readonly open: StringKey
  readonly openFailed: StringKey
}

const COMPUTER_TEXTS: UpdateTexts = {
  offered: 'update_keeps',
  running: 'update_restarts',
  refused: 'update_refused_desktop',
  open: 'open_installer',
  openFailed: 'installer_failed',
}

const TV_TEXTS: UpdateTexts = {
  offered: 'update_may_log_out',
  running: 'update_then_tv',
  refused: 'update_refused',
  open: 'open_homebrew',
  openFailed: 'homebrew_failed',
}

export class Updater {
  private readonly _state = new MutableStateFlow<UpdaterState>(UpdaterState.Idle)
  readonly state: StateFlow<UpdaterState> = this._state
  private lastCheck = 0

  constructor(
    private readonly http: Http,
    /** How this TV takes a new version; null: the app does not look. */
    readonly tv: SelfUpdate | null,
    /** The list's address (BuildConfig.UPDATE_LIST); empty: the app does not look. */
    private readonly list: string,
    /** The version that is running (BuildConfig.VERSION_NAME). */
    private readonly running: string,
    private readonly now: () => number = () => Date.now(),
  ) {}

  get enabled(): boolean {
    return this.tv !== null && (this.list !== '' || this.tv.find !== undefined)
  }

  /** The update window's texts here. */
  get texts(): UpdateTexts {
    return this.tv?.computer ? COMPUTER_TEXTS : TV_TEXTS
  }

  /** True on a TV where the app installs the new version itself (LG); false where it only says so. */
  get installs(): boolean {
    return this.tv !== null && this.tv.installs
  }

  /** Looks for a newer version; quiet unless one is found. At most once every few hours unless [force]. */
  async check(force: boolean = false): Promise<void> {
    if (!this.enabled) return
    const now = this.now()
    if (!force && now - this.lastCheck < 3 * 3600_000) return
    const s = this._state.value
    if (s instanceof UpdaterDownloading || s instanceof UpdaterInstalling) return
    this.lastCheck = now
    if (force) this._state.value = UpdaterState.Checking
    const tv = this.tv!
    if (tv.find) {
      // Undefined: it could not ask.
      const own = await tv.find().catch(() => undefined)
      if (own) this._state.value = new UpdaterState.Available(own.versionName, own.notes, '', '')
      else if (own === null) this._state.value = UpdaterState.UpToDate
      else this._state.value = force ? new UpdaterState.Failed(t('check_failed')) : UpdaterState.Idle
      return
    }
    // A query that changes every time: a cached copy would hide a fresh release. (A Cache-Control header
    // would make the browser ask the server first, which a plain file host may not answer.)
    const found = await orNull(async () => readList(await this.http.json(this.list + (this.list.indexOf('?') < 0 ? '?' : '&') + 't=' + now)))
    if (found === null) {
      this._state.value = force ? new UpdaterState.Failed(t('check_failed')) : UpdaterState.Idle
      return
    }
    this._state.value = isNewer(found.versionName, this.running)
      ? new UpdaterState.Available(found.versionName, null, found.ipk, found.sha256)
      : UpdaterState.UpToDate
  }

  /** Downloads the new version and hands it to the TV's installer (LG). Does nothing where the TV cannot. */
  async install(): Promise<void> {
    const available = this._state.value
    if (!(available instanceof UpdaterAvailable) || !this.tv || !this.tv.installs) return
    const v = available.versionName
    this._state.value = new UpdaterState.Downloading(v, 0)
    try {
      await this.tv.install(
        available.ipk,
        available.sha256,
        (p) => {
          if (this._state.value instanceof UpdaterDownloading) this._state.value = new UpdaterState.Downloading(v, Math.min(1, Math.max(0, p)))
        },
        () => {
          this._state.value = new UpdaterState.Installing(v)
        },
      )
      // Installed without the TV closing the app: the new version runs from the next start.
      this._state.value = new UpdaterState.Installing(v)
    } catch (e) {
      this._state.value = e instanceof UpdateRefused ? new UpdaterState.Refused(v, e.message) : new UpdaterState.Failed(t('download_failed'))
    }
  }

  /** Opens the TV's way to update by hand (Homebrew Channel). False when it could not be opened. */
  async openStore(): Promise<boolean> {
    if (!this.tv) return false
    return (await orNull(() => this.tv!.openStore())) === true
  }
}
