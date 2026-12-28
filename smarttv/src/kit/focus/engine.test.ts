import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Key, type KeyEvent } from '../keys'
import { Cancel, FocusEngine, FocusNode, FocusRequester, LONG_PRESS_MS, type FocusProps, POINTER_WAKE_PX } from './engine'
import type { Rect } from './search'

const r = (left: number, top: number, w: number, h: number): Rect => ({ left, top, right: left + w, bottom: top + h })

let engine: FocusEngine

beforeEach(() => {
  engine = new FocusEngine()
  engine.root.measure = () => r(0, 0, 1920, 1080)
})

function tile(parent: FocusNode, rect: Rect, props: FocusProps = {}, opts: { onClick?: () => void; onLongClick?: () => void } = {}): FocusNode {
  const n = new FocusNode(engine, false)
  n.props = props
  n.measure = () => rect
  n.onClick = opts.onClick ?? null
  n.onLongClick = opts.onLongClick ?? null
  engine.attach(n, parent)
  return n
}

function group(parent: FocusNode, rect: Rect, props: FocusProps = {}): FocusNode {
  const n = new FocusNode(engine, true)
  n.props = props
  n.measure = () => rect
  engine.attach(n, parent)
  return n
}

const down = (key: Key, repeatCount = 0): KeyEvent => ({ key, action: 'down', repeatCount, eventTime: 0, keyCode: 0, native: null })
const up = (key: Key): KeyEvent => ({ key, action: 'up', repeatCount: 0, eventTime: 0, keyCode: 0, native: null })
const press = (key: Key) => {
  engine.dispatchKey(down(key))
  engine.dispatchKey(up(key))
}

describe('moving among siblings, then outwards', () => {
  it('moves along a row', () => {
    const row = group(engine.root, r(0, 0, 400, 100))
    const a = tile(row, r(0, 0, 100, 100))
    const b = tile(row, r(120, 0, 100, 100))
    const c = tile(row, r(240, 0, 100, 100))
    engine.requestFocus(a)
    expect(engine.moveFocus('right')).toBe(true)
    expect(engine.active).toBe(b)
    engine.moveFocus('right')
    expect(engine.active).toBe(c)
    expect(engine.moveFocus('right')).toBe(false)
    expect(engine.active).toBe(c)
    engine.moveFocus('left')
    expect(engine.active).toBe(b)
  })

  it('looks inside the group first even when a tile of another group is nearer', () => {
    // Group one is wide; a tile of group two sits inside its area, nearer to x1 than x0 is.
    const g1 = group(engine.root, r(0, 0, 600, 100))
    const x0 = tile(g1, r(0, 0, 100, 100))
    const x1 = tile(g1, r(500, 0, 100, 100))
    const g2 = group(engine.root, r(250, 0, 100, 100))
    const y = tile(g2, r(250, 0, 100, 100))
    engine.requestFocus(x1)
    engine.moveFocus('left')
    expect(engine.active).toBe(x0)
    expect(engine.active).not.toBe(y)
  })

  it('goes outwards, into the nearest group, when the group has nothing further that way', () => {
    const g1 = group(engine.root, r(0, 0, 220, 100))
    const x0 = tile(g1, r(0, 0, 100, 100))
    const x1 = tile(g1, r(120, 0, 100, 100))
    const g2 = group(engine.root, r(300, 0, 220, 100))
    const y0 = tile(g2, r(300, 0, 100, 100))
    tile(g2, r(420, 0, 100, 100))
    engine.requestFocus(x1)
    engine.moveFocus('right')
    expect(engine.active).toBe(y0)
    engine.moveFocus('left')
    expect(engine.active).toBe(x1)
    void x0
  })

  it('goes down from a row into the nearest tile of the row below', () => {
    const g1 = group(engine.root, r(0, 0, 220, 100))
    tile(g1, r(0, 0, 100, 100))
    const x1 = tile(g1, r(120, 0, 100, 100))
    const g2 = group(engine.root, r(0, 200, 220, 100))
    tile(g2, r(0, 200, 100, 100))
    const y1 = tile(g2, r(120, 200, 100, 100))
    engine.requestFocus(x1)
    engine.moveFocus('down')
    expect(engine.active).toBe(y1)
  })

  it('when the nearest group has no tile that takes focus, it tries the next best', () => {
    const g1 = group(engine.root, r(0, 0, 100, 100))
    const a = tile(g1, r(0, 0, 100, 100))
    const empty = group(engine.root, r(200, 0, 100, 100))
    const blocked = tile(empty, r(200, 0, 100, 100), { canFocus: false })
    const far = tile(engine.root, r(500, 0, 100, 100))
    engine.requestFocus(a)
    engine.moveFocus('right')
    expect(engine.active).toBe(far)
    void blocked
  })

  it('does nothing when nowhere is focused: it enters the screen from the left', () => {
    const a = tile(engine.root, r(0, 0, 100, 100))
    tile(engine.root, r(200, 0, 100, 100))
    expect(engine.active).toBeNull()
    expect(engine.moveFocus('right')).toBe(true)
    expect(engine.active).toBe(a)
  })
})

describe('custom neighbours and Cancel', () => {
  it('a tile can send an arrow to a requester', () => {
    const target = new FocusRequester()
    const a = tile(engine.root, r(0, 0, 100, 100))
    const far = tile(engine.root, r(1000, 900, 100, 100))
    target.nodes.push(far)
    const b = tile(engine.root, r(200, 0, 100, 100), { right: target })
    engine.requestFocus(b)
    engine.moveFocus('right')
    expect(engine.active).toBe(far)
    engine.requestFocus(a)
    void a
  })

  it('Cancel keeps the remote where it is', () => {
    const a = tile(engine.root, r(0, 0, 100, 100), { right: Cancel })
    const b = tile(engine.root, r(200, 0, 100, 100))
    engine.requestFocus(a)
    expect(engine.moveFocus('right')).toBe(false)
    expect(engine.active).toBe(a)
    // Other directions still use the search.
    expect(engine.active).not.toBe(b)
    engine.requestFocus(b)
    expect(engine.moveFocus('left')).toBe(true)
    expect(engine.active).toBe(a)
  })

  it('a custom neighbour is used for that direction only', () => {
    const t = new FocusRequester()
    const x = tile(engine.root, r(0, 500, 100, 100))
    t.nodes.push(x)
    const a = tile(engine.root, r(0, 0, 100, 100), { down: t })
    const b = tile(engine.root, r(200, 0, 100, 100))
    engine.requestFocus(a)
    engine.moveFocus('right')
    expect(engine.active).toBe(b)
  })

  it('a requester without a live tile refuses', () => {
    const t = new FocusRequester()
    const a = tile(engine.root, r(0, 0, 100, 100), { right: t })
    tile(engine.root, r(200, 0, 100, 100))
    engine.requestFocus(a)
    expect(engine.moveFocus('right')).toBe(false)
    expect(engine.active).toBe(a)
  })
})

