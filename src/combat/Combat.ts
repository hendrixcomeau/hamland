import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Butterfly, Cricket, Ladybug, Rat, type Creature, type CreatureManager } from '../creatures/Creatures';
import { seedGeometry, seedMaterial } from '../game/Items';
import type { Particles } from '../game/Particles';
import { segmentHitsCollider, type Collider } from '../game/Physics';
import { makeAcorn, makeGrape, makeGrapeCluster, makeRocket } from './FootWeapons';
import { audio, type Sfx } from '../audio/Audio';
import { Explosions } from '../vfx/Explosions';
import type { Interactable, SunflowerHead } from '../world/ChunkManager';
import type { World } from '../world/World';
import { TargetRange, type Can } from './TargetRange';
import { BURR, WEAPONS, peaDamage, type WeaponDef, type WeaponId } from './weapons';

interface Projectile {
  w: WeaponDef;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  /** Remote shots are cosmetic here; the shooter's client decides hits on players. */
  remote: boolean;
  mesh?: THREE.Object3D;
  damage: number;
  /** Pea charge 0..1. */
  charge: number;
  pierceLeft: number;
  /** Things already pierced (never hit twice). */
  pierced?: Set<unknown>;
  /** Tracer tail position (pea). */
  tail?: THREE.Vector3;
  tracer?: THREE.Mesh;
  homing?: HomingTarget | null;
  age: number;
  phase: number;
}

interface HomingTarget { key: unknown; pos(): THREE.Vector3 | null }

interface Mine {
  pos: THREE.Vector3;
  remote: boolean;
  arm: number;
  /** <0 idle, otherwise seconds until boom. */
  fuse: number;
  life: number;
  mesh: THREE.Group;
  led: THREE.MeshStandardMaterial;
}

interface Tracer { mesh: THREE.Mesh; t: number }

type HitKind =
  | { k: 'terrain'; grass: boolean }
  | { k: 'water' }
  | { k: 'collider'; c: Collider }
  | { k: 'creature'; c: Creature }
  | { k: 'can'; can: Can }
  | { k: 'dummy' }
  | { k: 'head'; head: SunflowerHead }
  | { k: 'clock'; it: Interactable }
  | { k: 'remote'; id: string }
  | { k: 'mine'; m: Mine }
  | { k: 'enemy'; e: EnemyTarget };

interface Hit { t: number; point: THREE.Vector3; normal: THREE.Vector3; what: HitKind }

export interface RemoteTarget { id: string; center: THREE.Vector3; radius: number }

/** Anything hostile that projectiles can hit (rat raiders). */
export interface EnemyTarget {
  readonly key: unknown;
  readonly center: THREE.Vector3;
  readonly radius: number;
  readonly alive: boolean;
  /** Returns true if this hit killed it. */
  hit(damage: number, dir: THREE.Vector3, o: { splash: boolean; remote: boolean; weapon: WeaponId; impulse: number }): boolean;
  /** Damage the last hit really did (bosses with shields/weak points); omitted = the raw damage. */
  lastDealt?: number;
}

/** Callbacks into the game (HUD, network, collectibles). */
export interface CombatHooks {
  remoteTargets(): RemoteTarget[];
  hitRemote(peerId: string, damage: number, dir: THREE.Vector3, weapon: WeaponId): void;
  hitMarker(kill: boolean): void;
  dropSeed(pos: THREE.Vector3): void;
  /** Camera shake from an explosion at a world position. */
  shake(at: THREE.Vector3): void;
  toast(text: string): void;
  /** The local player as a target for *other players'* mines/bees (cosmetic only). */
  selfTarget(): RemoteTarget | null;
  /** A collider with a `ref` was hit; return true if the game handled it (loot crates, cans…). */
  hitRef?(ref: string, damage: number, dir: THREE.Vector3, point: THREE.Vector3, remote: boolean): boolean;
  /** Any explosion (lets props in the blast react). */
  onExplosion?(at: THREE.Vector3, radius: number, damage: number, remote: boolean): void;
  /** Blast pushes (and maybe hurts) the local hamster: rocket jumps, fizz cans. */
  blastSelf?(at: THREE.Vector3, radius: number, impulse: number, damage: number, weapon: WeaponId): void;
  enemies?(): EnemyTarget[];
  onRatRouted?(pos: THREE.Vector3): void;
  onDummyDown?(pos: THREE.Vector3): void;
  /** Damage multiplier for the local player's shots (power-ups, golden weapons). */
  damageMul?(w: WeaponId): number;
}

const MAX_SEEDS = 256;

/**
 * Projectiles, hit detection and everything that happens when something gets hit.
 * Hit tests are analytic (segments vs colliders/spheres/terrain) so they're cheap
 * and identical on every peer.
 */
