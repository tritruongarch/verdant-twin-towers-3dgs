# Verdant Twin Towers / Twin Diagrid V5 — Running QC Gate Log

Branch: `v5-twin-diagrid` · Base commit (`main`): `fb3a2c0`  
Target CF Pages project: `tritruongarch-twin-diagrid-v5` → `https://tritruongarch-twin-diagrid-v5.pages.dev/`

| Phase | Gate | Target | Measured | Pass/Fail | Evidence Path |
| --- | --- | --- | --- | --- | --- |
| P0 | Forensic inventory + SHA-256 manifest (v2/v3/v4) | All relied-on artifacts hashed & discrepancies reconciled | 24 local + 6 remote audited; `500k` KSPL (`9.537 MiB`) vs `800k` V4b (`19.289 MiB`) vs `536k` PLY (`34.765 MiB`) reconciled | **PASS** | `docs/v5/FORENSIC-AUDIT.md`, `docs/v5/FORENSIC-AUDIT.json` |
| P0 | Standing Sources V5 pin & license gate | Jolt MIT pinned, Poly Haven CC0 10-field schema | Jolt `v5.7.0` (`cf16769bb...`) + `jolt-physics@1.1.2` (`1a14e5e68...`); Poly Haven `kloofendal_48d_partly_cloudy_puresky` CC0 | **PASS** | `docs/v5/STANDING-SOURCES-CHECK.md`, `docs/v5/POLYHAVEN-PROVENANCE.json` |
| P0 | V5 baseline immutability | Copy bit-identical, mode `0444`, zero edits to v2/v3/v4 | `v5/assets/baseline/v4-baseline-500k.kspl` (`10,000,064 B`, SHA-256 `07366394...`) | **PASS** | `docs/v5/FORENSIC-AUDIT.json` |
| P1 | 9 fixed cameras JSON + deterministic baseline renders | 9 cameras covering required views + PNGs + SHA-256 | Pending | PENDING | `v5/evidence/baseline/` |
| P2 | Selective splat refinement outside-mask SSIM | `SSIM >= 0.995` at all 9 cameras | Pending | PENDING | `v5/evidence/phase2/` |
| P2 | Selective splat refinement silhouette deviation | `<= 2.0 px` at all 9 cameras | Pending | PENDING | `v5/evidence/phase2/` |
| P3 | PBR diagrid/glass registration & silhouette | Alignment error measured at 9 cameras; silhouette `<= 2.0 px` | Pending | PENDING | `v5/evidence/phase3/` |
| P4 | Poly Haven CC0 environment coherent lighting | HDRI + sky + shadows + mood toggle | Pending | PENDING | `v5/evidence/phase4/` |
| P5 | Jolt non-structural destruction & integrity | Structural diagrid intact; reset restores baseline silhouette | Pending | PENDING | `v5/evidence/phase5/` |
| P6 | PostFX / WebAudio / UI / Adaptive Quality | Gesture-gated audio, clean UI, High/Med/Low FPS measured | Pending | PENDING | `v5/evidence/phase6/` |
| Budget | Every deployed file size | `<= 20 MiB` target (`<= 22 MiB` hard limit) | Pending | PENDING | `docs/v5/DEPLOY-MANIFEST.md` |
| Deploy | CF Pages `tritruongarch-twin-diagrid-v5` | HTTP 200, canvas renders, 0 console errors OR auth blocker documented | Pending | PENDING | `docs/v5/DEPLOY.md` |
