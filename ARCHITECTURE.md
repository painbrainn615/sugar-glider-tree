# ARCHITECTURE AND OWNERSHIP

Repo: https://github.com/painbrainn615/sugar-glider-tree

## Ground rules

- Vanilla HTML, CSS and JavaScript ES modules. No bundler and no build step. Three.js r170 via import map (CDN).
- Runs in a desktop browser from a static server: `python -m http.server 8080`, then http://localhost:8080.
- Two agents work in parallel on separate branches and open one PR each into `main`:
  - Agent A branch: `agent-a/world-movement`
  - Agent B branch: `agent-b/character-combat`
- Each agent edits ONLY the files it owns. If a contract change is truly needed, make it backward compatible, document it in `docs/contract-notes.md` (your own file), and tell the other side in your PR description.
- Both agents can read everything in the repo. Do not merge the other agent's branch or edit its files.
- Keep it performant: instancing, capped pixel ratio, pooled particles and bullets, no per-frame allocations in the loop, shadow map tuned.
- Everything is screen-space browser code: no game injection, no external accounts.

## Ownership

Agent A (world + movement):
- `src/main.js` (final integration wiring, owned by A)
- `src/core/**` (input, math helpers)
- `src/world/**` (tree.js, environment.js, any extra world files)
- `src/player/**` (controller.js, camera, movement, climbing, gliding)
- `docs/contract-notes.md`

Agent B (character + combat + UI):
- `index.html`
- `src/character/**` (model.js, animation.js, any extra character files)
- `src/combat/**` (weapons.js, targets.js, effects.js, any extra combat files)
- `src/ui/**` (hud.js, audio.js, style.css)
- `docs/agent-b-notes.md`

Shared read-only: `README.md`, `ARCHITECTURE.md`, `.gitignore`, `assets/**` (put new assets under `assets/a/` or `assets/b/`).

## Module contract

### src/core/input.js (A owns, seeded)
`createInput(canvas)` returns:
- `down(code)` bool: key held (e.g. 'KeyW', 'ShiftLeft', 'Space', 'KeyE', 'KeyR')
- `pressed(code)` bool: key went down this frame (cleared by `endFrame()`)
- `mouseDown(button)` bool: 0 left, 2 right
- `mousePressed(button)` bool: click edge this frame
- `dx`, `dy`: mouse movement since last frame (pointer lock)
- `locked` bool, `requestLock()`
- `endFrame()`: clears edges and mouse deltas. Called by main after all updates.

### src/world/tree.js (A owns)
`createWorld(scene)` returns an object with at least:
- `playerStart`: THREE.Vector3, feet position on the forest floor or first branch
- `targetSpawns`: Array of 7 THREE.Vector3 spread across tiers (used by B for targets)
- `colliderMeshes`: Array of THREE.Mesh used for bullet raycasts (bark, branches, trunk, ground)
- `groundY`: number
- `update(dt, time)`: gentle wind sway and anything animated
- Any collision helpers A needs for its controller (internal to A).

### src/world/environment.js (A owns)
`createEnvironment({ renderer, scene, camera })` returns:
- `update(dt, time, playerState)`: sun and light animation, particles, fog, camera-attached effects
- `render()`: draws the scene (owns the post-processing composer: bloom, output)
- `resize(w, h)`
- `sunDir`: THREE.Vector3
It owns sky, fog, HDRI or PMREM environment lighting, sun shadow, volumetric light shafts, drifting pollen and leaves, bloom and tone mapping.

### src/character/model.js (B owns)
`createCharacter(scene)` returns:
- `root`: THREE.Object3D; controller moves `root.position` (feet at local y=0) and sets `root.rotation.y = yaw` (forward = +Z). Add it to the scene.
- `rig`: named parts animator uses (`hips`, `torso`, `head`, `earL`, `earR`, `armL`, `armR`, `foreArmL`, `foreArmR`, `legL`, `legR`, `footL`, `footR`, `tail` (array of segments), `handR`, `gunMount`, and references to the patagium membranes).
- `gunMount`: THREE.Object3D where B's CombatSystem attaches the current gun model.
- `getMuzzleWorld(out)`: fills `out` (Vector3) with the muzzle world position and returns it.
- `setVisible(bool)` optional.
- `dispose()` optional.

### src/character/animation.js (B owns)
`export class SugarGliderAnimator { constructor(character) }`
- `update(dt, state)` procedurally animates the rig: idle, walk (2 feet), sprint (all fours), jump, fall, glide (arms and legs spread, flap flutter), land, climb loop, climb over ledge, aim and shoot on foot, aim and shoot in air, hit flinch, death/respawn. Smooth blends, feet speed-matched.
- `state` is the player state from the controller:
  `{ mode, speed, grounded, gliding, climbing, sprinting, sprintBlend, aiming, shooting, hurt, dead, vy, yaw }`
  mode is one of `idle|walk|sprint|jump|fall|glide|climb|dead`.

