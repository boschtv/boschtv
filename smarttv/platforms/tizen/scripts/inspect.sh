#!/bin/bash
# Opens the simulator's remote inspector in Chrome. Run run-simulator.sh first. Usage: inspect.sh [port]
PORT="${1:-9433}"
curl -s "http://localhost:$PORT/json" | head -c 600; echo
open -a "Google Chrome" "http://localhost:$PORT"
