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

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  if (env.resize) env.resize(w, h);
}
window.addEventListener('resize', resize);

function start() {
  running = true;
  hintTimer = 0;
  hud.hideScreen();
  input.requestLock();
  if (audio.unlock) audio.unlock();
}

hud.showScreen(
  'Sugar Glider Tree',
  'WASD move · Shift sprint · Space jump, hold to glide · E climb · Mouse aim, click shoot · R reload · 1 / 2 guns',
  'Click to play'
);
const screenEl = document.getElementById('screen');
if (screenEl) screenEl.addEventListener('click', start);
canvas.addEventListener('click', () => {
  if (!running) start();
  else if (!input.locked) input.requestLock();
});

window.addEventListener('keydown', (e) => {
  if (won && e.code === 'Enter') location.reload();
});

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const time = now / 1000;

  if (running && !won) {
    const pstate = player.update(dt, input, time);
    animator.update(dt, pstate);
    const cstate = combat.update(dt, time, pstate, input);
    world.update(dt, time);
    env.update(dt, time, pstate);
    effects.update(dt);
    targets.update(dt, time);

    // audio hooks from controller events / state edges (procedural sounds live in B's AudioFX)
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
      won = true;
      if (document.exitPointerLock) document.exitPointerLock();
      hud.showScreen('Tree Cleared', 'Every target is down. The canopy is yours.', 'Press Enter to play again');
      if (audio.win) audio.win();
    }
    input.endFrame();
  }
  env.render();
  frameCount++;
}
requestAnimationFrame(frame);

// debug / test handle (read-only use; no gameplay depends on it)
window.__game = {
  THREE, renderer, scene, camera, input, env, world, character, animator, player, effects, targets, audio, hud, combat,
  get state() { return player.state; },
  get frames() { return frameCount; },
  get running() { return running; },
  get won() { return won; },
  start,
};
