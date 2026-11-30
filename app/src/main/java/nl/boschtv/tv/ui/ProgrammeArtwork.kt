package nl.boschtv.tv.ui

import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import nl.boschtv.tv.data.db.ProgrammeEntity

/** The provider's programme image, an exact-broadcast frame, then verified title artwork. */
@Composable
fun rememberProgrammeImage(channelId: Long?, programme: ProgrammeEntity?): String? {
    val c = rememberContainer()
    val context = LocalContext.current
    val key = if (channelId != null && programme != null) "${c.subscription}:$channelId:${programme.start}" else null
    val frame = key?.let { LivePreviewFrames.cached(context, it) }
    val supplied = programme?.image
    val artwork by produceState<String?>(null, c, programme?.title, supplied) {
        value = null
        if (supplied == null) value = programme?.title?.let { c.programmeArt.lookup(it)?.image }
    }
    return supplied ?: frame ?: artwork
}
