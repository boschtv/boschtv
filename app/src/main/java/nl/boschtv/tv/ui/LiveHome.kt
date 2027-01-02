package nl.boschtv.tv.ui

import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChangedBy
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import nl.boschtv.tv.AppContainer
import nl.boschtv.tv.R
import nl.boschtv.tv.core.GuideGenre
import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.LiveChannels
import nl.boschtv.tv.data.LiveArt
import nl.boschtv.tv.data.on
import nl.boschtv.tv.data.db.Airing
import nl.boschtv.tv.data.db.ProgrammeEntity
import nl.boschtv.tv.data.sport.FightNight
import nl.boschtv.tv.data.sport.EventChannels
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.Follow
import nl.boschtv.tv.data.sport.Follows
import nl.boschtv.tv.data.sport.LiveSport
import nl.boschtv.tv.data.sport.Sport
import nl.boschtv.tv.data.sport.SportKind
import nl.boschtv.tv.data.sport.SportTile
import nl.boschtv.tv.player.LiveBadge
import nl.boschtv.tv.player.LiveRed
import nl.boschtv.tv.player.Playback
import nl.boschtv.tv.player.hm
import nl.boschtv.tv.player.dayTime
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

/** One tile on the Live TV page: a channel, a programme, or a match with the channels that show it. */
sealed interface LiveItem { val key: String }
data class ChannelTile(val ch: LiveChannel, val now: Airing?) : LiveItem { override val key get() = "c/${ch.family}" }
data class ProgrammeTile(val a: Airing, val ch: LiveChannel?, val missed: Boolean = false, val art: LiveArt.Art? = null) : LiveItem { override val key get() = "p/${a.family}/${a.start}/${a.title}" }
data class MatchTile(val m: LiveSport.Match) : LiveItem { override val key get() = "m/${m.event.id}" }
/** The way into the whole TV guide, or the full channel list: the page itself only shows a selection. */
/** The way into the TV guide ([guide]), all channels, ([search]) a search of live TV, or ([sports]) every sport there is. */
data class ShortcutTile(val guide: Boolean, val search: Boolean = false, val clubs: Boolean = false, val sports: Boolean = false, val stats: Boolean = false,
    /** On the tile of all sports: the first few sports of today, and how many matches there are. */
    val kinds: List<SportKind> = emptyList(), val count: Int = 0) : LiveItem { override val key get() = when { sports -> "s/sports"; stats -> "s/stats"; clubs -> "s/clubs"; search -> "s/search"; guide -> "s/guide"; else -> "s/channels" } }
/** [posters]: a row of films, shown as posters as on the film pages. */
data class LiveRowData(val id: String, val title: String, val items: List<LiveItem>, val posters: Boolean = false) {
    /** Every tile once: a guide can have the same programme twice, and two tiles with one key end the app. */
    fun once(): LiveRowData = items.distinctBy { it.key }.let { if (it.size == items.size) this else copy(items = it) }
}

fun Airing.programme() = ProgrammeEntity(channelId = channelId, start = start, stop = stop, title = title, description = description,
    subtitle = subtitle, categories = categories, genres = genres, episode = episode, image = image, year = year)

private const val DAY = 86_400_000L

/**
 * The rows of the Live TV page, made fresh from the guide, what this profile watched and saved, and the sport.
 * [first] gets the rows of channels as soon as they are there: they only need to know what is on now, while the
 * films and the evening are read from the whole guide, which takes a TV a few seconds with a large one.
 */
private suspend fun buildRows(c: AppContainer, favorites: Set<String>, first: (suspend (List<LiveRowData>) -> Unit)? = null): List<LiveRowData> = withContext(Dispatchers.IO) {
    val now = System.currentTimeMillis()
    val dao = c.db.channels()
    // Read next to each other: neither needs the other.
    val nowRead = async { dao.onNow(now) }
    val snap = c.live.snapshot()
    if (snap.all.isEmpty()) return@withContext emptyList()
    fun chOf(a: Airing) = snap.byFamily[a.family] ?: snap.of(a.channelId)
    val onNow = nowRead.await().mapNotNull { a -> chOf(a)?.let { it.family to a } }.toMap()
    fun tile(ch: LiveChannel) = ChannelTile(ch, onNow[ch.family])
    fun prog(a: Airing, missed: Boolean = false) = ProgrammeTile(a, chOf(a), missed)
    val clean = GuideGenre.ADULT
    val rows = ArrayList<LiveRowData>()

    // The channels watched in full screen, the last one first: in the history after a minute (see LiveSession.remember).
    // Not the channel the big picture plays: that is a preview, and on the first visit just the first channel.
    val recent = c.liveLibrary.recentChannels(15).mapNotNull { snap.byFamily[it.family] }.distinctBy { it.family }
    if (recent.isNotEmpty()) rows += LiveRowData("continue", Texts.get(R.string.continue_watching), recent.map(::tile))

    // What is on now on the ordinary channels, as programmes (not channels), in channel order.
    val mainChannels = snap.main
    val onTv = mainChannels.mapNotNull { ch -> onNow[ch.family]?.takeIf { !GuideGenre.any(it.genres, clean) }?.let { ProgrammeTile(it, ch) } }
    if (onTv.size >= 3) rows += LiveRowData("now/tv", Texts.get(R.string.now_on_tv), onTv.take(40))

    // Sport on now (the matches are in their own row above), and what else is on, by kind, in channel order.
    val nowList = onNow.values.filter { !GuideGenre.any(it.genres, clean) }.sortedBy { chOf(it)?.number ?: 9999 }
    fun nowRow(id: String, title: Int, mask: Long) {
        val list = nowList.filter { GuideGenre.any(it.genres, mask) && !GuideGenre.any(it.genres, GuideGenre.FILM) }.take(if (id == "now/sport") 90 else 30)
        if (list.size >= 3) rows += LiveRowData(id, Texts.get(title), list.map { prog(it) })
    }
    nowRow("now/sport", R.string.now_sport, GuideGenre.SPORT or GuideGenre.FOOTBALL or GuideGenre.MOTORSPORT)

    val favs = snap.all.filter { it.family in favorites }
    if (favs.isNotEmpty()) rows += LiveRowData("favorites", Texts.get(R.string.favorites), favs.map(::tile))
    // Popular: what many people watch now. No service tells an app what is watched this minute, so: the
    // channels showing today's biggest matches while they are on, then the country's most watched channels
    // (yearly viewing shares) that have something on; for a country not on that list, its first channels.
    val country = c.prefs.content().country
    val home = c.prefs.content().prefix(country) + "/"
    val events = mySport(LiveRowsCache.sport, c.follows.mine.value).filter { it.onAir(now) && !it.unsure }.take(3).mapNotNull { m -> m.versions.firstOrNull { it.start <= now && it.until > now }?.channel }
    val reach = snap.listed.filter { it.family.startsWith(home) && it.family in onNow }
        .mapNotNull { ch -> nl.boschtv.tv.core.ChannelReach.rank(country, ch.family.substringAfter('/'))?.let { ch to it } }
        .sortedBy { it.second }.map { it.first }
    val fill = if (reach.size >= 8) emptyList() else snap.listed.filter { it.family.startsWith(home) && it.family in onNow }.take(12)
    val popular = (events + reach + fill).distinctBy { it.family }.take(16)
    if (popular.isNotEmpty()) rows += LiveRowData("popular", Texts.get(R.string.live_popular), popular.map(::tile))

    // Then the viewer's countries and the topics, as in the channel list. Event channels only while an
    // event is on: the rest of the time they are empty placeholders.
    snap.groups.forEach { g ->
        val tiles = g.channels.map(::tile).let { t -> if (g.id == LiveChannels.Category.EVENTS.id) t.filter { it.now != null } else t }
        if (tiles.isNotEmpty()) rows += LiveRowData("g/${g.id}", g.name, tiles.take(60))
    }
    first?.invoke(rows.sortedBy { rowRank(it.id) }.map { it.once() })

    val saved = c.liveLibrary.savedNow()
    val later = saved.filter { it.start > 0 }.sortedBy { it.start }.mapNotNull { s ->
        val ch = snap.byFamily[s.family] ?: return@mapNotNull null
        ProgrammeTile(Airing(ch.main.id, s.channelName ?: ch.name, ch.logo, s.family, s.start, s.stop, s.title, s.description, s.subtitle, null, 0, null, s.image, null), ch, missed = s.stop <= now)
    }
    if (later.isNotEmpty()) rows += LiveRowData("later", Texts.get(R.string.later_add), later)

    // Shows followed, and shows watched for a while lately: the next time they are on, and what was missed.
    val followed = saved.filter { it.start == 0L }.map { it.title }
    val titles = (followed + c.liveLibrary.watchedTitles()).distinctBy { it.lowercase() }.take(60)
    if (titles.isNotEmpty()) {
        val daily = GuideGenre.NEWS or GuideGenre.TALK
        fun wanted(a: Airing) = a.title in followed || !GuideGenre.any(a.genres, daily)
        val next = dao.airingsOfAll(titles, now, now + 4 * DAY, 300).filter(::wanted).distinctBy { it.title.lowercase() }
        if (next.isNotEmpty()) rows += LiveRowData("shows", Texts.get(R.string.live_your_shows), next.map { prog(it) })
        val missed = dao.missed(titles, now, 60).filter(::wanted).distinctBy { it.title.lowercase() + it.start }
        if (missed.isNotEmpty()) rows += LiveRowData("missed", Texts.get(R.string.live_missed), missed.take(30).map { prog(it, missed = true) })
    }

    val zone = ZoneId.systemDefault()
    fun at(day: LocalDate, h: Int, m: Int = 0) = day.atTime(LocalTime.of(h, m)).atZone(zone).toInstant().toEpochMilli()
    val today = LocalDate.now(zone)
    val nightOver = at(today.plusDays(1), 3)
    val tomorrowOver = at(today.plusDays(2), 0)
    val soon = now - 10 * 60_000L

    // Films from now to the end of tomorrow, with posters and ratings from your library or TMDB.
    // Only on channels you have (the guide also holds every other country's), each airing once.
    val films = dao.airings(soon, tomorrowOver, GuideGenre.FILM, clean or GuideGenre.NEWS, 5000)
        .filter { chOf(it) != null && (it.start >= soon || it.stop > now + 30 * 60_000L) }.distinctBy { it.title.lowercase() + it.start }
    fun film(a: Airing) = ProgrammeTile(a, chOf(a), art = c.liveArt.of(a))
    // A film on SBS9 or RTL 7 is an event; the film channels show one after another all day. Those come after.
    val filmChannels = snap.groups.firstOrNull { it.id == LiveChannels.Category.FILMS.id }?.channels.orEmpty().mapTo(HashSet()) { it.family }
    fun onFilmChannel(a: Airing) = chOf(a)?.family in filmChannels
    val grown = films.filter { !GuideGenre.any(it.genres, GuideGenre.KIDS) }
    // Playing now: from the start of the night's films on the ordinary channels, best rated first.
    val filmsNow = grown.filter { it.start <= now && it.stop > now }.distinctBy { it.title.lowercase() }
        .sortedWith(compareBy<Airing> { onFilmChannel(it) }.thenByDescending { c.liveArt.of(it)?.rating ?: 0.0 })
    if (filmsNow.isNotEmpty()) rows += LiveRowData("films/now", Texts.get(R.string.films_now), filmsNow.take(30).map(::film), posters = true)
    // Still to start tonight, in time order, the ordinary channels first.
    val tonight = grown.filter { it.start > now && it.start < nightOver }.distinctBy { it.title.lowercase() }
        .sortedWith(compareBy<Airing> { onFilmChannel(it) }.thenBy { it.start })
    if (tonight.size >= 2) rows += LiveRowData("films/tonight", Texts.get(R.string.tonight_films), tonight.take(30).map(::film), posters = true)
    // By genre, in time order: now, tonight, tomorrow.
    listOf(
        GuideGenre.COMEDY to R.string.films_comedy, GuideGenre.ACTION to R.string.films_action, GuideGenre.DRAMA to R.string.films_drama,
        GuideGenre.CRIME to R.string.films_thriller, GuideGenre.ROMANCE to R.string.films_romance, GuideGenre.HORROR to R.string.films_horror,
        GuideGenre.FANTASY to R.string.films_fantasy, (GuideGenre.KIDS or GuideGenre.ANIMATION) to R.string.films_family,
    ).forEach { (mask, title) ->
        val list = films.filter { GuideGenre.any(it.genres, mask) }.distinctBy { it.title.lowercase() }
            .sortedWith(compareBy<Airing> { it.stop <= now || it.start > nightOver }.thenBy { onFilmChannel(it) }.thenBy { it.start })
        if (list.size >= 3) rows += LiveRowData("films/$mask", Texts.get(title), list.take(30).map(::film), posters = true)
    }

    // Tonight at half past eight on the ordinary channels: what the evening brings.
    val zone8 = at(today, 20, 30)
    if (now < zone8 + 30 * 60_000L) {
        val mainFamilies = mainChannels.mapTo(HashSet()) { it.family }
        val evening = dao.airings(zone8, zone8 + 60_000L, 0, clean, 3000).filter { chOf(it)?.family in mainFamilies && it.start > now }
            .sortedBy { chOf(it)?.number ?: 9999 }.distinctBy { chOf(it)?.family }
        if (evening.size >= 3) rows += LiveRowData("tonight/tv", Texts.get(R.string.tonight_on_tv), evening.take(40).map { prog(it) })
    }
    // The evening's programmes on the ordinary channels (not films, news or children's), in time order, each once.
    run {
        val mainFamilies = mainChannels.mapTo(HashSet()) { it.family }
        val shows = dao.airings(now, nightOver, 0, clean or GuideGenre.FILM or GuideGenre.NEWS or GuideGenre.KIDS or GuideGenre.SPORT or GuideGenre.FOOTBALL or GuideGenre.MOTORSPORT, 3000)
            .filter { it.start > now && chOf(it)?.family in mainFamilies }
            .sortedWith(compareBy<Airing> { it.start }.thenBy { chOf(it)?.number ?: 9999 }).distinctBy { it.title.lowercase() }
        if (shows.size >= 3) rows += LiveRowData("tonight/shows", Texts.get(R.string.shows_tonight), shows.take(40).map { prog(it) })
    }

    nowRow("now/news", R.string.now_news, GuideGenre.NEWS)
    // From now to the end of tomorrow, in time order, each title once.
    suspend fun ahead(id: String, title: Int, mask: Long, without: Long, to: Long = tomorrowOver) {
        val list = dao.airings(soon, to, mask, clean or without, 300).filter { it.stop > now && chOf(it) != null }.distinctBy { it.title.lowercase() }.take(30)
        if (list.size >= 3) rows += LiveRowData(id, Texts.get(title), list.map { prog(it) })
    }
    ahead("tv/series", R.string.series_on_tv, GuideGenre.SERIES or GuideGenre.SOAP, GuideGenre.FILM or GuideGenre.KIDS or GuideGenre.NEWS)
    ahead("tv/entertainment", R.string.entertainment_on_tv, GuideGenre.ENTERTAINMENT or GuideGenre.TALK or GuideGenre.LIFESTYLE,
        GuideGenre.FILM or GuideGenre.KIDS or GuideGenre.NEWS or GuideGenre.REALITY or GuideGenre.SPORT or GuideGenre.FOOTBALL or GuideGenre.MOTORSPORT)
    ahead("tv/docs", R.string.docs_on_tv, GuideGenre.DOCUMENTARY or GuideGenre.NATURE or GuideGenre.HISTORY, GuideGenre.FILM or GuideGenre.KIDS)
    // Kids' programmes only: Family Guy and The Simpsons are cartoons too.
    ahead("tv/kids", R.string.kids_on_tv, GuideGenre.KIDS, GuideGenre.FILM, to = nightOver)
    ahead("tv/reality", R.string.reality_on_tv, GuideGenre.REALITY, GuideGenre.FILM or GuideGenre.KIDS)
    ahead("tv/music", R.string.music_on_tv, GuideGenre.MUSIC, GuideGenre.FILM or GuideGenre.KIDS)
    run {
        val from = at(today.plusDays(1), 6)
        val list = dao.airings(from, tomorrowOver, GuideGenre.SPORT or GuideGenre.FOOTBALL or GuideGenre.MOTORSPORT, clean or GuideGenre.NEWS, 300)
            .filter { it.start >= from }.distinctBy { it.title.lowercase() }.take(90)
        if (list.size >= 3) rows += LiveRowData("tomorrow/sport", Texts.get(R.string.tomorrow_sport), list.map { prog(it) })
    }
    rows.sortedBy { rowRank(it.id) }.map { it.once() }
}

