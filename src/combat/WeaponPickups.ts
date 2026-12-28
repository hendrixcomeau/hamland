import * as THREE from 'three';
import { colliderOverlapsCircle } from '../game/Physics';
import { hashCell, mulberry32 } from '../util/noise';
import type { World } from '../world/World';
import { BallModel } from './BallModel';
import { makeFootWeaponMesh } from './FootWeapons';
import { LOOT_IDS, type FootWeaponId } from './weapons';

/** Beacon colour per weapon so you can tell crates apart from afar. */
const BEACON: Record<FootWeaponId, number> = {
  pebble: 0xffb35c,
  straw: 0x9cff5a,
  squirt: 0x5ac8ff,
  grenade: 0xff6a3c,
  beejar: 0xffd84a,
  rocket: 0xff3a5a,
  grape: 0xb04aff,
  sniper: 0xffe08a,
  void: 0x8a3aff,
};

interface Crate {
  key: string;
  weapon: FootWeaponId;
  pos: THREE.Vector3;
  group: THREE.Group;
  display: THREE.Object3D;
  beam: THREE.Mesh;
  opened: number; // -1 closed, else seconds since opened
  lid: THREE.Object3D;
}

interface RackSlot {
  weapon: FootWeaponId;
  pos: THREE.Vector3;
  display: THREE.Object3D;
  respawn: number;
}

export interface PickupEvent { weapon: FootWeaponId; from: 'crate' | 'rack'; pos: THREE.Vector3 }

const CELL = 40;
const NEAR = 120;
const FAR = 150;

/**
 * Weapons lying around the world:
 *  - supply crates (deterministic per 40-unit cell, plus a few guaranteed near home),
 *    each with a coloured light beam and the weapon floating above it;
 *  - a weapon rack by the burrow that restocks itself (for testing);
 *  - the Battle Ball dock next to the rack.
 */
export class WeaponPickups {
  readonly crates = new Map<string, Crate>();
  private readonly looted = new Set<string>();
  readonly rack: RackSlot[] = [];
  readonly dockPos: THREE.Vector3;
  private readonly dockBall: BallModel;
  private readonly dockPad: THREE.Mesh;
  private readonly root = new THREE.Group();
  private time = 0;
  private readonly crateMat: THREE.MeshStandardMaterial;
  private readonly frameMat = new THREE.MeshStandardMaterial({ color: 0x4a3220, roughness: 0.85 });
  private readonly guaranteed: { key: string; x: number; z: number; weapon: FootWeaponId }[] = [];

