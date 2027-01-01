# How the smart TV app mirrors the Android app

`smarttv/` is one TypeScript app for LG webOS, Samsung Tizen, VIDAA and Titan OS. It is a port of the Android TV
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
| `player/EpisodeRules.kt` | `src/player/EpisodeRules.ts` |
| `App.kt` (`AppContainer`) | `src/App.ts` |
| tests in `app/src/test/…/FooTest.kt` | `src/…/Foo.test.ts` next to the code |

Same file names, same class, function, property and constant names, same parameter order. Comments that
say why something is done are carried over. Where the web needs something Android has no word for, it
goes in `src/kit/` (Compose and coroutine idioms), `src/platform/` (what differs per TV: keys, player,
storage, lifecycle) or `src/gen/` (generated from the Android resources by `npm run gen`; never edited).
`src/setup/` is Android's `setup/` (signing in from a phone, see "What only Android has").

Read with this file: [docs/adding-a-feature.md](docs/adding-a-feature.md) (the steps for a new feature)
and [docs/real-tv-checklist.md](docs/real-tv-checklist.md) (what only a real TV can show).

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
| `Modifier.focusRestorer(x).focusGroup()` on a lazy list | `focus={focusRestorerAroundList(x)}` (see "Focus") |
| `Modifier.focusRestorer()` or `focusRestorer(x)` straight on a lazy list | `useFocusRestorer(x)` (see "Focus") |
| a clickable `Surface`, `onLongClick` | `<Focusable onClick onLongClick>` |
| `onFocusChanged { it.isFocused / it.hasFocus }` | `focus={{ onFocusChanged }}` or `onFocused` |
| `onPreviewKeyEvent` / `onKeyEvent`, `KeyEvent.KEYCODE_DPAD_LEFT`, `repeatCount` | `focus={{ onPreviewKey, onKey }}`, `Key.DPAD_LEFT`, `e.repeatCount` |
| `BackHandler(enabled) { }` | `useBackHandler(enabled, () => …)` |
| `stringResource(R.string.x, a)`, `Texts.get(R.string.x, a)` | `t('x', a)` |
| `Ink.Bg`, `Ink.Bg.copy(alpha = 0.8f)` | `Ink.Bg`, `alpha(Ink.Bg, 0.8)` |
| `118.dp`, `15.sp` | `118dp`, `15sp` in CSS; `dp(118)` / `px(118)` in code |
| `tween(180, easing = LinearOutSlowInEasing)` | a CSS transition: `180ms cubic-bezier(0, 0, 0.2, 1)` |

`MutableStateFlow` and `mutableStateOf` do nothing when the new value `equals` the old one, and Kotlin's
lists, maps, sets, pairs and data classes are equal by content. The kit's flows compare the same way
(`src/kit/equals.ts`): arrays, plain objects, `Map`, `Set` and dates by content. A value of a class of
your own is compared by identity unless the class has an `equals(other)` method, so give it one where
the Kotlin class is a `data class` and the value goes into a flow.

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
| `rememberAheadListState(ahead, behind)` | the same (`ui/Components`): `new LazyListState(ahead, behind)` |
| `items(list, key = { it.id })` | `itemKey={(i) => list[i].id}`: the SAME keys as in Kotlin (see "Lists") |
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
  item the remote lands on, and is a focus group (see "Focus"). For long lists use `LazyColumn`.
- `src/kit/Lines.tsx`, `Lines`: a text of at most so many lines, cut as Android cuts it (see "Text").
- `overridePendingTransition('fade_in', 'fade_out')` from `src/kit/activity.tsx`, called straight after
  `startActivity` as on Android: the new activity fades in over the one under it (`Playback.trailer`,
  `Playback.title`).
- All fifteen text styles of the Material scale exist as classes (`text-titleSmall`, `text-bodySmall`,
  `text-headlineSmall`, `text-displaySmall` too: the four the app's own `Typography` leaves at the TV
  Material default, in Roboto). Use the class; do not write the sizes again in a screen's CSS.
