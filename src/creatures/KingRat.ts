import * as THREE from 'three';
import { audio } from '../audio/Audio';
import type { EnemyTarget } from '../combat/Combat';
import { glowTexture } from '../combat/WeaponPickups';
import type { WeaponId } from '../combat/weapons';
import { cyl, moveBody, type Body, type Cyl } from '../game/Physics';
import type { Explosions } from '../vfx/Explosions';
import type { World } from '../world/World';
import { makeRat, setRatAlertGlow, type RatParts } from './models';

/**
 * Boss: the King Rat, riding his big brown hound into battle with a cannon
 * lashed to the saddle.
 *
 * - The hound chases you down, snaps when you're close, and every few seconds
 *   growls, crouches and CHARGES in a straight line. Dodge sideways! If the
 *   charge slams into a tree or rock the hound is dazed and takes extra damage.
 * - The King fires the cannon: arcing cannonballs that explode where they land
 *   (three at once when he's angry).
 * - At 2/3 and 1/3 health the hound howls and the King calls rat reinforcements.
 */
export interface KingHooks {
  player(): { feet: THREE.Vector3; center: THREE.Vector3; vel: THREE.Vector3; active: boolean };
  damagePlayer(dmg: number, dir: THREE.Vector3, knock: number): void;
  summon(at: THREE.Vector3): void;
  shake(amount: number): void;
  /** Big on-screen heads-up (the cannon is about to fire). */
  warn(text: string): void;
}

type KState = 'enter' | 'chase' | 'bite' | 'windup' | 'charge' | 'dazed' | 'dead';

interface Cannonball { pos: THREE.Vector3; vel: THREE.Vector3; mesh: THREE.Mesh; life: number; land: THREE.Vector3; marker: THREE.Mesh; flight: number; age: number }

/** Cannonballs are slow, high lobs: easy to see coming, and you can step out of the red circle. */
const BALL_G = 6;

const SHOULDER = 1.5; // hound shoulder height (the hamster is ~0.38 tall)

export class KingRat implements EnemyTarget {
  readonly key = this;
  readonly root = new THREE.Group();
  readonly pos = new THREE.Vector3();
  readonly body: Body;
  readonly radius = 1.15;
  /** Solid body so the hound shoves you aside instead of standing inside you. */
  readonly collider: Cyl;
  readonly maxHp: number;
  hp: number;
  state: KState = 'enter';
  private stateT = 0;
  private yaw = 0;
  private t = 0;
  private biteCd = 0;
  private cannonCd = 2.5;
  /** Fuse burning: seconds until the cannon fires (0 = not lit). */
  private fuse = 0;
  private fuseCount = 1;
  private readonly spark: THREE.Sprite;
  private readonly markerGeo = new THREE.RingGeometry(0.75, 1, 40).rotateX(-Math.PI / 2);
  private chargeCd = 6;
  private chargeDir = new THREE.Vector3();
  private chargeHit = false;
  private flash = 0;
  private summoned = 0;
  private deathT = 0;
  private readonly balls: Cannonball[] = [];
  private readonly ballGeo = new THREE.SphereGeometry(0.13, 16, 12);
  private readonly ballMat = new THREE.MeshStandardMaterial({ color: 0x1c1c20, metalness: 0.8, roughness: 0.35 });
  private readonly hound = new THREE.Group();
  private readonly legs: THREE.Group[] = [];
  private readonly head = new THREE.Group();
  private readonly jaw: THREE.Mesh;
  private readonly tail = new THREE.Group();
  private readonly ears: THREE.Mesh[] = [];
  private readonly furMat: THREE.MeshStandardMaterial;
  private readonly king: RatParts;
  private readonly cannon = new THREE.Group();
  private readonly barrel = new THREE.Group();

