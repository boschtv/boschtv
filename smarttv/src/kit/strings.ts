/**
 * Kotlin's string helpers under their own names. Where JavaScript has the same thing under its own
 * name (trim, startsWith, padStart, split, repeat, includes), ported code uses that directly.
 */

export function substringBefore(s: string, delimiter: string, missing: string = s): string {
  const i = s.indexOf(delimiter)
  return i < 0 ? missing : s.slice(0, i)
}

export function substringAfter(s: string, delimiter: string, missing: string = s): string {
  const i = s.indexOf(delimiter)
  return i < 0 ? missing : s.slice(i + delimiter.length)
}

export function substringBeforeLast(s: string, delimiter: string, missing: string = s): string {
  const i = s.lastIndexOf(delimiter)
  return i < 0 ? missing : s.slice(0, i)
}

export function substringAfterLast(s: string, delimiter: string, missing: string = s): string {
  const i = s.lastIndexOf(delimiter)
  return i < 0 ? missing : s.slice(i + delimiter.length)
}

export function removePrefix(s: string, prefix: string): string {
  return prefix.length > 0 && s.slice(0, prefix.length) === prefix ? s.slice(prefix.length) : s
}

export function removeSuffix(s: string, suffix: string): string {
  return suffix.length > 0 && s.slice(s.length - suffix.length) === suffix ? s.slice(0, s.length - suffix.length) : s
}

export function removeSurrounding(s: string, prefix: string, suffix: string = prefix): string {
  if (s.length >= prefix.length + suffix.length && s.slice(0, prefix.length) === prefix && s.slice(s.length - suffix.length) === suffix) {
    return s.slice(prefix.length, s.length - suffix.length)
  }
  return s
}

/** Empty or only white space. Null counts as blank (`isNullOrBlank`). */
export function isBlank(s: string | null | undefined): boolean {
  return s === null || s === undefined || s.trim().length === 0
}

export function isNotBlank(s: string | null | undefined): s is string {
  return !isBlank(s)
}

/** `s.ifBlank { other }`. */
export function ifBlank(s: string, other: () => string): string {
  return isBlank(s) ? other() : s
}

export function ifEmpty(s: string, other: () => string): string {
  return s.length === 0 ? other() : s
}

/** `a.equals(b, ignoreCase = true)`. */
export function equalsIgnoreCase(a: string | null | undefined, b: string | null | undefined): boolean {
  // Kotlin has one "nothing" (null); null and undefined both stand for it here.
  if (a === null || a === undefined || b === null || b === undefined) return (a ?? null) === (b ?? null)
  return a === b || a.toLowerCase() === b.toLowerCase()
}

export function startsWithIgnoreCase(s: string, prefix: string): boolean {
  return s.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase()
}

export function endsWithIgnoreCase(s: string, suffix: string): boolean {
  return suffix.length <= s.length && s.slice(s.length - suffix.length).toLowerCase() === suffix.toLowerCase()
}

export function containsIgnoreCase(s: string, part: string): boolean {
  return s.toLowerCase().indexOf(part.toLowerCase()) >= 0
}

const INT = /^[+-]?\d+$/
const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/

/** Kotlin's toIntOrNull: digits only (with a sign), inside the 32-bit range; otherwise null. */
export function toIntOrNull(s: string | null | undefined): number | null {
  if (s === null || s === undefined || !INT.test(s)) return null
  // + 0: Kotlin has no minus zero, and "-0" must not become one.
  const n = Number(s) + 0
  return n >= -2147483648 && n <= 2147483647 ? n : null
}

/** Kotlin's toLongOrNull. Ids and times stay well inside what a JavaScript number holds exactly. */
export function toLongOrNull(s: string | null | undefined): number | null {
  if (s === null || s === undefined || !INT.test(s)) return null
  const n = Number(s) + 0
  return Number.isSafeInteger(n) ? n : null
}

export function toDoubleOrNull(s: string | null | undefined): number | null {
  if (s === null || s === undefined) return null
  // As Java reads a double: white space around it, a trailing f or d, NaN and Infinity are all fine.
  let t = s.trim()
  const special = /^([+-]?)(NaN|Infinity)$/.exec(t)
  if (special) return special[2] === 'NaN' ? NaN : special[1] === '-' ? -Infinity : Infinity
  if (/[fFdD]$/.test(t)) t = t.slice(0, -1)
  if (!DECIMAL.test(t)) return null
  return Number(t)
}

/** `s.lines()`. */
export function lines(s: string): string[] {
  return s.split(/\r\n|\n|\r/)
}

/** `s.replaceFirstChar { it.uppercase() }`. */
export function capitalize(s: string): string {
  return s.length === 0 ? s : s.charAt(0).toUpperCase() + s.slice(1)
}

/** `"%02d".format(n)`: [n] padded with zeros to [width] digits. */
export function pad(n: number, width: number = 2): string {
  const negative = n < 0
  let digits = String(Math.abs(Math.trunc(n)))
  while (digits.length < width) digits = '0' + digits
  return negative ? '-' + digits : digits
}
