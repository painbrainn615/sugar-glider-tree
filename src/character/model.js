/**
 * Sugar glider character model and rig (Agent A polish round).
 *
 * createCharacter(scene) returns a rigged, fully modeled 3D sugar glider:
 *  - chibi-cute proportions: big rounded head, big glossy dark eyes with catchlights,
 *    pink heart nose, rounded ears with pink insides, soft grey-brown fur with a dark
 *    dorsal stripe, cream belly / chest / cheeks, small pink paws
 *  - patagium membranes stretched between wrist and ankle (dynamic mesh)
 *  - big fluffy tail (10 chained segments + fluffy dark tip)
 *  - PBR materials with procedural fur / membrane textures, sheen, clearcoat
 *
 * Feet rest at local y = 0. Forward is +Z. root is added to the scene.
 * The PlayerController moves root.position / root.rotation.y.
 * Rig names and gunMount placement are unchanged from the contract, so combat and
 * the animator keep working.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Builder, TRS, taperTop, ellipsoid, capsule, tuft } from './geometry.js';
import { makeFurTextureSet, makeMembraneTextures } from './textures.js';

// ------------------------------------------------------------------ rigged GLB character
// Set USE_RIGGED_GLB = false to force the old code-built character (procedural animation).
// If the GLB fails to load at runtime, the game automatically stays on the old character.
export const USE_RIGGED_GLB = true;
// The rigged GLB stands 1.04 units tall with its feet at y = 0 and faces +Z (same as the game's forward).
const GLB_MODEL_HEIGHT = 1.04;
// Visual height of the in-game character (matches the old code-built glider).
export const CHARACTER_HEIGHT = 1.0;
const GLB_FORWARD_YAW = 0; // GLB faces +Z, the game forward is +Z
const GUN_BONE_NAMES = ['handR', 'hand.R', 'hand_R'];
const GUN_GRIP_OFFSET_Y = 0.05; // palm / grip point along hand.R's local +Y (bone) axis

/** URL of the rigged GLB. Bundled builds inline it as a data: URI; dev servers use the relative asset URL. */
async function resolveGlbUrl() {
  try {
    const mod = await import('../../assets/models/sugar-glider-rigged.glb');
    if (mod && mod.default) return mod.default;
  } catch (e) { /* raw ES-module mode: fall back to the relative asset URL */ }
  return new URL('../../assets/models/sugar-glider-rigged.glb', import.meta.url).href;
}

const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _d = new THREE.Vector3();
const TUFT = tuft(1, 1, 7);

/** Rest rotations of the ears (also used by the animator). */
export const EAR_REST = { x: -0.07, y: 0.16, z: -0.26 };

/** Matrix that places a unit tuft (cone pointing +Y, length 1, radius 1) at pos toward dir. */
function tuftM(px, py, pz, dx, dy, dz, len, rad) {
  _d.set(dx, dy, dz).normalize();
  _q.setFromUnitVectors(UP, _d);
  return new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), _q, new THREE.Vector3(rad, len, rad));
}

