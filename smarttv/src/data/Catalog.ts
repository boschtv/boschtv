import { t } from '../ui/Texts'
import type { Soon } from './EpisodeDates'
import { EpisodeCopy } from '../core/Copies'
import { FileInfo } from '../core/FileInfo'
import { Language } from '../core/Language'
import { SearchText } from '../core/SearchText'
import { Genre, Service } from '../core/Taxonomy'
import { Titles } from '../core/Text'
import { JsonObj, asObj } from '../core/Json'
import { KEnum, maskOr, maskHas } from '../core/Kt'
import { distinctBy, groupBy, sortedBy, sumOf, take } from '../kit/collections'
import { MutableStateFlow } from '../kit/flow'
import { toIntOrNull, toLongOrNull } from '../kit/strings'
import { Cancelled, Mutex, TimeSlicer, delay, orNull } from '../kit/scope'
import type { AppDatabase } from './db/AppDatabase'
import { bitAndNot } from './db/Bits'
import type { TitleSelect } from './db/Daos'
import { KIND_MOVIE, KIND_SERIES, OTHER_LANGUAGE, type EpisodeEntity, type TitleEntity, type TitleRow } from './db/Entities'
import type { ProgressEntity } from './db/UserDatabase'
import type { XtreamClient } from './xtream/Xtream'
import { FileInfos } from './FileInfos'
import type { Prefs } from './Prefs'
import { WhatsNew } from './NewEpisodes'
import { Watching } from './Watching'
import { genreBase } from './Ranking'
import { SHARPER } from './Sync'
import { FOR_CHILDREN, type RealName } from './SeriesName'
import { Wanted, yearChoices, type Years } from './Wanted'

/** One tile. Everything a row, grid or the hero needs is in here, so focusing a tile never hits the network. */
export class Card {
  constructor(
    readonly key: string,
    readonly kind: number,
    readonly title: string,
    readonly year: number | null,
    readonly poster: string | null,
    readonly backdrop: string | null,
    readonly rating: number,
    readonly genres: number,
    readonly services: number,
    readonly flags: number,
    readonly lang: number,
    readonly addedTs: number,
    readonly plot: string | null,
    readonly progress: number | null = null,
    readonly label: string | null = null,
    readonly wideImage: string | null = null,
    /** TMDB's title logo, shown instead of the name in text at the top of the screen; "" = none, null = not known yet. */
    readonly logo: string | null = null,
    /** TMDB's backdrop with the title in it, for a wide tile; "" = none, null = not known yet. */
    readonly keyArt: string | null = null,
    /** A second backdrop without text, so a wide tile does not show the same picture as the big one above. */
    readonly altBackdrop: string | null = null,
    /** An episode you cannot watch yet: its tile says so, and OK on it tells when it comes. */
    readonly soon: Soon | null = null,
  ) {}

  copy(c: Partial<{ [K in keyof Card as Card[K] extends (...a: never[]) => unknown ? never : K]: Card[K] }>): Card {
    const pick = <T>(v: T | undefined, old: T): T => (v !== undefined ? v : old)
    return new Card(
      pick(c.key, this.key), pick(c.kind, this.kind), pick(c.title, this.title), pick(c.year, this.year), pick(c.poster, this.poster),
      pick(c.backdrop, this.backdrop), pick(c.rating, this.rating), pick(c.genres, this.genres), pick(c.services, this.services),
      pick(c.flags, this.flags), pick(c.lang, this.lang), pick(c.addedTs, this.addedTs), pick(c.plot, this.plot),
      pick(c.progress, this.progress), pick(c.label, this.label), pick(c.wideImage, this.wideImage), pick(c.logo, this.logo),
      pick(c.keyArt, this.keyArt), pick(c.altBackdrop, this.altBackdrop), pick(c.soon, this.soon),
    )
  }

  /**
   * The word on the tile, if there is something new: a new season or new episodes of a series you know,
   * else NEW for a title that just came in.
   */
  get newBadge(): string | null {
    if (this.kind === KIND_SERIES && WhatsNew.seasons.has(this.key)) return t('new_season').toUpperCase()
    if (this.kind === KIND_SERIES && WhatsNew.episodes.has(this.key)) return t('new_episodes').toUpperCase()
    if (this.isNew) return t('label_new')
    return null
  }

  get isNew(): boolean {
    return this.addedTs > 0 && Math.floor(Date.now() / 1000) - this.addedTs < 10 * 86400 &&
      (this.year === null || this.year >= new Date().getFullYear() - 1)
  }
}

/**
 * `TitleRow.toCard()` and `TitleEntity.toCard()`: the second has more columns than the first, so the two are
 * told apart by `sourceId`, which only the full title has.
 */
