// The body: a simple axis-aligned box with first-person controls. Gravity is
// heavy on purpose, so a missed block is an honest mistake, and the jump clears
// exactly one block — never two.

import { VOID_Y } from './world.js';

const GRAVITY = 27;
const JUMP = 8.7;
const WALK = 4.7;
const SPRINT = 7.0;
const HALF = 0.32;
const HEIGHT = 1.78;
const EYE = 1.6;

export class Player {
  constructor(world) {
    this.world = world;
    this.pos = [0, 0, 0];
    this.vel = [0, 0, 0];
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
    this.coyote = 0;
    this.bob = 0;
    this.bobPhase = 0;
    this.walked = 0;
    this.landedThisFrame = false;
    this.spawn(world.spawnPoint());
  }

  spawn(point) {
    this.pos = [point[0], point[1], point[2]];
    this.vel = [0, 0, 0];
    this.onGround = false;
    this.walked = 0;
  }

  eyePosition() {
    return [this.pos[0], this.pos[1] + EYE + this.bob, this.pos[2]];
  }

  look(dx, dy, sensitivity = 0.0022) {
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    const limit = Math.PI / 2 - 0.02;
    this.pitch = Math.max(-limit, Math.min(limit, this.pitch));
  }

  solidAtCell(x, y, z) {
    return this.world.isSolid(x, y, z);
  }

  boxCollides(pos) {
    const minX = Math.floor(pos[0] - HALF + 0.0001);
    const maxX = Math.floor(pos[0] + HALF - 0.0001);
    const minY = Math.floor(pos[1] + 0.0001);
    const maxY = Math.floor(pos[1] + HEIGHT - 0.0001);
    const minZ = Math.floor(pos[2] - HALF + 0.0001);
    const maxZ = Math.floor(pos[2] + HALF - 0.0001);
    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          if (this.solidAtCell(x, y, z)) return true;
        }
      }
    }
    return false;
  }

  // Stops the box against whatever it just entered, on one axis only.
  resolve(axis, direction) {
    const pos = this.pos;
    const minX = Math.floor(pos[0] - HALF + 0.0001);
    const maxX = Math.floor(pos[0] + HALF - 0.0001);
    const minY = Math.floor(pos[1] + 0.0001);
    const maxY = Math.floor(pos[1] + HEIGHT - 0.0001);
    const minZ = Math.floor(pos[2] - HALF + 0.0001);
    const maxZ = Math.floor(pos[2] + HALF - 0.0001);
    let limit = direction > 0 ? Infinity : -Infinity;
    let hit = false;
    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          if (!this.solidAtCell(x, y, z)) continue;
          hit = true;
          const cell = axis === 0 ? x : axis === 1 ? y : z;
          if (direction > 0) limit = Math.min(limit, cell);
          else limit = Math.max(limit, cell + 1);
        }
      }
    }
    if (!hit) return false;
    const pad = 0.0005;
    if (axis === 1) {
      pos[1] = direction > 0 ? limit - HEIGHT - pad : limit + pad;
    } else {
      pos[axis] = direction > 0 ? limit - HALF - pad : limit + HALF + pad;
    }
    return true;
  }

  update(dt, input) {
    this.landedThisFrame = false;
    const forward = input.forward ? 1 : 0;
    const back = input.back ? 1 : 0;
    const left = input.left ? 1 : 0;
    const right = input.right ? 1 : 0;
    const wishX = right - left;
    const wishZ = forward - back;
    const length = Math.hypot(wishX, wishZ) || 1;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // Camera looks down -Z at yaw 0: forward is (-sin, -cos), right is (cos, -sin).
    const dirX = (-sin * wishZ + cos * wishX) / length;
    const dirZ = (-cos * wishZ - sin * wishX) / length;
    const moving = wishX !== 0 || wishZ !== 0;
    const speed = input.sprint ? SPRINT : WALK;
    const targetX = moving ? dirX * speed : 0;
    const targetZ = moving ? dirZ * speed : 0;
    const accel = this.onGround ? 16 : 4.2;
    const blend = Math.min(1, accel * dt);
    this.vel[0] += (targetX - this.vel[0]) * blend;
    this.vel[2] += (targetZ - this.vel[2]) * blend;

    if (this.coyote > 0) this.coyote -= dt;
    if (input.jump && (this.onGround || this.coyote > 0)) {
      this.vel[1] = JUMP;
      this.onGround = false;
      this.coyote = 0;
      input.jump = false;
      this.jumped = true;
    } else {
      this.jumped = false;
    }

    this.vel[1] -= GRAVITY * dt;
    this.vel[1] = Math.max(this.vel[1], -54);

    const wasGround = this.onGround;
    this.pos[0] += this.vel[0] * dt;
    if (this.boxCollides(this.pos)) {
      this.resolve(0, this.vel[0]);
      this.vel[0] = 0;
    }
    this.pos[2] += this.vel[2] * dt;
    if (this.boxCollides(this.pos)) {
      this.resolve(2, this.vel[2]);
      this.vel[2] = 0;
    }
    this.pos[1] += this.vel[1] * dt;
    if (this.boxCollides(this.pos)) {
      const downward = this.vel[1] < 0;
      this.resolve(1, this.vel[1]);
      if (downward) {
        if (!wasGround && this.vel[1] < -8) this.landedThisFrame = true;
        this.onGround = true;
        this.coyote = 0.11;
      }
      this.vel[1] = 0;
    } else {
      this.onGround = false;
    }

    // A gentle check for standing exactly on the lip of a block.
    if (!this.onGround && this.vel[1] <= 0) {
      const probe = [this.pos[0], this.pos[1] - 0.02, this.pos[2]];
      if (this.boxCollides(probe)) {
        this.onGround = true;
        this.coyote = 0.11;
      }
    }

    const horizontal = Math.hypot(this.vel[0], this.vel[2]);
    this.walked += horizontal * dt;
    if (this.onGround) {
      this.bobPhase += horizontal * dt * 2.1;
      this.bob = Math.sin(this.bobPhase * Math.PI) * Math.min(0.055, horizontal * 0.012);
    } else {
      this.bob += (0 - this.bob) * Math.min(1, dt * 6);
    }
  }

  inVoid() {
    return this.pos[1] < VOID_Y;
  }
}

export { HALF, HEIGHT, EYE };
