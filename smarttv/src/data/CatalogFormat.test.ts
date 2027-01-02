import { describe, it, expect } from 'vitest'
import { Country } from '../core/Country'
import { Categories, ContentPrefs, ProviderProfile, TvCountry, type CategoryInfo } from '../core/Taxonomy'
import { Genre } from '../core/Taxonomy'
import { Language } from '../core/Language'
import { Tags, Titles } from '../core/Text'
import { CATALOG_FORMAT, Listing, listingScore, seriesAlts } from './Sync'

/**
 * Guards [CATALOG_FORMAT]. A fixed set of provider names goes through everything a catalog update uses
 * to read them; the outcome is fingerprinted. When this fails, the reading changed: raise CATALOG_FORMAT
 * in Sync.ts (so TVs redo their catalog right after updating) and put the new fingerprint and format here.
 *
 * The text that is hashed is the one Kotlin writes (its `toString()` of data classes and lists), and the hash
 * is the same 64-bit FNV-1a, so the number is the Kotlin one: this fails when the TypeScript reading differs
 * from the Kotlin reading, not only when it changes.
 */
describe('CatalogFormatTest', () => {
  it('readingMatchesFormat', () => {
    // "Provider names are read differently now: raise CATALOG_FORMAT in Sync.ts, then update FORMAT and FINGERPRINT here"
    expect(`${CATALOG_FORMAT}/${fingerprint()}`).toBe(`${FORMAT}/${FINGERPRINT}`)
  })
})

/** Kotlin's `Long.toString()` of a data class field that may be missing. */
const k = (v: unknown): string => (v === null || v === undefined ? 'null' : String(v))

const infoText = (c: CategoryInfo): string =>
  `CategoryInfo(lang=${k(c.lang)}, genres=${c.genres}, services=${c.services}, flags=${c.flags}, label=${c.label}, labelled=${c.labelled}, language=${k(c.language)}, mark=${k(c.mark)}, open=${c.open}, ranked=${c.ranked}, spoken=${k(c.spoken)}, multi=${c.multi}, adult=${c.adult})`

const cleanText = (name: string): string => {
  const c = Titles.clean(name)
  return `CleanTitle(name=${c.name}, year=${k(c.year)}, dubbed=${c.dubbed}, quality=${k(c.quality)}, mark=${k(c.mark)})`
}

const profileText = (p: ProviderProfile): string => `ProviderProfile(labelsLanguages=${p.labelsLanguages}, labelsCountries=${p.labelsCountries}, base=${k(p.base)})`

/** FNV-1a over the UTF-16 units, 64 bit, as Kotlin's `h xor ch.code; h *= 0x100000001b3` on a Long; hex of the unsigned value. */
function fnvHex(text: string): string {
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
  const part = (n: number) => ('00000000' + n.toString(16)).slice(-8)
  // Long.toHexString has no leading zeros.
  return (part(hi) + part(lo)).replace(/^0+(?=.)/, '')
}

function fingerprint(): string {
  let out = ''
  const prefs = [
    new ContentPrefs(), new ContentPrefs([Language.DUTCH]), new ContentPrefs([Language.ENGLISH]),
    new ContentPrefs([Language.PERSIAN, Language.ENGLISH], [new TvCountry(Country.IRAN)]),
  ]
  const profiles = [ProviderProfile.LABELLED, ProviderProfile.of(SAMPLES)]
  for (const n of SAMPLES) {
    out += n + '|' + cleanText(n) + '|' + Titles.fold(n) + '|' + k(Tags.of(n)) + '|' + k(Tags.language(Tags.of(n))) + '|' + Genre.mask(n) + '|' +
      Titles.channel(n) + '|' + Titles.isDivider(n) + '|' + k(Titles.tmdbId(n))
    for (const p of prefs) {
      for (const profile of profiles) {
        out += '|' + infoText(Categories.classify(n, p, profile)) + '|' + k(Categories.countryOf(Categories.live(n), n, p, profile))
      }
    }
    const l = Tags.language(Tags.of(n))
    if (l !== null) {
      for (const p of prefs) out += '|' + k(p.rank(l)) + p.own(l)
    }
    out += '\n'
  }
  out += '[' + profiles.map(profileText).join(', ') + ']'
  for (let lang = 0; lang <= 1; lang++) {
    for (const labelled of [true, false]) {
      for (const dubbed of [true, false]) {
        for (const q of [null, '4K']) out += listingScore(lang, labelled, dubbed, q) + ','
      }
    }
  }
  const main = new Listing(1, Language.DUTCH, true, null)
  out += '[' + seriesAlts(main, [
    new Listing(2, Language.DUTCH, true, '4K'), new Listing(3, Language.DUTCH, true, 'Dolby Vision'),
    new Listing(4, Language.ENGLISH, true, null, null, 1), new Listing(5, Language.DUTCH, false, '4K'), new Listing(1, Language.DUTCH, true, null),
  ], 4).join(', ') + ']'
  return fnvHex(out)
}

