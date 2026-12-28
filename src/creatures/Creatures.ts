import * as THREE from 'three';
import { HamsterModel } from '../game/HamsterModel';
import { moveBody, type Body } from '../game/Physics';
import type { World } from '../world/World';
import {
  makeButterfly, makeCricket, makeLadybug, makeRat, setRatAlertGlow, setRatFurLod, sharedGeometries,
  type ButterflyParts, type ButterflySpecies, type CricketParts, type LadybugParts, type RatParts,
} from './models';

// Held crickets reuse the cricket model.
HamsterModel.cricketFactory = () => makeCricket().root;

export type CreatureKind = 'cricket' | 'ladybug' | 'butterfly' | 'rat';

/** What creatures can see of the world and the player. Built by Game every tick. */
export interface CreatureEnv {
  world: World;
  playerPos: THREE.Vector3;
  playerSpeed: number;
  playerPouch: number;
  /** 0..1 — how hidden the player is (tall grass, standing still). */
  concealment: number;
  playerGlowing: boolean;
  playerSafe: boolean;
  isNight: boolean;
  light: number;
  /** Loose seeds rats can smell. */
  seeds: () => { id: string; pos: THREE.Vector3 }[];
  claimSeed: (id: string) => boolean;
  events: CreatureEvents;
}

export interface CreatureEvents {
  cricketCaught(c: Cricket): void;
  butterflySeen(species: ButterflySpecies): void;
  ratNoticed(r: Rat): void;
  ratContact(r: Rat): void;
}

let nextId = 1;
const tmp = new THREE.Vector3();
const flatDist = (a: THREE.Vector3, b: THREE.Vector3) => Math.hypot(a.x - b.x, a.z - b.z);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const turnToward = (cur: number, target: number, max: number) => cur + Math.max(-max, Math.min(max, wrap(target - cur)));

export abstract class Creature {
  readonly id = `c${nextId++}`;
  abstract readonly kind: CreatureKind;
  readonly root = new THREE.Group();
  readonly pos = new THREE.Vector3();
  yaw = Math.random() * Math.PI * 2;
  dead = false;
  protected t = Math.random() * 10;

  abstract update(dt: number, env: CreatureEnv): void;

