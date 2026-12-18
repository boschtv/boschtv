/**
 * Subtitle text as the subtitle layer draws it.
 *
 * [SubCue] is core/SubtitleCues.kt's line. That file is being ported to src/core/SubtitleCues.ts by
 * someone else; until it is there, this is the same shape, so its SubCue fits here as it is.
 */

/** One subtitle line: shown from [startMs] until [endMs]. [text] keeps <i>, <b> and <u> tags. */
export interface SubCue {
  startMs: number
  endMs: number
  text: string
}

/** A piece of a line with one style: what Subtitles.kt's `tagged` and `annotated` make of the tags. */
export interface Span {
  text: string
  italic: boolean
  bold: boolean
  underline: boolean
}

/**
 * <i>, <b> and <u> in a line, as styled pieces (Subtitles.kt tagged). A tag left open runs to the end of
 * the line; any other markup is dropped. Leading and trailing line breaks are trimmed (annotated).
 */
export function spans(text: string): Span[] {
  const out: Span[] = []
  let italic = 0
  let bold = 0
  let underline = 0
  let buf = ''
  const flush = () => {
    if (buf) out.push({ text: buf, italic: italic > 0, bold: bold > 0, underline: underline > 0 })
    buf = ''
  }
  const body = text.replace(/^\n+|\n+$/g, '')
  let i = 0
  while (i < body.length) {
    if (body.charAt(i) === '<') {
      const end = body.indexOf('>', i)
      if (end > i) {
        const tag = body.slice(i + 1, end).trim().toLowerCase()
        const closing = tag.charAt(0) === '/'
        const name = closing ? tag.slice(1).trim() : tag
        if (name === 'i' || name === 'b' || name === 'u' || name === 'br' || name === 'br/' || name === 'br /') {
          flush()
          const step = closing ? -1 : 1
          if (name === 'i') italic = Math.max(0, italic + step)
          else if (name === 'b') bold = Math.max(0, bold + step)
          else if (name === 'u') underline = Math.max(0, underline + step)
          else buf = '\n'
          i = end + 1
          continue
        }
        // Fonts, colours and other markup from the file are left out (Subtitles.kt annotated).
        if (/^\/?[a-z]/.test(tag)) {
          i = end + 1
          continue
        }
      }
    }
    // ASS override blocks such as {\an8}.
    if (body.charAt(i) === '{' && body.charAt(i + 1) === '\\') {
      const end = body.indexOf('}', i)
      if (end > i) {
        i = end + 1
        continue
      }
    }
    buf += body.charAt(i)
    i++
  }
  flush()
  return out
}

/** "{\an8}" and its kin (positions 7, 8, 9) put a line at the top of the picture. */
export function assTop(text: string): boolean {
  return /\{\\an[789]\}/.test(text)
}

/** A line of a stream's own subtitles as plain text with <i>/<b>/<u> kept (WebVTT, AVPlay, hls.js). */
export function cleanCueText(raw: string): string {
  return raw
    .replace(/\r/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
}
