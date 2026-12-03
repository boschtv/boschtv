package nl.boschtv.tv

import nl.boschtv.tv.core.FileInfo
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

    /** Some files carry their poster as a picture stream, and some panels describe that instead of the film. */
    @Test fun coverArtIsNotTheFilm() {
        assertEquals("8.2 Mbps", FileInfo.of(info(mapOf("codec_name" to "png", "width" to 3840.0, "height" to 2160.0), 8200.0))?.describe())
        assertEquals("8.2 Mbps", FileInfo.of(info(mapOf("codec_name" to "mjpeg", "width" to 1000.0, "height" to 1500.0,
            "disposition" to mapOf("attached_pic" to 1.0)), 8200.0))?.describe())
    }
}
