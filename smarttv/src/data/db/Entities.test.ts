import { describe, expect, it } from 'vitest'
import { bitAnd, bitAndNot, bitOr, bitsOverlap } from './Bits'
import { TitleCore, fingerprint, fingerprintLong } from './Entities'

/** LighterSyncTest: the fingerprint that decides which titles a catalog update writes. */
describe('fingerprint', () => {
  // Genre.ACTION.bit is 1 shl 0 in Taxonomy.kt.
  const core = TitleCore({
    key: 'm:t603', kind: 0, sourceId: 12, name: 'The Matrix', search: 'the matrix', year: 1999,
    poster: 'https://img/p.jpg', container: 'mkv', addedTs: 1_700_000_000, rating: 7.9, lang: 0,
    pGenres: 1, services: 0, flags: 0, topRank: 0, alts: null, pPlot: null, pBackdrop: null, gen: 1,
  })

  it('fingerprintIgnoresWhenItWasSeen', () => {
    expect(fingerprint(core)).toBe(fingerprint({ ...core, gen: 999 }))
    expect(fingerprint(core)).toBe(fingerprint({ ...core, coreHash: 42 }))
    expect(fingerprint(core)).not.toBe(0)
  })

  it('fingerprintChangesWithWhatTheProviderSays', () => {
    const h = fingerprint(core)
    expect(fingerprint({ ...core, sourceId: 13 })).not.toBe(h)
    expect(fingerprint({ ...core, poster: 'https://img/q.jpg' })).not.toBe(h)
    expect(fingerprint({ ...core, pGenres: 0 })).not.toBe(h)
    expect(fingerprint({ ...core, alts: '14;mkv;en' })).not.toBe(h)
    expect(fingerprint({ ...core, topRank: 3 })).not.toBe(h)
    expect(fingerprint({ ...core, rating: 8.0 })).not.toBe(h)
  })

  it('fingerprintIsStableBetweenRuns', () => {
    expect(fingerprint(core)).toBe(fingerprint({ ...core }))
    // The very number the Kotlin test pins (7808447895933388613L): same text, same hash, bit for bit.
    expect(fingerprintLong(core)).toBe('7808447895933388613')
    // And the number kept in the database is its low 53 bits.
    expect(fingerprint(core)).toBe(Number(BigInt('7808447895933388613') & ((BigInt(1) << BigInt(53)) - BigInt(1))))
  })
})

describe('bit masks wider than 32 bits', () => {
  const hi = 2 ** 40
  it('and, or and and-not keep the upper bits', () => {
    expect(bitAnd(hi + 5, hi + 3)).toBe(hi + 1)
    expect(bitOr(hi, 6)).toBe(hi + 6)
    expect(bitAndNot(hi + 7, hi + 2)).toBe(5)
    expect(bitsOverlap(hi, hi + 1)).toBe(true)
    expect(bitsOverlap(hi, 1)).toBe(false)
    expect(bitsOverlap(0, 0)).toBe(false)
    expect(bitsOverlap(3, 2)).toBe(true)
    expect(bitOr(2 ** 31, 1)).toBe(2 ** 31 + 1)
  })
})
