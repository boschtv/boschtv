package nl.boschtv.tv.data.sport

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import nl.boschtv.tv.core.GuideGenre
import nl.boschtv.tv.core.Language
import nl.boschtv.tv.data.Latest
import nl.boschtv.tv.data.LiveChannel
import nl.boschtv.tv.data.LiveChannels
import nl.boschtv.tv.data.Prefs
import nl.boschtv.tv.data.db.Airing
import nl.boschtv.tv.data.db.AppDatabase
import nl.boschtv.tv.data.db.ProgrammeEntity

/**
 * Today's matches and races (ESPN) with the channels that show them (the guide): one match, many
 * versions, the viewer's own language first. What the Live TV page's sport row and the score in the
 * channel banner come from.
 */
class LiveSport(private val espn: Espn, private val f1: F1Api, private val darts: Darts, private val boxing: Boxing, private val db: AppDatabase, private val live: LiveChannels, private val prefs: Prefs, private val follows: () -> List<Follow> = { emptyList() }) {
    /** [guess]: the guide names only the league; the match may be on this channel or another of the round's. */
    data class Version(val channel: LiveChannel, val language: String?, val start: Long, val stop: Long, val guess: Boolean = false, val switching: Boolean = false,
                       /** Until when it is taken to be on this channel: later than the guide's [stop] when the match runs late. */
                       val until: Long = stop,
                       /** The picture the guide has of it on this channel. */
                       val image: String? = null) {
        /** The channel's name as it is shown: a pay-per-view channel without the event it carries. */
        val name: String get() = EventChannels.channelName(channel.name)
    }
    data class Match(val event: SportEvent, val versions: List<Version>,
                     /** A Grand Prix: the sessions of the weekend that were on before this one and can be watched again. */
                     val earlier: List<Match> = emptyList(),
                     /** Channels that only name its league, next to the ones that do show it: they may have it too. */
                     val maybe: List<Version> = emptyList()) {
        /** Which channel shows it is not known for sure: the tile says so, and OK offers them all. */
        val unsure: Boolean get() = versions.any { it.guess }
        /** The channel to watch it on: the first in the viewer's language that is on air. */
        val best: Version get() = versions.first()
        /** Over: what its channels show now is something else. */
        val over: Boolean get() = event.state == EventState.DONE
        /** A tournament or a Grand Prix: more than one thing to watch, so its tile opens all of it. */
        val whole: Boolean get() = event.tournament != null || event.f1 != null
        /**
         * The guide's picture of a tournament: its own poster, from the first channel that has one. None for a match
         * (its clubs are its picture) or a night known only by its two fighters.
         */
        val picture: String? get() = if (event.tournament?.known == true) versions.firstNotNullOfOrNull { it.image } else null
        /** On the channel now: its channel has begun, or is about to while the match is being played. */
        fun onAir(now: Long = System.currentTimeMillis()): Boolean = !over && best.start <= now + if (event.state == EventState.LIVE) SOON else 0L
        /** [v] shows something else still, also when the match itself is on already. */
        fun later(v: Version, now: Long = System.currentTimeMillis()): Boolean = !over && v.start > now + if (onAir(now)) SOON else 0L
        /**
         * The channels to switch between while watching it on [family]: all that show it now, then the ones that may
         * ([Version.guess]), or none when there is nothing to switch to.
         */
        fun channelsNow(family: String?, now: Long = System.currentTimeMillis()): List<Version> {
            val on = (versions + maybe).filter { it.start <= now && it.until > now }.sortedBy { it.guess }
            return if (on.size > 1 && on.any { it.channel.family == family }) on else emptyList()
        }
        /** Where a finished match can be watched from the start: the first of its channels with catch-up. */
        val again: Version? get() = versions.firstOrNull { it.channel.archive }
    }

