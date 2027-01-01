package nl.boschtv.tv

import nl.boschtv.tv.ui.Sym
import nl.boschtv.tv.ui.vector

import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.res.stringResource
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.ui.focus.focusRequester
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.draw.clip
import androidx.compose.runtime.Composable
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.animation.core.tween
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.layout.height
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.core.Service
import nl.boschtv.tv.data.Card
import nl.boschtv.tv.data.SyncState
import nl.boschtv.tv.data.TitleQuery
import nl.boschtv.tv.data.db.KIND_MOVIE
import nl.boschtv.tv.data.db.KIND_SERIES
import nl.boschtv.tv.data.xtream.Source
import nl.boschtv.tv.player.Playback
import nl.boschtv.tv.ui.BoschTheme
import nl.boschtv.tv.ui.BrowseArgs
import nl.boschtv.tv.ui.BrowseScreen
import nl.boschtv.tv.ui.DetailScreen
import nl.boschtv.tv.ui.HomeScreen
import nl.boschtv.tv.ui.Ink
import nl.boschtv.tv.ui.LoginScreen
import nl.boschtv.tv.ui.Nav
import nl.boschtv.tv.ui.NavItem
import nl.boschtv.tv.ui.Pill
import nl.boschtv.tv.ui.SearchScreen
import nl.boschtv.tv.ui.SettingsScreen
import nl.boschtv.tv.ui.rememberContainer
import nl.boschtv.tv.ui.focusRing

class MainActivity : ComponentActivity() {
    override fun attachBaseContext(newBase: android.content.Context) = super.attachBaseContext(nl.boschtv.tv.ui.AppLanguage.wrap(newBase))

    private var deepLink by mutableStateOf<android.net.Uri?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        deepLink = link(intent)
        (application as App).container.refreshIfStale()
        setContent {
            BoschTheme {
                val look = nl.boschtv.tv.data.Look()
                // The one background under every screen. The window's own is dropped once this draws: otherwise the
                // whole screen is painted twice for every frame, a real cost for a TV's small graphics chip.
                Box(Modifier.fillMaxSize().background(Ink.Bg)) {
                    androidx.compose.runtime.CompositionLocalProvider(nl.boschtv.tv.ui.LocalLook provides look) { Root(deepLink) { deepLink = null } }
                }
            }
        }
        window.decorView.post { window.setBackgroundDrawable(null) }
    }

    // Lint wrongly flags the documented super.dispatchKeyEvent call as restricted (androidx.core marker).
    @android.annotation.SuppressLint("RestrictedApi")
    override fun dispatchKeyEvent(event: android.view.KeyEvent): Boolean =
        nl.boschtv.tv.player.BackGuard.skips(event) || super.dispatchKeyEvent(event)

    /** A replay fetched from here: the Live TV page's preview gives up its stream meanwhile. */
    private val replayHolder = object : nl.boschtv.tv.player.Replays.Holder {
        val session get() = (application as App).container.liveSession
        override fun hold() = session.hold()
        override fun release() = session.release()
        override fun forget() = session.forgetHold()
    }

    override fun onStart() {
        super.onStart()
        nl.boschtv.tv.data.Watching.opened()
        nl.boschtv.tv.player.Replays.holder = replayHolder
    }

    override fun onStop() {
        super.onStop()
        if (nl.boschtv.tv.player.Replays.holder === replayHolder) nl.boschtv.tv.player.Replays.holder = null
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        deepLink = link(intent)
    }

    /** A spoken search from the Assistant ("search for Dune on BoschTV") becomes boschtv://search?q=Dune. */
    private fun link(intent: Intent?): android.net.Uri? {
        val query = intent?.getStringExtra(android.app.SearchManager.QUERY)?.trim()
        if (intent?.action in setOf(Intent.ACTION_SEARCH, "com.google.android.gms.actions.SEARCH_ACTION") && !query.isNullOrEmpty())
            return android.net.Uri.Builder().scheme("boschtv").authority("search").appendQueryParameter("q", query).build()
        return intent?.data
    }
}

private enum class Tab(@androidx.annotation.StringRes val label: Int) { SEARCH(R.string.search), HOME(R.string.tab_home), MOVIES(R.string.tab_movies), SERIES(R.string.tab_series), MYLIST(R.string.tab_my_list), LIVE(R.string.tab_live), SETTINGS(R.string.settings) }

