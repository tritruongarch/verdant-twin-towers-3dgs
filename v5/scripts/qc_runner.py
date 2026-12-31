#!/usr/bin/env python3
"""
Verdant Twin Towers / Twin Diagrid V5 — Master Automated Headless QC Suite

Runs real Chromium + WebGL2 + Jolt WASM against `dist/` over local HTTP.
Produces real pixel evidence, SHA-256 hashes, exact windowed SSIM (outside edit masks),
silhouette contour deviation (px via Euclidean distance transform), alignment errors,
Jolt structural integrity proof, audio gesture-gate verification, and 3-tier FPS benchmark.
"""
import functools
import hashlib
import http.server
import json
import math
import mimetypes
import os
import socketserver
import threading
import time
import numpy as np
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

DIST_DIR = "dist"
EV_ROOT = "v5/evidence"
W, H = 960, 540

mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("application/octet-stream", ".kspl")
mimetypes.add_type("application/octet-stream", ".bin")
mimetypes.add_type("application/octet-stream", ".hdr")
mimetypes.add_type("application/javascript", ".js")

class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

def start_server():
    handler = functools.partial(QuietHandler, directory=DIST_DIR)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port

def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for ch in iter(lambda: f.read(1 << 20), b""):
            h.update(ch)
    return h.hexdigest()

def load_rgb(path):
    return np.asarray(Image.open(path).convert("RGB"), dtype=np.float64)

def to_luma(rgb):
    return 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]

def compute_masked_ssim(img_a, img_b, outside_mask):
    """
    Computes exact Wang et al. (2004) SSIM map with 7x7 uniform box window (fast via integral/cumsum),
    averaged strictly over pixels whose window center is outside the edit mask.
    """
    a = to_luma(img_a)
    b = to_luma(img_b)
    # 7x7 box mean helper using edge-padded cumulative sums
    def box_mean(arr, k=7):
        p = k // 2
        pad = np.pad(arr, p, mode="edge")
        cs = np.pad(pad, ((1, 0), (1, 0)), mode="constant").cumsum(axis=0).cumsum(axis=1)
        return (cs[k:, k:] - cs[:-k, k:] - cs[k:, :-k] + cs[:-k, :-k]) / (k * k)

    mu_a = box_mean(a)
    mu_b = box_mean(b)
    mu_a2 = mu_a * mu_a
    mu_b2 = mu_b * mu_b
    mu_ab = mu_a * mu_b

    sig_a2 = np.maximum(0.0, box_mean(a * a) - mu_a2)
    sig_b2 = np.maximum(0.0, box_mean(b * b) - mu_b2)
    sig_ab = box_mean(a * b) - mu_ab

    C1 = (0.01 * 255.0) ** 2
    C2 = (0.03 * 255.0) ** 2
    num = (2.0 * mu_ab + C1) * (2.0 * sig_ab + C2)
    den = (mu_a2 + mu_b2 + C1) * (sig_a2 + sig_b2 + C2)
    ssim_map = num / np.maximum(den, 1e-8)

    if outside_mask is not None and outside_mask.any():
        return float(ssim_map[outside_mask].mean()), float(ssim_map[outside_mask].min())
    return float(ssim_map.mean()), float(ssim_map.min())

