/**
 * The catalog's rows, as in Entities.kt: what the IPTV provider offers plus what TMDB says about it.
 * Room's entity and field names are kept. Rows are plain objects; a Kotlin `Long` is a number.
 *
 * Kotlin data classes with default values become an interface plus a function of the same name that fills in
 * the defaults: `EpisodeEntity({ id: 'a', ... })` where Kotlin has `EpisodeEntity(id = "a", ...)`.
 */
import { bitAnd } from './Bits'

/**
 * From here on [TitleCore.lang] is a language the viewer does not follow: a title found with "Search all
 * languages". It opens, plays and can be kept like any other, but no row, count or search of the app itself has it.
 */
export const OTHER_LANGUAGE = 90

export const KIND_MOVIE = 0
export const KIND_SERIES = 1

/**
 * One film or series, de-duplicated across every provider category it appeared in. The provider's
 * own categories are reduced to [genres], [services] and [flags]; they are never shown as-is.
 */
export interface TitleEntity {
  /** "m:t<tmdb>" | "m:n:<name>:<year>" | "s:t<tmdb>" | "s:n:<name>:<year>": the same on every provider */
  key: string
  kind: number
  /** stream id (film) or series id of the preferred version */
  sourceId: number
  name: string
  search: string
  year: number | null
  poster: string | null
  container: string | null
  addedTs: number
  rating: number
  /** 0 = Dutch/Flemish version available, 1 = English only */
  lang: number
  pGenres: number
  services: number
  flags: number
  /** position in the provider's Top list, 0 = not in it */
  topRank: number
  /** other versions: "streamId;ext;label" per line */
  alts: string | null
  pPlot: string | null
  pBackdrop: string | null
  gen: number
  // ---- filled in later from the provider's detail call; untouched by catalog sync ----
  genres: number
  dGenres: number
  dPlot: string | null
  // ---- the description in the viewer's language from TMDB, and which language that is ----
  lPlot: string | null
  lPlotLocale: string | null
  dBackdrop: string | null
  durationSecs: number
  actors: string | null
  director: string | null
  trailer: string | null
  enriched: number
  detailAt: number
  /**
   * TMDB's own poster: providers often paint a language ribbon ("NEDERLANDS", "MULTI") on theirs.
   * Null = not looked up yet, "" = TMDB has none, so the provider's stays.
   */
  tPoster: string | null
  // ---- the rest of that same TMDB answer: genres and big picture, and when it was asked (0 = not yet) ----
  tGenres: number
  tBackdrop: string | null
  tmdbAt: number
  /** A film's running time at TMDB in minutes; null = not asked yet, 0 = TMDB does not say. */
  tRuntime: number | null
  /** TMDB's title logo (transparent image) to show instead of the name in text; "" = TMDB has none. */
  tLogo: string | null
  /**
   * TMDB's backdrop with the title in it (key art, as streaming services show on a wide tile), in the
   * viewer's language or English; "" = TMDB has none, null = not asked yet.
   */
  tCard: string | null
  /** A second TMDB backdrop without text, for a wide tile, so it never repeats the big picture above the rows; "" = none. */
  tAlt: string | null
  /** Fingerprint of the [TitleCore] columns: a catalog update only writes the titles whose fingerprint changed. */
  coreHash: number
}

/** The columns Room fills in when a title is first stored from a [TitleCore]: every detail column at its default. */
export function titleDefaults(): Pick<
  TitleEntity,
  | 'genres' | 'dGenres' | 'dPlot' | 'lPlot' | 'lPlotLocale' | 'dBackdrop' | 'durationSecs' | 'actors' | 'director' | 'trailer'
  | 'enriched' | 'detailAt' | 'tPoster' | 'tGenres' | 'tBackdrop' | 'tmdbAt' | 'tRuntime' | 'tLogo' | 'tCard' | 'tAlt'
> {
  return {
    genres: 0, dGenres: 0, dPlot: null, lPlot: null, lPlotLocale: null, dBackdrop: null, durationSecs: 0, actors: null,
    director: null, trailer: null, enriched: 0, detailAt: 0, tPoster: null, tGenres: 0, tBackdrop: null, tmdbAt: 0,
    tRuntime: null, tLogo: null, tCard: null, tAlt: null,
  }
}

export type TitleEntityInit = Pick<TitleCore, Exclude<keyof TitleCore, 'coreHash'>> & Partial<TitleEntity>

/** `TitleEntity(key = …, …)`: the columns a sync owns, the rest at their defaults unless given. */
export function TitleEntity(init: TitleEntityInit): TitleEntity {
  return { coreHash: 0, ...titleDefaults(), ...init } as TitleEntity
}

