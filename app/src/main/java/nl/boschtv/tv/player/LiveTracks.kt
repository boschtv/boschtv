package nl.boschtv.tv.player

import android.os.SystemClock
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.DiscardingTrackOutput
import androidx.media3.extractor.ForwardingTrackOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.TrackOutput
import androidx.media3.extractor.text.SubtitleParser
import androidx.media3.extractor.ts.TsExtractor
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.abs

/**
 * The clock of a channel, kept running forward. Some providers join pieces of a stream whose clocks differ
 * (first a few seconds they kept, then live): the clock jumps back, and the player waits for a moment that
 * already passed, with the picture frozen while everything keeps coming in. From such a jump on, the times
 * are moved so that they follow on what played. Picture and sound move by the same amount and stay together.
 */
class StreamClock {
    private var shared = 0L
    /** How far the furthest track has come: after a jump all of them go on from there. */
    private var furthest = Long.MIN_VALUE

    /** Counts the new readers, see [restart]. */
    private var reader = 0
    private var joined = 0

    /** A new reader counts from its own zero: its first sample goes on where the furthest track was, the rest with it. */
    fun restart() { reader++ }

    inner class Track {
        private var mine = 0L
        private var read = reader
        private var last: Long? = null
        private var suspect: Long? = null

        init { mine = shared }

        /** The time a sample plays at, for the time [t] the stream gives it (both in microseconds). */
        fun at(t: Long): Long {
            if (read != reader) {
                if (joined != reader) { joined = reader; if (furthest != Long.MIN_VALUE) shared = furthest + STEP_US - t }
                read = reader; mine = shared; last = null; suspect = null
            }
            var out = t + mine
            val l = last
            if (l != null && (out < l - BACK_US || out > l + LEAP_US)) {
                // One odd time on its own is a damaged packet, not a jump: only a second one next to it counts.
                val before = suspect
                suspect = t
                if (before == null || abs(t - before) > BACK_US) return out
                if (out < l) {
                    if (mine == shared || t + shared < l - BACK_US) shared = furthest + STEP_US - t
                    mine = shared
                    out = t + mine
                }
                last = out
            } else last = maxOf(l ?: out, out)
            suspect = null
            furthest = maxOf(furthest, out)
            return out
        }
    }

    private companion object {
        /** Pictures are sent out of order, by less than this. */
        const val BACK_US = 2_000_000L
        const val LEAP_US = 10_000_000L
        const val STEP_US = 40_000L
    }
}

/**
 * What comes in of the channel being played, per track. The player only knows that it has to wait; this
 * knows for what: the provider sends nothing, or the picture arrives and one sound track has gone silent.
 */
class LiveTracks {
    private val sound = ConcurrentHashMap<String, Long>()
    /** How far the picture has come in (microseconds); null before the first one. */
    @Volatile var picture: Long? = null
        private set

    /** Sound came in after its track was given up as empty: only opening the channel again brings it. */
    @Volatile var missed = false
        private set
    /** This channel's sound is known to come late: it is waited for. */
    @Volatile var patient = false
    /** Where the picture began: a sound track not heard yet counts as silent from there, not at once. */
    @Volatile private var first: Long? = null
    /** Counts what the player was given to play: a reader of something before it no longer counts. */
    @Volatile private var playing = 0

    fun reset() { sound.clear(); picture = null; first = null; missed = false }

    /**
     * Something else is going to play. Catch-up is not read through here (the player has its own reader for
     * it), so nothing is known of it: what the channel sent before would make its sound look silent for good.
     */
    fun next() { playing++; reset() }

    fun came(type: Int, id: String?, at: Long) {
        if (type == C.TRACK_TYPE_VIDEO) { picture = at; if (first == null) first = at }
        else if (type == C.TRACK_TYPE_AUDIO && id != null) sound[id] = at
    }

    /** The picture has come in well past the last of this sound track. */
    fun silent(id: String?): Boolean {
        val p = picture ?: return false
        return p - (sound[id ?: return false] ?: first ?: return false) > SILENT_US
    }

    /** [factory], with everything its readers find passing through here. */
    fun watch(factory: ExtractorsFactory): ExtractorsFactory = object : ExtractorsFactory {
        override fun setSubtitleParserFactory(parsers: SubtitleParser.Factory) = apply { factory.setSubtitleParserFactory(parsers) }
        override fun setParseHagcMetadata(on: Boolean) = apply { factory.setParseHagcMetadata(on) }
        override fun createExtractors(): Array<Extractor> = factory.createExtractors().map { Watched(it, factory) }.toTypedArray()
        override fun createExtractors(uri: android.net.Uri, headers: Map<String, List<String>>): Array<Extractor> =
            factory.createExtractors(uri, headers).map { Watched(it, factory) }.toTypedArray()
    }

