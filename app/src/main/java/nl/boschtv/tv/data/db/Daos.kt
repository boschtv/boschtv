package nl.boschtv.tv.data.db

import nl.boschtv.tv.data.OTHER_LANGUAGE
import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.RawQuery
import androidx.room.Transaction
import androidx.room.Upsert
import androidx.sqlite.db.SupportSQLiteQuery

const val ROW_COLUMNS =
    "`key`, kind, name, year, COALESCE(NULLIF(tPoster, ''), poster) AS poster, COALESCE(tBackdrop, dBackdrop, pBackdrop) AS backdrop, rating, genres, services, " +
        "flags, lang, addedTs, substr(COALESCE(lPlot, dPlot, pPlot), 1, 360) AS plot, tLogo AS logo, tCard AS keyArt, tAlt AS altBackdrop"

data class EnrichTarget(val key: String, val sourceId: Long)

/** A stored title known by its TMDB number, with what it is recognised by when a list leaves that number out. */
data class KnownTitle(val key: String, val search: String, val year: Int?)

/** What the provider sent earlier for a title: kept when a later list leaves it out. */
data class ProviderArt(val key: String, val poster: String?, val pBackdrop: String?, val pPlot: String?)

@Dao
interface CatalogDao {
    @Upsert(entity = TitleEntity::class) suspend fun upsertTitles(items: List<TitleCore>)
    /** Of [keys], the stored titles whose provider entry is not the one in [now] ("key|sourceId"). */
    @Query("SELECT `key` FROM titles WHERE `key` IN (:keys) AND `key` || '|' || sourceId NOT IN (:now)")
    suspend fun movedTitles(keys: List<String>, now: List<String>): List<String>
    @Query("DELETE FROM episodes WHERE titleKey IN (:keys)") suspend fun deleteEpisodesOf(keys: List<String>)
    @Query("UPDATE titles SET detailAt = 0 WHERE `key` IN (:keys)") suspend fun expireDetail(keys: List<String>)
    @Query("UPDATE titles SET tmdbAt = 0 WHERE `key` IN (:keys)") suspend fun askTmdbAgain(keys: List<String>)
    /**
     * These go by the name of another title than before: what the provider's page said was about that other
     * one. TMDB goes by the number, so its answer stays; only where it was refused for the name it is asked again.
     */
    @Query(
        "UPDATE titles SET dPlot = NULL, dBackdrop = NULL, dGenres = 0, durationSecs = 0, actors = NULL, director = NULL, trailer = NULL, " +
            "enriched = 0, detailAt = 0, tmdbAt = CASE WHEN tBackdrop IS NULL THEN 0 ELSE tmdbAt END WHERE `key` IN (:keys)"
    )
    suspend fun forgetDetail(keys: List<String>)
    /**
     * The series goes by [name] from now on: its own, where the provider lists it under another one's
     * ([nl.boschtv.tv.data.SeriesName]). What the provider says about it is about that other one. [keep]: the
     * genres that stay, as they come from the folder it is in. TMDB is asked for a description it has no more.
     */
    @Query(
        "UPDATE titles SET name = :name, search = :search, year = :year, pPlot = NULL, dPlot = NULL, actors = NULL, director = NULL, trailer = NULL, " +
            "pGenres = pGenres & :keep, dGenres = 0, genres = (pGenres & :keep) | tGenres, tmdbAt = CASE WHEN lPlot IS NULL OR tBackdrop IS NULL THEN 0 ELSE tmdbAt END WHERE `key` = :key"
    )
    suspend fun realName(key: String, name: String, search: String, year: Int?, keep: Long)
    /** Series TMDB's answer was refused for, or that it had nothing for: asked again. */
    @Query("UPDATE titles SET tmdbAt = 0 WHERE `key` LIKE 's:t%' AND tmdbAt > 0 AND tBackdrop IS NULL AND lPlot IS NULL AND COALESCE(tCard, '') = ''")
    suspend fun askRefusedSeriesAgain()
    /** What is stored, by fingerprint: what a catalog update compares against. */
    @Query("SELECT `key`, coreHash FROM titles") suspend fun hashes(): List<KeyHash>
    @Query("DELETE FROM titles WHERE `key` IN (:keys)") suspend fun deleteTitles(keys: List<String>)
    @Query("SELECT `key`, search, year FROM titles WHERE lang < $OTHER_LANGUAGE AND (`key` LIKE 'm:t%' OR `key` LIKE 's:t%')") suspend fun withTmdbKey(): List<KnownTitle>
    /** Found with "Search all languages", in one the viewer does not follow. */
    @Query("SELECT `key`, search, year FROM titles WHERE lang >= $OTHER_LANGUAGE") suspend fun withOtherLanguage(): List<KnownTitle>
    @Query("SELECT `key`, name, search, year FROM titles WHERE `key` IN (:keys)") suspend fun namesOf(keys: List<String>): List<nl.boschtv.tv.data.household.KnownTitle>
    @Query("SELECT `key`, name, search, year FROM titles WHERE search IN (:names)") suspend fun namedAs(names: List<String>): List<nl.boschtv.tv.data.household.KnownTitle>
    @Query("SELECT `key`, search, year FROM titles WHERE lang < $OTHER_LANGUAGE AND search IN (:names)") suspend fun namedHere(names: List<String>): List<KnownTitle>
    @Query("SELECT `key`, coreHash FROM titles WHERE `key` IN (:keys)") suspend fun fingerprints(keys: List<String>): List<KeyHash>
    @Query("SELECT `key`, poster, pBackdrop, pPlot FROM titles WHERE `key` IN (:keys)") suspend fun providerArt(keys: List<String>): List<ProviderArt>
    @Query("SELECT * FROM titles WHERE `key` IN (:keys)") suspend fun titles(keys: List<String>): List<TitleEntity>
    /**
     * The same title stored under a new key (it got its TMDB number, or lost it): what was gathered under
     * the old key fills in what the new entry lacks, so its poster and description do not go blank. TMDB
     * is still asked for the new entry ([TitleEntity.tmdbAt] stays as it is).
     */
    @Query(
        "UPDATE titles SET poster = COALESCE(NULLIF(poster, ''), :poster), pBackdrop = COALESCE(pBackdrop, :pBackdrop), " +
            "pPlot = COALESCE(pPlot, :pPlot), tPoster = COALESCE(NULLIF(tPoster, ''), :tPoster), tBackdrop = COALESCE(tBackdrop, :tBackdrop), " +
            "tGenres = tGenres | :tGenres, genres = genres | :tGenres, dPlot = COALESCE(dPlot, :dPlot), dBackdrop = COALESCE(dBackdrop, :dBackdrop), " +
            "lPlotLocale = CASE WHEN lPlot IS NULL THEN :lPlotLocale ELSE lPlotLocale END, lPlot = COALESCE(lPlot, :lPlot) WHERE `key` = :key"
    )
    suspend fun carryOver(
        key: String, poster: String?, pBackdrop: String?, pPlot: String?, tPoster: String?, tBackdrop: String?, tGenres: Long,
        dPlot: String?, dBackdrop: String?, lPlot: String?, lPlotLocale: String?,
    )
    /** Only rows whose genres are out of date are written. */
    @Query("UPDATE titles SET genres = pGenres | dGenres | tGenres WHERE genres != (pGenres | dGenres | tGenres)") suspend fun refreshGenres()
    @Query("SELECT COUNT(*) FROM titles WHERE lang < $OTHER_LANGUAGE") suspend fun titleCount(): Int
    @Query("UPDATE titles SET lPlot = :plot, lPlotLocale = :locale WHERE `key` = :key")
    suspend fun setLocalPlot(key: String, plot: String?, locale: String)
    /** The stored titles of [kind] the provider gave no poster for. */
    @Query("SELECT `key` FROM titles WHERE kind = :kind AND lang < $OTHER_LANGUAGE AND (poster IS NULL OR poster = '')")
    suspend fun withoutPoster(kind: Int): List<String>

