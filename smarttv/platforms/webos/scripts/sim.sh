#!/usr/bin/env bash
# Runs a folder in a webOS TV Simulator. Usage: sim.sh [folder] [simulator version, default 22]
# Versions: 6.0 (2021, Chromium 79), 22 (Chromium 87), 26 (Chromium 132).
set -e
. "$(dirname "$0")/_common.sh"
src="$(pick_folder "$1")"; ver="${2:-22}"
app="$(stage_app "$src")"
"$ARES/ares-launch" -s "$ver" -sp "$(sim_dir "$ver")" "$app"
