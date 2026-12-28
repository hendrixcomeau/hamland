import * as THREE from 'three';
import { audio } from '../audio/Audio';
import type { Combat } from '../combat/Combat';
import { gild, makeFootWeaponMesh } from '../combat/FootWeapons';
import { beamTexture, glowTexture, plankTexture } from '../combat/WeaponPickups';
import { WEAPONS, type FootWeaponId } from '../combat/weapons';
import { makeItemMesh, makeTrinketMesh, seedGeometry, seedMaterial } from '../game/Items';
import { cyl, type Collider } from '../game/Physics';
import type { Particles } from '../game/Particles';
import { brushedMetal } from '../render/surfaceTextures';
import { hashCell, mulberry32 } from '../util/noise';
import type { World } from '../world/World';
import { GEMS, LootPity, POWERUPS, RARITY, rollContents, rollDrop, rollGeode, rollShadow, type CaveItemId, type LootContext, type LootItem, type Rarity } from './LootTable';

/**
 * Everything loot in the world:
 *  - Loot boxes (tiered chests): hold E to open → shake/charge ceremony → lid
 *    bursts open, items fly out as drops.
 *  - Supply crates: breakable (shoot / ram / blast) → splinters + a small drop,
 *    occasionally a loot box.
 *  - Fizz cans: explosive props. Damage punctures them: they spray, spin and hop,
 *    then explode (chain reactions!). A direct hit while fizzing sets them off.
 *  - Drops: floating pickups with rarity glow that magnet to the player.
 */

type ChestState = 'idle' | 'ceremony' | 'open';

interface Chest {
  id: string;
  rarity: Rarity;
  pos: THREE.Vector3;
  yaw: number;
  group: THREE.Group;
  lid: THREE.Group;
  seam: THREE.Mesh;
  beam: THREE.Mesh;
  glow: THREE.Mesh;
  light: THREE.PointLight;
  state: ChestState;
  hold: number;
  t: number;
  /** Items still to fly out of an opened box. */
  pending: LootItem[];
  spawnT: number;
  /** Rising out of the ground after being dug up. */
  rising: boolean;
  collider: Collider;
  persistent: boolean;
  /** Crystal geode (underground): unique cave loot. */
  geode: boolean;
  /** The Dark Rat's Shadow Chest. */
  dark?: boolean;
}

interface Breakable {
  id: string;
  kind: 'crate' | 'fizz';
  pos: THREE.Vector3;
  group: THREE.Group;
  hp: number;
  maxHp: number;
  collider: Collider;
  /** Fizz cans: seconds until boom once punctured (-1 = intact). */
  fuse: number;
  jet: THREE.Vector3;
  spin: number;
  vy: number;
  hop: number;
  respawn: number;
  homeSpot: boolean;
  shake: number;
  broken: boolean;
}

export interface Drop {
  item: LootItem;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  group: THREE.Group;
  landed: boolean;
  age: number;
  magnet: boolean;
  phase: number;
  restY?: number;
}

export interface LootHooks {
  context(): LootContext;
  /** Apply an item to the player; returns false if it couldn't be used (e.g. full health) — it stays on the ground. */
  collect(item: LootItem): boolean;
  banner(rarity: Rarity, title: string): void;
  toast(text: string): void;
}

const CELL = 32;
const NEAR = 75;
const FAR = 105;

export class LootSystem {
  readonly chests = new Map<string, Chest>();
  readonly breakables = new Map<string, Breakable>();
  readonly drops: Drop[] = [];
  readonly pity = new LootPity();
  private readonly gone = new Set<string>();
  private readonly root = new THREE.Group();
  private time = 0;
  private nextId = 0;
  private readonly crateMat: THREE.MeshStandardMaterial;
  private readonly fizzMats: THREE.Material[];

  constructor(scene: THREE.Scene, private readonly world: World, private readonly combat: Combat, private readonly particles: Particles,
    private readonly seed: number, private readonly hooks: LootHooks) {
    scene.add(this.root);
    this.crateMat = new THREE.MeshStandardMaterial({ map: plankTexture(), roughness: 0.82 });
    this.fizzMats = makeFizzMaterials();

    // Home: one starter box, plus a "demolition yard" by the shooting range that restocks.
    this.spawnChest('starter', new THREE.Vector3(-3.6, 0, 4.4), 'epic', 0.5, true);
    const yard: [number, number, 'crate' | 'fizz'][] = [
      [12.6, 5.2, 'fizz'], [13.3, 6.0, 'fizz'], [12.4, 6.6, 'fizz'], [13.6, 4.4, 'crate'], [14.1, 5.1, 'crate'], [13.9, 7.2, 'crate'],
      [7.0, 10.8, 'crate'], [7.6, 11.2, 'crate'], [8.4, 11.0, 'fizz'],
    ];
    yard.forEach(([x, z, k], i) => this.spawnBreakable(`yard${i}`, k, x, z, true));
  }

  // ---------------------------------------------------------------------------
  // Spawning
  // ---------------------------------------------------------------------------

  private ground(x: number, z: number): number {
    return this.world.groundAt(x, z);
  }

  private spotFree(x: number, z: number, r: number): boolean {
    const t = this.world.terrain;
    if (t.waterDepth(x, z) > 0 || t.heightAt(x, z) < t.waterLevel + 0.05) return false;
    for (const c of this.world.collidersNear(x, z)) {
      if (c.disabled) continue;
      if (c.kind === 'cyl' && Math.hypot(c.x - x, c.z - z) < c.r + r) return false;
      if (c.kind === 'box' && x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r) return false;
    }
    return true;
  }

