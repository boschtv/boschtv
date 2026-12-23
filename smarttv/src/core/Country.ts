import { BE, BS, KEnum, Regex, trim } from './Kt'
import { DeviceLocale, Language, defaultLocale } from './Language'
import { Tags } from './Text'

export type CountryName =
  | 'NETHERLANDS' | 'BELGIUM' | 'UK' | 'IRELAND' | 'USA' | 'CANADA' | 'AUSTRALIA' | 'NEW_ZEALAND' | 'GERMANY'
  | 'AUSTRIA' | 'SWITZERLAND' | 'FRANCE' | 'SPAIN' | 'ITALY' | 'PORTUGAL' | 'BRAZIL' | 'MEXICO' | 'ARGENTINA'
  | 'CHILE' | 'COLOMBIA' | 'PERU' | 'ECUADOR' | 'BOLIVIA' | 'URUGUAY' | 'VENEZUELA' | 'LATIN_AMERICA' | 'CARIBBEAN'
  | 'POLAND' | 'TURKEY' | 'GREECE' | 'CYPRUS' | 'ALBANIA' | 'ROMANIA' | 'BULGARIA' | 'HUNGARY' | 'CZECHIA'
  | 'SLOVAKIA' | 'SLOVENIA' | 'CROATIA' | 'SERBIA' | 'BOSNIA' | 'MACEDONIA' | 'MONTENEGRO' | 'BALKANS' | 'RUSSIA'
  | 'UKRAINE' | 'LITHUANIA' | 'LATVIA' | 'ESTONIA' | 'SWEDEN' | 'NORWAY' | 'DENMARK' | 'FINLAND' | 'ICELAND'
  | 'IRAN' | 'AFGHANISTAN' | 'TAJIKISTAN' | 'KURDISTAN' | 'ARAB_WORLD' | 'EMIRATES' | 'SAUDI_ARABIA' | 'QATAR'
  | 'KUWAIT' | 'BAHRAIN' | 'OMAN' | 'YEMEN' | 'IRAQ' | 'SYRIA' | 'LEBANON' | 'JORDAN' | 'PALESTINE' | 'EGYPT'
  | 'LIBYA' | 'TUNISIA' | 'ALGERIA' | 'MOROCCO' | 'SUDAN' | 'SOMALIA' | 'ISRAEL' | 'ARMENIA' | 'AZERBAIJAN'
  | 'GEORGIA' | 'KAZAKHSTAN' | 'UZBEKISTAN' | 'INDIA' | 'PAKISTAN' | 'BANGLADESH' | 'SRI_LANKA' | 'CHINA'
  | 'HONG_KONG' | 'TAIWAN' | 'JAPAN' | 'KOREA' | 'THAILAND' | 'VIETNAM' | 'PHILIPPINES' | 'INDONESIA' | 'MALAYSIA'
  | 'SINGAPORE' | 'ASIA' | 'SOUTH_AFRICA' | 'NIGERIA' | 'KENYA' | 'GHANA' | 'ETHIOPIA' | 'AFRICA' | 'INTERNATIONAL'

/**
 * Where a TV channel comes from. Providers sort their channels by country ("┃NL┃ SPORT", "Iran | GEM",
 * "Dz| Canal Algérie"), so that is what a viewer chooses for live TV; films and series go by [Language].
 *
 * A few entries are no country but a group providers use for channels without one of their own: the
 * Arab world, Africa, Latin America. [INTERNATIONAL] is a channel nothing says anything about.
 *
 * To support a new country: add an entry here and a line in CountryTest.
 */
export class Country extends KEnum<CountryName> {
  static readonly entries: Country[] = []

  readonly codes: string[]
  private readonly words: Regex

  private constructor(
    name: CountryName,
    /** The ISO code, which names the country in the viewer's own language; null for a group of countries. */
    readonly iso: string | null,
    /** English name, for the groups and for a TV that cannot name countries itself. */
    readonly label: string,
    /** How providers write it as a label, in capitals. */
    codes: string,
    words: string,
    readonly language: Language,
    /** Other languages at home here: a category that names one of them is still this country's. */
    readonly others: readonly Language[] = [],
    /** The free TV guide for this country (data/ExtraGuide), when there is one. */
    readonly guide: string | null = null,
  ) {
    super(name, Country.entries.length)
    Country.entries.push(this)
    this.codes = codes.split(' ')
    this.words = new Regex(BS + '(?:' + words + ')(?![\\p{L}\\p{N}])', true)
  }

