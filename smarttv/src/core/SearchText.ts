import { maxByOrNull } from '../kit/collections'
import { NBmp, Regex } from './Kt'
import { LBmp } from './UnicodeClasses'

// [^\p{L}\p{N}]+ with the classes written out (a negated class cannot hold astral members): letters and numbers
// of the BMP; astral letters and digits count as separators here.
const splitter = new RegExp('[^' + LBmp + NBmp + ']+')
const split = (s: string): string[] => s.split(splitter).filter((it) => it.length > 0)
const marks = new Regex('\\p{M}+')
/** The stretch line, the half-space and its opposite, and the marks that only set the direction of the text. */
const unseen = /[\u0640\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\u061C\uFEFF]+/g
const abbreviation = /([\u05D0-\u05EA])['"\u2018\u2019\u201C\u201D\u05F3\u05F4]+/g
const beyondLatin = /[\u0370-\uFFFF]/

const FROM = '\u064A\u0649\u06D2\u0643\u0629\u06C3\u06D5\u06C1\u06BE\u0671\u05DA\u05DD\u05DF\u05E3\u05E5\u03C2'
const TO = '\u06CC\u06CC\u06CC\u06A9\u0647\u0647\u0647\u0647\u0647\u0627\u05DB\u05DE\u05E0\u05E4\u05E6\u03C3'

const ARABIC = '\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF'
const arabic = new RegExp('[' + ARABIC + ']')
/** Letters that can have marks or a half-space between them, and small words written onto them. */
const joins = new RegExp('[' + ARABIC + '\u05D0-\u05EA]')
const other = new RegExp('[' + ARABIC + '\u05D0-\u05EA\u0370-\u052F]')
const BLOCKS = [[0x0370, 0x052f], [0x05d0, 0x05ea], [0x0600, 0x06ff], [0x0750, 0x077f], [0x08a0, 0x08ff], [0x1f00, 0x1fff], [0xfb1d, 0xfb4f]] as const

/** Every way a letter of these alphabets can be written: "ی" is "ىيیے" and more, "α" is "ΆΑάα" and more. */
let written: Map<string, string> | null = null
function ways(letter: string): string {
  if (written === null) {
    const all = new Map<string, string>()
    BLOCKS.forEach(([from, to]) => {
      for (let i = from; i <= to; i++) {
        const c = String.fromCharCode(i)
        const f = SearchText.fold(c)
        if (f.length === 1) all.set(f, (all.get(f) ?? '') + c)
      }
    })
    written = all
  }
  return written.get(letter) ?? ''
}

/** [w] written with a space in it: "می شود" for "میشود". */
function spaced(w: string, parts: readonly string[]): boolean {
  return parts.some((_, i) => {
    let rest = w
    let at = i
    while (at < parts.length && rest.startsWith(parts[at] as string)) rest = rest.slice((parts[at++] as string).length)
    return rest === '' || (at > i && at < parts.length && (parts[at] as string).startsWith(rest))
  })
}

/**
 * How search reads text: what a viewer types and what a provider wrote are often spelled differently. Apart from
 * [Titles.fold], which names favourites and history and so can never change. (core/SearchText.kt)
 *
 * - Everywhere: small letters, no accents. Greek "ς" is "σ", Russian "ё" is "е".
 * - Arabic and Persian: "ي" and "ی", "ك" and "ک", "ة" and "ه" and the forms of alef are one letter; vowel marks and
 *   the stretch line do not count; "۳" is 3; a word is found with or without the half-space or space in it.
 * - Hebrew: a final letter is the letter ("ם" is "מ"); vowel points and the marks of an abbreviation do not count.
 */
export const SearchText = {
  fold(s: string): string {
    const plain = marks.replace(s.toLowerCase().normalize('NFD'), '')
    if (!beyondLatin.test(plain)) return plain
    const t = plain.replace(unseen, '').replace(abbreviation, '$1')
    let out = ''
    for (let i = 0; i < t.length; i++) {
      const n = t.charCodeAt(i)
      if (n >= 0x06f0 && n <= 0x06f9) out += n - 0x06f0
      else if (n >= 0x0660 && n <= 0x0669) out += n - 0x0660
      else {
        const at = FROM.indexOf(t.charAt(i))
        out += at < 0 ? t.charAt(i) : TO.charAt(at)
      }
    }
    return out
  },

  /** What was typed, as words to find: folded, punctuation gone. */
  words(text: string): string[] {
    return split(SearchText.fold(text))
  },

  /**
   * Each word found in [haystack] (already folded), as the start of a word or a whole number; a longer one also
   * inside a word. Arabic and Hebrew write "the" and "and" onto the word, so there three letters are enough.
   */
  all(words: readonly string[], haystack: string): boolean {
    const parts = split(haystack)
    return words.every((w, i) =>
      parts.some((it) => it.startsWith(w)) || (w.length >= (joins.test(w) ? 3 : 4) && haystack.indexOf(w) >= 0) ||
      (arabic.test(w) && (spaced(w, parts) || (i > 0 && parts.some((it) => it.startsWith((words[i - 1] as string) + w))))),
    )
  },

  /**
   * A GLOB for the database, which knows none of these rules: finds at least all text with the longest of [words]
   * in another alphabet than A to Z, however it is written there. What it finds still has to pass [all]. Null when
   * every word is in A to Z (or in an alphabet without rules here).
   */
  glob(words: readonly string[]): string | null {
    const w = maxByOrNull(words.filter((it) => other.test(it)), (it) => it.length)
    if (w === null) return null
    const classes = w.split('').map((c) => {
      if (!other.test(c) && !(c >= '0' && c <= '9')) return '*'
      const all = ways(c)
      return '[' + all + (all.indexOf(c) < 0 ? c : '') + ']'
    })
    return '*' + classes.join(joins.test(w) ? '*' : '') + '*'
  },
}
