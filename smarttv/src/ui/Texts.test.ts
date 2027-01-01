import { FileInfo } from '../core/FileInfo'
import { Country } from '../core/Country'
import { Language } from '../core/Language'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LANGS, strings } from '../gen/strings'
import type { Lang, PluralKey } from '../gen/strings'
import { Texts, format, genreTitle, countryTitle, languageTitle, plural, pluralQuantity, resolveLanguage, sortTitle, t, versionLabel, versionNames } from './Texts'
// The converter's text rules, tested here because they decide what the strings say.
// @ts-ignore: a plain JavaScript module
import { androidText } from '../../scripts/gen/strings.mjs'

const plurals = ['n_seasons', 'n_screens', 'n_titles', 'n_episodes', 'n_films', 'n_wins', 'n_laps_down', 'in_n_days'] as const satisfies readonly PluralKey[]

describe('plural rules', () => {
  it('English, Dutch, German and Turkish: one only for 1', () => {
    for (const lang of ['en', 'nl', 'de', 'tr'] as Lang[]) {
      expect([0, 1, 2, 5, 21, 100, 1000000].map((n) => pluralQuantity(lang, n))).toEqual(['other', 'one', 'other', 'other', 'other', 'other', 'other'])
    }
  })
  it('French: 0 and 1 are one, whole millions are many', () => {
    expect([0, 1, 2, 21, 999999, 1000000, 2000000].map((n) => pluralQuantity('fr', n)))
      .toEqual(['one', 'one', 'other', 'other', 'other', 'many', 'many'])
  })
  it('Spanish: 1 is one, whole millions are many, 0 is other', () => {
    expect([0, 1, 2, 21, 1000000, 3000000, 1500000].map((n) => pluralQuantity('es', n)))
      .toEqual(['other', 'one', 'other', 'other', 'many', 'many', 'other'])
  })
  it('every plural in every language reads right for 0, 1, 2 and 1000000', () => {
    const expected: Record<Lang, Record<(typeof plurals)[number], [string, string, string, string]>> = {
      en: { n_seasons: ['0 seasons', '1 season', '2 seasons', '1000000 seasons'], n_screens: ['0 screens', '1 screen', '2 screens', '1000000 screens'], n_titles: ['0 titles', '1 title', '2 titles', '1000000 titles'], n_episodes: ['0 episodes', '1 episode', '2 episodes', '1000000 episodes'], n_films: ['0 films', '1 film', '2 films', '1000000 films'], n_wins: ['0 wins', '1 win', '2 wins', '1000000 wins'], n_laps_down: ['+0 laps', '+1 lap', '+2 laps', '+1000000 laps'], in_n_days: ['In 0 days', 'In 1 day', 'In 2 days', 'In 1000000 days'] },
      nl: { n_seasons: ['0 seizoenen', '1 seizoen', '2 seizoenen', '1000000 seizoenen'], n_screens: ['0 schermen', '1 scherm', '2 schermen', '1000000 schermen'], n_titles: ['0 titels', '1 titel', '2 titels', '1000000 titels'], n_episodes: ['0 afleveringen', '1 aflevering', '2 afleveringen', '1000000 afleveringen'], n_films: ['0 films', '1 film', '2 films', '1000000 films'], n_wins: ['0 zeges', '1 zege', '2 zeges', '1000000 zeges'], n_laps_down: ['+0 ronden', '+1 ronde', '+2 ronden', '+1000000 ronden'], in_n_days: ['Over 0 dagen', 'Over 1 dag', 'Over 2 dagen', 'Over 1000000 dagen'] },
      de: { n_seasons: ['0 Staffeln', '1 Staffel', '2 Staffeln', '1000000 Staffeln'], n_screens: ['0 Bildschirme', '1 Bildschirm', '2 Bildschirme', '1000000 Bildschirme'], n_titles: ['0 Titel', '1 Titel', '2 Titel', '1000000 Titel'], n_episodes: ['0 Folgen', '1 Folge', '2 Folgen', '1000000 Folgen'], n_films: ['0 Filme', '1 Film', '2 Filme', '1000000 Filme'], n_wins: ['0 Siege', '1 Sieg', '2 Siege', '1000000 Siege'], n_laps_down: ['+0 Runden', '+1 Runde', '+2 Runden', '+1000000 Runden'], in_n_days: ['In 0 Tagen', 'In 1 Tag', 'In 2 Tagen', 'In 1000000 Tagen'] },
      fr: { n_seasons: ['0 saison', '1 saison', '2 saisons', '1000000 saisons'], n_screens: ['0 écran', '1 écran', '2 écrans', '1000000 écrans'], n_titles: ['0 titre', '1 titre', '2 titres', '1000000 titres'], n_episodes: ['0 épisode', '1 épisode', '2 épisodes', '1000000 épisodes'], n_films: ['0 film', '1 film', '2 films', '1000000 films'], n_wins: ['0 victoire', '1 victoire', '2 victoires', '1000000 victoires'], n_laps_down: ['+0 tour', '+1 tour', '+2 tours', '+1000000 tours'], in_n_days: ['Dans 0 jour', 'Dans 1 jour', 'Dans 2 jours', 'Dans 1000000 jours'] },
      es: { n_seasons: ['0 temporadas', '1 temporada', '2 temporadas', '1000000 temporadas'], n_screens: ['0 pantallas', '1 pantalla', '2 pantallas', '1000000 pantallas'], n_titles: ['0 títulos', '1 título', '2 títulos', '1000000 títulos'], n_episodes: ['0 episodios', '1 episodio', '2 episodios', '1000000 episodios'], n_films: ['0 películas', '1 película', '2 películas', '1000000 películas'], n_wins: ['0 victorias', '1 victoria', '2 victorias', '1000000 victorias'], n_laps_down: ['+0 vueltas', '+1 vuelta', '+2 vueltas', '+1000000 vueltas'], in_n_days: ['En 0 días', 'En 1 día', 'En 2 días', 'En 1000000 días'] },
      tr: { n_seasons: ['0 sezon', '1 sezon', '2 sezon', '1000000 sezon'], n_screens: ['0 ekran', '1 ekran', '2 ekran', '1000000 ekran'], n_titles: ['0 içerik', '1 içerik', '2 içerik', '1000000 içerik'], n_episodes: ['0 bölüm', '1 bölüm', '2 bölüm', '1000000 bölüm'], n_films: ['0 film', '1 film', '2 film', '1000000 film'], n_wins: ['0 galibiyet', '1 galibiyet', '2 galibiyet', '1000000 galibiyet'], n_laps_down: ['+0 tur', '+1 tur', '+2 tur', '+1000000 tur'], in_n_days: ['0 gün sonra', '1 gün sonra', '2 gün sonra', '1000000 gün sonra'] },
    }
    for (const lang of LANGS) {
      Texts.init(lang)
      for (const key of plurals) {
        expect([0, 1, 2, 1000000].map((n) => plural(key, n)), `${lang} ${key}`).toEqual(expected[lang][key])
      }
    }
  })
  it('every counted text has its number filled in, in every language', () => {
    for (const lang of LANGS) {
      Texts.init(lang)
      for (const key of Object.keys(strings[lang].p) as PluralKey[]) {
        for (const n of [0, 1, 2, 1000000]) expect(plural(key, n, n, 'x'), `${lang} ${key} ${n}`).not.toContain('%d')
      }
    }
  })
})