  protected sync(): void {
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        if (!sharedGeometries.has(m.geometry)) m.geometry.dispose();
        (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose());
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Cricket — skittish prey. Hops away when you get close; pounce to catch.
// ---------------------------------------------------------------------------

export class Cricket extends Creature {
  readonly kind = 'cricket';
  private readonly parts: CricketParts;
  private hop: { from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number; h: number } | null = null;
  private rest = 1 + Math.random() * 4;

  constructor(pos: THREE.Vector3) {
    super();
    this.parts = makeCricket();
    this.root.add(this.parts.root);
    this.pos.copy(pos);
    this.sync();
  }

  get airborne(): boolean {
    return this.hop !== null;
  }

  /** Something loud happened nearby — hop away immediately. */
  scare(): void {
    this.rest = -10;
  }

  update(dt: number, env: CreatureEnv): void {
    this.t += dt;
    const w = env.world;
    const d = flatDist(this.pos, env.playerPos);
    if (this.hop) {
      const h = this.hop;
      h.t += dt / h.dur;
      const k = Math.min(1, h.t);
      this.pos.lerpVectors(h.from, h.to, k);
      this.pos.y += Math.sin(k * Math.PI) * h.h;
      const ext = Math.sin(Math.min(1, k * 2.5) * Math.PI);
      for (const leg of this.parts.hindLegs) leg.rotation.x = -ext * 0.9;
      if (h.t >= 1) {
        this.hop = null;
        this.rest = 0.25 + Math.random() * 0.4;
      }
    } else {
      this.rest -= dt;
      const scared = d < (env.playerSpeed > 3 ? 3 : 2.2) || this.rest < -9;
      if ((scared && this.rest <= 0) || this.rest < -4 - Math.random() * 4) {
        let ang = scared ? Math.atan2(this.pos.x - env.playerPos.x, this.pos.z - env.playerPos.z) + (Math.random() - 0.5) * 1.4 : Math.random() * Math.PI * 2;
        let dist = scared ? 1.3 + Math.random() * 1.2 : 0.4 + Math.random() * 0.6;
        for (let tries = 0; tries < 6; tries++) {
          tmp.set(this.pos.x + Math.sin(ang) * dist, 0, this.pos.z + Math.cos(ang) * dist);
          if (!w.isBlocked(tmp.x, tmp.z) && w.terrain.waterDepth(tmp.x, tmp.z) < 0) break;
          ang += 1.1;
          dist *= 0.8;
        }
        tmp.y = w.groundAt(tmp.x, tmp.z);
        this.yaw = ang;
        this.hop = { from: this.pos.clone(), to: tmp.clone(), t: 0, dur: 0.35 + dist * 0.08, h: 0.35 + dist * 0.25 };
      } else {
        this.pos.y = w.groundAt(this.pos.x, this.pos.z);
        for (const leg of this.parts.hindLegs) leg.rotation.x *= 0.8;
      }
    }
    this.parts.antennae.rotation.y = Math.sin(this.t * 3) * 0.15;
    this.parts.antennae.rotation.x = Math.sin(this.t * 2.3) * 0.1;
    this.sync();

    if (d < 0.42 && Math.abs(this.pos.y - env.playerPos.y) < 0.45) {
      this.dead = true;
      env.events.cricketCaught(this);
    }
  }
}

// ---------------------------------------------------------------------------
// Ladybug — slow crawler. Sniff it (E) and it opens its wings and flies away.
// ---------------------------------------------------------------------------

export class Ladybug extends Creature {
  readonly kind = 'ladybug';
  private readonly parts: LadybugParts;
  private flying = 0;
  private flyDir = new THREE.Vector3();
  private turn = 0;

  constructor(pos: THREE.Vector3) {
    super();
    this.parts = makeLadybug(nextId * 13);
    this.root.add(this.parts.root);
    this.pos.copy(pos);
    this.sync();
  }

  get befriendable(): boolean {
    return this.flying === 0;
  }

  flyAway(from: THREE.Vector3): void {
    this.flying = 0.001;
    this.flyDir.set(this.pos.x - from.x, 0, this.pos.z - from.z).normalize();
    this.parts.wings.forEach((w) => (w.visible = true));
  }

  update(dt: number, env: CreatureEnv): void {
    this.t += dt;
    if (this.flying > 0) {
      this.flying += dt;
      const open = Math.min(1, this.flying * 3);
      this.parts.elytra.forEach((e, i) => (e.rotation.z = (i === 0 ? -1 : 1) * open * 0.9));
      this.parts.wings.forEach((w, i) => (w.rotation.z = (i === 0 ? 1 : -1) * Math.sin(this.t * 60) * 0.5));
      if (this.flying > 0.4) {
        this.pos.addScaledVector(this.flyDir, dt * 1.5);
        this.pos.y += dt * 1.1;
      }
      if (this.flying > 4) this.dead = true;
    } else {
      this.turn += (Math.random() - 0.5) * dt * 4;
      this.turn *= 0.98;
      this.yaw += this.turn * dt;
      const nx = this.pos.x + Math.sin(this.yaw) * 0.16 * dt, nz = this.pos.z + Math.cos(this.yaw) * 0.16 * dt;
      if (env.world.terrain.waterDepth(nx, nz) > -0.05) this.yaw += Math.PI * 0.5;
      else { this.pos.x = nx; this.pos.z = nz; }
      this.pos.y = env.world.groundAt(this.pos.x, this.pos.z);
    }
    this.sync();
  }
}

// ---------------------------------------------------------------------------
// Butterfly — daytime ambience, a journal entry when you get close.
// ---------------------------------------------------------------------------

export class Butterfly extends Creature {
  readonly kind = 'butterfly';
  private readonly parts: ButterflyParts;
  private target = new THREE.Vector3();
  private landed = 0;
  private seen = false;
  private readonly anchor: THREE.Vector3;
  private leaving = false;

  constructor(pos: THREE.Vector3, readonly species: ButterflySpecies) {
    super();
    this.parts = makeButterfly(species);
    this.root.add(this.parts.root);
    this.pos.copy(pos);
    this.anchor = pos.clone();
    this.pickTarget(null);
    this.sync();
  }

  scatter(): void {
    this.landed = 0;
    this.target.set(this.pos.x + (Math.random() - 0.5) * 12, this.pos.y + 3, this.pos.z + (Math.random() - 0.5) * 12);
  }

  private pickTarget(world: World | null): void {
    const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * 6;
    this.target.set(this.anchor.x + Math.cos(a) * r, 0, this.anchor.z + Math.sin(a) * r);
    const g = world ? world.groundAt(this.target.x, this.target.z) : this.anchor.y;
    this.target.y = g + 0.8 + Math.random() * 2.2;
  }

  update(dt: number, env: CreatureEnv): void {
    this.t += dt;
    if (!this.seen && this.pos.distanceTo(env.playerPos) < 2.5) {
      this.seen = true;
      env.events.butterflySeen(this.species);
    }
    if (env.light < 0.3) this.leaving = true;
    let flap: number;
    if (this.landed > 0) {
      this.landed -= dt;
      flap = 0.35 + Math.sin(this.t * 2) * 0.35;
      if (this.landed <= 0 || this.pos.distanceTo(env.playerPos) < 0.9) {
        this.landed = 0;
        this.pickTarget(env.world);
      }
    } else {
      if (this.leaving) this.target.set(this.pos.x + 5, this.pos.y + 3, this.pos.z + 5);
      tmp.copy(this.target).sub(this.pos);
      const dist = tmp.length();
      if (dist < 0.3) {
        if (Math.random() < 0.3) {
          this.landed = 3 + Math.random() * 4;
          this.pos.y = env.world.groundAt(this.pos.x, this.pos.z) + 0.05;
        } else this.pickTarget(env.world);
      }
      tmp.normalize();
      this.yaw = turnToward(this.yaw, Math.atan2(tmp.x, tmp.z), dt * 3);
      this.pos.x += Math.sin(this.yaw) * dt * 1.3;
      this.pos.z += Math.cos(this.yaw) * dt * 1.3;
      this.pos.y += (tmp.y * 1.2 + Math.sin(this.t * 7) * 0.8) * dt;
      flap = Math.sin(this.t * 22) * 0.9;
      if (this.leaving && this.pos.y > env.playerPos.y + 15) this.dead = true;
    }
    this.parts.wings[0].rotation.z = -flap;
    this.parts.wings[1].rotation.z = flap;
    this.sync();
    this.root.position.y += this.landed > 0 ? 0 : Math.sin(this.t * 22) * 0.02;
  }
}

// ---------------------------------------------------------------------------
// Rat — the antagonist. Sniffs out loose seeds, hunts hamsters with full cheeks.
// ---------------------------------------------------------------------------

type RatState = 'wander' | 'alert' | 'chase' | 'flee' | 'gotoSeed' | 'eatSeed';

export class Rat extends Creature {
  readonly kind = 'rat';
  private readonly parts: RatParts;
  readonly body: Body;
  state: RatState = 'wander';
  private stateT = 0;
  private wanderTarget = new THREE.Vector3();
  private cooldown = 0;
  private seedTarget: { id: string; pos: THREE.Vector3 } | null = null;
  private stuck = 0;
  private sitUp = 0;
  hp = 120;
  private hitFlash = 0;
  private alertGlow = 0;

  constructor(pos: THREE.Vector3) {
    super();
    this.parts = makeRat();
    this.root.add(this.parts.root);
    this.pos.copy(pos);
    this.body = { pos: this.pos, vel: new THREE.Vector3(), radius: 0.28, height: 0.4, grounded: true };
    this.wanderTarget.copy(pos);
    this.sync();
  }

  get hunting(): boolean {
    return this.state === 'chase' || this.state === 'alert';
  }

  private setState(s: RatState): void {
    this.state = s;
    this.stateT = 0;
  }

  /** Hit by a projectile or rammed. Returns true if this knocked the rat out of the fight. */
  hit(damage: number, dir: THREE.Vector3): boolean {
    this.hp -= damage;
    this.body.vel.addScaledVector(dir, 4);
    this.body.vel.y = 2.5;
    this.body.grounded = false;
    this.hitFlash = 0.15;
    if (this.hp <= 0) {
      this.scurryOff(30);
      this.cooldown = 999;
      setTimeout(() => (this.dead = true), 3000);
      return true;
    }
    this.scurryOff(3);
    return false;
  }

  /** Called by Game after a contact so the rat runs off. */
  scurryOff(seconds: number): void {
    this.setState('flee');
    this.stateT = -seconds;
    this.cooldown = 10;
  }

  update(dt: number, env: CreatureEnv): void {
    this.t += dt;
    this.stateT += dt;
    this.cooldown -= dt;
    const w = env.world;
    const d = flatDist(this.pos, env.playerPos);
    setRatFurLod(this.parts, d);
    const detect = (env.isNight ? 14 : 9.5) * (1 - 0.7 * env.concealment) * (env.playerPouch > 0 ? 1.2 : 0.8);
    let speed = 0;
    let goal: THREE.Vector3 | null = null;

    // Glowing hamsters are terrifying.
    if (env.playerGlowing && d < 7 && this.state !== 'flee') this.scurryOff(4);

    // Seeds on the ground beat everything except an ongoing chase that's about to succeed.
    if (this.state !== 'flee' && this.state !== 'eatSeed' && !(this.state === 'chase' && d < 1.5)) {
      const seeds = env.seeds();
      let best: { id: string; pos: THREE.Vector3 } | null = null, bd = 9;
      for (const s of seeds) {
        const sd = flatDist(this.pos, s.pos);
        if (sd < bd) { bd = sd; best = s; }
      }
      if (best && (this.state !== 'chase' || bd < d * 1.2)) {
        this.seedTarget = best;
        if (this.state !== 'gotoSeed') this.setState('gotoSeed');
      }
    }

    switch (this.state) {
      case 'wander': {
        speed = 0.9;
        if (flatDist(this.pos, this.wanderTarget) < 0.6 || this.stateT > 12) {
          const a = Math.random() * Math.PI * 2;
          this.wanderTarget.set(this.pos.x + Math.cos(a) * 8, 0, this.pos.z + Math.sin(a) * 8);
          this.stateT = 0;
        }
        goal = this.wanderTarget;
        if (Math.sin(this.t * 0.7) > 0.7) speed = 0; // pause to sniff
        if (this.cooldown <= 0 && !env.playerSafe && d < detect) {
          this.setState('alert');
          env.events.ratNoticed(this);
        }
        break;
      }
      case 'alert':
        this.yaw = turnToward(this.yaw, Math.atan2(env.playerPos.x - this.pos.x, env.playerPos.z - this.pos.z), dt * 6);
        if (this.stateT > 0.8) this.setState('chase');
        break;
      case 'chase':
        speed = env.isNight ? 3.8 : 3.5;
        goal = env.playerPos;
        if (env.playerSafe || d > detect * 1.9 || this.stateT > 14) {
          this.setState('wander');
          this.cooldown = 6;
        } else if (d < 0.5 && Math.abs(this.pos.y - env.playerPos.y) < 0.5) {
          env.events.ratContact(this);
        }
        break;
      case 'flee':
        speed = 3.2;
        goal = tmp.set(this.pos.x * 2 - env.playerPos.x, 0, this.pos.z * 2 - env.playerPos.z).clone();
        if (this.stateT > 4) this.setState('wander');
        break;
      case 'gotoSeed':
        if (!this.seedTarget) { this.setState('wander'); break; }
        speed = 2;
        goal = this.seedTarget.pos;
        if (flatDist(this.pos, this.seedTarget.pos) < 0.35) {
          if (env.claimSeed(this.seedTarget.id)) this.setState('eatSeed');
          else this.setState('wander');
          this.seedTarget = null;
        }
        break;
      case 'eatSeed':
        if (this.stateT > 2.5) this.setState('wander');
        break;
    }

    // Steering + physics
    const v = this.body.vel;
    if (goal && speed > 0) {
      const want = Math.atan2(goal.x - this.pos.x, goal.z - this.pos.z) + (this.stuck > 0 ? 1.2 : 0);
      this.yaw = turnToward(this.yaw, want, dt * 7);
      const k = 1 - Math.exp(-8 * dt);
      v.x += (Math.sin(this.yaw) * speed - v.x) * k;
      v.z += (Math.cos(this.yaw) * speed - v.z) * k;
    } else {
      v.x *= 0.8;
      v.z *= 0.8;
    }
    // Rats keep away from the hamster's home clearing.
    const hx = this.pos.x - w.terrain.homeX, hz = this.pos.z - w.terrain.homeZ, hd = Math.hypot(hx, hz);
    if (hd < 16) { v.x += (hx / hd) * 6 * dt; v.z += (hz / hd) * 6 * dt; }
    const before = Math.hypot(v.x, v.z);
    moveBody(this.body, dt, w.collidersNear(this.pos.x, this.pos.z), w, 0.2, 14);
    this.stuck = speed > 1 && Math.hypot(v.x, v.z) < before * 0.3 ? 0.6 : Math.max(0, this.stuck - dt);

    // Animation
    const spd = Math.hypot(v.x, v.z);
    this.sitUp += ((this.state === 'eatSeed' || this.state === 'alert' ? 1 : 0) - this.sitUp) * (1 - Math.exp(-8 * dt));
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    const seen = this.state === 'alert' || this.state === 'chase';
    this.alertGlow += ((seen ? 1 : 0) - this.alertGlow) * (1 - Math.exp(-(seen ? 6 : 1.5) * dt));
    setRatAlertGlow(this.parts, this.alertGlow);
    this.parts.body.rotation.x = -this.sitUp * 0.55;
    this.parts.body.rotation.z = this.hitFlash > 0 ? Math.sin(this.t * 60) * 0.25 : 0;
    this.parts.body.position.y = Math.abs(Math.sin(this.t * spd * 3.2)) * 0.03 * Math.min(1, spd) + this.sitUp * 0.05;
    this.parts.head.rotation.x = Math.sin(this.t * 9) * 0.05 * (spd < 0.3 ? 1 : 0) + this.sitUp * 0.4;
    this.parts.head.rotation.y = this.state === 'wander' && spd < 0.3 ? Math.sin(this.t * 1.7) * 0.4 : 0;
    this.parts.paws.forEach((p, i) => (p.position.z = [0.16, 0.16, -0.2, -0.2][i] + Math.sin(this.t * spd * 6 + (i % 3 === 0 ? 0 : Math.PI)) * 0.06 * Math.min(1, spd)));
    this.parts.tail.forEach((seg, i) => {
      seg.rotation.y = Math.sin(this.t * (2 + spd) - i * 0.5) * (0.12 + spd * 0.02);
      seg.rotation.x = i === 0 ? 0.25 : 0.06;
    });
    this.sync();
  }
}

// ---------------------------------------------------------------------------

export class CreatureManager {
  readonly list: Creature[] = [];
  private spawnTimer = 0;
  private readonly root = new THREE.Group();

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
  }

  private count(kind: CreatureKind): number {
    return this.list.filter((c) => c.kind === kind).length;
  }

  private add(c: Creature): void {
    this.list.push(c);
    this.root.add(c.root);
  }

  private spot(env: CreatureEnv, minR: number, maxR: number, needGrass: boolean): THREE.Vector3 | null {
    const w = env.world;
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, r = minR + Math.random() * (maxR - minR);
      const x = env.playerPos.x + Math.cos(a) * r, z = env.playerPos.z + Math.sin(a) * r;
      if (!w.chunks.isLoaded(x, z) || w.terrain.waterDepth(x, z) > -0.1) continue;
      if (needGrass && w.terrain.meadow(x, z) < 0.3) continue;
      return new THREE.Vector3(x, w.groundAt(x, z), z);
    }
    return null;
  }

