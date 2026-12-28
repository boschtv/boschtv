package nl.boschtv.tv.ui

import nl.boschtv.tv.ui.Texts
import androidx.compose.ui.res.stringResource
import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import nl.boschtv.tv.R
import nl.boschtv.tv.data.SyncState
import nl.boschtv.tv.data.household.HouseholdSetup
import nl.boschtv.tv.data.xtream.Source
import nl.boschtv.tv.setup.SetupServer

/**
 * First run: scan the QR code and paste the line on your phone, or type it here. With [add] it saves a
 * second subscription next to the one in use (from Settings); Back returns without adding one.
 */
@Composable
fun LoginScreen(add: Boolean = false) {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    var host by remember { mutableStateOf("") }
    var user by remember { mutableStateOf("") }
    var pass by remember { mutableStateOf("") }
    var status by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val first = remember { FocusRequester() }
    /** The provider took the login: now the viewer's language, before the catalog is loaded in it. */
    var accepted by remember { mutableStateOf<Source?>(null) }
    var languageChosen by remember { mutableStateOf(false) }
    /** Whether to go on with the profiles of the viewer's other devices: looked up while they choose the language. */
    var setup by remember { mutableStateOf<HouseholdSetup?>(null) }
    val leaving = setup
    DisposableEffect(leaving) { onDispose { leaving?.close() } }

    fun load(src: Source) {
        busy = true; status = Texts.get(R.string.logging_in)
        scope.launch {
            val result = c.sync.sync(src)
            if (result.isSuccess) { c.prefs.saveSource(src); c.refreshIfStale() }
            else { status = Texts.get(R.string.login_failed, result.exceptionOrNull()?.message ?: Texts.get(R.string.unknown_error)); accepted = null; languageChosen = false; setup = null }
            busy = false
        }
    }

    fun login(src: Source) {
        if (busy || accepted != null) return
        if (!src.isConfigured) { status = Texts.get(R.string.fill_in); return }
        busy = true; status = Texts.get(R.string.logging_in)
        scope.launch {
            if (add) {
                // Only checked here: its catalog is built after the app has switched to it.
                runCatching { c.addSubscription(src) }.onFailure { status = Texts.get(R.string.login_failed, it.message ?: Texts.get(R.string.unknown_error)) }
                busy = false
                return@launch
            }
            // A quick check of the login first; the long catalog load waits for the viewer's language,
            // because that decides which of the provider's listings it keeps.
            val account = runCatching { kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { c.client.account(src) } }
            val ok = account.getOrNull()
            busy = false
            if (ok != null && ok.active) { status = null; setup = HouseholdSetup(c.household, src, scope, asked = false).also { it.begin() }; accepted = src }
            else status = Texts.get(R.string.login_failed, ok?.message ?: account.exceptionOrNull()?.message ?: Texts.get(R.string.unknown_error))
        }
    }

    val server = remember { SetupServer { src -> host = src.host; user = src.username; pass = src.password; login(src) } }
    DisposableEffect(Unit) { server.start(); onDispose { server.stop() } }
    LaunchedEffect(Unit) { delay(200); runCatching { first.requestFocus() } }
    val sync by c.sync.state.collectAsState()
    androidx.activity.compose.BackHandler(add) { c.adding.value = false }

    val asking = accepted
    if (asking != null && !busy) {
        val sharing = setup
        if (!languageChosen) LanguageStep { languageChosen = true }
        else if (sharing != null) DevicesStep(sharing) {
            if (sharing.wasAsked) c.scope.launch { c.prefs.saveDevicesAsked() }
            load(asking)
        }
        return
    }

    Row(Modifier.fillMaxSize().background(Ink.Bg).padding(horizontal = 72.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(72.dp)) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Image(painterResource(R.drawable.ic_logo), "BoschTV", Modifier.size(52.dp))
                Text("  boschtv", style = MaterialTheme.typography.displayMedium, color = Ink.Text)
            }
            Text(stringResource(if (add) R.string.add_subscription_title else R.string.login_title), style = MaterialTheme.typography.titleLarge, color = Ink.Soft, modifier = Modifier.padding(bottom = 8.dp))
            Field(host, { host = it }, stringResource(R.string.server_hint), type = KeyboardType.Uri)
            Field(user, { user = it }, stringResource(R.string.username))
            Field(pass, { pass = it }, stringResource(R.string.password), type = KeyboardType.Password, last = true, secret = true)
            Pill(if (busy) stringResource(R.string.busy) else stringResource(R.string.log_in), { login(Source.of(host, user, pass)) }, Modifier.padding(top = 8.dp).focusRequester(first), primary = true, height = 40.dp)
            val running = sync as? SyncState.Running
            if (busy && running != null) {
                Text("${running.message} (${(running.progress * 100).toInt()}%)", style = MaterialTheme.typography.titleMedium, color = Ink.AccentSoft)
                Box(Modifier.fillMaxWidth().height(6.dp).clip(CircleShape).background(Ink.Line)) {
                    Box(Modifier.fillMaxWidth(running.progress.coerceIn(0.02f, 1f)).height(6.dp).background(Ink.Accent))
                }
                Text(stringResource(R.string.first_time), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
            } else status?.let { Text(it, style = MaterialTheme.typography.titleMedium, color = Ink.AccentSoft) }
        }
        val address = remember { server.address }
        if (address != null) Column(Modifier.width(300.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
            val qr = remember(address) { qrBitmap(address) }
            Image(qr.asImageBitmap(), stringResource(R.string.qr_to, address), Modifier.size(220.dp).clip(RoundedCornerShape(16.dp)).background(Color.White).padding(14.dp), filterQuality = FilterQuality.None)
            Text(stringResource(R.string.easier_phone), style = MaterialTheme.typography.titleLarge, color = Ink.Text)
            Text(stringResource(R.string.phone_paste, address),
                style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
        }
    }
}

/**
 * After the first login: the languages of films and series, and the countries of the TV channels. The first
 * language is that of the subtitles, not of the sound, which stays as the film was made; said plainly,
 * because someone who watches English films with Dutch subtitles would otherwise put "English" first. The
 * TV's own language and country are there to start with.
 */
@Composable
private fun LanguageStep(onDone: () -> Unit) {
    val c = rememberContainer()
    val scope = rememberCoroutineScope()
    val content by c.prefs.content.collectAsState(nl.boschtv.tv.core.ContentPrefs())
    val go = remember { FocusRequester() }
    LaunchedEffect(Unit) { c.prefs.startFromDeviceLanguage(); delay(200); runCatching { go.requestFocus() } }
    Column(Modifier.fillMaxSize().background(Ink.Bg).verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(horizontal = 72.dp, vertical = 48.dp), verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Image(painterResource(R.drawable.ic_logo), "BoschTV", Modifier.size(52.dp))
            Text("  boschtv", style = MaterialTheme.typography.displayMedium, color = Ink.Text)
        }
        Text(stringResource(R.string.your_language_title), style = MaterialTheme.typography.headlineMedium, color = Ink.Text)
        fun save(new: nl.boschtv.tv.core.ContentPrefs) { scope.launch { c.prefs.saveContent(new) } }
        Text(stringResource(R.string.languages_title), style = MaterialTheme.typography.titleLarge, color = Ink.Text, modifier = Modifier.padding(top = 4.dp))
        LanguageChoices(content, emptyMap(), ::save)
        Text(stringResource(R.string.languages_hint), style = MaterialTheme.typography.bodyMedium, color = Ink.Soft, modifier = Modifier.widthIn(max = 760.dp))
        Text(stringResource(R.string.your_language_example), style = MaterialTheme.typography.bodyMedium, color = Ink.AccentSoft, modifier = Modifier.widthIn(max = 760.dp))
        Text(stringResource(R.string.countries_title), style = MaterialTheme.typography.titleLarge, color = Ink.Text, modifier = Modifier.padding(top = 8.dp))
        CountryChoices(content, emptyMap(), ::save)
        Text(stringResource(R.string.countries_hint), style = MaterialTheme.typography.bodyMedium, color = Ink.Soft, modifier = Modifier.widthIn(max = 760.dp))
        Pill(stringResource(R.string.language_continue), onDone, Modifier.padding(top = 10.dp).focusRequester(go), primary = true, height = 40.dp)
        Text(stringResource(R.string.language_later), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
    }
}

@Composable
internal fun Field(value: String, onChange: (String) -> Unit, hint: String, modifier: Modifier = Modifier, type: KeyboardType = KeyboardType.Text, last: Boolean = false, secret: Boolean = false, onDone: (() -> Unit)? = null) {
    var focused by remember { mutableStateOf(false) }
    val fm = LocalFocusManager.current
    val shape = RoundedCornerShape(14.dp)
    BasicTextField(
        value = value, onValueChange = onChange, singleLine = true,
        textStyle = MaterialTheme.typography.titleLarge.copy(color = Ink.Text),
        cursorBrush = SolidColor(Ink.Accent),
        // A password shows as dots, also when it arrives from the phone: the TV is in view of the whole room.
        visualTransformation = if (secret) androidx.compose.ui.text.input.PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
        keyboardOptions = KeyboardOptions(keyboardType = type, imeAction = if (last) ImeAction.Done else ImeAction.Next, autoCorrectEnabled = false),
        keyboardActions = if (onDone != null) androidx.compose.foundation.text.KeyboardActions(onDone = { onDone() }) else androidx.compose.foundation.text.KeyboardActions.Default,
        modifier = modifier.fillMaxWidth().height(54.dp)
            .onFocusChanged { focused = it.isFocused }
            // Up/down must move between fields instead of getting stuck inside the text.
            .onPreviewKeyEvent { e ->
                if (e.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                when (e.key) { Key.DirectionDown -> { fm.moveFocus(FocusDirection.Down); true }; Key.DirectionUp -> { fm.moveFocus(FocusDirection.Up); true }; else -> false }
            }
            .background(Ink.Surface, shape).border(2.dp, if (focused) Ink.Text else Ink.Line, shape).padding(horizontal = 18.dp),
        decorationBox = { inner ->
            Box(contentAlignment = Alignment.CenterStart) {
                if (value.isEmpty()) Text(hint, style = MaterialTheme.typography.titleMedium, color = Ink.Muted)
                inner()
            }
        },
    )
}

internal fun qrBitmap(text: String): Bitmap {
    val m = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0)
    return Bitmap.createBitmap(m.width, m.height, Bitmap.Config.RGB_565).apply {
        for (x in 0 until m.width) for (y in 0 until m.height) setPixel(x, y, if (m[x, y]) 0xFF0A0A24.toInt() else 0xFFFFFFFF.toInt())
    }
}

/** A subscription whose catalog is being built for the first time: the same bar as at the first login. */
@Composable
fun CatalogProgress(running: SyncState.Running) {
    Column(Modifier.fillMaxSize().background(Ink.Bg).padding(horizontal = 240.dp), verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically)) {
        Text(stringResource(R.string.building_catalog), style = MaterialTheme.typography.headlineLarge, color = Ink.Text)
        Text("${running.message} (${(running.progress * 100).toInt()}%)", style = MaterialTheme.typography.titleMedium, color = Ink.AccentSoft)
        Box(Modifier.fillMaxWidth().height(6.dp).clip(CircleShape).background(Ink.Line)) {
            Box(Modifier.fillMaxWidth(running.progress.coerceIn(0.02f, 1f)).height(6.dp).background(Ink.Accent))
        }
        Text(stringResource(R.string.first_time), style = MaterialTheme.typography.bodyMedium, color = Ink.Muted)
    }
}
