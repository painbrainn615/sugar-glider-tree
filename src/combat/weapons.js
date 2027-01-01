/**
 * Agent B - weapons, shooting, ammo, reload and weapon switching.
 *
 * new CombatSystem({ scene, camera, character, world, input, effects, audio, hud, targets, player })
 * Attaches the active gun to character.rig.gunMount. Gun forward is +Z.
 * update(dt, time, playerState, input) returns { ammo, ammoMax, weaponName, weaponIndex }.
 *
 * Extra fields written onto playerState for the animator:
 *   playerState.shooting  (true while a shot was fired recently)
 *   playerState.shotCount (monotonic shot counter; animator kicks on change)
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Builder, TRS } from '../character/geometry.js';
import { makeBrushedMetalTextures, makePolymerTextures } from '../character/textures.js';
import { clamp } from '../core/util.js';

const _v = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _n = new THREE.Vector3();
const _origin = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _end = new THREE.Vector3();
const _side = new THREE.Vector3();
const _normal = new THREE.Vector3();

function rbox(w, h, d, r = 0.006, seg = 4) {
  return new RoundedBoxGeometry(w, h, d, seg, Math.min(r, Math.min(w, h, d) * 0.48));
}

function makeGunMaterials() {
  const metal = makeBrushedMetalTextures({ seed: 21, base: [98, 102, 110] });
  const metalDark = makeBrushedMetalTextures({ seed: 33, base: [58, 61, 68] });
  const poly = makePolymerTextures({ seed: 41 });
  const matSteel = new THREE.MeshPhysicalMaterial({
    map: metal.map, bumpMap: metal.bump, bumpScale: 0.5, roughnessMap: metal.rough, roughness: 1.0, metalness: 0.94,
    color: 0xdfe3ea, anisotropy: 0.5, anisotropyRotation: 0.0, clearcoat: 0.25, clearcoatRoughness: 0.35, envMapIntensity: 1.15,
  });
  const matDark = new THREE.MeshPhysicalMaterial({
    map: metalDark.map, bumpMap: metalDark.bump, bumpScale: 0.5, roughnessMap: metalDark.rough, roughness: 1.0, metalness: 0.9,
    color: 0xc6ccd6, anisotropy: 0.35, clearcoat: 0.15, envMapIntensity: 1.0,
  });
  const matPolymer = new THREE.MeshPhysicalMaterial({
    map: poly.map, bumpMap: poly.bump, bumpScale: 1.1, roughness: 0.62, metalness: 0.0, clearcoat: 0.12,
    clearcoatRoughness: 0.7, envMapIntensity: 0.7,
  });
  const matAccent = new THREE.MeshStandardMaterial({ color: 0xff8a2a, emissive: 0xff7a10, emissiveIntensity: 1.6, roughness: 0.4 });
  const matBore = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.9, metalness: 0.2 });
  const mats = { matSteel, matDark, matPolymer, matAccent, matBore };
  mats.textures = [metal.map, metal.bump, metal.rough, metalDark.map, metalDark.bump, metalDark.rough, poly.map, poly.bump];
  return mats;
}

/** Compact semi-auto pistol, forward +Z, grip near origin. */
function buildPistol(m) {
  const group = new THREE.Group();
  group.name = 'Pistol';
  const b = new Builder();

  // slide (top) and frame
  b.add(rbox(0.034, 0.037, 0.195, 0.007, 4), m.matSteel, TRS(0, 0.036, 0.045));
  b.add(rbox(0.033, 0.02, 0.168, 0.005, 3), m.matDark, TRS(0, 0.01, 0.04));
  // slide top rib
  b.add(rbox(0.016, 0.006, 0.18, 0.0025, 2), m.matDark, TRS(0, 0.056, 0.048));
  // slide serrations at the rear
  for (let i = 0; i < 7; i++) {
    b.add(rbox(0.036, 0.032, 0.003, 0.001, 1), m.matDark, TRS(0, 0.036, -0.04 + i * 0.0085));
  }
  // ejection port inset
  b.add(rbox(0.012, 0.004, 0.04, 0.0015, 2), m.matBore, TRS(-0.0095, 0.0548, 0.03));
  // barrel, bushing and bore
  b.add(new THREE.CylinderGeometry(0.0085, 0.0085, 0.05, 18), m.matSteel, TRS(0, 0.034, 0.14, Math.PI / 2, 0, 0));
  b.add(new THREE.CylinderGeometry(0.0125, 0.0125, 0.01, 18), m.matDark, TRS(0, 0.034, 0.158, Math.PI / 2, 0, 0));
  b.add(new THREE.CylinderGeometry(0.006, 0.006, 0.004, 14), m.matBore, TRS(0, 0.034, 0.1635, Math.PI / 2, 0, 0));
  // recoil guide rod + accessory rail with slots under the barrel
  b.add(new THREE.CylinderGeometry(0.0045, 0.0045, 0.035, 10), m.matDark, TRS(0, 0.016, 0.118, Math.PI / 2, 0, 0));
  b.add(rbox(0.026, 0.01, 0.062, 0.003, 2), m.matDark, TRS(0, -0.002, 0.098));
  for (let i = 0; i < 4; i++) b.add(rbox(0.028, 0.006, 0.004, 0.001, 1), m.matDark, TRS(0, -0.007, 0.076 + i * 0.014));
  // trigger guard (loop under the frame) and trigger
  const guard = new THREE.TorusGeometry(0.02, 0.0038, 8, 22, Math.PI * 1.12);
  b.add(guard, m.matDark, TRS(0, -0.004, 0.034, 0, Math.PI / 2, -0.62));
  b.add(rbox(0.007, 0.026, 0.008, 0.003, 2), m.matSteel, TRS(0, 0.002, 0.033, 0.35, 0, 0));
  // grip (angled polymer) with backstrap and mag base plate
  b.add(rbox(0.034, 0.108, 0.05, 0.011, 4), m.matPolymer, TRS(0, -0.042, -0.036, 0.24, 0, 0));
  b.add(rbox(0.03, 0.09, 0.012, 0.006, 3), m.matPolymer, TRS(0, -0.04, -0.066, 0.24, 0, 0));
  b.add(rbox(0.037, 0.009, 0.056, 0.003, 2), m.matDark, TRS(0, -0.095, -0.049, 0.24, 0, 0));
  // grip screws
  b.add(new THREE.CylinderGeometry(0.004, 0.004, 0.004, 10), m.matSteel, TRS(0.0175, -0.036, -0.034, 0, 0, Math.PI / 2));
  // sights: rear notch with accent dots, front blade
  b.add(rbox(0.03, 0.007, 0.014, 0.002, 2), m.matDark, TRS(0, 0.06, -0.036));
  b.add(rbox(0.008, 0.009, 0.012, 0.002, 2), m.matDark, TRS(0.009, 0.065, -0.036));
  b.add(rbox(0.008, 0.009, 0.012, 0.002, 2), m.matDark, TRS(-0.009, 0.065, -0.036));
  b.add(rbox(0.004, 0.01, 0.012, 0.0015, 2), m.matDark, TRS(0, 0.062, 0.126));
  b.add(new THREE.SphereGeometry(0.0026, 8, 6), m.matAccent, TRS(0.009, 0.068, -0.042));
  b.add(new THREE.SphereGeometry(0.0026, 8, 6), m.matAccent, TRS(-0.009, 0.068, -0.042));
  b.add(new THREE.SphereGeometry(0.0026, 8, 6), m.matAccent, TRS(0, 0.068, 0.127));
  // hammer, slide stop, mag release
  b.add(rbox(0.008, 0.02, 0.01, 0.003, 2), m.matDark, TRS(0, 0.04, -0.058, -0.5, 0, 0));
  b.add(rbox(0.004, 0.007, 0.04, 0.002, 2), m.matDark, TRS(0.0185, 0.03, 0.02));
  b.add(new THREE.CylinderGeometry(0.005, 0.005, 0.006, 10), m.matSteel, TRS(0.0185, 0.012, 0.018, 0, 0, Math.PI / 2));

  b.commit(group, { cast: true, receive: false });

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.034, 0.168);
  group.add(muzzle);
  const shellEject = new THREE.Object3D();
  shellEject.position.set(-0.022, 0.058, 0.03);
  group.add(shellEject);

  return {
    group, muzzle, shellEject, kind: 'pistol', name: 'Pistol',
    config: {
      ammo: 12, damage: 40, interval: 0.27, reloadTime: 1.25,
      spread: 0.0025, moveSpread: 0.022, airSpread: 0.014, bloomPerShot: 0.22, range: 150,
      recoilKick: 0.95, mount: [0.0, 0.005, 0.004],
    },
  };
}