export function toCard(x: TitleRow | TitleEntity): Card {
  if ('sourceId' in x) {
    const e = x
    return new Card(
      e.key, e.kind, e.name, e.year, e.tPoster !== null && e.tPoster !== '' ? e.tPoster : e.poster, backdrop(e), e.rating, e.genres,
      e.services, e.flags, e.lang, e.addedTs, e.lPlot ?? e.dPlot ?? e.pPlot, null, null, null, e.tLogo, e.tCard, e.tAlt,
    )
  }
  return new Card(x.key, x.kind, x.name, x.year, x.poster, x.backdrop, x.rating, x.genres, x.services, x.flags, x.lang, x.addedTs, x.plot, null, null, null, x.logo, x.keyArt, x.altBackdrop)
}

/** TMDB's picture first (no text on it, voted best); the provider's only when TMDB has none. */
export function backdrop(t: TitleEntity): string | null {
  return t.tBackdrop ?? t.dBackdrop ?? t.pBackdrop
}

/**
 * How long a film is, in seconds, as shown on its page. Providers sometimes give the length of a trailer
 * or a wrong number for a full film, so: what the player measured when it was played; else TMDB's running
 * time when the provider's is less than half of it; else the provider's; else TMDB's. 0 when nobody says.
 */
export function filmLength(providerSecs: number, tmdbMinutes: number | null, playedMs: number | null): number {
  const tmdb = (tmdbMinutes ?? 0) * 60
  if (playedMs !== null && playedMs >= 60_000) return Math.trunc(playedMs / 1000)
  if (tmdb > 0 && providerSecs < Math.trunc(tmdb / 2)) return tmdb
  if (providerSecs > 0) return providerSecs
  return tmdb
}

export type SortName = 'NEW' | 'RATING' | 'YEAR' | 'AZ' | 'TOP' | 'MATCH'

export class Sort extends KEnum<SortName> {
  static readonly entries: Sort[] = []
  private constructor(name: SortName) {
    super(name, Sort.entries.length)
    Sort.entries.push(this)
  }
  static readonly NEW = new Sort('NEW')
  static readonly RATING = new Sort('RATING')
  static readonly YEAR = new Sort('YEAR')
  static readonly AZ = new Sort('AZ')
  static readonly TOP = new Sort('TOP')
  /** What fits best with what was typed: names that begin with it first. */
  static readonly MATCH = new Sort('MATCH')
}

export interface TitleQueryInit {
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
  years?: readonly Years[]
  minRating?: number
  text?: string | null
  name?: string | null
  sort?: Sort
  limit?: number
  offset?: number
}

/**
 * Declarative catalog filter; the single place the list of titles is asked for. Kotlin builds SQL here
 * (`select()` and `count()`); the DAO's `rows` and `count` take the same fields as a [TitleSelect] instead.
 * Named arguments become an object: `new TitleQuery({ kind: 0, limit: 10 })`.
 */
export class TitleQuery {
  readonly kind: number | null
  readonly genresAll: number
  readonly genresAny: number
  readonly genresNone: number
  readonly services: number
  readonly flags: number
  readonly dutchOnly: boolean
  readonly dutchFirst: boolean
  readonly year: number | null
  readonly minYear: number | null
  readonly maxYear: number | null
  /** Any of these. */
  readonly years: readonly Years[]
  readonly minRating: number
  readonly text: string | null
  /** A GLOB on the name as the provider wrote it, for text in another alphabet than A to Z ([SearchText.glob]). */
  readonly name: string | null
  readonly sort: Sort
  readonly limit: number
  readonly offset: number

  constructor(init: TitleQueryInit = {}) {
    this.kind = init.kind ?? null
    this.genresAll = init.genresAll ?? 0
    this.genresAny = init.genresAny ?? 0
    this.genresNone = init.genresNone ?? maskOr(Genre.SPORT.bit, Genre.KIDS.bit)
    this.services = init.services ?? 0
    this.flags = init.flags ?? 0
    this.dutchOnly = init.dutchOnly ?? false
    this.dutchFirst = init.dutchFirst ?? true
    this.year = init.year ?? null
    this.minYear = init.minYear ?? null
    this.maxYear = init.maxYear ?? null
    this.years = init.years ?? []
    this.minRating = init.minRating ?? 0
    this.text = init.text ?? null
    this.name = init.name ?? null
    this.sort = init.sort ?? Sort.NEW
    this.limit = init.limit ?? 30
    this.offset = init.offset ?? 0
  }

  copy(changes: TitleQueryInit): TitleQuery {
    const own: TitleQueryInit = {
      kind: this.kind, genresAll: this.genresAll, genresAny: this.genresAny, genresNone: this.genresNone, services: this.services,
      flags: this.flags, dutchOnly: this.dutchOnly, dutchFirst: this.dutchFirst, year: this.year, minYear: this.minYear,
      maxYear: this.maxYear, years: this.years, minRating: this.minRating, text: this.text, name: this.name, sort: this.sort, limit: this.limit, offset: this.offset,
    }
    // `copy(kind = null)` sets null; an absent key keeps the old value.
    const merged = { ...own }
    ;(Object.keys(changes) as Array<keyof TitleQueryInit>).forEach((k) => {
      if (changes[k] !== undefined) (merged as Record<string, unknown>)[k] = changes[k]
    })
    return new TitleQuery(merged)
  }

