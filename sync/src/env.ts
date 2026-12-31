import type { Room } from './room'

export interface RateLimiter { limit(o: { key: string }): Promise<{ success: boolean }> }

export interface Env {
  DB1: D1Database
  /** DB2 to DB10, when there are. */
  [db: `DB${number}`]: D1Database | undefined
  /** One for every household: see room.ts. */
  ROOMS: DurableObjectNamespace<Room>
  STRANGERS?: RateLimiter
  DEVICES?: RateLimiter
  /** What our own apps send along, separated by commas: an old key keeps working until its app versions are gone.
   *  Without it anyone may call, for a server on your own computer. */
  APP_KEYS?: string
  /** Where the TV guides come from, for a test; else src/guide.ts knows. */
  GUIDES?: string
  NEW_HOUSEHOLDS_PER_DAY?: string
  MAX_HOUSEHOLD_BYTES?: string
}

export const DAY = 86_400_000
export const MAX_SHARDS = 10

/** What went wrong, as a word the apps know. */
export class Refusal extends Error {
  constructor(readonly status: number, readonly code: string) { super(code) }
}

export function shard(env: Env, n: number): D1Database {
  const db = n >= 1 && n <= MAX_SHARDS ? env[`DB${n}`] : undefined
  if (!db) throw new Refusal(401, 'unknown_device')
  return db
}

/** Every database there is, as [number, database]. */
export function shards(env: Env): [number, D1Database][] {
  const out: [number, D1Database][] = []
  for (let n = 1; n <= MAX_SHARDS; n++) { const db = env[`DB${n}`]; if (db) out.push([n, db]) }
  return out
}
