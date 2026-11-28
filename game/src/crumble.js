// The sky's covenant, in code. Support is a breadth-first walk outward from the
// islands' own rock: a block may sit within SAFE_STEPS of it. Anything further
// out is loose, glows amber, ticks, and then falls.
import { AIR } from './blocks.js';
import { SAFE_STEPS, packKey, unpackKey } from './world.js';

const NEIGHBORS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

export const PLACE_FUSE = 4.4;
export const COLLAPSE_FUSE = 1.7;
export const FRACTURE_FUSE = 2.7;

export class Crumble {
  constructor(world, hooks = {}) {
    this.world = world;
    this.hooks = hooks;
    this.loose = new Map();
    this.fractured = new Set();
    this.time = 0;
    this.lastTick = 0;
    this.tickGap = 0.5;
    this.falling = 0;
    // How many blocks the sky has taken this run: the end screens quote it, so
    // the twist is scored as well as felt.
    this.collapsed = 0;
  }

  // Distance (in block steps) from each solid block to the nearest natural
  // block, capped at SAFE_STEPS + 1 so the walk stays small.
  supportDistances() {
    const dist = new Map();
    const queue = [];
    for (const key of this.world.natural) {
      if (!this.world.voxels.has(key)) continue;
      dist.set(key, 0);
      queue.push(key);
    }
    for (let head = 0; head < queue.length; head += 1) {
      const key = queue[head];
      const d = dist.get(key);
      if (d >= SAFE_STEPS) continue;
      const [x, y, z] = unpackKey(key);
      for (const [dx, dy, dz] of NEIGHBORS) {
        const nk = packKey(x + dx, y + dy, z + dz);
        if (dist.has(nk)) continue;
        if (!this.world.voxels.has(nk)) continue;
        dist.set(nk, d + 1);
        queue.push(nk);
      }
    }
    return dist;
  }

  // Rebuild the loose set. `base` is the fuse new loose blocks get.
  recompute(base = PLACE_FUSE) {
    const dist = this.supportDistances();

    for (const [key, entry] of this.loose) {
      if (!this.world.voxels.has(key)) {
        this.loose.delete(key);
        this.fractured.delete(key);
        continue;
      }
      // Fractured rim blocks stay loose even though they sit on island rock.
      if (this.world.natural.has(key)) continue;
      const d = dist.get(key);
      if (d !== undefined && d <= SAFE_STEPS) this.loose.delete(key);
    }

    const fresh = [];
    for (const key of this.world.voxels.keys()) {
      if (this.world.natural.has(key)) continue;
      const d = dist.get(key);
      if (d !== undefined && d <= SAFE_STEPS) continue;
      if (this.loose.has(key)) continue;
      const overhang = d === undefined ? SAFE_STEPS + 1 : d - SAFE_STEPS;
      // The far end of a bridge is always the first to let go.
      const life = Math.max(2.1, base - Math.max(0, overhang - 1) * 0.32);
      this.loose.set(key, { life, total: life, anchor: false });
      fresh.push(key);
    }

    if (fresh.length) this.hooks.onLoose?.(fresh, base);
    return fresh.length;
  }

  // Breaking rock on an island's brittle rim shakes its neighbours loose.
  fractureAround(x, y, z) {
    const fresh = [];
    for (const [dx, dy, dz] of NEIGHBORS) {
      const nx = x + dx;
      const ny = y + dy;
      const nz = z + dz;
      const key = packKey(nx, ny, nz);
      if (!this.world.voxels.has(key)) continue;
      if (!this.world.natural.has(key)) continue;
      if (!this.world.isRim(nx, nz)) continue;
      if (this.loose.has(key)) continue;
      this.loose.set(key, { life: FRACTURE_FUSE, total: FRACTURE_FUSE, anchor: true });
      this.fractured.add(key);
      fresh.push(key);
    }
    if (fresh.length) this.hooks.onFracture?.(fresh);
    return fresh.length;
  }

  update(dt) {
    this.time += dt;
    let nearest = Infinity;
    for (const entry of this.loose.values()) {
      nearest = Math.min(nearest, entry.life);
    }

    if (this.loose.size > 0) {
      const gap = nearest < 1.1 ? 0.2 : nearest < 2.4 ? 0.34 : 0.55;
      if (this.time - this.lastTick > gap) {
        this.lastTick = this.time;
        this.hooks.onTick?.(this.loose.size, nearest);
      }
    }

    const doomed = [];
    for (const [key, entry] of this.loose) {
      entry.life -= dt;
      if (entry.life <= 0) doomed.push(key);
    }
    if (doomed.length === 0) return;

    for (const key of doomed) {
      if (!this.world.voxels.has(key)) {
        this.loose.delete(key);
        continue;
      }
      const [x, y, z] = unpackKey(key);
      const id = this.world.voxels.get(key);
      this.world.set(x, y, z, AIR);
      this.loose.delete(key);
      this.fractured.delete(key);
      this.falling += 1;
      this.collapsed += 1;
      this.hooks.onCrumble?.(x + 0.5, y + 0.5, z + 0.5, id, key);
    }
    this.recompute(COLLAPSE_FUSE);
  }

  // Fraction of life left on a loose block, for the pulsing outline.
  lifeShare(key) {
    const entry = this.loose.get(key);
    if (!entry) return 0;
    return Math.max(0, Math.min(1, entry.life / entry.total));
  }

  // 0 when nothing is about to fall, 1 when the nearest loose block is a breath
  // from letting go. Drives the creak's pitch and the HUD warning.
  urgency() {
    let nearest = Infinity;
    let share = 0;
    for (const entry of this.loose.values()) {
      if (entry.life < nearest) nearest = entry.life;
      share = Math.max(share, 1 - entry.life / entry.total);
    }
    if (!Number.isFinite(nearest)) return 0;
    return Math.max(share, nearest < 0.6 ? 1 : 0);
  }

  // Wipe the slate for a fresh run without rebuilding the world object.
  clear() {
    this.loose.clear();
    this.fractured.clear();
    this.collapsed = 0;
    this.falling = 0;
    this.time = 0;
    this.lastTick = 0;
  }
}
