import { Source } from './Xtream'

/**
 * Pulls host/username/password out of a pasted Xtream or M3U link, or "server: / user: / pass:" text.
 *
 * Java's `\s` is only the ASCII white space and its `(?i)` only the ASCII letters; the patterns below spell
 * that out so a pasted non-breaking space ends a word here as it does on Android.
 */
const WS = ' \\t\\n\\x0B\\f\\r'
const labeled = (names: string) => `^[${WS}]*(?:${names})[${WS}]*[:=][${WS}]*([^${WS}]+)[${WS}]*$`

// `urlRegex` has the g flag and is used with a fresh lastIndex each time: it is never shared between calls.
const URL_PATTERN = 'https?://[^\\s"\'<>]+'
const server = new RegExp(labeled('server|host|url|portal'), 'im')
const user = new RegExp(labeled('username|user|login|gebruikersnaam'), 'im')
const pass = new RegExp(labeled('password|pass|wachtwoord'), 'im')

/** The parts of an address that java.net.URI gives: scheme, raw authority, raw query. */
interface Uri {
  scheme: string | null
  rawAuthority: string | null
  rawQuery: string | null
}

/**
 * `URI(text)` as far as this parser needs it: null where Java's URI would refuse the text (characters that
 * may never appear in an address, or a % that is not followed by two hex digits).
 */
function parseUri(text: string): Uri | null {
  if (/[\\^`{|}]/.test(text) || /%(?![0-9a-fA-F]{2})/.test(text)) return null
  const m = /^(?:([^:/?#]+):)?(?:\/\/([^/?#]*))?([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/.exec(text)
  if (!m) return null
  return { scheme: m[1] ?? null, rawAuthority: m[2] ?? null, rawQuery: m[4] ?? null }
}

/**
 * URLDecoder.decode(s, "UTF-8"): + is a space, %XX are bytes of UTF-8 (broken ones become U+FFFD, as in Java).
 * A % that is not followed by two hex digits is kept as written (Java throws there).
 */
export function urlDecode(s: string): string {
  const text = s.replace(/\+/g, ' ')
  if (text.indexOf('%') < 0) return text
  let out = ''
  let i = 0
  while (i < text.length) {
    if (text.charAt(i) === '%' && /^[0-9a-fA-F]{2}$/.test(text.substr(i + 1, 2))) {
      const bytes: number[] = []
      while (text.charAt(i) === '%' && /^[0-9a-fA-F]{2}$/.test(text.substr(i + 1, 2))) {
        bytes.push(parseInt(text.substr(i + 1, 2), 16))
        i += 3
      }
      out += new TextDecoder('utf-8').decode(new Uint8Array(bytes))
    } else {
      out += text.charAt(i)
      i++
    }
  }
  return out
}

export const CredentialParser = {
  parse(text: string): Source | null {
    const urlRegex = new RegExp(URL_PATTERN, 'gi')
    for (let m = urlRegex.exec(text); m !== null; m = urlRegex.exec(text)) {
      const uri = parseUri(m[0].trim())
      if (!uri) continue
      const q = new Map<string, string>()
      if (uri.rawQuery !== null) {
        uri.rawQuery.split('&').forEach((part) => {
          const i = part.indexOf('=')
          if (i >= 0) q.set(urlDecode(part.substring(0, i)), urlDecode(part.substring(i + 1)))
        })
      }
      const u = q.get('username')
      if (u === undefined || u.trim() === '') continue
      const p = q.get('password')
      if (p === undefined || p.trim() === '') continue
      if (uri.scheme === null || uri.rawAuthority === null) continue
      return Source.of(`${uri.scheme}://${uri.rawAuthority}`, u, p)
    }
    const h = server.exec(text)
    if (!h) return null
    const u = user.exec(text)
    if (!u) return null
    const p = pass.exec(text)
    if (!p) return null
    return Source.of(h[1], u[1], p[1])
  },
}
