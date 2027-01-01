# Agent B notes: character, combat, effects, UI, audio

Branch: `agent-b/character-combat`. Owner: Agent B. Files: `index.html`, `src/character/**`, `src/combat/**`, `src/ui/**`, `docs/agent-b-notes.md`, `docs/agent-b-screenshot.png`.

## What is in this half

### Character (`src/character/`)
- `textures.js`: procedural canvas textures, all generated in code (no image files): fur albedo + height (bump) + roughness sets (body, dark dorsal, cream belly), patagium skin with veins, brushed gunmetal (albedo/bump/roughness), stippled polymer, glow / muzzle flash / bark puff / ring sprites.
- `geometry.js`: `Builder` merges many dense primitives into one smooth mesh per material (keeps draw calls low), plus taper helpers and tuft placement.
- `model.js`: `createCharacter(scene)`.
  - Head: skull, brow, muzzle, cream chin, mouth line, glossy pink nose, big dark eyes with clearcoat and catchlights, inner pink ears with dark rims, cheek tufts, whiskers.
  - Body: torso with cream belly patch, dark dorsal saddle, spine and shoulder fur tufts, pelvis, tail root fluff.
  - Limbs: upper arm / forearm / hand (palm, pads, 4 fingers + thumb, dark claws), thigh / shin / foot (ankle, heel to ball, 4 pink toes + claws).
  - Tail: `rig.tail` = 10 chained `tail0..tail9` segments + `tailTip`, each a smooth ellipsoid with swept-back fur tufts and a dark tip.
  - Patagium: `rig.membraneL/R` are dynamic Coons-patch meshes rebuilt each frame from world positions of wrist, ankle and flank anchors (`rig.membraneAnchors`), with billow and flutter. `character.updateMembranes(time, flutter, sag)`.
  - Materials: `MeshPhysicalMaterial` with maps, bump, roughness maps, sheen (fur), clearcoat (eyes, nose, claws, membrane), anisotropy (gun metal).
  - Rig names: `hips, torso, head, earL, earR, armL, armR, foreArmL, foreArmR, legL, legR, footL, footR, tail[], handR, gunMount` plus extras `eyeL, eyeR, handL, shinL, shinR, membraneL, membraneR, membranes, tailTip`.
  - Feet at local y = 0, forward +Z, `root` added to scene.
  - `getMuzzleWorld(out)`: world position of `character.muzzleRef` (the active gun's muzzle) or `gunMount` if no gun is attached; updates world matrices first.
  - `setVisible(bool)`, `dispose()`, `baseHipsY`, `weaponKind` ('pistol' | 'smg', read by the animator for the support-hand pose).
- `poses.js` + `animation.js`: `new SugarGliderAnimator(character)`, `update(dt, state)`. `poses.js` holds the eight base-pose builders (pure functions that fill a channel object); `animation.js` holds weights, blending, phases, overlays, recoil, tail wave, eyes and membranes.
  - Mode weights (idle, walk, sprint, jump, fall, glide, climb, dead) are damped and blended per joint channel, then written to the rig. The animator never touches `root.position` / `root.rotation`; it only poses the rig (and moves `hips` inside `root`).
  - Poses: idle (breathing, look-around, ear twitch, tail sway), walk (biped, stride phase speed-matched), sprint (all fours, fast gallop cycle), jump, fall (spread), glide (arms/legs spread, body pitched, membranes flutter), climb (alternating overhead reach + paw scramble), dead (falls on side, eyes closed), plus overlays: land squash, hit flinch, climb-over-ledge mantle pulse, respawn stretch, aim/shoot, recoil, blink.
  - Aim: pistol one-handed, SMG two-handed (left hand supports); while gliding/falling only the right arm aims so the left wing stays spread.
  - Triggers: `state.hurt` rising edge → flinch; airborne→grounded with `vy < -2.2` → land; airborne→grounded while previously climbing → mantle; optional `state.mantling`; `animator.kick(strength)` / `animator.triggerMantle()` are public.

### Combat (`src/combat/`)
- `weapons.js`: `new CombatSystem({ scene, camera, character, world, input, effects, audio, hud, targets, player })`.
  - `buildPistol` and `buildSMG`: merged, beveled (`RoundedBoxGeometry`, cylinders, tori) models with steel / dark metal / polymer / accent materials: slide + serrations + ejection port, frame, trigger guard + trigger, angled grip + base plate, barrel + bushing + bore, recoil rod, rail, iron sights with accent dots, hammer, slide stop; SMG adds receiver, rail teeth, handguard ribs, barrel shroud + rings, muzzle brake, sight ring + post, charging handle, long mag, foregrip, stock rods + butt pad, sling loop.
  - Guns are attached to `character.rig.gunMount` (forward = +Z). Switching with `Digit1` / `Digit2` (0.3 s swap), reload with `KeyR` (and auto reload on empty trigger), ammo per gun, fire interval, bloom + movement/sprint/air spread growing with speed and airborne state, semi/auto behaviour, gun recoil spring, reload dip.
  - A shot: aim ray from `player.getAimRay(origin, dir)`, spread cone, `Raycaster` against `targets.hitMeshes` and `world.colliderMeshes` (nearest wins), then tracer from `character.getMuzzleWorld()`, muzzle flash + light, shell casing from the gun ejection port, hit sparks / bark puff, audio, `hud.hitMarker()`, `targets.damage(target, damage, hitPoint, dir)`.
  - `update(dt, time, playerState, input)` returns `{ ammo, ammoMax, weaponName, weaponIndex, reloading }`.
  - Pistol: 12 rounds, 40 damage, 0.27 s interval, tight spread. SMG: 30 rounds, 14 damage, 0.075 s interval, wider spread and bloom. Target HP 80 → pistol 2 hits, SMG 6 hits.
- `effects.js`: `new Effects(scene)`, pooled and allocation-free per frame: 30 tracers, 3 flash sprites + 2 pooled point lights, 26 shell casings with bounce, 16 puff sprites, 4 shockwave rings, one `Points` buffer for 110 sparks. API: `tracer(from,to)`, `muzzleFlash(pos)`, `shell(pos,dir)`, `impact(pos,normal,color)`, `spark(pos,normal,color,count,speed,life,gravity)`, `burst(pos,color)`, `update(dt)`, `dispose()`.
- `targets.js`: `createTargets(scene, spawnPoints)` creates 7 hovering "spore drones" on the spawn points (saucer shell, rim, seed fins, glowing core, vents, additive halo sprite; per-drone emissive materials so hits flash). They bob, sway and spin, flash/wobble on hit, and break into 16 instanced shards with a pooled `InstancedMesh` (amber/teal). Returns `{ group, targets, hitMeshes, remaining, update(dt, time), damage(target, amount, hitPoint), reset(), onBreak }`. `hitMeshes` (21 meshes) carry `userData.target`.

### UI (`src/ui/`, `index.html`)
- `hud.js`: `new HUD(document)`; `update(data)` handles health bar + low-health pulse + number + damage flash, ammo + low/empty + reload hint, weapon name + slot pips, targets count + progress bar, glide meter, crosshair state classes (`aiming`, `gliding`, `sprinting`, `reloading`, `hit`, `hit-big`), aim/glide indicator text, speed FX (`#speedlines` opacity/rotate/scale, `#vignette` opacity, CSS vars on `#hud`), hint pill. `showScreen(title, body, action)` / `hideScreen()`. `hitMarker(big)` flashes the crosshair.
- `audio.js`: `new AudioFX()`, procedural WebAudio only (noise buffer, oscillators, filters, compressor), `unlock()` builds/resumes the context; all methods are safe before unlock: `shoot(kind)`, `dryFire()`, `reload()`, `hit()`, `impact()`, `breakTarget()`, `jump()`, `land()`, `climb()` (throttled), `glide(bool)`, `sprintWind(active)`, `switchWeapon()`, `win()`.
- `style.css`: forest/dawn palette (canopy green glass cards, moss, peach/amber accent, cream text), serif display title, key-cap control grid, speed streaks, grain, damage flash, start/win screen with entrance animation, reduced-motion fallback.
- `index.html`: keeps every ID from the contract (`#game`, `#speedlines`, `#vignette`, `#hud`, `#hud-top-left`, `#health-wrap`, `#health-fill`, `#hud-top-right`, `#targets-left`, `#hud-bottom-left`, `#weapon-name`, `#ammo`, `#hud-bottom-center`, `#glide-meter`, `#glide-fill`, `#aim-indicator`, `#crosshair`, `#hint`, `#screen`, `#screen-title`, `#screen-body`, `#screen-action`) and adds `#damage-flash`, `#grain`, `#health-num`, `#targets-bar/#targets-fill`, `#ammo-wrap`, `#reload-hint`, `#weapon-slots`, `#glide-readout`, `#screen-card`, `#screen-controls`. Import map and `./src/main.js` script are unchanged.

## How A's modules plug in (no changes needed in `src/main.js`)
- `const character = createCharacter(scene); const animator = new SugarGliderAnimator(character);` — as in the seeded main.
- `PlayerController` keeps owning `character.root.position/rotation.y`; the animator only poses `rig.*` relative to `root` and moves `hips.position` inside `root`.
- Controller state → animator: `mode, speed, grounded, gliding, climbing, sprinting, sprintBlend, aiming, hurt, dead, vy, yaw` (all seeded). Optional: `climbing` may be true during climb; `mode: 'glide'` works even if `gliding` is false when airborne; `state.climbSpeed` speeds up the climb cycle (defaults to 1.4).
- CombatSystem adds two optional fields to the same `playerState` object each frame: `shooting` (bool) and `shotCount` (monotonic). The animator uses them for shoot pose hold and per-shot recoil. They are ignored if missing.
- `createWorld(scene)` needs `colliderMeshes` (raycast targets, any Mesh) and `targetSpawns` (7 Vector3). If fewer than 7 are provided, targets fall back to generated positions.
- `createEnvironment(...).render()` stays the single render call; effects/targets only add normal scene objects (3 pooled Sprite materials, 1 Points, 1 InstancedMesh, 2 PointLights that are intensity 0 when idle, 30 tracer meshes hidden until used). With bloom enabled, the drones' emissive cores and the additive tracers/flashes will glow.
- `hud.update(data)` accepts an optional `reloading` boolean (pass `cstate.reloading`) to show "Reloading" instead of "Press R"; without it the HUD still shows "Press R" at 0 ammo.
- Start screen: `hud.showScreen(...)` fills `#screen-title/#screen-body/#screen-action`; the static control list lives in `index.html` (`#screen-controls`). `#screen` keeps its click handler in `main.js`.

## Verification done (headless Chromium, SwiftShader, 1280x720)
- `node --check` on every JS file touched: pass.
- Test harness (not committed, `tmp/` is gitignored): real renderer + ACES tone mapping + PMREM environment + shadows, stub world/player/input, the real modules. Screenshot: `docs/agent-b-screenshot.png` (gliding, firing the SMG, drones across the tiers, HUD) - 440 px palette PNG (24 colours) to keep the repo and the remote commit small; the full 1280x720 source capture and the capture script stay in the local harness output (not committed).
- Poses reviewed on screen: idle (front/side/back/close), walk, sprint, jump, fall, glide, climb, aim pistol, aim SMG, aim while gliding, dead. No console errors or page errors in any run.
- Shooting: SMG hit a drone 5 times (80 → 10 HP), drone kill at 0 HP, `remaining` 6, `reset()` restores 7; pistol hit 40 damage; reload via R (ammo locked during reload, refilled after), empty-mag click auto reload; weapon switch via Digit1/2; world collider raycast path used by the same code (impacts tested through effects API).
- HUD: screen show/hide, health bar 55% + damage flash opacity, ammo/weapon text + slot active state, targets text, glide fill 40%, crosshair `sprinting` class, `speedlines` 0.92 / `vignette` 1 at sprintBlend 1, hint pill.
- Audio: `unlock()` → context `running` in headless; every sound method called without errors.
- Not run: the full game with A's real world/controller/camera (A's branch `agent-a/world-movement` was not on the remote when this branch was tested). Not measured: real-GPU frame rate; SwiftShader is software rendering.

## Still rough / known limits
- Fur is shell-free: dense merged meshes with fur normal/bump/roughness maps plus modelled tufts rather than per-strand hair. The tail reads as fluff but is still slightly segmented in silhouette.
- The patagium is a Coons patch driven by wrist/ankle world positions; when the arms hang at rest it collapses to a thin strip against the flank (it stretches fully only when arms/legs spread).
- The gun stays in the right hand during climb and death (a holster pose was not added).
- Sprint/trot cycles are hand-tuned procedurally; feet may slide slightly on the real uneven branches because the controller does not provide ground contact points.
- No decals (bullet holes) on bark; impacts are puff + chips + sparks.
- `document.exitPointerLock` and camera FOV are A's; speed FX only reacts to `sprintBlend` as the contract specifies.
