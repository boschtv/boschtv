import { ISO3, LOCALES } from './LocaleData'
import { isBlank, trim } from './Kt'
import type { TrackInfo } from './TrackList'

const bibliographic: { [code: string]: string } = {
  dut: 'nld', ger: 'deu', fre: 'fra', chi: 'zho', per: 'fas', cze: 'ces', gre: 'ell', rum: 'ron', slo: 'slk', alb: 'sqi', arm: 'hye',
  baq: 'eus', bur: 'mya', geo: 'kat', ice: 'isl', mac: 'mkd', mao: 'mri', may: 'msa', wel: 'cym', tib: 'bod',
}

function has(map: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(map, key)
}

/** "nl", "nl-NL", "nld", "dut" all become "nld"; null for no language or "und". */
function norm(code: string | null): string | null {
  if (code === null) return null
  let c = trim(code).toLowerCase()
  c = c.split('-')[0] as string
  c = c.split('_')[0] as string
  if (isBlank(c)) return null
  if (c === 'und' || c === 'mul' || c === 'zxx') return null
  if (c.length === 3) return has(bibliographic, c) ? (bibliographic[c] as string) : c
  // Java's Locale(c).isO3Language: the three-letter code of a two-letter one; anything else stays as it is.
  return has(ISO3, c) ? (ISO3[c] as string) : c
}

/** The track's own name says a language, and not the wanted one ("English", "Deutsch"). */
function labelledOther(name: string | null, w: string): boolean {
  if (name === null) return false
  const n = trim(name).toLowerCase()
  if (isBlank(n)) return false
  // The language of the first locale that is called this, in English or in its own language.
  const named = LOCALES.find((l) => l[0].length > 0 && (l[1] === n || l[2] === n))
  if (!named) return false
  return norm(named[0]) !== w
}

/**
 * Whether a sharper version of a film or episode has the viewer's subtitles. Providers mostly burn the
 * subtitles of a listing made for one language into the picture; such a file has no subtitle tracks at all
 * and is taken as it comes (it was chosen because its listing is for exactly that language). A file that
 * does carry subtitle tracks, but none in the viewer's language (or only forced ones, which translate just
 * the odd foreign line), is a release for somebody else: the regular version plays instead.
 */
export const SubtitleCheck = {
  norm,

  /** [want]: the viewer's language ("nl"). */
  fits(tracks: readonly TrackInfo[], want: string): boolean {
    if (tracks.length === 0) return true
    const w = norm(want)
    if (w === null) return true
    const full = tracks.filter((t) => !t.forced)
    if (full.some((t) => norm(t.language) === w)) return true
    // A track whose language the file does not say may well be the right one: not enough to switch on.
    return full.some((t) => norm(t.language) === null && !labelledOther(t.name, w))
  },
}