describe('language choice', () => {
  it('takes the first language the app has, else English', () => {
    expect(resolveLanguage(['nl-NL', 'en'])).toBe('nl')
    expect(resolveLanguage(['it-IT', 'de_AT', 'fr'])).toBe('de')
    expect(resolveLanguage(['ja', 'ko'])).toBe('en')
    expect(resolveLanguage([])).toBe('en')
    expect(Texts.init('TR-tr')).toBe('tr')
    expect(Texts.language).toBe('tr')
    Texts.init('en')
  })
  it('switching changes the texts', () => {
    Texts.init('en')
    expect(t('previews')).toBe('Previews')
    Texts.init('nl')
    expect(t('skip_intro')).toBe(strings.nl.s.skip_intro)
    expect(t('skip_intro')).not.toBe('Skip intro')
    Texts.init('en')
  })
})

describe('format, one of every kind in every language', () => {
  const sep: Record<Lang, [string, string]> = { en: [',', '.'], nl: ['.', ','], de: ['.', ','], fr: ['\u202f', ','], es: ['.', ','], tr: ['.', ','] }
  for (const lang of LANGS) {
    it(lang, () => {
      Texts.init(lang)
      const [g, d] = sep[lang]
      // %s, %1$s, %d, %2$d, %%, \n as they occur in the app's own texts
      expect(t('update_available', '2.31.0')).toContain('2.31.0')
      expect(t('update_available', '2.31.0')).not.toContain('%')
      expect(t('n_chosen', 7)).toContain('7')
      expect(t('catalog_updating', 42)).toMatch(lang === 'tr' ? /%42/ : /42\s?%/)
      expect(t('duration_hm', 2, 15)).toMatch(/2.*15/)
      expect(t('phone_paste', 'http://x')).toContain('\nhttp://x')
      expect(t('episode_line', 3, 4, 'Pilot')).toMatch(/3.*4.*Pilot/)
      // forms that Java supports and the texts may use later
      expect(format(lang, '%s', ['abc'])).toBe('abc')
      expect(format(lang, '%2$s %1$s', ['a', 'b'])).toBe('b a')
      expect(format(lang, '%d', [-5])).toBe('-5')
      expect(format(lang, '%+d', [5])).toBe('+5')
      expect(format(lang, '%02d:%02d', [3, 7])).toBe('03:07')
      expect(format(lang, '%5d|%-5d|', [42, 42])).toBe('   42|42   |')
      expect(format(lang, '%,d', [1234567])).toBe(`1${g}234${g}567`)
      expect(format(lang, '%.1f', [3.14159])).toBe(`3${d}1`)
      expect(format(lang, '%.2f', [-0.5])).toBe(`-0${d}50`)
      expect(format(lang, '%08.3f', [3.14159])).toBe(`0003${d}142`)
      expect(format(lang, '%x', [255])).toBe('ff')
      expect(format(lang, '100%%', [])).toBe('100%')
      expect(format(lang, 'a%nb', [])).toBe('a\nb')
    })
  }
  it('stops on a missing or wrong argument, as Java does', () => {
    expect(() => format('en', '%1$s %2$s', ['a'])).toThrow()
    expect(() => format('en', '%d', ['x'])).toThrow()
    expect(() => format('en', '%d', [1.5])).toThrow()
  })
  it('every text of every language formats with its arguments and leaves no directive behind', () => {
    for (const lang of LANGS) {
      for (const [key, text] of Object.entries(strings[lang].s)) {
        const out = format(lang, text, [1, 2, 3, 4])
        expect(out, `${lang} ${key}`).not.toMatch(/%\d*\$?[sd]/)
      }
      for (const forms of Object.values(strings[lang].p)) {
        for (const text of Object.values(forms)) expect(format(lang, text, [5, 'Bat'])).not.toContain('%')
      }
    }
  })
})

