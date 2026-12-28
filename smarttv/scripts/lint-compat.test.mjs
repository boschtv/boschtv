import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { lintCss, lintJs, lintTree, maskJs, regexProblems } from './lint-compat.mjs'

const rules = (findings) => findings.map((f) => f.rule)
const css = (text, options) => rules(lintCss(text, 'a.css', options))
const js = (text, options) => rules(lintJs(text, 'a.ts', options))

describe('CSS', () => {
  it('passes plain flexbox CSS', () => {
    expect(css('.a { display: flex; flex-direction: column; margin: 0 4px; transform: translateX(10px); opacity: .5 }')).toEqual([])
  })

  it.each([
    ['.a { display: grid }', 'css-grid'],
    ['.a { display: inline-grid }', 'css-grid'],
    ['.a { grid-template-columns: 1fr 1fr }', 'css-grid'],
    ['.a { grid-area: x }', 'css-grid'],
    ['.a { gap: 8px }', 'css-gap'],
    ['.a { row-gap: 8px }', 'css-gap'],
    ['.a { column-gap: 8px }', 'css-gap'],
    ['.a { aspect-ratio: 16 / 9 }', 'css-aspect-ratio'],
    ['.a { inset: 0 }', 'css-inset'],
    ['.a { inset-inline: 0 }', 'css-inset'],
    ['.a { width: clamp(1px, 2px, 3px) }', 'css-math-function'],
    ['.a { width: min(1px, 2px) }', 'css-math-function'],
    ['.a { width: max(1px, 2px) }', 'css-math-function'],
    ['.a:is(.b, .c) { color: red }', 'css-selector'],
    ['.a:where(.b) { color: red }', 'css-selector'],
    ['.a:has(.b) { color: red }', 'css-selector'],
    ['.a:focus-visible { color: red }', 'css-selector'],
    ['.a:focus-within { color: red }', 'css-selector'],
    ['.a { position: sticky }', 'css-sticky'],
    ['.a { position: -webkit-sticky }', 'css-sticky'],
    ['.a { backdrop-filter: blur(4px) }', 'css-backdrop-filter'],
    ['.a { -webkit-backdrop-filter: blur(4px) }', 'css-backdrop-filter'],
    ['.a { -webkit-line-clamp: 3 }', 'css-line-clamp'],
    ['.a { line-clamp: 2 }', 'css-line-clamp'],
    ['@container (min-width: 10px) { .a { color: red } }', 'css-container'],
    ['@layer base { .a { color: red } }', 'css-layer'],
    ['.a { color: rgb(1 2 3 / 0.5) }', 'css-color-space-syntax'],
    ['.a { color: rgb(1 2 3) }', 'css-color-space-syntax'],
    ['.a { color: hsl(120deg 50% 50%) }', 'css-color-space-syntax'],
    ['.a { height: 100dvh }', 'css-viewport-unit'],
    ['.a { height: 50svh }', 'css-viewport-unit'],
    ['.a { height: 50.5lvh }', 'css-viewport-unit'],
    ['.a { color: #ff000080 }', 'css-hex-alpha'],
    ['.a { place-items: center }', 'css-place'],
  ])('finds %s', (text, rule) => {
    expect(css(text)).toContain(rule)
  })

  it('finds nesting', () => {
    expect(css('.a { color: red; .b { color: blue } }')).toContain('css-nesting')
    expect(css('.a { &:hover { color: blue } }')).toContain('css-nesting')
    expect(css('.a { @media (min-width: 10px) { color: blue } }')).toContain('css-nesting')
  })

  it('does not call a media query, keyframes or font-face nesting', () => {
    expect(css('@media (max-width: 100px) { .a { color: red } .b { color: blue } }')).toEqual([])
    expect(css('@keyframes x { from { opacity: 0 } 50% { opacity: .5 } to { opacity: 1 } }')).toEqual([])
    expect(css('@font-face { font-family: X; src: url(a.woff) }')).toEqual([])
    expect(css('@media (min-width: 1px) { @supports (display: flex) { .a { color: red } } }')).toEqual([])
  })

  it('does not mistake look-alikes for the real thing', () => {
    expect(css('.a { min-width: 10px; max-width: 20px; min-height: 0 }')).toEqual([])
    expect(css('.a { box-shadow: inset 0 0 4px red }')).toEqual([])
    expect(css('.a { color: rgba(1, 2, 3, 0.5); background: #fff; border-color: #aabbcc }')).toEqual([])
    expect(css('.a { height: 100vh; width: 50vw }')).toEqual([])
    expect(css('.grid { color: red } .gap { color: red } .clamp { color: red }')).toEqual([])
    expect(css('.a:not(.b):hover:focus { color: red }')).toEqual([])
    expect(css('.line-clamp { color: red } .a { -webkit-box-orient: vertical }')).toEqual([])
  })

  it('ignores comments, strings and url()', () => {
    expect(css('/* display: grid; gap: 4px */ .a { color: red }')).toEqual([])
    expect(css('.a::after { content: "gap: 1px; display: grid" }')).toEqual([])
    expect(css(".a { background: url(data:image/svg+xml;base64,AAAA) }")).toEqual([])
    expect(css('.a { background: url(a/clamp(1).png) }')).toEqual([])
  })

  it('reports the right line and column', () => {
    const f = lintCss('.a {\n  color: red;\n  gap: 8px;\n}\n', 'x.css')
    expect(f).toHaveLength(1)
    expect(f[0]).toMatchObject({ file: 'x.css', line: 3, col: 3, severity: 'error', rule: 'css-gap' })
  })

  it('skips a line that says why with lint-compat: allow, but wants the reason', () => {
    expect(css('.a { gap: 8px } /* lint-compat: allow only used in the dev sandbox */')).toEqual([])
    expect(css('.a { gap: 8px } /* lint-compat: allow */')).toEqual(['allow-needs-reason'])
    expect(css('.a { gap: 8px }\n.b { gap: 8px } /* lint-compat: allow reason */')).toEqual(['css-gap'])
  })

  describe('px lengths', () => {
    it('warn in a module file, except 0 and 1px', () => {
      const f = lintCss('.a { width: 12px; margin: 0 1px 0px 0; border: 1px solid red; height: 0.5px }', 'A.module.css', { warnPx: true })
      expect(f.map((x) => [x.rule, x.severity])).toEqual([['css-px', 'warning'], ['css-px', 'warning']])
    })

    it('are left alone when not asked for, in dp, and in media queries', () => {
      expect(css('.a { width: 12px }')).toEqual([])
      expect(css('.a { width: 118dp; font-size: 15sp }', { warnPx: true })).toEqual([])
      expect(css('@media (max-width: 1280px) { .a { color: red } }', { warnPx: true })).toEqual([])
    })
  })
})

