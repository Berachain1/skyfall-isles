// Skyfall Isles — bootstrap and run loop.
//
// The world, the body, the binding rule, the sound, the paint and the interface
// each live in their own module. This file owns the run: what a crystal is worth,
// how mining and building feel, when the sky wins, and the four staged scenes the
// screenshots are taken from.

import { World, VOID_Y, SIZE_X, SIZE_Y, SIZE_Z } from './world.js';
import { BLOCK, BLOCKS, PLACEABLE } from './blocks.js';
import { Renderer } from './render.js';
import { Player } from './player.js';
import { Binding } from './bind.js';
import { Particles, hexColor } from './particles.js';
import { Sound } from './audio.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { forwardVector } from './mat4.js';

const RUN_TIME = 420;
const REACH = 6.5;
const PARAMS = new URLSearchParams(window.location.search);
const SEED = Number(PARAMS.get('seed')) || 7731;
const SHOT = PARAMS.get('shot');

const canvas = document.getElementById('view');
const hud = new Hud();
const world = new World(SEED);
const renderer = new Renderer(canvas, world);
renderer.rebuildAll(world);

const sound = new Sound();
const particles = new Particles();
const player = new Player(world);

let shake = 0;
let mode = 'title';
let staged = Boolean(SHOT);
let simTime = 0;
let currentAim = null;
let sparkleClock = 0;
let tensionClock = 0;
let stepDistance = 0;
let best = Number(localStorage.getItem('skyfall-best') || 0);

const mining = { held: false, key: null, progress: 0, chipClock: 0 };
const placing = { held: false, cooldown: 0 };

const binding = new Binding(world, {
  onTick(x, y, z, urgency) {
    const distance = Math.hypot(x - player.pos[0], y - player.pos[1], z - player.pos[2]);
    if (distance < 26) sound.play('tick', urgency * (1 - distance / 30));
  },
  onCollapse(x, y, z) {
    sound.play('collapse');
    particles.add(x + 0.5, y + 0.5, z + 0.5, [1, 0.62, 0.25], {
      count: 9,
      spread: 2.2,
      rise: 0.8,
      size: 0.3,
      life: 0.7,
    });
    const distance = Math.hypot(x - player.pos[0], y - player.pos[1], z - player.pos[2]);
    if (distance < 8) shake = Math.min(1, shake + 0.5 * (1 - distance / 8));
  },
  onLoose() {
    hud.setInventory(run.inventory, run.selected);
  },
});

function freshRun() {
  return {
    crystals: 0,
    placed: 0,
    time: RUN_TIME,
    score: 0,
    reason: null,
    won: false,
    elapsed: 0,
    inventory: { [BLOCK.SLATE]: 12, [BLOCK.CHALK]: 8, [BLOCK.CLOUD]: 24, [BLOCK.EMBER]: 4 },
    selected: 2,
    sawLoose: false,
  };
}

let run = freshRun();

// A little quality-of-life: face the first outer isle at spawn.
function faceFirstIsle() {
  const isle = world.islands[1];
  const dx = isle.x - player.pos[0];
  const dz = isle.z - player.pos[2];
  player.yaw = Math.atan2(-dx, -dz);
  player.pitch = -0.05;
}

const input = new Input(canvas, {
  onLook(dx, dy) {
    if (mode === 'play') player.look(dx, dy);
  },
  onMineStart() {
    if (mode === 'play') mining.held = true;
  },
  onMineEnd() {
    mining.held = false;
  },
  onPlaceStart() {
    if (mode === 'play') {
      placing.held = true;
      placing.cooldown = 0;
    }
  },
  onPlaceEnd() {
    placing.held = false;
  },
  onSelect(index) {
    run.selected = index;
    hud.setSelected(index);
    sound.play('ui');
  },
  onCycle(direction) {
    run.selected = (run.selected + direction + 4) % 4;
    hud.setSelected(run.selected);
    sound.play('ui');
  },
  onPause() {
    if (mode === 'play') pauseRun();
    else if (mode === 'pause') resumeRun();
  },
  onLockLost() {
    if (mode === 'play') pauseRun();
  },
  onMute() {
    sound.setMuted(!sound.muted);
    hud.toast(sound.muted ? 'Sound off' : 'Sound on');
  },
  onRestart() {
    if (mode === 'end') restartRun();
  },
});

