import { SubtitleCheck } from '../core/SubtitleCheck'
import { Language } from '../core/Language'
import { SHARPER } from './Sync'
import { COPY, dubbedIn, type Version } from './Catalog'

/** Sound the playing file does not have: the version to switch to, and its language (null: "Original"). */
export interface OtherSound {
  readonly at: number
  readonly lang: string | null
}

/** [versions]: the copies with the sound that is heard now; [others]: one copy for each other sound. */
export interface AudioSplit {
  readonly versions: readonly number[]
  readonly others: readonly OtherSound[]
}

/** The language a version is heard in as the provider names it, or null: the film's own sound, whatever that is. */
export function spokenIn(sound: string | null): string | null {
  if (sound === null || sound === 'original') return null
  return SubtitleCheck.norm(sound.startsWith('dub') ? dubbedIn(sound) : (Language.ofToken(sound)?.iso ?? null))
}

/** How sharp a version is, for this screen ([shows]): lower is better. */
function sharpness(v: Version, shows: (quality: string) => boolean): number {
  const said = v.label === COPY ? (v.desc ?? '') : v.label
  const at = SHARPER.findIndex((q) => said.endsWith(q) && shows(q))
  return at < 0 ? SHARPER.length : at
}

/**
 * The two choices in the player: Audio is what you hear, Version is which copy of that. A sound can be a
 * track of the playing file or a copy of its own; the viewer sees one line for each language either way.
 *
 * [track]: the language of the track that plays, [tracks]: of all tracks in the playing file, [heard]: what a
 * version turned out to have when it played before (empty: unknown, then the provider's word counts),
 * [wanted]: the viewer's languages, [original]: what the film or series was made in (null: not known), so that a
 * copy in its own sound and one the provider calls "English" are the same line. All languages as
 * SubtitleCheck.norm writes them.
 */
export function splitByAudio(
  all: readonly Version[],
  playing: number,
  track: string | null,
  tracks: readonly string[],
  heard: (i: number) => ReadonlySet<string>,
  wanted: readonly string[],
  shows: (quality: string) => boolean,
  original: string | null = null,
): AudioSplit {
  const now = all[playing]
  if (now === undefined) return { versions: all.map((_, i) => i), others: [] }
  // A copy the provider says nothing about sounds like the title's own one.
  const sound = (i: number): string => (all[i] as Version).sound ?? (all[0] as Version).sound ?? 'original'
  const mine = sound(playing)
  const spoken = (i: number): string | null => spokenIn(sound(i)) ?? original
  const here = track ?? spoken(playing)
  const same = (i: number): boolean => {
    if (i === playing) return true
    const h = heard(i)
    if (h.size > 0 && here !== null) return h.has(here)
    return sound(i) === mine || (here !== null && spoken(i) === here)
  }
  const versions = all.map((_, i) => i).filter(same)

  const have = new Set(here === null ? tracks : tracks.concat(here))
  const groups = new Map<string, { lang: string | null; copies: number[] }>()
  all.forEach((_, i) => {
    if (versions.indexOf(i) >= 0) return
    const h = heard(i)
    const said = spoken(i)
    let lang = said
    if (h.size > 0 && (said === null || !h.has(said))) {
      const fresh = Array.from(h).filter((it) => !have.has(it))
      if (fresh.length === 0) return // all of it is in the playing file too
      lang = wanted.find((it) => fresh.indexOf(it) >= 0) ?? (fresh[0] as string)
    }
    if (lang !== null && have.has(lang)) return
    const key = lang ?? 'original'
    const g = groups.get(key)
    if (g) g.copies.push(i)
    else groups.set(key, { lang, copies: [i] })
  })
  const others: OtherSound[] = []
  groups.forEach((g) => {
    const best = g.copies.reduce((a, b) => (sharpness(all[b] as Version, shows) < sharpness(all[a] as Version, shows) ? b : a))
    others.push({ at: best, lang: g.lang })
  })
  // A language you follow that a copy with the same sound has beside it ("Several languages").
  wanted.forEach((lang) => {
    if (have.has(lang) || groups.has(lang)) return
    const at = all.findIndex((_, i) => i !== playing && heard(i).has(lang))
    if (at >= 0) others.push({ at, lang })
  })
  return { versions, others }
}