/** Compact submachine gun, forward +Z, grip near origin. */
function buildSMG(m) {
  const group = new THREE.Group();
  group.name = 'SMG';
  const b = new Builder();

  // receiver + upper
  b.add(rbox(0.052, 0.064, 0.225, 0.012, 5), m.matDark, TRS(0, 0.036, 0.06));
  b.add(rbox(0.044, 0.016, 0.2, 0.006, 3), m.matSteel, TRS(0, 0.072, 0.06));
  // top rail with teeth
  b.add(rbox(0.024, 0.01, 0.34, 0.003, 2), m.matDark, TRS(0, 0.083, 0.085));
  for (let i = 0; i < 14; i++) b.add(rbox(0.03, 0.006, 0.009, 0.002, 1), m.matSteel, TRS(0, 0.088, -0.065 + i * 0.022));
  // polymer handguard with ribs
  b.add(rbox(0.05, 0.052, 0.15, 0.014, 5), m.matPolymer, TRS(0, 0.036, 0.245));
  for (let i = 0; i < 5; i++) b.add(rbox(0.054, 0.008, 0.012, 0.003, 2), m.matDark, TRS(0, 0.02, 0.19 + i * 0.026));
  // barrel shroud, barrel, muzzle brake
  b.add(new THREE.CylinderGeometry(0.017, 0.017, 0.075, 20), m.matDark, TRS(0, 0.04, 0.345, Math.PI / 2, 0, 0));
  for (let i = 0; i < 4; i++) b.add(new THREE.TorusGeometry(0.0175, 0.0032, 8, 20), m.matSteel, TRS(0, 0.04, 0.318 + i * 0.018, 0, 0, 0));
  b.add(new THREE.CylinderGeometry(0.0095, 0.0095, 0.11, 18), m.matSteel, TRS(0, 0.04, 0.385, Math.PI / 2, 0, 0));
  b.add(new THREE.CylinderGeometry(0.015, 0.015, 0.036, 18), m.matDark, TRS(0, 0.04, 0.435, Math.PI / 2, 0, 0));
  for (let i = 0; i < 3; i++) b.add(rbox(0.034, 0.007, 0.006, 0.0015, 1), m.matBore, TRS(0, 0.04, 0.424 + i * 0.011));
  b.add(new THREE.CylinderGeometry(0.007, 0.007, 0.004, 14), m.matBore, TRS(0, 0.04, 0.4535, Math.PI / 2, 0, 0));
  // front sight ring + post, rear sight notch
  b.add(new THREE.TorusGeometry(0.014, 0.003, 8, 18), m.matDark, TRS(0, 0.113, 0.19));
  b.add(rbox(0.004, 0.02, 0.005, 0.0015, 1), m.matSteel, TRS(0, 0.108, 0.19));
  b.add(rbox(0.034, 0.012, 0.016, 0.003, 2), m.matDark, TRS(0, 0.104, -0.045));
  b.add(rbox(0.008, 0.014, 0.014, 0.002, 2), m.matDark, TRS(0.012, 0.111, -0.045));
  b.add(rbox(0.008, 0.014, 0.014, 0.002, 2), m.matDark, TRS(-0.012, 0.111, -0.045));
  b.add(new THREE.SphereGeometry(0.0026, 8, 6), m.matAccent, TRS(0, 0.112, 0.196));
  // ejection port cover + charging handle
  b.add(rbox(0.004, 0.02, 0.05, 0.0015, 2), m.matBore, TRS(-0.0265, 0.05, 0.085));
  b.add(new THREE.CylinderGeometry(0.006, 0.006, 0.022, 12), m.matSteel, TRS(-0.036, 0.058, 0.04, 0, 0, Math.PI / 2));
  b.add(new THREE.SphereGeometry(0.008, 12, 10), m.matDark, TRS(-0.049, 0.058, 0.04));
  // pistol grip, trigger guard, trigger
  b.add(rbox(0.034, 0.1, 0.046, 0.012, 4), m.matPolymer, TRS(0, -0.038, -0.02, 0.3, 0, 0));
  b.add(rbox(0.036, 0.008, 0.05, 0.003, 2), m.matDark, TRS(0, -0.088, -0.036, 0.3, 0, 0));
  b.add(new THREE.TorusGeometry(0.024, 0.004, 8, 22, Math.PI * 1.15), m.matDark, TRS(0, -0.006, 0.04, 0, Math.PI / 2, -0.66));
  b.add(rbox(0.008, 0.028, 0.009, 0.003, 2), m.matSteel, TRS(0, 0.0, 0.042, 0.38, 0, 0));
  // magazine (long, slightly angled) + base plate
  b.add(rbox(0.03, 0.175, 0.052, 0.009, 4), m.matPolymer, TRS(0, -0.082, 0.118, 0.12, 0, 0));
  b.add(rbox(0.034, 0.012, 0.058, 0.004, 2), m.matDark, TRS(0, -0.172, 0.108, 0.12, 0, 0));
  b.add(rbox(0.006, 0.14, 0.01, 0.002, 1), m.matDark, TRS(-0.017, -0.078, 0.124, 0.12, 0, 0));
  // vertical foregrip
  b.add(rbox(0.034, 0.09, 0.042, 0.012, 4), m.matPolymer, TRS(0, -0.03, 0.25, -0.12, 0, 0));
  b.add(rbox(0.038, 0.01, 0.046, 0.004, 2), m.matPolymer, TRS(0, -0.075, 0.255, -0.12, 0, 0));
  // folded stock rods + butt pad
  for (const s of [1, -1]) {
    b.add(new THREE.CylinderGeometry(0.0055, 0.0055, 0.13, 12), m.matSteel, TRS(0.019 * s, 0.04, -0.1, Math.PI / 2, 0, 0));
  }
  b.add(rbox(0.046, 0.08, 0.016, 0.006, 3), m.matDark, TRS(0, 0.022, -0.172, 0.08, 0, 0));
  b.add(rbox(0.05, 0.02, 0.02, 0.006, 2), m.matDark, TRS(0, 0.062, -0.168, 0.08, 0, 0));
  // sling loop
  b.add(new THREE.TorusGeometry(0.011, 0.0028, 6, 14), m.matDark, TRS(0.03, 0.045, -0.055, 0, Math.PI / 2, 0));

  b.commit(group, { cast: true, receive: false });

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.04, 0.458);
  group.add(muzzle);
  const shellEject = new THREE.Object3D();
  shellEject.position.set(-0.03, 0.058, 0.085);
  group.add(shellEject);

  return {
    group, muzzle, shellEject, kind: 'smg', name: 'SMG',
    config: {
      ammo: 30, damage: 14, interval: 0.075, reloadTime: 1.6,
      spread: 0.009, moveSpread: 0.024, airSpread: 0.02, bloomPerShot: 0.085, range: 110,
      recoilKick: 0.55, mount: [0.0, 0.0, 0.02],
    },
  };
}

