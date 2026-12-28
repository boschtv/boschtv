/** Text and bytes, without what a 2018 TV browser may lack. */
export function utf8(s: string): Uint8Array {
  const escaped = unescape(encodeURIComponent(s))
  const out = new Uint8Array(escaped.length)
  for (let i = 0; i < escaped.length; i++) out[i] = escaped.charCodeAt(i)
  return out
}

export function text(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i += 4096) s += String.fromCharCode.apply(null, Array.prototype.slice.call(b, i, i + 4096))
  return decodeURIComponent(escape(s))
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

const URL64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/** base64url without padding: how bytes travel in JSON. */
export function toBase64(b: Uint8Array): string {
  let out = ''
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0)
    out += URL64[n >> 18]! + URL64[(n >> 12) & 63]!
    if (i + 1 < b.length) out += URL64[(n >> 6) & 63]!
    if (i + 2 < b.length) out += URL64[n & 63]!
  }
  return out
}

/** Null when [s] is not base64url. */
export function fromBase64(s: string): Uint8Array | null {
  if (s.length % 4 === 1 || !/^[A-Za-z0-9_-]*$/.test(s)) return null
  const out = new Uint8Array(Math.floor((s.length * 3) / 4))
  let bits = 0, held = 0, at = 0
  for (let i = 0; i < s.length; i++) {
    bits = ((bits << 6) | URL64.indexOf(s[i]!)) & 0xffffff
    held += 6
    if (held >= 8) { held -= 8; out[at++] = (bits >> held) & 255 }
  }
  return out
}

/** Crockford's base32: no I, L, O or U, so a code can be read out loud and typed over. */
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export function toBase32(b: Uint8Array): string {
  let out = '', bits = 0, held = 0
  for (let i = 0; i < b.length; i++) {
    bits = ((bits << 8) | b[i]!) & 0xffff
    held += 8
    while (held >= 5) { held -= 5; out += B32[(bits >> held) & 31]! }
  }
  if (held > 0) out += B32[(bits << (5 - held)) & 31]!
  return out
}

/** A code as someone typed it: spaces and dashes out, and the look-alikes put right. */
export function cleanCode(typed: string): string {
  return typed.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
}
