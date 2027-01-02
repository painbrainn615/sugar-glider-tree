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
import { clamp, damp, lerp, angleDelta } from '../core/util.js';
import { poseIdle, poseWalk, poseSprint, poseJump, poseFall, poseGlide, poseClimb, poseDead } from './poses.js';
import { EAR_REST } from './model.js';
import { PLAYER_TUNING } from '../player/controller.js';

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
// Looping clips that live in the base blend tree.
const GLB_LOOP_KEYS = ['idle', 'walk', 'sprint', 'fall', 'glide', 'climb', 'aim'];
// Blend lambdas (damped, frame-rate independent).
const GLB_FADE_BASE = 11;
const GLB_FADE_ONE_IN = 20;
const GLB_FADE_ONE_OUT = 10;
// Sane timeScale limits for speed-matched loops.
const GLB_TS_LIMITS = {
  walk: [0.45, 1.75],
  sprint: [0.5, 1.6],
  climb: [0.45, 1.8],
  glide: [0.75, 1.3],
  fall: [0.6, 1.35],
};
// Per-cycle stride length is derived from the authored clip speed and clip duration:
// stride = authoredSpeed * duration, so timeScale = groundSpeed * duration / stride.
const GLB_AUTHORED_SPEED = {
  walk: PLAYER_TUNING.WALK_SPEED,
  sprint: PLAYER_TUNING.SPRINT_SPEED,
  climb: PLAYER_TUNING.CLIMB_SPEED,
  glide: PLAYER_TUNING.GLIDE_SPEED,
};

// Scratch objects for the character-space additive rotation helper (no per-frame allocations).
const _euler = new THREE.Euler();
const _qDelta = new THREE.Quaternion();
const _qParent = new THREE.Quaternion();
const _qParentInv = new THREE.Quaternion();
const _qLocal = new THREE.Quaternion();

