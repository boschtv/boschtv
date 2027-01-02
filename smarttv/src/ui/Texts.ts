import type { Country } from '../core/Country'
import type { FileInfo } from '../core/FileInfo'
import { Language } from '../core/Language'
import { Genre, Mix, Service } from '../core/Taxonomy'
import { versionParts } from '../data/AudioSplit'
import { KIND_MOVIE, KIND_SERIES } from '../data/db/Entities'
import type { Part, Wanted, Years } from '../data/Wanted'
import { strings, LANGS } from '../gen/strings'
import type { Lang, PluralKey, Quantity, StringKey } from '../gen/strings'

export type { Lang, PluralKey, StringKey }

/**
 * The app's texts in the TV's language, for code outside the screens (home rows, status messages,
 * errors). Screens use `t` too. The texts themselves are in app/src/main/res/values/strings.xml
 * (English) and res/values-<language>/strings.xml (translations); `npm run gen` turns them into
 * src/gen/strings.ts.
 *
 * The language is chosen the way Android does it: the first language of the TV's list (navigator.languages)
 * that the app has a translation for; English when there is none. `Texts.init` is called again when
 * the language changes (Android recreates the screen; here the app calls it and redraws).
 */

/** The language of a locale tag such as "nl", "nl-NL", "pt_BR": the part before the first - or _. */
export function languageOf(tag: string): string {
  return tag.split(/[-_]/)[0].toLowerCase()
}

/** The first of the tags that the app has a translation for; English when none. */
export function resolveLanguage(tags: readonly string[]): Lang {
  for (const tag of tags) {
    const lang = languageOf(tag)
    if ((LANGS as readonly string[]).includes(lang)) return lang as Lang
  }
  return 'en'
}

function deviceLanguages(): readonly string[] {
  const nav = typeof navigator === 'undefined' ? undefined : navigator
  if (!nav) return []
  return nav.languages && nav.languages.length ? nav.languages : nav.language ? [nav.language] : []
}

/** Each language in its own words: whoever ended up in the wrong one finds theirs. */
export const LANGUAGE_NAMES: Readonly<Record<Lang, string>> = { en: 'English', nl: 'Nederlands', de: 'Deutsch', fr: 'Français', es: 'Español', tr: 'Türkçe' }

/** Beside the settings and not in them (data/Prefs.ts): it is this device's, and there before the first text. */
const CHOSEN = 'boschtv-language'

function chosen(): Lang | null {
  try {
    const it = localStorage.getItem(CHOSEN)
    return it !== null && (LANGS as readonly string[]).includes(it) ? (it as Lang) : null
  } catch (_e) {
    return null
  }
}

const own = (): Lang => chosen() ?? resolveLanguage(deviceLanguages())

let current: Lang = own()

export const Texts = {
  /** Picks the language: a tag or a list of tags (when left out: the one from Settings, else the TV's own). Returns the language chosen. */
  init(tags?: string | readonly string[]): Lang {
    current = tags === undefined ? own() : resolveLanguage(typeof tags === 'string' ? [tags] : tags)
    return current
  },
  get language(): Lang { return current },
  /** The language chosen in Settings; null: the device's own. */
  get chosen(): Lang | null { return chosen() },
  /** Keeps the choice; the app starts again to show it (App.ts, setLanguage). What is watched keeps the languages of Prefs.content. */
  choose(lang: Lang | null): void {
    try {
      if (lang === null) localStorage.removeItem(CHOSEN)
      else localStorage.setItem(CHOSEN, lang)
    } catch (_e) {
      // Not kept: it stays as it is.
    }
  },
  get(key: StringKey, ...args: unknown[]): string { return format(current, strings[current].s[key], args) },
  plural(key: PluralKey, n: number, ...more: unknown[]): string { return pluralText(current, key, n, ...more) },
}

/** `stringResource(R.string.x, a)` and `Texts.get(R.string.x, a)`. */
export function t(key: StringKey, ...args: unknown[]): string {
  return Texts.get(key, ...args)
}

/** `pluralStringResource` / `Texts.plural(R.plurals.x, n)`: the text with n in it ("3 titles"), and [more] after it. */
export function plural(key: PluralKey, n: number, ...more: unknown[]): string {
  return Texts.plural(key, n, ...more)
}

// ---------------------------------------------------------------------------------------------
// Plural rules (CLDR, for whole numbers), written out because Intl.PluralRules is missing on 2018 TVs.