/**
 * The order of the rows: what is on (sport first, right under the matches of today), then the channels themselves (your favourites, your countries'
 * channels), what you follow, the evening's programmes, films in between, then the film genres and
 * the rest. Rows not named here keep their place after these, in the order they were made.
 */
internal val ROW_ORDER = listOf(
    "continue", "now/sport", "now/tv", "favorites", "g/country", "later", "shows", "missed", "popular", "tonight/tv", "films/now", "tonight/shows", "tv/series", "films/tonight",
    "tv/entertainment", "tv/reality", "tv/docs", "now/news", "films/genre", "tv/kids", "tv/music", "tomorrow/sport",
)

internal fun rowRank(id: String): Int = ROW_ORDER.indexOf(when {
    id.startsWith("films/") && id != "films/now" && id != "films/tonight" -> "films/genre"
    id == "g/${LiveChannels.FIRST_COUNTRY}" || id.startsWith("g/${LiveChannels.COUNTRY}") -> "g/country"
    else -> id
})
    .let { if (it < 0) ROW_ORDER.size else it }

/**
 * A row of sport programmes without the matches: those have their own tile in Today's sport, once each, with all
 * their channels. With sports chosen only those: the others are under All sports.
 */
internal fun sportRow(items: List<LiveItem>, matches: List<LiveSport.Match>, chosen: Set<SportKind>): List<LiveItem> =
    oneStage(items.filterIsInstance<ProgrammeTile>().filter { matchOn(matches, it.ch?.family, it.a.start, it.a.stop) == null }, matches)
        .filter { chosen.isEmpty() || sportOf(it.a) in chosen }.take(30)

/**
 * [items] with every evening of darts once: there is one stage, so the same programme on several channels is the same
 * darts. Gone are the numbered event channels when a match in [matches] is that evening, and of the rest an ordinary
 * channel is kept before one of those. Other sports play several matches at a time under one title: those all stay.
 */
internal fun oneStage(items: List<ProgrammeTile>, matches: List<LiveSport.Match>): List<ProgrammeTile> {
    fun numbered(t: ProgrammeTile) = EventChannels.isNumbered(t.ch?.name ?: t.a.channelName.orEmpty())
    val evenings = matches.map { it.event }.filter { SportTile.kindOf(it) == SportKind.DARTS }
    val kept = ArrayList<ProgrammeTile>()
    for (t in items) {
        if (sportOf(t.a) != SportKind.DARTS) { kept += t; continue }
        if (numbered(t) && evenings.any { it.start < t.a.stop && it.end > t.a.start }) continue
        val same = kept.indexOfFirst { it.a.title.equals(t.a.title, ignoreCase = true) && it.a.start < t.a.stop && it.a.stop > t.a.start && sportOf(it.a) == SportKind.DARTS }
        if (same < 0) kept += t else if (numbered(kept[same]) && !numbered(t)) kept[same] = t
    }
    return kept
}

/** The matches for you: with sports chosen only those, and whatever your clubs and drivers play in. The others are under All sports. */
internal fun mySport(sport: List<LiveSport.Match>, follows: List<Follow>): List<LiveSport.Match> {
    val chosen = Follows.sports(follows)
    return if (chosen.isEmpty()) sport else sport.filter { SportTile.kindOf(it.event) in chosen || Follows.concerns(it.event, follows) }
}

/** The rows of sport from the guide. */
private val SPORT_ROWS = setOf("now/sport", "tomorrow/sport")

/** A match there is still something to watch of: not over, or to be seen again. */
private fun watchable(m: LiveSport.Match) = !m.over || m.again != null

/** Today's sport on the page, and at its end the way to all the others: there too when nothing of your own is on. [more]: the guide has sport as well. */
internal fun todayRow(
    sport: List<LiveSport.Match>, follows: List<Follow>, more: Boolean = false, now: Long = System.currentTimeMillis(), text: (Int) -> String = { Texts.get(it) },
): LiveRowData? {
    if (!more && sport.none(::watchable)) return null
    val today = nightEnd(now).let { end -> sport.filter { it.event.start < end } }
    return LiveRowData("sport", text(R.string.live_sport), mySport(today, follows).filter(::watchable).take(20).map(::MatchTile) + sportsTile(today))
}

/** When tonight is over: three o'clock in the morning. What starts later is tomorrow's. */
private fun nightEnd(now: Long): Long = ZoneId.systemDefault().let { zone ->
    java.time.Instant.ofEpochMilli(now).atZone(zone).toLocalDate().plusDays(1).atTime(LocalTime.of(3, 0)).atZone(zone).toInstant().toEpochMilli()
}

/** [rows] with the matches of tomorrow first in the row of tomorrow's sport, which is made when the guide has none. */
internal fun withTomorrow(
    rows: List<LiveRowData>, sport: List<LiveSport.Match>, follows: List<Follow>, now: Long = System.currentTimeMillis(), text: (Int) -> String = { Texts.get(it) },
): List<LiveRowData> {
    val end = nightEnd(now)
    val matches = mySport(sport, follows).filter { it.event.start >= end }.take(20).map(::MatchTile)
    if (matches.isEmpty()) return rows
    if (rows.any { it.id == "tomorrow/sport" }) return rows.map { if (it.id == "tomorrow/sport") it.copy(items = matches + it.items) else it }
    val at = rows.indexOfFirst { rowRank(it.id) > rowRank("tomorrow/sport") }.let { if (it < 0) rows.size else it }
    return rows.take(at) + LiveRowData("tomorrow/sport", text(R.string.tomorrow_sport), matches) + rows.drop(at)
}

/** The sports on the tile of all sports while the scores have no match at all. */
private val USUAL_SPORTS = listOf(SportKind.FOOTBALL, SportKind.DARTS, SportKind.TENNIS)

private fun sportsTile(sport: List<LiveSport.Match>): ShortcutTile {
    val on = sport.filter(::watchable)
    return ShortcutTile(false, sports = true, kinds = on.map { SportTile.kindOf(it.event) }.distinct().take(FAN).ifEmpty { USUAL_SPORTS }, count = on.size)
}

/** Every sport there is, a row for each: its matches, then what else of it is on now and tomorrow. */
internal fun allSports(rows: List<LiveRowData>, sport: List<LiveSport.Match>, text: (Int) -> String = { Texts.get(it) }): List<LiveRowData> {
    val matches = sport.filter(::watchable).groupBy { SportTile.kindOf(it.event) }
    val others = oneStage(rows.filter { it.id in SPORT_ROWS }.flatMap { it.items }.filterIsInstance<ProgrammeTile>()
        .filter { matchOn(sport, it.ch?.family, it.a.start, it.a.stop) == null }, sport).groupBy { sportOf(it.a) ?: SportKind.OTHER }
    return (SPORTS + SportKind.OTHER).mapNotNull { k ->
        (matches[k].orEmpty().map(::MatchTile) + others[k].orEmpty()).takeIf { it.isNotEmpty() }?.let { LiveRowData("all/${k.name}", text(nameOf(k)), it).once() }
    }
}

/** Rows kept from the last time, so the page comes up at once when you come back to it. [rows] are those of [profile]. */
private object LiveRowsCache { @Volatile var rows: List<LiveRowData>? = null; @Volatile var profile: Long? = null; @Volatile var sport: List<LiveSport.Match> = emptyList(); @Volatile var asked = false; var repeats: List<LiveSport.Repeat> = emptyList() }

/** Makes the rows before the page is opened the first time (see [WarmPages]). */
internal suspend fun warmLiveTv(c: AppContainer) {
    val profile = c.profiles.id()
    if (LiveRowsCache.rows != null && LiveRowsCache.profile == profile) return
    val mine = c.library.favoriteChannelIds().first()
    val built = buildRows(c, c.live.snapshot().all.filter { ch -> ch.copies.any { it.id in mine } }.mapTo(HashSet()) { it.family })
    if (built.isNotEmpty() && c.profiles.id() == profile) { LiveRowsCache.rows = built; LiveRowsCache.profile = profile }
}

/** Today's sport before the page is opened: the scoreboards and the search through the guide take a TV seconds. */
internal suspend fun warmSport(c: AppContainer) { LiveRowsCache.sport = c.sport.today(); LiveRowsCache.asked = true }

/**
 * The Live TV page: like Home, with the channel playing in the big picture at the top and rows of
 * channels, programmes and matches below. Resting on a channel tunes the picture to it; OK goes full
 * screen, where Back comes back here with the same channel still playing.
 */
