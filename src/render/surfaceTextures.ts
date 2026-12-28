import * as THREE from 'three';
import { mulberry32 } from '../util/noise';

/**
 * Small procedural PBR texture sets (color + normal + roughness) for props and
 * weapons: leather, brushed metal, twine, scuffed plastic. Generated once on a
 * canvas from a height function; the normal map is a Sobel of that height.
 */
export interface SurfaceSet { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture }

function build(
  w: number, h: number,
  fn: (x: number, y: number, rng: () => number) => { c: [number, number, number]; h: number; r: number },
  normalStrength: number, seed: number,
): SurfaceSet {
  const rng = mulberry32(seed);
  const col = new Uint8ClampedArray(w * h * 4);
  const rough = new Uint8ClampedArray(w * h * 4);
  const hgt = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const s = fn(x / w, y / h, rng);
    col.set([s.c[0] * 255, s.c[1] * 255, s.c[2] * 255, 255], i * 4);
    const rv = Math.max(0, Math.min(1, s.r)) * 255;
    rough.set([rv, rv, rv, 255], i * 4);
    hgt[i] = s.h;
  }
  const nrm = new Uint8ClampedArray(w * h * 4);
  const H = (x: number, y: number) => hgt[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * normalStrength;
    const dy = (H(x, y + 1) - H(x, y - 1)) * normalStrength;
    const l = Math.hypot(dx, dy, 1);
    nrm.set([(-dx / l * 0.5 + 0.5) * 255, (dy / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], (y * w + x) * 4);
  }
  const tex = (data: Uint8ClampedArray, srgb: boolean) => {
    const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: tex(col, true), normalMap: tex(nrm, false), roughnessMap: tex(rough, false) };
}

/** Cheap tileable value noise on a grid of `n` cells. */
function vnoise(n: number, seed: number) {
  const r = mulberry32(seed);
  const g = Array.from({ length: n * n }, () => r());
  const at = (x: number, y: number) => g[((y % n) + n) % n * n + ((x % n) + n) % n];
  return (u: number, v: number) => {
    const x = u * n, y = v * n;
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

const cache = new Map<string, SurfaceSet>();
function cached(key: string, make: () => SurfaceSet): SurfaceSet {
  let s = cache.get(key);
  if (!s) { s = make(); cache.set(key, s); }
  return s;
}

export function leather(base = 0x6b4426): SurfaceSet {
  return cached(`leather-${base}`, () => {
    const n1 = vnoise(24, 3), n2 = vnoise(64, 4), n3 = vnoise(8, 5);
    const c = new THREE.Color(base);
    return build(256, 256, (u, v) => {
      // Pebbled grain + a few creases + worn lighter patches
      const grain = Math.pow(n2(u, v), 2);
      const crease = Math.pow(1 - Math.abs(n1(u * 0.7, v * 1.3) * 2 - 1), 12);
      const wear = n3(u, v);
      const k = 0.8 + grain * 0.25 + wear * 0.25 - crease * 0.35;
      return { c: [c.r * k, c.g * k, c.b * k], h: grain * 0.6 - crease, r: 0.55 + grain * 0.2 - wear * 0.15 };
    }, 2.5, 11);
  });
}

export function brushedMetal(base = 0x9aa0a6): SurfaceSet {
  return cached(`metal-${base}`, () => {
    const c = new THREE.Color(base);
    const streak = new Float32Array(512);
    const r = mulberry32(9);
    for (let i = 0; i < streak.length; i++) streak[i] = r();
    const scuff = vnoise(12, 7);
    return build(256, 256, (u, v) => {
      // Fine directional brushing along U, plus blotchy scuffs
      const s = streak[Math.floor(v * 511)] * 0.6 + streak[Math.floor(v * 511 * 0.37) % 512] * 0.4;
      const sc = scuff(u, v);
      const k = 0.88 + s * 0.14 - Math.max(0, sc - 0.6) * 0.3;
      return { c: [c.r * k, c.g * k, c.b * k], h: s * 0.3, r: 0.22 + s * 0.18 + Math.max(0, sc - 0.55) * 0.5 };
    }, 1.2, 13);
  });
}

export function twine(): SurfaceSet {
  return cached('twine', () => build(64, 64, (u, v) => {
    // Twisted fibres: diagonal ridges
    const ridge = 0.5 + 0.5 * Math.sin((u * 4 + v * 2) * Math.PI * 2);
    const fib = 0.5 + 0.5 * Math.sin((u * 40 + v * 13) * Math.PI * 2);
    const k = 0.7 + ridge * 0.25 + fib * 0.05;
    return { c: [0.78 * k, 0.66 * k, 0.46 * k], h: ridge + fib * 0.15, r: 0.9 };
  }, 3, 17));
}

export function scuffedPlastic(base: number): SurfaceSet {
  return cached(`plastic-${base}`, () => {
    const n = vnoise(32, 21), m = vnoise(6, 22);
    const c = new THREE.Color(base);
    return build(128, 128, (u, v) => {
      const k = 0.95 + n(u, v) * 0.06;
      const scr = Math.pow(Math.abs(Math.sin((u * 3 + v * 7 + n(u, v)) * 40)), 60) * (m(u, v) > 0.6 ? 1 : 0);
      return { c: [c.r * k, c.g * k, c.b * k], h: n(u, v) * 0.15 - scr * 0.3, r: 0.3 + n(u, v) * 0.1 + scr * 0.4 };
    }, 1, 23);
  });
}

/** Clone a set with a UV repeat (textures share the image). */
export function repeated(s: SurfaceSet, x: number, y: number): SurfaceSet {
  const r = (t: THREE.Texture) => { const c = t.clone(); c.repeat.set(x, y); c.needsUpdate = true; return c; };
  return { map: r(s.map), normalMap: r(s.normalMap), roughnessMap: r(s.roughnessMap) };
}
