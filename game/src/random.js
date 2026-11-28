// Small deterministic random helpers. Every world is generated from one integer
// seed, so a layout can be replayed exactly (and staged for screenshots).

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Rng {
  constructor(seed) {
    this.next = mulberry32(seed ?? 1);
  }
  range(min, max) {
    return min + this.next() * (max - min);
  }
  int(min, max) {
    return Math.floor(this.range(min, max + 1));
  }
  pick(list) {
    return list[this.int(0, list.length - 1)];
  }
  chance(p) {
    return this.next() < p;
  }
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;

// Frame-rate independent easing: the share of the remaining gap to close in dt
// seconds at a given rate. Used by every smoothed value (look, bob, shake).
export const approach = (dt, rate) => 1 - Math.exp(-Math.max(0, rate) * Math.max(0, dt));

// A short, stable hash of a small integer triple, in [0, 1). The renderer uses
// it for per-block and per-crystal jitter that stays identical between runs.
export function hash3(x, y, z) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Smooth, seeded 2D value noise in [-1, 1]: used for island silhouettes and
// surface undulation so no two columns agree.
export function makeNoise2D(seed) {
  const rand = mulberry32(seed);
  const size = 256;
  const table = new Float32Array(size * size);
  for (let i = 0; i < table.length; i += 1) table[i] = rand() * 2 - 1;
  const at = (x, y) => table[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
  return function noise(x, y) {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = lerp(at(x0, y0), at(x0 + 1, y0), sx);
    const b = lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), sx);
    return lerp(a, b, sy);
  };
}