  constructor(scene: THREE.Scene, at: THREE.Vector3, readonly vfx: Explosions, readonly hooks: KingHooks, hpMul = 1) {
    this.maxHp = Math.round(2600 * hpMul);
    this.hp = this.maxHp;
    this.pos.copy(at);
    this.body = { pos: this.pos, vel: new THREE.Vector3(), radius: 0.85, height: SHOULDER + 0.4, grounded: true };
    this.collider = cyl(at.x, at.z, 0.8, at.y, at.y + SHOULDER, undefined, 'plant');

    // ---------------- The hound ----------------
    this.furMat = new THREE.MeshStandardMaterial({ color: 0x7b4a26, roughness: 0.85 });
    const belly = new THREE.MeshStandardMaterial({ color: 0xb8875a, roughness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x3e2614, roughness: 0.8 });
    const blob = (mat: THREE.Material, r: number, sx: number, sy: number, sz: number, parent: THREE.Object3D, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 20), mat);
      m.scale.set(sx, sy, sz);
      m.position.set(x, y, z);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    // Torso: chest + barrel + haunch
    blob(this.furMat, 0.6, 1, 1.05, 1.0, this.hound, 0, SHOULDER - 0.05, 0.55);
    blob(this.furMat, 0.58, 0.95, 0.92, 1.5, this.hound, 0, SHOULDER - 0.1, -0.15);
    blob(this.furMat, 0.56, 1, 1, 0.95, this.hound, 0, SHOULDER - 0.05, -0.8);
    blob(belly, 0.45, 0.9, 0.6, 1.6, this.hound, 0, SHOULDER - 0.42, 0.05);
    // Legs (upper + lower + paw), pivoting at the hip/shoulder
    for (const [x, z] of [[-0.34, 0.6], [0.34, 0.6], [-0.36, -0.8], [0.36, -0.8]]) {
      const hip = new THREE.Group();
      hip.position.set(x, SHOULDER - 0.25, z);
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.13, 0.75, 14), this.furMat);
      upper.position.y = -0.37;
      upper.castShadow = true;
      hip.add(upper);
      const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.6, 12), this.furMat);
      lower.position.y = -0.95;
      lower.castShadow = true;
      hip.add(lower);
      const paw = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 10), dark);
      paw.scale.set(1, 0.6, 1.4);
      paw.position.set(0, -1.22, 0.05);
      hip.add(paw);
      this.hound.add(hip);
      this.legs.push(hip);
    }
    // Neck + head
    blob(this.furMat, 0.32, 1, 1.3, 1, this.hound, 0, SHOULDER + 0.25, 0.95).rotation.x = -0.6;
    this.head.position.set(0, SHOULDER + 0.55, 1.2);
    this.hound.add(this.head);
    blob(this.furMat, 0.36, 1, 0.95, 1.05, this.head, 0, 0, 0);
    blob(belly, 0.22, 0.9, 0.75, 1.5, this.head, 0, -0.1, 0.38); // muzzle
    blob(new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.3 }), 0.08, 1.2, 0.9, 1, this.head, 0, -0.03, 0.68); // nose
    this.jaw = blob(belly, 0.18, 0.9, 0.45, 1.4, this.head, 0, -0.24, 0.32);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1a0d05, roughness: 0.1, emissive: 0x401000, emissiveIntensity: 0.6 });
    for (const s of [-1, 1]) {
      blob(eyeMat, 0.055, 1, 1, 0.8, this.head, 0.17 * s, 0.1, 0.3);
      const ear = blob(dark, 0.2, 0.55, 1.2, 0.35, this.head, 0.3 * s, 0.02, -0.05);
      ear.rotation.z = 0.35 * s;
      this.ears.push(ear);
    }
    // Red collar with a gold tag
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.05, 10, 28), new THREE.MeshStandardMaterial({ color: 0xb02020, roughness: 0.5 }));
    collar.position.set(0, SHOULDER + 0.18, 0.98);
    collar.rotation.x = Math.PI / 2 - 0.6;
    this.hound.add(collar);
    const tag = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 16), new THREE.MeshStandardMaterial({ color: 0xffcc44, metalness: 1, roughness: 0.25 }));
    tag.position.set(0, SHOULDER - 0.12, 1.24);
    tag.rotation.x = Math.PI / 2;
    this.hound.add(tag);
    // Tail
    this.tail.position.set(0, SHOULDER + 0.1, -1.25);
    const tailMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.09, 0.8, 10), this.furMat);
    tailMesh.position.y = 0.38;
    this.tail.add(tailMesh);
    this.tail.rotation.x = -0.7;
    this.hound.add(this.tail);
    // Saddle blanket
    const saddle = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, 0.9), new THREE.MeshStandardMaterial({ color: 0x7a1a8a, roughness: 0.7 }));
    saddle.position.set(0, SHOULDER + 0.5, -0.15);
    this.hound.add(saddle);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.05, 0.94), new THREE.MeshStandardMaterial({ color: 0xffc845, metalness: 0.8, roughness: 0.3 }));
    trim.position.copy(saddle.position).add(new THREE.Vector3(0, -0.05, 0));
    this.hound.add(trim);
    this.root.add(this.hound);

    // ---------------- The King ----------------
    this.king = makeRat({ fur: 0x5c4a3c, belly: 0x9a8a78, patch: 0x2e241c, glow: 0xffc030 });
    this.king.root.scale.setScalar(2.1);
    this.king.root.position.set(0, SHOULDER + 0.55, -0.3);
    this.hound.add(this.king.root);
    setRatAlertGlow(this.king, 0.6);
    // Crown
    const gold = new THREE.MeshStandardMaterial({ color: 0xffcc33, metalness: 1, roughness: 0.2, emissive: 0x553300, emissiveIntensity: 0.5 });
    const crown = new THREE.Group();
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.08, 0.05, 20, 1, true), gold);
    band.material.side = THREE.DoubleSide;
    crown.add(band);
    const gemCols = [0xe02040, 0x2060ff, 0x20c060];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.06, 6), gold);
      spike.position.set(Math.cos(a) * 0.075, 0.05, Math.sin(a) * 0.075);
      crown.add(spike);
      const gem = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), new THREE.MeshStandardMaterial({ color: gemCols[i % 3], emissive: gemCols[i % 3], emissiveIntensity: 0.6, roughness: 0.1 }));
      gem.position.set(Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08);
      crown.add(gem);
    }
    crown.position.set(0, 0.17, -0.02);
    this.king.head.add(crown);
    // Royal cape
    const cape = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.3, 4, 4), new THREE.MeshStandardMaterial({ color: 0xa01828, roughness: 0.75, side: THREE.DoubleSide }));
    cape.position.set(0, 0.16, -0.16);
    cape.rotation.x = 0.35;
    this.king.body.add(cape);

    // ---------------- Saddle cannon ----------------
    const iron = new THREE.MeshStandardMaterial({ color: 0x2a2a30, metalness: 0.85, roughness: 0.35 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x6a4424, roughness: 0.8 });
    const carriage = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.45), wood);
    this.cannon.add(carriage);
    for (const s of [-1, 1]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 16), wood);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(0.18 * s, -0.04, 0);
      this.cannon.add(wheel);
    }
    this.barrel.position.set(0, 0.12, 0);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 0.75, 18), iron);
    tube.rotation.x = Math.PI / 2;
    tube.position.z = 0.25;
    this.barrel.add(tube);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.022, 8, 18), gold);
    ring.position.z = 0.62;
    this.barrel.add(ring);
    this.cannon.add(this.barrel);
    this.spark = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(3, 2, 0.6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.spark.position.set(0, 0.12, -0.15); // fuse hole at the back of the barrel
    this.spark.visible = false;
    this.barrel.add(this.spark);
    this.cannon.position.set(0, SHOULDER + 0.62, 0.35);
    this.hound.add(this.cannon);

    this.root.position.copy(this.pos);
    scene.add(this.root);
  }

  get alive(): boolean {
    return this.state !== 'dead';
  }

  get center(): THREE.Vector3 {
    return this.pos.clone().add(new THREE.Vector3(0, SHOULDER - 0.1, 0));
  }

  /** True once the death animation has finished (safe to remove). */
  get gone(): boolean {
    return this.state === 'dead' && this.deathT > 2.2;
  }

  /** Knocked out by a friend in multiplayer (the shared health ran out over there). */
  kill(): void {
    if (!this.alive) return;
    this.hp = 0;
    this.set('dead');
    audio.play('growl', { at: this.pos, pitch: 0.7 });
    this.vfx.explosion(this.center, 2.5, { tint: new THREE.Color(1, 0.85, 0.4), debrisColors: [0xffcc33, 0x7b4a26, 0xa01828] });
  }

  hit(damage: number, _dir: THREE.Vector3, o: { splash: boolean; remote: boolean; weapon: WeaponId; impulse: number }): boolean {
    if (!this.alive) return false;
    // Dazed after crashing a charge: weak spot exposed
    const mult = this.state === 'dazed' ? 1.6 : 1;
    this.hp -= damage * mult;
    this.flash = 0.12;
    if (o.impulse > 12 && this.state !== 'charge') this.body.vel.addScaledVector(_dir.clone().setY(0).normalize(), o.impulse * 0.08);
    // Reinforcements at 2/3 and 1/3 health
    const third = this.hp / this.maxHp;
    if ((this.summoned === 0 && third < 0.67) || (this.summoned === 1 && third < 0.34)) {
      this.summoned++;
      audio.play('bark', { at: this.pos, pitch: 0.8 });
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * Math.PI * 2;
        this.hooks.summon(this.pos.clone().add(new THREE.Vector3(Math.cos(a) * 3, 0, Math.sin(a) * 3)));
      }
    }
    if (this.hp <= 0) {
      this.hp = 0;
      this.set('dead');
      audio.play('growl', { at: this.pos, pitch: 0.7 });
      this.vfx.explosion(this.center, 2.5, { tint: new THREE.Color(1, 0.85, 0.4), debrisColors: [0xffcc33, 0x7b4a26, 0xa01828] });
      return true;
    }
    return false;
  }

  private set(s: KState): void {
    this.state = s;
    this.stateT = 0;
  }

  update(dt: number, world: World): void {
    this.t += dt;
    this.stateT += dt;
    this.flash = Math.max(0, this.flash - dt);
    this.biteCd -= dt;
    this.cannonCd -= dt;
    this.chargeCd -= dt;
    this.updateBalls(dt, world);
    if (this.fuse > 0 && this.alive) {
      this.fuse -= dt;
      this.spark.visible = true;
      this.spark.scale.setScalar(0.35 + Math.random() * 0.3);
      if (this.fuse <= 0) {
        const pl0 = this.hooks.player();
        if (pl0.active) this.fireCannon(pl0.feet, this.fuseCount);
        else this.cannonCd = 1;
      }
    } else this.spark.visible = false;
    const pl = this.hooks.player();
    const to = pl.feet.clone().sub(this.pos).setY(0);
    const d = to.length();
    const toYaw = Math.atan2(to.x, to.z);
    const angry = this.hp < this.maxHp * 0.5;
    const v = this.body.vel;
    let speed = 0;

    switch (this.state) {
      case 'enter':
        speed = 3;
        if (this.stateT > 1.2) { audio.play('bark', { at: this.pos }); this.set('chase'); }
        break;
      case 'chase':
        speed = angry ? 5.4 : 4.5;
        if (!pl.active) speed = 1;
        if (pl.active && d < 2.1 && this.biteCd <= 0) this.set('bite');
        else if (pl.active && this.chargeCd <= 0 && d > 4 && d < 15) {
          this.set('windup');
          audio.play('growl', { at: this.pos });
        }
        if (pl.active && this.cannonCd <= 0 && this.fuse <= 0 && d > 3.5 && d < 40) {
          // Light the fuse: sparks, hiss and a warning before it goes off
          this.fuse = 1.3;
          this.fuseCount = angry ? 3 : 1;
          audio.play('fuse', { at: this.pos, dur: 1.3 });
          this.hooks.warn(angry ? '💣 The King lights the cannon: THREE shots incoming! Watch for the red circles!' : '💣 The King lights the cannon! Watch for the red circle!');
        }
        if (d < 1.6) speed = 0;
        break;
      case 'bite':
        // Lunge and snap
        this.jaw.rotation.x = Math.sin(Math.min(1, this.stateT / 0.3) * Math.PI) * 0.6;
        if (this.stateT > 0.15 && this.stateT < 0.2 && d < 2.6 && pl.active && pl.feet.y - this.pos.y < 2) {
          audio.play('bark', { at: this.pos, pitch: 1.3, vol: 0.7 });
          this.hooks.damagePlayer(18, to.clone().normalize().setY(0.3), 5);
        }
        if (this.stateT > 0.45) { this.biteCd = angry ? 0.9 : 1.3; this.set('chase'); }
        break;
      case 'windup':
        // Crouch, paw the ground, lock on
        this.chargeDir.copy(to).normalize();
        this.yaw = turn(this.yaw, toYaw, dt * 6);
        if (this.stateT > (angry ? 0.6 : 0.9)) {
          this.chargeHit = false;
          this.set('charge');
          audio.play('bark', { at: this.pos, pitch: 0.9 });
        }
        break;
      case 'charge': {
        const sp = angry ? 14 : 12;
        v.x = this.chargeDir.x * sp;
        v.z = this.chargeDir.z * sp;
        if (!this.chargeHit && pl.active && pl.feet.distanceTo(this.pos) < 1.6) {
          this.chargeHit = true;
          this.hooks.damagePlayer(26, this.chargeDir.clone().setY(0.5), 10);
          this.hooks.shake(0.5);
        }
        // Slammed into something solid? Dazed!
        const blocked = Math.hypot(v.x, v.z) < sp * 0.4 && this.stateT > 0.1;
        if (blocked) {
          this.set('dazed');
          this.hooks.shake(0.4);
          audio.play('thud', { at: this.pos, pitch: 0.6 });
          this.vfx.poof(this.center, 1);
        } else if (this.stateT > 1.1) {
          this.chargeCd = angry ? 5 : 8;
          this.set('chase');
        }
        break;
      }
      case 'dazed':
        this.head.rotation.z = Math.sin(this.t * 10) * 0.3;
        if (this.stateT > 2) { this.head.rotation.z = 0; this.chargeCd = angry ? 5 : 8; this.set('chase'); }
        break;
      case 'dead':
        this.collider.disabled = true;
        this.deathT += dt;
        this.root.rotation.z = Math.min(1.5, this.deathT * 1.4);
        this.root.position.y = this.pos.y - Math.min(0.5, this.deathT * 0.3);
        return;
    }

    // Steering + physics
    if (this.state === 'chase' || this.state === 'enter') {
      this.yaw = turn(this.yaw, toYaw, dt * 2.6);
      const k = 1 - Math.exp(-6 * dt);
      v.x += (Math.sin(this.yaw) * speed - v.x) * k;
      v.z += (Math.cos(this.yaw) * speed - v.z) * k;
    } else if (this.state !== 'charge') {
      v.x *= Math.exp(-8 * dt);
      v.z *= Math.exp(-8 * dt);
    } else {
      this.yaw = Math.atan2(this.chargeDir.x, this.chargeDir.z);
    }
    moveBody(this.body, dt, world.collidersNear(this.pos.x, this.pos.z).filter((c) => c !== this.collider), { groundAt: (x, z) => world.groundAt(x, z), isBlocked: () => false }, 0.5, 14);

    // Animation
    const spd = Math.hypot(v.x, v.z);
    const gait = this.t * (4 + spd * 1.6);
    this.legs.forEach((leg, i) => (leg.rotation.x = Math.sin(gait + (i === 0 || i === 3 ? 0 : Math.PI)) * Math.min(0.7, spd * 0.12)));
    const crouch = this.state === 'windup' ? 0.25 : 0;
    this.hound.position.y = -crouch + Math.abs(Math.sin(gait)) * Math.min(0.12, spd * 0.015);
    this.hound.rotation.x = this.state === 'windup' ? 0.12 : this.state === 'charge' ? -0.08 : 0;
    this.tail.rotation.z = Math.sin(this.t * (this.state === 'chase' ? 9 : 4)) * 0.5;
    this.ears.forEach((e, i) => (e.rotation.x = Math.sin(gait * 0.5 + i) * 0.2 + (this.state === 'charge' ? -0.6 : 0)));
    this.king.body.rotation.x = Math.sin(gait) * 0.08 - (this.state === 'charge' ? 0.25 : 0);
    this.king.head.rotation.y = Math.atan2(Math.sin(toYaw - this.yaw), Math.cos(toYaw - this.yaw)) * 0.6;
    // Cannon tracks you
    const rel = Math.atan2(Math.sin(toYaw - this.yaw), Math.cos(toYaw - this.yaw));
    this.cannon.rotation.y = Math.max(-0.9, Math.min(0.9, rel));
    this.barrel.rotation.x = -Math.min(0.6, 0.15 + d * 0.015);
    this.furMat.emissive.setRGB(this.flash > 0 ? 0.8 : 0, this.flash > 0 ? 0.15 : 0, 0);
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    // Keep the solid body on the hound (centred on its torso)
    const c = this.collider;
    c.x = this.pos.x + Math.sin(this.yaw) * 0.1;
    c.z = this.pos.z + Math.cos(this.yaw) * 0.1;
    c.minY = this.pos.y;
    c.maxY = this.pos.y + SHOULDER;
  }

  /**
   * Lob slow cannonball(s) at where the player is standing right now (no leading),
   * each with a red target ring on the ground showing exactly where it will land.
   */
  private fireCannon(target: THREE.Vector3, count: number): void {
    this.cannonCd = count > 1 ? 3.2 : 3.6;
    this.root.updateMatrixWorld(true);
    const muzzle = new THREE.Vector3(0, 0, 0.65).applyMatrix4(this.barrel.matrixWorld);
    audio.play('cannon', { at: muzzle });
    this.vfx.poof(muzzle, 0.5);
    this.hooks.shake(0.15);
    const scene = this.root.parent!;
    for (let i = 0; i < count; i++) {
      const land = target.clone();
      if (count > 1) {
        const side = new THREE.Vector3(-(land.z - muzzle.z), 0, land.x - muzzle.x).normalize();
        land.addScaledVector(side, (i - (count - 1) / 2) * 2.2);
      }
      const dx = Math.hypot(land.x - muzzle.x, land.z - muzzle.z);
      // Slow, high arc: 2–4 s in the air depending on range
      const T = 2 + Math.min(2, dx * 0.06);
      const vel = new THREE.Vector3(land.x - muzzle.x, 0, land.z - muzzle.z).divideScalar(T);
      vel.y = (land.y - muzzle.y + 0.5 * BALL_G * T * T) / T;
      const mesh = new THREE.Mesh(this.ballGeo, this.ballMat);
      mesh.castShadow = true;
      mesh.position.copy(muzzle);
      scene.add(mesh);
      const marker = new THREE.Mesh(this.markerGeo, new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 }));
      marker.position.set(land.x, land.y + 0.04, land.z);
      marker.scale.setScalar(2.4);
      scene.add(marker);
      this.balls.push({ pos: muzzle.clone(), vel, mesh, life: T + 1, land, marker, flight: T, age: 0 });
      // Incoming! A falling whistle from where it will land, swelling until impact
      if (i === 0) setTimeout(() => audio.play('whistle', { at: land, dur: T * 0.55, pitch: 0.9 + Math.random() * 0.2 }), T * 450);
    }
  }

  private updateBalls(dt: number, world: World): void {
    const pl = this.hooks.player();
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.life -= dt;
      b.age += dt;
      b.vel.y -= BALL_G * dt;
      b.pos.addScaledVector(b.vel, dt);
      b.mesh.position.copy(b.pos);
      b.mesh.rotation.x += dt * 4;
      // Target ring pulses faster and brighter as impact nears
      const k = Math.min(1, b.age / b.flight);
      const m = b.marker.material as THREE.MeshBasicMaterial;
      m.opacity = 0.35 + 0.45 * k * (0.6 + 0.4 * Math.sin(b.age * (6 + k * 18)));
      b.marker.scale.setScalar(2.4 - k * 0.4);
      const ground = world.groundAt(b.pos.x, b.pos.z);
      const nearPlayer = pl.active && b.pos.distanceTo(pl.center) < 0.45;
      if ((b.pos.y <= ground && b.age > 0.3) || nearPlayer || b.life <= 0) {
        const at = b.pos.clone();
        at.y = Math.max(at.y, ground);
        this.vfx.explosion(at, 1.6, { debrisColors: [0x3a3a40, 0x6a5030] });
        audio.play('explosion', { at });
        // Splash damage to the player (inside the red circle, ~2.4 m)
        const dist = at.distanceTo(pl.center);
        if (pl.active && dist < 2.4) {
          const f = 1 - dist / 2.4;
          this.hooks.damagePlayer(Math.round(14 * f + 4), pl.center.clone().sub(at).setY(0.6).normalize(), 6 * f + 2);
        }
        this.hooks.shake(0.25);
        b.mesh.removeFromParent();
        b.marker.removeFromParent();
        this.balls.splice(i, 1);
      }
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const b of this.balls) { b.mesh.removeFromParent(); b.marker.removeFromParent(); }
    this.balls.length = 0;
  }
}

function turn(from: number, to: number, max: number): number {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + Math.max(-max, Math.min(max, d));
}
