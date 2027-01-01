// res/drawable/{sym_*,ic_logo}.xml and the table in ui/Sym.kt  ->  src/gen/icons.ts
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { XMLParser } from 'fast-xml-parser'
import { GenError, HEADER, genDir, kotlin, lineOf, read, res, writeIfChanged } from './util.mjs'

const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', allowBooleanAttributes: true })

const num = (n) => String(Math.round(n * 10000) / 10000)

function colour(v, file) {
  if (v === '@android:color/white') return 'currentColor' // the drawable is a stencil, the app tints it
  if (v === '@android:color/black') return '#000000'
  const m = /^#([0-9A-Fa-f]{3,8})$/.exec(v)
  if (!m) throw new GenError(file, 0, `colour ${v} is not supported`)
  let h = m[1]
  if (h.length === 3) h = h.replace(/./g, '$&$&')
  if (h.length === 4) h = h.replace(/./g, '$&$&')
  if (h.length === 6) return `#${h.toUpperCase()}`
  if (h.length === 8) {
    const a = parseInt(h.slice(0, 2), 16)
    const rgb = h.slice(2)
    if (a === 255) return `#${rgb.toUpperCase()}`
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(rgb.slice(i, i + 2), 16))
    return `rgba(${r}, ${g}, ${b}, ${num(a / 255)})`
  }
  throw new GenError(file, 0, `colour ${v} is not supported`)
}

const dpNum = (v, file) => {
  const m = /^([0-9.]+)(dp|dip)?$/.exec(v)
  if (!m) throw new GenError(file, 0, `size ${v} is not supported`)
  return Number(m[1])
}

const PATH_ATTRS = new Set(['pathData', 'fillColor', 'fillAlpha', 'fillType', 'strokeColor', 'strokeWidth', 'strokeAlpha', 'strokeLineCap', 'strokeLineJoin', 'strokeMiterLimit', 'name'])
const GROUP_ATTRS = new Set(['translateX', 'translateY', 'scaleX', 'scaleY', 'rotation', 'pivotX', 'pivotY', 'name'])
const GRADIENT_ATTRS = new Set(['type', 'centerX', 'centerY', 'gradientRadius', 'startX', 'startY', 'endX', 'endY'])
const VECTOR_ATTRS = new Set(['width', 'height', 'viewportWidth', 'viewportHeight', 'autoMirrored', 'tint', 'name', 'alpha'])

function attrs(node, allowed, file, what) {
  const a = {}
  for (const [k, v] of Object.entries(node[':@'] ?? {})) {
    const key = k.replace(/^android:/, '')
    if (k.startsWith('xmlns')) continue
    if (!allowed.has(key)) throw new GenError(file, 0, `<${what}> attribute ${k} is not supported by the converter`)
    a[key] = v
  }
  return a
}

function groupTransform(a) {
  const f = (k, d) => (a[k] === undefined ? d : Number(a[k]))
  const [tx, ty, sx, sy, rot, px, py] = [f('translateX', 0), f('translateY', 0), f('scaleX', 1), f('scaleY', 1), f('rotation', 0), f('pivotX', 0), f('pivotY', 0)]
  // Android: scale and rotate around the pivot, then move by translate.
  const parts = []
  if (tx + px || ty + py) parts.push(`translate(${num(tx + px)} ${num(ty + py)})`)
  if (rot) parts.push(`rotate(${num(rot)})`)
  if (sx !== 1 || sy !== 1) parts.push(`scale(${num(sx)} ${num(sy)})`)
  if (px || py) parts.push(`translate(${num(-px)} ${num(-py)})`)
  return parts.join(' ') || undefined
}

