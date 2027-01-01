const GAP_MS = 5_000
const EVERY_MS = 5 * 60_000

/**
 * Adds up how long something really plays, for the stats: [tick] is called about once a second or more often, and
 * [keep] gets what came together every five minutes, and when it stops. Port of core/PlayTime.kt.
 */
export class PlayTime {
  private key: string | null = null
  private last: number | null = null
  private ms = 0

  constructor(private readonly now: () => number, private readonly keep: (key: string, ms: number) => void) {}

  tick(key: string | null, playing: boolean): void {
    if (key !== this.key) {
      this.stop()
      this.key = key
    }
    const at = this.now()
    // After a longer gap the device was asleep, or the player was away.
    if (this.last !== null && playing && at - this.last <= GAP_MS) this.ms += at - this.last
    this.last = playing ? at : null
    if (this.ms >= EVERY_MS || (!playing && this.ms >= 60_000)) this.write()
  }

  /** Left, or something else comes on. */
  stop(): void {
    this.write()
    this.last = null
  }

  private write(): void {
    if (this.key !== null && this.ms > 0) this.keep(this.key, Math.round(this.ms))
    this.ms = 0
  }
}
