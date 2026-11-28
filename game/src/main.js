// Skyfall Isles — entry point and round flow: title, play, pause, fall, restart.
// The world, the body and the crumbling rule live in their own modules; this
// file wires them to the keyboard, the HUD and the screens.
import * as THREE from '../vendor/three.min.js';
import { World, SAFE_STEPS, CRYSTAL_TOTAL, packKey, unpackKey } from './world.js';
import { View } from './render.js';
import { Player } from './player.js';
import { Crumble, PLACE_FUSE } from './crumble.js';
import { AudioKit } from './audio.js';
import { Hud } from './hud.js';
import { BLOCKS, PLACEABLE, SLATE, CHALK, EMBER, AIR } from './blocks.js';

const params = new URLSearchParams(window.location.search);
const seedValue = Number(params.get('seed'));
const seed = Number.isFinite(seedValue) && seedValue > 0 ? Math.floor(seedValue) : 7731;
const shot = params.get('shot');
const shotMode = Boolean(shot);

const canvas = document.getElementById('game');
const view = new View(canvas);
const audio = new AudioKit();
const hud = new Hud(PLACEABLE, seed);

let world;
let player;
let crumble;
let mode = 'title';
let crystals = 0;
let score = 0;
let blocksPlaced = 0;
let elapsed = 0;
let elapsedShown = -1;
let selected = 0;
let mining = false;
let placing = false;
let breakCooldown = 0;
let placeCooldown = 0;
let muted = false;
let winAt = 0;
let time = 0;
let hintTimer = 0;
let hintStage = 0;
let shotCamera = null;
let shotReadyFrames = 0;
let looseToasted = false;
let voidWarned = false;
let best = 0;
let lockAcquiredAt = 0;
let skipFirstLook = false;
const BEST_KEY = 'skyfall-isles.best';
const input = { forward: false, back: false, left: false, right: false, jump: false, sprint: false };

const hooks = {
  onLoose(fresh) {
    if (!shotMode) audio.warn();
    if (!looseToasted && mode === 'playing' && fresh.length > 0) {
      looseToasted = true;
      hud.toast('the sky only holds three blocks out', 'warn');
    }
    for (const key of fresh.slice(0, 10)) {
      const [x, y, z] = unpackKey(key);
      view.sparks.burst(new THREE.Vector3(x + 0.5, y + 0.5, z + 0.5), 0xffbb77, 3, 1.4, 0, 0.9, 0.8);
    }
  },
  onFracture(fresh) {
    hud.toast('the rim gives way', 'bad');
    for (const key of fresh) {
      const [x, y, z] = unpackKey(key);
      view.debris.spawn(x + 0.5, y + 0.5, z + 0.5, BLOCKS[SLATE].tone, 3, 3, 0.3);
    }
  },
  onTick() {
    if (!shotMode) audio.crack();
  },
  onCrumble(x, y, z, id) {
    view.debris.spawn(x, y, z, BLOCKS[id] ? BLOCKS[id].tone : '#8899aa', 7, 5.5, 0.55);
    view.sparks.burst(new THREE.Vector3(x, y, z), 0xffb27a, 4, 2, 0, 0.9, 0.7);
    if (!shotMode) {
      audio.crumble();
      view.addShake(0.05);
    }
  },
};

function freshWorld() {
  world = new World(seed);
  view.setWorld(world);
  player = new Player(world);
  crumble = new Crumble(world, hooks);
  crumble.recompute(PLACE_FUSE);
  crystals = 0;
  score = 0;
  blocksPlaced = 0;
  elapsed = 0;
  elapsedShown = -1;
  winAt = 0;
  looseToasted = false;
  hud.setCrystals(0);
  hud.setScore(0);
  hud.setClock(0);
  hud.setLoose(0);
  hud.setSelected(selected);
}

function requestLock() {
  if (shotMode) return;
  try {
    const promise = canvas.requestPointerLock();
    if (promise && promise.catch) promise.catch(() => {});
  } catch {
    /* pointer lock is optional; the mouse still drives the camera while held */
  }
}

function resetInput() {
  input.forward = false;
  input.back = false;
  input.left = false;
  input.right = false;
  input.jump = false;
  input.sprint = false;
  mining = false;
  placing = false;
}