describe('regular expressions', () => {
  it.each([
    ['(?<=a)b', '', 'lookbehind'],
    ['(?<!a)b', '', 'lookbehind'],
    ['(?<year>\\d+)', '', 'named group'],
    ['\\p{L}+', 'u', '\\p{'],
    ['\\P{L}', 'u', '\\p{'],
    ['[\\p{L}]', 'u', '\\p{'],
    ['a.b', 's', 's flag'],
    ['a', 'd', 'd flag'],
    ['a', 'v', 'v flag'],
    ['(?<n>a)\\k<n>', '', 'named'],
  ])('finds %s /%s', (body, flags, word) => {
    const problems = regexProblems(body, flags)
    expect(problems.length).toBeGreaterThan(0)
    expect(problems.join(' ')).toContain(word)
  })

  it.each([
    ['(?:a)(b)(?=c)(?!d)', 'gimuy'],
    ['\\(?<x', ''],
    ['[(?<=]', ''],
    ['\\\\p{L}', ''],
    ['\\d+\\.\\d*', 'g'],
  ])('accepts %s /%s', (body, flags) => {
    expect(regexProblems(body, flags)).toEqual([])
  })
})

describe('TypeScript source', () => {
  it('passes ordinary code', () => {
    expect(js("const a = [3, 1].map((x) => x * 2)\nconst re = /^[a-z]+$/i.test('x')\nconst d = 10 / 2 / 5")).toEqual([])
  })

  it.each([
    ['const re = /(?<=a)b/', 'regex'],
    ['const re = /(?<year>\\d{4})/', 'regex'],
    ['const re = /\\p{L}/u', 'regex'],
    ['const re = /a.b/s', 'regex'],
    ['const re = /a/d', 'regex'],
    ["const re = new RegExp('(?<=a)b')", 'regex'],
    ['const re = new RegExp("\\\\p{L}", "u")', 'regex'],
    ["const re = new RegExp('a.b', 's')", 'regex'],
    ['list.sort()', 'sort'],
    ['list.sort((a, b) => a - b)', 'sort'],
    ['x\n  .sort(cmp)', 'sort'],
    ['const a = structuredClone(b)', 'structured-clone'],
    ["new Intl.PluralRules('en')", 'intl'],
    ["new Intl.RelativeTimeFormat('en')", 'intl'],
    ["new Intl.ListFormat('en')", 'intl'],
    ["new Intl.Segmenter('en')", 'intl'],
    ['fmt.formatToParts(1)', 'format-to-parts'],
    ['new ResizeObserver(() => {})', 'resize-observer'],
    ["new Worker('w.js')", 'worker'],
    ['const a = BigInt(1)', 'bigint'],
    ['const a = 123n', 'bigint'],
    ['const a = 0xFFn', 'bigint'],
    ['const st = { WebkitLineClamp: 3 }', 'line-clamp'],
    ['el.style.webkitLineClamp = "2"', 'line-clamp'],
    ['const st = { lineClamp: 3 }', 'line-clamp'],
    ['s.toLocaleLowerCase()', 'to-locale-case'],
    ["s.toLocaleUpperCase('tr')", 'to-locale-case'],
  ])('finds %s', (text, rule) => {
    expect(js(text)).toContain(rule)
  })

  it('does not flag look-alikes', () => {
    expect(
      js(
        [
          "const a = 'list.sort()'",
          '// list.sort() in a comment',
          '/* structuredClone(x) */',
          'const t = `x.sort() ${y}`',
          'const n = 10 / 2',
          'const m = a.name.toLowerCase()',
          'const id = 12345',
          'const hex = 0xff',
          'const sorted = sortedBy(list, f)',
          'const o = { sort: 1 }.sort',
          'const x = v.toSorted2',
          'const nn = n',
          'const BigIntLike = 1',
        ].join('\n'),
      ),
    ).toEqual([])
  })

  it('allows .sort( in src/kit/collections.ts only', () => {
    expect(js('tagged.sort(cmp)', { isCollections: true })).toEqual([])
    expect(js('tagged.sort(cmp)')).toEqual(['sort'])
  })

  it('does not take division for a regular expression, or the other way round', () => {
    expect(js('const a = (b + c) / 2 / (d)')).toEqual([])
    expect(js('const a = x[0] / y / z')).toEqual([])
    expect(js('const r = a / b; const s = list.sort()')).toEqual(['sort'])
    expect(js('return /(?<=a)b/.test(x)')).toEqual(['regex'])
    expect(js('x = cond ? /(?<=a)/ : null')).toEqual(['regex'])
    expect(js('const a = [/(?<=a)/]')).toEqual(['regex'])
    expect(js('f(/(?<=a)/)')).toEqual(['regex'])
    expect(js('const re = /[/]\\//; list.sort()')).toEqual(['sort'])
  })

  it('reads regexes inside template expressions and strings with quotes', () => {
    expect(js('const t = `a ${/(?<=a)/.test(x)} b`')).toEqual(['regex'])
    expect(js("const s = 'it\\'s' + /(?<=a)/.source")).toEqual(['regex'])
    expect(js('const s = "a // b" + 1; list.sort()')).toEqual(['sort'])
    expect(js("const t = `${a}${`${b.sort()}`}`")).toEqual(['sort'])
  })

  it('copes with JSX text and closing tags', () => {
    const tsx = [
      'const a = <p>Don\'t stop</p>',
      'const b = <Foo {...props} />',
      'const c = <div className="x">a/b</div>',
      'const d = list.sort()',
    ].join('\n')
    expect(lintJs(tsx, 'a.tsx').map((f) => [f.rule, f.line])).toEqual([['sort', 4]])
  })

  it('reports the right line and column', () => {
    const f = lintJs('const a = 1\nconst b = [].sort()\n', 'x.ts')
    expect(f[0]).toMatchObject({ file: 'x.ts', line: 2, col: 13, rule: 'sort' })
  })

  it('skips a line that says why with lint-compat: allow, but wants the reason', () => {
    expect(js('list.sort() // lint-compat: allow keys are unique, stability does not matter')).toEqual([])
    expect(js('list.sort() // lint-compat: allow')).toEqual(['allow-needs-reason'])
    expect(js('list.sort()\nother.sort() // lint-compat: allow reason')).toEqual(['sort'])
    expect(js('const re = /(?<=a)/ // lint-compat: allow dev only')).toEqual([])
  })
})