// --- run lifecycle ---------------------------------------------------------

function resetRun() {
  world.reset();
  renderer.rebuildAll(world);
  binding.reset();
  particles.clear();
  player.spawn(world.spawnPoint());
  faceFirstIsle();
  run = freshRun();
  mining.held = false;
  mining.key = null;
  mining.progress = 0;
  placing.held = false;
  placing.cooldown = 0;
  shake = 0;
  currentAim = null;
  hud.clearToasts();
  hud.setInventory(run.inventory, run.selected);
  hud.setSelected(run.selected);
  hud.setBest(best);
}

function beginRun({ lock = true } = {}) {
  mode = 'play';
  hud.setMode('play');
  hud.setInventory(run.inventory, run.selected);
  hud.update({
    crystals: run.crystals,
    score: run.score,
    time: run.time,
    mineProgress: 0,
    aimName: '',
    aimLoose: false,
    looseCount: 0,
    danger: { distance: 99, remaining: 0, count: 0 },
  });
  input.enabled = true;
  if (lock) input.requestLock();
}

function startRun() {
  sound.unlock();
  sound.startAmbience();
  resetRun();
  beginRun();
  hud.toast('Six crystals. Three blocks of grip. Seven minutes.', '');
}

function pauseRun() {
  if (mode !== 'play') return;
  mode = 'pause';
  hud.setMode('pause');
  mining.held = false;
  placing.held = false;
  input.enabled = false;
  input.releaseLock();
  sound.setTension(0);
}

function resumeRun() {
  if (mode !== 'pause') return;
  mode = 'play';
  hud.setMode('play');
  input.enabled = true;
  input.requestLock();
}

function restartRun() {
  sound.unlock();
  resetRun();
  beginRun();
  sound.startAmbience();
  hud.toast('The isles are whole again.', '');
}

function abandonRun() {
  resetRun();
  endRun(false, 'abandon');
}

function endRun(win, reason) {
  if (mode === 'end') return;
  mode = 'end';
  run.won = win;
  run.reason = reason;
  const base = run.crystals * 250 + run.placed * 3;
  run.score = win ? Math.round(base + run.time * 2) : Math.round(base);
  if (run.score > best) {
    best = run.score;
    try {
      localStorage.setItem('skyfall-best', String(best));
    } catch {
      /* private mode: best just won't persist */
    }
  }
  hud.setBest(best);
  hud.showEnd({
    win,
    reason,
    crystals: run.crystals,
    blocks: run.placed,
    timeLeft: Math.max(0, run.time),
    score: run.score,
    best,
  });
  mining.held = false;
  placing.held = false;
  input.enabled = false;
  input.releaseLock();
  sound.stopAmbience();
  sound.play(win ? 'win' : 'fail');
  if (!win && reason === 'void') {
    player.pitch = 0.55;
  }
}

// --- simulation ------------------------------------------------------------

function aimNow() {
  const eye = player.eyePosition();
  return world.raycast(eye, forwardVector(player.yaw, player.pitch), REACH);
}

function breakBlock(target) {
  const id = world.get(target.x, target.y, target.z);
  if (!id) return;
  const anchor = world.isAnchor(target.x, target.y, target.z);
  binding.mined(target.x, target.y, target.z);
  world.set(target.x, target.y, target.z, 0, false);
  sound.play('break', id === BLOCK.PRISM ? 1 : 0.2);
  particles.burst(target.x + 0.5, target.y + 0.5, target.z + 0.5, hexColor(BLOCKS[id].swatch), id === BLOCK.PRISM ? 26 : 15);
  shake = Math.min(1, shake + 0.1);
  if (id === BLOCK.PRISM) {
    collectCrystal(target.x, target.z);
  } else {
    run.inventory[id] = (run.inventory[id] ?? 0) + 1;
    hud.setInventory(run.inventory, run.selected);
  }
  if (anchor) binding.rockRemoved(target.x, target.y, target.z);
  mining.progress = 0;
  mining.key = null;
}

