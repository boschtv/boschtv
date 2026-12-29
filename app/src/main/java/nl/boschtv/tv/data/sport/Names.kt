package nl.boschtv.tv.data.sport

import java.text.Normalizer

/** Club names as guides write them: folded for comparing, and the other names a club goes by. */
object Names {
    private val marks = Regex("""\p{Mn}+""")

    // Letters that are not an accent on a plain letter, so NFD leaves them alone ("Bodø", "Kraków").
    private val special = mapOf('ø' to "o", 'æ' to "ae", 'œ' to "oe", 'ß' to "ss", 'ł' to "l", 'đ' to "d", 'ı' to "i", 'þ' to "th", 'ð' to "d")

    /** Lower case, no accents, only letters and digits separated by single spaces: "Bodø/Glimt" -> "bodo glimt". */
    fun fold(s: String): String {
        val lower = s.lowercase()
        val plain = if (lower.any { it in special }) buildString { lower.forEach { c -> append(special[c] ?: c) } } else lower
        // Most titles have no accents, and looking for them is slow: a guide has tens of thousands.
        val bare = if (plain.all { it.code < 128 }) plain else marks.replace(Normalizer.normalize(plain, Normalizer.Form.NFD), "")
        val out = StringBuilder(bare.length)
        for (c in bare) if (c in 'a'..'z' || c in '0'..'9') out.append(c) else if (out.isNotEmpty() && out.last() != ' ') out.append(' ')
        return out.trimEnd().toString()
    }

    /** Words that say what kind of club it is rather than which one. */
    val clubWords = setOf(
        "fc", "cf", "afc", "sc", "ac", "as", "ss", "ssc", "us", "rc", "rcd", "cd", "ud", "sd", "sv", "fk", "nk", "sk", "bk", "if", "ik",
        "kv", "krc", "vfb", "vfl", "tsg", "rb", "club", "de", "del", "la", "le", "the", "of", "1", "04", "05", "07", "1899", "1909",
    )

    /** Words several clubs share: on their own they don't say which club ("Real", "United", "Borussia"). */
    val commonWords = setOf(
        "real", "city", "united", "town", "sporting", "sport", "borussia", "athletic", "atletico", "olympique", "olympic",
        "racing", "dynamo", "dinamo", "red", "star", "young", "boys", "union", "saint", "inter", "internacional", "deportivo",
        "sociedad", "nacional", "rapid", "stade", "jong", "rovers", "wanderers", "albion", "county", "calcio", "milan",
        "hotspur", "national", "royal", "standard", "eagles", "lions", "academy", "women", "reserves", "under",
    )

