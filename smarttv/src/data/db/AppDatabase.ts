/**
 * The catalog: what the IPTV provider offers, plus what TMDB says about it. All of it can be fetched
 * again, so a version without a migration simply starts over. What people made themselves is in [UserDatabase].
 *
 * Room keeps this in SQLite; here the tables are in memory (see Table.ts) and saved to IndexedDB as
 * snapshots (see Store.ts). Only the long texts of the titles stay on disk (see TitleTexts.ts). The sync is the only writer.
 */
import { openIdb, type Idb } from '../../kit/idb'
import {
  type ChannelEntity, type ChannelGroupEntity, type EpisodeEntity, type ProgrammeEntity, type TrendEntity, type CollectionEntity,
} from './Entities'
import { CatalogDao, ChannelDao, TrendDao } from './Daos'
import { GuideSoon } from './GuideSoon'
import { orDefault, orNull } from '../../kit/scope'
import { OtherTitles } from '../OtherTitles'
import { CATALOG_IDB_STORES, SnapshotStore, type RowMigration, type StoreOptions } from './Store'
import { ProgrammeTable, Table } from './Table'
import { TitleTexts, type TitleLite } from './TitleTexts'

export interface DatabaseOptions extends StoreOptions {
  /** Which IndexedDB to use; tests pass their own. */
  idb?: Idb
  /** How long after the last change the snapshot is saved (default 3 s). */
  saveDelayMs?: number
  rowsPerChunk?: number
  /** How long after opening the guide is read when nobody asked for it. */
  guideAfterMs?: number
  /** For tests of the upgrade path. */
  schema?: number
  migrations?: Record<number, RowMigration>
}

const DAY = 86_400_000
/** The first screen is drawn by then. */
const GUIDE_AFTER = 5000

export class AppDatabase {
  /**
   * The layout of the rows. Raise it with a step in [MIGRATIONS] (or let the catalog start over). The same as Room's
   * `version` up to 18; 19 is only here.
   */
  static readonly VERSION = 19
  static readonly NAME = 'boschtv2'

  /** Steps from one schema version to the next. The first web layout is Room's version 17. */
  static readonly MIGRATIONS: Record<number, RowMigration> = {
    // Film series ("Harry Potter", "John Wick"): which films belong together, asked of TMDB for films you watch.
    // Room's step creates the empty `collections` table; here a table missing from the snapshot starts
    // empty by itself, so every saved row of the other tables comes through as it was.
    17: (_table, rows) => rows,
    // The texts of the titles in blocks of their own. TitleTexts.split has moved them while reading; a new list here
    // has the titles written again without them.
    18: (table, rows) => (table === 'titles' ? rows.slice() : rows),
  }

  /** Each saved subscription has a catalog of its own, so switching between them needs no rebuilding. */
  static nameFor(subscription: number): string {
    return subscription === 0 ? AppDatabase.NAME : `${AppDatabase.NAME}-${subscription}`
  }

  readonly titleTable = new Table<TitleLite>('titles', (t) => t.key)
  /** The descriptions, cast and picture addresses that go with [titleTable]. */
  readonly texts: TitleTexts
  /** Saved together by series, so opening a series rewrites one chunk. */
  readonly episodeTable = new Table<EpisodeEntity>('episodes', (e) => e.id, { chunkKey: (e) => e.titleKey })
  readonly channelTable = new Table<ChannelEntity>('channels', (c) => String(c.id))
  readonly groupTable = new Table<ChannelGroupEntity>('channel_groups', (g) => g.id)
  readonly programmeTable = new ProgrammeTable<ProgrammeEntity>('programmes')
  readonly trendTable = new Table<TrendEntity>('trending', (t) => t.listId + '\u0000' + t.rank, { chunkKey: (t) => t.listId })
  readonly collectionTable = new Table<CollectionEntity>('collections', (c) => c.titleKey)

  private tables() {
    return [this.titleTable, this.episodeTable, this.channelTable, this.groupTable, this.programmeTable, this.trendTable, this.collectionTable]
  }

  private readonly daos = { catalog: new CatalogDao(this), channels: new ChannelDao(this), trends: new TrendDao(this) }

  private constructor(
    private readonly idb: Idb,
    private readonly store: SnapshotStore,
    /** What is on over the next two days: answers while the guide itself is still being read. */
    readonly soon: GuideSoon,
    /** What the provider has in the languages the viewer does not follow. */
    readonly others: OtherTitles,
  ) {
    this.texts = new TitleTexts(idb, this.titleTable)
  }

