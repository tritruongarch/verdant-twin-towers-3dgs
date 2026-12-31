/**
 * Phase 4 — Poly Haven CC0 Environment, Lighting, Shadows, Terrain, Water & City Context
 *
 * Uses verified CC0 asset: `kloofendal_48d_partly_cloudy_puresky`
 *   - 1k Radiance RGBE HDR (`kloofendal_48d_partly_cloudy_puresky_1k.hdr`) -> PMREM IBL reflections
 *   - 2k Tonemapped JPEG (`kloofendal_48d_partly_cloudy_puresky_2k.jpg`) -> sky dome backdrop
 *     (and fast PMREM fallback on Low quality tier)
 * Provenance manifest: `docs/v5/POLYHAVEN-PROVENANCE.json`
 */

import * as THREE from 'three';
import { V5_META, MOODS, TOWER_SPEC } from './config-v5.js';
import { loadRadianceHdr } from './rgbe-loader.js';

const GRADIENT_PALETTES = Object.freeze({
  day:    ['#4f8ec9', '#8fc0e6', '#d8eaf6', '#b7c7cf'],
  golden: ['#3c4e78', '#b87662', '#f2b87e', '#8f7261'],
  blue:   ['#0b1a33', '#1c3b6a', '#3d6394', '#1b2636'],
  night:  ['#040812', '#0a1628', '#152742', '#0c121b']
});