describe('enter and exit', () => {
  function nested(log: string[]) {
    const outer = group(engine.root, r(0, 0, 500, 500), {
      enter: (d) => (log.push('enter outer ' + d), undefined),
      exit: (d) => (log.push('exit outer ' + d), undefined),
    })
    const inner = group(outer, r(0, 0, 300, 300), {
      enter: (d) => (log.push('enter inner ' + d), undefined),
      exit: (d) => (log.push('exit inner ' + d), undefined),
    })
    const deep = tile(inner, r(0, 0, 100, 100))
    const deep2 = tile(inner, r(150, 0, 100, 100))
    const side = tile(outer, r(350, 0, 100, 100))
    const out = tile(engine.root, r(700, 0, 100, 100))
    return { outer, inner, deep, deep2, side, out }
  }

  it('entering runs the groups from the outermost inwards', () => {
    const log: string[] = []
    const n = nested(log)
    engine.requestFocus(n.out)
    log.length = 0
    n.deep.requestFocus('left')
    expect(log).toEqual(['enter outer left', 'enter inner left'])
  })

  it('leaving runs the groups from the innermost outwards', () => {
    const log: string[] = []
    const n = nested(log)
    engine.requestFocus(n.deep)
    log.length = 0
    n.out.requestFocus('right')
    expect(log).toEqual(['exit inner right', 'exit outer right'])
  })

  it('moving inside one group runs neither', () => {
    const log: string[] = []
    const n = nested(log)
    engine.requestFocus(n.deep)
    log.length = 0
    engine.moveFocus('right')
    expect(engine.active).toBe(n.deep2)
    expect(log).toEqual([])
  })

  it('moving to a tile in the outer group only leaves the inner group', () => {
    const log: string[] = []
    const n = nested(log)
    engine.requestFocus(n.deep2)
    log.length = 0
    engine.moveFocus('right')
    expect(engine.active).toBe(n.side)
    expect(log).toEqual(['exit inner right'])
  })

  it('exit can return Cancel to hold the remote in', () => {
    const inside = group(engine.root, r(0, 0, 100, 100), { exit: () => Cancel })
    const a = tile(inside, r(0, 0, 100, 100))
    const out = tile(engine.root, r(300, 0, 100, 100))
    engine.requestFocus(a)
    expect(engine.moveFocus('right')).toBe(false)
    expect(engine.active).toBe(a)
    expect(out.requestFocus()).toBe(false)
    expect(engine.active).toBe(a)
  })

  it('exit can send the remote to another requester', () => {
    const target = new FocusRequester()
    const elsewhere = tile(engine.root, r(900, 900, 100, 100))
    target.nodes.push(elsewhere)
    const inside = group(engine.root, r(0, 0, 100, 100), { exit: () => target })
    const a = tile(inside, r(0, 0, 100, 100))
    tile(engine.root, r(300, 0, 100, 100))
    engine.requestFocus(a)
    engine.moveFocus('right')
    expect(engine.active).toBe(elsewhere)
  })

  it('enter can redirect to a requester inside the group', () => {
    const second = new FocusRequester()
    const g = group(engine.root, r(0, 0, 400, 100), { enter: () => second })
    tile(g, r(0, 0, 100, 100))
    const b = tile(g, r(200, 0, 100, 100))
    second.nodes.push(b)
    const out = tile(engine.root, r(600, 0, 100, 100))
    engine.requestFocus(out)
    engine.moveFocus('left')
    expect(engine.active).toBe(b)
  })

  it('enter can refuse with Cancel', () => {
    const g = group(engine.root, r(0, 0, 100, 100), { enter: () => Cancel })
    tile(g, r(0, 0, 100, 100))
    const out = tile(engine.root, r(300, 0, 100, 100))
    engine.requestFocus(out)
    expect(engine.moveFocus('left')).toBe(false)
    expect(engine.active).toBe(out)
    expect(g.requestFocus()).toBe(false)
  })

  it('an enter that redirects to a tile in its own group does not ask itself again', () => {
    const calls = vi.fn()
    const target = new FocusRequester()
    const g = group(engine.root, r(0, 0, 400, 100), { enter: () => (calls(), target) })
    const a = tile(g, r(0, 0, 100, 100))
    target.nodes.push(a)
    expect(g.requestFocus()).toBe(true)
    expect(calls).toHaveBeenCalledTimes(1)
    expect(engine.active).toBe(a)
  })

  it('a custom enter returning undefined falls back to the default choice', () => {
    const g = group(engine.root, r(0, 0, 400, 100), { enter: () => undefined })
    const a = tile(g, r(0, 0, 100, 100))
    tile(g, r(200, 0, 100, 100))
    expect(g.requestFocus()).toBe(true)
    expect(engine.active).toBe(a)
  })
})

describe('entering a group by its corner', () => {
  function grid2x2() {
    const g = group(engine.root, r(100, 100, 220, 220))
    const tl = tile(g, r(100, 100, 100, 100))
    const tr = tile(g, r(220, 100, 100, 100))
    const bl = tile(g, r(100, 220, 100, 100))
    const br = tile(g, r(220, 220, 100, 100))
    return { g, tl, tr, bl, br }
  }

  it('from code or from the left: the top-left tile', () => {
    const { g, tl } = grid2x2()
    g.requestFocus()
    expect(engine.active).toBe(tl)
  })

  it('pressing right or down into the group: the tile nearest the top-left corner', () => {
    const { g, tl } = grid2x2()
    g.requestFocus('right')
    expect(engine.active).toBe(tl)
    engine.clearFocus()
    g.requestFocus('down')
    expect(engine.active).toBe(tl)
  })

  it('pressing left or up into the group: the tile nearest the bottom-right corner', () => {
    const { g, br } = grid2x2()
    g.requestFocus('left')
    expect(engine.active).toBe(br)
    engine.clearFocus()
    g.requestFocus('up')
    expect(engine.active).toBe(br)
  })

  it('an arrow into a group from outside searches its tiles from where the remote was, not from a corner', () => {
    const { tr, tl } = grid2x2()
    const lone = tile(engine.root, r(600, 100, 100, 100))
    engine.requestFocus(lone)
    engine.moveFocus('left')
    expect(engine.active).toBe(tr)
    engine.clearFocus()
    const above = tile(engine.root, r(100, 0, 100, 50))
    engine.requestFocus(above)
    engine.moveFocus('down')
    expect(engine.active).toBe(tl)
  })

  it('a group with one tile gives that tile; an empty group gives nothing', () => {
    const g = group(engine.root, r(0, 0, 100, 100))
    expect(g.requestFocus()).toBe(false)
    const only = tile(g, r(0, 0, 100, 100))
    expect(g.requestFocus()).toBe(true)
    expect(engine.active).toBe(only)
  })

  it('looks through nested groups and skips tiles that cannot focus', () => {
    const g = group(engine.root, r(0, 0, 400, 100))
    tile(g, r(0, 0, 100, 100), { canFocus: false })
    const inner = group(g, r(150, 0, 200, 100))
    const t = tile(inner, r(150, 0, 100, 100))
    expect(g.requestFocus()).toBe(true)
    expect(engine.active).toBe(t)
  })

  it('skips children that are not on screen (no rectangle)', () => {
    const g = group(engine.root, r(0, 0, 400, 100))
    const hidden = tile(g, r(0, 0, 100, 100))
    hidden.measure = () => null
    const shown = tile(g, r(200, 0, 100, 100))
    g.requestFocus()
    expect(engine.active).toBe(shown)
  })
})