export class CombatSystem {
  constructor({ scene, camera, character, world, input, effects, audio, hud, targets, player }) {
    this.scene = scene;
    this.camera = camera;
    this.character = character;
    this.world = world;
    this.input = input;
    this.effects = effects;
    this.audio = audio;
    this.hud = hud;
    this.targets = targets;
    this.player = player;

    const mats = makeGunMaterials();
    this.mats = mats;
    this.guns = [buildPistol(mats), buildSMG(mats)];
    this.rt = this.guns.map((g) => ({
      ammo: g.config.ammo, cooldown: 0, reloading: false, reloadT: 0, kick: 0, kickVel: 0, dip: 0,
    }));
    for (const g of this.guns) {
      g.group.visible = false;
      g.muzzle.getWorldPosition(_muzzle);
      // make sure world matrices exist even while hidden
      g.group.updateMatrixWorld(true);
      if (character.rig.gunMount) character.rig.gunMount.add(g.group);
    }
    this.weaponIndex = -1;
    this.switchT = 0;
    this.bloom = 0;
    this.fireHold = 0;
    this.shotCount = 0;
    this.raycaster = new THREE.Raycaster();
    this._result = { ammo: 0, ammoMax: 0, weaponName: '', weaponIndex: 0 };

    if (this.targets) {
      this.targets.onBreak = (target, point) => {
        const color = target && target.color !== undefined ? target.color : 0xffb347;
        if (this.effects) this.effects.burst(point, color);
        if (this.audio) this.audio.breakTarget();
      };
    }
    this.switchTo(0, true);
  }

