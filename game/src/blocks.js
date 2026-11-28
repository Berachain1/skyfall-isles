// Block kinds and their painted 16x16 tiles. Every texel is drawn here with a
// canvas at load time; there are no image files and no borrowed textures.
import * as THREE from '../vendor/three.min.js';
import { mulberry32 } from './random.js';

export const AIR = 0;
export const SKYGRASS = 1;
export const LOAM = 2;
export const SLATE = 3;
export const CHALK = 4;
export const CLOUDSTONE = 5;
export const EMBER = 6;
export const RUIN = 7;

// top / side / bottom are atlas tile indices. `tone` drives break particles and
// the whisper of pitch each material gets when struck.
export const BLOCKS = {
  [SKYGRASS]: { name: 'Skygrass', top: 0, side: 1, bottom: 2, tone: '#4fbf9f', pitch: 1.0 },
  [LOAM]: { name: 'Loam', top: 2, side: 2, bottom: 2, tone: '#8a5f6d', pitch: 0.86 },
  [SLATE]: { name: 'Slate', top: 3, side: 3, bottom: 3, tone: '#5f6d88', pitch: 0.7 },
  [CHALK]: { name: 'Chalk', top: 4, side: 4, bottom: 4, tone: '#e6dbc6', pitch: 1.22 },
  [CLOUDSTONE]: { name: 'Cloudstone', top: 5, side: 5, bottom: 5, tone: '#d7e4f0', pitch: 1.4 },
  [EMBER]: { name: 'Ember', top: 6, side: 6, bottom: 6, tone: '#f28a4b', pitch: 0.58 },
  [RUIN]: { name: 'Ruin Brick', top: 7, side: 7, bottom: 7, tone: '#c9b28f', pitch: 0.94 },
};

// Blocks the player may carry. Unlimited: the challenge is where you put them.
export const PLACEABLE = [SLATE, CHALK, CLOUDSTONE, EMBER];

export const TILE = 16;
export const ATLAS_COLS = 4;
export const ATLAS_ROWS = 4;

// A stable per-voxel brightness wobble (0.955 to 1.045). Two neighbouring
// blocks of the same material never share a shade, so a long slate wall reads
// as stacked stone instead of one flat sheet of colour.
export function blockGrain(x, y, z) {
  const h = Math.imul(x * 374761393 + y * 668265263 + z * 1274126177, 1274126177) >>> 0;
  return 0.955 + ((h >>> 24) / 255) * 0.09;
}

function speckle(ctx, rng, colors, count, size = 1) {
  for (let i = 0; i < count; i += 1) {
    ctx.fillStyle = colors[Math.floor(rng() * colors.length)];
    const x = Math.floor(rng() * TILE);
    const y = Math.floor(rng() * TILE);
    const s = rng() < 0.22 ? 2 : size;
    ctx.fillRect(x, y, s, s);
  }
}

function paintGrassTop(ctx, rng) {
  ctx.fillStyle = '#4fbf9f';
  ctx.fillRect(0, 0, TILE, TILE);
  // darker clumps first, so the turf reads as turf and not a flat sheet
  for (let i = 0; i < 7; i += 1) {
    ctx.fillStyle = rng() < 0.5 ? '#3ba889' : '#43b394';
    const x = Math.floor(rng() * (TILE - 3));
    const y = Math.floor(rng() * (TILE - 3));
    ctx.fillRect(x, y, 2 + Math.floor(rng() * 2), 2);
  }
  speckle(ctx, rng, ['#45b192', '#5ccbab', '#3fa78a', '#63d3b3', '#2f9478'], 30);
  for (let i = 0; i < 5; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? '#dff8ec' : '#8ee6cb';
    ctx.fillRect(Math.floor(rng() * TILE), Math.floor(rng() * TILE), 1, 1);
  }
}

function paintGrassSide(ctx, rng) {
  paintLoam(ctx, rng);
  // jagged fringe of grass spilling over the soil
  let x = 0;
  while (x < TILE) {
    const width = 1 + Math.floor(rng() * 3);
    const depth = 3 + Math.floor(rng() * 4);
    ctx.fillStyle = '#4fbf9f';
    ctx.fillRect(x, 0, width, depth);
    ctx.fillStyle = '#3ba98c';
    ctx.fillRect(x, depth - 1, width, 1);
    x += width;
  }
}

function paintLoam(ctx, rng) {
  ctx.fillStyle = '#8a5f6d';
  ctx.fillRect(0, 0, TILE, TILE);
  speckle(ctx, rng, ['#7d5364', '#98697a', '#a3788a', '#6f4a59'], 34);
  for (let i = 0; i < 5; i += 1) {
    ctx.fillStyle = '#b98f96';
    ctx.fillRect(Math.floor(rng() * TILE), Math.floor(rng() * TILE), 1, 1);
  }
}