- A list that gets its items after it was first shown (results, a loaded page) builds them by itself.

## What only Android has

Not ported, because a TV web app has no such thing. Where the Kotlin code calls one of these, the line
is left out with a short note.

| Android | Why not here |
| --- | --- |
| `UpdateWorker`, and an update that goes in by itself in the background | the TV closes the app while it installs, so an update only starts when the viewer presses **Update now** |
| `system/WatchNext` | only Google TV has a "Continue watching" row on its home screen |
| `SyncWorker` (WorkManager) | a timer while the app is open: `AppContainer.scheduleSync()` |
| links from the launcher (a search or a title opened from the TV's home screen) | each TV has its own way; none is wired yet |
| `player/FrameRateMatch` | the TV matches the frame rate itself |
| `SoundRoute` and the FFmpeg audio decoder (Bluetooth, Dolby) | the TV decodes and routes sound itself |
| `GlowTint`'s and the hero's reading of pixels | works only for pictures the server lets a page read (TMDB's); others fall back to the plain look |

Three things are ported in another shape:

- **The app's own update.** `system/Updater.kt` is `src/system/Updater.ts`, with the same states plus
  `Installing` and `Refused`. It reads the list LG's Homebrew Channel reads (`docs/install/lg.json`, written
  by `tools/release.sh`) instead of `update.json`, and compares version names. How the TV takes the new
  version is `platform.selfUpdate`: on LG the app's service (`platforms/webos/service/update.js`) downloads
  the package and hands it to the TV's installer, as Homebrew Channel does; when the TV refuses, the window
  offers Homebrew Channel. On Samsung it only says a new version is out (a Samsung TV takes only a package
  its owner signed). A browser, VIDAA and Titan OS do not look. None of it was tried on a real TV.

- **Signing in from a phone.** `setup/SetupServer.kt` is `src/setup/SetupServer.ts`, with its rules as
  plain functions (a request in, a response out). The socket belongs to the TV, through
  `platform.phoneSetup`. On LG, the app's own Node.js service (`platforms/webos/service/setup.js`)
  listens on port 8765 while a screen asks for it and passes each request to the page. A browser and
  VIDAA and Titan OS cannot listen at all; Samsung would need a Tizen web service, which has not been tried. There
  the screen shows what Android shows without a network address: no QR card.
- **Voice search.** Android's microphone key starts the TV's speech recognizer; the web app draws the
  same key in the same place, and pressing it opens the TV's own on-screen keyboard on the search text
  (an `<input>` in place of the typed text), which offers voice typing on TVs that have it; Done or
  Cancel ends it (key codes in `ui/components/Ime.ts`).

## Sizes

Android TV draws 1080p at 2 pixels per dp. The app is drawn on a fixed 1920 × 1080 stage that is scaled
to the TV. Copy the Android numbers as they are: `width: 118dp` in CSS (turned into `236px` when built),
`dp(118)` in code. Never write a pixel value that was worked out by hand from a dp value.

**A share of a size** (`fillMaxWidth(0.52f)`): Compose rounds what it works out to a whole pixel, CSS keeps
the fraction. For a box that holds text that wraps, write the sum as Kotlin has it inside `whole(...)` and
the build rounds it as Compose does (`scripts/postcss-dp.mjs`):

    width: whole((960dp - 48dp) * 0.52);     /* 948.48 on Android's screen, laid out 948 wide */

The film page's text was half a pixel wider without it, and a plot whose line ends within that half pixel
then breaks at another word. Inside `whole()`: numbers, dp or px lengths, `+ - * /` and brackets, nothing a browser has to work
out (no `%`). The big picture's box is written the same way (`width: whole(960dp * 0.66)`, 1267 pixels).

**Two boxes that end on the same edge.** On a 1080p TV every box lies on whole pixels. Where the stage is
drawn at another size (a 720p TV, LG's Simulator at 1.33 screen pixels a pixel, a browser window), an edge
falls inside a screen pixel, and a browser draws each box's share of that pixel by itself. A layer that
must hide what is under it up to its very edge then lets a hairline through: the big picture showed as a
thin line along its left edge, under a fade that is the plain page colour there. So such a cover reaches a
little past what it hides: `pictureFades()` (ui/components/Basics.tsx) lays the fades over the picture's box
and two pixels more to the left and at the bottom, with its gradient stops in pixels so they stay where
Kotlin's are. Past the picture it is the page colour over the page colour. `e2e/seams.spec.ts` looks for the
line in a scaled window.

## Text: the height of a line

Android does not size a line of text the way CSS does, and the difference is one to five pixels on every
text. The theme takes care of it; a screen keeps to five rules.

What Android does (Compose with the app's `style()` in `Theme.kt`: no font padding, the default
`LineHeightStyle`): **one line of text is as high as the font itself**, whatever `lineHeight` says. For
Geist that is 1.005 of the text size above the line the letters stand on and 0.295 under it, each rounded
to whole pixels: a `bodyLarge` text (15sp, 30 px) is 30 + 9 = 39 px high, not its `lineHeight` of 44.
`lineHeight` only counts **between** lines: three lines of `bodyLarge` are 30 + 44 + 44 + 9 = 127 px.

What a browser does by itself: `line-height: normal` gives exactly Android's one-line box, with the
letters at the same height in it (measured in Chrome and in the 2016 and 2018 TV browsers, at every text
size the app uses). A `line-height` with a number adds half of the extra room above the first line and
half under the last; Android leaves both out.

The rules:

1. **One line: nothing to do.** Every `text-<style>` class and `body` have `line-height: normal`. Do not
   write a `line-height` of your own, and never a pixel offset to make up for a line's height.
2. **More lines, as many as the text needs:** add `lines` next to the style:
   `<div className="text-bodyLarge lines">`. The theme then sets the distance between the lines and cuts
   the room above the first and under the last. The element must be a block that holds only the text
   (the cut is made with `::before` and `::after`; in a flex row they would become items).
3. **More lines with a maximum** (`maxLines = 3, overflow = Ellipsis`): `<Lines max={3}
   className="text-bodyLarge">{text}</Lines>` from `src/kit/Lines.tsx`. It cuts the last line the way
   Android does, inside a word, with "…". **Never `-webkit-line-clamp`:** old TV browsers give such a box
   another height, and every browser cuts it after a whole word.
4. **A text with a size of its own and more lines** (no theme style fits): in the module CSS write
   `android-lines: <line height>` next to its `font-size` (or `android-lines: <size> <line height>`;
   add the word `roboto` for a text in Roboto), and give the element the class `lines`. The build turns
   it into the same rules the theme has for its styles (`scripts/postcss-lines.mjs`).
5. **Texts next to each other in a row** are centred against each other as boxes, as a Compose `Row`
   does: put each in its own element and centre the row. A line with a ★ is higher than one without (the
   star comes from another font, 41 px against 39 at 15sp), on Android and here alike.

Where it lives: `scripts/gen/theme.mjs` works the numbers out from `Theme.kt` and the fonts
(`textBox`), `src/gen/theme.css` is the result, `#bench/lines?login=no` shows seven texts with their
heights, `e2e/lines.spec.ts` holds them to Android's numbers. To see it in a 2018 TV's browser:
`node tools/engines/run.mjs 53 'http://127.0.0.1:<port>/#bench/lines?login=no'`.

## Text: the width of a line

Android does not make a text as wide as its letters add up to in the font. Measured on the Android TV
emulator over 138 texts (Geist in all five weights, Roboto, the ★), on nine screens:

    width of the box = round up( the letters, each rounded to a whole pixel at its size
                                 + kerning, as it is
                                 + letter spacing, as it is )
                       + 1 px when the text has letter spacing

A browser adds the letters up exactly. A line of text was therefore a few pixels wider or narrower than
on Android (up to 5 px along the tabs of the top bar), and a text cut after three lines could break at
another word.

**The web gets the same widths from its fonts** (`TEXT_GRID`, on unless a build says `TEXT_GRID=0`):

- `npm run gen` makes one font file for every Geist weight and every text size the app uses
  (`public/gen/fonts/grid/geist-<weight>-<px>.woff2`, cut by `scripts/gen/grid_fonts.py`). In such a
  file every letter is as wide as Android draws it at that size; kerning keeps its fractions, as on
  Android. The letters' shapes are only scaled.
- The sizes are found, not listed: every `font-size` in `src/**/*.css`, the type scale of `Theme.kt`,
  and every `fontSize(<number>)` in code. **A new size in a screen gets its files at the next
  `npm run gen`.** Roboto, a big font that few texts use, gets a file only for a weight and size that one
  rule names together; any other Roboto text keeps the widths a browser gives it.
- The build names the file in the font family: `scripts/postcss-weight.mjs` gives every rule that sets
  a weight or a size the family of that weight and size (`Geist W700 Z30` for 700 at 15sp), wherever each
  of the two was set: in the same rule, by two classes, or on two different parents. Write `font-weight`
  and `font-size` as always.
- **A size set in code:** never `fontSize:` in a style object (`npm run lint` refuses it), but
  `style={{ ...fontSize(13) }}` from `src/kit/text.ts`, which picks the font as well. Write the number
  itself where you can, so `npm run gen` finds it. A size worked out while the app runs (an avatar's
  letter, a subtitle scaled to the video) has no file and keeps a browser's widths.
- `src/main.tsx` loads the fonts of the type scale before the first screen is drawn (it waits 3 seconds
  at most) and all the others right after, so no text appears late on a screen opened for the first time.

**The box: `useTextBox`.** Rounding up to the next whole pixel, and the 1 px for letter spacing, are rules
for the text's box, and a font cannot carry them. A browser does neither, so a label came out up to 1 px
narrower than on Android (2 px with letter spacing), and along a row that added up: the last tab of the
top bar stood 2.4 px further left. `useTextBox` in `src/kit/text.ts` gives an element Android's box:

    const box = useTextBox<HTMLSpanElement>([p.text])
    <span ref={box} className="text-labelLarge">{p.text}</span>

- **It is in the shared parts already:** the tabs (`NavItem`), the buttons (`Pill`, `MainButton`), every
  fact of a facts line (`MetaLine`), the badges (`LiveBadge`, `Tag`). A screen needs it only for a row of
  texts of its own: texts that stand side by side, or a box that is as wide as its label.
- The element holds only the text and is a box of its own (a flex item, a block, an inline-block); padding
  on it is kept. Give the hook everything the text and its font depend on (the text, a `selected` that
  makes it bold).
- Not for a text that fills its parent or wraps: that one is as wide as its room on Android as well. A
  label its row cuts short is left alone for the same reason.
- It reads the width the browser laid out (once per text and font: forty LIVE badges are one measurement)
  and waits for the text's font when that is still on its way.
- A text without it keeps the fraction: at most 1 px (2 with letter spacing), and only what stands after
  it in the same row moves. A caption centred under its button moves by half of that.

**What is still different.** One text in 138 ("Fantasy" at 14sp, 600) is a pixel narrower on Android than
its own rule says; nobody knows why. In the browsers of 2018 TVs a text whose width ends less than 1/64 px
past a whole pixel gets the lower pixel (they store a width in 64ths and round down): 2 texts in 126.

**To switch it off:** `TEXT_GRID=0 npm run gen && TEXT_GRID=0 npm run build` give the fonts and the CSS
of before, byte for byte, and `useTextBox` then does nothing (`e2e/text-width.spec.ts` and the three-line
cut in `e2e/lines.spec.ts` then fail, as they should). The price of having it on: 114 more font files, 4.4 MB, in every package, and the
first screen about 0.2 s later in the browsers of 2018 TVs. Whether a real TV pays more is on
[the real-TV checklist](docs/real-tv-checklist.md).

Where it lives: `scripts/gen/fonts.mjs` (`textSizes`, `generateGrid`), `scripts/gen/grid_fonts.py`,
`scripts/postcss-weight.mjs` (+ its test), `src/kit/text.ts` (+ its test). `#bench/textwidth?login=no` shows
every way a weight and a size can meet, and nine texts with Android's widths; `e2e/text-width.spec.ts`
holds them, and the places of the top bar's tabs and the film page's facts as measured on Android.

## Text: Persian, Arabic and Hebrew

Compose gives every Text the direction of its first letter (`TextDirection.ContentOrLtr`, its default in an
app laid out left to right), and the default `Start` alignment follows it. A provider's Persian title
therefore reads from the right, starts at the right edge of its box, and when it does not fit it is cut at
its end, on the left, with the … there. Rows are not turned around: a badge before the title stays on the
left. The web does the same by itself:

- `global.css` gives every element `unicode-bidi: plaintext`: the direction of its own first letter, for
  its letters and its alignment.
- `src/kit/textDirection.ts` (started in `main.tsx`) gives an element that holds such letters
  `dir="auto"`. TV browsers from before 2019 (Chromium 53 to 76) need it to cut a line at the right end:
  without it they showed the end of a long Persian title instead of its beginning. It leaves rows and grids
  alone, and the elements right inside an element with a `dir` of its own. `Lines` puts `dir="auto"` on
  its text, so its cut last line follows the whole text, as in Compose.

What a screen does:

1. **`text-align: start` or `end`**, never `left` or `right`, where Compose says `Start` or `End`.
2. **A text that is as wide as its words in Compose** (a `Text` in a `Column` without `fillMaxWidth`) gets
   the class `wrap` next to its style when it shows what a provider, TMDB or the user wrote (a title, a
   channel name, a plot): `<div className="text-titleMedium wrap">`. A block is as wide as its room, and a
   short Persian title would then sit at the right of that room instead of at the start of the column.
   Texts the app writes itself need nothing: no language of the app is written from the right.

`#bench/lines?login=no&text=<a Persian text>` shows it; `e2e/lines.spec.ts` holds it, and
`node tools/engines/run.mjs 53 '<that address>'` shows it in the 2018 TV browser.

## Fonts

- **Geist**, the app's font, comes from the Android app's `res/font/geist.ttf`. That file holds every
  weight; old TVs cannot use such a file, so `npm run gen` cuts it into five files (400 to 800). Each
  weight is also a font family of its own (`'Geist 700'`, in CSS `var(--font-700)`), and the build gives
  every rule that sets a `font-weight` the family that goes with it (`scripts/postcss-weight.mjs`), so
  the right file is used even where something forces every weight to normal (LG's simulator does). Write
  `font-weight` as always. On top of that every weight has a file for each text size, with Android's
  letter widths (the section above); the five files of every size stay, for a size that has none.
- **Roboto.** Four text styles are not set by the app's theme and so are drawn in Android's own font:
  `bodySmall`, `titleSmall`, `headlineSmall`, `displaySmall`. So are the two screens Android draws
  outside the app's theme (the trailer and the clip player). The classes `text-bodySmall` and so on
  already use it; elsewhere write `font-family: var(--roboto-400)` (`-500`, `-700`). The files are in
  `public/fonts/` and kept in git. Another weight: add it to `ROBOTO` in `scripts/gen/fonts.mjs` and run
  `~/.cache/boschtv-gen/venv/bin/python scripts/gen/cut_roboto.py <Roboto-Regular.ttf> public/fonts <weight>`
  with Android's own file (`/system/fonts/Roboto-Regular.ttf` of an emulator image).
- **Symbols.** ★ ⏭ ⏮ are not in Geist; Android takes them from Noto Sans Symbols, and so does the app:
  `public/fonts/symbols.woff2` holds just those three. Another symbol: add its code point to `SYMBOLS` in
  `scripts/gen/fonts.mjs` and run `scripts/gen/cut_symbols.py <NotoSansSymbols-Regular.ttf>
  public/fonts/symbols.woff2 <all code points>`.
- A letter none of these fonts has (Chinese, Arabic, ...) is drawn in the TV's own font, as Android
  draws it in one of its own: the shapes can differ between TVs.
- A `font-weight` written in a screen's CSS on a text in Roboto would switch it to Geist: use
  `var(--roboto-<weight>)` there instead.

The licences are in `licenses/` at the top of the repository and are copied next to the font files of
every build.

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
direction inside the current group first, then outwards. The browser's own focus is never used, except
for a text field while the TV's keyboard is open.

Where the remote lands depends on which elements are groups, so mirror the Kotlin code exactly:

- Every `focusGroup()` is a `<FocusGroup>`.
- **Everything that scrolls is a group too**, without the Kotlin code saying so: `LazyRow`, `LazyColumn`,
  the grids, and a `Column(Modifier.verticalScroll(...))`. The kit's `LazyRow`, `LazyColumn`,
  `LazyVerticalGrid` and `VerticalScroll` are groups already. A group counts as one candidate, as large
  as its box: Down from the Settings tab lands in the column under it, not on the list of subjects at
  the far left, which is nearer to the top but not under the tab.
- **A Row, Column or Box without `focusGroup()` is not a group**, also when it has `focusProperties` or a
  `focusRestorer` on it: its tiles are candidates one by one, next to everything around them. A
  `focusRestorer` or `enter` rule on such an element does nothing when the remote walks in with an arrow
  (the search keyboard's Column is the example: no key is remembered). A `focusRequester` on it gives
  the focus to the first tile inside.
- `focusProperties { enter = … }` on a group is asked when the remote comes into the group from outside,
  by an arrow or by `requestFocus()`: `focus={{ enter: () => … }}`.

When a move differs from Android's, look at the groups first. The rules were read from the source of the
Compose version the Android app is built with (`androidx.compose.ui` 1.13, `TwoDimensionalFocusSearch.kt`
and `FocusTransactions.kt`), and `src/kit/focus/search.ts` and `engine.ts` follow them line by line.

### When nobody presses a key

Some of what a user sees is not in the Kotlin code at all: Android and Compose do it by themselves. The
kit does the same, so a screen needs no code for it, and must not add any (no "put the remote back"
effect that the Kotlin screen does not have, no extra `gate`).

- **The tile with the remote goes away** (a menu closes, a row is taken out, a page is removed). Android
  hands the remote back at once: to the tile nearest the top left corner of that window, going down,
  with every group's `enter` having its say on the way in (`FocusEngine.settle`). One try: when a
  closed `gate` refuses that tile, the remote is nowhere until a screen asks for it. What came on
  screen in the same drawing does not count yet, unless it is the only tile there is. So when a
  menu closes and a page opens in one go, the screen underneath gets the remote first, and the page
  then asks for it itself, as its Kotlin code does.
- **A requester on a group** (`content.requestFocus()` on a page's column): the tile nearest the
  group's corner is asked. The group's own `enter` runs only when the remote is not inside the group
  yet. Inside already, nothing visible happens on a page that keeps the focused row and tile at a
  fixed place: that tile is the one nearest the corner.
- **Built is not laid out.** A lazy list keeps the items just outside the screen built
  (`rememberAheadListState`), but Compose does not lay them out, and a tile that is not laid out is
  never picked in the two cases above. A `FocusRequester` on such a tile still reaches it, and so do
  the arrows (`FocusNode.laidOut`, set by `kit/lazy`).
- **An activity is a window of its own** (`kit/activity.tsx`): the remote is handed back inside the
  window that lost its tile, and a window that comes back in front has the tile it had.
- **`focusRestorer`**, as Compose 1.13 really does it. Around a lazy list
  (`focusRestorer(x).focusGroup()`) it never restores: coming in always lands on `x`, because what it
  saves is the list's own inner group. Straight on a lazy list it restores the list's direct child if
  that can take the remote, else `x`. That is `focusRestorerAroundList` and `useFocusRestorer` in
  `kit/focus/react.tsx`. Look at both again when the Android app moves to a newer Compose: this is
  the part most likely to change.

Two things users may notice come from these rules on Android too, and are the same here: on the Live TV
page a row is always entered at its first tile, and closing a tile's menu or a programme page there
lands on the first tile of that row, not on the tile it was opened from (`e2e/live-home.spec.ts`). Home
has its own `enter` rule and does return to the tile. Change such a thing in the Kotlin code first; the
port follows by mirroring it.

## Lists

**A step comes first, the rest after it.** What is drawn or built while a key is handled comes before the first
frame of the slide, and the button feels late on a TV. So work that follows the remote (state of the page, the
big picture, pictures fetched ahead) goes through `afterStep` (`kit/afterStep.ts`) or is read with
`useFlowAfterStep`: it runs right after the next frame, and at the latest before the next key. Give the rows of a
page the same functions on every drawing (`useEvent`), so a step to another row does not draw them all again.

`kit/lazy` is Compose's lazy list: only the items near the screen are built, and the list scrolls by the
`BringIntoViewSpec` in force (`WithPivot`).

- **Give every list the keys the Kotlin list has.** A list keeps its place by the key of the first item
  in sight, not by a number of pixels (`LazyListScrollPosition`): when items arrive above that item,
  the list stays on it. Search is the example: the posters come first, the live rows arrive above
  them, and the posters stay where they are; the rows lie above until the remote goes up. A list
  without keys in Kotlin (`item { … }`, `items(list) { … }`) is known by place only: give it `keyless`
  (the filter list of Browse, the match panel). When only some items have a key, give the others their
  index as `itemKey` (`SidePanel` does).
- A grid is a list of lines, and Compose follows the first ITEM in sight, not the line: a list of lines
  says which items its lines hold (`items` on `LazyColumn`; `LazyVerticalGrid` does it itself, and Search,
  whose rows and posters are one Compose grid, in `Search.tsx`).
- The space after the last item belongs to the list's length (`contentPadding`), and the space
  between items is not there after the last one. A panel that takes its height from its list depends
  on it.
- `itemSize` as a function is a guess per item, in dp, used until the item has been drawn and measured.
  The list ends up where Compose would put it whatever the guess (it works a place out again once the
  sizes in sight are real), but a wrong guess costs a correction after the slide: give the height the
  Kotlin code gives the item.

## Tests

Every Kotlin test is ported next to the code it tests (`npm test`). The rules that read provider
catalogs are also checked against `contracts/vectors/*.json`: inputs with the answers the Kotlin code
gives, written by the Android test suite. A rule changed in Kotlin fails the TypeScript tests until the
same change is made here.

`e2e/` drives the built app in a real browser with the remote's keys (`npm run e2e`; needs Chrome). It
starts its own preview and the test provider (`tools/provider/serve.py` on port 8189). Pictures a test
takes go to `test-results/shots/<group>/` (`e2e/shots.ts`). It is not part of CI yet: run it before a
release and after any change in `src/kit`.

Every screen can be opened by itself on a bench: `#bench/<name>` in the address (`src/workbench.tsx`
lists them, `#gallery` shows the building blocks). `?login=no` starts logged out; `?guide=full` loads
the whole TV guide at once, which is what the Android app has after its first minute.

## Commands

    npm run gen         strings, colours, icons and fonts from the Android app's resources
    npm run dev         in a browser, with the keyboard as the remote
    npm test            unit tests (npm run test:watch: again at every change)
    npm run typecheck
    npm run lint        old-TV check (lint:compat) and the folder rule (lint:layers); each runs alone too
    npm run build -- <web|webos|tizen|vidaa|titanos>      dist/<platform>/ (every platform when none is named)
    npm run package -- <webos|tizen|vidaa|titanos>        the file that TV installs, in dist/
    npm run package -- release                    the three files a release carries, in dist/release/
    npm run e2e         the built app in a real browser, driven with the remote's keys