const FORMAT = 10
const FINGERPRINT = '3512f52310871261'
const SAMPLES: string[] = [
  "(NL) Kids",
  "4K",
  "Action",
  "Action & Adventure / Animation",
  "Animación",
  "Bilim Kurgu",
  "CA EN┃ CBC",
  "CA FR┃ TVA",
  "Comedy",
  "Comédie",
  "DE KAMPIOENEN",
  "DE Landman",
  "DE Landman (2024)",
  "DE: Kino",
  "DE┃ HULU",
  "DE┃ Landman",
  "De Luizenmoeder",
  "Documentaries",
  "Drama [EN]",
  "Dutch Movies",
  "EN The Rings of Power",
  "EN: In Theaters",
  "EN┃ APPLE TV+",
  "EN┃ FOX",
  "Enfants",
  "FBI: Most Wanted",
  "FOR ADULTS",
  "FR: Films",
  "FR┃ Landman (2024)",
  "FR┃HORROR | HORREUR",
  "German Cinema",
  "Horror",
  "IT Chapter Two",
  "KOMÖDIE",
  "Kids",
  "Komedie, Romantiek",
  "Krimi",
  "Landman [NL]",
  "MULTI Landman",
  "MULTI NL Landman",
  "MULTI The Lord of the Rings: The Rings of Power",
  "MULTI┃ NETFLIX",
  "MULTI┃ The Lord of the Rings: The Rings of Power (2022)",
  "Movies 2024",
  "Movies | NL",
  "NL",
  "NL Landman",
  "NL | Nu in de bioscoop",
  "NL: Most Wanted",
  "NL: Movies 2024",
  "NL┃ DE HOPI SNELLE SHOW! (2026)",
  "NL┃ HULU",
  "NL┃ Landman",
  "NL┃ Landman [NL]",
  "NL┃ NPO 1",
  "NL┃ UFC ┃ WWE",
  "VO|STFR┃ Sirāt (2025)",
  "NL┃ [NL] Landman",
  "NL┃ [REC]",
  "NL┃ ┃NL┃ Cooper & Fry (2025)",
  "Nederlandse films",
  "Netflix Series",
  "News",
  "PAKISTAN┃ URDU TV SHOWS",
  "Sci-Fi & Fantasy",
  "Sports",
  "Star Wars saga",
  "TELUGU┃ The Lord of the Rings: The Rings of Power (2022)",
  "TOP 100",
  "TR-3D┃ Venom: Zehirli Öfke",
  "TV-Series",
  "Turkse series",
  "UFO Sightings",
  "US Marshals",
  "Warner Bros",
  "[DE] Landman",
  "[DE] SERIES",
  "[EN] Box Office",
  "[MULTI] Landman",
  "[NL] Landman",
  "[NL] Landman (2024)",
  "[NL] NL┃ Landman",
  "[NL] SERIES",
  "[NL] ┃NL┃ Landman",
  "|NL| Films",
  "Épouvante",
  "┃BE┃ VLAAMS",
  "┃BE┃ VLAAMSE FILMS",
  "┃DE┃ KINO",
  "┃EN┃ ACTION",
  "┃EN┃ All Hallows' Eve 2 (2015)",
  "┃EN┃ CINEMA",
  "┃EN┃ DRAMA",
  "┃EN┃ NEW RELEASED",
  "┃EN┃ THRILLER┃MYSTERY",
  "┃FR┃ CINÉ",
  "┃HINDI┃ MOVIES",
  "┃MULTI┃ Landman",
  "┃NL┃ BIOSCOOP",
  "┃NL┃ BOLLYWOOD",
  "┃NL┃ DRAMA ┃ ROMANTIEK",
  "┃NL┃ FILMS",
  "┃NL┃ Guarding Stars - 2026",
  "┃NL┃ JEUGD | BABY",
  "┃NL┃ KERSTFILMS",
  "┃NL┃ Little House on the Prairie (Het kleine huis op de prairie)",
  "┃NL┃ Marvel's The Punisher HEVC",
  "┃NL┃ My Youth [마이 유스]",
  "┃NL┃ NEDERLAND HD | TERUGKIJKEN ⏺",
  "┃NL┃ NETFLIX",
  "┃NL┃ NETFLIX KIDS",
  "┃NL┃ NPO 1 HD  ⏺ʳᵉᶜ",
  "┃NL┃ RTL 4 HD",
  "┃NL┃ Rumble (NL GESPROKEN)",
  "┃NL┃ SINTERKLAAS",
  "┃NL┃ TURKS NU TE ZIEN",
  "┃NL┃ The Gorge 4K - 2025",
  "┃PPV┃ UFC PPV",
  "┃TR┃ DIZI",
  "┃UK┃ SKY CINEMA",
  "┃USA┃ HBO",
  "☰☰☰☰ ┃NL┃ JEUGD PAKKET HD ☰☰☰☰",
]
