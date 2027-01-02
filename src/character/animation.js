/**
 * Procedural animation for the sugar glider (polish round).
 *
 * SugarGliderAnimator.update(dt, state) poses the rig only. It never moves
 * character.root.position (the PlayerController owns movement).
 *
 * state (from the player controller):
 *   { mode, speed, grounded, gliding, climbing, sprinting, sprintBlend,
 *     aiming, shooting, reloading, hurt, dead, vy, yaw }
 * Optional extras: state.shotCount (incremented by CombatSystem on every shot),
 * state.climbSpeed, state.mantling, state.reloading. All are optional and guarded.
 */
import * as THREE from 'three';
import { clamp, damp, lerp } from '../core/util.js';
import { poseIdle, poseWalk, poseSprint, poseJump, poseFall, poseGlide, poseClimb, poseDead } from './poses.js';
import { EAR_REST } from './model.js';

/**
 * Rigged GLB state -> clip name table (the one place to edit clip mapping).
 * Clip names are the ones inside assets/models/sugar-glider-rigged.glb.
 * "standBiped" is the upright standing pose, which is the Idle clip.
 */
export const GLB_CLIP_TABLE = {
  idle: 'Idle',
  standBiped: 'Idle',
  walk: 'Walk',      // walk / run
  sprint: 'Sprint',
  jump: 'Jump',
  fall: 'Fall',
  glide: 'Glide',
  climb: 'Climb',
  land: 'Land',
  aim: 'Aim',
  shoot: 'Shoot',
  reload: 'Reload',
  flinch: 'Flinch',
  dead: 'Death',
};
// States that play once and hold the last pose (the rest loop).
const GLB_ONCE = new Set(['jump', 'land', 'shoot', 'reload', 'flinch', 'dead']);

const KEYS = [
  'hips_y', 'hips_z', 'hips_rx', 'hips_ry', 'hips_rz',
  'torso_rx', 'torso_ry', 'torso_rz',
  'head_rx', 'head_ry', 'head_rz',
  'earL_rx', 'earL_rz', 'earR_rx', 'earR_rz',
  'armL_x', 'armL_y', 'armL_z', 'armR_x', 'armR_y', 'armR_z',
  'foreL_x', 'foreL_y', 'foreL_z', 'foreR_x', 'foreR_y', 'foreR_z',
  'handL_x', 'handL_z', 'handR_x', 'handR_z',
  'legL_x', 'legL_z', 'legR_x', 'legR_z',
  'shinL_x', 'shinR_x', 'footL_x', 'footR_x',
  'tailPitch', 'tailCurl', 'tailAmp', 'tailSpeed', 'tailYaw',
  'membraneSag', 'membraneFlutter',
];
const N_KEYS = KEYS.length;