export function createCharacter(scene) {
  const root = new THREE.Group();
  root.name = 'SugarGliderRoot';

  // ------------------------------------------------------------------ materials
  // Soft, warm grey-brown body fur; darker dorsal stripe; cream belly.
  const furTex = makeFurTextureSet({ base: [146, 128, 111], dark: [86, 72, 61], light: [196, 178, 158], seed: 3, repeat: 2.4 });
  const darkTex = makeFurTextureSet({ base: [82, 68, 58], dark: [40, 32, 27], light: [122, 104, 88], seed: 17, repeat: 2.6 });
  const bellyTex = makeFurTextureSet({ base: [240, 228, 204], dark: [202, 184, 156], light: [255, 248, 232], seed: 29, size: 384, repeat: 2.4 });
  const tailTex = makeFurTextureSet({ base: [186, 170, 152], dark: [128, 112, 98], light: [226, 212, 194], seed: 43, repeat: 2.6 });
  const membTex = makeMembraneTextures({ seed: 7 });

  const matFur = new THREE.MeshPhysicalMaterial({
    map: furTex.map, bumpMap: furTex.bump, bumpScale: 1.1, roughnessMap: furTex.rough, roughness: 1.0,
    metalness: 0.0, sheen: 0.85, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xf0dcc4), envMapIntensity: 0.95,
  });
  const matFurDark = new THREE.MeshPhysicalMaterial({
    map: darkTex.map, bumpMap: darkTex.bump, bumpScale: 1.0, roughnessMap: darkTex.rough, roughness: 1.0,
    metalness: 0.0, sheen: 0.6, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xb49c86), envMapIntensity: 0.85,
  });
  const matBelly = new THREE.MeshPhysicalMaterial({
    map: bellyTex.map, bumpMap: bellyTex.bump, bumpScale: 0.9, roughnessMap: bellyTex.rough, roughness: 1.0,
    metalness: 0.0, sheen: 1.0, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xfff6e6), envMapIntensity: 0.9,
  });
  const matTail = new THREE.MeshPhysicalMaterial({
    map: tailTex.map, bumpMap: tailTex.bump, bumpScale: 1.0, roughnessMap: tailTex.rough, roughness: 1.0,
    color: 0xfff6ee, metalness: 0.0, sheen: 1.0, sheenRoughness: 0.42, sheenColor: new THREE.Color(0xffe8d0), envMapIntensity: 0.95,
  });
  const matSkin = new THREE.MeshPhysicalMaterial({
    color: 0xf2a8a4, roughness: 0.46, metalness: 0.0, clearcoat: 0.45, clearcoatRoughness: 0.4,
    sheen: 0.4, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffd2cc), envMapIntensity: 0.75,
  });
  const matNose = new THREE.MeshPhysicalMaterial({
    color: 0xe8848e, roughness: 0.26, metalness: 0.0, clearcoat: 0.95, clearcoatRoughness: 0.16, envMapIntensity: 0.9,
  });
  const matMouth = new THREE.MeshStandardMaterial({ color: 0x4a2a2c, roughness: 0.6 });
  const matClaw = new THREE.MeshPhysicalMaterial({ color: 0x3a2e28, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  const matEye = new THREE.MeshPhysicalMaterial({
    color: 0x0a0605, roughness: 0.035, metalness: 0.0, clearcoat: 1.0, clearcoatRoughness: 0.02,
    specularIntensity: 1.0, reflectivity: 1.0, envMapIntensity: 2.6, ior: 1.6,
  });
  const matCatch = new THREE.MeshBasicMaterial({ color: 0xfffbf0, toneMapped: false });
  const matCatchSoft = new THREE.MeshBasicMaterial({ color: 0xffe6c8, toneMapped: false });
  const matWhisker = new THREE.MeshStandardMaterial({ color: 0xfbf3e6, roughness: 0.5, transparent: true, opacity: 0.62 });
  const matMembrane = new THREE.MeshPhysicalMaterial({
    map: membTex.map, bumpMap: membTex.bump, bumpScale: 0.22, roughness: 0.52, metalness: 0.0,
    color: 0xfff0e6,
    // warm emissive fakes sunlight glowing through the thin skin, even on the shadow side
    emissive: 0xffb488, emissiveIntensity: 0.46,
    sheen: 1.0, sheenRoughness: 0.35, sheenColor: new THREE.Color(0xffd0ba),
    clearcoat: 0.22, clearcoatRoughness: 0.5, side: THREE.DoubleSide, envMapIntensity: 0.9,
  });

  // ------------------------------------------------------------------ rig groups
  const rig = {};
  function group(name, parent, x = 0, y = 0, z = 0) {
    const g = new THREE.Group();
    g.name = name;
    g.position.set(x, y, z);
    parent.add(g);
    rig[name] = g;
    return g;
  }

  const hips = group('hips', root, 0, 0.44, 0);
  const torso = group('torso', hips, 0, 0.04, 0);
  const head = group('head', torso, 0, 0.262, 0.014);
  const earL = group('earL', head, 0.084, 0.132, -0.006);
  const earR = group('earR', head, -0.084, 0.132, -0.006);
  earL.rotation.set(EAR_REST.x, EAR_REST.y, EAR_REST.z);
  earR.rotation.set(EAR_REST.x, -EAR_REST.y, -EAR_REST.z);

  // Eyes (pivot at eye centre so the animator can blink by scaling Y).
  const eyeL = group('eyeL', head, 0.06, 0.1, 0.108);
  const eyeR = group('eyeR', head, -0.06, 0.1, 0.108);
  for (const [eye, s] of [[eyeL, 1], [eyeR, -1]]) {
    const b = new Builder();
    b.add(new THREE.SphereGeometry(0.05, 30, 24), matEye, TRS(0, 0, 0, 0, 0, 0, 1, 1.04, 0.8));
    b.commit(eye, { cast: false });
    // Glossy catchlights: one main glint on the same side of both eyes + two small sparkles.
    const c1 = new THREE.Mesh(new THREE.SphereGeometry(0.0105, 14, 12), matCatch);
    c1.position.set(0.014, 0.019, 0.033);
    c1.scale.set(1, 1.2, 0.34);
    c1.castShadow = false;
    eye.add(c1);
    const c2 = new THREE.Mesh(new THREE.SphereGeometry(0.005, 12, 10), matCatch);
    c2.position.set(0.022, -0.007, 0.0345);
    c2.scale.set(1, 1, 0.34);
    c2.castShadow = false;
    eye.add(c2);
    const c3 = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 10, 8), matCatchSoft);
    c3.position.set(0.001, 0.03, 0.0335);
    c3.scale.set(1, 1, 0.34);
    c3.castShadow = false;
    eye.add(c3);
  }

  // ------------------------------------------------------------------ ears
  function buildEar(ear, s) {
    const b = new Builder();
    // dark outer rim (behind)
    const rim = ellipsoid(0.07, 0.088, 0.022, 24, 18);
    taperTop(rim, 0.088, 2.2, 0.4);
    b.add(rim, matFurDark, TRS(0.002 * s, 0.062, -0.012));
    // soft rounded outer ear
    const outer = ellipsoid(0.066, 0.084, 0.03, 26, 20);
    taperTop(outer, 0.084, 2.2, 0.4);
    b.add(outer, matFur, TRS(0, 0.062, 0.0));
    b.commit(ear);
    // inner pink
    const bi = new Builder();
    const inner = ellipsoid(0.046, 0.062, 0.016, 22, 18);
    taperTop(inner, 0.062, 2.0, 0.35);
    bi.add(inner, matSkin, TRS(0, 0.058, 0.018));
    bi.commit(ear, { cast: false });
    // cream fluff tuft at the ear base
    const bt = new Builder();
    bt.add(TUFT, matBelly, tuftM(-0.03 * s, 0.022, 0.016, -0.5 * s, 0.55, 0.5, 0.045, 0.016));
    bt.add(TUFT, matBelly, tuftM(-0.036 * s, 0.03, 0.008, -0.65 * s, 0.6, 0.2, 0.04, 0.014));
    bt.commit(ear, { cast: false });
  }
  buildEar(earL, 1);
  buildEar(earR, -1);

  // ---- head (big, round, with a short muzzle and cream cheeks)
  {
    const b = new Builder();
    // skull
    b.add(ellipsoid(0.138, 0.122, 0.13, 40, 30), matFur, TRS(0, 0.08, 0.004));
    // soft brow / forehead dome
    b.add(ellipsoid(0.118, 0.086, 0.108, 32, 24), matFur, TRS(0, 0.118, 0.028));
    // full cheeks
    for (const s of [1, -1]) {
      b.add(ellipsoid(0.074, 0.068, 0.068, 28, 22), matFur, TRS(0.078 * s, 0.044, 0.03));
      // cream cheek patches under the eyes
      b.add(ellipsoid(0.044, 0.034, 0.04, 24, 18), matBelly, TRS(0.084 * s, 0.022, 0.062));
    }
    // dark dorsal stripe over the crown and a narrow stripe down the forehead
    b.add(ellipsoid(0.032, 0.102, 0.108, 26, 20), matFurDark, TRS(0, 0.112, -0.034, -0.34, 0, 0));
    b.add(ellipsoid(0.016, 0.02, 0.074, 18, 14), matFurDark, TRS(0, 0.194, 0.036, -0.42, 0, 0));
    // dark stripes from the eye corners back toward the ears
    for (const s of [1, -1]) {
      b.add(ellipsoid(0.014, 0.04, 0.058, 16, 14), matFurDark, TRS(0.112 * s, 0.094, 0.03, -0.1, s * -0.35, 0));
    }
    // short muzzle + cream chin
    b.add(ellipsoid(0.058, 0.046, 0.062, 28, 22), matFur, TRS(0, 0.07, 0.104));
    b.add(ellipsoid(0.064, 0.05, 0.062, 28, 22), matBelly, TRS(0, 0.046, 0.106));
    // mouth: small dark smile line + philtrum
    b.add(ellipsoid(0.018, 0.0045, 0.007, 14, 10), matMouth, TRS(0, 0.031, 0.1655, 0.2, 0, 0));
    b.add(ellipsoid(0.003, 0.009, 0.004, 10, 8), matMouth, TRS(0, 0.042, 0.169));
    // pink heart nose
    b.add(ellipsoid(0.023, 0.018, 0.017, 20, 16), matNose, TRS(0, 0.064, 0.167));
    b.add(ellipsoid(0.0115, 0.0095, 0.01, 14, 12), matNose, TRS(0.0095, 0.0715, 0.165));
    b.add(ellipsoid(0.0115, 0.0095, 0.01, 14, 12), matNose, TRS(-0.0095, 0.0715, 0.165));

    // soft cheek fluff tufts (big, rounded, not spiky)
    for (const s of [1, -1]) {
      const tufts = [
        [0.104, 0.062, 0.022, 0.86, 0.06, -0.5, 0.085, 0.03],
        [0.102, 0.03, 0.034, 0.74, -0.3, -0.52, 0.078, 0.028],
        [0.098, 0.002, 0.038, 0.6, -0.52, -0.5, 0.066, 0.024],
        [0.112, 0.088, 0.004, 0.9, 0.34, -0.34, 0.07, 0.024],
      ];
      for (const t of tufts) b.add(TUFT, matFur, tuftM(t[0] * s, t[1], t[2], t[3] * s, t[4], t[5], t[6], t[7]));
      // forehead fluff above each eye
      b.add(TUFT, matFur, tuftM(0.05 * s, 0.168, 0.066, 0.28 * s, 0.5, 0.72, 0.05, 0.024));
    }
    // crown tuft
    b.add(TUFT, matFurDark, tuftM(0, 0.196, -0.016, 0, 0.7, -0.6, 0.06, 0.024));
    b.add(TUFT, matFur, tuftM(0.022, 0.19, 0.0, 0.4, 0.72, -0.4, 0.05, 0.02));
    b.add(TUFT, matFur, tuftM(-0.022, 0.19, 0.0, -0.4, 0.72, -0.4, 0.05, 0.02));

    // whiskers
    for (const s of [1, -1]) {
      for (let k = 0; k < 4; k++) {
        const a = -0.3 + k * 0.18;
        b.add(TUFT, matWhisker, tuftM(0.028 * s, 0.046, 0.148, s * 0.95, a, 0.1 - k * 0.07, 0.095 - k * 0.006, 0.0015));
      }
    }
    b.commit(head, { name: 'headMesh' });
  }

  // ---- torso
  {
    const b = new Builder();
    b.add(ellipsoid(0.128, 0.15, 0.12, 36, 26), matFur, TRS(0, 0.1, 0.0));
    b.add(ellipsoid(0.138, 0.106, 0.116, 32, 22), matFur, TRS(0, 0.176, 0.004));
    // cream belly + chest
    b.add(ellipsoid(0.108, 0.144, 0.106, 32, 22), matBelly, TRS(0, 0.092, 0.04));
    // neck ruff
    b.add(ellipsoid(0.086, 0.06, 0.078, 26, 20), matFur, TRS(0, 0.238, 0.006));
    // dark dorsal saddle
    b.add(ellipsoid(0.07, 0.168, 0.064, 26, 20), matFurDark, TRS(0, 0.115, -0.082, 0.08, 0, 0));
    // spine fluff
    for (let k = 0; k < 7; k++) {
      const t = k / 6;
      b.add(TUFT, matFurDark, tuftM(0, 0.03 + t * 0.2, -0.108 - Math.sin(t * Math.PI) * 0.03, 0, 0.45, -0.89, 0.068, 0.025));
    }
    // soft cream neckline fluff (small, tucked under the chin)
    for (let k = 0; k < 3; k++) {
      const x = -0.03 + k * 0.03;
      b.add(TUFT, matBelly, tuftM(x, 0.212, 0.082 - Math.abs(x) * 0.3, x * 2.0, -0.42, 0.9, 0.04, 0.019));
    }
    // shoulder fluff (also covers the arm seam)
    for (const s of [1, -1]) {
      b.add(TUFT, matFur, tuftM(0.112 * s, 0.2, -0.01, s * 0.62, 0.12, -0.78, 0.06, 0.025));
      b.add(TUFT, matFur, tuftM(0.124 * s, 0.165, -0.03, s * 0.62, -0.22, -0.72, 0.055, 0.023));
      b.add(TUFT, matFur, tuftM(0.122 * s, 0.16, 0.02, s * 0.86, -0.16, -0.5, 0.062, 0.028));
      b.add(TUFT, matFur, tuftM(0.128 * s, 0.19, 0.012, s * 0.8, 0.1, -0.58, 0.055, 0.025));
    }
    b.commit(torso, { name: 'torsoMesh' });
  }

  // ---- pelvis
  {
    const b = new Builder();
    b.add(ellipsoid(0.124, 0.108, 0.108, 32, 22), matFur, TRS(0, 0, -0.004));
    b.add(ellipsoid(0.096, 0.082, 0.09, 26, 20), matBelly, TRS(0, -0.004, 0.03));
    b.add(ellipsoid(0.064, 0.1, 0.058, 22, 18), matFurDark, TRS(0, 0.006, -0.076, 0.15, 0, 0));
    for (const s of [1, -1]) {
      b.add(TUFT, matFur, tuftM(0.064 * s, 0.02, -0.082, s * 0.5, 0.3, -0.8, 0.068, 0.026));
      b.add(TUFT, matFur, tuftM(0.106 * s, -0.02, -0.012, s * 0.85, -0.3, -0.42, 0.058, 0.024));
    }
    // tail root fluff ring
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      b.add(TUFT, matFur, tuftM(Math.cos(a) * 0.04, 0.012 + Math.sin(a) * 0.04, -0.098, Math.cos(a) * 0.4, Math.sin(a) * 0.35 + 0.15, -0.9, 0.075, 0.026));
    }
    b.commit(hips, { name: 'pelvisMesh' });
  }

  // ---- arms and hands
  for (const [armName, foreName, handName, s] of [['armL', 'foreArmL', 'handL', 1], ['armR', 'foreArmR', 'handR', -1]]) {
    const arm = group(armName, torso, 0.132 * s, 0.186, 0.008);
    const fore = group(foreName, arm, 0, -0.122, 0);
    const hand = group(handName, fore, 0, -0.126, 0);
    let b = new Builder();
    b.add(ellipsoid(0.058, 0.056, 0.056, 22, 18), matFur, TRS(0, -0.004, 0));
    b.add(capsule(0.049, 0.07, 18, 7), matFur, TRS(0, -0.064, 0, 0, 0, 0, 1, 1, 1.06));
    b.add(TUFT, matFur, tuftM(0.026 * s, -0.04, -0.03, s * 0.38, -0.5, -0.76, 0.056, 0.024));
    b.add(TUFT, matFur, tuftM(0.03 * s, -0.07, -0.02, s * 0.5, -0.55, -0.66, 0.05, 0.022));
    b.commit(arm);

    b = new Builder();
    b.add(ellipsoid(0.047, 0.047, 0.047, 20, 16), matFur, TRS(0, -0.002, 0));
    b.add(capsule(0.042, 0.084, 18, 7), matFur, TRS(0, -0.064, 0));
    b.add(TUFT, matFur, tuftM(0.024 * s, -0.092, -0.018, s * 0.34, -0.62, -0.7, 0.048, 0.022));
    b.commit(fore);

    b = new Builder();
    // soft palm and pink pad
    b.add(ellipsoid(0.034, 0.037, 0.027, 22, 18), matFur, TRS(0, -0.026, 0.004));
    b.add(ellipsoid(0.02, 0.022, 0.009, 16, 12), matSkin, TRS(0, -0.032, 0.021));
    // four pink fingers + tiny dark claws, slightly curled
    for (let k = 0; k < 4; k++) {
      const x = (-0.021 + k * 0.014);
      const spread = (k - 1.5) * 0.13;
      b.add(capsule(0.0094, 0.024, 10, 4), matSkin, TRS(x, -0.066, 0.012, -0.55, 0, spread));
      b.add(TUFT, matClaw, tuftM(x + Math.sin(spread) * 0.032, -0.088, 0.028, Math.sin(spread) * 0.4, -0.72, 0.68, 0.02, 0.0055));
    }
    // thumb
    b.add(capsule(0.0098, 0.02, 10, 4), matSkin, TRS(0.032 * s, -0.036, 0.016, -0.5, 0, -0.95 * s));
    b.add(TUFT, matClaw, tuftM(0.045 * s, -0.054, 0.027, 0.6 * s, -0.6, 0.5, 0.018, 0.0055));
    b.commit(hand);
  }
  rig.handR.position.set(0, -0.126, 0);
  rig.handL.position.set(0, -0.126, 0);

  // Gun mount sits in the right palm (same transform as before so guns line up).
  const gunMount = new THREE.Object3D();
  gunMount.name = 'gunMount';
  gunMount.position.set(0, -0.05, 0.014);
  gunMount.rotation.set(Math.PI / 2, 0, 0);
  rig.handR.add(gunMount);
  rig.gunMount = gunMount;

  // ---- legs and feet
  for (const [legName, shinName, footName, s] of [['legL', 'shinL', 'footL', 1], ['legR', 'shinR', 'footR', -1]]) {
    const leg = group(legName, hips, 0.072 * s, -0.035, 0.0);
    const shin = group(shinName, leg, 0, -0.16, 0.012);
    const foot = group(footName, shin, 0, -0.155, 0);
    let b = new Builder();
    b.add(ellipsoid(0.079, 0.076, 0.078, 24, 20), matFur, TRS(0, -0.004, 0));
    b.add(capsule(0.068, 0.075, 20, 8), matFur, TRS(0, -0.075, 0, 0, 0, 0, 1, 1, 1.06));
    b.add(TUFT, matFur, tuftM(0.04 * s, -0.07, -0.04, s * 0.4, -0.45, -0.8, 0.07, 0.028));
    b.commit(leg);

    b = new Builder();
    b.add(ellipsoid(0.053, 0.053, 0.053, 20, 16), matFur, TRS(0, -0.002, 0));
    b.add(capsule(0.047, 0.09, 18, 7), matFur, TRS(0, -0.076, 0));
    b.add(TUFT, matFur, tuftM(0.03 * s, -0.1, -0.022, s * 0.36, -0.56, -0.75, 0.055, 0.024));
    b.commit(shin);

    b = new Builder();
    b.add(ellipsoid(0.042, 0.042, 0.042, 20, 16), matFur, TRS(0, -0.006, 0));
    b.add(ellipsoid(0.05, 0.034, 0.084, 26, 20), matFur, TRS(0, -0.04, 0.04));
    b.add(ellipsoid(0.04, 0.018, 0.04, 18, 14), matSkin, TRS(0, -0.071, 0.054));
    // four fat pink toes with tiny dark claws
    for (let k = 0; k < 4; k++) {
      const x = -0.03 + k * 0.02;
      const spread = (k - 1.5) * 0.17;
      b.add(capsule(0.013, 0.036, 12, 5), matSkin, TRS(x, -0.06, 0.108, -Math.PI / 2, 0, 0));
      b.add(TUFT, matClaw, tuftM(x + Math.sin(spread) * 0.07, -0.064, 0.148, spread * 0.6, -0.35, 1, 0.028, 0.0075));
    }
    b.commit(foot);
  }

  // ---- tail: 10 chained segments, big and fluffy, dark tip
  const tailLens = [0.085, 0.085, 0.082, 0.08, 0.078, 0.075, 0.072, 0.068, 0.062, 0.054];
  const tailRads = [0.056, 0.065, 0.072, 0.077, 0.079, 0.079, 0.076, 0.071, 0.064, 0.053];
  const tail = [];
  let tailParent = hips;
  let tz = -0.096;
  let ty = 0.012;
  for (let i = 0; i < tailLens.length; i++) {
    const seg = new THREE.Group();
    seg.name = 'tail' + i;
    seg.position.set(0, ty, tz);
    tailParent.add(seg);
    rig['tail' + i] = seg;
    tail.push(seg);
    const len = tailLens[i];
    const r = tailRads[i];
    const b = new Builder();
    b.add(ellipsoid(r, r * 0.95, len * 0.92, 22, 18), matTail, TRS(0, 0, -len * 0.5));
    // fluffy fur tufts around the segment, swept toward the tip
    const n = i === 0 ? 7 : 8;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + i * 0.62;
      const rr = r * (0.86 + 0.1 * Math.sin(k * 2.3 + i));
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr * 0.92;
      b.add(TUFT, matTail, tuftM(px, py, -len * (0.05 + 0.4 * ((k * 37) % 10) / 10), px * 0.36, py * 0.36 - 0.04, -1, 0.155 - i * 0.004, 0.023));
    }
    b.commit(seg);
    tailParent = seg;
    tz = -len * 0.94;
    ty = 0;
  }
  rig.tail = tail;
  {
    const tip = new THREE.Group();
    tip.name = 'tailTip';
    tip.position.set(0, 0, -tailLens[tailLens.length - 1] * 0.94);
    tail[tail.length - 1].add(tip);
    const b = new Builder();
    b.add(ellipsoid(0.036, 0.036, 0.056, 18, 14), matFurDark, TRS(0, 0, -0.022));
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      b.add(TUFT, matFurDark, tuftM(Math.cos(a) * 0.022, Math.sin(a) * 0.022, -0.022, Math.cos(a) * 0.5, Math.sin(a) * 0.5, -1, 0.072, 0.016));
    }
    b.commit(tip);
    rig.tailTip = tip;
    rig.tail.push(tip);
  }

  // ------------------------------------------------------------------ membranes (patagium)
  const anchors = { L: {}, R: {} };
  for (const [side, s] of [['L', 1], ['R', -1]]) {
    const front = new THREE.Object3D();
    front.position.set(0.108 * s, 0.118, 0.012);
    torso.add(front);
    const rear = new THREE.Object3D();
    rear.position.set(0.094 * s, -0.02, 0.004);
    hips.add(rear);
    anchors[side] = { front, rear, s };
  }
  rig.membraneAnchors = anchors;

  const NU = 12;
  const NV = 9;
  const MEMB_COLS = NU + 1;
  const MEMB_ROWS = NV + 1;
  const MEMB_COUNT = MEMB_COLS * MEMB_ROWS;

  function makeMembraneGeometry() {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(MEMB_COUNT * 3);
    const uv = new Float32Array(MEMB_COUNT * 2);
    const idx = [];
    for (let iv = 0; iv < MEMB_ROWS; iv++) {
      for (let iu = 0; iu < MEMB_COLS; iu++) {
        const k = iv * MEMB_COLS + iu;
        uv[k * 2] = iu / NU;
        uv[k * 2 + 1] = iv / NV;
      }
    }
    for (let iv = 0; iv < NV; iv++) {
      for (let iu = 0; iu < NU; iu++) {
        const a = iv * MEMB_COLS + iu;
        const b2 = a + 1;
        const c = a + MEMB_COLS;
        const d = c + 1;
        idx.push(a, c, b2, b2, c, d);
      }
    }
    geo.setIndex(idx);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geo;
  }

  const membraneGeo = { L: makeMembraneGeometry(), R: makeMembraneGeometry() };
  const membranes = {};
  for (const side of ['L', 'R']) {
    const mesh = new THREE.Mesh(membraneGeo[side], matMembrane);
    mesh.name = 'membrane' + side;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    root.add(mesh);
    membranes[side] = mesh;
    rig['membrane' + side] = mesh;
  }
  rig.membranes = membranes;

  const _F = new THREE.Vector3();
  const _W = new THREE.Vector3();
  const _K = new THREE.Vector3();
  const _B = new THREE.Vector3();

  /**
   * Rebuild both patagium membranes from the current wrist / ankle / flank positions.
   * Called by the animator every frame after posing the rig.
   * flutter: flutter amplitude in metres, sag: billow in metres.
   */
  function updateMembranes(time = 0, flutter = 0, sag = 0.035) {
    root.updateMatrixWorld(true);
    for (const side of ['L', 'R']) {
      const a = anchors[side];
      const hand = side === 'L' ? rig.handL : rig.handR;
      const foot = side === 'L' ? rig.footL : rig.footR;
      a.front.getWorldPosition(_F);
      hand.getWorldPosition(_W);
      foot.getWorldPosition(_K);
      a.rear.getWorldPosition(_B);
      root.worldToLocal(_F);
      root.worldToLocal(_W);
      root.worldToLocal(_K);
      root.worldToLocal(_B);
      const fx = _F.x, fy = _F.y, fz = _F.z;
      const wx = _W.x, wy = _W.y, wz = _W.z;
      const kx = _K.x, ky = _K.y, kz = _K.z;
      const bx = _B.x, by = _B.y, bz = _B.z;
      // sag direction: mostly outward and backward
      let dx = a.s * 0.55, dy = -0.15, dz = -0.82;
      const dl = Math.hypot(dx, dy, dz);
      dx /= dl; dy /= dl; dz /= dl;
      const pos = membraneGeo[side].attributes.position;
      const arr = pos.array;
      const ph = side === 'L' ? 0 : 1.7;
      for (let iv = 0; iv < MEMB_ROWS; iv++) {
        const v = iv / NV;
        const omv = 1 - v;
        for (let iu = 0; iu < MEMB_COLS; iu++) {
          const u = iu / NU;
          const omu = 1 - u;
          const sx = omv * (fx + (wx - fx) * u) + v * (kx + (bx - kx) * u) + omu * (bx + (fx - bx) * v) + u * (wx + (kx - wx) * v)
            - (omu * omv * fx + u * omv * wx + omu * v * bx + u * v * kx);
          const sy = omv * (fy + (wy - fy) * u) + v * (ky + (by - ky) * u) + omu * (by + (fy - by) * v) + u * (wy + (ky - wy) * v)
            - (omu * omv * fy + u * omv * wy + omu * v * by + u * v * ky);
          const sz = omv * (fz + (wz - fz) * u) + v * (kz + (bz - kz) * u) + omu * (bz + (fz - bz) * v) + u * (wz + (kz - wz) * v)
            - (omu * omv * fz + u * omv * wz + omu * v * bz + u * v * kz);
          const bulge = Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
          const amp = bulge * (sag + flutter * Math.sin(time * 11.0 + u * 6.5 + v * 2.2 + ph));
          const k = (iv * MEMB_COLS + iu) * 3;
          arr[k] = sx + dx * amp;
          arr[k + 1] = sy + dy * amp;
          arr[k + 2] = sz + dz * amp;
        }
      }
      pos.needsUpdate = true;
      membraneGeo[side].computeVertexNormals();
    }
    membraneGeo.L.computeBoundingSphere();
    membraneGeo.R.computeBoundingSphere();
  }

  // ------------------------------------------------------------------ public API
  root.updateMatrixWorld(true);
  updateMembranes(0, 0);

  const character = {
    root,
    rig,
    membranes,
    baseHipsY: 0.44,
    weaponKind: 'pistol',
    muzzleRef: null,
    usingGLB: false,
    glb: null,
    glbError: null,
    updateMembranes,
    setVisible(v) { root.visible = !!v; },
    getMuzzleWorld(out) {
      const m = character.muzzleRef || gunMount;
      m.updateWorldMatrix(true, false);
      return out.setFromMatrixPosition(m.matrixWorld);
    },
    dispose() {
      root.traverse((o) => {
        if (o.isMesh) {
          if (o.geometry && o.geometry !== membraneGeo.L && o.geometry !== membraneGeo.R) o.geometry.dispose();
        }
      });
      membraneGeo.L.dispose();
      membraneGeo.R.dispose();
      const texSet = new Set();
      for (const m of [matFur, matFurDark, matBelly, matTail, matSkin, matNose, matMouth, matClaw, matEye, matCatch, matCatchSoft, matWhisker, matMembrane]) {
        for (const k of ['map', 'bumpMap', 'roughnessMap']) {
          if (m[k] && !texSet.has(m[k])) { texSet.add(m[k]); m[k].dispose(); }
        }
        m.dispose();
      }
      if (root.parent) root.parent.remove(root);
    },
  };

  scene.add(root);

  // ------------------------------------------------------------------ rigged GLB model
  // Loads asynchronously. Until it is ready (or if it fails) the old code-built glider is shown.
  if (USE_RIGGED_GLB) {
    const legacyParts = [hips, membranes.L, membranes.R];
    resolveGlbUrl()
      .then((rawUrl) => new Promise((resolve, reject) => {
        const loader = new GLTFLoader();
        // Some bundlers keep a "./" in front of an inlined data: URI; strip it.
        let url = rawUrl;
        while (url.startsWith('./')) url = url.slice(2);
        if (url.indexOf('data:') === 0) {
          // Inlined build: decode the data: URI ourselves and parse the GLB buffer.
          // (GLTFLoader.load() mangles data: URIs when it derives a base path for resources.)
          const bin = atob(url.slice(url.indexOf(',') + 1));
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          // On file:// pages fetch(blob:) fails, which breaks GLTFLoader's default
          // ImageBitmapLoader for embedded textures. Hide createImageBitmap only while
          // the parser is created so it uses the <img> TextureLoader path instead.
          const cib = window.createImageBitmap;
          try {
            window.createImageBitmap = undefined;
            loader.parse(bytes.buffer, '', resolve, (err) => reject(err || new Error('GLTFLoader parse failed')));
          } finally {
            window.createImageBitmap = cib;
          }
        } else {
          loader.load(url, resolve, undefined, (err) => reject(err || new Error('GLTFLoader failed')));
        }
      }))
      .then((gltf) => {
        const model = gltf.scene;
        const holder = new THREE.Group();
        holder.name = 'GliderGLB';
        holder.scale.setScalar(CHARACTER_HEIGHT / GLB_MODEL_HEIGHT);
        holder.rotation.y = GLB_FORWARD_YAW;
        holder.add(model);
        model.traverse((o) => {
          if (o.isMesh || o.isSkinnedMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
            o.frustumCulled = false; // skinned bounds move with the clips
          }
        });

        // Move the gun mount from the old hand to the rigged model's hand.R bone.
        let handR = null;
        for (const n of GUN_BONE_NAMES) {
          handR = model.getObjectByName(n);
          if (handR) break;
        }
        if (handR) {
          handR.add(gunMount);
          // Gun forward is +Z; the hand bone's +Y runs along the fingers (barrel in Aim).
          gunMount.position.set(0, GUN_GRIP_OFFSET_Y, 0);
          gunMount.rotation.set(-Math.PI / 2, 0, 0);
        } else {
          console.warn('[SugarGlider] hand.R bone not found in the rigged GLB; gun mount kept on the root.');
          root.add(gunMount);
          gunMount.position.set(0.2, 0.55, 0.35);
          gunMount.rotation.set(0, 0, 0);
        }

        // Swap: show the rigged model, hide the old code-built one.
        root.add(holder);
        for (const o of legacyParts) o.visible = false;

        const mixer = new THREE.AnimationMixer(model);
        const actions = {};
        const durations = {};
        for (const clip of gltf.animations) {
          actions[clip.name] = mixer.clipAction(clip);
          durations[clip.name] = clip.duration;
        }
        character.glb = {
          holder, model, mixer, actions, durations, handR,
          clipNames: gltf.animations.map((c) => c.name),
          scale: CHARACTER_HEIGHT / GLB_MODEL_HEIGHT,
        };
        character.usingGLB = true;
        root.updateMatrixWorld(true);
      })
      .catch((err) => {
        character.glbError = err;
        console.warn('[SugarGlider] Rigged GLB failed to load; using the built-in fallback character.', err);
      });
  }

  return character;
}
