/**
 * The time things are done at, as every device of a household counts it. A TV with a wrong clock would otherwise
 * win (or lose) every time two devices compare who was last. The sync server tells what time it is
 * (data/household); without syncing this is simply the device's own clock.
 */
const SMALL = 2 * 60_000

/** How long the app has been open: goes on evenly when the clock is set, but may stand still while the TV sleeps. */
const running = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now())

let wrong: { offset: number; device: number; running: number } | null = null

export const Clock = {
  now(): number {
    return Date.now() + Clock.offset
  },

  /** What is added to the device's clock; 0 when that is right. */
  get offset(): number {
    if (wrong === null) return 0
    // Many TVs start in 1970 and get the time from the internet a little later: then theirs is the right one.
    const jumped = Date.now() - wrong.device - (running() - wrong.running)
    return Math.abs(jumped - wrong.offset) < SMALL ? 0 : wrong.offset
  },

  /** For a change of something that was last changed at [before]: never earlier than that, whatever the clock says. */
  after(before: number | null | undefined): number {
    return Math.max(Clock.now(), (before ?? 0) + 1)
  },

  /** The server says it is [serverNow]. A small difference is left alone: it is as likely the network's. */
  heard(serverNow: number): void {
    const device = Date.now()
    const offset = serverNow - device
    wrong = Math.abs(offset) < SMALL ? null : { offset, device, running: running() }
  },

  /** Back to the device's own clock. */
  reset(): void {
    wrong = null
  },
}