/** The columns a catalog sync owns. Upserting this leaves the detail columns of [TitleEntity] alone. */
export interface TitleCore {
  key: string
  kind: number
  sourceId: number
  name: string
  search: string
  year: number | null
  poster: string | null
  container: string | null
  addedTs: number
  rating: number
  lang: number
  pGenres: number
  services: number
  flags: number
  topRank: number
  alts: string | null
  pPlot: string | null
  pBackdrop: string | null
  gen: number
  coreHash: number
}

/** `TitleCore(…)`: [coreHash] is 0 unless given. */
export function TitleCore(init: Omit<TitleCore, 'coreHash'> & { coreHash?: number }): TitleCore {
  return { ...init, coreHash: init.coreHash ?? 0 }
}

/** The names of the [TitleCore] columns, in Kotlin's declaration order: what `toString()` lists. */
const CORE_FIELDS: ReadonlyArray<keyof TitleCore> = [
  'key', 'kind', 'sourceId', 'name', 'search', 'year', 'poster', 'container', 'addedTs', 'rating', 'lang', 'pGenres',
  'services', 'flags', 'topRank', 'alts', 'pPlot', 'pBackdrop', 'gen', 'coreHash',
]

/** Kotlin's `Double.toString()` for the numbers a rating can be: 8.0 is "8.0", not "8". */
function kotlinDouble(n: number): string {
  const s = String(n)
  return /^-?\d+$/.test(s) ? s + '.0' : s
}

/** `copy(gen = 0, coreHash = 0).toString()` of the Kotlin data class. */
function coreText(core: TitleCore): string {
  const parts = CORE_FIELDS.map((f) => {
    let v: unknown = core[f]
    if (f === 'gen' || f === 'coreHash') v = 0
    if (v === null || v === undefined) return f + '=null'
    return f + '=' + (f === 'rating' ? kotlinDouble(v as number) : String(v))
  })
  return 'TitleCore(' + parts.join(', ') + ')'
}

/** FNV-1a over the UTF-16 units, 64 bit, as two unsigned 32-bit halves (no BigInt on old TVs). */
function fnv64(text: string): [number, number] {
  let hi = 0xcbf29ce4
  let lo = 0x84222325
  for (let i = 0; i < text.length; i++) {
    lo = (lo ^ text.charCodeAt(i)) >>> 0
    // h * 0x100000001b3 = h * 0x1b3 + (h << 40)
    const loProd = lo * 0x1b3
    const hiProd = hi * 0x1b3 + Math.floor(loProd / 4294967296)
    const shifted = (lo << 8) >>> 0
    const nlo = loProd >>> 0
    const nhi = ((hiProd % 4294967296) + shifted) % 4294967296
    lo = nlo
    hi = nhi
  }
  return [hi, lo]
}

/**
 * Everything the provider said about this title, without when it was said: equal when nothing changed.
 * Never 0. Kotlin keeps 64 bits; a number holds 53, so the top 11 bits are dropped: [fingerprintLong] gives
 * the full Kotlin value for comparing with it.
 */
export function fingerprint(core: TitleCore): number {
  const [hi, lo] = fnv64(coreText(core))
  const n = (hi & 0x1fffff) * 4294967296 + lo
  return n === 0 ? 1 : n
}

/** The 64-bit fingerprint exactly as Kotlin's `Long` writes it (signed decimal). */
export function fingerprintLong(core: TitleCore): string {
  let [hi, lo] = fnv64(coreText(core))
  if (hi === 0 && lo === 0) return '1'
  const negative = hi >= 0x80000000
  if (negative) {
    // Two's complement: the absolute value of the signed number.
    lo = (~lo + 1) >>> 0
    hi = (~hi + (lo === 0 ? 1 : 0)) >>> 0
  }
  let limbs = [hi >>> 16, hi & 0xffff, lo >>> 16, lo & 0xffff]
  let digits = ''
  while (limbs.some((l) => l !== 0)) {
    let rem = 0
    limbs = limbs.map((l) => {
      const cur = rem * 65536 + l
      rem = cur % 1000000000
      return Math.floor(cur / 1000000000)
    })
    const chunk = String(rem)
    digits = (limbs.some((l) => l !== 0) ? ('000000000' + chunk).slice(-9) : chunk) + digits
  }
  return (negative ? '-' : '') + (digits || '0')
}

export interface KeyHash {
  key: string
  coreHash: number
}

/** Light projection used for every row, grid and hero. */
export interface TitleRow {
  key: string
  kind: number
  name: string
  year: number | null
  poster: string | null
  backdrop: string | null
  rating: number
  genres: number
  services: number
  flags: number
  lang: number
  addedTs: number
  plot: string | null
  logo: string | null
  keyArt: string | null
  altBackdrop: string | null
}

