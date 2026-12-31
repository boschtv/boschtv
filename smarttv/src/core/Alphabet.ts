import { chunked } from '../kit/collections'
import { KEnum } from './Kt'
import { Language } from './Language'
import type { ContentPrefs } from './Taxonomy'

export type AlphabetName = 'LATIN' | 'PERSIAN' | 'ARABIC' | 'RUSSIAN' | 'GREEK' | 'HEBREW'

const DIGITS = '1234567890'
const ROW = 6

/**
 * The letters of the search keyboard. A to Z is always there; another alphabet comes with the viewer's own
 * choices: a language of films and series, or a country of the TV channels ([offered]). [label] is what the key
 * that switches to it says. Letters that search reads as another one ([SearchText.fold]) have no key: "ё" is "е".
 * (core/Alphabet.kt)
 */
export class Alphabet extends KEnum<AlphabetName> {
  static readonly entries: Alphabet[] = []

  /**
   * The keys as they stand, six to a row, the digits after the letters. An alphabet written from right to left
   * has its first letter at the right; its digits still count from left to right.
   */
  readonly rows: string[][]

  private constructor(name: AlphabetName, readonly label: string, readonly language: Language | null, letters: string, readonly rtl: boolean = false) {
    super(name, Alphabet.entries.length)
    Alphabet.entries.push(this)
    this.rows = chunked((letters + DIGITS).split(''), ROW).map((line) =>
      !rtl ? line : line.filter((it) => DIGITS.indexOf(it) >= 0).concat(line.filter((it) => DIGITS.indexOf(it) < 0).reverse()),
    )
  }

  static readonly LATIN = new Alphabet('LATIN', 'ABC', null, 'abcdefghijklmnopqrstuvwxyz')
  static readonly PERSIAN = new Alphabet('PERSIAN', 'فا', Language.PERSIAN, 'ابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهی', true)
  static readonly ARABIC = new Alphabet('ARABIC', 'عر', Language.ARABIC, 'ابتثجحخدذرزسشصضطظعغفقكلمنهويةىء', true)
  static readonly RUSSIAN = new Alphabet('RUSSIAN', 'АБВ', Language.RUSSIAN, 'абвгдежзийклмнопрстуфхцчшщъыьэюя')
  static readonly GREEK = new Alphabet('GREEK', 'ΑΒΓ', Language.GREEK, 'αβγδεζηθικλμνξοπρστυφχψω')
  static readonly HEBREW = new Alphabet('HEBREW', 'אבג', Language.HEBREW, 'אבגדהוזחטיכךלמםנןסעפףצץקרשת', true)

  /** The first letter, where the remote starts: its place in the first row. */
  get first(): number {
    return this.rtl ? (this.rows[0] as string[]).length - 1 : 0
  }

  /** What is listened for with this alphabet: its own language; with A to Z the first one that has no other alphabet here. */
  speech(prefs: ContentPrefs): string {
    if (this.language !== null) return this.language.locale
    const others = Alphabet.offered(prefs).map((it) => it.language)
    return (prefs.languages.find((it) => others.indexOf(it) < 0) ?? Language.ENGLISH).locale
  }

  /** The alphabets for these choices: A to Z, then the others in the viewer's order. A country for sport only brings none. */
  static offered(prefs: ContentPrefs): Alphabet[] {
    const all: Alphabet[] = [Alphabet.LATIN]
    const own = (test: (l: Language) => boolean) => Alphabet.entries.forEach((it) => {
      if (it.language !== null && all.indexOf(it) < 0 && test(it.language)) all.push(it)
    })
    prefs.languages.forEach((l) => own((it) => it === l))
    prefs.tv.forEach((tv) => {
      if (!tv.sportOnly) own((it) => tv.country.speaks(it))
    })
    return all
  }

  /** The one last used ([name]) when it is still [offered]; else A to Z. */
  static chosen(name: string | null, offered: readonly Alphabet[]): Alphabet {
    return offered.find((it) => it.name === name) ?? Alphabet.LATIN
  }
}
