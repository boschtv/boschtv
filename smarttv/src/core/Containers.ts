/** core/Containers.kt: which container a live channel is opened in first. */

/**
 * The line's own container ([preferred], MPEG-TS where the account has it) is the channel as broadcast, so every
 * channel starts on it. The other one is a way out for the channel that does not come: only when the preferred one
 * gives nothing on several channels does the next start on the other, and never for longer than [TRUST_MS].
 */
export class Containers {
  static readonly TRUST_MS = 600_000
  static other(container: string): string {
    return container === 'm3u8' ? 'ts' : 'm3u8'
  }

  preferred = 'ts'
  /** The preferred container has given a picture here: this line and this device can play it. */
  plays = false
  private readonly missed = new Set<string>()
  private since = 0

  begin(preferred: string): void {
    if (preferred !== this.preferred) this.plays = false
    this.preferred = preferred
    this.missed.clear()
  }

  first(now: number): string {
    return this.missed.size >= (this.plays ? 2 : 1) && now - this.since < Containers.TRUST_MS ? Containers.other(this.preferred) : this.preferred
  }

  /** A picture came in [container] on the channel [family]. */
  played(container: string, family: string, now: number): void {
    if (container === this.preferred) {
      this.plays = true
      this.missed.clear()
      return
    }
    if (now - this.since >= Containers.TRUST_MS) this.missed.clear()
    if (this.missed.size === 0) this.since = now
    this.missed.add(family)
  }
}
