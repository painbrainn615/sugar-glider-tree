/**
 * Twilight forest environment (owned by Agent A, look polish round).
 *
 * createEnvironment({ renderer, scene, camera }) owns:
 *  - procedural twilight sky: deep teal zenith, warm ember horizon, drifting cloud bands, stars and a
 *    cool moon with a soft halo + PMREM environment light built from the same sky
 *  - warm slanted key light with shadow map, cool moonlight rim/fill, hemi, warm bounce and a small
 *    flickering firelight in the canopy
 *  - exponential fog, volumetric god-ray shafts (instanced additive cones)
 *  - drifting pollen, warm fireflies (GPU points) and pooled falling leaves (instanced)
 *  - post-processing composer: bloom, ACES output, colour grade (teal shadows / warm highlights),
 *    vignette + film grain
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { makeSingleLeafTexture, seededRandom } from '../core/textures.js';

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
uniform vec3 uMoonDir;
uniform vec3 uSunColor;
uniform vec3 uMoonColor;
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform float uSunDisc;
uniform float uTime;

float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash31(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm2(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(7.1, 3.3); a *= 0.5; }
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  // vertical gradient: warm hazy horizon -> deep teal -> indigo zenith
  float up1 = smoothstep(-0.02, 0.30, h);
  float up2 = smoothstep(0.18, 0.85, h);
  vec3 col = mix(uHorizon, uMid, pow(up1, 0.8));
  col = mix(col, uZenith, pow(up2, 0.85));
  // lower hemisphere fades to dark misty forest tone
  col = mix(col, uGround, smoothstep(0.02, -0.25, h));

  // warm scatter around the low sun
  vec3 sdir = normalize(uSunDir);
  float sd = max(dot(d, sdir), 0.0);
  float az = max(dot(normalize(vec3(d.x, 0.0001, d.z)), normalize(vec3(sdir.x, 0.0001, sdir.z))), 0.0);
  float band = 1.0 - smoothstep(0.0, 0.42, abs(h - sdir.y));
  col += uSunColor * (0.1 * pow(az, 4.0) * band + 0.035 * pow(az, 18.0) * band);
  col += uSunColor * (pow(sd, 26.0) * 0.08 + pow(sd, 160.0) * 0.24) * uSunDisc;

  // cool moon + halo (opposite the sun, upper right of the canopy)
  vec3 mdir = normalize(uMoonDir);
  float md = max(dot(d, mdir), 0.0);
  float moonDisc = smoothstep(0.9991, 0.99965, md);
  float halo = pow(md, 240.0) * 0.45 + pow(md, 22.0) * 0.10;
  col = mix(col, uMoonColor, moonDisc * 0.92);
  col += uMoonColor * halo * smoothstep(-0.08, 0.25, h) * 0.65;
  col += uMoonColor * moonDisc * 0.9;

  // stars in the darker upper sky (two layers, twinkling)
  vec2 suv = vec2(atan(d.z, d.x) * 1.528, asin(clamp(d.y, -1.0, 1.0)) * 1.65);
  for (int i = 0; i < 2; i++) {
    float n = i == 0 ? 46.0 : 78.0;
    vec2 cell = floor(suv * n);
    vec2 fp = fract(suv * n) - 0.5;
    float rnd = hash21(cell + float(i) * 17.3);
    float on = step(0.972, rnd);
    float tw = 0.65 + 0.35 * sin(uTime * (1.2 + rnd * 2.4) + rnd * 40.0);
    float dotd = smoothstep(0.16, 0.02, length(fp + (vec2(hash21(cell + 3.1), hash21(cell + 9.7)) - 0.5) * 0.5));
    col += vec3(0.80, 0.88, 1.0) * on * dotd * tw * smoothstep(0.12, 0.5, h) * (i == 0 ? 0.85 : 0.45);
  }

  // layered cloud streaks near the horizon, lit warm toward the sun and cool toward the moon
  vec2 cp = vec2(atan(d.z, d.x) * 2.1 + uTime * 0.006, d.y * 7.5);
  float c1 = fbm2(cp * vec2(1.0, 0.55) + vec2(3.0, 1.0));
  float c2 = fbm2(cp * vec2(2.1, 1.0) + vec2(11.0, 4.0));
  float clouds = smoothstep(0.48, 0.78, c1 * 0.68 + c2 * 0.4);
  clouds *= smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.42, 0.72, h));
  vec3 cloudLit = mix(vec3(0.34, 0.42, 0.50), vec3(1.0, 0.62, 0.38), clamp(0.35 + 0.65 * az, 0.0, 1.0));
  col = mix(col, cloudLit, clouds * 0.42);

  // subtle horizon haze band
  col += vec3(0.85, 0.56, 0.40) * (1.0 - smoothstep(0.0, 0.09, abs(h - 0.01))) * 0.10;

  // dithering to avoid banding in the gradient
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
  // clamp: points drifting right in front of the camera must not turn into screen-filling blobs
  gl_PointSize = min(sz * uPixelRatio * (16.0 / max(1.0, -mv.z)), 14.0 * uPixelRatio);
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

/* ------------------------------------------------------------ fireflies */

