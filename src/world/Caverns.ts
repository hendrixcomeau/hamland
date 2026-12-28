import * as THREE from 'three';
import { createNoise2D, fbm, mulberry32, smoothstep, lerp, type Noise2D } from '../util/noise';
import { box, cyl, type Collider } from '../game/Physics';
import { barkTextures } from '../render/textures';

/**
 * The Deep Caverns: a big, hand-laid cave system under the meadow.
 *
 * Like the burrow tunnels it lives in a sealed region of the world (x > CAVE_MIN_X)
 * so the regular physics, AI, projectiles and loot all just work: the caverns
 * report their own floor height, walls (`blocked`) and colliders.
 *
 * Geometry comes from a 2D signed-distance layout of themed chambers joined by
 * winding passages. A floor sheet curls up into walls and a ceiling sheet domes
 * down to meet it. Glowing things (crystals, mushrooms, lava, lanterns, the lake)
 * register as light sources whose coloured glow is baked into the rock at build
 * time, so the caves look richly lit for almost no runtime cost; a handful of
 * real lights near the camera add the dynamic sparkle.
 */
export const CAVE_X = 20000;
export const CAVE_Y = 40;
/** Everything past this x belongs to the caverns. */
export const CAVE_MIN_X = 19000;

export type CaveTheme = 'entry' | 'shroom' | 'crystal' | 'lake' | 'magma' | 'warren' | 'vault' | 'grotto' | 'passage';

interface CNode { id: CaveTheme; x: number; z: number; r: number; f: number; h: number }
// Local layout (metres from the cave origin). f = floor height, h = ceiling height.
const NODES: CNode[] = [
  { id: 'entry', x: 0, z: 0, r: 9, f: 0, h: 9 },
  { id: 'shroom', x: 36, z: 14, r: 16, f: -1.5, h: 13 },
  { id: 'crystal', x: 22, z: -34, r: 12, f: 2, h: 11 },
  { id: 'lake', x: 78, z: 4, r: 18, f: -3, h: 16 },
  { id: 'magma', x: 60, z: -44, r: 13, f: 1, h: 11 },
  { id: 'warren', x: 102, z: -36, r: 16, f: 0, h: 9 },
  { id: 'vault', x: 130, z: -12, r: 7.5, f: 1, h: 7 },
  { id: 'grotto', x: -8, z: 30, r: 6.5, f: 0.5, h: 6 },
];
const LINKS: [CaveTheme, CaveTheme, number][] = [
  ['entry', 'shroom', 3.2], ['entry', 'crystal', 2.6], ['shroom', 'lake', 3.6], ['crystal', 'magma', 2.8],
  ['magma', 'warren', 3.2], ['lake', 'warren', 3.4], ['warren', 'vault', 2.2], ['entry', 'grotto', 1.5], ['shroom', 'crystal', 2.3],
];

const THEME_TINT: Record<CaveTheme, number> = {
  entry: 0x7a6a58, shroom: 0x4a6660, crystal: 0x6a5f80, lake: 0x4a5866, magma: 0x4a3832,
  warren: 0x7a6044, vault: 0x9a8458, grotto: 0x587048, passage: 0x6a6056,
};
const THEMES: CaveTheme[] = ['entry', 'shroom', 'crystal', 'lake', 'magma', 'warren', 'vault', 'grotto', 'passage'];

interface Passage { a: CNode; b: CNode; w: number; pts: THREE.Vector2[] }
interface Glow { p: THREE.Vector3; c: THREE.Color; r: number }

export interface Vein { id: string; pos: THREE.Vector3; group: THREE.Group; mined: boolean }
export interface Rubble { id: string; pos: THREE.Vector3; group: THREE.Group; collider: Collider; cleared: boolean }
export interface CaveDenSpec { key: string; center: THREE.Vector3; roster: ('scout' | 'slinger' | 'brute')[]; patrol: THREE.Vector3[] }
export interface CaveLootSpec { id: string; pos: THREE.Vector3; rarity: 'rare' | 'epic' | 'legendary' }

const C = 0.7; // grid cell (m)
const TILE = 32; // cells per mesh tile

export class Caverns {
  readonly root = new THREE.Group();
  built = false;
  // Field grid
  private readonly x0: number;
  private readonly z0: number;
  private readonly nx: number;
  private readonly nz: number;
  private D!: Float32Array; // signed distance to open cave (negative inside)
  private F!: Float32Array; // floor base height (world y)
  private H!: Float32Array; // ceiling height above the floor
  private tint!: Float32Array;
  private W!: Float32Array; // lake water surface y (or -1e9)
  private L!: Uint8Array; // lava trough
  private readonly passages: Passage[] = [];
  private readonly noise: Noise2D;
  private readonly noise2: Noise2D;
  private readonly glows: Glow[] = [];
  private readonly colliderCells = new Map<string, Collider[]>();
  private readonly tiles: { cx: number; cz: number; meshes: THREE.Mesh[] }[] = [];
  private readonly animated: { u: { uTime: { value: number } } }[] = [];
  private readonly flickers: { l: THREE.PointLight; base: number; ph: number }[] = [];
  readonly veins: Vein[] = [];
  readonly rubble: Rubble[] = [];
  readonly dens: CaveDenSpec[] = [];
  readonly loot: CaveLootSpec[] = [];
  /** Seeds scattered about (spawned by the game on first visit). */
  readonly seedSpots: THREE.Vector3[] = [];
  /** Where you arrive / the climb back up. */
  readonly spawn: THREE.Vector3;
  readonly exitSpot: THREE.Vector3;
  /** Surface cave mouth. */
  mouth: { pos: THREE.Vector3; yaw: number; group: THREE.Group } | null = null;
  readonly lakeWaterY: number;
  lakeShore = new THREE.Vector3();
  readonly waterfall: THREE.Vector3;
  private time = 0;
  private readonly mats: ReturnType<typeof makeMats>;

  constructor(private readonly scene: THREE.Scene, seed: number) {
    this.noise = createNoise2D(mulberry32(seed ^ 0xca7e));
    this.noise2 = createNoise2D(mulberry32(seed ^ 0x51ab));
    const pad = 22;
    const minX = Math.min(...NODES.map((n) => n.x - n.r)) - pad, maxX = Math.max(...NODES.map((n) => n.x + n.r)) + pad;
    const minZ = Math.min(...NODES.map((n) => n.z - n.r)) - pad, maxZ = Math.max(...NODES.map((n) => n.z + n.r)) + pad;
    this.x0 = CAVE_X + minX;
    this.z0 = minZ;
    this.nx = Math.ceil((maxX - minX) / C) + 1;
    this.nz = Math.ceil((maxZ - minZ) / C) + 1;
    const entry = this.node('entry');
    this.spawn = new THREE.Vector3(CAVE_X + 2.2, 0, 0.8);
    this.exitSpot = new THREE.Vector3(CAVE_X + entry.x, 0, entry.z);
    const lake = this.node('lake');
    this.lakeWaterY = CAVE_Y + lake.f - 0.35;
    this.waterfall = new THREE.Vector3(CAVE_X + lake.x + 11, this.lakeWaterY, lake.z + 12.5);
    this.mats = makeMats();
    this.root.visible = false;
    scene.add(this.root);
    this.buildPassages(seed);
    this.computeField();
    this.spawn.y = this.floorAt(this.spawn.x, this.spawn.z);
    this.exitSpot.y = this.floorAt(this.exitSpot.x, this.exitSpot.z);
  }

  private node(id: CaveTheme): CNode {
    return NODES.find((n) => n.id === id)!;
  }

  // ---------------------------------------------------------------------------
  // Layout field
  // ---------------------------------------------------------------------------

  private buildPassages(seed: number): void {
    const rng = mulberry32(seed ^ 0x9a55);
    for (const [ia, ib, w] of LINKS) {
      const a = this.node(ia), b = this.node(ib);
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
      const px = -dz / len, pz = dx / len;
      const amp = Math.min(6, len * 0.12) * (rng() < 0.5 ? -1 : 1);
      const ph = rng() * 6;
      const pts: THREE.Vector2[] = [];
      const N = Math.max(6, Math.round(len / 4));
      for (let k = 0; k <= N; k++) {
        const t = k / N;
        const off = Math.sin(t * Math.PI) * (Math.sin(t * Math.PI * 2 + ph) * 0.6 + 0.4) * amp;
        pts.push(new THREE.Vector2(a.x + dx * t + px * off, a.z + dz * t + pz * off));
      }
      this.passages.push({ a, b, w, pts });
    }
  }