  static readonly NETHERLANDS = new Country('NETHERLANDS', 'NL', 'Netherlands', 'NL NED NLD HOLLAND DUTCH NL-SUB NL-AUDIO', 'dutch|nederland\\w*|netherlands|holland\\w*', Language.DUTCH, [], 'NL1')
  static readonly BELGIUM = new Country('BELGIUM', 'BE', 'Belgium', 'BE VL BEL', 'belgi\\w*|vlaams\\w*|vlaanderen|flemish', Language.FLEMISH, [], 'BE2')
  static readonly UK = new Country('UK', 'GB', 'United Kingdom', 'UK GB EN ENG', 'uk|united kingdom|british|britain|england|english|engelse?', Language.ENGLISH, [], 'UK1')
  static readonly IRELAND = new Country('IRELAND', 'IE', 'Ireland', 'IE IRL', 'ireland|irish|ierland', Language.ENGLISH, [], 'IE1')
  static readonly USA = new Country('USA', 'US', 'United States', 'US USA USS', 'usa|united states|americ?an?', Language.ENGLISH, [Language.SPANISH], 'US2')
  static readonly CANADA = new Country('CANADA', 'CA', 'Canada', 'CA CAN', 'canad\\w*', Language.ENGLISH, [Language.FRENCH], 'CA2')
  static readonly AUSTRALIA = new Country('AUSTRALIA', 'AU', 'Australia', 'AU AUS', 'australia\\w*', Language.ENGLISH, [], 'AU1')
  static readonly NEW_ZEALAND = new Country('NEW_ZEALAND', 'NZ', 'New Zealand', 'NZ', 'new zealand', Language.ENGLISH, [], 'NZ1')
  static readonly GERMANY = new Country('GERMANY', 'DE', 'Germany', 'DE GER DEU', 'german\\w*|deutsch\\w*|duitse?|duitsland|alemania', Language.GERMAN, [], 'DE1')
  static readonly AUSTRIA = new Country('AUSTRIA', 'AT', 'Austria', 'AT AUT', 'austria\\w*|[oö]sterreich\\w*|oostenrijk\\w*', Language.GERMAN, [], 'AT1')
  static readonly SWITZERLAND = new Country('SWITZERLAND', 'CH', 'Switzerland', 'CH SW SUI', 'switzerland|swiss|schweiz\\w*|suisse|zwitser\\w*', Language.GERMAN, [Language.FRENCH, Language.ITALIAN], 'CH1')
  static readonly FRANCE = new Country('FRANCE', 'FR', 'France', 'FR FRA', 'french|france|fran[cç]ais\\w*|franse?|frankrijk', Language.FRENCH, [], 'FR1')
  static readonly SPAIN = new Country('SPAIN', 'ES', 'Spain', 'ES ESP', 'spain|spanish|espa[nñ]\\w*|spaanse?|spanje', Language.SPANISH, [], 'ES1')
  static readonly ITALY = new Country('ITALY', 'IT', 'Italy', 'IT ITA', 'ital(?:y|ia\\w*|i[eë])', Language.ITALIAN, [], 'IT1')
  static readonly PORTUGAL = new Country('PORTUGAL', 'PT', 'Portugal', 'PT POR', 'portug\\w+', Language.PORTUGUESE, [], 'PT1')
  static readonly BRAZIL = new Country('BRAZIL', 'BR', 'Brazil', 'BR BRA', 'bra[zs]il\\w*|brazili[eë]', Language.PORTUGUESE, [], 'BR1')
  static readonly MEXICO = new Country('MEXICO', 'MX', 'Mexico', 'MX MEX', 'm[eé]xic\\w*', Language.SPANISH, [], 'MX1')
  static readonly ARGENTINA = new Country('ARGENTINA', 'AR', 'Argentina', 'ARG', 'argentin\\w*', Language.SPANISH, [], 'AR1')
  static readonly CHILE = new Country('CHILE', 'CL', 'Chile', 'CL CHI CHL', 'chile\\w*', Language.SPANISH, [], 'CL1')
  static readonly COLOMBIA = new Country('COLOMBIA', 'CO', 'Colombia', 'COL', 'colombia\\w*', Language.SPANISH, [], 'CO1')
  static readonly PERU = new Country('PERU', 'PE', 'Peru', 'PE', 'per[uú]|peruvian', Language.SPANISH, [], 'PE1')
  static readonly ECUADOR = new Country('ECUADOR', 'EC', 'Ecuador', 'EC ECU', 'ecuador\\w*', Language.SPANISH, [], 'EC1')
  static readonly BOLIVIA = new Country('BOLIVIA', 'BO', 'Bolivia', 'BOL', 'bolivia\\w*', Language.SPANISH)
  static readonly URUGUAY = new Country('URUGUAY', 'UY', 'Uruguay', 'UY URU', 'uruguay\\w*', Language.SPANISH, [], 'UY1')
  static readonly VENEZUELA = new Country('VENEZUELA', 'VE', 'Venezuela', 'VE VEN', 'venezuela\\w*', Language.SPANISH)
  static readonly LATIN_AMERICA = new Country('LATIN_AMERICA', null, 'Latin America', 'LAT LATAM LATIN', 'latin america|am[eé]rica latina|latino\\w*|latin', Language.SPANISH)
  static readonly CARIBBEAN = new Country('CARIBBEAN', null, 'Caribbean', 'CAR CARIB', 'caribb?ean|caribisch\\w*|caraib\\w*|suriname|jamaica\\w*|curacao|antillen', Language.ENGLISH)
  static readonly POLAND = new Country('POLAND', 'PL', 'Poland', 'PL POL', 'polish|poland|polska|polski\\w*|poolse?|polen', Language.POLISH, [], 'PL1')
  static readonly TURKEY = new Country('TURKEY', 'TR', 'Turkey', 'TR TUR', 'turk\\w*|t[uü]rk\\w*', Language.TURKISH, [], 'TR3')
  static readonly GREECE = new Country('GREECE', 'GR', 'Greece', 'GR GRE', 'greek|greece|griekse?|griekenland|hellas', Language.GREEK, [], 'GR1')
  static readonly CYPRUS = new Country('CYPRUS', 'CY', 'Cyprus', 'CY CYP', 'cyprus|cypriot', Language.GREEK, [], 'CY1')
  static readonly ALBANIA = new Country('ALBANIA', 'AL', 'Albania', 'AL ALB', 'albania\\w*|shqip\\w*|albane\\w*|kosov\\w*', Language.ALBANIAN, [], 'AL1')
  static readonly ROMANIA = new Country('ROMANIA', 'RO', 'Romania', 'RO ROM ROU', 'romania\\w*|rom[aâ]nesc\\w*|roemeni[eë]|roemeense?', Language.ROMANIAN, [], 'RO1')
  static readonly BULGARIA = new Country('BULGARIA', 'BG', 'Bulgaria', 'BG BU BUL', 'bulgaria\\w*|bulgarije|bulgaarse?', Language.BULGARIAN, [], 'BG1')
  static readonly HUNGARY = new Country('HUNGARY', 'HU', 'Hungary', 'HU HUN', 'hungar\\w*|magyar\\w*|hongarije|hongaarse?', Language.HUNGARIAN, [], 'HU1')
  static readonly CZECHIA = new Country('CZECHIA', 'CZ', 'Czechia', 'CZ CZE', 'czech\\w*|[cč]esk\\w*|tsjechi\\w*', Language.CZECH, [Language.SLOVAK], 'CZ1')
  static readonly SLOVAKIA = new Country('SLOVAKIA', 'SK', 'Slovakia', 'SK SVK', 'slova[ck]\\w*|slovensk\\w*|slowakije', Language.SLOVAK, [], 'SK1')
  static readonly SLOVENIA = new Country('SLOVENIA', 'SI', 'Slovenia', 'SI SLO', 'sloveni\\w*', Language.SLOVENIAN)
  static readonly CROATIA = new Country('CROATIA', 'HR', 'Croatia', 'HR CRO', 'croati\\w*|hrvatsk\\w*|kroati\\w*', Language.BALKAN, [], 'HR1')
  static readonly SERBIA = new Country('SERBIA', 'RS', 'Serbia', 'RS SRB SER', 'serbi\\w*|srbij\\w*|srpsk\\w*|servi[eë]', Language.BALKAN, [], 'RS1')
  static readonly BOSNIA = new Country('BOSNIA', 'BA', 'Bosnia and Herzegovina', 'BA BIH BOS', 'bosni\\w*', Language.BALKAN, [], 'BA1')
  static readonly MACEDONIA = new Country('MACEDONIA', 'MK', 'North Macedonia', 'MK MKD', 'macedoni\\w*', Language.MACEDONIAN)
  static readonly MONTENEGRO = new Country('MONTENEGRO', 'ME', 'Montenegro', 'MNE', 'montenegr\\w*|crna gora', Language.BALKAN)
  static readonly BALKANS = new Country('BALKANS', null, 'Balkans', 'EXYU EX-YU YU', 'balkan\\w*|ex-?yu\\w*|yugoslavi\\w*', Language.BALKAN)
  static readonly RUSSIA = new Country('RUSSIA', 'RU', 'Russia', 'RU RUS', 'russia\\w*|russische?|rusland', Language.RUSSIAN)
  static readonly UKRAINE = new Country('UKRAINE', 'UA', 'Ukraine', 'UA UKR', 'ukrain\\w*|oekra[iï]\\w*', Language.UKRAINIAN, [Language.RUSSIAN], 'UA1')
  static readonly LITHUANIA = new Country('LITHUANIA', 'LT', 'Lithuania', 'LT LTU', 'lithuania\\w*|lietuv\\w*|litouw\\w*', Language.OTHER, [], 'LT1')
  static readonly LATVIA = new Country('LATVIA', 'LV', 'Latvia', 'LV LVA', 'latvia\\w*|letland', Language.OTHER, [], 'LV1')
  static readonly ESTONIA = new Country('ESTONIA', 'EE', 'Estonia', 'EE EST', 'estonia\\w*|estland', Language.OTHER)
  static readonly SWEDEN = new Country('SWEDEN', 'SE', 'Sweden', 'SE SWE', 'swed\\w*|sverige|svensk\\w*|zweden|zweedse?', Language.SWEDISH, [], 'SE1')
  static readonly NORWAY = new Country('NORWAY', 'NO', 'Norway', 'NO NOR', 'norw\\w*|norge|norsk\\w*|noorwegen|noorse?', Language.NORWEGIAN, [], 'NO1')
  static readonly DENMARK = new Country('DENMARK', 'DK', 'Denmark', 'DK DAN DNK', 'denmark|danish|danmark|dansk\\w*|denemarken|deense?', Language.DANISH, [], 'DK1')
  static readonly FINLAND = new Country('FINLAND', 'FI', 'Finland', 'FI FIN', 'fin(?:land|nish)|suomi\\w*|finse?', Language.FINNISH, [], 'FI1')
  static readonly ICELAND = new Country('ICELAND', 'IS', 'Iceland', 'ISL', 'iceland\\w*|ijsland\\w*', Language.OTHER)
  static readonly IRAN = new Country('IRAN', 'IR', 'Iran', 'IR IRN IRAN FA', 'iran\\w*|persian?|farsi', Language.PERSIAN)
  static readonly AFGHANISTAN = new Country('AFGHANISTAN', 'AF', 'Afghanistan', 'AFG', 'afghan\\w*|afgan\\w*', Language.PERSIAN)
  static readonly TAJIKISTAN = new Country('TAJIKISTAN', 'TJ', 'Tajikistan', 'TJ TJK', 'tajik\\w*', Language.PERSIAN)
  static readonly KURDISTAN = new Country('KURDISTAN', null, 'Kurdish channels', 'KU KURD KRD', 'kurd\\w*|koerdisch\\w*', Language.KURDISH)
  static readonly ARAB_WORLD = new Country('ARAB_WORLD', null, 'Arab world', 'AR ARA ARAB', 'arab\\w*', Language.ARABIC)
  static readonly EMIRATES = new Country('EMIRATES', 'AE', 'United Arab Emirates', 'AE UAE', 'united arab emirates|uae|emirates|emirati|abu dhabi|dubai', Language.ARABIC, [], 'AE1')
  static readonly SAUDI_ARABIA = new Country('SAUDI_ARABIA', 'SA', 'Saudi Arabia', 'SA KSA SAU', 'saudi\\w*', Language.ARABIC, [], 'SA2')
  static readonly QATAR = new Country('QATAR', 'QA', 'Qatar', 'QA QAT', 'qatar\\w*', Language.ARABIC)
  static readonly KUWAIT = new Country('KUWAIT', 'KW', 'Kuwait', 'KW KWT KUW', 'kuwait\\w*', Language.ARABIC)
  static readonly BAHRAIN = new Country('BAHRAIN', 'BH', 'Bahrain', 'BH BHR', 'bahrain\\w*', Language.ARABIC)
  static readonly OMAN = new Country('OMAN', 'OM', 'Oman', 'OM OMN', 'omani?', Language.ARABIC)
  static readonly YEMEN = new Country('YEMEN', 'YE', 'Yemen', 'YE YEM', 'yem[ae]n\\w*', Language.ARABIC)
  static readonly IRAQ = new Country('IRAQ', 'IQ', 'Iraq', 'IQ IRQ', 'iraq\\w*|irak\\w*', Language.ARABIC, [Language.KURDISH])
  static readonly SYRIA = new Country('SYRIA', 'SY', 'Syria', 'SY SYR', 'syria\\w*|syri[eë]', Language.ARABIC)
  static readonly LEBANON = new Country('LEBANON', 'LB', 'Lebanon', 'LB LBN LEB', 'leban\\w*|libanon|liban', Language.ARABIC)
  static readonly JORDAN = new Country('JORDAN', 'JO', 'Jordan', 'JO JOR', 'jordan(?:ia\\w*)?', Language.ARABIC)
  static readonly PALESTINE = new Country('PALESTINE', 'PS', 'Palestine', 'PS PSE PAL', 'palestin\\w*', Language.ARABIC)
  static readonly EGYPT = new Country('EGYPT', 'EG', 'Egypt', 'EG EGY', 'egypt\\w*|egypte', Language.ARABIC)
  static readonly LIBYA = new Country('LIBYA', 'LY', 'Libya', 'LY LBY', 'li[bv]ya\\w*|libi[eë]', Language.ARABIC)
  static readonly TUNISIA = new Country('TUNISIA', 'TN', 'Tunisia', 'TN TUN', 'tunis\\w*|tunesi\\w*', Language.ARABIC, [Language.FRENCH])
  static readonly ALGERIA = new Country('ALGERIA', 'DZ', 'Algeria', 'DZ ALG DZA', 'algeri\\w*|alg[eé]rie\\w*|algerije', Language.ARABIC, [Language.FRENCH])
  static readonly MOROCCO = new Country('MOROCCO', 'MA', 'Morocco', 'MA MAR MOR', 'moroc\\w*|maroc\\w*|marok\\w*', Language.ARABIC, [Language.FRENCH])
  // Not "SD": on a channel that is its picture quality.
  static readonly SUDAN = new Country('SUDAN', 'SD', 'Sudan', 'SDN SUD', 'sudan\\w*|soedan\\w*', Language.ARABIC)
  static readonly SOMALIA = new Country('SOMALIA', 'SO', 'Somalia', 'SO SOM', 'somali\\w*', Language.SOMALI)
  static readonly ISRAEL = new Country('ISRAEL', 'IL', 'Israel', 'IL ISR IS HEB', 'israel\\w*|hebrew', Language.HEBREW, [], 'IL1')
  static readonly ARMENIA = new Country('ARMENIA', 'AM', 'Armenia', 'AM ARM', 'armeni\\w*|armeense?', Language.ARMENIAN)
  static readonly AZERBAIJAN = new Country('AZERBAIJAN', 'AZ', 'Azerbaijan', 'AZ AZE', 'azerb\\w*|azeri', Language.AZERBAIJANI)
  static readonly GEORGIA = new Country('GEORGIA', 'GE', 'Georgia', 'GE GEO', 'georgian?', Language.GEORGIAN)
  static readonly KAZAKHSTAN = new Country('KAZAKHSTAN', 'KZ', 'Kazakhstan', 'KZ KAZ', 'ka[sz]akh\\w*', Language.OTHER, [Language.RUSSIAN], 'KZ1')
  static readonly UZBEKISTAN = new Country('UZBEKISTAN', 'UZ', 'Uzbekistan', 'UZ UZB', 'uzbek\\w*', Language.OTHER)
  static readonly INDIA = new Country('INDIA', 'IN', 'India', 'IN IND HINDI TAMIL TELUGU MALAYALAM KANNADA MARATHI GUJARATI PUNJABI', 'indian?|indiase?|hindi|bollywood|tamil|telugu|malayalam|kannada|marathi|gujarati|punjabi', Language.HINDI, [Language.TAMIL, Language.TELUGU, Language.MALAYALAM, Language.KANNADA, Language.MARATHI, Language.GUJARATI, Language.PUNJABI, Language.BENGALI, Language.ENGLISH], 'IN1')
  static readonly PAKISTAN = new Country('PAKISTAN', 'PK', 'Pakistan', 'PK PAK URDU', 'pakistan\\w*|urdu', Language.URDU)
  static readonly BANGLADESH = new Country('BANGLADESH', 'BD', 'Bangladesh', 'BD BAN', 'bangla\\w*|bengali', Language.BENGALI)
  static readonly SRI_LANKA = new Country('SRI_LANKA', 'LK', 'Sri Lanka', 'LK SRI', 'sri ?lanka\\w*', Language.OTHER, [Language.TAMIL])
  static readonly CHINA = new Country('CHINA', 'CN', 'China', 'CN CHN', 'china|chine(?:se|es)', Language.CHINESE)
  static readonly HONG_KONG = new Country('HONG_KONG', 'HK', 'Hong Kong', 'HK HKG', 'hong ?kong', Language.CHINESE, [], 'HK1')
  static readonly TAIWAN = new Country('TAIWAN', 'TW', 'Taiwan', 'TW TWN', 'taiwan\\w*', Language.CHINESE)
  static readonly JAPAN = new Country('JAPAN', 'JP', 'Japan', 'JP JAP JPN', 'japan\\w*', Language.JAPANESE, [], 'JP1')
  static readonly KOREA = new Country('KOREA', 'KR', 'South Korea', 'KR KOR', 'korea\\w*', Language.KOREAN, [], 'KR1')
  static readonly THAILAND = new Country('THAILAND', 'TH', 'Thailand', 'TH THA', 'thai\\w*', Language.THAI)
  static readonly VIETNAM = new Country('VIETNAM', 'VN', 'Vietnam', 'VN VNM', 'viet ?nam\\w*', Language.VIETNAMESE, [], 'VN1')
  static readonly PHILIPPINES = new Country('PHILIPPINES', 'PH', 'Philippines', 'PH PHL', 'filipin\\w*|philip\\w*|pinoy', Language.FILIPINO, [], 'PH2')
  static readonly INDONESIA = new Country('INDONESIA', 'ID', 'Indonesia', 'ID IDN', 'indones\\w*', Language.INDONESIAN, [], 'ID1')
  static readonly MALAYSIA = new Country('MALAYSIA', 'MY', 'Malaysia', 'MY MYS', 'malays\\w*', Language.MALAY, [], 'MY1')
  static readonly SINGAPORE = new Country('SINGAPORE', 'SG', 'Singapore', 'SG SGP', 'singapor\\w*', Language.ENGLISH, [], 'SG1')
  static readonly ASIA = new Country('ASIA', null, 'Asia', 'ASIA', 'asian?|aziatische?', Language.EAST_ASIAN)
  static readonly SOUTH_AFRICA = new Country('SOUTH_AFRICA', 'ZA', 'South Africa', 'ZA', 'south african?|zuid-?afrika\\w*', Language.ENGLISH, [], 'ZA1')
  static readonly NIGERIA = new Country('NIGERIA', 'NG', 'Nigeria', 'NG NGA', 'nigeria\\w*|nollywood', Language.AFRICAN, [], 'NG1')
  static readonly KENYA = new Country('KENYA', 'KE', 'Kenya', 'KE KEN', 'kenya\\w*', Language.AFRICAN, [], 'KE1')
  static readonly GHANA = new Country('GHANA', 'GH', 'Ghana', 'GH GHA', 'ghana\\w*', Language.AFRICAN)
  static readonly ETHIOPIA = new Country('ETHIOPIA', 'ET', 'Ethiopia', 'ETH', 'ethiopia\\w*|ethiopi[eë]', Language.AFRICAN)
  // "AF" is Afghanistan's own code, but on channels it is what providers write for Africa ("Af | DSTV: …").
  static readonly AFRICA = new Country('AFRICA', null, 'Africa', 'AF AFR AFRICA DSTV', 'african?|afrika\\w*|afrique|dstv', Language.AFRICAN)
  /** A channel whose country nothing gives away: "HBO Live", "4K Channels". */
  static readonly INTERNATIONAL = new Country('INTERNATIONAL', null, 'International', 'INT INTL', 'international', Language.OTHER)