function beginRun() {
  hud.showScreen(null);
  hud.toggleHud(true);
  mode = 'playing';
  resetInput();
  audio.ensure();
  audio.start();
  requestLock();
  hintTimer = 9;
  hintStage = 0;
  hud.setHint('Right-click to bridge outward — the sky holds three blocks, then lets go');
  shotCamera = null;
}

function restartRun() {
  freshWorld();
  beginRun();
}

function pauseRun() {
  if (mode !== 'playing') return;
  mode = 'paused';
  resetInput();
  hud.showScreen('pause');
}

function resumeRun() {
  if (mode !== 'paused') return;
  mode = 'playing';
  hud.showScreen(null);
  resetInput();
  requestLock();
}

function endRun(won) {
  if (mode !== 'playing' && mode !== 'won') return;
  if (won) {
    // Every second spent aloft after the last shard eats into the bonus, so the
    // fastest crossing, not the safest one, is the one worth replaying.
    const bonus = 500 + Math.max(0, 900 - Math.floor(elapsed) * 3);
    score += bonus;
    hud.setScore(score);
    hud.setStats('win', score, crystals, elapsed);
    hud.showScreen('win');
    mode = 'won';
    audio.won();
    hud.toast(`all ${CRYSTAL_TOTAL} shards · +${bonus}`, '');
  } else {
    hud.setStats('lose', score, crystals, elapsed);
    hud.showScreen('lose');
    mode = 'lost';
    audio.lose();
  }
  recordBest();
  hud.toggleHud(true);
  resetInput();
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}

// Best score survives a reload: it is the only thing this game ever writes, and
// it makes a second run a chase instead of a replay.
function loadBest() {
  try {
    const stored = Number(window.localStorage.getItem(BEST_KEY));
    return Number.isFinite(stored) && stored > 0 ? stored : 0;
  } catch {
    return 0;
  }
}

function recordBest() {
  if (Math.floor(score) <= best) return;
  best = Math.floor(score);
  hud.setBest(best);
  try {
    window.localStorage.setItem(BEST_KEY, String(best));
  } catch {
    /* private browsing: the run still counts, it just will not be remembered */
  }
  hud.toast(`new best · ${best}`, '');
}

/* ------------------------------ interaction ------------------------------ */

// One block broken, whether from a single click or from holding the button. Both
// paths share this so a held pick never behaves differently from a tapped one.
function breakBlock() {
  const hit = player.raycast(world);
  if (!hit) return false;
  const id = world.get(hit.x, hit.y, hit.z);
  if (!id) return false;
  const key = packKey(hit.x, hit.y, hit.z);
  const wasNaturalRim = world.natural.has(key) && world.isRim(hit.x, hit.z);
  world.set(hit.x, hit.y, hit.z, AIR);
  view.debris.spawn(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, BLOCKS[id].tone, 7, 4.5, 0.36);
  audio.breakBlock(BLOCKS[id].pitch);
  view.addShake(0.03);
  // Rock taken from an island's brittle rim shakes its neighbours loose.
  if (wasNaturalRim) crumble.fractureAround(hit.x, hit.y, hit.z);
  crumble.recompute(PLACE_FUSE);
  return true;
}

// Aiming at the outer lip of a block lays the next one flat at the same level,
// which is what makes walking a bridge outward feel fluid rather than fiddly.
function placementCell(hit) {
  if (hit.ny === 1) {
    const fx = -Math.sin(player.yaw);
    const fz = -Math.cos(player.yaw);
    const useX = Math.abs(fx) >= Math.abs(fz);
    const sign = Math.sign(useX ? fx : fz);
    if (sign !== 0) {
      const edge = useX
        ? sign > 0
          ? hit.x + 1 - hit.px
          : hit.px - hit.x
        : sign > 0
          ? hit.z + 1 - hit.pz
          : hit.pz - hit.z;
      if (edge < 0.34) {
        const x = hit.x + (useX ? sign : 0);
        const z = hit.z + (useX ? 0 : sign);
        if (!world.isSolid(x, hit.y, z) && !player.overlapsVoxel(x, hit.y, z)) {
          return { x, y: hit.y, z };
        }
      }
    }
  }
  return { x: hit.x + hit.nx, y: hit.y + hit.ny, z: hit.z + hit.nz };
}