  spawnChest(id: string, at: THREE.Vector3, rarity: Rarity, yaw = Math.random() * 6.28, persistent = false, keepY = false, geode = false, dark = false): Chest {
    const y = keepY ? at.y : this.ground(at.x, at.z);
    const { group, lid, seam } = dark ? makeShadowChest() : geode ? makeGeode(rarity) : makeChest(rarity, this.crateMat);
    group.position.set(at.x, y, at.z);
    group.rotation.y = yaw;
    const col = dark ? 0x9a3aff : RARITY[rarity].color;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.3, 9, 12, 1, true).translate(0, 4.5, 0), new THREE.MeshBasicMaterial({
      map: beamTexture(), color: new THREE.Color(col).multiplyScalar(rarity === 'common' ? 0.8 : 1.8), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    beam.position.y = 0.2;
    group.add(beam);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(0.75, 32), new THREE.MeshBasicMaterial({
      map: glowTexture(), color: new THREE.Color(col).multiplyScalar(1.6), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.02;
    group.add(glow);
    const light = new THREE.PointLight(col, rarity === 'common' ? 0.6 : 1.5, 3.5, 2);
    light.position.set(0, 0.5, 0.15);
    group.add(light);
    this.root.add(group);
    const collider = cyl(at.x, at.z, 0.3, y - 0.1, y + 0.42, undefined, 'wood', `chest:${id}`);
    this.world.dynamicColliders.push(collider);
    const c: Chest = { id, rarity, pos: new THREE.Vector3(at.x, y, at.z), yaw, group, lid, seam, beam, glow, light, state: 'idle', hold: 0, t: 0, collider, persistent, pending: [], spawnT: 0, rising: false, geode, dark };
    this.chests.set(id, c);
    return c;
  }

  /** A loot box popping out of something (dropped by enemies / crates). */
  dropChest(at: THREE.Vector3, minimum: Rarity = 'common'): void {
    const r = this.pity.roll(Math.random, minimum);
    // Find a free spot nearby
    let x = at.x, z = at.z;
    for (let i = 0; i < 10 && !this.spotFree(x, z, 0.35); i++) {
      x = at.x + (Math.random() - 0.5) * 2;
      z = at.z + (Math.random() - 0.5) * 2;
    }
    const c = this.spawnChest(`d${this.nextId++}`, new THREE.Vector3(x, 0, z), r);
    // Drop-in: fall from above with a thump
    c.group.position.y += 2.5;
    c.t = -0.4;
    this.combat.vfx.burst(c.pos.clone().add(new THREE.Vector3(0, 0.3, 0)), new THREE.Color(RARITY[r].color), 0.8);
    audio.play('chime', { at: c.pos, pitch: 0.8 });
    this.hooks.toast(`📦 ${r === 'epic' ? 'An' : 'A'} ${RARITY[r].label} Loot Box dropped!`);
  }

  private spawnBreakable(id: string, kind: 'crate' | 'fizz', x: number, z: number, homeSpot = false): void {
    const y = this.ground(x, z);
    const group = kind === 'crate' ? makeCrate(this.crateMat) : makeFizzCan(this.fizzMats);
    group.position.set(x, y, z);
    group.rotation.y = (hashCell(Math.round(x * 10), Math.round(z * 10), 7) % 628) / 100;
    this.root.add(group);
    const r = kind === 'crate' ? 0.2 : 0.1;
    const h = kind === 'crate' ? 0.34 : 0.3;
    const collider = cyl(x, z, r, y - 0.1, y + h, undefined, kind === 'crate' ? 'wood' : 'metal', `loot:${id}`);
    this.world.dynamicColliders.push(collider);
    const hp = kind === 'crate' ? 30 : 12;
    this.breakables.set(id, { id, kind, pos: new THREE.Vector3(x, y, z), group, hp, maxHp: hp, collider, fuse: -1, jet: new THREE.Vector3(), spin: 0, vy: 0, hop: 0, respawn: 0, homeSpot, shake: 0, broken: false });
  }

  private removeCollider(c: Collider): void {
    const i = this.world.dynamicColliders.indexOf(c);
    if (i >= 0) this.world.dynamicColliders.splice(i, 1);
  }

  /** Stream world clusters (crates + fizz cans) and the odd loot box around the player. */
  private stream(center: THREE.Vector3): void {
    const r = Math.ceil(NEAR / CELL);
    const ccx = Math.floor(center.x / CELL), ccz = Math.floor(center.z / CELL);
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const cx = ccx + dx, cz = ccz + dz;
      const key = `${cx},${cz}`;
      const bx = (cx + 0.5) * CELL, bz = (cz + 0.5) * CELL;
      if (Math.hypot(bx - center.x, bz - center.z) > NEAR || Math.hypot(bx, bz) < 18) continue;
      if (!this.world.chunks.isLoaded(bx, bz)) continue;
      const rng = mulberry32(hashCell(cx, cz, this.seed ^ 0x100f));
      // Cluster
      if (rng() < 0.55) {
        const ox = (cx + 0.15 + rng() * 0.7) * CELL, oz = (cz + 0.15 + rng() * 0.7) * CELL;
        const n = 2 + Math.floor(rng() * 4);
        for (let i = 0; i < n; i++) {
          const id = `${key}:${i}`;
          const kind = rng() < 0.4 ? 'fizz' : 'crate';
          const x = ox + (rng() - 0.5) * 2.2, z = oz + (rng() - 0.5) * 2.2;
          if (this.gone.has(id) || this.breakables.has(id)) continue;
          if (!this.spotFree(x, z, 0.3)) { this.gone.add(id); continue; }
          this.spawnBreakable(id, kind, x, z);
        }
      }
      // Rare world loot box
      const roll = rng();
      if (roll < 0.16) {
        const id = `w${key}`;
        if (this.gone.has(id) || this.chests.has(id)) continue;
        const x = (cx + 0.2 + rng() * 0.6) * CELL, z = (cz + 0.2 + rng() * 0.6) * CELL;
        if (!this.spotFree(x, z, 0.4)) { this.gone.add(id); continue; }
        const q = rng();
        const rarity: Rarity = q < 0.55 ? 'common' : q < 0.85 ? 'rare' : q < 0.97 ? 'epic' : 'legendary';
        this.spawnChest(id, new THREE.Vector3(x, 0, z), rarity);
      }
      // Buried treasure mound
      if (rng() < 0.22) {
        const id = `x${key}`;
        const x = (cx + 0.2 + rng() * 0.6) * CELL, z = (cz + 0.2 + rng() * 0.6) * CELL;
        if (!this.gone.has(id) && this.spotFree(x, z, 0.5)) this.addTreasure(id, new THREE.Vector3(x, this.ground(x, z), z), 'common');
      }
    }
    // Unload far, untouched things
    for (const [id, b] of this.breakables) {
      if (!b.homeSpot && b.fuse < 0 && Math.hypot(b.pos.x - center.x, b.pos.z - center.z) > FAR) {
        b.group.removeFromParent();
        this.removeCollider(b.collider);
        this.breakables.delete(id);
      }
    }
    for (const [id, c] of this.chests) {
      if (!c.persistent && c.state === 'idle' && id.startsWith('w') && Math.hypot(c.pos.x - center.x, c.pos.z - center.z) > FAR) {
        c.group.removeFromParent();
        this.removeCollider(c.collider);
        this.chests.delete(id);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Damage (from Combat hooks)
  // ---------------------------------------------------------------------------

  /** A projectile hit a collider with a ref. */
  hitRef(ref: string, damage: number, dir: THREE.Vector3, point: THREE.Vector3, remote: boolean): boolean {
    if (ref.startsWith('chest:')) {
      this.particles.emit('spark', point, 4, dir.clone().negate(), 0.5);
      return true;
    }
    if (!ref.startsWith('loot:')) return false;
    const b = this.breakables.get(ref.slice(5));
    if (!b || b.broken) return true;
    this.damage(b, damage, dir, point, remote, false);
    return true;
  }

  onExplosion(at: THREE.Vector3, radius: number, damage: number, remote: boolean): void {
    for (const b of [...this.breakables.values()]) {
      if (b.broken) continue;
      const d = b.pos.distanceTo(at);
      if (d > radius * 1.15) continue;
      const dir = b.pos.clone().sub(at).setY(0.5).normalize();
      this.damage(b, damage * Math.max(0.35, 1 - d / radius), dir, b.pos.clone().add(new THREE.Vector3(0, 0.15, 0)), remote, true);
    }
    // Drops get blown around
    for (const d of this.drops) {
      const dist = d.pos.distanceTo(at);
      if (dist < radius) {
        d.vel.add(d.pos.clone().sub(at).setY(0.8).normalize().multiplyScalar(4 * (1 - dist / radius)));
        d.landed = false;
      }
    }
  }

  /** Battle ball / sprinting hamster bumping into things. */
  ram(at: THREE.Vector3, radius: number, vel: THREE.Vector3): void {
    const sp = Math.hypot(vel.x, vel.z);
    if (sp < 3.5) return;
    for (const b of this.breakables.values()) {
      if (b.broken || Math.hypot(b.pos.x - at.x, b.pos.z - at.z) > radius + 0.3) continue;
      this.damage(b, sp * 8, vel.clone().normalize(), b.pos.clone().add(new THREE.Vector3(0, 0.15, 0)), false, false);
    }
  }

  private damage(b: Breakable, dmg: number, dir: THREE.Vector3, point: THREE.Vector3, remote: boolean, splash: boolean): void {
    b.shake = 1;
    if (b.kind === 'crate') {
      b.hp -= dmg;
      this.particles.emit('chip', point, 4, dir.clone().negate().add(new THREE.Vector3(0, 1, 0)), 0.6);
      if (b.hp <= 0) this.breakCrate(b, dir, remote);
      return;
    }
    // Fizz can
    if (b.fuse >= 0) {
      // Already fizzing: a solid hit sets it off right away
      if (!splash || dmg > 10) b.fuse = Math.min(b.fuse, splash ? 0.12 + Math.random() * 0.15 : 0.02);
      return;
    }
    b.hp -= dmg;
    if (b.hp <= 0 || splash) {
      // Puncture: jet out of the hole, opposite the incoming shot
      b.fuse = splash ? 0.15 + Math.random() * 0.25 : 1.3 + Math.random() * 0.4;
      b.jet.copy(dir).negate().setY(0.2).normalize();
      b.spin = (Math.random() < 0.5 ? -1 : 1) * (8 + Math.random() * 6);
      audio.play('fizz', { at: b.pos });
      if (!remote && !splash) this.hooks.toast('🥫 It\'s gonna blow!');
    } else {
      this.particles.emit('spark', point, 3, dir.clone().negate(), 0.4);
    }
  }

  private breakCrate(b: Breakable, dir: THREE.Vector3, remote: boolean): void {
    b.broken = true;
    const c = b.pos.clone().add(new THREE.Vector3(0, 0.17, 0));
    this.combat.vfx.shatter(c, 'wood', 0.9);
    audio.play('wood-break', { at: c });
    b.group.visible = false;
    b.collider.disabled = true;
    this.removeCollider(b.collider);
    if (b.homeSpot) b.respawn = 25;
    else this.gone.add(b.id);
    if (remote) return;
    // Contents: usually a small drop, sometimes two, rarely a whole loot box
    const ctx = this.hooks.context();
    const roll = Math.random();
    if (roll < 0.07) this.dropChest(b.pos, 'common');
    else {
      const n = roll < 0.35 ? 2 : 1;
      for (let i = 0; i < n; i++) this.spawnDrop(rollDrop(ctx), c, dir);
    }
  }

  private detonate(b: Breakable): void {
    b.broken = true;
    b.fuse = -1;
    const at = b.group.position.clone().add(new THREE.Vector3(0, 0.15, 0));
    b.group.visible = false;
    b.collider.disabled = true;
    this.removeCollider(b.collider);
    if (b.homeSpot) b.respawn = 25;
    else this.gone.add(b.id);
    this.combat.vfx.shatter(at, 'soda', 0.6);
    this.combat.blast(at, WEAPONS.fizz, false);
    if (Math.random() < 0.3) this.spawnDrop(rollDrop(this.hooks.context()), at, new THREE.Vector3(0, 1, 0));
  }

  /** Highest surface under a point: terrain or the top of a collider (platforms, stairs). */
  private supportAt(x: number, z: number, maxY: number): number {
    let y = this.ground(x, z);
    for (const c of this.world.collidersNear(x, z)) {
      if (c.disabled || c.maxY > maxY || c.maxY <= y) continue;
      if (c.kind === 'cyl' ? Math.hypot(c.x - x, c.z - z) < c.r : x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ) y = c.maxY;
    }
    return y;
  }

  // ---------------------------------------------------------------------------
  // Buried treasure (dig with G)
  // ---------------------------------------------------------------------------

  readonly treasures: { id: string; pos: THREE.Vector3; group: THREE.Group; minimum: Rarity }[] = [];

  addTreasure(id: string, pos: THREE.Vector3, minimum: Rarity = 'rare'): void {
    if (this.gone.has(id) || this.treasures.some((t) => t.id === id)) return;
    const g = makeTreasureMound();
    g.position.copy(pos);
    g.rotation.y = Math.random() * 6;
    this.root.add(g);
    this.treasures.push({ id, pos: pos.clone(), group: g, minimum });
  }

  nearestTreasure(p: THREE.Vector3, r = 1.1): { id: string; pos: THREE.Vector3 } | null {
    let best: (typeof this.treasures)[number] | null = null, bd = r;
    for (const t of this.treasures) {
      const d = Math.hypot(t.pos.x - p.x, t.pos.z - p.z);
      if (d < bd && Math.abs(t.pos.y - p.y) < 1) { bd = d; best = t; }
    }
    return best;
  }

  /** Dig it up: the mound bursts and a loot box rises out of the ground. */
  digTreasure(id: string): void {
    const i = this.treasures.findIndex((t) => t.id === id);
    if (i < 0) return;
    const t = this.treasures[i];
    this.treasures.splice(i, 1);
    this.gone.add(id);
    t.group.removeFromParent();
    this.particles.emit('dirt', t.pos, 30, new THREE.Vector3(0, 2.5, 0), 1.2);
    this.particles.emit('sparkle', t.pos.clone().add(new THREE.Vector3(0, 0.3, 0)), 30, new THREE.Vector3(0, 2, 0), 1);
    const r = this.pity.roll(Math.random, t.minimum);
    const c = this.spawnChest(`t${this.nextId++}`, t.pos.clone(), r, Math.random() * 6, false, true);
    c.rising = true;
    c.t = -0.9;
    c.group.position.y = t.pos.y - 0.45;
    this.hooks.banner(r, 'Buried treasure!');
    audio.play('loot', { at: t.pos, pitch: ['common', 'rare', 'epic', 'legendary'].indexOf(r) });
  }

  // ---------------------------------------------------------------------------
  // Drops
  // ---------------------------------------------------------------------------

  spawnDrop(item: LootItem, at: THREE.Vector3, dir?: THREE.Vector3): Drop {
    const group = makeDropMesh(item);
    group.position.copy(at);
    this.root.add(group);
    const a = Math.random() * Math.PI * 2;
    const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    if (dir) out.addScaledVector(dir.clone().setY(0).normalize(), 0.5).normalize();
    const vel = out.multiplyScalar(1.2 + Math.random() * 1.6).setY(3.5 + Math.random() * 1.5);
    const d: Drop = { item, pos: at.clone(), vel, group, landed: false, age: 0, magnet: false, phase: Math.random() * 6 };
    this.drops.push(d);
    return d;
  }

  // ---------------------------------------------------------------------------
  // Opening loot boxes
  // ---------------------------------------------------------------------------

  nearestChest(p: THREE.Vector3, r = 0.95): Chest | null {
    let best: Chest | null = null, bd = r;
    for (const c of this.chests.values()) {
      if (c.state !== 'idle' || c.t < 0) continue;
      const d = Math.hypot(c.pos.x - p.x, c.pos.z - p.z);
      if (d < bd && Math.abs(c.pos.y - p.y) < 0.8) { bd = d; best = c; }
    }
    return best;
  }

  /** Hold-to-open. Returns progress 0..1. */
  channel(c: Chest, dt: number, holding: boolean): number {
    if (holding) {
      if (c.hold === 0) audio.play('loot-charge', { at: c.pos, pitch: 1 + ['common', 'rare', 'epic', 'legendary'].indexOf(c.rarity) * 0.1 });
      c.hold = Math.min(1, c.hold + dt / 0.75);
      if (c.hold >= 1) {
        c.state = 'ceremony';
        c.t = 0;
      }
    } else c.hold = Math.max(0, c.hold - dt * 3);
    return c.hold;
  }

  private burstOpen(c: Chest): void {
    c.state = 'open';
    c.t = 0;
    const col = new THREE.Color(RARITY[c.rarity].color);
    const top = c.pos.clone().add(new THREE.Vector3(0, 0.45, 0));
    this.combat.vfx.burst(top, col, c.rarity === 'legendary' ? 2 : c.rarity === 'epic' ? 1.5 : 1);
    this.particles.emit('sparkle', top, c.rarity === 'common' ? 20 : 50, new THREE.Vector3(0, 2.5, 0), 1.5);
    if (c.rarity === 'legendary' || c.rarity === 'epic') this.particles.emit('pollen', top, 40, new THREE.Vector3(0, 3, 0), 1.8);
    audio.play('loot', { at: c.pos, pitch: ['common', 'rare', 'epic', 'legendary'].indexOf(c.rarity) });
    if (c.dark) {
      audio.play('void-boom', { at: c.pos, vol: 0.7 });
      audio.play('dark-laugh', { at: c.pos, pitch: 1.4, vol: 0.4 });
      this.combat.vfx.burst(top, new THREE.Color(0.6, 0.2, 1.4), 2.2);
      c.pending = rollShadow(this.hooks.context());
      c.spawnT = 0.08;
      this.hooks.banner('legendary', '🌑 Shadow Chest');
      return;
    }
    if (c.geode) {
      audio.play('shatter', { at: c.pos, vol: 0.8 });
      this.particles.emit('chip', top, 24, new THREE.Vector3(0, 2, 0), 1.2);
      c.pending = rollGeode(c.rarity, this.hooks.context());
      c.spawnT = 0.08;
      this.hooks.banner(c.rarity, `${RARITY[c.rarity].label} Crystal Geode`);
      return;
    }
    this.pity.note(c.rarity);
    c.pending = rollContents(c.rarity, this.hooks.context());
    c.spawnT = 0.08;
    this.hooks.banner(c.rarity, `${RARITY[c.rarity].label} Loot Box`);
  }

  // ---------------------------------------------------------------------------
  // Per tick
  // ---------------------------------------------------------------------------

  update(dt: number, player: THREE.Vector3, canCollect: boolean): void {
    this.time += dt;
    this.stream(player);

    // Chests
    for (const [id, c] of this.chests) {
      const g = c.group;
      if (c.t < 0 && c.rising) {
        // Emerging from a dug-up treasure hole
        c.t += dt;
        g.position.y = c.pos.y - 0.45 * Math.max(0, -c.t / 0.9);
        g.rotation.z = Math.sin(this.time * 40) * 0.04;
        if (Math.random() < dt * 30) this.particles.emit('dirt', c.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.05, (Math.random() - 0.5) * 0.4)), 2, new THREE.Vector3(0, 1.5, 0), 0.5);
        if (c.t >= 0) { c.t = 0; c.rising = false; g.position.y = c.pos.y; g.rotation.z = 0; audio.play('chime', { at: c.pos }); }
        continue;
      }
      if (c.t < 0) {
        // Dropping in from above
        c.t += dt;
        g.position.y = Math.max(c.pos.y, g.position.y - dt * 9);
        if (g.position.y <= c.pos.y + 0.001 && c.t > -0.05) {
          c.t = 0;
          this.particles.emit('dirt', c.pos, 12, new THREE.Vector3(0, 1, 0), 1);
          audio.play('thud', { at: c.pos });
        }
        continue;
      }
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 3 + c.pos.x);
      const beamMat = c.beam.material as THREE.MeshBasicMaterial;
      const seamMat = c.seam.material as THREE.MeshBasicMaterial;
      if (c.state === 'idle') {
        beamMat.opacity = 0.55 + pulse * 0.25;
        seamMat.opacity = 0.4 + pulse * 0.4 + c.hold;
        c.light.intensity = (c.rarity === 'common' ? 0.5 : 1.2) * (0.7 + pulse * 0.4) + c.hold * 6;
        // Anticipation while holding E: rattle + lid lifting a crack
        g.rotation.z = Math.sin(this.time * 60) * 0.03 * c.hold;
        c.lid.rotation.x = -c.hold * 0.12 + (Math.random() - 0.5) * c.hold * 0.05;
        if ((c.rarity === 'epic' || c.rarity === 'legendary') && Math.random() < dt * 4) {
          this.particles.emit('sparkle', c.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.4 + Math.random() * 0.3, (Math.random() - 0.5) * 0.5)), 1, undefined, 0.3);
        }
      } else if (c.state === 'ceremony') {
        c.t += dt;
        const k = Math.min(1, c.t / 0.9);
        g.rotation.z = Math.sin(this.time * 70) * 0.05 * k;
        g.position.y = c.pos.y + Math.abs(Math.sin(this.time * 35)) * 0.03 * k;
        c.lid.rotation.x = -0.12 - k * 0.1 + Math.sin(this.time * 50) * 0.05 * k;
        seamMat.opacity = 1;
        c.light.intensity = 2 + k * 14;
        beamMat.opacity = 0.8 + k;
        if (Math.random() < dt * 20) this.particles.emit('sparkle', c.pos.clone().add(new THREE.Vector3(0, 0.35, 0)), 2, new THREE.Vector3(0, 1.5, 0), 0.6);
        if (c.t >= 0.9) {
          g.rotation.z = 0;
          g.position.y = c.pos.y;
          this.burstOpen(c);
        }
      } else {
        c.t += dt;
        // Items pop out one after another
        if (c.pending.length) {
          c.spawnT -= dt;
          if (c.spawnT <= 0) {
            c.spawnT = 0.09;
            const fwd = new THREE.Vector3(Math.sin(c.yaw), 0, Math.cos(c.yaw));
            this.spawnDrop(c.pending.shift()!, c.pos.clone().add(new THREE.Vector3(0, 0.45, 0)), fwd);
            audio.play('click', { at: c.pos, pitch: 1.5 });
          }
        }
        // Lid flies open on a spring, light/beam fade out, box sinks away after a while
        const target = -1.95;
        const k = Math.min(1, c.t / 0.35);
        c.lid.rotation.x = target * (1 - Math.cos(k * Math.PI * 1.5) * Math.exp(-k * 4)) ;
        c.light.intensity = Math.max(0, 14 * (1 - c.t / 0.8));
        beamMat.opacity = Math.max(0, 1.6 * (1 - c.t / 1.5));
        seamMat.opacity = Math.max(0, 1 - c.t);
        (c.glow.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - c.t / 3);
        if (c.t > 25 && !c.persistent) {
          g.position.y -= dt * 0.3;
          if (c.t > 27) {
            g.removeFromParent();
            this.removeCollider(c.collider);
            this.chests.delete(id);
            this.gone.add(id);
          }
        }
        if (c.persistent && c.t > 40) {
          // The starter box restocks so there's always something to open at home
          g.removeFromParent();
          this.removeCollider(c.collider);
          this.chests.delete(id);
          this.spawnChest(id, c.pos, this.pity.roll(), c.yaw, true, true);
        }
      }
    }

    // Breakables
    for (const b of this.breakables.values()) {
      if (b.broken) {
        if (b.respawn > 0) {
          b.respawn -= dt;
          if (b.respawn <= 0) {
            b.broken = false;
            b.hp = b.maxHp;
            b.group.visible = true;
            b.group.position.copy(b.pos);
            b.group.rotation.set(0, b.group.rotation.y, 0);
            b.collider.disabled = false;
            this.world.dynamicColliders.push(b.collider);
            this.combat.vfx.poof(b.pos.clone().add(new THREE.Vector3(0, 0.15, 0)), 0.4);
          }
        }
        continue;
      }
      if (b.shake > 0) {
        b.shake = Math.max(0, b.shake - dt * 6);
        b.group.rotation.x = Math.sin(this.time * 50) * 0.08 * b.shake;
        b.group.rotation.z = Math.cos(this.time * 43) * 0.08 * b.shake;
      }
      if (b.kind === 'fizz' && b.fuse >= 0) {
        b.fuse -= dt;
        // Spray, spin, hop, scoot opposite the jet
        const g = b.group;
        g.rotation.y += b.spin * dt;
        b.vy -= 12 * dt;
        b.hop += b.vy * dt;
        if (b.hop <= 0) { b.hop = 0; b.vy = 1.2 + Math.random() * 1.8; }
        const scoot = b.jet.clone().multiplyScalar(-dt * 1.2);
        g.position.x += scoot.x;
        g.position.z += scoot.z;
        g.position.y = this.ground(g.position.x, g.position.z) + b.hop;
        g.rotation.z = Math.sin(this.time * 30) * 0.25;
        const jetDir = b.jet.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.time * b.spin * 0.3);
        const nozzle = g.position.clone().add(new THREE.Vector3(0, 0.15, 0));
        this.particles.emit('splash', nozzle, 3, jetDir.clone().multiplyScalar(3), 0.25);
        if (Math.random() < 0.5) this.particles.emit('smoke', nozzle, 1, jetDir, 0.2);
        (b.collider as { x: number }).x = g.position.x;
        (b.collider as { z: number }).z = g.position.z;
        if (Math.random() < dt * 8) audio.play('fizz', { at: g.position, vol: 0.6 });
        if (b.fuse <= 0) this.detonate(b);
      }
    }

