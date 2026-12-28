/**
 * The focus engine for React components.
 *
 *     const first = useFocusRequester()                       // remember { FocusRequester() }
 *     <FocusGroup className={css.row} focus={{ enter: () => first }}>   // Row(Modifier.focusProperties { enter = { first } }.focusGroup())
 *       <Focusable className={css.tile} focus={{ requester: first }} onClick={open} onLongClick={menu} />
 *     </FocusGroup>
 *
 * A focused [Focusable] carries `data-focused`; a group with the remote inside carries `data-has-focus`.
 * Style with those (`.tile[data-focused] { … }`): a step of the remote then costs no rendering at all.
 * Only when the content itself differs while focused, pass a function as children or use [useFocusState].
 */
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { KeyTracker, Key, now } from '../keys'
import { Cancel, FocusNode, FocusRequester, focusEngine, type FocusProps, type FocusState } from './engine'

const ParentContext = createContext<FocusNode>(focusEngine.root)

/** `remember { FocusRequester() }`. */
export function useFocusRequester(): FocusRequester {
  const ref = useRef<FocusRequester | null>(null)
  if (!ref.current) ref.current = new FocusRequester()
  return ref.current
}

function requestersOf(focus: FocusProps | undefined): FocusRequester[] {
  const r = focus?.requester
  if (!r) return []
  if (r instanceof FocusRequester) return [r]
  return (r as ReadonlyArray<FocusRequester | null | undefined>).filter((x): x is FocusRequester => !!x)
}

interface NodeOptions {
  onClick?: (() => void) | null
  onLongClick?: (() => void) | null
}

/** A node of the focus tree for this component, kept in step with its props. */
export function useFocusNode(isGroup: boolean, focus: FocusProps | undefined, options?: NodeOptions): FocusNode {
  const parent = useContext(ParentContext)
  const ref = useRef<FocusNode | null>(null)
  if (!ref.current) {
    ref.current = new FocusNode(focusEngine, isGroup)
    // Known from the first drawing on, so a request for focus made while the screen is still coming up
    // already sees the groups around it.
    ref.current.parent = parent
  }
  const node = ref.current
  const attachedTo = useRef<FocusRequester[]>([])

  // The newest handlers and properties after every drawing.
  useLayoutEffect(() => {
    node.props = focus ?? {}
    node.onClick = options?.onClick ?? null
    node.onLongClick = options?.onLongClick ?? null
    const wanted = requestersOf(focus)
    const had = attachedTo.current
    if (wanted.length !== had.length || wanted.some((r, i) => r !== had[i])) {
      had.forEach((r) => {
        const i = r.nodes.indexOf(node)
        if (i >= 0) r.nodes.splice(i, 1)
      })
      wanted.forEach((r) => {
        if (r.nodes.indexOf(node) < 0) r.nodes.push(node)
      })
      attachedTo.current = wanted
    }
  })

  useLayoutEffect(() => {
    focusEngine.attach(node, parent)
    return () => {
      attachedTo.current.forEach((r) => {
        const i = r.nodes.indexOf(node)
        if (i >= 0) r.nodes.splice(i, 1)
      })
      attachedTo.current = []
      focusEngine.detach(node)
    }
  }, [node, parent])

  // When this goes away with the remote on it, Android hands the remote back by itself (FocusEngine.settle).
  // Here, and not where it is detached: by now everything drawn in the same go is in the tree, as in Compose,
  // where this happens when the changes of one composition have all been applied. And it is before any
  // effect of that drawing runs, so a screen that is only told afterwards (a menu bar that comes back) is not
  // there yet, as on Android.
  useEffect(() => () => focusEngine.settle(), [])

  return node
}

