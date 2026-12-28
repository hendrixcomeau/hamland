import * as THREE from 'three';
import { glowTexture } from '../combat/WeaponPickups';
import { cyl, type Collider } from '../game/Physics';
import { mulberry32 } from '../util/noise';

/** Heaven floats far to the west of the garden, high in the sky. */
export const HEAVEN_X = -7000;
const BASE_Y = 300;

interface Pad { x: number; z: number; r: number; top: number }

type AngelState = 'hover' | 'chase' | 'return';

/** A floating guardian angel: white robe, feathered wings, golden halo. */
class Angel {
  readonly group = new THREE.Group();
  readonly pos = new THREE.Vector3();
  state: AngelState = 'hover';
  private readonly wings: THREE.Mesh[] = [];
  private readonly halo: THREE.Mesh;
  private t = Math.random() * 10;
  private chaseT = 0;

  constructor(readonly post: THREE.Vector3, readonly patrol: THREE.Vector3, readonly speed: number) {
    const robe = new THREE.MeshStandardMaterial({ color: 0xfafcff, roughness: 0.6, emissive: 0x6a7080, emissiveIntensity: 0.35 });
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.6, 20, 1, true), robe);
    body.position.y = 0.3;
    body.castShadow = true;
    this.group.add(body);
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 10), robe);
    top.position.y = 0.58;
    this.group.add(top);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 14), new THREE.MeshStandardMaterial({ color: 0xffe2cc, roughness: 0.5 }));
    head.position.y = 0.76;
    this.group.add(head);
    // Little dark eyes so they look like they're watching you
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1a1420 });
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), eyeMat);
      eye.position.set(0.045 * s, 0.78, 0.115);
      this.group.add(eye);
    }
    this.halo = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.018, 8, 28), new THREE.MeshStandardMaterial({ color: 0xffd040, emissive: 0xffb000, emissiveIntensity: 2.2, metalness: 0.6, roughness: 0.3 }));
    this.halo.rotation.x = Math.PI / 2;
    this.halo.position.y = 0.98;
    this.group.add(this.halo);
    // Wings: feathered teardrop shapes either side of the back
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.bezierCurveTo(0.15, 0.25, 0.45, 0.35, 0.62, 0.22);
    shape.bezierCurveTo(0.5, 0.12, 0.52, 0.02, 0.42, -0.08);
    shape.bezierCurveTo(0.3, -0.12, 0.28, -0.22, 0.14, -0.2);
    shape.bezierCurveTo(0.08, -0.12, 0.02, -0.06, 0, 0);
    const wingGeo = new THREE.ShapeGeometry(shape, 12);
    const wingMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide, emissive: 0x8090a0, emissiveIntensity: 0.4 });
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(0.05 * s, 0.5, -0.1);
      const w = new THREE.Mesh(wingGeo, wingMat);
      w.scale.set(s, 1, 1);
      pivot.add(w);
      this.group.add(pivot);
      this.wings.push(w);
    }
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(1.6, 1.5, 1.1), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 }));
    glow.scale.setScalar(1.6);
    glow.position.y = 0.55;
    this.group.add(glow);
    this.group.scale.setScalar(1.25);
    this.reset();
  }

  reset(): void {
    this.pos.copy(this.post);
    this.state = 'hover';
    this.chaseT = 0;
    this.group.position.copy(this.pos);
  }

  /** Returns true if it caught the player. */
  update(dt: number, player: THREE.Vector3): boolean {
    this.t += dt;
    const flap = this.state === 'chase' ? 14 : 6;
    this.wings.forEach((w, i) => (w.parent!.rotation.y = (i === 0 ? 1 : -1) * (0.35 + Math.sin(this.t * flap) * 0.45)));
    this.halo.rotation.z += dt * 1.5;
    const target = player.clone().add(new THREE.Vector3(0, 0.15, 0));
    const dist = this.pos.distanceTo(target);
    const fromPost = Math.hypot(player.x - this.post.x, player.z - this.post.z);
    switch (this.state) {
      case 'hover': {
        // Drift back and forth across the path
        const k = Math.sin(this.t * 0.8) * 0.5 + 0.5;
        const want = this.post.clone().lerp(this.patrol, k);
        this.pos.lerp(want, 1 - Math.exp(-2 * dt));
        if (dist < 6.5 && Math.abs(player.y - this.pos.y) < 3.5) { this.state = 'chase'; this.chaseT = 0; }
        break;
      }
      case 'chase': {
        this.chaseT += dt;
        // Gets a bit faster the longer it chases; you have to keep sprinting
        const sp = this.speed * (1 + Math.min(0.25, this.chaseT * 0.05));
        const dir = target.clone().sub(this.pos);
        if (dir.length() > 0.01) this.pos.addScaledVector(dir.normalize(), Math.min(sp * dt, dist));
        if (dist > 11 || fromPost > 16) this.state = 'return';
        break;
      }
      case 'return': {
        const dir = this.post.clone().sub(this.pos);
        const d = dir.length();
        if (d < 0.2) this.state = 'hover';
        else this.pos.addScaledVector(dir.normalize(), Math.min(this.speed * dt, d));
        if (dist < 4.5) this.state = 'chase';
        break;
      }
    }
    this.group.position.copy(this.pos);
    this.group.position.y += Math.sin(this.t * 2.2) * 0.12;
    this.group.rotation.y = Math.atan2(target.x - this.pos.x, target.z - this.pos.z);
    const flat = Math.hypot(target.x - this.pos.x, target.z - this.pos.z);
    return flat < 0.55 && Math.abs(target.y - this.pos.y) < 0.9;
  }
}

