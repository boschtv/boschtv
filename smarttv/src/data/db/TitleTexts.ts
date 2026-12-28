/**
 * The long texts of the titles (descriptions, cast, addresses of pictures), kept on disk and read when a title is
 * shown. They are most of what a catalog of 150,000 titles weighs, and a TV has little memory to give; what is
 * filtered and sorted on stays in memory ([TitleLite]). Room has no counterpart: SQLite reads only the rows a
 * query asks for.
 *
 *  - Texts are saved in blocks of a few titles, in the order they came in. A title remembers its block ([TitleLite.at]).
 *  - A changed text waits in memory until it is written ([flush]). Texts are always on disk before the title that
 *    goes with them ([ready]): a title whose fingerprint is newer than its texts would never be filled in again.
 *  - A title whose texts are gone anyway is marked so that the next sync and the next lookup fetch them again.
 */
import type { Idb } from '../../kit/idb'
import { orNull } from '../../kit/scope'
import type { TitleEntity } from './Entities'
import type { Table } from './Table'

const FIELDS = [
  'poster', 'alts', 'pPlot', 'pBackdrop', 'dPlot', 'lPlot', 'lPlotLocale', 'dBackdrop', 'actors', 'director', 'trailer',
  'tPoster', 'tBackdrop', 'tLogo', 'tCard', 'tAlt',
] as const

type TextField = (typeof FIELDS)[number]
/** Only the fields that have a value: what is left out is null. */
export type TitleText = { [K in TextField]?: string }

/** A title as it is kept in memory. */
export interface TitleLite extends Omit<TitleEntity, TextField> {
  /** The block its texts are in; 0 = it has none. */
  at: number
  /** What there is among the texts, for the queries that ask: [HAS_POSTER] and so on. */
  has: number
}

/** The provider's own poster. */
export const HAS_POSTER = 1
export const HAS_TMDB_POSTER = 2
export const HAS_PLOT = 4
export const HAS_BACKDROP = 8

/** Under which name the blocks are in the `chunks` store of the catalog. */
const STORE = 'chunks'
const NAME = 'texts'
const PER_BLOCK = 8
/** So many changed texts are written at once, without waiting for the next save. */
const WAITING = 2000
/** Blocks written in one transaction. */
const PER_WRITE = 250
/** Blocks kept in memory after reading: what is on the screen and around it. */
const KEPT = 500

interface Block {
  t: string
  g: number
  c: number
  texts: Record<string, TitleText>
}

const NONE: TitleText = {}
const key = (block: number): IDBValidKey => [NAME, 0, block]

/** The texts among the fields of [of]. */
export function textOf(of: Partial<TitleEntity>): TitleText {
  const out: TitleText = {}
  for (const f of FIELDS) {
    const v = of[f]
    if (v !== null && v !== undefined) out[f] = v
  }
  return out
}

function flagsOf(x: TitleText): number {
  return (x.poster ? HAS_POSTER : 0) | (x.tPoster ? HAS_TMDB_POSTER : 0) |
    ((x.lPlot ?? x.dPlot ?? x.pPlot) !== undefined ? HAS_PLOT : 0) |
    ((x.dBackdrop ?? x.pBackdrop ?? x.tBackdrop) !== undefined ? HAS_BACKDROP : 0)
}

/** [t] without its texts. Every field by name: rows of one shape take the least memory. */
function lite(t: Omit<TitleEntity, TextField>, at: number, has: number): TitleLite {
  return {
    key: t.key, kind: t.kind, sourceId: t.sourceId, name: t.name, search: t.search, year: t.year, container: t.container,
    addedTs: t.addedTs, rating: t.rating, lang: t.lang, pGenres: t.pGenres, services: t.services, flags: t.flags, topRank: t.topRank,
    gen: t.gen, genres: t.genres, dGenres: t.dGenres, durationSecs: t.durationSecs, enriched: t.enriched, detailAt: t.detailAt,
    tGenres: t.tGenres, tmdbAt: t.tmdbAt, tRuntime: t.tRuntime, coreHash: t.coreHash, at, has,
  }
}

/** [t] without its texts, for [TitleTexts.edit]. */
export function bare(t: TitleEntity): Omit<TitleLite, 'at' | 'has'> {
  return lite(t, 0, 0)
}

/** The whole title again, as Room gives it. */
export function whole(t: TitleLite, x: TitleText): TitleEntity {
  return {
    key: t.key, kind: t.kind, sourceId: t.sourceId, name: t.name, search: t.search, year: t.year, poster: x.poster ?? null,
    container: t.container, addedTs: t.addedTs, rating: t.rating, lang: t.lang, pGenres: t.pGenres, services: t.services, flags: t.flags,
    topRank: t.topRank, alts: x.alts ?? null, pPlot: x.pPlot ?? null, pBackdrop: x.pBackdrop ?? null, gen: t.gen, genres: t.genres,
    dGenres: t.dGenres, dPlot: x.dPlot ?? null, lPlot: x.lPlot ?? null, lPlotLocale: x.lPlotLocale ?? null, dBackdrop: x.dBackdrop ?? null,
    durationSecs: t.durationSecs, actors: x.actors ?? null, director: x.director ?? null, trailer: x.trailer ?? null, enriched: t.enriched,
    detailAt: t.detailAt, tPoster: x.tPoster ?? null, tGenres: t.tGenres, tBackdrop: x.tBackdrop ?? null, tmdbAt: t.tmdbAt,
    tRuntime: t.tRuntime, tLogo: x.tLogo ?? null, tCard: x.tCard ?? null, tAlt: x.tAlt ?? null, coreHash: t.coreHash,
  }
}

