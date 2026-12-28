import { describe, expect, it } from 'vitest'
import { IdbQuotaError, type Idb, type IdbStep } from '../../kit/idb'
import { AppDatabase } from './AppDatabase'
import { TitleCore, TitleEntity } from './Entities'

type Rec = Record<string, unknown>

/** A disk that outlives the app: what is written is copied, and writing can be made to fail or stop. */
class Disk implements Idb {
  readonly persistent = true
  readonly fallbackReason = null
  rows = new Map<string, { key: IDBValidKey; json: string }>()
  full = false
  /** The power is off: nothing is written any more, and nobody hears about it. */
  off = false
  /** Runs before every read, once. */
  beforeRead: (() => Promise<void>) | null = null

  private id = (store: string, key: IDBValidKey) => store + JSON.stringify(key)
  private keyOf = (store: string, v: Rec): IDBValidKey => (store === 'meta' ? (v.key as string) : [v.t as string, v.g as number, v.c as number])
  async get<T>(store: string, key: IDBValidKey): Promise<T | undefined> {
    const r = this.rows.get(this.id(store, key))
    return r ? (JSON.parse(r.json) as T) : undefined
  }
  async getMany<T>(store: string, keys: readonly IDBValidKey[]): Promise<Array<T | undefined>> {
    const out = await Promise.all(keys.map((k) => this.get<T>(store, k)))
    const wait = this.beforeRead
    this.beforeRead = null
    if (wait) await wait()
    return out
  }
  async getAll<T>(): Promise<T[]> { return [] }
  async getRange<T>(): Promise<T[]> { return [] }
  async count(): Promise<number> { return this.rows.size }
  put(store: string, value: unknown): Promise<void> { return this.batch([{ op: 'put', store, values: [value] }]) }
  putMany(store: string, values: readonly unknown[]): Promise<void> { return this.batch([{ op: 'put', store, values }]) }
  delete(store: string, key: IDBValidKey): Promise<void> { return this.batch([{ op: 'delete', store, keys: [key] }]) }
  deleteMany(store: string, keys: readonly IDBValidKey[]): Promise<void> { return this.batch([{ op: 'delete', store, keys }]) }
  async deleteRange(store: string, lower: IDBValidKey, upper: IDBValidKey): Promise<void> {
    const [t, , from] = lower as [string, number, number]
    const to = (upper as [string, number, number])[2]
    const gone = Array.from(this.rows.values()).map((r) => r.key).filter((k) => Array.isArray(k) && k[0] === t && (k[2] as number) >= from && (k[2] as number) <= to)
    await this.deleteMany(store, gone)
  }
  clear(store: string): Promise<void> { return this.batch([{ op: 'clear', store }]) }
  async batch(steps: ReadonlyArray<IdbStep>): Promise<void> {
    if (this.off) return
    if (this.full && steps.some((s) => s.op === 'put')) throw new IdbQuotaError()
    for (const s of steps) {
      if (s.op === 'clear') Array.from(this.rows.keys()).forEach((k) => { if (k.indexOf(s.store) === 0) this.rows.delete(k) })
      else if (s.op === 'delete') s.keys.forEach((k) => this.rows.delete(this.id(s.store, k)))
      else s.values.forEach((v) => {
        const key = this.keyOf(s.store, v as Rec)
        this.rows.set(this.id(s.store, key), { key, json: JSON.stringify(v) })
      })
    }
  }
  close(): void {}

  blocks(): Array<{ c: number; texts: Record<string, Rec> }> {
    return Array.from(this.rows.values()).map((r) => JSON.parse(r.json) as { t?: string; c: number; texts: Record<string, Rec> }).filter((r) => r.t === 'texts')
  }
  /** The same disk for the next start of the app, after the power went. */
  again(): Disk {
    const d = new Disk()
    d.rows = new Map(this.rows)
    return d
  }
}

const core = (i: number, o: Partial<TitleCore> = {}): TitleCore =>
  TitleCore({
    key: 'm:t' + i, kind: 0, sourceId: i, name: 'Film ' + i, search: 'film ' + i, year: 2020, poster: 'poster' + i, container: 'mkv', addedTs: i, rating: 6,
    lang: 0, pGenres: 1, services: 0, flags: 0, topRank: 0, alts: null, pPlot: 'plot ' + i, pBackdrop: null, gen: 1, coreHash: 1000 + i, ...o,
  })
const cores = (n: number, o: Partial<TitleCore> = {}) => Array.from({ length: n }, (_, i) => core(i, o))
const open = (idb: Idb, o = {}) => AppDatabase.create(0, { idb, saveDelayMs: 1e6, rowsPerChunk: 100, ...o })
const plot = async (db: AppDatabase, i: number) => (await db.catalog().title('m:t' + i))?.pPlot

