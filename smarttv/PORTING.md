# How the smart TV app mirrors the Android app

`smarttv/` is one TypeScript app for LG webOS, Samsung Tizen and VIDAA. It is a port of the Android TV
app in `app/`, kept so close to it that every change in a Kotlin file has one obvious place here. That
is what keeps two codebases maintainable: same structure, same names, shared resources, shared tests.

## Layout

`src/` mirrors `app/src/main/java/nl/boschtv/tv/`:

| Android | Here |
| --- | --- |
| `core/Text.kt` | `src/core/Text.ts` |
| `data/Catalog.kt`, `data/db/Daos.kt`, `data/xtream/Xtream.kt`, `data/sport/…` | `src/data/Catalog.ts`, `src/data/db/Daos.ts`, … |
| `ui/Home.kt` | `src/ui/Home.tsx` + `src/ui/Home.module.css` |
| `player/PlayerActivity.kt` | `src/player/PlayerActivity.tsx` |
| `App.kt` (`AppContainer`) | `src/App.ts` |
| tests in `app/src/test/…/FooTest.kt` | `src/…/Foo.test.ts` next to the code |

Same file names, same class, function, property and constant names, same parameter order. Comments that
say why something is done are carried over. Where the web needs something Android has no word for, it
goes in `src/kit/` (Compose and coroutine idioms), `src/platform/` (what differs per TV: keys, player,
storage, lifecycle) or `src/gen/` (generated from the Android resources by `npm run gen`; never edited).

## Kotlin and Compose in TypeScript

| Kotlin / Compose | TypeScript (from `src/kit`) |
| --- | --- |
| `suspend fun f()` | `async f()` |
| `MutableStateFlow(x)`, `.value`, `flow.map {}` | `new MutableStateFlow(x)`, `.value`, `mapFlow(flow, …)` |
| `val x by flow.collectAsState()` | `const x = useFlow(flow)` |
| `var x by remember { mutableStateOf(0) }` | `const [x, setX] = useState(0)` |
| `LaunchedEffect(key) { delay(60); … }` | `useLaunched(async (s) => { await s.delay(60); … }, [key])` |
| a suspend call inside it | `await s.guard(call())` (stops there when cancelled) |
| `produceState(initial, key) { value = load() }` | `useProduce(initial, () => load(), [key])` |
| `rememberCoroutineScope()`, `scope.launch {}` | `useScope()`, `scope.launch(async (s) => …)` |
| `runCatching { }.getOrNull()` / `.getOrDefault(x)` | `orNull(() => …)` / `orDefault(x, () => …)` |
| `Mutex().withLock {}` | `new Mutex().withLock(…)` |
| `remember { FocusRequester() }`, `requestFocus()` | `useFocusRequester()`, `requestFocus()` |
| `Modifier.focusRequester(r).focusProperties { left = a; enter = { b } }` | `focus={{ requester: r, left: a, enter: () => b }}` |
| `FocusRequester.Cancel` / `Default` | `Cancel` / `undefined` |
| `Modifier.focusGroup()`, a `LazyRow`/`LazyColumn`, `MainActivity`'s `gate(open)` | `<FocusGroup>`, `<FocusGroup gate={open}>` |
| a clickable `Surface`, `onLongClick` | `<Focusable onClick onLongClick>` |
| `onFocusChanged { it.isFocused / it.hasFocus }` | `focus={{ onFocusChanged }}` or `onFocused` |
| `onPreviewKeyEvent` / `onKeyEvent`, `KeyEvent.KEYCODE_DPAD_LEFT`, `repeatCount` | `focus={{ onPreviewKey, onKey }}`, `Key.DPAD_LEFT`, `e.repeatCount` |
| `BackHandler(enabled) { }` | `useBackHandler(enabled, () => …)` |
| `stringResource(R.string.x, a)`, `Texts.get(R.string.x, a)` | `t('x', a)` |
| `Ink.Bg`, `Ink.Bg.copy(alpha = 0.8f)` | `Ink.Bg`, `alpha(Ink.Bg, 0.8)` |
| `118.dp`, `15.sp` | `118dp`, `15sp` in CSS; `dp(118)` / `px(118)` in code |
| `tween(180, easing = LinearOutSlowInEasing)` | a CSS transition: `180ms cubic-bezier(0, 0, 0.2, 1)` |

Kotlin `Long` ids and times are plain numbers. Never use `|`, `&` or `1 << n` on a Long mask (genres,
services): use `bit(n)`, `maskOr`, `maskAnd` and `maskHas` from `src/core/Kt.ts`, which stay exact up to
2^53. Masks that fit in 31 bits are the only ones where plain `|` is safe. Never write a BigInt (`0n`):
a 2018 TV cannot read the file at all.

## Screens

A composable becomes a component with the same name. Its parameters become one props object with the
Kotlin parameter names and the same defaults, so a call reads the same in both languages:

    @Composable fun DetailScreen(key: String, nav: Nav, atEpisode: Boolean = false)
    export function DetailScreen(p: { key_: string; nav: Nav; atEpisode?: boolean }): JSX.Element

