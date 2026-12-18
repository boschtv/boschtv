import { BE, BS, KEnum, Regex, bit, ifBlank, isBlank, isDigit, maskHas, maskOr, trim } from './Kt'
import { Language } from './Language'
import { Lang, Tags } from './Text'

export type GenreName =
  | 'ACTION' | 'ADVENTURE' | 'COMEDY' | 'DRAMA' | 'THRILLER' | 'CRIME' | 'ROMANCE' | 'SCIFI' | 'FANTASY'
  | 'HORROR' | 'MYSTERY' | 'FAMILY' | 'KIDS' | 'ANIMATION' | 'ANIME' | 'DOCUMENTARY' | 'HISTORY' | 'WAR'
  | 'WESTERN' | 'MUSIC' | 'REALITY' | 'SPORT'

/**
 * Real genres. Provider categories are only ever used as a signal to derive these. Each pattern holds
 * the word in the languages a viewer can choose (Dutch, English, German, French, Spanish, Italian,
 * Portuguese, Polish, Turkish, Arabic transliterations aside), so any provider's naming is understood.
 */
export class Genre extends KEnum<GenreName> {
  static readonly entries: Genre[] = []

  readonly bit: number
  private readonly regex: Regex

  private constructor(name: GenreName, readonly label: string, pattern: string) {
    super(name, Genre.entries.length)
    Genre.entries.push(this)
    this.bit = bit(this.ordinal)
    this.regex = new Regex(pattern, true)
  }

  static readonly ACTION = new Genre('ACTION', 'Action', `${BS}(acti(e|on)|acci[oó]n|azione|a[cç][aã]o|akcj[ai]|aksiyon)${BE}`)
  static readonly ADVENTURE = new Genre('ADVENTURE', 'Adventure', `${BS}(adventure|avontuur|abenteuer|aventur\\w*|avventur\\w*|przygod\\w*|macera)`)
  static readonly COMEDY = new Genre('COMEDY', 'Comedy', `${BS}(comed(y|ie|ia)|kom[eö]di[ea]?|com[eé]die|commedia|cabaret|humor|komedia)`)
  static readonly DRAMA = new Genre('DRAMA', 'Drama', `${BS}(drama|dramma|drame|dram|soap)`)
  static readonly THRILLER = new Genre('THRILLER', 'Thriller', `${BS}(thriller|gerilim)`)
  static readonly CRIME = new Genre('CRIME', 'Crime', `${BS}(crime|misdaad|krimi\\w*|policier|crimen|policial|poliziesco|krymina\\w*|su[cç])${BE}`)
  static readonly ROMANCE = new Genre('ROMANCE', 'Romance', `${BS}(roman(ce|tiek|tisch|tic|tik|tique|tico|tica|tyczn\\w*)|romant)`)
  static readonly SCIFI = new Genre('SCIFI', 'Science fiction', `${BS}(sci[- ]?fi|science[- ]?fiction|ciencia ficci[oó]n|fantascienza|fic[cç][aã]o cient\\w*|bilim kurgu)`)
  static readonly FANTASY = new Genre('FANTASY', 'Fantasy', `${BS}fantas(y|ie|[ií]a|tique|tico|tyka)`)
  static readonly HORROR = new Genre('HORROR', 'Horror', `${BS}(horror|griezel|grusel|[eé]pouvante|terror|korku)`)
  static readonly MYSTERY = new Genre('MYSTERY', 'Mystery', `${BS}(myster|misterio|mistero|mist[eé]rio|gizem)`)
  static readonly FAMILY = new Genre('FAMILY', 'Family', `${BS}(famil(y|ie|ia|le)|aile)${BE}`)
  static readonly KIDS = new Genre('KIDS', 'Kids', `${BS}(kids?|kinderen|kinder|jeugd|baby|peuter|k3|nick\\w*|cartoon|sinterklaas|enfants?|jeunesse|ni[nñ]os|infantil|bambini|dzieci|[cç]ocuk)${BE}`)
  static readonly ANIMATION = new Genre('ANIMATION', 'Animation', `${BS}(animati(e|on)|animaci[oó]n|anima[cç][aã]o|animazione|animacj[ai]|animasyon|cartoon|tekenfilm|trickfilm|dessins? anim[eé]s?)`)
  static readonly ANIME = new Genre('ANIME', 'Anime', `${BS}anime${BE}`)
  static readonly DOCUMENTARY = new Genre('DOCUMENTARY', 'Documentary', `${BS}(docu\\w*|dokument\\w*|belgesel|national geographic)`)
  static readonly HISTORY = new Genre('HISTORY', 'History', `${BS}(histor\\w+|geschiedenis|geschicht\\w*|storic\\w*|tarih\\w*)`)
  static readonly WAR = new Genre('WAR', 'War', `${BS}(war|oorlog|krieg\\w*|guerre|guerra|wojn\\w*|wojenn\\w*|sava[sş])${BE}`)
  static readonly WESTERN = new Genre('WESTERN', 'Western', `${BS}western`)
  static readonly MUSIC = new Genre('MUSIC', 'Music', `${BS}(musi[ck]\\w*|muziek|musique|m[uú]sica|muzyk\\w*|m[uü]zik|concert\\w*|konzert\\w*|festivals?)`)
  static readonly REALITY = new Genre('REALITY', 'Reality', `${BS}(reality|talk|90 day)`)
  static readonly SPORT = new Genre('SPORT', 'Sport', `${BS}(sports?|deportes?|esportes?|f1|mxgp|motocross|darts|nascar|ufc|wwe|glory|pfl|dazn|feyenoord|vro+m|race cafe|boks|formula1?|espn|fu[sß]ball|f[uú]tbol|futebol|calcio)${BE}`)

