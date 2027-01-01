/** contracts/sync/format.json: what every app must be able to read and must get the same. `npm run vectors` writes it. */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { fromBase64, toBase64, utf8 } from '../format/bytes'
import * as c from '../format/crypto'
import { decode, encode, idOf, merge, type Item } from '../format/items'
import { channels, clash, dice, film, profile, second, series, watched } from './samples'

const file = fileURLToPath(import.meta.resolve('../../contracts/sync/format.json'))
const fixed = (n: number, start: number) => Uint8Array.from({ length: n }, (_, i) => (start + i * 7) & 255)

function make() {
  const household = fixed(32, 1), keys = c.householdKeys(household), nonce = fixed(12, 50)
  const newTv = c.keyPair(fixed(32, 90)), oldTv = c.keyPair(fixed(32, 140)), code = c.newRecoveryCode(fixed(15, 200)), r = c.recovery(code)
  const w = c.wrapForJoin(household, newTv.publicKey, oldTv, nonce)
  const d = dice(3)
  const items: Item[] = [profile, second, channels, film, series(d, 12, 'Voorbeeld', 42), watched(dice(5), 12, 7)]
  return {
    household: { key: toBase64(household), lock: toBase64(keys.lock), ids: toBase64(keys.ids) },
    logins: [['http://example.com:80/', 'john', 'secret'], ['Example.com', ' john ', 'secret'], ['https://tv.example.com:8443', 'zoë', 'p@ss wörd']]
      .map(([host, user, pass]) => { const l = c.login(host!, user!, pass!); return { host, user, pass, code: l.code, key: toBase64(l.key), wrapped: toBase64(c.wrapForLogin(l.key, household, nonce)) } }),
    join: {
      newTv: { secret: toBase64(newTv.secretKey), public: toBase64(newTv.publicKey) }, oldTv: { secret: toBase64(oldTv.secretKey), public: toBase64(oldTv.publicKey) },
      code: c.joinCode(newTv.publicKey), wrapped: toBase64(w.wrapped),
    },
    recovery: { code, typed: c.showCode(code).toLowerCase(), id: r.id, key: toBase64(r.key), wrapped: toBase64(c.seal(r.key, household, 'recovery', nonce)) },
    label: { text: 'Woonkamer', sealed: toBase64(c.seal(keys.lock, utf8('Woonkamer'), 'label', nonce)) },
    items: items.map((item) => { const id = idOf(keys.ids, item); return { item, id, data: toBase64(encode(keys.lock, id, item, nonce)) } }),
    merges: (['title', 'profile', 'channels', 'watched'] as const).flatMap((kind) =>
      Array.from({ length: 40 }, () => { const a = clash(d, kind), b = clash(d, kind); return { a, b, merged: merge(a, b) } })),
  }
}

it('gives what the contract says', () => {
  const made = make()
  if (process.env.VECTORS_OUT) writeFileSync(file, JSON.stringify(made, null, 1) + '\n')
  const kept = JSON.parse(readFileSync(file, 'utf8')) as typeof made
  expect(made).toEqual(kept)
  const lock = fromBase64(kept.household.lock)!
  for (const i of kept.items) expect(decode(lock, i.id, fromBase64(i.data)!)).toEqual(i.item)
})
