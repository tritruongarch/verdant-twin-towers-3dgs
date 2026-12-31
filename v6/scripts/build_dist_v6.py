#!/usr/bin/env python3
"""
Builds self-contained deploy-ready `dist-v6/` (never overwrites V5 `dist/` or v2/v3/v4).
Target Cloudflare Pages project: tritruongarch-twin-diagrid-v6 (free tier; confirm free at deploy time).
Enforces <= 20 MiB per-file target (<= 22 MiB absolute hard limit).
"""
import gzip, hashlib, json, os, shutil, sys

DIST = "dist-v6"
TARGET_MIB = 20.0
HARD_MIB = 22.0

COPY_PLAN = [
    ("v6/index.html", "index.html"),
    ("v6/styles.css", "styles.css"),
    ("favicon.svg", "favicon.svg"),
    ("v6/src", "src"),
    ("v6/assets", "assets"),
    ("v6/vendor/three-addons", "vendor/three-addons"),
    ("vendor/three-0.188.0/build", "vendor/three-0.188.0/build"),
]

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

    headers = """/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin

/*.hdr
  Cache-Control: public, max-age=31536000, immutable
  Content-Type: application/octet-stream

/assets/pbr/*
  Cache-Control: public, max-age=31536000, immutable

/index.html
  Cache-Control: public, max-age=300
"""
    open(os.path.join(DIST, "_headers"), "w").write(headers)

    entries, tot, tot_gz, largest, viol = [], 0, 0, ("", 0), []
    for root, _, files in os.walk(DIST):
        for fn in sorted(files):
            fp = os.path.join(root, fn)
            rel = os.path.relpath(fp, DIST).replace("\\", "/")
            data = open(fp, "rb").read()
            sz = len(data)
            gz = len(gzip.compress(data, compresslevel=6))
            mib = sz / 1048576.0
            sha = hashlib.sha256(data).hexdigest()
            tot += sz; tot_gz += gz
            if sz > largest[1]: largest = (rel, sz)
            st = "PASS"
            if mib > HARD_MIB: st = "FAIL_HARD"; viol.append((rel, mib))
            elif mib > TARGET_MIB: st = "WARN_OVER_20MIB"
            entries.append({"path": rel, "bytes": sz, "mib": round(mib, 4), "gzip_mib": round(gz / 1048576.0, 4), "sha256": sha, "status": st})

    entries.sort(key=lambda x: x["bytes"], reverse=True)
    os.makedirs("docs/v6", exist_ok=True)
    man = {
        "schema": "verdant-v6-deploy-manifest-v1",
        "file_count": len(entries),
        "total_bytes": tot,
        "total_mib": round(tot / 1048576.0, 4),
        "total_gzip_mib": round(tot_gz / 1048576.0, 4),
        "largest_file": {"path": largest[0], "bytes": largest[1], "mib": round(largest[1] / 1048576.0, 4)},
        "all_pass": len(viol) == 0 and all(e["status"] == "PASS" for e in entries),
        "files": entries
    }
    json.dump(man, open("docs/v6/DEPLOY-MANIFEST.json", "w"), indent=2)
    lines = [
        "# V6 Deploy Manifest (`dist-v6/`)", "",
        f"**Total Files:** `{len(entries)}` | **Raw:** `{man['total_mib']:.3f} MiB` | **Gzip:** `{man['total_gzip_mib']:.3f} MiB` | **Largest:** `{largest[0]}` (`{largest[1]/1048576:.3f} MiB`) | **Budget Gate:** **{'PASS' if man['all_pass'] else 'FAIL'}**", "",
        "| File | Bytes | MiB | Gzip MiB | SHA-256 | Status |",
        "| --- | ---: | ---: | ---: | --- | --- |"
    ] + [f"| `{e['path']}` | `{e['bytes']:,}` | `{e['mib']:.4f}` | `{e['gzip_mib']:.4f}` | `{e['sha256']}` | {e['status']} |" for e in entries]
    open("docs/v6/DEPLOY-MANIFEST.md", "w").write("\n".join(lines) + "\n")
    print(f"Built dist-v6/: {len(entries)} files, {man['total_mib']:.3f} MiB raw, {man['total_gzip_mib']:.3f} MiB gzip, largest={largest[0]} ({largest[1]/1048576:.3f} MiB)")
    if viol:
        print("VIOLATIONS:", viol); sys.exit(1)

if __name__ == "__main__":
    main()
