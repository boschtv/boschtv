#!/usr/bin/env python3
"""Writes dist/desktop.json, which tells the desktop app that a new version is out.

    python3 tools/desktop-release.py <version> <release notes> <folder with the packages>

The app (smarttv/platforms/desktop/update.js) fetches it from releases/latest/download/desktop.json, so it must be
attached to the very release whose packages it describes; tools/release.sh does that. Every package is named with
its sha256: the app installs nothing else.
"""
import hashlib
import json
import os
import sys

FILES = ["boschtv-mac-apple-silicon.dmg", "boschtv-mac-intel.dmg", "boschtv-windows.exe", "boschtv-linux.AppImage", "boschtv-linux.deb"]

if len(sys.argv) != 4:
    sys.exit(__doc__)
version, notes, folder = sys.argv[1:]
files = {}
for name in FILES:
    with open(os.path.join(folder, name), "rb") as f:
        files[name] = {"sha256": hashlib.file_digest(f, "sha256").hexdigest() if hasattr(hashlib, "file_digest") else hashlib.sha256(f.read()).hexdigest()}
with open(os.path.join(folder, "desktop.json"), "w", encoding="utf-8") as f:
    json.dump({"version": version, "notes": notes or None, "files": files}, f, ensure_ascii=False, indent=2)
    f.write("\n")