  update(dt: number, env: CreatureEnv): void {
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 0.8;
      const day = env.light > 0.5;
      if (this.count('cricket') < (env.isNight ? 8 : 5)) {
        const p = this.spot(env, 8, 32, true);
        if (p) this.add(new Cricket(p));
      }
      if (this.count('ladybug') < (day ? 4 : 1)) {
        const p = this.spot(env, 6, 26, true);
        if (p) this.add(new Ladybug(p));
      }
      if (day && this.count('butterfly') < 5) {
        const p = this.spot(env, 10, 30, true);
        if (p) {
          p.y += 1.5;
          const species: ButterflySpecies[] = ['monarch', 'white', 'blue'];
          this.add(new Butterfly(p, species[Math.floor(Math.random() * (Math.random() < 0.2 ? 3 : 2))]));
        }
      }
      if (this.count('rat') < (env.isNight ? 2 : 1)) {
        const p = this.spot(env, 30, 45, false);
        const w = env.world;
        if (p && Math.hypot(p.x - w.terrain.homeX, p.z - w.terrain.homeZ) > 35) this.add(new Rat(p));
      }
    }
    for (const c of this.list) {
      c.update(dt, env);
      if (flatDist(c.pos, env.playerPos) > 80) c.dead = true;
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (this.list[i].dead) {
        this.list[i].dispose();
        this.list.splice(i, 1);
      }
    }
  }

  nearest<T extends Creature>(kind: CreatureKind, pos: THREE.Vector3, maxDist: number): T | null {
    let best: Creature | null = null, bd = maxDist;
    for (const c of this.list) {
      if (c.kind !== kind || c.dead) continue;
      const d = c.pos.distanceTo(pos);
      if (d < bd) { bd = d; best = c; }
    }
    return best as T | null;
  }

  get huntingRat(): Rat | null {
    return (this.list.find((c) => c instanceof Rat && c.hunting) as Rat | undefined) ?? null;
  }
}
