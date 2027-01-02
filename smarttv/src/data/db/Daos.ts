/**
 * The catalog's DAOs (Daos.kt). Room runs SQL against SQLite; here every query is hand-written over the
 * in-memory tables ([AppDatabase]) and gives the rows Room gives, in the order Room gives them. The SQL is kept
 * in a comment above each method. Every method is `async`, as the Kotlin ones are `suspend`, though it
 * answers from memory (the texts of a title come from disk, see TitleTexts.ts).
 *
 * Where SQL leaves the order open (rows that compare equal, a bare column in a GROUP BY) SQLite answers
 * in the order it stored them. These queries answer in the order the rows were first inserted, which is the same
 * thing for the rows the app stores, and take the channel that comes first in the list for a GROUP BY.
 */
import { chunked, compareBy, compareByDescending, sortedWith, thenByDescending, type Comparator } from '../../kit/collections'
import { TimeSlicer, orNull } from '../../kit/scope'
import { bitAnd, bitAndNot, bitOr, bitsOverlap } from './Bits'
import type { AppDatabase } from './AppDatabase'
import {
  type Airing, type ChannelEntity, type ChannelGenres, type ChannelGroupEntity, type EnrichTarget, type EpisodeEntity,
  type GuideHit, type KeyHash, type KnownTitle, type ProgrammeEntity, type ProviderArt, type TitleCore, type TitleEntity,
  type TitleRow, type TrendEntity, type CollectionEntity, OTHER_LANGUAGE, titleDefaults,
} from './Entities'
import { HAS_BACKDROP, HAS_PLOT, HAS_POSTER, HAS_TMDB_POSTER, bare, textOf, whole, type TitleLite } from './TitleTexts'
import { ProgrammeTable, asciiLower, globMatcher, likeMatch, likePattern, scan, smallest, substrChars } from './Table'

// ---- the title query that Catalog.kt builds as SQL -------------------------------------------------

export type SortName = 'NEW' | 'RATING' | 'YEAR' | 'AZ' | 'TOP' | 'MATCH'

/**
 * What `TitleQuery.select()` and `count()` of Catalog.kt ask for: its fields, as they are there. In Kotlin
 * they become a RawQuery; here the DAO reads them directly and plays SQLite's part ([genresNone] is already
 * the caller's own value: the "not sport" that must not hide sport plus something asked for is worked out here).
 */
export interface TitleSelect {
  kind?: number | null
  genresAll?: number
  genresAny?: number
  genresNone?: number
  services?: number
  flags?: number
  dutchOnly?: boolean
  dutchFirst?: boolean
  year?: number | null
  minYear?: number | null
  maxYear?: number | null
  /** year BETWEEN ? AND ?, any of them. */
  years?: ReadonlyArray<{ readonly from: number; readonly to: number }>
  minRating?: number
  text?: string | null
  /** name GLOB ? ([SearchText.glob]). */
  name?: string | null
  sort?: SortName
  limit?: number
  offset?: number
}

/** The row columns: COALESCE(NULLIF(tPoster, ''), poster) AS poster and so on (ROW_COLUMNS). */
export function toRow(t: TitleEntity): TitleRow {
  return {
    key: t.key, kind: t.kind, name: t.name, year: t.year,
    poster: t.tPoster !== null && t.tPoster !== '' ? t.tPoster : t.poster,
    backdrop: t.tBackdrop ?? t.dBackdrop ?? t.pBackdrop,
    rating: t.rating, genres: t.genres, services: t.services, flags: t.flags, lang: t.lang, addedTs: t.addedTs,
    plot: substrChars(t.lPlot ?? t.dPlot ?? t.pPlot, 360),
    logo: t.tLogo, keyArt: t.tCard, altBackdrop: t.tAlt,
  }
}

/** Binary comparison of text, as SQLite's default collation. */
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

function sortedKeys(keys: readonly string[]): string[] {
  // `key IN (…)` on the primary key comes out in key order, once each.
  const seen: Record<string, true> = {}
  const out: string[] = []
  keys.forEach((k) => {
    if (!seen[k]) {
      seen[k] = true
      out.push(k)
    }
  })
  return sortedWith(out, byText)
}

// ---- CatalogDao ------------------------------------------------------------------------------------

export class CatalogDao {
  /** Titles ordered for one kind of query, rebuilt when the table changes. */
  private orders = new Map<string, { at: number; list: TitleLite[] }>()

  constructor(private readonly db: AppDatabase) {}

  private get titlesTable() {
    return this.db.titleTable
  }

  private update(key: string, change: (t: TitleLite) => Partial<TitleLite>): void {
    const t = this.titlesTable.get(key)
    if (t) this.titlesTable.set({ ...t, ...change(t) })
  }

  /** An update that reads or writes texts. */
  private updateText(key: string | readonly string[], change: (t: TitleEntity) => Partial<TitleEntity>): Promise<void> {
    return this.db.texts.edit(typeof key === 'string' ? [key] : key, (row, text) => {
      if (!row) return null
      const t = whole(row, text)
      const to = { ...t, ...change(t) }
      return { row: bare(to), text: textOf(to) }
    })
  }

  /** The stored titles among [keys], in key order. */
  private lites(keys: readonly string[]): TitleLite[] {
    const out: TitleLite[] = []
    sortedKeys(keys).forEach((k) => {
      const t = this.titlesTable.get(k)
      if (t) out.push(t)
    })
    return out
  }

  private updateAll(test: (t: TitleLite) => boolean, change: (t: TitleLite) => Partial<TitleLite>): void {
    this.titlesTable.values().forEach((t) => {
      if (test(t)) this.titlesTable.set({ ...t, ...change(t) })
    })
  }

  // @Upsert(entity = TitleEntity::class) suspend fun upsertTitles(items: List<TitleCore>)
  /** Insert, or update the sync's own columns and leave the detail columns alone. */
  async upsertTitles(items: readonly TitleCore[]): Promise<void> {
    const slice = new TimeSlicer()
    for (let i = 0; i < items.length; i += 256) {
      if (slice.due()) await slice.rest()
      const part = items.slice(i, i + 256)
      await this.db.texts.edit(part.map((core) => core.key), (old, text, at) => {
        const to: TitleEntity = { ...(old ? whole(old, text) : titleDefaults()), ...part[at] }
        return { row: bare(to), text: textOf(to) }
      })
    }
  }

  // SELECT `key` FROM titles WHERE `key` IN (:keys) AND `key` || '|' || sourceId NOT IN (:now)
  /** Of [keys], the stored titles whose provider entry is not the one in [now] ("key|sourceId"). */
  async movedTitles(keys: readonly string[], now: readonly string[]): Promise<string[]> {
    const current = new Set(now)
    const out: string[] = []
    sortedKeys(keys).forEach((k) => {
      const t = this.titlesTable.get(k)
      if (t && !current.has(k + '|' + t.sourceId)) out.push(k)
    })
    return out
  }

