import * as THREE from 'three';
import { hashCell, mulberry32 } from '../util/noise';
import { barkTextures } from '../render/textures';
import type { Terrain } from './Terrain';

/**
 * Underground tunnel networks.
 *
 * Each burrow hole on the surface leads to its own network: dirt chambers joined
 * by tunnels, lit by glowing crystals, glow-worms and your lantern. Networks live
 * in a sealed region far from the overworld (x > UNDER_X); the terrain reports a
 * flat floor there and `inside()` defines the walls, so the regular physics,
 * AI and projectiles all just work underground.
 */
export const UNDER_X = 7000;
export const FLOOR_Y = 2;
const WALL_H = 3.2;
const TUNNEL_W = 1.05;

export type ChamberKind = 'entry' | 'den' | 'treasure' | 'plain';
export interface Chamber { x: number; z: number; r: number; kind: ChamberKind }
interface Tunnel { a: Chamber; b: Chamber }

export class Network {
  readonly chambers: Chamber[] = [];
  readonly tunnels: Tunnel[] = [];
  group: THREE.Group | null = null;
  populated = false;
  readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number;

  constructor(readonly id: number, readonly key: string, readonly surface: THREE.Vector3, seed: number) {
    const ox = UNDER_X + 600 + id * 400, oz = 0;
    const rng = mulberry32(hashCell(id, 77, seed));
    this.chambers.push({ x: ox, z: oz, r: 2.6, kind: 'entry' });
    const n = 4 + Math.floor(rng() * 3);
    let prev = this.chambers[0];
    let heading = rng() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const kind: ChamberKind = i === n - 1 ? 'den' : i === Math.floor(n / 2) ? 'treasure' : 'plain';
      const r = kind === 'den' ? 4.4 : kind === 'treasure' ? 3.2 : 2.4 + rng() * 1.2;
      let placed: Chamber | null = null;
      for (let tries = 0; tries < 20 && !placed; tries++) {
        heading += (rng() - 0.5) * 1.6;
        const d = prev.r + r + 3.5 + rng() * 4;
        const c = { x: prev.x + Math.sin(heading) * d, z: prev.z + Math.cos(heading) * d, r, kind };
        if (this.chambers.every((o) => Math.hypot(o.x - c.x, o.z - c.z) > o.r + c.r + 2.5)) placed = c;
      }
      if (!placed) continue;
      this.chambers.push(placed);
      this.tunnels.push({ a: prev, b: placed });
      // Occasionally branch off from an earlier chamber instead of the last one
      prev = rng() < 0.3 && this.chambers.length > 2 ? this.chambers[Math.floor(rng() * (this.chambers.length - 1))] : placed;
    }
    const pad = 6;
    this.minX = Math.min(...this.chambers.map((c) => c.x - c.r)) - pad;
    this.maxX = Math.max(...this.chambers.map((c) => c.x + c.r)) + pad;
    this.minZ = Math.min(...this.chambers.map((c) => c.z - c.r)) - pad;
    this.maxZ = Math.max(...this.chambers.map((c) => c.z + c.r)) + pad;
  }

  get entry(): Chamber { return this.chambers[0]; }

  contains(x: number, z: number): boolean {
    return x > this.minX && x < this.maxX && z > this.minZ && z < this.maxZ;
  }

  /** Walkable floor (inside a chamber or a tunnel). */
  inside(x: number, z: number): boolean {
    for (const c of this.chambers) if (Math.hypot(x - c.x, z - c.z) < c.r - 0.35) return true;
    for (const t of this.tunnels) if (segDist(x, z, t.a, t.b) < TUNNEL_W - 0.3) return true;
    return false;
  }
}

function segDist(x: number, z: number, a: Chamber, b: Chamber): number {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
}

export interface Entrance { key: string; pos: THREE.Vector3; group: THREE.Group; net: Network | null; netId: number }

