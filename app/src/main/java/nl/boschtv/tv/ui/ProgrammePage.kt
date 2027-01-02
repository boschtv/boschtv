package nl.boschtv.tv.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.focusGroup
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import nl.boschtv.tv.R
import nl.boschtv.tv.data.LiveArt
import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.db.Airing
import nl.boschtv.tv.player.LiveBadge
import nl.boschtv.tv.player.LiveRed
import nl.boschtv.tv.player.Playback
import nl.boschtv.tv.player.dayTime
import nl.boschtv.tv.player.hm

/**
 * A programme's own page, built like a film's: its picture, what it is, the buttons for what can be done
 * with it now (watch, from the start, remind me, watch later, follow, or watch it from your library when
 * it is a film you have), and every time it is on in the coming days. Choosing another airing shows that one.
 */
@Composable
fun ProgrammePage(
    ch: LiveChannel, airing: Airing, art: LiveArt.Art? = null,
    onDone: () -> Unit, onWatch: (LiveChannel) -> Unit, onReplay: (LiveChannel, Airing) -> Unit,
) {
    val c = rememberContainer()
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var shown by remember { mutableStateOf(ch to airing) }
    val (channel, a) = shown
    val art2 by produceState(art ?: c.liveArt.of(a), a.title) {
        // Another programme chosen on this page: its own picture, not the one before.
        if (a.title != airing.title) value = c.liveArt.of(a)
        if (value == null && (nl.boschtv.tv.core.GuideGenre.any(a.genres, nl.boschtv.tv.core.GuideGenre.FILM) || nl.boschtv.tv.data.sport.FightNight.isOne(a))) { c.liveArt.fetch(listOf(a)); value = c.liveArt.of(a) }
    }
    val version by c.liveLibrary.version.collectAsState()
    val saved by produceState(emptyList<nl.boschtv.tv.data.db.LiveSavedEntity>(), version) { value = c.liveLibrary.savedNow() }
    val reminded by produceState(false, version, a) { value = c.liveLibrary.reminded().any { it.family == a.family && it.start == a.start } }
    val airings by produceState(emptyList<Airing>(), a.title) {
        value = withContext(Dispatchers.IO) { c.db.channels().airingsOf(a.title, System.currentTimeMillis(), 24) }
    }
    val snap by produceState<nl.boschtv.tv.data.LiveChannels.Snapshot?>(null) { value = c.live.snapshot() }
    // A match still to come or under way: alerts can be had for it. Today's by the scoreboard; one on another
    // day by its airing (a sport programme that can be the match itself, or a race, and not one shown again), found
    // on the scoreboard on its day.
    val sportAiring = nl.boschtv.tv.core.GuideGenre.any(a.genres, nl.boschtv.tv.core.GuideGenre.SPORT) && a.stop > System.currentTimeMillis()
    val match by produceState<nl.boschtv.tv.data.sport.SportEvent?>(null, a) {
        value = null
        if (!sportAiring) return@produceState
        value = runCatching { c.sport.onChannel(channel.family, (a.start + a.stop) / 2) }.getOrNull()?.event?.takeIf { it.state != nl.boschtv.tv.data.sport.EventState.DONE }
    }
    val mayBeLive by produceState(false, a) {
        value = false
        if (!sportAiring || !nl.boschtv.tv.data.sport.MatchFinder.mayBeLive(a.title, a.subtitle, a.categories, a.start, a.stop)) return@produceState
        value = runCatching {
            c.sport.onChannel(channel.family, (a.start + a.stop) / 2)?.event?.state != nl.boschtv.tv.data.sport.EventState.DONE &&
                c.sport.repeatOn(channel.family, a.start, a.stop) == null && withContext(Dispatchers.IO) { !c.sport.shownBefore(a) }
        }.getOrDefault(true)
    }
    val isFilm = nl.boschtv.tv.core.GuideGenre.any(a.genres, nl.boschtv.tv.core.GuideGenre.FILM)
    // A film that is on just this once: the other films on now and in the next day, on channels you have.
    val moreFilms by produceState(emptyList<Airing>(), a.title, snap) {
        val sn = snap ?: return@produceState
        if (!isFilm) return@produceState
        val from = System.currentTimeMillis()
        value = withContext(Dispatchers.IO) {
            c.db.channels().airings(from, from + 86_400_000L, nl.boschtv.tv.core.GuideGenre.FILM,
                nl.boschtv.tv.core.GuideGenre.ADULT or nl.boschtv.tv.core.GuideGenre.NEWS, 2000)
        }.filter { it.title != a.title && (sn.byFamily[it.family] ?: sn.of(it.channelId)) != null }.distinctBy { it.title.lowercase() }.take(20)
    }
    val now = System.currentTimeMillis()
    val live = a.start <= now && a.stop > now
    val aired = a.stop <= now
    val inArchive = channel.archive && a.start > now - (channel.copies.maxOf { it.archiveDays }.takeIf { it > 0 } ?: 2) * 86_400_000L
    val noArchive = !live && !aired && !channel.archive
    val gone = aired && !inArchive
    val note = noArchive || gone
    val first = remember { FocusRequester() }
    LaunchedEffect(shown) { delay(80); runCatching { first.requestFocus() } }

    // Every time it is on: another channel, another day. A film on just this once: other films instead.
    val again = airings.filter { it.start != a.start || it.family != a.family }
    val others = again.ifEmpty { moreFilms }.distinctBy { it.family + it.start }
    // The remote stays on this page: nothing of the page under it can be reached past an edge.
    Box(Modifier.fillMaxSize().background(Ink.Bg).focusProperties { exit = { FocusRequester.Cancel } }.focusGroup()) {
        val picture = art2?.backdrop ?: a.image
        Box(Modifier.align(Alignment.TopEnd).fillMaxWidth(0.66f).fillMaxHeight(0.665f)) {
            // A match, race or tournament has its own picture, as on the Live TV page.
            val event = match
            if (event != null) SportWide(event, a.image.takeIf { event.tournament?.known == true }) else picture?.let { GuideImage(it, wide = true, width = 1280, modifier = Modifier.fillMaxSize()) }
        }
        Box(Modifier.align(Alignment.TopEnd).fillMaxWidth(0.66f).fillMaxHeight(0.665f).pictureFades(0.66f, 0.665f,
            arrayOf(0f to Ink.Bg, 0.34f to Ink.Bg, 0.62f to Ink.Bg.copy(alpha = 0.35f), 1f to Color.Transparent),
            arrayOf(0f to Ink.Bg.copy(alpha = 0.4f), 0.2f to Color.Transparent, 0.45f to Color.Transparent, 0.665f to Ink.Bg)))

        Column(Modifier.padding(start = EDGE, top = 56.dp).fillMaxWidth(0.55f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (live) { if (finishedOn(channel.family, a.start, a.stop) != null) nl.boschtv.tv.player.Tag(stringResource(R.string.race_done)) else LiveBadge() }
                Text("${channel.name} · ${dayTime(a.start)} – ${hm(a.stop)}".uppercase(), style = MaterialTheme.typography.labelSmall, color = Ink.AccentSoft, maxLines = 1)
            }
            Text(a.title, style = MaterialTheme.typography.displayMedium, color = Ink.Text, maxLines = if (others.isEmpty()) 2 else 1, overflow = TextOverflow.Ellipsis)
            MetaLine(listOfNotNull(a.episode, a.subtitle?.takeUnless { a.description?.startsWith(it.trimEnd('.')) == true }, a.categories?.split('|')?.take(2)?.joinToString(", "), a.year?.toString(),
                art2?.rating?.takeIf { it > 0 }?.let { "★ %.1f".format(AppLanguage.locale, it) }, duration((a.stop - a.start) / 1000)))
            (a.description ?: art2?.plot)?.let { Text(it, style = MaterialTheme.typography.bodyLarge, color = Ink.Soft, maxLines = when { others.isEmpty() -> 4; note -> 2; else -> 3 }, overflow = TextOverflow.Ellipsis) }
            // Lined up by their tops: a round button keeps room for its caption underneath, which centring would
            // count and so lift the circles above the main button. The row may be wider than the text above it.
            Row(Modifier.padding(top = 10.dp).wrapContentWidth(Alignment.Start, unbounded = true), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                val mine = art2?.libraryKey
                when {
                    live -> MainButton(stringResource(R.string.watch_now), { onWatch(channel) }, Modifier.focusRequester(first), icon = Sym.PlayArrow)
                    aired && inArchive -> MainButton(stringResource(R.string.watch), { onReplay(channel, a) }, Modifier.focusRequester(first), icon = Sym.PlayArrow)
                    !aired -> MainButton(stringResource(if (reminded) R.string.reminder_off else R.string.remind_me), { scope.launch { c.liveLibrary.toggleReminder(a) } },
                        Modifier.focusRequester(first), icon = Sym.Bedtime)
                    mine != null -> MainButton(stringResource(R.string.watch_in_library), { Playback.title(ctx, mine) }, Modifier.focusRequester(first), icon = Sym.PlayArrow)
                    else -> MainButton(stringResource(R.string.follow), { scope.launch { c.liveLibrary.toggleFollow(a) } }, Modifier.focusRequester(first), icon = Sym.Star)
                }
                // Before it begins: the channel itself, for what is on until then.
                if (!live && !aired) MainButton(stringResource(R.string.open_channel), { onWatch(channel) }, primary = false, icon = Sym.PlayArrow)
                // A film you have: watch it at once, without waiting or adverts.
                if (mine != null && (live || !aired)) MainButton(stringResource(R.string.watch_in_library), { Playback.title(ctx, mine) }, primary = false, icon = Sym.Movie)
                if (live && inArchive) IconAction(Sym.Replay, stringResource(R.string.watch_from_start), { onReplay(channel, a) })
                if (channel.archive) IconAction(if (c.liveLibrary.isLater(saved, a)) Sym.BookmarkAdded else Sym.BookmarkAdd,
                    stringResource(if (c.liveLibrary.isLater(saved, a)) R.string.later_remove else R.string.later_add), { scope.launch { c.liveLibrary.toggleLater(a) } },
                    active = c.liveLibrary.isLater(saved, a))
                when {
                    match != null -> AlertBell(nl.boschtv.tv.data.sport.MatchAlerts.key(match!!), nl.boschtv.tv.data.sport.MatchAlerts.until(match!!), match, labelled = true, name = "${a.title} · ${channel.name} · ${nl.boschtv.tv.player.hm(a.start)}")
                    mayBeLive && !aired -> AlertBell(nl.boschtv.tv.data.sport.MatchAlerts.key(channel.family, a.start), a.stop + 3 * 3_600_000L, labelled = true, name = "${a.title} · ${channel.name} · ${nl.boschtv.tv.player.hm(a.start)}",
                        kind = nl.boschtv.tv.data.sport.SportTile.kindOf(a.categories?.split('|').orEmpty(), a.title))
                }
                IconAction(Sym.Star, stringResource(if (c.liveLibrary.isFollowed(saved, a.title)) R.string.unfollow else R.string.follow),
                    { scope.launch { c.liveLibrary.toggleFollow(a) } }, active = c.liveLibrary.isFollowed(saved, a.title))
            }
            if (noArchive) Text(stringResource(R.string.no_archive_note), style = MaterialTheme.typography.bodySmall, color = Ink.Muted)
            if (gone) Text(stringResource(R.string.no_catchup), style = MaterialTheme.typography.bodySmall, color = Ink.Muted)
        }

        if (others.isNotEmpty()) Column(Modifier.align(Alignment.BottomStart).padding(bottom = 22.dp)) {
            Text(stringResource(if (again.isNotEmpty()) R.string.when_on else R.string.more_films_on_tv), style = MaterialTheme.typography.titleLarge, color = Ink.Text, modifier = Modifier.padding(start = EDGE, bottom = 12.dp))
            LazyRow(contentPadding = PaddingValues(horizontal = EDGE), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                items(others, key = { it.family + it.start }) { o ->
                    val och = snap?.byFamily?.get(o.family) ?: snap?.of(o.channelId)
                    val onNow = o.start <= now && o.stop > now
                    Column(Modifier.width(WIDE_W)) {
                        Tile({ if (och != null) { if (onNow && again.isNotEmpty()) onWatch(och) else shown = och to o } }, Modifier.size(WIDE_W, WIDE_H).focusRing(true), scale = 1f, ring = false) {
                            Box(Modifier.fillMaxSize().background(Ink.Surface)) {
                                o.image?.let { GuideImage(it, wide = true, width = 640, modifier = Modifier.fillMaxSize()) }
                                Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xB3000000)))))
                                TileEdge()
                                Text((if (onNow) Texts.get(R.string.live_badge) else dayTime(o.start)).uppercase(), style = MaterialTheme.typography.labelSmall, color = Color.White,
                                    modifier = Modifier.align(Alignment.TopStart).padding(8.dp).clip(RoundedCornerShape(6.dp)).background(if (onNow) LiveRed else Color(0xD90A0D22)).padding(horizontal = 6.dp, vertical = 2.dp))
                                if (!o.logo.isNullOrBlank()) AsyncImage(o.logo, o.channelName, contentScale = ContentScale.Fit,
                                    modifier = Modifier.align(Alignment.BottomEnd).padding(8.dp).size(56.dp, 30.dp))
                            }
                        }
                        // What this airing is, beside its channel: the highlights or the whole match, another episode.
                        val kind = if (again.isEmpty()) null else airingKind(o, a)
                        Text(if (again.isEmpty()) o.title else listOfNotNull(kind, och?.name ?: o.channelName).joinToString(" · "), style = MaterialTheme.typography.labelLarge, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 8.dp))
                        Text(if (again.isEmpty()) (och?.name ?: o.channelName) + (if (onNow) "" else " · ${dayTime(o.start)}") else "${dayTime(o.start)} – ${hm(o.stop)}", style = MaterialTheme.typography.labelSmall, color = Ink.Muted, maxLines = 1)
                    }
                }
            }
        }
    }
    BackHandler { onDone() }
}

/**
 * What tells [o] apart from [shown] (both with the same title): for a match its highlights or the whole match
 * (the guide gives both the clubs' names), for a series the episode. Null when nothing does.
 */
internal fun airingKind(o: Airing, shown: Airing): String? {
    val sport = nl.boschtv.tv.core.GuideGenre.any(o.genres, nl.boschtv.tv.core.GuideGenre.SPORT)
    val minutes = (o.stop - o.start) / 60_000
    val summary = o.description?.trimStart()?.lowercase()?.let { d -> listOf("samenvatting", "hoogtepunten", "highlights", "zusammenfassung", "résumé", "resumen").any { d.startsWith(it) } } == true
    val match = Regex("""\s(-|–|vs\.?|v)\s""").containsMatchIn(o.title)
    return when {
        sport && (summary || minutes < 40) -> Texts.get(R.string.highlights)
        sport && match && minutes >= 80 -> Texts.get(R.string.full_match)
        !o.subtitle.isNullOrBlank() && o.subtitle != shown.subtitle && !sport -> o.subtitle
        !o.episode.isNullOrBlank() && o.episode != shown.episode -> o.episode
        else -> null
    }
}
