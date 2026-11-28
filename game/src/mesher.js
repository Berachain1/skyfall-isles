// Turns the voxel map into chunk meshes. Only faces that touch air are emitted,
// with a painted tile per face and per-vertex ambient occlusion baked into the
// vertex colours, which is what gives the islands their soft carved look.
import * as THREE from '../vendor/three.min.js';
import { blockGrain, faceTile, tileRect } from './blocks.js';
import { CHUNK, packKey } from './world.js';

// The atlas never changes at run time, so each tile's UV rectangle is measured
// once and handed out from this table on every face that uses it.
const RECT_CACHE = new Map();
function rectFor(tile) {
  let rect = RECT_CACHE.get(tile);
  if (!rect) {
    rect = tileRect(tile);
    RECT_CACHE.set(tile, rect);
  }
  return rect;
}

const FACES = [
  {
    dir: [1, 0, 0],
    shade: 0.88,
    corners: [
      { c: [1, 0, 1], uv: [0, 0] },
      { c: [1, 0, 0], uv: [1, 0] },
      { c: [1, 1, 0], uv: [1, 1] },
      { c: [1, 1, 1], uv: [0, 1] },
    ],
  },
  {
    dir: [-1, 0, 0],
    shade: 0.88,
    corners: [
      { c: [0, 0, 0], uv: [0, 0] },
      { c: [0, 0, 1], uv: [1, 0] },
      { c: [0, 1, 1], uv: [1, 1] },
      { c: [0, 1, 0], uv: [0, 1] },
    ],
  },
  {
    dir: [0, 1, 0],
    shade: 1.0,
    corners: [
      { c: [0, 1, 1], uv: [0, 0] },
      { c: [1, 1, 1], uv: [1, 0] },
      { c: [1, 1, 0], uv: [1, 1] },
      { c: [0, 1, 0], uv: [0, 1] },
    ],
  },
  {
    dir: [0, -1, 0],
    shade: 0.56,
    corners: [
      { c: [0, 0, 0], uv: [0, 0] },
      { c: [1, 0, 0], uv: [1, 0] },
      { c: [1, 0, 1], uv: [1, 1] },
      { c: [0, 0, 1], uv: [0, 1] },
    ],
  },
  {
    dir: [0, 0, 1],
    shade: 0.78,
    corners: [
      { c: [0, 0, 1], uv: [0, 0] },
      { c: [1, 0, 1], uv: [1, 0] },
      { c: [1, 1, 1], uv: [1, 1] },
      { c: [0, 1, 1], uv: [0, 1] },
    ],
  },
  {
    dir: [0, 0, -1],
    shade: 0.78,
    corners: [
      { c: [1, 0, 0], uv: [0, 0] },
      { c: [0, 0, 0], uv: [1, 0] },
      { c: [0, 1, 0], uv: [1, 1] },
      { c: [1, 1, 0], uv: [0, 1] },
    ],
  },
];

const AO_LEVELS = [1.0, 0.82, 0.68, 0.54];

function vertexAO(world, x, y, z, dir, corner) {
  const axis = dir[0] !== 0 ? 0 : dir[1] !== 0 ? 1 : 2;
  const a = (axis + 1) % 3;
  const b = (axis + 2) % 3;
  const base = [x + dir[0], y + dir[1], z + dir[2]];
  const du = corner[a] === 1 ? 1 : -1;
  const dv = corner[b] === 1 ? 1 : -1;

  const pA = base.slice();
  pA[a] += du;
  const pB = base.slice();
  pB[b] += dv;
  const pC = pA.slice();
  pC[b] += dv;

  const sA = world.isSolid(pA[0], pA[1], pA[2]) ? 1 : 0;
  const sB = world.isSolid(pB[0], pB[1], pB[2]) ? 1 : 0;
  const sC = world.isSolid(pC[0], pC[1], pC[2]) ? 1 : 0;
  if (sA && sB) return AO_LEVELS[0];
  return AO_LEVELS[sA + sB + sC];
}

export function buildChunkGeometry(world, cx, cy, cz) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const ox = cx * CHUNK;
  const oy = cy * CHUNK;
  const oz = cz * CHUNK;

  for (let lx = 0; lx < CHUNK; lx += 1) {
    for (let ly = 0; ly < CHUNK; ly += 1) {
      for (let lz = 0; lz < CHUNK; lz += 1) {
        const x = ox + lx;
        const y = oy + ly;
        const z = oz + lz;
        const id = world.voxels.get(packKey(x, y, z));
        if (!id) continue;
        const grain = blockGrain(x, y, z);
        for (const face of FACES) {
          const nx = x + face.dir[0];
          const ny = y + face.dir[1];
          const nz = z + face.dir[2];
          if (world.voxels.has(packKey(nx, ny, nz))) continue;
          const rect = rectFor(faceTile(id, face.dir[1]));
          const base = positions.length / 3;
          for (const corner of face.corners) {
            positions.push(x + corner.c[0], y + corner.c[1], z + corner.c[2]);
            normals.push(face.dir[0], face.dir[1], face.dir[2]);
            uvs.push(
              rect.u0 + corner.uv[0] * (rect.u1 - rect.u0),
              rect.v0 + corner.uv[1] * (rect.v1 - rect.v0),
            );
            const light = face.shade * vertexAO(world, x, y, z, face.dir, corner.c);
            // Grain is baked into the vertex colour, so it costs no texture work
            // and every rebuild keeps the same shade on the same voxel.
            colors.push(light * grain, light * grain, light * grain);
          }
          indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
        }
      }
    }
  }

  if (indices.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}