  /** What `select()` and `count()` asked SQLite for: the same fields, for the DAO to read. */
  select(): TitleSelect {
    return {
      kind: this.kind, genresAll: this.genresAll, genresAny: this.genresAny, genresNone: this.genresNone, services: this.services,
      flags: this.flags, dutchOnly: this.dutchOnly, dutchFirst: this.dutchFirst, year: this.year, minYear: this.minYear,
      maxYear: this.maxYear, years: this.years, minRating: this.minRating, text: this.text, name: this.name, sort: this.sort.name, limit: this.limit, offset: this.offset,
    }
  }

  count(): TitleSelect {
    return this.select()
  }
}

/** One file of a title. [desc]: for a [COPY], what it is ("en 4K", "multi", or empty: the same one elsewhere). */
export class Version {
  constructor(
    readonly streamId: number,
    readonly container: string | null,
    readonly label: string,
    readonly desc: string | null = null,
  ) {}

  /**
   * What is heard in it, as far as the provider says: "dub:fa", "tr" or "en"; "original" for the film's own
   * sound, which a copy with subtitles in the picture has too; null for a copy it says nothing about.
   */
  get sound(): string | null {
    const it = this.label === COPY ? ((this.desc ?? '').split(' ')[0] as string) : this.label
    if (it === 'original' || it.startsWith('sub:')) return 'original'
    return it.startsWith('dub') || Language.ofToken(it) !== null ? it : null
  }
}

/**
 * What is heard in the [playing] version. A sharper file in exactly the language of the title's own one sounds like
 * that, and so does a copy that is the same one elsewhere (see [Version.desc]).
 */
export function soundOf(all: readonly Version[], playing: number): string | null {
  const v = all[playing]
  if (v === undefined) return null
  const same = v.label === COPY ? (v.desc ?? '') === '' || SHARPER.indexOf(v.desc ?? '') >= 0 : SHARPER.indexOf(v.label) >= 0 && v.desc === SAME
  return v.sound ?? (same ? (all[0] as Version).sound : null)
}

/** The language a dubbed version is spoken in ("fa"), or null when [sound] is no dub. A plain "dub" is a Dutch one. */
export function dubbedIn(sound: string | null): string | null {
  if (sound === null || !sound.startsWith('dub')) return null
  const colon = sound.indexOf(':')
  return colon < 0 ? Language.DUTCH.iso : (Language.ofToken(sound.slice(colon + 1))?.iso ?? null)
}

/**
 * Label of a series' other listings among a title's versions; these are never offered as a choice. A series'
 * listing labelled with a quality ("4K") is: the same language, sharper, chosen with its own button.
 */
export const COPY = 'copy'

/** Label of the line that says what a title's own file is watched in ("dub:fa"), when it is not simply the viewer's language. */
export const MAIN = 'main'

/** Marks a film's sharper version from a listing in exactly its language: the same subtitles (see filmAlts in Sync). */
export const SAME = 'same'

/** A title in languages the viewer does not follow, and which. */
export interface Elsewhere {
  readonly card: Card
  readonly languages: readonly Language[]
}

export class Catalog {
  constructor(
    private readonly db: AppDatabase,
    private readonly client: XtreamClient,
    private readonly prefs: Prefs,
    /** What is known of the provider's files: resolution, codec, HDR, weight. */
    readonly files: FileInfos = new FileInfos(),
  ) {}

  /** Fills in what the provider left out of an episode list (name, picture, description); set by the app when it can. */
  completeEpisodes: ((episodes: EpisodeEntity[]) => Promise<EpisodeEntity[]>) | null = null
  /** What a series is really called, judged by the titles of its episodes (SeriesName); set by the app when it can. */
  realName: ((t: TitleEntity, episodes: readonly string[]) => Promise<RealName | null>) | null = null
  /** TMDB's names for series it knows by another one than the provider, by key; set by the app when it can. */
  otherNames: ((keys: readonly string[]) => Promise<ReadonlyMap<string, readonly string[]>>) | null = null
  /** Told when a series goes by its real name from now on ([realName]). */
  onRenamed: ((key: string) => void) | null = null
  /** Goes up when a series has its real name and what belongs to it: results on screen are looked up again. */
  readonly renamed = new MutableStateFlow(0)
  /** Told when the list of series [key] was read again and has episodes it did not have, whoever asked for it. */
  newEpisodes: ((key: string, added: readonly EpisodeEntity[]) => void) | null = null

  private get dao() {
    return this.db.catalog()
  }

  async isEmpty(): Promise<boolean> {
    return (await this.dao.titleCount()) === 0 && (await this.db.channels().count()) === 0
  }

  async cards(q: TitleQuery): Promise<Card[]> {
    return (await this.dao.rows(q.select())).map((r) => toCard(r))
  }