function collectCrystal(x, z) {
  const crystal = world.crystals.find((entry) => !entry.collected && Math.hypot(entry.x - x, entry.z - z) < 7);
  if (!crystal) return;
  crystal.collected = true;
  run.crystals++;
  sound.play('crystal');
  for (let i = 0; i < 3; i++) {
    particles.add(crystal.x + 0.5, crystal.y + 1.2, crystal.z + 0.5, [0.62, 0.98, 1], {
      count: 16,
      spread: 3,
      rise: 3.4,
      size: 0.5,
      life: 1.3,
      gravity: -1.5,
    });
  }
  hud.toast(`Sky crystal ${run.crystals} of 6 secured`, '');
  if (run.crystals >= 6) endRun(true, 'win');
}

function blockHitsPlayer(x, y, z) {
  const half = 0.32;
  return (
    x + 1 > player.pos[0] - half &&
    x < player.pos[0] + half &&
    y + 1 > player.pos[1] &&
    y < player.pos[1] + 1.78 &&
    z + 1 > player.pos[2] - half &&
    z < player.pos[2] + half
  );
}

function placeAtCell(x, y, z) {
  const id = PLACEABLE[run.selected];
  if (run.inventory[id] <= 0) {
    sound.play('deny');
    hud.toast(`No ${BLOCKS[id].name} left — mine some from the isles`, 'rose');
    return { ok: false, reason: 'empty' };
  }
  if (x < 0 || y < 0 || z < 0 || x >= SIZE_X || y >= SIZE_Y || z >= SIZE_Z) return { ok: false, reason: 'bounds' };
  if (world.isSolid(x, y, z)) return { ok: false, reason: 'occupied' };
  if (blockHitsPlayer(x, y, z)) return { ok: false, reason: 'self' };
  const bound = binding.place(x, y, z, id);
  run.inventory[id]--;
  run.placed++;
  sound.play('place');
  particles.add(x + 0.5, y + 0.5, z + 0.5, hexColor(BLOCKS[id].swatch), {
    count: 5,
    spread: 1.4,
    rise: 1,
    size: 0.24,
    life: 0.45,
  });
  hud.setInventory(run.inventory, run.selected);
  if (!bound && !run.sawLoose) {
    run.sawLoose = true;
    hud.toast('That stone is past the rock — it glows amber and falls', 'amber');
  }
  return { ok: true, bound };
}

function tryPlace() {
  if (!currentAim) {
    sound.play('deny');
    return;
  }
  const cell = [currentAim.x + currentAim.nx, currentAim.y + currentAim.ny, currentAim.z + currentAim.nz];
  placeAtCell(cell[0], cell[1], cell[2]);
}