describe('canFocus, requestFocus and removal', () => {
  it('a tile with canFocus false cannot be asked for focus and is skipped by arrows', () => {
    const a = tile(engine.root, r(0, 0, 100, 100))
    const off = tile(engine.root, r(150, 0, 100, 100), { canFocus: false })
    const c = tile(engine.root, r(300, 0, 100, 100))
    expect(off.requestFocus()).toBe(false)
    engine.requestFocus(a)
    engine.moveFocus('right')
    expect(engine.active).toBe(c)
  })

  it('a node that is not attached cannot take focus', () => {
    const g = group(engine.root, r(0, 0, 100, 100))
    const a = tile(g, r(0, 0, 100, 100))
    engine.detach(g)
    expect(a.requestFocus()).toBe(false)
  })

  it('requestFocus on the focused tile succeeds without any event', () => {
    const a = tile(engine.root, r(0, 0, 100, 100))
    engine.requestFocus(a)
    const moved = vi.fn()
    engine.onMove(moved)
    expect(engine.requestFocus(a)).toBe(true)
    expect(moved).not.toHaveBeenCalled()
  })

  it('removing the focused tile leaves the remote nowhere, and tells the listeners', () => {
    const g = group(engine.root, r(0, 0, 100, 100))
    const a = tile(g, r(0, 0, 100, 100))
    const b = tile(engine.root, r(300, 0, 100, 100))
    engine.requestFocus(a)
    const moved = vi.fn()
    engine.onMove(moved)
    engine.detach(a)
    expect(engine.active).toBeNull()
    expect(a.isFocused).toBe(false)
    expect(g.hasFocus).toBe(false)
    expect(moved).toHaveBeenCalledWith(null, a)
    // And the next arrow brings it back in.
    engine.moveFocus('right')
    expect(engine.active).toBe(b)
  })

  it('removing a group around the focused tile does the same', () => {
    const g = group(engine.root, r(0, 0, 100, 100))
    const a = tile(g, r(0, 0, 100, 100))
    engine.requestFocus(a)
    engine.detach(g)
    expect(engine.active).toBeNull()
  })

  it('removing another tile keeps the focus', () => {
    const a = tile(engine.root, r(0, 0, 100, 100))
    const b = tile(engine.root, r(200, 0, 100, 100))
    engine.requestFocus(a)
    engine.detach(b)
    expect(engine.active).toBe(a)
  })

  it('the focused tile and all its groups get isFocused / hasFocus, and lose them again', () => {
    const outer = group(engine.root, r(0, 0, 500, 100))
    const inner = group(outer, r(0, 0, 300, 100))
    const a = tile(inner, r(0, 0, 100, 100))
    const b = tile(engine.root, r(700, 0, 100, 100))
    const states: string[] = []
    a.props = { onFocusChanged: (s) => states.push(`a ${s.isFocused} ${s.hasFocus}`) }
    inner.props = { onFocusChanged: (s) => states.push(`inner ${s.isFocused} ${s.hasFocus}`) }
    engine.requestFocus(a)
    expect([a.isFocused, a.hasFocus, inner.isFocused, inner.hasFocus, outer.hasFocus]).toEqual([true, true, false, true, true])
    engine.requestFocus(b)
    expect([a.isFocused, a.hasFocus, inner.hasFocus, outer.hasFocus, b.isFocused]).toEqual([false, false, false, false, true])
    expect(states).toEqual(['inner false true', 'a true true', 'a false false', 'inner false false'])
  })

  it('a requester finds its tile, and reports hasFocus', () => {
    const req = new FocusRequester()
    const a = tile(engine.root, r(0, 0, 100, 100))
    req.nodes.push(a)
    expect(req.hasFocus).toBe(false)
    expect(req.requestFocus()).toBe(true)
    expect(req.hasFocus).toBe(true)
    expect(new FocusRequester().requestFocus()).toBe(false)
  })

  it('a requester on two tiles takes the first that works', () => {
    const req = new FocusRequester()
    const off = tile(engine.root, r(0, 0, 100, 100), { canFocus: false })
    const on = tile(engine.root, r(200, 0, 100, 100))
    req.nodes.push(off, on)
    req.requestFocus()
    expect(engine.active).toBe(on)
  })

  it('writes data-focused and data-has-focus onto the elements', () => {
    const el = { attrs: new Set<string>(), setAttribute(n: string) { this.attrs.add(n) }, removeAttribute(n: string) { this.attrs.delete(n) } }
    const a = tile(engine.root, r(0, 0, 100, 100))
    a.element = el as unknown as HTMLElement
    engine.requestFocus(a)
    expect(Array.from(el.attrs).sort()).toEqual(['data-focused', 'data-has-focus'])
    engine.clearFocus()
    expect(el.attrs.size).toBe(0)
  })
})

describe('keys: order of handlers', () => {
  it('preview handlers go from the outside in, then key handlers from the tile outwards', () => {
    const log: string[] = []
    const outer = group(engine.root, r(0, 0, 500, 500), { onPreviewKey: () => (log.push('preview outer'), false), onKey: () => (log.push('key outer'), false) })
    const inner = group(outer, r(0, 0, 300, 300), { onPreviewKey: () => (log.push('preview inner'), false), onKey: () => (log.push('key inner'), false) })
    const a = tile(inner, r(0, 0, 100, 100), { onPreviewKey: () => (log.push('preview tile'), false), onKey: () => (log.push('key tile'), false) })
    engine.requestFocus(a)
    engine.dispatchKey(down(Key.INFO))
    expect(log).toEqual(['preview outer', 'preview inner', 'preview tile', 'key tile', 'key inner', 'key outer'])
  })

  it('a preview handler that takes the key stops everything after it', () => {
    const log: string[] = []
    const outer = group(engine.root, r(0, 0, 500, 500), { onPreviewKey: () => (log.push('preview outer'), true), onKey: () => (log.push('key outer'), false) })
    const a = tile(outer, r(0, 0, 100, 100), { onPreviewKey: () => (log.push('preview tile'), false) })
    engine.requestFocus(a)
    expect(engine.dispatchKey(down(Key.DPAD_RIGHT))).toBe(true)
    expect(log).toEqual(['preview outer'])
  })

  it('a key handler that takes the key stops the arrow from moving', () => {
    const a = tile(engine.root, r(0, 0, 100, 100), { onKey: () => true })
    const b = tile(engine.root, r(200, 0, 100, 100))
    engine.requestFocus(a)
    engine.dispatchKey(down(Key.DPAD_RIGHT))
    expect(engine.active).toBe(a)
    expect(b.isFocused).toBe(false)
  })

  it('returning void or false lets the key go on to the default', () => {
    const a = tile(engine.root, r(0, 0, 100, 100), { onKey: () => undefined, onPreviewKey: () => false })
    const b = tile(engine.root, r(200, 0, 100, 100))
    engine.requestFocus(a)
    engine.dispatchKey(down(Key.DPAD_RIGHT))
    expect(engine.active).toBe(b)
  })

  it('with nothing focused only the root sees the keys', () => {
    const seen = vi.fn(() => true)
    engine.root.props = { onKey: seen }
    expect(engine.dispatchKey(down(Key.INFO))).toBe(true)
    expect(seen).toHaveBeenCalledTimes(1)
  })

  it('a key nobody wants is not taken', () => {
    expect(engine.dispatchKey(down(Key.INFO))).toBe(false)
    expect(engine.dispatchKey(up(Key.INFO))).toBe(false)
  })
})

