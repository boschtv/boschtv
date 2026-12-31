// Every file in contracts/vectors/*.json holds inputs and the answers the Kotlin code gave (written by
// app/src/test/java/nl/boschtv/tv/VectorsExport.kt). The TypeScript must give the same answer for each.
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Alphabet } from './Alphabet'
import { Cameras, RaceTeam } from './Cameras'
import { ChannelCopies } from './ChannelCopies'
import { ChannelKinds } from './ChannelKind'
import { ChannelReach } from './ChannelReach'
import { ChannelLabel, Country } from './Country'
import { Copies, EpisodeCopy } from './Copies'
import { FileInfo } from './FileInfo'
import { FrameRateMeter, FrameRates } from './FrameRate'
import { GuideGenre } from './GuideGenre'
import { JsonObj } from './Json'
import { KEnum } from './Kt'
import { Language } from './Language'
import { SearchText } from './SearchText'
import { SportTitles } from './SportTitles'
import { SubCandidate, SubtitlePick } from './SubtitlePick'
import { SubtitleCheck } from './SubtitleCheck'
import { SubtitleCues } from './SubtitleCues'
import { Categories, ContentPrefs, Flags, Genre, Mix, ProviderProfile, Service, TvCountry } from './Taxonomy'
import { Mark, Tags, Titles } from './Text'
import { TrackInfo, TrackList } from './TrackList'
import { XmlTv, XmlTvProgramme } from './XmlTv'

type Entry = { fn: string; args: any[]; result: unknown }

/** The shape Kotlin's side writes: enums by name, sets as sorted lists, maps with sorted keys, no undefined. */
function plain(x: unknown): unknown {
  if (x === undefined || x === null) return null
  if (typeof x === 'number') return Number.isNaN(x) ? 'NaN' : x === Infinity ? 'Infinity' : x === -Infinity ? '-Infinity' : x
  if (x instanceof KEnum) return x.name
  if (x instanceof ContentPrefs) return { languages: plain(x.languages), tv: x.tv.map((t) => t.country.name + (t.sportOnly ? ':sport' : '')), legacyHome: x.legacyHome.name }
  if (x instanceof Set) return Array.from(x).map(plain).sort((a, b) => (String(a) < String(b) ? -1 : 1))
  if (x instanceof Map) {
    const out: Record<string, unknown> = {}
    x.forEach((v, k) => { out[String(k)] = plain(v) })
    return out
  }
  if (Array.isArray(x)) return x.map(plain)
  if (typeof x === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(x as object)) out[k] = plain(v)
    return out
  }
  return x
}

const lang = (name: string): Language => Language.entries.find((l) => l.name === name) as Language
const langOrNull = (name: string | null): Language | null => (name === null ? null : lang(name))
const country = (name: string): Country => Country.entries.find((c) => c.name === name) as Country
const markOf = (name: string | null): Mark | null => Mark.entries.find((m) => m.name === name) ?? null
const tv = (t: string): TvCountry => new TvCountry(country(t.split(':')[0] as string), t.endsWith(':sport'))
const prefs = (p: any): ContentPrefs => new ContentPrefs(p.languages.map(lang), p.tv.map(tv), lang(p.legacyHome))
const profile = (p: any): ProviderProfile => new ProviderProfile(p.labelsLanguages, p.labelsCountries, langOrNull(p.base))
const copy = (c: any): EpisodeCopy => new EpisodeCopy(c.listing, c.id, c.container, c.kbps)
const track = (t: any): TrackInfo => new TrackInfo(t.language, t.name, t.forced, t.hearingImpaired)
const cand = (c: any): SubCandidate => new SubCandidate(c.fileId, c.language, c.release, c.fps, c.downloads, c.trusted, c.hearingImpaired, c.machine, c.foreignOnly)
const alphabet = (name: string): Alphabet => Alphabet.entries.find((a) => a.name === name) as Alphabet
const quality = (q: any) => ChannelCopies.quality(q.name)

