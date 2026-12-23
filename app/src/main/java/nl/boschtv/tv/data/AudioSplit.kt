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
    // A dub that turned out to have this sound as well is still where the dub is heard.
    for (i in all.indices.sortedBy { sharpness(all[it], shows) }) {
        val lang = all[i].sound?.takeIf { it.startsWith("dub") }?.let(::spokenIn) ?: continue
        if (i == playing || lang in have || lang !in heard(i) || others.any { it.lang == lang }) continue
        others += OtherSound(i, lang)
    }
    return AudioSplit(versions, others)
}

/**
 * What the version at [i] is ("en", "sub:fa", "multi", "dub:fa"; empty: the provider says nothing) and its
 * quality ("4K", "Dolby Vision"). A copy said to be the same as the title's own file is what that one is.
 */
fun versionParts(all: List<Version>, i: Int): Pair<String, String> {
    fun parts(v: Version): Pair<String, String> {
        val said = (if (v.label == COPY) v.desc.orEmpty() else v.label).trim()
        val first = said.substringBefore(' ')
        val what = first == "original" || first == "other" || first == "multi" || first.startsWith("dub") || first.startsWith("sub:") || Language.ofToken(first) != null
        return if (what) first to said.drop(first.length).trim() else "" to said
    }
    val v = all[i]
    val (what, quality) = parts(v)
    if (v.label != COPY && v.desc == "multi") return "multi" to quality
    return (if (what.isEmpty() && (v.label == COPY || v.desc == SAME)) parts(all[0]).first else what) to quality
}

/** Subtitles in the picture of the version at [at], in [lang] ("fa"). */
data class SubsAt(val at: Int, val lang: String)

/**
 * Subtitles that are part of a version's picture, as the viewer sees them: a choice under Subtitles.
 * [here]: the language of those in the playing version, or null: none. [alike]: the versions with this sound that
 * are alike in this, what is left to choose under Version. [without]: versions to play for the picture without
 * them, the surest first; empty when there is none. [others]: versions with this sound that do have them, one for
 * each language.
 */
data class PictureSubs(val here: String?, val alike: List<Int>, val without: List<Int>, val others: List<SubsAt>)

/**
 * [versions]: those with the sound that is heard ([splitByAudio]), [spoken]: its language, [heard]: the sounds a
 * version turned out to have, [texts]: its subtitle tracks (a language that is a track is not in the picture).
 * A dub that never played may have the original sound beside it, as many do: tried last, and only playing it
 * tells.
 */
fun pictureSubs(
    all: List<Version>,
    playing: Int,
    versions: List<Int>,
    spoken: String?,
    heard: (Int) -> Set<String>,
    texts: (Int) -> Set<String>,
    shows: (String) -> Boolean,
): PictureSubs {
    if (playing !in all.indices) return PictureSubs(null, versions, emptyList(), emptyList())
    fun what(i: Int) = versionParts(all, i).first
    // The provider does not say.
    fun unsaid(i: Int) = what(i).let { it.isEmpty() || it == "other" }
    fun inside(i: Int): String? = what(i).takeIf { it.startsWith("sub:") }?.let { Language.ofToken(it.drop(4))?.iso }
        ?.takeIf { (SubtitleCheck.norm(it) ?: it) !in texts(i) }
    fun best(of: List<Int>) = of.sortedBy { sharpness(all[it], shows) }
    val here = inside(playing)
    val clean = best(versions.filter { it != playing && !unsaid(it) && inside(it) == null })
    val maybe = if (spoken == null) emptyList() else best(all.indices.filter { it !in versions && all[it].sound?.startsWith("dub") == true && heard(it).isEmpty() })
    val others = best(versions).mapNotNull { i -> inside(i)?.takeIf { it != here }?.let { SubsAt(i, it) } }.distinctBy { it.lang }
    return PictureSubs(here, versions.filter { it == playing || unsaid(it) || inside(it) == here }, if (here == null) emptyList() else clean + maybe, others)
}
