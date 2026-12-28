import * as THREE from 'three';
import { mulberry32 } from '../util/noise';

/**
 * The Backrooms: an endless-feeling maze of yellow wallpaper, damp carpet and buzzing
 * ceiling lights, through a fake wall behind the King Rat's throne. This file holds the
 * maze itself (generation + navigation for the monster); RatIsland builds the geometry.
 *
 * Local coordinates (relative to DUNGEON), on a grid of CELL-sized rooms.
 */
export const BR = { x0: 168, z0: -24, n: 20, cell: 8, h: 4.5 } as const;
export const BR_X1 = BR.x0 + BR.n * BR.cell;
export const BR_Z1 = BR.z0 + BR.n * BR.cell;
/** The cell row the entrance corridor comes in at (on the west side). */
export const BR_ENTRY_ROW = 9;
/** Half-thickness of the inner walls. */
export const BR_WALL_T = 0.25;

/** Wall between two cells: 'wall' (solid), 'door' (wall with a 3 m doorway), 'open' (no wall). */
export type Edge = 'wall' | 'door' | 'open';

export class BackroomsMap {
  /** East edge of cell (i, j): between (i, j) and (i+1, j). */
  readonly ew: Edge[][] = [];
  /** South edge of cell (i, j): between (i, j) and (i, j+1). */
  readonly sw: Edge[][] = [];

  /** Grid layout (local to the origin passed to the queries). The Backrooms by default. */
  readonly n: number;
  readonly cell: number;
  readonly x0: number;
  readonly z0: number;
  /** Row of the west wall's way in (-1: none). */
  readonly entryRow: number;

