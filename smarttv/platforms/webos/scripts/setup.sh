#!/usr/bin/env bash
# Installs or checks the webOS tools. Safe to run twice.
set -e
. "$(dirname "$0")/_common.sh"
cd "$WEBOS_DIR"
[ -x "$ARES/ares-package" ] || npm install --no-audit --no-fund
node scripts/make-icons.mjs
"$ARES/ares" --version 2>/dev/null || "$ARES/ares-package" --version
echo "Simulators in $SIM_ROOT:"; ls "$SIM_ROOT" 2>/dev/null || {
  echo "  none. Download the webOS TV Simulators (macOS) from https://webostv.developer.lge.com/develop/tools/simulator-installation"
  echo "  and unpack each into $SIM_ROOT/<name>/ (the folder holding the .app)."; }