  switchTo(index, instant = false) {
    if (index < 0 || index >= this.guns.length) return;
    if (index === this.weaponIndex && !instant) return;
    if (index === this.weaponIndex && instant) {
      this._activate(index);
      return;
    }
    const oldRt = this.weaponIndex >= 0 ? this.rt[this.weaponIndex] : null;
    if (oldRt) {
      oldRt.reloading = false;
      oldRt.dip = 0;
    }
    this.weaponIndex = index;
    this.switchT = instant ? 0 : 0.3;
    this.bloom = 0;
    for (let i = 0; i < this.guns.length; i++) this.guns[i].group.visible = i === index;
    this._activate(index);
    if (!instant && this.audio && this.audio.switchWeapon) this.audio.switchWeapon();
  }

  _activate(index) {
    const g = this.guns[index];
    if (!g.group.parent && this.character.rig.gunMount) this.character.rig.gunMount.add(g.group);
    this.character.muzzleRef = g.muzzle;
    this.character.weaponKind = g.kind;
    const rt = this.rt[index];
    rt.dip = 0;
    rt.kick = 0;
    rt.kickVel = 0;
  }

  startReload() {
    const g = this.guns[this.weaponIndex];
    const rt = this.rt[this.weaponIndex];
    if (rt.reloading || rt.ammo >= g.config.ammo) return;
    rt.reloading = true;
    rt.reloadT = g.config.reloadTime;
    if (this.audio) this.audio.reload();
  }

