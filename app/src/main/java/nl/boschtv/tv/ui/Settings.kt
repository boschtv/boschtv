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
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.background
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.core.ContentPrefs
import nl.boschtv.tv.data.AccountState
import nl.boschtv.tv.data.SyncState
import nl.boschtv.tv.data.xtream.Source
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun SettingsScreen(focus: FocusRequester) {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    val source by c.prefs.source.collectAsState(Source())
    val content by c.prefs.content.collectAsState(ContentPrefs())
    val account by c.prefs.account.collectAsState(AccountState(null, 1, false, null))
    val lastSync by c.prefs.lastSync.collectAsState(0L)
    val sync by c.sync.state.collectAsState()
    val homeRow by c.watchNext.status.collectAsState()
    LaunchedEffect(Unit) { c.watchNext.publish() }
    var note by remember { mutableStateOf<String?>(null) }
    var confirmLogout by remember { mutableStateOf(false) }
    val date = remember { SimpleDateFormat("d MMMM yyyy", AppLanguage.locale) }
    val time = remember { SimpleDateFormat("d MMM HH:mm", AppLanguage.locale) }
    fun setContent(new: ContentPrefs) { scope.launch { c.prefs.saveContent(new); note = Texts.get(R.string.settings_changed); c.contentChanged() } }

    // A list of subjects on the left, the chosen one on the right: one thing at a time instead of a wall of options.
    var section by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(Section.SUBSCRIPTION) }
    val sections = remember { Section.entries.filter { it != Section.DEVICES || c.household.available } }
    val items = remember { sections.associateWith { FocusRequester() } }
    Row(Modifier.fillMaxSize().padding(start = EDGE, end = EDGE, top = 84.dp), horizontalArrangement = Arrangement.spacedBy(40.dp)) {
        Column(
            // Coming back from the right (or down from the menu bar) lands on the subject that is open.
            Modifier.width(230.dp).focusRequester(focus).focusProperties { enter = { items.getValue(section) } }.focusGroup(),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(stringResource(R.string.settings), style = MaterialTheme.typography.headlineLarge, color = Ink.Text, modifier = Modifier.padding(bottom = 12.dp))
            for (it in sections) {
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
                            Pill(stringResource(R.string.switch_to, sub.label), { scope.launch { c.switchTo(sub.id) } }, selected = true, icon = Sym.SwapHoriz)
                            Pill(if (forgetting == sub.id) stringResource(R.string.sure_again) else stringResource(R.string.forget), {
                                if (forgetting == sub.id) scope.launch { c.forget(sub.id); forgetting = null } else forgetting = sub.id
                            }, selected = true, primary = forgetting == sub.id)
                        }
                        Pill(stringResource(R.string.add_subscription), { c.adding.value = true }, selected = true, icon = Sym.Add)
                    }
                }
                Section.DEVICES -> DevicesSection(time, date)
                Section.CATALOG -> {
                    val status = when (val st = sync) {
                        is SyncState.Running -> "${st.message} (${(st.progress * 100).toInt()}%)"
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
                Section.CONTENT -> {
                    val counts by c.prefs.countryCounts.collectAsState(emptyMap())
                    val languageCounts by c.prefs.languageCounts.collectAsState(emptyMap())
                    Heading(stringResource(R.string.languages_title))
                    LanguageChoices(content, languageCounts, ::setContent)
                    Text(stringResource(R.string.languages_hint), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
                    Heading(stringResource(R.string.countries_title))
                    CountryChoices(content, counts, ::setContent)
                    Text(stringResource(R.string.countries_hint), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
                }
                Section.PLAYBACK -> {
                    val sleepCheck by c.prefs.sleepCheck.collectAsState(true)
                    Toggle(stringResource(R.string.still_watching_setting), stringResource(R.string.still_watching_hint), sleepCheck) { scope.launch { c.prefs.setSleepCheck(!sleepCheck) } }
                    Text(stringResource(R.string.frame_rate_note), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)

                    Heading(stringResource(R.string.previews))
                    val previews by c.prefs.previews.collectAsState(true to true)
                    Toggle(stringResource(R.string.previews_on), "", previews.first) { scope.launch { c.prefs.setPreviews(!previews.first, previews.second) } }
                    if (previews.first) Toggle(stringResource(R.string.previews_sound), "", previews.second) { scope.launch { c.prefs.setPreviews(true, !previews.second) } }

                    Heading(stringResource(R.string.cat_sport))
                    val hideScores by c.prefs.hideScores.collectAsState(false)
                    Toggle(stringResource(R.string.scores_hide), stringResource(R.string.scores_hide_hint), hideScores) { scope.launch { c.prefs.setHideScores(!hideScores) } }
                }
                Section.SUBTITLES -> OnlineSubtitlesSettings()
                Section.DATA -> {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Pill(stringResource(R.string.clear_history), { scope.launch { c.library.clearHistory(); note = Texts.get(R.string.history_cleared) } }, selected = true)
                        Pill(if (confirmLogout) stringResource(R.string.sure_again) else stringResource(R.string.log_out), { if (confirmLogout) scope.launch { c.logout() } else confirmLogout = true }, selected = true, primary = confirmLogout)
                    }
                    note?.let { Text(it, style = MaterialTheme.typography.titleMedium, color = Ink.AccentSoft, modifier = Modifier.padding(top = 8.dp)) }
                }
                // The app's own texts; what is watched has its own languages (CONTENT).
                Section.LANGUAGE -> {
                    @OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
                    androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        (listOf<String?>(null) + AppLanguage.names.keys).forEach { code ->
                            Pill(code?.let(AppLanguage.names::get) ?: stringResource(R.string.app_language_device), { scope.launch { c.setLanguage(code) } }, selected = true, primary = code == AppLanguage.chosen)
                        }
                    }
                    Text(stringResource(R.string.app_language_hint), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
                }
                Section.APP -> {
                    Info(stringResource(R.string.version), nl.boschtv.tv.BuildConfig.VERSION_NAME)
                    Text(stringResource(R.string.open_source),
                        style = MaterialTheme.typography.bodySmall, color = Ink.Muted)
                    // Required by TMDB's API terms.
                    Text(stringResource(R.string.tmdb_credit),
                        style = MaterialTheme.typography.bodySmall, color = Ink.Muted)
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

/** The subjects of the settings page, in the order of the list. */
private enum class Section(@androidx.annotation.StringRes val title: Int) {
    SUBSCRIPTION(R.string.subscription), DEVICES(R.string.devices_title), CATALOG(R.string.catalog), CONTENT(R.string.what_to_see),
    PLAYBACK(R.string.playback), SUBTITLES(R.string.os_section), LANGUAGE(R.string.app_language), DATA(R.string.data), APP(R.string.app),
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

/**
 * Subtitles from OpenSubtitles: on or off, and the viewer's own account. Without one, downloads count
 * against the household's 5 a day; with a free account, against its 20. Signing in works on the phone
 * (scan the code) or with the remote.
 */
@Composable
private fun OnlineSubtitlesSettings() {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    val subs = c.onlineSubs
    if (!subs.available) { Text(stringResource(R.string.os_not_in_build), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted); return }
    val on by subs.on.collectAsState()
    val account by subs.account.collectAsState()
    Toggle(stringResource(R.string.os_download), stringResource(R.string.os_download_hint), on) { subs.setOn(!on) }

    Heading(stringResource(R.string.os_account))
    val signedIn = account
    if (signedIn != null) {
        var quota by remember { mutableStateOf<nl.boschtv.tv.data.Quota?>(null) }
        LaunchedEffect(signedIn) { quota = subs.quota() }
        Info(stringResource(R.string.user), signedIn)
        Info(stringResource(R.string.os_today), quota?.let { stringResource(R.string.os_left, it.remaining, it.allowed) } ?: "…")
        Pill(stringResource(R.string.os_sign_out), { scope.launch { subs.signOut() } }, Modifier.padding(top = 8.dp), selected = true)
        return
    }
    Text(stringResource(R.string.os_account_hint), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
    if (!subs.downloadsLeft()) {
        val time = remember { SimpleDateFormat("HH:mm", AppLanguage.locale) }
        Text(stringResource(R.string.os_none_left_until, time.format(Date(subs.noneLeftUntil))), style = MaterialTheme.typography.bodyMedium, color = Ink.AccentSoft)
    }
    var user by remember { mutableStateOf("") }
    var pass by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf<String?>(null) }
    fun signIn(u: String, p: String) {
        if (busy) return
        // OpenSubtitles signs apps in by username only; an email address is refused as a wrong password.
        if ('@' in u) { status = Texts.get(R.string.os_no_email); return }
        busy = true; status = Texts.get(R.string.logging_in)
        scope.launch {
            status = when (subs.signIn(u, p)) {
                nl.boschtv.tv.data.SignIn.OK -> null
                nl.boschtv.tv.data.SignIn.WRONG -> Texts.get(R.string.os_wrong)
                nl.boschtv.tv.data.SignIn.FAILED -> Texts.get(R.string.os_failed)
            }
            busy = false
        }
    }
    val server = remember { nl.boschtv.tv.setup.SetupServer(nl.boschtv.tv.setup.SubtitlesForm { u, p -> user = u; pass = p; signIn(u, p) }) }
    androidx.compose.runtime.DisposableEffect(Unit) { server.start(); onDispose { server.stop() } }
    Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(32.dp)) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Field(user, { user = it }, stringResource(R.string.os_username))
            Field(pass, { pass = it }, stringResource(R.string.password), type = androidx.compose.ui.text.input.KeyboardType.Password, last = true, secret = true)
            Pill(if (busy) stringResource(R.string.busy) else stringResource(R.string.os_sign_in), { signIn(user, pass) }, selected = true, primary = true)
            status?.let { Text(it, style = MaterialTheme.typography.titleMedium, color = Ink.AccentSoft) }
        }
        val address = remember { server.address }
        if (address != null) Column(Modifier.width(200.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val qr = remember(address) { qrBitmap(address) }
            androidx.compose.foundation.Image(qr.asImageBitmap(), stringResource(R.string.qr_to, address),
                Modifier.size(150.dp).clip(androidx.compose.foundation.shape.RoundedCornerShape(12.dp)).background(Color.White).padding(10.dp),
                filterQuality = androidx.compose.ui.graphics.FilterQuality.None)
            Text(stringResource(R.string.os_scan), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
        }
    }
}
