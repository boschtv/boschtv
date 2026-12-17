import { doubleToLong, javaDoubleToString, longToInt, toDoubleOrNull, toLongOrNull, trim } from './Kt'

/** A decoded JSON value: what `JSON.parse` gives. Kotlin's `Double` is a `number` here. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

function has(map: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(map, key)
}

/**
 * Tolerant view over a decoded JSON object. Xtream panels are sloppy about types (numbers as strings,
 * "" or [] where an object is expected), so nothing here ever throws on a type mismatch.
 */
export class JsonObj {
  constructor(readonly map: { readonly [key: string]: unknown }) {}

  private get(key: string): unknown {
    return has(this.map, key) ? this.map[key] : null
  }

  str(key: string): string | null {
    const v = this.get(key)
    if (typeof v === 'string') {
      const t = trim(v)
      return t.length > 0 && t.toLowerCase() !== 'null' ? t : null
    }
    if (typeof v === 'number') return v % 1 === 0 && Math.abs(v) < 1e15 ? String(doubleToLong(v)) : javaDoubleToString(v)
    if (typeof v === 'boolean') return String(v)
    return null
  }

  long(key: string): number | null {
    const v = this.get(key)
    if (typeof v === 'number') return doubleToLong(v)
    if (typeof v === 'string') {
      const t = trim(v)
      const asLong = toLongOrNull(t)
      if (asLong !== null) return asLong
      const asDouble = toDoubleOrNull(t)
      return asDouble === null ? null : doubleToLong(asDouble)
    }
    return null
  }

  int(key: string): number | null {
    const n = this.long(key)
    return n === null ? null : longToInt(n)
  }

  double(key: string): number | null {
    const v = this.get(key)
    if (typeof v === 'number') return v
    if (typeof v === 'string') return toDoubleOrNull(trim(v))
    return null
  }

  bool(key: string): boolean {
    const v = this.get(key)
    if (typeof v === 'boolean') return v
    if (typeof v === 'number') return v !== 0
    if (typeof v === 'string') return v === '1' || v.toLowerCase() === 'true'
    return false
  }

  obj(key: string): JsonObj | null {
    return asObj(this.get(key))
  }

  list(key: string): unknown[] {
    const v = this.get(key)
    return Array.isArray(v) ? v : []
  }

  /** A value that is either a string or a list of strings; returns the first non-blank one. */
  firstString(key: string): string | null {
    const v = this.get(key)
    if (typeof v === 'string') {
      const t = trim(v)
      return t.length > 0 ? t : null
    }
    if (Array.isArray(v)) {
      for (const item of v) {
        if (typeof item === 'string') {
          const t = trim(item)
          if (t.length > 0) return t
        }
      }
    }
    return null
  }
}

/** `value.asObj()`: a JSON object, or null for anything else (a list, text, nothing). */
export function asObj(value: unknown): JsonObj | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? new JsonObj(value as { [key: string]: unknown }) : null
}
