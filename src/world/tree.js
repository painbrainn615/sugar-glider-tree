/**
 * The giant tree world (owned by Agent A).
 *
 * createWorld(scene) builds one huge stylized tree as the entire play space:
 *  - trunk with buttress roots, ridge relief, knots and moss
 *  - 5 tiers of spreading walkable boughs (15 branches) plus crown pad
 *  - twig side pads, mossy tip pads, dense instanced leaf clusters, background forest
 *  - analytic collision helpers for the player controller and camera
 *  - colliderMeshes for bullet raycasts
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  makeBarkTextures, makeMossTextures, makeGroundTextures,
  makeLeafClusterTexture, makeSingleLeafTexture, seededRandom, fbm,
} from '../core/textures.js';
import { clamp, lerp, smoothstep } from '../core/util.js';

export const FLOOR_RADIUS = 46;
export const TRUNK_TOP = 34.2;
export const CROWN_Y = 34.35;
export const TOP_K = 0.853;   // top surface height as a fraction of branch radius
export const WALK_HALF = 0.62; // walkable half width as a fraction of branch radius

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

/** Trunk radius (before buttress lobes) at height y. */
export function trunkRadiusAt(y) {
  const t = clamp(y / TRUNK_TOP, 0, 1);
  return 1.5 + 1.9 * Math.pow(1 - t, 1.15) + 1.55 * Math.exp(-y * 0.5);
}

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
const KNOTS = [
  { y: 8.6, th: 0.95, s: 1.0 },
  { y: 16.4, th: 3.85, s: 0.85 },
  { y: 23.4, th: 2.25, s: 0.8 },
  { y: 28.6, th: 5.3, s: 0.75 },
];

/* ------------------------------------------------------------- geometry */

/**
 * Sweep a tapered tube along samples with a "D" profile (flattened top) for branches/roots,
 * or a round profile for twigs. Side = up x tangent so triangle winding faces outward.
 */
