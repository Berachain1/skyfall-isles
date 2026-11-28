// The archipelago: one voxel volume, seven floating islands, a few slabs of
// debris, and the six crystal clusters. Everything here is generated from a
// seed, so a run can be replayed and a restart rebuilds the same sky.
//
// Rock laid down by the generator is "anchor" rock. It is the only thing that
// holds a placed block up (bind.js), and the reason every island's rim matters.

import { BLOCK, BLOCKS } from './blocks.js';
import { mulberry32, fbm } from './random.js';

export const SIZE_X = 144;
export const SIZE_Y = 64;
export const SIZE_Z = 144;
export const CHUNK = 16;
export const CHUNKS_X = SIZE_X / CHUNK;
export const CHUNKS_Y = SIZE_Y / CHUNK;
export const CHUNKS_Z = SIZE_Z / CHUNK;

export const VOID_Y = -6;
export const BIND_RADIUS = 3;

export function index(x, y, z) {
  return (y * SIZE_Z + z) * SIZE_X + x;
}

export function inBounds(x, y, z) {
  return x >= 0 && y >= 0 && z >= 0 && x < SIZE_X && y < SIZE_Y && z < SIZE_Z;
}

export function chunkOf(x, y, z) {
  return [Math.floor(x / CHUNK), Math.floor(y / CHUNK), Math.floor(z / CHUNK)];
}

export function chunkIndex(cx, cy, cz) {
  return (cy * CHUNKS_Z + cz) * CHUNKS_X + cx;
}

const ISLAND_KINDS = ['spire', 'ruin', 'vents', 'arch', 'terrace', 'garden'];

export class World {
  constructor(seed = 1) {
    this.seed = seed >>> 0;
    this.data = new Uint8Array(SIZE_X * SIZE_Y * SIZE_Z);
    this.anchor = new Uint8Array(SIZE_X * SIZE_Y * SIZE_Z);
    this.loose = new Set();
    this.dirty = new Set();
    this.islands = [];
    this.crystals = [];
    this.placed = 0;
    this.generate();
    this.pristine = {
      data: this.data.slice(),
      anchor: this.anchor.slice(),
    };
  }

  get(x, y, z) {
    if (!inBounds(x, y, z)) return 0;
    return this.data[index(x, y, z)];
  }

  isSolid(x, y, z) {
    if (!inBounds(x, y, z)) return false;
    return this.data[index(x, y, z)] !== 0;
  }

  isAnchor(x, y, z) {
    if (!inBounds(x, y, z)) return false;
    return this.anchor[index(x, y, z)] === 1;
  }

  isLoose(x, y, z) {
    return this.loose.has(index(x, y, z));
  }

  markDirty(x, y, z) {
    const [cx, cy, cz] = chunkOf(x, y, z);
    this.dirty.add(chunkIndex(cx, cy, cz));
    const lx = x % CHUNK;
    const ly = y % CHUNK;
    const lz = z % CHUNK;
    if (lx === 0) this.addChunk(cx - 1, cy, cz);
    if (lx === CHUNK - 1) this.addChunk(cx + 1, cy, cz);
    if (ly === 0) this.addChunk(cx, cy - 1, cz);
    if (ly === CHUNK - 1) this.addChunk(cx, cy + 1, cz);
    if (lz === 0) this.addChunk(cx, cy, cz - 1);
    if (lz === CHUNK - 1) this.addChunk(cx, cy, cz + 1);
  }

  addChunk(cx, cy, cz) {
    if (cx < 0 || cy < 0 || cz < 0 || cx >= CHUNKS_X || cy >= CHUNKS_Y || cz >= CHUNKS_Z) return;
    this.dirty.add(chunkIndex(cx, cy, cz));
  }

  // `id` 0 clears the cell. `anchor` is true only while generating an island.
  set(x, y, z, id, anchor = false) {
    if (!inBounds(x, y, z)) return;
    const i = index(x, y, z);
    this.data[i] = id;
    this.anchor[i] = anchor ? 1 : 0;
    this.markDirty(x, y, z);
  }

