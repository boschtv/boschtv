#!/bin/bash
# UNTESTED (no Samsung TV available). Installs the .wgt on a real TV in Developer Mode, with the commands
# of Samsung's "Command Line Interface" page. The steps for a person are in docs/install/samsung.md.
#
# Needs: the TV's IP address, the TV's Developer mode set to this computer's IP address, and a package
# signed with a Samsung certificate profile that names this TV (its DUID). The package is signed when it
# is BUILT, not here: build it with
#     TIZEN_PROFILE=<profile made in Certificate Manager> npm run package -- tizen
# A package signed with the local test profile is refused by a TV.
#
# Usage: tv-install.sh <tv-ip> [package.wgt]
set -e
. "$(dirname "$0")/env.sh"
TV="${1:?usage: tv-install.sh <tv-ip> [package.wgt]}"
WGT="${2:-$SMARTTV_DIR/dist/BoschTV-tizen-$VERSION.wgt}"
[ -f "$WGT" ] || { echo "no package at $WGT: build it first (see the top of this script)"; exit 1; }
sdb connect "$TV"
TARGET="$(sdb devices | awk -v ip="$TV" '$1 ~ ip {print $3; exit}')"
[ -n "$TARGET" ] || { echo "TV not listed by 'sdb devices'"; exit 1; }
echo "target: $TARGET"
# "Permit to install applications" of Tizen Studio's Device Manager: sends the certificate's permission to
# the TV. Community guides say a TV refuses the install without it; a TV that does not need it says so.
tizen install-permit -t "$TARGET" || echo "install-permit did not go through; trying the install anyway"
# Samsung's form: the file's name, and after "--" the folder it is in.
tizen install -n "$(basename "$WGT")" -t "$TARGET" -- "$(cd "$(dirname "$WGT")" && pwd)"
