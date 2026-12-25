#!/usr/bin/env python3
"""Render deterministic PNG frames from the WebGL scene with headless Chrome.

Usage:
    python render/render_frames.py                    # all 133 frames
    python render/render_frames.py --indices 0,44,132 # selected preview frames
    python render/render_frames.py --look look.json   # experiment with overrides
"""
from __future__ import annotations

import argparse
import base64
import functools
import http.server
import json
import os
import shutil
import socketserver
import threading
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT = Path(__file__).resolve().parent.parent


def find_chrome() -> str:
    """Locate a local Chrome/Chromium. Override with CHROME_PATH.

    An empty string means Playwright's bundled Chromium should be used
    (install it once with: python -m playwright install chromium).
    """
    env = os.environ.get("CHROME_PATH")
    candidates = [env] if env else []
    candidates += [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
    ]
    for path in candidates:
        if path and Path(path).exists():
            return path
    for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"):
        found = shutil.which(name)
        if found:
            return found
    return ""


DEFAULT_CHROME = find_chrome()


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript; charset=utf-8",
        ".mjs": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".wav": "audio/wav",
        ".json": "application/json",
    }

    def log_message(self, fmt, *args):  # noqa: A003
        pass


class ReusableTCPServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def serve(directory: Path):
    handler = functools.partial(QuietHandler, directory=str(directory))
    server = ReusableTCPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, server.server_address[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out-dir", default=str(PROJECT / "frames"))
    parser.add_argument("--indices", default="", help="comma separated 0-based frame indices")
    parser.add_argument("--prefix", default="f_")
    parser.add_argument("--look", default="", help="JSON file with renderer look overrides")
    parser.add_argument("--keep-open", action="store_true")
    parser.add_argument("--chrome", default=DEFAULT_CHROME)
    parser.add_argument("--timeout", type=int, default=180000)
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    server, port = serve(PROJECT)
    url = f"http://127.0.0.1:{port}/index.html?capture=1"
    look = json.loads(Path(args.look).read_text(encoding="utf-8-sig")) if args.look else None

    logs = []
    t0 = time.time()
    with sync_playwright() as p:
        launch_options = dict(
            headless=True,
            args=[
                "--use-angle=swiftshader",
                "--enable-webgl",
                "--ignore-gpu-blocklist",
                "--enable-unsafe-swiftshader",
                "--disable-gpu-vsync",
                "--hide-scrollbars",
                "--force-color-profile=srgb",
            ],
        )
        if args.chrome:
            launch_options["executable_path"] = args.chrome
        browser = p.chromium.launch(**launch_options)
        page = browser.new_page(viewport={"width": 800, "height": 600}, device_scale_factor=1)
        page.on("console", lambda msg: logs.append(f"[{msg.type}] {msg.text}"))
        page.on("pageerror", lambda exc: logs.append(f"[pageerror] {exc}"))
        page.goto(url, wait_until="load")
        try:
            page.wait_for_function(
                "() => window.__GALAXY__ || window.__GALAXY_ERROR__", timeout=args.timeout
            )
        except Exception:
            print("Timed out waiting for renderer. Logs:")
            print("\n".join(logs))
            browser.close()
            server.shutdown()
            raise
        error = page.evaluate("window.__GALAXY_ERROR__ || null")
        if error:
            print("RENDERER ERROR:\n" + error)
            print("\n".join(logs))
            browser.close()
            server.shutdown()
            raise SystemExit(1)
        info = page.evaluate("window.__GALAXY_INFO__")
        print("renderer:", json.dumps(info, ensure_ascii=False))
        if look:
            page.evaluate("(patch) => Object.assign(window.__GALAXY__.look, patch)", look)
            print("applied look overrides:", json.dumps(look, ensure_ascii=False))

        if args.indices:
            indices = [int(x) for x in args.indices.split(",") if x.strip() != ""]
        else:
            indices = list(range(info["frames"]))

        t_render = time.time()
        for n, idx in enumerate(indices):
            page.evaluate("(i) => window.__GALAXY__.renderFrame(i)", idx)
            data_url = page.evaluate("window.__GALAXY__.toDataURL()")
            raw = base64.b64decode(data_url.split(",", 1)[1])
            suffix = f"{idx + 1:04d}" if not args.indices else f"p{idx + 1:04d}"
            (out_dir / f"{args.prefix}{suffix}.png").write_bytes(raw)
            if n == 0 or (n + 1) % 20 == 0 or n + 1 == len(indices):
                print(f"  rendered {n + 1}/{len(indices)} (frame {idx + 1}) "
                      f"[{time.time() - t_render:.1f}s]")

        if args.keep_open:
            print("Keeping browser open on", url)
            input("Press Enter to close...")
        browser.close()

    server.shutdown()
    if logs:
        print("browser logs:")
        for line in logs[-30:]:
            print(" ", line)
    print(f"done in {time.time() - t0:.1f}s → {out_dir}")


if __name__ == "__main__":
    main()
