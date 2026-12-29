// Procedural city + landscape context (img2threejs route).
// Context is procedural concept ONLY. Hero twin towers remain the
// highest-detail splat/glb asset in the main view; final hero detail
// route is Blender-modeled glTF. This layer never replaces the hero.
import * as THREE from './vendor/three.module.js';

export function initContextCity(container){
  const renderer=new THREE.WebGLRenderer({antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  container.appendChild(renderer.domElement);
  const scene=new THREE.Scene();
  scene.background=new THREE.Color(0xb9d2e8);
  scene.fog=new THREE.Fog(0xb9d2e8,900,2600);
  const camera=new THREE.PerspectiveCamera(45,1,1,5000);
  scene.add(new THREE.HemisphereLight(0xeaf4ff,0x5a7a5a,1.15));
  const sun=new THREE.DirectionalLight(0xfff2dd,2.2);sun.position.set(600,900,400);scene.add(sun);

  // landscape: ground, lake, green belts
  const ground=new THREE.Mesh(new THREE.CircleGeometry(1300,64),
    new THREE.MeshStandardMaterial({color:0x8fbf7a,roughness:1}));
  ground.rotation.x=-Math.PI/2;scene.add(ground);
  const lake=new THREE.Mesh(new THREE.CircleGeometry(330,48),
    new THREE.MeshStandardMaterial({color:0x5aa7c9,roughness:.25,metalness:.1}));
  lake.rotation.x=-Math.PI/2;lake.position.set(-260,1,300);lake.scale.set(1.5,.75,1);scene.add(lake);
  const plaza=new THREE.Mesh(new THREE.CircleGeometry(190,48),
    new THREE.MeshStandardMaterial({color:0xd9c9a8,roughness:1}));
  plaza.rotation.x=-Math.PI/2;plaza.position.y=1.2;scene.add(plaza);

  // roads: ring + radial avenues (procedural)
  const roadMat=new THREE.MeshStandardMaterial({color:0x4a5560,roughness:1});
  [260,520,820].forEach(r=>{
    const ring=new THREE.Mesh(new THREE.RingGeometry(r-9,r+9,96),roadMat);
    ring.rotation.x=-Math.PI/2;ring.position.y=1.6;scene.add(ring);
  });
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4,road=new THREE.Mesh(new THREE.PlaneGeometry(16,1050),roadMat);
    road.rotation.x=-Math.PI/2;road.rotation.z=a;
    road.position.set(Math.sin(a)*560,1.6,Math.cos(a)*560);scene.add(road);
  }

  // whole city: instanced procedural blocks, taller near centre
  const COUNT=900,box=new THREE.BoxGeometry(1,1,1);
  const city=new THREE.InstancedMesh(box,
    new THREE.MeshStandardMaterial({roughness:.85}),COUNT);
  const m=new THREE.Matrix4(),q=new THREE.Quaternion(),col=new THREE.Color();
  let seed=42;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647;};
  let placed=0,guard=0;
  while(placed<COUNT&&guard++<20000){
    const a=rnd()*Math.PI*2,r=300+Math.pow(rnd(),.7)*950;
    const x=Math.cos(a)*r,z=Math.sin(a)*r;
    if(Math.hypot(x+260,z-300)<300)continue; // keep lake clear
    const h=Math.max(14,(150-Math.abs(r-420)*.12)*(0.4+rnd()*1.1));
    const w=18+rnd()*30,d=18+rnd()*30;
    q.setFromAxisAngle(new THREE.Vector3(0,1,0),Math.round(a/(Math.PI/4))*Math.PI/4);
    m.compose(new THREE.Vector3(x,h/2,z),q,new THREE.Vector3(w,h,d));
    city.setMatrixAt(placed,m);
    col.setHSL(.55+rnd()*.12,.25+rnd()*.3,.55+rnd()*.25);
    city.setColorAt(placed,col);placed++;
  }
  city.count=placed;scene.add(city);

  // trees: instanced cones along green belts
  const trees=new THREE.InstancedMesh(new THREE.ConeGeometry(6,20,7),
    new THREE.MeshStandardMaterial({color:0x2e7d4f,roughness:1}),700);
  for(let i=0;i<700;i++){
    const a=rnd()*Math.PI*2,r=210+rnd()*1050;
    m.compose(new THREE.Vector3(Math.cos(a)*r,10,Math.sin(a)*r),
      new THREE.Quaternion(),new THREE.Vector3(1,.8+rnd()*.7,1));
    trees.setMatrixAt(i,m);
  }
  scene.add(trees);

  // hero massing marker ONLY (silhouette): real hero = splat / Blender glTF
  const heroMat=new THREE.MeshStandardMaterial({color:0x9fd8c0,roughness:.35,metalness:.25,transparent:true,opacity:.92});
  [-52,52].forEach(x=>{
    const t=new THREE.Mesh(new THREE.CylinderGeometry(34,40,496,28),heroMat);
    t.position.set(x,248,0);scene.add(t);
  });
  const bridge=new THREE.Mesh(new THREE.BoxGeometry(110,10,26),heroMat);
  bridge.position.set(0,156,0);scene.add(bridge);
  const podium=new THREE.Mesh(new THREE.CylinderGeometry(150,175,34,40),
    new THREE.MeshStandardMaterial({color:0xcbb894,roughness:1}));
  podium.position.y=17;scene.add(podium);

  let angle=.6,running=true,dragging=false,lx=0,dist=1250;
  container.addEventListener('pointerdown',e=>{dragging=true;lx=e.clientX;});
  addEventListener('pointerup',()=>dragging=false);
  container.addEventListener('pointermove',e=>{if(dragging){angle-=(e.clientX-lx)*.005;lx=e.clientX;}});
  container.addEventListener('wheel',e=>{dist=Math.max(500,Math.min(2200,dist+e.deltaY));},{passive:true});
  function resize(){
    const w=container.clientWidth||innerWidth,h=container.clientHeight||innerHeight;
    renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();
  }
  resize();addEventListener('resize',resize);
  (function loop(){
    if(!running)return;requestAnimationFrame(loop);
    if(!dragging)angle+=.0012;
    camera.position.set(Math.sin(angle)*dist,dist*.52,Math.cos(angle)*dist);
    camera.lookAt(0,170,0);renderer.render(scene,camera);
  })();
  return {stop(){running=false;renderer.dispose();},resize,
    stats:{buildings:placed,trees:700,hero:'splat/glb (Blender glTF route)',context:'procedural concept'}};
}
