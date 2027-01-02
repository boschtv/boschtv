/**
 * What the people on this TV made themselves: profiles, history, My List, thumbs, favourite channels (UserDatabase.kt).
 *
 * Kept apart from the catalog ([AppDatabase]), which can be thrown away and fetched again at any time.
 * This one cannot: a change to these tables always comes with a written upgrade step (see [UserDatabase.upgrade]),
 * and nothing here is tied to the IPTV provider or cleared on logging out. The tables are small: all in
 * memory, loaded at start, and every change is written to IndexedDB at once (one transaction per tick).
 */
import { Clock } from '../../kit/clock'
import { compareBy, compareByDescending, sortedWith } from '../../kit/collections'
import type { StateFlow } from '../../kit/flow'
import { openIdb, type Idb } from '../../kit/idb'
import type { EpisodeEntity } from './Entities'
import { LiveUserDao, type ChannelSettingEntity, type CopyFactEntity, type LiveHistoryEntity, type LiveSavedEntity, type ReminderEntity } from './LiveUser'
import { RowStore, type StoreOptions } from './Store'
import { Table, observe } from './Table'

/**
 * One person on this TV. History, My List, thumbs and favourite channels belong to a profile, so each
 * person gets their own "Continue watching" and recommendations. The avatar is an emoji on one of the
 * gradients in `ui/Profiles` ([color] is its index).
 */
export interface ProfileEntity {
  /** 0 = not stored yet: the database gives it the next number (Room's autoGenerate). */
  id: number
  name: string
  avatar: string
  color: number
  createdAt: number
  /** A child's profile: Home, Films, Series and Search only show titles from children's categories. */
  kids: boolean
  /** Who this is on every TV of the household; [id] only counts on this one. Never changes. */
  syncId: string
  /** When the name, avatar, colour or kids switch was last changed. */
  changedAt: number
  /** Where it stands among the others, from 1; 0: never put anywhere, so after those that were, in the order they were made. */
  place: number
  /** When it was put there: a time of its own, so that a new name does not undo it. */
  placedAt: number
}

/** 32 hexadecimal characters, as on Android. */
export function newSyncId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16))
  let s = ''
  for (let i = 0; i < b.length; i++) s += (b[i] + 256).toString(16).slice(1)
  return s
}

export function ProfileEntity(init: Pick<ProfileEntity, 'name' | 'avatar' | 'color'> & Partial<ProfileEntity>): ProfileEntity {
  const createdAt = init.createdAt ?? Clock.now()
  return { id: 0, createdAt, kids: false, syncId: init.syncId ?? newSyncId(), changedAt: createdAt, place: 0, placedAt: 0, ...init }
}

/**
 * Playback position per profile and film or episode. Finished rows are kept: they feed the recommendations.
 *
 * Nothing in the key belongs to the IPTV provider (see [ContentIds]), so the history is still right after
 * a switch to another provider: the video itself is looked up in the catalog at the moment of playing.
 */
export interface ProgressEntity {
  profileId: number
  /** ContentIds.movie / ContentIds.episode */
  contentId: string
  titleKey: string
  /** both set for an episode, both null for a film */
  season: number | null
  number: number | null
  /** "S1 · A2 · Titel" */
  label: string | null
  image: string | null
  /** chosen film version; only used while the catalog still has it */
  streamId: number | null
  container: string | null
  positionMs: number
  durationMs: number
  finished: boolean
  updatedAt: number
  /**
   * When somebody did this. [updatedAt] is what the app shows and sorts by, and differs on purpose: an
   * earlier episode ticked off keeps an old one. Two TVs compare this one. [SUGGESTED]: nobody did
   * anything, the app put the next episode ready, so whatever another TV knows of it wins.
   */
  changedAt: number
  /** When it was finished, or when that was taken off again; 0: neither. Two devices compare this one for the checkmark. */
  markedAt: number
}

/** `ProgressEntity.SUGGESTED`. */
export const SUGGESTED = 1

/** `RemovedEntity.LIST` and so on. */
export type RemovedKind = 'list' | 'rating' | 'favorite' | 'history' | 'profile'

/**
 * Something one profile took away, and when: without it another TV that still has it would bring it back.
 * Gone again as soon as the same thing is added again. [what] is a title key (list, rating), a channel
 * (favorite), "" for the whole watch history (history), or a ProfileEntity.syncId (profile, under profile 0).
 */
export interface RemovedEntity {
  profileId: number
  kind: RemovedKind
  what: string
  at: number
}

