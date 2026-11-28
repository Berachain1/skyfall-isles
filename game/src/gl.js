// Small WebGL2 helpers: context, programs, the block texture array (painted in
// code by blocks.js), the cloud sheet, a soft particle sprite, and the little
// geometries the renderer reuses (a unit cube, a wireframe box).

import { paintTiles, TILE, TILE_NAMES, TILE_LAYER } from './blocks.js';

export function createContext(canvas) {
  const gl = canvas.getContext('webgl2', {
    antialias: true,
    alpha: false,
    depth: true,
    powerPreference: 'high-performance',
  });
  if (!gl) throw new Error('WebGL2 is not available in this browser.');
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.disable(gl.CULL_FACE);
  return gl;
}

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || 'shader failed');
  }
  return shader;
}

export function createProgram(gl, vertexSource, fragmentSource) {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || 'program failed to link');
  }
  const uniforms = {};
  const attributes = {};
  const uniformCount = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < uniformCount; i++) {
    const info = gl.getActiveUniform(program, i);
    uniforms[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(program, info.name);
  }
  const attributeCount = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES);
  for (let i = 0; i < attributeCount; i++) {
    const info = gl.getActiveAttrib(program, i);
    attributes[info.name] = gl.getAttribLocation(program, info.name);
  }
  return { program, uniforms, attributes };
}

export function createVertexArray(gl, buffer, layout) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  let stride = 0;
  for (const item of layout) stride += item.size;
  let offset = 0;
  for (const item of layout) {
    gl.enableVertexAttribArray(item.location);
    gl.vertexAttribPointer(item.location, item.size, gl.FLOAT, false, stride * 4, offset * 4);
    offset += item.size;
  }
  gl.bindVertexArray(null);
  return vao;
}

export function makeBuffer(gl, data, usage = gl.STATIC_DRAW) {
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, usage);
  return buffer;
}

function paintCloudSheet() {
  const width = 512;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  let state = 0x9e3779b9;
  const rnd = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  };
  // Soft overlapping puffs; the sheet is wrapped, so a wisp at one edge is
  // painted again at the other.
  for (let i = 0; i < 90; i++) {
    const x = rnd() * width;
    const y = rnd() * height;
    const r = 18 + rnd() * 46;
    const alpha = 0.05 + rnd() * 0.13;
    for (const ox of [-width, 0, width]) {
      for (const oy of [-height, 0, height]) {
        const g = ctx.createRadialGradient(x + ox, y + oy, r * 0.1, x + ox, y + oy, r);
        g.addColorStop(0, `rgba(255,246,238,${alpha})`);
        g.addColorStop(1, 'rgba(255,246,238,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  }
  return canvas;
}

function paintSpark() {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

export function createBlockTexture(gl, document) {
  const tiles = paintTiles(document);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
  gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, TILE, TILE, TILE_NAMES.length, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  tiles.forEach((tile, layer) => {
    if (!tile.canvas) return;
    gl.texSubImage3D(
      gl.TEXTURE_2D_ARRAY,
      0,
      0,
      0,
      layer,
      TILE,
      TILE,
      1,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      tile.canvas,
    );
  });
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

function createCanvasTexture(gl, canvas, wrap = false) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  return texture;
}

export function createCloudTexture(gl) {
  return createCanvasTexture(gl, paintCloudSheet(), true);
}

export function createSparkTexture(gl) {
  return createCanvasTexture(gl, paintSpark(), false);
}

// A unit cube with per-vertex face shading, used for loose and falling blocks.
export function createCubeGeometry(gl) {
  const faces = [
    { n: [1, 0, 0], shade: 0.8, quad: [[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0]] },
    { n: [-1, 0, 0], shade: 0.8, quad: [[0, 0, 1], [0, 0, 0], [0, 1, 0], [0, 1, 1]] },
    { n: [0, 1, 0], shade: 1.0, quad: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
    { n: [0, -1, 0], shade: 0.55, quad: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
    { n: [0, 0, 1], shade: 0.92, quad: [[1, 0, 1], [0, 0, 1], [0, 1, 1], [1, 1, 1]] },
    { n: [0, 0, -1], shade: 0.92, quad: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] },
  ];
  const uv = [[0, 1], [1, 1], [1, 0], [0, 0]];
  const data = [];
  for (const face of faces) {
    const order = [0, 1, 2, 0, 2, 3];
    for (const k of order) {
      const p = face.quad[k];
      data.push(p[0], p[1], p[2], uv[k][0], uv[k][1], face.shade);
    }
  }
  return makeBuffer(gl, new Float32Array(data));
}

export function createBoxWireframe(gl) {
  const e = 1.002;
  const c = [
    [0, 0, 0], [e, 0, 0], [e, 0, e], [0, 0, e],
    [0, e, 0], [e, e, 0], [e, e, e], [0, e, e],
  ];
  const edges = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const data = [];
  for (const [a, b] of edges) {
    data.push(...c[a], ...c[b]);
  }
  return makeBuffer(gl, new Float32Array(data));
}

export { TILE_NAMES, TILE_LAYER };
