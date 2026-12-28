import * as THREE from 'three';
import type { Collider } from '../game/Physics';
import { mulberry32 } from '../util/noise';
import { BackroomsMap } from './Backrooms';
import { Kit } from './Kit';
import type { World } from './World';

/**
 * The Rat Arena: a square colosseum floating far off to the west, for the wave-survival
 * mode. Sand floor, high stone walls with four barred gates (the rats pour in from them),
 * stepped stands full of cheering rat spectators, banners, torches, and a few pillars
 * and crates for cover.
 */
export const ARENA = new THREE.Vector3(-16000, 60, 0);
export const ARENA_SIZE = 64;
export const inArena = (x: number): boolean => x < -15000 && x > -17000;

export class Arena {
  readonly root = new THREE.Group();
  readonly center = ARENA.clone().add(new THREE.Vector3(ARENA_SIZE / 2, 0, ARENA_SIZE / 2));
  /** Just inside each gate: where waves come in. */
  readonly gates: THREE.Vector3[];
  /** An open grid over the arena (the Flickerman finds its way, and its portals, with it). */
  readonly map = new BackroomsMap(1, { n: 8, cell: 8, x0: 0, z0: 0, open: true });
  readonly origin = { x: ARENA.x, z: ARENA.z, y: ARENA.y };
  private readonly torches: THREE.PointLight[] = [];
  private readonly crowd: THREE.Object3D[] = [];
  private t = 0;

