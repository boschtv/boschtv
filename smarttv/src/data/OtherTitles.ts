import { Language } from '../core/Language'
import { SearchText } from '../core/SearchText'
import { Titles } from '../core/Text'
import { compareBy, distinct, distinctBy, groupBy, sortedBy, sortedWith } from '../kit/collections'
import type { Idb } from '../kit/idb'
import { TimeSlicer, orNull } from '../kit/scope'
import { toIntOrNull, toLongOrNull } from '../kit/strings'
import { MAIN } from './Catalog'
import { KIND_MOVIE, KIND_SERIES, OTHER_LANGUAGE, TitleCore, fingerprint } from './db/Entities'
import { Listing, MAX_COPIES, filmAlts, seriesAlts } from './Sync'
import type { Wanted } from './Wanted'

/** What the provider lists in a language the viewer does not follow: no more than it takes to find and play it. */
export interface OtherListing {
  kind: number
  id: number
  name: string
  year: number | null
  language: Language | null
  tmdb: string | null
  container: string | null
  quality: string | null
  poster: string | null
}

/** One title among them: all its listings, the one that plays first in front. */
export class OtherTitle {
  constructor(readonly key: string, readonly listings: readonly OtherListing[]) {}

  get first(): OtherListing {
    return this.listings[0] as OtherListing
  }

  /** The languages it is there in; those too broad to be one ("Asia") are not named. */
  get languages(): Language[] {
    return distinct(this.listings.map((l) => l.language).filter((l): l is Language => l !== null && l.selectable))
  }

  /** As it is stored once it has been found, each language a version of its own. */
  core(gen: number): TitleCore {
    const spoken = this.languages
    const all = this.listings.map((l) => {
      const at = l.language === null ? -1 : spoken.indexOf(l.language)
      return new Listing(l.id, at < 0 ? Language.ENGLISH : (l.language as Language), at >= 0, l.quality, null, OTHER_LANGUAGE + Math.max(at, 0), false, l.container)
    })
    const first = this.first
    const main = all[0] as Listing
    const lines = first.kind === KIND_MOVIE ? filmAlts(main, all.slice(1), MAX_COPIES) : seriesAlts(main, all.slice(1), MAX_COPIES)
    // The provider does not say what it is in, and nor do we.
    const alts = main.labelled ? lines : [`${main.id};;${MAIN};other`].concat(lines)
    const core = TitleCore({
      key: this.key, kind: first.kind, sourceId: first.id, name: first.name, search: Titles.fold(first.name), year: first.year,
      poster: this.listings.find((it) => it.poster !== null)?.poster ?? null, container: first.container, addedTs: 0, rating: 0, lang: OTHER_LANGUAGE,
      pGenres: 0, services: 0, flags: 0, topRank: 0, alts: alts.length > 0 ? alts.join('\n') : null, pPlot: null, pBackdrop: null, gen,
    })
    return { ...core, coreHash: fingerprint(core) }
  }

  /**
   * [found] by title, under the keys the catalog uses. A listing without a TMDB number goes with the one of
   * that name and year that has it. English first, then as the provider has them; a plain file before a 4K one.
   */
  static of(found: readonly OtherListing[]): OtherTitle[] {
    const named = (l: OtherListing) => `${l.kind}|${Titles.fold(l.name)}|${l.year ?? 0}`
    const numbers = new Map<string, string | null>()
    for (const l of found) {
      if (l.tmdb === null) continue
      const n = named(l)
      const had = numbers.get(n)
      numbers.set(n, had === undefined || had === l.tmdb ? l.tmdb : null)
    }
    const titles = groupBy(found, (l) => {
      const prefix = l.kind === KIND_MOVIE ? 'm' : 's'
      const tmdb = l.tmdb ?? numbers.get(named(l)) ?? null
      return tmdb !== null ? `${prefix}:t${tmdb}` : `${prefix}:n:${Titles.fold(l.name)}:${l.year ?? 0}`
    })
    return Array.from(titles).map(([key, all]) => {
      const languages = distinct(all.map((l) => l.language).filter((l): l is Language => l !== null))
      const order = sortedBy(languages, (it) => (it === Language.ENGLISH ? 0 : it.selectable ? 1 : 2))
      const place = (l: OtherListing) => (l.language === null ? order.length : order.indexOf(l.language))
      return new OtherTitle(key, sortedWith(distinctBy(all, (l) => l.id), compareBy<OtherListing>(place, (l) => (l.quality !== null ? 1 : 0))))
    })
  }
}

