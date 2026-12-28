import * as THREE from 'three';

/**
 * The rats' little propeller plane (hamster-sized, about 60 cm long), stolen
 * from their airfield. Arcade flight: it flies where the camera looks, W/S set
 * the throttle, Space pulls up and Shift dives. Land gently (not too fast, nose
 * not pointing down) or it breaks apart.
 *
 * `pos` is the point between the wheels on the ground; the hamster rides in the
 * open cockpit on top.
 */

export interface PlaneControls {
  /** -1..1: S lowers the throttle (and brakes on the ground), W raises it. */
  throttle: number;
  /** Heading to turn toward (camera yaw). */
  yaw: number;
  /** Wanted nose angle (+ = climb). */
  pitch: number;
}

export interface PlaneWorld {
  groundAt(x: number, z: number): number;
  waterDepth(x: number, z: number): number;
  /** Does this point hit something solid (tree, wall…)? */
  solidAt(p: THREE.Vector3): boolean;
}

export type CrashWhy = 'fast' | 'steep' | 'water' | 'hit' | 'net';
export type PlaneEvent = { kind: 'takeoff' } | { kind: 'landed' } | { kind: 'crash'; why: CrashWhy } | null;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Speeds in units/s (1 unit ≈ 25 cm). */
export const PLANE = { takeoff: 9, stall: 7.5, cruiseMin: 9, max: 24, landMax: 21, ceiling: 70 };

