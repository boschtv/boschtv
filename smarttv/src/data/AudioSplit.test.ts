import { describe, expect, it } from 'vitest'
import { splitByAudio, spokenIn } from './AudioSplit'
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

  it('nothingPlaysYet', () => {
    expect(splitByAudio([sub, dub], -1, null, [], none, [], all4k)).toEqual({ versions: [0, 1], others: [] })
  })

  it('languageOfASound', () => {
    expect(['dub:fa', 'dub', 'en', 'original', null].map(spokenIn)).toEqual(['fas', 'nld', 'eng', null, null])
    expect(['original', '4K', 'sub:fa'].map((it) => new Version(1, null, it).sound)).toEqual(['original', null, 'original'])
  })
})