  count(q: TitleQuery): Promise<number> {
    return this.dao.count(q.count())
  }

  async byKeys(keys: readonly string[]): Promise<Map<string, Card>> {
    const out = new Map<string, Card>()
    for (let i = 0; i < keys.length; i += 500) {
      ;(await this.dao.rowsByKeys(keys.slice(i, i + 500))).forEach((r) => out.set(r.key, toCard(r)))
    }
    return out
  }

  /** [byKeys], without what was only found with "Search all languages": for the app's own rows. */
  async listed(keys: readonly string[]): Promise<Map<string, Card>> {
    const out = await this.byKeys(keys)
    out.forEach((card, key) => {
      if (card.lang >= OTHER_LANGUAGE) out.delete(key)
    })
    return out
  }

  title(key: string): Promise<TitleEntity | null> {
    return this.dao.title(key)
  }

  /** The titles with [text] in their name, the best first. */
  async search(text: string, limit: number = 60): Promise<Card[]> {
    const w = new Wanted({ text })
    return w.typed ? this.find(w, limit) : []
  }

  /** What the search page shows for [w]. */
  async find(w: Wanted, limit: number = 60, offset: number = 0): Promise<Card[]> {
    return w.named ? (await this.named(w)).slice(offset, offset + limit) : this.withOtherNames(await this.cards(w.query(limit, offset)), w.text)
  }

  /** A series found by TMDB's name for it shows that one, with the provider's behind it: "Money Heist (Haus des Geldes)". */
  private async withOtherNames(found: Card[], text: string): Promise<Card[]> {
    const typed = Titles.fold(text)
    const odd = new Set(found.filter((c) => c.kind !== KIND_MOVIE && typed !== '' && Titles.fold(c.title).indexOf(typed) < 0))
    if (odd.size === 0 || !this.otherNames) return found
    const names = await this.otherNames(Array.from(odd).map((c) => c.key))
    return found.map((c) => {
      const n = odd.has(c) ? names.get(c.key)?.find((it) => Titles.fold(it).indexOf(typed) >= 0) : undefined
      return n === undefined ? c : c.copy({ title: `${n} (${c.title})` })
    })
  }

  private readonly settled = new Set<string>()

  /**
   * Reads the episodes of the series among [found] that TMDB has another name for, as those tell which name is
   * right ([realName]): without opening them first. The first few, and each once per session.
   */
  async settleNames(found: readonly Card[]): Promise<void> {
    const series = found.filter((it) => it.kind !== KIND_MOVIE && !this.settled.has(it.key)).slice(0, 20)
    if (series.length === 0 || !this.otherNames) return
    const names = await this.otherNames(series.map((it) => it.key))
    for (const c of series.filter((it) => (names.get(it.key) ?? []).length > 0).slice(0, 3)) {
      if (this.settled.has(c.key)) continue
      this.settled.add(c.key)
      await this.detail(c.key)
    }
  }

  async total(w: Wanted): Promise<number> {
    return w.named ? (await this.named(w)).length : this.count(w.query())
  }

  private async named(w: Wanted): Promise<Card[]> {
    // The database finds more than was asked: what stays is what the rules of the language say.
    const words = w.words
    const fits = (await this.cards(w.query(2000)))
      .map((it) => ({ card: it, name: SearchText.fold(it.title) })).filter((it) => SearchText.all(words, it.name))
    return (w.order === Sort.MATCH ? sortedBy(fits, (it) => !it.name.startsWith(words[0] as string)) : fits).map((it) => it.card)
  }

  /**
   * What [w] finds in the languages the viewer does not follow, without what the catalog has already. They are
   * stored as they are shown: a title opens, plays and is kept by its key.
   */
  async elsewhere(w: Wanted, limit: number = 60): Promise<Elsewhere[]> {
    const found = take(await this.db.others.search(w), 4 * limit)
    const here = new Set((await this.dao.rowsByKeys(found.map((it) => it.key))).filter((it) => it.lang < OTHER_LANGUAGE).map((it) => it.key))
    // In the catalog under a number that one of the two listings does not have.
    const alike = groupBy(await this.dao.namedHere(new Set(found.map((it) => Titles.fold(it.first.name)))), (it) => `${it.key[0]}|${it.search}|${it.year ?? 0}`)
    const byName = (key: string) => key.indexOf(':n:') >= 0
    const fresh = take(
      found.filter((it) => {
        const same = alike.get(`${it.key[0]}|${Titles.fold(it.first.name)}|${it.first.year ?? 0}`) ?? []
        return !here.has(it.key) && !same.some((s) => byName(s.key) || byName(it.key))
      }),
      limit,
    )
    const stored = new Map((await this.dao.fingerprints(fresh.map((it) => it.key))).map((it) => [it.key, it.coreHash] as const))
    const write = fresh.map((it) => it.core(Date.now())).filter((it) => stored.get(it.key) !== it.coreHash)
    if (write.length > 0) await this.dao.upsertTitles(write)
    const cards = await this.byKeys(fresh.map((it) => it.key))
    return fresh.filter((it) => cards.has(it.key)).map((it) => ({ card: cards.get(it.key)!, languages: it.languages }))
  }

