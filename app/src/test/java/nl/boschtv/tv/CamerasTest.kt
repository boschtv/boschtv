package nl.boschtv.tv

import nl.boschtv.tv.core.CameraKind
import nl.boschtv.tv.core.Cameras
import nl.boschtv.tv.core.ChannelCopies
import nl.boschtv.tv.core.RaceCamera
import nl.boschtv.tv.core.RaceTeam
import nl.boschtv.tv.core.Titles
import nl.boschtv.tv.core.Voice
import nl.boschtv.tv.core.VoiceKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CamerasTest {
    /** As the player has it: the name after the channel rules. */
    private fun read(raw: String) = Cameras.read(ChannelCopies.base(Titles.channel(raw)))
    private fun driver(code: String, name: String, team: RaceTeam) = RaceCamera(CameraKind.DRIVER, code, name, team)

    @Test fun `a driver has a code, a name and a team`() {
        assertEquals(driver("VER", "Verstappen", RaceTeam.RED_BULL), read("F1 TV┃ VER VERSTAPPEN ┃ RED BULL RACING"))
        assertEquals(driver("ALB", "Albon", RaceTeam.WILLIAMS), read("DE┃ F1 TV PRO | ALB ALBON | WILLIAMS"))
        assertEquals(driver("BOR", "Bortoleto", RaceTeam.AUDI), read("F1 TV┃ BOR BORTOLETO┃ SAUBER / AUDI"))
        assertEquals(driver("OCO", "Ocon", RaceTeam.HAAS), read("F1 TV┃ OCO OCON ┃ HAASTEAM"))
    }

    @Test fun `the code in front is no part of the name, a first name is`() {
        assertEquals(driver("ANT", "Kimi Antonelli", RaceTeam.MERCEDES), read("F1 TV┃ ANT KIMI ANTONELLI ┃ MERCEDES"))
        assertEquals(driver("ANT", "Kimi Antonelli", RaceTeam.MERCEDES), read("F1 TV PRO | KIMI ANTONELLI | MERCEDES"))
        assertEquals(driver("RUS", "Russel", RaceTeam.MERCEDES), read("UK┃ RUSS RUSSEL | MERCEDES"))
        assertEquals(driver("PIA", "Piastri", RaceTeam.MCLAREN), read("F1 TV┃ OSC PIASTRI ┃ MCLAREN"))
        assertEquals(driver("VER", "Max Verstappen", RaceTeam.RED_BULL), read("F1 TV┃ MAX VERSTAPPEN ┃ RED BULL"))
    }

    @Test fun `teams are found under their old and misspelt names`() {
        assertEquals(RaceTeam.RACING_BULLS, read("TSU TSUNODA | RACIG BULLS")?.team)
        assertEquals(RaceTeam.RACING_BULLS, read("F1 TV┃ HAD HADJAR ┃ ALPHA TAURI")?.team)
        assertEquals(RaceTeam.SAUBER, read("HUL HULKENBERG | KICK SAUBER")?.team)
    }

    @Test fun `the other pictures of a race`() {
        assertEquals(CameraKind.DATA, read("DATA CHANNEL")?.kind)
        assertEquals(CameraKind.DATA, read("VIAPLAY TIMING HD")?.kind)
        assertEquals(CameraKind.MAP, read("MAP TRACKER")?.kind)
        assertEquals(CameraKind.MAP, read("DRIVER TRACKER")?.kind)
        assertEquals(CameraKind.MAP, read("VIAPLAY TRACK POSITIONING HD")?.kind)
        assertEquals(CameraKind.ONBOARDS, read("VIAPLAY ONBOARD MIXED HD")?.kind)
        assertEquals(CameraKind.MAIN, read("F1 TV┃ F1 TV PRO HD [NL]")?.kind)
        assertEquals(CameraKind.MAIN, read("VIAPLAY FORMULE 1 HD")?.kind)
        assertEquals(CameraKind.MAIN, read("SKY SPORTS F1 FHD")?.kind)
    }

    @Test fun `earlier races, other classes and ordinary channels are no camera`() {
        for (n in listOf("F1 REPLAY 1", "FORMULA 1 SEASON 2024", "VIAPLAY FORMULE 2", "F1 KIDS", "NPO 1", "SKY SPORTS NEWS", "RED BULL TV", "FERRARI", "RTL 4", ""))
            assertNull(n, read(n))
    }

    @Test fun `each commentary of the broadcast is a channel of its own`() {
        assertEquals("F1 TV PRO HD · JAN JANSEN", Cameras.channelName("F1 TV PRO HD [JAN JANSEN]"))
        assertEquals("F1 TV PRO · DE", Cameras.channelName("DE┃ F1 TV PRO [DE]"))
        // A copy of the same, a camera, and a channel elsewhere keep the name they had.
        for (raw in listOf("F1 TV PRO [4K]", "F1 TV PRO [B]", "F1 TV PRO", "VER VERSTAPPEN [NL]", "NPO 1 [NL]", "SKY SPORTS F1 [UK]"))
            assertEquals(Titles.channel(raw), Cameras.channelName(raw))
    }

    @Test fun `what you hear on it`() {
        fun voice(raw: String) = Cameras.voice(ChannelCopies.base(Cameras.channelName(raw)))
        assertEquals(Voice(VoiceKind.NAME, "Jan Jansen"), voice("F1 TV PRO HD [JAN JANSEN]"))
        assertEquals(Voice(VoiceKind.LANGUAGE, "de"), voice("F1 TV PRO HD (DE)"))
        assertEquals(Voice(VoiceKind.LANGUAGE, "nl"), voice("F1 TV PRO [NL]"))
        assertEquals(Voice(VoiceKind.LANGUAGE, "en"), voice("F1 TV PRO [UK]"))
        assertEquals(Voice(VoiceKind.INTERNATIONAL), voice("F1 TV PRO INT HD"))
        assertEquals(Voice(VoiceKind.NONE), voice("F1 TV PRO INTERNATIONAL [FX ONLY]"))
        for (raw in listOf("F1 TV PRO LIVE HD", "SKY SPORTS F1", "VIAPLAY FORMULE 1", "NPO 1", "F1 TV PRO 2")) assertNull(raw, voice(raw))
    }

    @Test fun `teams as a table writes them`() {
        assertEquals(RaceTeam.RED_BULL, RaceTeam.of("Red Bull"))
        assertEquals(RaceTeam.RACING_BULLS, RaceTeam.of("Racing Bulls"))
        assertEquals(RaceTeam.HAAS, RaceTeam.of("Haas F1 Team"))
        assertNull(RaceTeam.of("Lotus"))
    }

    private val list = listOf("F1 TV PRO", "SKY SPORTS F1", "DATA CHANNEL", "MAP TRACKER", "VER VERSTAPPEN RED BULL RACING",
        "LEC LECLERC FERRARI", "LAW LAWSON RED BULL RACING", "HAM HAMILTON FERRARI", "NPO 1")

    @Test fun `a set has the broadcast, the extras and the drivers by team`() {
        val set = Cameras.set(list) { it }!!
        assertEquals("F1 TV PRO", set.broadcast)
        assertEquals(listOf("F1 TV PRO", "SKY SPORTS F1"), set.feeds)
        assertEquals(listOf("MAP TRACKER", "DATA CHANNEL"), set.extras.map { it.channel })
        assertEquals(listOf("VER", "LAW", "LEC", "HAM"), set.drivers.map { it.camera.code })
        assertEquals(listOf(2, 2), set.teams.map { it.size })
    }

    @Test fun `a group with one such name is no set, one with two extras is`() {
        assertNull(Cameras.set(listOf("SKY SPORTS F1", "ROBIN WILLIAMS", "NPO 1")) { it })
        assertNull(Cameras.set(listOf("SKY SPORTS F1", "DATA CHANNEL")) { it })
        val set = Cameras.set(listOf("VIAPLAY FORMULE 1", "VIAPLAY TIMING", "VIAPLAY ONBOARD MIXED")) { it }!!
        assertEquals(listOf(CameraKind.DATA, CameraKind.ONBOARDS), set.extras.map { it.camera.kind })
        assertEquals(0, set.drivers.size)
    }
}