    // Treasure mounds glint
    for (const t of this.treasures) {
      if (Math.random() < dt * 3) this.particles.emit('sparkle', t.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.12, (Math.random() - 0.5) * 0.5)), 1, new THREE.Vector3(0, 0.6, 0), 0.2);
    }

    // Drops
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.age += dt;
      const toP = player.clone().add(new THREE.Vector3(0, 0.2, 0)).sub(d.pos);
      const dist = toP.length();
      if (canCollect && d.age > 0.6 && dist < 1.8) d.magnet = true;
      if (d.magnet && canCollect) {
        d.vel.lerp(toP.normalize().multiplyScalar(9), 1 - Math.exp(-dt * 10));
        d.pos.addScaledVector(d.vel, dt);
        if (dist < 0.35) {
          if (this.hooks.collect(d.item)) {
            this.particles.emit('sparkle', d.pos, 10, undefined, 0.6);
            d.group.removeFromParent();
            this.drops.splice(i, 1);
            continue;
          }
          // Couldn't use it: drop it back with a little hop and stop magnetting for a bit
          d.magnet = false;
          d.age = -1.5;
          d.vel.set((Math.random() - 0.5) * 2, 2.5, (Math.random() - 0.5) * 2);
          d.landed = false;
        }
      } else if (!d.landed) {
        d.vel.y -= 12 * dt;
        d.pos.addScaledVector(d.vel, dt);
        const g = this.supportAt(d.pos.x, d.pos.z, d.pos.y + 0.3) + 0.18;
        if (d.pos.y < g) {
          d.pos.y = g;
          if (Math.abs(d.vel.y) < 1.5) { d.landed = true; d.vel.set(0, 0, 0); }
          else { d.vel.y *= -0.4; d.vel.x *= 0.6; d.vel.z *= 0.6; audio.play('click', { at: d.pos, vol: 0.4 }); }
        }
      } else {
        d.pos.y = (d.restY ??= this.supportAt(d.pos.x, d.pos.z, d.pos.y + 0.3)) + 0.18 + Math.sin(this.time * 2.5 + d.phase) * 0.04;
      }
      d.group.position.copy(d.pos);
      (d.group.userData.spin as THREE.Object3D).rotation.y = this.time * 1.8 + d.phase;
      // Expire with a blink
      if (d.age > 80) d.group.visible = Math.sin(d.age * 20) > 0;
      if (d.age > 90) { d.group.removeFromParent(); this.drops.splice(i, 1); }
    }
  }

  /** Per frame (cosmetic). */
  animate(camera: THREE.Camera): void {
    for (const c of this.chests.values()) {
      if (c.state !== 'idle') continue;
      const d = camera.position.distanceTo(c.pos);
      (c.beam.material as THREE.MeshBasicMaterial).opacity *= THREE.MathUtils.clamp((d - 2) / 6, 0.15, 1);
    }
  }
}

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------