  /** Bitmask of every genre mentioned in free text ("Action & Adventure / Komedie", "NL ACTIE"). */
  static mask(text: string | null): number {
    if (text === null || isBlank(text)) return 0
    let m = 0
    for (const g of Genre.entries) if (g.regex.containsMatchIn(text)) m = maskOr(m, g.bit)
    return m
  }

  static of(mask: number): Genre[] {
    return Genre.entries.filter((g) => maskHas(mask, g.bit))
  }

  static labels(mask: number, max: number = 3): string {
    return Genre.of(mask).slice(0, max).map((g) => g.label).join(', ')
  }
}

export type MixName =
  | 'ROMCOM' | 'ACTION_COMEDY' | 'CRIME_THRILLER' | 'SCIFI_ACTION' | 'ROMANTIC_DRAMA' | 'HORROR_COMEDY'
  | 'CRIME_DRAMA' | 'WAR_DRAMA' | 'FANTASY_ADVENTURE' | 'FAMILY_ANIMATION' | 'MYSTERY_THRILLER'

/**
 * Two genres that together make a genre of their own: a romantic comedy is a title that is both a
 * comedy and a romance. Nothing extra is stored; a mix is simply both genres at once.
 */
export class Mix extends KEnum<MixName> {
  static readonly entries: Mix[] = []

  private constructor(name: MixName, readonly a: Genre, readonly b: Genre) {
    super(name, Mix.entries.length)
    Mix.entries.push(this)
  }

  static readonly ROMCOM = new Mix('ROMCOM', Genre.COMEDY, Genre.ROMANCE)
  static readonly ACTION_COMEDY = new Mix('ACTION_COMEDY', Genre.ACTION, Genre.COMEDY)
  static readonly CRIME_THRILLER = new Mix('CRIME_THRILLER', Genre.CRIME, Genre.THRILLER)
  static readonly SCIFI_ACTION = new Mix('SCIFI_ACTION', Genre.SCIFI, Genre.ACTION)
  static readonly ROMANTIC_DRAMA = new Mix('ROMANTIC_DRAMA', Genre.ROMANCE, Genre.DRAMA)
  static readonly HORROR_COMEDY = new Mix('HORROR_COMEDY', Genre.HORROR, Genre.COMEDY)
  static readonly CRIME_DRAMA = new Mix('CRIME_DRAMA', Genre.CRIME, Genre.DRAMA)
  static readonly WAR_DRAMA = new Mix('WAR_DRAMA', Genre.WAR, Genre.DRAMA)
  static readonly FANTASY_ADVENTURE = new Mix('FANTASY_ADVENTURE', Genre.FANTASY, Genre.ADVENTURE)
  static readonly FAMILY_ANIMATION = new Mix('FAMILY_ANIMATION', Genre.ANIMATION, Genre.FAMILY)
  static readonly MYSTERY_THRILLER = new Mix('MYSTERY_THRILLER', Genre.MYSTERY, Genre.THRILLER)

