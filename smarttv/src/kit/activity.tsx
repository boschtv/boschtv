/**
 * Android's Activities in one page.
 *
 * On Android the browsing app is one Activity (MainActivity) and every player is another one that opens
 * over it. Here an activity is a class with the same life and the same method names, so the Kotlin
 * classes port line by line:
 *
 *     class PlayerActivity : ComponentActivity()        → class PlayerActivity extends Activity<PlayerIntent>
 *     override fun onCreate(…) { setContent { … } }    → onCreate() { this.setContent(() => <VodScreen … />) }
 *     override fun onStart() / onStop() / onDestroy()   → the same
 *     override fun dispatchKeyEvent(event): Boolean     → the same; `super.dispatchKeyEvent(event)` passes it on
 *     intent.getStringExtra(KEY)                        → this.intent.key
 *     ctx.startActivity(Intent(ctx, X::class.java)…)    → startActivity(X, { … })
 *     finish(), isFinishing, lifecycleScope             → the same
 *     LifecycleEventEffect(Lifecycle.Event.ON_RESUME)   → useLifecycleEventEffect('ON_RESUME', () => …)
 *     LocalLifecycleOwner.current.lifecycle             → useLifecycle()
 *
 * As on Android, the activity in front has the remote and Back. The ones underneath are stopped, stay
 * as they were (scroll, what is open), and get the remote back on the tile it was on.
 */
import { skipsBack } from './BackGuard'
import { createContext, createElement, useContext, useEffect, type ReactNode } from 'react'
import { Cancel, focusEngine, type FocusNode } from './focus/engine'
import { BackScopeContext, useBackHandler, type BackScope } from './focus/back'
import { FocusGroup } from './focus/react'
import { MutableStateFlow } from './flow'
import { useFlow, useLatest } from './hooks'
import type { KeyEvent } from './keys'
import { Scope } from './scope'

// ---- Lifecycle ----------------------------------------------------------------------------------

export type LifecycleState = 'DESTROYED' | 'INITIALIZED' | 'CREATED' | 'STARTED' | 'RESUMED'
export type LifecycleEvent = 'ON_CREATE' | 'ON_START' | 'ON_RESUME' | 'ON_PAUSE' | 'ON_STOP' | 'ON_DESTROY'
export type LifecycleEventObserver = (event: LifecycleEvent) => void

const RANK: Record<LifecycleState, number> = { DESTROYED: 0, INITIALIZED: 1, CREATED: 2, STARTED: 3, RESUMED: 4 }
const AFTER: Record<LifecycleEvent, LifecycleState> = {
  ON_CREATE: 'CREATED',
  ON_START: 'STARTED',
  ON_RESUME: 'RESUMED',
  ON_PAUSE: 'STARTED',
  ON_STOP: 'CREATED',
  ON_DESTROY: 'DESTROYED',
}
const UP: Partial<Record<LifecycleState, LifecycleEvent>> = { INITIALIZED: 'ON_CREATE', CREATED: 'ON_START', STARTED: 'ON_RESUME' }
const DOWN: Partial<Record<LifecycleState, LifecycleEvent>> = { RESUMED: 'ON_PAUSE', STARTED: 'ON_STOP', CREATED: 'ON_DESTROY' }

interface Observing {
  fn: LifecycleEventObserver
  state: LifecycleState
}

/** androidx.lifecycle.Lifecycle, with LifecycleRegistry's rules for who hears what and when. */
export class Lifecycle {
  private state: LifecycleState
  private readonly observers: Observing[] = []

  constructor(initial: LifecycleState = 'INITIALIZED') {
    this.state = initial
  }

  get currentState(): LifecycleState {
    return this.state
  }

  /**
   * Like Android: a new observer is first walked up to where the lifecycle is now (added while the
   * screen shows, it hears ON_CREATE, ON_START and ON_RESUME at once). It is never walked down.
   */
  addObserver(observer: LifecycleEventObserver): void {
    for (const o of this.observers) if (o.fn === observer) return
    const entry: Observing = { fn: observer, state: this.state === 'DESTROYED' ? 'DESTROYED' : 'INITIALIZED' }
    this.observers.push(entry)
    this.sync(entry)
  }

  removeObserver(observer: LifecycleEventObserver): void {
    for (let i = 0; i < this.observers.length; i++) {
      if (this.observers[i].fn === observer) {
        this.observers.splice(i, 1)
        return
      }
    }
  }

