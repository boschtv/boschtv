package nl.boschtv.tv.data

import nl.boschtv.tv.R
import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ChannelGroupEntity

/** Quality tags never identify a station. Region, language, numbers and time shifts still do. */
object LiveChannels {
    private val emptyQualityBrackets = Regex("""\(\s*\)|\[\s*]""")
    private val spaces = Regex("\\s+")
    private val uhdQuality = Regex("(?i)\\buhd\\b")
    private val fhdQuality = Regex("(?i)\\b(fhd|full\\s*hd)\\b")
    private val hdQuality = Regex("(?i)\\bhd\\b")
    private val guideSeparators = Regex("[ ._-]+")
    private val quality = Regex("""(?i)(?<![\p{L}\p{N}])(?:\d{1,3}\s*k|uhd|fhd|full\s*hd|hd|sd|hevc|h[ .]?265|h[ .]?264|\d{2,3}\s*fps|raw|dolby)(?![\p{L}\p{N}])(?:\+(?!\d))?""")
    private val advertisedK = Regex("""(?i)(?<![\p{L}\p{N}])(\d{1,3})\s*k(?![\p{L}\p{N}])""")
    fun name(raw: String): String = quality.replace(raw, " ")
        .replace(emptyQualityBrackets, " ")
        .replace(spaces, " ").trim(' ', '|', '-', '┃', ':', '•', '–', '—', '_')
    fun key(ch: ChannelEntity): String = Titles.fold(name(ch.name))
    fun rank(ch: ChannelEntity): Int {
        val resolution = advertisedK.findAll(ch.name).map { it.groupValues[1].toInt() }.maxOrNull() ?: 0
        return when {
            resolution >= 4 -> resolution
            uhdQuality.containsMatchIn(ch.name) -> 4
            resolution >= 2 -> 3
            fhdQuality.containsMatchIn(ch.name) -> 3
            hdQuality.containsMatchIn(ch.name) -> 2
            else -> 1
        }
    }
    fun variants(channels: List<ChannelEntity>): List<ChannelEntity> = channels.map { it to rank(it) }
        .sortedWith(compareByDescending<Pair<ChannelEntity, Int>> { it.second }.thenBy { it.first.sort }).map { it.first }
    fun station(copies: List<ChannelEntity>): ChannelEntity = variants(copies).first().let { best ->
        best.copy(name = name(best.name), sort = copies.minOf { it.sort }, num = copies.minOf { it.num })
    }
    fun guideKey(id: String): String = quality.replace(id.lowercase(), "").replace(guideSeparators, ".").trim('.')
    fun bundles(channels: List<ChannelEntity>): List<List<ChannelEntity>> = channels.groupBy(::key).values.flatMap { copies ->
        val guides = copies.mapNotNull { it.epgId?.takeIf(String::isNotBlank)?.let(::guideKey) }.distinct()
        if (guides.size <= 1) listOf(copies) else copies.groupBy { it.epgId?.takeIf(String::isNotBlank)?.let(::guideKey) ?: "unknown:${it.id}" }.values.toList()
    }
    fun distinct(channels: List<ChannelEntity>): List<ChannelEntity> = bundles(channels).map(::station).sortedBy { it.sort }

    /** Ten most recently watched logical stations, then every remaining favorite in its saved order. */
    fun homeChannels(favorites: List<ChannelEntity>, recent: List<ChannelEntity>): List<ChannelEntity> =
        homeBundles(favorites, recent).map(::station)

    /** Uses the same representatives as [homeChannels], even if a recent quality copy has another ID. */
    fun homeFavoriteIds(favorites: List<ChannelEntity>, recent: List<ChannelEntity>): Set<Long> {
        val ids = favorites.mapTo(HashSet()) { it.id }
        return homeBundles(favorites, recent).filter { copies -> copies.any { it.id in ids } }.mapTo(HashSet()) { station(it).id }
    }

    private fun homeBundles(favorites: List<ChannelEntity>, recent: List<ChannelEntity>): List<List<ChannelEntity>> {
        val favoriteOrder = favorites.distinctBy { it.id }.mapIndexed { index, channel -> channel.id to index }.toMap()
        val recentOrder = recent.distinctBy { it.id }.mapIndexed { index, channel -> channel.id to index }.toMap()
        // Build once from the combined identities, so a missing guide ID is never accidentally joined
        // when the same station name refers to multiple countries or regional feeds.
        val all = bundles((favorites + recent).distinctBy { it.id })
        val watched = all.filter { copies -> copies.any { it.id in recentOrder } }
            .sortedBy { copies -> copies.minOf { recentOrder[it.id] ?: Int.MAX_VALUE } }.take(10)
        return watched + all.filter { copies -> copies !in watched && copies.any { it.id in favoriteOrder } }
            .sortedBy { copies -> copies.minOf { favoriteOrder[it.id] ?: Int.MAX_VALUE } }
    }

