/**
 * The notifications of the last days, all in one list: match alerts (goals, kick-off, the end) and
 * reminders. Kept on the box, newest first; [unseen] counts those that came in since the list was opened
 * (Notices.kt).
 *
 * Differences from Kotlin: `scope.launch` returns the child scope, and [start], [add], [markSeen] and
 * [clear] return it too, as they return a Job there. Nothing runs while the app is closed.
 */
import { Mutex, type Scope } from '../kit/scope'
import { MutableStateFlow, type StateFlow } from '../kit/flow'
import { isBlank, lines, toLongOrNull } from '../kit/strings'
import type { Prefs } from './Prefs'

/** [family]: the channel it is about, to go to from the list; [event] and [moment]: a goal or card, to see again. */
export class Notice {
  constructor(
    readonly at: number,
    readonly title: string,
    readonly line: string,
    readonly family: string | null,
    readonly event: string | null = null,
    readonly moment: string | null = null,
  ) {}
}

const KEEP = 40
const DAYS = 7

const clean = (s: string): string => s.split('\t').join(' ').split('\n').join(' ')
const orBlank = (s: string | null): string => s ?? ''
const blankToNull = (s: string | undefined): string | null => (s === undefined || isBlank(s) ? null : s)

export class Notices {
  static Notice = Notice

  private readonly _list = new MutableStateFlow<Notice[]>([])
  readonly list: StateFlow<Notice[]> = this._list
  private readonly _unseen = new MutableStateFlow(0)
  readonly unseen: StateFlow<number> = this._unseen
  private seen = 0
  private readonly lock = new Mutex()

  constructor(private readonly prefs: Prefs, private readonly scope: Scope) {}

  start(): Scope {
    return this.scope.launch(() => this.lock.withLock(async () => {
      this.seen = await this.prefs.noticesSeen()
      this._list.value = Notices.parse(await this.prefs.notices(), Date.now())
      this._unseen.value = this._list.value.filter((it) => it.at > this.seen).length
    }))
  }

  add(title: string, line: string, family: string | null, event: string | null = null, moment: string | null = null): Scope {
    return this.scope.launch(() => this.lock.withLock(async () => {
      const now = Date.now()
      this._list.value = Notices.keep([new Notice(now, title, line, family, event, moment)].concat(this._list.value), now)
      this._unseen.value = this._list.value.filter((it) => it.at > this.seen).length
      await this.save()
    }))
  }

  /** The list was opened: nothing new any more. */
  markSeen(): Scope {
    return this.scope.launch(() => this.lock.withLock(async () => {
      this.seen = Date.now()
      this._unseen.value = 0
      await this.save()
    }))
  }

  clear(): Scope {
    return this.scope.launch(() => this.lock.withLock(async () => {
      this._list.value = []
      this._unseen.value = 0
      await this.save()
    }))
  }

  private save(): Promise<void> {
    return this.prefs.saveNotices(Notices.format(this._list.value), this.seen)
  }

  static keep(list: readonly Notice[], now: number): Notice[] {
    return list.filter((it) => now - it.at < DAYS * 86_400_000).slice(0, KEEP)
  }

  static format(list: readonly Notice[]): string {
    return list.map((it) => `${it.at}\t${clean(it.title)}\t${clean(it.line)}\t${orBlank(it.family)}\t${orBlank(it.event)}\t${clean(orBlank(it.moment))}`).join('\n')
  }

  static parse(saved: string, now: number): Notice[] {
    const out: Notice[] = []
    for (const line of lines(saved)) {
      const p = line.split('\t')
      if (p.length < 4) continue
      const at = toLongOrNull(p[0] as string)
      if (at === null) continue
      out.push(new Notice(at, p[1] as string, p[2] as string, blankToNull(p[3]), blankToNull(p[4]), blankToNull(p[5])))
    }
    return Notices.keep(out, now)
  }
}