    /** Its own: a lookup goes on when the page that asked for it is gone. And off the main thread, with a guide of tens of thousands. */
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default + nl.boschtv.tv.keepRunning)
    private val day = Latest(scope, keep = 60_000L, retry = 10_000L, none = emptyList<Match>(), failed = { android.util.Log.w("BoschTV", "sport: ${it.message}") }) { find(it) }

    /** The day's events worth showing, best first (the clubs and drivers you follow before all else), each with the channels that carry it. Never throws. */
    suspend fun today(now: Long = System.currentTimeMillis()): List<Match> = Follows.first(day.get(now), follows()) { it.event }

    /** What is on a channel ([family]) from [start] to [stop] by the guide, while the match or session it shows is over; [next]: what the guide has after it. */
    data class Finished(val event: SportEvent, val family: String, val start: Long, val stop: Long, val next: ProgrammeEntity?)

    private val finished = kotlinx.coroutines.flow.MutableStateFlow(emptyList<Finished>())
    /** The programmes that are finished before their time ([FinishedEarly]), as of today's list. */
    val over: kotlinx.coroutines.flow.StateFlow<List<Finished>> = finished

    /** Whether today's list could be made the last time: if not, ask again soon. */
    val settled: Boolean get() = day.settled

    /**
     * Where the Formula 1 season stands: the sessions of this weekend, and the championship. Straight from the
     * scoreboard, not from what a channel shows: Formula 1's own channels have no guide to find a session in.
     */
    suspend fun race(now: Long = System.currentTimeMillis()): RaceBoard = coroutineScope {
        val weekend = async { runCatching { espn.events().filter { it.sport == Sport.F1 } }.getOrDefault(emptyList()) }
        val standings = async { runCatching { espn.f1Standings() }.getOrNull() }
        val last = async { runCatching { f1.lastRace() }.getOrNull() }
        val season = async { runCatching { f1.season() }.getOrDefault(emptyList()) }
        RaceBoard(weekend.await(), standings.await(), now, last.await(), season.await())
    }

    /** A match shown again after it was played: the guide says only "UEFA Europa League". */
    data class Repeat(val event: SportEvent, val channel: LiveChannel, val start: Long, val stop: Long)

    private val again = Latest(scope, keep = 10 * 60_000L, retry = 60_000L, none = emptyList<Repeat>(), failed = { android.util.Log.w("BoschTV", "sport repeats: ${it.message}") }) { findRepeats(it) }

    /** Repeats of matches of the last three days, on from three hours ago to twelve hours ahead. Never throws. */
    suspend fun repeats(now: Long = System.currentTimeMillis()): List<Repeat> = again.get(now)

    /** The repeat on [family] between [start] and [stop], if what is on there is a match shown again. */
    suspend fun repeatOn(family: String, start: Long, stop: Long): Repeat? =
        repeats().firstOrNull { it.channel.family == family && it.start < stop && it.stop > start }

    /**
     * Whether a match ("Ajax - PSV") was or is on under the same name hours before [a]: then [a] shows it again. Not
     * for a title that names its sport: a tournament has one name for all its days ("Darts - World Championship").
     */
    suspend fun shownBefore(a: Airing): Boolean =
        MatchFinder.twoSides(a.title) && SportTile.kindOf(emptyList(), a.title) == null &&
            db.channels().airingsOf(a.title, a.start - 48 * 3_600_000L, 24).any { it.start <= a.start - 3 * 3_600_000L && it.stop - it.start >= 40 * 60_000L }

    private suspend fun findRepeats(now: Long): List<Repeat> {
        val today = java.time.LocalDate.now()
        val played = (0L..2L).flatMap { espn.events(today.minusDays(it)) }
            .filter { it.sport == Sport.SOCCER && it.state == EventState.DONE }.distinctBy { it.id }
        if (played.isEmpty()) return emptyList()
        val content = prefs.content()
        val snap = live.snapshot()
        val guide = db.channels().airings(now - 3 * 3_600_000L, now + 12 * 3_600_000L, 0L, GuideGenre.ADULT or GuideGenre.KIDS or GuideGenre.NEWS, 60_000).map { a ->
            GuideItem(a.family.ifEmpty { a.channelId.toString() }, a.channelName, content.countryOf(a.family)?.code, a.start, a.stop, a.title, a.subtitle, a.description, a.categories?.replace('|', ' '))
        }
        val found = MatchFinder.repeats(played, guide).mapNotNull { (item, e) ->
            val ch = snap.byFamily[item.channelKey] ?: item.channelKey.toLongOrNull()?.let(snap::of) ?: return@mapNotNull null
            Repeat(e, ch, item.start, item.stop)
        }
        android.util.Log.i("BoschTV", "sport: ${played.size} played, ${found.size} repeats: " + found.take(10).joinToString { "${it.event.title} (${it.channel.name} ${java.text.SimpleDateFormat("HH:mm", java.util.Locale.ROOT).format(it.start)})" })
        return found
    }

    /** The match on a channel at [at] (its score goes in the banner), if the channel shows one. */
    suspend fun onChannel(family: String, at: Long = System.currentTimeMillis()): Match? = on(today(), family, at)

    /** The same from the last list there was, without waiting for a new one: a channel that opens knows at once what it can switch to. */
    fun knownOn(family: String, at: Long = System.currentTimeMillis()): Match? = on(Follows.first(day.known, follows()) { it.event }, family, at)

    private fun on(list: List<Match>, family: String, at: Long): Match? =
        list.firstOrNull { m -> m.versions.any { it.channel.family == family && it.start <= at && it.until > at } }
            // A channel that only names the league: this match, if it is the only one it can be.
            ?: list.filter { m -> m.maybe.any { it.channel.family == family && it.start <= at && it.until > at } }.singleOrNull()

    /** Goals, cards and the numbers of a soccer match; null when ESPN has none (yet) or can't be reached. */
    suspend fun stats(m: Match): MatchStats? = runCatching { espn.summary(m.event) }.getOrNull()

    /** The numbers of a basketball, American football, ice hockey or rugby game; null when ESPN has none (yet) or can't be reached. */
    suspend fun game(m: Match): GameStats? = runCatching { espn.game(m.event) }.getOrNull()

    /** A goal or a card of a match on one of the viewer's channels with catch-up: one line of the Replays list. */
    data class MatchMoment(val match: Match, val moment: Moment, val channel: LiveChannel) {
        /** The same moment from one minute to the next, as the list is refreshed. */
        val key: String get() = "${match.event.id}|${moment.kind}|${moment.minute}|${moment.player}"
    }

    /** Every goal and card so far in today's soccer matches that can be watched again (your own clubs first, then the matches being played). */
    suspend fun moments(): List<MatchMoment> = MomentList.sorted(today().filter { it.event.sport == Sport.SOCCER && it.event.state != EventState.PRE }, follows()) { it.event }
        .flatMap { m ->
            val ch = m.versions.firstOrNull { it.channel.archive }?.channel ?: return@flatMap emptyList()
            m.event.moments.map { MatchMoment(m, it, ch) }
        }

    /** When [mm] happened, by the clock: the scoreboard has only the minute, the match's summary the time. */
    suspend fun timeOf(mm: MatchMoment): Long? = mm.moment.at ?: stats(mm.match)?.moments
        ?.firstOrNull { it.kind == mm.moment.kind && it.minute == mm.moment.minute && (mm.moment.player.isBlank() || it.player == mm.moment.player) }?.at

    /** A boxing night from the guide with its fights, when Wikipedia has a page about it; any other tournament as it is. */
    suspend fun night(t: Tournament): Tournament = boxing.night(t)?.tour ?: t

    /** What is known about one fight of [t]: of the UFC every one, of a boxing night the main event. */
    suspend fun fight(t: Tournament, b: Bout): Fight? =
        if (t.id.startsWith("ufc.")) espn.fight(t, b) else boxing.night(t)?.takeIf { it.tour.sessions.first().bouts.last().id == b.id }?.main

    /** Photos of darts players or boxers, by name. */
    suspend fun faces(names: Collection<String>, trade: Trade = Trade.DARTS): Map<String, Face> = runCatching { darts.faces(names, trade) }.getOrDefault(emptyMap())

    /** The match again with its latest score and clock (today's list is refreshed once a minute). */
    suspend fun fresh(m: Match): Match {
        today().firstOrNull { it.event.id == m.event.id }?.let { return it }
        // Opened from the Stats page it need not be on any channel: then its league has the score.
        val league = Leagues.of(m.event.league)?.takeIf { hasStats(m.event) && m.event.state != EventState.DONE } ?: return m
        return matches(league).firstOrNull { it.id == m.event.id }?.let { m.copy(event = it) } ?: m
    }

    /** The clubs of [league], to follow one. */
    suspend fun teams(league: League): List<Team> = runCatching { espn.teams(league) }.getOrDefault(emptyList())

    /** The tables of [league], what it plays this round, and what it played lately and plays soon. Empty when there is nothing. */
    suspend fun tables(league: League): List<TableGroup> = runCatching { espn.tables(league) }.getOrDefault(emptyList())
    suspend fun round(league: League): List<SportEvent> = runCatching { espn.round(league) }.getOrDefault(emptyList())
    suspend fun matches(league: League): List<SportEvent> = runCatching { espn.matches(league) }.getOrDefault(emptyList())

    /** The darts world championship, while there is one to show. */
    suspend fun worlds(now: Long = System.currentTimeMillis()): Tournament? = runCatching { darts.worlds(now) }.getOrNull()

    /** The leagues of [kind] the followed clubs play in: by code, with the name of the club. */
    suspend fun leaguesOf(kind: SportKind, follows: List<Follow>): Map<String, String> = coroutineScope {
        val clubs = follows.filter { it.key.startsWith("${kind.name}:") }.associate { it.key to it.name }
        if (clubs.isEmpty()) return@coroutineScope emptyMap()
        StatsLeagues.of(kind).map { l -> async { teams(l).firstNotNullOfOrNull { t -> clubs[Follows.key(kind, t)] }?.let { l.code to it } } }.mapNotNull { it.await() }.toMap()
    }

    /** Every match and session of today by the scoreboard, on a channel of the viewer or not; past midnight also last night's football. */
    suspend fun todays(now: Long = System.currentTimeMillis()): List<SportEvent> = coroutineScope {
        val late = async { lateOnes(now) }
        runCatching { espn.events() }.getOrDefault(emptyList()) + late.await()
    }

    /** The clubs in [follows] with the leagues each plays in. */
    suspend fun clubs(follows: List<Follow>): List<Club> = coroutineScope {
        Clubs.of(follows).map { club ->
            async {
                val found = StatsLeagues.of(club.kind).map { l -> async { teams(l).firstOrNull { Follows.key(club.kind, it) == club.key }?.let { l to it } } }.awaitAll().filterNotNull()
                val team = found.firstOrNull()?.second
                club.copy(name = team?.shortName ?: club.name, logo = team?.logo ?: club.logo, color = SportTile.colours(team, null).first, leagues = Clubs.ownFirst(found.map { it.first }))
            }
        }.awaitAll()
    }

    /** Where [club] stands in the first of its leagues with a table. */
    suspend fun place(club: Club): ClubPlace? = club.leagues.firstNotNullOfOrNull { l ->
        tables(l).flatMap { it.rows }.firstOrNull { it.teamId == club.id }?.let { ClubPlace(l, it) }
    }

    /** What [club] played and plays this season. Today's match as the scoreboard has it: with its clock and score. */
    suspend fun season(club: Club): List<SportEvent> = coroutineScope {
        val today = async { todays() }
        val all = runCatching { espn.season(club) }.getOrDefault(emptyList())
            .ifEmpty { club.leagues.map { l -> async { matches(l) } }.awaitAll().flatten() }
        (today.await() + all).filter(club::plays).distinctBy { it.id }.sortedBy { it.start }
    }

    /** The players of [club], from the first of its leagues that has them. */
    suspend fun squad(club: Club): List<Member> =
        club.leagues.firstNotNullOfOrNull { l -> runCatching { espn.squad(l, club) }.getOrDefault(emptyList()).ifEmpty { null } }.orEmpty()

    /** Football that began late yesterday is on after midnight too, and the scoreboard goes by the day. */
    private suspend fun lateOnes(now: Long): List<SportEvent> {
        val clock = java.time.Instant.ofEpochMilli(now).atZone(java.time.ZoneId.systemDefault())
        return if (clock.hour >= 4) emptyList() else runCatching { espn.events(clock.toLocalDate().minusDays(1)) }.getOrDefault(emptyList()).filter { it.sport == Sport.SOCCER }
    }

    private suspend fun find(now: Long): List<Match> = coroutineScope {
        val other = async { runCatching { espn.tournaments(now) }.getOrDefault(emptyList()) }
        val worlds = async { runCatching { darts.worlds(now) }.getOrNull() }
        val late = async { lateOnes(now) }
        val scores = runCatching { espn.events() }
        val tournaments = other.await() + listOfNotNull(worlds.await())
        // Nothing from anywhere is no answer: the last list stays, and it is asked again soon.
        if (tournaments.isEmpty()) scores.getOrThrow()
        val today = scores.getOrDefault(emptyList()) + late.await()
        val content = prefs.content()
        val snap = live.snapshot()
        val scoreboard = SportRanking.rank(today + tournaments.mapNotNull { it.event(now) }, now)
        val from = minOf(now, scoreboard.minOfOrNull { it.start } ?: now) - 60 * 60_000L
        val to = maxOf(now + 12 * 3_600_000L, scoreboard.maxOfOrNull { if (it.sport == Sport.TOURNAMENT) it.end else it.start } ?: now) + 60 * 60_000L
        // What pay-per-view channels say in their names, and every programme in that window, not only those marked
        // as sport: a provider's guide often has no categories.
        val guide = snap.all.mapNotNull { EventChannels.read(it.family, it.main.name, content.countryOf(it.family)?.code, now) } + guide(from, to, content)
        val nights = FightNight.nights(guide, tournaments.filter { it.kind == SportKind.FIGHTING }, now)
        val events = if (nights.isEmpty()) scoreboard else SportRanking.rank(scoreboard + nights.mapNotNull { it.event(now) }, now)
        if (events.isEmpty()) { finished.value = emptyList(); android.util.Log.i("BoschTV", "sport: no events"); return@coroutineScope emptyList() }
        val viewer = if (content.home == Language.FLEMISH) "nl-BE" else content.home.iso
        val then = content.steps.drop(1).map { it.iso }
        // Matches no programme names, only their league (a full round on one night): its channels, marked as a guess.
        val versions = MatchFinder.all(events, guide, viewer, then)
        android.util.Log.i("BoschTV", "sport: ${events.size} events, ${guide.size} programmes, ${versions.size} shown")
        finished.value = FinishedEarly.find(FinishedEarly.events(today, tournaments, now), events, versions, guide, now).mapNotNull { (e, item) ->
            val ch = snap.byFamily[item.channelKey] ?: item.channelKey.toLongOrNull()?.let(snap::of) ?: return@mapNotNull null
            Finished(e, ch.family, item.start, item.stop, after(ch, item))
        }
        val found = events.mapNotNull { e ->
            val all = onChannels(versions[e.id].orEmpty(), snap).ifEmpty { return@mapNotNull null }
            val (maybe, sure) = all.partition { it.guess }
            val list = sure.ifEmpty { maybe }
            Match(e, if (e.state == EventState.LIVE) onNowFirst(runningLate(list, now), now) else list, maybe = if (sure.isEmpty()) emptyList() else maybe)
        }
        weekend(found, today, now, snap, content, viewer, then)
    }

    private suspend fun guide(from: Long, to: Long, content: nl.boschtv.tv.core.ContentPrefs): List<GuideItem> =
        db.channels().airings(from, to, 0L, GuideGenre.ADULT or GuideGenre.KIDS or GuideGenre.NEWS, 60_000).map { a ->
            GuideItem(a.family.ifEmpty { a.channelId.toString() }, a.channelName, content.countryOf(a.family)?.code, a.start, a.stop, a.title, a.subtitle, a.description, a.categories?.replace('|', ' '), image = a.image)
        }

    /** What the guide has after [item], from what is stored: nothing is asked of the provider. A second part under the same name is no other programme. */
    private suspend fun after(ch: LiveChannel, item: GuideItem): ProgrammeEntity? = ch.copies.firstNotNullOfOrNull { copy ->
        db.channels().programmes(copy.id, item.stop - 60_000L, 6).firstOrNull { it.start >= item.stop - 60_000L && (it.title != item.title || it.subtitle != item.subtitle) }
    }

    private fun onChannels(list: List<EventVersion>, snap: LiveChannels.Snapshot): List<Version> = list.mapNotNull { v ->
        val ch = snap.byFamily[v.channelKey] ?: v.channelKey.toLongOrNull()?.let(snap::of) ?: return@mapNotNull null
        Version(ch, v.language, v.start, v.stop, v.guess, v.switching, image = v.image)
    }.distinctBy { it.channel.family }

    /** The channels of a session that is over don't change: looked up once. */
    private val sessionsOver = java.util.concurrent.ConcurrentHashMap<String, List<Version>>()

    /**
     * A Grand Prix is one tile: the session that is on, else the next, else the last. The ones before it are in the
     * tile to watch again, as far as a channel has them.
     */
    private suspend fun weekend(found: List<Match>, today: List<SportEvent>, now: Long, snap: LiveChannels.Snapshot, content: nl.boschtv.tv.core.ContentPrefs, viewer: String, then: List<String>): List<Match> {
        val sessions = found.filter { it.event.sport == Sport.F1 }
        if (sessions.isEmpty()) return found
        val shown = sessions.filter { !it.over }.minByOrNull { it.event.start } ?: sessions.maxBy { it.event.start }
        val before = today.filter { it.sport == Sport.F1 && it.state == EventState.DONE && it.id != shown.event.id && now - it.start < 3 * 86_400_000L }.sortedByDescending { it.start }
        val earlier = before.mapNotNull { e ->
            val list = sessionsOver[e.id] ?: onChannels(MatchFinder.find(listOf(e), guide(e.start - 60 * 60_000L, e.start + 60 * 60_000L, content), viewer, then)[e.id].orEmpty(), snap).also { sessionsOver[e.id] = it }
            Match(e, list).takeIf { it.again != null }
        }
        return found.filter { it.event.sport != Sport.F1 || it === shown }.map { if (it === shown) it.copy(earlier = earlier) else it }
    }

    companion object {
        /** What is finished on [family] of the programme on from [start] to [stop]. */
        fun finishedOn(list: List<Finished>, family: String?, start: Long, stop: Long): Finished? =
            if (family == null) null else list.firstOrNull { it.family == family && it.start < stop && it.stop > start }

        /** A channel this close to its start is as good as on. */
        private const val SOON = 10 * 60_000L

        /** Whether [e] has a panel with its numbers: football, basketball, American football, ice hockey and rugby. */
        fun hasStats(e: SportEvent): Boolean = e.sport == Sport.SOCCER || Leagues.of(e.league)?.let { Game.has(it.kind) } == true

        /** The channels that show it at [now] before those that start later or are done with it; further as they were. */
        fun onNowFirst(list: List<Version>, now: Long): List<Version> = list.sortedBy { if (it.start <= now && it.until > now) 0 else 1 }

        /**
         * The channels of a match that is being played at [now], when the guide says some are done with it: a match takes
         * as long as it takes. A channel that was among the last to show it is taken to show it still; one that stopped
         * long before the others is not.
         */
        fun runningLate(list: List<Version>, now: Long): List<Version> {
            val last = list.filter { !it.guess }.maxOfOrNull { minOf(it.stop, now) } ?: return list
            return list.map { if (it.stop <= now && !it.guess && last - it.stop <= 90 * 60_000L && now - it.stop <= 4 * 3_600_000L) it.copy(until = now + 15 * 60_000L) else it }
        }
    }
}
