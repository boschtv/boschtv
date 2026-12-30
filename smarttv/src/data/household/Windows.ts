import { MutableStateFlow, type StateFlow } from '../../kit/flow'
import { reportError, type Scope } from '../../kit/scope'
import type { Household, Login } from './Household'
import type { Someone } from './Reconciler'
import { HouseholdSetup } from './Setup'

/** What the app asks by itself about other devices, in a window over the home screen: share the profiles from now on, or who is who. */
export interface DevicesWindow { setup: HouseholdSetup }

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
    if (s === null || !s.wasAsked || (s.view.value.at === 'who' && this.household.unsureLater.value)) this.shown.value = null
    else if (this.shown.value?.setup !== s) this.shown.value = { setup: s }
  }

  /** Back, or "Not now". */
  close(): void {
    this.shown.value?.setup.skip()
  }
}