  get bits(): number {
    return maskOr(this.a.bit, this.b.bit)
  }

  /** The mix that is exactly these genres, if any. */
  static of(mask: number): Mix | null {
    return Mix.entries.find((m) => m.bits === mask) ?? null
  }
}

export type ServiceName =
  | 'NETFLIX' | 'PRIME' | 'DISNEY' | 'VIDEOLAND' | 'HBO' | 'APPLE' | 'SKYSHOWTIME' | 'VIAPLAY' | 'NPO' | 'NLZIET'
  | 'PARAMOUNT' | 'DISCOVERY' | 'PATHE' | 'HULU' | 'PEACOCK' | 'STREAMZ' | 'VTM' | 'VRT' | 'BBC' | 'CANAL' | 'KIJK'
  | 'MGM' | 'CRUNCHYROLL' | 'NATGEO'

/** Streaming services, recognised from provider category names. Order = display priority. */
export class Service extends KEnum<ServiceName> {
  static readonly entries: Service[] = []

  readonly bit: number
  private readonly regex: Regex

  private constructor(name: ServiceName, readonly label: string, pattern: string, readonly color: number) {
    super(name, Service.entries.length)
    Service.entries.push(this)
    this.bit = bit(this.ordinal)
    this.regex = new Regex(pattern, true)
  }

  static readonly NETFLIX = new Service('NETFLIX', 'Netflix', 'netflix', 0xffe50914)
  static readonly PRIME = new Service('PRIME', 'Prime Video', 'prime|amazon', 0xff1399ff)
  static readonly DISNEY = new Service('DISNEY', 'Disney+', 'disney', 0xff0e47ba)
  static readonly VIDEOLAND = new Service('VIDEOLAND', 'Videoland', 'videoland', 0xffe4003a)
  static readonly HBO = new Service('HBO', 'HBO Max', `hbo|${BS}max${BE}`, 0xff7b2ff7)
  static readonly APPLE = new Service('APPLE', 'Apple TV+', 'apple', 0xff8e8e93)
  static readonly SKYSHOWTIME = new Service('SKYSHOWTIME', 'SkyShowtime', 'skyshowtime', 0xff6e3ce6)
  static readonly VIAPLAY = new Service('VIAPLAY', 'Viaplay', 'viaplay', 0xffe4126b)
  static readonly NPO = new Service('NPO', 'NPO Start', `${BS}npo${BE}`, 0xffff6d00)
  static readonly NLZIET = new Service('NLZIET', 'NLZIET', 'nlziet', 0xff00b3a1)
  static readonly PARAMOUNT = new Service('PARAMOUNT', 'Paramount+', 'paramount', 0xff0064ff)
  static readonly DISCOVERY = new Service('DISCOVERY', 'Discovery+', 'discovery', 0xff2175d9)
  static readonly PATHE = new Service('PATHE', 'Pathé Thuis', 'path[eé]', 0xfff5b400)
  static readonly HULU = new Service('HULU', 'Hulu', 'hulu', 0xff1ce783)
  static readonly PEACOCK = new Service('PEACOCK', 'Peacock', 'peacock', 0xff5b5b5b)
  static readonly STREAMZ = new Service('STREAMZ', 'Streamz', 'streamz', 0xff00c2b2)
  static readonly VTM = new Service('VTM', 'VTM GO', 'vtm', 0xffe3004f)
  static readonly VRT = new Service('VRT', 'VRT MAX', 'vrt', 0xff5541f0)
  static readonly BBC = new Service('BBC', 'BBC', `${BS}bbc${BE}`, 0xffb80000)
  static readonly CANAL = new Service('CANAL', 'Canal+', 'canal', 0xff2b2b2b)
  static readonly KIJK = new Service('KIJK', 'KIJK', `${BS}kijk${BE}`, 0xff00a9e0)
  static readonly MGM = new Service('MGM', 'MGM+', `${BS}mgm`, 0xffb5892f)
  static readonly CRUNCHYROLL = new Service('CRUNCHYROLL', 'Crunchyroll', 'crunchyroll', 0xfff47521)
  static readonly NATGEO = new Service('NATGEO', 'National Geographic', 'national geographic', 0xffffcc00)

