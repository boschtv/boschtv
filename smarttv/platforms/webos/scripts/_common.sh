# Shared by the webOS scripts. Source it; do not run it.
export NODE_EXTRA_CA_CERTS=/etc/ssl/cert.pem   # this Mac's npm/node need it for HTTPS
WEBOS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SMARTTV_DIR="$(cd "$WEBOS_DIR/../.." && pwd)"
ARES="$WEBOS_DIR/node_modules/.bin"
SIM_ROOT="${WEBOS_SIM_ROOT:-$HOME/webOS_TV_SDK/Simulator}"
APP_ID="nl.boschtv.tv"
# Folder to run: the argument, else the shared app build, else the hello page.
pick_folder() {
  if [ -n "$1" ]; then echo "$1"
  elif [ -f "$SMARTTV_DIR/dist/webos/index.html" ]; then echo "$SMARTTV_DIR/dist/webos"
  else echo "$WEBOS_DIR/hello"; fi
}
# Copy a folder to build/app and add appinfo.json and icons, so it is a complete webOS app.
stage_app() {
  local src="$1" dst="$WEBOS_DIR/build/app"
  rm -rf "$dst"; mkdir -p "$dst"
  cp -R "$src/." "$dst/"
  cp "$WEBOS_DIR/icons/"*.png "$dst/"
  local v; v="$(sed -n 's/^versionName=//p' "$SMARTTV_DIR/../version.properties" | tr -d '\r')"
  sed "s/\"version\": *\"[^\"]*\"/\"version\": \"$v\"/" "$WEBOS_DIR/appinfo.json" > "$dst/appinfo.json"
  echo "$dst"
}
# Folder that holds the .app of a Simulator version ("22" -> .../webOS_TV_22_Simulator_1.4.1).
sim_dir() {
  local d; d="$(ls -d "$SIM_ROOT"/webOS_TV_"$1"_Simulator_* 2>/dev/null | sort | tail -1)"
  [ -n "$d" ] || { echo "No Simulator '$1' in $SIM_ROOT" >&2; return 1; }
  echo "$d"
}