export class Underground {
  readonly entrances = new Map<string, Entrance>();
  readonly networks: Network[] = [];
  private readonly root = new THREE.Group();
  private nextNet = 0;
  private time = 0;
  private readonly mats: ReturnType<typeof makeMats>;
  /** Called the first time a network is entered (to add raiders, loot, treasure). */
  onPopulate: ((net: Network) => void) | null = null;

  constructor(private readonly scene: THREE.Scene, private readonly terrain: Terrain, private readonly seed: number) {
    scene.add(this.root);
    this.mats = makeMats();
    terrain.under = (x, z) => this.floorAt(x, z);
  }

  floorAt(_x: number, _z: number): number {
    return FLOOR_Y;
  }

  networkAt(x: number, z: number): Network | null {
    if (x < UNDER_X) return null;
    for (const n of this.networks) if (n.contains(x, z)) return n;
    return null;
  }

  inside(x: number, z: number): boolean {
    const n = this.networkAt(x, z);
    return !!n && n.inside(x, z);
  }

  /** Place the guaranteed entrance near home plus streamed ones in the wild. */
  addEntrance(key: string, pos: THREE.Vector3): Entrance {
    let e = this.entrances.get(key);
    if (e) return e;
    const group = makeHole(this.mats);
    group.position.copy(pos);
    this.root.add(group);
    e = { key, pos: pos.clone(), group, net: null, netId: this.nextNet++ };
    this.entrances.set(key, e);
    return e;
  }

  /** Surface: is there a hole to crawl into right here? */
  entranceNear(p: THREE.Vector3, r = 0.9): Entrance | null {
    if (p.x > UNDER_X) return null;
    for (const e of this.entrances.values()) if (Math.hypot(e.pos.x - p.x, e.pos.z - p.z) < r && Math.abs(e.pos.y - p.y) < 1) return e;
    return null;
  }

  /** Underground: standing under the shaft back up? */
  exitNear(p: THREE.Vector3): Network | null {
    const n = this.networkAt(p.x, p.z);
    if (!n) return null;
    return Math.hypot(p.x - n.entry.x, p.z - n.entry.z) < 1.2 ? n : null;
  }

  /** Build (once) and return the network behind an entrance. */
  open(e: Entrance): Network {
    if (!e.net) {
      e.net = new Network(e.netId, e.key, e.pos, this.seed);
      this.networks.push(e.net);
    }
    const n = e.net;
    if (!n.group) {
      n.group = buildNetwork(n, this.mats);
      this.root.add(n.group);
    }
    if (!n.populated) {
      n.populated = true;
      this.onPopulate?.(n);
    }
    return n;
  }

  /** Camera collision meshes near a point underground. */
  blockers(p: THREE.Vector3): THREE.Object3D[] {
    const n = this.networkAt(p.x, p.z);
    return n?.group ? (n.group.userData.walls as THREE.Object3D[]) : [];
  }

  update(dt: number): void {
    this.time += dt;
    this.mats.glowworm.opacity = 0.75 + Math.sin(this.time * 1.3) * 0.2;
    this.mats.crystal.emissiveIntensity = 2.2 + Math.sin(this.time * 2) * 0.4;
  }
}

// ---------------------------------------------------------------------------
// Meshes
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

