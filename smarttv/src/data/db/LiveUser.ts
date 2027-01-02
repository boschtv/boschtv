/**
 * What a person made on the Live TV page (LiveUser.kt): how a channel is watched, what was watched,
 * reminders, and what was kept from the guide. They live in [UserDatabase] and survive updates, logging out
 * and another provider.
 */
import { compareBy, compareByDescending, sortedWith } from '../../kit/collections'
import type { StateFlow } from '../../kit/flow'
import { observe } from './Table'
import type { UserDatabase } from './UserDatabase'

/**
 * How a channel is watched on this TV, whoever watches: the picture size, the version (copy) chosen, the
 * sound and subtitle language. Kept by the channel's name (ChannelEntity.family), not by the provider's
 * number, so it stays right after a catalog update or another provider.
 */
export interface ChannelSettingEntity {
  family: string
  /** PictureSize ordinal; 0 is as the channel sends it. */
  aspect: number
  /** The version chosen: what its name says ("4K", "Full HD · 50 fps") and, on a second line, which copy; null is the best for the screen. */
  version: string | null
  audio: string | null
  subtitles: string | null
  updatedAt: number
}

/** What was learned of one copy of a channel by playing it, and the language the viewer says it speaks: [CopyFact]. */
export interface CopyFactEntity {
  /** The channel's family and the copy's mark ([ChannelCopies.marks]). */
  id: string
  lines: number
  /** "nl,en"; empty when it has one sound track. */
  heard: string
  spoken: string | null
  updatedAt: number
}

/**
 * What a profile watched on live TV: a channel, and the programme that was on ([start] 0 when the guide
 * had nothing). Feeds "Continue watching" on the Live TV page and "Your shows" (the next time a programme
 * you watched is on).
 */
export interface LiveHistoryEntity {
  profileId: number
  family: string
  channelName: string
  title: string | null
  start: number
  watchedMs: number
  updatedAt: number
}

/** "Remind me": a programme a profile wants to be told about when it starts. */
export interface ReminderEntity {
  profileId: number
  family: string
  start: number
  title: string
  channelName: string
}

/**
 * Kept from the TV guide by a profile. [start] > 0: one programme, to watch later from the provider's
 * archive ("Watch later"). [start] 0: a show followed by its title: its missed episodes (still in the
 * archive) and next airings show on the Live TV page.
 */
export interface LiveSavedEntity {
  profileId: number
  /** The channel's family; "" for a followed show (it is followed on every channel). */
  family: string
  start: number
  title: string
  stop: number
  channelName: string | null
  subtitle: string | null
  description: string | null
  image: string | null
  savedAt: number
}

export class LiveUserDao {
  constructor(private readonly db: UserDatabase) {}

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun save(s: LiveSavedEntity)
  async save(s: LiveSavedEntity): Promise<void> {
    this.db.liveSavedTable.replace(s)
  }

  // DELETE FROM live_saved WHERE profileId = :profile AND family = :family AND start = :start AND title = :title
  async unsave(profile: number, family: string, start: number, title: string): Promise<void> {
    this.db.liveSavedTable.remove(this.db.liveSavedTable.keyOf({ profileId: profile, family, start, title } as LiveSavedEntity))
  }

  private savedOf(profile: number): LiveSavedEntity[] {
    return sortedWith(this.db.liveSavedTable.values().filter((s) => s.profileId === profile), compareByDescending<LiveSavedEntity>((s) => s.savedAt))
  }

  // SELECT * FROM live_saved WHERE profileId = :profile ORDER BY savedAt DESC
  observeSaved(profile: number): StateFlow<LiveSavedEntity[]> {
    return observe([this.db.liveSavedTable], () => this.savedOf(profile))
  }

  // SELECT * FROM live_saved WHERE profileId = :profile ORDER BY savedAt DESC
  async saved(profile: number): Promise<LiveSavedEntity[]> {
    return this.savedOf(profile)
  }

