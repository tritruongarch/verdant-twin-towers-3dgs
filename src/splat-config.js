/**
 * Verdant Twin Towers — Three.js r188 3DGS Viewer Configuration
 *
 * PROVENANCE STAMP:
 * Single-image volumetric pseudo-3DGS · Dimensions TBD [UNVERIFIED — DO NOT LOCK] · NOT FOR CONSTRUCTION
 *
 * PLY HEADER PROVENANCE EVIDENCE (verified directly from binary header):
 *   comment Single-image volumetric pseudo-3DGS from Verdant Twin Towers hero DNA;
 *   heuristic + multi-view proportions, NOT a captured 3D reconstruction
 *   element vertex 536071 (binary_little_endian 1.0, 36,453,392 bytes, MD5 0e2f2dd1f2e4c885d97f3b3c179e6fca)
 */

export const PROVENANCE = Object.freeze({
  stamp: 'Single-image volumetric pseudo-3DGS · Dimensions TBD [UNVERIFIED — DO NOT LOCK] · NOT FOR CONSTRUCTION',
  shortStamp: 'Single-image volumetric pseudo-3DGS · TBD [UNVERIFIED — DO NOT LOCK] · NOT FOR CONSTRUCTION',
  plyPath: './assets/verdant-twin-towers.ply',
  expectedVertices: 536071,
  expectedBytes: 36453392,
  expectedMd5: '0e2f2dd1f2e4c885d97f3b3c179e6fca',
  expectedThreeRevision: '188',
  trainingMethod: 'synthetic-volumetric',
  trainingEvidence:
    'PLY header explicitly declares synthetic single-image volumetric pseudo-3DGS (neither gsplat MCMC nor Mip-Splatting).'
});

/**
 * EWA Splatting & Antialiasing Decision Matrix (Provenance-Gated)
 *
 * 1) gsplat MCMC:
 *      antialiased: false, filterSize: 0.3
 *      Standard Zwicker EWA 2D low-pass (0.3 px^2) without Mip-Splatting alpha attenuation.
 *
 * 2) Mip-Splatting (Yu et al., CVPR 2024) — ONLY when trained with 3D smoothing + 2D Mip filter:
 *      antialiased: true, filterSize: 0.1
 *      Applies screen-space alpha compensation sqrt(det(Sigma_2D) / det(Sigma_2D + s*I)) with s = 0.1 px^2.
 *
 * 3) Synthetic Volumetric Pseudo-3DGS (THIS ASSET — neither gsplat MCMC nor Mip-Splatting):
 *      antialiased: false, filterSize: 0.3
 *      Justification: The 536,071 splats were synthesized directly from hero image unprojection +
 *      heuristic volumetric extrusion with thin facade minor-axis scales (median scale_2 = 0.0014) and
 *      high sigmoid alpha (median 0.9800). They were NOT trained with Mip-Splatting's 3D smoothing kernel;
 *      enabling Mip alpha attenuation attenuates grazing sub-pixel facade splats and introduces pinholes,
 *      whereas standard Zwicker EWA (antialiased: false, filterSize: 0.3 px^2) preserves continuous
 *      solid-surface coverage and matches the reference MP4 rasterizer.
 */
export const EWA_LOCK = Object.freeze({ antialiased: false, filterSize: 0.3 });
export const EWA_PROFILES = Object.freeze({
  'synthetic-volumetric': Object.freeze({
    id: 'synthetic-volumetric',
    label: 'Synthetic Volumetric (Default · EWA 0.3)',
    antialiased: false,
    filterSize: 0.3,
    provenanceNote: 'Active by PLY header provenance: synthetic single-image volumetric pseudo-3DGS (not gsplat MCMC, not Mip-Splatting).'
  }),
  'gsplat-mcmc': Object.freeze({
    id: 'gsplat-mcmc',
    label: 'gsplat MCMC (antialiased:false · 0.3)',
    antialiased: false,
    filterSize: 0.3,
    provenanceNote: 'Standard gsplat MCMC branch: antialiased:false, filterSize:0.3 px^2.'
  }),
  'mip-splatting': Object.freeze({
    id: 'mip-splatting',
    label: 'Mip-Splatting (LOCKED aa:false · 0.3)',
    antialiased: false,
    filterSize: 0.3,
    provenanceNote: 'Mip-Splatting branch (use ONLY for Mip-Splatting-trained scenes): antialiased:true, filterSize:0.1 px^2.'
  })
});

export const DEFAULT_EWA_PROFILE = 'synthetic-volumetric';

/**
 * Quality presets — default is ALWAYS Ultra (stride=1, 100% splat density, zero silent degradation).
 * Lower-density presets are opt-in only and explicitly documented in UI + README.
 */
export const QUALITY_PRESETS = Object.freeze({
  ultra: Object.freeze({
    id: 'ultra',
    label: 'Ultra · 100% (536k · DPR ≤ 2.0)',
    stride: 1,
    maxDpr: 2.0,
    description: 'Exact PLY at stride=1 (100% density, all 536,071 Gaussians), full Float32 GPU textures, DPR cap 2.0.'
  }),
  high: Object.freeze({
    id: 'high',
    label: 'High · 100% (536k · DPR ≤ 1.5)',
    stride: 1,
    maxDpr: 1.5,
    description: 'Exact PLY at stride=1 (100% density, all 536,071 Gaussians), DPR cap 1.5 for smoother 4K/HiDPI frame rates.'
  }),
  balanced: Object.freeze({
    id: 'balanced',
    label: 'Balanced · 50% (stride=2 · DPR ≤ 1.25)',
    stride: 2,
    maxDpr: 1.25,
    description: 'Opt-in stride=2 (268,036 Gaussians, 50% density) for low-end mobile GPUs. Never enabled silently.'
  })
});

export const DEFAULT_QUALITY_ID = 'ultra';

/**
 * Camera & Orbit Configuration calibrated to verdant-twin-towers-360-orbit.mp4
 * (720x1280 9:16 portrait, 30 fps, 240 frames, 8.0s seamless 0->360 deg azimuth, 0->+24.6->0 deg elevation).
 *
 * Coordinate conversion from left-handed PLY (+X right, +Y up, +Z away from hero cam)
 * to right-handed Three.js Y-up (+X right, +Y up, -Z forward):
 *   x' =  x
 *   y' =  y
 *   z' = -(z - ORIGIN_Z_SHIFT)
 * where ORIGIN_Z_SHIFT = 1.88 centers the twin towers cleanly at world Z = 0.
 */
export const SCENE_CONFIG = Object.freeze({
  originZShift: 1.88,
  target: Object.freeze([0.0, 0.0, 0.0]),
  orbitRadius: 5.25,
  orbitRadiusBreath: 0.05,
  fovYDeg: 42.3,
  near: 0.05,
  far: 120.0,
  loopDurationSec: 8.0,
  maxElevationDeg: 24.6,
  // Match clip sky zenith fallback color (#7cb4e8) behind sky dome splats
  clearColorHex: 0x9ec4e8,
  minDistance: 1.6,
  maxDistance: 14.0
});
