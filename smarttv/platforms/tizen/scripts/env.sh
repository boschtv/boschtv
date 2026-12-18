# Sourced by the other scripts. Sets up Java, the Tizen tools and the Node certificate workaround.
export NODE_EXTRA_CA_CERTS=/etc/ssl/cert.pem   # this Mac needs it for Node HTTPS
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home}"
export TIZEN_STUDIO="${TIZEN_STUDIO:-$HOME/tizen-studio}"
export PATH="$JAVA_HOME/bin:$TIZEN_STUDIO/tools/ide/bin:$TIZEN_STUDIO/tools:$PATH"
PLATFORM_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SMARTTV_DIR="$(cd "$PLATFORM_DIR/../.." && pwd)"
REPO_DIR="$(cd "$SMARTTV_DIR/.." && pwd)"
VERSION="$(sed -n 's/^versionName=//p' "$REPO_DIR/version.properties")"
PROFILE="${TIZEN_PROFILE:-boschtv-local}"   # security profile used for signing
APP_ID="BoschTV001.BoschTV"
SIM_BIN="$TIZEN_STUDIO/tools/sec-tv-simulator/nwjs.app/Contents/MacOS/nwjs"
SIM_APP="$TIZEN_STUDIO/tools/sec-tv-simulator/nwjs.app/Contents/Resources/app.nw"