export type HeavenEvent = 'caught' | 'fell' | 'checkpoint' | 'gate' | null;

/**
 * The afterlife obstacle course. When you're knocked out you wake up here and
 * have to run along a winding path of cloud platforms to the golden gate,
 * dodging the guardian angels that drift over the path. Caught or fallen off:
 * back to the start (or the halfway checkpoint once you've reached it).
 */
export class Heaven {
  readonly group = new THREE.Group();
  readonly colliders: Collider[] = [];
  readonly start: THREE.Vector3;
  readonly checkpoint: THREE.Vector3;
  readonly gate: THREE.Vector3;
  readonly startYaw: number;
  private readonly pads: Pad[] = [];
  private readonly angels: Angel[] = [];
  private readonly checkIndex: number;
  private checkReached = false;
  private readonly checkMark: THREE.Group;
  private readonly gateGlow: THREE.Sprite;
  private t = 0;

  constructor(scene: THREE.Scene) {
    const rng = mulberry32(0x4ea7e2);
    // --- The path: a wandering chain of cloud pads ---
    let x = HEAVEN_X, z = 0, top = BASE_Y, heading = 0;
    let r = 3.2;
    this.pads.push({ x, z, r, top });
    const N = 36;
    this.checkIndex = 18;
    for (let i = 1; i < N; i++) {
      heading += (rng() - 0.5) * 0.9;
      heading = Math.max(-0.9, Math.min(0.9, heading)); // keep heading broadly +Z
      const last = i === N - 1;
      const nr = last ? 4 : i === this.checkIndex ? 3 : 1.3 + rng() * 1.4;
      const dy = last || i === this.checkIndex ? 0 : (rng() - 0.45) * 0.8;
      // Upward steps get smaller gaps so every jump is makeable
      const gap = i % 3 === 0 ? (dy > 0.15 ? 0.35 + rng() * 0.45 : 0.6 + rng() * 0.7) : -0.3 + rng() * 0.4;
      const d = r + nr + gap;
      x += Math.sin(heading) * d;
      z += Math.cos(heading) * d;
      top += dy;
      r = nr;
      this.pads.push({ x, z, r, top });
    }
    const p0 = this.pads[0], p1 = this.pads[1];
    this.start = new THREE.Vector3(p0.x, p0.top, p0.z);
    this.startYaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);
    const cp = this.pads[this.checkIndex];
    this.checkpoint = new THREE.Vector3(cp.x, cp.top, cp.z);
    const gp = this.pads[N - 1];
    this.gate = new THREE.Vector3(gp.x, gp.top, gp.z);