const TRIM: Record<Rarity, { metal: number; wood: number; gem?: number }> = {
  common: { metal: 0x5d6168, wood: 0xffffff },
  rare: { metal: 0x3f74c9, wood: 0xd8d0c4 },
  epic: { metal: 0x7a3fd0, wood: 0x6a5a6a, gem: 0xd080ff },
  legendary: { metal: 0xf0b030, wood: 0x6a3a22, gem: 0xfff0a0 },
};

function makeChest(rarity: Rarity, crateMat: THREE.MeshStandardMaterial): { group: THREE.Group; lid: THREE.Group; seam: THREE.Mesh } {
  const t = TRIM[rarity];
  const group = new THREE.Group();
  const W = 0.5, H = 0.28, D = 0.34;
  const wood = crateMat.clone();
  wood.color.setHex(t.wood);
  const metal = new THREE.MeshStandardMaterial({ ...brushedMetal(t.metal), metalness: 1, roughness: rarity === 'legendary' ? 0.25 : 0.4 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), wood);
  body.position.y = H / 2;
  body.castShadow = body.receiveShadow = true;
  group.add(body);
  // Corner caps + bands
  for (const sx of [-1, 1]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.035, H + 0.01, D + 0.012), metal);
    band.position.set(sx * (W / 2 - 0.08), H / 2, 0);
    group.add(band);
    for (const sz of [-1, 1]) {
      const corner = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), metal);
      corner.position.set(sx * W / 2, 0.025, sz * D / 2);
      group.add(corner);
    }
  }
  const base = new THREE.Mesh(new THREE.BoxGeometry(W + 0.02, 0.03, D + 0.02), metal);
  base.position.y = 0.015;
  group.add(base);
  // Lid: half-cylinder, hinged at the back edge
  const lid = new THREE.Group();
  lid.position.set(0, H, -D / 2);
  group.add(lid);
  const lidMesh = new THREE.Mesh(new THREE.CylinderGeometry(D / 2, D / 2, W, 24, 1, false, 0, Math.PI), wood);
  lidMesh.rotation.z = Math.PI / 2;
  lidMesh.rotation.y = Math.PI / 2;
  lidMesh.rotation.set(0, 0, Math.PI / 2);
  lidMesh.position.set(0, 0, D / 2);
  lidMesh.castShadow = true;
  lid.add(lidMesh);
  for (const sx of [-1, 1]) {
    const lb = new THREE.Mesh(new THREE.CylinderGeometry(D / 2 + 0.006, D / 2 + 0.006, 0.035, 24, 1, true, 0, Math.PI), metal);
    lb.material = metal;
    lb.rotation.set(0, 0, Math.PI / 2);
    lb.position.set(sx * (W / 2 - 0.08), 0, D / 2);
    lid.add(lb);
  }
  // Lock
  const lock = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.02), metal);
  lock.position.set(0, H - 0.02, D / 2 + 0.012);
  group.add(lock);
  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.01, 10), new THREE.MeshBasicMaterial({ color: 0x050505 }));
  hole.position.set(0, H - 0.03, D / 2 + 0.0225);
  group.add(hole);
  if (t.gem) {
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.022, 0), new THREE.MeshStandardMaterial({ color: t.gem, emissive: t.gem, emissiveIntensity: 2.5, roughness: 0.1, metalness: 0.2 }));
    gem.position.set(0, H + 0.02, D / 2 + 0.03);
    gem.scale.set(1, 1.4, 0.6);
    lid.add(gem);
    gem.position.set(0, D * 0.42, D / 2 + D * 0.32);
  }
  // Light leaking out of the seam
  const seam = new THREE.Mesh(new THREE.BoxGeometry(W - 0.02, 0.012, D - 0.02), new THREE.MeshBasicMaterial({
    color: new THREE.Color(RARITY[rarity].color).multiplyScalar(3), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  seam.position.y = H + 0.002;
  group.add(seam);
  group.traverse((o) => { if ((o as THREE.Mesh).isMesh && o !== seam) (o as THREE.Mesh).castShadow = true; });
  return { group, lid, seam };
}

/** The Dark Rat's chest: black glass banded in dark iron, violet runes, a glowing eye clasp. */
function makeShadowChest(): { group: THREE.Group; lid: THREE.Group; seam: THREE.Mesh } {
  const group = new THREE.Group();
  const W = 0.56, H = 0.3, D = 0.38;
  const glass = new THREE.MeshStandardMaterial({ color: 0x0e0814, roughness: 0.22, metalness: 0.5 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x2a2234, roughness: 0.45, metalness: 1 });
  const rune = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.5, 3.4) });
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), glass);
  body.position.y = H / 2;
  group.add(body);
  for (const sx of [-1, 1]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.04, H + 0.012, D + 0.014), iron);
    band.position.set(sx * (W / 2 - 0.09), H / 2, 0);
    group.add(band);
    // Spiked corners
    for (const sz of [-1, 1]) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.09, 6), iron);
      spike.position.set(sx * W / 2, H + 0.02, sz * D / 2);
      group.add(spike);
    }
  }
  // Rune strokes on the front
  for (let i = 0; i < 5; i++) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.05 + (i % 2) * 0.03, 0.002), rune);
    r.position.set(-0.12 + i * 0.06, H * 0.45, D / 2 + 0.002);
    r.rotation.z = (i - 2) * 0.35;
    group.add(r);
  }
  const lid = new THREE.Group();
  lid.position.set(0, H, -D / 2);
  group.add(lid);
  const lidMesh = new THREE.Mesh(new THREE.CylinderGeometry(D / 2, D / 2, W, 6, 1, false, 0, Math.PI), glass);
  lidMesh.rotation.set(0, 0, Math.PI / 2);
  lidMesh.position.set(0, 0, D / 2);
  lid.add(lidMesh);
  // The eye clasp
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 10), new THREE.MeshStandardMaterial({ color: 0x2a0a40, emissive: 0xb040ff, emissiveIntensity: 3, roughness: 0.1 }));
  eye.scale.set(1.4, 0.8, 0.6);
  eye.position.set(0, D * 0.42, D / 2 + D * 0.32);
  lid.add(eye);
  const seam = new THREE.Mesh(new THREE.BoxGeometry(W - 0.02, 0.014, D - 0.02), new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.2, 0.6, 4), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  seam.position.y = H + 0.002;
  group.add(seam);
  group.traverse((o) => { if ((o as THREE.Mesh).isMesh && o !== seam) (o as THREE.Mesh).castShadow = true; });
  return { group, lid, seam };
}

