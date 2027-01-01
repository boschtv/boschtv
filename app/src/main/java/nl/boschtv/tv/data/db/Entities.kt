package nl.boschtv.tv.data.db

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

const val KIND_MOVIE = 0
const val KIND_SERIES = 1

/**
 * One film or series, de-duplicated across every provider category it appeared in. The provider's
 * own categories are reduced to [genres], [services] and [flags]; they are never shown as-is.
 */
@Entity(
    tableName = "titles",
    indices = [
        Index(value = ["lang", "addedTs"], orders = [Index.Order.ASC, Index.Order.DESC]),
        Index(value = ["lang", "rating"], orders = [Index.Order.ASC, Index.Order.DESC]),
        Index("addedTs"), Index("rating"), Index("topRank"), Index("search"), Index("gen"),
    ],
)
data class TitleEntity(
    @PrimaryKey val key: String,          // "m:t<tmdb>" | "m:n:<name>:<year>" | "s:t<tmdb>" | "s:n:<name>:<year>": the same on every provider
    val kind: Int,
    val sourceId: Long,                   // stream id (film) or series id of the preferred version
    val name: String,
    val search: String,
    val year: Int?,
    val poster: String?,
    val container: String?,
    val addedTs: Long,
    val rating: Double,
    val lang: Int,                        // 0 = Dutch/Flemish version available, 1 = English only
    val pGenres: Long,
    val services: Long,
    val flags: Int,
    val topRank: Int,                     // position in the provider's Top list, 0 = not in it
    val alts: String?,                    // other versions: "streamId;ext;label" per line
    val pPlot: String?,
    val pBackdrop: String?,
    val gen: Long,
    // ---- filled in later from the provider's detail call; untouched by catalog sync ----
    @ColumnInfo(defaultValue = "0") val genres: Long = 0,
    @ColumnInfo(defaultValue = "0") val dGenres: Long = 0,
    val dPlot: String? = null,
    // ---- the description in the viewer's language from TMDB, and which language that is ----
    val lPlot: String? = null,
    val lPlotLocale: String? = null,
    val dBackdrop: String? = null,
    @ColumnInfo(defaultValue = "0") val durationSecs: Long = 0,
    val actors: String? = null,
    val director: String? = null,
    val trailer: String? = null,
    @ColumnInfo(defaultValue = "0") val enriched: Int = 0,
    @ColumnInfo(defaultValue = "0") val detailAt: Long = 0,
    // ---- TMDB's own poster: providers often paint a language ribbon ("NEDERLANDS", "MULTI") on theirs.
    // Null = not looked up yet, "" = TMDB has none, so the provider's stays.
    val tPoster: String? = null,
    // ---- the rest of that same TMDB answer: genres and big picture, and when it was asked (0 = not yet) ----
    @ColumnInfo(defaultValue = "0") val tGenres: Long = 0,
    val tBackdrop: String? = null,
    @ColumnInfo(defaultValue = "0") val tmdbAt: Long = 0,
    /** A film's running time at TMDB in minutes; null = not asked yet, 0 = TMDB does not say. */
    val tRuntime: Int? = null,
    /** TMDB's title logo (transparent image) to show instead of the name in text; "" = TMDB has none. */
    val tLogo: String? = null,
    /**
     * TMDB's backdrop with the title in it (key art, as streaming services show on a wide tile), in the
     * viewer's language or English; "" = TMDB has none, null = not asked yet.
     */
    val tCard: String? = null,
    /** A second TMDB backdrop without text, for a wide tile, so it never repeats the big picture above the rows; "" = none. */
    val tAlt: String? = null,
    /** Fingerprint of the [TitleCore] columns: a catalog update only writes the titles whose fingerprint changed. */
    @ColumnInfo(defaultValue = "0") val coreHash: Long = 0,
)

/** The columns a catalog sync owns. Upserting this leaves the detail columns of [TitleEntity] alone. */
data class TitleCore(
    val key: String,
    val kind: Int,
    val sourceId: Long,
    val name: String,
    val search: String,
    val year: Int?,
    val poster: String?,
    val container: String?,
    val addedTs: Long,
    val rating: Double,
    val lang: Int,
    val pGenres: Long,
    val services: Long,
    val flags: Int,
    val topRank: Int,
    val alts: String?,
    val pPlot: String?,
    val pBackdrop: String?,
    val gen: Long,
    val coreHash: Long = 0,
) {
    /** Everything the provider said about this title, without when it was said: equal when nothing changed. Never 0. */
    fun fingerprint(): Long {
        var h = -0x340d631b7bdddcdbL   // FNV-1a, 64 bit
        for (ch in copy(gen = 0, coreHash = 0).toString()) { h = h xor ch.code.toLong(); h *= 0x100000001b3L }
        return if (h == 0L) 1L else h
    }
}

data class KeyHash(val key: String, val coreHash: Long)

/** How many titles have [value] in the column that was counted. */
data class Tally(val value: Long?, val n: Int)

