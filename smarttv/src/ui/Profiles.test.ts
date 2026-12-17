import { describe, expect, it } from 'vitest'
import { avatarArt } from '../gen/assets'
import { ProfileEntity } from '../data/db/UserDatabase'
import { Avatars } from './Profiles'

describe('Avatars', () => {
  it('offers four illustrated sets of 16 first, then six emoji groups of 16', () => {
    expect(Avatars.groups.length).toBe(10)
    for (const g of Avatars.groups) expect(g.length).toBe(16)
    expect(Avatars.groups[0][0]).toBe('art:bottts/01')
    expect(Avatars.groups[1][15]).toBe('art:avataaars/16')
    expect(Avatars.groups[4][0]).toBe('🦊')
    expect(Avatars.emoji.length).toBe(160)
  })

  it('every illustrated avatar has its drawing in the build', () => {
    const arts = Avatars.emoji.filter((e) => e.indexOf('art:') === 0).map((e) => e.substring(4))
    expect(arts.length).toBe(64)
    for (const a of arts) expect(avatarArt).toContain(a)
  })

  it('finds the group of a stored avatar; the letter is the last tab', () => {
    expect(Avatars.groupOf('art:bottts/03')).toBe(0)
    expect(Avatars.groupOf('art:pixel-art/16')).toBe(3)
    expect(Avatars.groupOf('🍕')).toBe(7)
    expect(Avatars.groupOf(Avatars.LETTER)).toBe(10)
    expect(Avatars.groupOf('unknown')).toBe(0)
  })

  it('knows where an illustrated avatar is, and that an emoji has no file', () => {
    expect(Avatars.asset('art:fun-emoji/07')).toBe('gen/avatars/fun-emoji/07.svg')
    expect(Avatars.asset('🦊')).toBeNull()
    expect(Avatars.asset(Avatars.LETTER)).toBeNull()
  })

  it('has ten colours and wraps the index around', () => {
    expect(Avatars.colors).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(Avatars.brush(10)).toBe(Avatars.brush(0))
    expect(Avatars.brush(-1)).toBe(Avatars.brush(9))
    expect(Avatars.brush(0)).toBe('linear-gradient(to bottom right, #2979FF, #7C4DFF)')
  })

  it('a new profile starts with an avatar and a colour nobody has yet', () => {
    const taken = [ProfileEntity({ id: 1, name: 'A', avatar: 'art:bottts/01', color: 0 }), ProfileEntity({ id: 2, name: 'B', avatar: 'art:bottts/02', color: 1 })]
    const fresh = Avatars.fresh(taken)
    expect(fresh.id).toBe(0)
    expect(fresh.name).toBe('')
    expect(fresh.avatar).toBe('art:bottts/03')
    expect(fresh.color).toBe(2)
  })

  it('when everything is taken it still gives one of the choices', () => {
    const all = Avatars.emoji.map((e, i) => ProfileEntity({ id: i + 1, name: 'x', avatar: e, color: i % 10 }))
    const fresh = Avatars.fresh(all)
    expect(Avatars.emoji).toContain(fresh.avatar)
    expect(Avatars.colors).toContain(fresh.color)
  })
})
