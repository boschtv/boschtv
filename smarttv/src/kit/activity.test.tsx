// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement as h, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import {
  Activity,
  ActivityHost,
  FADE_IN_MS,
  Lifecycle,
  activities,
  overridePendingTransition,
  startActivity,
  useLifecycleEventEffect,
  type LifecycleEvent,
} from './activity'
import { dispatchBack, resetBackHandlers, useBackHandler } from './focus/back'
import { focusEngine } from './focus/engine'
import { Focusable, useFocusRequester } from './focus/react'
import { Key, type KeyEvent } from './keys'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement
let log: string[]

function key(k: Key, action: 'down' | 'up' = 'down'): KeyEvent {
  return { key: k, action, repeatCount: 0, eventTime: 0, keyCode: 0, native: null }
}

/** An activity that writes down everything Android would call on it. */
abstract class Logged<I = void> extends Activity<I> {
  abstract readonly tag: string
  onCreate() {
    log.push(`${this.tag}.onCreate`)
    this.setContent(() => this.draw())
  }
  draw(): ReactNode {
    return h('div', { 'data-testid': this.tag }, this.tag)
  }
  onStart() {
    log.push(`${this.tag}.onStart`)
  }
  onResume() {
    log.push(`${this.tag}.onResume`)
  }
  onPause() {
    log.push(`${this.tag}.onPause`)
  }
  onStop() {
    log.push(`${this.tag}.onStop`)
  }
  onDestroy() {
    log.push(`${this.tag}.onDestroy`)
  }
}

class Main extends Logged {
  readonly tag = 'main'
}
class Player extends Logged<{ key: string }> {
  readonly tag = 'player'
}

beforeEach(() => {
  log = []
  activities.reset()
  resetBackHandlers()
  focusEngine.clearFocus()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root.render(h(ActivityHost)))
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  activities.reset()
  resetBackHandlers()
})

function start<I>(cls: new () => Activity<I>, intent: I) {
  act(() => startActivity(cls, intent))
}

describe('Lifecycle', () => {
  it('walks a late observer up to where the lifecycle is, and never down', () => {
    const l = new Lifecycle()
    l.handleLifecycleEvent('ON_CREATE')
    l.handleLifecycleEvent('ON_START')
    l.handleLifecycleEvent('ON_RESUME')
    const seen: LifecycleEvent[] = []
    l.addObserver((e) => seen.push(e))
    expect(seen).toEqual(['ON_CREATE', 'ON_START', 'ON_RESUME'])
    l.handleLifecycleEvent('ON_PAUSE')
    l.handleLifecycleEvent('ON_STOP')
    expect(seen.slice(3)).toEqual(['ON_PAUSE', 'ON_STOP'])
    const late: LifecycleEvent[] = []
    l.addObserver((e) => late.push(e))
    expect(late).toEqual(['ON_CREATE'])
  })

  it('tells the oldest observer first going up and the newest first going down', () => {
    const l = new Lifecycle()
    const order: string[] = []
    l.addObserver((e) => order.push(`a:${e}`))
    l.addObserver((e) => order.push(`b:${e}`))
    l.handleLifecycleEvent('ON_CREATE')
    l.handleLifecycleEvent('ON_DESTROY')
    expect(order).toEqual(['a:ON_CREATE', 'b:ON_CREATE', 'b:ON_DESTROY', 'a:ON_DESTROY'])
  })

  it('a removed observer hears nothing more', () => {
    const l = new Lifecycle()
    const seen: LifecycleEvent[] = []
    const o = (e: LifecycleEvent) => seen.push(e)
    l.addObserver(o)
    l.handleLifecycleEvent('ON_CREATE')
    l.removeObserver(o)
    l.handleLifecycleEvent('ON_START')
    expect(seen).toEqual(['ON_CREATE'])
  })
})

