import { UpdateRefused, type SelfUpdate } from './Platform'

/** What the main process does about new versions (platforms/desktop/preload.js, update.js). */
export interface DesktopUpdates {
  check(): Promise<{ version: string; notes: string | null } | null>
  /** [progress] gets 0..1, then 'installing'. Settles with what went wrong; when it went well the app ends. */
  install(progress: (p: number | 'installing') => void): Promise<{ stage: 'download' | 'install'; message: string } | null>
  open(): Promise<boolean>
}

/**
 * The desktop app replaces itself. Its main process finds, downloads and checks the package: the page only
 * asks, so the address and sha256 it is handed here are not used.
 */
export function desktopUpdate(updates: DesktopUpdates): SelfUpdate {
  return {
    installs: true,
    computer: true,
    async find() {
      const r = await updates.check()
      return r && { versionName: r.version, notes: r.notes }
    },
    async install(_url, _sha256, progress, onInstalling) {
      const wrong = await updates.install((p) => (p === 'installing' ? onInstalling() : progress(p)))
      // A download that failed can simply be tried again; only the computer's own "no" needs the installer.
      if (wrong) throw wrong.stage === 'install' ? new UpdateRefused('install', wrong.message) : new Error(wrong.message)
    },
    openStore: () => updates.open(),
  }
}
