/**
 * What Kotlin, the JVM and Android's ICU do that JavaScript does not do the same way. Every file in
 * src/core uses these instead of the JavaScript originals where the answers differ (white space, what a
 * letter is, what \w and \b match, how a Long mask is combined). See README.md in this folder.
 */
import {
  CfAstral, CfBmp, LAstral, LBmp, LlAstral, LlBmp, LmAstral, LmBmp, MAstral, MBmp, MnAstral, MnBmp, NdAstral, NdBmp,
  SkAstral, SkBmp, SoAstral, SoBmp, WordBmp,
} from './UnicodeClasses'

// ---------------------------------------------------------------------------------------------
// Enums

/**
 * Base of every Kotlin `enum class`: `name` and `ordinal` like Kotlin's. An enum is a class with one
 * `static readonly` instance per entry and a static `entries` list; compare entries with `===`.
 */
export class KEnum<N extends string = string> {
  constructor(readonly name: N, readonly ordinal: number) {}
  toString(): string {
    return this.name
  }
}

// ---------------------------------------------------------------------------------------------
// Characters and white space (Kotlin's Char functions look at one UTF-16 unit, like these)

const LETTER = new RegExp('^[' + LBmp + ']$')
const DIGIT = new RegExp('^[' + NdBmp + ']$')

export function isLetter(c: string): boolean {
  return LETTER.test(c)
}

export function isDigit(c: string): boolean {
  return DIGIT.test(c)
}

/** Kotlin's `Char.isWhitespace`: Java's white space plus every space separator (so also the no-break space). */
export function isWhitespace(c: string): boolean {
  const n = c.charCodeAt(0)
  return (
    (n >= 9 && n <= 13) || (n >= 0x1c && n <= 0x20) || n === 0xa0 || n === 0x1680 || (n >= 0x2000 && n <= 0x200a) ||
    n === 0x2028 || n === 0x2029 || n === 0x202f || n === 0x205f || n === 0x3000
  )
}

export function isLetterOrDigit(c: string): boolean {
  return isLetter(c) || isDigit(c)
}

export function trimStart(s: string): string {
  let i = 0
  while (i < s.length && isWhitespace(s.charAt(i))) i++
  return s.slice(i)
}

export function trimEnd(s: string): string {
  let i = s.length
  while (i > 0 && isWhitespace(s.charAt(i - 1))) i--
  return s.slice(0, i)
}

/** Kotlin's `String.trim()`. JavaScript's trim() also removes the byte order mark and misses \u001C-\u001F. */
export function trim(s: string): string {
  return trimEnd(trimStart(s))
}

/** `s.trim(' ', '-')`: only these characters at both ends. */
export function trimChars(s: string, chars: string): string {
  let a = 0
  let b = s.length
  while (a < b && chars.indexOf(s.charAt(a)) >= 0) a++
  while (b > a && chars.indexOf(s.charAt(b - 1)) >= 0) b--
  return s.slice(a, b)
}

export function trimStartChars(s: string, chars: string): string {
  let a = 0
  while (a < s.length && chars.indexOf(s.charAt(a)) >= 0) a++
  return s.slice(a)
}

export function trimEndChars(s: string, chars: string): string {
  let b = s.length
  while (b > 0 && chars.indexOf(s.charAt(b - 1)) >= 0) b--
  return s.slice(0, b)
}

/** Kotlin's `isBlank` / `isNullOrBlank`: nothing but white space (null counts as blank). */
export function isBlank(s: string | null | undefined): boolean {
  if (s === null || s === undefined) return true
  for (let i = 0; i < s.length; i++) if (!isWhitespace(s.charAt(i))) return false
  return true
}

/** `s.ifBlank { other }` */
export function ifBlank(s: string, other: () => string): string {
  return isBlank(s) ? other() : s
}

/** `s.removeRange(first..last)` with Kotlin's inclusive range. */
export function removeRange(s: string, first: number, last: number): string {
  return s.slice(0, first) + s.slice(last + 1)
}

