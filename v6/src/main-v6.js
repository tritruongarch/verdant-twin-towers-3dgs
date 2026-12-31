/**
 * Twin Diagrid Eco-Towers V6 — Main Orchestrator (Claude Spec, Base: V3)
 * Exact V3 interaction parity + Full PBR + 4 Poly Haven CC0 HDRIs + r188 EffectComposer PostFX
 */

import * as THREE from 'three';
import { V6_META, SHEETS, SHEET_ORDER, MOODS, MOOD_ORDER, QUALITY_TIERS } from './config-v6.js';
import { loadRadianceHdr } from './rgbe-loader.js';
import { createPbrMaterialsV6 } from './pbr-materials-v6.js';
import { buildSceneV6 } from './scene-v6.js';
import { createPostFxV6 } from './postfx-v6.js';

const params = new URLSearchParams(window.location.search);
const QC_MODE = params.get('qc') === '1';
const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const DOM = {
  app: document.getElementById('app'),
  container: document.getElementById('canvas-container'),
  loader: document.getElementById('loader'),
  loadBar: document.getElementById('load-bar'),
  loadStage: document.getElementById('load-stage'),
  fallback: document.getElementById('fallback'),
  fpsReadout: document.getElementById('perf-readout'),
  gpuLabel: document.getElementById('gpu-label'),
  plateCode: document.getElementById('plate-code'),
  plateDesc: document.getElementById('plate-desc'),
  timeLabel: document.getElementById('time-label'),
  panel: document.getElementById('control-panel'),
  btnPanel: document.getElementById('btn-toggle-panel'),
  btnOrbit: document.getElementById('btn-orbit'),
  btnCompare: document.getElementById('btn-compare'),
  btn3dgs: document.getElementById('btn-3dgs'),
  btnPipeline: document.getElementById('btn-pipeline'),
  btnPhIbl: document.getElementById('btn-ph-ibl'),
  btnBench: document.getElementById('btn-bench'),
  heroOverlay: document.getElementById('hero-overlay'),
  heroWrap: document.getElementById('hero-img-wrap'),
  splitHandle: document.getElementById('split-handle'),
  explodeSlider: document.getElementById('explode-slider'),
  explodeVal: document.getElementById('explode-val'),
  cutSlider: document.getElementById('cut-slider'),
  sunSlider: document.getElementById('sun-slider'),
  sunVal: document.getElementById('sun-val'),
  expSlider: document.getElementById('exp-slider'),
  expVal: document.getElementById('exp-val'),
  selQuality: document.getElementById('sel-quality'),
  chkSsao: document.getElementById('chk-ssao'),
  chkSsr: document.getElementById('chk-ssr'),
  chkBloom: document.getElementById('chk-bloom'),
  chkDof: document.getElementById('chk-dof'),
  chkFxaa: document.getElementById('chk-fxaa'),
  gsModal: document.getElementById('gs-modal'),
  closeGs: document.getElementById('close-gs'),
  statusModal: document.getElementById('status-modal'),
  closeStatus: document.getElementById('close-status'),
  toast: document.getElementById('toast')
};

const state = {
  ready: false,
  sheet: 'A001',
  mood: 'day',
  cc0Enabled: true,
  autoQuality: true,
  tier: 'high',
  cutMode: 'none',
  cutVal: 0,
  expTarget: 0,
  expCur: 0,
  sunAz: 38,
  comparing: false,
  splitDragging: false,
  splitPct: 50,
  autoOrbit: !reducedMotion && !QC_MODE,
  rafPaused: false,
  fps: 0,
  frameTimes: [],
  consoleErrors: [],
  loadedHdris: {},
  cooldown: 0
};

const origErr = console.error;
console.error = (...args) => {
  state.consoleErrors.push(args.map((a) => String(a)).join(' ').slice(0, 300));
  origErr(...args);
};

let renderer, scene, camera, skyMat, skyMesh, sunLight, hemiLight, plazaWarm;
let pbrBank, built, postFx, activeClips, clipPlane;
let hdriEnvCache = {}; // moodId -> { envRT, skyTex }
let fallbackEnvRT = null;
let fallbackSkyTex = null;

