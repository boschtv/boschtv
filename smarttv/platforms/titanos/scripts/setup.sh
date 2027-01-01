#!/usr/bin/env bash
# Checks the tools for the Titan OS dev loop and makes a certificate for it. Safe to run twice.
source "$(dirname "$0")/_common.sh"
ok() { echo "ok   $1"; }; bad() { echo "MISSING $1"; MISSING=1; }
MISSING=0
[ -x "$CHROME" ] && ok "Google Chrome" || bad "Google Chrome at $CHROME"
for t in python3 openssl node; do command -v $t >/dev/null && ok $t || bad $t; done
[ "$MISSING" = 0 ] || exit 1
mkdir -p "$CACHE/tls"
if [ ! -f "$CACHE/tls/cert.pem" ] || ! openssl x509 -checkend 0 -noout -in "$CACHE/tls/cert.pem" >/dev/null; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=localhost" \
    -keyout "$CACHE/tls/key.pem" -out "$CACHE/tls/cert.pem" >/dev/null 2>&1 && echo "made self-signed certificate (30 days, local use only)"
fi
echo "setup done"
