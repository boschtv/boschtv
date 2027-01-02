package nl.boschtv.tv.data.db

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Index
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.sqlite.db.SupportSQLiteDatabase
import kotlinx.coroutines.flow.Flow

/**
 * One person on this TV. History, My List, thumbs and favourite channels belong to a profile, so each
 * person gets their own "Continue watching" and recommendations. The avatar is an emoji on one of the
 * gradients in `ui/Profiles.kt` ([color] is its index).
 */
@Entity(tableName = "profiles")
data class ProfileEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val name: String,
    val avatar: String,
    val color: Int,
    val createdAt: Long = nl.boschtv.tv.data.Clock.now(),
    /** A child's profile: Home, Films, Series and Search only show titles from children's categories. */
    @androidx.room.ColumnInfo(defaultValue = "0") val kids: Boolean = false,
    /** Who this is on every TV of the household; [id] only counts on this one. Never changes. */
    @androidx.room.ColumnInfo(defaultValue = "") val syncId: String = newSyncId(),
    /** When the name, avatar, colour or kids switch was last changed. */
    @androidx.room.ColumnInfo(defaultValue = "0") val changedAt: Long = createdAt,
    /** Where it stands among the others, from 1; 0: never put anywhere, so after those that were, in the order they were made. */
    @androidx.room.ColumnInfo(defaultValue = "0") val place: Int = 0,
    /** When it was put there: a time of its own, so that a new name does not undo it. */
    @androidx.room.ColumnInfo(defaultValue = "0") val placedAt: Long = 0,
) {
    companion object {
        /** 32 hexadecimal characters, as the migration to version 5 makes them. */
        fun newSyncId(): String = java.util.UUID.randomUUID().toString().replace("-", "")
    }
}

/**
 * Playback position per profile and film or episode. Finished rows are kept: they feed the recommendations.
 *
 * Nothing in the key belongs to the IPTV provider (see [ContentIds]), so the history is still right after
 * a switch to another provider: the video itself is looked up in the catalog at the moment of playing.
 */
@Entity(
    tableName = "progress", primaryKeys = ["profileId", "contentId"],
    indices = [Index("profileId", "titleKey"), Index("profileId", "updatedAt")],
)
data class ProgressEntity(
    val profileId: Long,
    val contentId: String,                // ContentIds.movie / ContentIds.episode
    val titleKey: String,
    val season: Int?,                     // both set for an episode, both null for a film
    val number: Int?,
    val label: String?,                   // "S1 · A2 · Titel"
    val image: String?,
    val streamId: Long?,                  // chosen film version; only used while the catalog still has it
    val container: String?,
    val positionMs: Long,
    val durationMs: Long,
    val finished: Boolean,
    val updatedAt: Long,
    /**
     * When somebody did this. [updatedAt] is what the app shows and sorts by, and differs on purpose: an
     * earlier episode ticked off keeps an old one. Two TVs compare this one. [SUGGESTED]: nobody did
     * anything, the app put the next episode ready, so whatever another TV knows of it wins.
     */
    @androidx.room.ColumnInfo(defaultValue = "0") val changedAt: Long = updatedAt,
    /** When it was finished, or when that was taken off again; 0: neither. Two devices compare this one for the checkmark. */
    @androidx.room.ColumnInfo(defaultValue = "0") val markedAt: Long = if (finished) changedAt else 0,
) {
    val isEpisode get() = season != null && number != null

    companion object { const val SUGGESTED = 1L }
}

/**
 * Something one profile took away, and when: without it another TV that still has it would bring it back.
 * Gone again as soon as the same thing is added again. [what] is a title key ([LIST], [RATING]), a channel
 * ([FAVORITE]), "" for the whole watch history ([HISTORY]), or a [ProfileEntity.syncId] ([PROFILE], under profile 0).
 */
@Entity(tableName = "removed", primaryKeys = ["profileId", "kind", "what"])
data class RemovedEntity(val profileId: Long, val kind: String, val what: String, val at: Long) {
    companion object {
        const val LIST = "list"
        const val RATING = "rating"
        const val FAVORITE = "favorite"
        const val HISTORY = "history"
        const val PROFILE = "profile"
    }
}

