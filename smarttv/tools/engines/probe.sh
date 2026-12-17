#!/usr/bin/env bash
# Serve smarttv/probe, run it in every engine, write RESULTS.md.
#   ./probe.sh [majors...]      default: all engines below
# Output: out/<major>/{console.json,screen.png,probe.json,run.json} and RESULTS.md next to this script.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
PROBE_DIR="$(cd "$HERE/../../probe" && pwd)"
# npm/node HTTPS needs this certificate bundle on this machine
export NODE_EXTRA_CA_CERTS=/etc/ssl/cert.pem
ENGINES=("$@"); [ ${#ENGINES[@]} -eq 0 ] && ENGINES=(53 56 63 68 69 76 79 85 87 94 108 120)
JOBS="${JOBS:-3}"

# Pick a free port (not 8089, 8090, 8091, 3000).
PORT=""
for p in $(seq 18700 18800); do
  if ! lsof -nP -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1; then PORT=$p; break; fi
done
[ -z "$PORT" ] && { echo "no free port" >&2; exit 1; }

(cd "$PROBE_DIR" && exec python3 -m http.server "$PORT" --bind 0.0.0.0 >/dev/null 2>&1) &
SRV=$!
trap 'kill "$SRV" 2>/dev/null' EXIT   # only the server we started, by its process id
sleep 1

rm -rf "$HERE/out"; mkdir -p "$HERE/out"
run_one() {
  node "$HERE/run.mjs" "$1" "http://localhost:$PORT/index.html" --out "$HERE/out/$1" --wait 2000 --keys 'DOWN,RIGHT,OK,BACK' > "$HERE/out/run-$1.log" 2>&1
  echo "engine $1 exit $?"
}
# Run up to $JOBS engines at the same time.
for m in "${ENGINES[@]}"; do
  while [ "$(jobs -rp | wc -l)" -ge "$JOBS" ]; do sleep 1; done
  run_one "$m" &
done
wait "$(jobs -rp | grep -v "^$SRV$" | tr '\n' ' ')" 2>/dev/null
while [ "$(jobs -rp | grep -vc "^$SRV$")" -gt 0 ]; do sleep 1; done

node "$HERE/results.mjs" "$HERE/out" > "$HERE/RESULTS.md" && echo "wrote $HERE/RESULTS.md"
