/**
 * Where downloaded versions are kept: each file once, under its sha256, and per version the list of its files.
 * Part of the agreement with the starter (versions.ts, BOOT). A database of its own, so nothing of the app's
 * data is ever touched.
 */
import type { Manifest } from './versions'

const NAME = 'boschtv-versions'
export const FILES = 'files'
export const VERSIONS = 'versions'

export function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore(FILES)
      req.result.createObjectStore(VERSIONS)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export function read<T>(db: IDBDatabase, store: string, key: IDBValidKey): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).get(key)
    req.onsuccess = () => resolve(req.result as T | undefined)
    req.onerror = () => reject(req.error)
  })
}

export function keys(db: IDBDatabase, store: string): Promise<IDBValidKey[]> {
  return new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).getAllKeys()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/** Resolves once it is really on the disk; rejects when the disk is full. */
export function write(db: IDBDatabase, store: string, change: (s: IDBObjectStore) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error || new Error('not stored'))
    change(tx.objectStore(store))
  })
}

/** The files of [m] that the installed package does not have, or has differently. */
export function notInPackage(m: Manifest, pkg: Manifest): string[] {
  return Object.keys(m.files).filter((path) => {
    const own = pkg.files[path]
    return !own || own[0] !== m.files[path]![0]
  })
}
