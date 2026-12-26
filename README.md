# Verdant Twin Towers — Three.js r188 Interactive 3DGS Viewer

> **Provenance Stamp:** Single-image volumetric pseudo-3DGS · **Dimensions TBD [UNVERIFIED — DO NOT LOCK]** · **NOT FOR CONSTRUCTION**

An interactive, full-density WebGL2 3D Gaussian Splatting viewer built natively on **Three.js r188 (`0.188.0`)** that faithfully reproduces the 8-second 360° orbit showcase (`verdant-twin-towers-360-orbit.mp4`) with real-time `OrbitControls` drag, zoom, pan, pause/resume, 9:16 portrait hero framing parity, quality/EWA controls, and live telemetry HUD.

## 1. Exact Three.js r188 Pin

- `package.json`: `"three": "0.188.0"` (exact version, no `^`/`~`, no floating `latest`).
- `index.html` `<script type="importmap">`: explicitly pinned to `./vendor/three-0.188.0/build/three.module.js` and `./vendor/three-0.188.0/examples/jsm/` (exact npm `three@0.188.0` ESM modules, `THREE.REVISION === "188"` verified at runtime).

## 2. Asset Provenance & EWA / Antialiasing Decision Matrix

Inspected directly from the binary PLY header (`assets/verdant-twin-towers.ply`, `36,453,392` bytes, MD5 `0e2f2dd1f2e4c885d97f3b3c179e6fca`, `536,071` Gaussians):

```text
ply
format binary_little_endian 1.0
comment Single-image volumetric pseudo-3DGS from Verdant Twin Towers hero DNA; heuristic + multi-view proportions, NOT a captured 3D reconstruction
element vertex 536071
property float x y z nx ny nz f_dc_0 f_dc_1 f_dc_2 opacity scale_0 scale_1 scale_2 rot_0 rot_1 rot_2 rot_3
end_header
```

### Provenance-Gated EWA & Antialiasing Branches

| Provenance Branch | `antialiased` | `filterSize` | Applicability |
| --- | --- | --- | --- |
| **`synthetic-volumetric` (Active Default)** | `false` | `0.3` | **This PLY** — explicitly declared single-image volumetric pseudo-3DGS (neither gsplat MCMC nor Mip-Splatting). Thin facade splats (median `scale_2 = 0.0014`, median `alpha = 0.980`) were not trained with Mip-Splatting's 3D smoothing kernel; standard Zwicker EWA 2D low-pass (`0.3 px²`) without Mip alpha attenuation prevents grazing-angle darkening/pinholes and matches the reference MP4 rasterizer. |
| **`gsplat-mcmc`** | `false` | `0.3` | Scenes trained with gsplat MCMC (`antialiased: false, filterSize: 0.3`). |
| **`mip-splatting`** | `true` | `0.1` | **ONLY** for scenes trained with Mip-Splatting (Yu et al., CVPR 2024): applies screen-space alpha compensation $\sqrt{\det(\Sigma_{2D}) / \det(\Sigma_{2D} + sI)}$ with $s = 0.1\text{ px}^2$. |

All three branches are exposed interactively in the **Quality / EWA** drawer and programmatically via `window.__VERDANT_VIEWER__.setEwaProfile(...)`.

## 3. Rendering Fidelity & Quality Presets

- **Zero silent degradation:** Defaults to **Ultra (`stride=1`, 100% density — all `536,071 / 536,071` Gaussians)** stored in full 32-bit `RGBA32F` WebGL2 textures (`1024 × 524`) with zero lossy quantization.
- **Coordinate conversion:** Left-handed PLY (`+X` right, `+Y` up, `+Z` away from hero camera) is transformed cleanly into right-handed Three.js Y-up (`+X` right, `+Y` up, `-Z` forward) via $Z$-reflection $M_z = \operatorname{diag}(1, 1, -1)$ applied to positions and 3D covariances ($\Sigma'_{3D} = M_z R S S^T R^T M_z$).
- **Color management:** `THREE.SRGBColorSpace` output with `THREE.NoToneMapping`, direct SH-DC sRGB evaluation ($0.5 + C_0 f_{dc}$), and premultiplied back-to-front Porter-Duff `OVER` alpha compositing.
- **Depth sorting:** Dedicated Web Worker (`src/sort-worker.js`) running a 16-bit 2-pass counting/radix sort over all 536,071 splats, with synchronous fallback and deterministic capture sorting.
- **Documented opt-in quality presets:**
  - `Ultra (Default)`: `stride=1` (536,071 splats, 100%), DPR cap `2.0`.
  - `High`: `stride=1` (536,071 splats, 100%), DPR cap `1.5`.
  - `Balanced` (opt-in only): `stride=2` (268,036 splats, 50%), DPR cap `1.25` for low-end mobile GPUs.

## 4. Camera & Controls

- **Auto-Orbit:** Seamless 8.0-second 360° azimuth loop with raised-cosine elevation $0° \to +24.6° \to 0°$, matching `verdant-twin-towers-360-orbit.mp4`.
- **Interactive Controls:** `OrbitControls` drag (rotate), scroll/pinch (zoom), right-drag/two-finger (pan), `Space` (Pause/Resume), `R` (Reset Hero 0°), `H` (HUD toggle), plus `0° / 90° / 180° / 270°` angle buttons and `9:16 Frame / Full View` toggle.

## 5. Provenance & Legal Notice

Single-image volumetric pseudo-3DGS from Verdant Twin Towers hero DNA; heuristic + multi-view proportions, NOT a captured 3D reconstruction. **Dimensions TBD [UNVERIFIED — DO NOT LOCK] · NOT FOR CONSTRUCTION.**
