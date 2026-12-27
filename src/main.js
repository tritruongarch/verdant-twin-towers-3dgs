/**
 * Verdant Twin Towers — Three.js r188 Interactive 3DGS Viewer
 *
 * PROVENANCE STAMP:
 * Single-image volumetric pseudo-3DGS · Dimensions TBD [UNVERIFIED — DO NOT LOCK] · NOT FOR CONSTRUCTION
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  PROVENANCE,
  EWA_PROFILES,
  DEFAULT_EWA_PROFILE,
  QUALITY_PRESETS,
  DEFAULT_QUALITY_ID,
  SCENE_CONFIG
} from './splat-config.js';
import { fetchPlyWithProgress, parseGaussianPly } from './ply-parser.js';
import { GaussianSplatMesh } from './splat-renderer.js';
import { buildEnvironment } from './environment.js';

// Photoreal mode (photoreal.html) opts in via <body data-environment="photoreal">.
// index.html stays the pure splat viewer: no environment, NoToneMapping.
const ENV_MODE = document.body?.dataset?.environment === 'photoreal';
let envInfo = null;
let envHandle = null;
const gameKeys = new Set();
const MOVE_CODES = new Set(['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight']);

const DOM = {
  app: document.getElementById('app'),
  stage: document.getElementById('stage'),
  canvas: document.getElementById('viewer-canvas'),
  loadingOverlay: document.getElementById('loading-overlay'),
  loadingStage: document.getElementById('loading-stage'),
  loadingBar: document.getElementById('loading-bar-fill'),
  loadingMeta: document.getElementById('loading-meta'),
  errorOverlay: document.getElementById('error-overlay'),
  errorMessage: document.getElementById('error-message'),
  retryBtn: document.getElementById('retry-btn'),
  btnOrbit: document.getElementById('btn-orbit'),
  btnReset: document.getElementById('btn-reset'),
  btnFrame: document.getElementById('btn-frame'),
  btnHud: document.getElementById('btn-hud'),
  btnSettings: document.getElementById('btn-settings'),
  settingsDrawer: document.getElementById('settings-drawer'),
  selectQuality: document.getElementById('select-quality'),
  selectEwa: document.getElementById('select-ewa'),
  ewaNote: document.getElementById('ewa-note'),
  qualityNote: document.getElementById('quality-note'),
  angleButtons: Array.from(document.querySelectorAll('[data-angle]')),
  hudPanel: document.getElementById('hud-panel'),
  hudFps: document.getElementById('hud-fps'),
  hudSplats: document.getElementById('hud-splats'),
  hudThree: document.getElementById('hud-three'),
  hudEwa: document.getElementById('hud-ewa'),
  hudSort: document.getElementById('hud-sort'),
  hudDpr: document.getElementById('hud-dpr'),
  hudAngle: document.getElementById('hud-angle'),
  hudLoad: document.getElementById('hud-load'),
  hudProv: document.getElementById('hud-prov')
};

const urlParams = new URLSearchParams(window.location.search);

// State
const state = {
  ready: false,
  autoOrbit: urlParams.get('orbit') !== '0',
  orbitPhaseSec: 0.0, // 0..8.0s seamless loop
  azimuthDeg: 0.0,
  elevationDeg: 0.0,
  qualityId: DEFAULT_QUALITY_ID,
  ewaProfileId: DEFAULT_EWA_PROFILE,
  portraitFrameMode: false,
  hudVisible: window.innerWidth > 640,
  settingsOpen: false,
  loadTimeMs: 0,
  fps: 0,
  frameCount: 0,
  fpsLastSampleMs: performance.now(),
  // Tunable camera params initialized from SCENE_CONFIG
  orbitRadius: SCENE_CONFIG.orbitRadius,
  fovYDeg: SCENE_CONFIG.fovYDeg,
  target: new THREE.Vector3(...SCENE_CONFIG.target),
  plyComment: ''
};

let renderer = null;
let scene = null;
let camera = null;
let controls = null;
let splatMesh = null;
let parsedPly = null;
let animFrameId = 0;
let lastFrameTime = performance.now();

function formatMB(bytes) {
  return (bytes / (1024 * 1024)).toFixed(1);
}

function setLoadingState(stageText, pct, metaText) {
  DOM.loadingStage.textContent = stageText;
  DOM.loadingBar.style.width = `${Math.max(0, Math.min(100, pct)).toFixed(1)}%`;
  if (metaText !== undefined) {
    DOM.loadingMeta.textContent = metaText;
  }
}

function showError(msg) {
  DOM.loadingOverlay.classList.add('hidden');
  DOM.errorMessage.textContent = msg;
  DOM.errorOverlay.classList.remove('hidden');
}

function hideOverlays() {
  DOM.loadingOverlay.classList.add('hidden');
  DOM.errorOverlay.classList.add('hidden');
}

/**
 * Computes exact clip-matched camera position for azimuth (deg) in [0, 360).
 * Matches verdant-twin-towers-360-orbit.mp4:
 *   azimuth:   0 -> 360 deg over 8.0s
 *   elevation: 0 -> +24.6 deg -> 0 deg via smooth raised-cosine 0.5 * (1 - cos(az))
 *   radius:    subtle +5% breathing at the elevated 180 deg back pass
 */
