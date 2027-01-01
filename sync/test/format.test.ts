import { createCipheriv, createHmac, pbkdf2Sync } from 'node:crypto'
import { inflateSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { cleanCode, fromBase64, text, toBase64, utf8 } from '../format/bytes'
import * as c from '../format/crypto'
import { decode, encode, idOf, merge, monthOf, READS, withMarks, type Item, type TitleItem } from '../format/items'
import { channels, clash, dice, film, MONTH, profile, second, series, watched } from './samples'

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
    const slow = pbkdf2Sync(i.password, i.salt, c.LOGIN_ROUNDS, 32, 'sha256'), l = c.login('http://example.com', 'john', 'secret')
    expect(l).toEqual(c.loginKeys(slow))
    expect(l.code).toBe(slow.subarray(0, 16).toString('base64url'))
    expect(toBase64(l.key)).toBe(createHmac('sha256', slow.subarray(16)).update('boschtv sync login key 1').digest('base64url'))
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
    for (const i of [profile, second, channels, film, series(dice(1), 200, 'Voorbeeld', 5), watched(dice(2), 90, 20)] as Item[]) {
      const id = idOf(keys.ids, i)
      expect(decode(keys.lock, id, encode(keys.lock, id, i))).toEqual(i)
    }
  })

  it('are not taken for another item, and a newer format is left alone', () => {
    const id = idOf(keys.ids, film), data = encode(keys.lock, id, film)
    expect(decode(keys.lock, idOf(keys.ids, profile), data)).toBe('damaged')
    expect(decode(keys.lock, id, new Uint8Array(0))).toBe('damaged')
    data[0] = READS + 1
    expect(decode(keys.lock, id, data)).toBe('newer')
  })

  it('merge the same in any order, and any number of times', () => {
    const d = dice(7)
    for (const kind of ['title', 'profile', 'channels', 'watched'] as const) {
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

  it('about watching are for newer apps only, and stay small', () => {
    // A busy month: eight sittings a day, of sixty titles and channels.
    const month = watched(dice(4), 240, 60), id = idOf(keys.ids, month), data = encode(keys.lock, id, month)
    expect(data[0]).toBe(2)
    expect(idOf(keys.ids, { ...month, month: MONTH + 1 })).not.toBe(id)
    expect(month.sittings.every((s) => monthOf(s.start) === MONTH)).toBe(true)
    expect(data.length).toBeLessThan(2_500)
    // What most people watch.
    expect(encode(keys.lock, id, watched(dice(4), 45, 15)).length).toBeLessThan(700)
  })

  it('keep what each TV did', () => {
    const at = film.seen[0]!.at
    const here: TitleItem = { ...film, seen: [{ ...film.seen[0]!, positionMs: 300_000, at: at + 10, changed: at + 10 }] }
    const there: TitleItem = { ...film, list: { value: 0, changed: at + 5 }, thumb: { value: 1, changed: at + 6 } }
    const one = merge(here, there) as TitleItem
    expect([one.seen[0]!.positionMs, one.list!.value, one.thumb!.value]).toEqual([300_000, 0, 1])
    expect((merge(one, { ...film, seen: [], cleared: at + 20 }) as TitleItem).seen).toEqual([])
  })

  it('keep the checkmark apart from the place', () => {
    const with_ = (s: Partial<TitleItem['seen'][0]>, cleared = 0): TitleItem => ({ ...film, seen: [{ ...film.seen[0]!, ...s }], cleared })
    const finished = with_({ positionMs: 590_000, finished: true, at: 100, changed: 100, marked: 100 })
    const later = with_({ positionMs: 60_000, at: 200, changed: 200 })
    const seen = (a: Item, b: Item) => { const s = (merge(a, b) as TitleItem).seen[0]!; return [s.positionMs, s.finished, s.changed, s.marked] }
    // A part watched by who did not know that it was finished.
    expect(seen(finished, later)).toEqual([60_000, true, 200, 100])
    // Taken off on purpose, also when somebody who did not know went on watching.
    const off = with_({ positionMs: 0, at: 100, changed: 150, marked: 150 })
    expect(seen(finished, off)).toEqual([0, false, 150, 150])
    expect(seen(merge(finished, later), off)).toEqual([60_000, false, 200, 150])
    // The history was erased between the two.
    expect(seen(merge(finished, later), { ...film, seen: [], cleared: 120 })).toEqual([60_000, false, 200, 0])
  })

  it('from an app without a time for the checkmark are read, and are written as they were', () => {
    const id = idOf(keys.ids, film), old = [
      { ...film.seen[0]!, finished: true, marked: film.seen[0]!.changed }, { ...film.seen[0]!, positionMs: 0, marked: film.seen[0]!.changed }, film.seen[0]!,
    ]
    for (const s of old) {
      const item: TitleItem = { ...film, seen: [s] }, data = encode(keys.lock, id, item)
      const json = text(inflateSync(c.open(keys.lock, data.subarray(1), `1:${id}`)!))
      expect(JSON.parse(json)[10][0]).toHaveLength(7)
      expect(decode(keys.lock, id, data)).toEqual(item)
    }
    const { marked: _, ...without } = old[0]!
    expect(withMarks({ ...film, seen: [without as (typeof old)[0]] }).seen[0]).toEqual(old[0])
    const own: TitleItem = { ...film, seen: [{ ...old[0]!, changed: old[0]!.changed + 7 }] }
    expect(decode(keys.lock, id, encode(keys.lock, id, own))).toEqual(own)
  })
})
