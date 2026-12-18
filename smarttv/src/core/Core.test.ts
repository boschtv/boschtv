// Port of CoreTest.kt (and the core parts of SameTest/UserDataTest).
import { describe, expect, it } from 'vitest'
import { maskAnd, maskOr } from './Kt'
import { Language } from './Language'
import { Categories, ContentPrefs, Flags, Genre, ProviderProfile, Service } from './Taxonomy'
import { Lang, Tags, Titles } from './Text'

const prefs = new ContentPrefs()
const has = (a: number, b: number): boolean => maskAnd(a, b) !== 0

describe('CoreTest', () => {
  it('cleansProviderTitles', () => {
    let t = Titles.clean('┃NL┃ Guarding Stars - 2026')
    expect([t.name, t.year]).toEqual(['Guarding Stars', 2026])
    t = Titles.clean("┃EN┃ All Hallows' Eve 2 (2015)")
    expect([t.name, t.year]).toEqual(["All Hallows' Eve 2", 2015])
    t = Titles.clean('┃NL┃ The Gorge 4K - 2025')
    expect([t.name, t.quality, t.year]).toEqual(['The Gorge', '4K', 2025])
    t = Titles.clean('┃NL┃ Rumble (NL GESPROKEN)')
    expect([t.name, t.dubbed]).toEqual(['Rumble', true])
    expect(Titles.clean("┃NL┃ Marvel's The Punisher HEVC").name).toBe("Marvel's The Punisher")
    expect(Titles.clean('┃NL┃ My Youth [마이 유스]').name).toBe('My Youth')
    expect(Titles.clean('┃NL┃ Little House on the Prairie (Het kleine huis op de prairie)').name).toBe('Little House on the Prairie (Het kleine huis op de prairie)')
  })

  it('acceptsOnlyRealTmdbIds', () => {
    expect(Titles.tmdbId('278')).toBe('278')
    expect(Titles.tmdbId(' 278 ')).toBe('278')
    expect(Titles.tmdbId('tt0111161')).toBeNull()
    expect(Titles.tmdbId('0')).toBeNull()
    expect(Titles.tmdbId('')).toBeNull()
    expect(Titles.tmdbId(null)).toBeNull()
  })

  it('cleansChannelsAndEpisodes', () => {
    expect(Titles.channel('┃NL┃ NPO 1 HD  ⏺ʳᵉᶜ')).toBe('NPO 1 HD')
    expect(Titles.isDivider('☰☰☰☰ ┃NL┃ JEUGD PAKKET HD ☰☰☰☰')).toBe(true)
    expect(Titles.isDivider('┃NL┃ RTL 4 HD')).toBe(false)
    expect(Titles.episode('┃NL┃ The Altruists (2026) - S01E01 - Aflevering 1', 1)).toBe('Aflevering 1')
    expect(Titles.episode('┃NL┃ Show - S01E03', 3)).toBe('Episode 3')
  })

  it('readsCategories', () => {
    let c = Categories.classify('┃NL┃ NETFLIX KIDS', false, prefs)
    expect(c.lang).toBe(Lang.HOME)
    expect(c.services).toBe(Service.NETFLIX.bit)
    expect(has(c.genres, Genre.KIDS.bit)).toBe(true)
    c = Categories.classify('┃NL┃ DRAMA ┃ ROMANTIEK', false, prefs)
    expect(c.genres).toBe(maskOr(Genre.DRAMA.bit, Genre.ROMANCE.bit))
    c = Categories.classify('┃EN┃ THRILLER┃MYSTERY', false, prefs)
    expect(c.lang).toBe(Lang.EN)
    expect(c.genres).toBe(maskOr(Genre.THRILLER.bit, Genre.MYSTERY.bit))
    expect(Categories.classify('┃NL┃ BIOSCOOP', false, prefs).flags & Flags.CINEMA).not.toBe(0)
    // Other providers' words for "now in cinemas".
    for (const n of ['┃EN┃ CINEMA', 'EN: In Theaters', '┃DE┃ KINO', '┃FR┃ CINÉ', '[EN] Box Office', 'NL | Nu in de bioscoop']) {
      expect(Categories.flagsOf(n) & Flags.CINEMA, n).not.toBe(0)
    }
    expect(Categories.flagsOf('┃EN┃ CINEMATIC UNIVERSE') & Flags.CINEMA).toBe(0)
    expect(Categories.classify('┃EN┃ NEW RELEASED', false, prefs).flags & Flags.CINEMA).toBe(0)
    expect(Categories.classify('┃NL┃ KERSTFILMS', false, prefs).flags & Flags.CHRISTMAS).not.toBe(0)
    expect(has(Categories.classify('┃NL┃ SINTERKLAAS', false, prefs).genres, Genre.KIDS.bit)).toBe(true)
    // Not for us: other languages and the Turkish/Bollywood shelves inside the Dutch section.
    expect(Categories.classify('┃TR┃ DIZI', false, prefs).lang).toBeNull()
    expect(Categories.classify('┃NL┃ BOLLYWOOD', false, prefs).lang).toBeNull()
    expect(Categories.classify('┃NL┃ TURKS NU TE ZIEN', false, prefs).lang).toBeNull()
    expect(Categories.classify('┃HINDI┃ MOVIES', false, prefs).lang).toBeNull()
    expect(Categories.classify('FOR ADULTS', true, prefs).lang).toBeNull()
    // Live: Dutch always, English only when switched on.
    expect(Categories.classify('┃NL┃ JEUGD | BABY', true, prefs).label).toBe('Jeugd')
    expect(Categories.classify('┃NL┃ NEDERLAND HD | TERUGKIJKEN ⏺', true, prefs).label).toBe('Nederland HD')
    expect(Categories.classify('┃UK┃ SKY CINEMA', true, prefs).lang).toBeNull()
    expect(Categories.classify('┃UK┃ SKY CINEMA', true, prefs.copy({ englishLive: true })).lang).toBe(Lang.EN)
  })

  it('readsGenreText', () => {
    expect(Genre.mask('Komedie, Romantiek')).toBe(maskOr(Genre.COMEDY.bit, Genre.ROMANCE.bit))
    expect(Genre.mask('Action & Adventure / Animation')).toBe(maskOr(maskOr(Genre.ACTION.bit, Genre.ADVENTURE.bit), Genre.ANIMATION.bit))
    expect(Genre.mask('Sci-Fi & Fantasy')).toBe(maskOr(Genre.SCIFI.bit, Genre.FANTASY.bit))
    expect(Genre.mask('Star Wars saga')).toBe(0)
  })

  it('tags', () => {
    expect(Tags.of('┃NL┃ NETFLIX')).toBe('NL')
    expect(Tags.language(Tags.of('┃USA┃ HBO'))).toBe(Language.ENGLISH)
    expect(Tags.language(Tags.of('┃PPV┃ UFC PPV'))).toBeNull()
  })

  /** Other providers write labels differently; all of these must be understood. */
  it('readsOtherLabelFormats', () => {
    expect(Tags.of('NL: Movies 2024')).toBe('NL')
    expect(Tags.of('(NL) Kids')).toBe('NL')
    // In square brackets, in front or behind, alone or together with the bar.
    expect(Tags.of('[NL] Landman')).toBe('NL')
    expect(Titles.clean('[NL] Landman').name).toBe('Landman')
    expect(Titles.clean('[NL] Landman (2024)').name).toBe('Landman')
    expect(Titles.clean('Landman [NL]').name).toBe('Landman')
    expect(Tags.of('Landman [NL]')).toBe('NL')
    expect(Tags.language(Tags.of('[DE] Landman'))).toBe(Language.GERMAN)
    expect(Tags.of('[MULTI] Landman')).toBe(Tags.MULTI)
    expect(Tags.language(Tags.of('[MULTI] Landman'))).toBeNull()
    expect(Titles.clean('[MULTI] Landman').name).toBe('Landman')
    expect(Titles.clean('NL┃ [NL] Landman').name).toBe('Landman')
    expect(Titles.clean('NL┃ Landman [NL]').name).toBe('Landman')
    expect(Titles.clean('[NL] ┃NL┃ Landman').name).toBe('Landman')
    expect(Tags.of('[NL] ┃NL┃ Landman')).toBe('NL')
    expect(Titles.clean('[NL] NL┃ Landman').name).toBe('Landman')
    expect(Titles.clean('NL┃ UFC ┃ WWE').name).toBe('UFC WWE')
    expect(Categories.classify('[NL] SERIES', false, prefs).lang).toBe(Lang.HOME)
    expect(Categories.classify('[DE] SERIES', false, prefs).lang).toBeNull()
    expect(Tags.of('|NL| Films')).toBe('NL')
    expect(Tags.of('Movies | NL')).toBe('NL')
    expect(Tags.of('Drama [EN]')).toBe('EN')
    expect(Tags.of('DE: Kino')).toBe('DE')
    // Not a label: an abbreviation that happens to come first.
    expect(Tags.of('FBI: Most Wanted')).toBeNull()
    expect(Tags.of('TV-Series')).toBeNull()
    expect(Titles.clean('NL: Most Wanted').name).toBe('Most Wanted')
    // A code and a space, the way some providers write their titles.
    expect(Tags.of('NL Landman')).toBe('NL')
    expect(Tags.language(Tags.of('DE Landman'))).toBe(Language.GERMAN)
    expect(Titles.clean('NL Landman').name).toBe('Landman')
    expect(Titles.clean('DE Landman (2024)').name).toBe('Landman')
    expect(Tags.of('EN The Rings of Power')).toBe('EN')
    // "MULTI" is a label without a language, and never part of the name.
    expect(Tags.of('MULTI Landman')).toBe(Tags.MULTI)
    expect(Tags.language(Tags.of('MULTI Landman'))).toBeNull()
    expect(Tags.language(Tags.of('┃MULTI┃ Landman'))).toBeNull()
    expect(Titles.clean('MULTI Landman').name).toBe('Landman')
    expect(Titles.clean('MULTI The Lord of the Rings: The Rings of Power').name).toBe('The Lord of the Rings: The Rings of Power')
    expect(Titles.clean('MULTI NL Landman').name).toBe('Landman')
    // Titles that only look like a code and a space stay as they are.
    expect(Tags.of('IT Chapter Two')).toBeNull()
    expect(Titles.clean('IT Chapter Two').name).toBe('IT Chapter Two')
    expect(Tags.of('US Marshals')).toBeNull()
    expect(Tags.of('DE KAMPIOENEN')).toBeNull()
    expect(Titles.clean('DE KAMPIOENEN').name).toBe('DE KAMPIOENEN')
    expect(Titles.clean('De Luizenmoeder').name).toBe('De Luizenmoeder')
    expect(Tags.of('UFO Sightings')).toBeNull()
    expect(Tags.of('NL')).toBeNull()
    // A code and then the heavy bar, nothing in front: how this provider writes every name.
    expect(Tags.of('NL┃ Landman')).toBe('NL')
    expect(Titles.clean('NL┃ Landman').name).toBe('Landman')
    expect(Tags.language(Tags.of('DE┃ Landman'))).toBe(Language.GERMAN)
    expect(Tags.of('MULTI┃ The Lord of the Rings: The Rings of Power (2022)')).toBe(Tags.MULTI)
    expect(Tags.language(Tags.of('MULTI┃ NETFLIX'))).toBeNull()
    expect(Titles.clean('MULTI┃ The Lord of the Rings: The Rings of Power (2022)').name).toBe('The Lord of the Rings: The Rings of Power')
    expect(Titles.clean('FR┃ Landman (2024)').name).toBe('Landman')
    expect(Tags.language(Tags.of('TELUGU┃ The Lord of the Rings: The Rings of Power (2022)'))).toBe(Language.SOUTH_ASIAN)
    expect(Tags.language(Tags.of('PAKISTAN┃ URDU TV SHOWS'))).toBe(Language.SOUTH_ASIAN)
    expect(Tags.language(Tags.of('CA FR┃ TVA'))).toBe(Language.FRENCH)
    expect(Tags.language(Tags.of('CA EN┃ CBC'))).toBe(Language.ENGLISH)
    expect(Titles.channel('NL┃ NPO 1')).toBe('NPO 1')
    expect(Titles.clean('NL┃ ┃NL┃ Cooper & Fry (2025)').name).toBe('Cooper & Fry')
    expect(Titles.clean('NL┃ [REC]').name).toBe('[REC]')
    expect(Titles.clean('NL┃ DE HOPI SNELLE SHOW! (2026)').name).toBe('DE HOPI SNELLE SHOW!')
    expect(Tags.language(Tags.of('TR-3D┃ Venom: Zehirli Öfke'))).toBe(Language.TURKISH)
    expect(Titles.clean('TR-3D┃ Venom: Zehirli Öfke').name).toBe('Venom: Zehirli Öfke')
    expect(Categories.classify('NL┃ HULU', false, prefs).lang).toBe(Lang.HOME)
    expect(Categories.classify('DE┃ HULU', false, prefs).lang).toBeNull()
    expect(Categories.classify('FR┃HORROR | HORREUR', false, prefs).lang).toBeNull()
    expect(Categories.classify('EN┃ APPLE TV+', false, prefs).lang).toBe(Lang.EN)
    expect(ProviderProfile.of(['NL┃ HULU', 'DE┃ HULU', 'MULTI┃ NETFLIX', 'EN┃ FOX']).labelsLanguages).toBe(true)
    // Languages named in words.
    expect(Categories.classify('Dutch Movies', false, prefs).lang).toBe(Lang.HOME)
    expect(Categories.classify('Nederlandse films', false, prefs).lang).toBe(Lang.HOME)
    expect(Categories.classify('German Cinema', false, prefs).lang).toBeNull()
    expect(Categories.classify('Turkse series', false, prefs).lang).toBeNull()
    expect(Categories.classify('FR: Films', false, prefs).lang).toBeNull()
  })

  /** The viewer's home language decides what stays; English is the fallback; the rest goes. */
  it('followsHomeLanguage', () => {
    const german = prefs.copy({ home: Language.GERMAN })
    expect(Categories.classify('┃DE┃ KINO', false, german).lang).toBe(Lang.HOME)
    expect(Categories.classify('┃EN┃ ACTION', false, german).lang).toBe(Lang.EN)
    expect(Categories.classify('┃NL┃ FILMS', false, german).lang).toBeNull()
    expect(Categories.classify('┃BE┃ VLAAMS', false, german).lang).toBeNull()
    const turkish = prefs.copy({ home: Language.TURKISH })
    expect(Categories.classify('┃TR┃ DIZI', false, turkish).lang).toBe(Lang.HOME)
    expect(Categories.classify('┃NL┃ FILMS', false, turkish).lang).toBeNull()
    // Flemish viewers get Dutch titles as their own.
    expect(Categories.classify('┃NL┃ FILMS', false, prefs.copy({ home: Language.FLEMISH })).lang).toBe(Lang.HOME)
    expect(Categories.classify('┃BE┃ VLAAMSE FILMS', false, prefs).lang).toBe(Lang.REGIONAL)
    expect(Categories.classify('┃BE┃ VLAAMSE FILMS', false, prefs.copy({ belgian: false })).lang).toBeNull()
    // English off: only the home language.
    expect(Categories.classify('┃EN┃ ACTION', false, prefs.copy({ english: false })).lang).toBeNull()
  })

  /** A provider that hardly labels languages keeps everything instead of ending up empty. */
  it('handlesProvidersWithoutLanguageLabels', () => {
    const names = ['Movies 2024', 'Action', 'Comedy', 'Kids', 'Sports', 'News', 'Documentaries', 'Horror', 'Netflix Series', '4K']
    const profile = ProviderProfile.of(names)
    expect(profile.labelsLanguages).toBe(false)
    expect(Categories.classify('News', true, prefs, profile).lang).toBe(Lang.HOME)
    const c = Categories.classify('Netflix Series', false, prefs, profile)
    expect([c.lang, c.labelled, c.services]).toEqual([Lang.HOME, false, Service.NETFLIX.bit])
    // The usual "┃NL┃ …" provider is recognised as labelling.
    expect(ProviderProfile.of(['┃NL┃ FILMS', '┃EN┃ DRAMA', '┃DE┃ KINO', 'TOP 100']).labelsLanguages).toBe(true)
  })

  /** Genre and list words in the languages a viewer can choose. */
  it('readsGenresInOtherLanguages', () => {
    expect(Genre.mask('KOMÖDIE')).toBe(Genre.COMEDY.bit)
    expect(Genre.mask('Krimi')).toBe(Genre.CRIME.bit)
    expect(Genre.mask('Comédie')).toBe(Genre.COMEDY.bit)
    expect(Genre.mask('Épouvante')).toBe(Genre.HORROR.bit)
    expect(Genre.mask('Animación')).toBe(Genre.ANIMATION.bit)
    expect(Genre.mask('Bilim Kurgu')).toBe(Genre.SCIFI.bit)
    expect(has(Genre.mask('Enfants'), Genre.KIDS.bit)).toBe(true)
    expect(Genre.mask('Warner Bros')).toBe(0) // "war" only as a whole word
    expect(Categories.flagsOf('┃DE┃ WEIHNACHTSFILME') & Flags.CHRISTMAS).not.toBe(0)
    expect(Categories.flagsOf('┃FR┃ NOËL') & Flags.CHRISTMAS).not.toBe(0)
    expect(Categories.flagsOf('EN: Trending Now') & Flags.TOP).not.toBe(0)
    expect(Categories.flagsOf('┃NL┃ TOP 100') & Flags.TOP).not.toBe(0)
  })

  /** The masks stay right beyond 31 entries, where JavaScript's own | and & would lose bits. */
  it('masksStayRightBeyond32Bits', () => {
    const big = Math.pow(2, 40)
    expect(maskOr(big, 1)).toBe(big + 1)
    expect(maskAnd(maskOr(big, 1), big)).toBe(big)
    expect(maskAnd(big, 1)).toBe(0)
  })
})

