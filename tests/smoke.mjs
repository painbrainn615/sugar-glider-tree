// Headless Chromium smoke test for Sugar Glider Tree (Agent C).
//
// Usage:
//   node tests/smoke.mjs --url http://127.0.0.1:8080/ --out docs/qa/http
//   node tests/smoke.mjs --file dist/sugar_glider_tree.html --offline --out docs/qa/file
// Options: --width 1280 --height 720 --prefix p_ --no-shots
//
// What it does
//   Phase 0 (real rendering, SwiftShader): load, start screen, click start, real
//           frame rate, canvas-not-blank check, HUD check, start/gameplay screenshots.
//   Phase 1 (game logic, rendering paused): drives the real game systems (player,
//           animator, combat, targets, HUD) through the game's own input API from
//           window.__game (the debug/test handle main.js exposes). Checks WASD,
//           Shift sprint, Space jump/glide, E climb, mouse look, shooting, 1/2,
//           R, right-click aim, target hits and the win screen.
//   Phase 2 (posed screenshots, real rendering): glide, glider close-up, win screen.
//
// Notes about this VM: no GPU, so SwiftShader software rendering runs at a fraction
// of a FPS at 1280x720 and headless rAF stalls when the page is idle. Phase 1 steps
// the game systems directly with fixed dt so the checks are deterministic and fast.
// Pointer lock is shimmed because real pointer lock crashes this headless build.
import { chromium } from '../tools/node_modules/playwright/index.mjs';
import { decodePng, imageStats, imageDiff } from './png.mjs';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const a = { width: 1280, height: 720, out: 'docs/qa/http', prefix: '', offline: false, shots: true };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i]; const v = argv[i + 1];
    if (k === '--url') { a.url = v; i++; }
    else if (k === '--file') { a.file = v; i++; }
    else if (k === '--out') { a.out = v; i++; }
    else if (k === '--prefix') { a.prefix = v; i++; }
    else if (k === '--width') { a.width = +v; i++; }
    else if (k === '--height') { a.height = +v; i++; }
    else if (k === '--offline') a.offline = true;
    else if (k === '--no-shots') a.shots = false;
  }
  return a;
}

const args = parseArgs(process.argv);
const outDir = path.resolve(REPO, args.out);
fs.mkdirSync(outDir, { recursive: true });
const name = (s) => path.join(outDir, `${args.prefix}${s}.png`);
const target = args.file ? `file://${path.resolve(REPO, args.file)}` : args.url;

const result = {
  target, offline: !!args.offline, startedAt: new Date().toISOString(),
  consoleErrors: [], pageErrors: [], requestFailures: [],
  checks: {}, observations: {}, screenshots: [], notes: [], fps: null, environment: {},
};

const SHOT_TIMEOUT = 120000;

