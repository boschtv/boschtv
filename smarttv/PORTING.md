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
    npm run build       dist/<platform>/