// ---------------------------------------------------------------------------------------------
// Long masks. JavaScript's | and & work on 32 bits, so a genre or service mask with more than 31 entries
// would silently lose bits. These work on whole numbers up to 2^53 (a mask is never negative).

const TWO32 = 4294967296

/** `1L shl n` */
export function bit(n: number): number {
  return Math.pow(2, n)
}

/** `a or b` */
export function maskOr(a: number, b: number): number {
  const hi = (Math.floor(a / TWO32) | Math.floor(b / TWO32)) >>> 0
  const lo = ((a % TWO32) | (b % TWO32)) >>> 0
  return hi * TWO32 + lo
}

/** `a and b` */
export function maskAnd(a: number, b: number): number {
  const hi = (Math.floor(a / TWO32) & Math.floor(b / TWO32)) >>> 0
  const lo = ((a % TWO32) & (b % TWO32)) >>> 0
  return hi * TWO32 + lo
}

/** `a and b != 0L` */
export function maskHas(a: number, b: number): boolean {
  return maskAnd(a, b) !== 0
}

/** `a or b or c ...` */
export function maskOfBits(...bits: number[]): number {
  let m = 0
  for (const b of bits) m = maskOr(m, b)
  return m
}

// ---------------------------------------------------------------------------------------------
// Numbers

/** Kotlin's `Double.toLong()`: truncates, saturates, NaN is 0. */
export function doubleToLong(v: number): number {
  if (v !== v) return 0
  if (v >= 9223372036854775807) return 9223372036854775807
  if (v <= -9223372036854775808) return -9223372036854775808
  // "+ 0" turns -0 into 0, as a Long has no negative zero.
  return (v < 0 ? Math.ceil(v) : Math.floor(v)) + 0
}

/** Kotlin's `Long.toInt()`: the low 32 bits. */
export function longToInt(v: number): number {
  if (v >= 9223372036854775807) return -1
  if (v <= -9223372036854775808) return 0
  const t = v < 0 ? Math.ceil(v) : Math.floor(v)
  return t % TWO32 | 0
}

/** Kotlin's `Float` is 32 bits: results that Kotlin rounds to a Float go through here. */
export const f32 = Math.fround

/** `Double.toString()` as Java writes it ("1.0E-5", "100.25", "1.0E7"). */
export function javaDoubleToString(v: number): string {
  if (v !== v) return 'NaN'
  if (v === Infinity) return 'Infinity'
  if (v === -Infinity) return '-Infinity'
  if (v === 0) return 1 / v < 0 ? '-0.0' : '0.0'
  const a = Math.abs(v)
  const sign = v < 0 ? '-' : ''
  if (a >= 1e-3 && a < 1e7) {
    const s = String(a)
    return sign + (s.indexOf('.') < 0 ? s + '.0' : s)
  }
  const e = a.toExponential() // "1.2345e+21"
  const at = e.indexOf('e')
  let mantissa = e.slice(0, at)
  if (mantissa.indexOf('.') < 0) mantissa += '.0'
  return sign + mantissa + 'E' + String(Number(e.slice(at + 1)))
}

const DOUBLE_SYNTAX = /^[+-]?(NaN|Infinity|((\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)[fFdD]?)$/
const JAVA_SPACE = /^[\u0000-\u0020]+|[\u0000-\u0020]+$/g

/** `s.toDoubleOrNull()` with Java's rules: also "1.5f", "NaN", "Infinity". Hexadecimal floats are not supported. */
export function toDoubleOrNull(s: string): number | null {
  const t = s.replace(JAVA_SPACE, '')
  if (!DOUBLE_SYNTAX.test(t)) return null
  if (t.indexOf('NaN') >= 0) return NaN
  const neg = t.charAt(0) === '-'
  const body = t.replace(/^[+-]/, '')
  if (body === 'Infinity') return neg ? -Infinity : Infinity
  const n = Number(body.replace(/[fFdD]$/, ''))
  return neg ? -n : n
}

// Kotlin reads any Unicode decimal digit ("٣") in toLong/toInt; these ranges are the BMP ones, each run of ten
// starting at its zero.
const DIGIT_RUNS: Array<[number, number]> = (() => {
  const runs: Array<[number, number]> = []
  for (let i = 0; i < NdBmp.length; i++) {
    const from = NdBmp.charCodeAt(i)
    if (NdBmp.charAt(i + 1) === '-') {
      runs.push([from, NdBmp.charCodeAt(i + 2)])
      i += 2
    } else runs.push([from, from])
  }
  return runs
})()

/** The same text with every Unicode decimal digit written as 0-9. */
function asciiDigits(s: string): string {
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 128) { out += s.charAt(i); continue }
    let mapped = s.charAt(i)
    for (const [from, to] of DIGIT_RUNS) {
      if (c >= from && c <= to) { mapped = String((c - from) % 10); break }
    }
    out += mapped
  }
  return out
}

