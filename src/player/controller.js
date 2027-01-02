/**
 * Player controller and third-person camera (owned by Agent A).
 *
 * new PlayerController({ camera, input, world, character, env })
 *  - camera-relative WASD, smooth acceleration / turning, Shift sprint (all fours)
 *  - Space jump, hold Space in the air to glide (steer with A/D or mouse), release to tuck
 *  - E grabs the trunk or a branch ledge; climb up/down/sideways, mantle over onto the top
 *  - fall reset: hard landings on the forest floor hurt and respawn at the last branch
 *  - over-the-shoulder aim camera on right mouse, camera collision against trunk / boughs
 *
 * The controller owns character.root position and rotation.y (forward = +Z).
 * update(dt, input, time) returns the shared playerState object (no per-frame allocations).
 */
import * as THREE from 'three';
import { clamp, lerp, damp, angleDelta } from '../core/util.js';

const GRAVITY = 22;
const JUMP_V = 8.4;
const WALK_SPEED = 5.4;
const SPRINT_SPEED = 9.2;
const AIM_SPEED = 3.3;
const GLIDE_SPEED = 10.6;
const GLIDE_FLARE = 8.4;
const GLIDE_TUCK = 12.0;
const GLIDE_SINK = -1.5;
const CLIMB_SPEED = 3.2;
const MOUSE_SENS = 0.0022;
const TRUNK_CLEAR = 0.4;
const HARD_LANDING = 11.5;
const PLAYER_RADIUS = 0.34;
const PLAYER_HEIGHT = 1.55;
const STEP_UP = 0.55;

function dampAngle(a, b, lambda, dt) {
  return a + angleDelta(a, b) * (1 - Math.exp(-lambda * dt));
}

export class PlayerController {
  constructor({ camera, input, world, character, env }) {
    this.camera = camera;
    this.input = input;
    this.world = world;
    this.character = character;
    this.env = env || null;

    this.pos = new THREE.Vector3().copy(world.playerStart);
    this.vel = new THREE.Vector3();
    this.yaw = world.playerStartYaw || 0;
    this.camYaw = this.yaw;
    this.camPitch = 0.34;
    this.baseFov = 62;
    this.fov = this.baseFov;
    this.camDistCur = 4.9;
    this.pixelNoise = 0;

    // shared state object returned by update() and read by animator / combat / HUD
    this.state = {
      position: this.pos, velocity: this.vel, yaw: this.yaw, mode: 'idle', speed: 0, vy: 0,
      grounded: true, gliding: false, climbing: false, climbSpeed: 0, sprinting: false, sprintBlend: 0,
      aiming: false, shooting: false, health: 100, maxHealth: 100, glide: 1, hurt: 0, dead: false,
    };

    // status
    this.grounded = true;
    this.gliding = false;
    this.climbing = false;
    this.sprinting = false;
    this.sprintBlend = 0;
    this.climbSpeed = 0;
    this.aiming = false;
    this.onSurface = 'branch';
    this.onSurfaceIndex = 0;
    this.coyote = 0.12;
    this.glideMeter = 1;
    this.health = 100;
    this.maxHealth = 100;
    this.hurtTimer = 0;
    this.dead = false;
    this.deadTimer = 0;
    this.respawnTimer = 0;
    this.safeTimer = 0.3;
    this.airTime = 0;
    this.lastImpact = 0;
    this.events = { landed: 0, jumped: 0, hurt: 0, respawned: 0, grabbed: 0, dropped: 0 };

    this.lastSafe = new THREE.Vector3().copy(world.playerStart);
    this.lastSafeYaw = this.yaw;

    // climbing sub-state
    this.climbMode = null;
    this.climb = {
      angle: 0, y: 0, branch: 0, nx: 0, nz: 0, climbN: 0, sx: 0, sz: 0, cx: 0, cz: 0,
      topY: 0, hw: 0, dirx: 0, dirz: 0,
    };
    // mantle transition
    this.mantle = {
      active: false, t: 0, dur: 0.4, arc: 0.4,
      fromX: 0, fromY: 0, fromZ: 0, toX: 0, toY: 0, toZ: 0, fromYaw: 0, toYaw: 0,
    };

    // scratch (reused every frame, never allocated in update)
    this.groundOut = { y: 0, kind: 'none', index: 0 };
    this.grabOut = { ok: false, branch: 0, i: 0, cx: 0, cz: 0, topY: 0, hw: 0, nx: 0, nz: 0, dirx: 0, dirz: 0 };
    this.mantleOut = { ok: false, x: 0, y: 0, z: 0, yaw: 0 };
    this.climbOut = { x: 0, z: 0, y: 0, hw: 0, d2: 0, i: 0, t: 0 };
    this.look = new THREE.Vector3(this.pos.x, this.pos.y + 0.96, this.pos.z);

    this._syncVisuals();
    this.updateCamera(0.016, 0);
  }

