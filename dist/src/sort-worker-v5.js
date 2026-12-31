/**
 * Dedicated Web Worker: 16-bit 2-pass LSD Counting/Radix Depth Sort (back-to-front)
 * Supports deterministic subsampling ratio (100% / 60% / 30%) for Adaptive Quality Tiers.
 */

let positions = null;
let totalCount = 0;
let depths = null;
let keys = null;
let ids = null;
let tmpKeys = null;
let tmpIds = null;
const counts = new Uint32Array(256);

function ensureBuffers(activeCount) {
  if (!depths || depths.length < activeCount) {
    depths = new Float32Array(activeCount);
    keys = new Uint16Array(activeCount);
    ids = new Uint32Array(activeCount);
    tmpKeys = new Uint16Array(activeCount);
    tmpIds = new Uint32Array(activeCount);
  }
}

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') {
    positions = m.positions;
    totalCount = m.count;
    ensureBuffers(totalCount);
    self.postMessage({ type: 'ready', count: totalCount });
    return;
  }
  if (m.type === 'sort' && positions && totalCount > 0) {
    const t0 = performance.now();
    const ratio = Math.max(0.1, Math.min(1.0, m.ratio || 1.0));
    const activeCount = ratio >= 0.999 ? totalCount : Math.max(1, Math.round(totalCount * ratio));
    ensureBuffers(activeCount);

    const ex = m.ex, ey = m.ey, ez = m.ez;
    const fx = m.fx, fy = m.fy, fz = m.fz;

    let minD = 1e30;
    let maxD = -1e30;

    if (activeCount === totalCount) {
      for (let i = 0; i < totalCount; i++) {
        const i3 = i * 3;
        const d = (positions[i3] - ex) * fx + (positions[i3 + 1] - ey) * fy + (positions[i3 + 2] - ez) * fz;
        depths[i] = d;
        if (d < minD) minD = d;
        if (d > maxD) maxD = d;
        ids[i] = i;
      }
    } else {
      // Uniform golden-step sample preserves full sky + city + building coverage evenly
      const step = totalCount / activeCount;
      for (let k = 0; k < activeCount; k++) {
        const i = Math.min(totalCount - 1, Math.floor(k * step));
        const i3 = i * 3;
        const d = (positions[i3] - ex) * fx + (positions[i3 + 1] - ey) * fy + (positions[i3 + 2] - ez) * fz;
        depths[k] = d;
        if (d < minD) minD = d;
        if (d > maxD) maxD = d;
        ids[k] = i;
      }
    }

    const range = maxD - minD;
    const scale = range > 1e-6 ? 65535.0 / range : 0.0;
    // Back-to-front: largest depth first (key 0), smallest depth last (key 65535)
    for (let k = 0; k < activeCount; k++) {
      let q = ((maxD - depths[k]) * scale) | 0;
      if (q < 0) q = 0; else if (q > 65535) q = 65535;
      keys[k] = q;
    }

    // Pass 1 (low byte)
    counts.fill(0);
    for (let k = 0; k < activeCount; k++) counts[keys[k] & 255]++;
    let sum = 0;
    for (let b = 0; b < 256; b++) { const c = counts[b]; counts[b] = sum; sum += c; }
    for (let k = 0; k < activeCount; k++) {
      const key = keys[k];
      const dst = counts[key & 255]++;
      tmpKeys[dst] = key;
      tmpIds[dst] = ids[k];
    }

    // Pass 2 (high byte)
    counts.fill(0);
    for (let k = 0; k < activeCount; k++) counts[tmpKeys[k] >>> 8]++;
    sum = 0;
    for (let b = 0; b < 256; b++) { const c = counts[b]; counts[b] = sum; sum += c; }
    const out = new Uint32Array(activeCount);
    for (let k = 0; k < activeCount; k++) {
      const dst = counts[tmpKeys[k] >>> 8]++;
      out[dst] = tmpIds[k];
    }

    self.postMessage(
      { type: 'sorted', jobId: m.jobId, activeCount, ratio, sortMs: performance.now() - t0, sorted: out },
      [out.buffer]
    );
  }
};
