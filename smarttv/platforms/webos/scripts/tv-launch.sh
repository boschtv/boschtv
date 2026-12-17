#!/usr/bin/env bash
# UNTESTED (no TV here). Starts the installed app on the TV, or with --inspect opens the web inspector.
# Usage: tv-launch.sh [device name] [--inspect]
set -e
. "$(dirname "$0")/_common.sh"
dev="${1:+-d $1}"
if [ "$2" = "--inspect" ]; then "$ARES/ares-launch" $dev --inspect --open "$APP_ID"; else "$ARES/ares-launch" $dev "$APP_ID"; fi
