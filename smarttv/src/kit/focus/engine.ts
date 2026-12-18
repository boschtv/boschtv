/**
 * Where the remote is. The web counterpart of Jetpack Compose's focus system, with the same parts so the
 * Android screens port one to one:
 *
 *   FocusRequester / requestFocus()              → FocusRequester / requestFocus()
 *   Modifier.focusProperties { left = …; enter = { … } }   → focus={{ left: …, enter: () => … }}
 *   FocusRequester.Cancel / FocusRequester.Default         → Cancel / undefined
 *   Modifier.focusGroup()                        → <FocusGroup>
 *   Modifier.onFocusChanged { it.isFocused / it.hasFocus } → focus={{ onFocusChanged }}
 *   onPreviewKeyEvent / onKeyEvent               → focus={{ onPreviewKey, onKey }}
 *
 * Arrow keys nobody handled move the remote with Compose's own search ([search.ts]): first among the
 * siblings of the focused tile inside its group, then group by group outwards.
 *
 * Nothing here touches the browser's own focus: a TV remote must never land on something the app did
 * not choose. The focused element gets a `data-focused` attribute (and every group it is in
 * `data-has-focus`), so the look is plain CSS and a step of the remote re-renders nothing.
 */
import { Key, type KeyEvent } from '../keys'
import { findBestCandidate, type Direction, type Rect } from './search'

/** `FocusRequester.Cancel`: the remote stays where it is. */
export const Cancel = Symbol('Cancel')
export type FocusTarget = FocusRequester | typeof Cancel | null | undefined | void

/** The pressed arrow, or 'enter' when focus is asked for from code. */
export type EnterDirection = Direction | 'enter'

export interface FocusState {
  isFocused: boolean
  hasFocus: boolean
}

export interface FocusProps {
  /** `Modifier.focusRequester(r)`. */
  requester?: FocusRequester | ReadonlyArray<FocusRequester | null | undefined> | null
  /** `focusProperties { left = … }`: where this arrow goes from here, or [Cancel]. */
  left?: FocusTarget
  right?: FocusTarget
  up?: FocusTarget
  down?: FocusTarget
  /** On a group, `focusProperties { enter = { … } }`: where the remote lands when it comes in from outside. */
  enter?: (direction: EnterDirection) => FocusTarget
  /** On a group, `focusProperties { exit = { … } }`: [Cancel] keeps the remote inside. */
  exit?: (direction: EnterDirection) => FocusTarget
  /** `focusProperties { canFocus = false }`. */
  canFocus?: boolean
  onFocusChanged?: (state: FocusState) => void
  /** Sees a key before the focused tile does, from the outermost group inwards. True: handled. */
  onPreviewKey?: (e: KeyEvent) => boolean | void
  /** Sees a key after the focused tile, from the tile outwards. True: handled. */
  onKey?: (e: KeyEvent) => boolean | void
}

/**
 * Holding OK this long is a long press. Android TV fires it on the first key repeat, which comes after
 * its key repeat timeout (400 ms); TVs repeat at different moments, so a timer keeps it the same everywhere.
 */
export const LONG_PRESS_MS = 400

const NO_PROPS: FocusProps = {}

export class FocusRequester {
  /** The tiles or groups this requester is on, in the order they came. */
  readonly nodes: FocusNode[] = []

  requestFocus(direction: EnterDirection = 'enter'): boolean {
    for (const node of this.nodes) {
      if (node.engine.requestFocus(node, direction)) return true
    }
    return false
  }

  /** Whether the remote is on (or inside) what this requester is attached to. */
  get hasFocus(): boolean {
    return this.nodes.some((n) => n.hasFocus)
  }
}

export class FocusNode {
  parent: FocusNode | null = null
  readonly children: FocusNode[] = []
  props: FocusProps = NO_PROPS
  onClick: (() => void) | null = null
  onLongClick: (() => void) | null = null
  element: HTMLElement | null = null
  /** Replaces measuring [element]: for tests, and for the root. */
  measure: (() => Rect | null) | null = null
  isFocused = false
  hasFocus = false
  attached = false
  /** True while this group's own `enter` runs, so a redirect into the group does not ask it again. */
  entering = false
  /** The same for `exit`: Compose does not ask a group's exit again while its own exit redirects the remote. */
  exiting = false
  private readonly listeners = new Set<() => void>()

