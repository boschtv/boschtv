package nl.boschtv.tv.data.db

import androidx.room.Dao
import androidx.room.Entity
import androidx.room.Index
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

/**
 * How a channel is watched on this TV, whoever watches: the picture size, the version (copy) chosen, the
 * sound and subtitle language. Kept by the channel's name ([ChannelEntity.family]), not by the provider's
 * number, so it stays right after a catalog update or another provider.
 */
@Entity(tableName = "channel_settings")
data class ChannelSettingEntity(
    @PrimaryKey val family: String,
    /** [nl.boschtv.tv.player.PictureSize] ordinal; 0 is as the channel sends it. */
    val aspect: Int,
    /** The version chosen: what its name says ("4K", "Full HD · 50 fps") and, on a second line, which copy; null is the best for the screen. */
    val version: String?,
    val audio: String?,
    val subtitles: String?,
    val updatedAt: Long,
)

/** What was learned of one copy of a channel by playing it, and the language the viewer says it speaks: [nl.boschtv.tv.core.CopyFact]. */
@Entity(tableName = "copy_facts")
data class CopyFactEntity(
    /** The channel's family and the copy's mark ([nl.boschtv.tv.core.ChannelCopies.marks]). */
    @PrimaryKey val id: String,
    val lines: Int,
    /** "nl,en"; empty when it has one sound track. */
    val heard: String,
    val spoken: String?,
    val updatedAt: Long,
)

/**
 * What a profile watched on live TV: a channel, and the programme that was on ([start] 0 when the guide
 * had nothing). Feeds "Continue watching" on the Live TV page and "Your shows" (the next time a programme
 * you watched is on).
 */
@Entity(
    tableName = "live_history", primaryKeys = ["profileId", "family", "start"],
    indices = [Index("profileId", "updatedAt")],
)
data class LiveHistoryEntity(
    val profileId: Long,
    val family: String,
    val channelName: String,
    val title: String?,
    val start: Long,
    val watchedMs: Long,
    val updatedAt: Long,
)

/** "Remind me": a programme a profile wants to be told about when it starts. */
@Entity(tableName = "reminders", primaryKeys = ["profileId", "family", "start"])
data class ReminderEntity(
    val profileId: Long,
    val family: String,
    val start: Long,
    val title: String,
    val channelName: String,
)

/**
 * Kept from the TV guide by a profile. [start] > 0: one programme, to watch later from the provider's
 * archive ("Watch later"). [start] 0: a show followed by its title: its missed episodes (still in the
 * archive) and next airings show on the Live TV page.
 */
@Entity(tableName = "live_saved", primaryKeys = ["profileId", "family", "start", "title"], indices = [Index("profileId", "savedAt")])
data class LiveSavedEntity(
    val profileId: Long,
    /** The channel's family; "" for a followed show (it is followed on every channel). */
    val family: String,
    val start: Long,
    val title: String,
    val stop: Long,
    val channelName: String?,
    val subtitle: String?,
    val description: String?,
    val image: String?,
    val savedAt: Long,
)

@Dao
interface LiveUserDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun save(s: LiveSavedEntity)
    @Query("DELETE FROM live_saved WHERE profileId = :profile AND family = :family AND start = :start AND title = :title") suspend fun unsave(profile: Long, family: String, start: Long, title: String)
    @Query("SELECT * FROM live_saved WHERE profileId = :profile ORDER BY savedAt DESC") fun observeSaved(profile: Long): Flow<List<LiveSavedEntity>>
    @Query("SELECT * FROM live_saved WHERE profileId = :profile ORDER BY savedAt DESC") suspend fun saved(profile: Long): List<LiveSavedEntity>
    @Query("DELETE FROM live_saved WHERE start > 0 AND stop < :before") suspend fun pruneSaved(before: Long)

    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun saveSetting(s: ChannelSettingEntity)
    @Query("SELECT * FROM channel_settings WHERE family = :family") suspend fun setting(family: String): ChannelSettingEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun saveFact(f: CopyFactEntity)
    @Query("SELECT * FROM copy_facts") suspend fun facts(): List<CopyFactEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun saveWatch(h: LiveHistoryEntity)
    @Query("SELECT * FROM live_history WHERE profileId = :profile AND family = :family AND start = :start") suspend fun watch(profile: Long, family: String, start: Long): LiveHistoryEntity?
    @Query("SELECT * FROM live_history WHERE profileId = :profile ORDER BY updatedAt DESC LIMIT :limit") suspend fun recent(profile: Long, limit: Int): List<LiveHistoryEntity>
    @Query("SELECT * FROM live_history WHERE profileId = :profile AND updatedAt > :since") suspend fun since(profile: Long, since: Long): List<LiveHistoryEntity>
    @Query("DELETE FROM live_history WHERE updatedAt < :before") suspend fun pruneHistory(before: Long)
    @Query("DELETE FROM live_history WHERE profileId = :profile AND family = :family") suspend fun forget(profile: Long, family: String)
    @Query("DELETE FROM live_history WHERE profileId = :profile") suspend fun clearHistory(profile: Long)

    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun remind(r: ReminderEntity)
    @Query("DELETE FROM reminders WHERE profileId = :profile AND family = :family AND start = :start") suspend fun unremind(profile: Long, family: String, start: Long)
    @Query("SELECT * FROM reminders WHERE profileId = :profile ORDER BY start") fun observeReminders(profile: Long): Flow<List<ReminderEntity>>
    @Query("SELECT * FROM reminders ORDER BY start") suspend fun allReminders(): List<ReminderEntity>
    @Query("DELETE FROM reminders WHERE start < :before") suspend fun pruneReminders(before: Long)
}
