package nl.boschtv.tv.ui

import androidx.annotation.StringRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.launch
import nl.boschtv.tv.BuildConfig
import nl.boschtv.tv.R
import nl.boschtv.tv.core.ContentPrefs
import nl.boschtv.tv.data.AccountState
import nl.boschtv.tv.data.Quota
import nl.boschtv.tv.data.SignIn
import nl.boschtv.tv.data.SyncState
import nl.boschtv.tv.data.xtream.Source
import nl.boschtv.tv.data.xtream.Subscription
import nl.boschtv.tv.player.hm
import nl.boschtv.tv.setup.SetupServer
import nl.boschtv.tv.setup.SubtitlesForm
import nl.boschtv.tv.system.Updater
import java.text.SimpleDateFormat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.Date

/** The subjects of the settings page, in the order of the list. */
private enum class Section(@StringRes val title: Int, val icon: Sym) {
    CONTENT(R.string.what_to_see, Sym.Eye), PLAYBACK(R.string.playback, Sym.PlayArrow), STATS(R.string.your_stats, Sym.Chart),
    SUBSCRIPTION(R.string.subscription, Sym.Card), DEVICES(R.string.devices_title, Sym.Devices), APP(R.string.app, Sym.Info),
}

/**
 * A list of subjects on the left, the chosen one on the right: one thing at a time instead of a wall of options. A
 * line there is a switch, does something, or opens a panel. [onDeep]: a panel is open, over the menu bar too.
 */
@Composable
fun SettingsScreen(nav: Nav, focus: FocusRequester, onDeep: (Boolean) -> Unit) {
    val c = rememberContainer()
    val panels = rememberPanels()
    val moving = remember { Moving() }
    LaunchedEffect(panels.open != null) { onDeep(panels.open != null) }
    var section by rememberSaveable { mutableStateOf(Section.CONTENT) }
    val sections = remember { Section.entries.filter { it != Section.DEVICES || c.household.available } }
    val items = remember { sections.associateWith { FocusRequester() } }
    Box(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxSize().padding(start = EDGE, end = EDGE, top = 84.dp), horizontalArrangement = Arrangement.spacedBy(28.dp)) {
            Column(
                // Coming back from the right (or down from the menu bar) lands on the subject that is open.
                Modifier.width(230.dp).focusRequester(focus).focusProperties { enter = { if (moving.block != null) FocusRequester.Cancel else items.getValue(section) } }.focusGroup(),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Text(stringResource(R.string.settings), style = MaterialTheme.typography.headlineLarge, color = Ink.Text, modifier = Modifier.padding(bottom = 12.dp))
                for (it in sections) {
                    Tile({ section = it }, Modifier.fillMaxWidth().height(40.dp).focusRequester(items.getValue(it)), onFocus = { section = it }, scale = 1.02f,
                        color = if (it == section) Ink.SurfaceHi else Color.Transparent, focusedColor = Ink.Text, ring = false, focusedContent = Ink.Bg) {
                        Row(Modifier.fillMaxSize().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Icon(it.icon.vector(), null, Modifier.size(18.dp))
                            Text(stringResource(it.title), style = MaterialTheme.typography.titleMedium, maxLines = 1)
                        }
                    }
                }
            }
            // To the right is the first line of the subject, whatever stands beside the remote; only a closing panel goes back to its own.
            val first = remember(section) { FocusRequester() }
            val own = section == Section.DEVICES || section == Section.STATS
            androidx.compose.runtime.key(section) {
                Column(
                    Modifier.weight(1f).focusProperties { enter = { if (own || panels.going) FocusRequester.Default else first } }.focusGroup()
                        .verticalScroll(rememberScrollState()).padding(top = 56.dp, bottom = 48.dp),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    when (section) {
                        Section.CONTENT -> ContentSection(panels, moving, first)
                        Section.PLAYBACK -> PlaybackSection(panels, first)
                        Section.STATS -> StatsSection(nav)
                        Section.SUBSCRIPTION -> SubscriptionSection(panels, first)
                        Section.DEVICES -> DevicesSection(panels)
                        Section.APP -> AppSection(panels, first)
                    }
                }
            }
        }
        panels.open?.invoke()
    }
}

/** What stands above a group of lines. */
@Composable
internal fun Group(text: String, first: Boolean = false, end: String? = null) = Row(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = if (first) 0.dp else 18.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
    Text(text, style = MaterialTheme.typography.titleMedium, color = Ink.Soft, modifier = Modifier.weight(1f))
    if (end != null) Text(end, style = NoteStyle, color = Ink.Muted, maxLines = 1)
}