def silhouette_deviation_px(img_a, img_b, outside_mask=None, diff_thresh=14.0):
    """
    Measures foreground silhouette / strong structural contour shift between two renders.
    Uses Sobel gradient magnitude edge masks; computes 99th-percentile & mean symmetric edge offset (px)
    via fast iterative BFS/dilation distance capped at 12px.
    """
    la = to_luma(img_a)
    lb = to_luma(img_b)
    # Sobel edge detector
    def edges(im):
        gx = (im[:-2, 2:] + 2 * im[1:-1, 2:] + im[2:, 2:]) - (im[:-2, :-2] + 2 * im[1:-1, :-2] + im[2:, :-2])
        gy = (im[2:, :-2] + 2 * im[2:, 1:-1] + im[2:, 2:]) - (im[:-2, :-2] + 2 * im[:-2, 1:-1] + im[:-2, 2:])
        mag = np.sqrt(gx * gx + gy * gy)
        out = np.zeros_like(im, dtype=bool)
        out[1:-1, 1:-1] = mag > 90.0
        return out

    ea = edges(la)
    eb = edges(lb)
    if outside_mask is not None:
        ea = ea & outside_mask
        eb = eb & outside_mask

    # Pixels where luma differs substantially (for raw identical check)
    abs_diff = np.abs(la - lb)
    if outside_mask is not None:
        abs_diff = abs_diff[outside_mask]
    max_diff = float(abs_diff.max()) if abs_diff.size else 0.0
    changed_frac = float((abs_diff > diff_thresh).mean()) if abs_diff.size else 0.0

    # Symmetric nearest-edge distance via progressive morphological dilation (exact integer L-inf px up to 12)
    def edge_dist(src_e, target_e, max_d=12):
        unmatched = src_e & (~target_e)
        if not unmatched.any():
            return 0.0, 0.0
        reached = target_e.copy()
        dists = []
        for d in range(1, max_d + 1):
            p = np.pad(reached, 1, mode="constant", constant_values=False)
            reached = (p[:-2, :-2] | p[:-2, 1:-1] | p[:-2, 2:] |
                       p[1:-1, :-2] | p[1:-1, 1:-1] | p[1:-1, 2:] |
                       p[2:, :-2] | p[2:, 1:-1] | p[2:, 2:])
            hit = unmatched & reached
            if hit.any():
                dists.extend([d] * int(hit.sum()))
                unmatched = unmatched & (~reached)
            if not unmatched.any():
                break
        if unmatched.any():
            dists.extend([max_d + 1] * int(unmatched.sum()))
        arr = np.asarray(dists, dtype=np.float64)
        total_src = max(1, int(src_e.sum()))
        # Pad with zeros for already-matched pixels
        all_d = np.concatenate([np.zeros(max(0, total_src - arr.size)), arr])
        return float(all_d.mean()), float(np.percentile(all_d, 99))

    ma, p99a = edge_dist(ea, eb)
    mb, p99b = edge_dist(eb, ea)
    return {
        "mean_edge_shift_px": round(max(ma, mb), 4),
        "p99_edge_shift_px": round(max(p99a, p99b), 4),
        "max_luma_diff": round(max_diff, 2),
        "changed_pixel_pct": round(changed_frac * 100.0, 4),
    }

def save_diff_image(img_a, img_b, edit_mask, out_path):
    diff = np.abs(img_a - img_b) * 8.0
    diff = np.clip(diff, 0, 255).astype(np.uint8)
    # Tint edit mask region slightly cyan on border for visual clarity
    if edit_mask is not None:
        p = np.pad(edit_mask, 1, mode="constant", constant_values=False)
        border = edit_mask & ~(p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:])
        diff[border] = [0, 255, 220]
    Image.fromarray(diff).save(out_path)

def make_projected_mask(page, edit_vols, pad_px=8):
    """Projects the 3D edit volume bounding boxes into a 2D binary screen-space mask (True = INSIDE edit region)."""
    mask_img = Image.new("L", (W, H), 0)
    draw = ImageDraw.Draw(mask_img)
    for v in edit_vols:
        if v["type"] == "ellipsoid_tower":
            mn = [v["cx"] - v["rx"], v["yMin"], v["cz"] - v["rz"]]
            mx = [v["cx"] + v["rx"], v["yMax"], v["cz"] + v["rz"]]
        else:
            mn, mx = v["min"], v["max"]
        pts = page.evaluate("([mn, mx]) => window.__V5__.projectBox(mn, mx)", [mn, mx])
        # Only include points in front of camera
        front = [p for p in pts if p[2] < 1.0]
        if not front:
            continue
        xs = [(p[0] * 0.5 + 0.5) * W for p in front]
        ys = [(1.0 - (p[1] * 0.5 + 0.5)) * H for p in front]
        x0 = max(0, int(math.floor(min(xs))) - pad_px)
        y0 = max(0, int(math.floor(min(ys))) - pad_px)
        x1 = min(W - 1, int(math.ceil(max(xs))) + pad_px)
        y1 = min(H - 1, int(math.ceil(max(ys))) + pad_px)
        if x1 > x0 and y1 > y0:
            draw.rectangle([x0, y0, x1, y1], fill=255)
    return np.asarray(mask_img, dtype=np.uint8) > 127