/** `{ isFocused, hasFocus }` of [node], re-rendering the component when it changes. */
export function useFocusState(node: FocusNode): FocusState {
  const subscribe = useCallback((fn: () => void) => node.subscribe(fn), [node])
  const isFocused = useSyncExternalStore(subscribe, () => node.isFocused)
  const hasFocus = useSyncExternalStore(subscribe, () => node.hasFocus)
  return { isFocused, hasFocus }
}

type DivProps = {
  className?: string
  style?: CSSProperties
  id?: string
  role?: string
  'aria-label'?: string
  'data-testid'?: string
}

export interface FocusableProps extends DivProps {
  /** The focus part of a Compose Modifier: requester, neighbours, key handlers. */
  focus?: FocusProps
  onClick?: () => void
  /** Holding OK ([LONG_PRESS_MS]). When set, a click only counts on letting go, as on Android TV. */
  onLongClick?: () => void
  /** The remote landed here (Compose: `onFocusChanged { if (it.isFocused) … }`). */
  onFocused?: () => void
  /** Extra attributes for CSS, e.g. `{ 'data-selected': '' }`. */
  data?: Record<string, string | undefined>
  children?: ReactNode | ((state: FocusState) => ReactNode)
  /** The element, for measuring. */
  elementRef?: (el: HTMLDivElement | null) => void
}

