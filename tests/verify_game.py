import json
import os
import sys
import time
from playwright.sync_api import sync_playwright

OUT_DIR = "/home/antigravity/awaybreaktoday/ski-agy/tests/screenshots"
os.makedirs(OUT_DIR, exist_ok=True)


def step(page, steps=60, dt=1 / 60):
    page.evaluate(f"() => window.__ALPENLINE__.stepSim({steps}, {dt})")


def main():
    url = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:5173"
    console_errors = []
    page_errors = []
    t0 = time.time()

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            executable_path="/usr/bin/google-chrome",
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-webgl",
                "--ignore-gpu-blocklist",
                "--no-sandbox",
            ],
        )
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        print(f"[{time.time()-t0:.1f}s] Loading {url}...", flush=True)
        page.goto(url, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_function("() => Boolean(window.__ALPENLINE__)", timeout=30000)
        print(f"[{time.time()-t0:.1f}s] App booted!", flush=True)

        meta = page.evaluate(
            """() => ({
                runs: window.__ALPENLINE__.runs.length,
                lifts: window.__ALPENLINE__.lifts.length,
                courses: window.__ALPENLINE__.courses.length,
                rails: window.__ALPENLINE__.rails.length,
                state: window.__ALPENLINE__.getState(),
            })"""
        )
        print("INIT META:", json.dumps(meta, indent=2), flush=True)
        assert meta["runs"] >= 8
        assert meta["lifts"] >= 3
        assert meta["courses"] >= 2
        assert meta["rails"] >= 4
        assert meta["state"]["aiCount"] >= 20

        # 1. Bluebird Morning — Carving Right & Left on Alpine Avenue (Clean Footage)
        page.evaluate(
            """() => {
                window.__ALPENLINE__.setWeather('bluebird');
                window.__ALPENLINE__.setCleanHud(true);
                window.__ALPENLINE__.teleportToRun('alpine-avenue', 0.14, 18);
                window.__ALPENLINE__.setScriptedInput({ steer: 0.78, tuck: 0.2 });
            }"""
        )
        step(page, 65)
        page.screenshot(path=f"{OUT_DIR}/01_bluebird_carve_right.png")
        st_carve1 = page.evaluate("() => window.__ALPENLINE__.getState().player")
        print(f"[{time.time()-t0:.1f}s] 01_bluebird_carve_right captured (spd={st_carve1['speed']:.1f} edge={st_carve1['edgeAngle']:.2f})", flush=True)

        # Transition into sweeping left carve (shows twin S-tracks + snow spray!)
        page.evaluate("() => window.__ALPENLINE__.setScriptedInput({ steer: -0.82, tuck: 0.15 })")
        step(page, 72)
        page.screenshot(path=f"{OUT_DIR}/02_bluebird_carve_left.png")
        st_carve2 = page.evaluate("() => window.__ALPENLINE__.getState().player")
        print(f"[{time.time()-t0:.1f}s] 02_bluebird_carve_left captured (spd={st_carve2['speed']:.1f} edge={st_carve2['edgeAngle']:.2f})", flush=True)

        # 3. Minimal HUD check (confirm computed opacity == 1 and DOM painted before screenshot!)
        page.evaluate("() => window.__ALPENLINE__.setCleanHud(false)")
        step(page, 8)
        page.wait_for_function("() => parseFloat(getComputedStyle(document.querySelector('.hud-layer')).opacity) > 0.99")
        page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
        page.screenshot(path=f"{OUT_DIR}/03_bluebird_hud.png")
        st_hud = page.evaluate("() => window.__ALPENLINE__.getState()")
        assert st_hud["totalScore"] == 0, f"Unexpected spurious air score during grounded carves: {st_hud['totalScore']}"

        # 4. Alpenglow Golden Hour on Glacier Bowl (dramatic sweeping golden-hour bowl carve!)
        page.evaluate(
            """() => {
                window.__ALPENLINE__.setCleanHud(true);
                window.__ALPENLINE__.setWeather('alpenglow');
                window.__ALPENLINE__.teleportToRun('glacier-bowl', 0.34, 17);
                window.__ALPENLINE__.setScriptedInput({ steer: -0.78, tuck: 0.15 });
            }"""
        )
        step(page, 62)
        page.screenshot(path=f"{OUT_DIR}/04_alpenglow_bowl.png")
        print(f"[{time.time()-t0:.1f}s] 04_alpenglow_bowl captured", flush=True)

        # 5. Powder Storm in Whispering Glades (active deep powder carve through dense alpine spruce glades!)
        page.evaluate(
            """() => {
                window.__ALPENLINE__.setWeather('snowstorm');
                window.__ALPENLINE__.teleportToRun('whispering-glades', 0.16, 16);
                window.__ALPENLINE__.setScriptedInput({ steer: 0.42, tuck: 0.15 });
            }"""
        )
        step(page, 46)
        page.screenshot(path=f"{OUT_DIR}/05_snowstorm_glades.png")
        print(f"[{time.time()-t0:.1f}s] 05_snowstorm_glades captured", flush=True)

        # 6. Night Skiing on Floodlit Alpine Avenue!
        page.evaluate(
            """() => {
                window.__ALPENLINE__.setWeather('night');
                window.__ALPENLINE__.teleportToRun('alpine-avenue', 0.36, 17);
                window.__ALPENLINE__.setScriptedInput({ steer: -0.58, tuck: 0.35 });
            }"""
        )
        step(page, 60)
        page.screenshot(path=f"{OUT_DIR}/06_night_floodlit.png")
        print(f"[{time.time()-t0:.1f}s] 06_night_floodlit captured", flush=True)

        # 7. Terrain Park Big Air Jump right off the sculpted Timberline Step-Down kicker lip (x=374, z=185)!
        page.evaluate(
            """() => {
                window.__ALPENLINE__.setWeather('bluebird');
                window.__ALPENLINE__.setCleanHud(true);
                window.__ALPENLINE__.teleportWorld(370.5, 160.0, 0.13, 21.5);
                window.__ALPENLINE__.setScriptedInput({ steer: 0.0, tuck: 0.55, jumpHeld: true });
            }"""
        )
        step(page, 62)
        page.evaluate("() => window.__ALPENLINE__.setScriptedInput({ steer: 0.65, jumpHeld: false, jumpJustReleased: true, grab: 'mute' })")
        step(page, 2)
        page.evaluate("() => window.__ALPENLINE__.setScriptedInput({ steer: 0.55, grab: 'mute' })")
        step(page, 18)
        page.screenshot(path=f"{OUT_DIR}/07_terrain_park_air.png")
        st_air = page.evaluate("() => window.__ALPENLINE__.getState().player")
        print(f"[{time.time()-t0:.1f}s] 07_terrain_park_air captured (grounded={st_air['grounded']} airTime={st_air['airTime']:.2f} grab={st_air['grab']})", flush=True)

        # 8. Chairlift Ride & Unload Loop!
        page.evaluate("() => { window.__ALPENLINE__.setScriptedInput(null); window.__ALPENLINE__.setCleanHud(false); window.__ALPENLINE__.teleportToLiftBottom('alpine-express'); }")
        boarded = page.evaluate("() => window.__ALPENLINE__.boardLift('alpine-express')")
        assert boarded, "Failed to board Alpine Express"
        step(page, 180)
        st_lift = page.evaluate("() => window.__ALPENLINE__.getState().player")
        assert st_lift["onLiftId"] == "alpine-express"
        page.screenshot(path=f"{OUT_DIR}/08_chairlift_ride.png")
        print(f"[{time.time()-t0:.1f}s] 08_chairlift_ride captured (progress={st_lift['liftProgress']:.2f})", flush=True)

        page.evaluate("() => window.__ALPENLINE__.skipLiftToTop()")
        step(page, 15)
        st_unload = page.evaluate("() => window.__ALPENLINE__.getState().player")
        assert st_unload["onLiftId"] is None and st_unload["y"] > 300, f"Bad unload state: {st_unload}"
        print(f"[{time.time()-t0:.1f}s] Lift unload verified at elev={st_unload['y']:.1f}m", flush=True)

        # 9. Giant Slalom Race Course!
        page.evaluate(
            """() => {
                window.__ALPENLINE__.setWeather('bluebird');
                window.__ALPENLINE__.teleportToRun('granite-downhill', 0.04, 18);
                window.__ALPENLINE__.setScriptedInput({ steer: 0.0, tuck: 0.65 });
            }"""
        )
        step(page, 95)
        st_race = page.evaluate("() => window.__ALPENLINE__.getState().race")
        page.screenshot(path=f"{OUT_DIR}/09_giant_slalom_race.png")
        print(f"[{time.time()-t0:.1f}s] 09_giant_slalom_race captured (active={st_race['active']} elapsed={st_race['elapsed']:.2f}s)", flush=True)

        # 10. Trail Map Overlay
        page.evaluate("() => { window.__ALPENLINE__.setScriptedInput(null); window.__ALPENLINE__.toggleMap(true); }")
        step(page, 2)
        page.screenshot(path=f"{OUT_DIR}/10_trail_map.png")
        print(f"[{time.time()-t0:.1f}s] 10_trail_map captured", flush=True)

        browser.close()

    print("CONSOLE ERRORS:", console_errors, flush=True)
    print("PAGE ERRORS:", page_errors, flush=True)
    if console_errors or page_errors:
        sys.exit(1)
    print(f"ALL CHECKS PASSED in {time.time()-t0:.1f}s!", flush=True)


if __name__ == "__main__":
    main()