  constructor(scene: THREE.Scene, world: World) {
    scene.add(this.root);
    const S = ARENA_SIZE, O = ARENA;
    world.flatZones.push({ x0: O.x - 30, x1: O.x + S + 30, z0: O.z - 30, z1: O.z + S + 30, y: O.y });
    const h = S / 2;
    this.gates = [[h, 3], [h, S - 3], [3, h], [S - 3, h]].map(([x, z]) => O.clone().add(new THREE.Vector3(x, 0, z)));
    const k = new Kit(O.x, O.y, O.z);
    const tex = (draw: (g: CanvasRenderingContext2D, s: number) => void, rep: number) => {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      draw(c.getContext('2d')!, 128);
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rep, rep);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    const rng = mulberry32(5150);
    const sand = new THREE.MeshStandardMaterial({ map: tex((g, s) => { g.fillStyle = '#d8b878'; g.fillRect(0, 0, s, s); for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(${150 + rng() * 60}, ${120 + rng() * 50}, 70, 0.5)`; g.fillRect(rng() * s, rng() * s, 2, 2); } }, 1), roughness: 1 });
    const stoneMap = tex((g, s) => { g.fillStyle = '#9a8f80'; g.fillRect(0, 0, s, s); g.strokeStyle = '#6a6052'; g.lineWidth = 3; for (let y = 0; y <= s; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); for (let x = (y / 32) % 2 ? 0 : 32; x < s; x += 64) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 32); g.stroke(); } } }, 1);
    const stone = new THREE.MeshStandardMaterial({ map: stoneMap, roughness: 0.95 });
    const darkStone = new THREE.MeshStandardMaterial({ color: 0x5a544c, roughness: 1 });
    const iron = new THREE.MeshStandardMaterial({ color: 0x2a2a2e, metalness: 0.8, roughness: 0.4 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a5d33, roughness: 0.9 });
    const red = new THREE.MeshStandardMaterial({ color: 0xb02a2a, roughness: 0.8, side: THREE.DoubleSide });
    const gold = new THREE.MeshStandardMaterial({ color: 0xe0b030, metalness: 0.7, roughness: 0.3, emissive: 0x402a00, emissiveIntensity: 0.4 });
    // Floor
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(S, S), sand);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(O.x + h, O.y + 0.01, O.z + h);
    floor.receiveShadow = true;
    (sand.map as THREE.Texture).repeat.set(S / 4, S / 4);
    this.root.add(floor);
    // Walls (inner faces exactly on the arena edge), with barred gates in the middle of each side
    const H = 4.2, T = 0.8, gw = 3;
    const o = { surface: 'stone' as const, blocker: true, tile: 2 };
    for (const [x0, z0, x1, z1] of [[-T, -T, h - gw / 2, 0], [h + gw / 2, -T, S + T, 0], [-T, S, h - gw / 2, S + T], [h + gw / 2, S, S + T, S + T],
      [-T, 0, 0, h - gw / 2], [-T, h + gw / 2, 0, S], [S, 0, S + T, h - gw / 2], [S, h + gw / 2, S + T, S]]) k.box(x0, 0, z0, x1, H, z1, stone, o);
    // Gates: an arch over each, with iron bars (solid)
    for (const [cx, cz, alongX] of [[h, -T / 2, true], [h, S + T / 2, true], [-T / 2, h, false], [S + T / 2, h, false]] as const) {
      const ax = alongX ? gw / 2 : T / 2, az = alongX ? T / 2 : gw / 2;
      k.box(cx - ax, 2.8, cz - az, cx + ax, H, cz + az, darkStone, o);
      if (cz > S) continue; // the south gate stays open: it's the way out
      for (let i = 0; i <= 6; i++) {
        const tt = -gw / 2 + (i / 6) * gw;
        k.cyl(alongX ? cx + tt : cx, alongX ? cz : cz + tt, 0.05, 0, 2.8, iron, { collide: false, seg: 6 });
      }
      // The bars are the visual; this is just solid
      k.colliders.push({ kind: 'box', minX: O.x + cx - ax, maxX: O.x + cx + ax, minY: O.y, maxY: O.y + 2.8, minZ: O.z + cz - az, maxZ: O.z + cz + az, surface: 'metal' });
    }
    // The way out: an open south gate with a glowing EXIT sign and a lit path through the stands
    {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 96;
      const g = c.getContext('2d')!;
      g.fillStyle = '#1e5a22'; g.fillRect(0, 0, 256, 96);
      g.fillStyle = '#d6ffc8'; g.font = 'bold 54px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('EXIT ➜', 128, 50);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      for (const dz of [-T / 2 - 0.02, T / 2 + 0.02]) {
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.8), new THREE.MeshBasicMaterial({ map: t }));
        sign.position.set(O.x + h, O.y + 3.5, O.z + S + T / 2 + dz);
        sign.rotation.y = dz < 0 ? Math.PI : 0;
        this.root.add(sign);
      }
      const glow = new THREE.PointLight(0x7aff7a, 3, 10, 1.5);
      glow.position.set(O.x + h, O.y + 2.4, O.z + S - 1);
      this.root.add(glow);
      const path = new THREE.Mesh(new THREE.PlaneGeometry(gw, 12), new THREE.MeshStandardMaterial({ color: 0x6a5a48, roughness: 1 }));
      path.rotation.x = -Math.PI / 2;
      path.position.set(O.x + h, O.y + 0.02, O.z + S + 6);
      this.root.add(path);
    }
    // Battlements along the top
    for (let i = 0; i < S; i += 2) for (const [x, z] of [[i, -T / 2], [i, S + T / 2], [-T / 2, i], [S + T / 2, i]]) k.box(x - 0.4, H, z - 0.4, x + 0.4, H + 0.6, z + 0.4, stone, { collide: false });
    // Stands: stepped seating outside the walls, packed with rat spectators
    const crowdGeo = new THREE.SphereGeometry(0.22, 8, 6);
    const crowdMats = [0x7a7066, 0x5a5048, 0x9a8a78, 0x6a5a4a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 1 }));
    for (let row = 0; row < 5; row++) {
      const d = T + 0.5 + row * 1.4, y = H - 1.2 + row * 1.0;
      for (const [x0, z0, x1, z1] of [[-d - 1.4, -d - 1.4, S + d + 1.4, -d], [-d - 1.4, S + d, h - gw / 2, S + d + 1.4], [h + gw / 2, S + d, S + d + 1.4, S + d + 1.4], [-d - 1.4, -d, -d, S + d], [S + d, -d, S + d + 1.4, S + d]]) {
        k.box(x0, 0, z0, x1, y, z1, darkStone, { collide: false, tile: 2 });
      }
      for (let n = 0; n < 60; n++) {
        const side = n % 4, t = rng() * (S + 2 * d) - d;
        const [x, z] = side === 0 ? [t, -d - 0.7] : side === 1 ? [t, S + d + 0.7] : side === 2 ? [-d - 0.7, t] : [S + d + 0.7, t];
        if (side === 1 && Math.abs(x - h) < gw / 2 + 0.3) continue; // keep the exit path clear
        const m = new THREE.Mesh(crowdGeo, crowdMats[Math.floor(rng() * crowdMats.length)]);
        m.position.set(O.x + x, O.y + y + 0.2, O.z + z);
        m.scale.set(1, 1.3, 1);
        m.userData.phase = rng() * 6;
        this.root.add(m);
        this.crowd.push(m);
      }
    }
    // Banners and torches round the walls
    for (let i = 0; i < 4; i++) for (const tt of [0.2, 0.8]) {
      const side = i, t = tt * S;
      const [x, z, ry] = side === 0 ? [t, 0.02, 0] : side === 1 ? [t, S - 0.02, Math.PI] : side === 2 ? [0.02, t, Math.PI / 2] : [S - 0.02, t, -Math.PI / 2];
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.4), red);
      banner.position.set(O.x + x, O.y + H - 1.6, O.z + z);
      banner.rotation.y = ry;
      this.root.add(banner);
      const emblem = new THREE.Mesh(new THREE.CircleGeometry(0.4, 16), gold);
      emblem.position.copy(banner.position).add(new THREE.Vector3(Math.sin(ry) * 0.01, 0.2, Math.cos(ry) * 0.01));
      emblem.rotation.y = ry;
      this.root.add(emblem);
    }
    for (const [x, z] of [[2, 2], [S - 2, 2], [2, S - 2], [S - 2, S - 2]]) {
      k.cyl(x, z, 0.25, 0, 2.4, darkStone, { surface: 'stone' });
      const fire = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.6, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.4, 0.4) }));
      fire.position.set(O.x + x, O.y + 2.7, O.z + z);
      this.root.add(fire);
      const l = new THREE.PointLight(0xff9a40, 4, 22, 1.5);
      l.position.copy(fire.position).add(new THREE.Vector3(0, 0.4, 0));
      this.root.add(l);
      this.torches.push(l);
    }
    // Cover: pillars and crate stacks
    for (const [x, z] of [[h - 12, h - 12], [h + 12, h - 12], [h - 12, h + 12], [h + 12, h + 12], [h, h - 18], [h, h + 18]]) {
      k.cyl(x, z, 0.9, 0, 3.4, stone, { surface: 'stone', seg: 14 });
      k.cyl(x, z, 1.1, 3.4, 3.7, darkStone, { surface: 'stone', seg: 14 });
    }
    for (const [x, z, n] of [[h - 20, h + 4, 2], [h + 20, h - 4, 2], [h - 5, h + 22, 1], [h + 6, h - 22, 1], [h + 3, h + 3, 1]]) {
      for (let i = 0; i < n; i++) k.box(x - 0.6 + i * 0.3, i * 1.2, z - 0.6, x + 0.6 + i * 0.3, (i + 1) * 1.2, z + 0.6, wood, { surface: 'wood', tile: 1.2 });
    }
    // A golden rat statue looking down from the north stands
    k.box(h - 1.5, H + 0.6, -T - 5, h + 1.5, H + 1.4, -T - 2, darkStone, { collide: false });
    const statue = new THREE.Mesh(new THREE.SphereGeometry(1.1, 16, 12), gold);
    statue.scale.set(0.9, 1.3, 1.1);
    statue.position.set(O.x + h, O.y + H + 2.6, O.z - T - 3.5);
    this.root.add(statue);
    const b = k.build(this.root);
    for (const c of k.colliders) world.dynamicColliders.push(c);
    this.colliders = k.colliders;
    if (b) world.extraBlockers.push(b);
  }

  readonly colliders: Collider[];

  /** Where the rats come in (every gate but the open exit). */
  get spawnGates(): THREE.Vector3[] { return this.gates.filter((_, i) => i !== 1); }

  /** Has this point left the arena (out the exit, or flung over the walls)? */
  outside(p: THREE.Vector3, margin = 0.6): boolean {
    const x = p.x - ARENA.x, z = p.z - ARENA.z;
    return x < -margin || x > ARENA_SIZE + margin || z < -margin || z > ARENA_SIZE + margin || p.y < ARENA.y - 6;
  }

  /** Is this point inside the arena floor? */
  inside(p: THREE.Vector3): boolean {
    const x = p.x - ARENA.x, z = p.z - ARENA.z;
    return x > 0 && x < ARENA_SIZE && z > 0 && z < ARENA_SIZE && Math.abs(p.y - ARENA.y) < 20;
  }

  /** The crowd bobs, and cheers harder when `hype` is high (a wave cleared, a boss down). */
  update(dt: number, hype: number): void {
    this.t += dt;
    for (const m of this.crowd) m.position.y += Math.sin(this.t * (4 + hype * 8) + m.userData.phase) * dt * (0.15 + hype * 0.8);
    for (const l of this.torches) l.intensity = 3.5 + Math.sin(this.t * 13 + l.position.x) * 0.6 + Math.random() * 0.5;
  }
}
