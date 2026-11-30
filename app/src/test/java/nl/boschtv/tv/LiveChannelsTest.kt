package nl.boschtv.tv

import nl.boschtv.tv.data.*
import nl.boschtv.tv.data.db.*
import org.junit.Assert.*
import org.junit.Test

class LiveChannelsTest {
    private fun channel(id: Long, name: String, guide: String? = null, group: String = "nl") =
        ChannelEntity(id, name, name.lowercase(), null, group, guide, id.toInt(), id.toInt(), false, 0)
            .copy(epgId = guide)

    @Test fun qualitiesBecomeOneStationWithBestSourceFirst() {
        val copies = listOf(channel(1, "NPO 1 HD", "npo1.nl"), channel(2, "NPO 1 4K", "npo1.nl"), channel(3, "NPO 1 SD"))
        assertEquals(1, LiveChannels.bundles(copies).size)
        assertEquals(2L, LiveChannels.distinct(copies).single().id)
        assertEquals("NPO 1", LiveChannels.name(copies[0].name))
    }
    @Test fun higherQualityDoesNotMoveStationToEndOfGuide() {
        val stations = LiveChannels.distinct(listOf(channel(1, "NPO 1 HD"), channel(2, "NPO 2 HD"), channel(99, "NPO 1 4K")))
        assertEquals(listOf("NPO 1", "NPO 2"), stations.map { it.name })
        assertEquals(99L, stations.first().id)
    }
    @Test fun advertisedNumericQualityPrefixesAndSuffixesDoNotCreateNewStations() {
        val variants = listOf(
            channel(1, "ZIGGO SPORT 3 HD", "ziggo3.nl"),
            channel(2, "ZIGGO SPORT 3 4K", "ziggo3.4k.nl"),
            channel(3, "16K | ZIGGO SPORT 3", "ziggo3.16k.nl"),
            channel(4, "[12K+] : ZIGGO SPORT 3", "ziggo3.nl"),
            channel(5, "ZIGGO SPORT 3 | 8K", "ziggo3.nl"),
        )
        assertEquals(1, LiveChannels.bundles(variants).size)
        assertEquals("ZIGGO SPORT 3", LiveChannels.distinct(variants).single().name)
        assertEquals(listOf(3L, 4L, 5L, 2L, 1L), LiveChannels.variants(variants).map { it.id })
        assertEquals("16K | ZIGGO SPORT 3", variants[2].name) // raw source picker labels remain intact
        assertEquals(listOf(1L), variants.filter { LiveChannels.rank(it) < 4 }.map { it.id })
        assertEquals("ZIGGO SPORT 3 (+1)", LiveChannels.name("16K | ZIGGO SPORT 3 (+1)"))
        assertEquals("4Kids", LiveChannels.name("4Kids HD"))
        assertEquals(3, LiveChannels.bundles(variants + channel(6, "ZIGGO SPORT 4 16K", "ziggo4.nl") + channel(7, "ZIGGO SPORT 3 16K", "ziggo3.uk")).size)
    }
    @Test fun differentStationsRegionsAndTimeShiftsStaySeparate() {
        val channels = listOf(channel(1, "NPO 1 HD"), channel(2, "NPO 2 HD"), channel(3, "Comedy Central HD", "cc.nl"), channel(4, "Comedy Central HD", "cc.uk"), channel(5, "Comedy Central +1 HD", "cc1.uk"))
        assertEquals(5, LiveChannels.distinct(channels).size)
    }
    @Test fun ambiguousCopyWithoutGuideIsNotGuessed() {
        val channels = listOf(channel(1, "Comedy Central HD", "cc.nl"), channel(2, "Comedy Central 4K", "cc.uk"), channel(3, "Comedy Central SD"))
        assertEquals(3, LiveChannels.bundles(channels).size)
    }

    @Test fun homeShowsTenRecentStationsThenAllRemainingFavoritesInSavedOrder() {
        val favorites = (1L..14L).reversed().map { channel(it, "Saved $it") }
        val recent = listOf(channel(99, "Saved 14 4K")) + (20L..34L).map { channel(it, "Recent $it") }
        val home = LiveChannels.homeChannels(favorites, recent)
        assertEquals(23, home.size)
        assertEquals(listOf(99L) + (20L..28L).toList(), home.take(10).map { it.id })
        assertEquals(favorites.drop(1).map { it.name }, home.drop(10).map { it.name })
        assertEquals(99L, home.first().id)
        assertEquals(setOf(99L) + favorites.drop(1).map { it.id }, LiveChannels.homeFavoriteIds(favorites, recent))
    }

