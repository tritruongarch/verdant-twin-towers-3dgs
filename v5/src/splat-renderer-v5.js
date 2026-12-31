/**
 * Native Three.js r188 WebGL2 Instanced EWA 3D Gaussian Splatting Renderer (V5)
 *
 * Renders the immutable 500,000-splat KSPL v1 baseline (plus optional V5RP refinement
 * patch applied strictly inside registered diagrid/glass edit volumes).
 * Features:
 *   - GLSL3 ShaderMaterial + Float32/Uint8 DataTextures (1024 x 489)
 *   - Exact perspective Jacobian projection of 3D Gaussian covariance
 *   - Optional hybrid core mask so PBR diagrid/glass stays crisp without ghosting
 *   - Deterministic synchronous radix sort for frame-exact QC captures
 *   - Async Web Worker radix sort with adaptive splat ratio (100% / 60% / 30%)
 */

import * as THREE from 'three';

const VERTEX_SHADER = /* glsl */ `
precision highp float;
precision highp int;

in float aSplatIndex;

uniform sampler2D uPosTex;
uniform sampler2D uSclTex;
uniform sampler2D uQuatTex;
uniform sampler2D uColTex;

uniform vec2 uViewport;
uniform float uNear;
uniform float uOpacity;
uniform float uCoreMinR;
uniform float uCoreFadeR;
uniform float uGroundCut;
uniform float uFogDensity;
uniform vec3 uFogColor;
uniform float uRefinedMode;
uniform float uEditFeather;

out vec2 vLocal;
out vec4 vColor;
out float vFog;

void main() {
  int idx = int(aSplatIndex + 0.5);
  ivec2 uv = ivec2(idx & 1023, idx >> 10);

  vec4 posW = texelFetch(uPosTex, uv, 0);
  vec3 worldPos = posW.xyz;

  // Hybrid core mask (only enabled in Phase 3+ PBR composite mode so Phase 1/2 stay pure)
  float coreFade = 1.0;
  if (uCoreFadeR > 0.001) {
    float hr = length(worldPos.xz);
    coreFade = smoothstep(uCoreMinR, uCoreFadeR, hr);
    if (worldPos.y < uGroundCut && hr < 210.0) {
      coreFade *= 0.0;
    }
    if (coreFade < 0.01) {
      gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
      vColor = vec4(0.0);
      vLocal = vec2(0.0);
      vFog = 0.0;
      return;
    }
  }

  vec4 viewPos = modelViewMatrix * vec4(worldPos, 1.0);
  float depth = -viewPos.z;
  if (depth <= uNear || depth > 2800.0) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    vColor = vec4(0.0);
    vLocal = vec2(0.0);
    vFog = 0.0;
    return;
  }

  vec4 clipPos = projectionMatrix * viewPos;
  if (abs(clipPos.x) > clipPos.w * 1.15 || abs(clipPos.y) > clipPos.w * 1.15) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    vColor = vec4(0.0);
    vLocal = vec2(0.0);
    vFog = 0.0;
    return;
  }
  vec3 ndc = clipPos.xyz / clipPos.w;

  vec4 scl = texelFetch(uSclTex, uv, 0);
  vec4 qRaw = texelFetch(uQuatTex, uv, 0) * 2.0 - 1.0;
  vec4 col = texelFetch(uColTex, uv, 0);

  // KSPL stores normalized quaternion (w, x, y, z)
  float qLen = max(length(qRaw), 1e-6);
  float qw = qRaw.x / qLen;
  float qx = qRaw.y / qLen;
  float qy = qRaw.z / qLen;
  float qz = qRaw.w / qLen;

  mat3 R = mat3(
    1.0 - 2.0 * (qy * qy + qz * qz), 2.0 * (qx * qy + qw * qz),       2.0 * (qx * qz - qw * qy),
    2.0 * (qx * qy - qw * qz),       1.0 - 2.0 * (qx * qx + qz * qz), 2.0 * (qy * qz + qw * qx),
    2.0 * (qx * qz + qw * qy),       2.0 * (qy * qz - qw * qx),       1.0 - 2.0 * (qx * qx + qy * qy)
  );
  mat3 S = mat3(
    scl.x, 0.0, 0.0,
    0.0, scl.y, 0.0,
    0.0, 0.0, scl.z
  );
  mat3 M = R * S;
  mat3 Vrk = M * transpose(M);

  float fx = projectionMatrix[0][0] * uViewport.x * 0.5;
  float fy = projectionMatrix[1][1] * uViewport.y * 0.5;
  float invD = 1.0 / depth;
  float invD2 = invD * invD;
  mat3 W = mat3(modelViewMatrix);
  mat3 Wc = W * Vrk * transpose(W);
  vec3 j0 = vec3(fx * invD, 0.0, fx * viewPos.x * invD2);
  vec3 j1 = vec3(0.0, fy * invD, fy * viewPos.y * invD2);
  float a = dot(j0, Wc * j0) + 0.35;
  float b = dot(j0, Wc * j1);
  float c = dot(j1, Wc * j1) + 0.35;

  float alpha = col.a * uOpacity * coreFade;
  if (alpha < 0.015) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    vColor = vec4(0.0);
    vLocal = vec2(0.0);
    vFog = 0.0;
    return;
  }

  float mid = 0.5 * (a + c);
  float halfD = 0.5 * (a - c);
  float disc = sqrt(max(0.05, halfD * halfD + b * b));
  float lam1 = mid + disc;
  float lam2 = max(0.2, mid - disc);

  float r1 = min(36.0, sqrt(lam1));
  float r2 = min(36.0, sqrt(lam2));
  if (r1 < 0.65 && r2 < 0.65) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    vColor = vec4(0.0);
    vLocal = vec2(0.0);
    vFog = 0.0;
    return;
  }

  vec2 eig1 = normalize(abs(b) > 1e-4 ? vec2(lam1 - c, b) : (a >= c ? vec2(1.0, 0.0) : vec2(0.0, 1.0)));
  vec2 eig2 = vec2(-eig1.y, eig1.x);

  vec2 quad = position.xy;
  vec2 pxOff = (eig1 * (quad.x * r1) + eig2 * (quad.y * r2)) * 1.15;
  gl_Position = vec4(ndc.xy + (pxOff / (uViewport * 0.5)), ndc.z, 1.0);

  vLocal = quad * 1.6;
  // Convert sRGB color from KSPL to linear for unified ACES/linear render target
  vec3 linRgb = pow(max(col.rgb, vec3(0.0)), vec3(2.2));
  vColor = vec4(linRgb, alpha);
  vFog = 1.0 - exp(-pow(depth * uFogDensity, 2.0));
}
`;