describe('the activity stack', () => {
  it('calls what Android calls, in Android order, when a player opens over the app and closes', () => {
    start(Main, undefined)
    expect(log).toEqual(['main.onCreate', 'main.onStart', 'main.onResume'])
    log.length = 0
    start(Player, { key: 'm1' })
    expect(log).toEqual(['main.onPause', 'player.onCreate', 'player.onStart', 'player.onResume', 'main.onStop'])
    expect((activities.top as Player).intent.key).toBe('m1')
    log.length = 0
    act(() => activities.top!.finish())
    expect(log).toEqual(['player.onPause', 'main.onStart', 'main.onResume', 'player.onStop', 'player.onDestroy'])
    expect(activities.top).toBeInstanceOf(Main)
  })

  it('draws the one in front and keeps the one underneath, hidden', () => {
    start(Main, undefined)
    start(Player, { key: 'm1' })
    const main = host.querySelector('[data-activity="Main"]') as HTMLElement
    const player = host.querySelector('[data-activity="Player"]') as HTMLElement
    expect(main.style.visibility).toBe('hidden')
    expect(player.style.visibility).toBe('visible')
    act(() => activities.top!.finish())
    expect(host.querySelector('[data-activity="Player"]')).toBeNull()
    expect(main.style.visibility).toBe('visible')
  })

  it('a player that fades in is seen over the page it was started from, which hides when the fade is done', () => {
    vi.useFakeTimers()
    try {
      start(Main, undefined)
      act(() => {
        startActivity(Player, { key: 'm1' })
        overridePendingTransition('fade_in', 'fade_out')
      })
      const main = host.querySelector('[data-activity="Main"]') as HTMLElement
      const player = host.querySelector('[data-activity="Player"]') as HTMLElement
      expect(player.style.animationName).toBe('activity-fade-in')
      expect(player.style.animationDuration).toBe(FADE_IN_MS + 'ms')
      expect(main.style.visibility).toBe('visible')
      // The page is seen, but the remote is with the player.
      expect(main.style.animationName).toBe('')
      act(() => {
        vi.advanceTimersByTime(FADE_IN_MS)
      })
      expect(main.style.visibility).toBe('hidden')
      expect(player.style.animationName).toBe('')
      expect(player.style.visibility).toBe('visible')
    } finally {
      vi.useRealTimers()
    }
  })

  it('a player closed while it fades in leaves the page as it was', () => {
    vi.useFakeTimers()
    try {
      start(Main, undefined)
      act(() => {
        startActivity(Player, { key: 'm1' })
        overridePendingTransition('fade_in', 'fade_out')
      })
      act(() => activities.top!.finish())
      const main = host.querySelector('[data-activity="Main"]') as HTMLElement
      expect(host.querySelector('[data-activity="Player"]')).toBeNull()
      expect(main.style.visibility).toBe('visible')
      expect(main.style.animationName).toBe('')
      act(() => {
        vi.advanceTimersByTime(FADE_IN_MS)
      })
      expect(main.style.visibility).toBe('visible')
    } finally {
      vi.useRealTimers()
    }
  })

  it('an activity that gives up in onCreate is never shown, and the one in front stays', () => {
    class Nothing extends Logged {
      readonly tag = 'nothing'
      onCreate() {
        super.onCreate()
        return this.finish()
      }
    }
    start(Main, undefined)
    log.length = 0
    start(Nothing, undefined)
    expect(log).toEqual(['main.onPause', 'nothing.onCreate', 'nothing.onDestroy', 'main.onResume'])
    expect(activities.stack.value.length).toBe(1)
  })

  it('stops and restarts only the one in front when the app leaves the screen and returns', () => {
    start(Main, undefined)
    start(Player, { key: 'm1' })
    log.length = 0
    act(() => activities.setVisible(false))
    expect(log).toEqual(['player.onPause', 'player.onStop'])
    log.length = 0
    act(() => activities.setVisible(true))
    expect(log).toEqual(['player.onStart', 'player.onResume'])
  })

  it('an activity that finishes while stopped is destroyed without a word to the others', () => {
    start(Main, undefined)
    start(Player, { key: 'm1' })
    act(() => activities.setVisible(false))
    log.length = 0
    act(() => activities.top!.finish())
    expect(log).toEqual(['player.onDestroy'])
    log.length = 0
    act(() => activities.setVisible(true))
    expect(log).toEqual(['main.onStart', 'main.onResume'])
  })

  it('singleTop: started again while in front, the same one gets onNewIntent', () => {
    class Live extends Logged<{ channel: number }> {
      static launchMode = 'singleTop' as const
      readonly tag = 'live'
      onNewIntent(intent: { channel: number }) {
        log.push(`live.onNewIntent ${intent.channel}`)
      }
    }
    start(Main, undefined)
    start(Live, { channel: 1 })
    const first = activities.top
    log.length = 0
    start(Live, { channel: 2 })
    expect(log).toEqual(['live.onNewIntent 2'])
    expect(activities.top).toBe(first)
  })

  it('cancels lifecycleScope when the activity is destroyed', () => {
    start(Main, undefined)
    start(Player, { key: 'm1' })
    const player = activities.top!
    expect(player.lifecycleScope.active).toBe(true)
    act(() => player.finish())
    expect(player.lifecycleScope.active).toBe(false)
    expect(player.isDestroyed).toBe(true)
  })

  it('tells the app when the last activity closes by itself', () => {
    let left = 0
    activities.onLeave = () => left++
    start(Main, undefined)
    act(() => activities.top!.finish())
    expect(left).toBe(1)
  })

  it('Back on the last activity asks to leave the app, and leaves the activity as it was', () => {
    let left = 0
    activities.onLeave = () => left++
    start(Main, undefined)
    const main = activities.top!
    const tile = focusEngine.active
    log.length = 0
    act(() => {
      dispatchBack()
    })
    expect(left).toBe(1)
    // The TV asked and the viewer chose to stay: the same screen, with the remote where it was.
    expect(activities.top).toBe(main)
    expect(main.isFinishing).toBe(false)
    expect(focusEngine.active).toBe(tile)
    expect(log).toEqual([])
    act(() => {
      dispatchBack()
    })
    expect(left).toBe(2)
  })
})