describe('names', () => {
  it('genre, language, sort and version names follow the language', () => {
    Texts.init('en')
    expect(genreTitle('SCIFI')).toBe(strings.en.s.genre_SCIFI)
    expect(languageTitle(Language.DUTCH)).toBe(strings.en.s.lang_DUTCH)
    expect(languageTitle(Language.KOREAN)).toBe('Korean')
    expect(languageTitle(Language.NORWEGIAN)).toBe('Norwegian')
    expect(countryTitle(Country.IRAN)).toBe('Iran')
    expect(countryTitle(Country.KURDISTAN)).toBe(strings.en.s.country_KURDISTAN)
    // What another version is watched in, as the version list and the Audio menu say it.
    expect(versionLabel('dub:fa')).toBe('Persian (dubbed)')
    expect(versionLabel('multi')).toBe(strings.en.s.version_multi)
    expect(sortTitle('AZ')).toBe(strings.en.s.sort_az)
    expect(versionLabel('4K')).toBe('4K')
    expect(versionLabel('dub')).toBe(strings.en.s.version_dubbed)
    Texts.init('nl')
    expect(genreTitle('SCIFI')).toBe(strings.nl.s.genre_SCIFI)
    Texts.init('en')
  })
  it('version names are never two alike', () => {
    Texts.init('en')
    const all = [
      { label: 'en' }, { label: '4K', desc: 'same' }, { label: 'copy', desc: '' }, { label: 'copy', desc: '' }, { label: 'copy', desc: 'en Dolby Vision' },
      { label: 'copy', desc: 'en Dolby Vision' }, { label: 'copy', desc: 'multi' },
    ]
    expect(versionNames(all, [0, 1, 2, 3, 4, 5])).toEqual(['Regular', '4K', 'Other copy', 'Other copy 2', 'Dolby Vision', 'Dolby Vision 2'])
    // Nothing the provider says tells them apart: their files do.
    const files = [new FileInfo(1920, 800, 'H.264', null, 4500), null, new FileInfo(1280, 720, 'H.264', null, 1300), new FileInfo(1280, 720, 'H.264', null, 0)]
    const file = (i: number) => files[i] ?? null
    expect(versionNames(all, [0, 1, 2], file)).toEqual(['1080p', '4K', '720p'])
    expect(versionNames(all, [0, 2, 3], file)).toEqual(['1080p', '720p \u00b7 1.3 Mbps', '720p'])
    expect(versionNames(all, [2, 3], () => files[3]!)).toEqual(['720p', '720p 2'])
    expect(versionNames(all, [0, 2], (i) => (i === 0 ? null : file(i)))).toEqual(['Regular', '720p'])
    // The same size: how it is packed, before how much it weighs.
    const hevc = new FileInfo(1920, 1080, 'HEVC', null, 3000)
    expect(versionNames(all, [0, 2], (i) => (i === 0 ? files[0]! : hevc))).toEqual(['1080p \u00b7 H.264', '1080p \u00b7 HEVC'])
    // Several languages, twice.
    const multi = [{ label: 'nl' }, { label: 'copy', desc: 'multi' }, { label: '4K', desc: 'multi' }]
    expect(versionNames(multi, [0, 1, 2], (i) => (i === 1 ? hevc : null))).toEqual(['Regular', 'Several languages \u00b7 1080p', 'Several languages \u00b7 4K'])
    // Also the title's own copy, and it counts as one when another is English.
    const first = [{ label: 'original', desc: 'multi' }, { label: 'en' }, { label: '4K', desc: 'multi' }]
    expect(versionNames(first, [0, 1, 2], (i) => (i < 2 ? hevc : null))).toEqual(['Several languages \u00b7 1080p', 'English \u00b7 1080p', 'Several languages \u00b7 4K'])
    // The provider is still being asked: no name that changes a moment later.
    expect(versionNames(all, [0, 1, 2], (i) => (i === 0 ? files[0]! : null), (i) => i > 0)).toEqual(['1080p', '4K', t('loading')])
    // What the file is, is said, also when there is nothing to tell apart.
    expect(versionNames(all, [0, 1], file)).toEqual(['1080p', '4K'])
    // Beside one with several languages, the others say theirs.
    expect(versionNames(all, [0, 4, 6])).toEqual(['Regular', 'English \u00b7 Dolby Vision', 'Several languages'])
    // The sound stands under Audio already: a dub is not named again. Subtitles in the picture only when they differ.
    const persian = [{ label: 'sub:fa' }, { label: 'dub:fa' }, { label: 'copy', desc: 'dub:fa 4K' }, { label: 'original' }, { label: '4K', desc: 'same' }, { label: '4K' }]
    expect(versionNames(persian, [1, 2])).toEqual(['Regular', '4K'])
    expect(versionNames(persian, [0, 3, 4, 5])).toEqual([versionLabel('sub:fa'), 'Regular', `4K \u00b7 ${versionLabel('sub:fa')}`, '4K'])
    // An English film: the copy with subtitles in the picture beside the plain English one.
    expect(versionNames([{ label: 'sub:fa' }, { label: 'en' }], [0, 1])).toEqual(['Persian subtitles', 'Regular'])
    expect(versionNames(persian, [0, 4])).toEqual(['Regular', '4K'])
  })
})