const camState = {
  theta: SHEETS.A001.theta, phi: SHEETS.A001.phi, radius: SHEETS.A001.radius,
  goalTheta: SHEETS.A001.theta, goalPhi: SHEETS.A001.phi, goalRadius: SHEETS.A001.radius,
  target: new THREE.Vector3(...SHEETS.A001.target),
  goalTarget: new THREE.Vector3(...SHEETS.A001.target),
  dragging: false, lx: 0, ly: 0
};

let toastTimer = 0;
function showToast(msg) {
  if (!DOM.toast) return;
  DOM.toast.textContent = msg;
  DOM.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => DOM.toast.classList.remove('show'), 2500);
}

function setProgress(pct, txt) {
  if (DOM.loadBar) DOM.loadBar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  if (DOM.loadStage && txt) DOM.loadStage.textContent = txt;
}

function applyCamera() {
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  const aspectScale = aspect < 1.0 ? Math.min(1.45, 1.08 / Math.max(0.45, aspect)) : 1.0;
  const effR = camState.radius * aspectScale;
  const sp = Math.sin(camState.phi);
  camera.position.set(
    camState.target.x + effR * sp * Math.sin(camState.theta),
    camState.target.y + effR * Math.cos(camState.phi),
    camState.target.z + effR * sp * Math.cos(camState.theta)
  );
  camera.lookAt(camState.target);
  if (postFx) postFx.setFocus(effR);
}

function updateSun() {
  const r = (state.sunAz * Math.PI) / 180;
  const e = MOODS[state.mood].sunElev;
  sunLight.position.set(Math.cos(r) * Math.cos(e) * 240, Math.sin(e) * 240, Math.sin(r) * Math.cos(e) * 240);
}

async function ensureMoodHdri(moodId) {
  const m = MOODS[moodId] || MOODS.day;
  if (hdriEnvCache[moodId]) return hdriEnvCache[moodId];
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  try {
    const hdrTex = await loadRadianceHdr(m.hdri);
    const envRT = pmrem.fromEquirectangular(hdrTex);
    // Keep a lightweight sky-dome texture derived from the loaded HDRI
    hdriEnvCache[moodId] = { envRT, skyTex: hdrTex };
    state.loadedHdris[moodId] = true;
    return hdriEnvCache[moodId];
  } catch (err) {
    console.warn(`[V6] HDRI load failed for ${moodId}, using JPG fallback:`, err);
    if (!fallbackSkyTex) {
      fallbackSkyTex = await new THREE.TextureLoader().loadAsync(m.skyFallback);
      fallbackSkyTex.mapping = THREE.EquirectangularReflectionMapping;
      fallbackSkyTex.colorSpace = THREE.SRGBColorSpace;
      fallbackEnvRT = pmrem.fromEquirectangular(fallbackSkyTex);
    }
    state.loadedHdris[moodId] = false;
    return { envRT: fallbackEnvRT, skyTex: fallbackSkyTex };
  } finally {
    pmrem.dispose();
  }
}

