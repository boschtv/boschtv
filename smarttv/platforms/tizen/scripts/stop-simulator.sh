#!/bin/bash
# Stops the simulator this folder started (by process id).
f="$(cd "$(dirname "$0")/.." && pwd)/.cache/simulator.pid"
[ -f "$f" ] && kill "$(cat "$f")" 2>/dev/null; rm -f "$f"