@Composable
fun LiveTvScreen(focus: FocusRequester, active: Boolean, onDeep: (Boolean) -> Unit) {
    val c = rememberContainer()
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val session = c.liveSession
    val s = session.state
    val catalogVersion by c.sync.version.collectAsState()
    val savedVersion by c.liveLibrary.version.collectAsState()
    val previews by c.prefs.previews.collectAsState(true to true)
    val profile = c.profiles.active.collectAsState().value?.id
    var rows by remember { mutableStateOf(LiveRowsCache.rows?.takeIf { LiveRowsCache.profile == profile }) }
    var sport by remember { mutableStateOf(LiveRowsCache.sport) }
    var repeats by remember { mutableStateOf(LiveRowsCache.repeats) }
    // Today's matches were asked for: only then an empty list means there are none.
    var asked by remember { mutableStateOf(LiveRowsCache.asked) }
    // Made again only when the rows or today's sport change: new row objects would redraw every row.
    val follows by c.follows.mine.collectAsState()
    val chosen = remember(follows) { Follows.sports(follows) }
    // The page with every sport, in the place of the rows (see [allSports]); Back closes it.
    var sportsOpen by remember { mutableStateOf(false) }
    val everySport = remember(rows, sport, sportsOpen) { if (sportsOpen) allSports(rows.orEmpty(), sport) else emptyList() }
    val inSports = everySport.isNotEmpty()
    val page = remember(rows, sport, follows, asked) { rows.orEmpty().mapNotNull { r ->
        if (r.id != "now/sport" && r.id != "tomorrow/sport") r else sportRow(r.items, sport, chosen).takeIf { it.isNotEmpty() }?.let { r.copy(items = it) }
    }.let { if (rows == null) it else withTomorrow(it, sport, follows) }.toMutableList().apply {
        // Today's sport goes right under Continue watching, when there is any.
        todayRow(sport, follows, asked && rows.orEmpty().any { it.id in SPORT_ROWS })?.let { add(if (firstOrNull()?.id == "continue") 1 else 0, it) }
        // The whole guide and every channel, near the top: the rows only show a selection.
        add(if (firstOrNull()?.id == "continue") 1 else 0, LiveRowData("browse", Texts.get(R.string.live_browse), listOf(ShortcutTile(true), ShortcutTile(false, stats = true), ShortcutTile(false), ShortcutTile(false, search = true), ShortcutTile(false, clubs = true))))
    } }
    val list = if (inSports) everySport else page
    val focused = remember { mutableStateOf<LiveItem?>(null) }
    var actions by remember { mutableStateOf<Pair<LiveChannel, Airing>?>(null) }
    // Search of live TV only, over this page: a channel plays, a programme opens its page (Back: the search again).
    var searching by remember { mutableStateOf(false) }
    var clubsOpen by remember { mutableStateOf(false) }
    var tablesOpen by remember { mutableStateOf(false) }
    /** The line-ups and numbers of this match, over the page. */
    var statsOf by remember { mutableStateOf<LiveSport.Match?>(null) }
    var versionsOf by remember { mutableStateOf<LiveSport.Match?>(null) }
    // Holding OK on a tile: what can be done with it (watch, alerts, remind me, favourite ...).
    var menuOf by remember { mutableStateOf<LiveItem?>(null) }
    val first = remember { FocusRequester() }
    val listState = rememberAheadListState(ahead = 260.dp, behind = 260.dp)
    // The tile a programme's page (or a match's versions) was opened from: Back returns to it, not to a neighbour.
    var focusedRow by remember { mutableStateOf<String?>(null) }
    var focusedIndex by remember { androidx.compose.runtime.mutableIntStateOf(0) }
    // The pictures of the tiles further along the row you are on, and of the tiles of the rows below and above
    // it, are fetched before they come on screen, not as they do. Above too: those were shown before, but memory
    // lets go of them while you are further down. Read as a flow: the page is not built again per move.
    val rowAt = remember { HashMap<String, Int>() }   // where each row stands: the tile you were on in it
    LaunchedEffect(list) {
        snapshotFlow { focusedRow to focusedIndex }.collect { (id, at) ->
            val i = list.indexOfFirst { it.id == id }
            list.getOrNull(i)?.let { r ->
                rowAt[r.id] = at
                // Right of the tile you are on, and left of it: going back left needs them just the same.
                val reach = if (r.posters) 10 else 6
                r.items.drop(at + 1).take(reach).forEach { warmTile(ctx, r, it) }
                // Counted from the tile, not by its place: the row can have become shorter than where you were in it.
                r.items.take(at.coerceAtLeast(0)).takeLast(reach).forEach { warmTile(ctx, r, it) }
            }
            for (j in (i - 2).coerceAtLeast(0)..(i + 3).coerceAtMost(list.size - 1)) if (j != i) {
                val r = list[j]
                // Around where the row stands: the tile you were on can be anywhere across the screen.
                val across = if (r.posters) 8 else 5
                r.items.drop(((rowAt[r.id] ?: 0) - across + 1).coerceAtLeast(0)).take(across * 2 - 1).forEach { warmTile(ctx, r, it) }
            }
        }
    }
    val restore = remember { FocusRequester() }
    var restoreTo by remember { mutableStateOf<Pair<String, String>?>(null) }
    val alertPanel by AlertPanel.shown.collectAsState()
    val overlay = actions != null || versionsOf != null || menuOf != null || statsOf != null || clubsOpen || alertPanel != null
    // Whatever lies over the rows, the live search too: closed, the remote goes back to the tile it was on.
    val covering = overlay || searching || tablesOpen
    LaunchedEffect(covering) {
        if (covering) { restoreTo = focusedRow?.let { r -> focused.value?.let { r to it.key } }; return@LaunchedEffect }
        val (r, k) = restoreTo ?: return@LaunchedEffect
        // The tile may be gone meanwhile (taken out of the favourites from its menu): the same place in its row.
        list.firstOrNull { it.id == r }?.let { row ->
            if (row.items.none { it.key == k } && row.items.isNotEmpty()) restoreTo = r to row.items[focusedIndex.coerceIn(0, row.items.size - 1)].key
        }
        delay(60); runCatching { restore.requestFocus() }
        delay(200); restoreTo = null
    }

    val artVersion by c.liveArt.version.collectAsState()
    // The rows follow the clock: once a show on them has ended they are made again, the next one in its place.
    // Not more than every five minutes, so moving through the rows stays smooth.
    // And at once when the TV comes back from standby, where the waiting stood still: what ended meanwhile is gone.
    var tick by remember { androidx.compose.runtime.mutableIntStateOf(0) }
    var woke by remember { androidx.compose.runtime.mutableIntStateOf(0) }
    var builtAt by remember { androidx.compose.runtime.mutableLongStateOf(0L) }
    androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_RESUME) { woke++ }
    LaunchedEffect(rows, builtAt, woke) {
        if (builtAt == 0L) return@LaunchedEffect   // being made
        val next = rows.orEmpty().asSequence().flatMap { it.items }.mapNotNull { when (it) { is ProgrammeTile -> it.a.stop; is ChannelTile -> it.now?.stop; else -> null } }
            .filter { it > builtAt }.minOrNull() ?: return@LaunchedEffect
        delay((maxOf(next + 5_000L, builtAt + 5 * 60_000L) - System.currentTimeMillis()).coerceAtLeast(0L))
        tick++
    }
    LaunchedEffect(catalogVersion, savedVersion, s.favorites, artVersion, tick) {
        val was = rows == null
        val began = System.currentTimeMillis()
        WarmPages.pause()   // this page first: the others wait for it
        // Nothing on screen yet: the channels first, the rest joins below and between them.
        val built = try {
            buildRows(c, s.favorites, if (!was) null else { early -> withContext(Dispatchers.Main) {
                if (early.isNotEmpty()) { rows = early; if (active) { delay(60); runCatching { first.requestFocus() } } }
            } })
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) {
            // The guide being written, a full disk: the rows there are stay, and it is tried again. No reason to end the app.
            android.util.Log.w("BoschTV", "live rows: ${e.message}")
            delay(10_000); tick++
            return@LaunchedEffect
        }
        val waited = rows == null
        rows = built; builtAt = began; LiveRowsCache.rows = built; LiveRowsCache.profile = profile
        WarmPages.start(c, c.profiles.active.value?.kids == true)
        if (waited && active) { delay(60); runCatching { first.requestFocus() } }
        // Posters and ratings for the films in the rows: looked up once, then the rows are built again with them.
        // And the official picture of a fight night the guide has none for.
        val films = built.flatMap { r -> r.items.mapNotNull { val a = airingOf(it); a?.takeIf { _ -> (r.posters && it is ProgrammeTile) || (a.image == null && FightNight.isOne(a)) } } }
        try { c.liveArt.fetch(films) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { android.util.Log.w("BoschTV", "live art: ${e.message}") }
    }
    // Again at once when the TV comes back from standby.
    LaunchedEffect(woke) {
        while (true) {
            // A slow answer is waited for: it is still today's sport.
            val soon = withTimeoutOrNull(10_000) { c.sport.today() }
            if (soon == null) { asked = true; LiveRowsCache.asked = true }
            sport = soon ?: c.sport.today()
            LiveRowsCache.sport = sport
            asked = true; LiveRowsCache.asked = true
            delay(if (c.sport.settled) 60_000 else 10_000)
        }
    }
    LaunchedEffect(woke) {
        while (true) {
            withTimeoutOrNull(20_000) { c.sport.repeats() }?.let { repeats = it; LiveRowsCache.repeats = it }
            delay(60_000)
        }
    }

    // The big picture plays the channel while this page is on screen (Settings › previews can switch that off).
    val playing = previews.first
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    androidx.compose.runtime.DisposableEffect(playing, lifecycle) {
        val host = Any()
        val observer = androidx.lifecycle.LifecycleEventObserver { _, e ->
            when (e) {
                androidx.lifecycle.Lifecycle.Event.ON_START -> if (playing) session.attach(host, watching = false)
                androidx.lifecycle.Lifecycle.Event.ON_STOP -> session.detach(host)
                else -> Unit
            }
        }
        if (playing && lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED)) session.attach(host, watching = false)
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer); session.detach(host) }
    }
    // Sound belongs to the full screen: here the picture is a silent preview of what you were watching.
    var bind by remember { androidx.compose.runtime.mutableIntStateOf(0) }
    androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_RESUME) {
        session.player.volume = 0f
        bind++
    }
    LaunchedEffect(playing) { if (playing) { session.player.volume = 0f; session.start(null) } }

    // Resting on a channel (or a match, or a programme that is on now) tunes the big picture to it.
    // Watched here, not read by the page: a move of the remote then redraws the big picture and the two
    // tiles whose focus changed, not the whole page.
    LaunchedEffect(playing) {
        if (!playing) return@LaunchedEffect
        snapshotFlow { focused.value }.distinctUntilChangedBy { it?.key }.collectLatest { item ->
            val ch = when (item) {
                is ChannelTile -> item.ch
                is MatchTile -> item.m.best.channel.takeIf { item.m.onAir() }
                is ProgrammeTile -> item.ch?.takeIf { item.a.start <= System.currentTimeMillis() && item.a.stop > System.currentTimeMillis() }
                is ShortcutTile, null -> null
            } ?: return@collectLatest
            delay(2500)
            if (ch.family != s.current?.family || s.replay != null || s.behind) session.tune(ch, immediate = true)
        }
    }

    fun watch(ch: LiveChannel) = Playback.live(ctx, ch.main.id)
    fun airing(m: LiveSport.Match, v: LiveSport.Version) = Airing(v.channel.main.id, v.name, v.channel.logo, v.channel.family,
        v.start, v.stop, m.event.title, null, m.event.leagueName, null, GuideGenre.SPORT, null, null, null)
    /** To the page with every sport, and back to the tile it was opened from. */
    fun sportsPage(open: Boolean) {
        sportsOpen = open
        scope.launch {
            if (open) { listState.scrollToItem(0); delay(60); runCatching { first.requestFocus() }; return@launch }
            restoreTo = "sport" to "s/sports"
            listState.scrollToItem(page.indexOfFirst { it.id == "sport" }.coerceAtLeast(0))
            delay(100); runCatching { restore.requestFocus() }
            delay(200); restoreTo = null
        }
    }
    fun open(it: LiveItem) {
        val now = System.currentTimeMillis()
        when (it) {
            is ChannelTile -> watch(it.ch)
            // A finished match plays from its start, from catch-up: its channel live shows something else by now.
            is MatchTile -> {
                val again = it.m.again?.takeIf { _ -> it.m.over && !it.m.whole }
                // Not on yet: its page, to be reminded (its channel now shows something else).
                val ahead = it.m.best.takeIf { _ -> !it.m.over && !it.m.onAir(now) }
                when {
                    again != null -> Playback.liveReplay(ctx, again.channel.main.id, again.start)
                    // A tournament or a Grand Prix opens with everything in it: its channels, what was and what comes, the results if you want them.
                    it.m.whole -> versionsOf = it.m
                    // Marked as sport: its page then knows it is a match and offers alerts (goals, kick-off, the end).
                    ahead != null -> actions = ahead.channel to airing(it.m, ahead)
                    it.m.versions.size > 1 || it.m.unsure -> versionsOf = it.m
                    else -> watch(it.m.best.channel)
                }
            }
            is ShortcutTile -> if (it.sports) sportsPage(true) else if (it.search) searching = true else if (it.clubs) clubsOpen = true else if (it.stats) tablesOpen = true else Playback.live(ctx, s.current?.main?.id, if (it.guide) "guide" else "channels")
            is ProgrammeTile -> {
                val ch = it.ch ?: return
                when {
                    // A film opens its page (watch it now, from your library, remind me, every airing).
                    GuideGenre.any(it.a.genres, GuideGenre.FILM) -> actions = ch to it.a
                    it.a.start <= now && it.a.stop > now -> watch(ch)
                    it.a.stop <= now && ch.archive -> Playback.liveReplay(ctx, ch.main.id, it.a.start)
                    else -> actions = ch to it.a
                }
            }
        }
    }


    // Where the remote is on the page, and where it was before. Back from full screen, or the rows made again
    // while you look (a show ended, a channel watched), the tile it was on may be gone; the focus system then
    // puts it on a neighbour, or nowhere. It goes back to that tile, or to the same place in its row: not to
    // another row. Only moves made with the remote count; a move the page made by itself does not.
    val spot = remember { arrayOfNulls<Spot>(2) }   // [now, before]
    var keyAt by remember { mutableStateOf(0L) }
    var keyMoves by remember { mutableStateOf(false) }
    val arrows = remember { setOf(android.view.KeyEvent.KEYCODE_DPAD_UP, android.view.KeyEvent.KEYCODE_DPAD_DOWN, android.view.KeyEvent.KEYCODE_DPAD_LEFT, android.view.KeyEvent.KEYCODE_DPAD_RIGHT) }
    var leftRows by remember { mutableStateOf(false) }
    // Kept over the main screen being closed while the player is in front (a TV short of memory does that).
    var leftAt by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf<String?>(null) }
    var backAt by remember { mutableStateOf(0L) }
    fun focusedTile(row: LiveRowData, item: LiveItem) {
        val now = System.currentTimeMillis()
        spot[1] = spot[0]; spot[0] = Spot(row.id, item.key, row.items.indexOf(item), now, byRemote = now - keyAt < 700, item)
        leftRows = false
    }
    androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_STOP) {
        leftAt = spot[0]?.takeIf { active && !covering && !leftRows }?.let { "${it.row}\n${it.key}\n${it.index}" }
    }
    androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_RESUME) { backAt = System.currentTimeMillis() }
    LaunchedEffect(list, backAt) {
        delay(250)   // after the main screen has put the focus back on this page, and the rows are in place
        if (!lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED) || !active || covering || leftRows) return@LaunchedEffect
        val now = System.currentTimeMillis()
        android.util.Log.i("BoschTV", "live focus: back=${leftAt?.replace('\n', '|')} now=${spot[0]?.let { "${it.row}|${it.key}|${it.index}|${it.byRemote}" }}")
        val back = leftAt?.split('\n')?.takeIf { it.size == 3 && now - backAt < 10_000 }?.let { p -> Spot(p[0], p[1], p[2].toIntOrNull() ?: 0, 0L, true, spot.firstOrNull { it?.key == p[1] }?.item) }
        // The last move not made with the remote, while the tile before it is gone: the page moved the remote
        // to a neighbour when that tile went. The tile before counts.
        val prev = spot[1]
        val prevGone = prev != null && list.firstOrNull { it.id == prev.row }?.items?.none { it.key == prev.key } != false
        val want = back ?: spot[0]?.let { if (!it.byRemote && prevGone) prev else it } ?: return@LaunchedEffect
        val (rowId, key) = placeOf(list, want.row, want.key, want.index, want.item, sport) ?: return@LaunchedEffect
        val i = list.indexOfFirst { it.id == rowId }
        val row = list[i]
        val cur = spot[0]
        if (back == null && cur != null && cur.row == row.id && cur.key == key) return@LaunchedEffect   // there already
        if (back != null && cur != null && cur.row == row.id && cur.key == key && cur.time > backAt - 100) { leftAt = null; return@LaunchedEffect }
        if (back == null && want === cur && row.items.any { it.key == cur.key }) return@LaunchedEffect   // nothing went
        restoreTo = row.id to key
        if (listState.layoutInfo.visibleItemsInfo.none { it.index == i }) listState.scrollToItem(i)
        delay(80)
        keyAt = System.currentTimeMillis()   // this move counts as where the remote is
        runCatching { restore.requestFocus() }
        delay(200); restoreTo = null
        if (back != null) leftAt = null
    }

    // Channel numbers typed on the remote go straight to that channel.
    var digits by remember { mutableStateOf("") }
    LaunchedEffect(digits) {
        if (digits.isEmpty()) return@LaunchedEffect
        delay(1400)
        val n = digits.toIntOrNull(); digits = ""
        c.live.snapshot().all.firstOrNull { it.number == n }?.let(::watch)
    }

    androidx.activity.compose.BackHandler(enabled = active && listState.firstVisibleItemIndex > 0) {
        scope.launch { listState.scrollToItem(0); delay(60); runCatching { first.requestFocus() } }
    }
    // At the top of every sport: back to the page itself.
    androidx.activity.compose.BackHandler(enabled = active && inSports && listState.firstVisibleItemIndex == 0) { sportsPage(false) }
    val deep by remember { androidx.compose.runtime.derivedStateOf { listState.firstVisibleItemIndex > 0 } }
    // Under a panel as well: a tall one reaches up to where the menu bar stands.
    LaunchedEffect(deep, covering, inSports) { onDeep(deep || covering || inSports) }
    androidx.compose.runtime.DisposableEffect(Unit) { onDispose { onDeep(false) } }
    val share by androidx.compose.animation.core.animateFloatAsState(if (deep) 0.585f else 0.485f, tween(250), label = "rows")

    // No background of its own: the app's one is underneath (each full-screen layer is a cost on a TV).
    BoxWithConstraints(Modifier.fillMaxSize().onPreviewKeyEvent { e ->
        val k = e.nativeKeyEvent
        if (k.action == android.view.KeyEvent.ACTION_DOWN) { leftAt = null; keyAt = System.currentTimeMillis(); keyMoves = k.keyCode in arrows }
        if (k.action != android.view.KeyEvent.ACTION_DOWN || overlay) return@onPreviewKeyEvent false
        when (k.keyCode) {
            in android.view.KeyEvent.KEYCODE_0..android.view.KeyEvent.KEYCODE_9 -> { digits = (digits + (k.keyCode - android.view.KeyEvent.KEYCODE_0)).takeLast(4); true }
            android.view.KeyEvent.KEYCODE_GUIDE -> { s.current?.let { watch(it) }; true }
            else -> false
        }
    }) { androidx.compose.runtime.CompositionLocalProvider(LocalMatches provides sport, LocalRepeats provides repeats) {
        LiveHero(focused, rows?.firstOrNull()?.items?.firstOrNull(), s, playing, compact = deep, bind = bind, room = maxHeight * (1f - share))
        // Where the menu bar is on the page itself.
        if (inSports && !deep) Text(stringResource(R.string.all_sports), style = MaterialTheme.typography.headlineMedium, color = Ink.Text, modifier = Modifier.padding(start = EDGE, top = 30.dp))
        val railsHeight = maxHeight * 0.485f
        Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().fillMaxHeight(share)) {
            when {
                rows == null -> WaitingRows(wide = true)
                list.isEmpty() -> Text(stringResource(R.string.no_channels), style = MaterialTheme.typography.titleLarge, color = Ink.Muted, modifier = Modifier.padding(EDGE))
                else -> WithPivot((ROW_TITLE_H + ROW_PAD_TOP).dp) {
                    LazyColumn(
                        state = listState,
                        // A panel or page over the rows that closes leaves nothing focused, and the focus system puts the
                        // remote back in the rows by itself, before the page does: on the tile it came from, not on the
                        // first tile. Going there, the rows would scroll up and the tile's row, out of sight, forget it.
                        modifier = Modifier.fillMaxSize().focusRequester(focus).focusRestorer(if (restoreTo != null) restore else first).focusGroup()
                            // Up to the menu bar with the remote: the rows are left, nothing is put back here.
                            // Left with an arrow key (to the menu bar): not OK, which opens the player and so also takes the focus away.
                            .onFocusChanged { if (!it.hasFocus && keyMoves && System.currentTimeMillis() - keyAt < 700) leftRows = true },
                        contentPadding = PaddingValues(bottom = railsHeight - 60.dp),
                    ) {
                        itemsIndexed(list, key = { _, r -> r.id }) { i, row ->
                            LiveRow(row, s.current?.family, s.favorites, if (i == 0) first else null,
                                restoreTo?.takeIf { it.first == row.id }?.second, restore,
                                onFocus = { focused.value = it; focusedRow = row.id; focusedIndex = row.items.indexOf(it); focusedTile(row, it) }, onClick = ::open,
                                onLongClick = { it2 -> if (it2 !is ShortcutTile) menuOf = it2 })
                        }
                    }
                }
            }
        }
        if (digits.isNotEmpty()) Text(digits, style = MaterialTheme.typography.displayLarge, color = Ink.Text,
            modifier = Modifier.align(Alignment.TopEnd).padding(40.dp).clip(RoundedCornerShape(16.dp)).background(Ink.Bg.copy(alpha = 0.85f)).padding(horizontal = 24.dp, vertical = 8.dp))
        if (searching) {
            LiveSearchPanel(onChannel = { ch -> searching = false; watch(ch) }, onAiring = { ch, a -> actions = ch to a }, covered = actions != null)
            androidx.activity.compose.BackHandler(actions == null) { searching = false }
        }
        if (tablesOpen) SportStatsPage { tablesOpen = false }
        actions?.let { (ch, a) ->
            ProgrammePage(ch, a, onDone = { actions = null }, onWatch = { och -> actions = null; searching = false; watch(och) },
                onReplay = { och, oa -> actions = null; Playback.liveReplay(ctx, och.main.id, oa.start) })
        }
        versionsOf?.let { m ->
            fun pick(v: LiveSport.Version) {
                versionsOf = null
                val now = System.currentTimeMillis()
                when {
                    m.over && v.channel.archive -> Playback.liveReplay(ctx, v.channel.main.id, v.start)
                    // Not on yet: that channel shows something else now, so its page, to be reminded.
                    m.later(v, now) -> actions = v.channel to airing(m, v)
                    else -> watch(v.channel)
                }
            }
            if (m.event.tournament != null) PanelOver({ versionsOf = null }) { TournamentPanel(m, channels = true, solid = true, onPick = ::pick) }
            else if (m.whole) WeekendPanel(m, { versionsOf = null }, ::pick, onCamera = { versionsOf = null; watch(it) },
                onReplay = { v -> versionsOf = null; Playback.liveReplay(ctx, v.channel.main.id, v.start) })
            else MatchVersions(m, onDone = { versionsOf = null }, ::pick)
        }
        menuOf?.let { item ->
            LiveTileMenu(item, s.favorites, onDone = { menuOf = null }, onWatch = ::watch,
                onReplay = { ch, start -> Playback.liveReplay(ctx, ch.main.id, start) },
                // From the menu to the page: the page closes back to the tile, not to the menu.
                onPage = { ch, a -> menuOf = null; actions = ch to a }, onVersions = { m -> menuOf = null; versionsOf = m }, onStats = { statsOf = it })
        }
        if (clubsOpen) ClubsPanel { clubsOpen = false }
        statsOf?.let { m -> PanelOver({ statsOf = null }) { MatchPanel(m, solid = true) } }
    } }
}