    @Test fun homeDeduplicatesQualityButPreservesAmbiguousRegionalFeeds() {
        val favorites = listOf(channel(1, "Comedy Central HD", "cc.nl"), channel(2, "Comedy Central SD"))
        val recent = listOf(channel(3, "Comedy Central 4K", "cc.nl"), channel(4, "Comedy Central HD", "cc.uk"), channel(5, "BBC One HD", "bbc.uk"), channel(6, "BBC One FHD", "bbc.uk"))
        val home = LiveChannels.homeChannels(favorites, recent)
        assertEquals(listOf(3L, 4L, 6L, 2L), home.map { it.id })
        assertEquals(setOf(3L, 2L), LiveChannels.homeFavoriteIds(favorites, recent))
    }
    @Test fun providerFoldersCollapseIntoUsefulCategories() {
        val groups = listOf(ChannelGroupEntity("hd", "Nederland HD", 0), ChannelGroupEntity("4k", "Nederland 4K Ultra", 1), ChannelGroupEntity("basic", "Basis TV+", 2))
        val channels = listOf(channel(1, "NPO 1 HD", "npo1.nl", "hd"), channel(2, "NPO 1 4K", "npo1.nl", "4k"), channel(3, "Comedy Central HD", "cc.nl", "basic"))
        val combined = LiveChannels.grouped(channels, groups)
        assertEquals(1, combined.size)
        assertEquals(2, combined[LiveChannels.Category.DUTCH]!!.size)
        assertEquals(LiveChannels.Category.SPORTS, LiveChannels.category("Espn Watch", "ESPN 1 HD"))
    }

    @Test fun focusedSportsNeedsStationAndLanguageEvidenceBeyondProviderFolder() {
        val groups = listOf(ChannelGroupEntity("sport", "Sport TV+", 0), ChannelGroupEntity("nl", "NL | Sports", 1))
        val channels = listOf(
            channel(1, "Event feed 01", group = "sport"),
            channel(2, "Event feed 02", group = "nl"),
            channel(3, "Sky Sports 1", group = "sport"),
            channel(4, "ESPN 1", "espn1.nl", "sport"),
            channel(5, "Ziggo Sport 3", "ziggo3.nl", "sport"),
            channel(6, "Event Sports 001", group = "nl"),
        )
        assertEquals(listOf(4L, 5L), LiveChannels.sportsGuide(channels, groups, emptySet()).map { it.id })
        // Focused filtering must never hide the source from the complete channel list.
        assertEquals(channels.map { it.id }, LiveChannels.distinct(channels).map { it.id })
    }

    @Test fun focusedSportsUsesGuideCountryAndExplicitGroupLanguageWithoutAssumingBrandLanguage() {
        val groups = listOf(ChannelGroupEntity("sport", "Sport TV+", 0), ChannelGroupEntity("en", "English Sports", 1))
        val channels = listOf(
            channel(1, "Sky Sports 1", "skysports1.de", "sport"),
            channel(2, "ESPN 1", "espn1.fr", "sport"),
            channel(3, "Sky Sports 2", "skysports2.uk", "sport"),
            channel(4, "TNT Sports 1", group = "en"),
            channel(5, "Viaplay 1", "viaplay1.nl", "sport"),
            channel(6, "PLAY SPORTS 3", "playsports3.be", "sport"),
            channel(7, "ESPN1", "espn1.nl", "sport"),
        )
        assertEquals(listOf(5L, 6L, 7L, 3L, 4L), LiveChannels.sportsGuide(channels, groups, emptySet()).map { it.id })
    }

