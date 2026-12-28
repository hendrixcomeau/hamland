import * as THREE from 'three';

export type ParticleKind = 'dirt' | 'spore' | 'sparkle' | 'pappus' | 'crumb' | 'splash' | 'zzz' | 'spark' | 'chip' | 'smoke' | 'grassbit' | 'flash' | 'pollen' | 'goo' | 'juice';

interface Spec {
  life: [number, number];
  size: [number, number];
  speed: [number, number];
  up: number;
  gravity: number;
  drag: number;
  colors: number[];
  alpha: number;
  additive: boolean;
  /** Grow (spores) or shrink (dirt) over life. */
  growth: number;
  wind: number;
}

const SPECS: Record<ParticleKind, Spec> = {
  dirt: { life: [0.5, 0.9], size: [0.035, 0.07], speed: [0.8, 1.8], up: 1.8, gravity: 9, drag: 0.5, colors: [0x5a4230, 0x6d5038, 0x4a3524], alpha: 1, additive: false, growth: -0.4, wind: 0 },
  spore: { life: [1.6, 2.8], size: [0.18, 0.4], speed: [0.3, 1.1], up: 0.6, gravity: -0.15, drag: 1.6, colors: [0xcfc59a, 0xd8d2b0, 0xbab07c], alpha: 0.45, additive: false, growth: 1.4, wind: 0.3 },
  sparkle: { life: [0.4, 0.8], size: [0.05, 0.11], speed: [0.4, 1.4], up: 1, gravity: 0.5, drag: 1.2, colors: [0xfff2b0, 0xffffff, 0xffd27a], alpha: 1, additive: true, growth: -0.6, wind: 0 },
  pappus: { life: [4, 7], size: [0.06, 0.1], speed: [0.3, 0.9], up: 0.8, gravity: -0.05, drag: 0.6, colors: [0xffffff, 0xf3efe6], alpha: 0.95, additive: false, growth: 0, wind: 1 },
  crumb: { life: [0.4, 0.7], size: [0.02, 0.035], speed: [0.3, 0.8], up: 0.8, gravity: 8, drag: 0.3, colors: [0x3a3330, 0xd8cdb5], alpha: 1, additive: false, growth: 0, wind: 0 },
  splash: { life: [0.4, 0.7], size: [0.03, 0.06], speed: [0.6, 1.4], up: 2.2, gravity: 9, drag: 0.2, colors: [0xcfe8ff, 0xffffff], alpha: 0.85, additive: false, growth: -0.3, wind: 0 },
  spark: { life: [0.15, 0.35], size: [0.025, 0.05], speed: [2.5, 6], up: 1.5, gravity: 9, drag: 1, colors: [0xffd27a, 0xffb347, 0xfff3c4], alpha: 1, additive: true, growth: -0.7, wind: 0 },
  chip: { life: [0.5, 0.9], size: [0.03, 0.06], speed: [1.5, 3.5], up: 2, gravity: 10, drag: 0.6, colors: [0x8a6440, 0xc49a6c, 0x5a4030], alpha: 1, additive: false, growth: -0.3, wind: 0 },
  smoke: { life: [1.2, 2.2], size: [0.35, 0.7], speed: [0.3, 1.2], up: 1.2, gravity: -0.4, drag: 1.5, colors: [0x6e6860, 0x8a8278, 0x55504a], alpha: 0.5, additive: false, growth: 1.8, wind: 0.4 },
  grassbit: { life: [0.5, 0.9], size: [0.03, 0.06], speed: [1, 2.5], up: 2.2, gravity: 7, drag: 0.8, colors: [0x4f7f2a, 0x6c9a35, 0x3f6b22], alpha: 1, additive: false, growth: -0.2, wind: 0.3 },
  flash: { life: [0.05, 0.09], size: [0.25, 0.4], speed: [0, 0.1], up: 0, gravity: 0, drag: 0, colors: [0xfff1c0, 0xffd27a], alpha: 1, additive: true, growth: 0.5, wind: 0 },
  pollen: { life: [0.6, 1.2], size: [0.03, 0.06], speed: [0.6, 1.8], up: 0.8, gravity: 1.5, drag: 1.4, colors: [0xffd84a, 0xffc21a, 0xfff08a], alpha: 1, additive: true, growth: -0.4, wind: 0.4 },
  goo: { life: [0.4, 0.8], size: [0.03, 0.07], speed: [1.2, 3], up: 1.4, gravity: 9, drag: 0.5, colors: [0x5fbf2a, 0x8ce04a, 0x3f8f1a], alpha: 1, additive: false, growth: -0.3, wind: 0 },
  juice: { life: [0.4, 0.9], size: [0.03, 0.08], speed: [1.5, 3.5], up: 1.6, gravity: 9, drag: 0.4, colors: [0x6a1a8a, 0x8a2ab0, 0x4a0e66], alpha: 1, additive: false, growth: -0.2, wind: 0 },
  zzz: { life: [1.8, 2.2], size: [0.08, 0.12], speed: [0.05, 0.15], up: 0.35, gravity: -0.1, drag: 0.5, colors: [0xdfe6ff], alpha: 0.9, additive: true, growth: 0.8, wind: 0.2 },
};

const MAX = 1500;