function paintSlate(ctx, rng) {
  ctx.fillStyle = '#5f6d88';
  ctx.fillRect(0, 0, TILE, TILE);
  speckle(ctx, rng, ['#556279', '#6b7a96', '#4b5769', '#76859f'], 38);
  for (let i = 0; i < 3; i += 1) {
    ctx.fillStyle = '#43506420';
    const y = Math.floor(rng() * TILE);
    ctx.fillRect(0, y, TILE, 1);
  }
  // a couple of hairline cracks
  ctx.fillStyle = '#414d61';
  for (let i = 0; i < 2; i += 1) {
    let x = Math.floor(rng() * TILE);
    let y = Math.floor(rng() * TILE);
    for (let s = 0; s < 5; s += 1) {
      ctx.fillRect(x, y, 1, 1);
      x += rng() < 0.5 ? 1 : -1;
      y += 1;
      if (x < 0 || x > TILE - 1 || y > TILE - 1) break;
    }
  }
}

function paintChalk(ctx, rng) {
  ctx.fillStyle = '#e6dbc6';
  ctx.fillRect(0, 0, TILE, TILE);
  for (let i = 0; i < 3; i += 1) {
    ctx.fillStyle = '#d8cab0';
    ctx.fillRect(0, 3 + i * 5, TILE, 1);
  }
  speckle(ctx, rng, ['#f3ecdd', '#d3c4a9', '#ece2cf', '#c9b79c'], 30);
}

function paintCloudstone(ctx, rng) {
  ctx.fillStyle = '#d7e4f0';
  ctx.fillRect(0, 0, TILE, TILE);
  for (let i = 0; i < 9; i += 1) {
    ctx.fillStyle = rng() < 0.5 ? '#c6d7e7' : '#e8f2fb';
    const x = Math.floor(rng() * (TILE - 2));
    const y = Math.floor(rng() * (TILE - 2));
    ctx.fillRect(x, y, 2 + Math.floor(rng() * 2), 2);
  }
  speckle(ctx, rng, ['#b9cde0', '#f5faff', '#cfdfee'], 16);
}

function paintEmber(ctx, rng) {
  ctx.fillStyle = '#3b3147';
  ctx.fillRect(0, 0, TILE, TILE);
  speckle(ctx, rng, ['#332a3e', '#463a52', '#2b2434'], 30);
  for (let v = 0; v < 2; v += 1) {
    let x = Math.floor(rng() * TILE);
    let y = Math.floor(rng() * TILE);
    for (let s = 0; s < 12; s += 1) {
      ctx.fillStyle = rng() < 0.6 ? '#f28a4b' : '#ffc98c';
      ctx.fillRect(x, y, 1, 1);
      if (rng() < 0.7) ctx.fillRect(x + 1, y, 1, 1);
      x += rng() < 0.5 ? 1 : -1;
      y += rng() < 0.75 ? 1 : -1;
      if (x < 0 || x > TILE - 1 || y < 0 || y > TILE - 1) break;
    }
  }
}

function paintRuin(ctx, rng) {
  ctx.fillStyle = '#b9a184';
  ctx.fillRect(0, 0, TILE, TILE);
  for (let row = 0; row < 4; row += 1) {
    const y = row * 4;
    for (let col = 0; col < 2; col += 1) {
      const x = (col * 8 + (row % 2) * 4) % TILE;
      ctx.fillStyle = rng() < 0.5 ? '#cbb695' : '#c3ac8b';
      ctx.fillRect(x + 1, y + 1, 6, 2);
    }
    ctx.fillStyle = '#a08a6d';
    ctx.fillRect(0, y, TILE, 1);
  }
  speckle(ctx, rng, ['#d6c3a3', '#a8927a'], 12);
}

const PAINTERS = [
  paintGrassTop,
  paintGrassSide,
  paintLoam,
  paintSlate,
  paintChalk,
  paintCloudstone,
  paintEmber,
  paintRuin,
];

// Paint the whole atlas once and wrap it in a nearest-filtered texture.
export function buildAtlasTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_COLS * TILE;
  canvas.height = ATLAS_ROWS * TILE;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  PAINTERS.forEach((paint, index) => {
    const ox = (index % ATLAS_COLS) * TILE;
    const oy = Math.floor(index / ATLAS_COLS) * TILE;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.beginPath();
    ctx.rect(0, 0, TILE, TILE);
    ctx.clip();
    paint(ctx, mulberry32(9176 + index * 613));
    ctx.restore();
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

// UV rectangle of one tile, inset by a sliver of a texel so no neighbouring
// tile bleeds in along an edge.
export function tileRect(tile) {
  const col = tile % ATLAS_COLS;
  const row = Math.floor(tile / ATLAS_COLS);
  const inset = 0.35 / (ATLAS_COLS * TILE);
  const u0 = col / ATLAS_COLS + inset;
  const u1 = (col + 1) / ATLAS_COLS - inset;
  // canvas row 0 is the top, and textures are flipped on upload (v = 1 at top)
  const v1 = 1 - row / ATLAS_ROWS - inset;
  const v0 = 1 - (row + 1) / ATLAS_ROWS + inset;
  return { u0, v0, u1, v1 };
}

export function faceTile(id, up) {
  const def = BLOCKS[id] ?? BLOCKS[SLATE];
  if (!def) return 3;
  if (up > 0) return def.top;
  if (up < 0) return def.bottom;
  return def.side;
}