@Entity(tableName = "my_list", primaryKeys = ["profileId", "titleKey"])
data class MyListEntity(val profileId: Long, val titleKey: String, val addedAt: Long)

/**
 * A title taken out of "Continue watching" by one profile at [at]. Its history stays: it comes back as
 * soon as something of it is watched again, or a new episode arrives, after that moment.
 */
@Entity(tableName = "hidden", primaryKeys = ["profileId", "titleKey"])
data class HiddenEntity(val profileId: Long, val titleKey: String, val at: Long)

/** Thumbs up / down, per profile. */
@Entity(tableName = "ratings", primaryKeys = ["profileId", "titleKey"])
data class RatingEntity(val profileId: Long, val titleKey: String, val liked: Boolean, val at: Long)

/**
 * A live channel starred by one profile, remembered by its name ([channel] is [ChannelEntity.search])
 * and not by the provider's number for it. [epgId] finds it again when another provider names it differently.
 */
@Entity(tableName = "favorites", primaryKeys = ["profileId", "channel"])
data class FavoriteEntity(val profileId: Long, val channel: String, val epgId: String?, val addedAt: Long)

/** How a film or episode is named in the history: the same on every provider. */
object ContentIds {
    fun movie(titleKey: String) = "m:$titleKey"
    fun episode(titleKey: String, season: Int, number: Int) = "e:$titleKey:$season:$number"
    fun of(e: EpisodeEntity) = episode(e.titleKey, e.season, e.number)

    /**
     * A row from before the history was provider-independent, when an episode was stored under the
     * provider's own id for it. Null when the row cannot be placed (an episode without season and number).
     */
    fun fromLegacy(contentId: String, titleKey: String, episodeId: String?, season: Int?, number: Int?): String? = when {
        episodeId == null -> if (contentId.startsWith("m:")) contentId else movie(titleKey)
        season != null && number != null -> episode(titleKey, season, number)
        else -> null
    }
}

/** A title something was watched of, and when it was last changed. */
data class BegunTitle(val titleKey: String, val lastAt: Long)

