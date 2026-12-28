import * as THREE from 'three';
import { moveBody, type Body, type Collider, type PhysicsWorld } from '../game/Physics';
import type { Terrain } from '../world/Terrain';
import { BallModel } from './BallModel';
import { BALL, PRIMARIES, WEAPONS, type PrimaryId, type WeaponId } from './weapons';
import { BALLS, type BallId, type BallStats } from './balls';

const R = BALL.radius;

export interface BallInput {
  /** World-space desired direction (length ≤ 1). */
  dirX: number;
  dirZ: number;
  boost: boolean;
  jump: boolean;
  fire: boolean;
  altFire: boolean;
  /** Drop a burr mine. */
  mine?: boolean;
  /** Pick a primary weapon by index (0-based), or -1. */
  select?: number;
  /** Cycle to the next primary. */
  cycle?: boolean;
  /** Cheese Car only: W/S throttle (-1..1), A/D steer (-1..1), E held = drift, and the camera's yaw (steers). */
  throttle?: number;
  steer?: number;
  drift?: boolean;
  camYaw?: number;
}

export interface Shot {
  weapon: WeaponId;
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  /** Pea railgun charge 0..1. */
  charge?: number;
}

/**
 * The player's Battle Ball: momentum-based rolling physics (slopes, bounces,
 * floats on water) plus weapon state (heat, cooldowns). Owns its BallModel.
 */
