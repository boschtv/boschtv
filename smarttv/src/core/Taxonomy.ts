import { BE, BS, KEnum, Regex, bit, ifBlank, isBlank, isDigit, maskHas, maskOr, trim } from './Kt'
import { Language } from './Language'
import { ChannelLabel, Country } from './Country'
import { Mark, Tags } from './Text'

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
  static readonly DOCUMENTARY = new Genre('DOCUMENTARY', 'Documentary', `${BS}(docu\\w*|dokument\\w*|belgesel|mostanad|national geographic)`)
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

/** A country whose TV channels the viewer wants, all of them or only those for sport. */
export class TvCountry {
  constructor(readonly country: Country, readonly sportOnly: boolean = false) {}
}

function distinct<T>(list: readonly T[]): T[] {
  return list.filter((x, i) => list.indexOf(x) === i)
}

/**
 * What the viewer wants to see. Films and series: their [languages] in order, the first one leading and
 * each next one filling in for what is missing. TV channels: their countries ([tv]), in their own order.
 */
export class ContentPrefs {
  /** The languages as steps in the viewer's order; Dutch and Flemish are one. */
  readonly steps: Language[]

  constructor(
    readonly languages: readonly Language[] = [Language.DUTCH, Language.FLEMISH, Language.ENGLISH],
    readonly tv: readonly TvCountry[] = [new TvCountry(Country.NETHERLANDS), new TvCountry(Country.BELGIUM), new TvCountry(Country.UK, true)],
    /** The one language chosen before there was a list: favourites from then point at channels numbered by it. */
    readonly legacyHome: Language = Language.DUTCH,
  ) {
    this.steps = distinct(languages.map((l) => l.spoken))
  }

  /** `copy(languages = listOf(Language.GERMAN))` */
  copy(changes: { languages?: readonly Language[]; tv?: readonly TvCountry[]; legacyHome?: Language }): ContentPrefs {
    return new ContentPrefs(changes.languages ?? this.languages, changes.tv ?? this.tv, changes.legacyHome ?? this.legacyHome)
  }

  /** Two sets of choices that are the same (Kotlin's `==` on the data class). */
  equals(other: ContentPrefs): boolean {
    return this.storedLanguages === other.storedLanguages && this.storedTv === other.storedTv && this.legacyHome === other.legacyHome
  }

  get home(): Language {
    return this.languages[0] ?? Language.ENGLISH
  }

  /** The step of a language: 0 for the viewer's own, null when it is not wanted. */
  rank(l: Language): number | null {
    const i = this.steps.indexOf(l.spoken)
    return i >= 0 && (this.languages.indexOf(l) >= 0 || l === Language.DUTCH) ? i : null
  }

  /** Exactly the viewer's first language. Flemish titles stay behind for a Dutch viewer; Dutch ones are a Fleming's own. */
  own(l: Language): boolean {
    return l === this.home || (this.home === Language.FLEMISH && l === Language.DUTCH)
  }

  get country(): Country {
    const first = this.tv[0]
    return first ? first.country : Country.INTERNATIONAL
  }

  /** `tv(c)` in Kotlin: how the viewer wants [c], null when they do not. */
  tvOf(c: Country): TvCountry | null {
    return this.tv.find((t) => t.country === c) ?? null
  }

  /**
   * What a country's channels start with in ChannelCopies.family. The first three keep the numbers they
   * had when the app knew only "own, regional, English", so favourites and what was last watched stay.
   */
  prefix(c: Country): string {
    if (c === Country.of(this.legacyHome)) return '0'
    if (c === Country.BELGIUM) return this.legacyHome === Language.DUTCH ? '1' : c.code
    if (c === Country.UK) return '2'
    return c.code
  }

  countryOf(family: string): Country | null {
    const p = family.split('/')[0] as string
    switch (p) {
      case '0': return Country.of(this.legacyHome)
      case '1': return Country.BELGIUM
      case '2': return Country.UK
      default: return Country.stored(p)
    }
  }

  /** A favourite or a recent channel from when all [c]'s channels were numbered with the first language's or as English. */
  moved(prefix: string, c: Country): boolean {
    if (prefix === '0') return c.speaks(this.legacyHome)
    if (prefix === '2') return c.speaks(Language.ENGLISH) || c === Country.INTERNATIONAL
    return false
  }

  get storedLanguages(): string {
    return this.languages.map((l) => l.name).join(',')
  }

  get storedTv(): string {
    return this.tv.map((t) => t.country.code + (t.sportOnly ? ':sport' : '')).join(',')
  }

  /** These choices with the stored lists ([storedLanguages], [storedTv]) in their place, where there are any. */
  with(languages: string | null, tv: string | null): ContentPrefs {
    const l = languages === null ? [] : distinct(languages.split(',').map((n) => Language.chosen(n)).filter((x): x is Language => x !== null))
    const t: TvCountry[] = []
    for (const part of tv === null ? [] : tv.split(',')) {
      const country = Country.stored(part.split(':')[0] as string)
      if (country !== null && !t.some((x) => x.country === country)) t.push(new TvCountry(country, /:sport$/.test(part)))
    }
    return this.copy({ languages: l.length > 0 ? l : this.languages, tv: t.length > 0 ? t : this.tv })
  }