const GEODE_GLOW: Record<Rarity, number> = { common: 0x9ad8ff, rare: 0x40d8ff, epic: 0xc060ff, legendary: 0xffc040 };

/** A crystal geode: a rough rock egg with a glowing crack; the top half hinges open on a crystal-lined hollow. */
function makeGeode(rarity: Rarity): { group: THREE.Group; lid: THREE.Group; seam: THREE.Mesh } {
  const group = new THREE.Group();
  const R = 0.3, Y = 0.26;
  const col = new THREE.Color(GEODE_GLOW[rarity]);
  const rock = new THREE.MeshStandardMaterial({ color: rarity === 'legendary' ? 0x6a5a48 : 0x5a5650, roughness: 0.95, flatShading: true });
  const crystal = new THREE.MeshStandardMaterial({ color: col.clone().multiplyScalar(0.6), emissive: col, emissiveIntensity: 2, roughness: 0.35, metalness: 0.1 });
  const rough = (g: THREE.BufferGeometry) => {
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const k = 1 + Math.sin(x * 31 + z * 17) * 0.06 + Math.sin(y * 23 + x * 11) * 0.05;
      p.setXYZ(i, x * k, y * k, z * k);
    }
    g.computeVertexNormals();
    return g;
  };
  const bottom = new THREE.Mesh(rough(new THREE.SphereGeometry(R, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2)), rock);
  bottom.scale.y = 0.85;
  bottom.position.y = Y;
  group.add(bottom);
  // Crystal-lined hollow (seen once it's open)
  const lining = new THREE.Mesh(new THREE.SphereGeometry(R * 0.82, 14, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), crystal);
  lining.material = crystal.clone();
  (lining.material as THREE.MeshStandardMaterial).side = THREE.BackSide;
  lining.scale.y = 0.8;
  lining.position.y = Y + 0.005;
  group.add(lining);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.12, 5), crystal);
    sp.position.set(Math.cos(a) * R * 0.55, Y - 0.06, Math.sin(a) * R * 0.55);
    sp.lookAt(0, Y - 0.2, 0);
    sp.rotateX(-Math.PI / 2);
    group.add(sp);
  }
  // Crystals poking out of the shell
  for (let i = 0; i < 5; i++) {
    const a = i * 1.7;
    const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.14, 6), crystal);
    sp.position.set(Math.cos(a) * R * 0.95, Y - 0.08 - (i % 2) * 0.05, Math.sin(a) * R * 0.95);
    sp.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
    group.add(sp);
  }
  const lid = new THREE.Group();
  lid.position.set(0, Y, -R);
  group.add(lid);
  const top = new THREE.Mesh(rough(new THREE.SphereGeometry(R, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2)), rock);
  top.scale.y = 0.85;
  top.position.set(0, 0, R);
  lid.add(top);
  const topLining = new THREE.Mesh(new THREE.CircleGeometry(R * 0.82, 18), crystal);
  topLining.rotation.x = Math.PI / 2;
  topLining.position.set(0, -0.002, R);
  lid.add(topLining);
  // The glowing crack around the middle
  const seam = new THREE.Mesh(new THREE.TorusGeometry(R * 1.0, 0.014, 6, 36), new THREE.MeshBasicMaterial({
    color: col.clone().multiplyScalar(3), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  seam.rotation.x = Math.PI / 2;
  seam.position.y = Y;
  group.add(seam);
  group.traverse((o) => { if ((o as THREE.Mesh).isMesh && o !== seam) (o as THREE.Mesh).castShadow = true; });
  return { group, lid, seam };
}

/** Little models for underground gear drops. */
function makeCaveItemMesh(id: CaveItemId): THREE.Object3D {
  const g = new THREE.Group();
  const glow = (c: number, k = 2.2) => new THREE.MeshStandardMaterial({ color: new THREE.Color(c).multiplyScalar(0.6), emissive: c, emissiveIntensity: k, roughness: 0.25 });
  switch (id) {
    case 'glowsticks':
      [0x60ff80, 0xff60d0, 0x60d0ff].forEach((c, i) => {
        const st = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.12, 4, 8), glow(c, 3));
        st.position.x = (i - 1) * 0.035;
        st.rotation.z = (i - 1) * 0.25;
        g.add(st);
      });
      break;
    case 'tonic': {
      const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.1, 12), new THREE.MeshPhysicalMaterial({ color: 0x40ffc0, emissive: 0x20c090, emissiveIntensity: 1.5, transparent: true, opacity: 0.85, roughness: 0.05 }));
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.04, 8), bottle.material);
      neck.position.y = 0.07;
      const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.02, 8), new THREE.MeshStandardMaterial({ color: 0x9a7040 }));
      cork.position.y = 0.1;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), glow(0xff50d0));
      cap.position.y = 0.11;
      g.add(bottle, neck, cork, cap);
      break;
    }
    case 'headlamp': {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 20), new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.8 }));
      band.rotation.x = Math.PI / 2;
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.04, 12), new THREE.MeshStandardMaterial({ color: 0xffc020, metalness: 0.6, roughness: 0.3 }));
      lamp.rotation.x = Math.PI / 2;
      lamp.position.z = 0.07;
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.022, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.6, 2.8) }));
      lens.position.z = 0.091;
      g.add(band, lamp, lens);
      break;
    }
    case 'claws':
      for (let i = 0; i < 3; i++) {
        const c = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.1, 6), new THREE.MeshStandardMaterial({ color: 0xe0d8c0, metalness: 0.4, roughness: 0.3 }));
        c.position.x = (i - 1) * 0.03;
        c.rotation.x = 0.5;
        g.add(c);
      }
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), new THREE.MeshStandardMaterial({ color: 0x8a6a50 })).translateY(-0.05));
      break;
    case 'echo': {
      const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), glow(0xb060ff, 2.6));
      cr.scale.set(0.8, 1.4, 0.8);
      g.add(cr);
      for (const r of [0.08, 0.11]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.004, 6, 32), glow(0xd0a0ff, 2));
        ring.rotation.x = Math.PI / 2;
        g.add(ring);
      }
      break;
    }
    case 'springs': {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 60; i++) { const a = i * 0.5; pts.push(new THREE.Vector3(Math.cos(a) * 0.04, i * 0.0025 - 0.07, Math.sin(a) * 0.04)); }
      g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.007, 5, false), glow(0x80ff60, 1.8)));
      break;
    }
    case 'heart': {
      const m = glow(0xff60a0, 2.6);
      const a = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 10), m); a.position.set(-0.028, 0.02, 0);
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 10), m); b.position.set(0.028, 0.02, 0);
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.058, 0.08, 16), m); c.rotation.z = Math.PI; c.position.y = -0.03;
      g.add(a, b, c);
      break;
    }
  }
  g.scale.setScalar(1.5);
  return g;
}

