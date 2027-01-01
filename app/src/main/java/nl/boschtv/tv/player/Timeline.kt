package nl.boschtv.tv.player

import nl.boschtv.tv.ui.Texts
import nl.boschtv.tv.R
import androidx.compose.ui.res.stringResource
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.core.GuideGenre
import nl.boschtv.tv.data.db.ProgrammeEntity
import nl.boschtv.tv.ui.Ink
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle
import java.time.temporal.ChronoUnit
import java.util.Locale
import kotlin.math.abs

const val HALF_HOUR = 30 * 60_000L
/** How much time fits across the screen. */
const val SPAN = 150 * 60_000L

fun floorHalfHour(ms: Long) = ms - Math.floorMod(ms, HALF_HOUR)

/**
 * State of the timeline guide. The remote never moves between the programme blocks themselves:
 * the selection is a channel row plus a moment in time, and the blocks are drawn from that. Moving
 * up and down keeps the moment, so you land on whatever is on at the same time on the next channel.
 * Left goes back into the archive (two days), right up to four days ahead; the media skip keys jump a day.
 * Most remotes have no such keys: holding OK, or Down on the last channel, goes to the strip of days ([onDays]),
 * and Down from there to the lists of channels ([onLists]).
 */
class TimelineUi {
    var row by mutableIntStateOf(0)
    var cursor by mutableLongStateOf(0L)
    var windowStart by mutableLongStateOf(0L)
    var earliest = 0L
    var latest = 0L
    var note by mutableStateOf<String?>(null)
    /** The remote is on the strip of days: Left and Right go a day back or on, OK, Up and Back to the channels again. */
    var onDays by mutableStateOf(false)
    /** On the strips: the remote is on the lists of channels, the line under the days. */
    var onLists by mutableStateOf(false)
    /** The lists to choose from (id and name), the one lit, and the [channels] in the grid, which are those of [listShown]. */
    var lists by mutableStateOf<List<Pair<String, String>>>(emptyList())
    var list by mutableStateOf("")
    var listShown = ""
    var channels by mutableStateOf<List<LiveChannel>>(emptyList())
    /** Each channel's guide, by family, from [earliest] on. */
    val programmes = mutableStateMapOf<String, List<ProgrammeEntity>>()

    fun open(row: Int, now: Long = System.currentTimeMillis()) {
        this.row = row
        cursor = now
        windowStart = floorHalfHour(now - 15 * 60_000L)   // a little of what just ended stays in view
        earliest = floorHalfHour(now - 2 * 86_400_000L)    // what channels with catch-up still have
        latest = now + 4 * 86_400_000L
        note = null
        leaveStrips()
        programmes.clear()
    }

    /** The [channels] of the list [id], at the one that is [playing] when it is in there. */
    fun show(id: String, channels: List<LiveChannel>, playing: String?) {
        note = null
        list = id; listShown = id
        this.channels = channels
        row = channels.indexOfFirst { it.family == playing }.coerceAtLeast(0)
    }

    /** The list [step] further on the strip, or null at its ends. */
    fun nextList(step: Int): String? = lists.getOrNull(lists.indexOfFirst { it.first == list } + step)?.first?.takeIf { it != list }

    /** Down from the days: only when there is something to choose. */
    fun toLists() { if (lists.size > 1) { onDays = true; onLists = true } }

    fun leaveStrips() { onDays = false; onLists = false }

    fun selected(channels: List<LiveChannel>): ProgrammeEntity? {
        val ch = channels.getOrNull(row) ?: return null
        return programmes[ch.family]?.firstOrNull { it.start <= cursor && it.stop > cursor }
    }

    fun move(channels: List<LiveChannel>, dx: Int, dy: Int) {
        note = null
        if (dy != 0) row = (row + dy).coerceIn(0, (channels.size - 1).coerceAtLeast(0))
        if (dx != 0) {
            val list = channels.getOrNull(row)?.let { programmes[it.family] }.orEmpty()
            val p = selected(channels)
            cursor = if (dx > 0) {
                val next = if (p != null) list.firstOrNull { it.start >= p.stop } else list.firstOrNull { it.start > cursor }
                next?.start ?: (cursor + HALF_HOUR)
            } else {
                val prev = if (p != null) list.lastOrNull { it.stop <= p.start } else list.lastOrNull { it.stop <= cursor }
                if (prev != null && prev.stop > earliest) maxOf(prev.start, earliest) else maxOf(cursor - HALF_HOUR, earliest)
            }
            cursor = cursor.coerceAtMost(latest)
        }
        follow()
    }