function makeMats() {
  const soil = canvasTex((ctx, w, h) => {
    ctx.fillStyle = '#4a3624';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4000; i++) {
      const v = Math.random();
      ctx.fillStyle = v < 0.4 ? 'rgba(30,20,12,0.35)' : v < 0.8 ? 'rgba(110,82,56,0.3)' : 'rgba(150,130,110,0.5)';
      const s = Math.random() < 0.95 ? 1 + Math.random() * 2 : 3 + Math.random() * 5;
      ctx.beginPath(); ctx.arc(Math.random() * w, Math.random() * h, s, 0, Math.PI * 2); ctx.fill();
    }
    // Strata
    for (let y = 0; y < h; y += 20 + Math.random() * 30) {
      ctx.fillStyle = `rgba(${Math.random() < 0.5 ? '90,64,40' : '40,28,18'},0.25)`;
      ctx.fillRect(0, y, w, 4 + Math.random() * 8);
    }
  });
  const wallMap = soil.clone(); wallMap.repeat.set(6, 1.5); wallMap.needsUpdate = true;
  const floorMap = soil.clone(); floorMap.repeat.set(2, 2); floorMap.needsUpdate = true;
  const bark = barkTextures();
  return {
    wall: new THREE.MeshStandardMaterial({ map: wallMap, roughness: 1, side: THREE.BackSide }),
    floor: new THREE.MeshStandardMaterial({ map: floorMap, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 }),
    root: new THREE.MeshStandardMaterial({ map: bark.map, color: 0xa08060, roughness: 0.95 }),
    crystal: new THREE.MeshStandardMaterial({ color: 0x7fe8ff, emissive: 0x3ac8ff, emissiveIntensity: 2.4, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.9 }),
    crystalPurple: new THREE.MeshStandardMaterial({ color: 0xd8a0ff, emissive: 0xb050ff, emissiveIntensity: 2.2, roughness: 0.15, transparent: true, opacity: 0.9 }),
    glowworm: new THREE.PointsMaterial({ color: new THREE.Color(0.6, 2.2, 1.8), size: 0.06, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    shaft: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 1.1, 0.9), transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    hole: new THREE.MeshBasicMaterial({ color: 0x050302 }),
    mound: new THREE.MeshStandardMaterial({ map: floorMap, color: 0xb89a80, roughness: 1 }),
    stone: new THREE.MeshStandardMaterial({ color: 0x6a645c, roughness: 0.9 }),
  };
}

/** Lumpy, displaced BackSide wall pieces. */
function lump(g: THREE.BufferGeometry, amp: number, seed: number): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(x * 2.1 + seed) * Math.sin(y * 2.7 + seed * 0.3) * Math.sin(z * 1.9 + seed * 1.7) + Math.sin(x * 5.3 + z * 4.1 + y * 3) * 0.3;
    const len = Math.hypot(x, z) || 1;
    // Push outward horizontally (walls bulge), keep the floor seam tight
    const k = (y < 0.2 ? y / 0.2 : 1) * amp * n;
    p.setXYZ(i, x + (x / len) * k, y, z + (z / len) * k);
  }
  g.computeVertexNormals();
  return g;
}

