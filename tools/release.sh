#!/usr/bin/env bash
# Builds a new version of BoschTV and publishes it, so installed copies offer the update.
#
#   tools/release.sh 2.3.0 "Tv-gids met tijdlijn"     version name + release notes (shown in the app)
#   tools/release.sh 2.3.0 "…" --dry-run              build and write dist/, publish nothing
#   tools/release.sh 2.3.0 "…" --own-logos            also put your own logo files (app/src/main/assets/icons)
#                                                     in the public app; by default releases use TMDB's logos only
#   tools/release.sh 2.3.0 "…" --android-only         leave the LG, Samsung and VIDAA packages out. Only for a
#                                                     Google TV fix that cannot wait: until the next full release
#                                                     the download links in docs/install/ lead nowhere.
#
# Publishes to the GitHub repo in RELEASE_REPO (default boschtv/boschtv) as release
# v<version>, with boschtv.apk, update.json and the APK's compilation profiles (boschtv-<api>.dm: installed
# together with the APK, Android compiles the app at once instead of running it slowly until some idle
# night). The app reads
#   https://github.com/<repo>/releases/latest/download/update.json
# so local.properties needs:  update.url=https://github.com/<repo>/releases/latest/download/update.json
# For boschtv/boschtv the script first writes local.properties from Infisical (tools/keys.py pull), and stops when it cannot.
#
# The same release carries the app for the other TVs (smarttv/, one shared app), built from the same
# version: boschtv-lg.ipk, boschtv-samsung.wgt (not signed: a Samsung TV takes only what its owner signed
# for it) and boschtv-vidaa.zip, and the desktop app (smarttv/platforms/desktop): boschtv-mac-apple-silicon.dmg,
# boschtv-mac-intel.dmg, boschtv-windows.exe, boschtv-linux.AppImage and boschtv-linux.deb. Their names never
# change, so
#   https://github.com/<repo>/releases/latest/download/boschtv-lg.ipk
# is always the newest one; docs/install/ links to them.
# desktop.json tells the desktop app about it (tools/desktop-release.py); without it, as after --android-only, that
# app cannot look for a new version until the next full release.
# It also writes docs/install/lg.json, the app list LG's Homebrew Channel reads (tools/lg-homebrew.py). They need Node.js and, for the fonts, Python with
# fonttools and brotli (smarttv/README.md). Nothing is published when their checks or builds fail.
set -euo pipefail
cd "$(dirname "$0")/.."

NAME="${1:?Usage: tools/release.sh <version, e.g. 2.3.0> <release notes> [--dry-run] [--own-logos] [--android-only]}"
NOTES="${2:-}"
DRY=""; OWN=""; ONLY=""
for a in "${@:3}"; do case "$a" in --dry-run) DRY="$a" ;; --own-logos) OWN="$a" ;; --android-only) ONLY="$a" ;; *) echo "Unknown option: $a" >&2; exit 1 ;; esac; done
REPO="${RELEASE_REPO:-boschtv/boschtv}"

: "${JAVA_HOME:=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home}"
: "${ANDROID_HOME:=/opt/homebrew/share/android-commandlinetools}"
export JAVA_HOME ANDROID_HOME PATH="$JAVA_HOME/bin:$PATH"

# The official builds always take their keys fresh from Infisical: 2.43.0 was built with an older local.properties and
# went out without the sync server. A fork has keys of its own, in its own local.properties.
if [ "$REPO" = boschtv/boschtv ]; then tools/keys.py pull; fi
grep -q '^update.url=' local.properties 2>/dev/null || { echo "local.properties has no update.url; the released app would never look for updates. The owner's keys: tools/keys.py pull" >&2; exit 1; }

# Every release gets a higher versionCode: that is what the app compares.
CODE=$(( $(sed -n 's/^versionCode=//p' version.properties) + 1 ))
printf 'versionCode=%s\nversionName=%s\n' "$CODE" "$NAME" > version.properties
# Your own logo files are for your own builds; a public release shows TMDB's logos unless asked otherwise.
ICONS=app/src/main/assets/icons
if [ -z "$OWN" ] && [ -d "$ICONS" ]; then
    # Set aside outside the assets folder (anything inside it would still be packed into the app).
    mkdir -p dist && rm -rf dist/.icons-aside && mv "$ICONS" dist/.icons-aside
    trap 'mv dist/.icons-aside "$ICONS"' EXIT
    echo "Leaving your own logos out of this public build (use --own-logos to include them)."
fi
# Gradle keeps a merged copy of the assets; clear it so the build reflects exactly what is in the folder.
rm -rf app/build/intermediates/assets app/build/intermediates/merged_assets app/build/intermediates/compressed_assets
echo "Building $NAME (versionCode $CODE)…"
./gradlew :app:testDebugUnitTest :app:assembleRelease -q

