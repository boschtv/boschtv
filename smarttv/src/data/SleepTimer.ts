import { MutableStateFlow } from '../kit/flow'

/**
 * "Stop playing in half an hour." One timer for the whole app: it keeps counting from one episode into
 * the next and from a film into live TV. Each press on its button gives the next longer time; after
 * the longest it is off again.
 */
export class SleepTimer {
  static readonly STEPS: readonly number[] = [15, 30, 60, 90]

  /** When playback stops (clock time), or null when the timer is off. */
  readonly until = new MutableStateFlow<number | null>(null)

  constructor(private readonly now: () => number = () => Date.now()) {}

  /** Whole minutes left, rounded up; 0 when off. */
  minutesLeft(): number {
    const u = this.until.value
    return u === null ? 0 : Math.max(Math.trunc((u - this.now() + 59_999) / 60_000), 0)
  }

  cycle(): void {
    const left = this.minutesLeft()
    const next = SleepTimer.STEPS.find((s) => s > left)
    this.until.value = next === undefined ? null : this.now() + next * 60_000
  }

  /** Stops in [minutes] from now; 0 turns the timer off. */
  set(minutes: number): void {
    this.until.value = minutes > 0 ? this.now() + minutes * 60_000 : null
  }

  /** True once, when the time is up: the timer is off again afterwards. */
  due(): boolean {
    const at = this.until.value
    if (at === null) return false
    if (this.now() < at) return false
    this.until.value = null
    return true
  }
}
