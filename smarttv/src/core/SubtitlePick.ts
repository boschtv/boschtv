import { maxByOrNull, sortedByDescending } from '../kit/collections'
import { BE, BS, Regex } from './Kt'
import { SubtitleCues } from './SubtitleCues'

/** One subtitle file OpenSubtitles offers for a film or episode. */
export class SubCandidate {
  constructor(
    readonly fileId: number,
    readonly language: string,
    readonly release: string,
    readonly fps: number | null,
    readonly downloads: number,
    readonly trusted: boolean,
    readonly hearingImpaired: boolean = false,
    /** Made by a machine, or covering only the foreign-language bits: never picked. */
    readonly machine: boolean = false,
    readonly foreignOnly: boolean = false,
  ) {}
}

const GOOD_DOWNLOADS = 50
const uhdRelease = new Regex(`2160p|${BS}uhd${BE}|${BS}4k${BE}`)

const usable = (c: SubCandidate): boolean => !c.machine && !c.foreignOnly

/** A release of the same kind as the playing file (a 4K web copy for a 4K web copy) is more likely to line up. */
function releaseMatch(release: string, quality: string | null): number {
  const uhd = uhdRelease.containsMatchIn(release.toLowerCase())
  switch (quality) {
    case '4K': case 'Dolby Vision': case '8K': return uhd ? 1.5 : 0.0
    default: return uhd ? -0.5 : 0.0
  }
}

function score(c: SubCandidate, fileFps: number | null, quality: string | null): number {
  let s = Math.log(1.0 + c.downloads)
  if (c.trusted) s += 2.0
  if (c.hearingImpaired) s -= 1.0 // sound descriptions most viewers do not want
  if (fileFps !== null && fileFps > 0) s += SubtitlePick.fpsFits(c.fps, fileFps) ? 2.0 : -3.0
  s += releaseMatch(c.release, quality)
  return s
}

/**
 * Which of OpenSubtitles' files to take. Two bars:
 *  - [best]: the most likely good one, for a file that has no subtitles in the viewer's language at all
 *    (anything decent beats nothing).
 *  - [good]: only one we trust to fit a sharper version, so the 4K picture can stay instead of going back
 *    to the regular file that has the subtitles for sure: the frame rate must match (otherwise the lines
 *    drift) and enough people must have used it, or a trusted uploader made it.
 */
export const SubtitlePick = {
  best(all: readonly SubCandidate[], fileFps: number | null, quality: string | null): SubCandidate | null {
    return maxByOrNull(all.filter(usable), (c) => score(c, fileFps, quality))
  },

  good(all: readonly SubCandidate[], fileFps: number | null, quality: string | null): SubCandidate | null {
    return maxByOrNull(
      all.filter((c) => usable(c) && SubtitlePick.fpsFits(c.fps, fileFps) && (c.trusted || c.downloads >= GOOD_DOWNLOADS)),
      (c) => score(c, fileFps, quality),
    )
  },

  /** Everything worth offering when the viewer picks for themselves, the likeliest first. */
  ranked(all: readonly SubCandidate[], fileFps: number | null, quality: string | null): SubCandidate[] {
    return sortedByDescending(all.filter(usable), (c) => score(c, fileFps, quality))
  },

  /** Same playing speed, or the subtitles do not say and the film is at film speed (the usual case). */
  fpsFits(subFps: number | null, fileFps: number | null): boolean {
    const f = fileFps !== null && fileFps > 0 ? fileFps : null
    if (f === null) return true
    const s = subFps !== null && subFps > 0 ? subFps : null
    if (s === null) return (f >= 23.5 && f <= 24.5) || (f >= 47.0 && f <= 49.0)
    return SubtitleCues.scale(s, f) === 1.0
  },
}
