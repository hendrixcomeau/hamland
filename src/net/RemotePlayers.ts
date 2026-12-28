import * as THREE from 'three';
import { sanitizeAppearance } from '../game/Appearance';
import { BallModel } from '../combat/BallModel';
import { BALLS, BALL_IDS } from '../combat/balls';
import { carPassengerSeat } from '../combat/CheeseCar';
import { BALL, FOOT_IDS, PRIMARIES } from '../combat/weapons';
import { CONFIG } from '../game/config';
import { HamsterModel } from '../game/HamsterModel';
import { Plane } from '../game/Plane';
import { ACTIVITY_CODES, ANIM_FLAGS, HELD_CODES, type PlayerProfile, type PlayerSnapshot } from './protocol';

interface Remote {
  model: HamsterModel;
  ball: BallModel | null;
  plane: Plane | null;
  label: THREE.Sprite;
  /** 🔊 over the name tag while they talk (voice chat). */
  speaker: THREE.Sprite | null;
  name: string;
  /** Snapshots stamped with *local* receive time, oldest first. */
  buffer: { at: number; s: PlayerSnapshot }[];
  crouch: number;
  /** Which store ball their BallModel is showing (index into BALL_IDS). */
  ballLook: number;
  /** Cheese Car heading, as rendered this frame. */
  heading: number;
}

/** A friend's vehicle you can ride in: where your seat is and which way it faces. */
export interface Vehicle { kind: 'car' | 'plane'; seat: THREE.Vector3; yaw: number; quat: THREE.Quaternion }

/** What the host's raiders need to know about a remote player. */
export interface RemoteInfo {
  id: string;
  feet: THREE.Vector3;
  vel: THREE.Vector3;
  flags: number;
  noise: number;
}

function nameSprite(name: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.font = '800 30px ui-rounded, system-ui, sans-serif';
  const w = Math.min(248, ctx.measureText(name).width + 28);
  ctx.fillStyle = 'rgba(20, 16, 12, 0.6)';
  ctx.beginPath();
  ctx.roundRect((256 - w) / 2, 10, w, 44, 22);
  ctx.fill();
  ctx.fillStyle = '#fff6e0';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 128, 33, 232);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  s.scale.set(0.9, 0.225, 1);
  s.renderOrder = 12;
  return s;
}

let speakerTex: THREE.CanvasTexture | null = null;
function speakerSprite(): THREE.Sprite {
  if (!speakerTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgba(46, 160, 90, 0.9)';
    ctx.beginPath();
    ctx.arc(32, 32, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '36px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🔊', 32, 35);
    speakerTex = new THREE.CanvasTexture(c);
    speakerTex.colorSpace = THREE.SRGBColorSpace;
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: speakerTex, depthWrite: false, transparent: true }));
  s.scale.set(0.2, 0.2, 1);
  s.renderOrder = 13;
  return s;
}

/**
 * Renders other players' hamsters using snapshot interpolation: we display each
 * remote ~120ms in the past and blend between the two snapshots around that time.
 * Each has a name tag, and their own plane when they're flying.
 */
export class RemotePlayers {
  private readonly remotes = new Map<string, Remote>();
  private readonly tmp = new THREE.Vector3();

  /** Our own id, and where our own vehicle's passenger seat is (so riders show up in it). */
  localId = '';
  localSeat: (() => Vehicle | null) | null = null;

  constructor(private readonly scene: THREE.Scene) {}

  nameOf(id: string): string {
    return this.remotes.get(id)?.name ?? 'Hamster';
  }

