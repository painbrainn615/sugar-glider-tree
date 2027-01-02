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
 * Scanned textures round: all surface textures are real photo-scanned CC0 PBR sets from Poly Haven,
 * embedded as data URIs in texdata.js (no network fetch at runtime, offline single-file build works).
 * The scanned grass_medium_01 and fern_02 cutouts are rebuilt as merged clump geometry and instanced.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeSingleLeafTexture, seededRandom, fbm } from '../core/textures.js';
import { clamp, lerp, smoothstep } from '../core/util.js';
import { createGrass } from './grass.js';
import { createCollision } from './collision.js';
import {
  loadScannedTextures, collectTextures, addWorldBlend, addMacroVariation, buildFernClumpGeometry, addClumpWind,
} from './scanned.js';

import {
  FLOOR_RADIUS, TRUNK_TOP, CROWN_Y, TOP_K, WALK_HALF, trunkRadiusAt, trunkSurfaceRadius,
  buildSweepGeometry, frameSamples, buildPadGeometry, buildTrunkGeometry, buildRockGeometry, addWind,
} from './geometry.js';

export { FLOOR_RADIUS, TRUNK_TOP, CROWN_Y, TOP_K, WALK_HALF, trunkRadiusAt, trunkSurfaceRadius } from './geometry.js';

