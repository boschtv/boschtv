import { MutableStateFlow } from '../kit/flow'
import type { Given, Other, Room, Seat } from '../data/household/Room'
import type { PlaybackState } from './engine/Engine'

/** The question in front of the stopped picture, or what became of it. */
export interface ElsewhereWindow {
  /** 'ask': [name] is watching; here instead? 'gone': [name] watches on. */
  kind: 'ask' | 'gone'
  name: string
  /** Yes was pressed: the other device is being asked. */
  busy: boolean
}

export interface ElsewherePlayer {
  /** Only a silent picture (the Live TV page, a preview on Home): never a question about it, and it gives way to one who watches. */
  quiet(): boolean
  /** Closes the stream. What was on and where, or null when nothing was. */
  stop(): Given | null
  /** Opens it again. [given]: where the other device was; [back]: this one had given its stream away. */
  go(given: Given | null, back: boolean): void
}

/**
 * Loading this long while another device watches: the provider may be giving no second stream. Or it is only slow,
 * so loading goes on behind the question, and the question goes when the picture comes.
 */
const LOADING_MS = 12_000
/** The same once the provider has refused before. */
const LOADING_KNOWN_MS = 4_000
/**
 * Refused this often in a row (a second or so) while another device watches: asked without waiting for the last
 * try. Not at once: after a jump a provider can still count the connection that was just closed.
 */
const FAILURES = 3
/** Two devices that take the stream from each other: neither fails for long, both keep stopping. */
const STALLS = 3
const STALLS_MS = 45_000

/**
 * One stream, several devices. As long as the provider gives every device its stream nothing happens here. When
 * this one does not get it, or loses it, while another device of the household watches, the viewer is asked
 * whether to watch here instead; the other one then stops, and this one goes on where that was.
 */
export class Elsewhere {
  readonly shown = new MutableStateFlow<ElsewhereWindow | null>(null)
  /** The silent picture made way for another device. */
  yielded = false

  private static refused = false
  private seat: Seat | null = null
  private state: PlaybackState = 'idle'
  private timer: ReturnType<typeof setTimeout> | null = null
  private stalls: number[] = []
  private failures = 0
  private checking: Promise<boolean> | null = null
  private left = true

  constructor(private readonly room: Room, private readonly player: ElsewherePlayer) {
    this.enter()
  }

  /** The player is on screen (again). The question it was left with is still there: nothing starts by itself. */
  enter(): void {
    if (!this.left) return
    this.left = false
    this.seat = this.room.enter((by) => this.give(by))
  }

  /** Somebody watches, and the provider turned out to give no second stream: no silent picture now. */
  static full(room: Room | undefined): boolean {
    return Elsewhere.refused && room !== undefined && room.taken
  }

  /** For tests. */
  static forget(): void {
    Elsewhere.refused = false
  }

  /** Every change of the player's state comes by here. */
  playback(state: PlaybackState): void {
    this.state = state
    if (state === 'ready') {
      this.yielded = false
      this.shown.value = null // it was only slow (or "play" was said to the TV)
      this.seen()
    } else if (state !== 'buffering') this.seat?.uses('nothing')
    if (state !== 'buffering') {
      this.calm()
      this.failures = 0
    } else if (this.timer === null && this.room.possible && this.shown.value === null) {
      this.timer = setTimeout(() => {
        this.timer = null
        if (this.state === 'buffering') void this.refusal(true)
      }, Elsewhere.refused ? LOADING_KNOWN_MS : LOADING_MS)
    }
  }

  /** From the small picture to the full screen, or back. */
  seen(): void {
    if (this.state === 'ready') this.seat?.uses(this.player.quiet() ? 'quietly' : 'watching')
  }

  /** The provider did not give the stream, and the player tries again by itself: that goes on behind the question. */
  loadFailed(): void {
    if (++this.failures >= FAILURES && this.state === 'buffering') void this.refusal(true)
  }

  /** The picture stopped to load in the middle of playing (not after a jump). */
  stalled(): void {
    const now = Date.now()
    this.stalls = this.stalls.filter((at) => now - at < STALLS_MS).concat(now)
    if (this.stalls.length >= STALLS && this.room.taken) {
      this.stalls = []
      void this.refusal()
    }
  }

  /**
   * The stream does not come. True when that is because another device has it: the picture is stopped and the
   * question is up. False: nothing to do with others (or they made way), so try again as always.
   * [slow]: nothing was refused, it only takes long.
   */
  refusal(slow = false): Promise<boolean> {
    if (this.left) return Promise.resolve(false)
    if (this.shown.value !== null || this.yielded) {
      if (!slow) Elsewhere.refused = true
      return Promise.resolve(true)
    }
    if (!this.room.possible) return Promise.resolve(false)
    if (this.checking === null) {
      this.checking = this.check(slow).then((it) => {
        this.checking = null
        return it
      }, () => {
        this.checking = null
        return false
      })
    }
    return this.checking
  }

  private async check(slow: boolean): Promise<boolean> {
    const others = await this.room.inTheWay()
    const watching = others.filter((it) => !it.quiet)
    if (others.length === 0 || this.left || this.state === 'ready') return false
    if (this.player.quiet()) {
      if (watching.length === 0 || (slow && !Elsewhere.refused)) return false
      this.yield()
      return true
    }
    if (watching.length === 0) {
      await this.room.take(others)
      return false
    }
    this.shown.value = { kind: 'ask', name: watching[0]!.name, busy: false }
    if (!slow) {
      Elsewhere.refused = true
      this.halt()
    }
    return true
  }

  /** Before the silent picture opens a stream: not while somebody watches and the provider allows only one. */
  makesWay(): boolean {
    if (this.yielded) return true
    if (!Elsewhere.full(this.room) || !this.player.quiet()) return false
    this.yield()
    return true
  }

  /** The silent picture gave way before; now somebody wants to watch it. */
  wanted(): boolean {
    if (!this.yielded) return false
    this.yielded = false
    this.player.go(null, false)
    return true
  }

  /** Yes. */
  async here(): Promise<void> {
    const w = this.shown.value
    if (w === null || w.busy) return
    if (this.state === 'buffering') this.halt()
    this.shown.value = { ...w, busy: true }
    let given: Given | null = null
    try {
      const others = await this.room.inTheWay()
      if (others.length > 0) given = await this.room.take(others)
    } catch {
      // Then it is tried without them.
    }
    if (this.shown.value === null) return
    if (this.left) {
      this.shown.value = w
      return
    }
    this.shown.value = null
    this.stalls = []
    this.player.go(given, w.kind === 'gone')
  }

  /** Something else was chosen meanwhile. */
  dismiss(): void {
    this.shown.value = null
    this.yielded = false
  }

  /** Not here: the question goes, and the picture stays away until somebody wants to watch it. */
  notHere(): void {
    if (this.shown.value === null) return
    this.shown.value = null
    this.yielded = true
  }

  /** The player left the screen: the stream is free. */
  leave(): void {
    if (this.left) return
    this.left = true
    this.calm()
    this.seat?.leave()
    this.seat = null
  }

  private give(by: string): Given | null {
    if (this.left) return null
    Elsewhere.refused = true
    if (this.player.quiet()) {
      this.yield()
      return null
    }
    // Before the stream stops: the screen then knows why.
    this.shown.value = { kind: 'gone', name: by, busy: false }
    return this.halt()
  }

  private yield(): void {
    this.yielded = true
    this.halt()
  }

  private halt(): Given | null {
    this.calm()
    const at = this.player.stop()
    this.seat?.uses('nothing')
    return at
  }

  private calm(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }
}