/** Today's matches, for the tiles and the big picture of the channels that show them. */
internal val LocalMatches = androidx.compose.runtime.compositionLocalOf<List<LiveSport.Match>> { emptyList() }
internal val LocalRepeats = androidx.compose.runtime.compositionLocalOf<List<LiveSport.Repeat>> { emptyList() }

/** A match shown again behind a tile: what is on now on a channel, or a programme at its own times. */
@Composable
private fun repeatOf(item: LiveItem?): LiveSport.Repeat? {
    val repeats = LocalRepeats.current
    if (repeats.isEmpty()) return null
    val now = System.currentTimeMillis()
    val (family, start, stop) = when (item) {
        is ChannelTile -> Triple(item.ch.family, item.now?.start ?: return null, item.now.stop)
        is ProgrammeTile -> Triple(item.ch?.family ?: item.a.family, item.a.start, item.a.stop)
        // The page's own picture: what is on now on the channel playing.
        is ShortcutTile, null -> Triple(rememberContainer().liveSession.state.current?.family ?: return null, now, now + 1)
        else -> return null
    }
    return repeats.firstOrNull { it.channel.family == family && it.start < stop && it.stop > start }
}

/**
 * The match a channel shows from [start] to [stop]: the guide calls it "UEFA Matchday" or "Live voetbal",
 * ESPN knows the teams and the score. Only a programme the match is in: what ends before it is another one
 * (darts until 17:25, football from 17:25).
 */