  // DELETE FROM episodes WHERE titleKey IN (:keys)
  async deleteEpisodesOf(keys: readonly string[]): Promise<void> {
    const set = new Set(keys)
    this.db.episodeTable.removeWhere((e) => set.has(e.titleKey))
  }

  // UPDATE titles SET detailAt = 0 WHERE `key` IN (:keys)
  async expireDetail(keys: readonly string[]): Promise<void> {
    keys.forEach((k) => this.update(k, () => ({ detailAt: 0 })))
  }

  // UPDATE titles SET tmdbAt = 0 WHERE `key` IN (:keys)
  async askTmdbAgain(keys: readonly string[]): Promise<void> {
    keys.forEach((k) => this.update(k, () => ({ tmdbAt: 0 })))
  }

  /* UPDATE titles SET dPlot = NULL, dBackdrop = NULL, dGenres = 0, durationSecs = 0, actors = NULL, director = NULL, trailer = NULL,
   *   enriched = 0, detailAt = 0, tmdbAt = CASE WHEN tBackdrop IS NULL THEN 0 ELSE tmdbAt END WHERE `key` IN (:keys) */
  /**
   * These go by the name of another title than before: what the provider's page said was about that other
   * one. TMDB goes by the number, so its answer stays; only where it was refused for the name it is asked again.
   */
  async forgetDetail(keys: readonly string[]): Promise<void> {
    await this.updateText(keys, (t) => ({
      dPlot: null, dBackdrop: null, dGenres: 0, durationSecs: 0, actors: null, director: null, trailer: null,
      enriched: 0, detailAt: 0, tmdbAt: t.tBackdrop === null ? 0 : t.tmdbAt,
    }))
  }

  /* UPDATE titles SET name = :name, search = :search, year = :year, pPlot = NULL, dPlot = NULL, actors = NULL, director = NULL, trailer = NULL,
   *   pGenres = pGenres & :keep, dGenres = 0, genres = (pGenres & :keep) | tGenres,
   *   tmdbAt = CASE WHEN lPlot IS NULL OR tBackdrop IS NULL THEN 0 ELSE tmdbAt END WHERE `key` = :key */
  /**
   * The series goes by [name] from now on: its own, where the provider lists it under another one's (SeriesName).
   * What the provider says about it is about that other one. [keep]: the genres that stay, as they come from the
   * folder it is in. TMDB is asked for a description it has no more.
   */
  async realName(key: string, name: string, search: string, year: number | null, keep: number): Promise<void> {
    await this.updateText(key, (t) => ({
      name, search, year, pPlot: null, dPlot: null, actors: null, director: null, trailer: null,
      pGenres: bitAnd(t.pGenres, keep), dGenres: 0, genres: bitOr(bitAnd(t.pGenres, keep), t.tGenres),
      tmdbAt: t.lPlot === null || t.tBackdrop === null ? 0 : t.tmdbAt,
    }))
  }

  /* UPDATE titles SET tmdbAt = 0 WHERE `key` LIKE 's:t%' AND tmdbAt > 0 AND tBackdrop IS NULL AND lPlot IS NULL AND COALESCE(tCard, '') = '' */
  /** Series TMDB's answer was refused for, or that it had nothing for: asked again. */
  async askRefusedSeriesAgain(): Promise<void> {
    const asked = this.titlesTable.values().filter((t) => t.key.startsWith('s:t') && t.tmdbAt > 0).map((t) => t.key)
    for (const part of chunked(asked, 400)) {
      const refused = (await this.titles(part)).filter((t) => t.tBackdrop === null && t.lPlot === null && !t.tCard).map((t) => t.key)
      await this.askTmdbAgain(refused)
    }
  }

  // SELECT `key`, coreHash FROM titles
  /** What is stored, by fingerprint: what a catalog update compares against. */
  async hashes(): Promise<KeyHash[]> {
    return this.titlesTable.values().map((t) => ({ key: t.key, coreHash: t.coreHash }))
  }

  // DELETE FROM titles WHERE `key` IN (:keys)
  async deleteTitles(keys: readonly string[]): Promise<void> {
    keys.forEach((k) => this.titlesTable.remove(k))
  }

  // SELECT `key`, search, year FROM titles WHERE `key` LIKE 'm:t%' OR `key` LIKE 's:t%'
  async withTmdbKey(): Promise<KnownTitle[]> {
    return this.titlesTable
      .values()
      .filter((t) => t.lang < OTHER_LANGUAGE && hasTmdbKey(t.key))
      .map((t) => ({ key: t.key, search: t.search, year: t.year }))
  }

  /** Found with "Search all languages", in one the viewer does not follow. */
  // SELECT `key`, search, year FROM titles WHERE lang >= OTHER_LANGUAGE
  async withOtherLanguage(): Promise<KnownTitle[]> {
    return this.titlesTable.values().filter((t) => t.lang >= OTHER_LANGUAGE).map((t) => ({ key: t.key, search: t.search, year: t.year }))
  }

  // SELECT `key`, search, year FROM titles WHERE lang < OTHER_LANGUAGE AND search IN (:names)
  async namedHere(names: ReadonlySet<string>): Promise<KnownTitle[]> {
    return this.titlesTable.values().filter((t) => t.lang < OTHER_LANGUAGE && names.has(t.search)).map((t) => ({ key: t.key, search: t.search, year: t.year }))
  }

  // SELECT `key`, coreHash FROM titles WHERE `key` IN (:keys)
  async fingerprints(keys: readonly string[]): Promise<KeyHash[]> {
    const out: KeyHash[] = []
    keys.forEach((k) => {
      const t = this.titlesTable.get(k)
      if (t) out.push({ key: k, coreHash: t.coreHash })
    })
    return out
  }

  // SELECT `key`, poster, pBackdrop, pPlot FROM titles WHERE `key` IN (:keys)
  async providerArt(keys: readonly string[]): Promise<ProviderArt[]> {
    return (await this.titles(keys)).map((t) => ({ key: t.key, poster: t.poster, pBackdrop: t.pBackdrop, pPlot: t.pPlot }))
  }

  // SELECT * FROM titles WHERE `key` IN (:keys)
  async titles(keys: readonly string[]): Promise<TitleEntity[]> {
    return this.db.texts.fill(this.lites(keys))
  }

  /** What [titles] says without the texts: nothing is read from disk for it. */
  async known(keys: readonly string[]): Promise<Array<KnownTitle & { kind: number; name: string }>> {
    return this.lites(keys).map((t) => ({ key: t.key, kind: t.kind, name: t.name, search: t.search, year: t.year }))
  }

