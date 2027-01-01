package nl.boschtv.tv.setup

import nl.boschtv.tv.R
import nl.boschtv.tv.ui.Texts
import nl.boschtv.tv.data.xtream.CredentialParser
import nl.boschtv.tv.data.xtream.Source
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import kotlin.concurrent.thread

/** What the phone page asks for, and what happens with the answer (the message shown on the phone). */
interface PhoneForm {
    val title: String
    /** The form's fields, as HTML. */
    fun fields(): String
    fun submit(form: Map<String, String>): String
}

/**
 * Tiny one-page web server so a login can be typed or pasted on a phone instead of with the remote.
 * Only runs while the screen that asks for it is open, on the local network.
 */
class SetupServer(private val form: PhoneForm) {
    /** The IPTV login. */
    constructor(onSubmit: (Source) -> Unit) : this(IptvForm(onSubmit))
    private var socket: ServerSocket? = null
    val port = 8765

    val address: String? get() = localIp()?.let { "http://$it:$port" }

    fun start() {
        if (socket != null) return
        val server = runCatching { ServerSocket(port) }.getOrNull() ?: return
        socket = server
        thread(isDaemon = true, name = "setup-server") {
            while (!server.isClosed) {
                val client = runCatching { server.accept() }.getOrNull() ?: break
                thread(isDaemon = true) { runCatching { client.use(::handle) } }
            }
        }
    }

    fun stop() { runCatching { socket?.close() }; socket = null }

    private fun handle(s: Socket) {
        s.soTimeout = 8000
        val input = s.getInputStream().bufferedReader()
        val request = input.readLine() ?: return
        var length = 0
        while (true) {
            val line = input.readLine() ?: break
            if (line.isEmpty()) break
            if (line.startsWith("content-length:", ignoreCase = true)) length = line.substringAfter(':').trim().toIntOrNull() ?: 0
        }
        var message = ""
        if (request.startsWith("POST")) {
            val buf = CharArray(length.coerceIn(0, 16_384))
            var read = 0
            while (read < buf.size) { val n = input.read(buf, read, buf.size - read); if (n < 0) break; read += n }
            val form = String(buf, 0, read).split('&').mapNotNull {
                val i = it.indexOf('=')
                if (i < 0) null else URLDecoder.decode(it.substring(0, i), "UTF-8") to URLDecoder.decode(it.substring(i + 1), "UTF-8")
            }.toMap()
            message = this.form.submit(form)
        }
        val body = page(message).toByteArray()
        s.getOutputStream().apply {
            write("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray())
            write(body); flush()
        }
    }

    private fun page(message: String) = """
<!doctype html><html lang="${nl.boschtv.tv.ui.AppLanguage.locale.language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(form.title)}</title>
<style>body{font-family:system-ui,sans-serif;background:#0A0D22;color:#F1F0FF;margin:0;padding:24px;max-width:480px;margin:auto}
h1{font-size:24px}label{display:block;margin:16px 0 6px;color:#C4C8E6;font-size:14px}
input,textarea{width:100%;box-sizing:border-box;padding:14px;border-radius:12px;border:1px solid #2A3468;background:#141A40;color:#F1F0FF;font-size:16px}
button{margin-top:24px;width:100%;padding:16px;border:0;border-radius:28px;background:#3B6CFF;color:#fff;font-size:17px;font-weight:700}
p{color:#9098B8;line-height:1.5}.msg{color:#B9BEFF;font-weight:600}</style>
<h1>${esc(form.title)}</h1><p class="msg">${esc(message)}</p>
<form method="post" action="/">${form.fields()}
<button type="submit">${esc(Texts.get(R.string.setup_send))}</button></form></html>"""

    private fun localIp(): String? = runCatching {
        NetworkInterface.getNetworkInterfaces().asSequence()
            .filter { it.isUp && !it.isLoopback }
            .flatMap { it.inetAddresses.asSequence() }
            .firstOrNull { it is Inet4Address && it.isSiteLocalAddress }?.hostAddress
    }.getOrNull()
}

/** Text for the page, with < > & " made harmless. */
internal fun esc(t: String) = t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")

/** The IPTV login: a link, or server, username and password. */
private class IptvForm(private val onSubmit: (Source) -> Unit) : PhoneForm {
    override val title get() = Texts.get(R.string.setup_title)
    override fun fields() = """<label for="link">${esc(Texts.get(R.string.setup_link))}</label>
<textarea id="link" name="link" rows="3" autocapitalize="off"></textarea>
<p>${esc(Texts.get(R.string.setup_or))}</p>
<label for="host">${esc(Texts.get(R.string.server))}</label><input id="host" name="host" placeholder="${esc(Texts.get(R.string.setup_example))}" autocapitalize="off">
<label for="user">${esc(Texts.get(R.string.username))}</label><input id="user" name="user" autocapitalize="off">
<label for="pass">${esc(Texts.get(R.string.password))}</label><input id="pass" name="pass" type="password" autocapitalize="off">"""
    override fun submit(form: Map<String, String>): String {
        val src = CredentialParser.parse(form["link"].orEmpty())
            ?: Source.of(form["host"].orEmpty(), form["user"].orEmpty(), form["pass"].orEmpty())
        return if (src.isConfigured) { onSubmit(src); Texts.get(R.string.setup_sent) } else Texts.get(R.string.setup_fill)
    }
}

/** The viewer's own OpenSubtitles account: username and password. */
class SubtitlesForm(private val onSubmit: (String, String) -> Unit) : PhoneForm {
    override val title get() = Texts.get(R.string.os_phone_title)
    override fun fields() = """<p>${esc(Texts.get(R.string.os_phone_hint))}</p>
<label for="user">${esc(Texts.get(R.string.os_username))}</label><input id="user" name="user" autocapitalize="off" autocomplete="off">
<label for="pass">${esc(Texts.get(R.string.password))}</label><input id="pass" name="pass" type="password" autocomplete="current-password">"""
    override fun submit(form: Map<String, String>): String {
        val user = form["user"].orEmpty().trim(); val pass = form["pass"].orEmpty()
        if (user.isEmpty() || pass.isEmpty()) return Texts.get(R.string.os_phone_fill)
        if ('@' in user) return Texts.get(R.string.os_no_email)
        onSubmit(user, pass)
        return Texts.get(R.string.setup_sent)
    }
}
