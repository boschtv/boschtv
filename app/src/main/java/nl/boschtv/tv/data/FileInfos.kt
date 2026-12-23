package nl.boschtv.tv.data

import android.content.Context
import nl.boschtv.tv.core.FileInfo

/**
 * What is remembered of one of the provider's files. [info]: null when nothing is known. [asked]: the provider has
 * said what it knows, so it is not asked again. [played]: the player has seen the picture itself, which beats the
 * provider's word.
 */
data class KnownFile(val info: FileInfo?, val asked: Boolean = false, val played: Boolean = false) {

    /** The provider's answer; null when it has nothing to say about this file. */
    fun told(said: FileInfo?): KnownFile = KnownFile(
        when {
            said == null || info == null -> info ?: said
            played -> info.copy(codec = info.codec ?: said.codec, hdr = info.hdr ?: said.hdr, kbps = said.kbps.takeIf { it > 0 } ?: info.kbps)
            else -> said.copy(kbps = said.kbps.takeIf { it > 0 } ?: info.kbps)
        }, asked = true, played = played,
    )

    /** What the player saw. Its weight, worked out from the file's size, only counts when the provider gave none. */
    fun seen(f: FileInfo): KnownFile = KnownFile(
        f.copy(codec = f.codec ?: info?.codec, hdr = f.hdr ?: info?.hdr, kbps = info?.kbps?.takeIf { it > 0 } ?: f.kbps),
        asked = asked, played = true,
    )

    /** "1920;800;HEVC;HDR10;4500;ap" */
    fun saved(): String = listOf(
        info?.width ?: 0, info?.height ?: 0, info?.codec.orEmpty(), info?.hdr.orEmpty(), info?.kbps ?: 0,
        (if (asked) "a" else "") + (if (played) "p" else ""),
    ).joinToString(";")

    companion object {
        val NOTHING = KnownFile(null)

        fun read(s: String?): KnownFile {
            val p = s?.split(';')?.takeIf { it.size == 6 } ?: return NOTHING
            val f = FileInfo(p[0].toIntOrNull() ?: 0, p[1].toIntOrNull() ?: 0, p[2].ifEmpty { null }, p[3].ifEmpty { null }, p[4].toIntOrNull() ?: 0)
            return KnownFile(f.takeIf { it.describe().isNotEmpty() }, 'a' in p[5], 'p' in p[5])
        }
    }
}

/**
 * The files of one subscription that something is known about, so that a film's versions have their names at once
 * the next time. A film's file is "m:<stream>", a series' listing "s:<listing>": its episodes are mostly alike, so
 * what one of them is will do until the episode itself is known. Files number from one provider to the next, hence
 * a store for each subscription.
 */
class FileInfos(ctx: Context, subscription: Int) {
    private val prefs = ctx.applicationContext.getSharedPreferences(nameFor(subscription), Context.MODE_PRIVATE)

    operator fun get(key: String): KnownFile = KnownFile.read(prefs.getString(key, null))

    @Synchronized
    fun change(key: String, by: (KnownFile) -> KnownFile) {
        val old = prefs.getString(key, null)
        val new = by(KnownFile.read(old)).saved()
        if (new == old) return
        prefs.edit().putString(key, new).apply()
        if (old == null) prefs.all.keys.let { all -> if (all.size > KEEP) prefs.edit().apply { all.take(all.size - KEEP).forEach { if (it != key) remove(it) } }.apply() }
    }

    fun clear() = prefs.edit().clear().apply()

    companion object {
        private const val KEEP = 3000
        fun nameFor(subscription: Int) = "file_info_$subscription"
        fun film(stream: Long) = "m:$stream"
        fun series(listing: Long) = "s:$listing"
    }
}