function simulate(dt) {
  simTime += dt;
  particles.update(dt);
  if (shake > 0) shake = Math.max(0, shake - dt * 2.2);

  if (mode !== 'play') return;

  run.elapsed += dt;
  run.time -= dt;
  const move = input.move;
  move.jump = input.takeJump();
  player.update(dt, move);
  if (player.jumped) sound.play('jump');
  if (player.landedThisFrame) {
    sound.play('land');
    particles.add(player.pos[0], player.pos[1] + 0.1, player.pos[2], [0.82, 0.75, 0.64], {
      count: 6,
      spread: 1.6,
      rise: 0.7,
      size: 0.26,
      life: 0.5,
    });
  }

  if (player.onGround) {
    stepDistance += Math.hypot(player.vel[0], player.vel[2]) * dt;
    if (stepDistance > 2.1) {
      stepDistance = 0;
      sound.play('step');
    }
  }

  currentAim = aimNow();

  // Mining: hold to chip away; a fresh target starts a fresh countdown.
  if (mining.held && currentAim) {
    const key = `${currentAim.x},${currentAim.y},${currentAim.z}`;
    if (mining.key !== key) {
      mining.key = key;
      mining.progress = 0;
    }
    const id = world.get(currentAim.x, currentAim.y, currentAim.z);
    const duration = BLOCKS[id]?.mineTime ?? 0.5;
    mining.progress += dt / duration;
    mining.chipClock -= dt;
    if (mining.chipClock <= 0) {
      mining.chipClock = 0.12;
      sound.play('mine', id === BLOCK.PRISM ? 1 : 0.2);
      particles.add(
        currentAim.x + 0.5 + currentAim.nx * 0.6,
        currentAim.y + 0.5 + currentAim.ny * 0.6,
        currentAim.z + 0.5 + currentAim.nz * 0.6,
        hexColor(BLOCKS[id]?.swatch ?? '#cccccc'),
        { count: 2, spread: 1.2, rise: 0.8, size: 0.22, life: 0.4 },
      );
    }
    if (mining.progress >= 1) breakBlock(currentAim);
  } else {
    mining.progress = 0;
    mining.key = null;
  }

  // Building: holding the button lays blocks at a steady walking rhythm.
  if (placing.held) {
    placing.cooldown -= dt;
    if (placing.cooldown <= 0) {
      placing.cooldown = 0.17;
      tryPlace();
    }
  }

  // Mining the sixth crystal (or a step into the void below) can end the run
  // inside this frame; the end screen's score must not be overwritten after.
  if (mode !== 'play') return;

  binding.update(dt);
  run.score = run.crystals * 250 + run.placed * 3;

  // Light drifting off crystals that are still out there.
  sparkleClock -= dt;
  if (sparkleClock <= 0) {
    sparkleClock = 0.1;
    for (const crystal of world.crystals) {
      if (crystal.collected) continue;
      const distance = Math.hypot(crystal.x - player.pos[0], crystal.y - player.pos[1], crystal.z - player.pos[2]);
      if (distance > 42) continue;
      particles.sparkle(
        crystal.x + 0.5 + (Math.random() - 0.5) * 1.6,
        crystal.y + 0.6 + Math.random() * 2.2,
        crystal.z + 0.5 + (Math.random() - 0.5) * 1.6,
        [0.55, 0.95, 1],
      );
    }
  }

  tensionClock -= dt;
  if (tensionClock <= 0) {
    tensionClock = 0.12;
    const danger = binding.danger(player.pos);
    const near = danger.count > 0 ? Math.max(0, 1 - danger.distance / 10) : 0;
    sound.setTension(near);
  }

  if (player.pos[1] < VOID_Y) {
    sound.play('fall');
    endRun(false, 'void');
  } else if (run.time <= 0) {
    endRun(false, 'skyfall');
  }
}

// --- HUD -------------------------------------------------------------------

function updateHud() {
  if (mode !== 'play') return;
  const danger = binding.danger(player.pos);
  const id = currentAim ? world.get(currentAim.x, currentAim.y, currentAim.z) : 0;
  hud.update({
    crystals: run.crystals,
    score: run.score,
    time: run.time,
    mineProgress: mining.held ? mining.progress : 0,
    aimName: id ? `${BLOCKS[id].name}${mining.held ? ` ${Math.round(mining.progress * 100)}%` : ''}` : '',
    aimLoose: Boolean(currentAim && world.isLoose(currentAim.x, currentAim.y, currentAim.z)),
    looseCount: binding.loose.size,
    danger,
  });
}

// --- camera and drawing ----------------------------------------------------

function lookAngles(from, to) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const flat = Math.hypot(dx, dz);
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, flat) };
}

let shotCamera = null;