const FRAGMENT_SHADER = /* glsl */ `
precision highp float;

in vec2 vLocal;
in vec4 vColor;
in float vFog;

uniform vec3 uFogColor;
uniform float uLinearOut;

out vec4 fragColor;

void main() {
  float r2 = dot(vLocal, vLocal);
  if (r2 > 2.89) discard;
  float w = exp(-1.35 * r2);
  float alpha = min(0.985, vColor.a * w);
  if (alpha < 0.02) discard;

  vec3 col = mix(vColor.rgb, uFogColor, clamp(vFog, 0.0, 0.92));
  if (uLinearOut < 0.5) {
    col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));
  }
  fragColor = vec4(col * alpha, alpha);
}
`;

function makeTex(data, w, h, type) {
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, type);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

export class GaussianSplatV5 {
  constructor(parsed) {
    this.parsed = parsed;
    this.totalCount = parsed.count;
    this.ratio = 1.0;
    this.activeCount = parsed.count;

    this.posTex = makeTex(parsed.posArr, parsed.texWidth, parsed.texHeight, THREE.FloatType);
    this.sclTex = makeTex(parsed.sclArr, parsed.texWidth, parsed.texHeight, THREE.FloatType);
    this.quatTex = makeTex(parsed.quatArr, parsed.texWidth, parsed.texHeight, THREE.UnsignedByteType);
    this.colTex = makeTex(parsed.colArr, parsed.texWidth, parsed.texHeight, THREE.UnsignedByteType);

    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      -1, -1, 0,  1, -1, 0,  1,  1, 0,
      -1, -1, 0,  1,  1, 0, -1,  1, 0
    ]), 3));

    this.indexArray = new Float32Array(this.totalCount);
    for (let i = 0; i < this.totalCount; i++) this.indexArray[i] = i;
    this.indexAttr = new THREE.InstancedBufferAttribute(this.indexArray, 1);
    this.indexAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aSplatIndex', this.indexAttr);
    geo.instanceCount = this.totalCount;

    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms: {
        uPosTex: { value: this.posTex },
        uSclTex: { value: this.sclTex },
        uQuatTex: { value: this.quatTex },
        uColTex: { value: this.colTex },
        uViewport: { value: new THREE.Vector2(960, 540) },
        uNear: { value: 1.0 },
        uOpacity: { value: 1.0 },
        uCoreMinR: { value: 0.0 },
        uCoreFadeR: { value: 0.0 },
        uGroundCut: { value: 0.0 },
        uFogDensity: { value: 0.00058 },
        uFogColor: { value: new THREE.Color(0xb6d2e8).convertSRGBToLinear() },
        uLinearOut: { value: 1.0 },
        uRefinedMode: { value: 0.0 },
        uEditFeather: { value: 0.0 }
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

    this.geometry = geo;
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'v5-splat-500k';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;

    this.localPositions = parsed.sortPositions;
    this._counts = new Uint32Array(256);
    this.lastSortDir = new THREE.Vector3();
    this.lastSortEye = new THREE.Vector3(1e9, 1e9, 1e9);
    this.lastSortRatio = -1;
    this.sortPending = false;
    this.sortJobId = 0;
    this.lastSortMs = 0;
    this.workerReady = false;
    this.worker = null;
    this.onSorted = null;
    this._initWorker();
  }

  _initWorker() {
    if (typeof Worker === 'undefined') return;
    try {
      this.worker = new Worker(new URL('./sort-worker-v5.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'ready') {
          this.workerReady = true;
        } else if (m.type === 'sorted') {
          this.sortPending = false;
          this.lastSortMs = m.sortMs;
          if (Math.abs(m.ratio - this.ratio) < 0.01) {
            this._applySorted(m.sorted, m.activeCount);
            if (this.onSorted) this.onSorted();
          }
        }
      };
      this.worker.onerror = () => {
        this.workerReady = false;
        this.worker = null;
      };
      const copy = new Float32Array(this.localPositions);
      this.worker.postMessage({ type: 'init', positions: copy, count: this.totalCount }, [copy.buffer]);
    } catch {
      this.worker = null;
      this.workerReady = false;
    }
  }

  _applySorted(u32, count) {
    const dst = this.indexArray;
    for (let i = 0; i < count; i++) dst[i] = u32[i];
    this.activeCount = count;
    this.geometry.instanceCount = count;
    this.indexAttr.needsUpdate = true;
  }

  refreshTextures() {
    this.posTex.needsUpdate = true;
    this.sclTex.needsUpdate = true;
    this.quatTex.needsUpdate = true;
    this.colTex.needsUpdate = true;
    if (this.worker) {
      const copy = new Float32Array(this.localPositions);
      this.worker.postMessage({ type: 'init', positions: copy, count: this.totalCount }, [copy.buffer]);
    }
    this.lastSortRatio = -1;
  }

  setViewport(w, h) {
    this.material.uniforms.uViewport.value.set(w, h);
  }

  setRatio(ratio) {
    const clamped = Math.max(0.15, Math.min(1.0, ratio));
    if (Math.abs(clamped - this.ratio) > 0.01) {
      this.ratio = clamped;
      this.lastSortRatio = -1;
    }
  }

  setHybridMask({ opacity = 1.0, coreMinR = 0.0, coreFadeR = 0.0, groundCut = 0.0 } = {}) {
    this.material.uniforms.uOpacity.value = opacity;
    this.material.uniforms.uCoreMinR.value = coreMinR;
    this.material.uniforms.uCoreFadeR.value = coreFadeR;
    this.material.uniforms.uGroundCut.value = groundCut;
  }

  updateSortAsync(camera, force = false) {
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    if (!force && this.lastSortRatio === this.ratio && dir.dot(this.lastSortDir) > 0.99985 && camera.position.distanceTo(this.lastSortEye) < 0.8) {
      return;
    }
    if (this.workerReady && this.worker) {
      if (this.sortPending && !force) return;
      this.sortPending = true;
      this.lastSortDir.copy(dir);
      this.lastSortEye.copy(camera.position);
      this.lastSortRatio = this.ratio;
      this.worker.postMessage({
        type: 'sort',
        jobId: ++this.sortJobId,
        ex: camera.position.x, ey: camera.position.y, ez: camera.position.z,
        fx: dir.x, fy: dir.y, fz: dir.z,
        ratio: this.ratio
      });
    } else {
      this.sortSync(camera);
    }
  }

  sortSync(camera) {
    const t0 = performance.now();
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    this.lastSortDir.copy(dir);
    this.lastSortEye.copy(camera.position);
    this.lastSortRatio = this.ratio;

    const N = this.totalCount;
    const activeCount = this.ratio >= 0.999 ? N : Math.max(1, Math.round(N * this.ratio));
    const pos = this.localPositions;
    const depths = new Float32Array(activeCount);
    const keys = new Uint16Array(activeCount);
    const ids = new Uint32Array(activeCount);
    const tmpKeys = new Uint16Array(activeCount);
    const tmpIds = new Uint32Array(activeCount);
    const counts = this._counts;

    const ex = camera.position.x, ey = camera.position.y, ez = camera.position.z;
    const fx = dir.x, fy = dir.y, fz = dir.z;
    let minD = 1e30, maxD = -1e30;
    const step = N / activeCount;
    for (let k = 0; k < activeCount; k++) {
      const i = activeCount === N ? k : Math.min(N - 1, Math.floor(k * step));
      const i3 = i * 3;
      const d = (pos[i3] - ex) * fx + (pos[i3 + 1] - ey) * fy + (pos[i3 + 2] - ez) * fz;
      depths[k] = d;
      ids[k] = i;
      if (d < minD) minD = d;
      if (d > maxD) maxD = d;
    }

    const range = maxD - minD;
    const scale = range > 1e-6 ? 65535.0 / range : 0.0;
    for (let k = 0; k < activeCount; k++) {
      let q = ((maxD - depths[k]) * scale) | 0;
      if (q < 0) q = 0; else if (q > 65535) q = 65535;
      keys[k] = q;
    }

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

    counts.fill(0);
    for (let k = 0; k < activeCount; k++) counts[tmpKeys[k] >>> 8]++;
    sum = 0;
    for (let b = 0; b < 256; b++) { const c = counts[b]; counts[b] = sum; sum += c; }
    const dst = this.indexArray;
    for (let k = 0; k < activeCount; k++) {
      const idx = counts[tmpKeys[k] >>> 8]++;
      dst[idx] = tmpIds[k];
    }

    this.activeCount = activeCount;
    this.geometry.instanceCount = activeCount;
    this.indexAttr.needsUpdate = true;
    this.lastSortMs = performance.now() - t0;
    return this.lastSortMs;
  }

  dispose() {
    if (this.worker) { this.worker.terminate(); this.worker = null; }
    this.posTex.dispose();
    this.sclTex.dispose();
    this.quatTex.dispose();
    this.colTex.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