function computeOrbitPose(azimuthDeg) {
  const normDeg = ((azimuthDeg % 360) + 360) % 360;
  const az = THREE.MathUtils.degToRad(normDeg);
  const w = 0.5 * (1.0 - Math.cos(az));
  const elDeg = SCENE_CONFIG.maxElevationDeg * w;
  const el = THREE.MathUtils.degToRad(elDeg);
  const r = state.orbitRadius * (1.0 + SCENE_CONFIG.orbitRadiusBreath * w);
  const cx = state.target.x + r * Math.cos(el) * Math.sin(az);
  const cy = state.target.y + r * Math.sin(el);
  const cz = state.target.z + r * Math.cos(el) * Math.cos(az);
  return { x: cx, y: cy, z: cz, azimuthDeg: normDeg, elevationDeg: elDeg };
}

function applyOrbitAngle(azimuthDeg, syncSort = false) {
  const pose = computeOrbitPose(azimuthDeg);
  state.azimuthDeg = pose.azimuthDeg;
  state.elevationDeg = pose.elevationDeg;
  state.orbitPhaseSec = (pose.azimuthDeg / 360.0) * SCENE_CONFIG.loopDurationSec;

  camera.position.set(pose.x, pose.y, pose.z);
  controls.target.copy(state.target);
  camera.lookAt(state.target);
  controls.update();

  if (splatMesh) {
    if (syncSort) {
      splatMesh.sortSync(camera);
    } else {
      splatMesh.updateSortAsync(camera, true);
    }
  }
  updateAngleButtonHighlight();
}

function updateAngleButtonHighlight() {
  const az = ((state.azimuthDeg % 360) + 360) % 360;
  for (const btn of DOM.angleButtons) {
    const targetDeg = Number(btn.dataset.angle);
    const dist = Math.min(Math.abs(az - targetDeg), 360 - Math.abs(az - targetDeg));
    btn.classList.toggle('active', dist < 12);
  }
}

function updateOrbitButtonUI() {
  DOM.btnOrbit.textContent = state.autoOrbit ? 'Pause' : 'Resume';
  DOM.btnOrbit.setAttribute('aria-pressed', String(state.autoOrbit));
  DOM.btnOrbit.classList.toggle('is-active', state.autoOrbit);
}

function updateFrameButtonUI() {
  DOM.app.classList.toggle('frame-9x16', state.portraitFrameMode);
  DOM.btnFrame.textContent = state.portraitFrameMode ? 'Full View' : '9:16 Frame';
  DOM.btnFrame.setAttribute('aria-pressed', String(state.portraitFrameMode));
  DOM.btnFrame.classList.toggle('is-active', state.portraitFrameMode);
  resizeRenderer();
}

function updateHudVisibility() {
  DOM.hudPanel.classList.toggle('hidden', !state.hudVisible);
  DOM.btnHud.setAttribute('aria-pressed', String(state.hudVisible));
  DOM.btnHud.classList.toggle('is-active', state.hudVisible);
}

function updateSettingsUI() {
  DOM.settingsDrawer.classList.toggle('hidden', !state.settingsOpen);
  DOM.btnSettings.setAttribute('aria-pressed', String(state.settingsOpen));
  DOM.btnSettings.classList.toggle('is-active', state.settingsOpen);
}

