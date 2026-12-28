/**
 * Remote keys, named after Android's KeyEvent.KEYCODE_* so key handling ports one to one:
 * `KeyEvent.KEYCODE_DPAD_LEFT` becomes `Key.DPAD_LEFT`, `e.action == ACTION_DOWN` becomes
 * `e.action === 'down'`, `e.repeatCount` stays `e.repeatCount`.
 *
 * Every TV sends its own numbers; each platform shell gives its map ([setKeyMap]) and the rest of the
 * app only ever sees [Key].
 */
export enum Key {
  UNKNOWN = 'UNKNOWN',
  DPAD_LEFT = 'DPAD_LEFT',
  DPAD_RIGHT = 'DPAD_RIGHT',
  DPAD_UP = 'DPAD_UP',
  DPAD_DOWN = 'DPAD_DOWN',
  /** OK. Enter and the numeric-pad Enter arrive as this too. */
  DPAD_CENTER = 'DPAD_CENTER',
  BACK = 'BACK',
  /** The Exit key some remotes have: leaves the app. */
  EXIT = 'EXIT',
  MEDIA_PLAY_PAUSE = 'MEDIA_PLAY_PAUSE',
  MEDIA_PLAY = 'MEDIA_PLAY',
  MEDIA_PAUSE = 'MEDIA_PAUSE',
  MEDIA_STOP = 'MEDIA_STOP',
  MEDIA_FAST_FORWARD = 'MEDIA_FAST_FORWARD',
  MEDIA_REWIND = 'MEDIA_REWIND',
  MEDIA_NEXT = 'MEDIA_NEXT',
  MEDIA_PREVIOUS = 'MEDIA_PREVIOUS',
  CHANNEL_UP = 'CHANNEL_UP',
  CHANNEL_DOWN = 'CHANNEL_DOWN',
  /** Android's KEYCODE_LAST_CHANNEL: back to the channel before. */
  LAST_CHANNEL = 'LAST_CHANNEL',
  INFO = 'INFO',
  GUIDE = 'GUIDE',
  MENU = 'MENU',
  CAPTIONS = 'CAPTIONS',
  MEDIA_AUDIO_TRACK = 'MEDIA_AUDIO_TRACK',
  SEARCH = 'SEARCH',
  PROG_RED = 'PROG_RED',
  PROG_GREEN = 'PROG_GREEN',
  PROG_YELLOW = 'PROG_YELLOW',
  PROG_BLUE = 'PROG_BLUE',
  NUM_0 = '0',
  NUM_1 = '1',
  NUM_2 = '2',
  NUM_3 = '3',
  NUM_4 = '4',
  NUM_5 = '5',
  NUM_6 = '6',
  NUM_7 = '7',
  NUM_8 = '8',
  NUM_9 = '9',
}

export const OK_KEYS: ReadonlySet<Key> = new Set([Key.DPAD_CENTER])
export const ARROW_KEYS: ReadonlySet<Key> = new Set([Key.DPAD_LEFT, Key.DPAD_RIGHT, Key.DPAD_UP, Key.DPAD_DOWN])

/** The digit of a number key, or null. */
export function digitOf(key: Key): number | null {
  return key.length === 1 && key >= '0' && key <= '9' ? Number(key) : null
}

export interface KeyEvent {
  key: Key
  action: 'down' | 'up'
  /** 0 on the press itself, 1, 2, … while the button is held (Android's repeatCount). */
  repeatCount: number
  /** Milliseconds, monotonic (Android's eventTime). */
  eventTime: number
  /** The number the TV sent. */
  keyCode: number
  native: KeyboardEvent | null
}

