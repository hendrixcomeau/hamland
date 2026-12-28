import * as THREE from 'three';
import { cyl, type Collider } from '../game/Physics';
import { hashCell, mulberry32, type Rng } from '../util/noise';
import { grassBladeGeometry, grassMaterial, terrainMaterial } from './materials';
import { clockHeadGeometry, clockMaterial } from '../game/Items';
import { plankTexture } from '../combat/WeaponPickups';
import {
  acornGeometry, cloverGeometry, daisyGeometry, dandelionGeometry, decorMaterial, fallenLeafGeometry, makeDandelionClock,
  makeGlowcapCluster, makeMushroom, makeRock, makeSunflower, makeTree, makeTreePlatforms, mossGeometry, pebbleGeometry, puffballGeometry,
  puffballMaterial, twigGeometry, type MushroomKind,
} from './Props';

export type InteractKind = 'mushroom' | 'glowcap' | 'dandelion' | 'puffball';

/** Something in the world the hamster can use. IDs are deterministic per chunk. */
export interface Interactable {
  id: string;
  kind: InteractKind;
  pos: THREE.Vector3;
  radius: number;
  object: THREE.Object3D;
  mushroom?: MushroomKind;
  /** Height of the top (puffballs) — used for bounce detection. */
  top?: number;
  /** Seconds until usable again (nibbled mushrooms regrow). */
  cooldown: number;
  /** Colliders owned by this object (disabled while it's destroyed). */
  colliders?: Collider[];
  /** Damage taken from projectiles. */
  damage?: number;
}

/** A sunflower head you can shoot to shake seeds loose. */
export interface SunflowerHead {
  id: string;
  pos: THREE.Vector3;
  head: THREE.Object3D;
  cooldown: number;
}
import { CELL, CHUNK_RES, CHUNK_SIZE, type Terrain } from './Terrain';

interface Chunk {
  cx: number;
  cz: number;
  group: THREE.Group;
  /** Small clutter (clover, flowers, pebbles, leaves): only drawn near the player. */
  detail: THREE.Group;
  /** Mid-size features (mushrooms, puffballs, small rocks): drawn out to mid range. */
  mid: THREE.Group;
  /** Giant-tree decks: trunk centre, trunk & deck radii, deck top (world space). */
  decks: TreeDeck[];
  colliders: Collider[];
  blockers: THREE.Object3D[];
  sunflowers: THREE.Vector3[];
  heads: SunflowerHead[];
  interactables: Interactable[];
  ownedGeometries: THREE.BufferGeometry[];
}

export interface TreeDeck { x: number; z: number; trunkR: number; deckR: number; top: number }

const key = (cx: number, cz: number) => `${cx},${cz}`;

/** LOD ranges (world units from the focus to the chunk's nearest edge). */
const DETAIL_DIST = 40;
const MID_DIST = 90;

/**
 * Streams the infinite world in 32×32 chunks around the player.
 * Everything in a chunk is generated from hash(seed, cx, cz), so all peers see the same world.
 */
export class ChunkManager {
  readonly root = new THREE.Group();
  private readonly chunks = new Map<string, Chunk>();
  private readonly grass = new Map<string, THREE.InstancedMesh>();
  private readonly pending = new Set<string>();
  viewRadius = 5;
  grassRadius = 1;
  grassDensity = 1;
  /** Circles where random features must not spawn (e.g. the home clearing). */
  readonly exclusions: { x: number; z: number; r: number }[] = [];
  /** Lets the world skip things already used up (e.g. picked dandelion clocks). */
  isConsumed: (id: string) => boolean = () => false;
  private interactCounter = 0;

  constructor(scene: THREE.Scene, private readonly terrain: Terrain, private readonly seed: number) {
    scene.add(this.root);
  }

  chunkCoord(v: number): number {
    return Math.floor(v / CHUNK_SIZE);
  }

