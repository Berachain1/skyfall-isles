// First-person body: a rounded-off box that walks the voxel world, bites into
// blocks with a ray and carries the camera through the leap.
import * as THREE from '../vendor/three.min.js';
import { approach } from './random.js';

const HALF = 0.3;
const HEIGHT = 1.8;
const EYE = 1.62;
const GRAVITY = 27;
const JUMP = 8.5;
const WALK = 5.1;
const SPRINT = 7.7;
const TERMINAL = -56;
const EPS = 0.0015;

export class Player {
  constructor(world) {
    this.pos = new THREE.Vector3(0.5, 8, 0.5);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
    this.groundGrace = 0;
    this.bob = 0;
    this.bobPhase = 0;
    // Read once per frame by the round flow: the body reports what just happened
    // so the game can answer with a sound and a puff of dust.
    this.justJumped = false;
    this.justLanded = false;
    this.landImpact = 0;
    this.wasGrounded = false;
    this.spawn(world);
  }

  spawn(world) {
    this.pos.set(world.spawn.x, world.spawn.y, world.spawn.z);
    this.vel.set(0, 0, 0);
    this.onGround = false;
    this.groundGrace = 0;
    this.bob = 0;
    this.pitch = -0.08;
    this.justJumped = false;
    this.justLanded = false;
    this.landImpact = 0;
    this.wasGrounded = false;
  }

  placeAt(x, y, z, yaw, pitch) {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = pitch;
    this.onGround = true;
  }

  eye(out = new THREE.Vector3()) {
    return out.set(this.pos.x, this.pos.y + EYE + this.bob, this.pos.z);
  }

  lookDir(out = new THREE.Vector3()) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  bounds() {
    return {
      minX: this.pos.x - HALF,
      maxX: this.pos.x + HALF,
      minY: this.pos.y,
      maxY: this.pos.y + HEIGHT,
      minZ: this.pos.z - HALF,
      maxZ: this.pos.z + HALF,
    };
  }

  overlapsVoxel(x, y, z) {
    const b = this.bounds();
    return (
      b.minX < x + 1 && b.maxX > x && b.minY < y + 1 && b.maxY > y && b.minZ < z + 1 && b.maxZ > z
    );
  }

