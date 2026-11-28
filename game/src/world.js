// The voxel world: one floating archipelago, generated from a seed. Blocks live
// in a sparse map keyed by packed coordinates, and every naturally generated
// block is remembered as an anchor for the crumbling rule.
import { AIR, SKYGRASS, LOAM, SLATE, CHALK, CLOUDSTONE, EMBER, RUIN } from './blocks.js';
import { Rng, makeNoise2D } from './random.js';

export const CHUNK = 16;

// How far a block may reach from an island's own rock before the sky lets go of
// it. This one number is the twist: bridges are leases, not property.
export const SAFE_STEPS = 3;

const XZ_OFFSET = 512;
const Y_OFFSET = 128;

// One shard per crystal isle: the run's goal, named once and imported by the
// HUD and the round flow so the count can never drift between them.
export const CRYSTAL_TOTAL = 6;

function columnKey(x, z) {
  return ((x + XZ_OFFSET) << 10) | (z + XZ_OFFSET);
}

export function packKey(x, y, z) {
  return ((x + XZ_OFFSET) << 20) | ((z + XZ_OFFSET) << 10) | (y + Y_OFFSET);
}

export function unpackKey(key) {
  return [
    ((key >>> 20) & 1023) - XZ_OFFSET,
    (key & 1023) - Y_OFFSET,
    ((key >>> 10) & 1023) - XZ_OFFSET,
  ];
}

export function chunkKey(cx, cy, cz) {
  return `${cx},${cy},${cz}`;
}

export class World {
  constructor(seed) {
    this.seed = (seed >>> 0) || 1;
    this.voxels = new Map();
    this.natural = new Set();
    this.dirty = new Set();
    this.islands = [];
    this.allIslands = [];
    this.crystals = [];
    this.spawn = { x: 0.5, y: 6, z: 0.5 };
    // Cached highest solid block per column: the camera and the staged shots
    // ask for it hundreds of times per rebuild, and scanning down from y = 60
    // each time was the one hot loop in world generation.
    this.tops = new Map();
    this.generate();
  }

  get(x, y, z) {
    return this.voxels.get(packKey(x, y, z)) ?? AIR;
  }

  isSolid(x, y, z) {
    return this.voxels.has(packKey(x, y, z));
  }

  set(x, y, z, id) {
    if (x < -500 || x > 500 || z < -500 || z > 500 || y < -120 || y > 300) return;
    const key = packKey(x, y, z);
    if (id === AIR) {
      if (!this.voxels.delete(key)) return;
      this.natural.delete(key);
    } else {
      this.voxels.set(key, id);
    }
    this.tops.delete(columnKey(x, z));
    const cx = Math.floor(x / CHUNK);
    const cy = Math.floor(y / CHUNK);
    const cz = Math.floor(z / CHUNK);
    for (let ax = -1; ax <= 1; ax += 1) {
      for (let ay = -1; ay <= 1; ay += 1) {
        for (let az = -1; az <= 1; az += 1) {
          this.dirty.add(chunkKey(cx + ax, cy + ay, cz + az));
        }
      }
    }
  }

  setNatural(x, y, z, id) {
    this.set(x, y, z, id);
    this.natural.add(packKey(x, y, z));
  }

  // Highest solid block in a column, or null. Cached until the column changes.
  topAt(x, z) {
    const ck = columnKey(x, z);
    const cached = this.tops.get(ck);
    if (cached !== undefined) return cached;
    let found = null;
    for (let y = 60; y >= -40; y -= 1) {
      if (this.isSolid(x, y, z)) {
        found = y;
        break;
      }
    }
    this.tops.set(ck, found);
    return found;
  }

  // Clear sky above a column for `height` blocks: used when dressing plazas so
  // a plinth is never swallowed by an island's own ruins.
  clearColumn(x, z, fromY, height) {
    for (let y = fromY; y < fromY + height; y += 1) {
      if (this.get(x, y, z) !== AIR) this.set(x, y, z, AIR);
    }
  }

  // True when a column sits on the brittle outer rim of an island.
  isRim(x, z) {
    for (const island of this.islands) {
      if (island.kind === 'stone') continue;
      const d = Math.hypot(x - island.cx, z - island.cz);
      if (d > island.r * 0.68) return true;
    }
    return false;
  }