  constructor(
    readonly engine: FocusEngine,
    readonly isGroup: boolean,
  ) {}

  get canFocus(): boolean {
    return !this.isGroup && this.props.canFocus !== false
  }

  /** Where this is on screen, or null when it is not shown. */
  rect(): Rect | null {
    if (this.measure) return this.measure()
    const el = this.element
    if (!el || !el.isConnected) return null
    const r = el.getBoundingClientRect()
    if (r.width === 0 && r.height === 0) return null
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
  }

  requestFocus(direction: EnterDirection = 'enter'): boolean {
    return this.engine.requestFocus(this, direction)
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  /** Writes the focus state onto the element, for CSS. */
  reflect(): void {
    const el = this.element
    if (!el) return
    if (this.isFocused) el.setAttribute('data-focused', '')
    else el.removeAttribute('data-focused')
    if (this.hasFocus) el.setAttribute('data-has-focus', '')
    else el.removeAttribute('data-has-focus')
  }

  /** @internal */
  setState(isFocused: boolean, hasFocus: boolean): void {
    if (this.isFocused === isFocused && this.hasFocus === hasFocus) return
    this.isFocused = isFocused
    this.hasFocus = hasFocus
    this.reflect()
    this.props.onFocusChanged?.({ isFocused, hasFocus })
    Array.from(this.listeners).forEach((fn) => fn())
  }
}

/** From the root down to [node]. */
function chainOf(node: FocusNode): FocusNode[] {
  const chain: FocusNode[] = []
  for (let n: FocusNode | null = node; n; n = n.parent) chain.push(n)
  return chain.reverse()
}

const DIRECTIONS: Partial<Record<Key, Direction>> = {
  [Key.DPAD_LEFT]: 'left',
  [Key.DPAD_RIGHT]: 'right',
  [Key.DPAD_UP]: 'up',
  [Key.DPAD_DOWN]: 'down',
}

export class FocusEngine {
  readonly root: FocusNode
  /** The focused tile, or null when the remote is nowhere. */
  active: FocusNode | null = null
  /** What Back does when no screen takes it (see back.ts). */
  onBack: () => boolean = () => false
  /**
   * Android's `Activity.dispatchKeyEvent`: the screen in front sees every key first, wherever the remote
   * is, and passes it on with [dispatchKey] (see kit/activity.tsx). Null: keys go straight to [dispatchKey].
   */
  interceptKey: ((e: KeyEvent) => boolean) | null = null
  private readonly moveListeners = new Set<(to: FocusNode | null, from: FocusNode | null) => void>()
  private press: { node: FocusNode; timer: ReturnType<typeof setTimeout> | null; long: boolean } | null = null
  private backDown = false

  constructor() {
    this.root = new FocusNode(this, true)
    this.root.attached = true
    this.root.measure = () =>
      typeof window === 'undefined' ? null : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
  }

  // ---- the tree -------------------------------------------------------------------------------

  attach(node: FocusNode, parent: FocusNode): void {
    node.parent = parent
    if (parent.children.indexOf(node) < 0) parent.children.push(node)
    node.attached = true
  }

  detach(node: FocusNode): void {
    // The focused tile (or the group around it) goes away: the remote is nowhere until a screen asks for it.
    if (this.active && this.contains(node, this.active)) this.setActive(null)
    if (this.press && this.press.node === node) this.cancelPress()
    const parent = node.parent
    if (parent) {
      const i = parent.children.indexOf(node)
      if (i >= 0) parent.children.splice(i, 1)
    }
    node.attached = false
  }

  /** Is [node] the same as or inside [ancestor]? */
  contains(ancestor: FocusNode, node: FocusNode): boolean {
    for (let n: FocusNode | null = node; n; n = n.parent) if (n === ancestor) return true
    return false
  }

  private reachable(node: FocusNode): boolean {
    for (let n: FocusNode | null = node; n; n = n.parent) {
      if (!n.attached) return false
      if (n === this.root) return true
    }
    return false
  }

  /** Tells [fn] every time the remote lands somewhere else (or nowhere). Returns the function that stops it. */
  onMove(fn: (to: FocusNode | null, from: FocusNode | null) => void): () => void {
    this.moveListeners.add(fn)
    return () => {
      this.moveListeners.delete(fn)
    }
  }

  // ---- asking for focus -----------------------------------------------------------------------

