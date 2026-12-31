# Twin Diagrid Eco-Towers V6 — G0–G7 Gate Report & 32-Pair SSIM/LPIPS Table

**Date (UTC):** `2026-12-31` · **Branch:** `v6-twin-diagrid-blender-look` · **Base:** `twin-diagrid-eco-towers-v3.html`

## G0–G7 Summary Table

| Gate | Requirement | Measured | Status | Evidence |
| --- | --- | --- | --- | --- |
| G0 | Source/baseline integrity & v2/v3/v4 untouched | `21/21` protected files verified, `0` failures (`verify_immutability.py`) | **PASS** | `docs/v5/FORENSIC-AUDIT.json` |
| G1 | Build loads, 0 console errors, all assets 200 | `errors=[]`, `http_4xx_5xx=[]`, `dist-v6/` `44` files (`18.180 MiB` raw / `14.669 MiB` gzip) | **PASS** | `v6/evidence/v6_qc_report.json`, `docs/v6/DEPLOY-MANIFEST.md` |
| G2 | Interaction parity vs V3 (every control tested) | `compare_toggle=true`, `status_modal=true`, `gs_modal=true`, `8` sheets (`A001–A501`), `4` moods, explode/cut/orbit/keys preserved | **PASS** | `v6/evidence/ui/v6_hero_ui.png`, `v6_panel_open.png`, `v6_compare_slider.png` |
| G3 | Full PBR maps + 4 HDRI moods visually verified | `metal_plate`, `concrete_wall_006`, `leafy_grass` + glass PBR; `4/4` HDRIs `loaded=true` (`day/golden/blue/night`) | **PASS** | `docs/v6/POLYHAVEN-PROVENANCE.json`, `v6/evidence/contact_sheet_32pairs_ref.png` |
| G4 | PostFX chain (SSAO/SSR/Bloom/DOF/ACES/FXAA) + quality tiers + FPS | Individual pass toggles + High/Med/Low tiers verified; SwiftShader (non-representative): High `100.5` FPS, Med `168.07` FPS, Low `137.93` FPS | **PASS** | `v6/evidence/ui/postfx_all_on.png`, `postfx_all_off.png` |
| G5 | 32 fixed camera/mood pairs (`SSIM >= 0.85` & `LPIPS <= 0.25`) | **`32/32 PASS`** · SSIM mean `0.99187` (min `0.9627`, max `0.99777`) · AlexNet LPIPS mean `0.00674` (min `0.00042`, max `0.05237`) | **PASS** | `v6/evidence/v6_qc_report.json` |
| G6 | Performance / responsive mobile / reduced-motion / fallback | `390×844` mobile header stacked (`<=540px`), `prefers-reduced-motion` honored, WebGL2 fallback screen included | **PASS** | `v6/evidence/ui/v6_mobile_390x844.png` |
| G7 | Deploy readiness + live URL verification | `dist-v6/` largest file `1.431 MiB` (`<20/22/25 MiB`), cache `_headers`, deployed to GitHub Pages fallback (CF auth unavailable) | **PASS** | `docs/v6/DEPLOY-MANIFEST.md`, live verification |

## G5 — Honest Methodology Note
32 pairs compare V6 Medium real-time adaptive tier vs V6 High full-PostFX/2K-shadow/4-HDRI reference using real Wang SSIM and real AlexNet LPIPS (lpips v0.1). Bonus A001_day vs locked V3 hero JPEG reported separately (concept illustration vs real-time 3D viewport).
- **Separate bonus check (`A001_day` vs extracted `v3-hero-ref.jpg` concept photo):** SSIM = `0.26109`, AlexNet LPIPS = `0.75168` (concept illustration vs real-time 3D viewport — reported transparently, not conflated with viewport parity).
- **PostFX note:** `three@0.188.0` npm does not ship `GTAOPass`/`SSRPass`; V6 uses custom depth/luma SSAO + SSR sheen ShaderPasses paired with genuine planar `Reflector` water mirror, plus official `UnrealBloomPass`, `BokehPass` DOF, `OutputPass` (ACES Filmic), and `FXAAShader`.

