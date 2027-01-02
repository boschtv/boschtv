import 'fake-indexeddb/auto'
import { describe, it, expect, vi } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { IdbQuotaError, openIdb, type OpenOptions } from './idb'

let counter = 0
const fresh = (extra: Partial<OpenOptions> = {}): OpenOptions => ({
  name: 'test-' + counter++,
  version: 1,
  stores: [
    { name: 'rows', keyPath: 'id' },
    { name: 'pairs', keyPath: ['a', 'b'] },
    { name: 'blobs' },
  ],
  ...extra,
})

describe('idb', () => {
  it('puts, gets, lists in key order, deletes and clears', async () => {
    const db = await openIdb(fresh())
    expect(db.persistent).toBe(true)
    await db.put('rows', { id: 2, name: 'b' })
    await db.putMany('rows', [{ id: 3, name: 'c' }, { id: 1, name: 'a' }])
    expect(await db.get('rows', 1)).toEqual({ id: 1, name: 'a' })
    expect(await db.get('rows', 9)).toBeUndefined()
    expect((await db.getAll<{ id: number }>('rows')).map((r) => r.id)).toEqual([1, 2, 3])
    expect((await db.getRange<{ id: number }>('rows', 2, 3)).map((r) => r.id)).toEqual([2, 3])
    expect(await db.count('rows')).toBe(3)
    await db.deleteMany('rows', [1, 2])
    expect(await db.count('rows')).toBe(1)
    await db.clear('rows')
    expect(await db.count('rows')).toBe(0)
    await db.put('blobs', { x: 1 }, 'k')
    expect(await db.get('blobs', 'k')).toEqual({ x: 1 })
  })

  it('keeps compound keys apart', async () => {
    const db = await openIdb(fresh())
    await db.putMany('pairs', [{ a: 1, b: 'x', v: 1 }, { a: 1, b: 'y', v: 2 }, { a: 1, b: 'x', v: 3 }])
    expect((await db.getAll<{ v: number }>('pairs')).map((r) => r.v)).toEqual([3, 2])
    expect(await db.get('pairs', [1, 'y'])).toEqual({ a: 1, b: 'y', v: 2 })
  })

  it('runs several stores in one transaction', async () => {
    const db = await openIdb(fresh())
    await db.put('rows', { id: 1 })
    await db.batch([{ op: 'clear', store: 'rows' }, { op: 'put', store: 'rows', values: [{ id: 5 }, { id: 6 }] }, { op: 'put', store: 'pairs', values: [{ a: 1, b: 2 }] }])
    expect((await db.getAll<{ id: number }>('rows')).map((r) => r.id)).toEqual([5, 6])
    expect(await db.count('pairs')).toBe(1)
  })

  it('upgrades: new stores appear, old data stays, upgrade() runs with the old version', async () => {
    const first = fresh()
    const a = await openIdb(first)
    await a.put('rows', { id: 1 })
    a.close()
    const seen: number[] = []
    const b = await openIdb({
      ...first,
      version: 2,
      stores: [...first.stores, { name: 'more', keyPath: 'k' }],
      upgrade: (_tx, old) => {
        seen.push(old)
      },
    })
    expect(seen).toEqual([1])
    expect(await b.get('rows', 1)).toEqual({ id: 1 })
    await b.put('more', { k: 'z' })
    expect(await b.count('more')).toBe(1)
  })

  it('a newer app closes this connection instead of blocking it', async () => {
    const first = fresh()
    const onVersionChange = vi.fn()
    const a = await openIdb({ ...first, onVersionChange })
    const b = await openIdb({ ...first, version: 2 })
    expect(onVersionChange).toHaveBeenCalledTimes(1)
    expect(b.persistent).toBe(true)
    await expect(a.get('rows', 1)).rejects.toThrow(/closed/)
  })

  it('tells when a second connection holds up an upgrade (blocked)', async () => {
    const first = fresh()
    const a = await openIdb(first)
    // A connection that does not give way, like an old tab.
    ;(a as unknown as { db: IDBDatabase }).db.onversionchange = null
    const onBlocked = vi.fn()
    const pending = openIdb({ ...first, version: 2, onBlocked })
    await new Promise((r) => setTimeout(r, 20))
    expect(onBlocked).toHaveBeenCalled()
    a.close()
    expect((await pending).persistent).toBe(true)
  })

  it('opens what a newer version of the app already upgraded', async () => {
    const first = fresh()
    const b = await openIdb({ ...first, version: 2, stores: [...first.stores, { name: 'more', keyPath: 'k' }] })
    await b.put('rows', { id: 1 })
    b.close()
    const a = await openIdb(first)
    expect(a.persistent).toBe(true)
    expect(await a.get('rows', 1)).toEqual({ id: 1 })
    a.close()
    // Not one that misses a table this version needs.
    const c = await openIdb({ ...first, stores: [...first.stores, { name: 'other', keyPath: 'k' }] })
    expect(c.persistent).toBe(false)
  })

  it('falls back to memory, and says why, when IndexedDB is not there', async () => {
    const real = globalThis.indexedDB
    ;(globalThis as { indexedDB?: unknown }).indexedDB = undefined
    try {
      const onFallback = vi.fn()
      const db = await openIdb({ ...fresh(), onFallback })
      expect(db.persistent).toBe(false)
      expect(db.fallbackReason).toMatch(/does not exist/)
      expect(onFallback).toHaveBeenCalledTimes(1)
      await db.putMany('rows', [{ id: 2 }, { id: 1 }])
      await db.put('pairs', { a: 1, b: 'x' })
      expect((await db.getAll<{ id: number }>('rows')).map((r) => r.id)).toEqual([1, 2])
      expect(await db.get('pairs', [1, 'x'])).toEqual({ a: 1, b: 'x' })
      await db.batch([{ op: 'delete', store: 'rows', keys: [1] }])
      expect(await db.count('rows')).toBe(1)
    } finally {
      globalThis.indexedDB = real
    }
  })

  it('falls back when opening throws', async () => {
    const real = globalThis.indexedDB
    ;(globalThis as { indexedDB?: unknown }).indexedDB = {
      open() {
        throw new Error('SecurityError: denied')
      },
    }
    try {
      const db = await openIdb(fresh())
      expect(db.persistent).toBe(false)
      expect(db.fallbackReason).toMatch(/denied/)
    } finally {
      globalThis.indexedDB = real
    }
  })

  it('reports a full disk as IdbQuotaError', async () => {
    const db = await openIdb(fresh())
    const raw = (db as unknown as { db: IDBDatabase }).db
    const spy = vi.spyOn(raw, 'transaction').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    await expect(db.put('rows', { id: 1 })).rejects.toBeInstanceOf(IdbQuotaError)
    spy.mockRestore()
    await db.put('rows', { id: 1 })
    expect(await db.count('rows')).toBe(1)
  })

  it('a fresh factory starts empty (data is per factory)', async () => {
    const o = fresh()
    const a = await openIdb(o)
    await a.put('rows', { id: 1 })
    a.close()
    ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
    const b = await openIdb(o)
    expect(await b.count('rows')).toBe(0)
  })
})
