/**
 * Verdant Twin Towers / Twin Diagrid V5 — Main Application Orchestrator
 *
 * Modes (for deterministic phase-by-phase QC comparisons on identical renderer/cameras):
 *   ?mode=baseline  Phase 1: Immutable 500k KSPL baseline only (no patch, no PBR, no PostFX)
 *   ?mode=phase2    Phase 2: Immutable 500k KSPL + V5RP selective refinement patch inside edit masks
 *   ?mode=phase3    Phase 3: Refined 500k KSPL + registered PBR twin diagrid & Fresnel glass
 *   ?mode=phase4    Phase 4: + Poly Haven CC0 HDRI IBL + sky dome + shadows + city/water
 *   ?mode=full      Phase 5/6 (default): Complete V5 with Jolt non-structural destruction, PostFX, WebAudio & adaptive quality
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { V5_META, QUALITY_TIERS, MOODS, EDIT_VOLUMES } from './config-v5.js';
import { fetchWithProgress, parseKspl, applyRefinementPatch } from './kspl-loader.js';
import { GaussianSplatV5 } from './splat-renderer-v5.js';
import { buildTwinDiagridPBR } from './diagrid-pbr-v5.js';
import { buildEnvironmentV5 } from './environment-v5.js';
import { createJoltDestructionV5 } from './jolt-destruction-v5.js';
import { createPostFxV5 } from './postfx-v5.js';
import { createAudioV5 } from './audio-v5.js';

const params = new URLSearchParams(window.location.search);
const RUN_MODE = (params.get('mode') || 'full').toLowerCase();
const IS_PURE_SPLAT = RUN_MODE === 'baseline' || RUN_MODE === 'phase2';
const AUTO_BENCH = params.get('bench') === '1';
const QC_MODE = params.get('qc') === '1';
const FORCED_TIER = (params.get('tier') || '').toLowerCase();
const IBL_FALLBACK_ONLY = params.get('ibl') === 'fallback';
const WATCHDOG_MS = Math.max(500, parseInt(params.get('watchdogMs') || '15000', 10) || 15000);
const IBL_TIMEOUT_MS = Math.max(500, parseInt(params.get('iblTimeoutMs') || '10000', 10) || 10000);

const DOM = {
  app: document.getElementById('app'),
  canvas: document.getElementById('v5-canvas'),
  loader: document.getElementById('loader'),
  loadBar: document.getElementById('load-bar'),
  loadStage: document.getElementById('load-stage'),
  loadMeta: document.getElementById('load-meta'),
  loadWatchdog: document.getElementById('load-watchdog'),
  watchdogMsg: document.getElementById('watchdog-msg'),
  btnFallbackContinue: document.getElementById('btn-fallback-continue'),
  swglNote: document.getElementById('swgl-note'),
  errorBox: document.getElementById('error-box'),
  errorMsg: document.getElementById('error-msg'),
  presetBar: document.getElementById('preset-bar'),
  fpsPill: document.getElementById('fps-pill'),
  fpsVal: document.getElementById('fps-val'),
  tierPill: document.getElementById('tier-pill'),
  splatStat: document.getElementById('splat-stat'),
  joltStat: document.getElementById('jolt-stat'),
  btnTour: document.getElementById('btn-tour'),
  btnResetCam: document.getElementById('btn-reset-cam'),
  btnImpact: document.getElementById('btn-impact'),
  btnRestore: document.getElementById('btn-restore'),
  btnAudio: document.getElementById('btn-audio'),
  btnPostFx: document.getElementById('btn-postfx'),
  btnFps: document.getElementById('btn-fps'),
  btnBench: document.getElementById('btn-bench'),
  btnDrawer: document.getElementById('btn-drawer'),
  btnHelp: document.getElementById('btn-help'),
  btnHelpClose: document.getElementById('btn-help-close'),
  helpDialog: document.getElementById('help-dialog'),
  drawer: document.getElementById('drawer'),
  selQuality: document.getElementById('sel-quality'),
  selMood: document.getElementById('sel-mood'),
  chkPbr: document.getElementById('chk-pbr'),
  chkSplat: document.getElementById('chk-splat'),
  rngExposure: document.getElementById('rng-exposure'),
  exposureVal: document.getElementById('exposure-val'),
  rngSunAz: document.getElementById('rng-sun-az'),
  sunAzVal: document.getElementById('sun-az-val'),
  toast: document.getElementById('toast')
};

let renderer, scene, camera, controls, postFx;
let splatMesh = null;
let parsedKspl = null;
let pbrHandle = null;
let envHandle = null;
let joltHandle = null;
let audio = null;
let camerasConfig = null;
let activeCameraId = 'cam01_hero';

const state = {
  ready: false,
  mode: RUN_MODE,
  autoQuality: true,
  tierId: 'high',
  moodId: 'day',
  postFxEnabled: !IS_PURE_SPLAT,
  fpsVisible: true,
  drawerOpen: false,
  tourActive: false,
  tourTimer: 0,
  tourIdx: 0,
  loadMs: 0,
  firstFrameMs: 0,
  timeSec: 0,
  fps: 0,
  frameTimes: [],
  slowFrameStreak: 0,
  adaptiveCooldown: 0,
  adaptiveCheckAccum: 0,
  swglDetected: false,
  fallbackForced: false,
  stageName: 'Initializing…',
  stageStartMs: performance.now(),
  watchdogTriggered: false,
  hdrAbort: null,
  iblPromise: null,
  structuralBaseline: null,
  lastBench: null,
  consoleErrors: [],
  rafPaused: false
};

let watchdogTimer = null;

function stopWatchdog() {
  if (watchdogTimer) {
    clearInterval(watchdogTimer);
    watchdogTimer = null;
  }
  DOM.loadWatchdog?.classList.add('hidden');
}

function startWatchdog() {
  stopWatchdog();
  watchdogTimer = setInterval(() => {
    if (state.ready) { stopWatchdog(); return; }
    const elapsedMs = performance.now() - state.stageStartMs;
    if (elapsedMs >= WATCHDOG_MS) {
      state.watchdogTriggered = true;
      const secs = (elapsedMs / 1000).toFixed(0);
      if (DOM.watchdogMsg) {
        DOM.watchdogMsg.textContent = `Taking longer than expected at "${state.stageName}" (${secs}s). You can continue immediately with gradient sky & Low tier fallback.`;
      }
      DOM.loadWatchdog?.classList.remove('hidden');
    }
  }, 1000);
}

// Track console errors transparently for in-page QA
const origErr = console.error;
console.error = (...args) => {
  state.consoleErrors.push(args.map((a) => String(a)).join(' ').slice(0, 300));
  origErr(...args);
};

let toastTimer = 0;
function showToast(msg) {
  if (!DOM.toast) return;
  DOM.toast.textContent = msg;
  DOM.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => DOM.toast.classList.remove('show'), 3200);
}

function setProgress(pct, stage, meta = '') {
  if (stage && stage !== state.stageName) {
    state.stageName = stage;
    state.stageStartMs = performance.now();
    DOM.loadWatchdog?.classList.add('hidden');
  }
  if (DOM.loadBar) DOM.loadBar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  if (DOM.loadStage) DOM.loadStage.textContent = stage;
  if (DOM.loadMeta && meta) DOM.loadMeta.textContent = meta;
}

function showFatalError(msg) {
  stopWatchdog();
  if (DOM.loader) DOM.loader.classList.add('done');
  if (DOM.errorMsg) DOM.errorMsg.textContent = msg;
  if (DOM.errorBox) DOM.errorBox.classList.remove('hidden');
}

function syncPostFxButton() {
  if (!DOM.btnPostFx) return;
  const active = Boolean(postFx && postFx.getMode() !== 'off' && state.postFxEnabled && !IS_PURE_SPLAT);
  DOM.btnPostFx.textContent = active ? 'PostFX On' : 'PostFX Off';
  DOM.btnPostFx.setAttribute('aria-pressed', String(active));
  DOM.btnPostFx.classList.toggle('active', active);
}

function updateSwglNotice(show, customMsg = '') {
  if (!DOM.swglNote) return;
  if (!show) {
    DOM.swglNote.classList.add('hidden');
    DOM.swglNote.textContent = '';
    return;
  }
  DOM.swglNote.textContent = customMsg || 'Software GL: Low tier (150k, PostFX off) · Override in Settings';
  DOM.swglNote.classList.remove('hidden');
}

function triggerFallbackMode(reason = 'user') {
  state.fallbackForced = true;
  if (state.hdrAbort) {
    try { state.hdrAbort.abort(); } catch {}
  }
  state.postFxEnabled = false;
  if (renderer && scene && camera) {
    if (!IS_PURE_SPLAT) applyQualityTier('low', false);
    if (envHandle) envHandle.applyMood(state.moodId || 'day', pbrHandle?.mats, splatMesh);
  }
  syncPostFxButton();
  updateSwglNotice(true, reason === 'watchdog'
    ? 'Fallback active (Low tier, gradient sky) — continued after slow stage. Override in Settings.'
    : 'Software GL / fallback active — Low tier (150k splats, PostFX off). Override in Settings.');
  stopWatchdog();
  if (DOM.loader) DOM.loader.classList.add('done');
  showToast('Continuing with fallback (Low tier + gradient sky)');
}

function applyCameraObj(camSpec, syncSort = false) {
  if (!camSpec || !camera || !controls) return;
  activeCameraId = camSpec.id;
  camera.fov = camSpec.fov || 45;
  camera.position.set(camSpec.position[0], camSpec.position[1], camSpec.position[2]);
  controls.target.set(camSpec.target[0], camSpec.target[1], camSpec.target[2]);
  camera.updateProjectionMatrix();
  controls.update();
  if (splatMesh) {
    if (syncSort) splatMesh.sortSync(camera);
    else splatMesh.updateSortAsync(camera, true);
  }
  document.querySelectorAll('.preset-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.cam === camSpec.id);
    b.setAttribute('aria-pressed', String(b.dataset.cam === camSpec.id));
  });
}

function applyQualityTier(tierId, fromAuto = false) {
  const tier = QUALITY_TIERS[tierId] || QUALITY_TIERS.high;
  state.tierId = tier.id;
  if (DOM.selQuality) DOM.selQuality.value = state.autoQuality ? 'auto' : tier.id;
  if (DOM.tierPill) {
    const suffix = state.autoQuality ? (state.swglDetected ? ' · Auto (SW)' : ' · Auto') : '';
    DOM.tierPill.textContent = `${tier.label}${suffix}`;
  }

  const dpr = Math.min(window.devicePixelRatio || 1, tier.maxDpr);
  renderer.setPixelRatio(dpr);
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  const buf = new THREE.Vector2();
  renderer.getDrawingBufferSize(buf);
  if (splatMesh) {
    splatMesh.setViewport(buf.x, buf.y);
    splatMesh.setRatio(IS_PURE_SPLAT ? 1.0 : tier.splatRatio);
    if (!fromAuto) splatMesh.updateSortAsync(camera, true);
  }
  if (postFx) {
    postFx.resize(buf.x, buf.y);
    if (!state.postFxEnabled || IS_PURE_SPLAT) {
      postFx.setMode('off');
    } else {
      postFx.setMode(tier.postfxMode);
    }
    if (splatMesh) {
      splatMesh.material.uniforms.uLinearOut.value = postFx.getMode() === 'off' ? 0.0 : 1.0;
    }
  }
  syncPostFxButton();
  if (envHandle) {
    envHandle.setShadows(tier.shadows && !IS_PURE_SPLAT, tier.shadowMapSize);
  }
  if (DOM.splatStat && splatMesh) {
    DOM.splatStat.textContent = `${Math.round(splatMesh.totalCount * (IS_PURE_SPLAT ? 1.0 : tier.splatRatio)).toLocaleString()}`;
  }
}

function resizeAll() {
  if (!renderer || !camera) return;
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  applyQualityTier(state.tierId, true);
}

function renderOneFrame() {
  if (postFx && !IS_PURE_SPLAT) {
    postFx.render(scene, camera);
  } else {
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
  }
}

function updateJoltHud() {
  if (!DOM.joltStat || !joltHandle) return;
  const s = joltHandle.getStats();
  DOM.joltStat.textContent = s.joltReady ? `${s.debrisCount}/${s.maxDebrisCap} debris` : 'standby';
}

function initThree() {
  const gl = DOM.canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    depth: true,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true
  });
  if (!gl) throw new Error('WebGL2 is required for Twin Diagrid V5.');

  renderer = new THREE.WebGLRenderer({
    canvas: DOM.canvas,
    context: gl,
    antialias: false,
    alpha: false,
    preserveDrawingBuffer: true
  });
  if (String(THREE.REVISION) !== V5_META.threeRevision) {
    console.warn(`[V5] Expected Three.js r${V5_META.threeRevision}, got r${THREE.REVISION}`);
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = IS_PURE_SPLAT ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = MOODS.day.exposure;
  renderer.shadowMap.enabled = !IS_PURE_SPLAT;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0xaac8e2, 1.0);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(45, window.innerWidth / Math.max(1, window.innerHeight), 1.0, 4800.0);

  controls = new OrbitControls(camera, DOM.canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.minDistance = 28;
  controls.maxDistance = 1200;
  controls.addEventListener('start', () => {
    if (state.tourActive) { state.tourActive = false; updateTourBtn(); }
    if (audio) audio.unlock();
  });

  postFx = createPostFxV5(renderer, window.innerWidth, window.innerHeight);
  postFx.setMode(IS_PURE_SPLAT ? 'off' : 'full');
  audio = createAudioV5();
}

function updateTourBtn() {
  if (!DOM.btnTour) return;
  DOM.btnTour.textContent = state.tourActive ? 'Stop Tour' : 'Play Tour';
  DOM.btnTour.setAttribute('aria-pressed', String(state.tourActive));
  DOM.btnTour.classList.toggle('active', state.tourActive);
}

function buildPresetButtons() {
  if (!DOM.presetBar || !camerasConfig) return;
  DOM.presetBar.innerHTML = '';
  for (const c of camerasConfig.cameras) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip preset-btn';
    b.dataset.cam = c.id;
    b.textContent = c.label;
    b.title = c.role;
    b.setAttribute('aria-pressed', String(c.id === activeCameraId));
    b.addEventListener('click', () => {
      audio?.unlock(); audio?.playClick(1.0);
      state.tourActive = false; updateTourBtn();
      applyCameraObj(c, false);
    });
    DOM.presetBar.appendChild(b);
  }
}

const moveKeys = new Set();
function bindUI() {
  window.addEventListener('resize', resizeAll);
  window.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
      moveKeys.add(e.code);
      return;
    }
    if (e.key === 'r' || e.key === 'R') DOM.btnResetCam?.click();
    else if (e.key === 'h' || e.key === 'H') DOM.btnFps?.click();
    else if (e.key === '?') DOM.btnHelp?.click();
    else if (e.key === 'm' || e.key === 'M') DOM.btnAudio?.click();
  });
  window.addEventListener('keyup', (e) => moveKeys.delete(e.code));
  window.addEventListener('blur', () => moveKeys.clear());

  DOM.btnTour?.addEventListener('click', () => {
    audio?.unlock(); audio?.playClick(1.1);
    state.tourActive = !state.tourActive;
    state.tourTimer = 0;
    state.tourIdx = 0;
    updateTourBtn();
    if (state.tourActive && camerasConfig) {
      applyCameraObj(camerasConfig.cameras[0], false);
      showToast('Cinematic 9-view tour started');
    }
  });

  DOM.btnResetCam?.addEventListener('click', () => {
    audio?.unlock(); audio?.playClick(0.9);
    state.tourActive = false; updateTourBtn();
    if (camerasConfig) applyCameraObj(camerasConfig.cameras[0], true);
  });

  DOM.btnImpact?.addEventListener('click', async () => {
    audio?.unlock();
    if (!joltHandle) return;
    showToast('Triggering non-structural Jolt impact…');
    const res = await joltHandle.triggerImpact({ x: 0, y: 3.5, z: 88 });
    if (res.ok) showToast(`Impact #${res.impactCount}: ${res.activated} props, ${res.debrisCount}/${64} shards (structure intact)`);
    else showToast(`Jolt unavailable: ${res.error}`);
    updateJoltHud();
  });

  DOM.btnRestore?.addEventListener('click', () => {
    audio?.unlock();
    if (!joltHandle) return;
    joltHandle.reset();
    showToast('Plaza props restored to pristine baseline');
    updateJoltHud();
  });

  DOM.btnAudio?.addEventListener('click', () => {
    const wasUnlocked = audio?.isUnlocked();
    const ok = audio?.unlock();
    if (!ok) {
      DOM.btnAudio.textContent = 'Audio N/A';
      return;
    }
    const muted = wasUnlocked ? audio.toggleMute() : audio.isMuted();
    DOM.btnAudio.textContent = muted ? 'Muted' : 'Sound On';
    DOM.btnAudio.setAttribute('aria-pressed', String(!muted));
    DOM.btnAudio.classList.toggle('active', !muted);
    if (!muted) audio?.playClick(1.2);
  });

  DOM.btnFallbackContinue?.addEventListener('click', () => {
    triggerFallbackMode('watchdog');
  });

  DOM.btnPostFx?.addEventListener('click', () => {
    audio?.unlock(); audio?.playClick(1.0);
    state.postFxEnabled = !state.postFxEnabled;
    applyQualityTier(state.tierId, true);
  });

  DOM.btnFps?.addEventListener('click', () => {
    state.fpsVisible = !state.fpsVisible;
    DOM.fpsPill?.classList.toggle('hidden', !state.fpsVisible);
    DOM.btnFps.setAttribute('aria-pressed', String(state.fpsVisible));
  });

  DOM.btnDrawer?.addEventListener('click', () => {
    audio?.unlock(); audio?.playClick(1.0);
    state.drawerOpen = !state.drawerOpen;
    DOM.drawer?.classList.toggle('hidden', !state.drawerOpen);
    DOM.btnDrawer.setAttribute('aria-pressed', String(state.drawerOpen));
  });

  DOM.selQuality?.addEventListener('change', (e) => {
    const v = e.target.value;
    state.frameTimes.length = 0;
    state.slowFrameStreak = 0;
    if (v === 'auto') {
      state.autoQuality = true;
      const targetTier = state.swglDetected ? 'low' : 'high';
      state.postFxEnabled = targetTier !== 'low' && !IS_PURE_SPLAT;
      applyQualityTier(targetTier);
      updateSwglNotice(state.swglDetected);
      showToast(state.swglDetected ? 'Adaptive Auto (Software GL → Low tier)' : 'Adaptive quality enabled (Auto)');
    } else {
      state.autoQuality = false;
      state.fallbackForced = false;
      state.postFxEnabled = v !== 'low' && !IS_PURE_SPLAT;
      applyQualityTier(v);
      updateSwglNotice(false);
      showToast(`Quality locked: ${QUALITY_TIERS[v]?.label || v}`);
      // Lazily load HDRI/PMREM if user manually steps up from Low/fallback
      if (envHandle && (v === 'high' || v === 'medium') && !envHandle.getInfo().pmremActive) {
        startBackgroundIbl({ useHdr: QUALITY_TIERS[v].useHdr, skipPmrem: false });
      }
    }
  });

  DOM.selMood?.addEventListener('change', (e) => {
    const k = e.target.value;
    state.moodId = k;
    const m = envHandle?.applyMood(k, pbrHandle?.mats, splatMesh);
    if (m && postFx) {
      postFx.setExposure(m.exposure);
      renderer.toneMappingExposure = m.exposure;
      if (DOM.rngExposure) DOM.rngExposure.value = String(m.exposure);
      if (DOM.exposureVal) DOM.exposureVal.textContent = m.exposure.toFixed(2);
    }
  });

  DOM.chkPbr?.addEventListener('change', (e) => {
    if (pbrHandle) pbrHandle.root.visible = e.target.checked;
  });

  DOM.chkSplat?.addEventListener('change', (e) => {
    if (splatMesh) splatMesh.mesh.visible = e.target.checked;
  });

  DOM.rngExposure?.addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (postFx) postFx.setExposure(v);
    renderer.toneMappingExposure = v;
    if (DOM.exposureVal) DOM.exposureVal.textContent = v.toFixed(2);
  });

  DOM.rngSunAz?.addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    envHandle?.setSunAzimuth(v);
    if (DOM.sunAzVal) DOM.sunAzVal.textContent = `${v}°`;
  });

  DOM.btnHelp?.addEventListener('click', () => {
    if (DOM.helpDialog?.showModal) DOM.helpDialog.showModal();
    else DOM.helpDialog?.classList.remove('hidden');
  });
  DOM.btnHelpClose?.addEventListener('click', () => {
    if (DOM.helpDialog?.close) DOM.helpDialog.close();
    else DOM.helpDialog?.classList.add('hidden');
  });

  DOM.btnBench?.addEventListener('click', async () => {
    showToast('Running 3-tier FPS benchmark…');
    const gpu = getRendererInfo();
    const res = await runBenchmark(gpu.isSoftware ? 4 : 18, { readback: gpu.isSoftware });
    showToast(`Bench done: High ${res.tiers.high.fps_mean} / Med ${res.tiers.medium.fps_mean} / Low ${res.tiers.low.fps_mean} FPS`);
  });
}

function getRendererInfo() {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const unmasked = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  const vendor = ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
  return {
    renderer: String(unmasked || 'unknown'),
    vendor: String(vendor || 'unknown'),
    isSoftware: /swiftshader|llvmpipe|software|basic render/i.test(String(unmasked || ''))
  };
}

function startBackgroundIbl({ useHdr = true, skipPmrem = false } = {}) {
  if (!envHandle || IBL_FALLBACK_ONLY) return Promise.resolve(envHandle?.getInfo() || null);
  if (state.hdrAbort) {
    try { state.hdrAbort.abort(); } catch {}
  }
  const ctrl = new AbortController();
  state.hdrAbort = ctrl;
  const p = envHandle.loadPolyHavenIbl(useHdr, {
    timeoutMs: IBL_TIMEOUT_MS,
    skyTimeoutMs: Math.min(IBL_TIMEOUT_MS, 8000),
    signal: ctrl.signal,
    skipPmrem
  }).then((info) => {
    if (info?.hdrLoaded || info?.skyLoaded) {
      envHandle.applyMood(state.moodId || 'day', pbrHandle?.mats, splatMesh);
      state.dirty = true;
    }
    return info;
  }).catch((err) => {
    console.warn('[V5 IBL] Background load fallback:', err);
    return envHandle?.getInfo() || null;
  });
  state.iblPromise = p;
  return p;
}

async function runBenchmark(sampleFrames = 18, { readback = false } = {}) {
  const prevTier = state.tierId;
  const prevAuto = state.autoQuality;
  const prevPaused = state.rafPaused;
  const prevPostFx = state.postFxEnabled;
  state.autoQuality = false;
  state.rafPaused = true;

  const gpu = getRendererInfo();
  const gl = renderer.getContext();
  const px = readback ? new Uint8Array(4) : null;
  const results = {};
  for (const tid of ['high', 'medium', 'low']) {
    state.postFxEnabled = tid !== 'low' && !IS_PURE_SPLAT;
    applyQualityTier(tid);
    splatMesh?.sortSync(camera);
    // Warmup frame(s)
    const warmups = gpu.isSoftware ? 1 : 3;
    for (let w = 0; w < warmups; w++) {
      renderOneFrame();
      if (readback) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      else gl.finish();
    }
    const dts = [];
    for (let i = 0; i < sampleFrames; i++) {
      const t0 = performance.now();
      renderOneFrame();
      if (readback) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      else gl.finish();
      dts.push(performance.now() - t0);
      await new Promise((r) => setTimeout(r, 0));
    }
    dts.sort((a, b) => a - b);
    const mean = dts.reduce((a, b) => a + b, 0) / dts.length;
    const p50 = dts[Math.floor(dts.length * 0.5)];
    const p95 = dts[Math.floor(dts.length * 0.95)];
    results[tid] = {
      target_fps: QUALITY_TIERS[tid].targetFps,
      splat_count: Math.round(splatMesh.totalCount * QUALITY_TIERS[tid].splatRatio),
      dpr: renderer.getPixelRatio(),
      postfx: postFx.getMode(),
      shadows: envHandle ? envHandle.getInfo().shadowsEnabled : false,
      samples: dts.length,
      sync_method: readback ? 'readPixels_1x1' : 'gl_finish',
      frame_mean_ms: Number(mean.toFixed(2)),
      frame_p50_ms: Number(p50.toFixed(2)),
      frame_p95_ms: Number(p95.toFixed(2)),
      fps_mean: Number((1000 / Math.max(0.01, mean)).toFixed(2)),
      fps_1pct_low: Number((1000 / Math.max(0.01, dts[dts.length - 1])).toFixed(2))
    };
  }

  state.autoQuality = prevAuto;
  state.postFxEnabled = prevPostFx;
  state.tierId = prevTier;
  state.rafPaused = prevPaused;
  applyQualityTier(prevTier);

  const report = {
    schema: 'verdant-v5-bench-v1',
    timestamp_utc: new Date().toISOString(),
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    gpu,
    note: gpu.isSoftware
      ? (readback
        ? 'HEADLESS SOFTWARE RENDERER (SwiftShader/llvmpipe) measured with 1x1 readPixels sync — reflects TRUE CPU rasterization cost, NOT hardware GPU FPS.'
        : 'HEADLESS SOFTWARE RENDERER (SwiftShader/llvmpipe) — gl.finish() submit timing is NOT representative of hardware GPU.')
      : 'Hardware WebGL2 renderer measured.',
    tiers: results
  };
  state.lastBench = report;
  return report;
}

async function bootstrap() {
  const tStart = performance.now();
  startWatchdog();
  try {
    setProgress(5, 'Initializing Three.js r188 WebGL2…', `Mode: ${RUN_MODE}`);
    initThree();
    bindUI();

    const gpuInfo = getRendererInfo();
    state.swglDetected = Boolean(gpuInfo.isSoftware);

    // Load fixed 9-camera definition
    const camRes = await fetch('./cameras.json');
    if (!camRes.ok) throw new Error(`HTTP ${camRes.status} loading cameras.json`);
    camerasConfig = await camRes.json();
    buildPresetButtons();

    // Load immutable V4 500k KSPL baseline
    setProgress(15, 'Streaming immutable V4 500k KSPL baseline…', '0.0 / 9.54 MiB');
    const ksplBuf = await fetchWithProgress(V5_META.baselineUrl, ({ loaded, total, pct }) => {
      setProgress(15 + pct * 0.45, 'Streaming immutable V4 500k KSPL baseline…',
        `${(loaded / 1048576).toFixed(2)} / ${(total / 1048576).toFixed(2)} MiB (${Math.round(pct)}%)`);
    });
    parsedKspl = parseKspl(ksplBuf);

    // Phase 2+: Apply registered refinement patch ONLY inside edit volumes (baseline file stays bit-identical!)
    if (RUN_MODE !== 'baseline') {
      try {
        const pRes = await fetch(V5_META.refinementPatchUrl);
        if (pRes.ok) {
          const pBuf = await pRes.arrayBuffer();
          const n = applyRefinementPatch(parsedKspl, pBuf);
          console.info(`[V5] Applied V5RP refinement patch: ${n} interior splats refined (exterior 100% untouched).`);
        }
      } catch (err) {
        console.warn('[V5] Refinement patch skipped:', err);
      }
    }

    setProgress(68, 'Uploading 500,000 Gaussians to GPU textures…', '1024×489 RGBA');
    splatMesh = new GaussianSplatV5(parsedKspl);
    scene.add(splatMesh.mesh);

    // Phase 3+: Registered PBR Twin Diagrid + Fresnel Glass + 7-tier Podium
    if (RUN_MODE === 'phase3' || RUN_MODE === 'phase4' || RUN_MODE === 'phase5' || RUN_MODE === 'full') {
      setProgress(78, 'Building registered PBR twin diagrid & curved glass…', '1.32:1 oval · 1 skybridge · 7 tiers');
      pbrHandle = buildTwinDiagridPBR();
      scene.add(pbrHandle.root);
      state.structuralBaseline = pbrHandle.getStructuralSnapshot();
      // Hybrid core cutout inside tower radius prevents double-tower ghosting against PBR facade
      splatMesh.setHybridMask({ opacity: 0.70, coreMinR: 86.0, coreFadeR: 138.0, groundCut: 2.2 });
    } else {
      // Pure Phase 1 / Phase 2 splat mode: NO core mask, full 100% splats
      splatMesh.setHybridMask({ opacity: 1.0, coreMinR: 0.0, coreFadeR: 0.0, groundCut: 0.0 });
      splatMesh.material.uniforms.uLinearOut.value = 0.0;
      splatMesh.material.uniforms.uFogDensity.value = 0.0;
    }

    // Phase 4+: Build instant gradient sky + lights FIRST (ZERO network/PMREM blocking before first frame!)
    if (RUN_MODE === 'phase4' || RUN_MODE === 'phase5' || RUN_MODE === 'full') {
      setProgress(86, 'Preparing sky gradient & lighting rig…', 'Non-blocking CC0 IBL will apply when ready');
      envHandle = buildEnvironmentV5(scene, renderer, { onAssetReady: () => { state.dirty = true; } });
      envHandle.applyMood('day', pbrHandle?.mats, splatMesh);
    } else if (RUN_MODE === 'phase3') {
      const hemi = new THREE.HemisphereLight(0xdff0ff, 0x627364, 1.05);
      const dir = new THREE.DirectionalLight(0xfff5e0, 1.6);
      dir.position.set(140, 225, 115);
      scene.add(hemi, dir);
      splatMesh.material.uniforms.uLinearOut.value = 1.0;
      postFx.setMode('lite');
    }

    // Phase 5/6: Non-structural Jolt plaza props (WASM lazy-initialized on trigger or test call)
    if (RUN_MODE === 'phase5' || RUN_MODE === 'full') {
      joltHandle = createJoltDestructionV5(scene, audio);
      updateJoltHud();
    }

    // Pick safe initial quality tier BEFORE first frame so software GL never freezes the tab
    let initialTier = 'high';
    if (IS_PURE_SPLAT) {
      initialTier = 'high';
      state.autoQuality = false;
      state.postFxEnabled = false;
    } else if (FORCED_TIER && QUALITY_TIERS[FORCED_TIER]) {
      initialTier = FORCED_TIER;
      state.autoQuality = false;
      state.postFxEnabled = initialTier !== 'low';
    } else if (state.fallbackForced) {
      initialTier = 'low';
      state.postFxEnabled = false;
    } else if (state.swglDetected && !QC_MODE) {
      initialTier = 'low';
      state.autoQuality = true;
      state.postFxEnabled = false;
      updateSwglNotice(true);
    } else {
      initialTier = 'high';
      state.autoQuality = true;
      state.postFxEnabled = true;
    }

    // Initial deterministic framing at cam01_hero (yield once so loader text paints before first WebGL draw)
    const activeSplats = Math.round(splatMesh.totalCount * (IS_PURE_SPLAT ? 1.0 : QUALITY_TIERS[initialTier].splatRatio));
    setProgress(94, 'Rendering first frame…', `${initialTier} tier · ${activeSplats.toLocaleString()} splats`);
    await new Promise((r) => setTimeout(r, 0));

    if (QC_MODE) {
      state.rafPaused = true;
      applyCameraObj(camerasConfig.cameras[0], false);
      applyQualityTier(initialTier, true);
      splatMesh.sortSync(camera);
    } else {
      applyCameraObj(camerasConfig.cameras[0], false);
      applyQualityTier(initialTier, true);
      splatMesh.sortSync(camera);
      renderOneFrame();
      state.firstFrameMs = performance.now() - tStart;
    }

    state.loadMs = performance.now() - tStart;
    state.ready = true;
    stopWatchdog();
    DOM.app.dataset.ready = 'true';
    DOM.app.dataset.mode = RUN_MODE;
    DOM.app.dataset.tier = state.tierId;
    if (DOM.splatStat) DOM.splatStat.textContent = `${activeSplats.toLocaleString()}`;
    setProgress(100, 'Ready', `${(state.loadMs / 1000).toFixed(2)}s`);
    setTimeout(() => DOM.loader?.classList.add('done'), 120);
    if (state.swglDetected && !IS_PURE_SPLAT && !FORCED_TIER && !QC_MODE) {
      showToast('Software GL detected: started on Low tier (150k splats, PostFX off). Override in Settings.');
    }

    // Load Poly Haven CC0 sky + HDRI/PMREM strictly AFTER first frame in background (never blocks tab!)
    if ((RUN_MODE === 'phase4' || RUN_MODE === 'phase5' || RUN_MODE === 'full') && !IBL_FALLBACK_ONLY && !state.fallbackForced) {
      const deferHdr = state.swglDetected && initialTier === 'low';
      const schedule = () => {
        if (state.fallbackForced) return;
        startBackgroundIbl({ useHdr: !deferHdr && QUALITY_TIERS[initialTier].useHdr, skipPmrem: deferHdr });
      };
      if (QC_MODE) schedule();
      else setTimeout(schedule, 60);
    }

    // Expose deterministic QC / automation API
    window.__V5__ = {
      meta: V5_META,
      getMode: () => RUN_MODE,
      isReady: () => state.ready,
      getCameras: () => camerasConfig.cameras,
      getEditVolumes: () => EDIT_VOLUMES,
      getConsoleErrors: () => [...state.consoleErrors],
      setUiHidden: (h) => DOM.app.classList.toggle('capture-clean', Boolean(h)),
      setPauseLoop: (p) => { state.rafPaused = Boolean(p); },
      getIblPromise: () => state.iblPromise || Promise.resolve(envHandle?.getInfo() || null),
      loadIbl: (opts) => startBackgroundIbl(opts),
      triggerFallback: (reason = 'manual') => triggerFallbackMode(reason),
      getFirstFrameMs: () => Math.round(state.firstFrameMs),
      setCameraById: (id, sync = true) => {
        const c = camerasConfig.cameras.find((x) => x.id === id);
        if (!c) throw new Error(`Unknown camera: ${id}`);
        applyCameraObj(c, sync);
        renderOneFrame();
        return c;
      },
      setCameraRaw: (pos, target, fov = 45) => {
        applyCameraObj({ id: 'custom', position: pos, target, fov }, true);
        renderOneFrame();
      },
      setSizeExact: (w, h) => {
        renderer.setPixelRatio(1);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        splatMesh?.setViewport(w, h);
        postFx?.resize(w, h);
        renderOneFrame();
      },
      setLayerVisible: ({ splat, pbr, env, jolt } = {}) => {
        if (typeof splat === 'boolean' && splatMesh) splatMesh.mesh.visible = splat;
        if (typeof pbr === 'boolean' && pbrHandle) pbrHandle.root.visible = pbr;
        if (typeof env === 'boolean' && envHandle) envHandle.group.visible = env;
        if (typeof jolt === 'boolean' && joltHandle) joltHandle.group.visible = jolt;
        renderOneFrame();
      },
      setQualityTier: (tid) => {
        state.autoQuality = false;
        state.postFxEnabled = tid !== 'low' && !IS_PURE_SPLAT;
        applyQualityTier(tid);
        renderOneFrame();
      },
      setPostFxMode: (m) => { state.postFxEnabled = m !== 'off'; postFx?.setMode(m); syncPostFxButton(); renderOneFrame(); },
      setMood: (k) => { const m = envHandle?.applyMood(k, pbrHandle?.mats, splatMesh); if (m) postFx?.setExposure(m.exposure); renderOneFrame(); },
      projectBox: (minPt, maxPt) => {
        const pts = [];
        for (const x of [minPt[0], maxPt[0]]) {
          for (const y of [minPt[1], maxPt[1]]) {
            for (const z of [minPt[2], maxPt[2]]) {
              const v = new THREE.Vector3(x, y, z).project(camera);
              pts.push([v.x, v.y, v.z]);
            }
          }
        }
        return pts;
      },
      getStructuralIntegrity: () => {
        if (!pbrHandle || !state.structuralBaseline) return { checked: false };
        const cur = pbrHandle.getStructuralSnapshot();
        let maxPosDelta = 0, maxQuatDelta = 0, count = 0;
        for (const [k, b] of Object.entries(state.structuralBaseline)) {
          const c = cur[k];
          if (!c) continue;
          count++;
          const dp = Math.hypot(c.p[0] - b.p[0], c.p[1] - b.p[1], c.p[2] - b.p[2]);
          const dq = Math.hypot(c.q[0] - b.q[0], c.q[1] - b.q[1], c.q[2] - b.q[2], c.q[3] - b.q[3]);
          if (dp > maxPosDelta) maxPosDelta = dp;
          if (dq > maxQuatDelta) maxQuatDelta = dq;
        }
        return { checked: true, structuralNodes: count, maxPosDelta, maxQuatDelta, intact: maxPosDelta === 0 && maxQuatDelta === 0 };
      },
      initJolt: async () => joltHandle ? joltHandle.ensureInit() : false,
      triggerImpact: async (origin) => joltHandle ? joltHandle.triggerImpact(origin) : { ok: false },
      stepJolt: (dt = 0.016, steps = 1) => {
        if (!joltHandle) return;
        for (let i = 0; i < steps; i++) joltHandle.step(dt);
        renderOneFrame();
      },
      resetJolt: () => {
        const r = joltHandle ? joltHandle.reset() : { ok: false };
        renderOneFrame();
        return r;
      },
      getJoltStats: () => joltHandle ? joltHandle.getStats() : null,
      getAudioState: () => audio ? { unlocked: audio.isUnlocked(), muted: audio.isMuted() } : null,
      getTelemetry: () => ({
        ready: state.ready,
        mode: RUN_MODE,
        threeRevision: THREE.REVISION,
        splatsTotal: splatMesh ? splatMesh.totalCount : 0,
        splatsActive: splatMesh ? splatMesh.activeCount : 0,
        patchedCount: parsedKspl ? parsedKspl.patchedCount : 0,
        tierId: state.tierId,
        autoQuality: state.autoQuality,
        swglDetected: state.swglDetected,
        fallbackForced: state.fallbackForced,
        watchdogTriggered: state.watchdogTriggered,
        moodId: state.moodId,
        postFx: postFx ? postFx.getMode() : 'off',
        env: envHandle ? envHandle.getInfo() : null,
        pbr: pbrHandle ? pbrHandle.stats : null,
        jolt: joltHandle ? joltHandle.getStats() : null,
        audio: audio ? { unlocked: audio.isUnlocked(), muted: audio.isMuted() } : null,
        gpu: getRendererInfo(),
        firstFrameMs: Math.round(state.firstFrameMs),
        loadMs: Math.round(state.loadMs),
        fps: Number(state.fps.toFixed(2)),
        consoleErrors: [...state.consoleErrors]
      }),
      runBenchmark
    };

    if (AUTO_BENCH) {
      const b = await runBenchmark(gpuInfo.isSoftware ? 4 : 15, { readback: gpuInfo.isSoftware });
      const pre = document.createElement('pre');
      pre.id = 'bench-result';
      pre.style.cssText = 'position:fixed;inset:12px;z-index:99;background:rgba(4,12,20,.94);color:#c8f4e2;padding:16px;overflow:auto;font:12px/1.5 ui-monospace,monospace;border-radius:12px;';
      pre.textContent = JSON.stringify(b, null, 2);
      document.body.appendChild(pre);
    }

    // Start render loop with WebGL2 fenceSync backpressure (max 1 GPU frame in flight)
    // Prevents software GL (SwiftShader/llvmpipe) from queuing hundreds of multi-second frames!
    const gl = renderer.getContext();
    const canFence = typeof gl.fenceSync === 'function' && typeof gl.clientWaitSync === 'function';
    let pendingFence = null;
    let fenceSubmitNow = 0;
    let lastNow = performance.now();
    let fpsFrames = 0;
    let fpsClock = lastNow;
    let lastRenderDoneNow = lastNow;
    state.dirty = true;
    const markDirty = () => { state.dirty = true; };

    controls.addEventListener('change', markDirty);
    window.addEventListener('resize', markDirty);
    window.addEventListener('pointerdown', markDirty, { passive: true });
    window.addEventListener('wheel', markDirty, { passive: true });
    window.addEventListener('keydown', markDirty);
    [DOM.selQuality, DOM.selMood, DOM.chkPbr, DOM.chkSplat, DOM.rngExposure, DOM.rngSunAz].forEach((el) => {
      el?.addEventListener('input', markDirty);
      el?.addEventListener('change', markDirty);
    });
    [DOM.btnPostFx, DOM.btnResetCam, DOM.btnImpact, DOM.btnRestore, DOM.btnTour].forEach((el) => {
      el?.addEventListener('click', markDirty);
    });

    function degradeForSlowFrame(effectiveDt) {
      if (!state.autoQuality || IS_PURE_SPLAT || state.fallbackForced) return;
      if (effectiveDt > 1200 && state.tierId !== 'low') {
        state.postFxEnabled = false;
        applyQualityTier('low');
        state.adaptiveCooldown = 5.0;
        state.frameTimes.length = 0;
        state.slowFrameStreak = 0;
        state.dirty = true;
        showToast('Slow frame detected — switched to Low tier');
      } else if (effectiveDt > 450 && state.tierId === 'high') {
        applyQualityTier('medium');
        state.adaptiveCooldown = 3.5;
        state.frameTimes.length = 0;
        state.slowFrameStreak = 0;
        state.dirty = true;
      } else if (effectiveDt > 120) {
        state.slowFrameStreak++;
        if (state.slowFrameStreak >= 3 && state.tierId !== 'low') {
          const next = state.tierId === 'high' ? 'medium' : 'low';
          if (next === 'low') state.postFxEnabled = false;
          applyQualityTier(next);
          state.adaptiveCooldown = 3.5;
          state.frameTimes.length = 0;
          state.slowFrameStreak = 0;
          state.dirty = true;
        }
      } else {
        state.slowFrameStreak = 0;
      }
    }

    function recordCompletedFrame(gpuMs, now) {
      if (gpuMs > 0 && gpuMs < 60000) {
        state.frameTimes.push(gpuMs);
        if (state.frameTimes.length > 90) state.frameTimes.shift();
      }
      degradeForSlowFrame(gpuMs);
      fpsFrames++;
      lastRenderDoneNow = now;
      const elapsed = now - fpsClock;
      if (elapsed >= 550 || (state.swglDetected && fpsFrames >= 1)) {
        state.fps = state.swglDetected
          ? (1000 / Math.max(1, gpuMs))
          : (fpsFrames * 1000) / Math.max(1, elapsed);
        if (DOM.fpsVal) {
          DOM.fpsVal.textContent = `${state.fps >= 10 ? state.fps.toFixed(0) : state.fps.toFixed(1)} FPS`;
        }
        fpsFrames = 0;
        fpsClock = now;
        updateJoltHud();

        // Steady-state adaptive governor (never auto-promote on software GL)
        if (state.autoQuality && !IS_PURE_SPLAT && state.frameTimes.length >= 24) {
          state.adaptiveCooldown = Math.max(0, state.adaptiveCooldown - 0.55);
          if (state.adaptiveCooldown <= 0) {
            const meanMs = state.frameTimes.reduce((a, b) => a + b, 0) / state.frameTimes.length;
            const curFps = 1000 / Math.max(0.1, meanMs);
            if (curFps < 26 && state.tierId !== 'low') {
              state.postFxEnabled = false;
              applyQualityTier('low');
              state.adaptiveCooldown = 3.5;
              state.frameTimes.length = 0;
              state.dirty = true;
            } else if (curFps < 42 && state.tierId === 'high') {
              applyQualityTier('medium');
              state.adaptiveCooldown = 3.5;
              state.frameTimes.length = 0;
              state.dirty = true;
            } else if (!state.swglDetected && curFps > 57 && state.tierId === 'medium') {
              applyQualityTier('high');
              state.adaptiveCooldown = 5.0;
              state.frameTimes.length = 0;
              state.dirty = true;
            }
          }
        }
      }
    }

    function animate(now) {
      requestAnimationFrame(animate);
      const rawDt = now - lastNow;
      lastNow = now;
      if (state.rafPaused) return;

      // 1) Non-blocking poll of previous GPU frame fence (max 1 frame in flight!)
      if (pendingFence) {
        const res = gl.clientWaitSync(pendingFence, 0, 0);
        if (res === gl.TIMEOUT_EXPIRED) {
          // GPU still rasterizing previous frame — skip submitting a new one so tab stays responsive!
          return;
        }
        gl.deleteSync(pendingFence);
        pendingFence = null;
        recordCompletedFrame(now - fenceSubmitNow, now);
      }

      const dt = Math.min(0.05, Math.max(0.001, rawDt * 0.001));
      state.timeSec += dt;

      if (state.tourActive && camerasConfig) {
        state.dirty = true;
        state.tourTimer += dt;
        if (state.tourTimer >= 4.2) {
          state.tourTimer = 0;
          state.tourIdx = (state.tourIdx + 1) % camerasConfig.cameras.length;
          applyCameraObj(camerasConfig.cameras[state.tourIdx], false);
        }
      }

      if (moveKeys.size) {
        state.dirty = true;
        const sp = (moveKeys.has('ShiftLeft') || moveKeys.has('ShiftRight') ? 190 : 75) * dt;
        const f = new THREE.Vector3(); camera.getWorldDirection(f);
        const r = new THREE.Vector3().crossVectors(f, camera.up).normalize();
        const m = new THREE.Vector3();
        if (moveKeys.has('KeyW')) m.add(f);
        if (moveKeys.has('KeyS')) m.sub(f);
        if (moveKeys.has('KeyD')) m.add(r);
        if (moveKeys.has('KeyA')) m.sub(r);
        if (moveKeys.has('KeyE')) m.y += 1;
        if (moveKeys.has('KeyQ')) m.y -= 1;
        if (m.lengthSq()) {
          m.normalize().multiplyScalar(sp);
          camera.position.add(m);
          controls.target.add(m);
        }
      }

      controls.update();
      envHandle?.update(dt, state.timeSec);
      const joltStats = joltHandle ? joltHandle.getStats() : null;
      if (joltStats && joltStats.activeDynamicBodies > 0) state.dirty = true;
      joltHandle?.step(dt);
      splatMesh?.updateSortAsync(camera, false);

      // 2) On software GL, avoid burning 100% CPU when idle (redraw on demand or every ~2.5s)
      if (state.swglDetected && !state.dirty && (now - lastRenderDoneNow < 2500)) {
        return;
      }
      state.dirty = false;

      const submitStart = performance.now();
      renderOneFrame();
      if (canFence) {
        pendingFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        fenceSubmitNow = submitStart;
      } else {
        recordCompletedFrame(Math.max(rawDt, performance.now() - submitStart), now);
      }
    }
    requestAnimationFrame(animate);
  } catch (err) {
    console.error('[V5 Bootstrap Error]', err);
    showFatalError(err instanceof Error ? err.message : String(err));
  }
}

bootstrap();
