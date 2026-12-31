# Deploy Guide — Twin Diagrid Eco-Towers V6 (`tritruongarch-twin-diagrid-v6`)

**Target Project Name:** `tritruongarch-twin-diagrid-v6`  
**Target Production URL:** `https://tritruongarch-twin-diagrid-v6.pages.dev/`  
**DNS Pre-Check (2026-12-31):** `NXDOMAIN` (free). Re-verify before creating.  
**Build Output:** `dist-v6/` (`44` files, `18.180 MiB` raw / `14.669 MiB` gzip; largest file `vendor/three-0.188.0/build/three.core.js` at `1.431 MiB` — well under `20 MiB` target / `22 MiB` hard / `25 MiB` CF Pages limit).  
**Safety Rule:** NEVER overwrite v2, v3, v4, or V5 (`tritruongarch-twin-diagrid-v5`).

## Wrangler CLI

```bash
python3 v6/scripts/build_dist_v6.py
npx wrangler login
npx wrangler pages project list
npx wrangler pages project create tritruongarch-twin-diagrid-v6 --production-branch=v6-twin-diagrid-blender-look
npx wrangler pages deploy dist-v6 --project-name=tritruongarch-twin-diagrid-v6 --branch=v6-twin-diagrid-blender-look
```

## Post-Deploy Verification Checklist
1. HTTP `200` on `https://tritruongarch-twin-diagrid-v6.pages.dev/`
2. `<title>` = `Twin Diagrid Eco-Towers · V6 · Photoreal PBR + 4 HDRI + PostFX`
3. WebGL2 canvas renders with `0` console errors and `0` 4xx/5xx responses
4. All 4 Poly Haven CC0 HDRIs switch cleanly (`Day` / `Gold` / `Blue` / `Night`)
5. Compare slider, `A001`–`A501` blueprint dock, Explode, Section Cut `A-A`/`B-B`, PostFX toggles, and Quality tiers all respond cleanly