  /* ------------------------------------------------------------ helpers */

  rememberSafe() {
    this.lastSafe.set(this.pos.x, this.pos.y, this.pos.z);
    this.lastSafeYaw = this.yaw;
  }

  damage(amount) {
    if (this.dead || amount <= 0) return;
    this.health = Math.max(0, this.health - amount);
    this.hurtTimer = Math.max(this.hurtTimer, 0.9);
    this.events.hurt++;
    if (this.health <= 0) {
      this.dead = true;
      this.deadTimer = 1.6;
      this.gliding = false;
      this.sprinting = false;
      this.events.landed = 0;
    }
  }

  respawn() {
    this.pos.copy(this.lastSafe);
    this.vel.set(0, 0, 0);
    this.grounded = true;
    this.gliding = false;
    this.climbing = false;
    this.climbMode = null;
    this.mantle.active = false;
    this.dead = false;
    this.deadTimer = 0;
    this.respawnTimer = 0;
    this.yaw = this.lastSafeYaw;
    this.camYaw = this.lastSafeYaw;
    this.camPitch = 0.34;
    this.camDistCur = 4.9;
    if (this.health <= 0) this.health = this.maxHealth;
    this.health = Math.max(this.health, Math.floor(this.maxHealth * 0.6));
    this.hurtTimer = Math.max(this.hurtTimer, 0.7);
    this.glideMeter = Math.max(this.glideMeter, 0.65);
    this.onSurface = 'branch';
    this.safeTimer = 0.3;
    this.events.respawned++;
  }

  /** Fill outOrigin / outDir with the camera aim ray (for shooting). */
  getAimRay(outOrigin, outDir) {
    outOrigin.copy(this.camera.position);
    this.camera.getWorldDirection(outDir);
    return outDir;
  }

  /** Trunk surface radius at climb angle (atan2(x, z)) and height, matching the rendered geometry. */
  trunkClimbRadius(angle, y) {
    const w = this.world;
    if (w.trunkSurfaceRadius) {
      // trunk geometry uses theta = atan2(z, x); the climb angle is atan2(x, z)
      return w.trunkSurfaceRadius(Math.PI / 2 - angle, y);
    }
    return w.trunkRadiusAt(clamp(y, 0, w.trunkTop));
  }

  /* ------------------------------------------------------------ climbing */

  tryGrab() {
    const w = this.world;
    // 1) trunk: within reach of the bark surface
    const trTop = w.trunkTop;
    if (this.pos.y < w.crownY - 0.35) {
      const angle = Math.atan2(this.pos.x, this.pos.z);
      const tr = this.trunkClimbRadius(angle, clamp(this.pos.y, 0, trTop));
      const radial = Math.hypot(this.pos.x, this.pos.z);
      if (this.pos.y >= -0.01 && radial < tr + 1.05 && radial > tr - 1.5) {
        const c = this.climb;
        c.angle = angle;
        c.y = clamp(this.pos.y, 0.12, w.crownY - 1.02);
        this.climbing = true;
        this.climbMode = 'trunk';
        this.grounded = false;
        this.gliding = false;
        this.sprinting = false;
        this.mantle.active = false;
        this.vel.set(0, 0, 0);
        const r = this.trunkClimbRadius(c.angle, c.y) + 0.3;
        this.pos.set(Math.sin(c.angle) * r, c.y, Math.cos(c.angle) * r);
        this.events.grabbed++;
        return true;
      }
    }
    // 2) branch ledge while airborne
    if (!this.grounded && w.findBranchGrab(this.pos.x, this.pos.y, this.pos.z, this.grabOut)) {
      const g = this.grabOut, c = this.climb;
      c.branch = g.branch; c.nx = g.nx; c.nz = g.nz; c.climbN = 0;
      c.sx = g.cx; c.sz = g.cz; c.cx = g.cx; c.cz = g.cz; c.topY = g.topY; c.hw = g.hw;
      c.dirx = g.dirx; c.dirz = g.dirz;
      this.climbing = true;
      this.climbMode = 'branch';
      this.grounded = false;
      this.gliding = false;
      this.sprinting = false;
      this.vel.set(0, 0, 0);
      this.pos.set(g.cx + g.nx * (g.hw + 0.4), g.topY - 1.05, g.cz + g.nz * (g.hw + 0.4));
      this.yaw = Math.atan2(-g.nx, -g.nz);
      this.events.grabbed++;
      return true;
    }
    return false;
  }

