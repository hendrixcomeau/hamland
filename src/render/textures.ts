import * as THREE from 'three';
import { mulberry32 } from '../util/noise';

/**
 * Procedurally generated, tileable PBR-ish textures (albedo + normal maps).
 * Generated once at startup on a canvas so the project needs no binary assets.
 */

function hash(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2246822519);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/** Tileable value noise: lattice wraps every `period` cells (optionally a different period in Y). */
function tnoise(x: number, y: number, period: number, seed: number, periodY = period): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const m = (a: number) => ((a % period) + period) % period;
  const n = (a: number) => ((a % periodY) + periodY) % periodY;
  const a = hash(m(xi), n(yi), seed), b = hash(m(xi + 1), n(yi), seed);
  const c = hash(m(xi), n(yi + 1), seed), d = hash(m(xi + 1), n(yi + 1), seed);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

function tfbm(x: number, y: number, period: number, octaves: number, seed: number, periodY = period): number {
  let s = 0, amp = 0.5, norm = 0, p = period, py = periodY, f = 1;
  for (let o = 0; o < octaves; o++) {
    s += tnoise(x * f, y * f, p, seed + o, py) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
    p *= 2;
    py *= 2;
  }
  return s / norm;
}

class TexBuilder {
  readonly color: Float32Array;
  readonly height: Float32Array;
  constructor(readonly w: number, readonly h: number = w) {
    this.color = new Float32Array(w * this.h * 4).fill(1);
    this.height = new Float32Array(w * this.h);
  }
  forEach(fn: (u: number, v: number, i: number) => void) {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) fn(x / this.w, y / this.h, y * this.w + x);
  }
  set(i: number, r: number, g: number, b: number, a = 1) {
    this.color[i * 4] = r; this.color[i * 4 + 1] = g; this.color[i * 4 + 2] = b; this.color[i * 4 + 3] = a;
  }
  /** Stamp a soft dome (pebble / bump) into color + height with wraparound. */
  stamp(cx: number, cy: number, r: number, hgt: number, col: [number, number, number] | null, blend = 1) {
    const R = Math.ceil(r);
    for (let dy = -R; dy <= R; dy++)
      for (let dx = -R; dx <= R; dx++) {
        const d = Math.hypot(dx, dy) / r;
        if (d > 1) continue;
        const x = (((Math.round(cx) + dx) % this.w) + this.w) % this.w;
        const y = (((Math.round(cy) + dy) % this.h) + this.h) % this.h;
        const i = y * this.w + x;
        const k = Math.sqrt(1 - d * d);
        this.height[i] = Math.max(this.height[i], hgt * k);
        if (col) {
          const shade = 0.75 + 0.35 * k;
          const t = blend * Math.min(1, (1 - d) * 3);
          for (let c = 0; c < 3; c++) this.color[i * 4 + c] += (col[c] * shade - this.color[i * 4 + c]) * t;
        }
      }
  }
  colorTexture(repeat = 1): THREE.Texture {
    const canvas = document.createElement('canvas');
    canvas.width = this.w; canvas.height = this.h;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(this.w, this.h);
    for (let i = 0; i < this.color.length; i++) img.data[i] = Math.max(0, Math.min(255, this.color[i] * 255));
    ctx.putImageData(img, 0, 0);
    return finish(new THREE.CanvasTexture(canvas), true, repeat);
  }
  normalTexture(strength: number, repeat = 1): THREE.Texture {
    const canvas = document.createElement('canvas');
    canvas.width = this.w; canvas.height = this.h;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(this.w, this.h);
    const H = (x: number, y: number) => this.height[(((y % this.h) + this.h) % this.h) * this.w + (((x % this.w) + this.w) % this.w)];
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
        const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
        const len = Math.hypot(dx, dy, 1);
        const i = (y * this.w + x) * 4;
        img.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
        img.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
        img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
        img.data[i + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
    return finish(new THREE.CanvasTexture(canvas), false, repeat);
  }
}

function finish(tex: THREE.Texture, srgb: boolean, repeat: number): THREE.Texture {
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const hex = (c: number): [number, number, number] => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
const mix3 = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t,
];

export interface GroundSet {
  grass: THREE.Texture; grassN: THREE.Texture;
  dirt: THREE.Texture; dirtN: THREE.Texture;
  sand: THREE.Texture; sandN: THREE.Texture;
  rock: THREE.Texture; rockN: THREE.Texture;
}

let groundCache: GroundSet | null = null;