/** Everything here belongs to one profile: every query takes its id. */
@Dao
interface LibraryDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun saveProgress(p: ProgressEntity)
    @Query("SELECT * FROM progress WHERE profileId = :profile AND contentId = :id") suspend fun progress(profile: Long, id: String): ProgressEntity?
    @Query("SELECT * FROM progress WHERE profileId = :profile AND titleKey = :key") suspend fun progressOf(profile: Long, key: String): List<ProgressEntity>
    /** All at once: a series can have hundreds of episodes. */
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun saveAllProgress(rows: List<ProgressEntity>)
    /** Everything of the [titles] titles watched last, so that a long series does not push the others out. */
    @Query(
        "SELECT * FROM progress WHERE profileId = :profile AND titleKey IN " +
            "(SELECT titleKey FROM progress WHERE profileId = :profile GROUP BY titleKey ORDER BY MAX(updatedAt) DESC LIMIT :titles) ORDER BY updatedAt DESC"
    )
    suspend fun recentProgress(profile: Long, titles: Int): List<ProgressEntity>
    /** Every title with something of it watched, the one watched last first. One with only a next episode put ready is not among them. */
    @Query("SELECT titleKey, MAX(updatedAt) AS lastAt FROM progress WHERE profileId = :profile GROUP BY titleKey HAVING MAX(finished = 1 OR positionMs > 0) = 1 ORDER BY lastAt DESC")
    suspend fun begun(profile: Long): List<BegunTitle>
    @Query("DELETE FROM progress WHERE profileId = :profile AND titleKey = :key") suspend fun clearProgress(profile: Long, key: String)
    @Query("DELETE FROM progress WHERE profileId = :profile") suspend fun clearAllProgress(profile: Long)

    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun hide(e: HiddenEntity)
    @Query("SELECT * FROM hidden WHERE profileId = :profile") suspend fun hidden(profile: Long): List<HiddenEntity>
    @Query("DELETE FROM hidden WHERE profileId = :profile") suspend fun clearHidden(profile: Long)

    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun addToList(e: MyListEntity)
    @Query("DELETE FROM my_list WHERE profileId = :profile AND titleKey = :key") suspend fun removeFromList(profile: Long, key: String)
    @Query("SELECT titleKey FROM my_list WHERE profileId = :profile ORDER BY addedAt DESC") suspend fun myList(profile: Long): List<String>
    @Query("SELECT EXISTS(SELECT 1 FROM my_list WHERE profileId = :profile AND titleKey = :key)") suspend fun inList(profile: Long, key: String): Boolean
    @Query("DELETE FROM my_list WHERE profileId = :profile") suspend fun clearList(profile: Long)

    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun rate(e: RatingEntity)
    @Query("DELETE FROM ratings WHERE profileId = :profile AND titleKey = :key") suspend fun unrate(profile: Long, key: String)
    @Query("SELECT * FROM ratings WHERE profileId = :profile") suspend fun ratings(profile: Long): List<RatingEntity>
    @Query("SELECT * FROM ratings WHERE profileId = :profile AND titleKey = :key") suspend fun rating(profile: Long, key: String): RatingEntity?
    @Query("DELETE FROM ratings WHERE profileId = :profile") suspend fun clearRatings(profile: Long)

    @Query("SELECT * FROM favorites WHERE profileId = :profile ORDER BY addedAt") suspend fun favorites(profile: Long): List<FavoriteEntity>
    @Query("SELECT * FROM favorites WHERE profileId = :profile ORDER BY addedAt") fun observeFavorites(profile: Long): Flow<List<FavoriteEntity>>
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun addFavorite(f: FavoriteEntity)
    @Query("DELETE FROM favorites WHERE profileId = :profile AND channel = :channel") suspend fun removeFavorite(profile: Long, channel: String)
    @Query("DELETE FROM favorites WHERE profileId = :profile") suspend fun clearFavorites(profile: Long)

    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun noteRemoved(e: RemovedEntity)
    @Query("DELETE FROM removed WHERE profileId = :profile AND kind = :kind AND what = :what") suspend fun forgetRemoved(profile: Long, kind: String, what: String)
    @Query("SELECT * FROM removed WHERE profileId = :profile") suspend fun removed(profile: Long): List<RemovedEntity>
    @Query("SELECT at FROM removed WHERE profileId = :profile AND kind = :kind AND what = :what") suspend fun removedAt(profile: Long, kind: String, what: String): Long?
    @Query("SELECT addedAt FROM my_list WHERE profileId = :profile AND titleKey = :key") suspend fun addedAt(profile: Long, key: String): Long?
    @Query("DELETE FROM removed WHERE profileId = :profile") suspend fun clearRemoved(profile: Long)
}

/**
 * One time a profile watched something, for its stats: of a series the whole evening. [titleKey] is a title's, or
 * [LIVE] and the name of a channel. What was marked as watched without playing is not in here.
 */
@Entity(tableName = "watched", primaryKeys = ["profileId", "titleKey", "start"])
data class WatchedEntity(
    val profileId: Long,
    val titleKey: String,
    /** In minutes since 1970. */
    val start: Long,
    val ms: Long,
    /** How many films or episodes were seen to their end. */
    val done: Int,
    /** Watched on this device: only then it can still grow here. */
    val here: Boolean,
) {
    val minutes get() = ms / 60_000

    companion object { const val LIVE = "l:" }
}

@Dao
interface WatchedDao {
    @Query("SELECT * FROM watched WHERE profileId = :profile AND start >= :from ORDER BY start") suspend fun since(profile: Long, from: Long): List<WatchedEntity>
    @Query("SELECT * FROM watched WHERE profileId = :profile AND titleKey = :key AND here = 1 AND start >= :from ORDER BY start DESC LIMIT 1") suspend fun going(profile: Long, key: String, from: Long): WatchedEntity?
    @Query("SELECT * FROM watched WHERE profileId = :profile AND titleKey = :key AND start = :start") suspend fun at(profile: Long, key: String, start: Long): WatchedEntity?
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun save(w: WatchedEntity)
    @Query("DELETE FROM watched WHERE profileId = :profile") suspend fun clear(profile: Long)
}

