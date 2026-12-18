import { MutableStateFlow } from '../kit/flow'
import { coerceAtLeast } from '../kit/collections'
import { KEnum } from '../core/Kt'

/** The device clock since it started (SystemClock.elapsedRealtime): never goes back when the date is changed. */
function elapsedRealtime(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? Math.floor(performance.now()) + 1 : Date.now()
}

/**
 * Whether a film, series, channel or trailer is on screen. Background downloads (catalog, guide,
 * descriptions, posters) wait for it to end, so they never compete with the picture and sound for
 * the connection or the processor. A player counts from the moment it shows until it is left.
 */
export const Watching = {
  open: new MutableStateFlow(0),

  get active(): boolean {
    return this.open.value > 0
  },

  started(): void {
    this.open.update((it) => it + 1)
  },
  stopped(): void {
    this.open.update((it) => coerceAtLeast(it - 1, 0))
  },

  /** Returns at once when nothing plays; otherwise when the last player is left. */
  awaitIdle(): Promise<void> {
    if (this.open.value === 0) return Promise.resolve()
    return new Promise<void>((resolve) => {
      const stop = this.open.subscribe((n) => {
        if (n === 0) {
          stop()
          resolve()
        }
      })
    })
  },

  /** Thrown inside an interruptible download the moment something starts playing. */
  Started: class Started extends Error {
    constructor() {
      super('Something started playing')
      this.name = 'Started'
    }
  },

  interruptIfActive(): void {
    if (this.active) throw new Watching.Started()
  },

  /** When the app last came to the screen (device clock since boot); 0 = not since it started. */
  openedAt: 0,

  opened(): void {
    this.openedAt = elapsedRealtime()
  },

  /** Opened less than [START_GRACE_MS] ago: most likely something is about to be chosen. */
  justOpened(now: number = elapsedRealtime()): boolean {
    return this.openedAt !== 0 && now - this.openedAt < this.START_GRACE_MS
  },

  START_GRACE_MS: 60_000,
}

/** What a background update should do with the catalog now. */
export class CatalogUpdate extends KEnum<'NOT_DUE' | 'LATER' | 'NOW' | 'NOW_ANYWAY'> {
  static readonly entries: CatalogUpdate[] = []

  private constructor(name: 'NOT_DUE' | 'LATER' | 'NOW' | 'NOW_ANYWAY') {
    super(name, CatalogUpdate.entries.length)
    CatalogUpdate.entries.push(this)
  }

  /** Fresh enough: leave it. */
  static readonly NOT_DUE = new CatalogUpdate('NOT_DUE')
  /** Due, but something plays or the app just opened: try again a little later. */
  static readonly LATER = new CatalogUpdate('LATER')
  /** Due: update now, and stop if something starts playing. */
  static readonly NOW = new CatalogUpdate('NOW')
  /** Days old: update now even while something plays (slowly, in the background). */
  static readonly NOW_ANYWAY = new CatalogUpdate('NOW_ANYWAY')
}

export const CATALOG_DUE_MS = 6 * 3600_000
export const CATALOG_OVERDUE_MS = 3 * 24 * 3600_000

/**
 * The one rule for when the catalog is updated in the background, by the app on start and by the
 * background job alike. [ageMs]: since the last complete update. [reformat]: the app reads provider names
 * differently than when the catalog was made. [unfinished]: the last update was cut off.
 */
export function catalogUpdate(ageMs: number, reformat: boolean, unfinished: boolean, watching: boolean, justOpened: boolean): CatalogUpdate {
  if (ageMs < CATALOG_DUE_MS && !reformat && !unfinished) return CatalogUpdate.NOT_DUE
  if (ageMs >= CATALOG_OVERDUE_MS) return CatalogUpdate.NOW_ANYWAY
  if (watching || justOpened) return CatalogUpdate.LATER
  return CatalogUpdate.NOW
}