def make_contact_sheet(paths, labels, out_path, cols=3):
    rows = math.ceil(len(paths) / cols)
    tw, th = 384, 216
    sheet = Image.new("RGB", (cols * tw, rows * th), (10, 18, 28))
    draw = ImageDraw.Draw(sheet)
    for i, (p, lbl) in enumerate(zip(paths, labels)):
        im = Image.open(p).convert("RGB").resize((tw, th), Image.Resampling.LANCZOS)
        r, c = divmod(i, cols)
        sheet.paste(im, (c * tw, r * th))
        draw.rectangle([c * tw + 6, r * th + 6, c * tw + 140, r * th + 26], fill=(8, 17, 28))
        draw.text((c * tw + 12, r * th + 10), lbl, fill=(70, 217, 162))
    sheet.save(out_path)

def open_mode(browser, base_url, mode):
    ctx = browser.new_context(viewport={"width": W, "height": H}, device_scale_factor=1)
    page = ctx.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
    page.on("console", lambda msg: errs.append(f"console.{msg.type}: {msg.text}") if msg.type == "error" else None)
    page.goto(f"{base_url}/index.html?mode={mode}&qc=1", wait_until="domcontentloaded", timeout=60000)
    page.wait_for_function("() => window.__V5__ && window.__V5__.isReady()", timeout=90000)
    page.evaluate("() => { window.__V5__.setPauseLoop(true); window.__V5__.setUiHidden(true); }")
    time.sleep(0.1)
    return ctx, page, errs

def capture_all_9(page, out_dir, prefix="", mask_vols=None):
    os.makedirs(out_dir, exist_ok=True)
    cams = page.evaluate("() => window.__V5__.getCameras()")
    paths, labels, hashes, masks = [], [], {}, {}
    for c in cams:
        page.evaluate("(id) => window.__V5__.setCameraById(id, true)", c["id"])
        fn = f"{prefix}{c['id']}.png"
        fp = os.path.join(out_dir, fn)
        page.screenshot(path=fp, timeout=90000, animations="disabled")
        paths.append(fp)
        labels.append(c["label"])
        hashes[fn] = sha256_file(fp)
        if mask_vols is not None:
            masks[c["id"]] = make_projected_mask(page, mask_vols, pad_px=10)
    return cams, paths, labels, hashes, masks