  /** The activity stack moves it, one event at a time. */
  handleLifecycleEvent(event: LifecycleEvent): void {
    const up = RANK[AFTER[event]] > RANK[this.state]
    this.state = AFTER[event]
    // Going up the oldest observer hears it first, going down the newest: the order they would nest in.
    const list = this.observers.slice()
    if (!up) list.reverse()
    for (const o of list) this.sync(o)
  }

  private sync(o: Observing): void {
    while (o.state !== this.state && this.observers.indexOf(o) >= 0) {
      const event = RANK[o.state] < RANK[this.state] ? UP[o.state] : DOWN[o.state]
      if (!event) return
      o.state = AFTER[event]
      o.fn(event)
    }
  }
}

// ---- Activity -----------------------------------------------------------------------------------

/** The manifest's `android:launchMode`. */
export type LaunchMode = 'standard' | 'singleTop' | 'singleTask'

export interface ActivityClass<I> {
  new (): Activity<I>
  /** `singleTop`: started while it is in front, the same one gets `onNewIntent` instead of a second one opening. */
  launchMode?: LaunchMode
}

let sequence = 0

export abstract class Activity<I = void> {
  /** @internal */
  readonly id = ++sequence
  /** What it was started with: the Intent's extras as one object. */
  intent!: I
  readonly lifecycle = new Lifecycle()
  /** Everything started in it stops when the activity is destroyed. */
  readonly lifecycleScope = new Scope()
  isFinishing = false
  isDestroyed = false
  /** @internal */
  readonly content = new MutableStateFlow<(() => ReactNode) | null>(null)
  /** @internal Where the remote was when another activity opened over this one. */
  savedFocus: FocusNode | null = null
  /** @internal */
  readonly backScope: BackScope
  /** @internal The focus group around everything this activity draws: its window (FocusNode.window), while it is drawn. */
  group: FocusNode | null = null

  constructor() {
    const self = this
    this.backScope = {
      get active() {
        return activities.top === self
      },
    }
  }

  /** `setContent { … }`: what the activity draws. Called once, in [onCreate]. */
  setContent(content: () => ReactNode): void {
    this.content.value = content
  }

  onCreate(): void {}
  onStart(): void {}
  onResume(): void {}
  onPause(): void {}
  onStop(): void {}
  /** The app goes off screen, but what plays here goes on in a small window: not stopped. */
  onUserLeaveHint(): void {}
  onDestroy(): void {}
  onNewIntent(_intent: I): void {}

  /**
   * Every key comes here first, wherever the remote is. `super.dispatchKeyEvent(event)` offers it to the
   * screen (the focused tile, the arrows, OK, Back) and says whether anything took it.
   */
  dispatchKeyEvent(event: KeyEvent): boolean {
    return focusEngine.dispatchKey(event)
  }

  finish(): void {
    activities.finish(this)
  }

  startActivity<J>(cls: ActivityClass<J>, intent: J): void {
    activities.start(cls, intent)
  }
}

type AnyActivity = Activity<any> // eslint-disable-line @typescript-eslint/no-explicit-any

const STEPS: LifecycleState[] = ['DESTROYED', 'CREATED', 'STARTED', 'RESUMED']

/** Android's `android.R.anim.fade_in`: half a second, slowing down (decelerate_quad). */
export const FADE_IN_MS = 500
const FADE_IN = {
  animationName: 'activity-fade-in',
  animationDuration: FADE_IN_MS + 'ms',
  animationTimingFunction: 'cubic-bezier(0.25, 0.46, 0.45, 0.94)',
  animationFillMode: 'both',
} as const

class ActivityStack {
  /** Bottom first; the last one is in front. */
  readonly stack = new MutableStateFlow<ReadonlyArray<AnyActivity>>([])
  /** The activity that is fading in right now: the one under it stays drawn until it has. */
  readonly entering = new MutableStateFlow<AnyActivity | null>(null)
  /**
   * Leave the app (set by main.tsx): Back on the last activity, or that one finished by itself. On Back the
   * activity stays as it is, as Android moves the task to the back: a TV may ask first (LG), and after
   * "cancel" the app goes on where it was.
   */
  onLeave: () => void = () => {}
  private visible = true
  private hooked = false

  get top(): AnyActivity | null {
    const list = this.stack.value
    return list.length ? list[list.length - 1] : null
  }

