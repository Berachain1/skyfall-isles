// Turns a 16x16x16 block of voxels into triangles. One vertex is
// [x, y, z, u, v, tileLayer, light]: position, texture coordinate, which tile of
// the texture array, and a baked brightness that carries face shading and the
// soft corner shadows of neighbouring blocks.
//
// Loose blocks (bind.js) are left out on purpose: they are drawn separately so
// they can glow, shake and fall.

import { BLOCKS, tileLayerFor } from './blocks.js';
import { CHUNK, chunkOf, index } from './world.js';

const A = [1, 0, 0];
const B = [0, 1, 0];
const C = [0, 0, 1];

// origin + u * i + v * j, with i and j each 0 or 1.
const FACES = [
  { normal: A, origin: [1, 0, 0], u: [0, 0, 1], v: [0, 1, 0], shade: 0.78, uAxis: 2, vAxis: 1 },
  { normal: [-1, 0, 0], origin: [0, 0, 1], u: [0, 0, -1], v: [0, 1, 0], shade: 0.78, uAxis: 2, vAxis: 1 },
  { normal: [0, 1, 0], origin: [0, 1, 1], u: [1, 0, 0], v: [0, 0, -1], shade: 0.95, uAxis: 0, vAxis: 2 },
  { normal: [0, -1, 0], origin: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1], shade: 0.52, uAxis: 0, vAxis: 2 },
  { normal: [0, 0, 1], origin: [1, 0, 1], u: [-1, 0, 0], v: [0, 1, 0], shade: 0.88, uAxis: 0, vAxis: 1 },
  { normal: [0, 0, -1], origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], shade: 0.88, uAxis: 0, vAxis: 1 },
];

const AO_LIGHT = [0.56, 0.71, 0.86, 1.0];

const solid = (world, x, y, z) => world.isSolid(x, y, z);
const looseAt = (world, x, y, z) => world.isLoose(x, y, z);
const CELL = [0, 0, 0];

export function buildChunkMesh(world, cx, cy, cz) {
  const positions = [];
  const baseX = cx * CHUNK;
  const baseY = cy * CHUNK;
  const baseZ = cz * CHUNK;
  const reach = CHUNK;

  for (let y = 0; y < reach; y++) {
    for (let z = 0; z < reach; z++) {
      for (let x = 0; x < reach; x++) {
        const wx = baseX + x;
        const wy = baseY + y;
        const wz = baseZ + z;
        const id = world.data[index(wx, wy, wz)];
        if (id === 0) continue;
        if (looseAt(world, wx, wy, wz)) continue;
        const block = BLOCKS[id];
        if (!block || !block.solid) continue;
        const emissive = block.glow ?? 0;

        for (let f = 0; f < FACES.length; f++) {
          const face = FACES[f];
          const nx = wx + face.normal[0];
          const ny = wy + face.normal[1];
          const nz = wz + face.normal[2];
          if (solid(world, nx, ny, nz)) continue;
          if (looseAt(world, nx, ny, nz)) continue;

          const layer = tileLayerFor(id, f);
          const corners = [];
          for (let j = 0; j < 2; j++) {
            for (let i = 0; i < 2; i++) {
              const px = wx + face.origin[0] + face.u[0] * i + face.v[0] * j;
              const py = wy + face.origin[1] + face.u[1] * i + face.v[1] * j;
              const pz = wz + face.origin[2] + face.u[2] * i + face.v[2] * j;

              let light;
              if (emissive) {
                light = emissive;
              } else {
                const uSign = i === 1 ? 1 : -1;
                const vSign = j === 1 ? 1 : -1;
                const uOff = [0, 0, 0];
                const vOff = [0, 0, 0];
                uOff[face.uAxis] = uSign;
                vOff[face.vAxis] = vSign;
                const uSolid = solid(world, nx + uOff[0], ny + uOff[1], nz + uOff[2]) ? 1 : 0;
                const vSolid = solid(world, nx + vOff[0], ny + vOff[1], nz + vOff[2]) ? 1 : 0;
                const cSolid = solid(
                  world,
                  nx + uOff[0] + vOff[0],
                  ny + uOff[1] + vOff[1],
                  nz + uOff[2] + vOff[2],
                )
                  ? 1
                  : 0;
                const ao = uSolid && vSolid ? 0 : 3 - (uSolid + vSolid + cSolid);
                light = face.shade * AO_LIGHT[ao];
              }
              corners.push([px, py, pz, i, 1 - j, layer, light]);
            }
          }
          // Two triangles: (0,1,3) and (1,2,3) in corner order [00,10,01,11].
          const order = [0, 1, 3, 1, 2, 3];
          for (const k of order) {
            const c = corners[k];
            positions.push(c[0], c[1], c[2], c[3], c[4], c[5], c[6]);
          }
        }
      }
    }
  }

  return new Float32Array(positions);
}

// Meshes every chunk that has changed since the last call, at most `budget` of
// them per frame so a big edit never stalls the run.
export function dirtyChunks(world, budget = Infinity) {
  const list = [];
  for (const chunk of world.dirty) {
    list.push(chunk);
    if (list.length >= budget) break;
  }
  return list;
}

export function neighboursOfChunk(cx, cy, cz) {
  const out = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx || dy || dz) out.push([cx + dx, cy + dy, cz + dz]);
      }
    }
  }
  return out;
}

export { chunkOf, CELL };