    /**
     * Titles with a TMDB id not looked up at TMDB yet: first those with no poster at all (they show as a
     * blank tile), then the provider's top list, then the newest, then home language.
     */
    @Query(
        "SELECT `key` FROM titles WHERE tmdbAt = 0 AND (`key` LIKE 'm:t%' OR `key` LIKE 's:t%') " +
            "ORDER BY COALESCE(NULLIF(tPoster, ''), NULLIF(poster, '')) IS NOT NULL, topRank = 0, topRank, addedTs DESC, lang LIMIT :limit"
    )
    suspend fun withoutTmdb(limit: Int): List<String>
    /** A poster from a TMDB list; the full lookup ([setTmdb]) still follows for the rest. */
    @Query("UPDATE titles SET tPoster = :url WHERE `key` = :key") suspend fun setTmdbPoster(key: String, url: String)
    /**
     * TMDB's answer for one title. [plot] null: TMDB has no description in [locale], the provider's stays.
     * [english] stands in where the provider's own description goes, so the provider's replaces it when
     * its page comes in with one ([setDetail]).
     */
    @Query(
        "UPDATE titles SET tPoster = :poster, tBackdrop = :backdrop, tGenres = :genres, genres = pGenres | dGenres | :genres, " +
            "lPlot = :plot, lPlotLocale = :locale, dPlot = COALESCE(dPlot, :english), tRuntime = :runtime, tLogo = :logo, tCard = :keyArt, tAlt = :alt, tmdbAt = :at WHERE `key` = :key"
    )
    suspend fun setTmdb(key: String, poster: String, backdrop: String?, genres: Long, plot: String?, locale: String, english: String?, runtime: Int, logo: String, keyArt: String, alt: String, at: Long)