/** Which form of a plural the language uses for the whole number n. */
export function pluralQuantity(lang: Lang, n: number): Quantity {
  const i = Math.abs(Math.trunc(n))
  switch (lang) {
    case 'en':
    case 'nl':
    case 'de':
    case 'tr':
      return i === 1 ? 'one' : 'other'
    case 'fr':
      // "0 titre", "1 titre", "2 titres"; a whole million and up is "many".
      if (i === 0 || i === 1) return 'one'
      return i % 1000000 === 0 ? 'many' : 'other'
    case 'es':
      if (i === 1) return 'one'
      return i !== 0 && i % 1000000 === 0 ? 'many' : 'other'
  }
}

export function pluralText(lang: Lang, key: PluralKey, n: number, ...more: unknown[]): string {
  const forms = strings[lang].p[key]
  const text = forms[pluralQuantity(lang, n)] ?? forms.other
  return format(lang, text, [n, ...more])
}

// ---------------------------------------------------------------------------------------------
// Formatting as Java's String.format does it, for what the app's texts use: %s %d %f %x, with
// an argument index (%1$s), flags (- + 0 , space), width and precision, and %% and %n.

const DECIMAL: Record<Lang, string> = { en: '.', nl: ',', de: ',', fr: ',', es: ',', tr: ',' }
const GROUP: Record<Lang, string> = { en: ',', nl: '.', de: '.', fr: '\u202f', es: '.', tr: '.' }

function group(digits: string, sep: string): string {
  return digits.replace(/\B(?=(\d{3})+$)/g, sep)
}

