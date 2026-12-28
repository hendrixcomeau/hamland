import * as THREE from 'three';
import { audio } from '../audio/Audio';
import type { EnemyTarget } from '../combat/Combat';
import type { WeaponId } from '../combat/weapons';
import type { Explosions } from '../vfx/Explosions';

/**
 * ✈️ The rat village's air force: 10 little rat planes circling over the village. Now and then one
 * swoops at you and drops a bomb (a red ring shows where it'll land). Shoot them down!
 */

export interface RatPlaneHooks {
  /** Where you are. */
  target(): THREE.Vector3;
  groundAt(x: number, z: number): number;
  /** A bomb went off here: hurt the player if they're close. */
  bomb(at: THREE.Vector3, r: number): void;
  shake(amount: number): void;
}

function planeModel(): { root: THREE.Group; prop: THREE.Object3D } {
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: 0x8a7a6a, roughness: 0.6, metalness: 0.2 });
  const wingM = new THREE.MeshStandardMaterial({ color: 0xb8402a, roughness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2624, roughness: 0.7 });
  const fur = new THREE.MeshStandardMaterial({ color: 0x6a6058, roughness: 0.9 });
  const fus = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1.8, 6, 12), body);
  fus.rotation.x = Math.PI / 2;
  g.add(fus);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.08, 0.8), wingM);
  wing.position.set(0, 0.05, 0.1);
  g.add(wing);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 0.45), wingM);
  tail.position.set(0, 0.1, -1.1);
  g.add(tail);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.6, 0.45), wingM);
  fin.position.set(0, 0.4, -1.1);
  g.add(fin);
  // A skull-and-crossbones roundel on each wing
  for (const s of [-1, 1]) {
    const r = new THREE.Mesh(new THREE.CircleGeometry(0.28, 14), new THREE.MeshBasicMaterial({ color: 0x111111 }));
    r.rotation.x = -Math.PI / 2;
    r.position.set(s * 1.25, 0.1, 0.1);
    g.add(r);
  }
  const prop = new THREE.Group();
  prop.position.set(0, 0, 1.3);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.12, 0.04), dark);
  prop.add(blade, blade.clone().rotateZ(Math.PI / 2));
  g.add(prop);
  // The pilot: a rat in goggles, its tail streaming out the back
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), fur);
  head.position.set(0, 0.45, 0.15);
  g.add(head);
  const snout = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.25, 8), fur);
  snout.rotation.x = Math.PI / 2;
  snout.position.set(0, 0.42, 0.38);
  g.add(snout);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.CircleGeometry(0.1, 10), new THREE.MeshStandardMaterial({ color: 0xe8a0a8, side: THREE.DoubleSide }));
    ear.position.set(s * 0.14, 0.64, 0.12);
    g.add(ear);
    const gog = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.02, 5, 10), dark);
    gog.position.set(s * 0.08, 0.5, 0.33);
    g.add(gog);
  }
  g.scale.setScalar(1.3);
  return { root: g, prop };
}

export class RatPlane implements EnemyTarget {
  readonly key = this;
  readonly root: THREE.Group;
  readonly pos = new THREE.Vector3();
  readonly radius = 2.1;
  hp = 450;
  readonly maxHp = 450;
  private readonly prop: THREE.Object3D;
  private a: number;
  private orbitR: number;
  private alt: number;
  private speed: number;
  /** 'circle' | 'dive' (swooping at you) | 'climb' | 'falling' (shot down) | 'gone' */
  state: 'circle' | 'dive' | 'climb' | 'falling' | 'gone' = 'circle';
  private t = 0;
  private flash = 0;
  private dropped = false;
  private diveTo = new THREE.Vector3();
  private readonly vel = new THREE.Vector3();
  private readonly mats: THREE.MeshStandardMaterial[] = [];

