#!/usr/bin/env bash
# UNTESTED (no TV here). Installs the package on a TV that is in Developer Mode.
# One-time: ares-setup-device (add: name, TV IP, port 9922, user prisoner), start Key Server in the
# Developer Mode app, then: ares-novacom --device <name> --getkey (type the passphrase from the TV).
# Usage: tv-install.sh [device name, default: the default device] [ipk]
set -e
. "$(dirname "$0")/_common.sh"
dev="${1:+-d $1}"
ipk="${2:-$(ls -t "$SMARTTV_DIR"/dist/${APP_ID}_*.ipk | head -1)}"
"$ARES/ares-install" $dev "$ipk"