export function format(lang: Lang, fmt: string, args: readonly unknown[]): string {
  let next = 0
  const directive = /%(?:(\d+)\$)?([-#+ 0,(]*)(\d+)?(?:\.(\d+))?([a-zA-Z%])/g
  return fmt.replace(directive, (whole: string, index: string | undefined, flags: string, width: string | undefined, prec: string | undefined, conv: string) => {
    if (conv === '%') return '%'
    if (conv === 'n') return '\n'
    const at = index !== undefined ? Number(index) - 1 : next++
    if (at >= args.length) throw new Error(`Format specifier '${whole}' has no argument in "${fmt}"`)
    const arg = args[at]
    let body: string
    switch (conv) {
      case 's':
      case 'S': {
        body = String(arg)
        if (prec !== undefined) body = body.slice(0, Number(prec))
        if (conv === 'S') body = body.toUpperCase()
        break
      }
      case 'd': {
        // Kotlin's Long is a plain number here. A BigInt literal (0n) cannot be used: TVs from before
        // 2019 stop reading the whole file at one.
        if (typeof arg !== 'number' || !Number.isInteger(arg)) throw new Error(`%d needs a whole number, got ${String(arg)} in "${fmt}"`)
        body = signed(arg < 0, String(Math.abs(arg)), flags, lang)
        break
      }
      case 'x':
      case 'X': {
        if (typeof arg !== 'number' || !Number.isInteger(arg)) throw new Error(`%${conv} needs a whole number, got ${String(arg)} in "${fmt}"`)
        body = (arg >>> 0).toString(16)
        if (conv === 'X') body = body.toUpperCase()
        break
      }
      case 'f': {
        if (typeof arg !== 'number') throw new Error(`%f needs a number, got ${String(arg)} in "${fmt}"`)
        const [whole0, frac] = Math.abs(arg).toFixed(prec === undefined ? 6 : Number(prec)).split('.')
        const w = flags.includes(',') ? group(whole0, GROUP[lang]) : whole0
        body = signed(arg < 0, w + (frac ? DECIMAL[lang] + frac : ''), flags, lang, true)
        break
      }
      default:
        throw new Error(`Unsupported format %${conv} in "${fmt}"`)
    }
    if (width !== undefined && body.length < Number(width)) {
      const pad = Number(width) - body.length
      if (flags.includes('-')) body += ' '.repeat(pad)
      else if (flags.includes('0') && conv !== 's' && conv !== 'S') {
        const m = /^[-+ ]?/.exec(body)![0]
        body = m + '0'.repeat(pad) + body.slice(m.length)
      } else body = ' '.repeat(pad) + body
    }
    return body
  })
}

function signed(negative: boolean, magnitude: string, flags: string, lang: Lang, alreadyGrouped = false): string {
  const digits = !alreadyGrouped && flags.includes(',') ? group(magnitude, GROUP[lang]) : magnitude
  if (negative) return flags.includes('(') ? `(${digits})` : `-${digits}`
  if (flags.includes('+')) return `+${digits}`
  if (flags.includes(' ')) return ` ${digits}`
  return digits
}

// ---------------------------------------------------------------------------------------------
// Names of things, in the TV's language. Kotlin's enum extension functions are plain functions here,
// and they take the enum's name ("ACTION") so this file does not depend on how core/Taxonomy,
// core/Language and data/Catalog write their enums. A name that has no text is a compile error.

export type GenreName =
  | 'ACTION' | 'ADVENTURE' | 'COMEDY' | 'DRAMA' | 'THRILLER' | 'CRIME' | 'ROMANCE' | 'SCIFI' | 'FANTASY'
  | 'HORROR' | 'MYSTERY' | 'FAMILY' | 'KIDS' | 'ANIMATION' | 'ANIME' | 'DOCUMENTARY' | 'HISTORY' | 'WAR'
  | 'WESTERN' | 'MUSIC' | 'REALITY' | 'SPORT'
export type MixName =
  | 'ROMCOM' | 'ACTION_COMEDY' | 'CRIME_THRILLER' | 'SCIFI_ACTION' | 'ROMANTIC_DRAMA' | 'HORROR_COMEDY'
  | 'CRIME_DRAMA' | 'WAR_DRAMA' | 'FANTASY_ADVENTURE' | 'FAMILY_ANIMATION' | 'MYSTERY_THRILLER'
export type SortName = 'NEW' | 'RATING' | 'YEAR' | 'AZ' | 'TOP' | 'MATCH'

/** Genre names as shown, in the TV's language. `Genre.title()` */
export const genreTitle = (genre: GenreName): string => t(`genre_${genre}`)

/** `Mix.title()` */
export const mixTitle = (mix: MixName): string => t(`mix_${mix}`)

/** "Comedy, Romance": the first few genres of a title. (Kotlin's takes the mask; this takes the genres of the mask.) */
export function genreLine(genres: readonly GenreName[], max = 3): string {
  return genres.slice(0, max).map(genreTitle).join(', ')
}

const LANGUAGE_KEYS = {
  DUTCH: 'lang_DUTCH', FLEMISH: 'lang_FLEMISH', ENGLISH: 'lang_ENGLISH', GERMAN: 'lang_GERMAN', FRENCH: 'lang_FRENCH',
  SPANISH: 'lang_SPANISH', ITALIAN: 'lang_ITALIAN', PORTUGUESE: 'lang_PORTUGUESE', POLISH: 'lang_POLISH',
  TURKISH: 'lang_TURKISH', ARABIC: 'lang_ARABIC', PERSIAN: 'lang_PERSIAN', BALKAN: 'lang_BALKAN',
} as const satisfies Record<string, StringKey>

/** Language names as shown; the ones without a text of ours in the TV's own words, the ones that cannot be chosen in English. `Language.title()` */
export function languageTitle(language: Language): string {
  const key = (LANGUAGE_KEYS as Record<string, StringKey>)[language.name]
  if (key) return t(key)
  // "no", or it is called "Norwegian Bokmål".
  const own = language.selectable ? displayName('language', language === Language.NORWEGIAN ? 'no' : language.iso) : null
  return own === null ? language.label : own.charAt(0).toUpperCase() + own.slice(1)
}

/** "Persian": the language without what stands behind it between brackets. `Language.short()` */
function languageShort(language: Language): string {
  return languageTitle(language).split(' (')[0] as string
}

/** What it is in, on a tile: "Spanish", "Spanish +2"; null when the provider does not say. */
export function spokenIn(languages: readonly Language[]): string | null {
  const first = languages[0]
  if (first === undefined) return null
  return languages.length > 1 ? `${languageShort(first)} +${languages.length - 1}` : languageShort(first)
}

const COUNTRY_KEYS = {
  LATIN_AMERICA: 'country_LATIN_AMERICA', CARIBBEAN: 'country_CARIBBEAN', BALKANS: 'country_BALKANS', KURDISTAN: 'country_KURDISTAN',
  ARAB_WORLD: 'country_ARAB_WORLD', ASIA: 'country_ASIA', AFRICA: 'country_AFRICA', INTERNATIONAL: 'country_INTERNATIONAL',
} as const satisfies Record<string, StringKey>

/** Country names as the TV writes them; the regions that are no country have a text of ours. `Country.title()` */
export function countryTitle(country: Country): string {
  const key = (COUNTRY_KEYS as Record<string, StringKey>)[country.name]
  return key ? t(key) : ((country.iso === null ? null : displayName('region', country.iso)) ?? country.label)
}

type Names = { of(code: string): string | undefined }
const namesOf = new Map<string, Names | null>()

/** Java's `getDisplayLanguage` and `getDisplayCountry`: the name in the app's language, null on a TV too old to know (no Intl.DisplayNames). */
function displayName(type: 'language' | 'region', code: string): string | null {
  const k = type + Texts.language
  let names = namesOf.get(k)
  if (names === undefined) {
    const Display = (Intl as unknown as { DisplayNames?: new (l: string[], o: { type: string }) => Names }).DisplayNames
    try {
      names = Display ? new Display([Texts.language], { type }) : null
    } catch (_e) {
      names = null
    }
    namesOf.set(k, names)
  }
  try {
    const name = names?.of(code)
    return name && name !== code ? name : null
  } catch (_e) {
    return null
  }
}

/** `Sort.title()` */
export function sortTitle(sort: SortName): string {
  switch (sort) {
    case 'NEW': return t('sort_new')
    case 'RATING': return t('sort_rating')
    case 'YEAR': return t('sort_year')
    case 'AZ': return t('sort_az')
    case 'TOP': return t('sort_top')
    case 'MATCH': return t('sort_match')
  }
}

/** "Horror, Crime and Thriller". */
export const listed = (names: readonly string[]): string =>
  names.length < 2 ? (names[0] ?? '') : t('and_list', names.slice(0, -1).join(', '), names[names.length - 1] as string)

const DECADES: Record<number, StringKey> = {
  1900: 'years_1900s', 1910: 'years_1910s', 1920: 'years_1920s', 1930: 'years_1930s', 1940: 'years_1940s', 1950: 'years_1950s',
  1960: 'years_1960s', 1970: 'years_1970s', 1980: 'years_1980s', 1990: 'years_1990s', 2000: 'years_2000s', 2010: 'years_2010s',
  2020: 'years_2020s',
}

/** "1994", "1990s", or "2020 to 2025" for what is left of a decade. `Years.title()` */
export function yearsTitle(y: Years): string {
  if (y.from === y.to) return String(y.from)
  const decade = y.from % 10 === 0 && y.to === y.from + 9 ? DECADES[y.from] : undefined
  return decade ? t(decade) : t('years_range', y.from, y.to)
}

export const kindTitle = (kind: number | null): string => t(kind === KIND_MOVIE ? 'tab_movies' : kind === KIND_SERIES ? 'tab_series' : 'everything')

/** The names of what was chosen in one filter: "1930s and 1940s". `Wanted.named(part)` */
export function partTitle(w: Wanted, part: Part): string {
  switch (part) {
    case 'KIND': return kindTitle(w.kind)
    case 'GENRES': {
      const mix = Mix.of(w.genres)
      return mix ? mixTitle(mix.name) : listed(Genre.of(w.genres).map((it) => genreTitle(it.name)))
    }
    case 'YEARS': return listed(w.years.map(yearsTitle))
  }
}

/** What the search page shows, in words: "“bat” in Horror, 1930s and 1940s". The kind is said by the count next to it. `Wanted.heading()` */
export function wantedTitle(w: Wanted): string {
  const service = Service.of(w.services)[0]?.label
  const chosen = (service === undefined ? [] : [service])
    .concat((['GENRES', 'YEARS'] as const).filter((it) => w.parts.indexOf(it) >= 0).map((it) => partTitle(w, it))).join(', ')
  if (w.typed && chosen !== '') return t('text_in', w.text.trim(), chosen)
  if (w.typed && w.kind !== null) return t('text_in', w.text.trim(), kindTitle(w.kind))
  if (chosen !== '') return chosen
  return w.kind !== null ? kindTitle(w.kind) : t('films_and_series')
}

/** "48 films", "3 series", or "51 titles" for both. `Wanted.counted(n)` */
export const counted = (w: Wanted, n: number): string => plural(w.kind === KIND_MOVIE ? 'n_films' : w.kind === KIND_SERIES ? 'n_series' : 'n_titles', n)

/**
 * Names for the versions in the player's list: [shown], positions in [all] (Catalog.allVersions), all with the
 * same sound (AudioSplit), so the names leave the sound out. Each is called after what it is: the quality the
 * provider gives it, else the size of its picture ([file]), after "Several languages" or a language when the list
 * has more than one, and before the subtitles in its picture when the list differs in them (they are a choice under
 * Subtitles, pictureSubs). Those still alike get what sets them apart: HDR, codec, then bitrate, and a number only
 * when nothing does. "Loading…" while the provider is asked about a file with nothing to call it by ([asking]);
 * "Regular" and "Other copy" when it turns out to have nothing to say.
 */
export function versionNames(
  all: readonly { label: string; desc?: string | null }[],
  shown: readonly number[],
  file: (i: number) => FileInfo | null = () => null,
  asking: (i: number) => boolean = () => false,
): string[] {
  const made = shown.map((i) => versionParts(all, i))
  const several = new Set(made.map((it) => it[0]).filter((it) => it !== 'original' && !it.startsWith('sub:'))).size > 1
  const subs = new Set(made.map((it) => it[0])).size > 1
  const files = shown.map(file)
  const waiting = new Set<number>()
  let regular = false
  const names = made.map(([what, quality], n) => {
    const f = files[n] ?? null
    const spoken = Language.ofToken(what)
    const kind = what === 'multi' ? versionLabel(what) : spoken !== null && several && shown[n] !== 0 ? languageShort(spoken) : null
    // "HEVC" says how it is packed, not how sharp it is.
    const sharp = quality === '' || quality === 'HEVC' ? (f?.resolution ?? null) : null
    const inside = subs && what.startsWith('sub:') ? versionLabel(what) : null
    const parts = [kind, sharp, quality !== '' ? quality : sharp === null ? (f?.codec ?? null) : null, inside].filter((it) => it !== null)
    if (parts.length > 0) return parts.join(' \u00b7 ')
    if (asking(shown[n]!)) {
      waiting.add(n)
      return t('loading')
    }
    if (regular) return t('version_copy')
    regular = true
    return t('version_regular')
  })
  /** Those with the same name, as positions in [names]. */
  const alike = (): number[][] => {
    const groups = new Map<string, number[]>()
    names.forEach((name, n) => {
      if (waiting.has(n)) return
      const group = groups.get(name)
      if (group) group.push(n)
      else groups.set(name, [n])
    })
    return Array.from(groups.values()).filter((it) => it.length > 1)
  }
  for (const part of [(f: FileInfo) => f.hdr, (f: FileInfo) => f.codec, (f: FileInfo) => f.rate]) {
    for (const group of alike()) {
      const said = group.map((n) => {
        const f = files[n] ?? null
        return f === null ? null : part(f)
      })
      if (new Set(said).size < 2) continue
      group.forEach((n, at) => {
        const it = said[at] ?? null
        if (it !== null && names[n]!.indexOf(it) < 0) names[n] = `${names[n]} \u00b7 ${it}`
      })
    }
  }
  for (const group of alike()) {
    const open = group.filter((n) => asking(shown[n]!)) // what sets it apart may still come
    open.forEach((n) => (names[n] = `${names[n]} \u00b7 ${t('loading')}`))
    group.filter((n) => open.indexOf(n) < 0).slice(1).forEach((n, at) => (names[n] = `${names[n]} ${at + 2}`))
  }
  return names
}

/** Version buttons on a film: stored as short tokens ("en", "dub:fa", "4K"), shown in the TV's language. */
export function versionLabel(token: string): string {
  switch (token) {
    case 'original': case 'Origineel': return t('version_original')
    case 'en': case 'Engels': case 'Engels gesproken': return t('version_english')
    case 'dub': case 'Nederlands gesproken': return t('version_dubbed')
    case 'other': case 'Andere versie': return t('version_other')
    case 'multi': return t('version_multi')
    default: {
      const spoken = Language.ofToken(token.slice(token.indexOf(':') + 1))
      if (spoken === null) return token // quality names (4K, Dolby Vision, HEVC) read the same everywhere
      if (token.startsWith('dub:')) return t('version_dubbed_in', languageShort(spoken))
      if (token.startsWith('sub:')) return t('version_subs_in', languageShort(spoken))
      return t('version_audio', languageShort(spoken))
    }
  }
}