let roundelTex: THREE.Texture | null = null;
function roundel(): THREE.Texture {
  if (roundelTex) return roundelTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e8d8b0';
  ctx.beginPath(); ctx.arc(32, 32, 30, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#7a1414';
  ctx.beginPath(); ctx.arc(32, 32, 24, 0, Math.PI * 2); ctx.fill();
  // Tiny rat skull
  ctx.fillStyle = '#e8d8b0';
  ctx.beginPath(); ctx.ellipse(32, 30, 11, 9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(25, 34); ctx.lineTo(32, 48); ctx.lineTo(39, 34); ctx.fill();
  ctx.beginPath(); ctx.arc(22, 21, 5, 0, Math.PI * 2); ctx.arc(42, 21, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#7a1414';
  ctx.beginPath(); ctx.arc(28, 30, 3, 0, Math.PI * 2); ctx.arc(36, 30, 3, 0, Math.PI * 2); ctx.fill();
  roundelTex = new THREE.CanvasTexture(c);
  roundelTex.colorSpace = THREE.SRGBColorSpace;
  return roundelTex;
}

export class Plane {
  readonly group = new THREE.Group();
  private readonly prop = new THREE.Group();
  private readonly blur: THREE.Mesh;
  readonly pos = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  roll = 0;
  speed = 0;
  throttle = 0;
  grounded = true;
  /** parked: waiting for a pilot · flying: you're in it · ghost: you bailed out and it's going down · wreck: gone */
  state: 'parked' | 'flying' | 'ghost' | 'wreck' = 'parked';
  /** Has the player ever flown it (first time = "steal"). */
  stolen = false;
  private readonly prevPos = new THREE.Vector3();
  private readonly prevQ = new THREE.Quaternion();
  private readonly curQ = new THREE.Quaternion();
  private propAngle = 0;
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(scene: THREE.Scene) {
    const olive = new THREE.MeshStandardMaterial({ color: 0x5d6b3c, roughness: 0.6, metalness: 0.15 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2e3324, roughness: 0.7 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xf2c14e, roughness: 0.5 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x8a8d92, roughness: 0.35, metalness: 0.85 });
    const tyre = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.9 });
    const glass = new THREE.MeshStandardMaterial({ color: 0xa8e0ff, roughness: 0.05, transparent: true, opacity: 0.45 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      return mesh;
    };
    // Fuselage: a lathed teardrop lying along +Z (nose forward)
    const prof = [[0, -1.3], [0.08, -1.28], [0.15, -1.05], [0.24, -0.5], [0.31, 0.1], [0.33, 0.55], [0.3, 0.95], [0.22, 1.15], [0.05, 1.22]].map(([r, y]) => new THREE.Vector2(r, y));
    add(new THREE.LatheGeometry(prof, 18).rotateX(Math.PI / 2), olive, 0, 0.55, 0);
    // Yellow nose ring + spinner
    add(new THREE.CylinderGeometry(0.23, 0.29, 0.14, 18).rotateX(Math.PI / 2), yellow, 0, 0.55, 1.08);
    add(new THREE.ConeGeometry(0.1, 0.22, 14).rotateX(Math.PI / 2), yellow, 0, 0.55, 1.3);
    // Propeller (two blades) + motion-blur disc
    for (const s of [1, -1]) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.5, 0.02), dark);
      blade.position.y = s * 0.25;
      blade.rotation.y = 0.35 * s;
      this.prop.add(blade);
    }
    this.prop.position.set(0, 0.55, 1.24);
    this.group.add(this.prop);
    this.blur = new THREE.Mesh(new THREE.CircleGeometry(0.52, 24), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0, depthWrite: false }));
    this.blur.position.set(0, 0.55, 1.255);
    this.group.add(this.blur);
    // Wings (yellow tips) with rat roundels
    add(new THREE.BoxGeometry(3.4, 0.06, 0.62), olive, 0, 0.42, 0.25);
    for (const s of [1, -1]) {
      add(new THREE.BoxGeometry(0.4, 0.065, 0.62), yellow, s * 1.85, 0.42, 0.25);
      const r = add(new THREE.CircleGeometry(0.24, 20).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: roundel(), roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }), s * 1.15, 0.455, 0.25);
      r.castShadow = false;
    }
    // Tail: stabiliser + fin
    add(new THREE.BoxGeometry(1.2, 0.05, 0.36), olive, 0, 0.62, -1.05);
    const fin = add(new THREE.BoxGeometry(0.05, 0.48, 0.42), olive, 0, 0.86, -1.08);
    fin.rotation.x = -0.35;
    add(new THREE.BoxGeometry(0.055, 0.14, 0.2), yellow, 0, 1.06, -1.18);
    // Open cockpit tub + windscreen
    add(new THREE.CylinderGeometry(0.25, 0.22, 0.12, 18), dark, 0, 0.86, -0.12);
    add(new THREE.TorusGeometry(0.25, 0.035, 6, 20).rotateX(Math.PI / 2), dark, 0, 0.92, -0.12);
    const ws = add(new THREE.SphereGeometry(0.26, 16, 8, -Math.PI / 2 + 0.2, Math.PI - 0.4, 0, Math.PI / 2), glass, 0, 0.88, 0.18);
    ws.scale.set(1, 0.9, 0.5);
    ws.castShadow = false;
    // Landing gear: two main wheels under the wings, a little tail wheel
    for (const s of [1, -1]) {
      const strut = add(new THREE.CylinderGeometry(0.025, 0.025, 0.36, 6), metal, s * 0.42, 0.26, 0.42);
      strut.rotation.z = -s * 0.35;
      add(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 16).rotateZ(Math.PI / 2), tyre, s * 0.5, 0.13, 0.42);
      add(new THREE.CylinderGeometry(0.06, 0.06, 0.085, 10).rotateZ(Math.PI / 2), yellow, s * 0.5, 0.13, 0.42);
    }
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 10).rotateZ(Math.PI / 2), tyre, 0, 0.05, -1.18);
    add(new THREE.CylinderGeometry(0.015, 0.015, 0.35, 6), metal, 0, 0.24, -1.15);
    // Exhaust stubs
    for (const s of [1, -1]) add(new THREE.CylinderGeometry(0.03, 0.03, 0.18, 6).rotateX(Math.PI / 2), metal, s * 0.27, 0.5, 0.82);
    scene.add(this.group);
  }

  /** Put it down somewhere, waiting for a pilot. */
  park(at: THREE.Vector3, yaw: number): void {
    this.pos.copy(at);
    this.yaw = yaw;
    this.pitch = this.roll = this.speed = this.throttle = 0;
    this.grounded = true;
    this.state = 'parked';
    this.group.visible = true;
    this.syncPose();
    this.prevPos.copy(this.pos);
    this.prevQ.copy(this.curQ);
    this.applyPose(1);
  }

  /** Carry on flying from somewhere else (crossing the sea): keeps speed and throttle. */
  relocate(at: THREE.Vector3, yaw: number): void {
    this.pos.copy(at);
    this.yaw = yaw;
    this.pitch = this.roll = 0;
    this.grounded = false;
    this.speed = Math.max(this.speed, 14);
    this.syncPose();
    this.prevPos.copy(this.pos);
    this.prevQ.copy(this.curQ);
    this.applyPose(1);
  }

  /** World position of the cockpit seat (where the hamster's feet go). */
  seat(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(0, 0.8, -0.12).applyMatrix4(this.group.matrixWorld);
  }

  /** The seat behind the pilot, for a friend riding along. */
  backSeat(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(0, 0.78, -0.62).applyMatrix4(this.group.matrixWorld);
  }

  get forward(): THREE.Vector3 {
    return new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
  }

  get right(): THREE.Vector3 {
    return new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
  }

  get altitude(): number {
    return this.grounded ? 0 : this.lastAlt;
  }
  private lastAlt = 0;

  /** One fixed physics step. */
  step(dt: number, c: PlaneControls, w: PlaneWorld): PlaneEvent {
    this.prevPos.copy(this.pos);
    this.prevQ.copy(this.curQ);
    this.throttle = clamp(this.throttle + c.throttle * dt * 0.75, 0, 1);
    let ev: PlaneEvent = null;
    if (this.grounded) {
      const target = this.throttle * 15;
      const k = target > this.speed ? 0.7 : 0.9;
      this.speed += (target - this.speed) * (1 - Math.exp(-k * dt));
      if (c.throttle < 0) this.speed = Math.max(0, this.speed - 7 * dt); // brakes
      // Taxi toward where the camera looks (sharper when slow)
      const turn = clamp(wrap(c.yaw - this.yaw), -1, 1) * (this.speed < 0.3 ? 0.9 : 1.6) * dt;
      this.yaw = wrap(this.yaw + turn);
      this.pitch *= Math.exp(-8 * dt);
      this.roll *= Math.exp(-8 * dt);
      this.pos.x += Math.sin(this.yaw) * this.speed * dt;
      this.pos.z += Math.cos(this.yaw) * this.speed * dt;
      this.pos.y = w.groundAt(this.pos.x, this.pos.z);
      if (w.waterDepth(this.pos.x, this.pos.z) > 0.25 && this.speed > 0.5) return this.crash('water');
      if ((this.speed > PLANE.takeoff && c.pitch > 0.1) || this.speed > PLANE.takeoff + 4.5) {
        this.grounded = false;
        this.pitch = 0.18;
        this.pos.y += 0.06;
        ev = { kind: 'takeoff' };
      }
    } else {
      const ground = w.groundAt(this.pos.x, this.pos.z);
      this.lastAlt = this.pos.y - ground;
      // Climbing costs speed, diving gains it
      const target = PLANE.cruiseMin + this.throttle * (PLANE.max - PLANE.cruiseMin);
      this.speed += (target - this.speed) * 0.6 * dt - Math.sin(this.pitch) * 7 * dt;
      this.speed = clamp(this.speed, 0, 30);
      const stall = this.speed < PLANE.stall;
      let want = clamp(c.pitch, -0.7, 0.6);
      if (stall) want = Math.min(want, -0.35);
      if (this.lastAlt > PLANE.ceiling && want > 0) want = 0;
      this.pitch += (want - this.pitch) * (1 - Math.exp(-2.2 * dt));
      const yawRate = clamp(wrap(c.yaw - this.yaw), -1.2, 1.2) * 1.25;
      this.yaw = wrap(this.yaw + yawRate * dt);
      this.roll += (-yawRate * 0.6 - this.roll) * (1 - Math.exp(-3 * dt));
      const f = this.forward;
      this.pos.addScaledVector(f, this.speed * dt);
      const sink = stall ? (PLANE.stall - this.speed) * 0.7 : 0;
      this.pos.y -= sink * dt;
      const gy = w.groundAt(this.pos.x, this.pos.z);
      if (this.pos.y <= gy) {
        const descent = -f.y * this.speed + sink;
        if (w.waterDepth(this.pos.x, this.pos.z) > 0.25) return this.crash('water');
        if (this.speed > PLANE.landMax) return this.crash('fast');
        if (descent > 5.5 || this.pitch < -0.42 || Math.abs(this.roll) > 0.7) return this.crash('steep');
        this.grounded = true;
        this.pos.y = gy;
        ev = { kind: 'landed' };
      }
    }
    this.syncPose();
    // Hit a tree, a wall, a tower…
    this.group.updateMatrixWorld();
    const pts = [new THREE.Vector3(0, 0.55, 1.3), new THREE.Vector3(1.7, 0.42, 0.25), new THREE.Vector3(-1.7, 0.42, 0.25), new THREE.Vector3(0, 0.55, 0)];
    for (const lp of pts) {
      if (w.solidAt(lp.applyMatrix4(this.group.matrixWorld))) {
        if (this.speed > 4 || !this.grounded) return this.crash('hit');
        // Bumped something while taxiing slowly: stop
        this.pos.copy(this.prevPos);
        this.speed = 0;
        this.syncPose();
        break;
      }
    }
    return ev;
  }

  crash(why: CrashWhy): PlaneEvent {
    this.state = 'wreck';
    this.group.visible = false;
    this.speed = 0;
    return { kind: 'crash', why };
  }

  private syncPose(): void {
    this.euler.set(-this.pitch, this.yaw, this.roll, 'YXZ');
    this.curQ.setFromEuler(this.euler);
    this.group.position.copy(this.pos);
    this.group.quaternion.copy(this.curQ);
  }

  /** Another player's plane: just put it where their snapshot says. */
  showRemote(pos: THREE.Vector3, quat: THREE.Quaternion, throttle: number, dt: number): void {
    this.group.visible = true;
    this.group.position.lerp(pos, 1 - Math.exp(-14 * dt));
    this.group.quaternion.slerp(quat, 1 - Math.exp(-14 * dt));
    this.group.updateMatrixWorld();
    this.throttle = throttle;
    this.propAngle += (12 + throttle * 40) * dt;
    this.prop.rotation.z = this.propAngle;
    (this.blur.material as THREE.MeshBasicMaterial).opacity = Math.min(0.35, (12 + throttle * 40) / 120);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    });
  }

  /** Smooth between physics steps and spin the propeller. */
  applyPose(alpha: number): void {
    this.group.position.lerpVectors(this.prevPos, this.pos, alpha);
    this.group.quaternion.slerpQuaternions(this.prevQ, this.curQ, alpha);
    this.group.updateMatrixWorld();
  }

  render(dt: number, alpha: number, engineOn: boolean): void {
    if (!this.group.visible) return;
    this.applyPose(alpha);
    const rpm = engineOn ? 12 + this.throttle * 40 : 0;
    this.propAngle += rpm * dt;
    this.prop.rotation.z = this.propAngle;
    (this.blur.material as THREE.MeshBasicMaterial).opacity = Math.min(0.35, rpm / 120);
  }
}
