/**
 * Verdant Twin Towers / Twin Diagrid V5 — Shared Configuration & Spatial Registration
 *
 * All tower dimensions are OBS from V4 twin-diagrid source (`twin-diagrid-eco-towers-v4.html`)
 * strictly for spatial registration to the immutable 500k KSPL baseline.
 * Architectural dimensions remain TBD [UNVERIFIED — DO NOT LOCK] · NOT FOR CONSTRUCTION.
 */

export const V5_META = Object.freeze({
  title: 'Twin Diagrid Eco-Towers · V5',
  version: '5.0.0',
  threeRevision: '188',
  joltPin: 'jolt-physics@1.1.2 (C++ v5.7.0 cf16769 +18 fixes, MIT)',
  provenanceStamp: 'V5 · Immutable V4 500k KSPL + Registered PBR + CC0 IBL + Jolt Non-Structural · Concept L3-C · Dimensions TBD [UNVERIFIED — DO NOT LOCK] · NOT FOR CONSTRUCTION',
  shortStamp: 'Concept L3-C · TBD [UNVERIFIED] · NOT FOR CONSTRUCTION',
  baselineUrl: './assets/baseline/v4-baseline-500k.kspl',
  cityTexUrl: './assets/baseline/v4-city-texture.jpg',
  refinementPatchUrl: './assets/refined/v5-refinement-patch.bin',
  editMasksUrl: './assets/refined/edit-masks.json',
  hdrUrl: './assets/env/kloofendal_48d_partly_cloudy_puresky_1k.hdr',
  skyJpgUrl: './assets/env/kloofendal_48d_partly_cloudy_puresky_2k.jpg',
  joltJsUrl: './vendor/jolt/jolt-physics.wasm.js',
  joltWasmUrl: './vendor/jolt/jolt-physics.wasm.wasm',
  expectedBaselineSplats: 500000,
  expectedBaselineBytes: 10000064,
  splatScale: 0.745
});

/**
 * Exact V4 spatial frame (registered coordinate transform = Identity, scale = 1.0,
 * translation = (0,0,0) relative to V4 procedural frame; KSPL uses SPLAT_SCALE = 0.745).
 */
export const TOWER_SPEC = Object.freeze({
  baseY: 12.0,
  hTall: 200.0,
  hShort: 200.0 / 1.32,
  tall: Object.freeze({ cx: -24.5, cz: 0.0, baseRx: 15.2, baseRz: 23.0, rings: 32, segs: 34, dSegs: 22 }),
  short: Object.freeze({ cx: 24.5, cz: 0.0, baseRx: 12.8, baseRz: 19.2, rings: 26, segs: 30, dSegs: 20 }),
  skybridge: Object.freeze({ deckY: 60.5, halfSpan: 14.5, springY: 43.5, crownY: 53.5, halfW: 7.4, segs: 14 }),
  podium: Object.freeze({ tiers: 7, tierH: 3.2 }),
  basin: Object.freeze({ x: 0.0, y: 0.48, z: 134.0, radius: 34.0, sx: 1.95, sz: 0.82 })
});

export function towerProfile(t, baseRx, baseRz) {
  let sc = 1.0 + 0.085 * Math.sin(t * Math.PI * 1.18);
  if (t > 0.72) {
    const u = (t - 0.72) / 0.28;
    sc *= Math.sqrt(Math.max(0.001, 1.0 - Math.pow(u, 2.08)));
  } else if (t < 0.16) {
    const u = (0.16 - t) / 0.16;
    sc *= (1.0 + 0.18 * u * u);
  }
  return { rx: baseRx * sc, rz: baseRz * sc };
}

/**
 * Registered 3D edit volumes used for BOTH Phase 2 selective splat refinement
 * AND Phase 2/3 screen-space mask projection (SSIM >= 0.995 outside mask).
 */