function applyQualityPreset(qualityId) {
  const preset = QUALITY_PRESETS[qualityId] || QUALITY_PRESETS[DEFAULT_QUALITY_ID];
  state.qualityId = preset.id;
  DOM.selectQuality.value = preset.id;
  DOM.qualityNote.textContent = preset.description;

  if (splatMesh) {
    splatMesh.setStride(preset.stride);
    splatMesh.updateSortAsync(camera, true);
  }
  resizeRenderer();
  refreshHudReadout();
  markDirty();
}

function applyEwaProfile(profileId) {
  // Carbon EWA lock: every request resolves to aa:false / filterSize:0.3.
  const profile = { ...(EWA_PROFILES[profileId] || EWA_PROFILES[DEFAULT_EWA_PROFILE]), antialiased: false, filterSize: 0.3 };
  state.ewaProfileId = profile.id;
  DOM.selectEwa.value = profile.id;
  DOM.ewaNote.textContent = profile.provenanceNote;

  if (splatMesh) {
    splatMesh.setEwaProfile(profile);
  }
  refreshHudReadout();
  markDirty();
}

function resizeRenderer() {
  if (!renderer || !camera) return;
  const rect = DOM.stage.getBoundingClientRect();
  const cssW = Math.max(1, Math.round(rect.width));
  const cssH = Math.max(1, Math.round(rect.height));
  const preset = QUALITY_PRESETS[state.qualityId] || QUALITY_PRESETS[DEFAULT_QUALITY_ID];
  const dpr = Math.min(window.devicePixelRatio || 1, preset.maxDpr);

  renderer.setPixelRatio(dpr);
  renderer.setSize(cssW, cssH, false);

  const aspect = cssW / cssH;
  // Preserve 9:16 hero framing parity without horizontal clipping on ultra-narrow mobile screens
  const refAspect = 9 / 16;
  let effectiveFov = state.fovYDeg;
  if (aspect < refAspect) {
    const tanHalfRefY = Math.tan(THREE.MathUtils.degToRad(state.fovYDeg * 0.5));
    const tanHalfRefX = tanHalfRefY * refAspect;
    const neededTanHalfY = tanHalfRefX / aspect;
    effectiveFov = THREE.MathUtils.radToDeg(2 * Math.atan(neededTanHalfY));
  }

  camera.aspect = aspect;
  camera.fov = effectiveFov;
  camera.updateProjectionMatrix();

  if (splatMesh) {
    const drawBuf = new THREE.Vector2();
    renderer.getDrawingBufferSize(drawBuf);
    splatMesh.setViewport(drawBuf.x, drawBuf.y);
  }
  markDirty();
}

function refreshHudReadout() {
  const preset = QUALITY_PRESETS[state.qualityId];
  const profile = EWA_PROFILES[state.ewaProfileId];
  const dpr = renderer ? renderer.getPixelRatio() : 1;
  const active = splatMesh ? splatMesh.activeCount : 0;
  const total = parsedPly ? parsedPly.vertexCount : PROVENANCE.expectedVertices;
  const pct = total > 0 ? Math.round((active / total) * 100) : 0;

  DOM.hudFps.textContent = state.autoOrbit
    ? (state.fps > 0 ? `${state.fps.toFixed(1)} FPS` : 'Measuring…')
    : (state.fps >= 1 ? `${state.fps.toFixed(1)} FPS (idle)` : 'Idle (paused)');
  DOM.hudSplats.textContent = `${active.toLocaleString()} / ${total.toLocaleString()} (${pct}% · stride=${preset.stride})`;
  DOM.hudThree.textContent = `Three.js r${THREE.REVISION} (pinned 0.188.0)`;
  DOM.hudEwa.textContent = `${profile.id} · aa:${profile.antialiased} · filter:${profile.filterSize}`;
  DOM.hudSort.textContent = splatMesh ? `${splatMesh.lastSortMs.toFixed(1)} ms (${splatMesh.workerReady ? 'Worker' : 'Main'})` : '—';
  DOM.hudDpr.textContent = `${dpr.toFixed(2)}× (${DOM.canvas.width}×${DOM.canvas.height})`;
  DOM.hudAngle.textContent = `Az ${state.azimuthDeg.toFixed(1)}° · El +${state.elevationDeg.toFixed(1)}°`;
  DOM.hudLoad.textContent = state.loadTimeMs > 0 ? `${(state.loadTimeMs / 1000).toFixed(2)} s` : '—';
  DOM.hudProv.textContent = state.plyComment || PROVENANCE.trainingEvidence;
}