function makeCrate(mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const S = 0.32;
  const box = new THREE.Mesh(new THREE.BoxGeometry(S, S, S), mat);
  box.position.y = S / 2;
  box.castShadow = box.receiveShadow = true;
  g.add(box);
  const dark = new THREE.MeshStandardMaterial({ color: 0x4a3220, roughness: 0.85 });
  // X-brace on two faces + edge frame
  for (const side of [0, 1]) {
    for (const a of [-1, 1]) {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.03, S * 1.3, 0.012), dark);
      brace.rotation.z = a * Math.PI / 4;
      if (side === 0) brace.position.set(0, S / 2, S / 2 + 0.006);
      else { brace.rotation.set(0, Math.PI / 2, a * Math.PI / 4); brace.position.set(S / 2 + 0.006, S / 2, 0); }
      g.add(brace);
    }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.035, S + 0.01, 0.035), dark);
    post.position.set(sx * S / 2, S / 2, sz * S / 2);
    g.add(post);
  }
  // Stencil
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(30,20,10,0.75)';
  ctx.font = '800 26px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('SUPPLY', 64, 30);
  ctx.font = '700 14px ui-monospace, monospace';
  ctx.fillText('▲ THIS SIDE UP ▲', 64, 52);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Mesh(new THREE.PlaneGeometry(S * 0.8, S * 0.4), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.9 }));
  label.position.set(-S / 2 - 0.002, S / 2, 0);
  label.rotation.y = -Math.PI / 2;
  g.add(label);
  return g;
}