    @RawQuery suspend fun rows(query: SupportSQLiteQuery): List<TitleRow>
    @RawQuery suspend fun count(query: SupportSQLiteQuery): Int
    @RawQuery suspend fun tally(query: SupportSQLiteQuery): List<Tally>

    @Query("SELECT * FROM titles WHERE `key` = :key") suspend fun title(key: String): TitleEntity?
    @Query("SELECT $ROW_COLUMNS FROM titles WHERE `key` IN (:keys)") suspend fun rowsByKeys(keys: List<String>): List<TitleRow>
    @Query("SELECT services FROM titles WHERE services != 0 AND lang < $OTHER_LANGUAGE") suspend fun serviceMasks(): List<Long>
    @Query("SELECT genres FROM titles WHERE genres != 0 AND lang < $OTHER_LANGUAGE") suspend fun genreMasks(): List<Long>

    /**
     * Films whose page at the provider was not asked for yet: first those still missing a description or a
     * picture (TMDB had none, or was not asked yet), then home language before English, newest first.
     */
    @Query(
        "SELECT `key`, sourceId FROM titles WHERE kind = 0 AND enriched = 0 AND lang < $OTHER_LANGUAGE " +
            "ORDER BY (COALESCE(lPlot, dPlot, pPlot) IS NOT NULL AND COALESCE(dBackdrop, pBackdrop, tBackdrop) IS NOT NULL), lang, addedTs DESC LIMIT :limit"
    )
    suspend fun toEnrich(limit: Int): List<EnrichTarget>

    @Query(
        "UPDATE titles SET dPlot = COALESCE(:plot, dPlot), dBackdrop = COALESCE(:backdrop, dBackdrop), dGenres = :genres, " +
            "genres = pGenres | :genres | tGenres, durationSecs = :durationSecs, actors = :actors, director = :director, " +
            "trailer = :trailer, enriched = 1, detailAt = :at WHERE `key` = :key"
    )
    suspend fun setDetail(
        key: String, plot: String?, backdrop: String?, genres: Long, durationSecs: Long,
        actors: String?, director: String?, trailer: String?, at: Long,
    )

    @Query("UPDATE titles SET enriched = 2 WHERE `key` = :key") suspend fun markEnrichFailed(key: String)
    @Query("UPDATE titles SET enriched = 0 WHERE enriched = 2") suspend fun retryFailedEnrichment()
    @Query("UPDATE titles SET detailAt = :at WHERE `key` = :key") suspend fun touchDetail(key: String, at: Long)

    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun insertEpisodes(items: List<EpisodeEntity>)
    @Query("DELETE FROM episodes WHERE titleKey = :key") suspend fun deleteEpisodes(key: String)
    @Query("SELECT * FROM episodes WHERE titleKey = :key ORDER BY season, number") suspend fun episodes(key: String): List<EpisodeEntity>
    /** Every episode of the series that had one added since [since] (Unix seconds). */
    @Query("SELECT * FROM episodes WHERE titleKey IN (SELECT DISTINCT titleKey FROM episodes WHERE addedTs > :since)") suspend fun episodesOfSeriesAddedTo(since: Long): List<EpisodeEntity>
    @Query("SELECT * FROM episodes WHERE id = :id") suspend fun episode(id: String): EpisodeEntity?
}

/**
 * No programme lasts longer than two days. Said in every question about a stretch of time: the guide is kept in
 * order of start, and without it all of the days that are over (for catch-up) are gone through to find what is on now.
 */