function placeBlock() {
  const hit = player.raycast(world);
  if (!hit || hit.dist > 6.2) return false;
  const { x, y, z } = placementCell(hit);
  if (world.isSolid(x, y, z)) return false;
  if (player.overlapsVoxel(x, y, z)) return false;
  world.set(x, y, z, PLACEABLE[selected]);
  blocksPlaced += 1;
  score += 5;
  hud.setScore(score);
  audio.place();
  view.sparks.burst(new THREE.Vector3(x + 0.5, y + 1, z + 0.5), 0xffe0b8, 2, 1.2, 2, 0.9, 0.4);
  crumble.recompute(PLACE_FUSE);
  return true;
}

function mineOnce() {
  mining = true;
  breakBlock();
  breakCooldown = 0.2;
}

function placeOnce() {
  placing = true;
  placeBlock();
  placeCooldown = 0.16;
}

function collectNearbyCrystals() {
  for (const crystal of world.crystals) {
    if (crystal.taken) continue;
    const dx = player.pos.x - crystal.x;
    const dz = player.pos.z - crystal.z;
    const dy = player.pos.y + 1.1 - crystal.y;
    if (dx * dx + dz * dz < 1.8 * 1.8 && Math.abs(dy) < 1.7) {
      crystal.taken = true;
      crystals += 1;
      score += 250;
      hud.setCrystals(crystals);
      hud.setScore(score);
      view.collectCrystal(crystal.index);
      view.sparks.burst(new THREE.Vector3(crystal.x, crystal.y, crystal.z), 0x9dfff0, 70, 7, 2.5, 0.92, 1.5);
      view.debris.spawn(crystal.x, crystal.y, crystal.z, '#a9fff1', 8, 4, 0.25);
      view.addShake(0.05);
      audio.collect();
      hud.toast(`sky crystal ${crystals} / ${CRYSTAL_TOTAL} · +250`, '');
      if (crystals >= CRYSTAL_TOTAL) {
        winAt = time + 1.5;
        hud.setHint('');
      } else if (crystals === 3) {
        hud.setHint('three shards · the far isles are colder, and the gaps are wider');
        hintTimer = 6;
      } else if (!looseToasted) {
        hud.setHint('every bridge you build will fall — plan the crossing, not the bridge');
        hintTimer = 7;
      }
    }
  }
}

/* -------------------------------- camera -------------------------------- */

const orbitTarget = new THREE.Vector3(0, -1, 0);
const tempPos = new THREE.Vector3();
const tempEye = new THREE.Vector3();

function lookAngles(from, to) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const flat = Math.hypot(dir.x, dir.z) || 0.0001;
  return {
    yaw: Math.atan2(-dir.x, -dir.z),
    pitch: Math.atan2(dir.y, flat),
  };
}

/* ------------------------------- the loop ------------------------------- */

let last = performance.now();

