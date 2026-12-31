/**
 * The in-memory tables that stand in for Room's SQLite tables, and what Room's invalidation tracker does.
 *
 *  - A [Table] is a Map from the primary key (as text) to a plain object. Writing a row tells the table's
 *    listeners (the store that saves it, the observed queries that read it). Order is the order of first
 *    insertion, like SQLite's rowid; [Table.replace] (Room's REPLACE) moves a row to the end, like
 *    delete-then-insert does there.
 *  - A [Tracker] turns a query into a StateFlow: the Room `Flow<List<X>>` of the Kotlin code. It recomputes
 *    when a table it reads changed (at most once per tick, and only while somebody listens).
 */
import type { StateFlow } from '../../kit/flow'
import { TimeSlicer } from '../../kit/scope'

export type Change = { kind: 'put' | 'remove'; row: object } | { kind: 'clear' }

/** What the storage layer needs to know about a table, whatever its shape inside. */
export interface TableLike {
  readonly name: string
  /** Counts every change. Two reads with the same version see the same rows. */
  readonly version: number
  readonly size: number
  onChange(fn: (change: Change) => void): () => void
  forEachRow(fn: (row: object) => void): void
  /** What decides the snapshot chunk a row is saved in (rows of one chunk are saved together). */
  chunkKey(row: object): string
  /** The row's key in IndexedDB, for tables that are saved row by row. */
  idbKey(row: object): IDBValidKey
  /** Puts rows in without telling anybody: used when loading what was saved. */
  restore(rows: readonly object[]): void
  /** Empties without telling anybody: used when loading. */
  wipe(): void
}

export interface TableOptions<T> {
  /** The key in IndexedDB for row-by-row saving; defaults to the key text. */
  idbKey?: (row: T) => IDBValidKey
  /** What the chunk of a row is decided by; defaults to the key text. */
  chunkKey?: (row: T) => string
}

export class Table<T extends object> implements TableLike {
  private rows = new Map<string, T>()
  private listeners: Array<(c: Change) => void> = []
  private all: T[] | null = null
  private allAt = -1
  version = 0

  constructor(
    readonly name: string,
    readonly keyOf: (row: T) => string,
    private readonly opts: TableOptions<T> = {},
  ) {}

  get size(): number {
    return this.rows.size
  }

  get(key: string): T | undefined {
    return this.rows.get(key)
  }

  has(key: string): boolean {
    return this.rows.has(key)
  }

  /** Every row in order, as an array that stays as it is: do not change it. It is replaced when the table changes. */
  values(): T[] {
    if (this.all === null || this.allAt !== this.version) {
      const out: T[] = new Array(this.rows.size)
      let i = 0
      this.rows.forEach((r) => {
        out[i++] = r
      })
      this.all = out
      this.allAt = this.version
    }
    return this.all
  }

  /** Room's `@Insert(onConflict = REPLACE)`: a row with this key is deleted first, so the new one goes last. */
  replace(row: T): void {
    const k = this.keyOf(row)
    if (this.rows.has(k)) this.rows.delete(k)
    this.rows.set(k, row)
    this.changed({ kind: 'put', row })
  }

  /** The row in place: insert when new, else the old row keeps its position (what an UPDATE does). */
  set(row: T): void {
    this.rows.set(this.keyOf(row), row)
    this.changed({ kind: 'put', row })
  }

  remove(key: string): T | undefined {
    const old = this.rows.get(key)
    if (old === undefined) return undefined
    this.rows.delete(key)
    this.changed({ kind: 'remove', row: old })
    return old
  }

  /** `DELETE FROM … WHERE …`: returns how many rows went. */
  removeWhere(test: (row: T) => boolean): number {
    const gone: T[] = []
    this.rows.forEach((r) => {
      if (test(r)) gone.push(r)
    })
    gone.forEach((r) => {
      this.rows.delete(this.keyOf(r))
      this.changed({ kind: 'remove', row: r })
    })
    return gone.length
  }

  clear(): void {
    if (this.rows.size === 0) return
    this.rows = new Map()
    this.changed({ kind: 'clear' })
  }

  private changed(c: Change): void {
    this.version++
    const ls = this.listeners
    for (let i = 0; i < ls.length; i++) ls[i](c)
  }

  onChange(fn: (c: Change) => void): () => void {
    this.listeners = [...this.listeners, fn]
    return () => {
      this.listeners = this.listeners.filter((f) => f !== fn)
    }
  }

  forEachRow(fn: (row: object) => void): void {
    this.rows.forEach((r) => fn(r))
  }

  chunkKey(row: object): string {
    return this.opts.chunkKey ? this.opts.chunkKey(row as T) : this.keyOf(row as T)
  }

  idbKey(row: object): IDBValidKey {
    return this.opts.idbKey ? this.opts.idbKey(row as T) : this.keyOf(row as T)
  }

