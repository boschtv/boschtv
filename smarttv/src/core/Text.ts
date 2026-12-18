import { BE, BS, KEnum, Regex, isBlank, isLetter, isLetterOrDigit, isWhitespace, ifBlank, removeRange, toIntOrNull, trim, trimChars, trimStart } from './Kt'
import { Language } from './Language'
import { substringAfterLast } from '../kit/strings'

export type LangName = 'HOME' | 'REGIONAL' | 'EN' | 'OTHER'

/**
 * A language relative to the viewer: their [HOME] language, a [REGIONAL] variant they may add (Flemish
 * for a Dutch viewer), [EN] as fallback, or [OTHER] (filtered out).
 */
export class Lang extends KEnum<LangName> {
  static readonly entries: Lang[] = []
  private constructor(name: LangName) {
    super(name, Lang.entries.length)
    Lang.entries.push(this)
  }
  static readonly HOME = new Lang('HOME')
  static readonly REGIONAL = new Lang('REGIONAL')
  static readonly EN = new Lang('EN')
  static readonly OTHER = new Lang('OTHER')
}

/**
 * Language / country labels in provider names. Providers write them in many ways:
 * "┃NL┃ NETFLIX", "|NL| Films", "[NL] Drama", "(NL) Kids", "NL: Movies", "NL | News", "Movies | NL",
 * "Movies [EN]", or as words: "Dutch Movies", "Nederlandse films", "German Cinema". Which codes and
 * words mean which language is in [Language].
 */
const bar = new Regex('^\\s*[┃|]\\s*([^┃|]{1,14}?)\\s*[┃|]')
const bracket = new Regex('^\\s*[\\[(]\\s*([A-Za-z]{2,5})\\s*[\\])]')
// A code and then the heavy bar, with none in front: "NL┃ Landman", "CA FR┃ TVA". That bar is never
// part of a title, so whatever sits before it is meant as a label, just like "┃NL┃ Landman".
const lead = new Regex('^\\s*([^┃|\\s\\[(][^┃|]{0,13}?)\\s*┃\\s*')
// Looser forms: only accepted when the code is a known language, so "FBI: Most Wanted" stays a title.
const prefix = new Regex('^\\s*([A-Z]{2,5})\\s*(?:[|\\-–•▎]\\s|:\\s*)')
const suffix = new Regex('(?:\\s[|┃\\-–]\\s*|\\s[\\[(])([A-Z]{2,5})[\\])]?\\s*$')
const anyBar = new Regex('[┃|]\\s*[^┃|]{1,14}?\\s*[┃|]')
// The loosest form, a code and a space: "NL Landman", "DE Landman", "MULTI Landman".
const bare = new Regex('^\\s*([A-Z]{2,5})\\s+(?=\\S)')
const lower = new Regex('\\p{Ll}')

/** A listing that carries several languages at once ("MULTI Landman"): a label, but no language. */
const MULTI = 'MULTI'

/** Labels that are not a country at all (PPV, UCL, 4K…): treated as no label. */
const notCountries = new Set(['PPV', 'UCL', 'VIP', 'VOD', 'UHD', '4K', '8K', 'HD', 'FHD', 'SD', '3D', 'TOP', 'NEW', 'TV', 'HEVC', '24/7', 'LIVE', MULTI])

/**
 * Codes that are also ordinary words at the start of a title ("IT Chapter Two", "US Marshals",
 * "NO Time to Die"): only read as a label with a separator ("IT: …", "┃IT┃ …"), never bare.
 * Longer codes are words too ("HOLLAND", "DUTCH", "HINDI"), so the bare form only takes two or three letters.
 */
const notBare = new Set(['IT', 'US', 'IS', 'NO', 'IN', 'ID', 'MY', 'AL', 'BE', 'CA', 'BA', 'SI', 'AT', 'AF', 'KU', 'PH', 'AR', 'ME'])

/**
 * A code and a space, read as a label only when that cannot be part of the title. The rest of the
 * name must have small letters: "DE KAMPIOENEN" (all capitals) is a Dutch title, "DE Landman" is German.
 */
function bareCode(name: string): string | null {
  const m = bare.find(name)
  if (m === null) return null
  const code = m.groupValues[1] as string
  if (code === MULTI) return code
  if (code.length > 3 || notBare.has(code) || !Language.isCode(code)) return null
  return lower.containsMatchIn(name.substring(m.last + 1)) ? code : null
}

function known(code: string): boolean {
  const c = code.toUpperCase()
  return Language.isCode(c) || c === MULTI
}