/** "16:02", "Yesterday 16:02", "28 Dec 16:02". */
internal fun moment(ms: Long): String {
    val day = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()).toLocalDate()
    return when (day) {
        LocalDate.now() -> hm(ms)
        LocalDate.now().minusDays(1) -> Texts.get(R.string.yesterday_at, hm(ms))
        else -> SimpleDateFormat("d MMM HH:mm", AppLanguage.locale).format(Date(ms))
    }
}

/** A line that opens a panel of its own. */
@Composable
internal fun Opens(panels: Panels, text: String, detail: String? = null, value: String? = null, modifier: Modifier = Modifier, selected: Boolean = false, icon: Sym? = null, panel: @Composable () -> Unit) {
    val me = remember { FocusRequester() }
    ChoiceRow(text, selected, { panels.show(me, panel) }, modifier.focusRequester(me), icon = icon?.vector(), detail = detail, value = value, opens = true)
}

/** Asks before something that cannot be undone: what it does, then the way out first. */
@Composable
internal fun SurePanel(title: String, about: String, yes: String, onDone: () -> Unit, onYes: () -> Unit) {
    val first = remember { FocusRequester() }
    SidePanel(title, onDone, first = first) {
        panelNote(about)
        item { ChoiceRow(stringResource(R.string.cancel), false, onDone, Modifier.focusRequester(first)) }
        item { ChoiceRow(yes, false, onYes) }
    }
}

/** Only something to read. */
@Composable
private fun TextPanel(title: String, onDone: () -> Unit, vararg text: String) {
    val first = remember { FocusRequester() }
    SidePanel(title, onDone, first = first) {
        text.forEach { panelNote(it) }
        item { ChoiceRow(stringResource(R.string.done), false, onDone, Modifier.padding(top = 6.dp).focusRequester(first)) }
    }
}

@Composable
private fun ContentSection(panels: Panels, moving: Moving, first: FocusRequester) {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    val content by c.prefs.content.collectAsState(null)
    val counts by c.prefs.countryCounts.collectAsState(emptyMap())
    val languageCounts by c.prefs.languageCounts.collectAsState(emptyMap())
    val hideScores by c.prefs.hideScores.collectAsState(false)
    fun save(new: ContentPrefs) { scope.launch { c.prefs.saveContent(new); c.contentChanged() } }
    val now = content ?: return
    Column(Modifier.padding(horizontal = 12.dp)) {
        LanguageChoices(now, languageCounts, panels, moving, first, ::save)
        Box(Modifier.padding(vertical = 18.dp).fillMaxWidth().height(1.dp).background(Ink.Line))
        CountryChoices(now, counts, panels, moving, ::save)
        Box(Modifier.padding(top = 18.dp, bottom = 10.dp).fillMaxWidth().height(1.dp).background(Ink.Line))
    }
    Box(Modifier.aside(moving)) {
        ChoiceRow(stringResource(R.string.scores_hide), false, { scope.launch { c.prefs.setHideScores(!hideScores) } }, detail = stringResource(R.string.scores_hide_hint), toggle = hideScores)
    }
}

@Composable
private fun PlaybackSection(panels: Panels, first: FocusRequester) {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    val sleepCheck by c.prefs.sleepCheck.collectAsState(true)
    val previews by c.prefs.previews.collectAsState(true to true)
    Group(stringResource(R.string.watching), first = true)
    ChoiceRow(stringResource(R.string.still_watching_setting), false, { scope.launch { c.prefs.setSleepCheck(!sleepCheck) } }, Modifier.focusRequester(first), detail = stringResource(R.string.still_watching_hint), toggle = sleepCheck)
    Opens(panels, stringResource(R.string.frame_rate), stringResource(R.string.frame_rate_hint)) {
        TextPanel(stringResource(R.string.frame_rate), { panels.close() }, stringResource(R.string.frame_rate_note))
    }

    Group(stringResource(R.string.previews))
    ChoiceRow(stringResource(R.string.previews_on), false, { scope.launch { c.prefs.setPreviews(!previews.first, previews.second) } }, toggle = previews.first)
    if (previews.first) ChoiceRow(stringResource(R.string.previews_sound), false, { scope.launch { c.prefs.setPreviews(true, !previews.second) } }, toggle = previews.second)

    Group(stringResource(R.string.os_section))
    val subs = c.onlineSubs
    if (!subs.available) { Text(stringResource(R.string.os_not_in_build), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted, modifier = Modifier.padding(horizontal = 12.dp)); return }
    val on by subs.on.collectAsState()
    val account by subs.account.collectAsState()
    ChoiceRow(stringResource(R.string.os_download), false, { subs.setOn(!on) }, detail = stringResource(R.string.os_download_hint), toggle = on)
    Opens(panels, stringResource(R.string.os_account), stringResource(R.string.os_account_short), account ?: stringResource(R.string.not_signed_in)) { SubtitlesAccount { panels.close() } }
}

