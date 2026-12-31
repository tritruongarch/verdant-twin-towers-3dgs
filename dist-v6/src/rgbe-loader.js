/**
 * Minimal Spec-Exact Radiance RGBE (.hdr) Loader for Three.js r188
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
    if (!line.length) break;
    if (line.startsWith('FORMAT=')) format = line.slice(7).trim();
  }
  if (format !== '32-bit_rle_rgbe') throw new Error(`Unsupported HDR format: ${format}`);
  const m = /-Y\s+(\d+)\s+\+X\s+(\d+)/.exec(readLine());
  if (!m) throw new Error('Invalid HDR resolution line');
  const height = parseInt(m[1], 10);
  const width = parseInt(m[2], 10);

  const rgba = new Float32Array(width * height * 4);
  const scan = new Uint8Array(width * 4);

  for (let y = 0; y < height; y++) {
    const b0 = bytes[pos], b1 = bytes[pos + 1], b2 = bytes[pos + 2], b3 = bytes[pos + 3];
    if (b0 !== 2 || b1 !== 2 || (b2 & 0x80) !== 0 || ((b2 << 8) | b3) !== width) {
      for (let x = 0; x < width; x++) {
        scan[x] = bytes[pos++];
        scan[width + x] = bytes[pos++];
        scan[width * 2 + x] = bytes[pos++];
        scan[width * 3 + x] = bytes[pos++];
      }
    } else {
      pos += 4;
      for (let ch = 0; ch < 4; ch++) {
        const off = ch * width;
        let x = 0;
        while (x < width) {
          const code = bytes[pos++];
          if (code > 128) {
            const cnt = code - 128, val = bytes[pos++];
            for (let i = 0; i < cnt && x < width; i++) scan[off + x++] = val;
          } else {
            for (let i = 0; i < code && x < width; i++) scan[off + x++] = bytes[pos++];
          }
        }
      }
    }
    const row = (height - 1 - y) * width * 4;
    for (let x = 0; x < width; x++) {
      const e = scan[width * 3 + x];
      const o = row + x * 4;
      if (e === 0) { rgba[o] = 0; rgba[o + 1] = 0; rgba[o + 2] = 0; rgba[o + 3] = 1; }
      else {
        const f = Math.pow(2.0, e - 136);
        rgba[o] = Math.min(48.0, scan[x] * f);
        rgba[o + 1] = Math.min(48.0, scan[width + x] * f);
        rgba[o + 2] = Math.min(48.0, scan[width * 2 + x] * f);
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

export async function loadRadianceHdr(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} loading HDR ${url}`);
  return parseRadianceHdr(await res.arrayBuffer());
}