function buildNetwork(n: Network, m: ReturnType<typeof makeMats>): THREE.Group {
  const g = new THREE.Group();
  const walls: THREE.Object3D[] = [];
  const add = (mesh: THREE.Mesh, wall = false) => { mesh.receiveShadow = true; g.add(mesh); if (wall) walls.push(mesh); return mesh; };
  const rng = mulberry32(n.id * 977 + 13);
  const tunnelTop = 1.95;

  for (const c of n.chambers) {
    // Floor
    const floor = add(new THREE.Mesh(new THREE.CircleGeometry(c.r + 0.5, 48), m.floor));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(c.x, FLOOR_Y, c.z);
    // Wall arcs with gaps where tunnels connect (and lintels above the gaps)
    const gaps: [number, number][] = [];
    for (const t of n.tunnels) {
      const o = t.a === c ? t.b : t.b === c ? t.a : null;
      if (!o) continue;
      const ang = Math.atan2(o.x - c.x, o.z - c.z);
      const half = Math.asin(Math.min(0.95, (TUNNEL_W * 1.3) / c.r));
      gaps.push([ang - half, ang + half]);
    }
    gaps.sort((a, b) => a[0] - b[0]);
    const arcs: [number, number][] = [];
    if (!gaps.length) arcs.push([0, Math.PI * 2]);
    else {
      for (let i = 0; i < gaps.length; i++) {
        const end = gaps[i][1], next = i + 1 < gaps.length ? gaps[i + 1][0] : gaps[0][0] + Math.PI * 2;
        if (next > end) arcs.push([end, next - end]);
      }
    }
    for (const [start, len] of arcs) {
      const geo = lump(new THREE.CylinderGeometry(c.r, c.r * 1.06, WALL_H, Math.max(6, Math.ceil(len * 10)), 8, true, start, len).translate(0, WALL_H / 2, 0), 0.18, c.x);
      const w = add(new THREE.Mesh(geo, m.wall), true);
      w.position.set(c.x, FLOOR_Y, c.z);
    }
    for (const [a0, a1] of gaps) {
      const geo = new THREE.CylinderGeometry(c.r, c.r, WALL_H - tunnelTop, 8, 2, true, a0, a1 - a0).translate(0, tunnelTop + (WALL_H - tunnelTop) / 2, 0);
      const w = add(new THREE.Mesh(geo, m.wall), true);
      w.position.set(c.x, FLOOR_Y, c.z);
    }
    // Domed ceiling
    const dome = add(new THREE.Mesh(lump(new THREE.SphereGeometry(c.r * 1.03, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0.12, c.z), m.wall), true);
    dome.scale.set(1, 0.45, 1);
    dome.position.set(c.x, FLOOR_Y + WALL_H - 0.05, c.z);

    // Decor: hanging roots, crystals, glow-worms, pebbles
    for (let i = 0; i < 6 + c.r * 2; i++) {
      const a = rng() * Math.PI * 2, r = rng() * c.r * 0.85;
      const len = 0.6 + rng() * 1.4;
      const pts = [new THREE.Vector3(0, 0, 0), new THREE.Vector3((rng() - 0.5) * 0.3, -len * 0.5, (rng() - 0.5) * 0.3), new THREE.Vector3((rng() - 0.5) * 0.5, -len, (rng() - 0.5) * 0.5)];
      const root = add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.025 + rng() * 0.03, 5, false), m.root));
      root.position.set(c.x + Math.sin(a) * r, FLOOR_Y + WALL_H + 0.6 - (r / c.r) * 0.6, c.z + Math.cos(a) * r);
      root.castShadow = true;
    }
    for (let i = 0; i < 2 + Math.floor(rng() * 3); i++) {
      const a = rng() * Math.PI * 2, r = c.r - 0.5 - rng() * 0.3;
      const cluster = new THREE.Group();
      for (let k = 0; k < 4; k++) {
        const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.08 + rng() * 0.12, 0), rng() < 0.6 ? m.crystal : m.crystalPurple);
        cr.scale.set(0.5, 1.6 + rng(), 0.5);
        cr.position.set((rng() - 0.5) * 0.3, 0.1, (rng() - 0.5) * 0.3);
        cr.rotation.set((rng() - 0.5) * 0.8, rng() * 3, (rng() - 0.5) * 0.8);
        cluster.add(cr);
      }
      cluster.position.set(c.x + Math.sin(a) * r, FLOOR_Y, c.z + Math.cos(a) * r);
      g.add(cluster);
    }
    const pts: number[] = [];
    for (let i = 0; i < 60; i++) {
      const a = rng() * Math.PI * 2, r = rng() * c.r;
      pts.push(c.x + Math.sin(a) * r, FLOOR_Y + WALL_H + 0.3 - (r / c.r) * 0.3 - rng() * 0.2, c.z + Math.cos(a) * r);
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.add(new THREE.Points(pg, m.glowworm));
    for (let i = 0; i < 8; i++) {
      const a = rng() * Math.PI * 2, r = c.r * (0.6 + rng() * 0.3);
      const s = add(new THREE.Mesh(new THREE.DodecahedronGeometry(0.08 + rng() * 0.12, 0), m.stone));
      s.position.set(c.x + Math.sin(a) * r, FLOOR_Y + 0.03, c.z + Math.cos(a) * r);
      s.castShadow = true;
    }
    if (c.kind === 'entry') {
      // Shaft of daylight + root ladder back up
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.8, WALL_H + 0.6, 20, 1, true), m.shaft);
      shaft.position.set(c.x, FLOOR_Y + (WALL_H + 0.6) / 2, c.z);
      g.add(shaft);
      const sky = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 2.4, 2.1) }));
      sky.rotation.x = Math.PI / 2;
      sky.position.set(c.x, FLOOR_Y + WALL_H + 0.25, c.z);
      g.add(sky);
      for (let i = 0; i < 6; i++) {
        const rung = add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6), m.root));
        rung.rotation.z = Math.PI / 2;
        rung.position.set(c.x + 0.6, FLOOR_Y + 0.35 + i * 0.5, c.z);
      }
    }
  }

  // Tunnels
  for (const t of n.tunnels) {
    const dx = t.b.x - t.a.x, dz = t.b.z - t.a.z, len = Math.hypot(dx, dz);
    const ux = dx / len, uz = dz / len;
    const s = new THREE.Vector3(t.a.x + ux * (t.a.r - 0.6), FLOOR_Y + 0.6, t.a.z + uz * (t.a.r - 0.6));
    const e = new THREE.Vector3(t.b.x - ux * (t.b.r - 0.6), FLOOR_Y + 0.6, t.b.z - uz * (t.b.r - 0.6));
    const curve = new THREE.LineCurve3(s, e);
    const tube = add(new THREE.Mesh(new THREE.TubeGeometry(curve, Math.ceil(s.distanceTo(e) * 2), TUNNEL_W * 1.3, 18, false), m.wall), true);
    void tube;
    const floor = add(new THREE.Mesh(new THREE.PlaneGeometry(s.distanceTo(e) + 0.6, TUNNEL_W * 2.4), m.floor));
    floor.rotation.set(-Math.PI / 2, 0, -Math.atan2(dz, dx));
    floor.position.set((s.x + e.x) / 2, FLOOR_Y + 0.002, (s.z + e.z) / 2);
    // A few roots poking through
    for (let i = 0; i < 3; i++) {
      const k = 0.2 + rng() * 0.6;
      const root = add(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.04, 0.6, 5), m.root));
      root.position.set(s.x + (e.x - s.x) * k, FLOOR_Y + 1.6, s.z + (e.z - s.z) * k);
      root.rotation.set((rng() - 0.5) * 0.6, 0, (rng() - 0.5) * 0.6);
    }
  }
  g.userData.walls = walls;
  return g;
}

