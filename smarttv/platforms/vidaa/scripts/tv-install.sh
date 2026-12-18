#!/usr/bin/env bash
# UNTESTED (no VIDAA TV available). There is no command-line install on VIDAA. This prints the steps for the
# built-in route from the VIDAA guide (section 2): hisense://debug in the TV browser.
#   scripts/tv-install.sh https://your-host.example/boschtv/
URL="${1:-https://YOUR-HOST/boschtv/}"
cat <<TXT
On the TV (Hisense/Toshiba/Sharp running VIDAA, U4 or later):
 1. Open the TV's Browser app. Type  hisense://debug  in the address bar, press OK.
    (Newer firmware may no longer have this page: see README, Getting it on a TV.)
 2. App Name: BoschTV
    App Url:  $URL        (must start with http or https)
    Thumbnail: ${URL}vidaa-icons/thumbnail.png   IconSmall: ${URL}vidaa-icons/icon-small.png   IconLarge: ${URL}vidaa-icons/icon-large.png
    Resolution: 1080
 3. Press Install. Press Exit on the remote, then open Apps. BoschTV is at the bottom. Red key uninstalls it.
 4. For the inspector: on the same page scroll to the bottom, press debug_on, unplug and replug the TV.
    Then run  scripts/inspect.sh <tv-ip>  (port 9226).
TXT
