import * as THREE from 'three';
import { audio } from '../audio/Audio';
import type { EnemyTarget } from '../combat/Combat';
import type { WeaponId } from '../combat/weapons';
import { cyl, moveBody, segmentHitsCollider, type Body, type Collider, type Cyl } from '../game/Physics';
import type { Explosions } from '../vfx/Explosions';
import type { World } from '../world/World';
import type { BackroomsMap } from '../world/Backrooms';
import { WallPortal } from './WallPortal';

/**
 * The Flickerman: the thing that lives in the Backrooms. Very tall, very thin, no
 * face (just a dark hollow with two pinprick eyes), arms down to its knees.
 *
 * - Hunts you through the maze (it always knows the way) and is faster than your sprint.
 * - The lights flicker and dim the closer it gets.
 * - Raises its arms, then SWIPES: huge damage and a big knockback. Back off when its arms go up!
 * - If you haven't looked at it for a few seconds, it vanishes and reappears somewhere
 *   close behind you. Keep your eyes on it.
 * - Below 40% health it gets faster, hits harder and blinks more often.
 * - It travels through PORTALS: it tears a glowing red hole in a wall, walks in, and
 *   steps out of another one near you. If you see a portal open on a wall, it's coming.
 */
export interface FlickerHooks {
  /** `vel`: how the player is moving (so it can keep up with the Cheese Car and cut you off). */
  player(): { feet: THREE.Vector3; center: THREE.Vector3; active: boolean; vel: THREE.Vector3 };
  camera(): { pos: THREE.Vector3; dir: THREE.Vector3 };
  damagePlayer(dmg: number, dir: THREE.Vector3, knock: number): void;
  shake(amount: number): void;
  warn(text: string): void;
  /** Jump scare: it just appeared right behind you. Black out the lights, flash, shriek. */
  scare(): void;
}

type FState = 'emerge' | 'hunt' | 'stare' | 'lunge' | 'windup' | 'swipe' | 'recover' | 'vanish' | 'appear' | 'portalIn' | 'portalOut' | 'dead';
type Face = { pos: THREE.Vector3; normal: THREE.Vector3 };

const TALL = 3.4;

export class Flickerman implements EnemyTarget {
  readonly key = this;
  readonly root = new THREE.Group();
  readonly pos = new THREE.Vector3();
  readonly body: Body;
  readonly radius = 0.7;
  readonly collider: Cyl;
  readonly maxHp = 7000;
  hp = this.maxHp;
  state: FState = 'emerge';
  private stateT = 0;
  private t = 0;
  private yaw = 0;
  private flash = 0;
  /** Seconds since you last had it on screen. */
  private unseen = 0;
  private blinkCd = 5;
  private swipeHit = false;
  private deathT = 0;
  private path: { to: number; dist: Int16Array } | null = null;
  /** Next blink lands right behind you (a jump scare). */
  private behind = false;
  private lungeCd = 4;
  private stareCd = 6;
  /** After a stare it charges, faster than ever, for a few seconds. */
  private rage = 0;
  private stepT = 0;
  private whisperCd = 5;
  private glitchT = 0;
  /** Seconds you've been out of reach (driving off, mostly). */
  private farT = 0;
  private readonly jaw = new THREE.Group();
  private jawOpen = 0;
  private readonly eyeMats: THREE.MeshBasicMaterial[] = [];
  private readonly skin: THREE.MeshStandardMaterial;
  private readonly body3 = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly arms: THREE.Group[] = [];
  private readonly legs: THREE.Group[] = [];
  private readonly eyes: THREE.Mesh[] = [];
  /** How close it is, 0 (far) … 1 (on top of you), for the flickering lights. */
  dread = 0;
  // Portals: the wall it walks into, the wall it comes out of, and the open holes themselves
  private readonly portals: WallPortal[] = [];
  private portalIn: { face: Face; portal: WallPortal; sinkT: number; cutOff: boolean } | null = null;
  private portalOut: { face: Face; portal: WallPortal } | null = null;
  private portalCd = 6;
  private readonly scene: THREE.Scene;

