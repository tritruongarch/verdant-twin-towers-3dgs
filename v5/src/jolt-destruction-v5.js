/**
 * Phase 5 — Jolt Physics WASM Limited Non-Structural Destruction
 *
 * Pinned Source: jolt-physics@1.1.2 (MIT), wrapping JoltPhysics C++ v5.7.0 (cf16769) + 18 fixes.
 * See docs/v5/STANDING-SOURCES-CHECK.md.
 *
 * HARD STRUCTURAL INTEGRITY BOUNDARY:
 *   - Twin diagrid towers, floor slabs, cores, parabolic skybridge & 7-tier podium
 *     are registered as STATIC, INFINITE-MASS, INDESTRUCTIBLE collision bodies
 *     (`EMotionType_Static`, `LAYER_STATIC`). They NEVER crack, deform, or collapse.
 *   - ONLY non-structural plaza elements can break/move:
 *       1) 20 glazed plaza canopy louver panels flanking the entry plaza
 *       2) 16 street bollards / low barrier posts along the reflecting basin apron
 *       3) 12 decorative planter/seating prop blocks on the entry plaza
 *       4) Up to 64 spawned shatter debris shards (hard-capped, `MAX_DEBRIS = 64`)
 *   - Sleeping enabled (`mAllowSleeping = true`) so resting bodies cost near-zero CPU.
 *   - Full `reset()` restores exact pristine transforms & removes all debris shards.
 */

import * as THREE from 'three';
import { JOLT_BUDGET, TOWER_SPEC, V5_META } from './config-v5.js';

const LAYER_STATIC = 0;
const LAYER_DYNAMIC = 1;
const NUM_OBJECT_LAYERS = 2;