function makeGradientSkyTexture(moodId = 'day') {
  const stops = GRADIENT_PALETTES[moodId] || GRADIENT_PALETTES.day;
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  g.addColorStop(0.0, stops[0]);
  g.addColorStop(0.38, stops[1]);
  g.addColorStop(0.54, stops[2]);
  g.addColorStop(1.0, stops[3]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  return tex;
}

async function fetchWithTimeout(url, timeoutMs = 10000, signal = null) {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, Math.max(100, timeoutMs));
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw new DOMException('Aborted', 'AbortError');
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} loading ${url}`);
    return await res.blob();
  } catch (err) {
    if (timedOut) throw new Error(`Fetch timed out after ${timeoutMs}ms: ${url}`);
    throw err;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

export function buildEnvironmentV5(scene, renderer, { onAssetReady = null } = {}) {
  const group = new THREE.Group();
  group.name = 'v5-environment-city';
  scene.add(group);

  // Instant procedural gradient sky dome (always available at frame 0 with 0 network wait)
  let gradSkyTex = makeGradientSkyTexture('day');
  const skyGeo = new THREE.SphereGeometry(2800, 48, 24);
  const skyMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    map: gradSkyTex,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.name = 'sky-dome';
  sky.renderOrder = -100;
  group.add(sky);

  // Lighting rig
  const sun = new THREE.DirectionalLight(0xfff5e2, 2.15);
  sun.position.set(140, 225, 115);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 750;
  const sc = 190;
  sun.shadow.camera.left = -sc; sun.shadow.camera.right = sc;
  sun.shadow.camera.top = sc; sun.shadow.camera.bottom = -sc;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  group.add(sun);

  const hemi = new THREE.HemisphereLight(0xdcf0ff, 0x5c7560, 0.82);
  group.add(hemi);

  const plazaFill = new THREE.PointLight(0xffdfad, 0.9, 240, 1.4);
  plazaFill.position.set(0, 18, 95);
  group.add(plazaFill);

  scene.fog = new THREE.FogExp2(MOODS.day.fogHex, MOODS.day.fogDensity);

  // Ground plane (uses immutable V4 city ground texture)
  const texLoader = new THREE.TextureLoader();
  const cityGroundMat = new THREE.MeshStandardMaterial({
    color: 0xe6e8e4,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.35
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(3600, 3600), cityGroundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.2;
  ground.receiveShadow = true;
  ground.renderOrder = 1;
  group.add(ground);

  texLoader.load(V5_META.cityTexUrl, (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(12, 12);
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    cityGroundMat.map = tex;
    cityGroundMat.needsUpdate = true;
    if (onAssetReady) onAssetReady('city-texture');
  });

  // Ring road
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.88, metalness: 0.04 });
  const ring = new THREE.Mesh(new THREE.RingGeometry(106, 118, 96), roadMat);
  ring.rotation.x = -Math.PI / 2;
  ring.scale.set(1.25, 0.88, 1);
  ring.position.y = 0.25;
  ring.receiveShadow = true;
  ring.renderOrder = 1;
  group.add(ring);

  // Entry plaza apron between basin and podium
  const plazaMat = new THREE.MeshStandardMaterial({ color: 0xd9d6ce, roughness: 0.78, metalness: 0.04 });
  const plaza = new THREE.Mesh(new THREE.BoxGeometry(118, 0.6, 54), plazaMat);
  plaza.position.set(0, 0.1, 86);
  plaza.receiveShadow = true;
  plaza.renderOrder = 1;
  group.add(plaza);

  // Animated water shader for foreground reflecting basin & upper podium pool
  const waterMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sun.position.clone().normalize() },
      uSkyCol: { value: new THREE.Color(MOODS.day.fogHex).convertSRGBToLinear() },
      uDeepCol: { value: new THREE.Color(0x143d57).convertSRGBToLinear() }
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSkyCol;
      uniform vec3 uDeepCol;
      varying vec3 vWorld;
      void main() {
        float w1 = sin(vWorld.x * 0.22 + uTime * 1.1) * cos(vWorld.z * 0.18 - uTime * 0.85);
        float w2 = sin((vWorld.x + vWorld.z) * 0.41 + uTime * 1.65) * 0.5;
        vec3 n = normalize(vec3((w1 + w2) * 0.035, 1.0, (w1 - w2) * 0.035));
        vec3 v = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 3.2);
        vec3 h = normalize(uSunDir + v);
        float spec = pow(max(dot(n, h), 0.0), 120.0) * 1.8;
        vec3 col = mix(uDeepCol, uSkyCol * 1.15, clamp(fres * 0.85 + 0.15, 0.0, 1.0)) + vec3(1.0, 0.96, 0.88) * spec;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    depthTest: true,
    depthWrite: true
  });

  const rimMat = new THREE.MeshStandardMaterial({ color: 0xebe6dc, roughness: 0.55, metalness: 0.08 });
  const lakeRim = new THREE.Mesh(new THREE.RingGeometry(33.5, 36.4, 64), rimMat);
  lakeRim.rotation.x = -Math.PI / 2;
  lakeRim.scale.set(TOWER_SPEC.basin.sx, TOWER_SPEC.basin.sz, 1);
  lakeRim.position.set(TOWER_SPEC.basin.x, 0.44, TOWER_SPEC.basin.z);
  lakeRim.renderOrder = 1;
  group.add(lakeRim);

  const plazaLake = new THREE.Mesh(new THREE.CircleGeometry(TOWER_SPEC.basin.radius, 64), waterMat);
  plazaLake.rotation.x = -Math.PI / 2;
  plazaLake.scale.set(TOWER_SPEC.basin.sx, TOWER_SPEC.basin.sz, 1);
  plazaLake.position.set(TOWER_SPEC.basin.x, TOWER_SPEC.basin.y, TOWER_SPEC.basin.z);
  plazaLake.renderOrder = 1;
  group.add(plazaLake);

  const poolBase = new THREE.Mesh(new THREE.CylinderGeometry(13.5, 13.5, 0.28, 40), waterMat);
  poolBase.scale.set(1.22, 1, 0.72);
  poolBase.position.set(0, 23.18, 0);
  poolBase.renderOrder = 1;
  group.add(poolBase);

  const poolCurb = new THREE.Mesh(new THREE.TorusGeometry(13.5, 0.38, 10, 48), rimMat);
  poolCurb.rotation.x = Math.PI / 2;
  poolCurb.scale.set(1.22, 0.72, 1);
  poolCurb.position.set(0, 23.26, 0);
  poolCurb.renderOrder = 1;
  group.add(poolCurb);

  // Outer muted skyline blocks
  const cityWallMat = new THREE.MeshStandardMaterial({ color: 0xc9d0d6, roughness: 0.84, metalness: 0.06 });
  const cityGlassMat = new THREE.MeshStandardMaterial({ color: 0x8ea9bc, roughness: 0.28, metalness: 0.48, envMapIntensity: 1.0 });
  {
    const bGeo = new THREE.BoxGeometry(1, 1, 1);
    const matsA = [], matsB = [];
    let s = 2026;
    const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    for (let i = 0; i < 165; i++) {
      const a = rnd() * Math.PI * 2, dist = 195 + rnd() * 580;
      const px = Math.cos(a) * dist, pz = Math.sin(a) * dist;
      if (pz > 82 && pz < 185 && Math.abs(px) < 88) continue;
      const w = 14 + rnd() * 22, d = 14 + rnd() * 22, h = 9 + Math.pow(rnd(), 2.1) * 46;
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(px, h * 0.5 - 0.15, pz),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.floor(rnd() * 4) * Math.PI * 0.25, 0)),
        new THREE.Vector3(w, h, d)
      );
      if (rnd() > 0.38) matsA.push(m); else matsB.push(m);
    }
    const instA = new THREE.InstancedMesh(bGeo, cityWallMat, matsA.length);
    matsA.forEach((m, i) => instA.setMatrixAt(i, m));
    instA.receiveShadow = true; instA.castShadow = true; instA.renderOrder = 1;
    group.add(instA);
    const instB = new THREE.InstancedMesh(bGeo, cityGlassMat, matsB.length);
    matsB.forEach((m, i) => instB.setMatrixAt(i, m));
    instB.receiveShadow = true; instB.castShadow = true; instB.renderOrder = 1;
    group.add(instB);
  }

  // Ring-road traffic cars
  const cars = [];
  {
    const cGeo = new THREE.BoxGeometry(2.2, 1.0, 4.2);
    const cMat = new THREE.MeshStandardMaterial({ color: 0xeef2f6, roughness: 0.28, metalness: 0.55 });
    for (let i = 0; i < 24; i++) {
      const mesh = new THREE.Mesh(cGeo, cMat);
      const lane = i % 2 === 0 ? 109.5 : 114.5;
      const speed = (i % 2 === 0 ? 1 : -1) * (0.042 + (i % 3) * 0.011);
      mesh.renderOrder = 3;
      cars.push({ mesh, lane, speed, angle: (i / 24) * Math.PI * 2 });
      group.add(mesh);
    }
  }

  let envRT = null;
  let hdrLoaded = false;
  let skyTex = null;
  let pmremActive = false;
  let iblState = 'gradient-fallback';
  let lastIblError = null;
  let currentMood = 'day';
  let sunAzDeg = 38;

  async function loadImageTextureWithTimeout(url, timeoutMs = 8000, signal = null) {
    const blob = await fetchWithTimeout(url, timeoutMs, signal);
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        const onAbort = () => { el.src = ''; reject(new DOMException('Image decode aborted', 'AbortError')); };
        if (signal?.aborted) return reject(new DOMException('Image decode aborted', 'AbortError'));
        if (signal) signal.addEventListener('abort', onAbort, { once: true });
        el.onload = () => { if (signal) signal.removeEventListener('abort', onAbort); resolve(el); };
        el.onerror = () => { if (signal) signal.removeEventListener('abort', onAbort); reject(new Error(`Failed to decode sky image ${url}`)); };
        el.src = objUrl;
      });
      const tex = new THREE.Texture(img);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  async function loadPolyHavenIbl(useHdr = true, opts = {}) {
    const {
      timeoutMs = 10000,
      skyTimeoutMs = 8000,
      signal = null,
      skipPmrem = false,
      onStatus = null
    } = opts;

    lastIblError = null;
    if (signal?.aborted) {
      iblState = 'fallback-aborted';
      return getInfo();
    }

    // 1) Load 2k JPEG sky dome with AbortController timeout (non-fatal)
    if (!skyTex) {
      iblState = 'sky-loading';
      if (onStatus) onStatus('Loading Poly Haven CC0 sky backdrop…');
      try {
        skyTex = await loadImageTextureWithTimeout(V5_META.skyJpgUrl, skyTimeoutMs, signal);
        skyMat.map = skyTex;
        skyMat.needsUpdate = true;
        iblState = 'sky-ready';
      } catch (err) {
        lastIblError = err instanceof Error ? err.message : String(err);
        if (err?.name === 'AbortError') {
          iblState = 'fallback-aborted';
          return getInfo();
        }
        iblState = /timed out/i.test(lastIblError) ? 'fallback-timeout' : 'fallback-error';
        console.warn('[V5 Env] Sky JPEG unavailable, keeping gradient fallback:', lastIblError);
      }
    }

    if (skipPmrem || signal?.aborted) {
      if (signal?.aborted) iblState = 'fallback-aborted';
      return getInfo();
    }

    // Yield to browser before shader compile / PMREM convolution so UI never freezes
    await new Promise((r) => setTimeout(r, 0));
    if (signal?.aborted) {
      iblState = 'fallback-aborted';
      return getInfo();
    }

    // 2) Load 1k HDRI + PMREM with timeout and full fallback
    let pmrem = null;
    try {
      if (useHdr && !hdrLoaded) {
        if (onStatus) onStatus('Loading Poly Haven CC0 HDRI (1k)…');
        const hdrTex = await loadRadianceHdr(V5_META.hdrUrl, { timeoutMs, signal });
        if (signal?.aborted) { hdrTex.dispose(); iblState = 'fallback-aborted'; return getInfo(); }
        await new Promise((r) => setTimeout(r, 0));
        pmrem = new THREE.PMREMGenerator(renderer);
        pmrem.compileEquirectangularShader();
        if (envRT) envRT.dispose();
        envRT = pmrem.fromEquirectangular(hdrTex);
        scene.environment = envRT.texture;
        hdrTex.dispose();
        hdrLoaded = true;
        pmremActive = true;
        iblState = 'hdr-ibl-ready';
      } else if (!envRT && skyTex) {
        pmrem = new THREE.PMREMGenerator(renderer);
        pmrem.compileEquirectangularShader();
        envRT = pmrem.fromEquirectangular(skyTex);
        scene.environment = envRT.texture;
        pmremActive = true;
        iblState = 'jpg-ibl-ready';
      }
    } catch (err) {
      lastIblError = err instanceof Error ? err.message : String(err);
      if (err?.name === 'AbortError') {
        iblState = 'fallback-aborted';
      } else {
        iblState = /timed out/i.test(lastIblError) ? 'fallback-timeout' : 'fallback-error';
        console.warn('[V5 Env] HDRI/PMREM failed, keeping gradient sky + lights:', lastIblError);
      }
      // If HDR failed but skyTex succeeded and no envRT yet, leave scene.environment null (lights carry scene cleanly)
    } finally {
      if (pmrem) {
        try { pmrem.dispose(); } catch {}
      }
    }
    return getInfo();
  }

  function applyMood(moodId, pbrMats = null, splatMesh = null) {
    const m = MOODS[moodId] || MOODS.day;
    currentMood = m.id;
    if (!skyTex) {
      const oldGrad = gradSkyTex;
      gradSkyTex = makeGradientSkyTexture(m.id);
      skyMat.map = gradSkyTex;
      skyMat.color.setHex(0xffffff);
      skyMat.needsUpdate = true;
      if (oldGrad) oldGrad.dispose();
    } else {
      skyMat.color.setHex(m.skyTint);
    }
    scene.fog.color.setHex(m.fogHex);
    scene.fog.density = m.fogDensity;
    sun.color.setHex(m.sunHex);
    sun.intensity = m.sunInt;
    hemi.color.setHex(m.hemiSky);
    hemi.groundColor.setHex(m.hemiGround);
    hemi.intensity = m.hemiInt;
    scene.environmentIntensity = m.envInt;
    plazaFill.intensity = m.id === 'day' ? 0.55 : m.id === 'golden' ? 1.2 : 2.1;

    const az = (sunAzDeg * Math.PI) / 180;
    const el = m.sunEl;
    sun.position.set(Math.cos(az) * Math.cos(el) * 260, Math.sin(el) * 260, Math.sin(az) * Math.cos(el) * 260);
    waterMat.uniforms.uSunDir.value.copy(sun.position).normalize();
    waterMat.uniforms.uSkyCol.value.setHex(m.fogHex).convertSRGBToLinear();

    if (pbrMats) {
      pbrMats.glass.emissiveIntensity = m.glassEmissive;
      pbrMats.podiumGlass.emissiveIntensity = m.glassEmissive * 0.8;
    }
    if (splatMesh) {
      splatMesh.material.uniforms.uFogColor.value.setHex(m.fogHex).convertSRGBToLinear();
      splatMesh.material.uniforms.uFogDensity.value = m.fogDensity;
    }
    return m;
  }

  function setSunAzimuth(deg) {
    sunAzDeg = deg;
    applyMood(currentMood);
  }

  function update(dt, timeSec) {
    waterMat.uniforms.uTime.value = timeSec;
    for (const c of cars) {
      c.angle += c.speed * dt;
      c.mesh.position.set(Math.cos(c.angle) * c.lane * 1.25, 0.8, Math.sin(c.angle) * c.lane * 0.88);
      c.mesh.lookAt(
        Math.cos(c.angle + (c.speed > 0 ? 0.05 : -0.05)) * c.lane * 1.25,
        0.8,
        Math.sin(c.angle + (c.speed > 0 ? 0.05 : -0.05)) * c.lane * 0.88
      );
    }
  }

  function getInfo() {
    return {
      hdrLoaded,
      hasEnvironment: Boolean(scene.environment),
      pmremActive,
      skyLoaded: Boolean(skyTex),
      iblState,
      lastIblError,
      mood: currentMood,
      polyHavenAsset: 'kloofendal_48d_partly_cloudy_puresky (CC0)',
      shadowsEnabled: sun.castShadow
    };
  }

  return {
    group,
    sky,
    sun,
    hemi,
    loadPolyHavenIbl,
    applyMood,
    setSunAzimuth,
    update,
    setShadows(enabled, mapSize = 2048) {
      sun.castShadow = Boolean(enabled);
      renderer.shadowMap.enabled = Boolean(enabled);
      if (enabled && sun.shadow.mapSize.x !== mapSize) {
        sun.shadow.mapSize.set(mapSize, mapSize);
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      }
    },
    getInfo,
    dispose() {
      if (envRT) { envRT.dispose(); envRT = null; }
      if (skyTex) { skyTex.dispose(); skyTex = null; }
      if (gradSkyTex) { gradSkyTex.dispose(); gradSkyTex = null; }
      group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    }
  };
}