/** Screens stacked on top of the current tab. */
private const val LAYER_FADE_IN = 260
private const val LAYER_FADE_OUT = 180
private const val TAB_FADE = 180

private sealed interface Layer {
    /** [atEpisode]: opened under the player from "Continue watching", so Back lands on the episode being watched. */
    data class Detail(val key: String, val atEpisode: Boolean = false) : Layer
    data class Browse(val args: BrowseArgs) : Layer
    data class Programme(val ch: nl.boschtv.tv.data.LiveChannel, val airing: nl.boschtv.tv.data.db.Airing) : Layer
}

@Composable
private fun Root(deepLink: android.net.Uri?, onDeepLinkHandled: () -> Unit) {
    val c = rememberContainer()
    val source by c.prefs.source.collectAsState(initial = null)
    val src = source ?: return Box(Modifier.fillMaxSize().background(Ink.Bg))
    if (!src.isConfigured) { LoginScreen(); return }
    val adding by c.adding.collectAsState()
    if (adding) { LoginScreen(add = true); return }
    // A subscription without a catalog yet (just added): show the catalog being built instead of empty pages.
    val syncing by c.sync.state.collectAsState()
    val version by c.sync.version.collectAsState()
    var empty by remember { mutableStateOf(false) }
    LaunchedEffect(version) { empty = c.catalog.isEmpty() }
    (syncing as? nl.boschtv.tv.data.SyncState.Running)?.let { if (empty) { nl.boschtv.tv.ui.CatalogProgress(it); return } }

    val profiles by c.profiles.all.collectAsState()
    val active by c.profiles.active.collectAsState()
    val list = profiles
    val me = active ?: return Box(Modifier.fillMaxSize().background(Ink.Bg))
    if (list == null) return Box(Modifier.fillMaxSize().background(Ink.Bg))
    // The app opens for whoever watched last; someone else switches with the picture in the top bar.
    var switching by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxSize()) {
        // Another profile (or one turned into a child's profile): start fresh on its home page, with its own rows.
        androidx.compose.runtime.key(me.id, me.kids) { Main(deepLink, onDeepLinkHandled, me, covered = switching) { switching = true } }
        if (switching) nl.boschtv.tv.ui.ProfilesScreen(onClose = { switching = false }) { switching = false }
    }
}

