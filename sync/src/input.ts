/** Reading what a TV sent, without trusting any of it; and bytes to and from what SQLite takes (hex). */
import { Refusal } from './env'

export type Body = Record<string, unknown>
const bad = () => new Refusal(400, 'bad_request')

/** base64url of [min] to [max] bytes, as it came. */
export function b64(v: unknown, min: number, max = min): string {
  if (typeof v !== 'string' || v.length % 4 === 1 || !/^[A-Za-z0-9_-]*$/.test(v)) throw bad()
  const n = Math.floor((v.length * 3) / 4)
  if (n < min || n > max) throw bad()
  return v
}

export function str(v: unknown, max: number): string {
  if (typeof v !== 'string' || v.length > max) throw bad()
  return v
}

export function int(v: unknown): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw bad()
  return v
}

export function list(v: unknown, max: number): Body[] {
  if (!Array.isArray(v) || v.length > max || v.some((x) => typeof x !== 'object' || x === null)) throw bad()
  return v as Body[]
}

export const hex = (b64url: string) => Buffer.from(b64url, 'base64url').toString('hex')
export const unhex = (h: string) => Buffer.from(h, 'hex').toString('base64url')
export const orNull = (h: string | null) => (h === null ? null : unhex(h))

export function newId(bytes: number): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString('base64url')
}

export async function sha256(s: string): Promise<string> {
  return Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))).toString('base64url')
}

/** Compares without telling, by the time it takes, how much was right. */
export function same(a: string, b: string): boolean {
  let diff = a.length ^ b.length
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1))
  return diff === 0
}