async function setMood(moodId, instant = false) {
  const m = MOODS[moodId] || MOODS.day;
  state.mood = m.id;
  if (DOM.timeLabel) DOM.timeLabel.textContent = m.label;

  skyMat.color.setHex(m.skyTint);
  scene.fog.color.setHex(m.fogHex);
  scene.fog.density = m.fogDensity;
  scene.background.setHex(m.fogHex);
  sunLight.color.setHex(m.sunHex);
  sunLight.intensity = m.sunIntensity;
  hemiLight.color.setHex(m.hemiSky);
  hemiLight.groundColor.setHex(m.hemiGround);
  hemiLight.intensity = m.hemiIntensity;
  plazaWarm.intensity = m.plazaWarm;
  scene.environmentIntensity = m.envIntensity;

  pbrBank.materials.glass.emissiveIntensity = m.glassEmissive;
  pbrBank.materials.podiumGlass.emissiveIntensity = m.glassEmissive * 0.78;
  built.waterGlazeMat.color.setHex(m.waterTint);
  built.waterGlazeMat.opacity = 1.0 - m.waterReflect * 0.55;

  renderer.toneMappingExposure = m.exposure;
  if (DOM.expSlider) DOM.expSlider.value = String(m.exposure);
  if (DOM.expVal) DOM.expVal.textContent = m.exposure.toFixed(2);
  postFx.setMoodParams({ bloomStrength: m.bloomStrength, bloomThreshold: m.bloomThreshold });
  updateSun();

  document.querySelectorAll('.mood-btn').forEach((b) => {
    const active = b.dataset.mood === m.id;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });

  if (state.cc0Enabled) {
    const pack = await ensureMoodHdri(m.id);
    if (state.mood === m.id && pack) {
      scene.environment = pack.envRT.texture;
      skyMat.map = pack.skyTex;
      skyMat.needsUpdate = true;
    }
  } else {
    skyMat.map = null;
    skyMat.color.setHex(m.fogHex);
    skyMat.needsUpdate = true;
  }

  if (instant) {
    applyCamera();
    postFx.render();
  }
}

function applyClip(mode, val) {
  state.cutMode = mode;
  state.cutVal = val;
  activeClips.length = 0;
  if (mode === 'long') {
    clipPlane.set(new THREE.Vector3(0, 0, -1), val);
    activeClips.push(clipPlane);
    if (DOM.cutSlider) DOM.cutSlider.disabled = false;
  } else if (mode === 'trans') {
    clipPlane.set(new THREE.Vector3(-1, 0, 0), val);
    activeClips.push(clipPlane);
    if (DOM.cutSlider) DOM.cutSlider.disabled = false;
  } else {
    if (DOM.cutSlider) DOM.cutSlider.disabled = true;
  }
  Object.values(pbrBank.materials).forEach((mat) => {
    if (mat.clippingPlanes) { mat.clippingPlanes = activeClips; mat.needsUpdate = true; }
  });
  document.querySelectorAll('.cut-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.cut === mode);
    b.setAttribute('aria-pressed', String(b.dataset.cut === mode));
  });
}

function goSheet(code, instant = false) {
  const s = SHEETS[code];
  if (!s) return;
  state.sheet = code;
  state.autoOrbit = false;
  DOM.btnOrbit?.classList.remove('active');
  camState.goalTheta = s.theta; camState.goalPhi = s.phi; camState.goalRadius = s.radius;
  camState.goalTarget.set(...s.target);
  state.expTarget = s.exp;

  if (DOM.explodeSlider) DOM.explodeSlider.value = String(Math.round(s.exp * 100));
  if (DOM.explodeVal) DOM.explodeVal.textContent = `${Math.round(s.exp * 100)}%`;
  if (DOM.cutSlider) DOM.cutSlider.value = String(s.cv);
  applyClip(s.cut, s.cv);

  if (DOM.plateCode) DOM.plateCode.textContent = code;
  if (DOM.plateDesc) DOM.plateDesc.textContent = s.desc;
  document.querySelectorAll('.sheet-btn').forEach((b) => {
    const active = b.dataset.sheet === code;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });

  if (instant || reducedMotion) {
    camState.theta = s.theta; camState.phi = s.phi; camState.radius = s.radius;
    camState.target.set(...s.target);
    state.expCur = s.exp;
    built.applyExplode(state.expCur);
    applyCamera();
    postFx.render();
  }
}