  /** For someone new: their TV's language and country, with English films and British sport beside them. */
  static start(language: Language, country: Country): ContentPrefs {
    const beside = language === Language.DUTCH ? [Language.FLEMISH] : language === Language.FLEMISH ? [Language.DUTCH] : []
    return new ContentPrefs(
      distinct([language, ...beside, Language.ENGLISH]),
      [new TvCountry(country), ...(country !== Country.UK ? [new TvCountry(Country.UK, true)] : [])],
    )
  }

  /** The settings from before there were lists: one language, with Flemish, English and English TV on or off. */
  static legacy(home: Language, belgian: boolean, english: boolean, englishLive: boolean): ContentPrefs {
    const languages = [home]
    if (home === Language.DUTCH && belgian) languages.push(Language.FLEMISH)
    if (home === Language.FLEMISH) languages.push(Language.DUTCH)
    if (english && home !== Language.ENGLISH) languages.push(Language.ENGLISH)
    const englishTv = [Country.UK, Country.USA, Country.CANADA, Country.AUSTRALIA, Country.IRELAND, Country.NEW_ZEALAND, Country.INTERNATIONAL]
    let own: Country[]
    switch (home) {
      case Language.DUTCH: own = belgian ? [Country.NETHERLANDS, Country.BELGIUM] : [Country.NETHERLANDS]; break
      case Language.FLEMISH: own = [Country.BELGIUM, Country.NETHERLANDS]; break
      case Language.ENGLISH: own = englishTv; break
      case Language.GERMAN: own = [Country.GERMANY, Country.AUSTRIA, Country.SWITZERLAND]; break
      case Language.SPANISH: own = [Country.SPAIN, Country.LATIN_AMERICA, Country.MEXICO]; break
      case Language.PORTUGUESE: own = [Country.PORTUGAL, Country.BRAZIL]; break
      default: {
        const c = Country.of(home)
        own = c === null ? [] : [c]
      }
    }
    const extra = home === Language.ENGLISH ? [] : englishLive ? englishTv.map((c) => new TvCountry(c)) : english ? [new TvCountry(Country.UK, true)] : []
    return new ContentPrefs(languages, [...own.map((c) => new TvCountry(c)), ...extra], home)
  }
}

/**
 * What a provider's group of films or series means for us. [lang] is the step in the viewer's languages;
 * null drops the group. [labelled] tells whether the language came from the group itself; when it did
 * not, the title's own label ("NL: Dune") decides per title.
 */
export class CategoryInfo {
  constructor(
    readonly lang: number | null,
    readonly genres: number,
    readonly services: number,
    readonly flags: number,
    readonly label: string,
    readonly labelled: boolean = true,
    readonly language: Language | null = null,
    /** What the provider did to these copies, in [language]. */
    readonly mark: Mark | null = null,
    /** Its name carries no label of its own, so what its titles say about themselves counts, also when [lang] is null. */
    readonly open: boolean = false,
    /** A list in order, where titles have their place in front ("12. The Matrix"). */
    readonly ranked: boolean = false,
    /** The language of its copies as the provider sorts them, whoever is watching: what Settings counts. */
    readonly spoken: Language | null = null,
    /** A group of copies with several languages in them ("MULTI┃ NETFLIX"). */
    readonly multi: boolean = false,
    /** Never shown and never found. */
    readonly adult: boolean = false,
  ) {}
}

/** What a provider's group of channels means for us; [country] is null when only its channels can tell. */
export class ChannelGroup {
  constructor(
    readonly country: Country | null,
    readonly label: string,
    readonly adult: boolean,
    /** Radio stations of no country in particular: a TV has nothing to show for them, so they are left out. */
    readonly radio: boolean = false,
  ) {}
}

/** At least 30% of the groups say it. */
function mostly(names: readonly string[], says: (name: string) => boolean): boolean {
  return names.length === 0 || names.filter(says).length * 10 >= names.length * 3
}

/**
 * How a provider writes its catalog, measured once per sync before anything is classified. Providers
 * that put a language on most categories get strict filtering (unlabelled = odd extras); providers
 * that hardly label anything get everything kept, because there an unlabelled category is the norm.
 */
export class ProviderProfile {
  constructor(
    readonly labelsLanguages: boolean,
    /** Whether its channels are sorted by country: one that says nothing is then really from nowhere. */
    readonly labelsCountries: boolean = labelsLanguages,
    /** The language of its own catalog, in which "(Sub)" and "(Dub)" are meant; null when it can't be told. */
    readonly base: Language | null = null,
  ) {}

  static readonly LABELLED = new ProviderProfile(true)

