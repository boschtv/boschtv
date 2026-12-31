/**
 * Saving the tables to IndexedDB. Two ways, because the two databases are different:
 *
 *  - [SnapshotStore] is for the catalog: big tables that a sync rewrites. Every table is saved as chunks
 *    of a few thousand rows per record, so the app starts from what was saved without syncing. Rows go to a
 *    chunk by a hash of their key, so a change dirties one chunk and only that chunk is written again.
 *    Saving waits until things are quiet (the sync is the only writer and writes a lot). A new layout
 *    (a different number of chunks) is written as a new generation and switched over in one step, so an
 *    app that is closed in the middle of saving leaves the old snapshot whole.
 *  - [RowStore] is for what the user made: small tables, written through row by row (in one transaction per
 *    tick) so a changed bookmark is on disk almost at once.
 *
 * Neither ever stops the app: a failed write (disk full, storage gone) is reported to [StoreOptions.onError]
 * and the data stays in memory. It is tried again at the next change.
 */
import { TimeSlicer } from '../../kit/scope'
import { IdbQuotaError, type Idb, type IdbStep } from '../../kit/idb'
import type { Change, TableLike } from './Table'

export interface StoreOptions {
  /** Called with what went wrong and what was being done. */
  onError?(error: unknown, what: string): void
  /** The disk is full: what is in memory is not on disk. */
  onFull?(): void
}

/** Layout of the IndexedDB databases (not the schema of the rows). Raise it with an upgrade step in the database class. */
export const CATALOG_IDB_STORES = [
  { name: 'meta', keyPath: 'key' },
  { name: 'chunks', keyPath: ['t', 'g', 'c'] },
]

interface Manifest {
  /** The version of the rows' layout, like Room's `version`. */
  schema: number
  tables: Record<string, { gen: number; chunks: number; rows: number }>
}

interface ChunkRecord {
  t: string
  g: number
  c: number
  rows: object[]
}

/** A step that rewrites the rows of every table from one schema version to the next. */
export type RowMigration = (table: string, rows: object[]) => object[]

export interface SnapshotOptions extends StoreOptions {
  schema: number
  /** `migrations[n]` brings rows saved at schema n to schema n + 1. A missing step wipes the catalog (Room's fallbackToDestructiveMigration). */
  migrations?: Record<number, RowMigration>
  rowsPerChunk?: number
  /** How long after the last change the snapshot is saved. */
  saveDelayMs?: number
  /** Tables that [SnapshotStore.load] leaves for [SnapshotStore.loadLater]: too big to wait for when the app starts. */
  later?: readonly string[]
  /** Every chunk of saved rows passes through here before it goes into its table. */
  onRead?(table: string, rows: object[]): Promise<object[]>
  /**
   * What has to be on disk before the rows of [table] are: null when it is, else what to wait for. Asked again
   * after the wait, and the rows are gathered in the same turn as the null.
   */
  ready?(table: string): Promise<void> | null
  /** Called when these tables have been saved, before the next save starts. */
  onSaved?(tables: ReadonlySet<string>): Promise<void>
}

const BUCKETS = 4096