export class TitleTexts {
  /** Changed, and not on disk yet. */
  private waiting = new Map<string, { at: number; text: TitleText }>()
  /** Read lately, the oldest first. */
  private kept = new Map<number, Record<string, TitleText>>()
  private next = 1
  private room = 0
  /** Blocks given out that were never written: there is nothing on disk to keep. */
  private unwritten = new Set<number>()
  /** Blocks with texts of titles that are gone; [saved] once the disk knows those titles are gone. */
  private stale = new Set<number>()
  private saved = new Set<number>()
  /** Counts the writes, so a block that was read just before one is not kept. */
  private writes = 0
  private chain: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly idb: Idb,
    private readonly titles: Table<TitleLite>,
  ) {}

  /** What was saved has been read into the table: from here on this follows it. */
  start(): void {
    let top = 0
    this.titles.forEachRow((r) => {
      top = Math.max(top, (r as TitleLite).at)
    })
    if (top === 0) {
      this.waiting.clear()
      this.unwritten.clear()
    }
    this.next = top + 1
    this.room = 0
    // Written for titles that were never saved: the app was closed in the middle of a sync.
    void this.alone(() => orNull(() => this.idb.deleteRange(STORE, key(top + 1), key(Number.MAX_SAFE_INTEGER))))
    this.titles.onChange((c) => {
      if (c.kind === 'remove') {
        const row = c.row as TitleLite
        this.waiting.delete(row.key)
        if (row.at > 0) this.stale.add(row.at)
      } else if (c.kind === 'clear') {
        this.waiting.clear()
        for (let i = 1; i < this.next; i++) this.stale.add(i)
      }
    })
  }

  /** Rows as an older version saved them, with the texts still in them: the texts go to blocks. */
  async split(rows: readonly object[]): Promise<object[]> {
    return this.alone(async () => {
      const out = rows.map((r) => {
        const t = r as TitleEntity & Partial<TitleLite>
        if (t.at !== undefined) return t
        const text = textOf(t)
        const has = flagsOf(text)
        const at = this.place(text)
        if (at > 0) this.waiting.set(t.key, { at, text })
        return lite(t, at, has)
      })
      // Not written (the disk is full): they wait, and the old rows stay on disk until they are.
      await orNull(() => this.write())
      return out
    })
  }

  /** The titles [rows] with their texts, in the same order. */
  async fill(rows: readonly TitleLite[]): Promise<TitleEntity[]> {
    const texts = await this.read(rows)
    return rows.map((r) => whole(r, texts.get(r.key) ?? NONE))
  }

  /**
   * Changes titles and their texts. [change] gets the title as it is now (undefined: not stored) and its texts,
   * and gives the new title and texts, or null to leave it. One change at a time, so none is lost.
   */
  async edit(
    keys: readonly string[],
    change: (row: TitleLite | undefined, text: TitleText, index: number) => { row: Omit<TitleLite, 'at' | 'has'>; text: TitleText } | null,
  ): Promise<void> {
    await this.alone(async () => {
      const had: TitleLite[] = []
      keys.forEach((k) => {
        const row = this.titles.get(k)
        if (row) had.push(row)
      })
      const texts = had.length > 0 ? await this.read(had) : null
      keys.forEach((k, i) => {
        let row = this.titles.get(k)
        const now = this.waiting.get(k)
        let text: TitleText | undefined = now ? now.text : undefined
        if (row && !text) {
          text = row.at === 0 ? NONE : texts!.get(k)
          if (!text) row = lost(row)
        }
        const to = change(row, text ?? NONE, i)
        if (!to) return
        const at = row && row.at > 0 ? row.at : this.place(to.text)
        if (at > 0) this.waiting.set(k, { at, text: to.text })
        this.titles.set(lite(to.row, at, flagsOf(to.text)))
      })
    })
    // A write that fails is reported by the save that follows; the texts wait until then.
    if (this.waiting.size >= WAITING) await orNull(() => this.flush())
  }

  /** Asked right before the titles are saved: null when all their texts are on disk, else what to wait for. */
  ready(): Promise<void> | null {
    if (this.waiting.size > 0) return this.flush()
    this.stale.forEach((b) => this.saved.add(b))
    this.stale.clear()
    return null
  }

  /** Writes what waits. */
  flush(): Promise<void> {
    return this.alone(() => this.write())
  }

  /** The titles are saved: the texts of the ones that are gone can go. */
  tidy(): Promise<void> {
    return this.alone(async () => {
      const blocks = Array.from(this.saved)
      for (let i = 0; i < blocks.length; i += PER_WRITE) {
        const part = blocks.slice(i, i + PER_WRITE)
        const recs = await this.idb.getMany<Block>(STORE, part.map(key))
        const put: Block[] = []
        const gone: IDBValidKey[] = []
        recs.forEach((rec) => {
          if (!rec) return
          const texts: Record<string, TitleText> = {}
          let n = 0
          Object.keys(rec.texts).forEach((k) => {
            const row = this.titles.get(k)
            if (!row || row.at !== rec.c) return
            texts[k] = rec.texts[k]!
            n++
          })
          if (n === 0) gone.push(key(rec.c))
          else put.push({ ...rec, texts })
        })
        this.writes++
        await this.idb.batch([{ op: 'delete', store: STORE, keys: gone }, { op: 'put', store: STORE, values: put }])
        part.forEach((b) => {
          this.kept.delete(b)
          this.saved.delete(b)
        })
      }
    })
  }

  private alone<T>(work: () => Promise<T>): Promise<T> {
    const p = this.chain.then(work)
    this.chain = p.catch(() => undefined)
    return p
  }

  /** The block for a new title's texts; 0 when it has none. */
  private place(text: TitleText): number {
    if (Object.keys(text).length === 0) return 0
    if (this.room === 0) {
      this.unwritten.add(this.next++)
      this.room = PER_BLOCK
    }
    this.room--
    return this.next - 1
  }

  private async write(): Promise<void> {
    const blocks = new Map<number, Record<string, TitleText>>()
    this.waiting.forEach((w, k) => {
      let b = blocks.get(w.at)
      if (!b) blocks.set(w.at, (b = {}))
      b[k] = w.text
    })
    // A block is written whole the first time: what comes next starts another one.
    this.room = 0
    const all = Array.from(blocks.keys())
    for (let i = 0; i < all.length; i += PER_WRITE) {
      const part = all.slice(i, i + PER_WRITE)
      const old = part.filter((b) => !this.unwritten.has(b))
      const recs = old.length > 0 ? await this.idb.getMany<Block>(STORE, old.map(key)) : []
      const before = new Map<number, Record<string, TitleText>>()
      recs.forEach((rec) => {
        if (rec) before.set(rec.c, rec.texts)
      })
      const values = part.map((c): Block => ({ t: NAME, g: 0, c, texts: { ...before.get(c), ...blocks.get(c)! } }))
      this.writes++
      await this.idb.putMany(STORE, values)
      values.forEach((v) => {
        this.unwritten.delete(v.c)
        if (this.kept.has(v.c)) this.kept.set(v.c, v.texts)
        Object.keys(blocks.get(v.c)!).forEach((k) => {
          const w = this.waiting.get(k)
          if (w && w.text === v.texts[k]) this.waiting.delete(k)
        })
      })
    }
  }

  /** The texts of [rows]; a title that isn't in the answer has lost them. */
  private async read(rows: readonly TitleLite[]): Promise<Map<string, TitleText>> {
    const out = new Map<string, TitleText>()
    const from: TitleLite[] = []
    const blocks = new Map<number, Record<string, TitleText>>()
    const missing = new Set<number>()
    rows.forEach((r) => {
      const w = this.waiting.get(r.key)
      if (w) out.set(r.key, w.text)
      else if (r.at > 0) {
        from.push(r)
        const have = this.kept.get(r.at)
        if (have) {
          blocks.set(r.at, have)
          this.kept.delete(r.at)
          this.kept.set(r.at, have)
        } else missing.add(r.at)
      }
    })
    if (from.length === 0) return out
    if (missing.size > 0) {
      const want = Array.from(missing)
      try {
        // Written meanwhile: read again, or an old text would be kept.
        for (let turn = 0; turn < 4; turn++) {
          const w = this.writes
          const recs = await this.idb.getMany<Block>(STORE, want.map(key))
          recs.forEach((rec, i) => blocks.set(want[i]!, rec ? rec.texts : {}))
          if (w !== this.writes) continue
          recs.forEach((rec) => {
            if (rec) this.kept.set(rec.c, rec.texts)
          })
          break
        }
      } catch (_e) {
        // The disk doesn't answer: the title shows without its texts, and is asked again next time.
        from.forEach((r) => {
          const b = blocks.get(r.at)
          if (b && b[r.key]) out.set(r.key, b[r.key]!)
        })
        return out
      }
      let over = this.kept.size - KEPT
      if (over > 0) {
        for (const b of Array.from(this.kept.keys())) {
          if (over-- <= 0) break
          this.kept.delete(b)
        }
      }
    }
    from.forEach((r) => {
      const w = this.waiting.get(r.key)
      const text = w ? w.text : blocks.get(r.at)![r.key]
      if (text) out.set(r.key, text)
      else if (this.titles.get(r.key) === r) this.titles.set({ ...lost(r), at: 0, has: 0 })
    })
    return out
  }
}

/** Not the same as what the provider has, and never looked up: everything is fetched again. */
function lost(row: TitleLite): TitleLite {
  return { ...row, coreHash: 0, tmdbAt: 0, enriched: 0, detailAt: 0 }
}
