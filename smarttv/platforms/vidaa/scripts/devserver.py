#!/usr/bin/env python3
"""Serves a folder the way a VIDAA hosted app is served: a plain page at a URL, no CORS headers.

    devserver.py FOLDER [--port 8195] [--https-port 8196 --cert c.pem --key k.pem] [--shim [KEYS.js]]

--shim adds a laptop key map to every HTML page: scripts/devkeys.js here (with fake Hisense_* functions),
or another platform's file (platforms/titanos/scripts/devkeys.js).
It must never be used for a real TV. The server sends no CORS headers on purpose.
"""
import argparse, http.server, ssl, threading
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("folder")
ap.add_argument("--port", type=int, default=8195)
ap.add_argument("--https-port", type=int, default=0)
ap.add_argument("--cert")
ap.add_argument("--key")
ap.add_argument("--shim", nargs="?", const=str(Path(__file__).parent / "devkeys.js"))
a = ap.parse_args()
root = Path(a.folder).resolve()
shim = Path(a.shim).read_text(encoding="utf-8") if a.shim else ""


class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kw):
        super().__init__(*args, directory=str(root), **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        path = self.translate_path(self.path.split("?")[0])
        if a.shim and path.endswith((".html", "/")) or (a.shim and Path(path).is_dir()):
            f = Path(path) / "index.html" if Path(path).is_dir() else Path(path)
            if f.exists():
                body = f.read_text(encoding="utf-8")
                tag = "<script>" + shim + "</script>"
                body = body.replace("<head>", "<head>" + tag, 1) if "<head>" in body else tag + body
                data = body.encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
        super().do_GET()

    def log_message(self, *args):
        pass


def serve(port, tls):
    s = http.server.ThreadingHTTPServer(("0.0.0.0", port), H)
    if tls:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(a.cert, a.key)
        s.socket = ctx.wrap_socket(s.socket, server_side=True)
    s.serve_forever()


if a.https_port:
    threading.Thread(target=serve, args=(a.https_port, True), daemon=True).start()
print(f"serving {root} on http://0.0.0.0:{a.port}" + (f" and https://0.0.0.0:{a.https_port}" if a.https_port else ""), flush=True)
serve(a.port, False)