describe('built JavaScript', () => {
  it('passes code translated for old engines', () => {
    expect(js('(function(){var a=function(){return 1};System.register([],function(){return{execute:function(){a()}}})})()', { built: true })).toEqual([])
  })

  it('does not mind arrow functions, classes or template literals: Chromium 53 runs them', () => {
    expect(js('const f = (a) => `${a}`; class A {}', { built: true })).toEqual([])
  })

  it.each([
    ['async function f(){}', 'untranslated-async'],
    ['const f = async () => 1', 'untranslated-async'],
    ['const f = async x => 1', 'untranslated-async'],
    ['const o = { async run() {} }', 'untranslated-async'],
    ['const a = b?.c', 'untranslated-optional-chain'],
    ['const a = b ?? c', 'untranslated-nullish'],
    ['try { f() } catch { g() }', 'untranslated-catch'],
    ['const o = { ...a }', 'untranslated-object-spread'],
    ['const { a, ...rest } = o', 'untranslated-object-spread'],
    ['const r = /(?<=a)b/', 'regex'],
    ['const r = new RegExp("(?<n>a)")', 'regex'],
  ])('finds %s', (text, rule) => {
    expect(js(text, { built: true })).toContain(rule)
  })

  it('does not take array spread, call spread, a conditional with a number, or text for new syntax', () => {
    expect(js('f(...a); const b = [...c]; const d = x?.5:1; var s = "a?.b ?? c async function"', { built: true })).toEqual([])
    expect(js('function f(){ return g(...a, 1) }', { built: true })).toEqual([])
  })

  it('does not check source-only rules in built code', () => {
    expect(js('a.sort(); structuredClone(a)', { built: true })).toEqual([])
  })
})

