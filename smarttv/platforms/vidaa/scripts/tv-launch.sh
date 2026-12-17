#!/usr/bin/env bash
# UNTESTED. VIDAA has no remote launch command for web apps. Launch from the TV: Exit, Apps, BoschTV (docs: guide section 2).
# With debug mode on, you can see the running page at http://<tv-ip>:9226 (docs: guide 9.9). Usage: tv-launch.sh <tv-ip>
IP="${1:?usage: tv-launch.sh <tv-ip>}"
echo "Start BoschTV with the remote (Apps row). Then the page list is at http://$IP:9226/json"
curl -s -m 5 "http://$IP:9226/json" || echo "inspector not reachable: debug mode off, wrong IP, or this model hides it"