    /** A day later or earlier, at the same time of day; back to now when that passes it. */
    fun day(channels: List<LiveChannel>, dir: Int, now: Long = System.currentTimeMillis()) {
        note = null
        val to = cursor + dir * 86_400_000L
        cursor = when {
            dir < 0 && cursor > now && to < now -> now
            else -> to.coerceIn(earliest, latest)
        }
        windowStart = floorHalfHour(cursor - 15 * 60_000L).coerceAtLeast(earliest)
        follow()
    }

    /** How many days from today the moment in view is: -1 is yesterday. */
    fun dayShown(now: Long = System.currentTimeMillis()): Int = ChronoUnit.DAYS.between(dateOf(now), dateOf(cursor)).toInt()

    /** To the day [d] days from today, at the same time of day; today is now. No further than the strip goes. */
    fun pickDay(d: Int, now: Long = System.currentTimeMillis()) {
        note = null
        val to = d.coerceIn(DAYS)
        cursor = if (to == 0) now else dateOf(now).plusDays(to.toLong()).atTime(Instant.ofEpochMilli(cursor).atZone(zone).toLocalTime())
            .atZone(zone).toInstant().toEpochMilli().coerceIn(earliest, latest)
        windowStart = floorHalfHour(cursor - 15 * 60_000L).coerceAtLeast(earliest)
        follow()
    }

    private fun follow() {
        while (cursor >= windowStart + SPAN - HALF_HOUR) windowStart += HALF_HOUR
        while (cursor < windowStart && windowStart > earliest) windowStart -= HALF_HOUR
    }

    companion object {
        /** The days on the strip, from today. */
        val DAYS = -2..4

        private fun dateOf(ms: Long): LocalDate = Instant.ofEpochMilli(ms).atZone(zone).toLocalDate()
    }
}

private val zone = ZoneId.systemDefault()
private val HM = DateTimeFormatter.ofPattern("HH:mm")
fun hm(ms: Long): String = HM.format(Instant.ofEpochMilli(ms).atZone(zone))

/** "20:30", "Tomorrow 20:30", "Friday 20:30", "Fri 12 Mar 20:30". */
fun dayTime(ms: Long): String = dayLabel(ms).trim().let { if (it.isEmpty()) hm(ms) else "$it ${hm(ms)}" }

/** "Fri 8 Jan". */
fun shortDate(d: LocalDate): String = d.format(DateTimeFormatter.ofPattern("EEE d MMM", nl.boschtv.tv.ui.AppLanguage.locale)).replace(".", "")

/** "" for today, "Tomorrow ", the day's name within a week, otherwise its date: goes in front of a time. */
fun dayLabel(ms: Long, now: Long = System.currentTimeMillis()): String {
    val d = Instant.ofEpochMilli(ms).atZone(zone).toLocalDate()
    val today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
    // The space is added here: Android drops a trailing space from a string in the resources.
    return when (d) {
        today -> ""
        today.plusDays(1) -> Texts.get(R.string.tomorrow).trim() + " "
        today.minusDays(1) -> Texts.get(R.string.yesterday).trim() + " "
        in today.minusDays(6)..today.plusDays(6) -> d.dayOfWeek.getDisplayName(TextStyle.FULL, nl.boschtv.tv.ui.AppLanguage.locale).replaceFirstChar(Char::uppercase) + " "
        else -> shortDate(d).replaceFirstChar(Char::uppercase) + " "
    }
}

private const val ROW_H = 54

/** One drawn block: a single programme, or a run of short ones (children's TV, short news) shown together. */
private class Segment(val items: List<ProgrammeEntity>) {
    val start get() = items.first().start
    val stop get() = items.last().stop
    val titles get() = items.map { it.title }.distinct()
}

private const val SHORT = 15 * 60_000L

