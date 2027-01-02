package nl.boschtv.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import nl.boschtv.tv.R
import nl.boschtv.tv.data.Stats
import nl.boschtv.tv.data.household.HouseholdState
import java.time.DayOfWeek
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle

/** Settings > Your stats: what this profile watched, on all its devices together. Every card is a stop for the remote: that is how the page scrolls. */
@Composable
internal fun StatsSection(nav: Nav, first: FocusRequester) {
    val c = rememberContainer()
    val profile by c.profiles.active.collectAsState()
    val household by c.household.state.collectAsState()
    var stats by remember { mutableStateOf<Stats?>(null) }
    LaunchedEffect(profile?.id, household) {
        val zone = ZoneId.systemDefault()
        val watched = c.library.watchedSince(Stats.FIRST.atStartOfDay(zone).toInstant().toEpochMilli())
        stats = Stats.of(watched, c.catalog.byKeys(watched.map { it.titleKey }.distinct()), zone)
    }
    val s = stats ?: return
    val locale = AppLanguage.locale
    val day = remember { DateTimeFormatter.ofPattern("d MMMM yyyy", locale) }
    Column(Modifier.padding(horizontal = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Column(Modifier.padding(bottom = 4.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(profile?.name ?: stringResource(R.string.your_stats), style = MaterialTheme.typography.titleMedium, color = Ink.Text)
            Text(stringResource(if (household is HouseholdState.On) R.string.stats_all_devices else R.string.stats_this_device, stringResource(R.string.stats_since, day.format(Stats.FIRST))),
                style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
        }
        if (s.empty) { Text(stringResource(R.string.stats_empty), style = MaterialTheme.typography.bodyMedium, color = Ink.Soft); return@Column }
        Figures(
            first,
            Figure(stringResource(R.string.stats_time), howLong(s.minutes)),
            Figure(stringResource(R.string.stats_films), "${s.films}"),
            Figure(stringResource(R.string.stats_episodes), "${s.episodes}"),
            Figure(stringResource(R.string.tab_live), howLong(s.live)),
        )
        Pair2({
            Columns(stringResource(R.string.stats_weekdays), s.weekdays.mapIndexed { i, m -> DayOfWeek.of(i + 1).getDisplayName(TextStyle.SHORT, locale) to m }, it)
        }, if (s.months.size < 2) null else { m ->
            Columns(stringResource(R.string.stats_months), s.months.map { (at, min) -> at.month.getDisplayName(if (s.months.size > 6) TextStyle.NARROW else TextStyle.SHORT, locale) to min }, m, labels = s.months.size <= 7)
        })
        val genres: (@Composable (Modifier) -> Unit)? = if (s.genres.isEmpty()) null else { m -> Lines(stringResource(R.string.tab_genres), s.genres.map { (g, min) -> g.title() to min }, m) }
        val channels: (@Composable (Modifier) -> Unit)? = if (s.channels.isEmpty()) null else { m -> Lines(stringResource(R.string.stats_channels), s.channels, m) }
        (genres ?: channels)?.let { Pair2(it, channels.takeIf { genres != null }) }
        val facts = listOfNotNull(
            s.longest?.let { (at, min) -> Figure(stringResource(R.string.stats_longest), howLong(min), DateTimeFormatter.ofPattern("EEEE d MMMM", locale).format(at)) },
            s.streak.takeIf { it > 1 }?.let { Figure(stringResource(R.string.stats_streak), pluralStringResource(R.plurals.n_days, it, it)) },
            s.binge?.let { (card, n) -> Figure(stringResource(R.string.stats_binge), pluralStringResource(R.plurals.n_episodes, n, n), card.title) },
        )
        if (facts.isNotEmpty()) Figures(null, *facts.toTypedArray())
        if (s.titles.isNotEmpty()) Column(Modifier.padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Title(stringResource(R.string.stats_most))
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                for ((card, min) in s.titles) Column(Modifier.width(MOST_W), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    PosterCard(card, { nav.openTitle(card.key) }, badge = false, small = MOST_W)
                    Text(howLong(min), style = MaterialTheme.typography.bodyMedium, color = Ink.Soft, maxLines = 1)
                }
            }
        }
    }
}

private val MOST_W = 92.dp
private val BARS = 84.dp

/** "45 min", "3 h 20 min"; from a hundred hours on without the minutes. */
internal fun howLong(minutes: Long): String = when {
    minutes < 60 -> Texts.get(R.string.duration_m, minutes)
    minutes >= 6000 || minutes % 60 == 0L -> Texts.get(R.string.duration_h, minutes / 60)
    else -> duration(minutes * 60)
}

/** As short as fits above a bar: "45 min", "3 h". */
private fun about(minutes: Long): String = if (minutes < 60) Texts.get(R.string.duration_m, minutes) else Texts.get(R.string.duration_h, (minutes + 30) / 60)

private class Figure(val name: String, val value: String, val about: String? = null)

@Composable
private fun Title(text: String) = Text(text, style = MaterialTheme.typography.titleMedium, color = Ink.Soft)

@Composable
private fun Figures(first: FocusRequester?, vararg figures: Figure) = Row(Modifier.fillMaxWidth().height(IntrinsicSize.Max), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
    figures.forEachIndexed { i, f ->
        Card(Modifier.weight(1f).fillMaxHeight().then(if (i == 0 && first != null) Modifier.focusRequester(first) else Modifier), 2.dp) {
            Text(f.value, style = MaterialTheme.typography.titleLarge, color = Ink.Text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(f.name, style = NoteStyle, color = Ink.Soft, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (f.about != null) Text(f.about, style = NoteStyle, color = Ink.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** Only to look at: the remote stops on it, OK does nothing. */
@Composable
private fun Card(modifier: Modifier, spacing: Dp, content: @Composable ColumnScope.() -> Unit) = Tile({}, modifier, shape = RoundedCornerShape(12.dp), scale = 1f) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(spacing), content = content)
}

/** Two beside each other, or the first one over the whole width. */
@Composable
private fun Pair2(one: @Composable (Modifier) -> Unit, other: (@Composable (Modifier) -> Unit)?) = Row(Modifier.fillMaxWidth().height(IntrinsicSize.Max), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
    one(Modifier.weight(1f).fillMaxHeight())
    other?.invoke(Modifier.weight(1f).fillMaxHeight())
}

/** Standing bars, over time; the highest in periwinkle. */
@Composable
private fun Columns(title: String, bars: List<Pair<String, Long>>, modifier: Modifier, labels: Boolean = true) = Card(modifier, 8.dp) {
    Title(title)
    val most = bars.maxOf { it.second }.coerceAtLeast(1)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.Bottom) {
        for ((name, minutes) in bars) Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
            // With many bars only the highest says how much it is.
            if (minutes > 0 && (labels || minutes == most)) Text(about(minutes), style = NoteStyle, color = Ink.Soft, maxLines = 1, softWrap = false)
            Box(Modifier.padding(top = 3.dp).width(20.dp).height(if (minutes == 0L) 1.dp else (BARS * (minutes.toFloat() / most)).coerceAtLeast(3.dp))
                .background(when (minutes) { 0L -> Ink.Line; most -> Ink.AccentSoft; else -> Ink.Accent }, RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp)))
            Box(Modifier.fillMaxWidth().height(1.dp).background(Ink.Line))
            Text(name, style = NoteStyle, color = Ink.Muted, maxLines = 1, modifier = Modifier.padding(top = 4.dp))
        }
    }
}

/** Lying bars, from the most to the least; the most in periwinkle. */
@Composable
private fun Lines(title: String, rows: List<Pair<String, Long>>, modifier: Modifier) = Card(modifier, 6.dp) {
    Title(title)
    val most = rows.maxOf { it.second }.coerceAtLeast(1)
    // As wide on every line, for the longest time in any language: the bars then have the same room and compare.
    val amount = with(LocalDensity.current) { 92.sp.toDp() }
    for ((name, minutes) in rows) Row(verticalAlignment = Alignment.CenterVertically) {
        Text(name, style = MaterialTheme.typography.bodyMedium, color = Ink.Soft, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.width(104.dp).padding(end = 8.dp))
        Box(Modifier.weight(1f)) { Box(Modifier.fillMaxWidth((minutes.toFloat() / most).coerceAtLeast(0.02f)).height(10.dp).background(if (minutes == most) Ink.AccentSoft else Ink.Accent, RoundedCornerShape(topEnd = 4.dp, bottomEnd = 4.dp))) }
        Text(howLong(minutes), style = NoteStyle, color = Ink.Muted, maxLines = 1, textAlign = TextAlign.End, modifier = Modifier.width(amount).padding(start = 8.dp))
    }
}