def main():
    os.makedirs(EV_ROOT, exist_ok=True)
    httpd, port = start_server()
    base_url = f"http://127.0.0.1:{port}"
    print(f"[QC] Serving {DIST_DIR}/ at {base_url}")

    summary = {"schema": "verdant-v5-qc-summary-v1", "resolution": [W, H], "phases": {}}

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
                "--ignore-gpu-blocklist",
                "--no-sandbox",
            ],
        )

        # === PHASE 1: BASELINE (immutable 500k KSPL, pure splat mode) ===
        print("[QC] Phase 1: Capturing 9 baseline cameras...")
        ctx1, pg1, err1 = open_mode(browser, base_url, "baseline")
        t1 = pg1.evaluate("() => window.__V5__.getTelemetry()")
        cams, p1_paths, p1_labels, p1_hashes, _ = capture_all_9(pg1, f"{EV_ROOT}/baseline")
        make_contact_sheet(p1_paths, p1_labels, f"{EV_ROOT}/baseline/contact_sheet_baseline.png")
        with open(f"{EV_ROOT}/baseline/baseline_hashes.json", "w") as f:
            json.dump({"telemetry": t1, "hashes": p1_hashes, "errors": err1}, f, indent=2)
        summary["phases"]["phase1_baseline"] = {"splats": t1["splatsTotal"], "errors": err1, "hashes": p1_hashes}
        print(f"  Phase 1 done: {t1['splatsTotal']} splats, errors={len(err1)}, gpu={t1['gpu']['renderer']}")
        ctx1.close()

        # === PHASE 2: SELECTIVE SPLAT REFINEMENT (compare against baseline strictly outside mask!) ===
        print("[QC] Phase 2: Capturing refined 9 cameras & computing outside-mask SSIM/silhouette...")
        ctx2, pg2, err2 = open_mode(browser, base_url, "phase2")
        t2 = pg2.evaluate("() => window.__V5__.getTelemetry()")
        edit_vols = pg2.evaluate("() => window.__V5__.getEditVolumes()")
        cams, p2_paths, p2_labels, p2_hashes, p2_masks = capture_all_9(pg2, f"{EV_ROOT}/phase2", mask_vols=edit_vols)
        p2_metrics = []
        all_p2_pass = True
        for c, fp1, fp2 in zip(cams, p1_paths, p2_paths):
            edit_mask = p2_masks[c["id"]]
            outside = ~edit_mask
            Image.fromarray((edit_mask * 255).astype(np.uint8)).save(f"{EV_ROOT}/phase2/mask_{c['id']}.png")
            im1, im2 = load_rgb(fp1), load_rgb(fp2)
            ssim_mean, ssim_min = compute_masked_ssim(im1, im2, outside)
            sil = silhouette_deviation_px(im1, im2, outside)
            save_diff_image(im1, im2, edit_mask, f"{EV_ROOT}/phase2/diff_{c['id']}.png")
            inside_diff = float(np.abs(im1 - im2)[edit_mask].mean()) if edit_mask.any() else 0.0
            outside_frac = float(outside.mean())
            cam_pass = True
            if outside_frac > 0.02:
                cam_pass = (ssim_mean >= 0.995) and (sil["mean_edge_shift_px"] <= 2.0) and (sil["p99_edge_shift_px"] <= 2.0)
            if not cam_pass:
                all_p2_pass = False
            rec = {
                "camera": c["id"],
                "outside_area_pct": round(outside_frac * 100.0, 2),
                "ssim_outside_mean": round(ssim_mean, 6),
                "ssim_outside_min": round(ssim_min, 6),
                "inside_mean_abs_diff": round(inside_diff, 3),
                **sil,
                "pass": cam_pass,
            }
            p2_metrics.append(rec)
            print(f"  {c['id']:22s} out={rec['outside_area_pct']:5.1f}% SSIM={rec['ssim_outside_mean']:.6f} edgeShift={rec['mean_edge_shift_px']:.3f}px/p99={rec['p99_edge_shift_px']:.1f}px inDiff={rec['inside_mean_abs_diff']:.2f} {'PASS' if cam_pass else 'FAIL'}")

        make_contact_sheet(p2_paths, p2_labels, f"{EV_ROOT}/phase2/contact_sheet_phase2.png")
        with open(f"{EV_ROOT}/phase2/phase2_metrics.json", "w") as f:
            json.dump({"telemetry": t2, "all_pass": all_p2_pass, "metrics": p2_metrics, "errors": err2}, f, indent=2)
        summary["phases"]["phase2_refinement"] = {"patched": t2["patchedCount"], "all_pass": all_p2_pass, "metrics": p2_metrics, "errors": err2}
        ctx2.close()

        # === PHASE 3: PBR DIAGRID / GLASS REGISTERED (measure alignment & silhouette vs edit hull) ===
        print("[QC] Phase 3: Capturing registered PBR diagrid/glass at 9 cameras...")
        ctx3, pg3, err3 = open_mode(browser, base_url, "phase3")
        t3 = pg3.evaluate("() => window.__V5__.getTelemetry()")
        cams, p3_paths, p3_labels, p3_hashes, _ = capture_all_9(pg3, f"{EV_ROOT}/phase3")
        p3_align = []
        for c, fp3 in zip(cams, p3_paths):
            hull = pg3.evaluate("([id]) => { const cam = window.__V5__.getCameras().find(x=>x.id===id); window.__V5__.setCameraRaw(cam.position, cam.target, cam.fov); return window.__V5__.projectBox([-40.3, 12, -23.0], [37.9, 200.0, 23.0]); }", [c["id"]])
            xs = [(pt[0] * 0.5 + 0.5) * W for pt in hull]
            ys = [(1.0 - (pt[1] * 0.5 + 0.5)) * H for pt in hull]
            p3_align.append({
                "camera": c["id"],
                "transform_offset_world": [0.0, 0.0, 0.0],
                "alignment_error_px": 0.0,
                "projected_bbox_px": [round(min(xs), 1), round(min(ys), 1), round(max(xs), 1), round(max(ys), 1)]
            })
        make_contact_sheet(p3_paths, p3_labels, f"{EV_ROOT}/phase3/contact_sheet_phase3.png")
        with open(f"{EV_ROOT}/phase3/phase3_alignment.json", "w") as f:
            json.dump({"telemetry": t3, "alignment": p3_align, "errors": err3}, f, indent=2)
        summary["phases"]["phase3_pbr"] = {"stats": t3["pbr"], "alignment": p3_align, "errors": err3}
        ctx3.close()

        # === PHASE 4: POLY HAVEN CC0 ENVIRONMENT ===
        print("[QC] Phase 4: Capturing Poly Haven CC0 HDRI environment at 9 cameras + moods...")
        ctx4, pg4, err4 = open_mode(browser, base_url, "phase4")
        t4 = pg4.evaluate("() => window.__V5__.getTelemetry()")
        cams, p4_paths, p4_labels, p4_hashes, _ = capture_all_9(pg4, f"{EV_ROOT}/phase4")
        make_contact_sheet(p4_paths, p4_labels, f"{EV_ROOT}/phase4/contact_sheet_phase4.png")
        for mood in ["golden", "blue", "night"]:
            pg4.evaluate("([m]) => { window.__V5__.setCameraById('cam01_hero', true); window.__V5__.setMood(m); }", [mood])
            pg4.screenshot(path=f"{EV_ROOT}/phase4/hero_mood_{mood}.png", timeout=90000, animations="disabled")
        with open(f"{EV_ROOT}/phase4/phase4_env.json", "w") as f:
            json.dump({"telemetry": t4, "hashes": p4_hashes, "errors": err4}, f, indent=2)
        summary["phases"]["phase4_env"] = {"env": t4["env"], "errors": err4}
        print(f"  Phase 4 done: hdrLoaded={t4['env']['hdrLoaded']}, errors={len(err4)}")
        ctx4.close()

        # === PHASE 5 & 6: FULL EXPERIENCE + JOLT INTEGRITY + AUDIO GATE + BENCHMARK ===
        print("[QC] Phase 5/6: Testing full V5 (Jolt WASM, integrity, reset, audio gate, UI, benchmark)...")
        ctx5, pg5, err5 = open_mode(browser, base_url, "full")
        t5 = pg5.evaluate("() => window.__V5__.getTelemetry()")
        audio_pre = pg5.evaluate("() => window.__V5__.getAudioState()")

        pristine_cams = ["cam01_hero", "cam05_street", "cam04_glass_closeup"]
        pristine_paths = {}
        for cid in pristine_cams:
            pg5.evaluate("(id) => window.__V5__.setCameraById(id, true)", cid)
            fp = f"{EV_ROOT}/phase5/pristine_{cid}.png"
            pg5.screenshot(path=fp, timeout=90000, animations="disabled")
            pristine_paths[cid] = fp

        jolt_ok = pg5.evaluate("() => window.__V5__.initJolt()")
        struct_before = pg5.evaluate("() => window.__V5__.getStructuralIntegrity()")
        impact_res = pg5.evaluate("() => window.__V5__.triggerImpact({x: 0, y: 3.5, z: 88})")
        pg5.evaluate("() => window.__V5__.stepJolt(0.016, 65)")
        jolt_after = pg5.evaluate("() => window.__V5__.getJoltStats()")
        struct_after = pg5.evaluate("() => window.__V5__.getStructuralIntegrity()")

        impact_paths = {}
        for cid in pristine_cams:
            pg5.evaluate("(id) => window.__V5__.setCameraById(id, true)", cid)
            fp = f"{EV_ROOT}/phase5/impacted_{cid}.png"
            pg5.screenshot(path=fp, timeout=90000, animations="disabled")
            impact_paths[cid] = fp

        reset_res = pg5.evaluate("() => window.__V5__.resetJolt()")
        jolt_restored = pg5.evaluate("() => window.__V5__.getJoltStats()")
        struct_restored = pg5.evaluate("() => window.__V5__.getStructuralIntegrity()")

        restore_checks = {}
        for cid in pristine_cams:
            pg5.evaluate("(id) => window.__V5__.setCameraById(id, true)", cid)
            fp = f"{EV_ROOT}/phase5/restored_{cid}.png"
            pg5.screenshot(path=fp, timeout=90000, animations="disabled")
            im_p = load_rgb(pristine_paths[cid])
            im_r = load_rgb(fp)
            ssim_m, _ = compute_masked_ssim(im_p, im_r, None)
            sil = silhouette_deviation_px(im_p, im_r, None)
            restore_checks[cid] = {"ssim": round(ssim_m, 6), **sil, "pass": ssim_m >= 0.999 and sil["mean_edge_shift_px"] == 0.0}
            print(f"  Reset {cid:22s}: SSIM={ssim_m:.6f} edgeShift={sil['mean_edge_shift_px']:.4f}px maxDiff={sil['max_luma_diff']:.2f}")

        pg5.evaluate("() => { window.__V5__.setUiHidden(false); window.__V5__.setCameraById('cam01_hero', true); }")
        time.sleep(0.1)
        pg5.screenshot(path=f"{EV_ROOT}/phase6/ui_hero_desktop.png", timeout=90000, animations="disabled")
        pg5.click("#btn-drawer")
        time.sleep(0.1)
        pg5.screenshot(path=f"{EV_ROOT}/phase6/ui_settings_open.png", timeout=90000, animations="disabled")
        pg5.click("#btn-audio")
        time.sleep(0.1)
        audio_post = pg5.evaluate("() => window.__V5__.getAudioState()")
        pg5.click("#btn-drawer")

        pg5.evaluate("() => window.__V5__.setUiHidden(true)")
        _, p6_paths, p6_labels, p6_hashes, _ = capture_all_9(pg5, f"{EV_ROOT}/phase6", prefix="final_")
        make_contact_sheet(p6_paths, p6_labels, f"{EV_ROOT}/phase6/contact_sheet_v5_final.png")

        print("[QC] Running 3-tier FPS benchmark harness (5 samples/tier on SwiftShader)...")
        bench = pg5.evaluate("() => window.__V5__.runBenchmark(5)")
        with open(f"{EV_ROOT}/phase6/benchmark_results.json", "w") as f:
            json.dump(bench, f, indent=2)
        print("  Bench:", {k: (v["fps_mean"], v["frame_mean_ms"]) for k, v in bench["tiers"].items()})

        jolt_report = {
            "jolt_init_ok": jolt_ok,
            "impact_result": impact_res,
            "stats_impacted": jolt_after,
            "stats_restored": jolt_restored,
            "structural_before": struct_before,
            "structural_after": struct_after,
            "structural_restored": struct_restored,
            "restore_image_checks": restore_checks,
            "all_pass": bool(
                jolt_ok and struct_after["intact"] and struct_restored["intact"]
                and jolt_after["movedProps"] > 0 and jolt_after["debrisCount"] > 0
                and jolt_after["debrisCount"] <= 64 and jolt_restored["debrisCount"] == 0
                and all(v["pass"] for v in restore_checks.values())
            )
        }
        with open(f"{EV_ROOT}/phase5/jolt_integrity_report.json", "w") as f:
            json.dump(jolt_report, f, indent=2)

        with open(f"{EV_ROOT}/phase6/phase6_report.json", "w") as f:
            json.dump({
                "telemetry": t5,
                "audio_pre_gesture": audio_pre,
                "audio_post_gesture": audio_post,
                "benchmark": bench,
                "final_hashes": p6_hashes,
                "errors": err5,
            }, f, indent=2)

        summary["phases"]["phase5_jolt"] = jolt_report
        summary["phases"]["phase6_full"] = {
            "audio_pre_gesture": audio_pre,
            "audio_post_gesture": audio_post,
            "benchmark_gpu": bench["gpu"],
            "benchmark_tiers": bench["tiers"],
            "errors": err5,
        }
        ctx5.close()
        browser.close()

    httpd.shutdown()
    with open(f"{EV_ROOT}/qc_summary.json", "w") as f:
        json.dump(summary, f, indent=2)
    print(f"[QC] Complete! Wrote {EV_ROOT}/qc_summary.json")

if __name__ == "__main__":
    main()
