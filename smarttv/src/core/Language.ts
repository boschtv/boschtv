import { BE, BS, KEnum, Regex } from './Kt'

export type LanguageName =
  | 'DUTCH' | 'FLEMISH' | 'ENGLISH' | 'GERMAN' | 'FRENCH' | 'SPANISH' | 'ITALIAN' | 'PORTUGUESE' | 'POLISH'
  | 'TURKISH' | 'PERSIAN' | 'KURDISH' | 'ARABIC' | 'TAMIL' | 'TELUGU' | 'MALAYALAM' | 'KANNADA' | 'MARATHI'
  | 'GUJARATI' | 'PUNJABI' | 'BENGALI' | 'URDU' | 'HINDI' | 'GREEK' | 'ALBANIAN' | 'ROMANIAN' | 'UKRAINIAN'
  | 'RUSSIAN' | 'SWEDISH' | 'NORWEGIAN' | 'DANISH' | 'FINNISH' | 'BALKAN' | 'BULGARIAN' | 'MACEDONIAN'
  | 'SLOVENIAN' | 'HUNGARIAN' | 'CZECH' | 'SLOVAK' | 'HEBREW' | 'ARMENIAN' | 'AZERBAIJANI' | 'GEORGIAN' | 'KOREAN'
  | 'JAPANESE' | 'CHINESE' | 'THAI' | 'VIETNAMESE' | 'FILIPINO' | 'INDONESIAN' | 'MALAY' | 'SOMALI' | 'NORDIC'
  | 'EAST_ASIAN' | 'AFRICAN' | 'OTHER'

/** What `java.util.Locale` gives: a lower-case language ("nl") and an upper-case country ("BE", or ""). */
export interface DeviceLocale {
  language: string
  country: string
}

/** The browser's language ("nl-BE"), as a [DeviceLocale]. */
export function defaultLocale(): DeviceLocale {
  const tag = typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US'
  const parts = tag.split(/[-_]/)
  return { language: (parts[0] ?? 'en').toLowerCase(), country: (parts[1] ?? '').toUpperCase() }
}

/**
 * Every content language the app recognises in provider names, by code ("┃DE┃", "FR:", "[PL]") or by
 * word ("German Movies", "Turkse series", "Irani Classic"). The [selectable] ones can be chosen in
 * Settings; the others are only recognised so they can be filtered out.
 *
 * To support a new language: add an entry here (codes as providers write them, words in that language
 * and in Dutch/English), and a line in CoreTest. A name that carries words of two languages gets the
 * first of them in this order. TV channels go by [Country], not by language.
 */
export class Language extends KEnum<LanguageName> {
  static readonly entries: Language[] = []

  private readonly words: Regex

  private constructor(
    name: LanguageName,
    readonly label: string,
    readonly codes: Set<string>,
    words: string,
    readonly selectable: boolean = false,
    /** TMDB locale and watch region for trending lists and descriptions. */
    readonly locale: string = 'en-US',
  ) {
    super(name, Language.entries.length)
    Language.entries.push(this)
    this.words = new Regex(BS + '(' + words + ')' + BE, true)
  }