  /** Signed distance (local coords) + floor/ceiling/tint for one point. */
  private sample(lx: number, lz: number): { d: number; f: number; h: number; tint: THREE.Color; water: number; lava: boolean } {
    let best = Infinity;
    let wsum = 0, fsum = 0, hsum = 0;
    const tint = new THREE.Color(0, 0, 0);
    const tmp = new THREE.Color();
    const els: { d: number; f: number; h: number; t: CaveTheme }[] = [];
    for (const n of NODES) {
      const ang = Math.atan2(lz - n.z, lx - n.x);
      const wob = 1 + 0.14 * Math.sin(ang * 3 + n.x) + 0.08 * Math.sin(ang * 7 + n.z);
      els.push({ d: Math.hypot(lx - n.x, lz - n.z) - n.r * wob, f: n.f, h: n.h, t: n.id });
    }
    for (const p of this.passages) {
      let bd = Infinity, bt = 0;
      const segs = p.pts.length - 1;
      for (let i = 0; i < segs; i++) {
        const a = p.pts[i], b = p.pts[i + 1];
        const ex = b.x - a.x, ez = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((lx - a.x) * ex + (lz - a.y) * ez) / (ex * ex + ez * ez)));
        const d = Math.hypot(lx - (a.x + ex * t), lz - (a.y + ez * t));
        if (d < bd) { bd = d; bt = (i + t) / segs; }
      }
      const s = smoothstep(0, 1, bt);
      els.push({ d: bd - p.w, f: lerp(p.a.f, p.b.f, s), h: Math.min(p.w * 1.6 + 1.2, 6), t: 'passage' });
    }
    for (const e of els) best = Math.min(best, e.d);
    for (const e of els) {
      const w = Math.exp(-(e.d - best) * 1.4);
      wsum += w; fsum += e.f * w; hsum += e.h * w;
      tint.add(tmp.setHex(THEME_TINT[e.t]).multiplyScalar(w));
    }
    tint.multiplyScalar(1 / wsum);
    let d = best + fbm(this.noise, lx * 0.09, lz * 0.09, 3) * 1.8;
    let f = fsum / wsum + fbm(this.noise2, lx * 0.18, lz * 0.18, 2) * 0.25;
    const h = hsum / wsum;
    let water = -1e9;
    let lava = false;
    // Lake: a basin with an island; shallow wading ring at the edge
    const lake = this.node('lake');
    const ld = Math.hypot(lx - lake.x, lz - lake.z);
    if (ld < lake.r * 1.1) {
      const basin = smoothstep(lake.r * 0.9, lake.r * 0.45, ld);
      const isl = smoothstep(4.2, 2.2, Math.hypot(lx - (lake.x + 3), lz - (lake.z - 2)));
      f -= basin * 2.4 * (1 - isl);
      f += isl * 0.25;
      water = CAVE_Y + lake.f - 0.35;
    }
    // Magma rift: a lava channel cutting across the chamber, with a rock bridge
    const mg = this.node('magma');
    const ca = 0.55, ux = Math.cos(ca), uz = Math.sin(ca);
    const rx = lx - mg.x, rz = lz - mg.z;
    const along = rx * ux + rz * uz, perp = -rx * uz + rz * ux;
    if (Math.hypot(rx, rz) < mg.r * 1.6) {
      const trough = smoothstep(2.1, 1.2, Math.abs(perp)) * smoothstep(1.2, 2.4, Math.abs(along));
      if (trough > 0.01) { f -= trough * 1.5; if (trough > 0.5) lava = true; }
    }
    // Vault: flatter, worked floor
    const v = this.node('vault');
    if (Math.hypot(lx - v.x, lz - v.z) < v.r) f = lerp(f, v.f, 0.7);
    if (lava) d = Math.min(d, -0.5);
    return { d, f: f + CAVE_Y, h, tint, water, lava };
  }

  private computeField(): void {
    const N = this.nx * this.nz;
    this.D = new Float32Array(N);
    this.F = new Float32Array(N);
    this.H = new Float32Array(N);
    this.tint = new Float32Array(N * 3);
    this.W = new Float32Array(N);
    this.L = new Uint8Array(N);
    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) {
        const k = j * this.nx + i;
        const s = this.sample(this.x0 - CAVE_X + i * C, this.z0 + j * C);
        this.D[k] = s.d; this.F[k] = s.f; this.H[k] = s.h;
        this.tint[k * 3] = s.tint.r; this.tint[k * 3 + 1] = s.tint.g; this.tint[k * 3 + 2] = s.tint.b;
        this.W[k] = s.water; this.L[k] = s.lava ? 1 : 0;
      }
    }
  }

  private bil(a: Float32Array, x: number, z: number): number {
    const fx = (x - this.x0) / C, fz = (z - this.z0) / C;
    const i = Math.max(0, Math.min(this.nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(this.nz - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - i)), tz = Math.max(0, Math.min(1, fz - j));
    const k = j * this.nx + i;
    return lerp(lerp(a[k], a[k + 1], tx), lerp(a[k + this.nx], a[k + this.nx + 1], tx), tz);
  }

  private wallRise(d: number, h: number): number {
    return Math.pow(smoothstep(-0.9, 1.6, d), 1.6) * (h + 2.5);
  }

  dist(x: number, z: number): number { return this.bil(this.D, x, z); }

  floorAt(x: number, z: number): number {
    return this.bil(this.F, x, z) + this.wallRise(this.bil(this.D, x, z), this.bil(this.H, x, z));
  }

  ceilingAt(x: number, z: number): number {
    const d = this.bil(this.D, x, z), h = this.bil(this.H, x, z);
    return this.bil(this.F, x, z) + h * (1 - smoothstep(-h * 0.55, 1.8, d) * 0.75);
  }

  /** Depth of the cave lake here (<= 0 = dry). */
  waterDepth(x: number, z: number): number {
    const w = this.bil(this.W, x, z);
    return w < -1e8 ? -1 : this.lakeWaterY - this.bil(this.F, x, z);
  }

  onLava(x: number, z: number): boolean {
    const fx = Math.round((x - this.x0) / C), fz = Math.round((z - this.z0) / C);
    if (fx < 0 || fz < 0 || fx >= this.nx || fz >= this.nz) return false;
    return this.L[fz * this.nx + fx] === 1;
  }

  /** How close lava is (0 = none, 1 = right on top of it). */
  heat(x: number, z: number): number {
    let h = 0;
    for (let a = 0; a < 6; a++) for (const r of [0.7, 1.4]) if (this.onLava(x + Math.cos(a) * r, z + Math.sin(a) * r)) h = Math.max(h, r < 1 ? 1 : 0.5);
    return h;
  }

  contains(x: number): boolean { return x > CAVE_MIN_X; }

  blocked(x: number, z: number): boolean {
    if (this.dist(x, z) > -0.45) return true;
    if (this.onLava(x, z)) return true;
    return this.waterDepth(x, z) > 0.5;
  }

  /** Can a rat at `a` see the point `b`? Rock walls, rises and big pillars block sight. */
  lineOfSight(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.ceil(len / 0.5);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = a.y + (b.y - a.y) * t;
      if (this.dist(x, z) > 0.2 || this.floorAt(x, z) > y + 0.05) return false;
    }
    const near: Collider[] = [];
    this.collidersNear((a.x + b.x) / 2, (a.z + b.z) / 2, near, len / 2 + 2);
    for (const c of near) {
      if (c.kind !== 'cyl' || c.r < 0.35 || c.oneWay) continue;
      // Distance from pillar to the sight line (2D), only if it rises above eye level
      const ex = b.x - a.x, ez = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((c.x - a.x) * ex + (c.z - a.z) * ez) / (ex * ex + ez * ez)));
      if (t <= 0.02 || t >= 0.98) continue;
      const y = a.y + (b.y - a.y) * t;
      if (Math.hypot(c.x - (a.x + ex * t), c.z - (a.z + ez * t)) < c.r * 0.9 && c.maxY > y && c.minY < y) return false;
    }
    return true;
  }

  zoneAt(x: number, z: number): CaveTheme {
    const lx = x - CAVE_X;
    let best: CaveTheme = 'passage', bd = Infinity;
    for (const n of NODES) {
      const d = Math.hypot(lx - n.x, z - n.z) - n.r;
      if (d < bd) { bd = d; best = n.id; }
    }
    return bd < 1 ? best : 'passage';
  }

  /** A random walkable point within `r` of a local node centre. */
  private spotIn(id: CaveTheme, rng: () => number, rMin = 0, rMax = 0.8, margin = -1.2): THREE.Vector3 {
    const n = this.node(id);
    for (let k = 0; k < 60; k++) {
      const a = rng() * Math.PI * 2, r = n.r * (rMin + rng() * (rMax - rMin));
      const x = CAVE_X + n.x + Math.cos(a) * r, z = n.z + Math.sin(a) * r;
      if (this.dist(x, z) < margin && !this.blocked(x, z)) return new THREE.Vector3(x, this.floorAt(x, z), z);
    }
    return new THREE.Vector3(CAVE_X + n.x, this.floorAt(CAVE_X + n.x, n.z), n.z);
  }

  // ---------------------------------------------------------------------------
  // Colliders
  // ---------------------------------------------------------------------------

  private addCollider(c: Collider): Collider {
    const x = c.kind === 'cyl' ? c.x : (c.minX + c.maxX) / 2, z = c.kind === 'cyl' ? c.z : (c.minZ + c.maxZ) / 2;
    const key = `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
    let list = this.colliderCells.get(key);
    if (!list) this.colliderCells.set(key, (list = []));
    list.push(c);
    return c;
  }

  collidersNear(x: number, z: number, out: Collider[], r = 6): Collider[] {
    const cr = Math.ceil(r / 8);
    const cx = Math.floor(x / 8), cz = Math.floor(z / 8);
    for (let dz = -cr; dz <= cr; dz++) for (let dx = -cr; dx <= cr; dx++) {
      const l = this.colliderCells.get(`${cx + dx},${cz + dz}`);
      if (l) for (const c of l) if (!c.disabled) out.push(c);
    }
    return out;
  }

  /** Camera collision: the rock tiles around a point. */
  blockers(p: THREE.Vector3): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    const ti = Math.floor((p.x - this.x0) / C / TILE), tj = Math.floor((p.z - this.z0) / C / TILE);
    for (const t of this.tiles) if (Math.abs(t.cx - ti) <= 1 && Math.abs(t.cz - tj) <= 1) out.push(...t.meshes);
    return out;
  }

  // ---------------------------------------------------------------------------
  // Building (first visit)
  // ---------------------------------------------------------------------------

  build(seed: number): void {
    if (this.built) return;
    this.built = true;
    const rng = mulberry32(seed ^ 0xdee9);
    this.decorEntry(rng);
    this.decorShrooms(rng);
    this.decorCrystals(rng);
    this.decorLake(rng);
    this.decorMagma(rng);
    this.decorWarren(rng);
    this.decorVault(rng);
    this.decorGrotto(rng);
    this.decorEverywhere(rng);
    this.buildRock();
    this.planDens(rng);
  }

  private glow(p: THREE.Vector3, color: number | THREE.Color, r: number, strength = 1): void {
    this.glows.push({ p: p.clone(), c: new THREE.Color(color).multiplyScalar(strength), r });
  }

  private light(p: THREE.Vector3, color: number, intensity: number, dist: number, flicker = false): THREE.PointLight {
    const l = new THREE.PointLight(color, intensity, dist, 1.6);
    l.position.copy(p);
    this.root.add(l);
    if (flicker) this.flickers.push({ l, base: intensity, ph: Math.random() * 10 });
    return l;
  }

  private buildRock(): void {
    const tilesX = Math.ceil((this.nx - 1) / TILE), tilesZ = Math.ceil((this.nz - 1) / TILE);
    for (let tj = 0; tj < tilesZ; tj++) {
      for (let ti = 0; ti < tilesX; ti++) {
        const i0 = ti * TILE, j0 = tj * TILE;
        const i1 = Math.min(this.nx - 1, i0 + TILE), j1 = Math.min(this.nz - 1, j0 + TILE);
        let open = false;
        for (let j = j0; j <= j1 && !open; j++) for (let i = i0; i <= i1; i++) if (this.D[j * this.nx + i] < 2.5) { open = true; break; }
        if (!open) continue;
        const meshes = [this.sheet(i0, j0, i1, j1, false), this.sheet(i0, j0, i1, j1, true)].filter((m): m is THREE.Mesh => !!m);
        for (const m of meshes) this.root.add(m);
        this.tiles.push({ cx: ti, cz: tj, meshes });
      }
    }
  }

  /** One tile of the floor (curling up into walls) or the domed ceiling. */
  private sheet(i0: number, j0: number, i1: number, j1: number, ceiling: boolean): THREE.Mesh | null {
    const w = i1 - i0 + 1, h = j1 - j0 + 1;
    const pos = new Float32Array(w * h * 3), col = new Float32Array(w * h * 3), uv = new Float32Array(w * h * 2);
    const dv = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const gi = i0 + i, gj = j0 + j, k = gj * this.nx + gi, v = j * w + i;
      const x = this.x0 + gi * C, z = this.z0 + gj * C;
      const d = this.D[k], f = this.F[k], hh = this.H[k];
      dv[v] = d;
      const rough = fbm(this.noise2, x * 0.6, z * 0.6, 2);
      let y: number;
      let jx = 0, jz = 0;
      if (!ceiling) {
        y = f + this.wallRise(d, hh) + rough * (0.06 + smoothstep(-1, 1.5, d) * 0.6);
        // Break up the grid on the walls
        const wall = smoothstep(-1, 0.5, d);
        jx = this.noise(x * 0.9, z * 0.9 + 7) * 0.3 * wall; jz = this.noise(x * 0.9 + 3, z * 0.9) * 0.3 * wall;
      } else {
        const stal = Math.pow(Math.max(0, this.noise(x * 0.35, z * 0.35)), 3) * 1.8;
        y = f + hh * (1 - smoothstep(-hh * 0.55, 1.8, d) * 0.75) - stal + rough * 0.4;
      }
      pos[v * 3] = x + jx; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z + jz;
      uv[v * 2] = x / 4; uv[v * 2 + 1] = z / 4;
      const wallK = ceiling ? 0.62 : 1 - smoothstep(-0.8, 1.6, d) * 0.3;
      const varK = 0.85 + rough * 0.3;
      col[v * 3] = this.tint[k * 3] * wallK * varK; col[v * 3 + 1] = this.tint[k * 3 + 1] * wallK * varK; col[v * 3 + 2] = this.tint[k * 3 + 2] * wallK * varK;
    }
    const idx: number[] = [];
    for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
      const a = j * w + i, b = a + 1, c = a + w, e = c + 1;
      const m = Math.min(dv[a], dv[b], dv[c], dv[e]);
      if (m > (ceiling ? 2.2 : 2.6)) continue;
      if (ceiling) idx.push(a, b, c, b, e, c);
      else idx.push(a, c, b, b, c, e);
    }
    if (!idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // Bake the coloured glow of nearby light sources into the rock
    const bake = new Float32Array(w * h * 3);
    const nor = g.attributes.normal as THREE.BufferAttribute;
    const p = new THREE.Vector3(), n = new THREE.Vector3(), to = new THREE.Vector3();
    const cx = (this.x0 + (i0 + i1) * C / 2), cz = (this.z0 + (j0 + j1) * C / 2), span = TILE * C;
    const near = this.glows.filter((gl) => Math.abs(gl.p.x - cx) < span / 2 + gl.r && Math.abs(gl.p.z - cz) < span / 2 + gl.r);
    for (let v = 0; v < w * h; v++) {
      if (!near.length) break;
      p.set(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
      n.set(nor.getX(v), nor.getY(v), nor.getZ(v));
      let r = 0, gg = 0, b = 0;
      for (const gl of near) {
        to.subVectors(gl.p, p);
        const d = to.length();
        if (d > gl.r) continue;
        const fall = (1 - d / gl.r) ** 2;
        const lam = Math.max(0.15, n.dot(to.divideScalar(d || 1)));
        r += gl.c.r * fall * lam; gg += gl.c.g * fall * lam; b += gl.c.b * fall * lam;
      }
      bake[v * 3] = r; bake[v * 3 + 1] = gg; bake[v * 3 + 2] = b;
    }
    g.setAttribute('bake', new THREE.BufferAttribute(bake, 3));
    const mesh = new THREE.Mesh(g, this.mats.rock);
    mesh.receiveShadow = false;
    mesh.castShadow = false;
    mesh.userData.noAO = true;
    return mesh;
  }

  // ---------------------------------------------------------------------------
  // Decor
  // ---------------------------------------------------------------------------

  private at(lx: number, lz: number, dy = 0): THREE.Vector3 {
    const x = CAVE_X + lx;
    return new THREE.Vector3(x, this.floorAt(x, lz) + dy, lz);
  }

  private add<T extends THREE.Object3D>(o: T): T {
    this.root.add(o);
    return o;
  }

  private decorEntry(rng: () => number): void {
    const e = this.node('entry');
    const top = CAVE_Y + e.f + e.h;
    const base = this.at(e.x, e.z);
    // Shaft of daylight pouring through a hole in the roof
    const beam = this.add(new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.6, top - base.y + 1, 32, 1, true), this.mats.shaft));
    beam.position.set(base.x, (top + base.y) / 2, base.z);
    const sky = this.add(new THREE.Mesh(new THREE.CircleGeometry(1.3, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.9, 2.6) })));
    sky.rotation.x = Math.PI / 2;
    sky.position.set(base.x, top - 0.3, base.z);
    this.glow(new THREE.Vector3(base.x, base.y + 1.5, base.z), 0xfff0d0, 7, 0.55);
    this.light(new THREE.Vector3(base.x, base.y + 3, base.z), 0xfff0d8, 3.5, 12);
    // Dust motes drifting in the beam
    this.add(this.motes(new THREE.Vector3(base.x, base.y, base.z), 1.6, top - base.y, 160, new THREE.Color(1.5, 1.4, 1.2), 0.05, 0.08, rng));
    // Root ladder up to the surface
    const bark = this.mats.root;
    for (let i = 0; i < 12; i++) {
      const rung = this.add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.8, 6), bark));
      rung.rotation.z = Math.PI / 2;
      rung.position.set(base.x - 0.9, base.y + 0.4 + i * 0.6, base.z);
    }
    for (const s of [-0.4, 0.4]) {
      const rail = this.add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 7.4, 6), bark));
      rail.position.set(base.x - 0.9 + s, base.y + 3.7, base.z);
    }
    // Hanging roots from the ceiling
    for (let i = 0; i < 30; i++) {
      const a = rng() * Math.PI * 2, r = 2 + rng() * e.r * 0.8;
      const x = CAVE_X + e.x + Math.cos(a) * r, z = e.z + Math.sin(a) * r;
      this.hangingRoot(new THREE.Vector3(x, this.ceilingAt(x, z) + 0.3, z), 1 + rng() * 2.5, rng);
    }
    // Sign
    const sign = signBoard('↑ SURFACE ↑', 'Stand in the light · E');
    sign.position.set(base.x + 1.6, base.y, base.z - 1.4);
    sign.rotation.y = -0.6;
    this.add(sign);
  }

  private hangingRoot(top: THREE.Vector3, len: number, rng: () => number): void {
    const pts = [new THREE.Vector3(0, 0, 0), new THREE.Vector3((rng() - 0.5) * 0.4, -len * 0.5, (rng() - 0.5) * 0.4), new THREE.Vector3((rng() - 0.5) * 0.7, -len, (rng() - 0.5) * 0.7)];
    const m = this.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.03 + rng() * 0.04, 5, false), this.mats.root));
    m.position.copy(top);
  }

  private decorShrooms(rng: () => number): void {
    const n = this.node('shroom');
    const cols = [0x40e0ff, 0xff50d0, 0x9aff40, 0x60a0ff];
    // Giant glowing mushrooms (low ones are bouncy)
    for (let i = 0; i < 11; i++) {
      const p = this.spotIn('shroom', rng, 0.1, 0.85, -1.8);
      if (p.distanceTo(new THREE.Vector3(CAVE_X + n.x, p.y, n.z)) < 2 && i > 0) continue;
      const low = i % 3 === 0;
      const height = low ? 1.5 + rng() * 0.6 : 3 + rng() * 4.5;
      const capR = low ? 1.1 + rng() * 0.5 : 1.4 + rng() * 2.2;
      const color = cols[i % cols.length];
      this.giantShroom(p, height, capR, color, low, rng);
    }
    // Carpet of little glowing caps
    const small = new THREE.InstancedMesh(this.mats.smallShroomGeo, this.mats.smallShroom, 320);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), c = new THREE.Color();
    let k = 0;
    for (let i = 0; i < 320; i++) {
      const p = this.spotIn('shroom', rng, 0, 1.05, -0.5);
      s.setScalar(0.5 + rng() * 1.3);
      q.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.3, rng() * 6, (rng() - 0.5) * 0.3));
      m.compose(p, q, s);
      small.setMatrixAt(k, m);
      small.setColorAt(k, c.setHex(cols[Math.floor(rng() * cols.length)]).multiplyScalar(2.2));
      if (i % 12 === 0) this.glow(p.clone().setY(p.y + 0.3), c.clone().multiplyScalar(0.25), 3.5);
      k++;
    }
    small.count = k;
    this.add(small);
    // Floating spores
    this.add(this.motes(this.at(n.x, n.z), n.r * 0.9, n.h, 500, new THREE.Color(0.6, 2.2, 2.4), 0.06, 0.15, rng));
  }

  private giantShroom(p: THREE.Vector3, height: number, capR: number, color: number, bouncy: boolean, rng: () => number): void {
    const g = new THREE.Group();
    g.position.copy(p);
    const stemR = 0.18 + capR * 0.12;
    const stemGeo = new THREE.CylinderGeometry(stemR * 0.8, stemR * 1.3, height, 12, 6);
    const sp = stemGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) { const y = sp.getY(i); sp.setX(i, sp.getX(i) + Math.sin(y * 0.8) * 0.12); }
    stemGeo.computeVertexNormals();
    const stem = new THREE.Mesh(stemGeo, this.mats.stem);
    stem.position.y = height / 2;
    g.add(stem);
    const capMat = this.mats.cap.clone();
    capMat.emissive.setHex(color);
    capMat.emissiveIntensity = 0.6;
    capMat.color.setHex(color).multiplyScalar(0.5);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(capR, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), capMat);
    cap.scale.y = 0.45;
    cap.position.y = height;
    g.add(cap);
    const gills = new THREE.Mesh(new THREE.CircleGeometry(capR * 0.98, 28), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(3), side: THREE.DoubleSide }));
    gills.rotation.x = Math.PI / 2;
    gills.position.y = height + 0.01;
    g.add(gills);
    // Glowing spots on the cap
    for (let i = 0; i < 8; i++) {
      const a = rng() * Math.PI * 2, r = rng() * capR * 0.85;
      const yy = Math.sqrt(Math.max(0, 1 - (r / capR) ** 2)) * capR * 0.45;
      const dot = new THREE.Mesh(this.mats.dotGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).lerp(new THREE.Color(color), 0.4).multiplyScalar(2.5) }));
      dot.position.set(Math.cos(a) * r, height + yy + 0.01, Math.sin(a) * r);
      dot.scale.setScalar(0.6 + rng() * 1.2);
      g.add(dot);
    }
    this.add(g);
    this.glow(new THREE.Vector3(p.x, p.y + height - 0.2, p.z), new THREE.Color(color).multiplyScalar(0.9), capR * 3.2);
    if (rng() < 0.45) this.light(new THREE.Vector3(p.x, p.y + height - 0.4, p.z), color, 3, capR * 4);
    this.addCollider(cyl(p.x, p.z, stemR * 1.1, p.y - 1, p.y + height - 0.1, undefined, 'fungus'));
    const top = p.y + height + capR * 0.45 * 0.6;
    const capCol = cyl(p.x, p.z, capR * 0.85, p.y + height - 0.2, top, bouncy ? 'bouncy:cave' : undefined, 'fungus');
    if (!bouncy) capCol.oneWay = true;
    this.addCollider(capCol);
  }

  private decorCrystals(rng: () => number): void {
    const n = this.node('crystal');
    const cols = [0xff70e0, 0xa070ff, 0x60e8ff, 0xff9ad0];
    for (let i = 0; i < 16; i++) {
      const p = this.spotIn('crystal', rng, 0.3, 1.0, -0.3);
      const color = cols[i % cols.length];
      const big = i < 6;
      this.crystalCluster(p, color, big ? 1.4 + rng() * 1.6 : 0.5 + rng() * 0.6, rng);
    }
    // Ceiling crystals pointing down
    for (let i = 0; i < 18; i++) {
      const a = rng() * Math.PI * 2, r = rng() * n.r * 0.9;
      const x = CAVE_X + n.x + Math.cos(a) * r, z = n.z + Math.sin(a) * r;
      const len = 0.6 + rng() * 1.6;
      const cr = new THREE.Mesh(this.mats.prismGeo, this.mats.crystals[i % 4]);
      cr.scale.set(0.25 + rng() * 0.3, len, 0.25 + rng() * 0.3);
      cr.rotation.set(Math.PI + (rng() - 0.5) * 0.4, rng() * 3, (rng() - 0.5) * 0.4);
      cr.position.set(x, this.ceilingAt(x, z) + 0.2, z);
      this.add(cr);
    }
    // Mineable crystal veins (hold E)
    for (let i = 0; i < 7; i++) {
      const p = this.spotIn('crystal', rng, 0.6, 1.0, -0.6);
      const g = new THREE.Group();
      g.position.copy(p);
      for (let k = 0; k < 6; k++) {
        const cr = new THREE.Mesh(this.mats.prismGeo, this.mats.vein);
        cr.scale.set(0.12, 0.3 + rng() * 0.35, 0.12);
        cr.position.set((rng() - 0.5) * 0.4, 0.05, (rng() - 0.5) * 0.4);
        cr.rotation.set((rng() - 0.5) * 1, rng() * 3, (rng() - 0.5) * 1);
        g.add(cr);
      }
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), this.mats.stone);
      rock.scale.set(1.2, 0.6, 1);
      g.add(rock);
      this.add(g);
      this.veins.push({ id: `vein${i}`, pos: p, group: g, mined: false });
      this.glow(p.clone().setY(p.y + 0.4), 0x80f0ff, 3, 0.5);
    }
    // Also a couple of veins elsewhere
    for (const [id, th] of [['vein-lake', 'lake'], ['vein-magma', 'magma'], ['vein-shroom', 'shroom']] as const) {
      const p = this.spotIn(th, rng, 0.7, 0.95, -0.7);
      const g = new THREE.Group();
      g.position.copy(p);
      for (let k = 0; k < 5; k++) {
        const cr = new THREE.Mesh(this.mats.prismGeo, this.mats.vein);
        cr.scale.set(0.12, 0.3 + rng() * 0.3, 0.12);
        cr.position.set((rng() - 0.5) * 0.4, 0.05, (rng() - 0.5) * 0.4);
        cr.rotation.set((rng() - 0.5), rng() * 3, (rng() - 0.5));
        g.add(cr);
      }
      this.add(g);
      this.veins.push({ id, pos: p, group: g, mined: false });
      this.glow(p.clone().setY(p.y + 0.4), 0x80f0ff, 3, 0.5);
    }
  }

  private crystalCluster(p: THREE.Vector3, color: number, size: number, rng: () => number): void {
    const g = new THREE.Group();
    g.position.copy(p);
    const mat = this.mats.crystals[[0xff70e0, 0xa070ff, 0x60e8ff, 0xff9ad0].indexOf(color)] ?? this.mats.crystals[0];
    const n = 3 + Math.floor(rng() * 4);
    for (let i = 0; i < n; i++) {
      const cr = new THREE.Mesh(this.mats.prismGeo, mat);
      const s = size * (i === 0 ? 1 : 0.4 + rng() * 0.5);
      cr.scale.set(s * 0.32, s * 2.2, s * 0.32);
      const a = rng() * Math.PI * 2;
      cr.position.set(Math.cos(a) * size * 0.25 * (i ? 1 : 0), 0, Math.sin(a) * size * 0.25 * (i ? 1 : 0));
      cr.rotation.set((rng() - 0.5) * 0.7 * (i ? 1 : 0.3), rng() * 3, (rng() - 0.5) * 0.7 * (i ? 1 : 0.3));
      g.add(cr);
    }
    this.add(g);
    this.glow(p.clone().setY(p.y + size), new THREE.Color(color).multiplyScalar(0.8), size * 5);
    if (size > 1.3) this.light(p.clone().setY(p.y + size * 1.4), color, 2.5 * size, size * 6);
    if (size > 0.9) this.addCollider(cyl(p.x, p.z, size * 0.35, p.y - 1, p.y + size * 2, undefined, 'stone'));
  }

  private decorLake(rng: () => number): void {
    const n = this.node('lake');
    const wy = this.lakeWaterY;
    // Glowing water
    const water = new THREE.Mesh(new THREE.CircleGeometry(n.r * 1.15, 64).rotateX(-Math.PI / 2), this.mats.water);
    water.position.set(CAVE_X + n.x, wy, n.z);
    this.add(water);
    this.animated.push({ u: this.mats.water.uniforms as unknown as { uTime: { value: number } } });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      this.glow(new THREE.Vector3(CAVE_X + n.x + Math.cos(a) * n.r * 0.5, wy + 0.3, n.z + Math.sin(a) * n.r * 0.5), 0x2ab0d0, 9, 0.55);
    }
    this.light(new THREE.Vector3(CAVE_X + n.x, wy + 1.5, n.z), 0x40c8ff, 5, 22);
    // Starry glow-worm ceiling
    const pts: number[] = [], ph: number[] = [];
    for (let i = 0; i < 2600; i++) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * n.r * 1.05;
      const x = CAVE_X + n.x + Math.cos(a) * r, z = n.z + Math.sin(a) * r;
      if (this.dist(x, z) > 0.5) continue;
      pts.push(x, this.ceilingAt(x, z) - 0.1 - rng() * 0.6, z);
      ph.push(rng());
    }
    this.add(this.twinkles(pts, ph, new THREE.Color(0.5, 2.4, 2.2), 0.09));
    // Glowing lily pads: stepping stones out to the island
    const isl = new THREE.Vector3(CAVE_X + n.x + 3, 0, n.z - 2);
    // Start from the dry shore closest to the island
    let shore = isl.clone();
    for (let k = 0; k < 64; k++) {
      const a = (k / 64) * Math.PI * 2;
      let found: THREE.Vector3 | null = null;
      for (let r = 4; r < n.r * 1.1 && !found; r += 0.5) {
        const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r;
        if (this.dist(x, z) < -1 && this.waterDepth(x, z) <= 0.05) found = new THREE.Vector3(x, 0, z);
      }
      if (found && (shore === isl || found.distanceTo(isl) < shore.distanceTo(isl))) shore = found;
    }
    this.lakeShore = shore.clone().setY(this.floorAt(shore.x, shore.z));
    const pads = 6;
    for (let i = 1; i <= pads; i++) {
      const t = i / (pads + 1);
      const x = lerp(shore.x, isl.x, t) + Math.sin(i * 1.7) * 0.7, z = lerp(shore.z, isl.z, t) + Math.cos(i * 2.3) * 0.7;
      const r = 0.55 + rng() * 0.2;
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, 0.12, 20), this.mats.pad);
      pad.position.set(x, wy + 0.06, z);
      this.add(pad);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.025, 6, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.5, 1.6) }));
      rim.rotation.x = Math.PI / 2;
      rim.position.set(x, wy + 0.12, z);
      this.add(rim);
      this.addCollider(cyl(x, z, r, wy - 3, wy + 0.12, undefined, 'fungus'));
      this.glow(new THREE.Vector3(x, wy + 0.4, z), 0x40ffb0, 2.5, 0.6);
    }
    // Waterfall pouring from a crack in the wall into the lake
    const wf = this.waterfall;
    const topY = this.ceilingAt(wf.x, wf.z) - 0.5;
    const fall = new THREE.Mesh(new THREE.PlaneGeometry(2.2, topY - wy, 1, 8), this.mats.fall);
    const toC = Math.atan2(CAVE_X + n.x - wf.x, n.z - wf.z);
    fall.position.set(wf.x, (topY + wy) / 2, wf.z);
    fall.rotation.y = toC;
    this.add(fall);
    this.animated.push({ u: this.mats.fall.uniforms as unknown as { uTime: { value: number } } });
    const foam = new THREE.Mesh(new THREE.CircleGeometry(2, 24), new THREE.MeshBasicMaterial({ map: glowTex(), color: new THREE.Color(1.2, 1.6, 1.8), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    foam.rotation.x = -Math.PI / 2;
    foam.position.set(wf.x + Math.sin(toC) * 0.8, wy + 0.03, wf.z + Math.cos(toC) * 0.8);
    this.add(foam);
    this.add(this.motes(new THREE.Vector3(wf.x, wy, wf.z), 2.2, 3, 120, new THREE.Color(0.9, 1.3, 1.5), 0.05, 0.6, rng));
    this.glow(new THREE.Vector3(wf.x, wy + 2, wf.z), 0x80d0ff, 7, 0.6);
  }

  private decorMagma(rng: () => number): void {
    const n = this.node('magma');
    const ca = 0.55;
    const len = n.r * 3.4;
    const lavaY = CAVE_Y + n.f - 0.9;
    for (const side of [-1, 1]) {
      // Two lava flows either side of the natural rock bridge
      const seg = len / 2 - 1.6;
      const mid = 1.6 + seg / 2;
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(seg, 4.6, 24, 4).rotateX(-Math.PI / 2), this.mats.lava);
      strip.position.set(CAVE_X + n.x + Math.cos(ca) * mid * side, lavaY, n.z + Math.sin(ca) * mid * side);
      strip.rotation.y = -ca;
      this.add(strip);
      for (let k = 0; k < 5; k++) {
        const t = 1.6 + (k + 0.5) * (seg / 5);
        const p = new THREE.Vector3(CAVE_X + n.x + Math.cos(ca) * t * side, lavaY + 0.6, n.z + Math.sin(ca) * t * side);
        this.glow(p, 0xff5a10, 9, 1.3);
        if (k % 2 === 0) this.light(p.clone().setY(lavaY + 1.2), 0xff6020, 5, 12, true);
      }
    }
    this.animated.push({ u: this.mats.lava.uniforms as unknown as { uTime: { value: number } } });
    // Rising embers
    this.add(this.embers(this.at(n.x, n.z), n.r, n.h, 260, rng));
    // Obsidian spikes
    for (let i = 0; i < 14; i++) {
      const p = this.spotIn('magma', rng, 0.5, 1.0, -0.5);
      if (this.heat(p.x, p.z) > 0) continue;
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.25 + rng() * 0.3, 1 + rng() * 2.2, 6), this.mats.obsidian);
      sp.position.set(p.x, p.y + 0.5, p.z);
      sp.rotation.set((rng() - 0.5) * 0.4, rng() * 3, (rng() - 0.5) * 0.4);
      this.add(sp);
      this.addCollider(cyl(p.x, p.z, 0.3, p.y - 1, p.y + 1.6, undefined, 'stone'));
    }
  }

  private decorWarren(rng: () => number): void {
    const n = this.node('warren');
    const c = this.at(n.x, n.z);
    const wood = this.mats.plank;
    // Scaffold platforms along the walls
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const r = n.r * 0.62;
      const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
      const y = this.floorAt(x, z);
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = -a;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 1.6), wood);
      deck.position.y = 1.6;
      g.add(deck);
      for (const sx of [-1.1, 1.1]) for (const sz of [-0.7, 0.7]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.6, 6), wood);
        post.position.set(sx, 0.8, sz);
        g.add(post);
      }
      const ladder = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.7, 0.05), wood);
      ladder.position.set(0, 0.85, 0.9);
      ladder.rotation.x = -0.3;
      g.add(ladder);
      this.add(g);
      const col = cyl(x, z, 1.1, y + 1.3, y + 1.65, undefined, 'wood');
      col.oneWay = true;
      this.addCollider(col);
    }
    // Strings of lanterns across the chamber
    for (let s = 0; s < 3; s++) {
      const a0 = rng() * Math.PI * 2, a1 = a0 + Math.PI * (0.7 + rng() * 0.5);
      const pA = new THREE.Vector3(c.x + Math.cos(a0) * n.r * 0.85, 0, c.z + Math.sin(a0) * n.r * 0.85);
      const pB = new THREE.Vector3(c.x + Math.cos(a1) * n.r * 0.85, 0, c.z + Math.sin(a1) * n.r * 0.85);
      pA.y = Math.min(this.ceilingAt(pA.x, pA.z), c.y + 6) - 0.3;
      pB.y = Math.min(this.ceilingAt(pB.x, pB.z), c.y + 6) - 0.3;
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 16; k++) {
        const t = k / 16;
        pts.push(new THREE.Vector3().lerpVectors(pA, pB, t).add(new THREE.Vector3(0, -Math.sin(t * Math.PI) * 1.6, 0)));
      }
      this.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.012, 4, false), this.mats.wire));
      for (let k = 2; k < 16; k += 3) {
        const bulb = new THREE.Mesh(this.mats.bulbGeo, this.mats.bulb);
        bulb.position.copy(pts[k]).add(new THREE.Vector3(0, -0.12, 0));
        this.add(bulb);
        this.glow(bulb.position, 0xffa040, 5, 0.9);
        if (k === 8) this.light(bulb.position.clone(), 0xffa850, 4, 12, true);
      }
    }
    // Campfire
    const fire = this.at(n.x + 2, n.z + 1.5);
    for (let i = 0; i < 8; i++) {
      const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), this.mats.stone);
      const a = (i / 8) * Math.PI * 2;
      st.position.set(fire.x + Math.cos(a) * 0.55, fire.y + 0.06, fire.z + Math.sin(a) * 0.55);
      this.add(st);
    }
    for (let i = 0; i < 4; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.7, 6), this.mats.root);
      log.rotation.set(Math.PI / 2 - 0.4, (i / 4) * Math.PI * 2, 0);
      log.position.set(fire.x, fire.y + 0.15, fire.z);
      this.add(log);
    }
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.8, 12, 1, true), this.mats.flame);
    flame.position.set(fire.x, fire.y + 0.45, fire.z);
    this.add(flame);
    this.animated.push({ u: this.mats.flame.uniforms as unknown as { uTime: { value: number } } });
    this.glow(fire.clone().setY(fire.y + 0.6), 0xff7020, 8, 1.4);
    this.light(fire.clone().setY(fire.y + 0.8), 0xff7a30, 6, 14, true);
    this.add(this.embers(fire, 0.4, 4, 50, rng));
    // Mine-cart rails across the floor, with a cart
    const r0 = this.at(n.x - n.r * 0.8, n.z - 3), r1 = this.at(n.x + n.r * 0.8, n.z - 3);
    const steps = 40;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const x = lerp(r0.x, r1.x, t), z = lerp(r0.z, r1.z, t);
      if (this.dist(x, z) > -0.6) continue;
      const y = this.floorAt(x, z);
      const tie = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.8), this.mats.root);
      tie.position.set(x, y + 0.03, z);
      this.add(tie);
      if (k < steps) for (const sz of [-0.28, 0.28]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry((r1.x - r0.x) / steps + 0.02, 0.04, 0.035), this.mats.iron);
        rail.position.set(x + (r1.x - r0.x) / steps / 2, y + 0.08, z + sz);
        this.add(rail);
      }
    }
    const cart = new THREE.Group();
    const cb = new THREE.Mesh(new THREE.BoxGeometry(1, 0.55, 0.75), this.mats.iron);
    cb.position.y = 0.45;
    cart.add(cb);
    for (let i = 0; i < 10; i++) {
      const ore = new THREE.Mesh(new THREE.DodecahedronGeometry(0.1, 0), this.mats.vein);
      ore.position.set((rng() - 0.5) * 0.7, 0.75 + rng() * 0.1, (rng() - 0.5) * 0.5);
      cart.add(ore);
    }
    const cartAt = this.at(n.x - 3, n.z - 3);
    cart.position.copy(cartAt);
    this.add(cart);
    this.addCollider(cyl(cartAt.x, cartAt.z, 0.55, cartAt.y - 1, cartAt.y + 0.72, undefined, 'metal'));
    this.glow(cartAt.clone().setY(cartAt.y + 1), 0x60e0ff, 3, 0.4);
    // Tents and supplies
    for (let i = 0; i < 4; i++) {
      const p = this.spotIn('warren', rng, 0.3, 0.7, -1.5);
      const tent = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.3, 4, 1, true), this.mats.canvas);
      tent.position.set(p.x, p.y + 0.65, p.z);
      tent.rotation.y = rng() * 3;
      this.add(tent);
      this.addCollider(cyl(p.x, p.z, 0.7, p.y - 1, p.y + 1.2, undefined, 'plant'));
    }
    for (let i = 0; i < 10; i++) {
      const p = this.spotIn('warren', rng, 0.2, 0.9, -1);
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), this.mats.plank);
      crate.position.set(p.x, p.y + 0.2, p.z);
      crate.rotation.y = rng() * 3;
      this.add(crate);
    }
    // Rat banner
    const pole = this.at(n.x - 1, n.z + 3);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 3, 6), this.mats.root);
    stick.position.set(pole.x, pole.y + 1.5, pole.z);
    this.add(stick);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.8), new THREE.MeshStandardMaterial({ map: ratBannerTex(), side: THREE.DoubleSide, roughness: 0.9 }));
    flag.position.set(pole.x + 0.58, pole.y + 2.5, pole.z);
    this.add(flag);
  }

  private decorVault(rng: () => number): void {
    const n = this.node('vault');
    const c = this.at(n.x, n.z);
    // Carved pillars ringing the chamber
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const x = c.x + Math.cos(a) * n.r * 0.7, z = c.z + Math.sin(a) * n.r * 0.7;
      if (this.dist(x, z) > -0.6) continue;
      const y = this.floorAt(x, z);
      const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, this.ceilingAt(x, z) - y + 0.5, 10), this.mats.sandstone);
      pil.position.set(x, (this.ceilingAt(x, z) + y) / 2, z);
      this.add(pil);
      this.addCollider(cyl(x, z, 0.36, y - 1, y + 6, undefined, 'stone'));
      // Torch
      const torch = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.35, 8, 1, true), this.mats.flame);
      torch.position.set(x - Math.cos(a) * 0.35, y + 1.9, z - Math.sin(a) * 0.35);
      this.add(torch);
      this.glow(torch.position, 0xffa040, 5, 1);
      if (i % 2 === 0) this.light(torch.position.clone(), 0xffa850, 3, 9, true);
    }
    // Hoard: gold coins and gems
    const coins = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.06, 0.015, 12), this.mats.gold, 500);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < 500; i++) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 2;
      const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
      const pileH = Math.max(0, 0.6 - r * 0.3) * rng();
      q.setFromEuler(new THREE.Euler(rng() * 0.8, rng() * 3, rng() * 0.8));
      m.compose(new THREE.Vector3(x, this.floorAt(x, z) + 0.01 + pileH, z), q, s);
      coins.setMatrixAt(i, m);
    }
    this.add(coins);
    this.glow(c.clone().setY(c.y + 1), 0xffc040, 8, 1);
    this.light(c.clone().setY(c.y + 2), 0xffc860, 4, 12);
  }

  private decorGrotto(rng: () => number): void {
    const n = this.node('grotto');
    // Glowing flowers and a tiny pool
    const cols = [0xff70c0, 0x70a0ff, 0xffe060, 0x80ff90];
    for (let i = 0; i < 40; i++) {
      const p = this.spotIn('grotto', rng, 0, 0.95, -0.6);
      const col = cols[i % 4];
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.015, 0.4 + rng() * 0.4, 4), this.mats.stem);
      const h = (stem.geometry as THREE.CylinderGeometry).parameters.height;
      stem.position.set(p.x, p.y + h / 2, p.z);
      this.add(stem);
      const bloom = new THREE.Mesh(this.mats.dotGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(2.5) }));
      bloom.scale.setScalar(2 + rng() * 2);
      bloom.position.set(p.x, p.y + h, p.z);
      this.add(bloom);
      if (i % 5 === 0) this.glow(bloom.position, new THREE.Color(col).multiplyScalar(0.6), 3);
    }
    this.add(this.motes(this.at(n.x, n.z), n.r * 0.8, n.h, 120, new THREE.Color(1.6, 1.8, 0.8), 0.05, 0.1, rng));
    this.light(this.at(n.x, n.z, 1.5), 0xc0ff90, 3, 10);
    // Rubble plugging the crawlway into the grotto (dig through it!)
    const p = this.passages.find((pp) => pp.b.id === 'grotto')!;
    const mid = p.pts[Math.floor(p.pts.length * 0.6)];
    const at = this.at(mid.x, mid.y);
    const g = new THREE.Group();
    g.position.copy(at);
    for (let i = 0; i < 14; i++) {
      const r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.25 + rng() * 0.35, 0), this.mats.stone);
      r.position.set((rng() - 0.5) * 2.4, rng() * 1.6, (rng() - 0.5) * 1.2);
      r.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      g.add(r);
    }
    this.add(g);
    const col = this.addCollider(cyl(at.x, at.z, 1.7, at.y - 1, at.y + 3, undefined, 'stone'));
    this.rubble.push({ id: 'grotto-rubble', pos: at, group: g, collider: col, cleared: false });
  }

  private decorEverywhere(rng: () => number): void {
    // Stalagmites and stalactites near the walls
    const up = new THREE.InstancedMesh(this.mats.stalGeo, this.mats.stal, 700);
    const down = new THREE.InstancedMesh(this.mats.stalGeo, this.mats.stal, 900);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    const flip = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI, 0, 0));
    let nu = 0, nd = 0;
    for (let i = 0; i < 9000 && (nu < 700 || nd < 900); i++) {
      const x = this.x0 + rng() * (this.nx - 1) * C, z = this.z0 + rng() * (this.nz - 1) * C;
      const d = this.dist(x, z);
      if (d > 0 || d < -6) continue;
      const th = this.zoneAt(x, z);
      if (th === 'vault' || this.waterDepth(x, z) > 0 || this.heat(x, z) > 0) continue;
      const nearWall = d > -2.2;
      if (nu < 700 && nearWall && rng() < 0.5) {
        const h = 0.4 + rng() * (th === 'lake' || th === 'crystal' ? 2.6 : 1.6);
        s.set(0.3 + h * 0.18, h, 0.3 + h * 0.18);
        q.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.2, rng() * 6, (rng() - 0.5) * 0.2));
        m.compose(new THREE.Vector3(x, this.floorAt(x, z) - 0.05, z), q, s);
        up.setMatrixAt(nu++, m);
        if (h > 1.2 && d < -1.2) this.addCollider(cyl(x, z, 0.1 + h * 0.1, this.floorAt(x, z) - 1, this.floorAt(x, z) + h * 0.8, undefined, 'stone'));
      }
      if (nd < 900) {
        const h = 0.3 + rng() * 1.8;
        s.set(0.2 + h * 0.15, h, 0.2 + h * 0.15);
        q.copy(flip).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng() * 6, 0)));
        m.compose(new THREE.Vector3(x, this.ceilingAt(x, z) + 0.15, z), q, s);
        down.setMatrixAt(nd++, m);
      }
    }
    up.count = nu; down.count = nd;
    this.add(up); this.add(down);
    // Glow-worms dotting every passage ceiling
    const pts: number[] = [], ph: number[] = [];
    for (let i = 0; i < 4000; i++) {
      const x = this.x0 + rng() * (this.nx - 1) * C, z = this.z0 + rng() * (this.nz - 1) * C;
      if (this.dist(x, z) > 0.3 || this.zoneAt(x, z) === 'lake') continue;
      pts.push(x, this.ceilingAt(x, z) - 0.1, z);
      ph.push(rng());
    }
    this.add(this.twinkles(pts, ph, new THREE.Color(0.4, 2, 1.6), 0.06));
    // Faint blue-green moss glow along the passages (baked)
    for (const p of this.passages) for (let k = 1; k < p.pts.length - 1; k += 2) {
      const q2 = p.pts[k];
      this.glow(this.at(q2.x, q2.y, 1.2), 0x3a9a8a, 5, 0.35);
    }
    // Loose rocks
    const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.15, 0), this.mats.pebble, 500);
    let nr = 0;
    for (let i = 0; i < 4000 && nr < 500; i++) {
      const x = this.x0 + rng() * (this.nx - 1) * C, z = this.z0 + rng() * (this.nz - 1) * C;
      const d = this.dist(x, z);
      if (d > -0.4 || d < -4 || this.waterDepth(x, z) > 0 || this.heat(x, z) > 0) continue;
      s.setScalar(0.4 + rng() * 1.4);
      q.setFromEuler(new THREE.Euler(rng() * 3, rng() * 3, rng() * 3));
      m.compose(new THREE.Vector3(x, this.floorAt(x, z) + 0.06 * s.x, z), q, s);
      rocks.setMatrixAt(nr++, m);
    }
    rocks.count = nr;
    this.add(rocks);
  }

  // ---------------------------------------------------------------------------
  // Rats & loot plan
  // ---------------------------------------------------------------------------

  private planDens(rng: () => number): void {
    const route = (id: CaveTheme, n: number, rMin: number, rMax: number) => Array.from({ length: n }, () => this.spotIn(id, rng, rMin, rMax, -1));
    const den = (key: string, id: CaveTheme, roster: CaveDenSpec['roster'], patrol: THREE.Vector3[]) => {
      const n = this.node(id);
      this.dens.push({ key: `cave-${key}`, center: this.at(n.x, n.z), roster, patrol });
    };
    den('warren', 'warren', ['scout', 'slinger', 'scout', 'brute', 'slinger', 'scout'], route('warren', 6, 0.2, 0.75));
    den('lake', 'lake', ['scout', 'slinger', 'scout'], route('lake', 6, 0.75, 0.95).filter((p) => this.waterDepth(p.x, p.z) <= 0));
    den('magma', 'magma', ['slinger', 'brute', 'scout'], route('magma', 5, 0.3, 0.8));
    den('vault', 'vault', ['brute', 'scout', 'slinger'], route('vault', 4, 0.2, 0.6));
    den('shroom', 'shroom', ['scout', 'scout', 'slinger'], route('shroom', 6, 0.2, 0.85));
    den('crystal', 'crystal', ['scout', 'slinger'], route('crystal', 5, 0.2, 0.75));
    // Loot: crystal geodes in every hall, the best ones the hardest to reach
    const lake = this.node('lake');
    const isl = this.at(lake.x + 3, lake.z - 2);
    this.loot.push(
      { id: 'geode-crystal', pos: this.spotIn('crystal', rng, 0.1, 0.4, -1.5), rarity: 'rare' },
      { id: 'geode-shroom', pos: this.spotIn('shroom', rng, 0.5, 0.8, -1.5), rarity: 'rare' },
      { id: 'geode-island', pos: isl, rarity: 'legendary' },
      { id: 'geode-magma', pos: this.spotIn('magma', rng, 0.5, 0.8, -1.5).clone(), rarity: 'epic' },
      { id: 'geode-warren', pos: this.spotIn('warren', rng, 0.1, 0.4, -1.5), rarity: 'rare' },
      { id: 'geode-vault1', pos: this.at(this.node('vault').x - 1.5, this.node('vault').z + 1), rarity: 'epic' },
      { id: 'geode-vault2', pos: this.at(this.node('vault').x + 1.5, this.node('vault').z - 1), rarity: 'legendary' },
      { id: 'geode-grotto', pos: this.at(this.node('grotto').x, this.node('grotto').z), rarity: 'epic' },
    );
    for (const th of ['entry', 'shroom', 'crystal', 'lake', 'magma', 'warren', 'grotto'] as CaveTheme[]) {
      for (let i = 0; i < (th === 'entry' ? 3 : 6); i++) this.seedSpots.push(this.spotIn(th, rng, 0.1, 0.9, -1));
    }
  }

  // ---------------------------------------------------------------------------
  // Particles & materials
  // ---------------------------------------------------------------------------

  /** Drifting motes (dust, spores, mist) rising through a cylinder and looping. */
  private motes(base: THREE.Vector3, r: number, h: number, n: number, color: THREE.Color, size: number, speed: number, rng: () => number): THREE.Points {
    const pos = new Float32Array(n * 3), ph = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * r;
      pos[i * 3] = base.x + Math.cos(a) * rr; pos[i * 3 + 1] = base.y; pos[i * 3 + 2] = base.z + Math.sin(a) * rr;
      ph[i] = rng();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
    g.boundingSphere = new THREE.Sphere(base.clone().setY(base.y + h / 2), Math.max(r, h));
    const mat = moteMaterial(color, size, speed, h, false);
    this.animated.push({ u: mat.uniforms as unknown as { uTime: { value: number } } });
    const p = new THREE.Points(g, mat);
    p.frustumCulled = true;
    return p;
  }

  private embers(base: THREE.Vector3, r: number, h: number, n: number, rng: () => number): THREE.Points {
    const p = this.motes(base, r, h, n, new THREE.Color(3, 1.1, 0.25), 0.05, 0.9, rng);
    return p;
  }

  private twinkles(pts: number[], ph: number[], color: THREE.Color, size: number): THREE.Points {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.setAttribute('aPhase', new THREE.Float32BufferAttribute(ph, 1));
    g.computeBoundingSphere();
    const mat = moteMaterial(color, size, 0, 0, true);
    this.animated.push({ u: mat.uniforms as unknown as { uTime: { value: number } } });
    return new THREE.Points(g, mat);
  }

  // ---------------------------------------------------------------------------
  // Interactions
  // ---------------------------------------------------------------------------

  veinNear(p: THREE.Vector3, r = 1.1): Vein | null {
    for (const v of this.veins) if (!v.mined && Math.hypot(v.pos.x - p.x, v.pos.z - p.z) < r && Math.abs(v.pos.y - p.y) < 1) return v;
    return null;
  }

  mineVein(v: Vein): void {
    v.mined = true;
    v.group.children.forEach((c, i) => { if (i > 0 || c instanceof THREE.Mesh) c.scale.multiplyScalar(0.35); });
  }

  rubbleNear(p: THREE.Vector3, r = 2.6): Rubble | null {
    for (const rb of this.rubble) if (!rb.cleared && Math.hypot(rb.pos.x - p.x, rb.pos.z - p.z) < r) return rb;
    return null;
  }

  clearRubble(rb: Rubble): void {
    rb.cleared = true;
    rb.collider.disabled = true;
    rb.group.visible = false;
  }

  exitNear(p: THREE.Vector3): boolean {
    return Math.hypot(p.x - this.exitSpot.x, p.z - this.exitSpot.z) < 2.2;
  }

  // ---------------------------------------------------------------------------
  // Surface mouth
  // ---------------------------------------------------------------------------

  /** A rocky cave mouth in the meadow leading down into the caverns. */
  buildMouth(pos: THREE.Vector3, yaw: number, groundAt: (x: number, z: number) => number): Collider[] {
    const g = new THREE.Group();
    g.position.copy(pos);
    g.rotation.y = yaw;
    const rock = this.mats.mouthRock;
    const rng = mulberry32(Math.round(pos.x * 13 + pos.z * 7));
    const cols: Collider[] = [];
    const place = (lx: number, lz: number, y: number, s: THREE.Vector3, rot: THREE.Euler) => {
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 1), rock);
      lumpify(m.geometry, rng);
      m.scale.copy(s);
      m.rotation.copy(rot);
      m.position.set(lx, y, lz);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      return m;
    };
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const world = (lx: number, lz: number) => ({ x: pos.x + lx * c + lz * s, z: pos.z - lx * s + lz * c });
    // Horseshoe of boulders around a dark opening, plus a lintel
    const ring: [number, number, number][] = [[-1.7, -0.2, 1.3], [1.7, -0.2, 1.3], [-1.9, -1.6, 1.5], [1.9, -1.6, 1.5], [-1.2, -2.8, 1.6], [1.2, -2.8, 1.6], [0, -3.3, 1.8]];
    for (const [lx, lz, r] of ring) {
      const w = world(lx, lz);
      const gy = groundAt(w.x, w.z) - pos.y;
      place(lx, lz, gy + r * 0.5, new THREE.Vector3(r, r * (1 + rng() * 0.4), r), new THREE.Euler(rng(), rng() * 3, rng()));
      cols.push(cyl(w.x, w.z, r * 0.85, pos.y + gy - 1, pos.y + gy + r * 1.3, undefined, 'stone'));
    }
    place(0, -0.4, 2.5, new THREE.Vector3(2.4, 0.7, 1.1), new THREE.Euler(0.1, 0, 0.05));
    // Dark throat sloping down into the earth
    const throat = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 0.6, 2.6, 24, 1, true, Math.PI * 0.5, Math.PI), new THREE.MeshStandardMaterial({ color: 0x0b0806, roughness: 1, side: THREE.BackSide }));
    throat.rotation.x = Math.PI / 2 - 0.5;
    throat.position.set(0, 0.9, -1.2);
    g.add(throat);
    const dark = new THREE.Mesh(new THREE.CircleGeometry(1.3, 24), new THREE.MeshBasicMaterial({ color: 0x020101 }));
    dark.position.set(0, 1.1, -1.6);
    g.add(dark);
    // Glowing crystals peeking out + torches
    for (const sx of [-1, 1]) {
      const cr = new THREE.Mesh(this.mats.prismGeo, this.mats.crystals[sx < 0 ? 2 : 0]);
      cr.scale.set(0.15, 0.6, 0.15);
      cr.position.set(sx * 1.15, 0.3, -0.6);
      cr.rotation.z = sx * 0.4;
      g.add(cr);
      const l = new THREE.PointLight(sx < 0 ? 0x60e8ff : 0xff70e0, 1.6, 5, 2);
      l.position.set(sx * 1.1, 0.8, -0.3);
      g.add(l);
    }
    const sign = signBoard('DEEP CAVERNS', '⛏️ E to enter · rats inside!');
    sign.position.set(2.6, 0, 0.8);
    sign.rotation.y = -0.5;
    g.add(sign);
    this.scene.add(g);
    this.mouth = { pos: pos.clone(), yaw, group: g };
    return cols;
  }

  mouthNear(p: THREE.Vector3): boolean {
    if (!this.mouth || p.x > CAVE_MIN_X) return false;
    const m = this.mouth;
    const fx = m.pos.x - Math.sin(m.yaw) * 0.6, fz = m.pos.z - Math.cos(m.yaw) * 0.6;
    return Math.hypot(p.x - fx, p.z - fz) < 1.8 && Math.abs(p.y - m.pos.y) < 1.5;
  }

  // ---------------------------------------------------------------------------

  setActive(on: boolean): void {
    this.root.visible = on;
  }

  update(dt: number): void {
    this.time += dt;
    if (!this.root.visible) return;
    for (const a of this.animated) a.u.uTime.value = this.time;
    for (const f of this.flickers) f.l.intensity = f.base * (0.8 + 0.2 * Math.sin(this.time * 11 + f.ph) * Math.sin(this.time * 7.3 + f.ph * 2));
    this.mats.vein.emissiveIntensity = 2 + Math.sin(this.time * 3) * 0.8;
    for (const c of this.mats.crystals) c.emissiveIntensity = 1.6 + Math.sin(this.time * 1.3 + (c.userData.ph as number) * 1.7) * 0.4;
  }
}

// ---------------------------------------------------------------------------
// Materials & helpers
// ---------------------------------------------------------------------------

function canvasTex(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, w = 256, h = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

let glowTexCache: THREE.Texture | null = null;
function glowTex(): THREE.Texture {
  if (glowTexCache) return glowTexCache;
  glowTexCache = canvasTex((ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }, 128, 128);
  return glowTexCache;
}

function rockTexture(): THREE.CanvasTexture {
  return canvasTex((ctx, w, h) => {
    ctx.fillStyle = '#8a8178';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const v = Math.random();
      ctx.fillStyle = v < 0.45 ? `rgba(40,34,30,${0.15 + Math.random() * 0.25})` : v < 0.9 ? `rgba(170,160,150,${0.12 + Math.random() * 0.2})` : 'rgba(220,210,200,0.35)';
      const s = Math.random() < 0.9 ? 1 + Math.random() * 3 : 4 + Math.random() * 10;
      ctx.beginPath(); ctx.arc(Math.random() * w, Math.random() * h, s, 0, Math.PI * 2); ctx.fill();
    }
    // Cracks
    ctx.strokeStyle = 'rgba(25,20,18,0.55)';
    for (let i = 0; i < 26; i++) {
      ctx.lineWidth = 0.6 + Math.random() * 1.6;
      ctx.beginPath();
      let x = Math.random() * w, y = Math.random() * h;
      ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 40; y += (Math.random() - 0.5) * 40; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  }, 512, 512);
}

/** Rock with triplanar texturing (no stretching on walls) and baked coloured light. */
function rockMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ map: rockTexture(), vertexColors: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 bake;
        varying vec3 vBake;
        varying vec3 vTriP;
        varying vec3 vTriN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vBake = bake;
        vTriP = position;
        vTriN = normal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vBake;
        varying vec3 vTriP;
        varying vec3 vTriN;`)
      .replace('#include <map_fragment>', `
        vec3 bw = abs(vTriN) + 1e-4;
        bw *= bw; bw *= bw;
        bw /= (bw.x + bw.y + bw.z);
        vec4 tX = texture2D(map, vTriP.zy * 0.3);
        vec4 tY = texture2D(map, vTriP.xz * 0.3);
        vec4 tZ = texture2D(map, vTriP.xy * 0.3);
        diffuseColor *= tX * bw.x + tY * bw.y + tZ * bw.z;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vBake * (0.25 + diffuseColor.rgb * 1.1);`);
  };
  return mat;
}

