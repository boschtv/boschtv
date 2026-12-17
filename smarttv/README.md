# BoschTV for smart TVs

One TypeScript web app (React 18, Vite) for LG webOS, Samsung Tizen and VIDAA (Hisense), with a thin
shell per platform. It is a port of the Android TV app in `../app/`, kept so close to it that a change in
a Kotlin file has one obvious place here. The app has no backend of its own and must not get one: it logs
in to the user's own Xtream provider and uses TMDB.

How the port mirrors the Android code, the CSS and JavaScript the old TVs understand, and the focus
rules are in [PORTING.md](PORTING.md). Run `npm run dev` for a desktop browser (the keyboard is the
remote), `npm test` for the unit tests, `npm run typecheck` for both type checks.

## Platforms

Each TV has a shell in `src/platform/` (`webos.ts`, `tizen.ts`, `vidaa.ts`; `index.ts` picks the one the
build is for, so a build carries only its own) and a folder in `platforms/<name>/` with the manifest,
scripts, test page and a README that says what was checked and what only a real TV can show.

| Platform | Package | Video | Provider calls |
| --- | --- | --- | --- |
| LG webOS (`platforms/webos`) | `npm run package -- webos` writes `dist/nl.boschtv.tv_<version>_all.ipk`: the app plus a JS service that runs on the TV | `<video>` (`Html5Engine`) | direct first; if the TV blocks it, through the relay service on `127.0.0.1` |
| Samsung Tizen (`platforms/tizen`) | `npm run package -- tizen` writes `dist/BoschTV-tizen-<version>.wgt`, signed with a local test certificate (a real TV needs a Samsung one) | AVPlay (`AvplayEngine`) | direct first; if blocked, a GET through the Download API |
| VIDAA (`platforms/vidaa`) | `npm run package -- vidaa` writes `dist/vidaa-hosting.zip`: static files for a web host, the TV opens a URL | `<video>` (`Html5Engine`) | direct only |

`npm run package` builds first (`--no-build` wraps the existing `dist/<platform>`), checks that the bundle
holds no other platform's code, runs the platform's script and lists what is in the package.

Nobody on this project has these TVs. What was run on a laptop, and what is still a guess, is written in
each platform README under "Only a real TV can prove".
