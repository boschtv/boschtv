package nl.boschtv.tv.data

import nl.boschtv.tv.core.Language
import nl.boschtv.tv.core.Tags
import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.data.db.ChannelEntity
import nl.boschtv.tv.data.db.ChannelGroupEntity

private val frenchStations = Regex("\\b(?:tipik|rtbf|la une|la deux|la trois|rtl tvi|club rtl|plug rtl|france [2345]|tf1|tv5 monde)\\b")
private val languageSuffix = Regex("\\b(nl|ned|en|eng|uk|us|fr|de|es|it|pt)$")
private val dutchStations = Regex("\\b(?:npo|ziggo|rtl [4578]|sbs ?[69]|net5|veronica)\\b")
private val flemishStations = Regex("\\b(?:vrt|vtm|canvas|ketnet|play sports)\\b")
private val dutchGroup = Regex("\\bnederland\\b")
private val flemishGroup = Regex("\\b(?:vlaams\\w*|flemish)\\b")
/** Shared station language evidence. Brand names alone never make Sky/TNT/ESPN English or Dutch. */
class LiveChannelLanguage(groups: List<ChannelGroupEntity>) {
    private val names = groups.associate { it.id to it.name }
    private val folded = names.mapValues { Titles.fold(it.value) }
    fun language(channel: ChannelEntity): Language? = detect(channel, names[channel.groupId].orEmpty(), folded[channel.groupId].orEmpty())
    fun rank(channel: ChannelEntity): Int = rank(language(channel))

    companion object {
        fun rank(language: Language?): Int = when (language) {
            Language.DUTCH, Language.FLEMISH -> 0
            Language.ENGLISH -> 1
            null -> 2
            else -> 3
        }
    }
}

/** A Belgian folder isn't evidence that every station speaks Dutch: RTBF and VRT differ. */
private fun detect(channel: ChannelEntity, group: String, foldedGroup: String): Language? {
    val name = Titles.fold(LiveChannels.name(channel.name))
    if (frenchStations.containsMatchIn(name)) return Language.FRENCH
    // A station's explicit language wins over a broad provider folder.
    Tags.language(Tags.of(channel.name))?.let { return it }
    val tailCode = languageSuffix.find(name)?.groupValues?.get(1)
    Language.ofCode(tailCode)?.let { return it }
    val guideCountry = channel.epgId?.substringAfterLast('.')?.lowercase()
    when (guideCountry) {
        "nl" -> return Language.DUTCH
        "uk", "gb", "us" -> return Language.ENGLISH
        "fr" -> return Language.FRENCH
        "de", "at" -> return Language.GERMAN
        "es" -> return Language.SPANISH
        "it" -> return Language.ITALIAN
        "pt" -> return Language.PORTUGUESE
    }
    // These identities are useful when provider groups have names such as 'Sport TV+'.
    if (dutchStations.containsMatchIn(name)) return Language.DUTCH
    if (flemishStations.containsMatchIn(name)) return Language.FLEMISH
    if (dutchGroup.containsMatchIn(foldedGroup)) return Language.DUTCH
    val groupLanguage = Tags.language(Tags.of(group)) ?: Language.ofWords(group)
    // 'Belgium' alone is a country, not an audio language. Keep unidentified Belgian stations unknown.
    if (groupLanguage == Language.FLEMISH && !flemishGroup.containsMatchIn(foldedGroup)) return null
    return groupLanguage
}