describe('TitleTexts', () => {
  it('keeps the texts on disk, not in memory, and gives them back with the title', async () => {
    const disk = new Disk()
    const a = await open(disk)
    await a.catalog().upsertTitles(cores(100))
    await a.catalog().setDetail('m:t5', 'more', 'back', 2, 60, 'cast', 'director', 'trailer', 9)
    const before = await a.catalog().titles(['m:t5', 'm:t6'])
    await a.close()
    const b = await open(disk)
    expect(JSON.stringify(b.titleTable.values())).not.toMatch(/plot|poster\d|cast/)
    expect(await b.catalog().titles(['m:t5', 'm:t6'])).toEqual(before)
    expect(before[0]).toEqual(TitleEntity({
      ...core(5), genres: 3, dGenres: 2, dPlot: 'more', dBackdrop: 'back', durationSecs: 60, actors: 'cast', director: 'director', trailer: 'trailer', enriched: 1, detailAt: 9,
    }))
    expect((await b.catalog().rows({ sort: 'NEW', limit: 2 })).map((r) => [r.poster, r.plot])).toEqual([['poster99', 'plot 99'], ['poster98', 'plot 98']])
  })

  it('keeps the other titles of a block when one changes, also after a restart', async () => {
    const disk = new Disk()
    const a = await open(disk)
    await a.catalog().upsertTitles(cores(20))
    await a.close()
    const b = await open(disk)
    await b.catalog().setTmdbPoster('m:t3', 'tmdb')
    await b.catalog().upsertTitles([core(4, { pPlot: 'new' }), core(20)])
    await b.close()
    const c = await open(disk)
    for (let i = 0; i <= 20; i++) expect(await plot(c, i)).toBe(i === 4 ? 'new' : 'plot ' + i)
    expect((await c.catalog().title('m:t3'))!.tPoster).toBe('tmdb')
    expect((await c.catalog().title('m:t4'))!.poster).toBe('poster4')
  })

  it('answers which titles lack a poster, a description or a picture without reading them', async () => {
    const disk = new Disk()
    const db = await open(disk)
    await db.catalog().upsertTitles([core(1), core(2, { poster: '', pBackdrop: 'b' }), core(3, { poster: null, pPlot: null }), core(4, { pBackdrop: 'b' })])
    expect(await db.catalog().withoutPoster(0)).toEqual(['m:t2', 'm:t3'])
    expect(await db.catalog().withoutTmdb(9)).toEqual(['m:t3', 'm:t2', 'm:t4', 'm:t1'])
    expect((await db.catalog().toEnrich(9)).map((t) => t.key)).toEqual(['m:t3', 'm:t1', 'm:t4', 'm:t2'])
    await db.catalog().setTmdbPoster('m:t3', 'x')
    expect((await db.catalog().withoutTmdb(9))[0]).toBe('m:t2')
  })

  it('loses no change when several come at the same moment, with writes in between', async () => {
    const disk = new Disk()
    const a = await open(disk)
    await a.catalog().upsertTitles(cores(16))
    await a.close()
    const db = await open(disk)
    const dao = db.catalog()
    await Promise.all([
      dao.setDetail('m:t1', 'detail', null, 0, 0, 'cast', null, null, 1), dao.setLocalPlot('m:t1', 'eigen', 'nl'), db.flush(),
      dao.setTmdbPoster('m:t1', 'tmdb'), dao.setTmdbPoster('m:t2', 'two'), db.flush(), dao.title('m:t1'),
    ])
    await db.close()
    const t = (await (await open(disk)).catalog().titles(['m:t1', 'm:t2']))
    expect(t[0]).toMatchObject({ dPlot: 'detail', actors: 'cast', lPlot: 'eigen', lPlotLocale: 'nl', tPoster: 'tmdb', pPlot: 'plot 1' })
    expect(t[1]).toMatchObject({ tPoster: 'two', pPlot: 'plot 2' })
  })

  it('does not keep an old text that was read just before it was written', async () => {
    const disk = new Disk()
    const a = await open(disk)
    await a.catalog().upsertTitles(cores(8))
    await a.close()
    const db = await open(disk)
    await db.texts.flush()
    disk.beforeRead = async () => {
      await db.catalog().upsertTitles([core(1, { pPlot: 'new' })])
      await db.flush()
    }
    await db.catalog().title('m:t1')
    expect(await plot(db, 1)).toBe('new')
    await db.catalog().setTmdbPoster('m:t1', 'x')
    expect(await plot(db, 1)).toBe('new')
  })

  it('never has a title on disk that is newer than its texts, wherever the power goes', async () => {
    const base = new Disk()
    const first = await open(base)
    await first.catalog().upsertTitles(cores(40))
    await first.close()
    let whole = 0
    for (let stop = 0; stop < 40; stop++) {
      const disk = base.again()
      let writes = 0
      const batch = disk.batch.bind(disk)
      disk.batch = async (steps) => {
        if (writes++ >= stop) disk.off = true
        return batch(steps)
      }
      const db = await open(disk)
      await db.catalog().upsertTitles(Array.from({ length: 30 }, (_, i) => core(i + 20, { pPlot: 'new ' + (i + 20), coreHash: 5000 + i })))
      await db.catalog().deleteTitles(['m:t1', 'm:t2', 'm:t3'])
      await db.flush()
      const after = await open(disk.again())
      const hashes = new Map((await after.catalog().hashes()).map((h) => [h.key, h.coreHash]))
      expect(hashes.size).toBeGreaterThanOrEqual(40)
      if (hashes.size === 47) whole++
      for (const [k, h] of Array.from(hashes)) {
        const i = Number(k.slice(3))
        const p = await plot(after, i)
        if (h >= 5000) expect(p).toBe('new ' + i)
        else expect(['plot ' + i, 'new ' + i]).toContain(p)
      }
    }
    expect(whole).toBeGreaterThan(0)
  })

  it('has a title whose texts are gone fetched again', async () => {
    const disk = new Disk()
    const a = await open(disk)
    await a.catalog().upsertTitles(cores(3))
    await a.catalog().setTmdb('m:t1', 'p', null, 0, null, 'nl', null, 0, '', '', '', 77)
    await a.close()
    for (const [id, r] of Array.from(disk.rows)) if (r.json.indexOf('"texts"') > 0) disk.rows.delete(id)
    const b = await open(disk)
    expect(await b.catalog().title('m:t1')).toMatchObject({ name: 'Film 1', pPlot: null, poster: null })
    expect((await b.catalog().hashes())[1]).toEqual({ key: 'm:t1', coreHash: 0 })
    expect(await b.catalog().withoutTmdb(1)).toEqual(['m:t1'])
  })

  it('removes the texts of titles that are gone, and what a broken-off sync left behind', async () => {
    const disk = new Disk()
    const a = await open(disk)
    await a.catalog().upsertTitles(cores(24))
    await a.flush()
    await a.catalog().deleteTitles(cores(12).map((c) => c.key))
    expect(disk.blocks().length).toBe(3)
    await a.flush()
    expect(disk.blocks().map((b) => Object.keys(b.texts).length)).toEqual([4, 8])
    // Texts written, the titles not: the app was closed.
    await a.catalog().upsertTitles(Array.from({ length: 40 }, (_, i) => core(100 + i)))
    await a.texts.flush()
    expect(disk.blocks().length).toBe(7)
    const b = await open(disk.again())
    await b.texts.flush()
    expect(await b.catalog().titleCount()).toBe(12)
    expect(await plot(b, 20)).toBe('plot 20')
    await b.catalog().upsertTitles([core(200)])
    await b.close()
    await a.clearAllTables()
    expect(disk.blocks()).toEqual([])
  })

  it('goes on in memory when the disk is full, and saves everything once there is room', async () => {
    const disk = new Disk()
    const errors: unknown[] = []
    const a = await open(disk, { onError: (e: unknown) => errors.push(e) })
    disk.full = true
    await a.catalog().upsertTitles(cores(3000))
    expect(await plot(a, 2999)).toBe('plot 2999')
    await a.flush()
    expect(a.saving.failing).toBe(true)
    expect(errors.length).toBeGreaterThan(0)
    disk.full = false
    await a.catalog().upsertTitles([core(1, { pPlot: 'new' })])
    await a.close()
    const b = await open(disk)
    expect(await b.catalog().titleCount()).toBe(3000)
    expect([await plot(b, 1), await plot(b, 2999)]).toEqual(['new', 'plot 2999'])
  })

  it('takes over a catalog of an older version, also when that is broken off or the disk is full', async () => {
    // As version 18 saved it: whole titles, no blocks.
    const old = new Disk()
    const titles = cores(250).map((c) => TitleEntity({ ...c, tPoster: 'tmdb', enriched: 1, actors: 'cast' }))
    for (let c = 0; c < 3; c++) await old.put('chunks', { t: 'titles', g: 4, c, rows: titles.filter((_, i) => i % 3 === c) })
    await old.put('meta', { key: 'manifest', schema: 18, tables: { titles: { gen: 4, chunks: 3, rows: 250 } } })
    const check = async (db: AppDatabase) => {
      expect(db.persistenceProblem).toBeNull()
      const all = await db.catalog().titles(titles.map((t) => t.key))
      expect(all.length).toBe(250)
      all.forEach((t) => expect(t).toEqual(titles[t.sourceId]))
    }
    for (let stop = 0; stop < 12; stop++) {
      const disk = old.again()
      let writes = 0
      const batch = disk.batch.bind(disk)
      disk.batch = async (steps) => {
        if (writes++ >= stop) disk.off = true
        return batch(steps)
      }
      const broken = await open(disk)
      await broken.catalog().setTmdbPoster('m:t0', 'tmdb')
      await broken.flush()
      await check(await open(disk.again()))
    }
    const full = old.again()
    full.full = true
    const a = await open(full)
    await check(a)
    await a.catalog().setTmdbPoster('m:t0', 'tmdb')
    await a.flush()
    await check(await open(full.again()))
    full.full = false
    await a.catalog().setTmdbPoster('m:t0', 'tmdb')
    await a.close()
    await check(await open(full.again()))
  })
})
