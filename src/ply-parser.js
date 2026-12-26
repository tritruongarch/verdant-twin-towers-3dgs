/**
 * Streaming Binary Little-Endian 3DGS PLY Parser & Covariance Builder
 *
 * Parses the exact 536,071-Gaussian PLY at stride=1 (100% density) with zero lossy quantization.
 * Converts from left-handed PLY coordinates (+X right, +Y up, +Z forward)
 * to standard right-handed Three.js Y-up (+X right, +Y up, -Z forward) via Z reflection M_z = diag(1, 1, -1):
 *   p' = (x, y, -(z - originZShift))
 *   Sigma'_3D = M_z * (R(q) * diag(s^2) * R(q)^T) * M_z
 *             -> negates only off-diagonal (c02, c12) terms; preserves exact ellipsoid geometry.
 */

const SH_C0 = 0.28209479177387814;

/**
 * Fetches PLY binary with streaming byte-level progress reporting.
 * @param {string} url
 * @param {(info: {loaded: number, total: number, pct: number}) => void} onProgress
 * @returns {Promise<ArrayBuffer>}
 */
export async function fetchPlyWithProgress(url, onProgress) {
  const response = await fetch(url, { cache: 'default' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText} while loading ${url}`);
  }

  const contentLengthHeader = response.headers.get('content-length');
  const total = contentLengthHeader ? parseInt(contentLengthHeader, 10) : 0;

  if (!response.body || typeof response.body.getReader !== 'function') {
    const buf = await response.arrayBuffer();
    if (onProgress) onProgress({ loaded: buf.byteLength, total: buf.byteLength, pct: 100 });
    return buf;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    if (onProgress) {
      const pct = total > 0 ? Math.min(100, (loaded / total) * 100) : 0;
      onProgress({ loaded, total: total || loaded, pct });
    }
  }

  const out = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  if (onProgress) onProgress({ loaded, total: loaded, pct: 100 });
  return out.buffer;
}

/**
 * Parses binary_little_endian 3DGS PLY header and builds GPU-ready Float32 texture buffers.
 * @param {ArrayBuffer} buffer
 * @param {number} originZShift
 * @returns {object} Parsed scene data with full-precision textures & provenance metadata
 */
export function parseGaussianPly(buffer, originZShift = 1.88) {
  const bytes = new Uint8Array(buffer);
  const maxHeaderScan = Math.min(bytes.length, 65536);
  const headerSlice = new TextDecoder('ascii').decode(bytes.subarray(0, maxHeaderScan));
  const endMarker = 'end_header';
  const endIdx = headerSlice.indexOf(endMarker);
  if (endIdx < 0) {
    throw new Error('Invalid PLY: missing end_header marker.');
  }

  // Advance past end_header and trailing \r?\n
  let headerEndByte = endIdx + endMarker.length;
  if (bytes[headerEndByte] === 13) headerEndByte++; // \r
  if (bytes[headerEndByte] === 10) headerEndByte++; // \n

  const headerLines = headerSlice.slice(0, endIdx).split(/\r?\n/);
  let format = '';
  let vertexCount = 0;
  const comments = [];
  const props = [];
  let inVertexElement = false;

  for (const rawLine of headerLines) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === 'format') {
      format = parts[1];
    } else if (parts[0] === 'comment') {
      comments.push(line.slice(8));
    } else if (parts[0] === 'element') {
      inVertexElement = parts[1] === 'vertex';
      if (inVertexElement) vertexCount = parseInt(parts[2], 10);
    } else if (parts[0] === 'property' && inVertexElement) {
      props.push({ type: parts[1], name: parts[2] });
    }
  }

  if (format !== 'binary_little_endian') {
    throw new Error(`Unsupported PLY format "${format}" (expected binary_little_endian).`);
  }
  if (!vertexCount || vertexCount <= 0) {
    throw new Error('Invalid PLY: vertex count is zero.');
  }

  const typeSizes = { float: 4, double: 8, uchar: 1, int: 4, uint: 4, short: 2, ushort: 2 };
  const offsets = {};
  let strideBytes = 0;
  for (const p of props) {
    const sz = typeSizes[p.type];
    if (!sz) throw new Error(`Unsupported PLY property type: ${p.type}`);
    offsets[p.name] = { byteOffset: strideBytes, type: p.type };
    strideBytes += sz;
  }

  const required = [
    'x', 'y', 'z',
    'f_dc_0', 'f_dc_1', 'f_dc_2',
    'opacity',
    'scale_0', 'scale_1', 'scale_2',
    'rot_0', 'rot_1', 'rot_2', 'rot_3'
  ];
  for (const req of required) {
    if (!offsets[req]) {
      throw new Error(`PLY missing required 3DGS property "${req}".`);
    }
  }

  const expectedPayload = vertexCount * strideBytes;
  const availablePayload = buffer.byteLength - headerEndByte;
  if (availablePayload < expectedPayload) {
    throw new Error(`Truncated PLY payload: expected ${expectedPayload} bytes, got ${availablePayload}.`);
  }

  // Fast path: all properties are float32 and headerEndByte is 4-byte aligned (564 % 4 === 0)
  const allFloat = props.every((p) => p.type === 'float');
  const floatsPerVertex = strideBytes / 4;
  const useFloatView = allFloat && (headerEndByte % 4 === 0);
  const f32 = useFloatView ? new Float32Array(buffer, headerEndByte, vertexCount * floatsPerVertex) : null;
  const dv = useFloatView ? null : new DataView(buffer, headerEndByte);

  const iX = offsets.x.byteOffset / 4;
  const iY = offsets.y.byteOffset / 4;
  const iZ = offsets.z.byteOffset / 4;
  const iR = offsets.f_dc_0.byteOffset / 4;
  const iG = offsets.f_dc_1.byteOffset / 4;
  const iB = offsets.f_dc_2.byteOffset / 4;
  const iOp = offsets.opacity.byteOffset / 4;
  const iS0 = offsets.scale_0.byteOffset / 4;
  const iS1 = offsets.scale_1.byteOffset / 4;
  const iS2 = offsets.scale_2.byteOffset / 4;
  const iQ0 = offsets.rot_0.byteOffset / 4;
  const iQ1 = offsets.rot_1.byteOffset / 4;
  const iQ2 = offsets.rot_2.byteOffset / 4;
  const iQ3 = offsets.rot_3.byteOffset / 4;

  // Texture dimensions: 1024 wide fits every WebGL2 GPU (min spec >= 4096)
  const texWidth = 1024;
  const texHeight = Math.ceil(vertexCount / texWidth);
  const texPixels = texWidth * texHeight;

  // Full Float32 GPU textures (zero quantization / zero lossy compression):
  //   posTex   RGBA32F: (x', y', z', alpha)
  //   covATex  RGBA32F: (c00, c01, c02', c11)
  //   covBTex  RGBA32F: (c12', c22, 0, 0)
  //   colorTex RGBA32F: (r, g, b, alpha)
  const posTexData = new Float32Array(texPixels * 4);
  const covATexData = new Float32Array(texPixels * 4);
  const covBTexData = new Float32Array(texPixels * 4);
  const colorTexData = new Float32Array(texPixels * 4);

  // Compact positions array (x, y, z) passed to the depth-sorting Web Worker
  const sortPositions = new Float32Array(vertexCount * 3);

  for (let i = 0; i < vertexCount; i++) {
    let x, y, z, dc0, dc1, dc2, opLogit, ls0, ls1, ls2, qw, qx, qy, qz;
    if (useFloatView) {
      const b = i * floatsPerVertex;
      x = f32[b + iX];
      y = f32[b + iY];
      z = f32[b + iZ];
      dc0 = f32[b + iR];
      dc1 = f32[b + iG];
      dc2 = f32[b + iB];
      opLogit = f32[b + iOp];
      ls0 = f32[b + iS0];
      ls1 = f32[b + iS1];
      ls2 = f32[b + iS2];
      qw = f32[b + iQ0];
      qx = f32[b + iQ1];
      qy = f32[b + iQ2];
      qz = f32[b + iQ3];
    } else {
      const b = i * strideBytes;
      x = dv.getFloat32(b + offsets.x.byteOffset, true);
      y = dv.getFloat32(b + offsets.y.byteOffset, true);
      z = dv.getFloat32(b + offsets.z.byteOffset, true);
      dc0 = dv.getFloat32(b + offsets.f_dc_0.byteOffset, true);
      dc1 = dv.getFloat32(b + offsets.f_dc_1.byteOffset, true);
      dc2 = dv.getFloat32(b + offsets.f_dc_2.byteOffset, true);
      opLogit = dv.getFloat32(b + offsets.opacity.byteOffset, true);
      ls0 = dv.getFloat32(b + offsets.scale_0.byteOffset, true);
      ls1 = dv.getFloat32(b + offsets.scale_1.byteOffset, true);
      ls2 = dv.getFloat32(b + offsets.scale_2.byteOffset, true);
      qw = dv.getFloat32(b + offsets.rot_0.byteOffset, true);
      qx = dv.getFloat32(b + offsets.rot_1.byteOffset, true);
      qy = dv.getFloat32(b + offsets.rot_2.byteOffset, true);
      qz = dv.getFloat32(b + offsets.rot_3.byteOffset, true);
    }

    // Left-handed PLY (+X right, +Y up, +Z away) -> Right-handed Three.js (+X right, +Y up, -Z forward)
    const px = x;
    const py = y;
    const pz = -(z - originZShift);

    const p3 = i * 3;
    sortPositions[p3] = px;
    sortPositions[p3 + 1] = py;
    sortPositions[p3 + 2] = pz;

    // Normalize quaternion (rot_0..3 = w, x, y, z)
    const qInv = 1.0 / (Math.hypot(qw, qx, qy, qz) || 1.0);
    const w = qw * qInv;
    const rx = qx * qInv;
    const ry = qy * qInv;
    const rz = qz * qInv;

    const sx = Math.exp(ls0);
    const sy = Math.exp(ls1);
    const sz = Math.exp(ls2);

    // Rotation matrix R(q) * diag(sx, sy, sz)
    const r00 = (1.0 - 2.0 * (ry * ry + rz * rz)) * sx;
    const r01 = (2.0 * (rx * ry - w * rz)) * sy;
    const r02 = (2.0 * (rx * rz + w * ry)) * sz;

    const r10 = (2.0 * (rx * ry + w * rz)) * sx;
    const r11 = (1.0 - 2.0 * (rx * rx + rz * rz)) * sy;
    const r12 = (2.0 * (ry * rz - w * rx)) * sz;

    const r20 = (2.0 * (rx * rz - w * ry)) * sx;
    const r21 = (2.0 * (ry * rz + w * rx)) * sy;
    const r22 = (1.0 - 2.0 * (rx * rx + ry * ry)) * sz;

    // Sigma_3D = M * M^T, then reflect Z via M_z = diag(1, 1, -1):
    // c02' = -c02, c12' = -c12; diagonal & c01 unchanged.
    const c00 = r00 * r00 + r01 * r01 + r02 * r02;
    const c01 = r00 * r10 + r01 * r11 + r02 * r12;
    const c02 = -(r00 * r20 + r01 * r21 + r02 * r22);
    const c11 = r10 * r10 + r11 * r11 + r12 * r12;
    const c12 = -(r10 * r20 + r11 * r21 + r12 * r22);
    const c22 = r20 * r20 + r21 * r21 + r22 * r22;

    // SH DC -> display sRGB [0, 1]
    const r = Math.min(1.0, Math.max(0.0, 0.5 + SH_C0 * dc0));
    const g = Math.min(1.0, Math.max(0.0, 0.5 + SH_C0 * dc1));
    const bCol = Math.min(1.0, Math.max(0.0, 0.5 + SH_C0 * dc2));
    const alpha = 1.0 / (1.0 + Math.exp(-opLogit));

    const p4 = i * 4;
    posTexData[p4] = px;
    posTexData[p4 + 1] = py;
    posTexData[p4 + 2] = pz;
    posTexData[p4 + 3] = alpha;

    covATexData[p4] = c00;
    covATexData[p4 + 1] = c01;
    covATexData[p4 + 2] = c02;
    covATexData[p4 + 3] = c11;

    covBTexData[p4] = c12;
    covBTexData[p4 + 1] = c22;
    covBTexData[p4 + 2] = 0.0;
    covBTexData[p4 + 3] = 0.0;

    colorTexData[p4] = r;
    colorTexData[p4 + 1] = g;
    colorTexData[p4 + 2] = bCol;
    colorTexData[p4 + 3] = alpha;
  }

  // Detect provenance metadata from PLY comments
  const commentText = comments.join(' | ');
  let detectedProvenance = 'synthetic-volumetric';
  if (/mip[-_ ]?splat/i.test(commentText)) {
    detectedProvenance = 'mip-splatting';
  } else if (/gsplat.*mcmc|mcmc.*gsplat/i.test(commentText)) {
    detectedProvenance = 'gsplat-mcmc';
  }

  return {
    vertexCount,
    byteLength: buffer.byteLength,
    headerBytes: headerEndByte,
    comments,
    commentText,
    detectedProvenance,
    texWidth,
    texHeight,
    posTexData,
    covATexData,
    covBTexData,
    colorTexData,
    sortPositions
  };
}
