package nl.boschtv.tv.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import coil.compose.AsyncImage

/**
 * The guide's pictures at the size they are shown. The Dutch guide's pictures come from Ziggo's image
 * service as upright posters of 1920 × 2880; the same picture is there wide (3840 × 2160, "_h8_", and for one in
 * three only "_h10_"), and the service scales on request ("?w=640"). Other guides' pictures are used as they are.
 */
object GuideImages {
    private val ziggo = Regex("""^(https?://[^/]*ziggogo\.tv/image-service/[^?]*_[a-z])_v\d+(_[a-z]{2}\.jpg)(\?.*)?$""")
    private val ziggoAny = Regex("""^(https?://[^/]*ziggogo\.tv/image-service/[^?]*)(\?.*)?$""")

    /** The wide versions to ask for of [url], best first, [width] pixels across; none when it has no such versions. */
    fun wide(url: String?, width: Int): List<String> =
        url?.let { ziggo.matchEntire(it) }?.let { m -> listOf("h8", "h10").map { "${m.groupValues[1]}_$it${m.groupValues[2]}?w=$width" } }.orEmpty()

    /** [url] itself, [width] pixels across where the service can scale it. */
    fun sized(url: String?, width: Int): String? = url?.let { u -> ziggoAny.matchEntire(u)?.let { "${it.groupValues[1]}?w=$width" } ?: u }

    /** Wide versions the image service turned out not to have: not asked for again, each time their tile comes by. */
    private val missing = java.util.Collections.synchronizedSet(HashSet<String>())
    fun noSuch(url: String) { if (missing.size > 4000) missing.clear(); missing.add(url) }

    /** What to show for [url], best first: its wide versions when [wide] (those not known to be missing), then the picture itself. */
    fun choices(url: String?, wide: Boolean, width: Int): List<String> =
        ((if (wide) wide(url, width).filter { it !in missing } else emptyList()) + listOfNotNull(sized(url, width))).distinct()

    /** The picture a [GuideImage] with the same arguments shows, into memory before its tile is on screen. */
    fun warm(ctx: android.content.Context, url: String?, wide: Boolean, width: Int) {
        fun from(left: List<String>) {
            val first = left.firstOrNull() ?: return
            Warm.picture(ctx, first) { e -> if (left.size > 1) { if (notThere(e)) noSuch(first); from(left.drop(1)) } }
        }
        from(choices(url, wide, width))
    }

    fun notThere(e: coil.request.ErrorResult): Boolean = (e.throwable as? coil.network.HttpException)?.response?.code == 404
}

/**
 * A guide picture: [wide] for a wide frame (a tile, the big picture), else the picture as it is (a poster).
 * When no wide version is there, the picture itself, cropped.
 */
@Composable
fun GuideImage(url: String?, wide: Boolean, width: Int, modifier: Modifier = Modifier, contentDescription: String? = null, contentScale: ContentScale = ContentScale.Crop) {
    val choices = remember(url, wide, width) { GuideImages.choices(url, wide, width) }
    var at by remember(choices) { mutableIntStateOf(0) }
    val model = choices.getOrNull(at) ?: return
    AsyncImage(model, contentDescription, modifier, contentScale = contentScale, onError = {
        if (at < choices.size - 1) { if (GuideImages.notThere(it.result)) GuideImages.noSuch(model); at++ }
    })
}