function initThree() {
  // Verify exact Three.js r188 pin at runtime
  DOM.app.dataset.threeRevision = String(THREE.REVISION);
  if (String(THREE.REVISION) !== PROVENANCE.expectedThreeRevision) {
    throw new Error(`Expected Three.js r${PROVENANCE.expectedThreeRevision}, got r${THREE.REVISION}.`);
  }

  const gl = DOM.canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    depth: true, // 24-bit depth buffer (Carbon gap 4)
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true
  });
  if (!gl) {
    throw new Error('WebGL2 is required for Float32 3D Gaussian Splatting but is unavailable in this browser.');
  }

  renderer = new THREE.WebGLRenderer({
    canvas: DOM.canvas,
    context: gl,
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true
  });

  // Color management: exact sRGB output, NoToneMapping to match 3DGS / MP4 rasterizer directly
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // ACES applies to standard-material environment meshes only; the splat
  // ShaderMaterial has no tonemapping chunk, so splat colour is untouched.
  renderer.toneMapping = ENV_MODE ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
  renderer.toneMappingExposure = ENV_MODE ? 1.06 : 1.0;
  renderer.setClearColor(SCENE_CONFIG.clearColorHex, 1.0);

  scene = new THREE.Scene();
  if (ENV_MODE) { envHandle = buildEnvironment(scene, renderer);
    envInfo = { groundY: envHandle.groundY, blocks: envHandle.blocks, trees: envHandle.trees, cars: envHandle.cars, pmremDisposed: envHandle.pmremDisposed, proxyVisible: true };
    window.addEventListener('pagehide', () => envHandle?.disposeEnvironment(), { once: true }); }

  camera = new THREE.PerspectiveCamera(
    state.fovYDeg,
    9 / 16,
    SCENE_CONFIG.near,
    SCENE_CONFIG.far
  );

  controls = new OrbitControls(camera, DOM.canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = true;
  controls.enableZoom = true;
  controls.enableRotate = true;
  controls.minDistance = SCENE_CONFIG.minDistance;
  controls.maxDistance = SCENE_CONFIG.maxDistance;
  controls.maxPolarAngle = Math.PI * 0.56;
  controls.minPolarAngle = Math.PI * 0.08;
  controls.target.copy(state.target);

  // Gracefully yield auto-orbit when user drags, zooms, or pans
  controls.addEventListener('start', () => {
    if (state.autoOrbit) {
      state.autoOrbit = false;
      updateOrbitButtonUI();
    }
    markDirty();
  });
  controls.addEventListener('change', markDirty);

  resizeRenderer();
}

function populateSelectors() {
  DOM.selectQuality.innerHTML = '';
  for (const preset of Object.values(QUALITY_PRESETS)) {
    const opt = document.createElement('option');
    opt.value = preset.id;
    opt.textContent = preset.label;
    DOM.selectQuality.appendChild(opt);
  }
  DOM.selectQuality.value = state.qualityId;

  DOM.selectEwa.innerHTML = '';
  for (const profile of Object.values(EWA_PROFILES)) {
    const opt = document.createElement('option');
    opt.value = profile.id;
    opt.textContent = profile.label;
    DOM.selectEwa.appendChild(opt);
  }
  DOM.selectEwa.value = state.ewaProfileId;
  DOM.selectEwa.disabled = true; // EWA locked aa:false/0.3
  DOM.selectEwa.title = 'EWA locked: antialiased:false, filterSize:0.3';
}