  /** `open`: no inner walls at all (an arena), just the outer edge. */
  /** `start`: the row the maze grows from (on the west side); `entryRow`: -1 for no way in through the west wall. */
  constructor(seed = 1777, cfg: { n: number; cell: number; x0: number; z0: number; open?: boolean; start?: number; entryRow?: number; loops?: number } = { n: BR.n, cell: BR.cell, x0: BR.x0, z0: BR.z0 }) {
    this.n = cfg.n; this.cell = cfg.cell; this.x0 = cfg.x0; this.z0 = cfg.z0;
    this.entryRow = cfg.open ? -1 : cfg.entryRow ?? BR_ENTRY_ROW;
    const startRow = Math.min(cfg.n - 1, cfg.start ?? BR_ENTRY_ROW);
    const loops = cfg.loops ?? 0.33;
    const n = this.n;
    const rng = mulberry32(seed);
    for (let i = 0; i < n; i++) {
      this.ew.push(Array(n).fill('wall'));
      this.sw.push(Array(n).fill('wall'));
    }
    if (cfg.open) {
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { this.ew[i][j] = 'open'; this.sw[i][j] = 'open'; }
      return;
    }
    // A perfect maze (every room reachable)…
    const seen = new Set<number>();
    const stack: [number, number][] = [[0, startRow]];
    seen.add(startRow);
    while (stack.length) {
      const [i, j] = stack[stack.length - 1];
      const next = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
        .map(([di, dj]) => [i + di, j + dj] as [number, number])
        .filter(([a, b]) => a >= 0 && b >= 0 && a < n && b < n && !seen.has(a * n + b));
      if (!next.length) { stack.pop(); continue; }
      const [a, b] = next[Math.floor(rng() * next.length)];
      this.setEdge(i, j, a, b, rng() < 0.55 ? 'door' : 'open');
      seen.add(a * n + b);
      stack.push([a, b]);
    }
    // …then knock lots of extra holes for loops (so you can circle round the monster)
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (i < n - 1 && this.ew[i][j] === 'wall' && rng() < loops) this.ew[i][j] = rng() < 0.5 ? 'door' : 'open';
      if (j < n - 1 && this.sw[i][j] === 'wall' && rng() < loops) this.sw[i][j] = rng() < 0.5 ? 'door' : 'open';
    }
    // A few big empty halls
    for (let k = 0; k < 5; k++) {
      const ci = 2 + Math.floor(rng() * (n - 5)), cj = 2 + Math.floor(rng() * (n - 5));
      for (let i = ci; i < ci + 3; i++) for (let j = cj; j < cj + 3; j++) {
        if (i < ci + 2) this.ew[i][j] = 'open';
        if (j < cj + 2) this.sw[i][j] = 'open';
      }
    }
  }

  private setEdge(i: number, j: number, a: number, b: number, e: Edge): void {
    if (a === i + 1) this.ew[i][j] = e;
    else if (a === i - 1) this.ew[a][j] = e;
    else if (b === j + 1) this.sw[i][j] = e;
    else this.sw[i][b] = e;
  }

  passable(i: number, j: number, a: number, b: number): boolean {
    const n = this.n;
    if (a < 0 || b < 0 || a >= n || b >= n) return false;
    if (a === i + 1) return this.ew[i][j] !== 'wall';
    if (a === i - 1) return this.ew[a][j] !== 'wall';
    if (b === j + 1) return this.sw[i][j] !== 'wall';
    return this.sw[i][b] !== 'wall';
  }

  /** Which cell a world point is in (null outside). `ox, oz` = DUNGEON origin. */
  cellOf(x: number, z: number, ox: number, oz: number): [number, number] | null {
    const i = Math.floor((x - ox - this.x0) / this.cell), j = Math.floor((z - oz - this.z0) / this.cell);
    return i >= 0 && j >= 0 && i < this.n && j < this.n ? [i, j] : null;
  }

  /** World centre of a cell. */
  center(i: number, j: number, ox: number, oz: number, y: number): THREE.Vector3 {
    return new THREE.Vector3(ox + this.x0 + (i + 0.5) * this.cell, y, oz + this.z0 + (j + 0.5) * this.cell);
  }

  /** Midpoint of the edge between two neighbouring cells (where the doorway is). */
  edgeMid(i: number, j: number, a: number, b: number, ox: number, oz: number, y: number): THREE.Vector3 {
    const c1 = this.center(i, j, ox, oz, y), c2 = this.center(a, b, ox, oz, y);
    return c1.add(c2).multiplyScalar(0.5);
  }

  /**
   * The solid walls around a room, as points on each wall's face (at floor height, middle
   * of the side) with the normal pointing into the room. Doorways and open sides are skipped.
   */
  wallFaces(i: number, j: number, ox: number, oz: number, y: number): { pos: THREE.Vector3; normal: THREE.Vector3 }[] {
    const n = this.n, C = this.cell, T = BR_WALL_T;
    const c = this.center(i, j, ox, oz, y);
    const out: { pos: THREE.Vector3; normal: THREE.Vector3 }[] = [];
    const add = (x: number, z: number, nx: number, nz: number) => out.push({ pos: new THREE.Vector3(x, y, z), normal: new THREE.Vector3(nx, 0, nz) });
    const xW = ox + this.x0 + i * C, xE = xW + C, zN = oz + this.z0 + j * C, zS = zN + C;
    if (i === n - 1) add(xE, c.z, -1, 0); else if (this.ew[i][j] === 'wall') add(xE - T, c.z, -1, 0);
    if (i === 0) { if (j !== this.entryRow) add(xW, c.z, 1, 0); } else if (this.ew[i - 1][j] === 'wall') add(xW + T, c.z, 1, 0);
    if (j === n - 1) add(c.x, zS, 0, -1); else if (this.sw[i][j] === 'wall') add(c.x, zS - T, 0, -1);
    if (j === 0) add(c.x, zN, 0, 1); else if (this.sw[i][j - 1] === 'wall') add(c.x, zN + T, 0, 1);
    return out;
  }

  /** Breadth-first distances (in rooms) from a cell to every other room. */
  distancesFrom(i: number, j: number): Int16Array {
    const n = this.n;
    const d = new Int16Array(n * n).fill(-1);
    const q = [i * n + j];
    d[i * n + j] = 0;
    for (let h = 0; h < q.length; h++) {
      const c = q[h], ci = Math.floor(c / n), cj = c % n;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const a = ci + di, b = cj + dj;
        if (!this.passable(ci, cj, a, b) || d[a * n + b] >= 0) continue;
        d[a * n + b] = d[c] + 1;
        q.push(a * n + b);
      }
    }
    return d;
  }

  /** The next room to step into on the shortest way from (i, j) to the target (from its distance map). */
  stepToward(i: number, j: number, distToTarget: Int16Array): [number, number] | null {
    const n = this.n;
    let best: [number, number] | null = null, bd = distToTarget[i * n + j];
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const a = i + di, b = j + dj;
      if (!this.passable(i, j, a, b)) continue;
      const v = distToTarget[a * n + b];
      if (v >= 0 && v < bd) { bd = v; best = [a, b]; }
    }
    return best;
  }
}