function applyQualityTier(tierId) {
  const t = QUALITY_TIERS[tierId] || QUALITY_TIERS.high;
  state.tier = t.id;
  const dpr = Math.min(window.devicePixelRatio || 1, t.maxDpr);
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = t.shadows;
  sunLight.castShadow = t.shadows;
  if (t.shadows && sunLight.shadow.mapSize.x !== t.shadowSize) {
    sunLight.shadow.mapSize.set(t.shadowSize, t.shadowSize);
    if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; }
  }
  postFx.setFlags({
    enabled: !(t.id === 'low' && !t.ssao && !t.ssr && !t.bloom && !t.dof && !t.fxaa),
    ssao: t.ssao, ssr: t.ssr, bloom: t.bloom, dof: t.dof, fxaa: t.fxaa
  });
  postFx.resize(window.innerWidth, window.innerHeight);

  if (DOM.chkSsao) DOM.chkSsao.checked = t.ssao;
  if (DOM.chkSsr) DOM.chkSsr.checked = t.ssr;
  if (DOM.chkBloom) DOM.chkBloom.checked = t.bloom;
  if (DOM.chkDof) DOM.chkDof.checked = t.dof;
  if (DOM.chkFxaa) DOM.chkFxaa.checked = t.fxaa;
  if (DOM.selQuality) DOM.selQuality.value = state.autoQuality ? 'auto' : t.id;
}

function setCompare(on, pct = null) {
  state.comparing = Boolean(on);
  DOM.heroOverlay?.classList.toggle('show', state.comparing);
  DOM.splitHandle?.classList.toggle('show', state.comparing);
  DOM.btnCompare?.classList.toggle('active', state.comparing);
  DOM.btnCompare?.setAttribute('aria-pressed', String(state.comparing));
  if (pct !== null) {
    state.splitPct = Math.max(2, Math.min(98, pct));
    if (DOM.splitHandle) DOM.splitHandle.style.left = `${state.splitPct}%`;
    if (DOM.heroWrap) DOM.heroWrap.style.clipPath = `inset(0 0 0 ${state.splitPct}%)`;
  }
}

function getGpuInfo() {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  return {
    renderer: String(name || 'unknown'),
    isSoftware: /swiftshader|llvmpipe|software|basic render/i.test(String(name || ''))
  };
}

async function runBenchmark(samples = 8) {
  const prevTier = state.tier, prevAuto = state.autoQuality, prevPause = state.rafPaused;
  state.autoQuality = false; state.rafPaused = true;
  const gpu = getGpuInfo();
  const tiers = {};
  for (const tid of ['high', 'medium', 'low']) {
    applyQualityTier(tid);
    for (let w = 0; w < 2; w++) postFx.render();
    const gl = renderer.getContext();
    const dts = [];
    for (let i = 0; i < samples; i++) {
      const t0 = performance.now();
      postFx.render();
      gl.finish();
      dts.push(performance.now() - t0);
    }
    dts.sort((a, b) => a - b);
    const mean = dts.reduce((a, b) => a + b, 0) / dts.length;
    tiers[tid] = {
      target_fps: QUALITY_TIERS[tid].targetFps,
      dpr: renderer.getPixelRatio(),
      shadowSize: QUALITY_TIERS[tid].shadowSize,
      postfx: postFx.getFlags(),
      mean_ms: Number(mean.toFixed(2)),
      p95_ms: Number(dts[Math.floor(dts.length * 0.95)].toFixed(2)),
      fps_mean: Number((1000 / Math.max(0.01, mean)).toFixed(2)),
      fps_1pct_low: Number((1000 / Math.max(0.01, dts[dts.length - 1])).toFixed(2))
    };
  }
  state.autoQuality = prevAuto; state.rafPaused = prevPause;
  applyQualityTier(prevTier);
  return {
    schema: 'verdant-v6-bench-v1',
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    gpu,
    note: gpu.isSoftware ? 'HEADLESS SOFTWARE RENDERER (SwiftShader) — not representative of hardware GPU.' : 'Hardware GPU measured.',
    tiers
  };
}

