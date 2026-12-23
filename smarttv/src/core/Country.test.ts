// Port of CountryTest.kt.
import { describe, expect, it } from 'vitest'
import { ChannelLabel, Country } from './Country'
import { Language } from './Language'
import { Categories, ContentPrefs, ProviderProfile, TvCountry } from './Taxonomy'
import { Mark, Titles } from './Text'

/** Which country a channel is from, which languages a film can be watched in, and the viewer's two lists. */
describe('CountryTest', () => {
  const persian = new ContentPrefs([Language.PERSIAN, Language.ENGLISH], [new TvCountry(Country.IRAN)])
  const persianVod = ['Irani New Movies', 'Irani Classic Movies', '2026 Movies (Sub)', '2026 Movies (Dub)', 'Animation (Dub)', 'Popular Movies', 'Turkish Movies', 'Must Watch', 'TV Show', 'Theatre', 'Mostanad']

  it('readsTheCountryOfAGroup', () => {
    const group = (name: string): Country | null => Country.ofCategory(name)
    expect(group('Iran | GEM')).toBe(Country.IRAN)
    expect(group('Afghanstan')).toBe(Country.AFGHANISTAN)
    expect(group('United Arab Emirates')).toBe(Country.EMIRATES)
    expect(group('UK India')).toBe(Country.INDIA)
    expect(group('Canada | French')).toBe(Country.CANADA)
    expect(group('Africa DSTV')).toBe(Country.AFRICA)
    expect(group('Kurdish HD')).toBe(Country.KURDISTAN)
    expect(group('┃NL┃ SPORT')).toBe(Country.NETHERLANDS)
    expect(group('┃BE┃ VLAAMS')).toBe(Country.BELGIUM)
    expect(group('┃NL┃ ENGLISH PREMIER LEAGUE')).toBe(Country.NETHERLANDS)
    // A competition says where the matches are, not who shows them; without a label in front it is all there is.
    expect(group('NL┃ KIJK SAUDI PRO LEAGUE')).toBe(Country.NETHERLANDS)
    expect(group('┃NL┃ SPANISH LA LIGA')).toBe(Country.NETHERLANDS)
    expect(group('SAUDI PRO LEAGUE')).toBe(Country.ofCategory('SAUDI ARABIA'))
    expect(group('┃NL┃ TURKS NU TE ZIEN')).toBe(Country.TURKEY)
    expect(group('4K Channels')).toBeNull()
  })

  /** Radio stations without a country are no TV channels; a country's own radio group stays. */
  it('radioWithoutACountryIsLeftOut', () => {
    expect(['RADIO', 'Radio Stations', 'IR | Radio', 'Radiology Channel'].map((n) => Categories.live(n).radio)).toEqual([true, true, false, false])
  })

  it('readsTheLabelInFrontOfAChannel', () => {
    const label = (name: string): [Country | null, string] => {
      const l = ChannelLabel.of(name)
      return [l.country, l.rest]
    }
    expect(label('IR: GEM TV')).toEqual([Country.IRAN, 'GEM TV'])
    expect(label('Dz| Canal Algérie')).toEqual([Country.ALGERIA, 'Canal Algérie'])
    expect(label('Af | DSTV: Novela')).toEqual([Country.AFRICA, 'Novela'])
    expect(label('Sport | Ar: beIN 1')).toEqual([Country.ARAB_WORLD, 'beIN 1'])
    expect(label('Ex-Yu | Hr: HRT 1')).toEqual([Country.CROATIA, 'HRT 1'])
    expect(label('Cops: Reloaded')).toEqual([null, 'Cops: Reloaded'])
    expect(Titles.channel('IR: GEM TV HD')).toBe('GEM TV HD')
    expect(Titles.channel('Nl: NPO 1')).toBe('NPO 1')
    expect(Titles.channel('CSI: Miami')).toBe('CSI: Miami')
    expect(Titles.isDivider('✦●✦ Nl: Sport ✦●✦')).toBe(true)
  })

  it('aChannelGoesByItsGroupThenItsLabelThenItsBrand', () => {
    const sorted = new ProviderProfile(false, true)
    const of = (group: string, name: string, p = sorted): Country => Categories.countryOf(Categories.live(group), name, new ContentPrefs(), p)
    expect(of('Iran', 'Manoto')).toBe(Country.IRAN)
    expect(of('VIP Sports', 'Spt-VIP | UK: Sky')).toBe(Country.UK)
    expect(of('4K Channels', 'beIN Sports 1')).toBe(Country.ARAB_WORLD)
    expect(of('4K Channels', 'HBO Live')).toBe(Country.INTERNATIONAL)
    // A provider that sorts by topic only: everything is simply the viewer's.
    expect(of('Sports', 'ESPN 1', new ProviderProfile(false))).toBe(Country.NETHERLANDS)
  })

  it('aSubtitledOrDubbedGroupIsInTheProvidersOwnLanguage', () => {
    const profile = ProviderProfile.of(persianVod, ['Iran', 'Netherlands', 'France'])
    expect(profile.base).toBe(Language.PERSIAN)
    const dub = Categories.classify('2026 Movies (Dub)', persian, profile)
    expect([dub.lang, dub.language, dub.mark]).toEqual([0, Language.PERSIAN, Mark.DUB])
    expect(Categories.classify('2026 Movies (Sub)', persian, profile).mark).toBe(Mark.SUB)
    expect(Categories.classify('Turkish Movies', persian, profile).lang).toBeNull()
    // Of no use to someone who does not understand Persian: the subtitles cannot be switched off either.
    const dutch = new ContentPrefs()
    expect(Categories.classify('2026 Movies (Dub)', dutch, profile).lang).toBeNull()
    expect(Categories.classify('2026 Movies (Sub)', dutch, profile).lang).toBeNull()
    expect(Categories.classify('Popular Movies', dutch, profile).lang).toBe(0)
    expect(Categories.classify('Irani New Movies', dutch, profile).lang).toBeNull()
  })

  it('cleansNamesOfAPersianProvider', () => {
    const clean = (n: string): unknown[] => {
      const c = Titles.clean(n)
      return [c.name, c.year, c.mark]
    }
    expect(clean('Half Man (2026) ᵈᵘᵇ - نیمه مرد')).toEqual(['Half Man', 2026, Mark.DUB])
    expect(clean('Hercai (2019~2021) ˢᵘᵇ - هرجایی')).toEqual(['Hercai', 2019, Mark.SUB])
    expect(clean('Klute (1971) - کلوت')).toEqual(['Klute', 1971, null])
    expect(clean('معین')).toEqual(['معین', null, null])
    for (const n of ['FBI: Most Wanted', 'DE KAMPIOENEN', 'IT Chapter Two', '12.12: The Day', '3-Iron']) expect(Titles.clean(n).name).toBe(n)
    expect(Titles.clean('12. The Matrix (1999)', true).name).toBe('The Matrix')
  })

  it('theOrderDecidesWhichLanguageComesFirst', () => {
    expect([persian.rank(Language.PERSIAN), persian.rank(Language.ENGLISH), persian.rank(Language.DUTCH)]).toEqual([0, 1, null])
    // Flemish belongs to Dutch, but only when it was chosen; Dutch always suits a Fleming.
    expect(new ContentPrefs().rank(Language.FLEMISH)).toBe(0)
    expect(new ContentPrefs([Language.DUTCH]).rank(Language.FLEMISH)).toBeNull()
    expect(new ContentPrefs().rank(Language.ENGLISH)).toBe(1)
  })

  it('oldSettingsBecomeTheLists', () => {
    const p = ContentPrefs.legacy(Language.DUTCH, true, true, false)
    expect(p.languages).toEqual([Language.DUTCH, Language.FLEMISH, Language.ENGLISH])
    expect(p.storedTv).toBe('NL,BE,UK:sport')
    expect(ContentPrefs.legacy(Language.DUTCH, false, true, false).languages).not.toContain(Language.FLEMISH)
    expect(ContentPrefs.legacy(Language.DUTCH, true, true, true).storedTv.split(',')).toContain('UK')
  })

  it('theListsAreStoredAndReadBack', () => {
    const p = new ContentPrefs([Language.PERSIAN, Language.ENGLISH], [new TvCountry(Country.IRAN), new TvCountry(Country.UK, true), new TvCountry(Country.KURDISTAN)])
    expect([p.storedLanguages, p.storedTv]).toEqual(['PERSIAN,ENGLISH', 'IR,UK:sport,KURDISTAN'])
    const back = new ContentPrefs().with(p.storedLanguages, p.storedTv)
    expect([back.storedLanguages, back.storedTv]).toEqual([p.storedLanguages, p.storedTv])
    // Nothing stored, or nothing that is known any more: what there was.
    expect(new ContentPrefs().with(null, null).equals(new ContentPrefs())).toBe(true)
    expect(new ContentPrefs().with('NOPE', 'XX').equals(new ContentPrefs())).toBe(true)
  })

  /** A favourite keeps pointing at its channel, whatever the lists say now. */
  it('channelsKeepTheirNumbers', () => {
    const p = new ContentPrefs()
    expect([Country.NETHERLANDS, Country.BELGIUM, Country.UK, Country.IRAN].map((c) => p.prefix(c))).toEqual(['0', '1', '2', 'IR'])
    for (const c of Country.entries) {
      expect(p.countryOf(p.prefix(c) + '/x')).toBe(c)
      expect(Country.stored(c.code)).toBe(c)
    }
    expect(p.moved('2', Country.USA)).toBe(true)
    expect(p.moved('2', Country.IRAN)).toBe(false)
  })

  it('noTwoCountriesShareALabel', () => {
    const all = ([] as string[]).concat(...Country.entries.map((it) => it.codes))
    expect(new Set(all).size).toBe(all.length)
  })
})