  requestFocus(node: FocusNode, direction: EnterDirection = 'enter'): boolean {
    if (!this.reachable(node)) return false
    if (node.canFocus) return this.performRequestFocus(node, direction)
    if (!node.isGroup) return false
    // A group: its own `enter` decides; otherwise the tile nearest the corner the remote comes in at.
    const custom = this.customEnter(node, direction)
    if (custom !== undefined) return custom
    return this.focusEnter(node, direction)
  }

  clearFocus(): void {
    this.setActive(null)
  }

  /** [exact]: the group may still refuse, but not send the remote to another tile (see [performRequestFocus]). */
  private customEnter(group: FocusNode, direction: EnterDirection, exact = false): boolean | undefined {
    const enter = group.props.enter
    if (!enter || group.entering) return undefined
    group.entering = true
    try {
      const target = enter(direction)
      if (target === Cancel) return false
      if (!exact && target instanceof FocusRequester) return target.requestFocus(direction)
      return undefined
    } finally {
      group.entering = false
    }
  }

  /**
   * [exact] is the pointer's way: it names the very tile, so a group that would send the remote to the
   * tile it was on before (a row, coming in from above) does not get to. A group that holds the remote
   * in (an open panel) or keeps it out still does.
   */
  private performRequestFocus(target: FocusNode, direction: EnterDirection, exact = false): boolean {
    const from = this.active
    if (from === target) return true
    const fromChain = from ? chainOf(from) : []
    const toChain = chainOf(target)
    let common = 0
    while (common < fromChain.length && common < toChain.length && fromChain[common] === toChain[common]) common++
    // The groups the remote leaves, innermost first: each may hold it back or send it elsewhere.
    for (let i = fromChain.length - 1; i >= common; i--) {
      const group = fromChain[i]
      if (!group.isGroup || !group.props.exit || group.exiting) continue
      group.exiting = true
      try {
        const t = group.props.exit(direction)
        if (t === Cancel) return false
        if (!exact && t instanceof FocusRequester) return t.requestFocus(direction)
      } finally {
        group.exiting = false
      }
    }
    // The groups it comes into, outermost first: each may refuse it or say where it lands.
    for (let i = common; i < toChain.length - 1; i++) {
      const custom = this.customEnter(toChain[i], direction, exact)
      if (custom !== undefined) return custom
    }
    this.setActive(target)
    return true
  }

  /** Into [group] from outside: its only tile, or the one nearest the corner the remote comes in at. */
  private focusEnter(group: FocusNode, direction: EnterDirection): boolean {
    const leaves: FocusNode[] = []
    this.collectAccessible(group, leaves)
    if (leaves.length === 0) return false
    if (leaves.length === 1) return this.performRequestFocus(leaves[0], direction)
    const d: Direction = direction === 'enter' ? 'right' : direction
    const r = group.rect() ?? bounding(leaves)
    if (!r) return false
    const start: Rect =
      d === 'right' || d === 'down'
        ? { left: r.left, top: r.top, right: r.left, bottom: r.top }
        : { left: r.right, top: r.bottom, right: r.right, bottom: r.bottom }
    const best = findBestCandidate(leaves, (n) => n.rect(), start, d)
    return best ? this.performRequestFocus(best, direction) : false
  }

  private collectAccessible(node: FocusNode, out: FocusNode[]): void {
    for (const child of node.children) {
      if (!child.attached) continue
      if (child.canFocus) {
        if (child.rect()) out.push(child)
      } else if (child.isGroup) this.collectAccessible(child, out)
    }
  }

  // ---- arrows ---------------------------------------------------------------------------------

  /** Moves the remote one step. Returns whether it landed somewhere else. */
  moveFocus(direction: Direction): boolean {
    const active = this.active
    if (!active || !this.reachable(active)) return this.requestFocus(this.root, direction)
    const custom = active.props[direction]
    if (custom === Cancel) return false
    if (custom instanceof FocusRequester) return custom.requestFocus(direction)
    const from = active.rect()
    if (!from) return this.requestFocus(this.root, direction)
    return this.search(this.root, from, direction)
  }

  /** [node] has the remote somewhere inside it: look among the focused tile's siblings first, then wider. */
  private search(node: FocusNode, from: Rect, d: Direction): boolean {
    const child = node.children.find((c) => c.hasFocus)
    if (!child) return false
    if (child.isGroup && this.search(child, from, d)) return true
    return this.searchChildren(node, from, d)
  }

