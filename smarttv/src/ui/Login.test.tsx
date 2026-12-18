// @vitest-environment jsdom
import { act, createElement as h, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { focusEngine, FocusRequester } from '../kit/focus/engine'
import { FocusRoot } from '../kit/focus/react'
import { CredentialParser } from '../data/xtream/CredentialParser'
import { Field } from './Login'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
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
})

/** jsdom has no layout: every field gets a rectangle, one under the other, so down moves from one to the next. */
function stack() {
  host.querySelectorAll<HTMLElement>('[class*="field"]').forEach((el, i) => {
    el.getBoundingClientRect = () => ({ left: 0, top: i * 100, right: 400, bottom: i * 100 + 54, width: 400, height: 54, x: 0, y: i * 100, toJSON() {} }) as DOMRect
  })
}

function key(code: number, type: 'keydown' | 'keyup' = 'keydown') {
  const e = new KeyboardEvent(type, { keyCode: code, bubbles: true, cancelable: true })
  act(() => void window.dispatchEvent(e))
}

function Form(p: { done: () => void; pasted: (t: string) => boolean; first: FocusRequester }) {
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  return h(
    FocusRoot,
    null,
    h(Field, { value: a, onChange: setA, hint: 'Server', focus: { requester: p.first }, onPaste: p.pasted }),
    h(Field, { value: b, onChange: setB, hint: 'Password', last: true, secret: true, onDone: p.done }),
  )
}

const inputs = () => Array.from(host.querySelectorAll('input'))

describe('Field', () => {
  function mount(done = vi.fn(), pasted: (t: string) => boolean = () => false) {
    const first = new FocusRequester()
    act(() => root.render(h(Form, { done, pasted, first })))
    stack()
    act(() => void first.requestFocus())
    return done
  }

  it('shows the hint while empty, and dots for a secret', () => {
    mount()
    expect(host.textContent).toContain('Server')
    expect(inputs()[1].type).toBe('password')
    expect(inputs()[0].type).toBe('text')
  })

  it('OK puts the browser focus in the input; Enter is Next: the typing goes on in the next field', () => {
    mount()
    key(13)
    key(13, 'keyup')
    expect(document.activeElement).toBe(inputs()[0])
    key(13)
    key(13, 'keyup')
    // Kotlin: ImeAction.Next with KeyboardActions.Default moves the focus on and the keyboard stays open
    // (seen on the reference emulator: typing after Next lands in the next field).
    expect(document.activeElement).toBe(inputs()[1])
  })

  it('on the last field Done calls onDone', () => {
    const done = mount()
    act(() => void focusEngine.moveFocus('down'))
    key(13)
    key(13, 'keyup')
    expect(document.activeElement).toBe(inputs()[1])
    key(13)
    expect(done).toHaveBeenCalledTimes(1)
    expect(document.activeElement).not.toBe(inputs()[1])
  })

  it("Tizen's IME keys: 65376 is Done, 65385 is Cancel", () => {
    const done = mount()
    act(() => void focusEngine.moveFocus('down'))
    key(13)
    key(13, 'keyup')
    key(65376)
    expect(done).toHaveBeenCalledTimes(1)
    key(13)
    key(13, 'keyup')
    expect(document.activeElement).toBe(inputs()[1])
    key(65385)
    expect(done).toHaveBeenCalledTimes(1)
    expect(document.activeElement).not.toBe(inputs()[1])
  })

  it("webOS: the keyboard going away takes the browser's focus off the input", () => {
    mount()
    key(13)
    key(13, 'keyup')
    expect(document.activeElement).toBe(inputs()[0])
    act(() => void document.dispatchEvent(new CustomEvent('keyboardStateChange', { detail: { visibility: false } })))
    expect(document.activeElement).not.toBe(inputs()[0])
  })

  it('Back only gives the remote back', () => {
    const done = mount()
    key(13)
    key(13, 'keyup')
    key(27)
    expect(document.activeElement).not.toBe(inputs()[0])
    expect(done).not.toHaveBeenCalled()
  })

  it('a paste goes to the page first: a link fills the fields instead', () => {
    const pasted = vi.fn((t: string) => CredentialParser.parse(t) !== null)
    mount(vi.fn(), pasted)
    const ev = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData?: unknown }
    ev.clipboardData = { getData: () => 'http://example.com:8080/get.php?username=u&password=p&type=m3u' }
    act(() => void inputs()[0].dispatchEvent(ev))
    expect(pasted).toHaveBeenCalled()
    expect(ev.defaultPrevented).toBe(true)
  })
})

describe('pasted login text', () => {
  it('a link gives server, user name and password', () => {
    const s = CredentialParser.parse('http://example.com:8080/get.php?username=bob&password=secret&type=m3u_plus')!
    expect(s.host).toBe('http://example.com:8080')
    expect(s.username).toBe('bob')
    expect(s.password).toBe('secret')
  })
  it('labelled lines give the three as well', () => {
    const s = CredentialParser.parse('Server: http://example.com:8080\nUser: bob\nPass: secret')!
    expect(s.username).toBe('bob')
    expect(s.password).toBe('secret')
  })
  it('plain text is not a login', () => {
    expect(CredentialParser.parse('hello world')).toBeNull()
  })
})
