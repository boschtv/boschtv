import { compareBy, sortedWith, thenBy } from '../kit/collections'
import { BE, BS, Regex, isDigit, trim } from './Kt'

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

/** Words in a track's name that tell nothing about it. */
const NOISE = [
  'full', 'sub', 'subs', 'subtitle', 'subtitles', 'ondertitel', 'ondertitels', 'ondertiteling', 'untertitel', 'titres', 'subtítulos', 'altyazı',
  'default', 'normal', 'regular', 'text', 'track', 'audio', 'srt', 'subrip', 'pgs', 'ass', 'ssa', 'vobsub', 'utf', 'utf8', 'und',
]
const WORDS = new Regex("[\\p{L}\\p{N}'’]+")
const ADDRESS = new Regex(`https?:|www\\.|\\w\\.(com|net|org|info|tv|to|me|cc|io)${BE}`, true)
const EXTRA = 28
const TAGS = new Regex('<[^>]*>|\\{[^}]*\\}')
const SOUND = new Regex('^[-–\\s]*[\\[(]\\s*[\\p{L}♪][^\\])]*[\\])]|^[-–\\s]*[♪♫][♪♫\\s]*$')

function code(language: string | null): string | null {
  return language === null ? null : (language.split('-')[0] as string).toLowerCase()
}

/**
 * Makes sense of the long track lists of films taken from a streaming service (thirty subtitle
 * languages is normal): the viewer's languages come first, the rest goes behind "More languages".
 */
export const TrackList = {
  /** The same for the sound a film was made with, once the line says "(original)" itself: "English (original) · Original". */
  ORIGINAL: ['original', 'originale', 'originales', 'originals', 'origineel', 'originele', 'originalton', 'originalfassung', 'orijinal', 'version', 'versie', 'versión', 'ov', 'vo'] as string[],
  /**
   * What a track's [name] says on top of its language: "Commentary" in "English Commentary (Full)". Null when
   * that is nothing: the language once more ([own]: its names and codes, "Dutch", "Nederlands", "nld"), a word
   * like "Subtitles", a number, or the address of who made it.
   */
  extra(name: string | null, own: readonly string[]): string | null {
    if (name === null || ADDRESS.containsMatchIn(name)) return null
    const drop = new Set(NOISE)
    own.forEach((n) => WORDS.findAll(n.toLowerCase()).forEach((it) => drop.add(it.value)))
    const words = WORDS.findAll(name)
    const telling = words.filter((it) => !drop.has(it.value.toLowerCase()))
    const first = telling[0]
    const last = telling[telling.length - 1]
    if (first === undefined || last === undefined) return null
    let said = first === words[0] && last === words[words.length - 1] ? trim(name) : name.slice(first.start, last.last + 1)
    for (const [open, close] of [['(', ')'], ['[', ']']] as const) if (said.split(open).length > said.split(close).length) said += close
    if (said.split('').every(isDigit)) return null
    if (said.length <= EXTRA) return said
    const cut = said.slice(0, EXTRA)
    const space = cut.lastIndexOf(' ')
    let out = space > EXTRA / 2 ? cut.slice(0, space) : cut
    while (out !== '' && ' -,([.:'.indexOf(out.charAt(out.length - 1)) >= 0) out = out.slice(0, -1)
    return out + '…'
  },

  /** A line only subtitles for the hard of hearing have: "[door slams]", "(SIGHS) No.", "♪♪". */
  soundLine(text: string): boolean {
    return SOUND.containsMatchIn(trim(TAGS.replace(text, '')))
  },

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

  /** "nl" for "nl-BE"; null for a tag that names no language ("und", "qaa"). */
  spoken(tag: string | null | undefined): string | null {
    const c = (tag ?? '').toLowerCase().split(/[-_]/)[0] as string
    if (c.length < 2 || c.length > 3 || ['und', 'unk', 'zxx', 'mis', 'mul'].indexOf(c) >= 0) return null
    return c.length === 3 && c.charAt(0) === 'q' ? null : c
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