  start<I>(cls: ActivityClass<I>, intent: I): void {
    this.hook()
    const top = this.top
    const mode = cls.launchMode ?? 'standard'
    if (mode !== 'standard' && top instanceof cls) {
      top.onNewIntent(intent)
      return
    }
    if (mode === 'singleTask') {
      const list = this.stack.value
      for (let i = 0; i < list.length; i++) {
        if (list[i] instanceof cls) {
          // The one that exists comes to the front: everything opened over it closes.
          for (let j = list.length - 1; j > i; j--) this.finish(list[j])
          list[i].onNewIntent(intent)
          return
        }
      }
    }
    // Android's order: the one in front pauses, the new one is created, started and resumed, and only
    // then is the old one stopped.
    if (top) this.pause(top)
    const a = new cls()
    a.intent = intent
    a.onCreate()
    a.lifecycle.handleLifecycleEvent('ON_CREATE')
    if (a.isFinishing) {
      // Gave up in onCreate (nothing to play): never shown, and whoever was in front stays there.
      this.moveTo(a, 'DESTROYED')
      if (top && this.visible && this.top === top) this.moveTo(top, 'RESUMED')
      return
    }
    if (top) top.savedFocus = focusEngine.active
    focusEngine.clearFocus()
    this.stack.value = this.stack.value.concat([a])
    if (this.visible) this.moveTo(a, 'RESUMED')
    if (top && !top.isDestroyed) this.moveTo(top, 'CREATED')
  }

  finish(a: AnyActivity): void {
    if (a.isFinishing) return
    a.isFinishing = true
    const list = this.stack.value
    const i = list.indexOf(a)
    if (i < 0) return // still in onCreate: start() deals with it
    const front = i === list.length - 1
    // Android's order: the one in front pauses, the one under it starts and resumes, then this one is
    // stopped and destroyed.
    if (front) this.pause(a)
    this.stack.value = list.filter((x) => x !== a)
    if (front) {
      focusEngine.clearFocus()
      const below = this.top
      if (below) {
        const saved = below.savedFocus
        below.savedFocus = null
        // The tile it kept the remote on may be gone meanwhile: Android gave the remote back inside that
        // window when it went (FocusEngine.settle); here that happens now.
        if (!saved || !focusEngine.requestFocus(saved)) {
          if (below.group) focusEngine.handBack(below.group)
        }
        if (this.visible) this.moveTo(below, 'RESUMED')
      }
    }
    this.moveTo(a, 'DESTROYED')
    if (this.stack.value.length === 0) this.onLeave()
  }

  /** Back, when nothing on the screen of [a] wanted it: closes it, or leaves the app from the last one ([onLeave]). */
  back(a: AnyActivity): void {
    if (this.stack.value.length === 1 && this.top === a) this.onLeave()
    else this.finish(a)
  }

  /** See [overridePendingTransition]. */
  fadeIn(): void {
    const a = this.top
    if (!a) return
    this.entering.value = a
    setTimeout(() => {
      if (this.entering.value === a) this.entering.value = null
    }, FADE_IN_MS)
  }

  /** The app left the screen or came back (platform.onVisibility): Android's onStop / onStart of the activity in front. */
  setVisible(visible: boolean): void {
    if (visible === this.visible) return
    this.visible = visible
    const top = this.top
    if (top) this.moveTo(top, visible ? 'RESUMED' : 'CREATED')
  }

  /** For tests: forgets every activity without telling them. */
  reset(): void {
    this.stack.value = []
    this.visible = true
    this.onLeave = () => {}
    this.entering.value = null
  }

  /** onPause, when it is resumed. With the app off screen it is stopped already and stays so. */
  private pause(a: AnyActivity): void {
    if (a.lifecycle.currentState === 'RESUMED') this.moveTo(a, 'STARTED')
  }

  /** Walks [a] to [target] one step at a time, calling what Android calls on the way. */
  private moveTo(a: AnyActivity, target: LifecycleState): void {
    const goal = STEPS.indexOf(target)
    for (;;) {
      const state = a.lifecycle.currentState
      if (state === 'DESTROYED') return
      const at = state === 'INITIALIZED' ? 1 : STEPS.indexOf(state)
      if (at === goal) return
      if (at < goal) {
        // Upwards the activity's own method runs first, then its observers hear the event.
        if (state === 'CREATED') {
          a.onStart()
          a.lifecycle.handleLifecycleEvent('ON_START')
        } else {
          a.onResume()
          a.lifecycle.handleLifecycleEvent('ON_RESUME')
        }
      } else if (state === 'RESUMED') {
        // Downwards the observers hear it first.
        a.lifecycle.handleLifecycleEvent('ON_PAUSE')
        a.onPause()
      } else if (state === 'STARTED') {
        a.lifecycle.handleLifecycleEvent('ON_STOP')
        a.onStop()
      } else {
        a.lifecycle.handleLifecycleEvent('ON_DESTROY')
        a.onDestroy()
        a.isDestroyed = true
        a.lifecycleScope.cancel()
      }
    }
  }