  restore(rows: readonly object[]): void {
    for (const r of rows) this.rows.set(this.keyOf(r as T), r as T)
    this.version++
  }

  wipe(): void {
    this.rows = new Map()
    this.version++
  }
}

/**
 * The programme guide: the one table that can hold hundreds of thousands of rows, read mostly by channel and
 * by time. Kept as one list per channel, ordered by start, so a window of time is found by binary search
 * instead of a scan of everything. The primary key is (channelId, start), as in Room.
 */
export class ProgrammeTable<T extends { channelId: number; start: number }> implements TableLike {
  private byChannel = new Map<number, T[]>()
  private listeners: Array<(c: Change) => void> = []
  private count = 0
  version = 0

  constructor(readonly name: string) {}

  get size(): number {
    return this.count
  }

  /** Channels that have any programmes. */
  channels(): number[] {
    return Array.from(this.byChannel.keys())
  }

  /** One channel's programmes in start order. Do not change the array. */
  of(channelId: number): readonly T[] {
    return this.byChannel.get(channelId) ?? EMPTY
  }

  /** Index of the first programme of [list] that starts at or after [start]. */
  static firstFrom<T extends { start: number }>(list: readonly T[], start: number): number {
    let lo = 0
    let hi = list.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (list[mid].start < start) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  /** INSERT OR REPLACE: the same channel and start is overwritten. */
  replace(row: T): void {
    this.put(row)
    this.changed({ kind: 'put', row })
  }

  private put(row: T): void {
    let list = this.byChannel.get(row.channelId)
    if (!list) {
      list = []
      this.byChannel.set(row.channelId, list)
    }
    const at = ProgrammeTable.firstFrom(list, row.start)
    if (at < list.length && list[at].start === row.start) list[at] = row
    else {
      list.splice(at, 0, row)
      this.count++
    }
  }

  /** `DELETE … WHERE channelId = id [AND stop > after]`. Returns how many went. */
  removeOf(channelId: number, test: (row: T) => boolean = () => true): number {
    const list = this.byChannel.get(channelId)
    if (!list) return 0
    const keep: T[] = []
    const gone: T[] = []
    list.forEach((r) => (test(r) ? gone : keep).push(r))
    if (!gone.length) return 0
    if (keep.length) this.byChannel.set(channelId, keep)
    else this.byChannel.delete(channelId)
    this.count -= gone.length
    gone.forEach((r) => this.changed({ kind: 'remove', row: r }))
    return gone.length
  }

  /** `DELETE … WHERE …` over the whole guide. */
  removeWhere(test: (row: T) => boolean): number {
    let n = 0
    this.channels().forEach((id) => {
      n += this.removeOf(id, test)
    })
    return n
  }

  clear(): void {
    if (this.count === 0) return
    this.byChannel = new Map()
    this.count = 0
    this.changed({ kind: 'clear' })
  }

  private changed(c: Change): void {
    this.version++
    const ls = this.listeners
    for (let i = 0; i < ls.length; i++) ls[i](c)
  }

  onChange(fn: (c: Change) => void): () => void {
    this.listeners = [...this.listeners, fn]
    return () => {
      this.listeners = this.listeners.filter((f) => f !== fn)
    }
  }

  forEachRow(fn: (row: object) => void): void {
    this.byChannel.forEach((list) => list.forEach((r) => fn(r)))
  }

  /** One channel's listings go in one chunk. */
  chunkKey(row: object): string {
    return String((row as T).channelId)
  }

  idbKey(row: object): IDBValidKey {
    return [(row as T).channelId, (row as T).start]
  }

  restore(rows: readonly object[]): void {
    for (const r of rows) this.put(r as T)
    this.version++
  }

  wipe(): void {
    this.byChannel = new Map()
    this.count = 0
    this.version++
  }
}

const EMPTY: readonly never[] = []

// ---- observed queries ------------------------------------------------------------------------------

/**
 * Room's InvalidationTracker for a database: `observe(tables) { query }` is a `Flow` that reads those
 * tables. Its `value` is always the answer for the tables as they are now. When one of them changes and
 * somebody listens, the query runs again once (however many writes came in the same tick) and the
 * listeners hear the new answer. Nobody listening: nothing runs until `value` is read.
 */
export function observe<T>(tables: readonly TableLike[], query: () => T): StateFlow<T> {
  let cached: T
  let stamp: number[] | null = null
  const listeners = new Set<(value: T) => void>()
  let detach: Array<() => void> = []
  let scheduled = false

  const versions = () => tables.map((t) => t.version)
  const fresh = () => {
    if (stamp === null) return false
    for (let i = 0; i < tables.length; i++) if (stamp[i] !== tables[i].version) return false
    return true
  }
  const read = (): T => {
    if (!fresh()) {
      // The stamp is taken before the query: a write while it runs makes the next read run it again.
      const s = versions()
      cached = query()
      stamp = s
    }
    return cached
  }
  const invalidated = () => {
    if (scheduled) return
    scheduled = true
    Promise.resolve().then(() => {
      scheduled = false
      if (!listeners.size) return
      const next = read()
      Array.from(listeners).forEach((fn) => fn(next))
    })
  }

  return {
    get value() {
      return read()
    },
    subscribe(fn) {
      if (!listeners.size) detach = tables.map((t) => t.onChange(invalidated))
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
        if (!listeners.size) {
          detach.forEach((d) => d())
          detach = []
        }
      }
    },
  }
}