// One tick of the game proper: physics, the crumbling rule, shard pickup, scoring
// and the HUD, all on the game's own clock. Rendering waits in frame(), so a dev
// harness can step the world without waiting on a slow software renderer.
function simulate(dt) {
  time += dt;

  if (mode === 'playing') {
    elapsed += dt;
    player.update(dt, input, world);

    if (player.justJumped) audio.jump();
    if (player.justLanded) {
      audio.land();
      const impact = player.landImpact;
      if (impact > 0.1) {
        view.addShake(0.02 + impact * 0.06);
        view.sparks.burst(
          new THREE.Vector3(player.pos.x, player.pos.y + 0.08, player.pos.z),
          0xcfc2ae,
          Math.round(4 + impact * 10),
          1.6 + impact * 2.4,
          5,
          0.86,
          0.55,
        );
      }
    }
    if (player.onGround) voidWarned = false;
    else if (!voidWarned && player.vel.y < -0.5 && player.overVoid(world)) {
      voidWarned = true;
      hud.toast('nothing below but dusk', 'warn');
    }

    crumble.update(dt);
    view.updateChunks(world);

    // Holding either button repeats through the very same one-block helpers as a
    // single click, so break particles, rim fractures and the score always agree.
    if (mining) {
      breakCooldown -= dt;
      if (breakCooldown <= 0) {
        breakBlock();
        breakCooldown = 0.2;
      }
    }
    if (placing) {
      placeCooldown -= dt;
      if (placeCooldown <= 0) {
        placeBlock();
        placeCooldown = 0.16;
      }
    }

    collectNearbyCrystals();

    if (hintTimer > 0) {
      hintTimer -= dt;
      if (hintTimer <= 0) {
        if (hintStage === 0) {
          hintStage = 1;
          hintTimer = 7;
          hud.setHint("Aim at a block's far lip to lay the next block flat");
        } else {
          hud.setHint('');
        }
      }
    }
    if (winAt > 0 && time >= winAt) endRun(true);

    if (player.pos.y < -30) endRun(false);

    // HUD
    const urgency = crumble.urgency();
    hud.setLoose(crumble.loose.size, urgency);
    audio.setTension(crumble.loose.size === 0 ? 0 : 0.3 + urgency * 0.7);
    const shown = Math.floor(elapsed);
    if (shown !== elapsedShown) {
      elapsedShown = shown;
      hud.setClock(elapsed);
    }

    const hit = player.raycast(world);
    view.setHighlight(hit);
    player.eye(tempEye);
    view.applyCamera(tempEye, player.yaw, player.pitch);
    view.showLoose(crumble, time);
  } else if (mode === 'title') {
    if (shotCamera) {
      view.applyCamera(shotCamera.pos, shotCamera.yaw, shotCamera.pitch);
    } else {
      const angle = time * 0.045 + 0.8;
      tempPos.set(Math.cos(angle) * 36, 17 + Math.sin(time * 0.11) * 2.5, Math.sin(angle) * 36);
      const angles = lookAngles(tempPos, orbitTarget);
      view.applyCamera(tempPos, angles.yaw, angles.pitch);
    }
    view.showLoose(crumble, time);
  } else if (mode === 'shot') {
    view.applyCamera(shotCamera.pos, shotCamera.yaw, shotCamera.pitch);
    view.showLoose(crumble, time);
  } else if (mode === 'paused') {
    player.eye(tempEye);
    view.applyCamera(tempEye, player.yaw, player.pitch);
    view.showLoose(crumble, time);
  } else {
    player.eye(tempEye);
    view.applyCamera(tempEye, player.yaw, player.pitch);
    view.showLoose(crumble, time);
  }

}

function frame(now) {
  const dt = Math.min(0.05, Math.max(0.0001, (now - last) / 1000));
  last = now;
  simulate(dt);
  view.update(dt, time);
  view.render();

  if (shotMode && !window.__shotReady) {
    shotReadyFrames += 1;
    if (shotReadyFrames > 5) window.__shotReady = true;
  }

  requestAnimationFrame(frame);
}

/* -------------------------------- input -------------------------------- */

document.addEventListener('keydown', (event) => {
  const code = event.code;
  if (code === 'KeyW' || code === 'ArrowUp') input.forward = true;
  if (code === 'KeyS' || code === 'ArrowDown') input.back = true;
  if (code === 'KeyA' || code === 'ArrowLeft') input.left = true;
  if (code === 'KeyD' || code === 'ArrowRight') input.right = true;
  if (code === 'ShiftLeft' || code === 'ShiftRight') input.sprint = true;
  if (code === 'Space') {
    input.jump = true;
    event.preventDefault();
  }
  if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3' || code === 'Digit4') {
    selected = Number(code.slice(5)) - 1;
    hud.setSelected(selected);
  }
  if (code === 'KeyM') {
    muted = !muted;
    audio.setMuted(muted);
    hud.toast(muted ? 'sound off' : 'sound on', '');
  }
  if (code === 'KeyR' && (mode === 'lost' || mode === 'won')) restartRun();
  if (code === 'Escape' && mode === 'playing') pauseRun();
  if (code === 'KeyP' && (mode === 'playing' || mode === 'paused')) {
    if (mode === 'playing') pauseRun();
    else resumeRun();
  }
});

document.addEventListener('keyup', (event) => {
  const code = event.code;
  if (code === 'KeyW' || code === 'ArrowUp') input.forward = false;
  if (code === 'KeyS' || code === 'ArrowDown') input.back = false;
  if (code === 'KeyA' || code === 'ArrowLeft') input.left = false;
  if (code === 'KeyD' || code === 'ArrowRight') input.right = false;
  if (code === 'ShiftLeft' || code === 'ShiftRight') input.sprint = false;
  if (code === 'Space') input.jump = false;
});