export class Combat {
  readonly range: TargetRange;
  readonly vfx: Explosions;
  private readonly projectiles: Projectile[] = [];
  private readonly seedMesh: THREE.InstancedMesh;
  private readonly holes: THREE.InstancedMesh;
  private readonly scorch: THREE.InstancedMesh;
  private holeIdx = 0;
  private scorchIdx = 0;
  private readonly regrow: { at: number; fn: () => void }[] = [];
  private readonly wobbles: { obj: THREE.Object3D; t: number; base: THREE.Euler }[] = [];
  private readonly numbers: { el: HTMLElement; pos: THREE.Vector3; t: number; value: number; kill: boolean }[] = [];
  private readonly peaMesh: THREE.InstancedMesh;
  private readonly pebbleMesh: THREE.InstancedMesh;
  private readonly dropMesh: THREE.InstancedMesh;
  readonly mines: Mine[] = [];
  private readonly tracers: Tracer[] = [];
  /** Void Orb black holes: pull enemies in, then implode. */
  private readonly singularities: { pos: THREE.Vector3; t: number; tick: number; remote: boolean; mul: number; mesh: THREE.Group }[] = [];
  private readonly tracerGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
  private readonly tracerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 6, 1.4), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  private readonly numberLayer: HTMLElement;
  private readonly flashLight = new THREE.PointLight(0xffa860, 0, 10, 1.6);
  private time = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: World,
    private readonly particles: Particles,
    private readonly creatures: CreatureManager,
    private readonly hooks: CombatHooks,
  ) {
    this.range = new TargetRange(scene, world, particles);
    this.vfx = new Explosions(scene, world, particles);
    world.home.colliders.push(...this.range.colliders);

    this.seedMesh = new THREE.InstancedMesh(seedGeometry(), seedMaterial, MAX_SEEDS);
    this.seedMesh.count = 0;
    this.seedMesh.frustumCulled = false;
    scene.add(this.seedMesh);
    this.peaMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshStandardMaterial({ color: 0x8fd14f, roughness: 0.4, emissive: 0x3a8a10, emissiveIntensity: 1.5 }), 32);
    this.peaMesh.count = 0;
    this.peaMesh.frustumCulled = false;
    scene.add(this.peaMesh);
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number) => {
      const im = new THREE.InstancedMesh(geo, mat, n);
      im.count = 0;
      im.frustumCulled = false;
      scene.add(im);
      return im;
    };
    this.pebbleMesh = inst(new THREE.DodecahedronGeometry(0.035, 0), new THREE.MeshStandardMaterial({ color: 0x8d8a84, roughness: 0.9, flatShading: true }), 32);
    this.pebbleMesh.castShadow = true;
    this.dropMesh = inst(new THREE.SphereGeometry(0.022, 8, 6), new THREE.MeshPhysicalMaterial({ color: 0xbfe6ff, roughness: 0.02, transparent: true, opacity: 0.6, clearcoat: 1 }), 160);

    const holeMat = new THREE.MeshStandardMaterial({ color: 0x15100c, roughness: 1, polygonOffset: true, polygonOffsetFactor: -4 });
    this.holes = new THREE.InstancedMesh(new THREE.CircleGeometry(0.035, 8), holeMat, 200);
    this.holes.count = 0;
    this.holes.frustumCulled = false;
    scene.add(this.holes);
    const sc = document.createElement('canvas');
    sc.width = sc.height = 128;
    const ctx = sc.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(15,10,6,0.95)');
    g.addColorStop(0.6, 'rgba(30,22,14,0.6)');
    g.addColorStop(1, 'rgba(30,22,14,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const scorchTex = new THREE.CanvasTexture(sc);
    this.scorch = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 24), new THREE.MeshStandardMaterial({
      map: scorchTex, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -4,
    }), 24);
    this.scorch.count = 0;
    this.scorch.frustumCulled = false;
    scene.add(this.scorch);
    scene.add(this.flashLight);

    this.numberLayer = document.getElementById('dmg-layer')!;
  }

  // ---------------------------------------------------------------------------
  // Firing
  // ---------------------------------------------------------------------------

  fire(weapon: WeaponId, origin: THREE.Vector3, target: THREE.Vector3, remote = false, charge = 0): void {
    const w = WEAPONS[weapon];
    if (w.id === 'burr') {
      this.placeMine(origin, remote);
      return;
    }
    const aimDir = target.clone().sub(origin).normalize();
    const FIRE_SFX: Partial<Record<WeaponId, Sfx>> = {
      seed: 'seed', scatter: 'scatter', pea: 'pea', bee: 'bee', acorn: 'mortar', pebble: 'slingshot', straw: 'straw', squirt: 'squirt', grenade: 'throw', beejar: 'throw', rocket: 'rocket', grape: 'throw', sniper: 'sniper', void: 'void-fire',
    };
    const sfx = FIRE_SFX[w.id];
    if (sfx) audio.play(sfx, { at: origin, vol: w.id === 'pea' ? 0.5 + charge * 0.7 : 1, pitch: w.id === 'pea' ? 1.25 - charge * 0.4 : 1 });
    const spawn = (dir: THREE.Vector3, extra: Partial<Projectile> = {}): Projectile => {
      const p: Projectile = {
        w, pos: origin.clone(), vel: dir.clone().multiplyScalar(w.speed), life: w.life, remote,
        damage: w.damage, charge: 0, pierceLeft: w.pierce, age: 0, phase: Math.random() * 10, ...extra,
      };
      if (!remote) p.damage *= this.hooks.damageMul?.(w.id) ?? 1;
      this.projectiles.push(p);
      return p;
    };
    const jitter = (d: THREE.Vector3, amt: number) => {
      d.x += (Math.random() - 0.5) * amt * 2;
      d.y += (Math.random() - 0.5) * amt * 2;
      d.z += (Math.random() - 0.5) * amt * 2;
      return d.normalize();
    };

    switch (w.id) {
      case 'acorn':
      case 'grenade':
      case 'grape':
      case 'beejar': {
        // Lob: solve a ballistic arc toward the target (pick the low angle; clamp range)
        const flat = new THREE.Vector3(aimDir.x, 0, aimDir.z).normalize();
        const dx = Math.hypot(target.x - origin.x, target.z - origin.z), dy = target.y - origin.y;
        const v = w.speed, g = w.gravity;
        const disc = v ** 4 - g * (g * dx * dx + 2 * dy * v * v);
        const ang = disc >= 0 ? Math.atan((v * v - Math.sqrt(disc)) / (g * dx)) : Math.PI / 4;
        const p = spawn(flat.multiplyScalar(Math.cos(ang)).setY(Math.sin(ang)));
        if (w.id === 'beejar') p.mesh = makeThrownJar();
        else if (w.id === 'grape') { p.mesh = makeGrapeCluster(9); p.mesh.scale.setScalar(1.6); }
        else {
          p.mesh = makeAcorn();
          p.mesh.scale.setScalar(w.id === 'acorn' ? 1.7 : 1.15);
        }
        p.mesh.castShadow = true;
        p.mesh.position.copy(origin);
        this.scene.add(p.mesh);
        if (w.id === 'acorn') this.particles.emit('smoke', origin, 4, aimDir, 0.2);
        break;
      }
      case 'rocket': {
        const p = spawn(aimDir.clone());
        p.mesh = makeRocket();
        p.mesh.scale.setScalar(1.3);
        const flame = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.09, 10).rotateX(-Math.PI / 2).translate(0, 0, -0.1),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 2.6, 0.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        p.mesh.add(flame);
        p.mesh.position.copy(origin);
        p.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), aimDir);
        this.scene.add(p.mesh);
        this.particles.emit('smoke', origin, 6, aimDir.clone().negate(), 0.4);
        this.particles.emit('spark', origin, 10, aimDir.clone().negate(), 0.5);
        this.particles.emit('flash', origin, 1);
        return;
      }
      case 'squirt': {
        spawn(jitter(aimDir.clone(), w.spread)).vel.multiplyScalar(0.85 + Math.random() * 0.3);
        if (Math.random() < 0.3) this.particles.emit('splash', origin, 1, aimDir, 0.2);
        return; // no muzzle flash for water
      }
      case 'pebble':
      case 'straw': {
        spawn(w.spread > 0 ? jitter(aimDir.clone(), w.spread) : aimDir.clone());
        this.particles.emit(w.id === 'straw' ? 'goo' : 'dirt', origin, 1, aimDir, 0.2);
        return;
      }
      case 'scatter':
        for (let i = 0; i < w.pellets; i++) {
          const p = spawn(jitter(aimDir.clone(), w.spread));
          p.vel.multiplyScalar(0.85 + Math.random() * 0.3);
        }
        this.particles.emit('smoke', origin, 5, aimDir, 0.5);
        this.particles.emit('spark', origin, 6, aimDir, 0.4);
        this.particles.emit('chip', origin, 3, aimDir, 0.5); // husks
        break;
      case 'pea': {
        const p = spawn(aimDir.clone(), { charge, damage: peaDamage(charge), tail: origin.clone(), pierced: new Set() });
        p.vel.multiplyScalar(0.7 + 0.3 * charge);
        p.tracer = new THREE.Mesh(this.tracerGeo, this.tracerMat.clone());
        p.tracer.frustumCulled = false;
        p.tracer.renderOrder = 30;
        this.scene.add(p.tracer);
        this.particles.emit('goo', origin, 2 + Math.round(charge * 6), aimDir, 0.3);
        if (charge > 0.9) this.particles.emit('sparkle', origin, 8, aimDir, 0.5);
        break;
      }
      case 'sniper': {
        const p = spawn(aimDir.clone(), { tail: origin.clone(), pierced: new Set() });
        p.tracer = new THREE.Mesh(this.tracerGeo, this.tracerMat.clone());
        (p.tracer.material as THREE.MeshBasicMaterial).color.setRGB(5, 3.6, 1.4);
        p.tracer.frustumCulled = false;
        p.tracer.renderOrder = 30;
        this.scene.add(p.tracer);
        this.particles.emit('smoke', origin, 6, aimDir, 0.5);
        this.particles.emit('spark', origin, 8, aimDir, 0.6);
        this.flashLight.position.copy(origin);
        this.flashLight.intensity = Math.max(this.flashLight.intensity, 10);
        break;
      }
      case 'void': {
        const p = spawn(aimDir.clone());
        p.mesh = makeVoidOrb();
        p.mesh.position.copy(origin);
        this.scene.add(p.mesh);
        this.particles.emit('sparkle', origin, 10, aimDir, 0.5);
        return;
      }
      case 'bee': {
        const lock = this.acquire(target, 6, remote);
        for (let i = 0; i < w.pellets; i++) {
          // Bees burst out in a loose fan, then curve onto their mark
          const side = new THREE.Vector3(aimDir.z, 0, -aimDir.x).normalize().multiplyScalar((i - (w.pellets - 1) / 2) * 0.6);
          const d = aimDir.clone().add(side).add(new THREE.Vector3(0, 0.35, 0));
          const p = spawn(jitter(d, 0.15), { homing: lock });
          p.mesh = makeBee();
          p.mesh.position.copy(origin);
          this.scene.add(p.mesh);
        }
        this.particles.emit('pollen', origin, 10, aimDir, 0.5);
        break;
      }
      default: {
        spawn(w.spread > 0 ? jitter(aimDir.clone(), w.spread) : aimDir.clone());
        this.particles.emit('smoke', origin, 1, aimDir, 0.2);
      }
    }
    this.particles.emit('flash', origin, 1);
  }

  /** Something worth chasing near a point (for bees). */
  private acquire(near: THREE.Vector3, radius: number, remote: boolean, exclude?: unknown): HomingTarget | null {
    let best: HomingTarget | null = null;
    let bestD = radius;
    const offer = (key: unknown, d: number, pos: () => THREE.Vector3 | null) => {
      if (d < bestD && key !== exclude) { bestD = d; best = { key, pos }; }
    };
    for (const c of this.creatures.list) {
      if (!(c instanceof Rat) || c.dead) continue;
      offer(c, c.pos.distanceTo(near), () => (c.dead ? null : c.pos.clone().add(new THREE.Vector3(0, 0.25, 0))));
    }
    for (const e of this.hooks.enemies?.() ?? []) {
      if (e.alive) offer(e.key, e.center.distanceTo(near) - 1.5, () => (e.alive ? e.center : null));
    }
    const ds = this.range.dummyShape;
    const dummyPos = new THREE.Vector3(ds.x, (ds.y0 + ds.y1) / 2, ds.z);
    if (this.range.dummy.hp > 0) offer('dummy', dummyPos.distanceTo(near), () => (this.range.dummy.hp > 0 ? dummyPos : null));
    for (const can of this.range.cans) offer(can, can.pos.distanceTo(near) + 0.5, () => can.pos);
    const others = remote ? [this.hooks.selfTarget()].filter((t): t is RemoteTarget => !!t) : this.hooks.remoteTargets();
    for (const rt of others) {
      offer(rt.id, rt.center.distanceTo(near) - 1, () => {
        const now = remote ? this.hooks.selfTarget() : this.hooks.remoteTargets().find((t) => t.id === rt.id);
        return now ? now.center : null;
      });
    }
    return best;
  }

  /** Where the crosshair points: first thing along the camera ray (max 90 units). */
  /** First solid surface (ground or an obstacle) along a→b, e.g. for the grappling hook. */
  castSolid(a: THREE.Vector3, b: THREE.Vector3, ignore?: Collider): { point: THREE.Vector3; normal: THREE.Vector3 } | null {
    const h = this.cast(a, b, false, undefined, { solidOnly: true, ignore });
    return h && (h.what.k === 'terrain' || h.what.k === 'collider') ? { point: h.point, normal: h.normal } : null;
  }

  aimPoint(camera: THREE.Camera, skip = 2.5): THREE.Vector3 {
    const from = camera.position.clone();
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    from.addScaledVector(fwd, skip); // start past the player
    const to = from.clone().addScaledVector(fwd, 90);
    const hit = this.cast(from, to, false);
    return hit ? hit.point : to;
  }

  // ---------------------------------------------------------------------------
  // Simulation
  // ---------------------------------------------------------------------------

  step(dt: number): void {
    this.time += dt;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.age += dt;
      if (p.w.homing > 0) this.steer(p, dt);
      const a = p.pos.clone();
      p.vel.y -= p.w.gravity * dt;
      const b = a.clone().addScaledVector(p.vel, dt);
      // Bees can't sting the ball that launched them in their first instant
      let hit = p.w.id === 'bee' && p.age < 0.12 ? null : this.cast(a, b, p.remote, p.pierced);
      if (hit && p.w.id === 'grapelet' && (hit.what.k === 'terrain' || hit.what.k === 'collider' || hit.what.k === 'water') && p.life > 0.12) {
        // Bomblets bounce around until their fuse runs out
        const n = hit.normal;
        p.vel.addScaledVector(n, -2 * p.vel.dot(n)).multiplyScalar(0.5);
        p.pos.copy(hit.point).addScaledVector(n, 0.04);
        if (p.vel.length() > 1.5) this.particles.emit('juice', p.pos, 2, n, 0.4);
        hit = null;
        continue;
      }
      while (hit) {
        const key = hitKey(hit.what);
        if (p.pierceLeft > 0 && key !== null && p.pierced) {
          // Railgun: punch through soft targets and keep going
          this.applyHit(hit.what, hit.point, hit.normal, p.vel.clone().normalize(), p.damage, p.w, p.remote);
          this.particles.emit('goo', hit.point, 6, p.vel.clone().normalize(), 0.5);
          p.pierced.add(key);
          p.pierceLeft--;
          hit = this.cast(a, b, p.remote, p.pierced);
          continue;
        }
        this.impact(p, hit);
        p.pos.copy(hit.point);
        p.life = -1;
        break;
      }
      if (p.life > 0) p.pos.copy(b);
      if (p.w.id === 'rocket' && p.life > 0) {
        if (Math.random() < 0.6) this.particles.emit('smoke', p.pos, 1, p.vel.clone().multiplyScalar(-0.05), 0.15);
        if (Math.random() < 0.5) this.particles.emit('spark', p.pos, 1, p.vel.clone().multiplyScalar(-0.1), 0.2);
      }
      if ((p.w.id === 'rocket' || p.w.id === 'grapelet') && p.life <= 0 && !hit) this.blast(p.pos.clone(), p.w, p.remote); // fuse / max range: airburst
      if (p.w.id === 'void' && p.life <= 0 && !hit) this.openSingularity(p.pos.clone(), p.remote, p.damage / Math.max(1, p.w.damage));
      if (p.w.id === 'void' && p.life > 0 && p.mesh) {
        p.mesh.position.copy(p.pos);
        p.mesh.rotation.y += dt * 5;
        if (Math.random() < 0.5) this.particles.emit('sparkle', p.pos, 1, p.vel.clone().multiplyScalar(-0.05), 0.15);
      }
      if (p.life <= 0) {
        p.mesh?.removeFromParent();
        if (p.w.id === 'bee' && !hit) this.particles.emit('pollen', p.pos, 6); // ran out of steam
        if (p.tracer) this.tracers.push({ mesh: p.tracer, t: 0 });
        this.projectiles.splice(i, 1);
      } else if (p.mesh && p.w.id === 'acorn') {
        // (grenades and jars are posed in render())
        p.mesh.position.copy(p.pos);
        p.mesh.rotation.x += dt * 12;
      }
    }
    this.stepMines(dt);
    this.stepSingularities(dt);
    for (let i = this.regrow.length - 1; i >= 0; i--) {
      if (this.regrow[i].at <= this.time) {
        this.regrow[i].fn();
        this.regrow.splice(i, 1);
      }
    }
  }

  /** Void Orb: a black hole opens, drags enemies in for a moment, then implodes. */
  private openSingularity(at: THREE.Vector3, remote: boolean, mul: number): void {
    const g = makeSingularity();
    g.position.copy(at);
    this.scene.add(g);
    this.singularities.push({ pos: at, t: 0, tick: 0, remote, mul, mesh: g });
    audio.play('void-pull', { at, dur: 1.3 });
  }

  private stepSingularities(dt: number): void {
    const PULL_R = 6, LIFE = 1.3;
    for (let i = this.singularities.length - 1; i >= 0; i--) {
      const s = this.singularities[i];
      s.t += dt;
      s.tick -= dt;
      const k = Math.min(1, s.t / 0.25);
      const core = s.mesh.children[0], disk = s.mesh.children[1], halo = s.mesh.children[2];
      core.scale.setScalar(k * (1 + s.t * 0.3));
      disk.scale.setScalar(k * (1.6 - s.t * 0.4));
      disk.rotation.z += dt * 9;
      halo.scale.setScalar(k * (2.2 + Math.sin(s.t * 30) * 0.15));
      // Debris spiralling in
      if (Math.random() < 0.8) {
        const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * 3;
        const from = s.pos.clone().add(new THREE.Vector3(Math.cos(a) * r, (Math.random() - 0.3) * 1.5, Math.sin(a) * r));
        this.particles.emit('dirt', from, 1, s.pos.clone().sub(from).multiplyScalar(1.2), 0.1);
      }
      if (s.tick <= 0) {
        s.tick = 0.15;
        for (const e of this.hooks.enemies?.() ?? []) {
          if (!e.alive) continue;
          const to = s.pos.clone().sub(e.center);
          const d = to.length();
          if (d > PULL_R + e.radius || d < 0.3) continue;
          const killed = e.hit(6 * s.mul, to.normalize().setY(0.15), { splash: false, remote: s.remote, weapon: 'void', impulse: 6 * (1 - d / (PULL_R + 2)) + 2 });
          if (!s.remote && killed) this.hooks.hitMarker(true);
        }
        for (const c of this.creatures.list) {
          const d = c.pos.distanceTo(s.pos);
          if (d < PULL_R && d > 0.4) c.pos.lerp(s.pos, 0.08);
        }
      }
      if (s.t >= LIFE) {
        s.mesh.removeFromParent();
        this.singularities.splice(i, 1);
        this.blast(s.pos.clone(), WEAPONS.void, s.remote);
        this.vfx.burst(s.pos, new THREE.Color(0.7, 0.25, 1.6), 1.6);
        this.flashLight.position.copy(s.pos);
        this.flashLight.color.setRGB(0.7, 0.3, 1);
        this.flashLight.intensity = 30;
        setTimeout(() => this.flashLight.color.setHex(0xffa860), 300);
      }
    }
  }

  /** Homing: turn toward the locked target (re-acquiring if it's gone), with a buzzy wobble. */
  private steer(p: Projectile, dt: number): void {
    let tp = p.homing?.pos() ?? null;
    if (!tp) {
      p.homing = this.acquire(p.pos, 7, p.remote);
      tp = p.homing?.pos() ?? null;
    }
    const speed = p.w.speed;
    const dir = p.vel.clone().normalize();
    if (tp && p.age > 0.15) {
      const want = tp.clone().sub(p.pos).normalize();
      const ang = dir.angleTo(want);
      const maxTurn = p.w.homing * dt * (1 + Math.min(1.5, p.age));
      if (ang > 1e-4) dir.lerp(want, Math.min(1, maxTurn / ang)).normalize();
    } else if (!tp) dir.y -= dt * 0.4; // aimless bees sag
    // Buzz
    const wob = Math.sin(p.age * 23 + p.phase) * 0.9;
    const side = new THREE.Vector3(dir.z, 0, -dir.x).normalize();
    p.vel.copy(dir).multiplyScalar(speed).addScaledVector(side, wob).add(new THREE.Vector3(0, Math.cos(p.age * 17 + p.phase) * 0.6, 0));
  }

  // ---------------------------------------------------------------------------
  // Burr mines
  // ---------------------------------------------------------------------------

  placeMine(at: THREE.Vector3, remote: boolean): void {
    audio.play('burr-drop', { at });
    if (!remote) {
      const mine = this.mines.filter((m) => !m.remote);
      if (mine.length >= BURR.maxActive) this.fizzle(mine[0]);
    }
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(burrGeometry(), burrMaterial);
    body.castShadow = true;
    mesh.add(body);
    const led = new THREE.MeshStandardMaterial({ color: 0x401010, emissive: 0xff3020, emissiveIntensity: 0 });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), led);
    bulb.position.y = 0.13;
    mesh.add(bulb);
    mesh.position.copy(at).add(new THREE.Vector3(0, 0.1, 0));
    mesh.rotation.set(Math.random() * 0.4, Math.random() * 6, Math.random() * 0.4);
    mesh.scale.setScalar(0.2);
    this.scene.add(mesh);
    this.mines.push({ pos: mesh.position.clone(), remote, arm: BURR.armTime, fuse: -1, life: WEAPONS.burr.life, mesh, led });
    this.particles.emit('dirt', at, 6, new THREE.Vector3(0, 1, 0), 0.4);
  }

  private fizzle(m: Mine): void {
    this.particles.emit('smoke', m.pos, 4, undefined, 0.3);
    this.particles.emit('chip', m.pos, 6, undefined, 0.6);
    m.mesh.removeFromParent();
    this.mines.splice(this.mines.indexOf(m), 1);
  }

  private stepMines(dt: number): void {
    for (const m of [...this.mines]) {
      if (!this.mines.includes(m)) continue;
      m.life -= dt;
      m.arm -= dt;
      if (m.life <= 0) { this.fizzle(m); continue; }
      if (m.fuse < 0 && m.arm <= 0 && this.mineTriggered(m)) {
        m.fuse = BURR.fuse;
        audio.play('burr-beep', { at: m.pos });
      }
      if (m.fuse >= 0) {
        m.fuse -= dt;
        if (m.fuse <= 0) this.detonate(m);
      }
    }
  }

  private mineTriggered(m: Mine): boolean {
    const r = BURR.triggerRadius;
    for (const c of this.creatures.list) if (c instanceof Rat && !c.dead && c.pos.distanceTo(m.pos) < r) return true;
    for (const e of this.hooks.enemies?.() ?? []) if (e.alive && e.center.distanceTo(m.pos) < r + e.radius) return true;
    for (const can of this.range.cans) if (can.pos.distanceTo(m.pos) < r * 0.6 && can.vel.lengthSq() > 0.5) return true;
    const ds = this.range.dummyShape;
    if (this.range.dummy.hp > 0 && Math.hypot(ds.x - m.pos.x, ds.z - m.pos.z) < r) return true;
    const others = m.remote ? [this.hooks.selfTarget()].filter((t): t is RemoteTarget => !!t) : this.hooks.remoteTargets();
    for (const rt of others) if (rt.center.distanceTo(m.pos) < r + rt.radius * 0.5) return true;
    return false;
  }

  private detonate(m: Mine): void {
    const i = this.mines.indexOf(m);
    if (i < 0) return;
    this.mines.splice(i, 1);
    m.mesh.removeFromParent();
    const n = { x: 0, y: 1, z: 0 };
    this.world.terrain.normalAt(m.pos.x, m.pos.z, n);
    const ground = m.pos.clone();
    ground.y = this.world.groundAt(m.pos.x, m.pos.z);
    this.particles.emit('chip', m.pos, 18, new THREE.Vector3(0, 2, 0), 1.6); // burr shards
    this.explode(m.pos.clone(), WEAPONS.burr, m.remote, { t: 0, point: ground, normal: new THREE.Vector3(n.x, n.y, n.z), what: { k: 'terrain', grass: false } });
  }

  /** Per-frame cosmetics: seed instances, wobbles, explosion light, damage numbers. */
  render(dt: number, camera: THREE.Camera): void {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), fwd = new THREE.Vector3(0, 0, 1);
    let n = 0;
    let np = 0, nb = 0, nd = 0;
    const seedScale = new THREE.Vector3(1.3, 1.3, 1.6), huskScale = new THREE.Vector3(1.1, 1.1, 1.2), one = new THREE.Vector3(1, 1, 1);
    for (const p of this.projectiles) {
      const dir = p.vel.clone().normalize();
      if ((p.w.id === 'seed' || p.w.id === 'scatter') && n < MAX_SEEDS) {
        q.setFromUnitVectors(fwd, dir);
        m.compose(p.pos, q, p.w.id === 'seed' ? seedScale : huskScale);
        this.seedMesh.setMatrixAt(n++, m);
      } else if (p.w.id === 'pea' && np < 32) {
        m.compose(p.pos, q.identity(), one.setScalar(0.8 + p.charge * 0.8));
        this.peaMesh.setMatrixAt(np++, m);
        // Tracer: a glowing streak trailing the pea
        if (p.tail && p.tracer) {
          if (p.tail.distanceTo(p.pos) > 6) p.tail.lerp(p.pos, 1 - 6 / p.tail.distanceTo(p.pos));
          this.placeTracer(p.tracer, p.tail, p.pos, 0.008 + p.charge * 0.02);
        }
      } else if (p.w.id === 'sniper') {
        if (p.tail && p.tracer) {
          if (p.tail.distanceTo(p.pos) > 14) p.tail.lerp(p.pos, 1 - 14 / p.tail.distanceTo(p.pos));
          this.placeTracer(p.tracer, p.tail, p.pos, 0.014);
        }
      } else if (p.w.id === 'straw' && np < 32) {
        m.compose(p.pos, q.identity(), one.setScalar(0.55));
        this.peaMesh.setMatrixAt(np++, m);
      } else if (p.w.id === 'pebble' && nb < 32) {
        q.setFromEuler(new THREE.Euler(p.age * 20 + p.phase, p.phase, 0));
        m.compose(p.pos, q, one.setScalar(1));
        this.pebbleMesh.setMatrixAt(nb++, m);
      } else if (p.w.id === 'squirt' && nd < 160) {
        q.setFromUnitVectors(fwd, dir);
        m.compose(p.pos, q, one.set(1, 1, 1 + Math.min(3, p.vel.length() * 0.15)));
        this.dropMesh.setMatrixAt(nd++, m);
      } else if (p.w.id === 'rocket' && p.mesh) {
        p.mesh.position.copy(p.pos);
        p.mesh.quaternion.setFromUnitVectors(fwd, dir);
        p.mesh.rotateZ(p.age * 20);
        (p.mesh.children[p.mesh.children.length - 1] as THREE.Mesh).scale.set(1, 1, 0.7 + Math.random() * 0.6);
      } else if ((p.w.id === 'grenade' || p.w.id === 'beejar' || p.w.id === 'grape' || p.w.id === 'grapelet') && p.mesh) {
        p.mesh.position.copy(p.pos);
        p.mesh.rotation.set(p.age * 9, p.phase, p.age * 4);
      } else if (p.w.id === 'bee' && p.mesh) {
        p.mesh.position.copy(p.pos);
        p.mesh.quaternion.setFromUnitVectors(fwd, dir);
        const flap = Math.sin(this.time * 90 + p.phase) * 0.7;
        p.mesh.children[1].rotation.z = 0.3 + flap;
        p.mesh.children[2].rotation.z = -0.3 - flap;
      }
    }
    this.seedMesh.count = n;
    this.seedMesh.instanceMatrix.needsUpdate = true;
    this.peaMesh.count = np;
    this.peaMesh.instanceMatrix.needsUpdate = true;
    this.pebbleMesh.count = nb;
    this.pebbleMesh.instanceMatrix.needsUpdate = true;
    this.dropMesh.count = nd;
    this.dropMesh.instanceMatrix.needsUpdate = true;
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.t += dt;
      (tr.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * Math.max(0, 1 - tr.t / 0.35);
      tr.mesh.scale.x *= Math.exp(-dt * 4);
      tr.mesh.scale.y = tr.mesh.scale.x;
      if (tr.t > 0.35) {
        tr.mesh.removeFromParent();
        (tr.mesh.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      }
    }
    for (const mine of this.mines) {
      mine.mesh.scale.setScalar(Math.min(1, mine.mesh.scale.x + dt * 6));
      const blink = mine.fuse >= 0 ? (Math.sin(this.time * 60) > 0 ? 8 : 0) : mine.arm > 0 ? 0 : (this.time * 1.2 + mine.pos.x) % 1 < 0.12 ? 5 : 0.2;
      mine.led.emissiveIntensity = blink;
      if (mine.fuse >= 0) mine.mesh.position.y = mine.pos.y + Math.random() * 0.03;
    }

    for (let i = this.wobbles.length - 1; i >= 0; i--) {
      const wb = this.wobbles[i];
      wb.t += dt;
      const k = Math.exp(-wb.t * 5) * Math.sin(wb.t * 30) * 0.12;
      wb.obj.rotation.set(wb.base.x + k, wb.base.y, wb.base.z + k * 0.7);
      if (wb.t > 1) { wb.obj.rotation.copy(wb.base); this.wobbles.splice(i, 1); }
    }
    this.flashLight.intensity = Math.max(0, this.flashLight.intensity - dt * 120);
    this.vfx.update(dt, camera);

    const w = window.innerWidth, h = window.innerHeight;
    for (let i = this.numbers.length - 1; i >= 0; i--) {
      const num = this.numbers[i];
      num.t += dt;
      const p = num.pos.clone().add(new THREE.Vector3(0, num.t * 0.8, 0)).project(camera);
      num.el.style.transform = `translate(${((p.x + 1) / 2) * w}px, ${((1 - p.y) / 2) * h}px) translate(-50%, -50%) scale(${1 + Math.max(0, 0.2 - num.t) * 2})`;
      num.el.style.opacity = String(Math.max(0, 1 - num.t / 1.1));
      num.el.style.display = p.z < 1 ? '' : 'none';
      if (num.t > 1.1) { num.el.remove(); this.numbers.splice(i, 1); }
    }
  }

  /** Live bees (drives the swarm buzz). */
  get beeCount(): number {
    let n = 0;
    for (const p of this.projectiles) if (p.w.id === 'bee') n++;
    return n;
  }

  private damageNumber(pos: THREE.Vector3, value: number, kill = false): void {
    // Merge rapid hits on the same spot (scattergun pellets, pierces) into one number
    const recent = this.numbers.find((nm) => nm.t < 0.1 && !nm.kill && nm.pos.distanceTo(pos) < 0.9);
    if (recent) {
      recent.value += value;
      recent.kill = kill;
      recent.el.className = `dmg${kill ? ' kill' : ''}`;
      recent.el.textContent = kill ? `${Math.round(recent.value)}!` : String(Math.round(recent.value));
      return;
    }
    const el = document.createElement('div');
    el.className = `dmg${kill ? ' kill' : ''}`;
    el.textContent = kill ? `${Math.round(value)}!` : String(Math.round(value));
    this.numberLayer.appendChild(el);
    this.numbers.push({ el, pos: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.2, 0)), t: 0, value, kill });
  }

  // ---------------------------------------------------------------------------
  // Hit detection
  // ---------------------------------------------------------------------------

  private cast(a: THREE.Vector3, b: THREE.Vector3, remote: boolean, exclude?: Set<unknown>, o: { solidOnly?: boolean; ignore?: Collider } = {}): Hit | null {
    const w = this.world;
    const d = b.clone().sub(a);
    const len = d.length();
    let best: Hit | null = null;
    const consider = (t: number, normal: THREE.Vector3, what: HitKind) => {
      if (t < 0 || t > 1 || (best && t >= best.t)) return;
      if (exclude && exclude.has(hitKey(what))) return;
      best = { t, point: a.clone().addScaledVector(d, t), normal, what };
    };
    const sphere = (c: THREE.Vector3, r: number, what: HitKind) => {
      const oc = a.clone().sub(c);
      const A = d.lengthSq(), B = 2 * oc.dot(d), C = oc.lengthSq() - r * r;
      const disc = B * B - 4 * A * C;
      if (disc < 0) return;
      const t = (-B - Math.sqrt(disc)) / (2 * A);
      if (t >= 0 && t <= 1) consider(t, a.clone().addScaledVector(d, t).sub(c).normalize(), what);
    };

    // Static colliders along the segment
    const seen = new Set<Collider>();
    const samples = Math.max(1, Math.ceil(len / 16));
    for (let s = 0; s <= samples; s++) {
      const p = a.clone().addScaledVector(d, s / samples);
      for (const c of w.collidersNear(p.x, p.z)) {
        if (seen.has(c) || c === o.ignore || c.disabled) continue;
        seen.add(c);
        const h = segmentHitsCollider(c, a, b);
        if (h) consider(h.t, new THREE.Vector3(h.nx, h.ny, h.nz).normalize(), { k: 'collider', c });
      }
    }

    // Terrain & water (march)
    const steps = Math.max(2, Math.ceil(len / 0.5));
    let prevAbove = true;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const p = a.clone().addScaledVector(d, t);
      const g = w.groundAt(p.x, p.z);
      const surf = Math.max(g, w.terrain.waterLevel);
      if (p.y < surf && prevAbove) {
        const pt = (s - 1) / steps;
        const pp = a.clone().addScaledVector(d, pt);
        const prevSurf = Math.max(w.groundAt(pp.x, pp.z), w.terrain.waterLevel);
        const f = (pp.y - prevSurf) / Math.max(1e-4, (pp.y - prevSurf) - (p.y - surf));
        const tt = pt + (t - pt) * Math.min(1, Math.max(0, f));
        const hp = a.clone().addScaledVector(d, tt);
        if (g < w.terrain.waterLevel) consider(tt, new THREE.Vector3(0, 1, 0), { k: 'water' });
        else {
          const n = { x: 0, y: 1, z: 0 };
          w.terrain.normalAt(hp.x, hp.z, n);
          consider(tt, new THREE.Vector3(n.x, n.y, n.z), { k: 'terrain', grass: w.terrain.meadow(hp.x, hp.z) > 0.35 });
        }
        break;
      }
      prevAbove = p.y >= surf;
    }

    if (o.solidOnly) return best;
    // Dynamic things
    const mid = a.clone().addScaledVector(d, 0.5);
    const reach = len / 2 + 2;
    for (const c of this.creatures.list) {
      if (c.dead || c.pos.distanceTo(mid) > reach) continue;
      const r = c.kind === 'rat' ? 0.42 : c.kind === 'butterfly' ? 0.3 : 0.18;
      sphere(c.pos.clone().add(new THREE.Vector3(0, c.kind === 'rat' ? 0.25 : 0.08, 0)), r, { k: 'creature', c });
    }
    for (const can of this.range.cans) if (can.pos.distanceTo(mid) < reach) sphere(can.pos, 0.2, { k: 'can', can });
    const ds = this.range.dummyShape;
    if (Math.hypot(ds.x - mid.x, ds.z - mid.z) < reach) {
      const h = segmentHitsCollider({ kind: 'cyl', x: ds.x, z: ds.z, r: ds.r, minY: ds.y0, maxY: ds.y1 }, a, b);
      if (h) consider(h.t, new THREE.Vector3(h.nx, h.ny, h.nz), { k: 'dummy' });
    }
    for (const head of w.chunks.sunflowerHeadsNear(mid.x, mid.z, [])) {
      if (head.pos.distanceTo(mid) < reach) sphere(head.pos, 0.95, { k: 'head', head });
    }
    for (const it of w.interactablesNear(mid, reach)) {
      if (it.kind !== 'dandelion' || !it.object.visible) continue;
      const head = (it.object.userData.head as THREE.Object3D).getWorldPosition(new THREE.Vector3());
      sphere(head, 0.35, { k: 'clock', it });
    }
    if (!remote) for (const rt of this.hooks.remoteTargets()) sphere(rt.center, rt.radius, { k: 'remote', id: rt.id });
    for (const mi of this.mines) if (mi.pos.distanceTo(mid) < reach) sphere(mi.pos, 0.17, { k: 'mine', m: mi });
    for (const e of this.hooks.enemies?.() ?? []) if (e.alive && e.center.distanceTo(mid) < reach + e.radius) sphere(e.center, e.radius, { k: 'enemy', e });
    return best;
  }

  // ---------------------------------------------------------------------------
  // Impacts
  // ---------------------------------------------------------------------------

  private impact(p: Projectile, hit: Hit): void {
    const dir = p.vel.clone().normalize();
    if (p.w.id === 'grape') {
      const at = hit.point.clone().addScaledVector(hit.normal, 0.12);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + Math.random() * 0.8;
        const g = WEAPONS.grapelet;
        const b: Projectile = { w: g, pos: at.clone(), vel: new THREE.Vector3(Math.cos(a) * (2 + Math.random() * 1.5), 4 + Math.random() * 1.5, Math.sin(a) * (2 + Math.random() * 1.5)),
          life: 0.9 + i * 0.25 + Math.random() * 0.2, remote: p.remote, damage: g.damage * (p.damage / Math.max(1, p.w.damage)), charge: 0, pierceLeft: 0, age: 0, phase: Math.random() * 6 };
        b.mesh = makeGrape();
        b.mesh.position.copy(at);
        this.scene.add(b.mesh);
        this.projectiles.push(b);
      }
    }
    if (p.w.id === 'void') {
      this.openSingularity(hit.point.clone().addScaledVector(hit.normal, 0.5), p.remote, p.damage / Math.max(1, p.w.damage));
      return;
    }
    if (p.w.splash > 0) {
      this.explode(hit.point.clone().addScaledVector(hit.normal, 0.1), p.w, p.remote, hit, p.damage / Math.max(1, p.w.damage));
      return;
    }
    if (p.w.id === 'bee') this.particles.emit('pollen', hit.point, 10, hit.normal, 0.6);
    if (p.w.id === 'beejar') {
      // Jar shatters and releases angry bees that hunt the nearest target
      const at = hit.point.clone().addScaledVector(hit.normal, 0.15);
      audio.play('shatter', { at });
      this.particles.emit('sparkle', at, 18, hit.normal, 0.9);
      this.particles.emit('pollen', at, 20, new THREE.Vector3(0, 1, 0), 0.8);
      const lock = this.acquire(at, 12, p.remote);
      for (let i = 0; i < 4; i++) {
        const d = new THREE.Vector3(Math.cos(i * 1.6), 0.8, Math.sin(i * 1.6)).normalize();
        const b: Projectile = { w: WEAPONS.bee, pos: at.clone(), vel: d.multiplyScalar(WEAPONS.bee.speed * 0.6), life: WEAPONS.bee.life + 1, remote: p.remote,
          damage: WEAPONS.bee.damage, charge: 0, pierceLeft: 0, age: 0.12, phase: Math.random() * 10, homing: lock };
        b.mesh = makeBee();
        b.mesh.position.copy(at);
        this.scene.add(b.mesh);
        this.projectiles.push(b);
      }
      if (!p.remote && !lock) this.hooks.toast('🐝 The bees look around… nothing to chase.');
      return;
    }
    if (p.w.id === 'squirt') {
      audio.play('hit-water', { at: hit.point, vol: 0.35, pitch: 1.6 });
      this.particles.emit('splash', hit.point, 2, hit.normal, 0.4);
      if (hit.what.k === 'creature' && hit.what.c instanceof Rat) {
        const rat = hit.what.c;
        rat.hit(p.damage, dir);
        if (rat.state !== 'flee') {
          rat.scurryOff(5);
          if (!p.remote) this.hooks.toast('💦 The soggy rat squeaks and runs off!');
        }
        if (!p.remote) this.hooks.hitMarker(false);
        return;
      }
      if (hit.what.k !== 'remote' && hit.what.k !== 'can' && hit.what.k !== 'dummy' && hit.what.k !== 'clock' && hit.what.k !== 'creature' && hit.what.k !== 'enemy') return; // no chips/decals from water
    }
    if (p.w.id === 'pea') {
      this.particles.emit('goo', hit.point, 8 + Math.round(p.charge * 10), hit.normal, 0.7);
      if (p.charge > 0.6) this.flashLight.position.copy(hit.point), (this.flashLight.intensity = Math.max(this.flashLight.intensity, 12 * p.charge));
    }
    this.applyHit(hit.what, hit.point, hit.normal, dir, p.damage, p.w, p.remote);
  }

  private applyHit(what: HitKind, point: THREE.Vector3, normal: THREE.Vector3, dir: THREE.Vector3, damage: number, w: WeaponDef, remote: boolean): void {
    const fx = this.particles;
    const heavy = Math.min(1.4, 0.5 + damage / 30);
    const SURF: Record<string, Sfx> = { wood: 'hit-wood', stone: 'hit-stone', metal: 'hit-metal', plastic: 'hit-metal', plant: 'hit-soft', fungus: 'thud' };
    const hs: Sfx | null = what.k === 'terrain' ? 'hit-soft' : what.k === 'water' ? 'hit-water' : what.k === 'collider' ? SURF[what.c.surface ?? ''] ?? 'hit-soft'
      : what.k === 'creature' || what.k === 'enemy' ? 'hit-flesh' : what.k === 'can' ? 'can' : what.k === 'dummy' ? 'thud' : what.k === 'remote' ? 'ball-hit' : what.k === 'head' || what.k === 'clock' ? 'hit-soft' : null;
    if (hs && w.id !== 'squirt') audio.play(hs, { at: point, vol: heavy });
    const bounce = normal.clone().multiplyScalar(1.2).add(dir.clone().multiplyScalar(-0.3));
    switch (what.k) {
      case 'terrain':
        if (what.grass) fx.emit('grassbit', point, 5, bounce, 0.6);
        fx.emit('dirt', point, 4, bounce, 0.5);
        break;
      case 'water':
        fx.emit('splash', point, 8, undefined, 0.6);
        break;
      case 'collider': {
        const c = what.c;
        switch (c.surface) {
          case 'wood': fx.emit('chip', point, 5, bounce, 0.6); this.decal(point, normal); break;
          case 'stone': fx.emit('spark', point, 6, bounce, 0.7); fx.emit('dirt', point, 2, bounce, 0.4); this.decal(point, normal); break;
          case 'metal': case 'plastic': fx.emit('spark', point, 8, bounce, 0.8); break;
          case 'plant': fx.emit('grassbit', point, 6, bounce, 0.6); break;
          case 'fungus': fx.emit('spore', point, 3, bounce, 0.4); break;
          default: fx.emit('dirt', point, 3, bounce, 0.5);
        }
        if (c.ref && !this.hooks.hitRef?.(c.ref, damage, dir, point, remote)) this.damageInteractable(c.ref, damage, point, remote);
        break;
      }
      case 'creature':
        this.hitCreature(what.c, damage, dir, point, remote);
        break;
      case 'can':
        this.range.hitCan(what.can, dir, w.impulse, point);
        break;
      case 'dummy': {
        const dealt = this.range.hitDummy(damage, dir);
        fx.emit('chip', point, 4, bounce, 0.6);
        if (dealt > 0 && !remote) {
          const kill = this.range.dummy.hp <= 0;
          this.damageNumber(point, dealt, kill);
          this.hooks.hitMarker(kill);
          if (kill) {
            this.hooks.toast('Training dummy down! It pops back up in a moment.');
            const ds = this.range.dummyShape;
            const c = new THREE.Vector3(ds.x, (ds.y0 + ds.y1) / 2, ds.z);
            this.vfx.shatter(c, 'straw', 1.2);
            this.hooks.onDummyDown?.(c);
          }
        }
        break;
      }
      case 'head': {
        const h = what.head;
        fx.emit('chip', point, 3, bounce, 0.5);
        this.wobble(h.head);
        if (h.cooldown <= this.time && !remote) {
          h.cooldown = this.time + 1.2;
          const drop = h.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.6, 0, (Math.random() - 0.5) * 1.6));
          drop.y = this.world.groundAt(drop.x, drop.z);
          this.hooks.dropSeed(drop);
          fx.emit('crumb', point, 6, undefined, 0.6);
        }
        break;
      }
      case 'clock':
        fx.emit('pappus', point, 45, dir, 0.8);
        this.world.consume(what.it);
        break;
      case 'enemy': {
        fx.emit('crumb', point, 5, bounce, 0.6);
        fx.emit('dirt', point, 3, bounce, 0.5);
        const killed = what.e.hit(damage, dir, { splash: false, remote, weapon: w.id, impulse: w.impulse });
        if (!remote) {
          this.damageNumber(point, what.e.lastDealt ?? damage, killed);
          this.hooks.hitMarker(killed);
        }
        break;
      }
      case 'mine':
        // Shooting a burr sets it off
        if (what.m.fuse < 0 || what.m.fuse > 0.05) what.m.fuse = 0.05;
        fx.emit('chip', point, 4, bounce, 0.5);
        break;
      case 'remote':
        fx.emit('spark', point, 6, bounce, 0.6);
        if (!remote) {
          this.hooks.hitRemote(what.id, damage, dir, w.id);
          this.damageNumber(point, damage);
          this.hooks.hitMarker(false);
        }
        break;
    }
  }

  private hitCreature(c: Creature, damage: number, dir: THREE.Vector3, point: THREE.Vector3, remote: boolean): void {
    if (c instanceof Rat) {
      const out = c.hit(damage, dir);
      this.particles.emit('crumb', point, 4);
      if (!remote) {
        this.damageNumber(point, damage, out);
        this.hooks.hitMarker(out);
        if (out) {
          this.hooks.toast('🐀 The rat has had enough and flees for good!');
          this.vfx.poof(c.pos.clone().add(new THREE.Vector3(0, 0.25, 0)), 0.8);
          this.hooks.onRatRouted?.(c.pos.clone());
        }
      }
    } else if (c instanceof Cricket) c.scare();
    else if (c instanceof Ladybug) { if (c.befriendable) c.flyAway(point.clone().addScaledVector(dir, -1)); }
    else if (c instanceof Butterfly) c.scatter();
    // Gentle critters only get startled — no harm done.
    for (const o of this.creatures.list) {
      if (o !== c && o instanceof Cricket && o.pos.distanceTo(point) < 1.5) o.scare();
    }
  }

  private damageInteractable(id: string, damage: number, point: THREE.Vector3, remote: boolean): void {
    const it = this.world.findInteractable(id);
    if (!it || !it.object.visible) return;
    if (it.kind === 'puffball') {
      this.world.puff(it);
      this.particles.emit('spore', new THREE.Vector3(it.pos.x, it.top ?? point.y, it.pos.z), 6);
    } else this.wobble(it.object);
    it.damage = (it.damage ?? 0) + damage;
    const hp = it.kind === 'puffball' ? 25 : 40 * Math.max(0.6, it.object.scale.x);
    if (it.damage < hp) return;
    // Destroyed: burst, hide, and regrow later
    const top = it.top ?? it.pos.y + 0.5;
    const center = new THREE.Vector3(it.pos.x, (it.pos.y + top) / 2, it.pos.z);
    this.particles.emit(it.kind === 'puffball' ? 'spore' : 'chip', center, it.kind === 'puffball' ? 30 : 14, undefined, 1.2);
    const cap = it.mushroom === 'amanita' ? [0xc8281e, 0xf4efe4, 0xe8dcc8] : it.mushroom === 'bolete' ? [0x7a4a24, 0xe8d8b0, 0x5a3418] : it.kind === 'puffball' ? [0xe8e2cc, 0xcfc59a] : [0xd8c8a8, 0x8a6a4a, 0xf0e8d8];
    this.vfx.shatter(center, 'fungus', Math.min(1.5, 0.5 + it.object.scale.x * 0.6), cap);
    audio.play('thud', { at: center, pitch: 0.7 });
    if (it.kind === 'puffball') this.particles.emit('spore', center, 12, new THREE.Vector3(0, 2, 0), 0.6);
    it.object.visible = false;
    it.colliders?.forEach((c) => (c.disabled = true));
    if (!remote && it.kind === 'mushroom') this.hooks.toast('Splat! (It will grow back.)');
    const scale = it.object.scale.x;
    this.regrow.push({
      at: this.time + 60,
      fn: () => {
        it.damage = 0;
        it.object.visible = true;
        it.object.scale.setScalar(scale);
        it.colliders?.forEach((c) => (c.disabled = false));
      },
    });
  }

  /** An explosion not caused by a projectile (exploding props). */
  blast(at: THREE.Vector3, w: WeaponDef, remote: boolean): void {
    const n = { x: 0, y: 1, z: 0 };
    this.world.terrain.normalAt(at.x, at.z, n);
    const ground = at.clone();
    ground.y = this.world.groundAt(at.x, at.z);
    this.explode(at, w, remote, { t: 0, point: ground, normal: new THREE.Vector3(n.x, n.y, n.z), what: { k: 'terrain', grass: false } });
  }

  private explode(at: THREE.Vector3, w: WeaponDef, remote: boolean, direct: Hit, mul = 1): void {
    audio.play(w.id === 'void' ? 'void-boom' : 'explosion', { at, vol: Math.min(1.3, w.splash / 2.4) });
    const grape = w.id === 'grape' || w.id === 'grapelet';
    this.vfx.explosion(at, w.splash, w.id === 'fizz' ? { tint: new THREE.Color(1.1, 0.85, 0.9), debrisColors: [0xd8202a, 0xe8e8e8, 0x9aa0a6] }
      : grape ? { tint: new THREE.Color(0.95, 0.45, 1.3), debrisColors: [0x4a1468, 0x6a2a8a, 0x3a8a2a] }
      : w.id === 'void' ? { tint: new THREE.Color(0.55, 0.2, 1.3), debrisColors: [0x14081e, 0x3a1460, 0x8a3aff] } : {});
    if (grape) this.particles.emit('juice', at, 30, new THREE.Vector3(0, 2.5, 0), 1.4);
    this.hooks.shake(at);
    this.hooks.onExplosion?.(at, w.splash, w.damage * mul, remote);
    if (direct.what.k === 'terrain' || direct.what.k === 'collider') this.scorchDecal(at, direct.normal);

    const R = w.splash;
    const dmg = w.damage * mul;
    const falloff = (d: number) => Math.max(0, 1 - d / R);
    if (!remote || w.id === 'fizz') {
      const selfDmg = w.id === 'fizz' ? w.damage * 0.5 : 0; // your own rockets never hurt you
      this.hooks.blastSelf?.(at, w.splash, w.impulse, selfDmg, w.id);
    }
    for (const e of this.hooks.enemies?.() ?? []) {
      if (!e.alive || (direct.what.k === 'enemy' && direct.what.e === e)) continue;
      const d = e.center.distanceTo(at);
      if (d > R + e.radius) continue;
      const f = Math.max(0.15, 1 - Math.max(0, d - e.radius) / R);
      const killed = e.hit(dmg * f, e.center.clone().sub(at).setY(0.6).normalize(), { splash: true, remote, weapon: w.id, impulse: w.impulse * f });
      if (!remote) { this.damageNumber(e.center.clone(), e.lastDealt ?? dmg * f, killed); this.hooks.hitMarker(killed); }
    }
    // Direct target always takes full damage
    this.applyHit(direct.what, direct.point, direct.normal, new THREE.Vector3(0, -1, 0), dmg, w, remote);
    for (const c of [...this.creatures.list]) {
      const d = c.pos.distanceTo(at);
      if (d < R && !(direct.what.k === 'creature' && direct.what.c === c)) this.hitCreature(c, dmg * falloff(d), c.pos.clone().sub(at).setY(0.4).normalize(), c.pos, remote);
      else if (d < R * 3 && c instanceof Cricket) c.scare();
    }
    for (const can of this.range.cans) {
      const d = can.pos.distanceTo(at);
      if (d < R * 1.4) this.range.hitCan(can, can.pos.clone().sub(at).normalize().setY(0.6).normalize(), w.impulse * falloff(d / 1.4), can.pos.clone().addScaledVector(at.clone().sub(can.pos).normalize(), 0.15));
    }
    const ds = this.range.dummyShape;
    const dd = Math.hypot(ds.x - at.x, ds.z - at.z);
    if (dd < R && direct.what.k !== 'dummy') {
      const dd2 = dmg * falloff(dd);
      const dealt = this.range.hitDummy(dd2, new THREE.Vector3(ds.x - at.x, 0, ds.z - at.z).normalize());
      if (dealt > 0 && !remote) { this.damageNumber(new THREE.Vector3(ds.x, ds.y1, ds.z), dealt, this.range.dummy.hp <= 0); this.hooks.hitMarker(this.range.dummy.hp <= 0); }
    }
    for (const it of this.world.interactablesNear(at, R)) {
      if (it.kind === 'dandelion') { this.particles.emit('pappus', it.pos.clone().add(new THREE.Vector3(0, 1.5, 0)), 30); this.world.consume(it); }
      else if (it.kind === 'mushroom' || it.kind === 'puffball') this.damageInteractable(it.id, dmg * falloff(it.pos.distanceTo(at)), it.pos, remote);
    }
    for (const head of this.world.chunks.sunflowerHeadsNear(at.x, at.z, [])) if (head.pos.distanceTo(at) < R * 1.5) this.wobble(head.head);
    for (const mi of this.mines) if (mi.pos.distanceTo(at) < R && (mi.fuse < 0 || mi.fuse > 0.15)) mi.fuse = 0.15; // chain reaction
    if (!remote) {
      for (const rt of this.hooks.remoteTargets()) {
        const d = rt.center.distanceTo(at);
        if (d < R + rt.radius && !(direct.what.k === 'remote' && direct.what.id === rt.id)) {
          this.hooks.hitRemote(rt.id, dmg * falloff(Math.max(0, d - rt.radius)), rt.center.clone().sub(at).normalize(), w.id);
        }
      }
    }
  }

  /** Damage/knockback for the local player from an explosion (used by self-splash and future PvP). */
  splashAt(at: THREE.Vector3, target: THREE.Vector3, w: WeaponDef): number {
    const d = at.distanceTo(target);
    return d < w.splash ? w.damage * Math.max(0, 1 - d / w.splash) : 0;
  }

  private placeTracer(mesh: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3, width: number): void {
    const len = Math.max(1e-3, from.distanceTo(to));
    mesh.position.copy(from);
    mesh.lookAt(to);
    mesh.scale.set(width, width, len);
  }

  private wobble(obj: THREE.Object3D): void {
    if (this.wobbles.some((w) => w.obj === obj)) return;
    this.wobbles.push({ obj, t: 0, base: obj.rotation.clone() });
  }

  private decal(point: THREE.Vector3, normal: THREE.Vector3): void {
    const m = new THREE.Matrix4().compose(point.clone().addScaledVector(normal, 0.01),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal), new THREE.Vector3(1, 1, 1).multiplyScalar(0.7 + Math.random() * 0.6));
    this.holes.setMatrixAt(this.holeIdx, m);
    this.holeIdx = (this.holeIdx + 1) % 200;
    this.holes.count = Math.max(this.holes.count, this.holeIdx === 0 ? 200 : this.holeIdx);
    this.holes.instanceMatrix.needsUpdate = true;
  }

  private scorchDecal(point: THREE.Vector3, normal: THREE.Vector3): void {
    const m = new THREE.Matrix4().compose(point.clone().addScaledVector(normal, 0.02),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal), new THREE.Vector3(1, 1, 1).multiplyScalar(0.9 + Math.random() * 0.3));
    this.scorch.setMatrixAt(this.scorchIdx, m);
    this.scorchIdx = (this.scorchIdx + 1) % 24;
    this.scorch.count = Math.max(this.scorch.count, this.scorchIdx === 0 ? 24 : this.scorchIdx);
    this.scorch.instanceMatrix.needsUpdate = true;
  }
}