const fns: Record<string, (a: any[]) => unknown> = {
  // Alphabet, SearchText
  'Alphabet.keys': (a) => { const it = alphabet(a[0]); return [it.label, it.rtl, it.first, it.rows] },
  'Alphabet.speech': (a) => alphabet(a[0]).speech(prefs(a[1])),
  'Alphabet.offered': (a) => Alphabet.offered(prefs(a[0])),
  'Alphabet.chosen': (a) => Alphabet.chosen(a[0], Alphabet.offered(prefs(a[1]))),
  'SearchText.fold': (a) => SearchText.fold(a[0]),
  'SearchText.words': (a) => SearchText.words(a[0]),
  'SearchText.glob': (a) => SearchText.glob(a[0]),
  'SearchText.all': (a) => SearchText.all(a[0], a[1]),
  // Text
  'Tags.of': (a) => Tags.of(a[0]),
  'Tags.strip': (a) => Tags.strip(a[0]),
  'Tags.language': (a) => Tags.language(a[0]),
  'Titles.clean': (a) => Titles.clean(a[0], a[1] ?? false),
  'Mark.of': (a) => Mark.of(a[0]),
  'Mark.strip': (a) => Mark.strip(a[0]),
  'Titles.channel': (a) => Titles.channel(a[0]),
  'Titles.fold': (a) => Titles.fold(a[0]),
  'Titles.isDivider': (a) => Titles.isDivider(a[0]),
  'Titles.isPlaceholderEpisodeName': (a) => Titles.isPlaceholderEpisodeName(a[0]),
  'Titles.episode': (a) => Titles.episode(a[0], a[1]),
  'Titles.tmdbId': (a) => Titles.tmdbId(a[0]),
  'Titles.sameTitle': (a) => Titles.sameTitle(a[0], a[1]),
  // Language
  'Language.ofCode': (a) => Language.ofCode(a[0]),
  'Language.ofWords': (a) => Language.ofWords(a[0]),
  'Language.named': (a) => Language.named(a[0]),
  'Language.chosen': (a) => Language.chosen(a[0]),
  'Language.ofToken': (a) => Language.ofToken(a[0]),
  'Language.ofDevice': (a) => Language.ofDevice({ language: a[0], country: a[1] }),
  'Language.choices': () => Language.choices.map((l) => l.name),
  'Language.allCodes': () => Array.from(Language.allCodes),
  'Language.entries': () => Language.entries.map((l) => ({ name: l.name, label: l.label, codes: Array.from(l.codes), selectable: l.selectable, locale: l.locale, region: l.region, iso: l.iso, token: l.token, spoken: l.spoken })),
  // Taxonomy
  'Genre.mask': (a) => Genre.mask(a[0]),
  'Genre.of': (a) => Genre.of(a[0]).map((g) => g.name),
  'Genre.labels': (a) => Genre.labels(a[0], a[1]),
  'Service.mask': (a) => Service.mask(a[0]),
  'Service.of': (a) => Service.of(a[0]).map((s) => s.name),
  'Mix.of': (a) => Mix.of(a[0]),
  'Flags.of': (a) => Flags.of(a[0]),
  'Categories.flagsOf': (a) => Categories.flagsOf(a[0]),
  'Categories.classify': (a) => Categories.classify(a[0], prefs(a[1]), profile(a[2])),
  'Categories.use': (a) => Categories.use(langOrNull(a[0]), markOf(a[1]), prefs(a[2]), profile(a[3])),
  'ContentPrefs.rank': (a) => prefs(a[0]).rank(lang(a[1])),
  'ContentPrefs.own': (a) => prefs(a[0]).own(lang(a[1])),
  'ProviderProfile.of': (a) => ProviderProfile.of(a[0], a[1]),
  // Country
  'Country.ofWords': (a) => Country.ofWords(a[0]),
  'Country.ofCategory': (a) => Country.ofCategory(a[0]),
  'Country.ofBrand': (a) => Country.ofBrand(a[0]),
  'Country.ofTag': (a) => Country.ofTag(a[0]),
  'Country.ofCode': (a) => Country.ofCode(a[0]),
  'Country.of': (a) => Country.of(lang(a[0])),
  'Country.ofDevice': (a) => Country.ofDevice({ language: a[0], country: a[1] }),
  'Country.entries': () => Country.entries.map((c) => ({ name: c.name, iso: c.iso, label: c.label, codes: c.codes, language: c.language, others: c.others, guide: c.guide, code: c.code })),
  'ChannelLabel.of': (a) => ChannelLabel.of(a[0]),
  'Categories.live': (a) => Categories.live(a[0]),
  'Categories.countryOf': (a) => Categories.countryOf(a[0] === null ? null : Categories.live(a[0]), a[1], prefs(a[2]), profile(a[3])),
  'ContentPrefs.stored': (a) => [prefs(a[0]).storedLanguages, prefs(a[0]).storedTv],
  'ContentPrefs.prefix': (a) => prefs(a[0]).prefix(country(a[1])),
  'ContentPrefs.moved': (a) => prefs(a[0]).moved(a[1], country(a[2])),
  'ContentPrefs.countryOf': (a) => prefs(a[0]).countryOf(a[1]),
  'ContentPrefs.with': (a) => prefs(a[0]).with(a[1], a[2]),
  'ContentPrefs.start': (a) => ContentPrefs.start(lang(a[0]), a[1] === null ? Country.UK : country(a[1])),
  'ContentPrefs.legacy': (a) => ContentPrefs.legacy(lang(a[0]), a[1], a[2], a[3]),
  enums: () => ({
    genres: Genre.entries.map((g) => ({ name: g.name, label: g.label, bit: g.bit, ordinal: g.ordinal })),
    services: Service.entries.map((s) => ({ name: s.name, label: s.label, bit: s.bit, color: s.color })),
    mixes: Mix.entries.map((m) => ({ name: m.name, bits: m.bits })),
    flags: [Flags.TOP, Flags.CINEMA, Flags.CHRISTMAS, Flags.SINTERKLAAS],
  }),
  // Cameras
  'Cameras.read': (a) => {
    const c = Cameras.read(a[0])
    return c && { kind: c.kind.name, code: c.code, driver: c.driver, team: c.team ? c.team.name : null }
  },
  'Cameras.channelName': (a) => Cameras.channelName(a[0]),
  'Cameras.voice': (a) => {
    const v = Cameras.voice(a[0])
    return v && { kind: v.kind.name, said: v.said }
  },
  'Cameras.isRace': (a) => Cameras.isRace(a[0]),
  'RaceTeam.of': (a) => RaceTeam.of(a[0])?.name ?? null,
  'Cameras.set(identity)': (a) => {
    const s = Cameras.set(a[0] as string[], (n) => n)
    return s && { broadcast: s.broadcast, feeds: s.feeds, extras: s.extras.map((e) => e.channel), drivers: s.drivers.map((d) => d.channel), teams: s.teams.map((t) => t.map((d) => d.camera.code)) }
  },
  'RaceTeam.entries': () => RaceTeam.entries.map((t) => ({ name: t.name, title: t.title, colour: t.colour })),
  // ChannelCopies
  'ChannelCopies.key': (a) => ChannelCopies.key(a[0]),
  'ChannelCopies.base': (a) => ChannelCopies.base(a[0]),
  'ChannelCopies.quality': (a) => {
    const q = ChannelCopies.quality(a[0])
    return { tier: q.tier, labelled: q.labelled, extras: q.extras, backup: q.backup, score: q.score }
  },
  'ChannelCopies.family': (a) => ChannelCopies.family(a[0], a[1]),
  'ChannelCopies.label': (a) => ChannelCopies.label(ChannelCopies.quality(a[0]), a[1], a[2]),
  'ChannelCopies.numberOne': (a) => ChannelCopies.numberOne(a[0]),
  'ChannelCopies.merge(identity)': (a) => ChannelCopies.merge(a[0], (s: string) => s),
  'ChannelCopies.merge(scope before colon)': (a) => ChannelCopies.merge(a[0], (s: string) => s.substring(s.indexOf(':') + 1), (s: string) => s.substring(0, s.indexOf(':'))),
  'ChannelCopies.order(identity)': (a) => ChannelCopies.order(a[0], (s: string) => s, a[1], a[2]),
  // ChannelKind
  'ChannelKinds.fromName': (a) => ChannelKinds.fromName(a[0]),
  'ChannelKinds.fromGroup': (a) => ChannelKinds.fromGroup(a[0]),
  'ChannelKinds.fromGuide': (a) => ChannelKinds.fromGuide(a[0]),
  'ChannelKinds.of': (a) => ChannelKinds.of(a[0], a[1], a[2]),
  'ChannelKinds.isMain': (a) => ChannelKinds.isMain(a[0]),
  'ChannelKinds.dutchNumber': (a) => ChannelKinds.dutchNumber(a[0]),
  'ChannelReach.rank': (a) => ChannelReach.rank(country(a[0]), a[1]),
  // Copies, FileInfo, FrameRate
  'Copies.lighter': (a) => { const r = Copies.lighter(a[0].map(copy), copy(a[1]), new Set<string>(a[2])); return r && { listing: r.listing, id: r.id, container: r.container, kbps: r.kbps } },
  'FileInfo.of': (a) => { const f = FileInfo.of(a[0] === null ? null : new JsonObj(a[0])); return f && { width: f.width, height: f.height, codec: f.codec, hdr: f.hdr, kbps: f.kbps, resolution: f.resolution, describe: f.describe() } },
  'FileInfo.resolution': (a) => new FileInfo(a[0], a[1], null, null, 0).resolution,
  'FrameRates.snap': (a) => FrameRates.snap(a[0]),
  'FrameRates.refreshFor': (a) => FrameRates.refreshFor(a[0], a[1], a[2]),
  'FrameRateMeter.add': (a) => { const m = new FrameRateMeter(); return (a[0] as number[]).map((t) => m.add(t)) },
  'FrameRateMeter.add+reset+add': (a) => { const m = new FrameRateMeter(); const first = (a[0] as number[]).map((t) => m.add(t)); m.reset(); return first.concat((a[0] as number[]).map((t) => m.add(t))) },
  // GuideGenre
  'GuideGenre.of': (a) => GuideGenre.of(a[0], a[1], a[2]),
  'GuideGenre.any': (a) => GuideGenre.any(a[0], a[1]),
  // Json
  'JsonObj.str': (a) => new JsonObj(a[0]).str(a[1]),
  'JsonObj.long': (a) => new JsonObj(a[0]).long(a[1]),
  'JsonObj.int': (a) => new JsonObj(a[0]).int(a[1]),
  'JsonObj.double': (a) => new JsonObj(a[0]).double(a[1]),
  'JsonObj.bool': (a) => new JsonObj(a[0]).bool(a[1]),
  'JsonObj.firstString': (a) => new JsonObj(a[0]).firstString(a[1]),
  'JsonObj.obj': (a) => new JsonObj(a[0]).obj(a[1])?.map ?? null,
  'JsonObj.list': (a) => new JsonObj(a[0]).list(a[1]),
  'JsonObj.str(missing)': (a) => new JsonObj(a[0]).str(a[1]),
  'SportTitles.of': (a) => SportTitles.of(a[0], a[1], a[2], a[3], a[4]),
  // Subtitles and tracks
  'SubtitleCheck.norm': (a) => SubtitleCheck.norm(a[0]),
  'SubtitleCheck.fits': (a) => SubtitleCheck.fits(a[0].map(track), a[1]),
  'TrackList.order': (a) => TrackList.order(a[0].map(track), a[1]),
  'TrackList.folded': (a) => TrackList.folded(a[0].map(track), a[1]),
  'TrackList.wanted': (a) => TrackList.wanted(track(a[0]), a[1]),
  'TrackList.hearingImpaired': (a) => TrackList.hearingImpaired(a[0]),
  'TrackList.forced': (a) => TrackList.forced(a[0]),
  'TrackList.distinct': (a) => TrackList.distinct(a[0]),
  'TrackList.extra': (a) => TrackList.extra(a[0], a[1]),
  'TrackList.soundLine': (a) => TrackList.soundLine(a[0]),
  'SubtitleCues.parseSrt': (a) => SubtitleCues.parseSrt(a[0]).cues,
  'SubtitleCues.at': (a) => SubtitleCues.parseSrt(a[0]).at(a[1], a[2], a[3]),
  'SubtitleCues.scale': (a) => SubtitleCues.scale(a[0], a[1]),
  'SubtitlePick.best': (a) => SubtitlePick.best(a[0].map(cand), a[1], a[2])?.fileId ?? null,
  'SubtitlePick.good': (a) => SubtitlePick.good(a[0].map(cand), a[1], a[2])?.fileId ?? null,
  'SubtitlePick.ranked': (a) => SubtitlePick.ranked(a[0].map(cand), a[1], a[2]).map((c) => c.fileId),
  'SubtitlePick.fpsFits': (a) => SubtitlePick.fpsFits(a[0], a[1]),
  'XmlTv.time': (a) => XmlTv.time(a[0]),
}

