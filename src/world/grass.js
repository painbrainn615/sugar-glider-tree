/**
 * Instanced 3D forest-floor grass (owned by Agent A, world polish round).
 *
 * Dense clumps of individual 3D blades around the clearing, thinning out with distance.
 * One InstancedMesh, one draw call, wind sway in the vertex shader (no per-frame CPU work).
 * Blades are solid geometry (no alpha), folded with a centre ridge so they catch light like
 * real blades, with a dark base -> bright tip gradient and per-instance colour variation.
 */
import * as THREE from 'three';
import { smoothstep } from '../core/util.js';

const BLADE_W = 0.026;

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
    void w;
  }
  // tip
  const tipT = 1;
  pos.push(0, 1, 0.10);
  uv.push(0.5, 1);
  const ct = shade(tipT, true);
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

function addGrassWind(material, uTime, strength) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float gW = uv.y * uv.y;
        #ifdef USE_INSTANCING
          float gPh = instanceMatrix[3][0] * 0.43 + instanceMatrix[3][2] * 0.31;
        #else
          float gPh = 0.0;
        #endif
        float gSway = sin(uTime * 1.55 + gPh) + 0.45 * sin(uTime * 3.4 + gPh * 1.7);
        float gGust = 0.6 + 0.4 * sin(uTime * 0.27 + instanceMatrix[3][0] * 0.05 + instanceMatrix[3][2] * 0.04);
        transformed.x += gSway * ${strength.toFixed(3)} * gW * gGust;
        transformed.z += cos(uTime * 1.23 + gPh * 1.37) * ${(strength * 0.55).toFixed(3)} * gW * gGust;
      `);
  };
  material.customProgramCacheKey = () => 'glider-grass';
}

/**
 * createGrass({ rnd, blocked, count, uTime })
 *  - rnd: seeded random function
 *  - blocked(x, z): returns true where grass must not grow (trunk, rocks)
 */
export function createGrass({ rnd, blocked, count = 11500, uTime }) {
  const geo = buildBladeGeometry();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, roughness: 0.78, metalness: 0.0,
    envMapIntensity: 0.55,
  });
  addGrassWind(mat, uTime, 0.11);

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'floor-grass';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  // palette: deep forest greens, fresh mid greens, a few dry/yellow blades
  const palette = [
    [0.20, 0.34, 0.13], [0.25, 0.41, 0.15], [0.31, 0.47, 0.17],
    [0.37, 0.50, 0.20], [0.44, 0.52, 0.23], [0.52, 0.52, 0.28],
    [0.17, 0.29, 0.12],
  ];

  // Clump-based placement: dense within 15 m, thinner to 22 m, sparse to 33 m.
  let placed = 0;
  let guard = 0;
  while (placed < count && guard < count * 14) {
    guard++;
    const a = rnd() * Math.PI * 2;
    const rr = Math.sqrt(rnd()) * 33;
    const w = (rr < 7 ? 1.0 : rr < 12 ? 0.8 : rr < 18 ? 0.45 : rr < 26 ? 0.18 : 0.08) * (0.6 + 0.4 * rnd());
    if (rnd() > w) continue;
    const cx = Math.cos(a) * rr, cz = Math.sin(a) * rr;
    if (blocked && blocked(cx, cz)) continue;
    const clumpHue = palette[(rnd() * palette.length) | 0];
    const clumpTall = 0.28 + rnd() * 0.30 + (rr < 12 ? 0.06 : 0.0);
    const blades = 5 + ((rnd() * 6) | 0);
    for (let k = 0; k < blades && placed < count; k++) {
      const ba = rnd() * Math.PI * 2, br = Math.pow(rnd(), 0.7) * 0.30;
      const x = cx + Math.cos(ba) * br, z = cz + Math.sin(ba) * br;
      const h = clumpTall * (0.55 + rnd() * 0.75);
      const y = -0.07 + (rnd() - 0.5) * 0.02;
      dummy.position.set(x, y, z);
      // lean outward from the clump centre a little plus random lean
      const leanX = (rnd() - 0.5) * 0.32 + (Math.cos(ba) * br) * 0.5;
      const leanZ = (rnd() - 0.5) * 0.32 + (Math.sin(ba) * br) * 0.5;
      dummy.rotation.set(leanX, rnd() * Math.PI * 2, leanZ);
      const wid = 0.8 + rnd() * 0.7 + (rr > 20 ? 0.35 : 0);
      dummy.scale.set(wid, h, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(placed, dummy.matrix);
      const j = 0.82 + rnd() * 0.42;
      color.setRGB(clumpHue[0] * j, clumpHue[1] * j, clumpHue[2] * j * (0.85 + rnd() * 0.3));
      mesh.setColorAt(placed, color);
      placed++;
    }
  }
  mesh.count = placed;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  function setQuality(level) {
    // optional hook: 0 = sparse + no shadow, 1 = medium, 2 = full (string or number)
    const q = typeof level === 'string'
      ? (level === 'low' ? 0 : level === 'medium' ? 1 : 2)
      : Math.max(0, Math.min(2, Math.round(level || 0)));
    mesh.castShadow = q >= 2;
    const frac = q === 0 ? 0.4 : q === 1 ? 0.72 : 1;
    mesh.count = Math.max(1, Math.floor(placed * frac));
  }

  return { mesh, material: mat, count: placed, setQuality };
}
