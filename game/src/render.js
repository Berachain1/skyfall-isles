// Draws the sky, the archipelago, the loose and falling blocks the twist creates,
// cloud sheets under the isles and the aiming box. One WebGL2 context, five small
// shader programs, and a vertex buffer per 16-cube chunk.

import * as mat4 from './mat4.js';
import {
  createContext,
  createProgram,
  createVertexArray,
  makeBuffer,
  createBlockTexture,
  createCloudTexture,
  createSparkTexture,
  createCubeGeometry,
  createBoxWireframe,
} from './gl.js';
import { buildChunkMesh } from './mesh.js';
import { CHUNK, chunkIndex, CHUNKS_X, CHUNKS_Y, CHUNKS_Z, SIZE_Y } from './world.js';
import { BLOCKS, TILE_LAYER } from './blocks.js';

const SKY_VERTEX = `#version 300 es
layout(location = 0) in vec2 aPos;
out vec2 vNdc;
void main() {
  vNdc = aPos;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const SKY_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform vec3 uRight, uUp, uForward, uSun;
uniform float uTanHalf, uAspect, uTime;
out vec4 outColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  vec3 dir = normalize(uForward + uRight * (vNdc.x * uTanHalf * uAspect) + uUp * (vNdc.y * uTanHalf));
  float h = clamp(dir.y, -1.0, 1.0);
  vec3 zenith = vec3(0.055, 0.082, 0.19);
  vec3 mid = vec3(0.33, 0.30, 0.51);
  vec3 horizon = vec3(1.0, 0.72, 0.53);
  vec3 low = vec3(0.22, 0.16, 0.30);
  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.30, h));
  col = mix(col, zenith, smoothstep(0.22, 0.9, h));
  col = mix(low, col, smoothstep(-0.4, 0.015, h));

  float sun = max(dot(dir, normalize(uSun)), 0.0);
  col += vec3(1.0, 0.60, 0.34) * pow(sun, 24.0) * 0.85;
  col += vec3(1.0, 0.74, 0.56) * pow(sun, 4.0) * 0.14;

  float stars = step(0.9982, hash(floor(dir.xz * 340.0) + floor(dir.y * 340.0)));
  col += vec3(0.95, 0.92, 1.0) * stars * smoothstep(0.35, 0.95, h) * (0.55 + 0.45 * sin(uTime * 1.7 + dir.x * 30.0));

  outColor = vec4(col, 1.0);
}`;

