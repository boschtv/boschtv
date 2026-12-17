import { TimeSlicer } from '../kit/scope'
import { Regex, isBlank, toIntOrNull, trim } from './Kt'

/** One programme from an XMLTV guide file. [channel] is the guide's own channel id ("npo1.nl"). */
export class XmlTvProgramme {
  constructor(
    readonly channel: string,
    readonly start: number,
    readonly stop: number,
    readonly title: string,
    readonly description: string | null,
    /** The episode's title, or a match's teams. */
    readonly subtitle: string | null = null,
    /** The guide's category words, as written ("Komedie", "Film"). */
    readonly categories: string[] = [],
    /** "S2 E167"; only the readable kind (an internal number like "E573486692" is left out). */
    readonly episode: string | null = null,
    /** A picture of the programme. */
    readonly image: string | null = null,
    readonly year: number | null = null,
  ) {}
}

const OFFSET = new Regex('^[+-]\\d{4}$')
const readableEpisode = new Regex('^(?:S\\d{1,3}\\s*)?E\\d{1,4}(?:/\\d+)?$|^S\\d{1,3}$', true)
const yearStart = new Regex('^\\d{4}')
const STAMP = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/

const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
const leap = (y: number): boolean => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0

/** "0.4." (xmltv_ns: season 1, episode 5, counted from 0) as "S1 E5". */
function xmltvNs(text: string): string | null {
  const parts = text.split('.')
  const number = (i: number): number | null => {
    const part = parts[i]
    return part === undefined ? null : toIntOrNull(trim(part.split('/')[0] as string))
  }
  const season = number(0)
  const episode = number(1)
  // Int arithmetic: the largest number plus one wraps round, as in Kotlin.
  if (season !== null && episode !== null) return 'S' + ((season + 1) | 0) + ' E' + ((episode + 1) | 0)
  if (episode !== null) return 'E' + ((episode + 1) | 0)
  return null
}

// ---------------------------------------------------------------------------------------------
// The reader. Like the Kotlin one it never builds a document: it reads tags and text as they come,
// programme by programme, because the file can be a hundred megabytes. It is fed in chunks, and it lets
// the screen have a turn between chunks (and now and then inside a big one).

export interface XmlTvHandlers {
  /** False for a channel that is of no interest: its programmes are skipped. */
  wanted?: (channel: string) => boolean
  /** Each channel the file describes: its id and display names ("NPO.1.nl", ["NPO 1"]). */
  onChannel?: (id: string, names: string[]) => void
  onProgramme: (programme: XmlTvProgramme) => void
}

type Input = string | Iterable<string> | AsyncIterable<string>

const ENTITIES: { [name: string]: string } = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }

function decodeEntity(name: string): string | null {
  if (name.charAt(0) === '#') {
    const hex = name.charAt(1) === 'x'
    const n = parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10)
    return isNaN(n) || n < 0 || n > 0x10ffff ? null : String.fromCodePoint(n)
  }
  return Object.prototype.hasOwnProperty.call(ENTITIES, name) ? (ENTITIES[name] as string) : null
}

/** The text of an attribute: entities resolved, tabs and line ends as spaces (XML's own attribute rule). */
function attributeValue(raw: string): string {
  return resolveEntities(raw.replace(/[\t\r\n]/g, ' '))
}

function resolveEntities(raw: string): string {
  if (raw.indexOf('&') < 0) return raw
  return raw.replace(/&([^;&\s]{0,12});?/g, (all, name: string) => {
    const decoded = all.charAt(all.length - 1) === ';' ? decodeEntity(name) : null
    if (decoded === null) throw new Error('XML: undefined entity ' + all)
    return decoded
  })
}

class Handler {
  private channel: string | null = null
  private start = 0
  private stop = 0
  private title: string | null = null
  private subtitle: string | null = null
  private description: string | null = null
  private categories: string[] = []
  private episode: string | null = null
  private episodeSystem: string | null = null
  private image: string | null = null
  private made: number | null = null
  private text: string | null = null
  private field: string | null = null
  // A <channel> entry: its id and names.
  private describing: string | null = null
  private names: string[] = []
  private depth = 0
  private inCredits = false