  /*
   * UPDATE titles SET poster = COALESCE(NULLIF(poster, ''), :poster), pBackdrop = COALESCE(pBackdrop, :pBackdrop),
   *   pPlot = COALESCE(pPlot, :pPlot), tPoster = COALESCE(NULLIF(tPoster, ''), :tPoster), tBackdrop = COALESCE(tBackdrop, :tBackdrop),
   *   tGenres = tGenres | :tGenres, genres = genres | :tGenres, dPlot = COALESCE(dPlot, :dPlot), dBackdrop = COALESCE(dBackdrop, :dBackdrop),
   *   lPlotLocale = CASE WHEN lPlot IS NULL THEN :lPlotLocale ELSE lPlotLocale END, lPlot = COALESCE(lPlot, :lPlot) WHERE `key` = :key
   *
   * The same title stored under a new key (it got its TMDB number, or lost it): what was gathered under
   * the old key fills in what the new entry lacks, so its poster and description do not go blank. TMDB
   * is still asked for the new entry (tmdbAt stays as it is).
   */
  async carryOver(
    key: string, poster: string | null, pBackdrop: string | null, pPlot: string | null, tPoster: string | null, tBackdrop: string | null,
    tGenres: number, dPlot: string | null, dBackdrop: string | null, lPlot: string | null, lPlotLocale: string | null,
  ): Promise<void> {
    await this.updateText(key, (t) => ({
      poster: t.poster !== null && t.poster !== '' ? t.poster : poster,
      pBackdrop: t.pBackdrop ?? pBackdrop,
      pPlot: t.pPlot ?? pPlot,
      tPoster: t.tPoster !== null && t.tPoster !== '' ? t.tPoster : tPoster,
      tBackdrop: t.tBackdrop ?? tBackdrop,
      tGenres: bitOr(t.tGenres, tGenres),
      genres: bitOr(t.genres, tGenres),
      dPlot: t.dPlot ?? dPlot,
      dBackdrop: t.dBackdrop ?? dBackdrop,
      lPlotLocale: t.lPlot === null ? lPlotLocale : t.lPlotLocale,
      lPlot: t.lPlot ?? lPlot,
    }))
  }

  // UPDATE titles SET genres = pGenres | dGenres | tGenres WHERE genres != (pGenres | dGenres | tGenres)
  /** Only rows whose genres are out of date are written. */
  async refreshGenres(): Promise<void> {
    this.updateAll(
      (t) => t.genres !== bitOr(bitOr(t.pGenres, t.dGenres), t.tGenres),
      (t) => ({ genres: bitOr(bitOr(t.pGenres, t.dGenres), t.tGenres) }),
    )
  }

  // SELECT COUNT(*) FROM titles WHERE lang < OTHER_LANGUAGE
  async titleCount(): Promise<number> {
    let n = 0
    this.titlesTable.values().forEach((t) => { if (t.lang < OTHER_LANGUAGE) n++ })
    return n
  }

  // UPDATE titles SET lPlot = :plot, lPlotLocale = :locale WHERE `key` = :key
  async setLocalPlot(key: string, plot: string | null, locale: string): Promise<void> {
    await this.updateText(key, () => ({ lPlot: plot, lPlotLocale: locale }))
  }

  // SELECT `key` FROM titles WHERE kind = :kind AND (poster IS NULL OR poster = '')
  /** The stored titles of [kind] the provider gave no poster for. */
  async withoutPoster(kind: number): Promise<string[]> {
    return this.titlesTable.values().filter((t) => t.kind === kind && t.lang < OTHER_LANGUAGE && (t.has & HAS_POSTER) === 0).map((t) => t.key)
  }

  /*
   * SELECT `key` FROM titles WHERE tmdbAt = 0 AND (`key` LIKE 'm:t%' OR `key` LIKE 's:t%')
   *   ORDER BY COALESCE(NULLIF(tPoster, ''), NULLIF(poster, '')) IS NOT NULL, topRank = 0, topRank, addedTs DESC, lang LIMIT :limit
   *
   * Titles with a TMDB id not looked up at TMDB yet: first those with no poster at all (they show as a
   * blank tile), then the provider's top list, then the newest, then home language.
   */
  async withoutTmdb(limit: number): Promise<string[]> {
    const hasPoster = (t: TitleLite) => ((t.has & (HAS_POSTER | HAS_TMDB_POSTER)) !== 0 ? 1 : 0)
    const order = compareBy<TitleLite>(hasPoster, (t) => (t.topRank === 0 ? 1 : 0), (t) => t.topRank, (t) => -t.addedTs, (t) => t.lang)
    const rows = this.titlesTable.values().filter((t) => t.tmdbAt === 0 && hasTmdbKey(t.key))
    return smallest(rows, order, limit).map((t) => t.key)
  }

  // UPDATE titles SET tPoster = :url WHERE `key` = :key
  /** A poster from a TMDB list; the full lookup ([setTmdb]) still follows for the rest. */
  async setTmdbPoster(key: string, url: string): Promise<void> {
    await this.updateText(key, () => ({ tPoster: url }))
  }

  /*
   * UPDATE titles SET tPoster = :poster, tBackdrop = :backdrop, tGenres = :genres, genres = pGenres | dGenres | :genres,
   *   lPlot = :plot, lPlotLocale = :locale, dPlot = COALESCE(dPlot, :english), tRuntime = :runtime, tLogo = :logo, tCard = :keyArt, tAlt = :alt, tmdbAt = :at WHERE `key` = :key
   *
   * TMDB's answer for one title. [plot] null: TMDB has no description in [locale], the provider's stays.
   * [english] stands in where the provider's own description goes, so the provider's replaces it when
   * its page comes in with one ([setDetail]).
   */
  async setTmdb(
    key: string, poster: string, backdrop: string | null, genres: number, plot: string | null, locale: string, english: string | null,
    runtime: number, logo: string, keyArt: string, alt: string, at: number,
  ): Promise<void> {
    await this.updateText(key, (t) => ({
      tPoster: poster, tBackdrop: backdrop, tGenres: genres, genres: bitOr(bitOr(t.pGenres, t.dGenres), genres),
      lPlot: plot, lPlotLocale: locale, dPlot: t.dPlot ?? english, tRuntime: runtime, tLogo: logo, tCard: keyArt, tAlt: alt, tmdbAt: at,
    }))
  }

  // @RawQuery suspend fun rows(query: SupportSQLiteQuery): List<TitleRow>
  /** `TitleQuery.select()`: the rows of a catalog query (see [TitleSelect]). */
  async rows(q: TitleSelect): Promise<TitleRow[]> {
    const test = titleFilter(q, () => this.db.trendTable.values())
    const limit = q.limit ?? 30
    const offset = q.offset ?? 0
    const slicer = new TimeSlicer()
    const text = q.text ?? null
    if (q.sort === 'MATCH' && text !== null) {
      // ORDER BY (search LIKE ?) DESC, lang, rating DESC   with ? = "text%": titles that start with it first.
      const prefix = likePattern(text, false, true)
      const first: TitleLite[] = []
      const rest: TitleLite[] = []
      await scan(this.ordered('MATCH', false), (t) => {
        if (!test(t)) return
        ;(likeMatch(asciiLower(t.search), prefix) ? first : rest).push(t)
      }, slicer)
      return (await this.db.texts.fill(first.concat(rest).slice(offset, offset + limit))).map(toRow)
    }
    const list = this.ordered(q.sort ?? 'NEW', q.sort !== 'MATCH' && (q.dutchFirst ?? true))
    const out: TitleLite[] = []
    let skipped = 0
    for (let i = 0; i < list.length && out.length < limit; i++) {
      if ((i & 1023) === 0 && slicer.due()) await slicer.rest()
      const t = list[i]
      if (!test(t)) continue
      if (skipped < offset) skipped++
      else out.push(t)
    }
    return (await this.db.texts.fill(out)).map(toRow)
  }