export const Tags = {
  MULTI,

  /** Upper-cased label, or null when the name has none. */
  of(name: string): string | null {
    const label = bar.find(name) ?? lead.find(name) ?? bracket.find(name)
    if (label !== null) return trim(label.groupValues[1] as string).toUpperCase()
    const p = prefix.find(name)
    if (p !== null) {
      const code = (p.groupValues[1] as string).toUpperCase()
      if (Language.isCode(code) || code === MULTI) return code
    }
    const b = bareCode(name)
    if (b !== null) return b
    const s = suffix.find(name)
    if (s !== null) {
      const code = (s.groupValues[1] as string).toUpperCase()
      if (Language.isCode(code) || code === MULTI) return code
    }
    return null
  },

  /** The language a label stands for; [Language.OTHER] for an unknown country code, null for no label. */
  language(tag: string | null): Language | null {
    if (tag === null || notCountries.has(tag)) return null
    // "FR-4K", "TR-3D": a language with a quality behind it.
    const found = Language.ofCode(tag) ?? Language.ofCode(tag.split('-')[0] as string) ?? Language.ofWords(tag)
    if (found !== null) return found
    if (tag.length <= 3 && allLetters(tag)) return Language.OTHER
    return null
  },

  /** Removes every tag marker from a name. */
  strip(name: string): string {
    // Labels can come two at a time: "NL┃ ┃NL┃ Cooper & Fry", "NL┃ [NL] Landman", "[NL] ┃NL┃ Landman".
    // After the first, only a language goes, so "NL┃ UFC ┃ WWE" keeps "UFC WWE".
    let n = lead.replace(name, '')
    for (;;) {
      let m = bracket.find(n)
      if (m === null) {
        const l = lead.find(n)
        if (l !== null && known(trim(l.groupValues[1] as string))) m = l
      }
      if (m === null) break
      n = trimStart(removeRange(n, m.start, m.last))
    }
    if (bar.containsMatchIn(n)) return trim(anyBar.replace(n, ' ').split('┃').join(' '))
    let s = n
    const p = prefix.find(s)
    if (p !== null && known(p.groupValues[1] as string)) s = removeRange(s, p.start, p.last)
    // "MULTI NL Landman": strip every bare label in front, not just the first.
    for (;;) {
      const m = bare.find(s)
      if (m === null) break
      if (bareCode(s) === null) break
      s = removeRange(s, m.start, m.last)
    }
    const x = suffix.find(s)
    if (x !== null && known(x.groupValues[1] as string)) s = removeRange(s, x.start, x.last)
    return trim(s.split('┃').join(' '))
  },
}

/** `tag.all { it.isLetter() }` */
function allLetters(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (!isLetter(s.charAt(i))) return false
  return true
}

export class CleanTitle {
  constructor(readonly name: string, readonly year: number | null, readonly dubbed: boolean, readonly quality: string | null) {}
}

const dub = new Regex('(?i)nl[ -]?gesproken|nl[ -]audio|vlaams gesproken')
const uhd = new Regex(`(?i)${BS}(4k|uhd|2160p)${BE}`)
const dolby = new Regex(`(?i)${BS}dolby(\\s+vision)?${BE}`)
const hevc = new Regex(`(?i)${BS}(hevc|x265|h265)${BE}`)
const yearParen = new Regex('[(\\[]\\s*((?:19|20)\\d{2})(?:\\s*-\\s*(?:(?:19|20)\\d{2})?)?\\s*[)\\]]')
const yearTail = new Regex('\\s[-–]\\s*((?:19|20)\\d{2})\\s*$')
const square = new Regex('\\[[^\\]]*]')
const capsParen = new Regex('\\((?=[^)]*[A-Z])[A-Z0-9+ \\-]{2,16}\\)')
const dubParen = new Regex('(?i)\\([^)]*gesproken[^)]*\\)')
const junk = new Regex('[\\p{So}\\p{Sk}\\p{Lm}\\p{Cf}]')
const spaces = new Regex('\\s{2,}')
const episodeCode = new Regex(`(?i)^.*?${BS}S\\d{1,3}\\s?E\\d{1,4}${BE}\\s*[-–:]?\\s*`)
const marks = new Regex('\\p{Mn}+')
const nonAlnum = new Regex('[^a-z0-9]+')
const placeholderEpisode = new Regex('^(?:episode|episodio|episodi|aflevering|afl|folge|capitulo|chapter|part|deel|ep|e)?\\s*\\d+$')

const littleWords = new Set(['a', 'an', 'the', 'and', 'of', 'de', 'het', 'een', 'en', 'der', 'die', 'das', 'und', 'la', 'le', 'les', 'el', 'los', 'et', 'y'])
const numbers = new Map<string, string>()
;['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'].forEach((w, i) => numbers.set(w, String(i + 1)))
;['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'].forEach((w, i) => numbers.set(w, String(i + 1)))

