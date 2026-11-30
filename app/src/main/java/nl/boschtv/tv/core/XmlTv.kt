package nl.boschtv.tv.core

import org.xml.sax.Attributes
import org.xml.sax.helpers.DefaultHandler
import java.io.InputStream
import java.net.URI
import java.time.LocalDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import javax.xml.parsers.SAXParserFactory

/** One programme from an XMLTV guide file. [channel] is the guide's own channel id ("npo1.nl"). */
data class XmlTvProgramme(val channel: String, val start: Long, val stop: Long, val title: String, val description: String?, val image: String? = null, val categories: String? = null)

/** Keeps explicit guide category labels together, bounded and independent of provider channel folders. */
fun programmeCategories(values: Iterable<String>): String? = values.asSequence()
    .map { it.trim().take(160) }.filter { it.isNotBlank() && !it.equals("null", true) }
    .distinctBy { it.lowercase(java.util.Locale.ROOT) }.take(24).joinToString("\n").ifBlank { null }

/** Provider artwork must be an absolute web URL, never a local path or executable/data scheme. */
fun programmeImageUrl(raw: String?): String? {
    val text = raw?.trim()?.takeIf { it.isNotEmpty() && it.length <= 8192 } ?: return null
    val uri = runCatching { URI(text) }.getOrNull() ?: return null
    return text.takeIf { (uri.scheme.equals("https", true) || uri.scheme.equals("http", true)) && !uri.host.isNullOrBlank() }
}

/**
 * Reads an XMLTV programme guide: the one file in which a provider lists every programme of every
 * channel. Read as a stream, programme by programme, because the file can be a hundred megabytes.
 */
object XmlTv {
    private val STAMP = DateTimeFormatter.ofPattern("yyyyMMddHHmmss")
    private val OFFSET = Regex("""^[+-]\d{4}$""")

    /** "20261122203000 +0100" as clock time in milliseconds; without a zone the time is taken as UTC. */
    fun time(text: String?): Long? {
        val t = text?.trim().orEmpty()
        if (t.length < 14) return null
        val local = runCatching { LocalDateTime.parse(t.substring(0, 14), STAMP) }.getOrNull() ?: return null
        val zone = t.substring(14).trim().takeIf { OFFSET.matches(it) }?.let { ZoneOffset.of(it.substring(0, 3) + ":" + it.substring(3)) } ?: ZoneOffset.UTC
        return local.toInstant(zone).toEpochMilli()
    }

    /** Hands every programme in [input] to [onProgramme], unless [wanted] says its channel is of no interest. */
    fun read(input: InputStream, wanted: (String) -> Boolean = { true }, onProgramme: (XmlTvProgramme) -> Unit) {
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
            private var description: String? = null
            private var image: String? = null
            private var imageRank = 0
            private val categories = ArrayList<String>()
            private var depth = 0
            private var programmeDepth = -1
            private var text: StringBuilder? = null
            private var textElement: String? = null
            private var textDepth = -1
            private var textLimit = 600
            private var textOverflow = false
            private var textImageRank = 0

            private fun capture(element: String, limit: Int = 600) {
                text = StringBuilder(); textElement = element; textDepth = depth
                textLimit = limit; textOverflow = false
            }

            private fun offerImage(raw: String?, rank: Int) {
                val valid = programmeImageUrl(raw) ?: return
                // XMLTV lists the most authoritative image first when their types are equal.
                if (rank > imageRank) { image = valid; imageRank = rank }
            }

            override fun startElement(uri: String?, localName: String?, qName: String, a: Attributes) {
                depth++
                if (qName == "programme") {
                    val ch = a.getValue("channel")?.takeIf { it.isNotBlank() && wanted(it) }
                    val from = time(a.getValue("start")); val to = time(a.getValue("stop"))
                    channel = if (ch != null && from != null && to != null && to > from) ch else null
                    start = from ?: 0; stop = to ?: 0; title = null; description = null
                    image = null; imageRank = 0; categories.clear(); text = null; textElement = null; programmeDepth = depth
                    return
                }
                // Icons also occur under channels and ratings, and images under credits. Only a
                // direct child of this programme describes the programme itself.
                if (channel == null || depth != programmeDepth + 1) return
                when (qName) {
                    "title" -> if (title == null) capture(qName)
                    "desc" -> if (description == null) capture(qName)
                    "category" -> if (categories.size < 24) capture(qName, 160)
                    "icon" -> offerImage(a.getValue("src"), 1)
                    "image" -> {
                        val type = a.getValue("type")?.lowercase()
                        if (type == "person" || type == "character") return
                        textImageRank = when (type) {
                            "backdrop" -> 30
                            "still" -> 10
                            else -> 5
                        } + if (a.getValue("orient").equals("L", true)) 20 else 0
                        capture(qName, 8192)
                    }
                }
            }

            override fun characters(ch: CharArray, from: Int, length: Int) {
                text?.let {
                    val remaining = (textLimit - it.length).coerceAtLeast(0)
                    it.append(ch, from, minOf(length, remaining))
                    if (length > remaining) textOverflow = true
                }
            }

            override fun endElement(uri: String?, localName: String?, qName: String) {
                if (qName == textElement && depth == textDepth) {
                    val value = text?.toString()?.trim()?.ifEmpty { null }
                    when (qName) {
                        "title" -> title = value
                        "desc" -> description = value
                        "category" -> value?.let(categories::add)
                        "image" -> if (!textOverflow) offerImage(value, textImageRank)
                    }
                    text = null; textElement = null
                }
                if (qName == "programme" && depth == programmeDepth) {
                    val ch = channel; val name = title
                    if (ch != null && name != null) onProgramme(XmlTvProgramme(ch, start, stop, name, description, image, programmeCategories(categories)))
                    channel = null; text = null; textElement = null; programmeDepth = -1
                }
                depth--
            }
        })
    }
}
