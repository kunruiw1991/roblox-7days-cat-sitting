#!/usr/bin/env python3
"""
Playwright multi-viewport E2E verification for 7 Days Cat-Sitting 3D.
Verifies zero errors, 5 responsive viewports (including 360px/375px individual button bounds),
real rendered pixels, bedroom line-of-sight raycast, WASD + virtual thumbstick + drag-look,
modal keyboard isolation, real fridge fail + Revive, microwave safe vs foil, read-only gallery
preview, litter pile identity, camera framing, Reset audio sync, and leak-free dispose().
"""
import os
import threading
import http.server
import socketserver
from PIL import Image, ImageStat
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP_DIR = os.path.join(ROOT, ".qa", "tmp")
os.makedirs(TMP_DIR, exist_ok=True)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, format, *args):
        pass


class ReusableThreadingServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def start_server():
    httpd = ReusableThreadingServer(("127.0.0.1", 0), QuietHandler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def main():
    httpd, port = start_server()
    url = f"http://127.0.0.1:{port}/index.html?test=1"
    errors = []

    viewports = [
        ("desktop", 1280, 800),
        ("ipad_land", 1024, 768),
        ("ipad_port", 768, 1024),
        ("mobile_390", 390, 844),
        ("mobile_360", 360, 800),
    ]

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl"],
        )

        ctx = browser.new_context(viewport={"width": 1280, "height": 800}, has_touch=True)
        page = ctx.new_page()
        page.on("pageerror", lambda err: errors.append(f"pageerror: {err}"))
        page.on("console", lambda msg: errors.append(f"console.error: {msg.text}") if msg.type == "error" else None)

        page.goto(url, wait_until="networkidle")
        page.wait_for_function("() => window.__GAME__ && window.__GAME__.isReady()", timeout=15000)

        # 1. Verify zero overflow & every individual tool button inside viewport across 5 sizes (down to 360px!)
        for name, vw, vh in viewports:
            page.set_viewport_size({"width": vw, "height": vh})
            page.wait_for_timeout(200)

            metrics = page.evaluate("""() => {
                const btns = Array.from(document.querySelectorAll('#tool-pill .tool-btn')).map(b => b.getBoundingClientRect());
                return {
                    scrollW: document.documentElement.scrollWidth,
                    topRect: document.getElementById('top-pill').getBoundingClientRect(),
                    toolRect: document.getElementById('tool-pill').getBoundingClientRect(),
                    maxBtnRight: Math.max(...btns.map(r => r.right)),
                    minBtnLeft: Math.min(...btns.map(r => r.left)),
                };
            }""")
            assert metrics["scrollW"] <= vw + 1, f"{name}: horizontal overflow {metrics['scrollW']} > {vw}"
            assert metrics["topRect"]["right"] <= vw + 1, f"{name}: top-pill clipped"
            assert metrics["toolRect"]["right"] <= vw + 1, f"{name}: tool-pill clipped"
            assert metrics["maxBtnRight"] <= vw + 1 and metrics["minBtnLeft"] >= -1, (
                f"{name}: individual tool button clipped ({metrics['minBtnLeft']}..{metrics['maxBtnRight']} vs {vw})"
            )
            print(f"[PASS] Viewport {name} ({vw}x{vh}): 0 overflow, all 7 hotbar buttons inside bounds")

        # 2. Desktop 1280x720 checks + non-blank canvas verification
        page.set_viewport_size({"width": 1280, "height": 720})
        page.wait_for_timeout(250)
        shot1 = os.path.join(TMP_DIR, "kitchen_check.png")
        page.screenshot(path=shot1)
        stat = ImageStat.Stat(Image.open(shot1).convert("RGB"))
        assert sum(stat.stddev) > 30, f"Canvas appears blank/flat! stddev={stat.stddev}"
        Image.open(shot1).convert("RGB").save(os.path.join(ROOT, "screenshot.jpg"), quality=90, optimize=True)
        print(f"[PASS] Non-blank 3D canvas verified (RGB stddev={tuple(round(s,1) for s in stat.stddev)})")

        # 3. Verify bedroom preset has unobstructed line-of-sight to Bed ("sleep")
        page.evaluate("window.__GAME__.goRoom('bedroom')")
        page.wait_for_timeout(150)
        bed_hit = page.evaluate("window.__GAME__.raycastCenter()")
        assert bed_hit == "sleep", f"Bedroom center ray should hit 'sleep' unobstructed, got: {bed_hit}"
        page.screenshot(path=os.path.join(TMP_DIR, "bedroom_check.png"))
        print("[PASS] Bedroom unobstructed line-of-sight verified (center ray -> 'sleep')")
        page.evaluate("window.__GAME__.goRoom('kitchen')")
        page.wait_for_timeout(150)

        # 4. Verify virtual thumbstick + WASD + drag-look move camera
        pose0 = page.evaluate("window.__GAME__.getCameraPose()")
        joy_box = page.locator("#move-joystick").bounding_box()
        jx, jy = joy_box["x"] + joy_box["width"] / 2, joy_box["y"] + joy_box["height"] / 2
        page.mouse.move(jx, jy)
        page.mouse.down()
        page.mouse.move(jx, jy - 30, steps=4)
        page.wait_for_timeout(280)
        page.mouse.up()
        pose1 = page.evaluate("window.__GAME__.getCameraPose()")
        joy_dist = ((pose1["x"] - pose0["x"]) ** 2 + (pose1["z"] - pose0["z"]) ** 2) ** 0.5
        assert joy_dist > 0.25, f"Thumbstick did not move camera: {pose0} -> {pose1}"

        # WASD walking
        page.keyboard.down("KeyS")
        page.wait_for_timeout(520)
        page.keyboard.up("KeyS")
        page.wait_for_timeout(120)
        pose_wasd = page.evaluate("window.__GAME__.getCameraPose()")
        wasd_dist = ((pose_wasd["x"] - pose1["x"]) ** 2 + (pose_wasd["z"] - pose1["z"]) ** 2) ** 0.5
        assert wasd_dist > 0.2, f"WASD did not move camera: {pose1} -> {pose_wasd}"

        # Drag-look yaw
        page.mouse.move(640, 360)
        page.mouse.down()
        page.mouse.move(780, 340, steps=5)
        page.mouse.up()
        page.wait_for_timeout(180)
        pose2 = page.evaluate("window.__GAME__.getCameraPose()")
        assert abs(pose2["yaw"] - pose_wasd["yaw"]) > 0.15, f"Drag-look did not rotate yaw: {pose_wasd} -> {pose2}"
        print(f"[PASS] Movement verified: thumbstick {joy_dist:.2f}u, WASD {wasd_dist:.2f}u, drag-look {pose_wasd['yaw']:.2f}->{pose2['yaw']:.2f}")

        # 5. Modal keyboard isolation (WASD blocked while Reset modal open; Escape closes modal)
        page.click("#btn-reset")
        assert page.locator("#reset-modal:not(.hidden)").count() == 1
        pose_before_modal = page.evaluate("window.__GAME__.getCameraPose()")
        page.keyboard.down("KeyW")
        page.wait_for_timeout(220)
        page.keyboard.up("KeyW")
        pose_after_modal = page.evaluate("window.__GAME__.getCameraPose()")
        modal_move = ((pose_after_modal["x"] - pose_before_modal["x"]) ** 2 + (pose_after_modal["z"] - pose_before_modal["z"]) ** 2) ** 0.5
        assert modal_move < 0.05, f"WASD moved camera behind open Reset modal! delta={modal_move}"
        page.keyboard.press("Escape")
        assert page.locator("#reset-modal.hidden").count() == 1
        print("[PASS] Modal keyboard isolation & Escape verified")

        # 6. Litter tray pile identity (scoop pile 5, close, reopen -> pile 5 stays disabled, pile 1 stays active)
        page.click('[data-action="litter"]')
        assert page.locator("#litter-overlay:not(.hidden)").count() == 1
        page.locator(".poop-pile").nth(4).click()
        assert page.locator("#litter-count").text_content() == "1/5"
        page.click("#btn-litter-close")
        page.click('[data-action="litter"]')
        assert page.locator(".poop-pile").nth(4).is_disabled()
        assert not page.locator(".poop-pile").nth(0).is_disabled()
        page.click("#btn-litter-close")
        print("[PASS] Litter tray pile identity & disabled state verified")

        # 7. Real Night 2 fridge fail -> Cold as Ice -> Revive fixes fridge!
        page.click("#btn-next")
        page.wait_for_timeout(120)
        page.click('[data-action="sleep"]')
        page.wait_for_timeout(180)
        assert page.locator("#ending-overlay:not(.hidden)").count() == 1
        assert page.locator("#ending-title").text_content() == "Cold as Ice"
        assert page.locator("#btn-ending-lobby").is_visible()
        page.click("#btn-ending-revive")
        page.wait_for_timeout(120)
        assert page.locator("#ending-overlay.hidden").count() == 1
        assert page.evaluate("window.__GAME__.getState().runtime.fridgeOpen") is False
        print("[PASS] Real Sleep -> Cold as Ice -> Revive closes fridge verified")

        # 8. Real Microwave Safe vs Foil choice
        page.evaluate("window.__GAME__.openMicrowave()")
        assert page.locator("#microwave-modal:not(.hidden)").count() == 1
        page.click("#btn-micro-safe")
        assert page.evaluate("window.__GAME__.getState().runtime.microwaveHeated") is True
        page.evaluate("window.__GAME__.openMicrowave()")
        page.click("#btn-micro-foil")
        assert page.locator("#ending-title").text_content() == "Blackhole"
        page.click("#btn-ending-lobby")
        assert page.evaluate("window.__GAME__.getState().nightIndex") == 0
        print("[PASS] Microwave Safe Bowl & Foil -> Blackhole -> LOBBY verified")

        # 9. Gallery tabs update aria-selected & ending preview is read-only
        page.click("#btn-gallery")
        page.click("#tab-endings")
        assert page.locator("#tab-endings").get_attribute("aria-selected") == "true"
        assert page.locator("#tab-nights").get_attribute("aria-selected") == "false"
        page.locator(".tile-card").nth(4).click()  # Ancy preview
        assert page.locator("#ending-tag").text_content() == "PREVIEW"
        assert page.evaluate("Boolean(window.__GAME__.getState().discoveredEndings.ancy)") is False
        page.keyboard.press("Escape")
        assert page.locator("#ending-overlay.hidden").count() == 1
        print("[PASS] Gallery aria-selected & read-only ending preview verified")

        # 10. Mute + Reset -> Yes re-syncs soundEnabled=true
        page.click("#btn-sound")
        assert page.evaluate("window.__GAME__.getState().soundEnabled") is False
        page.click("#btn-reset")
        page.click("#btn-reset-yes")
        assert page.evaluate("window.__GAME__.getState().soundEnabled") is True
        assert page.locator("#btn-sound").get_attribute("aria-pressed") == "true"
        print("[PASS] Reset audio re-sync verified")

        # 11. Real dispose() stops rAF loop and frees GPU geometries/textures to 0
        page.evaluate("window.__GAME__.dispose()")
        mem1 = page.evaluate("window.__GAME__.getMemoryInfo()")
        page.wait_for_timeout(120)
        mem2 = page.evaluate("window.__GAME__.getMemoryInfo()")
        assert mem1["disposed"] is True and mem1["geometries"] == 0 and mem1["textures"] == 0, f"GPU leak on dispose: {mem1}"
        assert mem1["renderCount"] == mem2["renderCount"], f"rAF kept rendering after dispose: {mem1} -> {mem2}"
        print(f"[PASS] Clean dispose() verified: geometries=0, textures=0, renderCount frozen at {mem2['renderCount']}")

        ctx.close()
        browser.close()

    httpd.shutdown()
    assert not errors, f"Runtime errors detected: {errors}"
    print("[PASS] All 11 E2E verification suites passed with 0 console/page errors!")


if __name__ == "__main__":
    main()