describe('SameTitleTest', () => {
  const same = (provider: string, ...tmdb: Array<string | null>): boolean => Titles.sameTitle(provider, tmdb)

  it('anotherFilmsIdIsRejected', () => {
    expect(same('Avengers: Endgame Encore', 'Avengers: Doomsday', 'Avengers: Doomsday')).toBe(false)
    expect(same('The Batman', 'Joker', 'Joker')).toBe(false)
  })

  it('theSameTitleWrittenDifferently', () => {
    expect(same('Avengers: Endgame Encore', 'Avengers: Endgame', 'Avengers: Endgame')).toBe(true)
    expect(same('Marshals (A Yellowstone Story)', 'Marshals: A Yellowstone Story', null)).toBe(true)
    expect(same('Frozen 2', 'Frozen II', 'Frozen II')).toBe(true)
    expect(same('Fast & Furious', 'Fast and Furious', null)).toBe(true)
    expect(same('Spiderman: No Way Home', 'Spider-Man: No Way Home', null)).toBe(true)
    expect(same('Mission: Impossible - Dead Reckoning Part 1', 'Mission: Impossible - Dead Reckoning Part One', null)).toBe(true)
    expect(same('The Office US', 'The Office', null)).toBe(true)
  })

  it('localOrOriginalNameCounts', () => {
    expect(same('Inside Out 2', 'Binnenstebuiten 2', 'Inside Out 2')).toBe(true)
    expect(same('Vaiana 2', 'Vaiana 2', 'Moana 2')).toBe(true)
    expect(same('Parasite', 'Parasite', '기생충')).toBe(true)
  })

  it('nothingToCompareIsNoReason', () => {
    expect(same('Some Film', null, null)).toBe(true)
    expect(same('', 'Anything')).toBe(true)
  })
})

describe('UserDataTest (names that are only a number)', () => {
  it('knowsANameThatIsOnlyANumber', () => {
    for (const n of ['Episodio 3', 'Aflevering 12', 'Episode 1', 'E03', '7', 'Épisode 2', '']) expect(Titles.isPlaceholderEpisodeName(n), n).toBe(true)
    for (const n of ['Dreamers and Losers', 'Part of the Family', 'Episode 3: The Crumbs']) expect(Titles.isPlaceholderEpisodeName(n), n).toBe(false)
  })
})
