/**
 * setup/SetupServer.kt: the tiny one-page web server that lets a login be typed or pasted on a phone.
 *
 * Android's server reads the socket itself. Here the socket belongs to the TV (`platform.phoneSetup`: on
 * LG a small Node.js service packed into the app, platforms/webos/service/setup.js), and everything the
 * Kotlin file decides is a plain function: a request (method, path, body) in, a response (status,
 * headers, HTML) out, so it runs the same in a test, in a browser and on a TV. [SetupServer.handle] is
 * Kotlin's `handle(Socket)` without the socket.
 *
 * Samsung (Tizen) has no server yet, on purpose. A Tizen package may carry a "web service" (JavaScript on
 * Node.js, no screen) next to the app, but Tizen's guide says the TV web service needed partner-level
 * certification in Tizen 3.0; Samsung documents it only for Smart Hub previews, says to check the
 * capability `http://tizen.org/feature/web.service` first, and nowhere says such a service may listen
 * on a port of the home network (forum posts report a listening service that browsers could not reach).
 * Code that nobody can try is not written. To find out, someone with a Samsung TV in developer mode would
 * package a web service that runs `require('http').createServer(...).listen(8765)`, start it from the app
 * with `tizen.application.launchAppControl`, and open http://<TV address>:8765 from a phone; and then ask
 * Samsung's seller office whether a store app may ship it.
 */
import { CredentialParser, urlDecode } from '../data/xtream/CredentialParser'
import { Source } from '../data/xtream/Xtream'
import type { PhoneRequest, PhoneResponse, PhoneSetup } from '../platform/Platform'
import { Texts, t } from '../ui/Texts'

/** What the phone page asks for, and what happens with the answer (the message shown on the phone). */
export interface PhoneForm {
  readonly title: string
  /** The form's fields, as HTML. */
  fields(): string
  submit(form: Record<string, string>): string
}

/** The most of a POST body that is read (Kotlin: `length.coerceIn(0, 16_384)`). */
export const MAX_BODY = 16_384

/**
 * Tiny one-page web server so a login can be typed or pasted on a phone instead of with the remote.
 * Only runs while the screen that asks for it is open, on the local network.
 */
export class SetupServer {
  readonly port = 8765
  private running = false

  /** [host]: the TV's server (`platform.phoneSetup`); null where the TV has none. */
  constructor(
    private readonly form: PhoneForm,
    private readonly host: PhoneSetup | null = null,
  ) {}

  /** The IPTV login: [onSubmit] gets what the phone sent. */
  static iptv(onSubmit: (src: Source) => void, host: PhoneSetup | null = null): SetupServer {
    return new SetupServer(new IptvForm(onSubmit), host)
  }

  /**
   * Starts listening and gives the address to show ("http://192.168.1.20:8765"), or null when no phone
   * can reach the TV. Kotlin has `start()` and `address` apart; the address is only worth showing when
   * the server really listens, and on a TV both come from the same service.
   */
  async start(): Promise<string | null> {
    if (this.host === null) return null
    this.running = true
    return this.host.start(this.port, (request) => this.handle(request))
  }

  stop(): void {
    if (!this.running || this.host === null) return
    this.running = false
    this.host.stop()
  }

  /**
   * One request from a phone. Every address gets the page; a POST is the form being sent. Null: the
   * request could not be read (Kotlin: URLDecoder throws and the connection closes without an answer).
   */
  handle(request: PhoneRequest): PhoneResponse | null {
    let message = ''
    if (request.method.slice(0, 4) === 'POST') {
      const form = parseForm(request.body.slice(0, MAX_BODY))
      if (form === null) return null
      message = this.form.submit(form)
    }
    return {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' },
      body: page(this.form, message),
    }
  }
}

/**
 * `application/x-www-form-urlencoded` the way SetupServer.kt reads it: split at `&`, a part without `=`
 * is skipped, both sides through URLDecoder, the last of two equal names wins. Null where Java's
 * URLDecoder throws (a `%` without two hex digits after it).
 */
