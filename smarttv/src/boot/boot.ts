/**
 * The Samsung app's starter: boot.js, the only script index.html names. It opens the newest version that works:
 * one the app downloaded (platform/tizenUpdate.ts), or the one in the package (versions.ts has the rules).
 *
 * A TV keeps the starter it was installed with, so this file has to work with every later version: keep it
 * small, without libraries and without anything from the app. It runs before the polyfills.
 *
 * A downloaded version has [PATIENCE] to say that it opened (Starter.opened, called in main.tsx). When it breaks
 * off, the page starts over: a few times, then with the version before it. One that hangs is given up at once.
 */
import { notInPackage, openStore, read, FILES, VERSIONS } from './store'
import { BOOT, forget, giveUp, opened, parseState, pick, STATE_KEY, type Manifest, type Starter, type State } from './versions'

/** In seconds that the page really ran: a TV may put it to sleep while it starts. */
const PATIENCE = 60
/** Some TVs never answer when storage is broken. */
const STORE_ANSWERS = 8000

interface ModuleLoader {
  import(url: string): Promise<unknown>
  instantiate(url: string, parent?: string): unknown
  getRegister(url?: string): unknown
}
interface Page {
  boschtvPackage: Manifest
  boschtvStarter: Starter
  System: ModuleLoader
}
const page = window as unknown as Page
const pkg = page.boschtvPackage

function load(): State {
  try {
    return parseState(localStorage.getItem(STATE_KEY))
  } catch (_e) {
    return { bad: [] }
  }
}

function save(s: State): boolean {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(s))
    return true
  } catch (_e) {
    return false
  }
}

function script(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('not loaded: ' + src))
    s.src = src
    document.head.appendChild(s)
  })
}

const TYPES: Record<string, string> = { js: 'text/javascript', svg: 'image/svg+xml', woff2: 'font/woff2' }

/** Opens [m]: its files come from [own] (blob addresses by path), and from the package where they are the same. */
function open(m: Manifest, own: Record<string, string>, opened: () => void, failed: () => void): Promise<unknown> {
  const file = (path: string) => own[path] || path
  page.boschtvStarter = { boot: BOOT, package: pkg, running: m.versionCode, file, opened, failed }
  return script(file(m.polyfills)).then(() => {
    // The app's script goes by its address in the package even when it was downloaded.
    const entry = new URL(m.entry, document.baseURI).href
    const system = page.System
    const inPackage = system.instantiate
    system.instantiate = function (url) {
      if (url !== entry || !own[m.entry]) return inPackage.apply(system, arguments as unknown as [string])
      return script(own[m.entry]!).then(() => system.getRegister(url))
    }
    return system.import(entry)
  })
}

const nothing = () => {}
const openPackage = () => open(pkg, {}, nothing, nothing)

/** A downloaded version's list and blob addresses, or null when something of it is missing. */
function fetchKept(code: number): Promise<{ m: Manifest; own: Record<string, string> } | null> {
  const found = openStore().then((db) =>
    read<Manifest>(db, VERSIONS, code).then((m) => {
      if (!m) return null
      const own: Record<string, string> = {}
      const paths = notInPackage(m, pkg)
      return Promise.all(paths.map((p) => read<ArrayBuffer>(db, FILES, m.files[p]![0]))).then((all) => {
        db.close()
        for (let i = 0; i < paths.length; i++) {
          const bytes = all[i]
          const path = paths[i]!
          if (!bytes || bytes.byteLength !== m.files[path]![1]) return null
          own[path] = URL.createObjectURL(new Blob([bytes], { type: TYPES[path.slice(path.lastIndexOf('.') + 1)] || '' }))
        }
        return { m, own }
      })
    }),
  )
  const late = new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error('no answer')), STORE_ANSWERS))
  return Promise.race([found, late])
}

function start(): void {
  const plan = pick(load(), pkg.versionCode)
  const run = plan.run
  // Without a note of this start there is no way back, so then only what is in the package.
  if (!save(plan.state) || !run) {
    void openPackage()
    return
  }
  fetchKept(run.code).then(
    (kept) => {
      if (!kept) {
        save(forget(load(), run.code))
        return openPackage()
      }
      let seconds = 0
      const timer = setInterval(() => {
        if (++seconds >= PATIENCE) end(() => giveUp(load(), run.code), true)
      }, 1000)
      let over = false
      const end = (state: () => State, again: boolean) => {
        if (over) return
        over = true
        clearInterval(timer)
        save(state())
        if (again) location.reload()
      }
      // This start was counted before it began (pick): starting over is enough, it ends by itself.
      const broke = () => end(load, true)
      return open(kept.m, kept.own, () => end(() => opened(load(), run.code), false), broke).catch(broke)
    },
    // Storage gives no answer now; it may at the next start.
    () => openPackage(),
  )
}

// Once the page has been read: a script that registers itself earlier is opened a second time by SystemJS.
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
else start()
