#!/bin/bash
# UNTESTED (no Samsung TV available). Installs the .wgt on a real TV in Developer Mode.
# Needs: TV IP, the TV's Developer Mode set to this Mac's IP, and a security profile with a Samsung DISTRIBUTOR
# certificate that contains the TV's DUID (the local author-only profile will be refused). See README "Getting it on a TV".
# Usage: tv-install.sh <tv-ip> [package.wgt]   env: TIZEN_PROFILE=<profile made in Certificate Manager>
set -e
. "$(dirname "$0")/env.sh"
TV="${1:?usage: tv-install.sh <tv-ip> [package.wgt]}"
WGT="${2:-$SMARTTV_DIR/dist/BoschTV-tizen-$VERSION.wgt}"
sdb connect "$TV"
TARGET="$(sdb devices | awk -v ip="$TV" '$1 ~ ip {print $3; exit}')"
[ -n "$TARGET" ] || { echo "TV not listed by 'sdb devices'"; exit 1; }
echo "target: $TARGET"
# Re-sign with the distributor profile if one is given (the .wgt from package.sh uses TIZEN_PROFILE).
tizen install -n "$WGT" -t "$TARGET"