internal fun matchOn(matches: List<LiveSport.Match>, family: String?, start: Long, stop: Long): LiveSport.Match? =
    if (family == null) null else matches.firstOrNull { m ->
        m.versions.any { v -> v.channel.family == family && v.start < stop && v.stop > start }
    }

/** The match on [family] at [now]: also one that runs late, when the guide already has the next programme there. */
internal fun matchNow(matches: List<LiveSport.Match>, family: String, now: Long): LiveSport.Match? = matches.firstOrNull { m ->
    m.versions.any { v -> v.channel.family == family && v.stop <= now && v.until > now }
}

/** The match behind a tile, if any: a channel's for what is on now, a programme's for its own times. */
@Composable
private fun matchOf(item: LiveItem?): LiveSport.Match? {
    val matches = LocalMatches.current
    if (matches.isEmpty()) return null
    val now = System.currentTimeMillis()
    return when (item) {
        is ChannelTile -> matchNow(matches, item.ch.family, now) ?: matchOn(matches, item.ch.family, item.now?.start ?: now, item.now?.stop ?: (now + 1))
        is ProgrammeTile -> if (GuideGenre.any(item.a.genres, GuideGenre.FILM)) null else matchOn(matches, item.ch?.family, item.a.start, item.a.stop)
        else -> null
    }
}

/** Crests and score (or kick-off) over a tile's picture, and the minute while it is played. */
@Composable
private fun MatchBand(m: LiveSport.Match, modifier: Modifier) {
    val e = m.event
    Row(modifier.clip(RoundedCornerShape(10.dp)).background(Color(0xCC0A0D22)).padding(horizontal = 10.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        if (e.teams) {
            Crest(e.home?.logo, 30)
            Text(scoreLine(m), style = MaterialTheme.typography.titleLarge, color = Ink.Text, maxLines = 1)
            Crest(e.away?.logo, 30)
        } else Text(e.f1?.name ?: e.leagueName, style = MaterialTheme.typography.titleMedium, color = Ink.Text, maxLines = 1)
        if (e.state == EventState.LIVE && e.clock.isNotBlank()) Text(e.clock, style = MaterialTheme.typography.labelLarge, color = LiveRed, maxLines = 1)
        if (e.state == EventState.DONE) Text(Texts.get(R.string.match_done), style = MaterialTheme.typography.labelMedium, color = Ink.Muted, maxLines = 1)
    }
}

/** The big area at the top: the channel playing, or the picture of the programme the remote is on, with what it is. */
@Composable
/** [room]: the height above the rows; the text stays inside it (a long title and description ran into the first row). */
private fun LiveHero(focused: androidx.compose.runtime.State<LiveItem?>, fallback: LiveItem?, s: nl.boschtv.tv.player.LiveState, playing: Boolean, compact: Boolean, bind: Int, room: androidx.compose.ui.unit.Dp) {
    val item = focused.value ?: fallback
    val c = rememberContainer()
    val top by androidx.compose.animation.core.animateDpAsState(if (compact) 26.dp else 84.dp, tween(250), label = "top")
    val fadeEnd by androidx.compose.animation.core.animateFloatAsState(if (compact) 0.52f else 0.665f, tween(250), label = "fade")
    val now = System.currentTimeMillis()
    // The picture plays when the item is what is playing (or nothing else is chosen yet); otherwise its image.
    val itemFamily = when (item) {
        is ChannelTile -> item.ch.family
        is MatchTile -> item.m.best.channel.family.takeIf { item.m.onAir() }
        is ProgrammeTile -> item.ch?.family?.takeIf { item.a.start <= now && item.a.stop > now }
        is ShortcutTile, null -> s.current?.family
    }
    val showVideo = playing && itemFamily != null && itemFamily == s.current?.family && s.replay == null
    val image = when (item) {
        is ChannelTile -> item.now?.image ?: c.liveArt.fight(item.now)
        is ProgrammeTile -> item.art?.backdrop ?: item.a.image ?: c.liveArt.fight(item.a)
        else -> null
    }
    Box(Modifier.fillMaxSize()) {
        Box(Modifier.align(Alignment.TopEnd).fillMaxWidth(PICTURE_W).fillMaxHeight(PICTURE_H).clipToBounds()) {
            // The live picture on its own surface, under the page; the still picture lies over it and fades away
            // once the channel plays. Nothing else covers the screen in full: every full-screen layer is drawn
            // again for every frame of video, and a TV's graphics chip has little to spare.
            if (playing) LiveSurface(c.liveSession.player, bind, Modifier.fillMaxSize())
            // Not before the channel has played: until then the surface holds the last frame of the one before.
            val video by androidx.compose.animation.core.animateFloatAsState(if (playing && showVideo && !s.buffering && s.started) 1f else 0f, tween(400), label = "liveVideo")
            if (video < 1f) Box(Modifier.fillMaxSize().graphicsLayer { alpha = 1f - video }.then(if (playing) Modifier.background(Ink.Bg) else Modifier)) {
                // A match has no picture of its own: its clubs' colours and crests. A tournament may have the guide's.
                val shown = (item as? MatchTile)?.m ?: if (image == null) matchOf(item) else null
                Crossfade(shown?.let { "sport/${it.event.id}" } ?: image, animationSpec = tween(350), label = "liveBackdrop") { url ->
                    val match = remember { shown }
                    if (match != null) SportWide(match.event, match.picture)
                    else if (url != null) GuideImage(url, wide = true, width = 1280, modifier = Modifier.fillMaxSize())
                    else Box(Modifier.fillMaxSize().background(Ink.Surface))
                }
            }
            // The picture fades into the page: to the left, and to the top and bottom. Only over the picture;
            // elsewhere the page is plain background already.
            Box(Modifier.fillMaxSize().drawWithCache {
                val across = Brush.horizontalGradient(0f to Ink.Bg, (0.62f - (1f - PICTURE_W)) / PICTURE_W to Ink.Bg.copy(alpha = 0.35f), 1f to Color.Transparent)
                // Laid out over the whole screen's height, as the page is: the box is the top part of it.
                val down = Brush.verticalGradient(0f to Ink.Bg.copy(alpha = 0.55f), fadeEnd * 0.26f to Color.Transparent, fadeEnd * 0.65f to Color.Transparent, fadeEnd to Ink.Bg,
                    endY = size.height / PICTURE_H)
                // Clear in its middle: drawn only above and below that.
                val clearFrom = fadeEnd * 0.26f * size.height / PICTURE_H
                val clearTo = fadeEnd * 0.65f * size.height / PICTURE_H
                onDrawBehind {
                    drawRect(across)
                    drawRect(down, size = androidx.compose.ui.geometry.Size(size.width, clearFrom))
                    drawRect(down, topLeft = androidx.compose.ui.geometry.Offset(0f, clearTo), size = androidx.compose.ui.geometry.Size(size.width, (size.height - clearTo).coerceAtLeast(0f)))
                }
            })
        }

        Column(Modifier.padding(start = EDGE, top = top).fillMaxWidth(0.5f).heightIn(max = (room - top - 14.dp).coerceAtLeast(0.dp)).clipToBounds(),
            verticalArrangement = Arrangement.spacedBy(6.dp)) {
            val heroMatch = matchOf(item)
            val heroRepeat = repeatOf(item)
            // On now by the guide, but already over.
            val over = finishedOf(item, s)
            when {
                item is MatchTile -> MatchHero(item.m)
                heroRepeat != null -> RepeatHero(heroRepeat, (item as? ChannelTile)?.now ?: (item as? ProgrammeTile)?.a)
                heroMatch != null -> MatchHero(heroMatch, over)
                else -> {
                    val (ch, a) = when (item) {
                        is ChannelTile -> item.ch to item.now
                        is ProgrammeTile -> item.ch to item.a
                        else -> s.current to s.programmes.firstOrNull()?.let { p -> s.current?.let { ch -> p.on(ch) } }
                    }
                    val live = a != null && a.start <= now && a.stop > now
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (live) { if (over != null) nl.boschtv.tv.player.Tag(Texts.get(R.string.race_done)) else LiveBadge() }
                        val eyebrow = listOfNotNull(ch?.name ?: a?.channelName,
                            a?.let { "${dayTime(it.start)} – ${hm(it.stop)}" }).joinToString(" · ")
                        Text(eyebrow.uppercase(), style = MaterialTheme.typography.labelSmall, color = Ink.AccentSoft, maxLines = 1)
                    }
                    Text(a?.title ?: ch?.name.orEmpty(), style = MaterialTheme.typography.displayMedium, color = Ink.Text, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    val art = (item as? ProgrammeTile)?.art
                    MetaLine(listOfNotNull(a?.episode, a?.subtitle, a?.categories?.split('|')?.take(2)?.joinToString(", "), a?.year?.toString(),
                        art?.rating?.takeIf { it > 0 }?.let { "★ %.1f".format(AppLanguage.locale, it) }))
                    if (live && over != null) MetaLine(listOfNotNull(over.nextLine()))
                    else if (live && a != null) {
                        val f = ((now - a.start).toFloat() / (a.stop - a.start).coerceAtLeast(1)).coerceIn(0f, 1f)
                        Box(Modifier.width(260.dp).height(4.dp).clip(CircleShape).background(Ink.Line)) { Box(Modifier.fillMaxWidth(f).height(4.dp).background(Ink.Accent)) }
                    }
                    // Fewer lines when the title takes two: what does not fit ends in …, never under the rows.
                    (a?.description ?: art?.plot)?.let { Text(it, style = MaterialTheme.typography.bodyLarge, color = Ink.Soft, maxLines = if (compact) 2 else 3, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false)) }
                }
            }
        }
    }
}

/** What is over of the programme [item] shows, or of what is on the channel playing. */
@Composable
private fun finishedOf(item: LiveItem?, s: nl.boschtv.tv.player.LiveState): LiveSport.Finished? {
    val now = System.currentTimeMillis()
    val (family, start, stop) = when (item) {
        is ChannelTile -> Triple(item.ch.family, item.now?.start, item.now?.stop)
        is ProgrammeTile -> Triple(item.ch?.family, item.a.start, item.a.stop)
        is MatchTile -> return null
        else -> Triple(s.current?.family, s.programmes.firstOrNull()?.start, s.programmes.firstOrNull()?.stop)
    }
    return finishedOn(family, start, stop)?.takeIf { start != null && start <= now && stop != null && stop > now }
}

/** A match shown again: the clubs and when it was played, without the score, so it is not given away. */
@Composable
private fun RepeatHero(r: LiveSport.Repeat, a: Airing?) {
    val e = r.event
    val now = System.currentTimeMillis()
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        nl.boschtv.tv.player.Tag(Texts.get(R.string.repeat).uppercase())
        Text(listOf(e.leagueName, r.channel.name, "${dayTime(r.start)} – ${hm(r.stop)}").joinToString(" · ").uppercase(),
            style = MaterialTheme.typography.labelSmall, color = Ink.AccentSoft, maxLines = 1)
    }
    if (e.home != null && e.away != null) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Crest(e.home.logo, 56)
            Text("–", style = MaterialTheme.typography.displayMedium, color = Ink.Soft, maxLines = 1)
            Crest(e.away.logo, 56)
        }
        Text("${e.home.name} – ${e.away.name}", style = MaterialTheme.typography.headlineMedium, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
    MetaLine(listOf(Texts.get(R.string.played_on, dayTime(e.start))))
    if (r.start <= now && r.stop > now) {
        val f = ((now - r.start).toFloat() / (r.stop - r.start).coerceAtLeast(1)).coerceIn(0f, 1f)
        Box(Modifier.width(260.dp).height(4.dp).clip(CircleShape).background(Ink.Line)) { Box(Modifier.fillMaxWidth(f).height(4.dp).background(Ink.Accent)) }
    }
    a?.description?.let { Text(it, style = MaterialTheme.typography.bodyLarge, color = Ink.Soft, maxLines = 2, overflow = TextOverflow.Ellipsis) }
}