function hash32(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

interface Dirty {
  all: boolean
  buckets: Set<number>
}

export class SnapshotStore {
  private manifest: Manifest
  private dirty = new Map<string, Dirty>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private running: Promise<void> = Promise.resolve()
  private detach: Array<() => void> = []
  private closed = false
  private readonly rowsPerChunk: number
  private readonly delay: number
  /** Why the saved catalog was thrown away instead of read, if it was. */
  resetReason: string | null = null
  /** Saving is behind: set when the disk is full or a write failed, until a save works again. */
  failing = false

  /** Tables that were saved but not read back yet. Nothing may be written to them until [loadLater] is done. */
  private left: TableLike[] = []

  constructor(
    private readonly idb: Idb,
    private readonly tables: readonly TableLike[],
    private readonly opts: SnapshotOptions,
  ) {
    this.manifest = { schema: opts.schema, tables: {} }
    this.rowsPerChunk = opts.rowsPerChunk ?? 3000
    this.delay = opts.saveDelayMs ?? 3000
  }

  /** Reads what was saved into the tables. Never throws: an unreadable snapshot is dropped and the app syncs again. */
  async load(): Promise<void> {
    const slice = new TimeSlicer()
    try {
      const saved = await this.idb.get<Manifest & { key: string }>('meta', 'manifest')
      if (saved) {
        let rows: Record<string, object[]> | null = {}
        let from = saved.schema
        // The tables a step rewrote: only those are written again. A step that leaves a table as it was
        // (a new table, as in 17 to 18) costs no rewrite of a big catalog on a slow TV.
        const migrated = new Set<string>()
        if (from > this.opts.schema) {
          rows = null
          this.resetReason = `saved by a newer version (schema ${from})`
        } else {
          const read: Record<string, object[]> = {}
          for (const t of this.tables) {
            const m = saved.tables[t.name]
            if (!m) continue
            // Rows from an older version go through the steps below, all tables together.
            if (from === this.opts.schema && this.opts.later && this.opts.later.indexOf(t.name) >= 0) {
              this.left.push(t)
              continue
            }
            const all: object[] = []
            for (let c = 0; c < m.chunks; c++) {
              const rec = await this.idb.get<ChunkRecord>('chunks', [t.name, m.gen, c])
              const got = rec ? (this.opts.onRead ? await this.opts.onRead(t.name, rec.rows) : rec.rows) : []
              for (let i = 0; i < got.length; i++) all.push(got[i])
              if (slice.due()) await slice.rest()
            }
            read[t.name] = all
          }
          rows = read
          while (from < this.opts.schema) {
            const step = this.opts.migrations ? this.opts.migrations[from] : undefined
            if (!step) {
              rows = null
              this.resetReason = `no way to bring schema ${from} to ${this.opts.schema}`
              break
            }
            const next: Record<string, object[]> = {}
            Object.keys(rows).forEach((name) => {
              next[name] = step(name, rows![name])
              if (next[name] !== rows![name]) migrated.add(name)
            })
            rows = next
            from++
          }
        }
        if (rows) {
          this.manifest = { schema: saved.schema, tables: saved.tables }
          for (const t of this.tables) {
            if (rows[t.name]) t.restore(rows[t.name])
          }
          // Written again in the new layout. The manifest says the new schema with the next save; until
          // then the old snapshot is read through the same steps again.
          this.tables.forEach((t) => { if (migrated.has(t.name)) this.mark(t.name, null) })
        } else {
          // The old snapshot is not usable: start empty (and clear it on disk with the first save).
          this.manifest = { schema: this.opts.schema, tables: {} }
          await this.idb.batch([{ op: 'clear', store: 'chunks' }, { op: 'clear', store: 'meta' }])
        }
      }
    } catch (e) {
      this.report(e, 'reading the saved catalog')
      this.resetReason = 'the saved catalog could not be read'
      this.tables.forEach((t) => t.wipe())
      this.left = []
      this.manifest = { schema: this.opts.schema, tables: {} }
    }
  }

  /** Reads the tables [load] left, a chunk at a time: the screen and the remote get their turn in between. Never throws. */
  async loadLater(): Promise<void> {
    const slice = new TimeSlicer()
    for (const t of this.left) {
      const m = this.manifest.tables[t.name]!
      try {
        for (let c = 0; c < m.chunks && !this.closed; c++) {
          const rec = await this.idb.get<ChunkRecord>('chunks', [t.name, m.gen, c])
          if (rec) t.restore(rec.rows)
          if (slice.due()) await slice.rest()
        }
      } catch (e) {
        if (this.closed) break
        this.report(e, 'reading the saved ' + t.name)
        t.wipe()
        this.mark(t.name, null)
      }
    }
    this.left = []
  }

  /** Starts watching the tables: from here on a change is saved a moment later. */
  attach(): void {
    for (const t of this.tables) {
      this.detach.push(t.onChange((c: Change) => this.mark(t.name, c.kind === 'clear' ? null : (c as { row: object }).row, t)))
    }
  }

  private mark(name: string, row: object | null, table?: TableLike): void {
    let d = this.dirty.get(name)
    if (!d) {
      d = { all: false, buckets: new Set() }
      this.dirty.set(name, d)
    }
    if (row === null || !table) d.all = true
    else d.buckets.add(hash32(table.chunkKey(row)) % BUCKETS)
    this.schedule()
  }

  private schedule(): void {
    if (this.closed || this.timer !== null) return
    this.timer = setTimeout(() => {
      this.timer = null
      this.running = this.running.then(() => this.save())
    }, this.delay)
  }

  /** Saves everything that changed now, and waits until it is on disk. */
  async flush(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    // Changes that arrive while saving are saved by the next round.
    do {
      this.running = this.running.then(() => this.save())
      await this.running
    } while (this.dirty.size > 0 && !this.failing)
  }

  /** Saves now, until what [table] holds is on disk. False when that could not be done. */
  async saveNow(table: string): Promise<boolean> {
    do {
      if (this.timer !== null) {
        clearTimeout(this.timer)
        this.timer = null
      }
      this.running = this.running.then(() => this.save())
      await this.running
    } while (this.dirty.has(table) && !this.failing)
    return !this.failing
  }

  async close(): Promise<void> {
    await this.flush()
    this.closed = true
    if (this.timer !== null) clearTimeout(this.timer)
    this.detach.forEach((d) => d())
    this.detach = []
  }

  private async save(): Promise<void> {
    if (!this.dirty.size) return
    const batch = this.dirty
    this.dirty = new Map()
    const slice = new TimeSlicer()
    try {
      const manifest: Manifest = { schema: this.opts.schema, tables: { ...this.manifest.tables } }
      for (const t of this.tables) {
        const d = batch.get(t.name)
        if (!d) continue
        for (let wait = this.ready(t.name); wait !== null; wait = this.ready(t.name)) await wait
        const m = manifest.tables[t.name]
        const total = t.size
        const rebuild =
          d.all || !m || total > m.chunks * this.rowsPerChunk * 2 || (m.chunks > 1 && total < (m.chunks * this.rowsPerChunk) / 4)
        if (rebuild) manifest.tables[t.name] = await this.rebuild(t, m, slice)
        else {
          await this.writeChunks(t, m, d, slice)
          manifest.tables[t.name] = { gen: m.gen, chunks: m.chunks, rows: total }
        }
      }
      await this.idb.put('meta', { key: 'manifest', ...manifest })
      this.manifest = manifest
      this.failing = false
      if (this.opts.onSaved) await this.opts.onSaved(new Set(Array.from(batch.keys())))
    } catch (e) {
      // Everything of this round goes back to be saved again.
      batch.forEach((d, name) => {
        const now = this.dirty.get(name)
        if (!now) this.dirty.set(name, d)
        else {
          now.all = now.all || d.all
          d.buckets.forEach((b) => now.buckets.add(b))
        }
      })
      this.failing = true
      if (e instanceof IdbQuotaError && this.opts.onFull) this.opts.onFull()
      this.report(e, 'saving the catalog')
    }
  }

  private ready(table: string): Promise<void> | null {
    return this.opts.ready ? this.opts.ready(table) : null
  }

  private async rebuild(t: TableLike, old: Manifest['tables'][string] | undefined, slice: TimeSlicer): Promise<Manifest['tables'][string]> {
    const total = t.size
    const n = Math.max(1, Math.ceil(total / this.rowsPerChunk))
    const gen = (old ? old.gen : 0) + 1
    const chunks: object[][] = []
    for (let i = 0; i < n; i++) chunks.push([])
    t.forEachRow((row) => {
      chunks[(hash32(t.chunkKey(row)) % BUCKETS) % n].push(row)
    })
    for (let c = 0; c < n; c++) {
      if (chunks[c].length) await this.idb.put('chunks', { t: t.name, g: gen, c, rows: chunks[c] } as ChunkRecord)
      if (slice.due()) await slice.rest()
    }
    const fresh = { gen, chunks: n, rows: total }
    // Switch over, and drop the old generation, in one transaction with the new manifest entry.
    const steps: IdbStep[] = []
    if (old) {
      const keys: IDBValidKey[] = []
      for (let c = 0; c < old.chunks; c++) keys.push([t.name, old.gen, c])
      steps.push({ op: 'delete', store: 'chunks', keys })
    }
    const next: Manifest = { schema: this.opts.schema, tables: { ...this.manifest.tables, [t.name]: fresh } }
    steps.push({ op: 'put', store: 'meta', values: [{ key: 'manifest', ...next }] })
    await this.idb.batch(steps)
    this.manifest = next
    return fresh
  }

  private async writeChunks(t: TableLike, m: Manifest['tables'][string], d: Dirty, slice: TimeSlicer): Promise<void> {
    const want = new Set<number>()
    d.buckets.forEach((b) => want.add(b % m.chunks))
    const rows = new Map<number, object[]>()
    want.forEach((c) => rows.set(c, []))
    t.forEachRow((row) => {
      const c = (hash32(t.chunkKey(row)) % BUCKETS) % m.chunks
      const list = rows.get(c)
      if (list) list.push(row)
    })
    for (const c of Array.from(want)) {
      const list = rows.get(c) as object[]
      const key: IDBValidKey = [t.name, m.gen, c]
      if (list.length) await this.idb.put('chunks', { t: t.name, g: m.gen, c, rows: list } as ChunkRecord)
      else await this.idb.delete('chunks', key)
      if (slice.due()) await slice.rest()
    }
  }

  private report(e: unknown, what: string): void {
    if (this.opts.onError) this.opts.onError(e, what)
  }
}

// ---- row by row ------------------------------------------------------------------------------------

/** The stores of the user database: one per table, keyed as the table says, plus `meta` for counters. */
export interface RowStoreSpec {
  name: string
  keyPath: string | string[]
}

export class RowStore {
  private pending = new Map<string, { cleared: boolean; rows: Map<string, { key: IDBValidKey; row: object | null }> }>()
  private scheduled = false
  private chain: Promise<void> = Promise.resolve()
  private detach: Array<() => void> = []
  failing = false

  constructor(
    private readonly idb: Idb,
    private readonly tables: readonly TableLike[],
    private readonly opts: StoreOptions = {},
  ) {}

  async load(): Promise<void> {
    for (const t of this.tables) {
      try {
        t.restore(await this.idb.getAll<object>(t.name))
      } catch (e) {
        this.report(e, 'reading ' + t.name)
      }
    }
  }

  attach(): void {
    for (const t of this.tables) {
      this.detach.push(
        t.onChange((c) => {
          let p = this.pending.get(t.name)
          if (!p) {
            p = { cleared: false, rows: new Map() }
            this.pending.set(t.name, p)
          }
          if (c.kind === 'clear') {
            p.cleared = true
            p.rows.clear()
          } else {
            const key = t.idbKey(c.row)
            p.rows.set(JSON.stringify(key), { key, row: c.kind === 'put' ? c.row : null })
          }
          this.schedule()
        }),
      )
    }
  }

  private schedule(): void {
    if (this.scheduled) return
    this.scheduled = true
    Promise.resolve().then(() => {
      this.scheduled = false
      this.chain = this.chain.then(() => this.write())
    })
  }

  /** Waits until everything changed so far is on disk. */
  async flush(): Promise<void> {
    this.schedule()
    await Promise.resolve()
    await this.chain
    // A write that came in while writing.
    while (this.pending.size) {
      this.chain = this.chain.then(() => this.write())
      await this.chain
      if (this.failing) break
    }
  }

  async close(): Promise<void> {
    await this.flush()
    this.detach.forEach((d) => d())
    this.detach = []
  }

  private async write(): Promise<void> {
    if (!this.pending.size) return
    const batch = this.pending
    this.pending = new Map()
    const steps: IdbStep[] = []
    batch.forEach((p, store) => {
      if (p.cleared) steps.push({ op: 'clear', store })
      const puts: object[] = []
      const dels: IDBValidKey[] = []
      p.rows.forEach((e) => (e.row === null ? dels.push(e.key) : puts.push(e.row)))
      if (dels.length) steps.push({ op: 'delete', store, keys: dels })
      if (puts.length) steps.push({ op: 'put', store, values: puts })
    })
    try {
      await this.idb.batch(steps)
      this.failing = false
    } catch (e) {
      // Back in line, unless something newer was written for the same row meanwhile.
      batch.forEach((p, store) => {
        let now = this.pending.get(store)
        if (!now) {
          now = { cleared: false, rows: new Map() }
          this.pending.set(store, now)
        }
        if (p.cleared) now.cleared = true
        p.rows.forEach((e, k) => {
          if (!now!.rows.has(k)) now!.rows.set(k, e)
        })
      })
      this.failing = true
      if (e instanceof IdbQuotaError && this.opts.onFull) this.opts.onFull()
      this.report(e, 'saving your data')
    }
  }

  private report(e: unknown, what: string): void {
    if (this.opts.onError) this.opts.onError(e, what)
  }
}