@Composable
private fun Main(deepLink: android.net.Uri?, onDeepLinkHandled: () -> Unit, profile: nl.boschtv.tv.data.db.ProfileEntity, covered: Boolean, onProfiles: () -> Unit) {
    val c = rememberContainer()
    val ctx = LocalContext.current
    val kids = profile.kids
    // The app opens where it was left: on Home, or on Live TV for those who mostly watch live.
    var tab by remember { mutableStateOf(if (kotlinx.coroutines.runBlocking { c.prefs.startOnLive() }) Tab.LIVE else Tab.HOME) }
    LaunchedEffect(tab) { c.prefs.saveStartOnLive(tab == Tab.LIVE) }
    val layers = remember { mutableStateListOf<Layer>() }
    /** Words to search for that came from outside the app (the Assistant), filled into the search screen. */
    var searchFor by remember { mutableStateOf<String?>(null) }
    // boschtv://play?key=… (a tile on the Google TV home screen) resumes straight into the player;
    // boschtv://live and boschtv://search open those screens, e.g. from a launcher shortcut.
    LaunchedEffect(deepLink) {
        val link = deepLink ?: return@LaunchedEffect
        when (link.host) {
            "play" -> link.getQueryParameter("key")?.let { Playback.title(ctx, it) }
            "live" -> { layers.clear(); tab = Tab.LIVE }
            "search" -> { searchFor = link.getQueryParameter("q"); layers.clear(); tab = Tab.SEARCH }
        }
        onDeepLinkHandled()
    }
    // The streaming service the whole app is limited to; null is everything. Chosen from the logo.
    var scope by remember { mutableStateOf<Service?>(null) }
    var picker by remember { mutableStateOf(false) }
    // Every notification in one panel (the bell in the menu bar): what is on, and what came in.
    var notices by remember { mutableStateOf(false) }
    // A newer version offered by the updater: asked once per version per launch.
    val update by c.updater.state.collectAsState()
    // The update window only opens right after the app is opened, before anything has been started;
    // later it would interrupt. Otherwise a dot on the settings icon is enough. "Later" lasts a day.
    var skipped by remember { mutableStateOf<String?>(null) }
    val snoozed by c.prefs.snoozedUpdate.collectAsState(initial = null)
    var promptAllowed by remember { mutableStateOf(true) }
    LaunchedEffect(Unit) { delay(45_000); promptAllowed = false }
    val offered = (update as? nl.boschtv.tv.system.Updater.State.Available)?.versionName
    LaunchedEffect(layers.size, tab) { if (layers.isNotEmpty() || tab != Tab.HOME) promptAllowed = false }
    val updating = update is nl.boschtv.tv.system.Updater.State.Downloading ||
        (offered != null && promptAllowed && offered != skipped && offered != snoozed)
    val later = { offered?.let { v -> skipped = v; c.scope.launch { c.prefs.snoozeUpdate(v) } }; Unit }
    val devices = nl.boschtv.tv.ui.rememberDevicesWindow(
        quiet = layers.isEmpty() && tab != Tab.SETTINGS && !picker && !notices && !updating && !covered && !profile.kids, fresh = promptAllowed,
    )
    /** A window the app opened by itself has the remote. */
    val asking = updating || devices != null
    val content = remember { FocusRequester() }
    val nav = remember {
        Nav(
            openTitle = { key ->
                val series = nl.boschtv.tv.data.SeriesList.idOf(key)
                layers += if (series != null) Layer.Browse(BrowseArgs("", TitleQuery(), series = series)) else Layer.Detail(key)
            },
            // "Continue watching" plays right away, with the title's page underneath: Back from the player lands there.
            resumeTitle = { layers += Layer.Detail(it, atEpisode = true); Playback.title(ctx, it) },
            openBrowse = { layers += Layer.Browse(it) },
            openService = { scope = it; tab = Tab.HOME; layers.clear() },
            openLive = { Playback.live(ctx, it) },
            openProgramme = { ch, a -> layers += Layer.Programme(ch, a) },
        )
    }
    // A page that is closed fades out first (see the layers below), then goes.
    var leaving by remember { mutableStateOf<Layer?>(null) }
    LaunchedEffect(leaving) {
        val l = leaving ?: return@LaunchedEffect
        delay(LAYER_FADE_OUT.toLong())
        if (layers.lastOrNull() === l) layers.removeAt(layers.lastIndex)
        leaving = null
    }
    // Back with nothing left to go back to would close the app, which happens by accident after a few
    // Backs in a row. The first one only says so; a second one within a few seconds really closes it.
    // Declared before the other Back handlers, so it is the last to get a turn.
    var closing by remember { mutableStateOf(false) }
    LaunchedEffect(closing) { if (closing) { delay(3000); closing = false } }
    BackHandler(!covered) { if (closing) (ctx as? android.app.Activity)?.finish() else closing = true }
    BackHandler(!covered && !notices && (asking || picker || layers.isNotEmpty() || tab != Tab.HOME || scope != null)) {
        when {
            updating -> later()
            devices != null -> c.devicesWindows.close()
            picker -> picker = false
            layers.isNotEmpty() -> if (leaving == null) leaving = layers.last()
            tab != Tab.HOME -> tab = Tab.HOME
            else -> scope = null   // Back on a service's home page returns to everything
        }
    }
    LaunchedEffect(picker, notices, covered, asking) { if (!picker && !notices && !covered && !asking && layers.isEmpty()) { delay(60); runCatching { content.requestFocus() } } }
    // Coming back from a detail page lands on the tile you left from.
    // Already while that page fades out: gone with the remote still on it, Android puts the remote somewhere itself.
    val depth = layers.size
    val bare = layers.none { it !== leaving }
    LaunchedEffect(bare) { if (bare) runCatching { content.requestFocus() } }
    // Only when it is not on the page yet: asked for again, the remote goes to the first tile of a short row.
    val onPage = remember { booleanArrayOf(false) }
    LaunchedEffect(depth) { if (depth == 0) { delay(60); if (!onPage[0]) runCatching { content.requestFocus() } } }
    // Returning from the player or live TV: put the remote back where it was.
    androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_RESUME) {
        if (layers.isEmpty() && !covered && !asking && !onPage[0]) runCatching { content.requestFocus() }
    }

    // Down in the rows of a home page the menu bar steps aside (see HomeScreen); any other page shows it.
    var barHidden by remember { mutableStateOf(false) }
    LaunchedEffect(tab) { barHidden = false }
    // A held arrow button repeats far faster than a list can show; steps beyond a steady pace are dropped, so
    // the list moves tile by tile, quicker than pressing yourself, instead of racing past in a blur.
    var lastStep by remember { mutableStateOf(0L) }
    Box(Modifier.fillMaxSize().onPreviewKeyEvent { e ->
        val k = e.nativeKeyEvent
        // A reminder in the corner: OK watches it, Back puts it away.
        val free = !picker && !notices && !asking && nl.boschtv.tv.ui.AlertPanel.shown.value == null
        if (free && nl.boschtv.tv.ui.reminderKey(c, k) { ch -> Playback.live(ctx, ch.main.id) }) return@onPreviewKeyEvent true
        if (free && nl.boschtv.tv.ui.alertKey(ctx, k)) return@onPreviewKeyEvent true
        // While an arrow is held, each step slides quicker (see PivotSpec); a press or a release ends that.
        nl.boschtv.tv.ui.Holding.active = k.action == android.view.KeyEvent.ACTION_DOWN && k.repeatCount > 0
        if (k.action != android.view.KeyEvent.ACTION_DOWN || k.repeatCount == 0) return@onPreviewKeyEvent false
        val gap = when (k.keyCode) {
            android.view.KeyEvent.KEYCODE_DPAD_LEFT, android.view.KeyEvent.KEYCODE_DPAD_RIGHT -> nl.boschtv.tv.ui.HOLD_STEP_MS
            android.view.KeyEvent.KEYCODE_DPAD_UP, android.view.KeyEvent.KEYCODE_DPAD_DOWN -> nl.boschtv.tv.ui.HOLD_ROW_MS
            else -> return@onPreviewKeyEvent false
        }
        if (k.eventTime - lastStep < gap) true else { lastStep = k.eventTime; false }
    }) {
        // The tab stays composed underneath so its scroll position and focus survive. Once a page has fully
        // come in over it, it is no longer drawn: a whole screen of pictures, fades (and a playing preview)
        // painted every frame under a page that hides it, on a TV's small graphics chip.
        val front = bare && !picker && !notices && !asking && !covered
        // The pages that have finished coming in (and are not going): everything under them is hidden.
        val opaque = remember { mutableStateListOf<Layer>() }
        fun hiddenBelow(i: Int) = opaque.any { o -> layers.indexOf(o) > i }
        Box(Modifier.fillMaxSize().graphicsLayer { alpha = if (hiddenBelow(-1)) 0f else 1f }.onFocusChanged { onPage[0] = it.hasFocus }.gate(front)) {
            // Another tab comes in with a short fade, like a page opening, instead of a hard cut.
            androidx.compose.runtime.key(tab) {
            val seen = remember { androidx.compose.animation.core.Animatable(0f) }
            LaunchedEffect(Unit) { seen.animateTo(1f, tween(TAB_FADE)) }
            Box(Modifier.fillMaxSize().graphicsLayer { alpha = seen.value }) {
            when (tab) {
                // A child's profile sees only children's titles; nobody else gets a separate Kids tab.
                Tab.HOME -> HomeScreen(null, scope, nav, content, kids = kids, active = front, onDeep = { barHidden = it })
                Tab.MOVIES -> HomeScreen(KIND_MOVIE, scope, nav, content, kids = kids, active = front, onDeep = { barHidden = it })
                Tab.SERIES -> HomeScreen(KIND_SERIES, scope, nav, content, kids = kids, active = front, onDeep = { barHidden = it })
                Tab.MYLIST -> MyList(nav, content)
                Tab.SEARCH -> SearchScreen(nav, content, scope, kids = kids, initial = searchFor, onDeep = { barHidden = it })
                Tab.SETTINGS -> SettingsScreen(nav, content, onDeep = { barHidden = it })
                Tab.LIVE -> nl.boschtv.tv.ui.LiveTvScreen(content, active = front, onDeep = { barHidden = it })
            }
            } }
            androidx.compose.animation.AnimatedVisibility(!barHidden, enter = androidx.compose.animation.fadeIn(), exit = androidx.compose.animation.fadeOut()) {
                Box { TopBar(tab, scope, profile, enabled = front, updateWaiting = offered != null, onScope = { picker = true }, onProfile = onProfiles, onNotices = { notices = true }) { t -> tab = t } }
            }
        }
        // The page in front: on Back the one underneath is in front at once, while the closed one fades out.
        val topAt = layers.indexOfLast { it !== leaving }
        layers.forEachIndexed { i, layer ->
            val top = i == topAt && !picker && !notices && !asking && !covered
            // A page fades in over the one underneath, and out again on Back. The big picture sits at the same
            // spot on both, so it seems to stay while the rest changes around it.
            val shown = remember(layer) { androidx.compose.animation.core.Animatable(0f) }
            LaunchedEffect(layer, leaving === layer) {
                if (leaving === layer) opaque.remove(layer)
                shown.animateTo(if (leaving === layer) 0f else 1f, tween(if (leaving === layer) LAYER_FADE_OUT else LAYER_FADE_IN))
                // A title's page paints itself once its title is read: a moment more before the page under it goes.
                if (leaving !== layer) { delay(300); if (layer !in opaque) opaque.add(layer) }
            }
            androidx.compose.runtime.DisposableEffect(layer) { onDispose { opaque.remove(layer) } }
            val own = remember(layer) { FocusRequester() }
            // The tile that opened the page over this one (an actor, a film in "More like this"), set by the page.
            val back = remember(layer) { FocusRequester() }
            // Back from a page opened over this one: the remote comes back here, to the tile that opened it. Left
            // alone, it stayed on the page that went and was lost with it: no key but Back did anything any more.
            var under by remember(layer) { mutableStateOf(false) }
            var holds by remember(layer) { mutableStateOf(false) }
            LaunchedEffect(layer, top) {
                if (!top) { under = true; return@LaunchedEffect }
                if (!under) return@LaunchedEffect
                under = false
                if (!holds && !runCatching { back.requestFocus() }.getOrDefault(false)) runCatching { own.requestFocus() }
            }
            // A title's page paints its own background, in the colour of its picture; a grid page gets the usual one.
            Box(Modifier.fillMaxSize().graphicsLayer { alpha = if (hiddenBelow(i)) 0f else shown.value }.then(if (layer is Layer.Browse) Modifier.background(Ink.Bg) else Modifier)
                .onFocusChanged { holds = it.hasFocus }.gate(top)) {
                when (layer) {
                    is Layer.Detail -> DetailScreen(layer.key, nav, own, back, atEpisode = layer.atEpisode)
                    is Layer.Browse -> if (layer.args.person != null) PersonTitles(layer.args, nav, own, back) else if (layer.args.series != null) nl.boschtv.tv.ui.FilmSeriesScreen(layer.args.series, nav, own, back, active = top)
                        else if (layer.args.calendar) nl.boschtv.tv.ui.EpisodeCalendarScreen(nav, own, back) else BrowseScreen(layer.args, nav, own, back = back)
                    is Layer.Programme -> nl.boschtv.tv.ui.ProgrammePage(layer.ch, layer.airing, onDone = { if (leaving == null) leaving = layer },
                        onWatch = { och -> Playback.live(ctx, och.main.id) }, onReplay = { och, oa -> Playback.liveReplay(ctx, och.main.id, oa.start) })
                }
            }
        }
        nl.boschtv.tv.ui.CardMenuHost(nav)
        nl.boschtv.tv.ui.EpisodePanelHost()
        nl.boschtv.tv.ui.AlertPanelHost()
        nl.boschtv.tv.ui.ReminderCard()
        nl.boschtv.tv.ui.AlertToast()
        nl.boschtv.tv.ui.ReplayCard()
        if (notices) nl.boschtv.tv.ui.NotificationsPanel(onDone = { notices = false }, onOpen = { n, ch -> nl.boschtv.tv.ui.openNotice(ctx, n.event, n.moment, ch) })
        if (picker) ScopePicker(scope) { picked -> scope = picked; tab = Tab.HOME; picker = false }
        if (updating) UpdatePrompt(update, onLater = later)
        else devices?.let { nl.boschtv.tv.ui.DevicesPrompt(it) }
        SyncBadge(Modifier.align(Alignment.BottomEnd))
        androidx.compose.animation.AnimatedVisibility(closing, enter = androidx.compose.animation.fadeIn(), exit = androidx.compose.animation.fadeOut(),
            modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 36.dp)) {
            Text(stringResource(R.string.back_again), style = MaterialTheme.typography.titleMedium, color = Ink.Text,
                modifier = Modifier.background(Ink.SurfaceHi.copy(alpha = 0.96f), nl.boschtv.tv.ui.Shape).padding(horizontal = 18.dp, vertical = 10.dp))
        }
    }
}

