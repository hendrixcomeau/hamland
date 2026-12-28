import * as THREE from 'three';
import { cyl, type Collider } from '../game/Physics';
import type { Particles } from '../game/Particles';
import { fbm3 } from '../util/noise';
import type { World } from '../world/World';

const CAN_R = 0.16;
const CAN_H = 0.46;

export interface Can {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  q: THREE.Quaternion;
  ang: THREE.Vector3;
  asleep: boolean;
  still: number;
  home: THREE.Vector3;
}

function canTexture(hue: number): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = `hsl(${hue}, 70%, 45%)`;
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.moveTo(0, 70);
  for (let x = 0; x <= 256; x += 8) ctx.lineTo(x, 64 + Math.sin(x * 0.05) * 14);
  ctx.lineTo(256, 84);
  for (let x = 256; x >= 0; x -= 8) ctx.lineTo(x, 78 + Math.sin(x * 0.05) * 14);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(0, 0, 256, 8);
  ctx.fillRect(0, 120, 256, 8);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * A little shooting range next to home: a tin-can pyramid with simple rigid-body
 * physics and a straw training dummy that reports damage.
 */
export class TargetRange {
  readonly cans: Can[] = [];
  readonly colliders: Collider[] = [];
  readonly dummy = { root: new THREE.Group(), pivot: new THREE.Group(), pos: new THREE.Vector3(), hp: 300, maxHp: 300, tiltX: 0, tiltZ: 0, velX: 0, velZ: 0, down: 0 };
  private resetTimer = 0;

