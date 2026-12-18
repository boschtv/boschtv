#!/usr/bin/env bash
# Starts a Simulator with Chromium's remote-debugging port, in the background, and prints its process id.
# Usage: inspect.sh [folder] [version, default 22] [port, default 9322]
# Then: node scripts/cdp-sim.mjs --shot out.png --keys 39,39,40   (works with the Mac screen locked)
# Stop it with `kill <pid>`.
#
# The Simulator reads its first argument as the app folder, whatever it looks like. A flag in front
# (`--remote-debugging-port=..` first) is taken as the folder: it shows a modal "Can not found
# 'appinfo.json'" box that blocks the whole process, so the DevTools port listens but never answers.
# The flag goes last. A second Simulator of the same version while one is running does the same.
set -e
. "$(dirname "$0")/_common.sh"
src="$(pick_folder "$1")"; ver="${2:-22}"; port="${3:-9322}"
app="$(stage_app "$src")"
dir="$(sim_dir "$ver")"
# The program is the one file in Contents/MacOS: "webOS_TV_22_Simulator", but "webOS_TV_26_Simulator_1.5.0".
macos="$(ls -d "$dir"/*.app)/Contents/MacOS"
bin="$macos/$(ls "$macos" | head -1)"
[ -x "$bin" ] || { echo "No Simulator program in $macos" >&2; exit 1; }
nohup "$bin" "$app" '{}' --remote-debugging-port="$port" >/dev/null 2>&1 &
echo "Simulator $ver started, pid $!, DevTools on http://127.0.0.1:$port/json"
