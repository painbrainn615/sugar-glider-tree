/**
 * Agent B - 7 breakable hovering "spore drones" placed on the tier spawn points.
 *
 * createTargets(scene, spawnPoints) returns:
 *   { group, targets, hitMeshes, remaining, update(dt, time), damage(target, amount, hitPoint), reset(), onBreak }
 * Each target: { group, body, hp, maxHp, alive, radius, color, hitMeshes, ... }
 * Breaking uses a pooled InstancedMesh shard burst. Extra effects/audio are
 * triggered through targets.onBreak(target, point), which CombatSystem sets.
 */
import * as THREE from 'three';
import { Builder, TRS, ellipsoid, capsule, tuft } from '../character/geometry.js';
import { makeBrushedMetalTextures, makeGlowTexture } from '../character/textures.js';

const DRONES = 7;
const SHARDS_PER_DRONE = 16;
const MAX_SHARDS = DRONES * SHARDS_PER_DRONE;
const TARGET_HP = 80;

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();
const _cAmber = new THREE.Color(0xffb347);
const _cTeal = new THREE.Color(0x3cc8c0);

// shared procedural glow textures
let shared = null;
function getShared() {
  if (shared) return shared;
  const metal = makeBrushedMetalTextures({ seed: 71, base: [46, 84, 88] });
  const shellMat = new THREE.MeshPhysicalMaterial({
    map: metal.map, bumpMap: metal.bump, bumpScale: 0.6, roughnessMap: metal.rough, roughness: 0.9, metalness: 0.85,
    color: 0x9fd6d2, clearcoat: 0.4, clearcoatRoughness: 0.3, envMapIntensity: 1.2,
  });
  // shell: saucer body + rim + four seed-pod fins
  const b = new Builder();
  b.add(ellipsoid(0.34, 0.2, 0.34, 28, 20), shellMat, TRS(0, 0, 0));
  b.add(new THREE.TorusGeometry(0.335, 0.048, 12, 40), shellMat, TRS(0, 0.0, 0, Math.PI / 2, 0, 0));
  b.add(ellipsoid(0.2, 0.12, 0.2, 20, 14), shellMat, TRS(0, 0.17, 0));
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    b.add(tuft(0.34, 0.075, 6), shellMat, TRS(Math.cos(a) * 0.2, 0.14, Math.sin(a) * 0.2, Math.sin(a) * 0.72, 0, -Math.cos(a) * 0.72));
    b.add(ellipsoid(0.05, 0.05, 0.05, 12, 10), shellMat, TRS(Math.cos(a) * 0.35, 0.0, Math.sin(a) * 0.35));
  }
  // glowing vents around the core
  const ventMat = new THREE.MeshBasicMaterial({ color: 0xffc36b, toneMapped: false });
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.3;
    b.add(capsule(0.02, 0.07, 8, 4), ventMat, TRS(Math.cos(a) * 0.245, -0.1, Math.sin(a) * 0.245, 0.6, -a, 0));
  }
  const holder = new THREE.Group();
  const shellGeos = b.commit(holder, { cast: true });
  const shellGeo = shellGeos[0].geometry;
  const ventGeo = shellGeos[1].geometry;
  const coreGeo = new THREE.SphereGeometry(0.175, 24, 18);
  const glowTex = makeGlowTexture('rgba(255,244,214,1)', 'rgba(255,168,72,0.6)', 128);
  shared = { shellGeo, ventGeo, coreGeo, glowTex, metalTextures: [metal.map, metal.bump, metal.rough], holder };
  return shared;
}

