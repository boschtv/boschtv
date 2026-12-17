#!/bin/bash
# Checks the Tizen tools, creates a local test certificate profile if none exists. Safe to run twice.
set -e
. "$(dirname "$0")/env.sh"
[ -x "$JAVA_HOME/bin/java" ] || { echo "Missing JDK 17: brew install openjdk@17"; exit 1; }
if [ ! -x "$TIZEN_STUDIO/tools/ide/bin/tizen" ]; then
  echo "Tizen Studio CLI not found in $TIZEN_STUDIO."
  echo "Install: download 'web-cli_Tizen_Studio_*_macos-64.bin' from https://developer.tizen.org/development/tizen-studio/download"
  echo "then: chmod +x it; ./web-cli*.bin --accept-license $TIZEN_STUDIO"
  echo "then: $TIZEN_STUDIO/package-manager/package-manager-cli.bin install TV-SAMSUNG-Extension-Tools TV-SAMSUNG-Extension-Resources --accept-license"
  exit 1
fi
tizen version
[ -x "$SIM_BIN" ] || { echo "TV Simulator missing: package-manager-cli.bin install TV-SAMSUNG-Extension-Tools"; exit 1; }
echo "TV Simulator: $SIM_BIN (arch: $(file -b "$SIM_BIN" | grep -o 'x86_64\|arm64' | head -1); x86_64 runs through Rosetta 2)"
if ! tizen security-profiles list 2>/dev/null | grep -q "^$PROFILE "; then
  KS="$HOME/tizen-studio-data/keystore/$PROFILE"; mkdir -p "$KS"
  PW="${TIZEN_CERT_PASSWORD:-localdevpass}"   # throwaway password for a local test certificate only
  tizen certificate -a BoschTVLocal -p "$PW" -c NL -o BoschTV -n author -f author -- "$KS"
  tizen security-profiles add -n "$PROFILE" -a "$KS/author.p12" -p "$PW"
fi
tizen security-profiles list
echo "OK. The local profile is an AUTHOR certificate only: fine for the simulator and for packaging, NOT accepted by a real TV (see README)."
