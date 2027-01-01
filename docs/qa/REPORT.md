# QA Report – Sugar Glider Tree

Agent C (QA and packaging). Date: 2027-01-01.

Tested code = local preview branch `agent-c/preview` (merge commit `c54ddfd`):

| Part | Branch | Commit |
| --- | --- | --- |
| Skeleton | `main` | `c1431ea` |
| World, controller, environment, main wiring | `agent-a/world-movement` | `17e41f0` |
| HUD, audio, weapons, targets, character, notes | `agent-b/character-combat` | `e671b46` |
| QA harness, build tool, this report | `agent-c/qa-packaging` | see PR |

Both agent branches were complete and pushed when the final run started.

## Deliverables

| Item | Path |
| --- | --- |
| Single-file offline build (850,482 bytes / 831 KiB, Three.js r170 bundled, no network) | `dist/sugar_glider_tree.html` |
| Build tool | `tools/build_single.py` |
| Smoke test (Playwright, Chromium headless) | `tests/smoke.mjs`, `tests/png.mjs` |
| One-command runner (HTTP test, build, `file://` offline test) | `tools/run_smoke.sh` |
| Headless system libraries bootstrap (local, gitignored) | `tools/sysroot.sh` |
| Raw results and screenshots | `docs/qa/http/`, `docs/qa/file/` |
| Screenshots (start, gameplay, glider close-up) | `docs/qa/start.png`, `docs/qa/gameplay.png`, `docs/qa/glider_closeup.png` |

## How to reproduce

```bash
cd tools && npm install && cd ..
bash tools/run_smoke.sh          # HTTP game, build single file, offline file:// game
```

`run_smoke.sh` downloads the local system libraries and fonts if needed. Node, npm and Python 3 are required. `node_modules/` and `tools/.sysroot/` are not committed.

Remote branch note: the branch `agent-c/qa-packaging` holds the sources, this report and the two `summary.txt` files. The generated single-file HTML (831 KiB), the PNG screenshots and `result.json` are in the local preview worktree under `dist/` and `docs/qa/`; `bash tools/run_smoke.sh` rebuilds all of them.

## Environment

