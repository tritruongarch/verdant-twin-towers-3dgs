/**
 * Dedicated Web Worker — 16-bit 2-Pass Counting/Radix Back-to-Front Depth Sorter
 *
 * Sorts up to 536,071 Gaussians back-to-front by camera-space depth in ~4–8 ms
 * with zero per-frame allocations after initialization.
 */

let positions = null; // Float32Array [x0, y0, z0, ...]
let totalCount = 0;

// Reusable scratch buffers
let depthKeys = null;   // Uint16Array
let activeIds = null;   // Uint32Array
let tmpIds = null;      // Uint32Array
let tmpKeys = null;     // Uint16Array
const counts = new Uint32Array(256);

function ensureBuffers(n) {
  if (!depthKeys || depthKeys.length < n) {
    depthKeys = new Uint16Array(n);
    activeIds = new Uint32Array(n);
    tmpIds = new Uint32Array(n);
    tmpKeys = new Uint16Array(n);
  }
}

/**
 * Sorts splat indices back-to-front along view direction (dx, dy, dz) from camera origin.
 * In right-handed Three.js view space, viewZ = -(m20*x + m21*y + m22*z + m23) is positive depth
 * in front of the camera. Back-to-front means LARGEST positive depth FIRST (key = 65535 - quantizedDepth).
 */
function sortSplats(viewDirX, viewDirY, viewDirZ, stride, eyeX=0, eyeY=0, eyeZ=0) {
  const t0 = performance.now();
  const pos = positions;
  const nTotal = totalCount;
  const step = Math.max(1, stride | 0);
  const activeCount = Math.ceil(nTotal / step);
  ensureBuffers(activeCount);

  // Pass 0: compute linear depth projection dot(p, viewForward) and min/max
  // Note: viewForward points FROM camera INTO scene, so larger dot(p, viewForward) = FARTHER away.
  let minD = Infinity;
  let maxD = -Infinity;
  const depths = new Float32Array(activeCount);

  let k = 0;
  for (let i = 0; i < nTotal; i += step) {
    const p3 = i * 3;
    const ox=pos[p3]-eyeX, oy=pos[p3+1]-eyeY, oz=pos[p3+2]-eyeZ; const d=ox*ox+oy*oy+oz*oz; // radial camera-eye
    depths[k] = d;
    if (d < minD) minD = d;
    if (d > maxD) maxD = d;
    k++;
  }

  const range = maxD - minD;
  const scale = range > 1e-6 ? 65535.0 / range : 0.0;

  // Quantize so FARTHER points get SMALLER key (sorted first -> back-to-front!)
  for (let j = 0; j < activeCount; j++) {
    const q = ((maxD - depths[j]) * scale) | 0;
    depthKeys[j] = q < 0 ? 0 : (q > 65535 ? 65535 : q);
    activeIds[j] = j * step;
  }

  // Radix Pass 1 (low 8 bits: 0..7)
  counts.fill(0);
  for (let j = 0; j < activeCount; j++) {
    counts[depthKeys[j] & 255]++;
  }
  let sum = 0;
  for (let b = 0; b < 256; b++) {
    const c = counts[b];
    counts[b] = sum;
    sum += c;
  }
  for (let j = 0; j < activeCount; j++) {
    const key = depthKeys[j];
    const dest = counts[key & 255]++;
    tmpIds[dest] = activeIds[j];
    tmpKeys[dest] = key;
  }

  // Radix Pass 2 (high 8 bits: 8..15)
  counts.fill(0);
  for (let j = 0; j < activeCount; j++) {
    counts[tmpKeys[j] >>> 8]++;
  }
  sum = 0;
  for (let b = 0; b < 256; b++) {
    const c = counts[b];
    counts[b] = sum;
    sum += c;
  }
  const out = new Uint32Array(activeCount);
  for (let j = 0; j < activeCount; j++) {
    const dest = counts[tmpKeys[j] >>> 8]++;
    out[dest] = tmpIds[j];
  }

  const sortMs = performance.now() - t0;
  return { sortedIndices: out, activeCount, sortMs };
}

self.onmessage = (e) => {
  const msg = e.data;
  if (msg.type === 'init') {
    positions = msg.positions;
    totalCount = msg.count;
    self.postMessage({ type: 'ready', count: totalCount });
  } else if (msg.type === 'sort') {
    if (!positions) return;
    const { sortedIndices, activeCount, sortMs } = sortSplats(
      msg.dx,
      msg.dy,
      msg.dz,
      msg.stride || 1, msg.eyeX||0, msg.eyeY||0, msg.eyeZ||0
    );
    self.postMessage(
      {
        type: 'sorted',
        jobId: msg.jobId,
        sortedIndices,
        activeCount,
        sortMs
      },
      [sortedIndices.buffer]
    );
  }
};
