/**
 * What is on over the next two days, saved apart from the guide in slices of two hours. The whole guide is by far
 * the biggest thing the app keeps, and reading it back takes a TV seconds; the first screen only needs what is on
 * now. So the app starts from one slice and reads the rest in the background (SnapshotStore's `later`).
 *
 * Room has no counterpart: SQLite reads only the rows a query asks for.
 */
import type { Idb, IdbStep } from '../../kit/idb'
import { TimeSlicer } from '../../kit/scope'
import type { ChannelGenres, ProgrammeEntity } from './Entities'
import { ProgrammeTable } from './Table'

const SLICE = 2 * 3600_000
/** How far ahead is kept: long enough for a TV that is switched on once a day. */
const SLICES = 24
/** Under which names it is in the `chunks` store of the catalog. */
const ROWS = 'soon'
const KINDS = 'soon-kinds'

interface Kept {
  key: string
  first: number
  last: number
}

/** The kinds of what starts in a slice: four numbers per programme, much quicker to read back than the rows. */
interface KindsRecord {
  channelId: Float64Array
  start: Float64Array
  stop: Float64Array
  genres: Float64Array
}

export class GuideSoon {
  private kept: Promise<Kept | null> | null = null
  private slice: Promise<ProgrammeTable<ProgrammeEntity> | null> | null = null
  private sliceAt = -1

  constructor(private readonly idb: Idb) {}

  private bounds(): Promise<Kept | null> {
    return (this.kept ??= this.idb.get<Kept>('meta', ROWS).then((it) => it ?? null))
  }

  /** Whether what is kept still reaches [time]. */
  async reaches(time: number): Promise<boolean> {
    const k = await this.bounds()
    return k !== null && Math.floor(time / SLICE) <= k.last
  }

  /** Everything that is on at some moment between [from] and [to]; null when that isn't one slice that is kept. */
  async on(from: number, to: number): Promise<ProgrammeTable<ProgrammeEntity> | null> {
    const at = Math.floor(from / SLICE)
    const k = await this.bounds()
    if (k === null || at < k.first || at > k.last || to > (at + 1) * SLICE) return null
    if (this.slice === null || this.sliceAt !== at) {
      this.sliceAt = at
      this.slice = this.idb.get<{ rows: ProgrammeEntity[] }>('chunks', [ROWS, 0, at]).then((rec) => {
        if (!rec) return null
        const table = new ProgrammeTable<ProgrammeEntity>(ROWS)
        table.restore(rec.rows)
        return table
      })
    }
    return this.slice
  }

  /** The kinds of everything that is on between [from] and [to] (ChannelDao.genresBetween); null when that isn't all kept. */
  async genres(from: number, to: number): Promise<ChannelGenres[] | null> {
    const at = Math.floor(from / SLICE)
    const last = Math.floor((to - 1) / SLICE)
    const k = await this.bounds()
    if (k === null || at < k.first || last > k.last) return null
    const now = await this.on(from, from + 1)
    if (now === null) return null
    const out: ChannelGenres[] = []
    // What has begun when this slice ends comes from its rows, the rest from the slice it starts in.
    now.forEachRow((row) => {
      const p = row as ProgrammeEntity
      if (p.stop > from && p.start < to) out.push({ channelId: p.channelId, genres: p.genres })
    })
    for (let s = at + 1; s <= last; s++) {
      const rec = await this.idb.get<KindsRecord>('chunks', [KINDS, 0, s])
      if (!rec) return null
      for (let i = 0; i < rec.start.length; i++) {
        if (rec.stop[i]! > from && rec.start[i]! < to) out.push({ channelId: rec.channelId[i]!, genres: rec.genres[i]! })
      }
    }
    return out
  }

  /** Written again from the whole [guide], after it was saved. */
  async write(guide: ProgrammeTable<ProgrammeEntity>, now: number = Date.now()): Promise<void> {
    const before = await this.idb.get<Kept>('meta', ROWS)
    const first = Math.floor(now / SLICE)
    const slicer = new TimeSlicer()
    const rows: ProgrammeEntity[][] = []
    const starts: ProgrammeEntity[][] = []
    for (let i = 0; i < SLICES; i++) {
      rows.push([])
      starts.push([])
    }
    for (const id of guide.channels()) {
      for (const p of guide.of(id)) {
        const from = Math.floor(p.start / SLICE) - first
        const to = Math.min(Math.floor((p.stop - 1) / SLICE) - first, SLICES - 1)
        for (let i = Math.max(from, 0); i <= to; i++) rows[i]!.push(p)
        if (from >= 0 && from < SLICES) starts[from]!.push(p)
      }
      if (slicer.due()) await slicer.rest()
    }
    const column = (list: ProgrammeEntity[], of: (p: ProgrammeEntity) => number): Float64Array => {
      const a = new Float64Array(list.length)
      for (let i = 0; i < list.length; i++) a[i] = of(list[i]!)
      return a
    }
    for (let i = 0; i < SLICES; i++) {
      await this.idb.put('chunks', { t: ROWS, g: 0, c: first + i, rows: rows[i] })
      const s = starts[i]!
      const kinds: KindsRecord = { channelId: column(s, (p) => p.channelId), start: column(s, (p) => p.start), stop: column(s, (p) => p.stop), genres: column(s, (p) => p.genres) }
      await this.idb.put('chunks', { t: KINDS, g: 0, c: first + i, ...kinds })
      if (slicer.due()) await slicer.rest()
    }
    const old: IDBValidKey[] = []
    if (before) for (let c = before.first; c <= before.last; c++) if (c < first || c >= first + SLICES) old.push([ROWS, 0, c], [KINDS, 0, c])
    const kept: Kept = { key: ROWS, first, last: first + SLICES - 1 }
    const steps: IdbStep[] = [{ op: 'put', store: 'meta', values: [kept] }]
    if (old.length > 0) steps.push({ op: 'delete', store: 'chunks', keys: old })
    await this.idb.batch(steps)
    this.kept = null
    this.slice = null
  }
}