/**
 * One time a profile watched something, for its stats: of a series the whole evening. [titleKey] is a title's, or
 * [LIVE] and the name of a channel. What was marked as watched without playing is not in here.
 */
export interface WatchedEntity {
  profileId: number
  titleKey: string
  /** In minutes since 1970. */
  start: number
  ms: number
  /** How many films or episodes were seen to their end. */
  done: number
  /** Watched on this device: only then it can still grow here. */
  here: boolean
}

/** `WatchedEntity.LIVE`. */
export const LIVE = 'l:'

/** `WatchedEntity.minutes`. */
export const minutesOf = (w: WatchedEntity) => Math.floor(w.ms / 60_000)

/** `ProgressEntity.isEpisode`. */
export function isEpisode(p: ProgressEntity): boolean {
  return p.season !== null && p.number !== null
}

export interface MyListEntity {
  profileId: number
  titleKey: string
  addedAt: number
}

/**
 * A title taken out of "Continue watching" by one profile at [at]. Its history stays: it comes back as
 * soon as something of it is watched again, or a new episode arrives, after that moment.
 */
export interface HiddenEntity {
  profileId: number
  titleKey: string
  at: number
}

/** Thumbs up / down, per profile. */
export interface RatingEntity {
  profileId: number
  titleKey: string
  liked: boolean
  at: number
}

/**
 * A live channel starred by one profile, remembered by its name ([channel] is ChannelEntity.search)
 * and not by the provider's number for it. [epgId] finds it again when another provider names it differently.
 */
export interface FavoriteEntity {
  profileId: number
  channel: string
  epgId: string | null
  addedAt: number
}

/** How a film or episode is named in the history: the same on every provider. */
export const ContentIds = {
  movie(titleKey: string): string {
    return `m:${titleKey}`
  },

  episode(titleKey: string, season: number, number: number): string {
    return `e:${titleKey}:${season}:${number}`
  },

  of(e: EpisodeEntity): string {
    return ContentIds.episode(e.titleKey, e.season, e.number)
  },

  /**
   * A row from before the history was provider-independent, when an episode was stored under the
   * provider's own id for it. Null when the row cannot be placed (an episode without season and number).
   */
  fromLegacy(contentId: string, titleKey: string, episodeId: string | null, season: number | null, number: number | null): string | null {
    if (episodeId === null) return contentId.indexOf('m:') === 0 ? contentId : ContentIds.movie(titleKey)
    if (season !== null && number !== null) return ContentIds.episode(titleKey, season, number)
    return null
  },
}

const NUL = '\u0000'

/** A title something was watched of, and when it was last changed. */
export interface BegunTitle {
  titleKey: string
  lastAt: number
}

/** Everything here belongs to one profile: every query takes its id. */
export class LibraryDao {
  constructor(private readonly db: UserDatabase) {}