function hitKey(what: HitKind): unknown {
  switch (what.k) {
    case 'creature': return what.c;
    case 'can': return what.can;
    case 'dummy': return 'dummy';
    case 'remote': return what.id;
    case 'head': return what.head;
    case 'clock': return what.it;
    case 'enemy': return what.e.key;
    default: return null;
  }
}

let burrGeo: THREE.BufferGeometry | null = null;
/** A spiky seed burr: a lumpy core studded with hooked spines. */
function burrGeometry(): THREE.BufferGeometry {
  if (burrGeo) return burrGeo;
  const parts: THREE.BufferGeometry[] = [];
  const core = new THREE.IcosahedronGeometry(0.085, 2);
  const pos = core.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(pos, i);
    v.multiplyScalar(1 + Math.sin(v.x * 80) * Math.sin(v.y * 70) * Math.sin(v.z * 90) * 0.08);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  core.computeVertexNormals();
  parts.push(core.toNonIndexed());
  const spine = new THREE.ConeGeometry(0.008, 0.07, 5).translate(0, 0.035 + 0.075, 0).toNonIndexed();
  const N = 60;
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = i * 2.39996;
    const n = new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r);
    const g = spine.clone();
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n));
    parts.push(g);
  }
  for (const g of parts) { g.deleteAttribute('uv'); }
  burrGeo = mergeGeometries(parts)!;
  return burrGeo;
}

