# The phone app's shell (iPhone)

A [Capacitor](https://capacitorjs.com) app around the phone build (`src/phone`, `dist/phone`). It carries its own
copy of the build, so it needs no computer once installed. What a page cannot do, the shell does itself, in the
local package `player/`:

- **Playing.** VideoLAN's VLCKit plays what an iPhone's own player cannot: MKV, MPEG-TS, Dolby and DTS sound,
  subtitles inside the file. The picture lies under the page; `NativeEngine.ts` is the page's side of it.
- **Picture in picture.** Leaving the app while a film or channel plays puts it in iOS's small window; the player also
  has a button for it. Without a window (paused, locked, switched off in iOS) the shell stops the stream, so the
  provider's connection is free, and the page opens it again at that place. This needs VLCKit 4, which is a beta.
- **Provider calls.** `/__net?url=` goes out over the app's own connections, because a page may not read a
  provider's plain-HTTP answers.

## On your own iPhone

Needs a Mac with Xcode, and the phone connected with Developer Mode on.

```sh
cd smarttv
npm ci
npm run build -- phone
cd platforms/phone
npm ci              # also fetches VLCKit (870 MB, checked against its checksum) into player/vendor/
npx cap sync ios
npx cap open ios    # choose your team under Signing, then Run
```

The build takes the owner's keys from Infisical when its command line is installed (CONTRIBUTING.md); with
`KEYS=local` in front it uses `local.properties` as it is.

With a free Apple account the app stops opening after 7 days and has to be installed again.

## Known limits

- A live channel that drops while it is in the small window is opened again only when you are back in the app.
- ASS subtitles inside a file keep the file's own colours; the others are drawn in the app's style.
- There is no Android shell yet: the Google TV app in `app/` is a TV app.
- CI only checks that the iPhone app builds (job `iphone`); nothing runs it there.
