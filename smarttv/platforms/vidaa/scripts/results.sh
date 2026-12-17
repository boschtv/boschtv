#!/usr/bin/env bash
# Runs all test buttons of hello/ (or another folder) in headless Chrome, prints the on-screen report, saves a screenshot.
#   scripts/results.sh [--ua u4|u6|u9] [--https] [--relaxed] [--shot file.png] [--folder dir] [--provider host:port]
source "$(dirname "$0")/_common.sh"
UA=u6; HTTPS=0; RELAXED=""; SHOT="$ROOT/proof/screenshot.png"; FOLDER="$ROOT/hello"; PROV=""
while [ $# -gt 0 ]; do case "$1" in --ua) UA="$2"; shift ;; --https) HTTPS=1 ;; --relaxed) RELAXED=1 ;; --shot) SHOT="$2"; shift ;; --folder) FOLDER="$2"; shift ;; --provider) PROV="$2"; shift ;; esac; shift; done
"$HERE/dev.sh" "$FOLDER" --no-open >/dev/null
URL="http://127.0.0.1:$HTTP_PORT/?auto"; [ $HTTPS = 1 ] && URL="https://localhost:$HTTPS_PORT/?auto"
[ -n "$PROV" ] && URL="$URL&provider=$PROV"
rm -rf "$CACHE/chrome-profile-results"
node "$HERE/cdp-run.mjs" "$CHROME" "$CACHE/chrome-profile-results" "$URL" "$(ua_for $UA)" 66 "$SHOT" $RELAXED
"$HERE/dev.sh" stop >/dev/null
