# Phase 0 Forensic Audit — Verdant Twin Towers / Twin Diagrid V5

**Audit Date (UTC):** `2026-12-31`  
**Executor:** Antigravity Gemini Helium High (autonomous execution under Master Order V5)  
**Repository:** `tritruongarch/verdant-twin-towers-3dgs`  
**Base Commit (`main`):** `fb3a2c08b26bc1366f16baab758f17637544c997` (untouched)  
**Working Branch:** `v5-twin-diagrid`  
**Machine-Readable Manifest:** [`docs/v5/FORENSIC-AUDIT.json`](./FORENSIC-AUDIT.json)  
**Target Cloudflare Pages Project:** `tritruongarch-twin-diagrid-v5` → `https://tritruongarch-twin-diagrid-v5.pages.dev/` (DNS pre-check 2026-12-31: `NXDOMAIN` — free)

> **Provenance & Architectural Notice:** Concept architectural visualisation (`L3-C`) · Dimensions **TBD [UNVERIFIED — DO NOT LOCK]** · **NOT FOR CONSTRUCTION**. All V4 baseline coordinates below are **OBS** from V4 source code for spatial registration only, never construction dimensions.

---

## 1. Selected V5 Immutable Baseline & Rationale

| Field | Value |
| --- | --- |
| **File (immutable copy, mode `0444`)** | `v5/assets/baseline/v4-baseline-500k.kspl` |
| **Origin** | `tritruongarch/tritruongarch.github.io@main:twin-diagrid-eco-towers-v4.html#<script id="v4-ksplat-b64">` |
| **Exact Bytes** | `10,000,064` (`9.5368 MiB`) |
| **Exact Splat Count** | **`500,000`** (`KSPL v1`, 64-byte header, 20 bytes/splat) |
| **SHA-256** | `07366394b4ac104e256f00875f5afadb834ce513d9cae52fe7559444abece1dc` |
| **MD5** | `44ba9147843165cf3cce6a4685765abf` |

**Why this asset is the V5 baseline:**
1. Matches the Master Order V5 brief (*"reusing the V4 full city/building rough 3DGS (~500k splats class) as an IMMUTABLE baseline"*) — exact **500,000** splats from V4 twin-diagrid.
2. **9.537 MiB** decoded — less than half the **20 MiB target / 22 MiB hard limit / 25 MiB Cloudflare Pages cap** (by contrast, `assets/verdant-twin-towers.ply` is `34.765 MiB` uncompressed float32 PLY and cannot be deployed raw).
3. Spatially registered to the V4 twin-oval diagrid tower coordinate frame (`SPLAT_SCALE = 0.745`, `H_TALL = 200`, `1.32:1` height ratio, 1 parabolic glazed skybridge, 7-tier green podium, reflecting basin).
4. Leaves every existing file in `tritruongarch/verdant-twin-towers-3dgs` (`index.html`, `src/*`, `assets/*`, `rev-p06c-demo-v2/*`, `photoreal.html`, `neon.html`, `architect.html`, `credits.html`) **bit-identically untouched**.

---

## 2. Discrepancy Reconciliation (`800k / 13.65 MiB` vs `~500k` vs `536k` vs `540k`)

| Source / Artifact | Exact Bytes | MiB | Splat Count | Format / Notes |
| --- | ---: | ---: | ---: | --- |
| `twin-diagrid-eco-towers-v4.html` (`tritruongarch.github.io`) | `14,568,394` | `13.894` | `500,000` | Self-contained V4 HTML (matches the "~13.65 MiB" figure cited in prior V4 notes; `#v4-ksplat-b64` is `13,333,420 B` base64 → `10,000,064 B` / `9.537 MiB` decoded `KSPL v1`) |
| `assets/revp06v4b/scene-v4b-800k.compressed.ply` (`tritruongarch.github.io`) | `20,225,923` | `19.289` | `800,000` | Separate Rev P06-c V4b hybrid 800k compressed PLY (`SplatRenderMode: mip`, `splat-transform 3.13.1`) — explains the "800k pack" reference |
| `assets/verdant-twin-towers.ply` (this repo) | `36,453,392` | `34.765` | `536,071` | Single-image volumetric pseudo-3DGS (uncompressed float32 PLY; **exceeds 20/22/25 MiB deploy limits if raw**) |
| `diagrid-twin-towers-3dgs.ply` (sibling repo) | `36,720,416` | `35.020` | `540,000` | Tesla T4 MCMC 30k-iter trained PLY (`PSNR 29.38 dB`, `SSIM 0.9607`) |
| `diagrid-twin-towers-3dgs.splat` (sibling repo) | `17,280,000` | `16.480` | `540,000` | Compact `.splat` export of the 540k MCMC run |
| `rev-p06c-demo-v2/assets/scene-p06c.v1.compressed.ply` (this repo) | `8,265,342` | `7.882` | `134,846` | Desktop SH-3 compressed PLY (`splat-transform 3.13.1`) |
| `rev-p06c-demo-v2/assets/scene-p06c.v1.spz` (this repo) | `4,069,812` | `3.881` | `134,846` | SPZ v4 (`NGSP`, SH degree 3) |
| `rev-p06c-demo-v2/assets/scene-p06c-mobile.v1.compressed.ply` (this repo) | `4,133,601` | `3.942` | `67,423` | Mobile SH-3 compressed PLY |
| `rev-p06c-demo-v2/assets/scene-p06c-mobile.v1.spz` (this repo) | `1,999,649` | `1.907` | `67,423` | Mobile SPZ v4 (`NGSP`, SH degree 3) |
| `rev-p06c-demo-v2/assets/scene-p06b.v1.sog` (this repo) | `1,564,863` | `1.492` | `127,141` | SOG v3 zip archive (WebP planes + `meta.json`) |