private const val LONGEST_PROGRAMME = 172_800_000L

@Dao
interface ChannelDao {
    /** What each channel shows from [from] to [to], as GuideGenre bits per programme: what kind of channel it is. */
    @Query("SELECT channelId, genres FROM programmes WHERE stop > :from AND start < :to AND start > :from - $LONGEST_PROGRAMME")
    suspend fun genresBetween(from: Long, to: Long): List<ChannelGenres>

    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun insertChannels(items: List<ChannelEntity>)
    @Query("DELETE FROM channels WHERE gen != :gen") suspend fun pruneChannels(gen: Long)
    @Query("DELETE FROM channel_groups") suspend fun clearGroups()
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun insertGroups(items: List<ChannelGroupEntity>)

    @Query("SELECT * FROM channel_groups ORDER BY sort") suspend fun groups(): List<ChannelGroupEntity>
    @Query("SELECT * FROM channels WHERE groupId = :groupId ORDER BY num") suspend fun byGroup(groupId: String): List<ChannelEntity>
    @Query("SELECT * FROM channels ORDER BY sort") suspend fun all(): List<ChannelEntity>
    @Query("SELECT * FROM channels WHERE id = :id") suspend fun channel(id: Long): ChannelEntity?
    @Query("SELECT * FROM channels WHERE family = :family ORDER BY sort") suspend fun family(family: String): List<ChannelEntity>
    @Query("SELECT COUNT(*) FROM channels") suspend fun count(): Int
    @Query("SELECT * FROM channels WHERE search LIKE '%' || :q || '%' ORDER BY sort LIMIT :limit")
    suspend fun search(q: String, limit: Int): List<ChannelEntity>

    /** Channels by their folded name ([ChannelEntity.search]) or guide id: how a favourite finds its channel. */
    @Query("SELECT * FROM channels WHERE search IN (:names) ORDER BY sort") suspend fun byNames(names: List<String>): List<ChannelEntity>
    @Query("SELECT * FROM channels WHERE epgId IN (:epgIds) ORDER BY sort") suspend fun byEpgIds(epgIds: List<String>): List<ChannelEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun insertProgrammes(items: List<ProgrammeEntity>)
    @Query("DELETE FROM programmes WHERE channelId = :id") suspend fun clearProgrammes(id: Long)
    @Query("DELETE FROM programmes WHERE channelId IN (:ids)") suspend fun clearProgrammesOf(ids: List<Long>)
    /** A channel's listings from [after] on: what a fresh guide replaces. What already aired stays (to watch back). */
    @Query("DELETE FROM programmes WHERE channelId IN (:ids) AND stop > :after") suspend fun clearProgrammesAfter(ids: List<Long>, after: Long)
    /** Past programmes go, except on channels the provider keeps an archive of (any copy of it): those stay to watch back, up to [archived]. */
    @Query("DELETE FROM programmes WHERE stop < :archived OR (stop < :before AND channelId NOT IN (SELECT id FROM channels WHERE archive = 1 " +
        "OR (family != '' AND family IN (SELECT family FROM channels WHERE archive = 1))))")
    suspend fun pruneProgrammes(before: Long, archived: Long)

    @Query("SELECT DISTINCT channelId FROM programmes") suspend fun programmeChannels(): List<Long>
    /** Moves the listings of [from] that are on while [to] has nothing. */
    @Query("UPDATE OR IGNORE programmes SET channelId = :to WHERE channelId = :from AND NOT EXISTS (SELECT 1 FROM programmes h " +
        "WHERE h.channelId = :to AND h.start < programmes.stop AND h.stop > programmes.start AND h.start > programmes.start - $LONGEST_PROGRAMME)")
    suspend fun moveProgrammes(from: Long, to: Long)

    /**
     * The guide is kept once per channel: on the first of its copies in channel order. This brings listings
     * that are on another copy there: from a version that stored them on every copy, or because a sync put
     * another copy first. What the first copy already has at that time stays, so nothing shows twice.
     * [gen]: only channels of this sync count as first; the others are about to go.
     */
    @Transaction
    suspend fun gatherProgrammes(gen: Long? = null) {
        val channels = all()
        val homes = HashMap<String, Long>()
        for (c in channels) if (c.family != "" && (gen == null || c.gen == gen) && c.family !in homes) homes[c.family] = c.id
        val filled = programmeChannels().toHashSet()
        for (c in channels) {
            val home = homes[c.family] ?: continue
            if (home == c.id || c.id !in filled) continue
            moveProgrammes(c.id, home)
            clearProgrammes(c.id)
        }
    }

