#!/usr/bin/env node
// Checks FEATURES.md and keeps its progress block up to date. No dependencies.
//   node smarttv/scripts/features.mjs           check, then rewrite the progress block
//   node smarttv/scripts/features.mjs --check   check only; fails when the block is out of date
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')
const file = path.join(root, 'FEATURES.md')
const checkOnly = process.argv.includes('--check')

const PLATFORMS = ['Google TV', 'LG webOS', 'Samsung Tizen', 'VIDAA', 'Titan OS', 'Desktop']
const MARKS = ['✅', '🟡', '⬜', '➖']
const START = '<!-- progress:start -->'
const END = '<!-- progress:end -->'
const HEADER = ['Feature', ...PLATFORMS, 'Notes']

const text = fs.readFileSync(file, 'utf8')
const lines = text.split('\n')
const errors = []
const fail = (n, msg) => errors.push(`FEATURES.md:${n}: ${msg}`)

const s = lines.indexOf(START)
const e = lines.indexOf(END)
if (s < 0 || e < s) {
  console.error(`FEATURES.md: the lines ${START} and ${END} are missing or in the wrong order`)
  process.exit(1)
}

// Heading anchors of the inventory pages, the way GitHub makes them.
const anchorCache = new Map()
function anchorsOf(rel) {
  if (anchorCache.has(rel)) return anchorCache.get(rel)
  let set = null
  const p = path.join(root, rel)
  if (fs.existsSync(p)) {
    set = new Set()
    const seen = {}
    for (const l of fs.readFileSync(p, 'utf8').split('\n')) {
      const m = /^#{1,6} (.*)$/.exec(l)
      if (!m) continue
      let slug = m[1].toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/ /g, '-')
      if (seen[slug] !== undefined) slug += '-' + ++seen[slug]
      else seen[slug] = 0
      set.add(slug)
    }
  }
  anchorCache.set(rel, set)
  return set
}

const counts = PLATFORMS.map(() => ({ '✅': 0, '🟡': 0, '⬜': 0, '➖': 0 }))
let rows = 0
let inTable = false
for (let i = 0; i < lines.length; i++) {
  if (i >= s && i <= e) continue
  const line = lines[i]
  if (!line.startsWith('|')) { inTable = false; continue }
  const cells = line.replace(/^\| /, '').replace(/ \|$/, '').split(' | ').map((c) => c.trim())
  if (!inTable) {
    inTable = true
    if (cells.join('|') !== HEADER.join('|')) fail(i + 1, `table header must be: ${HEADER.join(' | ')}`)
    continue
  }
  if (/^:?-+:?$/.test(cells[0])) continue
  rows++
  if (cells.length !== HEADER.length) { fail(i + 1, `a row needs ${HEADER.length} cells, found ${cells.length}`); continue }
  if (!cells[0]) fail(i + 1, 'empty feature text')
  PLATFORMS.forEach((name, k) => {
    const m = cells[k + 1]
    if (!MARKS.includes(m)) fail(i + 1, `${name}: "${m}" is not one of ${MARKS.join(' ')}`)
    else counts[k][m]++
  })
  const notes = cells[HEADER.length - 1]
  if (!notes) fail(i + 1, 'Notes is empty')
  if (cells.slice(1, 1 + PLATFORMS.length).includes('➖') && !notes.replace(/\[[^\]]*\]\([^)]*\)/g, '').trim()) {
    fail(i + 1, 'a ➖ needs its reason in Notes')
  }
  for (const m of notes.matchAll(/\]\(([^)#]+)#([^)]+)\)/g)) {
    const anchors = anchorsOf(m[1])
    if (!anchors) fail(i + 1, `link target ${m[1]} does not exist`)
    else if (!anchors.has(m[2])) fail(i + 1, `no heading #${m[2]} in ${m[1]}`)
  }
}

if (errors.length) {
  console.error(errors.join('\n'))
  console.error(`\n${errors.length} problem(s) found.`)
  process.exit(1)
}

const pct = (c) => {
  const total = c['✅'] + c['🟡'] + c['⬜']
  return total ? Math.round(((c['✅'] + c['🟡']) / total) * 100) : 0
}
const block = [
  START,
  '| Platform | ✅ works | 🟡 built | ⬜ not built | ➖ n/a | Built |',
  '| --- | ---: | ---: | ---: | ---: | ---: |',
  ...PLATFORMS.map((n, k) => {
    const c = counts[k]
    return `| ${n} | ${c['✅']} | ${c['🟡']} | ${c['⬜']} | ${c['➖']} | ${pct(c)}% |`
  }),
  '',
  `${rows} features. Built = (✅ + 🟡) out of everything except ➖. Built is not the same as checked on a real TV or computer: that is ✅ alone.`,
  END,
]
const next = [...lines.slice(0, s), ...block, ...lines.slice(e + 1)].join('\n')

if (next === text) {
  console.log(`FEATURES.md is fine: ${rows} features, progress block up to date.`)
} else if (checkOnly) {
  console.error('FEATURES.md: the progress block is out of date. Run: node smarttv/scripts/features.mjs')
  process.exit(1)
} else {
  fs.writeFileSync(file, next)
  console.log(`FEATURES.md updated: ${rows} features.`)
}
