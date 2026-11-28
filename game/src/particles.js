// A small pool of soft billboards: rock dust when a block breaks, amber sparks
// where loose stone is about to give, and a slow drift of light around crystals.

export class Particles {
  constructor(limit = 520) {
    this.limit = limit;
    this.list = [];
    this.buffer = [];
  }

  add(x, y, z, color, { count = 1, spread = 2.4, rise = 1.6, size = 0.35, life = 0.8, gravity = 12 } = {}) {
    for (let i = 0; i < count; i++) {
      if (this.list.length >= this.limit) break;
      this.list.push({
        pos: [x, y, z],
        vel: [
          (Math.random() - 0.5) * spread,
          Math.random() * rise,
          (Math.random() - 0.5) * spread,
        ],
        color,
        size: size * (0.6 + Math.random() * 0.9),
        life: 0,
        maxLife: life * (0.6 + Math.random() * 0.7),
        gravity,
      });
    }
  }

  burst(x, y, z, color, count = 14) {
    this.add(x, y, z, color, { count, spread: 3.6, rise: 2.2, size: 0.42, life: 0.9 });
  }

  sparkle(x, y, z, color) {
    this.add(x, y, z, color, { count: 1, spread: 0.5, rise: 0.9, size: 0.45, life: 1.4, gravity: -0.4 });
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.life += dt;
      p.vel[1] -= p.gravity * dt;
      p.pos[0] += p.vel[0] * dt;
      p.pos[1] += p.vel[1] * dt;
      p.pos[2] += p.vel[2] * dt;
      if (p.life >= p.maxLife) this.list.splice(i, 1);
    }
  }

  active() {
    this.buffer.length = 0;
    for (const p of this.list) {
      const fade = 1 - p.life / p.maxLife;
      this.buffer.push({
        pos: p.pos,
        color: p.color,
        alpha: Math.max(0, fade),
        size: p.size,
      });
    }
    return this.buffer;
  }

  clear() {
    this.list.length = 0;
    this.buffer.length = 0;
  }
}

export function hexColor(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