function bindEvents() {
  DOM.btnOrbit.addEventListener('click', () => {
    state.autoOrbit = !state.autoOrbit;
    if (state.autoOrbit) {
      // Resume smoothly from current camera azimuth
      const dx = camera.position.x - state.target.x;
      const dz = camera.position.z - state.target.z;
      const curAz = THREE.MathUtils.radToDeg(Math.atan2(dx, dz));
      const normAz = ((curAz % 360) + 360) % 360;
      state.orbitPhaseSec = (normAz / 360.0) * SCENE_CONFIG.loopDurationSec;
    }
    updateOrbitButtonUI();
  });

  DOM.btnReset.addEventListener('click', () => {
    state.autoOrbit = false;
    state.orbitRadius = SCENE_CONFIG.orbitRadius;
    state.target.set(...SCENE_CONFIG.target);
    applyOrbitAngle(0, true);
    updateOrbitButtonUI();
  });

  DOM.btnFrame.addEventListener('click', () => {
    state.portraitFrameMode = !state.portraitFrameMode;
    updateFrameButtonUI();
  });

  DOM.btnHud.addEventListener('click', () => {
    state.hudVisible = !state.hudVisible;
    updateHudVisibility();
  });

  DOM.btnSettings.addEventListener('click', () => {
    state.settingsOpen = !state.settingsOpen;
    updateSettingsUI();
  });

  DOM.selectQuality.addEventListener('change', (e) => {
    applyQualityPreset(e.target.value);
  });

  DOM.selectEwa.addEventListener('change', (e) => {
    applyEwaProfile(e.target.value);
  });

  for (const btn of DOM.angleButtons) {
    btn.addEventListener('click', () => {
      state.autoOrbit = false;
      updateOrbitButtonUI();
      applyOrbitAngle(Number(btn.dataset.angle), true);
    });
  }

  DOM.retryBtn.addEventListener('click', () => {
    DOM.errorOverlay.classList.add('hidden');
    DOM.loadingOverlay.classList.remove('hidden');
    loadScene();
  });

  window.__gameKeys = gameKeys;
  window.addEventListener('keyup', (e) => gameKeys.delete(e.code));
  const clearKeys = () => gameKeys.clear();
  window.addEventListener('blur', clearKeys);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearKeys(); });
  window.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (MOVE_CODES.has(e.code)) {
      gameKeys.add(e.code);
      if (e.code.startsWith('Arrow')) e.preventDefault();
      if (state.autoOrbit) { state.autoOrbit = false; updateOrbitButtonUI(); }
      markDirty();
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      DOM.btnOrbit.click();
    } else if (e.key === 'r' || e.key === 'R') {
      DOM.btnReset.click();
    } else if (e.key === 'h' || e.key === 'H') {
      DOM.btnHud.click();
    }
  });

  window.addEventListener('resize', resizeRenderer);
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => resizeRenderer());
    ro.observe(DOM.stage);
  }
}

let needsRender = true;

function markDirty() {
  needsRender = true;
}

function animate(now) {
  animFrameId = requestAnimationFrame(animate);
  const dt = Math.min(0.1, Math.max(0, (now - lastFrameTime) * 0.001));
  lastFrameTime = now;

  if (state.ready) {
    if (state.autoOrbit) {
      state.orbitPhaseSec = (state.orbitPhaseSec + dt) % SCENE_CONFIG.loopDurationSec;
      const azDeg = (state.orbitPhaseSec / SCENE_CONFIG.loopDurationSec) * 360.0;
      const pose = computeOrbitPose(azDeg);
      state.azimuthDeg = pose.azimuthDeg;
      state.elevationDeg = pose.elevationDeg;
      camera.position.set(pose.x, pose.y, pose.z);
      controls.target.copy(state.target);
      camera.lookAt(state.target);
      updateAngleButtonHighlight();
      needsRender = true;
    } else {
      const k = gameKeys;
      const sp = (k.has('ShiftLeft') || k.has('ShiftRight') ? 14 : 5.5) * dt; // game fly u/s
      if (k.size) {
        const f = new THREE.Vector3(); camera.getWorldDirection(f);
        const r = new THREE.Vector3().crossVectors(f, camera.up).normalize();
        const m = new THREE.Vector3();
        if (k.has('KeyW') || k.has('ArrowUp')) m.add(f);
        if (k.has('KeyS') || k.has('ArrowDown')) m.sub(f);
        if (k.has('KeyD') || k.has('ArrowRight')) m.add(r);
        if (k.has('KeyA') || k.has('ArrowLeft')) m.sub(r);
        if (k.has('KeyE')) m.y += 1;
        if (k.has('KeyQ')) m.y -= 1;
        if (m.lengthSq()) {
          m.normalize().multiplyScalar(sp);
          camera.position.add(m); controls.target.add(m);
          const groundY = envHandle ? envHandle.groundY : -1.70;
          for (const v of [camera.position, controls.target]) {
            v.y = Math.max(v.y, groundY + 0.12);
            const horiz = Math.hypot(v.x, v.z);
            if (horiz > 46) { v.x *= 46 / horiz; v.z *= 46 / horiz; }
          }
          state.target.copy(controls.target);
          needsRender = true;
        }
      }
      const moved = controls.update();
      if (moved) {
        const dx = camera.position.x - controls.target.x;
        const dy = camera.position.y - controls.target.y;
        const dz = camera.position.z - controls.target.z;
        const horiz = Math.hypot(dx, dz);
        state.azimuthDeg = ((THREE.MathUtils.radToDeg(Math.atan2(dx, dz)) % 360) + 360) % 360;
        state.elevationDeg = THREE.MathUtils.radToDeg(Math.atan2(dy, Math.max(horiz, 1e-4)));
        needsRender = true;
      }
    }

    if (needsRender) {
      if (splatMesh) {
        splatMesh.updateSortAsync(camera, false);
      }
      renderer.render(scene, camera);
      needsRender = false;

      // Measure active rendering FPS only when frames are actively drawn
      state.frameCount++;
      const elapsed = now - state.fpsLastSampleMs;
      if (elapsed >= 300) {
        state.fps = (state.frameCount * 1000) / elapsed;
        state.frameCount = 0;
        state.fpsLastSampleMs = now;
        refreshHudReadout();
      }
    }
  }
}

