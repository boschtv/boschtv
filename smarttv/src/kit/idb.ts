/**
 * A small promise wrapper over IndexedDB, written for old TV engines (Chromium 53 and up): no async
 * iterators, no `IDBDatabase.transaction` options, no `getAllKeys` tricks beyond what Chromium 48 has.
 *
 * Room has no counterpart in a browser, so this is all the storage layer a TV app gets. What it promises:
 *
 *   - [Idb.open] never fails. When IndexedDB is missing, refused (private mode, a TV that blocks it) or
 *     broken, it hands back a memory-only store with the same methods and says so in [Idb.fallbackReason].
 *     The app then works until it is closed, but forgets everything: the caller tells the viewer.
 *   - Many writes in one go go through [Idb.putMany] in ONE transaction: a few thousand rows per call is
 *     normal and much faster than one transaction per row.
 *   - A full disk is reported as [IdbQuotaError], so the caller can drop caches instead of crashing.
 *   - A database that a newer version of the app already upgraded still opens: the Samsung app goes back to
 *     the version before when a new one does not work (src/boot/versions.ts), and must keep what it knows.
 *   - Another tab or an update that wants a newer version closes this connection (versionchange) instead
 *     of blocking forever; [OpenOptions.onVersionChange] hears about it.
 */

/** One object store (a table). Rows are plain objects; the key is read from [keyPath] unless a key is given with the write. */
export interface StoreSpec {
  name: string
  /** The row's own key: a field, or several fields for a compound key. Leave out for keys given with each write. */
  keyPath?: string | string[]
  indexes?: Array<{ name: string; keyPath: string | string[]; unique?: boolean }>
}

export interface OpenOptions {
  name: string
  version: number
  /** Every store of the newest version. Missing ones are created on upgrade; existing ones are left alone. */
  stores: StoreSpec[]
  /**
   * Runs inside the upgrade transaction after the stores are made, for changes that need data moved.
   * [oldVersion] is 0 on a first start.
   */
  upgrade?(tx: IDBTransaction, oldVersion: number, newVersion: number): void
  /** Another connection keeps an older version open and holds this one up. It is retried by the browser. */
  onBlocked?(): void
  /** A newer app wants to upgrade: this connection has been closed, the store now answers from memory. */
  onVersionChange?(): void
  /** IndexedDB could not be used: the store is memory only (Android has no such case, Room always works). */
  onFallback?(reason: string): void
}

export class IdbError extends Error {
  constructor(message: string, readonly cause2?: unknown) {
    super(message)
    this.name = 'IdbError'
  }
}

/** The disk (or the browser's share of it for this app) is full. Nothing of the failed write was stored. */
export class IdbQuotaError extends IdbError {
  constructor(cause?: unknown) {
    super('storage is full', cause)
    this.name = 'IdbQuotaError'
  }
}

function isQuota(e: unknown): boolean {
  const name = e && (e as { name?: string }).name
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED'
}

function wrap(e: unknown): Error {
  if (isQuota(e)) return new IdbQuotaError(e)
  if (e instanceof Error) return e
  const msg = e ? (e as { message?: string }).message : undefined
  return new IdbError(msg || 'IndexedDB failed', e)
}

/** What both the real and the memory store offer. Values are structured-cloneable plain objects. */
export interface Idb {
  /** False when the data lives in memory only. */
  readonly persistent: boolean
  /** Why it is memory only; null when it is not. */
  readonly fallbackReason: string | null
  get<T>(store: string, key: IDBValidKey): Promise<T | undefined>
  /** Several rows in one transaction, in the order of [keys]; undefined where there is none. */
  getMany<T>(store: string, keys: readonly IDBValidKey[]): Promise<Array<T | undefined>>
  /** Every row of [store] in key order. */
  getAll<T>(store: string): Promise<T[]>
  /** Rows whose key is between [lower] and [upper] (both included), in key order. */
  getRange<T>(store: string, lower: IDBValidKey, upper: IDBValidKey): Promise<T[]>
  count(store: string): Promise<number>
  put(store: string, value: unknown, key?: IDBValidKey): Promise<void>
  /** Many writes in one transaction: all of them or none. */
  putMany(store: string, values: readonly unknown[]): Promise<void>
  delete(store: string, key: IDBValidKey): Promise<void>
  deleteMany(store: string, keys: readonly IDBValidKey[]): Promise<void>
  /** Every row whose key is between [lower] and [upper], both included. */
  deleteRange(store: string, lower: IDBValidKey, upper: IDBValidKey): Promise<void>
  clear(store: string): Promise<void>
  /**
   * Several stores in one transaction, for changes that must stay together (clear a table and write its
   * new rows). [steps] are applied in order.
   */
  batch(steps: ReadonlyArray<IdbStep>): Promise<void>
  close(): void
}