  startMantle(tx, ty, tz, tyaw, dur, arc) {
    const m = this.mantle;
    m.active = true; m.t = 0; m.dur = dur; m.arc = arc;
    m.fromX = this.pos.x; m.fromY = this.pos.y; m.fromZ = this.pos.z;
    m.toX = tx; m.toY = ty; m.toZ = tz;
    m.fromYaw = this.yaw; m.toYaw = tyaw;
    this.vel.set(0, 0, 0);
    this.coyote = 0.12;
  }

  releaseClimb(vx, vy, vz) {
    this.climbing = false;
    this.climbMode = null;
    this.climbSpeed = 0;
    this.grounded = false;
    this.gliding = false;
    this.vel.set(vx, vy, vz);
    this.coyote = 0;
    this.airTime = 0;
    this.events.dropped++;
  }

  updateClimb(dt, ix, iz, wantJump) {
    const w = this.world, c = this.climb, out = this.mantleOut;

    if (this.climbMode === 'trunk') {
      const prevY = c.y;
      const prevAngle = c.angle;
      c.y += iz * CLIMB_SPEED * dt;
      const topLimit = w.crownY - 1.02;
      c.y = clamp(c.y, 0.12, topLimit);
      const r = this.trunkClimbRadius(c.angle, clamp(c.y, 0, w.trunkTop)) + 0.3;
      const angSpeed = 2.7 / Math.max(1.5, r);
      c.angle += ix * angSpeed * dt;
      // actual surface speed (vertical + around the trunk) feeds the climb clip timeScale
      if (dt > 0) {
        this.climbSpeed = Math.hypot((c.y - prevY) / dt, Math.abs(c.angle - prevAngle) * r / dt);
      }
      this.pos.set(Math.sin(c.angle) * r, c.y, Math.cos(c.angle) * r);
      this.yaw = dampAngle(this.yaw, c.angle + Math.PI, 14, dt);
      this.vel.set(0, 0, 0);
      this.grounded = false;
      this.glideMeter = Math.min(1, this.glideMeter + dt * 0.6);

      if (wantJump) {
        this.releaseClimb(Math.sin(c.angle) * 2.4, 0.6, Math.cos(c.angle) * 2.4);
        return;
      }
      if (iz > 0) {
        w.findTrunkMantle(c.angle, c.y, out);
        if (out.ok) this.startMantle(out.x, out.y, out.z, out.yaw, 0.44, 0.5);
      } else if (iz < 0 && c.y <= 0.125) {
        // reached the forest floor: hop off
        this.releaseClimb(Math.sin(c.angle) * 1.4, 0, Math.cos(c.angle) * 1.4);
      }
      return;
    }

    // branch ledge grab
    const q = this.climbOut;
    if (ix !== 0) {
      const move = ix * 1.9 * dt;
      w.branchClosest(c.branch, c.sx + c.dirx * move, c.sz + c.dirz * move, q);
      const anchored = Math.abs(q.x - (c.sx + c.dirx * move)) + Math.abs(q.z - (c.sz + c.dirz * move)) < 0.2;
      if (anchored) {
        // keep the grab side perpendicular to the local tangent
        const l = Math.hypot(c.dirx, c.dirz) || 1;
        let tx = c.dirx, tz = c.dirz;
        const i = Math.min(this.world.branches[c.branch].n - 2, q.i);
        const br = this.world.branches[c.branch];
        tx = br.x[i + 1] - br.x[i]; tz = br.z[i + 1] - br.z[i];
        const tl = Math.hypot(tx, tz) || 1;
        c.dirx = tx / tl; c.dirz = tz / tl;
        c.sx = q.x; c.sz = q.z; c.cx = q.x; c.cz = q.z; c.topY = q.y; c.hw = q.hw;
      }
    }
    c.climbN += iz * 2.5 * dt;
    if (dt > 0) this.climbSpeed = Math.hypot(iz * 2.5, ix * 1.9);
    if (c.climbN >= 1.04) {
      // pull up and mantle over the ledge
      this.startMantle(c.cx + c.nx * 0.3, c.topY, c.cz + c.nz * 0.3, Math.atan2(c.dirx, c.dirz), 0.36, 0.32);
      return;
    }
    if (c.climbN <= -1.3) {
      this.releaseClimb(c.nx * 1.2, 0.2, c.nz * 1.2);
      return;
    }
    if (wantJump) {
      this.releaseClimb(c.nx * 1.8, 0.4, c.nz * 1.8);
      return;
    }
    this.pos.set(c.cx + c.nx * (c.hw + 0.4), c.topY - 1.05 + c.climbN, c.cz + c.nz * (c.hw + 0.4));
    this.yaw = dampAngle(this.yaw, Math.atan2(-c.nx, -c.nz), 12, dt);
    this.vel.set(0, 0, 0);
    this.grounded = false;
    this.glideMeter = Math.min(1, this.glideMeter + dt * 0.6);
  }