document.addEventListener('mousemove', (event) => {
  if (mode !== 'playing' || shotMode) return;
  if (document.pointerLockElement !== canvas) return;
  // Browsers hand the first locked event a delta measured from wherever the
  // pointer happened to be, which can spin the view a quarter turn. Drop that
  // one event whole, then bound every delta so a stray one cannot throw the
  // view across the sky either.
  if (skipFirstLook) {
    skipFirstLook = false;
    return;
  }
  if (performance.now() - lockAcquiredAt < 120) return;
  const dx = Math.max(-90, Math.min(90, event.movementX));
  const dy = Math.max(-90, Math.min(90, event.movementY));
  player.yaw -= dx * 0.0022;
  player.pitch -= dy * 0.0022;
  player.pitch = Math.max(-1.52, Math.min(1.52, player.pitch));
});

window.addEventListener('mousedown', (event) => {
  if (mode !== 'playing' || shotMode) return;
  if (document.pointerLockElement !== canvas) {
    requestLock();
    return;
  }
  if (event.button === 0) {
    mineOnce();
    mining = true;
  } else if (event.button === 2) {
    placeOnce();
    placing = true;
  }
});

window.addEventListener('mouseup', (event) => {
  if (event.button === 0) mining = false;
  if (event.button === 2) placing = false;
});

window.addEventListener('contextmenu', (event) => event.preventDefault());
window.addEventListener('wheel', (event) => {
  if (mode !== 'playing') return;
  const dir = event.deltaY > 0 ? 1 : -1;
  selected = (selected + dir + PLACEABLE.length) % PLACEABLE.length;
  hud.setSelected(selected);
}, { passive: true });
window.addEventListener('resize', () => view.resize());
canvas.addEventListener('click', () => {
  if (mode === 'playing' && !shotMode) requestLock();
});
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) {
    lockAcquiredAt = performance.now();
    skipFirstLook = true;
  }
  if (mode !== 'playing' || shotMode) return;
  if (document.pointerLockElement !== canvas) pauseRun();
});

document.getElementById('begin-btn').addEventListener('click', () => {
  freshWorld();
  beginRun();
});
document.getElementById('retry-btn').addEventListener('click', () => restartRun());
document.getElementById('again-btn').addEventListener('click', () => restartRun());
document.getElementById('resume-btn').addEventListener('click', () => {
  audio.ensure();
  resumeRun();
});

/* ----------------------------- staging shots ----------------------------- */

function islandByName(kind) {
  return world.islands.find((island) => island.kind === kind);
}

// A small waystone islet has open air on every side: the best place to show a
// bridge that is half amber and about to let go, with a shard isle behind it.
function planStoneBridge(stone) {
  const crystalIsles = world.islands.filter((island) => island.kind === 'crystal');
  let target = crystalIsles[0];
  let bestDist = Infinity;
  for (const isle of crystalIsles) {
    const d = Math.hypot(isle.cx - stone.cx, isle.cz - stone.cz);
    if (d < bestDist) {
      bestDist = d;
      target = isle;
    }
  }
  const dir = new THREE.Vector2(target.cx - stone.cx, target.cz - stone.cz).normalize();
  let rim = null;
  let gapSeen = false;
  for (let t = 0.3; t <= 12; t += 0.1) {
    const x = Math.round(stone.cx + dir.x * t);
    const z = Math.round(stone.cz + dir.y * t);
    const top = world.topAt(x, z);
    const thick = top !== null && world.isSolid(x, top - 1, z);
    if (thick) {
      if (gapSeen) break;
      rim = { x, z, y: top, t };
    } else if (rim) {
      gapSeen = true;
    }
  }
  if (!rim || !gapSeen) return null;
  const steps = 9;
  let free = 0;
  for (let i = 1; i <= steps; i += 1) {
    const x = Math.round(rim.x + dir.x * i);
    const z = Math.round(rim.z + dir.y * i);
    if (!world.isSolid(x, rim.y, z) && !world.isSolid(x, rim.y + 1, z)) free += 1;
  }
  return { stone, target, dir, rim, free, steps, drop: rim.y - target.top };
}