export type IdbStep =
  | { op: 'put'; store: string; values: readonly unknown[] }
  | { op: 'delete'; store: string; keys: readonly IDBValidKey[] }
  | { op: 'clear'; store: string }

/** Opens (and when needed upgrades) a database. Never rejects: see the top of this file. */
export async function openIdb(opts: OpenOptions): Promise<Idb> {
  const factory: IDBFactory | undefined = typeof indexedDB === 'undefined' ? undefined : indexedDB
  if (!factory) return fallback(opts, 'IndexedDB does not exist here')
  try {
    let db: IDBDatabase
    try {
      db = await openReal(factory, opts, opts.version)
    } catch (e) {
      if (!e || (e as Error).name !== 'VersionError') throw e
      db = await openReal(factory, opts, undefined)
      if (opts.stores.some((s) => !db.objectStoreNames.contains(s.name))) {
        db.close()
        throw e
      }
    }
    return new RealIdb(db, opts)
  } catch (e) {
    return fallback(opts, e && (e as Error).message ? (e as Error).message : 'IndexedDB could not be opened')
  }
}

function fallback(opts: OpenOptions, reason: string): Idb {
  if (opts.onFallback) opts.onFallback(reason)
  return new MemoryIdb(opts.stores, reason)
}

/** [version] undefined: whichever version is there. */
function openReal(factory: IDBFactory, opts: OpenOptions, version: number | undefined): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    let req: IDBOpenDBRequest
    try {
      req = version === undefined ? factory.open(opts.name) : factory.open(opts.name, version)
    } catch (e) {
      reject(e)
      return
    }
    // Some TVs never answer when storage is switched off: do not wait forever.
    const timer = setTimeout(() => reject(new IdbError('IndexedDB did not answer')), 10000)
    req.onupgradeneeded = (ev) => {
      const db = req.result
      const tx = req.transaction as IDBTransaction
      for (const spec of opts.stores) {
        const store = db.objectStoreNames.contains(spec.name)
          ? tx.objectStore(spec.name)
          : db.createObjectStore(spec.name, spec.keyPath ? { keyPath: spec.keyPath } : undefined)
        for (const ix of spec.indexes ?? []) {
          if (!store.indexNames.contains(ix.name)) store.createIndex(ix.name, ix.keyPath, { unique: !!ix.unique })
        }
      }
      const old = (ev as IDBVersionChangeEvent).oldVersion
      if (opts.upgrade) opts.upgrade(tx, old, opts.version)
    }
    req.onsuccess = () => {
      clearTimeout(timer)
      resolve(req.result)
    }
    req.onerror = () => {
      clearTimeout(timer)
      reject(req.error ?? new IdbError('IndexedDB could not be opened'))
    }
    req.onblocked = () => {
      if (opts.onBlocked) opts.onBlocked()
    }
  })
}

class RealIdb implements Idb {
  readonly persistent = true
  readonly fallbackReason = null
  private closed = false

  constructor(
    private readonly db: IDBDatabase,
    private readonly opts: OpenOptions,
  ) {
    db.onversionchange = () => {
      this.close()
      if (opts.onVersionChange) opts.onVersionChange()
    }
  }