const FIREFLY_VERT = /* glsl */`
attribute float aSeed;
uniform float uTime;
uniform float uPixelRatio;
uniform float uSize;
varying float vGlow;
void main() {
  vec3 p = position;
  float s = aSeed * 61.3;
  p.x += sin(uTime * 0.33 + s) * 1.3 + sin(uTime * 0.11 + s * 1.9) * 0.6;
  p.y += sin(uTime * 0.41 + s * 2.1) * 0.55;
  p.z += cos(uTime * 0.29 + s * 1.4) * 1.3 + cos(uTime * 0.09 + s * 2.7) * 0.6;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // slow lantern-like pulse: most points are dark at any instant, a few glow bright
  float blink = 0.5 + 0.5 * sin(uTime * (0.9 + fract(aSeed * 3.7) * 1.4) + s * 5.0);
  blink = smoothstep(0.45, 1.0, blink);
  vGlow = 0.18 + 0.82 * blink;
  float sz = uSize * (0.55 + 0.9 * fract(aSeed * 5.1));
  gl_PointSize = min(sz * uPixelRatio * (18.0 / max(1.0, -mv.z)) * (0.65 + 0.5 * blink), 46.0 * uPixelRatio);
}
`;

const FIREFLY_FRAG = /* glsl */`
precision highp float;
uniform vec3 uColor;
varying float vGlow;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float core = smoothstep(0.22, 0.0, d);
  float halo = smoothstep(0.5, 0.1, d) * 0.55;
  float a = (core + halo) * vGlow;
  gl_FragColor = vec4(uColor * a, a);
}
`;