  /** How many titles there are of each value of a column, for the lines of a filter. */
  private async tally(w: Wanted, column: 'kind' | 'year' | 'genres', q: TitleQuery = w.query()): Promise<Map<number | null, number>> {
    if (!w.named) return this.dao.tally(q.count(), column)
    const out = new Map<number | null, number>()
    ;(await this.named(w)).forEach((it) => out.set(it[column], (out.get(it[column]) ?? 0) + 1))
    return out
  }

  /** What each kind would show with the other choices as they are; null is both. */
  async kindCounts(w: Wanted): Promise<Map<number | null, number>> {
    const found = await this.tally(w.without('KIND'), 'kind')
    return new Map(found).set(null, sumOf(Array.from(found.values()), (it) => it))
  }

  /** The years with something in them, next to the other choices, and how much. */
  async yearCounts(w: Wanted, thisYear: number): Promise<Array<[Years, number]>> {
    const found = Array.from(await this.tally(w.without('YEARS'), 'year'))
    return yearChoices(thisYear)
      .map((y): [Years, number] => [y, sumOf(found, ([v, n]) => (v !== null && v >= y.from && v <= y.to ? n : 0))])
      .filter((it) => it[1] > 0)
  }

  /** What would be left with each genre as well; one that is chosen already counts what there is now. */
  async genreCounts(w: Wanted): Promise<Map<Genre, number>> {
    const q = w.query()
    const found = Array.from(await this.tally(w, 'genres', q.copy({ genresNone: 0 })))
    const out = new Map<Genre, number>()
    Genre.entries.forEach((g) => {
      // Sport and children's titles stay out, except for what asks for them.
      const hidden = bitAndNot(q.genresNone, maskOr(maskOr(q.genresAll, q.genresAny), g.bit))
      const n = sumOf(found, ([m, many]) => (m !== null && maskHas(m, g.bit) && !maskHas(m, hidden) ? many : 0))
      if (n > 0) out.set(g, n)
    })
    return out
  }

  /** Services that actually have content on this line, most titles first. */
  private serviceCache: Service[] | null = null
  private genreCache: number[] | null = null
  invalidate(): void {
    this.serviceCache = null
    this.genreCache = null
  }

  /** How much of this catalog each genre takes up ([genreBase]): what taste is measured against. */
  async genreShares(): Promise<number[]> {
    if (this.genreCache) return this.genreCache
    const shares = genreBase(await this.dao.genreMasks())
    this.genreCache = shares
    return shares
  }

  async services(): Promise<Service[]> {
    if (this.serviceCache) return this.serviceCache
    const counts = new Array<number>(Service.entries.length).fill(0)
    const slice = new TimeSlicer()
    const masks = await this.dao.serviceMasks()
    for (let i = 0; i < masks.length; i++) {
      if ((i & 1023) === 0 && slice.due()) await slice.rest()
      const m = masks[i] as number
      for (const s of Service.entries) if (maskHas(m, s.bit)) counts[s.ordinal]++
    }
    const out = Service.entries.filter((it) => (counts[it.ordinal] as number) >= 12)
    this.serviceCache = out
    return out
  }

  versions(t: TitleEntity): Version[] {
    const alts = this.alts(t)
    const main = alts.filter((it) => it.label === MAIN)[0]?.desc ?? null
    const sound = t.lang === 0 ? 'original' : 'en'
    // Several languages in it says nothing about what is heard first.
    const list = [main === 'multi' ? new Version(t.sourceId, t.container, sound, main) : new Version(t.sourceId, t.container, main ?? sound)]
    alts.filter((it) => it.label !== COPY && it.label !== MAIN).forEach((it) => list.push(it))
    // a provider that lists the film in several categories under one id
    return distinctBy(list, (it) => it.streamId)
  }

  /**
   * The sharper versions of [t] in exactly the language of the one that plays, so with the same subtitles,
   * best first ("Dolby Vision", then "4K"). A series: the sharper listing offered as a choice. A film: a 4K
   * file from a listing made for its language; never a "MULTI" one or another language.
   */
  sharper(t: TitleEntity): Version[] {
    const found =
      t.kind === KIND_MOVIE
        ? this.alts(t).filter((it) => SHARPER.indexOf(it.label) >= 0 && it.desc === SAME)
        : this.versions(t).slice(1).filter((it) => SHARPER.indexOf(it.label) >= 0)
    return sortedBy(found, (it) => SHARPER.indexOf(it.label))
  }

  /** Every file the provider has of [t]: the [versions] first, then its other copies; for the player's version list. */
  allVersions(t: TitleEntity): Version[] {
    return distinctBy(this.versions(t).concat(this.alts(t).filter((it) => it.label === COPY)), (it) => it.streamId)
  }