export const EDIT_VOLUMES = Object.freeze([
  Object.freeze({
    id: 'tower_tall',
    type: 'ellipsoid_tower',
    cx: -24.5, cz: 0.0, yMin: 11.0, yMax: 203.0, rx: 19.0, rz: 28.0
  }),
  Object.freeze({
    id: 'tower_short',
    type: 'ellipsoid_tower',
    cx: 24.5, cz: 0.0, yMin: 11.0, yMax: 155.0, rx: 16.5, rz: 24.0
  }),
  Object.freeze({
    id: 'skybridge',
    type: 'box',
    min: [-17.5, 41.0, -10.5],
    max: [17.5, 65.5, 10.5]
  })
]);

export const QUALITY_TIERS = Object.freeze({
  high: Object.freeze({
    id: 'high',
    label: 'High',
    targetFps: 60,
    minFps: 50,
    splatRatio: 1.0, // 500,000 splats
    stride: 1,
    maxDpr: 2.0,
    postfxMode: 'full', // ACES + subtle bloom + vignette + FXAA
    shadows: true,
    shadowMapSize: 2048,
    useHdr: true
  }),
  medium: Object.freeze({
    id: 'medium',
    label: 'Medium',
    targetFps: 50,
    minFps: 38,
    splatRatio: 0.6, // 300,000 splats (deterministic subsample)
    stride: 1, // implemented via activeCount = round(N * splatRatio) using golden stride permutation
    maxDpr: 1.25,
    postfxMode: 'lite', // ACES + vignette + FXAA (no bloom)
    shadows: true,
    shadowMapSize: 1024,
    useHdr: true
  }),
  low: Object.freeze({
    id: 'low',
    label: 'Low',
    targetFps: 30,
    minFps: 22,
    splatRatio: 0.3, // 150,000 splats
    stride: 1,
    maxDpr: 1.0,
    postfxMode: 'off', // direct ACES tone-mapped render
    shadows: false,
    shadowMapSize: 512,
    useHdr: false // fast JPG PMREM fallback
  })
});

export const MOODS = Object.freeze({
  day: Object.freeze({
    id: 'day', label: 'Day',
    skyTint: 0xffffff, fogHex: 0xb6d2e8, fogDensity: 0.00058,
    sunHex: 0xfff5e2, sunInt: 2.15, sunEl: 0.84,
    hemiSky: 0xdcf0ff, hemiGround: 0x5c7560, hemiInt: 0.82,
    envInt: 1.12, glassEmissive: 0.20, exposure: 1.04
  }),
  golden: Object.freeze({
    id: 'golden', label: 'Golden',
    skyTint: 0xffc191, fogHex: 0xc9916d, fogDensity: 0.00072,
    sunHex: 0xffab57, sunInt: 2.45, sunEl: 0.30,
    hemiSky: 0xffd2a8, hemiGround: 0x4f4338, hemiInt: 0.62,
    envInt: 0.92, glassEmissive: 0.55, exposure: 1.06
  }),
  blue: Object.freeze({
    id: 'blue', label: 'Blue',
    skyTint: 0x446faf, fogHex: 0x1c3556, fogDensity: 0.00090,
    sunHex: 0x8fbaff, sunInt: 0.72, sunEl: 0.42,
    hemiSky: 0x4d7bb8, hemiGround: 0x1e2c3e, hemiInt: 0.48,
    envInt: 0.65, glassEmissive: 1.35, exposure: 1.16
  }),
  night: Object.freeze({
    id: 'night', label: 'Night',
    skyTint: 0x162744, fogHex: 0x0b1524, fogDensity: 0.00105,
    sunHex: 0x6b94d6, sunInt: 0.38, sunEl: 0.50,
    hemiSky: 0x28426c, hemiGround: 0x101822, hemiInt: 0.32,
    envInt: 0.42, glassEmissive: 2.05, exposure: 1.24
  })
});

export const JOLT_BUDGET = Object.freeze({
  maxDebris: 64,
  maxTotalDynamic: 120,
  canopyPanels: 20,
  bollards: 16,
  planterProps: 12,
  gravity: -28.0 // scaled for visual unit height H_TALL=200
});
