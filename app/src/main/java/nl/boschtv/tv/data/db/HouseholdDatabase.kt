package nl.boschtv.tv.data.db

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Transaction

@Entity(tableName = "meta")
data class MetaEntity(@PrimaryKey val key: String, val value: String)

/** An item as the sync server last had it. [item] null: it could not be read. [newer]: made by a newer app. */
@Entity(tableName = "items")
data class SharedItemEntity(@PrimaryKey val id: String, val rev: Long, val item: String?, val newer: Boolean)

@Dao
interface SharedItemDao {
    @Query("SELECT value FROM meta WHERE `key` = :key") suspend fun meta(key: String): String?
    @Query("SELECT * FROM meta WHERE `key` LIKE :pattern") suspend fun metaLike(pattern: String): List<MetaEntity>
    @Query("SELECT * FROM items") suspend fun all(): List<SharedItemEntity>
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun save(m: MetaEntity)
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun save(items: List<SharedItemEntity>)
    @Query("DELETE FROM meta WHERE `key` = :key") suspend fun forget(key: String)
    @Query("DELETE FROM items WHERE id = :id") suspend fun remove(id: String)
    @Query("DELETE FROM items") suspend fun clear()

    @Transaction suspend fun begin(me: MetaEntity) { clear(); save(me) }
    @Transaction suspend fun end(me: String) { clear(); forget(me) }

    @Transaction suspend fun change(me: MetaEntity?, items: List<SharedItemEntity>, gone: List<String>) {
        save(items)
        for (id in gone) remove(id)
        me?.let { save(it) }
    }
}

/** This TV's place among the household's devices (data/household). Not there in a build without a sync server. */
@Database(entities = [MetaEntity::class, SharedItemEntity::class], version = 1, exportSchema = true)
abstract class HouseholdDatabase : RoomDatabase() {
    abstract fun items(): SharedItemDao

    companion object {
        fun create(context: Context): HouseholdDatabase = Room.databaseBuilder(context, HouseholdDatabase::class.java, "household.db").build()
    }
}