function bindEvents() {
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
    applyQualityTier(state.tier);
    applyCamera();
  });

  // Exact V3 pointer orbit + wheel zoom
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', (e) => {
    if (state.splitDragging) return;
    camState.dragging = true; camState.lx = e.clientX; camState.ly = e.clientY;
    state.autoOrbit = false; DOM.btnOrbit?.classList.remove('active');
    canvas.setPointerCapture?.(e.pointerId);
  });
  window.addEventListener('pointermove', (e) => {
    if (state.splitDragging) {
      setCompare(true, (e.clientX / Math.max(1, window.innerWidth)) * 100);
      return;
    }
    if (!camState.dragging) return;
    const dx = e.clientX - camState.lx;
    const dy = e.clientY - camState.ly;
    camState.lx = e.clientX; camState.ly = e.clientY;
    camState.goalTheta -= dx * 0.0065;
    camState.goalPhi = Math.max(0.08, Math.min(Math.PI * 0.49, camState.goalPhi - dy * 0.0055));
  });
  window.addEventListener('pointerup', () => { camState.dragging = false; state.splitDragging = false; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    camState.goalRadius = Math.max(42, Math.min(720, camState.goalRadius * (1 + Math.sign(e.deltaY) * 0.08)));
  }, { passive: false });

  // Split compare slider
  DOM.splitHandle?.addEventListener('pointerdown', (e) => { e.stopPropagation(); state.splitDragging = true; });
  DOM.btnCompare?.addEventListener('click', () => setCompare(!state.comparing, state.splitPct));

  // Sheet dock buttons
  document.querySelectorAll('.sheet-btn').forEach((b) => {
    b.addEventListener('click', () => goSheet(b.dataset.sheet, false));
  });

  // Mood buttons
  document.querySelectorAll('.mood-btn').forEach((b) => {
    b.addEventListener('click', () => setMood(b.dataset.mood, false));
  });

  // Cut buttons
  document.querySelectorAll('.cut-btn').forEach((b) => {
    b.addEventListener('click', () => applyClip(b.dataset.cut, parseFloat(DOM.cutSlider?.value || '0')));
  });

  DOM.explodeSlider?.addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    state.expTarget = v / 100;
    if (DOM.explodeVal) DOM.explodeVal.textContent = `${Math.round(v)}%`;
  });
  DOM.cutSlider?.addEventListener('input', (e) => applyClip(state.cutMode, parseFloat(e.target.value)));
  DOM.sunSlider?.addEventListener('input', (e) => {
    state.sunAz = parseFloat(e.target.value);
    if (DOM.sunVal) DOM.sunVal.textContent = `${state.sunAz}°`;
    updateSun();
  });
  DOM.expSlider?.addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    renderer.toneMappingExposure = v;
    if (DOM.expVal) DOM.expVal.textContent = v.toFixed(2);
  });

  DOM.selQuality?.addEventListener('change', (e) => {
    if (e.target.value === 'auto') {
      state.autoQuality = true; applyQualityTier('high'); showToast('Auto adaptive quality ON');
    } else {
      state.autoQuality = false; applyQualityTier(e.target.value); showToast(`Quality: ${e.target.value}`);
    }
  });

  // Individual PostFX toggles
  [['chkSsao', 'ssao'], ['chkSsr', 'ssr'], ['chkBloom', 'bloom'], ['chkDof', 'dof'], ['chkFxaa', 'fxaa']].forEach(([domKey, flag]) => {
    DOM[domKey]?.addEventListener('change', (e) => {
      state.autoQuality = false;
      postFx.setFlags({ enabled: true, [flag]: e.target.checked });
    });
  });

  DOM.btnPanel?.addEventListener('click', () => {
    DOM.panel?.classList.toggle('hidden');
    DOM.btnPanel.setAttribute('aria-pressed', String(!DOM.panel?.classList.contains('hidden')));
  });
  DOM.btnOrbit?.addEventListener('click', () => {
    state.autoOrbit = !state.autoOrbit;
    DOM.btnOrbit.classList.toggle('active', state.autoOrbit);
  });
  DOM.btnPhIbl?.addEventListener('click', () => {
    state.cc0Enabled = !state.cc0Enabled;
    DOM.btnPhIbl.textContent = state.cc0Enabled ? 'CC0 HDRI: ON' : 'CC0 HDRI: OFF';
    DOM.btnPhIbl.classList.toggle('active', state.cc0Enabled);
    setMood(state.mood, false);
  });
  DOM.btnBench?.addEventListener('click', async () => {
    showToast('Benchmarking High/Medium/Low…');
    const b = await runBenchmark(8);
    showToast(`High ${b.tiers.high.fps_mean} / Med ${b.tiers.medium.fps_mean} / Low ${b.tiers.low.fps_mean} FPS`);
  });

  // Modals (3DGS viewer & Status)
  DOM.btn3dgs?.addEventListener('click', () => DOM.gsModal?.showModal?.());
  DOM.closeGs?.addEventListener('click', () => DOM.gsModal?.close?.());
  DOM.btnPipeline?.addEventListener('click', () => DOM.statusModal?.showModal?.());
  DOM.closeStatus?.addEventListener('click', () => DOM.statusModal?.close?.());

  // Exact V3 keyboard shortcuts (Space, R, ArrowLeft/ArrowRight)
  window.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.code === 'Space') { e.preventDefault(); DOM.btnOrbit?.click(); }
    else if (e.key.toLowerCase() === 'r') goSheet('A001', false);
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const idx = SHEET_ORDER.indexOf(state.sheet);
      const nxt = (idx + (e.key === 'ArrowRight' ? 1 : -1) + SHEET_ORDER.length) % SHEET_ORDER.length;
      goSheet(SHEET_ORDER[nxt], false);
    }
  });
}

