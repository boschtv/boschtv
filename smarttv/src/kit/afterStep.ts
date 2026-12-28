/**
 * Work a step of the remote brings along that may wait until the step itself is on screen.
 *
 * A TV's processor needs a good part of a tenth of a second to draw a page again or build a row of tiles.
 * Done while the key is handled, all of that comes before the first frame of the slide, and the button feels
 * late. So a step only moves the remote and starts the slide (which the graphics chip then runs by itself),
 * and hands the rest to [afterStep]: it runs right after the next frame.
 *
 * The next key never finds it undone: [finishStep] runs what still waits before a key is handled.
 */
import { flushSync } from 'react-dom'

const waiting = new Map<unknown, () => void>()
let turn = 0
/** How long a frame may take to come: a page that is not shown gets none. */
const NO_FRAME_MS = 100

/** Runs [job] after the next frame. A later job for the same [owner] takes the place of the one that waits. */
export function afterStep(owner: unknown, job: () => void): void {
  // At the end again, so that jobs run in the order they were last asked for.
  waiting.delete(owner)
  waiting.set(owner, job)
  if (waiting.size > 1) return
  const mine = ++turn
  const run = () => {
    if (mine === turn) finishStep()
  }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(run, 0))
  setTimeout(run, NO_FRAME_MS)
}

/** [owner] is gone, or did it itself: nothing left to do for it. */
export function dropStep(owner: unknown): void {
  waiting.delete(owner)
}

/** Does now what still waits, drawing included. */
export function finishStep(): void {
  if (waiting.size === 0) return
  turn++
  const jobs = Array.from(waiting.values())
  waiting.clear()
  flushSync(() => {
    jobs.forEach((job) => {
      try {
        job()
      } catch (e) {
        // One that fails does not keep the others from running, nor the key from being handled.
        setTimeout(() => {
          throw e
        }, 0)
      }
    })
  })
}