---

## 3. Local Repository SHA-256 Manifest (Protected Immutable Assets)

Full machine-readable list (24 local artifacts + 6 remote refs) is in [`FORENSIC-AUDIT.json`](./FORENSIC-AUDIT.json).

| Path | Bytes | MiB | Splats | SHA-256 |
| --- | ---: | ---: | ---: | --- |
| `assets/verdant-twin-towers.ply` | `36,453,392` | `34.765` | `536,071` | `184829c7b5f93ee5171b13de96721bca9ee6eea210cacc12ccfa3039766147c4` |
| `assets/verdant-reference.mp4` | `6,325,229` | `6.032` | — | `164912c04e889604c7d925747bf12856115bc9c5267bf85e03e7f389009e72e2` |
| `assets/verdant-reference-poster.jpg` | `241,190` | `0.230` | — | `55adc3adcdd528a683190f92e97ec680a1e1861df7f6e3e72a4e170e8b8f31a6` |
| `rev-p06c-demo-v2/assets/scene-p06c.v1.compressed.ply` | `8,265,342` | `7.882` | `134,846` | `77a2d850b11ae64e782ba811d71f292558d510361f332ac78670eb3aaae403fa` |
| `rev-p06c-demo-v2/assets/scene-p06c.v1.spz` | `4,069,812` | `3.881` | `134,846` | `61d7af99820b6a5f9b6d56caeb10991b040a17e559ac7b3a10c2c619018f85ba` |
| `rev-p06c-demo-v2/assets/scene-p06c-mobile.v1.compressed.ply` | `4,133,601` | `3.942` | `67,423` | `8de16e6b31fdb34961b773476ede992fea372ecae094ad36b4a7fd2225c56b19` |
| `rev-p06c-demo-v2/assets/scene-p06c-mobile.v1.spz` | `1,999,649` | `1.907` | `67,423` | `520bd3038f05a86163954cc602b2d6a3f0cd78992ca26fa470308c85ac6c673a` |
| `rev-p06c-demo-v2/assets/scene-p06b.v1.sog` | `1,564,863` | `1.492` | `127,141` | `0a48600c8f44e40ebba3cebb85a0564fab62f1e6d6f9479faba61f0e2ef99039` |
| `rev-p06c-demo-v2/assets/collision-p06b.v1.glb` | `287,868` | `0.275` | — | `37bafc39af3989b8d980d20b78eb7b0c93608f63c5368bc55a2a0081675723e8` |
| `v5/assets/baseline/v4-baseline-500k.kspl` *(V5 baseline, `0444`)* | `10,000,064` | `9.537` | `500,000` | `07366394b4ac104e256f00875f5afadb834ce513d9cae52fe7559444abece1dc` |
| `v5/assets/baseline/v4-city-texture.jpg` *(read-only, `0444`)* | `372,614` | `0.355` | — | `33029ad354f29458c8c55e85c13e849eb8a95a1237b44e8d32979257912888b8` |
| `v5/assets/env/kloofendal_48d_partly_cloudy_puresky_1k.hdr` | `1,435,119` | `1.369` | — | `fd94c84997b8a3c353b62c2125a9b44e19509956986a126e472684432a02d798` |
| `v5/assets/env/kloofendal_48d_partly_cloudy_puresky_2k.jpg` | `137,700` | `0.131` | — | `0082b26ac03ae07bf0d26d087b0c373a937e8d4e441ca5ee0b280362b71b67ae` |
| `v5/vendor/jolt/jolt-physics.wasm.js` | `970,094` | `0.925` | — | `dbf26c49be76946b9f881961862512d2dafed687a36a8314e140c7c09c18ef6d` |
| `v5/vendor/jolt/jolt-physics.wasm.wasm` | `2,027,832` | `1.934` | — | `13de99d6b111f8a9ed934d39bfa9093ea767e05a2cc1b30ff1025d5f175b5080` |
| `v5/vendor/jolt/LICENSE` | `1,074` | `0.001` | — | `9907e3cd4976e88e7b4d8aee1a035ffa7d3ebe84993d00b6b273f716c74b794c` |

## 4. V4 Remote Reference Hashes (`tritruongarch.github.io`)

- `twin-diagrid-eco-towers-v2.html`: `1,375,638 B` — SHA-256 `c437f986e23c03388c57895bd638eec90d26b79f910a417f77c8d01437e77970`
- `twin-diagrid-eco-towers-v3.html`: `1,388,050 B` — SHA-256 `5d9981e94070d5f17f3a297f24b5559b3329f23bc0e51cda49dbbb53b1b6537f`
- `twin-diagrid-eco-towers-v4.html`: `14,568,394 B` — SHA-256 `475a9952ff8e7d25d8b07c8d8c2555ceae70cc1e9c3101222125c63995de959c`

## 5. Git Branches & Tags State (Before V5 Edits)

- `verdant-twin-towers-3dgs`: single branch `main` @ `fb3a2c0`, zero tags.
- `diagrid-twin-towers-3dgs`: single branch `main`.
- **Integrity Guarantee:** End-of-run re-hash verifies zero changes to any pre-existing file in `verdant-twin-towers-3dgs` and zero changes to `main` or sibling repos.
