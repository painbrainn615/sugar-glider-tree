/**
 * Scanned CC0 assets (Poly Haven) for the giant tree world (owned by Agent A, scanned textures round).
 *
 *  - loadScannedTextures(): decodes the embedded data-URI images in texdata.js into THREE.Texture sets.
 *    No network fetch at runtime: works from a static server and inside the offline single-file HTML.
 *  - addWorldBlend(material, ...): world-space shader blend used to mix a second and third scanned
 *    texture set (e.g. leaf litter + bare soil, or plain rock + mossy rock + ground mix) so large
 *    surfaces do not look tiled.
 *  - buildGrassClumpGeometry() / buildFernClumpGeometry(): cutout foliage rebuilt as one merged clump
 *    of crossed, bent cards that sample the scanned alpha atlas (grass_medium_01 / fern_02), so the
 *    whole clump is one InstancedMesh with a handful of triangles.
 *  - addClumpWind(material, uTime, strength): vertex-shader wind sway using the aFlex attribute.
 */
import * as THREE from 'three';
import { TEXDATA } from './texdata.js';

const loader = new THREE.TextureLoader();

function loadTex(uri, kind, repeat) {
  const t = loader.load(uri);
  t.name = kind;
  t.colorSpace = kind === 'diff' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.needsUpdate = true;
  return t;
}

function loadSet(key, repeat) {
  const src = TEXDATA[key];
  if (!src || !src.diff) throw new Error('Missing scanned texture set: ' + key);
  return {
    map: loadTex(src.diff, 'diff', repeat),
    normalMap: loadTex(src.nor, 'nor', repeat),
    roughnessMap: src.rough ? loadTex(src.rough, 'rough', repeat) : null,
    aoMap: src.ao ? loadTex(src.ao, 'ao', repeat) : null,
  };
}

/** All scanned texture sets as THREE.Texture objects. */
export function loadScannedTextures() {
  return {
    pineBark: loadSet('pineBark'),
    camphorBark: loadSet('camphorBark'),
    rootBark: loadSet('rootBark'),
    forestLeaves: loadSet('forestLeaves', [13, 13]),
    leavesAlt: loadSet('leavesAlt'),
    soil: loadSet('soil'),
    mossyRock: loadSet('mossyRock'),
    dryRock: loadSet('rock'),
    groundMix: loadSet('groundMix'),
    grass: { map: loadTex(TEXDATA.grass.diff, 'diff') },
    fern: { map: loadTex(TEXDATA.fern.diff, 'diff') },
    foliage: { map: loadTex(TEXDATA.foliage.diff, 'diff') },
  };
}

/** Flat list of every texture in the sets, for anisotropy / disposal. */
export function collectTextures(sets) {
  const out = [];
  for (const k in sets) {
    const s = sets[k];
    if (!s) continue;
    if (s.map) out.push(s.map);
    if (s.normalMap) out.push(s.normalMap);
    if (s.roughnessMap) out.push(s.roughnessMap);
    if (s.aoMap) out.push(s.aoMap);
  }
  return out;
}

/* ------------------------------------------------------------ shader blend */

const NOISE_GLSL = /* glsl */`
float macroHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float macroNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(macroHash(i), macroHash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(macroHash(i + vec3(0.0, 1.0, 0.0)), macroHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(macroHash(i + vec3(0.0, 0.0, 1.0)), macroHash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(macroHash(i + vec3(0.0, 1.0, 1.0)), macroHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}
`;

const BLEND_GLSL = /* glsl */`
uniform sampler2D uBlendMapB;
uniform sampler2D uBlendNorB;
uniform sampler2D uBlendMapC;
uniform sampler2D uBlendNorC;
uniform vec3 uBlendTintB;
uniform vec3 uBlendTintC;
uniform vec4 uBlendParams; // x = repeat B, y = repeat C, z = noise scale, w = mode (0 ground, 1 rock)
varying vec3 vBlendWPos;
float blendHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float blendNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(blendHash(i), blendHash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(blendHash(i + vec3(0.0, 1.0, 0.0)), blendHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(blendHash(i + vec3(0.0, 0.0, 1.0)), blendHash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(blendHash(i + vec3(0.0, 1.0, 1.0)), blendHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}
`;

