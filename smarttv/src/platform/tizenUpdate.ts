/**
 * Samsung: downloads a newer version of the app's own files, for the starter to open next time (src/boot/).
 *
 * The list (update.json) and the files are on the project's website, put there with every release
 * (.github/workflows/website.yml). Each file is named after its sha256 and is checked against it, and only what this TV does
 * not have yet is downloaded: mostly the code alone. Nothing that runs now is touched, so a download that
 * breaks off, or a full disk, leaves the app as it was; what did arrive is kept for the next try.
 */
import { SHA256 } from '@stablelib/sha256'
import { FILES, VERSIONS, keys, notInPackage, openStore, read, write } from '../boot/store'
import { forget, parseState, ready, STATE_KEY, type Manifest, type Starter, type State } from '../boot/versions'
import type { NextVersion, SelfUpdate } from './Platform'

const HASH = /^[0-9a-f]{64}$/
/** Paths inside the package only. */
const PATH = /^[\w-][\w.-]*(\/[\w-][\w.-]*)*\.(js|svg|woff2)$/

/** The list as published, or an error when it is not one. */
export function readManifest(x: unknown): Manifest {
  const m = x as Manifest | null
  const files = m && m.files
  const good =
    !!m &&
    m.boot > 0 &&
    m.versionCode > 0 &&
    typeof m.versionName === 'string' &&
    !!files &&
    typeof files === 'object' &&
    Object.keys(files).every((p) => PATH.test(p) && Array.isArray(files[p]) && HASH.test(files[p]![0]) && files[p]![1] > 0) &&
    !!files[m.entry] &&
    !!files[m.polyfills]
  if (!good) throw new Error('not a list of files')
  return m
}

/** In pieces, so that the picture and the remote keep working meanwhile on a slow TV. */
async function sha256(bytes: Uint8Array): Promise<string> {
  const h = new SHA256()
  const PIECE = 128 * 1024
  for (let at = 0; at < bytes.length; at += PIECE) {
    h.update(bytes.subarray(at, at + PIECE))
    await new Promise((r) => setTimeout(r, 0))
  }
  return Array.from(h.digest(), (b) => (b < 16 ? '0' : '') + b.toString(16)).join('')
}

export interface UpdateEnv {
  starter: Starter
  /** The address of update.json; the files are next to it, in files/. */
  list: string
  fetch(url: string): Promise<Response>
  storage: Pick<Storage, 'getItem' | 'setItem'>
  now(): number
}

/** Takes away what neither version here uses. */
async function tidy(db: IDBDatabase, s: State, running: number, pkg: Manifest, wanted?: Manifest): Promise<void> {
  const codes = [running].concat(s.cur ? s.cur.code : [], s.next ? s.next.code : [])
  const used: Record<string, true> = {}
  const use = (m: Manifest) => notInPackage(m, pkg).forEach((p) => (used[m.files[p]![0]] = true))
  if (wanted) use(wanted)
  const old: IDBValidKey[] = []
  for (const code of await keys(db, VERSIONS)) {
    const m = codes.indexOf(code as number) >= 0 ? await read<Manifest>(db, VERSIONS, code) : undefined
    if (m) use(m)
    else old.push(code)
  }
  if (old.length > 0) await write(db, VERSIONS, (v) => old.forEach((k) => v.delete(k)))
  const loose = (await keys(db, FILES)).filter((k) => !used[k as string])
  if (loose.length > 0) await write(db, FILES, (f) => loose.forEach((k) => f.delete(k)))
}

export async function fetchNext(env: UpdateEnv, progress: (versionName: string, p: number) => void): Promise<NextVersion> {
  const { starter, storage } = env
  const load = () => parseState(storage.getItem(STATE_KEY))
  const save = (s: State) => storage.setItem(STATE_KEY, JSON.stringify(s))
  const get = async (url: string) => {
    const r = await env.fetch(url)
    if (!r.ok) throw new Error('HTTP ' + r.status)
    return r
  }

  // An address that changes every time: a stored copy would hide a new version.
  const m = readManifest(await (await get(env.list + '?t=' + env.now())).json())
  const versionName = m.versionName
  const s = load()
  if (m.versionCode <= starter.running) {
    const db = await openStore()
    await tidy(db, s, starter.running, starter.package).then(
      () => db.close(),
      () => db.close(),
    )
    return { found: 'nothing' }
  }
  if (s.bad.indexOf(m.versionCode) >= 0) return { found: 'broken', versionName }
  if (m.boot > starter.boot) return { found: 'reinstall', versionName }

  const db = await openStore()
  try {
    // Before the download: a TV has little room.
    await tidy(db, s, starter.running, starter.package, m)
    const here: Record<string, true> = {}
    ;(await keys(db, FILES)).forEach((k) => (here[k as string] = true))
    const missing = notInPackage(m, starter.package).filter((p) => !here[m.files[p]![0]])
    if (missing.length === 0 && s.next && s.next.code === m.versionCode) return { found: 'ready', versionName }
    // The version waiting until now is replaced; its files may be gone.
    if (s.next && s.next.code !== m.versionCode && s.next.code !== starter.running) save(forget(s, s.next.code))

    const total = missing.reduce((sum, p) => sum + m.files[p]![1], 0)
    let done = 0
    for (const path of missing) {
      progress(versionName, done / total)
      const [hash, size] = m.files[path]!
      const bytes = await (await get(env.list.replace(/[^/]*$/, '') + 'files/' + hash + path.slice(path.lastIndexOf('.')))).arrayBuffer()
      if (bytes.byteLength !== size || (await sha256(new Uint8Array(bytes))) !== hash) throw new Error('not the file that was published: ' + path)
      await write(db, FILES, (f) => f.put(bytes, hash))
      done += size
    }
    await write(db, VERSIONS, (v) => v.put(m, m.versionCode))
    save(ready(load(), m.versionCode, versionName))
    return { found: 'ready', versionName }
  } finally {
    db.close()
  }
}

/** For this TV; undefined when its package has no starter yet, or the build has no address to look at. */
export function fetchNextFor(starter: Starter | undefined, list: string): SelfUpdate['fetchNext'] {
  if (!starter || !list) return undefined
  const env: UpdateEnv = { starter, list, fetch: (url) => fetch(url), storage: localStorage, now: () => Date.now() }
  return (progress) => fetchNext(env, progress)
}