  static readonly DUTCH = new Language('DUTCH', 'Dutch', new Set(['NL', 'NED', 'NLD', 'HOLLAND', 'DUTCH', 'NL-SUB', 'NL-AUDIO']), 'dutch|nederlands\\w*|netherlands|holland\\w*', true, 'nl-NL')
  static readonly FLEMISH = new Language('FLEMISH', 'Flemish (Belgium)', new Set(['BE', 'VL', 'BEL']), 'vlaams\\w*|flemish|belgi\\w*', true, 'nl-BE')
  static readonly ENGLISH = new Language('ENGLISH', 'English', new Set(['EN', 'UK', 'US', 'USA', 'USS', 'GB', 'CA', 'CA EN', 'AU', 'IE', 'NZ', 'ENG']), 'english|engelse?|british|american|united kingdom|united states', true, 'en-US')
  static readonly GERMAN = new Language('GERMAN', 'German', new Set(['DE', 'GER', 'AT', 'CH', 'DEU']), 'german|germany|deutsch\\w*|duitse?|duitsland', true, 'de-DE')
  static readonly FRENCH = new Language('FRENCH', 'French', new Set(['FR', 'FRA', 'CA FR']), 'french|france|fran[cç]ais\\w*|franse?|frankrijk', true, 'fr-FR')
  static readonly SPANISH = new Language('SPANISH', 'Spanish', new Set(['ES', 'ESP', 'LAT', 'MX']), 'spanish|spain|espa[nñ]\\w*|spaanse?|spanje|latino|latin', true, 'es-ES')
  static readonly ITALIAN = new Language('ITALIAN', 'Italian', new Set(['IT', 'ITA']), 'italian\\w*|italia|italy|italiaanse?|itali[eë]', true, 'it-IT')
  static readonly PORTUGUESE = new Language('PORTUGUESE', 'Portuguese', new Set(['PT', 'BR', 'POR']), 'portug\\w+|brazil\\w*|brasil\\w*', true, 'pt-PT')
  static readonly POLISH = new Language('POLISH', 'Polish', new Set(['PL', 'POL']), 'polish|polski\\w*|poolse?|poland|polska', true, 'pl-PL')
  static readonly TURKISH = new Language('TURKISH', 'Turkish', new Set(['TR', 'TUR']), 'turk\\w*|t[uü]rk[cç]e', true, 'tr-TR')
  static readonly PERSIAN = new Language('PERSIAN', 'Persian (Farsi)', new Set(['IR', 'IRN', 'FA', 'AF', 'AFG']), 'persian|farsi|iran\\w*|irooni|afghan\\w*', true, 'fa-IR')
  static readonly KURDISH = new Language('KURDISH', 'Kurdish', new Set(['KU', 'KURD']), 'kurd\\w*|koerdisch\\w*', true, 'ku-TR')
  static readonly ARABIC = new Language('ARABIC', 'Arabic', new Set(['AR', 'ARA']), 'arab\\w*', true, 'ar-AE')
  static readonly TAMIL = new Language('TAMIL', 'Tamil', new Set(['TAMIL']), 'tamil', true, 'ta-IN')
  static readonly TELUGU = new Language('TELUGU', 'Telugu', new Set(['TELUGU']), 'telugu', true, 'te-IN')
  static readonly MALAYALAM = new Language('MALAYALAM', 'Malayalam', new Set(['MALAYALAM']), 'malayalam', true, 'ml-IN')
  static readonly KANNADA = new Language('KANNADA', 'Kannada', new Set(['KANNADA']), 'kannada', true, 'kn-IN')
  static readonly MARATHI = new Language('MARATHI', 'Marathi', new Set(['MARATHI']), 'marathi', true, 'mr-IN')
  static readonly GUJARATI = new Language('GUJARATI', 'Gujarati', new Set(['GUJARATI']), 'gujarati', true, 'gu-IN')
  static readonly PUNJABI = new Language('PUNJABI', 'Punjabi', new Set(['IN-PB', 'PUNJABI']), 'punjabi', true, 'pa-IN')
  static readonly BENGALI = new Language('BENGALI', 'Bengali', new Set(['BD', 'IN-BD']), 'bengali|bangla\\w*', true, 'bn-BD')
  static readonly URDU = new Language('URDU', 'Urdu', new Set(['PK', 'PAK', 'URDU']), 'urdu|pakistan\\w*', true, 'ur-PK')
  static readonly HINDI = new Language('HINDI', 'Hindi', new Set(['IN', 'HINDI']), 'hindi|indian?|indiase?|bollywood', true, 'hi-IN')
  static readonly GREEK = new Language('GREEK', 'Greek', new Set(['GR', 'GRE']), 'greek|greece|griekse?|griekenland', true, 'el-GR')
  static readonly ALBANIAN = new Language('ALBANIAN', 'Albanian', new Set(['AL', 'ALB']), 'albania\\w*|shqip\\w*|albane\\w*', true, 'sq-AL')
  static readonly ROMANIAN = new Language('ROMANIAN', 'Romanian', new Set(['RO', 'ROM']), 'romania\\w*|rom[aâ]nesc\\w*|roemeense?', true, 'ro-RO')
  static readonly UKRAINIAN = new Language('UKRAINIAN', 'Ukrainian', new Set(['UA', 'UKR']), 'ukrain\\w*|oekra[iï]\\w*', true, 'uk-UA')
  static readonly RUSSIAN = new Language('RUSSIAN', 'Russian', new Set(['RU', 'RUS']), 'russian?|russische?|rusland', true, 'ru-RU')
  static readonly SWEDISH = new Language('SWEDISH', 'Swedish', new Set(['SE', 'SWE']), 'swedish|sweden|svensk\\w*|zweedse?', true, 'sv-SE')
  static readonly NORWEGIAN = new Language('NORWEGIAN', 'Norwegian', new Set(['NO', 'NOR']), 'norwegian|norway|norsk\\w*|noorse?', true, 'nb-NO')
  static readonly DANISH = new Language('DANISH', 'Danish', new Set(['DK', 'DAN']), 'danish|denmark|dansk\\w*|deense?', true, 'da-DK')
  static readonly FINNISH = new Language('FINNISH', 'Finnish', new Set(['FI']), 'finnish|finland|suomi\\w*|finse?', true, 'fi-FI')
  static readonly BALKAN = new Language('BALKAN', 'Serbian, Croatian, Bosnian', new Set(['EXYU', 'EX-YU', 'HR', 'RS', 'BA', 'SRB', 'BIH', 'CRO']), 'balkan\\w*|ex-?yu\\w*|serbian?|croatian?|bosnian?|srpsk\\w*|hrvatsk\\w*|servisch\\w*|kroatisch\\w*', true, 'sr-RS')
  static readonly BULGARIAN = new Language('BULGARIAN', 'Bulgarian', new Set(['BG', 'BUL']), 'bulgarian?|bulgaarse?', true, 'bg-BG')
  static readonly MACEDONIAN = new Language('MACEDONIAN', 'Macedonian', new Set(['MK', 'MKD']), 'macedonian?', true, 'mk-MK')
  static readonly SLOVENIAN = new Language('SLOVENIAN', 'Slovenian', new Set(['SI', 'SLO']), 'slovenian?|slovenij\\w*|sloveense?', true, 'sl-SI')
  static readonly HUNGARIAN = new Language('HUNGARIAN', 'Hungarian', new Set(['HU', 'HUN']), 'hungarian?|hungary|magyar\\w*|hongaarse?', true, 'hu-HU')
  static readonly CZECH = new Language('CZECH', 'Czech', new Set(['CZ', 'CZE']), 'czech\\w*|[cč]esk\\w*|tsjechische?', true, 'cs-CZ')
  static readonly SLOVAK = new Language('SLOVAK', 'Slovak', new Set(['SK', 'SVK']), 'slovak\\w*|slovensk\\w*|slowaakse?', true, 'sk-SK')
  static readonly HEBREW = new Language('HEBREW', 'Hebrew', new Set(['IL', 'ISR', 'HEB']), 'hebrew|israel\\w*|hebreeuwse?', true, 'he-IL')
  static readonly ARMENIAN = new Language('ARMENIAN', 'Armenian', new Set(['ARM']), 'armenian?|armeense?', true, 'hy-AM')
  static readonly AZERBAIJANI = new Language('AZERBAIJANI', 'Azerbaijani', new Set(['AZ', 'AZE']), 'azerbai\\w*|azeri', true, 'az-AZ')
  static readonly GEORGIAN = new Language('GEORGIAN', 'Georgian', new Set(['GEO']), 'georgian', true, 'ka-GE')
  static readonly KOREAN = new Language('KOREAN', 'Korean', new Set(['KR', 'KOR']), 'korea\\w*', true, 'ko-KR')
  static readonly JAPANESE = new Language('JAPANESE', 'Japanese', new Set(['JP', 'JAP', 'JPN']), 'japan\\w*', true, 'ja-JP')
  static readonly CHINESE = new Language('CHINESE', 'Chinese', new Set(['CN', 'CHN', 'HK', 'TW']), 'chinese|chin[ae]\\w*|mandarin|cantonese|taiwan\\w*', true, 'zh-CN')
  static readonly THAI = new Language('THAI', 'Thai', new Set(['TH', 'THA']), 'thai\\w*', true, 'th-TH')
  static readonly VIETNAMESE = new Language('VIETNAMESE', 'Vietnamese', new Set(['VN']), 'vietnam\\w*', true, 'vi-VN')
  static readonly FILIPINO = new Language('FILIPINO', 'Filipino', new Set(['PH']), 'filipin\\w*|philippin\\w*|pinoy|tagalog', true, 'tl-PH')
  static readonly INDONESIAN = new Language('INDONESIAN', 'Indonesian', new Set(['ID', 'IDN']), 'indonesia\\w*', true, 'id-ID')
  static readonly MALAY = new Language('MALAY', 'Malay', new Set(['MY', 'MYS']), 'malay|malaysia\\w*', true, 'ms-MY')
  static readonly SOMALI = new Language('SOMALI', 'Somali', new Set(['SOM']), 'somali\\w*', true, 'so-SO')
  // Recognised only, to keep them out: too broad to be one language.
  static readonly NORDIC = new Language('NORDIC', 'Nordic', new Set(['IS']), 'nordic|scandinavi\\w*')
  static readonly EAST_ASIAN = new Language('EAST_ASIAN', 'East Asian', new Set(['ASIA']), 'asian?|aziatische?')
  static readonly AFRICAN = new Language('AFRICAN', 'African', new Set(['AFR', 'NG', 'ZA']), 'african?|afrikaanse?|nollywood|nigeria\\w*')
  /** A code between explicit tag markers ("┃XY┃") that is no language we know: a foreign one. */
  // Kotlin's `\b\B` can never match; this cannot either.
  static readonly OTHER = new Language('OTHER', 'Other', new Set(), '[^\\s\\S]')

