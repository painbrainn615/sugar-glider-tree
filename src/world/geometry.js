/**
 * Geometry builders and trunk shape for the giant tree world (owned by Agent A, world polish round).
 * Split out of tree.js so the trunk surface function is shared by geometry, collision and climbing.
 */
import * as THREE from 'three';
import { seededRandom } from '../core/textures.js';
import { clamp, smoothstep } from '../core/util.js';

export const FLOOR_RADIUS = 46;
export const TRUNK_TOP = 34.2;
export const CROWN_Y = 34.35;
export const TOP_K = 0.853;   // top surface height as a fraction of branch radius
export const WALK_HALF = 0.62; // walkable half width as a fraction of branch radius
const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

/** Trunk radius (before buttress lobes) at height y. Kept for compatibility (camera, climb helpers). */
export function trunkRadiusAt(y) {
  const t = clamp(y / TRUNK_TOP, 0, 1);
  return 1.5 + 1.9 * Math.pow(1 - t, 1.15) + 1.55 * Math.exp(-y * 0.5);
}

const KNOTS = [
  { y: 8.6, th: 0.95, s: 1.0 },
  { y: 16.4, th: 3.85, s: 0.85 },
  { y: 23.4, th: 2.25, s: 0.8 },
  { y: 28.6, th: 5.3, s: 0.75 },
];

/**
 * Exact trunk surface radius at angle theta (x = cos(theta) * r, z = sin(theta) * r) and height y.
 * Includes the 9 buttress lobes, vertical ridge relief and knot bulges, so it matches the
 * rendered trunk geometry. Used for both geometry and player collision / climbing.
 */
export function trunkSurfaceRadius(theta, y) {
  const yy = clamp(y, 0, TRUNK_TOP);
  const baseR = trunkRadiusAt(yy);
  const butt = Math.exp(-yy * 0.5);
  const ridge = 0.085 * Math.sin(theta * 9 + 0.7 * Math.sin(yy * 0.45)) + 0.05 * Math.sin(theta * 15 + yy * 0.3 + 1.7)
    + 0.03 * Math.sin(theta * 23 - yy * 0.5) + 0.02 * Math.sin(theta * 37 + yy * 0.9);
  // slow silhouette wobble so the outline is never a clean circle and the sides are not symmetric
  const wob = 0.040 * Math.sin(theta * 2 + yy * 0.17 + 1.1) + 0.026 * Math.sin(theta * 3 - yy * 0.29 + 0.6)
    + 0.016 * Math.sin(theta * 5 + yy * 0.55 + 2.3) + 0.010 * Math.sin(theta * 7 - yy * 0.9);
  let r = baseR * (1 + ridge + wob);
  // buttress lobes: uneven amplitude and phase so they do not form a perfect 9-fold pattern
  const lobePhase = 0.55 * Math.sin(yy * 0.4) + 0.12 * yy + 0.22 * Math.sin(theta * 2 + 0.4);
  const lobe = 0.5 + 0.5 * Math.cos(theta * 9 + lobePhase);
  const lobeAmp = 0.78 + 0.22 * Math.sin(theta * 2.3 + yy * 0.11 + 0.5) + 0.14 * Math.sin(theta * 4.1 - yy * 0.2);
  r += butt * 1.35 * lobe * lobeAmp;
  r += butt * 0.12 * Math.sin(theta * 2 + 0.8) * (1 + 0.3 * Math.sin(yy * 2.0));
  for (let k = 0; k < KNOTS.length; k++) {
    const kn = KNOTS[k];
    let dth = theta - kn.th;
    dth = Math.atan2(Math.sin(dth), Math.cos(dth));
    const dx = dth * baseR, dy = (yy - kn.y) / kn.s;
    const g = Math.exp(-((dx * dx) / 0.55 + (dy * dy) / 1.1));
    r += kn.s * 0.95 * g;
  }
  return r;
}

