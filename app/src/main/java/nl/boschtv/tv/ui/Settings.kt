@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package nl.boschtv.tv.ui

import androidx.compose.foundation.focusGroup
import androidx.compose.ui.focus.focusProperties
import androidx.compose.foundation.layout.height
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import nl.boschtv.tv.R
import androidx.compose.ui.res.stringResource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.Icons
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.core.ContentPrefs
import nl.boschtv.tv.data.AccountState
import nl.boschtv.tv.data.HomeDestination
import nl.boschtv.tv.data.ProfileHome
import nl.boschtv.tv.data.SyncState
import nl.boschtv.tv.data.allHomeTabs
import nl.boschtv.tv.data.homeDestination
import nl.boschtv.tv.data.isHomeTabVisible
import nl.boschtv.tv.data.xtream.Source
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun SettingsScreen(focus: FocusRequester) {
    val c = rememberContainer()
    val uriHandler = androidx.compose.ui.platform.LocalUriHandler.current
    val scope = rememberCoroutineScope()
    val source by c.prefs.source.collectAsState(Source())
    val content by c.prefs.content.collectAsState(ContentPrefs())
    val account by c.prefs.account.collectAsState(AccountState(null, 1, false, null))
    val lastSync by c.prefs.lastSync.collectAsState(0L)
    val sync by c.sync.state.collectAsState()
    val homeRow by c.watchNext.status.collectAsState()
    val profile by c.profiles.active.collectAsState()
    LaunchedEffect(Unit) { c.watchNext.publish() }
    var note by remember { mutableStateOf<String?>(null) }
    var confirmLogout by remember { mutableStateOf(false) }
    val date = remember { SimpleDateFormat("d MMMM yyyy", Locale.getDefault()) }
    val time = remember { SimpleDateFormat("d MMM HH:mm", Locale.getDefault()) }
    fun setContent(new: ContentPrefs) = scope.launch { c.prefs.saveContent(new); note = Texts.get(R.string.settings_changed); c.refreshIfStale(force = true) }

    // A list of subjects on the left, the chosen one on the right: one thing at a time instead of a wall of options.
    var section by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(Section.SUBSCRIPTION) }
    val items = remember { Section.entries.associateWith { FocusRequester() } }
    Row(Modifier.fillMaxSize().padding(start = EDGE, end = EDGE, top = 84.dp), horizontalArrangement = Arrangement.spacedBy(40.dp)) {
        Column(
            // Coming back from the right (or down from the menu bar) lands on the subject that is open.
            Modifier.width(230.dp).focusRequester(focus).focusProperties { enter = { items.getValue(section) } }.focusGroup(),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(stringResource(R.string.settings), style = MaterialTheme.typography.headlineLarge, color = Ink.Text, modifier = Modifier.padding(bottom = 12.dp))
            for (it in Section.entries) {
                Tile({ section = it }, Modifier.fillMaxWidth().height(38.dp).focusRequester(items.getValue(it)), onFocus = { section = it }, scale = 1.02f,
                    color = if (it == section) Ink.SurfaceHi else Color.Transparent, focusedColor = Ink.Text, ring = false, focusedContent = Ink.Bg) {
                    Box(Modifier.fillMaxSize().padding(horizontal = 14.dp), contentAlignment = Alignment.CenterStart) {
                        Text(stringResource(it.title), style = MaterialTheme.typography.titleMedium, maxLines = 1)
                    }
                }
            }
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(top = 56.dp, bottom = 48.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            when (section) {
                Section.SUBSCRIPTION -> {
                    Info(stringResource(R.string.server), source.host.removePrefix("http://").removePrefix("https://"))
                    Info(stringResource(R.string.user), source.username)
                    Info(stringResource(R.string.valid_until), account.expiresAt?.let { date.format(Date(it)).let { d -> if (account.trial) stringResource(R.string.trial_suffix, d) else d } } ?: stringResource(R.string.unknown))
                    Info(stringResource(R.string.screens), androidx.compose.ui.res.pluralStringResource(R.plurals.n_screens, account.maxConnections, account.maxConnections))
                    account.problem?.let { Text(it, style = MaterialTheme.typography.titleMedium, color = Ink.AccentSoft) }
                    // More than one subscription (a second line, a backup): switch here. History and My List go along.
                    val subs by c.prefs.subscriptions.collectAsState(emptyList())
                    var forgetting by remember { mutableStateOf<Int?>(null) }
                    androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        for (sub in subs) if (sub.id != c.subscription) {
                            Pill(stringResource(R.string.switch_to, sub.label), { scope.launch { c.switchTo(sub.id) } }, selected = true, icon = Icons.Rounded.SwapHoriz)
                            Pill(if (forgetting == sub.id) stringResource(R.string.sure_again) else stringResource(R.string.forget), {
                                if (forgetting == sub.id) scope.launch { c.forget(sub.id); forgetting = null } else forgetting = sub.id
                            }, selected = true, primary = forgetting == sub.id)
                        }
                        Pill(stringResource(R.string.add_subscription), { c.adding.value = true }, selected = true, icon = Icons.Rounded.Add)
                    }
                }
                Section.CATALOG -> {
                    val status = when (val st = sync) {
                        is SyncState.Running -> "${st.message} ${(st.progress * 100).toInt()}%"
                        is SyncState.Failed -> stringResource(R.string.failed_msg, st.message)
                        SyncState.Idle -> if (lastSync > 0) stringResource(R.string.last_updated, time.format(Date(lastSync))) else stringResource(R.string.not_updated)
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        Pill(stringResource(R.string.update_catalog), { c.refreshIfStale(force = true) }, selected = true)
                        Text(status, style = MaterialTheme.typography.titleMedium, color = Ink.Soft)
                    }
                    Text(stringResource(R.string.auto_updates), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
                    val report by c.prefs.syncReport.collectAsState(initial = null)
                    report?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Ink.Soft, maxLines = 2) }

                    Heading(stringResource(R.string.gtv_home))
                    Info(stringResource(R.string.continue_watching), homeRow)
                    Text(stringResource(R.string.gtv_note), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
                }
                Section.HOME -> profile?.let { p ->
                    Text(stringResource(R.string.profile_home_scope, p.name), style = MaterialTheme.typography.titleMedium, color = Ink.Text)
                    Heading(stringResource(R.string.profile_home_default))
                    Text(stringResource(R.string.profile_home_default_hint), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
                    androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        for ((value, label) in listOf(HomeDestination.VOD to R.string.home_vod, HomeDestination.LIVE to R.string.home_live)) {
                            Pill(stringResource(label), { scope.launch { c.profiles.setHomeDestination(p.id, value) } }, selected = p.homeDestination == value, primary = p.homeDestination == value)
                        }
                    }
                    Toggle(stringResource(R.string.profile_live_top10), stringResource(R.string.profile_live_top10_hint), p.showLiveHighlights) {
                        scope.launch { c.profiles.setShowLiveHighlights(p.id, !p.showLiveHighlights) }
                    }
                    Heading(stringResource(R.string.profile_menu_title))
                    Text(stringResource(R.string.profile_menu_hint), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
                    ProfileMenuSettings(p)
                }
                Section.CONTENT -> {
                    Heading(stringResource(R.string.content_language))
                    // Your language: kept, with English as fallback; every other language is left out.
                    var choosing by remember { mutableStateOf(false) }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        Pill(content.home.title(), { choosing = !choosing }, selected = true, icon = if (choosing) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore)
                        Column {
                            Text(stringResource(R.string.content_language), style = MaterialTheme.typography.titleMedium, color = Ink.Text)
                            Text(stringResource(R.string.other_langs_left_out), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
                        }
                    }
                    if (choosing) androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        for (l in nl.boschtv.tv.core.Language.choices) {
                            Pill(l.title(), { choosing = false; if (l != content.home) setContent(content.copy(home = l)) }, selected = l == content.home, primary = l == content.home)
                        }
                    }
                    if (content.home != nl.boschtv.tv.core.Language.ENGLISH) {
                        Toggle(stringResource(R.string.english_fallback), stringResource(R.string.english_fallback_hint, content.home.title().substringBefore(" (")), content.english) { setContent(content.copy(english = !content.english)) }
                        Toggle(stringResource(R.string.english_live), stringResource(R.string.english_live_hint), content.englishLive) { setContent(content.copy(englishLive = !content.englishLive)) }
                    }
                    if (content.home == nl.boschtv.tv.core.Language.DUTCH) {
                        Toggle(stringResource(R.string.flemish), "", content.belgian) { setContent(content.copy(belgian = !content.belgian)) }
                    }
                }
                Section.PLAYBACK -> {
                    val sleepCheck by c.prefs.sleepCheck.collectAsState(true)
                    Toggle(stringResource(R.string.still_watching_setting), stringResource(R.string.still_watching_hint), sleepCheck) { scope.launch { c.prefs.setSleepCheck(!sleepCheck) } }
                    Text(stringResource(R.string.frame_rate_note), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)

                    Heading(stringResource(R.string.previews))
                    val previews by c.prefs.previews.collectAsState(true to true)
                    Toggle(stringResource(R.string.previews_on), "", previews.first) { scope.launch { c.prefs.setPreviews(!previews.first, previews.second) } }
                    if (previews.first) Toggle(stringResource(R.string.previews_sound), "", previews.second) { scope.launch { c.prefs.setPreviews(true, !previews.second) } }
                }
                Section.DATA -> {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Pill(stringResource(R.string.clear_history), { scope.launch { c.library.clearHistory(); note = Texts.get(R.string.history_cleared) } }, selected = true)
                        Pill(if (confirmLogout) stringResource(R.string.sure_again) else stringResource(R.string.log_out), { if (confirmLogout) scope.launch { c.logout() } else confirmLogout = true }, selected = true, primary = confirmLogout)
                    }
                    note?.let { Text(it, style = MaterialTheme.typography.titleMedium, color = Ink.AccentSoft, modifier = Modifier.padding(top = 8.dp)) }
                }
                Section.APP -> {
                    Info(stringResource(R.string.version), nl.boschtv.tv.BuildConfig.VERSION_NAME)
                    Text(stringResource(R.string.open_source),
                        style = MaterialTheme.typography.bodySmall, color = Ink.Muted)
                    // Required by TMDB's API terms.
                    Text(stringResource(R.string.tmdb_credit),
                        style = MaterialTheme.typography.bodySmall, color = Ink.Muted)
                    Text(stringResource(R.string.tvmaze_credit), style = MaterialTheme.typography.bodySmall, color = Ink.Muted)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Pill("TVmaze.com", { runCatching { uriHandler.openUri("https://www.tvmaze.com") } }, selected = true)
                        Pill("CC BY-SA", { runCatching { uriHandler.openUri("https://creativecommons.org/licenses/by-sa/4.0/") } }, selected = true)
                    }
                    Text(stringResource(R.string.avatar_credit), style = MaterialTheme.typography.bodySmall, color = Ink.Muted)
                    if (c.updater.enabled) {
                        val up by c.updater.state.collectAsState()
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                            val offer = up as? nl.boschtv.tv.system.Updater.State.Available
                            Pill(if (offer != null) stringResource(R.string.update_to, offer.versionName) else stringResource(R.string.check_updates),
                                { scope.launch { if (offer != null) c.updater.install() else c.updater.check(force = true) } }, selected = true, primary = offer != null)
                            val status = when (val s = up) {
                                is nl.boschtv.tv.system.Updater.State.Checking -> stringResource(R.string.checking)
                                is nl.boschtv.tv.system.Updater.State.UpToDate -> stringResource(R.string.up_to_date)
                                is nl.boschtv.tv.system.Updater.State.Downloading -> stringResource(R.string.downloading_pct, (s.progress * 100).toInt())
                                is nl.boschtv.tv.system.Updater.State.Failed -> s.message
                                else -> ""
                            }
                            Text(status, style = MaterialTheme.typography.titleMedium, color = Ink.Soft)
                        }
                    }
                }
            }
        }
    }
}

