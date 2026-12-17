import { describe, expect, it } from 'vitest'
import { JsonItemReader } from './JsonStream'

function readAll(pieces: string[]): unknown[] {
  const r = new JsonItemReader()
  const out: unknown[] = []
  pieces.forEach((p) => out.push(...r.push(p)))
  return out
}

/** Every way of cutting [text] in two, and in single characters. */
function checkEveryCut(text: string, expected: unknown[]): void {
  for (let i = 0; i <= text.length; i++) expect(readAll([text.slice(0, i), text.slice(i)])).toEqual(expected)
  expect(readAll(text.split(''))).toEqual(expected)
}

describe('JsonItemReader', () => {
  const nasty = [
    { id: 1, name: 'plain' },
    { id: 2, name: 'quote " and \\ backslash', tricky: '}{][,"' },
    { id: 3, name: 'unicode \u00e9 \u{1F600} \\u0041', nested: { a: [1, 2, { b: 'x}' }], c: null } },
    { id: 4, esc: 'line\nbreak\ttab', empty: {}, list: [] },
    { id: 5, path: 'C:\\dir\\', after: '"' },
  ]

  it('gives the elements of an array, wherever the pieces are cut', () => {
    checkEveryCut(JSON.stringify(nasty), nasty)
  })

  it('copes with pretty printing and a byte order mark', () => {
    checkEveryCut('\uFEFF' + JSON.stringify(nasty, null, 2), nasty)
  })

  it('gives the values of an object keyed by id, as Xtream does for some lists', () => {
    const doc = JSON.stringify({ '12': nasty[1], '13': nasty[2], 'k"ey': nasty[0] })
    checkEveryCut(doc, [nasty[1], nasty[2], nasty[0]])
  })

  it('skips what is not an object', () => {
    checkEveryCut('[1, "two", [3, {"no": 1}], true, null, {"yes": 1}, 2.5e3, "x\\"y", {"also": [1]} ]', [{ yes: 1 }, { also: [1] }])
  })

  it('reads an empty list and gives nothing for anything else', () => {
    expect(readAll(['[]'])).toEqual([])
    expect(readAll(['  [ ] '])).toEqual([])
    expect(readAll(['{}'])).toEqual([])
    expect(readAll(['"text"'])).toEqual([])
    expect(readAll(['null'])).toEqual([])
    expect(readAll([''])).toEqual([])
  })

  it('keeps what was complete when the list is cut off (like the Kotlin EOFException handling)', () => {
    expect(readAll(['[{"a":1},{"b":2},{"c":'])).toEqual([{ a: 1 }, { b: 2 }])
    expect(readAll(['[{"a":1},{"b":"unfinished str'])).toEqual([{ a: 1 }])
  })

  it('stops at the closing bracket and ignores what follows', () => {
    const r = new JsonItemReader()
    expect(r.push('[{"a":1}] {"junk":2}')).toEqual([{ a: 1 }])
    expect(r.done).toBe(true)
    expect(r.push('[{"b":1}]')).toEqual([])
  })

  it('reports a broken element instead of guessing', () => {
    expect(() => readAll(['[{"a": }]'])).toThrow()
  })

  it('reads random cuts of a large list the same as JSON.parse', () => {
    const items = Array.from({ length: 3000 }, (_, i) => ({ stream_id: i, name: 'Film "' + i + '" \u00e9\u{1F3AC}', cats: [i % 7, i % 11], o: { x: '}]' + i } }))
    const text = JSON.stringify(items)
    let seed = 7
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
    const pieces: string[] = []
    for (let at = 0; at < text.length; ) {
      const len = 1 + Math.floor(rnd() * 400)
      pieces.push(text.slice(at, at + len))
      at += len
    }
    expect(readAll(pieces)).toEqual(items)
  })
})