const LONG_SYNTAX = /^[+-]?[0-9]+$/

/** `s.toLongOrNull()`. A value beyond 2^53 is not exact here: ids and times never get that big. */
export function toLongOrNull(s: string): number | null {
  const t = asciiDigits(s)
  if (!LONG_SYNTAX.test(t)) return null
  const n = Number(t)
  return n >= -9223372036854775808 && n < 9223372036854775808 ? n : null
}

/** `s.toIntOrNull()` */
export function toIntOrNull(s: string): number | null {
  const n = toLongOrNull(s)
  return n !== null && n >= -2147483648 && n <= 2147483647 ? n : null
}

/**
 * `"%.1f".format(Locale.ROOT, v)`: Java rounds the shortest decimal text of the number half up
 * (4.55 gives "4.6"), where JavaScript's toFixed rounds the exact binary value (4.55 gives "4.5").
 */
export function formatFixed(v: number, digits: number): string {
  const neg = v < 0
  const text = String(Math.abs(v))
  if (text.indexOf('e') >= 0) return (neg ? '-' : '') + Math.abs(v).toFixed(digits)
  const dot = text.indexOf('.')
  const whole = dot < 0 ? text : text.slice(0, dot)
  const frac = dot < 0 ? '' : text.slice(dot + 1)
  const padded = (frac + '0'.repeat(digits + 1)).slice(0, Math.max(frac.length, digits + 1))
  let keep = whole + padded.slice(0, digits)
  if (padded.charAt(digits) >= '5') keep = incrementDecimal(keep)
  const intLen = keep.length - digits
  const out = digits > 0 ? keep.slice(0, intLen) + '.' + keep.slice(intLen) : keep
  return (neg && /[1-9]/.test(out) ? '-' : neg ? '-' : '') + out
}

function incrementDecimal(digits: string): string {
  const arr = digits.split('')
  let i = arr.length - 1
  while (i >= 0) {
    if (arr[i] === '9') { arr[i] = '0'; i-- } else { arr[i] = String(Number(arr[i]) + 1); return arr.join('') }
  }
  return '1' + arr.join('')
}

// ---------------------------------------------------------------------------------------------
// Regular expressions. Kotlin patterns run on Android through ICU; JavaScript's differ in what \w, \b,
// \d, \s, ".", "$" and \p{...} mean, and the TVs have no lookbehind, \p{...} or named groups. Patterns are
// written here as in the Kotlin file, with two exceptions: \b is written as BS (before a word character)
// or BE (after a word character), because it cannot be translated mechanically.

const SPACE_BODY = '\\t\\n\\f\\r \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000'
const DOT = '[^\\n\\r\\u000B\\u000C\\u0085\\u2028\\u2029]'
const END = '(?=(?:\\r\\n|[\\n\\r\\u0085\\u2028\\u2029])?(?![\\s\\S]))'

/** ICU's `\b` before a word character: "start or a non-word character". It uses up that character. */
export const BS = '(?:^|[^' + WordBmp + '])'
/** ICU's `\b` after a word character: "not followed by a word character". */
export const BE = '(?![' + WordBmp + '])'
/** One ICU word character. */
export const WORD = '[' + WordBmp + ']'