    @Test fun focusedSportsAllowsFamiliarSportsAliasesButDoesNotTurnGeneralFavoritesIntoSports() {
        val groups = listOf(ChannelGroupEntity("sport", "Sport TV+", 0), ChannelGroupEntity("nl", "Nederland", 1))
        val channels = listOf(
            channel(1, "Event feed 01", group = "sport"),
            channel(2, "Event feed 02", group = "sport"),
            channel(3, "NPO 1", "npo1.nl", "nl"),
            channel(4, "Sky Sports 1", "sky1.uk", "sport"),
            channel(5, "ESPN 1", "espn1.nl", "sport"),
            channel(6, "Viaplay 1", "viaplay1.nl", "sport"),
        )
        assertEquals(listOf(6L, 5L, 4L, 1L), LiveChannels.sportsGuide(channels, groups, setOf(1, 3, 6)).map { it.id })
    }

    @Test fun focusedSportsCarriesFamiliarityAcrossQualityCopiesWithoutMergingRegionalFeeds() {
        val groups = listOf(ChannelGroupEntity("sport", "Sport TV+", 0))
        val channels = listOf(
            channel(1, "Event feed 01 HD", "event1", "sport"),
            channel(2, "16K | Event feed 01", "event1", "sport"),
            channel(3, "ESPN 1 HD", "espn1.nl", "sport"),
            channel(4, "ESPN 1 4K", "espn1.nl", "sport"),
            channel(5, "ESPN 1 HD", "espn1.fr", "sport"),
        )
        val focused = LiveChannels.sportsGuide(channels, groups, setOf(1))
        assertEquals(listOf(4L, 2L), focused.map { it.id })
        assertEquals(listOf("ESPN 1", "Event feed 01"), focused.map { it.name })
    }

    @Test fun sharedStationLanguageKeepsBelgianAndExplicitForeignEvidenceConservative() {
        val languages = LiveChannelLanguage(listOf(ChannelGroupEntity("be", "Belgium Sports", 0), ChannelGroupEntity("nl", "Nederland Sports", 1)))
        assertEquals(3, languages.rank(channel(1, "TIPIK", "tipik.be", "nl")))
        assertEquals(2, languages.rank(channel(2, "Unidentified Sports", "unknown.be", "be")))
        assertEquals(0, languages.rank(channel(3, "PLAY SPORTS 3", "playsports3.be", "be")))
        assertEquals(3, languages.rank(channel(4, "Sky Sports 1", "sky1.de", "nl")))
    }
    @Test fun highlightsRequireImportanceOrFavoritesAndIgnoreEndedEvents() {
        val now = 1_000_000L
        val ch = channel(1, "NPO 1")
        val programmes = listOf(
            ProgrammeEntity(1, now - 100, now + 100, "Live shopping", null),
            ProgrammeEntity(1, now - 1000, now - 10, "Formula 1", null),
            ProgrammeEntity(1, now + 100, now + 1000, "Live Champions League: Ajax - PSV", null))
        assertEquals(1, selectHighlights(listOf(ch), programmes, emptySet(), now).size)
        assertEquals(2, selectHighlights(listOf(ch), programmes, setOf(1), now).size)
        assertEquals(0, eventPriority("Formula 1 highlights"))
    }
    @Test fun scoreboardMatchUsesDutchProviderChannelNotEspnBroadcaster() {
        val nl = channel(1, "Viaplay NL", "via.nl").copy(sort = 0)
        val en = channel(2, "Sky Sports", "sky.uk").copy(sort = 99)
        val score = SportScore("gp", "Qatar", 1000, "in", "Race", emptyList(), 1000, "Race")
        val programmes = listOf(ProgrammeEntity(2, 900, 4000, "Formula 1 Race", null), ProgrammeEntity(1, 800, 4000, "Formule 1 race", null))
        val cards = selectHighlights(listOf(nl, en), programmes, setOf(2), 1500, listOf(score))
        assertEquals(1, cards.size)
        assertEquals(nl.id, cards.single().channel.id)
    }
    @Test fun formulaOneSessionsAreNeverInterchangeable() {
        assertEquals("Qual", f1Session("Formule 1 GP Qatar: kwalificatie"))
        assertEquals("FP2", f1Session("F1 vrije training 2"))
        assertEquals("Sprint", f1Session("Formula 1 Sprint"))
        assertNull(f1Session("F1 race highlights"))
        val score = SportScore("q", "Qatar", 1000, "in", "Qual", emptyList(), 1000, "Qual")
        assertTrue(matchesScore(score, "F1 kwalificatie", 900, 2000))
        assertFalse(matchesScore(score, "F1 race", 900, 2000))
    }
    @Test fun scoreMatchingRequiresBothTeamsAndBroadcastTime() {
        val score = SportScore("1", "Ajax at PSV", 1000, "in", "2 – 1", listOf(listOf("Ajax"), listOf("PSV Eindhoven")), 1000)
        assertTrue(matchesScore(score, "Ajax - PSV Eindhoven", 900, 2000))
        assertFalse(matchesScore(score, "Ajax - PSV Eindhoven replay", 900, 2000))
        assertFalse(matchesScore(score, "Ajax documentary", 900, 2000))
        assertFalse(matchesScore(score, "Ajax - PSV Eindhoven", 3000000, 4000000))
    }