/** Light projection used for every row, grid and hero. */
data class TitleRow(
    val key: String,
    val kind: Int,
    val name: String,
    val year: Int?,
    val poster: String?,
    val backdrop: String?,
    val rating: Double,
    val genres: Long,
    val services: Long,
    val flags: Int,
    val lang: Int,
    val addedTs: Long,
    val plot: String?,
    val logo: String? = null,
    val keyArt: String? = null,
    val altBackdrop: String? = null,
)

@Entity(tableName = "episodes", indices = [Index("titleKey")])
data class EpisodeEntity(
    @PrimaryKey val id: String,
    val titleKey: String,
    val season: Int,
    val number: Int,
    val name: String,
    val container: String?,
    val durationSecs: Long,
    val image: String?,
    val plot: String?,
    /** When the provider added the episode (Unix seconds), else its air date; 0 = unknown. */
    @ColumnInfo(defaultValue = "0") val addedTs: Long = 0,
    /** The year it was first shown (from its air date, else its season's); 0 = unknown. */
    @ColumnInfo(defaultValue = "0") val airedYear: Int = 0,
)

@Entity(tableName = "channels", indices = [Index("groupId", "num"), Index("search"), Index("gen")])
data class ChannelEntity(
    @PrimaryKey val id: Long,
    val name: String,
    val search: String,
    val logo: String?,
    val groupId: String,
    val epgId: String?,
    val num: Int,                         // position inside its group, 1-based (NPO 1 = 1 …)
    val sort: Int,                        // global order
    val archive: Boolean,
    val gen: Long,
    /**
     * The same for every copy of one channel ("NPO 1 HD", "NPO 1 4K"): the viewer sees them as one channel
     * with versions. Its language group first ("0/npo1"), so a Flemish and a Dutch channel of one name stay
     * apart. Empty for a catalog from before this was kept: worked out when read (see [LiveChannels]).
     */
    @ColumnInfo(defaultValue = "") val family: String = "",
    /** Days the provider keeps of this channel to watch back (0: none, or not said). */
    @ColumnInfo(defaultValue = "0") val archiveDays: Int = 0,
)

@Entity(tableName = "channel_groups")
data class ChannelGroupEntity(@PrimaryKey val id: String, val name: String, val sort: Int)

@Entity(tableName = "programmes", primaryKeys = ["channelId", "start"], indices = [Index("channelId", "stop"), Index("start", "genres")])
data class ProgrammeEntity(
    val channelId: Long,
    val start: Long,
    val stop: Long,
    val title: String,
    val description: String?,
    /** The episode's own title, or for a match the teams ("Arsenal - Real Madrid"). */
    @ColumnInfo(defaultValue = "NULL") val subtitle: String? = null,
    /** The guide's own words for what it is, as written ("Komedie|Film"). */
    @ColumnInfo(defaultValue = "NULL") val categories: String? = null,
    /** What it is, read from [categories] and the title: [nl.boschtv.tv.core.GuideGenre] bits. */
    @ColumnInfo(defaultValue = "0") val genres: Long = 0,
    /** "S2 E167", as the guide writes it. */
    @ColumnInfo(defaultValue = "NULL") val episode: String? = null,
    /** A picture of this programme (not of the channel). */
    @ColumnInfo(defaultValue = "NULL") val image: String? = null,
    /** Year a film was made, when the guide says. */
    @ColumnInfo(defaultValue = "NULL") val year: Int? = null,
    /** Where it came from: 0 the provider, 1 the free guide for the viewer's country ([nl.boschtv.tv.data.ExtraGuide]). */
    @ColumnInfo(defaultValue = "0") val source: Int = 0,
)

/** A programme found in the guide, with the channel it is on. */
data class GuideHit(val channelId: Long, val channelName: String, val logo: String?, val start: Long, val stop: Long, val title: String)

/** A programme with the channel it is on: what the Live TV page's rows are made of. */
/** One programme's kind on one channel: see [ChannelDao.genresBetween]. */
data class ChannelGenres(val channelId: Long, val genres: Long)

data class Airing(
    val channelId: Long, val channelName: String, val logo: String?, val family: String,
    val start: Long, val stop: Long, val title: String, val description: String?, val subtitle: String?,
    val categories: String?, val genres: Long, val episode: String?, val image: String?, val year: Int?,
)

/** Ranked lists from TMDB: "trend" (this week, everything) and "svc:<SERVICE>" (new and popular on a service in NL). */
@Entity(tableName = "trending", primaryKeys = ["listId", "rank"])
data class TrendEntity(val listId: String, val rank: Int, val titleKey: String)

/**
 * The film series a film is part of ("collection" at TMDB): its name, and its films in order of release
 * as catalog keys, joined by commas. [id] 0: the film stands alone. [at]: when TMDB was asked.
 */
@Entity(tableName = "collections")
data class CollectionEntity(@PrimaryKey val titleKey: String, val id: Long, val name: String, val parts: String, val at: Long)