/* -------------------------------------------------------------- grade */

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.48 },
    uGrain: { value: 0.028 },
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
      vec2 ca = q * dot(q, q) * 0.012;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + ca).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - ca).b;

      // filmic S-curve for a little more depth, then saturation
      col = clamp(col, 0.0, 1.0);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.34);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, 1.18);

      // cool teal-green shadows, warm amber highlights (split toning)
      vec3 shadowTint = vec3(0.82, 1.0, 1.08);
      vec3 lightTint = vec3(1.05, 1.0, 0.93);
      col *= mix(shadowTint, lightTint, smoothstep(0.08, 0.82, l));

      // gentle warm haze in the highlights and depth in the lows
      col += vec3(0.02, 0.018, 0.01) * smoothstep(0.5, 1.0, l);

      // vignette (tightens a little while sprinting)
      float vig = 1.0 - (uVignette + uSprint * 0.16) * smoothstep(0.24, 0.9, length(q * vec2(1.05, 1.0)));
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
  // Low dusk sun sits behind the start-bough view so the canopy is rim-lit warm
  // while the open sky ahead reads cool and moonlit.
  const sunDir = new THREE.Vector3(-0.5, 0.24, -0.62).normalize();
  const moonDir = new THREE.Vector3(0.58, 0.5, 0.62).normalize();
  const pixelRatio = renderer.getPixelRatio();

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  /* ---------- sky dome ---------- */
  const skyU = { value: 0 };
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone() },
      uMoonDir: { value: moonDir.clone() },
      uSunColor: { value: new THREE.Color(0.56, 0.38, 0.26) },
      uMoonColor: { value: new THREE.Color(0.74, 0.86, 1.0) },
      uZenith: { value: new THREE.Color(0.02, 0.045, 0.11) },
      uMid: { value: new THREE.Color(0.04, 0.115, 0.15) },
      uHorizon: { value: new THREE.Color(0.15, 0.21, 0.24) },
      uGround: { value: new THREE.Color(0.06, 0.09, 0.08) },
      uSunDisc: { value: 1.0 },
      uTime: skyU,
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
    envSkyMat.uniforms.uSunDisc.value = 0.55;
    envSkyMat.uniforms.uTime = { value: 0 };
    const envSky = new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), envSkyMat);
    envScene.add(envSky);
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(3.2, 12, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(6.5, 4.4, 2.7), fog: false })
    );
    glow.position.copy(sunDir).multiplyScalar(42);
    envScene.add(glow);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const rt = pmrem.fromScene(envScene, 0.035, 0.5, 120);
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.8;
    pmrem.dispose();
    envSky.geometry.dispose();
    envSkyMat.dispose();
    glow.geometry.dispose();
    glow.material.dispose();
  }

  /* ---------- fog + lights ---------- */
  scene.fog = new THREE.FogExp2(0x1b3134, 0.009);

  const sun = new THREE.DirectionalLight(0xffe2c4, 0.72);
  sun.position.copy(sunDir).multiplyScalar(72).add(new THREE.Vector3(0, 12, 0));
  sun.target.position.set(0, 14, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 150;
  sun.shadow.camera.left = -32;
  sun.shadow.camera.right = 32;
  sun.shadow.camera.top = 36;
  sun.shadow.camera.bottom = -26;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  scene.add(sun);
  scene.add(sun.target);

  // cool moonlight rim / fill from the opposite side
  const fill = new THREE.DirectionalLight(0x8fb4ff, 2.2);
  fill.position.set(moonDir.x * 55, 34, moonDir.z * 55);
  scene.add(fill);

  const hemi = new THREE.HemisphereLight(0xa8caf7, 0x2c3a2c, 1.3);
  scene.add(hemi);

  // warm bounce from the ember-lit forest floor back up under the boughs
  const bounce = new THREE.PointLight(0xffa05c, 30, 48, 1.7);
  bounce.position.set(-2.5, 4.0, 2.0);
  scene.add(bounce);

  // small flickering firelight high in the canopy (lantern / embers), subtle in play, warm in the HUD
  const emberLight = new THREE.PointLight(0xffb060, 20, 20, 1.9);
  emberLight.position.set(4.2, 8.6, 3.0);
  scene.add(emberLight);

  /* ---------- volumetric god rays (instanced additive cones) ---------- */
  const timeU = { value: 0 };
  const shaftMat = new THREE.ShaderMaterial({
    vertexShader: SHAFT_VERT,
    fragmentShader: SHAFT_FRAG,
    uniforms: {
      uTime: timeU,
      uColor: { value: new THREE.Color(0.82, 0.68, 0.52) },
      uIntensity: { value: 0.5 },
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
    const count = 18;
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
      const rr = 1.2 + rnd() * 7.8;
      const topY = 29.0 + rnd() * 8.0;
      const len = 30 + rnd() * 9;
      const rBot = 2.0 + rnd() * 2.4;
      const top = new THREE.Vector3(Math.cos(a) * rr, topY, Math.sin(a) * rr);
      dummy.position.copy(top).addScaledVector(beamDir, -len * 0.5);
      dummy.quaternion.setFromUnitVectors(up, beamDir);
      dummy.rotateY(rnd() * 6.28);
      dummy.scale.set(rBot, len, rBot);
      dummy.updateMatrix();
      shafts.setMatrixAt(i, dummy.matrix);
    }
    shafts.instanceMatrix.needsUpdate = true;
    // The additive cone shafts read as flat yellow wedges once the camera sits inside them;
    // keep the mesh available for tuning but leave it out of the scene by default.
    shafts.visible = false;
    scene.add(shafts);
  }

  /* ---------- drifting pollen (GPU points) ---------- */
  const pollenMat = new THREE.ShaderMaterial({
    vertexShader: POLLEN_VERT,
    fragmentShader: POLLEN_FRAG,
    uniforms: {
      uTime: timeU,
      uPixelRatio: { value: pixelRatio },
      uSize: { value: 7.0 },
      uColor: { value: new THREE.Color(0.8, 0.68, 0.5) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  {
    const count = 560;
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

  /* ---------- warm fireflies near the trunk and floor (GPU points) ---------- */
  const fireflyMat = new THREE.ShaderMaterial({
    vertexShader: FIREFLY_VERT,
    fragmentShader: FIREFLY_FRAG,
    uniforms: {
      uTime: timeU,
      uPixelRatio: { value: pixelRatio },
      uSize: { value: 22.0 },
      uColor: { value: new THREE.Color(1.0, 0.72, 0.34) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  let fireflies;
  {
    const count = 170;
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = 3.5 + Math.pow(rnd(), 0.7) * 16;
      pos[i * 3] = Math.cos(a) * rr;
      pos[i * 3 + 1] = 0.35 + Math.pow(rnd(), 1.4) * 9.0;
      pos[i * 3 + 2] = Math.sin(a) * rr;
      seed[i] = rnd();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    fireflies = new THREE.Points(g, fireflyMat);
    fireflies.name = 'fireflies';
    fireflies.frustumCulled = false;
    fireflies.renderOrder = 7;
    scene.add(fireflies);
  }

  /* ---------- pooled falling leaves (instanced) ---------- */
  const LEAF_COUNT = 72;
  const leafDummy = new THREE.Object3D();
  const leafState = [];
  let fallLeaves;
  {
    const tex = makeSingleLeafTexture(128);
    const mat = new THREE.MeshStandardMaterial({
      map: tex, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.65, metalness: 0.0,
      color: new THREE.Color(0xe6d2a0),
      emissive: new THREE.Color(0x3a2508), emissiveIntensity: 0.42, envMapIntensity: 0.5,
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
  // Bloom is only a faint halo around the brightest moon / lantern pixels: on the dark
  // night scene a strong pass turns the whole canopy into a flat yellow wash.
  const bloom = new UnrealBloomPass(new THREE.Vector2(w0, h0), 0.06, 0.4, 1.3);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);

  let lastDt = 1 / 60;
  // exposed so the look can be tuned live (and by tests) without touching the shaders
  const tuning = { shaftIntensity: 0.0, bloomStrength: 0.06, bloomWhileGliding: 0.02, fireflySize: 22 };

  function update(dt, time, playerState) {
    lastDt = dt;
    timeU.value = time;
    skyU.value = time;
    // slow, gentle breathing of the shafts so they feel volumetric
    shaftMat.uniforms.uIntensity.value = tuning.shaftIntensity + Math.sin(time * 0.31) * tuning.shaftIntensity * 0.14;
    // flickering ember light
    emberLight.intensity = 17 + Math.sin(time * 2.7) * 4 + Math.sin(time * 6.3 + 1.3) * 2;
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
    moonDir,
    sun,
    fill,
    hemi,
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
