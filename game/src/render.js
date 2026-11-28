// Everything the player sees: the dusk sky, the chunk meshes, the shard beacons,
// the amber outline that warns of loose rock, and the debris of falling blocks.
import * as THREE from '../vendor/three.min.js';
import { buildAtlasTexture } from './blocks.js';
import { buildChunkGeometry } from './mesher.js';
import { hash3 } from './random.js';
import { CHUNK, chunkKey, unpackKey } from './world.js';

function canvasTexture(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  paint(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function radialTexture(inner, outer) {
  const texture = canvasTexture(128, 128, (ctx, w, h) => {
    const grad = ctx.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
    grad.addColorStop(0, inner);
    grad.addColorStop(0.42, outer);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  });
  return texture;
}

function beamTexture() {
  return canvasTexture(16, 128, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, h, 0, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0.85)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.34)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  });
}

class DebrisField {
  constructor(count = 300) {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.count = count;
    this.cursor = 0;
    this.items = [];
    this.dummy = new THREE.Object3D();
    for (let i = 0; i < count; i += 1) {
      const slot = {
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        spin: new THREE.Vector3(),
        size: 0.5,
        life: 0,
        maxLife: 1,
      };
      this.items.push(slot);
      this.dummy.position.set(0, -999, 0);
      this.dummy.scale.setScalar(0.0001);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  spawn(x, y, z, color, count, power = 5, size = 0.5) {
    const tone = new THREE.Color(color);
    for (let n = 0; n < count; n += 1) {
      const index = this.cursor;
      const slot = this.items[index];
      this.cursor = (this.cursor + 1) % this.count;
      slot.active = true;
      slot.pos.set(x + (Math.random() - 0.5) * 0.8, y + (Math.random() - 0.5) * 0.8, z + (Math.random() - 0.5) * 0.8);
      slot.vel.set((Math.random() - 0.5) * power, Math.random() * power * 0.8 + 1, (Math.random() - 0.5) * power);
      slot.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      slot.spin.set((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
      slot.size = size * (0.6 + Math.random() * 0.8);
      slot.life = 1.1 + Math.random() * 0.8;
      slot.maxLife = slot.life;
      this.mesh.setColorAt(index, tone);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt) {
    const dummy = this.dummy;
    for (let i = 0; i < this.count; i += 1) {
      const slot = this.items[i];
      if (!slot.active) continue;
      slot.life -= dt;
      if (slot.life <= 0 || slot.pos.y < -80) {
        slot.active = false;
        dummy.position.set(0, -999, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        this.mesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      slot.vel.y -= 22 * dt;
      slot.pos.addScaledVector(slot.vel, dt);
      slot.rot.x += slot.spin.x * dt;
      slot.rot.y += slot.spin.y * dt;
      slot.rot.z += slot.spin.z * dt;
      const fade = Math.min(1, slot.life / 0.4);
      dummy.position.copy(slot.pos);
      dummy.rotation.copy(slot.rot);
      dummy.scale.setScalar(slot.size * fade);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(i, dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

class SparkField {
  constructor(count = 420) {
    this.count = count;
    this.items = [];
    this.positions = new Float32Array(count * 3);
    this.colors = new Float32Array(count * 3);
    this.cursor = 0;
    for (let i = 0; i < count; i += 1) {
      this.items.push({ life: 0, maxLife: 1, vel: new THREE.Vector3(), drag: 0.9, gravity: 0, color: new THREE.Color() });
      this.positions[i * 3 + 1] = -9999;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    const material = new THREE.PointsMaterial({
      size: 0.34,
      map: radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.35)'),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
  }

  burst(pos, color, count, speed = 4, gravity = 0, drag = 0.9, life = 1) {
    const tone = new THREE.Color(color);
    for (let n = 0; n < count; n += 1) {
      const slot = this.items[this.cursor];
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.count;
      slot.life = life * (0.6 + Math.random() * 0.8);
      slot.maxLife = slot.life;
      slot.gravity = gravity;
      slot.drag = drag;
      slot.vel.set(
        (Math.random() - 0.5) * speed,
        (Math.random() - 0.5) * speed + speed * 0.25,
        (Math.random() - 0.5) * speed,
      );
      this.positions[i * 3] = pos.x + (Math.random() - 0.5) * 0.5;
      this.positions[i * 3 + 1] = pos.y + (Math.random() - 0.5) * 0.5;
      this.positions[i * 3 + 2] = pos.z + (Math.random() - 0.5) * 0.5;
      this.colors[i * 3] = tone.r;
      this.colors[i * 3 + 1] = tone.g;
      this.colors[i * 3 + 2] = tone.b;
    }
    this.points.geometry.attributes.color.needsUpdate = true;
  }

  update(dt) {
    const posAttr = this.points.geometry.attributes.position;
    for (let i = 0; i < this.count; i += 1) {
      const slot = this.items[i];
      if (slot.life <= 0) continue;
      slot.life -= dt;
      const idx = i * 3;
      if (slot.life <= 0) {
        this.positions[idx + 1] = -9999;
        continue;
      }
      slot.vel.y -= slot.gravity * dt;
      const drag = Math.pow(slot.drag, dt * 60);
      slot.vel.multiplyScalar(drag);
      this.positions[idx] += slot.vel.x * dt;
      this.positions[idx + 1] += slot.vel.y * dt;
      this.positions[idx + 2] += slot.vel.z * dt;
      const fade = Math.max(0, Math.min(1, slot.life / slot.maxLife));
      this.colors[idx] *= 0.999;
      if (fade < 0.25) {
        const dim = fade / 0.25;
        this.colors[idx] = Math.max(0, this.colors[idx] * (0.85 + dim * 0.15));
      }
    }
    posAttr.needsUpdate = true;
  }
}

export class View {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xc7adb4, 46, 235);
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.06, 700);
    this.camera.rotation.order = 'YXZ';

    this.atlas = buildAtlasTexture();
    this.chunkMaterial = new THREE.MeshLambertMaterial({ map: this.atlas, vertexColors: true });

    this.chunkGroup = new THREE.Group();
    this.scene.add(this.chunkGroup);
    this.chunkMeshes = new Map();

    this.glowTexture = radialTexture('rgba(255,255,255,0.95)', 'rgba(160,255,238,0.35)');
    this.beamTexture = beamTexture();
    this.crystals = [];

    this.looseMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.02, 1.02, 1.02),
      new THREE.MeshBasicMaterial({
        color: 0xff9a3c,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      500,
    );
    this.looseMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.looseMesh.count = 0;
    this.looseMesh.frustumCulled = false;
    this.looseDummy = new THREE.Object3D();
    this.looseColor = new THREE.Color();
    this.scene.add(this.looseMesh);

    this.highlight = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.006, 1.006, 1.006)),
      new THREE.LineBasicMaterial({ color: 0xfff1d6, transparent: true, opacity: 0.75 }),
    );
    this.highlight.visible = false;
    this.scene.add(this.highlight);

    this.debris = new DebrisField(320);
    this.scene.add(this.debris.mesh);
    this.sparks = new SparkField(420);
    this.scene.add(this.sparks.points);

    this.shake = 0;
    this.camDir = new THREE.Vector3();
    this.setupSky();
    this.setupLights();
    this.resize();
  }

  setupSky() {
    const geometry = new THREE.SphereGeometry(340, 32, 20);
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        topColor: { value: new THREE.Color('#101a33') },
        midColor: { value: new THREE.Color('#476792') },
        horizonColor: { value: new THREE.Color('#e8b295') },
        lowColor: { value: new THREE.Color('#6a4a63') },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        uniform vec3 lowColor;
        void main() {
          float h = vDir.y;
          vec3 col;
          if (h > 0.32) {
            col = mix(midColor, topColor, smoothstep(0.32, 0.95, h));
          } else if (h > 0.0) {
            col = mix(horizonColor, midColor, smoothstep(0.0, 0.32, h));
          } else {
            col = mix(lowColor, horizonColor, smoothstep(-0.3, 0.0, h));
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.sky = new THREE.Mesh(geometry, material);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    // The sun, its stars and the far rocks live on a dome carried along with
    // the eye, so they sit at infinity instead of sliding past when you walk.
    this.skyDome = new THREE.Group();
    this.scene.add(this.skyDome);

    // low sun
    const sunGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: radialTexture('rgba(255,236,205,1)', 'rgba(255,168,110,0.5)'),
        color: 0xffd6a5,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      }),
    );
    sunGlow.position.set(150, 40, -250);
    sunGlow.scale.set(118, 118, 1);
    sunGlow.renderOrder = -9;
    this.skyDome.add(sunGlow);
    this.sunGlow = sunGlow;

    // faint stars still out at dusk
    const starCount = 420;
    const positions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i += 1) {
      const theta = Math.random() * Math.PI * 2;
      const y = 0.12 + Math.random() * 0.86;
      const r = Math.sqrt(1 - y * y);
      const radius = 300;
      positions[i * 3] = Math.cos(theta) * r * radius;
      positions[i * 3 + 1] = y * radius;
      positions[i * 3 + 2] = Math.sin(theta) * r * radius;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0xe4edff,
        size: 1.7,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        depthTest: false,
      }),
    );
    stars.renderOrder = -8;
    this.skyDome.add(stars);

    // far silhouettes of floes sinking into the dusk, kept low and distant
    const rockMaterial = new THREE.MeshLambertMaterial({ color: 0x4d5a80, flatShading: true });
    this.farRocks = [];
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * Math.PI * 2 + 0.4;
      const dist = 175 + (i % 3) * 38;
      const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(5 + (i % 4) * 2.6, 0), rockMaterial);
      mesh.position.set(Math.cos(angle) * dist, -62 + ((i * 13) % 30), Math.sin(angle) * dist);
      mesh.scale.set(1.5, 0.8, 1.2);
      this.scene.add(mesh);
      this.farRocks.push({ mesh, spin: 0.02 + (i % 5) * 0.006 });
    }
  }

  setupLights() {
    this.hemi = new THREE.HemisphereLight(0xc3daf6, 0x8a6478, 1.55);
    this.scene.add(this.hemi);
    this.fill = new THREE.DirectionalLight(0xa9c8ee, 0.85);
    this.fill.position.set(0, 30, 60);
    this.scene.add(this.fill);
    this.fillTarget = new THREE.Object3D();
    this.scene.add(this.fillTarget);
    this.fill.target = this.fillTarget;

    this.sun = new THREE.DirectionalLight(0xffd7ae, 2.25);
    this.sun.position.set(46, 62, -34);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1536, 1536);
    this.sun.shadow.camera.left = -54;
    this.sun.shadow.camera.right = 54;
    this.sun.shadow.camera.top = 54;
    this.sun.shadow.camera.bottom = -54;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 220;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.035;
    this.scene.add(this.sun);
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sunTarget);
    this.sun.target = this.sunTarget;