@Dao
interface ProfileDao {
    @Query("SELECT * FROM profiles ORDER BY place = 0, place, createdAt, id") fun observe(): Flow<List<ProfileEntity>>
    @Query("SELECT * FROM profiles ORDER BY place = 0, place, createdAt, id") suspend fun inOrder(): List<ProfileEntity>
    @Query("SELECT syncId FROM profiles WHERE id = :id") suspend fun syncId(id: Long): String?
    @Query("SELECT id FROM profiles") suspend fun ids(): List<Long>
    @Query("SELECT COUNT(*) FROM profiles") suspend fun count(): Int
    @Insert(onConflict = OnConflictStrategy.ABORT) suspend fun insert(p: ProfileEntity): Long
    @androidx.room.Update suspend fun update(p: ProfileEntity)
    @Query("DELETE FROM profiles WHERE id = :id") suspend fun delete(id: Long)
}

/**
 * What the people on this TV made themselves: profiles, history, My List, thumbs, favourite channels.
 *
 * Kept apart from the catalog ([AppDatabase]), which can be thrown away and fetched again at any time.
 * This one cannot: a change to these tables always comes with a written migration (the schema of every
 * version is in `app/schemas`), and nothing here is tied to the IPTV provider or cleared on logging out.
 */
@Database(
    entities = [
        ProfileEntity::class, ProgressEntity::class, MyListEntity::class, RatingEntity::class, FavoriteEntity::class, HiddenEntity::class, RemovedEntity::class,
        ChannelSettingEntity::class, LiveHistoryEntity::class, ReminderEntity::class, LiveSavedEntity::class, WatchedEntity::class, CopyFactEntity::class,
    ],
    version = 8,
    exportSchema = true,
)
abstract class UserDatabase : RoomDatabase() {
    abstract fun library(): LibraryDao
    abstract fun profiles(): ProfileDao
    abstract fun live(): LiveUserDao
    abstract fun household(): HouseholdDao
    abstract fun watched(): WatchedDao