    // --- Cloud meshes: soft white puffs, one instanced draw for the whole course ---
    const puffs: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pp = new THREE.Vector3();
    for (const pad of this.pads) {
      this.colliders.push(cyl(pad.x, pad.z, pad.r, pad.top - 1.4, pad.top, undefined, 'fungus'));
      const n = Math.round(6 + pad.r * 5);
      for (let k = 0; k < n; k++) {
        const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * pad.r * 0.85;
        const size = 0.55 + rng() * 0.6;
        pp.set(pad.x + Math.cos(a) * rr, pad.top - size * 0.55 - 0.05, pad.z + Math.sin(a) * rr);
        s.set(size * 1.3, size * 0.75, size * 1.3);
        puffs.push(m.compose(pp, q, s).clone());
      }
      // Under-belly puffs so pads look like fat clouds from the side
      for (let k = 0; k < 4; k++) {
        const a = rng() * Math.PI * 2, rr = rng() * pad.r * 0.5;
        const size = pad.r * (0.5 + rng() * 0.3);
        pp.set(pad.x + Math.cos(a) * rr, pad.top - 0.6 - size * 0.4, pad.z + Math.sin(a) * rr);
        s.set(size, size * 0.6, size);
        puffs.push(m.compose(pp, q, s).clone());
      }
    }
    // Scenery: big distant clouds all around and below
    for (let k = 0; k < 70; k++) {
      const a = rng() * Math.PI * 2, rr = 25 + rng() * 90;
      const c = this.pads[Math.floor(rng() * this.pads.length)];
      const size = 4 + rng() * 10;
      pp.set(c.x + Math.cos(a) * rr, BASE_Y - 8 - rng() * 30 + (rng() < 0.3 ? 20 : 0), c.z + Math.sin(a) * rr);
      s.set(size * 1.4, size * 0.6, size);
      puffs.push(m.compose(pp, q, s).clone());
    }
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xc8d4e8, emissiveIntensity: 0.35 });
    const clouds = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 3), cloudMat, puffs.length);
    puffs.forEach((mm, i) => clouds.setMatrixAt(i, mm));
    clouds.receiveShadow = true;
    clouds.computeBoundingSphere();
    this.group.add(clouds);

    // --- Checkpoint: a golden feather lantern ---
    this.checkMark = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 1.2, 8), new THREE.MeshStandardMaterial({ color: 0xffd76a, metalness: 0.7, roughness: 0.3 }));
    pole.position.y = 0.6;
    this.checkMark.add(pole);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), new THREE.MeshStandardMaterial({ color: 0xfff2c0, emissive: 0xffc040, emissiveIntensity: 1.5 }));
    orb.position.y = 1.3;
    this.checkMark.add(orb);
    const cglow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(2, 1.6, 0.6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    cglow.scale.setScalar(1.4);
    cglow.position.y = 1.3;
    this.checkMark.add(cglow);
    this.checkMark.position.copy(this.checkpoint).add(new THREE.Vector3(1.2, 0, 0));
    this.group.add(this.checkMark);

    // --- The golden gate at the end ---
    const gate = new THREE.Group();
    const marble = new THREE.MeshStandardMaterial({ color: 0xf8f4ec, roughness: 0.35 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xffcf4a, metalness: 0.9, roughness: 0.25, emissive: 0x664400, emissiveIntensity: 0.6 });
    for (const sx of [-1.3, 1.3]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 3.2, 20), marble);
      pillar.position.set(sx, 1.6, 0);
      pillar.castShadow = true;
      gate.add(pillar);
      const capital = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.6), marble);
      capital.position.set(sx, 3.25, 0);
      gate.add(capital);
    }
    const arch = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.14, 12, 40, Math.PI), gold);
    arch.position.y = 3.3;
    gate.add(arch);
    // Gate bars, swung open
    for (const side of [-1, 1]) {
      const leaf = new THREE.Group();
      leaf.position.set(1.1 * side, 0, 0);
      for (let b = 0; b < 5; b++) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.6, 8), gold);
        bar.position.set(-side * (0.12 + b * 0.2), 1.35, 0);
        leaf.add(bar);
      }
      leaf.rotation.y = side * 1.2;
      gate.add(leaf);
    }
    this.gateGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(2.4, 2, 1.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.gateGlow.scale.set(4, 5, 1);
    this.gateGlow.position.y = 1.7;
    gate.add(this.gateGlow);
    // A beam of light rising from the gate so you can see where to go
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.6, 40, 24, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 1.05, 0.6), transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    beam.position.y = 20;
    gate.add(beam);
    gate.position.copy(this.gate);
    const prev = this.pads[N - 2];
    gate.rotation.y = Math.atan2(gp.x - prev.x, gp.z - prev.z);
    this.group.add(gate);

    // --- Angels drift over the path ---
    for (let i = 3; i < N - 2; i += 2 + Math.floor(rng() * 2)) {
      if (i === this.checkIndex) continue;
      const pad = this.pads[i];
      const next = this.pads[i + 1];
      const side = new THREE.Vector3(next.z - pad.z, 0, -(next.x - pad.x)).normalize();
      const off = 1.5 + rng() * 1.5;
      const post = new THREE.Vector3(pad.x, pad.top + 0.35, pad.z).addScaledVector(side, off * (rng() < 0.5 ? 1 : -1));
      const patrol = post.clone().addScaledVector(side, post.clone().sub(new THREE.Vector3(pad.x, post.y, pad.z)).dot(side) > 0 ? -2 * off : 2 * off);
      const angel = new Angel(post, patrol, 2.5 + rng() * 0.5 + i * 0.012);
      this.angels.push(angel);
      this.group.add(angel.group);
    }

    this.group.visible = false;
    scene.add(this.group);
  }

  get active(): boolean {
    return this.group.visible;
  }

  /** Where you come back after being caught / falling. */
  get respawn(): THREE.Vector3 {
    return (this.checkReached ? this.checkpoint : this.start).clone();
  }

  enter(): void {
    this.group.visible = true;
    this.checkReached = false;
    this.resetAngels();
  }

  exit(): void {
    this.group.visible = false;
  }

  resetAngels(): void {
    for (const a of this.angels) a.reset();
  }

  /** Is (x, z) over the heaven area? (The ground far below is ignored there.) */
  static contains(x: number): boolean {
    return x < HEAVEN_X + 1000;
  }

  update(dt: number, player: THREE.Vector3): HeavenEvent {
    if (!this.active) return null;
    this.t += dt;
    this.gateGlow.material.opacity = 0.7 + Math.sin(this.t * 2) * 0.2;
    this.checkMark.rotation.y += dt;
    let caught = false;
    for (const a of this.angels) if (a.update(dt, player)) caught = true;
    if (caught) return 'caught';
    if (player.y < BASE_Y - 12) return 'fell';
    if (!this.checkReached && Math.hypot(player.x - this.checkpoint.x, player.z - this.checkpoint.z) < 3 && Math.abs(player.y - this.checkpoint.y) < 2) {
      this.checkReached = true;
      return 'checkpoint';
    }
    if (Math.hypot(player.x - this.gate.x, player.z - this.gate.z) < 1.6 && Math.abs(player.y - this.gate.y) < 2) return 'gate';
    return null;
  }
}