  /** Short and lasting: what is stored, and the start of a channel's family ("IR/gem tv"). */
  get code(): string {
    return this === Country.UK ? 'UK' : this.iso ?? this.name
  }

  /** Whether [l] is at home here: "┃CA┃ FRENCH" is Canada, "┃NL┃ TURKS" is not the Netherlands. */
  speaks(l: Language): boolean {
    return l.spoken === this.language.spoken || this.others.indexOf(l) >= 0
  }

  // The companion object. Built on first use, because the entries above must all exist by then.
  private static byCodeMap: Map<string, Country> | null = null
  private static byKeyMap: Map<string, Country> | null = null

  static ofCode(code: string): Country | null {
    if (!Country.byCodeMap) {
      const map = new Map<string, Country>()
      for (const c of Country.entries) for (const k of c.codes) map.set(k, c)
      Country.byCodeMap = map
    }
    return Country.byCodeMap.get(trim(code).toUpperCase()) ?? null
  }

  /** By [Country.code], as stored in the settings. */
  static stored(code: string): Country | null {
    if (!Country.byKeyMap) {
      const map = new Map<string, Country>()
      for (const c of Country.entries) map.set(c.code, c)
      Country.byKeyMap = map
    }
    return Country.byKeyMap.get(code) ?? null
  }

