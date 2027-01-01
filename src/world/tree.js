/**
 * The giant tree world (owned by Agent A, world polish round).
 *
 * createWorld(scene) builds one huge stylized tree as the entire play space:
 *  - trunk with buttress roots, ridge relief, knots and moss
 *  - 5 tiers of spreading walkable boughs (15 branches) plus crown pad and twig side pads
 *  - buttress roots on the forest floor (walkable on top, solid from the side)
 *  - mossy boulders and stones with collision, hanging vines
 *  - dense instanced 3D grass on the forest floor (wind sway, thins with distance)
 *  - dense instanced leaf clusters, ferns, background forest with bark texture
 *  - analytic collision helpers for the player controller and camera:
 *      resolvePlayerCollision(pos, vel, radius, height, stepUp)  // solid trunk / boughs / roots / pads / rocks
 *      groundAt(x, z, fromY, out)                                // walkable tops
 *      getCameraDistance(...), trunkRadiusAt(y), trunkSurfaceRadius(theta, y), ...
 *  - colliderMeshes for bullet raycasts: bark (trunk + boughs + roots + twigs), pads, ground, rocks
 *
 * Everything is still procedural and in code (no network assets), so the offline single-file build works.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  makeBarkTextures, makeMossTextures, makeGroundTextures, makeRockTextures,
  makeLeafClusterTexture, makeSingleLeafTexture, seededRandom, fbm,
} from '../core/textures.js';
import { clamp, lerp, smoothstep } from '../core/util.js';
import { createGrass } from './grass.js';
import { createCollision } from './collision.js';

import {
  FLOOR_RADIUS, TRUNK_TOP, CROWN_Y, TOP_K, WALK_HALF, trunkRadiusAt, trunkSurfaceRadius,
  buildSweepGeometry, frameSamples, buildPadGeometry, buildTrunkGeometry, buildRockGeometry, addWind,
} from './geometry.js';

export { FLOOR_RADIUS, TRUNK_TOP, CROWN_Y, TOP_K, WALK_HALF, trunkRadiusAt, trunkSurfaceRadius } from './geometry.js';

export const GRASS_COUNT = 17000;

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

export const TIER_Y = [0, 6, 12, 18, 24, 30, CROWN_Y];

// tier, angle (deg, from +X toward +Z), length, base y, rise, base radius, tip radius, pad radius
const BRANCH_SPECS = [
  { tier: 1, deg: 35, len: 10.2, y: 6.0, rise: 1.35, r0: 1.02, r1: 0.54, padR: 1.5, rest: true },
  { tier: 1, deg: 155, len: 10.0, y: 6.0, rise: 1.25, r0: 0.96, r1: 0.52, padR: 1.45 },
  { tier: 1, deg: 265, len: 10.4, y: 6.0, rise: 1.3, r0: 0.98, r1: 0.52, padR: 1.4, rest: true },
  { tier: 2, deg: 95, len: 10.2, y: 12.0, rise: 1.25, r0: 0.92, r1: 0.5, padR: 1.4, rest: true },
  { tier: 2, deg: 215, len: 10.4, y: 12.0, rise: 1.2, r0: 0.92, r1: 0.5, padR: 1.4 },
  { tier: 2, deg: 335, len: 10.0, y: 12.0, rise: 1.25, r0: 0.9, r1: 0.48, padR: 1.35 },
  { tier: 3, deg: 10, len: 10.4, y: 18.0, rise: 1.25, r0: 0.86, r1: 0.48, padR: 1.35, rest: true },
  { tier: 3, deg: 130, len: 10.2, y: 18.0, rise: 1.2, r0: 0.86, r1: 0.48, padR: 1.35 },
  { tier: 3, deg: 250, len: 10.5, y: 18.0, rise: 1.3, r0: 0.86, r1: 0.48, padR: 1.3 },
  { tier: 4, deg: 65, len: 10.0, y: 24.0, rise: 1.15, r0: 0.8, r1: 0.44, padR: 1.3, rest: true },
  { tier: 4, deg: 185, len: 10.2, y: 24.0, rise: 1.2, r0: 0.8, r1: 0.44, padR: 1.3 },
  { tier: 4, deg: 305, len: 10.0, y: 24.0, rise: 1.15, r0: 0.8, r1: 0.44, padR: 1.25 },
  { tier: 5, deg: 35, len: 9.0, y: 30.0, rise: 1.0, r0: 0.72, r1: 0.4, padR: 1.25 },
  { tier: 5, deg: 155, len: 9.2, y: 30.0, rise: 1.0, r0: 0.72, r1: 0.4, padR: 1.25, rest: true },
  { tier: 5, deg: 275, len: 9.0, y: 30.0, rise: 1.0, r0: 0.72, r1: 0.4, padR: 1.2 },
];
const ROOT_DEGS = [8, 48, 92, 138, 182, 224, 262, 303, 342];

/* ----------------------------------------------------------------- world */

