import type { Vector3 } from 'three';

/** What a collider is made of — drives impact effects when shot. */
export type Surface = 'wood' | 'stone' | 'fungus' | 'plant' | 'metal' | 'plastic';

interface ColliderInfo {
  /** Optional gameplay tag, e.g. 'bouncy:<id>' for puffball trampolines. */
  tag?: string;
  surface?: Surface;
  /** Id of the interactable/object that owns this collider (for damage). */
  ref?: string;
  /** Temporarily removed (e.g. a destroyed mushroom regrowing). */
  disabled?: boolean;
  /** One-way platform: solid only from above (you pass up through it and land on top). */
  oneWay?: boolean;
}

/** Axis-aligned box collider. */
export interface Box extends ColliderInfo {
  kind: 'box';
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
}

/** Vertical cylinder collider (tree trunks, stalks, rocks, mushroom caps). */
export interface Cyl extends ColliderInfo {
  kind: 'cyl';
  x: number; z: number; r: number;
  minY: number; maxY: number;
}

export type Collider = Box | Cyl;

export const box = (minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): Box =>
  ({ kind: 'box', minX, minY, minZ, maxX, maxY, maxZ });
export const cyl = (x: number, z: number, r: number, minY: number, maxY: number, tag?: string, surface?: Surface, ref?: string): Cyl =>
  ({ kind: 'cyl', x, z, r, minY, maxY, tag, surface, ref });

/** What the physics needs to know about the world. */
export interface PhysicsWorld {
  groundAt(x: number, z: number): number;
  /** Water too deep to wade into (`y` = feet height: you can fly over it). */
  isBlocked(x: number, z: number, y?: number): boolean;
}

/** A vertical cylinder body: `pos` is the center of its feet. */
export interface Body {
  pos: Vector3;
  vel: Vector3;
  radius: number;
  height: number;
  grounded: boolean;
  /** The collider we're standing on (null = terrain). */
  groundCollider?: Collider | null;
  /** True for the single step in which we touched down. */
  landed?: boolean;
  /** Downward speed at the moment of landing. */
  impactSpeed?: number;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Segment vs collider test for projectiles. Returns the hit fraction t∈[0,1] and a surface normal.
 */
export function segmentHitsCollider(c: Collider, a: Vector3, b: Vector3): { t: number; nx: number; ny: number; nz: number } | null {
  if (c.disabled) return null;
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  if (c.kind === 'cyl') {
    // Infinite cylinder in XZ, then clip to [minY,maxY]; also test the top cap.
    const ox = a.x - c.x, oz = a.z - c.z;
    const A = dx * dx + dz * dz, B = 2 * (ox * dx + oz * dz), C = ox * ox + oz * oz - c.r * c.r;
    let best: { t: number; nx: number; ny: number; nz: number } | null = null;
    if (C < 0 && a.y >= c.minY && a.y <= c.maxY) return { t: 0, nx: -dx, ny: -dy, nz: -dz };
    if (A > 1e-9) {
      const disc = B * B - 4 * A * C;
      if (disc >= 0) {
        const t = (-B - Math.sqrt(disc)) / (2 * A);
        const y = a.y + dy * t;
        if (t >= 0 && t <= 1 && y >= c.minY && y <= c.maxY) {
          const hx = ox + dx * t, hz = oz + dz * t, l = Math.hypot(hx, hz) || 1;
          best = { t, nx: hx / l, ny: 0, nz: hz / l };
        }
      }
    }
    if (dy < 0 && a.y >= c.maxY && b.y <= c.maxY) {
      const t = (c.maxY - a.y) / dy;
      const hx = ox + dx * t, hz = oz + dz * t;
      if (hx * hx + hz * hz <= c.r * c.r && (!best || t < best.t)) best = { t, nx: 0, ny: 1, nz: 0 };
    }
    return best;
  }
  // Slab test for boxes
  let t0 = 0, t1 = 1, nx = 0, ny = 0, nz = 0;
  const axes: [number, number, number, number, number][] = [[a.x, dx, c.minX, c.maxX, 0], [a.y, dy, c.minY, c.maxY, 1], [a.z, dz, c.minZ, c.maxZ, 2]];
  for (const [o, d, lo, hi, ax] of axes) {
    if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return null; continue; }
    let ta = (lo - o) / d, tb = (hi - o) / d;
    let sign = -1;
    if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; sign = 1; }
    if (ta > t0) { t0 = ta; nx = ax === 0 ? sign : 0; ny = ax === 1 ? sign : 0; nz = ax === 2 ? sign : 0; }
    t1 = Math.min(t1, tb);
    if (t0 > t1) return null;
  }
  return { t: t0, nx, ny, nz };
}

