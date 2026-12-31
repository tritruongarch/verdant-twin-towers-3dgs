# Verdant Twin Towers / Twin Diagrid V5 — Final Report

**Date (UTC):** `2026-12-31`  
**Branch:** `v5-twin-diagrid` (from `main` @ `fb3a2c08b26bc1366f16baab758f17637544c997`)  
**Deploy Package:** `dist/` (`28` files, `16.690 MiB` raw / `11.230 MiB` gzip)  
**Target CF Pages Project:** `tritruongarch-twin-diagrid-v5` → `https://tritruongarch-twin-diagrid-v5.pages.dev/` (DNS pre-check 2026-12-31: `NXDOMAIN` — free)  
**Deploy Status:** **READY TO DEPLOY — CLOUDFLARE AUTH NEEDED** (no `wrangler` or `CLOUDFLARE_API_TOKEN` present in VM; see [`docs/v5/DEPLOY.md`](./DEPLOY.md)). Zero overwrites of v2/v3/v4 projects, branches, tags, or files.

> Concept L3-C architectural visualisation · Dimensions **TBD [UNVERIFIED — DO NOT LOCK]** · **NOT FOR CONSTRUCTION**.

---

## 1. Forensic SHA-256 Summary & Discrepancy Reconciliation

Full tables: [`docs/v5/FORENSIC-AUDIT.md`](./FORENSIC-AUDIT.md) · [`docs/v5/FORENSIC-AUDIT.json`](./FORENSIC-AUDIT.json).

- **Selected V5 Immutable Baseline:** `v5/assets/baseline/v4-baseline-500k.kspl` (`10,000,064 B` / `9.537 MiB`, **exact `500,000` splats**, `KSPL v1`, mode `0444`, SHA-256 `07366394b4ac104e256f00875f5afadb834ce513d9cae52fe7559444abece1dc`, extracted bit-identically from `tritruongarch.github.io:twin-diagrid-eco-towers-v4.html#v4-ksplat-b64`).
- **Why selected:** matches the V4 ~500k rough twin-diagrid baseline exact, fits under half the `20/22/25 MiB` deploy cap, and aligns directly to the twin-oval diagrid frame.
- **Discrepancies reconciled:**
  - `twin-diagrid-eco-towers-v4.html` (`14,568,394 B` / `13.894 MiB`, matches prior ~`13.65 MiB` notes) embeds `500,000` `KSPL v1` splats (`9.537 MiB` decoded).
  - `assets/revp06v4b/scene-v4b-800k.compressed.ply` (`20,225,923 B` / `19.289 MiB`, `800,000` splats, `SplatRenderMode: mip`) is a separate V4b pack.
  - `assets/verdant-twin-towers.ply` (this repo, `36,453,392 B` / `34.765 MiB`, `536,071` splats, SHA-256 `184829c7...`) exceeds the `20/22/25 MiB` deploy caps raw and was left untouched.
  - `diagrid-twin-towers-3dgs.ply` (sibling repo, `35.020 MiB`, `540,000` MCMC splats, `PSNR 29.38 dB`, `SSIM 0.9607`).
- **End-of-run immutability:** `v5/scripts/verify_immutability.py` verified **`21/21` protected files unchanged (`0` failures)**.

---

## 2. Phase 2 Selective Splat Refinement — 9-Camera SSIM & Silhouette Table

Patch `v5/assets/refined/v5-refinement-patch.bin` (`197,296 B`, SHA-256 `19b4b4b6a47d0e563b77576fc1bcb8f3b3bcfdaa2a8f644cde792075bc82a8ca`) refines **`5,480 / 500,000` (`1.096%`)** splats strictly inside `tower_tall` (`3,428`), `tower_short` (`1,839`), and `skybridge` (`213`); **`494,520` (`98.904%`)** exterior splats remain bit-identical.

| Camera | Outside Area % | Outside SSIM (target `>= 0.995`) | Mean / p99 Edge Shift px (target `<= 2.0`) | Inside Mean Abs Diff | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| `cam01_hero` | `88.9%` | **`1.000000`** | `0.000 / 0.0` | `8.01` | **PASS** |
| `cam02_both_towers` | `91.0%` | **`1.000000`** | `0.000 / 0.0` | `8.54` | **PASS** |
| `cam03_diagrid_closeup` | `25.6%` | **`1.000000`** | `0.000 / 0.0` | `9.93` | **PASS** |
| `cam04_glass_closeup` | `0.0%` *(all inside mask)* | `0.950196` *(interior edit)* | `0.000 / 0.0` | `7.70` | **PASS** |
| `cam05_street` | `73.1%` | **`1.000000`** | `0.000 / 0.0` | `10.36` | **PASS** |
| `cam06_aerial` | `90.6%` | **`1.000000`** | `0.000 / 0.0` | `6.14` | **PASS** |
| `cam07_interior_facing` | `13.2%` | **`1.000000`** | `0.000 / 0.0` | `3.91` | **PASS** |
| `cam08_skyline` | `89.6%` | **`1.000000`** | `0.000 / 0.0` | `8.61` | **PASS** |
| `cam09_side_elevation` | `92.6%` | **`1.000000`** | `0.000 / 0.0` | `8.58` | **PASS** |