    /**
     * A reader that can be replaced while the stream goes on. The MPEG-TS reader looks up once which numbers
     * the picture and the sound have, at the start. When a provider joins another stream to it (other numbers,
     * another kind of sound) it finds nothing any more, though all of it still comes in: a new reader then
     * looks it up again, in the same connection, and what it finds goes on where the old one stopped.
     */
    private inner class Watched(private var reader: Extractor, private val factory: ExtractorsFactory) : Extractor {
        private var output: Output? = null
        private var checked = 0L

        override fun sniff(input: ExtractorInput) = reader.sniff(input)
        override fun getSniffFailureDetails() = reader.sniffFailureDetails
        override fun getUnderlyingImplementation(): Extractor = reader.underlyingImplementation
        override fun init(out: ExtractorOutput) { reset(); reader.init(Output(out).also { output = it }) }
        override fun release() = reader.release()

        override fun seek(position: Long, timeUs: Long) { output?.restart(); checked = 0; reader.seek(position, timeUs) }

        override fun read(input: ExtractorInput, seekPosition: PositionHolder): Int {
            val o = output
            if (o != null && input.position - checked > CHECK_BYTES) {
                checked = input.position
                if (reader.underlyingImplementation is TsExtractor && o.lost()) {
                    factory.createExtractors().firstOrNull { it.underlyingImplementation is TsExtractor }?.let {
                        android.util.Log.i("BoschTV", "live: the stream changed, reading it anew")
                        reader.release()
                        o.again()
                        reader = it
                        it.init(o)
                    }
                }
            }
            return reader.read(input, seekPosition)
        }
    }

    private inner class Output(private val out: ExtractorOutput) : ExtractorOutput by out {
        private val tracks = LinkedHashMap<Int, Watch>()
        private val of = playing
        private var clock = StreamClock()
        private var firstPicture: Long? = null

        /** After a new reader: how many tracks of each type it has asked for; null while the first one reads. */
        private var asked: HashMap<Int, Int>? = null
        /** When a sample last came in, by the device's clock. */
        private var lastAt = 0L
        private var samples = 0L
        private var counted = 0L
        /** Sound tracks a new reader was already tried for. */
        private val triedFor = HashSet<Watch>()

        /** A later reader's tracks go on in those the player already has: the first sound in the first sound. */
        override fun track(id: Int, type: Int): TrackOutput {
            val asked = asked ?: return tracks.getOrPut(id) { Watch(out.track(id, type), type) }
            val n = asked[type] ?: 0
            asked[type] = n + 1
            return tracks.values.filter { it.type == type }.getOrNull(n) ?: DiscardingTrackOutput()
        }

        override fun endTracks() { if (asked == null) out.endTracks() }
        override fun seekMap(seekMap: SeekMap) { if (asked == null) out.seekMap(seekMap) }

        fun again() { clock.restart(); asked = HashMap(); lastAt = SystemClock.elapsedRealtime() }

        /** Nothing is found any more in what comes in, or all the sound there was has gone silent (tried once). */
        fun lost(): Boolean {
            val picture = picture ?: return false
            // After a pause at the provider the first piece may still hold no whole sample: a full piece without any counts.
            val none = samples == counted
            counted = samples
            if (none && SystemClock.elapsedRealtime() - lastAt > LOST_MS) return true
            val sounds = tracks.values.filter { it.type == C.TRACK_TYPE_AUDIO && it.last != null }
            return sounds.all { picture - it.last!! > SILENT_US } && triedFor.addAll(sounds)
        }

        fun restart() { clock = StreamClock(); firstPicture = null; tracks.values.forEach { it.time = clock.Track(); it.last = null }; triedFor.clear(); if (of == playing) reset() }

        /**
         * The player starts only when it knows every track, and a sound track that was announced but never
         * sent would keep it waiting for good: such a track is given up as one that cannot be played.
         */
        private fun giveUpOnEmpty(at: Long) {
            val first = firstPicture ?: at.also { firstPicture = it }
            if (at - first > EMPTY_US && !patient) tracks.values.forEach { it.giveUp() }
        }

        private inner class Watch(track: TrackOutput, val type: Int) : ForwardingTrackOutput(track) {
            var time = clock.Track()
            private var id: String? = null
            private var known = false
            private var empty = false
            /** Until where it has come in. */
            var last: Long? = null

            override fun format(format: Format) {
                known = true
                if (empty) missed = true
                val name = id ?: format.id.also { id = it }
                super.format(format.buildUpon().setId(name).build())
            }

            fun giveUp() {
                if (known || type != C.TRACK_TYPE_AUDIO) return
                known = true; empty = true
                super.format(Format.Builder().setSampleMimeType("audio/x-empty").build())
            }

            override fun sampleMetadata(timeUs: Long, flags: Int, size: Int, offset: Int, cryptoData: TrackOutput.CryptoData?) {
                val at = time.at(timeUs)
                samples++; last = at; lastAt = SystemClock.elapsedRealtime()
                if (of == playing) came(type, id, at)
                super.sampleMetadata(at, flags, size, offset, cryptoData)
                if (type == C.TRACK_TYPE_VIDEO) giveUpOnEmpty(at)
            }
        }
    }

    private companion object {
        const val SILENT_US = 2_500_000L
        const val EMPTY_US = 5_000_000L
        const val LOST_MS = 1_500L
        const val CHECK_BYTES = 100_000L
    }
}

/** Why the picture stopped last: shown with the stream's details. */
enum class StopCause { NOTHING_CAME, TOO_SLOW, SOUND_STOPPED }

/** Why the picture has been standing still for [waited] ms, in which [came] ms of new picture arrived; null: it only has to fill up again. */
fun stopCause(waited: Long, came: Long, soundSilent: Boolean): StopCause? = when {
    waited < 3_000 -> null
    soundSilent -> StopCause.SOUND_STOPPED
    came < waited / 10 -> StopCause.NOTHING_CAME
    came < waited * 9 / 10 -> StopCause.TOO_SLOW
    else -> null
}