function setUpBridgeShot() {
  const stones = world.allIslands.filter((island) => island.kind === 'stone');
  let plan = null;
  let bestScore = -Infinity;
  for (const stone of stones) {
    const candidate = planStoneBridge(stone);
    if (!candidate) continue;
    if (candidate.free < 6) continue;
    // Care most about looking DOWN onto the shard isle, so its grass and crystal
    // read, then about open air along the bridge.
    const score = candidate.drop * 2 + candidate.free;
    if (score > bestScore) {
      bestScore = score;
      plan = candidate;
    }
  }
  if (!plan) return;
  const { dir, rim, steps } = plan;
  const y = rim.y;
  for (let i = 1; i <= steps; i += 1) {
    const x = Math.round(rim.x + dir.x * i);
    const z = Math.round(rim.z + dir.y * i);
    if (world.isSolid(x, y, z)) continue;
    // Slate at the rock end, chalk in the middle, ember where the lease is
    // running out: the same bridge tells you how far you are from safety.
    const id = i >= 7 ? EMBER : i >= 4 ? CHALK : SLATE;
    world.set(x, y, z, id);
  }

  // Knock the last block away: this bridge is already shedding.
  const lost = [];
  {
    const i = steps;
    const x = Math.round(rim.x + dir.x * i);
    const z = Math.round(rim.z + dir.y * i);
    if (world.isSolid(x, y, z) && !world.natural.has(packKey(x, y, z))) {
      lost.push({ x, z });
      world.set(x, y, z, AIR);
    }
  }
  crumble.recompute(PLACE_FUSE);
  let index = 0;
  for (const entry of crumble.loose.values()) {
    entry.total = 4.6;
    entry.life = Math.max(0.9, 4.2 - index * 0.55);
    index += 1;
  }
  const lostSpot = lost[0] || { x: Math.round(rim.x + dir.x * steps), z: Math.round(rim.z + dir.y * steps) };
  for (let k = 0; k < 6; k += 1) {
    view.debris.spawn(lostSpot.x + 0.5, y + 0.2 - k * 0.85, lostSpot.z + 0.5, k < 3 ? '#c9b28f' : '#5f6d88', 3, 1.6, 0.5);
    view.debris.update(0.16);
  }

  // A three-quarter view from off the island: the rock you left, the span of the
  // lease, the ember end already giving way, and the dark under all of it. A
  // first-person eye at the rim fills the frame with the first block instead.
  const mid = new THREE.Vector3(rim.x + 0.5 + dir.x * steps * 0.55, y + 0.9, rim.z + 0.5 + dir.y * steps * 0.55);
  const side = new THREE.Vector2(-dir.y, dir.x);
  const eye = new THREE.Vector3(
    mid.x + side.x * 8.2 - dir.x * 1.5,
    y + 5.6,
    mid.z + side.y * 8.2 - dir.y * 1.5,
  );
  const angles = lookAngles(eye, new THREE.Vector3(mid.x, y - 1.6, mid.z));
  player.placeAt(eye.x, eye.y - 1.62, eye.z, angles.yaw, angles.pitch);
  window.__shotDebug = { rim, loose: crumble.loose.size, free: plan.free, lost: lost.length, drop: plan.drop };
  crystals = 2;
  score = 800;
  blocksPlaced = 28;
  elapsed = 74;
  hud.setCrystals(crystals);
  hud.setScore(score);
  hud.setClock(elapsed);
  hud.setLoose(crumble.loose.size);
  hud.setHint('');
  hud.toggleHud(true);
  hud.showScreen(null);
  view.updateChunks(world);
  player.eye(tempEye);
  shotCamera = { pos: tempEye.clone(), yaw: player.yaw, pitch: player.pitch };
  mode = 'shot';
}