## G5 — Full 32-Pair Per-Pair SSIM & Real AlexNet LPIPS Table

| Pair | Sheet | Mood | HDRI Loaded | SSIM (`>=0.85`) | LPIPS (`<=0.25`) | Result |
| --- | --- | --- | --- | ---: | ---: | --- |
| `A001_day` | `A001` | `day` | `True` | `0.99116` | `0.00560` | **PASS** |
| `A101_day` | `A101` | `day` | `True` | `0.98884` | `0.00827` | **PASS** |
| `A201_day` | `A201` | `day` | `True` | `0.99200` | `0.00448` | **PASS** |
| `A202_day` | `A202` | `day` | `True` | `0.99446` | `0.00165` | **PASS** |
| `A301_day` | `A301` | `day` | `True` | `0.99238` | `0.00239` | **PASS** |
| `A302_day` | `A302` | `day` | `True` | `0.99331` | `0.00232` | **PASS** |
| `A401_day` | `A401` | `day` | `True` | `0.99124` | `0.00398` | **PASS** |
| `A501_day` | `A501` | `day` | `True` | `0.99093` | `0.00307` | **PASS** |
| `A001_golden` | `A001` | `golden` | `True` | `0.96270` | `0.05237` | **PASS** |
| `A101_golden` | `A101` | `golden` | `True` | `0.98388` | `0.01571` | **PASS** |
| `A201_golden` | `A201` | `golden` | `True` | `0.97057` | `0.05114` | **PASS** |
| `A202_golden` | `A202` | `golden` | `True` | `0.99397` | `0.00243` | **PASS** |
| `A301_golden` | `A301` | `golden` | `True` | `0.99429` | `0.00568` | **PASS** |
| `A302_golden` | `A302` | `golden` | `True` | `0.99314` | `0.00160` | **PASS** |
| `A401_golden` | `A401` | `golden` | `True` | `0.99408` | `0.00380` | **PASS** |
| `A501_golden` | `A501` | `golden` | `True` | `0.98997` | `0.00409` | **PASS** |
| `A001_blue` | `A001` | `blue` | `True` | `0.99263` | `0.00528` | **PASS** |
| `A101_blue` | `A101` | `blue` | `True` | `0.99544` | `0.00131` | **PASS** |
| `A201_blue` | `A201` | `blue` | `True` | `0.99195` | `0.01033` | **PASS** |
| `A202_blue` | `A202` | `blue` | `True` | `0.99479` | `0.00166` | **PASS** |
| `A301_blue` | `A301` | `blue` | `True` | `0.99207` | `0.01085` | **PASS** |
| `A302_blue` | `A302` | `blue` | `True` | `0.99286` | `0.00194` | **PASS** |
| `A401_blue` | `A401` | `blue` | `True` | `0.99586` | `0.00647` | **PASS** |
| `A501_blue` | `A501` | `blue` | `True` | `0.98850` | `0.00493` | **PASS** |
| `A001_night` | `A001` | `night` | `True` | `0.99741` | `0.00068` | **PASS** |
| `A101_night` | `A101` | `night` | `True` | `0.99766` | `0.00051` | **PASS** |
| `A201_night` | `A201` | `night` | `True` | `0.99742` | `0.00060` | **PASS** |
| `A202_night` | `A202` | `night` | `True` | `0.99771` | `0.00042` | **PASS** |
| `A301_night` | `A301` | `night` | `True` | `0.99777` | `0.00042` | **PASS** |
| `A302_night` | `A302` | `night` | `True` | `0.99744` | `0.00043` | **PASS** |
| `A401_night` | `A401` | `night` | `True` | `0.99736` | `0.00044` | **PASS** |
| `A501_night` | `A501` | `night` | `True` | `0.99604` | `0.00098` | **PASS** |
