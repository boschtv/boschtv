import { describe, expect, it } from 'vitest'
import { pictureSubs, splitByAudio, spokenIn } from './AudioSplit'
import { COPY, SAME, Version } from './Catalog'

const none = (): Set<string> => new Set()
const all4k = (): boolean => true

describe('AudioSplitTest', () => {
  const sub = new Version(1, null, 'sub:fa')
  const dub = new Version(2, null, 'dub:fa')
  const dub4k = new Version(3, null, COPY, 'dub:fa 4K')
  const original = new Version(4, null, 'original')

  it('aDubIsAnotherSoundAndItsCopiesAreItsVersions', () => {
    const all = [sub, dub, dub4k, original]
    // The original sound plays: its copies are the versions, the dub is one line, in its sharpest copy.
    expect(splitByAudio(all, 0, null, [], none, ['fas', 'eng'], all4k)).toEqual({ versions: [0, 3], others: [{ at: 2, lang: 'fas' }] })
    // A screen without 4K gets the regular one.
    expect(splitByAudio(all, 0, null, [], none, ['fas'], () => false).others).toEqual([{ at: 1, lang: 'fas' }])
    // The dub plays: the other way around.
    expect(splitByAudio(all, 1, 'fas', ['fas'], none, ['fas'], all4k)).toEqual({ versions: [1, 2], others: [{ at: 0, lang: null }] })
  })

  it('aLanguageIsOneLineWhetherATrackOrAFile', () => {
    const all = [new Version(1, null, 'nl'), new Version(2, null, '4K', SAME), new Version(3, null, 'en'), new Version(4, null, COPY, 'en 4K')]
    expect(splitByAudio(all, 0, 'nld', ['nld'], none, ['nld', 'eng'], all4k)).toEqual({ versions: [0, 1], others: [{ at: 3, lang: 'eng' }] })
    // The Dutch file has English sound as well: no second line for it.
    expect(splitByAudio(all, 0, 'nld', ['nld', 'eng'], none, ['nld', 'eng'], all4k).others).toEqual([])
    // That track plays: the English files are copies of what is heard.
    expect(splitByAudio(all, 0, 'eng', ['nld', 'eng'], none, ['nld', 'eng'], all4k)).toEqual({ versions: [0, 1, 2, 3], others: [] })
  })

  it('whatAFileTurnedOutToHaveBeatsWhatTheProviderSays', () => {
    const all = [new Version(1, null, 'nl'), new Version(2, null, 'en'), new Version(3, null, COPY, 'multi')]
    const heard = (i: number): Set<string> => new Set([['eng'], ['eng'], ['eng', 'nld', 'fra']][i])
    // "Dutch" with English sound: the same sound as the English one, and Dutch is in the one with several.
    expect(splitByAudio(all, 0, 'eng', ['eng'], heard, ['nld', 'eng'], all4k)).toEqual({ versions: [0, 1, 2], others: [{ at: 2, lang: 'nld' }] })
  })

  it('itsOwnSoundAndTheLanguageItWasMadeInAreOneLine', () => {
    const all = [sub, new Version(5, null, 'en'), dub]
    const mine = ['fas', 'eng']
    // Not known what it was made in: the subtitled copy and the English one stay apart.
    expect(splitByAudio(all, 0, null, [], none, mine, all4k)).toEqual({ versions: [0], others: [{ at: 1, lang: 'eng' }, { at: 2, lang: 'fas' }] })
    // An English film: one sound in two versions, whichever of them plays.
    const both = { versions: [0, 1], others: [{ at: 2, lang: 'fas' }] }
    expect(splitByAudio(all, 0, null, [], none, mine, all4k, 'eng')).toEqual(both)
    expect(splitByAudio(all, 1, 'eng', ['eng'], none, mine, all4k, 'eng')).toEqual(both)
    expect(splitByAudio(all, 2, 'fas', ['fas'], none, mine, all4k, 'eng')).toEqual({ versions: [2], others: [{ at: 0, lang: 'eng' }] })
    // A Korean one: English is a sound of its own.
    expect(splitByAudio(all, 0, null, [], none, mine, all4k, 'kor').others).toEqual([{ at: 1, lang: 'eng' }, { at: 2, lang: 'fas' }])
  })

  it('aDubWithTheOriginalSoundBesideItIsStillWhereTheDubIsHeard', () => {
    const heard = (i: number): Set<string> => new Set(i === 1 ? ['fas', 'eng'] : i === 0 ? ['eng'] : [])
    // Also for a viewer who does not follow Persian: the line does not go once the file has played.
    expect(splitByAudio([sub, dub], 0, 'eng', ['eng'], heard, ['nld', 'eng'], all4k, 'eng')).toEqual({ versions: [0, 1], others: [{ at: 1, lang: 'fas' }] })
  })

  it('subtitlesInThePictureAreAChoiceOfTheirOwn', () => {
    const plain = new Version(5, null, 'en')
    const sub4k = new Version(6, null, COPY, 'sub:fa 4K')
    const all = [sub, dub, dub4k, plain, sub4k]
    // Off: the plain English file first, then a dub that may have the original sound beside it.
    expect(pictureSubs(all, 0, [0, 3, 4], 'eng', none, none, all4k)).toEqual({ here: 'fa', alike: [0, 4], without: [3, 2, 1], others: [] })
    // The plain one plays: the subtitled picture is offered, in its sharpest copy.
    expect(pictureSubs(all, 3, [0, 3, 4], 'eng', none, none, all4k)).toEqual({ here: null, alike: [3], without: [], others: [{ at: 4, lang: 'fa' }] })
    expect(pictureSubs(all, 3, [0, 3, 4], 'eng', none, none, () => false).others).toEqual([{ at: 0, lang: 'fa' }])
    // Dubs that played and have no English: no way without them. The same while the sound is not known.
    const dubs = (i: number): Set<string> => new Set(i === 1 || i === 2 ? ['fas'] : [])
    expect(pictureSubs(all, 0, [0, 4], 'eng', dubs, none, all4k).without).toEqual([])
    expect(pictureSubs(all, 0, [0, 4], null, none, none, all4k).without).toEqual([])
    // A dub that turned out to have it is a version with this sound, without them.
    expect(pictureSubs([sub, dub], 0, [0, 1], 'eng', (i) => new Set(i === 1 ? ['fas', 'eng'] : ['eng']), none, all4k).without).toEqual([1])
  })

  it('aTrackIsNotInThePictureAndACopyIsWhatItsOriginalIs', () => {
    const all = [sub, new Version(7, null, COPY, ''), new Version(8, null, '4K', SAME), new Version(9, null, 'other')]
    expect(pictureSubs(all, 1, [0, 1, 2, 3], 'eng', none, none, all4k)).toEqual({ here: 'fa', alike: [0, 1, 2, 3], without: [], others: [] })
    // The file has Persian as a track after all: that is the one to switch off.
    expect(pictureSubs(all, 0, [0], 'eng', none, () => new Set(['fas']), all4k).here).toBeNull()
  })

  it('nothingPlaysYet', () => {
    expect(splitByAudio([sub, dub], -1, null, [], none, [], all4k)).toEqual({ versions: [0, 1], others: [] })
  })

  it('languageOfASound', () => {
    expect(['dub:fa', 'dub', 'en', 'original', null].map(spokenIn)).toEqual(['fas', 'nld', 'eng', null, null])
    expect(['original', '4K', 'sub:fa'].map((it) => new Version(1, null, it).sound)).toEqual(['original', null, 'original'])
  })
})