  static of(titles: readonly string[], live: readonly string[] = []): ProviderProfile {
    const counts = new Map<Language, number>()
    for (const name of titles) {
      const l = Categories.languageOf(name)
      if (l !== null && l.selectable) counts.set(l.spoken, (counts.get(l.spoken) ?? 0) + 1)
    }
    let base: Language | null = null
    let most = 1 // one group alone says nothing
    counts.forEach((n, l) => {
      if (n > most) {
        most = n
        base = l
      }
    })
    return new ProviderProfile(
      mostly([...titles, ...live], (n) => Categories.languageOf(n) !== null),
      mostly(live.length > 0 ? live : titles, (n) => Country.ofCategory(n) !== null),
      base,
    )
  }
}

/** What a copy is to the viewer: the step in their languages, the language it is watched in (null: not said), and how. */
export class Use {
  constructor(readonly lang: number, readonly language: Language | null, readonly mark: Mark | null) {}
}

/** Never shown, whatever the language. "18+" ends in a sign, so it needs a word character after it. */
const radioWord = new Regex(`${BS}radio${BE}`, true)
const adultWords = new Regex(`(?i)${BS}(?:(?:adults?|xxx|porn\\w*)${BE}|18\\+(?=\\w))`)
const rankedWords = new Regex(`${BS}(imdb|top ?\\d{2,3}|must watch|franchise)${BE}`, true)
const titleCase = new Regex(`${BS}([A-Z])([A-Z]+)${BE}`)
const symbols = new Regex('[\\p{So}\\p{Sk}]')

export const Categories = {
  /** The language a group's name gives, by its label or in words. */
  languageOf(name: string): Language | null {
    return Tags.language(Tags.of(name)) ?? Language.ofWords(Tags.strip(name))
  },

  classify(name: string, prefs: ContentPrefs, profile: ProviderProfile = ProviderProfile.LABELLED): CategoryInfo {
    const body = Tags.strip(name)
    const tagged = Tags.language(Tags.of(name))
    const named = Language.ofWords(body)
    // Another language named inside a labelled group wins: "┃NL┃ TURKS NU TE ZIEN", "┃NL┃ BOLLYWOOD". Not
    // English, and not the viewer's own: "┃EN┃ NEDERLANDS ONDERTITELD" is English.
    const own = tagged === null || (named !== null && named.spoken !== tagged.spoken && named !== Language.ENGLISH && named.spoken !== prefs.home.spoken)
      ? named ?? tagged : tagged
    const adult = adultWords.containsMatchIn(body)
    const open = !adult && tagged === null
    // "2026 Movies (Sub)" on a Persian list: whatever they were made in, they are watched in Persian.
    const mark = open ? Mark.of(name) : null
    const use = adult ? null : Categories.use(own, mark, prefs, profile)
    return new CategoryInfo(
      use ? use.lang : null,
      Genre.mask(body),
      Service.mask(body),
      Flags.of(body),
      pretty(Mark.strip(body)),
      use !== null ? use.language !== null : own !== null,
      (use ? use.language : null) ?? own,
      use ? use.mark : null,
      open,
      rankedWords.containsMatchIn(body),
      adult ? null : open && Mark.of(name) !== null && profile.base !== null ? profile.base : tagged ?? named,
      Tags.of(name) === Tags.MULTI,
      adult,
    )
  },

  /**
   * A copy [made] in a language (null: not said), as it is or with the provider's own subtitles or sound
   * ([mark]). Null when it is of no use to the viewer.
   */
  use(made: Language | null, mark: Mark | null, prefs: ContentPrefs, profile: ProviderProfile): Use | null {
    const base = profile.base
    if (mark !== null && base !== null) {
      const r = prefs.rank(base)
      if (r !== null) return new Use(r, base, mark)
      // Dubbed into a language the viewer does not follow: that is all there is to hear. Its subtitles are in
      // the picture for good: only when the film itself is in a language they do follow.
      if (mark === Mark.DUB || made === null) return null
    }
    if (made === null) return new Use(0, null, null)
    const r = prefs.rank(made)
    return r === null ? null : new Use(r, made, null)
  },

  /** A group of TV channels. */
  live(name: string): ChannelGroup {
    const body = Tags.strip(name)
    const country = Country.ofCategory(name)
    return new ChannelGroup(country, pretty(body), adultWords.containsMatchIn(body), country === null && radioWord.containsMatchIn(body))
  },

  /** Where one channel comes from: its group says it, else its own label, else its brand. */
  countryOf(group: ChannelGroup | null, raw: string, prefs: ContentPrefs, profile: ProviderProfile): Country {
    return (group ? group.country : null) ??
      ChannelLabel.of(raw).country ??
      Country.ofTag(Tags.of(raw)) ??
      // A provider that does not sort by country: what it leaves open is simply its main content.
      (profile.labelsCountries ? null : prefs.country) ??
      Country.ofBrand(`${group ? group.label : ''} ${raw}`) ??
      Country.INTERNATIONAL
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

