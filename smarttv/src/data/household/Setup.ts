import { MutableStateFlow, type StateFlow } from '../../kit/flow'
import type { Scope } from '../../kit/scope'
import type { Household, Joining, Login } from './Household'

/** What the question about sharing profiles with other devices shows (the login screen, and Settings). */
export type SetupView =
  /** Looking whether another device already uses this subscription. */
  | { at: 'checking' }
  /** No other device yet: share this one's from now on? */
  | { at: 'first' }
  /** Another device was first: go on with its profiles? */
  | { at: 'used' }
  | { at: 'busy' }
  /** To be allowed on another device, which shows the same [code]. */
  | { at: 'waiting'; code: string }
  /** Typing the recovery code. */
  | { at: 'recovery'; problem: null | 'wrong' | 'offline' }
  | { at: 'loading' }
  | { at: 'failed'; why: 'refused' | 'expired' | 'offline' }
  /** Nothing more to ask; [Household.on] says what became of it. */
  | { at: 'done' }

/** How long logging in may wait for the sync server. */
const PATIENCE = 8_000

/**
 * The steps from "may this device share its profiles?" to yes or no, without a screen: the TV and the phone
 * draw [view] each in their own way. Never in the way of logging in: without an answer it is simply 'done'.
 */
export class HouseholdSetup {
  private readonly shown = new MutableStateFlow<SetupView>({ at: 'checking' })
  readonly view: StateFlow<SetupView> = this.shown
  private joining: Joining | null = null
  private unsubscribe: (() => void) | null = null
  /** Counts the steps: an answer to an earlier one is not shown any more. */
  private step = 0

  constructor(
    private readonly household: Household,
    private readonly login: Login,
    private readonly scope: Scope,
    /** Asked for in Settings: then it also says when the server cannot be reached. */
    private readonly asked: boolean,
    private readonly patience: number = PATIENCE,
  ) {}

  /** Looks which question to ask, if any. */
  begin(): void {
    const step = this.to({ at: 'checking' })
    if (!this.household.available || this.household.on) {
      this.to({ at: 'done' })
      return
    }
    this.scope.launch(async (s) => {
      s.launch(async (w) => {
        await w.delay(this.patience)
        if (step === this.step) this.unknown()
      })
      const used = await this.household.isUsed(this.login)
      if (step !== this.step) return
      if (used === null) this.unknown()
      else if (used) this.to({ at: 'used' })
      // Settings has already said what it does, and was told to.
      else if (this.asked) this.yes()
      else this.to({ at: 'first' })
    })
  }

  private unknown(): void {
    this.to(this.asked ? { at: 'failed', why: 'offline' } : { at: 'done' })
  }

  /** "Yes" to either question. */
  yes(): void {
    if (this.shown.value.at === 'used') return this.join()
    const step = this.to({ at: 'busy' })
    this.scope.launch(async () => {
      const r = await this.household.create(this.login)
      if (step !== this.step) return
      // Another device was just before this one.
      this.to(r === 'done' ? { at: 'done' } : r === 'used' ? { at: 'used' } : { at: 'failed', why: 'offline' })
    })
  }

  private join(): void {
    const step = this.to({ at: 'busy' })
    const joining = this.household.join(this.login)
    this.joining = joining
    const show = () => {
      if (step !== this.step) return
      const it = joining.state.value
      if (it.step === 'asking') return
      if (it.step === 'waiting') this.shown.value = { at: 'waiting', code: it.code }
      else if (it.step === 'loading') this.shown.value = { at: 'loading' }
      else if (it.step === 'done') this.to({ at: 'done' })
      // Gone since the question was asked: then this is the first one.
      else if (it.step === 'unknown') this.to({ at: 'first' })
      else this.to({ at: 'failed', why: it.step })
    }
    const stop = joining.state.subscribe(show)
    // It may have ended while subscribing.
    if (step === this.step) this.unsubscribe = stop
    else stop()
  }

  /** From the start again, after it failed. */
  again(): void {
    this.begin()
  }

  /** No other device at hand. */
  useCode(): void {
    this.to({ at: 'recovery', problem: null })
  }

  enter(code: string): void {
    const step = this.to({ at: 'loading' })
    this.scope.launch(async () => {
      const r = await this.household.recover(code)
      if (step !== this.step) return
      this.to(r === 'done' ? { at: 'done' } : { at: 'recovery', problem: r === 'unknown' ? 'wrong' : 'offline' })
    })
  }

  /** "Not now", "Start separately": this device goes on by itself. It can be turned on later in Settings. */
  skip(): void {
    this.to({ at: 'done' })
  }

  /** The screen was left. */
  close(): void {
    this.step++
    this.drop()
  }

  private to(view: SetupView): number {
    this.drop()
    this.step++
    this.shown.value = view
    return this.step
  }

  private drop(): void {
    this.unsubscribe?.()
    this.unsubscribe = null
    // Once it is in, leaving the screen must not undo that; before, nobody waits for it any more.
    const at = this.joining?.state.value.step
    if (at === 'asking' || at === 'waiting') this.joining!.cancel()
    this.joining = null
  }
}
