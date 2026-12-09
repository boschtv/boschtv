package nl.boschtv.tv.core

import org.xml.sax.Attributes
import org.xml.sax.helpers.DefaultHandler
import java.io.InputStream
import java.time.LocalDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import javax.xml.parsers.SAXParserFactory

/** One programme from an XMLTV guide file. [channel] is the guide's own channel id ("npo1.nl"). */
data class XmlTvProgramme(
    val channel: String, val start: Long, val stop: Long, val title: String, val description: String?,
    /** The episode's title, or a match's teams. */
    val subtitle: String? = null,
    /** The guide's category words, as written ("Komedie", "Film"). */
    val categories: List<String> = emptyList(),
    /** "S2 E167"; only the readable kind (an internal number like "E573486692" is left out). */
    val episode: String? = null,
    /** A picture of the programme. */
    val image: String? = null,
    val year: Int? = null,
)

/**
 * Reads an XMLTV programme guide: the one file in which a provider lists every programme of every
 * channel. Read as a stream, programme by programme, because the file can be a hundred megabytes.
 */
object XmlTv {
    private val STAMP = DateTimeFormatter.ofPattern("yyyyMMddHHmmss")
    private val OFFSET = Regex("""^[+-]\d{4}$""")
    private val readableEpisode = Regex("""^(?:S\d{1,3}\s*)?E\d{1,4}(?:/\d+)?$|^S\d{1,3}$""", RegexOption.IGNORE_CASE)
    private val year = Regex("""^\d{4}""")

    /** "20261122203000 +0100" as clock time in milliseconds; without a zone the time is taken as UTC. */
    fun time(text: String?): Long? {
        val t = text?.trim().orEmpty()
        if (t.length < 14) return null
        val local = runCatching { LocalDateTime.parse(t.substring(0, 14), STAMP) }.getOrNull() ?: return null
        val zone = t.substring(14).trim().takeIf { OFFSET.matches(it) }?.let { ZoneOffset.of(it.substring(0, 3) + ":" + it.substring(3)) } ?: ZoneOffset.UTC
        return local.toInstant(zone).toEpochMilli()
    }

    /** "0.4." (xmltv_ns: season 1, episode 5, counted from 0) as "S1 E5". */
    private fun xmltvNs(text: String): String? {
        val parts = text.split('.')
        val season = parts.getOrNull(0)?.substringBefore('/')?.trim()?.toIntOrNull()
        val episode = parts.getOrNull(1)?.substringBefore('/')?.trim()?.toIntOrNull()
        return when {
            season != null && episode != null -> "S${season + 1} E${episode + 1}"
            episode != null -> "E${episode + 1}"
            else -> null
        }
    }

    /**
     * Hands every programme in [input] to [onProgramme], unless [wanted] says its channel is of no interest.
     * [onChannel] gets each channel the file describes: its id and display names ("NPO.1.nl", ["NPO 1"]).
     */
    fun read(
        input: InputStream,
        wanted: (String) -> Boolean = { true },
        onChannel: (String, List<String>) -> Unit = { _, _ -> },
        onProgramme: (XmlTvProgramme) -> Unit,
    ) {
        val factory = SAXParserFactory.newInstance()
        // A guide file is plain data: nothing outside the file is ever fetched for it.
        runCatching { factory.setFeature("http://apache.org/xml/features/nonvalidating/load-external-dtd", false) }
        runCatching { factory.setFeature("http://xml.org/sax/features/external-general-entities", false) }
        runCatching { factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false) }
        factory.newSAXParser().parse(input, object : DefaultHandler() {
            private var channel: String? = null
            private var start = 0L
            private var stop = 0L
            private var title: String? = null
            private var subtitle: String? = null
            private var description: String? = null
            private val categories = ArrayList<String>(4)
            private var episode: String? = null
            private var episodeSystem: String? = null
            private var image: String? = null
            private var made: Int? = null
            private var text: StringBuilder? = null
            private var field: String? = null
            // A <channel> entry: its id and names.
            private var describing: String? = null
            private val names = ArrayList<String>(2)
            private var depth = 0
            private var inCredits = false

            override fun startElement(uri: String?, localName: String?, qName: String, a: Attributes) {
                depth++
                when (qName) {
                    "channel" -> if (channel == null && depth == 2) { describing = a.getValue("id"); names.clear() }
                    "display-name" -> if (describing != null) { text = StringBuilder(); field = qName }
                    "programme" -> {
                        val ch = a.getValue("channel")?.takeIf { it.isNotBlank() && wanted(it) }
                        val from = time(a.getValue("start")); val to = time(a.getValue("stop"))
                        channel = if (ch != null && from != null && to != null && to > from) ch else null
                        start = from ?: 0; stop = to ?: 0; title = null; subtitle = null; description = null
                        categories.clear(); episode = null; image = null; made = null
                    }
                    "credits" -> inCredits = true
                    // The first title and description count: the file lists the main language first.
                    "title" -> if (channel != null && title == null) { text = StringBuilder(); field = qName }
                    "sub-title" -> if (channel != null && subtitle == null) { text = StringBuilder(); field = qName }
                    "desc" -> if (channel != null && description == null) { text = StringBuilder(); field = qName }
                    "category" -> if (channel != null && categories.size < 4) { text = StringBuilder(); field = qName }
                    "date" -> if (channel != null && !inCredits) { text = StringBuilder(); field = qName }
                    "episode-num" -> if (channel != null && episode == null) { text = StringBuilder(); field = qName; episodeSystem = a.getValue("system") }
                    // The programme's own picture; an <icon> inside credits is a person's photo.
                    "icon" -> if (channel != null && image == null && !inCredits) image = a.getValue("src")?.takeIf { it.startsWith("http") }
                }
            }

            override fun characters(ch: CharArray, from: Int, length: Int) { text?.let { if (it.length < 600) it.append(ch, from, length) } }

            override fun endElement(uri: String?, localName: String?, qName: String) {
                depth--
                val t = if (field == qName) text?.toString()?.trim()?.ifEmpty { null } else null
                if (field == qName) { text = null; field = null }
                when (qName) {
                    "display-name" -> if (t != null) names += t
                    "channel" -> describing?.let { id -> if (depth == 1) { onChannel(id, names.toList()); describing = null } }
                    "title" -> if (t != null) title = t
                    "sub-title" -> if (t != null) subtitle = t
                    "desc" -> if (t != null) description = t
                    "category" -> if (t != null && t !in categories) categories += t
                    "date" -> if (t != null) made = year.find(t)?.value?.toIntOrNull()
                    "episode-num" -> if (t != null) episode = when (episodeSystem) {
                        "xmltv_ns" -> xmltvNs(t)
                        else -> t.takeIf { readableEpisode.matches(it) }
                    }
                    "credits" -> inCredits = false
                    "programme" -> {
                        val ch = channel; val name = title
                        if (ch != null && name != null) onProgramme(XmlTvProgramme(ch, start, stop, name, description, subtitle, categories.toList(), episode, image, made))
                        channel = null; text = null; field = null
                    }
                }
            }
        })
    }
}