function clipSide(low) {
  if (/(^|[._\- ])l($|[._\- ])|left/.test(low)) return 'L';
  if (/(^|[._\- ])r($|[._\- ])|right/.test(low)) return 'R';
  const c = low.replace(/[^a-z0-9]/g, '');
  if (!c.includes('tail') && /l$/.test(c)) return 'L';
  if (!c.includes('tail') && /r$/.test(c)) return 'R';
  return '';
}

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

    // rigged GLB clip playback (layered weights + procedural secondary motion)
    this.glbBound = false;
    this.glbActions = null;
    this.glbDurations = null;
    this.glbAction = null;
    this.glbName = '';
    this.glbBase = [];
    this.glbBaseByKey = {};
    this.glbOnes = {};
    this.glbOne = null;
    this.glbOneName = '';
    this.glbOneUntil = 0;
    this.glbTargetWeights = {};
    this.glbBones = null;
    this.glbRest = null;
    this.glbStop = null;
    this.glbHolder = null;
    this.glbBaseScale = null;
    this.glbBasePos = null;
    this.glbPrevYaw = null;
    this.glbPrevSpeed = 0;
    this.glbTurnRate = 0;
    this.glbAccel = 0;
    this.glbPhase = 0;
    this.glbSquash = 0;
    this.glbJumpSpring = 0;
    this.glbAlive = 1;
    this.glbRoll = 0;
    this.glbPitch = 0;
    this.glbHeadYaw = 0;
    this.glbHeadPitch = 0;
    this.glbAimBlend = 0;
    this.glbTimeScales = {};
    this.gPrevGrounded = true;
    this.gPrevVy = 0;
    this.gPrevClimbing = false;
    this.gPrevHurt = false;
    this.gPrevReloading = false;
    this.gPrevShooting = false;
    this.gPrevDead = false;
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
  // Layered blend tree: looping base clips (idle/walk/sprint/fall/glide/climb/aim) keep
  // running at weight 0 and are crossfaded with damped manual weights, so switching
  // never resets a clip to frame 0. One-shot clips override the base and fade back out.
  _bindGlb(glb) {
    this.glbActions = glb.actions;
    this.glbDurations = glb.durations || {};
    this.glbAction = null;
    this.glbName = '';
    this.glbOneName = '';
    this.glbOneUntil = 0;
    this.glbBase = [];
    this.glbBaseByKey = {};
    this.glbOnes = {};
    this.glbOne = null;
    this.glbTargetWeights = {};
    for (const k of GLB_LOOP_KEYS) this.glbTargetWeights[k] = 0;

    const actions = glb.actions || {};
    const findAction = (key) => actions[GLB_CLIP_TABLE[key]] || null;

    // Looping base clips: always playing, weight starts at 0 except idle.
    for (const key of GLB_LOOP_KEYS) {
      const act = findAction(key);
      if (!act) continue;
      act.reset();
      act.enabled = true;
      act.setLoop(THREE.LoopRepeat, Infinity);
      act.clampWhenFinished = false;
      act.setEffectiveTimeScale(1);
      act.setEffectiveWeight(0);
      act.play();
      const entry = { key, act, weight: key === 'idle' ? 1 : 0, scaledWeight: key === 'idle' ? 1 : 0, ts: 1, dur: act.getClip().duration || 1 };
      this.glbBase.push(entry);
      this.glbBaseByKey[key] = entry;
    }
    if (this.glbBaseByKey.idle) {
      this.glbBaseByKey.idle.weight = 1;
      this.glbBaseByKey.idle.act.setEffectiveWeight(1);
      this.glbAction = this.glbBaseByKey.idle.act;
      this.glbName = 'idle';
    }

    // One-shot clips: prepared but not played until triggered.
    for (const key of GLB_ONCE) {
      const act = findAction(key);
      if (!act) continue;
      act.reset();
      act.enabled = true;
      act.setLoop(THREE.LoopOnce, 1);
      act.clampWhenFinished = true;
      act.setEffectiveTimeScale(1);
      act.setEffectiveWeight(0);
      this.glbOnes[key] = { key, act, weight: 0, dur: act.getClip().duration || 0.3 };
    }

    // Bone roles for the procedural layer + rest quats to reset before the mixer runs.
    // Character-space rotations are measured up to the holder (so any armature axis
    // conversion inside the GLB is included and +Z stays forward, +Y stays up).
    this.glbStop = glb.holder || glb.model;
    this.glbHolder = glb.holder;
    if (glb.holder) {
      this.glbBaseScale = glb.holder.scale.clone();
      this.glbBasePos = glb.holder.position.clone();
    }
    this.glbBones = this._classifyGlbBones(glb.model);
    this.glbRest = new Map();
    const addRest = (b) => { if (b && !this.glbRest.has(b)) this.glbRest.set(b, b.quaternion.clone()); };
    if (this.glbBones) {
      addRest(this.glbBones.hips); addRest(this.glbBones.head); addRest(this.glbBones.neck);
      for (const b of this.glbBones.spine) addRest(b);
      for (const b of this.glbBones.tail) addRest(b);
      for (const s of ['L', 'R']) {
        addRest(this.glbBones.ears[s]); addRest(this.glbBones.shoulders[s]);
        addRest(this.glbBones.upperArms[s]); addRest(this.glbBones.foreArms[s]);
      }
    }
    this.glbPrevYaw = null;
    this.glbPrevSpeed = 0;
    this.glbTurnRate = 0;
    this.glbAccel = 0;
    this.glbPhase = 0;
    this.glbSquash = 0;
    this.glbJumpSpring = 0;
    this.glbAlive = 1;
    this.glbRoll = 0;
    this.glbPitch = 0;
    this.glbHeadYaw = 0;
    this.glbHeadPitch = 0;
    this.glbAimBlend = 0;
    this.glbBound = true;
  }

  _classifyGlbBones(model) {
    const roles = {
      hips: null, head: null, neck: null, spine: [], tail: [],
      ears: { L: null, R: null }, shoulders: { L: null, R: null },
      upperArms: { L: null, R: null }, foreArms: { L: null, R: null },
    };
    if (!model || !model.traverse) return roles;
    const all = [];
    model.traverse((o) => {
      if (o !== model && o.name && !o.isMesh && !o.isSkinnedMesh) all.push(o);
    });
    const depth = (o) => { let d = 0; let p = o.parent; while (p && p !== model) { d++; p = p.parent; } return d; };
    for (const o of all) {
      const low = o.name.toLowerCase();
      const c = low.replace(/[^a-z0-9]/g, '');
      if (!c) continue;
      const side = clipSide(low);
      if (c.includes('tail')) { roles.tail.push(o); continue; }
      if (c.startsWith('ear')) {
        if (side === 'L' && !roles.ears.L) roles.ears.L = o;
        else if (side === 'R' && !roles.ears.R) roles.ears.R = o;
        continue;
      }
      if (c.includes('shoulder') || c.includes('clavicle')) {
        if (side === 'L' && !roles.shoulders.L) roles.shoulders.L = o;
        else if (side === 'R' && !roles.shoulders.R) roles.shoulders.R = o;
        continue;
      }
      if (c.includes('hand')) continue; // hands stay on the clips
      if (c.includes('forearm') || c.includes('lowerarm') || c.includes('elbow')) {
        if (side === 'L' && !roles.foreArms.L) roles.foreArms.L = o;
        else if (side === 'R' && !roles.foreArms.R) roles.foreArms.R = o;
        continue;
      }
      if (c.includes('arm') || c.includes('upperarm')) {
        if (side === 'L' && !roles.upperArms.L) roles.upperArms.L = o;
        else if (side === 'R' && !roles.upperArms.R) roles.upperArms.R = o;
        continue;
      }
      if (c.includes('head') && !c.includes('forehead')) {
        if (!roles.head) roles.head = o;
        continue;
      }
      if (c.includes('neck')) { if (!roles.neck) roles.neck = o; continue; }
      if (c.includes('hip') || c.includes('pelvis')) { if (!roles.hips) roles.hips = o; continue; }
      if (c.includes('spine') || c.includes('chest') || c.includes('torso')) { roles.spine.push(o); continue; }
    }
    roles.tail.sort((a, b) => depth(a) - depth(b));
    if (roles.tail.length > 12) roles.tail.length = 12;
    roles.spine.sort((a, b) => depth(a) - depth(b));
    if (roles.spine.length > 4) roles.spine.length = 4;
    if (!roles.hips) {
      for (const o of all) {
        const c = o.name.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (c === 'root' || c === 'rootbone') { roles.hips = o; break; }
      }
    }
    if (!roles.hips) roles.hips = all.find((o) => depth(o) === 1) || null;
    return roles;
  }

  /** Rotate a bone by (dx pitch, dy yaw, dz roll) in character space (+Z forward, +Y up). */
  _addCharRot(bone, dx, dy, dz) {
    if (!bone) return;
    if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) < 1e-5) return;
    _euler.set(dx, dy, dz, 'YXZ');
    _qDelta.setFromEuler(_euler);
    // Parent rotation in character space, using the current (already modified) locals.
    _qParent.identity();
    const stack = [];
    let p = bone.parent;
    const stop = this.glbStop;
    while (p && p !== stop) { stack.push(p); p = p.parent; }
    for (let i = stack.length - 1; i >= 0; i--) _qParent.multiply(stack[i].quaternion);
    _qParentInv.copy(_qParent).invert();
    _qLocal.copy(_qParentInv).multiply(_qDelta).multiply(_qParent);
    bone.quaternion.premultiply(_qLocal);
  }

  _baseWeight(key) {
    const e = this.glbBaseByKey[key];
    return e ? e.scaledWeight : 0;
  }

  _strideTimeScale(key, speed) {
    const e = this.glbBaseByKey[key];
    const lim = GLB_TS_LIMITS[key];
    if (!e || !lim) return 1;
    const dur = e.dur > 1e-4 ? e.dur : 1;
    const authored = GLB_AUTHORED_SPEED[key] || 1;
    // One clip cycle covers strideLength = authoredSpeed * duration metres.
    const strideLength = Math.max(authored * dur, 1e-4);
    const raw = (speed * dur) / strideLength;
    return clamp(raw, lim[0], lim[1]);
  }

  _triggerOneShot(key) {
    const entry = this.glbOnes && this.glbOnes[key];
    if (!entry) return;
    const cur = this.glbOne;
    // Already playing this one-shot: let it play through instead of snapping to frame 0.
    if (cur && cur.entry === entry && !cur.fading) return;
    entry.act.reset();
    entry.act.enabled = true;
    entry.act.setLoop(THREE.LoopOnce, 1);
    entry.act.clampWhenFinished = true;
    entry.act.setEffectiveTimeScale(1);
    entry.act.play();
    const dur = this.glbDurations[GLB_CLIP_TABLE[key]] || entry.dur || 0.3;
    this.glbOne = { key, entry, dur, fading: false };
    this.glbOneName = key;
  }

  _updateClips(dt, state) {
    const glb = this.character.glb;
    if (!this.glbBound || this.glbActions !== glb.actions) this._bindGlb(glb);
    dt = Math.min(Math.max(dt || 0, 0), 0.05);
    this.t += dt;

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
    if (hurt && !this.gPrevHurt && !dead) this._triggerOneShot('flinch');
    if (!this.gPrevGrounded && grounded && !this.gPrevClimbing && this.gPrevVy < -2.2 && !dead) {
      this._triggerOneShot('land');
      this.glbSquash = clamp(-this.gPrevVy / 11, 0.35, 1);
    }
    if (dead && !this.gPrevDead) this._triggerOneShot('dead');
    // Jump: any upward launch (ground jump or coyote-time jump). Walking off an edge
    // has vy <= 0 and falls straight into the Fall clip instead.
    if (!dead && vy > 1.0 && this.gPrevVy <= 0.5) {
      if (this.glbOne && this.glbOne.key === 'jump' && !this.glbOne.fading) { /* already jumping */ }
      else {
        this._triggerOneShot('jump');
        this.glbJumpSpring = 1;
      }
    }
    if (reloading && !this.gPrevReloading) this._triggerOneShot('reload');
    const sc = state.shotCount;
    if (sc !== undefined) {
      if (sc > this.gLastShotCount && !dead && !climbing) this._triggerOneShot('shoot');
      this.gLastShotCount = sc;
    } else if (state.shooting && !this.gPrevShooting && !dead && !climbing) {
      this._triggerOneShot('shoot');
    }
    this.gPrevHurt = hurt;
    this.gPrevGrounded = grounded;
    this.gPrevVy = vy;
    this.gPrevClimbing = climbing;
    this.gPrevReloading = reloading;
    this.gPrevShooting = !!state.shooting;
    this.gPrevDead = dead;

    // ------------------------------------------------------------ one-shot weight targets
    const one = this.glbOne;
    if (one) {
      if (one.key === 'dead') {
        if (!dead) one.fading = true;
      } else if (!one.fading) {
        const act = one.entry.act;
        let ended = act.time >= one.dur - 1e-3;
        if (one.key === 'reload' && !reloading) ended = true;
        if (one.key === 'jump' && (gliding || grounded)) ended = true;
        if (ended) one.fading = true;
      }
    }
    let totalOne = 0;
    for (const key in this.glbOnes) {
      const e = this.glbOnes[key];
      const target = (one && one.key === key && !one.fading) ? 1 : 0;
      const lambda = target > e.weight ? GLB_FADE_ONE_IN : GLB_FADE_ONE_OUT;
      e.weight = damp(e.weight, target, lambda, dt);
      if (e.weight < 0.0005 && target === 0) e.weight = 0;
      totalOne += e.weight;
    }
    if (totalOne > 1) {
      for (const key in this.glbOnes) this.glbOnes[key].weight /= totalOne;
      totalOne = 1;
    }
    if (one && one.fading && one.entry.weight < 0.01) {
      this.glbOne = null;
      this.glbOneName = '';
    }
    const baseScale = Math.max(0, 1 - totalOne);

    // ------------------------------------------------------------ base blend targets
    this.glbAimBlend = damp(this.glbAimBlend, state.aiming ? 1 : 0, 10, dt);
    const t = this.glbTargetWeights;
    for (const k of GLB_LOOP_KEYS) t[k] = 0;
    if (dead) {
      // Death one-shot is the only pose.
    } else if (climbing) {
      t.climb = 1;
    } else if (gliding) {
      t.glide = 1;
    } else if (!grounded) {
      t.fall = 1;
    } else {
      const wb = clamp((speed - 0.25) / 1.1, 0, 1);
      const walkBlend = wb * wb * (3 - 2 * wb);
      const sp = clamp(sprintBlend, 0, 1);
      const idleW = 1 - walkBlend;
      const walkW = walkBlend * (1 - sp);
      const sprintW = walkBlend * sp;
      const aimW = this.glbAimBlend * (speed > 0.6 ? 0.45 : 1);
      const loco = 1 - aimW;
      t.aim = aimW;
      t.idle = idleW * loco;
      t.walk = walkW * loco;
      t.sprint = sprintW * loco;
    }
    // Normalize over clips that actually exist in this GLB.
    let targetSum = 0;
    for (const e of this.glbBase) targetSum += t[e.key] || 0;
    if (targetSum <= 1e-5) {
      if (this.glbBaseByKey.idle) t.idle = 1;
      else if (this.glbBase.length) t[this.glbBase[0].key] = 1;
      targetSum = 1;
    }
    let baseSum = 0;
    for (const e of this.glbBase) {
      const target = (t[e.key] || 0) / targetSum;
      e.weight = damp(e.weight, target, GLB_FADE_BASE, dt);
      baseSum += e.weight;
    }
    const invBase = baseSum > 1e-5 ? 1 / baseSum : 0;
    for (const e of this.glbBase) {
      e.scaledWeight = e.weight * invBase * baseScale;
      e.act.setEffectiveWeight(e.scaledWeight);
    }
    for (const key in this.glbOnes) {
      const e = this.glbOnes[key];
      e.act.setEffectiveWeight(e.weight);
    }
    // Track the dominant clip for debugging / old gated reads.
    let domKey = ''; let domW = 0;
    for (const e of this.glbBase) if (e.scaledWeight > domW) { domW = e.scaledWeight; domKey = e.key; }
    if (one && one.entry.weight > domW) { domKey = one.key; domW = one.entry.weight; }
    this.glbName = domKey;
    this.glbAction = domKey && this.glbBaseByKey[domKey] ? this.glbBaseByKey[domKey].act : (domKey && this.glbOnes[domKey] ? this.glbOnes[domKey].act : this.glbAction);

    // ------------------------------------------------------------ speed-matched timeScales
    const climbSpeed = state.climbSpeed !== undefined
      ? Math.abs(state.climbSpeed)
      : (climbing ? PLAYER_TUNING.CLIMB_SPEED : 0);
    const ts = this.glbTimeScales;
    ts.walk = this._strideTimeScale('walk', speed);
    ts.sprint = this._strideTimeScale('sprint', speed);
    ts.climb = this._strideTimeScale('climb', climbing ? climbSpeed : 0);
    ts.glide = this._strideTimeScale('glide', gliding ? speed : PLAYER_TUNING.GLIDE_SPEED);
    const fallLim = GLB_TS_LIMITS.fall;
    ts.fall = clamp(Math.abs(vy) / 6, fallLim[0], fallLim[1]);
    ts.idle = 1;
    ts.aim = 1;
    for (const e of this.glbBase) {
      const v = ts[e.key] !== undefined ? ts[e.key] : 1;
      e.ts = v;
      e.act.setEffectiveTimeScale(v);
    }

    // ------------------------------------------------------------ procedural damped state
    const yaw = state.yaw || 0;
    if (this.glbPrevYaw === null) this.glbPrevYaw = yaw;
    if (dt > 1e-5) {
      const rawTurn = clamp(angleDelta(this.glbPrevYaw, yaw) / dt, -8, 8);
      const rawAcc = clamp((speed - this.glbPrevSpeed) / dt, -30, 30);
      this.glbTurnRate = damp(this.glbTurnRate, rawTurn, 10, dt);
      this.glbAccel = damp(this.glbAccel, rawAcc, 8, dt);
    }
    this.glbPrevYaw = yaw;
    this.glbPrevSpeed = speed;
    this.glbSquash = damp(this.glbSquash, 0, 9, dt);
    this.glbJumpSpring = damp(this.glbJumpSpring, 0, 11, dt);
    this.glbAlive = damp(this.glbAlive, dead ? 0 : 1, 8, dt);

    // Stride phase follows the blended clip cadence (cycles/sec * 2π).
    const walkE = this.glbBaseByKey.walk, sprintE = this.glbBaseByKey.sprint, climbE = this.glbBaseByKey.climb;
    let cadence = 0;
    if (walkE) cadence += walkE.scaledWeight * (walkE.ts / Math.max(walkE.dur, 1e-3));
    if (sprintE) cadence += sprintE.scaledWeight * (sprintE.ts / Math.max(sprintE.dur, 1e-3));
    if (climbE) cadence += climbE.scaledWeight * (climbE.ts / Math.max(climbE.dur, 1e-3));
    this.glbPhase += dt * cadence * Math.PI * 2;
    if (this.glbPhase > Math.PI * 2000) this.glbPhase -= Math.PI * 2000;

    // ------------------------------------------------------------ restore rest pose, run the mixer
    if (this.glbRest) {
      for (const [bone, q] of this.glbRest) bone.quaternion.copy(q);
    }
    if (this.glbHolder && this.glbBaseScale) {
      this.glbHolder.scale.copy(this.glbBaseScale);
      this.glbHolder.position.copy(this.glbBasePos);
    }
    glb.mixer.update(dt);

    // ------------------------------------------------------------ procedural secondary motion
    this._applyGlbSecondary(dt, state, {
      speed, vy, yaw, grounded, gliding, climbing, dead, sprintBlend,
      deadWeight: one && one.key === 'dead' ? one.entry.weight : 0,
    });
  }

  _applyGlbSecondary(dt, state, info) {
    const bones = this.glbBones;
    if (!bones) return;
    const alive = this.glbAlive;
    if (alive <= 0.001) return;
    const t = this.t;
    const speed = info.speed;
    const vy = info.vy;
    const speedFactor = clamp(speed / PLAYER_TUNING.WALK_SPEED, 0, 1.25);
    const wIdle = this._baseWeight('idle');
    const wWalk = this._baseWeight('walk');
    const wSprint = this._baseWeight('sprint');
    const wFall = this._baseWeight('fall');
    const wGlide = this._baseWeight('glide');
    const wClimb = this._baseWeight('climb');
    const wAim = this._baseWeight('aim');
    const airW = clamp(wGlide + wFall, 0, 1);
    const groundW = clamp(wIdle + wWalk + wSprint + wAim, 0, 1);

    // --- body lean into turns and acceleration ---
    const turnLean = clamp(-this.glbTurnRate * (0.035 + 0.045 * speedFactor + 0.05 * airW), -0.22, 0.22);
    const accelPitch = clamp(this.glbAccel * 0.011, -0.11, 0.13) * (groundW * 0.85 + 0.25);
    const airPitch = clamp(-vy * 0.018, -0.16, 0.2) * airW;
    const targetRoll = turnLean * (groundW * 0.9 + airW * 1.15 + 0.15) * alive;
    const targetPitch = (accelPitch + airPitch) * alive;
    this.glbRoll = damp(this.glbRoll, targetRoll, 6, dt);
    this.glbPitch = damp(this.glbPitch, targetPitch, 7, dt);

    if (bones.hips) {
      this._addCharRot(bones.hips, this.glbPitch * 0.65, clamp(this.glbTurnRate * 0.025, -0.06, 0.06) * airW * alive, this.glbRoll * 0.75);
    }
    const nSpine = bones.spine.length;
    for (let i = 0; i < nSpine; i++) {
      const f = 1 / Math.max(1, nSpine);
      this._addCharRot(bones.spine[i], this.glbPitch * 0.22 * f, 0, this.glbRoll * 0.22 * f);
    }

    // --- vertical bob synced to stride + landing squash + jump stretch (holder space) ---
    const bobAmp = (wWalk * 0.016 + wSprint * 0.032 + wClimb * 0.008) * alive;
    const bob = bobAmp * (0.5 - 0.5 * Math.cos(this.glbPhase * 2));
    if (this.glbHolder && this.glbBaseScale) {
      const sq = this.glbSquash * 0.055 * alive;
      const js = this.glbJumpSpring * 0.035 * alive;
      const sy = 1 - sq + js;
      const sxz = 1 + sq * 0.5 - js * 0.4;
      this.glbHolder.scale.set(this.glbBaseScale.x * sxz, this.glbBaseScale.y * sy, this.glbBaseScale.z * sxz);
      this.glbHolder.position.set(this.glbBasePos.x, this.glbBasePos.y + bob, this.glbBasePos.z);
    }

    // --- head stabilization and look toward movement direction ---
    let lookYaw = 0;
    const vel = state.velocity;
    if (vel && speed > 0.8) {
      const sy = Math.sin(info.yaw), cy = Math.cos(info.yaw);
      const forward = vel.x * sy + vel.z * cy;
      const lateral = vel.x * cy - vel.z * sy;
      const aimLook = wAim > 0.15 ? wAim : 0;
      lookYaw = clamp(Math.atan2(lateral, Math.max(0.6, forward)), -0.7, 0.7) * 0.35 * aimLook;
    }
    this.glbHeadYaw = damp(this.glbHeadYaw, lookYaw * alive, 6, dt);
    const headTargetPitch = clamp(-vy * 0.01, -0.12, 0.16) * airW * alive;
    this.glbHeadPitch = damp(this.glbHeadPitch, headTargetPitch, 6, dt);
    if (bones.head) {
      this._addCharRot(bones.head, -this.glbPitch * 0.35 + this.glbHeadPitch, this.glbHeadYaw, -this.glbRoll * 0.45);
    }
    if (bones.neck) {
      this._addCharRot(bones.neck, -this.glbPitch * 0.12, this.glbHeadYaw * 0.3, -this.glbRoll * 0.15);
    }

    // --- lagging tail sway (chain lags behind turns, speed and glide) ---
    const tail = bones.tail;
    const nTail = tail.length;
    if (nTail > 0) {
      const baseYaw = clamp(-this.glbTurnRate * 0.055, -0.16, 0.16);
      const waveAmp = (0.018 + 0.028 * speedFactor + 0.03 * airW) * alive;
      const omega = 3.2 + speedFactor * 3.0 + airW * 1.4;
      for (let i = 0; i < nTail; i++) {
        const f = (i + 1) / nTail;
        const lag = Math.sin(omega * t - i * 0.55) * waveAmp * (0.35 + 0.65 * f);
        const lagPitch = Math.sin(omega * 0.8 * t - i * 0.5 + 1.3) * waveAmp * 0.45;
        const yaw = (baseYaw * (0.35 + 0.65 * f) + lag) * 0.55;
        this._addCharRot(tail[i], lagPitch * 0.55 - this.glbPitch * 0.06, yaw, Math.cos(omega * 0.6 * t - i * 0.45) * waveAmp * 0.12);
      }
    }

    // --- idle life: breathing, shoulder / upper-arm sway, ear twitches ---
    if (wIdle > 0.01) {
      const iw = wIdle * alive;
      const br = Math.sin(t * 1.6);
      const sway = Math.sin(t * 0.9 + 0.5);
      for (const b of bones.spine) this._addCharRot(b, br * 0.012 * iw, 0, 0);
      const shL = bones.shoulders.L, shR = bones.shoulders.R;
      if (shL) this._addCharRot(shL, br * 0.02 * iw, 0, sway * 0.025 * iw);
      if (shR) this._addCharRot(shR, br * 0.02 * iw, 0, -sway * 0.025 * iw);
      const armL = bones.upperArms.L, armR = bones.upperArms.R;
      if (armL) this._addCharRot(armL, sway * 0.03 * iw + br * 0.012 * iw, 0, sway * 0.018 * iw);
      if (armR) this._addCharRot(armR, -sway * 0.03 * iw + br * 0.012 * iw, 0, -sway * 0.018 * iw);
      const twitch = (Math.sin(t * 0.9) > 0.95 ? Math.sin(t * 44) * 0.07 : 0) * iw;
      if (bones.ears.L) this._addCharRot(bones.ears.L, Math.sin(t * 1.3) * 0.03 * iw, 0, Math.sin(t * 1.1 + 0.4) * 0.04 * iw + twitch);
      if (bones.ears.R) this._addCharRot(bones.ears.R, -Math.sin(t * 1.3 + 0.5) * 0.03 * iw, 0, -Math.sin(t * 1.1 + 0.9) * 0.04 * iw - twitch * 0.7);
    }

    // --- landing squash bend + jump weight shift on the body ---
    if (this.glbSquash > 0.002 || this.glbJumpSpring > 0.002) {
      const sq = this.glbSquash * alive;
      const js = this.glbJumpSpring * alive;
      if (bones.hips) this._addCharRot(bones.hips, sq * 0.1 - js * 0.08, 0, 0);
      if (bones.head) this._addCharRot(bones.head, -sq * 0.14 + js * 0.06, 0, 0);
      const bend = sq * 0.12 - js * 0.06;
      for (const b of bones.spine) this._addCharRot(b, bend * 0.3, 0, 0);
    }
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
