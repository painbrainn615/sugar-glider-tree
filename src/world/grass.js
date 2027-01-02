/**
 * Instanced forest-floor grass (owned by Agent A, scanned textures round).
 *
 * Two layers, two draw calls, both InstancedMesh with vertex-shader wind (no per-frame CPU work):
 *  1. clumpMesh: scanned Poly Haven grass_medium_01 clump rebuilt as one merged clump of 4 crossed,
 *     bent cutout cards (32 tris/clump) with alpha cutout, per-vertex dark-base gradient and
 *     per-instance colour variation. Dense around the clearing and roots, thins out with distance.
 *  2. bladeMesh: the cheap code-blade 3D grass from round 2 (6 tris/blade), kept as a distant /
 *     in-between density layer.
 * Shadows: both cast shadow at high quality (alpha cutout shadows work in three's depth material).
 */
import * as THREE from 'three';
import { buildGrassClumpGeometry, addClumpWind } from './scanned.js';

const BLADE_W = 0.026;

/* ------------------------------------------------------------ code blades */

/** One blade: 7 vertices, 6 triangles, height 1 (scaled per instance). */
function buildBladeGeometry() {
  const rows = [0, 0.55];
  const pos = [];
  const uv = [];
  const col = [];
  const idx = [];
  // colour gradient: dark at the base, bright at the tip; centre ridge is a little brighter
  const shade = (t, centre) => {
    const k = 0.34 + 0.66 * Math.pow(t, 0.8);
    const c = centre ? 1.08 : 0.88;
    return [Math.min(1, 0.72 * k * c), Math.min(1, 0.86 * k * c), Math.min(1, 0.56 * k * c)];
  };
  for (let r = 0; r < rows.length; r++) {
    const t = rows[r];
    const w = BLADE_W * (1 - t * 0.72);
    const z = t * t * 0.10;
    // left, centre ridge (pushed back for a V cross-section), right
    pos.push(-w, t, z + 0.0, 0, t, z - w * 0.55, w, t, z + 0.0);
    uv.push(0, t, 0.5, t, 1, t);
    const cl = shade(t, false), cc = shade(t, true);
    col.push(...cl, ...cc, ...cl);
  }
  // tip
  pos.push(0, 1, 0.10);
  uv.push(0.5, 1);
  const ct = shade(1, true);
  col.push(...ct);
  // row 0: 0,1,2  row 1: 3,4,5  tip: 6
  idx.push(0, 3, 4, 0, 4, 1, 1, 4, 5, 1, 5, 2, 3, 4, 6, 4, 5, 6);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function addBladeWind(material, uTime, strength) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float gW = uv.y * uv.y;
        #ifdef USE_INSTANCING
          float gPh = instanceMatrix[3][0] * 0.43 + instanceMatrix[3][2] * 0.31;
          float gGust = 0.6 + 0.4 * sin(uTime * 0.27 + instanceMatrix[3][0] * 0.05 + instanceMatrix[3][2] * 0.04);
        #else
          float gPh = 0.0;
          float gGust = 0.8;
        #endif
        float gSway = sin(uTime * 1.55 + gPh) + 0.45 * sin(uTime * 3.4 + gPh * 1.7);
        transformed.x += gSway * ${strength.toFixed(3)} * gW * gGust;
        transformed.z += cos(uTime * 1.23 + gPh * 1.37) * ${(strength * 0.55).toFixed(3)} * gW * gGust;
      `);
  };
  material.customProgramCacheKey = () => 'glider-grass';
}

/* --------------------------------------------------------------- factory */

/**
 * createGrass({ rnd, blocked, count, clumpCount, uTime, grassMap })
 *  - rnd: seeded random function
 *  - blocked(x, z): returns true where grass must not grow (trunk, rocks)
 *  - grassMap: scanned grass atlas texture (TEXDATA.grass), alpha cutout
 *  - uTime: shared {{ value }} uniform driven by world.update
 */
export function createGrass({ rnd, blocked, count = 12000, clumpCount = 3200, uTime, grassMap }) {
  const palette = [
    [0.20, 0.34, 0.13], [0.25, 0.41, 0.15], [0.31, 0.47, 0.17],
    [0.37, 0.50, 0.20], [0.44, 0.52, 0.23], [0.52, 0.52, 0.28],
    [0.17, 0.29, 0.12],
  ];
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  /* ---------- layer 1: scanned clump cards ---------- */
  const clumpGeo = buildGrassClumpGeometry();
  const clumpMat = new THREE.MeshStandardMaterial({
    map: grassMap, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.38,
    roughness: 0.82, metalness: 0.0, envMapIntensity: 0.55,
  });
  // scanned pixels are already sRGB; vertex/instance colours are linear multipliers
  clumpMat.color.setRGB(0.95, 0.97, 0.9);
  addClumpWind(clumpMat, uTime, 0.075, 'grass-clump');
  const clumpMesh = new THREE.InstancedMesh(clumpGeo, clumpMat, clumpCount);
  clumpMesh.name = 'floor-grass-clumps';
  clumpMesh.castShadow = true;
  clumpMesh.receiveShadow = true;
  clumpMesh.frustumCulled = false;

  let placedClumps = 0;
  let guard = 0;
  while (placedClumps < clumpCount && guard < clumpCount * 16) {
    guard++;
    const a = rnd() * Math.PI * 2;
    const rr = Math.sqrt(rnd()) * 27;
    const w = rr < 8 ? 1.0 : rr < 13 ? 0.82 : rr < 18 ? 0.5 : rr < 23 ? 0.22 : 0.08;
    if (rnd() > w) continue;
    const cx = Math.cos(a) * rr, cz = Math.sin(a) * rr;
    if (blocked && blocked(cx, cz)) continue;
    const hue = palette[(rnd() * palette.length) | 0];
    const s = (0.95 + rnd() * 1.05) * (rr < 12 ? 1.08 : 1.0);
    dummy.position.set(cx, -0.055 + (rnd() - 0.5) * 0.02, cz);
    dummy.rotation.set((rnd() - 0.5) * 0.12, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.12);
    dummy.scale.set(s * (0.9 + rnd() * 0.3), s * (0.85 + rnd() * 0.45), s * (0.9 + rnd() * 0.3));
    dummy.updateMatrix();
    clumpMesh.setMatrixAt(placedClumps, dummy.matrix);
    const j = 0.82 + rnd() * 0.34;
    color.setRGB(hue[0] * j, hue[1] * j, hue[2] * j * (0.85 + rnd() * 0.3));
    clumpMesh.setColorAt(placedClumps, color);
    placedClumps++;
  }
  clumpMesh.count = placedClumps;
  clumpMesh.instanceMatrix.needsUpdate = true;
  if (clumpMesh.instanceColor) clumpMesh.instanceColor.needsUpdate = true;

  /* ---------- layer 2: code blades (cheap distant / in-between layer) ---------- */
  const bladeGeo = buildBladeGeometry();
  const bladeMat = new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, roughness: 0.78, metalness: 0.0,
    envMapIntensity: 0.55,
  });
  addBladeWind(bladeMat, uTime, 0.11);
  const bladeMesh = new THREE.InstancedMesh(bladeGeo, bladeMat, count);
  bladeMesh.name = 'floor-grass-blades';
  bladeMesh.castShadow = true;
  bladeMesh.receiveShadow = true;
  bladeMesh.frustumCulled = false;

  let placedBlades = 0;
  guard = 0;
  while (placedBlades < count && guard < count * 14) {
    guard++;
    const a = rnd() * Math.PI * 2;
    const rr = Math.sqrt(rnd()) * 33;
    const w = (rr < 7 ? 0.9 : rr < 12 ? 0.85 : rr < 18 ? 0.55 : rr < 26 ? 0.25 : 0.1) * (0.6 + 0.4 * rnd());
    if (rnd() > w) continue;
    const cx = Math.cos(a) * rr, cz = Math.sin(a) * rr;
    if (blocked && blocked(cx, cz)) continue;
    const clumpHue = palette[(rnd() * palette.length) | 0];
    const clumpTall = 0.28 + rnd() * 0.30 + (rr < 12 ? 0.06 : 0.0);
    const blades = 5 + ((rnd() * 6) | 0);
    for (let k = 0; k < blades && placedBlades < count; k++) {
      const ba = rnd() * Math.PI * 2, br = Math.pow(rnd(), 0.7) * 0.30;
      const x = cx + Math.cos(ba) * br, z = cz + Math.sin(ba) * br;
      const h = clumpTall * (0.55 + rnd() * 0.75);
      const y = -0.07 + (rnd() - 0.5) * 0.02;
      dummy.position.set(x, y, z);
      const leanX = (rnd() - 0.5) * 0.32 + (Math.cos(ba) * br) * 0.5;
      const leanZ = (rnd() - 0.5) * 0.32 + (Math.sin(ba) * br) * 0.5;
      dummy.rotation.set(leanX, rnd() * Math.PI * 2, leanZ);
      const wid = 0.8 + rnd() * 0.7 + (rr > 20 ? 0.35 : 0);
      dummy.scale.set(wid, h, 1);
      dummy.updateMatrix();
      bladeMesh.setMatrixAt(placedBlades, dummy.matrix);
      const j = 0.82 + rnd() * 0.42;
      color.setRGB(clumpHue[0] * j, clumpHue[1] * j, clumpHue[2] * j * (0.85 + rnd() * 0.3));
      bladeMesh.setColorAt(placedBlades, color);
      placedBlades++;
    }
  }
  bladeMesh.count = placedBlades;
  bladeMesh.instanceMatrix.needsUpdate = true;
  if (bladeMesh.instanceColor) bladeMesh.instanceColor.needsUpdate = true;

  function setQuality(level) {
    // optional hook: 0 = sparse + no shadow, 1 = medium, 2 = full (string or number)
    const q = typeof level === 'string'
      ? (level === 'low' ? 0 : level === 'medium' ? 1 : 2)
      : Math.max(0, Math.min(2, Math.round(level || 0)));
    const shadows = q >= 2;
    clumpMesh.castShadow = shadows;
    bladeMesh.castShadow = shadows;
    const frac = q === 0 ? 0.4 : q === 1 ? 0.72 : 1;
    clumpMesh.count = Math.max(1, Math.floor(placedClumps * frac));
    bladeMesh.count = Math.max(1, Math.floor(placedBlades * frac));
    return { clumps: clumpMesh.count, blades: bladeMesh.count };
  }

  return {
    mesh: clumpMesh,
    bladeMesh,
    material: clumpMat,
    bladeMaterial: bladeMat,
    count: placedClumps,
    bladeCount: placedBlades,
    setQuality,
  };
}
