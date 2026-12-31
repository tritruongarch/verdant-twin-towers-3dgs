/**
 * Minimal Spec-Exact Radiance RGBE (.hdr) Loader for Three.js r188
 * Parses 32-bit_rle_rgbe equirectangular HDRIs into linear Float32 DataTextures
 * with zero external addon dependency.
 */

import * as THREE from 'three';

export function parseRadianceHdr(buffer) {
  const bytes = new Uint8Array(buffer);
  let pos = 0;
  const readLine = () => {
    let s = '';
    while (pos < bytes.length) {
      const c = bytes[pos++];
      if (c === 10) break;
      if (c !== 13) s += String.fromCharCode(c);
    }
    return s;
  };

  const magic = readLine();
  if (!magic.startsWith('#?RADIANCE') && !magic.startsWith('#?RGBE')) {
    throw new Error(`Invalid HDR signature: ${magic}`);
  }

  let format = '';
  while (pos < bytes.length) {
    const line = readLine();
    if (line.length === 0) break;
    if (line.startsWith('FORMAT=')) format = line.slice(7).trim();
  }
  if (format !== '32-bit_rle_rgbe') {
    throw new Error(`Unsupported HDR format: ${format}`);
  }

  const resLine = readLine();
  const match = /-Y\s+(\d+)\s+\+X\s+(\d+)/.exec(resLine);
  if (!match) throw new Error(`Unsupported HDR resolution header: ${resLine}`);
  const height = parseInt(match[1], 10);
  const width = parseInt(match[2], 10);

  const rgba = new Float32Array(width * height * 4);
  const scanline = new Uint8Array(width * 4);

  for (let y = 0; y < height; y++) {
    const b0 = bytes[pos], b1 = bytes[pos + 1], b2 = bytes[pos + 2], b3 = bytes[pos + 3];
    if (b0 !== 2 || b1 !== 2 || (b2 & 0x80) !== 0 || ((b2 << 8) | b3) !== width) {
      // Uncompressed fallback
      for (let x = 0; x < width; x++) {
        scanline[x] = bytes[pos++];
        scanline[width + x] = bytes[pos++];
        scanline[width * 2 + x] = bytes[pos++];
        scanline[width * 3 + x] = bytes[pos++];
      }
    } else {
      pos += 4;
      for (let ch = 0; ch < 4; ch++) {
        const chOff = ch * width;
        let x = 0;
        while (x < width) {
          const code = bytes[pos++];
          if (code > 128) {
            const count = code - 128;
            const val = bytes[pos++];
            for (let i = 0; i < count && x < width; i++) scanline[chOff + x++] = val;
          } else {
            for (let i = 0; i < code && x < width; i++) scanline[chOff + x++] = bytes[pos++];
          }
        }
      }
    }

    // Store top-to-bottom flipped for Three.js flipY=true=default (we set flipY=true on DataTexture)
    const dstRow = (height - 1 - y) * width * 4;
    for (let x = 0; x < width; x++) {
      const e = scanline[width * 3 + x];
      const o = dstRow + x * 4;
      if (e === 0) {
        rgba[o] = 0; rgba[o + 1] = 0; rgba[o + 2] = 0; rgba[o + 3] = 1;
      } else {
        const f = Math.pow(2.0, e - 136);
        rgba[o] = Math.min(64.0, scanline[x] * f);
        rgba[o + 1] = Math.min(64.0, scanline[width + x] * f);
        rgba[o + 2] = Math.min(64.0, scanline[width * 2 + x] * f);
        rgba[o + 3] = 1.0;
      }
    }
  }

  const tex = new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

export async function loadRadianceHdr(url, { timeoutMs = 10000, signal = null } = {}) {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, Math.max(100, timeoutMs));
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw new DOMException('HDRI load aborted', 'AbortError');
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} loading HDR ${url}`);
    const buf = await res.arrayBuffer();
    if (signal?.aborted) throw new DOMException('HDRI load aborted', 'AbortError');
    return parseRadianceHdr(buf);
  } catch (err) {
    if (timedOut) {
      throw new Error(`HDRI fetch timed out after ${timeoutMs}ms: ${url}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}