/** Surface burrow hole: dirt mound ring with a dark opening and roots. */
function makeHole(m: ReturnType<typeof makeMats>): THREE.Group {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.22, 10, 32), m.mound);
  ring.rotation.x = Math.PI / 2;
  ring.scale.set(1, 1, 0.55);
  ring.position.y = 0.04;
  ring.castShadow = ring.receiveShadow = true;
  g.add(ring);
  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.58, 32), m.hole);
  hole.rotation.x = -Math.PI / 2;
  hole.position.y = 0.03;
  g.add(hole);
  // Inner rim gradient so it reads as depth
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.3, 0.4, 32, 1, true), new THREE.MeshStandardMaterial({ color: 0x2a1c10, roughness: 1, side: THREE.BackSide }));
  rim.position.y = -0.17;
  g.add(rim);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const root = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.02, 5, 10, Math.PI), m.root);
    root.position.set(Math.sin(a) * 0.62, 0.08, Math.cos(a) * 0.62);
    root.rotation.set(0, a, 0);
    g.add(root);
  }
  // Little sign
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.7, 6), m.root);
  post.position.set(0.85, 0.35, 0.2);
  g.add(post);
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8a6a44'; ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = '#2a1a0c'; ctx.font = '800 22px ui-rounded, system-ui'; ctx.textAlign = 'center';
  ctx.fillText('TUNNELS', 64, 30); ctx.font = '700 14px ui-rounded, system-ui'; ctx.fillText('↓ E to enter ↓', 64, 52);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.25, 0.03), [m.root, m.root, m.root, m.root, new THREE.MeshStandardMaterial({ map: tex }), m.root]);
  board.position.set(0.85, 0.65, 0.2);
  board.rotation.y = -0.4;
  g.add(board);
  return g;
}

export type { Terrain };
