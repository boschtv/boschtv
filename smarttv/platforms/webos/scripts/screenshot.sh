#!/usr/bin/env bash
# Screenshot of the running Simulator window (macOS). Needs an unlocked screen and Screen Recording
# permission for the terminal. On a real TV there is no screenshot command in ares-cli.
# Usage: screenshot.sh out.png
set -e
out="${1:-simulator.png}"
echo "Click the Simulator window (the pointer turns into a camera)."
screencapture -x -o -w "$out"
echo "saved $out"