  get region(): string {
    const i = this.locale.indexOf('-')
    return i < 0 ? this.locale : this.locale.slice(i + 1)
  }

  /** "fa", "nl": the language without its country. */
  get iso(): string {
    return this.locale.split('-')[0] as string
  }

  /** What names it in a title's versions ([ofToken]). */
  get token(): string {
    return this === Language.FLEMISH ? 'vl' : this.iso
  }

  /**
   * Where films keep the sound they were made with and get subtitles. A provider's Dutch and English copy of a film
   * then sound the same, while its German one is usually dubbed without saying so.
   */
  get keepsSound(): boolean {
    const l = Language
    return [l.DUTCH, l.FLEMISH, l.ENGLISH, l.SWEDISH, l.NORWEGIAN, l.DANISH, l.FINNISH, l.GREEK, l.ROMANIAN, l.BALKAN, l.SLOVENIAN].indexOf(this) >= 0
  }

  /** What is spoken: Flemish is Dutch, so both make one step in the viewer's order. */
  get spoken(): Language {
    return this === Language.FLEMISH ? Language.DUTCH : this
  }

  // The companion object. Built on first use, because the entries above must all exist by then.
  private static byCodeMap: Map<string, Language> | null = null
  private static get byCode(): Map<string, Language> {
    if (!Language.byCodeMap) {
      const map = new Map<string, Language>()
      for (const l of Language.entries) for (const code of l.codes) map.set(code, l)
      Language.byCodeMap = map
    }
    return Language.byCodeMap
  }