export function parseForm(body: string): Record<string, string> | null {
  const out: Record<string, string> = {}
  const parts = body.split('&')
  for (let i = 0; i < parts.length; i++) {
    const it = parts[i]!
    const at = it.indexOf('=')
    if (at < 0) continue
    const name = it.substring(0, at)
    const value = it.substring(at + 1)
    if (malformed(name) || malformed(value)) return null
    out[urlDecode(name)] = urlDecode(value)
  }
  return out
}

function malformed(s: string): boolean {
  return /%(?![0-9a-fA-F]{2})/.test(s)
}

/** The page, as SetupServer.kt writes it (the leading line break of the Kotlin raw string included). */
export function page(form: PhoneForm, message: string): string {
  return `
<!doctype html><html lang="${Texts.language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(form.title)}</title>
<style>body{font-family:system-ui,sans-serif;background:#0A0A24;color:#F2F5FC;margin:0;padding:24px;max-width:480px;margin:auto}
h1{font-size:24px}label{display:block;margin:16px 0 6px;color:#C3C8E0;font-size:14px}
input,textarea{width:100%;box-sizing:border-box;padding:14px;border-radius:12px;border:1px solid #2A2960;background:#15143F;color:#F2F5FC;font-size:16px}
button{margin-top:24px;width:100%;padding:16px;border:0;border-radius:28px;background:#2979FF;color:#fff;font-size:17px;font-weight:700}
p{color:#9096B5;line-height:1.5}.msg{color:#7FB0FF;font-weight:600}</style>
<h1>${esc(form.title)}</h1><p class="msg">${esc(message)}</p>
<form method="post" action="/">${form.fields()}
<button type="submit">${esc(t('setup_send'))}</button></form></html>`
}

/** Text for the page, with < > & " made harmless. */
export function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** The IPTV login: a link, or server, username and password. */
export class IptvForm implements PhoneForm {
  constructor(private readonly onSubmit: (src: Source) => void) {}
  get title(): string {
    return t('setup_title')
  }
  fields(): string {
    return `<label for="link">${esc(t('setup_link'))}</label>
<textarea id="link" name="link" rows="3" autocapitalize="off"></textarea>
<p>${esc(t('setup_or'))}</p>
<label for="host">${esc(t('server'))}</label><input id="host" name="host" placeholder="${esc(t('setup_example'))}" autocapitalize="off">
<label for="user">${esc(t('username'))}</label><input id="user" name="user" autocapitalize="off">
<label for="pass">${esc(t('password'))}</label><input id="pass" name="pass" type="password" autocapitalize="off">`
  }
  submit(form: Record<string, string>): string {
    const src = CredentialParser.parse(form['link'] ?? '') ?? Source.of(form['host'] ?? '', form['user'] ?? '', form['pass'] ?? '')
    if (src.isConfigured) {
      this.onSubmit(src)
      return t('setup_sent')
    }
    return t('setup_fill')
  }
}

/** The viewer's own OpenSubtitles account: username and password. */
export class SubtitlesForm implements PhoneForm {
  constructor(private readonly onSubmit: (user: string, pass: string) => void) {}
  get title(): string {
    return t('os_phone_title')
  }
  fields(): string {
    return `<p>${esc(t('os_phone_hint'))}</p>
<label for="user">${esc(t('os_username'))}</label><input id="user" name="user" autocapitalize="off" autocomplete="off">
<label for="pass">${esc(t('password'))}</label><input id="pass" name="pass" type="password" autocomplete="current-password">`
  }
  submit(form: Record<string, string>): string {
    const user = (form['user'] ?? '').trim()
    const pass = form['pass'] ?? ''
    if (user === '' || pass === '') return t('os_phone_fill')
    if (user.indexOf('@') >= 0) return t('os_no_email')
    this.onSubmit(user, pass)
    return t('setup_sent')
  }
}