  private alts(t: TitleEntity): Version[] {
    const out: Version[] = []
    if (t.alts === null) return out
    // Kotlin's lines(): "\n", "\r\n" and "\r" all end a line.
    for (const line of t.alts.split(/\r\n|\n|\r/)) {
      const p = line.split(';')
      const id = toLongOrNull(p[0] ?? null)
      if (id === null) continue
      const container = p[1] !== undefined && p[1].trim().length > 0 ? p[1] : null
      out.push(new Version(id, container, p[2] ?? 'other', p[3] ?? null))
    }
    return out
  }

  /**
   * Every file the provider has for [ep]: the one from the series' own listing first, then the same
   * episode in its other listings. One request per listing, so only asked when it is needed. [asked]: keeps the
   * answers, for whoever asks this of several episodes.
   */
  async episodeCopies(ep: EpisodeEntity, asked?: Map<number, JsonObj | null>): Promise<EpisodeCopy[]> {
    const t = await this.dao.title(ep.titleKey)
    if (!t) return []
    const src = await this.prefs.sourceNow()
    const listings = distinctBy([t.sourceId].concat(this.alts(t).filter((it) => it.label !== MAIN).map((it) => it.streamId)), (it) => it)
    const out: EpisodeCopy[] = []
    for (const id of listings) {
      const root = asked?.get(id) ?? (await orNull(() => this.client.obj(src, 'get_series_info', [['series_id', String(id)]])))
      asked?.set(id, root)
      if (!root) continue
      const copy = this.copyIn(root, id, ep.season, ep.number)
      if (!copy) continue
      this.sample(id, copy.file)
      out.push(copy)
    }
    return out
  }

  private copyIn(root: JsonObj, listing: number, season: number, number: number): EpisodeCopy | null {
    let found: EpisodeCopy | null = null
    const look = (seasonHint: number, list: unknown): void => {
      if (!Array.isArray(list)) return
      for (const raw of list) {
        const e = asObj(raw)
        if (!e) continue
        if (found !== null || (e.int('season') ?? seasonHint) !== season || e.int('episode_num') !== number) continue
        const id = e.str('id')
        if (id === null) continue
        found = new EpisodeCopy(listing, id, e.str('container_extension'), e.obj('info')?.int('bitrate') ?? 0, FileInfo.of(e.obj('info')))
      }
    }
    this.eachSeasonList(root.map['episodes'], look)
    return found
  }

  /** `when (val eps = root.map["episodes"]) { is Map -> ..; is List -> .. }`: a list per season, keyed or in order. */
  private eachSeasonList(eps: unknown, each: (seasonHint: number, list: unknown) => void): void {
    if (Array.isArray(eps)) eps.forEach((v, i) => each(i + 1, v))
    else if (typeof eps === 'object' && eps !== null) {
      for (const k of Object.keys(eps)) each(toIntOrNull(k) ?? 1, (eps as Record<string, unknown>)[k])
    }
  }

  /** An episode says what its series' listing is like; not how heavy, which differs for each episode. */
  private sample(listing: number, f: FileInfo | null): void {
    if (f === null || f.resolution === null) return
    this.files.change(FileInfos.series(listing), (it) => it.told(new FileInfo(f.width, f.height, f.codec, f.hdr, 0)))
  }

  private readonly asking = new Mutex()

  /** Whether [askFiles] has anything left to ask about film [t]. */
  filesMissing(t: TitleEntity): boolean {
    const all = this.allVersions(t)
    return all.length > 1 && all.some((it) => !this.files.get(FileInfos.film(it.streamId)).asked)
  }

  /**
   * Has the provider say what each of film [t]'s files is (resolution, codec, HDR, weight): one small request
   * after another, once for every file, since the answers are kept ([files]). [onEach] after every answer; [go]
   * false stops before the next. Stops at the first that fails: a provider that refuses is left alone.
   */
  async askFiles(t: TitleEntity, go: () => boolean = () => true, onEach: () => void = () => undefined): Promise<void> {
    if (!this.filesMissing(t)) return
    await this.asking.withLock(async () => {
      for (const v of this.allVersions(t)) {
        if (this.files.get(FileInfos.film(v.streamId)).asked) continue
        if (!go()) return
        if (!(await this.askFile(v.streamId))) return
        onEach()
      }
    })
  }

  /** Has the provider say what film file [id] is, also when it is the film's only one. False: it did not answer. */
  async askFile(id: number): Promise<boolean> {
    let said: JsonObj | null
    try {
      said = await this.client.obj(await this.prefs.sourceNow(), 'get_vod_info', [['vod_id', String(id)]])
    } catch (e) {
      if (e instanceof Cancelled) throw e
      return false
    }
    this.files.change(FileInfos.film(id), (it) => it.told(FileInfo.of(said?.obj('info') ?? null)))
    return true
  }

  /* ---------- detail ---------- */