/** Takes the place of what there was with [commit]; without it that stays. */
export interface OtherWriter {
  add(l: OtherListing): void
  commit(): Promise<void>
  drop(): Promise<void>
}

interface Kept {
  key: string
  /** Under which of two numbers its blocks are: the other one is for the next list. */
  g: number
  blocks: number
}

interface Block {
  t: string
  g: number
  c: number
  b: Uint8Array | string
}

/** More than this is no search result any more. */
const MOST = 4000
/** How many titles go in one block. */
const BLOCK = 2000

/**
 * Everything the provider has in the languages the viewer does not follow. Too many to keep in the tables in memory
 * (often several times what is in there), and only read for a search the viewer asked for. Kotlin: a packed file;
 * here blocks of plain text beside the catalog, as an older TV cannot pack.
 */
export class OtherTitles {
  constructor(private readonly idb: Idb) {}

  private static readonly kinds = [KIND_MOVIE, KIND_SERIES]
  private static nameOf = (kind: number): string => 'other-' + kind

  async writer(kind: number): Promise<OtherWriter> {
    const { idb } = this
    const name = OtherTitles.nameOf(kind)
    const before = await orNull(() => idb.get<Kept>('meta', name))
    const g = before?.g === 0 ? 1 : 0
    const all = (of: number) => orNull(() => idb.deleteRange('chunks', [name, of, 0], [name, of, Infinity]))
    await all(g) // what an update that was cut off left behind
    const encoder = new TextEncoder()
    let lines: string[] = []
    let blocks = 0
    let failed = false
    let open = true
    // One after the other: the blocks wait here, not all in the database's queue.
    let writing: Promise<void> = Promise.resolve()
    const write = (): void => {
      const text = lines.join('\n')
      // As bytes: text that isn't all Latin takes the browser two for every letter. In memory it stays text.
      const rec: Block = { t: name, g, c: blocks++, b: idb.persistent ? encoder.encode(text) : text }
      lines = []
      writing = writing.then(() => (failed ? undefined : idb.put('chunks', rec))).catch(() => {
        failed = true
      })
    }
    return {
      add(l) {
        lines.push(otherLine(l))
        if (lines.length === BLOCK) write()
      },
      async commit() {
        if (lines.length > 0) write()
        await writing
        if (failed) return // no room for it: the old list stays, and this one goes with [drop]
        const kept: Kept = { key: name, g, blocks }
        if ((await orNull(() => idb.put('meta', kept).then(() => true))) === null) return
        open = false
        if (before) await all(before.g)
      },
      async drop() {
        if (!open) return
        open = false
        await writing
        await all(g)
      },
    }
  }

  private async read(kinds: readonly number[], take: (line: string) => boolean): Promise<OtherListing[]> {
    const found: OtherListing[] = []
    const decoder = new TextDecoder('utf-8')
    const slicer = new TimeSlicer()
    for (const kind of kinds) {
      const name = OtherTitles.nameOf(kind)
      // What cannot be read is written again with the next update.
      const kept = await orNull(() => this.idb.get<Kept>('meta', name))
      for (let c = 0; c < (kept?.blocks ?? 0); c++) {
        const rec = await orNull(() => this.idb.get<Block>('chunks', [name, kept!.g, c]))
        if (!rec) continue
        const lines = (typeof rec.b === 'string' ? rec.b : decoder.decode(rec.b)).split('\n')
        for (let i = 0; i < lines.length; i++) {
          if (i % 256 === 0 && slicer.due()) await slicer.rest()
          const line = lines[i] as string
          if (!take(line)) continue
          const l = otherListing(kind, line)
          if (l !== null) found.push(l)
          if (found.length >= MOST) return found
        }
      }
    }
    return found
  }

