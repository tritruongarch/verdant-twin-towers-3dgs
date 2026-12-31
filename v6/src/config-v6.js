/**
 * Twin Diagrid Eco-Towers V6 (Claude Spec — Blender-Render Look, Real-Time)
 * Base interaction & architectural DNA: twin-diagrid-eco-towers-v3.html
 * Concept L3-C · Dimensions TBD [UNVERIFIED — DO NOT LOCK] · NOT FOR CONSTRUCTION
 */

export const V6_META = Object.freeze({
  title: 'Twin Diagrid Eco-Towers · V6 · Photoreal PBR + 4 HDRI + PostFX',
  version: '6.0.0',
  threeRevision: '188',
  stamp: 'V6 · Full PBR + 4 Poly Haven CC0 HDRIs + SSAO/SSR/Bloom/DOF/ACES · Base: V3 · Concept L3-C · NOT FOR CONSTRUCTION'
});

/** Exact V3 8 blueprint camera sheets */
export const SHEETS = Object.freeze({
  A001: Object.freeze({ code: 'A001', label: 'Hero',   theta: -0.24,        phi: 1.29, radius: 345, target: [0, 92, 0],   exp: 0.0,  cut: 'none',  cv: 0,     desc: 'Hero Lock · Dense Diagrid + Sky IBL + Aerial City' }),
  A101: Object.freeze({ code: 'A101', label: 'Plan',   theta: 0.0,          phi: 0.12, radius: 265, target: [0, 12, 0],   exp: 0.0,  cut: 'none',  cv: 0,     desc: 'Site + Podium Plan · Oval Footprints & Courtyard' }),
  A201: Object.freeze({ code: 'A201', label: 'Front',  theta: 0.0,          phi: 1.46, radius: 350, target: [0, 95, 0],   exp: 0.0,  cut: 'none',  cv: 0,     desc: 'Front Elevation · 100% H Left · 75% H Right' }),
  A202: Object.freeze({ code: 'A202', label: 'Rear',   theta: Math.PI,      phi: 1.46, radius: 350, target: [0, 95, 0],   exp: 0.0,  cut: 'none',  cv: 0,     desc: 'Rear Elevation 180° · True 3D Reversal' }),
  A301: Object.freeze({ code: 'A301', label: 'A-A',    theta: 0.0,          phi: 1.44, radius: 330, target: [0, 90, 0],   exp: 0.0,  cut: 'long',  cv: 0,     desc: 'Longitudinal Section A-A · Core, Slabs & Skybridge' }),
  A302: Object.freeze({ code: 'A302', label: 'B-B',    theta: Math.PI / 2,  phi: 1.42, radius: 315, target: [-18, 92, 0], exp: 0.0,  cut: 'trans', cv: -24.5, desc: 'Transverse Section B-B · Taller Tower Centre' }),
  A401: Object.freeze({ code: 'A401', label: 'Detail', theta: 0.22,         phi: 1.38, radius: 74,  target: [0, 56, 0],   exp: 0.0,  cut: 'none',  cv: 0,     desc: 'Detail Section · Parabolic Arch Diagrid Junction' }),
  A501: Object.freeze({ code: 'A501', label: 'Axo',    theta: -0.58,        phi: 1.08, radius: 365, target: [0, 112, 0],  exp: 0.92, cut: 'none',  cv: 0,     desc: 'Exploded Axo · Diagrid, Slabs, Core & Skybridge' })
});

export const SHEET_ORDER = Object.freeze(['A001', 'A101', 'A201', 'A202', 'A301', 'A302', 'A401', 'A501']);