/**
 * `\p{N}`: the decimal digits (\p{Nd}) and the letter-like numbers and other numbers (\p{Nl}, \p{No}: "²", "½", "Ⅳ").
 * Written out from Node's Unicode tables as contracts/generate-unicode.mjs does its classes (its output is
 * what is imported above): Nl and No come from `[\p{Nl}\p{No}]` with the same helpers, Nd from the file.
 */
const NlNoBmp = '\u00B2-\u00B3\u00B9\u00BC-\u00BE\u09F4-\u09F9\u0B72-\u0B77\u0BF0-\u0BF2\u0C78-\u0C7E\u0D58-\u0D5E\u0D70-\u0D78\u0F2A-\u0F33\u1369-\u137C\u16EE-\u16F0\u17F0-\u17F9\u19DA\u2070\u2074-\u2079\u2080-\u2089\u2150-\u2182\u2185-\u2189\u2460-\u249B\u24EA-\u24FF\u2776-\u2793\u2CFD\u3007\u3021-\u3029\u3038-\u303A\u3192-\u3195\u3220-\u3229\u3248-\u324F\u3251-\u325F\u3280-\u3289\u32B1-\u32BF\uA6E6-\uA6EF\uA830-\uA835'
const NlNoAstral = '\uD800[\uDD07-\uDD33\uDD40-\uDD78\uDD8A-\uDD8B\uDEE1-\uDEFB\uDF20-\uDF23\uDF41\uDF4A\uDFD1-\uDFD5]|\uD802[\uDC58-\uDC5F\uDC79-\uDC7F\uDCA7-\uDCAF\uDCFB-\uDCFF\uDD16-\uDD1B\uDDBC-\uDDBD\uDDC0-\uDDCF\uDDD2-\uDDFF\uDE40-\uDE48\uDE7D-\uDE7E\uDE9D-\uDE9F\uDEEB-\uDEEF\uDF58-\uDF5F\uDF78-\uDF7F\uDFA9-\uDFAF]|\uD803[\uDCFA-\uDCFF\uDE60-\uDE7E\uDF1D-\uDF26\uDF51-\uDF54\uDFC5-\uDFCB]|\uD804[\uDC52-\uDC65\uDDE1-\uDDF4]|\uD805[\uDF3A-\uDF3B]|\uD806[\uDCEA-\uDCF2]|\uD807[\uDC5A-\uDC6C\uDFC0-\uDFD4]|\uD809[\uDC00-\uDC6F\uDC75-\uDC7F\uDD50-\uDE86]|\uD81A[\uDF5B-\uDF61]|\uD81B[\uDE80-\uDE96\uDFF4-\uDFF6]|\uD834[\uDEC0-\uDED3\uDEE0-\uDEF3\uDF60-\uDF78]|\uD83A[\uDCC7-\uDCCF]|\uD83B[\uDC71-\uDCAB\uDCAD-\uDCAF\uDCB1-\uDCB4\uDD01-\uDD2D\uDD2F-\uDD3D]|\uD83C[\uDD00-\uDD0C]'
export const NBmp = NdBmp + NlNoBmp
export const NAstral = NdAstral + '|' + NlNoAstral

type Property = { bmp: string; astral: string }
const PROPERTIES: Record<string, Property> = {
  L: { bmp: LBmp, astral: LAstral },
  N: { bmp: NBmp, astral: NAstral },
  Nd: { bmp: NdBmp, astral: NdAstral },
  Ll: { bmp: LlBmp, astral: LlAstral },
  Mn: { bmp: MnBmp, astral: MnAstral },
  M: { bmp: MBmp, astral: MAstral },
  So: { bmp: SoBmp, astral: SoAstral },
  Sk: { bmp: SkBmp, astral: SkAstral },
  Lm: { bmp: LmBmp, astral: LmAstral },
  Cf: { bmp: CfBmp, astral: CfAstral },
}

