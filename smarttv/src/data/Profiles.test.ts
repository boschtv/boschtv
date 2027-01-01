import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { Scope } from '../kit/scope'
import { Texts } from '../ui/Texts'
import { ProfileEntity, UserDatabase } from './db/UserDatabase'
import { MemoryStorage, Prefs } from './Prefs'
import { Profiles } from './Profiles'

beforeAll(() => Texts.init('en'))
const tick = () => new Promise((r) => setTimeout(r, 5))

async function make() {
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
  const db = await UserDatabase.create()
  const prefs = new Prefs(new MemoryStorage())
  const profiles = new Profiles(db, prefs, new Scope())
  await tick()
  return { db, prefs, profiles }
}

describe('Profiles', () => {
  it('always has a first profile, made on a first start', async () => {
    const { profiles } = await make()
    expect(profiles.all.value.map((p) => [p.id, p.name])).toEqual([[1, 'Me']])
    expect((await profiles.id())).toBe(1)
    expect(profiles.active.value!.id).toBe(1)
  })

  it('does not add a first profile when there already is one', async () => {
    ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
    const db = await UserDatabase.create()
    await db.profiles().insert(ProfileEntity({ id: 4, name: 'Mine', avatar: 'x', color: 1 }))
    const profiles = new Profiles(db, new Prefs(new MemoryStorage()), new Scope())
    await tick()
    expect(profiles.all.value.map((p) => p.id)).toEqual([4])
  })

  it('saves, trims the name to 20 characters, selects and falls back to the first when the chosen one is gone', async () => {
    const { profiles } = await make()
    const id = await profiles.save(ProfileEntity({ name: '  ' + 'x'.repeat(30) + '  ', avatar: 'y', color: 2 }))
    expect(id).toBe(2)
    expect(profiles.all.value[1].name).toBe('x'.repeat(20))
    await profiles.select(2)
    expect(profiles.active.value!.id).toBe(2)
    await profiles.save({ ...profiles.all.value[1], name: 'Kid', kids: true })
    expect(profiles.active.value!.kids).toBe(true)
    await profiles.delete(2)
    expect(profiles.active.value!.id).toBe(1) // 2 is gone: the first one
  })

  it('removes everything a profile made, and never the last profile', async () => {
    const { profiles, db } = await make()
    const kid = await profiles.save(ProfileEntity({ name: 'Kid', avatar: 'k', color: 0 }))
    const lib = db.library()
    await lib.addToList({ profileId: kid, titleKey: 'a', addedAt: 1 })
    await lib.rate({ profileId: kid, titleKey: 'a', liked: true, at: 1 })
    await lib.hide({ profileId: kid, titleKey: 'a', at: 1 })
    await lib.addFavorite({ profileId: kid, channel: 'c', epgId: null, addedAt: 1 })
    await lib.addToList({ profileId: 1, titleKey: 'keep', addedAt: 1 })
    await profiles.delete(kid)
    expect(await lib.myList(kid)).toEqual([])
    expect(await lib.ratings(kid)).toEqual([])
    expect(await lib.hidden(kid)).toEqual([])
    expect(await lib.favorites(kid)).toEqual([])
    expect(await lib.myList(1)).toEqual(['keep'])
    await profiles.delete(1) // the last one cannot go
    expect(await profiles.ids()).toEqual([1])
  })

  it('knows a profile by the same id after a change, and remembers one that was deleted', async () => {
    const { profiles, db } = await make()
    const kid = await profiles.save(ProfileEntity({ name: 'Kid', avatar: 'k', color: 0, createdAt: 5 }))
    const before = profiles.all.value.find((p) => p.id === kid)!
    await profiles.save({ ...before, name: 'Big kid' })
    const after = profiles.all.value.find((p) => p.id === kid)!
    expect(after.syncId).toBe(before.syncId)
    expect(after.syncId).not.toBe(profiles.all.value.find((p) => p.id === 1)!.syncId)
    expect(after.changedAt).toBeGreaterThan(5)
    await db.library().noteRemoved({ profileId: kid, kind: 'list', what: 'a', at: 1 })
    await profiles.delete(kid)
    expect(await db.library().removed(kid)).toEqual([])
    expect((await db.library().removed(0)).map((r) => [r.kind, r.what])).toEqual([['profile', before.syncId]])
    await profiles.delete(1) // the last one cannot go, so nothing is remembered either
    expect((await db.library().removed(0)).length).toBe(1)
  })

  it('puts a profile in another place, which a new name does not undo and a new profile does not disturb', async () => {
    const { profiles } = await make()
    for (const name of ['A', 'B', 'C']) await profiles.save(ProfileEntity({ name, avatar: 'x', color: 0 }))
    const names = () => profiles.all.value.map((p) => p.name)
    const id = (name: string) => profiles.all.value.find((p) => p.name === name)!.id
    expect(names()).toEqual(['Me', 'A', 'B', 'C'])
    await profiles.move(id('B'), 1)
    expect(names()).toEqual(['B', 'Me', 'A', 'C'])
    await profiles.move(id('B'), 3)
    expect(names()).toEqual(['Me', 'A', 'B', 'C'])
    await profiles.move(id('Me'), 99)
    expect(names()).toEqual(['A', 'B', 'C', 'Me'])
    await profiles.save({ ...profiles.all.value[0], name: 'Z' })
    await profiles.save(ProfileEntity({ name: 'New', avatar: 'x', color: 0 }))
    expect(names()).toEqual(['Z', 'B', 'C', 'Me', 'New'])
  })

  it('shows an order that is being made, with a profile that came in meanwhile at the end', async () => {
    const { profiles } = await make()
    for (const name of ['A', 'B']) await profiles.save(ProfileEntity({ name, avatar: 'x', color: 0 }))
    const list = profiles.all.value
    const [me, a, b] = list.map((p) => p.id)
    expect(Profiles.arranged(list, [b, me]).map((p) => p.id)).toEqual([b, me, a])
    expect(Profiles.arranged(list, [a, 99, b, me]).map((p) => p.id)).toEqual([a, b, me])
  })

  it('another order does not change who is watching, also when nobody was ever chosen', async () => {
    const { profiles } = await make()
    const kid = await profiles.save(ProfileEntity({ name: 'Kid', avatar: 'k', color: 0 }))
    await profiles.move(kid, 1)
    expect(profiles.all.value.map((p) => p.id)).toEqual([kid, 1])
    expect(profiles.active.value!.id).toBe(1)
    await profiles.select(kid)
    await profiles.move(kid, 2)
    expect(profiles.active.value!.id).toBe(kid)
  })

  it('waits for the first profile on a cold start', async () => {
    ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
    const db = await UserDatabase.create()
    const profiles = new Profiles(db, new Prefs(new MemoryStorage()), new Scope())
    expect(await profiles.id()).toBe(1)
  })
})