async function loadScene() {
  const tStart = performance.now();
  try {
    setLoadingState('Downloading exact 3DGS PLY (536,071 Gaussians)…', 2, '0.0 / 34.8 MB');

    const buffer = await fetchPlyWithProgress(document.body?.dataset?.plyUrl || PROVENANCE.plyPath, ({ loaded, total, pct }) => {
      const denom = total || PROVENANCE.expectedBytes;
      const clampedPct = Math.min(82, (loaded / denom) * 82);
      setLoadingState(
        'Downloading exact 3DGS PLY (stride=1 · 100%)…',
        clampedPct,
        `${formatMB(loaded)} / ${formatMB(denom)} MB (${Math.round((loaded / denom) * 100)}%)`
      );
    });

    setLoadingState('Parsing 536,071 Gaussians & exact 3D covariances…', 86, `${formatMB(buffer.byteLength)} MB loaded`);
    await new Promise((r) => setTimeout(r, 16));

    parsedPly = parseGaussianPly(buffer, SCENE_CONFIG.originZShift);
    state.plyComment = parsedPly.commentText;

    // Provenance-gated EWA selection: verify header and activate matching branch
    const activeEwa = { ...(EWA_PROFILES[parsedPly.detectedProvenance] || EWA_PROFILES[DEFAULT_EWA_PROFILE]), antialiased: false, filterSize: 0.3 };
    state.ewaProfileId = activeEwa.id;

    setLoadingState('Uploading Float32 RGBA32F GPU textures…', 93, `${parsedPly.vertexCount.toLocaleString()} splats`);
    await new Promise((r) => setTimeout(r, 16));

    if (splatMesh) {
      scene.remove(splatMesh.mesh);
      splatMesh.dispose();
    }

    const activeQuality = QUALITY_PRESETS[state.qualityId];
    splatMesh = new GaussianSplatMesh(parsedPly, activeEwa, activeQuality.stride, { envMode: ENV_MODE });
    splatMesh.onSorted = markDirty;
    scene.add(splatMesh.mesh);
    if (envHandle) { envHandle.setProxyVisible(false); if (envInfo) envInfo.proxyVisible = false; }

    resizeRenderer();

    setLoadingState('Running initial back-to-front radix sort…', 98, 'Hero Frame 0 (0°)');
    applyOrbitAngle(0, true);
    renderer.render(scene, camera);

    state.loadTimeMs = performance.now() - tStart;
    state.ready = true;
    DOM.app.dataset.ready = 'true';

    applyQualityPreset(state.qualityId);
    applyEwaProfile(state.ewaProfileId);
    updateOrbitButtonUI();
    updateHudVisibility();
    updateSettingsUI();
    refreshHudReadout();
    hideOverlays();
  } catch (err) {
    console.error('[Verdant 3DGS Viewer] Load failed:', err);
    showError(err instanceof Error ? err.message : String(err));
  }
}