### src/player/controller.js (A owns)
`new PlayerController({ camera, input, world, character, env })`
- Owns player physics and the third-person camera. Moves `character.root`.
- `update(dt, input, time)` updates movement and camera and RETURNS playerState:
  `{ position (Vector3), velocity (Vector3), yaw, mode, speed, vy, grounded, gliding, climbing, sprinting, sprintBlend, aiming, health, maxHealth, glide, hurt, dead }`
- `getAimRay(outOrigin: Vector3, outDir: Vector3)` fills camera aim origin and direction (for B's shooting).
- Mechanics: camera-relative WASD, smooth turning, orbit camera with mouse clamped against the trunk, Shift sprint on all fours with FOV widen and screen speed effects, Space jump and hold-to-glide with lower gravity and steering, E grab/climb on branches and trunk with edge mantle, fall off with Space, fall reset respawn to last branch, health, hurt cooldown.
- `sprintBlend` 0..1 and `glide` 0..1 feed the HUD and effects.

### src/combat/effects.js (B owns)
`new Effects(scene)` pooled effects: tracers, muzzle flash light, shell casings, bark impact puffs, hit sparks, break bursts.
- `update(dt)`
- Methods called by weapons/targets: `tracer(from, to)`, `muzzleFlash(worldPos)`, `impact(worldPos, normal)`, `shell(worldPos, dir)`, `burst(worldPos, color)`, etc.

### src/combat/targets.js (B owns)
`createTargets(scene, spawnPoints)` breaks targets hanging or floating across tiers.
- `group` (Object3D, already added to scene), `targets` array, `remaining` number
- `update(dt, time)` sway and drone motion
- `damage(target, amount, hitPoint)`; targets react to hits and break apart
- `reset()` optional

### src/combat/weapons.js (B owns)
`new CombatSystem({ scene, camera, character, world, input, effects, audio, hud, targets, player })`
- Owns gun models (pistol and compact SMG, 3D with metal and polymer materials), aiming pose attach to `character.gunMount`, ammo, reload, spread, switching with 1 and 2, shooting.
- `update(dt, time, playerState, input)` handles fire (input.mouseDown(0) or mousePressed(0)), reload (KeyR), switches, bullet raycasts against `world.colliderMeshes` and `targets`, effects and audio. Works while standing, sprinting, gliding and in mid air.
- Returns `{ ammo, ammoMax, weaponName, weaponIndex }` for the HUD.
- Calls `character.getMuzzleWorld()` and `player.getAimRay()` for shots.

### src/ui/hud.js (B owns)
`new HUD(document)` and `hud.update(data)` where data is:
`{ health, maxHealth, glide, speedFX, ammo, ammoMax, weapon, weaponIndex, targetsLeft, targetsTotal, aiming, gliding, sprinting }`
- Updates DOM: health bar fill (#health-fill width %), ammo text (#ammo "12 / 12"), weapon name (#weapon-name), targets left (#targets-left "Targets 2 / 7"), glide meter fill (#glide-fill width %), crosshair state, glide/aim indicator (#aim-indicator), speed FX: #speedlines and #vignette opacity/transform from speedFX, damage flash on health drop.
- `showScreen(title, body, action)` fills #screen-title, #screen-body, #screen-action and shows #screen overlay. `hideScreen()` hides it.

### src/ui/audio.js (B owns)
`new AudioFX()` WebAudio procedural sounds (no external files): `unlock()` on first user gesture, `shoot(kind)`, `reload()`, `hit()`, `breakTarget()`, `jump()`, `glide(bool)`, `land()`, `climb()`, `sprintWind(active)`, `win()`.

### index.html (B owns, seeded)
Contains the canvas #game, HUD elements, overlays and the import map. Keep all IDs above.

### src/main.js (A owns, seeded)
Creates renderer, scene, camera, input, environment, world, character, animator, player, effects, targets, audio, hud, combat; runs the loop; calls `hud.update`, handles win screen and restart. Do not rewrite the wiring contract without updating this file and ARCHITECTURE.md.

## Definition of done
- Game runs from the repo with zero console errors at http://localhost:8080.
- Tree has 4 to 5 readable tiers with gliding gaps and climb routes.
- Sugar glider stands and walks on 2 feet, sprints on all fours with FOV and screen effects, glides with spread flaps, climbs with claws.
- Two guns fire while on foot and in the air; 7 targets across tiers; win screen; HUD; README controls.
