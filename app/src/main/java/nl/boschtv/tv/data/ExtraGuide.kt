package nl.boschtv.tv.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import nl.boschtv.tv.core.ContentPrefs
import nl.boschtv.tv.core.Lang
import nl.boschtv.tv.core.Language
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File

/**
 * The free TV guide per country from epgshare01: three to four days ahead, with what each programme is
 * (comedy, football, kids), a picture, episode titles and the teams of a match. Most providers' own
 * guides give a day or two of titles and descriptions only. Laid over the provider's guide for the
 * channels it knows; the provider's stays for the rest, and for these when the file can't be had.
 *
 * A community service, not an official one: it may change or stop. Nothing breaks when it does.
 */
class ExtraGuide(private val http: OkHttpClient, private val dir: File) {
    /** One country's file and the language group of our channel list it is for. */
    data class Country(val code: String, val lang: Lang) {
        val url get() = "$BASE/epg_ripper_$code.xml.gz"
    }

    /** The files for this viewer: the home country, Flanders for a Dutch viewer with Flemish channels, the UK with English ones. */
    fun files(content: ContentPrefs): List<Country> = buildList {
        homeFile(content.home)?.let { add(Country(it, Lang.HOME)) }
        if (content.home == Language.DUTCH && content.belgian) add(Country("BE2", Lang.REGIONAL))
        if (content.home == Language.FLEMISH) add(Country("NL1", Lang.REGIONAL))
        if (content.englishLive && content.home != Language.ENGLISH) add(Country("UK1", Lang.EN))
    }

    private fun homeFile(home: Language): String? = when (home) {
        Language.DUTCH -> "NL1"
        Language.FLEMISH -> "BE2"
        Language.ENGLISH -> "UK1"
        Language.GERMAN -> "DE1"
        Language.FRENCH -> "FR1"
        Language.SPANISH -> "ES1"
        Language.ITALIAN -> "IT1"
        Language.PORTUGUESE -> "PT1"
        Language.POLISH -> "PL1"
        Language.TURKISH -> "TR1"
        else -> null
    }

    /**
     * The file, downloaded again only when the copy kept here is older than a few hours and the server
     * has a newer one. Null when there is none to be had.
     */
    suspend fun fetch(f: Country): File? = withContext(Dispatchers.IO) {
        dir.mkdirs()
        val kept = File(dir, "${f.code}.xml.gz")
        if (kept.exists() && System.currentTimeMillis() - kept.lastModified() < 6 * 3600_000L) return@withContext kept
        val request = Request.Builder().url(f.url).apply {
            if (kept.exists()) header("If-Modified-Since", httpDate(kept.lastModified()))
        }.build()
        runCatching {
            http.newCall(request).execute().use { r ->
                when {
                    r.code == 304 -> kept.also { it.setLastModified(System.currentTimeMillis()) }
                    r.isSuccessful -> {
                        val part = File(dir, "${f.code}.part")
                        part.outputStream().use { out -> r.body.byteStream().copyTo(out) }
                        if (!part.renameTo(kept)) { kept.delete(); part.renameTo(kept) }
                        kept
                    }
                    else -> kept.takeIf { it.exists() }
                }
            }
        }.getOrElse { kept.takeIf { it.exists() } }
    }

    private fun httpDate(ms: Long): String =
        java.text.SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss 'GMT'", java.util.Locale.US).apply { timeZone = java.util.TimeZone.getTimeZone("GMT") }.format(java.util.Date(ms))

    companion object {
        const val BASE = "https://epgshare01.online/epgshare01"
        /** What [nl.boschtv.tv.data.db.ProgrammeEntity.source] says for programmes from here. */
        const val SOURCE = 1
    }
}