/**
 * The viewer's own OpenSubtitles account. Without one, downloads count against the household's 5 a day; with a free
 * account, against its 20. Signing in works on the phone (scan the code) or with the remote.
 */
@Composable
private fun SubtitlesAccount(onDone: () -> Unit) {
    val subs = rememberContainer().onlineSubs
    val scope = rememberCoroutineScope()
    val account by subs.account.collectAsState()
    val first = remember { FocusRequester() }
    val title = stringResource(R.string.os_account)
    val signedIn = account
    if (signedIn != null) {
        var quota by remember { mutableStateOf<Quota?>(null) }
        LaunchedEffect(signedIn) { quota = subs.quota() }
        SidePanel(title, onDone, subtitle = signedIn, first = first) {
            panelNote(Texts.get(R.string.os_today) + ": " + (quota?.let { Texts.get(R.string.os_left, it.remaining, it.allowed) } ?: "…"))
            item { ChoiceRow(stringResource(R.string.os_sign_out), false, { onDone(); scope.launch { subs.signOut() } }, Modifier.focusRequester(first)) }
        }
        return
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
                SignIn.OK -> null
                SignIn.WRONG -> Texts.get(R.string.os_wrong)
                SignIn.FAILED -> Texts.get(R.string.os_failed)
            }
            busy = false
        }
    }
    val server = remember { SetupServer(SubtitlesForm { u, p -> user = u; pass = p; signIn(u, p) }) }
    DisposableEffect(Unit) { server.start(); onDispose { server.stop() } }
    val address = remember { server.address }
    SidePanel(title, onDone, first = first) {
        panelNote(Texts.get(R.string.os_account_hint))
        if (!subs.downloadsLeft()) panelNote(Texts.get(R.string.os_none_left_until, hm(subs.noneLeftUntil)))
        item { Field(user, { user = it }, stringResource(R.string.os_username), Modifier.padding(top = 6.dp).focusRequester(first)) }
        item { Field(pass, { pass = it }, stringResource(R.string.password), Modifier.padding(top = 4.dp), type = KeyboardType.Password, last = true, secret = true) }
        item { Pill(if (busy) stringResource(R.string.busy) else stringResource(R.string.os_sign_in), { signIn(user, pass) }, Modifier.padding(top = 6.dp), selected = true, primary = true) }
        status?.let { item { Text(it, style = MaterialTheme.typography.bodyMedium, color = Ink.AccentSoft, modifier = Modifier.padding(horizontal = 14.dp, vertical = 4.dp)) } }
        if (address != null) item {
            Row(Modifier.padding(start = 14.dp, top = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                val qr = remember(address) { qrBitmap(address) }
                Image(qr.asImageBitmap(), stringResource(R.string.qr_to, address), Modifier.size(110.dp).clip(RoundedCornerShape(12.dp)).background(Color.White).padding(8.dp), filterQuality = FilterQuality.None)
                Text(stringResource(R.string.os_scan), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
            }
        }
    }
}

@Composable
private fun SubscriptionSection(panels: Panels, first: FocusRequester) {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    val source by c.prefs.source.collectAsState(Source())
    val account by c.prefs.account.collectAsState(AccountState(null, 1, false, null))
    val subs by c.prefs.subscriptions.collectAsState(emptyList())
    val lastSync by c.prefs.lastSync.collectAsState(0L)
    val sync by c.sync.state.collectAsState()
    val report by c.prefs.syncReport.collectAsState(null)
    fun host(s: Source) = s.host.removePrefix("http://").removePrefix("https://")

    Group(stringResource(R.string.your_subscriptions), first = true)
    val until = account.expiresAt?.let { SimpleDateFormat("d MMMM yyyy", AppLanguage.locale).format(Date(it)) }?.let { if (account.trial) stringResource(R.string.trial_suffix, it) else it }
    ChoiceRow(host(source), true, {}, Modifier.focusRequester(first), detail = listOfNotNull(stringResource(R.string.sub_user, source.username), until?.let { stringResource(R.string.sub_until, it) },
        pluralStringResource(R.plurals.screens_at_once, account.maxConnections, account.maxConnections)).joinToString(" · "))
    account.problem?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Ink.AccentSoft, modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp)) }
    // More than one subscription (a second line, a backup): switch here. History and My List go along.
    for (sub in subs) if (sub.id != c.subscription) Opens(panels, host(sub.source), stringResource(R.string.sub_user, sub.source.username) + " · " + stringResource(R.string.sub_other)) {
        OtherSubscription(sub, host(sub.source), { panels.close() }, { scope.launch { c.switchTo(sub.id) } }) { panels.close(first); scope.launch { c.forget(sub.id) } }
    }
    ChoiceRow(stringResource(R.string.add_subscription), false, { c.adding.value = true }, icon = Sym.Add.vector())

    Group(stringResource(R.string.library))
    val running = sync as? SyncState.Running
    val last = when { running != null -> "${(running.progress * 100).toInt()}%"; lastSync > 0 -> stringResource(R.string.last_at, moment(lastSync)); else -> stringResource(R.string.not_updated) }
    ChoiceRow(stringResource(R.string.update_catalog), false, { c.refreshIfStale(force = true) }, value = last, valueMax = 220.dp,
        detail = running?.message ?: (sync as? SyncState.Failed)?.let { stringResource(R.string.failed_msg, it.message) } ?: stringResource(R.string.auto_updates))
    report?.let { found ->
        Opens(panels, stringResource(R.string.what_found), stringResource(R.string.what_found_hint)) { TextPanel(stringResource(R.string.what_found), { panels.close() }, found) }
    }

    Group(stringResource(R.string.devices_this))
    Opens(panels, stringResource(R.string.log_out), stringResource(R.string.asks_first)) {
        SurePanel(stringResource(R.string.log_out_sure), stringResource(R.string.log_out_keeps), stringResource(R.string.log_out), { panels.close() }) { scope.launch { c.logout() } }
    }
}