export function groundTextures(): GroundSet {
  if (groundCache) return groundCache;
  const S = 512;
  const rng = mulberry32(42);

  // Mossy meadow soil with blade litter
  const g = new TexBuilder(S);
  const gA = hex(0x3d5a22), gB = hex(0x5f7a2c), gC = hex(0x4a3b24);
  g.forEach((u, v, i) => {
    const n = tfbm(u * 8, v * 8, 8, 5, 1);
    const m = tfbm(u * 4, v * 4, 4, 3, 7);
    const c = mix3(mix3(gA, gB, n), gC, Math.max(0, m - 0.55) * 2);
    g.set(i, c[0], c[1], c[2]);
    g.height[i] = n * 0.4;
  });
  for (let k = 0; k < 5000; k++) {
    const x = rng() * S, y = rng() * S, a = rng() * Math.PI, len = 3 + rng() * 6;
    const col = rng() < 0.2 ? hex(0x7a6844) : mix3(hex(0x3f5f22), hex(0x6f8f38), rng());
    for (let s = 0; s < len; s++) g.stamp(x + Math.cos(a) * s, y + Math.sin(a) * s, 0.9, 0.12, col, 0.6);
  }

  // Dirt with pebbles
  const d = new TexBuilder(S);
  const dA = hex(0x5b4330), dB = hex(0x7a5c40);
  d.forEach((u, v, i) => {
    const n = tfbm(u * 10, v * 10, 10, 5, 3);
    const c = mix3(dA, dB, n);
    d.set(i, c[0], c[1], c[2]);
    d.height[i] = n * 0.6;
  });
  for (let k = 0; k < 260; k++) {
    const r = 1.5 + rng() * rng() * 7;
    d.stamp(rng() * S, rng() * S, r, 0.5 + r * 0.2, mix3(hex(0x5f574d), hex(0x857a6a), rng()), 0.85);
  }

  // Damp sand / mud near water
  const s = new TexBuilder(S);
  const sA = hex(0x8f7b5c), sB = hex(0xb5a07a);
  s.forEach((u, v, i) => {
    const n = tfbm(u * 32, v * 32, 32, 3, 5);
    const r = tfbm(u * 6, v * 6, 6, 3, 9);
    const c = mix3(sA, sB, n * 0.6 + r * 0.4);
    s.set(i, c[0], c[1], c[2]);
    s.height[i] = n * 0.5 + Math.sin((u + r * 0.2) * Math.PI * 24) * 0.15;
  });

  // Stone
  const r = new TexBuilder(S);
  r.forEach((u, v, i) => {
    const n = tfbm(u * 6, v * 6, 6, 6, 11);
    const crack = Math.abs(tfbm(u * 5, v * 5, 5, 4, 13) - 0.5) < 0.02 ? 0.55 : 1;
    const c = mix3(hex(0x6e6a62), hex(0x9c978c), n);
    r.set(i, c[0] * crack, c[1] * crack, c[2] * crack);
    r.height[i] = n * (crack < 1 ? 0.3 : 1);
  });

  groundCache = {
    grass: g.colorTexture(), grassN: g.normalTexture(1.2),
    dirt: d.colorTexture(), dirtN: d.normalTexture(1.4),
    sand: s.colorTexture(), sandN: s.normalTexture(2),
    rock: r.colorTexture(), rockN: r.normalTexture(4),
  };
  return groundCache;
}

let barkCache: { map: THREE.Texture; normal: THREE.Texture } | null = null;
export function barkTextures() {
  if (barkCache) return barkCache;
  const b = new TexBuilder(256, 512);
  b.forEach((u, v, i) => {
    const ridge = 1 - Math.abs(tfbm(u * 12, v * 3, 12, 4, 21, 3) * 2 - 1);
    const fine = tfbm(u * 32, v * 16, 32, 3, 23, 16);
    const h = Math.pow(ridge, 1.6) * 0.8 + fine * 0.2;
    const c = mix3(hex(0x2e231b), hex(0x6d5a48), h);
    const moss = Math.max(0, tfbm(u * 4, v * 2, 4, 3, 25, 2) - 0.58) * 3;
    const cc = mix3(c, hex(0x4f6b2a), Math.min(0.8, moss));
    b.set(i, cc[0], cc[1], cc[2]);
    b.height[i] = h;
  });
  barkCache = { map: b.colorTexture(), normal: b.normalTexture(6) };
  return barkCache;
}

let leafCache: THREE.Texture | null = null;
/** RGBA cluster of leaves for canopy cards. */
export function leafClusterTexture(): THREE.Texture {
  if (leafCache) return leafCache;
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  const rng = mulberry32(77);
  for (let k = 0; k < 46; k++) {
    const a = rng() * Math.PI * 2, rad = Math.sqrt(rng()) * S * 0.36;
    const x = S / 2 + Math.cos(a) * rad, y = S / 2 + Math.sin(a) * rad;
    const len = 26 + rng() * 22;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rng() * Math.PI * 2);
    const l = 30 + rng() * 22;
    ctx.fillStyle = `hsl(${88 + rng() * 30}, ${45 + rng() * 20}%, ${l}%)`;
    ctx.beginPath();
    ctx.ellipse(0, 0, len * 0.38, len * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `hsla(80, 40%, ${l + 15}%, 0.6)`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -len * 0.65);
    ctx.lineTo(0, len * 0.65);
    ctx.stroke();
    ctx.restore();
  }
  leafCache = finish(new THREE.CanvasTexture(canvas), true, 1);
  return leafCache;
}

let waterCache: THREE.Texture | null = null;
export function waterNormalTexture(): THREE.Texture {
  if (waterCache) return waterCache;
  const w = new TexBuilder(256);
  w.forEach((u, v, i) => {
    w.height[i] = tfbm(u * 8, v * 8, 8, 4, 31) * 0.7 + tfbm(u * 24, v * 24, 24, 2, 33) * 0.3;
  });
  waterCache = w.normalTexture(10, 1);
  return waterCache;
}

let ringsCache: THREE.Texture | null = null;
export function woodRingsTexture(): THREE.Texture {
  if (ringsCache) return ringsCache;
  const t = new TexBuilder(256);
  t.forEach((u, v, i) => {
    const dx = u - 0.5, dy = v - 0.5;
    const r = Math.hypot(dx, dy) + tfbm(u * 4, v * 4, 4, 3, 41) * 0.03;
    const ring = 0.5 + 0.5 * Math.sin(r * 140);
    const c = mix3(hex(0x8a6440), hex(0xc49a6c), ring * 0.6 + 0.3);
    const edge = r > 0.46 ? 0.45 : 1;
    t.set(i, c[0] * edge, c[1] * edge, c[2] * edge);
  });
  ringsCache = t.colorTexture();
  ringsCache.wrapS = ringsCache.wrapT = THREE.ClampToEdgeWrapping;
  return ringsCache;
}