  // Is island rock within `radius` blocks of this cell? Measured centre to
  // centre, so three blocks means three blocks and not a four-block diagonal.
  hasAnchorNear(x, y, z, radius = BIND_RADIUS) {
    const reach = Math.ceil(radius);
    const limit = radius + 0.001;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dz = -reach; dz <= reach; dz++) {
        for (let dx = -reach; dx <= reach; dx++) {
          if (dx * dx + dy * dy + dz * dz > limit * limit) continue;
          if (this.isAnchor(x + dx, y + dy, z + dz)) return true;
        }
      }
    }
    return false;
  }

  islandAt(x, z) {
    for (const isle of this.islands) {
      if (Math.hypot(x - isle.x, z - isle.z) <= isle.r + 4) return isle;
    }
    return null;
  }

  // Amanatides & Woo voxel walk. Returns the first solid cell and which face of
  // it was entered, or null within maxDist.
  raycast(origin, dir, maxDist = 6) {
    let x = Math.floor(origin[0]);
    let y = Math.floor(origin[1]);
    let z = Math.floor(origin[2]);
    const stepX = dir[0] > 0 ? 1 : -1;
    const stepY = dir[1] > 0 ? 1 : -1;
    const stepZ = dir[2] > 0 ? 1 : -1;
    const tDeltaX = dir[0] === 0 ? Infinity : Math.abs(1 / dir[0]);
    const tDeltaY = dir[1] === 0 ? Infinity : Math.abs(1 / dir[1]);
    const tDeltaZ = dir[2] === 0 ? Infinity : Math.abs(1 / dir[2]);
    const fracX = origin[0] - x;
    const fracY = origin[1] - y;
    const fracZ = origin[2] - z;
    let tMaxX = dir[0] === 0 ? Infinity : (dir[0] > 0 ? 1 - fracX : fracX) * tDeltaX;
    let tMaxY = dir[1] === 0 ? Infinity : (dir[1] > 0 ? 1 - fracY : fracY) * tDeltaY;
    let tMaxZ = dir[2] === 0 ? Infinity : (dir[2] > 0 ? 1 - fracZ : fracZ) * tDeltaZ;
    let normal = [0, 0, 0];
    let travelled = 0;

    // If the eye itself is inside a block, that block is the target.
    if (this.isSolid(x, y, z)) return { x, y, z, nx: 0, ny: 1, nz: 0, id: this.get(x, y, z), dist: 0 };

    while (travelled <= maxDist) {
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        x += stepX;
        travelled = tMaxX;
        tMaxX += tDeltaX;
        normal = [-stepX, 0, 0];
      } else if (tMaxY < tMaxZ) {
        y += stepY;
        travelled = tMaxY;
        tMaxY += tDeltaY;
        normal = [0, -stepY, 0];
      } else {
        z += stepZ;
        travelled = tMaxZ;
        tMaxZ += tDeltaZ;
        normal = [0, 0, -stepZ];
      }
      if (travelled > maxDist) break;
      if (this.isSolid(x, y, z)) {
        return { x, y, z, nx: normal[0], ny: normal[1], nz: normal[2], id: this.get(x, y, z), dist: travelled };
      }
    }
    return null;
  }

  reset() {
    this.data.set(this.pristine.data);
    this.anchor.set(this.pristine.anchor);
    this.loose.clear();
    this.placed = 0;
    this.dirty.clear();
    for (let cy = 0; cy < CHUNKS_Y; cy++) {
      for (let cz = 0; cz < CHUNKS_Z; cz++) {
        for (let cx = 0; cx < CHUNKS_X; cx++) this.dirty.add(chunkIndex(cx, cy, cz));
      }
    }
    for (const crystal of this.crystals) crystal.collected = false;
  }

  // --- generation ----------------------------------------------------------

  generate() {
    this.data.fill(0);
    this.anchor.fill(0);
    this.loose.clear();
    this.dirty.clear();
    this.placed = 0;
    this.islands = [];
    this.crystals = [];

    const rng = mulberry32(this.seed ^ 0x5f3a91);
    const spawn = { x: 72, z: 72, r: 10.5, top: 32, kind: 'spire', name: 'Beacon Isle' };
    this.islands.push(spawn);

    const count = 6;
    const angleOffset = rng() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const angle = angleOffset + (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.22;
      const distance = 21 + rng() * 4;
      const x = Math.round(72 + Math.cos(angle) * distance);
      const z = Math.round(72 + Math.sin(angle) * distance);
      const r = 6.1 + rng() * 1.8;
      const top = Math.round(29 + rng() * 7);
      const kind = ISLAND_KINDS[i % ISLAND_KINDS.length];
      this.islands.push({ x, z, r, top, kind, name: `${kind} isle` });
    }

    for (const isle of this.islands) {
      this.carveIsland(isle, rng);
      this.decorate(isle, rng);
    }

    // The six crystals sit on the six outer isles, each on a chalk pedestal.
    for (let i = 1; i < this.islands.length; i++) {
      const isle = this.islands[i];
      this.placeCrystal(isle, i - 1, rng);
    }

    // A few crumbs of rock adrift between the isles: landmarks, and the occasional
    // one-block stepping stone for a bold player.
    for (let i = 0; i < 16; i++) {
      const x = 20 + Math.floor(rng() * (SIZE_X - 40));
      const z = 20 + Math.floor(rng() * (SIZE_Z - 40));
      const y = 12 + Math.floor(rng() * 18);
      if (this.distToNearestIsle(x, z) < 9) continue;
      const id = rng() > 0.45 ? BLOCK.SLATE : BLOCK.CLOUD;
      const n = 1 + Math.floor(rng() * 3);
      for (let k = 0; k < n; k++) this.set(x, y + k, z, id, true);
    }

    this.markEverythingDirty();
  }

  markEverythingDirty() {
    this.dirty.clear();
    for (let cy = 0; cy < CHUNKS_Y; cy++) {
      for (let cz = 0; cz < CHUNKS_Z; cz++) {
        for (let cx = 0; cx < CHUNKS_X; cx++) this.dirty.add(chunkIndex(cx, cy, cz));
      }
    }
  }

  distToNearestIsle(x, z) {
    let best = Infinity;
    for (const isle of this.islands) best = Math.min(best, Math.hypot(x - isle.x, z - isle.z) - isle.r);
    return best;
  }

  carveIsland(isle, rng) {
    const seed = this.seed + Math.round(isle.x * 31 + isle.z * 17);
    const reach = Math.ceil(isle.r + 3);
    const minX = Math.max(0, isle.x - reach);
    const maxX = Math.min(SIZE_X - 1, isle.x + reach);
    const minZ = Math.max(0, isle.z - reach);
    const maxZ = Math.min(SIZE_Z - 1, isle.z + reach);

    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        const dx = x - isle.x;
        const dz = z - isle.z;
        const dist = Math.hypot(dx, dz) / isle.r;
        // Ragged rim: noise widens and pinches the outline.
        const rim = dist + (fbm(x * 0.22, z * 0.22, seed) - 0.5) * 0.34;
        if (rim > 1) continue;
        const falloff = Math.max(0, 1 - rim * rim);
        const surface =
          isle.top +
          (fbm(x * 0.18, z * 0.18, seed + 11) - 0.5) * 3.8 +
          (fbm(x * 0.07, z * 0.07, seed + 71) - 0.5) * 2.4 -
          falloff * 0.6;
        const top = Math.round(surface);
        const depth = 1 + Math.round(Math.pow(falloff, 0.72) * (6 + fbm(x * 0.15, z * 0.15, seed + 37) * 9));
        const bottom = Math.max(1, top - depth);
        for (let y = bottom; y <= top; y++) {
          const layer = top - y;
          // Dark slate body, a chalk skin, and soft cloudstone shoulders on the
          // rim: the pale stone is what you mine for a bridge.
          let id = BLOCK.SLATE;
          if (layer === 0) id = BLOCK.CHALK;
          else if (layer === 1) id = rng() > 0.35 ? BLOCK.CHALK : BLOCK.SLATE;
          else if (layer <= 3 && rim > 0.55 && rng() > 0.7) id = BLOCK.CHALK;
          if (layer <= 2 && rim > 0.7 && rng() > 0.5) id = BLOCK.CLOUD;
          this.set(x, y, z, id, true);
        }
      }
    }
  }

  decorate(isle, rng) {
    const top = isle.top + 2;
    const around = (angle, radius) => [
      Math.round(isle.x + Math.cos(angle) * radius),
      Math.round(isle.z + Math.sin(angle) * radius),
    ];

    if (isle.kind === 'spire') {
      // The beacon: a leaning chalk tower with an ember lantern, visible from
      // every other island.
      const [bx, bz] = around(0.7, isle.r * 0.55);
      const height = 7;
      for (let k = 0; k < height; k++) {
        this.set(bx + (k > 4 ? 1 : 0), top + k, bz, BLOCK.CHALK, true);
      }
      this.set(bx + 1, top + height, bz, BLOCK.EMBER, true);
      // Four broken pillars in a ring around the landing.
      for (let i = 0; i < 4; i++) {
        const [px, pz] = around(i * 1.57 + 0.4, isle.r * 0.62);
        const h = 2 + Math.floor(rng() * 3);
        for (let k = 0; k < h; k++) this.set(px, top + k, pz, BLOCK.CHALK, true);
      }
    } else if (isle.kind === 'ruin') {
      for (let i = 0; i < 5; i++) {
        const [px, pz] = around(rng() * 6.28, isle.r * (0.3 + rng() * 0.5));
        const h = 1 + Math.floor(rng() * 3);
        for (let k = 0; k < h; k++) this.set(px, top + k, pz, BLOCK.CHALK, true);
        if (rng() > 0.5) this.set(px + 1, top + h - 1, pz, BLOCK.CHALK, true);
      }
      // A toppled lintel lying in the moss.
      const [lx, lz] = around(rng() * 6.28, isle.r * 0.45);
      for (let k = 0; k < 4; k++) this.set(lx + k, top, lz, BLOCK.CHALK, true);
    } else if (isle.kind === 'vents') {
      for (let i = 0; i < 4; i++) {
        const [px, pz] = around(rng() * 6.28, isle.r * (0.25 + rng() * 0.55));
        this.set(px, top, pz, BLOCK.EMBER, true);
        if (rng() > 0.5) this.set(px, top + 1, pz, BLOCK.EMBER, true);
        this.set(px + 1, top, pz, BLOCK.SLATE, true);
      }
    } else if (isle.kind === 'arch') {
      // A gateway: two pillars and one lintel across them.
      const [ax, az] = around(0.9, isle.r * 0.55);
      const bx = ax + 3;
      for (let k = 0; k < 5; k++) {
        this.set(ax, top + k, az, BLOCK.CHALK, true);
        this.set(bx, top + k, az, BLOCK.CHALK, true);
      }
      for (let x = ax; x <= bx; x++) this.set(x, top + 5, az, BLOCK.CHALK, true);
      this.set(ax + 1, top + 6, az, BLOCK.CLOUD, true);
    } else if (isle.kind === 'terrace') {
      const steps = 3;
      for (let s = 0; s < steps; s++) {
        const radius = Math.max(1, Math.round(isle.r * 0.55) - s);
        for (let dx = -radius; dx <= radius; dx++) {
          for (let dz = -radius; dz <= radius; dz++) {
            if (Math.hypot(dx, dz) > radius) continue;
            this.set(isle.x + 4 + dx, top + s, isle.z - 2 + dz, BLOCK.CHALK, true);
          }
        }
      }
    } else if (isle.kind === 'garden') {
      // Cloudstone puffs, a small forest of soft stone: the cheapest blocks to mine.
      for (let i = 0; i < 9; i++) {
        const [px, pz] = around(rng() * 6.28, isle.r * (0.25 + rng() * 0.6));
        const y = top - 1 + Math.floor(rng() * 2);
        this.set(px, y + 1, pz, BLOCK.CLOUD, true);
        if (rng() > 0.6) this.set(px + 1, y + 1, pz, BLOCK.CLOUD, true);
        if (rng() > 0.7) this.set(px, y + 2, pz, BLOCK.CLOUD, true);
      }
    }
  }

  placeCrystal(isle, index, rng) {
    // A short chalk pillar, then the crystal: one cluster of prism blocks.
    const px = isle.x + (index % 2 === 0 ? 2 : -2);
    const pz = isle.z - (index % 3 === 0 ? 2 : 1);
    const baseY = isle.top + 1;
    for (let k = 0; k < 2; k++) this.set(px, baseY + k, pz, BLOCK.CHALK, true);
    const topY = baseY + 2;
    // An uneven spire, so the cluster reads as grown crystal rather than a plus.
    this.set(px, topY, pz, BLOCK.PRISM, true);
    this.set(px, topY + 1, pz, BLOCK.PRISM, true);
    this.set(px, topY + 2, pz, BLOCK.PRISM, true);
    this.set(px + 1, topY + 1, pz, BLOCK.PRISM, true);
    this.set(px - 1, topY, pz + 1, BLOCK.PRISM, true);
    this.crystals.push({ index, x: px, z: pz, y: topY, collected: false, isle });
  }

  // A crest of solid ground above the void is where the run begins.
  spawnPoint() {
    const isle = this.islands[0];
    let y = SIZE_Y - 1;
    while (y > 0 && !this.isSolid(isle.x, y, isle.z)) y--;
    return [isle.x + 0.5, y + 1.02, isle.z + 0.5];
  }

  // Counts solid cells in a box; used by the mesher to skip empty chunks fast.
  chunkIsEmpty(cx, cy, cz) {
    for (let y = cy * CHUNK; y < cy * CHUNK + CHUNK; y++) {
      for (let z = cz * CHUNK; z < cz * CHUNK + CHUNK; z++) {
        for (let x = cx * CHUNK; x < cx * CHUNK + CHUNK; x++) {
          if (this.data[index(x, y, z)] !== 0) return false;
        }
      }
    }
    return true;
  }
}

export function blockName(id) {
  return BLOCKS[id]?.name ?? 'Air';
}
