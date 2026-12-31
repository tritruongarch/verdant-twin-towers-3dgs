#!/usr/bin/env python3
"""
Builds self-contained deploy-ready `dist/` for Cloudflare Pages project:
  tritruongarch-twin-diagrid-v5 -> https://tritruongarch-twin-diagrid-v5.pages.dev/

Hard budget enforcement:
  - Target per-file cap:   <= 20 MiB (20,971,520 B)
  - Absolute hard limit:   <= 22 MiB (23,068,672 B)  [CF Pages cap is 25 MiB]

Generates:
  - docs/v5/DEPLOY-MANIFEST.json
  - docs/v5/DEPLOY-MANIFEST.md
"""
import gzip
import hashlib
import json
import os
import shutil
import sys

DIST = "dist"
TARGET_MIB = 20.0
HARD_MIB = 22.0

COPY_PLAN = [
    ("v5/index.html", "index.html"),
    ("v5/styles.css", "styles.css"),
    ("v5/cameras.json", "cameras.json"),
    ("favicon.svg", "favicon.svg"),
    ("v5/src", "src"),
    ("v5/assets", "assets"),
    ("v5/vendor/jolt", "vendor/jolt"),
    ("vendor/three-0.188.0/build", "vendor/three-0.188.0/build"),
    ("vendor/three-0.188.0/examples/jsm/controls", "vendor/three-0.188.0/examples/jsm/controls"),
]

def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for ch in iter(lambda: f.read(1 << 20), b""):
            h.update(ch)
    return h.hexdigest()

def main():
    if os.path.exists(DIST):
        shutil.rmtree(DIST)
    os.makedirs(DIST, exist_ok=True)

    for src, rel in COPY_PLAN:
        dst = os.path.join(DIST, rel)
        if os.path.isdir(src):
            shutil.copytree(src, dst)
        else:
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copy2(src, dst)

    # Also write Cloudflare Pages _headers for optimal caching & MIME types
    headers_txt = """/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()

/*.kspl
  Cache-Control: public, max-age=31536000, immutable
  Content-Type: application/octet-stream

/*.bin
  Cache-Control: public, max-age=604800
  Content-Type: application/octet-stream

/*.wasm
  Cache-Control: public, max-age=31536000, immutable
  Content-Type: application/wasm

/*.hdr
  Cache-Control: public, max-age=31536000, immutable
  Content-Type: application/octet-stream

/index.html
  Cache-Control: public, max-age=300
"""
    with open(os.path.join(DIST, "_headers"), "w") as f:
        f.write(headers_txt)

    entries = []
    total_bytes = 0
    total_gzip = 0
    max_file = ("", 0)
    violations = []

    for root, _, files in os.walk(DIST):
        for fn in sorted(files):
            fp = os.path.join(root, fn)
            rel = os.path.relpath(fp, DIST).replace("\\", "/")
            sz = os.path.getsize(fp)
            mib = sz / 1048576.0
            with open(fp, "rb") as f:
                data = f.read()
            gz_sz = len(gzip.compress(data, compresslevel=6))
            sha = hashlib.sha256(data).hexdigest()

            total_bytes += sz
            total_gzip += gz_sz
            if sz > max_file[1]:
                max_file = (rel, sz)

            status = "PASS"
            if mib > HARD_MIB:
                status = "FAIL_HARD"
                violations.append((rel, mib))
            elif mib > TARGET_MIB:
                status = "WARN_OVER_20MIB"

            entries.append({
                "path": rel,
                "bytes": sz,
                "mib": round(mib, 4),
                "gzip_bytes": gz_sz,
                "gzip_mib": round(gz_sz / 1048576.0, 4),
                "sha256": sha,
                "budget_status": status
            })

    entries.sort(key=lambda e: e["bytes"], reverse=True)
    manifest = {
        "schema": "verdant-v5-deploy-manifest-v1",
        "project": "tritruongarch-twin-diagrid-v5",
        "target_url": "https://tritruongarch-twin-diagrid-v5.pages.dev/",
        "file_count": len(entries),
        "total_bytes": total_bytes,
        "total_mib": round(total_bytes / 1048576.0, 4),
        "total_gzip_bytes": total_gzip,
        "total_gzip_mib": round(total_gzip / 1048576.0, 4),
        "largest_file": {"path": max_file[0], "bytes": max_file[1], "mib": round(max_file[1] / 1048576.0, 4)},
        "target_per_file_mib": TARGET_MIB,
        "hard_per_file_mib": HARD_MIB,
        "cf_pages_limit_mib": 25.0,
        "all_pass": len(violations) == 0 and all(e["budget_status"] == "PASS" for e in entries),
        "files": entries
    }

    os.makedirs("docs/v5", exist_ok=True)
    with open("docs/v5/DEPLOY-MANIFEST.json", "w") as f:
        json.dump(manifest, f, indent=2)

    lines = [
        "# V5 Deploy Manifest — `tritruongarch-twin-diagrid-v5`",
        "",
        f"**Target URL:** `https://tritruongarch-twin-diagrid-v5.pages.dev/`  ",
        f"**Total Files:** `{manifest['file_count']}`  ",
        f"**Total Raw Size:** `{manifest['total_bytes']:,} B` (`{manifest['total_mib']:.3f} MiB`)  ",
        f"**Total Gzip Size (lvl 6):** `{manifest['total_gzip_bytes']:,} B` (`{manifest['total_gzip_mib']:.3f} MiB`)  ",
        f"**Largest File:** `{max_file[0]}` — `{max_file[1]:,} B` (`{max_file[1]/1048576:.3f} MiB`, limit `20 MiB` target / `22 MiB` hard / `25 MiB` CF Pages)  ",
        f"**Budget Gate:** **{'PASS' if manifest['all_pass'] else 'FAIL'}**",
        "",
        "| File | Bytes | MiB | Gzip MiB | SHA-256 | Status |",
        "| --- | ---: | ---: | ---: | --- | --- |"
    ]
    for e in entries:
        lines.append(f"| `{e['path']}` | `{e['bytes']:,}` | `{e['mib']:.4f}` | `{e['gzip_mib']:.4f}` | `{e['sha256']}` | {e['budget_status']} |")

    with open("docs/v5/DEPLOY-MANIFEST.md", "w") as f:
        f.write("\n".join(lines) + "\n")

    print(f"Built dist/: {len(entries)} files, {total_bytes/1048576:.3f} MiB raw, {total_gzip/1048576:.3f} MiB gzip")
    print(f"Largest file: {max_file[0]} ({max_file[1]/1048576:.3f} MiB) | all_pass={manifest['all_pass']}")
    if violations:
        print("HARD BUDGET VIOLATIONS:", violations)
        sys.exit(1)

if __name__ == "__main__":
    main()