    @Test fun frenchStationsDoNotBecomeDutchBecauseTheyShareABelgianFolder() {
        val channels = listOf(channel(1, "TIPIK", "tipik.be", "be"), channel(2, "PLAY SPORTS 3", "playsports3.be", "be"), channel(3, "Sky Sports F1", "sky.uk", "uk"))
        val groups = listOf(ChannelGroupEntity("be", "Belgium", 0), ChannelGroupEntity("uk", "English Sports", 1))
        val programmes = channels.map { ProgrammeEntity(it.id, 900, 4000, "Live Formula 1 Race", null) }
        val cards = selectHighlights(channels, programmes, setOf(1), 1500, groups = groups)
        assertEquals(listOf(2L), cards.map { it.channel.id })
        assertTrue(selectHighlights(channels.take(1), programmes.take(1), setOf(1), 1500, groups = groups).isEmpty())
    }

    @Test fun englishCoverageWinsOverUnknownEvenWhenProviderOrdersItLast() {
        val channels = listOf(channel(1, "Mystery Sports", group = "other"), channel(2, "Race Channel", group = "uk"))
        val groups = listOf(ChannelGroupEntity("uk", "English Sport", 9))
        val programmes = channels.map { ProgrammeEntity(it.id, 900, 4000, "Live Formula 1 Race", null) }
        assertEquals(2L, selectHighlights(channels, programmes, emptySet(), 1500, groups = groups).single().channel.id)
    }

    @Test fun recapsAreExcludedEvenFromFavoriteChannels() {
        val ch = channel(1, "NPO 1")
        val titles = listOf("Formule 1, le résumé", "F1 review", "Formula 1 recap", "F1 rediffusion", "Eredivisie samenvattingen", "Eredivisie hoogtepunten", "NFL rewind")
        val programmes = titles.mapIndexed { i, title -> ProgrammeEntity(1, 900 + i.toLong(), 4000, title, null) }
        assertTrue(selectHighlights(listOf(ch), programmes, setOf(1), 1500).isEmpty())
        titles.forEach { assertEquals(it, 0, eventPriority(it)) }
    }

    @Test fun overlappingGenericGuideUpdatesCollapseButDifferentMatchesSurvive() {
        val channels = listOf(channel(1, "PLAY SPORTS 3", "play3.be"), channel(2, "PLAY SPORTS 3 HD", "play3.be"), channel(3, "ESPN 2", "espn2.nl"))
        val programmes = listOf(
            ProgrammeEntity(1, 1000, 5000, "Eredivisie", "Live: Ajax - PSV"),
            ProgrammeEntity(1, 1100, 5100, "Eredivisie", "Rechtstreeks verslag: Ajax - PSV"),
            ProgrammeEntity(2, 1200, 5200, "Eredivisie", "Live: Ajax - PSV"),
            ProgrammeEntity(3, 1000, 5000, "Eredivisie", "Live: AZ - Utrecht"),
            ProgrammeEntity(1, 6000, 9000, "Eredivisie", "Live: Ajax - PSV"),
        )
        val cards = selectHighlights(channels, programmes, emptySet(), 900)
        assertEquals(3, cards.size)
        val merged = cards.single { it.channel.id == 1L && it.programme.start == 1000L }
        assertEquals(5200L, merged.programme.stop)
        assertTrue(cards.any { it.programme.description == "Live: AZ - Utrecht" })
        assertTrue(cards.any { it.programme.start == 6000L })
    }

