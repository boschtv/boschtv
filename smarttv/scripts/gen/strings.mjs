// res/values*/strings.xml  ->  src/gen/strings.ts
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { GenError, HEADER, genDir, lineOf, read, res, writeIfChanged } from './util.mjs'

export const LANGUAGES = ['en', 'nl', 'de', 'fr', 'es', 'tr']
const dirOf = (lang) => (lang === 'en' ? 'values' : `values-${lang}`)

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decodeEntities(s, file, line) {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
    if (!(e in ENTITIES)) throw new GenError(file, line, `unknown XML entity ${m}`)
    return ENTITIES[e]
  })
}

/**
 * Turns the text of a <string> or <item> into what Android's resource compiler (aapt2) makes of it:
 * XML entities decoded, CDATA kept as it is, runs of white space collapsed to one space and trimmed
 * (except inside "double quotes"), and the backslash escapes resolved.
 */
export function androidText(raw, file, line) {
  if (/<[a-zA-Z\/]/.test(raw.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, ''))) throw new GenError(file, line, `inline markup is not supported: ${raw.slice(0, 60)}`)
  // Split into CDATA and normal parts; CDATA is literal.
  const parts = []
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>/g
  let last = 0
  let m
  while ((m = re.exec(raw))) {
    if (m.index > last) parts.push({ cdata: false, text: raw.slice(last, m.index) })
    parts.push({ cdata: true, text: m[1] })
    last = m.index + m[0].length
  }
  if (last < raw.length) parts.push({ cdata: false, text: raw.slice(last) })

  // Each output piece is [text, collapsible]: only collapsible white space is trimmed at the ends.
  const out = []
  let quoted = false
  const push = (t, keep) => out.push([t, keep])
  for (const part of parts) {
    if (part.cdata) { for (const ch of part.text) push(ch, true); continue }
    const s = decodeEntities(part.text, file, line)
    for (let i = 0; i < s.length; i++) {
      const c = s[i]
      if (c === '\\') {
        const n = s[++i]
        if (n === 'n') push('\n', true)
        else if (n === 't') push('\t', true)
        else if (n === "'" || n === '"' || n === '@' || n === '?' || n === '\\') push(n, true)
        else if (n === 'u') {
          const hex = s.slice(i + 1, i + 5)
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new GenError(file, line, `bad \\u escape in: ${raw.slice(0, 60)}`)
          push(String.fromCharCode(parseInt(hex, 16)), true)
          i += 4
        } else throw new GenError(file, line, `unknown escape \\${n ?? ''} in: ${raw.slice(0, 60)}`)
      } else if (c === '"') {
        quoted = !quoted
      } else if (/\s/.test(c)) {
        if (quoted) push(c, true)
        else if (out.length && out[out.length - 1][0] === ' ' && !out[out.length - 1][1]) { /* collapse */ }
        else push(' ', false)
      } else {
        if (c === "'" && !quoted) throw new GenError(file, line, `apostrophe without a backslash: ${raw.slice(0, 60)}`)
        push(c, true)
      }
    }
  }
  if (quoted) throw new GenError(file, line, `unbalanced double quote in: ${raw.slice(0, 60)}`)
  while (out.length && out[0][0] === ' ' && !out[0][1]) out.shift()
  while (out.length && out[out.length - 1][0] === ' ' && !out[out.length - 1][1]) out.pop()
  return out.map((p) => p[0]).join('')
}

/** Reads one strings.xml into { strings: Map(name -> text), plurals: Map(name -> {quantity: text}), arrays }. */
export function parseStringsXml(file) {
  const xml = read(file)
  // Blank out comments but keep their newlines, so line numbers stay right.
  const text = xml.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '))
  const strings = new Map()
  const plurals = new Map()
  const arrays = new Map()
  const el = /<(string|plurals|string-array)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/g
  let m
  while ((m = el.exec(text))) {
    const [, kind, attrs, , body] = m
    const line = lineOf(text, m.index)
    const name = /\bname="([^"]+)"/.exec(attrs)?.[1]
    if (!name) throw new GenError(file, line, `<${kind}> without a name`)
    const extra = attrs.replace(/\bname="[^"]+"/, '').replace(/\btranslatable="(true|false)"/, '').trim()
    if (extra) throw new GenError(file, line, `unsupported attributes on ${name}: ${extra}`)
    const translatable = !/translatable="false"/.test(attrs)
    if (body === undefined) throw new GenError(file, line, `${name} is empty`)
    const dup = (map) => { if (map.has(name)) throw new GenError(file, line, `duplicate name ${name}`) }
    if (kind === 'string') {
      dup(strings)
      strings.set(name, { text: androidText(body, file, line), translatable, line })
    } else {
      const items = []
      const it = /<item\b([^>]*)>([\s\S]*?)<\/item>/g
      let im
      while ((im = it.exec(body))) {
        const iline = lineOf(text, m.index + m[0].indexOf(im[0]))
        items.push({ q: /quantity="([a-z]+)"/.exec(im[1])?.[1], text: androidText(im[2], file, iline) })
      }
      if (kind === 'plurals') {
        dup(plurals)
        const q = {}
        for (const i of items) {
          if (!['zero', 'one', 'two', 'few', 'many', 'other'].includes(i.q)) throw new GenError(file, line, `${name}: bad quantity ${i.q}`)
          q[i.q] = i.text
        }
        if (!('other' in q)) throw new GenError(file, line, `${name}: plurals need an "other" form`)
        plurals.set(name, { forms: q, translatable, line })
      } else {
        dup(arrays)
        arrays.set(name, { items: items.map((i) => i.text), translatable, line })
      }
    }
  }
  // Anything that looks like a resource but was not matched is a mistake.
  const stripped = text.replace(el, '').replace(/<\?xml[^>]*\?>/, '').replace(/<\/?resources[^>]*>/g, '')
  const left = stripped.trim()
  if (left) throw new GenError(file, lineOf(text, text.indexOf(left.slice(0, 20))), `could not read: ${left.slice(0, 80)}`)
  return { strings, plurals, arrays }
}

