import { sortedBy, sortedByDescending } from '../kit/collections'
import { BE, BS, Regex, ifBlank, isBlank, isLetter, trim } from './Kt'
import { Titles } from './Text'

/**
 * What one copy of a channel is, read from its name: its picture class ([tier]: 1 SD, 2 HD, 3 Full HD,
 * 4 4K, 5 8K), whether the name said so ([labelled]), and what else it says ([extras]: "HEVC", "50 fps", a backup).
 */
export class CopyQuality {
  constructor(readonly tier: number, readonly labelled: boolean, readonly extras: string[], readonly backup: boolean) {}

  /** Higher is better; a copy that calls itself a backup comes after its equal. */
  get score(): number {
    return this.tier * 10 + (this.labelled ? 1 : 0) - (this.backup ? 5 : 0)
  }
}

/**
 * What is known of a copy beyond its name: the height of the picture it really sends ([lines], 0 until it has
 * played), the languages of its sound when it has several tracks ([heard]; the tag of a single track is often
 * the channel's country) and the language the viewer says is spoken ([spoken]).
 */
export class CopyFact {
  constructor(readonly lines: number = 0, readonly heard: readonly string[] = [], readonly spoken: string | null = null) {}

  get languages(): readonly string[] {
    return this.spoken !== null ? [this.spoken] : this.heard
  }

  /** The picture class as [CopyQuality.tier] has it, 0 when not known. */
  get tier(): number {
    const l = this.lines
    return l <= 0 ? 0 : l >= 2900 ? 5 : l >= 1800 ? 4 : l >= 900 ? 3 : l >= 650 ? 2 : 1
  }

  /** How it comes in line for a viewer who speaks [home]: theirs by their own word first, one in another language last. */
  rank(home: string | null): number {
    if (home === null) return 1
    if (this.spoken === home) return 0
    return this.languages.length === 0 || this.languages.indexOf(home) >= 0 ? 1 : 2
  }

  /** The height of a picture as a 16:9 one: 3840x1600 is 4K. */
  static lines(width: number, height: number): number {
    return Math.max(height, Math.floor((width * 9) / 16))
  }
}

const NO_FACT = new CopyFact()

/** A channel as the viewer sees it: one name, with every copy the provider lists of it. */
export class MergedChannel<T> {
  constructor(readonly key: string, readonly name: string, readonly copies: T[]) {}
}

const uhd = new Set(['8k', '4k', 'uhd', '2160p', '2160', 'uhd4k'])
// "8K" copies are mostly 4K sent at a much higher bitrate, sometimes a real 8K picture: a class of their
// own above 4K. A 4K TV starts on them; a box that can't decode one moves on to the 4K copy at once.
const EIGHT_K = '8k'
const fhd = new Set(['fhd', '1080p', '1080i', '1080', 'fullhd'])
const hd = new Set(['hd', '720p', '720', 'hq'])
const sd = new Set(['sd', '576p', '576i', '576', '480p', 'lq'])
const backups = new Set(['backup', 'bk', 'bkp', 'reserve'])
const extraWords = new Map<string, string>([
  ['hevc', 'HEVC'], ['h265', 'HEVC'], ['x265', 'HEVC'], ['h264', 'H.264'], ['avc', 'H.264'],
  ['50fps', '50 fps'], ['60fps', '60 fps'], ['25fps', '25 fps'], ['raw', 'RAW'], ['hdr', 'HDR'],
  ['dv', 'Dolby Vision'],
])
// Written apart in names, read as one word: "Full HD", "H.265", "50 FPS", "4K UHD".
const joined: Array<[Regex, string]> = [
  [new Regex(`${BS}full\\s+hd${BE}`), 'fullhd'],
  [new Regex(`${BS}h\\s*\\.?\\s*26([45])${BE}`), 'h26$1'],
  [new Regex(`${BS}(\\d{2})\\s*fps${BE}`), '$1fps'],
  [new Regex(`${BS}dolby\\s+vision${BE}`), 'dv'],
  // "(B)", "[B]": a backup copy. A bare B stays part of the name ("Plan B").
  [new Regex('[(\\[]\\s*b\\s*[)\\]]'), ' backup '],
  // "8K+", "4K+": a quality mark with a plus, not a timeshift channel ("RTL 4 +1").
  [new Regex(`${BS}([48]k)\\s*\\+`), '$1'],
]
const joinedRaw: Array<[Regex, string]> = [
  [new Regex(`(?i)${BS}full\\s+hd${BE}`), 'FHD'],
  [new Regex(`(?i)${BS}h\\s*\\.?\\s*26([45])${BE}`), 'H26$1'],
  [new Regex(`(?i)${BS}(\\d{2})\\s+fps${BE}`), '$1FPS'],
  [new Regex(`(?i)${BS}dolby\\s+vision${BE}`), 'DV'],
  [new Regex('(?i)[(\\[]\\s*b\\s*[)\\]]'), '(backup)'],
  [new Regex(`(?i)${BS}([48]K)\\s*\\+`), '$1'],
]
const tierPlus = new Regex(`(?i)${BS}([48]K)\\s*\\+`)
const smallCaps = new Map<string, string>()
{
  const from = 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢ'
  const to = 'abcdefghijklmnoprstuvwyz'
  for (let i = 0; i < Math.min(from.length, to.length); i++) smallCaps.set(from.charAt(i), to.charAt(i))
}
const marks = new Regex('\\p{Mn}+')
const split = new Regex('[^a-z0-9+]+')
const anyScript = new Regex('[^\\p{L}\\p{Nd}+]+')
const latinLetter = /[a-z]/
const trimEdges = new Regex('^[\\s|┃:\\-–•_/]+|[\\s|┃:\\-–•_/(\\[]+$')
const nonSpace = new Regex('\\S+')