/** 4 Verified Poly Haven CC0 1k HDRIs (1 per lighting mood) */
export const MOODS = Object.freeze({
  day: Object.freeze({
    id: 'day', label: 'Daylight',
    hdri: './assets/env/kloofendal_48d_partly_cloudy_puresky_1k.hdr',
    skyFallback: './assets/env/kloofendal_48d_partly_cloudy_puresky_2k.jpg',
    skyTint: 0xffffff, fogHex: 0xa6c8e4, fogDensity: 0.00062,
    sunHex: 0xfff5e4, sunIntensity: 2.35, sunElev: 0.85,
    hemiSky: 0xdff0ff, hemiGround: 0x43573d, hemiIntensity: 0.78,
    envIntensity: 1.15, glassEmissive: 0.14, plazaWarm: 0.55,
    exposure: 1.00, bloomStrength: 0.09, bloomThreshold: 1.15,
    waterTint: 0x266f8d, waterReflect: 0.62
  }),
  golden: Object.freeze({
    id: 'golden', label: 'Golden Hour',
    hdri: './assets/env/venice_sunset_1k.hdr',
    skyFallback: './assets/env/kloofendal_48d_partly_cloudy_puresky_2k.jpg',
    skyTint: 0xffd0aa, fogHex: 0xc99272, fogDensity: 0.00084,
    sunHex: 0xffad62, sunIntensity: 2.05, sunElev: 0.28,
    hemiSky: 0xffcfa0, hemiGround: 0x4e3c2e, hemiIntensity: 0.50,
    envIntensity: 0.85, glassEmissive: 0.42, plazaWarm: 1.25,
    exposure: 0.96, bloomStrength: 0.11, bloomThreshold: 1.10,
    waterTint: 0x4d6073, waterReflect: 0.74
  }),
  blue: Object.freeze({
    id: 'blue', label: 'Blue Hour',
    hdri: './assets/env/qwantani_dusk_2_puresky_1k.hdr',
    skyFallback: './assets/env/kloofendal_48d_partly_cloudy_puresky_2k.jpg',
    skyTint: 0x80a6dc, fogHex: 0x1d3456, fogDensity: 0.00102,
    sunHex: 0x8db9ff, sunIntensity: 0.62, sunElev: 0.42,
    hemiSky: 0x4e79b8, hemiGround: 0x1b2738, hemiIntensity: 0.38,
    envIntensity: 0.58, glassEmissive: 1.10, plazaWarm: 1.85,
    exposure: 0.98, bloomStrength: 0.13, bloomThreshold: 1.05,
    waterTint: 0x162d48, waterReflect: 0.76
  }),
  night: Object.freeze({
    id: 'night', label: 'Night Hero',
    hdri: './assets/env/kloppenheim_02_puresky_1k.hdr',
    skyFallback: './assets/env/kloofendal_48d_partly_cloudy_puresky_2k.jpg',
    skyTint: 0x627ea8, fogHex: 0x0b1422, fogDensity: 0.00118,
    sunHex: 0x729ad8, sunIntensity: 0.38, sunElev: 0.48,
    hemiSky: 0x263f66, hemiGround: 0x0f1620, hemiIntensity: 0.28,
    envIntensity: 0.42, glassEmissive: 1.65, plazaWarm: 2.35,
    exposure: 1.06, bloomStrength: 0.15, bloomThreshold: 1.00,
    waterTint: 0x0b1b2e, waterReflect: 0.80
  })
});

export const MOOD_ORDER = Object.freeze(['day', 'golden', 'blue', 'night']);

/** Adaptive Quality Tiers (High / Medium / Low) */
export const QUALITY_TIERS = Object.freeze({
  high: Object.freeze({
    id: 'high', label: 'High',
    maxDpr: 2.0, shadowSize: 2048, shadows: true,
    ssao: true, ssr: true, bloom: true, dof: true, fxaa: true,
    targetFps: 60
  }),
  medium: Object.freeze({
    id: 'medium', label: 'Medium',
    maxDpr: 1.25, shadowSize: 1024, shadows: true,
    ssao: true, ssr: false, bloom: true, dof: false, fxaa: true,
    targetFps: 45
  }),
  low: Object.freeze({
    id: 'low', label: 'Low',
    maxDpr: 1.0, shadowSize: 512, shadows: false,
    ssao: false, ssr: false, bloom: false, dof: false, fxaa: false,
    targetFps: 30
  })
});
