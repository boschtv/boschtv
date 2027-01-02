package nl.boschtv.tv.data.sport

import com.squareup.moshi.JsonReader
import nl.boschtv.tv.core.JsonObj
import nl.boschtv.tv.core.asObj
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.TimeUnit

/** One question to the English Wikipedia. Blocks; throws when it can't be reached. */
class Wikipedia(http: OkHttpClient) {
    private val http = http.newBuilder().callTimeout(10, TimeUnit.SECONDS).build()

    /** [what] as it is in the address; [name] to [value] is added to it with everything in it allowed. */
    fun query(what: String, name: String, value: String): JsonObj? {
        val url = "https://en.wikipedia.org/w/api.php?format=json&formatversion=2&action=query&$what".toHttpUrl().newBuilder().addQueryParameter(name, value).build()
        return http.newCall(Request.Builder().url(url).header("accept", "application/json").header("user-agent", "BoschTV (Android TV app)").build()).execute().use { resp ->
            if (!resp.isSuccessful) null else JsonReader.of(resp.body.source()).readJsonValue().asObj()
        }
    }

    fun titles(what: String, titles: List<String>): JsonObj? = query(what, "titles", titles.joinToString("|"))
}