  constructor(scene: THREE.Scene, private readonly world: World, private readonly particles: Particles) {
    const t = world.terrain;
    // --- Can pyramid on a plank ---
    const base = new THREE.Vector3(9.5, 0, 8);
    base.y = t.heightAt(base.x, base.z);
    const plank = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.6), new THREE.MeshStandardMaterial({ color: 0x9a7650, roughness: 0.9 }));
    plank.position.copy(base).add(new THREE.Vector3(0, 0.04, 0));
    plank.castShadow = plank.receiveShadow = true;
    scene.add(plank);
    const geo = new THREE.CylinderGeometry(CAN_R, CAN_R, CAN_H, 28, 1);
    const top = new THREE.MeshStandardMaterial({ color: 0xc9ccd0, metalness: 1, roughness: 0.25 });
    const hues = [0, 205, 120, 45, 280, 15];
    let i = 0;
    for (const [row, n] of [[0, 3], [1, 2], [2, 1]] as const) {
      for (let k = 0; k < n; k++) {
        const side = new THREE.MeshStandardMaterial({ map: canTexture(hues[i % hues.length]), metalness: 0.85, roughness: 0.3 });
        const mesh = new THREE.Mesh(geo, [side, top, top]);
        mesh.castShadow = mesh.receiveShadow = true;
        const pos = new THREE.Vector3(base.x + (k - (n - 1) / 2) * (CAN_R * 2.15), base.y + 0.08 + CAN_H / 2 + row * CAN_H, base.z);
        scene.add(mesh);
        this.cans.push({ mesh, pos: pos.clone(), vel: new THREE.Vector3(), q: new THREE.Quaternion(), ang: new THREE.Vector3(), asleep: true, still: 0, home: pos });
        i++;
      }
    }

    // --- Training dummy: a straw-stuffed sack on a post with a painted target ---
    const d = this.dummy;
    d.pos.set(10.5, t.heightAt(10.5, 3.5), 3.5);
    d.root.position.copy(d.pos);
    d.root.add(d.pivot);
    scene.add(d.root);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.0, 10), new THREE.MeshStandardMaterial({ color: 0x6b4a30, roughness: 0.9 }));
    post.position.y = 0.5;
    d.pivot.add(post);
    const sackGeo = new THREE.CylinderGeometry(0.3, 0.34, 0.9, 32, 10);
    const sp = sackGeo.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < sp.count; k++) {
      const x = sp.getX(k), y = sp.getY(k), z = sp.getZ(k);
      const bulge = 1 + Math.cos(y * 3) * 0.08 + fbm3(x * 4, y * 4, z * 4, 2) * 0.05;
      sp.setXYZ(k, x * bulge, y, z * bulge);
    }
    sackGeo.computeVertexNormals();
    const targetTex = (() => {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#c8a96b';
      ctx.fillRect(0, 0, 256, 256);
      for (let k = 0; k < 2000; k++) {
        ctx.fillStyle = `rgba(${90 + Math.random() * 60},${70 + Math.random() * 40},30,0.25)`;
        ctx.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 3, 6 + Math.random() * 14);
      }
      for (const [r, col] of [[70, '#d23a2e'], [52, '#f2ead8'], [34, '#d23a2e'], [16, '#f2ead8']] as const) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(64, 128, r * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    })();
    const sack = new THREE.Mesh(sackGeo, new THREE.MeshStandardMaterial({ map: targetTex, roughness: 1 }));
    sack.position.y = 1.0;
    sack.rotation.y = -Math.PI / 2 + 0.6;
    d.pivot.add(sack);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 14), new THREE.MeshStandardMaterial({ color: 0xc8a96b, roughness: 1 }));
    head.position.y = 1.62;
    d.pivot.add(head);
    const straw = new THREE.MeshStandardMaterial({ color: 0xe0c070, roughness: 1 });
    for (let k = 0; k < 14; k++) {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 3), straw);
      const a = (k / 14) * Math.PI * 2;
      s.position.set(Math.cos(a) * 0.12, 1.79, Math.sin(a) * 0.12);
      s.rotation.set(Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6);
      d.pivot.add(s);
    }
    d.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { (o as THREE.Mesh).castShadow = true; (o as THREE.Mesh).receiveShadow = true; } });
    this.colliders.push(cyl(d.pos.x, d.pos.z, 0.34, d.pos.y - 1, d.pos.y + 1.45, undefined, 'plant'));
    this.colliders.push(cyl(base.x, base.z, 0.01, base.y - 1, base.y + 0.08, undefined, 'wood'));
  }

  /** Shot-test shape for the dummy (cylinder: base y, top y, radius). */
  get dummyShape() {
    const d = this.dummy;
    return { x: d.pos.x, z: d.pos.z, y0: d.pos.y + 0.5, y1: d.pos.y + 1.85, r: 0.36 };
  }

  hitCan(can: Can, dir: THREE.Vector3, impulse: number, point: THREE.Vector3): void {
    can.asleep = false;
    can.still = 0;
    can.vel.addScaledVector(dir, impulse * 0.9);
    can.vel.y += impulse * 0.35;
    const lever = point.clone().sub(can.pos);
    can.ang.add(new THREE.Vector3().crossVectors(lever, dir).multiplyScalar(impulse * 18));
    this.particles.emit('spark', point, 6, dir.clone().negate(), 0.6);
    this.resetTimer = 0;
  }

  /** Returns damage actually applied (0 while knocked down). */
  hitDummy(damage: number, dir: THREE.Vector3): number {
    const d = this.dummy;
    if (d.down > 0) return 0;
    d.velX += dir.z * damage * 0.05;
    d.velZ -= dir.x * damage * 0.05;
    d.hp -= damage;
    this.particles.emit('chip', new THREE.Vector3(d.pos.x, d.pos.y + 1.1, d.pos.z), 4);
    if (d.hp <= 0) {
      d.down = 4;
      d.hp = 0;
    }
    return damage;
  }

  /** `pushers` are moving spheres (the hamster, the ball) that shove cans around. */
  update(dt: number, pushers: { pos: THREE.Vector3; r: number; vel: THREE.Vector3 }[]): void {
    const w = this.world;
    for (const can of this.cans) {
      for (const p of pushers) {
        const dx = can.pos.x - p.pos.x, dy = can.pos.y - p.pos.y, dz = can.pos.z - p.pos.z;
        const dist = Math.hypot(dx, dy, dz), min = p.r + CAN_R + 0.05;
        if (dist < min && dist > 1e-4) {
          const n = new THREE.Vector3(dx, dy * 0.3, dz).normalize();
          const sp = Math.max(1, p.vel.length());
          this.hitCan(can, n, Math.min(6, sp * 0.8), can.pos.clone().addScaledVector(n, -CAN_R));
        }
      }
      if (can.asleep) continue;
      can.vel.y -= 14 * dt;
      can.pos.addScaledVector(can.vel, dt);
      const ground = Math.max(w.groundAt(can.pos.x, can.pos.z), this.plankTop(can.pos)) + CAN_R * 1.1;
      if (can.pos.y < ground) {
        can.pos.y = ground;
        if (can.vel.y < -1) this.particles.emit('spark', can.pos, 2, undefined, 0.4);
        can.vel.y = Math.abs(can.vel.y) > 1 ? -can.vel.y * 0.3 : 0;
        can.vel.x *= 0.86;
        can.vel.z *= 0.86;
        can.ang.multiplyScalar(0.9);
      }
      for (const c of w.collidersNear(can.pos.x, can.pos.z)) {
        if (c.kind !== 'cyl' || c.disabled || can.pos.y > c.maxY || can.pos.y < c.minY) continue;
        const dx = can.pos.x - c.x, dz = can.pos.z - c.z, d = Math.hypot(dx, dz);
        if (d < c.r + CAN_R && d > 1e-4) {
          can.pos.x = c.x + (dx / d) * (c.r + CAN_R);
          can.pos.z = c.z + (dz / d) * (c.r + CAN_R);
          const vn = (can.vel.x * dx + can.vel.z * dz) / d;
          if (vn < 0) { can.vel.x -= (dx / d) * vn * 1.4; can.vel.z -= (dz / d) * vn * 1.4; }
        }
      }
      const a = can.ang.length();
      if (a > 1e-4) can.q.premultiply(new THREE.Quaternion().setFromAxisAngle(can.ang.clone().divideScalar(a), a * dt));
      const moving = can.vel.length() + a * 0.1;
      can.still = moving < 0.15 ? can.still + dt : 0;
      if (can.still > 0.6) { can.asleep = true; can.vel.set(0, 0, 0); can.ang.set(0, 0, 0); }
      // Wake neighbors (a knocked can topples the ones resting on it)
      for (const o of this.cans) {
        if (o !== can && o.asleep && o.pos.distanceTo(can.pos) < 0.55) { o.asleep = false; o.vel.y -= 0.2; }
      }
    }
    // Can-can separation
    for (let i = 0; i < this.cans.length; i++)
      for (let j = i + 1; j < this.cans.length; j++) {
        const a = this.cans[i], b = this.cans[j];
        if (a.asleep && b.asleep) continue;
        const d = b.pos.clone().sub(a.pos), len = d.length(), min = CAN_R * 2;
        if (len < min && len > 1e-4) {
          d.divideScalar(len);
          const push = (min - len) / 2;
          a.pos.addScaledVector(d, -push);
          b.pos.addScaledVector(d, push);
          const rel = b.vel.clone().sub(a.vel).dot(d);
          if (rel < 0) { a.vel.addScaledVector(d, rel * 0.5); b.vel.addScaledVector(d, -rel * 0.5); }
        }
      }
    for (const can of this.cans) {
      can.mesh.position.copy(can.pos);
      can.mesh.quaternion.copy(can.q);
    }
    // Auto-reset once everything has settled out of place
    const displaced = this.cans.some((c) => c.pos.distanceTo(c.home) > 0.3);
    const settled = this.cans.every((c) => c.asleep);
    this.resetTimer = displaced && settled ? this.resetTimer + dt : 0;
    if (this.resetTimer > 10) {
      for (const c of this.cans) {
        this.particles.emit('sparkle', c.pos, 4);
        c.pos.copy(c.home);
        c.q.identity();
        c.vel.set(0, 0, 0);
        c.ang.set(0, 0, 0);
        c.asleep = true;
      }
      this.resetTimer = 0;
    }

    // Dummy spring-wobble; falls over when "defeated", then pops back up
    const d = this.dummy;
    if (d.down > 0) {
      d.down -= dt;
      d.tiltX += (1.35 - d.tiltX) * (1 - Math.exp(-6 * dt));
      if (d.down <= 0) { d.hp = d.maxHp; this.particles.emit('sparkle', new THREE.Vector3(d.pos.x, d.pos.y + 1, d.pos.z), 12); }
    } else {
      d.velX += (-d.tiltX * 40 - d.velX * 4) * dt;
      d.velZ += (-d.tiltZ * 40 - d.velZ * 4) * dt;
      d.tiltX += d.velX * dt;
      d.tiltZ += d.velZ * dt;
    }
    d.pivot.rotation.set(d.tiltX, 0, d.tiltZ);
  }

  private plankTop(p: THREE.Vector3): number {
    const b = this.cans[0].home;
    return Math.abs(p.x - 9.5) < 0.8 && Math.abs(p.z - b.z) < 0.3 ? b.y - CAN_H / 2 : -Infinity;
  }
}
