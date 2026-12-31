/**
 * V6 Architectural Scene Builder — Exact V3 Twin Diagrid DNA + Planar Reflector Water
 *
 * Preserves V3 exact proportions:
 *   - Twin oval diagrid towers (1.32:1 height ratio, H_TALL=200, H_SHORT=151.515, cx=+-24.5)
 *   - Single parabolic arched glazed skybridge with green roof
 *   - 7-tier sweeping organic green podium + courtyard colonnade & reflecting pool
 *   - TRUE planar mirror Reflector foreground reflecting basin (Blender Cycles reflection look!)
 *   - Exact Explode (`diagrid`, `slabs`, `skybridge`) & Clipping Section Planes (`A-A` / `B-B`)
 *   - Surrounding urban context blocks + animated ring-road traffic
 */

import * as THREE from 'three';
import { Reflector } from '../vendor/three-addons/objects/Reflector.js';

function towerProfile(t, baseRx, baseRz) {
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

export function buildSceneV6(scene, materials) {
  const groups = {
    city: new THREE.Group(),
    traffic: new THREE.Group(),
    podium: new THREE.Group(),
    coreSlab: new THREE.Group(),
    glazing: new THREE.Group(),
    diagrid: new THREE.Group(),
    skybridge: new THREE.Group(),
    foliage: new THREE.Group()
  };
  Object.values(groups).forEach((g) => scene.add(g));

  // Ground plane
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(3600, 3600), materials.ground);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.25;
  ground.receiveShadow = true;
  groups.city.add(ground);

  // Elevated curved ring road
  const ring = new THREE.Mesh(new THREE.RingGeometry(106, 118, 96), materials.road);
  ring.rotation.x = -Math.PI / 2;
  ring.scale.set(1.25, 0.88, 1);
  ring.position.y = 0.30;
  ring.receiveShadow = true;
  groups.city.add(ring);

  // Entry plaza apron
  const plaza = new THREE.Mesh(new THREE.BoxGeometry(118, 0.65, 52), materials.podiumEdge);
  plaza.position.set(0, 0.08, 86);
  plaza.receiveShadow = true;
  groups.city.add(plaza);

  // === TRUE PLANAR MIRROR REFLECTING BASIN (Three.js Reflector + tinted water glaze) ===
  const lakeGeo = new THREE.CircleGeometry(34, 64);
  const lakeReflector = new Reflector(lakeGeo, {
    clipBias: 0.004,
    textureWidth: 512,
    textureHeight: 512,
    color: 0x6ea6bf
  });
  lakeReflector.rotation.x = -Math.PI / 2;
  lakeReflector.scale.set(1.95, 0.82, 1);
  lakeReflector.position.set(0, 0.44, 134);
  lakeReflector.name = 'basin_planar_reflector';
  groups.city.add(lakeReflector);

  // Subtle translucent tinted water glaze on top of reflector for depth & mood response
  const waterGlazeMat = new THREE.MeshPhysicalMaterial({
    color: 0x266f8d,
    roughness: 0.06,
    metalness: 0.12,
    ior: 1.333,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.38,
    envMapIntensity: 1.6
  });
  const lakeGlaze = new THREE.Mesh(new THREE.CircleGeometry(34, 64), waterGlazeMat);
  lakeGlaze.rotation.x = -Math.PI / 2;
  lakeGlaze.scale.set(1.95, 0.82, 1);
  lakeGlaze.position.set(0, 0.48, 134);
  groups.city.add(lakeGlaze);

  const lakeRim = new THREE.Mesh(new THREE.RingGeometry(33.5, 36.2, 64), materials.podiumEdge);
  lakeRim.rotation.x = -Math.PI / 2;
  lakeRim.scale.set(1.95, 0.82, 1);
  lakeRim.position.set(0, 0.49, 134);
  groups.city.add(lakeRim);

  // Outer urban context blocks (deterministic, clear sightline to hero basin)
  {
    const bGeo = new THREE.BoxGeometry(1, 1, 1);
    const matsA = [], matsB = [];
    let s = 2026;
    const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    for (let i = 0; i < 180; i++) {
      const a = rnd() * Math.PI * 2;
      const dist = 195 + rnd() * 620;
      const px = Math.cos(a) * dist;
      const pz = Math.sin(a) * dist;
      if (pz > 82 && pz < 190 && Math.abs(px) < 92) continue;
      const w = 14 + rnd() * 24;
      const d = 14 + rnd() * 24;
      const h = 10 + Math.pow(rnd(), 2.0) * 52;
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(px, h * 0.5 - 0.15, pz),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.floor(rnd() * 4) * Math.PI * 0.25, 0)),
        new THREE.Vector3(w, h, d)
      );
      if (rnd() > 0.36) matsA.push(m); else matsB.push(m);
    }
    const instA = new THREE.InstancedMesh(bGeo, materials.cityWall, matsA.length);
    matsA.forEach((m, i) => instA.setMatrixAt(i, m));
    instA.castShadow = true; instA.receiveShadow = true;
    groups.city.add(instA);

    const instB = new THREE.InstancedMesh(bGeo, materials.cityGlass, matsB.length);
    matsB.forEach((m, i) => instB.setMatrixAt(i, m));
    instB.castShadow = true; instB.receiveShadow = true;
    groups.city.add(instB);
  }

  // Ring-road traffic cars
  const cars = [];
  {
    const cGeo = new THREE.BoxGeometry(2.2, 1.0, 4.2);
    for (let i = 0; i < 28; i++) {
      const mesh = new THREE.Mesh(cGeo, materials.carBody);
      const lane = i % 2 === 0 ? 109.5 : 114.5;
      const speed = (i % 2 === 0 ? 1 : -1) * (0.045 + (i % 3) * 0.012);
      mesh.castShadow = true;
      cars.push({ mesh, lane, speed, angle: (i / 28) * Math.PI * 2 });
      groups.traffic.add(mesh);
    }
  }

  // Helper vectors/arrays
  const upVec = new THREE.Vector3(0, 1, 0);
  const strutMats = [];
  const nodeMats = [];
  const slabEntries = [];
  const treesDark = [], treesMid = [], treesSun = [];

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
      new THREE.Vector3(s, s * (0.78 + Math.abs(Math.sin(x * 0.4 + z * 0.5)) * 0.42), s)
    );
    if (tone === 0) treesDark.push(m);
    else if (tone === 1) treesMid.push(m);
    else treesSun.push(m);
  }

  function buildTower(cx, cz, height, baseRx, baseRz, rings, segs, dSegs) {
    const baseY = 12, usableH = height - baseY;

    // Curved glazed curtain-wall shell
    const gPos = [], gUv = [], gIdx = [];
    for (let i = 0; i <= rings; i++) {
      const t = i / rings, y = baseY + t * usableH;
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
    const gGeo = new THREE.BufferGeometry();
    gGeo.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
    gGeo.setAttribute('uv', new THREE.Float32BufferAttribute(gUv, 2));
    gGeo.setIndex(gIdx);
    gGeo.computeVertexNormals();
    const gMesh = new THREE.Mesh(gGeo, materials.glass);
    gMesh.receiveShadow = true;
    groups.glazing.add(gMesh);

    // Dense triangulated steel diagrid exoskeleton + structural nodes
    const dRings = Math.floor(rings * 0.78);
    const ringPts = [];
    for (let i = 0; i <= dRings; i++) {
      const t = i / dRings, y = baseY + t * usableH;
      const { rx, rz } = towerProfile(t, baseRx, baseRz);
      const pts = [];
      const phase = (i % 2) * (Math.PI / dSegs);
      for (let j = 0; j < dSegs; j++) {
        const a = (j / dSegs) * Math.PI * 2 + phase;
        pts.push(new THREE.Vector3(cx + Math.cos(a) * rx, y, cz + Math.sin(a) * rz));
      }
      ringPts.push(pts);
    }
    for (let i = 0; i < dRings; i++) {
      const t = i / dRings;
      const rStrut = 0.56 - 0.16 * t;
      const cur = ringPts[i], nxt = ringPts[i + 1];
      for (let j = 0; j < dSegs; j++) {
        const p = cur[j];
        const pn = cur[(j + 1) % dSegs];
        const pUpA = nxt[j];
        const pUpB = nxt[(j + dSegs - (i % 2 === 0 ? 1 : 0)) % dSegs];
        const pUpC = nxt[(j + (i % 2 === 0 ? 0 : 1)) % dSegs];
        pushTube(strutMats, p, pUpB, rStrut);
        pushTube(strutMats, p, pUpC, rStrut);
        if (i % 2 === 0) pushTube(strutMats, p, pn, rStrut * 0.72);
        if (j % 2 === 0 || i % 3 === 0) {
          nodeMats.push(new THREE.Matrix4().compose(p, new THREE.Quaternion(), new THREE.Vector3(rStrut * 1.48, rStrut * 1.48, rStrut * 1.48)));
        }
        if (i >= 1 && i < dRings - 2 && (i + j) % 3 === 0) {
          const vp = p.clone().lerp(pUpA, 0.2);
          pushTree(vp.x * 0.995, vp.y + 0.65, vp.z * 0.995, 1.05 + ((i + j) % 2) * 0.35, (i + j) % 3);
        }
      }
    }

    // Internal floor slabs (stored individually so Explode slider fans them out cleanly!)
    const slabCount = Math.round(usableH / 12.0);
    for (let i = 1; i < slabCount; i++) {
      const t = i / slabCount, y = baseY + t * usableH;
      const { rx, rz } = towerProfile(t, baseRx * 0.91, baseRz * 0.91);
      const sGeo = new THREE.CylinderGeometry(1, 1, 0.85, 24);
      const slab = new THREE.Mesh(sGeo, materials.slab);
      slab.scale.set(rx, 1, rz);
      slab.position.set(cx, y, cz);
      slab.receiveShadow = true;
      groups.coreSlab.add(slab);
      slabEntries.push({ mesh: slab, baseY: y, t, cx });
    }

    // Central concrete core
    const coreH = usableH * 0.92;
    const cGeo = new THREE.CylinderGeometry(baseRx * 0.27, baseRx * 0.34, coreH, 24);
    cGeo.scale(1, 1, baseRz / baseRx);
    const core = new THREE.Mesh(cGeo, materials.core);
    core.position.set(cx, baseY + coreH * 0.5, cz);
    core.castShadow = true; core.receiveShadow = true;
    groups.coreSlab.add(core);
  }

  const H_TALL = 200, H_SHORT = H_TALL / 1.32;
  buildTower(-24.5, 0, H_TALL, 15.2, 23.0, 34, 38, 22);
  buildTower(24.5, 0, H_SHORT, 12.8, 19.2, 28, 34, 20);

  // Single parabolic arched glazed skybridge with green roof
  {
    const deckY = 60.5, halfSpan = 14.5, springY = 43.5, crownY = 53.5, halfW = 7.4;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2.2, 2.0, halfW * 2), materials.podiumEdge);
    deck.position.set(0, deckY, 0); deck.castShadow = true; deck.receiveShadow = true;
    groups.skybridge.add(deck);

    const glassB = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2.05, 8.8, halfW * 1.68), materials.glass);
    glassB.position.set(0, deckY - 4.7, 0);
    groups.skybridge.add(glassB);

    const segs = 14, bStruts = [], fT = [], fB = [], bT = [], bB = [];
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
      pushTube(bStruts, fT[i], bT[i + 1], 0.3); pushTube(bStruts, bT[i], fT[i + 1], 0.3);
    }
    const inst = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8), materials.diagrid, bStruts.length);
    bStruts.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.castShadow = true;
    groups.skybridge.add(inst);

    const lawn = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 1.9, 0.55, halfW * 1.68), materials.lawn);
    lawn.position.set(0, deckY + 1.3, 0);
    groups.skybridge.add(lawn);
    for (let x = -11; x <= 11; x += 2.8) {
      pushTree(x, deckY + 2.4, 4.6, 1.35 + Math.abs(Math.sin(x)) * 0.4, 1);
      pushTree(x + 0.8, deckY + 2.4, -4.6, 1.35, 2);
    }
  }

  // Diagrid struts & node collars instanced
  const diagInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8), materials.diagrid, strutMats.length);
  strutMats.forEach((m, i) => diagInst.setMatrixAt(i, m));
  diagInst.castShadow = true; diagInst.receiveShadow = true;
  groups.diagrid.add(diagInst);

  const nodeInst = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), materials.diagrid, nodeMats.length);
  nodeMats.forEach((m, i) => nodeInst.setMatrixAt(i, m));
  groups.diagrid.add(nodeInst);

  // 7-tier sweeping organic green podium + courtyard reflecting pool & colonnade
  const tiers = 7, tierH = 3.2;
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
    const arc = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: tierH * 0.72, bevelEnabled: false }), materials.podiumGlass);
    arc.rotation.x = -Math.PI / 2; arc.position.y = y; arc.scale.set(0.955, 0.955, 1);
    groups.podium.add(arc);

    const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: tierH * 0.3, bevelEnabled: true, bevelThickness: 0.18, bevelSize: 0.22, bevelSegments: 1 }), materials.podiumEdge);
    slab.rotation.x = -Math.PI / 2; slab.position.y = y + tierH * 0.7; slab.castShadow = true; slab.receiveShadow = true;
    groups.podium.add(slab);

    const lawn = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.28, bevelEnabled: false }), materials.lawn);
    lawn.rotation.x = -Math.PI / 2; lawn.position.y = y + tierH + 0.12; lawn.scale.set(0.975, 0.975, 1); lawn.receiveShadow = true;
    groups.podium.add(lawn);

    const cnt = Math.floor(38 + frac * 44);
    for (let k = 0; k < cnt; k++) {
      const a = (k / cnt) * Math.PI * 2 + t * 0.31;
      const rip = 1.0 + 0.09 * Math.sin(a * 3 + t * 0.4) + 0.05 * Math.cos(a * 2 - t * 0.35);
      const px = Math.cos(a) * rx * rip * 0.93, pz = Math.sin(a) * rz * rip * 0.93;
      if (Math.hypot(px * 0.8, pz) < 18 && t >= 4) continue;
      pushTree(px, y + tierH + 1.25, pz, 1.45 + (k % 3) * 0.52, k % 3);
    }
  }

  // Courtyard reflecting pool & perimeter columns
  const courtyardPool = new THREE.Mesh(new THREE.CylinderGeometry(14.5, 14.5, 0.4, 32), waterGlazeMat);
  courtyardPool.scale.set(1.18, 1, 0.74);
  courtyardPool.position.set(0, tiers * tierH + 0.38, 0);
  groups.podium.add(courtyardPool);

  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 4.8, 10), materials.podiumEdge);
    col.position.set(Math.cos(a) * 19, tiers * tierH + 2.4, Math.sin(a) * 12.6);
    col.castShadow = true;
    groups.podium.add(col);
  }

  // Foliage instancing
  const canopyGeo = new THREE.IcosahedronGeometry(1.0, 1);
  [[treesDark, materials.foliage], [treesMid, materials.foliageBright], [treesSun, materials.foliageSun]].forEach(([list, mat]) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(canopyGeo, mat, list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = true; im.receiveShadow = true;
    groups.foliage.add(im);
  });

  function applyExplode(exp) {
    groups.diagrid.position.y = exp * 105;
    groups.skybridge.position.z = exp * 36;
    groups.skybridge.position.y = exp * 14;
    for (const e of slabEntries) {
      e.mesh.position.y = e.baseY + exp * (e.t * 48 - 10);
      e.mesh.position.x = e.cx + (e.cx < 0 ? -1 : 1) * exp * 14;
    }
  }

  function updateTraffic(dt) {
    for (const c of cars) {
      c.angle += c.speed * dt;
      c.mesh.position.set(Math.cos(c.angle) * c.lane * 1.25, 0.85, Math.sin(c.angle) * c.lane * 0.88);
      c.mesh.lookAt(
        Math.cos(c.angle + (c.speed > 0 ? 0.05 : -0.05)) * c.lane * 1.25,
        0.85,
        Math.sin(c.angle + (c.speed > 0 ? 0.05 : -0.05)) * c.lane * 0.88
      );
    }
  }

  return {
    groups,
    lakeReflector,
    waterGlazeMat,
    applyExplode,
    updateTraffic,
    stats: {
      struts: strutMats.length,
      nodes: nodeMats.length,
      slabs: slabEntries.length,
      trees: treesDark.length + treesMid.length + treesSun.length,
      cars: cars.length
    }
  };
}
