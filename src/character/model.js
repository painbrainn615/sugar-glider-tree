/**
 * Agent B - Sugar glider character model and rig.
 *
 * createCharacter(scene) returns a rigged, fully modeled 3D sugar glider:
 *  - big dark glossy eyes, pointed ears, grey-brown fur, cream belly
 *  - patagium membranes stretched between wrist and ankle (dynamic mesh)
 *  - long fluffy tail (10 chained segments), clawed pink hands and feet
 *  - PBR materials with procedural fur / membrane textures, sheen, clearcoat
 *
 * Feet rest at local y = 0. Forward is +Z. root is added to the scene.
 * The PlayerController moves root.position / root.rotation.y.
 */
import * as THREE from 'three';
import { Builder, TRS, taperTop, ellipsoid, capsule, tuft } from './geometry.js';
import { makeFurTextureSet, makeMembraneTextures } from './textures.js';

const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _d = new THREE.Vector3();
const TUFT = tuft(1, 1, 6);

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
  const furTex = makeFurTextureSet({ base: [98, 86, 76], dark: [44, 37, 33], light: [148, 130, 112], seed: 3 });
  const darkTex = makeFurTextureSet({ base: [62, 53, 47], dark: [26, 22, 19], light: [100, 86, 74], seed: 17 });
  const bellyTex = makeFurTextureSet({ base: [212, 198, 174], dark: [160, 142, 118], light: [238, 228, 210], seed: 29, size: 384 });
  const membTex = makeMembraneTextures({ seed: 7 });

  const matFur = new THREE.MeshPhysicalMaterial({
    map: furTex.map, bumpMap: furTex.bump, bumpScale: 0.9, roughnessMap: furTex.rough, roughness: 1.0,
    metalness: 0.0, sheen: 0.65, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xdcc8b0), envMapIntensity: 0.9,
  });
  const matFurDark = new THREE.MeshPhysicalMaterial({
    map: darkTex.map, bumpMap: darkTex.bump, bumpScale: 0.9, roughnessMap: darkTex.rough, roughness: 1.0,
    metalness: 0.0, sheen: 0.5, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xa89482), envMapIntensity: 0.8,
  });
  const matBelly = new THREE.MeshPhysicalMaterial({
    map: bellyTex.map, bumpMap: bellyTex.bump, bumpScale: 0.8, roughnessMap: bellyTex.rough, roughness: 1.0,
    metalness: 0.0, sheen: 0.8, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xfff2dc), envMapIntensity: 0.85,
  });
  const matTail = new THREE.MeshPhysicalMaterial({
    map: furTex.map, bumpMap: furTex.bump, bumpScale: 1.0, roughnessMap: furTex.rough, roughness: 1.0,
    color: 0xe6d9cb, metalness: 0.0, sheen: 0.9, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xf0dfc8), envMapIntensity: 0.9,
  });
  const matSkin = new THREE.MeshPhysicalMaterial({
    color: 0xd08f8a, roughness: 0.5, metalness: 0.0, clearcoat: 0.35, clearcoatRoughness: 0.5,
    sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffc8c0), envMapIntensity: 0.7,
  });
  const matNose = new THREE.MeshPhysicalMaterial({
    color: 0xc9787a, roughness: 0.32, metalness: 0.0, clearcoat: 0.8, clearcoatRoughness: 0.2, envMapIntensity: 0.8,
  });
  const matMouth = new THREE.MeshStandardMaterial({ color: 0x3a2224, roughness: 0.6 });
  const matClaw = new THREE.MeshPhysicalMaterial({ color: 0x231c18, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  const matEye = new THREE.MeshPhysicalMaterial({
    color: 0x050404, roughness: 0.05, metalness: 0.0, clearcoat: 1.0, clearcoatRoughness: 0.03,
    specularIntensity: 1.0, reflectivity: 0.8, envMapIntensity: 2.0,
  });
  const matCatch = new THREE.MeshBasicMaterial({ color: 0xfff8ee });
  const matWhisker = new THREE.MeshStandardMaterial({ color: 0xf2e9dc, roughness: 0.5, transparent: true, opacity: 0.7 });
  const matMembrane = new THREE.MeshPhysicalMaterial({
    map: membTex.map, bumpMap: membTex.bump, bumpScale: 0.7, roughness: 0.62, metalness: 0.0,
    sheen: 1.0, sheenRoughness: 0.4, sheenColor: new THREE.Color(0xf0c4b4),
    clearcoat: 0.15, clearcoatRoughness: 0.6, side: THREE.DoubleSide, envMapIntensity: 0.8,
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
  const head = group('head', torso, 0, 0.265, 0.012);
  const earL = group('earL', head, 0.066, 0.152, -0.004);
  const earR = group('earR', head, -0.066, 0.152, -0.004);
  earL.rotation.set(-0.1, 0.12, -0.3);
  earR.rotation.set(-0.1, -0.12, 0.3);

  // Eyes (pivot at eye centre so the animator can blink by scaling Y).
  const eyeL = group('eyeL', head, 0.047, 0.096, 0.076);
  const eyeR = group('eyeR', head, -0.047, 0.096, 0.076);
  for (const [eye, s] of [[eyeL, 1], [eyeR, -1]]) {
    const b = new Builder();
    b.add(new THREE.SphereGeometry(0.037, 26, 20), matEye, TRS(0, 0, 0, 0, 0, 0, 1, 0.98, 0.9));
    b.commit(eye, { cast: false });
    const catchMesh = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 10, 8), matCatch);
    catchMesh.position.set(0.013 * s + 0.006, 0.014, 0.03);
    catchMesh.castShadow = false;
    eye.add(catchMesh);
  }

  // ------------------------------------------------------------------ helpers for body parts
  function buildEar(ear, s) {
    const b = new Builder();
    const outer = ellipsoid(0.05, 0.088, 0.022, 24, 18);
    taperTop(outer, 0.088, 1.7, 0.86);
    b.add(outer, matFur, TRS(0, 0.066, 0));
    // dark rim ridge along the outer edge
    const rim = ellipsoid(0.05, 0.084, 0.024, 20, 16);
    taperTop(rim, 0.084, 1.5, 0.8);
    b.add(rim, matFurDark, TRS(0.004 * s, 0.062, -0.008, 0, 0, -0.06 * s));
    b.commit(ear);
    const bi = new Builder();
    const inner = ellipsoid(0.033, 0.064, 0.012, 20, 16);
    taperTop(inner, 0.064, 1.6, 0.84);
    bi.add(inner, matSkin, TRS(0, 0.058, 0.013));
    bi.commit(ear, { cast: false });
  }
  buildEar(earL, 1);
  buildEar(earR, -1);

  // ---- head
  {
    const b = new Builder();
    // skull, forehead and brow
    b.add(ellipsoid(0.112, 0.1, 0.108, 32, 24), matFur, TRS(0, 0.075, 0.004));
    b.add(ellipsoid(0.094, 0.08, 0.092, 28, 20), matFur, TRS(0, 0.1, 0.022));
    // dark dorsal stripe over the crown
    b.add(ellipsoid(0.026, 0.09, 0.085, 20, 16), matFurDark, TRS(0, 0.105, -0.035, -0.25, 0, 0));
    // cheeks
    b.add(ellipsoid(0.06, 0.058, 0.052, 24, 18), matFur, TRS(0.062, 0.046, 0.036));
    b.add(ellipsoid(0.06, 0.058, 0.052, 24, 18), matFur, TRS(-0.062, 0.046, 0.036));
    // muzzle top, cream chin, mouth line
    b.add(ellipsoid(0.062, 0.05, 0.076, 26, 20), matFur, TRS(0, 0.052, 0.086));
    b.add(ellipsoid(0.05, 0.034, 0.064, 24, 18), matBelly, TRS(0, 0.026, 0.088));
    b.add(ellipsoid(0.03, 0.006, 0.03, 12, 8), matMouth, TRS(0, 0.02, 0.132, 0.25, 0, 0));
    // pink nose (heart-ish: two lobes + tip)
    b.add(ellipsoid(0.021, 0.016, 0.016, 18, 14), matNose, TRS(0, 0.064, 0.156));
    b.add(ellipsoid(0.012, 0.009, 0.01, 12, 10), matNose, TRS(0.008, 0.068, 0.166));
    b.add(ellipsoid(0.012, 0.009, 0.01, 12, 10), matNose, TRS(-0.008, 0.068, 0.166));
    // brow tufts above each eye (fur ridges)
    for (const s of [1, -1]) {
      b.add(TUFT, matFur, tuftM(0.052 * s, 0.132, 0.058, 0.25 * s, 0.55, 0.8, 0.045, 0.02));
      // cheek fur tufts sweeping back
      for (let k = 0; k < 5; k++) {
        const t = k / 4;
        b.add(TUFT, matFur, tuftM(
          (0.078 + 0.012 * Math.sin(t * 3)) * s, 0.07 - t * 0.05, 0.048 - t * 0.022,
          s * (0.9 - t * 0.25), -0.22 - t * 0.12, -0.42 - t * 0.35,
          0.075 - t * 0.02, 0.02 - t * 0.004,
        ));
      }
    }
    // whiskers
    for (const s of [1, -1]) {
      for (let k = 0; k < 4; k++) {
        const a = -0.25 + k * 0.17;
        b.add(TUFT, matWhisker, tuftM(0.03 * s, 0.056, 0.14, s * 0.95, a, 0.12 - k * 0.08, 0.085 - k * 0.006, 0.0016));
      }
    }
    b.commit(head, { name: 'headMesh' });
  }

  // ---- torso
  {
    const b = new Builder();
    b.add(ellipsoid(0.126, 0.15, 0.116, 32, 24), matFur, TRS(0, 0.098, 0.0));
    b.add(ellipsoid(0.136, 0.098, 0.11, 28, 20), matFur, TRS(0, 0.172, 0.004));
    // cream belly patch
    b.add(ellipsoid(0.102, 0.134, 0.1, 28, 20), matBelly, TRS(0, 0.074, 0.046));
    // neck ruff
    b.add(ellipsoid(0.082, 0.058, 0.074, 24, 18), matFur, TRS(0, 0.232, 0.008));
    // dark dorsal saddle
    b.add(ellipsoid(0.062, 0.165, 0.06, 24, 18), matFurDark, TRS(0, 0.112, -0.082, 0.08, 0, 0));
    // spine fur tufts
    for (let k = 0; k < 7; k++) {
      const t = k / 6;
      b.add(TUFT, matFurDark, tuftM(0, 0.02 + t * 0.21, -0.105 - Math.sin(t * Math.PI) * 0.03, 0, 0.5, -0.86, 0.06, 0.022));
    }
    // shoulder fluff
    for (const s of [1, -1]) {
      b.add(TUFT, matFur, tuftM(0.108 * s, 0.196, -0.01, s * 0.6, 0.1, -0.8, 0.05, 0.02));
      b.add(TUFT, matFur, tuftM(0.118 * s, 0.16, -0.03, s * 0.6, -0.2, -0.75, 0.045, 0.018));
    }
    b.commit(torso, { name: 'torsoMesh' });
  }

  // ---- pelvis
  {
    const b = new Builder();
    b.add(ellipsoid(0.118, 0.104, 0.104, 28, 20), matFur, TRS(0, 0, -0.004));
    b.add(ellipsoid(0.09, 0.078, 0.086, 24, 18), matBelly, TRS(0, -0.008, 0.03));
    b.add(ellipsoid(0.06, 0.1, 0.055, 20, 16), matFurDark, TRS(0, 0.005, -0.072, 0.15, 0, 0));
    for (const s of [1, -1]) {
      b.add(TUFT, matFur, tuftM(0.06 * s, 0.02, -0.078, s * 0.5, 0.3, -0.8, 0.06, 0.024));
      b.add(TUFT, matFur, tuftM(0.1 * s, -0.02, -0.01, s * 0.85, -0.3, -0.4, 0.05, 0.022));
    }
    b.commit(hips, { name: 'pelvisMesh' });
  }

  // ---- arms and hands
  for (const [armName, foreName, handName, s] of [['armL', 'foreArmL', 'handL', 1], ['armR', 'foreArmR', 'handR', -1]]) {
    const arm = group(armName, torso, 0.132 * s, 0.186, 0.008);
    const fore = group(foreName, arm, 0, -0.122, 0);
    const hand = group(handName, fore, 0, -0.126, 0);
    let b = new Builder();
    b.add(capsule(0.038, 0.07, 16, 6), matFur, TRS(0, -0.064, 0, 0, 0, 0, 1, 1, 1.05));
    b.add(ellipsoid(0.044, 0.046, 0.044, 20, 16), matFur, TRS(0, -0.006, 0));
    b.add(TUFT, matFur, tuftM(0.02 * s, -0.04, -0.028, s * 0.35, -0.5, -0.75, 0.045, 0.016));
    b.commit(arm);

    b = new Builder();
    b.add(capsule(0.032, 0.084, 16, 6), matFur, TRS(0, -0.064, 0));
    b.add(ellipsoid(0.036, 0.036, 0.036, 18, 14), matFur, TRS(0, -0.002, 0));
    b.commit(fore);

    b = new Builder();
    // pink palm pad and back of hand
    b.add(ellipsoid(0.03, 0.034, 0.024, 20, 16), matFur, TRS(0, -0.026, 0.004));
    b.add(ellipsoid(0.017, 0.019, 0.008, 14, 12), matSkin, TRS(0, -0.032, 0.019));
    // four fingers + claws, slightly curled
    for (let k = 0; k < 4; k++) {
      const x = (-0.0205 + k * 0.0137) * 1.0;
      const spread = (k - 1.5) * 0.12;
      b.add(capsule(0.0085, 0.022, 8, 4), matSkin, TRS(x, -0.066, 0.011, -0.55, 0, spread));
      b.add(TUFT, matClaw, tuftM(x + Math.sin(spread) * 0.03, -0.086, 0.027, Math.sin(spread) * 0.4, -0.75, 0.66, 0.02, 0.005));
    }
    // thumb
    b.add(capsule(0.009, 0.018, 8, 4), matSkin, TRS(0.03 * s, -0.036, 0.016, -0.5, 0, -0.95 * s));
    b.add(TUFT, matClaw, tuftM(0.042 * s, -0.054, 0.026, 0.6 * s, -0.6, 0.5, 0.018, 0.005));
    b.commit(hand);
  }
  rig.handR.position.set(0, -0.126, 0);
  rig.handL.position.set(0, -0.126, 0);

  // Gun mount sits in the right palm. Gun forward (+Z gun local) maps to hand -Y,
  // so a raised arm points the barrel along the character's forward axis.
  const gunMount = new THREE.Object3D();
  gunMount.name = 'gunMount';
  gunMount.position.set(0, -0.05, 0.014);
  gunMount.rotation.set(Math.PI / 2, 0, 0);
  rig.handR.add(gunMount);
  rig.gunMount = gunMount;

  // ---- legs and feet
  for (const [legName, shinName, footName, s] of [['legL', 'shinL', 'footL', 1], ['legR', 'shinR', 'footR', -1]]) {
    const leg = group(legName, hips, 0.07 * s, -0.035, 0.0);
    const shin = group(shinName, leg, 0, -0.16, 0.012);
    const foot = group(footName, shin, 0, -0.155, 0);
    let b = new Builder();
    b.add(capsule(0.06, 0.075, 18, 7), matFur, TRS(0, -0.075, 0, 0, 0, 0, 1, 1, 1.06));
    b.add(ellipsoid(0.066, 0.07, 0.066, 22, 18), matFur, TRS(0, -0.004, 0));
    b.add(TUFT, matFur, tuftM(0.03 * s, -0.07, -0.04, s * 0.4, -0.45, -0.8, 0.06, 0.02));
    b.commit(leg);

    b = new Builder();
    b.add(capsule(0.038, 0.094, 16, 6), matFur, TRS(0, -0.076, 0));
    b.add(ellipsoid(0.042, 0.042, 0.042, 18, 14), matFur, TRS(0, -0.002, 0));
    b.commit(shin);

    b = new Builder();
    // ankle joint, then foot body: heel to ball
    b.add(ellipsoid(0.038, 0.04, 0.04, 18, 14), matFur, TRS(0, -0.006, 0.0));
    b.add(ellipsoid(0.045, 0.032, 0.078, 24, 18), matFur, TRS(0, -0.04, 0.038));
    b.add(ellipsoid(0.036, 0.016, 0.038, 16, 12), matSkin, TRS(0, -0.071, 0.052));
    // four long pink toes with dark claws
    for (let k = 0; k < 4; k++) {
      const x = -0.028 + k * 0.0187;
      const spread = (k - 1.5) * 0.16;
      b.add(capsule(0.012, 0.036, 10, 4), matSkin, TRS(x, -0.06, 0.104, -Math.PI / 2, 0, 0, 1, 1, 1));
      b.add(TUFT, matClaw, tuftM(x + Math.sin(spread) * 0.07, -0.064, 0.142, spread * 0.6, -0.35, 1, 0.03, 0.007));
    }
    b.commit(foot);
  }

  // ---- tail: 10 chained segments, fluffy tufts, tapering tip
  const tailLens = [0.085, 0.085, 0.082, 0.08, 0.078, 0.075, 0.072, 0.068, 0.062, 0.054];
  const tailRads = [0.046, 0.052, 0.057, 0.06, 0.062, 0.062, 0.06, 0.057, 0.052, 0.044];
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
    b.add(ellipsoid(r, r * 0.95, len * 0.9, 20, 16), matTail, TRS(0, 0, -len * 0.5));
    // fluffy fur tufts around the segment, swept back toward the tip
    const n = i === 0 ? 5 : 6;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + i * 0.62;
      const rr = r * (0.8 + 0.12 * Math.sin(k * 2.3 + i));
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr * 0.92;
      b.add(TUFT, matTail, tuftM(px, py, -len * (0.05 + 0.4 * ((k * 37) % 10) / 10), px * 0.3, py * 0.3 - 0.04, -1, 0.125 - i * 0.003, 0.015));
    }
    b.commit(seg);
    tailParent = seg;
    tz = -len * 0.94;
    ty = 0;
  }
  rig.tail = tail;
  // dark tail tip
  {
    const tip = new THREE.Group();
    tip.name = 'tailTip';
    tip.position.set(0, 0, -tailLens[tailLens.length - 1] * 0.94);
    tail[tail.length - 1].add(tip);
    const b = new Builder();
    b.add(ellipsoid(0.03, 0.03, 0.05, 16, 12), matFurDark, TRS(0, 0, -0.02));
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      b.add(TUFT, matFurDark, tuftM(Math.cos(a) * 0.018, Math.sin(a) * 0.018, -0.02, Math.cos(a) * 0.5, Math.sin(a) * 0.5, -1, 0.06, 0.014));
    }
    b.commit(tip);
    rig.tailTip = tip;
    rig.tail.push(tip);
  }

  // ------------------------------------------------------------------ membranes (patagium)
  const anchors = { L: {}, R: {} };
  for (const [side, s] of [['L', 1], ['R', -1]]) {
    const front = new THREE.Object3D();
    front.position.set(0.106 * s, 0.1, 0.012);
    torso.add(front);
    const rear = new THREE.Object3D();
    rear.position.set(0.09 * s, -0.03, 0.008);
    hips.add(rear);
    anchors[side] = { front, rear, s };
  }
  rig.membraneAnchors = anchors;

  const NU = 10;
  const NV = 8;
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
      for (const m of [matFur, matFurDark, matBelly, matTail, matSkin, matNose, matMouth, matClaw, matEye, matCatch, matWhisker, matMembrane]) {
        for (const k of ['map', 'bumpMap', 'roughnessMap']) {
          if (m[k] && !texSet.has(m[k])) { texSet.add(m[k]); m[k].dispose(); }
        }
        m.dispose();
      }
      if (root.parent) root.parent.remove(root);
    },
  };

  scene.add(root);
  return character;
}