  constructor(scene: THREE.Scene, private readonly world: World, private readonly seed: number) {
    scene.add(this.root);
    this.crateMat = new THREE.MeshStandardMaterial({ map: plankTexture(), roughness: 0.8 });

    // --- Home rack: one of each weapon, restocks ---
    const t = world.terrain;
    const shelf = new THREE.Group();
    const rx = -1.1, rz = 1.2;
    const ry = t.homeHeight;
    shelf.position.set(rx, ry, rz);
    const plank = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.06, 0.4), this.crateMat);
    plank.position.y = 0.12;
    plank.castShadow = plank.receiveShadow = true;
    shelf.add(plank);
    for (const x of [-1.7, 1.7]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.36), this.frameMat);
      leg.position.set(x, 0.06, 0);
      shelf.add(leg);
    }
    const sign = makeSign('WEAPONS — walk in to grab', 0xffe2a8);
    sign.position.set(0, 0.62, -0.18);
    shelf.add(sign);
    this.root.add(shelf);
    LOOT_IDS.forEach((id, i) => {
      const pos = new THREE.Vector3(rx - 1.5 + i * 0.5, ry + 0.15, rz);
      const display = this.makeDisplay(id, 2.2);
      display.position.copy(pos).add(new THREE.Vector3(0, 0.22, 0));
      this.root.add(display);
      this.rack.push({ weapon: id, pos, display, respawn: 0 });
    });

    // --- Battle Ball dock ---
    this.dockPos = new THREE.Vector3(1.7, t.homeHeight, 0.3);
    this.dockPad = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, 0.08, 40),
      new THREE.MeshStandardMaterial({ color: 0x2a2f36, metalness: 0.6, roughness: 0.4, emissive: 0xff8a3d, emissiveIntensity: 0.4 }));
    this.dockPad.position.copy(this.dockPos).add(new THREE.Vector3(0, 0.04, 0));
    this.dockPad.receiveShadow = true;
    this.root.add(this.dockPad);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.025, 8, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.6, 0.6) }));
    ring.rotation.x = Math.PI / 2;
    ring.position.copy(this.dockPos).add(new THREE.Vector3(0, 0.085, 0));
    this.root.add(ring);
    const dockSign = makeSign('BATTLE BALL — E to ride (or B anywhere)', 0xffc8a0);
    dockSign.position.copy(this.dockPos).add(new THREE.Vector3(0, 1.55, 0));
    this.root.add(dockSign);
    this.dockBall = new BallModel();
    this.root.add(this.dockBall.root);

    // --- A few guaranteed crates out in the world, in different directions ---
    const rng = mulberry32(seed ^ 0x5eed);
    const picks: FootWeaponId[] = ['pebble', 'grenade', 'straw', 'squirt', 'beejar', 'rocket', 'grape'];
    picks.forEach((weapon, i) => {
      let a = (i / picks.length) * Math.PI * 2 + rng() * 0.6;
      for (let r = 22 + i * 6, tries = 0; tries < 24; tries++, r += 3, a += 0.25) {
        const x = Math.sin(a) * r, z = Math.cos(a) * r;
        if (t.waterDepth(x, z) > 0 || t.heightAt(x, z) < t.waterLevel + 0.1) continue;
        this.guaranteed.push({ key: `g${i}`, x, z, weapon });
        break;
      }
    });
  }

  setDockAccent(hex: number): void {
    this.dockBall.setAccent(hex);
  }

  private makeDisplay(id: FootWeaponId, scale: number): THREE.Group {
    const g = new THREE.Group();
    const m = makeFootWeaponMesh(id);
    m.scale.setScalar(scale);
    m.position.y = -0.1 * scale;
    g.add(m);
    // Soft glow disc underneath
    const glow = new THREE.Mesh(new THREE.CircleGeometry(0.28, 24), new THREE.MeshBasicMaterial({
      map: glowTexture(), color: new THREE.Color(BEACON[id]).multiplyScalar(2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = -0.24;
    g.add(glow);
    return g;
  }

  private makeCrate(key: string, weapon: FootWeaponId, x: number, z: number): Crate | null {
    const w = this.world;
    for (const c of w.collidersNear(x, z)) if (!c.disabled && colliderOverlapsCircle(c, x, z, 0.4)) return null;
    const y = w.groundAt(x, z);
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.y = (hashCell(x | 0, z | 0, this.seed) % 628) / 100;
    const S = 0.38;
    const box = new THREE.Mesh(new THREE.BoxGeometry(S, S * 0.8, S), this.crateMat);
    box.position.y = S * 0.4;
    box.castShadow = box.receiveShadow = true;
    group.add(box);
    // Dark corner posts
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.045, S * 0.82, 0.045), this.frameMat);
      post.position.set(sx * S / 2, S * 0.4, sz * S / 2);
      group.add(post);
    }
    const lid = new THREE.Group();
    lid.position.set(0, S * 0.8, -S / 2);
    const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(S + 0.03, 0.04, S + 0.03), this.crateMat);
    lidMesh.position.set(0, 0.02, S / 2);
    lidMesh.castShadow = true;
    lid.add(lidMesh);
    group.add(lid);
    const display = this.makeDisplay(weapon, 1.8);
    display.position.y = S + 0.45;
    group.add(display);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.22, 14, 12, 1, true).translate(0, 7, 0), new THREE.MeshBasicMaterial({
      map: beamTexture(), color: new THREE.Color(BEACON[weapon]).multiplyScalar(1.6), transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    beam.position.y = S;
    group.add(beam);
    this.root.add(group);
    return { key, weapon, pos: new THREE.Vector3(x, y, z), group, display, beam, opened: -1, lid };
  }

  /** Stream crates around the player. */
  private stream(center: THREE.Vector3): void {
    const want = new Set<string>();
    const consider = (key: string, weapon: FootWeaponId, x: number, z: number) => {
      if (Math.hypot(x - center.x, z - center.z) > NEAR || this.looted.has(key)) return;
      want.add(key);
      if (this.crates.has(key) || !this.world.chunks.isLoaded(x, z)) return;
      const c = this.makeCrate(key, weapon, x, z);
      if (c) this.crates.set(key, c);
      else this.looted.add(key); // spot is blocked; skip it for good
    };
    for (const g of this.guaranteed) consider(g.key, g.weapon, g.x, g.z);
    const r = Math.ceil(NEAR / CELL);
    const ccx = Math.floor(center.x / CELL), ccz = Math.floor(center.z / CELL);
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const cx = ccx + dx, cz = ccz + dz;
      const rng = mulberry32(hashCell(cx, cz, this.seed ^ 0xc4a7e));
      if (rng() > 0.4) continue;
      const x = (cx + 0.1 + rng() * 0.8) * CELL, z = (cz + 0.1 + rng() * 0.8) * CELL;
      if (Math.hypot(x, z) < 15) continue; // home has the rack
      const t = this.world.terrain;
      if (t.waterDepth(x, z) > 0 || t.heightAt(x, z) < t.waterLevel + 0.1) continue;
      const roll = rng();
      const weapon: FootWeaponId = roll < 0.22 ? 'pebble' : roll < 0.44 ? 'straw' : roll < 0.6 ? 'squirt' : roll < 0.76 ? 'grenade' : roll < 0.86 ? 'beejar' : roll < 0.93 ? 'rocket' : 'grape';
      consider(`${cx},${cz}`, weapon, x, z);
    }
    for (const [key, c] of this.crates) {
      if (!want.has(key) && c.opened < 0 && Math.hypot(c.pos.x - center.x, c.pos.z - center.z) > FAR) {
        c.group.removeFromParent();
        this.crates.delete(key);
      }
    }
  }

  /** Nearest unopened crate (for the compass). */
  nearestCrate(from: THREE.Vector3): Crate | null {
    let best: Crate | null = null, bd = Infinity;
    for (const c of this.crates.values()) {
      if (c.opened >= 0) continue;
      const d = Math.hypot(c.pos.x - from.x, c.pos.z - from.z);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  nearDock(p: THREE.Vector3): boolean {
    return Math.hypot(p.x - this.dockPos.x, p.z - this.dockPos.z) < 1.1 && Math.abs(p.y - this.dockPos.y) < 0.8;
  }

  /** Per tick: streaming + walk-in pickups. */
  update(dt: number, player: THREE.Vector3, canPickup: boolean): PickupEvent[] {
    this.time += dt;
    this.stream(player);
    const events: PickupEvent[] = [];
    if (!canPickup) return events;
    for (const c of this.crates.values()) {
      if (c.opened >= 0) continue;
      if (Math.hypot(c.pos.x - player.x, c.pos.z - player.z) < 0.55 && Math.abs(player.y - c.pos.y) < 0.8) {
        c.opened = 0;
        this.looted.add(c.key);
        events.push({ weapon: c.weapon, from: 'crate', pos: c.pos.clone().add(new THREE.Vector3(0, 0.4, 0)) });
      }
    }
    for (const s of this.rack) {
      if (s.respawn > 0) {
        s.respawn -= dt;
        if (s.respawn <= 0) s.display.visible = true;
        continue;
      }
      if (Math.hypot(s.pos.x - player.x, s.pos.z - player.z) < 0.32 && Math.abs(player.y - s.pos.y) < 0.8) {
        s.respawn = 10;
        s.display.visible = false;
        events.push({ weapon: s.weapon, from: 'rack', pos: s.display.position.clone() });
      }
    }
    return events;
  }

  /** Per frame: bobbing displays, opening lids, beams fading with distance. */
  animate(dt: number, camera: THREE.Camera, ballDeployedHere: boolean): void {
    const t = this.time;
    for (const s of this.rack) {
      s.display.rotation.y = t * 1.2 + s.pos.x;
      s.display.position.y = s.pos.y + 0.24 + Math.sin(t * 2 + s.pos.x * 3) * 0.03;
    }
    for (const [key, c] of this.crates) {
      if (c.opened >= 0) {
        c.opened += dt;
        c.lid.rotation.x = -Math.min(1.9, c.opened * 8);
        c.display.visible = false;
        (c.beam.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - c.opened);
        if (c.opened > 25) { c.group.removeFromParent(); this.crates.delete(key); }
        continue;
      }
      c.display.rotation.y = t * 1.5;
      c.display.position.y = 0.38 + 0.45 + Math.sin(t * 2.2 + c.pos.x) * 0.05;
      // Beam fades out up close so it doesn't blind you
      const d = camera.position.distanceTo(c.pos);
      (c.beam.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp((d - 3) / 10, 0.05, 1) * (0.75 + Math.sin(t * 3) * 0.1);
    }
    // Docked ball idles on its pad
    this.dockBall.update(dt, {
      center: this.dockPos.clone().add(new THREE.Vector3(0, 0.62 + Math.sin(t * 1.6) * 0.04, 0)),
      roll: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, t * 0.4, 0)),
      aimYaw: Math.sin(t * 0.5) * 0.8, aimPitch: [0.15, 0.15], heat: 0, deploy: ballDeployedHere ? 0 : 1,
    });
    (this.dockPad.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.3 + Math.sin(t * 2) * 0.15;
  }
}

// ---------------------------------------------------------------------------
// Textures
// ---------------------------------------------------------------------------

let plankTex: THREE.Texture | null = null;
export function plankTexture(): THREE.Texture {
  if (plankTex) return plankTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const rng = mulberry32(7);
  for (let i = 0; i < 4; i++) {
    const l = 120 + rng() * 30;
    ctx.fillStyle = `rgb(${l + 40},${l},${l - 50})`;
    ctx.fillRect(0, i * 32, 128, 32);
    for (let k = 0; k < 40; k++) {
      ctx.strokeStyle = `rgba(70,45,25,${0.1 + rng() * 0.2})`;
      ctx.beginPath();
      const y = i * 32 + rng() * 32;
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(40, y + rng() * 4 - 2, 80, y + rng() * 4 - 2, 128, y);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(40,25,12,0.8)';
    ctx.fillRect(0, i * 32, 128, 2);
    ctx.fillStyle = 'rgba(30,20,10,0.9)';
    for (const x of [10, 118]) ctx.fillRect(x, i * 32 + 14, 3, 3);
  }
  plankTex = new THREE.CanvasTexture(c);
  plankTex.colorSpace = THREE.SRGBColorSpace;
  return plankTex;
}

let beamTex: THREE.Texture | null = null;
export function beamTexture(): THREE.Texture {
  if (beamTex) return beamTex;
  const c = document.createElement('canvas');
  c.width = 4; c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 128, 0, 0);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 128);
  beamTex = new THREE.CanvasTexture(c);
  return beamTex;
}

let glowTex: THREE.Texture | null = null;
export function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.8)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

function makeSign(text: string, color: number): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(40,28,18,0.82)';
  ctx.beginPath();
  ctx.roundRect(4, 4, 504, 56, 16);
  ctx.fill();
  ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
  ctx.font = '700 28px ui-rounded, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(2.4, 0.3, 1);
  return s;
}

