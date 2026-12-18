// Which folder may import which: the rule that keeps the app easy to change.
//
//   core/      rules about text and catalogs      imports: core, kit (no React)
//   kit/       Compose and coroutine idioms       imports: kit, platform types
//   data/      everything the app knows           imports: core, kit, data, platform, ui/Texts, ui/Format
//   system/    the app's own update               imports: as data/
//   platform/  what differs per TV                imports: kit, player/engine
//   player/, ui/, MainActivity, main              import anything
//
// In one line: nothing in core/, data/ or App.ts imports a file with a screen in it (.tsx) or React.
// A screen that needs data asks the container (useContainer()); data never asks a screen.
//
// Usage: node scripts/lint-layers.mjs        exit code 1 when a rule is broken

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'src')

/** Files that may not import a screen: [folder or file, why]. */
const PLAIN = ['core', 'data', 'system', 'App.ts']
/** Tests may import what they like, and so may the screens' own folders. */
const isTest = (f) => /\.test\.tsx?$/.test(f) || f.includes('/fixtures/')

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

/** The file an import points at, or null for a package. */
function target(from, spec) {
  if (!spec.startsWith('.')) return null
  const base = resolve(dirname(from), spec)
  for (const ext of ['.ts', '.tsx', '/index.ts', '/index.tsx', '']) {
    const p = base + ext
    if (existsSync(p) && statSync(p).isFile()) return p
  }
  return base
}

const problems = []
const files = PLAIN.flatMap((p) => {
  const full = join(src, p)
  return statSync(full).isDirectory() ? walk(full) : [full]
}).filter((f) => !isTest(f))

const IMPORT = /^\s*(?:import|export)\s+(type\s+)?[^'"]*?from\s+['"]([^'"]+)['"]/gm

for (const file of files) {
  const text = readFileSync(file, 'utf8')
  const rel = relative(root, file)
  if (/\.tsx$/.test(file)) problems.push(`${rel}: a .tsx file in a folder that holds no screens`)
  let m
  IMPORT.lastIndex = 0
  while ((m = IMPORT.exec(text)) !== null) {
    const typeOnly = Boolean(m[1])
    const spec = m[2]
    const line = text.slice(0, m.index).split('\n').length
    if (spec === 'react' || spec.startsWith('react-dom') || spec.startsWith('react/')) {
      problems.push(`${rel}:${line}: imports React. Data and rules know nothing about the screen.`)
      continue
    }
    const to = target(file, spec)
    if (to === null) continue
    // Naming a screen's type is fine (the container holds the live player); running its code is not.
    if (/\.tsx$/.test(to) && !typeOnly) {
      problems.push(`${rel}:${line}: imports ${relative(root, to)}, a file with a screen in it. Move what is needed to a .ts file.`)
    }
    if (/\.css$/.test(spec)) problems.push(`${rel}:${line}: imports a style sheet`)
  }
}

if (problems.length > 0) {
  console.error(problems.join('\n'))
  console.error(`\n${problems.length} layering problem${problems.length === 1 ? '' : 's'}. The rule is at the top of scripts/lint-layers.mjs.`)
  process.exit(1)
}
console.log(`layers: ${files.length} files in ${PLAIN.join(', ')} import no screen`)
