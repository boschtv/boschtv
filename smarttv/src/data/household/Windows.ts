import { MutableStateFlow, type StateFlow } from '../../kit/flow'
import { reportError, type Scope } from '../../kit/scope'
import type { Asking, Household, Login } from './Household'
import type { Someone } from './Reconciler'
import { HouseholdSetup } from './Setup'

/** What the app asks by itself about other devices, in a window over the home screen. */
export type DevicesWindow =
  /** Share the profiles from now on, or who is who. */
  | { kind: 'setup'; setup: HouseholdSetup }
  /** A device that wants to come in. [failed]: the answer did not arrive. */
  | { kind: 'join'; who: Asking; failed: boolean }

/**
 * Which window there is to show, without a screen. A window that was put away does not come back until the app is
 * started again, and the question whether to share is asked once and never again.
 */
export class DevicesWindows {
  private readonly shown = new MutableStateFlow<DevicesWindow | null>(null)
  readonly window: StateFlow<DevicesWindow | null> = this.shown
  private setup: HouseholdSetup | null = null
  private unwatch: (() => void) | null = null
  private started = false
  private readonly putAway = new Set<string>()
  private failed: string | null = null

  constructor(
    private readonly household: Household,
    private readonly scope: Scope,
    private readonly login: () => Login,
    private readonly wasAsked: () => Promise<boolean>,
    private readonly saveAsked: () => Promise<void>,
  ) {}

  /** The home screen is there. */
  start(): void {
    const h = this.household
    if (!h.available) return
    if (!this.started) {
      this.started = true
      this.scope.invokeOnCancel(h.unsure.collect((who) => this.whoIsWho(who)))
      this.scope.invokeOnCancel(h.asking.collect(() => this.show()))
      this.scope.invokeOnCancel(h.unsureLater.collect(() => this.show()))
      // Turned on in Settings meanwhile.
      this.scope.invokeOnCancel(h.state.collect((s) => {
        const at = this.setup?.view.value.at
        if (s.on && (at === 'first' || at === 'used')) this.setup!.begin()
      }))
    }
    this.scope.launch(async () => {
      if (h.on) await this.saveAsked()
      else if (!(await this.wasAsked()) && this.setup === null) this.open()
    })
  }

  private whoIsWho(who: Someone | null): void {
    const now = this.setup
    if (now === null) {
      if (who !== null && !this.household.unsureLater.value) this.open()
      return
    }
    // Answered in Settings.
    const v = now.view.value
    if (v.at === 'who' && v.who !== who) now.begin()
  }

  private open(): void {
    if (this.setup !== null) return
    const it = new HouseholdSetup(this.household, this.login(), this.scope, false)
    this.setup = it
    this.unwatch = it.view.subscribe((v) => (v.at === 'done' ? this.ended(it) : this.show()))
    it.begin()
  }

  private ended(old: HouseholdSetup): void {
    if (this.setup !== old) return
    this.setup = null
    this.unwatch?.()
    this.unwatch = null
    this.show()
    if (old.wasAsked) this.saveAsked().catch(reportError)
  }

  private show(): void {
    const s = this.setup
    const a = this.household.asking.value.find((it) => !this.putAway.has(it.join))
    const was = this.shown.value
    if (s !== null && s.wasAsked && !(s.view.value.at === 'who' && this.household.unsureLater.value)) {
      if (was === null || was.kind !== 'setup' || was.setup !== s) this.shown.value = { kind: 'setup', setup: s }
    } else if (a) {
      const failed = this.failed === a.join
      if (was === null || was.kind !== 'join' || was.who.join !== a.join || was.failed !== failed) this.shown.value = { kind: 'join', who: a, failed }
    } else this.shown.value = null
  }

  /** Back, or "Not now". */
  close(): void {
    const w = this.shown.value
    if (w === null) return
    if (w.kind === 'setup') return w.setup.skip()
    this.putAway.add(w.who.join)
    this.show()
  }

  answer(a: Asking, allow: boolean): void {
    this.scope.launch(async () => {
      this.failed = null
      try {
        await (allow ? this.household.approve(a) : this.household.refuse(a))
      } catch {
        this.failed = a.join
      }
      this.show()
    })
  }
}
