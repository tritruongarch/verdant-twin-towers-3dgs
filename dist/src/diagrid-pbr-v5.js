/**
 * Phase 3 — Physically-Based Twin Diagrid Structure, Curved Glass & 7-Tier Podium
 *
 * Spatially registered to the V4 immutable coordinate frame (TOWER_SPEC):
 *   - Twin oval diagrid towers (1.32:1 ratio, H_TALL=200, H_SHORT=151.515, cx=+-24.5)
 *   - Procedural brushed-aluminum metalness/roughness detail on diagrid exoskeleton
 *   - MeshPhysicalMaterial curtain-wall glazing with Fresnel clearcoat & IBL env reflections
 *   - Single parabolic arched glazed skybridge with green roof
 *   - 7-tier organic sweeping green podium with terraced foliage
 *   - All structural elements tagged `userData.structural = true` (INDESTRUCTIBLE in Jolt!)
 */

import * as THREE from 'three';
import { TOWER_SPEC, towerProfile } from './config-v5.js';

function makeGlassMullionTextures() {
  const w = 256, h = 256;
  const colC = document.createElement('canvas'); colC.width = w; colC.height = h;
  const rghC = document.createElement('canvas'); rghC.width = w; rghC.height = h;
  const cg = colC.getContext('2d');
  const rg = rghC.getContext('2d');

  // Subtle architectural glass spandrel bands + interior daylight depth variation
  cg.fillStyle = '#9ec6d8';
  cg.fillRect(0, 0, w, h);
  rg.fillStyle = '#191919'; // roughness ~0.10
  rg.fillRect(0, 0, w, h);

  const rows = 4, cols = 4;
  const rh = h / rows, cw = w / cols;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tint = ((r * 7 + c * 13) % 5 - 2) * 5;
      cg.fillStyle = `rgb(${132 + tint}, ${178 + tint}, ${202 + tint})`;
      cg.fillRect(c * cw + 3, r * rh + 4, cw - 6, rh - 10);
      // subtle interior slab/ceiling darkening
      const grad = cg.createLinearGradient(0, r * rh, 0, (r + 1) * rh);
      grad.addColorStop(0.0, 'rgba(20, 42, 62, 0.34)');
      grad.addColorStop(0.28, 'rgba(180, 224, 240, 0.10)');
      grad.addColorStop(0.84, 'rgba(30, 56, 74, 0.18)');
      grad.addColorStop(1.0, 'rgba(15, 30, 42, 0.45)');
      cg.fillStyle = grad;
      cg.fillRect(c * cw + 3, r * rh + 4, cw - 6, rh - 10);
      // subtle roughness variation per pane
      const rv = 14 + ((r * 11 + c * 5) % 14);
      rg.fillStyle = `rgb(${rv},${rv},${rv})`;
      rg.fillRect(c * cw + 3, r * rh + 4, cw - 6, rh - 10);
    }
    // horizontal spandrel bar
    cg.fillStyle = '#dbe5ec';
    cg.fillRect(0, r * rh, w, 4);
    rg.fillStyle = '#606060';
    rg.fillRect(0, r * rh, w, 4);
  }
  for (let c = 0; c < cols; c++) {
    cg.fillStyle = '#c8d6df';
    cg.fillRect(c * cw, 0, 3, h);
    rg.fillStyle = '#5a5a5a';
    rg.fillRect(c * cw, 0, 3, h);
  }

  const map = new THREE.CanvasTexture(colC);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(6, 14);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughMap = new THREE.CanvasTexture(rghC);
  roughMap.wrapS = roughMap.wrapT = THREE.RepeatWrapping;
  roughMap.repeat.set(6, 14);

  return { map, roughMap };
}

function makeBrushedMetalRoughness() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#404040';
  g.fillRect(0, 0, 128, 128);
  let seed = 4201;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let y = 0; y < 128; y++) {
    const v = Math.floor(42 + rnd() * 34);
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(0, y, 128, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 6);
  return tex;
}