/** `<aapt:attr name="android:fillColor"><gradient …>`: a colour that changes over the drawing. */
function gradients(nodes, file) {
  const found = {}
  for (const n of nodes) {
    if (!n['aapt:attr']) continue
    const key = (n[':@']?.name ?? '').replace(/^android:/, '')
    const g = n['aapt:attr'].find((c) => c.gradient)
    if (!g || !['fillColor', 'strokeColor'].includes(key)) throw new GenError(file, 0, '<aapt:attr> without a gradient for a fill or a stroke')
    const a = attrs(g, GRADIENT_ATTRS, file, 'gradient')
    const at = (k) => Number(a[k])
    const stops = g.gradient.filter((c) => c.item).map((c) => {
      const s = attrs(c, new Set(['offset', 'color']), file, 'item')
      const m = /^#([0-9A-Fa-f]{2})([0-9A-Fa-f]{6})$/.exec(s.color)
      if (!m) throw new GenError(file, 0, `a gradient's colour is #AARRGGBB, not ${s.color}`)
      return { offset: Number(s.offset), colour: `#${m[2].toUpperCase()}`, opacity: Number(num(parseInt(m[1], 16) / 255)) }
    })
    if (a.type === 'radial') found[key] = { r: at('gradientRadius'), x: at('centerX'), y: at('centerY'), stops }
    else if (a.type === 'linear') found[key] = { x: at('startX'), y: at('startY'), x2: at('endX'), y2: at('endY'), stops }
    else throw new GenError(file, 0, `gradient ${a.type} is not supported`)
  }
  return found
}

function convertChildren(nodes, file) {
  const out = []
  for (const n of nodes) {
    const tag = Object.keys(n).find((k) => k !== ':@' && k !== '#text')
    if (!tag) continue
    if (tag === 'path') {
      const a = attrs(n, PATH_ATTRS, file, 'path')
      if (!a.pathData) throw new GenError(file, 0, '<path> without pathData')
      const p = { d: a.pathData }
      if (a.fillColor !== undefined) p.fill = colour(a.fillColor, file)
      if (a.fillAlpha !== undefined) p.fillOpacity = Number(a.fillAlpha)
      if (a.fillType === 'evenOdd') p.fillRule = 'evenodd'
      if (a.strokeColor !== undefined) p.stroke = colour(a.strokeColor, file)
      if (a.strokeWidth !== undefined) p.strokeWidth = Number(a.strokeWidth)
      if (a.strokeAlpha !== undefined) p.strokeOpacity = Number(a.strokeAlpha)
      if (a.strokeLineCap) p.strokeLinecap = a.strokeLineCap
      if (a.strokeLineJoin) p.strokeLinejoin = a.strokeLineJoin
      if (a.strokeMiterLimit !== undefined) p.strokeMiterlimit = Number(a.strokeMiterLimit)
      // Android draws no fill unless one is given; SVG fills black. Say it.
      if (p.fill === undefined) p.fill = 'none'
      const g = gradients(n.path, file)
      if (g.fillColor) p.fill = g.fillColor
      if (g.strokeColor) p.stroke = g.strokeColor
      out.push(p)
    } else if (tag === 'group') {
      const a = attrs(n, GROUP_ATTRS, file, 'group')
      const g = { transform: groupTransform(a), children: convertChildren(n.group, file) }
      if (g.transform === undefined) delete g.transform
      out.push(g)
    } else throw new GenError(file, 0, `<${tag}> is not supported by the converter`)
  }
  return out
}

export function convertVector(file) {
  const doc = parser.parse(read(file))
  const root = doc.find((n) => n.vector)
  if (!root) throw new GenError(file, 0, 'not a <vector> drawable')
  const a = attrs(root, VECTOR_ATTRS, file, 'vector')
  const icon = {
    width: dpNum(a.width, file), height: dpNum(a.height, file),
    viewportWidth: Number(a.viewportWidth), viewportHeight: Number(a.viewportHeight),
  }
  if (a.autoMirrored === 'true') icon.autoMirrored = true
  icon.children = convertChildren(root.vector, file)
  return icon
}