mkdir -p dist
rm -f dist/boschtv-*.dm
cp app/build/outputs/apk/release/app-release.apk dist/boschtv.apk
# One profile per range of Android versions, named by the lowest version it is for (output-metadata.json).
DMS=$(python3 - "$NAME" "$REPO" <<'PY'
import json, shutil, sys
name, repo = sys.argv[1:]
meta = json.load(open("app/build/outputs/apk/release/output-metadata.json"))
out = {}
for b in meta.get("baselineProfiles", []):
    api = b["minApi"]
    shutil.copy("app/build/outputs/apk/release/" + b["baselineProfiles"][0], f"dist/boschtv-{api}.dm")
    out[str(api)] = f"https://github.com/{repo}/releases/download/v{name}/boschtv-{api}.dm"
print(json.dumps(out))
PY
)
APK_URL="https://github.com/$REPO/releases/download/v$NAME/boschtv.apk"
python3 - "$CODE" "$NAME" "$APK_URL" "$NOTES" "$DMS" > dist/update.json <<'PY'
import json, sys
code, name, apk, notes, dms = sys.argv[1:]
print(json.dumps({"versionCode": int(code), "versionName": name, "apk": apk, "dm": json.loads(dms), "notes": notes or None}, ensure_ascii=False, indent=2))
PY
echo "dist/ ready: boschtv.apk ($(du -h dist/boschtv.apk | cut -f1)), $(ls dist/boschtv-*.dm 2>/dev/null | wc -l | tr -d ' ') profiles, update.json"

# The other TVs. Checked like the Android app is (its unit tests ran above), then one package per TV.
TVS=()
DESKTOP=(boschtv-mac-apple-silicon.dmg boschtv-mac-intel.dmg boschtv-windows.exe boschtv-linux.AppImage boschtv-linux.deb)
rm -f dist/desktop.json dist/boschtv-lg.ipk dist/boschtv-lg.manifest.json dist/boschtv-samsung.wgt dist/boschtv-vidaa.zip
for f in "${DESKTOP[@]}"; do rm -f "dist/$f"; done
if [ -z "$ONLY" ]; then
    echo "Building the LG, Samsung, VIDAA and desktop packages…"
    # Node on a Mac does not always know the system's certificates; npm then cannot download anything.
    if [ -z "${NODE_EXTRA_CA_CERTS:-}" ] && [ -f /etc/ssl/cert.pem ]; then export NODE_EXTRA_CA_CERTS=/etc/ssl/cert.pem; fi
    for d in smarttv smarttv/platforms/webos smarttv/platforms/vidaa smarttv/platforms/desktop; do
        # What is installed has to be what the lock file says; installing again only when it is not.
        [ "$d/node_modules/.package-lock.json" -nt "$d/package-lock.json" ] || (cd "$d" && npm ci --no-audit --no-fund)
    done
    # The old-TV check comes last: it then reads the built code too.
    (cd smarttv && npm run gen && npm run typecheck && npm test && npm run package -- release && npm run lint)
    for f in boschtv-lg.ipk boschtv-samsung.wgt boschtv-vidaa.zip "${DESKTOP[@]}"; do cp "smarttv/dist/release/$f" "dist/$f"; TVS+=("dist/$f"); done
    # The list LG's Homebrew Channel reads (docs/install/lg.md): commit docs/install/lg.json with
    # version.properties, then TVs that added the list offer this version.
    python3 tools/lg-homebrew.py "$NAME" dist/boschtv-lg.ipk "$REPO"
    TVS+=("dist/boschtv-lg.manifest.json")
    # What the desktop app reads to bring itself up to date.
    python3 tools/desktop-release.py "$NAME" "$NOTES" dist
    TVS+=("dist/desktop.json")
    echo "dist/ ready: $(for f in "${TVS[@]}"; do printf '%s (%s) ' "${f#dist/}" "$(du -h "$f" | cut -f1)"; done)"
else
    echo "Leaving the LG, Samsung, VIDAA and desktop packages out of this release (--android-only)."
fi

if [ "$DRY" = "--dry-run" ]; then echo "Dry run: nothing published."; exit 0; fi
# The notes are what the app shows; the release page also says which file is for which TV.
BODY="${NOTES:-BoschTV $NAME}"
if [ -z "$ONLY" ]; then BODY="$BODY

**Which file is for which device** ([how to install](https://github.com/$REPO/blob/main/docs/install/README.md))
- Google TV, Android TV: \`boschtv.apk\`
- LG (webOS): \`boschtv-lg.ipk\`, or add \`https://boschtv.github.io/boschtv/lg.json\` in Homebrew Channel on the TV
- Samsung (Tizen): \`boschtv-samsung.wgt\`, to sign for your own TV before installing
- Hisense and other VIDAA TVs: \`boschtv-vidaa.zip\`
- Mac: \`boschtv-mac-apple-silicon.dmg\` (M chip) or \`boschtv-mac-intel.dmg\`
- Windows: \`boschtv-windows.exe\`
- Linux: \`boschtv-linux.AppImage\`, or \`boschtv-linux.deb\` for Debian and Ubuntu

The other files are for the app's own updates."; fi
gh release create "v$NAME" dist/boschtv.apk dist/boschtv-*.dm dist/update.json ${TVS[@]+"${TVS[@]}"} --repo "$REPO" --title "BoschTV $NAME" --notes "$BODY"
echo "Published. Installed copies offer $NAME within a few hours, or right away via Settings > Check for updates."
if [ -z "$ONLY" ]; then echo "Commit docs/install/lg.json (with version.properties): LG TVs with the Homebrew Channel list offer $NAME once it is on main."; fi