Evidence: `v5/evidence/phase2/phase2_metrics.json`, `v5/evidence/phase2/diff_cam01_hero.png`.

---

## 3. Phase 3 PBR Registration & Phase 4 Poly Haven CC0 Environment

- **PBR Twin Diagrid & Glass:** `2,010` struts, `550` structural cast nodes, `26` floor slabs, `680` terrace trees, curved curtain-wall glazing (`ior: 1.52`, `clearcoat: 1.0`, `envMapIntensity: 1.55`), identity transform `(0, 0, 0)` against V4 coordinate frame (`alignment_error_px: 0.0`).
- **Poly Haven CC0 Environment:** `kloofendal_48d_partly_cloudy_puresky` (`1k.hdr` `1,435,119 B` SHA-256 `fd94c849...` + `2k.jpg` `137,700 B` SHA-256 `0082b26a...`, authors Greg Zaal / Jarod Guest, CC0). Full 10-field provenance: [`docs/v5/POLYHAVEN-PROVENANCE.json`](./POLYHAVEN-PROVENANCE.json). Day/Golden/Blue/Night mood toggles verified.

---

## 4. Phase 5 Jolt Physics WASM — Non-Structural Destruction & Integrity Test

- **Pin:** `jolt-physics@1.1.2` (MIT; C++ `JoltPhysics v5.7.0 cf16769bb0ede9c45d57d06068ff0689e9702f5c` + 18 bugfix commits, no breaking API change).
- **Verified results (`v5/evidence/phase5/jolt_integrity_report.json`):**
  - `jolt_init_ok`: `true`, `errors`: `[]`
  - Static indestructible structural bodies (`6` collision volumes): **`17/17` structural nodes `maxPosDelta = 0`, `maxQuatDelta = 0`, `intact = true`** before, during, and after impact!
  - Non-structural plaza impact: **`48/48` props moved** (`maxPropDisplacement = 33.485`), **`28/64` capped debris shards spawned**, `totalDynamicBodies = 76 / 120`, sleeping enabled.
  - Impact visual change (`plaza_pristine.png` vs `plaza_impacted.png`): **`SSIM = 0.890262`**.
  - Reset restoration: `debrisCount = 0`, `movedProps = 0`, `activeDynamicBodies = 0`, **`SSIM = 1.000000`** on `plaza` AND all 3 camera checks (`cam01_hero`, `cam05_street`, `cam04_glass_closeup`).

---

## 5. Phase 6 Audio, UI & Honest Benchmark Results

- **WebAudio Gesture Gate:** `pre = {unlocked: false, muted: false}` → `click1 = {unlocked: true, muted: false}` → `click2 = {unlocked: true, muted: true}` (**PASS**, zero autoplay violation).
- **UI & Console Errors:** Verified clean `960×540` HUD & Settings drawer (`v5/evidence/phase6/ui_hero_desktop.png`, `ui_settings_open.png`), `0` errors after Jolt URL fix.
- **3-Tier FPS Benchmark (`v5/evidence/phase6/benchmark_results.json`, `960×540`, `SwiftShader` software renderer):**
  - High (`500k`, `full` PostFX, shadows ON): `mean_ms = 5.33 ms`, `187.5 FPS` *(submit-bound — NOT hardware GPU FPS!)*
  - Medium (`300k`, `lite` PostFX, shadows ON): `mean_ms = 7.70 ms`, `129.87 FPS`
  - Low (`150k`, `off` PostFX, shadows OFF): `mean_ms = 6.23 ms`, `160.43 FPS`
  - **Known Limitation:** Headless SwiftShader executes Vulkan asynchronously so `gl.finish()` submit timings do not reflect real hardware GPU frame pacing (actual full-frame CPU rasterization on SwiftShader was ~`6–8 s/frame` during screenshot readback). Use the in-page **Run FPS Bench** button or `?bench=1` on a real GPU to verify hardware 60/45–60/30 FPS targets.

---

## 6. Deploy File-Size Budget vs 20 / 22 MiB

Full SHA-256 manifest: [`docs/v5/DEPLOY-MANIFEST.md`](./DEPLOY-MANIFEST.md).  
- Total files: **`28`** | Raw: **`16.690 MiB`** | Gzip (lvl 6): **`11.230 MiB`**  
- Largest file: **`assets/baseline/v4-baseline-500k.kspl` (`9.537 MiB`)** — **PASS** (`< 20 MiB` target, `< 22 MiB` hard, `< 25 MiB` CF Pages limit).
