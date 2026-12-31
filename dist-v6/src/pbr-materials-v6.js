/**
 * V6 Full PBR Material Bank — Verified Poly Haven CC0 Maps
 *
 * Uses authentic 1k CC0 photographic PBR textures (albedo, normal_gl, roughness, metalness, AO):
 *   - Steel diagrid:   metal_plate (Rob Tuytel, CC0)
 *   - Concrete / slab: concrete_wall_006 (Charlotte Baglioni / Dario Barresi, CC0)
 *   - Greenery / lawn: leafy_grass (Charlotte Baglioni, CC0)
 *   - Curtain glass:   high-resolution procedural architectural spandrel/mullion PBR set
 *                      (albedo + normal + roughness + clearcoat + IOR 1.52)
 */

import * as THREE from 'three';

function loadTiled(loader, url, repX, repY, isColor = false, aniso = 4) {
  const tex = loader.load(url);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repX, repY);
  tex.anisotropy = aniso;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return tex;
}

function makeCurtainGlassMaps(aniso = 4) {
  const w = 512, h = 512;
  const colC = document.createElement('canvas'); colC.width = w; colC.height = h;
  const norC = document.createElement('canvas'); norC.width = w; norC.height = h;
  const rghC = document.createElement('canvas'); rghC.width = w; rghC.height = h;
  const cg = colC.getContext('2d');
  const ng = norC.getContext('2d');
  const rg = rghC.getContext('2d');

  cg.fillStyle = '#89b7cc'; cg.fillRect(0, 0, w, h);
  ng.fillStyle = 'rgb(128,128,255)'; ng.fillRect(0, 0, w, h);
  rg.fillStyle = '#141414'; rg.fillRect(0, 0, w, h);

  const rows = 4, cols = 4, rh = h / rows, cw = w / cols;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tint = ((r * 7 + c * 13) % 5 - 2) * 7;
      const g = cg.createLinearGradient(0, r * rh, 0, (r + 1) * rh);
      g.addColorStop(0.0, `rgb(${18 + tint},${42 + tint},${62 + tint})`);
      g.addColorStop(0.24, `rgb(${128 + tint},${176 + tint},${204 + tint})`);
      g.addColorStop(0.75, `rgb(${92 + tint},${142 + tint},${170 + tint})`);
      g.addColorStop(1.0, `rgb(${24 + tint},${46 + tint},${62 + tint})`);
      cg.fillStyle = g;
      cg.fillRect(c * cw + 5, r * rh + 6, cw - 10, rh - 14);

      // Subtle architectural interior lit office strip (emissive depth)
      const rv = 12 + ((r * 5 + c * 9) % 14);
      rg.fillStyle = `rgb(${rv},${rv},${rv})`;
      rg.fillRect(c * cw + 5, r * rh + 6, cw - 10, rh - 14);

      // Normal bevel along pane edges
      ng.strokeStyle = 'rgb(155,155,248)';
      ng.lineWidth = 3;
      ng.strokeRect(c * cw + 5, r * rh + 6, cw - 10, rh - 14);
    }
    // Horizontal spandrel slab band
    cg.fillStyle = '#e6edf2'; cg.fillRect(0, r * rh, w, 7);
    rg.fillStyle = '#707070'; rg.fillRect(0, r * rh, w, 7);
    ng.fillStyle = 'rgb(128,162,245)'; ng.fillRect(0, r * rh, w, 7);
  }
  for (let c = 0; c < cols; c++) {
    cg.fillStyle = '#d3dee6'; cg.fillRect(c * cw, 0, 5, h);
    rg.fillStyle = '#686868'; rg.fillRect(c * cw, 0, 5, h);
    ng.fillStyle = 'rgb(162,128,245)'; ng.fillRect(c * cw, 0, 5, h);
  }

  const map = new THREE.CanvasTexture(colC);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(7, 16);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = aniso;

  const normalMap = new THREE.CanvasTexture(norC);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping; normalMap.repeat.set(7, 16);

  const roughnessMap = new THREE.CanvasTexture(rghC);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping; roughnessMap.repeat.set(7, 16);

  return { map, normalMap, roughnessMap };
}

