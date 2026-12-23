import { SubtitleCheck } from '../core/SubtitleCheck'
import { Language } from '../core/Language'
import { SHARPER } from './Sync'
import { sortedBy } from '../kit/collections'
import { COPY, dubbedIn, SAME, type Version } from './Catalog'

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
  // A dub that turned out to have this sound as well is still where the dub is heard.
  sortedBy(all.map((_, i) => i), (i) => sharpness(all[i] as Version, shows)).forEach((i) => {
    const said = (all[i] as Version).sound
    const lang = said !== null && said.startsWith('dub') ? spokenIn(said) : null
    if (i === playing || lang === null || have.has(lang) || !heard(i).has(lang) || others.some((it) => it.lang === lang)) return
    others.push({ at: i, lang })
  })
  return { versions, others }
}

/**
 * What the version at [i] is ("en", "sub:fa", "multi", "dub:fa"; empty: the provider says nothing) and its
 * quality ("4K", "Dolby Vision"). A copy said to be the same as the title's own file is what that one is.
 */
export function versionParts(all: readonly { label: string; desc?: string | null }[], i: number): [string, string] {
  const parts = (v: { label: string; desc?: string | null }): [string, string] => {
    const said = (v.label === COPY ? (v.desc ?? '') : v.label).trim()
    const first = said.split(' ')[0] as string
    const what = first === 'original' || first === 'other' || first === 'multi' || first.startsWith('dub') || first.startsWith('sub:') || Language.ofToken(first) !== null
    return what ? [first, said.slice(first.length).trim()] : ['', said]
  }
  const v = all[i]!
  const [what, quality] = parts(v)
  if (v.label !== COPY && v.desc === 'multi') return ['multi', quality]
  return [what === '' && (v.label === COPY || v.desc === SAME) ? parts(all[0]!)[0] : what, quality]
}

/** Subtitles that are part of a version's picture, as the viewer sees them: a choice under Subtitles. */
export interface PictureSubs {
  /** The language of those in the playing version ("fa"), or null: none. */
  readonly here: string | null
  /** The versions with this sound that are alike in this: what is left to choose under Version. */
  readonly alike: readonly number[]
  /** Versions to play for the picture without them, the surest first; empty when there is none. */
  readonly without: readonly number[]
  /** Versions with this sound that do have them, one for each language. */
  readonly others: readonly { readonly at: number; readonly lang: string }[]
}

/**
 * [versions]: those with the sound that is heard ([splitByAudio]), [spoken]: its language, [heard]: the sounds a
 * version turned out to have, [texts]: its subtitle tracks (a language that is a track is not in the picture).
 * A dub that never played may have the original sound beside it, as many do: tried last, and only playing it
 * tells.
 */
export function pictureSubs(
  all: readonly Version[],
  playing: number,
  versions: readonly number[],
  spoken: string | null,
  heard: (i: number) => ReadonlySet<string>,
  texts: (i: number) => ReadonlySet<string>,
  shows: (quality: string) => boolean,
): PictureSubs {
  // Undefined: the provider does not say.
  const inside = (i: number): string | null | undefined => {
    const what = versionParts(all, i)[0]
    if (what === '' || what === 'other') return undefined
    const lang = what.startsWith('sub:') ? (Language.ofToken(what.slice(4))?.iso ?? null) : null
    return lang !== null && texts(i).has(SubtitleCheck.norm(lang) ?? lang) ? null : lang
  }
  if (all[playing] === undefined) return { here: null, alike: versions, without: [], others: [] }
  const here = inside(playing) ?? null
  const best = (of: readonly number[]): number[] => sortedBy(of, (i) => sharpness(all[i] as Version, shows))
  const clean = best(versions.filter((i) => i !== playing && inside(i) === null))
  const maybe = spoken === null ? [] : best(all.map((_, i) => i).filter((i) => versions.indexOf(i) < 0 && (all[i] as Version).sound?.startsWith('dub') === true && heard(i).size === 0))
  const others: { at: number; lang: string }[] = []
  best(versions).forEach((at) => {
    const lang = inside(at)
    if (lang === null || lang === undefined || lang === here || others.some((it) => it.lang === lang)) return
    others.push({ at, lang })
  })
  return {
    here,
    alike: versions.filter((i) => i === playing || inside(i) === undefined || inside(i) === here),
    without: here === null ? [] : clean.concat(maybe),
    others,
  }
}
