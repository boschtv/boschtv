# How to add a feature so every TV gets it

LG, Samsung, VIDAA and Titan OS run one web app. A feature added to it once is added for all four. The Google TV
app stays Kotlin and stays the model: this app copies it, file by file. Work in the order below.

Nothing here has been checked on a real LG, Samsung, VIDAA or Titan OS TV. "It works" below means: on a laptop, in
Chrome, in the simulators and in old Chromium versions, next to the Android app.

Before you start: [../README.md](../README.md) has the commands and what they need, and
[../PORTING.md](../PORTING.md) is the reference for everything marked "see PORTING" below.

## 1. Build it in the Android app first

Change or add the feature in `app/` (Kotlin, Compose). It decides what the screen looks like and what the
remote does. Do not design anything in TypeScript that Android does not have. If the feature cannot exist
on a TV web app, say so in `PORTING.md`, "What only Android has", and mark it ➖ in `FEATURES.md`.

## 2. Find the mirror

Every Kotlin file has one TypeScript file with the same name, and every class, function and constant keeps
its name: `ui/Settings.kt` is `src/ui/Settings.tsx`, `data/Prefs.kt` is `src/data/Prefs.ts`,
`player/PlayerActivity.kt` is `src/player/PlayerActivity.tsx`. A Kotlin test `FooTest.kt` is `Foo.test.ts`
next to the code. The full table and how Compose, flows and coroutines are written in TypeScript: see
PORTING, "Layout", "Kotlin and Compose in TypeScript", "Screens" and "Activities". Change the lines of the
Kotlin diff, one for one. Keep the comments that say why.

## 3. Texts, colours, sizes and icons come from Android

Never copy a string, a colour or a size by hand. Add the string to `app/src/main/res/values/strings.xml`
(and the translations you can), then run `npm run gen` in `smarttv/`. It rewrites `src/gen/` (strings in six
languages, colours, icons, fonts, emoji). Use the text as `t('the_key')`. Never edit `src/gen/`.
A new emoji needs its picture: `node scripts/gen/fetch_emoji.mjs` (the build says so when one is missing).

## 4. Rules with numbers in them: test vectors

Catalog rules, name cleaning, languages and the like (`core/*.kt`) must give the same answer in both apps.
`contracts/vectors/<File>.json` holds inputs with the answers Kotlin gives. Both apps check them.
To change or add a rule (full text in `contracts/README.md`):

1. Change the Kotlin rule in `core/`, and add inputs for it to
   `app/src/test/java/nl/boschtv/tv/VectorsExport.kt`.
2. Regenerate the vectors with the Gradle command in `contracts/README.md` (it needs `VECTORS_OUT`).
3. Change `src/core/<File>.ts` until `cd smarttv && npx vitest run src/core` passes.
4. Commit the Kotlin, the vectors and the TypeScript in one pull request.

## 5. Port the screen change

- Use the kit (`src/kit`) for what Compose gives you: lazy lists, focus, animation, flows. See PORTING,
  "Kotlin and Compose in TypeScript".
- Old TVs (Chromium 53 and 56): no CSS grid, no flex `gap`, no `clamp()`; no lookbehind in regular
  expressions. `npm run lint` checks it. See PORTING, "CSS and JavaScript that old TVs understand".
- Text height: no `line-height` of your own; `lines` for text that wraps, `<Lines max={n}>` for a cut-off
  text, never `-webkit-line-clamp`. See PORTING, "Text: the height of a line".
- Text width: write `font-size` and `font-weight` as always, the build picks the font that is as wide as
  Android's. A size set in code: `...fontSize(13)`, never `fontSize:`. Texts side by side in a row of your
  own, or a box as wide as its label: `useTextBox`. A share of a width that holds wrapping text
  (`fillMaxWidth(0.52f)`): `whole(...)` in the CSS. See PORTING, "Text: the width of a line" and "Sizes".
- Focus: every `focusGroup()` is a `<FocusGroup>`, and so is everything that scrolls. See PORTING, "Focus".
- Sizes are the Android dp numbers (`118dp` in CSS). See PORTING, "Sizes".

## 6. See it

    cd smarttv
    npm run dev                      # http://127.0.0.1:5183, the keyboard is the remote