describe('what the converter makes of Android text', () => {
  const f = 'test.xml'
  it('resolves escapes, entities, quotes and white space', () => {
    expect(androidText("It\\'s", f, 1)).toBe("It's")
    expect(androidText('a &amp; b', f, 1)).toBe('a & b')
    expect(androidText('line\\nbreak\\ttab', f, 1)).toBe('line\nbreak\ttab')
    expect(androidText('\\@home \\?', f, 1)).toBe('@home ?')
    expect(androidText('caf\\u00e9', f, 1)).toBe('café')
    expect(androidText('  a   b \n   c  ', f, 1)).toBe('a b c')
    expect(androidText('"  keep   this  "', f, 1)).toBe('  keep   this  ')
    expect(androidText('<![CDATA[<b>raw</b>  x]]>', f, 1)).toBe('<b>raw</b>  x')
    expect(androidText('100%%', f, 1)).toBe('100%%')
    expect(androidText('&#8230; &#x2026;', f, 1)).toBe('\u2026 \u2026')
  })
  it('refuses what Android refuses', () => {
    expect(() => androidText("don't", f, 1)).toThrow(/apostrophe/)
    expect(() => androidText('\\q', f, 1)).toThrow(/escape/)
    expect(() => androidText('<b>x</b>', f, 1)).toThrow(/markup/)
  })
})

describe('the language chosen in Settings', () => {
  const kept = new Map<string, string>()
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }
  afterEach(() => {
    kept.clear()
    vi.unstubAllGlobals()
    Texts.init()
  })
  it('goes before the device’s, which stays what films and subtitles go by', () => {
    vi.stubGlobal('localStorage', storage)
    vi.stubGlobal('navigator', { language: 'nl-NL', languages: ['nl-NL', 'en'] })
    expect(Texts.init()).toBe('nl')
    Texts.choose('en')
    expect(Texts.init()).toBe('en')
    expect(Texts.chosen).toBe('en')
    expect(Language.ofDevice()).toBe(Language.DUTCH)
    Texts.choose(null)
    expect(Texts.init()).toBe('nl')
  })
  it('is left out when there are no texts in it, or nothing can be kept', () => {
    vi.stubGlobal('navigator', { language: 'nl-NL', languages: ['nl-NL'] })
    vi.stubGlobal('localStorage', storage)
    kept.set('boschtv-language', 'xx')
    expect(Texts.init()).toBe('nl')
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } })
    Texts.choose('en')
    expect(Texts.init()).toBe('nl')
  })
})