(`key` and `ref` are React's own words: a parameter called `key` is `key_`.) A `modifier` parameter is
left out, or becomes `className` / `style` when a caller really passes one.

| Kotlin / Compose | Here |
| --- | --- |
| `val c = rememberContainer()` | `const c = useContainer()` (from `ui/Components`) |
| `LocalContext.current`, a `ctx` parameter | dropped: `Playback.title(ctx, key)` is `Playback.title(key)` |
| `Text(text, style = MaterialTheme.typography.titleMedium, color = Ink.Soft)` | `<span className="text-titleMedium">` with the colour in the CSS module (`color: var(--ink-soft)`) |
| `Box`, `Row`, `Column`, `Spacer`, `Arrangement.spacedBy(8.dp)` | `<div>` with flexbox in the CSS module; margins instead of `gap` |
| `AsyncImage` | `<Art>` (a title's picture) or `<Image>` from `kit/Image` |
| `LazyRow`, `LazyColumn`, `LazyVerticalGrid`, `rememberLazyListState()` | the same names from `kit/lazy`; `CardRow` and friends from `ui/Components` |
| `AnimatedVisibility(visible, enter = fadeIn(tween(260)), exit = fadeOut(tween(180)))` | `<AnimatedVisibility visible enter={260} exit={180}>` from `kit/anim` |
| `Crossfade(tab, animationSpec = tween(180))` | `<Crossfade targetState={tab} ms={180}>` from `kit/anim` |
| `animateFloatAsState`, `animateDpAsState` | a CSS transition on `transform` or `opacity` |
| `CompositionLocalProvider(LocalX provides x)` | a React context with the same name |
| `key(a, b) { Main(…) }` | `<Main key={a + '/' + b} … />` |
| an `enum class` or `sealed interface` of a screen | a `KEnum` subclass (`core/Kt`) or a union of classes; never numbers |
| a state class: `class VodUi { var panel by mutableStateOf(…) }`, `ui.panel = x` | `class VodUi { readonly panel = new MutableStateFlow(…) }`, `ui.panel.value = x`; a component reads it with `useFlow(ui.panel)` |

Each screen has one CSS module next to it (`Home.tsx` + `Home.module.css`). Sizes, colours and timings are
the Kotlin numbers, with the Kotlin line they come from findable by name. A screen never talks to the
network or the database itself: it asks the container, as the Kotlin screen does.

## Activities

The browsing app is one activity and every player is another one that opens over it, as on Android
(`src/kit/activity.tsx`). The classes port line by line:

| Kotlin | Here |
| --- | --- |
| `class PlayerActivity : ComponentActivity()` | `class PlayerActivity extends Activity<PlayerIntent>` |
| `override fun onCreate(…) { setContent { … } }` | `override onCreate() { this.setContent(() => <VodScreen … />) }` |
| `onStart`, `onStop`, `onResume`, `onPause`, `onDestroy`, `onNewIntent` | the same |
| `override fun dispatchKeyEvent(event): Boolean` | the same; `super.dispatchKeyEvent(event)` passes the key on to the screen |
| `intent.getStringExtra(Playback.KEY)` | `this.intent.key` |
| `Intent(ctx, X::class.java).putExtra(KEY, a)` + `startActivity` | `startActivity(X, { key: a })` |
| `finish()`, `isFinishing`, `isDestroyed`, `lifecycleScope` | the same |
| `LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { }` | `useLifecycleEventEffect('ON_RESUME', () => …)` |
| `(application as App).container` | `App.container` |

What an activity is opened with is one typed object (`PlayerIntent`), declared in the activity's file:
each extra is a field, named after its constant in lower camel case (`REPLAY_START` is `replayStart`).
The activity in front has the remote and Back; the ones underneath are stopped and stay as they were.

## Pointer and wheel

The Android app only knows the remote. A TV app also meets LG's pointer remote, and on a laptop a mouse
and a trackpad. `src/kit/focus` handles all of it; a screen writes nothing for it, as long as it keeps
to these rules.

- Pointing at a tile selects it **where it lies**. Nothing slides to it: if a row slid the tile to its
  usual place, another tile would come to lie under the pointer, take the selection and slide in turn.
  `focusEngine.byPointer` is true while such a move is announced. `LazyRow`, `LazyColumn`, the grid and
  `VerticalScroll` already leave their scroll alone then. **Anything else that scrolls when the remote
  lands somewhere (`focusEngine.onMove`) must return early when `focusEngine.byPointer` is set.**
- The pointer names the very tile: a group's `enter` or `exit` rule that sends the remote to another
  tile (a row that lands on the tile it was on before) is passed over. A rule that answers `Cancel`
  (a panel that holds the remote in) still holds.
- A pointer that rests does nothing, also when the page moves under it. Only a real movement counts.
- A click is OK on the tile clicked.
- The wheel (a mouse, a trackpad, LG's remote) presses the arrow keys: up and down from row to row,
  sideways along a row, at the pace of a held arrow. So it follows every focus rule of the screen.
- A row with one fixed ring (`CardRow`) moves its ring to the pointed tile (`RingRowState.at`), and back
  to its own place at the next arrow step.

`e2e/pointer.spec.ts` checks these on the gallery.

## Small things the kit has

- `src/kit/scroll.tsx`, `VerticalScroll`: Compose's `Column(Modifier.verticalScroll(...))`. Shows the
  item the remote lands on. For long lists use `LazyColumn`.
- `overridePendingTransition('fade_in', 'fade_out')` from `src/kit/activity.tsx`, called straight after
  `startActivity` as on Android: the new activity fades in over the one under it (`Playback.trailer`,
  `Playback.title`).
- All fifteen text styles of the Material scale exist as classes (`text-titleSmall`, `text-bodySmall`,
  `text-headlineSmall`, `text-displaySmall` too: the four the app's own `Typography` leaves at the TV
  Material default). Use the class; do not write the sizes again in a screen's CSS.
- A list that gets its items after it was first shown (results, a loaded page) builds them by itself.

## What only Android has

Not ported, because a TV web app has no such thing. Where the Kotlin code calls one of these, the line
is left out with a short note.

| Android | Why not here |
| --- | --- |
| `system/Updater`, `UpdateWorker`, the update window and the dot on Settings | the TV's store (or a new package) brings a new version |
| `system/WatchNext` | only Google TV has a "Continue watching" row on its home screen |
| `setup/SetupServer`, the QR code on the login screen | a web app cannot serve a page to a phone |
| `SyncWorker` (WorkManager) | a timer while the app is open: `AppContainer.scheduleSync()` |
| voice search (`RecognizerIntent`), links from the launcher | each TV has its own way; none is wired yet |
| `player/FrameRateMatch` | the TV matches the frame rate itself |
| `SoundRoute` and the FFmpeg audio decoder (Bluetooth, Dolby) | the TV decodes and routes sound itself |
| `GlowTint`'s and the hero's reading of pixels | works only for pictures the server lets a page read (TMDB's); others fall back to the plain look |

## Sizes

Android TV draws 1080p at 2 pixels per dp. The app is drawn on a fixed 1920 × 1080 stage that is scaled
to the TV. Copy the Android numbers as they are: `width: 118dp` in CSS (turned into `236px` when built),
`dp(118)` in code. Never write a pixel value that was worked out by hand from a dp value.

## CSS and JavaScript that old TVs understand

2018 TVs run Chromium 53 (LG) and 56 (Samsung). JavaScript is translated for them when the app is
built, CSS is not. In CSS use flexbox without `gap` (margins instead), absolute positioning, transforms
and opacity. Do not use: grid, flex `gap`, `aspect-ratio`, `inset`, `clamp()`/`min()`/`max()`,
`:is()`/`:where()`, `:focus-visible`, `backdrop-filter` (a see-through colour instead), `position:
sticky`. In regular expressions do not use lookbehind, named groups, `\p{…}` or the `s` flag: none exist
on those TVs and they cannot be translated. `npm run lint:compat` checks this.

Animate only `transform` and `opacity`. Lists draw only the tiles near the selection. A step of the
remote must not re-render a screen: the focused element gets `data-focused` (groups `data-has-focus`),
so style focus in CSS.

## Which folder may import which

    core/      rules about text and catalogs      imports core and kit
    data/      everything the app knows           imports core, kit, data, platform
    kit/       Compose and coroutine idioms       imports kit
    platform/  what differs per TV                imports kit and player/engine
    player/, ui/, MainActivity                    import anything

Nothing in `core/`, `data/` or `App.ts` imports a file with a screen in it (`.tsx`) or React. A screen
that needs data asks the container; data never asks a screen. Text helpers both sides need live in a
plain `.ts` file (`ui/Texts.ts`, `ui/Format.ts`, `player/TimelineClock.ts`). `npm run lint:layers` checks this.

## Focus

The remote moves by the same rules as on Android (`src/kit/focus`): the nearest tile in the pressed
direction inside the current group first, then outwards. Mirror the groups of the Kotlin code: every
`focusGroup()` and every scrolling list is a `<FocusGroup>`. The browser's own focus is never used,
except for a text field while the TV's keyboard is open.

## Tests

Every Kotlin test is ported next to the code it tests (`npm test`). The rules that read provider
catalogs are also checked against `contracts/vectors/*.json`: inputs with the answers the Kotlin code
gives, written by the Android test suite. A rule changed in Kotlin fails the TypeScript tests until the
same change is made here.

## Commands

    npm run gen         strings, colours, icons and fonts from the Android app's resources
    npm run dev         in a browser, with the keyboard as the remote
    npm test            unit tests
    npm run typecheck
    npm run lint        old-TV check (lint:compat) and the folder rule (lint:layers)
    npm run build       dist/<platform>/
    npm run e2e         the built app in a real browser, driven with the remote's keys
