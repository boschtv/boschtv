/**
 * The keys and codes of a household. See sync/README.md for the whole story and contracts/sync/format.json for
 * examples every app must reproduce. Everything random is passed in or comes from [random], so it can be tested.
 */
import { AES } from '@stablelib/aes'
import { GCM } from '@stablelib/gcm'
import { hmac } from '@stablelib/hmac'
import { deriveKey } from '@stablelib/pbkdf2'
import { SHA256, hash } from '@stablelib/sha256'
import { generateKeyPairFromSeed, sharedKey } from '@stablelib/x25519'
import { cleanCode, concat, toBase32, toBase64, utf8 } from './bytes'

export const LOGIN_ROUNDS = 100_000
const NONCE = 12

export function random(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n))
}

const mac = (key: Uint8Array, label: string) => hmac(SHA256, key, utf8(label))

/** [plain] locked with [key]: nonce, ciphertext and tag. [about] is not hidden, but has to be the same when opening. */
export function seal(key: Uint8Array, plain: Uint8Array, about: string, nonce = random(NONCE)): Uint8Array {
  return concat(nonce, new GCM(new AES(key)).seal(nonce, plain, utf8(about)))
}

/** Null when it was changed, or locked with another key or for something else. */
export function open(key: Uint8Array, sealed: Uint8Array, about: string): Uint8Array | null {
  if (sealed.length < NONCE + 16) return null
  return new GCM(new AES(key)).open(sealed.subarray(0, NONCE), sealed.subarray(NONCE), utf8(about))
}

/** What a household key is used for: one key to lock with, one to make item ids with. */
export function householdKeys(key: Uint8Array): { lock: Uint8Array; ids: Uint8Array } {
  return { lock: mac(key, 'boschtv sync lock 1'), ids: mac(key, 'boschtv sync ids 1') }
}

/** The id of an item on the server: the same on every TV of the household, and it says nothing about [name]. */
export function itemId(ids: Uint8Array, name: string): string {
  return toBase64(mac(ids, name).subarray(0, 16))
}

/** "HTTP://Example.com:80/" and "example.com" are one server. */
export function serverName(host: string): string {
  return host.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/:(80|443)$/, '')
}

/** What to hash slowly for a login; the slow part ([LOGIN_ROUNDS] of PBKDF2-SHA256, 32 bytes) may be done by the platform. */
export function loginInput(host: string, username: string, password: string): { password: Uint8Array; salt: Uint8Array } {
  return { password: utf8([serverName(host), username.trim(), password.trim()].join('\0')), salt: utf8('boschtv sync login 1') }
}

/**
 * What the slow hash of a login gives. The `code` finds a household on the server. The `key` opens the household key
 * the server keeps with that code, and is never sent: whoever has the login gets in, the server does not.
 */
export function loginKeys(slow: Uint8Array): { code: string; key: Uint8Array } {
  return { code: toBase64(slow.subarray(0, 16)), key: mac(slow.subarray(16, 32), 'boschtv sync login key 1') }
}

export function login(host: string, username: string, password: string): { code: string; key: Uint8Array } {
  const input = loginInput(host, username, password)
  return loginKeys(deriveKey(SHA256, input.password, input.salt, LOGIN_ROUNDS, 32))
}

/** The household key as the server keeps it with a login. */
export const wrapForLogin = (loginKey: Uint8Array, householdKey: Uint8Array, nonce = random(NONCE)) => seal(loginKey, householdKey, 'login', nonce)

export const unwrapLogin = (loginKey: Uint8Array, wrapped: Uint8Array) => open(loginKey, wrapped, 'login')

// Letting a device in from another one: only apps up to 2.43 still do this.

export const keyPair = (seed = random(32)) => generateKeyPairFromSeed(seed)

/** "K7QM-2XWD": shown on both screens, and made from the new TV's public key, so the server cannot swap that key. */
export function joinCode(publicKey: Uint8Array): string {
  return toBase32(hash(concat(utf8('boschtv sync join 1'), publicKey)).subarray(0, 5))
}

export const showCode = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-')

function joinKey(mySecret: Uint8Array, theirs: Uint8Array, newTv: Uint8Array, oldTv: Uint8Array): Uint8Array {
  return hmac(SHA256, sharedKey(mySecret, theirs, true), concat(utf8('boschtv sync join 1'), newTv, oldTv))
}

/** On the TV that is in: the household key, locked so that only the new TV can open it. */
export function wrapForJoin(householdKey: Uint8Array, newTv: Uint8Array, me = keyPair(), nonce = random(NONCE)) {
  return { publicKey: me.publicKey, wrapped: seal(joinKey(me.secretKey, newTv, newTv, me.publicKey), householdKey, 'join', nonce) }
}

/** On the new TV. */
export function unwrapJoin(wrapped: Uint8Array, oldTv: Uint8Array, me: { publicKey: Uint8Array; secretKey: Uint8Array }): Uint8Array | null {
  return open(joinKey(me.secretKey, oldTv, me.publicKey, oldTv), wrapped, 'join')
}

/** 24 characters: 120 bits, far too many to guess, so no slow hash is needed. */
export const newRecoveryCode = (bytes = random(15)) => toBase32(bytes)

/** What the server finds a recovery by ([id]) and what opens the household key it keeps ([key], never sent). */
export function recovery(code: string): { id: string; key: Uint8Array } {
  const base = utf8(cleanCode(code))
  return { id: toBase64(mac(base, 'boschtv sync recovery id 1').subarray(0, 16)), key: mac(base, 'boschtv sync recovery key 1') }
}