    enum class Category(val label: Int) {
        DUTCH(R.string.live_dutch), BELGIAN(R.string.live_belgian), SPORTS(R.string.live_sports),
        KIDS(R.string.live_kids), NEWS(R.string.live_news), FILMS(R.string.live_films),
        DOCUMENTARY(R.string.live_documentary), MUSIC(R.string.live_music), OTHER(R.string.live_other)
    }
    private val categoryPatterns = listOf(
        "sport.*|espn|ziggo sport|viaplay|eurosport|f1|formula.*|formule.*" to Category.SPORTS,
        "kids|jeugd|kinderen|nick.*|disney|cartoon|baby.*" to Category.KIDS,
        "news|nieuws|cnn|bbc world|euronews|al jazeera" to Category.NEWS,
        "movie.*|film.*|cinema|film1" to Category.FILMS,
        "natuur|document.*|discovery|national geographic|nat geo|history|animal planet" to Category.DOCUMENTARY,
        "music|muziek|mtv|mezzo|vh1" to Category.MUSIC,
        "belgie|belgium|belgian|vlaams|vlaanderen|vrt|canvas|vtm|een" to Category.BELGIAN,
        "nederland.*|dutch|netherlands|basis tv|npo|rtl [4578]|sbs ?[69]|net5|veronica|comedy central|amusement" to Category.DUTCH,
    ).map { (pattern, category) -> Regex("\\b(?:$pattern)\\b") to category }
    fun category(group: String, channel: String): Category {
        val text = Titles.fold("$group $channel")
        return categoryPatterns.firstOrNull { (pattern, _) -> pattern.containsMatchIn(text) }?.second ?: Category.OTHER
    }

    private val sportsGuideIdentity = Regex("""(?i)(?:^|[^a-z])(?:espn|ziggo[ ._-]*sports?|viaplay|eurosport|sky[ ._-]*sports?|tnt[ ._-]*sports?|bt[ ._-]*sports?|premier[ ._-]*sports?|play[ ._-]*sports?|fox[ ._-]*sports?|nfl[ ._-]*network|nba[ ._-]*tv|golf[ ._-]*channel|tennis[ ._-]*channel|f1[ ._-]*tv|motorsport[ ._-]*tv|racing[ ._-]*tv|sportsnet)(?=\d|[^a-z]|$)""")

    /** A broad Sports folder alone doesn't establish what an anonymous numbered feed carries. */
    fun hasSportsIdentity(channel: ChannelEntity): Boolean =
        sportsGuideIdentity.containsMatchIn(channel.name) || sportsGuideIdentity.containsMatchIn(channel.epgId.orEmpty())

    /** Focused guide: recognizable Dutch/English sports stations plus ones this profile chose to watch. */
    fun sportsGuide(channels: List<ChannelEntity>, groups: List<ChannelGroupEntity>, familiarIds: Set<Long>): List<ChannelEntity> {
        val groupNames = groups.associate { it.id to it.name }
        val languages = LiveChannelLanguage(groups)
        data class Pick(val station: ChannelEntity, val language: Int, val familiar: Boolean)
        return bundles(channels).mapNotNull { copies ->
            if (copies.none { category(groupNames[it.groupId].orEmpty(), it.name) == Category.SPORTS || hasSportsIdentity(it) }) return@mapNotNull null
            val familiar = copies.any { it.id in familiarIds }
            val language = copies.minOf { languages.rank(it) }
            if (!familiar && (language > 1 || copies.none(::hasSportsIdentity))) return@mapNotNull null
            Pick(station(copies), language, familiar)
        }.sortedWith(compareBy<Pick> { it.language }.thenByDescending { it.familiar }.thenBy { it.station.sort }).map { it.station }
    }

    fun grouped(channels: List<ChannelEntity>, groups: List<ChannelGroupEntity>): Map<Category, List<ChannelEntity>> {
        val names = groups.associate { it.id to it.name }
        // Classify each logical station once; duplicate provider folders cannot duplicate stations across sections.
        return bundles(channels).groupBy { copies ->
            val preferred = variants(copies).first()
            category(names[preferred.groupId].orEmpty(), preferred.name)
        }.mapValues { (_, copies) -> copies.map(::station).sortedBy { it.sort } }
    }
}
