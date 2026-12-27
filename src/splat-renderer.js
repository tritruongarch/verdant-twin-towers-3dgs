/**
 * Native Three.js r188 WebGL2 EWA 3D Gaussian Splatting Renderer
 *
 * Uses THREE.InstancedBufferGeometry + THREE.ShaderMaterial (GLSL3) + RGBA32F DataTextures.
 * Implements exact perspective Jacobian projection of 3D Gaussian covariances,
 * configurable EWA low-pass filterSize & Mip-Splatting antialiasing alpha compensation,
 * premultiplied back-to-front alpha compositing, and asynchronous Web Worker radix sorting
 * with optional synchronous deterministic sort for frame-exact camera captures.
 */

import * as THREE from 'three';

const VERTEX_SHADER = /* glsl */ `
precision highp float;
precision highp int;

in float aSplatIndex;

uniform sampler2D uPosTex;
uniform sampler2D uCovATex;
uniform sampler2D uCovBTex;
uniform sampler2D uColorTex;

uniform vec2 uViewport;
uniform float uFilterSize;
uniform float uAntialiased;
uniform float uNear;
uniform float uMaxSceneRadius;
uniform vec2 uEnvFeather;
uniform float uEnvMode;

out vec2 vLocal;
out vec4 vColor;

void main() {
  vec2 quadPos = position.xy;
  int idx = int(aSplatIndex + 0.5);
  ivec2 uv = ivec2(idx & 1023, idx >> 10);

  vec4 posAlpha = texelFetch(uPosTex, uv, 0);
  vec3 worldPos = posAlpha.xyz;
  float sceneRadius = length(worldPos);
  if (uEnvMode > 0.5 && sceneRadius > uMaxSceneRadius) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0); vColor = vec4(0.0); vLocal = vec2(0.0); return;
  }

  vec4 viewPos4 = modelViewMatrix * vec4(worldPos, 1.0);
  // In Three.js right-handed view space, objects in front of camera have viewPos4.z < 0
  float depth = -viewPos4.z;
  if (depth <= uNear) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    vColor = vec4(0.0);
    vLocal = vec2(0.0);
    return;
  }

  vec4 clipPos = projectionMatrix * viewPos4;
  float invW = 1.0 / clipPos.w;
  vec3 ndc = clipPos.xyz * invW;

  // Generous frustum guard so large sky-dome splats remain seamless at screen borders
  if (abs(ndc.x) > 1.8 || abs(ndc.y) > 1.8 || ndc.z < -1.2 || ndc.z > 1.2) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    vColor = vec4(0.0);
    vLocal = vec2(0.0);
    return;
  }

  vec4 covA = texelFetch(uCovATex, uv, 0);
  vec4 covB = texelFetch(uCovBTex, uv, 0);
  vec4 col = texelFetch(uColorTex, uv, 0);

  // Symmetric 3D covariance in world space
  mat3 Vrk = mat3(
    covA.x, covA.y, covA.z,
    covA.y, covA.w, covB.x,
    covA.z, covB.x, covB.y
  );

  // Focal lengths in framebuffer pixels from Three.js PerspectiveCamera projection matrix
  float fx = projectionMatrix[0][0] * uViewport.x * 0.5;
  float fy = projectionMatrix[1][1] * uViewport.y * 0.5;

  // Frustum clamp on view-space ratios to prevent extreme Jacobian distortion at grazing angles
  float limX = 1.3 * (uViewport.x * 0.5 / fx);
  float limY = 1.3 * (uViewport.y * 0.5 / fy);
  float tx = clamp(viewPos4.x / depth, -limX, limX) * depth;
  float ty = clamp(viewPos4.y / depth, -limY, limY) * depth;

  // Perspective Jacobian J for (u, v) = (fx * tx / depth, fy * ty / depth) with depth = -tz
  // du/dtx = fx/d, du/dtz = +fx*tx/d^2; dv/dty = fy/d, dv/dtz = +fy*ty/d^2
  // GLSL mat3 is column-major: columns are (d/dtx, d/dty, d/dtz)
  float invD = 1.0 / depth;
  float invD2 = invD * invD;
  mat3 J = mat3(
    fx * invD, 0.0, 0.0,
    0.0, fy * invD, 0.0,
    fx * tx * invD2, fy * ty * invD2, 0.0
  );

  mat3 W = mat3(modelViewMatrix);
  mat3 T = J * W;
  mat3 cov2dMat = T * Vrk * transpose(T);

  float a = cov2dMat[0][0];
  float b = cov2dMat[0][1];
  float c = cov2dMat[1][1];

  // EWA 2D low-pass filter & provenance-gated Mip-Splatting antialiasing branch
  float detOrig = max(a * c - b * b, 0.0);
  float aFilt = a + uFilterSize;
  float cFilt = c + uFilterSize;
  float detFilt = max(aFilt * cFilt - b * b, 1e-6);

  float alpha = col.a;
  if (uEnvMode > 0.5) {
    // Feather far sky-shell splats into the procedural sky (band 1.75-2.20 in log-radius).
    alpha *= 1.0 - 0.35 * smoothstep(uEnvFeather.x, uEnvFeather.y, log(max(sceneRadius, 1.0)));
  }
  if (uAntialiased > 0.5) {
    // Mip-Splatting (Yu et al., CVPR 2024) screen-space alpha compensation
    float aaComp = sqrt(clamp(detOrig / detFilt, 0.0, 1.0));
    alpha *= aaComp;
  }

  if (alpha < (1.0 / 255.0)) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    vColor = vec4(0.0);
    vLocal = vec2(0.0);
    return;
  }

  // Numerically stable 2x2 symmetric eigendecomposition
  float mid = 0.5 * (aFilt + cFilt);
  float halfDiff = 0.5 * (aFilt - cFilt);
  float disc = sqrt(halfDiff * halfDiff + b * b);
  float lambda1 = max(mid + disc, 1e-4);
  float lambda2 = max(mid - disc, 1e-4);

  vec2 diagVec = vec2(b, lambda1 - aFilt);
  float diagLen = length(diagVec);
  vec2 eig1 = diagLen > 1e-6 ? (diagVec / diagLen) : vec2(1.0, 0.0);
  vec2 eig2 = vec2(-eig1.y, eig1.x);

  // Clamp extreme screen radii to protect fill-rate while keeping sky dome seamless
  float maxRad = max(uViewport.x, uViewport.y) * 0.35;
  float r1 = min(3.0 * sqrt(lambda1), maxRad);
  float r2 = min(3.0 * sqrt(lambda2), maxRad);

  // Exact 2D screen-space frustum cull (eliminates off-screen sky-dome & city overdraw)
  vec2 extPx = abs(eig1) * r1 + abs(eig2) * r2;
  vec2 extNdc = (extPx / uViewport) * 2.0;
  if (ndc.x + extNdc.x < -1.0 || ndc.x - extNdc.x > 1.0 ||
      ndc.y + extNdc.y < -1.0 || ndc.y - extNdc.y > 1.0) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    vColor = vec4(0.0);
    vLocal = vec2(0.0);
    return;
  }

  vec2 pxOffset = eig1 * (quadPos.x * r1) + eig2 * (quadPos.y * r2);
  vec2 ndcOffset = (pxOffset / uViewport) * 2.0;

  gl_Position = vec4(ndc.xy + ndcOffset, ndc.z, 1.0);
  vLocal = quadPos * 3.0;
  vColor = vec4(col.rgb, alpha);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

in vec2 vLocal;
in vec4 vColor;

out vec4 fragColor;

void main() {
  float r2 = dot(vLocal, vLocal);
  if (r2 > 9.0) discard;

  float weight = exp(-0.5 * r2);
  float alpha = min(0.99, vColor.a * weight);
  if (alpha < (1.0 / 255.0)) discard;

  // Premultiplied alpha output in display sRGB space matching 3DGS / MP4 rasterizer
  fragColor = vec4(vColor.rgb * alpha, alpha);
}
`;

