package nl.boschtv.tv.data

import nl.boschtv.tv.core.Language
import nl.boschtv.tv.core.SubtitleCheck

/** Sound the playing file does not have: the version to switch to, and its language (null: "Original"). */
data class OtherSound(val at: Int, val lang: String?)

/** [versions]: the copies with the sound that is heard now; [others]: one copy for each other sound. */
data class AudioSplit(val versions: List<Int>, val others: List<OtherSound>)

/** The language a version is heard in as the provider names it, or null: the film's own sound, whatever that is. */
fun spokenIn(sound: String?): String? = when {
    sound == null || sound == "original" -> null
    sound.startsWith("dub") -> SubtitleCheck.norm(dubbedIn(sound))
    else -> SubtitleCheck.norm(Language.ofToken(sound)?.iso)
}

/** How sharp a version is, for this screen ([shows]): lower is better. */
private fun sharpness(v: Version, shows: (String) -> Boolean): Int {
    val said = if (v.label == COPY) v.desc.orEmpty() else v.label
    val at = SHARPER.indexOfFirst { said.endsWith(it) && shows(it) }
    return if (at < 0) SHARPER.size else at
}

/**
 * The two choices in the player: Audio is what you hear, Version is which copy of that. A sound can be a
 * track of the playing file or a copy of its own; the viewer sees one line for each language either way.
 *
 * [track]: the language of the track that plays, [tracks]: of all tracks in the playing file, [heard]: what a
 * version turned out to have when it played before (empty: unknown, then the provider's word counts),
 * [wanted]: the viewer's languages, [original]: what the film or series was made in (null: not known), so that a
 * copy in its own sound and one the provider calls "English" are the same line. All languages as
 * SubtitleCheck.norm writes them.
 */
fun splitByAudio(
    all: List<Version>,
    playing: Int,
    track: String?,
    tracks: List<String>,
    heard: (Int) -> Set<String>,
    wanted: List<String>,
    original: String? = null,
    shows: (String) -> Boolean,
): AudioSplit {
    if (playing !in all.indices) return AudioSplit(all.indices.toList(), emptyList())
    // A copy the provider says nothing about sounds like the title's own one.
    fun sound(i: Int) = all[i].sound ?: all[0].sound ?: "original"
    val mine = sound(playing)
    fun spoken(i: Int) = spokenIn(sound(i)) ?: original
    val here = track ?: spoken(playing)
    val versions = all.indices.filter { i ->
        if (i == playing) return@filter true
        val h = heard(i)
        if (h.isNotEmpty() && here != null) here in h
        else sound(i) == mine || (here != null && spoken(i) == here)
    }

    val have = (tracks + listOfNotNull(here)).toSet()
    val groups = LinkedHashMap<String, Pair<String?, MutableList<Int>>>()
    for (i in all.indices) {
        if (i in versions) continue
        val h = heard(i)
        val said = spoken(i)
        var lang = said
        if (h.isNotEmpty() && (said == null || said !in h)) {
            val fresh = h.filter { it !in have }
            if (fresh.isEmpty()) continue // all of it is in the playing file too
            lang = wanted.firstOrNull { it in fresh } ?: fresh.first()
        }
        if (lang != null && lang in have) continue
        groups.getOrPut(lang ?: "original") { lang to ArrayList() }.second += i
    }
    val others = groups.values.mapTo(ArrayList()) { (lang, copies) -> OtherSound(copies.minBy { sharpness(all[it], shows) }, lang) }
    // A language you follow that a copy with the same sound has beside it ("Several languages").
    for (lang in wanted) {
        if (lang in have || lang in groups) continue
        val at = all.indices.firstOrNull { it != playing && lang in heard(it) } ?: continue
        others += OtherSound(at, lang)
    }
    return AudioSplit(versions, others)
}