/** Programmes under a quarter of an hour that follow each other become one block, so their titles fit. */
private fun segments(list: List<ProgrammeEntity>): List<Segment> {
    val out = ArrayList<Segment>()
    var run = ArrayList<ProgrammeEntity>()
    fun flush() { if (run.isNotEmpty()) { out += Segment(run); run = ArrayList() } }
    for (p in list) {
        val short = p.stop - p.start < SHORT
        val joins = short && run.isNotEmpty() && p.start - run.last().stop < 60_000
        if (!joins) flush()
        run += p
        if (!short) flush()
    }
    flush()
    return out
}


/** A colour per kind of programme, as a thin line under its block: films, sport, news and children's TV stand out. */
fun genreColor(genres: Long): Color? = when {
    GuideGenre.any(genres, GuideGenre.SPORT or GuideGenre.FOOTBALL or GuideGenre.MOTORSPORT) -> Color(0xFF3FB950)
    GuideGenre.any(genres, GuideGenre.FILM) -> Color(0xFFE5A50A)
    GuideGenre.any(genres, GuideGenre.NEWS) -> Color(0xFF58A6FF)
    GuideGenre.any(genres, GuideGenre.KIDS or GuideGenre.ANIMATION) -> Color(0xFFDB61A2)
    GuideGenre.any(genres, GuideGenre.SERIES or GuideGenre.SOAP or GuideGenre.DRAMA or GuideGenre.CRIME or GuideGenre.COMEDY) -> Color(0xFFA371F7)
    GuideGenre.any(genres, GuideGenre.DOCUMENTARY or GuideGenre.NATURE or GuideGenre.HISTORY) -> Color(0xFF39C5CF)
    else -> null
}

/**
 * Channels down the side, time along the top, a red line at "now", a strip of days to jump through. The
 * selected programme is shown large at the top, with its picture; the live picture keeps playing behind.
 */