  /** The vehicle a remote player is driving right now (as we see it), with its passenger seat. */
  vehicleOf(id: string): Vehicle | null {
    const r = this.remotes.get(id);
    if (!r || !r.buffer.length) return null;
    const last = r.buffer[r.buffer.length - 1].s;
    if (last.flags & ANIM_FLAGS.RIDING) return null;
    if (r.plane?.group.visible) {
      r.plane.group.updateMatrixWorld();
      return { kind: 'plane', seat: r.plane.backSeat(), yaw: r.model.root.rotation.y, quat: r.plane.group.quaternion.clone() };
    }
    if (r.ball?.root.visible && BALL_IDS[r.ballLook] === 'cheese') {
      return { kind: 'car', seat: carPassengerSeat(r.ball.root.position, r.heading), yaw: r.heading, quat: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r.heading) };
    }
    return null;
  }

  /** Who (if anyone) is riding with this player. */
  riderOf(driverId: string): string | null {
    for (const [id, r] of this.remotes) {
      const b = r.buffer[r.buffer.length - 1]?.s;
      if (b && (b.flags & ANIM_FLAGS.RIDING) && b.ride === driverId) return id;
    }
    return null;
  }

  /** A friend's Cheese Car or plane with a free seat, within reach. */
  nearVehicle(pos: THREE.Vector3, reach = 2.6): { id: string; kind: 'car' | 'plane' } | null {
    for (const id of this.remotes.keys()) {
      const v = this.vehicleOf(id);
      if (!v || this.riderOf(id)) continue;
      const r = this.remotes.get(id)!;
      const at = v.kind === 'plane' ? r.plane!.group.position : r.ball!.root.position;
      if (Math.hypot(at.x - pos.x, at.z - pos.z) < reach + (v.kind === 'plane' ? 0.4 : 0) && Math.abs(at.y - pos.y) < 2) return { id, kind: v.kind };
    }
    return null;
  }

  add(profile: PlayerProfile): void {
    const existing = this.remotes.get(profile.id);
    if (existing) {
      if (profile.appearance) existing.model.setAppearance(sanitizeAppearance(profile.appearance));
      if (profile.name && profile.name !== existing.name) this.setName(existing, profile.name);
      return;
    }
    const model = new HamsterModel(sanitizeAppearance(profile.appearance));
    model.setFurDetail(2);
    this.scene.add(model.root);
    const label = nameSprite(profile.name || 'Hamster');
    this.scene.add(label);
    this.remotes.set(profile.id, { model, ball: null, plane: null, label, speaker: null, name: profile.name || 'Hamster', buffer: [], crouch: 0, ballLook: 0, heading: 0 });
  }

  private setName(r: Remote, name: string): void {
    r.name = name;
    r.label.removeFromParent();
    (r.label.material as THREE.SpriteMaterial).map?.dispose();
    r.label.material.dispose();
    r.label = nameSprite(name);
    this.scene.add(r.label);
  }

  setAppearance(id: string, appearance: unknown): void {
    this.remotes.get(id)?.model.setAppearance(sanitizeAppearance(appearance));
  }

  /** Where a player's voice comes from (their hamster, or their plane). */
  headOf(id: string): THREE.Vector3 | null {
    const r = this.remotes.get(id);
    if (!r || !r.model.root.visible && !r.plane?.group.visible) return null;
    if (r.plane?.group.visible) return r.plane.group.position.clone();
    return r.model.root.position.clone().add(new THREE.Vector3(0, 0.3, 0));
  }

  /** Show / hide the 🔊 over a player's name tag. */
  setSpeaking(id: string, on: boolean): void {
    const r = this.remotes.get(id);
    if (!r) return;
    if (on && !r.speaker) { r.speaker = speakerSprite(); this.scene.add(r.speaker); }
    if (r.speaker) r.speaker.visible = on && r.label.visible;
  }

  /** Hit spheres for the combat system (the shooter decides hits on remote players). */
  targets(): { id: string; center: THREE.Vector3; radius: number }[] {
    const out: { id: string; center: THREE.Vector3; radius: number }[] = [];
    for (const [id, r] of this.remotes) {
      if (r.plane?.group.visible) continue;
      const inBall = !!r.ball?.root.visible;
      out.push({ id, center: r.model.root.position.clone().add(new THREE.Vector3(0, inBall ? BALL.radius : 0.2, 0)), radius: inBall ? BALL.radius + 0.1 : 0.3 });
    }
    return out;
  }

  /** Latest known state of every remote player (for the host's raiders). */
  infos(): RemoteInfo[] {
    const out: RemoteInfo[] = [];
    for (const [id, r] of this.remotes) {
      const b = r.buffer;
      if (!b.length) continue;
      const c = b[b.length - 1].s, a = b.length > 1 ? b[b.length - 2] : null;
      const feet = new THREE.Vector3(...c.p);
      const vel = new THREE.Vector3();
      if (a) {
        const dt = (b[b.length - 1].at - a.at) / 1000;
        if (dt > 0.01) vel.copy(feet).sub(new THREE.Vector3(...a.s.p)).divideScalar(dt);
      }
      out.push({ id, feet, vel, flags: c.flags, noise: c.nz ?? 0 });
    }
    return out;
  }

  /** Where everyone is (for the host's world: which areas to keep alive). */
  positions(): THREE.Vector3[] {
    return this.infos().map((i) => i.feet);
  }

  remove(id: string): void {
    const r = this.remotes.get(id);
    if (!r) return;
    r.ball?.dispose();
    r.plane?.dispose();
    r.model.dispose();
    r.label.removeFromParent();
    r.speaker?.removeFromParent();
    r.speaker?.material.dispose();
    this.remotes.delete(id);
  }

  clear(): void {
    for (const id of [...this.remotes.keys()]) this.remove(id);
  }

  push(s: PlayerSnapshot): void {
    let r = this.remotes.get(s.id);
    if (!r) {
      this.add({ id: s.id, name: 'Hamster', appearance: null });
      r = this.remotes.get(s.id)!;
    }
    const last = r.buffer[r.buffer.length - 1];
    if (last && s.seq <= last.s.seq) return; // out of order on the unreliable channel
    r.buffer.push({ at: performance.now(), s });
    if (r.buffer.length > 30) r.buffer.shift();
  }

  update(dt: number): void {
    const renderAt = performance.now() - CONFIG.net.interpolationDelayMs;
    // Drivers first, then anyone riding with them (they sit in the driver's seat as we see it)
    const riding = (r: Remote) => ((r.buffer[r.buffer.length - 1]?.s.flags ?? 0) & ANIM_FLAGS.RIDING) !== 0;
    const order = [...this.remotes.values()].sort((a, b) => Number(riding(a)) - Number(riding(b)));
    for (const r of order) {
      const b = r.buffer;
      if (b.length === 0) { r.model.root.visible = r.label.visible = false; continue; }
      r.model.root.visible = r.label.visible = true;
      let i = b.length - 1;
      while (i > 0 && b[i - 1].at > renderAt) i--;
      const a = b[Math.max(0, i - 1)];
      const c = b[i];
      const span = c.at - a.at;
      const t = span > 0 ? THREE.MathUtils.clamp((renderAt - a.at) / span, 0, 1) : 1;
      this.tmp.set(...a.s.p).lerp(new THREE.Vector3(...c.s.p), t);
      r.model.root.position.copy(this.tmp);
      const dy = Math.atan2(Math.sin(c.s.yaw - a.s.yaw), Math.cos(c.s.yaw - a.s.yaw));
      r.model.root.quaternion.identity();
      r.model.root.rotation.y = a.s.yaw + dy * t;
      const f = c.s.flags;
      const bs = c.s.ball;
      if ((f & ANIM_FLAGS.IN_BALL) && bs && bs.length >= 8) {
        if (!r.ball) { r.ball = new BallModel(); this.scene.add(r.ball.root); }
        // Their store ball (the Cheese Car looks like a car, not a ball)
        const look = Math.max(0, Math.min(BALL_IDS.length - 1, (bs[10] ?? 0) | 0));
        if (look !== r.ballLook || !r.ball.root.userData.looked) { r.ballLook = look; r.ball.root.userData.looked = true; r.ball.setVariant(BALLS[BALL_IDS[look]].look, 0xffb347); }
        const car = BALL_IDS[look] === 'cheese';
        if (car) r.heading = bs[11] ?? r.model.root.rotation.y;
        // In the car the hamster sits CHEESE_SEAT above the ball's base; in a ball it runs at the bottom
        const center = this.tmp.clone().add(new THREE.Vector3(0, car ? BALL.radius - 0.16 : BALL.radius, 0));
        r.ball.update(dt, {
          center,
          roll: new THREE.Quaternion(bs[0], bs[1], bs[2], bs[3]).normalize(),
          aimYaw: bs[4], aimPitch: [bs[5], bs[6]], heat: 0, deploy: bs[7],
          weapon: PRIMARIES[bs[8] | 0] ?? 'seed', charge: Math.min(1, Math.max(0, bs[9] ?? 0)),
          heading: car ? r.heading : undefined, drift: car ? bs[12] ?? 0 : undefined,
        });
      } else if (r.ball) r.ball.root.visible = false;
      // Their own plane, with them in the cockpit
      const pl = c.s.pl;
      if ((f & ANIM_FLAGS.IN_PLANE) && pl && pl.length >= 8) {
        if (!r.plane) r.plane = new Plane(this.scene);
        const q = new THREE.Quaternion(pl[3], pl[4], pl[5], pl[6]).normalize();
        r.plane.showRemote(new THREE.Vector3(pl[0], pl[1], pl[2]), q, pl[7], dt);
        r.plane.seat(r.model.root.position);
        r.model.root.quaternion.copy(r.plane.group.quaternion);
      } else if (r.plane) r.plane.group.visible = false;
      // Riding along with someone: sit in their seat (as we see their vehicle)
      if ((f & ANIM_FLAGS.RIDING) && c.s.ride) {
        const v = c.s.ride === this.localId ? this.localSeat?.() ?? null : this.vehicleOf(c.s.ride);
        if (v) {
          r.model.root.position.copy(v.seat);
          r.model.root.quaternion.copy(v.quat);
          if (r.ball) r.ball.root.visible = false;
          if (r.plane) r.plane.group.visible = false;
        }
      }
      // Sneaking: crouch low
      r.crouch += (((f & ANIM_FLAGS.SNEAK) ? 1 : 0) - r.crouch) * (1 - Math.exp(-12 * dt));
      r.model.root.scale.set(1 + r.crouch * 0.1, 1 - r.crouch * 0.3, 1 + r.crouch * 0.06);
      r.label.position.copy(r.model.root.position).add(new THREE.Vector3(0, (f & ANIM_FLAGS.IN_BALL) ? BALL.radius * 2 + 0.35 : 0.85, 0));
      if (r.speaker) r.speaker.position.copy(r.label.position).add(new THREE.Vector3(0, 0.23, 0));
      r.model.setWeapon(!(f & (ANIM_FLAGS.IN_BALL | ANIM_FLAGS.IN_PLANE)) && c.s.wpn !== undefined ? FOOT_IDS[c.s.wpn | 0] ?? null : null);
      r.model.update(dt, {
        speed: c.s.spd,
        grounded: (f & ANIM_FLAGS.GROUNDED) !== 0,
        cheekFill: c.s.cheeks,
        activity: ACTIVITY_CODES[c.s.act] ?? 'idle',
        held: HELD_CODES[c.s.held] ?? null,
        eatProgress: 0.3,
        dizzy: (f & ANIM_FLAGS.DIZZY) !== 0,
        glow: (f & ANIM_FLAGS.GLOWING) !== 0 ? 1 : 0,
      });
    }
  }
}