  /** The country named first in a text, and the longer name when two start there ("Latin America"). */
  static ofWords(text: string): Country | null {
    return Country.naming(text)?.country ?? null
  }

  /** The same, with where its name ends in the text. */
  private static naming(text: string): { country: Country; last: number } | null {
    let best: Country | null = null
    let start = 0
    let last = 0
    for (const c of Country.entries) {
      const m = c.words.find(text)
      if (m === null) continue
      if (best === null || m.start < start || (m.start === start && m.last > last)) {
        best = c
        start = m.start
        last = m.last
      }
    }
    return best === null ? null : { country: best, last }
  }

  /** The country a language comes from first. */
  static of(l: Language): Country | null {
    return Country.entries.find((c) => c.language === l) ?? Country.entries.find((c) => c.others.indexOf(l) >= 0) ?? null
  }

  /** The TV's own country, else the one its language comes from. */
  static ofDevice(locale: DeviceLocale = defaultLocale()): Country {
    return Country.entries.find((c) => c.iso !== null && c.iso === locale.country) ?? Country.of(Language.ofDevice(locale)) ?? Country.UK
  }

  /** The country a label stands for, however it is written: "IR", "FR-4K", "PAKISTAN"; null for "PPV". */
  static ofTag(tag: string | null): Country | null {
    if (tag === null) return null
    const language = Tags.language(tag)
    if (language === null) return Country.ofCode(tag)
    return Country.ofCode(tag) ?? Country.ofCode((tag.split('-')[0] as string).split(' ')[0] as string) ?? Country.ofWords(tag) ??
      Country.of(language) ?? Country.INTERNATIONAL
  }

