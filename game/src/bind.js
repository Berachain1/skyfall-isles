// The twist, in one place.
//
// A block you place lives only if island rock is within three cells of it. Past
// that it is LOOSE: it glows amber, ticks, shakes, and after LOOSE_LIFE seconds
// it comes away and drops into the sky. Loose blocks are taken out of the chunk
// mesh (mesh.js skips them) and drawn on their own so they can pulse and fall.
//
// Because the test is against generated rock only — never against other placed
// blocks — a bridge is always a lease with a three-block head start at either
// end. Mining the rim rock a bridge leans on can let the whole thing go.

import { BIND_RADIUS, index } from './world.js';
import { BLOCKS } from './blocks.js';

export const LOOSE_LIFE = 5.5;

export class Binding {
  constructor(world, hooks = {}) {
    this.world = world;
    this.hooks = hooks;
    this.loose = new Map();
    this.falling = [];
    this.totalLoose = 0;
    this.collapsed = 0;
  }

  reset() {
    this.loose.clear();
    this.falling.length = 0;
    this.totalLoose = 0;
    this.collapsed = 0;
  }

  // Would a block placed here be held by an island?
  wouldBind(x, y, z) {
    return this.world.hasAnchorNear(x, y, z, BIND_RADIUS);
  }

  place(x, y, z, id) {
    const bound = this.wouldBind(x, y, z);
    this.world.set(x, y, z, id, false);
    if (!bound) this.makeLoose(x, y, z, id);
    return bound;
  }

  makeLoose(x, y, z, id) {
    const key = this.key(x, y, z);
    if (this.loose.has(key)) return;
    this.loose.set(key, {
      key,
      x,
      y,
      z,
      id,
      age: 0,
      life: LOOSE_LIFE,
      phase: (x * 3.1 + z * 1.7 + y) % 6.28,
      nextTick: 0.45,
    });
    this.world.loose.add(this.worldKey(x, y, z));
    this.world.markDirty(x, y, z);
    this.totalLoose++;
    this.hooks.onLoose?.(x, y, z);
  }

  // Called when the player mines a loose block before it falls.
  mined(x, y, z) {
    const key = this.key(x, y, z);
    if (!this.loose.has(key)) return false;
    this.loose.delete(key);
    this.world.loose.delete(this.worldKey(x, y, z));
    this.world.markDirty(x, y, z);
    return true;
  }

  // Island rock was removed. Anything placed nearby that was leaning on it now
  // has less than a handhold and starts its countdown.
  rockRemoved(x, y, z) {
    const radius = BIND_RADIUS + 1;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const px = x + dx;
          const py = y + dy;
          const pz = z + dz;
          if (!this.world.isSolid(px, py, pz)) continue;
          if (this.world.isAnchor(px, py, pz)) continue;
          if (this.world.isLoose(px, py, pz)) continue;
          if (!this.world.hasAnchorNear(px, py, pz, BIND_RADIUS)) {
            this.makeLoose(px, py, pz, this.world.get(px, py, pz));
          }
        }
      }
    }
  }

  update(dt) {
    const falling = this.falling;
    for (let i = falling.length - 1; i >= 0; i--) {
      const block = falling[i];
      block.life += dt;
      block.vel[1] -= 24 * dt;
      block.pos[0] += block.vel[0] * dt;
      block.pos[1] += block.vel[1] * dt;
      block.pos[2] += block.vel[2] * dt;
      block.spin += dt * block.spinSpeed;
      if (block.pos[1] < -40 || block.life > 8) falling.splice(i, 1);
    }

    for (const block of [...this.loose.values()]) {
      block.age += dt;
      block.nextTick -= dt;
      if (block.nextTick <= 0) {
        const urgency = Math.min(1, block.age / block.life);
        this.hooks.onTick?.(block.x, block.y, block.z, urgency);
        block.nextTick = Math.max(0.09, 0.44 - urgency * 0.34);
      }
      if (block.age >= block.life) this.collapse(block);
    }
  }

  collapse(block) {
    this.loose.delete(block.key);
    this.world.loose.delete(this.worldKey(block.x, block.y, block.z));
    // A falling block is no longer in the way.
    if (this.world.get(block.x, block.y, block.z) === block.id) {
      this.world.set(block.x, block.y, block.z, 0, false);
    }
    this.world.markDirty(block.x, block.y, block.z);
    this.falling.push({
      id: block.id,
      pos: [block.x + 0.5, block.y + 0.5, block.z + 0.5],
      vel: [(Math.random() - 0.5) * 0.8, -1.2, (Math.random() - 0.5) * 0.8],
      spin: Math.random() * 0.5,
      spinSpeed: 0.6 + Math.random() * 1.6,
      life: 0,
    });
    this.collapsed++;
    this.hooks.onCollapse?.(block.x, block.y, block.z, block.id);
  }

  // How close the nearest loose block is, for the HUD's warning.
  danger(playerPos) {
    let nearest = Infinity;
    let remaining = 0;
    for (const block of this.loose.values()) {
      const distance = Math.hypot(block.x + 0.5 - playerPos[0], block.y + 0.5 - playerPos[1], block.z + 0.5 - playerPos[2]);
      if (distance < nearest) {
        nearest = distance;
        remaining = block.life - block.age;
      }
    }
    return { distance: nearest, remaining, count: this.loose.size };
  }

  blockAt(x, y, z) {
    return this.loose.get(this.key(x, y, z));
  }

  key(x, y, z) {
    return index(x, y, z);
  }

  worldKey(x, y, z) {
    return index(x, y, z);
  }

  looseList() {
    return [...this.loose.values()].map((block) => ({ ...block, id: BLOCKS[block.id] ? block.id : 1 }));
  }
}