/**
 * Sweep a tapered tube along samples with a "D" profile (flattened top) for branches/roots,
 * or a round profile for twigs/vines. Side = up x tangent so triangle winding faces outward.
 * UVs: u wraps around the tube (integer repeats so the seam closes), v runs along it (the bark
 * texture grain follows v, so the grain runs along the trunk / branch).
 */
export function buildSweepGeometry(samples, radialSeg, opts = {}) {
  const { flatten = false, ridgeAmp = 0.055, uRep = 3.0, vScale = 0.5, seed = 0, tint = null } = opts;
  const count = samples.length;
  const cols = radialSeg + 1;
  const positions = new Float32Array(count * cols * 3);
  const uvs = new Float32Array(count * cols * 2);
  const colors = tint ? new Float32Array(count * cols * 3) : null;
  const indices = [];
  let pi = 0, ui = 0, ci = 0;
  for (let i = 0; i < count; i++) {
    const s = samples[i];
    for (let j = 0; j < cols; j++) {
      const phi = (j / radialSeg) * Math.PI * 2;
      const c = Math.cos(phi), sn = Math.sin(phi);
      const r = s.r * (1 + ridgeAmp * Math.sin(phi * 3 + i * 0.55 + seed) + ridgeAmp * 0.5 * Math.sin(phi * 7 - i * 0.35 + seed * 2.1)
        + ridgeAmp * 0.62 * Math.sin(phi * 2 + i * 0.27 + seed * 1.7) + ridgeAmp * 0.35 * Math.sin(phi * 5 - i * 0.61 + seed * 3.3)
        + ridgeAmp * 0.22 * Math.sin(phi * 11 + i * 0.9 + seed * 4.1));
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
      if (colors) { const tc = tint(phi, s.t, i, s); colors[ci++] = tc[0]; colors[ci++] = tc[1]; colors[ci++] = tc[2]; }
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
  if (colors) g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function frameSamples(curve, K, radiusFn) {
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

/**
 * Mossy pad: lathe profile from bottom centre, around the rim, to the domed top centre.
 * UVs: side rows use cylindrical mapping; top rows use planar mapping (no stretched smears).
 */
export function buildPadGeometry(cx, cy, cz, R, seed, thickness = 0.5, topOnly = false) {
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
  const colors = new Float32Array(rows * cols * 3);
  const indices = [];
  const tile = 1.8;
  const uSide = Math.max(1, Math.round((Math.PI * 2 * R) / tile));
  let pi = 0, ui = 0, ci = 0;
  for (let i = 0; i < rows; i++) {
    const [rf, yOff] = prof[i];
    const isTop = topOnly || i >= 5;
    for (let j = 0; j < cols; j++) {
      const a = (j / segsA) * Math.PI * 2;
      const edge = 1 + 0.10 * Math.sin(a * 3 + ph0) + 0.065 * Math.sin(a * 5 + ph1) + 0.04 * Math.sin(a * 9 + ph2) + 0.02 * Math.sin(a * 13 + ph0 * 1.7);
      const rr = rf * R * edge;
      const lx = Math.cos(a) * rr, lz = Math.sin(a) * rr;
      // irregular edge height so the ledge rim is not a clean flat disc
      const yEdge = (rf > 0.6 ? (1 - rf) * 0.0 : 0) + 0.035 * Math.sin(a * 4 + ph1) * rf * (topOnly ? 0.4 : 1.0);
      positions[pi++] = cx + lx;
      positions[pi++] = cy + yOff + yEdge;
      positions[pi++] = cz + lz;
      const cs = 0.78 + 0.14 * Math.sin(a * 4 + ph0 + rf * 3.0) + 0.08 * rf;
      colors[ci++] = cs; colors[ci++] = cs; colors[ci++] = cs * 0.96;
      if (isTop) {
        uvs[ui++] = lx / tile + 0.5;
        uvs[ui++] = lz / tile + 0.5;
      } else {
        uvs[ui++] = (j / segsA) * uSide;
        uvs[ui++] = (yOff + thickness) / tile;
      }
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
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/**
 * Trunk with buttress lobes, vertical ridge relief and knot bulges. Uses the shared surface function.
 * Vertex colours add colour variation: darker furrow crevices, a moss tint on the shaded north side
 * and near the root flare, so the scanned bark tile does not read as repeated.
 */
export function buildTrunkGeometry() {
  const rows = 112, radial = 96;
  const cols = radial + 1;
  const positions = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const colors = new Float32Array(rows * cols * 3);
  const indices = [];
  const tile = 2.2;
  const NORTH = 4.0; // shaded side (away from the dawn sun)
  let pi = 0, ui = 0, ci = 0;
  for (let i = 0; i < rows; i++) {
    const y = (i / (rows - 1)) * TRUNK_TOP;
    const baseR = trunkRadiusAt(y);
    // Integer wraps around the circumference, adjusted per row so texels stay roughly square
    // (the grain stays vertical and the seam closes at every height).
    const uRep = Math.max(5, Math.round((Math.PI * 2 * baseR) / tile));
    for (let j = 0; j < cols; j++) {
      const th = (j / radial) * Math.PI * 2;
      const r = trunkSurfaceRadius(th, y);
      positions[pi++] = Math.cos(th) * r;
      positions[pi++] = y;
      positions[pi++] = Math.sin(th) * r;
      uvs[ui++] = (j / radial) * uRep;
      uvs[ui++] = y / tile;
      // crevice darkening: furrow valleys sit below the base radius
      const rel = r / baseR - 1;
      const crev = clamp(-rel * 4.2, 0, 1);
      const align = 0.5 + 0.5 * Math.cos(th - NORTH);
      let moss = align * (0.38 + 0.62 * Math.exp(-y * 0.15)) * (0.7 + 0.3 * Math.sin(th * 6 + y * 0.8));
      moss += 0.25 * Math.exp(-y * 0.35) * (0.5 + 0.5 * Math.sin(th * 5 - y * 1.3));
      moss = clamp(moss, 0, 1) * 0.8;
      const shade = 1 - 0.3 * crev;
      colors[ci++] = shade * (1 - 0.36 * moss);
      colors[ci++] = shade * (1 - 0.16 * moss);
      colors[ci++] = shade * (1 - 0.48 * moss);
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
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Lumpy rock / boulder geometry with spherical UVs (non-indexed, merged into one mesh). */
export function buildRockGeometry(spec) {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  const s1 = spec.seed * 1.7, s2 = spec.seed * 2.9, s3 = spec.seed * 0.7;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 1 + 0.17 * Math.sin(x * 3.1 + s1) * Math.sin(y * 2.7 + s2) + 0.12 * Math.sin(z * 4.3 + y * 3.1 + s3)
      + 0.07 * Math.sin(x * 7.3 + z * 6.1 + s1) + 0.06 * Math.sin(y * 5.3 - x * 4.7 + s2)
      + 0.04 * Math.sin(x * 11.1 + y * 9.7 - z * 8.3 + s3) + 0.025 * Math.sin(z * 17.0 + x * 13.0 + s1);
    x *= n; y *= n; z *= n;
    // flatten the underside so the boulder sits in the soil
    if (y < -0.35) y = -0.35 + (y + 0.35) * 0.28;
    const px = x * spec.r, py = y * spec.ry, pz = z * spec.r * spec.aspect;
    p.setXYZ(i, spec.x + px * spec.cosA - pz * spec.sinA, spec.cy + py, spec.z + px * spec.sinA + pz * spec.cosA);
    if (uv) {
      const u = (Math.atan2(z, x) / (Math.PI * 2) + 0.5) * 2.0;
      const v = (Math.asin(clamp(y, -1, 1)) / Math.PI + 0.5) * 2.0;
      uv.setXY(i, u, v);
    }
  }
  p.needsUpdate = true;
  if (uv) uv.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/** Wind sway injected into leaf materials (cheap vertex shader, no per-frame CPU work). */
export function addWind(material, uTime, strength, key) {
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
