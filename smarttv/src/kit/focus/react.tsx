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
import { KeyTracker, Key } from '../keys'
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
      onMouseEnter={() => focusEngine.pointerEnter(node)}
      onClick={() => focusEngine.pointerClick(node)}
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
  data?: Record<string, string | undefined>
  children?: ReactNode
  elementRef?: (el: HTMLDivElement | null) => void
}

/**
 * `Modifier.focusGroup()` on a Row, Column or Box: the remote moves among what is inside first, and leaves
 * as a whole. Every scrolling list is one too (a LazyRow or LazyColumn is a focus group in Compose).
 */
export function FocusGroup(props: FocusGroupProps): JSX.Element {
  const { focus, gate, children, elementRef, data, ...rest } = props
  const merged: FocusProps | undefined =
    gate === undefined ? focus : { ...focus, enter: (d) => (gate ? focus?.enter?.(d) : Cancel) }
  const node = useFocusNode(true, merged)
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
  return { node, ref, pointer: { onMouseEnter: () => focusEngine.pointerEnter(node), onClick: () => focusEngine.pointerClick(node) } }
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
    window.addEventListener('keydown', onDown, true)
    window.addEventListener('keyup', onUp, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onDown, true)
      window.removeEventListener('keyup', onUp, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [])
  return createElement(ParentContext.Provider, { value: focusEngine.root }, props.children)
}