/**
 * Mix two extra scanned texture sets into a MeshStandardMaterial based on world position.
 *  mode 0 (ground): patches of alternate leaf litter (B) and bare soil (C) break up the tiling.
 *  mode 1 (rock):   mossy rock (B) on the upper / noisy areas and ground mix (C) near the soil.
 * The base map/normalMap/roughnessMap stay the material's own maps.
 */
export function addWorldBlend(material, { mapB, normalB, mapC, normalC, repeats = [1, 1], mask = 0.12, mode = 0, tintB = [1, 1, 1], tintC = [1, 1, 1], key = 'blend' }) {
  // Large-scale tonal variation over the base map as well, so the 13x13 tiled floor / rock does not
  // read as a repeating stamp even where the blend patches do not cover it.
  const uniforms = {
    uBlendMapB: { value: mapB },
    uBlendNorB: { value: normalB },
    uBlendMapC: { value: mapC },
    uBlendNorC: { value: normalC },
    uBlendTintB: { value: new THREE.Vector3(tintB[0], tintB[1], tintB[2]) },
    uBlendTintC: { value: new THREE.Vector3(tintC[0], tintC[1], tintC[2]) },
    uBlendParams: { value: new THREE.Vector4(repeats[0], repeats[1], mask, mode) },
  };
  material.userData.blendUniforms = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBlendWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBlendWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + BLEND_GLSL)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float bN1 = blendNoise(vBlendWPos * uBlendParams.z);
        float bN2 = blendNoise(vBlendWPos * uBlendParams.z * 1.73 + vec3(11.0, 4.0, 17.0));
        float bMaskB;
        float bMaskC;
        if (uBlendParams.w < 0.5) {
          bMaskB = smoothstep(0.50, 0.66, bN1);
          bMaskC = smoothstep(0.58, 0.74, bN2);
        } else {
          bMaskB = smoothstep(0.44, 0.62, bN1 * 0.72 + smoothstep(0.05, 0.55, vBlendWPos.y) * 0.36);
          bMaskC = (1.0 - smoothstep(0.0, 0.26, vBlendWPos.y)) * smoothstep(0.30, 0.62, bN2);
        }
        vec3 bColB = texture2D(uBlendMapB, vMapUv * uBlendParams.x).rgb * uBlendTintB;
        vec3 bColC = texture2D(uBlendMapC, vMapUv * uBlendParams.y).rgb * uBlendTintC;
        diffuseColor.rgb = mix(diffuseColor.rgb, bColB, bMaskB);
        diffuseColor.rgb = mix(diffuseColor.rgb, bColC, bMaskC);
        float bMacro = blendNoise(vBlendWPos * 0.085 + vec3(3.1, 7.7, 1.3));
        float bMacro2 = blendNoise(vBlendWPos * 0.31 + vec3(19.0, 2.0, 5.0));
        diffuseColor.rgb *= 0.84 + 0.26 * bMacro + 0.09 * bMacro2;
      `)
      .replace('#include <normal_fragment_maps>', `
        #if defined( USE_NORMALMAP_TANGENTSPACE ) && defined( USE_MAP )
          vec3 bMapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
          vec3 bMapNB = texture2D( uBlendNorB, vMapUv * uBlendParams.x ).xyz * 2.0 - 1.0;
          vec3 bMapNC = texture2D( uBlendNorC, vMapUv * uBlendParams.y ).xyz * 2.0 - 1.0;
          bMapN = normalize( mix( bMapN, bMapNB, bMaskB ) );
          bMapN = normalize( mix( bMapN, bMapNC, bMaskC ) );
          bMapN.xy *= normalScale;
          normal = normalize( tbn * bMapN );
        #endif
      `);
  };
  material.customProgramCacheKey = () => 'glider-blend-' + key;
}

/* -------------------------------------------------- scanned clump geometry */

/**
 * Mix a world-space macro variation (large tonal patches, damp/mossy zones) into a scanned material so
 * the tiled bark / moss maps read as one huge organic surface instead of repeated tiles. Runs after
 * the base map so baked AO / vertex colours still apply on top.
 */
export function addMacroVariation(material, { scale = 0.16, amount = 0.2, moss = 0.35, key = 'macro' } = {}) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMacroWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMacroWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMacroWPos;\n' + NOISE_GLSL)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float mM1 = macroNoise(vMacroWPos * ${scale.toFixed(4)});
        float mM2 = macroNoise(vMacroWPos * ${(scale * 2.9).toFixed(4)} + vec3(11.0, 4.0, 17.0));
        float mM3 = macroNoise(vMacroWPos * ${(scale * 0.55).toFixed(4)} + vec3(31.0, 9.0, 3.0));
        diffuseColor.rgb *= 1.0 + (mM1 - 0.5) * ${(amount * 2.0).toFixed(3)} + (mM2 - 0.5) * ${(amount * 0.55).toFixed(3)};
        // cool damp green cast in the shadowed low-frequency patches
        float mMoss = smoothstep(0.52, 0.8, mM3) * ${moss.toFixed(3)};
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.7, 0.98, 0.6), mMoss);
      `);
  };
  material.customProgramCacheKey = () => 'glider-macro-' + key;
}