@Composable
fun Timeline(
    t: TimelineUi,
    channels: List<LiveChannel>,
    playing: String?,
    onList: (String) -> Unit,
    load: suspend (LiveChannel) -> List<ProgrammeEntity>,
) {
    val now by produceState(System.currentTimeMillis()) { while (true) { delay(20_000); value = System.currentTimeMillis() } }
    val listState = rememberLazyListState(initialFirstVisibleItemIndex = (t.row - 2).coerceAtLeast(0))
    var shown by remember { mutableStateOf(channels) }
    LaunchedEffect(t.row, channels) {
        val target = (t.row - 2).coerceAtLeast(0)
        val other = shown !== channels
        shown = channels
        if (other || abs(listState.firstVisibleItemIndex - target) > 6) listState.scrollToItem(target) else listState.animateScrollToItem(target)
    }
    val ch = channels.getOrNull(t.row)
    val sel = t.selected(channels)

    Column(Modifier.fillMaxSize()) {
        // ---- the selected programme, over the live picture
        Box(
            Modifier.fillMaxWidth().weight(0.4f)
                .background(Brush.horizontalGradient(0f to Ink.Bg, 0.5f to Ink.Bg.copy(alpha = 0.92f), 0.8f to Color.Transparent)),
        ) {
            Row(Modifier.fillMaxWidth(0.66f).padding(start = 48.dp, top = 30.dp), horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (ch != null) Text("${ch.number}   ${ch.name}".uppercase(), style = MaterialTheme.typography.labelLarge, color = Ink.AccentSoft, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (sel != null) {
                        val live = sel.start <= now && sel.stop > now
                        Text(sel.title, style = MaterialTheme.typography.headlineMedium, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        val mins = (sel.stop - sel.start) / 60_000
                        Text(stringResource(R.string.programme_time, dayLabel(sel.start, now), hm(sel.start), hm(sel.stop), nl.boschtv.tv.ui.duration(mins * 60)) + if (live) "  ·  " + stringResource(R.string.min_left_short, nl.boschtv.tv.ui.duration((sel.stop - now) / 60_000 * 60)) else "",
                            style = MaterialTheme.typography.titleSmall, color = Ink.Soft)
                        listOfNotNull(sel.episode, sel.subtitle, sel.categories?.split('|')?.take(2)?.joinToString(", "), sel.year?.toString())
                            .joinToString("  ·  ").ifBlank { null }
                            ?.let { Text(it, style = MaterialTheme.typography.titleSmall, color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                        if (live) {
                            val f = ((now - sel.start).toFloat() / (sel.stop - sel.start).coerceAtLeast(1)).coerceIn(0f, 1f)
                            Box(Modifier.fillMaxWidth(0.7f).height(4.dp).clip(CircleShape).background(Ink.Line)) { Box(Modifier.fillMaxWidth(f).height(4.dp).background(Ink.Accent)) }
                        }
                        sel.description?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, maxLines = 2, overflow = TextOverflow.Ellipsis) }
                    } else if (ch != null) {
                        Text(stringResource(if (ch.family !in t.programmes) R.string.guide_loading else R.string.no_guide_now), style = MaterialTheme.typography.headlineSmall, color = Ink.Soft)
                    }
                    val action = when {
                        t.note != null -> t.note!!
                        sel == null || sel.start <= now && sel.stop > now -> stringResource(R.string.ok_watch)
                        sel.stop <= now && ch?.archive == true -> stringResource(R.string.ok_replay)
                        sel.stop <= now -> stringResource(R.string.already_aired)
                        else -> stringResource(R.string.ok_options)
                    }
                    // On the strips OK goes back to the channels, as the line beside them says.
                    if (!t.onDays || t.note != null) Text(action, style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
                        color = if (t.note != null) Ink.AccentSoft else Ink.Text, modifier = Modifier.padding(top = 4.dp))
                }
                sel?.image?.let {
                    nl.boschtv.tv.ui.GuideImage(it, wide = true, width = 640,
                        modifier = Modifier.padding(top = 18.dp).width(240.dp).height(135.dp).clip(RoundedCornerShape(12.dp)))
                }
            }
        }

        // ---- the grid
        BoxWithConstraints(Modifier.fillMaxWidth().weight(0.6f).background(Ink.Bg).padding(start = 40.dp, end = 28.dp, top = 6.dp)) {
            val chW = 214.dp
            val perMin: Dp = (maxWidth - chW) / (SPAN / 60_000f)
            fun x(ms: Long): Dp = perMin * ((ms - t.windowStart) / 60_000f)

            // half-hour lines behind everything
            for (i in 0..4) {
                Box(Modifier.offset(x = chW + x(t.windowStart + i * HALF_HOUR), y = 34.dp).width(1.dp).fillMaxHeight().background(Ink.Line.copy(alpha = 0.6f)))
            }
            Column(Modifier.fillMaxSize()) {
                Box(Modifier.fillMaxWidth().height(34.dp)) {
                    Column(Modifier.width(chW - 16.dp).align(Alignment.CenterStart)) {
                        Text(t.lists.firstOrNull { it.first == t.list }?.second.orEmpty(), style = MaterialTheme.typography.titleSmall, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.pointerInput(Unit) { detectTapGestures { t.toLists() } })
                    }
                    for (i in 0..4) {
                        val ms = t.windowStart + i * HALF_HOUR
                        // The first time of a new day says which day it is.
                        val label = if (i == 0 || hm(ms) == "00:00") dayTime(ms) else hm(ms)
                        Text(label, style = MaterialTheme.typography.labelLarge, color = Ink.Muted, maxLines = 1,
                            modifier = Modifier.align(Alignment.CenterStart).offset(x = chW + x(ms) + 6.dp))
                    }
                }
                LazyColumn(
                    state = listState, userScrollEnabled = false,
                    contentPadding = PaddingValues(bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    itemsIndexed(channels, key = { _, c -> c.family }) { i, c ->
                        ChannelRow(t, c, i == t.row, c.family == playing, chW, perMin, now, load)
                    }
                }
            }
            // now line, over the blocks
            if (now >= t.windowStart && now < t.windowStart + SPAN) {
                Box(Modifier.offset(x = chW + x(now) - 1.dp, y = 30.dp).width(2.dp).fillMaxHeight().background(LiveRed))
                Box(Modifier.offset(x = chW + x(now) - 5.dp, y = 26.dp).size(10.dp).clip(CircleShape).background(LiveRed))
            }
        }
        // On a line of its own under the grid: over it, it hid the bottom row.
        Column(Modifier.fillMaxWidth().background(Ink.Bg).padding(start = 40.dp, top = 2.dp, bottom = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            DayStrip(t, now)
            if (t.onDays && t.lists.size > 1) ListStrip(t, onList)
        }
    }
}

/**
 * Yesterday, today and the days ahead, the one in view lit, and beside it how to get here and away again: a
 * remote has no key for it. White is where the remote is, so the day is only white while it is on the strip.
 */
@Composable
private fun DayStrip(t: TimelineUi, now: Long, modifier: Modifier = Modifier) {
    val today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
    val shown = t.dayShown(now)
    val here = t.onDays && !t.onLists
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Row(Modifier.clip(RoundedCornerShape(50)).background(if (here) Ink.SurfaceHi else Ink.Surface.copy(alpha = 0.95f)).padding(horizontal = 6.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            val locale = androidx.compose.ui.platform.LocalConfiguration.current.locales[0]
            for (d in TimelineUi.DAYS) {
                val day = today.plusDays(d.toLong())
                val on = d == shown
                val name = when (d) {
                    0 -> stringResource(R.string.today)
                    1 -> stringResource(R.string.tomorrow).trim()
                    -1 -> stringResource(R.string.yesterday).trim()
                    else -> day.dayOfWeek.getDisplayName(TextStyle.SHORT, locale).replaceFirstChar(Char::uppercase) + " " + day.dayOfMonth
                }
                Text(name, style = MaterialTheme.typography.labelLarge, color = when { on && here -> Ink.Bg; on -> Ink.Text; else -> Ink.Soft }, maxLines = 1,
                    modifier = Modifier.clip(RoundedCornerShape(50)).background(when { on && here -> Ink.Text; on -> Ink.Line; else -> Color.Transparent })
                        .pointerInput(d) { detectTapGestures { t.pickDay(d) } }.padding(horizontal = 12.dp, vertical = 4.dp))
            }
        }
        Text(stringResource(if (t.onLists) R.string.guide_lists_keys else if (t.onDays) R.string.guide_days_keys else R.string.guide_days_hint), style = MaterialTheme.typography.labelLarge, color = Ink.Muted, maxLines = 1)
    }
}

/** The lists of channels (your favorites, countries, kinds), so that you don't go through all of them to find one. Lit and white as in [DayStrip]. */
@Composable
private fun ListStrip(t: TimelineUi, onList: (String) -> Unit) {
    val at = t.lists.indexOfFirst { it.first == t.list }.coerceAtLeast(0)
    val state = rememberLazyListState(initialFirstVisibleItemIndex = (at - 2).coerceAtLeast(0))
    LaunchedEffect(at) { state.animateScrollToItem((at - 2).coerceAtLeast(0)) }
    LazyRow(state = state, contentPadding = PaddingValues(horizontal = 6.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(2.dp),
        modifier = Modifier.padding(end = 28.dp).clip(RoundedCornerShape(50)).background(if (t.onLists) Ink.SurfaceHi else Ink.Surface.copy(alpha = 0.95f))) {
        items(t.lists, key = { it.first }) { (id, name) ->
            val on = id == t.list
            Text(name, style = MaterialTheme.typography.labelLarge, color = when { on && t.onLists -> Ink.Bg; on -> Ink.Text; else -> Ink.Soft }, maxLines = 1,
                modifier = Modifier.clip(RoundedCornerShape(50)).background(when { on && t.onLists -> Ink.Text; on -> Ink.Line; else -> Color.Transparent })
                    .pointerInput(id) { detectTapGestures { onList(id) } }.padding(horizontal = 12.dp, vertical = 4.dp))
        }
    }
}

@Composable
private fun ChannelRow(
    t: TimelineUi, ch: LiveChannel, selectedRow: Boolean, playing: Boolean,
    chW: Dp, perMin: Dp, now: Long, load: suspend (LiveChannel) -> List<ProgrammeEntity>,
) {
    // Only rows on screen are composed, so the guide is read for what you look at, top to bottom.
    LaunchedEffect(ch.family) { if (ch.family !in t.programmes) t.programmes[ch.family] = runCatching { load(ch) }.getOrDefault(emptyList()) }
    val shape = RoundedCornerShape(10.dp)
    // On the strip of days the remote is not here: nothing in the grid is white then.
    val lit = selectedRow && !t.onDays
    Row(Modifier.fillMaxWidth().height(ROW_H.dp), verticalAlignment = Alignment.CenterVertically) {
        Row(
            Modifier.width(chW - 8.dp).fillMaxHeight().clip(shape)
                .background(if (selectedRow) Ink.SurfaceHi else Ink.Surface.copy(alpha = 0.55f)).padding(horizontal = 10.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("${ch.number}", style = MaterialTheme.typography.titleSmall, color = if (playing) Ink.AccentSoft else Ink.Muted, modifier = Modifier.width(34.dp), maxLines = 1)
            if (!ch.logo.isNullOrBlank()) AsyncImage(ch.logo, null, contentScale = ContentScale.Fit, modifier = Modifier.size(40.dp, 26.dp))
            Text(ch.name, style = MaterialTheme.typography.titleSmall, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        }
        Spacer(Modifier.width(8.dp))
        Box(Modifier.weight(1f).fillMaxHeight().clipToBounds()) {
            val list = t.programmes[ch.family]
            val end = t.windowStart + SPAN
            when {
                list == null -> Box(Modifier.fillMaxSize().clip(shape).background(Ink.Surface.copy(alpha = 0.35f)))
                list.none { it.stop > t.windowStart && it.start < end } -> Box(
                    Modifier.fillMaxSize().clip(shape).background(if (lit) Ink.Text else Ink.Surface.copy(alpha = 0.35f)).padding(horizontal = 12.dp),
                    contentAlignment = Alignment.CenterStart,
                ) { Text(stringResource(R.string.no_guide), style = MaterialTheme.typography.labelLarge, color = if (lit) Ink.Bg else Ink.Muted) }
                else -> for (seg in segments(list)) {
                    if (seg.stop <= t.windowStart || seg.start >= end) continue
                    val from = maxOf(seg.start, t.windowStart)
                    val to = minOf(seg.stop, end)
                    val x = perMin * ((from - t.windowStart) / 60_000f)
                    val w = (perMin * ((to - from) / 60_000f) - 4.dp).coerceAtLeast(3.dp)
                    val inner = if (selectedRow) seg.items.firstOrNull { it.start <= t.cursor && it.stop > t.cursor } else null
                    val sel = inner != null && lit
                    val live = seg.start <= now && seg.stop > now
                    // Past on a channel without catch-up: gone. With catch-up it can still be watched, so it stays readable.
                    val gone = seg.stop <= now && !ch.archive
                    val label = if (inner != null && seg.items.size > 1) (listOf(inner.title) + seg.titles.filter { it != inner.title }).joinToString(" · ") else seg.titles.joinToString(" · ")
                    val tint = genreColor(seg.items.first().genres)
                    Box(
                        Modifier.offset(x = x).width(w).fillMaxHeight().clip(shape)
                            .background(when { sel -> Ink.Text; live -> Ink.SurfaceHi; gone -> Ink.Surface.copy(alpha = 0.5f); else -> Ink.Surface }),
                    ) {
                        // Too narrow to read: the block alone shows there is something; selecting it shows the title above.
                        if (w > 46.dp) Column(Modifier.align(Alignment.CenterStart).padding(horizontal = if (w > 30.dp) 10.dp else 2.dp)) {
                            Text((if (seg.start < t.windowStart) "‹ " else "") + label, style = MaterialTheme.typography.titleSmall,
                                color = when { sel -> Ink.Bg; gone -> Ink.Muted; else -> Ink.Text }, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            // The time, and what this one is: the episode, the race or the match under a title shared by many.
                            if (w > 80.dp) Text((inner ?: seg.items.first()).let { p -> listOfNotNull(hm(p.start), (p.subtitle ?: p.episode)?.takeIf { seg.items.size == 1 || inner != null }).joinToString(" · ") }, style = MaterialTheme.typography.labelSmall,
                                color = if (sel) Ink.Bg.copy(alpha = 0.7f) else Ink.Muted, maxLines = 1)
                        }
                        if (tint != null && w > 12.dp) Box(Modifier.align(Alignment.BottomStart).padding(horizontal = 8.dp, vertical = 5.dp).fillMaxWidth().height(3.dp).clip(CircleShape).background(tint.copy(alpha = if (gone) 0.4f else 0.9f)))
                    }
                }
            }
        }
    }
}