function words(name: string): string[] {
  // NFKD makes the small capitals some providers use ("ᴴᴰ", "ʰᵉᵛᶜ") ordinary letters.
  // Small capitals ("ʜᴅ", "ꜰʜᴅ") have no such form: they are mapped by hand.
  let plain = ''
  for (let i = 0; i < name.length; i++) plain += smallCaps.get(name.charAt(i)) ?? name.charAt(i)
  let s = marks.replace(plain.normalize('NFKD'), '').toLowerCase()
  for (const [re, to] of joined) s = re.replace(s, to)
  const latin = split.split(s).filter((w) => w.length > 0)
  // "شبکه ۳ HD": nothing but its number and quality is in Latin letters, so its own script names it.
  if (latin.some((w) => !isQualityWord(w) && latinLetter.test(w)) || !otherLetter(s)) return latin
  return anyScript.split(Titles.plainScript(s)).filter((w) => w.length > 0)
}

/** Whether a text has a letter that is not a-z. */
function otherLetter(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i)
    if ((c < 'a' || c > 'z') && isLetter(c)) return true
  }
  return false
}

function isQualityWord(w: string): boolean {
  return uhd.has(w) || fhd.has(w) || hd.has(w) || sd.has(w) || extraWords.has(w)
}

function numbered(list: readonly string[], next: (s: string, n: number) => string): string[] {
  const seen = new Map<string, number>()
  return list.map((it) => {
    const n = (seen.get(it) ?? 0) + 1
    seen.set(it, n)
    return n === 1 ? it : next(it, n)
  })
}

