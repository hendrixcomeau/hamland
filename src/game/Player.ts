import * as THREE from 'three';
import { ANIM_FLAGS, ACTIVITY_CODES, HELD_CODES, type PlayerSnapshot } from '../net/protocol';
import type { HamsterAppearance } from './Appearance';
import { CONFIG } from './config';
import { HamsterModel, type Activity } from './HamsterModel';
import type { HeldKind } from './Items';
import { moveBody, type Body, type Collider, type PhysicsWorld } from './Physics';

export type PlayerMode = 'normal' | 'wheel' | 'sleep' | 'ball' | 'plane' | 'ride';
/** Timed actions that drive animation (and sometimes lock movement). */
export type ActionKind = 'eat' | 'dig' | 'groom' | 'alert';

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The locally controlled hamster: simulation state + its visual model. */
export class Player {
  readonly body: Body = {
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    radius: CONFIG.hamster.radius,
    height: CONFIG.hamster.height,
    grounded: true,
  };
  readonly model: HamsterModel;
  mode: PlayerMode = 'normal';
  yaw = 0;

  pouch = 0;
  hoard = 0;
  wheelDistance = 0;
  wheelSpeed = 0;
  wheelAngle = 0;

  drinking = false;
  sprinting = false;
  /** Sneaking (Shift in rat territory): slow, quiet, crouched, hard for guards to see. */
  sneaking = false;
  action: { kind: ActionKind; t: number; dur: number; held: HeldKind | null } | null = null;
  /** Seconds remaining on status effects. */
  dizzy = 0;
  /** Cricket-Leg Springs: jump higher. */
  jumpMul = 1;
  glow = 0;
  /** A held dandelion clock: glides remaining and lifetime. */
  dandelion: { glides: number; time: number; gliding: boolean } | null = null;
  idleTime = 0;
  /** Seconds of reduced control after being blasted (lets rocket jumps carry). */
  knock = 0;
  /** Paraglider canopy open (Space in mid-air toggles it; closes on landing). */
  glider = false;
  /** The glider is the rat plane: twice as fast, and it slides when it lands fast. */
  planeGlider = false;
  /** Seconds left of a skidding landing (rat plane): you keep your speed and can barely steer. */
  slideT = 0;
  /** Seconds of paragliding a full stamina bar gives you. */
  static readonly GLIDE_MAX = 25;
  /** Paraglider stamina: drains while the canopy is open and only refills once you land. */
  glideStamina = Player.GLIDE_MAX;
  /** 'tired' = the canopy just folded from exhaustion, 'empty' = tried to open it with none left (Game shows a toast). */
  glideEvent: 'tired' | 'empty' | null = null;
  /** Grappling-hook anchor we're being reeled toward, or null. */
  grapple: THREE.Vector3 | null = null;
  /** Set when a dandelion clock is used up; Game clears it after showing the effect. */
  dandelionSpent = false;

  private readonly prevPos = new THREE.Vector3();
  private prevYaw = 0;

  constructor(appearance: HamsterAppearance) {
    this.model = new HamsterModel(appearance);
  }

  get pos(): THREE.Vector3 {
    return this.body.pos;
  }

  get horizontalSpeed(): number {
    if (this.mode === 'ball') return this.ballSpeed;
    return this.mode === 'wheel' ? Math.abs(this.wheelSpeed) : Math.hypot(this.body.vel.x, this.body.vel.z);
  }

  /** Set by Game while riding the battle ball (drives the running animation). */
  ballSpeed = 0;
  /** Battle ball snapshot for peers (see PlayerSnapshot.ball). */
  ballSnapshot: number[] | null = null;
  /** On-foot weapon index (FOOT_IDS) for peers, or -1. */
  weaponCode = -1;

  get pouchFill(): number {
    return this.pouch / CONFIG.pouch.capacity;
  }

  get gliding(): boolean {
    return !!this.dandelion?.gliding || this.glider;
  }

  /** What the model should be doing right now. */
  get activity(): Activity {
    if (this.mode === 'sleep') return 'sleep';
    if (this.mode === 'wheel') return 'wheel';
    if (this.mode === 'ball') return this.ballSpeed > 0.15 ? 'move' : 'idle';
    if (this.gliding) return 'glide';
    if (this.action) return this.action.kind;
    if (this.drinking) return 'drink';
    return this.horizontalSpeed > 0.15 ? 'move' : 'idle';
  }

  get held(): HeldKind | null {
    if (this.action?.held) return this.action.held;
    return this.dandelion ? 'dandelion' : null;
  }

  startAction(kind: ActionKind, dur: number, held: HeldKind | null = null): void {
    this.action = { kind, t: 0, dur, held };
    this.idleTime = 0;
  }

  teleport(p: THREE.Vector3, yaw = this.yaw): void {
    this.body.pos.copy(p);
    this.body.vel.set(0, 0, 0);
    this.prevPos.copy(p);
    this.yaw = this.prevYaw = yaw;
  }

