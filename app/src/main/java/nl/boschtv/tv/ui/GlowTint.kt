package nl.boschtv.tv.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.drawable.BitmapDrawable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.palette.graphics.Palette
import coil.imageLoader
import coil.memory.MemoryCache
import coil.request.CachePolicy
import coil.request.ImageRequest
import coil.request.SuccessResult
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The colour of the glow: the selected tile's own poster, worked out ahead (for the tiles the ring is about
 * to reach) so it is there the moment the ring lands, instead of following the big picture above the rows
 * after it has loaded. Read while drawing only.
 */
object GlowTint {
    var color by mutableStateOf(Ink.AccentSoft)
        private set
    /** Off (Settings › Look): no colours are worked out at all. */
    var enabled = false
    private var current: String? = null
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val known = object : LinkedHashMap<String, Color>(128, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Color>?) = size > 600
    }
    private val working = HashSet<String>()

    /** The tile with [poster] is selected: its colour now if known, else as soon as it is worked out. */
    fun select(ctx: Context, poster: String?) {
        current = poster
        if (!enabled) return
        if (poster.isNullOrBlank()) { color = Ink.AccentSoft; return }
        known[poster]?.let { color = it; return }
        prepare(ctx, poster)
    }

    /** A fixed colour (a service's own colour, or none). */
    fun select(fixed: Color) { current = null; color = glowOf(fixed) }

    /** Works out the colour of [poster] in the background, once. */
    fun prepare(ctx: Context, poster: String?) {
        if (!enabled || poster.isNullOrBlank() || known.containsKey(poster) || !working.add(poster)) return
        scope.launch {
            // A small copy of the poster, decoded on its own: the shown one is a hardware bitmap Palette cannot read.
            val req = ImageRequest.Builder(ctx).data(sized(poster, "w92")).allowHardware(false).size(46, 69)
                .memoryCachePolicy(CachePolicy.DISABLED).build()
            val bmp = ((ctx.imageLoader.execute(req) as? SuccessResult)?.drawable as? BitmapDrawable)?.bitmap
            val c = bmp?.let { withContext(Dispatchers.Default) { colourOf(it) } } ?: Ink.AccentSoft
            working.remove(poster)
            known[poster] = c
            if (current == poster) color = c
        }
    }

    private fun colourOf(b: Bitmap): Color {
        val p = Palette.from(b).maximumColorCount(12).generate()
        val s = p.vibrantSwatch ?: p.lightVibrantSwatch ?: p.darkVibrantSwatch ?: p.dominantSwatch ?: return Ink.AccentSoft
        return glowOf(Color(s.rgb))
    }
}

/** The picture at [url] if it is decoded in memory already: drawn at once, without waiting a frame or fading. */
fun cachedBitmap(ctx: Context, url: String?): Bitmap? =
    url?.let { ctx.imageLoader.memoryCache?.get(MemoryCache.Key(it))?.bitmap }
