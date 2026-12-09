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
 * service as upright posters of 1920 × 2880; the same picture is there wide (3840 × 2160, "_h8_"), and
 * the service scales on request ("?w=640"). Other guides' pictures are used as they are.
 */
object GuideImages {
    private val ziggo = Regex("""^(https?://[^/]*ziggogo\.tv/image-service/[^?]*_[a-z])_v\d+(_[a-z]{2}\.jpg)(\?.*)?$""")
    private val ziggoAny = Regex("""^(https?://[^/]*ziggogo\.tv/image-service/[^?]*)(\?.*)?$""")

    /** The wide version of [url], [width] pixels across; null when there is none to ask for. */
    fun wide(url: String?, width: Int): String? = url?.let { ziggo.matchEntire(it) }?.let { "${it.groupValues[1]}_h8${it.groupValues[2]}?w=$width" }

    /** [url] itself, [width] pixels across where the service can scale it. */
    fun sized(url: String?, width: Int): String? = url?.let { u -> ziggoAny.matchEntire(u)?.let { "${it.groupValues[1]}?w=$width" } ?: u }
}

/**
 * A guide picture: [wide] for a wide frame (a tile, the big picture), else the picture as it is (a poster).
 * When the wide version is not there, the picture itself, cropped.
 */
@Composable
fun GuideImage(url: String?, wide: Boolean, width: Int, modifier: Modifier = Modifier, contentDescription: String? = null, contentScale: ContentScale = ContentScale.Crop) {
    val choices = remember(url, wide, width) {
        listOfNotNull(if (wide) GuideImages.wide(url, width) else null, GuideImages.sized(url, width)).distinct()
    }
    var at by remember(choices) { mutableIntStateOf(0) }
    val model = choices.getOrNull(at) ?: return
    AsyncImage(model, contentDescription, modifier, contentScale = contentScale, onError = { if (at < choices.size - 1) at++ })
}
