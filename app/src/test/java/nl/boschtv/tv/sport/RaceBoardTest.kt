package nl.boschtv.tv.sport

import com.squareup.moshi.JsonReader
import nl.boschtv.tv.core.CameraKind
import nl.boschtv.tv.core.CameraOn
import nl.boschtv.tv.core.RaceCamera
import nl.boschtv.tv.core.RaceTeam
import nl.boschtv.tv.core.asObj
import nl.boschtv.tv.data.sport.Circuits
import nl.boschtv.tv.data.sport.Driver
import nl.boschtv.tv.data.sport.DriverSeason
import nl.boschtv.tv.data.sport.EventState
import nl.boschtv.tv.data.sport.F1ApiParser
import nl.boschtv.tv.data.sport.F1Session
import nl.boschtv.tv.data.sport.F1Standings
import nl.boschtv.tv.data.sport.RaceBoard
import nl.boschtv.tv.data.sport.RaceFinish
import nl.boschtv.tv.data.sport.SessionKind
import nl.boschtv.tv.data.sport.Sport
import nl.boschtv.tv.data.sport.SportEvent
import nl.boschtv.tv.data.sport.Standing
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RaceBoardTest {
    private val hour = 3600_000L
    private fun session(kind: SessionKind, start: Long, state: EventState, vararg order: String) = SportEvent(
        id = "$kind", sport = Sport.F1, league = "f1", leagueName = "Formula 1", start = start, end = start + 2 * hour, state = state, clock = "",
        f1 = F1Session("Test Grand Prix", kind, 0, "$kind", null, order.mapIndexed { i, n -> Driver(i + 1, n, n, null) }))
    private val standings = F1Standings(listOf(Standing(1, "Lando Norris", "NOR", 423), Standing(2, "Max Verstappen", "VER", 421),
        Standing(3, "Kimi Antonelli", "ANT", 150), Standing(4, "George Russell", "RUS", 140)), emptyList())
    private fun camera(name: String) = CameraOn(RaceCamera(CameraKind.DRIVER, name.take(3).uppercase(), name, RaceTeam.WILLIAMS), name)
    private val cameras = listOf("Bearman", "Russel", "Norris", "Verstappen").map(::camera)

    @Test fun `the session on now sets the order, the championship the points`() {
        val board = RaceBoard(listOf(session(SessionKind.QUALIFYING, 0, EventState.DONE, "Lando Norris"),
            session(SessionKind.RACE, 24 * hour, EventState.LIVE, "Max Verstappen", "Oliver Bearman", "Lando Norris")), standings, 25 * hour)
        assertTrue(board.running)
        assertEquals(listOf("Verstappen", "Bearman", "Norris", "Russel"), board.grid(cameras).map { it.first.channel })
        val max = board.spot("VERSTAPPEN")!!
        assertEquals(listOf(1, 2, 421), listOf(max.position, max.rank, max.points))
        assertNull(board.spot("Bearman")!!.points)
        assertNull(board.spot("Hamilton"))
    }

    @Test fun `with nothing on, the championship sets the order`() {
        val board = RaceBoard(listOf(session(SessionKind.QUALIFYING, 0, EventState.DONE, "Max Verstappen"), session(SessionKind.RACE, 24 * hour, EventState.PRE)), standings, 10 * hour)
        assertNull(board.session)
        assertFalse(board.running)
        assertEquals(SessionKind.QUALIFYING, board.shown!!.f1!!.kind)
        // Misspelt, and still found; one without points comes last.
        assertEquals(listOf("Norris", "Verstappen", "Russel", "Bearman"), board.grid(cameras).map { it.first.channel })
    }

    @Test fun `a session counts from a little before the start until a while after the end`() {
        val race = session(SessionKind.RACE, 24 * hour, EventState.PRE)
        for ((now, on) in listOf(23 * hour to false, 24 * hour - 10 * 60_000L to true, 27 * hour to true, 28 * hour to false))
            assertEquals("$now", on, RaceBoard(listOf(race), null, now).session != null)
    }

    @Test fun `where the photo of a driver is`() {
        val base = "https://media.formula1.com/content/dam/fom-website/drivers/"
        assertEquals(base + "M/MAXVER01_Max_Verstappen/maxver01.png.transform/2col/image.png", RaceBoard.photo("Max Verstappen"))
        assertEquals(base + "S/SERPER01_Sergio_Perez/serper01.png.transform/3col/image.png", RaceBoard.photo("Sergio Pérez", 3))
        assertEquals(base + "K/ANDANT01_Kimi_Antonelli/andant01.png.transform/2col/image.png", RaceBoard.photo("Kimi Antonelli"))
        assertNull(RaceBoard.photo("Verstappen"))
    }

    @Test fun `a circuit is found by its own name or by that of the race`() {
        assertEquals(Circuits.of("Yas Marina Circuit", ""), Circuits.of(null, "Abu Dhabi Grand Prix"))
        assertTrue(Circuits.of("Yas Marina Circuit", "")!!.points.size > 20)
        assertNull(Circuits.of("Nowhere Raceway", "Test Grand Prix"))
        for (c in Circuits.all) assertTrue(c.name, c.points.all { (x, y) -> x in 0..c.width && y in 0..c.height })
    }

    private fun json(name: String) = JsonReader.of(Buffer().writeUtf8(javaClass.getResource("/espn/$name.json")!!.readText())).readJsonValue().asObj()!!

    @Test fun `what a race's outcome says`() {
        val race = F1ApiParser.race(json("f1api-race"))!!
        assertEquals(java.time.Instant.parse("2026-12-06T13:00:00Z").toEpochMilli(), race.start)
        assertEquals(listOf(
            RaceFinish("Verstappen", 4, "1:27:36.635", 0, "1:27.335", false),
            RaceFinish("Piastri", 5, "+1.672", 0, "1:28.070", false),
            RaceFinish("Kimi Antonelli", 2, "+2.315", 0, "1:28.226", false),
            RaceFinish("Pérez", 22, null, 2, "1:30.157", false),
            RaceFinish("Lindblad", 9, null, 0, null, true),
            RaceFinish("Bottas", 21, null, 0, "1:31.568", true)), race.finishes)
        assertEquals(listOf(
            DriverSeason("Kimi Antonelli", RaceTeam.MERCEDES, 10), DriverSeason("Verstappen", RaceTeam.RED_BULL, 5),
            DriverSeason("Lawson", RaceTeam.RACING_BULLS, 0), DriverSeason("Bortoleto", RaceTeam.AUDI, 0),
            DriverSeason("Bottas", RaceTeam.CADILLAC, 0)), F1ApiParser.season(json("f1api-season")))
    }

    @Test fun `the outcome belongs to its own race`() {
        val result = F1ApiParser.race(json("f1api-race"))!!
        val names = arrayOf("Max Verstappen", "Oscar Piastri", "Kimi Antonelli", "Sergio Pérez", "Valtteri Bottas")
        val season = F1ApiParser.season(json("f1api-season"))!!
        fun board(kind: SessionKind, start: Long, state: EventState) = RaceBoard(listOf(session(kind, start, state, *names)), standings, start + 24 * hour, result, season)
        val board = board(SessionKind.RACE, result.start - hour, EventState.DONE)
        assertEquals("+1.672", board.finish("Oscar Piastri")!!.time)
        assertEquals(listOf(3, 3, -1, 18, null), names.map { board.gained(it) })
        // To the car ahead: 2.315 less 1.672. Laps down or out: not known.
        assertEquals(listOf("1:27:36.635", "+1.672", "+0.643", null, null), names.map { board.interval(it) })
        assertEquals("Verstappen", board.fastest!!.name)
        assertEquals("Pérez" to 18, board.climber!!.let { it.first.name to it.second })
        assertEquals(10, board.wins("Kimi Antonelli"))
        assertEquals(RaceTeam.RED_BULL, board.team("Max Verstappen"))
        for (other in listOf(board(SessionKind.RACE, result.start + 7 * 24 * hour, EventState.DONE), board(SessionKind.RACE, result.start, EventState.LIVE),
            board(SessionKind.QUALIFYING, result.start, EventState.DONE))) {
            assertNull(other.finish("Oscar Piastri"))
            assertNull(other.fastest)
        }
    }
}
