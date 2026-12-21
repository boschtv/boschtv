#!/usr/bin/env python3
"""Writes the app list that LG's Homebrew Channel reads, so an LG TV can install and update BoschTV itself.

    python3 tools/lg-homebrew.py <version> <path to boschtv-lg.ipk> [owner/repo]

Writes two files:
  docs/install/lg.json             the list (one app). Homebrew Channel loads it from
                                   https://raw.githubusercontent.com/<repo>/main/docs/install/lg.json
                                   or, shorter to type on a TV, https://boschtv.github.io/boschtv/lg.json
                                   (.github/workflows/lg-list.yml), once someone adds that address under
                                   Settings > Add repository.
  dist/boschtv-lg.manifest.json    the same app description on its own, attached to the release.

tools/release.sh runs this for every full release; commit docs/install/lg.json with version.properties.
Until that commit is on main, TVs keep offering the previous version, which still installs.

Why the description sits inside the list: Homebrew Channel fetches the list from the page itself, so the
answer needs CORS headers. raw.githubusercontent.com sends them; GitHub's release downloads do not, so a
separate manifestUrl pointing at a release would not load. The .ipk itself is fetched by Homebrew
Channel's own service, which needs no CORS, so ipkUrl can point at the release.

Field names follow what Homebrew Channel 0.8 reads (frontend/views/BrowserPanel.js and DetailsPanel.js):
packages[].id, title, iconUri, shortDescription, manifest{id, version, type, title, appDescription,
iconUri, sourceUrl, rootRequired, ipkUrl, ipkHash.sha256}.
"""
import hashlib
import json
import os
import sys

if len(sys.argv) < 3:
    sys.exit(__doc__)
version, ipk = sys.argv[1], sys.argv[2]
repo = sys.argv[3] if len(sys.argv) > 3 else "boschtv/boschtv"
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")

with open(ipk, "rb") as f:
    sha256 = hashlib.sha256(f.read()).hexdigest()

icon = f"https://raw.githubusercontent.com/{repo}/main/smarttv/platforms/webos/icons/largeIcon.png"
manifest = {
    "id": "nl.boschtv.tv",
    "version": version,
    "type": "web",
    "title": "BoschTV",
    "appDescription": "Your own IPTV subscription as a streaming service",
    "iconUri": icon,
    "sourceUrl": f"https://github.com/{repo}",
    "rootRequired": False,
    # A fixed version's file, not releases/latest: the hash above is for exactly this file.
    "ipkUrl": f"https://github.com/{repo}/releases/download/v{version}/boschtv-lg.ipk",
    "ipkHash": {"sha256": sha256},
}
listing = {
    "packages": [
        {
            "id": manifest["id"],
            "title": manifest["title"],
            "iconUri": icon,
            "shortDescription": "A player for your own IPTV subscription (Xtream Codes login). "
            "It contains no channels, films or series. Guide: "
            f"https://github.com/{repo}/blob/main/docs/install/lg.md",
            "manifest": manifest,
        }
    ]
}


def write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")


write(os.path.join(root, "docs", "install", "lg.json"), listing)
write(os.path.join(root, "dist", "boschtv-lg.manifest.json"), manifest)
print(f"docs/install/lg.json and dist/boschtv-lg.manifest.json: BoschTV {version}, sha256 {sha256[:12]}…")