function makePose() {
  const p = {};
  for (const k of KEYS) p[k] = 0;
  return p;
}
function zeroPose(p) {
  for (let i = 0; i < N_KEYS; i++) p[KEYS[i]] = 0;
}
function smooth01(x) {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

export class SugarGliderAnimator {
  constructor(character) {
    this.character = character;
    this.rig = character.rig;
    this.t = 0;
    this.walkPhase = 0;
    this.sprintPhase = 0;
    this.climbPhase = 0;

    // mode weights (current / target)
    this.w = { idle: 1, walk: 0, sprint: 0, jump: 0, fall: 0, glide: 0, climb: 0, dead: 0 };
    this.wt = { idle: 1, walk: 0, sprint: 0, jump: 0, fall: 0, glide: 0, climb: 0, dead: 0 };

    this._t = makePose();
    this._acc = new Float32Array(N_KEYS);
    this._out = new Float32Array(N_KEYS);
    this._idx = {};
    for (let i = 0; i < N_KEYS; i++) this._idx[KEYS[i]] = i;

    // overlay timers / springs
    this.flinch = 0;
    this.land = 0;
    this.mantle = 0;
    this.recoil = 0;
    this.recoilVel = 0;
    this.aimHold = 0;
    this.smgBlend = 0;
    this.reloadBlend = 0;
    this.blinkTimer = 2.2;
    this.blinkT = 0;
    this.blink = 1;

    // edge detection
    this.prevHurt = false;
    this.prevGrounded = true;
    this.prevVy = 0;
    this.prevClimbing = false;
    this.prevShooting = false;
    this.lastShotCount = 0;
    this.wasDead = false;
    this.respawn = 0;

    this.state = { mode: 'idle', speed: 0, grounded: true, vy: 0, sprintBlend: 0, aiming: false, shooting: false, dead: false };
    this._apply(0, 0);

    // rigged GLB clip playback
    this.glbBound = false;
    this.glbActions = null;
    this.glbDurations = null;
    this.glbAction = null;
    this.glbName = '';
    this.oneShotName = '';
    this.oneShotUntil = 0;
    this.gPrevGrounded = true;
    this.gPrevVy = 0;
    this.gPrevClimbing = false;
    this.gPrevHurt = false;
    this.gPrevReloading = false;
    this.gPrevShooting = false;
    this.gLastShotCount = 0;
  }

  /** Trigger a recoil kick (also triggered automatically by shooting state). */
  kick(strength = 1) {
    this.recoilVel += 16 * strength;
  }

  /** Optional explicit ledge-mantle trigger (auto-detected too). */
  triggerMantle() {
    this.mantle = 1;
  }

  update(dt, state) {
    if (!state) state = this.state;
    this.state = state;
    if (this.character.usingGLB && this.character.glb) {
      this._updateClips(dt, state);
      return;
    }
    dt = Math.min(Math.max(dt || 0, 0), 0.05);
    this.t += dt;
    const t = this.t;

    const mode = state.mode || 'idle';
    const grounded = !!state.grounded;
    const speed = Math.max(0, state.speed || 0);
    const vy = state.vy || 0;
    const hurt = !!state.hurt;
    const dead = !!state.dead || mode === 'dead';
    const climbing = !!state.climbing || mode === 'climb';
    const gliding = (!!state.gliding || mode === 'glide') && !grounded && !climbing && !dead;
    const sprinting = !!state.sprinting;
    const sprintBlend = clamp(state.sprintBlend !== undefined ? state.sprintBlend : (sprinting || mode === 'sprint' ? 1 : 0), 0, 1);

    // ---------------------------------------------------------------- events
    if (hurt && !this.prevHurt) this.flinch = 1;
    this.prevHurt = hurt;
    if (state.mantling) this.mantle = 1;

    if (!this.prevGrounded && grounded) {
      if (this.prevClimbing) {
        this.mantle = 1;
      } else if (this.prevVy < -2.2) {
        this.land = clamp(-this.prevVy / 9, 0.3, 1);
      }
    }
    if (dead && !this.wasDead) {
      this.land = 0;
      this.flinch = 0;
    }
    if (!dead && this.wasDead) this.respawn = 1;
    this.wasDead = dead;
    this.prevGrounded = grounded;
    this.prevVy = vy;
    this.prevClimbing = climbing;

    // shooting: kick on every new shot, hold aim pose briefly
    const sc = state.shotCount;
    if (sc !== undefined) {
      if (sc > this.lastShotCount) {
        const n = Math.min(sc - this.lastShotCount, 3);
        this.kick(Math.min(1.4, 0.8 + 0.25 * n));
        this.aimHold = 0.85;
      }
      this.lastShotCount = sc;
    } else if (state.shooting && !this.prevShooting) {
      this.kick(1);
      this.aimHold = 0.85;
    }
    this.prevShooting = !!state.shooting;
    if (state.aiming) this.aimHold = Math.max(this.aimHold, 0.3);
    this.aimHold = Math.max(0, this.aimHold - dt);

    // timers
    this.flinch = Math.max(0, this.flinch - dt / 0.42);
    this.land = Math.max(0, this.land - dt / 0.34);
    this.mantle = Math.max(0, this.mantle - dt / 0.55);
    this.respawn = Math.max(0, this.respawn - dt / 0.4);

    // reload blend (combat tells main.js, main forwards state.reloading)
    const reloading = !!state.reloading && !dead;
    this.reloadBlend = damp(this.reloadBlend, reloading ? 1 : 0, reloading ? 14 : 9, dt);

    // recoil spring
    this.recoilVel += (-this.recoil * 220 - this.recoilVel * 24) * dt;
    this.recoil += this.recoilVel * dt;
    if (this.recoil > 2.2) this.recoil = 2.2;

    // blink: quick close, short hold, easy open
    this.blinkTimer -= dt;
    if (this.blinkT > 0) {
      this.blinkT = Math.max(0, this.blinkT - dt);
      const p = 1 - this.blinkT / 0.16;
      this.blink = p < 0.45 ? lerp(1, 0.06, smooth01(p / 0.45)) : lerp(0.06, 1, smooth01((p - 0.45) / 0.55));
    } else if (this.blinkTimer <= 0) {
      this.blinkT = 0.16;
      this.blinkTimer = 2.0 + Math.random() * 3.4;
      this.blink = 1;
    } else {
      this.blink = 1;
    }

    // weapon blend for the support hand
    const smgTarget = this.character.weaponKind === 'smg' ? 1 : 0;
    this.smgBlend = damp(this.smgBlend, smgTarget, 12, dt);

    // ---------------------------------------------------------------- weights
    const wt = this.wt;
    wt.idle = wt.walk = wt.sprint = wt.jump = wt.fall = wt.glide = wt.climb = wt.dead = 0;
    if (dead) wt.dead = 1;
    else if (climbing) wt.climb = 1;
    else if (gliding) wt.glide = 1;
    else if (!grounded) {
      if (vy > 0.6 || mode === 'jump') wt.jump = 1;
      else wt.fall = 1;
    } else {
      const walkBlend = clamp(speed / 0.8, 0, 1);
      wt.sprint = sprintBlend;
      wt.walk = walkBlend * (1 - sprintBlend);
      wt.idle = Math.max(0, 1 - wt.sprint - wt.walk);
    }
    const w = this.w;
    for (const k of ['idle', 'walk', 'sprint', 'jump', 'fall', 'glide', 'climb', 'dead']) {
      w[k] = damp(w[k], wt[k], k === 'dead' ? 7.5 : 11, dt);
    }

    // phases (speed-matched strides)
    const climbSpeed = state.climbSpeed !== undefined ? Math.abs(state.climbSpeed) : 1.4;
    this.walkPhase += dt * Math.max(0.55, speed) * 7.4;
    this.sprintPhase += dt * (3.4 + speed * 1.75);
    this.climbPhase += dt * (2.4 + climbSpeed * 2.6);
    if (this.walkPhase > Math.PI * 400) this.walkPhase -= Math.PI * 400;
    if (this.sprintPhase > Math.PI * 400) this.sprintPhase -= Math.PI * 400;
    if (this.climbPhase > Math.PI * 400) this.climbPhase -= Math.PI * 400;

    // ---------------------------------------------------------------- blend poses
    const acc = this._acc;
    acc.fill(0);
    let sum = 0;
    const T = this._t;
    const add = (weight) => {
      if (weight <= 0.0005) return;
      sum += weight;
      for (let i = 0; i < N_KEYS; i++) acc[i] += T[KEYS[i]] * weight;
    };

    if (w.idle > 0.002) { zeroPose(T); poseIdle(T, t); add(w.idle); }
    if (w.walk > 0.002) { zeroPose(T); poseWalk(T, this.walkPhase, t); add(w.walk); }
    if (w.sprint > 0.002) { zeroPose(T); poseSprint(T, this.sprintPhase, t); add(w.sprint); }
    if (w.jump > 0.002) { zeroPose(T); poseJump(T, t); add(w.jump); }
    if (w.fall > 0.002) { zeroPose(T); poseFall(T, t); add(w.fall); }
    if (w.glide > 0.002) { zeroPose(T); poseGlide(T, t); add(w.glide); }
    if (w.climb > 0.002) { zeroPose(T); poseClimb(T, this.climbPhase, t); add(w.climb); }
    if (w.dead > 0.002) { zeroPose(T); poseDead(T, t); add(w.dead); }
    if (sum <= 0) return;
    const inv = 1 / sum;
    const out = this._out;
    for (let i = 0; i < N_KEYS; i++) out[i] = damp(out[i], acc[i] * inv, 26, dt);

    // ---------------------------------------------------------------- apply
    this._apply(dt, state);
  }

  // ------------------------------------------------------------------ rigged GLB clip playback
  _bindGlb(glb) {
    this.glbActions = glb.actions;
    this.glbDurations = glb.durations;
    this.glbAction = null;
    this.glbName = '';
    this.oneShotName = '';
    this.oneShotUntil = 0;
    this.glbBound = true;
  }

  _playClip(name, fade, restart) {
    const actions = this.glbActions;
    if (!actions) return;
    const action = actions[GLB_CLIP_TABLE[name]];
    if (!action) return;
    if (action === this.glbAction && !restart) return;
    const once = GLB_ONCE.has(name);
    const prev = this.glbAction;
    action.reset();
    action.enabled = true;
    action.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    action.clampWhenFinished = once;
    action.setEffectiveTimeScale(1);
    action.setEffectiveWeight(1);
    action.play();
    if (prev && prev !== action) {
      if (fade > 0) action.crossFadeFrom(prev, fade, false);
      else prev.stop();
    }
    this.glbAction = action;
    this.glbName = name;
  }

  _startOneShot(name, fade = 0.08) {
    const dur = (this.glbDurations && this.glbDurations[GLB_CLIP_TABLE[name]]) || 0.3;
    this.oneShotName = name;
    this.oneShotUntil = this.t + dur;
    this._playClip(name, fade, true);
  }

  _updateClips(dt, state) {
    const glb = this.character.glb;
    if (!this.glbBound || this.glbActions !== glb.actions) this._bindGlb(glb);
    dt = Math.min(Math.max(dt || 0, 0), 0.05);
    this.t += dt;
    const now = this.t;

    const mode = state.mode || 'idle';
    const grounded = !!state.grounded;
    const speed = Math.max(0, state.speed || 0);
    const vy = state.vy || 0;
    const hurt = !!state.hurt;
    const dead = !!state.dead || mode === 'dead';
    const climbing = !!state.climbing || mode === 'climb';
    const gliding = (!!state.gliding || mode === 'glide') && !grounded && !climbing && !dead;
    const sprinting = !!state.sprinting || mode === 'sprint';
    const sprintBlend = clamp(state.sprintBlend !== undefined ? state.sprintBlend : (sprinting ? 1 : 0), 0, 1);
    const reloading = !!state.reloading && grounded && !dead && !climbing;

    // ------------------------------------------------------------ events -> one-shot clips
    if (hurt && !this.gPrevHurt && !dead) this._startOneShot('flinch');
    if (!this.gPrevGrounded && grounded && !this.gPrevClimbing && this.gPrevVy < -2.2 && !dead) {
      this._startOneShot('land');
    }
    if (reloading && !this.gPrevReloading) this._startOneShot('reload', 0.12);
    const sc = state.shotCount;
    if (sc !== undefined) {
      if (sc > this.gLastShotCount && !dead && !climbing) this._startOneShot('shoot');
      this.gLastShotCount = sc;
    } else if (state.shooting && !this.gPrevShooting && !dead && !climbing) {
      this._startOneShot('shoot');
    }
    this.gPrevHurt = hurt;
    this.gPrevGrounded = grounded;
    this.gPrevVy = vy;
    this.gPrevClimbing = climbing;
    this.gPrevReloading = reloading;
    this.gPrevShooting = !!state.shooting;

    // ------------------------------------------------------------ pick the state
    const oneShot = this.oneShotName && now < this.oneShotUntil;
    let want;
    if (dead) want = 'dead';
    else if (oneShot && this.oneShotName === 'flinch') want = 'flinch';
    else if (climbing) want = 'climb';
    else if (gliding) want = 'glide';
    else if (!grounded) want = (mode === 'jump' || vy > 0.6) ? 'jump' : 'fall';
    else if (oneShot && this.oneShotName === 'land') want = 'land';
    else if (oneShot && this.oneShotName === 'reload') want = 'reload';
    else if (reloading) want = 'reload';
    else if (oneShot && this.oneShotName === 'shoot') want = 'shoot';
    else if (state.aiming) want = 'aim';
    else if (sprintBlend > 0.5 || sprinting) want = 'sprint';
    else if (speed > 0.6 || mode === 'walk') want = 'walk';
    else want = 'idle';

    this._playClip(want, want === 'dead' ? 0.12 : 0.18, false);

    // ------------------------------------------------------------ speed-match loops
    const act = this.glbAction;
    if (act) {
      if (this.glbName === 'walk') act.setEffectiveTimeScale(clamp(speed / 4.2, 0.55, 1.8));
      else if (this.glbName === 'sprint') act.setEffectiveTimeScale(clamp(speed / 8.0, 0.7, 1.6));
      else if (this.glbName === 'climb') {
        const cs = state.climbSpeed !== undefined ? Math.abs(state.climbSpeed) : 1.4;
        act.setEffectiveTimeScale(clamp(cs / 1.6, 0.6, 1.8));
      }
    }
    glb.mixer.update(dt);
  }

  // ------------------------------------------------------------------ rig write
  _apply(dt, state) {
    const rig = this.rig;
    const out = this._out;
    const I = this._idx;
    const t = this.t;
    const P = (name) => out[I[name]];

    rig.hips.position.y = this.character.baseHipsY + P('hips_y');
    rig.hips.position.z = P('hips_z');
    rig.hips.rotation.set(P('hips_rx'), P('hips_ry'), P('hips_rz'));
    rig.torso.rotation.set(P('torso_rx'), P('torso_ry'), P('torso_rz'));
    rig.head.rotation.set(P('head_rx'), P('head_ry'), P('head_rz'));

    const twitch = Math.sin(t * 0.9) > 0.95 ? Math.sin(t * 40) * 0.1 : 0;
    rig.earL.rotation.set(EAR_REST.x + P('earL_rx'), EAR_REST.y, EAR_REST.z + P('earL_rz') + twitch);
    rig.earR.rotation.set(EAR_REST.x + P('earR_rx'), -EAR_REST.y, -EAR_REST.z + P('earR_rz') - twitch * 0.6);

    rig.armL.rotation.set(P('armL_x'), P('armL_y'), P('armL_z'));
    rig.armR.rotation.set(P('armR_x'), P('armR_y'), P('armR_z'));
    rig.foreArmL.rotation.set(P('foreL_x'), P('foreL_y'), P('foreL_z'));
    rig.foreArmR.rotation.set(P('foreR_x'), P('foreR_y'), P('foreR_z'));
    rig.handL.rotation.set(P('handL_x'), 0, P('handL_z'));
    rig.handR.rotation.set(P('handR_x'), 0, P('handR_z'));

    rig.legL.rotation.set(P('legL_x'), 0, P('legL_z'));
    rig.legR.rotation.set(P('legR_x'), 0, P('legR_z'));
    rig.shinL.rotation.x = P('shinL_x');
    rig.shinR.rotation.x = P('shinR_x');
    rig.footL.rotation.x = P('footL_x');
    rig.footR.rotation.x = P('footR_x');

    // ---------------------------------------------------------------- overlays
    const wDead = this.w.dead;

    // landing squash
    if (this.land > 0.001) {
      const w = this.land * this.land;
      rig.hips.position.y -= 0.14 * w;
      rig.hips.rotation.x += 0.2 * w;
      rig.torso.rotation.x += 0.18 * w;
      rig.head.rotation.x -= 0.22 * w;
      rig.legL.rotation.x -= 0.55 * w; rig.legR.rotation.x -= 0.55 * w;
      rig.shinL.rotation.x += 1.0 * w; rig.shinR.rotation.x += 1.0 * w;
      rig.footL.rotation.x -= 0.42 * w; rig.footR.rotation.x -= 0.42 * w;
      rig.armL.rotation.z += 0.55 * w; rig.armR.rotation.z -= 0.55 * w;
      rig.armL.rotation.x -= 0.24 * w; rig.armR.rotation.x -= 0.24 * w;
      rig.earL.rotation.z += 0.18 * w; rig.earR.rotation.z -= 0.18 * w;
    }
    // hit flinch
    if (this.flinch > 0.001) {
      const w = this.flinch * this.flinch * (3 - 2 * this.flinch) * (1 - wDead);
      rig.torso.rotation.x -= 0.32 * w;
      rig.torso.rotation.z += 0.15 * w;
      rig.hips.rotation.z += 0.1 * w;
      rig.head.rotation.x += 0.32 * w;
      rig.head.rotation.z -= 0.13 * w;
      rig.armL.rotation.z += 0.48 * w; rig.armL.rotation.x -= 0.36 * w;
      rig.armR.rotation.z -= 0.22 * w; rig.armR.rotation.x -= 0.16 * w;
      rig.earL.rotation.z += 0.34 * w; rig.earR.rotation.z -= 0.34 * w;
      rig.earL.rotation.x += 0.28 * w; rig.earR.rotation.x += 0.28 * w;
    }
    // climb over ledge (mantle pulse)
    if (this.mantle > 0.001) {
      const w = smooth01(Math.sin(Math.min(1, 1 - this.mantle) * Math.PI));
      const k = w * (1 - wDead);
      rig.hips.position.y += 0.05 * k;
      rig.hips.rotation.x = lerp(rig.hips.rotation.x, 0.32, k);
      rig.torso.rotation.x = lerp(rig.torso.rotation.x, 0.5, k);
      rig.head.rotation.x = lerp(rig.head.rotation.x, -0.5, k);
      rig.armL.rotation.x = lerp(rig.armL.rotation.x, -1.25, k); rig.armR.rotation.x = lerp(rig.armR.rotation.x, -1.25, k);
      rig.armL.rotation.z = lerp(rig.armL.rotation.z, 0.44, k); rig.armR.rotation.z = lerp(rig.armR.rotation.z, -0.44, k);
      rig.foreArmL.rotation.x = lerp(rig.foreArmL.rotation.x, -0.15, k); rig.foreArmR.rotation.x = lerp(rig.foreArmR.rotation.x, -0.15, k);
      rig.foreArmL.rotation.z = lerp(rig.foreArmL.rotation.z, 0.1, k); rig.foreArmR.rotation.z = lerp(rig.foreArmR.rotation.z, -0.1, k);
      rig.legL.rotation.x = lerp(rig.legL.rotation.x, -1.3, k); rig.legR.rotation.x = lerp(rig.legR.rotation.x, -0.75, k);
      rig.legL.rotation.z = lerp(rig.legL.rotation.z, 0.3, k); rig.legR.rotation.z = lerp(rig.legR.rotation.z, -0.3, k);
      rig.shinL.rotation.x = lerp(rig.shinL.rotation.x, 1.55, k); rig.shinR.rotation.x = lerp(rig.shinR.rotation.x, 1.15, k);
      rig.footL.rotation.x = lerp(rig.footL.rotation.x, 0.5, k); rig.footR.rotation.x = lerp(rig.footR.rotation.x, 0.5, k);
    }
    // respawn: stretch up out of the dead pose
    if (this.respawn > 0.001) {
      const k = smooth01(this.respawn);
      rig.hips.rotation.z *= k;
      rig.hips.position.y = lerp(rig.hips.position.y, this.character.baseHipsY + out[I.hips_y], k);
    }

    // reload: gun arm dips in, support hand goes to the magazine and pulls it, head looks down
    if (this.reloadBlend > 0.001) {
      const rw = smooth01(this.reloadBlend) * (1 - wDead);
      const pulse = Math.sin(t * 9.0);
      rig.torso.rotation.x = lerp(rig.torso.rotation.x, 0.2, rw * 0.7);
      rig.torso.rotation.y = lerp(rig.torso.rotation.y, 0.16, rw * 0.6);
      rig.head.rotation.x = lerp(rig.head.rotation.x, 0.34, rw * 0.8);
      rig.head.rotation.y = lerp(rig.head.rotation.y, 0.14, rw * 0.6);
      rig.armR.rotation.x = lerp(rig.armR.rotation.x, -0.64 + pulse * 0.03, rw);
      rig.armR.rotation.y = lerp(rig.armR.rotation.y, 0.12, rw);
      rig.armR.rotation.z = lerp(rig.armR.rotation.z, 0.2, rw);
      rig.foreArmR.rotation.x = lerp(rig.foreArmR.rotation.x, -1.18, rw);
      rig.foreArmR.rotation.y = lerp(rig.foreArmR.rotation.y, 0.16, rw);
      rig.foreArmR.rotation.z = lerp(rig.foreArmR.rotation.z, -0.1, rw);
      rig.handR.rotation.x = lerp(rig.handR.rotation.x, 0.5, rw);
      rig.armL.rotation.x = lerp(rig.armL.rotation.x, -0.82 + pulse * 0.14, rw);
      rig.armL.rotation.y = lerp(rig.armL.rotation.y, 0.34, rw);
      rig.armL.rotation.z = lerp(rig.armL.rotation.z, -0.56 + pulse * 0.08, rw);
      rig.foreArmL.rotation.x = lerp(rig.foreArmL.rotation.x, -0.9 - pulse * 0.2, rw);
      rig.foreArmL.rotation.y = lerp(rig.foreArmL.rotation.y, 0.34, rw);
      rig.foreArmL.rotation.z = lerp(rig.foreArmL.rotation.z, -0.34, rw);
      rig.earL.rotation.z += 0.1 * rw; rig.earR.rotation.z -= 0.1 * rw;
    }

    // aim / shoot pose (overlay on torso, head, arms)
    const aimW = smooth01(clamp(this.aimHold / 0.22, 0, 1)) * (1 - wDead) * (1 - this.reloadBlend * 0.85);
    if (aimW > 0.001) {
      const smg = this.smgBlend;
      const airSpread = clamp(this.w.glide + this.w.fall + this.w.jump, 0, 1);
      const support = smg * (1 - airSpread);
      rig.torso.rotation.y = lerp(rig.torso.rotation.y, 0.26, aimW);
      rig.torso.rotation.x = lerp(rig.torso.rotation.x, 0.06, aimW * 0.8);
      rig.head.rotation.y = lerp(rig.head.rotation.y, -0.24, aimW);
      rig.head.rotation.x = lerp(rig.head.rotation.x, -0.05, aimW * 0.8);

      const armRx = lerp(-1.5, -1.32, smg);
      const armRz = lerp(0.17, 0.1, smg);
      rig.armR.rotation.x = lerp(rig.armR.rotation.x, armRx, aimW);
      rig.armR.rotation.y = lerp(rig.armR.rotation.y, -0.24, aimW);
      rig.armR.rotation.z = lerp(rig.armR.rotation.z, armRz, aimW);
      rig.foreArmR.rotation.x = lerp(rig.foreArmR.rotation.x, lerp(-0.1, -0.34, smg), aimW);
      rig.foreArmR.rotation.y = lerp(rig.foreArmR.rotation.y, 0.08, aimW);
      rig.foreArmR.rotation.z = lerp(rig.foreArmR.rotation.z, -0.04, aimW);
      rig.handR.rotation.x = lerp(rig.handR.rotation.x, 0.12, aimW);
      rig.handR.rotation.z = lerp(rig.handR.rotation.z, 0, aimW);

      if (support > 0.001) {
        const sw = aimW * support;
        rig.armL.rotation.x = lerp(rig.armL.rotation.x, -1.3, sw);
        rig.armL.rotation.y = lerp(rig.armL.rotation.y, 0.28, sw);
        rig.armL.rotation.z = lerp(rig.armL.rotation.z, -0.42, sw);
        rig.foreArmL.rotation.x = lerp(rig.foreArmL.rotation.x, -0.55, sw);
        rig.foreArmL.rotation.y = lerp(rig.foreArmL.rotation.y, 0.3, sw);
        rig.foreArmL.rotation.z = lerp(rig.foreArmL.rotation.z, -0.32, sw);
      }
    }
    // recoil kick on top of the aim pose
    if (Math.abs(this.recoil) > 0.0005) {
      const r = this.recoil;
      rig.armR.rotation.x -= 0.2 * r;
      rig.foreArmR.rotation.x -= 0.12 * r;
      rig.torso.rotation.x -= 0.05 * r;
      rig.head.rotation.x += 0.04 * r;
    }

    // ---------------------------------------------------------------- tail wave
    const tail = rig.tail;
    const n = tail.length;
    const amp = P('tailAmp');
    const spd = P('tailSpeed');
    const curl = P('tailCurl');
    const pitch = P('tailPitch');
    const yaw = P('tailYaw');
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      const seg = tail[i];
      const wave = Math.sin(t * spd - i * 0.62) * amp * (0.3 + 0.7 * f);
      seg.rotation.x = (i === 0 ? pitch + curl * 0.55 : curl) + wave;
      seg.rotation.y = (i === 0 ? yaw : Math.sin(t * spd * 0.8 - i * 0.5) * amp * 0.5);
      seg.rotation.z = Math.cos(t * spd * 0.7 - i * 0.45) * amp * 0.18;
    }

    // ---------------------------------------------------------------- eyes
    const eyeOpen = Math.max(0.06, this.blink * lerp(1, 0.05, wDead));
    rig.eyeL.scale.y = eyeOpen;
    rig.eyeR.scale.y = eyeOpen;

    // ---------------------------------------------------------------- membranes
    const sag = P('membraneSag');
    const flutter = P('membraneFlutter');
    if (this.character.updateMembranes) this.character.updateMembranes(t, flutter, sag);
  }
}