function moteMaterial(color: THREE.Color, size: number, speed: number, height: number, twinkle: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: color }, uSize: { value: size }, uSpeed: { value: speed }, uH: { value: height } },
    vertexShader: `
      attribute float aPhase;
      uniform float uTime, uSize, uSpeed, uH;
      varying float vA;
      void main() {
        vec3 p = position;
        float a = 1.0;
        if (uH > 0.0) {
          float y = mod(uTime * uSpeed + aPhase * uH, uH);
          p.y += y;
          p.x += sin(uTime * 0.7 + aPhase * 40.0) * 0.4;
          p.z += cos(uTime * 0.6 + aPhase * 30.0) * 0.4;
          a = smoothstep(0.0, 0.15, y / uH) * (1.0 - smoothstep(0.75, 1.0, y / uH));
        }
        vA = a * (0.55 + 0.45 * sin(uTime * (1.5 + aPhase * 2.0) + aPhase * 60.0));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uSize * 700.0 / max(0.5, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float k = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(uColor * k * vA, k * vA);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    defines: twinkle ? { TWINKLE: 1 } : {},
  });
}

function waterMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      varying vec3 vW;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      uniform float uTime;
      varying vec3 vW;
      float wave(vec2 p) { return sin(p.x) * sin(p.y); }
      void main() {
        vec2 p = vW.xz * 0.7;
        float c = 0.0;
        c += wave(p + vec2(uTime * 0.35, uTime * 0.2));
        c += wave(p * 1.7 + vec2(-uTime * 0.3, uTime * 0.25)) * 0.6;
        c += wave(p * 3.1 + vec2(uTime * 0.5, -uTime * 0.4)) * 0.35;
        float caus = pow(max(0.0, 1.0 - abs(c)), 6.0);
        vec3 deep = vec3(0.01, 0.06, 0.09);
        vec3 glow = vec3(0.15, 1.3, 1.5);
        vec3 col = deep + glow * caus * 0.38 + vec3(0.02, 0.12, 0.14) * (0.5 + 0.5 * sin(uTime + vW.x * 0.2));
        gl_FragColor = vec4(col, 0.86);
      }`,
    transparent: true, depthWrite: false,
  });
}

function fallMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        float x = vUv.x * 18.0;
        float streak = h(vec2(floor(x), 0.0));
        float y = vUv.y * 6.0 + uTime * (2.5 + streak * 2.0);
        float s = smoothstep(0.3, 1.0, fract(y + streak * 5.0)) * (0.4 + streak * 0.6);
        float edge = smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x);
        vec3 col = vec3(0.5, 0.9, 1.1) * (0.35 + s);
        gl_FragColor = vec4(col * edge, (0.25 + s * 0.5) * edge);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
}

function lavaMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      uniform float uTime;
      varying vec3 vW;
      float n(vec2 p) { return sin(p.x) * sin(p.y); }
      void main() {
        vec2 p = vW.xz * 0.9;
        float f = n(p + vec2(uTime * 0.25, 0.0)) + n(p * 2.3 - vec2(0.0, uTime * 0.3)) * 0.5 + n(p * 5.0 + uTime * 0.4) * 0.25;
        float crust = smoothstep(0.1, 0.7, f);
        vec3 hot = vec3(4.5, 1.4, 0.2);
        vec3 cool = vec3(0.25, 0.04, 0.02);
        vec3 col = mix(hot, cool, crust) + vec3(1.5, 0.3, 0.0) * pow(max(0.0, 1.0 - abs(f - 0.05) * 3.0), 4.0);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

function flameMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `uniform float uTime; varying vec2 vUv; void main() { vUv = uv; vec3 p = position; p.x += sin(uTime * 9.0 + p.y * 8.0) * 0.04 * uv.y; p.z += cos(uTime * 7.0 + p.y * 6.0) * 0.04 * uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float k = 1.0 - vUv.y;
        float fl = 0.75 + 0.25 * sin(uTime * 17.0 + vUv.x * 30.0);
        vec3 col = mix(vec3(4.0, 1.2, 0.2), vec3(4.5, 3.2, 1.2), k * k) * fl;
        gl_FragColor = vec4(col * k, k);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
}

function makeMats() {
  const bark = barkTextures();
  const crystal = (c: number, i: number) => {
    const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(c).multiplyScalar(0.6), emissive: c, emissiveIntensity: 1.8, roughness: 0.32, metalness: 0.05, transparent: true, opacity: 0.88 });
    m.userData.ph = i;
    return m;
  };
  const prism = new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 1).translate(0, 0.5, 0);
  const tip = new THREE.ConeGeometry(0.5, 0.4, 6).translate(0, 1.2, 0);
  const prismGeo = mergeSimple(prism, tip);
  const smallShroom = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const smallShroomGeo = mergeSimple(
    new THREE.CylinderGeometry(0.015, 0.02, 0.1, 5).translate(0, 0.05, 0),
    new THREE.SphereGeometry(0.05, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.6, 1).translate(0, 0.1, 0),
  );
  return {
    rock: rockMaterial(),
    root: new THREE.MeshStandardMaterial({ map: bark.map, color: 0x9a7a5a, roughness: 0.95 }),
    shaft: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, 1.0, 0.85), transparent: true, opacity: 0.028, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    stem: new THREE.MeshStandardMaterial({ color: 0xd8d0c0, roughness: 0.7, emissive: 0x203838, emissiveIntensity: 0.5 }),
    cap: new THREE.MeshStandardMaterial({ roughness: 0.5 }),
    dotGeo: new THREE.SphereGeometry(0.04, 8, 6),
    smallShroom, smallShroomGeo,
    prismGeo,
    crystals: [0xff70e0, 0xa070ff, 0x60e8ff, 0xff9ad0].map(crystal),
    vein: new THREE.MeshStandardMaterial({ color: 0x80f0ff, emissive: 0x40d8ff, emissiveIntensity: 2.2, roughness: 0.35, metalness: 0.1 }),
    stone: new THREE.MeshStandardMaterial({ color: 0x6a645c, roughness: 0.9 }),
    pebble: new THREE.MeshStandardMaterial({ color: 0x3e3a35, roughness: 0.95, flatShading: true }),
    stalGeo: new THREE.ConeGeometry(0.5, 1, 7, 3).translate(0, 0.5, 0),
    stal: new THREE.MeshStandardMaterial({ color: 0x8a8076, roughness: 0.85 }),
    water: waterMaterial(),
    fall: fallMaterial(),
    lava: lavaMaterial(),
    flame: flameMaterial(),
    pad: new THREE.MeshStandardMaterial({ color: 0x2a6a50, emissive: 0x20a070, emissiveIntensity: 0.6, roughness: 0.6 }),
    obsidian: new THREE.MeshStandardMaterial({ color: 0x14100e, roughness: 0.35, metalness: 0.2 }),
    plank: new THREE.MeshStandardMaterial({ map: bark.map, color: 0xb08a60, roughness: 0.85 }),
    wire: new THREE.MeshBasicMaterial({ color: 0x1a1612 }),
    bulbGeo: new THREE.SphereGeometry(0.07, 10, 8),
    bulb: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.2, 0.8) }),
    iron: new THREE.MeshStandardMaterial({ color: 0x4a4a50, roughness: 0.5, metalness: 0.8 }),
    canvas: new THREE.MeshStandardMaterial({ color: 0x8a7a5a, roughness: 1, side: THREE.DoubleSide }),
    sandstone: new THREE.MeshStandardMaterial({ color: 0xb09a70, roughness: 0.85 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xffc040, metalness: 1, roughness: 0.4, emissive: 0x402800, emissiveIntensity: 0.6 }),
    mouthRock: new THREE.MeshStandardMaterial({ color: 0x7a746c, roughness: 0.95, flatShading: true }),
  };
}

function mergeSimple(...gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const parts = gs.map((g) => (g.index ? g.toNonIndexed() : g));
  const n = parts.reduce((a, g) => a + g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

function lumpify(g: THREE.BufferGeometry, rng: () => number): void {
  const p = g.attributes.position as THREE.BufferAttribute;
  const seen = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let k = seen.get(key);
    if (k === undefined) { k = 0.85 + rng() * 0.3; seen.set(key, k); }
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  g.computeVertexNormals();
}

function signBoard(title: string, sub: string): THREE.Group {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x6a4a2a, roughness: 0.9 });
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.3, 6), wood);
  post.position.y = 0.65;
  g.add(post);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#7a5a34'; ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#3a2410'; ctx.lineWidth = 6; ctx.strokeRect(3, 3, 250, 122);
  ctx.fillStyle = '#1e1208'; ctx.textAlign = 'center';
  ctx.font = '800 34px ui-rounded, system-ui'; ctx.fillText(title, 128, 58);
  ctx.font = '700 20px ui-rounded, system-ui'; ctx.fillText(sub, 128, 98);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 0.04), [wood, wood, wood, wood, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.15 }), wood]);
  board.position.y = 1.2;
  g.add(board);
  return g;
}

function ratBannerTex(): THREE.CanvasTexture {
  return canvasTex((ctx, w, h) => {
    ctx.fillStyle = '#5a1a1a'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e8d090';
    ctx.font = '900 120px ui-rounded, system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('🐀', w / 2, h / 2 + 40);
    ctx.strokeStyle = '#e8d090'; ctx.lineWidth = 8; ctx.strokeRect(10, 10, w - 20, h - 20);
  });
}