function property(name: string): Property {
  const p = PROPERTIES[name]
  if (!p) throw new Error('no such Unicode class in core/UnicodeClasses: ' + name)
  return p
}

/** Turns a pattern written for Kotlin into one that gives the same answers in JavaScript. */
export function translatePattern(source: string): string {
  let out = ''
  let i = 0
  while (i < source.length) {
    const c = source.charAt(i)
    if (c === '\\') {
      const n = source.charAt(i + 1)
      if (n === 'p' || n === 'P') {
        const close = source.indexOf('}', i)
        const p = property(source.slice(i + 3, close))
        out += n === 'p' ? '(?:[' + p.bmp + ']' + (p.astral ? '|' + p.astral : '') + ')' : '[^' + p.bmp + ']'
        i = close + 1
      } else if (n === 'w') { out += '[' + WordBmp + ']'; i += 2 }
      else if (n === 'W') { out += '[^' + WordBmp + ']'; i += 2 }
      else if (n === 'd') { out += '[' + NdBmp + ']'; i += 2 }
      else if (n === 'D') { out += '[^' + NdBmp + ']'; i += 2 }
      else if (n === 's') { out += '[' + SPACE_BODY + ']'; i += 2 }
      else if (n === 'S') { out += '[^' + SPACE_BODY + ']'; i += 2 }
      else if (n === 'b' || n === 'B') throw new Error('write \\b as BS or BE, not as ' + source)
      else { out += c + n; i += 2 }
    } else if (c === '[') {
      const end = classEnd(source, i)
      out += translateClass(source.slice(i + 1, end), source.charAt(i + 1) === '^')
      i = end + 1
    } else if (c === '.') { out += DOT; i++ }
    else if (c === '$') { out += END; i++ }
    else { out += c; i++ }
  }
  return out
}

function classEnd(source: string, start: number): number {
  let i = start + 1
  if (source.charAt(i) === '^') i++
  if (source.charAt(i) === ']') i++
  while (i < source.length && source.charAt(i) !== ']') i += source.charAt(i) === '\\' ? 2 : 1
  return i
}

/** The inside of a [...] class: \w \d \s \p{..} become ranges; outside-the-BMP members become alternatives. */
function translateClass(body: string, negated: boolean): string {
  let inner = negated ? body.slice(1) : body
  let kept = ''
  const astral: string[] = []
  for (let i = 0; i < inner.length; ) {
    const c = inner.charAt(i)
    if (c === '\\') {
      const n = inner.charAt(i + 1)
      if (n === 'p') {
        const close = inner.indexOf('}', i)
        const p = property(inner.slice(i + 3, close))
        kept += p.bmp
        if (p.astral) astral.push(p.astral)
        i = close + 1
      } else if (n === 'w') { kept += WordBmp; i += 2 }
      else if (n === 'd') { kept += NdBmp; i += 2 }
      else if (n === 's') { kept += SPACE_BODY; i += 2 }
      else { kept += c + n; i += 2 }
    } else { kept += c; i++ }
  }
  inner = kept
  if (astral.length === 0) return (negated ? '[^' : '[') + inner + ']'
  // A pair is one character: either not among the members, or left whole.
  if (negated) return '(?:[^' + inner + '\\uD800-\\uDFFF]|(?!' + astral.join('|') + ')[\\uD800-\\uDBFF][\\uDC00-\\uDFFF])'
  return '(?:[' + inner + ']|' + astral.join('|') + ')'
}

export interface MatchResult {
  /** The matched text. */
  readonly value: string
  /** Index of the first character. */
  readonly start: number
  /** Index of the last character (Kotlin's `range.last`); `start - 1` for an empty match. */
  readonly last: number
  /** `groupValues`: whole match first; a group that did not take part is "". */
  readonly groupValues: string[]
}

function toMatch(m: RegExpExecArray): MatchResult {
  const start = m.index
  const value = m[0]
  return { value, start, last: start + value.length - 1, groupValues: [value, ...Array.prototype.slice.call(m, 1).map((g: string | undefined) => g ?? '')] }
}

