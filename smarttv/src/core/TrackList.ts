import { compareBy, sortedWith, thenBy } from '../kit/collections'
import { BE, BS, Regex } from './Kt'

/** One subtitle or audio track, as the file describes it. [language] is a code ("nl", "en-US"), [name] the file's own label. */
export class TrackInfo {
  constructor(
    readonly language: string | null,
    readonly name: string | null,
    readonly forced: boolean = false,
    readonly hearingImpaired: boolean = false,
  ) {}
}

const SDH = new Regex(`${BS}(sdh|cc|hearing|hard of hearing|doven|slechthorend\\w*|malentendants?|sordos|hörgeschädigte)${BE}`, true)
const FORCED = new Regex(`${BS}(forced|foreign|gedwongen|forcé|forzados?)${BE}`, true)
const SPOKEN_OVER = new Regex(`${BS}(commentary|commentaar|kommentar|commentaire|comentarios?|audio description|descriptive|described|audiodescri\\w*|narrat\\w*)${BE}`, true)

function code(language: string | null): string | null {
  return language === null ? null : (language.split('-')[0] as string).toLowerCase()
}

/**
 * Makes sense of the long track lists of films taken from a streaming service (thirty subtitle
 * languages is normal): the viewer's languages come first, the rest goes behind "More languages".
 */
export const TrackList = {
  /** Files often only say it in the track's name: "English [SDH]", "Dutch (Forced)". */
  hearingImpaired(name: string | null): boolean {
    return name !== null && SDH.containsMatchIn(name)
  },

  forced(name: string | null): boolean {
    return name !== null && FORCED.containsMatchIn(name)
  },

  /** A sound track with someone talking about the film, or describing it. */
  spokenOver(name: string | null): boolean {
    return name !== null && SPOKEN_OVER.containsMatchIn(name)
  },

  /** Whether a track is in one of the viewer's languages ([preferred], most wanted first). */
  wanted(t: TrackInfo, preferred: readonly string[]): boolean {
    const c = code(t.language)
    return c !== null && preferred.indexOf(c) >= 0
  },

  /**
   * The order to show [tracks] in, as positions in the given list: the viewer's languages first, in the
   * order of [preferred]; within a language the plain track, then the one for the hard of hearing, then
   * the one with only the foreign dialogue; everything else after that, in the file's own order.
   */
  order(tracks: readonly TrackInfo[], preferred: readonly string[]): number[] {
    const indices = tracks.map((_, i) => i)
    const rank = (i: number): number => {
      const c = code((tracks[i] as TrackInfo).language)
      const at = c === null ? -1 : preferred.indexOf(c)
      return at < 0 ? preferred.length : at
    }
    const special = (i: number): number => {
      const t = tracks[i] as TrackInfo
      return TrackList.wanted(t, preferred) ? (t.forced ? 2 : t.hearingImpaired ? 1 : 0) : 0
    }
    return sortedWith(indices, thenBy(thenBy(compareBy<number>(rank), special), (i) => i))
  },

  /**
   * Which tracks go behind "More languages": those not in the viewer's languages. A short list, or one
   * with nothing in the viewer's languages, is simply shown whole.
   */
  folded(tracks: readonly TrackInfo[], preferred: readonly string[]): Set<number> {
    if (tracks.length <= 6 || !tracks.some((t) => TrackList.wanted(t, preferred))) return new Set()
    const out = new Set<number>()
    tracks.forEach((t, i) => {
      if (!TrackList.wanted(t, preferred)) out.add(i)
    })
    return out
  },

  /**
   * The sound a dubbed file starts with: the track in the dub's own language ([spoken], all its spellings),
   * else the first one the file gives no language (the dub is often the unmarked one, next to an "English"
   * that is marked). Null: nothing to go by, the file's own default plays.
   */
  dub(tracks: readonly TrackInfo[], spoken: readonly string[]): number | null {
    const own = tracks.findIndex((it) => TrackList.wanted(it, spoken))
    if (own >= 0) return own
    const unmarked = tracks.findIndex((it) => {
      const c = code(it.language)
      return c === null || c === 'und'
    })
    return unmarked >= 0 ? unmarked : null
  },

  /** Labels that would read the same get a number: "English", "English 2". */
  distinct(labels: readonly string[]): string[] {
    const seen = new Map<string, number>()
    return labels.map((l) => {
      const n = (seen.get(l) ?? 0) + 1
      seen.set(l, n)
      return n === 1 ? l : l + ' ' + n
    })
  },
}