  /** Title with plot, backdrop, cast and (for series) a fresh episode list. Cached in the database. */
  async detail(key: string, maxAgeMs: number = 6 * 3600_000): Promise<TitleEntity | null> {
    const t = await this.dao.title(key)
    if (!t) return null
    const fresh = Date.now() - t.detailAt < maxAgeMs
    if (t.kind === KIND_MOVIE) {
      if (t.enriched === 0) await orNull(() => this.fetchMovie(t))
    } else if (!fresh) {
      await orNull(() => this.fetchSeries(t))
    }
    return this.dao.title(key)
  }

  async fetchMovie(t: TitleEntity): Promise<void> {
    const src = await this.prefs.sourceNow()
    const info = (await this.client.obj(src, 'get_vod_info', [['vod_id', String(t.sourceId)]]))?.obj('info') ?? null
    if (info === null) {
      await this.dao.markEnrichFailed(t.key)
      return
    }
    // The film's page asks this anyway: what its own file is comes for free.
    if (this.allVersions(t).length > 1) this.files.change(FileInfos.film(t.sourceId), (it) => it.told(FileInfo.of(info)))
    await this.saveInfo(t.key, info, info.long('duration_secs') ?? 0)
  }

  private async saveInfo(key: string, info: JsonObj, durationSecs: number): Promise<void> {
    await this.dao.setDetail(
      key,
      (info.str('plot') ?? info.str('description'))?.slice(0, 1200) ?? null,
      info.firstString('backdrop_path'),
      Genre.mask(info.str('genre')),
      durationSecs,
      (info.str('cast') ?? info.str('actors'))?.slice(0, 300) ?? null,
      info.str('director')?.slice(0, 120) ?? null,
      info.str('youtube_trailer'),
      Date.now(),
    )
  }

  private async fetchSeries(t: TitleEntity): Promise<void> {
    const src = await this.prefs.sourceNow()
    const root = await this.client.obj(src, 'get_series_info', [['series_id', String(t.sourceId)]])
    if (!root) return
    const out: EpisodeEntity[] = []
    const written: string[] = []
    // The seasons' own air dates, for episodes that have none: [{"season_number": 5, "air_date": "2001-06-20"}].
    const seasonYears = new Map<number, number>()
    const seasons = root.map['seasons']
    if (Array.isArray(seasons)) {
      for (const raw of seasons) {
        const s = asObj(raw)
        if (!s) continue
        const n = s.int('season_number')
        if (n === null) continue
        const y = year(s.str('air_date'))
        if (y !== null) seasonYears.set(n, y)
      }
    }
    let sample: FileInfo | null = null
    const add = (seasonHint: number, list: unknown): void => {
      if (!Array.isArray(list)) return
      for (const raw of list) {
        const e = asObj(raw)
        if (!e) continue
        const id = e.str('id')
        if (id === null) continue
        const number = e.int('episode_num') ?? out.length + 1
        const info = e.obj('info')
        if (sample === null) {
          const f = FileInfo.of(info)
          if (f !== null && f.resolution !== null) sample = f
        }
        const season = e.int('season') ?? seasonHint
        written.push(e.str('title') ?? '')
        out.push({
          id, titleKey: t.key, season, number,
          name: Titles.episode(e.str('title'), number, episodeName), container: e.str('container_extension'),
          durationSecs: info?.long('duration_secs') ?? 0,
          image: info?.str('movie_image') ?? info?.str('cover_big') ?? null,
          plot: info?.str('plot')?.slice(0, 500) ?? null,
          addedTs: e.long('added') ?? airDate(info?.str('releasedate') ?? info?.str('air_date') ?? null),
          airedYear: year(info?.str('releasedate') ?? info?.str('air_date') ?? null) ?? seasonYears.get(season) ?? 0,
        })
      }
    }
    this.eachSeasonList(root.map['episodes'], add)
    if (this.allVersions(t).length > 1) this.sample(t.sourceId, sample)
    const ask = this.realName
    const real = ask ? await orNull(() => ask(t, written)) : null
    const fill = this.completeEpisodes
    const complete = (fill ? await orNull(() => fill(out)) : null) ?? out
    const had = await this.dao.episodes(t.key)
    const added = complete.filter((e) => !had.some((it) => it.season === e.season && it.number === e.number))
    // Kotlin does this in one transaction; memory has none, and the writes below do not wait for anything slow.
    if (complete.length > 0) {
      await this.dao.deleteEpisodes(t.key)
      await this.dao.insertEpisodes(complete)
      await this.refreshWhatsNew()
    }
    const info = root.obj('info')
    if (info !== null) await this.saveInfo(t.key, info, 0)
    else await this.dao.touchDetail(t.key, Date.now())
    // That page is about the series whose name it was listed by.
    if (real !== null) await this.dao.realName(t.key, real.name, Titles.fold(real.name), real.year, FOR_CHILDREN)
    if (real !== null && real.name !== t.name) this.onRenamed?.(t.key)
    if (added.length > 0) this.newEpisodes?.(t.key, added)
  }

