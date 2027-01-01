/**
 * Misty dawn forest environment (owned by Agent A).
 *
 * createEnvironment({ renderer, scene, camera }) owns:
 *  - procedural dawn sky + PMREM environment light
 *  - warm slanted key light with shadow map, cold blue fill, hemi and warm bounce
 *  - exponential fog, volumetric god-ray shafts (instanced additive cones)
 *  - drifting pollen (GPU points) and pooled falling leaves (instanced)
 *  - post-processing composer: bloom, ACES output, vignette + film grain
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { makeSingleLeafTexture, seededRandom } from '../core/textures.js';
import { clamp } from '../core/util.js';

/* ------------------------------------------------------------------- sky */

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
}
`;

const SKY_FRAG = /* glsl */`
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform float uSunDisc;

float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  // vertical gradient: warm hazy horizon -> cold blue zenith
  float up = smoothstep(-0.02, 0.65, h);
  vec3 col = mix(uHorizon, uZenith, pow(up, 0.75));
  // lower hemisphere fades to dark misty forest tone
  col = mix(col, uGround, smoothstep(0.0, -0.22, h));
  // warm scatter around the low sun
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  float az = max(dot(normalize(vec3(d.x, 0.0001, d.z)), normalize(vec3(uSunDir.x, 0.0001, uSunDir.z))), 0.0);
  col += uSunColor * (0.22 * pow(az, 5.0) * (1.0 - smoothstep(0.0, 0.5, abs(h))) + 0.10 * pow(az, 24.0));
  col += uSunColor * (pow(sd, 22.0) * 0.55 + pow(sd, 180.0) * 2.2) * uSunDisc;
  // soft cloud streaks near the horizon
  vec2 cp = vec2(atan(d.z, d.x) * 2.2, d.y * 9.0);
  float cl = sin(cp.x * 1.7 + sin(cp.y * 0.8) * 1.3) * 0.5 + 0.5;
  cl *= smoothstep(0.02, 0.2, h) * (1.0 - smoothstep(0.25, 0.55, h));
  col += vec3(1.0, 0.72, 0.52) * cl * 0.10 * (0.4 + 0.6 * az);
  // subtle dithering to avoid banding in the gradient
  col += (hash21(gl_FragCoord.xy) - 0.5) * 0.008;
  gl_FragColor = vec4(col, 1.0);
}
`;

/* ----------------------------------------------------------- god rays */

const SHAFT_VERT = /* glsl */`
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  #ifdef USE_INSTANCING
    mat4 im = instanceMatrix;
  #else
    mat4 im = mat4(1.0);
  #endif
  vec4 wp = modelMatrix * im * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * mat3(im) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SHAFT_FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vWorldPos;
uniform float uTime;
uniform vec3 uColor;
uniform float uIntensity;

float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; }
  return s;
}

