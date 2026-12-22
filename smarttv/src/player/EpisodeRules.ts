/** player/EpisodeRules.kt: one press of "Next episode" is one episode, and when an episode counts as seen. */

/** Quiet for this long after the last press: the next press is a new one, not one of the same burst. */
const BURST_MS = 700
/** How long the new episode has been playing before "Next episode" can be pressed again. */
const SETTLED_MS = 1000
/** An episode that takes longer than this to start gets the keys back: the viewer may want out of it. */
const HELD_MOST_MS = 10_000

/**
 * One press of "Next episode" is one episode. Loading the next one takes a few seconds in which nothing seems
 * to happen, so people press again; those presses were for the episode that is already on its way, and would
 * skip (and tick off) the one after it. They count for nothing until the new episode is really playing.
 * Times are of a clock that only runs forward.
 */
export class NextGuard {
  private startedAt = -1
  private playingAt = -1
  private lastPress = 0
  /** An arrow or Back was pressed since: the viewer is doing something else, OK is theirs again. */
  private moved = false

  /** The next episode was asked for, or started by itself. */
  begin(now: number): void {
    this.startedAt = now
    this.lastPress = now
    this.playingAt = -1
    this.moved = false
  }

  /** The new episode plays; called again and again while it does. */
  playing(now: number): void {
    if (this.startedAt >= 0 && this.playingAt < 0) this.playingAt = now
  }

  move(): void {
    this.moved = true
  }

  /** Whether a press on "Next episode" at [now] still belongs to the one before it, and must do nothing. */
  holdsNext(now: number): boolean {
    if (this.startedAt < 0) return false
    const settled = this.playingAt >= 0 && now - this.playingAt >= SETTLED_MS && now - this.lastPress >= BURST_MS
    if (settled || now - this.startedAt >= HELD_MOST_MS) {
      this.startedAt = -1
      return false
    }
    this.lastPress = now
    return true
  }

  /** The same for OK anywhere in the player, unless the viewer moved on to another button. */
  holdsOk(now: number): boolean {
    return !this.moved && this.holdsNext(now)
  }
}

/**
 * Left while the credits roll: the episode was seen to its end, however long they are. Known credits that
 * begin before 85 percent are not trusted for this; scenes may follow.
 */
export function seenToCredits(positionMs: number, durationMs: number, creditsAt: number | null): boolean {
  return creditsAt !== null && durationMs > 0 && positionMs >= Math.max(creditsAt, Math.trunc(durationMs / 100) * 85)
}