  _collides(world) {
    const b = this.bounds();
    const x0 = Math.floor(b.minX + 1e-4);
    const x1 = Math.floor(b.maxX - 1e-4);
    const y0 = Math.floor(b.minY + 1e-4);
    const y1 = Math.floor(b.maxY - 1e-4);
    const z0 = Math.floor(b.minZ + 1e-4);
    const z1 = Math.floor(b.maxZ - 1e-4);
    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y <= y1; y += 1) {
        for (let z = z0; z <= z1; z += 1) {
          if (world.isSolid(x, y, z)) return true;
        }
      }
    }
    return false;
  }

  // Returns true when the move was stopped by a block.
  _moveAxis(world, axis, amount) {
    if (amount === 0) return false;
    this.pos.setComponent(axis, this.pos.getComponent(axis) + amount);
    const b = this.bounds();
    const x0 = Math.floor(b.minX + 1e-4);
    const x1 = Math.floor(b.maxX - 1e-4);
    const y0 = Math.floor(b.minY + 1e-4);
    const y1 = Math.floor(b.maxY - 1e-4);
    const z0 = Math.floor(b.minZ + 1e-4);
    const z1 = Math.floor(b.maxZ - 1e-4);
    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y <= y1; y += 1) {
        for (let z = z0; z <= z1; z += 1) {
          if (!world.isSolid(x, y, z)) continue;
          if (axis === 0) {
            this.pos.x = amount > 0 ? x - HALF - EPS : x + 1 + HALF + EPS;
          } else if (axis === 1) {
            this.pos.y = amount > 0 ? y - HEIGHT - EPS : y + 1 + EPS;
            if (amount < 0) {
              this.onGround = true;
              this.groundGrace = 0.11;
            }
          } else {
            this.pos.z = amount > 0 ? z - HALF - EPS : z + 1 + HALF + EPS;
          }
          this.vel.setComponent(axis, 0);
          return true;
        }
      }
    }
    return false;
  }

  // The islands' crust steps up a block at a time. Without this, every lip is a
  // wall you have to jump; with it, a walk over broken ground stays a walk. It
  // only fires for a single-block ledge with clear headroom and ground behind.
  _stepUp(world, axis, amount) {
    const dir = Math.sign(amount);
    if (dir === 0) return false;
    const feet = Math.floor(this.pos.y + EPS);
    const aheadX = Math.floor(this.pos.x + (axis === 0 ? dir * (HALF + 0.05) : 0));
    const aheadZ = Math.floor(this.pos.z + (axis === 2 ? dir * (HALF + 0.05) : 0));
    if (!world.isSolid(aheadX, feet, aheadZ)) return false;
    if (world.isSolid(aheadX, feet + 1, aheadZ) || world.isSolid(aheadX, feet + 2, aheadZ)) return false;
    if (!world.isSolid(aheadX, feet - 1, aheadZ)) return false;
    const startY = this.pos.y;
    const startPos = this.pos.getComponent(axis);
    this.pos.y = feet + 1 + EPS;
    this.pos.setComponent(axis, startPos + amount);
    if (this._collides(world)) {
      this.pos.y = startY;
      this.pos.setComponent(axis, startPos);
      return false;
    }
    this.onGround = true;
    this.groundGrace = 0.11;
    return true;
  }

  update(dt, input, world) {
    const forward = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    const strafe = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);

    let dx = -sin * forward + cos * strafe;
    let dz = -cos * forward - sin * strafe;
    const len = Math.hypot(dx, dz);
    if (len > 0.0001) {
      dx /= len;
      dz /= len;
    }

    this.justJumped = false;
    this.justLanded = false;

    const speed = input.sprint ? SPRINT : WALK;
    const accel = this.onGround ? 15 : 4.5;
    const blend = approach(dt, accel);
    this.vel.x += (dx * speed - this.vel.x) * blend;
    this.vel.z += (dz * speed - this.vel.z) * blend;

    if (this.onGround) this.groundGrace = 0.11;
    else this.groundGrace = Math.max(0, this.groundGrace - dt);

    if (input.jump && (this.onGround || this.groundGrace > 0)) {
      this.vel.y = JUMP;
      this.onGround = false;
      this.groundGrace = 0;
      this.justJumped = true;
    }

    this.vel.y = Math.max(TERMINAL, this.vel.y - GRAVITY * dt);

    const motion = Math.hypot(this.vel.x, this.vel.z) + Math.abs(this.vel.y);
    const steps = Math.max(1, Math.min(24, Math.ceil((motion * dt) / 0.14)));
    const sdt = dt / steps;
    const fallingSpeed = Math.max(0, -this.vel.y);
    this.onGround = false;
    for (let i = 0; i < steps; i += 1) {
      this._moveAxis(world, 1, this.vel.y * sdt);
      const stepX = this.vel.x * sdt;
      const stepZ = this.vel.z * sdt;
      const hitX = this._moveAxis(world, 0, stepX);
      if (hitX && (this.onGround || this.groundGrace > 0)) this._stepUp(world, 0, stepX);
      const hitZ = this._moveAxis(world, 2, stepZ);
      if (hitZ && (this.onGround || this.groundGrace > 0)) this._stepUp(world, 2, stepZ);
    }

    // A touchdown is worth a thud and a ring of dust; the harder the fall, the
    // bigger both are.
    if (this.onGround && !this.wasGrounded) {
      this.justLanded = true;
      this.landImpact = Math.min(1, fallingSpeed / 24);
    }
    this.wasGrounded = this.onGround;

    const horizontal = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && horizontal > 0.4) {
      this.bobPhase += dt * (input.sprint ? 13 : 9.4);
      this.bob = Math.sin(this.bobPhase) * 0.045;
    } else {
      this.bob *= Math.max(0, 1 - dt * 8);
    }
  }

  // True while the body is more than a block above anything solid: the round
  // flow uses it to warn about a long drop without waiting for the fall.
  overVoid(world) {
    const x = Math.floor(this.pos.x);
    const z = Math.floor(this.pos.z);
    return world.topAt(x, z) === null;
  }

  // Amanatides & Woo voxel walk: returns the first solid block and the face it
  // was entered through.
  raycast(world, maxDist = 6.5) {
    const origin = this.eye();
    const dir = this.lookDir();
    let x = Math.floor(origin.x);
    let y = Math.floor(origin.y);
    let z = Math.floor(origin.z);
    const stepX = dir.x > 0 ? 1 : dir.x < 0 ? -1 : 0;
    const stepY = dir.y > 0 ? 1 : dir.y < 0 ? -1 : 0;
    const stepZ = dir.z > 0 ? 1 : dir.z < 0 ? -1 : 0;
    const tDeltaX = stepX === 0 ? Infinity : Math.abs(1 / dir.x);
    const tDeltaY = stepY === 0 ? Infinity : Math.abs(1 / dir.y);
    const tDeltaZ = stepZ === 0 ? Infinity : Math.abs(1 / dir.z);
    let tMaxX =
      stepX === 0 ? Infinity : stepX > 0 ? (x + 1 - origin.x) / dir.x : (x - origin.x) / dir.x;
    let tMaxY =
      stepY === 0 ? Infinity : stepY > 0 ? (y + 1 - origin.y) / dir.y : (y - origin.y) / dir.y;
    let tMaxZ =
      stepZ === 0 ? Infinity : stepZ > 0 ? (z + 1 - origin.z) / dir.z : (z - origin.z) / dir.z;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    let t = 0;
    for (let i = 0; i < 160; i += 1) {
      if (world.isSolid(x, y, z)) {
        return {
          x,
          y,
          z,
          nx,
          ny,
          nz,
          dist: t,
          px: origin.x + dir.x * t,
          py: origin.y + dir.y * t,
          pz: origin.z + dir.z * t,
        };
      }
      if (tMaxX <= tMaxY && tMaxX <= tMaxZ) {
        x += stepX;
        t = tMaxX;
        tMaxX += tDeltaX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else if (tMaxY <= tMaxZ) {
        y += stepY;
        t = tMaxY;
        tMaxY += tDeltaY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        z += stepZ;
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
      if (t > maxDist) return null;
    }
    return null;
  }
}