export function buildTwinDiagridPBR() {
  const root = new THREE.Group();
  root.name = 'v5-pbr-twin-diagrid';
  root.userData.structural = true;

  const diagridGroup = new THREE.Group();
  diagridGroup.name = 'diagrid_structure';
  diagridGroup.userData.structural = true;

  const glassGroup = new THREE.Group();
  glassGroup.name = 'curtain_wall_glass';
  glassGroup.userData.structural = true;

  const vegGroup = new THREE.Group();
  vegGroup.name = 'vertical_forest_vegetation';
  vegGroup.userData.structural = true;

  root.add(diagridGroup, vegGroup, glassGroup);

  const glassTex = makeGlassMullionTextures();
  const metalRough = makeBrushedMetalRoughness();

  const mats = {
    diagrid: new THREE.MeshStandardMaterial({
      color: 0xf2f6fa,
      roughness: 0.24,
      roughnessMap: metalRough,
      metalness: 0.68,
      envMapIntensity: 1.35
    }),
    node: new THREE.MeshStandardMaterial({
      color: 0xd9e3ea,
      roughness: 0.20,
      metalness: 0.85,
      envMapIntensity: 1.5
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x9fcbe0,
      map: glassTex.map,
      roughnessMap: glassTex.roughMap,
      roughness: 0.08,
      metalness: 0.14,
      ior: 1.52,
      reflectivity: 0.92,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.84,
      envMapIntensity: 1.55,
      emissive: 0x20405c,
      emissiveIntensity: 0.20,
      side: THREE.DoubleSide
    }),
    podiumGlass: new THREE.MeshPhysicalMaterial({
      color: 0x8bbcd2,
      roughness: 0.12,
      metalness: 0.10,
      clearcoat: 0.85,
      clearcoatRoughness: 0.10,
      transparent: true,
      opacity: 0.72,
      envMapIntensity: 1.35,
      emissive: 0x1e3c54,
      emissiveIntensity: 0.16
    }),
    core: new THREE.MeshStandardMaterial({
      color: 0xd4ddd8,
      roughness: 0.55,
      metalness: 0.12,
      envMapIntensity: 0.75
    }),
    slab: new THREE.MeshStandardMaterial({
      color: 0xebe6dc,
      roughness: 0.68,
      metalness: 0.06,
      envMapIntensity: 0.65
    }),
    podiumEdge: new THREE.MeshStandardMaterial({
      color: 0xf1ece3,
      roughness: 0.58,
      metalness: 0.08,
      envMapIntensity: 0.7
    }),
    lawn: new THREE.MeshStandardMaterial({
      color: 0x4c7e47,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.35
    }),
    foliage: [
      new THREE.MeshStandardMaterial({ color: 0x2f6834, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.3 }),
      new THREE.MeshStandardMaterial({ color: 0x4b8744, roughness: 0.90, metalness: 0.0, envMapIntensity: 0.32 }),
      new THREE.MeshStandardMaterial({ color: 0x6ba652, roughness: 0.88, metalness: 0.0, envMapIntensity: 0.35 })
    ]
  };

  const upVec = new THREE.Vector3(0, 1, 0);
  const strutMats = [];
  const nodeMats = [];
  const slabMats = [];
  const treeLists = [[], [], []];
  const structuralBounds = [];

  function pushTube(arr, p1, p2, r) {
    const dir = new THREE.Vector3().subVectors(p2, p1);
    const len = dir.length();
    if (len < 0.05) return;
    const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(upVec, dir.normalize());
    arr.push(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(r, len, r)));
  }

  function pushTree(x, y, z, s, tone) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, x * 1.7 + z * 2.1, 0)),
      new THREE.Vector3(s, s * (0.76 + Math.abs(Math.sin(x * 0.4 + z * 0.5)) * 0.42), s)
    );
    treeLists[tone % 3].push(m);
  }

  function buildTower(spec, height, id) {
    const { cx, cz, baseRx, baseRz, rings, segs, dSegs } = spec;
    const baseY = TOWER_SPEC.baseY;
    const usableH = height - baseY;

    // Curved glass curtain wall shell
    const gPos = [], gUv = [], gIdx = [];
    for (let i = 0; i <= rings; i++) {
      const t = i / rings;
      const y = baseY + t * usableH;
      const { rx, rz } = towerProfile(t, baseRx * 0.935, baseRz * 0.935);
      for (let j = 0; j <= segs; j++) {
        const a = (j / segs) * Math.PI * 2;
        gPos.push(cx + Math.cos(a) * rx, y, cz + Math.sin(a) * rz);
        gUv.push(j / segs, t);
      }
    }
    const stride = segs + 1;
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segs; j++) {
        const a = i * stride + j, b = a + 1, c = a + stride, d = c + 1;
        gIdx.push(a, b, c, b, d, c);
      }
    }
    const glassGeo = new THREE.BufferGeometry();
    glassGeo.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
    glassGeo.setAttribute('uv', new THREE.Float32BufferAttribute(gUv, 2));
    glassGeo.setIndex(gIdx);
    glassGeo.computeVertexNormals();
    const glassMesh = new THREE.Mesh(glassGeo, mats.glass);
    glassMesh.name = `${id}_glass_curtain`;
    glassMesh.userData.structural = true;
    glassMesh.receiveShadow = true;
    glassGroup.add(glassMesh);

    // Dense white triangulated diagrid exoskeleton + structural cast nodes
    const diagLevels = Math.round(usableH / 8.5);
    const ringPts = [];
    for (let i = 0; i <= diagLevels; i++) {
      const t = i / diagLevels;
      const y = baseY + t * usableH;
      const { rx, rz } = towerProfile(t, baseRx, baseRz);
      const pts = [];
      const phase = (i % 2) * (Math.PI / dSegs);
      for (let j = 0; j < dSegs; j++) {
        const a = (j / dSegs) * Math.PI * 2 + phase;
        pts.push(new THREE.Vector3(cx + Math.cos(a) * rx, y, cz + Math.sin(a) * rz));
      }
      ringPts.push(pts);
    }
    for (let i = 0; i < diagLevels; i++) {
      const t = i / diagLevels;
      const rStrut = 0.56 - 0.16 * t;
      const cur = ringPts[i];
      const nxt = ringPts[i + 1];
      for (let j = 0; j < dSegs; j++) {
        const p = cur[j];
        const pn = cur[(j + 1) % dSegs];
        const pUpA = nxt[j];
        const pUpB = nxt[(j + dSegs - (i % 2 === 0 ? 1 : 0)) % dSegs];
        const pUpC = nxt[(j + (i % 2 === 0 ? 0 : 1)) % dSegs];
        pushTube(strutMats, p, pUpB, rStrut);
        pushTube(strutMats, p, pUpC, rStrut);
        if (i % 2 === 0) pushTube(strutMats, p, pn, rStrut * 0.72);
        // structural node collar
        if (j % 2 === 0 || i % 3 === 0) {
          nodeMats.push(new THREE.Matrix4().compose(p, new THREE.Quaternion(), new THREE.Vector3(rStrut * 1.45, rStrut * 1.45, rStrut * 1.45)));
        }
        // terrace vegetation pockets
        if (i >= 1 && i < diagLevels - 2 && (i + j) % 3 === 0) {
          const vp = p.clone().lerp(pUpA, 0.2);
          pushTree(vp.x * 0.995, vp.y + 0.65, vp.z * 0.995, 1.0 + ((i + j) % 2) * 0.35, (i + j) % 3);
        }
      }
    }

    // Internal floor slabs
    const slabCount = Math.round(usableH / 12.0);
    for (let i = 1; i < slabCount; i++) {
      const t = i / slabCount;
      const y = baseY + t * usableH;
      const { rx, rz } = towerProfile(t, baseRx * 0.91, baseRz * 0.91);
      slabMats.push(new THREE.Matrix4().compose(
        new THREE.Vector3(cx, y, cz),
        new THREE.Quaternion(),
        new THREE.Vector3(rx, 0.85, rz)
      ));
    }

    // Central structural core
    const coreH = usableH * 0.92;
    const cGeo = new THREE.CylinderGeometry(baseRx * 0.27, baseRx * 0.34, coreH, 20);
    cGeo.scale(1, 1, baseRz / baseRx);
    const core = new THREE.Mesh(cGeo, mats.core);
    core.name = `${id}_core`;
    core.position.set(cx, baseY + coreH * 0.5, cz);
    core.castShadow = true;
    core.receiveShadow = true;
    core.userData.structural = true;
    diagridGroup.add(core);

    // Crown ring cap
    const topP = towerProfile(1.0, baseRx, baseRz);
    const cap = new THREE.Mesh(new THREE.TorusGeometry(Math.max(topP.rx, 1.6), 0.55, 8, 28), mats.node);
    cap.rotation.x = Math.PI / 2;
    cap.position.set(cx, height - 1.5, cz);
    cap.userData.structural = true;
    diagridGroup.add(cap);

    structuralBounds.push({
      id, cx, cz, yMin: baseY, yMax: height, rx: baseRx * 1.18, rz: baseRz * 1.18
    });
  }

  buildTower(TOWER_SPEC.tall, TOWER_SPEC.hTall, 'tower_tall');
  buildTower(TOWER_SPEC.short, TOWER_SPEC.hShort, 'tower_short');

  // Single parabolic arched glazed skybridge with green roof
  {
    const { deckY, halfSpan, springY, crownY, halfW, segs } = TOWER_SPEC.skybridge;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2.2, 2.0, halfW * 2), mats.podiumEdge);
    deck.name = 'skybridge_deck';
    deck.position.set(0, deckY, 0);
    deck.castShadow = true;
    deck.receiveShadow = true;
    deck.userData.structural = true;
    diagridGroup.add(deck);

    const glassB = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2.05, 8.8, halfW * 1.68), mats.glass);
    glassB.name = 'skybridge_glass';
    glassB.position.set(0, deckY - 4.7, 0);
    glassB.userData.structural = true;
    glassGroup.add(glassB);

    const bStruts = [], fT = [], fB = [], bT = [], bB = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs, x = -halfSpan + u * halfSpan * 2, p = (u - 0.5) * 2;
      const yb = crownY - (crownY - springY) * p * p;
      const yt = deckY + 1.0 - p * p * 0.5;
      const zs = halfW * (1.0 + 0.16 * p * p);
      fT.push(new THREE.Vector3(x, yt, zs)); fB.push(new THREE.Vector3(x, yb, zs));
      bT.push(new THREE.Vector3(x, yt, -zs)); bB.push(new THREE.Vector3(x, yb, -zs));
    }
    for (let i = 0; i < segs; i++) {
      pushTube(bStruts, fB[i], fB[i + 1], 0.65); pushTube(bStruts, bB[i], bB[i + 1], 0.65);
      pushTube(bStruts, fT[i], fT[i + 1], 0.48); pushTube(bStruts, bT[i], bT[i + 1], 0.48);
      pushTube(bStruts, fB[i], fT[i + 1], 0.36); pushTube(bStruts, fT[i], fB[i + 1], 0.36);
      pushTube(bStruts, bB[i], bT[i + 1], 0.36); pushTube(bStruts, bT[i], bB[i + 1], 0.36);
      pushTube(bStruts, fB[i], bB[i], 0.38);
      pushTube(bStruts, fT[i], bT[i + 1], 0.30); pushTube(bStruts, bT[i], fT[i + 1], 0.30);
    }
    const bInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6), mats.diagrid, bStruts.length);
    bInst.name = 'skybridge_truss';
    bInst.userData.structural = true;
    bStruts.forEach((m, i) => bInst.setMatrixAt(i, m));
    bInst.castShadow = true;
    diagridGroup.add(bInst);

    const lawn = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 1.9, 0.55, halfW * 1.68), mats.lawn);
    lawn.position.set(0, deckY + 1.3, 0);
    lawn.userData.structural = true;
    vegGroup.add(lawn);
    for (let x = -11; x <= 11; x += 2.8) {
      pushTree(x, deckY + 2.4, 4.6, 1.35 + Math.abs(Math.sin(x)) * 0.4, 1);
      pushTree(x + 0.8, deckY + 2.4, -4.6, 1.35, 2);
    }
  }

  // Instanced diagrid struts, nodes, floor slabs
  const diagInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6), mats.diagrid, strutMats.length);
  diagInst.name = 'diagrid_struts_instanced';
  diagInst.userData.structural = true;
  strutMats.forEach((m, i) => diagInst.setMatrixAt(i, m));
  diagInst.castShadow = true; diagInst.receiveShadow = true;
  diagridGroup.add(diagInst);

  if (nodeMats.length) {
    const nodeInst = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), mats.node, nodeMats.length);
    nodeInst.name = 'diagrid_nodes_instanced';
    nodeInst.userData.structural = true;
    nodeMats.forEach((m, i) => nodeInst.setMatrixAt(i, m));
    diagridGroup.add(nodeInst);
  }

  const slabInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 24), mats.slab, slabMats.length);
  slabInst.name = 'tower_slabs_instanced';
  slabInst.userData.structural = true;
  slabMats.forEach((m, i) => slabInst.setMatrixAt(i, m));
  slabInst.castShadow = false; slabInst.receiveShadow = true;
  diagridGroup.add(slabInst);

  // 7-tier sweeping organic green podium
  {
    const { tiers, tierH } = TOWER_SPEC.podium;
    for (let t = 0; t < tiers; t++) {
      const y = t * tierH, frac = 1.0 - t / tiers;
      const rx = 56 + frac * 35 + Math.sin(t * 1.15) * 4;
      const rz = 38 + frac * 24 + Math.cos(t * 0.9) * 3;
      const shape = new THREE.Shape();
      for (let i = 0; i <= 68; i++) {
        const a = (i / 68) * Math.PI * 2;
        const rip = 1.0 + 0.09 * Math.sin(a * 3 + t * 0.4) + 0.05 * Math.cos(a * 2 - t * 0.35);
        const px = Math.cos(a) * rx * rip, pz = Math.sin(a) * rz * rip;
        if (i === 0) shape.moveTo(px, pz); else shape.lineTo(px, pz);
      }
      const arc = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: tierH * 0.72, bevelEnabled: false }), mats.podiumGlass);
      arc.rotation.x = -Math.PI / 2; arc.position.y = y; arc.scale.set(0.955, 0.955, 1);
      arc.userData.structural = true;
      glassGroup.add(arc);

      const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: tierH * 0.3, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.2, bevelSegments: 1 }), mats.podiumEdge);
      slab.rotation.x = -Math.PI / 2; slab.position.y = y + tierH * 0.7; slab.castShadow = true; slab.receiveShadow = true;
      slab.userData.structural = true;
      diagridGroup.add(slab);

      const lawn = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.28, bevelEnabled: false }), mats.lawn);
      lawn.rotation.x = -Math.PI / 2; lawn.position.y = y + tierH + 0.22; lawn.scale.set(0.975, 0.975, 1); lawn.receiveShadow = true;
      lawn.userData.structural = true;
      vegGroup.add(lawn);

      const cnt = Math.floor(38 + frac * 44);
      for (let k = 0; k < cnt; k++) {
        const a = (k / cnt) * Math.PI * 2 + t * 0.31;
        const rip = 1.0 + 0.09 * Math.sin(a * 3 + t * 0.4) + 0.05 * Math.cos(a * 2 - t * 0.35);
        const px = Math.cos(a) * rx * rip * 0.93, pz = Math.sin(a) * rz * rip * 0.93;
        if (Math.hypot(px * 0.8, pz) < 18 && t >= 4) continue;
        pushTree(px, y + tierH + 1.38, pz, 1.45 + (k % 3) * 0.52, k % 3);
      }
    }
  }

  // Vegetation instancing
  const canopyGeo = new THREE.IcosahedronGeometry(1.0, 1);
  treeLists.forEach((list, idx) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(canopyGeo, mats.foliage[idx], list.length);
    im.name = `foliage_tier_${idx}`;
    im.userData.structural = true;
    list.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = true; im.receiveShadow = true;
    vegGroup.add(im);
  });

  // Render ordering: terrain(1) -> splat(2) -> diagrid(3) -> veg(4) -> glass(5)
  diagridGroup.traverse((o) => { if (o.isMesh) o.renderOrder = 3; });
  vegGroup.traverse((o) => { if (o.isMesh) o.renderOrder = 4; });
  glassGroup.traverse((o) => { if (o.isMesh) o.renderOrder = 5; });

  return {
    root,
    diagridGroup,
    glassGroup,
    vegGroup,
    mats,
    structuralBounds,
    stats: {
      struts: strutMats.length,
      nodes: nodeMats.length,
      slabs: slabMats.length,
      trees: treeLists[0].length + treeLists[1].length + treeLists[2].length
    },
    getStructuralSnapshot() {
      const snap = {};
      root.traverse((o) => {
        if (o.userData?.structural && o.name) {
          snap[o.name] = {
            p: [o.position.x, o.position.y, o.position.z],
            q: [o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w],
            s: [o.scale.x, o.scale.y, o.scale.z]
          };
        }
      });
      return snap;
    },
    dispose() {
      glassTex.map.dispose();
      glassTex.roughMap.dispose();
      metalRough.dispose();
      root.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
      Object.values(mats).flat().forEach((m) => m.dispose());
    }
  };
}
