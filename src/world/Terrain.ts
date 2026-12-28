import { createNoise2D, fbm, lerp, mulberry32, smoothstep, type Noise2D } from '../util/noise';
import { airportFlatK, DUNGEON_FLOOR, inDungeon, ISLAND, ISLAND_MIN_Z, ISLAND_R, islandFlat } from './RatIsland';
import { SHADOW_MIN_Z, shadowFlat } from './Shadowlands';

export const CHUNK_SIZE = 32;
/** Terrain grid spacing (world units). Physics interpolates the exact same triangles the mesh renders. */
export const CELL = 1;
export const CHUNK_RES = CHUNK_SIZE / CELL;

/**
 * Deterministic, infinite heightfield: rolling hills, winding streams, low ponds,
 * and a flattened clearing around the hamster's home.
 *
 * Scale: 1 unit ≈ 25 cm, so the hamster is ~0.6 long and a grass blade is up to ~1.5 tall.
 */
export class Terrain {
  readonly waterLevel = 0;
  readonly homeX = 0;
  readonly homeZ = 0;
  readonly homeHeight: number;

  private readonly nHills: Noise2D;
  private readonly nRolling: Noise2D;
  private readonly nRiver: Noise2D;
  private readonly nMeadow: Noise2D;
  private readonly nDirt: Noise2D;

  constructor(readonly seed: number) {
    this.nHills = createNoise2D(mulberry32(seed));
    this.nRolling = createNoise2D(mulberry32(seed + 1));
    this.nRiver = createNoise2D(mulberry32(seed + 2));
    this.nMeadow = createNoise2D(mulberry32(seed + 3));
    this.nDirt = createNoise2D(mulberry32(seed + 4));
    this.homeHeight = Math.max(this.waterLevel + 1.8, this.base(this.homeX, this.homeZ));
    this.airportHeight = Math.max(this.waterLevel + 1.6, this.base(100, -95));
  }

  /** The rats' airfield is levelled to this height. */
  readonly airportHeight: number;

  private base(x: number, z: number): number {
    return fbm(this.nHills, x * 0.005, z * 0.005, 4) * 9 + fbm(this.nRolling, x * 0.025, z * 0.025, 3) * 1.2 + 3;
  }

  private homeDist(x: number, z: number): number {
    return Math.hypot(x - this.homeX, z - this.homeZ);
  }

  /** 0..1: how much of a stream channel is here (1 = water core). */
  river(x: number, z: number): { core: number; bank: number } {
    const rv = Math.abs(fbm(this.nRiver, x * 0.0032 + 11.3, z * 0.0032 - 7.7, 3));
    const allowed = smoothstep(28, 48, this.homeDist(x, z));
    return {
      core: (1 - smoothstep(0.0, 0.028, rv)) * allowed,
      bank: (1 - smoothstep(0.02, 0.11, rv)) * allowed,
    };
  }

  /** Analytical height (used at grid vertices). */
  /** Underground floor provider (set by Underground) for the sealed tunnel region. */
  under: ((x: number, z: number) => number) | null = null;

  rawHeight(x: number, z: number): number {
    if (x > 7000 && this.under) return this.under(x, z);
    if (z > SHADOW_MIN_Z) return this.shadowHeight(x, z);
    if (z < ISLAND_MIN_Z) return this.islandHeight(x, z);
    let h = this.base(x, z);
    const { core, bank } = this.river(x, z);
    h = lerp(h, Math.min(h, this.waterLevel + 0.45), bank);
    h = lerp(h, this.waterLevel - 1.3, core);
    const flat = 1 - smoothstep(9, 24, this.homeDist(x, z));
    h = lerp(h, this.homeHeight, flat);
    const air = airportFlatK(x, z);
    return air > 0 ? lerp(h, this.airportHeight, air) : h;
  }

  /** Rat Island: open sea with one hilly island, a castle plateau and a beach runway. */
  private islandHeight(x: number, z: number): number {
    if (inDungeon(x, z)) return DUNGEON_FLOOR;
    const dx = x - ISLAND.x, dz = z - ISLAND.y;
    const r = Math.hypot(dx, dz);
    if (r > ISLAND_R + 80) return this.waterLevel - 6;
    const a = Math.atan2(dz, dx);
    const coast = ISLAND_R + fbm(this.nRiver, Math.cos(a) * 1.6 + 7, Math.sin(a) * 1.6 - 3, 3) * 24;
    const s = (coast - r) / 30; // > 0 inland
    let h: number;
    if (s <= 0) h = Math.max(this.waterLevel - 6, this.waterLevel + 0.15 + s * 9);
    else {
      const hills = fbm(this.nHills, x * 0.012 + 33, z * 0.012, 4) * 4 + 2.6 + fbm(this.nDirt, x * 0.05, z * 0.05, 2) * 0.4;
      h = this.waterLevel + 0.15 + smoothstep(0, 1, s) * Math.max(0.4, hills);
    }
    const f = islandFlat(x, z);
    return lerp(h, f.h, f.k);
  }