  static mask(text: string): number {
    let m = 0
    for (const s of Service.entries) if (s.regex.containsMatchIn(text)) m = maskOr(m, s.bit)
    return m
  }

  static of(mask: number): Service[] {
    return Service.entries.filter((s) => maskHas(mask, s.bit))
  }
}

/**
 * Editorial signals that provider categories carry besides genre and service. They fit in 31 bits, so
 * they use plain `|` and `&`.
 */
const topWords = new Regex(`${BS}(top ?\\d{2,3}|trending|populair\\w*|popular\\w*|beliebt\\w*|tendances?|tendencias?|pi[uù] vist\\w*|pop[uü]ler)${BE}`, true)
/**
 * "Now in cinemas", as providers name it in different languages: bioscoop, cinema, kino, ciné,
 * cine, en salles, in theaters, box office. Old-film collections ("Cinema Classics") also match;
 * the cinema row only shows recent years, so those never surface there.
 */
const cinemaWords = new Regex(`${BS}(bioscoop\\w*|cinemas?|kino|cin[eé]|cin[eé]ma|en salles|in theat(er|re)s?|box ?office)${BE}`, true)
const christmasWords = new Regex(`${BS}(kerst\\w*|christmas|xmas|weihnacht\\w*|no[eë]l|navidad\\w*|natal\\w*|[sś]wi[aą]t\\w*|yılbaşı|yilbasi)${BE}`, true)
const sintWords = new Regex(`${BS}sinterklaas${BE}`, true)

export const Flags = {
  TOP: 1,
  CINEMA: 2,
  CHRISTMAS: 4,
  SINTERKLAAS: 8,

  of(text: string): number {
    let f = 0
    if (topWords.containsMatchIn(text)) f = f | Flags.TOP
    if (cinemaWords.containsMatchIn(text)) f = f | Flags.CINEMA
    if (christmasWords.containsMatchIn(text)) f = f | Flags.CHRISTMAS
    if (sintWords.containsMatchIn(text)) f = f | Flags.SINTERKLAAS
    return f
  },
}

/**
 * What the viewer wants to see: their [home] language, English as fallback for films/series and for
 * live TV, and (for Dutch viewers) Flemish titles and channels.
 */
export class ContentPrefs {
  constructor(
    readonly english: boolean = true,
    readonly belgian: boolean = true,
    readonly englishLive: boolean = false,
    readonly home: Language = Language.DUTCH,
  ) {}

  /** `copy(home = Language.GERMAN)` */
  copy(changes: { english?: boolean; belgian?: boolean; englishLive?: boolean; home?: Language }): ContentPrefs {
    return new ContentPrefs(
      changes.english ?? this.english,
      changes.belgian ?? this.belgian,
      changes.englishLive ?? this.englishLive,
      changes.home ?? this.home,
    )
  }

  /** Where a language stands for this viewer. */
  relate(l: Language): Lang {
    if (l === this.home) return Lang.HOME
    if (this.home === Language.FLEMISH && l === Language.DUTCH) return Lang.HOME
    if (this.home === Language.DUTCH && l === Language.FLEMISH) return Lang.REGIONAL
    if (l === Language.ENGLISH) return Lang.EN
    return Lang.OTHER
  }