export const ChannelCopies = {
  /** The channel's name without what only one copy says: "NPO 1 FHD" -> "NPO 1", "RTL 4 ᴴᴰ (B)" -> "RTL 4". */
  base(name: string): string {
    // Keep the provider's own spelling: drop whole words that are quality or backup marks, in any case.
    let s = name
    for (const [re, to] of joinedRaw) s = re.replace(s, to)
    const kept = nonSpace.findAll(s).map((m) => m.value).filter((t, i) => {
      const ws = words(t)
      return !(ws.length > 0 && ws.every((w) => isQualityWord(w) || (i > 0 && backups.has(w))))
    })
    return ifBlank(trimEdges.replace(kept.join(' '), ''), () => trim(name))
  },

  /**
   * One channel written two ways: "ESPN" and "ESPN 1" with the same guide ([families] as family and guide id).
   * Gives each such family the one it joins ("0/espn" to "0/espn1").
   */
  numberOne(families: ReadonlyArray<[string, string | null]>): Map<string, string> {
    const out = new Map<string, string>()
    const byGuide = new Map<string, string[]>()
    for (const [family, guide] of families) {
      if (isBlank(guide)) continue
      const list = byGuide.get(guide as string)
      if (list) list.push(family)
      else byGuide.set(guide as string, [family])
    }
    byGuide.forEach((list) => {
      const set = new Set(list)
      set.forEach((f) => {
        if (set.has(f + '1')) out.set(f, f + '1')
      })
    })
    return out
  },

  /** [key] within a country (ContentPrefs.prefix): what ChannelEntity.family holds. */
  family(country: string, name: string): string {
    return country + '/' + ChannelCopies.key(name)
  },

  /** One spelling for every copy of a channel: "NPO 1 HD", "npo1 fhd" and "NPO 1 ᴴᴰ" all give "npo1". */
  key(name: string): string {
    const ws = words(tierPlus.replace(name, '$1').split('+').join(' plus '))
    const kept = ws.filter((w, i) => !isQualityWord(w) && !(backups.has(w) && i > 0))
    return (kept.length === 0 ? ws : kept).join('')
  },

  quality(name: string): CopyQuality {
    const ws = words(name)
    const tier = ws.indexOf(EIGHT_K) >= 0 ? 5 : ws.some((w) => uhd.has(w)) ? 4 : ws.some((w) => fhd.has(w)) ? 3 : ws.some((w) => hd.has(w)) ? 2 : ws.some((w) => sd.has(w)) ? 1 : 2
    const labelled = ws.some((w) => uhd.has(w) || fhd.has(w) || hd.has(w) || sd.has(w))
    const extras: string[] = []
    for (const w of ws) {
      const e = extraWords.get(w)
      if (e !== undefined && extras.indexOf(e) < 0) extras.push(e)
    }
    const backup = ws.some((w, i) => backups.has(w) && i > 0)
    return new CopyQuality(tier, labelled, extras, backup)
  },

  /**
   * Gathers the copies of each channel, in the order the channels first appear. [scope] keeps apart what
   * shares a name but is not the same channel (the English "Discovery" next to the Dutch one).
   */
  merge<T>(items: readonly T[], name: (item: T) => string, scope: (item: T) => string = () => ''): MergedChannel<T>[] {
    const byKey = new Map<string, T[]>()
    const names = new Map<string, string>()
    for (const item of items) {
      const n = name(item)
      const k = scope(item) + '/' + ChannelCopies.key(n)
      const list = byKey.get(k)
      if (list) list.push(item)
      else byKey.set(k, [item])
      if (!names.has(k)) names.set(k, ChannelCopies.base(n))
    }
    const out: MergedChannel<T>[] = []
    byKey.forEach((list, k) => out.push(new MergedChannel(k, names.get(k) as string, list)))
    return out
  },

  /**
   * The copies in the order to try them: [preferredTier] (what the viewer last chose) or else the best the
   * screen shows ([maxTier]: Full HD on a Full HD screen, where a 4K copy only costs bandwidth); then the
   * sharper ones that remain, best first. A copy that failed goes to the back of the line, not out of it.
   * Names promise more than they send ("8K" that is 1080p): the copies that have played ([fact]) are put among
   * themselves by what they sent, the others keep their place. The language of the viewer ([home]) goes before it all.
   */
  order<T>(copies: readonly T[], name: (item: T) => string, maxTier: number, preferredTier: number | null = null, fact: (item: T) => CopyFact = () => NO_FACT, home: string | null = null): T[] {
    const cap = preferredTier ?? maxTier
    const tagged = copies.map((item) => ({ item, q: ChannelCopies.quality(name(item)) }))
    const within = sortedByDescending(tagged.filter((t) => t.q.tier <= cap), (t) => t.q.score)
    const above = sortedBy(tagged.filter((t) => t.q.tier > cap), (t) => t.q.score)
    const line = within.concat(above).map((t) => t.item)
    const played = sortedBy(line.filter((it) => fact(it).tier > 0), (it) => (fact(it).tier <= cap ? -fact(it).tier : fact(it).tier))
    let next = 0
    return sortedBy(line.map((it) => (fact(it).tier > 0 ? (played[next++] as T) : it)), (it) => fact(it).rank(home))
  },

  /** What tells copies apart, for the same names again with the next catalog: the name, and which of them with that name. */
  marks(names: readonly string[]): string[] {
    return numbered(names, (n, i) => `${n}#${i}`)
  },

  /** "8K", "8K (2)": two versions that are called the same. */
  apart(labels: readonly string[]): string[] {
    return numbered(labels, (l, i) => `${l} (${i})`)
  },

  /** What to call a copy in the choice of versions: "Full HD · HEVC", "4K", "HD · backup". [standard] for a plain name; [real]: what it sent when it played. */
  label(q: CopyQuality, standard: string, backupWord: string, real: number = 0): string {
    const shown = real > 0 ? real : q.tier
    let tier: string | null = null
    if (real > 0 || q.labelled) tier = shown === 5 ? '8K' : shown === 4 ? '4K' : shown === 3 ? 'Full HD' : shown === 2 ? 'HD' : 'SD'
    const parts: string[] = []
    if (tier !== null) parts.push(tier)
    for (const e of q.extras) parts.push(e)
    if (q.backup) parts.push(backupWord)
    return ifBlank(parts.join(' · '), () => standard)
  },
}