  // @RawQuery suspend fun count(query: SupportSQLiteQuery): Int
  /** `TitleQuery.count()`. */
  async count(q: TitleSelect): Promise<number> {
    const test = titleFilter(q, () => this.db.trendTable.values())
    let n = 0
    await scan(this.titlesTable.values(), (t) => {
      if (test(t)) n++
    })
    return n
  }

  // @RawQuery suspend fun tally(query: SupportSQLiteQuery): List<Tally>
  /** `TitleQuery.tally(column)`: how many titles there are of each value of [column]. */
  async tally(q: TitleSelect, column: 'kind' | 'year' | 'genres'): Promise<Map<number | null, number>> {
    const test = titleFilter(q, () => this.db.trendTable.values())
    const out = new Map<number | null, number>()
    await scan(this.titlesTable.values(), (t) => {
      if (test(t)) out.set(t[column], (out.get(t[column]) ?? 0) + 1)
    })
    return out
  }

  /** All titles in the order of a query's ORDER BY, kept until the table changes. */
  private ordered(sort: SortName, dutchFirst: boolean): TitleLite[] {
    const id = sort + (dutchFirst ? ':lang' : '')
    const have = this.orders.get(id)
    if (have && have.at === this.titlesTable.version) return have.list
    const lead = dutchFirst ? [(t: TitleLite) => t.lang] : []
    let order: Comparator<TitleLite>
    switch (sort) {
      case 'MATCH': order = thenByDescending(compareBy<TitleLite>((t) => t.lang), (t) => t.rating); break
      case 'NEW': order = thenByDescending(compareBy<TitleLite>(...lead), (t) => t.addedTs); break
      case 'RATING': order = thenByDescending(thenByDescending(compareBy<TitleLite>(...lead), (t) => t.rating), (t) => t.addedTs); break
      case 'YEAR': order = thenByDescending(compareByDescending<TitleLite>((t) => t.year), (t) => t.addedTs); break
      case 'AZ': order = (a, b) => byText(a.search, b.search); break
      default: order = compareBy<TitleLite>((t) => t.topRank)
    }
    const list = sortedWith(this.titlesTable.values(), order)
    this.orders.set(id, { at: this.titlesTable.version, list })
    return list
  }

  // SELECT * FROM titles WHERE `key` = :key
  async title(key: string): Promise<TitleEntity | null> {
    const t = this.titlesTable.get(key)
    return t ? (await this.db.texts.fill([t]))[0]! : null
  }

  // SELECT $ROW_COLUMNS FROM titles WHERE `key` IN (:keys)
  async rowsByKeys(keys: readonly string[]): Promise<TitleRow[]> {
    return (await this.titles(keys)).map(toRow)
  }

  // SELECT services FROM titles WHERE services != 0 AND lang < OTHER_LANGUAGE
  async serviceMasks(): Promise<number[]> {
    return this.titlesTable.values().filter((t) => t.services !== 0 && t.lang < OTHER_LANGUAGE).map((t) => t.services)
  }

  // SELECT genres FROM titles WHERE genres != 0 AND lang < OTHER_LANGUAGE
  async genreMasks(): Promise<number[]> {
    return this.titlesTable.values().filter((t) => t.genres !== 0 && t.lang < OTHER_LANGUAGE).map((t) => t.genres)
  }

  /*
   * SELECT `key`, sourceId FROM titles WHERE kind = 0 AND enriched = 0 AND lang < OTHER_LANGUAGE
   *   ORDER BY (COALESCE(lPlot, dPlot, pPlot) IS NOT NULL AND COALESCE(dBackdrop, pBackdrop, tBackdrop) IS NOT NULL), lang, addedTs DESC LIMIT :limit
   *
   * Films whose page at the provider was not asked for yet: first those still missing a description or a
   * picture (TMDB had none, or was not asked yet), then home language before English, newest first.
   */
  async toEnrich(limit: number): Promise<EnrichTarget[]> {
    const complete = (t: TitleLite) => ((t.has & HAS_PLOT) !== 0 && (t.has & HAS_BACKDROP) !== 0 ? 1 : 0)
    const order = compareBy<TitleLite>(complete, (t) => t.lang, (t) => -t.addedTs)
    const rows = this.titlesTable.values().filter((t) => t.kind === 0 && t.enriched === 0 && t.lang < OTHER_LANGUAGE)
    return smallest(rows, order, limit).map((t) => ({ key: t.key, sourceId: t.sourceId }))
  }

  /*
   * UPDATE titles SET dPlot = COALESCE(:plot, dPlot), dBackdrop = COALESCE(:backdrop, dBackdrop), dGenres = :genres,
   *   genres = pGenres | :genres | tGenres, durationSecs = :durationSecs, actors = :actors, director = :director,
   *   trailer = :trailer, enriched = 1, detailAt = :at WHERE `key` = :key
   */
  async setDetail(
    key: string, plot: string | null, backdrop: string | null, genres: number, durationSecs: number,
    actors: string | null, director: string | null, trailer: string | null, at: number,
  ): Promise<void> {
    await this.updateText(key, (t) => ({
      dPlot: plot ?? t.dPlot, dBackdrop: backdrop ?? t.dBackdrop, dGenres: genres, genres: bitOr(bitOr(t.pGenres, genres), t.tGenres),
      durationSecs, actors, director, trailer, enriched: 1, detailAt: at,
    }))
  }

  // UPDATE titles SET enriched = 2 WHERE `key` = :key
  async markEnrichFailed(key: string): Promise<void> {
    this.update(key, () => ({ enriched: 2 }))
  }

  // UPDATE titles SET enriched = 0 WHERE enriched = 2
  async retryFailedEnrichment(): Promise<void> {
    this.updateAll((t) => t.enriched === 2, () => ({ enriched: 0 }))
  }