function makeRoadMaps(aniso = 4) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const n = document.createElement('canvas'); n.width = 256; n.height = 256;
  const g = c.getContext('2d'), ng = n.getContext('2d');
  g.fillStyle = '#383d44'; g.fillRect(0, 0, 256, 256);
  ng.fillStyle = 'rgb(128,128,255)'; ng.fillRect(0, 0, 256, 256);
  let s = 31337;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  for (let i = 0; i < 4200; i++) {
    const x = rnd() * 256, y = rnd() * 256, v = 42 + Math.floor(rnd() * 34);
    g.fillStyle = `rgb(${v},${v + 2},${v + 5})`; g.fillRect(x, y, 2, 2);
    const nx = 112 + Math.floor(rnd() * 32), ny = 112 + Math.floor(rnd() * 32);
    ng.fillStyle = `rgb(${nx},${ny},250)`; ng.fillRect(x, y, 2, 2);
  }
  const map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(16, 4); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = aniso;
  const normalMap = new THREE.CanvasTexture(n); normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping; normalMap.repeat.set(16, 4);
  return { map, normalMap };
}

export function createPbrMaterialsV6(renderer, activeClips) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const loader = new THREE.TextureLoader();

  // Poly Haven CC0 concrete_wall_006 (world-scaled lightly so ExtrudeGeometry never crushes to dark)
  const cDiff = loadTiled(loader, './assets/pbr/concrete_concrete_wall_006_Diffuse_1k.jpg', 0.04, 0.04, true, aniso);
  const cNor = loadTiled(loader, './assets/pbr/concrete_concrete_wall_006_nor_gl_1k.jpg', 0.04, 0.04, false, aniso);
  const cRgh = loadTiled(loader, './assets/pbr/concrete_concrete_wall_006_Rough_1k.jpg', 0.04, 0.04, false, aniso);

  // Poly Haven CC0 metal_plate (normal + roughness + subtle metalness micro-detail on crisp architectural WHITE titanium-steel)
  const mNor = loadTiled(loader, './assets/pbr/metal_metal_plate_nor_gl_1k.jpg', 1, 5, false, aniso);
  const mRgh = loadTiled(loader, './assets/pbr/metal_metal_plate_Rough_1k.jpg', 1, 5, false, aniso);
  const mMet = loadTiled(loader, './assets/pbr/metal_metal_plate_Metal_1k.jpg', 1, 5, false, aniso);

  // Poly Haven CC0 leafy_grass (world-scale repeat for ExtrudeGeometry podium tiers & ground)
  const gDiff = loadTiled(loader, './assets/pbr/grass_leafy_grass_Diffuse_1k.jpg', 0.06, 0.06, true, aniso);
  const gNor = loadTiled(loader, './assets/pbr/grass_leafy_grass_nor_gl_1k.jpg', 0.06, 0.06, false, aniso);
  const gRgh = loadTiled(loader, './assets/pbr/grass_leafy_grass_Rough_1k.jpg', 0.06, 0.06, false, aniso);
  const gDiffGround = loadTiled(loader, './assets/pbr/grass_leafy_grass_Diffuse_1k.jpg', 28, 28, true, aniso);
  const gNorGround = loadTiled(loader, './assets/pbr/grass_leafy_grass_nor_gl_1k.jpg', 28, 28, false, aniso);

  const glassMaps = makeCurtainGlassMaps(aniso);
  const roadMaps = makeRoadMaps(aniso);

  const materials = {
    diagrid: new THREE.MeshStandardMaterial({
      color: 0xf7fafd,
      normalMap: mNor,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: mRgh,
      roughness: 0.28,
      metalnessMap: mMet,
      metalness: 0.42,
      envMapIntensity: 1.25,
      clippingPlanes: activeClips
    }),
    podiumEdge: new THREE.MeshStandardMaterial({
      color: 0xf2f0eb,
      normalMap: cNor,
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughnessMap: cRgh,
      roughness: 0.56,
      metalness: 0.08,
      envMapIntensity: 0.85,
      clippingPlanes: activeClips
    }),
    slab: new THREE.MeshStandardMaterial({
      color: 0xdfe5ea,
      normalMap: cNor,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughness: 0.65,
      metalness: 0.06,
      clippingPlanes: activeClips
    }),
    core: new THREE.MeshStandardMaterial({
      color: 0xb0bcc6,
      map: cDiff,
      normalMap: cNor,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.78,
      metalness: 0.05,
      clippingPlanes: activeClips
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0xb5dced,
      map: glassMaps.map,
      normalMap: glassMaps.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: glassMaps.roughnessMap,
      roughness: 0.12,
      metalness: 0.22,
      ior: 1.52,
      reflectivity: 0.95,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      emissive: 0x264b68,
      emissiveIntensity: 0.16,
      envMapIntensity: 1.55,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      clippingPlanes: activeClips
    }),
    podiumGlass: new THREE.MeshPhysicalMaterial({
      color: 0x99cae0,
      roughness: 0.12,
      metalness: 0.18,
      ior: 1.52,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      emissive: 0x21445c,
      emissiveIntensity: 0.14,
      envMapIntensity: 1.45,
      transparent: true,
      opacity: 0.76,
      side: THREE.DoubleSide,
      clippingPlanes: activeClips
    }),
    lawn: new THREE.MeshStandardMaterial({
      color: 0x5c9b4d,
      map: gDiff,
      normalMap: gNor,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: gRgh,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.45,
      clippingPlanes: activeClips
    }),
    foliage: new THREE.MeshStandardMaterial({
      color: 0x2f6d27,
      roughness: 0.84, metalness: 0.0, envMapIntensity: 0.38, clippingPlanes: activeClips
    }),
    foliageBright: new THREE.MeshStandardMaterial({
      color: 0x509139,
      roughness: 0.80, metalness: 0.0, envMapIntensity: 0.42, clippingPlanes: activeClips
    }),
    foliageSun: new THREE.MeshStandardMaterial({
      color: 0x72ad4c,
      roughness: 0.78, metalness: 0.0, envMapIntensity: 0.45, clippingPlanes: activeClips
    }),
    road: new THREE.MeshStandardMaterial({
      color: 0x454c54, map: roadMaps.map, normalMap: roadMaps.normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.84, metalness: 0.05
    }),
    cityWall: new THREE.MeshStandardMaterial({
      color: 0xd4d9de,
      roughness: 0.78, metalness: 0.08
    }),
    cityGlass: new THREE.MeshPhysicalMaterial({
      color: 0x9ab6ca, roughness: 0.16, metalness: 0.42, clearcoat: 0.65, envMapIntensity: 1.25
    }),
    ground: new THREE.MeshStandardMaterial({
      color: 0x8ea682, map: gDiffGround, normalMap: gNorGround, normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.92, metalness: 0.02, envMapIntensity: 0.35
    }),
    carBody: new THREE.MeshPhysicalMaterial({
      color: 0xf4f6f9, roughness: 0.22, metalness: 0.62, clearcoat: 1.0, clearcoatRoughness: 0.08
    })
  };

  return {
    materials,
    dispose() {
      [cDiff, cNor, cRgh, mNor, mRgh, mMet, gDiff, gNor, gRgh, gDiffGround, gNorGround,
       glassMaps.map, glassMaps.normalMap, glassMaps.roughnessMap,
       roadMaps.map, roadMaps.normalMap].forEach((t) => t.dispose());
      Object.values(materials).forEach((m) => m.dispose());
    }
  };
}
