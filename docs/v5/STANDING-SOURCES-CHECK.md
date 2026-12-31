# Standing Sources V5 Verification Gate

**Verified Date:** `2026-12-31`

| Source | Status | Exact Pin / License | Evidence |
| --- | --- | --- | --- |
| **JoltPhysics (C++ upstream)** | PASS | tag `v5.7.0`, commit `cf16769bb0ede9c45d57d06068ff0689e9702f5c` (`2026-11-14T20:50:15Z`), **MIT** | Verified via GitHub API `repos/jrouwe/JoltPhysics/git/refs/tags/v5.7.0` and verbatim `LICENSE` file |
| **JoltPhysics.js (WASM runtime)** | PASS (with documented delta) | npm `jolt-physics@1.1.2` (`2026-11-21T14:43:25Z`), **MIT**, builds C++ `1a14e5e68d25c425a70fd1f04dcad21339176615` (`v5.7.0` + 18 bugfix commits, 0 behind, no breaking API change) | Exact version pinned (no `^`/`~`/`latest`); `v5/vendor/jolt/jolt-physics.wasm.js` (`970,094 B`, SHA-256 `dbf26c49...`) + `jolt-physics.wasm.wasm` (`2,027,832 B`, SHA-256 `13de99d6...`) + `LICENSE` |
| **Three.js** | PASS | `0.188.0` (`THREE.REVISION === "188"`), **MIT** | Vendored locally under `vendor/three-0.188.0/` (copied cleanly into `dist/vendor/three-0.188.0/` at build) |
| **Poly Haven HDRI** | PASS | `kloofendal_48d_partly_cloudy_puresky`, **CC0** | Individual asset fetch only (no scraping/crawling/bulk). Full 10-field provenance in [`POLYHAVEN-PROVENANCE.json`](./POLYHAVEN-PROVENANCE.json). Authors: Greg Zaal (Original), Jarod Guest (Sky edits). |