function makeFloatTexture(data, width, height) {
  const tex = new THREE.DataTexture(
    data,
    width,
    height,
    THREE.RGBAFormat,
    THREE.FloatType
  );
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export class GaussianSplatMesh {
  /**
   * @param {object} parsed - Output of parseGaussianPly()
   * @param {object} ewaProfile - { antialiased: boolean, filterSize: number }
   * @param {number} stride - 1 for 100% density (536,071 splats)
   */
  constructor(parsed, ewaProfile, stride = 1, opts = {}) {
    this.parsed = parsed;
    this.totalCount = parsed.vertexCount;
    this.stride = stride;
    this.activeCount = Math.ceil(this.totalCount / this.stride);

    this.posTex = makeFloatTexture(parsed.posTexData, parsed.texWidth, parsed.texHeight);
    this.covATex = makeFloatTexture(parsed.covATexData, parsed.texWidth, parsed.texHeight);
    this.covBTex = makeFloatTexture(parsed.covBTexData, parsed.texWidth, parsed.texHeight);
    this.colorTex = makeFloatTexture(parsed.colorTexData, parsed.texWidth, parsed.texHeight);

    const geometry = new THREE.InstancedBufferGeometry();
    // Single unit quad [-1, 1]^2 stored in Three.js standard 'position' attribute (6 vertices = 2 triangles)
    const quadVerts = new Float32Array([
      -1, -1, 0,
       1, -1, 0,
       1,  1, 0,
      -1, -1, 0,
       1,  1, 0,
      -1,  1, 0
    ]);
    geometry.setAttribute('position', new THREE.BufferAttribute(quadVerts, 3));

    // Instance splat index attribute (stored as Float32; exact integer precision up to 2^24 = 16.7M > 536k)
    this.indexFloatArray = new Float32Array(this.totalCount);
    for (let i = 0; i < this.activeCount; i++) {
      this.indexFloatArray[i] = i * this.stride;
    }
    this.indexAttr = new THREE.InstancedBufferAttribute(this.indexFloatArray, 1);
    this.indexAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aSplatIndex', this.indexAttr);
    geometry.instanceCount = this.activeCount;

    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms: {
        uPosTex: { value: this.posTex },
        uCovATex: { value: this.covATex },
        uCovBTex: { value: this.covBTex },
        uColorTex: { value: this.colorTex },
        uViewport: { value: new THREE.Vector2(720, 1280) },
        uFilterSize: { value: 0.3 },
        uAntialiased: { value: 0.0 },
        uMaxSceneRadius: { value: 19.5 },
        uEnvFeather: { value: new THREE.Vector2(1.75, 2.20) },
        uEnvMode: { value: opts.envMode ? 1.0 : 0.0 },
        uNear: { value: 0.05 }
      },
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendEquationAlpha: THREE.AddEquation,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor
    });

    this.geometry = geometry;
    this.material = material;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;

    // Sorting state
    this.lastSortDir = new THREE.Vector3(0, 0, 0);
    this.lastSortEye = new THREE.Vector3(1e9, 1e9, 1e9);
    this.lastSortStride = -1;
    this.sortPending = false;
    this.sortJobId = 0;
    this.lastSortMs = 0;
    this.workerReady = false;
    this.worker = null;

    // Keep a local copy of positions for synchronous deterministic sorting
    this.localPositions = parsed.sortPositions;
    this._syncCounts = new Uint32Array(256);
    this._initWorker();
  }

  _initWorker() {
    if (typeof Worker === 'undefined') return;
    try {
      const workerUrl = new URL('./sort-worker.js', import.meta.url);
      this.worker = new Worker(workerUrl, { type: 'module' });
      this.worker.onmessage = (e) => {
        const msg = e.data;
        if (msg.type === 'ready') {
          this.workerReady = true;
        } else if (msg.type === 'sorted') {
          this.sortPending = false;
          this.lastSortMs = msg.sortMs;
          this._applySortedIndices(msg.sortedIndices, msg.activeCount);
          if (typeof this.onSorted === 'function') this.onSorted();
        }
      };
      this.worker.onerror = () => {
        this.workerReady = false;
        this.worker = null;
      };
      // Send a copy so localPositions remains available for synchronous deterministic sorts
      const posCopy = new Float32Array(this.localPositions);
      this.worker.postMessage(
        { type: 'init', positions: posCopy, count: this.totalCount },
        [posCopy.buffer]
      );
    } catch {
      this.worker = null;
      this.workerReady = false;
    }
  }

  _applySortedIndices(sortedU32, activeCount) {
    const dst = this.indexFloatArray;
    for (let i = 0; i < activeCount; i++) {
      dst[i] = sortedU32[i];
    }
    this.activeCount = activeCount;
    this.geometry.instanceCount = activeCount;
    this.indexAttr.needsUpdate = true;
  }

  setViewport(widthPx, heightPx) {
    this.material.uniforms.uViewport.value.set(widthPx, heightPx);
  }

  setEwaProfile(profile) {
    // Carbon EWA lock: antialiased:false, filterSize:0.3 at every layer.
    this.material.uniforms.uFilterSize.value = 0.3;
    this.material.uniforms.uAntialiased.value = 0.0;
  }

  setStride(stride) {
    const s = Math.max(1, stride | 0);
    if (s !== this.stride) {
      this.stride = s;
      this.lastSortStride = -1; // force resort
    }
  }

  /**
   * Requests an async Web Worker sort when camera view direction changes noticeably.
   */
  updateSortAsync(camera, force = false) {
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    const dot = dir.dot(this.lastSortDir);
    const eyeMoved = camera.position.distanceTo(this.lastSortEye);
    if (!force && this.lastSortStride === this.stride && dot > 0.99985 && eyeMoved < 0.02) {
      return;
    }
    this.lastSortEye.copy(camera.position);
    if (this.workerReady && this.worker) {
      if (this.sortPending && !force) return;
      this.sortPending = true;
      this.lastSortDir.copy(dir);
      this.lastSortStride = this.stride;
      this.sortJobId++;
      this.worker.postMessage({
        type: 'sort',
        jobId: this.sortJobId,
        dx: dir.x,
        dy: dir.y,
        dz: dir.z,
        eyeX: camera.position.x,
        eyeY: camera.position.y,
        eyeZ: camera.position.z,
        stride: this.stride
      });
    } else {
      this.sortSync(camera);
    }
  }

  /**
   * Deterministic synchronous 16-bit 2-pass radix sort (used on initial load & exact frame verification).
   */
  sortSync(camera) {
    const t0 = performance.now();
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    this.lastSortDir.copy(dir);
    this.lastSortEye.copy(camera.position);
    this.lastSortStride = this.stride;

    const pos = this.localPositions;
    const nTotal = this.totalCount;
    const step = this.stride;
    const activeCount = Math.ceil(nTotal / step);

    const depths = new Float32Array(activeCount);
    const keys = new Uint16Array(activeCount);
    const ids = new Uint32Array(activeCount);
    const tmpIds = new Uint32Array(activeCount);
    const tmpKeys = new Uint16Array(activeCount);
    const counts = this._syncCounts;

    let minD = Infinity;
    let maxD = -Infinity;
    const dx = dir.x, dy = dir.y, dz = dir.z;

    let k = 0;
    const ex = camera.position.x, ey = camera.position.y, ez = camera.position.z;
    for (let i = 0; i < nTotal; i += step) {
      const p3 = i * 3;
      const ox = pos[p3] - ex, oy = pos[p3 + 1] - ey, oz = pos[p3 + 2] - ez;
      const d = ox * ox + oy * oy + oz * oz; // radial camera-eye distance^2
      depths[k] = d;
      if (d < minD) minD = d;
      if (d > maxD) maxD = d;
      k++;
    }

    const range = maxD - minD;
    const scale = range > 1e-6 ? 65535.0 / range : 0.0;
    for (let j = 0; j < activeCount; j++) {
      const q = ((maxD - depths[j]) * scale) | 0;
      keys[j] = q < 0 ? 0 : (q > 65535 ? 65535 : q);
      ids[j] = j * step;
    }

    // Pass 1 (low byte)
    counts.fill(0);
    for (let j = 0; j < activeCount; j++) counts[keys[j] & 255]++;
    let sum = 0;
    for (let b = 0; b < 256; b++) { const c = counts[b]; counts[b] = sum; sum += c; }
    for (let j = 0; j < activeCount; j++) {
      const key = keys[j];
      const dest = counts[key & 255]++;
      tmpIds[dest] = ids[j];
      tmpKeys[dest] = key;
    }

    // Pass 2 (high byte)
    counts.fill(0);
    for (let j = 0; j < activeCount; j++) counts[tmpKeys[j] >>> 8]++;
    sum = 0;
    for (let b = 0; b < 256; b++) { const c = counts[b]; counts[b] = sum; sum += c; }
    const dst = this.indexFloatArray;
    for (let j = 0; j < activeCount; j++) {
      const dest = counts[tmpKeys[j] >>> 8]++;
      dst[dest] = tmpIds[j];
    }

    this.activeCount = activeCount;
    this.geometry.instanceCount = activeCount;
    this.indexAttr.needsUpdate = true;
    this.lastSortMs = performance.now() - t0;
    return this.lastSortMs;
  }

  dispose() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.posTex.dispose();
    this.covATex.dispose();
    this.covBTex.dispose();
    this.colorTex.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
