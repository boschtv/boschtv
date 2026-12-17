/**
 * player/Subtitles.kt: subtitles as streaming services show them: white letters with a thin black border
 * and a sharp drop shadow, no box behind them, so they stay readable on a bright scene without hiding the
 * picture. (The player's own outline is a fixed 2dp, too thin on a light sky.)
 *
 * The drawing itself is engine/SubtitleLayer.tsx, the one implementation of Subtitles.kt's rules (letter
 * height [SIZE], margin [EDGE], lines near the top, <i>/<b>/<u> kept, colours and sizes of the file left
 * out, an online file with its scale and the viewer's offset). This file is the Kotlin-named entry the
 * players use, and holds the pieces Kotlin has here: [OnlineSubs], [nearTop], [annotated].
 *
 * Not here: subtitles that are pictures (Blu-ray, DVD, broadcast). No TV web engine hands those over.
 */
import type { SubtitleCues } from '../core/SubtitleCues'
import type { Engine } from './engine/Engine'
import { SubtitleLayer } from './engine/SubtitleLayer'
import { spans, type Span } from './engine/Cues'
import css from './Subtitles.module.css'

/** Subtitles from OpenSubtitles being shown: the lines, how much to stretch them, and in which language. */
export class OnlineSubs {
  constructor(
    readonly cues: SubtitleCues,
    readonly scale: number,
    readonly language: string,
    readonly contentKey: string,
  ) {}
}

export function Subtitles(p: { player: Engine; online?: OnlineSubs | null; offsetMs?: number; className?: string }): JSX.Element {
  const { player, online = null, offsetMs = 0, className } = p
  return (
    <div className={css.box + (className ? ' ' + className : '')}>
      <SubtitleLayer engine={player} online={online} offsetMs={offsetMs} />
    </div>
  )
}

/** Letter height as a part of the screen height: about what streaming services use, a little under the player's own 5.3%. */
export const SIZE = 0.046
export const EDGE = 0.08

/** Media3's Cue line fields, as a file places a line. */
export interface CueLine {
  /** Cue.DIMEN_UNSET is null. */
  line: number | null
  lineType: 'fraction' | 'number'
  lineAnchor: 'start' | 'middle' | 'end'
}

/** A line the file places in the top half (signs, or a speaker at the bottom of the picture). */
export function nearTop(c: CueLine): boolean {
  if (c.line === null) return false
  if (c.lineType === 'fraction') return c.lineAnchor !== 'end' && c.line < 0.5
  return c.line >= 0 // counted from the top; negative lines count from the bottom
}

/**
 * Keeps italics, bold and underlines; colours and sizes from the file are left out. `tagged` and `annotated`
 * of Kotlin in one step: a line with <i>, <b> and <u> becomes styled pieces (a tag left open runs to the end
 * of the line; line breaks around the text are trimmed).
 */
export function annotated(text: string): Span[] {
  return spans(text)
}
