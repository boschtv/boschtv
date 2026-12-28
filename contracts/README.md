# Contracts: what the Android app and the smart TV app must agree on

## vectors/

`vectors/<File>.json` holds, for each file of `app/.../core/`, a sorted list of
`{ "fn": ..., "args": [...], "result": ... }`: an input and the answer the real Kotlin function gave. They are
written by `app/src/test/java/nl/boschtv/tv/VectorsExport.kt`, on a corpus of every literal from the Kotlin
tests plus several hundred made-up catalog names, channel names and guide titles that stress the rules
(prefixes like `NL | ` and `[DE]`, `4K`, `FHD`, small capitals, years, `S01E02`, accents, Turkish dotted and
dotless i, Arabic, Cyrillic, emoji, odd white space, empty strings). No real provider names.

`smarttv/src/core/vectors.test.ts` loads every file and checks that the TypeScript gives the same result for every
entry. Where the JVM (which writes the vectors) and Android (which the TypeScript follows) truly differ, the
entries are skipped in that test, each rule with its reason; the list is in `smarttv/src/core/README.md`.

`vectors/LocaleData.json` is not a vector file: it is the JVM's language-code tables, turned into
`smarttv/src/core/LocaleData.ts` by `node contracts/generate-locale-data.mjs`.

## sync/

`sync/format.json` holds examples of the sync format: codes, keys, locked items and merges. It is written by
`npm run vectors` in `sync/`, and explained in `sync/README.md`.

## Regenerating

    cd <repo>
    VECTORS_OUT=$PWD/contracts/vectors JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home \
      ./gradlew :app:testDebugUnitTest --tests 'nl.boschtv.tv.VectorsExport'
    node contracts/generate-locale-data.mjs        # only if the locale tables could have changed
    cd smarttv && npx vitest run src/core

Without `VECTORS_OUT` the test does nothing, so normal test runs are not affected.
`node contracts/generate-unicode.mjs` rewrites `smarttv/src/core/UnicodeClasses.ts` (only to move to a newer Unicode).

## The rule

**A change to a rule in `core/*.kt` means: regenerate the vectors, then make the TypeScript pass.** The change
has to be made in both places in the same pull request. A new rule needs new inputs in `VectorsExport.kt` too.