describe('arrows', () => {
  it('move on key-down, also while held (repeat), and are swallowed on key-up', () => {
    const a = tile(engine.root, r(0, 0, 100, 100))
    const b = tile(engine.root, r(200, 0, 100, 100))
    const c = tile(engine.root, r(400, 0, 100, 100))
    engine.requestFocus(a)
    expect(engine.dispatchKey(down(Key.DPAD_RIGHT, 0))).toBe(true)
    expect(engine.active).toBe(b)
    engine.dispatchKey(down(Key.DPAD_RIGHT, 1))
    expect(engine.active).toBe(c)
    expect(engine.dispatchKey(up(Key.DPAD_RIGHT))).toBe(true)
    expect(engine.active).toBe(c)
  })
})

describe('OK key', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('clicks on key-up, not on key-down', () => {
    const onClick = vi.fn()
    const a = tile(engine.root, r(0, 0, 100, 100), {}, { onClick })
    engine.requestFocus(a)
    engine.dispatchKey(down(Key.DPAD_CENTER))
    expect(onClick).not.toHaveBeenCalled()
    engine.dispatchKey(up(Key.DPAD_CENTER))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('holding OK on a tile without long press still clicks once, on release', () => {
    const onClick = vi.fn()
    const a = tile(engine.root, r(0, 0, 100, 100), {}, { onClick })
    engine.requestFocus(a)
    engine.dispatchKey(down(Key.DPAD_CENTER, 0))
    vi.advanceTimersByTime(2000)
    engine.dispatchKey(down(Key.DPAD_CENTER, 1))
    engine.dispatchKey(down(Key.DPAD_CENTER, 2))
    engine.dispatchKey(up(Key.DPAD_CENTER))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('a long press fires at 400 ms while held, and letting go is then no click', () => {
    const onClick = vi.fn()
    const onLongClick = vi.fn()
    const a = tile(engine.root, r(0, 0, 100, 100), {}, { onClick, onLongClick })
    engine.requestFocus(a)
    engine.dispatchKey(down(Key.DPAD_CENTER))
    vi.advanceTimersByTime(LONG_PRESS_MS - 1)
    expect(onLongClick).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onLongClick).toHaveBeenCalledTimes(1)
    engine.dispatchKey(down(Key.DPAD_CENTER, 1)) // key repeats must not restart anything
    vi.advanceTimersByTime(2000)
    expect(onLongClick).toHaveBeenCalledTimes(1)
    expect(engine.dispatchKey(up(Key.DPAD_CENTER))).toBe(true)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('a short press on a tile with long press is a click and no long press', () => {
    const onClick = vi.fn()
    const onLongClick = vi.fn()
    const a = tile(engine.root, r(0, 0, 100, 100), {}, { onClick, onLongClick })
    engine.requestFocus(a)
    engine.dispatchKey(down(Key.DPAD_CENTER))
    vi.advanceTimersByTime(399)
    engine.dispatchKey(up(Key.DPAD_CENTER))
    vi.advanceTimersByTime(1000)
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(onLongClick).not.toHaveBeenCalled()
  })

  it('moving away during the press cancels both', () => {
    const onClick = vi.fn()
    const onLongClick = vi.fn()
    const a = tile(engine.root, r(0, 0, 100, 100), {}, { onClick, onLongClick })
    const b = tile(engine.root, r(200, 0, 100, 100))
    engine.requestFocus(a)
    engine.dispatchKey(down(Key.DPAD_CENTER))
    engine.requestFocus(b)
    vi.advanceTimersByTime(1000)
    engine.dispatchKey(up(Key.DPAD_CENTER))
    expect(onLongClick).not.toHaveBeenCalled()
    expect(onClick).not.toHaveBeenCalled()
  })

  it('removing the tile during the press cancels the timer', () => {
    const onLongClick = vi.fn()
    const a = tile(engine.root, r(0, 0, 100, 100), {}, { onLongClick })
    engine.requestFocus(a)
    engine.dispatchKey(down(Key.DPAD_CENTER))
    engine.detach(a)
    vi.advanceTimersByTime(1000)
    expect(onLongClick).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a key-up without a key-down on this tile is not a click', () => {
    const onClick = vi.fn()
    const a = tile(engine.root, r(0, 0, 100, 100), {}, { onClick })
    engine.requestFocus(a)
    expect(engine.dispatchKey(up(Key.DPAD_CENTER))).toBe(false)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('the second press after a long press works again', () => {
    const onClick = vi.fn()
    const onLongClick = vi.fn()
    const a = tile(engine.root, r(0, 0, 100, 100), {}, { onClick, onLongClick })
    engine.requestFocus(a)
    engine.dispatchKey(down(Key.DPAD_CENTER))
    vi.advanceTimersByTime(500)
    engine.dispatchKey(up(Key.DPAD_CENTER))
    press(Key.DPAD_CENTER)
    expect(onLongClick).toHaveBeenCalledTimes(1)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('resetKeys forgets a half-finished press', () => {
    const onClick = vi.fn()
    const onLongClick = vi.fn()
    const a = tile(engine.root, r(0, 0, 100, 100), {}, { onClick, onLongClick })
    engine.requestFocus(a)
    engine.dispatchKey(down(Key.DPAD_CENTER))
    engine.resetKeys()
    vi.advanceTimersByTime(1000)
    engine.dispatchKey(up(Key.DPAD_CENTER))
    expect(onLongClick).not.toHaveBeenCalled()
    expect(onClick).not.toHaveBeenCalled()
  })

  it('OK with nothing focused does nothing', () => {
    expect(() => press(Key.DPAD_CENTER)).not.toThrow()
  })
})

describe('Back', () => {
  it('acts when the key is let go, once, however long it was held', () => {
    const onBack = vi.fn(() => true)
    engine.onBack = onBack
    engine.dispatchKey(down(Key.BACK, 0))
    expect(onBack).not.toHaveBeenCalled()
    engine.dispatchKey(down(Key.BACK, 1))
    engine.dispatchKey(down(Key.BACK, 2))
    engine.dispatchKey(up(Key.BACK))
    expect(onBack).toHaveBeenCalledTimes(1)
    engine.dispatchKey(up(Key.BACK))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('a key-up without an earlier key-down does nothing (the key went down in another screen)', () => {
    const onBack = vi.fn(() => true)
    engine.onBack = onBack
    expect(engine.dispatchKey(up(Key.BACK))).toBe(false)
    expect(onBack).not.toHaveBeenCalled()
  })

  it('a key handler can take Back first', () => {
    const onBack = vi.fn(() => true)
    engine.onBack = onBack
    const a = tile(engine.root, r(0, 0, 100, 100), { onKey: (e) => e.key === Key.BACK })
    engine.requestFocus(a)
    engine.dispatchKey(down(Key.BACK))
    engine.dispatchKey(up(Key.BACK))
    expect(onBack).not.toHaveBeenCalled()
  })

  it('resetKeys forgets the key-down', () => {
    const onBack = vi.fn(() => true)
    engine.onBack = onBack
    engine.dispatchKey(down(Key.BACK))
    engine.resetKeys()
    engine.dispatchKey(up(Key.BACK))
    expect(onBack).not.toHaveBeenCalled()
  })
})

/** The pointer has been moved for real: it is in use (it starts asleep, and sleeps after every button of the remote). */
function wakePointer(): void {
  engine.pointerMoved(900, 900)
  engine.pointerMoved(960, 960)
}

describe('pointer (Magic Remote)', () => {
  it('pointerEnter focuses a tile that can focus', () => {
    const a = tile(engine.root, r(0, 0, 100, 100))
    const off = tile(engine.root, r(200, 0, 100, 100), { canFocus: false })
    engine.pointerEnter(a)
    expect(engine.active).toBe(a)
    engine.pointerEnter(off)
    expect(engine.active).toBe(a)
  })

  it('pointerEnter ignores a tile that is no longer attached', () => {
    const g = group(engine.root, r(0, 0, 100, 100))
    const a = tile(g, r(0, 0, 100, 100))
    engine.detach(g)
    engine.pointerEnter(a)
    expect(engine.active).toBeNull()
  })

  it('counts only when the pointer itself moved, and says that the move came from the pointer', () => {
    wakePointer()
    const a = tile(engine.root, r(0, 0, 100, 100))
    const b = tile(engine.root, r(200, 0, 100, 100))
    const moves: Array<[string, boolean]> = []
    engine.onMove((to) => moves.push([to === a ? 'a' : to === b ? 'b' : '-', engine.byPointer]))
    engine.pointerAt(a, 100, 100)
    expect(engine.active).toBe(a)
    // The row slid and another tile lies under the resting pointer: not a move.
    engine.pointerAt(b, 100, 100)
    expect(engine.active).toBe(a)
    engine.pointerAt(b, 101, 100)
    expect(engine.active).toBe(b)
    expect(moves).toEqual([['a', true], ['b', true]])
    expect(engine.byPointer).toBe(false)
    // A step of the remote does not come from the pointer.
    engine.moveFocus('left')
    expect(moves[moves.length - 1]).toEqual(['a', false])
  })

  it('lands on the very tile pointed at, where a row would send the remote to the tile it was on before', () => {
    wakePointer()
    const above = tile(engine.root, r(0, 0, 100, 100))
    const remembered = new FocusRequester()
    const row = group(engine.root, r(0, 200, 400, 100), { enter: () => remembered })
    const first = tile(row, r(0, 200, 100, 100))
    remembered.nodes.push(first)
    const third = tile(row, r(200, 200, 100, 100))
    const onClick = vi.fn()
    third.onClick = onClick
    engine.requestFocus(above)
    // The remote, coming down into the row, lands where it was: the first tile.
    engine.moveFocus('down')
    expect(engine.active).toBe(first)
    engine.requestFocus(above)
    // The pointer lands where it points, and a click there is a click on that tile.
    engine.pointerAt(third, 250, 250)
    expect(engine.active).toBe(third)
    engine.requestFocus(above)
    engine.pointerClick(third)
    expect(engine.active).toBe(third)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('does not leave a group that holds the remote in, nor enter one that keeps it out', () => {
    wakePointer()
    const panel = group(engine.root, r(0, 0, 100, 100), { exit: () => Cancel })
    const inPanel = tile(panel, r(0, 0, 100, 100))
    const behind = tile(engine.root, r(300, 0, 100, 100))
    const closed = group(engine.root, r(0, 300, 100, 100), { enter: () => Cancel })
    const inClosed = tile(closed, r(0, 300, 100, 100))
    engine.requestFocus(inPanel)
    engine.pointerAt(behind, 350, 50)
    expect(engine.active).toBe(inPanel)
    engine.pointerAt(inClosed, 50, 350)
    expect(engine.active).toBe(inPanel)
  })

  it('a row sending the remote elsewhere on the way out does not move the pointer either', () => {
    wakePointer()
    const elsewhere = new FocusRequester()
    const rail = group(engine.root, r(0, 0, 100, 400), { exit: () => elsewhere })
    const inRail = tile(rail, r(0, 0, 100, 100))
    elsewhere.nodes.push(tile(engine.root, r(200, 0, 100, 100)))
    const pointed = tile(engine.root, r(400, 0, 100, 100))
    engine.requestFocus(inRail)
    engine.pointerAt(pointed, 450, 50)
    expect(engine.active).toBe(pointed)
  })

  it('pointerClick focuses and clicks, at once', () => {
    wakePointer()
    const onClick = vi.fn()
    const a = tile(engine.root, r(0, 0, 100, 100), {}, { onClick })
    const b = tile(engine.root, r(200, 0, 100, 100))
    engine.requestFocus(b)
    engine.pointerClick(a)
    expect(engine.active).toBe(a)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('pointerClick on a tile that cannot focus does not click', () => {
    wakePointer()
    const onClick = vi.fn()
    const off = tile(engine.root, r(0, 0, 100, 100), { canFocus: false }, { onClick })
    engine.pointerClick(off)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('pointerClick is refused when an exit handler holds the remote in', () => {
    wakePointer()
    const onClick = vi.fn()
    const inside = group(engine.root, r(0, 0, 100, 100), { exit: () => Cancel })
    const a = tile(inside, r(0, 0, 100, 100))
    const other = tile(engine.root, r(300, 0, 100, 100), {}, { onClick })
    engine.requestFocus(a)
    engine.pointerClick(other)
    expect(onClick).not.toHaveBeenCalled()
  })
  it('starts asleep: a pointer that only lies over the page does not take the selection', () => {
    const a = tile(engine.root, r(0, 0, 100, 100))
    const b = tile(engine.root, r(200, 0, 100, 100))
    engine.requestFocus(a)
    expect(engine.pointerAwake).toBe(false)
    // The browser reports the tile under a pointer that was never moved.
    engine.pointerAt(b, 250, 50)
    expect(engine.active).toBe(a)
    // A hand that trembles.
    engine.pointerAt(b, 252, 51)
    engine.pointerAt(b, 258, 55)
    expect(engine.active).toBe(a)
    expect(engine.pointerAwake).toBe(false)
    // Moved for real.
    engine.pointerAt(b, 250 + POINTER_WAKE_PX, 50)
    expect(engine.active).toBe(b)
    expect(engine.pointerAwake).toBe(true)
  })

  it('a button of the remote puts the pointer to sleep until it is really moved away', () => {
    const a = tile(engine.root, r(0, 0, 100, 100))
    const b = tile(engine.root, r(0, 200, 100, 100))
    const c = tile(engine.root, r(0, 400, 100, 100))
    const awake: boolean[] = []
    engine.onPointerAwake = (w) => awake.push(w)
    wakePointer()
    engine.pointerAt(a, 50, 50)
    expect(engine.active).toBe(a)
    engine.handleKey(down(Key.DPAD_DOWN))
    engine.handleKey(up(Key.DPAD_DOWN))
    expect(engine.active).toBe(b)
    expect(engine.pointerAwake).toBe(false)
    // The page slid: tile c now lies under the pointer, which did not move.
    engine.pointerAt(c, 50, 50)
    expect(engine.active).toBe(b)
    // The hand trembles on the mouse.
    engine.pointerAt(c, 52, 51)
    engine.pointerAt(c, 49, 47)
    expect(engine.active).toBe(b)
    // Moved away from where it lay: it counts again, on the tile it is over.
    engine.pointerAt(c, 50, 50 + POINTER_WAKE_PX)
    expect(engine.active).toBe(c)
    expect(awake).toEqual([true, false, true])
  })

  it('knows where the pointer lies also when it last moved over nothing that takes focus', () => {
    const a = tile(engine.root, r(0, 0, 100, 100))
    const b = tile(engine.root, r(200, 0, 100, 100))
    wakePointer()
    engine.requestFocus(a)
    // Over the empty part of the page: only the root hears of it.
    engine.pointerMoved(700, 300)
    // A row slid a tile under the resting pointer: the browser reports it at that same place.
    engine.pointerAt(b, 700, 300)
    expect(engine.active).toBe(a)
    engine.pointerAt(b, 701, 300)
    expect(engine.active).toBe(b)
  })

  it('a click while the pointer sleeps only brings it back; the next one clicks', () => {
    const onClick = vi.fn()
    const a = tile(engine.root, r(0, 0, 100, 100))
    const b = tile(engine.root, r(200, 0, 100, 100), {}, { onClick })
    wakePointer()
    engine.requestFocus(a)
    engine.handleKey(down(Key.DPAD_UP))
    engine.handleKey(up(Key.DPAD_UP))
    engine.pointerClick(b)
    expect(engine.active).toBe(b)
    expect(onClick).not.toHaveBeenCalled()
    expect(engine.pointerAwake).toBe(true)
    engine.pointerClick(b)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('a right click is a long press of OK; while the pointer sleeps it only brings it back', () => {
    const onLongClick = vi.fn()
    const a = tile(engine.root, r(0, 0, 100, 100))
    const b = tile(engine.root, r(200, 0, 100, 100), {}, { onLongClick })
    const plain = tile(engine.root, r(400, 0, 100, 100))
    wakePointer()
    engine.requestFocus(a)
    engine.handleKey(down(Key.DPAD_UP))
    engine.handleKey(up(Key.DPAD_UP))
    expect(engine.pointerLongClick(b)).toBe(false)
    expect(engine.active).toBe(b)
    expect(onLongClick).not.toHaveBeenCalled()
    expect(engine.pointerLongClick(b)).toBe(true)
    expect(onLongClick).toHaveBeenCalledTimes(1)
    // A tile without a long press: selected, nothing more.
    expect(engine.pointerLongClick(plain)).toBe(false)
    expect(engine.active).toBe(plain)
  })

  it("a key pressed by the pointer's own control leaves it awake; the remote's puts it to sleep", () => {
    const a = tile(engine.root, r(0, 0, 100, 100))
    const b = tile(engine.root, r(200, 0, 100, 100))
    wakePointer()
    engine.requestFocus(a)
    engine.handleKey(down(Key.DPAD_RIGHT), true)
    engine.handleKey(up(Key.DPAD_RIGHT), true)
    expect(engine.active).toBe(b)
    expect(engine.pointerAwake).toBe(true)
    engine.handleKey(down(Key.DPAD_LEFT))
    engine.handleKey(up(Key.DPAD_LEFT))
    expect(engine.active).toBe(a)
    expect(engine.pointerAwake).toBe(false)
  })

  it('holdsScroll: lists hold still for the pointer, and outside the one list the arrow of a row steps', () => {
    // Stand-ins for a page's elements: the page holds the row, the row holds its list.
    type Box = { inside: Box | null; contains(other: Box): boolean }
    const box = (inside: Box | null): Box => ({
      inside,
      contains(other) {
        for (let at: Box | null = other; at; at = at.inside) if (at === this) return true
        return false
      },
    })
    const as = (b: Box) => b as unknown as Element
    const outerBox = box(null)
    const rowBox = box(outerBox)
    const [outer, row, list] = [as(outerBox), as(rowBox), as(box(rowBox))]
    expect(engine.holdsScroll(outer)).toBe(false)
    engine.scrollsOnlyIn = row
    expect(engine.holdsScroll(list)).toBe(false)
    expect(engine.holdsScroll(row)).toBe(false)
    expect(engine.holdsScroll(outer)).toBe(true)
    expect(engine.holdsScroll(null)).toBe(true)
    engine.scrollsOnlyIn = null
    engine.byPointer = true
    expect(engine.holdsScroll(list)).toBe(true)
    engine.byPointer = false
  })

  it("a computer's mouse only lights up what it passes over; a click selects and presses at once", () => {
    engine.mouse = 'computer'
    // Stand-ins for the tiles' elements: which carry the light (data-hover).
    const lit = new Set<string>()
    const element = (name: string) =>
      ({
        setAttribute: (k: string) => k === 'data-hover' && lit.add(name),
        removeAttribute: (k: string) => k === 'data-hover' && lit.delete(name),
      }) as unknown as HTMLDivElement
    const onClick = vi.fn()
    const a = tile(engine.root, r(0, 0, 100, 100))
    const b = tile(engine.root, r(200, 0, 100, 100), {}, { onClick })
    a.element = element('a')
    b.element = element('b')
    engine.requestFocus(a)
    wakePointer()
    engine.pointerAt(b, 250, 50)
    expect(engine.active).toBe(a)
    expect([...lit]).toEqual(['b'])
    engine.pointerAt(a, 50, 50)
    expect([...lit]).toEqual(['a'])
    engine.pointerLeft(a)
    expect([...lit]).toEqual([])
    engine.pointerAt(b, 260, 50)
    engine.pointerClick(b)
    expect(engine.active).toBe(b)
    expect(onClick).toHaveBeenCalledTimes(1)
    // A key: the pointer rests and its light goes out.
    engine.handleKey(down(Key.DPAD_LEFT))
    engine.handleKey(up(Key.DPAD_LEFT))
    expect(engine.active).toBe(a)
    expect([...lit]).toEqual([])
  })

  it('a finger on a phone presses what it taps at once, every time; the moves before a tap do nothing', () => {
    engine.mouse = 'touch'
    const onClick = vi.fn()
    const onLongClick = vi.fn()
    const a = tile(engine.root, r(0, 0, 100, 100))
    const b = tile(engine.root, r(200, 0, 100, 100), {}, { onClick, onLongClick })
    engine.requestFocus(a)
    // The mouse events a browser makes up for a tap: no focus moves.
    engine.pointerAt(b, 250, 50)
    expect(engine.active).toBe(a)
    // The first tap of all already presses, as does one after a key of a keyboard.
    engine.pointerClick(b)
    expect(engine.active).toBe(b)
    expect(onClick).toHaveBeenCalledTimes(1)
    engine.handleKey(down(Key.DPAD_LEFT))
    engine.handleKey(up(Key.DPAD_LEFT))
    engine.pointerClick(b)
    expect(onClick).toHaveBeenCalledTimes(2)
    expect(engine.pointerLongClick(b)).toBe(true)
    expect(onLongClick).toHaveBeenCalledTimes(1)
  })
})

describe('onMove', () => {
  it('tells where the remote went and where it came from, and can be stopped', () => {
    const a = tile(engine.root, r(0, 0, 100, 100))
    const b = tile(engine.root, r(200, 0, 100, 100))
    const calls: Array<[FocusNode | null, FocusNode | null]> = []
    const stop = engine.onMove((to, from) => calls.push([to, from]))
    engine.requestFocus(a)
    engine.requestFocus(b)
    stop()
    engine.requestFocus(a)
    expect(calls).toEqual([[a, null], [b, a]])
  })
})

describe('enter and exit: a redirect only counts when the remote did land somewhere else', () => {
  it('enter names a requester that is not on screen: the remote goes on to the tile it was sent to', () => {
    const gone = new FocusRequester()
    const g = group(engine.root, r(0, 0, 400, 100), { enter: () => gone })
    tile(g, r(0, 0, 100, 100))
    const b = tile(g, r(200, 0, 100, 100))
    expect(engine.requestFocus(b)).toBe(true)
    expect(engine.active).toBe(b)
  })

  it('enter names a tile that cannot take the remote: the same', () => {
    const first = new FocusRequester()
    const g = group(engine.root, r(0, 0, 400, 100), { enter: () => first })
    const a = tile(g, r(0, 0, 100, 100), { canFocus: false })
    first.nodes.push(a)
    const b = tile(g, r(200, 0, 100, 100))
    expect(engine.requestFocus(b)).toBe(true)
    expect(engine.active).toBe(b)
  })

  it('exit names a requester that is not on screen: the remote leaves to where it was sent', () => {
    const gone = new FocusRequester()
    const g = group(engine.root, r(0, 0, 100, 100), { exit: () => gone })
    const a = tile(g, r(0, 0, 100, 100))
    const out = tile(engine.root, r(300, 0, 100, 100))
    engine.requestFocus(a)
    expect(engine.requestFocus(out)).toBe(true)
    expect(engine.active).toBe(out)
  })

  it('a row that always sends the remote to its first tile, whatever tile it was left from', () => {
    // LazyRow(Modifier.focusRestorer(inner).focusGroup()) on Android: see focusRestorerAroundList.
    const inner1 = new FocusRequester()
    const inner2 = new FocusRequester()
    const row1 = group(engine.root, r(0, 0, 600, 100), { enter: () => inner1 })
    const a1 = tile(row1, r(0, 0, 100, 100))
    tile(row1, r(120, 0, 100, 100))
    const c1 = tile(row1, r(240, 0, 100, 100))
    inner1.nodes.push(a1)
    const row2 = group(engine.root, r(0, 200, 600, 100), { enter: () => inner2 })
    const a2 = tile(row2, r(0, 200, 100, 100))
    const b2 = tile(row2, r(120, 200, 100, 100))
    inner2.nodes.push(a2)
    engine.requestFocus(c1)
    expect(engine.active).toBe(a1) // asked for the third tile from outside the row: the first
    engine.moveFocus('right')
    engine.moveFocus('right')
    expect(engine.active).toBe(c1)
    engine.moveFocus('down')
    expect(engine.active).toBe(a2)
    engine.moveFocus('right')
    expect(engine.active).toBe(b2)
    engine.moveFocus('up')
    expect(engine.active).toBe(a1)
    // Inside the row a request for a tile is not a way in: it lands on that tile.
    expect(engine.requestFocus(c1)).toBe(true)
    expect(engine.active).toBe(c1)
  })
})

describe('the tile with the remote goes away: the remote is handed back (settle)', () => {
  it('lands on the tile nearest the top left corner, going down', () => {
    const menu = tile(engine.root, r(1200, 400, 600, 90))
    const a = tile(engine.root, r(96, 500, 200, 200))
    tile(engine.root, r(320, 500, 200, 200))
    tile(engine.root, r(96, 800, 200, 200))
    engine.requestFocus(menu)
    engine.detach(menu)
    expect(engine.active).toBeNull()
    engine.settle()
    expect(engine.active).toBe(a)
  })

  it('goes through the groups on the way in: a row gives its first tile', () => {
    const inner = new FocusRequester()
    const row = group(engine.root, r(0, 500, 1920, 200), { enter: () => inner })
    const first = tile(row, r(96, 500, 200, 200))
    const second = tile(row, r(320, 500, 200, 200))
    inner.nodes.push(first)
    const menu = tile(engine.root, r(1200, 700, 600, 90))
    engine.requestFocus(second)
    engine.requestFocus(menu)
    engine.detach(menu)
    engine.settle()
    expect(engine.active).toBe(first)
  })

  it('one try, as on Android: when the tile nearest the corner lies behind a closed gate, the remote stays nowhere', () => {
    const closed = group(engine.root, r(0, 0, 1920, 100), { enter: () => Cancel })
    tile(closed, r(96, 0, 200, 100))
    tile(engine.root, r(96, 500, 200, 200))
    const menu = tile(engine.root, r(1200, 700, 600, 90))
    engine.requestFocus(menu)
    engine.detach(menu)
    engine.settle()
    expect(engine.active).toBeNull()
  })

  it('does nothing when a screen has asked for the remote meanwhile, or when nothing went away', () => {
    const menu = tile(engine.root, r(1200, 400, 600, 90))
    tile(engine.root, r(96, 500, 200, 200))
    const b = tile(engine.root, r(320, 500, 200, 200))
    engine.settle()
    expect(engine.active).toBeNull()
    engine.requestFocus(menu)
    engine.detach(menu)
    engine.requestFocus(b)
    engine.settle()
    expect(engine.active).toBe(b)
  })

  it('once only: a remote that a screen then takes away on purpose stays away', () => {
    const menu = tile(engine.root, r(1200, 400, 600, 90))
    const a = tile(engine.root, r(96, 500, 200, 200))
    engine.requestFocus(menu)
    engine.detach(menu)
    engine.settle()
    expect(engine.active).toBe(a)
    engine.clearFocus()
    engine.settle()
    expect(engine.active).toBeNull()
  })

  it('stays inside the window the tile was in', () => {
    const under = group(engine.root, r(0, 0, 1920, 1080))
    tile(under, r(0, 0, 100, 100))
    const front = group(engine.root, r(0, 0, 1920, 1080))
    front.window = true
    const gone = tile(front, r(900, 100, 100, 100))
    const stays = tile(front, r(900, 600, 100, 100))
    engine.requestFocus(gone)
    engine.detach(gone)
    engine.settle()
    expect(engine.active).toBe(stays)
  })

  it('a key that arrives first hands the remote back before it is handled', () => {
    const menu = tile(engine.root, r(1200, 400, 600, 90))
    const a = tile(engine.root, r(96, 500, 200, 200))
    const b = tile(engine.root, r(320, 500, 200, 200))
    engine.requestFocus(menu)
    engine.detach(menu)
    engine.handleKey(down(Key.DPAD_RIGHT))
    expect(engine.active).toBe(b)
    expect(a.isFocused).toBe(false)
  })

  it('handBack gives a window the remote when it has it nowhere', () => {
    const window = group(engine.root, r(0, 0, 1920, 1080))
    window.window = true
    const a = tile(window, r(96, 500, 200, 200))
    engine.handBack(window)
    expect(engine.active).toBe(a)
    const other = tile(window, r(500, 500, 200, 200))
    engine.requestFocus(other)
    engine.handBack(window)
    expect(engine.active).toBe(other)
  })
})

describe('the remote is handed back: what came in the same go does not count', () => {
  it('a tile that came after the focused one went is passed over for one that was there', () => {
    const menu = tile(engine.root, r(1200, 400, 600, 90))
    const old = tile(engine.root, r(96, 800, 200, 200))
    tile(engine.root, r(320, 800, 200, 200))
    engine.requestFocus(menu)
    engine.detach(menu)
    tile(engine.root, r(96, 100, 200, 200))
    engine.settle()
    expect(engine.active).toBe(old)
  })

  it('it does count for a later request: a screen that asks for the remote gets it there', () => {
    const menu = tile(engine.root, r(1200, 400, 600, 90))
    tile(engine.root, r(96, 800, 200, 200))
    engine.requestFocus(menu)
    engine.detach(menu)
    const page = group(engine.root, r(0, 0, 1920, 400))
    const play = tile(page, r(96, 100, 200, 200))
    tile(page, r(320, 100, 200, 200))
    engine.settle()
    expect(engine.requestFocus(page)).toBe(true)
    expect(engine.active).toBe(play)
  })
})

// FocusTargetNode.requestFocus on a group (canFocus = false): the tile nearest the group's corner is asked,
// and only the groups the remote is not inside yet have their `enter` run.
describe('asking a group for the remote', () => {
  it('outside the group: its enter decides', () => {
    const back = new FocusRequester()
    const page = group(engine.root, r(0, 400, 1920, 680), { enter: () => back })
    tile(page, r(96, 500, 200, 200))
    const second = tile(page, r(320, 500, 200, 200))
    back.nodes.push(second)
    const bar = tile(engine.root, r(96, 0, 100, 60))
    engine.requestFocus(bar)
    expect(engine.requestFocus(page)).toBe(true)
    expect(engine.active).toBe(second)
  })

  it('inside the group already: its enter is not run again, the tile at its corner is taken', () => {
    const first = new FocusRequester()
    const page = group(engine.root, r(0, 400, 1920, 680), { enter: () => first })
    const a = tile(page, r(96, 500, 200, 200))
    const b = tile(page, r(96, 800, 200, 200))
    first.nodes.push(b)
    engine.requestFocus(a)
    // `enter` would send the remote to b. Android leaves it on a: the tile nearest the page's corner.
    expect(engine.requestFocus(page)).toBe(true)
    expect(engine.active).toBe(a)
  })

  it('a tile that sticks out on the left of the corner does not count, the one at the pivot does', () => {
    // A row scrolled one tile along: the tile before the focused one shows a sliver at the left edge.
    const page = group(engine.root, r(0, 455, 1920, 625))
    const row = group(page, r(0, 516, 1920, 354))
    tile(row, r(-156, 516, 236, 354))
    const focused = tile(row, r(96, 516, 630, 354))
    tile(row, r(742, 516, 236, 354))
    engine.requestFocus(focused)
    engine.requestFocus(page)
    expect(engine.active).toBe(focused)
  })

  it('a group without tiles: nothing happens, whatever its enter says', () => {
    const elsewhere = new FocusRequester()
    const other = tile(engine.root, r(96, 0, 100, 60))
    elsewhere.nodes.push(other)
    const empty = group(engine.root, r(0, 400, 1920, 680), { enter: () => elsewhere })
    expect(engine.requestFocus(empty)).toBe(false)
    expect(engine.active).toBeNull()
  })
})

// A lazy list keeps the items just outside the screen built; Compose does not lay them out, and a tile that
// is not laid out is not looked at when the remote has to pick one (isEligibleForFocusSearch).
describe('tiles a list only keeps ready (laidOut)', () => {
  function page() {
    const list = group(engine.root, r(0, 455, 1920, 625))
    const above = group(list, r(0, 13, 1920, 442))
    const keptTile = tile(above, r(96, 74, 236, 354))
    const row = group(list, r(0, 455, 1920, 442))
    const a = tile(row, r(96, 516, 630, 354))
    const b = tile(row, r(742, 516, 236, 354))
    list.laidOut = (child) => child !== above
    return { list, above, keptTile, row, a, b }
  }

  it('are not picked when a group is asked for the remote', () => {
    const p = page()
    engine.requestFocus(p.b)
    engine.requestFocus(p.list)
    // Without the rule the tile above (nearer the corner) would win.
    expect(engine.active).toBe(p.a)
  })

  it('are not picked when the remote is handed back', () => {
    const p = page()
    const menu = tile(engine.root, r(1200, 700, 600, 90))
    engine.requestFocus(menu)
    engine.detach(menu)
    engine.settle()
    expect(engine.active).toBe(p.a)
  })

  it('are still reached by a FocusRequester, and by the arrows', () => {
    const p = page()
    const req = new FocusRequester()
    req.nodes.push(p.keptTile)
    engine.requestFocus(p.a)
    expect(req.requestFocus()).toBe(true)
    expect(engine.active).toBe(p.keptTile)
    engine.requestFocus(p.a)
    expect(engine.moveFocus('up')).toBe(true)
    expect(engine.active).toBe(p.keptTile)
  })

  it('a single tile is taken as it is, kept or not (Compose compares only when there are several)', () => {
    const list = group(engine.root, r(0, 455, 1920, 625))
    const only = tile(list, r(96, 74, 236, 354))
    list.laidOut = () => false
    expect(engine.requestFocus(list)).toBe(true)
    expect(engine.active).toBe(only)
  })

  it('several tiles and none laid out: nothing is picked', () => {
    const list = group(engine.root, r(0, 455, 1920, 625))
    tile(list, r(96, 74, 236, 354))
    tile(list, r(348, 74, 236, 354))
    list.laidOut = () => false
    expect(engine.requestFocus(list)).toBe(false)
    expect(engine.active).toBeNull()
  })
})

describe('a node that only listens to keys (through)', () => {
  /** The menu bar above a page that fills the whole screen, as Live TV does. */
  function page(through: boolean) {
    const bar = tile(group(engine.root, r(96, 40, 600, 96)), r(300, 40, 120, 96))
    const keys = group(engine.root, r(0, 0, 1920, 1080))
    keys.through = through
    const rows = group(keys, r(0, 500, 1920, 580))
    const first = tile(rows, r(96, 560, 300, 200))
    engine.requestFocus(bar)
    return { bar, first }
  }

  it('as a group it starts above the bar, so Down does not find it', () => {
    const p = page(false)
    expect(engine.moveFocus('down')).toBe(false)
    expect(engine.active).toBe(p.bar)
  })

  it('looked through, Down lands on its first tile and Up goes back', () => {
    const p = page(true)
    expect(engine.moveFocus('down')).toBe(true)
    expect(engine.active).toBe(p.first)
    expect(engine.moveFocus('up')).toBe(true)
    expect(engine.active).toBe(p.bar)
  })
})
