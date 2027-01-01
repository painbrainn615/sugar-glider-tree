# Contract notes from Agent A

All changes are backward compatible with ARCHITECTURE.md. Agent B needs no change to plug in.

## What Agent A provides (as contracted)

- `src/core/input.js`: unchanged API (`down`, `pressed`, `mouseDown`, `mousePressed`, `dx`, `dy`, `locked`, `requestLock`, `endFrame`). Arrow keys also move the player (fallback).
- `src/world/tree.js` -> `createWorld(scene)`: returns `playerStart`, `targetSpawns` (7 `Vector3`), `colliderMeshes` (bark tree, pad caps, forest floor), `groundY = 0`, `update(dt, time)`.
- `src/world/environment.js` -> `createEnvironment({ renderer, scene, camera })`: returns `update(dt, time, playerState)`, `render()`, `resize(w, h)`, `sunDir`. Owns the composer (bloom, ACES output, vignette + grain).
- `src/player/controller.js` -> `new PlayerController({ camera, input, world, character, env })`:
  - `update(dt, input, time)` returns the shared `playerState`:
    `{ position, velocity, yaw, mode, speed, vy, grounded, gliding, climbing, sprinting, sprintBlend, aiming, shooting, health, maxHealth, glide, hurt, dead }`.
  - `mode` is `idle | walk | sprint | jump | fall | glide | climb | dead` (plus `shoot` never set by A; B may set `state.shooting` each frame for the animator, A does not overwrite it).
  - `position` and `velocity` are live `Vector3` references (they are mutated, not replaced). Do not keep them across frames as copies; copy if you need a snapshot.
  - `getAimRay(outOrigin, outDir)` fills the camera position and forward direction.
- `src/main.js`: same wiring order as seeded. Extras:
  - `world.setAnisotropy(renderer.capabilities.getMaxAnisotropy())` is called after world creation.
  - `player.events = { landed, jumped, hurt, respawned, grabbed, dropped }` counters are refreshed each `player.update(...)`; main uses them to call `audio.jump()`, `audio.land()`, `audio.climb()`, `audio.glide(bool)`, `audio.sprintWind(bool)`. All calls are guarded with `if (audio.x)`.
  - `window.__game` exposes all systems for debugging and tests.
  - HUD data adds `hint`, which ARCHITECTURE.md already shows in the seeded `hud.update` call.

## Extra A-side helpers (not part of B's contract)

`world`: `trunkRadiusAt(y)`, `groundAt(x, z, fromY, out)`, `branchClosest(b, x, z, out)`, `findBranchGrab(...)`, `findTrunkMantle(...)`, `getCameraDistance(...)`, plus read-only `branches`, `roots`, `pads`, `tiers`, `crownY`, `floorRadius`, `playerStartYaw`, `materials`, `textures`. These exist for the controller and camera only.

`player`: `damage(amount)` (B may call it, e.g. for hazards), `respawn()`, `health`, `lastSafe`, `onSurface`.

## Gameplay tuning that affects B

- Player forward is +Z, `character.root.rotation.y = yaw` (as contracted). `root.position` is the feet position.
- Player capsule centre is about 0.5 m above `root.position`; camera target is `root.position.y + 0.96`, orbit distance 4.55 m (2.9 m while aiming). Muzzle / gun should sit within about 0.6 m of the root.
- `playerStart` is on the first Tier 1 bough (about 7.8 m above the floor), facing the trunk. `yaw = playerStartYaw`.
- `targetSpawns` sit 2.3 to 2.6 m above tip pads / a mid-bough / the crown pad, spread over all 5 tiers (2, 1, 2, 1, 1).
- Sprint speed 9.2 m/s, walk 5.4 m/s, jump 8.4 m/s, glide 10.6 m/s with about -1.5 m/s sink. `glide` meter drains while gliding (about 11 s) and refills on ground / while climbing.
- Hard landings on the forest floor (`vy < -11.5`) cost health and respawn the player on the last branch. The forest floor itself is walkable; the trunk can be climbed from the floor with E.
- `aiming` (right mouse) narrows FOV to 47 and locks facing to the camera yaw while grounded, so shots go where the camera points.
- Climbing: E grabs the trunk (within about 1 m of the bark) or a bough ledge while airborne. W/S climb up/down, A/D slide sideways. Climbing up past a bough root mantles onto it; reaching the top mantles onto the crown pad; S at the floor lets go; Space drops off.