- `#bench/<name>` shows one screen with real data, for example `#bench/settings`. Benches live in
  `src/**/*.bench.tsx` next to the screen. Add one for a new screen (see the comment at the top of
  `src/workbench.tsx`).
- `#gallery` shows the shared components, `#sandbox` the remote and focus.
- Add `?login=no` for screens before the login. Add `guide=full` (`#bench/live-home?guide=full`) to load
  the whole programme guide first; without it the Live TV page has only "Channels" rows for the first minute.
- A bench logs in to the demo provider at `http://127.0.0.1:8189`. Start it with
  `python3 tools/provider/serve.py` (needs Python 3 and ffmpeg; the first start makes test videos).
  See `tools/provider/README.md`.

## 7. Compare with Android

Show the same state on both and put the pictures side by side.

1. Start the demo provider (above). On an Android TV emulator running the current Android app, log in with
   server `http://10.0.2.2:8189`, any username, any password. In the web app use `http://127.0.0.1:8189`.
2. Press the same keys on both. Compare the same moment: a clock, a video frame and the server address
   differ and are not bugs.
3. Look at the pictures zoomed. Text is as wide as on Android and wraps at the same words; a text that
   stands a pixel to the side is usually a row of texts without `useTextBox`. Anything else is a bug too.

## 8. Tests

- A unit test next to the file: `npm test` (the Kotlin test, ported).
- A test that drives the built app in Chrome with the remote's keys, in `e2e/`: `npm run build -- web`
  first, then `npm run e2e`. It starts `tools/provider/serve.py` when nothing answers on port 8189.
- Old TV browsers: `node tools/engines/run.mjs 53 'http://127.0.0.1:5183/#bench/<name>'` runs the page in
  Chromium 53 in Docker (also 56, 68 and others). Start the dev server with `npm run dev -- --host` so
  the container can reach it. See `tools/engines/README.md`.
- Before a pull request: `npm run typecheck`, `npm run lint`, `npm test`.

## 9. Differences between TVs go in `src/platform/`

When a TV cannot do something, the screen asks the platform object (`src/platform/Platform.ts`), never
`if (webos)` in a screen. Each platform has its own file: `webos.ts`, `tizen.ts`, `vidaa.ts`, `titanos.ts`, `desktop.ts`. A capability one TV
lacks is `null` or missing there, and the screen shows what Android shows without it. Example: the QR card
of the login screen shows only when `platform.phoneSetup` is not null (LG).

## 10. Update FEATURES.md

Add or change the row in `../FEATURES.md`, then run `node smarttv/scripts/features.mjs` from the repository
root. It checks the table and rewrites the numbers at the top. Rules for the marks:

- Google TV is ✅ when the Android app has it.
- LG, Samsung, VIDAA and Titan OS are 🟡 when the shared code has it. Never ✅: nothing ran on a real TV.
- Desktop is 🟡 when the shared code has it, and ✅ only when the desktop app's own tests check it
  (`e2e/desktop.spec.ts`). A feature that exists only for a TV remote or a TV home screen is ➖ there.
- ⬜ when it is not built or built in part (say what is missing in Notes). ➖ when that TV cannot have it
  (say why in Notes). A TV that lacks a capability gets its own mark.
- The "detail" link points to a heading in `docs/inventory/*.md`; the script checks that it exists.

## Example: the "Ask Still watching?" switch

- Android: the switch is `ui/Settings.kt` line 152 (`Toggle(...)`), the stored value `data/Prefs.kt` line 155
  (`sleepCheck`), its use `player/PlayerActivity.kt` line 931.
- Mirror: `src/ui/Settings.tsx` line 279, `src/data/Prefs.ts` line 260, `src/player/PlayerActivity.tsx`
  line 1282. Same names.
- Texts: `still_watching_setting` and `still_watching_hint` are in `values/strings.xml` and come out of
  `npm run gen` into `src/gen/strings.ts`. The screen calls `t('still_watching_setting')`.
- Test: `src/data/Prefs.test.ts` line 22 checks the default (on); `src/player/PlayerActivity.test.ts` has a
  fake preference for it.
- See it: `#bench/settings`, subject "Playback".
- Row: "Switches for "Still watching?", previews and preview sound, and a note on frame-rate matching" in
  `FEATURES.md`.