/**
 * Grass clump rebuilt as 4 crossed, bent cards that sample two scanned clumps in the
 * 1024x512 grass atlas (cell A left, cell B right). 32 triangles per clump, one InstancedMesh.
 * Attributes: position, uv, color (dark base -> bright tip), aFlex (0 base .. 1 tip, wind weight).
 */
export function buildGrassClumpGeometry() {
  const cells = [
    [0.031, 0.469, 0.008, 0.594], // scanned clump A content box in the 1024x512 atlas
    [0.531, 0.969, 0.008, 0.594], // scanned clump B
  ];
  const cardW = 0.64, cardH = 0.42;
  const angles = [0.0, Math.PI * 0.25, Math.PI * 0.5, Math.PI * 0.75];
  const widths = [1.0, 1.14, 0.9, 1.06];
  const bends = [0.13, -0.11, 0.09, 0.15];
  const rows = 3, cols = 2;
  const pos = [], uv = [], col = [], flex = [], idx = [];
  for (let c = 0; c < 4; c++) {
    const cell = cells[c % 2];
    const ca = Math.cos(angles[c]), sa = Math.sin(angles[c]);
    const w = cardW * widths[c], h = cardH * widths[c];
    const base = pos.length / 3;
    for (let r = 0; r < rows; r++) {
      const t = r / (rows - 1);
      for (let q = 0; q < cols; q++) {
        const s = q / (cols - 1);
        const lx = (s - 0.5) * w;
        const ly = t * h;
        const zOff = bends[c] * t * t + 0.035 * Math.cos((s - 0.5) * Math.PI);
        pos.push(ca * lx - sa * zOff, ly, sa * lx + ca * zOff);
        uv.push(cell[0] + (cell[1] - cell[0]) * s, cell[2] + (cell[3] - cell[2]) * t);
        const shade = 0.6 + 0.4 * t;
        col.push(shade * 0.96, shade, shade * 0.9);
        flex.push(t);
      }
    }
    for (let r = 0; r < rows - 1; r++) {
      for (let q = 0; q < cols - 1; q++) {
        const a0 = base + r * cols + q, b0 = base + (r + 1) * cols + q, c0 = a0 + 1, d0 = b0 + 1;
        idx.push(a0, b0, c0, b0, d0, c0);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aFlex', new THREE.Float32BufferAttribute(flex, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Fern clump rebuilt from 7 bent frond cards that sample the two scanned fern fronds
 * in the 256x512 fern atlas. 42 triangles per clump, one InstancedMesh.
 */
export function buildFernClumpGeometry() {
  const cells = [
    [0.0, 0.25, 0.0, 1.0],
    [0.25, 0.5, 0.0, 1.0],
    [0.5, 0.75, 0.0, 1.0],
    [0.75, 1.0, 0.0, 1.0],
  ];
  const fronds = 8;
  const rows = 4, cols = 2;
  const pos = [], uv = [], col = [], flex = [], idx = [];
  for (let c = 0; c < fronds; c++) {
    const cell = cells[c % 2];
    const a = (c / fronds) * Math.PI * 2 + 0.25;
    const ca = Math.cos(a), sa = Math.sin(a);
    const tilt = 0.62 + 0.14 * Math.sin(c * 2.3);
    const len = 0.66 + 0.12 * Math.cos(c * 1.7);
    const baseW = 0.19;
    // arc samples along the drooping frond: radius from centre and height
    const pr = [0], py = [0];
    const step = len / (rows - 1);
    for (let k = 1; k < rows; k++) {
      const ang = 0.12 + tilt * Math.pow(k / (rows - 1), 0.9);
      pr.push(pr[k - 1] + Math.sin(ang) * step);
      py.push(py[k - 1] + Math.cos(ang) * step);
    }
    const base = pos.length / 3;
    for (let r = 0; r < rows; r++) {
      const t = r / (rows - 1);
      const hw = baseW * 0.5 * (1 - 0.35 * t);
      for (let q = 0; q < cols; q++) {
        const s = q / (cols - 1);
        // card lies horizontally perpendicular to the radial direction, width across
        const lx = (s - 0.5) * 2 * hw;
        // slight twist so the frond is not a flat billboard
        const twist = 0.35 * t * Math.sin(c * 1.9 + 0.4);
        pos.push(ca * pr[r] - sa * lx * Math.cos(twist), py[r] + 0.02, sa * pr[r] + ca * lx * Math.cos(twist));
        uv.push(cell[0] + (cell[1] - cell[0]) * s, cell[2] + (cell[3] - cell[2]) * t);
        const shade = 0.68 + 0.32 * t;
        col.push(shade * 0.96, shade, shade * 0.9);
        flex.push(t);
      }
    }
    for (let r = 0; r < rows - 1; r++) {
      for (let q = 0; q < cols - 1; q++) {
        const a0 = base + r * cols + q, b0 = base + (r + 1) * cols + q, c0 = a0 + 1, d0 = b0 + 1;
        idx.push(a0, b0, c0, b0, d0, c0);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aFlex', new THREE.Float32BufferAttribute(flex, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Wind sway for cutout clump materials, weighted by the aFlex vertex attribute. */
export function addClumpWind(material, uTime, strength, key = 'clump') {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute float aFlex;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float cPh = instanceMatrix[3][0] * 0.43 + instanceMatrix[3][2] * 0.31;
          float cGust = 0.6 + 0.4 * sin(uTime * 0.27 + instanceMatrix[3][0] * 0.05 + instanceMatrix[3][2] * 0.04);
        #else
          float cPh = 0.0;
          float cGust = 0.8;
        #endif
        float cW = aFlex * aFlex;
        float cSway = sin(uTime * 1.5 + cPh) + 0.4 * sin(uTime * 3.3 + cPh * 1.7);
        transformed.x += cSway * ${strength.toFixed(3)} * cW * cGust;
        transformed.z += cos(uTime * 1.21 + cPh * 1.37) * ${(strength * 0.55).toFixed(3)} * cW * cGust;
      `);
  };
  material.customProgramCacheKey = () => 'glider-clump-' + key;
}