  /* -------------------------------------------------------------- update */

  update(dt, input, time) {
    dt = clamp(dt, 0.0001, 0.05);
    this._lastDt = dt;
    input = input || this.input;
    const ev = this.events;
    ev.hurt = 0; ev.respawned = 0; ev.grabbed = 0; ev.dropped = 0;

    if (this.hurtTimer > 0) this.hurtTimer = Math.max(0, this.hurtTimer - dt);

    // -------- dead / respawn stun
    if (this.dead) {
      this.deadTimer -= dt;
      this.vel.x = damp(this.vel.x, 0, 10, dt);
      this.vel.z = damp(this.vel.z, 0, 10, dt);
      if (this.deadTimer <= 0) this.respawn();
      this.updateCamera(dt, time);
      this._syncVisuals();
      return this._syncState();
    }
    if (this.respawnTimer > 0) {
      this.respawnTimer -= dt;
      this.vel.x = damp(this.vel.x, 0, 14, dt);
      this.vel.z = damp(this.vel.z, 0, 14, dt);
      const prevY = this.pos.y;
      const fallV = this.vel.y;
      this.vel.y -= GRAVITY * dt;
      this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
      this.pos.y += this.vel.y * dt;
      this._resolveGround(dt, false, prevY, fallV);
      if (this.respawnTimer <= 0) this.respawn();
      this.updateCamera(dt, time);
      this._syncVisuals();
      return this._syncState();
    }

    // -------- mouse look (pointer lock only)
    if (input.locked) {
      this.camYaw -= input.dx * MOUSE_SENS;
      this.camPitch = clamp(this.camPitch + input.dy * MOUSE_SENS, -0.32, 1.08);
    }

    const wantJump = input.pressed('Space');
    const jumpHeld = input.down('Space');
    const grabPressed = input.pressed('KeyE');
    const shift = input.down('ShiftLeft') || input.down('ShiftRight');
    this.aiming = input.mouseDown(2) && !this.climbing && !this.mantle.active;

    let ix = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0);
    let iz = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0);
    if (ix === 0 && iz === 0) {
      ix = (input.down('ArrowRight') ? 1 : 0) - (input.down('ArrowLeft') ? 1 : 0);
      iz = (input.down('ArrowUp') ? 1 : 0) - (input.down('ArrowDown') ? 1 : 0);
    }
    // camera basis: forward = (sin, cos), right = (-cos, sin)
    const sinC = Math.sin(this.camYaw), cosC = Math.cos(this.camYaw);
    let wishX = sinC * iz - cosC * ix;
    let wishZ = cosC * iz + sinC * ix;
    const wl = Math.hypot(wishX, wishZ);
    if (wl > 0.001) { wishX /= wl; wishZ /= wl; }
    const hasWish = wl > 0.001;

    // -------- mantle transition (climb over a ledge)
    if (this.mantle.active) {
      const m = this.mantle;
      this.climbSpeed = 0;
      m.t += dt / m.dur;
      const k = Math.min(1, m.t);
      const e = k * k * (3 - 2 * k);
      this.pos.x = lerp(m.fromX, m.toX, e);
      this.pos.z = lerp(m.fromZ, m.toZ, e);
      this.pos.y = lerp(m.fromY, m.toY, e) + Math.sin(e * Math.PI) * m.arc;
      this.yaw = m.fromYaw + angleDelta(m.fromYaw, m.toYaw) * e;
      this.vel.set(0, 0, 0);
      this.gliding = false;
      this.climbing = true;
      this.grounded = false;
      this.sprinting = false;
      this.glideMeter = Math.min(1, this.glideMeter + dt * 0.6);
      if (k >= 1) {
        m.active = false;
        this.climbing = false;
        this.climbMode = null;
        this.grounded = true;
        this.onSurface = 'branch';
        this.safeTimer = 0.2;
        this.rememberSafe();
        this.events.landed++;
      }
      this.updateCamera(dt, time);
      this._syncVisuals();
      return this._syncState();
    }

    // -------- grab / climb
    if (grabPressed && !this.climbing) this.tryGrab();

    if (this.climbing) {
      this.updateClimb(dt, ix, iz, wantJump);
      this.updateCamera(dt, time);
      this._syncVisuals();
      return this._syncState();
    }

    // -------- movement
    this.coyote = Math.max(0, this.coyote - dt);

    if (this.grounded) {
      this.sprinting = shift && hasWish && !this.aiming;
      const targetSpeed = this.aiming ? AIM_SPEED : (this.sprinting ? SPRINT_SPEED : WALK_SPEED);
      const accel = hasWish ? (this.sprinting ? 9.0 : 13.0) : 15.0;
      this.vel.x = damp(this.vel.x, wishX * targetSpeed, accel, dt);
      this.vel.z = damp(this.vel.z, wishZ * targetSpeed, accel, dt);

      if (this.aiming) {
        this.yaw = dampAngle(this.yaw, this.camYaw, 16, dt);
      } else if (hasWish) {
        this.yaw = dampAngle(this.yaw, Math.atan2(wishX, wishZ), 11, dt);
      }

      if (wantJump) {
        this.vel.y = JUMP_V;
        this.grounded = false;
        this.gliding = false;
        this.coyote = 0;
        this.airTime = 0;
        this.pos.y += 0.03;
        ev.jumped++;
      } else {
        this.vel.y = 0;
      }
      this.airTime = 0;
    } else {
      // airborne
      this.airTime += dt;
      this.sprinting = false;

      // coyote-time jump just after running off an edge
      if (wantJump && this.coyote > 0) {
        this.vel.y = JUMP_V;
        this.coyote = 0;
        this.airTime = 0;
        ev.jumped++;
      }

      const wantGlide = jumpHeld && this.glideMeter > 0.03 && this.vel.y < 1.3;
      if (wantGlide) {
        this.gliding = true;
        // steer: mouse/camera yaw + A/D lean, camera eases behind the glider
        this.yaw = dampAngle(this.yaw, this.camYaw, 2.8, dt);
        this.yaw -= ix * 1.25 * dt;
        this.camYaw = dampAngle(this.camYaw, this.yaw, 2.0, dt);
        const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
        const targetSpeed = iz > 0 ? GLIDE_TUCK : (iz < 0 ? GLIDE_FLARE : GLIDE_SPEED);
        this.vel.x = damp(this.vel.x, fx * targetSpeed, 2.6, dt);
        this.vel.z = damp(this.vel.z, fz * targetSpeed, 2.6, dt);
        const hs = Math.hypot(this.vel.x, this.vel.z);
        const lift = clamp((hs - 4.0) / 2.5, 0, 1); // 0 = stalled flutter, 1 = full glide
        let sink = lerp(-4.4, GLIDE_SINK, lift);
        if (iz < 0) sink += 0.6 * lift;  // flare: slow down, sink less
        if (iz > 0) sink -= 0.4 * lift;  // tuck: dive faster
        sink += Math.sin(time * 12.0) * 0.28 * lift;
        this.vel.y = damp(this.vel.y, sink, 5.0, dt);
        this.glideMeter = Math.max(0, this.glideMeter - dt * 0.085);
      } else {
        this.gliding = false;
        // tuck and fall: full gravity plus light air control
        this.vel.y -= GRAVITY * dt;
        if (this.vel.y < -34) this.vel.y = -34;
        if (hasWish) {
          const cap = Math.max(Math.hypot(this.vel.x, this.vel.z), WALK_SPEED);
          this.vel.x += wishX * 9.0 * dt;
          this.vel.z += wishZ * 9.0 * dt;
          const hs = Math.hypot(this.vel.x, this.vel.z);
          if (hs > cap) { this.vel.x *= cap / hs; this.vel.z *= cap / hs; }
          if (!this.aiming) this.yaw = dampAngle(this.yaw, Math.atan2(wishX, wishZ), 4.5, dt);
        }
      }
    }

    // glide meter refills on the ground
    if (this.grounded) this.glideMeter = Math.min(1, this.glideMeter + dt * 0.55);

    // -------- integrate + collide
    const prevY = this.pos.y;
    const fallV = this.vel.y;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.pos.y += this.vel.y * dt;

    // keep inside the forest clearing
    const rr = Math.hypot(this.pos.x, this.pos.z);
    const maxR = this.world.floorRadius - 1.5;
    if (rr > maxR) {
      const k = maxR / rr;
      this.pos.x *= k; this.pos.z *= k;
      this.vel.x *= 0.3; this.vel.z *= 0.3;
    }

    // solid world collision: trunk (with buttress lobes), branches, roots, ledge pads and rocks.
    // Pushes the player out horizontally and removes the inward velocity so movement slides along.
    if (this.world.resolvePlayerCollision) {
      this.world.resolvePlayerCollision(this.pos, this.vel, PLAYER_RADIUS, PLAYER_HEIGHT, STEP_UP);
    } else if (this.pos.y < this.world.trunkTop - 1.2) {
      // fallback for an older world object: soft trunk collision
      const trY = clamp(this.pos.y, 0, this.world.trunkTop);
      const minR = this.world.trunkRadiusAt(trY) + TRUNK_CLEAR;
      const r2 = Math.hypot(this.pos.x, this.pos.z);
      if (r2 < minR && r2 > 1e-4) {
        const nx = this.pos.x / r2, nz = this.pos.z / r2;
        this.pos.x = nx * minR; this.pos.z = nz * minR;
        const inward = this.vel.x * nx + this.vel.z * nz;
        if (inward < 0) { this.vel.x -= nx * inward; this.vel.z -= nz * inward; }
      }
    }

    this._resolveGround(dt, true, prevY, fallV);

    // -------- camera + visuals + state
    this.updateCamera(dt, time);
    this._syncVisuals();
    return this._syncState();
  }

  _resolveGround(dt, allowLedges, prevYArg, fallVArg) {
    const w = this.world, out = this.groundOut;
    if (this.grounded) {
      w.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.55, out);
      if (out.kind !== 'none' && out.y >= this.pos.y - 0.55) {
        // step up / follow the branch top
        this.pos.y = out.y;
        this.vel.y = 0;
        this.onSurface = out.kind;
        this.onSurfaceIndex = out.index;
      } else {
        // walked off an edge
        this.grounded = false;
        this.gliding = false;
        this.coyote = 0.12;
        this.airTime = 0;
        this.vel.y = 0;
      }
    } else {
      w.groundAt(this.pos.x, this.pos.z, prevYArg + 0.16, out);
      if (out.kind !== 'none' && this.pos.y <= out.y) {
        const impact = -fallVArg;
        this.pos.y = out.y;
        this.vel.y = 0;
        this.grounded = true;
        this.gliding = false;
        this.onSurface = out.kind;
        this.onSurfaceIndex = out.index;
        this.lastImpact = impact;
        this.events.landed++;
        this.safeTimer = 0;
        if (out.kind === 'branch' || out.kind === 'pad') {
          this.rememberSafe();
          this.safeTimer = 0.05;
        } else if (out.kind === 'ground' && impact > HARD_LANDING) {
          // hard fall from high up: get hurt and wake up on the last branch
          this.damage(16 + Math.min(24, Math.floor((impact - HARD_LANDING) * 1.6)));
          if (!this.dead) this.respawnTimer = 0.42;
        }
      }
    }

    // remember the last safe branch after standing on it for a moment
    if (this.grounded && (this.onSurface === 'branch' || this.onSurface === 'pad')) {
      this.safeTimer += dt;
      if (this.safeTimer > 0.22) this.rememberSafe();
    } else if (this.grounded) {
      this.safeTimer = 0;
    }
  }

  /* -------------------------------------------------------------- camera */

  updateCamera(dt, time) {
    const cam = this.camera;
    const aiming = this.aiming;
    const sinY = Math.sin(this.camYaw), cosY = Math.cos(this.camYaw);
    const rightX = -cosY, rightZ = sinY;
    const pitch = this.camPitch;

    // shoulder / target offsets
    const shoulder = aiming ? 0.78 : 0.34;
    const sideFrac = aiming ? 0.85 : 0.55;
    const headY = this.climbing ? 0.78 : (aiming ? 1.0 : 0.96);
    const tX = this.pos.x + rightX * shoulder * sideFrac;
    const tY = this.pos.y + headY;
    const tZ = this.pos.z + rightZ * shoulder * sideFrac;

    // direction from target to camera (behind + slightly to the right, orbiting by pitch)
    const sideShift = aiming ? 0.62 : 0.2;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    let ox = -sinY * cp - rightX * sideShift;
    let oy = sp;
    let oz = -cosY * cp - rightZ * sideShift;
    const ol = 1 / Math.hypot(ox, oy, oz);
    ox *= ol; oy *= ol; oz *= ol;

    const wantDist = aiming ? 2.9 : (4.55 + (this.gliding ? 1.1 : 0) + (this.sprinting ? 0.35 : 0));
    const allowed = this.world.getCameraDistance(tX, tY, tZ, ox, oy, oz, wantDist);
    if (allowed < this.camDistCur) this.camDistCur = damp(this.camDistCur, allowed, 22, dt);
    else this.camDistCur = damp(this.camDistCur, allowed, 3.2, dt);
    this.camDistCur = Math.min(this.camDistCur, allowed);
    this.camDistCur = Math.max(0.7, this.camDistCur);

    let cx = tX + ox * this.camDistCur;
    let cy = tY + oy * this.camDistCur;
    let cz = tZ + oz * this.camDistCur;
    if (cy < 0.45) cy = 0.45;

    cam.position.set(cx, cy, cz);

    // smooth the look point a little so landings do not jerk the view
    const lk = dt > 0 ? 1 - Math.exp(-18 * dt) : 1;
    this.look.x += (tX - this.look.x) * lk;
    this.look.y += (tY - this.look.y) * lk;
    this.look.z += (tZ - this.look.z) * lk;
    cam.lookAt(this.look.x, this.look.y, this.look.z);

    // FOV: widen with sprint, slight glide widen, narrow while aiming
    let targetFov = this.baseFov;
    if (aiming) targetFov = 47;
    else if (this.gliding) targetFov = this.baseFov + 6;
    else if (this.sprinting && this.grounded) targetFov = this.baseFov + 12;
    this.fov = damp(this.fov, targetFov, aiming ? 10 : 5.5, dt);
    if (Math.abs(cam.fov - this.fov) > 0.01) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }

  /* ------------------------------------------------------- visuals + state */

  _syncVisuals() {
    const c = this.character;
    if (c && c.root) {
      c.root.position.copy(this.pos);
      c.root.rotation.y = this.yaw;
    }
  }

  _syncState() {
    const s = this.state;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    const sprintTarget = (this.sprinting && this.grounded && hs > 3.5) ? 1 : 0;
    this.sprintBlend = damp(this.sprintBlend, sprintTarget, sprintTarget > this.sprintBlend ? 9 : 12, this._lastDt || 0.016);
    if (this.sprintBlend < 0.002) this.sprintBlend = 0;

    let mode;
    if (this.dead) mode = 'dead';
    else if (this.climbing) mode = 'climb';
    else if (this.gliding) mode = 'glide';
    else if (this.grounded) mode = hs > 0.45 ? (this.sprinting ? 'sprint' : 'walk') : 'idle';
    else mode = this.vel.y > 0.6 ? 'jump' : 'fall';

    s.yaw = this.yaw;
    s.mode = mode;
    s.speed = hs;
    s.vy = this.vel.y;
    s.grounded = this.grounded;
    s.gliding = this.gliding;
    s.climbing = this.climbing;
    s.climbSpeed = this.climbing ? this.climbSpeed : 0;
    s.sprinting = this.sprinting && this.grounded;
    s.sprintBlend = this.sprintBlend;
    s.aiming = this.aiming;
    s.health = this.health;
    s.maxHealth = this.maxHealth;
    s.glide = this.glideMeter;
    s.hurt = this.hurtTimer;
    s.dead = this.dead;
    return s;
  }
}

export const PLAYER_TUNING = {
  GRAVITY, JUMP_V, WALK_SPEED, SPRINT_SPEED, AIM_SPEED, GLIDE_SPEED, GLIDE_FLARE, GLIDE_TUCK, GLIDE_SINK, CLIMB_SPEED,
};