function setUpCrystalShot() {
  const crystal = world.crystals[0];
  const island = islandByName('crystal');
  // Stand back from the shard, looking across it toward Hearth Rock, so the
  // pedestal, the beacon and the archipelago all read in one frame.
  const back = new THREE.Vector2(-island.cx, -island.cz).normalize();
  const side = new THREE.Vector2(-back.y, back.x);
  const standX = crystal.x + back.x * 3.6 + side.x * 3.4;
  const standZ = crystal.z + back.y * 3.6 + side.y * 3.4;
  const pos = new THREE.Vector3(standX, crystal.y + 1.5, standZ);
  const angles = lookAngles(pos, new THREE.Vector3(crystal.x, crystal.y - 0.55, crystal.z));
  shotCamera = { pos, yaw: angles.yaw, pitch: angles.pitch };
  crystals = 3;
  score = 1080;
  blocksPlaced = 46;
  elapsed = 151;
  hud.setCrystals(crystals);
  hud.setScore(score);
  hud.setClock(elapsed);
  hud.setHint('');
  hud.toggleHud(true);
  hud.showScreen(null);
  view.sparks.burst(new THREE.Vector3(crystal.x, crystal.y, crystal.z), 0x9dfff0, 46, 2.6, 0, 0.92, 3.4);
  for (let i = 0; i < 12; i += 1) view.sparks.update(0.1);
  mode = 'shot';
}

function setUpFallShot() {
  const position = new THREE.Vector3(15, -19, 32);
  const angles = lookAngles(position, new THREE.Vector3(-1, 1, 2));
  for (let i = 0; i < 10; i += 1) {
    view.debris.spawn(-2 + i * 1.7, -4 - i * 1.1, 18 + (i % 3) * 2.5, i % 3 === 0 ? '#c9b28f' : '#8a5f6d', 2, 2.6, 0.5);
  }
  for (let k = 0; k < 8; k += 1) view.debris.update(0.14);
  crystals = 2;
  score = 660;
  elapsed = 96;
  hud.setCrystals(crystals);
  hud.setScore(score);
  hud.setClock(elapsed);
  hud.setLoose(0);
  hud.setStats('lose', score, crystals, elapsed);
  hud.toggleHud(true);
  hud.showScreen('lose');
  shotCamera = { pos: position, yaw: angles.yaw, pitch: angles.pitch };
  mode = 'shot';
}

function setUpTitleShot() {
  const camParam = params.get('cam');
  const lookParam = params.get('look');
  const position = camParam
    ? new THREE.Vector3(...camParam.split(',').map(Number))
    : new THREE.Vector3(38, 24, 26);
  const look = lookParam
    ? new THREE.Vector3(...lookParam.split(',').map(Number))
    : new THREE.Vector3(0, -2, 0);
  const angles = lookAngles(position, look);
  shotCamera = { pos: position, yaw: angles.yaw, pitch: angles.pitch };
  hud.toggleHud(false);
  hud.showScreen('title');
  mode = 'title';
}

/* --------------------------------- boot --------------------------------- */

freshWorld();
best = loadBest();
hud.setBest(best);
window.__view = view;
window.__world = world;
// A small, honest window onto the running game: the playtest and the screenshot
// tool both read it rather than reaching into module internals.
window.__game = {
  get world() {
    return world;
  },
  get player() {
    return player;
  },
  get crumble() {
    return crumble;
  },
  get mode() {
    return mode;
  },
  get score() {
    return score;
  },
  get crystals() {
    return crystals;
  },
  get winAt() {
    return winAt;
  },
  get clock() {
    return time;
  },
  get blocksPlaced() {
    return blocksPlaced;
  },
  get collapsed() {
    return crumble.collapsed;
  },
  get best() {
    return best;
  },
  get selected() {
    return selected;
  },
  get input() {
    return { ...input };
  },
  get elapsed() {
    return elapsed;
  },
  // Deterministic clock for tools/playtest.mjs: run the simulation forward in
  // fixed steps, with no rendering, and hand back where the run ended up.
  advance(seconds, step = 1 / 60) {
    const total = Math.max(0, Math.min(60, Number(seconds) || 0));
    const fixed = Math.max(1 / 240, Math.min(0.05, Number(step) || 1 / 60));
    for (let spent = 0; spent < total; spent += fixed) simulate(fixed);
    return { mode, crystals, score, clock: time };
  },
};

if (shot) {
  if (shot === 'title') setUpTitleShot();
  else if (shot === 'bridge') setUpBridgeShot();
  else if (shot === 'crystal') setUpCrystalShot();
  else if (shot === 'fall') setUpFallShot();
  else setUpBridgeShot();
  window.__shotMode = shot;
}

requestAnimationFrame(frame);
