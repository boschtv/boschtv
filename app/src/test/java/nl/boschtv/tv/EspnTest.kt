package nl.boschtv.tv

import kotlinx.coroutines.runBlocking
import nl.boschtv.tv.data.sport.Espn
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class EspnTest {
    /** Answers with an empty scoreboard where [up], else with an error. */
    private fun espn(up: (String) -> Boolean) = Espn(OkHttpClient.Builder().addInterceptor(Interceptor { chain ->
        val ok = up(chain.request().url.toString())
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(if (ok) 200 else 503).message("").body("{}".toResponseBody()).build()
    }).build())

    @Test fun `no league that answers is not the same as no matches`() = runBlocking {
        assertTrue(runCatching { espn { false }.events() }.isFailure)
        assertEquals(emptyList<Any>(), espn { "/ned.1/" in it }.events())
    }
}
