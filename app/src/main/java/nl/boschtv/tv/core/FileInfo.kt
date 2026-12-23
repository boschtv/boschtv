package nl.boschtv.tv.core

/**
 * What a file is, as far as the provider says (the "info" of get_vod_info and of each episode in
 * get_series_info, which most panels fill from ffprobe): its size on screen, codec, HDR and weight.
 * Every part may be missing; [of] returns null when nothing useful is there.
 */
data class FileInfo(val width: Int, val height: Int, val codec: String?, val hdr: String?, val kbps: Int) {

    /** "4K", "1080p", "720p", "SD"; by width first, so a wide film of 1920×800 still counts as 1080p. */
    val resolution: String? get() = when {
        width >= 3200 || height >= 2000 -> "4K"
        width >= 1800 || height >= 1000 -> "1080p"
        width >= 1200 || height >= 700 -> "720p"
        width > 0 || height > 0 -> "SD"
        else -> null
    }

    /** "4.5 Mbps", or null when unknown. */
    val rate: String? get() = kbps.takeIf { it in 100..200_000 }?.let { "%.1f Mbps".format(java.util.Locale.ROOT, it / 1000.0) }

    /** "1080p · HEVC · HDR · 4.5 Mbps", leaving out what is unknown. */
    fun describe(): String = listOfNotNull(
        resolution, codec, hdr, rate,
    ).joinToString(" · ")

    companion object {
        /**
         * What the player itself sees in the file that is playing: always right, where the provider's word
         * may be off. [kbps] comes from the provider, since a stream seldom says its own weight.
         */
        fun of(f: androidx.media3.common.Format, kbps: Int): FileInfo {
            val mime = f.sampleMimeType.orEmpty()
            val codec = when {
                mime == androidx.media3.common.MimeTypes.VIDEO_H265 || mime == androidx.media3.common.MimeTypes.VIDEO_DOLBY_VISION -> "HEVC"
                mime == androidx.media3.common.MimeTypes.VIDEO_H264 -> "H.264"
                mime == androidx.media3.common.MimeTypes.VIDEO_AV1 -> "AV1"
                mime == androidx.media3.common.MimeTypes.VIDEO_VP9 -> "VP9"
                mime == androidx.media3.common.MimeTypes.VIDEO_MPEG2 -> "MPEG-2"
                else -> null
            }
            val hdr = when {
                mime == androidx.media3.common.MimeTypes.VIDEO_DOLBY_VISION || f.codecs?.startsWith("dvh") == true -> "Dolby Vision"
                f.colorInfo?.colorTransfer == androidx.media3.common.C.COLOR_TRANSFER_ST2084 -> "HDR10"
                f.colorInfo?.colorTransfer == androidx.media3.common.C.COLOR_TRANSFER_HLG -> "HLG"
                else -> null
            }
            return FileInfo(f.width.coerceAtLeast(0), f.height.coerceAtLeast(0), codec, hdr, kbps)
        }

        /** Picture formats: a file's cover art, which some panels report as its video. */
        private val PICTURES = setOf("png", "mjpeg", "jpeg", "jpg", "bmp", "gif", "webp", "tiff")

        fun of(info: JsonObj?): FileInfo? {
            // A file can carry its poster as an extra "video" stream; when that is what the provider read, its
            // size and codec say nothing about the film (a 4K "PNG"). Only the weight is kept then.
            val v = info?.obj("video")?.takeUnless {
                it.str("codec_name")?.lowercase() in PICTURES || it.obj("disposition")?.int("attached_pic") == 1
            }
            val codecName = v?.str("codec_name")?.lowercase()
            val tag = v?.str("codec_tag_string")?.lowercase().orEmpty()
            val dovi = tag.startsWith("dvh") || tag.startsWith("dva") || codecName == "dvhe" ||
                v?.list("side_data_list")?.any { (it.asObj()?.str("side_data_type") ?: "").contains("DOVI", ignoreCase = true) } == true
            val transfer = v?.str("color_transfer")?.lowercase()
            val hdr = when {
                dovi -> "Dolby Vision"
                transfer == "smpte2084" -> "HDR10"
                transfer == "arib-std-b67" -> "HLG"
                else -> null
            }
            val codec = when (codecName) {
                null -> null
                "hevc", "h265" -> "HEVC"
                "h264", "avc", "avc1" -> "H.264"
                "av1" -> "AV1"
                "mpeg2video" -> "MPEG-2"
                "vp9" -> "VP9"
                else -> codecName.uppercase()
            }
            val kbps = info?.int("bitrate") ?: 0
            val f = FileInfo(v?.int("width") ?: 0, v?.int("height") ?: 0, codec, hdr, kbps)
            return f.takeIf { it.describe().isNotEmpty() }
        }
    }
}
