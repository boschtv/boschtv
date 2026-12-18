/**
 * Emoji as pictures: the Noto Color Emoji drawings Android shows (public/emoji, see THIRD_PARTY_NOTICES.md),
 * so the football, the cards and the profile faces look the same on every TV, whatever emoji font it has.
 *
 *   <Emoji>⚽</Emoji>  or  <Emoji code="26bd" />      the one picture, laid out in a line as Android lays the glyph out
 *   <EmojiText>{text}</EmojiText>  /  withEmoji(text)  a text where each emoji with a picture is replaced by it
 *
 * Sized by the text it stands in (em units): put it in a text and it takes that text's size. An emoji that has
 * no picture stays text. Which ones have a picture is src/gen/emoji.ts, written by the build; the build stops
 * when an emoji the Android app uses has none, so the app never asks for a file that is not there.
 *
 * Loading: a plain <img> whose box is fixed by CSS, so the layout is right in the first paint; the drawing is
 * in the browser's cache after the first time. [preloadEmoji] puts the files in the cache ahead of time (call
 * it with the emoji of a screen before it opens), through the same helper the posters use.
 */
import { Fragment, type ReactNode } from 'react'
import { emojiFiles, emojiUrl } from '../gen/emoji'
import css from './Emoji.module.css'
import { preload } from './Image'

const HAVE: Record<string, true> = {}
for (let i = 0; i < emojiFiles.length; i++) HAVE[emojiFiles[i]] = true

/** The longest emoji in the set, in code points (a family with skin tones is 7 or 8, a flag 2). */
const LONGEST = 10

/** The code points of a text, one number each (a surrogate pair is one). No `u` flag, no String.fromCodePoint. */
function codePoints(text: string): number[] {
  const out: number[] = []
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1)
      if (d >= 0xdc00 && d < 0xe000) { out.push((c - 0xd800) * 0x400 + (d - 0xdc00) + 0x10000); i++; continue }
    }
    out.push(c)
  }
  return out
}

function keyOf(cps: number[], from: number, to: number): string {
  let key = ''
  for (let i = from; i < to; i++) if (cps[i] !== 0xfe0f) key += (key ? '_' : '') + cps[i].toString(16)
  return key
}

/** A piece of a text: plain text, or the file name of an emoji that has a picture. */
export type Piece = string | { key: string }

/**
 * Cuts [text] into plain text and emoji with a picture. Each emoji is the longest run of code points that has a
 * file (so a skin tone, a joiner sequence or a flag stays one picture); a run without a file is left as text.
 */
export function splitEmoji(text: string, have: Record<string, true> = HAVE): Piece[] {
  // Every emoji (a keycap ends in U+20E3, a flag and a face are surrogates) has a code unit from U+2000 up.
  let any = false
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) >= 0x2000) { any = true; break }
  if (!any) return [text]
  const cps = codePoints(text)
  const pieces: Piece[] = []
  let plain = ''
  const flush = (): void => { if (plain) { pieces.push(plain); plain = '' } }
  const cpText = (a: number, b: number): string => {
    let s = ''
    for (let i = a; i < b; i++) s += cps[i] > 0xffff ? String.fromCharCode(0xd800 + ((cps[i] - 0x10000) >> 10), 0xdc00 + ((cps[i] - 0x10000) & 0x3ff)) : String.fromCharCode(cps[i])
    return s
  }
  let i = 0
  while (i < cps.length) {
    let hit = 0
    let key = ''
    for (let n = Math.min(LONGEST, cps.length - i); n >= 1; n--) {
      const k = keyOf(cps, i, i + n)
      if (have[k] === true) { hit = n; key = k; break }
    }
    if (hit === 0) {
      plain += cpText(i, i + 1)
      i++
      continue
    }
    let end = i + hit
    if (cps[end] === 0xfe0f) end++   // the variation selector after it belongs to the picture
    flush()
    pieces.push({ key })
    i = end
  }
  flush()
  return pieces
}

/** One emoji's picture, in line as Android lays out the glyph. [text] is what shows when the file fails. */
function Picture(p: { code: string; text?: string; className?: string }): JSX.Element {
  return (
    <span className={css.emoji + (p.className ? ' ' + p.className : '')}>
      <img className={css.picture} src={emojiUrl(p.code)} alt={p.text ?? ''} draggable={false} />
    </span>
  )
}

/**
 * The one picture: `<Emoji>⚽</Emoji>` or `<Emoji code="26bd" />` (hex code points joined by "_", no fe0f). With
 * no picture for it, the text itself is shown.
 */
export function Emoji(p: { children?: string; code?: string; className?: string }): JSX.Element {
  let code = p.code
  const text = p.children
  if (code === undefined && text !== undefined) {
    const pieces = splitEmoji(text.replace(/^\s+|\s+$/g, ''))
    const first = pieces[0]
    if (pieces.length === 1 && typeof first === 'object') code = first.key
  }
  if (code === undefined || HAVE[code] !== true) return <>{text ?? ''}</>
  return <Picture code={code} text={text} className={p.className} />
}

/** [text] with each emoji that has a picture replaced by it; the rest stays text. */
export function withEmoji(text: string): ReactNode {
  const pieces = splitEmoji(text)
  if (pieces.length === 1 && typeof pieces[0] === 'string') return text
  return pieces.map((piece, i) => (typeof piece === 'string' ? <Fragment key={i}>{piece}</Fragment> : <Picture key={i} code={piece.key} />))
}

/** A text in which every emoji with a picture is shown as the picture. */
export function EmojiText(p: { children: string }): JSX.Element {
  return <>{withEmoji(p.children)}</>
}

/** Puts the pictures of [emoji] (texts or file names) into the browser's cache, so they are there when drawn. */
export function preloadEmoji(emoji: readonly string[]): void {
  for (let i = 0; i < emoji.length; i++) {
    const pieces = splitEmoji(emoji[i])
    for (let j = 0; j < pieces.length; j++) {
      const piece = pieces[j]
      if (typeof piece === 'object') preload(emojiUrl(piece.key))
    }
    if (HAVE[emoji[i]] === true) preload(emojiUrl(emoji[i]))
  }
}
