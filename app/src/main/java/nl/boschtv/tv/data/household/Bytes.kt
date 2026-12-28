package nl.boschtv.tv.data.household

import com.squareup.moshi.JsonReader
import okio.Buffer

/**
 * Text, bytes and JSON exactly as sync/format/bytes.ts and a browser's JSON.stringify write them: items are
 * compared as text, so every app has to write the same.
 */
internal const val NUL = "\u0000"

private const val URL64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

/** base64url without padding: how bytes travel in JSON. */
fun toBase64(b: ByteArray): String = buildString((b.size * 4 + 2) / 3) {
    var i = 0
    while (i < b.size) {
        val n = (b.at(i) shl 16) or (b.at(i + 1) shl 8) or b.at(i + 2)
        append(URL64[n shr 18]).append(URL64[(n shr 12) and 63])
        if (i + 1 < b.size) append(URL64[(n shr 6) and 63])
        if (i + 2 < b.size) append(URL64[n and 63])
        i += 3
    }
}

private fun ByteArray.at(i: Int): Int = if (i < size) this[i].toInt() and 255 else 0

/** Null when [s] is not base64url. */
fun fromBase64(s: String): ByteArray? {
    if (s.length % 4 == 1) return null
    val out = ByteArray(s.length * 3 / 4)
    var bits = 0
    var held = 0
    var at = 0
    for (c in s) {
        val v = when (c) {
            in 'A'..'Z' -> c - 'A'
            in 'a'..'z' -> c - 'a' + 26
            in '0'..'9' -> c - '0' + 52
            '-' -> 62
            '_' -> 63
            else -> return null
        }
        bits = ((bits shl 6) or v) and 0xffffff
        held += 6
        if (held >= 8) {
            held -= 8
            out[at++] = (bits shr held).toByte()
        }
    }
    return out
}

/** Crockford's base32: no I, L, O or U, so a code can be read out loud and typed over. */
private const val B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

fun toBase32(b: ByteArray): String = buildString {
    var bits = 0
    var held = 0
    for (i in b.indices) {
        bits = ((bits shl 8) or b.at(i)) and 0xffff
        held += 8
        while (held >= 5) {
            held -= 5
            append(B32[(bits shr held) and 31])
        }
    }
    if (held > 0) append(B32[(bits shl (5 - held)) and 31])
}

/** A code as someone typed it: spaces and dashes out, and the look-alikes put right. */
fun cleanCode(typed: String): String =
    typed.uppercase().filterNot { it.isWhitespace() || it == '-' }.replace('O', '0').replace('I', '1').replace('L', '1')

/** Lists, maps (in their own order), texts, whole numbers, booleans and null, as JSON.stringify writes them. */
fun json(value: Any?): String = StringBuilder().also { write(it, value) }.toString()

private fun write(out: StringBuilder, v: Any?) {
    when (v) {
        null -> out.append("null")
        is String -> quote(out, v)
        is Boolean, is Int, is Long -> out.append(v.toString())
        is List<*> -> {
            out.append('[')
            v.forEachIndexed { i, it -> if (i > 0) out.append(','); write(out, it) }
            out.append(']')
        }
        is Map<*, *> -> {
            out.append('{')
            var first = true
            for ((k, it) in v) {
                if (!first) out.append(',')
                first = false
                quote(out, k as String)
                out.append(':')
                write(out, it)
            }
            out.append('}')
        }
        else -> error("no JSON for ${v::class.java.name}")
    }
}

private fun quote(out: StringBuilder, s: String) {
    out.append('"')
    for (i in s.indices) {
        val c = s[i]
        when {
            c == '"' -> out.append("\\\"")
            c == '\\' -> out.append("\\\\")
            c == '\b' -> out.append("\\b")
            c == '\u000c' -> out.append("\\f")
            c == '\n' -> out.append("\\n")
            c == '\r' -> out.append("\\r")
            c == '\t' -> out.append("\\t")
            c < ' ' || s.isHalf(i) -> out.append("\\u").append(c.code.toString(16).padStart(4, '0'))
            else -> out.append(c)
        }
    }
    out.append('"')
}

/** Half of a pair (an emoji cut in two): cannot be written as UTF-8. */
private fun String.isHalf(i: Int): Boolean = when {
    this[i].isHighSurrogate() -> i + 1 >= length || !this[i + 1].isLowSurrogate()
    this[i].isLowSurrogate() -> i == 0 || !this[i - 1].isHighSurrogate()
    else -> false
}

/** Texts, Doubles, booleans, lists and maps. Throws when [text] is not JSON. */
fun parseJson(text: String): Any? = JsonReader.of(Buffer().writeUtf8(text)).readJsonValue()
