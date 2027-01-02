package nl.boschtv.tv

import androidx.media3.common.C
import nl.boschtv.tv.player.LiveTracks
import nl.boschtv.tv.player.StopCause
import nl.boschtv.tv.player.StreamClock
import nl.boschtv.tv.player.stopCause
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveTracksTest {
    private fun s(seconds: Double) = (seconds * 1_000_000).toLong()

    @Test fun `a normal stream keeps its own times, also with pictures out of order`() {
        val t = StreamClock().Track()
        for (at in listOf(5.0, 5.12, 5.04, 5.08, 5.24, 5.16)) assertEquals(s(at), t.at(s(at)))
    }

    @Test fun `after a jump back the times follow on, and picture and sound stay together`() {
        val clock = StreamClock()
        val picture = clock.Track(); val sound = clock.Track()
        picture.at(s(3600.0)); sound.at(s(3599.9))
        picture.at(s(3.0)); sound.at(s(3.0))
        val p = picture.at(s(3.04)); val a = sound.at(s(3.04))
        assertEquals(s(3600.04), p)
        assertEquals(p, a)
        assertEquals(p + s(1.0), picture.at(s(4.04)))
        assertEquals(p + s(1.0), sound.at(s(4.04)))
    }

    @Test fun `sound that was behind and jumps first ends up with the picture`() {
        val clock = StreamClock()
        val picture = clock.Track(); val sound = clock.Track()
        sound.at(s(3.0)); picture.at(s(6.0))
        sound.at(s(0.0)); val a = sound.at(s(0.04))
        picture.at(s(0.0)); val p = picture.at(s(0.04))
        assertEquals(p, a)
        assertTrue(p > s(6.0))
    }

    @Test fun `after a new reader sound that comes back later is still with the picture`() {
        val clock = StreamClock()
        val picture = clock.Track(); val sound = clock.Track()
        picture.at(s(5.0)); sound.at(s(3.0))
        clock.restart()
        assertEquals(s(5.04), picture.at(s(0.0)))
        picture.at(s(12.0))
        assertEquals(s(17.04), sound.at(s(12.0)))
        assertEquals(s(17.08), picture.at(s(12.04)))
    }

    @Test fun `a second jump back is followed too`() {
        val clock = StreamClock()
        val picture = clock.Track(); val sound = clock.Track()
        fun play(from: Double) = (0..100).map { n -> picture.at(s(from + n * 0.04)) to sound.at(s(from + n * 0.04)) }.last()
        play(100.0); play(50.0)
        val (p, a) = play(10.0)
        assertEquals(p, a)
        assertTrue(p in s(111.0)..s(113.0))
    }

    @Test fun `one damaged time changes nothing`() {
        val t = StreamClock().Track()
        t.at(s(5.0)); t.at(s(9000.0))
        assertEquals(s(5.04), t.at(s(5.04)))
        t.at(s(0.0))
        assertEquals(s(5.08), t.at(s(5.08)))
    }

    @Test fun `a jump forward and sound that comes back later keep their own times`() {
        val clock = StreamClock()
        val picture = clock.Track(); val sound = clock.Track()
        picture.at(s(3.0)); sound.at(s(3.0))
        picture.at(s(3600.0))
        assertEquals(s(3600.04), picture.at(s(3600.04)))
        assertEquals(s(3.04), sound.at(s(3.04)))
        sound.at(s(3600.0))
        assertEquals(s(3600.04), sound.at(s(3600.04)))
    }

    @Test fun `a sound track is silent once the picture is well past it`() {
        val l = LiveTracks()
        assertFalse(l.silent("1/257"))
        l.came(C.TRACK_TYPE_VIDEO, "1/256", s(3.0)); l.came(C.TRACK_TYPE_AUDIO, "1/257", s(2.0)); l.came(C.TRACK_TYPE_AUDIO, "1/258", s(2.0))
        assertFalse(l.silent("1/257"))
        l.came(C.TRACK_TYPE_VIDEO, "1/256", s(6.0)); l.came(C.TRACK_TYPE_AUDIO, "1/258", s(5.5))
        assertTrue(l.silent("1/257"))
        assertFalse(l.silent("1/258"))
        assertTrue("never came in at all", l.silent("1/259"))
        l.reset()
        assertFalse(l.silent("1/257"))
    }

    @Test fun `sound not heard yet is only silent once the picture has gone on without it`() {
        val l = LiveTracks()
        l.came(C.TRACK_TYPE_VIDEO, "1/256", s(600.0))
        assertFalse("just begun, after a jump", l.silent("1/257"))
        l.came(C.TRACK_TYPE_VIDEO, "1/256", s(603.0))
        assertTrue(l.silent("1/257"))
    }

    @Test fun `catch-up after a channel is never judged by what the channel sent`() {
        val l = LiveTracks()
        l.came(C.TRACK_TYPE_VIDEO, "1/256", s(1.0)); l.came(C.TRACK_TYPE_AUDIO, "1/257", s(1.0)); l.came(C.TRACK_TYPE_VIDEO, "1/256", s(60.0))
        assertTrue(l.silent("1/257"))
        l.next()
        assertFalse(l.silent("1/257"))
        assertFalse(l.silent("257"))
    }

    @Test fun `why the picture stopped`() {
        assertNull(stopCause(2_000, 0, false))
        assertEquals(StopCause.NOTHING_CAME, stopCause(4_000, 0, false))
        assertEquals(StopCause.TOO_SLOW, stopCause(4_000, 2_500, false))
        assertEquals(StopCause.SOUND_STOPPED, stopCause(4_000, 4_000, true))
        assertNull(stopCause(4_000, 4_000, false))
    }
}