export const Titles = {
  clean(raw: string): CleanTitle {
    let s = Tags.strip(raw)
    const dubbed = dub.containsMatchIn(s)
    const quality = dolby.containsMatchIn(s) ? 'Dolby Vision' : uhd.containsMatchIn(s) ? '4K' : hevc.containsMatchIn(s) ? 'HEVC' : null
    const years = yearParen.findAll(s)
    let year: number | null = years.length > 0 ? toIntOrNull((years[years.length - 1] as { groupValues: string[] }).groupValues[1] as string) : null
    s = yearParen.replace(s, ' ')
    s = square.replace(s, ' ')
    s = dubParen.replace(s, ' ')
    s = capsParen.replace(s, ' ')
    s = uhd.replace(s, ' ')
    s = dolby.replace(s, ' ')
    s = hevc.replace(s, ' ')
    s = junk.replace(s, ' ')
    s = trim(spaces.replace(s, ' '))
    if (year === null) {
      const tail = yearTail.find(s)
      if (tail !== null) {
        year = toIntOrNull(tail.groupValues[1] as string)
        s = removeRange(s, tail.start, tail.last)
      }
    }
    s = trim(trimChars(s, ' -–:|'))
    // Nothing left ("NL┃ [REC]"): the name without its label, rather than nothing at all.
    const name = ifBlank(s, () => ifBlank(Tags.strip(raw), () => ifBlank(trim(substringAfterLast(raw, '┃')), () => trim(raw))))
    return new CleanTitle(name, year, dubbed, quality)
  },

  channel(raw: string): string {
    return ifBlank(trim(spaces.replace(junk.replace(square.replace(Tags.strip(raw), ' '), ' '), ' ')), () => trim(raw))
  },

  /** "┃NL┃ Show (2026) - S01E02 - The title" -> "The title"; [fallback] when there is none. */
  episode(raw: string | null, number: number, fallback: (n: number) => string = (n) => 'Episode ' + n): string {
    const base = raw ?? ''
    const tail = episodeCode.containsMatchIn(base) ? episodeCode.replace(base, '') : Titles.clean(base).name
    const t = trim(spaces.replace(junk.replace(tail, ' '), ' '))
    return ifBlank(t, () => fallback(number))
  },

  /** "Episodio 3", "Aflevering 3", "E03", "3": a name that says no more than the episode's number. */
  isPlaceholderEpisodeName(name: string): boolean {
    const f = Titles.fold(name)
    return isBlank(f) || placeholderEpisode.matches(f)
  },

  /** Lower-case, accent-free, alphanumeric form used for search and de-duplication. */
  fold(s: string): string {
    const n = marks.replace(s.toLowerCase().normalize('NFD'), '')
    return trim(nonAlnum.replace(n, ' '))
  },

  /**
   * Whether TMDB's [names] for a title (in the viewer's language, the original, English) name the film or
   * series the provider calls [provider]: all the words of one are in the other. A provider sometimes tags a
   * title with another one's TMDB id ("Avengers: Endgame Encore" with that of "Avengers: Doomsday"); its
   * logo and pictures would then show a different film.
   */
  sameTitle(provider: string, names: ReadonlyArray<string | null>): boolean {
    // "Frozen 2" and "Frozen II", "Part One" and "Part 1", "Fast & Furious" and "Fast and Furious".
    const words = (s: string): string[] =>
      Titles.fold(s).split(' ').filter((w) => w.length > 0 && !littleWords.has(w)).map((w) => numbers.get(w) ?? w)
    const p = words(provider)
    if (p.length === 0) return true
    const knownNames = names.filter((n) => !isBlank(n)).map((n) => words(n as string)).filter((w) => w.length > 0)
    if (knownNames.length === 0) return true
    const containsAll = (a: string[], b: string[]): boolean => b.every((w) => a.indexOf(w) >= 0)
    return knownNames.some((n) => {
      // "Spiderman" and "Spider-Man": the same letters without the spaces count too.
      if (containsAll(p, n) || containsAll(n, p)) return true
      const pj = p.join('')
      const nj = n.join('')
      return pj.indexOf(nj) >= 0 || nj.indexOf(pj) >= 0
    })
  },

  /**
   * The provider's TMDB id, only when it really is one: digits, not zero. Some lists carry an IMDb id
   * ("tt0111161") or other text in that field; a key built from it would match nothing.
   */
  tmdbId(raw: string | null): string | null {
    if (raw === null) return null
    const t = trim(raw)
    if (t.length === 0 || !/^[0-9]+$/.test(t)) return null
    const stripped = t.replace(/^0+/, '')
    return stripped.length > 0 ? stripped : null
  },

  /** True for "☰☰☰ NL JEUGD PAKKET ☰☰☰"-style divider rows in channel lists. */
  isDivider(raw: string): boolean {
    const t = trim(raw)
    if (t.length === 0) return true
    let symbols = 0
    for (let i = 0; i < t.length; i++) {
      const c = t.charAt(i)
      if (!isLetterOrDigit(c) && !isWhitespace(c) && c !== '┃') symbols++
    }
    return symbols >= 6 && (t.charAt(0) === t.charAt(t.length - 1) || t.indexOf('#') === 0 || t.indexOf('=') === 0 || t.indexOf('*') === 0)
  },
}