    /** Names guides use that ESPN doesn't, by ESPN's folded name. */
    private val known = mapOf(
        "internazionale" to listOf("Inter", "Inter Milan", "Inter Milano"),
        "atletico madrid" to listOf("Atletico de Madrid", "Atleti"),
        "bayern munich" to listOf("Bayern Munchen", "Bayern München", "Bayern"),
        "paris saint germain" to listOf("PSG", "Paris SG"),
        "manchester united" to listOf("Man Utd", "Man United"),
        "manchester city" to listOf("Man City"),
        "tottenham hotspur" to listOf("Spurs", "Tottenham"),
        "wolverhampton wanderers" to listOf("Wolves"),
        "red star belgrade" to listOf("Crvena Zvezda", "Crvena zvezda Beograd"),
        "f c kobenhavn" to listOf("FC Copenhagen", "Copenhagen", "FC København"),
        "sporting cp" to listOf("Sporting Lisbon", "Sporting Lissabon", "Sporting Portugal"),
        "borussia monchengladbach" to listOf("Gladbach", "Mönchengladbach"),
        "ajax amsterdam" to listOf("Ajax"),
        "psv eindhoven" to listOf("PSV"),
        "az alkmaar" to listOf("AZ"),
        "nec nijmegen" to listOf("NEC", "N.E.C."),
        "sint truidense" to listOf("STVV", "Sint-Truiden"),
        "agf" to listOf("Aarhus GF", "AGF Aarhus", "Aarhus"),
        "union st gilloise" to listOf("Union SG", "Union Saint-Gilloise", "Union Sint-Gillis"),
        "napoli" to listOf("SSC Napoli"),
        "juventus" to listOf("Juve"),
        "olympiacos" to listOf("Olympiakos"),
        "fenerbahce" to listOf("Fenerbahçe"),
        "galatasaray" to listOf("Galatasaray SK"),
        "besiktas" to listOf("Beşiktaş"),
        "shakhtar donetsk" to listOf("Shakhtar", "Sjachtar Donetsk"),
        // National teams, in the languages of the guides.
        "netherlands" to listOf("Nederland", "Holland", "Oranje", "Niederlande", "Pays-Bas", "Paesi Bassi", "Olanda", "Países Bajos", "Países Baixos", "Holanda", "Hollanda"),
        "belgium" to listOf("België", "Belgique", "Belgien", "Belgio", "Bélgica", "Belçika"),
        "germany" to listOf("Duitsland", "Deutschland", "Allemagne", "Germania", "Alemania", "Alemanha", "Almanya"),
        "england" to listOf("Engeland", "Angleterre", "Inghilterra", "Inglaterra", "İngiltere"),
        "spain" to listOf("Spanje", "España", "Spanien", "Espagne", "Spagna", "Espanha", "İspanya"),
        "france" to listOf("Frankrijk", "Frankreich", "Francia", "França", "Fransa"),
        "italy" to listOf("Italië", "Italia", "Italien", "İtalya"),
        "portugal" to listOf("Portogallo", "Portekiz"),
        "croatia" to listOf("Kroatië", "Kroatien", "Croatie", "Croazia", "Croacia", "Croácia", "Hırvatistan"),
        "denmark" to listOf("Denemarken", "Dänemark", "Danemark", "Danimarca", "Dinamarca", "Danimarka"),
        "norway" to listOf("Noorwegen", "Norwegen", "Norvège", "Norvegia", "Noruega", "Norveç"),
        "sweden" to listOf("Zweden", "Schweden", "Suède", "Svezia", "Suecia", "Suécia", "İsveç"),
        "switzerland" to listOf("Zwitserland", "Schweiz", "Suisse", "Svizzera", "Suiza", "Suíça", "İsviçre"),
        "austria" to listOf("Oostenrijk", "Österreich", "Autriche", "Áustria", "Avusturya"),
        "poland" to listOf("Polen", "Pologne", "Polonia", "Polónia", "Polonya"),
        "scotland" to listOf("Schotland", "Schottland", "Écosse", "Scozia", "Escocia", "Escócia", "İskoçya"),
        "wales" to listOf("Pays de Galles", "Galles", "Gales", "Galler"),
        "ireland" to listOf("Ierland", "Irland", "Irlande", "Irlanda", "İrlanda"),
        "republic of ireland" to listOf("Ireland", "Ierland", "Irland", "Irlande", "Irlanda", "İrlanda"),
        "turkiye" to listOf("Turkey", "Turkije", "Türkei", "Turquie", "Turchia", "Turquía", "Turquia"),
        "greece" to listOf("Griekenland", "Griechenland", "Grèce", "Grecia", "Grécia", "Yunanistan"),
        "czechia" to listOf("Tsjechië", "Tschechien", "Tchéquie", "Cechia", "Chequia", "Chéquia", "Çekya"),
        "hungary" to listOf("Hongarije", "Ungarn", "Hongrie", "Ungheria", "Hungría", "Hungria", "Macaristan"),
        "serbia" to listOf("Servië", "Serbien", "Serbie", "Sérvia", "Sırbistan"),
        "ukraine" to listOf("Oekraïne", "Ucraina", "Ucrania", "Ucrânia", "Ukrayna"),
        "romania" to listOf("Roemenië", "Rumänien", "Roumanie", "Rumania", "Roménia", "Romanya"),
        "morocco" to listOf("Marokko", "Maroc", "Marocco", "Marruecos", "Marrocos", "Fas"),
        "brazil" to listOf("Brazilië", "Brasilien", "Brésil", "Brasile", "Brasil", "Brezilya"),
        "argentina" to listOf("Argentinië", "Argentinien", "Argentine", "Arjantin"),
        "united states" to listOf("Verenigde Staten", "Vereinigte Staaten", "USA", "États-Unis", "Stati Uniti", "Estados Unidos", "ABD"),
        "mexico" to listOf("Mexiko", "Mexique", "Messico", "México", "Meksika"),
        "japan" to listOf("Japon", "Giappone", "Japón", "Japão", "Japonya"),
        "south korea" to listOf("Zuid-Korea", "Südkorea", "Corée du Sud", "Corea del Sud", "Corea del Sur", "Coreia do Sul", "Güney Kore"),
    )

    /** Every name of a club worth looking for in a guide: ESPN's names plus the known nicknames, once each. */
    fun aliases(vararg espn: String?): List<String> {
        val names = espn.filterNotNull().filter { it.isNotBlank() }
        val extra = names.flatMap { known[fold(it)].orEmpty() }
        return (names + extra).distinctBy(::fold)
    }
}