async function bootstrap() {
  try {
    // Check WebGL2 availability
    const probe = document.createElement('canvas');
    if (!probe.getContext('webgl2')) {
      DOM.fallback?.classList.remove('hidden');
      DOM.loader?.classList.add('done');
      return;
    }

    setProgress(12, 'Initializing Three.js r188 WebGL2 + ACES Filmic…');
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = MOODS.day.exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;
    DOM.container.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    scene.background = new THREE.Color(MOODS.day.fogHex);
    scene.fog = new THREE.FogExp2(MOODS.day.fogHex, MOODS.day.fogDensity);

    camera = new THREE.PerspectiveCamera(45, window.innerWidth / Math.max(1, window.innerHeight), 1.0, 4800.0);

    // Sky dome
    skyMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide, fog: false, depthWrite: false });
    skyMesh = new THREE.Mesh(new THREE.SphereGeometry(2800, 48, 24), skyMat);
    scene.add(skyMesh);

    // Lights
    hemiLight = new THREE.HemisphereLight(MOODS.day.hemiSky, MOODS.day.hemiGround, MOODS.day.hemiIntensity);
    scene.add(hemiLight);
    sunLight = new THREE.DirectionalLight(MOODS.day.sunHex, MOODS.day.sunIntensity);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 20; sunLight.shadow.camera.far = 620;
    const sd = 175;
    sunLight.shadow.camera.left = -sd; sunLight.shadow.camera.right = sd;
    sunLight.shadow.camera.top = sd + 70; sunLight.shadow.camera.bottom = -sd + 20;
    sunLight.shadow.bias = -0.00045;
    scene.add(sunLight);
    plazaWarm = new THREE.PointLight(0xffcb80, 0.55, 160);
    plazaWarm.position.set(0, 22, 0);
    scene.add(plazaWarm);

    // Section clipping
    clipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
    activeClips = [];

    setProgress(35, 'Loading verified Poly Haven CC0 PBR texture maps…');
    pbrBank = createPbrMaterialsV6(renderer, activeClips);

    setProgress(58, 'Building twin diagrid, 7-tier podium & planar mirror basin…');
    built = buildSceneV6(scene, pbrBank.materials);

    setProgress(76, 'Initializing r188 EffectComposer (SSAO/SSR/Bloom/DOF/ACES/FXAA)…');
    postFx = createPostFxV6(renderer, scene, camera, window.innerWidth, window.innerHeight);

    setProgress(88, 'Loading Day Poly Haven CC0 HDRI & baking PMREM…');
    await setMood('day', false);
    bindEvents();
    applyQualityTier('high');
    goSheet('A001', true);

    if (DOM.gpuLabel) {
      const g = getGpuInfo();
      DOM.gpuLabel.textContent = g.isSoftware ? 'WebGL2 · Software (SwiftShader)' : 'WebGL2 · PMREM + PostFX';
    }

    state.ready = true;
    DOM.app.dataset.ready = 'true';
    setProgress(100, 'Ready');
    setTimeout(() => DOM.loader?.classList.add('done'), 160);

    window.__V6__ = {
      meta: V6_META,
      isReady: () => state.ready,
      sheets: SHEETS,
      sheetOrder: SHEET_ORDER,
      moodOrder: MOOD_ORDER,
      getConsoleErrors: () => [...state.consoleErrors],
      setUiHidden: (h) => DOM.app.classList.toggle('capture-clean', Boolean(h)),
      setPauseLoop: (p) => { state.rafPaused = Boolean(p); },
      setSheetAndMood: async (sheetCode, moodId) => {
        await setMood(moodId, false);
        goSheet(sheetCode, true);
        return { sheet: sheetCode, mood: moodId, hdriLoaded: Boolean(state.loadedHdris[moodId]) };
      },
      setPostFxFlags: (flags) => {
        state.autoQuality = false;
        postFx.setFlags(flags);
        postFx.render();
        return postFx.getFlags();
      },
      setQualityTier: (tid) => {
        state.autoQuality = false;
        applyQualityTier(tid);
        postFx.render();
        return { tier: state.tier, postfx: postFx.getFlags(), dpr: renderer.getPixelRatio() };
      },
      setCompare: (on, pct) => setCompare(on, pct),
      getState: () => ({
        sheet: state.sheet,
        mood: state.mood,
        tier: state.tier,
        cc0Enabled: state.cc0Enabled,
        comparing: state.comparing,
        splitPct: state.splitPct,
        cutMode: state.cutMode,
        exp: state.expCur,
        loadedHdris: { ...state.loadedHdris },
        postfx: postFx.getFlags(),
        sceneStats: built.stats,
        gpu: getGpuInfo(),
        consoleErrors: [...state.consoleErrors]
      }),
      runBenchmark
    };

    if (QC_MODE) state.rafPaused = true;

    let last = performance.now(), frames = 0, fpsClock = last;
    function animate(now) {
      requestAnimationFrame(animate);
      const rawDt = now - last;
      last = now;
      if (state.rafPaused) return;
      const dt = Math.min(0.05, Math.max(0.001, rawDt * 0.001));

      if (state.autoOrbit) camState.goalTheta += dt * 0.22;
      camState.theta += (camState.goalTheta - camState.theta) * 0.1;
      camState.phi += (camState.goalPhi - camState.phi) * 0.1;
      camState.radius += (camState.goalRadius - camState.radius) * 0.1;
      camState.target.lerp(camState.goalTarget, 0.1);
      applyCamera();

      state.expCur += (state.expTarget - state.expCur) * 0.12;
      built.applyExplode(state.expCur);
      built.updateTraffic(dt);
      postFx.render();

      if (rawDt > 0 && rawDt < 1000) {
        state.frameTimes.push(rawDt);
        if (state.frameTimes.length > 90) state.frameTimes.shift();
      }
      frames++;
      if (now - fpsClock >= 600) {
        state.fps = (frames * 1000) / Math.max(1, now - fpsClock);
        if (DOM.fpsReadout) DOM.fpsReadout.textContent = `${state.fps.toFixed(0)} FPS`;
        frames = 0; fpsClock = now;
        if (state.autoQuality && state.frameTimes.length >= 45) {
          state.cooldown = Math.max(0, state.cooldown - 0.6);
          if (state.cooldown <= 0) {
            const mean = state.frameTimes.reduce((a, b) => a + b, 0) / state.frameTimes.length;
            const f = 1000 / Math.max(0.1, mean);
            if (f < 26 && state.tier !== 'low') { applyQualityTier('low'); state.cooldown = 3.5; }
            else if (f < 40 && state.tier === 'high') { applyQualityTier('medium'); state.cooldown = 3.5; }
          }
        }
      }
    }
    requestAnimationFrame(animate);
  } catch (err) {
    console.error('[V6 Init Error]', err);
    DOM.fallback?.classList.remove('hidden');
    DOM.loader?.classList.add('done');
  }
}

bootstrap();