  private searchChildren(parent: FocusNode, from: Rect, d: Direction): boolean {
    let children = parent.children.filter((c) => c.attached)
    while (children.length > 0) {
      const next = findBestCandidate(children, (c) => c.rect(), from, d)
      if (!next) return false
      if (next.canFocus) return next !== this.active && this.performRequestFocus(next, d)
      // A group (or a tile that cannot take focus): look inside it, and when nothing there will do, at the rest.
      if (this.searchChildren(next, from, d)) return true
      children = children.filter((c) => c !== next)
    }
    return false
  }

  private setActive(next: FocusNode | null): void {
    const prev = this.active
    if (prev === next) return
    const prevChain = prev ? chainOf(prev) : []
    const nextChain = next ? chainOf(next) : []
    const inNext = new Set(nextChain)
    this.active = next
    for (let i = prevChain.length - 1; i >= 0; i--) {
      const n = prevChain[i]
      if (!inNext.has(n)) n.setState(false, false)
      else if (n === prev) n.setState(false, true)
    }
    for (const n of nextChain) n.setState(n === next, true)
    Array.from(this.moveListeners).forEach((fn) => fn(next, prev))
  }

  // ---- keys -----------------------------------------------------------------------------------

  /**
   * A key from the remote: first the preview handlers from the outside in, then the handlers from the
   * focused tile outwards, then what a key does by itself: arrows move, OK clicks, Back goes back.
   * Returns whether anything took it.
   */
  /** Where a key from the remote comes in: the screen in front first, then [dispatchKey]. */
  handleKey(e: KeyEvent): boolean {
    if (e.action === 'down') this.pointerRests()
    return this.interceptKey ? this.interceptKey(e) : this.dispatchKey(e)
  }

  dispatchKey(e: KeyEvent): boolean {
    const chain = this.active && this.reachable(this.active) ? chainOf(this.active) : [this.root]
    for (const n of chain) {
      if (n.props.onPreviewKey && n.props.onPreviewKey(e) === true) return true
    }
    for (let i = chain.length - 1; i >= 0; i--) {
      const n = chain[i]
      if (n.props.onKey && n.props.onKey(e) === true) return true
    }
    return this.defaultKey(e)
  }

  private defaultKey(e: KeyEvent): boolean {
    const direction = DIRECTIONS[e.key]
    if (e.action === 'down') {
      if (direction) {
        this.moveFocus(direction)
        return true
      }
      if (e.key === Key.DPAD_CENTER) {
        if (e.repeatCount === 0) this.pressStart()
        return true
      }
      if (e.key === Key.BACK) {
        if (e.repeatCount === 0) this.backDown = true
        return true
      }
      return false
    }
    if (direction) return true
    if (e.key === Key.DPAD_CENTER) return this.pressEnd()
    if (e.key === Key.BACK) {
      // Like Android: Back acts when the button is let go, once, however long it was held.
      if (!this.backDown) return false
      this.backDown = false
      return this.onBack()
    }
    return false
  }

  private pressStart(): void {
    this.cancelPress()
    const node = this.active
    if (!node) return
    const press: NonNullable<FocusEngine['press']> = { node, timer: null, long: false }
    if (node.onLongClick) {
      press.timer = setTimeout(() => {
        press.timer = null
        if (this.press !== press || this.active !== node || !node.onLongClick) return
        press.long = true
        node.onLongClick()
      }, LONG_PRESS_MS)
    }
    this.press = press
  }

  private pressEnd(): boolean {
    const press = this.press
    this.press = null
    if (!press) return false
    if (press.timer) clearTimeout(press.timer)
    // A long press already did its thing; letting go is not also a click.
    if (press.long) return true
    if (this.active === press.node && this.reachable(press.node)) press.node.onClick?.()
    return true
  }

  private cancelPress(): void {
    if (this.press?.timer) clearTimeout(this.press.timer)
    this.press = null
  }

  /** The keys went elsewhere (another app in front, the TV's keyboard): forget half-finished presses. */
  resetKeys(): void {
    this.cancelPress()
    this.backDown = false
  }

  // ---- pointer (LG's pointer remote, a mouse, a trackpad) ---------------------------------------