function makeFizzMaterials(): THREE.Material[] {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#b0141e'); grad.addColorStop(0.5, '#e02830'); grad.addColorStop(1, '#a0101a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#fff4e0';
  ctx.beginPath();
  ctx.moveTo(0, 80); ctx.bezierCurveTo(80, 50, 160, 110, 256, 70); ctx.lineTo(256, 84); ctx.bezierCurveTo(160, 124, 80, 64, 0, 94);
  ctx.fill();
  ctx.font = 'italic 900 44px Georgia, serif';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.fillText('FIZZ!', 128, 58);
  ctx.fillText('FIZZ!', 0, 58);
  ctx.fillText('FIZZ!', 256, 58);
  ctx.font = '700 12px system-ui';
  ctx.fillStyle = '#ffd0d0';
  ctx.fillText('⚠ HIGHLY CARBONATED · DO NOT SHAKE', 128, 118);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return [
    new THREE.MeshPhysicalMaterial({ map: tex, metalness: 0.5, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.1 }),
    new THREE.MeshStandardMaterial({ ...brushedMetal(0xc8ccd2), metalness: 1 }),
  ];
}

function makeFizzCan(mats: THREE.Material[]): THREE.Group {
  const g = new THREE.Group();
  const R = 0.075, H = 0.24;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H * 0.82, 28, 1, true), mats[0]);
  body.position.y = H / 2;
  g.add(body);
  // Necked top/bottom in bare aluminium
  const prof = [[R * 0.8, 0], [R, 0.02], [R, H * 0.09]].map(([x, y]) => new THREE.Vector2(x, y));
  const bottom = new THREE.Mesh(new THREE.LatheGeometry(prof, 28), mats[1]);
  g.add(bottom);
  const top = new THREE.Mesh(new THREE.LatheGeometry(prof, 28), mats[1]);
  top.rotation.x = Math.PI;
  top.position.y = H;
  g.add(top);
  const lid = new THREE.Mesh(new THREE.CircleGeometry(R * 0.8, 28), mats[1]);
  lid.rotation.x = -Math.PI / 2;
  lid.position.y = H - 0.004;
  g.add(lid);
  const tab = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.004, 6, 14), mats[1]);
  tab.rotation.x = -Math.PI / 2;
  tab.scale.set(1, 1.6, 1);
  tab.position.set(0, H + 0.002, 0.012);
  g.add(tab);
  const capB = new THREE.Mesh(new THREE.CircleGeometry(R * 0.8, 28), mats[1]);
  capB.rotation.x = Math.PI / 2;
  g.add(capB);
  g.scale.setScalar(1.25);
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return g;
}

