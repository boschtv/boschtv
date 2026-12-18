import { sortedWith, thenByDescending, compareBy } from '../kit/collections'
import { f32 } from './Kt'

/** Frame rates of video, and which screen refresh rate shows each of them without judder. */
const STANDARD = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60].map(f32)

// Kotlin's Float has 32 bits. Every step that Kotlin does in Float is rounded to a Float here, so that the
// close calls (23.98 against 23.976) fall the same way.
const SNAP_LIMIT = f32(0.004)
const FIT_LIMIT = f32(0.002)

export const FrameRates = {
  /** The standard rate [fps] is meant to be (23.98 measured -> 23.976), or null when it is none of them. */
  snap(fps: number): number | null {
    const x = f32(fps)
    let best: number | null = null
    let bestDistance = 0
    for (const rate of STANDARD) {
      const distance = Math.abs(f32(rate - x))
      if (best === null || distance < bestDistance) { best = rate; bestDistance = distance }
    }
    if (best === null) return null
    return f32(Math.abs(f32(best - x)) / best) < SNAP_LIMIT ? best : null
  },

  /**
   * The refresh rate out of [available] that shows [fps] evenly: the rate itself or a whole multiple
   * (25 on 50 Hz). Null when none does, or when [current] already does: then nothing has to change.
   */
  refreshFor(fps: number, current: number, available: readonly number[]): number | null {
    const f = f32(fps)
    if (f <= 0) return null
    const error = (rate: number): number => {
      const r = f32(rate)
      const times = Math.round(f32(r / f))
      return times < 1 ? 1 : f32(Math.abs(f32(f32(r / f) - times)) / times)
    }
    if (error(f32(current)) < FIT_LIMIT) return null
    // The closest fit; between equals the higher rate, which keeps the menus over the picture smooth.
    const fitting = available.map(f32).filter((it) => error(it) < FIT_LIMIT)
    const sorted = sortedWith(fitting, thenByDescending(compareBy<number>((it) => error(it)), (it) => it))
    return sorted.length > 0 ? (sorted[0] as number) : null
  },
}

/**
 * Works out a stream's frame rate from the times of its pictures, for streams that do not say (live TV).
 * Feed it every picture's time; it answers once, when two dozen in a row were evenly spaced.
 */
export class FrameRateMeter {
  private last = -1
  private sum = 0
  private count = 0
  private done = false

  reset(): void {
    this.last = -1
    this.sum = 0
    this.count = 0
    this.done = false
  }

  add(timeUs: number): number | null {
    if (this.done) return null
    const d = timeUs - this.last
    const first = this.last < 0
    this.last = timeUs
    if (first) return null
    // A jump (seek, another channel) or pictures arriving out of step: start counting again.
    const mean = this.count > 0 ? Math.trunc(this.sum / this.count) : d
    if (d <= 0 || d > 200000 || Math.abs(d - mean) > Math.trunc(mean / 4)) {
      this.sum = 0
      this.count = 0
      return null
    }
    this.sum += d
    this.count++
    if (this.count < 24) return null
    const fps = FrameRates.snap(f32(f32(1000000 * this.count) / f32(this.sum)))
    if (fps === null) {
      this.sum = 0
      this.count = 0
      return null
    }
    this.done = true
    return fps
  }
}
