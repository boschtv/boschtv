package nl.boschtv.tv.ui

import android.graphics.Bitmap
import android.graphics.drawable.BitmapDrawable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.widthIn
import androidx.tv.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.graphics.ColorUtils
import androidx.palette.graphics.Palette
import coil.compose.AsyncImage
import coil.imageLoader
import coil.request.ImageRequest
import coil.request.SuccessResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Height of the title logo: between one and two lines of the title in text. */
val LOGO_H = 64.dp
private val LOGO_W = 460.dp
/** How long a title waits for word on its logo before it shows its name in text. */
private const val LOGO_WAIT_MS = 900L

/**
 * The title as its logo (TMDB's word mark) when there is one, else as text. A logo that turns out too dark
 * to read on the dark background, or that does not load, falls back to the text. [onLines] says how many
 * lines of text the title takes, 0 for a logo, for whoever fits the description around it.
 */
@Composable
fun TitleOrLogo(title: String, logo: String?, style: TextStyle, color: Color, maxLines: Int = 2, onLines: (Int) -> Unit = {}) {
    // [logo] null: not known yet whether there is one (it is being looked up). A moment of nothing rather
    // than the name in text that is then swapped for the logo; after that wait, the text after all.
    var waited by remember(title) { mutableStateOf(false) }
    if (logo == null && !waited) {
        LaunchedEffect(title) { onLines(0); kotlinx.coroutines.delay(LOGO_WAIT_MS); waited = true }
        Box(Modifier.height(LOGO_H))
        return
    }
    val url = logo?.takeIf { it.isNotBlank() }
    var useLogo by remember(url) { mutableStateOf(url != null) }
    var loaded by remember(url) { mutableStateOf(false) }
    if (url != null && useLogo) {
        LaunchedEffect(url) { onLines(0) }
        val ctx = LocalContext.current
        // Never scaled up beyond its own size (Inside): a small logo stays small and sharp rather than blurry.
        val request = remember(url) { logoRequest(ctx, url).crossfade(200).build() }
        Box(Modifier.height(LOGO_H).widthIn(max = LOGO_W), contentAlignment = Alignment.BottomStart) {
            AsyncImage(request, contentDescription = title, contentScale = ContentScale.Inside, alignment = Alignment.BottomStart,
                onSuccess = { s ->
                    val bmp = (s.result.drawable as? BitmapDrawable)?.bitmap
                    if (bmp != null && tooDark(bmp)) useLogo = false else loaded = true
                },
                onError = { useLogo = false },
                modifier = Modifier.height(LOGO_H).widthIn(max = LOGO_W))
        }
    } else {
        Text(title, style = style, color = color, maxLines = maxLines, overflow = TextOverflow.Ellipsis, onTextLayout = { onLines(it.lineCount) })
    }
}

/**
 * Loads a title logo, smooth at the size it is shown. Android makes a PNG smaller while reading it by
 * leaving pixels out, which gives the letters jagged edges (TMDB has logos of 3000 pixels wide and more). So
 * it is read whole, from a copy just over the widest it is shown, and made smaller here.
 */
fun logoRequest(ctx: android.content.Context, url: String): ImageRequest.Builder {
    val px = ctx.resources.displayMetrics.density
    return ImageRequest.Builder(ctx).data(sized(url, "w780")).size(coil.size.Size.ORIGINAL).allowHardware(false)
        .transformations(Smooth((LOGO_W.value * px).toInt(), (LOGO_H.value * px).toInt()))
}

/** Makes a picture fit in [w] by [h] by halving it until it is close: every pixel counts in the result. */
private class Smooth(private val w: Int, private val h: Int) : coil.transform.Transformation {
    override val cacheKey = "smooth-$w-$h"
    override suspend fun transform(input: Bitmap, size: coil.size.Size): Bitmap {
        val scale = minOf(w.toFloat() / input.width, h.toFloat() / input.height)
        if (scale >= 1f) return input
        val toW = maxOf(1, Math.round(input.width * scale))
        val toH = maxOf(1, Math.round(input.height * scale))
        var b = input
        while (b.width >= toW * 2 && b.height >= toH * 2) b = Bitmap.createScaledBitmap(b, b.width / 2, b.height / 2, true)
        return if (b.width == toW && b.height == toH) b else Bitmap.createScaledBitmap(b, toW, toH, true)
    }
}

/** A logo in black or dark colours disappears on the dark background: average brightness of its visible pixels. */
private fun tooDark(bmp: Bitmap): Boolean {
    var sum = 0.0
    var n = 0
    val stepX = maxOf(1, bmp.width / 60)
    val stepY = maxOf(1, bmp.height / 20)
    for (y in 0 until bmp.height step stepY) for (x in 0 until bmp.width step stepX) {
        val c = bmp.getPixel(x, y)
        if (android.graphics.Color.alpha(c) < 128) continue
        sum += ColorUtils.calculateLuminance(c); n++
    }
    return n > 0 && sum / n < 0.18
}

