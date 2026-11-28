// The island's six materials. Ids are what the voxel array stores, so they must
// stay stable. Each block names the tiles its six faces use; tiles are painted
// procedurally in paintTiles() so the game ships no image files at all.
//
// "anchor" marks the rock the islands are made of. Only that rock holds a placed
// block in place — see bind.js for the rule.

export const BLOCK = {
  AIR: 0,
  SLATE: 1,
  CHALK: 2,
  CLOUD: 3,
  EMBER: 4,
  PRISM: 5,
};

export const BLOCKS = {
  0: { key: 'air', name: 'Air', solid: false },
  1: {
    key: 'slate',
    name: 'Slate',
    solid: true,
    mineTime: 0.55,
    placeable: true,
    tiles: { top: 'slateTop', side: 'slate', bottom: 'slate' },
    swatch: '#5d6b8c',
  },
  2: {
    key: 'chalk',
    name: 'Chalk',
    solid: true,
    mineTime: 0.42,
    placeable: true,
    tiles: { top: 'chalkTop', side: 'chalk', bottom: 'chalk' },
    swatch: '#e9dcc0',
  },
  3: {
    key: 'cloud',
    name: 'Cloudstone',
    solid: true,
    mineTime: 0.3,
    placeable: true,
    tiles: { top: 'cloudTop', side: 'cloud', bottom: 'cloud' },
    swatch: '#bfe7dc',
  },
  4: {
    key: 'ember',
    name: 'Ember',
    solid: true,
    mineTime: 0.7,
    placeable: true,
    glow: 1.35,
    tiles: { top: 'emberTop', side: 'ember', bottom: 'ember' },
    swatch: '#ff9a4a',
  },
  5: {
    key: 'prism',
    name: 'Sky Crystal',
    solid: true,
    mineTime: 1.15,
    placeable: false,
    glow: 1.0,
    tiles: { top: 'prismTop', side: 'prism', bottom: 'prism' },
    swatch: '#8ef0ff',
  },
};

export const PLACEABLE = [BLOCK.SLATE, BLOCK.CHALK, BLOCK.CLOUD, BLOCK.EMBER];

// Tile order in the texture array. The renderer uploads them in this order, so
// a mesh vertex just carries the layer index.
export const TILE_NAMES = [
  'slate',
  'slateTop',
  'chalk',
  'chalkTop',
  'cloud',
  'cloudTop',
  'ember',
  'emberTop',
  'prism',
  'prismTop',
];

export const TILE_LAYER = Object.fromEntries(TILE_NAMES.map((name, index) => [name, index]));

export function tileLayerFor(id, face) {
  const block = BLOCKS[id];
  if (!block || !block.tiles) return 0;
  // face: 0..5 in the order +X -X +Y -Y +Z -Z
  if (face === 2) return TILE_LAYER[block.tiles.top];
  if (face === 3) return TILE_LAYER[block.tiles.bottom];
  return TILE_LAYER[block.tiles.side];
}

// --- tile painting ---------------------------------------------------------
// Every tile is 16x16, painted with a seeded brush so the palette is ours and
// the result is reproducible. TILE is the pixel size; the texture is built as
// an array of these.

export const TILE = 16;