  constructor(scene: THREE.Scene, private readonly home: THREE.Vector3, i: number) {
    const m = planeModel();
    this.root = m.root;
    this.prop = m.prop;
    this.root.traverse((o) => { const mm = (o as THREE.Mesh).material as THREE.MeshStandardMaterial; if (mm?.emissive && !this.mats.includes(mm)) this.mats.push(mm); });
    this.a = (i / 10) * Math.PI * 2;
    this.orbitR = 18 + (i % 3) * 8;
    this.alt = 13 + (i % 4) * 3;
    this.speed = (i % 2 ? 1 : -1) * (0.32 + Math.random() * 0.1);
    this.pos.set(home.x + Math.cos(this.a) * this.orbitR, home.y + this.alt, home.z + Math.sin(this.a) * this.orbitR);
    scene.add(this.root);
  }

  get alive(): boolean {
    return this.state !== 'falling' && this.state !== 'gone';
  }

  get center(): THREE.Vector3 {
    return this.pos;
  }

  hit(damage: number): boolean {
    if (!this.alive) return false;
    this.hp -= damage;
    this.flash = 0.1;
    if (this.hp <= 0) { this.hp = 0; this.state = 'falling'; this.t = 0; audio.play('explosion', { at: this.pos, pitch: 1.4, vol: 0.8 }); return true; }
    return false;
  }

  /** Start a swoop at the player. */
  dive(at: THREE.Vector3): void {
    if (this.state !== 'circle') return;
    this.state = 'dive';
    this.dropped = false;
    this.diveTo.copy(at);
    this.t = 0;
    audio.play('rocket', { at: this.pos, pitch: 1.6, vol: 0.7 });
  }

  update(dt: number, h: RatPlaneHooks, vfx: Explosions, bombs: { mesh: THREE.Mesh; vel: THREE.Vector3; ring: THREE.Mesh }[], scene: THREE.Scene): void {
    this.t += dt;
    this.flash = Math.max(0, this.flash - dt);
    for (const m of this.mats) m.emissive.setRGB(this.flash > 0 ? 0.9 : 0, this.flash > 0 ? 0.2 : 0, 0);
    this.prop.rotation.z += dt * 40;
    const prev = this.pos.clone();
    if (this.state === 'circle') {
      this.a += this.speed * dt;
      const want = new THREE.Vector3(this.home.x + Math.cos(this.a) * this.orbitR, this.home.y + this.alt + Math.sin(this.t * 0.7) * 1.5, this.home.z + Math.sin(this.a) * this.orbitR);
      this.pos.lerp(want, Math.min(1, dt * 1.5));
    } else if (this.state === 'dive') {
      // Swoop down over you, drop the bomb, pull up
      const to = this.diveTo.clone().add(new THREE.Vector3(0, 6, 0));
      const d = to.clone().sub(this.pos);
      const dist = d.length();
      this.vel.lerp(d.normalize().multiplyScalar(17), Math.min(1, dt * 2));
      this.pos.addScaledVector(this.vel, dt);
      if (!this.dropped && dist < 7) {
        this.dropped = true;
        const ring = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.5, 32), new THREE.MeshBasicMaterial({ color: 0xff3a2a, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2;
        const land = this.pos.clone().addScaledVector(this.vel, 0.55);
        ring.position.set(land.x, h.groundAt(land.x, land.z) + 0.08, land.z);
        scene.add(ring);
        const bomb = new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 8), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.4 }));
        bomb.position.copy(this.pos);
        scene.add(bomb);
        bombs.push({ mesh: bomb, vel: this.vel.clone().multiplyScalar(0.6), ring });
        audio.play('whistle', { at: this.pos, pitch: 0.7, vol: 0.9 });
      }
      if (this.dropped && dist < 3 || this.t > 6) { this.state = 'climb'; this.t = 0; }
    } else if (this.state === 'climb') {
      const want = new THREE.Vector3(this.home.x + Math.cos(this.a) * this.orbitR, this.home.y + this.alt, this.home.z + Math.sin(this.a) * this.orbitR);
      const d = want.clone().sub(this.pos);
      this.vel.lerp(d.normalize().multiplyScalar(14), Math.min(1, dt * 1.5));
      this.pos.addScaledVector(this.vel, dt);
      if (this.pos.distanceTo(want) < 3) this.state = 'circle';
    } else if (this.state === 'falling') {
      // Shot down: spiralling, smoking, into the ground with a bang
      this.vel.y -= 14 * dt;
      this.pos.addScaledVector(this.vel, dt);
      this.root.rotation.z += dt * 6;
      if (Math.random() < dt * 30) vfx.poof(this.pos.clone(), 0.5, new THREE.Color(0.15, 0.15, 0.15));
      if (this.pos.y < h.groundAt(this.pos.x, this.pos.z) + 0.3) {
        this.state = 'gone';
        vfx.explosion(this.pos.clone(), 3, { tint: new THREE.Color(1, 0.6, 0.2), debrisColors: [0x8a7a6a, 0xb8402a, 0x2a2624] });
        audio.play('explosion', { at: this.pos, vol: 1.2 });
        h.shake(0.4);
        this.root.removeFromParent();
      }
      return;
    } else return;
    // Face where it's going, banking into the turns
    const mv = this.pos.clone().sub(prev);
    if (mv.lengthSq() > 1e-6) {
      if (this.state !== 'dive' && this.state !== 'climb') this.vel.copy(mv).divideScalar(Math.max(dt, 1e-3));
      const yaw = Math.atan2(mv.x, mv.z);
      this.root.rotation.set(-Math.atan2(mv.y, Math.hypot(mv.x, mv.z)), yaw, this.state === 'circle' ? -Math.sign(this.speed) * 0.45 : 0, 'YXZ');
    }
    this.root.position.copy(this.pos);
  }

  dispose(): void {
    this.root.removeFromParent();
  }
}