/** What a desktop keyboard and every TV agree on. Platform maps are laid over this. */
const BASE: Record<number, Key> = {
  37: Key.DPAD_LEFT,
  38: Key.DPAD_UP,
  39: Key.DPAD_RIGHT,
  40: Key.DPAD_DOWN,
  13: Key.DPAD_CENTER,
  // Number row and numeric pad.
  48: Key.NUM_0, 49: Key.NUM_1, 50: Key.NUM_2, 51: Key.NUM_3, 52: Key.NUM_4,
  53: Key.NUM_5, 54: Key.NUM_6, 55: Key.NUM_7, 56: Key.NUM_8, 57: Key.NUM_9,
  96: Key.NUM_0, 97: Key.NUM_1, 98: Key.NUM_2, 99: Key.NUM_3, 100: Key.NUM_4,
  101: Key.NUM_5, 102: Key.NUM_6, 103: Key.NUM_7, 104: Key.NUM_8, 105: Key.NUM_9,
  // Media keys as browsers and most TVs number them.
  179: Key.MEDIA_PLAY_PAUSE,
  415: Key.MEDIA_PLAY,
  19: Key.MEDIA_PAUSE,
  413: Key.MEDIA_STOP,
  417: Key.MEDIA_FAST_FORWARD,
  412: Key.MEDIA_REWIND,
  // Next and previous track (a keyboard's media keys, a remote that sends the browser's own codes): the guide's day jump.
  176: Key.MEDIA_NEXT,
  177: Key.MEDIA_PREVIOUS,
  403: Key.PROG_RED,
  404: Key.PROG_GREEN,
  405: Key.PROG_YELLOW,
  406: Key.PROG_BLUE,
}

/**
 * A desktop keyboard as a remote, for development in a browser: Esc and Backspace are Back, Space is
 * play/pause, PageUp/PageDown are channel up/down, and a few letters stand in for remote-only buttons.
 */
export const DESKTOP_KEYS: Record<number, Key> = {
  27: Key.BACK,
  8: Key.BACK,
  32: Key.MEDIA_PLAY_PAUSE,
  33: Key.CHANNEL_UP,
  34: Key.CHANNEL_DOWN,
  73: Key.INFO, // i
  71: Key.GUIDE, // g
  77: Key.MENU, // m
  70: Key.MEDIA_FAST_FORWARD, // f
  82: Key.MEDIA_REWIND, // r
  83: Key.MEDIA_STOP, // s
}

let map: Record<number, Key> = { ...BASE, ...DESKTOP_KEYS }

/** Called once by the platform shell with the TV's own key numbers (see platforms/<name>/keys.json). */
export function setKeyMap(platform: Record<number, Key>): void {
  map = { ...BASE, ...platform }
}

export function keyOf(keyCode: number): Key {
  return map[keyCode] ?? Key.UNKNOWN
}

/**
 * Turns the browser's keydown/keyup into [KeyEvent]s with a repeat count. Browsers and TVs differ in
 * whether a held button sets `repeat`; counting keydowns without a keyup in between works everywhere.
 */
export class KeyTracker {
  private held = new Map<number, number>()

  down(e: KeyboardEvent): KeyEvent {
    const code = e.keyCode || e.which || 0
    const count = this.held.has(code) ? this.held.get(code)! + 1 : 0
    this.held.set(code, count)
    return { key: keyOf(code), action: 'down', repeatCount: count, eventTime: now(), keyCode: code, native: e }
  }

  up(e: KeyboardEvent): KeyEvent {
    const code = e.keyCode || e.which || 0
    this.held.delete(code)
    return { key: keyOf(code), action: 'up', repeatCount: 0, eventTime: now(), keyCode: code, native: e }
  }

  /** The window lost the keys (another app came in front): nothing is held any more. */
  reset(): void {
    this.held.clear()
  }
}

/** Monotonic milliseconds (Android's SystemClock.uptimeMillis). */
export function now(): number {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
}

let usedAt = -Infinity

/** A button of the remote went down. */
export function remoteUsed(): void {
  usedAt = now()
}

/** Whether a button was pressed less than [ms] ago: work nobody waits for then keeps out of the way. */
export function remoteBusy(ms = 1500): boolean {
  return now() - usedAt < ms
}