  fire(time, ps) {
    const g = this.guns[this.weaponIndex];
    const rt = this.rt[this.weaponIndex];
    const cfg = g.config;
    rt.ammo--;
    rt.cooldown = cfg.interval;
    rt.kickVel += 11 * cfg.recoilKick;
    this.bloom = Math.min(1.25, this.bloom + cfg.bloomPerShot);
    this.fireHold = 0.22;
    this.shotCount++;
    if (ps) ps.shotCount = this.shotCount;

    // aim ray
    if (this.player && this.player.getAimRay) {
      this.player.getAimRay(_origin, _dir);
    } else {
      _origin.copy(this.camera.position);
      this.camera.getWorldDirection(_dir);
    }
    _dir.normalize();

    // spread grows when moving, sprinting, gliding, airborne, and with sustained fire
    const vel = ps && ps.velocity;
    const speed = vel ? Math.hypot(vel.x, vel.z) : (ps && ps.speed) || 0;
    const sprint = ps ? clamp(ps.sprintBlend || 0, 0, 1) : 0;
    const moveF = clamp(speed / 6.5, 0, 1) * (0.35 + 0.65 * sprint);
    const airF = ps && ps.grounded === false ? 1 : 0;
    const spread = cfg.spread + this.bloom * 0.009 + moveF * cfg.moveSpread + airF * cfg.airSpread;
    if (spread > 0) {
      _right.crossVectors(_dir, THREE.Object3D.DEFAULT_UP);
      if (_right.lengthSq() < 1e-6) _right.set(1, 0, 0);
      _right.normalize();
      _up.crossVectors(_right, _dir).normalize();
      // triangular distribution: denser near the centre
      const a = (Math.random() + Math.random() - 1) * spread * 1.4;
      const b2 = (Math.random() + Math.random() - 1) * spread * 1.4;
      _dir.addScaledVector(_right, a).addScaledVector(_up, b2).normalize();
    }

    // raycast against targets and world colliders
    const ray = this.raycaster;
    ray.set(_origin, _dir);
    ray.near = 0;
    ray.far = cfg.range;
    const colliders = this.world && this.world.colliderMeshes ? this.world.colliderMeshes : null;
    const targetHits = this.targets && this.targets.hitMeshes ? this.targets.hitMeshes : null;
    let best = null;
    let bestKind = 0; // 0 none, 1 world, 2 target
    let bestDist = cfg.range;
    if (targetHits && targetHits.length) {
      const hits = ray.intersectObjects(targetHits, false);
      if (hits.length && hits[0].distance < bestDist) {
        best = hits[0];
        bestKind = 2;
        bestDist = hits[0].distance;
      }
    }
    if (colliders && colliders.length) {
      const hits = ray.intersectObjects(colliders, false);
      if (hits.length && hits[0].distance < bestDist) {
        best = hits[0];
        bestKind = 1;
        bestDist = hits[0].distance;
      }
    }

    const muzzle = this.character.getMuzzleWorld(_muzzle);
    if (best) {
      _end.copy(best.point);
      _normal.copy(_dir).negate();
      if (best.face) {
        _n.copy(best.face.normal).transformDirection(best.object.matrixWorld);
        if (_n.lengthSq() > 1e-6) _normal.copy(_n);
      }
    } else {
      _end.copy(_origin).addScaledVector(_dir, cfg.range);
      _normal.copy(_dir).negate();
    }

    if (this.effects) {
      this.effects.tracer(muzzle, _end);
      this.effects.muzzleFlash(muzzle);
    }
    if (this.audio) this.audio.shoot(g.kind);

    // shell casing out of the ejection port
    if (this.effects) {
      g.shellEject.getWorldPosition(_v);
      _side.set(-1, 0, 0).applyQuaternion(this.character.root.quaternion);
      _side.y = 0.35;
      _side.normalize();
      this.effects.shell(_v, _side);
    }

    if (bestKind === 2) {
      const target = best.object.userData && best.object.userData.target;
      if (target) {
        const broke = this.targets.damage(target, cfg.damage, _end, _dir);
        if (this.effects) {
          this.effects.spark(_end, _normal, 0xffd27a, broke ? 4 : 8, 4.6, 0.32, 0.8);
        }
        if (this.audio) this.audio.hit();
        if (this.hud && this.hud.hitMarker) this.hud.hitMarker(!!broke);
      }
    } else if (bestKind === 1) {
      if (this.effects) this.effects.impact(_end, _normal, 0xd8b58c);
      if (this.audio && this.audio.impact) this.audio.impact();
    }
  }