describe('keys and Back', () => {
  it('gives every key to the activity in front first, and super passes it to the screen', () => {
    const seen: string[] = []
    class Keys extends Logged {
      readonly tag = 'keys'
      dispatchKeyEvent(event: KeyEvent): boolean {
        seen.push(`${event.key}:${event.action}`)
        if (event.key === Key.MEDIA_PLAY_PAUSE) return true
        return super.dispatchKeyEvent(event)
      }
    }
    start(Main, undefined)
    start(Keys, undefined)
    expect(focusEngine.handleKey(key(Key.MEDIA_PLAY_PAUSE))).toBe(true)
    expect(focusEngine.handleKey(key(Key.DPAD_LEFT))).toBe(true)
    expect(seen).toEqual([`${Key.MEDIA_PLAY_PAUSE}:down`, `${Key.DPAD_LEFT}:down`])
  })

  it('Back with nothing open closes the activity in front', () => {
    start(Main, undefined)
    start(Player, { key: 'm1' })
    act(() => {
      focusEngine.handleKey(key(Key.BACK, 'down'))
      focusEngine.handleKey(key(Key.BACK, 'up'))
    })
    expect(activities.top).toBeInstanceOf(Main)
  })

  it('a Back handler of the activity underneath is passed over, also one that came on screen later', () => {
    const taken: string[] = []
    function Page(props: { name: string; enabled: boolean }) {
      useBackHandler(props.enabled, () => taken.push(props.name))
      return null
    }
    const late = { show: (_: boolean) => {} }
    class Under extends Logged {
      readonly tag = 'under'
      draw() {
        return h(UnderScreen)
      }
    }
    function UnderScreen() {
      const [shown, setShown] = useState(false)
      late.show = setShown
      return h('div', null, h(Page, { name: 'under', enabled: true }), shown ? h(Page, { name: 'under-late', enabled: true }) : null)
    }
    start(Under, undefined)
    start(Player, { key: 'm1' })
    act(() => late.show(true))
    act(() => {
      dispatchBack()
    })
    expect(taken).toEqual([])
    expect(activities.top).toBeInstanceOf(Under)
    act(() => {
      dispatchBack()
    })
    expect(taken).toEqual(['under-late'])
  })
})

describe('the remote', () => {
  it('goes back to the tile it was on when the activity over it closes, and cannot enter one underneath', () => {
    function Tiles() {
      const first = useFocusRequester()
      useLifecycleEventEffect('ON_CREATE', () => {
        first.requestFocus()
      })
      return h(
        'div',
        null,
        h(Focusable, { focus: { requester: first }, data: { 'data-testid': 'a' } }),
        h(Focusable, { data: { 'data-testid': 'b' } }),
      )
    }
    class Browse extends Logged {
      readonly tag = 'browse'
      draw() {
        return h(Tiles)
      }
    }
    start(Browse, undefined)
    const a = host.querySelector('[data-testid="a"]') as HTMLElement
    expect(a.hasAttribute('data-focused')).toBe(true)
    start(Player, { key: 'm1' })
    expect(focusEngine.active).toBeNull()
    expect(a.hasAttribute('data-focused')).toBe(false)
    // Nothing in the player can take the remote, and the page underneath may not.
    act(() => {
      focusEngine.handleKey(key(Key.DPAD_RIGHT))
    })
    expect(focusEngine.active).toBeNull()
    act(() => activities.top!.finish())
    expect(a.hasAttribute('data-focused')).toBe(true)
  })

  it('LifecycleEventEffect(ON_RESUME) runs when first drawn and each time the activity is back in front', () => {
    let resumes = 0
    function Screen() {
      useLifecycleEventEffect('ON_RESUME', () => {
        resumes++
      })
      return null
    }
    class Detail extends Logged {
      readonly tag = 'detail'
      draw() {
        return h(Screen)
      }
    }
    start(Detail, undefined)
    expect(resumes).toBe(1)
    start(Player, { key: 'm1' })
    expect(resumes).toBe(1)
    act(() => activities.top!.finish())
    expect(resumes).toBe(2)
  })
})