function buildSweepGeometry(samples, radialSeg, opts = {}) {
  const { flatten = false, ridgeAmp = 0.055, uRep = 2.0, vScale = 0.42, seed = 0 } = opts;
  const count = samples.length;
  const cols = radialSeg + 1;
  const positions = new Float32Array(count * cols * 3);
  const uvs = new Float32Array(count * cols * 2);
  const indices = [];
  let pi = 0, ui = 0;
  for (let i = 0; i < count; i++) {
    const s = samples[i];
    for (let j = 0; j < cols; j++) {
      const phi = (j / radialSeg) * Math.PI * 2;
      const c = Math.cos(phi), sn = Math.sin(phi);
      const r = s.r * (1 + ridgeAmp * Math.sin(phi * 3 + i * 0.55 + seed) + ridgeAmp * 0.5 * Math.sin(phi * 7 - i * 0.35 + seed * 2.1));
      let yOff = c * r, wOff = sn * r;
      if (flatten) {
        const top = s.r * TOP_K;
        if (yOff > top) {
          yOff = top + (yOff - top) * 0.08;
          wOff *= 1 + 0.1 * smoothstep(0.35, 0.9, c);
        }
      }
      positions[pi++] = s.pos.x + s.side.x * wOff + s.up.x * yOff;
      positions[pi++] = s.pos.y + s.side.y * wOff + s.up.y * yOff;
      positions[pi++] = s.pos.z + s.side.z * wOff + s.up.z * yOff;
      uvs[ui++] = (j / radialSeg) * uRep;
      uvs[ui++] = s.dist * vScale;
    }
  }
  for (let i = 0; i < count - 1; i++) {
    for (let j = 0; j < radialSeg; j++) {
      const a = i * cols + j, b = (i + 1) * cols + j, c = a + 1, d = b + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function frameSamples(curve, K, radiusFn) {
  const samples = [];
  let acc = 0, prev = null;
  for (let i = 0; i <= K; i++) {
    const t = i / K;
    const pos = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).normalize();
    const side = new THREE.Vector3().crossVectors(UP, tan).normalize();
    const up = new THREE.Vector3().crossVectors(tan, side).normalize();
    if (prev) acc += pos.distanceTo(prev);
    prev = pos;
    samples.push({ pos, tan, side, up, dist: acc, r: radiusFn(t), t });
  }
  return samples;
}

/** Mossy pad: lathe profile from bottom centre, around the rim, to the domed top centre. */
function buildPadGeometry(cx, cy, cz, R, seed, thickness = 0.5, topOnly = false) {
  const segsA = 30;
  const rnd = seededRandom(seed);
  const ph0 = rnd() * 6.28, ph1 = rnd() * 6.28, ph2 = rnd() * 6.28;
  let prof = [
    [0.0, -thickness], [0.45, -thickness * 0.94], [0.82, -thickness * 0.72], [0.965, -thickness * 0.38],
    [1.0, -0.06], [0.985, 0.0], [0.9, 0.02], [0.72, 0.045], [0.45, 0.065], [0.2, 0.075], [0.0, 0.08],
  ];
  if (topOnly) prof = prof.slice(6).map(([rf, y]) => [rf * 0.985, y + 0.012]);
  const cols = segsA + 1, rows = prof.length;
  const positions = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const indices = [];
  let pi = 0, ui = 0;
  for (let i = 0; i < rows; i++) {
    const [rf, yOff] = prof[i];
    for (let j = 0; j < cols; j++) {
      const a = (j / segsA) * Math.PI * 2;
      const edge = 1 + 0.07 * Math.sin(a * 3 + ph0) + 0.05 * Math.sin(a * 5 + ph1) + 0.03 * Math.sin(a * 9 + ph2);
      const rr = rf * R * edge;
      positions[pi++] = cx + Math.cos(a) * rr;
      positions[pi++] = cy + yOff;
      positions[pi++] = cz + Math.sin(a) * rr;
      uvs[ui++] = (j / segsA) * 3.0;
      uvs[ui++] = i * 0.18;
    }
  }
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < segsA; j++) {
      const a = i * cols + j, b = (i + 1) * cols + j, c = a + 1, d = b + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Trunk with buttress lobes, vertical ridge relief and knot bulges. */
function buildTrunkGeometry() {
  const rows = 96, radial = 72;
  const cols = radial + 1;
  const positions = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const indices = [];
  let pi = 0, ui = 0;
  for (let i = 0; i < rows; i++) {
    const y = (i / (rows - 1)) * TRUNK_TOP;
    const baseR = trunkRadiusAt(y);
    const butt = Math.exp(-y * 0.5);
    for (let j = 0; j < cols; j++) {
      const a = (j / radial) * Math.PI * 2;
      const th = a;
      const ridge = 0.085 * Math.sin(th * 9 + 0.7 * Math.sin(y * 0.45)) + 0.05 * Math.sin(th * 15 + y * 0.3 + 1.7)
        + 0.03 * Math.sin(th * 23 - y * 0.5) + 0.02 * Math.sin(th * 37 + y * 0.9);
      let r = baseR * (1 + ridge);
      r += butt * 1.35 * (0.5 + 0.5 * Math.cos(th * 9 + 0.55 * Math.sin(y * 0.4) + 0.12 * y));
      for (let k = 0; k < KNOTS.length; k++) {
        const kn = KNOTS[k];
        let dth = th - kn.th;
        dth = Math.atan2(Math.sin(dth), Math.cos(dth));
        const dx = dth * baseR, dy = (y - kn.y) / kn.s;
        const g = Math.exp(-((dx * dx) / 0.55 + (dy * dy) / 1.1));
        r += kn.s * 0.95 * g;
      }
      positions[pi++] = Math.cos(th) * r;
      positions[pi++] = y;
      positions[pi++] = Math.sin(th) * r;
      uvs[ui++] = (j / radial) * 9.0;
      uvs[ui++] = y / 4.2;
    }
  }
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * cols + j, b = (i + 1) * cols + j, c = a + 1, d = b + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Wind sway injected into leaf materials (cheap vertex shader, no per-frame CPU work). */
function addWind(material, uTime, strength, key) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float windPhase = instanceMatrix[3][0] * 0.37 + instanceMatrix[3][2] * 0.29 + instanceMatrix[3][1] * 0.21;
        #else
          float windPhase = 0.0;
        #endif
        float windK = clamp(transformed.y + 0.55, 0.0, 2.0);
        transformed.x += (sin(uTime * 1.25 + windPhase) * ${strength.toFixed(3)} + sin(uTime * 3.1 + windPhase * 1.7) * ${(strength * 0.35).toFixed(3)}) * windK;
        transformed.z += cos(uTime * 1.05 + windPhase * 1.3) * ${(strength * 0.6).toFixed(3)} * windK;
        transformed.y += sin(uTime * 1.9 + windPhase * 2.1) * ${(strength * 0.3).toFixed(3)} * windK;
      `);
  };
  material.customProgramCacheKey = () => 'glider-wind-' + key;
}

/* ----------------------------------------------------------------- world */

export function createWorld(scene) {
  const rnd = seededRandom(20270101);
  const root = new THREE.Group();
  root.name = 'tree-world';
  scene.add(root);

  /* ---------- materials ---------- */
  const barkTex = makeBarkTextures(1024);
  const mossTex = makeMossTextures(256);
  const groundTex = makeGroundTextures(512);
  groundTex.map.repeat.set(13, 13);
  groundTex.normalMap.repeat.set(13, 13);
  groundTex.roughnessMap.repeat.set(13, 13);
  const leafTex = makeLeafClusterTexture(512);
  const singleLeafTex = makeSingleLeafTexture(128);

  const barkMat = new THREE.MeshStandardMaterial({
    map: barkTex.map, normalMap: barkTex.normalMap, roughnessMap: barkTex.roughnessMap,
    roughness: 1.0, metalness: 0.0, normalScale: new THREE.Vector2(1.5, 1.5), envMapIntensity: 0.7,
  });
  const mossMat = new THREE.MeshStandardMaterial({
    map: mossTex.map, normalMap: mossTex.normalMap, roughness: 0.95, metalness: 0.0,
    normalScale: new THREE.Vector2(1.25, 1.25), envMapIntensity: 0.55,
  });
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex.map, normalMap: groundTex.normalMap, roughnessMap: groundTex.roughnessMap,
    roughness: 1.0, metalness: 0.0, normalScale: new THREE.Vector2(1.2, 1.2), envMapIntensity: 0.5,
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
  const branches = [];      // real branches (walkable + climbable)
  const roots = [];         // root boughs (walkable only)
  const pads = [];          // walkable discs {x, z, y, r, crown}
  const camSpheres = [];    // x,y,z,r flat list for camera collision
  const barkGeos = [], padGeos = [], padMossGeos = [];
  const mossBlobData = [];  // {x,y,z,sx,sy,sz,ry}
  const leafCards = [];     // {x,y,z,s,ry,rx,rz}

  /* ---------- trunk ---------- */
  barkGeos.push(buildTrunkGeometry());

  /* ---------- pads geometry for crown ---------- */
  pads.push({ x: 0, z: 0, y: CROWN_Y, r: 2.05, crown: true });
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
    barkGeos.push(buildSweepGeometry(samples, 14, { flatten: true, uRep: 2.0, vScale: 0.42, ridgeAmp: 0.055, seed }));

    const n = K + 1;
    const wx = new Float32Array(n), wz = new Float32Array(n), wy = new Float32Array(n), wh = new Float32Array(n);
    const wr = new Float32Array(n);
    let mantle = null;
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      wx[i] = s.pos.x; wz[i] = s.pos.z;
      wy[i] = s.pos.y + s.r * TOP_K;
      wh[i] = s.r * WALK_HALF;
      wr[i] = s.r;
      if (!mantle && Math.hypot(s.pos.x, s.pos.z) >= rStart + 1.75) mantle = { x: s.pos.x, y: wy[i], z: s.pos.z };
      if (i % 2 === 0) camSpheres.push(s.pos.x, s.pos.y, s.pos.z, s.r * 1.1 + 0.25);
    }
    const tipS = samples[K];
    const padX = tipS.pos.x + dx * 0.12, padZ = tipS.pos.z + dz * 0.12;
    const padY = tipS.pos.y + tipS.r * TOP_K + 0.03;
    pads.push({ x: padX, z: padZ, y: padY, r: spec.padR, crown: false });
    padGeos.push(buildPadGeometry(padX, padY, padZ, spec.padR, 500 + b, 0.46, false));
    padMossGeos.push(buildPadGeometry(padX, padY, padZ, spec.padR, 500 + b, 0.46, true));
    camSpheres.push(padX, padY - 0.05, padZ, spec.padR * 0.95);

    branches.push({
      tier: spec.tier, angle: th, baseY: by, rStart, dx, dz,
      n, x: wx, z: wz, y: wy, hw: wh, r: wr,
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
      pads.push({ x: tx, z: tz, y: ty, r: 1.1, crown: false });
      padGeos.push(buildPadGeometry(tx, ty, tz, 1.1, 800 + b, 0.38, false));
      padMossGeos.push(buildPadGeometry(tx, ty, tz, 1.1, 800 + b, 0.38, true));
      const twigCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(wx[i], wy[i] - 0.25, wz[i]),
        new THREE.Vector3(wx[i] + ox * 0.7, wy[i] + 0.02, wz[i] + oz * 0.7),
        new THREE.Vector3(tx, ty - 0.22, tz),
      ]);
      const twSamples = frameSamples(twigCurve, 8, (t) => lerp(0.24, 0.13, t));
      barkGeos.push(buildSweepGeometry(twSamples, 8, { flatten: false, uRep: 1.0, vScale: 0.6, ridgeAmp: 0.03, seed: b }));
      camSpheres.push(tx, ty - 0.05, tz, 1.0);
      mossBlobData.push({ x: tx, y: ty + 0.04, z: tz, sx: 0.55, sy: 0.09, sz: 0.5, ry: rnd() * 3 });
      // a few leaves around the side pad
      for (let k = 0; k < 2; k++) {
        leafCards.push({ x: tx + (rnd() - 0.5) * 1.4, y: ty + 0.6 + rnd() * 0.6, z: tz + (rnd() - 0.5) * 1.4, s: 1.5 + rnd() * 0.7, ry: rnd() * 6.28, rx: (rnd() - 0.5) * 0.9, rz: (rnd() - 0.5) * 0.7 });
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
    barkGeos.push(buildSweepGeometry(samples, 10, { flatten: true, uRep: 1.4, vScale: 0.4, ridgeAmp: 0.05, seed: r * 0.7 }));

    const n = samples.length;
    const wx = new Float32Array(n), wz = new Float32Array(n), wy = new Float32Array(n), wh = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      wx[i] = s.pos.x; wz[i] = s.pos.z; wy[i] = s.pos.y + s.r * TOP_K; wh[i] = s.r * WALK_HALF;
      if (i % 2 === 0) camSpheres.push(s.pos.x, s.pos.y, s.pos.z, s.r + 0.25);
    }
    roots.push({ n, x: wx, z: wz, y: wy, hw: wh });
    // moss on the roots near the trunk
    for (let i = 2; i < 9; i += 2) {
      const s = samples[i];
      mossBlobData.push({ x: s.pos.x + (rnd() - 0.5) * s.r * 0.8, y: wy[i] + 0.02, z: s.pos.z + (rnd() - 0.5) * s.r * 0.8, sx: 0.4 + rnd() * 0.3, sy: 0.09, sz: 0.45 + rnd() * 0.3, ry: rnd() * 3 });
    }
  }

  /* ---------- moss patches on the trunk + forest floor ---------- */
  for (let i = 0; i < 54; i++) {
    const y = 0.4 + Math.pow(rnd(), 1.25) * 29.5;
    const a = rnd() * Math.PI * 2;
    const rr = trunkRadiusAt(y) + 0.03;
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
    for (let i = 0; i < leafCards.length; i++) {
      const c = leafCards[i];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(c.rx, c.ry, c.rz);
      dummy.scale.set(c.s, c.s, c.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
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

  /* ---------- distant forest ring (instanced, eaten by fog) ---------- */
  {
    const trunkGeo = new THREE.CylinderGeometry(0.75, 1.5, 36, 8, 1, false);
    trunkGeo.translate(0, 18, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3b3a44, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.3 });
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

  /* ---------- collision helpers ---------- */
  const scratch = { x: 0, z: 0, y: 0, hw: 0, i: 0, t: 0 };

  function polylineQuery(wb, x, z, out) {
    let bestD2 = Infinity, bestY = 0, bestHw = 0, bestI = 0, bestT = 0;
    const n = wb.n, X = wb.x, Z = wb.z, Y = wb.y, HW = wb.hw;
    for (let i = 0; i < n - 1; i++) {
      const ax = X[i], az = Z[i], bx = X[i + 1], bz = Z[i + 1];
      const ex = bx - ax, ez = bz - az;
      const l2 = ex * ex + ez * ez || 1e-6;
      let t = ((x - ax) * ex + (z - az) * ez) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = ax + ex * t, pz = az + ez * t;
      const dx = x - px, dz = z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2; bestI = i; bestT = t;
        bestY = Y[i] + (Y[i + 1] - Y[i]) * t;
        bestHw = HW[i] + (HW[i + 1] - HW[i]) * t;
        out.x = px; out.z = pz;
      }
    }
    out.d2 = bestD2; out.y = bestY; out.hw = bestHw; out.i = bestI; out.t = bestT;
    return out;
  }

  /**
   * Highest walkable surface at (x, z) whose top is <= fromY.
   * Writes { y, kind: 'ground'|'branch'|'root'|'pad', index } into out. y = -Infinity when nothing.
   */
  function groundAt(x, z, fromY, out) {
    let best = -Infinity, kind = 'none', index = -1;
    for (let b = 0; b < branches.length; b++) {
      const wb = branches[b];
      polylineQuery(wb, x, z, scratch);
      if (scratch.d2 <= scratch.hw * scratch.hw && scratch.y <= fromY && scratch.y > best) {
        best = scratch.y; kind = 'branch'; index = b;
      }
    }
    for (let r = 0; r < roots.length; r++) {
      const wb = roots[r];
      polylineQuery(wb, x, z, scratch);
      if (scratch.d2 <= scratch.hw * scratch.hw && scratch.y <= fromY && scratch.y > best) {
        best = scratch.y; kind = 'root'; index = r;
      }
    }
    for (let p = 0; p < pads.length; p++) {
      const pd = pads[p];
      const dx = x - pd.x, dz = z - pd.z;
      if (dx * dx + dz * dz <= pd.r * pd.r && pd.y <= fromY && pd.y > best) {
        best = pd.y; kind = 'pad'; index = p;
      }
    }
    if (x * x + z * z <= FLOOR_RADIUS * FLOOR_RADIUS && 0 <= fromY && 0 > best) {
      best = 0; kind = 'ground'; index = 0;
    }
    out.y = best; out.kind = kind; out.index = index;
    return out;
  }

  /** Closest point on branch b's centreline in the XZ plane. out: {x,z,y,hw,i,t,d2} */
  function branchClosest(b, x, z, out) {
    return polylineQuery(branches[b], x, z, out);
  }

  /**
   * Find a branch ledge that the player can grab while airborne. Player feet at (x, y, z).
   * out: { ok, branch, i, cx, cz, topY, hw, nx, nz, dirx, dirz }
   */
  function findBranchGrab(x, y, z, out) {
    let bestScore = Infinity;
    out.ok = false;
    const handY = y + 1.1;
    for (let b = 0; b < branches.length; b++) {
      const wb = branches[b];
      polylineQuery(wb, x, z, scratch);
      const topY = scratch.y;
      const reach = scratch.hw + 0.85;
      if (scratch.d2 > reach * reach) continue;
      if (topY < handY - 2.4 || topY > y + 1.6) continue;
      const score = Math.abs(topY - (y + 0.55)) + Math.sqrt(scratch.d2) * 0.5;
      if (score < bestScore) {
        bestScore = score;
        let nx = x - scratch.x, nz = z - scratch.z;
        const nl = Math.hypot(nx, nz);
        if (nl < 1e-3) { nx = wb.dx; nz = wb.dz; } else { nx /= nl; nz /= nl; }
        // tangent direction pointing outward along the branch
        const i = Math.min(wb.n - 2, scratch.i);
        let tx = wb.x[i + 1] - wb.x[i], tz = wb.z[i + 1] - wb.z[i];
        const tl = Math.hypot(tx, tz) || 1;
        out.ok = true; out.branch = b; out.i = scratch.i;
        out.cx = scratch.x; out.cz = scratch.z; out.topY = topY; out.hw = scratch.hw;
        out.nx = nx; out.nz = nz; out.dirx = tx / tl; out.dirz = tz / tl;
      }
    }
    return out.ok;
  }

  /**
   * Mantle target on the trunk when climbing up past a branch root.
   * out: { ok, x, y, z, yaw }
   */
  function findTrunkMantle(angle, y, out) {
    out.ok = false;
    // crown pad
    if (y >= CROWN_Y - 1.05) {
      out.ok = true; out.x = Math.sin(angle) * 1.15; out.y = CROWN_Y; out.z = Math.cos(angle) * 1.15; out.yaw = angle + Math.PI;
      return out;
    }
    let bestD = 0.34;
    for (let b = 0; b < branches.length; b++) {
      const br = branches[b];
      if (Math.abs(br.baseY - y) > 1.15) continue;
      // climb angle is atan2(x, z); branch angles are measured from +X
      const ca = Math.PI / 2 - br.angle;
      let da = Math.atan2(Math.sin(angle - ca), Math.cos(angle - ca));
      da = Math.abs(da);
      if (da < bestD) {
        bestD = da;
        out.ok = true; out.x = br.mantle.x; out.y = br.mantle.y; out.z = br.mantle.z;
        out.yaw = Math.atan2(br.dx, br.dz); // face outward along the branch
      }
    }
    return out.ok;
  }

  /**
   * Distance the camera can move from (ox,oy,oz) along (dx,dy,dz) before hitting
   * the trunk, a branch, a root or the ground. Cheap sphere-march over sampled nodes.
   */
  function getCameraDistance(ox, oy, oz, dx, dy, dz, maxDist) {
    const step = 0.28;
    let hit = maxDist;
    for (let d = 0.5; d <= maxDist; d += step) {
      const px = ox + dx * d, py = oy + dy * d, pz = oz + dz * d;
      let blocked = false;
      if (py < 0.3) blocked = true;
      if (!blocked && py < TRUNK_TOP + 0.5) {
        const tr = trunkRadiusAt(py < 0 ? 0 : py) + 0.45;
        if (px * px + pz * pz < tr * tr) blocked = true;
      }
      if (!blocked) {
        for (let i = 0; i < camSpheres.length; i += 4) {
          const ax = px - camSpheres[i], ay = py - camSpheres[i + 1], az = pz - camSpheres[i + 2];
          const rr = camSpheres[i + 3];
          if (ax * ax + ay * ay + az * az < rr * rr) { blocked = true; break; }
        }
      }
      if (blocked) { hit = d - step; break; }
    }
    return Math.max(0.55, hit);
  }

  /* ---------- anisotropy / update ---------- */
  function setAnisotropy(max) {
    const a = Math.max(1, Math.min(max || 8, 16));
    const texes = [barkTex.map, barkTex.normalMap, barkTex.roughnessMap, mossTex.map, mossTex.normalMap,
      groundTex.map, groundTex.normalMap, groundTex.roughnessMap, leafTex, singleLeafTex];
    for (const t of texes) if (t) { t.anisotropy = a; t.needsUpdate = true; }
  }

  function update(dt, time) {
    uTime.value = time;
    // subtle whole-crown sway (leaves and pads stay analytic; this is visual only)
    leafMeshRef.rotation.z = Math.sin(time * 0.42) * 0.0045;
    leafMeshRef.rotation.x = Math.cos(time * 0.33) * 0.0035;
    leafMeshRef.position.x = Math.sin(time * 0.47) * 0.07;
  }

  /* ---------- colliderMeshes for bullets ---------- */
  const colliderMeshes = [barkMesh, padMesh, groundMeshRef];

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
    materials: { barkMat, mossMat, groundMat, leafMat, fernMat, farLeafMat },
    textures: { barkTex, mossTex, groundTex, leafTex, singleLeafTex },
    trunkRadiusAt,
    groundAt,
    branchClosest,
    findBranchGrab,
    findTrunkMantle,
    getCameraDistance,
    setAnisotropy,
    update,
  };
  return world;
}
