# Third-party notices

BoschTV's own code is under the [GNU General Public License, version 3](LICENSE). It is built on the following work by others,
used under their licenses.

## Libraries

All under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0) unless noted.

| Library | Version | By |
| --- | --- | --- |
| Kotlin standard library | 2.0.21 | JetBrains |
| kotlinx.coroutines | 1.9.0 | JetBrains |
| AndroidX Core, Activity, Lifecycle | 1.13.1, 1.9.3, 2.8.7 | The Android Open Source Project |
| Jetpack Compose (UI, Foundation, Material icons) | BOM 2024.12.01 | The Android Open Source Project |
| Compose for TV (tv-material) | 1.0.0 | The Android Open Source Project |
| Media3 / ExoPlayer (player, HLS, UI) | 1.5.1 | The Android Open Source Project |
| Media3 FFmpeg audio decoder, prebuilt by Jellyfin ([jellyfin-androidx-media](https://github.com/jellyfin/jellyfin-androidx-media), [GPL 3.0](LICENSE)) | 1.9.0+1 | The Android Open Source Project, Jellyfin |
| FFmpeg (inside the decoder above, [LGPL 2.1 or later](https://www.ffmpeg.org/legal.html)) | | The FFmpeg developers |
| Room | 2.6.1 | The Android Open Source Project |
| DataStore | 1.1.1 | The Android Open Source Project |
| WorkManager | 2.10.0 | The Android Open Source Project |
| TV Provider | 1.1.0-alpha01 | The Android Open Source Project |
| Profile Installer | 1.4.1 | The Android Open Source Project |
| OkHttp | 4.12.0 | Square, Inc. |
| Moshi | 1.15.1 | Square, Inc. |
| Coil (compose, svg) | 2.7.0 | Coil Contributors |
| ZXing core (QR codes) | 3.5.3 | ZXing authors |
| JUnit (tests only, [EPL 1.0](https://www.eclipse.org/legal/epl-v10.html)) | 4.13.2 | JUnit team |

The material icons in the app come from Google's Material Symbols (Apache License 2.0).

### The desktop app (Mac, Windows, Linux)

| Part | Version | Licence | By |
| --- | --- | --- | --- |
| [Electron](https://www.electronjs.org/), with Chromium and Node.js inside | 45.8.2 | MIT (Chromium's own licences ship in the app as `LICENSES.chromium.html`) | OpenJS Foundation and Electron contributors; The Chromium Authors |
| FFmpeg, as the static builds [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static) fetches | ffmpeg-static 5.3.0 (the FFmpeg version differs per computer) | [GPL](https://www.ffmpeg.org/legal.html): a separate program the app starts; its build's licence, with where its source is, ships next to it as `ffmpeg.LICENSE` | The FFmpeg developers |

## In the iPhone app

- [VLCKit](https://code.videolan.org/videolan/VLCKit) (4.0.0 beta 1) by VideoLAN, under the
  [LGPL 2.1](licenses/VLCKit-LGPL-2.1.txt). It is VideoLAN's own unchanged build, linked as a framework of its own and
  fetched by `smarttv/platforms/phone/player/fetch-vlckit.mjs`; its source is at the link.
- [Capacitor](https://capacitorjs.com) by Ionic, under the MIT license.

## Circuit outlines

The outlines of the Formula 1 circuits (`Circuits.kt`, `smarttv/src/data/sport/Circuits.ts`) come from
[f1-circuits](https://github.com/bacinger/f1-circuits), Copyright (c) 2019-2025 Tomislav Bacinger, under the
[MIT license](https://github.com/bacinger/f1-circuits/blob/master/LICENSE.md): made flat and simpler.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and
this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED
"AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS
BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Font

**Geist** by Vercel, in `app/src/main/res/font/geist.ttf`, under the
[SIL Open Font License 1.1](licenses/Geist-OFL.txt).

The smart TV app (`smarttv/`) also carries two fonts that an Android TV has of its own:

- **Roboto** by Google, in `smarttv/public/fonts/roboto-*.woff2` (cut from Android's own file by
  `smarttv/scripts/gen/cut_roboto.py`), under the [Apache License 2.0](licenses/Roboto-Apache-2.0.txt).
- Three symbols of **Noto Sans Symbols** by Google, in `smarttv/public/fonts/symbols.woff2` (cut by
  `smarttv/scripts/gen/cut_symbols.py`), under the [SIL Open Font License 1.1](licenses/NotoSansSymbols-OFL.txt).
- The emoji the app draws (profile pictures, match signs), as the **Noto Color Emoji** v2.038 drawings Android shows, in
  `smarttv/public/emoji/*.svg` (fetched by `smarttv/scripts/gen/fetch_emoji.mjs`), under the
  [Apache License 2.0](licenses/NotoEmoji-Apache-2.0.txt).

## Profile avatars

The illustrated avatars in `app/src/main/assets/avatars/` were made with [DiceBear](https://www.dicebear.com)
(code under the MIT license) by `tools/avatars/generate.mjs`. The designs:

- **Bottts** by Pablo Stanley ([bottts.com](https://bottts.com/)): free for personal and commercial use.
- **Avataaars** by Pablo Stanley ([avataaars.com](https://avataaars.com/)): free for personal and commercial use.
- **Fun Emoji** by Davis Uche, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Generated from the
  original design; not changed otherwise.
- **Pixel Art** by DiceBear, under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

The full license texts are in `licenses/dicebear-*.txt`. The app also names the designers in Settings.

## Data and services

- **TMDB.** Posters, trending lists, recommendations and streaming-service logos use the TMDB API.
  This product uses the TMDB API but is not endorsed or certified by TMDB. Use is subject to the
  [TMDB API terms](https://www.themoviedb.org/api-terms-of-use).
- **JustWatch.** Which titles are on which streaming service, and the services' logos, are
  watch-provider data that TMDB gets from JustWatch.
- **TheIntroDB and IntroDB.** "Skip intro", "Skip recap" and the next-episode countdown use community
  timestamps from [TheIntroDB](https://theintrodb.org) (by TMDB id) and [IntroDB](https://introdb.app)
  (by IMDb id, looked up through TMDB), combined so that one source's mistake does not skip any story.
- **TVmaze.** The days new episodes come out are TMDB's, corrected with data from [TVmaze](https://www.tvmaze.com)
  (by IMDb id, looked up through TMDB), under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
- **Your IPTV provider.** BoschTV contains no content; everything it shows comes from the
  subscription you log in with.

## Trademarks

The names and logos of streaming services (Netflix, Prime Video, Disney+, Videoland, HBO Max, Apple TV,
SkyShowtime, Viaplay, NPO Start, NLZIET, Paramount+, Discovery+, Pathé Thuis, Hulu, Peacock, Streamz,
VTM GO, VRT MAX, BBC iPlayer, Canal+, KIJK, MGM+, Crunchyroll, National Geographic) are trademarks of
their respective owners. BoschTV shows them only to label which service a title belongs to and is not
affiliated with, endorsed by or sponsored by any of them. The logos are not part of this repository:
the app loads them from TMDB's watch-provider data (by JustWatch) at runtime.
