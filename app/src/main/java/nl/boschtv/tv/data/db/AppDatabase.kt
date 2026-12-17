package nl.boschtv.tv.data.db

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

/**
 * The catalog: what the IPTV provider offers, plus what TMDB says about it. All of it can be fetched
 * again, so a version without a migration simply starts over. What people made themselves is in [UserDatabase].
 */
@Database(
    entities = [
        TitleEntity::class, EpisodeEntity::class, ChannelEntity::class, ChannelGroupEntity::class,
        ProgrammeEntity::class, TrendEntity::class, CollectionEntity::class,
    ],
    version = 18,
    exportSchema = false,
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun catalog(): CatalogDao
    abstract fun channels(): ChannelDao
    abstract fun trends(): TrendDao

    companion object {
        const val NAME = "boschtv2.db"

        /** Each saved subscription has a catalog of its own, so switching between them needs no rebuilding. */
        fun nameFor(subscription: Int) = if (subscription == 0) NAME else "boschtv2-$subscription.db"

        fun create(context: Context, subscription: Int = 0): AppDatabase =
            Room.databaseBuilder(context, AppDatabase::class.java, nameFor(subscription))
                .addMigrations(object : androidx.room.migration.Migration(3, 4) {
                    override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                        db.execSQL("CREATE TABLE IF NOT EXISTS `trending` (`listId` TEXT NOT NULL, `rank` INTEGER NOT NULL, `titleKey` TEXT NOT NULL, PRIMARY KEY(`listId`, `rank`))")
                    }
                }, object : androidx.room.migration.Migration(4, 5) {
                    override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                        db.execSQL("ALTER TABLE `titles` ADD COLUMN `lPlot` TEXT")
                        db.execSQL("ALTER TABLE `titles` ADD COLUMN `lPlotLocale` TEXT")
                    }
                }, USER_DATA_MOVED_OUT(5), USER_DATA_MOVED_OUT(6), object : androidx.room.migration.Migration(7, 8) {
                    // Up to 2.5.8 an episode list could outlive a switch to another version of its series
                    // (after a change of content language): drop them all once, they are fetched again.
                    override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                        db.execSQL("DELETE FROM episodes")
                        db.execSQL("UPDATE titles SET detailAt = 0")
                    }
                }, object : androidx.room.migration.Migration(8, 9) {
                    override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                        db.execSQL("ALTER TABLE `titles` ADD COLUMN `tPoster` TEXT")
                    }
                }, object : androidx.room.migration.Migration(9, 10) {
                    // Nothing is thrown away: the new columns fill in on the next catalog update and TMDB lookups.
                    override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                        db.execSQL("ALTER TABLE `titles` ADD COLUMN `tGenres` INTEGER NOT NULL DEFAULT 0")
                        db.execSQL("ALTER TABLE `titles` ADD COLUMN `tBackdrop` TEXT")
                        db.execSQL("ALTER TABLE `titles` ADD COLUMN `tmdbAt` INTEGER NOT NULL DEFAULT 0")
                        db.execSQL("ALTER TABLE `titles` ADD COLUMN `coreHash` INTEGER NOT NULL DEFAULT 0")
                    }
                }, object : androidx.room.migration.Migration(10, 11) {
                    // A film's running time at TMDB: asked for when its page is opened, or with the next lookup.
                    override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                        db.execSQL("ALTER TABLE `titles` ADD COLUMN `tRuntime` INTEGER")
                    }
                }, object : androidx.room.migration.Migration(11, 12) {
                    // TMDB's title logo: filled in when a title is shown, or with the next lookup.
                    override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                        db.execSQL("ALTER TABLE `titles` ADD COLUMN `tLogo` TEXT")
                    }
                }, object : androidx.room.migration.Migration(12, 13) {
                    // TMDB's key art (backdrop with the title in it), for wide tiles: filled in when a title is shown.
                    override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                        db.execSQL("ALTER TABLE `titles` ADD COLUMN `tCard` TEXT")
                    }
                }, object : androidx.room.migration.Migration(13, 14) {
                    // A second TMDB backdrop without text, so a wide tile does not repeat the big picture above the rows.
                    override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                        db.execSQL("ALTER TABLE `titles` ADD COLUMN `tAlt` TEXT")
                    }
                }, object : androidx.room.migration.Migration(14, 15) {
                    // When each episode was added, to point out a new season: filled in when a series is opened.
                    override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                        db.execSQL("ALTER TABLE `episodes` ADD COLUMN `addedTs` INTEGER NOT NULL DEFAULT 0")
                    }
                }, object : androidx.room.migration.Migration(15, 16) {
                    // Live TV: copies of one channel shown as one, and a fuller guide (episode titles, what a
                    // programme is, pictures). Filled in on the next catalog and guide update.
                    override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                        db.execSQL("ALTER TABLE `channels` ADD COLUMN `family` TEXT NOT NULL DEFAULT ''")
                        db.execSQL("ALTER TABLE `channels` ADD COLUMN `archiveDays` INTEGER NOT NULL DEFAULT 0")
                        for (col in listOf("subtitle", "categories", "episode", "image")) db.execSQL("ALTER TABLE `programmes` ADD COLUMN `$col` TEXT DEFAULT NULL")
                        db.execSQL("ALTER TABLE `programmes` ADD COLUMN `genres` INTEGER NOT NULL DEFAULT 0")
                        db.execSQL("ALTER TABLE `programmes` ADD COLUMN `year` INTEGER DEFAULT NULL")
                        db.execSQL("ALTER TABLE `programmes` ADD COLUMN `source` INTEGER NOT NULL DEFAULT 0")
                        db.execSQL("CREATE INDEX IF NOT EXISTS `index_programmes_start_genres` ON `programmes` (`start`, `genres`)")
                    }
                }, object : androidx.room.migration.Migration(16, 17) {
                    // The year of each episode, for the season list ("Season 5 · 2001"). Filled in when a series is opened.
                    override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                        db.execSQL("ALTER TABLE `episodes` ADD COLUMN `airedYear` INTEGER NOT NULL DEFAULT 0")
                    }
                }, object : androidx.room.migration.Migration(17, 18) {
                    // Film series ("Harry Potter", "John Wick"): which films belong together, asked of TMDB for films you watch.
                    override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                        db.execSQL("CREATE TABLE IF NOT EXISTS `collections` (`titleKey` TEXT NOT NULL, `id` INTEGER NOT NULL, `name` TEXT NOT NULL, `parts` TEXT NOT NULL, `at` INTEGER NOT NULL, PRIMARY KEY(`titleKey`))")
                    }
                })
                .fallbackToDestructiveMigration()
                .build()
    }
}

/**
 * Version 7: history, My List, thumbs, favourites and profiles moved to [UserDatabase], which copies them
 * over itself ([LegacyImport]). Their old tables stay here untouched, so the catalog is kept and nothing
 * is thrown away on the way; this database just no longer looks at them.
 */
@Suppress("FunctionName")
private fun USER_DATA_MOVED_OUT(from: Int) = object : androidx.room.migration.Migration(from, 7) {
    override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) = Unit
}
