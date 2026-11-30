package nl.boschtv.tv.data

import nl.boschtv.tv.core.Genre
import nl.boschtv.tv.data.db.ProgressEntity
import java.time.DayOfWeek
import java.time.LocalDateTime
import kotlin.math.exp
import kotlin.math.sqrt
import kotlin.math.tanh

/*
 * The arithmetic behind the personal rows, kept apart from the database and the screens so each part can
 * be checked by a test: how much someone liked a title, which genres they watch more than the catalog would
 * explain, which titles the titles they liked point to, and how a ranked list is spread out.
 */

private const val DAY_MS = 86_400_000.0

/**
 * How much one profile liked one title, from everything it played of it ([rows]: the film, or the
 * episodes). Positive up to 1 for a film seen to the end and 1.6 for a series watched episode after
 * episode; negative for something started and left alone. Recent watching counts for more, but what was
 * liked long ago never fades out completely.
 */
internal fun engagement(rows: List<ProgressEntity>, now: Long): Float {
    if (rows.isEmpty()) return 0f
    val idleDays = ((now - rows.maxOf { it.updatedAt }) / DAY_MS).coerceAtLeast(0.0)
    val seen = rows.sumOf { p ->
        if (p.finished) 1.0 else if (p.durationMs > 0) (p.positionMs.toDouble() / p.durationMs).coerceIn(0.0, 1.0) else 0.0
    }
    val liked = if (rows.any { it.isEpisode }) {
        // One episode tried and never picked up again says more than nothing: it was not for them.
        if (seen < 0.5 && idleDays > 14) -0.4 else (0.3 + 0.3 * seen).coerceAtMost(1.6)
    } else when {
        seen >= 0.85 -> 1.0
        seen < 0.5 && idleDays > 10 -> -0.4 * (1 - seen)   // stopped early and left: the earlier, the clearer
        else -> 0.2 + 0.6 * seen
    }
    val fade = if (liked > 0) exp(-idleDays / 150).coerceAtLeast(0.2) else exp(-idleDays / 365)
    return (liked * fade).toFloat()
}

/**
 * How much of the catalog each genre takes up, counted the way watching is counted (a title with three
 * genres gives each a share): what someone would watch of each genre by picking titles blindly.
 */
internal fun genreBase(masks: List<Long>): FloatArray {
    val base = FloatArray(Genre.entries.size)
    for (m in masks) {
        val n = java.lang.Long.bitCount(m)
        if (n == 0) continue
        val share = 1f / sqrt(n.toFloat())
        for (g in Genre.entries) if (m and g.bit != 0L) base[g.ordinal] += share
    }
    val total = base.sum()
    if (total > 0f) for (i in base.indices) base[i] /= total
    return base
}

/**
 * Taste per genre, between -1 and 1. Two things together: how much of what was liked is this genre, and
 * whether that is more or less than the catalog explains ([base], see [genreBase]). Half a catalog of
 * drama makes everyone watch drama; watching crime three times as often as the catalog offers it says
 * something about the person. Thumbs down and titles left alone ([neg]) count against a genre. With little
 * history everything stays close to 0, so a first film does not decide the whole home screen.
 */
internal fun genreAffinity(pos: FloatArray, neg: FloatArray, base: FloatArray?): FloatArray {
    val total = pos.sum()
    val top = pos.maxOrNull()?.takeIf { it > 0f } ?: 1f
    val uniform = 1f / pos.size
    return FloatArray(pos.size) { i ->
        val expected = total * (base?.get(i)?.takeIf { total > 0f } ?: uniform)
        val lift = tanh((pos[i] - neg[i] - expected) / (expected + 1f) / 1.5f)
        val share = (pos[i] - neg[i]) / top
        // Confidence grows with history: three liked titles count for half, a dozen for nearly everything.
        val sure = total / (total + 3f)
        ((0.6f * lift + 0.4f * share) * sure).coerceIn(-1f, 1f)
    }
}

/**
 * Titles that the titles someone liked point to. [lists]: per liked (or disliked: negative weight) title,
 * how much it was liked and TMDB's "people who liked this also liked" list, best match first. A title
 * named by several favourites, near the top of their lists, scores highest; the result is between -1 and 1.
 */
internal fun neighbours(lists: List<Pair<Float, List<String>>>): Map<String, Float> {
    val score = HashMap<String, Float>()
    for ((weight, keys) in lists) {
        if (keys.isEmpty()) continue
        keys.forEachIndexed { i, k -> score[k] = (score[k] ?: 0f) + weight * (1f - 0.6f * i / keys.size) }
    }
    val max = score.values.maxOfOrNull { kotlin.math.abs(it) }?.takeIf { it > 0f } ?: return emptyMap()
    // A soft ceiling instead of dividing by the best: one title named by five favourites should not push
    // every title named by two down to nothing.
    val scale = max.coerceAtMost(2.5f)
    return score.mapValues { (it.value / scale).coerceIn(-1f, 1f) }
}

/** How alike two titles are for the purpose of not showing them side by side: shared genres, same kind. */
internal fun alike(genresA: Long, kindA: Int, genresB: Long, kindB: Int): Float {
    val union = java.lang.Long.bitCount(genresA or genresB)
    val jaccard = if (union == 0) 0f else java.lang.Long.bitCount(genresA and genresB).toFloat() / union
    return 0.8f * jaccard + if (kindA == kindB) 0.2f else 0f
}

/**
 * Spreads a ranked list out: the best title first, then each time the title that scores high and differs
 * from the few just placed. Without it the top of a personal row is eight crime series in a row. [strength]
 * is how many points of score a full look-alike costs; only the best [window] candidates compete for a
 * place, so nothing weak is pulled forward just for being different.
 */
internal fun <T> spread(
    ranked: List<Pair<T, Float>>, take: Int, genres: (T) -> Long, kind: (T) -> Int,
    strength: Float = 0.7f, window: Int = 24, memory: Int = 4,
): List<T> {
    val pool = ranked.sortedByDescending { it.second }.toMutableList()
    val out = ArrayList<T>(take)
    while (out.size < take && pool.isNotEmpty()) {
        val recent = out.takeLast(memory)
        var best = 0
        var bestScore = Float.NEGATIVE_INFINITY
        for (i in 0 until minOf(window, pool.size)) {
            val (item, score) = pool[i]
            val penalty = recent.maxOfOrNull { alike(genres(item), kind(item), genres(it), kind(it)) } ?: 0f
            val s = score - strength * penalty
            if (s > bestScore) { bestScore = s; best = i }
        }
        out += pool.removeAt(best).first
    }
    return out
}

/** The part of the week a moment falls in: weekday daytime, evening, late night, weekend daytime. */
internal fun daypart(t: LocalDateTime): Int = when {
    t.hour >= 22 || t.hour < 5 -> 2
    t.hour >= 17 -> 1
    t.dayOfWeek == DayOfWeek.SATURDAY || t.dayOfWeek == DayOfWeek.SUNDAY -> 3
    else -> 0
}
const val DAYPARTS = 4

/** A rating out of ten as a score around 0: 7.5 and up clearly good, under 6 a reason to pass; unknown slightly below neutral. */
internal fun quality(rating: Double): Float = if (rating <= 0.0) -0.15f else ((rating - 6.3) / 2.2).toFloat().coerceIn(-1f, 1f)
