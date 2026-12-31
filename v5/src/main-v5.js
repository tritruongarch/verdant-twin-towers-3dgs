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

const DOM = {
  app: document.getElementById('app'),
  canvas: document.getElementById('v5-canvas'),
  loader: document.getElementById('loader'),
  loadBar: document.getElementById('load-bar'),
  loadStage: document.getElementById('load-stage'),
  loadMeta: document.getElementById('load-meta'),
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
  timeSec: 0,
  fps: 0,
  frameTimes: [],
  adaptiveCooldown: 0,
  adaptiveCheckAccum: 0,
  structuralBaseline: null,
  lastBench: null,
  consoleErrors: [],
  rafPaused: false
};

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
  toastTimer = setTimeout(() => DOM.toast.classList.remove('show'), 2600);
}

function setProgress(pct, stage, meta = '') {
  if (DOM.loadBar) DOM.loadBar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  if (DOM.loadStage) DOM.loadStage.textContent = stage;
  if (DOM.loadMeta && meta) DOM.loadMeta.textContent = meta;
}

function showFatalError(msg) {
  if (DOM.loader) DOM.loader.classList.add('done');
  if (DOM.errorMsg) DOM.errorMsg.textContent = msg;
  if (DOM.errorBox) DOM.errorBox.classList.remove('hidden');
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
  if (DOM.tierPill) DOM.tierPill.textContent = `${tier.label}${state.autoQuality ? ' · Auto' : ''}`;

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

  DOM.btnPostFx?.addEventListener('click', () => {
    audio?.unlock(); audio?.playClick(1.0);
    state.postFxEnabled = !state.postFxEnabled;
    DOM.btnPostFx.textContent = state.postFxEnabled ? 'PostFX On' : 'PostFX Off';
    DOM.btnPostFx.setAttribute('aria-pressed', String(state.postFxEnabled));
    DOM.btnPostFx.classList.toggle('active', state.postFxEnabled);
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
    if (v === 'auto') {
      state.autoQuality = true;
      applyQualityTier('high');
      showToast('Adaptive quality enabled (Auto)');
    } else {
      state.autoQuality = false;
      applyQualityTier(v);
      showToast(`Quality locked: ${QUALITY_TIERS[v]?.label || v}`);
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
    const res = await runBenchmark();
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

async function runBenchmark(sampleFrames = 18) {
  const prevTier = state.tierId;
  const prevAuto = state.autoQuality;
  const prevPaused = state.rafPaused;
  state.autoQuality = false;
  state.rafPaused = true;

  const gpu = getRendererInfo();
  const results = {};
  for (const tid of ['high', 'medium', 'low']) {
    applyQualityTier(tid);
    splatMesh?.sortSync(camera);
    // Warmup 3 frames
    for (let w = 0; w < 3; w++) renderOneFrame();
    const gl = renderer.getContext();
    const dts = [];
    for (let i = 0; i < sampleFrames; i++) {
      const t0 = performance.now();
      renderOneFrame();
      gl.finish();
      dts.push(performance.now() - t0);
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
      frame_mean_ms: Number(mean.toFixed(2)),
      frame_p50_ms: Number(p50.toFixed(2)),
      frame_p95_ms: Number(p95.toFixed(2)),
      fps_mean: Number((1000 / Math.max(0.01, mean)).toFixed(2)),
      fps_1pct_low: Number((1000 / Math.max(0.01, dts[dts.length - 1])).toFixed(2))
    };
  }

  state.autoQuality = prevAuto;
  state.tierId = prevTier;
  state.rafPaused = prevPaused;
  applyQualityTier(prevTier);

  const report = {
    schema: 'verdant-v5-bench-v1',
    timestamp_utc: new Date().toISOString(),
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    gpu,
    note: gpu.isSoftware
      ? 'HEADLESS SOFTWARE RENDERER (SwiftShader/llvmpipe) — FPS is NOT representative of hardware GPU; use in-page Bench button on target device for hardware validation.'
      : 'Hardware WebGL2 renderer measured.',
    tiers: results
  };
  state.lastBench = report;
  return report;
}

async function bootstrap() {
  const tStart = performance.now();
  try {
    setProgress(5, 'Initializing Three.js r188 WebGL2…', `Mode: ${RUN_MODE}`);
    initThree();
    bindUI();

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

    // Phase 4+: Poly Haven CC0 HDRI + Sky + Shadows + City + Water
    if (RUN_MODE === 'phase4' || RUN_MODE === 'phase5' || RUN_MODE === 'full') {
      setProgress(86, 'Loading Poly Haven CC0 sky & HDRI PMREM…', 'kloofendal_48d_partly_cloudy_puresky');
      envHandle = buildEnvironmentV5(scene, renderer);
      await envHandle.loadPolyHavenIbl(true);
      envHandle.applyMood('day', pbrHandle?.mats, splatMesh);
    } else if (RUN_MODE === 'phase3') {
      // Minimal neutral directional + hemisphere lighting so Phase 3 PBR is visible before Phase 4 HDRI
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

    // Initial deterministic framing at cam01_hero
    setProgress(96, 'Running initial back-to-front radix sort…', 'cam01_hero');
    if (QC_MODE) {
      state.rafPaused = true;
      applyCameraObj(camerasConfig.cameras[0], true);
      applyQualityTier('high', true);
    } else {
      applyCameraObj(camerasConfig.cameras[0], true);
      applyQualityTier('high');
      renderOneFrame();
    }

    state.loadMs = performance.now() - tStart;
    state.ready = true;
    DOM.app.dataset.ready = 'true';
    DOM.app.dataset.mode = RUN_MODE;
    if (DOM.splatStat) DOM.splatStat.textContent = `${splatMesh.totalCount.toLocaleString()}`;
    setProgress(100, 'Ready', `${(state.loadMs / 1000).toFixed(2)}s`);
    setTimeout(() => DOM.loader?.classList.add('done'), 180);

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
      setQualityTier: (tid) => { state.autoQuality = false; applyQualityTier(tid); renderOneFrame(); },
      setPostFxMode: (m) => { state.postFxEnabled = m !== 'off'; postFx?.setMode(m); renderOneFrame(); },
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
        moodId: state.moodId,
        postFx: postFx ? postFx.getMode() : 'off',
        env: envHandle ? envHandle.getInfo() : null,
        pbr: pbrHandle ? pbrHandle.stats : null,
        jolt: joltHandle ? joltHandle.getStats() : null,
        audio: audio ? { unlocked: audio.isUnlocked(), muted: audio.isMuted() } : null,
        gpu: getRendererInfo(),
        loadMs: Math.round(state.loadMs),
        fps: Number(state.fps.toFixed(2)),
        consoleErrors: [...state.consoleErrors]
      }),
      runBenchmark
    };

    if (AUTO_BENCH) {
      const b = await runBenchmark(15);
      const pre = document.createElement('pre');
      pre.id = 'bench-result';
      pre.style.cssText = 'position:fixed;inset:12px;z-index:99;background:rgba(4,12,20,.94);color:#c8f4e2;padding:16px;overflow:auto;font:12px/1.5 ui-monospace,monospace;border-radius:12px;';
      pre.textContent = JSON.stringify(b, null, 2);
      document.body.appendChild(pre);
    }

    // Start render loop
    let lastNow = performance.now();
    let fpsFrames = 0;
    let fpsClock = lastNow;

    function animate(now) {
      requestAnimationFrame(animate);
      const rawDt = now - lastNow;
      lastNow = now;
      if (state.rafPaused) return;
      const dt = Math.min(0.05, Math.max(0.001, rawDt * 0.001));
      state.timeSec += dt;

      if (state.tourActive && camerasConfig) {
        state.tourTimer += dt;
        if (state.tourTimer >= 4.2) {
          state.tourTimer = 0;
          state.tourIdx = (state.tourIdx + 1) % camerasConfig.cameras.length;
          applyCameraObj(camerasConfig.cameras[state.tourIdx], false);
        }
      }

      if (moveKeys.size) {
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
      joltHandle?.step(dt);
      splatMesh?.updateSortAsync(camera, false);
      renderOneFrame();

      if (rawDt > 0 && rawDt < 1000) {
        state.frameTimes.push(rawDt);
        if (state.frameTimes.length > 90) state.frameTimes.shift();
      }
      fpsFrames++;
      if (now - fpsClock >= 550) {
        state.fps = (fpsFrames * 1000) / Math.max(1, now - fpsClock);
        if (DOM.fpsVal) DOM.fpsVal.textContent = `${state.fps.toFixed(0)} FPS`;
        fpsFrames = 0; fpsClock = now;
        updateJoltHud();

        // Adaptive quality governor (only when Auto enabled & enough samples)
        if (state.autoQuality && !IS_PURE_SPLAT && state.frameTimes.length >= 45) {
          state.adaptiveCooldown = Math.max(0, state.adaptiveCooldown - 0.55);
          if (state.adaptiveCooldown <= 0) {
            const meanMs = state.frameTimes.reduce((a, b) => a + b, 0) / state.frameTimes.length;
            const curFps = 1000 / Math.max(0.1, meanMs);
            if (curFps < 26 && state.tierId !== 'low') {
              applyQualityTier('low');
              state.adaptiveCooldown = 3.5;
            } else if (curFps < 42 && state.tierId === 'high') {
              applyQualityTier('medium');
              state.adaptiveCooldown = 3.5;
            } else if (curFps > 57 && state.tierId === 'medium') {
              applyQualityTier('high');
              state.adaptiveCooldown = 5.0;
            }
          }
        }
      }
    }
    requestAnimationFrame(animate);
  } catch (err) {
    console.error('[V5 Bootstrap Error]', err);
    showFatalError(err instanceof Error ? err.message : String(err));
  }
}

bootstrap();