  constructor(private readonly wanted: (channel: string) => boolean, private readonly onChannel: (id: string, names: string[]) => void, private readonly onProgramme: (p: XmlTvProgramme) => void) {}

  startElement(qName: string, a: Map<string, string>): void {
    this.depth++
    switch (qName) {
      case 'channel':
        if (this.channel === null && this.depth === 2) {
          this.describing = a.get('id') ?? null
          this.names = []
        }
        break
      case 'display-name':
        if (this.describing !== null) { this.text = ''; this.field = qName }
        break
      case 'programme': {
        const raw = a.get('channel')
        const ch = raw !== undefined && !isBlank(raw) && this.wanted(raw) ? raw : null
        const from = XmlTv.time(a.get('start') ?? null)
        const to = XmlTv.time(a.get('stop') ?? null)
        this.channel = ch !== null && from !== null && to !== null && to > from ? ch : null
        this.start = from ?? 0
        this.stop = to ?? 0
        this.title = null
        this.subtitle = null
        this.description = null
        this.categories = []
        this.episode = null
        this.image = null
        this.made = null
        break
      }
      case 'credits':
        this.inCredits = true
        break
      // The first title and description count: the file lists the main language first.
      case 'title':
        if (this.channel !== null && this.title === null) { this.text = ''; this.field = qName }
        break
      case 'sub-title':
        if (this.channel !== null && this.subtitle === null) { this.text = ''; this.field = qName }
        break
      case 'desc':
        if (this.channel !== null && this.description === null) { this.text = ''; this.field = qName }
        break
      case 'category':
        if (this.channel !== null && this.categories.length < 4) { this.text = ''; this.field = qName }
        break
      case 'date':
        if (this.channel !== null && !this.inCredits) { this.text = ''; this.field = qName }
        break
      case 'episode-num':
        if (this.channel !== null && this.episode === null) { this.text = ''; this.field = qName; this.episodeSystem = a.get('system') ?? null }
        break
      // The programme's own picture; an <icon> inside credits is a person's photo.
      case 'icon':
        if (this.channel !== null && this.image === null && !this.inCredits) {
          const src = a.get('src')
          this.image = src !== undefined && src.indexOf('http') === 0 ? src : null
        }
        break
    }
  }

  characters(piece: string): void {
    if (this.text !== null && this.text.length < 600) this.text += piece
  }

  endElement(qName: string): void {
    this.depth--
    const raw = this.field === qName && this.text !== null ? trim(this.text) : null
    const t = raw !== null && raw.length > 0 ? raw : null
    if (this.field === qName) { this.text = null; this.field = null }
    switch (qName) {
      case 'display-name':
        if (t !== null) this.names.push(t)
        break
      case 'channel':
        if (this.describing !== null && this.depth === 1) {
          this.onChannel(this.describing, this.names.slice())
          this.describing = null
        }
        break
      case 'title':
        if (t !== null) this.title = t
        break
      case 'sub-title':
        if (t !== null) this.subtitle = t
        break
      case 'desc':
        if (t !== null) this.description = t
        break
      case 'category':
        if (t !== null && this.categories.indexOf(t) < 0) this.categories.push(t)
        break
      case 'date':
        if (t !== null) {
          const y = yearStart.find(t)
          this.made = y === null ? null : toIntOrNull(y.value)
        }
        break
      case 'episode-num':
        if (t !== null) this.episode = this.episodeSystem === 'xmltv_ns' ? xmltvNs(t) : readableEpisode.matches(t) ? t : null
        break
      case 'credits':
        this.inCredits = false
        break
      case 'programme': {
        const ch = this.channel
        const name = this.title
        if (ch !== null && name !== null) {
          this.onProgramme(new XmlTvProgramme(ch, this.start, this.stop, name, this.description, this.subtitle, this.categories.slice(), this.episode, this.image, this.made))
        }
        this.channel = null
        this.text = null
        this.field = null
        break
      }
    }
  }
}