/**
 * A dark background in the colour of [image] (its most telling colour, kept dark enough for white text),
 * changing smoothly from one picture to the next. [fallback] until the picture is in, or when it has none.
 */
@Composable
fun rememberTint(image: String?, fallback: Color): Color {
    val ctx = LocalContext.current
    // A picture seen before (the same title on the home screen and its own page) has its colour at once,
    // without a fade from the default colour: the page then opens in the colour it already had.
    val tint = remember { androidx.compose.animation.Animatable(image?.let { synchronized(tints) { tints[it] } } ?: fallback) }
    var settled by remember { mutableStateOf(false) }
    LaunchedEffect(image) {
        if (image == null) { if (settled) tint.animateTo(fallback, tween(600)); return@LaunchedEffect }
        val known = synchronized(tints) { tints[image] }
        if (known != null) {
            if (settled) tint.animateTo(known, tween(600)) else tint.snapTo(known)
            settled = true
            return@LaunchedEffect
        }
        settled = true
        val request = ImageRequest.Builder(ctx).data(sized(image, "w300")).allowHardware(false).size(300, 169).build()
        val bmp = ((ctx.imageLoader.execute(request) as? SuccessResult)?.drawable as? BitmapDrawable)?.bitmap ?: return@LaunchedEffect
        val c = withContext(Dispatchers.Default) { darkTint(Palette.from(bmp).maximumColorCount(16).generate()) }
            ?.also { synchronized(tints) { tints[image] = it } } ?: fallback
        tint.animateTo(c, tween(600))
    }
    return tint.value
}

/** Colours worked out before, by picture: the most recent few hundred. */
private val tints = object : LinkedHashMap<String, Color>(64, 0.75f, true) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Color>?) = size > 300
}

private fun darkTint(p: Palette): Color? {
    val swatch = p.vibrantSwatch ?: p.darkVibrantSwatch ?: p.mutedSwatch ?: p.dominantSwatch ?: return null
    val hsl = swatch.hsl.copyOf()
    hsl[1] = hsl[1].coerceAtMost(0.6f)   // not garish
    hsl[2] = 0.11f                       // dark enough for white text on top
    return Color(ColorUtils.HSLToColor(hsl))
}

/** How far the big picture grows while you rest on a title, and how long that takes: slow enough to feel, not to see. */
private const val DRIFT = 0.07f
private const val DRIFT_MS = 26_000L
private const val DRIFT_WAIT_MS = 700L
private const val DRIFT_STEP_MS = 100L

/** When each picture started to move (on the device's running clock): the most recent hundred. */
private val driftStart = object : LinkedHashMap<String, Long>(64, 0.75f, true) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Long>?) = size > 100
}

/**
 * The big picture is never quite still: it grows very slowly from its top right corner while you rest on a
 * title, then stays. How far it has come is kept per picture, so the same picture on the home screen and on
 * the title's own page is at the same size and one fades into the other without a jump. A picture you come
 * back to later starts again.
 */
@Composable
fun Modifier.drift(url: String?): Modifier {
    if (url == null) return this
    val scale = remember(url) { androidx.compose.runtime.mutableFloatStateOf(1f) }
    LaunchedEffect(url) {
        val now = android.os.SystemClock.uptimeMillis()
        val start = synchronized(driftStart) {
            val known = driftStart[url]
            if (known != null && now - known < DRIFT_MS + 20_000) known else (now + DRIFT_WAIT_MS).also { driftStart[url] = it }
        }
        // Moved a few times a second, not on every frame: each step is a fraction of a pixel, so it looks
        // just as even, and the TV is not kept drawing the whole screen sixty times a second for it.
        while (true) {
            val done = ((android.os.SystemClock.uptimeMillis() - start).toFloat() / DRIFT_MS).coerceIn(0f, 1f)
            scale.floatValue = 1f + DRIFT * done
            if (done >= 1f) break
            kotlinx.coroutines.delay(DRIFT_STEP_MS)
        }
    }
    return graphicsLayer {
        scaleX = scale.floatValue; scaleY = scale.floatValue
        transformOrigin = androidx.compose.ui.graphics.TransformOrigin(1f, 0f)
    }
}

/**
 * The background of a page of posters (search, See all, My List): the colour of the poster the
 * remote is on at the top, running out into the usual night blue, so these pages belong with the home screen.
 */
@Composable
fun PageTint(art: androidx.compose.runtime.State<String?>) {
    val c = rememberTint(art.value, Ink.Bg)
    Box(Modifier.fillMaxSize().background(androidx.compose.ui.graphics.Brush.verticalGradient(0f to c, 1f to Ink.Bg)))
}