@Composable
private fun androidx.compose.foundation.layout.ColumnScope.MatchHero(m: LiveSport.Match, over: LiveSport.Finished? = null) {
    val e = m.event
    // The minute goes with LIVE at the top ("LIVE 44' · EREDIVISIE · ESPN"): one line fewer, so a match with
    // scorers still fits the space above the rows.
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (e.state == EventState.LIVE) LiveBadge()
        Text(listOfNotNull(e.clock?.takeIf { e.state == EventState.LIVE && it.isNotBlank() }, sportLabel(e), if (m.unsure) Texts.get(R.string.channel_unsure) else m.best.name).joinToString(" · ").uppercase(),
            style = MaterialTheme.typography.labelSmall, color = Ink.AccentSoft, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
    if (e.home != null && e.away != null) {
        // Who scored, once there are goals: looked up again when the score changes.
        val c = rememberContainer()
        val shown = scoreShown(e)
        val goals by androidx.compose.runtime.produceState<List<nl.boschtv.tv.data.sport.Goal>>(emptyList(), e.id, e.home.score, e.away.score, shown) {
            value = if (shown && e.sport == Sport.SOCCER && e.state != EventState.PRE && (e.home.score ?: 0) + (e.away.score ?: 0) > 0) c.sport.stats(m)?.goals.orEmpty() else emptyList()
        }
        ClubLine(e.home, if (e.state == EventState.PRE) null else if (shown) "${e.home.score ?: 0}" else "–", goals.filter { it.home })
        ClubLine(e.away, if (e.state == EventState.PRE) null else if (shown) "${e.away.score ?: 0}" else "–", goals.filter { !it.home })
    } else {
        Text(e.title, style = MaterialTheme.typography.displayMedium, color = Ink.Text, maxLines = 2, overflow = TextOverflow.Ellipsis)
        // Who meets now or next, and how far the tournament is; never a result.
        e.tournament?.featured(System.currentTimeMillis())?.takeIf { it.sides.size == 2 }?.let { b ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                for ((i, s) in b.sides.withIndex()) {
                    if (i == 1) Text("–", style = MaterialTheme.typography.headlineMedium, color = Ink.Muted)
                    if (s.flag != null) AsyncImage(s.flag, s.country, contentScale = ContentScale.Crop, modifier = Modifier.size(30.dp, 20.dp).clip(RoundedCornerShape(3.dp)))
                    Text(s.name, style = MaterialTheme.typography.headlineMedium, color = Ink.Text, maxLines = 1)
                }
            }
            listOfNotNull(b.group, stageName(b).takeIf { _ -> b.stage != nl.boschtv.tv.data.sport.Stage.CARD }, e.tournament.place).takeIf { it.isNotEmpty() }?.let { MetaLine(it) }
        }
        e.f1?.top?.takeIf { it.isNotEmpty() && scoreShown(e) }?.let { top ->
            Row(horizontalArrangement = Arrangement.spacedBy(18.dp), verticalAlignment = Alignment.CenterVertically) {
                for (d in top) Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    DriverPhoto(nl.boschtv.tv.data.sport.RaceBoard.photo(d.name), Modifier.size(44.dp).clip(CircleShape).background(Ink.SurfaceHi))
                    // "M. Verstappen" without the M: three of them fit beside each other.
                    Text("${d.position}. ${d.shortName.substringAfter(". ")}", style = MaterialTheme.typography.titleMedium, color = Ink.Soft, maxLines = 1)
                }
            }
        }
    }
    listOfNotNull(
        when (e.state) { EventState.LIVE -> null; EventState.PRE -> dayTime(e.start); EventState.DONE -> Texts.get(R.string.match_done) },
        m.versions.size.takeIf { it > 1 && !m.unsure }?.let { Texts.get(R.string.live_versions, it) },
        over?.nextLine(),
    ).takeIf { it.isNotEmpty() }?.let { MetaLine(it) }
    if (m.unsure) Text(Texts.get(R.string.channel_unsure_long), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, maxLines = 2, overflow = TextOverflow.Ellipsis,
        modifier = Modifier.weight(1f, fill = false))
    // The last line takes what room is left: what does not fit ends in …, never cut through under the rows.
    Text(m.versions.take(4).joinToString("  ·  ") { v -> listOfNotNull(v.name, languageName(v.language)).joinToString(" ") }, style = MaterialTheme.typography.bodyLarge, color = Ink.Soft, maxLines = 2, overflow = TextOverflow.Ellipsis,
        modifier = Modifier.weight(1f, fill = false))
}

/** A club on the scoreboard at the top: crest, name and goals, with who made them below. */
@Composable
private fun ClubLine(t: nl.boschtv.tv.data.sport.Team, score: String?, goals: List<nl.boschtv.tv.data.sport.Goal>) {
    Row(Modifier.width(400.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Crest(t.logo, 40)
        Column(Modifier.weight(1f)) {
            Text(t.name, style = MaterialTheme.typography.headlineMedium, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (goals.isNotEmpty()) Text(goals.joinToString(", ") { goalText(it) }, style = MaterialTheme.typography.bodyMedium, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (score != null) Text(score, style = MaterialTheme.typography.displayMedium, color = Ink.Text, maxLines = 1)
    }
}

@Composable
fun scoreLine(m: LiveSport.Match): String {
    val e = m.event
    return if (e.state == EventState.PRE) hm(e.start) else if (!scoreShown(e)) "–" else "${e.home?.score ?: 0} – ${e.away?.score ?: 0}"
}

/** Whether the score of [e] may be seen: always, unless scores are hidden and it was not asked for. */
@Composable
fun scoreShown(e: nl.boschtv.tv.data.sport.SportEvent): Boolean {
    val hide by nl.boschtv.tv.data.sport.Scores.hide.collectAsState()
    val shown by nl.boschtv.tv.data.sport.Scores.shown.collectAsState()
    return nl.boschtv.tv.data.sport.Scores.visible(e, hide, shown)
}

/** [languageName] without its brackets: "Dutch". */
fun languageOnly(code: String): String = languageName(code)?.trim('(', ')') ?: code

/** What is spoken on a version of a channel: "Dutch", "Dutch, English". */
fun languageNames(v: nl.boschtv.tv.data.ChannelVersion): String = v.languages.joinToString(", ") { languageOnly(it) }

/** "Nederlands", "English": the language a version is commentated in, in the viewer's own words. */
fun languageName(code: String?): String? = code?.let {
    val l = java.util.Locale.forLanguageTag(it)
    "(" + l.getDisplayLanguage(AppLanguage.locale).replaceFirstChar(Char::uppercase) + (if (l.country.isNotEmpty()) " " + l.country else "") + ")"
}

@Composable
private fun Crest(url: String?, size: Int) {
    if (url != null) AsyncImage(url, null, contentScale = ContentScale.Fit, modifier = Modifier.size(size.dp))
    else Box(Modifier.size(size.dp))
}

/** The picture [item]'s tile shows, into memory: asked for exactly as [FilmPoster] and [LiveTile] ask for it. */
private fun warmTile(ctx: android.content.Context, row: LiveRowData, item: LiveItem) {
    when {
        row.posters && item is ProgrammeTile -> item.art?.poster?.let { Warm.picture(ctx, it) } ?: GuideImages.warm(ctx, item.a.image, wide = false, width = 480)
        item is ChannelTile -> GuideImages.warm(ctx, item.now?.image, wide = true, width = 640)
        item is ProgrammeTile -> GuideImages.warm(ctx, item.a.image, wide = true, width = 640)
        item is MatchTile -> GuideImages.warm(ctx, item.m.picture, wide = true, width = 640)
    }
}

@Composable
private fun LiveRow(row: LiveRowData, playing: String?, favorites: Set<String>, firstFocus: FocusRequester?, restoreKey: String?, restore: FocusRequester, onFocus: (LiveItem) -> Unit, onClick: (LiveItem) -> Unit, onLongClick: (LiveItem) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(bottom = ROW_PAD_BOTTOM.dp)) {
        Box(Modifier.height(ROW_TITLE_H.dp).padding(start = EDGE), contentAlignment = Alignment.CenterStart) {
            Text(row.title, style = MaterialTheme.typography.titleLarge.copy(fontSize = ROW_TITLE_SP.sp), color = Ink.Text, maxLines = 1)
        }
        val inner = remember { FocusRequester() }
        val rowState = androidx.compose.foundation.lazy.rememberLazyListState()
        // A tile to go back to that is out of sight: scrolled to first, so it is there to take the focus.
        LaunchedEffect(restoreKey) {
            val i = restoreKey?.let { k -> row.items.indexOfFirst { it.key == k } } ?: return@LaunchedEffect
            if (i >= 0 && rowState.layoutInfo.visibleItemsInfo.none { it.index == i }) rowState.scrollToItem(i)
        }
        // Back from a panel: straight to the tile it was opened from, not by way of the first.
        LazyRow(
            Modifier.fillMaxWidth().padding(top = ROW_PAD_TOP.dp).focusRestorer(if (restoreKey != null) restore else inner).focusGroup(), state = rowState,
            contentPadding = PaddingValues(horizontal = EDGE), horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            itemsIndexed(row.items, key = { _, it -> it.key }) { i, it ->
                val m = Modifier.then(if (i == 0) Modifier.focusRequester(inner) else Modifier).then(if (i == 0 && firstFocus != null) Modifier.focusRequester(firstFocus) else Modifier)
                    .then(if (it.key == restoreKey) Modifier.focusRequester(restore) else Modifier)
                if (row.posters && it is ProgrammeTile) FilmPoster(it, m, { onFocus(it) }, { onClick(it) }, { onLongClick(it) })
                else if (it is ShortcutTile) Shortcut(it, m, { onFocus(it) }, { onClick(it) })
                else LiveTile(it, playing, favorites, m, { onFocus(it) }, { onClick(it) }, { onLongClick(it) })
            }
        }
    }
}

/**
 * A film on TV as a poster, as on the film pages: when it is on written on it (NOW, 20:30, TOMORROW 21:00),
 * the channel and rating under it. Without a poster the guide's picture with the title on it stands in.
 */
@Composable
private fun FilmPoster(item: ProgrammeTile, modifier: Modifier, onFocus: () -> Unit, onClick: () -> Unit, onLongClick: () -> Unit) {
    val a = item.a
    val now = System.currentTimeMillis()
    val on = a.start <= now && a.stop > now
    Column(Modifier.width(POSTER_W)) {
        // The tile's own surface is its background (a second one under the picture was a whole tile drawn for nothing).
        Tile(onClick, modifier.size(POSTER_W, POSTER_H).focusRing(true), onLongClick = onLongClick, onFocus = onFocus, scale = 1f, ring = false, focusedColor = Ink.Surface) {
            Box(Modifier.fillMaxSize()) {
                val poster = item.art?.poster
                if (poster != null) AsyncImage(poster, a.title, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                else {
                    GuideImage(a.image, wide = false, width = 480, modifier = Modifier.fillMaxSize(), contentDescription = a.title)
                    Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xE6000000)))))
                    Text(a.title, style = MaterialTheme.typography.titleSmall, color = Ink.Text, maxLines = 3, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.align(Alignment.BottomStart).padding(8.dp))
                }
                TileEdge()
                val whenText = if (on) Texts.get(R.string.live_badge) else dayTime(a.start)
                Text(whenText.uppercase(), style = MaterialTheme.typography.labelSmall, color = Color.White, maxLines = 1,
                    modifier = Modifier.align(Alignment.TopStart).padding(6.dp).clip(RoundedCornerShape(6.dp))
                        .background(if (on) LiveRed else Color(0xD90A0D22)).padding(horizontal = 6.dp, vertical = 2.dp))
                if (on) Progress(a, Modifier.align(Alignment.BottomStart))
            }
        }
        Text(item.ch?.name ?: a.channelName, style = MaterialTheme.typography.labelLarge, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 8.dp))
        item.art?.rating?.takeIf { it > 0 }?.let { Text("★ %.1f".format(AppLanguage.locale, it), style = MaterialTheme.typography.labelSmall, color = Ink.Muted, maxLines = 1) }
    }
}

/** Slim buttons, four across the screen: (960 - 2 x EDGE - 3 x 16) / 4. */
private val SLIM_W = 204.dp
private val SLIM_H = 56.dp

