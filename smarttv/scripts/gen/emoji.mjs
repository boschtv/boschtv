// Emoji the Android app draws (Noto Color Emoji) -> public/emoji/<hex>.svg, listed in src/gen/emoji.ts.
//
// The files are fetched by hand (fetch_emoji.mjs) and kept in git. This step only checks them: every emoji the
// Android sources use must have its file, or the build stops. app/src/main/assets/icons is never read.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { GenError, HEADER, genDir, kotlin, lineOf, read, res, smarttv, writeIfChanged } from './util.mjs'

export const emojiDir = join(smarttv, 'public/emoji')

/** One emoji as Android draws it: a flag, a keycap, or a pictograph with a skin tone and joiners. */
const ELEMENT = '(?:\\p{Regional_Indicator}{2}|[0-9#*]\\uFE0F?\\u20E3|\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?)'
const SEQUENCE = new RegExp(ELEMENT + '(?:\\u200D' + ELEMENT + ')*', 'gu')

/** A pictograph with no variation selector (a play triangle, the skip signs) is text in Android: a font symbol. */
const ASKS_FOR_PICTURE = /[\uFE0F\u200D\u20E3]|\p{Emoji_Presentation}|\p{Emoji_Modifier}|\p{Regional_Indicator}/u

/** The file name of an emoji: its code points in lower-case hex joined by "_", the variation selector left out. */
export function emojiKey(text) {
  const out = []
  for (const ch of text) {
    const cp = ch.codePointAt(0)
    if (cp !== 0xfe0f) out.push(cp.toString(16))
  }
  return out.join('_')
}

/** Kotlin source without its comments (a "//" inside a string, as in a URL, stays). */
export function withoutComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:"\\])\/\/[^\n]*/g, (m, a) => a)
}

/** The emoji in a text that Android shows as pictures: [{ key, text, index }]. */
export function emojiIn(text) {
  const found = []
  SEQUENCE.lastIndex = 0
  for (let m = SEQUENCE.exec(text); m; m = SEQUENCE.exec(text)) {
    if (ASKS_FOR_PICTURE.test(m[0])) found.push({ key: emojiKey(m[0]), text: m[0], index: m.index })
  }
  return found
}

function walk(dir, out) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) { if (e.name !== 'icons') walk(p, out) } else out.push(p)
  }
  return out
}

/** Every emoji the Android sources use (Kotlin outside comments, all string resources): Map key -> { text, places }. */
export function usedEmoji(roots = [kotlin, res]) {
  const used = new Map()
  for (const root of roots) {
    for (const file of walk(root, []).sort()) {
      const kt = file.endsWith('.kt')
      if (!kt && !(file.endsWith('.xml') && /\/values[^/]*\//.test(file))) continue
      const text = kt ? withoutComments(read(file)) : read(file).replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '))
      for (const f of emojiIn(text)) {
        const e = used.get(f.key) ?? { text: f.text, places: [] }
        e.places.push({ file, line: lineOf(text, f.index) })
        used.set(f.key, e)
      }
    }
  }
  return used
}

export function filesPresent(dir = emojiDir) {
  return existsSync(dir) ? readdirSync(dir).filter((n) => /^[0-9a-f]+(?:_[0-9a-f]+)*\.svg$/.test(n)).map((n) => n.slice(0, -4)).sort() : []
}

/** The emoji with a file; throws a GenError naming the first place of each one that has none. */
export function checkEmoji(used, have) {
  const set = new Set(have)
  const missing = [...used].filter(([key]) => !set.has(key))
  if (missing.length) {
    const list = missing.map(([key, e]) => `${e.text} (${key}) at ${e.places[0].file.replace(/^.*\/app\//, 'app/')}:${e.places[0].line}`).join('; ')
    throw new GenError(emojiDir, 0, `no picture for ${missing.length} emoji the Android app uses: ${list}. Run \`node scripts/gen/fetch_emoji.mjs\` and commit public/emoji/.`)
  }
}

export function emojiModule(have) {
  return HEADER +
    `import { ownFile } from '../kit/ownFile'\n` +
    `/** The emoji that have a picture in public/emoji, by file name: code points in hex joined by "_", without the variation selector. */\n` +
    `export const emojiFiles: readonly string[] = ${JSON.stringify(have)}\n` +
    `/** Where an emoji's drawing is. */\n` +
    `export const emojiUrl = (key: string): string => ownFile(\`emoji/\${key}.svg\`)\n`
}

export function generateEmoji() {
  const used = usedEmoji()
  const have = filesPresent()
  checkEmoji(used, have)
  const changed = writeIfChanged(join(genDir, 'emoji.ts'), emojiModule(have))
  return { lines: [`emoji: ${have.length} pictures, ${used.size} used by the Android app`], changed }
}