/** Every format directive in a text: [index, conversion] (index 1-based; plain ones count up). */
export function formatDirectives(text, file, line) {
  const out = []
  let next = 1
  const re = /%(?:(\d+)\$)?([-#+ 0,(]*)(\d+)?(?:\.(\d+))?([a-zA-Z%])/g
  let m
  while ((m = re.exec(text))) {
    const conv = m[5]
    if (conv === '%' || conv === 'n') continue
    if (!'sdfxXSeEgGc'.includes(conv)) throw new GenError(file, line, `unsupported format %${conv} in: ${text.slice(0, 60)}`)
    out.push({ index: m[1] ? Number(m[1]) : next++, conv })
  }
  if (/%/.test(text.replace(re, ''))) throw new GenError(file, line, `stray % in: ${text.slice(0, 60)}`)
  return out
}

export function generateStrings() {
  const base = parseStringsXml(join(res, dirOf('en'), 'strings.xml'))
  const baseFile = join(res, 'values', 'strings.xml')
  const keys = [...base.strings].filter(([, v]) => v.translatable).map(([k]) => k)
  const untranslatable = [...base.strings].filter(([, v]) => !v.translatable).map(([k]) => k)
  const pluralKeys = [...base.plurals].filter(([, v]) => v.translatable).map(([k]) => k)
  const arrayKeys = [...base.arrays].filter(([, v]) => v.translatable).map(([k]) => k)

  const data = {} // lang -> { s: {}, p: {}, a: {} }
  const report = []
  for (const lang of LANGUAGES) {
    const file = join(res, dirOf(lang), 'strings.xml')
    if (!existsSync(file)) throw new GenError(file, 0, 'missing language file')
    const parsed = lang === 'en' ? base : parseStringsXml(file)
    const s = {}
    const p = {}
    const a = {}
    const missing = []
    for (const k of [...keys, ...untranslatable]) {
      const own = lang === 'en' || untranslatable.includes(k) ? base.strings.get(k) : parsed.strings.get(k)
      if (own) {
        s[k] = own.text
        if (lang !== 'en') {
          const want = formatDirectives(base.strings.get(k).text, baseFile, base.strings.get(k).line).map((d) => d.index + d.conv).sort().join()
          const got = formatDirectives(own.text, file, own.line).map((d) => d.index + d.conv).sort().join()
          if (want !== got) throw new GenError(file, own.line, `${k}: format arguments differ from English (${want || 'none'} vs ${got || 'none'})`)
        }
      } else { missing.push(k); s[k] = base.strings.get(k).text }
    }
    for (const k of pluralKeys) {
      const own = lang === 'en' ? base.plurals.get(k) : parsed.plurals.get(k)
      if (own) {
        p[k] = own.forms
        for (const [q, tx] of Object.entries(own.forms)) formatDirectives(tx, file, own.line)
      } else { missing.push(k); p[k] = base.plurals.get(k).forms }
    }
    for (const k of arrayKeys) {
      const own = lang === 'en' ? base.arrays.get(k) : parsed.arrays.get(k)
      if (own) a[k] = own.items
      else { missing.push(k); a[k] = base.arrays.get(k).items }
    }
    if (lang !== 'en') {
      for (const k of [...parsed.strings.keys(), ...parsed.plurals.keys(), ...parsed.arrays.keys()]) {
        if (!base.strings.has(k) && !base.plurals.has(k) && !base.arrays.has(k)) {
          const line = (parsed.strings.get(k) ?? parsed.plurals.get(k) ?? parsed.arrays.get(k)).line
          throw new GenError(file, line, `${k} is not in the English file`)
        }
      }
    }
    data[lang] = { s, p, a }
    report.push(`${lang}: ${Object.keys(s).length} strings, ${Object.keys(p).length} plurals${Object.keys(a).length ? `, ${Object.keys(a).length} arrays` : ''}` +
      (missing.length ? `; missing (English used): ${missing.join(', ')}` : ''))
  }

  const all = [...keys, ...untranslatable]
  const ts = HEADER +
    `export type StringKey = ${all.map((k) => JSON.stringify(k)).sort().join(' | ')}\n` +
    `export type PluralKey = ${pluralKeys.length ? pluralKeys.map((k) => JSON.stringify(k)).sort().join(' | ') : 'never'}\n` +
    `export type ArrayKey = ${arrayKeys.length ? arrayKeys.map((k) => JSON.stringify(k)).sort().join(' | ') : 'never'}\n` +
    `export type Quantity = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other'\n` +
    `export type PluralForms = Partial<Record<Quantity, string>> & { other: string }\n` +
    `export type Lang = ${LANGUAGES.map((l) => `'${l}'`).join(' | ')}\n` +
    `export const LANGS: readonly Lang[] = ${JSON.stringify(LANGUAGES)}\n` +
    `export interface Resources { s: Record<StringKey, string>; p: Record<PluralKey, PluralForms>; a: Record<ArrayKey, string[]> }\n` +
    `export const strings: Record<Lang, Resources> = ${JSON.stringify(data, null, 1)}\n`
  const changed = writeIfChanged(join(genDir, 'strings.ts'), ts)
  return { lines: report, changed }
}