/** A region the remote may only move into while it is the one in front. Never focusable itself. */
private fun Modifier.gate(open: Boolean): Modifier =
    focusProperties { enter = { if (open) FocusRequester.Default else FocusRequester.Cancel } }.focusGroup()

@Composable
private fun TopBar(selected: Tab, scope: Service?, profile: nl.boschtv.tv.data.db.ProfileEntity, enabled: Boolean, updateWaiting: Boolean, onScope: () -> Unit, onProfile: () -> Unit, onNotices: () -> Unit, onSelect: (Tab) -> Unit) {
    val current = remember { FocusRequester() }
    fun at(t: Tab) = if (selected == t) Modifier.focusRequester(current) else Modifier
    // A soft shade behind the bar keeps it readable over bright artwork. Neutral, not blue: the page
    // underneath takes on the colour of its picture.
    Box(Modifier.fillMaxWidth().height(104.dp).background(Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.6f), Color.Black.copy(alpha = 0.3f), Color.Transparent))))
    Row(
        Modifier.fillMaxWidth().padding(start = 48.dp, end = 48.dp, top = 20.dp)
            // Coming up from the page: land on the page's own menu item, not on whatever sits above the tile.
            .focusProperties { enter = { if (enabled) current else FocusRequester.Cancel } }.focusGroup(),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        // The bar goes round: left from the first item lands on the last, right from the last on the first.
        val firstItem = remember { FocusRequester() }
        val lastItem = remember { FocusRequester() }
        ScopeButton(scope, onScope, Modifier.focusRequester(firstItem).focusProperties { left = lastItem })
        Spacer(Modifier.width(8.dp))
        NavItem("", selected == Tab.SEARCH, Sym.Search, stringResource(R.string.search), at(Tab.SEARCH)) { onSelect(Tab.SEARCH) }
        for (t in listOf(Tab.HOME, Tab.MOVIES, Tab.SERIES, Tab.MYLIST)) {
            NavItem(stringResource(t.label), selected == t, modifier = at(t)) { onSelect(t) }
        }
        Spacer(Modifier.weight(1f))
        // Live TV is a different mode, so it sits apart on the right, but it is an ordinary item.
        NavItem(stringResource(Tab.LIVE.label), selected == Tab.LIVE, Sym.LiveTv, modifier = at(Tab.LIVE)) { onSelect(Tab.LIVE) }
        // Notifications: what is switched on and what came in, in one panel. A dot while something is new.
        val unseen by rememberContainer().notices.unseen.collectAsState()
        NavItem("", false, Sym.Notifications, stringResource(R.string.notifications), dot = unseen > 0) { onNotices() }
        // A new version waiting: a small dot on the settings icon, nothing that interrupts.
        Box {
            NavItem("", selected == Tab.SETTINGS, Sym.Settings, stringResource(R.string.settings), at(Tab.SETTINGS)) { onSelect(Tab.SETTINGS) }
            if (updateWaiting) Box(Modifier.align(Alignment.TopEnd).padding(top = 4.dp, end = 4.dp).size(9.dp).background(Ink.Accent, CircleShape))
        }
        ProfileButton(profile, onProfile, Modifier.focusRequester(lastItem).focusProperties { right = firstItem })
    }
}