const burrMaterial = new THREE.MeshStandardMaterial({ color: 0x6b5a2e, roughness: 0.75 });

let beeParts: { body: THREE.BufferGeometry; wing: THREE.BufferGeometry; mat: THREE.Material; wingMat: THREE.Material } | null = null;
/** A chunky bumblebee: striped fuzzy body plus two flapping wings (children 1 and 2). */
function makeBee(): THREE.Group {
  if (!beeParts) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 16;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#f2b81c';
    ctx.fillRect(0, 0, 64, 16);
    ctx.fillStyle = '#1a140c';
    for (const x of [0, 22, 40, 56]) ctx.fillRect(x, 0, x === 0 ? 10 : 8, 16);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const body = new THREE.SphereGeometry(0.06, 16, 12).scale(0.85, 0.85, 1.35);
    // Map stripes along the body length (z)
    const uv = body.attributes.uv, p = body.attributes.position;
    for (let i = 0; i < p.count; i++) uv.setXY(i, 1 - (p.getZ(i) / 0.081 + 1) / 2, 0.5);
    const wing = new THREE.PlaneGeometry(0.09, 0.05).translate(0.045, 0, 0).rotateX(-Math.PI / 2);
    beeParts = {
      body,
      wing,
      mat: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 }),
      wingMat: new THREE.MeshPhysicalMaterial({ color: 0xe8f4ff, transparent: true, opacity: 0.45, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false, iridescence: 0.6 }),
    };
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(beeParts.body, beeParts.mat));
  for (const s of [1, -1]) {
    const w = new THREE.Mesh(beeParts.wing, beeParts.wingMat);
    w.position.set(0, 0.04, 0.01);
    w.scale.x = s;
    g.add(w);
  }
  g.scale.setScalar(1.4);
  return g;
}

