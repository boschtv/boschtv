// Port of ChannelKindTest.kt and ChannelReachTest.kt.
import { describe, expect, it } from 'vitest'
import { ChannelCopies } from './ChannelCopies'
import { ChannelKind, ChannelKinds } from './ChannelKind'
import { ChannelReach } from './ChannelReach'
import { GuideGenre } from './GuideGenre'
import { Country } from './Country'

const kind = (name: string, groups: string[] = [], guide: number[] = []): ChannelKind => ChannelKinds.of(name, groups, guide)

describe('ChannelKindTest', () => {
  it('namesSayWhatAChannelIs', () => {
    expect(kind('Ziggo Sport 2')).toBe(ChannelKind.SPORT)
    expect(kind('ESPN 4')).toBe(ChannelKind.SPORT)
    expect(kind('Nick Jr')).toBe(ChannelKind.KIDS)
    expect(kind('Disney Channel')).toBe(ChannelKind.KIDS)
    expect(kind('Discovery')).toBe(ChannelKind.DOCS)
    expect(kind('NPO Politiek en Nieuws')).toBe(ChannelKind.NEWS)
    expect(kind('Film1 Premiere')).toBe(ChannelKind.FILMS)
    expect(kind('Viaplay PPV 3')).toBe(ChannelKind.EVENTS)
  })

  it('aChannelOfEverythingIsGeneral', () => {
    expect(kind('NPO 1', ['Nederland', 'Nederland Ultra', 'Basis TV+'])).toBe(ChannelKind.GENERAL)
    expect(kind('RTL 4', [], [GuideGenre.NEWS, GuideGenre.FILM, GuideGenre.REALITY, GuideGenre.SERIES, GuideGenre.NEWS])).toBe(ChannelKind.GENERAL)
  })

  it('theGuideDecidesWhenTheNameDoesNot', () => {
    const films = [1, 2, 3, 4, 5, 6].map(() => GuideGenre.FILM).concat(GuideGenre.NEWS)
    expect(kind('Channel 7', [], films)).toBe(ChannelKind.FILMS)
  })

  it('aProviderListHelpsLast', () => {
    expect(kind('Pebble', ['Jeugd'])).toBe(ChannelKind.KIDS)
    expect(kind('Love Earth', ['Natuur'])).toBe(ChannelKind.DOCS)
    expect(kind('Watch 3', ['Espn Watch'])).toBe(ChannelKind.SPORT)
  })

  it('dutchChannelsKeepTheirNumbers', () => {
    expect(ChannelKinds.dutchNumber('NPO 1 FHD')).toBe(1)
    expect(ChannelKinds.dutchNumber('RTL 4 4K')).toBe(4)
    expect(ChannelKinds.dutchNumber('NET 5')).toBe(9)
    expect(ChannelKinds.dutchNumber('RTL 4 +1')).toBeNull()
  })

  it('plainMtvIsNotAMusicChannel', () => {
    expect(ChannelKinds.fromName('MTV')).toBeNull()
    expect(ChannelKinds.fromName('MTV Hits')).toBe(ChannelKind.MUSIC)
    expect(ChannelKinds.fromName('MTV 80s')).toBe(ChannelKind.MUSIC)
  })

  it('mainChannelsAreOrdinaryWhateverTheGuideSays', () => {
    const news = Array.from({ length: 10 }, () => GuideGenre.NEWS)
    const docs = Array.from({ length: 10 }, () => GuideGenre.DOCUMENTARY)
    expect(kind('NL: NPO 1 HD', [], news)).toBe(ChannelKind.GENERAL)
    expect(kind('NPO 2', [], docs)).toBe(ChannelKind.GENERAL)
    expect(kind('Some Channel', [], news)).toBe(ChannelKind.NEWS)
  })
})

describe('ChannelReachTest', () => {
  const rank = (country: Country, name: string): number | null => ChannelReach.rank(country, ChannelCopies.key(name))

  it('theMostWatchedComeFirstWhateverTheProviderCallsThem', () => {
    expect(rank(Country.NETHERLANDS, 'NPO 1 FHD')).toBe(0)
    expect(rank(Country.NETHERLANDS, 'RTL 4 HD') as number).toBeLessThan(rank(Country.NETHERLANDS, 'SBS 6 4K') as number)
    expect(rank(Country.NETHERLANDS, 'Ziggo Sport 8K') as number).toBeLessThan(rank(Country.NETHERLANDS, 'Ziggo Sport 2') as number)
    expect(rank(Country.BELGIUM, 'Eén HD')).toBe(0)
    expect(rank(Country.NETHERLANDS, 'Bar Fight TV')).toBeNull()
  })
})