/** Who is watching, at the end of the bar; opens "Who's watching?" to switch. */
@Composable
private fun ProfileButton(profile: nl.boschtv.tv.data.db.ProfileEntity, onClick: () -> Unit, modifier: Modifier = Modifier) {
    nl.boschtv.tv.ui.Tile(onClick, Modifier.padding(start = 6.dp).then(modifier).size(40.dp).focusRing(true, 12.dp), shape = androidx.compose.foundation.shape.RoundedCornerShape(12.dp),
        scale = 1f, ring = false, color = Color.Transparent, focusedColor = Color.Transparent) {
        val label = "${profile.name}, ${stringResource(R.string.switch_profile)}"
        nl.boschtv.tv.ui.Avatar(profile.avatar, profile.color, 40.dp,
            Modifier.semantics { contentDescription = label }, name = profile.name)
    }
}

/** "A new version is here": download and hand over to Android's installer, or later. */
@Composable
private fun UpdatePrompt(state: nl.boschtv.tv.system.Updater.State, onLater: () -> Unit) {
    val c = rememberContainer()
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val first = remember { FocusRequester() }
    LaunchedEffect(Unit) { delay(80); runCatching { first.requestFocus() } }
    // Coming back from Android's install screen (or its permission setting): the button needs the remote again.
    androidx.lifecycle.compose.LifecycleEventEffect(androidx.lifecycle.Lifecycle.Event.ON_RESUME) { runCatching { first.requestFocus() } }
    Box(Modifier.fillMaxSize().background(Ink.Bg.copy(alpha = 0.8f)), contentAlignment = Alignment.Center) {
        nl.boschtv.tv.ui.MiddleWindow(460.dp) {
            @Composable fun Logo() = Image(painterResource(R.drawable.ic_logo), null, Modifier.size(46.dp))
            when (state) {
                is nl.boschtv.tv.system.Updater.State.Downloading -> {
                    nl.boschtv.tv.ui.WindowHeader(stringResource(R.string.update_downloading, state.versionName), stringResource(R.string.update_then_android)) { Logo() }
                    Box(Modifier.padding(top = 20.dp).fillMaxWidth().height(6.dp).background(Color.White.copy(alpha = 0.16f), nl.boschtv.tv.ui.PillShape)) {
                        Box(Modifier.fillMaxWidth(state.progress).height(6.dp).background(Ink.Accent, nl.boschtv.tv.ui.PillShape))
                    }
                }
                is nl.boschtv.tv.system.Updater.State.Available -> {
                    nl.boschtv.tv.ui.WindowHeader(stringResource(R.string.update_available, state.versionName), stringResource(R.string.update_keeps)) { Logo() }
                    val news = androidx.compose.runtime.remember(state.notes) { nl.boschtv.tv.ui.noteLines(state.notes.orEmpty()).take(4) }
                    if (news.isNotEmpty()) Column(Modifier.padding(top = 18.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                        for (n in news) Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            androidx.tv.material3.Icon(Sym.Check.vector(), null, Modifier.size(16.dp), tint = Ink.AccentSoft)
                            Text(n, style = nl.boschtv.tv.ui.small(12), color = Ink.Text, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                        }
                    }
                    Row(Modifier.fillMaxWidth().padding(top = 22.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        nl.boschtv.tv.ui.WindowButton(stringResource(R.string.update_now), { scope.launch { c.updater.install() } }, Modifier.weight(1f).focusRequester(first), primary = true)
                        nl.boschtv.tv.ui.WindowButton(stringResource(R.string.later), onLater, Modifier.weight(1f))
                    }
                }
                else -> Unit
            }
        }
    }
}

/** The logo doubles as the switch between everything and one streaming service. */
@Composable
private fun ScopeButton(scope: Service?, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val logo = nl.boschtv.tv.ui.serviceLogo(scope, "w92")
    androidx.tv.material3.Surface(
        onClick = onClick,
        modifier = modifier.height(48.dp),
        shape = androidx.tv.material3.ClickableSurfaceDefaults.shape(androidx.compose.foundation.shape.RoundedCornerShape(16.dp)),
        scale = androidx.tv.material3.ClickableSurfaceDefaults.scale(focusedScale = 1.05f),
        colors = androidx.tv.material3.ClickableSurfaceDefaults.colors(
            containerColor = Color.Transparent, focusedContainerColor = Ink.Text, pressedContainerColor = Ink.Text,
            contentColor = Ink.Text, focusedContentColor = Ink.Bg,
        ),
    ) {
        Row(Modifier.height(48.dp).padding(start = 6.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (logo != null) coil.compose.AsyncImage(logo, scope?.label,
                contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                modifier = Modifier.size(36.dp).clip(androidx.compose.foundation.shape.RoundedCornerShape(10.dp)))
            else Image(painterResource(R.drawable.ic_logo), "BoschTV", Modifier.size(36.dp))
            androidx.tv.material3.Icon(Sym.ExpandMore.vector(), stringResource(R.string.choose_service), Modifier.padding(start = 4.dp).size(18.dp))
        }
    }
}

/** Opened from the logo: everything, or one streaming service. Back closes it without changing anything. */
@Composable
private fun ScopePicker(current: Service?, onPick: (Service?) -> Unit) {
    val c = rememberContainer()
    val services by androidx.compose.runtime.produceState(emptyList<Service>()) { value = c.catalog.services() }
    val start = remember { FocusRequester() }
    LaunchedEffect(services.size) { delay(80); runCatching { start.requestFocus() } }
    Box(Modifier.fillMaxSize().background(Ink.Bg.copy(alpha = 0.78f))) {
        Column(
            Modifier.padding(start = 40.dp, top = 76.dp).width(668.dp)
                .background(Ink.Surface, androidx.compose.foundation.shape.RoundedCornerShape(24.dp)).padding(20.dp),
        ) {
            Text(stringResource(R.string.what_to_watch), style = MaterialTheme.typography.titleLarge, color = Ink.Text, modifier = Modifier.padding(start = 4.dp, bottom = 12.dp))
            androidx.compose.foundation.lazy.grid.LazyVerticalGrid(
                columns = androidx.compose.foundation.lazy.grid.GridCells.Fixed(6),
                contentPadding = androidx.compose.foundation.layout.PaddingValues(6.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                item {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        nl.boschtv.tv.ui.Tile({ onPick(null) }, (if (current == null) Modifier.focusRequester(start) else Modifier).size(88.dp).focusRing(true, 23.dp),
                            shape = androidx.compose.foundation.shape.RoundedCornerShape(23.dp), scale = 1f, ring = false, color = Ink.Accent, focusedColor = Ink.Accent) {
                            Image(painterResource(R.drawable.ic_logo), stringResource(R.string.everything), Modifier.fillMaxSize())
                        }
                        Text(stringResource(R.string.everything), style = MaterialTheme.typography.labelMedium, color = if (current == null) Ink.Text else Ink.Muted, maxLines = 1, modifier = Modifier.padding(top = 6.dp))
                    }
                }
                items(services.size) { i ->
                    val s = services[i]
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        nl.boschtv.tv.ui.ServiceCard(s, { onPick(s) }, modifier = (if (current == s) Modifier.focusRequester(start) else Modifier).size(88.dp))
                        Text(s.label, style = MaterialTheme.typography.labelMedium, color = if (current == s) Ink.Text else Ink.Muted, maxLines = 1,
                            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis, modifier = Modifier.padding(top = 6.dp))
                    }
                }
            }
        }
    }
}

/** What is in the catalog with one actor, opened from the cast on a title's page. */
@Composable
private fun PersonTitles(args: BrowseArgs, nav: Nav, focus: FocusRequester, back: FocusRequester) {
    val c = rememberContainer()
    var cards by remember(args) { mutableStateOf<List<Card>?>(null) }
    LaunchedEffect(args) {
        val keys = runCatching { c.trends.personTitles(args.person ?: 0) }.getOrDefault(emptyList())
        val found = c.catalog.byKeys(keys)
        cards = keys.mapNotNull { found[it] }
    }
    cards?.let { BrowseScreen(args, nav, focus, fixed = it, back = back) }
}

@Composable
private fun MyList(nav: Nav, focus: FocusRequester) {
    val c = rememberContainer()
    val version by c.library.version.collectAsState()
    var cards by remember { mutableStateOf<List<Card>?>(null) }
    LaunchedEffect(version) { cards = c.library.myList() }
    cards?.let { BrowseScreen(BrowseArgs(stringResource(R.string.tab_my_list), TitleQuery()), nav, focus, fixed = it) }
}

/**
 * Small note while an update asked for in Settings runs. Background updates show nothing: they also run
 * while the TV is off, and Settings shows when the catalog was last updated.
 */
@Composable
private fun SyncBadge(modifier: Modifier) {
    val c = rememberContainer()
    val state by c.sync.state.collectAsState()
    val s = (state as? SyncState.Running)?.takeIf { it.shown } ?: return
    Text(stringResource(R.string.catalog_updating, (s.progress * 100).toInt()), style = MaterialTheme.typography.labelLarge, color = Ink.Soft,
        modifier = modifier.padding(20.dp).background(Ink.Surface.copy(alpha = 0.9f), nl.boschtv.tv.ui.PillShape).padding(horizontal = 14.dp, vertical = 8.dp))
}