  generate() {
    const rng = new Rng(this.seed ^ 0x9e3779b9);
    const specs = [];
    const home = {
      kind: 'home',
      name: 'Hearth Rock',
      cx: 0,
      cz: 0,
      r: 11.5,
      top: 0,
      depth: 10,
      seed: rng.int(1, 1000000000),
    };
    specs.push(home);

    const count = CRYSTAL_TOTAL;
    const startAngle = rng.range(0, Math.PI * 2);
    for (let i = 0; i < count; i += 1) {
      const angle = startAngle + (i * Math.PI * 2) / count + rng.range(-0.13, 0.13);
      const dist = rng.range(32, 36.5);
      const cx = Math.round(Math.cos(angle) * dist);
      const cz = Math.round(Math.sin(angle) * dist);
      const r = rng.range(6.6, 8.7);
      const top = rng.int(-7, 7);
      specs.push({
        kind: 'crystal',
        name: `Isle ${i + 1}`,
        cx,
        cz,
        r,
        top,
        depth: 9,
        crystal: i,
        distance: dist,
        angle,
        seed: rng.int(1, 1000000000),
      });

      // A worn waystone between the home island and the crystal isle.
      const t = rng.range(0.5, 0.6);
      specs.push({
        kind: 'stone',
        name: 'Waystone',
        cx: Math.round(cx * t),
        cz: Math.round(cz * t),
        r: rng.range(2.1, 2.9),
        top: Math.round(top * t) + rng.int(-1, 1),
        depth: 4,
        seed: rng.int(1, 1000000000),
      });
    }

    this.islands = specs.filter((s) => s.kind !== 'stone');
    this.allIslands = specs;
    for (const spec of specs) this.buildIsland(spec, new Rng(spec.seed));

    // A pedestal and a shard on every crystal isle.
    for (const spec of specs) {
      if (spec.kind !== 'crystal') continue;
      const base = this.topAt(spec.cx, spec.cz);
      if (base === null) continue;
      // Clear a little plaza around the plinth so nothing crowds the shard.
      for (let dx = -3; dx <= 3; dx += 1) {
        for (let dz = -3; dz <= 3; dz += 1) {
          if (Math.hypot(dx, dz) > 2.6) continue;
          this.clearColumn(spec.cx + dx, spec.cz + dz, base + 1, 7);
        }
      }
      this.setNatural(spec.cx, base, spec.cz, CHALK);
      this.setNatural(spec.cx, base + 1, spec.cz, CHALK);
      this.setNatural(spec.cx, base + 2, spec.cz, CHALK);
      this.crystals.push({
        index: spec.crystal,
        taken: false,
        x: spec.cx + 0.5,
        y: base + 3.45,
        z: spec.cz + 0.5,
        island: spec,
      });
      spec.pedestal = { x: spec.cx, y: base + 2, z: spec.cz };
    }

    this.dressHomeIsland(home);
  }

  buildIsland(spec, rng) {
    const { cx, cz, r, top, depth } = spec;
    const noise = makeNoise2D(spec.seed);
    const phaseA = rng.range(0, Math.PI * 2);
    const phaseB = rng.range(0, Math.PI * 2);
    const edge = (a) => 1 + 0.085 * Math.sin(a * 3 + phaseA) + 0.055 * Math.sin(a * 5 + phaseB);
    const reach = Math.ceil(r * 1.25);
    const surface = new Map();

    for (let dx = -reach; dx <= reach; dx += 1) {
      for (let dz = -reach; dz <= reach; dz += 1) {
        const d = Math.hypot(dx, dz);
        const a = Math.atan2(dz, dx);
        const edgeR = r * edge(a);
        if (d > edgeR) continue;
        const fall = 1 - d / edgeR;
        const bump = noise(dx * 0.4 + 13.7, dz * 0.4 - 5.1);
        const surf = top + Math.round(bump * 1.8 * Math.min(1, fall * 2.6));
        const thick = Math.max(1, Math.round(Math.pow(fall, 0.58) * depth + 1));
        for (let k = 0; k < thick; k += 1) {
          let id = SLATE;
          if (k === 0) id = SKYGRASS;
          else if (k <= 2) id = LOAM;
          if (k === thick - 1 && k > 2 && rng.chance(0.09)) id = CLOUDSTONE;
          this.setNatural(cx + dx, surf - k, cz + dz, id);
        }
        surface.set(`${cx + dx},${cz + dz}`, surf);
      }
    }

    // Hanging spires beneath the body.
    const spikes = rng.int(2, 4);
    for (let i = 0; i < spikes; i += 1) {
      const ang = rng.range(0, Math.PI * 2);
      const dist = rng.range(0, r * 0.42);
      const x = cx + Math.round(Math.cos(ang) * dist);
      const z = cz + Math.round(Math.sin(ang) * dist);
      const surf = surface.get(`${x},${z}`);
      if (surf === undefined) continue;
      const thick = Math.max(1, Math.round(Math.pow(1 - dist / r, 0.58) * depth + 1));
      const bottom = surf - thick;
      const len = rng.int(1, 3);
      for (let k = 1; k <= len; k += 1) {
        this.setNatural(x, bottom - k, z, k === len ? CLOUDSTONE : SLATE);
      }
    }

    const placeOnSurface = (distMin, distMax) => {
      const ang = rng.range(0, Math.PI * 2);
      const dist = rng.range(r * distMin, r * distMax);
      const x = cx + Math.round(Math.cos(ang) * dist);
      const z = cz + Math.round(Math.sin(ang) * dist);
      return { x, z, surf: surface.get(`${x},${z}`) };
    };

    // Chalk ruins: the archipelago had builders once.
    if (spec.kind !== 'stone' && rng.chance(spec.kind === 'home' ? 1 : 0.6)) {
      const pillars = rng.int(2, 4);
      for (let i = 0; i < pillars; i += 1) {
        const spot = placeOnSurface(0.32, 0.66);
        if (spot.surf === undefined) continue;
        const h = rng.int(2, 4);
        for (let k = 1; k <= h; k += 1) this.setNatural(spot.x, spot.surf + k, spot.z, CHALK);
        if (rng.chance(0.55)) this.setNatural(spot.x, spot.surf + h + 1, spot.z, RUIN);
      }
    }

    // Warm ember seams in the rock.
    if (spec.kind !== 'stone' && rng.chance(0.75)) {
      const spot = placeOnSurface(0.4, 0.8);
      if (spot.surf !== undefined) {
        let x = spot.x;
        for (let i = 0; i < 3; i += 1) {
          this.setNatural(x, spot.surf, spot.z, EMBER);
          x += rng.chance(0.5) ? 1 : -1;
        }
      }
    }

    // Tiny grassy floes drifting under the shore: footholds and landmarks, not
    // clutter in the eye line.
    const pebbles = spec.kind === 'home' ? 3 : rng.int(1, 2);
    for (let i = 0; i < pebbles; i += 1) {
      const ang = rng.range(0, Math.PI * 2);
      const dist = r + rng.range(3, 7);
      const x = cx + Math.round(Math.cos(ang) * dist);
      const z = cz + Math.round(Math.sin(ang) * dist);
      const y = top - rng.int(3, 7);
      this.setNatural(x, y, z, SLATE);
      this.setNatural(x, y - 1, z, CLOUDSTONE);
      this.setNatural(x, y + 1, z, SKYGRASS);
      const lean = rng.chance(0.5) ? [1, 0] : [0, 1];
      const lx = x + (rng.chance(0.5) ? lean[0] : -lean[0]);
      const lz = z + (rng.chance(0.5) ? lean[1] : -lean[1]);
      this.setNatural(lx, y, lz, SLATE);
    }
  }

