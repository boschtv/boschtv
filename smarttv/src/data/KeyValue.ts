/**
 * A small key-value store for data that is neither the catalog nor something a person made: the files the
 * app keeps in its own folder on Android (the free guide's downloads). Values are anything IndexedDB can
 * hold (JSON, text, a Uint8Array). [MemoryKeyValue] is the same without a disk, for tests and for a TV
 * where IndexedDB is switched off (then what was kept is gone when the app closes, as the catalog is).
 */
import { openIdb, type Idb } from '../kit/idb'

export interface KeyValue {
  get<T>(key: string): Promise<T | null>
  set(key: string, value: unknown): Promise<void>
  remove(key: string): Promise<void>
}

const STORE = 'kv'

export class IdbKeyValue implements KeyValue {
  private constructor(private readonly idb: Idb) {}

  /** Opens (or creates) the store called [name]. Never fails: at worst it keeps things in memory. */
  static async open(name: string = 'boschtv-kv'): Promise<IdbKeyValue> {
    return new IdbKeyValue(await openIdb({ name, version: 1, stores: [{ name: STORE }] }))
  }

  /** Over a database that is open already (tests give a memory one). */
  static over(idb: Idb): IdbKeyValue {
    return new IdbKeyValue(idb)
  }

  async get<T>(key: string): Promise<T | null> {
    const v = await this.idb.get<T>(STORE, key)
    return v === undefined ? null : v
  }

  async set(key: string, value: unknown): Promise<void> {
    await this.idb.put(STORE, value, key)
  }

  async remove(key: string): Promise<void> {
    await this.idb.delete(STORE, key)
  }
}

export class MemoryKeyValue implements KeyValue {
  private readonly map = new Map<string, unknown>()

  async get<T>(key: string): Promise<T | null> {
    return this.map.has(key) ? (this.map.get(key) as T) : null
  }

  async set(key: string, value: unknown): Promise<void> {
    this.map.set(key, value)
  }

  async remove(key: string): Promise<void> {
    this.map.delete(key)
  }
}