/** Reordering keeps focus on the same destination, including when its button reaches an edge. */
@Composable
private fun ProfileMenuSettings(profile: nl.boschtv.tv.data.db.ProfileEntity) {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    val order = profile.allHomeTabs
    val movers = remember(profile.id) { ProfileHome.menuTabs.associateWith { FocusRequester() to FocusRequester() } }
    var moved by remember(profile.id) { mutableStateOf<Pair<String, Int>?>(null) }
    LaunchedEffect(profile.menuOrder) {
        val (key, direction) = moved ?: return@LaunchedEffect
        val index = order.indexOf(key)
        val up = if (direction < 0) index > 1 else index == order.lastIndex
        androidx.compose.runtime.withFrameNanos { }
        runCatching { (if (up) movers.getValue(key).first else movers.getValue(key).second).requestFocus() }
        moved = null
    }
    for ((index, key) in order.withIndex()) androidx.compose.runtime.key(key) {
        val destination = when (key) {
            "vod" -> R.string.home_vod
            "live" -> R.string.home_live
            "movies" -> R.string.tab_movies
            "series" -> R.string.tab_series
            "genres" -> R.string.tab_genres
            "kids" -> R.string.tab_kids
            else -> R.string.tab_my_list
        }
        val root = key == profile.homeDestination.key
        Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f)) {
                Text(stringResource(if (root) R.string.tab_home else destination), style = MaterialTheme.typography.titleMedium, color = Ink.Text, maxLines = 1)
                if (root) Text(stringResource(R.string.profile_menu_fixed_home, stringResource(destination)), style = MaterialTheme.typography.bodySmall, color = Ink.Muted)
            }
            if (!root) {
                if (key in ProfileHome.optionalTabs) {
                    val shown = profile.isHomeTabVisible(key)
                    Pill(stringResource(if (shown) R.string.on else R.string.off), {
                        scope.launch { c.profiles.setHomeTabVisible(profile.id, key, !shown) }
                    }, Modifier.width(72.dp), selected = true, primary = shown)
                } else Box(Modifier.width(72.dp))
                for (direction in listOf(-1, 1)) {
                    val enabled = if (direction < 0) index > 1 else index < order.lastIndex
                    val requester = if (direction < 0) movers.getValue(key).first else movers.getValue(key).second
                    Tile({
                        if (enabled) {
                            moved = key to direction
                            scope.launch { c.profiles.moveHomeTab(profile.id, key, direction) }
                        }
                    }, Modifier.size(40.dp).focusRequester(requester).focusProperties { canFocus = enabled }
                        .semantics { if (!enabled) disabled() }.alpha(if (enabled) 1f else 0.35f),
                        scale = 1f, color = Ink.SurfaceHi) {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            Icon(
                                if (direction < 0) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                                contentDescription = stringResource(if (direction < 0) R.string.profile_menu_move_up else R.string.profile_menu_move_down),
                                modifier = Modifier.size(24.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}

/** The subjects of the settings page, in the order of the list. */
private enum class Section(@androidx.annotation.StringRes val title: Int) {
    SUBSCRIPTION(R.string.subscription), CATALOG(R.string.catalog), HOME(R.string.profile_home_settings), CONTENT(R.string.what_to_see),
    PLAYBACK(R.string.playback), DATA(R.string.data), APP(R.string.app),
}

@Composable
private fun Heading(text: String) = Text(text.uppercase(), style = MaterialTheme.typography.labelSmall, color = Ink.Muted, modifier = Modifier.padding(top = 18.dp))

@Composable
private fun Info(label: String, value: String) = Row {
    Text(label, style = MaterialTheme.typography.titleMedium, color = Ink.Muted, modifier = Modifier.width(150.dp))
    Text(value, style = MaterialTheme.typography.titleMedium, color = Ink.Text)
}

@Composable
private fun Toggle(title: String, hint: String, on: Boolean, onClick: () -> Unit) = Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
    Pill(stringResource(if (on) R.string.on else R.string.off), onClick, Modifier.width(72.dp), selected = true, primary = on)
    Column {
        Text(title, style = MaterialTheme.typography.titleMedium, color = Ink.Text)
        if (hint.isNotEmpty()) Text(hint, style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
    }
}
