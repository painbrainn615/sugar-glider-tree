# Agent A notes: model, animations, menu and settings (polish round)

Branch: `agent-a/model-menu`. Owner: Agent A.
Files touched: `src/character/**` (model, animation, poses, textures), `src/ui/**` (new `menu.js`, plus `hud.js`, `audio.js`, `style.css`), `index.html`, `src/main.js`. `tools/build_single.py` was not changed.
Not touched: `src/world/**`, `src/player/**`, `src/core/**`, `src/combat/**`.

## 1. Character model (`src/character/model.js`, `textures.js`)

`createCharacter(scene)` keeps the same public API and rig names (`root`, `rig.*`, `rig.gunMount` same transform, `getMuzzleWorld`, `updateMembranes`, `setVisible`, `dispose`, `baseHipsY` 0.44, `weaponKind`, `muzzleRef`). New export: `EAR_REST`.

- Bigger, rounder chibi head, full cheeks, short muzzle, cream chin/cheek patches, dark dorsal stripe over the crown and a forehead stripe, dark stripes from the eye corners toward the ears.
- Bigger glossy dark eyes (clearcoat + env reflection) with three catchlights each, still `rig.eyeL/eyeR` so blink scaling works.
- Pink heart nose, small mouth line + philtrum, whiskers.
- Big rounded ears with dark rim, pink inner ear and cream base fluff.
- Cream belly/chest, grey-brown fur with softer modeled tufts (cheeks, crown, shoulders, arms, hips, spine, tail root), chubbier limbs, small pink paws with pads and tiny dark claws.
- Bigger fluffy tail: 10 chained segments with more and longer tufts plus a fluffy dark tip and a lighter tail fur texture.
- Patagium: same dynamic Coons patch flank-wrist-ankle, 12x9 quads, lighter warm material with slight emissive so thin skin glows on the shadow side.
- Fur textures repeat 2.4-2.6x; added a tail fur set. All textures are still generated in code (canvas).

## 2. Animations (`src/character/poses.js`, `animation.js`)

`SugarGliderAnimator` keeps the same API (`update`, `kick`, `triggerMantle`, same `KEYS`).

- New poses: idle, bouncy biped walk, all-fours bound/gallop sprint, jump, fall, glide (arms out/forward, legs wide/back, body pitched, head up, membrane flutter), climb, dead.
- Overlays: landing squash, hit flinch, mantle, respawn stretch, aim/shoot (pistol one-handed, SMG two-handed; while airborne only the right arm aims), recoil spring, blink, tail wave, membrane sag/flutter.
- New reload overlay driven by `state.reloading` (main.js copies `cstate.reloading` onto the player state; optional and guarded).
- Strides speed matched.

## 3. Menu and settings (`index.html`, `src/ui/menu.js`, `style.css`, `main.js`)

- `#screen` is still the single overlay and still drives the win screen (`hud.showScreen('Tree Cleared', ...)` / Enter reload). It starts in `.menu-mode`.
- Menu: shimmer title, tagline, **Play Game** (`#menu-play`), **Settings** (`#menu-settings`), compact control list, staggered entrances, drifting spores/dawn glow. Clicking the backdrop outside the buttons/panel still starts the game.
- Leaving the menu fades `#screen` out and removes it from layout after 460 ms (`hud.hideScreen()`).
- Behind the menu the real 3D scene runs: the glider idles on its start branch and a slow hero camera sits on the sun side, front-lighting the glider with the tree behind. Starting the game hands the camera back to `player.updateCamera`.
- Settings panel (`#settings-panel`) with Back, Reset defaults, Esc to close: mouse sensitivity 0.3-2.5, invert Y, master/music/sfx volume, graphics quality Low/Medium/High.
- Saved in `localStorage` under `sgt.settings.v1`, sanitized on load, guarded for private mode.
- Applied live in `main.js` (`applySettings`): sensitivity/invert scale `input.dx/dy` before the controller reads them; volumes go to `audio.setVolumes` (separate master/sfx/music buses + small procedural pad, no files); quality sets pixel ratio, sun shadows, bloom and god-ray intensity (Low 0.8 / off / 0.06 / 0.08, Medium 1.0 / on / 0.24 / 0.30, High 1.5 / on / 0.38 / 0.42) and calls `world.setQuality` when Agent B's hook exists.

## 4. Fitting with Agent B (`agent-b/world-polish`)

B's branch touches only `src/world/**`, `src/player/controller.js`, `src/core/textures.js` and `docs/agent-b-*`; no file overlap with this branch. Nothing is needed from B's side:

- `main.js` calls the same constructors and update order as before, with two small changes: `combat.update` now runs before `animator.update` so the aim/reload overlays see the current frame, and `pstate.reloading = cstate.reloading` is forwarded (combat already returns `reloading`).
- `applyGraphics` calls `world.setQuality(quality)` only if that method exists (guarded), so the old world is unchanged.
- A scratch merge of `agent-b/world-polish` + this branch was built and loaded: no console errors, menu and scene render, glider sits in front of B's new trunk/roots. B's start branch geometry differs a little from `main`, so the exact on-screen position of the menu glider may shift if B changes the start point again.

## 5. Checks

- `node --check` on every touched JS file: OK.
- `python3 tools/build_single.py --out dist/sugar_glider_tree.html`: OK, 856 KiB, one self-contained HTML file.
- `bash tools/run_smoke.sh --file-only`: passed once on this branch (all checks incl. win and restart, 0 console/page errors, 0 failed requests). On this slow software-rendering VM the win screenshot in the smoke harness occasionally hits its 120 s cap when the host is loaded, which fails the `win` check even though the logic is fine; an isolated headless run (kill all 7 targets, then one real frame) showed `won=true`, win screen shown, title "Tree Cleared", 35-45 s per frame. No code changes were made to the tests.
- Settings exercised in a headed-script run: sliders, invert, volumes, Low/Medium/High, Reset, Back; values persist in `localStorage` and apply live (pixel ratio, shadows, bloom, shafts, audio buses).
- Screenshots (1280x720, SwiftShader) were captured during the run: menu, settings panel, in-game character, close-ups for idle/glide/sprint/aim/climb, and the scratch merge with B's world. They were too large to upload through the GitHub app used to push this branch, so the PNG files are not part of this PR; the numbers above are the observed results.

## 6. Still rough / not tested

- Fur is modeled tufts + procedural bump/sheen, not strand hair. The tail can read slightly segmented in close-up.
- The patagium is a thin Coons patch and relies on a small emissive on its shadow side.
- Menu camera framing was tuned by eye on `main`'s and B's world; small shifts are expected if the start branch moves again.
- Audio was checked only for wiring (bus gains, no errors); nobody listened to the new ambient pad.
- Real GPU frame rate and the actual feel of the new animations on a real GPU were not measured (SwiftShader only).
