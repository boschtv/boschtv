package nl.boschtv.tv.system

import nl.boschtv.tv.R
import nl.boschtv.tv.ui.Texts
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext
import nl.boschtv.tv.BuildConfig
import nl.boschtv.tv.core.asObj
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File

/**
 * Keeps sideloaded copies up to date. The app reads a small file next to the published APK:
 *
 *     { "versionCode": 4, "versionName": "2.2.0", "apk": "https://…/boschtv.apk", "notes": "…" }
 *
 * and, when it lists a higher versionCode, downloads that APK and hands it to Android's own package
 * installer, which asks for confirmation. On Android 12+, once a version was installed by the app itself,
 * later versions go in on their own, as with apps from the Play Store: [autoUpdate], only while the app is
 * not on screen, so it never restarts under you. Updates install over the existing app (same signing key),
 * so login, progress and lists stay. Off when the build has no update address.
 */
class Updater(private val app: Context, private val http: OkHttpClient) {

    sealed interface State {
        data object Idle : State
        data object Checking : State
        data object UpToDate : State
        /** [dm]: the APK's compilation profile for this Android version, when the release has one. */
        data class Available(val versionName: String, val notes: String?, val apk: String, val dm: String? = null) : State
        data class Downloading(val versionName: String, val progress: Float) : State
        data class Failed(val message: String) : State
    }

    private val _state = MutableStateFlow<State>(State.Idle)
    val state: StateFlow<State> = _state
    val enabled get() = BuildConfig.UPDATE_URL.isNotBlank()
    private var lastCheck = 0L
    private val installing = Mutex()

    /** Looks for a newer version; quiet unless one is found. At most once every few hours unless [force]. */
    suspend fun check(force: Boolean = false) = withContext(Dispatchers.IO) {
        if (!enabled) return@withContext
        val now = System.currentTimeMillis()
        if (!force && now - lastCheck < 3 * 3600_000L) return@withContext
        if (_state.value is State.Downloading) return@withContext
        lastCheck = now
        if (force) _state.value = State.Checking
        val result = runCatching {
            // Bypass caches: a stale copy would hide a fresh release.
            val req = Request.Builder().url(BuildConfig.UPDATE_URL).header("Cache-Control", "no-cache").build()
            http.newCall(req).execute().use { r ->
                if (!r.isSuccessful) error("HTTP ${r.code}")
                val o = com.squareup.moshi.JsonReader.of(r.body!!.source()).readJsonValue().asObj() ?: error("invalid update.json")
                val code = o.long("versionCode") ?: error("no versionCode")
                val apk = o.str("apk") ?: error("no apk")
                // "dm": {"28": url, "31": url}: the one for the highest Android version not above this TV's.
                val dm = o.obj("dm")?.let { m -> m.map.keys.mapNotNull { k -> k.toIntOrNull()?.takeIf { it <= Build.VERSION.SDK_INT }?.let { it to m.str(k) } }.maxByOrNull { it.first }?.second }
                if (code > BuildConfig.VERSION_CODE) State.Available(o.str("versionName") ?: "$code", o.str("notes"), apk, dm) else State.UpToDate
            }
        }
        _state.value = result.getOrElse { if (force) State.Failed(Texts.get(R.string.check_failed)) else State.Idle }
    }

    /**
     * Android installs our updates without asking: from Android 12, when this app installed the version
     * that is on the TV (a first copy from Downloader or a computer still asks once) and may install apps at
     * all ("Install unknown apps" in the TV's settings).
     */
    fun canUpdateSilently(): Boolean = Build.VERSION.SDK_INT >= 31 && runCatching {
        app.packageManager.canRequestPackageInstalls() &&
            app.packageManager.getInstallSourceInfo(app.packageName).installingPackageName == app.packageName
    }.getOrDefault(false)

    /**
     * The app left the screen, or the background job runs: a new version goes in now, if Android lets it
     * in without asking and the app is still not on screen. Otherwise it stays offered in the app as before.
     */
    suspend fun autoUpdate(onScreen: () -> Boolean) = withContext(Dispatchers.IO) {
        if (!enabled || !canUpdateSilently() || onScreen()) return@withContext
        if (closeLeftovers()) return@withContext   // one is going in right now
        check(force = true)
        if (_state.value !is State.Available || onScreen()) return@withContext
        install(auto = true, onScreen = onScreen)
    }

