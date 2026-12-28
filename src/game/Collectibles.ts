import * as THREE from 'three';
import type { NetworkManager } from '../net/NetworkManager';
import type { CollectibleInfo, CollectibleKind } from '../net/protocol';
import { Listeners } from '../net/Transport';
import type { World } from '../world/World';
import { CONFIG } from './config';
import { makeItemMesh } from './Items';

interface Item {
  id: string;
  kind: CollectibleKind;
  mesh: THREE.Object3D;
  glint: THREE.Sprite;
  base: THREE.Vector3;
  phase: number;
  /** Dropped decoys can't be re-collected by the player straight away. */
  noPickupUntil: number;
}

const glintTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.15, 'rgba(255,240,200,0.8)');
  g.addColorStop(1, 'rgba(255,220,150,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillRect(30, 4, 4, 56);
  ctx.fillRect(4, 30, 56, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();

function makeMesh(kind: CollectibleKind): THREE.Object3D {
  const o = makeItemMesh(kind === 'seed' ? 'seed' : 'strawberry');
  if (kind === 'seed') o.rotation.set(0.3, 0, 0.2);
  const g = new THREE.Group();
  g.add(o);
  return g;
}

export interface PickupResult {
  collected: CollectibleKind[];
  /** Touched a seed but cheeks were full. */
  blocked: boolean;
}

/**
 * Seeds (dropped by sunflowers) and wild strawberries, spawned in a ring around
 * the player and despawned when far away. Spawning/removal go through
 * NetworkManager so the host stays authoritative once multiplayer exists.
 */
export class Collectibles {
  private readonly items = new Map<string, Item>();
  private readonly root = new THREE.Group();
  private respawnTimer = 0;
  private counter = 0;
  /** Fires when the host grants one of *our* claims (multiplayer client only). */
  readonly onGrantedToMe = new Listeners<(kind: CollectibleKind) => void>();

  constructor(scene: THREE.Scene, private readonly world: World, private readonly net: NetworkManager) {
    scene.add(this.root);
    net.onItemSpawn.add((items) => items.forEach((i) => this.add(i)));
    net.onItemRemoved.add((id, by) => {
      const item = this.items.get(id);
      if (item && by === net.localId && !net.isHost) this.onGrantedToMe.emit(item.kind);
      this.remove(id);
    });
    net.onWorldSync.add((_seed, items) => {
      [...this.items.keys()].forEach((id) => this.remove(id));
      items.forEach((i) => this.add(i));
    });
    net.onItemClaim.add((id, by) => {
      if (this.items.has(id)) {
        this.remove(id);
        net.confirmItemRemoved(id, by);
      }
    });
  }

  get count(): number {
    return this.items.size;
  }

  snapshot(): CollectibleInfo[] {
    return [...this.items.values()].map((i) => ({ id: i.id, kind: i.kind, p: [i.base.x, i.base.y, i.base.z] }));
  }

  /** Host-only: create new items around `center` and announce them. */
  spawnAround(center: THREE.Vector3, n: number): void {
    if (!this.net.isHost) return;
    const c = CONFIG.collectibles;
    const spawned: CollectibleInfo[] = [];
    for (let i = 0; i < n; i++) {
      const spot = this.world.randomSpawnNear(center, c.spawnMin, c.spawnMax);
      if (!spot) continue;
      const kind: CollectibleKind = !spot.nearSunflower && Math.random() < c.treatChance * 2 ? 'treat' : 'seed';
      const info: CollectibleInfo = { id: `${this.net.localId}:${this.counter++}`, kind, p: [spot.pos.x, spot.pos.y, spot.pos.z] };
      this.add(info);
      spawned.push(info);
    }
    if (spawned.length) this.net.announceSpawn(spawned);
  }

  private add(info: CollectibleInfo): void {
    if (this.items.has(info.id)) return;
    const mesh = makeMesh(info.kind);
    const base = new THREE.Vector3(...info.p);
    mesh.position.copy(base);
    const glint = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glintTex, color: info.kind === 'seed' ? new THREE.Color(6, 5.4, 4.2) : new THREE.Color(7, 3.6, 3.6),
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    glint.scale.setScalar(0.35);
    this.root.add(mesh, glint);
    this.items.set(info.id, { id: info.id, kind: info.kind, mesh, glint, base, phase: Math.random() * Math.PI * 2, noPickupUntil: 0 });
  }

  private remove(id: string): void {
    const item = this.items.get(id);
    if (!item) return;
    item.mesh.removeFromParent();
    item.glint.removeFromParent();
    item.glint.material.dispose();
    this.items.delete(id);
  }

  /** Fixed-step: keep a healthy number of items near the player; drop far ones (host only). */
  simulate(dt: number, center: THREE.Vector3): void {
    if (!this.net.isHost) return;
    const c = CONFIG.collectibles;
    for (const item of [...this.items.values()]) {
      if (Math.hypot(item.base.x - center.x, item.base.z - center.z) > c.despawnDistance) {
        this.remove(item.id);
        this.net.confirmItemRemoved(item.id, '');
      }
    }
    this.respawnTimer += dt;
    if (this.respawnTimer >= c.respawnSec) {
      this.respawnTimer = 0;
      if (this.items.size < c.max) this.spawnAround(center, 2);
    }
  }

  /** Host-only: drop an item at a specific spot (decoy seeds). */
  spawnAt(pos: THREE.Vector3, kind: CollectibleKind, noPickupFor = 0): void {
    if (!this.net.isHost) return;
    const info: CollectibleInfo = { id: `${this.net.localId}:${this.counter++}`, kind, p: [pos.x, pos.y, pos.z] };
    this.add(info);
    this.items.get(info.id)!.noPickupUntil = performance.now() + noPickupFor * 1000;
    this.net.announceSpawn([info]);
  }

  /** Seeds lying on the ground (rats sniff these out). */
  looseSeeds(): { id: string; pos: THREE.Vector3 }[] {
    const out: { id: string; pos: THREE.Vector3 }[] = [];
    for (const i of this.items.values()) if (i.kind === 'seed') out.push({ id: i.id, pos: i.base });
    return out;
  }

  /** A creature (host-simulated) eats an item. */
  claimByCreature(id: string): boolean {
    if (!this.items.has(id) || !this.net.isHost) return false;
    this.remove(id);
    this.net.confirmItemRemoved(id, '');
    return true;
  }

  /** `pouchSpace` = how many more seeds fit in the cheeks. Treats are eaten on the spot. */
  tryPickup(pos: THREE.Vector3, pouchSpace: number): PickupResult {
    const result: PickupResult = { collected: [], blocked: false };
    const r = CONFIG.collectibles.pickupRadius;
    for (const item of [...this.items.values()]) {
      const dx = item.base.x - pos.x;
      const dz = item.base.z - pos.z;
      if (dx * dx + dz * dz > r * r || Math.abs(item.base.y - pos.y) > 0.5) continue;
      if (item.noPickupUntil > performance.now()) continue;
      if (item.kind === 'seed' && pouchSpace <= 0) {
        result.blocked = true;
        continue;
      }
      if (this.net.claimItem(item.id)) {
        this.remove(item.id);
        result.collected.push(item.kind);
        if (item.kind === 'seed') pouchSpace--;
      }
    }
    return result;
  }

  /** Per-frame cosmetics: gentle bob, spin, and a twinkling glint above the grass. */
  animate(elapsed: number, night: number): void {
    for (const item of this.items.values()) {
      item.mesh.position.y = item.base.y + 0.1 + Math.sin(elapsed * 2.2 + item.phase) * 0.02;
      item.mesh.rotation.y = elapsed * 1.2 + item.phase;
      const tw = 0.55 + 0.45 * Math.sin(elapsed * 3.1 + item.phase * 3);
      item.glint.position.set(item.base.x, item.base.y + 0.55 + Math.sin(elapsed * 1.7 + item.phase) * 0.06, item.base.z);
      item.glint.scale.setScalar((0.28 + tw * 0.18) * (1 + night * 0.4));
      item.glint.material.rotation = elapsed * 0.6 + item.phase;
      item.glint.material.opacity = 0.55 + tw * 0.45;
    }
  }
}