/** Returns the XZ push-out vector (dx, dz, depth) if the circle overlaps, else null. */
function overlap(c: Collider, x: number, z: number, r: number): [number, number, number] | null {
  let dx: number, dz: number, lim: number;
  if (c.kind === 'box') {
    dx = x - clamp(x, c.minX, c.maxX);
    dz = z - clamp(z, c.minZ, c.maxZ);
    lim = r;
  } else {
    dx = x - c.x;
    dz = z - c.z;
    lim = r + c.r;
  }
  const d2 = dx * dx + dz * dz;
  if (d2 >= lim * lim) return null;
  const d = Math.sqrt(d2);
  if (d > 1e-6) return [dx / d, dz / d, lim - d];
  // Center inside a box: push along shallowest axis
  if (c.kind === 'box') {
    const opts: [number, number, number][] = [
      [-1, 0, x - c.minX + r], [1, 0, c.maxX - x + r], [0, -1, z - c.minZ + r], [0, 1, c.maxZ - z + r],
    ];
    return opts.reduce((a, b) => (b[2] < a[2] ? b : a));
  }
  return [1, 0, lim];
}

export function colliderOverlapsCircle(c: Collider, x: number, z: number, r: number): boolean {
  return overlap(c, x, z, r) !== null;
}

/**
 * Move a body for one fixed step against terrain + colliders.
 * - Horizontal: circle push-out, skipping things low enough to step onto; deep water blocks.
 * - Vertical: gravity, ceilings, and landing on terrain or the highest supporting collider.
 */
export function moveBody(
  body: Body, dt: number, colliders: readonly Collider[], world: PhysicsWorld, stepHeight: number, gravity: number,
): void {
  const { pos: p, vel: v, radius: r, height: h } = body;
  const wasGrounded = body.grounded;

  // --- Horizontal ---
  const ox = p.x, oz = p.z;
  p.x += v.x * dt;
  p.z += v.z * dt;
  if (world.isBlocked(p.x, p.z, p.y)) {
    // Slide along the shoreline: try each axis separately.
    if (!world.isBlocked(p.x, oz, p.y)) { p.z = oz; v.z = 0; }
    else if (!world.isBlocked(ox, p.z, p.y)) { p.x = ox; v.x = 0; }
    else { p.x = ox; p.z = oz; v.x = v.z = 0; }
  }
  for (let iter = 0; iter < 2; iter++) {
    for (const c of colliders) {
      if (c.disabled || c.oneWay) continue;
      if (p.y >= c.maxY - stepHeight) continue;
      if (p.y + h <= c.minY) continue;
      const o = overlap(c, p.x, p.z, r);
      if (!o) continue;
      const [nx, nz, depth] = o;
      p.x += nx * depth;
      p.z += nz * depth;
      const vn = v.x * nx + v.z * nz;
      if (vn < 0) { v.x -= vn * nx; v.z -= vn * nz; }
    }
  }

  // --- Vertical ---
  const prevY = p.y;
  v.y -= gravity * dt;
  p.y += v.y * dt;

  if (v.y > 0) {
    for (const c of colliders) {
      if (c.disabled || c.oneWay) continue;
      if (prevY + h <= c.minY + 1e-4 && p.y + h > c.minY && overlap(c, p.x, p.z, r * 0.9)) {
        p.y = c.minY - h;
        v.y = 0;
      }
    }
  }

  let ground = world.groundAt(p.x, p.z);
  let groundCollider: Collider | null = null;
  const support = r * 0.6;
  for (const c of colliders) {
    if (c.disabled) continue;
    if (c.maxY <= prevY + stepHeight + 1e-4 && c.maxY > ground && overlap(c, p.x, p.z, support)) {
      ground = c.maxY;
      groundCollider = c;
    }
  }
  body.groundCollider = groundCollider;
  const fallSpeed = -v.y;

  if (p.y <= ground) {
    p.y = ground;
    v.y = 0;
    body.grounded = true;
  } else if (wasGrounded && v.y <= 0 && p.y - ground < stepHeight + Math.hypot(v.x, v.z) * dt) {
    p.y = ground; // stick to slopes and small steps when walking downhill
    v.y = 0;
    body.grounded = true;
  } else {
    body.grounded = false;
  }
  body.landed = body.grounded && !wasGrounded;
  body.impactSpeed = body.landed ? fallSpeed : 0;
}