    const rim = new THREE.DirectionalLight(0x7fa9ff, 0.5);
    rim.position.set(-40, 18, 40);
    this.scene.add(rim);
  }

  setWorld(world) {
    for (const mesh of this.chunkMeshes.values()) {
      this.chunkGroup.remove(mesh);
      mesh.geometry.dispose();
    }
    this.chunkMeshes.clear();
    const keys = new Set();
    for (const key of world.voxels.keys()) {
      const [x, y, z] = unpackKey(key);
      keys.add(chunkKey(Math.floor(x / CHUNK), Math.floor(y / CHUNK), Math.floor(z / CHUNK)));
    }
    for (const key of keys) this.rebuildChunk(key, world);
    world.dirty.clear();
    this.buildCrystals(world);
  }

  rebuildChunk(key, world) {
    const [cx, cy, cz] = key.split(',').map(Number);
    const geometry = buildChunkGeometry(world, cx, cy, cz);
    const existing = this.chunkMeshes.get(key);
    if (existing) {
      this.chunkGroup.remove(existing);
      existing.geometry.dispose();
    }
    if (!geometry) {
      this.chunkMeshes.delete(key);
      return;
    }
    const mesh = new THREE.Mesh(geometry, this.chunkMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.chunkGroup.add(mesh);
    this.chunkMeshes.set(key, mesh);
  }

  updateChunks(world) {
    if (world.dirty.size === 0) return;
    for (const key of world.dirty) this.rebuildChunk(key, world);
    world.dirty.clear();
  }

  buildCrystals(world) {
    for (const crystal of this.crystals) {
      this.scene.remove(crystal.group);
      crystal.group.traverse((child) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) child.material.dispose();
      });
    }
    this.crystals = [];

    for (const data of world.crystals) {
      const group = new THREE.Group();
      group.position.set(data.x, data.y, data.z);

      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.62, 0),
        new THREE.MeshStandardMaterial({
          color: 0x9df4e4,
          emissive: 0x2ec9b8,
          emissiveIntensity: 0.55,
          roughness: 0.16,
          metalness: 0.3,
          flatShading: true,
        }),
      );
      core.scale.y = 1.7;
      group.add(core);

      const halo = new THREE.Mesh(
        new THREE.OctahedronGeometry(1.0, 0),
        new THREE.MeshBasicMaterial({
          color: 0xa6fff0,
          wireframe: true,
          transparent: true,
          opacity: 0.35,
          depthWrite: false,
        }),
      );
      halo.scale.y = 1.5;
      group.add(halo);

      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.glowTexture,
          color: 0x8ff6e6,
          transparent: true,
          opacity: 0.5,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      glow.scale.set(3.2, 3.2, 1);
      group.add(glow);

      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.44, 74, 10, 1, true),
        new THREE.MeshBasicMaterial({
          map: this.beamTexture,
          color: 0x9ff2e6,
          transparent: true,
          opacity: 0.16,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      beam.position.y = 37;
      group.add(beam);

      const light = new THREE.PointLight(0x7df2e0, 14, 16, 2);
      group.add(light);

      group.position.set(data.x, data.y, data.z);
      this.scene.add(group);
      this.crystals.push({
        group,
        core,
        halo,
        glow,
        beam,
        light,
        data,
        taken: false,
        anim: 0,
        // Seeded, not random: the staged screenshots and a replayed run must
        // find every shard bobbing in exactly the same place.
        phase: hash3(data.index, 11, 5) * Math.PI * 2,
      });
    }
  }

  collectCrystal(index) {
    const crystal = this.crystals.find((c) => c.data.index === index && !c.taken);
    if (!crystal) return;
    crystal.taken = true;
    crystal.anim = 0.001;
  }

  hideCrystal(index) {
    const crystal = this.crystals.find((c) => c.data.index === index);
    if (crystal) {
      crystal.taken = true;
      crystal.anim = 1;
      crystal.group.visible = false;
    }
  }

  showLoose(crumble, time) {
    const entries = crumble.loose;
    const dummy = this.looseDummy;
    let count = 0;
    if (entries.size > 0) {
      const color = this.looseColor;
      for (const [key, entry] of entries) {
        if (count >= 500) break;
        const [x, y, z] = unpackKey(key);
        const urgency = 1 - Math.max(0, Math.min(1, entry.life / entry.total));
        const pulse = 0.5 + 0.5 * Math.sin(time * (7 + urgency * 12) + (key % 97));
        dummy.position.set(x + 0.5, y + 0.5, z + 0.5);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1.018 + pulse * 0.02);
        dummy.updateMatrix();
        this.looseMesh.setMatrixAt(count, dummy.matrix);
        const heat = 0.7 + pulse * 0.5 + urgency * 0.5;
        color.setRGB(heat, 0.42 + pulse * 0.3, 0.12 + urgency * 0.25);
        this.looseMesh.setColorAt(count, color);
        count += 1;
      }
    }
    this.looseMesh.count = count;
    this.looseMesh.instanceMatrix.needsUpdate = true;
    if (this.looseMesh.instanceColor) this.looseMesh.instanceColor.needsUpdate = true;
  }

  setHighlight(target) {
    if (!target) {
      this.highlight.visible = false;
      return;
    }
    this.highlight.visible = true;
    this.highlight.position.set(target.x + 0.5, target.y + 0.5, target.z + 0.5);
  }

  addShake(amount) {
    this.shake = Math.min(0.28, this.shake + amount);
  }

  update(dt, time) {
    for (const crystal of this.crystals) {
      if (crystal.taken) {
        if (crystal.anim > 0 && crystal.anim < 1) {
          crystal.anim = Math.min(1, crystal.anim + dt * 2.6);
          const t = crystal.anim;
          crystal.group.scale.setScalar(1 + t * 2.4);
          crystal.group.visible = t < 1;
          crystal.glow.material.opacity = 0.9 * (1 - t);
          crystal.core.material.emissiveIntensity = 0.9 * (1 - t);
          crystal.beam.material.opacity = 0.55 * (1 - t);
          crystal.light.intensity = 14 * (1 - t);
        }
        continue;
      }
      crystal.phase += dt;
      const bob = Math.sin(crystal.phase * 1.4) * 0.12;
      crystal.core.position.y = bob;
      crystal.halo.position.y = bob;
      crystal.glow.position.y = bob;
      crystal.core.rotation.y += dt * 0.9;
      crystal.halo.rotation.y -= dt * 0.55;
      crystal.halo.rotation.x += dt * 0.2;
      const pulse = 0.8 + Math.sin(crystal.phase * 2.2) * 0.15;
      crystal.glow.scale.set(3.1 * pulse, 3.1 * pulse, 1);
      crystal.core.material.emissiveIntensity = 0.45 + pulse * 0.16;
    }

    for (const rock of this.farRocks) {
      rock.mesh.rotation.y += rock.spin * dt;
      rock.mesh.rotation.x += rock.spin * 0.3 * dt;
    }

    this.debris.update(dt);
    this.sparks.update(dt);
    this.shake = Math.max(0, this.shake - dt * 0.9);
  }

  applyCamera(pos, yaw, pitch) {
    const shake = this.shake;
    this.camera.position.set(
      pos.x + (Math.random() - 0.5) * shake,
      pos.y + (Math.random() - 0.5) * shake,
      pos.z + (Math.random() - 0.5) * shake,
    );
    this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
    this.sky.position.copy(this.camera.position);
    this.skyDome.position.copy(this.camera.position);
    this.sunTarget.position.set(pos.x, pos.y - 6, pos.z);
    this.sun.position.set(pos.x + 46, pos.y + 62, pos.z - 34);
    // A soft fill from behind the eye so flanks turned away from the sun still read.
    const dir = this.camera.getWorldDirection(this.camDir);
    this.fill.position.set(pos.x - dir.x * 24, pos.y + 14, pos.z - dir.z * 24);
    this.fillTarget.position.copy(pos);
  }

  resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
