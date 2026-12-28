/** player/BackGuard.kt: one press of Back is one step back. */
import { Key, now, type KeyEvent } from './keys'

/** When the screen takes longer than this to show what Back did, Back counts again: the viewer may want out. */
const WAITED_MOST_MS = 3000

/**
 * One press of Back is one step back. Held a little long it repeats, and on a busy TV nothing seems to happen,
 * so people press again: those presses then all came at once, and closed the stats, the player and the page
 * behind them. A press counts only once the screen has shown what the one before it did.
 * Times are of a clock that only runs forward.
 */
export class BackGuard {
  private last = -1
  private actedAt = 0
  private waiting = false
  private shownAt = 0

  /** Whether the press that began at [pressed] must do nothing; the same for its repeats and its release. */
  skips(pressed: number, repeat: number): boolean {
    if (repeat > 0) return true
    if (pressed === this.last) return false
    return this.waiting ? pressed - this.actedAt < WAITED_MOST_MS : pressed < this.shownAt
  }

  /** The press that began at [pressed] does its step now. */
  acts(pressed: number, at: number): void {
    this.last = pressed
    this.actedAt = at
    this.waiting = true
  }

  /** What it did is on the screen. */
  shown(at: number): void {
    this.waiting = false
    this.shownAt = at
  }
}

/** When the button went down: the browser's own time of it, as the key may have waited for its turn. */
function pressedAt(e: KeyEvent): number {
  const stamp = e.native !== null ? e.native.timeStamp : 0
  // Older browsers count from 1970, newer ones from the start of the page, as now() does.
  const at = stamp > 1e12 ? stamp - Date.now() + now() : stamp
  return at > 0 && at <= e.eventTime ? at : e.eventTime
}

const all = new BackGuard()
let frame = 0
/** Of the press that is down: its release has a time of its own. */
let pressed = 0

/** Before any screen gets the key: true for a Back that must do nothing. One for the whole app, as a press can go on into the next screen. */
export function skipsBack(e: KeyEvent): boolean {
  if (e.key !== Key.BACK) return false
  if (e.action === 'down' && e.repeatCount === 0) pressed = pressedAt(e)
  if (all.skips(pressed, e.repeatCount)) return true
  all.acts(pressed, now())
  const mine = ++frame
  // After the next frame, not in it: the frame is where the work is.
  requestAnimationFrame(() => setTimeout(() => {
    if (mine === frame) all.shown(now())
  }, 0))
  return false
}