/** Something the remote can land on: Compose's clickable Surface, or `Modifier.focusable()`. */
export function Focusable(props: FocusableProps): JSX.Element {
  const { focus, onClick, onLongClick, onFocused, children, elementRef, data, ...rest } = props
  const merged = useMergedFocus(focus, onFocused)
  const node = useFocusNode(false, merged, { onClick, onLongClick })
  const setElement = useCallback(
    (el: HTMLDivElement | null) => {
      node.element = el
      if (el) node.reflect()
      elementRef?.(el)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [node],
  )
  const content = typeof children === 'function' ? <WithState node={node} render={children} /> : children
  return (
    <div
      {...rest}
      {...data}
      ref={setElement}
      onMouseEnter={(e) => focusEngine.pointerAt(node, e.screenX, e.screenY)}
      onMouseMove={(e) => focusEngine.pointerAt(node, e.screenX, e.screenY)}
      onMouseLeave={() => focusEngine.pointerLeft(node)}
      onClick={(e) => click(e, node)}
      onContextMenu={(e) => rightClick(e, node)}
    >
      {content}
    </div>
  )
}

function WithState(props: { node: FocusNode; render: (state: FocusState) => ReactNode }): JSX.Element {
  return <>{props.render(useFocusState(props.node))}</>
}

/** Adds `onFocused` to the caller's `onFocusChanged` without losing it. */
function useMergedFocus(focus: FocusProps | undefined, onFocused: (() => void) | undefined): FocusProps | undefined {
  if (!onFocused) return focus
  return {
    ...focus,
    onFocusChanged: (s) => {
      focus?.onFocusChanged?.(s)
      if (s.isFocused) onFocused()
    },
  }
}

export interface FocusGroupProps extends DivProps {
  focus?: FocusProps
  /**
   * MainActivity's `Modifier.gate(open)`: while false the remote cannot come in here (a page underneath
   * another, a screen behind a panel). Undefined: always open.
   */
  gate?: boolean
  /** An Android window of its own (an activity): see [FocusNode.window]. [nodeRef] gets its place in the focus tree. */
  window?: boolean
  /** Only listens to keys; for the arrows it is not there: see [FocusNode.through]. */
  through?: boolean
  nodeRef?: (node: FocusNode | null) => void
  data?: Record<string, string | undefined>
  children?: ReactNode
  elementRef?: (el: HTMLDivElement | null) => void
}

/**
 * `Modifier.focusGroup()` on a Row, Column or Box: the remote moves among what is inside first, and leaves
 * as a whole. Every scrolling list is one too (a LazyRow or LazyColumn is a focus group in Compose).
 */
export function FocusGroup(props: FocusGroupProps): JSX.Element {
  const { focus, gate, window, through, nodeRef, children, elementRef, data, ...rest } = props
  const merged: FocusProps | undefined =
    gate === undefined ? focus : { ...focus, enter: (d) => (gate ? focus?.enter?.(d) : Cancel) }
  const node = useFocusNode(true, merged)
  node.window = window === true
  node.through = through === true
  const nodeRefLatest = useRef(nodeRef)
  nodeRefLatest.current = nodeRef
  useLayoutEffect(() => {
    nodeRefLatest.current?.(node)
    return () => nodeRefLatest.current?.(null)
  }, [node])
  const setElement = useCallback(
    (el: HTMLDivElement | null) => {
      node.element = el
      if (el) node.reflect()
      elementRef?.(el)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [node],
  )
  return createElement(
    ParentContext.Provider,
    { value: node },
    <div {...rest} {...data} ref={setElement}>
      {children}
    </div>,
  )
}

/** For a component that draws its own element: `const f = useFocusable({ … }); <li ref={f.ref} …>`. */
export function useFocusable(options: { focus?: FocusProps; onClick?: () => void; onLongClick?: () => void; onFocused?: () => void }) {
  const merged = useMergedFocus(options.focus, options.onFocused)
  const node = useFocusNode(false, merged, { onClick: options.onClick, onLongClick: options.onLongClick })
  const ref = useCallback(
    (el: HTMLElement | null) => {
      node.element = el
      if (el) node.reflect()
    },
    [node],
  )
  const at = (e: { screenX: number; screenY: number }) => focusEngine.pointerAt(node, e.screenX, e.screenY)
  return {
    node,
    ref,
    pointer: {
      onMouseEnter: at,
      onMouseMove: at,
      onMouseLeave: () => focusEngine.pointerLeft(node),
      onClick: (e: { preventDefault(): void }) => click(e, node),
      onContextMenu: (e: { preventDefault(): void }) => rightClick(e, node),
    },
  }
}

/**
 * `Modifier.focusRestorer(fallback)` put DIRECTLY on a scrolling list (no `.focusGroup()` behind it):
 *
 *     LazyColumn(Modifier.focusRequester(results).focusRestorer())
 *
 * Coming into the list lands on the tile the remote was on when it left, when that tile is still there;
 * else on [fallback]; without one, on the tile the remote was sent to. Put `focus` on the list and add
 * `requester` to its requesters.
 *
 * What Compose remembers is the list's own child that held the remote (FocusRestorer.kt, `saveFocusedChild`),
 * and it only goes back to a child that can take the remote itself. So this restores a list of plain tiles
 * (a column of result rows); when the list's children are groups (a row of buttons per line) it is the
 * fallback every time.
 *
 * NOT for a restorer with `.focusGroup()` behind it on a list: that is [focusRestorerAroundList].
 */
export function useFocusRestorer(fallback: FocusRequester | null): { focus: FocusProps; requester: FocusRequester } {
  const requester = useFocusRequester()
  const last = useRef<FocusNode | null>(null)
  useEffect(
    () =>
      focusEngine.onMove((to) => {
        const group = requester.nodes[0]
        if (!to || !group) return
        // The list's own child on the way to the tile.
        for (let n: FocusNode | null = to; n; n = n.parent) {
          if (n.parent === group) {
            last.current = n
            return
          }
        }
      }),
    [requester],
  )
  const focus = useRef<FocusProps | null>(null)
  const fallbackRef = useRef(fallback)
  fallbackRef.current = fallback
  if (!focus.current) {
    focus.current = {
      enter: () => {
        const l = last.current
        if (l && !l.isGroup && l.attached && l.rect()) {
          const r = new FocusRequester()
          r.nodes.push(l)
          return r
        }
        return fallbackRef.current ?? undefined
      },
    }
  }
  return { focus: focus.current, requester }
}

/**
 * `Modifier.focusRestorer(fallback).focusGroup()` on a scrolling list, the way the Android app writes its
 * Live TV rows:
 *
 *     LazyRow(Modifier.focusRestorer(inner).focusGroup())
 *
 * In the Compose version the app is built with (ui 1.13) this never restores. The list has a focus group of
 * its own between this group and the tiles (Scrollable.kt), so what gets saved is that inner group, and it has
 * nothing saved itself (FocusRestorer.kt, `restoreFocusedChild`). Coming in therefore ALWAYS lands on
 * [fallback]: the first tile of a row, whatever tile the remote left it from. When [fallback] is not on
 * screen, the remote goes on to the tile it was sent to.
 *
 * Seen on the TV emulator, Live TV: third tile, Down (first tile of the next row), Right, Up: the first tile.
 * Look again when the app's Compose version changes (PORTING.md, "Focus").
 */
export function focusRestorerAroundList(fallback: FocusRequester): FocusProps {
  return { enter: () => fallback }
}

/** For a component that draws its own group element. Wrap its children in `<group.Provider>`. */
export function useFocusGroup(options: { focus?: FocusProps; gate?: boolean }) {
  const { focus, gate } = options
  const merged: FocusProps | undefined =
    gate === undefined ? focus : { ...focus, enter: (d) => (gate ? focus?.enter?.(d) : Cancel) }
  const node = useFocusNode(true, merged)
  const ref = useCallback(
    (el: HTMLElement | null) => {
      node.element = el
      if (el) node.reflect()
    },
    [node],
  )
  const Provider = useCallback(
    (p: { children?: ReactNode }) => createElement(ParentContext.Provider, { value: node }, p.children),
    [node],
  )
  return { node, ref, Provider }
}

/** True while the TV's own keyboard is typing into a text field: keys belong to the field then. */
function typing(): boolean {
  const el = typeof document === 'undefined' ? null : document.activeElement
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || (el as HTMLElement).isContentEditable === true
}

/** Keys a text field keeps for itself while it is being typed in. Everything else still reaches the app. */
const FIELD_KEEPS = new Set<number>([8, 46, 37, 39, 36, 35])

/** How far a wheel has to turn for one step of the remote, in the pixels a browser reports. */
const WHEEL_STEP_PX = 50
/** The quickest the wheel steps: along a row, and from row to row (the pace of a held arrow button). */
const WHEEL_ROW_MS = 150
const WHEEL_PAGE_MS = 220
/** A pause this long ends a turn of the wheel: what was left over of it does not count for the next. */
const WHEEL_REST_MS = 250
/**
 * One step per swipe (a computer): a pause this long ends a swipe. A trackpad sends a move every few
 * milliseconds while the fingers move and, after they leave, its run-out (ever smaller moves) without a
 * pause, so a whole swipe is one stream.
 */
const SWIPE_REST_MS = 160
/** How far a swipe has to go before it steps: one line, a notch of a Mac's mouse wheel. */
const SWIPE_STEP_PX = 40
/** The soonest a new push during a swipe's run-out steps again. */
const SWIPE_AGAIN_MS = 300

/**
 * The wheel of a mouse, a trackpad or LG's pointer remote, as steps of the remote: down and up go from
 * row to row, sideways goes along a row. So a wheel scrolls exactly the way the arrow buttons do, by
 * the same rules, and nothing in the app has to know about wheels.
 */
export class WheelSteps {
  private sum = 0
  private axis = ''
  private sign = 0
  private last = -Infinity
  private stepped = -Infinity
  /** Per swipe: this swipe has had its step. */
  private spent = false
  /** Per swipe: the largest move of the swipe, and the smallest since its step. */
  private high = 0
  private low = Infinity

  /**
   * [perSwipe] (the desktop app): one step for each swipe of a trackpad or each turn of a wheel, however
   * far it goes, as a computer's page scrolls by one row per flick. Otherwise the steps keep coming
   * while the wheel turns, at the pace of a held arrow button (a TV's pointer remote).
   */
  constructor(private readonly perSwipe = false) {}

  /** The arrow to press for this turn of the wheel at time [t] (ms), or null when it is not a step yet. */
  turn(deltaX: number, deltaY: number, deltaMode: number, t: number): Key | null {
    const vertical = Math.abs(deltaY) >= Math.abs(deltaX)
    const raw = vertical ? deltaY : deltaX
    if (raw === 0) return null
    // A browser counts in pixels (0), lines (1) or pages (2).
    const px = deltaMode === 1 ? raw * 40 : deltaMode === 2 ? raw * 400 : raw
    const axis = vertical ? 'y' : 'x'
    const sign = px > 0 ? 1 : -1
    const turnedBack = axis === this.axis && sign !== this.sign
    if (this.perSwipe) return this.swipe(vertical, px, turnedBack || axis !== this.axis || t - this.last > SWIPE_REST_MS, axis, sign, t)
    if (turnedBack || axis !== this.axis || t - this.last > WHEEL_REST_MS) this.sum = 0
    // Turning the wheel back is a new wish, not the run-out of the last one: it steps at once.
    if (turnedBack) this.stepped = -Infinity
    this.axis = axis
    this.sign = sign
    this.last = t
    this.sum += Math.abs(px)
    if (this.sum < WHEEL_STEP_PX) return null
    if (t - this.stepped < (vertical ? WHEEL_PAGE_MS : WHEEL_ROW_MS)) return null
    this.sum = 0
    this.stepped = t
    return arrow(vertical, px)
  }

  private swipe(vertical: boolean, px: number, fresh: boolean, axis: string, sign: number, t: number): Key | null {
    this.axis = axis
    this.sign = sign
    this.last = t
    const size = Math.abs(px)
    if (fresh) {
      this.sum = 0
      this.spent = false
      this.high = 0
    }
    this.high = Math.max(this.high, size)
    if (this.spent) {
      // The run-out of a swipe that has stepped never steps again. A new push during it does: moves that
      // grow back to half the swipe's strength after they had died down to a third of it.
      this.low = Math.min(this.low, size)
      const pushed = this.low <= this.high / 3 && size >= this.high / 2 && size >= 3 * this.low
      if (!pushed || t - this.stepped < SWIPE_AGAIN_MS) return null
      this.spent = false
      this.sum = 0
    }
    this.sum += size
    if (this.sum < SWIPE_STEP_PX) return null
    this.spent = true
    this.low = Infinity
    this.stepped = t
    return arrow(vertical, px)
  }
}

function arrow(vertical: boolean, px: number): Key {
  if (vertical) return px > 0 ? Key.DPAD_DOWN : Key.DPAD_UP
  return px > 0 ? Key.DPAD_RIGHT : Key.DPAD_LEFT
}

const ARROW_CODES: { [key: string]: number } = { [Key.DPAD_LEFT]: 37, [Key.DPAD_UP]: 38, [Key.DPAD_RIGHT]: 39, [Key.DPAD_DOWN]: 40, [Key.BACK]: 27 }

/**
 * A click on something that takes focus. Marked as taken (defaultPrevented), so what lies around it can
 * tell a click on one of its buttons from a click on itself (a player: a click on the picture pauses).
 */
function click(e: { preventDefault(): void }, node: FocusNode): void {
  e.preventDefault()
  focusEngine.pointerClick(node)
}

/** A right click: holding OK (a tile's menu); the browser's own menu never shows over a tile. */
function rightClick(e: { preventDefault(): void }, node: FocusNode): void {
  e.preventDefault()
  focusEngine.pointerLongClick(node)
}

/**
 * [key] pressed once for the pointer by one of its own controls: as the remote's, with the pointer staying
 * awake. [within]: only the lists inside it may scroll (FocusEngine.scrollsOnlyIn).
 */
export function pressForPointer(key: Key, within: Element | null = null): boolean {
  const press = { key, repeatCount: 0, eventTime: now(), keyCode: ARROW_CODES[key] ?? 0, native: null }
  focusEngine.scrollsOnlyIn = within
  try {
    const took = focusEngine.handleKey({ ...press, action: 'down' }, true)
    focusEngine.handleKey({ ...press, action: 'up' }, true)
    return took
  } finally {
    focusEngine.scrollsOnlyIn = null
  }
}

/**
 * Put once around the whole app: feeds the remote's keys into the focus engine.
 */
export function FocusRoot(props: { children?: ReactNode }): JSX.Element {
  useEffect(() => {
    const tracker = new KeyTracker()
    const onDown = (e: KeyboardEvent) => {
      const inField = typing()
      if (inField && (FIELD_KEEPS.has(e.keyCode) || (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey))) return
      const event = tracker.down(e)
      if (event.key === Key.UNKNOWN && !inField) {
        // Still offered to the screens (a remote button we have no name for may be handled by number).
        if (focusEngine.handleKey(event)) e.preventDefault()
        return
      }
      if (focusEngine.handleKey(event)) e.preventDefault()
    }
    const onUp = (e: KeyboardEvent) => {
      const inField = typing()
      if (inField && (FIELD_KEEPS.has(e.keyCode) || (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey))) return
      if (focusEngine.handleKey(tracker.up(e))) e.preventDefault()
    }
    const onBlur = () => {
      tracker.reset()
      focusEngine.resetKeys()
    }
    const wheel = new WheelSteps(focusEngine.mouse === 'computer')
    const onWheel = (e: WheelEvent) => {
      if (typing()) return
      // The page itself never scrolls: the app moves its own lists.
      e.preventDefault()
      const key = wheel.turn(e.deltaX, e.deltaY, e.deltaMode, now())
      if (key === null) return
      const press = { key, repeatCount: 0, eventTime: now(), keyCode: ARROW_CODES[key], native: null }
      focusEngine.handleKey({ ...press, action: 'down' })
      focusEngine.handleKey({ ...press, action: 'up' })
    }
    // A mouse's back button (the fourth) is Back, as Esc is.
    const onMouseUp = (e: MouseEvent) => {
      if (e.button !== 3) return
      e.preventDefault()
      pressForPointer(Key.BACK)
    }
    // Every movement of the pointer, so the engine knows where it lies also when it is over nothing that
    // takes focus. Not in the capture phase: a tile under the pointer has to hear of the movement first.
    const onPointer = (e: MouseEvent) => focusEngine.pointerMoved(e.screenX, e.screenY)
    // While the remote's buttons are used the pointer sleeps, and its arrow is put away (global.css).
    const html = document.documentElement
    const showPointer = (awake: boolean) => {
      if (awake) html.removeAttribute('data-pointer')
      else html.setAttribute('data-pointer', 'off')
    }
    focusEngine.onPointerAwake = showPointer
    showPointer(focusEngine.pointerAwake)
    window.addEventListener('keydown', onDown, true)
    window.addEventListener('keyup', onUp, true)
    window.addEventListener('blur', onBlur)
    // A phone's pages scroll by themselves (a wheel there is a laptop trying the phone app out).
    const wheels = focusEngine.mouse !== 'touch'
    if (wheels) window.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('mousemove', onPointer)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      window.removeEventListener('keydown', onDown, true)
      window.removeEventListener('keyup', onUp, true)
      window.removeEventListener('blur', onBlur)
      if (wheels) window.removeEventListener('wheel', onWheel)
      window.removeEventListener('mousemove', onPointer)
      window.removeEventListener('mouseup', onMouseUp)
      focusEngine.onPointerAwake = null
      html.removeAttribute('data-pointer')
    }
  }, [])
  return createElement(ParentContext.Provider, { value: focusEngine.root }, props.children)
}