let jarParts: { glass: THREE.Material; lid: THREE.Material; honey: THREE.Material } | null = null;
function makeThrownJar(): THREE.Group {
  jarParts ??= {
    glass: new THREE.MeshPhysicalMaterial({ color: 0xfff4d8, transparent: true, opacity: 0.4, roughness: 0.05, clearcoat: 1, depthWrite: false }),
    lid: new THREE.MeshStandardMaterial({ color: 0xd04a3a, roughness: 0.5 }),
    honey: new THREE.MeshStandardMaterial({ color: 0xe09a1a, roughness: 0.25 }),
  };
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.11, 14), jarParts.glass));
  const h = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.044, 0.05, 12), jarParts.honey);
  h.position.y = -0.03;
  g.add(h);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.022, 14), jarParts.lid);
  lid.position.y = 0.065;
  g.add(lid);
  return g;
}

/** The Void Orb projectile: a black core wrapped in violet light. */
function makeVoidOrb(): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.SphereGeometry(0.09, 20, 14), new THREE.MeshBasicMaterial({ color: 0x050208 })));
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.5, 3.6), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
  g.add(halo);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.012, 6, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.8, 4.5) }));
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  const light = new THREE.PointLight(0x9a4aff, 3, 5, 2);
  g.add(light);
  return g;
}

/** Black hole: [0] event horizon, [1] swirling accretion disk, [2] violet glow. */
function makeSingularity(): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.SphereGeometry(0.35, 24, 16), new THREE.MeshBasicMaterial({ color: 0x000000 })));
  const disk = new THREE.Mesh(new THREE.RingGeometry(0.4, 1.1, 48, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec2 vP;
      void main(){
        float r = length(vP); float a = atan(vP.y, vP.x);
        float sw = 0.5 + 0.5 * sin(a * 3.0 + r * 14.0);
        float fall = smoothstep(1.1, 0.45, r) * smoothstep(0.38, 0.5, r);
        vec3 c = mix(vec3(0.5, 0.15, 1.4), vec3(2.2, 1.2, 3.2), sw * smoothstep(0.8, 0.45, r));
        gl_FragColor = vec4(c * fall * (0.4 + sw * 0.6), 1.0);
      }`,
  }));
  disk.rotation.x = -Math.PI / 2 + 0.35;
  g.add(disk);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.3, 2), transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false }));
  g.add(halo);
  g.add(new THREE.PointLight(0x8a3aff, 8, 9, 1.8));
  return g;
}