  /**
   * True while a move that the pointer caused is being announced ([onMove]). A list leaves its scroll
   * alone then. If it slid the tile to its usual place, another tile would come to lie under the
   * resting pointer, take focus and slide too, and the row would run off by itself.
   */
  byPointer = false
  /** Where the pointer last was, over anything. Not known until it first moves. */
  private pointerX = NaN
  private pointerY = NaN
  /** Where the pointer lay when the remote's buttons were last used. */
  private restX = NaN
  private restY = NaN
  /**
   * The remote's buttons are in use and the pointer lies where it was left. It counts again only after
   * it has really been moved away from that spot ([POINTER_WAKE_PX]): a hand that trembles on a mouse,
   * or a page that slides under a pointer that lies still, must not take the selection away from the
   * buttons. A TV does the same with its pointer remote: it puts the pointer away at a button press.
   * It starts asleep, because a browser also reports a pointer that only happens to lie over the page.
   */
  private asleep = true
  /** Told when the pointer falls asleep (false) and wakes (true): the page hides its arrow meanwhile. */
  onPointerAwake: ((awake: boolean) => void) | null = null

  get pointerAwake(): boolean {
    return !this.asleep
  }

  /** Back to how an app starts: asleep, lying nobody knows where. For tests. */
  resetPointer(): void {
    this.pointerX = this.pointerY = this.restX = this.restY = NaN
    this.asleep = true
    this.byPointer = false
  }

  /** A button of the remote was pressed: the pointer rests from now, where it lies. */
  private pointerRests(): void {
    this.restX = this.pointerX
    this.restY = this.pointerY
    if (this.asleep) return
    this.asleep = true
    this.onPointerAwake?.(false)
  }

  private pointerWakes(): void {
    if (!this.asleep) return
    this.asleep = false
    this.onPointerAwake?.(true)
  }

  /**
   * The pointer is reported at this place on the screen. Says whether that is a movement that counts:
   * not when it lies where it lay (a browser reports a resting pointer again whenever what is under it
   * changes: a row that slides, a page that opens), and not while it sleeps.
   */
  private pointerTo(x: number, y: number): boolean {
    if (x === this.pointerX && y === this.pointerY) return false
    this.pointerX = x
    this.pointerY = y
    if (!this.asleep) return true
    if (this.restX !== this.restX) {
      // First seen while asleep: this is where it lies.
      this.restX = x
      this.restY = y
      return false
    }
    const dx = x - this.restX
    const dy = y - this.restY
    if (dx * dx + dy * dy < POINTER_WAKE_PX * POINTER_WAKE_PX) return false
    this.pointerWakes()
    return true
  }

  /** Every movement of the pointer, also over nothing that takes focus (the root reports them all). */
  pointerMoved(x: number, y: number): void {
    this.pointerTo(x, y)
  }

  /** The pointer is over [node], at this place on the screen. Counts only as [pointerTo] says. */
  pointerAt(node: FocusNode, x: number, y: number): void {
    if (this.pointerTo(x, y)) this.pointerEnter(node)
  }

  /** The pointer came over [node]: it takes focus when the screen it is on is the one in front. */
  pointerEnter(node: FocusNode): void {
    if (!node.canFocus || !this.reachable(node)) return
    this.byPointer = true
    try {
      this.performRequestFocus(node, 'enter', true)
    } finally {
      this.byPointer = false
    }
  }

  /**
   * A click on [node]. While the pointer sleeps its arrow is put away and the page may have moved under
   * it, so the first click only brings it back and selects what it is over; the next one clicks.
   */
  pointerClick(node: FocusNode): void {
    const slept = this.asleep
    this.pointerWakes()
    if (this.active !== node) this.pointerEnter(node)
    if (!slept && this.active === node) node.onClick?.()
  }
}

/** How far the pointer has to be moved (screen pixels) before it counts again after the remote was used. */
export const POINTER_WAKE_PX = 12

function bounding(nodes: FocusNode[]): Rect | null {
  let out: Rect | null = null
  for (const n of nodes) {
    const r = n.rect()
    if (!r) continue
    out = out
      ? { left: Math.min(out.left, r.left), top: Math.min(out.top, r.top), right: Math.max(out.right, r.right), bottom: Math.max(out.bottom, r.bottom) }
      : r
  }
  return out
}

/** The one focus engine of the app (Compose's LocalFocusManager). */
export const focusEngine = new FocusEngine()
