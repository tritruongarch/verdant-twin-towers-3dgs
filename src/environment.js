/**
 * Verdant Twin Towers — procedural environment combo (photoreal mode only).
 * Sky dome + procedural HDRI (PMREM) + sun/hemisphere + fog + ground/roads/
 * city massing/trees/water/podium. All geometry/textures generated in code:
 * no external assets, no licence encumbrance. Inspired by OSM/Overture city
 * context + Poly Haven/ambientCG CC0 environment practice (see credits.html).
 * Concept visualisation — NOT FOR CONSTRUCTION.
 */
import * as THREE from 'three';

const GROUND_Y = -1.70; // measured splat ground band (PLY y 5th pct ≈ -1.67)

function seededRand(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function makeSkyTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#2e6fc2'); grad.addColorStop(0.42, '#7cb4e8');
  grad.addColorStop(0.55, '#cfe6f7'); grad.addColorStop(0.62, '#e8f0e9');
  grad.addColorStop(1.0, '#5d7263');
  g.fillStyle = grad; g.fillRect(0, 0, 1024, 512);
  // sun glow (azimuth ~35°, elevation ~38°)
  const sx = 1024 * 0.60, sy = 512 * 0.30;
  const sun = g.createRadialGradient(sx, sy, 2, sx, sy, 190);
  sun.addColorStop(0, 'rgba(255,252,235,1)'); sun.addColorStop(0.08, 'rgba(255,240,200,0.95)');
  sun.addColorStop(0.35, 'rgba(255,225,170,0.35)'); sun.addColorStop(1, 'rgba(255,225,170,0)');
  g.fillStyle = sun; g.fillRect(0, 0, 1024, 512);
  // soft procedural clouds
  const rnd = seededRand(20261227);
  for (let i = 0; i < 90; i++) {
    const x = rnd() * 1024, y = 40 + rnd() * 200, r = 24 + rnd() * 80;
    const cl = g.createRadialGradient(x, y, 1, x, y, r);
    cl.addColorStop(0, `rgba(255,255,255,${0.10 + rnd() * 0.16})`);
    cl.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = cl;
    g.beginPath(); g.ellipse(x, y, r * 1.9, r * 0.42, 0, 0, Math.PI * 2); g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildEnvironment(scene, renderer) {
  const group = new THREE.Group();
  group.name = 'verdant-environment-combo';
  const rnd = seededRand(536071);

  // --- Environment lighting: procedural HDRI -> PMREM + sun + hemisphere ---
  const skyTex = makeSkyTexture();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const pmremRT = pmrem.fromEquirectangular(skyTex);
  scene.environment = pmremRT.texture;
  scene.environmentIntensity = 0.85;
  pmrem.dispose(); // PMREM generator disposed immediately (Carbon gap 5)
  const pmremDisposed = true;
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(55, 32, 16),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, toneMapped: true, depthTest: false, depthWrite: false })
  );
  sky.name = 'sky-dome'; sky.renderOrder = -1000; sky.frustumCulled = false; group.add(sky);

  scene.fog = new THREE.Fog(0xcfe0ee, 16, 52);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
  sun.position.set(9, 13, 6); group.add(sun);
  group.add(new THREE.HemisphereLight(0xbfe0ff, 0x4d6650, 0.75));
  group.add(new THREE.AmbientLight(0xffffff, 0.12));

  const std = (color, rough = 0.9, metal = 0.0) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, envMapIntensity: 0.7, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });

  // --- Ground / park base ---
  const ground = new THREE.Mesh(new THREE.CircleGeometry(34, 64), std(0x5f7d5a, 1));
  ground.rotation.x = -Math.PI / 2; ground.position.y = GROUND_Y; ground.renderOrder = 0; group.add(ground);
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(3.1, 48), std(0xb9b3a4, 0.85));
  plaza.rotation.x = -Math.PI / 2; plaza.position.y = GROUND_Y + 0.012; plaza.renderOrder = 1; group.add(plaza);

  // --- Podium under towers ---
  const podium = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 2.05, 0.22, 48), std(0x8f9a8d, 0.7, 0.05));
  podium.position.y = GROUND_Y + 0.11; podium.renderOrder = 3; group.add(podium); // below splat renderOrder 10
  const podiumGreen = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.85, 0.07, 48), std(0x4e7a4a, 1));
  podiumGreen.position.y = GROUND_Y + 0.255; podiumGreen.renderOrder = 3; group.add(podiumGreen);

  // --- Roads: ring + avenues with lane markings ---
  const roadMat = std(0x33383d, 0.95);
  const ring = new THREE.Mesh(new THREE.RingGeometry(3.35, 4.05, 72), roadMat);
  ring.rotation.x = -Math.PI / 2; ring.position.y = GROUND_Y + 0.02; ring.renderOrder = 1; group.add(ring);
  for (let i = 0; i < 4; i++) {
    const ave = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 26), roadMat);
    ave.rotation.x = -Math.PI / 2; ave.rotation.z = i * Math.PI / 2 + 0.4;
    ave.position.y = GROUND_Y + 0.018; ave.renderOrder = 1; group.add(ave);
  }
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf5f2df });
  const dashGeo = new THREE.PlaneGeometry(0.045, 0.34);
  const dashes = new THREE.InstancedMesh(dashGeo, dashMat, 72);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    e.set(-Math.PI / 2, 0, -a); q.setFromEuler(e);
    v3.set(Math.sin(a) * 3.7, GROUND_Y + 0.03, Math.cos(a) * 3.7);
    m4.compose(v3, q, s3); dashes.setMatrixAt(i, m4);
  }
  group.add(dashes);

  // --- City massing ring (low context blocks, deterministic) ---
  const blockGeo = new THREE.BoxGeometry(1, 1, 1);
  const blockMat = std(0xffffff, 0.82, 0.04);
  const NB = 190;
  const blocks = new THREE.InstancedMesh(blockGeo, blockMat, NB);
  const palette = [0xcbbfa8, 0xb7c0c4, 0xa8b8a4, 0xd6cfc0, 0x9fb4c0, 0xc4a98f].map(h => new THREE.Color(h));
  let placed = 0, guard = 0;
  while (placed < NB && guard++ < 4000) {
    const a = rnd() * Math.PI * 2, r = 5.2 + rnd() * 13.5;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    if (Math.abs(((a - 0.4) % (Math.PI / 2) + Math.PI / 2) % (Math.PI / 2)) < 0.09) continue; // keep avenues clear
    const w = 0.55 + rnd() * 1.15, d = 0.55 + rnd() * 1.15;
    const h = (0.35 + Math.pow(rnd(), 2) * 1.9) * (r > 12 ? 1.5 : 1);
    e.set(0, a + (rnd() - 0.5) * 0.25, 0); q.setFromEuler(e);
    v3.set(x, GROUND_Y + h / 2, z); s3.set(w, h, d);
    m4.compose(v3, q, s3); blocks.setMatrixAt(placed, m4);
    blocks.setColorAt(placed, palette[Math.floor(rnd() * palette.length)]);
    placed++;
  }
  blocks.count = placed; s3.set(1, 1, 1); group.add(blocks);

  // --- Trees: instanced canopy + trunks ---
  const NT = 260;
  const canopy = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.16, 1), std(0xffffff, 1), NT);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.018, 0.026, 0.22, 5), std(0x5b4632, 1), NT);
  const greens = [0x3e6b3a, 0x55804a, 0x6d9455, 0x2f5c36].map(h => new THREE.Color(h));
  for (let i = 0; i < NT; i++) {
    const a = rnd() * Math.PI * 2;
    const r = i < 60 ? 2.35 + rnd() * 0.8 : 4.35 + rnd() * 11;
    const x = Math.sin(a) * r, z = Math.cos(a) * r, sc = 0.75 + rnd() * 0.9;
    e.set(0, rnd() * Math.PI, 0); q.setFromEuler(e);
    v3.set(x, GROUND_Y + 0.11 * sc, z); s3.set(sc, sc, sc); m4.compose(v3, q, s3);
    trunks.setMatrixAt(i, m4);
    v3.set(x, GROUND_Y + (0.22 + 0.13) * sc, z); m4.compose(v3, q, s3);
    canopy.setMatrixAt(i, m4);
    canopy.setColorAt(i, greens[Math.floor(rnd() * greens.length)]);
  }
  s3.set(1, 1, 1); group.add(canopy, trunks);

  // --- Water: reflective river/lake strip ---
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(46, 4.6),
    new THREE.MeshStandardMaterial({ color: 0x2e6f96, roughness: 0.12, metalness: 0.55, envMapIntensity: 1.5, transparent: true, opacity: 0.94, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  );
  water.rotation.x = -Math.PI / 2; water.rotation.z = 0.62;
  water.position.set(6.5, GROUND_Y + 0.008, 9.5); water.renderOrder = 2; group.add(water);

  // --- Cars on ring road ---
  const cars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 0.045, 0.2), std(0xffffff, 0.35, 0.6), 26);
  const carCols = [0xe8e8e8, 0x30455c, 0x8c2f2f, 0xc0c6cc, 0x2c5c46].map(h => new THREE.Color(h));
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, lane = rnd() > 0.5 ? 3.53 : 3.87;
    e.set(0, a + (lane < 3.7 ? Math.PI : 0), 0); q.setFromEuler(e);
    v3.set(Math.sin(a) * lane, GROUND_Y + 0.045, Math.cos(a) * lane); s3.set(1, 1, 1);
    m4.compose(v3, q, s3); cars.setMatrixAt(i, m4);
    cars.setColorAt(i, carCols[Math.floor(rnd() * carCols.length)]);
  }
  group.add(cars);


  // --- Code-rebuilt twin towers from orbit clip (DNA: 2 slender twisting
  // towers, stacked curved balconies, dense greenery, glass crowns,
  // exactly 1 low-mid skybridge, tiered green podium) ---
  const towers=new THREE.Group();towers.name='code-rebuilt-twin-towers';
  const glass=new THREE.MeshPhysicalMaterial({color:0x9fc8d8,roughness:0.12,metalness:0.1,transparent:true,opacity:0.72,envMapIntensity:1.6});
  const slabMat=std(0xe8e2d4,0.55,0.05),coreMat=std(0xcfd8d2,0.35,0.15);
  const FLOORS=56,H=3.35;
  const balc=new THREE.InstancedMesh(new THREE.CylinderGeometry(1,1,0.018,28),slabMat,FLOORS*2);
  const green=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.055,1),std(0xffffff,1),FLOORS*2*7);
  let bi=0,gi=0;const gcols=[0x2f6b35,0x4c8a45,0x6fae56,0x3d7a3a].map(h=>new THREE.Color(h));
  for(const sx of [-0.56,0.56]){
    const core=new THREE.Mesh(new THREE.CylinderGeometry(0.20,0.30,H,24),coreMat);
    core.position.set(sx,GROUND_Y+H/2+0.18,0);towers.add(core);
    const crown=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.20,0.42,24),glass);
    crown.position.set(sx,GROUND_Y+H+0.38,0);crown.rotation.z=sx<0?0.10:-0.10;towers.add(crown);
    for(let f=0;f<FLOORS;f++){
      const t=f/(FLOORS-1),y=GROUND_Y+0.22+t*H,r=0.34-0.11*t+0.025*Math.sin(t*9+sx);
      const twist=t*0.85*(sx<0?1:-1);
      e.set(0,twist,0);q.setFromEuler(e);v3.set(sx+0.05*Math.sin(t*5),y,0.04*Math.cos(t*5));s3.set(r,1,r*0.82);
      m4.compose(v3,q,s3);balc.setMatrixAt(bi++,m4);
      for(let k=0;k<7;k++){const a=rnd()*Math.PI*2,rr=r*(0.82+rnd()*0.25);
        v3.set(sx+Math.sin(a)*rr,y+0.035,Math.cos(a)*rr*0.82);const sc=0.7+rnd()*1.1;s3.set(sc,sc*0.75,sc);
        e.set(0,rnd()*3,0);q.setFromEuler(e);m4.compose(v3,q,s3);green.setMatrixAt(gi,m4);
        green.setColorAt(gi,gcols[Math.floor(rnd()*gcols.length)]);gi++;}
    }
  }
  s3.set(1,1,1);towers.add(balc,green);
  const bridge=new THREE.Mesh(new THREE.BoxGeometry(1.12,0.14,0.34),glass);
  bridge.position.set(0,GROUND_Y+1.28,0);towers.add(bridge);
  const bridgeGreen=new THREE.Mesh(new THREE.BoxGeometry(1.12,0.05,0.38),std(0x4c8a45,1));
  bridgeGreen.position.set(0,GROUND_Y+1.38,0);towers.add(bridgeGreen);
  for(let i=0;i<7;i++){const tier=new THREE.Mesh(new THREE.CylinderGeometry(1.55-i*0.16,1.68-i*0.16,0.09,40),i%2?std(0x5d8a52,1):slabMat);
    tier.scale.z=0.72;tier.position.y=GROUND_Y+0.05+i*0.085;towers.add(tier);}
  towers.renderOrder = 4; group.add(towers); // proxy towers, hidden once splat mounts
  scene.add(group);
  let disposed = false;
  const disposeEnvironment = () => {
    if (disposed) return; disposed = true;
    group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      for (const m of mats) { if (m.map && m.map !== skyTex) m.map.dispose(); m.dispose(); }
    });
    skyTex.dispose();
    if (scene.environment) { scene.environment.dispose(); scene.environment = null; }
    scene.fog = null;
    scene.remove(group);
  };
  return { group, groundY: GROUND_Y, blocks: placed, trees: NT, cars: 26,
    pmremDisposed, proxyTowers: towers, disposeEnvironment,
    setProxyVisible: (v) => { towers.visible = Boolean(v); } };
}