  /** Whether a language this viewer sees as [rel] is wanted, for films/series or live TV. */
  wants(rel: Lang, live: boolean): boolean {
    switch (rel) {
      case Lang.HOME: return true
      case Lang.REGIONAL: return this.belgian
      case Lang.EN: return live ? this.englishLive : this.english
      default: return false
    }
  }
}

/**
 * What a provider category means for us. `lang == null` means the category is dropped entirely.
 * [labelled] tells whether the language came from the category itself; when it did not, the title's
 * own label ("NL: Dune") decides per title.
 */
export class CategoryInfo {
  constructor(
    readonly lang: Lang | null,
    readonly genres: number,
    readonly services: number,
    readonly flags: number,
    readonly label: string,
    readonly labelled: boolean = true,
  ) {}
}

/**
 * How a provider writes its catalog, measured once per sync before anything is classified. Providers
 * that put a language on most categories get strict filtering (unlabelled = odd extras); providers
 * that hardly label anything get everything kept, because there an unlabelled category is the norm.
 */
export class ProviderProfile {
  constructor(readonly labelsLanguages: boolean) {}

  static readonly LABELLED = new ProviderProfile(true)

  static of(categoryNames: readonly string[]): ProviderProfile {
    if (categoryNames.length === 0) return ProviderProfile.LABELLED
    let labelled = 0
    for (const n of categoryNames) {
      if (Tags.language(Tags.of(n)) !== null || Language.ofWords(Tags.strip(n)) !== null) labelled++
    }
    return new ProviderProfile(labelled * 10 >= categoryNames.length * 3) // at least 30% labelled
  }
}

/** Never shown, whatever the language. "18+" ends in a sign, so it needs a word character after it. */
const adult = new Regex(`(?i)${BS}(?:(?:adults?|xxx|porn\\w*)${BE}|18\\+(?=\\w))`)
const titleCase = new Regex(`${BS}([A-Z])([A-Z]+)${BE}`)
const symbols = new Regex('[\\p{So}\\p{Sk}]')

export const Categories = {
  classify(name: string, live: boolean, prefs: ContentPrefs, profile: ProviderProfile = ProviderProfile.LABELLED): CategoryInfo {
    const body = Tags.strip(name)
    const tagged = Tags.language(Tags.of(name))
    const named = Language.ofWords(body)
    // A foreign language named inside a home-labelled category wins: "┃NL┃ TURKS NU TE ZIEN", "┃NL┃ BOLLYWOOD".
    const language = named !== null && prefs.relate(named) === Lang.OTHER ? named : tagged ?? named
    const rel = language !== null ? prefs.relate(language) : null
    let lang: Lang | null
    if (rel === null) {
      // A provider that hardly labels languages: unlabelled is simply its main content.
      if (!profile.labelsLanguages) lang = Lang.HOME
      // A labelling provider: unlabelled live groups are mostly international event feeds.
      else if (live) lang = prefs.englishLive ? Lang.EN : null
      else lang = Lang.HOME
    } else {
      lang = prefs.wants(rel, live) ? rel : null
    }
    if (lang === null || adult.containsMatchIn(body)) return new CategoryInfo(null, 0, 0, 0, body, language !== null)
    return new CategoryInfo(
      lang,
      live ? 0 : Genre.mask(body),
      live ? 0 : Service.mask(body),
      live ? 0 : Flags.of(body),
      pretty(body),
      language !== null,
    )
  },

  /** Editorial flags of a category name, whatever its language. */
  flagsOf(name: string): number {
    return Flags.of(Tags.strip(name))
  },
}

/** "NEDERLAND HD | TERUGKIJKEN ⏺" -> "Nederland HD". */
function pretty(body: string): string {
  const first = trim(symbols.replace(body.split(/[|┃]/)[0] as string, ''))
  const out = titleCase.replace(first, (m) => {
    const w = m.value
    if (w.length <= 3 || anyDigit(w)) return w
    return (m.groupValues[1] as string) + (m.groupValues[2] as string).toLowerCase()
  })
  return ifBlank(out, () => body)
}

function anyDigit(w: string): boolean {
  for (let i = 0; i < w.length; i++) if (isDigit(w.charAt(i))) return true
  return false
}