export interface EpisodeEntity {
  id: string
  titleKey: string
  season: number
  number: number
  name: string
  container: string | null
  durationSecs: number
  image: string | null
  plot: string | null
  /** When the provider added the episode (Unix seconds), else its air date; 0 = unknown. */
  addedTs: number
  /** The year it was first shown (from its air date, else its season's); 0 = unknown. */
  airedYear: number
}

export function EpisodeEntity(init: Omit<EpisodeEntity, 'addedTs' | 'airedYear'> & Partial<Pick<EpisodeEntity, 'addedTs' | 'airedYear'>>): EpisodeEntity {
  return { addedTs: 0, airedYear: 0, ...init }
}

export interface ChannelEntity {
  id: number
  name: string
  search: string
  logo: string | null
  groupId: string
  epgId: string | null
  /** position inside its group, 1-based (NPO 1 = 1 …) */
  num: number
  /** global order */
  sort: number
  archive: boolean
  gen: number
  /**
   * The same for every copy of one channel ("NPO 1 HD", "NPO 1 4K"): the viewer sees them as one channel
   * with versions. Its language group first ("0/npo1"), so a Flemish and a Dutch channel of one name stay
   * apart. Empty for a catalog from before this was kept: worked out when read (see LiveChannels).
   */
  family: string
  /** Days the provider keeps of this channel to watch back (0: none, or not said). */
  archiveDays: number
}

export function ChannelEntity(init: Omit<ChannelEntity, 'family' | 'archiveDays'> & Partial<Pick<ChannelEntity, 'family' | 'archiveDays'>>): ChannelEntity {
  return { family: '', archiveDays: 0, ...init }
}

export interface ChannelGroupEntity {
  id: string
  name: string
  sort: number
}

export interface ProgrammeEntity {
  channelId: number
  start: number
  stop: number
  title: string
  description: string | null
  /** The episode's own title, or for a match the teams ("Arsenal - Real Madrid"). */
  subtitle: string | null
  /** The guide's own words for what it is, as written ("Komedie|Film"). */
  categories: string | null
  /** What it is, read from [categories] and the title: GuideGenre bits. */
  genres: number
  /** "S2 E167", as the guide writes it. */
  episode: string | null
  /** A picture of this programme (not of the channel). */
  image: string | null
  /** Year a film was made, when the guide says. */
  year: number | null
  /** Where it came from: 0 the provider, 1 the free guide for the viewer's country (ExtraGuide). */
  source: number
}

export function ProgrammeEntity(
  init: Pick<ProgrammeEntity, 'channelId' | 'start' | 'stop' | 'title' | 'description'> & Partial<ProgrammeEntity>,
): ProgrammeEntity {
  return { subtitle: null, categories: null, genres: 0, episode: null, image: null, year: null, source: 0, ...init }
}

/** A programme found in the guide, with the channel it is on. */
export interface GuideHit {
  channelId: number
  channelName: string
  logo: string | null
  start: number
  stop: number
  title: string
}

/** One programme's kind on one channel: see [ChannelDao.genresBetween]. */
export interface ChannelGenres {
  channelId: number
  genres: number
}

export interface Airing {
  channelId: number
  channelName: string
  logo: string | null
  family: string
  start: number
  stop: number
  title: string
  description: string | null
  subtitle: string | null
  categories: string | null
  genres: number
  episode: string | null
  image: string | null
  year: number | null
}

/** Ranked lists from TMDB: "trend" (this week, everything) and "svc:<SERVICE>" (new and popular on a service in NL). */
export interface TrendEntity {
  listId: string
  rank: number
  titleKey: string
}

/**
 * The film series a film is part of ("collection" at TMDB): its name, and its films in order of release
 * as catalog keys, joined by commas. [id] 0: the film stands alone. [at]: when TMDB was asked.
 */
export interface CollectionEntity {
  titleKey: string
  id: number
  name: string
  parts: string
  at: number
}

export interface EnrichTarget {
  key: string
  sourceId: number
}

/** A stored title known by its TMDB number, with what it is recognised by when a list leaves that number out. */
export interface KnownTitle {
  key: string
  search: string
  year: number | null
}

/** What the provider sent earlier for a title: kept when a later list leaves it out. */
export interface ProviderArt {
  key: string
  poster: string | null
  pBackdrop: string | null
  pPlot: string | null
}

/** Is [genres] anything of [mask]? (`(genres & mask) != 0` on a 64-bit column.) */
export function hasAny(genres: number, mask: number): boolean {
  return bitAnd(genres, mask) !== 0
}