  // UPDATE titles SET detailAt = :at WHERE `key` = :key
  async touchDetail(key: string, at: number): Promise<void> {
    this.update(key, () => ({ detailAt: at }))
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun insertEpisodes(items: List<EpisodeEntity>)
  async insertEpisodes(items: readonly EpisodeEntity[]): Promise<void> {
    items.forEach((e) => this.db.episodeTable.replace(e))
  }

  // DELETE FROM episodes WHERE titleKey = :key
  async deleteEpisodes(key: string): Promise<void> {
    this.db.episodeTable.removeWhere((e) => e.titleKey === key)
  }

  // SELECT * FROM episodes WHERE titleKey = :key ORDER BY season, number
  async episodes(key: string): Promise<EpisodeEntity[]> {
    return sortedWith(this.db.episodeTable.values().filter((e) => e.titleKey === key), compareBy<EpisodeEntity>((e) => e.season, (e) => e.number))
  }

  // SELECT * FROM episodes WHERE titleKey IN (SELECT DISTINCT titleKey FROM episodes WHERE addedTs > :since)
  /** Every episode of the series that had one added since [since] (Unix seconds). */
  async episodesOfSeriesAddedTo(since: number): Promise<EpisodeEntity[]> {
    const all = this.db.episodeTable.values()
    const keys = new Set<string>()
    all.forEach((e) => {
      if (e.addedTs > since) keys.add(e.titleKey)
    })
    return all.filter((e) => keys.has(e.titleKey))
  }

  // SELECT * FROM episodes WHERE id = :id
  async episode(id: string): Promise<EpisodeEntity | null> {
    return this.db.episodeTable.get(id) ?? null
  }
}

function hasTmdbKey(key: string): boolean {
  return /^[ms]:t/i.test(key)
}

/** The WHERE of `TitleQuery.where()`. */
function titleFilter(q: TitleSelect, trends: () => readonly TrendEntity[]): (t: TitleLite) => boolean {
  const all = q.genresAll ?? 0
  const any = q.genresAny ?? 0
  // "Not sport" must not hide a title that is sport plus something else we asked for.
  const none = bitAndNot(q.genresNone ?? 0, bitOr(all, any))
  const services = q.services ?? 0
  const flags = q.flags ?? 0
  const minRating = q.minRating ?? 0
  const years = q.years ?? []
  const pattern = q.text !== null && q.text !== undefined ? likePattern(q.text) : null
  // A series TMDB has another name for than the provider is found by that too ("named:<key>").
  const alias = new Set<string>()
  if (pattern !== null) trends().forEach((t) => { if (t.listId.startsWith('named:') && likeMatch(asciiLower(t.titleKey), pattern)) alias.add(t.listId.slice(6)) })
  const named = q.name !== null && q.name !== undefined ? globMatcher(q.name) : null
  return (t) => {
    if (t.lang >= OTHER_LANGUAGE) return false
    if (q.kind !== null && q.kind !== undefined && t.kind !== q.kind) return false
    if (all !== 0 && bitAnd(t.genres, all) !== all) return false
    if (any !== 0 && !bitsOverlap(t.genres, any)) return false
    if (none !== 0 && bitsOverlap(t.genres, none)) return false
    if (services !== 0 && !bitsOverlap(t.services, services)) return false
    if (flags !== 0 && (t.flags & flags) === 0) return false
    if (q.dutchOnly && t.lang !== 0) return false
    if (q.year !== null && q.year !== undefined && t.year !== q.year) return false
    if (q.minYear !== null && q.minYear !== undefined && (t.year === null || t.year < q.minYear)) return false
    if (q.maxYear !== null && q.maxYear !== undefined && (t.year === null || t.year > q.maxYear)) return false
    if (years.length > 0 && !(t.year !== null && years.some((y) => t.year! >= y.from && t.year! <= y.to))) return false
    if (minRating > 0 && t.rating < minRating) return false
    if (q.sort === 'TOP' && t.topRank <= 0) return false
    if (pattern !== null && !likeMatch(asciiLower(t.search), pattern) && !alias.has(t.key)) return false
    if (named !== null && !named(t.name)) return false
    return true
  }
}

// ---- ChannelDao ------------------------------------------------------------------------------------

/** A programme can run a long time; windows are looked up from this far before their start. */
const LONGEST_PROGRAMME = 48 * 3600 * 1000

const channelOrder = compareBy<ChannelEntity>((c) => c.sort)

/** COALESCE(NULLIF(c.family, ''), c.id): a channel's family, or for a catalog from before families were kept, the channel itself. */
const familyOf = (c: ChannelEntity) => (c.family !== '' ? c.family : String(c.id))

/** Whether one of [list] (in start order) is on at some time [p] is. */
function overlaps(list: readonly ProgrammeEntity[], p: ProgrammeEntity): boolean {
  for (let i = ProgrammeTable.firstFrom(list, p.stop) - 1; i >= 0 && list[i].start > p.start - LONGEST_PROGRAMME; i--) {
    if (list[i].stop > p.start) return true
  }
  return false
}

export class ChannelDao {
  constructor(private readonly db: AppDatabase) {}

  private get guide(): ProgrammeTable<ProgrammeEntity> {
    return this.db.programmeTable
  }

  private channelsInOrder(): ChannelEntity[] {
    return sortedWith(this.db.channelTable.values(), channelOrder)
  }

  // SELECT channelId, genres FROM programmes WHERE stop > :from AND start < :to
  /** What each channel shows from [from] to [to], as GuideGenre bits per programme: what kind of channel it is. */
  async genresBetween(from: number, to: number): Promise<ChannelGenres[]> {
    if (!this.db.guideRead) {
      const kept = await orNull(() => this.db.soon.genres(from, to))
      if (kept !== null) return kept
      await this.db.guide()
    }
    const out: ChannelGenres[] = []
    this.window(from, to, (p) => out.push({ channelId: p.channelId, genres: p.genres }))
    return out
  }