  /** Build the chunks around `focus` synchronously (used at spawn so the player has ground). */
  primeAround(focus: THREE.Vector3, radius = 1): void {
    const pcx = this.chunkCoord(focus.x), pcz = this.chunkCoord(focus.z);
    for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) this.build(pcx + dx, pcz + dz);
    this.updateGrass(pcx, pcz);
  }

  /** Stream chunks in/out. Spends at most `budgetMs` building per call. */
  update(focus: THREE.Vector3, budgetMs = 6): void {
    const pcx = this.chunkCoord(focus.x), pcz = this.chunkCoord(focus.z);
    const R = this.viewRadius;
    const wanted: { k: string; cx: number; cz: number; d: number }[] = [];
    for (let dz = -R; dz <= R; dz++)
      for (let dx = -R; dx <= R; dx++) {
        const d = Math.hypot(dx, dz);
        if (d > R + 0.5) continue;
        const k = key(pcx + dx, pcz + dz);
        if (!this.chunks.has(k)) wanted.push({ k, cx: pcx + dx, cz: pcz + dz, d });
      }
    wanted.sort((a, b) => a.d - b.d);
    const start = performance.now();
    for (const w of wanted) {
      if (performance.now() - start > budgetMs) break;
      this.build(w.cx, w.cz);
    }
    for (const [k, c] of this.chunks) {
      if (Math.hypot(c.cx - pcx, c.cz - pcz) > R + 1.5) { this.dispose(k, c); continue; }
      // Distance from the focus to the nearest point of this chunk
      const x0 = c.cx * CHUNK_SIZE, z0 = c.cz * CHUNK_SIZE;
      const dx = Math.max(x0 - focus.x, 0, focus.x - (x0 + CHUNK_SIZE));
      const dz = Math.max(z0 - focus.z, 0, focus.z - (z0 + CHUNK_SIZE));
      const d = Math.hypot(dx, dz);
      c.detail.visible = d < DETAIL_DIST;
      c.mid.visible = d < MID_DIST;
    }
    this.updateGrass(pcx, pcz);
  }

  private updateGrass(pcx: number, pcz: number): void {
    const R = this.grassRadius;
    for (let dz = -R; dz <= R; dz++)
      for (let dx = -R; dx <= R; dx++) {
        const k = key(pcx + dx, pcz + dz);
        if (!this.grass.has(k)) {
          const mesh = this.buildGrass(pcx + dx, pcz + dz);
          this.grass.set(k, mesh);
          this.root.add(mesh);
        }
      }
    for (const [k, mesh] of this.grass) {
      const [cx, cz] = k.split(',').map(Number);
      if (Math.abs(cx - pcx) > R + 1 || Math.abs(cz - pcz) > R + 1) {
        mesh.removeFromParent();
        mesh.dispose();
        this.grass.delete(k);
      }
    }
  }

  setGrassDensity(d: number): void {
    this.grassDensity = d;
    for (const mesh of this.grass.values()) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    this.grass.clear();
  }

  collidersNear(x: number, z: number, out: Collider[]): Collider[] {
    const cx = this.chunkCoord(x), cz = this.chunkCoord(z);
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const c = this.chunks.get(key(cx + dx, cz + dz));
        if (c) for (const col of c.colliders) out.push(col);
      }
    return out;
  }

  blockersNear(x: number, z: number, out: THREE.Object3D[]): THREE.Object3D[] {
    const cx = this.chunkCoord(x), cz = this.chunkCoord(z);
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const c = this.chunks.get(key(cx + dx, cz + dz));
        if (c) for (const b of c.blockers) out.push(b);
      }
    return out;
  }

  sunflowersNear(x: number, z: number, radius: number): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    const r = Math.ceil(radius / CHUNK_SIZE);
    const cx = this.chunkCoord(x), cz = this.chunkCoord(z);
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        const c = this.chunks.get(key(cx + dx, cz + dz));
        if (c) for (const s of c.sunflowers) if (Math.hypot(s.x - x, s.z - z) < radius) out.push(s);
      }
    return out;
  }

  interactablesNear(x: number, z: number, out: Interactable[]): Interactable[] {
    const cx = this.chunkCoord(x), cz = this.chunkCoord(z);
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const c = this.chunks.get(key(cx + dx, cz + dz));
        if (c) for (const it of c.interactables) out.push(it);
      }
    return out;
  }

  sunflowerHeadsNear(x: number, z: number, out: SunflowerHead[]): SunflowerHead[] {
    const cx = this.chunkCoord(x), cz = this.chunkCoord(z);
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const c = this.chunks.get(key(cx + dx, cz + dz));
        if (c) for (const h of c.heads) out.push(h);
      }
    return out;
  }

  /** Treetop decks in loaded chunks within `radius` of (x, z). */
  decksNear(x: number, z: number, radius: number): TreeDeck[] {
    const out: TreeDeck[] = [];
    for (const c of this.chunks.values()) for (const d of c.decks) if (Math.hypot(d.x - x, d.z - z) < radius) out.push(d);
    return out;
  }

  isLoaded(x: number, z: number): boolean {
    return this.chunks.has(key(this.chunkCoord(x), this.chunkCoord(z)));
  }

  // -------------------------------------------------------------------------

  private dispose(k: string, c: Chunk): void {
    c.group.removeFromParent();
    c.ownedGeometries.forEach((g) => g.dispose());
    c.group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
    this.chunks.delete(k);
  }

  private excluded(x: number, z: number, pad: number): boolean {
    return this.exclusions.some((e) => Math.hypot(x - e.x, z - e.z) < e.r + pad);
  }

  private build(cx: number, cz: number): void {
    const k = key(cx, cz);
    if (this.chunks.has(k) || this.pending.has(k)) return;
    const t = this.terrain;
    const x0 = cx * CHUNK_SIZE, z0 = cz * CHUNK_SIZE;
    const chunk: Chunk = { cx, cz, group: new THREE.Group(), detail: new THREE.Group(), mid: new THREE.Group(), decks: [], colliders: [], blockers: [], sunflowers: [], heads: [], interactables: [], ownedGeometries: [] };
    chunk.group.add(chunk.detail, chunk.mid);
    this.interactCounter = 0;

    // --- Terrain mesh ---
    const n = CHUNK_RES + 1;
    const positions = new Float32Array(n * n * 3);
    const normals = new Float32Array(n * n * 3);
    const splats = new Float32Array(n * n * 3);
    const occl = new Float32Array(n * n);
    const nrm = { x: 0, y: 1, z: 0 };
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const wx = x0 + i * CELL, wz = z0 + j * CELL;
        const h = t.rawHeight(wx, wz);
        const v = j * n + i;
        positions[v * 3] = i * CELL; positions[v * 3 + 1] = h; positions[v * 3 + 2] = j * CELL;
        t.normalAt(wx, wz, nrm);
        normals[v * 3] = nrm.x; normals[v * 3 + 1] = nrm.y; normals[v * 3 + 2] = nrm.z;
        const s = t.splat(wx, wz, h);
        splats[v * 3] = s[0]; splats[v * 3 + 1] = s[1]; splats[v * 3 + 2] = s[2];
        occl[v] = Math.min(1, t.meadow(wx, wz) * 1.2);
      }
    const indices: number[] = [];
    for (let j = 0; j < CHUNK_RES; j++)
      for (let i = 0; i < CHUNK_RES; i++) {
        const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
        // Diagonal a→d matches Terrain.heightAt
        indices.push(a, d, b, a, c, d);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('splat', new THREE.BufferAttribute(splats, 3));
    geo.setAttribute('occl', new THREE.BufferAttribute(occl, 1));
    geo.setIndex(indices);
    geo.computeBoundingSphere();
    chunk.ownedGeometries.push(geo);
    const ground = new THREE.Mesh(geo, terrainMaterial());
    ground.position.set(x0, 0, z0);
    ground.receiveShadow = true;
    chunk.group.add(ground);

    // --- Features ---
    const rng = mulberry32(hashCell(cx, cz, this.seed));
    const dry = (x: number, z: number, margin = 0.3) => t.heightAt(x, z) > t.waterLevel + margin;
    const rand = (pad: number) => new THREE.Vector2(x0 + pad + rng() * (CHUNK_SIZE - pad * 2), z0 + pad + rng() * (CHUNK_SIZE - pad * 2));

    // Giant tree
    if (rng() < 0.2) {
      const p = rand(5);
      if (dry(p.x, p.y, 0.8) && !this.excluded(p.x, p.y, 14)) {
        const r = 1.1 + rng() * 1.1;
        const gy = t.heightAt(p.x, p.y);
        const tree = makeTree(rng, r, (dx, dz) => t.heightAt(p.x + dx, p.y + dz) - gy);
        tree.group.position.set(p.x, gy, p.y);
        chunk.group.add(tree.group);
        chunk.colliders.push(cyl(p.x, p.y, r * 1.25, gy - 2, gy + 70, undefined, 'wood'));
        for (const [rx, rz, rr, top] of tree.roots) chunk.colliders.push(cyl(p.x + rx, p.y + rz, rr, gy - 1, gy + top, undefined, 'wood'));
        chunk.blockers.push(tree.trunk);
        // Treetop platforms (one-way: pass up through the bottom, land on top)
        const decks = makeTreePlatforms(hashCell(cx, cz, this.seed + 7), r, tree.canopy, plankTexture());
        decks.group.position.set(p.x, gy, p.y);
        chunk.group.add(decks.group);
        for (const pf of decks.platforms) {
          const c = cyl(p.x + pf.x, p.y + pf.z, pf.r, gy + pf.top - 0.4, gy + pf.top, undefined, 'wood');
          c.oneWay = true;
          chunk.colliders.push(c);
        }
        const main = decks.platforms[0];
        chunk.decks.push({ x: p.x, z: p.y, trunkR: r * 1.25, deckR: main.r, top: gy + main.top });
        this.scatterLeaves(chunk, rng, p.x, p.y, 14, 160);
        this.scatterAround(chunk, rng, acornGeometry(), p.x, p.y, 12, 30, 0.8, 1.2);
        if (rng() < 0.7) this.mushroomCluster(chunk, rng, p.x + (rng() - 0.5) * 6, p.y + (rng() - 0.5) * 6);
        for (let g = 0; g < 1 + Math.floor(rng() * 3); g++) {
          const a = rng() * Math.PI * 2, d = r * 1.7 + rng() * 2;
          this.glowcaps(chunk, rng, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d);
        }
      }
    }

    // Rocks (boulders at hamster scale)
    const nRocks = Math.floor(rng() * rng() * 6);
    for (let i = 0; i < nRocks; i++) {
      const p = rand(2);
      if (this.excluded(p.x, p.y, 4)) continue;
      const roll = rng();
      const size = roll < 0.65 ? 0.35 + rng() * 0.6 : roll < 0.93 ? 1 + rng() * 1.2 : 2.4 + rng() * 1.8;
      const rock = makeRock(Math.floor(rng() * 8), size);
      const gy = t.heightAt(p.x, p.y);
      rock.position.set(p.x, gy - size * 0.12, p.y);
      rock.rotation.y = rng() * Math.PI * 2;
      (size < 1 ? chunk.mid : chunk.group).add(rock);
      chunk.colliders.push(cyl(p.x, p.y, size * 0.85, gy - 1, gy + size * 0.55, undefined, 'stone'));
      if (size > 0.9) chunk.blockers.push(rock);
    }

    // Sunflower patch
    if (rng() < 0.17) {
      const c = rand(6);
      if (!this.excluded(c.x, c.y, 8)) {
        const count = 2 + Math.floor(rng() * 4);
        for (let i = 0; i < count; i++) {
          const x = c.x + (rng() - 0.5) * 7, z = c.y + (rng() - 0.5) * 7;
          if (!dry(x, z, 0.5)) continue;
          const sf = makeSunflower(rng);
          const gy = t.heightAt(x, z);
          sf.group.position.set(x, gy, z);
          chunk.group.add(sf.group);
          const sid = this.nextId(cx, cz);
          chunk.colliders.push(cyl(x, z, 0.28, gy - 1, gy + sf.height, undefined, 'plant', sid));
          chunk.sunflowers.push(new THREE.Vector3(x, gy, z));
          sf.group.updateMatrixWorld(true);
          chunk.heads.push({ id: sid, pos: sf.head.getWorldPosition(new THREE.Vector3()), head: sf.head, cooldown: 0 });
        }
      }
    }

    // Mushrooms in the open
    if (rng() < 0.18) {
      const p = rand(3);
      if (!this.excluded(p.x, p.y, 4)) this.mushroomCluster(chunk, rng, p.x, p.y);
    }

    // Puffball patch (bouncy!)
    if (rng() < 0.22) {
      const c = rand(3);
      if (!this.excluded(c.x, c.y, 3)) {
        const count = 1 + Math.floor(rng() * 4);
        for (let i = 0; i < count; i++) {
          const x = c.x + (rng() - 0.5) * 4, z = c.y + (rng() - 0.5) * 4;
          if (!dry(x, z, 0.3)) continue;
          const size = 0.35 + rng() * 0.55;
          const gy = t.heightAt(x, z);
          const mesh = new THREE.Mesh(puffballGeometry(Math.floor(rng() * 3)), puffballMaterial);
          mesh.position.set(x, gy - 0.03, z);
          mesh.scale.setScalar(size);
          mesh.rotation.y = rng() * 6.28;
          mesh.castShadow = mesh.receiveShadow = true;
          chunk.mid.add(mesh);
          const id = this.nextId(cx, cz);
          const top = gy + size * 1.15;
          const col = cyl(x, z, size * 0.85, gy - 1, top, `bouncy:${id}`, 'fungus', id);
          chunk.colliders.push(col);
          chunk.interactables.push({ id, kind: 'puffball', pos: new THREE.Vector3(x, gy, z), radius: size + 0.45, object: mesh, top, cooldown: 0, colliders: [col] });
          if (size > 0.6) chunk.blockers.push(mesh);
        }
      }
    }

    // Glowcaps in damp, shady spots
    if (rng() < 0.12) {
      const p = rand(2);
      if (!this.excluded(p.x, p.y, 3) && t.meadow(p.x, p.y) < 0.5) this.glowcaps(chunk, rng, p.x, p.y);
    }

    // Dandelion clocks in the meadow
    for (let i = 0; i < 6; i++) {
      const p = rand(1);
      const id = this.nextId(cx, cz);
      if (t.meadow(p.x, p.y) < 0.35 || rng() > 0.5 || !dry(p.x, p.y, 0.4) || this.excluded(p.x, p.y, 2)) continue;
      if (this.isConsumed(id)) continue;
      const clock = makeDandelionClock(rng, clockHeadGeometry(), clockMaterial);
      const gy = t.heightAt(p.x, p.y);
      clock.group.position.set(p.x, gy, p.y);
      chunk.detail.add(clock.group);
      chunk.interactables.push({ id, kind: 'dandelion', pos: new THREE.Vector3(p.x, gy, p.y), radius: 0.75, object: clock.group, cooldown: 0 });
    }

    this.scatterDecor(chunk, rng, x0, z0);
    this.root.add(chunk.group);
    this.chunks.set(k, chunk);
  }

  private nextId(cx: number, cz: number): string {
    return `${cx},${cz}:${this.interactCounter++}`;
  }

  private glowcaps(chunk: Chunk, rng: Rng, x: number, z: number): void {
    const t = this.terrain;
    if (t.heightAt(x, z) < t.waterLevel + 0.3) return;
    const g = makeGlowcapCluster(rng, 5 + Math.floor(rng() * 8));
    const gy = t.heightAt(x, z);
    g.position.set(x, gy - 0.02, z);
    chunk.mid.add(g);
    chunk.ownedGeometries.push(...g.children.map((m) => (m as THREE.Mesh).geometry));
    chunk.interactables.push({ id: this.nextId(chunk.cx, chunk.cz), kind: 'glowcap', pos: new THREE.Vector3(x, gy, z), radius: 0.85, object: g, cooldown: 0 });
  }

  private scatterAround(chunk: Chunk, rng: Rng, geo: THREE.BufferGeometry, cx: number, cz: number, radius: number, count: number, s0: number, s1: number): void {
    const t = this.terrain;
    const mesh = new THREE.InstancedMesh(geo, decorMaterial, count);
    const m = new THREE.Matrix4();
    let n = 0;
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * radius;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (t.heightAt(x, z) < t.waterLevel + 0.05) continue;
      m.compose(new THREE.Vector3(x, t.heightAt(x, z), z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng() * 6.28, (rng() - 0.5) * 0.3)),
        new THREE.Vector3(1, 1, 1).multiplyScalar(s0 + rng() * (s1 - s0)));
      mesh.setMatrixAt(n, m);
      mesh.setColorAt(n, new THREE.Color(1, 1, 1).multiplyScalar(0.85 + rng() * 0.3));
      n++;
    }
    mesh.count = n;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    chunk.detail.add(mesh);
  }

  private mushroomCluster(chunk: Chunk, rng: Rng, cx0: number, cz0: number): void {
    const cx = cx0, cz = cz0;
    const t = this.terrain;
    const kinds: MushroomKind[] = ['amanita', 'bolete', 'parasol'];
    const kind = kinds[Math.floor(rng() * kinds.length)];
    const count = 2 + Math.floor(rng() * 5);
    for (let i = 0; i < count; i++) {
      const x = cx + (rng() - 0.5) * 4, z = cz + (rng() - 0.5) * 4;
      if (t.heightAt(x, z) < t.waterLevel + 0.4) continue;
      const scale = 0.3 + rng() * rng() * 1.2;
      const m = makeMushroom(kind, Math.floor(rng() * 3), scale);
      const gy = t.heightAt(x, z);
      m.mesh.position.set(x, gy - 0.05, z);
      m.mesh.rotation.set((rng() - 0.5) * 0.15, rng() * 6.28, (rng() - 0.5) * 0.15);
      (scale > 0.9 ? chunk.group : chunk.mid).add(m.mesh);
      const mid = this.nextId(chunk.cx, chunk.cz);
      const cols = [cyl(x, z, m.stemR, gy - 1, gy + m.capBottom, undefined, 'fungus', mid), cyl(x, z, m.capR * 0.92, gy + m.capBottom, gy + m.capTop * 0.92, undefined, 'fungus', mid)];
      chunk.colliders.push(...cols);
      chunk.interactables.push({ id: mid, kind: 'mushroom', mushroom: kind, pos: new THREE.Vector3(x, gy, z), radius: Math.max(m.stemR + 0.55, 0.65), object: m.mesh, cooldown: 0, colliders: cols, top: gy + m.capTop });
      if (m.capR > 0.5) chunk.blockers.push(m.mesh);
    }
  }

  private scatterLeaves(chunk: Chunk, rng: Rng, cx: number, cz: number, radius: number, count: number): void {
    const t = this.terrain;
    const mesh = new THREE.InstancedMesh(fallenLeafGeometry(), decorMaterial, count);
    const m = new THREE.Matrix4(), c = new THREE.Color();
    let n = 0;
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * radius;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (t.heightAt(x, z) < t.waterLevel) continue;
      m.compose(new THREE.Vector3(x, t.heightAt(x, z) + 0.03, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler((rng() - 0.5) * 0.4, rng() * 6.28, (rng() - 0.5) * 0.4)),
        new THREE.Vector3(1, 1, 1).multiplyScalar(0.5 + rng() * 0.5));
      mesh.setMatrixAt(n, m);
      mesh.setColorAt(n, c.setHSL(0.05 + rng() * 0.07, 0.55 + rng() * 0.3, 0.25 + rng() * 0.2));
      n++;
    }
    mesh.count = n;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    chunk.detail.add(mesh);
  }

  private scatterDecor(chunk: Chunk, rng: Rng, x0: number, z0: number): void {
    const t = this.terrain;
    const place = (geo: THREE.BufferGeometry, max: number, accept: (x: number, z: number) => number, scale: () => THREE.Vector3, color: () => THREE.Color, shadow = false) => {
      const mesh = new THREE.InstancedMesh(geo, decorMaterial, max);
      const m = new THREE.Matrix4();
      let n = 0;
      for (let i = 0; i < max * 3 && n < max; i++) {
        const x = x0 + rng() * CHUNK_SIZE, z = z0 + rng() * CHUNK_SIZE;
        if (rng() > accept(x, z)) continue;
        if (!shadow && t.heightAt(x, z) < t.waterLevel + 0.08) continue; // no flowers floating on ponds
        m.compose(new THREE.Vector3(x, t.heightAt(x, z), z),
          new THREE.Quaternion().setFromEuler(new THREE.Euler((rng() - 0.5) * 0.2, rng() * 6.28, (rng() - 0.5) * 0.2)), scale());
        mesh.setMatrixAt(n, m);
        mesh.setColorAt(n, color());
        n++;
      }
      mesh.count = n;
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      if (n > 0) chunk.detail.add(mesh);
      else mesh.dispose();
    };
    const white = new THREE.Color(1, 1, 1);
    const meadow = (x: number, z: number) => t.meadow(x, z);
    place(daisyGeometry(), 50, (x, z) => meadow(x, z) * 0.6, () => new THREE.Vector3(1, 0.9 + rng() * 1.1, 1).multiplyScalar(0.9 + rng() * 0.4), () => white);
    place(dandelionGeometry(), 30, (x, z) => meadow(x, z) * 0.4, () => new THREE.Vector3(1, 1 + rng() * 1.2, 1).multiplyScalar(0.9 + rng() * 0.4), () => white);
    place(cloverGeometry(), 260, (x, z) => 0.35 + meadow(x, z) * 0.5 - t.dirt(x, z) * 0.6, () => new THREE.Vector3(1, 1, 1).multiplyScalar(0.8 + rng() * 0.8), () => white);
    place(twigGeometry(), 14, (x, z) => 0.25 + t.dirt(x, z) * 0.4, () => new THREE.Vector3(1, 1, 1).multiplyScalar(0.6 + rng() * 1.2),
      () => new THREE.Color(1, 1, 1).multiplyScalar(0.8 + rng() * 0.3), true);
    place(mossGeometry(), 12, (x, z) => (1 - t.meadow(x, z)) * 0.35 * (1 - t.dirt(x, z)) * (t.heightAt(x, z) > t.waterLevel + 0.6 ? 1 : 0),
      () => { const s = 0.07 + rng() * 0.18; return new THREE.Vector3(s, s * 1.4, s); }, () => new THREE.Color(1, 1, 1).multiplyScalar(0.55 + rng() * 0.25), true);
    place(pebbleGeometry(), 70, (x, z) => 0.08 + t.dirt(x, z) * 0.25 + (t.heightAt(x, z) < t.waterLevel + 0.8 ? 0.5 : 0),
      () => { const s = 0.03 + rng() * rng() * 0.14; return new THREE.Vector3(s, s, s * (0.8 + rng() * 0.5)); },
      () => new THREE.Color().setHSL(0.08, 0.06 + rng() * 0.1, 0.16 + rng() * 0.18), true);
  }

  private buildGrass(cx: number, cz: number): THREE.InstancedMesh {
    const t = this.terrain;
    const rng = mulberry32(hashCell(cx, cz, this.seed + 99));
    const x0 = cx * CHUNK_SIZE, z0 = cz * CHUNK_SIZE;
    const clumps = Math.floor(2600 * this.grassDensity);
    const max = clumps * 7;
    const mesh = new THREE.InstancedMesh(grassBladeGeometry(), grassMaterial(), max);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const c = new THREE.Color();
    let n = 0;
    for (let i = 0; i < clumps; i++) {
      const x = x0 + rng() * CHUNK_SIZE, z = z0 + rng() * CHUNK_SIZE;
      const density = t.meadow(x, z);
      if (rng() > density * 1.1 + 0.05) continue;
      if (t.heightAt(x, z) < t.waterLevel + 0.05) continue;
      if (this.excluded(x, z, -6) && rng() < 0.5) continue;
      const tall = 0.35 + density * 1.25;
      const blades = 3 + Math.floor(rng() * 5);
      const hue = 0.26 + (rng() - 0.5) * 0.05;
      const dryness = rng() < 0.08 ? 0.5 : 0;
      for (let b = 0; b < blades && n < max; b++) {
        const bx = x + (rng() - 0.5) * 0.3, bz = z + (rng() - 0.5) * 0.3;
        p.set(bx, t.heightAt(bx, bz) - 0.02, bz);
        e.set((rng() - 0.5) * 0.5, rng() * Math.PI * 2, (rng() - 0.5) * 0.5);
        q.setFromEuler(e);
        const h = tall * (0.55 + rng() * 0.6);
        s.set(0.055 + rng() * 0.04, h, 1);
        m.compose(p, q, s);
        mesh.setMatrixAt(n, m);
        c.setHSL(hue - dryness * 0.12, 0.68 - dryness * 0.25, 0.15 + rng() * 0.09 + dryness * 0.1);
        mesh.setColorAt(n, c);
        n++;
      }
    }
    mesh.count = n;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // vertices move in the shader; bounding sphere would be stale
    return mesh;
  }
}