const WORLD_VERTEX = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUV;
layout(location = 2) in float aLayer;
layout(location = 3) in float aLight;
uniform mat4 uViewProj;
uniform vec3 uCam;
out vec2 vUV;
out float vLayer;
out float vLight;
out float vDist;
void main() {
  vUV = aUV;
  vLayer = aLayer;
  vLight = aLight;
  vDist = length(aPos - uCam);
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const WORLD_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec2 vUV;
in float vLayer;
in float vLight;
in float vDist;
uniform sampler2DArray uBlocks;
uniform vec3 uFogColor;
uniform float uFogNear, uFogFar;
out vec4 outColor;
void main() {
  vec4 tex = texture(uBlocks, vec3(vUV, vLayer));
  vec3 col = tex.rgb * vLight;
  float fog = smoothstep(uFogNear, uFogFar, vDist);
  outColor = vec4(mix(col, uFogColor, fog), 1.0);
}`;

const CUBE_VERTEX = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUV;
layout(location = 2) in float aShade;
uniform mat4 uViewProj;
uniform mat4 uModel;
uniform vec3 uCam;
out vec2 vUV;
out float vLight;
out float vDist;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vUV = aUV;
  vLight = aShade;
  vDist = length(world.xyz - uCam);
  gl_Position = uViewProj * world;
}`;

const CUBE_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec2 vUV;
in float vLight;
in float vDist;
uniform sampler2DArray uBlocks;
uniform float uLayer;
uniform vec3 uTint;
uniform float uTintAmt;
uniform float uAdd;
uniform float uDark;
uniform vec3 uFogColor;
uniform float uFogNear, uFogFar;
out vec4 outColor;
void main() {
  vec3 tex = texture(uBlocks, vec3(vUV, uLayer)).rgb * vLight * uDark;
  vec3 col = mix(tex, uTint, uTintAmt) + uTint * uAdd;
  float fog = smoothstep(uFogNear, uFogFar, vDist);
  outColor = vec4(mix(col, uFogColor, fog), 1.0);
}`;

const CLOUD_VERTEX = `#version 300 es
layout(location = 0) in vec2 aPos;
uniform mat4 uViewProj;
uniform mat4 uModel;
uniform vec3 uCam;
out vec2 vUV;
out float vDist;
void main() {
  vec4 world = uModel * vec4(aPos.x, 0.0, aPos.y, 1.0);
  vUV = aPos;
  vDist = length(world.xyz - uCam);
  gl_Position = uViewProj * world;
}`;

const CLOUD_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUV;
in float vDist;
uniform sampler2D uClouds;
uniform vec2 uScroll;
uniform vec3 uTint;
uniform float uOpacity;
out vec4 outColor;
void main() {
  vec4 tex = texture(uClouds, vUV * 1.6 + uScroll);
  float fade = 1.0 - smoothstep(120.0, 260.0, vDist);
  outColor = vec4(uTint, tex.a * uOpacity * fade);
}`;

const PARTICLE_VERTEX = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aColor;
layout(location = 2) in float aSize;
uniform mat4 uViewProj;
out vec4 vColor;
void main() {
  vec4 clip = uViewProj * vec4(aPos, 1.0);
  gl_Position = clip;
  gl_PointSize = clamp(aSize * 260.0 / max(clip.w, 0.2), 1.0, 42.0);
  vColor = aColor;
}`;

const PARTICLE_FRAGMENT = `#version 300 es
precision highp float;
in vec4 vColor;
uniform sampler2D uSpark;
out vec4 outColor;
void main() {
  float mask = texture(uSpark, gl_PointCoord).a;
  outColor = vec4(vColor.rgb, vColor.a * mask);
}`;

const LINE_VERTEX = `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uViewProj;
uniform mat4 uModel;
void main() { gl_Position = uViewProj * uModel * vec4(aPos, 1.0); }`;

const LINE_FRAGMENT = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 outColor;
void main() { outColor = uColor; }`;

const FOG = [0.71, 0.62, 0.63];
const FOG_NEAR = 78;
const FOG_FAR = 205;
const CLOUDS = [];
{
  // A dozen drifting sheets below the isles. Deterministic placement.
  let s = 12345;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 14; i++) {
    CLOUDS.push({
      x: -60 + rnd() * 264,
      z: -60 + rnd() * 264,
      y: -16 + rnd() * 14,
      sx: 60 + rnd() * 90,
      sz: 45 + rnd() * 80,
      rot: rnd() * Math.PI * 2,
      speed: 0.4 + rnd() * 0.8,
      offset: [rnd(), rnd()],
      opacity: 0.35 + rnd() * 0.35,
    });
  }
}