    /**
     * Closes installs of ours that never finished: the app was stopped while it wrote one, or Android waits
     * for an OK nobody is asked for. Android keeps those for days, also after a restart, and meanwhile Google
     * TV's home screen can show BoschTV as still installing and not open it on a normal press. One handed to
     * Android in the last minutes may still be going in: it is left alone unless [all], and the answer is true.
     */
    fun closeLeftovers(all: Boolean = false): Boolean {
        val installer = app.packageManager.packageInstaller
        var busy = false
        runCatching { installer.mySessions }.getOrDefault(emptyList()).forEach { s ->
            val recent = Build.VERSION.SDK_INT >= 30 && s.isCommitted && System.currentTimeMillis() - s.createdMillis < 10 * 60_000L
            // One from before the app was removed and installed again is not ours to close: Android refuses.
            if (all || !recent) runCatching { installer.abandonSession(s.sessionId) } else busy = true
        }
        return busy
    }

    /** Downloads the new version and opens Android's install confirmation (none for an [auto] update). One at a time. */
    suspend fun install(auto: Boolean = false, onScreen: () -> Boolean = { false }) {
        if (!installing.tryLock()) return
        try { download(auto, onScreen) } finally { installing.unlock() }
    }

    private suspend fun download(auto: Boolean, onScreen: () -> Boolean) = withContext(Dispatchers.IO) {
        val available = _state.value as? State.Available ?: return@withContext
        val file = File(app.cacheDir, "update/boschtv.apk").apply { parentFile?.mkdirs(); delete() }
        val ok = runCatching {
            http.newCall(Request.Builder().url(available.apk).build()).execute().use { r ->
                if (!r.isSuccessful) error("HTTP ${r.code}")
                val body = r.body!!
                val total = body.contentLength().takeIf { it > 0 } ?: 1L
                var done = 0L
                body.byteStream().use { input ->
                    file.outputStream().use { out ->
                        val buf = ByteArray(64 * 1024)
                        while (true) {
                            val n = input.read(buf)
                            if (n < 0) break
                            out.write(buf, 0, n)
                            done += n
                            _state.value = State.Downloading(available.versionName, (done.toFloat() / total).coerceIn(0f, 1f))
                        }
                    }
                }
            }
            // The compilation profile: with it Android compiles the new version as it installs it, so it is quick
            // from the first minute (without, it runs slowly until the TV compiles it some idle night). Small;
            // the update goes in without it when it cannot be had.
            val dm = available.dm?.let { url ->
                runCatching {
                    File(app.cacheDir, "update/boschtv.dm").apply { delete() }.also { f ->
                        http.newCall(Request.Builder().url(url).build()).execute().use { r -> if (!r.isSuccessful) error("HTTP ${r.code}"); f.outputStream().use { r.body!!.byteStream().copyTo(it) } }
                    }
                }.getOrNull()
            }
            // Opened while it downloaded: not now; the next time the app leaves the screen.
            if (auto && onScreen()) return@runCatching
            commit(file, dm, auto)
        }
        if (ok.isFailure) _state.value = State.Failed(Texts.get(R.string.download_failed))
        else _state.value = available   // stays offered until the new version is running
    }

    private fun commit(apk: File, dm: File?, auto: Boolean) {
        val installer = app.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(app.packageName)
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        closeLeftovers(all = true)
        val id = installer.createSession(params)
        try { write(installer, id, apk, dm, auto) } catch (e: Exception) {
            runCatching { installer.abandonSession(id) }
            throw e
        }
    }

    private fun write(installer: PackageInstaller, id: Int, apk: File, dm: File?, auto: Boolean) {
        installer.openSession(id).use { session ->
            apk.inputStream().use { input -> session.openWrite("boschtv.apk", 0, apk.length()).use { out -> input.copyTo(out); session.fsync(out) } }
            // Named as the APK, with .dm: Android reads it as that APK's dex metadata.
            dm?.inputStream()?.use { input -> session.openWrite("boschtv.dm", 0, dm.length()).use { out -> input.copyTo(out); session.fsync(out) } }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            val status = PendingIntent.getBroadcast(app, id, Intent(app, InstallResult::class.java).putExtra(EXTRA_AUTO, auto), flags)
            session.commit(status.intentSender)
        }
    }
}

private const val EXTRA_AUTO = "nl.boschtv.tv.auto"

/**
 * Android reports back here; when it needs the user's OK it hands us the confirmation screen to show.
 * Not for an update started in the background: no screen pops up over whatever is on the TV. That install
 * is closed (left open, the home screen can show the app as installing for days, see [Updater.closeLeftovers])
 * and the update stays offered in the app instead.
 */
class InstallResult : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, -1) != PackageInstaller.STATUS_PENDING_USER_ACTION) return
        if (intent.getBooleanExtra(EXTRA_AUTO, false)) {
            val id = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
            runCatching { context.packageManager.packageInstaller.abandonSession(id) }
            return
        }
        @Suppress("DEPRECATION")
        val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
        context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}