function makeDropMesh(item: LootItem): THREE.Group {
  const g = new THREE.Group();
  const spin = new THREE.Group();
  g.add(spin);
  g.userData.spin = spin;
  const col = new THREE.Color(RARITY[item.rarity].color);
  let obj: THREE.Object3D;
  switch (item.kind) {
    case 'ammo': {
      obj = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.1), new THREE.MeshStandardMaterial({ color: 0x4a5a2a, roughness: 0.6, metalness: 0.3 }));
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.02, 0.105), new THREE.MeshStandardMaterial({ color: 0xf0c040, roughness: 0.5 }));
      obj.add(box, band);
      const mini = makeFootWeaponMesh(item.weapon);
      mini.scale.setScalar(0.55);
      mini.position.y = 0.05;
      obj.add(mini);
      break;
    }
    case 'weapon':
      obj = makeFootWeaponMesh(item.weapon);
      obj.scale.setScalar(1.6);
      obj.position.y = -0.08;
      break;
    case 'golden':
      obj = makeFootWeaponMesh(item.weapon);
      gild(obj);
      obj.scale.setScalar(1.8);
      obj.position.y = -0.08;
      break;
    case 'health':
      obj = makeItemMesh('strawberry');
      obj.scale.setScalar(1.7);
      break;
    case 'shield': {
      obj = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), new THREE.MeshPhysicalMaterial({ color: 0x6ac8ff, emissive: 0x2a88ff, emissiveIntensity: 2, roughness: 0.05, transparent: true, opacity: 0.85, clearcoat: 1 }));
      obj.scale.set(1, 1.5, 1);
      break;
    }
    case 'seeds': {
      obj = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const s = new THREE.Mesh(seedGeometry(), seedMaterial);
        s.scale.setScalar(1.3);
        s.position.set(Math.cos(i * 2.1) * 0.03, i * 0.01, Math.sin(i * 2.1) * 0.03);
        s.rotation.set(i, i * 2, 0.4);
        obj.add(s);
      }
      break;
    }
    case 'powerup': {
      const pc = new THREE.Color(POWERUPS[item.id].color);
      obj = new THREE.Group();
      obj.add(new THREE.Mesh(new THREE.SphereGeometry(0.055, 20, 14), new THREE.MeshStandardMaterial({ color: pc, emissive: pc, emissiveIntensity: 3, roughness: 0.2 })));
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.008, 8, 32), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: pc, emissiveIntensity: 1.5, metalness: 0.6, roughness: 0.2 }));
      ring.rotation.x = Math.PI / 2.5;
      obj.add(ring);
      break;
    }
    case 'trinket':
      obj = makeTrinketMesh('quartz');
      obj.scale.setScalar(1.8);
      break;
    case 'gem': {
      const gc = new THREE.Color(GEMS[item.gem].color);
      obj = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), new THREE.MeshPhysicalMaterial({ color: gc, emissive: gc, emissiveIntensity: 1.6, roughness: 0.05, metalness: 0.1, clearcoat: 1 }));
      obj.scale.set(1, 1.3, 1);
      break;
    }
    case 'cave':
      obj = makeCaveItemMesh(item.id);
      break;
  }
  spin.add(obj);
  // Rarity glow + a short beam for rare and up
  const glow = new THREE.Mesh(new THREE.CircleGeometry(0.22, 24), new THREE.MeshBasicMaterial({ map: glowTexture(), color: col.clone().multiplyScalar(1.8), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = -0.16;
  g.add(glow);
  if (item.rarity !== 'common') {
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.07, 1.6, 8, 1, true).translate(0, 0.8, 0), new THREE.MeshBasicMaterial({
      map: beamTexture(), color: col.clone().multiplyScalar(1.5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    beam.position.y = -0.16;
    g.add(beam);
  }
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = false; });
  return g;
}

export type { FootWeaponId };

let moundParts: { mound: THREE.BufferGeometry; mat: THREE.Material; twig: THREE.Material } | null = null;
/** Freshly-turned dirt mound with an X of twigs on top. */
function makeTreasureMound(): THREE.Group {
  if (!moundParts) {
    const geo = new THREE.SphereGeometry(0.45, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    const p = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      p.setXYZ(i, x * (1 + Math.sin(z * 20) * 0.05), y * 0.35 * (1 + Math.sin(x * 25 + z * 18) * 0.15), z);
    }
    geo.computeVertexNormals();
    moundParts = {
      mound: geo,
      mat: new THREE.MeshStandardMaterial({ color: 0x5a4028, roughness: 1 }),
      twig: new THREE.MeshStandardMaterial({ color: 0x7a5a38, roughness: 0.9 }),
    };
  }
  const g = new THREE.Group();
  const m = new THREE.Mesh(moundParts.mound, moundParts.mat);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  for (const a of [Math.PI / 4, -Math.PI / 4]) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.7, 6), moundParts.twig);
    t.rotation.set(Math.PI / 2, 0, a);
    t.position.y = 0.17;
    t.castShadow = true;
    g.add(t);
  }
  return g;
}