export class Renderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.gl = createContext(canvas);
    const gl = this.gl;

    this.sky = createProgram(gl, SKY_VERTEX, SKY_FRAGMENT);
    this.worldProgram = createProgram(gl, WORLD_VERTEX, WORLD_FRAGMENT);
    this.cubeProgram = createProgram(gl, CUBE_VERTEX, CUBE_FRAGMENT);
    this.cloudProgram = createProgram(gl, CLOUD_VERTEX, CLOUD_FRAGMENT);
    this.particleProgram = createProgram(gl, PARTICLE_VERTEX, PARTICLE_FRAGMENT);
    this.lineProgram = createProgram(gl, LINE_VERTEX, LINE_FRAGMENT);

    this.blocks = createBlockTexture(gl, document);
    this.cloudTexture = createCloudTexture(gl);
    this.sparkTexture = createSparkTexture(gl);
    this.cubeBuffer = createCubeGeometry(gl);
    this.boxBuffer = createBoxWireframe(gl);

    this.cubeVao = createVertexArray(gl, this.cubeBuffer, [
      { location: 0, size: 3 },
      { location: 1, size: 2 },
      { location: 2, size: 1 },
    ]);
    this.boxVao = createVertexArray(gl, this.boxBuffer, [{ location: 0, size: 3 }]);

    const skyBuffer = makeBuffer(gl, new Float32Array([-1, -1, 3, -1, -1, 3]));
    this.skyVao = createVertexArray(gl, skyBuffer, [{ location: 0, size: 2 }]);

    const quadBuffer = makeBuffer(gl, new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]));
    this.quadVao = createVertexArray(gl, quadBuffer, [{ location: 0, size: 2 }]);

    this.particleBuffer = gl.createBuffer();
    this.particleVao = gl.createVertexArray();
    gl.bindVertexArray(this.particleVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(8 * 1200), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 32, 28);
    gl.bindVertexArray(null);

    this.chunks = new Map();
    this.viewProj = mat4.identity();
    this.camera = [0, 0, 0];
    this.time = 0;
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = Math.floor(this.canvas.clientWidth * dpr) || 1280;
    const height = Math.floor(this.canvas.clientHeight * dpr) || 720;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.gl.viewport(0, 0, width, height);
    this.aspect = width / height;
  }

  releaseChunk(index) {
    const entry = this.chunks.get(index);
    if (!entry) return;
    this.gl.deleteBuffer(entry.buffer);
    this.gl.deleteVertexArray(entry.vao);
    this.chunks.delete(index);
  }

  buildChunk(world, index) {
    const cx = index % CHUNKS_X;
    const cy = Math.floor(index / (CHUNKS_X * CHUNKS_Z)) % CHUNKS_Y;
    const cz = Math.floor(index / CHUNKS_X) % CHUNKS_Z;
    const gl = this.gl;
    const empty = world.chunkIsEmpty(cx, cy, cz);
    if (empty) {
      this.releaseChunk(index);
      this.chunks.set(index, { buffer: null, vao: null, count: 0 });
      return;
    }
    const data = buildChunkMesh(world, cx, cy, cz);
    this.releaseChunk(index);
    if (data.length === 0) {
      this.chunks.set(index, { buffer: null, vao: null, count: 0 });
      return;
    }
    const buffer = makeBuffer(gl, data);
    const vao = createVertexArray(gl, buffer, [
      { location: 0, size: 3 },
      { location: 1, size: 2 },
      { location: 2, size: 1 },
      { location: 3, size: 1 },
    ]);
    this.chunks.set(index, { buffer, vao, count: data.length / 7 });
  }

  syncWorld(world, budget = 3) {
    let built = 0;
    for (const key of world.dirty) {
      world.dirty.delete(key);
      this.buildChunk(world, key);
      built++;
      if (built >= budget) break;
    }
    return built;
  }

  rebuildAll(world) {
    for (const key of [...this.chunks.keys()]) this.releaseChunk(key);
    this.chunks.clear();
    for (let cy = 0; cy < CHUNKS_Y; cy++) {
      for (let cz = 0; cz < CHUNKS_Z; cz++) {
        for (let cx = 0; cx < CHUNKS_X; cx++) this.buildChunk(world, chunkIndex(cx, cy, cz));
      }
    }
    world.dirty.clear();
  }

  setCamera(pos, yaw, pitch, fov = 1.28) {
    this.camera = pos;
    const viewMatrix = mat4.view(pos, yaw, pitch);
    const projection = mat4.perspective(fov, this.aspect, 0.08, 420);
    this.viewProj = mat4.multiply(projection, viewMatrix);
    this.yaw = yaw;
    this.pitch = pitch;
    this.cameraBasis = {
      right: [Math.cos(yaw), 0, -Math.sin(yaw)],
      up: [Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), Math.cos(yaw) * Math.sin(pitch)],
      forward: [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)],
    };
  }

  drawSky() {
    const gl = this.gl;
    const { uniforms } = this.sky;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(this.sky.program);
    const basis = this.cameraBasis;
    gl.uniform3fv(uniforms.uRight, basis.right);
    gl.uniform3fv(uniforms.uUp, basis.up);
    gl.uniform3fv(uniforms.uForward, basis.forward);
    gl.uniform3f(uniforms.uSun, 0.42, 0.17, -0.89);
    gl.uniform1f(uniforms.uTanHalf, Math.tan(1.28 / 2));
    gl.uniform1f(uniforms.uAspect, this.aspect);
    gl.uniform1f(uniforms.uTime, this.time);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }

  drawClouds() {
    const gl = this.gl;
    const { uniforms } = this.cloudProgram;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(this.cloudProgram.program);
    gl.uniformMatrix4fv(uniforms.uViewProj, false, this.viewProj);
    gl.uniform3f(uniforms.uCam, ...this.camera);
    gl.uniform3f(uniforms.uTint, 0.94, 0.95, 1.0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.cloudTexture);
    gl.uniform1i(uniforms.uClouds, 1);
    gl.bindVertexArray(this.quadVao);

    const ordered = CLOUDS.map((cloud) => ({
      cloud,
      dist: Math.hypot(cloud.x - this.camera[0], cloud.y - this.camera[1], cloud.z - this.camera[2]),
    })).sort((a, b) => b.dist - a.dist);

    for (const { cloud } of ordered) {
      const model = mat4.multiply(
        mat4.translation(cloud.x, cloud.y, cloud.z),
        mat4.multiply(mat4.rotationY(cloud.rot), scaleMatrix(cloud.sx, 1, cloud.sz)),
      );
      gl.uniformMatrix4fv(uniforms.uModel, false, model);
      gl.uniform2f(uniforms.uScroll, cloud.offset[0] + this.time * 0.002 * cloud.speed, cloud.offset[1]);
      gl.uniform1f(uniforms.uOpacity, cloud.opacity);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  drawWorld() {
    const gl = this.gl;
    const { uniforms } = this.worldProgram;
    gl.useProgram(this.worldProgram.program);
    gl.uniformMatrix4fv(uniforms.uViewProj, false, this.viewProj);
    gl.uniform3f(uniforms.uCam, ...this.camera);
    gl.uniform3fv(uniforms.uFogColor, FOG);
    gl.uniform1f(uniforms.uFogNear, FOG_NEAR);
    gl.uniform1f(uniforms.uFogFar, FOG_FAR);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.blocks);
    gl.uniform1i(uniforms.uBlocks, 0);

    for (const entry of this.chunks.values()) {
      if (!entry.count || !entry.vao) continue;
      gl.bindVertexArray(entry.vao);
      gl.drawArrays(gl.TRIANGLES, 0, entry.count);
    }
  }

  drawCube(model, layer, tint, tintAmt, add) {
    const gl = this.gl;
    const { uniforms } = this.cubeProgram;
    gl.uniformMatrix4fv(uniforms.uModel, false, model);
    gl.uniform1f(uniforms.uLayer, layer);
    gl.uniform3fv(uniforms.uTint, tint);
    gl.uniform1f(uniforms.uTintAmt, tintAmt);
    gl.uniform1f(uniforms.uAdd, add);
    gl.uniform1f(uniforms.uDark, 0.62);
    gl.bindVertexArray(this.cubeVao);
    gl.drawArrays(gl.TRIANGLES, 0, 36);
  }

  drawLoose(loose, time) {
    if (!loose.length) return;
    const gl = this.gl;
    const { uniforms } = this.cubeProgram;
    gl.useProgram(this.cubeProgram.program);
    gl.uniformMatrix4fv(uniforms.uViewProj, false, this.viewProj);
    gl.uniform3f(uniforms.uCam, ...this.camera);
    gl.uniform3fv(uniforms.uFogColor, FOG);
    gl.uniform1f(uniforms.uFogNear, FOG_NEAR);
    gl.uniform1f(uniforms.uFogFar, FOG_FAR);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.blocks);
    gl.uniform1i(uniforms.uBlocks, 0);

    const amber = [1.0, 0.55, 0.16];
    for (const block of loose) {
      const urgency = Math.min(1, block.age / Math.max(0.001, block.life));
      const pulse = 0.5 + 0.5 * Math.sin(time * (5 + urgency * 20) + block.phase);
      let shakeX = 0;
      let shakeZ = 0;
      if (block.age > block.life - 1.1) {
        const amp = (block.age - (block.life - 1.1)) * 0.05;
        shakeX = Math.sin(time * 47 + block.phase) * amp;
        shakeZ = Math.cos(time * 53 + block.phase) * amp;
      }
      const model = mat4.translation(block.x + shakeX, block.y, block.z + shakeZ);
      this.drawCube(model, layerOf(block.id), amber, 0.48 + 0.24 * pulse, 0.1 + 0.24 * pulse);
    }
  }

  drawFalling(falling) {
    if (!falling.length) return;
    const gl = this.gl;
    gl.useProgram(this.cubeProgram.program);
    for (const block of falling) {
      const centre = mat4.translation(0.5, 0.5, 0.5);
      const back = mat4.translation(-0.5, -0.5, -0.5);
      const spin = mat4.multiply(
        mat4.multiply(centre, mat4.rotationZ(block.spin)),
        mat4.multiply(mat4.rotationX(block.spin * 0.8), back),
      );
      const model = mat4.multiply(mat4.translation(block.pos[0], block.pos[1], block.pos[2]), spin);
      this.drawCube(model, layerOf(block.id), [1.0, 0.56, 0.16], 0.45, 0.16);
    }
  }

  drawParticles(particles) {
    if (!particles.length) return;
    const gl = this.gl;
    const data = new Float32Array(particles.length * 8);
    particles.forEach((p, i) => {
      data.set([p.pos[0], p.pos[1], p.pos[2], p.color[0], p.color[1], p.color[2], p.alpha, p.size], i * 8);
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    const { uniforms } = this.particleProgram;
    gl.useProgram(this.particleProgram.program);
    gl.uniformMatrix4fv(uniforms.uViewProj, false, this.viewProj);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.sparkTexture);
    gl.uniform1i(uniforms.uSpark, 2);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.bindVertexArray(this.particleVao);
    gl.drawArrays(gl.POINTS, 0, particles.length);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  drawHighlight(target, time) {
    if (!target) return;
    const gl = this.gl;
    const pulse = 0.55 + 0.45 * Math.sin(time * 6);
    const { uniforms } = this.lineProgram;
    gl.useProgram(this.lineProgram.program);
    gl.uniformMatrix4fv(uniforms.uViewProj, false, this.viewProj);
    gl.uniformMatrix4fv(uniforms.uModel, false, mat4.translation(target.x, target.y, target.z));
    gl.uniform4f(uniforms.uColor, 1.0, 0.93, 0.78, 0.35 + 0.3 * pulse);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.boxVao);
    gl.drawArrays(gl.LINES, 0, 24);
    gl.disable(gl.BLEND);
  }

  render(state) {
    const gl = this.gl;
    this.time = state.time;
    this.resize();
    gl.clearColor(FOG[0], FOG[1], FOG[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    this.drawSky();
    this.drawClouds();
    this.drawWorld();
    this.drawLoose(state.loose, state.time);
    this.drawFalling(state.falling);
    this.drawParticles(state.particles);
    this.drawHighlight(state.target, state.time);
  }
}

function scaleMatrix(x, y, z) {
  const out = mat4.identity();
  out[0] = x;
  out[5] = y;
  out[10] = z;
  return out;
}

function layerOf(id) {
  const block = BLOCKS[id];
  if (!block || !block.tiles) return 0;
  return TILE_LAYER[block.tiles.top];
}

export { SIZE_Y, CHUNK };