  /** Runs [work] in a transaction and resolves with its result when the transaction has committed. */
  private run<T>(stores: string[], write: boolean, work: (tx: IDBTransaction, done: (v: T) => void) => void): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (this.closed) return reject(new IdbError('the database is closed'))
      let tx: IDBTransaction
      try {
        tx = this.db.transaction(stores, write ? 'readwrite' : 'readonly')
      } catch (e) {
        return reject(wrap(e))
      }
      let result: T
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(wrap(tx.error))
      tx.onerror = () => {
        // The abort handler reports it.
      }
      try {
        work(tx, (v) => {
          result = v
        })
      } catch (e) {
        try {
          tx.abort()
        } catch (_ignored) {
          // Already finished.
        }
        reject(wrap(e))
      }
    })
  }

  get<T>(store: string, key: IDBValidKey): Promise<T | undefined> {
    return this.run<T | undefined>([store], false, (tx, done) => {
      tx.objectStore(store).get(key).onsuccess = (e) => done((e.target as IDBRequest).result as T | undefined)
    })
  }

  getMany<T>(store: string, keys: readonly IDBValidKey[]): Promise<Array<T | undefined>> {
    if (keys.length === 0) return Promise.resolve([])
    return this.run<Array<T | undefined>>([store], false, (tx, done) => {
      const os = tx.objectStore(store)
      const out: Array<T | undefined> = new Array(keys.length)
      keys.forEach((k, i) => {
        os.get(k).onsuccess = (e) => {
          out[i] = (e.target as IDBRequest).result as T | undefined
        }
      })
      done(out)
    })
  }

  getAll<T>(store: string): Promise<T[]> {
    return this.run<T[]>([store], false, (tx, done) => {
      tx.objectStore(store).getAll().onsuccess = (e) => done((e.target as IDBRequest).result as T[])
    })
  }

  getRange<T>(store: string, lower: IDBValidKey, upper: IDBValidKey): Promise<T[]> {
    return this.run<T[]>([store], false, (tx, done) => {
      tx.objectStore(store).getAll(IDBKeyRange.bound(lower, upper)).onsuccess = (e) => done((e.target as IDBRequest).result as T[])
    })
  }

  count(store: string): Promise<number> {
    return this.run<number>([store], false, (tx, done) => {
      tx.objectStore(store).count().onsuccess = (e) => done((e.target as IDBRequest).result as number)
    })
  }

  put(store: string, value: unknown, key?: IDBValidKey): Promise<void> {
    return this.run<void>([store], true, (tx) => {
      const os = tx.objectStore(store)
      if (key === undefined) os.put(value)
      else os.put(value, key)
    })
  }

  putMany(store: string, values: readonly unknown[]): Promise<void> {
    return this.run<void>([store], true, (tx) => {
      const os = tx.objectStore(store)
      for (let i = 0; i < values.length; i++) os.put(values[i])
    })
  }

  delete(store: string, key: IDBValidKey): Promise<void> {
    return this.run<void>([store], true, (tx) => {
      tx.objectStore(store).delete(key)
    })
  }

  deleteMany(store: string, keys: readonly IDBValidKey[]): Promise<void> {
    return this.run<void>([store], true, (tx) => {
      const os = tx.objectStore(store)
      for (let i = 0; i < keys.length; i++) os.delete(keys[i])
    })
  }

  deleteRange(store: string, lower: IDBValidKey, upper: IDBValidKey): Promise<void> {
    return this.run<void>([store], true, (tx) => {
      tx.objectStore(store).delete(IDBKeyRange.bound(lower, upper))
    })
  }

  clear(store: string): Promise<void> {
    return this.run<void>([store], true, (tx) => {
      tx.objectStore(store).clear()
    })
  }

  batch(steps: ReadonlyArray<IdbStep>): Promise<void> {
    const names: string[] = []
    steps.forEach((s) => {
      if (names.indexOf(s.store) < 0) names.push(s.store)
    })
    return this.run<void>(names, true, (tx) => {
      for (const s of steps) {
        const os = tx.objectStore(s.store)
        if (s.op === 'clear') os.clear()
        else if (s.op === 'delete') s.keys.forEach((k) => os.delete(k))
        else s.values.forEach((v) => os.put(v))
      }
    })
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    try {
      this.db.close()
    } catch (_ignored) {
      // Nothing to do.
    }
  }
}

// ---- the memory-only store -------------------------------------------------------------------------