    @Test fun genericLeagueTitleMatchesTeamsInDescriptionWithoutBypassingReplayOrTimeChecks() {
        val score = SportScore("ajax-psv", "Ajax at PSV", 1000, "in", "2 – 1", listOf(listOf("Ajax"), listOf("PSV")), 1000)
        val programme = ProgrammeEntity(1, 900, 4000, "Eredivisie", "Verslag van de wedstrijd Ajax - PSV.")
        assertEquals(score, matchedScore(listOf(score), programme))
        assertNull(matchedScore(listOf(score), programme.copy(title = "Eredivisie samenvatting")))
        assertNull(matchedScore(listOf(score), programme.copy(description = "Een interview met Ajax.")))
        assertNull(matchedScore(listOf(score), programme.copy(start = 3000000, stop = 4000000)))
        val other = score.copy(id = "az-utrecht", teams = listOf(listOf("AZ"), listOf("Utrecht")))
        assertNull(matchedScore(listOf(score, other), programme.copy(description = "Ajax - PSV en AZ - Utrecht.")))
        val channels = listOf(channel(1, "ESPN 1", "espn.nl"), channel(2, "Sky Sports", "sky.uk"))
        val copies = listOf(programme, programme.copy(channelId = 2, title = "Ajax - PSV"))
        assertEquals(1, selectHighlights(channels, copies, emptySet(), 1500, listOf(score)).size)
    }

    @Test fun genericCurrentlyAiringSportsRequireAnIdentifiedMatchEvenOnFavorites() {
        val ch = channel(1, "ESPN 1", "espn.nl")
        val programmes = listOf("Eredivisie", "VriendenLoterij Eredivisie", "NFL", "Formule 1").map {
            ProgrammeEntity(1, 900, 4000, it, "Sport op televisie.")
        } + ProgrammeEntity(1, 901, 4000, "Eredivisie", "Verslag van de wedstrijd Ajax - PSV.")
        assertTrue(selectHighlights(listOf(ch), programmes, setOf(1), 1500).isEmpty())
        val show = ProgrammeEntity(1, 900, 4000, "My Life Is Murder", null)
        assertEquals(1, selectHighlights(listOf(ch), listOf(show), setOf(1), 1500).size)
    }

    @Test fun upcomingExplicitMatchRemainsUsefulWithoutScoreFeedCoverage() {
        val ch = channel(1, "ESPN 1", "espn.nl")
        val programme = ProgrammeEntity(1, 2000, 4000, "Eredivisie", "Rechtstreeks verslag van de wedstrijd N.E.C. - PSV uit de 14e speelronde.")
        assertEquals("N.E.C. – PSV", displayEventTitle(programme))
        assertEquals(1, selectHighlights(listOf(ch), listOf(programme), emptySet(), 1500).size)
        assertTrue(selectHighlights(listOf(ch), listOf(programme.copy(description = null)), emptySet(), 1500).isEmpty())
        assertTrue(selectHighlights(listOf(ch), listOf(programme.copy(description = "Hoogtepunten van N.E.C. - PSV.")), emptySet(), 1500).isEmpty())
    }

    @Test fun indexedScoreMatchingPreservesTimeBoundsAmbiguityAndFreshSnapshots() {
        val start = 10_000_000L
        val programme = ProgrammeEntity(1, start, start + 3_600_000, "Eredivisie", "Ajax - PSV")
        val score = SportScore("match", "Ajax at PSV", start - 30 * 60_000L, "in", "1 – 0", listOf(listOf("Ajax"), listOf("PSV")), start)
        val outside = (1..1000).map { score.copy(id = "old$it", starts = start - 3_600_000L - it) }
        val feed = outside + score + score.copy(id = "after", starts = programme.stop)
        assertEquals(score, matchedScore(feed, programme))
        assertEquals(score, matchedScore(feed, programme.copy(channelId = 99)))
        assertNull(matchedScore(feed + score.copy(id = "ambiguous", starts = start), programme))
        val refreshed = score.copy(detail = "2 – 0", fetchedAt = start + 30_000)
        assertEquals(refreshed, matchedScore(listOf(refreshed), programme))
    }
}