/**
 * Kotlin's `Regex`. [source] is a Kotlin pattern (see above). A pattern that starts with BS has used up one
 * character in front of the real match; it is taken off again, so `start`/`value` are what Kotlin gives.
 */
export class Regex {
  private readonly js: string
  private readonly flags: string
  private readonly guarded: boolean

  constructor(source: string, ignoreCase: boolean = false) {
    let src = source
    let flags = ignoreCase ? 'i' : ''
    if (src.indexOf('(?i)') === 0) { src = src.slice(4); flags = 'i' }
    this.guarded = src.indexOf(BS) === 0
    // The consumed character becomes group 1 so that it can be told apart: group numbers of the pattern shift by one.
    this.js = this.guarded ? '(' + BS + ')' + translatePattern(src.slice(BS.length)) : translatePattern(src)
    this.flags = flags
  }

  private plain: RegExp | null = null

  /**
   * Without the g flag one expression can be shared (it keeps no position). With it, a fresh one every
   * time: a /g expression carries its position and must never be shared between calls.
   */
  private make(extra: string = ''): RegExp {
    if (extra === '') return this.plain ?? (this.plain = new RegExp(this.js, this.flags))
    return new RegExp(this.js, this.flags + extra)
  }

  private result(m: RegExpExecArray): MatchResult {
    if (!this.guarded) return toMatch(m)
    const prefix = m[1] ?? ''
    const shifted = [m[0].slice(prefix.length), ...Array.prototype.slice.call(m, 2)] as unknown as RegExpExecArray
    shifted.index = m.index + prefix.length
    return toMatch(shifted)
  }

  find(input: string): MatchResult | null {
    const m = this.make().exec(input)
    return m ? this.result(m) : null
  }

  findAll(input: string): MatchResult[] {
    const re = this.make('g')
    const out: MatchResult[] = []
    for (;;) {
      const m = re.exec(input)
      if (!m) break
      out.push(this.result(m))
      if (m[0].length === 0) re.lastIndex++
    }
    return out
  }

  containsMatchIn(input: string): boolean {
    return this.make().test(input)
  }

  /** `matches` / `matchEntire`: the whole input, nothing left over. */
  matchEntire(input: string): MatchResult | null {
    const re = new RegExp('^(?:' + this.js + ')(?![\\s\\S])', this.flags)
    const m = re.exec(input)
    return m ? this.result(m) : null
  }

  matches(input: string): boolean {
    return this.matchEntire(input) !== null
  }

  /** `replace(input, "$1 text")` with a replacement string, or `replace(input) { m -> ... }` with a function. */
  replace(input: string, replacement: string | ((m: MatchResult) => string)): string {
    const re = this.make('g')
    let out = ''
    let from = 0
    for (;;) {
      const m = re.exec(input)
      if (!m) break
      const r = this.result(m)
      const text = typeof replacement === 'function' ? replacement(r) : expand(replacement, r.groupValues)
      out += input.slice(from, r.start) + text
      from = r.start + r.value.length
      if (m[0].length === 0) re.lastIndex++
    }
    return out + input.slice(from)
  }

  /** `input.split(regex)`. The pattern must not have capturing groups. */
  split(input: string): string[] {
    const out: string[] = []
    let from = 0
    for (const m of this.findAll(input)) {
      if (m.value.length === 0) continue
      out.push(input.slice(from, m.start))
      from = m.start + m.value.length
    }
    out.push(input.slice(from))
    return out
  }
}

/** Java's replacement syntax: $1 is a group, \$ a dollar sign. */
function expand(replacement: string, groups: string[]): string {
  let out = ''
  for (let i = 0; i < replacement.length; i++) {
    const c = replacement.charAt(i)
    if (c === '\\') { out += replacement.charAt(++i) }
    else if (c === '$' && /\d/.test(replacement.charAt(i + 1))) { out += groups[Number(replacement.charAt(++i))] ?? '' }
    else out += c
  }
  return out
}

/** A literal as a pattern (`Regex.escape`). */
export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