async function main() {
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu-sandbox',
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  const context = await browser.newContext({ viewport: { width: args.width, height: args.height }, deviceScaleFactor: 1 });
  if (args.offline) await context.setOffline(true);
  // Headless pointer lock crashes this Chromium build; provide the lock state the game needs.
  await context.addInitScript(() => {
    let lockTarget = null;
    try {
      Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get() { return lockTarget; } });
      HTMLElement.prototype.requestPointerLock = function () {
        lockTarget = this;
        setTimeout(() => document.dispatchEvent(new Event('pointerlockchange')), 0);
        return Promise.resolve();
      };
      Document.prototype.exitPointerLock = function () {
        lockTarget = null;
        setTimeout(() => document.dispatchEvent(new Event('pointerlockchange')), 0);
      };
    } catch (e) { /* keep native API if it cannot be shimmed */ }
  });
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') result.consoleErrors.push({ text: m.text(), location: m.location() });
  });
  page.on('pageerror', (e) => result.pageErrors.push({ message: String((e && e.message) || e), stack: String((e && e.stack) || '').split('\n').slice(0, 4).join('\n') }));
  page.on('requestfailed', (r) => {
    const f = r.failure();
    result.requestFailures.push({ url: r.url(), error: f ? f.errorText : 'unknown' });
  });
  page.on('crash', () => result.pageErrors.push({ message: 'PAGE CRASH', stack: '' }));

  const shot = async (label, opts = {}) => {
    const file = name(label);
    await page.screenshot({ path: file, timeout: SHOT_TIMEOUT, ...opts });
    result.screenshots.push(path.relative(REPO, file));
    return decodePng(fs.readFileSync(file));
  };
  const frames = (n = 1) => page.evaluate((n) => new Promise((res) => {
    const g = window.__game; const f0 = g.frames;
    (function chk() { if (g.frames - f0 >= n) res(g.frames); else requestAnimationFrame(chk); })();
  }), n);
  const hud = () => page.evaluate(() => {
    const g = (id) => document.getElementById(id);
    const txt = (id) => (g(id) ? g(id).textContent.replace(/\s+/g, ' ').trim() : null);
    const css = (id) => { const e = g(id); return e ? getComputedStyle(e) : null; };
    const health = css('health-fill'), glide = css('glide-fill');
    const ratio = (fillId, wrapId) => { const f = g(fillId), w = g(wrapId); if (!f || !w) return null; const ww = w.clientWidth; return ww ? +(f.clientWidth / ww).toFixed(2) : null; };
    return {
      healthRatio: ratio('health-fill', 'health-wrap'), glideRatio: ratio('glide-fill', 'glide-meter'),
      screenClass: g('screen') ? g('screen').className : null,
      screenVisible: g('screen') ? getComputedStyle(g('screen')).display !== 'none' && getComputedStyle(g('screen')).visibility !== 'hidden' : false,
      screenTitle: txt('screen-title'), screenBody: txt('screen-body'), screenAction: txt('screen-action'),
      ammo: txt('ammo'), weapon: txt('weapon-name'), targets: txt('targets-left'), aim: txt('aim-indicator'),
      healthWidth: health ? health.width : null, glideWidth: glide ? glide.width : null,
      healthOpacity: health ? health.opacity : null,
      speedlinesOpacity: css('speedlines') ? +css('speedlines').opacity : null,
      vignetteOpacity: css('vignette') ? +css('vignette').opacity : null,
      crosshairClass: g('crosshair') ? g('crosshair').className : null,
      hint: txt('hint'),
    };
  });

  // ---------------- Phase 0: real load, start screen, real frame ----------------
  try {
    const resp = await page.goto(target, { waitUntil: 'load', timeout: 60000 });
    result.httpStatus = resp ? resp.status() : null;
    await page.waitForTimeout(1200);
    result.checks.load = { pass: true, detail: `loaded ${target}${resp ? ' (HTTP ' + resp.status() + ')' : ''}` };
  } catch (e) {
    result.checks.load = { pass: false, detail: String(e).slice(0, 300) };
  }
  try {
    const env = await page.evaluate(() => ({
      game: typeof window.__game,
      webgl2: (() => { try { const c = document.createElement('canvas'); return !!c.getContext('webgl2'); } catch (e) { return false; } })(),
      dpr: window.devicePixelRatio,
    }));
    result.environment = env;
  } catch (e) { result.environment = { error: String(e).slice(0, 200) }; }

  try {
    const h0 = await hud();
    result.observations.startScreen = { visible: h0.screenVisible, title: h0.screenTitle, action: h0.screenAction };
    await shot('start');
    result.checks.startScreen = { pass: h0.screenVisible && !!h0.screenTitle, detail: `title="${h0.screenTitle}" action="${h0.screenAction}"` };
  } catch (e) {
    result.checks.startScreen = { pass: false, detail: String(e).slice(0, 200) };
  }

  // Click to start (real mouse click on the overlay).
  await page.mouse.click(args.width / 2, args.height / 2);
  try {
    await page.waitForFunction(() => window.__game && window.__game.running === true, null, { timeout: 15000 });
    const st = await page.evaluate(() => ({ locked: window.__game.input.locked, screen: getComputedStyle(document.getElementById('screen')).display }));
    result.checks.startClick = { pass: true, detail: `running=true, screen display=${st.screen}, locked=${st.locked}` };
  } catch (e) {
    result.checks.startClick = { pass: false, detail: String(e).slice(0, 200) };
  }
  await page.waitForTimeout(800);

  // Real FPS (SwiftShader) over 6 s. The first frame(s) may take seconds at 1280x720.
  const f0 = await page.evaluate(() => window.__game.frames);
  const t0 = Date.now();
  await page.waitForTimeout(6000);
  const f1 = await page.evaluate(() => window.__game.frames);
  const realFps = +((f1 - f0) / ((Date.now() - t0) / 1000)).toFixed(2);
  result.fps = { real: { fps: realFps, frames: f1 - f0, seconds: +((Date.now() - t0) / 1000).toFixed(1), renderer: 'swiftshader', viewport: `${args.width}x${args.height}` } };

  // Real W key held while the gameplay screenshot forces a real rendered frame.
  const beforeW = await page.evaluate(() => { const s = window.__game.player.state; return { x: s.position.x, y: s.position.y, z: s.position.z, ammo: document.getElementById('ammo').textContent, shots: window.__game.combat.shotCount }; });
  await page.keyboard.down('KeyW');
  let gamePng;
  try {
    gamePng = await shot('gameplay');
  } catch (e) {
    result.checks.canvas = { pass: false, detail: 'screenshot failed: ' + String(e).slice(0, 160) };
  }
  await page.keyboard.up('KeyW');
  if (gamePng) {
    const gs = imageStats(gamePng);
    // Canvas-only pixels: hide the canvas and diff, to make sure the image is not just HUD.
    await page.evaluate(() => { const c = document.getElementById('game'); if (c) c.style.visibility = 'hidden'; });
    let hiddenDiff = null;
    try {
      const hiddenPng = decodePng(await page.screenshot({ timeout: SHOT_TIMEOUT }));
      hiddenDiff = imageDiff(gamePng, hiddenPng);
    } catch (e) { /* ignore */ }
    await page.evaluate(() => { const c = document.getElementById('game'); if (c) c.style.visibility = ''; });
    result.observations.canvas = { stats: gs, hiddenDiff };
    result.checks.canvas = {
      pass: gs.std > 4 && gs.distinctColors > 60 && hiddenDiff > 0.2,
      detail: `mean=${gs.mean} std=${gs.std} distinctColors=${gs.distinctColors} size=${gs.width}x${gs.height}; canvas-vs-no-canvas diff=${hiddenDiff}`,
    };
  }

  // Real key/mouse through the DOM on the real loop. The W key was held during the gameplay
  // frame; the canvas click below is processed by the real loop as soon as a frame ticks.
  try {
    const afterW = await page.evaluate(() => { const s = window.__game.player.state; return { x: s.position.x, y: s.position.y, z: s.position.z, mode: s.mode, ammo: document.getElementById('ammo').textContent, shots: window.__game.combat.shotCount }; });
    await page.mouse.move(args.width / 2, args.height / 2);
    await page.mouse.down(); await page.waitForTimeout(100); await page.mouse.up();
    const moved = Math.hypot(afterW.x - beforeW.x, afterW.z - beforeW.z);
    result.checks.realDomInput = {
      pass: moved > 0.05,
      detail: `real key W held during a rendered frame moved the player ${moved.toFixed(2)} m (mode=${afterW.mode}); real mouse click queued for the loop (shots before=${beforeW.shots})`,
    };
  } catch (e) {
    result.checks.realDomInput = { pass: false, detail: String(e).slice(0, 200) };
  }

  // HUD check (real DOM after first frames).
  try {
    const h = await hud();
    result.observations.hudReal = h;
    const ok = !!(h.ammo && /^\d+ \/ \d+$/.test(h.ammo) && h.weapon && h.targets && /Targets\s*\d+\s*\/\s*7/.test(h.targets) && h.healthRatio === 1 && h.glideRatio === 1 && /crosshair/.test(h.crosshairClass || ''));
    result.checks.hud = { pass: ok, detail: `weapon="${h.weapon}" ammo="${h.ammo}" targets="${h.targets}" healthFillRatio=${h.healthRatio} glideFillRatio=${h.glideRatio} crosshair="${h.crosshairClass}"` };
  } catch (e) {
    result.checks.hud = { pass: false, detail: String(e).slice(0, 200) };
  }

  // ---------------- Phase 1: deterministic logic checks ----------------
  // Install a step driver that feeds the game's own input API and calls the same
  // systems main.js calls each frame, with render paused.
  await page.evaluate(() => {
    const g = window.__game;
    g.__realRender = g.env.render;
    g.env.render = () => {};
    const fake = { keys: new Set(), pressed: new Set(), mouse: new Set(), mpressed: new Set(), dx: 0, dy: 0 };
    const orig = {
      down: g.input.down.bind(g.input), pressed: g.input.pressed.bind(g.input),
      mouseDown: g.input.mouseDown.bind(g.input), mousePressed: g.input.mousePressed.bind(g.input),
      endFrame: g.input.endFrame.bind(g.input),
    };
    g.input.down = (c) => orig.down(c) || fake.keys.has(c);
    g.input.pressed = (c) => orig.pressed(c) || fake.pressed.has(c);
    g.input.mouseDown = (b) => orig.mouseDown(b) || fake.mouse.has(b);
    g.input.mousePressed = (b) => orig.mousePressed(b) || fake.mpressed.has(b);
    g.input.endFrame = () => { orig.endFrame(); fake.pressed.clear(); fake.mpressed.clear(); fake.dx = 0; fake.dy = 0; };
    g.input.locked = true; // plain writable property; the game writes it on pointerlockchange
    let simTime = 100;
    const driver = {
      fake,
      yawDir: [0, 0],
      step(n = 1, dt = 1 / 60) {
        for (let i = 0; i < n; i++) {
          simTime += dt;
          const ps = g.player.update(dt, g.input, simTime);
          g.animator.update(dt, ps);
          const cs = g.combat.update(dt, simTime, ps, g.input);
          g.world.update(dt, simTime);
          g.env.update(dt, simTime, ps);
          g.effects.update(dt);
          g.targets.update(dt, simTime);
          g.hud.update({
            health: ps.health, maxHealth: ps.maxHealth, glide: ps.glide, speedFX: ps.sprintBlend,
            ammo: cs.ammo, ammoMax: cs.ammoMax, weapon: cs.weaponName, weaponIndex: cs.weaponIndex,
            targetsLeft: g.targets.remaining, targetsTotal: g.targets.targets.length,
            aiming: ps.aiming, gliding: ps.gliding, sprinting: ps.sprinting,
          });
          g.input.endFrame();
        }
        const s = g.player.state; const q = g.player;
        return {
          x: +s.position.x.toFixed(2), y: +s.position.y.toFixed(2), z: +s.position.z.toFixed(2),
          mode: s.mode, speed: +s.speed.toFixed(2), vy: +s.vy.toFixed(2), grounded: s.grounded,
          gliding: s.gliding, climbing: s.climbing, sprinting: s.sprinting, sprintBlend: +s.sprintBlend.toFixed(2),
          aiming: s.aiming, glide: +s.glide.toFixed(3), health: s.health, yaw: +s.yaw.toFixed(3),
          camYaw: +q.camYaw.toFixed(3), camPitch: +q.camPitch.toFixed(3), fov: +g.camera.fov.toFixed(1),
          ammo: g.combat.rt[g.combat.weaponIndex].ammo, weapon: g.combat.guns[g.combat.weaponIndex].name,
          remaining: g.targets.remaining, won: g.won, shots: g.combat.shotCount, frames: g.frames,
        };
      },
      key(code, down) { if (down) fake.keys.add(code); else fake.keys.delete(code); },
      press(code) { fake.pressed.add(code); },
      look(dx, dy) { g.input.dx = dx; g.input.dy = dy; },
      mouse(btn, down) { if (down) fake.mouse.add(btn); else fake.mouse.delete(btn); },
      click(btn) { fake.mpressed.add(btn); fake.mouse.add(btn); },
      releaseClick(btn) { fake.mouse.delete(btn); },
    };
    window.__qa = driver;
  });
  const ev = (fn, arg) => page.evaluate(fn, arg);

  // Reset to a clean start state on the branch.
  await ev(() => {
    const g = window.__game, q = g.player;
    q.pos.copy(g.world.playerStart); q.vel.set(0, 0, 0); q.grounded = true; q.gliding = false; q.climbing = false;
    q.yaw = g.world.playerStartYaw; q.camYaw = q.yaw; q.camPitch = 0.34; q.health = q.maxHealth; q.glideMeter = 1;
    q.dead = false; q.sprintBlend = 0;
    return window.__qa.step(5);
  });

  // W / A / S / D
  try {
    const r = await ev(() => {
      const qa = window.__qa; const out = {};
      const a = qa.step(1);
      qa.key('KeyW', true); out.w = qa.step(35); qa.key('KeyW', false); qa.step(3);
      qa.key('KeyA', true); out.a = qa.step(12); qa.key('KeyA', false); qa.step(3);
      qa.key('KeyD', true); out.d = qa.step(12); qa.key('KeyD', false); qa.step(3);
      qa.key('KeyS', true); out.s = qa.step(12); qa.key('KeyS', false); qa.step(3);
      out.start = a;
      return out;
    });
    const dW = Math.hypot(r.w.x - r.start.x, r.w.z - r.start.z);
    const dA = Math.hypot(r.a.x - r.w.x, r.a.z - r.w.z);
    const dD = Math.hypot(r.d.x - r.a.x, r.d.z - r.a.z);
    const dS = Math.hypot(r.s.x - r.d.x, r.s.z - r.d.z);
    result.observations.wasd = { dW: +dW.toFixed(2), modeW: r.w.mode, dA: +dA.toFixed(2), dD: +dD.toFixed(2), dS: +dS.toFixed(2) };
    result.checks.wasd = { pass: dW > 1 && dA > 0.5 && dD > 0.5 && dS > 0.5 && r.w.mode === 'walk', detail: `W ${dW.toFixed(2)} m (${r.w.mode}), A ${dA.toFixed(2)} m, D ${dD.toFixed(2)} m, S ${dS.toFixed(2)} m` };
  } catch (e) { result.checks.wasd = { pass: false, detail: String(e).slice(0, 250) }; }

  // Shift + W sprint (face away from trunk first so the player does not run into it)
  try {
    const r = await ev(() => {
      const g = window.__game, q = g.player, qa = window.__qa;
      q.pos.copy(g.world.playerStart); q.vel.set(0, 0, 0); q.grounded = true; q.gliding = false; q.climbing = false;
      q.camYaw = Math.atan2(q.pos.x, q.pos.z); q.yaw = q.camYaw; q.camPitch = 0.34; q.sprintBlend = 0;
      qa.step(3);
      const before = qa.step(1);
      qa.key('ShiftLeft', true); qa.key('KeyW', true);
      const mid = qa.step(30);
      const el = document.getElementById('speedlines'), vi = document.getElementById('vignette');
      const hudMid = { speed: +getComputedStyle(el).opacity, vig: +getComputedStyle(vi).opacity, aim: document.getElementById('aim-indicator').textContent };
      qa.key('KeyW', false); qa.key('ShiftLeft', false);
      const after = qa.step(8);
      return { before, mid, after, hudMid };
    });
    result.observations.sprint = r;
    const ok = r.mid.sprinting && r.mid.sprintBlend > 0.5 && r.mid.speed > 8 && r.hudMid.speed > 0.3 && r.hudMid.aim === 'Sprinting' && r.mid.fov > 66 && r.after.sprintBlend < r.mid.sprintBlend;
    result.checks.sprint = { pass: ok, detail: `mode=${r.mid.mode} speed=${r.mid.speed} sprintBlend=${r.mid.sprintBlend} fov=${r.mid.fov} speedlines=${r.hudMid.speed} vignette=${r.hudMid.vig} indicator="${r.hudMid.aim}"` };
  } catch (e) { result.checks.sprint = { pass: false, detail: String(e).slice(0, 250) }; }

  // Space jump + hold to glide
  try {
    const r = await ev(() => {
      const g = window.__game, q = g.player, qa = window.__qa;
      q.pos.copy(g.world.playerStart); q.vel.set(0, 0, 0); q.grounded = true; q.gliding = false; q.climbing = false; q.glideMeter = 1;
      q.camYaw = Math.atan2(q.pos.x, q.pos.z); q.yaw = q.camYaw; q.camPitch = 0.34;
      qa.step(3);
      const before = qa.step(1);
      const jumped0 = q.events.jumped;
      qa.press('Space'); qa.key('Space', true);
      const rise = qa.step(2);
      const air = qa.step(5);
      const glide = qa.step(40);
      const hudGlide = { aim: document.getElementById('aim-indicator').textContent, fill: document.getElementById('glide-fill').style.width };
      qa.key('Space', false);
      const fell = qa.step(10);
      return { before, rise, air, glide, fell, hudGlide, jumped: q.events.jumped - jumped0 };
    });
    result.observations.jumpGlide = { rise: r.rise, glide: r.glide, hudGlide: r.hudGlide, jumped: r.jumped };
    const okJump = r.jumped >= 1 && (r.rise.vy > 0 || r.air.vy > 0 || !r.rise.grounded);
    const okGlide = r.glide.gliding && r.glide.mode === 'glide' && r.glide.glide < 0.995 && r.hudGlide.aim === 'Gliding' && parseFloat(r.hudGlide.fill) < 99.5;
    const okTuck = !r.fell.gliding;
    result.checks.jump = { pass: okJump, detail: `events.jumped=${r.jumped}, rise vy=${r.rise.vy} grounded=${r.rise.grounded}` };
    result.checks.glide = { pass: okGlide && okTuck, detail: `mode=${r.glide.mode} gliding=${r.glide.gliding} glideMeter=${r.glide.glide} HUD indicator="${r.hudGlide.aim}" fill=${r.hudGlide.fill}; release tucks=${!r.fell.gliding}` };
  } catch (e) { result.checks.glide = { pass: false, detail: String(e).slice(0, 250) }; }

  // E climb: stand next to the trunk (test hook teleport), press E, climb with W, drop with Space.
  try {
    const r = await ev(() => {
      const g = window.__game, q = g.player, qa = window.__qa;
      const y = 3.0; const rad = g.world.trunkRadiusAt(y) + 0.5;
      q.pos.set(rad, y, 0); q.vel.set(0, 0, 0); q.grounded = true; q.gliding = false; q.climbing = false;
      q.camYaw = Math.atan2(-1, 0); q.camPitch = 0.1;
      qa.step(3);
      const grabbed0 = q.events.grabbed;
      const before = qa.step(1);
      qa.press('KeyE'); qa.key('KeyE', true);
      const grab = qa.step(3);
      qa.key('KeyE', false);
      qa.key('KeyW', true); const up = qa.step(25); qa.key('KeyW', false);
      qa.press('Space'); qa.key('Space', true); const drop = qa.step(2); qa.key('Space', false);
      return { before, grab, up, drop, grabbed: q.events.grabbed - grabbed0 };
    });
    result.observations.climb = r;
    const ok = r.grab.climbing && r.grab.mode === 'climb' && r.up.y > r.before.y + 0.2 && !r.drop.climbing;
    result.checks.climb = { pass: ok, detail: `E -> climbing=${r.grab.climbing} mode=${r.grab.mode} (events.grabbed=${r.grabbed}); W climbs y ${r.before.y} -> ${r.up.y} (mode=${r.up.mode}); Space drops (climbing=${r.drop.climbing}, mode=${r.drop.mode})` };
  } catch (e) { result.checks.climb = { pass: false, detail: String(e).slice(0, 250) }; }

  // Mouse look (yaw + pitch clamp) through input.dx / input.dy
  try {
    const r = await ev(() => {
      const g = window.__game, q = g.player, qa = window.__qa;
      q.pos.copy(g.world.playerStart); q.vel.set(0, 0, 0); q.grounded = true; q.climbing = false; q.gliding = false;
      q.camYaw = q.yaw; q.camPitch = 0.34; qa.step(2);
      const before = qa.step(1);
      qa.look(100, 0); const afterDx = qa.step(1);
      qa.look(0, 100000); const afterDy = qa.step(1);
      qa.look(0, -100000); const afterDy2 = qa.step(1);
      return { before, afterDx, afterDy, afterDy2 };
    });
    const dyaw = r.afterDx.camYaw - r.before.camYaw;
    const ok = Math.abs(dyaw) > 0.1 && r.afterDy.camPitch <= 1.081 && r.afterDy.camPitch > r.afterDx.camPitch && r.afterDy2.camPitch >= -0.321;
    result.checks.mouseLook = { pass: ok, detail: `dx=100 -> camYaw ${r.before.camYaw} -> ${r.afterDx.camYaw} (Δ${dyaw.toFixed(3)}); pitch clamps to [${r.afterDy2.camPitch}, ${r.afterDy.camPitch}]` };
  } catch (e) { result.checks.mouseLook = { pass: false, detail: String(e).slice(0, 250) }; }

  // Shooting: left click, ammo, tracer/shot count, recoil; pistol 1, SMG 2, R reload, aim right click
  try {
    const r = await ev(() => {
      const g = window.__game, q = g.player, qa = window.__qa;
      q.pos.copy(g.world.playerStart); q.vel.set(0, 0, 0); q.grounded = true; q.climbing = false; q.gliding = false;
      q.camYaw = q.yaw; q.camPitch = 0.34; qa.step(3);
      const out = {};
      out.start = qa.step(1);
      // pistol (Digit1) should be the default
      out.pistolInitial = { weapon: document.getElementById('weapon-name').textContent, ammo: document.getElementById('ammo').textContent };
      const shots0 = g.combat.shotCount;
      qa.click(0); out.fire1 = qa.step(3); qa.releaseClick(0); qa.step(2);
      out.ammoHud = document.getElementById('ammo').textContent;
      out.shotsFired = g.combat.shotCount - shots0;
      out.effects = { tracers: g.effects.tracers ? g.effects.tracers.countActive ? g.effects.tracers.countActive() : undefined : undefined };
      // switch to SMG
      qa.press('Digit2'); out.smgSwitch = qa.step(25);
      out.smgHud = { weapon: document.getElementById('weapon-name').textContent, ammo: document.getElementById('ammo').textContent, slot: (document.querySelector('.weapon-slot.active') || {}).textContent };
      // burst
      qa.mouse(0, true); out.burst = qa.step(30); qa.mouse(0, false); qa.step(2);
      out.smgAfterBurst = document.getElementById('ammo').textContent;
      // reload
      qa.press('KeyR'); out.reloadStart = qa.step(2);
      out.reloadHud = document.getElementById('reload-hint') ? document.getElementById('reload-hint').textContent : null;
      out.reloadDone = qa.step(110);
      out.afterReloadHud = document.getElementById('ammo').textContent;
      // back to pistol
      qa.press('Digit1'); out.pistolBack = qa.step(25);
      // right click aim
      qa.mouse(2, true); out.aim = qa.step(25);
      out.aimHud = { indicator: document.getElementById('aim-indicator').textContent, crosshair: document.getElementById('crosshair').className };
      qa.mouse(2, false); out.unAim = qa.step(15);
      return out;
    });
    result.observations.shooting = r;
    result.checks.shoot = { pass: r.fire1.ammo === r.start.ammo - 1 && r.shotsFired === 1 && r.ammoHud === `${r.fire1.ammo} / 12` && r.pistolInitial.weapon === 'Pistol', detail: `pistol click: ammo ${r.start.ammo} -> ${r.fire1.ammo} (HUD "${r.ammoHud}"), shots fired=${r.shotsFired}, initial HUD "${r.pistolInitial.weapon}" "${r.pistolInitial.ammo}"` };
    result.checks.switch2 = { pass: r.smgSwitch.weapon === 'SMG' && r.smgSwitch.ammo === 30 && /SMG/.test(r.smgHud.weapon || '') && /SMG/.test(r.smgHud.slot || ''), detail: `Digit2 -> weapon=${r.smgSwitch.weapon} ammo=${r.smgSwitch.ammo}, HUD="${r.smgHud.weapon}" "${r.smgHud.ammo}", active slot="${(r.smgHud.slot || '').trim()}"` };
    result.checks.shootSmg = { pass: r.burst.ammo < 28 && r.smgSwitch.ammo === 30, detail: `SMG hold 0.5 s: ammo 30 -> ${r.burst.ammo} (HUD "${r.smgAfterBurst}")` };
    result.checks.reload = { pass: /30 \/ 30/.test(r.afterReloadHud) && r.reloadStart.ammo < 30, detail: `R: ammo during reload=${r.reloadStart.ammo}, reload hint="${r.reloadHud}", after 1.8 s HUD "${r.afterReloadHud}"` };
    result.checks.switch1 = { pass: r.pistolBack.weapon === 'Pistol' && r.pistolBack.ammo <= 12, detail: `Digit1 -> weapon=${r.pistolBack.weapon} ammo=${r.pistolBack.ammo}` };
    result.checks.aim = { pass: r.aim.aiming && r.aim.fov < 50 && r.aimHud.indicator === 'Aiming' && /aiming/.test(r.aimHud.crosshair || '') && !r.unAim.aiming, detail: `right mouse: aiming=${r.aim.aiming} fov=${r.aim.fov} indicator="${r.aimHud.indicator}" crosshair="${r.aimHud.crosshair}"; release aiming=${r.unAim.aiming} fov=${r.unAim.fov}` };
  } catch (e) { result.checks.shoot = { pass: false, detail: 'shooting block error: ' + String(e).slice(0, 250) }; }

  // Targets: aim (test hook rotates camera) then real fire path; kill all 7 and check the win screen.
  try {
    await page.evaluate(() => {
      // Measure the aim error of the live camera against target i (no stepping).
      window.__qaRay = (i) => {
        const g = window.__game, T = g.THREE, cam = g.camera;
        const t = g.targets.targets[i];
        if (!t || !t.alive) return { alive: false };
        cam.updateMatrixWorld(true);
        const dir = new T.Vector3().subVectors(t.group.position, cam.position).normalize();
        const f = new T.Vector3(); cam.getWorldDirection(f);
        const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
        const yawErr = wrap(Math.atan2(dir.x, dir.z) - Math.atan2(f.x, f.z));
        const pitchErr = Math.asin(dir.y) - Math.asin(f.y);
        const ray = new T.Raycaster(cam.position.clone(), dir, 0, 500);
        const th = ray.intersectObjects(g.targets.hitMeshes, false);
        const wh = ray.intersectObjects(g.world.colliderMeshes, false);
        const dist = cam.position.distanceTo(t.group.position);
        return { alive: true, yawErr: +yawErr.toFixed(4), pitchErr: +pitchErr.toFixed(4), dist: +dist.toFixed(1), hitSelf: th.length > 0 && th[0].object.userData.target === t, worldD: wh.length ? +wh[0].distance.toFixed(1) : null, blocked: wh.length > 0 && wh[0].distance < (th.length ? th[0].distance : dist) };
      };
      // Rotate camYaw / camPitch toward target i using the error measured on the live camera.
      window.__qaAimCorrect = (i) => {
        const g = window.__game, T = g.THREE, pl = g.player, cam = g.camera;
        const t = g.targets.targets[i];
        const errs = () => {
          pl.updateCamera(0.016, performance.now() / 1000);
          cam.updateMatrixWorld(true);
          const dir = new T.Vector3().subVectors(t.group.position, cam.position).normalize();
          const f = new T.Vector3(); cam.getWorldDirection(f);
          const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
          return { yawErr: wrap(Math.atan2(dir.x, dir.z) - Math.atan2(f.x, f.z)), pitchErr: Math.asin(dir.y) - Math.asin(f.y) };
        };
        for (let it = 0; it < 20; it++) {
          const e = errs();
          if (Math.abs(e.yawErr) < 0.0008 && Math.abs(e.pitchErr) < 0.0008) break;
          const h = 0.02; const cy = pl.camYaw, cp = pl.camPitch;
          pl.camYaw = cy + h; const ey = errs().yawErr; pl.camYaw = cy;
          pl.camPitch = cp + h; const ep = errs().pitchErr; pl.camPitch = cp;
          const dyaw = Math.atan2(Math.sin(ey - e.yawErr), Math.cos(ey - e.yawErr)) / h;
          const dpit = (ep - e.pitchErr) / h;
          if (Math.abs(dyaw) > 1e-4) pl.camYaw += (-e.yawErr / dyaw) * 0.9;
          if (Math.abs(dpit) > 1e-4) pl.camPitch += (-e.pitchErr / dpit) * 0.9;
          pl.camPitch = Math.max(-0.32, Math.min(1.08, pl.camPitch));
        }
      };
      // Pick a clear shooting position around target i (test hook teleport) where the
      // live camera can see it without the tree in the way.
      window.__qaAimAt = (i) => {
        const g = window.__game, qa = window.__qa;
        const t = g.targets.targets[i]; const q = g.player;
        if (!t || !t.alive) return { alive: false };
        const cands = [];
        for (const r of [3.2, 4.0, 4.8, 5.8, 7.0]) for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2 + i * 0.5; cands.push([t.group.position.x + Math.sin(a) * r, t.group.position.y + 0.2, t.group.position.z + Math.cos(a) * r]); }
        cands.push([g.world.playerStart.x, g.world.playerStart.y, g.world.playerStart.z]);
        let last = null;
        for (const c of cands) {
          for (let it = 0; it < 10; it++) {
            q.pos.set(c[0], c[1], c[2]); q.vel.set(0, 0, 0); q.grounded = false; q.gliding = false; q.climbing = false; q.health = q.maxHealth;
            qa.step(1, 1 / 60);
            const res = window.__qaRay(i);
            last = res;
            if (res.alive && res.hitSelf && !res.blocked) return { vantage: c.map((v) => +v.toFixed(1)), res };
            window.__qaAimCorrect(i);
          }
        }
        return { vantage: null, res: last };
      };
    });
    const targetLog = [];
    for (let i = 0; i < 7; i++) {
      const info = await ev((i) => {
        const g = window.__game, qa = window.__qa;
        const t = g.targets.targets[i];
        if (!t || !t.alive) return { alive: false };
        // use the SMG: 14 damage per hit, 30-round magazine -> far fewer aim retries than the pistol
        qa.press('Digit2'); qa.step(25, 1 / 60);
        const log = { i, vantage: null, aim: null, hp0: t.hp, shots: 0, hits: 0 };
        // Each shot: sweep clear positions around the target, hold the player in the air there,
        // converge the camera with camera-only updates (no physics step), verify the live ray on
        // the target, and fire with that exact camera state (combat.update only).
        let best = null;
        let a = null;
        for (let s = 0; s < 45 && t.alive; s++) {
          for (let k = 0; k < 40 && (g.combat.rt[g.combat.weaponIndex].cooldown > 0 || g.combat.bloom > 0.05); k++) qa.step(1, 1 / 60);
          const tp = t.group.position;
          const cands = [];
          if (best) cands.push(best);
          for (const r of [3.2, 4.0, 4.8, 5.8, 7.0]) for (let k = 0; k < 16; k++) { const ang = (k / 16) * Math.PI * 2 + i * 0.37 + s * 0.23; cands.push([tp.x + Math.sin(ang) * r, tp.y + 0.15 + (k % 3) * 0.25, tp.z + Math.cos(ang) * r]); }
          cands.push([g.world.playerStart.x, g.world.playerStart.y, g.world.playerStart.z]);
          let c = null;
          sweep: for (const cc of cands) {
            for (let it = 0; it < 8; it++) {
              const n0 = performance.now() / 1000;
              g.player.pos.set(cc[0], cc[1], cc[2]); g.player.vel.set(0, 0, 0);
              g.player.grounded = false; g.player.gliding = false; g.player.climbing = false; g.player.health = g.player.maxHealth;
              g.player.updateCamera(1 / 60, n0);
              g.camera.updateMatrixWorld(true);
              a = window.__qaRay(i);
              if (!a.alive) break sweep;
              if (a.hitSelf && !a.blocked && Math.abs(a.yawErr) < 0.0015 && Math.abs(a.pitchErr) < 0.0015) { c = cc; break sweep; }
              window.__qaAimCorrect(i);
            }
          }
          if (!a || !a.alive) break;
          if (!c) { log.noVantage = s; break; }
          best = c; log.vantage = c.map((v) => +v.toFixed(1)); log.aim = a;
          const before = t.hp;
          const now = performance.now() / 1000;
          const sc0 = g.combat.shotCount;
          qa.click(0);
          g.combat.update(1 / 60, now, g.player.state, g.input);
          qa.releaseClick(0);
          g.input.endFrame();
          g.effects.update(1 / 60); g.targets.update(1 / 60, now);
          log.shots++;
          if (g.combat.shotCount > sc0) log.fired = (log.fired || 0) + 1;
          if (t.hp < before) log.hits++;
          if (g.combat.rt[1].ammo === 0 && t.alive) { qa.press('KeyR'); qa.step(90, 1 / 60); }
        }
        log.alive = t.alive; log.hp = t.hp; log.remaining = g.targets.remaining;
        return log;
      }, i);
      targetLog.push(info);
    }
    result.observations.targets = targetLog;
    const allDead = await ev(() => window.__game.targets.remaining);
    // Let main.js's real frame notice remaining === 0 (a screenshot forces a frame if rAF is idle).
    await page.screenshot({ path: name('win'), timeout: SHOT_TIMEOUT }).catch(() => {});
    const win = await page.evaluate(() => ({ won: window.__game.won, screen: document.getElementById('screen').className, display: getComputedStyle(document.getElementById('screen')).display, title: document.getElementById('screen-title').textContent, body: document.getElementById('screen-body').textContent, action: document.getElementById('screen-action').textContent }));
    result.screenshots.push(path.relative(REPO, name('win')));
    result.observations.win = win;
    const hitCount = targetLog.filter((t) => t.alive === false || t.remaining !== undefined).length;
    result.checks.targets = {
      pass: allDead === 0,
      detail: `remaining after shooting: ${allDead}/7; per target: ` + targetLog.map((t) => `#${t.i} ${t.alive === false ? 'dead' : t.alive === true ? 'alive hp=' + t.hp : 'n/a'} (shots ${t.shots}, hits ${t.hits}${t.aim && t.aim.dist ? ', dist ' + t.aim.dist : ''}${t.aim && t.aim.blocked ? ', blocked ' + t.aim.worldD + 'm' : ''})`).join('; '),
    };
    result.checks.win = { pass: win.won && /Tree Cleared/.test(win.title || '') && win.display !== 'none', detail: `won=${win.won} screen="${win.title}" body="${win.body}" action="${win.action}" display=${win.display}` };

    // Enter restarts (page reload) -> start screen again
    if (win.won) {
      const nav = page.waitForNavigation({ waitUntil: 'load', timeout: 60000 }).catch(() => null);
      await page.keyboard.press('Enter');
      await nav;
      await page.waitForTimeout(800);
      const after = await page.evaluate(() => ({ running: window.__game ? window.__game.running : null, screen: getComputedStyle(document.getElementById('screen')).display, title: document.getElementById('screen-title').textContent, remaining: window.__game ? window.__game.targets.remaining : null }));
      result.checks.restart = { pass: after.running === false && after.screen !== 'none' && after.remaining === 7, detail: `after Enter: running=${after.running} start screen display=${after.screen} title="${after.title}" targets=${after.remaining}` };
    }
  } catch (e) {
    result.checks.targets = { pass: false, detail: String(e).slice(0, 300) };
  }

  // ---------------- Phase 2: posed screenshots (real rendering) ----------------
  if (args.shots) {
    try {
      // Only if the page was not reloaded by the restart test (it reloads to a fresh page).
      if (!result.checks.restart) {
        await ev(() => {
          const g = window.__game, q = g.player, qa = window.__qa;
          // glide pose over open air near the start branch
          q.pos.copy(g.world.playerStart); q.vel.set(0, 0, 0); q.grounded = true; q.gliding = false; q.climbing = false; q.glideMeter = 1;
          q.camYaw = Math.atan2(q.pos.x, q.pos.z) + 0.5; q.yaw = q.camYaw; q.camPitch = 0.2; qa.step(3);
          qa.pos = q.pos.clone(); q.pos.x += 6; q.pos.z += 6; q.pos.y += 6;
        });
      } else {
        // Fresh page after restart: start it again, install a minimal driver for posing.
        await page.mouse.click(args.width / 2, args.height / 2);
        await page.waitForFunction(() => window.__game && window.__game.running === true, null, { timeout: 15000 });
        await ev(() => {
          const g = window.__game, q = g.player;
          g.__realRender = g.env.render;
          g.env.render = () => {};
          const fake = { keys: new Set(['Space']), first: true };
          g.input.down = (c) => fake.keys.has(c);
          g.input.pressed = (c) => { if (fake.first && c === 'Space') { fake.first = false; return true; } return false; };
          g.input.mouseDown = () => false;
          g.input.mousePressed = () => false;
          g.input.endFrame = () => {};
          g.input.locked = true;
          q.pos.copy(g.world.playerStart); q.vel.set(0, 0, 0); q.grounded = true; q.gliding = false; q.climbing = false; q.glideMeter = 1;
          q.camYaw = Math.atan2(q.pos.x, q.pos.z) + 0.5; q.yaw = q.camYaw; q.camPitch = 0.2;
          // simulate 90 frames: jump, then glide away from the trunk
          for (let i = 0; i < 90; i++) {
            const t = 200 + i / 60;
            const ps = q.update(1 / 60, g.input, t);
            g.animator.update(1 / 60, ps);
            g.world.update(1 / 60, t); g.targets.update(1 / 60, t); g.effects.update(1 / 60);
          }
        });
      }
      // Freeze the player at the current glide pose, restore rendering, and take one real frame.
      await ev(() => {
        const g = window.__game, q = g.player;
        if (g.player.update) { q.__realUpdate = q.update; q.update = function () { return this.state; }; }
        g.env.render = g.__realRender;
      });
      // force a frame / screenshot (slow under SwiftShader)
      await page.screenshot({ path: name('glide'), timeout: SHOT_TIMEOUT });
      result.screenshots.push(path.relative(REPO, name('glide')));

      // Glider close-up: point the camera at the character from the front-side.
      await ev(() => {
        const g = window.__game, q = g.player, T = g.THREE, cam = g.camera;
        q.pos.set(q.pos.x, q.pos.y, q.pos.z);
        const p = g.character.root.position;
        const yaw = g.character.root.rotation.y;
        const fwd = new T.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
        const side = new T.Vector3(fwd.z, 0, -fwd.x);
        cam.position.set(p.x + fwd.x * 1.75 + side.x * 1.0, p.y + 1.35, p.z + fwd.z * 1.75 + side.z * 1.0);
        cam.fov = 40; cam.updateProjectionMatrix();
        cam.lookAt(p.x, p.y + 0.72, p.z);
        cam.updateMatrixWorld(true);
        // freeze the camera: player.update is frozen, and env.update does not own the camera
      });
      await page.screenshot({ path: name('glider_closeup'), timeout: SHOT_TIMEOUT });
      result.screenshots.push(path.relative(REPO, name('glider_closeup')));
    } catch (e) {
      result.notes.push('posed screenshots failed: ' + String(e).slice(0, 200));
    }
  }

  // ---------------- final error collection ----------------
  result.checks.consoleErrors = { pass: result.consoleErrors.length === 0, detail: `${result.consoleErrors.length} console errors` };
  result.checks.pageErrors = { pass: result.pageErrors.length === 0, detail: `${result.pageErrors.length} uncaught runtime errors` };
  result.checks.requestFailures = { pass: result.requestFailures.length === 0, detail: `${result.requestFailures.length} failed network requests` };
  result.endedAt = new Date().toISOString();
  result.pass = Object.values(result.checks).every((c) => c.pass);
  await browser.close();
}

