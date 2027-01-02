import * as THREE from 'three';
import { createInput } from './core/input.js';
import { createEnvironment } from './world/environment.js';
import { createWorld } from './world/tree.js';
import { createCharacter } from './character/model.js';
import { SugarGliderAnimator } from './character/animation.js';
import { PlayerController } from './player/controller.js';
import { Effects } from './combat/effects.js';
import { createTargets } from './combat/targets.js';
import { CombatSystem } from './combat/weapons.js';
import { HUD } from './ui/hud.js';
import { AudioFX } from './ui/audio.js';
import { Menu, loadSettings } from './ui/menu.js';

const canvas = document.getElementById('game');
// Antialiasing is handled by the multisampled composer target, not the default framebuffer.
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.08, 520);

const input = createInput(canvas);
const env = createEnvironment({ renderer, scene, camera });
const world = createWorld(scene);
if (world.setAnisotropy) world.setAnisotropy(renderer.capabilities.getMaxAnisotropy());
const character = createCharacter(scene);
const animator = new SugarGliderAnimator(character);
const player = new PlayerController({ camera, input, world, character, env });
const effects = new Effects(scene);
const targets = createTargets(scene, world.targetSpawns);
// The drone halo sprites grow into huge additive fog banks under the new night lighting
// (which makes the whole scene wash out yellow), so the drones keep only their emissive
// core glow. Gameplay logic in targets.js does not depend on the halo sprite.
for (const t of targets.targets) {
  if (t.halo) t.halo.visible = false;
}
const audio = new AudioFX();
const hud = new HUD(document);
const combat = new CombatSystem({ scene, camera, character, world, input, effects, audio, hud, targets, player });

let running = false;
let won = false;
let last = performance.now();
let hintTimer = 0;
let prevGliding = false;
let prevSprinting = false;
let frameCount = 0;

// ------------------------------------------------------------------ settings (menu.js)
let settings = loadSettings();

const QUALITY = {
  low: { pixelRatio: 0.8, shadows: false, bloom: 0.0, shafts: 0.0 },
  medium: { pixelRatio: 1.0, shadows: true, bloom: 0.04, shafts: 0.0 },
  high: { pixelRatio: 1.5, shadows: true, bloom: 0.06, shafts: 0.0 },
};

function applyGraphics(quality) {
  const cfg = QUALITY[quality] || QUALITY.high;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const pr = Math.min(window.devicePixelRatio || 1, cfg.pixelRatio);
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h);
  if (env.composer && env.composer.setPixelRatio) env.composer.setPixelRatio(pr);
  if (env.resize) env.resize(w, h);
  // Shadows and glow: low keeps the scene renderable on slow machines.
  if (env.sun) env.sun.castShadow = cfg.shadows;
  renderer.shadowMap.autoUpdate = cfg.shadows;
  if (env.tuning) {
    env.tuning.bloomStrength = cfg.bloom;
    env.tuning.shaftIntensity = cfg.shafts;
  }
  if (env.bloom) env.bloom.strength = cfg.bloom;
  // Optional world hook (Agent B's branch adds world.setQuality); ignored on the old world.
  if (typeof world.setQuality === 'function') world.setQuality(quality);
}

function applySettings(s) {
  settings = s;
  if (audio.setVolumes) audio.setVolumes({ master: s.master, music: s.music, sfx: s.sfx });
  else if (s.master !== undefined) audio.volume = s.master;
  applyGraphics(s.quality);
  // let the composer / world use the new size after a pixel ratio change
  if (env.resize) env.resize(window.innerWidth, window.innerHeight);
}

const menu = new Menu(document, {
  settings,
  onPlay: () => start(),
  onChange: (s) => applySettings(s),
});

// apply saved settings once at boot (volumes apply on first audio unlock)
applySettings(settings);

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const cfg = QUALITY[settings.quality] || QUALITY.high;
  const pr = Math.min(window.devicePixelRatio || 1, cfg.pixelRatio);
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h);
  if (env.composer && env.composer.setPixelRatio) env.composer.setPixelRatio(pr);
  if (env.resize) env.resize(w, h);
}
window.addEventListener('resize', resize);

function start() {
  if (running) return;
  running = true;
  hintTimer = 0;
  menu.closeSettings();
  hud.hideScreen();
  input.requestLock();
  if (audio.unlock) audio.unlock();
}

function triggerWin() {
  if (won) return;
  won = true;
  if (document.exitPointerLock) document.exitPointerLock();
  hud.showScreen('Tree Cleared', 'Every target is down. The canopy is yours.', 'Press Enter to play again');
  if (audio.win) audio.win();
}
// Win detection must not depend on the next animation frame: on very slow software
// renderers (or a hidden tab) rAF can stall right after the last target goes down.
setInterval(() => {
  if (running && !won && targets.remaining === 0) triggerWin();
}, 120);

const screenEl = document.getElementById('screen');
if (screenEl) {
  screenEl.addEventListener('click', (e) => {
    if (running || won) return;
    // menu buttons, the settings panel and its controls handle their own clicks
    const t = e.target;
    if (t && t.closest && t.closest('#menu-play, #menu-settings, #settings-panel, button, input, label, .switch')) return;
    start();
  });
}
canvas.addEventListener('click', () => {
  if (!running) start();
  else if (!input.locked) input.requestLock();
});

window.addEventListener('keydown', (e) => {
  if (won && e.code === 'Enter') location.reload();
});