/** Parse ui/Sym.kt: the enum table and the always-solid set. */
function parseSymTable() {
  const file = join(kotlin, 'ui/Sym.kt')
  const src = read(file)
  const body = /enum class Sym\([^)]*\) \{([\s\S]*?)\n\}/.exec(src)
  if (!body) throw new GenError(file, 0, 'enum class Sym not found')
  const entries = [...body[1].matchAll(/^\s*(\w+)\(R\.drawable\.(\w+), R\.drawable\.(\w+)\),?$/gm)].map((m) => ({ name: m[1], outline: m[2], filled: m[3] }))
  const lines = body[1].split('\n').filter((l) => /R\.drawable/.test(l)).length
  if (!entries.length || entries.length !== lines) throw new GenError(file, lineOf(src, src.indexOf('enum class Sym')), `read ${entries.length} of ${lines} Sym entries; the format changed`)
  const solid = /alwaysSolid = setOf\(([^)]*)\)/.exec(src)
  if (!solid) throw new GenError(file, 0, 'alwaysSolid not found')
  const alwaysSolid = [...solid[1].matchAll(/Sym\.(\w+)/g)].map((m) => m[1])
  for (const n of alwaysSolid) if (!entries.some((e) => e.name === n)) throw new GenError(file, 0, `alwaysSolid names unknown Sym.${n}`)
  return { entries, alwaysSolid }
}

export function generateIcons() {
  const { entries, alwaysSolid } = parseSymTable()
  const dir = join(res, 'drawable')
  const names = new Set()
  for (const f of readdirSync(dir).sort()) if (/^sym_.*\.xml$/.test(f)) names.add(f.replace(/\.xml$/, ''))
  // Any other drawable the Kotlin code asks for by name.
  const used = new Set()
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.kt')) for (const m of read(p).matchAll(/R\.drawable\.(\w+)/g)) used.add(m[1])
    }
  }
  walk(kotlin)
  for (const u of used) names.add(u)
  for (const e of entries) for (const n of [e.outline, e.filled]) if (!names.has(n)) throw new GenError(join(kotlin, 'ui/Sym.kt'), 0, `drawable ${n} does not exist`)

  const icons = {}
  for (const n of [...names].sort()) {
    const file = join(dir, `${n}.xml`)
    try { icons[n] = convertVector(file) } catch (e) {
      if (e.code === 'ENOENT') throw new GenError(file, 0, 'drawable used by the Kotlin code is missing')
      throw e
    }
  }
  const symNames = entries.map((e) => e.name)
  const ts = HEADER +
    `export type DrawableName = ${[...names].sort().map((n) => JSON.stringify(n)).join(' | ')}\n` +
    `/** A colour that changes along a line (x2, y2) or outwards from a point (r), in the drawing's own measure. */\n` +
    `export interface IconGradient { x: number; y: number; r?: number; x2?: number; y2?: number; stops: { offset: number; colour: string; opacity: number }[] }\n` +
    `export interface IconPath { d: string; fill: string | IconGradient; fillOpacity?: number; fillRule?: 'evenodd'; stroke?: string | IconGradient; strokeWidth?: number; strokeOpacity?: number; strokeLinecap?: string; strokeLinejoin?: string; strokeMiterlimit?: number }\n` +
    `export interface IconGroup { transform?: string; children: IconNode[] }\n` +
    `export type IconNode = IconPath | IconGroup\n` +
    `/** A vector drawable. Fills of 'currentColor' take the colour of the text around the icon. */\n` +
    `export interface IconData { width: number; height: number; viewportWidth: number; viewportHeight: number; autoMirrored?: boolean; children: IconNode[] }\n` +
    `export const drawables: Record<DrawableName, IconData> = ${JSON.stringify(icons)}\n\n` +
    `export type SymName = ${symNames.map((n) => JSON.stringify(n)).join(' | ')}\n` +
    `/** The table of ui/Sym.kt: the drawable at rest and the filled one. */\n` +
    `export const symTable: Record<SymName, { outline: DrawableName; filled: DrawableName }> = ${JSON.stringify(Object.fromEntries(entries.map((e) => [e.name, { outline: e.outline, filled: e.filled }])), null, 1)}\n` +
    `export const alwaysSolid: readonly SymName[] = ${JSON.stringify(alwaysSolid)}\n`
  const changed = writeIfChanged(join(genDir, 'icons.ts'), ts)
  return { lines: [`icons: ${Object.keys(icons).length} drawables, ${entries.length} Sym entries, ${alwaysSolid.length} always solid`], changed }
}
