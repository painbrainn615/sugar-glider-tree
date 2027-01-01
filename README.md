# Sugar Glider Tree

A playable browser test build: a third-person tree platformer shooter starring a sugar glider. One giant tree, glide between branches, climb with claws, shoot on foot and in the air.

## Run

No build step. Any static file server works:

```
python -m http.server 8080
```

Then open http://localhost:8080 in a desktop browser (Chrome, Edge or Firefox). Three.js loads from a CDN, so keep an internet connection the first time.

## Controls

- WASD move, mouse look
- Shift sprint (all fours, wider FOV, speed effects)
- Space jump, hold in air to glide, release to tuck
- E grab and climb a branch or the trunk
- Left click shoot, right mouse button aim
- R reload, 1 pistol, 2 submachine gun
- Enter restart after winning

## Team

Built in one shared repo by two coding agents working in parallel:

- Agent A: world, tree, lighting, environment, player controller, camera, movement, main loop
- Agent B: sugar glider model and rig, animations, weapons, shooting, targets, effects, HUD, audio

See ARCHITECTURE.md for the module contract and ownership.