    /** What already aired on these titles and is still in the provider's archive (of any copy of the channel): missed episodes. */
    @Query("SELECT $AIRING FROM programmes p JOIN channels c ON c.id = p.channelId " +
        "JOIN (SELECT COALESCE(NULLIF(family, ''), id) AS fam, MAX(archiveDays) AS days FROM channels WHERE archive = 1 GROUP BY fam) a ON a.fam = $FAMILY " +
        "WHERE p.stop <= :now AND p.title IN (:titles) " +
        "AND p.start > :now - (CASE WHEN a.days > 0 THEN a.days ELSE 2 END) * 86400000 " +
        "GROUP BY $FAMILY, p.start ORDER BY p.start DESC, MIN(c.sort) LIMIT :limit")
    suspend fun missed(titles: List<String>, now: Long, limit: Int): List<Airing>

    /** Programmes whose title contains [q] and that have not ended yet, soonest first. */
    @Query("SELECT p.channelId AS channelId, c.name AS channelName, c.logo AS logo, p.start AS start, p.stop AS stop, p.title AS title " +
        "FROM programmes p JOIN channels c ON c.id = p.channelId " +
        "WHERE p.stop > :now AND p.title LIKE '%' || :q || '%' ORDER BY p.start, c.sort LIMIT :limit")
    suspend fun searchProgrammes(q: String, now: Long, limit: Int): List<GuideHit>
    @Query("SELECT * FROM programmes WHERE channelId = :id AND stop > :from ORDER BY start LIMIT :limit")
    suspend fun programmes(id: Long, from: Long, limit: Int): List<ProgrammeEntity>

    /** Whether a channel's listings came from [source] (the free guide: then the provider's are not asked for). */
    @Query("SELECT EXISTS(SELECT 1 FROM programmes WHERE channelId = :id AND source = :source)") suspend fun hasSource(id: Long, source: Int): Boolean
    /** Channels with listings from [source] that run past [until]. */
    @Query("SELECT DISTINCT channelId FROM programmes WHERE source = :source AND stop > :until") suspend fun withSource(source: Int, until: Long): List<Long>

    /**
     * Programmes starting or running between [from] and [to] that are any of [genres] (0: all), each once
     * per channel however many copies it has. Soonest first, then in channel order.
     */
    @Query("SELECT $AIRING FROM programmes p JOIN channels c ON c.id = p.channelId " +
        "WHERE p.stop > :from AND p.start < :to AND p.start > :from - $LONGEST_PROGRAMME AND (:genres = 0 OR (p.genres & :genres) != 0) AND (p.genres & :without) = 0 " +
        "GROUP BY $FAMILY, p.start ORDER BY p.start, MIN(c.sort) LIMIT :limit")
    suspend fun airings(from: Long, to: Long, genres: Long, without: Long, limit: Int): List<Airing>

    /** What is on now on every channel, once per channel. */
    @Query("SELECT $AIRING FROM programmes p JOIN channels c ON c.id = p.channelId " +
        "WHERE p.start <= :now AND p.stop > :now AND p.start > :now - $LONGEST_PROGRAMME GROUP BY $FAMILY ORDER BY MIN(c.sort)")
    suspend fun onNow(now: Long): List<Airing>

    /**
     * What the guide has with [q] in its title, its second line (the competition, the episode), its kind or its
     * channel's name (that of any copy: "NPO 1 4K"), from [from] to [to], soonest first ([latest]: latest first).
     * Once per channel and time.
     */
    @Query("SELECT $AIRING FROM programmes p JOIN channels c ON c.id = p.channelId " +
        "WHERE p.stop > :from AND p.start < :to AND p.start > :from - $LONGEST_PROGRAMME AND (p.genres & :exclude) = 0 AND (p.title LIKE '%' || :q || '%' OR p.subtitle LIKE '%' || :q || '%' " +
        "OR p.categories LIKE '%' || :q || '%' OR c.name LIKE '%' || :q || '%' " +
        "OR c.family IN (SELECT family FROM channels WHERE family != '' AND name LIKE '%' || :q || '%')) " +
        "GROUP BY $FAMILY, p.start ORDER BY CASE WHEN :latest THEN -p.start ELSE p.start END, MIN(c.sort) LIMIT :limit")
    suspend fun searchAirings(q: String, from: Long, to: Long, exclude: Long, latest: Boolean, limit: Int): List<Airing>