/**
 * Entries where Kotlin on the JVM and Android's ICU truly disagree, so the TypeScript (which follows
 * Android) does not match the JVM answer. Each rule names why. Everything else must match.
 */
const SPACE_OTHER_THAN_ASCII = /[\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/
const hasUnicodeSpace = (x: unknown): boolean =>
  typeof x === 'string' ? SPACE_OTHER_THAN_ASCII.test(x) : Array.isArray(x) ? x.some(hasUnicodeSpace) : x !== null && typeof x === 'object' ? Object.values(x).some(hasUnicodeSpace) : false

const SKIPS: Array<{ why: string; applies: (e: Entry) => boolean }> = [
  {
    // The JVM's \d knows only 0-9; Android's ICU reads every Unicode digit in a time stamp or a time code.
    why: 'non-ASCII digits in a subtitle file',
    applies: (e) => e.fn.indexOf('SubtitleCues') === 0 && /[\u0660-\u0669\u06F0-\u06F9\uFF10-\uFF19]/.test(JSON.stringify(e.args)),
  },
  {
    // The JVM treats the Turkish dotted capital I and dotless small i as the same letter as i/I when
    // matching without regard to case; ICU on Android (and JavaScript) do not.
    why: 'Turkish dotted/dotless i in a case-insensitive pattern',
    applies: (e) => /^(Genre|Service|Flags|Categories|Language\.ofWords|TrackList\.(hearingImpaired|forced)|SportTitles|ProviderProfile)/.test(e.fn) && /[\u0130\u0131]/.test(JSON.stringify(e.args)),
  },
  {
    // Java writes the smallest denormal as 4.9E-324, JavaScript's shortest text is 5e-324.
    why: 'Double.toString of a denormal',
    applies: (e) => e.fn === 'JsonObj.str' && JSON.stringify(e.args).indexOf('5e-324') >= 0,
  },
  {
    // The JVM's \s and \S know only ASCII white space; Android's ICU also counts the no-break space and the
    // other Unicode space characters. The TypeScript follows Android (README, "Known differences").
    why: 'Unicode white space inside an argument',
    applies: (e) => hasUnicodeSpace(e.args),
  },
]

const dir = new URL('../../../contracts/vectors/', import.meta.url)
const files = readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'LocaleData.json')