export function createWorld(scene) {
  const rnd = seededRandom(20270101);
  const root = new THREE.Group();
  root.name = 'tree-world';
  scene.add(root);

  /* ---------- procedural textures (all generated in code) ---------- */
  const barkTex = makeBarkTextures(1024);
  const mossTex = makeMossTextures(512);
  const groundTex = makeGroundTextures(1024);
  const rockTex = makeRockTextures(512);
  const leafTex = makeLeafClusterTexture(512);
  const singleLeafTex = makeSingleLeafTexture(128);
  groundTex.map.repeat.set(13, 13);
  groundTex.normalMap.repeat.set(13, 13);
  groundTex.roughnessMap.repeat.set(13, 13);
  if (barkTex.aoMap) barkTex.aoMap.channel = 0;

  /* ---------- materials ---------- */
  const barkMat = new THREE.MeshStandardMaterial({
    map: barkTex.map, normalMap: barkTex.normalMap, roughnessMap: barkTex.roughnessMap, aoMap: barkTex.aoMap,
    aoMapIntensity: 0.85, roughness: 1.0, metalness: 0.0, normalScale: new THREE.Vector2(1.8, 1.8), envMapIntensity: 0.7,
  });
  const mossMat = new THREE.MeshStandardMaterial({
    map: mossTex.map, normalMap: mossTex.normalMap, roughnessMap: mossTex.roughnessMap, roughness: 1.0, metalness: 0.0,
    normalScale: new THREE.Vector2(1.5, 1.5), envMapIntensity: 0.55,
  });
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex.map, normalMap: groundTex.normalMap, roughnessMap: groundTex.roughnessMap,
    roughness: 1.0, metalness: 0.0, normalScale: new THREE.Vector2(1.45, 1.45), envMapIntensity: 0.5,
  });
  const rockMat = new THREE.MeshStandardMaterial({
    map: rockTex.map, normalMap: rockTex.normalMap, roughnessMap: rockTex.roughnessMap,
    roughness: 1.0, metalness: 0.0, normalScale: new THREE.Vector2(1.5, 1.5), envMapIntensity: 0.6,
  });
  const vineMat = new THREE.MeshStandardMaterial({
    map: mossTex.map, normalMap: mossTex.normalMap, roughnessMap: mossTex.roughnessMap,
    color: new THREE.Color(0x8f9c62), roughness: 1.0, metalness: 0.0,
    normalScale: new THREE.Vector2(1.2, 1.2), envMapIntensity: 0.4,
  });
  const uTime = { value: 0 };
  const leafMat = new THREE.MeshStandardMaterial({
    map: leafTex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.58, metalness: 0.0,
    emissive: new THREE.Color(0x1b2c08), emissiveIntensity: 0.45, envMapIntensity: 0.7,
  });
  addWind(leafMat, uTime, 0.09, 'leaves');
  const fernMat = new THREE.MeshStandardMaterial({
    map: leafTex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.7, metalness: 0.0,
    emissive: new THREE.Color(0x14220a), emissiveIntensity: 0.3, envMapIntensity: 0.5,
  });
  addWind(fernMat, uTime, 0.035, 'ferns');
  const farLeafMat = new THREE.MeshStandardMaterial({
    map: leafTex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9, metalness: 0.0,
    color: new THREE.Color(0x7d9384), envMapIntensity: 0.4,
  });

  /* ---------- analytic collision data ---------- */
  const branches = [];      // real branches (walkable + climbable + solid)
  const roots = [];         // root boughs (walkable + solid)
  const pads = [];          // walkable discs {x, z, y, r, th, crown}
  const rocks = [];         // boulders {x, z, y, r, cy, ry}
  const camSpheres = [];    // x,y,z,r flat list for camera collision
  const barkGeos = [], padGeos = [], padMossGeos = [], rockGeos = [], vineGeos = [];
  const mossBlobData = [];  // {x,y,z,sx,sy,sz,ry}
  const leafCards = [];     // {x,y,z,s,ry,rx,rz}

  /* ---------- trunk ---------- */
  barkGeos.push(buildTrunkGeometry());

  /* ---------- pads geometry for crown ---------- */
  pads.push({ x: 0, z: 0, y: CROWN_Y, r: 2.05, th: 0.6, crown: true });
  padGeos.push(buildPadGeometry(0, CROWN_Y, 0, 2.05, 9001, 0.6, false));
  padMossGeos.push(buildPadGeometry(0, CROWN_Y, 0, 2.05, 9001, 0.6, true));
  camSpheres.push(0, CROWN_Y, 0, 2.3);

  /* ---------- branches ---------- */
  for (let b = 0; b < BRANCH_SPECS.length; b++) {
    const spec = BRANCH_SPECS[b];
    const th = spec.deg * DEG;
    const dx = Math.cos(th), dz = Math.sin(th);
    const by = spec.y, len = spec.len, rise = spec.rise;
    const rStart = trunkRadiusAt(by) * 0.9;
    const P = (r, y) => new THREE.Vector3(dx * r, y, dz * r);
    const curve = new THREE.CatmullRomCurve3([
      P(rStart - 0.7, by - 0.25),
      P(rStart + len * 0.22, by + rise * 0.5),
      P(rStart + len * 0.55, by + rise * 0.95),
      P(rStart + len * 0.82, by + rise * 1.04),
      P(rStart + len, by + rise * 0.98),
    ], false, 'centripetal', 0.5);
    const seed = b * 1.37;
    const radiusFn = (t) => lerp(spec.r0, spec.r1, Math.pow(t, 0.85)) * (1 + 0.3 * Math.exp(-t * 14)) * (1 + 0.045 * Math.sin(t * 9 + seed));
    const K = 20;
    const samples = frameSamples(curve, K, radiusFn);
    barkGeos.push(buildSweepGeometry(samples, 14, { flatten: true, uRep: 3.0, vScale: 0.5, ridgeAmp: 0.055, seed }));

    const n = K + 1;
    const wx = new Float32Array(n), wz = new Float32Array(n), wy = new Float32Array(n), wh = new Float32Array(n);
    const wr = new Float32Array(n), cy = new Float32Array(n), cr = new Float32Array(n);
    let mantle = null;
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      wx[i] = s.pos.x; wz[i] = s.pos.z;
      cy[i] = s.pos.y; cr[i] = s.r;
      wy[i] = s.pos.y + s.r * TOP_K;
      wh[i] = s.r * WALK_HALF;
      wr[i] = s.r;
      if (!mantle && Math.hypot(s.pos.x, s.pos.z) >= rStart + 1.75) mantle = { x: s.pos.x, y: wy[i], z: s.pos.z };
      if (i % 2 === 0) camSpheres.push(s.pos.x, s.pos.y, s.pos.z, s.r * 1.1 + 0.25);
    }
    const tipS = samples[K];
    const padX = tipS.pos.x + dx * 0.12, padZ = tipS.pos.z + dz * 0.12;
    const padY = tipS.pos.y + tipS.r * TOP_K + 0.03;
    pads.push({ x: padX, z: padZ, y: padY, r: spec.padR, th: 0.46, crown: false });
    padGeos.push(buildPadGeometry(padX, padY, padZ, spec.padR, 500 + b, 0.46, false));
    padMossGeos.push(buildPadGeometry(padX, padY, padZ, spec.padR, 500 + b, 0.46, true));
    camSpheres.push(padX, padY - 0.05, padZ, spec.padR * 0.95);

    branches.push({
      tier: spec.tier, angle: th, baseY: by, rStart, dx, dz,
      n, x: wx, z: wz, y: wy, hw: wh, r: wr, cy, cr,
      tip: { x: tipS.pos.x, y: padY, z: tipS.pos.z },
      pad: { x: padX, z: padZ, y: padY, r: spec.padR },
      mantle: mantle || { x: samples[6].pos.x, y: wy[6], z: samples[6].pos.z },
    });

    /* leaf clusters along the bough and around the tip */
    const cardsOnBranch = 6;
    for (let k = 0; k < cardsOnBranch; k++) {
      // keep the inner walking stretch of the lowest start bough clear so the view stays open
      const t = (b === 0 ? 0.6 : 0.3) + (b === 0 ? 0.4 : 0.7) * rnd();
      const fi = t * K, i0 = Math.min(K - 1, fi | 0), i1 = i0 + 1, ft = fi - i0;
      const s = samples[i0];
      const sideSign = rnd() < 0.5 ? -1 : 1;
      const off = (0.9 + rnd() * 1.6) * sideSign;
      const lx = lerp(wx[i0], wx[i1], ft) + s.side.x * off + dx * (rnd() - 0.5) * 1.2;
      const lz = lerp(wz[i0], wz[i1], ft) + s.side.z * off + dz * (rnd() - 0.5) * 1.2;
      const ly = lerp(wy[i0], wy[i1], ft) + 0.75 + rnd() * 1.5;
      leafCards.push({ x: lx, y: ly, z: lz, s: 1.15 + rnd() * 0.7, ry: rnd() * Math.PI * 2, rx: (rnd() - 0.5) * 0.9, rz: (rnd() - 0.5) * 0.7 });
    }
    for (let k = 0; k < 4; k++) {
      const a = rnd() * Math.PI * 2, rr = spec.padR * 0.4 + rnd() * (spec.padR + 0.9);
      const px = padX + Math.cos(a) * rr, pz = padZ + Math.sin(a) * rr;
      // do not block the approach along the branch (keep the inner side open)
      if ((px - padX) * dx + (pz - padZ) * dz < -0.4 && rr < spec.padR) continue;
      leafCards.push({
        x: px, y: padY + 1.0 + rnd() * 1.2, z: pz,
        s: 1.5 + rnd() * 0.8, ry: rnd() * Math.PI * 2, rx: (rnd() - 0.5) * 1.0, rz: (rnd() - 0.5) * 0.8,
      });
    }

    /* moss blobs along the branch top */
    for (let i = 2; i < K; i += 2) {
      if (rnd() < 0.3) continue;
      const s = samples[i];
      const off = (rnd() - 0.5) * s.r * 0.9;
      mossBlobData.push({
        x: s.pos.x + s.side.x * off, y: wy[i] + 0.005, z: s.pos.z + s.side.z * off,
        sx: 0.32 + rnd() * 0.25, sy: 0.07 + rnd() * 0.05, sz: 0.4 + rnd() * 0.35, ry: rnd() * Math.PI,
      });
    }

    /* twig side pad on selected branches */
    if (spec.rest) {
      const i = 12;
      const s = samples[i];
      const perpX = -s.tan.z, perpZ = s.tan.x;
      const plen = Math.hypot(perpX, perpZ) || 1;
      const sgn = (b % 2 === 0) ? 1 : -1;
      const ox = (perpX / plen) * sgn, oz = (perpZ / plen) * sgn;
      const offD = 1.55;
      const tx = wx[i] + ox * offD, tz = wz[i] + oz * offD;
      const ty = wy[i] + 0.14;
      pads.push({ x: tx, z: tz, y: ty, r: 1.1, th: 0.38, crown: false });
      padGeos.push(buildPadGeometry(tx, ty, tz, 1.1, 800 + b, 0.38, false));
      padMossGeos.push(buildPadGeometry(tx, ty, tz, 1.1, 800 + b, 0.38, true));
      const twigCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(wx[i], wy[i] - 0.25, wz[i]),
        new THREE.Vector3(wx[i] + ox * 0.7, wy[i] + 0.02, wz[i] + oz * 0.7),
        new THREE.Vector3(tx, ty - 0.22, tz),
      ]);
      const twSamples = frameSamples(twigCurve, 8, (t) => lerp(0.24, 0.13, t));
      barkGeos.push(buildSweepGeometry(twSamples, 8, { flatten: false, uRep: 1.0, vScale: 0.7, ridgeAmp: 0.03, seed: b }));
      camSpheres.push(tx, ty - 0.05, tz, 1.0);
      mossBlobData.push({ x: tx, y: ty + 0.04, z: tz, sx: 0.55, sy: 0.09, sz: 0.5, ry: rnd() * 3 });
      // a few leaves around the side pad
      for (let k = 0; k < 2; k++) {
        leafCards.push({ x: tx + (rnd() - 0.5) * 1.4, y: ty + 0.6 + rnd() * 0.6, z: tz + (rnd() - 0.5) * 1.4, s: 1.5 + rnd() * 0.7, ry: rnd() * 6.28, rx: (rnd() - 0.5) * 0.9, rz: (rnd() - 0.5) * 0.7 });
      }

      /* hanging vines from the underside of this bough */
      const vineCount = 4;
      for (let v = 0; v < vineCount; v++) {
        const vi = 4 + ((rnd() * 12) | 0);
        const vs = samples[vi];
        const sideSign = rnd() < 0.5 ? -1 : 1;
        const sx = vs.pos.x + vs.side.x * vs.r * 0.55 * sideSign;
        const sz = vs.pos.z + vs.side.z * vs.r * 0.55 * sideSign;
        const sy = vs.pos.y - vs.r * 0.78;
        const drop = 1.6 + rnd() * 3.4;
        const sway = (rnd() - 0.5) * 0.7;
        const vCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(sx, sy, sz),
          new THREE.Vector3(sx + sway * 0.25, sy - drop * 0.35, sz + sway * 0.2),
          new THREE.Vector3(sx + sway * 0.7, sy - drop * 0.7, sz - sway * 0.25),
          new THREE.Vector3(sx + sway, sy - drop, sz - sway * 0.5),
        ]);
        const vSamples = frameSamples(vCurve, 8, (t) => lerp(0.045, 0.016, t));
        vineGeos.push(buildSweepGeometry(vSamples, 5, { flatten: false, uRep: 1.0, vScale: 1.2, ridgeAmp: 0.08, seed: v + b * 3 }));
        const vEnd = vCurve.getPointAt(1);
        leafCards.push({ x: vEnd.x, y: vEnd.y - 0.15, z: vEnd.z, s: 0.55 + rnd() * 0.35, ry: rnd() * 6.28, rx: (rnd() - 0.5) * 0.8, rz: (rnd() - 0.5) * 0.8 });
        leafCards.push({ x: vEnd.x + sway * 0.3, y: vEnd.y + drop * 0.28, z: vEnd.z - sway * 0.2, s: 0.45 + rnd() * 0.3, ry: rnd() * 6.28, rx: (rnd() - 0.5) * 0.8, rz: (rnd() - 0.5) * 0.8 });
      }
    }
  }

  /* ---------- roots ---------- */
  for (let r = 0; r < ROOT_DEGS.length; r++) {
    const th = ROOT_DEGS[r] * DEG;
    const dx = Math.cos(th), dz = Math.sin(th);
    const x0 = dx * trunkRadiusAt(2.2) * 0.8, z0 = dz * trunkRadiusAt(2.2) * 0.8;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x0, 2.1, z0),
      new THREE.Vector3(dx * (trunkRadiusAt(0) + 1.2), 1.2 + 0.25 * Math.sin(r * 2.1), dz * (trunkRadiusAt(0) + 1.2)),
      new THREE.Vector3(dx * (trunkRadiusAt(0) + 4.2), 0.55 + 0.18 * Math.cos(r * 1.7), dz * (trunkRadiusAt(0) + 4.2)),
      new THREE.Vector3(dx * (trunkRadiusAt(0) + 7.0), 0.16, dz * (trunkRadiusAt(0) + 7.0)),
      new THREE.Vector3(dx * (trunkRadiusAt(0) + 9.6), -0.6, dz * (trunkRadiusAt(0) + 9.6)),
    ], false, 'centripetal', 0.5);
    const r0 = 1.05 + 0.12 * Math.sin(r * 3.3), r1 = 0.28;
    const samples = frameSamples(curve, 14, (t) => lerp(r0, r1, Math.pow(t, 0.8)) * (1 + 0.3 * Math.exp(-t * 10)));
    barkGeos.push(buildSweepGeometry(samples, 10, { flatten: true, uRep: 2.0, vScale: 0.45, ridgeAmp: 0.05, seed: r * 0.7 }));

    const n = samples.length;
    const wx = new Float32Array(n), wz = new Float32Array(n), wy = new Float32Array(n), wh = new Float32Array(n);
    const cy = new Float32Array(n), cr = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      wx[i] = s.pos.x; wz[i] = s.pos.z; wy[i] = s.pos.y + s.r * TOP_K; wh[i] = s.r * WALK_HALF;
      cy[i] = s.pos.y; cr[i] = s.r;
      if (i % 2 === 0) camSpheres.push(s.pos.x, s.pos.y, s.pos.z, s.r + 0.25);
    }
    roots.push({ n, x: wx, z: wz, y: wy, hw: wh, cy, cr });
    // moss on the roots near the trunk
    for (let i = 2; i < 9; i += 2) {
      const s = samples[i];
      mossBlobData.push({ x: s.pos.x + (rnd() - 0.5) * s.r * 0.8, y: wy[i] + 0.02, z: s.pos.z + (rnd() - 0.5) * s.r * 0.8, sx: 0.4 + rnd() * 0.3, sy: 0.09, sz: 0.45 + rnd() * 0.3, ry: rnd() * 3 });
    }
  }

  /* ---------- boulders and stones (solid, walkable tops, bullet colliders) ---------- */
  {
    const specs = [];
    // a few larger mossy boulders in the mid ring
    const bigAngles = [0.7, 2.15, 3.55, 4.9, 5.75];
    for (let i = 0; i < bigAngles.length; i++) {
      const a = bigAngles[i] + (rnd() - 0.5) * 0.3;
      const rr = 9.5 + rnd() * 9.0;
      const rad = 1.05 + rnd() * 0.75;
      specs.push({ x: Math.cos(a) * rr, z: Math.sin(a) * rr, r: rad, h: rad * (0.75 + rnd() * 0.35), aspect: 0.82 + rnd() * 0.32, seed: 10 + i });
    }
    // smaller stones scattered over the floor
    for (let i = 0; i < 16; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = 6.6 + Math.pow(rnd(), 0.8) * 20;
      const rad = 0.32 + rnd() * 0.5;
      specs.push({ x: Math.cos(a) * rr, z: Math.sin(a) * rr, r: rad, h: rad * (0.7 + rnd() * 0.5), aspect: 0.8 + rnd() * 0.4, seed: 40 + i });
    }
    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      const baseY = -0.08;
      // keep clear of the trunk and of other big rocks
      if (Math.hypot(sp.x, sp.z) < 6.4) { sp.x *= 1.6; sp.z *= 1.6; }
      let ok = true;
      for (const o of rocks) {
        const dd = Math.hypot(sp.x - o.x, sp.z - o.z);
        if (dd < sp.r + o.r + 0.7) { ok = false; break; }
      }
      if (!ok) continue;
      const ry = sp.h * 0.58;
      const cy = baseY + sp.h * 0.42;
      const cosA = Math.cos(rnd() * 6.28), sinA = Math.sin(rnd() * 6.28);
      const geo = buildRockGeometry({ x: sp.x, z: sp.z, r: sp.r, ry, cy, aspect: sp.aspect, seed: sp.seed, cosA, sinA });
      rockGeos.push(geo);
      rocks.push({ x: sp.x, z: sp.z, y: baseY, r: sp.r, cy, ry });
      camSpheres.push(sp.x, cy, sp.z, sp.r * 0.95 + 0.2);
      if (sp.r > 0.7) {
        mossBlobData.push({ x: sp.x + (rnd() - 0.5) * sp.r * 0.5, y: cy + ry * 0.86, z: sp.z + (rnd() - 0.5) * sp.r * 0.5, sx: sp.r * 0.42, sy: 0.09, sz: sp.r * 0.38, ry: rnd() * 3 });
      }
    }
  }

  /* ---------- moss patches on the trunk + forest floor ---------- */
  for (let i = 0; i < 54; i++) {
    const y = 0.4 + Math.pow(rnd(), 1.25) * 29.5;
    const a = rnd() * Math.PI * 2;
    const rr = trunkSurfaceRadius(a, y) + 0.02;
    const w = 0.34 + rnd() * 0.5;
    mossBlobData.push({ x: Math.cos(a) * rr, y, z: Math.sin(a) * rr, sx: w, sy: w * (1.1 + rnd() * 0.7), sz: 0.2 + rnd() * 0.1, ry: Math.PI / 2 - a });
  }
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, rr = trunkRadiusAt(0) + 0.4 + rnd() * 9.5;
    mossBlobData.push({ x: Math.cos(a) * rr, y: 0.02, z: Math.sin(a) * rr, sx: 0.7 + rnd() * 1.1, sy: 0.09 + rnd() * 0.05, sz: 0.7 + rnd() * 1.1, ry: rnd() * 3 });
  }

  /* ---------- ground ---------- */
  {
    const g = new THREE.PlaneGeometry(170, 170, 84, 84);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const rr = Math.hypot(x, z);
      const far = smoothstep(12, 34, rr);
      const n1 = fbm((x + 200) * 0.055, (z + 200) * 0.055, 4096, 4096, 3, 55) - 0.5;
      const n2 = fbm((x + 200) * 0.02, (z + 200) * 0.02, 4096, 4096, 2, 77) - 0.5;
      const y = -0.07 + n1 * 0.14 * smoothstep(5, 16, rr) + n2 * 0.9 * far - rr * rr * 0.00018;
      p.setY(i, y);
    }
    g.computeVertexNormals();
    const groundGeo = g;
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.name = 'forest-floor';
    groundMesh.receiveShadow = true;
    root.add(groundMesh);
    var groundMeshRef = groundMesh;
  }

  /* ---------- merged meshes ---------- */
  const barkMesh = new THREE.Mesh(mergeGeometries(barkGeos, false), barkMat);
  barkMesh.name = 'tree-bark';
  barkMesh.castShadow = true;
  barkMesh.receiveShadow = true;
  root.add(barkMesh);
  for (const gg of barkGeos) gg.dispose();

  const padMesh = new THREE.Mesh(mergeGeometries(padGeos, false), barkMat);
  padMesh.name = 'tree-pads';
  padMesh.castShadow = true;
  padMesh.receiveShadow = true;
  root.add(padMesh);
  for (const gg of padGeos) gg.dispose();

  const padMossMesh = new THREE.Mesh(mergeGeometries(padMossGeos, false), mossMat);
  padMossMesh.name = 'pad-moss';
  padMossMesh.receiveShadow = true;
  root.add(padMossMesh);
  for (const gg of padMossGeos) gg.dispose();

  const rockMesh = new THREE.Mesh(mergeGeometries(rockGeos, false), rockMat);
  rockMesh.name = 'rocks';
  rockMesh.castShadow = true;
  rockMesh.receiveShadow = true;
  root.add(rockMesh);
  for (const gg of rockGeos) gg.dispose();

  let vineMesh = null;
  if (vineGeos.length) {
    vineMesh = new THREE.Mesh(mergeGeometries(vineGeos, false), vineMat);
    vineMesh.name = 'vines';
    vineMesh.castShadow = true;
    vineMesh.receiveShadow = true;
    root.add(vineMesh);
    for (const gg of vineGeos) gg.dispose();
  }

  /* ---------- moss blobs (instanced) ---------- */
  {
    const geo = new THREE.IcosahedronGeometry(1, 2);
    {
      // lumpy clump silhouette instead of a smooth ellipsoid
      const gp = geo.attributes.position;
      for (let i = 0; i < gp.count; i++) {
        const x = gp.getX(i), y = gp.getY(i), z = gp.getZ(i);
        const n = 1 + 0.24 * Math.sin(x * 7.1 + y * 3.3 + z * 5.7) + 0.16 * Math.sin(y * 9.3 - z * 4.1 + 1.7) + 0.12 * Math.sin(x * 13.0 + z * 11.0);
        gp.setXYZ(i, x * n, y * n, z * n);
      }
      geo.computeVertexNormals();
    }
    const mesh = new THREE.InstancedMesh(geo, mossMat, mossBlobData.length);
    mesh.name = 'moss-blobs';
    mesh.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < mossBlobData.length; i++) {
      const m = mossBlobData[i];
      dummy.position.set(m.x, m.y, m.z);
      dummy.rotation.set(0, m.ry, 0);
      dummy.scale.set(m.sx, m.sy, m.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    root.add(mesh);
  }

  /* ---------- crown canopy leaf cards ---------- */
  for (let c = 0; c < 52; c++) {
    const a = rnd() * Math.PI * 2;
    const rr = 1.5 + Math.pow(rnd(), 0.8) * 12.5;
    const cx = Math.cos(a) * rr, cz = Math.sin(a) * rr;
    const cy = 31.2 + rnd() * 6.2 - rr * 0.12;
    const cards = 4 + ((rnd() * 2) | 0);
    for (let k = 0; k < cards; k++) {
      leafCards.push({
        x: cx + (rnd() - 0.5) * 3.4, y: cy + (rnd() - 0.5) * 2.2, z: cz + (rnd() - 0.5) * 3.4,
        s: 3.4 + rnd() * 2.2, ry: rnd() * Math.PI * 2, rx: (rnd() - 0.5) * 1.3, rz: (rnd() - 0.5) * 1.1,
      });
    }
  }

  /* ---------- leaves instanced mesh ---------- */
  {
    const leafGeo = new THREE.PlaneGeometry(1, 1, 2, 2);
    {
      const p = leafGeo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i);
        p.setZ(i, -0.16 * (x * x * 4) + 0.10 * (y * y * 4) + 0.04 * x);
      }
      leafGeo.computeVertexNormals();
    }
    const mesh = new THREE.InstancedMesh(leafGeo, leafMat, leafCards.length);
    mesh.name = 'leaf-clusters';
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    for (let i = 0; i < leafCards.length; i++) {
      const c = leafCards[i];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(c.rx, c.ry, c.rz);
      dummy.scale.set(c.s, c.s, c.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      // slight per-card tint variation (yellow-green to deep green) for a less uniform canopy
      const j = 0.78 + rnd() * 0.34;
      tint.setRGB(j * (0.9 + rnd() * 0.2), j, j * (0.82 + rnd() * 0.22));
      mesh.setColorAt(i, tint);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    root.add(mesh);
    var leafMeshRef = mesh;
  }

  /* ---------- ferns on the forest floor (instanced) ---------- */
  {
    const fernGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
    const count = 150;
    const mesh = new THREE.InstancedMesh(fernGeo, fernMat, count);
    mesh.name = 'ferns';
    mesh.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = trunkRadiusAt(0) + 1.0 + Math.pow(rnd(), 0.7) * 32;
      const s = 0.65 + rnd() * 0.75;
      dummy.position.set(Math.cos(a) * rr, s * 0.32, Math.sin(a) * rr);
      dummy.rotation.set(-0.35 + (rnd() - 0.5) * 0.5, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.3);
      dummy.scale.set(s * 1.5, s * 1.2, s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    root.add(mesh);
  }

  /* ---------- instanced 3D grass on the forest floor ---------- */
  let grass = null;
  {
    const blocked = (x, z) => {
      const rr = Math.hypot(x, z);
      if (rr < trunkRadiusAt(0) + 0.55) return true;
      for (let i = 0; i < rocks.length; i++) {
        const rk = rocks[i];
        const dx = x - rk.x, dz = z - rk.z;
        const rad = rk.r * 0.84;
        if (dx * dx + dz * dz < rad * rad) return true;
      }
      return false;
    };
    grass = createGrass({ rnd, blocked, count: GRASS_COUNT, uTime });
    root.add(grass.mesh);
  }

  /* ---------- distant forest ring (instanced, eaten by fog) ---------- */
  {
    const trunkGeo = new THREE.CylinderGeometry(0.75, 1.5, 36, 10, 1, false);
    trunkGeo.translate(0, 18, 0);
    {
      // wrap the bark texture around the cylinder: u around (3x), v up the 36 m trunk (16x)
      const uv = trunkGeo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3, uv.getY(i) * 16);
      uv.needsUpdate = true;
    }
    const trunkMat = new THREE.MeshStandardMaterial({
      map: barkTex.map, normalMap: barkTex.normalMap, roughnessMap: barkTex.roughnessMap,
      color: new THREE.Color(0x7a7888), normalScale: new THREE.Vector2(1.2, 1.2),
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.3,
    });
    const count = 34;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    trunks.name = 'far-trunks';
    const dummy = new THREE.Object3D();
    const farCards = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd() * 0.2;
      const rr = 22 + rnd() * 19;
      const s = 0.8 + rnd() * 0.9;
      dummy.position.set(Math.cos(a) * rr, 0, Math.sin(a) * rr);
      dummy.rotation.set(0, rnd() * 6.28, (rnd() - 0.5) * 0.08);
      dummy.scale.set(s, 0.85 + rnd() * 0.5, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      for (let k = 0; k < 7; k++) {
        const fy = 9 + rnd() * 25;
        farCards.push({
          x: Math.cos(a) * rr + (rnd() - 0.5) * 8, y: fy, z: Math.sin(a) * rr + (rnd() - 0.5) * 8,
          s: 6 + rnd() * 6, ry: rnd() * 6.28, rx: (rnd() - 0.5) * 0.9, rz: (rnd() - 0.5) * 0.9,
        });
      }
    }
    trunks.instanceMatrix.needsUpdate = true;
    trunks.frustumCulled = false;
    root.add(trunks);

    const farGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
    const far = new THREE.InstancedMesh(farGeo, farLeafMat, farCards.length);
    far.name = 'far-canopy';
    for (let i = 0; i < farCards.length; i++) {
      const c = farCards[i];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(c.rx, c.ry, c.rz);
      dummy.scale.set(c.s, c.s, c.s);
      dummy.updateMatrix();
      far.setMatrixAt(i, dummy.matrix);
    }
    far.instanceMatrix.needsUpdate = true;
    far.frustumCulled = false;
    root.add(far);
  }

  /* ---------- target spawns and player start ---------- */
  const targetSpawns = [];
  const b0 = branches[0], b4 = branches[4], b7 = branches[7], b9 = branches[9], b14 = branches[14];
  targetSpawns.push(new THREE.Vector3(b0.pad.x, b0.pad.y + 2.5, b0.pad.z));
  targetSpawns.push(new THREE.Vector3(branches[2].pad.x, branches[2].pad.y + 2.3, branches[2].pad.z));
  targetSpawns.push(new THREE.Vector3(b4.pad.x, b4.pad.y + 2.4, b4.pad.z));
  targetSpawns.push(new THREE.Vector3(b7.pad.x, b7.pad.y + 2.4, b7.pad.z));
  {
    const i = 14;
    targetSpawns.push(new THREE.Vector3(branches[8].x[i], branches[8].y[i] + 2.3, branches[8].z[i]));
  }
  targetSpawns.push(new THREE.Vector3(b9.pad.x, b9.pad.y + 2.3, b9.pad.z));
  targetSpawns.push(new THREE.Vector3(Math.cos(1.9) * 3.4, CROWN_Y + 2.6, Math.sin(1.9) * 3.4));

  const startBranch = branches[0];
  const si = 11;
  const playerStart = new THREE.Vector3(startBranch.x[si], startBranch.y[si], startBranch.z[si]);
  // start on the middle of the first Tier 1 bough, facing the trunk (forward = +Z rotated by yaw)
  const playerStartYaw = Math.atan2(-startBranch.dx, -startBranch.dz);

  /* ---------- collision helpers (see collision.js) ---------- */
  const {
    groundAt, branchClosest, findBranchGrab, findTrunkMantle, resolvePlayerCollision, getCameraDistance,
  } = createCollision({ branches, roots, pads, rocks, camSpheres });

  /* ---------- anisotropy / quality / update ---------- */
  function setAnisotropy(max) {
    const a = Math.max(1, Math.min(max || 8, 16));
    const texes = [
      barkTex.map, barkTex.normalMap, barkTex.roughnessMap, barkTex.aoMap,
      mossTex.map, mossTex.normalMap, mossTex.roughnessMap,
      groundTex.map, groundTex.normalMap, groundTex.roughnessMap,
      rockTex.map, rockTex.normalMap, rockTex.roughnessMap, leafTex, singleLeafTex,
    ];
    for (const t of texes) if (t) { t.anisotropy = a; t.needsUpdate = true; }
  }

  /**
   * Optional quality hook for Agent A's settings toggle. Accepts 'low' | 'medium' | 'high',
   * a number 0..2, or an object { level | quality, shadows }.
   * It only scales grass density / grass shadow and rock shadows; nothing else changes.
   */
  function setQuality(q) {
    let level = 2;
    if (typeof q === 'string') level = q === 'low' ? 0 : q === 'medium' ? 1 : 2;
    else if (typeof q === 'number') level = clamp(q, 0, 2);
    else if (q && typeof q === 'object') {
      level = q.level !== undefined ? q.level : (q.quality !== undefined ? (typeof q.quality === 'string' ? (q.quality === 'low' ? 0 : q.quality === 'medium' ? 1 : 2) : q.quality) : 2);
      if (q.shadows != null) level = Math.min(level, q.shadows === false || q.shadows === 0 ? 0 : 2);
    }
    if (grass && grass.setQuality) grass.setQuality(level);
    if (rockMesh) rockMesh.castShadow = level >= 1;
    return level;
  }

  function update(dt, time) {
    uTime.value = time;
    // subtle whole-crown sway (leaves and pads stay analytic; this is visual only)
    leafMeshRef.rotation.z = Math.sin(time * 0.42) * 0.0045;
    leafMeshRef.rotation.x = Math.cos(time * 0.33) * 0.0035;
    leafMeshRef.position.x = Math.sin(time * 0.47) * 0.07;
  }

  /* ---------- colliderMeshes for bullets ---------- */
  // Every solid visual surface: bark (trunk + boughs + roots + twigs), ledge pads, forest floor, rocks.
  // Thin leaf cards and vines are not bullet blockers (shots pass through foliage like real leaves).
  const colliderMeshes = [barkMesh, padMesh, groundMeshRef, rockMesh];
  void vineMesh;

  const world = {
    root,
    playerStart,
    playerStartYaw,
    targetSpawns,
    colliderMeshes,
    groundY: 0,
    floorRadius: FLOOR_RADIUS,
    trunkTop: TRUNK_TOP,
    crownY: CROWN_Y,
    tiers: TIER_Y,
    branches,
    roots,
    pads,
    rocks,
    grass,
    playerRadius: 0.34,
    playerHeight: 1.55,
    stepUp: 0.55,
    materials: { barkMat, mossMat, groundMat, rockMat, vineMat, leafMat, fernMat, farLeafMat },
    textures: { barkTex, mossTex, groundTex, rockTex, leafTex, singleLeafTex },
    trunkRadiusAt,
    trunkSurfaceRadius,
    groundAt,
    branchClosest,
    findBranchGrab,
    findTrunkMantle,
    resolvePlayerCollision,
    collidePlayer: resolvePlayerCollision,
    getCameraDistance,
    setAnisotropy,
    setQuality,
    update,
  };
  return world;
}