export function createJoltDestructionV5(scene, audio = null) {
  const group = new THREE.Group();
  group.name = 'v5-jolt-non-structural';
  scene.add(group);

  const propsGroup = new THREE.Group();
  propsGroup.name = 'non_structural_props';
  const debrisGroup = new THREE.Group();
  debrisGroup.name = 'non_structural_debris';
  group.add(propsGroup, debrisGroup);

  const panelMat = new THREE.MeshPhysicalMaterial({
    color: 0x99d0e4, roughness: 0.10, metalness: 0.15,
    clearcoat: 1.0, transparent: true, opacity: 0.78, envMapIntensity: 1.4
  });
  const bollardMat = new THREE.MeshStandardMaterial({
    color: 0x3b4852, roughness: 0.35, metalness: 0.75, envMapIntensity: 1.1
  });
  const planterMat = new THREE.MeshStandardMaterial({
    color: 0xd9d1c2, roughness: 0.72, metalness: 0.05, envMapIntensity: 0.55
  });
  const foliageCapMat = new THREE.MeshStandardMaterial({
    color: 0x458040, roughness: 0.9, metalness: 0.0
  });
  const shardMatGlass = new THREE.MeshPhysicalMaterial({
    color: 0xaadbf0, roughness: 0.08, metalness: 0.18,
    transparent: true, opacity: 0.72, clearcoat: 1.0, side: THREE.DoubleSide
  });
  const shardMatStone = new THREE.MeshStandardMaterial({
    color: 0xcbc2b3, roughness: 0.78, metalness: 0.04
  });

  // Define pristine non-structural elements around entry plaza (z ~ 64..108)
  const propSpecs = [];
  // 20 glazed canopy/balustrade panels (2 flanking rows along plaza)
  for (let i = 0; i < 10; i++) {
    const x = -44 + i * 9.8;
    propSpecs.push({
      id: `panel_front_${i}`, kind: 'panel',
      pos: [x, 4.2, 99.0], size: [7.6, 5.4, 0.7], mass: 85.0
    });
    propSpecs.push({
      id: `panel_rear_${i}`, kind: 'panel',
      pos: [x, 4.2, 74.0], size: [7.6, 5.4, 0.7], mass: 85.0
    });
  }
  // 16 street bollards along reflecting basin northern edge (z ~ 106.5)
  for (let i = 0; i < 16; i++) {
    const x = -48 + i * 6.4;
    propSpecs.push({
      id: `bollard_${i}`, kind: 'bollard',
      pos: [x, 2.2, 106.5], size: [1.1, 3.6, 1.1], mass: 55.0
    });
  }
  // 12 decorative planter/bench blocks on plaza
  for (let i = 0; i < 6; i++) {
    const x = -38 + i * 15.2;
    propSpecs.push({
      id: `planter_a_${i}`, kind: 'planter',
      pos: [x, 2.1, 86.5], size: [4.6, 3.4, 3.2], mass: 160.0
    });
    propSpecs.push({
      id: `planter_b_${i}`, kind: 'planter',
      pos: [x, 2.1, 67.5], size: [4.2, 3.0, 2.8], mass: 140.0
    });
  }

  // Create visible Three.js meshes immediately (so pristine silhouette matches Phase 3/4/5)
  const props = propSpecs.map((spec) => {
    const [sx, sy, sz] = spec.size;
    let mesh;
    if (spec.kind === 'panel') {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), panelMat);
    } else if (spec.kind === 'bollard') {
      mesh = new THREE.Mesh(new THREE.CylinderGeometry(sx * 0.45, sx * 0.5, sy, 10), bollardMat);
    } else {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), planterMat);
      const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(sx * 0.34, 0), foliageCapMat);
      bush.position.set(0, sy * 0.58, 0);
      mesh.add(bush);
    }
    mesh.name = spec.id;
    mesh.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.renderOrder = spec.kind === 'panel' ? 5 : 3;
    mesh.userData.structural = false;
    mesh.userData.nonStructural = true;
    propsGroup.add(mesh);

    return {
      spec,
      mesh,
      pristinePos: new THREE.Vector3(...spec.pos),
      pristineQuat: new THREE.Quaternion(),
      bodyId: null
    };
  });

  // Jolt runtime state
  let Jolt = null;
  let joltInterface = null;
  let physicsSystem = null;
  let bodyInterface = null;
  let joltReady = false;
  let joltError = null;
  let initPromise = null;
  let debrisList = [];
  let impactCount = 0;
  let staticBodyCount = 0;

  function _addStaticBox(cx, cy, cz, hx, hy, hz) {
    const shape = new Jolt.BoxShape(new Jolt.Vec3(hx, hy, hz), 0.05);
    const settings = new Jolt.BodyCreationSettings(
      shape,
      new Jolt.RVec3(cx, cy, cz),
      Jolt.Quat.prototype.sIdentity(),
      Jolt.EMotionType_Static,
      LAYER_STATIC
    );
    const body = bodyInterface.CreateBody(settings);
    bodyInterface.AddBody(body.GetID(), Jolt.EActivation_DontActivate);
    Jolt.destroy(settings);
    staticBodyCount++;
    return body.GetID();
  }

  async function ensureInit() {
    if (joltReady) return true;
    if (initPromise) return initPromise;

    initPromise = (async () => {
      try {
        const jsUrl = new URL(V5_META.joltJsUrl, document.baseURI).href;
        const wasmUrl = new URL(V5_META.joltWasmUrl, document.baseURI).href;
        const mod = await import(/* @vite-ignore */ jsUrl);
        const initFn = mod.default;
        Jolt = await initFn({
          locateFile: (file) => file.endsWith('.wasm') ? wasmUrl : file
        });

        const objectFilter = new Jolt.ObjectLayerPairFilterTable(NUM_OBJECT_LAYERS);
        objectFilter.EnableCollision(LAYER_STATIC, LAYER_DYNAMIC);
        objectFilter.EnableCollision(LAYER_DYNAMIC, LAYER_DYNAMIC);

        const BP_NON_MOVING = new Jolt.BroadPhaseLayer(0);
        const BP_MOVING = new Jolt.BroadPhaseLayer(1);
        const bpInterface = new Jolt.BroadPhaseLayerInterfaceTable(NUM_OBJECT_LAYERS, 2);
        bpInterface.MapObjectToBroadPhaseLayer(LAYER_STATIC, BP_NON_MOVING);
        bpInterface.MapObjectToBroadPhaseLayer(LAYER_DYNAMIC, BP_MOVING);

        const objVsBp = new Jolt.ObjectVsBroadPhaseLayerFilterTable(
          bpInterface, 2, objectFilter, NUM_OBJECT_LAYERS
        );

        const settings = new Jolt.JoltSettings();
        settings.mObjectLayerPairFilter = objectFilter;
        settings.mBroadPhaseLayerInterface = bpInterface;
        settings.mObjectVsBroadPhaseLayerFilter = objVsBp;
        settings.mMaxBodies = 256;
        settings.mMaxBodyPairs = 2048;
        settings.mMaxContactConstraints = 1024;

        joltInterface = new Jolt.JoltInterface(settings);
        Jolt.destroy(settings);

        physicsSystem = joltInterface.GetPhysicsSystem();
        bodyInterface = physicsSystem.GetBodyInterface();
        physicsSystem.SetGravity(new Jolt.Vec3(0, JOLT_BUDGET.gravity, 0));

        // === STATIC INDESTRUCTIBLE WORLD & STRUCTURE ===
        // Ground plane slab
        _addStaticBox(0, -1.0, 0, 500, 1.0, 500);
        // Entry plaza apron slab (top at y=0.40)
        _addStaticBox(0, -0.1, 86, 62, 0.5, 29);
        // Podium static boundary
        _addStaticBox(0, 11.2, 0, 74, 11.2, 48);
        // Tall & short tower indestructible structural cores + envelopes
        _addStaticBox(TOWER_SPEC.tall.cx, 106, TOWER_SPEC.tall.cz, TOWER_SPEC.tall.baseRx * 1.02, 94, TOWER_SPEC.tall.baseRz * 1.02);
        _addStaticBox(TOWER_SPEC.short.cx, 82, TOWER_SPEC.short.cz, TOWER_SPEC.short.baseRx * 1.02, 70, TOWER_SPEC.short.baseRz * 1.02);
        // Skybridge indestructible truss envelope
        _addStaticBox(0, TOWER_SPEC.skybridge.deckY - 2, 0, TOWER_SPEC.skybridge.halfSpan * 1.05, 6.0, TOWER_SPEC.skybridge.halfW);

        // === DYNAMIC NON-STRUCTURAL PROPS (sleeping at rest!) ===
        for (const p of props) {
          const [sx, sy, sz] = p.spec.size;
          const shape = new Jolt.BoxShape(new Jolt.Vec3(sx * 0.5, sy * 0.5, sz * 0.5), 0.04);
          const bs = new Jolt.BodyCreationSettings(
            shape,
            new Jolt.RVec3(p.pristinePos.x, p.pristinePos.y, p.pristinePos.z),
            Jolt.Quat.prototype.sIdentity(),
            Jolt.EMotionType_Dynamic,
            LAYER_DYNAMIC
          );
          bs.mAllowSleeping = true;
          bs.mFriction = 0.62;
          bs.mRestitution = 0.24;
          bs.mLinearDamping = 0.08;
          bs.mAngularDamping = 0.14;
          bs.mOverrideMassProperties = Jolt.EOverrideMassProperties_CalculateInertia;
          bs.mMassPropertiesOverride.mMass = p.spec.mass;

          const body = bodyInterface.CreateBody(bs);
          p.bodyId = body.GetID();
          bodyInterface.AddBody(p.bodyId, Jolt.EActivation_DontActivate);
          Jolt.destroy(bs);
        }

        joltReady = true;
        return true;
      } catch (err) {
        joltError = err instanceof Error ? err.message : String(err);
        console.error('[V5 Jolt] Initialization failed:', err);
        return false;
      }
    })();

    return initPromise;
  }

  function _clearDebris() {
    for (const d of debrisList) {
      if (d.bodyId && bodyInterface) {
        bodyInterface.RemoveBody(d.bodyId);
        bodyInterface.DestroyBody(d.bodyId);
      }
      debrisGroup.remove(d.mesh);
      d.mesh.geometry.dispose();
    }
    debrisList = [];
  }

  function _spawnDebrisBurst(origin, count = 28) {
    const budget = Math.max(0, JOLT_BUDGET.maxDebris - debrisList.length);
    const toSpawn = Math.min(budget, count);
    if (toSpawn <= 0 || !bodyInterface) return 0;

    let seed = 9103 + impactCount * 733;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

    for (let i = 0; i < toSpawn; i++) {
      const isGlass = i % 3 !== 0;
      const sx = isGlass ? 1.2 + rnd() * 2.2 : 1.0 + rnd() * 1.4;
      const sy = isGlass ? 0.3 + rnd() * 0.45 : 0.7 + rnd() * 1.1;
      const sz = isGlass ? 1.0 + rnd() * 1.8 : 0.8 + rnd() * 1.2;

      const ox = origin.x + (rnd() - 0.5) * 44;
      const oy = 3.2 + rnd() * 5.2;
      const oz = origin.z + (rnd() - 0.5) * 20;

      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(sx, sy, sz),
        isGlass ? shardMatGlass : shardMatStone
      );
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = isGlass ? 5 : 3;
      mesh.position.set(ox, oy, oz);
      debrisGroup.add(mesh);

      const shape = new Jolt.BoxShape(new Jolt.Vec3(sx * 0.5, sy * 0.5, sz * 0.5), 0.03);
      const bs = new Jolt.BodyCreationSettings(
        shape,
        new Jolt.RVec3(ox, oy, oz),
        Jolt.Quat.prototype.sIdentity(),
        Jolt.EMotionType_Dynamic,
        LAYER_DYNAMIC
      );
      bs.mAllowSleeping = true;
      bs.mFriction = 0.55;
      bs.mRestitution = 0.35;
      bs.mOverrideMassProperties = Jolt.EOverrideMassProperties_CalculateInertia;
      bs.mMassPropertiesOverride.mMass = isGlass ? 8.0 : 18.0;

      const body = bodyInterface.CreateBody(bs);
      const bid = body.GetID();
      bodyInterface.AddBody(bid, Jolt.EActivation_Activate);
      Jolt.destroy(bs);

      const vx = (ox - origin.x) * 0.95 + (rnd() - 0.5) * 22;
      const vy = 10.0 + rnd() * 22.0;
      const vz = (oz - origin.z) * 0.9 + 14.0 + rnd() * 18.0;
      bodyInterface.SetLinearVelocity(bid, new Jolt.Vec3(vx, vy, vz));
      bodyInterface.SetAngularVelocity(bid, new Jolt.Vec3((rnd() - 0.5) * 8, (rnd() - 0.5) * 8, (rnd() - 0.5) * 8));

      debrisList.push({ mesh, bodyId: bid });
    }
    return toSpawn;
  }

  async function triggerImpact(origin = { x: 0, y: 3.5, z: 88 }) {
    const ok = await ensureInit();
    if (!ok) return { ok: false, error: joltError };

    impactCount++;
    const orig = new THREE.Vector3(origin.x, origin.y, origin.z);

    // Apply radial shockwave ONLY to dynamic non-structural props
    let activated = 0;
    for (const p of props) {
      if (!p.bodyId) continue;
      const pos = bodyInterface.GetPosition(p.bodyId);
      const dx = pos.GetX() - orig.x;
      const dy = pos.GetY() - orig.y + 4.5;
      const dz = pos.GetZ() - orig.z + 6.0;
      const dist = Math.max(4.0, Math.hypot(dx, dy, dz));
      const strength = Math.max(16.0, 48.0 - dist * 0.45);
      const inv = 1.0 / dist;

      bodyInterface.ActivateBody(p.bodyId);
      bodyInterface.AddImpulse(
        p.bodyId,
        new Jolt.Vec3(dx * inv * strength * p.spec.mass * 0.85, Math.abs(dy) * inv * strength * p.spec.mass * 0.95 + 220, dz * inv * strength * p.spec.mass * 0.95)
      );
      bodyInterface.AddAngularImpulse(
        p.bodyId,
        new Jolt.Vec3((p.spec.pos[2] - orig.z) * 18, (p.spec.pos[0] - orig.x) * 14, 160)
      );
      activated++;
    }

    const spawned = _spawnDebrisBurst(orig, 28);
    if (audio) audio.playImpact();

    return { ok: true, impactCount, activated, spawned, debrisCount: debrisList.length };
  }

  function reset() {
    _clearDebris();
    impactCount = 0;
    for (const p of props) {
      p.mesh.position.copy(p.pristinePos);
      p.mesh.quaternion.copy(p.pristineQuat);
      if (joltReady && p.bodyId) {
        bodyInterface.SetPositionAndRotation(
          p.bodyId,
          new Jolt.RVec3(p.pristinePos.x, p.pristinePos.y, p.pristinePos.z),
          Jolt.Quat.prototype.sIdentity(),
          Jolt.EActivation_DontActivate
        );
        bodyInterface.SetLinearVelocity(p.bodyId, new Jolt.Vec3(0, 0, 0));
        bodyInterface.SetAngularVelocity(p.bodyId, new Jolt.Vec3(0, 0, 0));
        bodyInterface.DeactivateBody(p.bodyId);
      }
    }
    if (audio) audio.playClick(0.8);
    return { ok: true, debrisCount: 0, propCount: props.length };
  }

  function step(dt) {
    if (!joltReady || !joltInterface) return;
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    const subSteps = clampedDt > 0.025 ? 2 : 1;
    joltInterface.Step(clampedDt, subSteps);

    for (const p of props) {
      if (!p.bodyId) continue;
      if (!bodyInterface.IsActive(p.bodyId)) continue;
      const pos = bodyInterface.GetPosition(p.bodyId);
      const rot = bodyInterface.GetRotation(p.bodyId);
      p.mesh.position.set(pos.GetX(), pos.GetY(), pos.GetZ());
      p.mesh.quaternion.set(rot.GetX(), rot.GetY(), rot.GetZ(), rot.GetW());
    }
    for (const d of debrisList) {
      if (!d.bodyId) continue;
      if (!bodyInterface.IsActive(d.bodyId)) continue;
      const pos = bodyInterface.GetPosition(d.bodyId);
      const rot = bodyInterface.GetRotation(d.bodyId);
      d.mesh.position.set(pos.GetX(), pos.GetY(), pos.GetZ());
      d.mesh.quaternion.set(rot.GetX(), rot.GetY(), rot.GetZ(), rot.GetW());
    }
  }

  function getStats() {
    let activeDynamic = 0;
    let movedProps = 0;
    let maxDisp = 0;
    for (const p of props) {
      const disp = p.mesh.position.distanceTo(p.pristinePos);
      if (disp > 0.05) movedProps++;
      if (disp > maxDisp) maxDisp = disp;
      if (joltReady && p.bodyId && bodyInterface.IsActive(p.bodyId)) activeDynamic++;
    }
    for (const d of debrisList) {
      if (joltReady && d.bodyId && bodyInterface.IsActive(d.bodyId)) activeDynamic++;
    }
    return {
      joltReady,
      joltError,
      pin: V5_META.joltPin,
      staticBodies: staticBodyCount,
      propBodies: props.length,
      debrisCount: debrisList.length,
      maxDebrisCap: JOLT_BUDGET.maxDebris,
      totalDynamicBodies: props.length + debrisList.length,
      activeDynamicBodies: activeDynamic,
      movedProps,
      maxPropDisplacement: Number(maxDisp.toFixed(4)),
      impactCount
    };
  }

  return {
    group,
    props,
    ensureInit,
    triggerImpact,
    reset,
    step,
    getStats,
    dispose() {
      _clearDebris();
      if (joltInterface && Jolt) {
        for (const p of props) {
          if (p.bodyId) { bodyInterface.RemoveBody(p.bodyId); bodyInterface.DestroyBody(p.bodyId); }
        }
        Jolt.destroy(joltInterface);
      }
      group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    }
  };
}
