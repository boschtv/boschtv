// Port of ChannelCopiesTest.kt.
import { describe, expect, it } from 'vitest'
import { ChannelCopies } from './ChannelCopies'

describe('ChannelCopiesTest', () => {
  it('copiesOfAChannelShareOneKey', () => {
    const key = ChannelCopies.key('NPO 1')
    for (const n of ['NPO 1 HD', 'NPO 1 FHD', 'NPO1 4K', 'NPO 1 SD', 'NPO 1 HEVC', 'NPO 1 HD (B)', 'NPO 1 ᴴᴰ', 'NPO 1 ꜰʜᴅ', 'NPO 1 Full HD', 'NPO 1 HD H.265', 'NPO 1 50 FPS', 'npo 1 uhd', 'NPO 1 HD RAW', 'NPO 1 HD backup', 'NPO 1 1080p']) {
      expect(ChannelCopies.key(n), n).toBe(key)
    }
  })

  it('aPlusAfterTheQualityIsStillTheSameChannel', () => {
    expect(ChannelCopies.key('ESPN 2 8K+ UHD')).toBe(ChannelCopies.key('ESPN 2'))
    expect(ChannelCopies.base('ESPN 2 8K+ UHD')).toBe('ESPN 2')
    expect(ChannelCopies.quality('ESPN 2 8K+ UHD').tier).toBe(5)
  })

  it('aChannelWithAndWithoutItsOneIsOneChannel', () => {
    const f = (n: string): string => ChannelCopies.family('0', n)
    const one = ChannelCopies.numberOne([[f('ESPN FHD'), 'espn.nl'], [f('ESPN 1 HD'), 'espn.nl'], [f('NPO 1'), 'npo1.nl'], [f('NPO'), 'npo.nl']])
    expect(one).toEqual(new Map([[f('ESPN'), f('ESPN 1')]]))
  })

  it('differentChannelsStayApart', () => {
    expect(ChannelCopies.key('RTL 4')).not.toBe(ChannelCopies.key('RTL 4 +1'))
    expect(ChannelCopies.key('NPO 1')).not.toBe(ChannelCopies.key('NPO 2'))
    expect(ChannelCopies.key('Plan')).not.toBe(ChannelCopies.key('Plan B'))
    expect(ChannelCopies.key('Ziggo Sport')).not.toBe(ChannelCopies.key('Ziggo Sport 2'))
  })

  it('theNameShownLeavesOutWhatOnlyOneCopySays', () => {
    expect(ChannelCopies.base('NPO 1 FHD')).toBe('NPO 1')
    expect(ChannelCopies.base('RTL 4 ᴴᴰ (B)')).toBe('RTL 4')
    expect(ChannelCopies.base('Ziggo Sport 2 Full HD HEVC')).toBe('Ziggo Sport 2')
    expect(ChannelCopies.base('Plan B HD')).toBe('Plan B')
    expect(ChannelCopies.base('NPO 1 | 4K')).toBe('NPO 1')
    // Nothing but a mark: the name as it was.
    expect(ChannelCopies.base('4K')).toBe('4K')
    // Group names merge the same way: "NL | HD" and "NL 4K" are one list.
    expect(ChannelCopies.base('NL 4K')).toBe(ChannelCopies.base('NL | HD'))
  })

  it('readsWhatACopyIs', () => {
    const uhd = ChannelCopies.quality('NPO 1 4K HEVC')
    expect(uhd.tier).toBe(4)
    expect(uhd.extras).toEqual(['HEVC'])
    expect(ChannelCopies.quality('NPO 1 Full HD').tier).toBe(3)
    expect(ChannelCopies.quality('NPO 1 SD').tier).toBe(1)
    expect(ChannelCopies.quality('NPO 1 HD (B)').backup).toBe(true)
    expect(ChannelCopies.label(ChannelCopies.quality('NPO 1 FHD 50fps'), 'Standard', 'backup')).toBe('Full HD · 50 fps')
    expect(ChannelCopies.label(ChannelCopies.quality('NPO 1'), 'Standard', 'backup')).toBe('Standard')
    expect(ChannelCopies.label(ChannelCopies.quality('NPO 1 HD (B)'), 'Standard', 'backup')).toBe('HD · backup')
  })

  it('mergesInTheOrderChannelsFirstAppear', () => {
    const names = ['NPO 1 HD', 'NPO 2 HD', 'NPO 1 4K', 'RTL 4 HD', 'NPO 2 SD']
    const merged = ChannelCopies.merge(names, (it) => it)
    expect(merged.map((it) => it.name)).toEqual(['NPO 1', 'NPO 2', 'RTL 4'])
    expect((merged[0] as { copies: string[] }).copies).toEqual(['NPO 1 HD', 'NPO 1 4K'])
  })

  it('aScopeKeepsSameNamedChannelsApart', () => {
    const merged = ChannelCopies.merge(['nl:Discovery HD', 'en:Discovery HD'], (it) => it.substring(it.indexOf(':') + 1), (it) => it.substring(0, it.indexOf(':')))
    expect(merged.length).toBe(2)
  })

  it('picksTheBestTheScreenShowsFirst', () => {
    const copies = ['NPO 1 SD', 'NPO 1 4K', 'NPO 1 HD', 'NPO 1 FHD', 'NPO 1 FHD (B)']
    const id = (s: string): string => s
    // A Full HD screen: Full HD first, the 4K copy only after everything else that fits.
    expect(ChannelCopies.order(copies, id, 3)).toEqual(['NPO 1 FHD', 'NPO 1 FHD (B)', 'NPO 1 HD', 'NPO 1 SD', 'NPO 1 4K'])
    // A 4K screen: the 4K copy first.
    expect(ChannelCopies.order(copies, id, 4)[0]).toBe('NPO 1 4K')
    // The viewer chose HD elsewhere: HD first on this channel too.
    expect(ChannelCopies.order(copies, id, 4, 2)[0]).toBe('NPO 1 HD')
    // An unlabelled copy counts as HD, after one that says HD.
    expect(ChannelCopies.order(['NPO 1', 'NPO 1 HD'], id, 3)).toEqual(['NPO 1 HD', 'NPO 1'])
  })
})
