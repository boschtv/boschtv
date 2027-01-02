package nl.boschtv.tv.sport

import java.time.Instant
import nl.boschtv.tv.data.sport.*
import nl.boschtv.tv.data.sport.EventState.DONE
import nl.boschtv.tv.data.sport.EventState.LIVE
import nl.boschtv.tv.data.sport.EventState.PRE
import org.junit.Assert.assertEquals
import org.junit.Test

class FinishedEarlyTest {
    private fun day(time: String) = Instant.parse("2027-01-02T$time:00Z").toEpochMilli()
    private fun item(key: String, title: String, subtitle: String?, from: String, to: String) = GuideItem(key, key, "NL", day(from), day(to), title, subtitle, null, "Sport")
    private fun session(from: String, to: String, vararg states: EventState) =
        Session(day(from), day(to), states.mapIndexed { i, s -> Bout("$from$i", Stage.ROUND, 1, day(from), s, null, null) })
    private fun darts(vararg s: Session) = Tournament("pdc", "World Darts Championship", SportKind.DARTS, null, listOf("world darts championship"), s.toList())
    private fun team(name: String) = Team(name, name, name, name.take(3).uppercase(), listOf(name), null, null)
    private fun match(id: String, home: String, away: String, from: String, state: EventState) =
        SportEvent(id, Sport.SOCCER, "ned.1", "Eredivisie", day(from), day(from) + 2 * 3_600_000L, state, "", team(home), team(away))

    private fun over(now: String, today: List<SportEvent>, tournaments: List<Tournament>, guide: List<GuideItem>): List<String> {
        val open = today + tournaments.flatMap { t ->
            t.sessions.filter { s -> s.bouts.any { it.state == LIVE } }.map { s -> SportEvent(t.id, Sport.TOURNAMENT, t.id, t.name, s.start, s.end, LIVE, "", tournament = t) }
        }
        return FinishedEarly.find(FinishedEarly.events(today, tournaments, day(now)), open, MatchFinder.find(open, guide), guide, day(now)).map { "${it.item.channelKey} ${it.item.title}" }
    }

    private val evening = item("viaplay", "World Darts Championship", null, "19:00", "23:00")

    @Test fun dartsPlayedBeforeTheGuideSaysSo() {
        assertEquals(listOf("viaplay World Darts Championship"), over("22:20", emptyList(), listOf(darts(session("19:00", "23:00", DONE, DONE))), listOf(evening)))
        assertEquals(emptyList<String>(), over("22:20", emptyList(), listOf(darts(session("19:00", "23:00", DONE, LIVE))), listOf(evening)))
        // Nothing is known of its matches.
        assertEquals(emptyList<String>(), over("22:20", emptyList(), listOf(darts(session("19:00", "23:00"))), listOf(evening)))
    }

    @Test fun theEveningSessionInTheSameProgramme() {
        val day = item("viaplay", "World Darts Championship", null, "12:30", "23:00")
        assertEquals(emptyList<String>(), over("17:30", emptyList(), listOf(darts(session("12:30", "17:00", DONE), session("19:00", "23:00", PRE))), listOf(day)))
    }

    @Test fun aRepeatIsNotFinishedButASecondPartIs() {
        val played = listOf(darts(session("19:00", "23:00", DONE)))
        val again = item("viaplay", "World Darts Championship", null, "22:00", "23:30")
        assertEquals(emptyList<String>(), over("22:20", emptyList(), played, listOf(again)))
        val first = item("viaplay", "World Darts Championship", null, "19:00", "22:00")
        assertEquals(listOf("viaplay World Darts Championship"), over("22:20", emptyList(), played, listOf(first, again)))
    }

    @Test fun aMatchAndTheNextOneInTheSameProgramme() {
        val one = match("1", "Ajax", "Feyenoord", "18:00", DONE)
        assertEquals(listOf("espn Ajax - Feyenoord"), over("20:05", listOf(one), emptyList(), listOf(item("espn", "Ajax - Feyenoord", null, "17:45", "20:30"))))
        val both = item("espn", "Eredivisie", "Ajax - Feyenoord, PSV - Utrecht", "17:45", "22:30")
        assertEquals(emptyList<String>(), over("20:05", listOf(one, match("2", "PSV", "Utrecht", "20:00", LIVE)), emptyList(), listOf(both)))
    }

    @Test fun tennisWhileAnotherTournamentStillPlays() {
        val guide = listOf(item("ziggo", "Tennis", null, "12:00", "18:00"))
        val brisbane = Tournament("a", "Brisbane International", SportKind.TENNIS, null, listOf("brisbane international", "brisbane"), listOf(session("12:00", "18:00", DONE)))
        val hongKong = Tournament("b", "Hong Kong Open", SportKind.TENNIS, null, listOf("hong kong open", "hong kong"), listOf(session("12:00", "18:00", LIVE)))
        assertEquals(emptyList<String>(), over("16:00", emptyList(), listOf(brisbane, hongKong), guide))
        assertEquals(listOf("ziggo Tennis"), over("16:00", emptyList(), listOf(brisbane), guide))
    }
}