describe('shared vectors', () => {
  for (const file of files) {
    const entries = JSON.parse(readFileSync(new URL(file, dir), 'utf8')) as Entry[]
    it(`${file} (${entries.length} entries)`, async () => {
      const failures: string[] = []
      let checked = 0
      let skipped = 0
      for (const e of entries) {
        if (SKIPS.some((s) => s.applies(e))) { skipped++; continue }
        let actual: unknown
        if (e.fn === 'XmlTv.read') {
          const channels: unknown[] = []
          const programmes: XmlTvProgramme[] = []
          const wanted = e.args[1] as string | null
          // Like the Kotlin export, a file that cannot be read to the end still keeps what came before.
          await XmlTv.read(e.args[0] as string, { wanted: (c) => wanted === null || c === wanted, onChannel: (id, names) => channels.push([id, names]), onProgramme: (p) => programmes.push(p) }).catch(() => {})
          actual = { channels, programmes }
        } else {
          const fn = fns[e.fn]
          if (!fn) { failures.push('no adapter for ' + e.fn); break }
          actual = fn(structuredClone(e.args))
        }
        checked++
        try {
          expect(plain(actual)).toEqual(e.result)
        } catch {
          if (failures.length < 6) failures.push(`${e.fn}(${JSON.stringify(e.args).slice(0, 240)})\n  want ${JSON.stringify(e.result).slice(0, 300)}\n  got  ${JSON.stringify(plain(actual)).slice(0, 300)}`)
          else if (failures.length === 6) failures.push('... more')
        }
      }
      expect(failures.join('\n')).toBe('')
      expect(checked).toBeGreaterThan(0)
      // Skipping is for the few JVM/Android differences only: never most of a file.
      expect(skipped).toBeLessThan(entries.length / 10)
    })
  }
})