function cameraForFrame(time) {
  if (shotCamera) return shotCamera;
  if (mode === 'title') {
    const angle = time * 0.03 + 0.72;
    const radius = 58;
    const pos = [72 + Math.cos(angle) * radius, 50, 72 + Math.sin(angle) * radius];
    const look = lookAngles(pos, [68, 30, 68]);
    return { pos, yaw: look.yaw, pitch: look.pitch };
  }
  if (mode === 'end' && run.reason === 'void') {
    const pos = [player.pos[0], player.pos[1] + 0.4, player.pos[2]];
    const look = lookAngles(pos, [72, 30, 72]);
    return { pos, yaw: look.yaw, pitch: 0.32 };
  }
  return { pos: player.eyePosition(), yaw: player.yaw, pitch: player.pitch };
}

function render() {
  const time = staged ? 9.25 : simTime;
  const camera = cameraForFrame(time);
  const jitter = shake > 0 ? shake * 0.05 : 0;
  const pos = [
    camera.pos[0] + Math.sin(time * 63) * jitter,
    camera.pos[1] + Math.cos(time * 71) * jitter,
    camera.pos[2] + Math.sin(time * 57) * jitter,
  ];
  renderer.setCamera(pos, camera.yaw, camera.pitch);
  renderer.render({
    time,
    loose: binding.looseList(),
    falling: binding.falling,
    particles: particles.active(),
    target: mode === 'play' && currentAim ? currentAim : null,
  });
}

// --- the staging hooks used by tools/shoot.mjs ----------------------------

function stageShot(name) {
  const time = 9.25;
  staged = true;
  hud.ready();
  hud.setBest(best);

  if (name === 'title') {
    mode = 'title';
    hud.setMode('title');
    const pos = [72 + Math.cos(0.86) * 47, 45, 72 + Math.sin(0.86) * 47];
    const look = lookAngles(pos, [70, 30, 70]);
    shotCamera = { pos, yaw: look.yaw - 0.16, pitch: look.pitch };
  } else if (name === 'bridge') {
    stageBridgeScene();
  } else if (name === 'crystal') {
    stageCrystalScene();
  } else if (name === 'fall') {
    stageFallScene();
  }

  let frames = 0;
  const wait = () => {
    render();
    frames++;
    if (frames >= 3) {
      window.__shotReady = true;
      return;
    }
    requestAnimationFrame(wait);
  };
  void time;
  requestAnimationFrame(wait);
}

function stageBridgeScene() {
  // The closest pair of outer isles at a similar height makes a believable
  // crossing: about nine blocks of gap, and a lease in the middle of it.
  let pair = null;
  for (let i = 1; i < world.islands.length; i++) {
    for (let j = i + 1; j < world.islands.length; j++) {
      const a = world.islands[i];
      const b = world.islands[j];
      const gap = Math.hypot(a.x - b.x, a.z - b.z) - a.r - b.r;
      if (gap < 8 || gap > 17) continue;
      const score = Math.abs(gap - 12) + Math.abs(a.top - b.top) * 0.8;
      if (!pair || score < pair.score) pair = { a, b, score };
    }
  }
  if (!pair) pair = { a: world.islands[0], b: world.islands[1] };
  const { a, b } = pair;
  const y = Math.max(a.top, b.top) + 1;
  const bridge = bridgeBetween(a, b, y);

  // Age the loose middle so the amber countdown reads clearly, and let two
  // blocks already be on their way down.
  let index = 0;
  for (const block of binding.loose.values()) {
    block.age = index % 2 === 0 ? 3.7 : 2.4;
    index++;
  }
  const looseBlocks = [...binding.loose.values()];
  for (let i = 0; i < Math.min(3, looseBlocks.length); i++) {
    const block = looseBlocks[i];
    binding.falling.push({
      id: i % 2 ? BLOCK.CHALK : BLOCK.CLOUD,
      pos: [block.x + 0.5 + i * 0.4, block.y - 1.4 - i * 1.7, block.z + 0.5],
      vel: [0.2, -2.4, 0.1],
      spin: i * 0.7,
      spinSpeed: 1.1,
      life: 1.4,
    });
  }

  const start = bridge[2] ?? bridge[0] ?? { x: a.x, y, z: a.z };
  player.pos = [start.x + 0.5, start.y + 1.02, start.z + 0.5];
  player.vel = [0, 0, 0];
  const target = bridge[Math.floor(bridge.length * 0.78)] ?? { x: b.x, y, z: b.z };
  const look = lookAngles(player.eyePosition(), [target.x + 0.5, target.y + 0.9, target.z + 0.5]);
  player.yaw = look.yaw;
  player.pitch = look.pitch + 0.02;
  player.bob = 0;

  run.crystals = 2;
  run.placed = 41;
  run.time = 252;
  run.score = run.crystals * 250 + run.placed * 3;
  run.inventory = { [BLOCK.SLATE]: 6, [BLOCK.CHALK]: 9, [BLOCK.CLOUD]: 14, [BLOCK.EMBER]: 2 };
  run.selected = 2;

  mode = 'play';
  hud.setMode('play');
  hud.setInventory(run.inventory, run.selected);
  hud.update({
    crystals: run.crystals,
    score: run.score,
    time: run.time,
    mineProgress: 0,
    aimName: 'Cloudstone',
    aimLoose: true,
    looseCount: binding.loose.size,
    danger: binding.danger(player.pos),
  });
  currentAim = null;
  shotCamera = { pos: player.eyePosition(), yaw: player.yaw, pitch: player.pitch };
}

