import { equalsIgnoreCase, toIntOrNull } from '../../kit/strings'
import type { LiveChannel } from '../LiveChannels'
import { EventState, Sport, type SportEvent } from './Model'

/** Ten minutes on the match is watching it, not passing by. */
const LONG_ENOUGH = 10 * 60_000
/** A break is a quarter of an hour; longer than this and something else is going on. */
const PATIENCE = 45 * 60_000
/** The most that counts between two looks: the TV can have slept. */
const GAP = 2 * 60_000

const between = (from: number, to: number): number => Math.min(Math.max(to - from, 0), GAP)

/**
 * A football match you were watching and left at half time: you are told by itself when it goes on. The one alert
 * that needs no switching on, so it is a narrow one: only after watching for a while, only for that match, only
 * once, and never a goal.
 */
export class SecondHalf {
  private event: SportEvent | null = null
  private channel: LiveChannel | null = null
  private last = 0
  /** How long each match has been watched, also with a look at another channel in between. */
  private readonly watched = new Map<string, number>()
  private readonly gone = new Map<string, { channel: LiveChannel; at: number }>()

  /** Whether there is a match to look at. */
  get waiting(): boolean {
    return this.gone.size > 0
  }

  /** The player shows [e] on [ch]: called about once a minute. */
  watching(e: SportEvent, ch: LiveChannel, now: number): void {
    if (this.event?.id === e.id) this.watched.set(e.id, (this.watched.get(e.id) ?? 0) + between(this.last, now))
    else this.left(now)
    this.event = e
    this.channel = ch
    this.last = now
    this.gone.delete(e.id)
  }

  /** The player went to something else, or closed. Whether there is now a match to wait for. */
  left(now: number): boolean {
    const e = this.event
    const ch = this.channel
    if (e === null) return false
    const long = (this.watched.get(e.id) ?? 0) + between(this.last, now)
    this.watched.set(e.id, long)
    this.event = null
    this.channel = null
    if (ch === null || long < LONG_ENOUGH || !SecondHalf.nearBreak(e)) return false
    this.gone.set(e.id, { channel: ch, at: now })
    return true
  }

  /** The matches of [today] that go on after the break they were left in, each once, with the channel they were watched on. */
  started(today: readonly SportEvent[], now: number): Array<[SportEvent, LiveChannel]> {
    Array.from(this.gone.entries()).forEach(([id, l]) => {
      if (now - l.at > PATIENCE) this.gone.delete(id)
    })
    const out: Array<[SportEvent, LiveChannel]> = []
    for (const e of today) {
      const l = this.gone.get(e.id)
      if (l === undefined) continue
      if (e.state === EventState.LIVE && e.secondHalf && !e.atBreak) out.push([e, l.channel])
      if (e.state === EventState.DONE || e.secondHalf && !e.atBreak) this.gone.delete(e.id)
    }
    return out
  }

  /** Half time, or so close to it that the scoreboard, a minute or two behind, does not say so yet. */
  static nearBreak(e: SportEvent): boolean {
    if (e.sport !== Sport.SOCCER || e.state !== EventState.LIVE) return false
    if (equalsIgnoreCase(e.clock, 'HT')) return true
    const m = /\d+/.exec(e.clock)
    return !e.secondHalf && ((m === null ? null : toIntOrNull(m[0])) ?? 0) >= 43
  }
}
