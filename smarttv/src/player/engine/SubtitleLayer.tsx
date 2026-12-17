/**
 * player/Subtitles.kt: subtitles as streaming services show them, drawn by the app over any engine's
 * picture. White letters with a thin black border and a sharp drop shadow, no box behind them, so they
 * stay readable on a bright scene without hiding the picture.
 *
 * The lines come from the stream itself (engine.cues), or from a file downloaded on its own ([online]):
 * then the lines for where the film is now, with the viewer's timing ([offsetMs]) and the frame-rate
 * stretch (OnlineSubs.scale).
 */
import { useState, type ReactNode } from 'react'
import { useFlow, useLaunched } from '../../kit/hooks'
import { STAGE_H, STAGE_W } from '../../kit/stage'
import { spans, type SubCue } from './Cues'
import type { Cue, Engine } from './Engine'
import css from './SubtitleLayer.module.css'

/** Letter height as a part of the screen height: about what streaming services use, a little under the player's own 5.3%. */
const SIZE = 0.046
const EDGE = 0.08

export function SubtitleLayer(props: {
  engine: Engine
  /** What OnlineSubs (player/Subtitles.tsx) gives: the lines, how much to stretch them, which language. */
  online?: { cues: { at(positionMs: number, offsetMs?: number, scale?: number): SubCue[] }; scale: number; language: string } | null
  offsetMs?: number
  /** The size of the picture's area in stage pixels (full screen when not given). */
  width?: number
  height?: number
}): JSX.Element {
  const { engine, online = null, offsetMs = 0, width = STAGE_W, height = STAGE_H } = props
  const own = useFlow(engine.cues)
  const [downloaded, setDownloaded] = useState<Cue[]>([])
  // Subtitles downloaded on their own: the lines for where the film is now, checked every 50 ms.
  useLaunched(
    async (s) => {
      if (online === null) return
      let shown: SubCue[] | null = null
      for (;;) {
        const now = online.cues.at(engine.currentPosition, offsetMs, online.scale)
        if (shown === null || !sameCues(now, shown)) {
          shown = now
          // Kotlin builds these cues with text only: no line set, so never near the top.
          setDownloaded(now.map((c) => ({ text: c.text, top: false })))
        }
        await s.delay(50)
      }
    },
    [online, offsetMs, engine],
  )
  const cues = online !== null ? downloaded : own
  const texts = cues.filter((c) => c.text.trim() !== '')
  if (texts.length === 0) return <div className={css.layer} />

  const letter = height * SIZE
  const outline = letter * 0.055
  // A sharp shadow down and to the right, as streaming services do; blurred it looked smudgy.
  const shadow = `${round(letter * 0.06)}px ${round(letter * 0.08)}px 0 rgba(0, 0, 0, 0.9)`
  // Room around the letters, so the shadow is not cut off at the end of a line.
  const room = `${round(letter * 0.25)}px ${round(letter * 0.4)}px`
  const lineStyle = { fontSize: round(letter) + 'px', lineHeight: round(letter * 1.2) + 'px', padding: room }
  const edge = round(height * (EDGE - SIZE * 0.25)) + 'px'
  const top = texts.filter((c) => c.top)
  const bottom = texts.filter((c) => !c.top)

  const lines = (list: Cue[]): ReactNode[] =>
    list.map((cue, i) => {
      const content = styled(cue.text)
      return (
        <div key={i} className={css.line} style={lineStyle}>
          <div className={css.stroke} style={{ padding: room, WebkitTextStroke: `${round(outline)}px #000` }} aria-hidden>
            {content}
          </div>
          <div className={css.fill} style={{ textShadow: shadow }}>
            {content}
          </div>
        </div>
      )
    })

  return (
    <div className={css.layer} style={{ maxWidth: width + 'px' }} data-testid="subtitles">
      {top.length > 0 && (
        <div className={css.column + ' ' + css.top} style={{ paddingTop: edge }}>
          {lines(top)}
        </div>
      )}
      {bottom.length > 0 && (
        <div className={css.column + ' ' + css.bottom} style={{ paddingBottom: edge }}>
          {lines(bottom)}
        </div>
      )}
    </div>
  )
}

/** Keeps italics, bold and underlines; colours and sizes from the file are left out. */
function styled(text: string): ReactNode[] {
  return spans(text).map((s, i) => {
    let node: ReactNode = s.text
    if (s.underline) node = <u key={'u' + i}>{node}</u>
    if (s.bold) node = <b key={'b' + i}>{node}</b>
    if (s.italic) node = <i key={'i' + i}>{node}</i>
    return typeof node === 'string' ? <span key={i}>{node}</span> : node
  })
}

function sameCues(a: SubCue[], b: SubCue[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

const round = (n: number): number => Math.round(n * 10) / 10