export class BattleBall {
  readonly model: BallModel;
  readonly body: Body = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), radius: R * 0.92, height: R * 2, grounded: true };
  readonly roll = new THREE.Quaternion();
  active = false;
  /** 0..1 deploy animation. */
  deploy = 0;
  aimYaw = 0;
  readonly aimPitch: [number, number] = [0, 0];
  heat = 0;
  overheated = 0;
  variant: BallId = 'classic';
  stats: BallStats = { ...BALLS.classic.stats };
  armor: number = BALL.armor;
  mortarCooldown = 0;
  burrCooldown = 0;
  weapon: PrimaryId = 'seed';
  /** Pea railgun charge 0..1 while LMB is held. */
  charge = 0;
  /** Seconds until the freshly-selected weapon can fire. */
  switching = 0;
  private prevFire = false;
  /** Power-ups: fire-interval multiplier and no-heat mode. */
  rateMul = 1;
  noHeat = false;
  boostCooldown = 0;
  private fireTimer = 0;
  private barrel = 0;
  private lastDamage = 99;
  /** Cheese Car: which way the nose points, how hard it's drifting (-1..1), and drift state. */
  heading = 0;
  drift = 0;
  steerShown = 0;
  driftTime = 0;
  /** Which way the current drift turns (+1 right, -1 left, 0 = not drifting). */
  private driftDir = 0;
  /** Seconds left of reduced grip after a drift. */
  private regrip = 0;
  /** Set for one step when a long drift ends: a mini-turbo. */
  driftBoost = false;
  private turboT = 0;
  get isCar(): boolean { return this.variant === 'cheese'; }
  /** Strongest wall/obstacle impact this step (for ramming effects). */
  lastImpact: { speed: number; normal: THREE.Vector3 } | null = null;
  private readonly floatWorld: PhysicsWorld;

  /**
   * `flatAt`: the built floor of an off-map area (the Deep Forest, the Arena, the Backrooms…) if
   * there is one here. Those places sit far from the real landscape, so the car must not feel the
   * hills and water that would be underneath them.
   */
  constructor(private readonly terrain: Terrain, accent: number, private readonly flatAt: (x: number, z: number) => number | null = () => null) {
    this.model = new BallModel(accent);
    // Balls float: water acts like ground slightly below the surface, and nothing is "too deep".
    this.floatWorld = {
      groundAt: (x, z) => this.flatAt(x, z) ?? Math.max(terrain.heightAt(x, z), terrain.waterLevel - 0.42),
      isBlocked: () => false,
    };
  }

  get center(): THREE.Vector3 {
    return this.body.pos.clone().add(new THREE.Vector3(0, R, 0));
  }

  get speed(): number {
    return Math.hypot(this.body.vel.x, this.body.vel.z);
  }

  enter(feet: THREE.Vector3, vel: THREE.Vector3): void {
    this.active = true;
    this.body.pos.copy(feet);
    this.body.vel.copy(vel);
    if (Math.hypot(vel.x, vel.z) > 0.5) this.heading = Math.atan2(vel.x, vel.z);
    this.drift = 0;
    this.driftTime = 0;
    this.armor = Math.max(this.armor, this.stats.armor * 0.5);
  }

  exit(): void {
    this.active = false;
  }

  takeDamage(dmg: number): number {
    this.lastDamage = 0;
    const absorbed = Math.min(this.armor, dmg);
    this.armor -= absorbed;
    return dmg - absorbed;
  }

  step(dt: number, input: BallInput, colliders: readonly Collider[]): Shot[] {
    this.deploy = Math.min(1, Math.max(0, this.deploy + (this.active ? dt : -dt) * 3.5));
    this.lastDamage += dt;
    if (this.lastDamage > BALL.armorRegenDelay) this.armor = Math.min(this.stats.armor, this.armor + this.stats.armorRegenRate * dt);
    this.mortarCooldown = Math.max(0, this.mortarCooldown - dt);
    this.burrCooldown = Math.max(0, this.burrCooldown - dt);
    this.switching = Math.max(0, this.switching - dt);
    this.boostCooldown = Math.max(0, this.boostCooldown - dt);
    this.heat = Math.max(0, this.heat - dt * (this.overheated > 0 ? 0.5 : 0.32));
    this.overheated = Math.max(0, this.overheated - dt);
    if (!this.active) { this.charge = 0; this.prevFire = false; return []; }

    const v = this.body.vel;
    let len = Math.hypot(input.dirX, input.dirZ);
    this.driftBoost = false;
    if (this.isCar) len = this.driveCar(dt, input);
    else {
      // Drive
      v.x += input.dirX * this.stats.accel * dt;
      v.z += input.dirZ * this.stats.accel * dt;
    }
    // Roll downhill
    const flat = this.flatAt(this.body.pos.x, this.body.pos.z) !== null;
    if (this.body.grounded && !flat) {
      const n = { x: 0, y: 1, z: 0 };
      this.terrain.normalAt(this.body.pos.x, this.body.pos.z, n);
      v.x += n.x * 14 * 0.8 * dt;
      v.z += n.z * 14 * 0.8 * dt;
    }
    // Rolling resistance; brake harder with no input
    const drag = Math.exp(-(len > 0.1 ? 0.5 : 1.8) * dt * (this.body.grounded ? 1 : 0.2));
    v.x *= drag;
    v.z *= drag;
    const sp = Math.hypot(v.x, v.z);
    this.turboT = Math.max(0, this.turboT - dt);
    const cap = this.stats.maxSpeed * (this.boostCooldown > this.stats.boostCooldown - 0.6 ? 1.8 : this.turboT > 0 ? 1.4 : 1);
    if (sp > cap) { v.x *= cap / sp; v.z *= cap / sp; }
    if (input.boost && this.boostCooldown <= 0) {
      const by = this.isCar ? this.heading : this.aimYaw;
      v.x += Math.sin(by) * this.stats.boostImpulse;
      v.z += Math.cos(by) * this.stats.boostImpulse;
      this.boostCooldown = this.stats.boostCooldown;
    }
    if (input.jump && this.body.grounded) {
      v.y = this.stats.jumpVelocity;
      this.body.grounded = false;
    }
    // Floating: bob on the water surface with extra drag
    const water = this.terrain.waterLevel - this.terrain.heightAt(this.body.pos.x, this.body.pos.z);
    if (water > 0.4 && !flat) {
      v.x *= Math.exp(-0.8 * dt);
      v.z *= Math.exp(-0.8 * dt);
    }

    const bx = v.x, bz = v.z;
    moveBody(this.body, dt, colliders, this.floatWorld, 0.32, 16);
    // Bounce off obstacles (moveBody slides; add some restitution back)
    if (this.body.landed && (this.body.impactSpeed ?? 0) > 2.5 && this.stats.restitution > 0.7) {
      v.y = (this.body.impactSpeed ?? 0) * 0.65; // boing
      this.body.grounded = false;
    }
    const dx = v.x - bx, dz = v.z - bz, dv = Math.hypot(dx, dz);
    this.lastImpact = null;
    if (dv > 0.6) {
      v.x += dx * this.stats.restitution;
      v.z += dz * this.stats.restitution;
      this.lastImpact = { speed: dv, normal: new THREE.Vector3(dx / dv, 0, dz / dv) };
    }

    // Roll the shell: rotate about the axis perpendicular to travel
    const dist = Math.hypot(v.x, v.z) * dt;
    if (dist > 1e-5) {
      const axis = new THREE.Vector3(v.z, 0, -v.x).normalize();
      this.roll.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, dist / R));
    }

    // Weapons
    if (input.select !== undefined && input.select >= 0 && input.select < PRIMARIES.length) this.selectWeapon(PRIMARIES[input.select]);
    if (input.cycle) this.selectWeapon(PRIMARIES[(PRIMARIES.indexOf(this.weapon) + 1) % PRIMARIES.length]);
    const shots: Shot[] = [];
    const ready = this.deploy > 0.9 && this.switching <= 0;
    const w = WEAPONS[this.weapon];
    this.fireTimer -= dt;
    const addHeat = (h: number) => {
      if (this.noHeat) return;
      this.heat += h;
      if (this.heat >= 1) { this.heat = 1; this.overheated = 2.2; }
    };
    const barrelShot = (weapon: WeaponId, charge?: number) => {
      const b = this.barrel;
      this.barrel = 1 - b;
      this.model.shot(b);
      shots.push({ weapon, origin: this.model.muzzleWorld(b, new THREE.Vector3()), dir: new THREE.Vector3(), charge });
    };
    if (w.charge > 0) {
      // Pea railgun: hold to charge, release to fire
      if (input.fire && ready && this.overheated <= 0 && this.fireTimer <= 0) this.charge = Math.min(1, this.charge + dt / (w.charge * this.rateMul));
      else if (this.overheated > 0 || !ready) this.charge = 0;
      if (!input.fire && this.prevFire && this.charge > 0) {
        const c = Math.max(0.08, this.charge);
        this.charge = 0;
        this.fireTimer = w.interval * this.rateMul;
        addHeat(w.heat * (0.5 + c));
        barrelShot('pea', c);
      }
    } else if (input.fire && ready && this.overheated <= 0 && this.fireTimer <= 0) {
      this.fireTimer = w.interval * this.rateMul;
      addHeat(w.heat);
      if (this.weapon === 'scatter') {
        // Both barrels boom together; one shot message, pellets expand in Combat
        this.model.shot(0);
        this.model.shot(1);
        const o = this.model.muzzleWorld(0, new THREE.Vector3()).add(this.model.muzzleWorld(1, new THREE.Vector3())).multiplyScalar(0.5);
        shots.push({ weapon: 'scatter', origin: o, dir: new THREE.Vector3() });
        // Recoil shoves the ball back a little
        this.body.vel.x -= Math.sin(this.aimYaw) * 1.4;
        this.body.vel.z -= Math.cos(this.aimYaw) * 1.4;
      } else barrelShot(this.weapon);
    }
    this.prevFire = input.fire;
    if (input.altFire && this.mortarCooldown <= 0 && this.deploy > 0.9) {
      this.mortarCooldown = WEAPONS.acorn.cooldown * this.rateMul;
      this.model.shot(0);
      this.model.shot(1);
      const o = this.model.muzzleWorld(0, new THREE.Vector3()).add(this.model.muzzleWorld(1, new THREE.Vector3())).multiplyScalar(0.5);
      o.y += 0.15;
      shots.push({ weapon: 'acorn', origin: o, dir: new THREE.Vector3() });
    }
    if (input.mine && this.burrCooldown <= 0 && this.deploy > 0.9) {
      this.burrCooldown = WEAPONS.burr.cooldown * this.rateMul;
      // Drop it just behind the ball
      const sp = this.speed;
      const bx = sp > 0.3 ? -this.body.vel.x / sp : -Math.sin(this.aimYaw);
      const bz = sp > 0.3 ? -this.body.vel.z / sp : -Math.cos(this.aimYaw);
      const o = this.body.pos.clone().add(new THREE.Vector3(bx * (R + 0.25), 0, bz * (R + 0.25)));
      o.y = this.floatWorld.groundAt(o.x, o.z);
      shots.push({ weapon: 'burr', origin: o, dir: new THREE.Vector3() });
    }
    return shots;
  }

  /**
   * Cheese Car handling. Normally it grips hard: the nose snaps round to wherever the
   * camera points and the car goes that way, so it turns sharply. Holding A or D at
   * speed throws it into a drift: grip drops, the nose swings round and the car slides
   * sideways in a curve. Let go after a good long drift for a mini-turbo.
   * Returns how hard you're driving (0..1), for rolling resistance.
   */
  private driveCar(dt: number, input: BallInput): number {
    const v = this.body.vel;
    const throttle = input.throttle ?? 0, steer = input.steer ?? 0;
    const sp = Math.hypot(v.x, v.z);
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    // Hold E to drift. It turns the way you steer (A/D, or the mouse), and keeps that way until you let go.
    let dir = 0;
    if (input.drift && sp > 3 && this.body.grounded) {
      if (steer !== 0) dir = Math.sign(steer);
      else if (this.driftDir !== 0) dir = this.driftDir;
      else if (input.camYaw !== undefined) {
        const d = wrap(input.camYaw - this.heading);
        if (Math.abs(d) > 0.08) dir = d < 0 ? 1 : -1;
      }
    }
    this.driftDir = dir;
    const drifting = dir !== 0;
    if (drifting) {
      // The car carves round in a curve, sliding with its nose pointed into the turn
      const turn = -dir * 1.9 * dt;
      const c = Math.cos(turn), s2 = Math.sin(turn);
      const vx = v.x * c + v.z * s2, vz = -v.x * s2 + v.z * c;
      v.x = vx; v.z = vz;
      const want = wrap(Math.atan2(v.x, v.z) - dir * 1.1); // big slide angle
      const d = wrap(want - this.heading);
      this.heading = wrap(this.heading + d * (1 - Math.exp(-9 * dt)));
      this.driftTime += dt;
      this.regrip = 0.6;
    } else {
      if (this.driftTime > 0.8 && sp > 3) this.driftBoost = true;
      this.driftTime = 0;
      if (steer !== 0) this.heading = wrap(this.heading - steer * 3 * dt); // A/D steer
      else if (throttle !== 0 && input.camYaw !== undefined) {
        // Sharp turns: the nose snaps round to the camera direction
        const d = wrap(input.camYaw - this.heading);
        const rate = 11 * dt;
        this.heading = wrap(this.heading + Math.max(-rate, Math.min(rate, d)));
      }
    }
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const push = throttle > 0 ? throttle : throttle * 0.6; // reverse is slower
    if (drifting) {
      // Sliding: the throttle keeps you going along the slide, and the tyres scrub a little speed
      const ux = v.x / sp, uz = v.z / sp;
      v.x += ux * Math.max(0, push) * this.stats.accel * dt;
      v.z += uz * Math.max(0, push) * this.stats.accel * dt;
      const scrub = Math.exp(-0.15 * dt);
      v.x *= scrub;
      v.z *= scrub;
    } else {
      // Throttle along the nose; grip kills sideways slip fast (sharp turns)
      v.x += fx * push * this.stats.accel * dt;
      v.z += fz * push * this.stats.accel * dt;
      const fwd = v.x * fx + v.z * fz;
      const lx = v.x - fx * fwd, lz = v.z - fz * fwd;
      // Just out of a drift the tyres bite back in gradually, so the slide carries on a moment
      this.regrip = Math.max(0, this.regrip - dt);
      const grip = this.regrip > 0 ? 14 - this.regrip * 18 : 14;
      const keep = Math.exp(-(this.body.grounded ? Math.max(2.5, grip) : 0.4) * dt);
      v.x = fx * fwd + lx * keep;
      v.z = fz * fwd + lz * keep;
    }
    if (this.driftBoost) {
      v.x += fx * 4.5;
      v.z += fz * 4.5;
      this.turboT = 0.9;
    }
    this.drift += ((drifting ? this.driftDir : 0) - this.drift) * (1 - Math.exp(-6 * dt));
    this.steerShown = drifting ? -steer : steer !== 0 ? -steer : Math.max(-1, Math.min(1, (input.camYaw !== undefined && throttle !== 0 ? wrap(input.camYaw - this.heading) : 0) * 2));
    return Math.abs(throttle);
  }

  setVariant(id: BallId, accent: number): void {
    this.variant = id;
    this.stats = { ...BALLS[id].stats };
    this.armor = Math.min(this.armor, this.stats.armor);
    this.model.setVariant(BALLS[id].look, accent);
  }

  selectWeapon(id: PrimaryId): void {
    if (id === this.weapon) return;
    this.weapon = id;
    this.charge = 0;
    this.switching = 0.28;
    this.model.setWeapon(id);
  }

  /** Point the gimbal and both barrels at a world-space target. */
  aimAt(target: THREE.Vector3, dt: number): void {
    const c = this.center;
    const want = Math.atan2(target.x - c.x, target.z - c.z);
    const d = Math.atan2(Math.sin(want - this.aimYaw), Math.cos(want - this.aimYaw));
    this.aimYaw += d * (1 - Math.exp(-18 * dt));
    for (let i = 0; i < 2; i++) {
      const m = this.model.muzzleWorld(i, new THREE.Vector3());
      const horiz = Math.hypot(target.x - m.x, target.z - m.z);
      this.aimPitch[i] = Math.max(-0.6, Math.min(1.1, Math.atan2(target.y - m.y, horiz)));
    }
  }

  render(dt: number): void {
    this.model.update(dt, { center: this.center, roll: this.roll, aimYaw: this.aimYaw, aimPitch: this.aimPitch, heat: this.heat, deploy: this.deploy, weapon: this.weapon, charge: this.charge,
      heading: this.heading, steer: this.steerShown, drift: this.drift });
  }
}
