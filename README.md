# Skyfall Isles

A first-person voxel sandbox on a dying archipelago of floating islands. Six sky
crystals hang on six broken isles; the only way between them is a bridge you
build yourself — and the sky will not hold it for long.

**The twist:** stone binds only within three blocks of an island's own rock.
Build past that and the block glows amber, ticks, and falls a few seconds later.
Every bridge is a lease. Cross at a run, and never look down.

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
| Left click | mine the block you are aiming at |
| Right click | place the block in your hand (hold to keep building) |
| `1`–`4` / wheel | choose Slate, Chalk, Cloudstone or Ember |
| `Esc` | pause |
| `M` | mute |
| `R` | restart on the end screens |

Mine chalk ruins and island rock for landmarks, pick up the six shards, and get
back before a bridge gives out under you. Falling into the void ends the run;
the score is shards plus blocks placed, with a time bonus for finishing early.

## Layout

- `game/` — the whole game as static files. `index.html` plus ES modules in
  `game/src/` (world generation, meshing, body physics, the crumbling rule,
  rendering, audio, HUD) and three.js vendored at `game/vendor/three.min.js`.
  No build step and no network requests: textures, sky, particles and every
  sound are generated in code.
- `screenshots/` — four real captures, the first is the cover.
- `main.ts` — hand-in program: copies `game/` and `screenshots/` to `/output`
  and writes the dossier with make.fun's library.
- `serve.ts` — tiny static server for local play.
- `tools/` — development helpers for captures and a scripted playtest.

Hand in with `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`.

## Screenshot scenes

The game stages its own captures: `?shot=title|bridge|crystal|fall&seed=7731`
sets up the scene and raises `window.__shotReady` once it has rendered. All four
screenshots above were taken from those scenes in Chromium.
