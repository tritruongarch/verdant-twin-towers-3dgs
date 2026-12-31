#!/usr/bin/env python3
"""Finishes V5 Phase 5/6 evidence (final_cam09, contact sheet, Jolt JSON, audio gate, UI screenshots, 3-tier bench)."""
import functools, hashlib, http.server, json, math, mimetypes, os, socketserver, threading, time
import numpy as np
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

DIST = "dist"
EV = "v5/evidence"
W, H = 960, 540
mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("application/octet-stream", ".kspl")
mimetypes.add_type("application/octet-stream", ".bin")
mimetypes.add_type("application/octet-stream", ".hdr")

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for ch in iter(lambda: f.read(1 << 20), b""): h.update(ch)
    return h.hexdigest()

def ssim_full(pa, pb):
    a = np.asarray(Image.open(pa).convert("L"), dtype=np.float64)
    b = np.asarray(Image.open(pb).convert("L"), dtype=np.float64)
    def box(arr, k=7):
        pad = np.pad(arr, k//2, mode="edge")
        cs = np.pad(pad, ((1,0),(1,0))).cumsum(0).cumsum(1)
        return (cs[k:,k:] - cs[:-k,k:] - cs[k:,:-k] + cs[:-k,:-k]) / (k*k)
    ma, mb = box(a), box(b)
    sa2 = np.maximum(0, box(a*a) - ma*ma)
    sb2 = np.maximum(0, box(b*b) - mb*mb)
    sab = box(a*b) - ma*mb
    c1, c2 = (0.01*255)**2, (0.03*255)**2
    return float((((2*ma*mb+c1)*(2*sab+c2))/np.maximum((ma*ma+mb*mb+c1)*(sa2+sb2+c2),1e-8)).mean())

httpd = socketserver.TCPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=DIST))
port = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()

with sync_playwright() as p:
    b = p.chromium.launch(headless=True, args=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist","--no-sandbox"])
    pg = b.new_page(viewport={"width": W, "height": H})
    errs = []
    pg.on("pageerror", lambda e: errs.append(f"pageerror:{e}"))
    pg.on("console", lambda m: errs.append(f"console.{m.type}:{m.text}") if m.type == "error" else None)
    pg.goto(f"http://127.0.0.1:{port}/index.html?mode=full&qc=1", wait_until="domcontentloaded", timeout=60000)
    pg.wait_for_function("() => window.__V5__ && window.__V5__.isReady()", timeout=90000)
    pg.evaluate("() => window.__V5__.setPauseLoop(true)")

    # Audio pre-gesture
    audio_pre = pg.evaluate("() => window.__V5__.getAudioState()")

    # Updated sleek UI captures
    pg.evaluate("() => { window.__V5__.setUiHidden(false); window.__V5__.setCameraById('cam01_hero', true); }")
    time.sleep(0.1)
    pg.screenshot(path=f"{EV}/phase6/ui_hero_desktop.png", timeout=90000, animations="disabled")
    pg.click("#btn-drawer")
    time.sleep(0.1)
    pg.screenshot(path=f"{EV}/phase6/ui_settings_open.png", timeout=90000, animations="disabled")
    pg.click("#btn-audio")
    time.sleep(0.1)
    audio_post = pg.evaluate("() => window.__V5__.getAudioState()")
    pg.click("#btn-drawer")

    # Missing final_cam09
    pg.evaluate("() => { window.__V5__.setUiHidden(true); window.__V5__.setCameraById('cam09_side_elevation', true); }")
    pg.screenshot(path=f"{EV}/phase6/final_cam09_side_elevation.png", timeout=90000, animations="disabled")

    # Build final contact sheet from all 9 final_*.png
    cams = pg.evaluate("() => window.__V5__.getCameras()")
    paths = [f"{EV}/phase6/final_{c['id']}.png" for c in cams]
    tw, th = 384, 216
    sheet = Image.new("RGB", (3*tw, 3*th), (10,18,28))
    draw = ImageDraw.Draw(sheet)
    for i, (fp, c) in enumerate(zip(paths, cams)):
        im = Image.open(fp).convert("RGB").resize((tw, th), Image.Resampling.LANCZOS)
        r, col = divmod(i, 3)
        sheet.paste(im, (col*tw, r*th))
        draw.rectangle([col*tw+6, r*th+6, col*tw+120, r*th+26], fill=(8,17,28))
        draw.text((col*tw+12, r*th+10), c["label"], fill=(70,217,162))
    sheet.save(f"{EV}/phase6/contact_sheet_v5_final.png")

    # Jolt integrity JSON (exact live WASM check!)
    j_ok = pg.evaluate("() => window.__V5__.initJolt()")
    s_before = pg.evaluate("() => window.__V5__.getStructuralIntegrity()")
    imp = pg.evaluate("() => window.__V5__.triggerImpact({x:0,y:3.5,z:88})")
    pg.evaluate("() => window.__V5__.stepJolt(0.016, 60)")
    j_after = pg.evaluate("() => window.__V5__.getJoltStats()")
    s_after = pg.evaluate("() => window.__V5__.getStructuralIntegrity()")
    rst = pg.evaluate("() => window.__V5__.resetJolt()")
    j_rst = pg.evaluate("() => window.__V5__.getJoltStats()")
    s_rst = pg.evaluate("() => window.__V5__.getStructuralIntegrity()")

    restore_ssim = {}
    for cid in ["cam01_hero", "cam05_street", "cam04_glass_closeup"]:
        restore_ssim[cid] = round(ssim_full(f"{EV}/phase5/pristine_{cid}.png", f"{EV}/phase5/restored_{cid}.png"), 6)

    jolt_rep = {
        "jolt_init_ok": j_ok,
        "impact_result": imp,
        "stats_impacted": j_after,
        "stats_restored": j_rst,
        "structural_before": s_before,
        "structural_after": s_after,
        "structural_restored": s_rst,
        "restore_image_ssim": restore_ssim,
        "all_pass": bool(j_ok and s_after["intact"] and s_rst["intact"] and j_after["movedProps"] > 0 and 0 < j_after["debrisCount"] <= 64 and j_rst["debrisCount"] == 0 and all(v >= 0.999 for v in restore_ssim.values()))
    }
    json.dump(jolt_rep, open(f"{EV}/phase5/jolt_integrity_report.json", "w"), indent=2)

    # 3-tier FPS benchmark (3 samples/tier on CPU SwiftShader)
    bench = pg.evaluate("() => window.__V5__.runBenchmark(3)")
    json.dump(bench, open(f"{EV}/phase6/benchmark_results.json", "w"), indent=2)

    t5 = pg.evaluate("() => window.__V5__.getTelemetry()")
    hashes = {f"final_{c['id']}.png": sha(f"{EV}/phase6/final_{c['id']}.png") for c in cams}
    json.dump({"telemetry": t5, "audio_pre_gesture": audio_pre, "audio_post_gesture": audio_post, "benchmark": bench, "final_hashes": hashes, "errors": errs}, open(f"{EV}/phase6/phase6_report.json", "w"), indent=2)

    print("V5 FINISH DONE | jolt_pass=", jolt_rep["all_pass"], "| moved=", j_after["movedProps"], "| debris=", j_after["debrisCount"], "| audio_pre=", audio_pre, "| audio_post=", audio_post, "| errors=", len(errs))
    print("Bench:", {k: (v["fps_mean"], v["frame_mean_ms"]) for k, v in bench["tiers"].items()})
    b.close()
httpd.shutdown()