class Pool {
  readonly points: THREE.Points;
  private readonly pos = new Float32Array(MAX * 3);
  private readonly col = new Float32Array(MAX * 3);
  private readonly size = new Float32Array(MAX);
  private readonly alpha = new Float32Array(MAX);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly life = new Float32Array(MAX);
  private readonly maxLife = new Float32Array(MAX);
  private readonly baseSize = new Float32Array(MAX);
  private readonly specIdx = new Uint8Array(MAX);
  private readonly seed = new Float32Array(MAX);
  private count = 0;
  readonly material: THREE.ShaderMaterial;

  constructor(additive: boolean, private readonly specs: Spec[]) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 800 }, uExposure: { value: 1 } },
      vertexShader: `
        attribute float size; attribute float alpha; attribute vec3 color;
        uniform float uScale;
        varying vec3 vColor; varying float vAlpha;
        void main() {
          vColor = color; vAlpha = alpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * uScale / max(0.05, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform float uExposure;
        varying vec3 vColor; varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d) * 2.0;
          float a = smoothstep(1.0, 0.35, r) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor * uExposure, a);
        }`,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  emit(specIndex: number, origin: THREE.Vector3, n: number, dir?: THREE.Vector3, spread = 1): void {
    const s = this.specs[specIndex];
    const c = new THREE.Color();
    for (let k = 0; k < n; k++) {
      if (this.count >= MAX) return;
      const i = this.count++;
      const r = (a: [number, number]) => a[0] + Math.random() * (a[1] - a[0]);
      const sp = r(s.speed);
      let vx = (Math.random() - 0.5) * 2 * spread, vy = Math.random() * s.up, vz = (Math.random() - 0.5) * 2 * spread;
      if (dir) { vx += dir.x; vy += dir.y; vz += dir.z; }
      const len = Math.hypot(vx, vy, vz) || 1;
      this.vel.set([(vx / len) * sp, (vy / len) * sp + s.up * 0.5, (vz / len) * sp], i * 3);
      this.pos.set([origin.x + (Math.random() - 0.5) * 0.08, origin.y + Math.random() * 0.05, origin.z + (Math.random() - 0.5) * 0.08], i * 3);
      c.setHex(s.colors[Math.floor(Math.random() * s.colors.length)]);
      this.col.set([c.r, c.g, c.b], i * 3);
      this.maxLife[i] = this.life[i] = r(s.life);
      this.baseSize[i] = r(s.size);
      this.specIdx[i] = specIndex;
      this.seed[i] = Math.random() * 100;
    }
  }

  update(dt: number, time: number): void {
    let i = 0;
    while (i < this.count) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        // swap-remove
        const last = --this.count;
        if (i !== last) {
          for (let c = 0; c < 3; c++) {
            this.pos[i * 3 + c] = this.pos[last * 3 + c];
            this.vel[i * 3 + c] = this.vel[last * 3 + c];
            this.col[i * 3 + c] = this.col[last * 3 + c];
          }
          this.life[i] = this.life[last];
          this.maxLife[i] = this.maxLife[last];
          this.baseSize[i] = this.baseSize[last];
          this.specIdx[i] = this.specIdx[last];
          this.seed[i] = this.seed[last];
        }
        continue;
      }
      const s = this.specs[this.specIdx[i]];
      const t = 1 - this.life[i] / this.maxLife[i];
      const drag = Math.exp(-s.drag * dt);
      this.vel[i * 3] *= drag;
      this.vel[i * 3 + 2] *= drag;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * drag - s.gravity * dt;
      const sway = s.wind * Math.sin(time * 1.3 + this.seed[i]) * 0.4;
      this.pos[i * 3] += (this.vel[i * 3] + s.wind * 0.35 + sway) * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += (this.vel[i * 3 + 2] + s.wind * 0.15) * dt;
      this.size[i] = this.baseSize[i] * Math.max(0.05, 1 + s.growth * t);
      const fadeIn = Math.min(1, t * 8);
      this.alpha[i] = s.alpha * fadeIn * (1 - t * t);
      i++;
    }
    const geo = this.points.geometry;
    geo.setDrawRange(0, this.count);
    for (const name of ['position', 'color', 'size', 'alpha']) (geo.attributes[name] as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** Two point pools (normal + additive) shared by every effect in the game. */
export class Particles {
  private readonly kinds = Object.keys(SPECS) as ParticleKind[];
  private readonly normal: Pool;
  private readonly additive: Pool;
  private time = 0;

  constructor(scene: THREE.Scene) {
    const specs = this.kinds.map((k) => SPECS[k]);
    this.normal = new Pool(false, specs);
    this.additive = new Pool(true, specs);
    this.normal.points.userData.noAO = true;
    this.additive.points.userData.noAO = true;
    scene.add(this.normal.points, this.additive.points);
  }

  emit(kind: ParticleKind, at: THREE.Vector3, n: number, dir?: THREE.Vector3, spread = 1): void {
    const idx = this.kinds.indexOf(kind);
    (SPECS[kind].additive ? this.additive : this.normal).emit(idx, at, n, dir, spread);
  }

  update(dt: number, camera: THREE.PerspectiveCamera, viewportHeight: number, exposure: number): void {
    this.time += dt;
    const scale = viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    for (const p of [this.normal, this.additive]) {
      p.material.uniforms.uScale.value = scale;
      p.material.uniforms.uExposure.value = exposure;
      p.update(dt, this.time);
    }
  }
}