  /**
   * The country of a group of channels, or null when its name does not say. Its label counts first,
   * but a country named behind it wins when they do not speak the same: "┃NL┃ TURKS NU TE ZIEN" and
   * "UK India" are Turkish and Indian channels, "┃NL┃ ENGLISH PREMIER LEAGUE" and
   * "NL┃ KIJK SAUDI PRO LEAGUE" stay Dutch.
   */
  static ofCategory(name: string): Country | null {
    const stripped = Tags.strip(name)
    const label = ChannelLabel.of(stripped)
    const home = Country.ofTag(Tags.of(name)) ?? label.country
    const text = label.country !== null ? label.rest : stripped
    const found = Country.naming(text)
    if (found === null) return home
    const named = found.country
    if (home === null) return named
    if (named === Country.INTERNATIONAL || named.language === Language.ENGLISH || home.speaks(named.language)) return home
    return competition.containsMatchIn(text.slice(found.last + 1)) ? home : named
  }

  /** The country only its channels' names give away: "beIN Sports 1", "MBC Drama". */
  static ofBrand(name: string): Country | null {
    return arabBrands.containsMatchIn(name) ? Country.ARAB_WORLD : null
  }
}

/** What follows a country that only names a competition: "Saudi PRO LEAGUE", "Spanish LA LIGA". */
const competition = new Regex('^[^A-Za-z0-9]*(?:[A-Za-z0-9]+[^A-Za-z0-9]+){0,2}?(?:league|liga|ligue|lig|cup|championship|premiership|bundesliga|eredivisie|serie [ab])(?![A-Za-z0-9])', true)