// ------------------------------------------------------------------ menu scene (idle glider + slow camera)
const menuState = {
  mode: 'idle', speed: 0, grounded: true, vy: 0, sprintBlend: 0, aiming: false,
  shooting: false, dead: false, hurt: 0, gliding: false, climbing: false, sprinting: false, reloading: false,
};
const _camRight = new THREE.Vector3();
const _lookAt = new THREE.Vector3();
// The menu camera sits on the sun side of the glider and looks away from the sunrise:
// the glider is front-lit, the old tree is the backdrop, and the sky is not in view.
// The offset blends the sun direction with the tangent of the start bough so the
// camera hangs in open air beside the branch instead of sitting inside it.
const menuSun = new THREE.Vector3(env.sunDir.x, 0, env.sunDir.z).normalize();
const menuDir = (() => {
  const p = world.playerStart;
  const rl = Math.hypot(p.x, p.z) || 1;
  const rx = p.x / rl, rz = p.z / rl;       // outward from the trunk
  const tx = -rz, tz = rx;                  // tangent to the bough
  // pick the tangent side that still keeps the camera on the sun side (front-lit glider)
  const sgn = (menuSun.x * tx + menuSun.z * tz) >= 0 ? 1 : -1;
  const v = new THREE.Vector3(menuSun.x * 0.55 + tx * 0.85 * sgn, 0, menuSun.z * 0.55 + tz * 0.85 * sgn).normalize();
  return v;
})();
// the camera's right vector (used to slide the glider right of centre)
const menuSide = new THREE.Vector3(menuDir.z, 0, -menuDir.x);
let menuFovSet = false;

function updateMenuScene(dt, time) {
  const p = world.playerStart;
  const sway = Math.sin(time * 0.27);
  const bob = Math.sin(time * 0.41);
  const outD = 2.22 + sway * 0.1;
  const sideD = 0.25 + sway * 0.45;
  const offX = menuDir.x * outD + menuSide.x * sideD;
  const offZ = menuDir.z * outD + menuSide.z * sideD;
  // the glider turns to face the camera with a small 3/4 head turn
  const facing = Math.atan2(offX, offZ) + 0.42;

  // the glider waits on its branch, idling and looking around
  character.root.position.copy(p);
  character.root.rotation.y = facing + Math.sin(time * 0.24) * 0.08;
  animator.update(dt, menuState);
  world.update(dt, time);
  targets.update(dt, time);
  env.update(dt, time, menuState);

  camera.position.set(p.x + offX, p.y + 1.32 + bob * 0.04, p.z + offZ);
  camera.up.set(0, 1, 0);
  camera.lookAt(p.x, p.y + 0.58, p.z);
  camera.updateMatrixWorld(true);
  // shift the look target to the camera's left so the glider sits right of centre
  _camRight.setFromMatrixColumn(camera.matrixWorld, 0);
  _lookAt.set(p.x - _camRight.x * 0.74, p.y + 0.62, p.z - _camRight.z * 0.74);
  camera.lookAt(_lookAt);
  if (!menuFovSet || Math.abs(camera.fov - 40) > 0.01) {
    camera.fov = 40;
    camera.updateProjectionMatrix();
    menuFovSet = true;
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const time = now / 1000;

  if (running && !won) {
    // user settings applied live: look sensitivity and Y inversion scale raw mouse deltas
    if (settings.sensitivity !== 1) {
      input.dx *= settings.sensitivity;
      input.dy *= settings.sensitivity;
    }
    if (settings.invertY) input.dy = -input.dy;

    const pstate = player.update(dt, input, time);
    const cstate = combat.update(dt, time, pstate, input);
    pstate.reloading = cstate.reloading;
    animator.update(dt, pstate);
    world.update(dt, time);
    env.update(dt, time, pstate);
    effects.update(dt);
    targets.update(dt, time);

    // audio hooks from controller events / state edges (procedural sounds live in AudioFX)
    const ev = player.events;
    if (ev.jumped && audio.jump) audio.jump();
    if (ev.landed && audio.land) audio.land();
    if (ev.grabbed && audio.climb) audio.climb();
    ev.jumped = 0; ev.landed = 0;
    if (pstate.gliding !== prevGliding && audio.glide) audio.glide(pstate.gliding);
    if (pstate.sprinting !== prevSprinting && audio.sprintWind) audio.sprintWind(pstate.sprinting);
    prevGliding = pstate.gliding;
    prevSprinting = pstate.sprinting;

    hintTimer += dt;
    const hint = hintTimer < 9
      ? (pstate.grounded && !pstate.climbing && pstate.speed < 2.5
        ? 'Shift sprint · Space jump / glide · E climb · Click shoot'
        : (pstate.gliding ? 'Steer with mouse or A / D · hold Space to glide, release to tuck' : ''))
      : '';

    hud.update({
      health: pstate.health,
      maxHealth: pstate.maxHealth,
      glide: pstate.glide,
      speedFX: pstate.sprintBlend,
      ammo: cstate.ammo,
      ammoMax: cstate.ammoMax,
      weapon: cstate.weaponName,
      weaponIndex: cstate.weaponIndex,
      targetsLeft: targets.remaining,
      targetsTotal: targets.targets.length,
      aiming: pstate.aiming,
      gliding: pstate.gliding,
      sprinting: pstate.sprinting,
      hint: hint,
      reloading: cstate.reloading,
    });

    if (targets.remaining === 0) {
      triggerWin();
    }
    input.endFrame();
  } else if (!running && !won) {
    // main menu: live 3D scene with the idle glider behind the animated menu
    updateMenuScene(dt, time);
  }
  env.render();
  frameCount++;
}
requestAnimationFrame(frame);

// debug / test handle (read-only use; no gameplay depends on it)
window.__game = {
  THREE, renderer, scene, camera, input, env, world, character, animator, player, effects, targets, audio, hud, combat, menu,
  get settings() { return settings; },
  applySettings,
  get state() { return player.state; },
  get frames() { return frameCount; },
  get running() { return running; },
  get won() { return won; },
  start,
};
