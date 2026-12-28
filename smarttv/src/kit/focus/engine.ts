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
import { finishStep } from '../afterStep'
import { Key, remoteUsed, type KeyEvent } from '../keys'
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
  /**
   * An Android window of its own (an activity, see kit/activity.tsx). When the tile that has the remote goes
   * away, Android hands the remote back inside the same window ([FocusEngine.settle]).
   */
  window = false
  /**
   * On a lazy list: is [child] (a tile or group right under this node) in an item the list has laid out, that
   * is in sight or holding the remote? The items a list keeps ready just outside the screen are built but not
   * laid out, and Compose does not look at those when it has to pick a tile by itself
   * (FocusTargetNode.isEligibleForFocusSearch); a FocusRequester on one of them still reaches it.
   */
  laidOut: ((child: FocusNode) => boolean) | null = null
  /**
   * Only listens to keys (`Modifier.onPreviewKeyEvent` on a Box that is no focus group): the arrows look at what
   * is inside as if this were not there. As a group of its own a page that fills the screen starts above the
   * menu bar, so Down from the bar would never find it.
   */
  through = false
  /** When this node came into the tree, counted by the engine: see [FocusEngine.settle]. */
  since = 0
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

/** What an arrow chooses between inside [parent]; see [FocusNode.through]. */
function lookedAt(parent: FocusNode): FocusNode[] {
  const out: FocusNode[] = []
  for (const c of parent.children) {
    if (!c.attached) continue
    if (c.through) out.push(...lookedAt(c))
    else out.push(c)
  }
  return out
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
  /** The window whose focused tile went away and has not been given the remote back yet (see [settle]). */
  private orphanIn: FocusNode | null = null
  /** Counts the nodes that came into the tree; [orphanAt] is the count when the focused tile went. */
  private tick = 0
  private orphanAt = 0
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
    if (!node.attached) node.since = ++this.tick
    node.attached = true
  }

  detach(node: FocusNode): void {
    // The focused tile (or the group around it) goes away: the remote is nowhere, until [settle] hands it
    // back the way Android does, or a screen asks for it first.
    if (this.active && this.contains(node, this.active)) {
      let window: FocusNode = this.root
      for (let n = node.parent; n; n = n.parent) {
        if (n.window) {
          window = n
          break
        }
      }
      this.setActive(null)
      this.orphanIn = window
      this.orphanAt = this.tick
    }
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
    // A group cannot take the remote itself: the request goes to the tile nearest the corner the remote
    // comes in at (FocusTargetNode.requestFocus, findChildCorrespondingToFocusEnter). On its way in, the
    // groups around that tile have their say (`enter`), this group too, but only those the remote is not
    // inside yet. So asking a group that already holds the remote does not run its `enter` again: it picks
    // the tile at its corner, which on a page that keeps the focused row and tile in one place is the
    // tile that has the remote already.
    return this.focusEnter(node, direction)
  }

  clearFocus(): void {
    this.orphanIn = null
    this.setActive(null)
  }

  /**
   * What Android does by itself when the tile that has the remote leaves the screen (a panel closes, a row is
   * taken away) and no screen has asked for the remote: it hands it back at once. Compose clears the focus
   * (FocusTargetNode.onDetach), the view then loses it too, and Android asks the view to take it again
   * (View.clearFocus, `rootViewRequestFocus`): downwards, from the top left corner, among everything in that
   * window that can take the remote, with every group's `enter` having its say on the way in
   * (AndroidComposeView.requestFocus, `findChildCorrespondingToFocusEnter`).
   *
   * Called when the drawing that removed the tile is complete (kit/focus/react.tsx) and before a key is
   * handled. Does nothing when the remote is somewhere already.
   *
   * What came on screen in that same drawing does not count (unless it is the only tile there is): Android
   * looks while the new things are composed but not laid out yet, and it only compares tiles that are laid
   * out. So when a menu closes and a page opens in one go, the remote first goes back to the screen
   * underneath, and the page then asks for it itself. Seen on the emulator: the Live TV page stands at
   * its first row under a programme page that was opened from a tile's menu.
   */
  settle(): void {
    const window = this.orphanIn
    if (!window) return
    this.orphanIn = null
    if (this.active || !this.reachable(window)) return
    this.focusEnter(window, 'down', this.orphanAt)
  }

  /** The same for a window that comes back in front while the tile it kept the remote on is gone. */
  handBack(window: FocusNode): void {
    if (this.active || !this.reachable(window)) return
    this.requestFocus(window, 'down')
  }

  /** [exact]: the group may still refuse, but not send the remote to another tile (see [performRequestFocus]). */
  private customEnter(group: FocusNode, direction: EnterDirection, exact = false): boolean | undefined {
    const enter = group.props.enter
    if (!enter || group.entering) return undefined
    group.entering = true
    try {
      const target = enter(direction)
      if (target === Cancel) return false
      if (!exact && target instanceof FocusRequester && this.redirect(target, direction)) return true
      return undefined
    } finally {
      group.entering = false
    }
  }

  /**
   * A group's `enter` or `exit` named another place. As in Compose (FocusTargetNode.fetchCustomEnterOrExit) that
   * only counts when the remote did land somewhere else: a requester that is not on screen, or one that was
   * refused, changes nothing, and the remote goes on to the tile it was sent to.
   */
  private redirect(to: FocusRequester, direction: EnterDirection): boolean {
    const before = this.active
    to.requestFocus(direction)
    return this.active !== before && this.active !== null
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
        if (!exact && t instanceof FocusRequester && this.redirect(t, direction)) return true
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

  /**
   * Into [group]: its only tile, or the one nearest the corner the remote comes in at, among the tiles that
   * are laid out (Compose: one tile is taken as it is, several are compared and only eligible ones count).
   * A tile inside a group that came later than [since] came later itself, so looking at the tile is enough.
   */
  private focusEnter(group: FocusNode, direction: EnterDirection, since?: number): boolean {
    const all: FocusNode[] = []
    const kept = new Set<FocusNode>()
    this.collectAccessible(group, all, kept, false)
    if (all.length === 0) return false
    if (all.length === 1) return this.performRequestFocus(all[0], direction)
    // [since]: what came into the tree after that moment is not laid out yet either.
    const leaves = all.filter((n) => !kept.has(n) && (since === undefined || n.since <= since))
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

  /** Every tile in [node] into [out]; those in an item its list only keeps ready ([FocusNode.laidOut]) also into [kept]. */
  private collectAccessible(node: FocusNode, out: FocusNode[], kept: Set<FocusNode>, inKept: boolean): void {
    for (const child of node.children) {
      if (!child.attached) continue
      const off = inKept || (node.laidOut !== null && !node.laidOut(child))
      if (child.canFocus) {
        if (child.rect()) {
          out.push(child)
          if (off) kept.add(child)
        }
      } else if (child.isGroup) this.collectAccessible(child, out, kept, off)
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
    // What is around it sees the tiles in here itself.
    if (node.through) return false
    return this.searchChildren(node, from, d)
  }

  private searchChildren(parent: FocusNode, from: Rect, d: Direction): boolean {
    let children = lookedAt(parent)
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
    if (next) this.orphanIn = null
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
  /**
   * Where a key from the remote comes in: the screen in front first, then [dispatchKey]. [byPointer]: pressed
   * for the pointer by one of its own controls (a row's arrows, a mouse's back button), so the pointer
   * stays awake.
   */
  handleKey(e: KeyEvent, byPointer = false): boolean {
    if (e.action === 'down') {
      remoteUsed()
      // What the step before left for after its first frame: done before this one looks around.
      finishStep()
    }
    this.settle()
    if (e.action === 'down' && !byPointer) this.pointerRests()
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
   * Which pointer this is. 'tv': a TV remote's (LG's), which selects whatever it comes over, as the TV's
   * own menus do. 'computer': a mouse or trackpad (the desktop app). Coming over something only lights it
   * up (the `data-hover` attribute, global.css); a click selects it and presses it at once. So the
   * selection, and the big title and the page that follow it, move only on a click, a key or the wheel,
   * never because the mouse happens to pass over a row. 'touch': a finger on a phone's screen (the phone
   * app). It has nothing that hovers and nothing that sleeps: a tap selects what it lands on and presses
   * it at once, every time.
   */
  mouse: 'tv' | 'computer' | 'touch' = 'tv'
  /** What a computer's mouse is over and lights up. */
  private hovered: FocusNode | null = null

  /**
   * True while a move that the pointer caused is being announced ([onMove]). A list leaves its scroll
   * alone then. If it slid the tile to its usual place, another tile would come to lie under the
   * resting pointer, take focus and slide too, and the row would run off by itself.
   */
  byPointer = false
  /**
   * Set while one of the pointer's own controls steps a row with the remote's buttons (a row's arrows):
   * that row slides as with the remote, and every list around it leaves its scroll alone, as for the
   * pointer, so the row stays under it.
   */
  scrollsOnlyIn: Element | null = null

  /** Whether the list at [el] leaves its scroll alone for the move being announced. */
  holdsScroll(el: Element | null): boolean {
    if (this.byPointer) return true
    const only = this.scrollsOnlyIn
    return only !== null && (el === null || !only.contains(el))
  }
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
    this.scrollsOnlyIn = null
    this.mouse = 'tv'
    this.hovered = null
  }

  /** A button of the remote was pressed: the pointer rests from now, where it lies. */
  private pointerRests(): void {
    this.restX = this.pointerX
    this.restY = this.pointerY
    this.hover(null)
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
    // The mouse events a browser makes up for a tap come just before its click, which does the work.
    if (this.mouse === 'touch') return
    if (!this.pointerTo(x, y)) return
    if (this.mouse === 'computer') this.hover(node.canFocus && this.reachable(node) ? node : null)
    else this.pointerEnter(node)
  }

  /** The pointer went off [node]: a computer's mouse no longer lights it up. */
  pointerLeft(node: FocusNode): void {
    if (this.hovered === node) this.hover(null)
  }

  private hover(node: FocusNode | null): void {
    if (this.hovered === node) return
    this.hovered?.element?.removeAttribute('data-hover')
    this.hovered = node
    node?.element?.setAttribute('data-hover', '')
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
    const slept = this.asleep && this.mouse !== 'touch'
    this.pointerWakes()
    if (this.active !== node) this.pointerEnter(node)
    if (!slept && this.active === node) node.onClick?.()
  }

  /**
   * A right click on [node]: what holding OK on it does (a tile's menu). Like a click, the first one after
   * the remote was used only brings the pointer back. False when [node] has no long press.
   */
  pointerLongClick(node: FocusNode): boolean {
    const slept = this.asleep && this.mouse !== 'touch'
    this.pointerWakes()
    if (this.active !== node) this.pointerEnter(node)
    if (slept || this.active !== node || !node.onLongClick) return false
    node.onLongClick()
    return true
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
