/**
 * Agent B - pooled visual effects: tracers, muzzle flash, shell casings,
 * bark impact puffs, sparks, break bursts. No per-frame allocations.
 */
import * as THREE from 'three';
import { makeGlowTexture, makeFlashTexture, makePuffTexture, makeRingTexture } from '../character/textures.js';

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

const TRACERS = 30;
const FLASHES = 3;
const SHELLS = 26;
const PUFFS = 16;
const RINGS = 4;
const SPARKS = 110;

export class Effects {
  constructor(scene) {
    this.scene = scene;
    const texGlow = makeGlowTexture();
    const texFlash = makeFlashTexture();
    const texPuff = makePuffTexture(5);
    const texRing = makeRingTexture();
    const texDot = makeGlowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.7)', 64);
    this.textures = [texGlow, texFlash, texPuff, texRing, texDot];

    // ---------------- tracers
    const tracerGeo = new THREE.CylinderGeometry(0.014, 0.014, 1, 6, 1, true);
    this.tracers = [];
    for (let i = 0; i < TRACERS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffd28a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(tracerGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 6;
      scene.add(mesh);
      this.tracers.push({ mesh, life: 0, maxLife: 0.07 });
    }
    this.tracerNext = 0;

    // ---------------- muzzle flashes (sprite + shared pooled lights)
    this.flashes = [];
    for (let i = 0; i < FLASHES; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: texFlash, color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, toneMapped: false,
      }));
      sprite.visible = false;
      sprite.renderOrder = 7;
      scene.add(sprite);
      this.flashes.push({ sprite, life: 0, maxLife: 0.055, light: null });
    }
    this.flashLights = [];
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight(0xffc070, 0, 7, 2);
      light.visible = true;
      scene.add(light);
      this.flashLights.push({ light, life: 0, maxLife: 0.06, peak: 0 });
    }
    this.flashNext = 0;
    this.lightNext = 0;

    // ---------------- shell casings
    const shellGeo = new THREE.CylinderGeometry(0.0055, 0.0062, 0.026, 9, 1);
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0xd8a445, metalness: 1.0, roughness: 0.28, emissive: 0x2a1a04, emissiveIntensity: 0.5, envMapIntensity: 1.4,
    });
    this.shells = [];
    for (let i = 0; i < SHELLS; i++) {
      const mesh = new THREE.Mesh(shellGeo, shellMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      scene.add(mesh);
      this.shells.push({ mesh, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0, life: 0, bounces: 0 });
    }
    this.shellNext = 0;

    // ---------------- impact puffs
    this.puffs = [];
    for (let i = 0; i < PUFFS; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: texPuff, color: 0xd8b58c, transparent: true, opacity: 0, depthWrite: false, toneMapped: false,
      }));
      sprite.visible = false;
      scene.add(sprite);
      this.puffs.push({ sprite, life: 0, maxLife: 0.4, vx: 0, vy: 0, vz: 0, s0: 0.15, s1: 0.8 });
    }
    this.puffNext = 0;

    // ---------------- shockwave rings
    this.rings = [];
    for (let i = 0; i < RINGS; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: texRing, color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, toneMapped: false,
      }));
      sprite.visible = false;
      sprite.renderOrder = 6;
      scene.add(sprite);
      this.rings.push({ sprite, life: 0, maxLife: 0.42, s0: 0.4, s1: 2.6 });
    }
    this.ringNext = 0;

    // ---------------- sparks (single Points draw call)
    const sPos = new Float32Array(SPARKS * 3);
    const sCol = new Float32Array(SPARKS * 3);
    for (let i = 0; i < SPARKS; i++) sPos[i * 3 + 1] = -9999;
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3).setUsage(THREE.DynamicDrawUsage));
    sGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 3).setUsage(THREE.DynamicDrawUsage));
    const sMat = new THREE.PointsMaterial({
      size: 0.085, map: texDot, vertexColors: true, transparent: true, opacity: 1, blending: THREE.AdditiveBlending,
      depthWrite: false, sizeAttenuation: true, toneMapped: false,
    });
    const points = new THREE.Points(sGeo, sMat);
    points.frustumCulled = false;
    points.renderOrder = 7;
    scene.add(points);
    this.sparkGeo = sGeo;
    this.sparkPos = sPos;
    this.sparkCol = sCol;
    this.sparks = [];
    for (let i = 0; i < SPARKS; i++) {
      this.sparks.push({ life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, r: 1, g: 1, b: 1 });
    }
    this.sparkNext = 0;
  }

  // ------------------------------------------------------------------ spawn API
  tracer(from, to) {
    let len = from.distanceTo(to);
    if (len < 0.05) return;
    const tr = this.tracers[this.tracerNext];
    this.tracerNext = (this.tracerNext + 1) % TRACERS;
    _v1.subVectors(to, from).multiplyScalar(1 / len);
    _q.setFromUnitVectors(UP, _v1);
    tr.mesh.position.copy(from).addScaledVector(_v1, len * 0.5);
    tr.mesh.quaternion.copy(_q);
    const wide = 1.3 + Math.random() * 0.9;
    tr.mesh.scale.set(wide, len, wide);
    tr.mesh.material.opacity = 0.85;
    tr.mesh.visible = true;
    tr.life = tr.maxLife;
  }

  muzzleFlash(worldPos) {
    const f = this.flashes[this.flashNext];
    this.flashNext = (this.flashNext + 1) % FLASHES;
    const s = 0.34 + Math.random() * 0.2;
    f.sprite.position.copy(worldPos);
    f.sprite.scale.set(s, s, 1);
    f.sprite.material.rotation = Math.random() * Math.PI * 2;
    f.sprite.material.opacity = 1;
    f.sprite.visible = true;
    f.life = f.maxLife;

    const l = this.flashLights[this.lightNext];
    this.lightNext = (this.lightNext + 1) % 2;
    l.light.position.copy(worldPos);
    l.peak = 14;
    l.light.intensity = l.peak;
    l.life = l.maxLife;
  }

  shell(worldPos, dir) {
    const sh = this.shells[this.shellNext];
    this.shellNext = (this.shellNext + 1) % SHELLS;
    sh.mesh.position.copy(worldPos);
    sh.vx = dir.x * (0.9 + Math.random() * 0.9) + (Math.random() - 0.5) * 0.5;
    sh.vy = 1.3 + Math.random() * 1.1;
    sh.vz = dir.z * (0.9 + Math.random() * 0.9) + (Math.random() - 0.5) * 0.5;
    sh.ax = (Math.random() - 0.5) * 34;
    sh.ay = (Math.random() - 0.5) * 26;
    sh.az = (Math.random() - 0.5) * 34;
    sh.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    sh.mesh.visible = true;
    sh.life = 1.5;
    sh.bounces = 0;
  }

  /** Bark / wood dust puff with a few chips. */
  impact(worldPos, normal, color = 0xd8b58c) {
    const p = this.puffs[this.puffNext];
    this.puffNext = (this.puffNext + 1) % PUFFS;
    p.sprite.position.copy(worldPos);
    if (normal) p.sprite.position.addScaledVector(normal, 0.05);
    p.sprite.material.color.setHex(color);
    p.sprite.material.opacity = 0.85;
    p.sprite.material.rotation = Math.random() * Math.PI * 2;
    p.s0 = 0.16;
    p.s1 = 0.72 + Math.random() * 0.3;
    p.sprite.scale.set(p.s0, p.s0, 1);
    p.vx = (normal ? normal.x : 0) * 1.5 + (Math.random() - 0.5) * 0.6;
    p.vy = (normal ? normal.y : 0) * 1.5 + 0.7 + Math.random() * 0.4;
    p.vz = (normal ? normal.z : 0) * 1.5 + (Math.random() - 0.5) * 0.6;
    p.sprite.visible = true;
    p.life = p.maxLife;
    // wood chips
    this.spark(worldPos, normal || UP, 0xd9b07a, 4, 2.6, 0.35, 0.035);
  }

  /** Bright sparks (hits on targets, engine hits). */
  spark(worldPos, normal, color = 0xffe2a0, count = 8, speed = 4.2, life = 0.3, gravity = 1) {
    _c.setHex(color);
    for (let k = 0; k < count; k++) {
      const i = this.sparkNext;
      this.sparkNext = (this.sparkNext + 1) % SPARKS;
      const s = this.sparks[i];
      const nx = normal ? normal.x : 0;
      const ny = normal ? normal.y : 1;
      const nz = normal ? normal.z : 0;
      s.vx = nx * speed * 0.6 + (Math.random() - 0.5) * speed;
      s.vy = ny * speed * 0.6 + (Math.random() - 0.3) * speed * 0.8;
      s.vz = nz * speed * 0.6 + (Math.random() - 0.5) * speed;
      s.maxLife = life * (0.6 + Math.random() * 0.7);
      s.life = s.maxLife;
      s.r = _c.r; s.g = _c.g; s.b = _c.b;
      s.grav = gravity;
      this.sparkPos[i * 3] = worldPos.x + nx * 0.04;
      this.sparkPos[i * 3 + 1] = worldPos.y + ny * 0.04;
      this.sparkPos[i * 3 + 2] = worldPos.z + nz * 0.04;
      this.sparkCol[i * 3] = s.r;
      this.sparkCol[i * 3 + 1] = s.g;
      this.sparkCol[i * 3 + 2] = s.b;
    }
    this.sparkGeo.attributes.position.needsUpdate = true;
    this.sparkGeo.attributes.color.needsUpdate = true;
  }

  /** Target destroyed: ring, big flash, sparks. */
  burst(worldPos, color = 0xffb347) {
    const r = this.rings[this.ringNext];
    this.ringNext = (this.ringNext + 1) % RINGS;
    r.sprite.position.copy(worldPos);
    r.sprite.material.color.setHex(0xffffff);
    r.sprite.material.opacity = 0.95;
    r.sprite.scale.set(r.s0, r.s0, 1);
    r.sprite.visible = true;
    r.life = r.maxLife;

    const f = this.flashes[this.flashNext];
    this.flashNext = (this.flashNext + 1) % FLASHES;
    f.sprite.position.copy(worldPos);
    f.sprite.scale.set(1.5, 1.5, 1);
    f.sprite.material.rotation = Math.random() * 6.28;
    f.sprite.material.opacity = 1;
    f.sprite.visible = true;
    f.life = 0.14;
    f.maxLife = 0.14;

    const l = this.flashLights[this.lightNext];
    this.lightNext = (this.lightNext + 1) % 2;
    l.light.color.setHex(color);
    l.light.position.copy(worldPos);
    l.peak = 26;
    l.light.intensity = l.peak;
    l.life = 0.22;
    l.maxLife = 0.22;

    this.spark(worldPos, UP, color, 26, 7.5, 0.75, 0.8);
    this.spark(worldPos, UP, 0xfff0c8, 10, 4.0, 0.5, 0.8);

    const p = this.puffs[this.puffNext];
    this.puffNext = (this.puffNext + 1) % PUFFS;
    p.sprite.position.copy(worldPos);
    p.sprite.material.color.setHex(0x9a8f80);
    p.sprite.material.opacity = 0.6;
    p.s0 = 0.5;
    p.s1 = 2.0;
    p.sprite.scale.set(p.s0, p.s0, 1);
    p.vx = 0; p.vy = 0.5; p.vz = 0;
    p.sprite.visible = true;
    p.life = 0.55;
    p.maxLife = 0.55;
  }

  // ------------------------------------------------------------------ update
  update(dt) {
    dt = Math.min(dt || 0, 0.05);

    // tracers
    for (let i = 0; i < TRACERS; i++) {
      const tr = this.tracers[i];
      if (tr.life <= 0) continue;
      tr.life -= dt;
      if (tr.life <= 0) {
        tr.mesh.visible = false;
        tr.mesh.material.opacity = 0;
      } else {
        tr.mesh.material.opacity = Math.min(1, (tr.life / tr.maxLife) * 1.1) * 0.85;
        tr.mesh.scale.x *= 1 - dt * 5;
        tr.mesh.scale.z = tr.mesh.scale.x;
      }
    }

    // flashes
    for (let i = 0; i < FLASHES; i++) {
      const f = this.flashes[i];
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) {
        f.sprite.visible = false;
        f.sprite.material.opacity = 0;
      } else {
        const k = f.life / f.maxLife;
        f.sprite.material.opacity = k;
        const s = f.sprite.scale.x * (1 + dt * 6);
        f.sprite.scale.set(s, s, 1);
      }
    }
    for (let i = 0; i < this.flashLights.length; i++) {
      const l = this.flashLights[i];
      if (l.life <= 0) continue;
      l.life -= dt;
      if (l.life <= 0) {
        l.light.intensity = 0;
      } else {
        l.light.intensity = l.peak * (l.life / l.maxLife);
      }
    }

    // shells
    for (let i = 0; i < SHELLS; i++) {
      const sh = this.shells[i];
      if (sh.life <= 0) continue;
      sh.life -= dt;
      if (sh.life <= 0 || sh.mesh.position.y < -4) {
        sh.life = 0;
        sh.mesh.visible = false;
        continue;
      }
      sh.vy -= 13.5 * dt;
      const m = sh.mesh;
      m.position.x += sh.vx * dt;
      m.position.y += sh.vy * dt;
      m.position.z += sh.vz * dt;
      m.rotation.x += sh.ax * dt;
      m.rotation.y += sh.ay * dt;
      m.rotation.z += sh.az * dt;
      if (m.position.y < 0.02 && sh.vy < 0) {
        m.position.y = 0.02;
        sh.vy *= -0.36;
        sh.vx *= 0.55;
        sh.vz *= 0.55;
        sh.ax *= 0.4; sh.ay *= 0.4; sh.az *= 0.4;
        sh.bounces++;
        if (sh.bounces > 2 || Math.abs(sh.vy) < 0.35) {
          sh.vy = 0; sh.vx = 0; sh.vz = 0; sh.ax = 0; sh.ay = 0; sh.az = 0;
        }
      }
    }

    // puffs
    for (let i = 0; i < PUFFS; i++) {
      const p = this.puffs[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.visible = false;
        continue;
      }
      const k = 1 - p.life / p.maxLife;
      p.sprite.material.opacity = (1 - k) * (1 - k) * 0.85;
      const s = p.s0 + (p.s1 - p.s0) * Math.sqrt(k);
      p.sprite.scale.set(s, s, 1);
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      p.vy -= 0.8 * dt;
    }

    // rings
    for (let i = 0; i < RINGS; i++) {
      const r = this.rings[i];
      if (r.life <= 0) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.sprite.visible = false;
        continue;
      }
      const k = 1 - r.life / r.maxLife;
      const e = 1 - (1 - k) * (1 - k);
      const s = r.s0 + (r.s1 - r.s0) * e;
      r.sprite.scale.set(s, s, 1);
      r.sprite.material.opacity = (1 - k) * 0.95;
    }

    // sparks
    let dirty = false;
    const sp = this.sparkPos;
    const sc = this.sparkCol;
    for (let i = 0; i < SPARKS; i++) {
      const s = this.sparks[i];
      if (s.life <= 0) continue;
      s.life -= dt;
      dirty = true;
      const k = i * 3;
      if (s.life <= 0) {
        sp[k + 1] = -9999;
        sc[k] = sc[k + 1] = sc[k + 2] = 0;
        continue;
      }
      const g = (s.grav === undefined ? 1 : s.grav) * 9;
      s.vy -= g * dt;
      sp[k] += s.vx * dt;
      sp[k + 1] += s.vy * dt;
      sp[k + 2] += s.vz * dt;
      const f = s.life / s.maxLife;
      sc[k] = s.r * f;
      sc[k + 1] = s.g * f;
      sc[k + 2] = s.b * f;
    }
    if (dirty) {
      this.sparkGeo.attributes.position.needsUpdate = true;
      this.sparkGeo.attributes.color.needsUpdate = true;
    }
  }

  dispose() {
    for (const t of this.textures) t.dispose();
    const s = this.scene;
    for (const tr of this.tracers) { s.remove(tr.mesh); tr.mesh.material.dispose(); }
    for (const f of this.flashes) { s.remove(f.sprite); f.sprite.material.dispose(); }
    for (const l of this.flashLights) s.remove(l.light);
    for (const sh of this.shells) s.remove(sh.mesh);
    for (const p of this.puffs) { s.remove(p.sprite); p.sprite.material.dispose(); }
    for (const r of this.rings) { s.remove(r.sprite); r.sprite.material.dispose(); }
  }
}
