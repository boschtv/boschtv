#!/bin/bash
# Screenshot of the running TV Simulator window through its debug port (no macOS screen-recording permission needed).
# Usage: screenshot.sh [file.png] [port]   Needs run-simulator.sh. (A real TV has no CLI screenshot.)
here="$(cd "$(dirname "$0")" && pwd)"
export NODE_EXTRA_CA_CERTS=/etc/ssl/cert.pem   # this Mac needs it for Node HTTPS
node "$here/cdp.mjs" shot "${2:-9433}" "${1:-$here/../proof/simulator.png}"
