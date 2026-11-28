// Skyfall Isles — entry point and round flow: title, play, pause, fall, restart.
// The world, the body and the crumbling rule live in their own modules; this
// file wires them to the keyboard, the HUD and the screens.
import * as THREE from '../vendor/three.min.js';
import { World, SAFE_STEPS, packKey, unpackKey } from './world.js';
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
let wasOnGround = false;
let muted = false;
let winAt = 0;
let time = 0;
let hintTimer = 0;
let hintStage = 0;
let shotCamera = null;
let shotReadyFrames = 0;
let looseToasted = false;
let lockAcquiredAt = 0;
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
  wasOnGround = false;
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
    const bonus = 500 + Math.max(0, 900 - Math.floor(elapsed) * 3);
    score += bonus;
    hud.setScore(score);
    hud.setStats('win', score, crystals, elapsed);
    hud.showScreen('win');
    mode = 'won';
    audio.won();
    hud.toast(`all six shards · +${bonus}`, '');
  } else {
    hud.setStats('lose', score, crystals, elapsed);
    hud.showScreen('lose');
    mode = 'lost';
    audio.lose();
  }
  hud.toggleHud(true);
  resetInput();
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}

/* ------------------------------ interaction ------------------------------ */

function mineOnce() {
  const hit = player.raycast(world);
  if (!hit) return;
  const id = world.get(hit.x, hit.y, hit.z);
  if (!id) return;
  const key = packKey(hit.x, hit.y, hit.z);
  const wasNaturalRim = world.natural.has(key) && world.isRim(hit.x, hit.z);
  world.set(hit.x, hit.y, hit.z, AIR);
  view.debris.spawn(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, BLOCKS[id].tone, 7, 4.5, 0.36);
  audio.breakBlock(BLOCKS[id].pitch);
  view.addShake(0.03);
  if (wasNaturalRim) crumble.fractureAround(hit.x, hit.y, hit.z);
  crumble.recompute(PLACE_FUSE);
  mining = true;
  breakCooldown = 0.2;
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

function placeOnce() {
  const hit = player.raycast(world);
  if (!hit) return;
  if (hit.dist > 6.2) return;
  const cell = placementCell(hit);
  const { x, y, z } = cell;
  if (world.isSolid(x, y, z)) return;
  if (player.overlapsVoxel(x, y, z)) return;
  const id = PLACEABLE[selected];
  world.set(x, y, z, id);
  blocksPlaced += 1;
  score += 5;
  hud.setScore(score);
  audio.place();
  view.sparks.burst(new THREE.Vector3(x + 0.5, y + 1, z + 0.5), 0xffe0b8, 2, 1.2, 2, 0.9, 0.4);
  crumble.recompute(PLACE_FUSE);
  placing = true;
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
      hud.toast(`sky crystal ${crystals} / 6 · +250`, '');
      if (crystals === 6) {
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

function frame(now) {
  const dt = Math.min(0.05, Math.max(0.0001, (now - last) / 1000));
  last = now;
  time += dt;

  if (mode === 'playing') {
    elapsed += dt;
    player.update(dt, input, world);

    if (!wasOnGround && player.onGround && player.vel.y <= 0.01) audio.land();
    wasOnGround = player.onGround;

    crumble.update(dt);
    view.updateChunks(world);

    if (mining) {
      breakCooldown -= dt;
      if (breakCooldown <= 0) {
        const hit = player.raycast(world);
        if (hit) {
          const id = world.get(hit.x, hit.y, hit.z);
          if (id) {
            world.set(hit.x, hit.y, hit.z, AIR);
            view.debris.spawn(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, BLOCKS[id].tone, 5, 4, 0.32);
            audio.breakBlock(BLOCKS[id].pitch);
            crumble.recompute(PLACE_FUSE);
          }
        }
        breakCooldown = 0.2;
      }
    }
    if (placing) {
      placeCooldown -= dt;
      if (placeCooldown <= 0) {
        const hit = player.raycast(world);
        if (hit && hit.dist <= 6.2) {
          const cell = placementCell(hit);
          const { x, y, z } = cell;
          if (!world.isSolid(x, y, z) && !player.overlapsVoxel(x, y, z)) {
            world.set(x, y, z, PLACEABLE[selected]);
            blocksPlaced += 1;
            score += 5;
            hud.setScore(score);
            audio.place();
            crumble.recompute(PLACE_FUSE);
          }
        }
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
    hud.setLoose(crumble.loose.size);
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
  // Browsers can hand the first locked event a huge delta (the distance from
  // where the pointer was when it locked). Ignore that moment, and bound the
  // rest so a stray event can never throw the view across the sky.
  if (performance.now() - lockAcquiredAt < 180) return;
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
  if (document.pointerLockElement === canvas) lockAcquiredAt = performance.now();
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
    const id = i >= steps ? EMBER : i === 5 ? CHALK : SLATE;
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

  const standX = rim.x + 0.5 - dir.x * 1.3;
  const standZ = rim.z + 0.5 - dir.y * 1.3;
  const groundY = world.topAt(Math.floor(standX), Math.floor(standZ));
  const feet = groundY !== null ? groundY + 1.02 : y + 1.02;
  const eye = new THREE.Vector3(standX, feet + 1.62, standZ);
  const shard = plan.target.pedestal
    ? new THREE.Vector3(plan.target.pedestal.x + 0.5, plan.target.pedestal.y + 1.6, plan.target.pedestal.z + 0.5)
    : new THREE.Vector3(plan.target.cx + 0.5, plan.target.top + 4, plan.target.cz + 0.5);
  const angles = lookAngles(eye, shard);
  player.placeAt(standX, feet, standZ, angles.yaw + 0.16, angles.pitch - 0.05);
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
window.__view = view;
window.__world = world;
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
