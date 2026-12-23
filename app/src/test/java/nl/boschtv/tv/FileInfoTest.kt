package nl.boschtv.tv

import nl.boschtv.tv.core.FileInfo
import nl.boschtv.tv.player.FileSizes
import nl.boschtv.tv.data.KnownFile
import nl.boschtv.tv.core.JsonObj
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FileInfoTest {
    private fun info(video: Map<String, Any?>?, bitrate: Any? = null) =
        JsonObj(mapOf("video" to video, "bitrate" to bitrate))

    @Test fun describesWhatTheProviderSays() {
        assertEquals("1080p · H.264 · 4.5 Mbps",
            FileInfo.of(info(mapOf("codec_name" to "h264", "width" to 1920.0, "height" to 800.0), "4521"))?.describe())
        assertEquals("4K · HEVC · HDR10",
            FileInfo.of(info(mapOf("codec_name" to "hevc", "width" to "3840", "height" to "2160", "color_transfer" to "smpte2084")))?.describe())
        assertEquals("4K · HEVC · Dolby Vision",
            FileInfo.of(info(mapOf("codec_name" to "hevc", "codec_tag_string" to "dvh1", "width" to 3840.0, "height" to 2160.0)))?.describe())
        assertEquals("SD · MPEG-2", FileInfo.of(info(mapOf("codec_name" to "mpeg2video", "width" to 720.0, "height" to 576.0)))?.describe())
    }

    @Test fun nothingUsefulIsNull() {
        assertNull(FileInfo.of(info(null)))
        assertNull(FileInfo.of(JsonObj(mapOf("video" to emptyList<Any>(), "bitrate" to "0"))))
        assertNull(FileInfo.of(null))
    }

    /** What is remembered of a file: the picture that played beats the provider's word, and the provider's bitrate ours. */
    @Test fun remembersWhatIsKnownOfAFile() {
        val told = KnownFile.NOTHING.told(FileInfo(3840, 2160, "HEVC", null, 0))
        val seen = told.seen(FileInfo(1920, 1080, null, null, 4200))
        assertEquals(FileInfo(1920, 1080, "HEVC", null, 4200), seen.info)
        assertEquals(FileInfo(1920, 1080, "HEVC", null, 5000), seen.told(FileInfo(3840, 2160, "H.264", null, 5000)).info)
        assertEquals(seen, seen.told(null))
        for (k in listOf(KnownFile.NOTHING, told, seen, KnownFile.NOTHING.told(null))) assertEquals(k, KnownFile.read(k.saved()))
        assertEquals(KnownFile.NOTHING, KnownFile.read("1;2"))
    }

    @Test fun readsHowLargeAFileIs() {
        assertEquals(1000L, FileSizes.size("bytes 100-999/1000", "900", 100))
        assertEquals(1000L, FileSizes.size(null, "1000", 0))
        assertNull(FileSizes.size(null, "900", 100))   // only what is left of it
        assertNull(FileSizes.size("bytes 100-999/*", "900", 100))
        assertNull(FileSizes.size(null, null, 0))
    }

    /** Some files carry their poster as a picture stream, and some panels describe that instead of the film. */
    @Test fun coverArtIsNotTheFilm() {
        assertEquals("8.2 Mbps", FileInfo.of(info(mapOf("codec_name" to "png", "width" to 3840.0, "height" to 2160.0), 8200.0))?.describe())
        assertEquals("8.2 Mbps", FileInfo.of(info(mapOf("codec_name" to "mjpeg", "width" to 1000.0, "height" to 1500.0,
            "disposition" to mapOf("attached_pic" to 1.0)), 8200.0))?.describe())
    }
}
