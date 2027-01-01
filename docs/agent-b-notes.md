# Agent B notes: scanned textures round (round 3)

Branch: `agent-b/scanned-textures`, cut from `agent-b/world-polish` (PR #4, round 2); one PR into `main`. Owner: Agent B (this round). Files touched: `src/world/scanned.js` (new), `src/world/texdata.js` (new, generated data URIs), `src/world/geometry.js`, `src/world/grass.js`, `src/world/tree.js`, `docs/agent-b-notes.md`, and the before/after screenshots `docs/agent-b-world-v2-{before,after}-{ground,roots,trunk,grass,bough,wide}.jpg`. Nothing outside `src/world/**`, `src/player/**`, `src/core/**`, `docs/agent-b-notes.md` was changed (`src/main.js`, `index.html`, `src/character/**`, `src/ui/**`, `src/combat/**`, `tools/**` untouched; branch `agent-a/model-menu` was not read or merged).

## What changed

### 1. Real scanned CC0 textures replace the code-painted ones (`src/world/texdata.js`, `src/world/scanned.js`, `src/world/tree.js`)
All source assets are Poly Haven CC0 (https://polyhaven.com, license CC0), downloaded at 1k from the Poly Haven files API, recompressed at build time and embedded as base64 data URIs in `src/world/texdata.js`. The game never fetches anything at runtime (offline single-file build stays clean).

| Asset id (Poly Haven, CC0) | Used for | Embedded maps |
| --- | --- | --- |
| `knotted_pine_bark` | main trunk (`tree-trunk`) | diffuse 1024, nor_gl 1024, rough 512 |
| `japanese_camphor_bark` | big boughs, twigs, far background trunks (`tree-boughs`, `far-trunks`) | diffuse 512, nor_gl 512, rough 256 |
| `roots` | buttress roots (`tree-roots`) | diffuse 512, nor_gl 512, rough 256 |
| `forest_leaves_04` | forest floor base (`forest-floor`, 13x13 repeat) | diffuse 1024, nor_gl 1024, rough 512 |
| `leaves_forest_ground` | alt leaf-litter patches blended on the floor | diffuse 512, nor_gl 512 |
| `forrest_ground_01` | bare soil patches blended on the floor | diffuse 512, nor_gl 512 |
| `rock_boulder_dry` | rock base (`rocks`) | diffuse 512, nor_gl 512, rough 256 |
| `mossy_rock` | mossy patches blended on rocks, moss cushions / pad moss, vines | diffuse 512, nor_gl 512, rough 256 |
| `forest_ground_04` | rock/ground mix blended at rock bases | diffuse 512, nor_gl 512 |
| `grass_medium_01` (model, 1k cutout) | scanned grass clumps (atlas rebuilt from diff+alpha) | 2-clump atlas 512x256 WebP (alpha), diffuse only |
| `fern_02` (model, 1k cutout) | fern clumps + scanned foliage-spray atlas for leaf cards | 2-frond atlas 256x512 WebP, spray atlas 512x512 WebP (alpha), diffuse only |

- Roughness maps are kept for bark, roots, floor, rocks and moss; they are dropped for the grass/fern/foliage cutouts and for the secondary blend sets where they do not matter visually. Normal maps (OpenGL convention `nor_gl`) are used on every opaque surface.
- No UV change was needed: round 2 already had `u` around the trunk/boughs/roots with `v` along them, so the scanned grain runs along the trunk, roots and boughs. Trunk: tile 2.2 m, integer wraps per row; boughs 3 wraps, roots 2, twigs 1; pads cylindrical sides + planar tops; rocks spherical. Textures get anisotropic filtering through `world.setAnisotropy(max)`.
- Tiling breaks: the floor material mixes `leaves_forest_ground` and `forrest_ground_01` into `forest_leaves_04` in a world-space shader blend (`addWorldBlend`, noise-masked patches, colour + normal maps), rocks mix `mossy_rock` (upper / noisy areas) and `forest_ground_04` (near the soil) into `rock_boulder_dry`, and the trunk/bough/root geometry carries vertex colours: darker furrow crevices, a moss tint on the shaded north side, near the root flare and on bough tops.
- Topology change (backward compatible): the old single `tree-bark` mesh is now three meshes with their own scanned bark set: `tree-trunk`, `tree-boughs`, `tree-roots`. `world.colliderMeshes = [tree-trunk, tree-boughs, tree-roots, tree-pads, forest-floor, rocks]`. `world.materials` gains `boughMat` and `rootMat`; `world.textures` gains the scanned sets (old keys `barkTex`, `mossTex`, `groundTex`, `rockTex`, `leafTex`, `singleLeafTex` still exist; `barkTex` is still a `{map, normalMap, roughnessMap}` set). All round 1/2 world exports and helpers are unchanged.

### 2. Scanned grass with real depth (`src/world/grass.js`, `src/world/scanned.js`)
- Layer 1 `floor-grass-clumps`: 3,200 instances of a merged scanned clump = 4 crossed, gently bent cutout cards (2 per scanned clump from the `grass_medium_01` diff+alpha atlas), 32 tris per clump, 1 draw call. Vertex colour gradient (dark base -> bright tip) + per-instance colour palette variation. Alpha cutout (`alphaTest 0.38`), casts and receives shadow.
- Layer 2 `floor-grass-blades`: the round 2 code-blade grass kept as a cheap in-between / distant layer, 12,000 blades x 6 tris = 72,000 tris, 1 draw call, 18 tris/clump equivalent is far denser than before at the same triangle budget.
- Wind: both layers sway in the vertex shader (`onBeforeCompile`, `uTime` uniform; clumps use an `aFlex` attribute, blades use `uv.y`); `world.update(dt, time)` only writes the shared uniform. No per-frame allocations. Both meshes are frustum-culling disabled instanced meshes spread over the clearing with distance-weighted density (dense < 8 m and around the roots, thin to 27 m for clumps / 33 m for blades).
- `world.setQuality('low'|'medium'|'high'|0..2|{level, shadows})` now scales both layers (40% / 72% / 100%) and toggles shadow casting of both at `high` only; rock shadows off at `low`. Verified counts: high 3200 clumps + 12000 blades, medium 2304 + 8640, low 1280 + 4800 (no shadows).

### 3. Scanned ferns and foliage (`src/world/scanned.js`, `src/world/tree.js`)
- `ferns`: 220 instances of a merged fern clump built from 7 bent frond cards sampling the scanned `fern_02` fronds (42 tris/clump, 9,240 tris, 1 draw call), scattered beside roots (60%) and around rocks (40%), per-instance tint, wind sway, receive shadow. Placement avoids the trunk and rock interiors.
- `leaf-clusters` (437 cards, 1 draw call) and `far-canopy` (238 cards) now use a scanned foliage-spray atlas built from rotated `fern_02` frond cutouts (diffuse + alpha), instead of the old painted leaf-cluster texture. `makeLeafClusterTexture` / `makeSingleLeafTexture` stay exported from `src/core/textures.js`; `environment.js` (untouched) still uses the single-leaf texture for falling leaves.

### 4. Less geometric world (`src/world/geometry.js`, `src/world/tree.js`)
- Trunk: `trunkSurfaceRadius(theta, y)` (still the single source for render, player collision, climbing and camera) now has slow silhouette wobble (theta harmonics 2/3/5/7 with height phases), uneven buttress lobe amplitude/phase per lobe, and an asymmetric root flare. The trunk mesh is 112 rows x 96 radial (21,312 tris, up from 13,824). Collision and climb offsets follow automatically.
- Boughs / roots / twigs: sweep geometry now adds low-frequency ridges along the length (ridges 2, 3, 5, 7, 11 with independent seed/phase per sample), extra radius wobble along roots; boughs 18 radial (11,568 tris total), roots 12 radial (3,456 tris) with 16 samples. Displacement stays within `ridgeAmp` (6-6.5% of tube radius, about the same as round 2), so the analytic tube collision still matches the visible surface within a few cm.
- Ledge pads: irregular rim edge amplitude raised (10% + 6.5% + 4% + 2% harmonics) and small rim height ripple; collision still uses the disc (0.95 r) and the pad top; the ripple is <= 3.5 cm.
- Rocks: 4 more noise octaves in `buildRockGeometry` (up to frequency ~17) for a more broken boulder silhouette; collision unchanged (dome approximation, narrower than the displaced visual by design).
- Moss cushions: fewer, rounder, green-tinted scanned moss; no flat moss discs on top of roots (vertex tint + scanned roots map now carry root moss).

### 5. Mood / environment
Forest dawn mood, fog, lights, post-processing and `src/world/environment.js` were not changed.

## Size and cost
- Single-file HTML: `dist/sugar_glider_tree.html` = **3,536,310 bytes (3,453 KiB / 3.37 MiB)**, under the ~8 MB budget. `src/world/texdata.js` is 2,670,045 bytes (2.0 MB of recompressed images -> 2.55 MB base64).
- World triangles (high quality): **224,640** total (after reducing the moss cushions from detail 2 to detail 1): tree-trunk 21,312; tree-boughs 11,568; tree-roots 3,456; tree-pads 13,200; pad-moss 5,280; rocks 3,780; vines 1,920; moss-blobs 12,240 (153 x 80); leaf-clusters 3,496; ferns 9,240; floor-grass-clumps 51,200 (3,200 x 32); floor-grass-blades 72,000 (12,000 x 6); far-trunks 1,360; far-canopy 476; forest-floor 14,112. Round 2 was ~200k including 17k blades (102k tris).
- World draw calls: 15 meshes (`forest-floor`, `tree-trunk`, `tree-boughs`, `tree-roots`, `tree-pads`, `pad-moss`, `rocks`, `vines`, `moss-blobs`, `leaf-clusters`, `ferns`, `floor-grass-clumps`, `floor-grass-blades`, `far-trunks`, `far-canopy`); round 2 had 13 world meshes (one shared bark mesh). Shadows add a depth pass for shadow casters. No per-frame allocations were added.

## Verification done (headless Chromium, SwiftShader)
- `node --check` on `src/world/tree.js`, `src/world/geometry.js`, `src/world/grass.js`, `src/world/scanned.js`, `src/world/texdata.js`: pass (collision.js was read, unchanged).
- `python3 tools/build_single.py --out dist/sugar_glider_tree.html`: pass, 3,536,310 bytes.
- `bash tools/run_smoke.sh --file-only`: **RESULT PASS**, 22/22 checks, 0 console errors, 0 page errors, 0 failed requests (`wasd`, `sprint`, `jump`, `glide`, `climb`, `shoot`, `switch2`, `shootSmg`, `reload`, `switch1`, `aim`, `targets` 0/7, `win`, `restart`). SwiftShader FPS: 0.5 (3 frames in 6 s, 1280x720) - software rendering, not a GPU number; round 2 reported 0.17-0.67 on this VM.
- Extra world checks (script in `tmp/`, not committed) - pass, 0 console errors: world API fields all present; colliders as listed above; trunk collision pushes a player placed 0.5 m inside a buttress lobe out to the real surface (surface 5.29 m at feet, pushed to 5.52 m); root side collision pushes to 1.00 m (needs 0.99); `groundAt` returns `root` (y 1.29) and `rock` (y 1.18) tops; a bullet raycast hits `tree-trunk` at 16.94 m; `setQuality` counts as above; `setAnisotropy(8)` runs without error.
- Screenshots (1280x720, SwiftShader, offline single-file build, same camera poses for both): `docs/agent-b-world-v2-before-{ground,roots,trunk,grass,bough,wide}.jpg` (base `agent-b/world-polish`) and `docs/agent-b-world-v2-after-{...}.jpg` (this branch).
- Not tested: real GPU frame rate and feel (SwiftShader only); a real mouse-driven play session; the parallel `agent-a/model-menu` branch was not read or merged, `src/main.js` and `index.html` were not touched.

## Still rough / known limits
- The scanned foliage-spray atlas is built from `fern_02` fronds, so canopy leaf cards read as fern-like sprays rather than broadleaf clusters. They are real scanned cutouts but visually closer to epiphytic ferns on the boughs than to a broadleaf crown.
- Grass clump cards are camera-facing-ish crossed cards; from straight above they show their flatness. Scanned grass normals/roughness were skipped to save budget; grass shading relies on vertex + instance colour and the scanned diffuse.
- `leaf-clusters` and `far-canopy` cards are still thin cutout cards and do not block bullets (same as round 2).
- Collision is still analytic: boughs/roots use a round tube (the ridges add up to ~6.5% radius), pads use a flattish disc with a <= 3.5 cm rim ripple, rocks use a narrower dome approximation than the displaced mesh.
- Trunk silhouette wobble and lobe amplitude change the collision radius slightly versus round 2 (by up to ~10% at some angles/heights); walkable bough/root tops and all gameplay tuning were not changed, and all smoke gameplay checks still pass.
- The scanned bark on the trunk reads warm orange-brown under the dawn key light; the camphor boughs read slightly pink. Tints can be tuned in `src/world/tree.js` materials.
- Moss cushions on the trunk are still flattened icosahedrons with the scanned mossy rock map; up close they read as moss patches but are low-poly discs.
- The build-time conversion script (Poly Haven download, JPEG/WebP recompress, atlas packing) stays out of the repo (`tmp/`, gitignored); only the generated `src/world/texdata.js` is committed. To regenerate the assets you need network access and the Poly Haven files API with a browser User-Agent.

---

# Agent B notes: world polish round (round 2)

Branch: `agent-b/world-polish`. Owner: Agent B (this round). Files touched: `src/world/**`, `src/player/**`, `src/core/**`, `docs/agent-b-notes.md` and the screenshots `docs/agent-b-world*.png`. The round 1 notes (character, combat, HUD, audio) are kept below.

## What changed in this half

World code is split into `src/world/geometry.js` (trunk shape + geometry builders), `src/world/collision.js` (analytic collision helpers), `src/world/grass.js` (instanced grass) and `src/world/tree.js` (world assembly). `tree.js` re-exports every symbol it exported before, so imports stay compatible.

### 1. Real collision for everything solid (`src/world/collision.js`, `src/world/geometry.js`, `src/world/tree.js`, `src/player/controller.js`)
- **Trunk**: new exported `trunkSurfaceRadius(theta, y)` returns the exact rendered trunk radius at an angle and height (buttress lobes, ridge relief, knots). Trunk geometry, player collision, trunk climbing and camera collision all use it, so the bark you see is the bark you hit (the old soft collision only used `trunkRadiusAt(y)` and let you walk into the buttress lobes).
- **Boughs and roots**: every swept tube now keeps its centre-line y (`cy`) and radius (`cr`) per sample. The player is pushed out horizontally and slides along the side when the tube top is higher than a step; the existing walkable top (`groundAt`: `branch`, `root`) is unchanged, so standing and walking on boughs and roots works exactly as before and landing on top of roots is exact.
- **Ledge pads** (crown pad, tip pads, twig side pads): solid from the side/below, walkable on top (`pad`).
- **Boulders and stones**: new rock meshes (21 rocks on the forest floor, merged into one `rocks` mesh) with domed walkable tops (`groundAt` kind `rock`) and solid sides.
- **Camera**: `getCameraDistance` uses the exact trunk surface (so the camera no longer clips into the buttress at the base) and the new rock collision spheres.
- **Controller**: the old soft trunk block is replaced by `world.resolvePlayerCollision(pos, vel, radius, height, stepUp)` every frame after integration, before the ground/walkable resolve. Constants: radius 0.34 m, height 1.55 m, step 0.55 m. Climbing grabs and positions use `world.trunkSurfaceRadius` through a small `trunkClimbRadius(angle, y)` helper (still falls back to `trunkRadiusAt` if an older world is passed). Climb offsets stay 0.3 m from the bark, so climbs look the same. A fallback soft-trunk block remains if `resolvePlayerCollision` is missing.
- **Bullets**: `world.colliderMeshes = [barkMesh, padMesh, groundMeshRef, rockMesh]`.
  - `tree-bark` = trunk + all 15 boughs + twigs + 9 roots (merged, ~25k tris) - shots hit bark, roots and boughs where they are drawn.
  - `tree-pads` = all ledge pads / crown pad.
  - `forest-floor` = the ground mesh.
  - `rocks` = the boulder/stone mesh.
  - **Not** bullet blockers: leaf cluster cards, ferns, falling leaves, moss blobs and vines (thin foliage). Shots pass through leaves like real leaves; they still hit the trunk/bough behind them. The smoke test's target line-of-sight check also relies on boughs/trunk blocking shots and leaf cards would block targets.

### Collision API added (all optional additions - the old world API is unchanged)
- `world.resolvePlayerCollision(pos, vel, radius, height, stepUp)` -> number of contacts. Mutates `pos`/`vel` (pushes out, removes inward velocity = slide). Alias: `world.collidePlayer`. `pos` is the feet position. Obstacles with top `<= pos.y + stepUp` are left to `groundAt` (step up), everything else blocks horizontally. Order: trunk, boughs, roots, pads, rocks. No allocations.
- `world.trunkSurfaceRadius(theta, y)` (exported module function too). `theta` is the trunk geometry angle: `x = cos(theta) * r`, `z = sin(theta) * r`. Climb angle is `atan2(x, z) = PI/2 - theta`.
- `world.groundAt(x, z, fromY, out)` -> `out.kind` can now also be `'rock'`; existing kinds `ground | branch | root | pad`.
- `world.rocks` = `[{ x, z, y, r, cy, ry }]`; `world.grass` = `{ mesh, material, count, setQuality }`; `world.playerRadius/playerHeight/stepUp` defaults.
- `world.setQuality(q)` - optional quality hook (see below).
- Everything from ARCHITECTURE.md and round 1 is still there: `playerStart, playerStartYaw, targetSpawns, colliderMeshes, groundY, update(dt, time), materials, textures, trunkRadiusAt, branchClosest, findBranchGrab, findTrunkMantle, getCameraDistance, setAnisotropy, branches, roots, pads, tiers, crownY, trunkTop, floorRadius`. `targetSpawns` are the same 7 points.

### 2. Procedural textures with real detail and clean UVs (`src/core/textures.js`, `src/world/tree.js`)
- `makeBarkTextures(1024)`: deeper multi-scale warped furrows + ridge noise, fissures, cross cracks, lichen and moss patches, fine grain; outputs base colour, normal, roughness and AO maps. `aoMap.channel = 0`.
- `makeGroundTextures(1024)`: damp soil + moss base, ~4600 individually drawn leaf-litter leaves (pointed leaf shape, midrib + side veins, contact shadow, 12 colours), twigs, pebbles; height canvas composited into the normal map; roughness map. Leaf litter is ~2x the old resolution and density.
- `makeMossTextures(512)`: clumpy multi-scale moss with soft normal, roughness map, yellow-green tips.
- `makeRockTextures(512)` (new): speckled grey-brown stone with ridged cracks, lichen and moss, normal + roughness.
- Foliage textures unchanged in shape (leaf cluster / single leaf / glow).
- UVs:
  - Trunk: `u` wraps the circumference with an integer repeat per row chosen so texels stay roughly square (tile = 2.2 m, 5..13 wraps from top to base), `v = y / 2.2` - grain is vertical and the seam closes at every height.
  - Boughs / twigs / roots / vines: sweep UVs, `u` = integer wraps around the tube, `v` = arc length along it; the bark furrows (which run along v) therefore run lengthwise along every branch and root. Boughs 3 wraps (tile ~2 m), roots 2, twigs 1.
  - Pads: cylindrical mapping on the rim/side rows, planar XZ mapping on the top rows (1.8 m tile) - no radial smearing across the ledge top.
  - Rocks: spherical UVs on lumpy deformed icosahedrons.
  - Far background trunks: now use the bark map (dark blue-grey tint) with 3 wraps around and 16 up the 36 m cylinder instead of a flat colour.
- Materials: bark has AO map + normal scale 1.8, moss normal 1.5, ground normal 1.45, new rock material, new vine material (moss map, olive tint).
- New geometry: hanging vines (4 per rest bough, swept tubes with leaf cards at the bottom) and mossy boulders/stones with moss caps. Leaf cluster cards get per-instance colour variation.
- All textures are still generated in code on canvas at start-up: no image files, no network, offline single-file build works.

### 3. Instanced 3D grass (`src/world/grass.js`, new; `GRASS_COUNT = 17000` in tree.js)
- 17,000 individual 3D blades in clumps of 5-10, one `InstancedMesh` (one draw call), 6 triangles per blade: a folded V cross-section (centre ridge) so blades catch light like real blades, height 0.28-0.65 m, random lean, rotation and width.
- Colour: dark base to bright tip gradient in vertex colours, centre ridge brighter, per-instance palette variation (7 forest greens, some dry yellow) -> no flat colour and no texture URL.
- Placement: dense grass within 7 m of the trunk (16+ blades/m2), medium 7-12 m, thinning 12-18, 18-26 and sparse 26-33 m; smaller blades get wider/fewer far out; excluded from the trunk base and rock footprints.
- Wind: vertex-shader sway (`onBeforeCompile`, two frequencies + slow gust) using the height in `uv.y` and the instance position - no per-frame CPU work, no allocations. `world.update(dt, time)` only updates the shared `uTime` uniform.
- Shadows: grass mesh `castShadow = true`, `receiveShadow = true` (blades cast shadow on the leaf litter). Rocks, vines and bark already cast/receive.
- Optional quality hook: `world.setQuality('low' | 'medium' | 'high' | 0..2 | { level, shadows })`. `low` = 40 % of the blades, no grass shadow; `medium` = 72 %; `high` = all + shadows. Also toggles rock cast shadow at `low`. It is optional and tolerant of object input; Agent A's settings toggle can call it or ignore it. Nothing else depends on it. The scene keeps working if `setQuality` is never called.

## Verification done (headless Chromium, SwiftShader)
- `node --check` on `src/core/textures.js`, `src/world/tree.js`, `src/world/grass.js`, `src/world/geometry.js`, `src/world/collision.js`, `src/player/controller.js`: pass.
- `python3 tools/build_single.py --out dist/sugar_glider_tree.html`: pass (845 KiB, no tool change needed).
- `bash tools/run_smoke.sh --file-only`: **RESULT PASS**, `SMOKE_EXIT=0`, 22/22 checks, 0 console errors, 0 page errors, 0 failed requests. `wasd`, `sprint`, `jump`, `glide`, `climb`, `shoot`, `switch2`, `shootSmg`, `reload`, `switch1`, `aim`, `targets` (0/7 remaining), `win`, `restart` all pass with the new collision. SwiftShader FPS: 0.67 (4 frames in 6 s) at 1280x720 - software rendering, not a GPU number; the previous committed QA run on another chat reported 0.33, so it is not comparable.
- Extra collision/gameplay checks (script in `tmp/`, not committed) - all pass, 0 console errors:
  - walk into trunk at a buttress lobe: stops 0.32 m outside the real surface (radius 5.24 vs surface 4.92), does not penetrate; diagonal push slides 1.02 m along the bark.
  - walk into root 0 from the side at y~1.0: blocked at 0.88 m from the centreline (= 0.96 * r + player radius); drop from 1 m above the root top: lands at y 1.12 = root top, `onSurface = 'root'`.
  - bough side: `resolvePlayerCollision` pushes out to 1.04 m from the centreline and removes the inward velocity; drop from above lands on the bough top (y 7.51, `branch`).
  - crown pad: lands on the pad (y 34.35, `pad`). Rock: lands on the rock dome (y 1.14, `rock`), side push works.
  - bullets (Raycaster on `world.colliderMeshes`, the same call weapons.js makes): ray at the trunk hits `tree-bark` at x 4.01 vs `trunkSurfaceRadius` 3.40 at y=3 plus ridge; ground ray hits `forest-floor` at y -0.11; rock ray hits `rocks` at 6.6 m; root ray hits `tree-bark` at 4.11 m (root radius 0.56 m); real pistol shot on the trunk: shot count +1, ammo 12 -> 11, first world hit `tree-bark` at 12.3 m.
  - climb with E on the real trunk: grab, W climbs y 2.96 -> 4.56, climb offset 0.30 m from the bark, Space drops; glide from the start bough still works and releases to tuck.
  - `setQuality('low')` -> 6800 blades, no grass shadow; `setQuality('high')` -> 17000 blades, shadows on.
- Screenshots (1280x720, SwiftShader): `docs/agent-b-world-before.png` (main before this round), `docs/agent-b-world.png` (after: forest floor, grass, trunk), `docs/agent-b-world-roots.png` (after: roots and grass close up). These are downscaled palette PNGs to keep the repo light; full 1280x720 captures stay out of git.
- Not tested: real GPU frame rate and the actual feel of collision on a real GPU/with a mouse (only headless software rendering and scripted input). Agent A's branch `agent-a/model-menu` was not on the remote during this work (only `agent-a/world-movement`), so I did not read or integrate it; `src/main.js` was not touched and no wiring change is needed.

## Still rough / known limits
- Grass is dense near the trunk and along the clearing, but from the start bough the far floor (beyond ~20 m) reads as sparse blades over leaf litter, not a continuous carpet. On a low-end GPU the 17k blades + grass shadow pass are the main new cost; call `world.setQuality('low')` from the settings toggle if needed.
- Leaf cluster cards and ferns are still flat alpha-tested cards (not solid), by design.
- The bark texture's vertical plates are still quite bold/stripey up close; it reads as stylised bark, not a photo scan.
- Collision is analytic against tubes/discs/domes, not per-triangle: boughs use a round tube radius at the side (the real flattened D profile is a little wider at the very top), pads use `0.95 * r`, rocks use a narrower dome approximation. The trunk is exact. Landing on the outer 38 % of a bough (between 0.62 r and r) slides off instead of letting you stand there, same as the walkable width before.
- Climbing, mantling and gliding tuning were not changed; the only climb change is that the trunk offset now follows the lobed surface.
- The `aoMap` on bark uses channel 0 (UV); if an older three.js build is used without `channel`, it would fall back to uv1/absent - the project is pinned to r170.
- Old screenshots in `docs/agent-b-screenshot.png` are from round 1 (character/combat) and were not redone.

---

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
  - Guns are attached to `character.rig.gunMount` (forward = +Z). Switching with `Digit1` / `Digit2` (0.3 s swap), reload with `KeyR` (and auto reload on empty trigger), ammo per gun, fire interval, bloom + movement/sprint/air spread growing with speed, semi/auto behaviour, gun recoil spring, reload dip.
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
- Test harness (not committed, `tmp/` is gitignored): real renderer + ACES tone mapping + PMREM environment + shadows, stub world/player/input, the real modules. Screenshot: `docs/agent-b-screenshot.png` (gliding, firing the SMG, drones across the tiers, HUD) - 340 px palette PNG (16 colours) to keep the repo and the remote commit small; the full 1280x720 source capture and the capture script stay in the local harness output (not committed).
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
