/**
 * Which version of the app the Samsung starter opens (boot.ts). Plain rules, no TV in them.
 *
 * A Samsung TV installs only a package its owner signed, so the app cannot replace its package. What it can do
 * is keep a newer version's files itself and run those: the package then only carries the starter and the
 * version it was released with, which always stays there to go back to.
 *
 *   cur   the downloaded version that opened properly the last time
 *   next  a downloaded version that has not opened properly yet
 *   bad   versions that did not open properly here: never downloaded again
 *
 * [BOOT] is the agreement between the starter, which stays as it is on a TV, and the versions it opens, which
 * change all the time: this file's state, store.ts, [Starter] and the package's config.xml. Raise it when a new
 * version needs something the installed package does not have; older packages then ask to be installed again.
 */
export const BOOT = 1

export const STATE_KEY = 'boschtv.versions'

/** Starts without a word from the app that it opened (Starter.opened), before a version is given up. */
const TRIES_NEW = 3
const TRIES_KNOWN = 4

/** What makes up one version: website /samsung/update.json, and the package's own in window.boschtvPackage. */
export interface Manifest {
  boot: number
  versionCode: number
  versionName: string
  /** The app's script and the one that must run before it: paths in [files]. */
  entry: string
  polyfills: string
  /** Every file the app uses, by its path in the package: sha256 and size. */
  files: Record<string, [string, number]>
}

export interface Kept {
  code: number
  name: string
  /** Starts since it last opened properly. */
  tries: number
}

export interface State {
  cur?: Kept
  next?: Kept
  bad: number[]
  /** The version given up last, for Settings to tell. */
  wentBack?: string
}

/** What boot.ts leaves for the app in window.boschtvStarter. */
export interface Starter {
  boot: number
  /** What the installed package carries. */
  package: Manifest
  /** The versionCode that runs now. */
  running: number
  /** The address of one of the app's own files: in the package, or downloaded with this version. */
  file(path: string): string
  /** The app is on screen and works: this version stays. */
  opened(): void
  /** The app could not start: try again, or go back to the version before it. */
  failed(): void
}

function kept(x: unknown): Kept | undefined {
  const k = x as Kept | undefined
  return k && typeof k.code === 'number' && typeof k.name === 'string' ? { code: k.code, name: k.name, tries: Number(k.tries) || 0 } : undefined
}

/** The state as it was written, or an empty one when it cannot be read. */
export function parseState(text: string | null): State {
  let o: Partial<State> | null = null
  try {
    o = JSON.parse(text || 'null') as Partial<State> | null
  } catch (_e) {
    // Damaged: as if nothing was ever downloaded.
  }
  if (!o || typeof o !== 'object') return { bad: [] }
  return {
    cur: kept(o.cur),
    next: kept(o.next),
    bad: Array.isArray(o.bad) ? o.bad.filter((c) => typeof c === 'number') : [],
    wentBack: typeof o.wentBack === 'string' ? o.wentBack : undefined,
  }
}

/** [code] did not open properly: never again on this TV. */
export function giveUp(s: State, code: number): State {
  const gone = s.next && s.next.code === code ? s.next : s.cur && s.cur.code === code ? s.cur : undefined
  return {
    cur: s.cur && s.cur.code !== code ? s.cur : undefined,
    next: s.next && s.next.code !== code ? s.next : undefined,
    bad: s.bad.filter((c) => c !== code).concat(code).slice(-10),
    wentBack: gone ? gone.name : s.wentBack,
  }
}

/** [code]'s files are not (all) there: forget it, so that it can be downloaded again. */
export function forget(s: State, code: number): State {
  return {
    cur: s.cur && s.cur.code !== code ? s.cur : undefined,
    next: s.next && s.next.code !== code ? s.next : undefined,
    bad: s.bad,
    wentBack: s.wentBack,
  }
}

/** What to open now. [state] counts this start already: write it down before opening [run]. No [run]: the package. */
export function pick(saved: State, packageCode: number): { state: State; run?: Kept } {
  let s = saved
  // Installed again since, with something newer: what was downloaded before is old.
  if (s.cur && s.cur.code <= packageCode) s = forget(s, s.cur.code)
  if (s.next && s.next.code <= packageCode) s = forget(s, s.next.code)
  if (s.next && s.next.tries >= TRIES_NEW) s = giveUp(s, s.next.code)
  if (s.next) {
    const run = { code: s.next.code, name: s.next.name, tries: s.next.tries + 1 }
    return { state: { cur: s.cur, next: run, bad: s.bad, wentBack: s.wentBack }, run }
  }
  if (s.cur && s.cur.tries >= TRIES_KNOWN) s = giveUp(s, s.cur.code)
  if (s.cur) {
    const run = { code: s.cur.code, name: s.cur.name, tries: s.cur.tries + 1 }
    return { state: { cur: run, bad: s.bad, wentBack: s.wentBack }, run }
  }
  return { state: s }
}

/** [code] opened properly. */
export function opened(s: State, code: number): State {
  const it = s.next && s.next.code === code ? s.next : s.cur && s.cur.code === code ? s.cur : undefined
  if (!it) return s
  return {
    cur: { code, name: it.name, tries: 0 },
    next: s.next && s.next.code !== code ? s.next : undefined,
    bad: s.bad,
    wentBack: it === s.next ? undefined : s.wentBack,
  }
}

/** A downloaded version is complete: it opens at the next start. */
export function ready(s: State, code: number, name: string): State {
  return { cur: s.cur, next: { code, name, tries: 0 }, bad: s.bad, wentBack: s.wentBack }
}