- Linux VM, no GPU. Chromium 131 headless (`--headless=old`) via Playwright 1.48.2, WebGL on SwiftShader (software), 1280x720, SwiftShader frame rate 0.17–0.33 fps.
- Test setup: `requestPointerLock` is shimmed because headless Chromium crashes on pointer lock. Fonts come from a local fontconfig in `tools/.sysroot/`.
- The test has two layers:
  - **Real rendering layer**: real page load, real DOM click on the start button, real DOM `W` key, screenshot of start, gameplay, glide pose and win screen.
  - **Deterministic layer**: drives the real game systems (controller, combat, targets, HUD, audio hooks, main loop functions) through `window.__game` (exposed by A's `main.js`) with fake key/mouse state on the real `input` object, fixed 1/60 s steps. Teleports (`__qaAimAt`, `__qaAimCorrect`, `__qaRay` hooks inside the test) are used only to place the player and aim at each drone for the targets check.

## Results

Final run summaries: `docs/qa/http/summary.txt`, `docs/qa/file/summary.txt`. Each run also writes `result.json` and the screenshots into the same folder.

| Check | HTTP (`http://127.0.0.1:8080/`) | Offline (`file://…/dist/sugar_glider_tree.html`) |
| --- | --- | --- |
| Result | **PASS** (24/24 checks) | **PASS** (24/24 checks) |
| Load | PASS, HTTP 200 | PASS, offline load, no network requests |
| Start screen | PASS: "Sugar Glider Tree" / "Click to play" | PASS |
| Start click | PASS: screen hides, `running=true` | PASS |
| Canvas non-blank | PASS: mean 77.3, std 46.1, 2180 colours, diff vs empty 0.91 | PASS: mean 77.9, std 46.2, 2141 colours, diff vs empty 0.91 |
| Console errors / uncaught errors / failed requests | 0 / 0 / 0 | 0 / 0 / 0 |
| HUD at start | PASS: Pistol 12 / 12, Targets 7 / 7, health and glide bars full | PASS |
| W / A / S / D | PASS: 2.77 m / 0.81 m / 0.83 m / 1.07 m | PASS |
| Shift sprint | PASS: speed 9.1, FOV 73.2, speed lines, vignette, "Sprinting" | PASS |
| Space jump | PASS: `jumped=1`, vy 8.03, airborne | PASS |
| Hold Space glide | PASS: mode `glide`, meter 0.963, HUD "Gliding" 96.5 %, release tucks wings | PASS |
| E climb (W up, Space drop) | PASS: climb mode, y 2.71 → 4.04, Space drops to glide | PASS |
| Mouse look | PASS: yaw −0.220 per 100 px, pitch clamps to [−0.32, 1.08] | PASS |
| Shoot (pistol click) | PASS: ammo 11 → 10, HUD follows, 1 shot | PASS |
| 2 switch SMG + hold fire | PASS: SMG 30 / 30, 30 → 24 in 0.5 s | PASS |
| R reload | PASS: full magazine after 1.8 s (HUD hint bug below) | PASS |
| 1 switch pistol | PASS: Pistol 10 / 12 | PASS |
| Right mouse aim | PASS: FOV 47.2, "Aiming", crosshair `aiming` | PASS |
| Targets (7 drones) | PASS: 0/7 left, each killed with 6 SMG hits | PASS |
| Win screen | PASS: "Tree Cleared", Enter prompt | PASS |
| Enter restart | PASS: back to start screen, targets reset to 7 | PASS |
| Glider visible | PASS: visible on branch in gameplay, full spread-eagle glide and close-up screenshots | PASS |
| Lighting | PASS (visual): dawn sky, warm sun glow, light shafts, long shadows, fog, post-processing visible in screenshots | PASS |

Frame rate: only software rendering was available. Measured 0.33 fps at 1280x720 (2 frames in 6 s; same for HTTP and offline runs) and 0.83 fps at 640x360. This is SwiftShader, not a real GPU, so it says nothing about real performance.

## Bugs

Ranked by severity. These were found by code inspection and by the test. None were fixed (files not owned by Agent C).

### High – jump and landing sounds fire every frame

- Where: `src/player/controller.js:304` resets only `ev.hurt, ev.respawned, ev.grabbed, ev.dropped` per frame. `ev.jumped` (set at lines 424, 439) and `ev.landed` (lines 384, 546) are never cleared per frame. `src/main.js:100-101` then calls `if (ev.jumped && audio.jump) audio.jump();` and `if (ev.landed && audio.land) audio.land();`.
- Effect: after the first jump, `audio.jump()` runs every frame for the rest of the match; after the first landing, `audio.land()` does the same. Each call creates new WebAudio nodes, so sound stacks and CPU/audio load grows.
- Not caught by the smoke test because the test does not listen to audio output. It is visible in `window.__game.player.events.jumped` staying at 1 between frames.
- Suggested fix (Agent A): add `ev.jumped = 0; ev.landed = 0;` to the reset line 304.

### Low – HUD never shows the reload state

- Where: `src/main.js:115-130` calls `hud.update({...})` without `reloading: cstate.reloading`. `src/ui/hud.js:113` reads `d.reloading` (defaults to false), and uses it for the `Reloading` hint (line 126) and the crosshair `reloading` class (line 189).
- Effect: the reload hint stays empty during reload and the crosshair/ammo block never shows the reload style. Ammo still refills correctly. Observed in the test: reload hint `""` during reload, ammo 30 / 30 after.
- Suggested fix: pass `reloading: cstate.reloading` in the `hud.update` call.

### Info – HUD targets label has no space before the count

- Where: `src/ui/hud.js:150-158` builds `Targets` and `7 / 7` as two adjacent `<span>`s with no gap.
- Effect: text reads `Targets7 / 7`. Cosmetic only.

### Info – climb event never fires

- Where: `controller.js` uses `events.grabbed` for climb start and `main.js:102` maps `ev.grabbed` to `audio.climb`, but the test shows `events.grabbed=0` when E starts a climb; only `climbing` becomes true. So the climb sound never plays.
- Low impact (no dedicated climb sound triggered); belongs to Agent A.

## Not tested

- Real GPU frame rate and smoothness (no GPU in the test VM; SwiftShader gives < 1 fps).
- Audio output by ear: only the audio hook calls and event counters were inspected, not sound quality, loudness or the High bug's audible effect.
- Real pointer-lock mouse feel (headless Chromium pointer lock is shimmed); mouse look was verified through the real `input` handlers with synthetic movement.
- Full mouse-aimed playthrough by a human: targets were killed with test teleport vantages and exact camera aim, not by free play.
- Other browsers (Firefox, Edge, Safari), mobile/touch, and gamepads.
- Long sessions / memory growth beyond the few minutes of the test.
- Editor, linters or unit tests: the project has none.