  /** Calls [visit] for every programme that stops after [from] and starts before [to], channel by channel. */
  private window(from: number, to: number, visit: (p: ProgrammeEntity) => void, guide: ProgrammeTable<ProgrammeEntity> = this.guide): void {
    guide.channels().forEach((id) => {
      const list = guide.of(id)
      for (let i = ProgrammeTable.firstFrom(list, from - LONGEST_PROGRAMME); i < list.length && list[i].start < to; i++) {
        if (list[i].stop > from) visit(list[i])
      }
    })
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun insertChannels(items: List<ChannelEntity>)
  async insertChannels(items: readonly ChannelEntity[]): Promise<void> {
    items.forEach((c) => this.db.channelTable.replace(c))
  }

  // DELETE FROM channels WHERE gen != :gen
  async pruneChannels(gen: number): Promise<void> {
    this.db.channelTable.removeWhere((c) => c.gen !== gen)
  }

  // DELETE FROM channel_groups
  async clearGroups(): Promise<void> {
    this.db.groupTable.clear()
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun insertGroups(items: List<ChannelGroupEntity>)
  async insertGroups(items: readonly ChannelGroupEntity[]): Promise<void> {
    items.forEach((g) => this.db.groupTable.replace(g))
  }

  // SELECT * FROM channel_groups ORDER BY sort
  async groups(): Promise<ChannelGroupEntity[]> {
    return sortedWith(this.db.groupTable.values(), compareBy<ChannelGroupEntity>((g) => g.sort))
  }

  // SELECT * FROM channels WHERE groupId = :groupId ORDER BY num
  async byGroup(groupId: string): Promise<ChannelEntity[]> {
    return sortedWith(this.db.channelTable.values().filter((c) => c.groupId === groupId), compareBy<ChannelEntity>((c) => c.num))
  }

  // SELECT * FROM channels ORDER BY sort
  async all(): Promise<ChannelEntity[]> {
    return this.channelsInOrder()
  }

  // SELECT * FROM channels WHERE id = :id
  async channel(id: number): Promise<ChannelEntity | null> {
    return this.db.channelTable.get(String(id)) ?? null
  }

  // SELECT * FROM channels WHERE family = :family ORDER BY sort
  async family(family: string): Promise<ChannelEntity[]> {
    return sortedWith(this.db.channelTable.values().filter((c) => c.family === family), channelOrder)
  }

  // SELECT COUNT(*) FROM channels
  async count(): Promise<number> {
    return this.db.channelTable.size
  }

  // SELECT * FROM channels WHERE search LIKE '%' || :q || '%' ORDER BY sort LIMIT :limit
  async search(q: string, limit: number): Promise<ChannelEntity[]> {
    const p = likePattern(q)
    return smallest(this.db.channelTable.values().filter((c) => likeMatch(asciiLower(c.search), p)), channelOrder, limit)
  }

  // SELECT * FROM channels WHERE search IN (:names) ORDER BY sort
  /** Channels by their folded name (ChannelEntity.search) or guide id: how a favourite finds its channel. */
  async byNames(names: readonly string[]): Promise<ChannelEntity[]> {
    const set = new Set(names)
    return sortedWith(this.db.channelTable.values().filter((c) => set.has(c.search)), channelOrder)
  }

  // SELECT * FROM channels WHERE epgId IN (:epgIds) ORDER BY sort
  async byEpgIds(epgIds: readonly string[]): Promise<ChannelEntity[]> {
    const set = new Set(epgIds)
    return sortedWith(this.db.channelTable.values().filter((c) => c.epgId !== null && set.has(c.epgId)), channelOrder)
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun insertProgrammes(items: List<ProgrammeEntity>)
  async insertProgrammes(items: readonly ProgrammeEntity[]): Promise<void> {
    await this.db.guide()
    const slice = new TimeSlicer()
    for (let i = 0; i < items.length; i++) {
      if ((i & 255) === 0 && slice.due()) await slice.rest()
      this.guide.replace(items[i])
    }
  }

  // DELETE FROM programmes WHERE channelId = :id
  async clearProgrammes(id: number): Promise<void> {
    await this.db.guide()
    this.guide.removeOf(id)
  }

  // DELETE FROM programmes WHERE channelId IN (:ids)
  async clearProgrammesOf(ids: readonly number[]): Promise<void> {
    await this.db.guide()
    ids.forEach((id) => this.guide.removeOf(id))
  }

  // DELETE FROM programmes WHERE channelId IN (:ids) AND stop > :after
  /** A channel's listings from [after] on: what a fresh guide replaces. What already aired stays (to watch back). */
  async clearProgrammesAfter(ids: readonly number[], after: number): Promise<void> {
    await this.db.guide()
    ids.forEach((id) => this.guide.removeOf(id, (p) => p.stop > after))
  }

  // DELETE FROM programmes WHERE stop < :archived OR (stop < :before AND channelId NOT IN (SELECT id FROM channels WHERE archive = 1
  //   OR (family != '' AND family IN (SELECT family FROM channels WHERE archive = 1))))
  /** Past programmes go, except on channels the provider keeps an archive of (any copy of it): those stay to watch back, up to [archived]. */
  async pruneProgrammes(before: number, archived: number): Promise<void> {
    await this.db.guide()
    const days = this.archiveDays()
    const keeps = new Set<number>()
    this.db.channelTable.values().forEach((c) => {
      if (days.has(familyOf(c))) keeps.add(c.id)
    })
    this.guide.removeWhere((p) => p.stop < archived || (p.stop < before && !keeps.has(p.channelId)))
  }

  /** Per family with an archive on any of its copies: how many days back the longest goes (0: the provider doesn't say). */
  private archiveDays(): Map<string, number> {
    const out = new Map<string, number>()
    this.db.channelTable.values().forEach((c) => {
      if (c.archive) out.set(familyOf(c), Math.max(out.get(familyOf(c)) ?? 0, c.archiveDays))
    })
    return out
  }

  /**
   * The guide is kept once per channel: on the first of its copies in channel order. This brings listings
   * that are on another copy there: from a version that stored them on every copy, or because a sync put
   * another copy first. What the first copy already has at that time stays, so nothing shows twice.
   * [gen]: only channels of this sync count as first; the others are about to go.
   */
  async gatherProgrammes(gen: number | null = null): Promise<void> {
    await this.db.guide()
    const channels = this.channelsInOrder()
    const homes = new Map<string, number>()
    channels.forEach((c) => {
      if (c.family !== '' && (gen === null || c.gen === gen) && !homes.has(c.family)) homes.set(c.family, c.id)
    })
    const slice = new TimeSlicer()
    for (const c of channels) {
      const home = homes.get(c.family)
      if (home === undefined || home === c.id) continue
      const rows = this.guide.of(c.id)
      if (rows.length === 0) continue
      const there = this.guide.of(home)
      const missing = rows.filter((p) => !overlaps(there, p))
      this.guide.removeOf(c.id)
      missing.forEach((p) => this.guide.replace({ ...p, channelId: home }))
      if (slice.due()) await slice.rest()
    }
  }

  /** The programmes joined with their channel (an inner join: a programme of a channel that is gone does not count). */
  private joined(visit: (p: ProgrammeEntity, c: ChannelEntity) => void, from: number, to: number, guide?: ProgrammeTable<ProgrammeEntity>): void {
    this.window(from, to, (p) => {
      const c = this.db.channelTable.get(String(p.channelId))
      if (c) visit(p, c)
    }, guide)
  }

  /**
   * GROUP BY COALESCE(NULLIF(c.family, ''), c.id), p.start: one programme per channel family and start. Of a
   * group the one on the channel that comes first (lowest `sort`) is shown, as SQLite does for MIN(c.sort).
   * Copies can differ (one fetched on its own has no episode), so every query grouped by family also orders
   * by MIN(c.sort): the copy whose listing shows is fixed, the same one in every list.
   */
  private grouped(rows: Iterable<{ p: ProgrammeEntity; c: ChannelEntity }>): Array<{ p: ProgrammeEntity; c: ChannelEntity }> {
    const groups = new Map<string, { p: ProgrammeEntity; c: ChannelEntity }>()
    for (const r of rows) {
      const k = familyOf(r.c) + '\u0000' + r.p.start
      const have = groups.get(k)
      if (!have || r.c.sort < have.c.sort) groups.set(k, r)
    }
    return Array.from(groups.values())
  }

  // SELECT $AIRING FROM programmes p JOIN channels c ON c.id = p.channelId
  //   JOIN (SELECT $FAMILY AS fam, MAX(c.archiveDays) AS days FROM channels c WHERE c.archive = 1 GROUP BY fam) a ON a.fam = $FAMILY
  //   WHERE p.stop <= :now AND p.title IN (:titles) AND p.start > :now - (CASE WHEN a.days > 0 THEN a.days ELSE 2 END) * 86400000
  //   GROUP BY $FAMILY, p.start ORDER BY p.start DESC, MIN(c.sort) LIMIT :limit
  /** What already aired on these titles and is still in the provider's archive (of any copy of the channel): missed episodes. */
  async missed(titles: readonly string[], now: number, limit: number): Promise<Airing[]> {
    await this.db.guide()
    const wanted = new Set(titles)
    const archives = this.archiveDays()
    const hits: Array<{ p: ProgrammeEntity; c: ChannelEntity }> = []
    this.guide.channels().forEach((id) => {
      const c = this.db.channelTable.get(String(id))
      const days = c && archives.get(familyOf(c))
      if (!c || days === undefined) return
      const cutoff = now - (days > 0 ? days : 2) * 86400000
      const list = this.guide.of(id)
      for (let i = ProgrammeTable.firstFrom(list, cutoff); i < list.length; i++) {
        const p = list[i]
        if (p.start > cutoff && p.stop <= now && wanted.has(p.title)) hits.push({ p, c })
      }
    })
    return smallest(this.grouped(hits), (a, b) => b.p.start - a.p.start || a.c.sort - b.c.sort, limit).map(toAiring)
  }

  // SELECT p.channelId AS channelId, c.name AS channelName, c.logo AS logo, p.start AS start, p.stop AS stop, p.title AS title
  //   FROM programmes p JOIN channels c ON c.id = p.channelId
  //   WHERE p.stop > :now AND p.title LIKE '%' || :q || '%' ORDER BY p.start, c.sort LIMIT :limit
  /** Programmes whose title contains [q] and that have not ended yet, soonest first. */
  async searchProgrammes(q: string, now: number, limit: number): Promise<GuideHit[]> {
    await this.db.guide()
    const pattern = likePattern(q)
    const hits: Array<{ p: ProgrammeEntity; c: ChannelEntity }> = []
    this.joined((p, c) => {
      if (likeMatch(asciiLower(p.title), pattern)) hits.push({ p, c })
    }, now, Number.MAX_VALUE)
    return smallest(hits, compareBy<{ p: ProgrammeEntity; c: ChannelEntity }>((r) => r.p.start, (r) => r.c.sort), limit).map(({ p, c }) => ({
      channelId: p.channelId, channelName: c.name, logo: c.logo, start: p.start, stop: p.stop, title: p.title,
    }))
  }

  // SELECT * FROM programmes WHERE channelId = :id AND stop > :from ORDER BY start LIMIT :limit
  async programmes(id: number, from: number, limit: number): Promise<ProgrammeEntity[]> {
    await this.db.guide()
    return this.guide.of(id).filter((p) => p.stop > from).slice(0, limit)
  }

  // SELECT EXISTS(SELECT 1 FROM programmes WHERE channelId = :id AND source = :source)
  /** Whether a channel's listings came from [source] (the free guide: then the provider's are not asked for). */
  async hasSource(id: number, source: number): Promise<boolean> {
    await this.db.guide()
    return this.guide.of(id).some((p) => p.source === source)
  }

  // SELECT DISTINCT channelId FROM programmes WHERE source = :source AND stop > :until
  /** Channels with listings from [source] that run past [until]. */
  async withSource(source: number, until: number): Promise<number[]> {
    await this.db.guide()
    return this.guide.channels().filter((id) => this.guide.of(id).some((p) => p.source === source && p.stop > until))
  }

  // SELECT $AIRING FROM programmes p JOIN channels c ON c.id = p.channelId
  //   WHERE p.stop > :from AND p.start < :to AND (:genres = 0 OR (p.genres & :genres) != 0) AND (p.genres & :without) = 0
  //   GROUP BY $FAMILY, p.start ORDER BY p.start, MIN(c.sort) LIMIT :limit
  /**
   * Programmes starting or running between [from] and [to] that are any of [genres] (0: all), each once
   * per channel however many copies it has. Soonest first, then in channel order.
   */
  async airings(from: number, to: number, genres: number, without: number, limit: number): Promise<Airing[]> {
    await this.db.guide()
    const hits: Array<{ p: ProgrammeEntity; c: ChannelEntity }> = []
    this.joined((p, c) => {
      if ((genres === 0 || bitsOverlap(p.genres, genres)) && !bitsOverlap(p.genres, without)) hits.push({ p, c })
    }, from, to)
    return smallest(this.grouped(hits), compareBy<{ p: ProgrammeEntity; c: ChannelEntity }>((r) => r.p.start, (r) => r.c.sort), limit).map(toAiring)
  }

  // SELECT $AIRING FROM programmes p JOIN channels c ON c.id = p.channelId WHERE p.start <= :now AND p.stop > :now GROUP BY $FAMILY ORDER BY MIN(c.sort)
  /** What is on now on every channel, once per channel. */
  async onNow(now: number): Promise<Airing[]> {
    const kept = this.db.guideRead ? null : await orNull(() => this.db.soon.on(now, now + 1))
    if (kept === null) await this.db.guide()
    // GROUP BY the family alone: one programme per family, on the channel that comes first.
    const groups = new Map<string, { p: ProgrammeEntity; c: ChannelEntity }>()
    this.joined((p, c) => {
      if (p.start > now) return
      const k = familyOf(c)
      const have = groups.get(k)
      if (!have || c.sort < have.c.sort) groups.set(k, { p, c })
    }, now, now + 1, kept ?? undefined)
    return sortedWith(Array.from(groups.values()), compareBy<{ p: ProgrammeEntity; c: ChannelEntity }>((r) => r.c.sort)).map(toAiring)
  }

  // SELECT $AIRING FROM programmes p JOIN channels c ON c.id = p.channelId
  //   WHERE p.stop > :from AND p.start < :to AND (p.genres & :exclude) = 0 AND (p.title LIKE '%' || :q || '%' OR p.subtitle LIKE '%' || :q || '%'
  //   OR p.categories LIKE '%' || :q || '%' OR c.name LIKE '%' || :q || '%'
  //   OR c.family IN (SELECT family FROM channels WHERE family != '' AND name LIKE '%' || :q || '%'))
  //   GROUP BY $FAMILY, p.start ORDER BY CASE WHEN :latest THEN -p.start ELSE p.start END, MIN(c.sort) LIMIT :limit
  /**
   * What the guide has with [q] in its title, its second line (the competition, the episode), its kind or its
   * channel's name (that of any copy: "NPO 1 4K"), from [from] to [to], soonest first ([latest]: latest first).
   * Once per channel and time.
   */
  searchAirings(q: string, from: number, to: number, exclude: number, latest: boolean, limit: number): Promise<Airing[]> {
    const pattern = likePattern(q)
    return this.airingsWith((v) => likeMatch(asciiLower(v), pattern), from, to, exclude, latest, limit)
  }

  // The same with GLOB :glob in place of LIKE '%' || :q || '%'
  /** The same for text in another alphabet than A to Z, with a pattern of [SearchText.glob]. */
  searchAiringsGlob(glob: string, from: number, to: number, exclude: number, latest: boolean, limit: number): Promise<Airing[]> {
    return this.airingsWith(globMatcher(glob), from, to, exclude, latest, limit)
  }

  private async airingsWith(test: (v: string) => boolean, from: number, to: number, exclude: number, latest: boolean, limit: number): Promise<Airing[]> {
    await this.db.guide()
    const like = (v: string | null) => v !== null && test(v)
    const named = new Set<string>()
    this.db.channelTable.values().forEach((c) => {
      if (like(c.name)) named.add(familyOf(c))
    })
    const hits: Array<{ p: ProgrammeEntity; c: ChannelEntity }> = []
    this.joined((p, c) => {
      if (bitsOverlap(p.genres, exclude)) return
      if (like(p.title) || like(p.subtitle) || like(p.categories) || named.has(familyOf(c))) hits.push({ p, c })
    }, from, to)
    return smallest(this.grouped(hits), (a, b) => (latest ? b.p.start - a.p.start : a.p.start - b.p.start) || a.c.sort - b.c.sort, limit).map(toAiring)
  }

  // SELECT $AIRING FROM programmes p JOIN channels c ON c.id = p.channelId
  //   WHERE p.stop > :now AND p.title = :title COLLATE NOCASE GROUP BY $FAMILY, p.start ORDER BY p.start, MIN(c.sort) LIMIT :limit
  /** Every coming airing of a programme by its title, once per channel. */
  async airingsOf(title: string, now: number, limit: number): Promise<Airing[]> {
    await this.db.guide()
    const t = asciiLower(title)
    const hits: Array<{ p: ProgrammeEntity; c: ChannelEntity }> = []
    this.joined((p, c) => {
      if (asciiLower(p.title) === t) hits.push({ p, c })
    }, now, Number.MAX_VALUE)
    return smallest(this.grouped(hits), (a, b) => a.p.start - b.p.start || a.c.sort - b.c.sort, limit).map(toAiring)
  }

  // SELECT $AIRING FROM programmes p JOIN channels c ON c.id = p.channelId
  //   WHERE p.stop > :from AND p.start < :to AND p.title IN (:titles) GROUP BY $FAMILY, p.start ORDER BY p.start, MIN(c.sort) LIMIT :limit
  /** The airings of these titles from [from] to [to]: the next episode of shows you watch. */
  async airingsOfAll(titles: readonly string[], from: number, to: number, limit: number): Promise<Airing[]> {
    await this.db.guide()
    const wanted = new Set(titles)
    const hits: Array<{ p: ProgrammeEntity; c: ChannelEntity }> = []
    this.joined((p, c) => {
      if (wanted.has(p.title)) hits.push({ p, c })
    }, from, to)
    return smallest(this.grouped(hits), (a, b) => a.p.start - b.p.start || a.c.sort - b.c.sort, limit).map(toAiring)
  }

  // SELECT $AIRING FROM programmes p JOIN channels c ON c.id = p.channelId
  //   WHERE p.stop > :from AND p.start < :to AND (p.genres & :sport) != 0 GROUP BY $FAMILY, p.start ORDER BY p.start, MIN(c.sort)
  /** Sport on from [from] to [to], with the channel's group: what live matches are looked for in. */
  async sportBetween(from: number, to: number, sport: number): Promise<Airing[]> {
    await this.db.guide()
    const hits: Array<{ p: ProgrammeEntity; c: ChannelEntity }> = []
    this.joined((p, c) => {
      if (bitsOverlap(p.genres, sport)) hits.push({ p, c })
    }, from, to)
    return smallest(this.grouped(hits), (a, b) => a.p.start - b.p.start || a.c.sort - b.c.sort, hits.length).map(toAiring)
  }

  // SELECT MAX(stop) FROM programmes
  /** The latest a channel's guide reaches. */
  async guideEnd(): Promise<number | null> {
    await this.db.guide()
    let end: number | null = null
    this.guide.channels().forEach((id) => {
      this.guide.of(id).forEach((p) => {
        if (end === null || p.stop > end) end = p.stop
      })
    })
    return end
  }
}

function toAiring(r: { p: ProgrammeEntity; c: ChannelEntity }): Airing {
  const { p, c } = r
  return {
    channelId: p.channelId, channelName: c.name, logo: c.logo, family: c.family, start: p.start, stop: p.stop, title: p.title,
    description: p.description, subtitle: p.subtitle, categories: p.categories, genres: p.genres, episode: p.episode, image: p.image, year: p.year,
  }
}

// ---- TrendDao --------------------------------------------------------------------------------------

export class TrendDao {
  constructor(private readonly db: AppDatabase) {}

  // DELETE FROM trending WHERE listId = :listId
  async clear(listId: string): Promise<void> {
    this.db.trendTable.removeWhere((t) => t.listId === listId)
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun insert(items: List<TrendEntity>)
  async insert(items: readonly TrendEntity[]): Promise<void> {
    items.forEach((t) => this.db.trendTable.replace(t))
  }

  // SELECT titleKey FROM trending WHERE listId = :listId ORDER BY rank
  async keys(listId: string): Promise<string[]> {
    return sortedWith(this.db.trendTable.values().filter((t) => t.listId === listId), compareBy<TrendEntity>((t) => t.rank)).map((t) => t.titleKey)
  }

  // SELECT * FROM trending WHERE listId LIKE :prefix || '%'
  /** The lists whose name begins with [prefix], such as "real:" (Trends.realName). */
  async startingWith(prefix: string): Promise<TrendEntity[]> {
    return this.db.trendTable.values().filter((t) => t.listId.startsWith(prefix))
  }

  // @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun saveCollections(items: List<CollectionEntity>)
  async saveCollections(items: readonly CollectionEntity[]): Promise<void> {
    items.forEach((c) => this.db.collectionTable.replace(c))
  }

  // SELECT * FROM collections WHERE titleKey IN (:keys)
  async collections(keys: readonly string[]): Promise<CollectionEntity[]> {
    // By primary key, each row once however often [keys] names it (IN gives a row once too).
    const out: CollectionEntity[] = []
    new Set(keys).forEach((k) => {
      const c = this.db.collectionTable.get(k)
      if (c) out.push(c)
    })
    return out
  }
}