  private hook(): void {
    if (this.hooked) return
    this.hooked = true
    focusEngine.interceptKey = (e) => {
      if (skipsBack(e)) return true
      const top = this.top
      return top ? top.dispatchKeyEvent(e) : focusEngine.dispatchKey(e)
    }
  }
}

export const activities = new ActivityStack()

/** `startActivity(Intent(ctx, X::class.java).putExtra(…))`. */
export function startActivity<I>(cls: ActivityClass<I>, intent: I): void {
  activities.start(cls, intent)
}

/**
 * `overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out)`, called as on Android
 * straight after [startActivity]: the activity just started fades in over the one it was started from,
 * which stays drawn under it for as long (on Android it fades out there, which looks the same under a
 * screen that covers it). Without it an activity is simply there.
 */
export function overridePendingTransition(_enter: 'fade_in', _exit: 'fade_out'): void {
  activities.fadeIn()
}

// ---- React --------------------------------------------------------------------------------------

const ActivityContext = createContext<AnyActivity | null>(null)

/** A screen drawn on its own (a test, the component gallery) counts as shown and in front. */
const ALWAYS_RESUMED = new Lifecycle('RESUMED')

/** `LocalContext.current as Activity`: the activity this is drawn in. */
export function useActivity<A extends AnyActivity = AnyActivity>(): A {
  const a = useContext(ActivityContext)
  if (!a) throw new Error('useActivity: not inside an activity')
  return a as A
}

/** `LocalLifecycleOwner.current.lifecycle`. */
export function useLifecycle(): Lifecycle {
  const a = useContext(ActivityContext)
  return a ? a.lifecycle : ALWAYS_RESUMED
}

/**
 * `LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { … }`. As on Android it also runs when the screen
 * first draws while the activity is already past that event (ON_CREATE, ON_START, ON_RESUME).
 */
export function useLifecycleEventEffect(event: LifecycleEvent, onEvent: () => void): void {
  const lifecycle = useLifecycle()
  const latest = useLatest(onEvent)
  useEffect(() => {
    const observer: LifecycleEventObserver = (e) => {
      if (e === event) latest.current()
    }
    lifecycle.addObserver(observer)
    return () => lifecycle.removeObserver(observer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lifecycle, event])
}

const FRAME = { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' } as const

function Frame(props: { activity: AnyActivity; front: boolean; fading: boolean }): JSX.Element {
  const { activity, front, fading } = props
  const content = useFlow(activity.content)
  // Back with nothing open closes the activity, as on Android. Declared before anything inside draws, so
  // every BackHandler of the screen itself comes first.
  useBackHandler(true, () => activities.back(activity))
  return (
    <FocusGroup
      window
      nodeRef={(node) => {
        activity.group = node
      }}
      style={{ ...FRAME, visibility: front ? 'visible' : 'hidden', ...(fading ? FADE_IN : null) }}
      // The remote cannot go into an activity that is not in front. Asked at the moment itself, not when
      // last drawn: an activity closes and the one under it must take the remote in the same breath.
      focus={{ enter: () => (activities.top === activity ? undefined : Cancel) }}
      data={{ 'data-activity': activity.constructor.name }}
    >
      {content ? createElement(content) : null}
    </FocusGroup>
  )
}

/** Put once inside `<FocusRoot>`: draws every open activity, the one in front on top. */
export function ActivityHost(): JSX.Element {
  const stack = useFlow(activities.stack)
  const entering = useFlow(activities.entering)
  const last = stack.length - 1
  // While the one in front fades in, the one it was started from is still seen through it.
  const fading = last >= 0 && entering === stack[last]
  return (
    <>
      {stack.map((a, i) => (
        <ActivityContext.Provider key={a.id} value={a}>
          <BackScopeContext.Provider value={a.backScope}>
            <Frame activity={a} front={i === last || (fading && i === last - 1)} fading={fading && i === last} />
          </BackScopeContext.Provider>
        </ActivityContext.Provider>
      ))}
    </>
  )
}