const ATTRIBUTE = /([^\s=\/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

/** Reads one tag's attributes. A new expression each time: a /g expression carries its position. */
function attributes(inside: string): Map<string, string> {
  const out = new Map<string, string>()
  const re = new RegExp(ATTRIBUTE.source, 'g')
  for (;;) {
    const m = re.exec(inside)
    if (!m) break
    out.set(m[1] as string, attributeValue((m[2] ?? m[3] ?? '') as string))
  }
  return out
}

/** The end of the tag that starts at [from] (the index of its ">"), or -1 when the buffer ends first. Quotes may hold a ">". */
function tagEnd(buf: string, from: number): number {
  let quote = ''
  for (let i = from; i < buf.length; i++) {
    const c = buf.charAt(i)
    if (quote) { if (c === quote) quote = '' }
    else if (c === '"' || c === "'") quote = c
    else if (c === '>') return i
  }
  return -1
}

/** The end of a <!DOCTYPE ...>, which may hold an internal subset in [ ]. */
function doctypeEnd(buf: string, from: number): number {
  let depth = 0
  let quote = ''
  for (let i = from; i < buf.length; i++) {
    const c = buf.charAt(i)
    if (quote) { if (c === quote) quote = '' }
    else if (c === '"' || c === "'") quote = c
    else if (c === '[') depth++
    else if (c === ']') depth--
    else if (c === '>' && depth <= 0) return i
  }
  return -1
}

/** Feeds text to a [Handler] as the tags and text are complete. Whatever is not complete yet waits in [rest]. */
class Tokenizer {
  private rest = ''
  private started = false

  constructor(private readonly handler: Handler) {}

  /** Handles everything complete in [chunk], and returns after [slice] says the screen is due a turn. */
  async feed(chunk: string, slice: TimeSlicer): Promise<void> {
    let buf = this.rest + chunk
    if (!this.started && buf.length > 0) {
      this.started = true
      if (buf.charAt(0) === '\uFEFF') buf = buf.slice(1)
    }
    let pos = 0
    for (;;) {
      const lt = buf.indexOf('<', pos)
      if (lt < 0) break
      // Text before the tag is whole once the tag starts.
      if (lt > pos) this.text(buf.slice(pos, lt))
      let end: number
      let next: number
      if (buf.startsWith('<!--', lt)) {
        end = buf.indexOf('-->', lt + 4)
        next = end + 3
      } else if (buf.startsWith('<![CDATA[', lt)) {
        end = buf.indexOf(']]>', lt + 9)
        next = end + 3
        if (end >= 0) this.handler.characters(buf.slice(lt + 9, end))
      } else if (buf.startsWith('<?', lt)) {
        end = buf.indexOf('?>', lt + 2)
        next = end + 2
      } else if (buf.startsWith('<!', lt)) {
        end = doctypeEnd(buf, lt + 2)
        next = end + 1
      } else {
        end = tagEnd(buf, lt + 1)
        next = end + 1
        if (end >= 0) this.tag(buf.slice(lt + 1, end))
      }
      if (end < 0) {
        // The tag goes on in the next chunk: start there again, with its text already handled.
        this.rest = buf.slice(lt)
        return
      }
      pos = next
      if (slice.due()) await slice.rest()
    }
    // No tag started after pos: the text so far may still grow (and may end in half an entity).
    this.rest = buf.slice(pos)
  }

  /** The text that is left when the file ends (nothing is made of it). */
  finish(): void {
    this.rest = ''
  }

  private tag(inside: string): void {
    if (inside.charAt(0) === '/') {
      this.handler.endElement(trim(inside.slice(1)))
      return
    }
    const selfClosing = inside.charAt(inside.length - 1) === '/'
    const body = selfClosing ? inside.slice(0, inside.length - 1) : inside
    const nameEnd = body.search(/\s/)
    const name = nameEnd < 0 ? body : body.slice(0, nameEnd)
    this.handler.startElement(name, nameEnd < 0 ? new Map() : attributes(body.slice(nameEnd)))
    if (selfClosing) this.handler.endElement(name)
  }

  /** Text between tags, in the pieces a SAX parser hands over: a reference like &amp; is a piece of its own. */
  private text(raw: string): void {
    let from = 0
    let scan = 0
    for (;;) {
      const amp = raw.indexOf('&', scan)
      if (amp < 0) break
      const semi = raw.indexOf(';', amp)
      const decoded = semi < 0 ? null : decodeEntity(raw.slice(amp + 1, semi))
      // An undefined entity is an error in XML: the parser of Android stops there, and so does this one
      // (the programmes handed over before it stay handed over).
      if (decoded === null) throw new Error('XML: undefined entity at "' + raw.slice(amp, amp + 12) + '"')
      if (amp > from) this.handler.characters(raw.slice(from, amp))
      this.handler.characters(decoded)
      from = semi + 1
      scan = from
    }
    if (from < raw.length) this.handler.characters(raw.slice(from))
  }
}

async function* chunksOf(input: Input): AsyncGenerator<string> {
  if (typeof input === 'string') {
    // A whole file as one string is cut up so that the screen gets its turns.
    for (let i = 0; i < input.length; i += 65536) yield input.slice(i, i + 65536)
    return
  }
  for await (const chunk of input as AsyncIterable<string>) yield chunk
}

export const XmlTv = {
  /** "20261122203000 +0100" as clock time in milliseconds; without a zone the time is taken as UTC. */
  time(text: string | null): number | null {
    const t = trim(text ?? '')
    if (t.length < 14) return null
    const m = STAMP.exec(t.substring(0, 14))
    if (m === null) return null
    const year = Number(m[1])
    const month = Number(m[2])
    let day = Number(m[3])
    const hour = Number(m[4])
    const minute = Number(m[5])
    const second = Number(m[6])
    // The checks of java.time's "smart" mode: a day past the end of a short month is the last day of it,
    // and 24:00:00 is midnight at the end of the day.
    if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31 || minute > 59 || second > 59) return null
    if (hour > 24 || (hour === 24 && (minute !== 0 || second !== 0))) return null
    day = Math.min(day, month === 2 ? (leap(year) ? 29 : 28) : (DAYS[month - 1] as number))
    const zone = trim(t.substring(14))
    let offsetSeconds = 0
    if (OFFSET.matches(zone)) {
      const hours = Number(zone.substring(1, 3))
      const minutes = Number(zone.substring(3, 5))
      // Java throws on an offset beyond +-18:00; this reads such a guide as UTC rather than stopping it.
      if (minutes <= 59 && hours * 3600 + minutes * 60 <= 18 * 3600) offsetSeconds = (zone.charAt(0) === '-' ? -1 : 1) * (hours * 3600 + minutes * 60)
    }
    const d = new Date(0)
    d.setUTCFullYear(year, month - 1, day)
    d.setUTCHours(hour, minute, second, 0)
    return d.getTime() - offsetSeconds * 1000
  },

  /**
   * Hands every programme in [input] to [onProgramme], unless [wanted] says its channel is of no interest.
   * [input] is the file's text, whole or in chunks as they arrive. The returned promise ends when the file does.
   */
  async read(input: Input, handlers: XmlTvHandlers): Promise<void> {
    const handler = new Handler(handlers.wanted ?? (() => true), handlers.onChannel ?? (() => {}), handlers.onProgramme)
    const tokenizer = new Tokenizer(handler)
    const slice = new TimeSlicer()
    for await (const chunk of chunksOf(input)) {
      await tokenizer.feed(chunk, slice)
      if (slice.due()) await slice.rest()
    }
    tokenizer.finish()
  },
}