main().catch((e) => {
  result.pageErrors.push({ message: 'TEST HARNESS ERROR: ' + String((e && e.stack) || e), stack: '' });
  result.checks.harness = { pass: false, detail: String(e).slice(0, 400) };
  result.pass = false;
}).finally(() => {
  fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(result, null, 2));
  const lines = [];
  lines.push(`TARGET ${result.target}${result.offline ? ' (offline)' : ''}`);
  if (result.fps) lines.push(`FPS(real, swiftshader, ${result.fps.real.viewport}): ${result.fps.real.fps} (${result.fps.real.frames} frames in ${result.fps.real.seconds}s)`);
  for (const [k, v] of Object.entries(result.checks)) lines.push(`${v.pass ? 'PASS' : 'FAIL'}  ${k}: ${v.detail}`);
  if (result.consoleErrors.length) { lines.push('CONSOLE ERRORS:'); result.consoleErrors.forEach((e) => lines.push(`  - ${e.text} @ ${e.location && e.location.url}:${e.location && e.location.lineNumber}`)); }
  if (result.pageErrors.length) { lines.push('RUNTIME ERRORS:'); result.pageErrors.forEach((e) => lines.push(`  - ${e.message}\n${e.stack}`)); }
  if (result.requestFailures.length) { lines.push('REQUEST FAILURES:'); result.requestFailures.forEach((e) => lines.push(`  - ${e.url} ${e.error}`)); }
  if (result.notes.length) lines.push('NOTES: ' + result.notes.join(' | '));
  lines.push(`SCREENSHOTS: ${result.screenshots.join(', ')}`);
  lines.push(`RESULT ${result.pass ? 'PASS' : 'FAIL'}`);
  const text = lines.join('\n') + '\n';
  fs.writeFileSync(path.join(outDir, 'summary.txt'), text);
  console.log(text);
  process.exit(result.pass ? 0 : 1);
});
