/**
 * "Remind me": looked after for the whole app, not by one screen, so a reminder comes up on time whatever is
 * on (a film, a series, live TV, any page) instead of waiting until the main screens are back. [due] is the
 * one to show now: a small card in the corner, OK watches, Back puts it away; after a minute it goes by itself.
 * (Reminders.kt.) It works only while the app is open, as on Android: nothing wakes the TV for a reminder.
 */
import { MutableStateFlow, type StateFlow } from '../kit/flow'
import { orNull, type Scope } from '../kit/scope'
import { hm } from '../player/TimelineClock'
import type { ReminderEntity } from './db/LiveUser'
import type { LiveChannel, LiveChannels } from './LiveChannels'
import type { LiveLibrary } from './LiveLibrary'
import type { Notices } from './Notices'

export class Due {
  constructor(readonly reminder: ReminderEntity, readonly channel: LiveChannel) {}
}

export class Reminders {
  static Due = Due
  static readonly SHOWN_MS = 60_000

  private readonly _due = new MutableStateFlow<Due | null>(null)
  readonly due: StateFlow<Due | null> = this._due
  private hide: Scope | null = null

  constructor(
    private readonly library: LiveLibrary,
    private readonly live: LiveChannels,
    private readonly scope: Scope,
    private readonly notices: Notices,
  ) {}

  start(): Scope {
    return this.scope.launch(async (s) => {
      for (;;) {
        if (this._due.value === null) await orNull(() => this.check())
        await s.delay(20_000)
      }
    })
  }

  private async check(): Promise<void> {
    const r = (await this.library.dueReminders(60_000))[0]
    if (r === undefined) return
    const ch = (await this.live.snapshot()).byFamily.get(r.family)
    if (ch === undefined) {
      await this.library.dismissReminder(r)
      return
    }
    const d = new Due(r, ch)
    this._due.value = d
    this.notices.add(r.title, [ch.name, hm(r.start)].join(' · '), ch.family)
    if (this.hide) this.hide.cancel()
    this.hide = this.scope.launch(async (s) => {
      await s.delay(Reminders.SHOWN_MS)
      if (this._due.value === d) this.done()
    })
  }

  /** Watched or put away: it does not come back. */
  done(): void {
    const d = this._due.value
    if (d === null) return
    this._due.value = null
    if (this.hide) this.hide.cancel()
    this.scope.launch(async () => {
      await orNull(() => this.library.dismissReminder(d.reminder))
    })
  }
}
