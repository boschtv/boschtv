package nl.boschtv.tv.data.db

import androidx.room.Dao
import androidx.room.Delete
import androidx.room.Insert
import androidx.room.OnConflictStrategy.Companion.REPLACE
import androidx.room.Query
import androidx.room.SkipQueryVerification
import androidx.room.Upsert

/** Everything of every profile at once, for sharing it between the devices of a household (data/household). */
@Dao
interface HouseholdDao {
    @Query("SELECT * FROM profiles ORDER BY place = 0, place, createdAt, id") suspend fun profiles(): List<ProfileEntity>
    @Query("SELECT * FROM progress") suspend fun progress(): List<ProgressEntity>
    @Query("SELECT * FROM my_list") suspend fun list(): List<MyListEntity>
    @Query("SELECT * FROM ratings") suspend fun ratings(): List<RatingEntity>
    @Query("SELECT * FROM favorites") suspend fun favorites(): List<FavoriteEntity>
    @Query("SELECT * FROM hidden") suspend fun hidden(): List<HiddenEntity>
    @Query("SELECT * FROM removed") suspend fun removed(): List<RemovedEntity>

    @Query("SELECT * FROM watched") suspend fun watched(): List<WatchedEntity>

    /** The highest profile id ever given out (SQLite's own table, which Room does not know). */
    @SkipQueryVerification
    @Query("SELECT seq FROM sqlite_sequence WHERE name = 'profiles'") suspend fun lastProfileId(): Long?

    @Upsert suspend fun saveProfiles(rows: List<ProfileEntity>)
    @Insert(onConflict = REPLACE) suspend fun saveProgress(rows: List<ProgressEntity>)
    @Insert(onConflict = REPLACE) suspend fun saveList(rows: List<MyListEntity>)
    @Insert(onConflict = REPLACE) suspend fun saveRatings(rows: List<RatingEntity>)
    @Insert(onConflict = REPLACE) suspend fun saveFavorites(rows: List<FavoriteEntity>)
    @Insert(onConflict = REPLACE) suspend fun saveHidden(rows: List<HiddenEntity>)
    @Insert(onConflict = REPLACE) suspend fun saveRemoved(rows: List<RemovedEntity>)
    @Insert(onConflict = REPLACE) suspend fun saveWatched(rows: List<WatchedEntity>)

    @Delete suspend fun removeProfiles(rows: List<ProfileEntity>)
    @Delete suspend fun removeProgress(rows: List<ProgressEntity>)
    @Delete suspend fun removeList(rows: List<MyListEntity>)
    @Delete suspend fun removeRatings(rows: List<RatingEntity>)
    @Delete suspend fun removeFavorites(rows: List<FavoriteEntity>)
    @Delete suspend fun removeHidden(rows: List<HiddenEntity>)
    @Delete suspend fun removeRemoved(rows: List<RemovedEntity>)
    @Delete suspend fun removeWatched(rows: List<WatchedEntity>)
}