  /** The Shadowlands: higher, craggier ground with sharp ridges and a few black pools. */
  private shadowHeight(x: number, z: number): number {
    const ridge = 1 - Math.abs(fbm(this.nRolling, x * 0.011 + 40, z * 0.011 - 17, 4));
    let h = fbm(this.nHills, x * 0.006 + 90, z * 0.006, 4) * 11 + ridge * ridge * 5 + fbm(this.nDirt, x * 0.04, z * 0.04, 2) * 0.8 + 1.5;
    const f = shadowFlat(x, z);
    h = lerp(h, f.h, f.k);
    return h;
  }

  /** Height exactly matching the rendered triangles (diagonal split from (x0,z0) to (x1,z1)). */
  heightAt(x: number, z: number): number {
    const x0 = Math.floor(x / CELL) * CELL, z0 = Math.floor(z / CELL) * CELL;
    const fx = (x - x0) / CELL, fz = (z - z0) / CELL;
    const h00 = this.rawHeight(x0, z0);
    const h11 = this.rawHeight(x0 + CELL, z0 + CELL);
    if (fx > fz) {
      const h10 = this.rawHeight(x0 + CELL, z0);
      return h00 + fx * (h10 - h00) + fz * (h11 - h10);
    }
    const h01 = this.rawHeight(x0, z0 + CELL);
    return h00 + fz * (h01 - h00) + fx * (h11 - h01);
  }

  /** Smooth normal from the analytical field (seamless across chunks). */
  normalAt(x: number, z: number, out: { x: number; y: number; z: number }): void {
    const e = 0.5;
    const dx = this.rawHeight(x + e, z) - this.rawHeight(x - e, z);
    const dz = this.rawHeight(x, z + e) - this.rawHeight(x, z - e);
    const len = Math.hypot(dx, 2 * e, dz);
    out.x = -dx / len; out.y = (2 * e) / len; out.z = -dz / len;
  }

  waterDepth(x: number, z: number): number {
    return this.waterLevel - this.heightAt(x, z);
  }

  /** Where grass grows thick (0..1). */
  meadow(x: number, z: number): number {
    if (x > 7000) return 0;
    if (z > SHADOW_MIN_Z) {
      // Withered: patchy clumps, and bare ground in the arena and the arrival clearing
      const m = smoothstep(0.1, 0.5, fbm(this.nMeadow, x * 0.018, z * 0.018, 3));
      return m * 0.6 * (1 - shadowFlat(x, z).k);
    }
    if (z < ISLAND_MIN_Z) {
      if (inDungeon(x, z)) return 0;
      // Tufty island grass; bare on the beach, the runway and the castle plateau
      const m = smoothstep(-0.3, 0.3, fbm(this.nMeadow, x * 0.02, z * 0.02, 3));
      const shore = smoothstep(0.9, 1.8, this.rawHeight(x, z) - this.waterLevel);
      return m * shore * (1 - islandFlat(x, z).k) * 0.85;
    }
    const m = smoothstep(-0.25, 0.35, fbm(this.nMeadow, x * 0.018, z * 0.018, 3));
    const homeLawn = lerp(0.18, 1, smoothstep(6, 14, this.homeDist(x, z)));
    const h = this.rawHeight(x, z) - this.waterLevel;
    const shore = smoothstep(0.25, 0.9, h);
    return m * homeLawn * shore * (1 - this.dirt(x, z) * 0.85) * (1 - smoothstep(0.2, 0.7, airportFlatK(x, z)));
  }

  /** Bare dirt patches & the trampled clearing at home (0..1). */
  dirt(x: number, z: number): number {
    if (x > 7000) return 1;
    const patches = smoothstep(0.42, 0.62, fbm(this.nDirt, x * 0.03, z * 0.03, 3));
    if (z < ISLAND_MIN_Z) return inDungeon(x, z) ? 1 : Math.max(patches * 0.6, islandFlat(x, z).k * 0.9);
    const home = 1 - smoothstep(3.5, 7, this.homeDist(x, z));
    return Math.max(patches, home * 0.85, airportFlatK(x, z) * 0.7);
  }

  /** Per-vertex texture weights [grass, dirt, sand]. Rock is added on slopes in the shader. */
  splat(x: number, z: number, h: number): [number, number, number] {
    const sand = smoothstep(1.1, 0.25, h - this.waterLevel);
    const dirt = this.dirt(x, z) * (1 - sand);
    return [Math.max(0, 1 - sand - dirt), dirt, sand];
  }
}
