#!/usr/bin/env bash
# Opens the Chrome DevTools of the page started by dev.sh (laptop), or prints how to reach a real TV's inspector.
source "$(dirname "$0")/_common.sh"
if [ -n "${1:-}" ]; then
  # Real TV: debug mode must be on (see README, Getting it on a TV). Port 9226 on U4 and later (docs: guide 9.9).
  echo "Open in Chrome on a computer on the same network:  http://$1:9226"; open -a "Google Chrome" "http://$1:9226"
else
  echo "DevTools of the laptop page: http://127.0.0.1:$DEBUG_PORT"; open -a "Google Chrome" "http://127.0.0.1:$DEBUG_PORT"
fi