// Two blocks wide, laid outward from island a until it reaches island b.
function bridgeBetween(a, b, y) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length = Math.hypot(dx, dz);
  const ux = dx / length;
  const uz = dz / length;
  const px = -uz;
  const pz = ux;
  const cells = [];
  for (let s = a.r - 1; s <= length - (b.r - 1); s += 1) {
    for (let w = 0; w < 2; w++) {
      const x = Math.round(a.x + ux * s + px * w);
      const z = Math.round(a.z + uz * s + pz * w);
      if (world.isSolid(x, y, z) || world.isSolid(x, y + 1, z)) continue;
      binding.place(x, y, z, w === 0 ? BLOCK.CLOUD : BLOCK.CHALK);
      cells.push({ x, y, z });
    }
  }
  return cells;
}

function stageCrystalScene() {
  const crystal = world.crystals[3];
  const isle = world.islands[4];
  // Stand a few blocks back on the isle, so the pedestal, the cluster and the
  // drop behind it are all in frame.
  let stand = null;
  for (const [ox, oz] of [[5, 1], [-5, 1], [1, 5], [-1, -5], [4, 4], [-4, -4]]) {
    const x = Math.round(crystal.x + ox);
    const z = Math.round(crystal.z + oz);
    let ground = 0;
    for (let y = SIZE_Y - 1; y > 0; y--) {
      if (world.isSolid(x, y, z)) {
        ground = y + 1;
        break;
      }
    }
    if (ground > isle.top - 2) {
      stand = { x, z, ground };
      break;
    }
  }
  if (!stand) stand = { x: crystal.x + 4, z: crystal.z, ground: isle.top + 1 };
  player.pos = [stand.x + 0.5, stand.ground + 0.02, stand.z + 0.5];
  player.vel = [0, 0, 0];
  const look = lookAngles(player.eyePosition(), [crystal.x + 0.5, crystal.y + 0.9, crystal.z + 0.5]);
  player.yaw = look.yaw;
  player.pitch = look.pitch;
  player.bob = 0;
  run.crystals = 4;
  run.placed = 58;
  run.time = 188;
  run.score = run.crystals * 250 + run.placed * 3;
  run.inventory = { [BLOCK.SLATE]: 4, [BLOCK.CHALK]: 12, [BLOCK.CLOUD]: 9, [BLOCK.EMBER]: 1 };
  run.selected = 2;
  mode = 'play';
  hud.setMode('play');
  hud.setInventory(run.inventory, run.selected);
  hud.update({
    crystals: run.crystals,
    score: run.score,
    time: run.time,
    mineProgress: 0.62,
    aimName: 'Sky Crystal 62%',
    aimLoose: false,
    looseCount: 0,
    danger: { distance: 99, remaining: 0, count: 0 },
  });
  currentAim = world.raycast(player.eyePosition(), forwardVector(player.yaw, player.pitch), REACH);
  shotCamera = { pos: player.eyePosition(), yaw: player.yaw, pitch: player.pitch };
}

