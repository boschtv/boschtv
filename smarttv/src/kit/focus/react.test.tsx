// @vitest-environment jsdom
import { act, createElement as h, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { focusEngine, FocusRequester, type FocusProps, type FocusState } from './engine'
import { FocusGroup, FocusRoot, Focusable, focusRestorerAroundList, useFocusRequester, useFocusRestorer, useFocusState, useFocusNode, WheelSteps } from './react'
import { Key } from '../keys'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement

/** The pointer has been moved for real, so it is in use (it starts asleep). */
function wakePointer(): void {
  focusEngine.pointerMoved(900, 900)
  focusEngine.pointerMoved(960, 960)
}

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  focusEngine.clearFocus()
  focusEngine.resetKeys()
  focusEngine.resetPointer()
})

const mount = (node: ReactNode) => act(() => root.render(node))

/** jsdom has no layout: this gives an element a rectangle. */
const at = (left: number, top: number, w = 100, h2 = 100) => (el: HTMLElement | null) => {
  if (el) el.getBoundingClientRect = () => ({ left, top, right: left + w, bottom: top + h2, width: w, height: h2, x: left, y: top, toJSON() {} }) as DOMRect
}

const q = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLElement

describe('Focusable', () => {
  it('attaches its requester when drawn and detaches it when removed', () => {
    const req = new FocusRequester()
    mount(h(Focusable, { 'data-testid': 'a', focus: { requester: req }, elementRef: at(0, 0) }))
    expect(req.nodes.length).toBe(1)
    mount(h('div'))
    expect(req.nodes.length).toBe(0)
  })

  it('takes several requesters, nulls ignored, and follows a changed one', () => {
    const r1 = new FocusRequester()
    const r2 = new FocusRequester()
    mount(h(Focusable, { focus: { requester: [r1, null, r2] }, elementRef: at(0, 0) }))
    expect([r1.nodes.length, r2.nodes.length]).toEqual([1, 1])
    mount(h(Focusable, { focus: { requester: r2 }, elementRef: at(0, 0) }))
    expect([r1.nodes.length, r2.nodes.length]).toEqual([0, 1])
  })

  it('requestFocus puts data-focused on the element, and moving away takes it off', () => {
    const r1 = new FocusRequester()
    const r2 = new FocusRequester()
    mount(
      h(
        'div',
        null,
        h(Focusable, { 'data-testid': 'a', focus: { requester: r1 }, elementRef: at(0, 0) }),
        h(Focusable, { 'data-testid': 'b', focus: { requester: r2 }, elementRef: at(200, 0) }),
      ),
    )
    act(() => void r1.requestFocus())
    expect(q('a').hasAttribute('data-focused')).toBe(true)
    expect(q('b').hasAttribute('data-focused')).toBe(false)
    act(() => void r2.requestFocus())
    expect(q('a').hasAttribute('data-focused')).toBe(false)
    expect(q('b').hasAttribute('data-focused')).toBe(true)
  })

  it('a step of the remote re-renders nothing', () => {
    let renders = 0
    const req = new FocusRequester()
    const req2 = new FocusRequester()
    function Tile(props: { req: FocusRequester; id: string; x: number }) {
      renders++
      return h(Focusable, { 'data-testid': props.id, focus: { requester: props.req }, elementRef: at(props.x, 0) })
    }
    mount(h(FocusGroup, { 'data-testid': 'g' }, h(Tile, { req, id: 'a', x: 0 }), h(Tile, { req: req2, id: 'b', x: 200 })))
    const before = renders
    act(() => void req.requestFocus())
    act(() => void focusEngine.moveFocus('right'))
    act(() => void focusEngine.moveFocus('left'))
    expect(renders).toBe(before)
    expect(q('a').hasAttribute('data-focused')).toBe(true)
  })

  it('a group with the remote inside has data-has-focus, and loses it when the remote leaves', () => {
    const inside = new FocusRequester()
    const outside = new FocusRequester()
    mount(
      h(
        'div',
        null,
        h(FocusGroup, { 'data-testid': 'g', elementRef: at(0, 0, 300, 100) }, h(Focusable, { 'data-testid': 'a', focus: { requester: inside }, elementRef: at(0, 0) })),
        h(Focusable, { 'data-testid': 'b', focus: { requester: outside }, elementRef: at(500, 0) }),
      ),
    )
    act(() => void inside.requestFocus())
    expect(q('g').hasAttribute('data-has-focus')).toBe(true)
    expect(q('g').hasAttribute('data-focused')).toBe(false)
    act(() => void outside.requestFocus())
    expect(q('g').hasAttribute('data-has-focus')).toBe(false)
  })

  it('a function as children re-renders with the focus state', () => {
    const req = new FocusRequester()
    mount(h(Focusable, { focus: { requester: req }, elementRef: at(0, 0), children: (s: FocusState) => h('span', { 'data-testid': 'label' }, s.isFocused ? 'on' : 'off') }))
    expect(q('label').textContent).toBe('off')
    act(() => void req.requestFocus())
    expect(q('label').textContent).toBe('on')
  })

  it('useFocusState follows the node', () => {
    const req = new FocusRequester()
    function Probe() {
      const node = useFocusNode(false, { requester: req })
      const s = useFocusState(node)
      return h('div', { 'data-testid': 'p', ref: at(0, 0) }, String(s.isFocused) + String(s.hasFocus))
    }
    mount(h(Probe))
    expect(q('p').textContent).toBe('falsefalse')
    act(() => void req.requestFocus())
    expect(q('p').textContent).toBe('truetrue')
  })

  it('onFocused fires when the remote lands, together with the caller\'s own onFocusChanged', () => {
    const req = new FocusRequester()
    const onFocused = vi.fn()
    const changed = vi.fn()
    mount(h(Focusable, { focus: { requester: req, onFocusChanged: changed }, onFocused, elementRef: at(0, 0) }))
    act(() => void req.requestFocus())
    expect(onFocused).toHaveBeenCalledTimes(1)
    expect(changed).toHaveBeenCalledWith({ isFocused: true, hasFocus: true })
    focusEngine.clearFocus()
    expect(onFocused).toHaveBeenCalledTimes(1)
  })

  it('uses the newest props and handlers after a re-render without re-attaching', () => {
    const req = new FocusRequester()
    const first = vi.fn()
    const second = vi.fn()
    mount(h(Focusable, { focus: { requester: req }, onClick: first, elementRef: at(0, 0) }))
    act(() => void req.requestFocus())
    mount(h(Focusable, { focus: { requester: req }, onClick: second, elementRef: at(0, 0) }))
    act(() => {
      focusEngine.dispatchKey({ key: 'DPAD_CENTER' as never, action: 'down', repeatCount: 0, eventTime: 0, keyCode: 13, native: null })
      focusEngine.dispatchKey({ key: 'DPAD_CENTER' as never, action: 'up', repeatCount: 0, eventTime: 0, keyCode: 13, native: null })
    })
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('a mouse over it focuses it, a click clicks', () => {
    const onClick = vi.fn()
    mount(h(Focusable, { 'data-testid': 'a', onClick, elementRef: at(0, 0) }))
    wakePointer()
    act(() => {
      q('a').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })
    expect(q('a').hasAttribute('data-focused')).toBe(true)
    act(() => q('a').click())
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('a pointer that was never moved does not take the selection, and its first click only selects', () => {
    const onClick = vi.fn()
    mount(h(Focusable, { 'data-testid': 'a', onClick, elementRef: at(0, 0) }))
    act(() => {
      q('a').dispatchEvent(new MouseEvent('mouseover', { bubbles: true, screenX: 40, screenY: 40 }))
    })
    expect(q('a').hasAttribute('data-focused')).toBe(false)
    act(() => q('a').click())
    expect(q('a').hasAttribute('data-focused')).toBe(true)
    expect(onClick).not.toHaveBeenCalled()
    act(() => q('a').click())
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('removing the focused tile leaves the remote nowhere when nothing else can take it', () => {
    const req = new FocusRequester()
    mount(h(Focusable, { focus: { requester: req }, elementRef: at(0, 0) }))
    act(() => void req.requestFocus())
    expect(focusEngine.active).not.toBeNull()
    mount(h('div'))
    expect(focusEngine.active).toBeNull()
  })

  it('removing the focused tile hands the remote back, as Android does: to the tile nearest the top left corner', () => {
    const req = new FocusRequester()
    const page = (menu: boolean) =>
      h(
        'div',
        null,
        h(Focusable, { key: 'a', data: { 'data-testid': 'a' }, elementRef: at(96, 500) }),
        h(Focusable, { key: 'b', data: { 'data-testid': 'b' }, elementRef: at(300, 500) }),
        menu ? h(Focusable, { key: 'menu', focus: { requester: req }, elementRef: at(1200, 300) }) : null,
      )
    mount(page(true))
    act(() => void req.requestFocus())
    mount(page(false))
    expect(q('a').hasAttribute('data-focused')).toBe(true)
  })

  // Android looks for a tile while the new things are composed but not laid out yet, and it only compares
  // tiles that are laid out. Seen on the emulator: a programme page opened from a tile's menu on the Live TV
  // page does not get the remote from the closing menu; the page underneath does, and the new page then
  // asks for it itself.
  it('what is drawn in the same go as the removal does not count: the remote goes to a tile that was there', () => {
    const req = new FocusRequester()
    const page = (menu: boolean) =>
      h(
        'div',
        null,
        menu ? null : h(Focusable, { key: 'new', data: { 'data-testid': 'new' }, elementRef: at(0, 0) }),
        h(Focusable, { key: 'a', data: { 'data-testid': 'a' }, elementRef: at(96, 500) }),
        h(Focusable, { key: 'b', data: { 'data-testid': 'b' }, elementRef: at(96, 800) }),
        menu ? h(Focusable, { key: 'menu', focus: { requester: req }, elementRef: at(1200, 300) }) : null,
      )
    mount(page(true))
    act(() => void req.requestFocus())
    mount(page(false))
    // 'new' is nearer the corner, but it only came now.
    expect(q('new').hasAttribute('data-focused')).toBe(false)
    expect(q('a').hasAttribute('data-focused')).toBe(true)
  })

  it('unless it is the only tile there is: one tile is taken as it is', () => {
    const req = new FocusRequester()
    const page = (menu: boolean) =>
      h(
        'div',
        null,
        menu ? null : h(Focusable, { key: 'new', data: { 'data-testid': 'new' }, elementRef: at(0, 0) }),
        menu ? h(Focusable, { key: 'menu', focus: { requester: req }, elementRef: at(1200, 300) }) : null,
      )
    mount(page(true))
    act(() => void req.requestFocus())
    mount(page(false))
    expect(q('new').hasAttribute('data-focused')).toBe(true)
  })

  it('several tiles that all came in that drawing: the remote stays nowhere until a screen asks', () => {
    const req = new FocusRequester()
    const page = (menu: boolean) =>
      h(
        'div',
        null,
        menu ? null : h(Focusable, { key: 'n1', data: { 'data-testid': 'n1' }, elementRef: at(0, 0) }),
        menu ? null : h(Focusable, { key: 'n2', data: { 'data-testid': 'n2' }, elementRef: at(200, 0) }),
        menu ? h(Focusable, { key: 'menu', focus: { requester: req }, elementRef: at(1200, 300) }) : null,
      )
    mount(page(true))
    act(() => void req.requestFocus())
    mount(page(false))
    expect(host.querySelector('[data-focused]')).toBeNull()
  })
})

describe('focusRestorer', () => {
  function Rows(p: { around: boolean }) {
    const inner = useFocusRequester()
    const restorer = useFocusRestorer(inner)
    const focus = p.around ? focusRestorerAroundList(inner) : { ...restorer.focus, requester: restorer.requester }
    return h(
      'div',
      null,
      h(Focusable, { data: { 'data-testid': 'above' }, elementRef: at(0, 0) }),
      h(
        FocusGroup,
        { focus, elementRef: at(0, 200, 400, 100) },
        h(Focusable, { data: { 'data-testid': 'a' }, focus: { requester: inner }, elementRef: at(0, 200) }),
        h(Focusable, { data: { 'data-testid': 'b' }, elementRef: at(120, 200) }),
        h(Focusable, { data: { 'data-testid': 'c' }, elementRef: at(240, 200) }),
      ),
    )
  }
  const focused = () => host.querySelector('[data-focused]')?.getAttribute('data-testid')

  it('directly on a list: coming back lands on the tile the remote left from; the first time on the fallback', () => {
    mount(h(Rows, { around: false }))
    act(() => q('above').click())
    act(() => void focusEngine.moveFocus('down'))
    expect(focused()).toBe('a')
    act(() => void focusEngine.moveFocus('right'))
    act(() => void focusEngine.moveFocus('right'))
    expect(focused()).toBe('c')
    act(() => void focusEngine.moveFocus('up'))
    expect(focused()).toBe('above')
    act(() => void focusEngine.moveFocus('down'))
    expect(focused()).toBe('c')
  })

  it('around a list (focusRestorer(x).focusGroup()): the fallback every time, as on Android', () => {
    mount(h(Rows, { around: true }))
    act(() => q('above').click())
    act(() => void focusEngine.moveFocus('down'))
    act(() => void focusEngine.moveFocus('right'))
    act(() => void focusEngine.moveFocus('right'))
    expect(focused()).toBe('c')
    act(() => void focusEngine.moveFocus('up'))
    act(() => void focusEngine.moveFocus('down'))
    expect(focused()).toBe('a')
  })
})

describe('FocusGroup gate', () => {
  function layout(open: boolean, extra: FocusProps = {}) {
    return h(
      'div',
      null,
      h(Focusable, { 'data-testid': 'a', focus: { requester: a }, elementRef: at(0, 0) }),
      h(FocusGroup, { 'data-testid': 'g', gate: open, focus: extra, elementRef: at(200, 0, 100, 100) }, h(Focusable, { 'data-testid': 'g1', focus: { requester: g1 }, elementRef: at(200, 0) })),
      h(Focusable, { 'data-testid': 'b', focus: { requester: b }, elementRef: at(400, 0) }),
    )
  }
  const a = new FocusRequester()
  const g1 = new FocusRequester()
  const b = new FocusRequester()

  it('while closed the remote cannot come in, an arrow goes past the group', () => {
    mount(layout(false))
    act(() => void a.requestFocus())
    act(() => void focusEngine.moveFocus('right'))
    expect(q('b').hasAttribute('data-focused')).toBe(true)
    expect(q('g1').hasAttribute('data-focused')).toBe(false)
    expect(g1.requestFocus()).toBe(false)
  })

  it('while open the remote goes in', () => {
    mount(layout(true))
    act(() => void a.requestFocus())
    act(() => void focusEngine.moveFocus('right'))
    expect(q('g1').hasAttribute('data-focused')).toBe(true)
  })

  it('opening later lets it in; open still honours the group\'s own enter', () => {
    mount(layout(false))
    expect(g1.requestFocus()).toBe(false)
    const own = vi.fn(() => undefined)
    mount(layout(true, { enter: own }))
    expect(g1.requestFocus()).toBe(true)
    expect(own).toHaveBeenCalled()
  })

  it('a group without gate is always open', () => {
    mount(h(FocusGroup, { elementRef: at(0, 0) }, h(Focusable, { focus: { requester: g1 }, elementRef: at(0, 0) })))
    expect(g1.requestFocus()).toBe(true)
  })
})

describe('FocusRoot', () => {
  function key(type: 'keydown' | 'keyup', keyCode: number, target: EventTarget = window) {
    const e = new KeyboardEvent(type, { keyCode, cancelable: true, bubbles: true } as KeyboardEventInit)
    act(() => void target.dispatchEvent(e))
    return e
  }

  it('turns the keyboard into remote keys: arrows move, OK clicks', () => {
    const onClick = vi.fn()
    const a = new FocusRequester()
    const b = new FocusRequester()
    mount(
      h(
        FocusRoot,
        null,
        h(Focusable, { 'data-testid': 'a', focus: { requester: a }, elementRef: at(0, 0) }),
        h(Focusable, { 'data-testid': 'b', focus: { requester: b }, onClick, elementRef: at(200, 0) }),
      ),
    )
    act(() => void a.requestFocus())
    const e = key('keydown', 39)
    expect(e.defaultPrevented).toBe(true)
    key('keyup', 39)
    expect(q('b').hasAttribute('data-focused')).toBe(true)
    key('keydown', 13)
    expect(onClick).not.toHaveBeenCalled()
    key('keyup', 13)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('a held key counts repeats (the same keydown again is repeat 1)', () => {
    const seen: number[] = []
    const a = new FocusRequester()
    mount(h(FocusRoot, null, h(Focusable, { focus: { requester: a, onKey: (e) => (e.action === 'down' && seen.push(e.repeatCount), false) }, elementRef: at(0, 0) })))
    act(() => void a.requestFocus())
    key('keydown', 77)
    key('keydown', 77)
    key('keydown', 77)
    key('keyup', 77)
    key('keydown', 77)
    expect(seen).toEqual([0, 1, 2, 0])
  })

  it('leaves letters to a text field being typed in, but still gives the app Back', () => {
    const onKey = vi.fn(() => false)
    const a = new FocusRequester()
    mount(h(FocusRoot, null, h(Focusable, { focus: { requester: a, onKey }, elementRef: at(0, 0) }), h('input', { 'data-testid': 'in' })))
    act(() => void a.requestFocus())
    const input = q('in') as HTMLInputElement
    input.focus()
    const e = new KeyboardEvent('keydown', { keyCode: 65, key: 'a', cancelable: true, bubbles: true } as KeyboardEventInit)
    act(() => void input.dispatchEvent(e))
    expect(onKey).not.toHaveBeenCalled()
    const back = new KeyboardEvent('keydown', { keyCode: 27, key: 'Escape', cancelable: true, bubbles: true } as KeyboardEventInit)
    act(() => void input.dispatchEvent(back))
    expect(onKey).toHaveBeenCalledTimes(1)
  })

  it('stops listening when removed', () => {
    const onKey = vi.fn(() => false)
    const a = new FocusRequester()
    mount(h(FocusRoot, null, h(Focusable, { focus: { requester: a, onKey }, elementRef: at(0, 0) })))
    act(() => void a.requestFocus())
    mount(h('div'))
    key('keydown', 77)
    expect(onKey).not.toHaveBeenCalled()
  })

  it('a window blur forgets half-finished presses', () => {
    const onClick = vi.fn()
    const a = new FocusRequester()
    mount(h(FocusRoot, null, h(Focusable, { focus: { requester: a }, onClick, elementRef: at(0, 0) })))
    act(() => void a.requestFocus())
    key('keydown', 13)
    act(() => void window.dispatchEvent(new Event('blur')))
    key('keyup', 13)
    expect(onClick).not.toHaveBeenCalled()
  })
})

describe('state kept by the component', () => {
  it('useFocusRequester gives the same requester on every drawing', () => {
    const seen: FocusRequester[] = []
    function C() {
      seen.push(useFocusRequester())
      const [, set] = useState(0)
      return h('button', { onClick: () => set((n) => n + 1) })
    }
    mount(h(C))
    act(() => host.querySelector('button')!.click())
    expect(seen.length).toBeGreaterThan(1)
    expect(new Set(seen).size).toBe(1)
  })
})

describe('the wheel as steps of the remote', () => {
  it('a notch of a mouse wheel is one step down; a small nudge is none', () => {
    const w = new WheelSteps()
    expect(w.turn(0, 4, 0, 0)).toBe(null)
    expect(w.turn(0, 100, 0, 10)).toBe(Key.DPAD_DOWN)
  })

  it('steps no faster than a held arrow button, and keeps going while the wheel turns', () => {
    const w = new WheelSteps()
    const steps: number[] = []
    // A trackpad: a stream of small moves, one every 16 ms, for a second.
    for (let t = 0; t <= 1000; t += 16) if (w.turn(0, 30, 0, t) !== null) steps.push(t)
    expect(steps.length).toBeGreaterThanOrEqual(4)
    expect(steps.length).toBeLessThanOrEqual(5)
    for (let i = 1; i < steps.length; i++) expect(steps[i] - steps[i - 1]).toBeGreaterThanOrEqual(220)
  })

  it('sideways goes along the row, the other way goes back, lines count as much as pixels', () => {
    const w = new WheelSteps()
    expect(w.turn(120, 3, 0, 0)).toBe(Key.DPAD_RIGHT)
    expect(w.turn(-120, 0, 0, 400)).toBe(Key.DPAD_LEFT)
    expect(w.turn(0, -3, 1, 800)).toBe(Key.DPAD_UP)
  })

  it('turning the wheel straight back steps at once; changing from down to sideways keeps the pace', () => {
    const w = new WheelSteps()
    expect(w.turn(0, 100, 0, 0)).toBe(Key.DPAD_DOWN)
    expect(w.turn(0, 100, 0, 50)).toBe(null)
    expect(w.turn(0, -100, 0, 100)).toBe(Key.DPAD_UP)
    // A swipe that wobbles between down and sideways does not step faster for it.
    expect(w.turn(100, 0, 0, 150)).toBe(null)
    expect(w.turn(100, 0, 0, 260)).toBe(Key.DPAD_RIGHT)
  })

  it('what was left of one turn does not count for the next', () => {
    const w = new WheelSteps()
    expect(w.turn(0, 40, 0, 0)).toBe(null)
    // Half a second later: a new turn, starting from nothing.
    expect(w.turn(0, 40, 0, 500)).toBe(null)
    expect(w.turn(0, 40, 0, 516)).toBe(Key.DPAD_DOWN)
  })

  it('per swipe (a computer): a trackpad swipe with its whole run-out is one step', () => {
    const w = new WheelSteps(true)
    const steps: Array<[number, Key]> = []
    // The fingers speed up and leave; the trackpad's run-out goes on for a second, ever smaller.
    const swipe = [4, 12, 30, 60, 80, 70]
    for (let s = 50; s > 1; s *= 0.9) swipe.push(Math.round(s))
    swipe.forEach((d, i) => {
      const k = w.turn(0, d, 0, i * 16)
      if (k !== null) steps.push([i * 16, k])
    })
    expect(steps).toEqual([[32, Key.DPAD_DOWN]])
  })

  it('per swipe: a second swipe after a pause, or during the run-out, steps again; back steps at once', () => {
    const w = new WheelSteps(true)
    let t = 0
    const run = (moves: number[]) => moves.map((d) => w.turn(0, d, 0, (t += 16))).filter((k) => k !== null)
    expect(run([20, 40, 60, 40, 20, 10, 5, 2])).toEqual([Key.DPAD_DOWN])
    t += 400
    expect(run([20, 40, 60, 40, 20])).toEqual([Key.DPAD_DOWN])
    // The run-out of that one dies down, and a new flick comes on it without a pause.
    expect(run([10, 8, 6, 5, 4, 3, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 8, 25, 50, 60, 30, 10, 4])).toEqual([Key.DPAD_DOWN])
    expect(run([-50])).toEqual([Key.DPAD_UP])
    // Sideways: along the row, one tile a swipe.
    t += 400
    expect(w.turn(30, 0, 0, (t += 16))).toBe(null)
    expect(w.turn(60, 2, 0, (t += 16))).toBe(Key.DPAD_RIGHT)
    expect(w.turn(40, 0, 0, (t += 16))).toBe(null)
  })

  it("per swipe: each notch of a Mac's mouse wheel (a line) is a step, a small nudge is none", () => {
    const w = new WheelSteps(true)
    expect(w.turn(0, 40, 0, 0)).toBe(Key.DPAD_DOWN)
    expect(w.turn(0, 40, 0, 300)).toBe(Key.DPAD_DOWN)
    expect(w.turn(0, 1, 1, 600)).toBe(Key.DPAD_DOWN)
    expect(w.turn(0, 6, 0, 900)).toBe(null)
  })

  it('a wheel over the app moves the remote one tile', () => {
    mount(
      h(FocusRoot, null,
        h(Focusable, { 'data-testid': 'a', elementRef: at(0, 0) }),
        h(Focusable, { 'data-testid': 'b', elementRef: at(0, 200) }),
      ),
    )
    wakePointer()
    act(() => q('a').dispatchEvent(new MouseEvent('mouseover', { bubbles: true, screenX: 5, screenY: 5 })))
    expect(document.documentElement.hasAttribute('data-pointer')).toBe(false)
    act(() => {
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true }))
    })
    expect(q('b').hasAttribute('data-focused')).toBe(true)
    // A step is the remote's: the pointer sleeps and its arrow is put away, until it is moved for real.
    expect(document.documentElement.getAttribute('data-pointer')).toBe('off')
    act(() => q('a').dispatchEvent(new MouseEvent('mouseover', { bubbles: true, screenX: 7, screenY: 6 })))
    expect(q('b').hasAttribute('data-focused')).toBe(true)
    act(() => window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, screenX: 300, screenY: 300 })))
    expect(document.documentElement.hasAttribute('data-pointer')).toBe(false)
    act(() => q('a').dispatchEvent(new MouseEvent('mouseover', { bubbles: true, screenX: 302, screenY: 300 })))
    expect(q('a').hasAttribute('data-focused')).toBe(true)
  })
})