/** IndexedDB's key order: numbers, then strings, then arrays (element by element). */
function compareKeys(a: IDBValidKey, b: IDBValidKey): number {
  const rank = (k: IDBValidKey) => (Array.isArray(k) ? 3 : typeof k === 'string' ? 2 : 1)
  const ra = rank(a)
  const rb = rank(b)
  if (ra !== rb) return ra < rb ? -1 : 1
  if (ra === 3) {
    const x = a as IDBValidKey[]
    const y = b as IDBValidKey[]
    for (let i = 0; i < x.length && i < y.length; i++) {
      const c = compareKeys(x[i], y[i])
      if (c !== 0) return c
    }
    return x.length === y.length ? 0 : x.length < y.length ? -1 : 1
  }
  return (a as number | string) < (b as number | string) ? -1 : (a as number | string) > (b as number | string) ? 1 : 0
}

function field(value: unknown, path: string): IDBValidKey {
  return (value as Record<string, IDBValidKey>)[path]
}

class MemoryIdb implements Idb {
  readonly persistent = false
  private readonly tables = new Map<string, { spec: StoreSpec; rows: Map<string, { key: IDBValidKey; value: unknown }> }>()

  constructor(
    stores: StoreSpec[],
    readonly fallbackReason: string,
  ) {
    stores.forEach((s) => this.tables.set(s.name, { spec: s, rows: new Map() }))
  }

  private table(name: string) {
    const t = this.tables.get(name)
    if (!t) throw new IdbError('no store called ' + name)
    return t
  }

  private keyOf(name: string, value: unknown, key?: IDBValidKey): IDBValidKey {
    if (key !== undefined) return key
    const kp = this.table(name).spec.keyPath
    if (kp === undefined) throw new IdbError('a key is needed for ' + name)
    return Array.isArray(kp) ? kp.map((p) => field(value, p)) : field(value, kp)
  }

  private sorted(name: string): Array<{ key: IDBValidKey; value: unknown }> {
    const out: Array<{ key: IDBValidKey; value: unknown }> = []
    this.table(name).rows.forEach((r) => out.push(r))
    // Few rows, fallback only: a plain sort is fine here (keys are unique, so stability does not matter).
    return out.sort((a, b) => compareKeys(a.key, b.key)) // lint-compat: allow keys are unique, so stability does not matter
  }

  private clone<T>(v: T): T {
    return v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T)
  }

  async get<T>(store: string, key: IDBValidKey): Promise<T | undefined> {
    const r = this.table(store).rows.get(JSON.stringify(key))
    return r ? this.clone(r.value as T) : undefined
  }

  async getMany<T>(store: string, keys: readonly IDBValidKey[]): Promise<Array<T | undefined>> {
    return Promise.all(keys.map((k) => this.get<T>(store, k)))
  }

  async getAll<T>(store: string): Promise<T[]> {
    return this.sorted(store).map((r) => this.clone(r.value as T))
  }

  async getRange<T>(store: string, lower: IDBValidKey, upper: IDBValidKey): Promise<T[]> {
    return this.sorted(store)
      .filter((r) => compareKeys(r.key, lower) >= 0 && compareKeys(r.key, upper) <= 0)
      .map((r) => this.clone(r.value as T))
  }

  async count(store: string): Promise<number> {
    return this.table(store).rows.size
  }

  async put(store: string, value: unknown, key?: IDBValidKey): Promise<void> {
    const k = this.keyOf(store, value, key)
    this.table(store).rows.set(JSON.stringify(k), { key: k, value: this.clone(value) })
  }

  async putMany(store: string, values: readonly unknown[]): Promise<void> {
    for (const v of values) await this.put(store, v)
  }

  async delete(store: string, key: IDBValidKey): Promise<void> {
    this.table(store).rows.delete(JSON.stringify(key))
  }

  async deleteMany(store: string, keys: readonly IDBValidKey[]): Promise<void> {
    for (const k of keys) await this.delete(store, k)
  }

  async deleteRange(store: string, lower: IDBValidKey, upper: IDBValidKey): Promise<void> {
    await this.deleteMany(store, this.sorted(store).map((r) => r.key).filter((k) => compareKeys(k, lower) >= 0 && compareKeys(k, upper) <= 0))
  }

  async clear(store: string): Promise<void> {
    this.table(store).rows.clear()
  }

  async batch(steps: ReadonlyArray<IdbStep>): Promise<void> {
    for (const s of steps) {
      if (s.op === 'clear') await this.clear(s.store)
      else if (s.op === 'delete') await this.deleteMany(s.store, s.keys)
      else await this.putMany(s.store, s.values)
    }
  }

  close(): void {}
}