export class RatAirForce {
  readonly planes: RatPlane[] = [];
  private readonly bombs: { mesh: THREE.Mesh; vel: THREE.Vector3; ring: THREE.Mesh }[] = [];
  private diveT = 4;

  constructor(private readonly scene: THREE.Scene, center: THREE.Vector3, private readonly vfx: Explosions, private readonly hooks: RatPlaneHooks, count = 10) {
    for (let i = 0; i < count; i++) this.planes.push(new RatPlane(scene, center, i));
  }

  get left(): number {
    return this.planes.filter((p) => p.alive).length;
  }

  get targets(): EnemyTarget[] {
    return this.planes.filter((p) => p.alive);
  }

  update(dt: number): void {
    for (const p of this.planes) p.update(dt, this.hooks, this.vfx, this.bombs, this.scene);
    // Every few seconds one of them swoops at you
    this.diveT -= dt;
    if (this.diveT <= 0) {
      this.diveT = 3 + Math.random() * 3;
      const free = this.planes.filter((p) => p.state === 'circle');
      if (free.length) free[Math.floor(Math.random() * free.length)].dive(this.hooks.target());
    }
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i];
      b.vel.y -= 16 * dt;
      b.mesh.position.addScaledVector(b.vel, dt);
      (b.ring.material as THREE.MeshBasicMaterial).opacity = 0.5 + Math.sin(performance.now() * 0.03) * 0.35;
      const g = this.hooks.groundAt(b.mesh.position.x, b.mesh.position.z);
      if (b.mesh.position.y <= g + 0.2) {
        const at = b.mesh.position.clone().setY(g + 0.2);
        this.vfx.explosion(at, 2.2, { tint: new THREE.Color(1, 0.5, 0.2), debrisColors: [0x5a4430, 0x3a2a1a] });
        audio.play('explosion', { at, pitch: 1.1 });
        this.hooks.bomb(at, 2.6);
        this.hooks.shake(0.3);
        for (const m of [b.mesh, b.ring]) { m.removeFromParent(); m.geometry.dispose(); }
        this.bombs.splice(i, 1);
      }
    }
  }

  dispose(): void {
    for (const p of this.planes) p.dispose();
    for (const b of this.bombs) { b.mesh.removeFromParent(); b.ring.removeFromParent(); }
    this.bombs.length = 0;
  }
}