/** A way into the guide, all channels, a search or your sports: a slim button with an icon, its name and a short line. All sports: the calm tile at the end of its row. */
@Composable
private fun Shortcut(item: ShortcutTile, modifier: Modifier, onFocus: () -> Unit, onClick: () -> Unit) {
    if (item.sports) return FanTile(Texts.get(R.string.all_sports), if (item.count > 0) Texts.get(R.string.count_today, item.count) else null, item.kinds.size,
        sportsLook(item.kinds), onClick, modifier.size(WIDE_W, WIDE_H).focusRing(true), onFocus, open = true) { SportCard(item.kinds[it]) }
    val (icon, name, line) = when {
        item.search -> Triple(Sym.Search, R.string.search_live_title, R.string.search_shortcut_line)
        item.stats -> Triple(Sym.Leaderboard, R.string.sport_stats, R.string.sport_stats_shortcut_line)
        item.clubs -> Triple(Sym.StarOutline, R.string.clubs, R.string.clubs_shortcut_line)
        item.guide -> Triple(Sym.Calendar, R.string.tv_guide, R.string.guide_shortcut_line)
        else -> Triple(Sym.List, R.string.all_channels, R.string.channels_shortcut_line)
    }
    Tile(onClick, modifier.size(SLIM_W, SLIM_H).focusRing(true), onFocus = onFocus, scale = 1f, ring = false, color = CalmTile, focusedColor = CalmTileHi) {
        Row(Modifier.fillMaxSize().padding(horizontal = 14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            androidx.tv.material3.Icon(icon.vector(), null, Modifier.size(22.dp), tint = Ink.Text)
            Column {
                Text(Texts.get(name), style = MaterialTheme.typography.titleMedium, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(Texts.get(line), style = MaterialTheme.typography.bodyMedium.copy(fontSize = 12.sp, lineHeight = 16.sp), color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

@Composable
private fun LiveTile(item: LiveItem, playing: String?, favorites: Set<String>, modifier: Modifier, onFocus: () -> Unit, onClick: () -> Unit, onLongClick: () -> Unit) {
    val now = System.currentTimeMillis()
    val tileMatch = matchOf(item)
    val over = airingOf(item)?.takeIf { it.start <= now && it.stop > now }?.let { finishedOn((item as? ChannelTile)?.ch?.family ?: (item as? ProgrammeTile)?.ch?.family, it.start, it.stop) }
    val tileRepeat = if (item is ChannelTile || item is ProgrammeTile) repeatOf(item) else null
    // Sport without a picture in the guide: the clubs or the drivers, or else the sport's own design.
    val bare = airingOf(item)?.takeIf { it.image == null }
    val event = if (bare != null || (item is ChannelTile && item.now == null)) tileMatch?.event ?: tileRepeat?.event else null
    // A fight night has an official picture of its own.
    val c = rememberContainer()
    val artVersion by c.liveArt.version.collectAsState()
    val fight = remember(bare, event, artVersion) { if (event == null) c.liveArt.fight(bare) else null }
    val kind = remember(bare, event) { if (event == null) bare?.let(::sportOf) else null }
    val art = event != null || kind != null
    Column(Modifier.width(WIDE_W)) {
        Tile(onClick, modifier.size(WIDE_W, WIDE_H).focusRing(true), onLongClick = onLongClick, onFocus = onFocus, scale = 1f, ring = false, focusedColor = Ink.Surface) {
            Box(Modifier.fillMaxSize()) {
                if (event != null) SportArt(event, tileMatch?.picture) else if (kind != null) KindArt(kind)
                // Over the sport's own design, which stays when the picture does not come.
                if (fight != null) {
                    GuideImage(fight, wide = true, width = 640, modifier = Modifier.fillMaxSize(), contentDescription = bare?.title)
                    Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color(0x66000000), Color.Transparent, Color(0xB3000000)))))
                }
                when (item) {
                    is ChannelTile -> {
                        // What is on now, as the guide pictures it: the tile shows the programme, the channel is a
                        // small mark in the corner. A live picture per tile cannot be had: a provider line plays
                        // one stream at a time. Without a guide picture the logo stands in, large.
                        val still = item.now?.image
                        if (still != null) {
                            GuideImage(still, wide = true, width = 640, modifier = Modifier.fillMaxSize(), contentDescription = item.now.title)
                            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color(0x66000000), Color.Transparent, Color(0xB3000000)))))
                            ChannelMark(item.ch, Modifier.align(Alignment.TopStart).padding(8.dp))
                        } else if (art) ChannelMark(item.ch, Modifier.align(Alignment.TopStart).padding(8.dp))
                        else {
                            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xB3000000)))))
                            LogoOr(item.ch.logo, item.ch.name, Modifier.align(Alignment.Center).size(160.dp, 84.dp)) {
                                Text(item.ch.name, style = MaterialTheme.typography.titleLarge, color = Ink.Text, maxLines = 2, modifier = Modifier.align(Alignment.Center).padding(12.dp))
                            }
                        }
                        if (item.ch.family == playing) LiveBadge(Modifier.align(Alignment.TopEnd).padding(8.dp))
                        else if (item.ch.family in favorites) androidx.tv.material3.Icon(Sym.Star.vector(true), null, Modifier.align(Alignment.TopEnd).padding(10.dp).size(18.dp), tint = Ink.Accent)
                        TileEdge()
                        if (over == null) item.now?.let { a -> Progress(a, Modifier.align(Alignment.BottomStart)) }
                        if (tileMatch != null) {
                            if (event != null) SportScore(tileMatch, clock = true, raised = true)
                            else MatchBand(tileMatch, Modifier.align(Alignment.BottomStart).padding(start = 8.dp, bottom = 8.dp))
                        }
                    }
                    is ProgrammeTile -> {
                        val a = item.a
                        val img = a.image
                        if (img != null) GuideImage(img, wide = true, width = 640, modifier = Modifier.fillMaxSize(), contentDescription = a.title)
                        else if (!art) LogoOr(a.logo, a.channelName, Modifier.align(Alignment.Center).size(110.dp, 60.dp).alpha(0.8f)) {
                            Text(a.channelName, style = MaterialTheme.typography.titleLarge, color = Ink.Text, maxLines = 2, modifier = Modifier.align(Alignment.Center).padding(12.dp))
                        }
                        val live = a.start <= now && a.stop > now
                        Box(Modifier.align(Alignment.TopStart).padding(8.dp)) {
                            when {
                                over != null -> OverTag(Texts.get(R.string.race_done))
                                live -> LiveBadge()
                                item.missed -> OverTag(Texts.get(R.string.watch_back))
                                else -> OverTag(dayTime(a.start))
                            }
                        }
                        if ((img != null || art) && !a.logo.isNullOrBlank()) AsyncImage(a.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.align(Alignment.TopEnd).padding(8.dp).size(44.dp, 26.dp))
                        TileEdge()
                        if (live && over == null) Progress(a, Modifier.align(Alignment.BottomStart))
                        if (tileMatch != null) {
                            if (event != null) SportScore(tileMatch, clock = true, raised = true)
                            else MatchBand(tileMatch, Modifier.align(Alignment.BottomStart).padding(start = 8.dp, bottom = 8.dp))
                        }
                    }
                    is ShortcutTile -> Unit
                    is MatchTile -> {
                        val e = item.m.event
                        val picture = item.m.picture
                        SportArt(e, picture)
                        TileEdge()
                        SportScore(item.m, clock = false, raised = false)
                        Box(Modifier.align(Alignment.TopStart).padding(8.dp)) {
                            if (e.state == EventState.LIVE) Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                LiveBadge(); if (e.clock.isNotBlank()) nl.boschtv.tv.player.Tag(e.clock)
                            } else if (picture == null) nl.boschtv.tv.player.Tag(sportLabel(e)) // Its picture says it already.
                        }
                        // Alerts on for this match: a bell in the corner.
                        val alertsOn = rememberContainer().alerts.on.collectAsState().value
                        if (nl.boschtv.tv.data.sport.MatchAlerts.keysOf(item.m).any { it in alertsOn })
                            androidx.tv.material3.Icon(Sym.Notifications.vector(true), null, Modifier.align(Alignment.TopEnd).padding(10.dp).size(20.dp), tint = Ink.Text)
                    }
                }
            }
        }
        val (title, line) = if (tileRepeat != null && tileMatch == null) {
            tileRepeat.event.title to listOf(tileRepeat.channel.name, Texts.get(R.string.repeat)).joinToString(" · ")
        } else if (tileMatch != null && tileMatch.event.home != null) {
            tileMatch.event.title to listOfNotNull((item as? ChannelTile)?.ch?.name ?: (item as? ProgrammeTile)?.let { it.ch?.name ?: it.a.channelName }, tileMatch.event.leagueName).joinToString(" · ")
        } else when (item) {
            is ChannelTile -> item.ch.name to item.now?.title
            is ProgrammeTile -> item.a.title to listOfNotNull(item.ch?.name ?: item.a.channelName, item.a.episode ?: item.a.subtitle).joinToString(" · ")
            // Who meets, when the tile shows the tournament's picture instead of their names.
            is MatchTile -> item.m.event.title to listOfNotNull(if (item.m.picture != null) item.m.event.tournament?.pair(now) else null, (item.m.again?.takeIf { item.m.over }?.let { listOf(it.name, Texts.get(R.string.row_watch_again)) }
                ?: if (item.m.unsure) listOf(item.m.versions.take(3).joinToString(" / ") { it.name } + "?")
                else listOfNotNull(item.m.best.name, item.m.versions.size.takeIf { it > 1 }?.let { Texts.get(R.string.live_versions, it) })).joinToString(" · ")).joinToString(" · ")
            is ShortcutTile -> "" to null
        }
        Text(title, style = MaterialTheme.typography.titleMedium, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 10.dp))
        // Over before the guide says so: what comes next takes the place of the league or the programme.
        val under = if (over == null) line else {
            val name = (item as? ChannelTile)?.ch?.name ?: (item as? ProgrammeTile)?.ch?.name
            listOfNotNull(name?.takeIf { it != title }, Texts.get(R.string.race_done).takeIf { item is ChannelTile }, over.nextLine()).joinToString(" · ")
        }
        if (!under.isNullOrBlank()) Text(under, style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** The programme a tile is about: on now on its channel, or its own. */
private fun airingOf(item: LiveItem): Airing? = when (item) { is ChannelTile -> item.now; is ProgrammeTile -> item.a; else -> null }

/** Whose tile it is, small in the corner of its picture: the channel's logo, or its name. */
@Composable
private fun ChannelMark(ch: LiveChannel, modifier: Modifier) {
    Row(modifier.clip(RoundedCornerShape(8.dp)).background(Color(0xB3000000)).padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        LogoOr(ch.logo, ch.name, Modifier.size(48.dp, 26.dp)) { Text(ch.name, style = MaterialTheme.typography.labelLarge, color = Ink.Text, maxLines = 1) }
    }
}

/** A channel's logo, or [name] in its place: without one, and when its address is dead (many of a provider's are). */
@Composable
private fun LogoOr(logo: String?, description: String?, modifier: Modifier, name: @Composable () -> Unit) {
    var dead by remember(logo) { mutableStateOf(false) }
    if (logo.isNullOrBlank() || dead) name()
    else AsyncImage(logo, description, contentScale = ContentScale.Fit, modifier = modifier, onError = { dead = true })
}

@Composable
private fun Progress(a: Airing, modifier: Modifier) {
    TileProgress((System.currentTimeMillis() - a.start).toFloat() / (a.stop - a.start).coerceAtLeast(1), modifier)
}

/** One match on several channels: which one to watch, the viewer's own language first. */
@Composable
fun MatchVersions(m: LiveSport.Match, onDone: () -> Unit, onPick: (LiveSport.Version) -> Unit) {
    val first = remember { FocusRequester() }
    // A side panel as the others: the remote stays in it, and a long list scrolls.
    SidePanel(m.event.title, onDone, subtitle = sportLabel(m.event), first = first, icon = Sym.LiveTv,
        header = m.event.home?.let { h -> m.event.away?.let { a -> { ClubsHeader(h, a, startOrScore(m.event), sportLabel(m.event)) } } }) {
        // The guide names only the league: say so, and that it may be on none of these.
        if (m.unsure) panelNote(Texts.get(R.string.channel_unsure_long))
        m.versions.forEachIndexed { i, v ->
            item(key = "v/${v.channel.family}") {
                ChoiceRow(v.name, false, { onPick(v) }, if (i == 0) Modifier.focusRequester(first) else Modifier, icon = Sym.PlayArrow.vector(), opens = true,
                    detail = listOfNotNull(if (v.switching) Texts.get(R.string.switching_show) else null, languageName(v.language)?.trim('(', ')'), "${hm(v.start)} – ${hm(v.stop)}").joinToString(" · "))
            }
        }
    }
}



/** A tile the remote was on: its row, its key, its place in the row; [byRemote]: moved there with the remote. */
private class Spot(val row: String, val key: String, val index: Int, val time: Long, val byRemote: Boolean, val item: LiveItem?)

/**
 * Where the remote goes back to in [list], as row and tile: the tile it was on ([row], [key]). A programme that went
 * because today's sport has it as a match now: that match, not the neighbour. Else the same place in the row.
 */
internal fun placeOf(list: List<LiveRowData>, row: String, key: String, index: Int, item: LiveItem?, sport: List<LiveSport.Match>): Pair<String, String>? {
    val items = list.firstOrNull { it.id == row }?.items.orEmpty()
    if (items.any { it.key == key }) return row to key
    val match = (item as? ProgrammeTile)?.let { matchOn(sport, it.ch?.family, it.a.start, it.a.stop) }?.let { MatchTile(it).key }
    if (match != null) list.firstOrNull { r -> r.id != row && r.items.any { it.key == match } }?.let { return it.id to match }
    return items.getOrNull(index.coerceIn(0, maxOf(items.size - 1, 0)))?.let { row to it.key }
}

/** What holding OK on a tile of the Live TV page offers. */
private class Act(val label: String, val icon: Sym, val on: Boolean = false, val run: () -> Unit, val opens: Boolean = false)

/**
 * Holding OK on a tile: everything that can be done with it, without opening its page first. Watch it,
 * alerts for a match, a reminder, Watch later, follow the show, the channel as a favourite. A line that
 * switches something stays in the panel, ticked or not, so a second OK undoes it.
 */
@Composable
private fun LiveTileMenu(
    item: LiveItem, favorites: Set<String>,
    onDone: () -> Unit, onWatch: (LiveChannel) -> Unit, onReplay: (LiveChannel, Long) -> Unit,
    onPage: (LiveChannel, Airing) -> Unit, onVersions: (LiveSport.Match) -> Unit, onStats: (LiveSport.Match) -> Unit,
) {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    val now = remember { System.currentTimeMillis() }
    val version by c.liveLibrary.version.collectAsState()
    val alertsOn by c.alerts.on.collectAsState()
    val saved by produceState(emptyList<nl.boschtv.tv.data.db.LiveSavedEntity>(), version) { value = c.liveLibrary.savedNow() }
    val reminders by produceState(emptyList<nl.boschtv.tv.data.db.ReminderEntity>(), version) { value = c.liveLibrary.reminded() }
    val match = matchOf(item) ?: (item as? MatchTile)?.m
    fun go(f: () -> Unit) = { onDone(); f() }
    fun bg(f: suspend () -> Unit) = { scope.launch { f() }; Unit }

    // A programme: the airing, its channel. A match tile stands for its best airing.
    val (ch, a) = when (item) {
        is ChannelTile -> item.ch to item.now
        is ProgrammeTile -> item.ch to item.a
        is MatchTile -> item.m.best.let { v -> v.channel to Airing(v.channel.main.id, v.name, v.channel.logo, v.channel.family, v.start, v.stop,
            item.m.event.title, null, item.m.event.leagueName, null, GuideGenre.SPORT, null, null, null) }
        is ShortcutTile -> null to null
    }
    if (ch == null) { LaunchedEffect(Unit) { onDone() }; return }
    val onAir = a != null && a.start <= now && a.stop > now
    val aired = a != null && a.stop <= now
    val title = when (item) { is ChannelTile -> ch.name; is MatchTile -> item.m.event.title; else -> a?.title ?: ch.name }
    val subtitle = when (item) {
        is ChannelTile -> a?.let { "${it.title} · ${hm(it.start)} – ${hm(it.stop)}" }
        is MatchTile -> listOf(item.m.event.leagueName, ch.name, hm(item.m.event.start)).filter { it.isNotBlank() }.joinToString(" · ")
        else -> a?.let { "${ch.name} · ${hm(it.start)} – ${hm(it.stop)}" }
    }
    // Alerts: a match on the scoreboard that is not over; else a sport programme still to come that can be the match
    // itself (or a race), not one shown again, found on the scoreboard on its day.
    val sport = a != null && GuideGenre.any(a.genres, GuideGenre.SPORT)
    val mayBeLive = sport && !aired && a != null && match == null && repeatOf(item) == null &&
        nl.boschtv.tv.data.sport.MatchFinder.mayBeLive(a.title, a.subtitle, a.categories, a.start, a.stop)
    val firstTime by produceState(false, mayBeLive, a) { value = mayBeLive && a != null && withContext(Dispatchers.IO) { runCatching { !c.sport.shownBefore(a) }.getOrDefault(true) } }
    val alert: Triple<String, Long, nl.boschtv.tv.data.sport.SportEvent?>? = when {
        match != null && match.event.state != EventState.DONE -> Triple(nl.boschtv.tv.data.sport.MatchAlerts.key(match.event), nl.boschtv.tv.data.sport.MatchAlerts.until(match.event), match.event)
        mayBeLive && firstTime && a != null -> Triple(nl.boschtv.tv.data.sport.MatchAlerts.key(ch.family, a.start), a.stop + 3 * 3_600_000L, null)
        else -> null
    }
    val again = (item as? MatchTile)?.m?.again?.takeIf { item.m.over }

    val follows by c.follows.mine.collectAsState()
    val hideScores by nl.boschtv.tv.data.sport.Scores.hide.collectAsState()
    val scoresShown by nl.boschtv.tv.data.sport.Scores.shown.collectAsState()
    val lines = buildList<Act> {
        when {
            again != null -> add(Act(Texts.get(R.string.watch_from_start), Sym.Replay, run = go { onReplay(again.channel, again.start) }))
            item is MatchTile && item.m.onAir(now) && (item.m.versions.size > 1 || item.m.unsure) -> add(Act(Texts.get(R.string.watch), Sym.PlayArrow, run = go { onVersions(item.m) }))
            item is ChannelTile || onAir -> add(Act(Texts.get(R.string.watch), Sym.PlayArrow, run = go { onWatch(ch) }))
        }
        if (a != null && item !is MatchTile && ch.archive && (aired || onAir)) add(Act(Texts.get(R.string.watch_from_start), Sym.Replay, run = go { onReplay(ch, a.start) }))
        alert?.takeIf { match == null || !c.alerts.followed(match.event, follows) }?.let { (key, until, event) ->
            val name = listOfNotNull(event?.title ?: a?.title, ch.name, (event?.start ?: a?.start)?.let(::hm)).joinToString(" · ")
            // On at once, and the panel with what to tell and how in place of this one. That has the remote before
            // this one goes: the row underneath stays where it is.
            val kind = if (event == null) SportTile.kindOf(a?.categories?.split('|').orEmpty(), a?.title) else null
            add(Act(Texts.get(R.string.alerts_for_match), Sym.Notifications, key in alertsOn, bg { AlertPanel.start(c, AlertPanel.Shown(key, until, event, name, kind)); delay(50); onDone() }, opens = true))
        }
        // Its clubs: their matches first from now on. Alerts for all of them are a switch of their own, in the panel.
        if (match != null) for ((key, t) in nl.boschtv.tv.data.sport.Follows.clubs(match.event))
            add(Act(Texts.get(R.string.follow_club, t.shortName.ifBlank { t.name }), Sym.Star, follows.any { it.key == key }, bg { c.follows.toggle(key, t.name, t.logo) }))
        // The scores of all matches; with them hidden, the score of this one.
        if (match != null) {
            add(Act(Texts.get(R.string.scores_hide), Sym.VisibilityOff, hideScores, bg { c.prefs.setHideScores(!hideScores) }))
            if (hideScores && match.event.state != EventState.PRE && !match.whole) add(Act(Texts.get(R.string.scores_show), Sym.Trophy, match.event.id in scoresShown, { nl.boschtv.tv.data.sport.Scores.toggle(match.event) }))
        }
        if (a != null && !aired && !onAir) {
            val on = reminders.any { it.family == a.family && it.start == a.start }
            add(Act(Texts.get(R.string.remind_me), Sym.Bedtime, on, bg { c.liveLibrary.toggleReminder(a) }))
        }
        if (a != null && item !is ChannelTile && !GuideGenre.any(a.genres, GuideGenre.NEWS)) {
            add(Act(Texts.get(R.string.later_add), Sym.BookmarkAdd, c.liveLibrary.isLater(saved, a), bg { c.liveLibrary.toggleLater(a) }))
            if (match == null) add(Act(Texts.get(R.string.follow), Sym.Star, c.liveLibrary.isFollowed(saved, a.title), bg { c.liveLibrary.toggleFollow(a) }))
        }
        if (match != null && LiveSport.hasStats(match.event)) add(Act(Texts.get(R.string.match_stats), Sym.Leaderboard, run = go { onStats(match) }))
        if (a != null) add(Act(Texts.get(R.string.about_programme), Sym.Info, run = go { onPage(ch, a) }))
        add(Act(Texts.get(R.string.favorite_channel), Sym.LiveTv, ch.family in favorites, bg { c.library.toggleFavorite(ch.copies) }))
    }
    // The three asked for most as buttons: watch it (or an alert or reminder for what is still to come), what it is, the
    // channel as a favorite. The rest as lines.
    val main = lines.firstOrNull { it.icon == Sym.PlayArrow || it.icon == Sym.Replay } ?: lines.firstOrNull { it.icon == Sym.Notifications || it.icon == Sym.Bedtime }
    val about = lines.firstOrNull { it.icon == Sym.Info }
    val star = lines.last()
    val buttons = listOfNotNull(
        main?.let { PanelButton(if (it.icon == Sym.Notifications) Texts.get(R.string.alerts_short) else it.label, it.icon, it.on, it.run) },
        about?.let { PanelButton(Texts.get(R.string.info_short), it.icon, null, it.run) },
        PanelButton(Texts.get(R.string.favorite), Sym.Star, star.on, star.run),
    )
    val rest = lines - listOfNotNull(main, about, star).toSet()
    val next by produceState<ProgrammeEntity?>(null, a) {
        value = if (a == null) null else withContext(Dispatchers.IO) { runCatching { c.db.channels().programmes(a.channelId, a.stop, 1).firstOrNull()?.takeIf { it.start in a.stop - 60_000L until a.stop + 3_600_000L } }.getOrNull() }
    }
    val image = when (item) { is ChannelTile -> item.now?.image; is ProgrammeTile -> item.art?.backdrop ?: item.a.image; else -> null }
    val sides = match?.event?.let { e -> e.home?.let { h -> e.away?.let { w -> h to w } } }
    val first = remember { FocusRequester() }
    SidePanel(title, onDone, subtitle, first, icon = Sym.LiveTv, header = {
        if (sides != null) ClubsHeader(sides.first, sides.second, startOrScore(match!!.event), ch.name)
        else PictureHeader(title, subtitle, a?.start, a?.stop, height = if (image != null) 148.dp else 110.dp, picture = when {
            image != null -> { { GuideImage(image, wide = true, width = 640, modifier = Modifier.fillMaxSize()) } }
            match != null -> { { SportPicture(SportTile.kindOf(match.event)) } }
            !ch.logo.isNullOrBlank() -> { { LogoPicture(ch.logo) } }
            else -> null
        })
    }) {
        item(key = "buttons") { PanelButtons(buttons, first) }
        itemsIndexed(rest) { _, l ->
            // A line that switches something shows a tick while it is on; one that goes somewhere, an arrow.
            val switches = !l.opens && l.icon != Sym.PlayArrow && l.icon != Sym.Replay && l.icon != Sym.Info && l.icon != Sym.Leaderboard
            ChoiceRow(l.label, false, l.run, icon = l.icon.vector(l.on),
                toggle = if (switches) l.on else null, opens = !switches, value = if (l.opens && l.on) stringResource(R.string.on) else null)
        }
        next?.let { n ->
            panelHeading(Texts.get(R.string.popup_after))
            item(key = "after") { AfterLine(n) }
        }
    }
}

/** The share of the screen the big picture takes, from the top right: about 16:9, as the channels are. */
private const val PICTURE_W = 0.66f
private const val PICTURE_H = 0.665f

/**
 * The live picture on a SurfaceView: the TV's video hardware lays it on the screen, the graphics chip does
 * not draw it (on a TextureView every frame of video was drawn again with the page over it, which made the
 * remote feel slow). Fitted to its area; the area is all but 16:9, so a channel fills it. Handed back to the
 * player each time the page shows again ([bind]), after the full screen had the picture.
 */
@Composable
private fun LiveSurface(player: androidx.media3.exoplayer.ExoPlayer, bind: Int, modifier: Modifier) {
    var size by remember { mutableStateOf(player.videoSize) }
    androidx.compose.runtime.DisposableEffect(player) {
        val l = object : androidx.media3.common.Player.Listener {
            override fun onVideoSizeChanged(videoSize: androidx.media3.common.VideoSize) { size = videoSize }
        }
        player.addListener(l)
        onDispose { player.removeListener(l) }
    }
    val ratio = if (size.width > 0 && size.height > 0) size.width * size.pixelWidthHeightRatio / size.height else 16f / 9f
    Box(modifier, contentAlignment = Alignment.Center) {
        AndroidView(
            factory = { ctx -> android.view.SurfaceView(ctx) },
            update = { sv -> if (sv.tag != bind) { sv.tag = bind; player.setVideoSurfaceView(sv) } },
            onRelease = { sv -> player.clearVideoSurfaceView(sv) },
            modifier = Modifier.aspectRatio(ratio),
        )
    }
}

/** A label on a picture (a time, "Watch back"): dark glass, so it reads on a light picture too. */
@Composable
private fun OverTag(text: String) {
    Text(text, style = MaterialTheme.typography.labelLarge, color = Color.White,
        modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(Color(0xD90A0D22)).padding(horizontal = 8.dp, vertical = 3.dp))
}
