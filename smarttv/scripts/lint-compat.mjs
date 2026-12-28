// Finds what a 2018 TV (Chromium 53) cannot run and the build cannot translate.
//
//   npm run lint:compat            checks src/ and, when it exists, dist/
//   node scripts/lint-compat.mjs --root <folder>
//
// The build translates JavaScript syntax for old engines, but not CSS and not regular expressions, and it
// does not add every browser function. What is listed here has to be avoided in the source.
//
// A line that ends in `// lint-compat: allow <reason>` (or `/* lint-compat: allow <reason> */` in CSS) is
// skipped. The reason is required: the next reader has to know why it is safe.
//
// Exit code: 1 when there are errors, 0 when there are none or only warnings.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/** @typedef {{ file: string, line: number, col: number, severity: 'error' | 'warning', rule: string, message: string }} Finding */

const ALLOW = /(?:\/\/|\/\*)\s*lint-compat:\s*allow\b(.*)/

// ---- shared: where in a text an index is, and the allow marker -------------------------------------------

function lineStarts(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1)
  return starts
}

function locate(starts, index) {
  let lo = 0
  let hi = starts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (starts[mid] <= index) lo = mid
    else hi = mid - 1
  }
  return { line: lo + 1, col: index - starts[lo] + 1 }
}

/** Collects findings for one file, honouring the allow marker of the line they are on. */
function reporter(file, text) {
  const starts = lineStarts(text)
  const lines = text.split('\n')
  /** @type {Finding[]} */
  const found = []
  const seen = new Set()
  return {
    found,
    add(index, severity, rule, message) {
      const { line, col } = locate(starts, index)
      const allow = ALLOW.exec(lines[line - 1] ?? '')
      if (allow) {
        const reason = allow[1].replace(/\*\/\s*$/, '').trim()
        if (reason) return
        const key = `${line}:allow`
        if (seen.has(key)) return
        seen.add(key)
        found.push({ file, line, col, severity: 'error', rule: 'allow-needs-reason', message: 'lint-compat: allow needs a reason after it' })
        return
      }
      const key = `${line}:${col}:${rule}`
      if (seen.has(key)) return
      seen.add(key)
      found.push({ file, line, col, severity, rule, message })
    },
  }
}

/** Runs [re] (global) over [text] and calls [fn] with every match. */
function each(text, re, fn) {
  re.lastIndex = 0
  let m
  while ((m = re.exec(text))) {
    fn(m)
    if (m[0].length === 0) re.lastIndex++
  }
}

// ---- CSS -------------------------------------------------------------------------------------------------

/** Comments, strings and url(...) contents replaced by spaces; line breaks and positions stay. */
/** Why a text of at most so many lines is not cut with CSS. See "Text: the height of a line" in PORTING.md. */
const LINE_CLAMP =
  'line-clamp gives the text another height on old TVs and cuts it after a whole word, not as Android does: use <Lines max={n}> from src/kit/Lines.tsx'

