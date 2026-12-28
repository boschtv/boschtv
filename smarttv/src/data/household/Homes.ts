/**
 * The same film or series can be known under another key at another provider ("m:t27205" at one that gives TMDB
 * numbers, "m:n:inception:2010" at one that does not). This finds the key this device's catalog uses for it.
 */
import { Titles } from '../../core/Text'

export interface KnownTitle { key: string; name: string; search: string; year: number | null }

/** The catalog, as far as this needs it. */
export interface TitleLook {
  get(key: string): KnownTitle | undefined
  all(): readonly KnownTitle[]
}

export interface Named { key: string; name: string; year: number | null; tmdb: number | null }

/** "s:t1399:nl" → 1399; null for a key made of a name. */
export function tmdbOf(key: string): number | null {
  const m = /^[ms]:t(\d+)(:nl)?$/.exec(key)
  return m ? Number(m[1]) : null
}

/** What a key says by itself, for a title this catalog does not have. */
export function namedByKey(key: string): Named {
  const m = /^[ms]:n:(.*):(\d+)(?::nl)?$/.exec(key)
  return { key, name: m ? m[1]! : '', year: m && m[2] !== '0' ? Number(m[2]) : null, tmdb: tmdbOf(key) }
}

const dubbed = (key: string) => /:nl$/.test(key)

export class Homes {
  private names: Map<string, string | null> | null = null

  constructor(private readonly titles: TitleLook) {}

  /** The catalog changed: look again. */
  forget(): void {
    this.names = null
  }

  /** The key [item] has here; its own when the catalog does not have it (or has two it could be). */
  of(item: Named): string {
    const { key } = item
    if (this.titles.get(key) !== undefined) return key
    const tmdb = item.tmdb ?? tmdbOf(key)
    const end = dubbed(key) ? ':nl' : ''
    if (tmdb !== null) {
      const byNumber = `${key[0]}:t${tmdb}${end}`
      if (this.titles.get(byNumber) !== undefined) return byNumber
    }
    if (item.name === '') return key
    const found = this.byName().get(nameKey(key, Titles.fold(item.name), item.year))
    if (!found) return key
    const other = tmdbOf(found)
    return tmdb !== null && other !== null && other !== tmdb ? key : found
  }

  /** Made only when a title is not simply there: a catalog can hold 50,000 of them. */
  private byName(): Map<string, string | null> {
    if (this.names === null) {
      const names = new Map<string, string | null>()
      for (const t of this.titles.all()) {
        const k = nameKey(t.key, t.search, t.year)
        names.set(k, names.has(k) ? null : t.key)
      }
      this.names = names
    }
    return this.names
  }
}

const nameKey = (key: string, search: string, year: number | null) => `${key[0]}|${dubbed(key) ? 1 : 0}|${search}|${year ?? 0}`