  // DELETE FROM live_saved WHERE start > 0 AND stop < :before
  async pruneSaved(before: number): Promise<void> {
    this.db.liveSavedTable.removeWhere((s) => s.start > 0 && s.stop < before)
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun saveSetting(s: ChannelSettingEntity)
  async saveSetting(s: ChannelSettingEntity): Promise<void> {
    this.db.channelSettingTable.replace(s)
  }

  // SELECT * FROM channel_settings WHERE family = :family
  async setting(family: string): Promise<ChannelSettingEntity | null> {
    return this.db.channelSettingTable.get(family) ?? null
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun saveFact(f: CopyFactEntity)
  async saveFact(f: CopyFactEntity): Promise<void> {
    this.db.copyFactTable.replace(f)
  }

  // SELECT * FROM copy_facts
  async facts(): Promise<CopyFactEntity[]> {
    return this.db.copyFactTable.values()
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun saveWatch(h: LiveHistoryEntity)
  async saveWatch(h: LiveHistoryEntity): Promise<void> {
    this.db.liveHistoryTable.replace(h)
  }

  // SELECT * FROM live_history WHERE profileId = :profile AND family = :family AND start = :start
  async watch(profile: number, family: string, start: number): Promise<LiveHistoryEntity | null> {
    return this.db.liveHistoryTable.get(this.db.liveHistoryTable.keyOf({ profileId: profile, family, start } as LiveHistoryEntity)) ?? null
  }

  // SELECT * FROM live_history WHERE profileId = :profile ORDER BY updatedAt DESC LIMIT :limit
  async recent(profile: number, limit: number): Promise<LiveHistoryEntity[]> {
    return sortedWith(this.db.liveHistoryTable.values().filter((h) => h.profileId === profile), compareByDescending<LiveHistoryEntity>((h) => h.updatedAt)).slice(0, limit)
  }

  // SELECT * FROM live_history WHERE profileId = :profile AND updatedAt > :since
  async since(profile: number, since: number): Promise<LiveHistoryEntity[]> {
    return this.db.liveHistoryTable.values().filter((h) => h.profileId === profile && h.updatedAt > since)
  }

  // DELETE FROM live_history WHERE updatedAt < :before
  async pruneHistory(before: number): Promise<void> {
    this.db.liveHistoryTable.removeWhere((h) => h.updatedAt < before)
  }

  // DELETE FROM live_history WHERE profileId = :profile AND family = :family
  async forget(profile: number, family: string): Promise<void> {
    this.db.liveHistoryTable.removeWhere((h) => h.profileId === profile && h.family === family)
  }

  // DELETE FROM live_history WHERE profileId = :profile
  async clearHistory(profile: number): Promise<void> {
    this.db.liveHistoryTable.removeWhere((h) => h.profileId === profile)
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun remind(r: ReminderEntity)
  async remind(r: ReminderEntity): Promise<void> {
    this.db.reminderTable.replace(r)
  }

  // DELETE FROM reminders WHERE profileId = :profile AND family = :family AND start = :start
  async unremind(profile: number, family: string, start: number): Promise<void> {
    this.db.reminderTable.remove(this.db.reminderTable.keyOf({ profileId: profile, family, start } as ReminderEntity))
  }

  // SELECT * FROM reminders WHERE profileId = :profile ORDER BY start
  observeReminders(profile: number): StateFlow<ReminderEntity[]> {
    return observe([this.db.reminderTable], () =>
      sortedWith(this.db.reminderTable.values().filter((r) => r.profileId === profile), compareBy<ReminderEntity>((r) => r.start)),
    )
  }

  // SELECT * FROM reminders ORDER BY start
  async allReminders(): Promise<ReminderEntity[]> {
    return sortedWith(this.db.reminderTable.values(), compareBy<ReminderEntity>((r) => r.start))
  }

  // DELETE FROM reminders WHERE start < :before
  async pruneReminders(before: number): Promise<void> {
    this.db.reminderTable.removeWhere((r) => r.start < before)
  }
}