  constructor(
    scene: THREE.Scene, at: THREE.Vector3, readonly vfx: Explosions, readonly hooks: FlickerHooks,
    private readonly map: BackroomsMap, private readonly origin: { x: number; z: number; y: number },
  ) {
    this.scene = scene;
    this.pos.copy(at);
    this.body = { pos: this.pos, vel: new THREE.Vector3(), radius: 0.5, height: TALL, grounded: true };
    this.collider = cyl(at.x, at.z, 0.45, at.y, at.y + TALL, undefined, 'plant');
    this.skin = new THREE.MeshStandardMaterial({ color: 0xbcb498, roughness: 0.6, transparent: true, opacity: 1 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a1712, roughness: 1, transparent: true });
    const limb = (len: number, r: number, parent: THREE.Object3D) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r, len, 10), this.skin);
      m.position.y = -len / 2;
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    // Legs
    for (const s of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(0.16 * s, 1.55, 0);
      limb(0.8, 0.08, hip);
      const knee = new THREE.Group();
      knee.position.y = -0.8;
      limb(0.78, 0.065, knee);
      hip.add(knee);
      this.body3.add(hip);
      this.legs.push(hip);
    }
    // Torso: long and narrow, ribs showing
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.15, 1.3, 12), this.skin);
    torso.position.y = 2.2;
    torso.castShadow = true;
    this.body3.add(torso);
    for (let i = 0; i < 4; i++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.018, 6, 16, Math.PI), this.skin);
      rib.position.set(0, 2.45 - i * 0.13, 0.02);
      rib.rotation.set(Math.PI / 2, 0, 0);
      this.body3.add(rib);
    }
    // Arms: much too long, hanging to the knees
    for (const s of [-1, 1]) {
      const sh = new THREE.Group();
      sh.position.set(0.27 * s, 2.8, 0);
      limb(1.05, 0.055, sh);
      const el = new THREE.Group();
      el.position.y = -1.05;
      limb(1.0, 0.045, el);
      // Long fingers
      for (let f = -1.5; f <= 1.5; f++) {
        const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.02, 0.62, 5), this.skin);
        fin.position.set(f * 0.035, -1.28, 0.03);
        fin.rotation.set(0.2, 0, f * 0.08);
        el.add(fin);
        const claw = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.09, 5), dark);
        claw.position.set(f * 0.035 + f * 0.025, -1.62, 0.1);
        claw.rotation.x = Math.PI + 0.4;
        el.add(claw);
      }
      sh.add(el);
      sh.rotation.z = 0.08 * s;
      this.body3.add(sh);
      this.arms.push(sh);
    }
    // Head: smooth, eyeless egg with a dark hollow for a face
    this.head.position.set(0, 3.05, 0.02);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 14), this.skin);
    skull.scale.set(0.85, 1.25, 0.9);
    skull.castShadow = true;
    this.head.add(skull);
    const hollow = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), dark);
    hollow.scale.set(1, 1.3, 0.45);
    hollow.position.set(0, -0.02, 0.13);
    this.head.add(hollow);
    for (const s of [-1, 1]) {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 3, 2.6), transparent: true });
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), mat);
      eye.position.set(0.045 * s, 0.03, 0.19);
      this.head.add(eye);
      this.eyes.push(eye);
      this.eyeMats.push(mat);
    }
    // A jaw that unhinges much too far, lined with needle teeth
    const gum = new THREE.MeshStandardMaterial({ color: 0x3a0608, roughness: 0.5, emissive: 0x200000, transparent: true });
    const tooth = new THREE.MeshStandardMaterial({ color: 0xe8e2c8, roughness: 0.4, transparent: true });
    this.jaw.position.set(0, -0.1, 0.06);
    const lower = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), this.skin);
    lower.scale.set(0.9, 1.6, 1.1);
    this.jaw.add(lower);
    const throat = new THREE.Mesh(new THREE.CircleGeometry(0.12, 16), gum);
    throat.rotation.x = -Math.PI / 2;
    throat.scale.set(0.95, 1.25, 1);
    throat.position.set(0, 0.0, 0.02);
    this.jaw.add(throat);
    const toothGeo = new THREE.ConeGeometry(0.011, 0.07, 4);
    for (let i = 0; i < 11; i++) {
      const a = (i / 10 - 0.5) * 2.6;
      const lowT = new THREE.Mesh(toothGeo, tooth);
      lowT.position.set(Math.sin(a) * 0.12, 0.03, Math.cos(a) * 0.14);
      this.jaw.add(lowT);
      const upT = new THREE.Mesh(toothGeo, tooth);
      upT.rotation.x = Math.PI;
      upT.position.set(Math.sin(a) * 0.12, -0.08, Math.cos(a) * 0.13 + 0.05);
      this.head.add(upT);
    }
    this.head.add(this.jaw);
    this.body3.add(this.head);
    this.root.add(this.body3);
    scene.add(this.root);
    this.root.position.copy(this.pos);
    this.setOpacity(0);
  }

  get alive(): boolean {
    return this.state !== 'dead';
  }

  get center(): THREE.Vector3 {
    return this.pos.clone().add(new THREE.Vector3(0, 2.3, 0));
  }

  get gone(): boolean {
    return this.state === 'dead' && this.deathT > 2.5;
  }

  /** Can it be hit right now? (Not while it's mid-vanish.) */
  private get solid(): boolean {
    return this.state !== 'vanish' && this.state !== 'appear' && this.state !== 'emerge' && this.state !== 'portalIn' && this.state !== 'portalOut';
  }

  /** Knocked out by a friend in multiplayer (the shared health ran out over there). */
  kill(): void {
    if (!this.alive) return;
    this.hp = 0;
    this.set('dead');
    audio.play('growl', { at: this.pos, pitch: 1.8, vol: 1.4 });
    this.vfx.explosion(this.center, 2.2, { tint: new THREE.Color(1, 0.95, 0.6), debrisColors: [0xcfc7a8, 0xffffff, 0x1a1712] });
  }

  hit(damage: number, dir: THREE.Vector3, o: { splash: boolean; remote: boolean; weapon: WeaponId; impulse: number }): boolean {
    if (!this.alive || !this.solid) return false;
    this.hp -= damage;
    this.flash = 0.1;
    this.unseen = 0;
    if (o.impulse > 12) this.body.vel.addScaledVector(dir.clone().setY(0).normalize(), o.impulse * 0.05);
    if (this.hp <= 0) {
      this.hp = 0;
      this.set('dead');
      audio.play('growl', { at: this.pos, pitch: 1.8, vol: 1.4 });
      this.vfx.explosion(this.center, 2.2, { tint: new THREE.Color(1, 0.95, 0.6), debrisColors: [0xcfc7a8, 0xffffff, 0x1a1712] });
      return true;
    }
    return false;
  }

  private set(s: FState): void {
    this.state = s;
    this.stateT = 0;
  }

  private setOpacity(o: number): void {
    this.skin.opacity = o;
    this.skin.transparent = o < 1;
    this.root.visible = o > 0.02;
    for (const e of this.eyes) (e.material as THREE.MeshBasicMaterial).opacity = o;
    this.jaw.traverse((x) => { const m = (x as THREE.Mesh).material as THREE.Material | undefined; if (m && m !== this.skin) m.opacity = o; });
    this.head.children.forEach((x) => { const m = (x as THREE.Mesh).material as THREE.Material | undefined; if (m && m !== this.skin && !this.eyeMats.includes(m as THREE.MeshBasicMaterial)) { m.transparent = true; m.opacity = o; } });
  }

  /** Is there a wall between these two points? */
  private clear(a: THREE.Vector3, b: THREE.Vector3, cols: readonly Collider[]): boolean {
    const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x), minZ = Math.min(a.z, b.z), maxZ = Math.max(a.z, b.z);
    for (const c of cols) {
      if (c === this.collider || c.kind !== 'box') continue;
      if (c.maxX < minX || c.minX > maxX || c.maxZ < minZ || c.minZ > maxZ) continue;
      const h = segmentHitsCollider(c, a, b);
      if (h && h.t > 0.02 && h.t < 0.98) return false;
    }
    return true;
  }

  update(dt: number, world: World): void {
    this.t += dt;
    this.stateT += dt;
    this.flash = Math.max(0, this.flash - dt);
    this.rage = Math.max(0, this.rage - dt);
    this.lungeCd -= dt;
    this.stareCd -= dt;
    this.whisperCd -= dt;
    this.portalCd -= dt;
    for (let i = this.portals.length - 1; i >= 0; i--) {
      this.portals[i].update(dt);
      if (this.portals[i].done) this.portals.splice(i, 1);
    }
    const pl = this.hooks.player();
    const to = pl.feet.clone().sub(this.pos).setY(0);
    const d = to.length();
    const angry = this.hp < this.maxHp * 0.4;
    const plSpeed = Math.hypot(pl.vel.x, pl.vel.z);
    this.farT = pl.active && d > 16 ? this.farT + dt : 0;
    const v = this.body.vel;
    let speed = 0;
    let face = Math.atan2(to.x, to.z);

    // Does the player have it on screen (and not behind a wall)?
    const cam = this.hooks.camera();
    const head = this.pos.clone().add(new THREE.Vector3(0, 2.6, 0));
    const toMe = head.clone().sub(cam.pos);
    const midCols = world.dynamicColliders; // the Backrooms walls (checked along the whole line)
    const seen = this.solid && toMe.length() < 60 && toMe.normalize().dot(cam.dir) > 0.8 && this.clear(cam.pos, head, midCols);
    this.unseen = seen ? 0 : this.unseen + dt;
    this.blinkCd -= dt;

    switch (this.state) {
      case 'emerge':
        this.setOpacity(Math.min(1, this.stateT / 1.5));
        if (this.stateT > 1.5) this.set('hunt');
        break;
      case 'hunt': {
        speed = (angry ? 5.2 : 4.5) * (d < 30 ? 1 : 1.25) * (this.rage > 0 ? 1.5 : 1);
        // Driving away doesn't save you: it keeps pace with whatever you're in
        if (plSpeed > speed) speed = Math.min(14, plSpeed + 0.8);
        if (!pl.active) speed = 1.2;
        // Same room or a clear line: straight for you. Otherwise follow the maze.
        const target = d < 7 && this.clear(this.pos.clone().setY(this.pos.y + 1), pl.feet.clone().setY(pl.feet.y + 0.3), midCols) ? pl.feet : this.nextWaypoint(pl.feet);
        const dir = target.clone().sub(this.pos).setY(0);
        if (dir.lengthSq() > 0.01) dir.normalize();
        v.x += (dir.x * speed - v.x) * Math.min(1, dt * 6);
        v.z += (dir.z * speed - v.z) * Math.min(1, dt * 6);
        face = Math.atan2(dir.x, dir.z);
        const lineClear = d < 10 && this.clear(this.pos.clone().setY(this.pos.y + 1), pl.feet.clone().setY(pl.feet.y + 0.3), midCols);
        if (d < 2.8 && pl.active) { this.set('windup'); audio.play('growl', { at: this.pos, pitch: 1.2 }); }
        // Clear shot at you from a few rooms off: it LUNGES
        else if (pl.active && lineClear && d > 4 && d < 9.5 && this.lungeCd <= 0) {
          this.set('lunge');
          this.lungeCd = angry ? 3 : 5;
          audio.play('shriek', { at: this.pos, pitch: 0.7, vol: 0.6 });
        }
        // You're looking right at it, far off: it stops dead… and stares back. Then it runs.
        else if (pl.active && seen && d > 11 && d < 35 && this.stareCd <= 0) {
          this.set('stare');
          this.stareCd = 12 + Math.random() * 8;
          audio.play('bone-crack', { at: this.pos, vol: 1.2 });
        }
        // Not watching it? It's gone… and right behind you
        else if (pl.active && this.unseen > (angry ? 1.4 : 2.2) && this.blinkCd <= 0 && d > 7) {
          this.behind = Math.random() < (angry ? 0.5 : 0.35);
          // Most of the time it goes through a wall portal; sometimes it's just… behind you
          if (this.behind || !this.startPortal(false)) {
            this.set('vanish');
            audio.play('dark-blink', { at: this.pos, pitch: 0.5 });
          }
        }
        // Outrunning it (the Cheese Car)? It cuts you off up ahead, even if you're watching
        else if (pl.active && this.farT > 1.8 && this.blinkCd <= -2) {
          this.behind = false;
          if (!this.startPortal(true)) {
            this.set('vanish');
            audio.play('dark-blink', { at: this.pos, pitch: 0.4 });
          }
        }
        // A few rooms away the long way round? It takes a shortcut through the wall, even while you watch
        else if (pl.active && this.portalCd <= 0 && this.blinkCd <= 0 && d > 7 && this.roomsAway() >= 2 && Math.random() < dt * 0.8) {
          this.startPortal(false);
        }
        // Heavy footsteps when it's out of sight, and whispering when it's close
        this.stepT -= dt * Math.max(1, speed / 3);
        if (this.stepT <= 0) { this.stepT = 0.55; if (!seen && d < 26) audio.play('stalk', { at: this.pos, vol: 0.6 + (1 - d / 26) * 0.8 }); }
        if (this.whisperCd <= 0 && d < 14) { this.whisperCd = 3 + Math.random() * 4; audio.play('whisper', { at: this.pos, vol: 1.2 }); }
        break;
      }
      case 'stare':
        v.multiplyScalar(Math.exp(-12 * dt));
        face = Math.atan2(to.x, to.z);
        if (this.stateT > 1.4) {
          this.set('hunt');
          this.rage = 3;
          audio.play('shriek', { at: this.pos, pitch: 0.55, vol: 0.8 });
          this.hooks.shake(0.2);
        }
        break;
      case 'lunge': {
        const dir = to.clone().normalize();
        v.x = dir.x * 13;
        v.z = dir.z * 13;
        face = Math.atan2(dir.x, dir.z);
        if (d < 2.6 || this.stateT > 0.55) { this.set('windup'); }
        break;
      }
      case 'windup':
        v.multiplyScalar(Math.exp(-10 * dt));
        if (this.stateT > (angry ? 0.35 : 0.5)) { this.set('swipe'); this.swipeHit = false; audio.play('throw', { at: this.pos, pitch: 0.5 }); }
        break;
      case 'swipe':
        if (!this.swipeHit && this.stateT > 0.08) {
          this.swipeHit = true;
          if (pl.active && d < 3.3) {
            const dir = to.clone().normalize();
            this.hooks.damagePlayer(angry ? 95 : 75, dir, 10);
            this.hooks.shake(0.5);
          }
        }
        v.x = Math.sin(this.yaw) * 2;
        v.z = Math.cos(this.yaw) * 2;
        if (this.stateT > 0.3) this.set('recover');
        break;
      case 'recover':
        v.multiplyScalar(Math.exp(-6 * dt));
        if (this.stateT > (angry ? 0.35 : 0.6)) this.set('hunt');
        break;
      case 'vanish':
        v.set(0, v.y, 0);
        this.setOpacity(1 - this.stateT / 0.35);
        if (this.stateT > 0.35) {
          const cutOff = this.farT > 1.8;
          const placed = this.behind ? this.blinkBehind(pl.feet, cam.dir, midCols)
            : cutOff ? this.blinkAhead(pl.feet, pl.vel) : false;
          if (!placed) this.blinkTo(pl.feet, cam.dir);
          this.behind = this.behind && placed;
          this.set('appear');
          this.blinkCd = angry ? 3 : 4.5;
          this.farT = 0;
          if (this.behind) this.hooks.scare();
        }
        break;
      case 'appear': {
        // Right behind you it's just THERE; elsewhere it fades in out of the flicker
        const fade = this.behind ? 0.05 : 0.5;
        this.setOpacity(Math.min(1, this.stateT / fade));
        if (this.stateT > fade) {
          if (this.behind) { this.set('windup'); this.behind = false; }
          else { this.set('hunt'); audio.play('growl', { at: this.pos, pitch: 1.1, vol: 0.9 }); }
        }
        break;
      }
      case 'portalIn': {
        // Walks up to the portal, then sinks into the wall and is gone
        const P = this.portalIn!;
        const n = P.face.normal;
        v.set(0, v.y, 0);
        face = Math.atan2(-n.x, -n.z);
        const front = P.face.pos.clone().addScaledVector(n, 0.35);
        if (P.sinkT < 0) {
          const step = front.clone().sub(this.pos).setY(0);
          const len = step.length(), go = 6 * dt;
          if (len <= go || this.stateT > 2.5) { this.pos.x = front.x; this.pos.z = front.z; P.sinkT = 0; }
          else {
            this.pos.x += (step.x / len) * go; this.pos.z += (step.z / len) * go;
            v.x = (step.x / len) * 6; v.z = (step.z / len) * 6; // just for the walk cycle (no physics here)
          }
        } else {
          P.sinkT += dt;
          const k = Math.min(1, P.sinkT / 0.45);
          this.pos.x = front.x - n.x * k * 1.0;
          this.pos.z = front.z - n.z * k * 1.0;
          this.setOpacity(1 - k);
          if (k >= 1) this.exitPortal(pl, cam, midCols, P.cutOff);
        }
        break;
      }
      case 'portalOut': {
        // The far portal tears open first (that's your warning)… then it steps out
        const P = this.portalOut!;
        const n = P.face.normal;
        v.set(0, v.y, 0);
        face = Math.atan2(n.x, n.z);
        const e = Math.max(0, Math.min(1, (this.stateT - 0.7) / 0.7));
        this.pos.x = P.face.pos.x + n.x * (-0.6 + e * 2.2);
        this.pos.z = P.face.pos.z + n.z * (-0.6 + e * 2.2);
        // Invisible while the hole opens, then it fades in as it steps out
        this.setOpacity(this.stateT < 0.7 ? 0 : Math.min(1, e * 2.5));
        if (e >= 1) {
          this.set('hunt');
          this.portalOut = null;
          P.portal.close();
          this.path = null;
          audio.play('growl', { at: this.pos, pitch: 1.05, vol: 1 });
        }
        break;
      }
      case 'dead':
        this.deathT += dt;
        v.set(0, v.y, 0);
        this.setOpacity(Math.max(0, 1 - this.deathT / 2.2));
        this.body3.rotation.x = Math.min(1.4, this.deathT * 1.4);
        break;
    }

    if (this.state !== 'vanish' && this.state !== 'appear' && this.state !== 'portalIn' && this.state !== 'portalOut') moveBody(this.body, dt, world.collidersNear(this.pos.x, this.pos.z).filter((c) => c !== this.collider), { groundAt: (x, z) => world.groundAt(x, z), isBlocked: () => false }, 0.4, 14);

    // Turn (snappy, unnatural)
    const dy = Math.atan2(Math.sin(face - this.yaw), Math.cos(face - this.yaw));
    if (this.state === 'hunt' || this.state === 'windup' || this.state === 'emerge' || this.state === 'lunge' || this.state === 'portalIn') this.yaw += dy * Math.min(1, dt * 9);
    else if (this.state === 'portalOut') this.yaw = face;
    else if (this.state === 'stare') this.yaw += dy * Math.min(1, dt * 30);

    // Animation: a stiff, jerky lope; arms up for the swipe; head ticks and tilts
    const spd = Math.hypot(v.x, v.z);
    const gait = this.t * (3 + spd * 1.3);
    this.legs.forEach((l, i) => (l.rotation.x = Math.sin(gait + i * Math.PI) * Math.min(0.8, spd * 0.16)));
    const armUp = this.state === 'windup' ? Math.min(1, this.stateT / 0.3) : this.state === 'swipe' ? 1 - this.stateT / 0.3 : 0;
    this.arms.forEach((a, i) => {
      const s = i === 0 ? -1 : 1;
      a.rotation.x = -armUp * 2.6 + (this.state === 'swipe' ? this.stateT * 6 : Math.sin(gait + i * Math.PI) * Math.min(0.5, spd * 0.1));
      a.rotation.z = 0.08 * s + armUp * 0.3 * s;
    });
    // Head: ticks and tilts; while staring it cocks right over sideways and holds still
    if (this.state === 'stare') {
      this.head.rotation.z += (1.25 - this.head.rotation.z) * Math.min(1, dt * 20);
      this.head.rotation.y = 0;
    } else {
      if (Math.random() < dt * 3) this.head.rotation.z = (Math.random() - 0.5) * 0.9;
      this.head.rotation.y = Math.sin(this.t * 0.7) * 0.2;
      // Every so often the head snaps right round backwards for a moment
      if (Math.random() < dt * 0.25 * (0.3 + this.dread)) { this.head.rotation.y = Math.PI; audio.play('bone-crack', { at: this.pos, vol: 0.9 }); }
    }
    // Neck stretches out toward you before the swipe
    const reach = this.state === 'windup' ? Math.min(1, this.stateT / 0.25) : this.state === 'swipe' ? 1 - this.stateT / 0.3 : this.state === 'lunge' ? 0.6 : 0;
    this.head.position.set(0, 3.05 + reach * 0.45, 0.02 + reach * 0.35);
    // The jaw hangs open when it's close, and drops right down to its chest to swipe
    const wantJaw = this.state === 'windup' || this.state === 'swipe' || this.state === 'lunge' ? 1
      : this.state === 'stare' ? 0.7 : this.state === 'hunt' && d < 10 ? 0.35 + Math.sin(this.t * 13) * 0.08 : 0.05;
    this.jawOpen += (wantJaw - this.jawOpen) * Math.min(1, dt * 14);
    this.jaw.rotation.x = this.jawOpen * 1.2;
    this.jaw.position.y = -0.1 - this.jawOpen * 0.12;
    // Glitching: it jitters in place, worse the closer it is
    this.glitchT -= dt;
    if (this.glitchT <= 0 && this.alive && Math.random() < dt * (1 + this.dread * 10)) {
      this.glitchT = 0.04 + Math.random() * 0.08;
      this.body3.position.x = (Math.random() - 0.5) * 0.4;
      this.body3.position.z = (Math.random() - 0.5) * 0.4;
      for (const a of this.arms) a.rotation.y = (Math.random() - 0.5) * 1.2;
    } else if (this.glitchT <= 0) {
      this.body3.position.x = 0;
      this.body3.position.z = 0;
      for (const a of this.arms) a.rotation.y = 0;
    }
    this.body3.position.y = Math.abs(Math.sin(gait)) * Math.min(0.08, spd * 0.02);
    // Hunched forward, and hunched lower still when it lunges
    if (this.state !== 'dead') this.body3.rotation.x = this.state === 'windup' ? -0.15 : this.state === 'lunge' ? 0.45 : 0.28;
    this.skin.emissive.setRGB(this.flash > 0 ? 0.9 : 0, this.flash > 0 ? 0.2 : 0, 0);
    // Eyes: pale pinpricks far off, burning red up close
    const red = Math.min(1, this.dread * 1.4 + (this.state === 'stare' || this.rage > 0 ? 0.6 : 0));
    for (const m of this.eyeMats) m.color.setRGB(3 + red * 5, 3 * (1 - red) + 0.1, 2.6 * (1 - red) + 0.05);
    for (const e of this.eyes) e.scale.setScalar(1 + red * 1.2);
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    const c = this.collider;
    c.x = this.pos.x; c.z = this.pos.z; c.minY = this.pos.y; c.maxY = this.pos.y + TALL;
    c.disabled = !this.solid || !this.alive;
    // How scared should you be (drives the flickering lights + heartbeat)
    const want = this.alive && this.solid ? Math.max(0, 1 - d / 32) : 0;
    this.dread += (want - this.dread) * Math.min(1, dt * 3);
  }

  /** Follow the maze toward the player: aim for the doorway into the next room. */
  private nextWaypoint(target: THREE.Vector3): THREE.Vector3 {
    const o = this.origin, m = this.map;
    const me = m.cellOf(this.pos.x, this.pos.z, o.x, o.z), them = m.cellOf(target.x, target.z, o.x, o.z);
    if (!me || !them) return target;
    const key = them[0] * 1000 + them[1];
    if (!this.path || this.path.to !== key) this.path = { to: key, dist: m.distancesFrom(them[0], them[1]) };
    if (me[0] === them[0] && me[1] === them[1]) return target;
    const step = m.stepToward(me[0], me[1], this.path.dist);
    if (!step) return target;
    const door = m.edgeMid(me[0], me[1], step[0], step[1], o.x, o.z, this.pos.y);
    // Line up with the doorway first, then go through it
    const axisX = step[0] !== me[0];
    const off = axisX ? Math.abs(this.pos.z - door.z) : Math.abs(this.pos.x - door.x);
    if (off > 0.9) return axisX ? new THREE.Vector3(door.x - (step[0] - me[0]) * 1.5, door.y, door.z) : new THREE.Vector3(door.x, door.y, door.z - (step[1] - me[1]) * 1.5);
    return m.center(step[0], step[1], o.x, o.z, this.pos.y);
  }

  /** How many rooms away the player is, walking the maze (0 if unknown). */
  private roomsAway(): number {
    const o = this.origin, me = this.map.cellOf(this.pos.x, this.pos.z, o.x, o.z);
    if (!me || !this.path) return 0;
    return Math.max(0, this.path.dist[me[0] * this.map.n + me[1]]);
  }

  /** Tear a portal in the nearest wall of this room and head into it. False if there's no wall here. */
  private startPortal(cutOff: boolean): boolean {
    const o = this.origin, me = this.map.cellOf(this.pos.x, this.pos.z, o.x, o.z);
    if (!me) return false;
    const faces = this.map.wallFaces(me[0], me[1], o.x, o.z, o.y);
    if (!faces.length) return false;
    let best = faces[0], bd = Infinity;
    for (const f of faces) {
      const dd = f.pos.distanceTo(this.pos.clone().setY(o.y));
      if (dd < bd) { bd = dd; best = f; }
    }
    const portal = new WallPortal(this.scene, best.pos, best.normal, 4);
    this.portals.push(portal);
    this.portalIn = { face: best, portal, sinkT: -1, cutOff };
    this.portalCd = 5 + Math.random() * 3;
    this.set('portalIn');
    audio.play('portal-open', { at: best.pos, vol: 1 });
    return true;
  }

  /** Through the wall… and out of another portal near the player, on a wall they can see if there is one. */
  private exitPortal(pl: { feet: THREE.Vector3; vel: THREE.Vector3 }, cam: { pos: THREE.Vector3; dir: THREE.Vector3 }, cols: readonly Collider[], cutOff: boolean): void {
    const P = this.portalIn!;
    this.portalIn = null;
    P.portal.close();
    audio.play('portal-close', { at: P.face.pos, vol: 0.7 });
    const face = this.pickExit(pl, cam, cols, cutOff);
    this.blinkCd = this.hp < this.maxHp * 0.4 ? 3 : 4.5;
    this.farT = 0;
    this.unseen = 0;
    this.path = null;
    this.body.vel.set(0, 0, 0);
    if (!face) {
      // No good wall near them: fall back to the old flicker-in somewhere close
      this.blinkTo(pl.feet, cam.dir);
      this.set('appear');
      return;
    }
    const portal = new WallPortal(this.scene, face.pos, face.normal, 3.2);
    this.portals.push(portal);
    this.portalOut = { face, portal };
    this.pos.set(face.pos.x - face.normal.x * 0.6, this.origin.y, face.pos.z - face.normal.z * 0.6);
    this.yaw = Math.atan2(face.normal.x, face.normal.z);
    this.set('portalOut');
    audio.play('portal-open', { at: face.pos, vol: 1.3, pitch: 0.85 });
  }

  private pickExit(pl: { feet: THREE.Vector3; vel: THREE.Vector3 }, cam: { pos: THREE.Vector3; dir: THREE.Vector3 }, cols: readonly Collider[], cutOff: boolean): Face | null {
    const o = this.origin, m = this.map;
    const them = m.cellOf(pl.feet.x, pl.feet.z, o.x, o.z);
    if (!them) return null;
    const dist = m.distancesFrom(them[0], them[1]);
    const sp = Math.hypot(pl.vel.x, pl.vel.z);
    const camFlat = cam.dir.clone().setY(0).normalize();
    let best: Face | null = null, bs = -Infinity;
    for (let c = 0; c < dist.length; c++) {
      if (dist[c] < 0 || dist[c] > 3) continue;
      for (const f of m.wallFaces(Math.floor(c / m.n), c % m.n, o.x, o.z, o.y)) {
        const off = f.pos.clone().sub(pl.feet).setY(0);
        const dd = off.length();
        if (dd < 4.5 || dd > 20) continue;
        // Can they see this wall? (in front of the camera, nothing in the way, facing them)
        const mouth = f.pos.clone().addScaledVector(f.normal, 0.3).setY(o.y + 1.8);
        const look = mouth.clone().sub(cam.pos);
        const facing = f.normal.dot(cam.pos.clone().sub(f.pos).setY(0)) > 0;
        const visible = facing && look.normalize().dot(cam.dir) > 0.55 && this.clear(cam.pos, mouth, cols);
        let score = (visible ? 10 : 0) - Math.abs(dd - 9) * 0.35 + Math.random();
        if (cutOff && sp > 1) score += off.normalize().dot(new THREE.Vector3(pl.vel.x / sp, 0, pl.vel.z / sp)) * 6;
        else score += off.normalize().dot(camFlat) * 1.5;
        if (score > bs) { bs = score; best = f; }
      }
    }
    return best;
  }

  /** Jump scare: reappear a few metres right behind the player (if there's room). */
  private blinkBehind(target: THREE.Vector3, camDir: THREE.Vector3, cols: readonly Collider[]): boolean {
    const back = camDir.clone().setY(0).normalize().multiplyScalar(-1);
    for (const dist of [3.2, 2.6, 4]) {
      const at = target.clone().addScaledVector(back, dist);
      at.y = this.origin.y;
      if (!this.map.cellOf(at.x, at.z, this.origin.x, this.origin.z)) continue;
      if (!this.clear(target.clone().setY(target.y + 0.5), at.clone().setY(at.y + 0.5), cols)) continue;
      this.pos.copy(at);
      this.body.vel.set(0, 0, 0);
      this.path = null;
      this.yaw = Math.atan2(target.x - at.x, target.z - at.z);
      return true;
    }
    return false;
  }

  /** Cut the player off: reappear 2–4 rooms ahead of where they're heading. */
  private blinkAhead(target: THREE.Vector3, vel: THREE.Vector3): boolean {
    const o = this.origin, m = this.map;
    const them = m.cellOf(target.x, target.z, o.x, o.z);
    const sp = Math.hypot(vel.x, vel.z);
    if (!them || sp < 1) return false;
    const fwd = new THREE.Vector3(vel.x / sp, 0, vel.z / sp);
    const dist = m.distancesFrom(them[0], them[1]);
    let best: THREE.Vector3 | null = null, bestDot = 0.3;
    for (let i = 0; i < dist.length; i++) {
      if (dist[i] < 2 || dist[i] > 4) continue;
      const c = m.center(Math.floor(i / m.n), i % m.n, o.x, o.z, o.y);
      const dot = c.clone().sub(target).setY(0).normalize().dot(fwd) + Math.random() * 0.15;
      if (dot > bestDot) { bestDot = dot; best = c; }
    }
    if (!best) return false;
    this.pos.copy(best);
    this.body.vel.set(0, 0, 0);
    this.path = null;
    return true;
  }

  /** Reappear 2–4 rooms from the player, somewhere they're not looking. */
  private blinkTo(target: THREE.Vector3, camDir: THREE.Vector3): void {
    const o = this.origin, m = this.map;
    const them = m.cellOf(target.x, target.z, o.x, o.z);
    if (!them) return;
    const dist = m.distancesFrom(them[0], them[1]);
    const options: THREE.Vector3[] = [];
    for (let i = 0; i < dist.length; i++) {
      if (dist[i] < 2 || dist[i] > 4) continue;
      const c = m.center(Math.floor(i / m.n), i % m.n, o.x, o.z, o.y);
      const dir = c.clone().sub(target).setY(0).normalize();
      if (dir.dot(camDir.clone().setY(0).normalize()) < 0.2) options.push(c);
    }
    if (!options.length) return;
    this.pos.copy(options[Math.floor(Math.random() * options.length)]);
    this.body.vel.set(0, 0, 0);
    this.path = null;
  }

  dispose(): void {
    for (const p of this.portals) p.dispose();
    this.portals.length = 0;
    this.root.removeFromParent();
    this.root.traverse((x) => {
      const m = x as THREE.Mesh;
      if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    });
  }
}