// Expose deterministic inspection API for live verification & diagnostics
window.__VERDANT_VIEWER__ = {
  isReady: () => state.ready,
  getThreeRevision: () => THREE.REVISION,
  setAutoOrbit: (enabled) => {
    state.autoOrbit = Boolean(enabled);
    updateOrbitButtonUI();
  },
  setOrbitAngle: (deg) => {
    state.autoOrbit = false;
    updateOrbitButtonUI();
    applyOrbitAngle(Number(deg), true);
    if (renderer && scene && camera) {
      renderer.render(scene, camera);
    }
  },
  setCameraParams: ({ orbitRadius, fovYDeg, targetY, targetZ } = {}) => {
    if (typeof orbitRadius === 'number') state.orbitRadius = orbitRadius;
    if (typeof fovYDeg === 'number') state.fovYDeg = fovYDeg;
    if (typeof targetY === 'number') state.target.y = targetY;
    if (typeof targetZ === 'number') state.target.z = targetZ;
    resizeRenderer();
    applyOrbitAngle(state.azimuthDeg, true);
    if (renderer && scene && camera) {
      renderer.render(scene, camera);
    }
  },
  setUiHidden: (hidden) => {
    DOM.app.classList.toggle('capture-clean', Boolean(hidden));
  },
  setHudVisible: (visible) => {
    state.hudVisible = Boolean(visible);
    updateHudVisibility();
  },
  setEwaProfile: (id) => applyEwaProfile(id),
  setQuality: (id) => applyQualityPreset(id),
  getTelemetry: () => ({
    ready: state.ready,
    threeRevision: THREE.REVISION,
    autoOrbit: state.autoOrbit,
    azimuthDeg: Number(state.azimuthDeg.toFixed(2)),
    elevationDeg: Number(state.elevationDeg.toFixed(2)),
    fps: Number(state.fps.toFixed(2)),
    loadTimeMs: Math.round(state.loadTimeMs),
    activeSplats: splatMesh ? splatMesh.activeCount : 0,
    totalSplats: parsedPly ? parsedPly.vertexCount : 0,
    stride: QUALITY_PRESETS[state.qualityId].stride,
    qualityId: state.qualityId,
    ewaProfile: EWA_PROFILES[state.ewaProfileId],
    dpr: renderer ? renderer.getPixelRatio() : 1,
    canvasWidth: DOM.canvas.width,
    canvasHeight: DOM.canvas.height,
    sortMs: splatMesh ? Number(splatMesh.lastSortMs.toFixed(2)) : 0,
    environment: ENV_MODE ? envInfo : null,
    depthBits: (() => { try { const gl = DOM.canvas.getContext('webgl2'); return gl ? gl.getParameter(gl.DEPTH_BITS) : 0; } catch { return 0; } })(),
    ewaUniforms: splatMesh ? { antialiased: splatMesh.material.uniforms.uAntialiased.value, filterSize: splatMesh.material.uniforms.uFilterSize.value, maxSceneRadius: splatMesh.material.uniforms.uMaxSceneRadius.value, envFeather: [splatMesh.material.uniforms.uEnvFeather.value.x, splatMesh.material.uniforms.uEnvFeather.value.y] } : null,
    splatDepth: splatMesh ? { depthTest: splatMesh.material.depthTest, depthWrite: splatMesh.material.depthWrite, renderOrder: splatMesh.mesh.renderOrder } : null,
    cameraPosition: camera ? [camera.position.x, camera.position.y, camera.position.z] : null,
    pmremDisposed: envHandle ? envHandle.pmremDisposed : null,
    toneMapping: ENV_MODE ? 'ACESFilmic' : 'NoToneMapping',
    plyComment: state.plyComment,
    provenanceStamp: PROVENANCE.stamp
  })
};

function bootstrap() {
  populateSelectors();
  bindEvents();
  try {
    initThree();
  } catch (err) {
    console.error('[Verdant 3DGS Viewer] Init failed:', err);
    showError(err instanceof Error ? err.message : String(err));
    return;
  }
  loadScene();
  lastFrameTime = performance.now();
  animFrameId = requestAnimationFrame(animate);
}

bootstrap();
