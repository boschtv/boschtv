package nl.boschtv.tv.system

import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import androidx.tvprovider.media.tv.PreviewChannelHelper
import androidx.tvprovider.media.tv.TvContractCompat
import androidx.tvprovider.media.tv.TvContractCompat.WatchNextPrograms
import androidx.tvprovider.media.tv.WatchNextProgram
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import nl.boschtv.tv.data.Catalog
import nl.boschtv.tv.data.Library

/** Mirrors "Continue watching" into the Continue Watching row of the Google TV home screen. */
class WatchNext(private val context: Context, private val catalog: Catalog, private val library: Library) {

    @SuppressLint("RestrictedApi")
    suspend fun publish(): Unit = withContext(Dispatchers.IO) {
        runCatching {
            val rows = library.rawContinue(15)
            val cards = catalog.byKeys(rows.map { it.titleKey })
            val helper = PreviewChannelHelper(context)
            val existing = HashMap<String, Long>()
            context.contentResolver.query(
                WatchNextPrograms.CONTENT_URI,
                arrayOf(WatchNextPrograms._ID, WatchNextPrograms.COLUMN_INTERNAL_PROVIDER_ID), null, null, null,
            )?.use { c -> while (c.moveToNext()) c.getString(1)?.let { existing[it] = c.getLong(0) } }

            val wanted = rows.filter { cards.containsKey(it.titleKey) }
            existing.filterKeys { id -> wanted.none { it.titleKey == id } }.values.forEach {
                context.contentResolver.delete(TvContractCompat.buildWatchNextProgramUri(it), null, null)
            }
            for (p in wanted) {
                val card = cards.getValue(p.titleKey)
                val b = WatchNextProgram.Builder()
                    .setType(if (p.isEpisode) WatchNextPrograms.TYPE_TV_EPISODE else WatchNextPrograms.TYPE_MOVIE)
                    .setWatchNextType(if (p.positionMs > 0) WatchNextPrograms.WATCH_NEXT_TYPE_CONTINUE else WatchNextPrograms.WATCH_NEXT_TYPE_NEXT)
                    .setTitle(card.title)
                    .setInternalProviderId(p.titleKey)
                    .setLastEngagementTimeUtcMillis(p.updatedAt)
                    .setIntentUri(Uri.parse("boschtv://play?key=${Uri.encode(p.titleKey)}"))
                // Google TV is stricter than older launchers: give it the complete picture.
                b.setPosterArtAspectRatio(TvContractCompat.PreviewPrograms.ASPECT_RATIO_16_9)
                card.plot?.let { b.setDescription(it) }
                card.year?.let { b.setReleaseDate(it.toString()) }
                p.season?.let { b.setSeasonNumber(it) }
                p.number?.let { b.setEpisodeNumber(it) }
                p.label?.let { b.setEpisodeTitle(it) }
                ((if (p.isEpisode) p.image ?: card.backdrop else card.backdrop ?: p.image) ?: card.poster)?.let { b.setPosterArtUri(Uri.parse(it)) }
                if (p.durationMs > 0) {
                    b.setDurationMillis(p.durationMs.toInt())
                    b.setLastPlaybackPositionMillis(p.positionMs.coerceIn(0, p.durationMs).toInt())
                }
                val id = existing[p.titleKey]
                if (id != null) helper.updateWatchNextProgram(b.build(), id) else helper.publishWatchNextProgram(b.build())
            }
        }.onFailure { android.util.Log.w("WatchNext", "Continue watching was not handed to Google TV", it) }
        Unit
    }
}
