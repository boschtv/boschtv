import { BE, BS, KEnum, Regex } from './Kt'

export type LanguageName =
  | 'DUTCH' | 'FLEMISH' | 'ENGLISH' | 'GERMAN' | 'FRENCH' | 'SPANISH' | 'ITALIAN' | 'PORTUGUESE' | 'POLISH' | 'TURKISH'
  | 'ARABIC' | 'GREEK' | 'ALBANIAN' | 'ROMANIAN' | 'RUSSIAN' | 'NORDIC' | 'BALKAN' | 'CENTRAL_EU' | 'SOUTH_ASIAN'
  | 'PERSIAN' | 'EAST_ASIAN' | 'AFRICAN' | 'OTHER'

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
 * word ("German Movies", "Turkse series", "Bollywood"). The [selectable] ones can be chosen as home
 * language in Settings; the others are only recognised so they can be filtered out.
 *
 * To support a new language: add an entry here (codes as providers write them, words in that language
 * and in Dutch/English), and a line in CoreTest. Nothing else in the app needs to change.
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
  static readonly GERMAN = new Language('GERMAN', 'German', new Set(['DE', 'GER', 'AT', 'CH', 'DEU']), 'german|deutsch\\w*|duitse?', true, 'de-DE')
  static readonly FRENCH = new Language('FRENCH', 'French', new Set(['FR', 'FRA', 'CA FR']), 'french|fran[cç]ais\\w*|franse?', true, 'fr-FR')
  static readonly SPANISH = new Language('SPANISH', 'Spanish', new Set(['ES', 'ESP', 'LAT', 'MX']), 'spanish|espa[nñ]ol\\w*|spaanse?|latino', true, 'es-ES')
  static readonly ITALIAN = new Language('ITALIAN', 'Italian', new Set(['IT', 'ITA']), 'italian\\w*|italiano|italiaanse?', true, 'it-IT')
  static readonly PORTUGUESE = new Language('PORTUGUESE', 'Portuguese', new Set(['PT', 'BR', 'POR']), 'portugu\\w+|brazil\\w*|brasil\\w*', true, 'pt-PT')
  static readonly POLISH = new Language('POLISH', 'Polish', new Set(['PL', 'POL']), 'polish|polski|poolse?', true, 'pl-PL')
  static readonly TURKISH = new Language('TURKISH', 'Turkish', new Set(['TR', 'TUR']), 'turk\\w*|t[uü]rk[cç]e', true, 'tr-TR')
  static readonly ARABIC = new Language('ARABIC', 'Arabic', new Set(['AR', 'ARA']), 'arab\\w*', true, 'ar-AE')
  // Recognised only, to keep them out.
  static readonly GREEK = new Language('GREEK', 'Greek', new Set(['GR', 'GRE']), 'greek|griekse?')
  static readonly ALBANIAN = new Language('ALBANIAN', 'Albanian', new Set(['AL', 'ALB']), 'albanian|shqip')
  static readonly ROMANIAN = new Language('ROMANIAN', 'Romanian', new Set(['RO', 'ROM']), 'romanian|roemeense?')
  static readonly RUSSIAN = new Language('RUSSIAN', 'Russian', new Set(['RU', 'RUS', 'UA']), 'russian|russische?|ukrain\\w*')
  static readonly NORDIC = new Language('NORDIC', 'Nordic', new Set(['SE', 'NO', 'DK', 'FI', 'IS', 'SWE', 'NOR', 'DAN']), 'swedish|norwegian|danish|finnish|nordic|scandinavi\\w*')
  static readonly BALKAN = new Language('BALKAN', 'Balkan', new Set(['EXYU', 'HR', 'RS', 'BA', 'BG', 'SI', 'MK']), 'balkan|ex-?yu\\w*|serbian|croatian|bulgarian')
  static readonly CENTRAL_EU = new Language('CENTRAL_EU', 'Central European', new Set(['HU', 'CZ', 'SK', 'HUN', 'CZE']), 'hungarian|czech|slovak')
  static readonly SOUTH_ASIAN = new Language('SOUTH_ASIAN', 'South Asian', new Set(['IN', 'PK', 'HINDI', 'PAK', 'BD']), 'hindi|india\\w*|bollywood|tamil|telugu|punjabi|urdu|kannada|marathi|gujarati|bangla|pakistan\\w*|bengali|malayalam')
  static readonly PERSIAN = new Language('PERSIAN', 'Persian', new Set(['IR', 'AF', 'KURD', 'KU']), 'persian|farsi|iran\\w*|afghan\\w*|kurd\\w*')
  static readonly EAST_ASIAN = new Language('EAST_ASIAN', 'East Asian', new Set(['ASIA', 'KR', 'JP', 'CN', 'TH', 'VN', 'PH', 'ID', 'MY', 'KOR', 'JAP', 'CHN']), 'asia\\w*|korea\\w*|japan\\w*|chinese|chin[ae]\\w*|thai|vietnam\\w*|filipino|indonesia\\w*')
  static readonly AFRICAN = new Language('AFRICAN', 'African', new Set(['AFR', 'NG', 'ZA']), 'african|nollywood|nigeria\\w*')
  /** A code between explicit tag markers ("┃XY┃") that is no language we know: a foreign one. */
  // Kotlin's `\b\B` can never match; this cannot either.
  static readonly OTHER = new Language('OTHER', 'Other', new Set(), '[^\\s\\S]')

  get region(): string {
    const i = this.locale.indexOf('-')
    return i < 0 ? this.locale : this.locale.slice(i + 1)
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

  static named(name: string | null): Language {
    return Language.entries.find((l) => l.name === name && l.selectable) ?? Language.DUTCH
  }

  /** The TV's own language, as a starting point for new installs (Dutch on a Belgian TV is Flemish). */
  static ofDevice(locale: DeviceLocale = defaultLocale()): Language {
    switch (locale.language) {
      case 'nl': return locale.country === 'BE' ? Language.FLEMISH : Language.DUTCH
      case 'de': return Language.GERMAN
      case 'fr': return Language.FRENCH
      case 'es': return Language.SPANISH
      case 'it': return Language.ITALIAN
      case 'pt': return Language.PORTUGUESE
      case 'pl': return Language.POLISH
      case 'tr': return Language.TURKISH
      case 'ar': return Language.ARABIC
      default: return Language.ENGLISH
    }
  }
}