// ---------------------------------------------------------------------------
// Textures: old yellow wallpaper, damp carpet, ceiling tiles
// ---------------------------------------------------------------------------

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function backroomsMaterials(): { wall: THREE.Material; carpet: THREE.Material; ceiling: THREE.Material; panel: THREE.MeshBasicMaterial; trim: THREE.Material } {
  const rng = mulberry32(99);
  const wallTex = canvasTex(256, (g, s) => {
    g.fillStyle = '#cbb860';
    g.fillRect(0, 0, s, s);
    // Faded vertical stripes
    for (let x = 0; x < s; x += 32) {
      g.fillStyle = 'rgba(150, 128, 50, 0.22)';
      g.fillRect(x, 0, 12, s);
      g.fillStyle = 'rgba(255, 245, 190, 0.12)';
      g.fillRect(x + 16, 0, 3, s);
    }
    // A tiny repeating chevron pattern
    g.strokeStyle = 'rgba(120, 100, 40, 0.18)';
    g.lineWidth = 2;
    for (let y = 8; y < s; y += 22) for (let x = 6; x < s; x += 32) {
      g.beginPath(); g.moveTo(x, y + 4); g.lineTo(x + 5, y); g.lineTo(x + 10, y + 4); g.stroke();
    }
    // Stains
    for (let k = 0; k < 14; k++) {
      const x = rng() * s, y = rng() * s, r = 6 + rng() * 22;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(110, 90, 30, 0.18)');
      gr.addColorStop(1, 'rgba(110, 90, 30, 0)');
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
  const carpetTex = canvasTex(256, (g, s) => {
    g.fillStyle = '#8e7c48';
    g.fillRect(0, 0, s, s);
    const img = g.getImageData(0, 0, s, s);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rng() - 0.5) * 34;
      img.data[i] += n; img.data[i + 1] += n * 0.9; img.data[i + 2] += n * 0.6;
    }
    g.putImageData(img, 0, 0);
    for (let k = 0; k < 6; k++) {
      const x = rng() * s, y = rng() * s, r = 18 + rng() * 40;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(70, 58, 26, 0.35)');
      gr.addColorStop(1, 'rgba(70, 58, 26, 0)');
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
  const ceilTex = canvasTex(128, (g, s) => {
    g.fillStyle = '#d9d2ae';
    g.fillRect(0, 0, s, s);
    g.fillStyle = 'rgba(120, 110, 80, 0.35)';
    g.fillRect(0, 0, s, 3);
    g.fillRect(0, 0, 3, s);
    for (let k = 0; k < 220; k++) { g.fillStyle = 'rgba(140, 130, 100, 0.25)'; g.fillRect(rng() * s, rng() * s, 1.5, 1.5); }
  });
  return {
    wall: new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 }),
    carpet: new THREE.MeshStandardMaterial({ map: carpetTex, roughness: 1 }),
    ceiling: new THREE.MeshStandardMaterial({ map: ceilTex, roughness: 0.9 }),
    panel: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.1, 1.7) }),
    trim: new THREE.MeshStandardMaterial({ color: 0x7a6a3a, roughness: 0.8 }),
  };
}
