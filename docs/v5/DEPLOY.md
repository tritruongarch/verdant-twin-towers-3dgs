# Deploy Guide — Cloudflare Pages (`tritruongarch-twin-diagrid-v5`)

**Target Project Name:** `tritruongarch-twin-diagrid-v5`  
**Target Production URL:** `https://tritruongarch-twin-diagrid-v5.pages.dev/`  
**Pre-Check Status (2026-12-31):** DNS `NXDOMAIN` (confirmed free at start of V5 execution; re-verify at deploy time).  
**Safety Rule:** Create **ONLY** this NEW Cloudflare Pages project. **NEVER** overwrite, rename, or touch any v2, v3, or v4 Cloudflare Pages project, GitHub Pages site, branch, tag, or artifact. If `tritruongarch-twin-diagrid-v5` is already taken at deploy time, **STOP and report** — do NOT silently pick another name.

---

## Option A — Wrangler CLI (Recommended)

From repository root on branch `v5-twin-diagrid`:

```bash
# 1. Build self-contained dist/ (verifies every file <= 20 MiB target / 22 MiB hard limit)
python3 v5/scripts/build_dist.py

# 2. Authenticate with Cloudflare (if not already authenticated via CLOUDFLARE_API_TOKEN)
npx wrangler login

# 3. Verify project name does NOT already exist
npx wrangler pages project list

# 4. Create the NEW Cloudflare Pages project (only if absent!)
npx wrangler pages project create tritruongarch-twin-diagrid-v5 --production-branch=v5-twin-diagrid

# 5. Deploy dist/ directly to the new project
npx wrangler pages deploy dist --project-name=tritruongarch-twin-diagrid-v5 --branch=v5-twin-diagrid
```

## Option B — Cloudflare Dashboard (Git Integration or Direct Upload)

1. Open **Cloudflare Dashboard → Workers & Pages → Create → Pages → Upload assets** (Direct Upload).
2. Set **Project name** to exact string: `tritruongarch-twin-diagrid-v5`.
3. Upload the contents of `dist/` (28 files, `16.690 MiB` raw / `11.230 MiB` gzip; largest file `9.537 MiB`, well under the `25 MiB` CF Pages per-file cap).
4. Click **Deploy site**.

## Post-Deploy Verification Checklist

1. Confirm HTTP `200` on `https://tritruongarch-twin-diagrid-v5.pages.dev/`.
2. Confirm `<title>` equals `Twin Diagrid Eco-Towers · V5 (3DGS + PBR + CC0 IBL + Jolt)`.
3. Confirm WebGL2 canvas renders with zero console/page errors.
4. Confirm `assets/baseline/v4-baseline-500k.kspl` returns `200` (`Content-Length: 10000064`).
5. Confirm `vendor/jolt/jolt-physics.wasm.wasm` returns `200` (`Content-Type: application/wasm`).
6. Confirm **Impact** triggers plaza debris only (twin towers indestructible) and **Restore** resets to pristine state.
7. Confirm **Audio** remains locked until user click, and **Mute** silences audio cleanly.
8. Capture and save live production screenshot evidence.
