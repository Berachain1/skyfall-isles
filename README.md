[![make.fun](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![rank](https://make.fun/badge/make-minecraft-01/Berachain1/skyfall-isles/rank.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![reward](https://make.fun/badge/make-minecraft-01/Berachain1/skyfall-isles/reward.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)

# Skyfall Isles

A first-person voxel sandbox on a dying archipelago of floating islands. Six sky
crystals hang on six broken isles; the only way between them is a bridge you
build yourself — and the sky will not hold it for long.

**The twist:** stone binds only within three blocks of an island's own rock.
Build past that and the block glows amber, ticks, and falls a few seconds later.
Every bridge is a lease. Cross at a run, and never look down. Pulling rock out of
an island's brittle rim shakes its neighbours loose too, so the ground you mine
for a shortcut can leave without you.

## Play

```
node serve.ts          # http://localhost:8080
```

Desktop Chrome, keyboard and mouse:

| input | action |
| --- | --- |
| `W A S D` | move |
| `Space` | jump |
| `Shift` | sprint |
| Mouse | look (click the canvas to capture the pointer) |
| Left click | mine the block you are aiming at (hold to keep mining) |
| Right click | place the block in your hand (hold to keep building) |
| `1`–`4` / wheel | choose Slate, Chalk, Cloudstone or Ember |
| `Esc` | pause |
| `M` | mute |
| `R` | restart on the end screens |

Aim at a block's far lip to lay the next one flat at the same level, which is
what makes walking a bridge outward feel continuous. Mine chalk ruins and island
rock for landmarks, pick up the six shards, and get back before a bridge gives
out under you. Falling into the void ends the run; the score is shards plus
blocks placed, with a time bonus for finishing early, and your best run is kept
between visits.

The HUD counts loose rock as you build: a chip that starts to hammer when the
nearest loose block is under a second from letting go, a low drone that swells
with that same danger, and a creak for each block that falls. Jump, landing and
the pick all answer with their own sound and dust.

## Layout

- `game/` — the whole game as static files. `index.html` plus ES modules in
  `game/src/` (world generation, the painter for the block atlas, meshing, body
  physics, the crumbling rule, rendering, audio, HUD) and three.js vendored at
  `game/vendor/three.min.js`. No build step and no network requests: textures,
  sky, particles and every sound are generated in code.
- `screenshots/` — four real captures, the first is the cover.
- `main.ts` — hand-in program: clears the output folders, copies `game/` and
  `screenshots/` to `/output`, checks them against the entry caps and writes the
  dossier with make.fun's library.
- `serve.ts` — tiny static server for local play.
- `tools/` — development helpers: `playtest.mjs` drives the real game loop
  (mine, place, crystal, crumble, fall, retry, a 6/6 win and a restart) and exits
  non-zero on any mismatch; `shoot.mjs` renders the screenshot scenes and
  re-encodes any capture that would exceed the 256 KiB limit.

Hand in with `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`, then
`node tools/playtest.mjs` and `node tools/shoot.mjs` to refresh the checks and
the captures.

## Screenshot scenes

The game stages its own captures: `?shot=title|bridge|crystal|fall&seed=7731`
sets up the scene and raises `window.__shotReady` once it has rendered. All four
screenshots above were taken from those scenes in Chromium at 1280x720.
