package nl.boschtv.tv.core

/**
 * The channels most people watch, per country, most watched first: from the yearly viewing shares (SKO in the
 * Netherlands, CIM in Flanders, AGF in Germany, BARB in the UK, Médiamétrie in France, Barlovento in Spain,
 * Auditel in Italy, RTÜK/TİAK in Turkey). No service tells an app what is watched this minute; this is the
 * steady part of "popular", and what is on now (a big match) is added to it.
 *
 * Names as [ChannelCopies.key] writes them ("NPO 1" is "npo1").
 */
object ChannelReach {
    private val byLanguage: Map<Language, List<String>> = mapOf(
        Language.DUTCH to listOf(
            "npo1", "rtl4", "sbs6", "npo3", "npo2", "rtl5", "rtl7", "veronica", "net5", "rtl8", "sbs9", "ziggosport", "espn", "espn1",
            "discovery", "nationalgeographic", "comedycentral", "nickelodeon", "rtlz", "videoland", "film1premiere", "ziggosport2", "espn2",
        ),
        Language.FLEMISH to listOf("een", "vrt1", "vtm", "play4", "canvas", "vrtcanvas", "vtm2", "play5", "ketnet", "vtm3", "vtm4", "play6", "playsports1", "eleven1"),
        Language.GERMAN to listOf("zdf", "daserste", "ard", "rtl", "sat1", "vox", "prosieben", "kabeleins", "rtlzwei", "zdfneo", "3sat", "arte", "skysportbundesliga", "dazn1", "sport1"),
        Language.ENGLISH to listOf("bbcone", "bbc1", "itv1", "itv", "channel4", "bbctwo", "bbc2", "channel5", "skysportsmainevent", "skysportsmain", "skysportspremierleague", "tntsports1", "skyone", "skyatlantic", "bbcnews", "skynews"),
        Language.FRENCH to listOf("tf1", "france2", "m6", "france3", "france5", "tmc", "c8", "w9", "bfmtv", "arte", "canal", "canalplus", "beinsports1", "rmcsport1"),
        Language.SPANISH to listOf("antena3", "la1", "tve1", "telecinco", "lasexta", "cuatro", "la2", "movistarlaliga", "dazn1", "movistarplus"),
        Language.ITALIAN to listOf("rai1", "canale5", "rai3", "italia1", "rai2", "rete4", "la7", "skysport", "dazn1", "tv8", "nove"),
        Language.TURKISH to listOf("atv", "nowtv", "showtv", "kanald", "startv", "trt1", "tv8", "beinsports1", "trtspor"),
    )

    /** Where [key] stands among the most watched in [home]: 0 is the most watched; null when it is not on the list. */
    fun rank(home: Language, key: String): Int? = byLanguage[home]?.indexOf(key)?.takeIf { it >= 0 }
}
