import { createCipheriv, pbkdf2Sync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { cleanCode, fromBase64, text, toBase64, utf8 } from '../format/bytes'
import * as c from '../format/crypto'
import { decode, encode, idOf, merge, type Item, type TitleItem } from '../format/items'
import { channels, clash, dice, film, profile, series } from './samples'

const keys = c.householdKeys(c.random(32))

describe('bytes', () => {
  it('come back as they went', () => {
    for (let n = 0; n < 40; n++) { const b = c.random(n); expect(fromBase64(toBase64(b))).toEqual(b); expect(toBase64(b)).toBe(Buffer.from(b).toString('base64url')) }
    for (const s of ['', 'Zoë 🦊 İı', 'x'.repeat(9000)]) { expect(text(utf8(s))).toBe(s); expect(Buffer.from(utf8(s)).toString()).toBe(s) }
    expect(fromBase64('a+b/')).toBeNull()
  })
})

describe('keys and codes', () => {
  it('are plain AES-256-GCM and PBKDF2, which every platform has', () => {
    const key = c.random(32), nonce = c.random(12), cipher = createCipheriv('aes-256-gcm', key, nonce)
    cipher.setAAD(Buffer.from('about'))
    const theirs = Buffer.concat([nonce, cipher.update('hello'), cipher.final(), cipher.getAuthTag()])
    expect(Buffer.from(c.seal(key, utf8('hello'), 'about', nonce))).toEqual(theirs)
    const i = c.loginInput('http://example.com', 'john', 'secret')
    expect(c.loginCode('http://example.com', 'john', 'secret')).toBe(pbkdf2Sync(i.password, i.salt, c.LOGIN_ROUNDS, 16, 'sha256').toString('base64url'))
  })

  it('give one login one code, however the server is typed', () => {
    for (const h of ['HTTP://Example.com:80/', ' example.com ', 'https://example.com:443/get.php?x=1']) expect(c.serverName(h)).toBe('example.com')
    expect(c.serverName('http://example.com:8080')).toBe('example.com:8080')
  })

  it('open only with the right key, for the right thing, unchanged', () => {
    const key = c.random(32), sealed = c.seal(key, utf8('x'), 'a')
    expect(c.open(key, sealed, 'a')).toEqual(utf8('x'))
    expect(c.open(key, sealed, 'b')).toBeNull()
    expect(c.open(c.random(32), sealed, 'a')).toBeNull()
    sealed[14]! ^= 1
    expect(c.open(key, sealed, 'a')).toBeNull()
  })

  it('hand the household key to one TV only', () => {
    const key = c.random(32), me = c.keyPair(), other = c.keyPair(), w = c.wrapForJoin(key, me.publicKey)
    expect(c.unwrapJoin(w.wrapped, w.publicKey, me)).toEqual(key)
    expect(c.unwrapJoin(w.wrapped, w.publicKey, other)).toBeNull()
  })

  it('take a recovery code as people type it', () => {
    const code = c.newRecoveryCode()
    expect(code).toHaveLength(24)
    expect(c.recovery(c.showCode(code).toLowerCase())).toEqual(c.recovery(code))
    expect(cleanCode('o0il-1')).toBe('00111')
    expect(c.showCode('ABCD2345')).toBe('ABCD-2345')
  })
})

describe('items', () => {
  it('come back as they went', () => {
    for (const i of [profile, channels, film, series(dice(1), 200, 'Voorbeeld', 5)] as Item[]) {
      const id = idOf(keys.ids, i)
      expect(decode(keys.lock, id, encode(keys.lock, id, i))).toEqual(i)
    }
  })

  it('are not taken for another item, and a newer format is left alone', () => {
    const id = idOf(keys.ids, film), data = encode(keys.lock, id, film)
    expect(decode(keys.lock, idOf(keys.ids, profile), data)).toBe('damaged')
    expect(decode(keys.lock, id, new Uint8Array(0))).toBe('damaged')
    data[0] = 2
    expect(decode(keys.lock, id, data)).toBe('newer')
  })

  it('merge the same in any order, and any number of times', () => {
    const d = dice(7)
    for (const kind of ['title', 'profile', 'channels'] as const) {
      for (let n = 0; n < 5000; n++) {
        const [a, b, x] = [clash(d, kind), clash(d, kind), clash(d, kind)]
        const ab = merge(a, b)
        expect(merge(b, a)).toEqual(ab)
        expect(merge(ab, b)).toEqual(ab)
        expect(merge(a, a)).toEqual(a)
        expect(merge(ab, x)).toEqual(merge(a, merge(b, x)))
      }
    }
  })

  it('keep what each TV did', () => {
    const at = film.seen[0]!.at
    const here: TitleItem = { ...film, seen: [{ ...film.seen[0]!, positionMs: 300_000, at: at + 10, changed: at + 10 }] }
    const there: TitleItem = { ...film, list: { value: 0, changed: at + 5 }, thumb: { value: 1, changed: at + 6 } }
    const one = merge(here, there) as TitleItem
    expect([one.seen[0]!.positionMs, one.list!.value, one.thumb!.value]).toEqual([300_000, 0, 1])
    expect((merge(one, { ...film, seen: [], cleared: at + 20 }) as TitleItem).seen).toEqual([])
  })
})