  private of<T extends { profileId: number }>(table: Table<T>, profile: number): T[] {
    return table.values().filter((r) => r.profileId === profile)
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun saveProgress(p: ProgressEntity)
  async saveProgress(p: ProgressEntity): Promise<void> {
    this.db.progressTable.replace(p)
  }

  // SELECT * FROM progress WHERE profileId = :profile AND contentId = :id
  async progress(profile: number, id: string): Promise<ProgressEntity | null> {
    return this.db.progressTable.get(profile + NUL + id) ?? null
  }

  // SELECT * FROM progress WHERE profileId = :profile AND titleKey = :key
  async progressOf(profile: number, key: string): Promise<ProgressEntity[]> {
    return this.of(this.db.progressTable, profile).filter((p) => p.titleKey === key)
  }

  /** All at once: a series can have hundreds of episodes. */
  async saveAllProgress(rows: readonly ProgressEntity[]): Promise<void> {
    for (const p of rows) this.db.progressTable.replace(p)
  }

  /** Everything of the [titles] titles watched last, so that a long series does not push the others out. */
  async recentProgress(profile: number, titles: number): Promise<ProgressEntity[]> {
    const rows = sortedWith(this.of(this.db.progressTable, profile), compareByDescending<ProgressEntity>((p) => p.updatedAt))
    const keys = new Set<string>()
    for (const p of rows) if (keys.size < titles) keys.add(p.titleKey)
    return rows.filter((p) => keys.has(p.titleKey))
  }

  /** Every title with something of it watched, the one watched last first. One with only a next episode put ready is not among them. */
  async begun(profile: number): Promise<BegunTitle[]> {
    const at = new Map<string, number>()
    const begun = new Set<string>()
    for (const p of this.of(this.db.progressTable, profile)) {
      at.set(p.titleKey, Math.max(at.get(p.titleKey) ?? 0, p.updatedAt))
      if (p.finished || p.positionMs > 0) begun.add(p.titleKey)
    }
    return sortedWith(Array.from(begun, (titleKey) => ({ titleKey, lastAt: at.get(titleKey) ?? 0 })), compareByDescending<BegunTitle>((b) => b.lastAt))
  }

  // DELETE FROM progress WHERE profileId = :profile AND titleKey = :key
  async clearProgress(profile: number, key: string): Promise<void> {
    this.db.progressTable.removeWhere((p) => p.profileId === profile && p.titleKey === key)
  }

  // DELETE FROM progress WHERE profileId = :profile
  async clearAllProgress(profile: number): Promise<void> {
    this.db.progressTable.removeWhere((p) => p.profileId === profile)
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun hide(e: HiddenEntity)
  async hide(e: HiddenEntity): Promise<void> {
    this.db.hiddenTable.replace(e)
  }

  // SELECT * FROM hidden WHERE profileId = :profile
  async hidden(profile: number): Promise<HiddenEntity[]> {
    return this.of(this.db.hiddenTable, profile)
  }

  // DELETE FROM hidden WHERE profileId = :profile
  async clearHidden(profile: number): Promise<void> {
    this.db.hiddenTable.removeWhere((h) => h.profileId === profile)
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun addToList(e: MyListEntity)
  async addToList(e: MyListEntity): Promise<void> {
    this.db.myListTable.replace(e)
  }

  // DELETE FROM my_list WHERE profileId = :profile AND titleKey = :key
  async removeFromList(profile: number, key: string): Promise<void> {
    this.db.myListTable.remove(profile + NUL + key)
  }

  // SELECT titleKey FROM my_list WHERE profileId = :profile ORDER BY addedAt DESC
  async myList(profile: number): Promise<string[]> {
    return sortedWith(this.of(this.db.myListTable, profile), compareByDescending<MyListEntity>((e) => e.addedAt)).map((e) => e.titleKey)
  }

  // SELECT EXISTS(SELECT 1 FROM my_list WHERE profileId = :profile AND titleKey = :key)
  async inList(profile: number, key: string): Promise<boolean> {
    return this.db.myListTable.has(profile + NUL + key)
  }

  // DELETE FROM my_list WHERE profileId = :profile
  async clearList(profile: number): Promise<void> {
    this.db.myListTable.removeWhere((e) => e.profileId === profile)
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun rate(e: RatingEntity)
  async rate(e: RatingEntity): Promise<void> {
    this.db.ratingTable.replace(e)
  }

  // DELETE FROM ratings WHERE profileId = :profile AND titleKey = :key
  async unrate(profile: number, key: string): Promise<void> {
    this.db.ratingTable.remove(profile + NUL + key)
  }

  // SELECT * FROM ratings WHERE profileId = :profile
  async ratings(profile: number): Promise<RatingEntity[]> {
    return this.of(this.db.ratingTable, profile)
  }

  // SELECT * FROM ratings WHERE profileId = :profile AND titleKey = :key
  async rating(profile: number, key: string): Promise<RatingEntity | null> {
    return this.db.ratingTable.get(profile + NUL + key) ?? null
  }

  // DELETE FROM ratings WHERE profileId = :profile
  async clearRatings(profile: number): Promise<void> {
    this.db.ratingTable.removeWhere((r) => r.profileId === profile)
  }

  private favoritesOf(profile: number): FavoriteEntity[] {
    return sortedWith(this.of(this.db.favoriteTable, profile), compareBy<FavoriteEntity>((f) => f.addedAt))
  }

  // SELECT * FROM favorites WHERE profileId = :profile ORDER BY addedAt
  async favorites(profile: number): Promise<FavoriteEntity[]> {
    return this.favoritesOf(profile)
  }

  // SELECT * FROM favorites WHERE profileId = :profile ORDER BY addedAt
  observeFavorites(profile: number): StateFlow<FavoriteEntity[]> {
    return observe([this.db.favoriteTable], () => this.favoritesOf(profile))
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun addFavorite(f: FavoriteEntity)
  async addFavorite(f: FavoriteEntity): Promise<void> {
    this.db.favoriteTable.replace(f)
  }

  // DELETE FROM favorites WHERE profileId = :profile AND channel = :channel
  async removeFavorite(profile: number, channel: string): Promise<void> {
    this.db.favoriteTable.remove(profile + NUL + channel)
  }

  // DELETE FROM favorites WHERE profileId = :profile
  async clearFavorites(profile: number): Promise<void> {
    this.db.favoriteTable.removeWhere((f) => f.profileId === profile)
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun noteRemoved(e: RemovedEntity)
  async noteRemoved(e: RemovedEntity): Promise<void> {
    this.db.removedTable.replace(e)
  }

  // DELETE FROM removed WHERE profileId = :profile AND kind = :kind AND what = :what
  async forgetRemoved(profile: number, kind: RemovedKind, what: string): Promise<void> {
    this.db.removedTable.remove(profile + NUL + kind + NUL + what)
  }

  // SELECT * FROM removed WHERE profileId = :profile
  async removed(profile: number): Promise<RemovedEntity[]> {
    return this.of(this.db.removedTable, profile)
  }

  // DELETE FROM removed WHERE profileId = :profile
  async clearRemoved(profile: number): Promise<void> {
    this.db.removedTable.removeWhere((r) => r.profileId === profile)
  }
}

/** Room's SQLiteConstraintException: a profile with this id is already there. */
export class ConstraintError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ConstraintError'
  }
}

export class WatchedDao {
  constructor(private readonly db: UserDatabase) {}

  // SELECT * FROM watched WHERE profileId = :profile AND start >= :from ORDER BY start
  async since(profile: number, from: number): Promise<WatchedEntity[]> {
    return sortedWith(this.db.watchedTable.values().filter((w) => w.profileId === profile && w.start >= from), compareBy<WatchedEntity>((w) => w.start))
  }

  // SELECT * FROM watched WHERE profileId = :profile AND titleKey = :key AND here = 1 AND start >= :from ORDER BY start DESC LIMIT 1
  async going(profile: number, key: string, from: number): Promise<WatchedEntity | null> {
    let last: WatchedEntity | null = null
    for (const w of this.db.watchedTable.values()) {
      if (w.profileId === profile && w.titleKey === key && w.here && w.start >= from && (last === null || w.start > last.start)) last = w
    }
    return last
  }

  // SELECT * FROM watched WHERE profileId = :profile AND titleKey = :key AND start = :start
  async at(profile: number, key: string, start: number): Promise<WatchedEntity | null> {
    return this.db.watchedTable.get(profile + NUL + key + NUL + start) ?? null
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun save(w: WatchedEntity)
  async save(w: WatchedEntity): Promise<void> {
    this.db.watchedTable.replace(w)
  }

  // DELETE FROM watched WHERE profileId = :profile
  async clear(profile: number): Promise<void> {
    this.db.watchedTable.removeWhere((w) => w.profileId === profile)
  }
}

export class ProfileDao {
  constructor(private readonly db: UserDatabase) {}

  private all(): ProfileEntity[] {
    return sortedWith(this.db.profileTable.values(), compareBy<ProfileEntity>((p) => (p.place === 0 ? 1 : 0), (p) => p.place, (p) => p.createdAt, (p) => p.id))
  }

  // SELECT * FROM profiles ORDER BY place = 0, place, createdAt, id
  async inOrder(): Promise<ProfileEntity[]> {
    return this.all()
  }

  // The same, as it changes
  observe(): StateFlow<ProfileEntity[]> {
    return observe([this.db.profileTable], () => this.all())
  }

  // SELECT syncId FROM profiles WHERE id = :id
  async syncId(id: number): Promise<string | null> {
    return this.db.profileTable.get(String(id))?.syncId ?? null
  }

  // SELECT id FROM profiles
  async ids(): Promise<number[]> {
    return this.db.profileTable.values().map((p) => p.id)
  }

  // SELECT COUNT(*) FROM profiles
  async count(): Promise<number> {
    return this.db.profileTable.size
  }

  // @Insert(onConflict = OnConflictStrategy.ABORT) suspend fun insert(p: ProfileEntity): Long
  /** Adds a profile; id 0 takes the next number, which is never one that was used before (AUTOINCREMENT). */
  async insert(p: ProfileEntity): Promise<number> {
    let id = p.id
    if (id === 0) id = this.db.nextProfileId()
    else if (this.db.profileTable.has(String(id))) throw new ConstraintError('UNIQUE constraint failed: profiles.id')
    else this.db.noteProfileId(id)
    this.db.profileTable.set({ ...p, id })
    return id
  }

  // @androidx.room.Update suspend fun update(p: ProfileEntity)
  async update(p: ProfileEntity): Promise<void> {
    if (this.db.profileTable.has(String(p.id))) this.db.profileTable.set(p)
  }

  // DELETE FROM profiles WHERE id = :id
  async delete(id: number): Promise<void> {
    this.db.profileTable.remove(String(id))
  }
}

export interface UserDatabaseOptions extends StoreOptions {
  idb?: Idb
}

export class UserDatabase {
  static readonly NAME = 'boschtv-user'
  /**
   * The layout of the IndexedDB database. 1: Android's UserDatabase version 4. 2: its version 5 (the `removed`
   * store; the new fields of older rows are filled in by [upgrade]). 3: its version 7 (the `watched` store). 4: its version 8 (`copy_facts`).
   */
  static readonly IDB_VERSION = 4

  readonly profileTable = new Table<ProfileEntity>('profiles', (p) => String(p.id), { idbKey: (p) => p.id })
  readonly progressTable = new Table<ProgressEntity>('progress', (p) => p.profileId + NUL + p.contentId, { idbKey: (p) => [p.profileId, p.contentId] })
  readonly myListTable = new Table<MyListEntity>('my_list', (p) => p.profileId + NUL + p.titleKey, { idbKey: (p) => [p.profileId, p.titleKey] })
  readonly ratingTable = new Table<RatingEntity>('ratings', (p) => p.profileId + NUL + p.titleKey, { idbKey: (p) => [p.profileId, p.titleKey] })
  readonly favoriteTable = new Table<FavoriteEntity>('favorites', (p) => p.profileId + NUL + p.channel, { idbKey: (p) => [p.profileId, p.channel] })
  readonly hiddenTable = new Table<HiddenEntity>('hidden', (p) => p.profileId + NUL + p.titleKey, { idbKey: (p) => [p.profileId, p.titleKey] })
  readonly removedTable = new Table<RemovedEntity>('removed', (r) => r.profileId + NUL + r.kind + NUL + r.what, { idbKey: (r) => [r.profileId, r.kind, r.what] })
  readonly watchedTable = new Table<WatchedEntity>('watched', (w) => w.profileId + NUL + w.titleKey + NUL + w.start, { idbKey: (w) => [w.profileId, w.titleKey, w.start] })
  readonly channelSettingTable = new Table<ChannelSettingEntity>('channel_settings', (s) => s.family, { idbKey: (s) => s.family })
  readonly copyFactTable = new Table<CopyFactEntity>('copy_facts', (f) => f.id, { idbKey: (f) => f.id })
  readonly liveHistoryTable = new Table<LiveHistoryEntity>('live_history', (h) => h.profileId + NUL + h.family + NUL + h.start, { idbKey: (h) => [h.profileId, h.family, h.start] })
  readonly reminderTable = new Table<ReminderEntity>('reminders', (r) => r.profileId + NUL + r.family + NUL + r.start, { idbKey: (r) => [r.profileId, r.family, r.start] })
  readonly liveSavedTable = new Table<LiveSavedEntity>('live_saved', (s) => s.profileId + NUL + s.family + NUL + s.start + NUL + s.title, { idbKey: (s) => [s.profileId, s.family, s.start, s.title] })

  private readonly daos = { library: new LibraryDao(this), profiles: new ProfileDao(this), live: new LiveUserDao(this), watched: new WatchedDao(this) }
  private profileSeq = 0

  private constructor(
    private readonly idb: Idb,
    private readonly store: RowStore,
    private readonly onError?: (e: unknown, what: string) => void,
  ) {}

  library(): LibraryDao {
    return this.daos.library
  }

  profiles(): ProfileDao {
    return this.daos.profiles
  }

  watched(): WatchedDao {
    return this.daos.watched
  }

  live(): LiveUserDao {
    return this.daos.live
  }

  /** False when IndexedDB is not usable here: what people made lives in memory and is gone when the app closes. */
  get persistent(): boolean {
    return this.idb.persistent
  }

  get persistenceProblem(): string | null {
    return this.idb.fallbackReason
  }

  /** Writes are failing (disk full or storage gone): the data is in memory only until a write works. */
  get saving(): { failing: boolean } {
    return { failing: this.store.failing }
  }

  nextProfileId(): number {
    this.profileSeq++
    this.saveSeq()
    return this.profileSeq
  }

  noteProfileId(id: number): void {
    if (id > this.profileSeq) {
      this.profileSeq = id
      this.saveSeq()
    }
  }

  private saveSeq(): void {
    this.idb.put('meta', { key: 'seq:profiles', value: this.profileSeq }).catch((e) => this.onError && this.onError(e, 'saving the profile counter'))
  }

  /**
   * Room's `withTransaction { }`. Changes made in one go are written to IndexedDB in one transaction anyway;
   * memory has no rollback, so a block that throws halfway keeps what it already did.
   */
  async withTransaction<T>(block: () => Promise<T>): Promise<T> {
    return block()
  }

  /** Opens the user database and reads everything in it. Never fails: at worst it starts empty and memory only. */
  static async create(opts: UserDatabaseOptions = {}): Promise<UserDatabase> {
    const idb =
      opts.idb ??
      (await openIdb({
        name: UserDatabase.NAME,
        version: UserDatabase.IDB_VERSION,
        stores: USER_STORES,
        onFallback: (r) => opts.onError && opts.onError(new Error(r), 'opening the user database'),
      }))
    const holder: { db?: UserDatabase } = {}
    const store = new RowStore(idb, [], opts)
    const db = new UserDatabase(idb, store, opts.onError)
    holder.db = db
    const tables = [
      db.profileTable, db.progressTable, db.myListTable, db.ratingTable, db.favoriteTable, db.hiddenTable, db.removedTable,
      db.channelSettingTable, db.liveHistoryTable, db.reminderTable, db.liveSavedTable, db.watchedTable, db.copyFactTable,
    ]
    ;(store as unknown as { tables: unknown }).tables = tables
    await store.load()
    let seq = 0
    try {
      const saved = await idb.get<{ value: number }>('meta', 'seq:profiles')
      seq = saved ? saved.value : 0
    } catch (e) {
      if (opts.onError) opts.onError(e, 'reading the profile counter')
    }
    db.profileSeq = Math.max(seq, ...db.profileTable.values().map((p) => p.id))
    store.attach()
    db.upgrade()
    return db
  }

  /** What Android's migrations 4 to 5, 5 to 6 and 6 to 7 do. Goes by the rows, not the version: what is missing is filled in once and saved. */
  private upgrade(): void {
    for (const p of this.profileTable.values()) {
      if (p.syncId && p.place !== undefined) continue
      const who = p.syncId ? p : { ...p, syncId: newSyncId(), changedAt: p.createdAt }
      this.profileTable.set({ ...who, place: p.place ?? 0, placedAt: p.placedAt ?? 0 })
    }
    for (const p of this.progressTable.values()) {
      if (p.changedAt !== undefined && p.markedAt !== undefined) continue
      const changedAt = p.changedAt ?? (p.positionMs === 0 && !p.finished ? SUGGESTED : p.updatedAt)
      // The same as what an item from before it stands for (usualMark), so that nothing is sent because of this.
      const markedAt = changedAt !== SUGGESTED && (p.finished || p.positionMs === 0) ? changedAt : 0
      this.progressTable.set({ ...p, changedAt, markedAt })
    }
  }

  /** Waits until everything changed so far is on disk. */
  flush(): Promise<void> {
    return this.store.flush()
  }

  async close(): Promise<void> {
    await this.store.close()
    this.idb.close()
  }
}

/** The IndexedDB stores of the user database, one per Room table. */
export const USER_STORES = [
  { name: 'meta', keyPath: 'key' },
  { name: 'profiles', keyPath: 'id' },
  { name: 'progress', keyPath: ['profileId', 'contentId'] },
  { name: 'my_list', keyPath: ['profileId', 'titleKey'] },
  { name: 'ratings', keyPath: ['profileId', 'titleKey'] },
  { name: 'favorites', keyPath: ['profileId', 'channel'] },
  { name: 'hidden', keyPath: ['profileId', 'titleKey'] },
  { name: 'removed', keyPath: ['profileId', 'kind', 'what'] },
  { name: 'watched', keyPath: ['profileId', 'titleKey', 'start'] },
  { name: 'channel_settings', keyPath: 'family' },
  { name: 'copy_facts', keyPath: 'id' },
  { name: 'live_history', keyPath: ['profileId', 'family', 'start'] },
  { name: 'reminders', keyPath: ['profileId', 'family', 'start'] },
  { name: 'live_saved', keyPath: ['profileId', 'family', 'start', 'title'] },
]