function stageFallScene() {
  mode = 'end';
  run.crystals = 3;
  run.placed = 47;
  run.time = 214;
  run.score = 891;
  run.reason = 'void';
  hud.setBest(2874);
  hud.showEnd({
    win: false,
    reason: 'void',
    crystals: 3,
    blocks: 47,
    timeLeft: 214,
    score: 891,
    best: 2874,
  });
  const pos = [78, 5.2, 104];
  const look = lookAngles(pos, [70, 30, 70]);
  shotCamera = { pos, yaw: look.yaw, pitch: 0.3 };
}

// --- loop ------------------------------------------------------------------

let lastTime = performance.now();

function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  if (!staged) {
    simulate(dt);
    updateHud();
  }
  render();
  requestAnimationFrame(frame);
}

// --- debug / test surface --------------------------------------------------
// tools/playtest.mjs drives the real run through these, and the screenshot tool
// uses the staging hooks above.

function snapshot() {
  return {
    mode,
    crystals: run.crystals,
    placed: run.placed,
    score: run.score,
    time: run.time,
    inventory: { ...run.inventory },
    loose: binding.loose.size,
    falling: binding.falling.length,
    pos: [...player.pos],
    onGround: player.onGround,
    selected: run.selected,
  };
}

function advance(seconds) {
  const step = 1 / 60;
  let remaining = seconds;
  let guard = 0;
  while (remaining > 0.0001 && guard < 9000) {
    const dt = Math.min(step, remaining);
    simulate(dt);
    remaining -= dt;
    guard++;
  }
  updateHud();
  return snapshot();
}

window.__game = {
  world,
  player,
  binding,
  renderer,
  get run() {
    return run;
  },
  get mode() {
    return mode;
  },
  get crystals() {
    return run.crystals;
  },
  get score() {
    return run.score;
  },
  advance,
  snapshot,
  start: startRun,
  restart: restartRun,
  pause: pauseRun,
  resume: resumeRun,
  mineStart() {
    mining.held = true;
  },
  mineStop() {
    mining.held = false;
  },
  placeStart() {
    placing.held = true;
    placing.cooldown = 0;
  },
  placeStop() {
    placing.held = false;
  },
  setLook(yaw, pitch) {
    player.yaw = yaw;
    player.pitch = pitch;
  },
  faceCell(x, y, z) {
    const look = lookAngles(player.eyePosition(), [x + 0.5, y + 0.5, z + 0.5]);
    player.yaw = look.yaw;
    player.pitch = look.pitch;
    currentAim = aimNow();
    return currentAim;
  },
  teleport(x, y, z) {
    player.pos = [x, y, z];
    player.vel = [0, 0, 0];
  },
  placeAt: placeAtCell,
  aim: () => currentAim,
  setTime(seconds) {
    run.time = seconds;
  },
  clearHint() {
    run.sawLoose = true;
  },
};

// --- boot ------------------------------------------------------------------

if (SHOT) {
  stageShot(SHOT);
} else {
  hud.setMode('title');
  hud.setBest(best);
  hud.ready();
  document.getElementById('play').addEventListener('click', () => {
    sound.unlock();
    sound.play('ui');
    startRun();
  });
  document.getElementById('retry').addEventListener('click', () => {
    sound.play('ui');
    restartRun();
  });
  document.getElementById('resume').addEventListener('click', () => {
    sound.play('ui');
    resumeRun();
  });
  document.getElementById('quit').addEventListener('click', () => {
    sound.play('ui');
    abandonRun();
  });
  canvas.addEventListener('click', () => {
    if (mode === 'play' && !input.locked) input.requestLock();
  });
}

requestAnimationFrame(frame);