function hex(value) {
  const n = parseInt(value.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function shade(c, k) {
  return `rgb(${Math.round(Math.min(255, c[0] * k))},${Math.round(Math.min(255, c[1] * k))},${Math.round(Math.min(255, c[2] * k))})`;
}

// A tiny deterministic brush, so the atlas is identical on every load.
function brush(seed) {
  let state = seed >>> 0;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  };
  return {
    next,
    int: (n) => Math.floor(next() * n),
    chance: (p) => next() < p,
  };
}

const PAINTERS = {
  slate(b, ctx, size) {
    const base = hex('#4c5a7b');
    const pale = hex('#71809f');
    const dark = hex('#333d56');
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const band = Math.sin((y + x * 0.35) * 0.9) * 0.5 + 0.5;
        const c = mix(base, band > 0.62 ? pale : dark, 0.16 + b.next() * 0.22);
        ctx.fillStyle = shade(c, 0.95 + b.next() * 0.12);
        ctx.fillRect(x, y, 1, 1);
      }
    }
    // Faint mineral seams, one or two per tile.
    ctx.fillStyle = shade(hex('#8f9ec0'), 0.95);
    for (let i = 0; i < 2; i++) {
      let x = b.int(size);
      let y = b.int(size);
      for (let step = 0; step < 5 + b.int(6); step++) {
        ctx.fillRect(x, y, 1, 1);
        x = (x + (b.chance(0.5) ? 1 : 0)) % size;
        y = (y + (b.chance(0.7) ? 1 : 0)) % size;
      }
    }
  },

  slateTop(b, ctx, size) {
    const base = hex('#68789b');
    const light = hex('#95a6c6');
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const c = mix(base, light, b.next() * b.next() * 0.7);
        ctx.fillStyle = shade(c, 0.9 + b.next() * 0.16);
        ctx.fillRect(x, y, 1, 1);
      }
    }
    // Wind-worn hollows.
    for (let i = 0; i < 7; i++) {
      const x = b.int(size);
      const y = b.int(size);
      ctx.fillStyle = shade(hex('#3f4a66'), 0.95);
      ctx.fillRect(x, y, 1 + b.int(2), 1);
    }
  },

  chalk(b, ctx, size) {
    const base = hex('#d9c9a9');
    const warm = hex('#bda986');
    const cold = hex('#efe2c6');
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const c = mix(base, b.chance(0.5) ? warm : cold, 0.12 + b.next() * 0.3);
        ctx.fillStyle = shade(c, 0.97 + b.next() * 0.06);
        ctx.fillRect(x, y, 1, 1);
      }
    }
    // Hairline cracks.
    ctx.fillStyle = shade(hex('#a4906e'), 0.95);
    for (let i = 0; i < 3; i++) {
      let x = b.int(size);
      let y = b.int(size);
      for (let step = 0; step < 4 + b.int(5); step++) {
        ctx.fillRect(x, y, 1, 1);
        if (b.chance(0.6)) x = (x + 1) % size;
        y = (y + 1) % size;
      }
    }
  },

  chalkTop(b, ctx, size) {
    const base = hex('#e6d8b8');
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        ctx.fillStyle = shade(mix(base, hex('#d9cbaa'), b.next() * 0.45), 0.97 + b.next() * 0.07);
        ctx.fillRect(x, y, 1, 1);
      }
    }
    // Sea-mint tufts, the only green on the islands.
    for (let i = 0; i < 9; i++) {
      const x = b.int(size);
      const y = b.int(size);
      ctx.fillStyle = b.chance(0.5) ? '#9ccfb4' : '#7db69c';
      ctx.fillRect(x, y, 2, 1);
      ctx.fillRect(x + (b.chance(0.5) ? 0 : 1), y - 1, 1, 1);
    }
  },

  cloud(b, ctx, size) {
    const base = hex('#bfe4dc');
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const puff = Math.sin(x * 0.8) * Math.cos(y * 0.7) * 0.5 + 0.5;
        ctx.fillStyle = shade(mix(base, hex('#e7f6f2'), puff * 0.55 + b.next() * 0.2), 0.96 + b.next() * 0.08);
        ctx.fillRect(x, y, 1, 1);
      }
    }
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = shade(hex('#a7cec8'), 0.95);
      ctx.fillRect(b.int(size), b.int(size), 2 + b.int(3), 1);
    }
  },

  cloudTop(b, ctx, size) {
    const base = hex('#ddf2ea');
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        ctx.fillStyle = shade(mix(base, hex('#f8fffd'), b.next() * 0.7), 0.98 + b.next() * 0.04);
        ctx.fillRect(x, y, 1, 1);
      }
    }
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = '#b6e0d4';
      ctx.fillRect(b.int(size - 3), b.int(size), 2, 1);
    }
  },

  ember(b, ctx, size) {
    const base = hex('#2f2634');
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        ctx.fillStyle = shade(mix(base, hex('#4a3b4c'), b.next() * 0.8), 0.95 + b.next() * 0.1);
        ctx.fillRect(x, y, 1, 1);
      }
    }
    // Molten veins running down the block.
    for (let i = 0; i < 3; i++) {
      let x = b.int(size);
      let y = 0;
      while (y < size) {
        const hot = b.next();
        ctx.fillStyle = hot > 0.55 ? '#ffd08a' : '#e2703a';
        ctx.fillRect(x, y, 1, 1);
        if (b.chance(0.35)) ctx.fillRect((x + 1) % size, y, 1, 1);
        y += 1;
        if (b.chance(0.3)) x = Math.max(0, Math.min(size - 1, x + (b.chance(0.5) ? 1 : -1)));
      }
    }
  },

  emberTop(b, ctx, size) {
    const cx = size / 2 - 0.5;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.hypot(x - cx, y - cx) / (size * 0.72);
        const vein = Math.sin(d * 9 + b.next() * 0.6) * 0.5 + 0.5;
        const c = mix(hex('#3a2c34'), vein > 0.6 ? hex('#ff9a4a') : hex('#7a4a38'), 1 - d);
        ctx.fillStyle = shade(c, 0.92 + b.next() * 0.12);
        ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.fillStyle = '#ffe0a8';
    ctx.fillRect(cx, cx, 2, 2);
  },

  prism(b, ctx, size) {
    const palette = ['#2f8fb8', '#4cc0d8', '#8fdcea', '#8a5fc9', '#4a74c4'];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const facet = ((x + y * 2 + (x * y) % 5) % 11) / 11;
        const c = hex(palette[Math.min(palette.length - 1, Math.floor(facet * palette.length))]);
        ctx.fillStyle = shade(mix(c, hex('#ffffff'), b.next() * 0.35), 0.9 + b.next() * 0.15);
        ctx.fillRect(x, y, 1, 1);
      }
    }
    // Long glints.
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 3; i++) {
      ctx.fillRect(b.int(size), b.int(size), 1, 2 + b.int(3));
    }
  },

  prismTop(b, ctx, size) {
    const cx = size / 2 - 0.5;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.hypot(x - cx, y - cx) / (size * 0.7);
        const star = Math.max(0, 1 - d) ** 2;
        const c = mix(hex('#4aa8c8'), hex('#ffffff'), star * 0.95 + b.next() * 0.15);
        ctx.fillStyle = shade(c, 0.92 + b.next() * 0.1);
        ctx.fillRect(x, y, 1, 1);
      }
    }
  },
};

// Fills one canvas per tile and returns them in TILE_NAMES order.
export function paintTiles(document) {
  return TILE_NAMES.map((name, index) => {
    const canvas = document.createElement('canvas');
    canvas.width = TILE;
    canvas.height = TILE;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const painter = PAINTERS[name];
    if (painter) painter(brush(9176 + index * 733), ctx, TILE);
    return { name, canvas };
  });
}