export function createTargets(scene, spawnPoints) {
  const s = getShared();
  const group = new THREE.Group();
  group.name = 'Targets';
  if (scene) scene.add(group);

  // fallback spawn points if the world provides fewer than 7
  const pts = [];
  for (let i = 0; i < DRONES; i++) {
    const p = spawnPoints && spawnPoints[i];
    if (p) pts.push(new THREE.Vector3(p.x, p.y, p.z));
    else pts.push(new THREE.Vector3(Math.cos(i * 0.9) * 6, 3.5 + i * 1.6, Math.sin(i * 0.9) * 6 - 4));
  }

  const targets = [];
  const hitMeshes = [];

  for (let i = 0; i < DRONES; i++) {
    const root = new THREE.Group();
    root.name = 'Target' + i;
    root.position.copy(pts[i]);
    group.add(root);

    const body = new THREE.Group();
    root.add(body);

    const shellMat = s.holder.children[0].material.clone();
    const ventMat = s.holder.children[1].material.clone();
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x3a1c02, emissive: 0xff9a2e, emissiveIntensity: 2.4, roughness: 0.35, metalness: 0.1,
    });

    const shellMesh = new THREE.Mesh(s.shellGeo, shellMat);
    shellMesh.castShadow = true;
    body.add(shellMesh);
    const ventMesh = new THREE.Mesh(s.ventGeo, ventMat);
    body.add(ventMesh);
    const coreMesh = new THREE.Mesh(s.coreGeo, coreMat);
    coreMesh.position.y = -0.02;
    body.add(coreMesh);

    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: s.glowTex, color: 0xffb050, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false,
    }));
    halo.scale.set(2.3, 2.3, 1);
    halo.position.y = -0.02;
    body.add(halo);

    const t = {
      index: i, group: root, body, halo,
      home: pts[i].clone(),
      hp: TARGET_HP, maxHp: TARGET_HP, alive: true, radius: 0.42,
      color: 0xffb347,
      hitMeshes: [shellMesh, coreMesh, ventMesh],
      coreMat, ventMat, shellMat,
      phase: i * 1.73, flash: 0, wobble: 0, wobbleVel: 0, wobX: 0, wobZ: 0,
    };
    for (const m of t.hitMeshes) {
      m.userData.target = t;
      hitMeshes.push(m);
    }
    targets.push(t);
  }

  // ---------------------------------------------------------------- shard pool
  const shardGeo = new THREE.OctahedronGeometry(0.075, 0);
  const shardMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.55, roughness: 0.35, emissive: 0x2a1404, emissiveIntensity: 0.8 });
  const shardMesh = new THREE.InstancedMesh(shardGeo, shardMat, MAX_SHARDS);
  shardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  shardMesh.frustumCulled = false;
  shardMesh.castShadow = false;
  const shards = [];
  for (let i = 0; i < MAX_SHARDS; i++) {
    shards.push({ life: 0, maxLife: 1, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, scale: 1 });
    shardMesh.setColorAt(i, _cAmber);
    _m.makeScale(0, 0, 0);
    shardMesh.setMatrixAt(i, _m);
  }
  shardMesh.instanceColor.needsUpdate = true;
  shardMesh.instanceMatrix.needsUpdate = true;
  group.add(shardMesh);
  let shardNext = 0;

  function spawnShards(pos, count) {
    for (let k = 0; k < count; k++) {
      const idx = shardNext;
      shardNext = (shardNext + 1) % MAX_SHARDS;
      const sh = shards[idx];
      const a = Math.random() * Math.PI * 2;
      const b = Math.random() * Math.PI - Math.PI / 2;
      const sp = 2.2 + Math.random() * 4.2;
      sh.x = pos.x + (Math.random() - 0.5) * 0.3;
      sh.y = pos.y + (Math.random() - 0.5) * 0.3;
      sh.z = pos.z + (Math.random() - 0.5) * 0.3;
      sh.vx = Math.cos(a) * Math.cos(b) * sp;
      sh.vy = Math.sin(b) * sp * 0.8 + 1.8;
      sh.vz = Math.sin(a) * Math.cos(b) * sp;
      sh.rx = Math.random() * 6.28; sh.ry = Math.random() * 6.28; sh.rz = Math.random() * 6.28;
      sh.wx = (Math.random() - 0.5) * 12; sh.wy = (Math.random() - 0.5) * 12; sh.wz = (Math.random() - 0.5) * 12;
      sh.scale = 0.65 + Math.random() * 0.9;
      sh.maxLife = 0.95 + Math.random() * 0.5;
      sh.life = sh.maxLife;
      shardMesh.setColorAt(idx, k % 3 === 0 ? _cTeal : _cAmber);
    }
    shardMesh.instanceColor.needsUpdate = true;
  }

  // ---------------------------------------------------------------- API
  const api = {
    group,
    targets,
    hitMeshes,
    remaining: DRONES,
    onBreak: null,
    damage(target, amount, hitPoint) {
      if (!target || !target.alive) return false;
      target.hp -= amount;
      target.flash = 1;
      target.wobbleVel += 6 + amount * 0.12;
      if (hitPoint) {
        const dx = hitPoint.x - target.group.position.x;
        const dz = hitPoint.z - target.group.position.z;
        target.wobX = dz * 0.5;
        target.wobZ = -dx * 0.5;
      }
      if (target.hp <= 0) {
        target.hp = 0;
        target.alive = false;
        target.group.visible = false;
        api.remaining = Math.max(0, api.remaining - 1);
        const pos = _p.copy(target.home);
        pos.y += target.body.position.y;
        spawnShards(pos, SHARDS_PER_DRONE);
        if (api.onBreak) api.onBreak(target, pos.clone());
        return true;
      }
      return false;
    },
    reset() {
      api.remaining = DRONES;
      for (const t of targets) {
        t.alive = true;
        t.hp = t.maxHp;
        t.flash = 0;
        t.wobble = 0;
        t.wobbleVel = 0;
        t.group.visible = true;
        t.group.position.copy(t.home);
      }
      for (let i = 0; i < MAX_SHARDS; i++) {
        shards[i].life = 0;
        _m.makeScale(0, 0, 0);
        shardMesh.setMatrixAt(i, _m);
      }
      shardMesh.instanceMatrix.needsUpdate = true;
    },
    update(dt, time) {
      dt = Math.min(dt || 0, 0.05);
      for (let i = 0; i < DRONES; i++) {
        const t = targets[i];
        if (!t.alive) continue;
        const ph = t.phase;
        // hover bob + slow orbit sway around the spawn point
        t.body.position.y = Math.sin(time * 1.25 + ph) * 0.2 + Math.sin(time * 0.55 + ph * 2.0) * 0.08;
        t.body.position.x = Math.sin(time * 0.42 + ph) * 0.16;
        t.body.position.z = Math.cos(time * 0.36 + ph * 1.3) * 0.16;
        // flash + wobble spring
        t.flash = Math.max(0, t.flash - dt * 4.5);
        t.wobbleVel += (-t.wobble * 120 - t.wobbleVel * 9) * dt;
        t.wobble += t.wobbleVel * dt;
        const wob = Math.sin(time * 22) * t.wobble * 0.06;
        t.body.rotation.set(t.wobX * t.wobble * 0.08 + wob, time * 0.55 + ph, t.wobZ * t.wobble * 0.08 + wob * 0.6);
        const pulse = 1 + t.flash * 0.16 + Math.sin(time * 3 + ph) * 0.02;
        t.body.scale.set(pulse, pulse, pulse);
        t.coreMat.emissiveIntensity = 2.4 + t.flash * 7 + Math.sin(time * 4 + ph) * 0.35;
        t.halo.material.opacity = 0.62 + t.flash * 0.35 + Math.sin(time * 2.3 + ph) * 0.08;
        const hs = 2.3 + t.flash * 0.9;
        t.halo.scale.set(hs, hs, 1);
      }

      // shards
      let dirty = false;
      for (let i = 0; i < MAX_SHARDS; i++) {
        const sh = shards[i];
        if (sh.life <= 0) continue;
        sh.life -= dt;
        dirty = true;
        if (sh.life <= 0) {
          _m.makeScale(0, 0, 0);
          shardMesh.setMatrixAt(i, _m);
          continue;
        }
        sh.vy -= 9.5 * dt;
        sh.x += sh.vx * dt;
        sh.y += sh.vy * dt;
        sh.z += sh.vz * dt;
        sh.rx += sh.wx * dt;
        sh.ry += sh.wy * dt;
        sh.rz += sh.wz * dt;
        const k = sh.life / sh.maxLife;
        const sc = sh.scale * Math.min(1, k * 2.4);
        _e.set(sh.rx, sh.ry, sh.rz);
        _q.setFromEuler(_e);
        _s.set(sc, sc, sc);
        _p.set(sh.x, sh.y, sh.z);
        _m.compose(_p, _q, _s);
        shardMesh.setMatrixAt(i, _m);
      }
      if (dirty) shardMesh.instanceMatrix.needsUpdate = true;
    },
  };

  api.update(0, 0);
  return api;
}