/** The first look at a name whose category says nothing: channels only the Arab world has. */
const arabBrands = new Regex(`${BS}(?:bein|osn|mbc|rotana|alwan|shahid|wayyak|thmanyah|starzplay|al ?jazeera)${BE}`, true)

const part = new Regex('^\\s*([^\\s:|┃][^:|┃]{0,12}?)\\s*([:|┃])\\s*(?=\\S)')
const topics = new Set([
  'SPORT', 'SPORTS', 'SPT', 'SPT-VIP', 'VIP', 'KIDS', 'MUSIC', 'NEWS', 'MOVIES', 'CINEMA', 'QURAN', 'ISLAM', 'ISLAMIC', 'CHRIST', 'CHRISTIAN',
  'DSTV', '24/7', 'PPV',
])

/**
 * The label in front of a channel's own name, in the many ways providers write it: "Nl: NPO 1",
 * "Dz| Canal Algérie", "Af | DSTV: Novela", "Sport | Ar: beIN 1", "Spt-VIP | UK: Sky". Only taken for
 * one when every part of it is a country code or a word like "Sport", so "Cops: Reloaded" stays whole.
 */
export class ChannelLabel {
  constructor(readonly country: Country | null, readonly rest: string) {}

  static of(name: string): ChannelLabel {
    let rest = name
    let country: Country | null = null
    // How far the label surely goes: up to its last country, or its last word before a colon.
    let sure = name
    for (;;) {
      const m = part.find(rest)
      if (m === null) break
      const code = (m.groupValues[1] as string).toUpperCase()
      const here = Country.ofCode(code) ?? (code.indexOf('-') >= 0 ? Country.ofCode(code.split('-')[0] as string) : null)
      if (here === null && !topics.has(code)) break
      rest = rest.substring(m.last + 1)
      if (here !== null) country = here
      if (here !== null || m.groupValues[2] === ':') sure = rest
    }
    return new ChannelLabel(country, sure)
  }
}