  static get allCodes(): Set<string> {
    return new Set(Language.byCode.keys())
  }

  /** `code in Language.allCodes`, without building a set each time. */
  static isCode(code: string): boolean {
    return Language.byCode.has(code)
  }

  static get choices(): Language[] {
    return Language.entries.filter((l) => l.selectable)
  }

  static ofCode(code: string | null): Language | null {
    return code === null ? null : Language.byCode.get(code.toUpperCase()) ?? null
  }

  /** First language named in words, or null. */
  static ofWords(text: string): Language | null {
    return Language.entries.find((l) => l !== Language.OTHER && l.words.containsMatchIn(text)) ?? null
  }

  static ofToken(token: string): Language | null {
    return Language.choices.find((l) => l.token === token) ?? null
  }

  static named(name: string | null): Language {
    return Language.chosen(name) ?? Language.DUTCH
  }

  /** A stored choice, or null when it is none (any more). */
  static chosen(name: string | null): Language | null {
    return Language.entries.find((l) => l.name === name && l.selectable) ?? null
  }

  /** The TV's own language, as a starting point for new installs (Dutch on a Belgian TV is Flemish). */
  static ofDevice(locale: DeviceLocale = defaultLocale()): Language {
    switch (locale.language) {
      case 'nl': return locale.country === 'BE' ? Language.FLEMISH : Language.DUTCH
      case 'no':
      case 'nn': return Language.NORWEGIAN
      case 'hr':
      case 'bs': return Language.BALKAN
      case 'iw': return Language.HEBREW
      case 'in': return Language.INDONESIAN
      case 'fil': return Language.FILIPINO
      case 'ckb': return Language.KURDISH
      default: return Language.choices.find((l) => l.iso === locale.language) ?? Language.ENGLISH
    }
  }
}