void main() {
  vec3 V = normalize(cameraPosition - vWorldPos);
  float facing = abs(dot(normalize(vNormalW), V));
  float soft = smoothstep(0.0, 0.62, facing);
  float along = smoothstep(0.0, 0.1, vUv.y) * (1.0 - smoothstep(0.62, 1.0, vUv.y));
  float n = fbm(vec2(vUv.x * 5.0 + uTime * 0.025, vUv.y * 2.5 - uTime * 0.04));
  float streak = 0.55 + 0.45 * fbm(vec2(vUv.x * 14.0, vUv.y * 1.2 - uTime * 0.02));
  float a = soft * along * (0.45 + 0.55 * n) * streak * uIntensity;
  gl_FragColor = vec4(uColor * a, a);
}
`;

/* -------------------------------------------------------------- pollen */

const POLLEN_VERT = /* glsl */`
attribute float aSeed;
uniform float uTime;
uniform float uPixelRatio;
uniform float uSize;
varying float vFade;
void main() {
  vec3 p = position;
  float s = aSeed * 43.7;
  p.x += sin(uTime * 0.21 + s) * 1.7 + sin(uTime * 0.09 + s * 1.7) * 0.9;
  p.y += sin(uTime * 0.27 + s * 2.3) * 1.1;
  p.z += cos(uTime * 0.17 + s * 1.3) * 1.7 + cos(uTime * 0.07 + s * 2.9) * 0.9;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float sz = uSize * (0.55 + 0.75 * fract(aSeed * 7.3));
  gl_PointSize = sz * uPixelRatio * (16.0 / max(1.0, -mv.z));
  vFade = 0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * 1.6 + s * 3.1));
}
`;

const POLLEN_FRAG = /* glsl */`
precision highp float;
uniform vec3 uColor;
varying float vFade;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = smoothstep(0.5, 0.04, d);
  gl_FragColor = vec4(uColor * a * vFade, a * vFade);
}
`;

/* -------------------------------------------------------------- grade */

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.62 },
    uGrain: { value: 0.035 },
    uSprint: { value: 0 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uSprint;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    void main() {
      vec2 q = vUv - 0.5;
      // tiny chromatic fringe toward the frame edges
      vec2 ca = q * dot(q, q) * 0.018;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + ca).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - ca).b;
      // warm highlights, cool teal shadows
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(col, col * vec3(0.93, 1.0, 1.07), (1.0 - smoothstep(0.0, 0.42, l)) * 0.4);
      col = mix(col, col * vec3(1.05, 1.0, 0.93), smoothstep(0.45, 1.0, l) * 0.4);
      // vignette (tightens a little while sprinting)
      float vig = 1.0 - (uVignette + uSprint * 0.14) * smoothstep(0.22, 0.82, length(q * vec2(1.05, 1.0)));
      col *= vig;
      // film grain
      float g = hash(gl_FragCoord.xy + fract(uTime) * 137.0) - 0.5;
      col += g * uGrain * (1.0 - l * 0.55);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/* ------------------------------------------------------------- factory */

export function createEnvironment({ renderer, scene, camera }) {
  const rnd = seededRandom(424242);
  const sunDir = new THREE.Vector3(0.5, 0.31, 0.62).normalize();
  const pixelRatio = renderer.getPixelRatio();

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  /* ---------- sky dome ---------- */
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone() },
      uSunColor: { value: new THREE.Color(1.25, 0.68, 0.36) },
      uZenith: { value: new THREE.Color(0.10, 0.19, 0.40) },
      uHorizon: { value: new THREE.Color(0.86, 0.60, 0.44) },
      uGround: { value: new THREE.Color(0.16, 0.17, 0.21) },
      uSunDisc: { value: 1.0 },
    },
  });
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(320, 48, 24), skyMat);
  skyMesh.name = 'sky-dome';
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -10;
  scene.add(skyMesh);

  /* ---------- PMREM environment light from the sky ---------- */
  {
    const envScene = new THREE.Scene();
    const envSkyMat = skyMat.clone();
    envSkyMat.uniforms.uSunDisc.value = 0.6;
    const envSky = new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), envSkyMat);
    envScene.add(envSky);
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(3.2, 12, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 7.5, 3.6), fog: false })
    );
    glow.position.copy(sunDir).multiplyScalar(42);
    envScene.add(glow);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const rt = pmrem.fromScene(envScene, 0.035, 0.5, 120);
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.72;
    pmrem.dispose();
    envSky.geometry.dispose();
    envSkyMat.dispose();
    glow.geometry.dispose();
    glow.material.dispose();
  }

  /* ---------- fog + lights ---------- */
  scene.fog = new THREE.FogExp2(0xb4bfce, 0.0128);

  const sun = new THREE.DirectionalLight(0xffc58a, 3.6);
  sun.position.copy(sunDir).multiplyScalar(72).add(new THREE.Vector3(0, 12, 0));
  sun.target.position.set(0, 14, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 150;
  sun.shadow.camera.left = -30;
  sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 34;
  sun.shadow.camera.bottom = -26;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  scene.add(sun);
  scene.add(sun.target);

  const fill = new THREE.DirectionalLight(0x7ea6ff, 0.62);
  fill.position.set(-sunDir.x * 50, 30, -sunDir.z * 50);
  scene.add(fill);

  const hemi = new THREE.HemisphereLight(0x9fb9e8, 0x4a3524, 0.55);
  scene.add(hemi);

  // warm bounce from the sunlit forest floor back up under the boughs
  const bounce = new THREE.PointLight(0xffa25e, 120, 46, 1.7);
  bounce.position.set(-2.5, 4.0, 2.0);
  scene.add(bounce);

  /* ---------- volumetric god rays (instanced additive cones) ---------- */
  const timeU = { value: 0 };
  const shaftMat = new THREE.ShaderMaterial({
    vertexShader: SHAFT_VERT,
    fragmentShader: SHAFT_FRAG,
    uniforms: {
      uTime: timeU,
      uColor: { value: new THREE.Color(1.0, 0.72, 0.42) },
      uIntensity: { value: 0.42 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  {
    const coneGeo = new THREE.ConeGeometry(1, 1, 18, 6, true);
    const count = 16;
    const shafts = new THREE.InstancedMesh(coneGeo, shaftMat, count);
    shafts.name = 'god-rays';
    shafts.frustumCulled = false;
    shafts.renderOrder = 5;
    const dummy = new THREE.Object3D();
    const up = new THREE.Vector3(0, 1, 0);
    // The visible beams are a little steeper than the key light so they reach down through the
    // boughs to the lower tiers and the forest floor instead of drifting far outside the tree.
    const beamDir = new THREE.Vector3(sunDir.x, 1.15, sunDir.z).normalize();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.4 + rnd() * 0.35;
      const rr = 1.2 + rnd() * 7.5;
      const topY = 30.0 + rnd() * 7.0;
      const len = 30 + rnd() * 8;
      const rBot = 2.0 + rnd() * 2.2;
      const top = new THREE.Vector3(Math.cos(a) * rr, topY, Math.sin(a) * rr);
      dummy.position.copy(top).addScaledVector(beamDir, -len * 0.5);
      dummy.quaternion.setFromUnitVectors(up, beamDir);
      dummy.rotateY(rnd() * 6.28);
      dummy.scale.set(rBot, len, rBot);
      dummy.updateMatrix();
      shafts.setMatrixAt(i, dummy.matrix);
    }
    shafts.instanceMatrix.needsUpdate = true;
    scene.add(shafts);
  }

  /* ---------- drifting pollen (GPU points) ---------- */
  const pollenMat = new THREE.ShaderMaterial({
    vertexShader: POLLEN_VERT,
    fragmentShader: POLLEN_FRAG,
    uniforms: {
      uTime: timeU,
      uPixelRatio: { value: pixelRatio },
      uSize: { value: 26.0 },
      uColor: { value: new THREE.Color(1.0, 0.82, 0.56) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  {
    const count = 620;
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd()) * 27;
      pos[i * 3] = Math.cos(a) * rr;
      pos[i * 3 + 1] = 1.0 + Math.pow(rnd(), 0.8) * 34;
      pos[i * 3 + 2] = Math.sin(a) * rr;
      seed[i] = rnd();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const pollen = new THREE.Points(g, pollenMat);
    pollen.name = 'pollen';
    pollen.frustumCulled = false;
    pollen.renderOrder = 6;
    scene.add(pollen);
  }

  /* ---------- pooled falling leaves (instanced) ---------- */
  const LEAF_COUNT = 56;
  const leafDummy = new THREE.Object3D();
  const leafState = [];
  let fallLeaves;
  {
    const tex = makeSingleLeafTexture(128);
    const mat = new THREE.MeshStandardMaterial({
      map: tex, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.7, metalness: 0.0,
      emissive: new THREE.Color(0x342208), emissiveIntensity: 0.35, envMapIntensity: 0.5,
    });
    const geo = new THREE.PlaneGeometry(0.42, 0.2, 2, 1);
    geo.translate(0, 0, 0);
    fallLeaves = new THREE.InstancedMesh(geo, mat, LEAF_COUNT);
    fallLeaves.name = 'falling-leaves';
    fallLeaves.frustumCulled = false;
    for (let i = 0; i < LEAF_COUNT; i++) {
      const a = rnd() * Math.PI * 2, rr = 2 + Math.pow(rnd(), 0.7) * 17;
      leafState.push({
        x: Math.cos(a) * rr, y: 0.5 + rnd() * 34, z: Math.sin(a) * rr,
        vy: 0.7 + rnd() * 0.8, phase: rnd() * 6.28, spinX: (rnd() - 0.5) * 2.4, spinY: (rnd() - 0.5) * 2.0,
        spinZ: (rnd() - 0.5) * 2.8, sway: 0.6 + rnd() * 0.9, scale: 0.8 + rnd() * 0.7,
      });
    }
    scene.add(fallLeaves);
  }
  function updateLeaves(dt, time) {
    for (let i = 0; i < LEAF_COUNT; i++) {
      const L = leafState[i];
      L.y -= L.vy * dt;
      if (L.y < 0.15) {
        // respawn high in the pooled slot (no allocation)
        const a = rnd() * Math.PI * 2, rr = 2 + Math.pow(rnd(), 0.7) * 17;
        L.x = Math.cos(a) * rr; L.z = Math.sin(a) * rr;
        L.y = 30 + rnd() * 8;
        L.vy = 0.7 + rnd() * 0.8;
      }
      leafDummy.position.set(L.x + Math.sin(time * 0.8 + L.phase) * L.sway, L.y, L.z + Math.cos(time * 0.63 + L.phase * 1.3) * L.sway * 0.7);
      leafDummy.rotation.set(time * L.spinX + L.phase, time * L.spinY + L.phase * 2.0, time * L.spinZ + L.phase * 0.5);
      leafDummy.scale.setScalar(L.scale);
      leafDummy.updateMatrix();
      fallLeaves.setMatrixAt(i, leafDummy.matrix);
    }
    fallLeaves.instanceMatrix.needsUpdate = true;
  }
  updateLeaves(0, 0);

  /* ---------- post-processing ---------- */
  const w0 = window.innerWidth, h0 = window.innerHeight;
  const renderTarget = new THREE.WebGLRenderTarget(Math.max(1, w0), Math.max(1, h0), {
    type: THREE.HalfFloatType,
    samples: 4,
  });
  const composer = new EffectComposer(renderer, renderTarget);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(w0, h0);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);
  const bloom = new UnrealBloomPass(new THREE.Vector2(w0, h0), 0.38, 0.72, 0.86);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);

  let lastDt = 1 / 60;
  // exposed so the look can be tuned live (and by tests) without touching the shaders
  const tuning = { shaftIntensity: 0.42, bloomStrength: 0.38, bloomWhileGliding: 0.05 };

  function update(dt, time, playerState) {
    lastDt = dt;
    timeU.value = time;
    // slow, gentle breathing of the shafts so they feel volumetric
    shaftMat.uniforms.uIntensity.value = tuning.shaftIntensity + Math.sin(time * 0.31) * tuning.shaftIntensity * 0.13;
    if (playerState) {
      const sb = playerState.sprintBlend !== undefined ? playerState.sprintBlend : 0;
      grade.uniforms.uSprint.value += (sb - grade.uniforms.uSprint.value) * Math.min(1, dt * 6);
      grade.uniforms.uTime.value = time;
      // widen the bloom a little while gliding (sun glints through membranes)
      const gl = playerState.gliding ? tuning.bloomWhileGliding : 0;
      bloom.strength += (tuning.bloomStrength + gl - bloom.strength) * Math.min(1, dt * 4);
    }
    updateLeaves(dt, time);
  }

  function render() {
    composer.render(lastDt);
  }

  function resize(w, h) {
    composer.setSize(w, h);
  }

  return {
    sunDir,
    sun,
    update,
    render,
    resize,
    composer,
    bloom,
    grade,
    shaftMat,
    tuning,
    fog: scene.fog,
  };
}
