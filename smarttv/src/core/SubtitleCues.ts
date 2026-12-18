import { lines } from '../kit/strings'
import { sortedBy } from '../kit/collections'
import { Regex, doubleToLong, trim, trimChars, toLongOrNull } from './Kt'

/** One subtitle line: shown from [startMs] until [endMs]. [text] keeps <i>, <b> and <u> tags; other markup is gone. */
export class SubCue {
  constructor(readonly startMs: number, readonly endMs: number, readonly text: string) {}
}

const time = new Regex('(\\d{1,2}):(\\d{2}):(\\d{2})[,.](\\d{1,3})\\s*-->\\s*(\\d{1,2}):(\\d{2}):(\\d{2})[,.](\\d{1,3})')
const keep = new Regex('(?i)</?(i|b|u)>')
const tag = new Regex('<[^>]*>')
const assTag = new Regex('\\{\\\\[^}]*\\}')
const blankLine = new Regex('\\n\\s*\\n')

/** Frame rates that mean the same playing speed: film (23.976/24), PAL (25), and their doubles. */
function speed(fps: number): number {
  if ((fps >= 23.5 && fps <= 24.5) || (fps >= 47.0 && fps <= 49.0)) return 24.0
  if ((fps >= 24.5 && fps <= 25.5) || (fps >= 49.0 && fps <= 51.0)) return 25.0
  return fps
}

function ms(h: string, m: string, s: string, f: string): number {
  const n = (x: string): number => toLongOrNull(x) as number
  const frac = (f + '00').slice(0, 3)
  return ((n(h) * 60 + n(m)) * 60 + n(s)) * 1000 + n(frac)
}

/** Keeps <i>, <b>, <u>; drops fonts, colours and positioning ({\an8}). */
function clean(line: string): string {
  const kept = keep.replace(line, (m) => '\u0001' + trimChars(m.value.toLowerCase(), '<>') + '\u0002')
  return trim(tag.replace(assTag.replace(kept, ''), '').split('\u0001').join('<').split('\u0002').join('>'))
}

/**
 * A subtitle file downloaded on its own (SRT, the format OpenSubtitles sends), with lookup by time.
 * The times can be shifted ([offsetMs], the viewer's timing correction) and stretched ([scale], when the
 * subtitles were made for a release at another frame rate: a 25 fps European copy runs 4% faster than
 * the 23.976 fps original, so its lines slowly drift away from a film that plays at the original speed).
 */
export class SubtitleCues {
  constructor(readonly cues: readonly SubCue[]) {}

  /** The lines on screen at [positionMs] of the film. */
  at(positionMs: number, offsetMs: number = 0, scale: number = 1.0): SubCue[] {
    if (this.cues.length === 0) return []
    // Film time -> subtitle time: undo the stretch and the shift.
    const t = doubleToLong((positionMs - offsetMs) / scale)
    // The last cue that starts at or before t; lines overlap now and then, so look back a little.
    let lo = 0
    let hi = this.cues.length - 1
    let last = -1
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1
      if ((this.cues[mid] as SubCue).startMs <= t) {
        last = mid
        lo = mid + 1
      } else hi = mid - 1
    }
    if (last < 0) return []
    const out: SubCue[] = []
    let i = last
    while (i >= 0 && last - i < 8) {
      const c = this.cues[i] as SubCue
      if (t < c.endMs) out.unshift(c)
      i--
    }
    return out
  }

  /** Reads an SRT file. Broken blocks are skipped; a file with no lines at all gives an empty list. */
  static parseSrt(raw: string): SubtitleCues {
    const bom = raw.charAt(0) === '\uFEFF' ? raw.slice(1) : raw
    const text = bom.split('\r\n').join('\n').split('\r').join('\n')
    const out: SubCue[] = []
    for (const block of blankLine.split(text)) {
      const blockLines = lines(trimChars(block, '\n'))
      const at = blockLines.findIndex((l) => time.containsMatchIn(l))
      if (at < 0) continue
      const m = (time.find(blockLines[at] as string) as { groupValues: string[] }).groupValues as string[]
      const start = ms(m[1] as string, m[2] as string, m[3] as string, m[4] as string)
      const end = ms(m[5] as string, m[6] as string, m[7] as string, m[8] as string)
      const body = trim(blockLines.slice(at + 1).map(clean).join('\n'))
      if (body.length === 0 || end <= start) continue
      out.push(new SubCue(start, end, body))
    }
    return new SubtitleCues(sortedBy(out, (c) => c.startMs))
  }

  /**
   * How much to stretch subtitles made at [subFps] for a film playing at [fileFps]; 1.0 when either is
   * unknown or they are the same rate (23.976 and 24 count as the same film speed).
   */
  static scale(subFps: number | null, fileFps: number | null): number {
    if (subFps === null || fileFps === null || subFps <= 0 || fileFps <= 0) return 1.0
    const a = speed(subFps)
    const b = speed(fileFps)
    if (a === b) return 1.0
    return a / b
  }
}