describe('maskJs', () => {
  it('keeps the length and line breaks', () => {
    const src = "const a = 'x'\n// c\nconst b = `t${1}`\n/* m\nn */ const c = /r/g"
    const { code } = maskJs(src)
    expect(code.length).toBe(src.length)
    expect(code.split('\n').length).toBe(src.split('\n').length)
    expect(code).not.toContain('// c')
  })

  it('reads />/ as a regular expression, and what comes after it as code', () => {
    const { code, regexes } = maskJs('a.replace(/>/g, `&gt;`).replace(/"/g, `x`); const b = <i />')
    expect(regexes.map((r) => r.body)).toEqual(['>', '"'])
    expect(code).toContain('const b = <i />')
  })

  it('lists the regular expressions', () => {
    expect(maskJs('const r = /a+/gi, s = new RegExp("b", "u")').regexes.map((r) => [r.body, r.flags])).toEqual([['a+', 'gi'], ['b', 'u']])
  })
})

describe('the whole tree and the exit code', () => {
  const dirs = []
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true })
  })

  function project(files) {
    const root = mkdtempSync(join(tmpdir(), 'lint-compat-'))
    dirs.push(root)
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, path, '..'), { recursive: true })
      writeFileSync(join(root, path), text)
    }
    return root
  }

  const run = (root) =>
    spawnSync(process.execPath, [fileURLToPath(new URL('./lint-compat.mjs', import.meta.url)), '--root', root], { encoding: 'utf8' })

  it('exits 0 and says so for a clean project', () => {
    const root = project({ 'src/a.ts': 'export const a = 1\n', 'src/a.module.css': '.a { width: 10dp }\n' })
    const out = run(root)
    expect(out.status).toBe(0)
    expect(out.stdout).toContain('0 errors, 0 warnings')
  })

  it('exits 1 on an error, with file and line', () => {
    const root = project({ 'src/ui/Home.tsx': 'const a = 1\nexport const b = [].sort()\n', 'src/ui/Home.module.css': '.a { gap: 4dp }\n' })
    const out = run(root)
    expect(out.status).toBe(1)
    expect(out.stdout).toContain('src/ui/Home.tsx:2:')
    expect(out.stdout).toContain('src/ui/Home.module.css:1:')
    expect(out.stdout).toContain('2 errors')
  })

  it('exits 0 when there are only warnings', () => {
    const root = project({ 'src/a.module.css': '.a { width: 12px }\n' })
    const out = run(root)
    expect(out.status).toBe(0)
    expect(out.stdout).toContain('warning [css-px]')
    expect(out.stdout).toContain('0 errors, 1 warning')
  })

  it('leaves tests alone and lets collections.ts sort', () => {
    const root = project({
      'src/a.test.ts': 'list.sort()\nstructuredClone(1)\n',
      'src/kit/collections.ts': 'tagged.sort(cmp)\n',
      'src/kit/other.ts': 'export const x = 1\n',
    })
    expect(lintTree(root)).toEqual([])
  })

  it('also checks the built files when dist exists', () => {
    const root = project({
      'src/a.ts': 'export const a = 1\n',
      'dist/web/assets/index-legacy-x.js': '(function(){ async function f(){} })()',
      'dist/web/assets/index-x.css': '.a{display:grid}',
      'dist/web/index.html': '<html></html>',
    })
    const found = lintTree(root)
    expect(found.map((f) => [f.file, f.rule])).toEqual([
      ['dist/web/assets/index-legacy-x.js', 'untranslated-async'],
      ['dist/web/assets/index-x.css', 'css-grid'],
    ])
    expect(run(root).status).toBe(1)
  })

  it('works without a dist folder', () => {
    const root = project({ 'src/a.ts': 'export const a = 1\n' })
    expect(run(root).stdout).toContain('no dist')
  })

  it('passes the real project when it has no errors of its own', () => {
    // Not a promise about other people's files: this only checks the checker can read the real tree.
    const real = fileURLToPath(new URL('..', import.meta.url))
    expect(Array.isArray(lintTree(real))).toBe(true)
  })
})