  beginStep(dt: number): void {
    this.prevPos.copy(this.body.pos);
    this.prevYaw = this.yaw;
    if (this.action && this.action.kind !== 'dig') {
      this.action.t += dt;
      if (this.action.t >= this.action.dur) this.action = null;
    }
    this.dizzy = Math.max(0, this.dizzy - dt);
    this.glow = Math.max(0, this.glow - dt);
    if (this.dandelion) {
      this.dandelion.time -= dt;
      if (this.dandelion.time <= 0) this.dandelion = null;
    }
  }

  stepNormal(
    dt: number,
    moveX: number,
    moveY: number,
    sprint: boolean,
    jump: boolean,
    cameraYaw: number,
    speedMul: number,
    colliders: readonly Collider[],
    world: PhysicsWorld,
  ): void {
    const h = CONFIG.hamster;
    // Dizzy: the world drifts under your paws
    if (this.dizzy > 0) cameraYaw += Math.sin(performance.now() * 0.0013) * 0.9;
    const fx = Math.sin(cameraYaw), fz = Math.cos(cameraYaw);
    const rx = -Math.cos(cameraYaw), rz = Math.sin(cameraYaw);
    let dx = fx * moveY + rx * moveX;
    let dz = fz * moveY + rz * moveX;
    const len = Math.hypot(dx, dz);
    if (len > 1) { dx /= len; dz /= len; }

    // Moving cancels cosmetic actions (eating keeps its effect; it's applied up front).
    if (len > 0.1 && this.action && this.action.kind !== 'dig') this.action = null;
    this.idleTime = len > 0.1 || !this.body.grounded ? 0 : this.idleTime + dt;

    // --- Grappling hook: reel in toward the anchor, ignoring normal steering ---
    if (this.grapple) {
      const v = this.body.vel;
      const to = this.grapple.clone().sub(this.body.pos);
      const d = to.length();
      const pull = Math.min(28, 6 + d * 1.6); // long ropes reel in fast
      to.normalize();
      const k = 1 - Math.exp(-9 * dt);
      v.x += (to.x * pull - v.x) * k;
      v.y += (to.y * pull + 1.2 - v.y) * k;
      v.z += (to.z * pull - v.z) * k;
      this.body.grounded = false;
      this.glider = false;
      if (Math.hypot(to.x, to.z) > 0.2) this.yaw = Math.atan2(to.x, to.z);
      this.sprinting = false;
      moveBody(this.body, dt, colliders, world, h.stepHeight, h.gravity * 0.15);
      return;
    }

    // --- Paraglider: Space in mid-air opens/closes it ---
    // Your arms only rest (and the stamina bar refills) once your paws touch the ground
    if (this.body.grounded) this.glideStamina = Player.GLIDE_MAX;
    if (jump && !this.body.grounded && !this.dandelion) {
      if (!this.glider && this.glideStamina <= 0) this.glideEvent = 'empty';
      else this.glider = !this.glider;
      jump = false;
    }
    if (this.glider && this.body.grounded) this.glider = false;
    if (this.glider) {
      const v = this.body.vel;
      // You only fly where you steer: W/A/S/D relative to the camera, nothing = hang
      // and drift down slowly. Hold Shift to dive: much faster, but you drop quicker.
      const dive = sprint && len > 0.1 ? 1 : 0;
      // Holding on is tiring (diving hardest of all); run out and the canopy folds
      this.glideStamina = Math.max(0, this.glideStamina - dt * (dive ? 1.6 : 1));
      if (this.glideStamina <= 0) {
        this.glider = false;
        this.glideEvent = 'tired';
      }
      const speed = (8.5 + dive * 5) * (this.planeGlider ? 2 : 1);
      const tx = dx * speed;
      const tz = dz * speed;
      const cruise = len * speed;
      // Snappy steering; extra momentum (e.g. from a rocket jump) bleeds off gently
      const k = 1 - Math.exp(-(Math.hypot(v.x, v.z) > cruise + 2 ? 1.2 : len > 0.1 ? 4.5 : 2) * dt);
      v.x += (tx - v.x) * k;
      v.z += (tz - v.z) * k;
      if (Math.hypot(v.x, v.z) > 0.5) {
        const diff = wrapAngle(Math.atan2(v.x, v.z) - this.yaw);
        this.yaw = wrapAngle(this.yaw + Math.max(-h.turnSpeed * 1.5 * dt, Math.min(h.turnSpeed * 1.5 * dt, diff)));
      }
      this.sprinting = false;
      this.knock = Math.max(0, this.knock - dt);
      moveBody(this.body, dt, colliders, world, h.stepHeight, h.gravity * 0.22);
      const sink = len > 0.1 ? -1.1 - dive * 3.5 : -0.8; // hanging still floats down gently; diving drops fast
      if (v.y < sink) v.y += (sink - v.y) * (1 - Math.exp(-8 * dt));
      if (this.body.grounded) {
        this.glider = false;
        // The rat plane comes in hot: skid along the ground on its belly
        const hs = Math.hypot(v.x, v.z);
        if (this.planeGlider && hs > 6) this.slideT = Math.min(2, 0.5 + hs / 14);
      }
      return;
    }

    const gliding = !!this.dandelion && !this.body.grounded && this.body.vel.y < 0;
    if (this.dandelion) {
      if (gliding && !this.dandelion.gliding) this.dandelion.glides--;
      this.dandelion.gliding = gliding;
    }

    // Skidding after a fast rat-plane landing: keep sliding, slowly losing speed, barely any steering
    if (this.slideT > 0) {
      this.slideT = this.body.grounded ? this.slideT - dt : 0;
      const v = this.body.vel;
      const f = Math.exp(-1.1 * dt);
      v.x = v.x * f + dx * 3 * dt;
      v.z = v.z * f + dz * 3 * dt;
      if (Math.hypot(v.x, v.z) < 1.5) this.slideT = 0;
      this.sprinting = false;
      if (jump && this.body.grounded) { v.y = h.jumpVelocity * this.jumpMul; this.body.grounded = false; this.slideT = 0; }
      moveBody(this.body, dt, colliders, world, h.stepHeight, h.gravity);
      return;
    }
    this.sprinting = sprint && len > 0.1 && !gliding && !this.sneaking;
    const speed = (this.sprinting ? h.sprintSpeed : h.walkSpeed) * speedMul * (gliding ? 1.35 : 1) * (this.sneaking ? 0.5 : 1);
    this.knock = Math.max(0, this.knock - dt);
    const control = (this.body.grounded ? h.accel : gliding ? h.accel * 0.6 : h.accel * h.airControl) * (this.knock > 0 ? 0.12 : 1);
    const k = 1 - Math.exp(-control * dt);
    const v = this.body.vel;
    v.x += (dx * speed - v.x) * k;
    v.z += (dz * speed - v.z) * k;

    if (len > 0.1) {
      const diff = wrapAngle(Math.atan2(dx, dz) - this.yaw);
      const maxTurn = h.turnSpeed * dt;
      this.yaw = wrapAngle(this.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
    }

    if (jump && this.body.grounded) {
      v.y = h.jumpVelocity * this.jumpMul;
      this.body.grounded = false;
    }

    moveBody(this.body, dt, colliders, world, h.stepHeight, gliding ? h.gravity * 0.35 : h.gravity);
    if (gliding) v.y = Math.max(v.y, -1.1);
    if (this.dandelion && this.body.landed && this.dandelion.glides <= 0) {
      this.dandelion = null;
      this.dandelionSpent = true; // Game scatters the fluff
    }
  }

  /** Launch upward (puffball bounce). */
  bounce(vy: number): void {
    this.body.vel.y = vy;
    this.body.grounded = false;
  }

  stepWheel(dt: number, moveY: number, sprint: boolean, radius: number): void {
    const w = CONFIG.wheel;
    const target = moveY > 0 ? moveY * (sprint ? w.sprintSpeed : w.walkSpeed) : moveY * w.reverseSpeed;
    const rate = Math.abs(target) > Math.abs(this.wheelSpeed) ? 2.5 : 1.2;
    this.wheelSpeed += (target - this.wheelSpeed) * (1 - Math.exp(-rate * dt));
    this.wheelAngle += (this.wheelSpeed / radius) * dt;
    this.wheelDistance += Math.abs(this.wheelSpeed) * dt;
    this.sprinting = false;
  }

  render(dt: number, alpha: number): void {
    const root = this.model.root;
    root.position.lerpVectors(this.prevPos, this.body.pos, alpha);
    root.rotation.y = this.prevYaw + wrapAngle(this.yaw - this.prevYaw) * alpha;
    this.model.update(dt, {
      speed: this.horizontalSpeed,
      grounded: this.body.grounded || this.mode !== 'normal',
      cheekFill: this.pouchFill,
      activity: this.activity,
      held: this.held,
      eatProgress: this.action?.kind === 'eat' ? this.action.t / this.action.dur : 0,
      dizzy: this.dizzy > 0,
      glow: Math.min(1, this.glow / 3),
    });
  }

  snapshot(): Omit<PlayerSnapshot, 'id' | 'seq' | 't'> {
    let flags = 0;
    if (this.body.grounded) flags |= ANIM_FLAGS.GROUNDED;
    if (this.dizzy > 0) flags |= ANIM_FLAGS.DIZZY;
    if (this.glow > 0) flags |= ANIM_FLAGS.GLOWING;
    if (this.ballSnapshot) flags |= ANIM_FLAGS.IN_BALL;
    const p = this.body.pos;
    return {
      p: [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)],
      yaw: +this.yaw.toFixed(3),
      spd: +this.horizontalSpeed.toFixed(2),
      cheeks: +this.pouchFill.toFixed(2),
      flags,
      act: ACTIVITY_CODES.indexOf(this.activity),
      held: this.held ? HELD_CODES.indexOf(this.held) : -1,
      wheel: this.mode === 'wheel' ? +this.wheelAngle.toFixed(3) : undefined,
      ball: this.ballSnapshot ? this.ballSnapshot.map((n) => +n.toFixed(3)) : undefined,
      wpn: this.weaponCode >= 0 ? this.weaponCode : undefined,
    };
  }
}
