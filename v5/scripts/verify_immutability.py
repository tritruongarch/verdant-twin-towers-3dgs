#!/usr/bin/env python3
"""
Verifies end-of-run immutability of ALL protected v2/v3/v4 repository artifacts
and the V5 immutable 500k KSPL baseline against docs/v5/FORENSIC-AUDIT.json.
"""
import hashlib, json, os, sys

audit = json.load(open("docs/v5/FORENSIC-AUDIT.json"))
failures = []
checked = 0
for item in audit["local_artifacts"]:
    if not item.get("immutable_protected"):
        continue
    fp = item["path"]
    if not os.path.exists(fp):
        failures.append(f"MISSING: {fp}")
        continue
    sz = os.path.getsize(fp)
    h = hashlib.sha256()
    with open(fp, "rb") as f:
        for ch in iter(lambda: f.read(1 << 20), b""):
            h.update(ch)
    sha = h.hexdigest()
    checked += 1
    if sz != item["bytes"] or sha != item["sha256"]:
        failures.append(f"CHANGED: {fp} bytes {sz}!={item['bytes']} sha {sha}!={item['sha256']}")

print(f"Immutability check: {checked} protected files verified, {len(failures)} failures")
for f in failures:
    print(" ", f)
sys.exit(1 if failures else 0)