  /** What [w] finds by name, kind and year: names that begin with it first, then the newest. */
  async search(w: Wanted): Promise<OtherTitle[]> {
    if (!w.typed) return []
    const typed = Titles.fold(w.text)
    const words = w.words
    const found = (await this.read(w.kind !== null ? [w.kind] : OtherTitles.kinds, (l) =>
      w.named ? SearchText.all(words, SearchText.fold(nameIn(l))) : foldedIn(l).indexOf(typed) >= 0,
    )).filter((l) => w.years.length === 0 || w.years.some((y) => l.year !== null && l.year >= y.from && l.year <= y.to))
    return sortedWith(OtherTitle.of(found), compareBy<OtherTitle>((it) => (Titles.fold(it.first.name).startsWith(typed) ? 0 : 1), (it) => -(it.first.year ?? 0)))
  }

  /** The titles under [keys], as the provider has them now; [names]: their name and year ("dune|2021"). */
  async of(kind: number, keys: ReadonlySet<string>, names: ReadonlySet<string>): Promise<OtherTitle[]> {
    if (keys.size === 0) return []
    const numbers = new Set<string>()
    keys.forEach((k) => {
      if (k.charAt(2) === 't') numbers.add(k.slice(3))
    })
    const found = await this.read([kind], (l) => {
      const p = l.split('\t')
      return p.length === 9 && (numbers.has(p[5] as string) || names.has(`${foldedIn(l)}|${p[4] === '' ? '0' : p[4]}`))
    })
    return OtherTitle.of(found).filter((it) => keys.has(it.key))
  }

  async clear(): Promise<void> {
    for (const kind of OtherTitles.kinds) {
      const name = OtherTitles.nameOf(kind)
      await this.idb.delete('meta', name)
      await this.idb.deleteRange('chunks', [name, 0, 0], [name, 1, Infinity])
    }
  }
}

const TMDB = 'https://image.tmdb.org/t/p/'
const breaks = /[\t\r\n]+/g

/** The name as it is searched goes in only where it is not simply the name in small letters. */
export function otherLine(l: OtherListing): string {
  const name = l.name.replace(breaks, ' ')
  const fold = Titles.fold(l.name)
  const poster = l.poster === null ? '' : l.poster.replace(breaks, '')
  return [
    fold === name.toLowerCase() ? '' : fold, l.id, l.language?.name ?? '', l.container ?? '', l.year ?? '', l.tmdb ?? '', l.quality ?? '',
    poster.startsWith(TMDB) ? '~' + poster.slice(TMDB.length) : poster, name,
  ].join('\t')
}

export function otherListing(kind: number, line: string): OtherListing | null {
  const p = line.split('\t')
  if (p.length !== 9) return null
  const at = (i: number): string | null => (p[i] === '' ? null : (p[i] as string))
  const id = toLongOrNull(p[1] as string)
  if (id === null) return null
  const year = at(4)
  const poster = at(7)
  return {
    kind, id, name: p[8] as string, year: year === null ? null : toIntOrNull(year), language: Language.entries.find((it) => it.name === p[2]) ?? null,
    tmdb: at(5), container: at(3), quality: at(6), poster: poster !== null && poster.charAt(0) === '~' ? TMDB + poster.slice(1) : poster,
  }
}

function nameIn(line: string): string {
  return line.slice(line.lastIndexOf('\t') + 1)
}

function foldedIn(line: string): string {
  const fold = line.slice(0, line.indexOf('\t'))
  return fold === '' ? nameIn(line).toLowerCase() : fold
}