  update(dt, time, playerState, input) {
    dt = Math.min(Math.max(dt || 0, 0), 0.05);
    const ps = playerState || null;
    const inp = input || this.input;

    // weapon switch keys
    if (inp) {
      if (inp.pressed && inp.pressed('Digit1')) this.switchTo(0);
      if (inp.pressed && inp.pressed('Digit2')) this.switchTo(1);
    }

    const g = this.guns[this.weaponIndex];
    const rt = this.rt[this.weaponIndex];
    const cfg = g.config;

    rt.cooldown = Math.max(0, rt.cooldown - dt);
    this.bloom = Math.max(0, this.bloom - dt * 2.4);
    this.fireHold = Math.max(0, this.fireHold - dt);
    if (this.switchT > 0) this.switchT = Math.max(0, this.switchT - dt);

    // reload timer
    if (rt.reloading) {
      rt.reloadT -= dt;
      const rp = clamp(1 - rt.reloadT / cfg.reloadTime, 0, 1);
      rt.dip = Math.sin(Math.PI * rp);
      if (rt.reloadT <= 0) {
        rt.reloading = false;
        rt.ammo = cfg.ammo;
        rt.dip = 0;
        this.bloom = 0;
      }
    } else {
      rt.dip = 0;
      if (inp && inp.pressed && inp.pressed('KeyR') && rt.ammo < cfg.ammo && this.switchT <= 0) {
        this.startReload();
      }
    }

    // trigger
    if (inp && this.switchT <= 0) {
      const down = inp.mouseDown ? inp.mouseDown(0) : false;
      const pressed = inp.mousePressed ? inp.mousePressed(0) : false;
      if (down || pressed) {
        if (rt.reloading) {
          // ignore trigger while reloading
        } else if (rt.ammo > 0) {
          if (rt.cooldown <= 0) this.fire(time, ps);
        } else if (pressed || rt.cooldown <= 0) {
          // empty click, then auto reload
          rt.cooldown = 0.3;
          if (this.audio && this.audio.dryFire) this.audio.dryFire();
          this.startReload();
        }
      }
    }

    // gun recoil spring + reload dip
    rt.kickVel += (-rt.kick * 260 - rt.kickVel * 22) * dt;
    rt.kick += rt.kickVel * dt;
    const k = rt.kick;
    const dip = rt.dip;
    g.group.position.set(cfg.mount[0], cfg.mount[1] - dip * 0.05, cfg.mount[2] - k * 0.035);
    g.group.rotation.set(-k * 0.11 + dip * 0.55, 0, k * 0.05 + dip * 0.2);

    // tell the animator about shooting
    if (ps) {
      ps.shooting = this.fireHold > 0;
      ps.shotCount = this.shotCount;
    }

    const r = this._result;
    r.ammo = rt.ammo;
    r.ammoMax = cfg.ammo;
    r.weaponName = g.name;
    r.weaponIndex = this.weaponIndex;
    r.reloading = rt.reloading;
    return r;
  }

  dispose() {
    for (const g of this.guns) {
      if (g.group.parent) g.group.parent.remove(g.group);
      g.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    }
    for (const m of [this.mats.matSteel, this.mats.matDark, this.mats.matPolymer, this.mats.matAccent, this.mats.matBore]) m.dispose();
    for (const t of this.mats.textures) t.dispose();
  }
}
