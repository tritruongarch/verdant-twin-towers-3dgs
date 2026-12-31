/**
 * Immutable KSPL v1 Loader + Optional Phase 2 Registered Refinement Patch Applier
 *
 * Reads `v4-baseline-500k.kspl` (10,000,064 B, 500,000 splats) WITHOUT modifying it.
 * Optional patch binary `V5RP` replaces ONLY splats whose indices fall strictly inside
 * registered diagrid/glass edit volumes (leaving every exterior splat bit-identical).
 */

import { V5_META } from './config-v5.js';

export async function fetchWithProgress(url, onProgress) {
  const res = await fetch(url, { cache: 'default' });
  if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
  const total = parseInt(res.headers.get('content-length') || '0', 10) || 0;
  if (!res.body || typeof res.body.getReader !== 'function') {
    const buf = await res.arrayBuffer();
    if (onProgress) onProgress({ loaded: buf.byteLength, total: buf.byteLength, pct: 100 });
    return buf;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    if (onProgress) {
      const denom = total || V5_META.expectedBaselineBytes;
      onProgress({ loaded, total: denom, pct: Math.min(100, (loaded / denom) * 100) });
    }
  }
  const out = new Uint8Array(loaded);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out.buffer;
}

export function parseKspl(buffer, splatScale = V5_META.splatScale) {
  const bytes = new Uint8Array(buffer);
  const dv = new DataView(buffer);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== 'KSPL') throw new Error(`Invalid KSPL magic: ${magic}`);
  const ver = dv.getUint32(4, true);
  const count = dv.getUint32(8, true);
  const stride = dv.getUint32(12, true);
  const logK = dv.getFloat32(16, true);
  const logPosMax = dv.getFloat32(20, true);
  const minLS = dv.getFloat32(24, true);
  const maxLS = dv.getFloat32(28, true);

  const texWidth = 1024;
  const texHeight = Math.ceil(count / texWidth);
  const texCount = texWidth * texHeight;

  const posArr = new Float32Array(texCount * 4);
  const sclArr = new Float32Array(texCount * 4);
  const quatArr = new Uint8Array(texCount * 4);
  const colArr = new Uint8Array(texCount * 4);
  const sortPositions = new Float32Array(count * 3);

  const inv65535 = 1.0 / 65535.0;
  const lsRange = maxLS - minLS;
  const decLogPos = (u16) => {
    const s = ((u16 * inv65535) - 0.5) * 2.0 * logPosMax;
    return (s < 0 ? -1.0 : 1.0) * Math.expm1(Math.abs(s)) * logK * splatScale;
  };

  for (let i = 0; i < count; i++) {
    const o = 64 + i * stride;
    const px = decLogPos(dv.getUint16(o, true));
    const py = decLogPos(dv.getUint16(o + 2, true));
    const pz = decLogPos(dv.getUint16(o + 4, true));
    const sx = Math.exp(minLS + dv.getUint16(o + 6, true) * inv65535 * lsRange) * splatScale;
    const sy = Math.exp(minLS + dv.getUint16(o + 8, true) * inv65535 * lsRange) * splatScale;
    const sz = Math.exp(minLS + dv.getUint16(o + 10, true) * inv65535 * lsRange) * splatScale;

    const i4 = i * 4;
    const i3 = i * 3;
    posArr[i4] = px; posArr[i4 + 1] = py; posArr[i4 + 2] = pz; posArr[i4 + 3] = 1.0;
    sclArr[i4] = Math.max(0.05, Math.min(48.0, sx));
    sclArr[i4 + 1] = Math.max(0.05, Math.min(48.0, sy));
    sclArr[i4 + 2] = Math.max(0.05, Math.min(48.0, sz));
    sclArr[i4 + 3] = 1.0;

    quatArr[i4] = bytes[o + 12];
    quatArr[i4 + 1] = bytes[o + 13];
    quatArr[i4 + 2] = bytes[o + 14];
    quatArr[i4 + 3] = bytes[o + 15];

    colArr[i4] = bytes[o + 16];
    colArr[i4 + 1] = bytes[o + 17];
    colArr[i4 + 2] = bytes[o + 18];
    colArr[i4 + 3] = bytes[o + 19];

    sortPositions[i3] = px;
    sortPositions[i3 + 1] = py;
    sortPositions[i3 + 2] = pz;
  }

  return {
    magic,
    version: ver,
    count,
    stride,
    byteLength: buffer.byteLength,
    texWidth,
    texHeight,
    posArr,
    sclArr,
    quatArr,
    colArr,
    sortPositions,
    patchedCount: 0,
    patchApplied: false
  };
}

/**
 * Applies binary V5RP (V5 Refinement Patch) strictly to listed splat indices.
 * Format:
 *   Header (16 bytes): magic "V5RP" | uint32 version | uint32 count | uint32 flags
 *   Per record (36 bytes):
 *     uint32 splatIndex
 *     float32 px, py, pz
 *     float32 sx, sy, sz
 *     uint8 q0, q1, q2, q3
 *     uint8 r, g, b, a
 */
export function applyRefinementPatch(parsed, patchBuffer) {
  const dv = new DataView(patchBuffer);
  const bytes = new Uint8Array(patchBuffer);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== 'V5RP') throw new Error(`Invalid V5RP patch magic: ${magic}`);
  const ver = dv.getUint32(4, true);
  const n = dv.getUint32(8, true);
  if (ver !== 1) throw new Error(`Unsupported V5RP version: ${ver}`);

  const recordSize = 36;
  const maxRecords = Math.floor((patchBuffer.byteLength - 16) / recordSize);
  const count = Math.min(n, maxRecords);

  let applied = 0;
  for (let k = 0; k < count; k++) {
    const o = 16 + k * recordSize;
    const idx = dv.getUint32(o, true);
    if (idx >= parsed.count) continue;
    const i4 = idx * 4;
    const i3 = idx * 3;
    const px = dv.getFloat32(o + 4, true);
    const py = dv.getFloat32(o + 8, true);
    const pz = dv.getFloat32(o + 12, true);
    const sx = dv.getFloat32(o + 16, true);
    const sy = dv.getFloat32(o + 20, true);
    const sz = dv.getFloat32(o + 24, true);

    parsed.posArr[i4] = px;
    parsed.posArr[i4 + 1] = py;
    parsed.posArr[i4 + 2] = pz;
    parsed.sortPositions[i3] = px;
    parsed.sortPositions[i3 + 1] = py;
    parsed.sortPositions[i3 + 2] = pz;

    parsed.sclArr[i4] = sx;
    parsed.sclArr[i4 + 1] = sy;
    parsed.sclArr[i4 + 2] = sz;

    parsed.quatArr[i4] = bytes[o + 28];
    parsed.quatArr[i4 + 1] = bytes[o + 29];
    parsed.quatArr[i4 + 2] = bytes[o + 30];
    parsed.quatArr[i4 + 3] = bytes[o + 31];

    parsed.colArr[i4] = bytes[o + 32];
    parsed.colArr[i4 + 1] = bytes[o + 33];
    parsed.colArr[i4 + 2] = bytes[o + 34];
    parsed.colArr[i4 + 3] = bytes[o + 35];
    applied++;
  }
  parsed.patchedCount = applied;
  parsed.patchApplied = applied > 0;
  return applied;
}