export const GRASS_COUNT = 12000;
export const GRASS_CLUMPS = 3200;
export const FERN_COUNT = 220;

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

  /* ---------- scanned CC0 textures (Poly Haven, embedded as data URIs) ---------- */
  const scanned = loadScannedTextures();
  const barkTex = scanned.pineBark;          // main trunk: knotted_pine_bark
  const boughTex = scanned.camphorBark;      // big boughs / twigs / far trunks: japanese_camphor_bark
  const rootTex = scanned.rootBark;          // roots: roots
  const groundTex = scanned.forestLeaves;    // forest floor: forest_leaves_04 (repeat 13x13)
  const altLeavesTex = scanned.leavesAlt;    // leaves_forest_ground (blended patches)
  const soilTex = scanned.soil;              // forrest_ground_01 (blended soil patches)
  const rockTex = scanned.dryRock;           // rocks: rock_boulder_dry
  const mossyRockTex = scanned.mossyRock;    // mossy_rock: moss + rock blend + moss blobs
  const groundMixTex = scanned.groundMix;    // forest_ground_04: rock/ground mix blend
  const foliageTex = scanned.foliage;        // scanned fern-frond leaf sprays (cutout)
  const fernTex = scanned.fern;              // scanned fern_02 fronds (cutout)
  const grassTex = scanned.grass;            // scanned grass_medium_01 clumps (cutout)
  const singleLeafTex = makeSingleLeafTexture(128);

  /* ---------- materials ---------- */
  // vertex colours on the bark materials carry crevice darkening + moss tint (north side, root flare)
  const barkMat = new THREE.MeshStandardMaterial({
    map: barkTex.map, normalMap: barkTex.normalMap, roughnessMap: barkTex.roughnessMap, aoMap: barkTex.aoMap, aoMapIntensity: 1.0,
    vertexColors: true, color: new THREE.Color(0xb9ad9c),
    roughness: 1.0, metalness: 0.0, normalScale: new THREE.Vector2(1.45, 1.45), envMapIntensity: 0.55,
  });
  addMacroVariation(barkMat, { scale: 0.19, amount: 0.24, moss: 0.42, key: 'bark' });
  const boughMat = new THREE.MeshStandardMaterial({
    map: boughTex.map, normalMap: boughTex.normalMap, roughnessMap: boughTex.roughnessMap, aoMap: boughTex.aoMap, aoMapIntensity: 1.0,
    vertexColors: true, color: new THREE.Color(0xb9b2a0),
    roughness: 1.0, metalness: 0.0, normalScale: new THREE.Vector2(1.3, 1.3), envMapIntensity: 0.55,
  });
  addMacroVariation(boughMat, { scale: 0.24, amount: 0.22, moss: 0.36, key: 'bough' });
  const rootMat = new THREE.MeshStandardMaterial({
    map: rootTex.map, normalMap: rootTex.normalMap, roughnessMap: rootTex.roughnessMap, aoMap: rootTex.aoMap, aoMapIntensity: 1.0,
    vertexColors: true, color: new THREE.Color(0xb4a894),
    roughness: 1.0, metalness: 0.0, normalScale: new THREE.Vector2(1.4, 1.4), envMapIntensity: 0.5,
  });
  addMacroVariation(rootMat, { scale: 0.22, amount: 0.24, moss: 0.5, key: 'root' });
  const mossMat = new THREE.MeshStandardMaterial({
    map: mossyRockTex.map, normalMap: mossyRockTex.normalMap, roughnessMap: mossyRockTex.roughnessMap, aoMap: mossyRockTex.aoMap,
    color: new THREE.Color(0x93a96c), roughness: 1.0, metalness: 0.0,
    normalScale: new THREE.Vector2(1.15, 1.15), envMapIntensity: 0.45,
  });
  addMacroVariation(mossMat, { scale: 0.5, amount: 0.2, moss: 0.18, key: 'moss' });
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex.map, normalMap: groundTex.normalMap, roughnessMap: groundTex.roughnessMap, aoMap: groundTex.aoMap, aoMapIntensity: 1.0,
    vertexColors: true, color: new THREE.Color(0xa8a596),
    roughness: 1.0, metalness: 0.0, normalScale: new THREE.Vector2(1.5, 1.5), envMapIntensity: 0.42,
  });
  // blended scanned patches: alt leaf litter + bare soil break up the 13x13 leaf-litter tiling
  addWorldBlend(groundMat, {
    mapB: altLeavesTex.map, normalB: altLeavesTex.normalMap, mapC: soilTex.map, normalC: soilTex.normalMap,
    repeats: [0.83, 0.62], mask: 0.11, mode: 0, key: 'ground',
    tintB: [0.92, 0.9, 0.84], tintC: [0.86, 0.82, 0.74],
  });
  const rockMat = new THREE.MeshStandardMaterial({
    map: rockTex.map, normalMap: rockTex.normalMap, roughnessMap: rockTex.roughnessMap, aoMap: rockTex.aoMap, aoMapIntensity: 1.0,
    color: new THREE.Color(0xa9a79f),
    roughness: 1.0, metalness: 0.0, normalScale: new THREE.Vector2(1.45, 1.45), envMapIntensity: 0.5,
  });
  // rocks: plain dry boulder + mossy_rock on the upper / noisy areas + forest_ground_04 near the soil
  addWorldBlend(rockMat, {
    mapB: mossyRockTex.map, normalB: mossyRockTex.normalMap, mapC: groundMixTex.map, normalC: groundMixTex.normalMap,
    repeats: [1.7, 1.35], mask: 0.55, mode: 1, key: 'rock',
    tintB: [0.95, 0.98, 0.9], tintC: [0.88, 0.84, 0.76],
  });
  const vineMat = new THREE.MeshStandardMaterial({
    map: mossyRockTex.map, normalMap: mossyRockTex.normalMap, roughnessMap: mossyRockTex.roughnessMap,
    color: new THREE.Color(0x7f8a56), roughness: 1.0, metalness: 0.0,
    normalScale: new THREE.Vector2(1.0, 1.0), envMapIntensity: 0.4,
  });
  addMacroVariation(vineMat, { scale: 0.6, amount: 0.22, moss: 0.25, key: 'vine' });
  const uTime = { value: 0 };
  const leafMat = new THREE.MeshStandardMaterial({
    map: foliageTex.map, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.58, metalness: 0.0,
    color: new THREE.Color(0xd9e6c2),
    emissive: new THREE.Color(0x1f3609), emissiveIntensity: 0.42, envMapIntensity: 0.55,
  });
  addWind(leafMat, uTime, 0.09, 'leaves');
  const fernMat = new THREE.MeshStandardMaterial({
    map: fernTex.map, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.68, metalness: 0.0,
    color: new THREE.Color(0xcfe0b4),
    emissive: new THREE.Color(0x16280b), emissiveIntensity: 0.3, envMapIntensity: 0.45,
  });
  addClumpWind(fernMat, uTime, 0.035, 'ferns');
  const farLeafMat = new THREE.MeshStandardMaterial({
    map: foliageTex.map, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.9, metalness: 0.0,
    color: new THREE.Color(0x6f8f80), envMapIntensity: 0.35,
  });

  /* ---------- analytic collision data ---------- */
  const branches = [];      // real branches (walkable + climbable + solid)
  const roots = [];         // root boughs (walkable + solid)
  const pads = [];          // walkable discs {x, z, y, r, th, crown}
  const rocks = [];         // boulders {x, z, y, r, cy, ry}
  const camSpheres = [];    // x,y,z,r flat list for camera collision
  const trunkGeos = [], boughGeos = [], rootGeos = [];
  const padGeos = [], padMossGeos = [], rockGeos = [], vineGeos = [];
  const mossBlobData = [];  // {x,y,z,sx,sy,sz,ry}
  const leafCards = [];     // {x,y,z,s,ry,rx,rz}

  /* ---------- trunk ---------- */
  trunkGeos.push(buildTrunkGeometry());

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
    // scanned camphor bark on the boughs; vertex tint: moss near the trunk and in patches on top
    const boughTint = (phi, t) => {
      const up = Math.max(0, Math.cos(phi));
      const moss = clamp((0.42 - t) * 1.3, 0, 1) * (0.35 + 0.65 * up) + 0.2 * Math.max(0, Math.sin(t * 15 + seed * 2.3)) * up;
      const m = clamp(moss, 0, 1) * 0.75;
      const shade = 0.86 + 0.14 * Math.sin(t * 21 + seed * 1.3 + phi * 1.5);
      return [shade * (1 - 0.3 * m), shade * (1 - 0.12 * m), shade * (1 - 0.42 * m)];
    };
    boughGeos.push(buildSweepGeometry(samples, 18, { flatten: true, uRep: 3.0, vScale: 0.5, ridgeAmp: 0.06, seed, tint: boughTint }));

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
    const cardsOnBranch = 8;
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
      leafCards.push({ x: lx, y: ly, z: lz, s: 0.66 + rnd() * 0.4, ry: rnd() * Math.PI * 2, rx: (rnd() - 0.5) * 0.9, rz: (rnd() - 0.5) * 0.7 });
    }
    for (let k = 0; k < 4; k++) {
      const a = rnd() * Math.PI * 2, rr = spec.padR * 0.4 + rnd() * (spec.padR + 0.9);
      const px = padX + Math.cos(a) * rr, pz = padZ + Math.sin(a) * rr;
      // do not block the approach along the branch (keep the inner side open)
      if ((px - padX) * dx + (pz - padZ) * dz < -0.4 && rr < spec.padR) continue;
      leafCards.push({
        x: px, y: padY + 1.0 + rnd() * 1.2, z: pz,
        s: 0.8 + rnd() * 0.45, ry: rnd() * Math.PI * 2, rx: (rnd() - 0.5) * 1.0, rz: (rnd() - 0.5) * 0.8,
      });
    }

    /* forked side twigs reaching up/out so the silhouette has fine branches, not just tubes */
    for (let tw = 0; tw < 2; tw++) {
      const ti = 8 + tw * 5 + ((rnd() * 3) | 0);
      const ts = samples[Math.min(K, ti)];
      const sideSign = (rnd() < 0.5 ? 1 : -1) * (tw === 0 ? 1 : -1);
      const outLen = 1.6 + rnd() * 1.9;
      const up = 0.75 + rnd() * 1.0;
      const ex = ts.pos.x + ts.side.x * sideSign * outLen * 0.9 + dx * outLen * 0.35 + ts.tan.x * outLen * 0.5;
      const ey = ts.pos.y + up + ts.r * 0.35;
      const ez = ts.pos.z + ts.side.z * sideSign * outLen * 0.9 + dz * outLen * 0.35 + ts.tan.z * outLen * 0.5;
      const twigCurve = new THREE.CatmullRomCurve3([
        ts.pos.clone(),
        new THREE.Vector3(lerp(ts.pos.x, ex, 0.45), lerp(ts.pos.y, ey, 0.62) + 0.18, lerp(ts.pos.z, ez, 0.45)),
        new THREE.Vector3(ex, ey, ez),
      ]);
      const twr = ts.r * 0.36 + 0.05;
      const tSamples = frameSamples(twigCurve, 6, (t) => lerp(twr, 0.06, t));
      boughGeos.push(buildSweepGeometry(tSamples, 6, {
        flatten: false, uRep: 1.0, vScale: 0.8, ridgeAmp: 0.05, seed: seed + tw * 2.3,
        tint: (phi, t) => { const s = 0.8 + 0.16 * t; return [s, s, s * 0.95]; },
      }));
      // leaf sprays around the twig tip
      for (let k = 0; k < 3; k++) {
        leafCards.push({
          x: ex + (rnd() - 0.5) * 1.9, y: ey + (rnd() - 0.3) * 1.4, z: ez + (rnd() - 0.5) * 1.9,
          s: 0.72 + rnd() * 0.5, ry: rnd() * Math.PI * 2, rx: (rnd() - 0.5) * 1.1, rz: (rnd() - 0.5) * 0.9,
        });
      }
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
      boughGeos.push(buildSweepGeometry(twSamples, 8, { flatten: false, uRep: 1.0, vScale: 0.7, ridgeAmp: 0.035, seed: b,
        tint: (phi, t) => { const s = 0.84 + 0.12 * t; return [s, s, s * 0.95]; } }));
      camSpheres.push(tx, ty - 0.05, tz, 1.0);
      mossBlobData.push({ x: tx, y: ty + 0.04, z: tz, sx: 0.55, sy: 0.09, sz: 0.5, ry: rnd() * 3 });
      // a few leaves around the side pad
      for (let k = 0; k < 3; k++) {
        leafCards.push({ x: tx + (rnd() - 0.5) * 1.4, y: ty + 0.6 + rnd() * 0.6, z: tz + (rnd() - 0.5) * 1.4, s: 0.8 + rnd() * 0.45, ry: rnd() * 6.28, rx: (rnd() - 0.5) * 0.9, rz: (rnd() - 0.5) * 0.7 });
      }

      /* hanging vines from the underside of this bough */
      const vineCount = 6;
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
    const samples = frameSamples(curve, 16, (t) => lerp(r0, r1, Math.pow(t, 0.8)) * (1 + 0.3 * Math.exp(-t * 10)) * (1 + 0.05 * Math.sin(t * 11 + r * 1.7)));
    // scanned roots bark; vertex tint: mossy near the trunk, soil-dark toward the buried tip
    const rootTint = (phi, t) => {
      const up = Math.max(0, Math.cos(phi));
      const moss = clamp((0.55 - t) * 1.4, 0, 1) * (0.4 + 0.6 * up) + 0.18 * Math.max(0, Math.sin(t * 13 + r * 2.1)) * up;
      const m = clamp(moss, 0, 1) * 0.8;
      const shade = (0.84 + 0.16 * Math.sin(t * 19 + r + phi * 2.0)) * (0.62 + 0.38 * smoothstep(1.0, 0.72, t));
      return [shade * (1 - 0.34 * m), shade * (1 - 0.15 * m), shade * (1 - 0.46 * m)];
    };
    rootGeos.push(buildSweepGeometry(samples, 12, { flatten: true, uRep: 2.0, vScale: 0.45, ridgeAmp: 0.065, seed: r * 0.7, tint: rootTint }));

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
    // (moss on roots comes from the scanned roots map + vertex tint; no flat moss blobs on top)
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

  /* ---------- moss cushions on the lower trunk + forest floor (the scanned moss_rock map adds the rest) ---------- */
  for (let i = 0; i < 22; i++) {
    const y = 0.3 + Math.pow(rnd(), 1.4) * 11.0;
    const a = rnd() * Math.PI * 2;
    const rr = trunkSurfaceRadius(a, y) - 0.03;
    const w = 0.22 + rnd() * 0.32;
    mossBlobData.push({ x: Math.cos(a) * rr, y, z: Math.sin(a) * rr, sx: w, sy: w * (0.75 + rnd() * 0.5), sz: 0.10 + rnd() * 0.06, ry: Math.PI / 2 - a });
  }
  for (let i = 0; i < 18; i++) {
    const a = rnd() * Math.PI * 2, rr = trunkRadiusAt(0) + 0.4 + rnd() * 9.5;
    mossBlobData.push({ x: Math.cos(a) * rr, y: 0.01, z: Math.sin(a) * rr, sx: 0.55 + rnd() * 0.75, sy: 0.05 + rnd() * 0.03, sz: 0.55 + rnd() * 0.75, ry: rnd() * 3 });
  }

  /* ---------- ground ---------- */
  {
    const g = new THREE.PlaneGeometry(170, 170, 84, 84);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    // vertex colours: contact darkening under the trunk and around the boulders, damp/mossy patches,
    // and warm-cool drift so the 13x13 tiled leaf litter reads as one forest floor.
    const gcol = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const rr = Math.hypot(x, z);
      const far = smoothstep(12, 34, rr);
      const n1 = fbm((x + 200) * 0.055, (z + 200) * 0.055, 4096, 4096, 3, 55) - 0.5;
      const n2 = fbm((x + 200) * 0.02, (z + 200) * 0.02, 4096, 4096, 2, 77) - 0.5;
      const y = -0.07 + n1 * 0.14 * smoothstep(5, 16, rr) + n2 * 0.9 * far - rr * rr * 0.00018;
      p.setY(i, y);
      // ambient occlusion-ish darkening near the trunk base
      let shade = 0.58 + 0.42 * smoothstep(4.4, 14.5, rr);
      // soft contact shadow ring around every boulder
      for (let k = 0; k < rocks.length; k++) {
        const rk = rocks[k];
        const d = Math.hypot(x - rk.x, z - rk.z);
        const r0 = rk.r * 0.72, r1 = rk.r * 2.3;
        if (d < r1) shade *= 0.52 + 0.48 * smoothstep(r0, r1, d);
      }
      const patch = fbm((x + 200) * 0.085, (z + 200) * 0.085, 4096, 4096, 2, 91);
      shade *= 0.88 + patch * 0.24;
      const mossy = smoothstep(0.52, 0.78, fbm((x + 200) * 0.14, (z + 200) * 0.14, 4096, 4096, 2, 151));
      gcol[i * 3] = shade * (0.95 - 0.10 * mossy);
      gcol[i * 3 + 1] = shade * (1.0 + 0.06 * mossy);
      gcol[i * 3 + 2] = shade * (0.88 - 0.16 * mossy);
    }
    g.setAttribute('color', new THREE.BufferAttribute(gcol, 3));
    g.computeVertexNormals();
    const groundGeo = g;
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.name = 'forest-floor';
    groundMesh.receiveShadow = true;
    root.add(groundMesh);
    var groundMeshRef = groundMesh;
  }

  /* ---------- merged meshes ---------- */
  // trunk, boughs and roots are separate meshes so each carries its own scanned bark set
  const barkMesh = new THREE.Mesh(mergeGeometries(trunkGeos, false), barkMat);
  barkMesh.name = 'tree-trunk';
  barkMesh.castShadow = true;
  barkMesh.receiveShadow = true;
  root.add(barkMesh);
  for (const gg of trunkGeos) gg.dispose();

  const boughMesh = new THREE.Mesh(mergeGeometries(boughGeos, false), boughMat);
  boughMesh.name = 'tree-boughs';
  boughMesh.castShadow = true;
  boughMesh.receiveShadow = true;
  root.add(boughMesh);
  for (const gg of boughGeos) gg.dispose();

  const rootMesh = new THREE.Mesh(mergeGeometries(rootGeos, false), rootMat);
  rootMesh.name = 'tree-roots';
  rootMesh.castShadow = true;
  rootMesh.receiveShadow = true;
  root.add(rootMesh);
  for (const gg of rootGeos) gg.dispose();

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
    const geo = new THREE.IcosahedronGeometry(1, 1);
    {
      // lumpy clump silhouette instead of a smooth ellipsoid
      const gp = geo.attributes.position;
      for (let i = 0; i < gp.count; i++) {
        const x = gp.getX(i), y = gp.getY(i), z = gp.getZ(i);
        const n = 1 + 0.11 * Math.sin(x * 7.1 + y * 3.3 + z * 5.7) + 0.08 * Math.sin(y * 9.3 - z * 4.1 + 1.7) + 0.05 * Math.sin(x * 13.0 + z * 11.0);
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
  for (let c = 0; c < 72; c++) {
    const a = rnd() * Math.PI * 2;
    const rr = 1.2 + Math.pow(rnd(), 0.8) * 13.5;
    const cx = Math.cos(a) * rr, cz = Math.sin(a) * rr;
    const cy = 30.6 + rnd() * 7.4 - rr * 0.13;
    const cards = 5 + ((rnd() * 3) | 0);
    for (let k = 0; k < cards; k++) {
      leafCards.push({
        x: cx + (rnd() - 0.5) * 3.4, y: cy + (rnd() - 0.5) * 2.2, z: cz + (rnd() - 0.5) * 3.4,
        s: 2.4 + rnd() * 1.7, ry: rnd() * Math.PI * 2, rx: (rnd() - 0.5) * 1.3, rz: (rnd() - 0.5) * 1.1,
      });
    }
  }

  /* ---------- leaves instanced mesh (scanned foliage sprays, cutout) ---------- */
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

  /* ---------- ferns (scanned fern_02 fronds, merged clump, instanced) near roots and rocks ---------- */
  {
    const fernGeo = buildFernClumpGeometry();
    const count = FERN_COUNT;
    const mesh = new THREE.InstancedMesh(fernGeo, fernMat, count);
    mesh.name = 'ferns';
    mesh.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    let placed = 0, guard = 0;
    while (placed < count && guard < count * 8) {
      guard++;
      let x, z;
      if (rnd() < 0.6) {
        // beside a root: pick a point on a root centreline and step sideways off it
        const rt = roots[(rnd() * roots.length) | 0];
        const i = 3 + ((rnd() * (rt.n - 5)) | 0);
        const i2 = Math.min(rt.n - 1, i + 1);
        const tx = rt.x[i2] - rt.x[i], tz = rt.z[i2] - rt.z[i];
        const tl = Math.hypot(tx, tz) || 1;
        const sign = rnd() < 0.5 ? -1 : 1;
        const off = rt.cr[i] + 0.35 + rnd() * 1.6;
        x = rt.x[i] + (-tz / tl) * off * sign;
        z = rt.z[i] + (tx / tl) * off * sign;
      } else {
        // around a rock
        const rk = rocks[(rnd() * rocks.length) | 0];
        const a = rnd() * Math.PI * 2;
        const rr = rk.r * (1.08 + rnd() * 0.7);
        x = rk.x + Math.cos(a) * rr;
        z = rk.z + Math.sin(a) * rr;
      }
      if (Math.hypot(x, z) < trunkRadiusAt(0) + 0.6) continue;
      let inside = false;
      for (let k = 0; k < rocks.length; k++) {
        const rk = rocks[k];
        const dx = x - rk.x, dz = z - rk.z;
        if (dx * dx + dz * dz < rk.r * rk.r * 0.9) { inside = true; break; }
      }
      if (inside) continue;
      const s = 0.85 + rnd() * 0.85;
      dummy.position.set(x, -0.03, z);
      dummy.rotation.set(0, rnd() * Math.PI * 2, 0);
      dummy.scale.set(s, s * (0.85 + rnd() * 0.35), s);
      dummy.updateMatrix();
      mesh.setMatrixAt(placed, dummy.matrix);
      const j = 0.78 + rnd() * 0.34;
      tint.setRGB(j * (0.9 + rnd() * 0.16), j, j * (0.84 + rnd() * 0.18));
      mesh.setColorAt(placed, tint);
      placed++;
    }
    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    root.add(mesh);
    var fernMeshRef = mesh;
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
    grass = createGrass({
      rnd, blocked, count: GRASS_COUNT, clumpCount: GRASS_CLUMPS, uTime, grassMap: grassTex.map,
    });
    root.add(grass.mesh);
    root.add(grass.bladeMesh);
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
      map: boughTex.map, normalMap: boughTex.normalMap, roughnessMap: boughTex.roughnessMap,
      color: new THREE.Color(0x6f7182), normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 1.0, metalness: 0.0, envMapIntensity: 0.3,
    });
    const count = 46;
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
      for (let k = 0; k < 9; k++) {
        const fy = 8 + rnd() * 27;
        farCards.push({
          x: Math.cos(a) * rr + (rnd() - 0.5) * 9, y: fy, z: Math.sin(a) * rr + (rnd() - 0.5) * 9,
          s: 6.5 + rnd() * 7.5, ry: rnd() * 6.28, rx: (rnd() - 0.5) * 0.9, rz: (rnd() - 0.5) * 0.9,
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
  const allTextures = collectTextures(scanned);
  allTextures.push(singleLeafTex);
  function setAnisotropy(max) {
    const a = Math.max(1, Math.min(max || 8, 16));
    for (const t of allTextures) if (t) { t.anisotropy = a; t.needsUpdate = true; }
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
    if (fernMeshRef) fernMeshRef.visible = level >= 0;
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
  const colliderMeshes = [barkMesh, boughMesh, rootMesh, padMesh, groundMeshRef, rockMesh];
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
    meshes: { barkMesh, boughMesh, rootMesh, padMesh, padMossMesh, rockMesh, leafMesh: leafMeshRef, fernMesh: fernMeshRef },
    materials: { barkMat, boughMat, rootMat, mossMat, groundMat, rockMat, vineMat, leafMat, fernMat, farLeafMat },
    textures: {
      barkTex, boughTex, rootTex, mossTex: mossyRockTex, groundTex, altLeavesTex, soilTex,
      rockTex, mossyRockTex, groundMixTex, leafTex: foliageTex.map, fernTex: fernTex.map,
      grassTex: grassTex.map, singleLeafTex,
    },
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
