#!/bin/bash
# Stops the simulator this folder started (by process id).
# The simulator ignores a plain kill (it waits on a close dialog), so this follows with kill -9,
# then stops its helper processes that were left without a parent (checked here, 2026-12-18).
dir="$(cd "$(dirname "$0")/.." && pwd)/.cache"
f="$dir/simulator.pid"
[ -f "$f" ] || exit 0
pid="$(cat "$f")"
kill "$pid" 2>/dev/null; sleep 2
kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null
sleep 1
# Helpers of the same nwjs.app now owned by launchd (parent 1) that name our profile folder or childnacl.js.
app="$(cat "$dir/simulator.app" 2>/dev/null)"
if [ -n "$app" ]; then
  for p in $(ps -ax -o pid=,ppid=,command= | awk -v a="$app" -v d="$dir/sim-profile" '$2==1 && index($0,a) && (index($0,d) || index($0,"childnacl.js")) {print $1}'); do
    kill -9 "$p" 2>/dev/null
  done
fi
rm -f "$f" "$dir/simulator.app"