  /** Stream to preview a title with: the film itself, or the first episode of a series. */
  async previewUrl(key: string): Promise<string | null> {
    const t = await this.dao.title(key)
    if (!t) return null
    const src = await this.prefs.sourceNow()
    if (t.kind === KIND_MOVIE) return src.movie(t.sourceId, t.container)
    let eps = await this.dao.episodes(key)
    if (eps.length === 0) {
      await orNull(() => this.fetchSeries(t))
      eps = await this.dao.episodes(key)
    }
    const first = eps[0]
    return first ? src.episode(first.id, first.container) : null
  }

  /** Stream of what a profile was watching: the film version it chose, or the episode it is on. */
  async resumeUrl(p: ProgressEntity): Promise<string | null> {
    const src = await this.prefs.sourceNow()
    // The history knows an episode by season and number; which video that is comes from the current catalog.
    if (p.season !== null && p.number !== null) {
      let eps = await this.dao.episodes(p.titleKey)
      // No episode list yet (fresh catalog, another provider): fetch it, as the preview of a new series does.
      if (eps.length === 0) {
        const t = await this.dao.title(p.titleKey)
        if (t) await orNull(() => this.fetchSeries(t))
        eps = await this.dao.episodes(p.titleKey)
      }
      const e = eps.find((it) => it.season === p.season && it.number === p.number)
      if (!e) return null
      return src.episode(e.id, e.container)
    }
    const t = await this.dao.title(p.titleKey)
    if (!t) return null
    // The chosen version only while this provider still has it; otherwise the title's own.
    const have = this.allVersions(t)
    const chosen = p.streamId !== null && have.some((it) => it.streamId === p.streamId) ? p.streamId : null
    return chosen !== null ? src.movie(chosen, p.container ?? t.container) : src.movie(t.sourceId, t.container)
  }

  episodes(key: string): Promise<EpisodeEntity[]> {
    return this.dao.episodes(key)
  }

  /** Episodes with something found for them since their list was read (a photo). */
  saveEpisodes(eps: EpisodeEntity[]): Promise<void> {
    return this.dao.insertEpisodes(eps)
  }

  /** Works out again which series have a new season or new episodes in ([WhatsNew]). */
  async refreshWhatsNew(): Promise<void> {
    await orNull(async () => {
      const eps = await this.dao.episodesOfSeriesAddedTo(Math.floor(Date.now() / 1000) - 15 * 86_400)
      const byTitle = new Map<string, EpisodeEntity[]>()
      for (const e of eps) {
        const list = byTitle.get(e.titleKey)
        if (list) list.push(e)
        else byTitle.set(e.titleKey, [e])
      }
      WhatsNew.update(byTitle)
    })
  }

  episode(id: string): Promise<EpisodeEntity | null> {
    return this.dao.episode(id)
  }
}

function episodeName(n: number): string {
  return t('episode_n', n)
}

/** The year of a date like "2001-06-20"; null when there is none or it is nonsense. */
function year(s: string | null): number | null {
  if (s === null) return null
  const y = toIntOrNull(s.slice(0, 4))
  return y !== null && y >= 1900 && y <= 2100 ? y : null
}

/** "2026-11-28" as Unix seconds (noon UTC); 0 when there is none. */
function airDate(s: string | null): number {
  if (s === null) return 0
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.slice(0, 10))
  if (!m) return 0
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const date = new Date(0)
  date.setUTCFullYear(y, mo - 1, d)
  date.setUTCHours(12, 0, 0, 0)
  // 31 February is no date (LocalDate.parse throws).
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return 0
  return Math.floor(date.getTime() / 1000)
}

/**
 * Fills in genre/plot/backdrop/cast for films in the background (the film list itself carries none), once
 * per film: those still missing a description or picture first. Waits while something plays. A tile that
 * is selected before its turn gets it right then ([Prefetch]).
 */
export class Enricher {
  private running = false

  constructor(
    private readonly db: AppDatabase,
    private readonly catalog: Catalog,
  ) {}

  /**
   * One request at a time with a pause in between, a small batch per app start, and it backs off the
   * moment the provider stops answering. A failed request is simply tried again another time.
   */
  async run(maxItems: number): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      await this.db.catalog().retryFailedEnrichment()
      let done = 0
      let failures = 0
      while (done < maxItems && failures < 3) {
        const batch = await this.db.catalog().toEnrich(10)
        if (batch.length === 0) break
        for (const target of batch) {
          await Watching.awaitIdle()
          const t = await this.db.catalog().title(target.key)
          if (!t) continue
          // runCatching { catalog.fetchMovie(t) }.isSuccess
          const ok = await orNull(async () => {
            await this.catalog.fetchMovie(t)
            return true
          })
          if (ok) failures = 0
          else failures++
          done++
          if (failures >= 3) break
          await delay(1500)
        }
      }
    } finally {
      this.running = false
    }
  }
}
