#!/usr/bin/env python3
"""Smoke-test the interactive page and capture UI preview screenshots."""
from __future__ import annotations

import json
from pathlib import Path

from playwright.sync_api import sync_playwright

from render_frames import DEFAULT_CHROME, PROJECT, serve


def main():
    docs = PROJECT / "docs"
    docs.mkdir(parents=True, exist_ok=True)
    server, port = serve(PROJECT)
    url = f"http://127.0.0.1:{port}/index.html"
    logs = []
    report = {}
    with sync_playwright() as p:
        launch_options = dict(
            headless=True,
            args=[
                "--use-angle=swiftshader",
                "--enable-webgl",
                "--ignore-gpu-blocklist",
                "--enable-unsafe-swiftshader",
                "--autoplay-policy=no-user-gesture-required",
                "--hide-scrollbars",
            ],
        )
        if DEFAULT_CHROME:
            launch_options["executable_path"] = DEFAULT_CHROME
        browser = p.chromium.launch(**launch_options)
        page = browser.new_page(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
        page.on("console", lambda msg: logs.append(f"[{msg.type}] {msg.text}"))
        page.on("pageerror", lambda exc: logs.append(f"[pageerror] {exc}"))

        page.goto(url, wait_until="load")
        page.wait_for_function("() => window.__GALAXY__ && window.__GALAXY__.ready", timeout=60000)
        page.wait_for_timeout(1300)
        report["info"] = page.evaluate("window.__GALAXY_INFO__")
        report["html_error"] = page.evaluate("window.__GALAXY_ERROR__ || null")
        report["boot_hidden"] = page.evaluate("document.getElementById('boot').classList.contains('is-done')")

        # Clean picture (no HUD) at 1440×900.
        page.mouse.move(720, 20)
        page.wait_for_timeout(300)
        page.evaluate("document.body.classList.remove('ui-visible')")
        page.wait_for_timeout(650)
        page.screenshot(path=str(docs / "desktop_clean.png"))

        # Wake controls and hover the HUD.
        page.mouse.move(720, 850)
        page.wait_for_timeout(250)
        page.hover("#hud")
        page.wait_for_timeout(550)
        page.screenshot(path=str(docs / "desktop_ui.png"))

        # Playback ticks forward.
        t0 = page.evaluate("window.__GALAXY__.state.t")
        page.wait_for_timeout(450)
        t1 = page.evaluate("window.__GALAXY__.state.t")
        report["advances"] = {"t0": t0, "t1": t1, "playing": page.evaluate("window.__GALAXY__.state.playing")}

        # Pause / resume with the button and Space.
        page.click("#play")
        page.wait_for_timeout(120)
        paused = page.evaluate("window.__GALAXY__.state.playing")
        page.keyboard.press("Space")
        page.wait_for_timeout(120)
        resumed = page.evaluate("window.__GALAXY__.state.playing")
        report["pause_toggle"] = {"after_click_playing": paused, "after_space_playing": resumed}

        # Timeline seek.
        page.evaluate(
            """() => {
              const el = document.getElementById('timeline');
              el.value = '3.3';
              el.dispatchEvent(new Event('input', {bubbles: true}));
              el.dispatchEvent(new Event('change', {bubbles: true}));
            }"""
        )
        page.wait_for_timeout(150)
        report["seek"] = {
            "t": page.evaluate("window.__GALAXY__.state.t"),
            "clock": page.inner_text("#clock"),
        }

        # Sound toggle.
        page.click("#sound")
        page.wait_for_timeout(700)
        report["sound"] = page.evaluate(
            """() => { const a = document.getElementById('bgm'); return {
              stateOn: window.__GALAXY__.state.soundOn,
              paused: a.paused, currentTime: a.currentTime,
              readyState: a.readyState, duration: a.duration
            }; }"""
        )

        # Double-click-ish pointerup on canvas toggles fullscreen in real browsers;
        # skip it in headless. Test loop toggle + keyboard reset.
        page.click("#loop")
        report["loop_after_click"] = page.evaluate("window.__GALAXY__.state.looping")
        page.keyboard.press("KeyR")
        page.wait_for_timeout(120)
        report["after_r"] = page.evaluate("({t: window.__GALAXY__.state.t, playing: window.__GALAXY__.state.playing})")

        # Mobile layout screenshot.
        mob = browser.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=1)
        mob.on("console", lambda msg: logs.append(f"[mobile:{msg.type}] {msg.text}"))
        mob.goto(url, wait_until="load")
        mob.wait_for_function("() => window.__GALAXY__ && window.__GALAXY__.ready", timeout=60000)
        mob.wait_for_timeout(900)
        mob.mouse.move(195, 800)
        mob.wait_for_timeout(600)
        mob.screenshot(path=str(docs / "mobile_ui.png"))
        report["mobile_overflow"] = mob.evaluate(
            "({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,"
            " sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight})"
        )
        mob.close()
        browser.close()
    server.shutdown()
    report["console"] = logs
    (docs / "player_test.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