    companion object {
        const val NAME = "user.db"

        fun create(context: Context): UserDatabase =
            Room.databaseBuilder(context, UserDatabase::class.java, NAME)
                .addCallback(object : Callback() {
                    // The very first time: bring along what earlier versions kept in the catalog database.
                    override fun onCreate(db: SupportSQLiteDatabase) {
                        runCatching { LegacyImport.run(context.getDatabasePath(AppDatabase.NAME), db) }
                    }
                })
                .addMigrations(object : androidx.room.migration.Migration(1, 2) {
                    override fun migrate(db: SupportSQLiteDatabase) {
                        db.execSQL("CREATE TABLE IF NOT EXISTS `hidden` (`profileId` INTEGER NOT NULL, `titleKey` TEXT NOT NULL, `at` INTEGER NOT NULL, PRIMARY KEY(`profileId`, `titleKey`))")
                    }
                }, object : androidx.room.migration.Migration(2, 3) {
                    // Live TV: per-channel picture size and version, what was watched, reminders.
                    override fun migrate(db: SupportSQLiteDatabase) {
                        db.execSQL("CREATE TABLE IF NOT EXISTS `channel_settings` (`family` TEXT NOT NULL, `aspect` INTEGER NOT NULL, `version` TEXT, `audio` TEXT, `subtitles` TEXT, `updatedAt` INTEGER NOT NULL, PRIMARY KEY(`family`))")
                        db.execSQL("CREATE TABLE IF NOT EXISTS `live_history` (`profileId` INTEGER NOT NULL, `family` TEXT NOT NULL, `channelName` TEXT NOT NULL, `title` TEXT, `start` INTEGER NOT NULL, `watchedMs` INTEGER NOT NULL, `updatedAt` INTEGER NOT NULL, PRIMARY KEY(`profileId`, `family`, `start`))")
                        db.execSQL("CREATE INDEX IF NOT EXISTS `index_live_history_profileId_updatedAt` ON `live_history` (`profileId`, `updatedAt`)")
                        db.execSQL("CREATE TABLE IF NOT EXISTS `reminders` (`profileId` INTEGER NOT NULL, `family` TEXT NOT NULL, `start` INTEGER NOT NULL, `title` TEXT NOT NULL, `channelName` TEXT NOT NULL, PRIMARY KEY(`profileId`, `family`, `start`))")
                        db.execSQL("CREATE TABLE IF NOT EXISTS `live_saved` (`profileId` INTEGER NOT NULL, `family` TEXT NOT NULL, `start` INTEGER NOT NULL, `title` TEXT NOT NULL, `stop` INTEGER NOT NULL, `channelName` TEXT, `subtitle` TEXT, `description` TEXT, `image` TEXT, `savedAt` INTEGER NOT NULL, PRIMARY KEY(`profileId`, `family`, `start`, `title`))")
                        db.execSQL("CREATE INDEX IF NOT EXISTS `index_live_saved_profileId_savedAt` ON `live_saved` (`profileId`, `savedAt`)")
                    }
                }, object : androidx.room.migration.Migration(3, 4) {
                    // A profile can be a child's profile.
                    override fun migrate(db: SupportSQLiteDatabase) {
                        db.execSQL("ALTER TABLE `profiles` ADD COLUMN `kids` INTEGER NOT NULL DEFAULT 0")
                    }
                }, object : androidx.room.migration.Migration(4, 5) {
                    // Ready for more than one TV: who a profile is everywhere, when something was done, and what was taken away.
                    override fun migrate(db: SupportSQLiteDatabase) {
                        db.execSQL("ALTER TABLE `profiles` ADD COLUMN `syncId` TEXT NOT NULL DEFAULT ''")
                        db.execSQL("ALTER TABLE `profiles` ADD COLUMN `changedAt` INTEGER NOT NULL DEFAULT 0")
                        db.execSQL("UPDATE `profiles` SET `syncId` = lower(hex(randomblob(16))), `changedAt` = `createdAt`")
                        db.execSQL("ALTER TABLE `progress` ADD COLUMN `changedAt` INTEGER NOT NULL DEFAULT 0")
                        db.execSQL("UPDATE `progress` SET `changedAt` = CASE WHEN `positionMs` = 0 AND `finished` = 0 THEN 1 ELSE `updatedAt` END")
                        db.execSQL("CREATE TABLE IF NOT EXISTS `removed` (`profileId` INTEGER NOT NULL, `kind` TEXT NOT NULL, `what` TEXT NOT NULL, `at` INTEGER NOT NULL, PRIMARY KEY(`profileId`, `kind`, `what`))")
                    }
                }, object : androidx.room.migration.Migration(5, 6) {
                    // The checkmark has a time of its own. The same as what an item from before it stands for (usualMark), so
                    // that nothing is sent because of this.
                    override fun migrate(db: SupportSQLiteDatabase) {
                        db.execSQL("ALTER TABLE `progress` ADD COLUMN `markedAt` INTEGER NOT NULL DEFAULT 0")
                        db.execSQL("UPDATE `progress` SET `markedAt` = `changedAt` WHERE `changedAt` != 1 AND (`finished` = 1 OR `positionMs` = 0)")
                    }
                }, object : androidx.room.migration.Migration(6, 7) {
                    // Profiles can be put in another order, and what is watched is counted for the stats.
                    override fun migrate(db: SupportSQLiteDatabase) {
                        db.execSQL("ALTER TABLE `profiles` ADD COLUMN `place` INTEGER NOT NULL DEFAULT 0")
                        db.execSQL("ALTER TABLE `profiles` ADD COLUMN `placedAt` INTEGER NOT NULL DEFAULT 0")
                        db.execSQL("CREATE TABLE IF NOT EXISTS `watched` (`profileId` INTEGER NOT NULL, `titleKey` TEXT NOT NULL, `start` INTEGER NOT NULL, `ms` INTEGER NOT NULL, `done` INTEGER NOT NULL, `here` INTEGER NOT NULL, PRIMARY KEY(`profileId`, `titleKey`, `start`))")
                    }
                }, object : androidx.room.migration.Migration(7, 8) {
                    // What each version of a channel turned out to be: its real picture and its language.
                    override fun migrate(db: SupportSQLiteDatabase) {
                        db.execSQL("CREATE TABLE IF NOT EXISTS `copy_facts` (`id` TEXT NOT NULL, `lines` INTEGER NOT NULL, `heard` TEXT NOT NULL, `spoken` TEXT, `updatedAt` INTEGER NOT NULL, PRIMARY KEY(`id`))")
                    }
                })
                .build()
    }
}