    /** The same for text in another alphabet than A to Z, with a pattern of [nl.boschtv.tv.core.SearchText.glob]. */
    @Query("SELECT $AIRING FROM programmes p JOIN channels c ON c.id = p.channelId " +
        "WHERE p.stop > :from AND p.start < :to AND p.start > :from - $LONGEST_PROGRAMME AND (p.genres & :exclude) = 0 AND (p.title GLOB :glob OR p.subtitle GLOB :glob " +
        "OR p.categories GLOB :glob OR c.name GLOB :glob " +
        "OR c.family IN (SELECT family FROM channels WHERE family != '' AND name GLOB :glob)) " +
        "GROUP BY $FAMILY, p.start ORDER BY CASE WHEN :latest THEN -p.start ELSE p.start END, MIN(c.sort) LIMIT :limit")
    suspend fun searchAiringsGlob(glob: String, from: Long, to: Long, exclude: Long, latest: Boolean, limit: Int): List<Airing>

    /** Every coming airing of a programme by its title, once per channel. */
    @Query("SELECT $AIRING FROM programmes p JOIN channels c ON c.id = p.channelId " +
        "WHERE p.stop > :now AND p.title = :title COLLATE NOCASE GROUP BY $FAMILY, p.start ORDER BY p.start, MIN(c.sort) LIMIT :limit")
    suspend fun airingsOf(title: String, now: Long, limit: Int): List<Airing>

    /** The airings of these titles from [from] to [to]: the next episode of shows you watch. */
    @Query("SELECT $AIRING FROM programmes p JOIN channels c ON c.id = p.channelId " +
        "WHERE p.stop > :from AND p.start < :to AND p.start > :from - $LONGEST_PROGRAMME AND p.title IN (:titles) GROUP BY $FAMILY, p.start ORDER BY p.start, MIN(c.sort) LIMIT :limit")
    suspend fun airingsOfAll(titles: List<String>, from: Long, to: Long, limit: Int): List<Airing>

    /** Sport on from [from] to [to], with the channel's group: what live matches are looked for in. */
    @Query("SELECT $AIRING FROM programmes p JOIN channels c ON c.id = p.channelId " +
        "WHERE p.stop > :from AND p.start < :to AND p.start > :from - $LONGEST_PROGRAMME AND (p.genres & :sport) != 0 GROUP BY $FAMILY, p.start ORDER BY p.start, MIN(c.sort)")
    suspend fun sportBetween(from: Long, to: Long, sport: Long): List<Airing>

    /** The latest a channel's guide reaches. */
    @Query("SELECT MAX(stop) FROM programmes") suspend fun guideEnd(): Long?
}

/**
 * A channel's family, or for a catalog from before families were kept, the channel itself. A query grouped by
 * it shows one copy's listing per airing, and copies can differ (one fetched on its own has no episode). So
 * every such query also orders by MIN(c.sort): SQLite then takes the other columns from the first copy in
 * channel order, the same one in every list. Without it, which copy shows depends on the order of the rows.
 */
private const val FAMILY = "COALESCE(NULLIF(c.family, ''), c.id)"

private const val AIRING = "p.channelId AS channelId, c.name AS channelName, c.logo AS logo, c.family AS family, p.start AS start, p.stop AS stop, " +
    "p.title AS title, p.description AS description, p.subtitle AS subtitle, p.categories AS categories, p.genres AS genres, " +
    "p.episode AS episode, p.image AS image, p.year AS year"

@Dao
interface TrendDao {
    @Query("DELETE FROM trending WHERE listId = :listId") suspend fun clear(listId: String)
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun insert(items: List<TrendEntity>)
    @Query("SELECT titleKey FROM trending WHERE listId = :listId ORDER BY rank") suspend fun keys(listId: String): List<String>
    /** The lists whose name begins with [prefix], such as "real:" ([nl.boschtv.tv.data.Trends.realName]). */
    @Query("SELECT * FROM trending WHERE listId LIKE :prefix || '%'") suspend fun startingWith(prefix: String): List<TrendEntity>
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun saveCollections(items: List<CollectionEntity>)
    @Query("SELECT * FROM collections WHERE titleKey IN (:keys)") suspend fun collections(keys: List<String>): List<CollectionEntity>
}