  private reading: Promise<void> | null = null
  /** The saved guide is in [programmeTable]. Until then it holds only a part, and nothing may be written to it. */
  guideRead = false

  /** Reads the saved guide when that hasn't been done, and waits for it. */
  guide(): Promise<void> {
    return (this.reading ??= this.store.loadLater().then(async () => {
      this.guideRead = true
      // Nothing new came in since yesterday: the slices would run out.
      if (this.programmeTable.size > 0 && !(await orDefault(true, () => this.soon.reaches(Date.now() + DAY)))) this.keepSoon()
    }))
  }

  private keepSoon(): void {
    void orNull(() => this.soon.write(this.programmeTable))
  }

  catalog(): CatalogDao {
    return this.daos.catalog
  }

  channels(): ChannelDao {
    return this.daos.channels
  }

  trends(): TrendDao {
    return this.daos.trends
  }

  /** False when IndexedDB is not usable here: the catalog then lives in memory only and is gone when the app closes. */
  get persistent(): boolean {
    return this.idb.persistent
  }

  get persistenceProblem(): string | null {
    return this.idb.fallbackReason ?? this.store.resetReason
  }

  /** Saving is behind (disk full or a failed write). */
  get saving(): { failing: boolean } {
    return { failing: this.store.failing }
  }

  /** Opens the catalog of [subscription] and reads what was saved. Never fails: at worst it starts empty. */
  static async create(subscription = 0, opts: DatabaseOptions = {}): Promise<AppDatabase> {
    const idb =
      opts.idb ??
      (await openIdb({
        name: AppDatabase.nameFor(subscription),
        version: 1,
        stores: CATALOG_IDB_STORES,
        onFallback: (r) => opts.onError && opts.onError(new Error(r), 'opening the catalog database'),
      }))
    const holder: { db?: AppDatabase } = {}
    const tablesOf = () => {
      const d = holder.db as AppDatabase
      return [d.titleTable, d.episodeTable, d.channelTable, d.groupTable, d.programmeTable, d.trendTable, d.collectionTable]
    }
    // The tables exist before the store that saves them; a tiny proxy lets the store be made first.
    const store = new SnapshotStore(idb, [], {
      ...opts,
      schema: opts.schema ?? AppDatabase.VERSION,
      migrations: opts.migrations ?? AppDatabase.MIGRATIONS,
      later: ['programmes'],
      onRead: (table, rows) => (table === 'titles' ? (holder.db as AppDatabase).texts.split(rows) : Promise.resolve(rows)),
      ready: (table) => (table === 'titles' ? (holder.db as AppDatabase).texts.ready() : null),
      onSaved: async (names) => {
        const d = holder.db as AppDatabase
        // What is left behind when this fails only takes a little room.
        if (names.has(d.titleTable.name)) await orNull(() => d.texts.tidy())
        // The guide itself is safe by now: when this fails, the next start just waits for the guide.
        if (names.has(d.programmeTable.name)) await orNull(() => d.soon.write(d.programmeTable))
      },
    })
    const db = new AppDatabase(idb, store, new GuideSoon(idb), new OtherTitles(idb))
    holder.db = db
    ;(store as unknown as { tables: unknown }).tables = tablesOf()
    await store.load()
    db.texts.start()
    store.attach()
    // The guide comes by itself, or as soon as somebody asks for more than what is on now.
    if (idb.persistent) setTimeout(() => void db.guide(), opts.guideAfterMs ?? GUIDE_AFTER)
    return db
  }

  /** Saves everything that changed now. */
  flush(): Promise<void> {
    return this.store.flush()
  }

  /** Saves the guide now. False when it could not be: then it is gone when the app closes. */
  async saveGuide(): Promise<boolean> {
    await this.guide()
    return this.store.saveNow(this.programmeTable.name)
  }

  async close(): Promise<void> {
    await this.store.close()
    this.idb.close()
  }

  /** Room's `clearAllTables()`. */
  async clearAllTables(): Promise<void> {
    await this.guide()
    this.tables().forEach((t) => t.clear())
    await orNull(() => this.others.clear())
    await this.flush()
  }

  /** Deletes the saved catalog of [subscription] (logging out, forgetting a subscription). */
  static deleteDatabase(subscription: number): Promise<void> {
    return new Promise<void>((resolve) => {
      if (typeof indexedDB === 'undefined') return resolve()
      const req = indexedDB.deleteDatabase(AppDatabase.nameFor(subscription))
      req.onsuccess = () => resolve()
      req.onerror = () => resolve()
      req.onblocked = () => resolve()
    })
  }
}