/** A subscription that is not the one in use: go over to it, or take it off this device. */
@Composable
private fun OtherSubscription(sub: Subscription, host: String, onDone: () -> Unit, onSwitch: () -> Unit, onForget: () -> Unit) {
    val first = remember { FocusRequester() }
    SidePanel(host, onDone, subtitle = stringResource(R.string.sub_user, sub.source.username), first = first) {
        item { ChoiceRow(stringResource(R.string.sub_switch), false, onSwitch, Modifier.focusRequester(first), icon = Sym.SwapHoriz.vector(), detail = stringResource(R.string.sub_switch_hint)) }
        item { ChoiceRow(stringResource(R.string.sub_forget), false, onForget, icon = Sym.Close.vector(), detail = stringResource(R.string.sub_forget_hint)) }
    }
}

@Composable
private fun AppSection(panels: Panels, first: FocusRequester) {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    Group(stringResource(R.string.this_app), first = true)
    // The app's own texts; what is watched has its own languages (ContentSection).
    Opens(panels, stringResource(R.string.app_language), stringResource(R.string.app_language_hint), AppLanguage.chosen?.let(AppLanguage.names::get) ?: stringResource(R.string.app_language_device), Modifier.focusRequester(first)) {
        val now = remember { FocusRequester() }
        SidePanel(stringResource(R.string.app_language), { panels.close() }, first = now) {
            (listOf<String?>(null) + AppLanguage.names.keys).forEach { code ->
                val on = code == AppLanguage.chosen
                item { ChoiceRow(code?.let(AppLanguage.names::get) ?: stringResource(R.string.app_language_device), on, { panels.close(); if (!on) scope.launch { c.setLanguage(code) } }, if (on) Modifier.focusRequester(now) else Modifier) }
            }
        }
    }
    if (c.updater.enabled) {
        val up by c.updater.state.collectAsState()
        val offer = up as? Updater.State.Available
        ChoiceRow(if (offer != null) stringResource(R.string.update_to, offer.versionName) else stringResource(R.string.check_updates), false,
            { scope.launch { if (offer != null) c.updater.install() else c.updater.check(force = true) } }, value = BuildConfig.VERSION_NAME,
            detail = when (val s = up) {
                is Updater.State.Checking -> stringResource(R.string.checking)
                is Updater.State.UpToDate -> stringResource(R.string.up_to_date)
                is Updater.State.Downloading -> stringResource(R.string.downloading_pct, (s.progress * 100).toInt())
                is Updater.State.Failed -> s.message
                else -> null
            })
    } else ChoiceRow(stringResource(R.string.version), false, {}, value = BuildConfig.VERSION_NAME)

    Group(stringResource(R.string.history))
    val profile by c.profiles.active.collectAsState()
    Opens(panels, stringResource(R.string.clear_history), stringResource(R.string.asks_first)) {
        SurePanel(stringResource(R.string.clear_sure, profile?.name.orEmpty()), stringResource(R.string.clear_what), stringResource(R.string.clear_history), { panels.close() }) { panels.close(); scope.launch { c.library.clearHistory() } }
    }

    Group(stringResource(R.string.about))
    Opens(panels, stringResource(R.string.credits)) {
        // The second is required by TMDB's API terms.
        TextPanel(stringResource(R.string.credits), { panels.close() }, stringResource(R.string.open_source), stringResource(R.string.tmdb_credit), stringResource(R.string.avatar_credit))
    }
}