export function maskCss(css) {
  const out = css.split('')
  const blank = (a, b) => {
    for (let k = a; k < b; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' '
  }
  let i = 0
  while (i < css.length) {
    const c = css[i]
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2)
      const stop = end < 0 ? css.length : end + 2
      blank(i, stop)
      i = stop
    } else if (c === '"' || c === "'") {
      let j = i + 1
      while (j < css.length && css[j] !== c && css[j] !== '\n') j += css[j] === '\\' ? 2 : 1
      blank(i + 1, Math.min(j, css.length))
      i = j + 1
    } else if ((c === 'u' || c === 'U') && /^url\(\s*[^'"\s)]/i.test(css.slice(i, i + 12))) {
      const open = css.indexOf('(', i)
      const close = css.indexOf(')', open)
      const stop = close < 0 ? css.length : close
      blank(open + 1, stop)
      i = stop + 1
    } else i++
  }
  return out.join('')
}

const AT_BLOCKS_WITH_RULES = /^@(?:-webkit-)?(?:media|supports|keyframes|font-face|page|-webkit-keyframes|document|viewport)\b/i

/**
 * @param {string} css
 * @param {string} file
 * @param {{ warnPx?: boolean }} [options] warnPx: warn about px lengths (for *.module.css, which uses dp)
 * @returns {Finding[]}
 */
export function lintCss(css, file, options = {}) {
  const r = reporter(file, css)
  const m = maskCss(css)
  const prop = (names) => new RegExp(`(?:^|[;{}\\s])(${names})\\s*:`, 'gi')

  each(m, /(?:^|[;{}\s])((?:-webkit-)?grid(?:-[a-z-]+)?)\s*:|display\s*:\s*(?:-webkit-|-ms-)?(?:inline-)?grid\b/gi, (x) =>
    r.add(x.index + x[0].search(/\S/), 'error', 'css-grid', 'grid layout does not exist on a 2018 TV: use flexbox (and margins) instead'),
  )
  each(m, prop('gap|row-gap|column-gap'), (x) =>
    r.add(x.index + x[0].search(/[a-z]/i), 'error', 'css-gap', 'gap does not work in flexbox on old TVs: use margins instead'),
  )
  each(m, prop('aspect-ratio'), (x) =>
    r.add(x.index + x[0].search(/[a-z]/i), 'error', 'css-aspect-ratio', 'aspect-ratio is missing on old TVs: size both sides, or use the padding-top trick'),
  )
  each(m, prop('inset(?:-[a-z]+)*'), (x) =>
    r.add(x.index + x[0].search(/[a-z]/i), 'error', 'css-inset', 'inset is missing on old TVs: write top, right, bottom and left'),
  )
  each(m, /(^|[^\w-])(clamp|min|max)\s*\(/gi, (x) =>
    r.add(x.index + x[1].length, 'error', 'css-math-function', `${x[2]}() is missing on old TVs: calc() works, or choose one size`),
  )
  each(m, /:(is|where|has)\s*\(|:focus-visible\b|:focus-within\b/gi, (x) =>
    r.add(x.index, 'error', 'css-selector', `${x[0].replace(/\s*\($/, '')} is missing on old TVs: the app uses data-focused / data-has-focus instead`),
  )
  each(m, /position\s*:\s*(?:-webkit-)?sticky\b/gi, (x) =>
    r.add(x.index, 'error', 'css-sticky', 'position: sticky is missing on old TVs: position it yourself'),
  )
  each(m, /(?:^|[;{}\s])(?:-webkit-)?backdrop-filter\s*:/gi, (x) =>
    r.add(x.index + x[0].search(/[-a-z]/i), 'error', 'css-backdrop-filter', 'backdrop-filter is missing on old TVs: use a see-through colour'),
  )
  each(m, /(?:^|[;{}\s])(?:-webkit-)?line-clamp\s*:/gi, (x) =>
    r.add(x.index + x[0].search(/[-a-z]/i), 'error', 'css-line-clamp', LINE_CLAMP),
  )
  each(m, /@container\b/gi, (x) => r.add(x.index, 'error', 'css-container', '@container is missing on old TVs'))
  each(m, /@layer\b/gi, (x) => r.add(x.index, 'error', 'css-layer', '@layer is missing on old TVs: the whole rule is ignored'))
  each(m, /\b(?:rgba?|hsla?)\(\s*[-+]?[\d.]+(?:%|deg)?\s+[-+]?[\d.]/gi, (x) =>
    r.add(x.index, 'error', 'css-color-space-syntax', 'colours with spaces and a slash are missing on old TVs: write rgba(r, g, b, a)'),
  )
  each(m, /\b(?:rgba?|hsla?)\([^)]*\/[^)]*\)/gi, (x) =>
    r.add(x.index, 'error', 'css-color-space-syntax', 'colours with spaces and a slash are missing on old TVs: write rgba(r, g, b, a)'),
  )
  each(m, /(?:^|[^\w.#-])(?:\d*\.?\d+)(dvh|svh|lvh|dvw|svw|lvw|dvi|dvb|svi|svb|lvi|lvb)\b/gi, (x) =>
    r.add(x.index + x[0].search(/\d|\./), 'error', 'css-viewport-unit', `${x[1]} is missing on old TVs: the app is drawn on a fixed 1920 x 1080 stage`),
  )
  each(m, /#(?:[0-9a-f]{4}|[0-9a-f]{8})\b/gi, (x) =>
    r.add(x.index, 'error', 'css-hex-alpha', 'a colour with four or eight hex digits is missing on old TVs: write rgba(r, g, b, a)'),
  )
  each(m, prop('place-items|place-content|place-self'), (x) =>
    r.add(x.index + x[0].search(/[a-z]/i), 'error', 'css-place', 'place-items / place-content / place-self are missing on old TVs: write align-* and justify-*'),
  )

  nesting(m, (index) => r.add(index, 'error', 'css-nesting', 'nested rules are missing on old TVs: write each rule on its own'))

  if (options.warnPx) {
    each(m, /(?:^|[^\w.#-])(\d*\.?\d+)px\b/gi, (x) => {
      const lineStart = m.lastIndexOf('\n', x.index) + 1
      if (m.slice(lineStart, x.index).trim().startsWith('@')) return // a media query is in real pixels
      const n = Number(x[1])
      if (n === 0 || n === 1) return
      r.add(x.index + x[0].search(/\d|\./), 'warning', 'css-px', `${x[1]}px: sizes in the app are copied from Android in dp (write ${x[1]}dp, or ${Number(x[1]) / 2}dp for ${x[1]}px)`)
    })
  }
  return r.found
}

/** Finds a rule or an at-rule that opens inside a rule (CSS nesting). */
function nesting(masked, onFound) {
  const stack = []
  let start = 0
  for (let i = 0; i < masked.length; i++) {
    const c = masked[i]
    if (c === '{') {
      const prelude = masked.slice(start, i).trim()
      const isAt = prelude.startsWith('@')
      const kind = isAt ? (AT_BLOCKS_WITH_RULES.test(prelude) ? 'at-rules' : 'at-other') : 'rule'
      const parent = stack[stack.length - 1]
      if (parent === 'rule' && prelude !== '') onFound(start + masked.slice(start, i).search(/\S|$/))
      stack.push(kind)
      start = i + 1
    } else if (c === '}') {
      stack.pop()
      start = i + 1
    } else if (c === ';') start = i + 1
  }
}

// ---- JavaScript and TypeScript ---------------------------------------------------------------------------

const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'delete', 'void', 'throw', 'instanceof', 'new', 'yield', 'await'])
const REGEX_AFTER_CHAR = '(,=:[!&|?{};+-*%<>~^}'

/**
 * Replaces comments, strings, template texts and regular expressions by spaces (positions and line breaks
 * stay) and lists the regular expressions on the way.
 * @returns {{ code: string, regexes: Array<{ index: number, body: string, flags: string }> }}
 */
export function maskJs(src) {
  const out = src.split('')
  const n = src.length
  const regexes = []
  const blank = (a, b) => {
    for (let k = a; k < b; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' '
  }
  const braces = []
  let template = false
  let last = ''
  let lastWord = ''
  let i = 0
  while (i < n) {
    const c = src[i]
    if (template) {
      if (c === '\\') {
        blank(i, Math.min(i + 2, n))
        i += 2
      } else if (c === '`') {
        template = false
        last = '`'
        i++
      } else if (c === '$' && src[i + 1] === '{') {
        braces.push('tpl')
        template = false
        last = '{'
        i += 2
      } else {
        blank(i, i + 1)
        i++
      }
      continue
    }
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++
    } else if (c === '/' && src[i + 1] === '/') {
      let j = src.indexOf('\n', i)
      if (j < 0) j = n
      blank(i, j)
      i = j
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2)
      const stop = end < 0 ? n : end + 2
      blank(i, stop)
      i = stop
    } else if (c === '"' || c === "'") {
      let j = i + 1
      // A string ends at its quote or at the end of the line: an apostrophe in JSX text must not run on.
      while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1
      const interior = src.slice(i + 1, Math.min(j, n))
      if (last === '(' && lastWord === 'RegExp' && src[j] === c) {
        const flags = /^\s*,\s*(['"])([a-z]*)\1/.exec(src.slice(j + 1, j + 40))
        regexes.push({ index: i + 1, body: interior.replace(/\\\\/g, '\\'), flags: flags ? flags[2] : '' })
      }
      blank(i + 1, Math.min(j, n))
      i = j + 1
      last = c
    } else if (c === '`') {
      template = true
      i++
    } else if (c === '{') {
      braces.push('plain')
      last = c
      i++
    } else if (c === '}') {
      if (braces.pop() === 'tpl') template = true
      last = c
      i++
    } else if (c === '/') {
      const regexAllowed =
        last === '' || REGEX_AFTER_CHAR.includes(last) || (last === 'w' && REGEX_AFTER_WORD.has(lastWord))
      // `/>` ends a tag, but `/>/` is a regular expression.
      const jsxClose = src[i - 1] === '<' || (src[i + 1] === '>' && src[i + 2] !== '/')
      let end = -1
      if (regexAllowed && !jsxClose) {
        let j = i + 1
        let inClass = false
        while (j < n && src[j] !== '\n') {
          const d = src[j]
          if (d === '\\') j += 2
          else if (d === '[') (inClass = true), j++
          else if (d === ']') (inClass = false), j++
          else if (d === '/' && !inClass) {
            end = j
            break
          } else j++
        }
      }
      if (end > i + 1) {
        const flags = /^[a-z]*/.exec(src.slice(end + 1, end + 12))[0]
        regexes.push({ index: i + 1, body: src.slice(i + 1, end), flags })
        blank(i + 1, end)
        i = end + 1 + flags.length
        last = 'x'
      } else {
        last = c
        i++
      }
    } else if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1
      while (j < n && /[\w$]/.test(src[j])) j++
      lastWord = src.slice(i, j)
      last = 'w'
      i = j
    } else if (/[0-9]/.test(c)) {
      let j = i + 1
      while (j < n && /[\w.]/.test(src[j])) j++
      last = '0'
      i = j
    } else {
      last = c
      i++
    }
  }
  return { code: out.join(''), regexes }
}

/** What a regular expression uses that Chromium 53 does not have. */
export function regexProblems(body, flags) {
  const problems = []
  for (const f of flags) {
    if (f === 's') problems.push('the s flag (dot matches line breaks): write [\\s\\S] instead')
    else if (f === 'd') problems.push('the d flag (match indices)')
    else if (f === 'v') problems.push('the v flag')
  }
  let inClass = false
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if (c === '\\') {
      const d = body[i + 1]
      if ((d === 'p' || d === 'P') && body[i + 2] === '{') problems.push('\\p{...} (Unicode property classes): list the characters, as src/core/UnicodeClasses.ts does')
      else if (d === 'k' && body[i + 2] === '<') problems.push('a named back reference \\k<name>')
      i++
    } else if (c === '[') inClass = true
    else if (c === ']') inClass = false
    else if (!inClass && c === '(' && body[i + 1] === '?' && body[i + 2] === '<') {
      if (body[i + 3] === '=' || body[i + 3] === '!') problems.push('lookbehind (?<= or (?<!: restructure the match')
      else problems.push('a named group (?<name>: use a numbered group')
    }
  }
  return Array.from(new Set(problems))
}

const SOURCE_RULES = [
  [/\b(?:Webkit|webkit)?[Ll]ineClamp\b/g, 'line-clamp', LINE_CLAMP],
  [/\bstructuredClone\b/g, 'structured-clone', 'structuredClone is missing on old TVs: copy by hand or with JSON'],
  [/\bIntl\s*\.\s*(PluralRules|RelativeTimeFormat|ListFormat|Segmenter)\b/g, 'intl', 'Intl.$1 is missing on old TVs: write the rule by hand'],
  [/\.\s*formatToParts\s*\(/g, 'format-to-parts', 'formatToParts is missing on old TVs'],
  [/\bResizeObserver\b/g, 'resize-observer', 'ResizeObserver is missing on old TVs: the stage has a fixed size, measure when you draw'],
  [/\bnew\s+Worker\s*\(/g, 'worker', 'Web Workers are not reliable on TVs: give the screen a turn with TimeSlicer instead'],
  [/\bBigInt\b/g, 'bigint', 'BigInt is missing on old TVs: ids and times fit in a number'],
  [/(?<![\w.$])(?:0[xXoObB][\da-fA-F_]+|\d[\d_]*)n\b/g, 'bigint', 'a BigInt literal is missing on old TVs: ids and times fit in a number'],
  // A text size in a style object gets no font of its size (see "Text: the width of a line" in PORTING.md). A type
  // (`fontSize: number`) is no style.
  [/\bfontSize\s*:(?!\s*number\b)/g, 'font-size-in-code', 'a text size in a style object: use fontSize(sp) from src/kit/text.ts, which also picks the font of that size'],
  [/\.\s*toLocale(?:Lower|Upper)Case\b/g, 'to-locale-case', 'toLocaleLowerCase / toLocaleUpperCase differ per TV: use toLowerCase / toUpperCase'],
]

/**
 * @param {string} src
 * @param {string} file
 * @param {{ built?: boolean, isCollections?: boolean }} [options] built: a file from dist/ (checks that
 *   the build translated it: only regular expressions and syntax newer than Chromium 53); isCollections: src/kit/collections.ts, the one place that may call .sort(
 * @returns {Finding[]}
 */
export function lintJs(src, file, options = {}) {
  const r = reporter(file, src)
  const { code, regexes } = maskJs(src)

  for (const re of regexes) {
    for (const problem of regexProblems(re.body, re.flags)) {
      r.add(re.index, 'error', 'regex', `regular expression uses ${problem}`)
    }
  }

  if (options.built) {
    // Chromium 53 runs arrow functions, classes and template literals (ES2015), so those are fine. What it
    // cannot run, and a translated build must not contain, is newer than that.
    each(code, /\basync\b(?=\s*(?:function\b|\(|[A-Za-z_$]))/g, (x) =>
      r.add(x.index, 'error', 'untranslated-async', 'async function in the built code: the build did not translate it for old TVs'),
    )
    each(code, /\?\.(?!\d)/g, (x) => r.add(x.index, 'error', 'untranslated-optional-chain', '?. in the built code: the build did not translate it for old TVs'))
    each(code, /\?\?/g, (x) => r.add(x.index, 'error', 'untranslated-nullish', '?? in the built code: the build did not translate it for old TVs'))
    each(code, /\bcatch\s*\{/g, (x) => r.add(x.index, 'error', 'untranslated-catch', 'catch without a variable in the built code: the build did not translate it for old TVs'))
    objectSpread(code, (index) => r.add(index, 'error', 'untranslated-object-spread', 'object spread or rest in the built code: the build did not translate it for old TVs'))
    return r.found
  }

  for (const [re, rule, message] of SOURCE_RULES) {
    each(code, new RegExp(re.source, re.flags), (x) => r.add(x.index, 'error', rule, message.replace('$1', x[1] ?? '')))
  }
  if (!options.isCollections) {
    each(code, /\.\s*sort\s*\(/g, (x) =>
      r.add(x.index, 'error', 'sort', '.sort( is not stable before Chromium 70: use sortedWith / sortedBy from src/kit/collections.ts'),
    )
  }
  return r.found
}

/** Finds `...` directly inside braces: object spread and object rest (Chromium 60), not array or call spread. */
function objectSpread(code, onFound) {
  const stack = []
  for (let i = 0; i < code.length; i++) {
    const c = code[i]
    if (c === '{' || c === '[' || c === '(') stack.push(c)
    else if (c === '}' || c === ']' || c === ')') stack.pop()
    else if (c === '.' && code[i + 1] === '.' && code[i + 2] === '.' && stack[stack.length - 1] === '{') {
      onFound(i)
      i += 2
    }
  }
}

// ---- walking the folders ---------------------------------------------------------------------------------

function walk(dir, keep, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir).sort()) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const path = join(dir, name)
    const info = statSync(path)
    if (info.isDirectory()) walk(path, keep, out)
    else if (keep(path)) out.push(path)
  }
  return out
}

const isTest = (p) => /\.test\.[cm]?[jt]sx?$/.test(p)

// The phone app (src/phone/, dist/phone/) never runs on a TV: phones have current engines (Safari's on an
// iPhone, Chrome's on Android). The shared code it uses is still checked, where it lives.
const PHONE = join('src', 'phone')
const forTv = (root) => (p) => relative(root, p).indexOf(PHONE) !== 0

/**
 * Checks src/ and, when there is one, dist/.
 * @returns {Finding[]}
 */
export function lintTree(root) {
  /** @type {Finding[]} */
  const findings = []
  const name = (p) => relative(root, p).split(sep).join('/')

  const tv = forTv(root)
  for (const p of walk(join(root, 'src'), (p) => p.endsWith('.css') && tv(p))) {
    findings.push(...lintCss(readFileSync(p, 'utf8'), name(p), { warnPx: p.endsWith('.module.css') }))
  }
  for (const p of walk(join(root, 'src'), (p) => /\.[tj]sx?$/.test(p) && !p.endsWith('.d.ts') && !isTest(p) && tv(p))) {
    const rel = name(p)
    findings.push(...lintJs(readFileSync(p, 'utf8'), rel, { isCollections: rel === 'src/kit/collections.ts' }))
  }

  const dist = join(root, 'dist')
  if (existsSync(dist)) {
    for (const platform of readdirSync(dist)) {
      if (platform === 'phone') continue
      const assets = join(dist, platform, 'assets')
      if (!existsSync(assets) || !statSync(assets).isDirectory()) continue
      for (const p of walk(assets, (p) => p.endsWith('.js'))) findings.push(...lintJs(readFileSync(p, 'utf8'), name(p), { built: true }))
      for (const p of walk(assets, (p) => p.endsWith('.css'))) findings.push(...lintCss(readFileSync(p, 'utf8'), name(p)))
    }
  }
  return findings
}

export function format(f) {
  return `${f.file}:${f.line}:${f.col} ${f.severity} [${f.rule}] ${f.message}`
}

function main() {
  const args = process.argv.slice(2)
  const at = args.indexOf('--root')
  const root = at >= 0 ? args[at + 1] : fileURLToPath(new URL('..', import.meta.url))
  const findings = lintTree(root)
  const errors = findings.filter((f) => f.severity === 'error')
  const warnings = findings.filter((f) => f.severity === 'warning')
  for (const f of findings) console.log(format(f))
  const built = existsSync(join(root, 'dist')) ? 'src and dist' : 'src (no dist: build first to check the built code)'
  console.log(`\nlint:compat checked ${built}: ${errors.length} error${errors.length === 1 ? '' : 's'}, ${warnings.length} warning${warnings.length === 1 ? '' : 's'}`)
  process.exit(errors.length > 0 ? 1 : 0)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main()
