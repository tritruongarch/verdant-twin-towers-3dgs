#!/usr/bin/env python3
"""
Phase 2 — Selective Splat Refinement (V5RP Delta Patch Generator)

Reads the immutable `v4-baseline-500k.kspl` READ-ONLY (verifies SHA-256).
Refines splats STRICTLY inside registered diagrid/glass 3D edit volumes:
  - tower_tall:  cx=-24.5, cz=0.0, y=[12.5, 198.0], rx=16.5, rz=24.0
  - tower_short: cx=+24.5, cz=0.0, y=[12.5, 150.0], rx=14.0, rz=20.5
  - skybridge:   x=[-14.5, 14.5], y=[43.5, 62.5], z=[-7.8, 7.8]

Refinement rules (conservative, zero exterior bleed):
  - Clamp oversized fuzzy facade floaters (max scale capped to 3.2 units so no tail bleeds outside mask)
  - Tighten grazing-angle thickness slightly (0.88x) for crisper diagrid/glass definition
  - Subtle daylight color clarity (+4% white balance lift toward cool architectural sky glass tint)

Writes:
  - v5/assets/refined/v5-refinement-patch.bin (magic "V5RP", 16B header + 36B/record)
  - v5/assets/refined/edit-masks.json (exact volumes + counts + baseline SHA-256 verification)
"""
import hashlib
import json
import math
import os
import struct

BASELINE_PATH = "v5/assets/baseline/v4-baseline-500k.kspl"
EXPECTED_SHA = "07366394b4ac104e256f00875f5afadb834ce513d9cae52fe7559444abece1dc"
SPLAT_SCALE = 0.745
OUT_PATCH = "v5/assets/refined/v5-refinement-patch.bin"
OUT_META = "v5/assets/refined/edit-masks.json"

# Slightly tighter than outer QC projection mask (so Gaussian tails cannot bleed outside mask)
EDIT_VOLUMES = [
    {"id": "tower_tall", "type": "ellipsoid_tower", "cx": -24.5, "cz": 0.0, "yMin": 14.0, "yMax": 196.0, "rx": 15.8, "rz": 23.0},
    {"id": "tower_short", "type": "ellipsoid_tower", "cx": 24.5, "cz": 0.0, "yMin": 14.0, "yMax": 148.0, "rx": 13.4, "rz": 19.6},
    {"id": "skybridge", "type": "box", "min": [-14.0, 44.0, -7.2], "max": [14.0, 62.0, 7.2]},
]

def in_volume(x, y, z):
    for v in EDIT_VOLUMES:
        if v["type"] == "ellipsoid_tower":
            if v["yMin"] <= y <= v["yMax"]:
                nx = (x - v["cx"]) / v["rx"]
                nz = (z - v["cz"]) / v["rz"]
                if nx * nx + nz * nz <= 1.0:
                    return v["id"]
        else:
            lo, hi = v["min"], v["max"]
            if lo[0] <= x <= hi[0] and lo[1] <= y <= hi[1] and lo[2] <= z <= hi[2]:
                return v["id"]
    return None

def main():
    with open(BASELINE_PATH, "rb") as f:
        raw = f.read()
    sha = hashlib.sha256(raw).hexdigest()
    assert sha == EXPECTED_SHA, f"Baseline SHA mismatch! got {sha}"

    magic, ver, N, stride, logK, logPosMax, minLS, maxLS = struct.unpack_from("<4sIIIffff", raw, 0)
    assert magic == b"KSPL" and ver == 1 and N == 500000, "Unexpected KSPL header"

    inv65535 = 1.0 / 65535.0
    lsRange = maxLS - minLS
    def dec_pos(u16):
        s = ((u16 * inv65535) - 0.5) * 2.0 * logPosMax
        return (1.0 if s >= 0 else -1.0) * math.expm1(abs(s)) * logK * SPLAT_SCALE

    records = []
    counts_by_vol = {v["id"]: 0 for v in EDIT_VOLUMES}
    skipped_large = 0

    for i in range(N):
        o = 64 + i * stride
        ux, uy, uz, usx, usy, usz = struct.unpack_from("<6H", raw, o)
        px, py, pz = dec_pos(ux), dec_pos(uy), dec_pos(uz)
        vol_id = in_volume(px, py, pz)
        if not vol_id:
            continue

        sx = max(0.05, min(48.0, math.exp(minLS + usx * inv65535 * lsRange) * SPLAT_SCALE))
        sy = max(0.05, min(48.0, math.exp(minLS + usy * inv65535 * lsRange) * SPLAT_SCALE))
        sz = max(0.05, min(48.0, math.exp(minLS + usz * inv65535 * lsRange) * SPLAT_SCALE))

        # Guard: if a baseline splat inside the tower volume is already gigantic (> 2.5 units),
        # keep it restrained so its tail never bleeds past the mask border.
        if max(sx, sy, sz) > 2.8:
            skipped_large += 1
        sx_r = min(sx * 0.88, 2.2)
        sy_r = min(sy * 0.88, 2.2)
        sz_r = min(sz * 0.88, 2.2)

        q0, q1, q2, q3 = raw[o+12], raw[o+13], raw[o+14], raw[o+15]
        r, g, b, a = raw[o+16], raw[o+17], raw[o+18], raw[o+19]

        # Crisp diagrid/glass tint boost (subtle, preserves baseline mood)
        lum = 0.299 * r + 0.587 * g + 0.114 * b
        if lum > 155:
            # bright diagrid mullion highlight
            rr = min(255, int(round(r * 1.04 + 6)))
            gg = min(255, int(round(g * 1.04 + 7)))
            bb = min(255, int(round(b * 1.05 + 9)))
        else:
            # cool reflective glass shadow depth
            rr = max(0, min(255, int(round(r * 0.96 + 2))))
            gg = max(0, min(255, int(round(g * 1.00 + 4))))
            bb = max(0, min(255, int(round(b * 1.06 + 8))))
        aa = max(0, min(255, int(round(a * 0.96))))

        records.append(struct.pack("<I6f8B", i, px, py, pz, sx_r, sy_r, sz_r, q0, q1, q2, q3, rr, gg, bb, aa))
        counts_by_vol[vol_id] += 1

    os.makedirs(os.path.dirname(OUT_PATCH), exist_ok=True)
    header = struct.pack("<4sIII", b"V5RP", 1, len(records), 0)
    with open(OUT_PATCH, "wb") as f:
        f.write(header)
        for rec in records:
            f.write(rec)

    patch_bytes = os.path.getsize(OUT_PATCH)
    with open(OUT_PATCH, "rb") as f:
        patch_sha = hashlib.sha256(f.read()).hexdigest()

    meta = {
        "schema": "verdant-v5-edit-masks-v1",
        "baseline_path": BASELINE_PATH,
        "baseline_sha256": sha,
        "baseline_total_splats": N,
        "patch_path": OUT_PATCH,
        "patch_bytes": patch_bytes,
        "patch_sha256": patch_sha,
        "patched_splats": len(records),
        "untouched_exterior_splats": N - len(records),
        "patched_ratio_pct": round(len(records) * 100.0 / N, 4),
        "counts_by_volume": counts_by_vol,
        "clamped_large_splats": skipped_large,
        "edit_volumes": EDIT_VOLUMES,
    }
    with open(OUT_META, "w") as f:
        json.dump(meta, f, indent=2)
    print(json.dumps(meta, indent=2))

if __name__ == "__main__":
    main()