  // Every island remembers whether its crust has already been broken: the
  // outer rim is brittle, and a hole there shakes loose what is left of it.
  dressHomeIsland(home) {
    const y = this.topAt(0, 0);
    if (y === null) {
      this.spawn = { x: 0.5, y: 8, z: 0.5 };
      return;
    }

    // Clear ruins and stray chalk around the landing so the first look outward
    // is open sky, not a wall of somebody else's masonry.
    for (let dx = -6; dx <= 6; dx += 1) {
      for (let dz = -6; dz <= 6; dz += 1) {
        if (Math.hypot(dx, dz) > 6.2) continue;
        for (let yy = y + 1; yy <= y + 8; yy += 1) {
          const id = this.get(dx, yy, dz);
          if (id === CHALK || id === RUIN) this.set(dx, yy, dz, AIR);
        }
      }
    }
    // Cut the landing flat rather than painting chalk over a bumpy crust: the
    // first steps of a run should never be a one-block wall, and a level pad
    // reads as a place someone prepared for you.
    for (let dx = -2; dx <= 2; dx += 1) {
      for (let dz = -2; dz <= 2; dz += 1) {
        if (Math.hypot(dx, dz) > 2.6) continue;
        this.clearColumn(dx, dz, y + 1, 8);
        for (let yy = y - 1; yy >= y - 3; yy -= 1) {
          if (this.get(dx, yy, dz) === AIR) this.setNatural(dx, yy, dz, CHALK);
        }
        this.setNatural(dx, y, dz, CHALK);
      }
    }
    this.setNatural(0, y, 0, EMBER);

    // A real arch off the landing ring: two posts, a lintel, open in the middle.
    const archZ = -7;
    const postY = [];
    for (const px of [-2, 2]) {
      const gy = this.topAt(px, archZ) ?? y;
      for (let k = 1; k <= 3; k += 1) this.setNatural(px, gy + k, archZ, CHALK);
      postY.push(gy);
    }
    const lintelY = Math.max(...postY) + 4;
    for (let px = -2; px <= 2; px += 1) this.setNatural(px, lintelY, archZ, CHALK);
    this.setNatural(0, lintelY + 1, archZ, RUIN);
    this.setNatural(-3, lintelY, archZ, RUIN);
    this.setNatural(3, lintelY, archZ, RUIN);
    this.setNatural(-1, y + 1, 4, EMBER);
    this.setNatural(1, y + 1, 4, EMBER);
    this.spawn = { x: 0.5, y: y + 2.2, z: 0.5 };
  }
}
