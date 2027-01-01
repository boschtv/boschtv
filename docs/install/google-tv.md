# Install BoschTV on Google TV

> **What was tried:** this app runs every day on a real Chromecast with Google TV. The steps
> below are the ones used there. Other TVs with Google TV should work the same way, but their menus
> can have slightly different names. TVs with the older **Android TV** home screen (not "Google TV")
> also run the app, but their menus differ more; those were not checked step by step.

BoschTV is a player. It has no channels, films or series. You need your own IPTV subscription
(server address, username and password). Your login stays on the TV. So do your history and list, unless you choose to
use them on your other devices too (see "Where your data goes").

## What you need

- A TV or stick with Google TV, connected to the internet.
- The remote.
- Your IPTV login: server address, username, password.
- No computer, no account other than the Google account your TV already uses.
- Time: about 10 minutes.

## Install

1. On the TV, open the **Play Store** (in Google TV: **Apps**, then search). Search for
   **Downloader** (by AFTVnews) and install it. Downloader is a free app that downloads a file
   from a web address and opens it.
2. Turn on developer options. Go to **Settings → System → About**. Select **Android TV OS build**
   and press OK seven times, quickly. A message says you are now a developer.
   - Nothing happens? Press faster. On some TVs the line is called **Build** instead.
3. Allow Downloader to install apps. Go to **Settings → Apps → Security & restrictions → Unknown
   sources** and switch on **Downloader**.
   - This lets only Downloader install apps from outside the Play Store. You can switch it off again
     after the install.
4. Open **Downloader**. In the address field, type the code **9379736** and press **Go**.
   - The code is a short link to the newest BoschTV release. Without the code, type the full
     address: `https://github.com/boschtv/boschtv/releases/latest/download/boschtv.apk`
5. The download starts. When it is done, Android asks whether to install BoschTV. Choose
   **Install**.
   - Android may warn that the app is from an unknown source. That is expected for an app from
     outside the Play Store.
   - "App not installed": you may have an older BoschTV signed by someone else (for example a
     copy you built yourself). Remove that one first (see "Remove" below).
6. Choose **Open**, or find **BoschTV** among your apps.
7. Log in. Either type the server address, username and password with the remote, or scan the QR
   code on the login screen with your phone. The QR code opens a page served by the TV itself on
   your home network; you type the login on your phone and it goes straight to the TV. The phone
   must be on the same Wi-Fi as the TV.
8. The first time, the app reads your provider's catalog. That takes a minute or two.

You can delete the downloaded file in Downloader afterwards. It is not needed any more.

## Update

The app checks for new versions itself. When one is out, it shows **BoschTV &lt;version&gt; is here**
with **Update now**. Android then asks whether to install it. Your login, progress and list are kept.

You can also check by hand: **Settings → Check for updates** inside BoschTV.

## Remove

1. On the TV, go to **Settings → Apps**.
2. Choose **BoschTV** (under "See all apps" if it is not listed).
3. Choose **Uninstall** and confirm.

This deletes the app and everything it saved on the TV: login, history and list.

## Does anything expire?

No. There is no developer session and no certificate to renew. Developer options and "Unknown
sources" stay as you set them.

## Where your data goes

- Your login, history, list and progress are kept on the TV.
- If you choose to use your profiles and history on your other devices too, they are encrypted on the TV
  first and then kept on BoschTV's own server. Your username and password are not sent there. You can stop
  this, and delete everything on that server, in Settings.
- The app talks to your provider, and to public services for posters and descriptions (TMDB), skip times
  (TheIntroDB, IntroDB), TV guides, sport scores, subtitles (OpenSubtitles), trailers (YouTube) and new
  versions (GitHub).

## Sources

Read on 2026-12-18:

- Android developers, "Configure on-device developer options" (pressing the build number seven
  times): https://developer.android.com/studio/debug/dev-options
- The steps themselves are the ones used on the project's own Chromecast with Google TV. Google
  has no single official page for the Google TV menu path; third-party guides give the same path
  (Settings → System → About → Android TV OS build).