// ---- what SQLite does with text and order ---------------------------------------------------------

/** SQLite's LIKE and NOCASE only fold the letters A-Z: "É" and "é" stay different. */
export function asciiLower(s: string): string {
  return s.replace(/[A-Z]+/g, (m) => m.toLowerCase())
}

/**
 * `value LIKE pattern` of SQLite: % is any run, _ is one character, letters A-Z match in either case.
 * [pattern] is already ASCII-lowered by the caller (see [likeContains]); [value] must be too.
 */
export function likeMatch(value: string, pattern: string): boolean {
  // Plain text between % at both ends: a substring search, the case that matters for speed.
  const m = /^%([^%_]*)%$/.exec(pattern)
  if (m) return value.indexOf(m[1]) >= 0
  if (/^[^%_]*%$/.test(pattern)) return value.indexOf(pattern.slice(0, -1)) === 0
  return wild(value, 0, pattern, 0)
}

function wild(v: string, vi: number, p: string, pi: number): boolean {
  while (pi < p.length) {
    const c = p.charAt(pi)
    if (c === '%') {
      while (p.charAt(pi) === '%') pi++
      if (pi === p.length) return true
      for (let k = vi; k <= v.length; k++) if (wild(v, k, p, pi)) return true
      return false
    }
    if (vi >= v.length) return false
    if (c !== '_' && c !== v.charAt(vi)) return false
    vi++
    pi++
  }
  return vi === v.length
}

/** The pattern of `search LIKE '%' || :q || '%'`, lowered the way LIKE compares. */
export function likePattern(q: string, before = true, after = true): string {
  return (before ? '%' : '') + asciiLower(q) + (after ? '%' : '')
}

/**
 * `value GLOB pattern` of SQLite for the patterns of [SearchText.glob]: `*` at both ends, `[...]` classes, `*` between.
 * Each run of classes is looked for after the one before it, so a long name costs one pass.
 */
export function globMatcher(pattern: string): (value: string) => boolean {
  const runs = pattern.split('*').filter((it) => it !== '').map((it) => new RegExp(it, 'g'))
  return (value) => {
    let at = 0
    for (const run of runs) {
      run.lastIndex = at
      if (!run.test(value)) return false
      at = run.lastIndex
    }
    return true
  }
}

/** SQLite's `substr(x, 1, n)`: the first [n] characters (code points, not UTF-16 units). */
export function substrChars(s: string | null, n: number): string | null {
  if (s === null) return null
  if (s.length <= n) return s
  let i = 0
  let count = 0
  while (i < s.length && count < n) {
    const c = s.charCodeAt(i)
    i += c >= 0xd800 && c <= 0xdbff && i + 1 < s.length ? 2 : 1
    count++
  }
  return s.slice(0, i)
}

/** The [k] smallest of [items] by [compare], in order, ties in the order they came (what ORDER BY … LIMIT k gives, without sorting everything). */
export function smallest<T>(items: Iterable<T>, compare: (a: T, b: T) => number, k: number): T[] {
  const out: T[] = []
  if (k <= 0) return out
  const each = (item: T) => {
    if (out.length >= k && compare(item, out[out.length - 1]) >= 0) return
    // Binary search for the place after every item that is not greater.
    let lo = 0
    let hi = out.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (compare(out[mid], item) <= 0) lo = mid + 1
      else hi = mid
    }
    out.splice(lo, 0, item)
    if (out.length > k) out.pop()
  }
  for (const item of items) each(item)
  return out
}

/**
 * Walks [rows] and calls [visit]; gives the screen a turn when the work has run for a while. The rows are
 * a snapshot (an array that is replaced, never changed), so a write that comes in meanwhile does not disturb it.
 */
export async function scan<T>(rows: readonly T[], visit: (row: T, index: number) => void, slicer: TimeSlicer = new TimeSlicer()): Promise<void> {
  for (let i = 0; i < rows.length; i++) {
    if ((i & 1023) === 0 && slicer.due()) await slicer.rest()
    visit(rows[i], i)
  }
}
