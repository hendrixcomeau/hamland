import * as THREE from 'three';
import { plankTexture } from '../combat/WeaponPickups';
import type { Collider } from '../game/Physics';
import { mulberry32 } from '../util/noise';
import { Kit } from './Kit';
import { worldUniforms } from './materials';
import type { World } from './World';

/**
 * The Deep Forest: a big, dense forest map off to the far west. Giant trees with thick,
 * wind-swayed leaf canopies, treehouses linked by rope bridges (bounce mushrooms take you
 * up), cabins on the ground, earth tunnels, rocks, logs and ferns.
 *
 * Used twice: in normal play it's an area full of rat camps (through the forest gate at
 * home), and in multiplayer it's the Battle Forest PvP map. It's built from a fixed seed,
 * so everyone gets exactly the same layout.
 */
export const FOREST = new THREE.Vector3(-24000, 30, 0);
export const FOREST_SIZE = 240;
export const inForest = (x: number): boolean => x < -23000 && x > -25000;

const DECK_Y = 4.6;
const DECK_R = 4.0;
const CELL = 8;

interface Rect { x0: number; z0: number; x1: number; z1: number }

let leafTex: THREE.CanvasTexture | null = null;
function leaves(): THREE.CanvasTexture {
  if (leafTex) return leafTex;
  const s = 256, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const rng = mulberry32(77);
  // A dense cluster of leaves, each with a midrib, in several greens
  for (let i = 0; i < 70; i++) {
    const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * s * 0.4;
    const x = s / 2 + Math.cos(a) * d, y = s / 2 + Math.sin(a) * d;
    const len = 26 + rng() * 22, w = len * (0.38 + rng() * 0.12), rot = rng() * Math.PI * 2;
    const shade = 0.55 + rng() * 0.45;
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.fillStyle = `rgb(${Math.floor(60 * shade + 20)}, ${Math.floor(140 * shade + 30)}, ${Math.floor(40 * shade + 15)})`;
    g.beginPath();
    g.moveTo(0, -len / 2);
    g.quadraticCurveTo(w, 0, 0, len / 2);
    g.quadraticCurveTo(-w, 0, 0, -len / 2);
    g.fill();
    g.strokeStyle = `rgba(30, 70, 20, 0.6)`;
    g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, -len / 2); g.lineTo(0, len / 2); g.stroke();
    g.restore();
  }
  leafTex = new THREE.CanvasTexture(c);
  leafTex.colorSpace = THREE.SRGBColorSpace;
  return leafTex;
}

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, repeat = 1): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Leaves sway in the wind (a little vertex shader nudge, per instance). */
function swayMaterial(map: THREE.Texture, opts: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85, emissive: 0x1a3a12, emissiveIntensity: 0.35, ...opts });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = worldUniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          float ph = ip.x * 0.37 + ip.z * 0.29;
          transformed.x += sin(uTime * 1.6 + ph) * 0.08 * (position.y + 0.5);
          transformed.z += cos(uTime * 1.3 + ph * 1.3) * 0.06 * (position.y + 0.5);
        #endif`);
  };
  return m;
}

export class Forest {
  readonly root = new THREE.Group();
  /** Ground spawn points (PvP), local→world already applied. */
  readonly spawns: THREE.Vector3[] = [];
  /** Rat camps for normal play: ground camps and slinger perches on treehouse decks. */
  readonly dens: { center: THREE.Vector3; perch: boolean }[] = [];
  /** Loot boxes up in the treehouses. */
  readonly chests: THREE.Vector3[] = [];
  /** The forest gate (where you arrive from home, and leave). */
  readonly gate = FOREST.clone().add(new THREE.Vector3(FOREST_SIZE / 2, 0, 7));
  readonly gateYaw = 0;
  /** 🐀 The giant rat village (north end): walk in and the whole horde comes out. */
  readonly village: { center: THREE.Vector3; r: number; huts: THREE.Vector3[]; gate: THREE.Vector3 };
  /** Campfires and flags in the village (they flicker and wave). */
  private readonly villageFx: { fires: THREE.Mesh[]; flags: THREE.Mesh[] } = { fires: [], flags: [] };
  /** Bounce mushrooms: tag → the deck point they fling you toward. */
  readonly pads = new Map<string, THREE.Vector3>();
  /** How the canopy came out: treehouses, bridges, and separate bridge networks (1 = all linked). */
  stats = { houses: 0, bridges: 0, groups: 0 };
  private readonly grid = new Map<number, Collider[]>();
  private query = 0;

  constructor(scene: THREE.Scene, world: World, seed = 9090) {
    scene.add(this.root);
    const O = FOREST, S = FOREST_SIZE;
    world.flatZones.push({ x0: O.x - 20, x1: O.x + S + 20, z0: O.z - 20, z1: O.z + S + 20, y: O.y });
    world.colliderSources.push((x, z, out) => this.collidersNear(x, z, out));
    const rng = mulberry32(seed);
    const R = (a: number, b: number) => a + rng() * (b - a);
    const k = new Kit(O.x, O.y, O.z);
    const blockers = new Kit(O.x, O.y, O.z); // camera blockers kept in their own merged mesh
    const used: Rect[] = [];
    const free = (x0: number, z0: number, x1: number, z1: number, pad = 1) => x0 > 6 && z0 > 6 && x1 < S - 6 && z1 < S - 6 && !used.some((r) => x0 - pad < r.x1 && x1 + pad > r.x0 && z0 - pad < r.z1 && z1 + pad > r.z0);
    const claim = (x0: number, z0: number, x1: number, z1: number) => used.push({ x0, z0, x1, z1 });

    // ---- Materials ----
    const plank = plankTexture().clone();
    plank.wrapS = plank.wrapT = THREE.RepeatWrapping;
    plank.needsUpdate = true;
    const wood = new THREE.MeshStandardMaterial({ map: plank, roughness: 0.85 });
    const darkWood = new THREE.MeshStandardMaterial({ color: 0x5a3c22, roughness: 0.9 });
    const barkTex = canvasTex(128, (g, s) => {
      g.fillStyle = '#5a3f28'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${30 + Math.random() * 30}, ${20 + Math.random() * 20}, 10, 0.6)`; g.fillRect(Math.random() * s, 0, 2 + Math.random() * 5, s); }
      for (let i = 0; i < 30; i++) { g.fillStyle = 'rgba(90, 120, 60, 0.35)'; g.fillRect(Math.random() * s, Math.random() * s, 8, 3); }
    });
    const bark = new THREE.MeshStandardMaterial({ map: barkTex, roughness: 1 });
    const earth = new THREE.MeshStandardMaterial({ color: 0x5a4430, roughness: 1 });
    const moss = new THREE.MeshStandardMaterial({ color: 0x4f7a32, roughness: 1 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x7a3a26, roughness: 0.8 });
    const rope = new THREE.MeshStandardMaterial({ color: 0xc8a870, roughness: 1 });
    const stone = new THREE.MeshStandardMaterial({ color: 0x7a7a72, roughness: 0.95, flatShading: true });
    const capMat = new THREE.MeshStandardMaterial({ color: 0xd83a2a, roughness: 0.5, emissive: 0x401008, emissiveIntensity: 0.4 });
    const dotMat = new THREE.MeshStandardMaterial({ color: 0xfff4e0, roughness: 0.6 });
    const innerLeaf = new THREE.MeshStandardMaterial({ color: 0x24501c, roughness: 1, emissive: 0x0e2a0a, emissiveIntensity: 0.3 });

    // ---- The forest floor ----
    const floorTex = canvasTex(256, (g, s) => {
      g.fillStyle = '#3e4a24'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 900; i++) {
        const c = [[92, 70, 38], [70, 90, 40], [120, 90, 45], [55, 70, 30], [140, 110, 50]][i % 5];
        g.fillStyle = `rgba(${c[0]}, ${c[1]}, ${c[2]}, 0.55)`;
        g.beginPath(); g.ellipse(Math.random() * s, Math.random() * s, 2 + Math.random() * 4, 1 + Math.random() * 2, Math.random() * 3, 0, Math.PI * 2); g.fill();
      }
    }, S / 6);
    const floor = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.PlaneGeometry(S + 40, S + 40), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(O.x + S / 2, O.y + 0.005, O.z + S / 2);
    floor.receiveShadow = true;
    this.root.add(floor);
    // Invisible walls round the edge, hidden behind a hedge of trunks
    for (const [x0, z0, x1, z1] of [[-2, -2, S + 2, 0], [-2, S, S + 2, S + 2], [-2, 0, 0, S], [S, 0, S + 2, S]]) k.box(x0, 0, z0, x1, 30, z1, darkWood, { collide: true });

    // ---- The gate clearing (south edge, middle) ----
    const gx = S / 2;
    claim(gx - 8, 0, gx + 8, 16);
    for (const sx of [-1.6, 1.6]) k.cyl(gx + sx, 2.5, 0.25, 0, 3.2, bark, { surface: 'wood' });
    k.box(gx - 2.1, 3.0, 2.25, gx + 2.1, 3.5, 2.75, wood, { surface: 'wood' });

    // ---- 🐀 The giant rat village (north end, middle) ----
    {
      const VX = S / 2, VZ = S - 46, VR = 26;
      claim(VX - VR - 4, VZ - VR - 4, VX + VR + 4, VZ + VR + 4);
      const dirt = new THREE.MeshStandardMaterial({ color: 0x6a5238, roughness: 1 });
      const straw = new THREE.MeshStandardMaterial({ color: 0xb8964a, roughness: 1, flatShading: true });
      const mud = new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 1 });
      const cloth = new THREE.MeshStandardMaterial({ color: 0xa82a20, roughness: 0.9, side: THREE.DoubleSide });
      const bone = new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.7 });
      const ember = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.2, 0.2) });
      const ratFur = new THREE.MeshStandardMaterial({ color: 0x6a6058, roughness: 0.9 });
      const redEye = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.3, 0.1) });
      const doorDark = new THREE.MeshBasicMaterial({ color: 0x0a0604 });
      const disc = new THREE.CylinderGeometry(VR + 2, VR + 2, 0.06, 48);
      disc.translate(VX, 0.02, VZ);
      k.add(disc, dirt);
      // A palisade of sharpened logs all round, with a gate facing the forest gate (south)
      const n = Math.floor((Math.PI * 2 * VR) / 1.0);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        if (Math.abs(Math.atan2(Math.cos(a), -Math.sin(a))) < 0.12) continue; // (the gateway, at -z)
        const x = VX + Math.cos(a) * VR, z = VZ + Math.sin(a) * VR, h = 3.4 + rng() * 0.9;
        k.cyl(x, z, 0.32, 0, h, bark, { seg: 7, surface: 'wood' });
        const tip = new THREE.ConeGeometry(0.32, 0.7, 7);
        tip.translate(x, h + 0.35, z);
        k.add(tip, darkWood);
      }
      const gz = VZ - VR;
      for (const sx of [-3.2, 3.2]) k.cyl(VX + sx, gz, 0.5, 0, 6, bark, { seg: 10, surface: 'wood' });
      k.box(VX - 3.8, 5.4, gz - 0.4, VX + 3.8, 6.1, gz + 0.4, darkWood, { surface: 'wood' });
      // A big rat skull over the gate
      const skull = new THREE.SphereGeometry(0.9, 12, 10); skull.scale(1, 0.8, 1.4); skull.translate(VX, 6.9, gz - 0.3); k.add(skull, bone);
      for (const sx of [-0.45, 0.45]) { const e = new THREE.SphereGeometry(0.2, 8, 6); e.translate(VX + sx, 7.05, gz - 1.3); k.add(e, redEye); }
      // Huts in two rings: round mud walls, straw roofs, dark doorways facing the middle
      const huts: THREE.Vector3[] = [];
      for (const [ring, cnt] of [[10, 7], [18.5, 13]] as const) {
        for (let i = 0; i < cnt; i++) {
          const a = (i / cnt) * Math.PI * 2 + (ring > 15 ? 0.12 : 0.4);
          const x = VX + Math.cos(a) * ring, z = VZ + Math.sin(a) * ring;
          if (z < VZ - VR + 7 && Math.abs(x - VX) < 6) continue; // (keep the way in clear)
          const r = 2.0 + rng() * 0.7, h = 2.2 + rng() * 0.5;
          k.cyl(x, z, r, 0, h, mud, { seg: 14, surface: 'wood', blocker: true });
          const roof = new THREE.ConeGeometry(r + 0.6, 2.2 + rng(), 12);
          roof.translate(x, h + 1.1, z);
          blockers.add(roof, straw, true);
          // Doorway (a dark patch on the wall, toward the middle)
          const da = Math.atan2(VZ - z, VX - x);
          const door = new THREE.BoxGeometry(1.1, 1.5, 0.1);
          door.rotateY(-da + Math.PI / 2);
          door.translate(x + Math.cos(da) * (r + 0.02), 0.75, z + Math.sin(da) * (r + 0.02));
          k.add(door, doorDark);
          huts.push(FOREST.clone().add(new THREE.Vector3(x + Math.cos(da) * (r + 1.2), 0, z + Math.sin(da) * (r + 1.2))));
        }
      }
      // The great rat totem in the middle: a stack of logs with a giant rat head on top
      k.cyl(VX, VZ, 1.3, 0, 9, bark, { seg: 12, surface: 'wood' });
      for (let i = 0; i < 4; i++) { const ring = new THREE.TorusGeometry(1.35, 0.12, 6, 16); ring.rotateX(Math.PI / 2); ring.translate(VX, 1.5 + i * 2.2, VZ); k.add(ring, cloth); }
      const head = new THREE.SphereGeometry(1.8, 16, 12); head.scale(1, 0.9, 1.3); head.translate(VX, 10.4, VZ); k.add(head, ratFur);
      const snout = new THREE.ConeGeometry(0.9, 1.8, 12); snout.rotateX(-Math.PI / 2); snout.translate(VX, 10.1, VZ - 2.9); k.add(snout, ratFur);
      const nose = new THREE.SphereGeometry(0.28, 8, 6); nose.translate(VX, 10.1, VZ - 3.8); k.add(nose, new THREE.MeshStandardMaterial({ color: 0xe08a90 }));
      for (const sx of [-1, 1]) {
        const ear = new THREE.CylinderGeometry(0.9, 0.9, 0.15, 14); ear.rotateX(Math.PI / 2); ear.translate(VX + sx * 1.3, 12.0, VZ + 0.2); k.add(ear, ratFur);
        const eye = new THREE.SphereGeometry(0.25, 8, 6); eye.translate(VX + sx * 0.75, 10.8, VZ - 1.9); k.add(eye, redEye);
        for (let q = 0; q < 2; q++) { const tooth = new THREE.BoxGeometry(0.25, 0.5, 0.1); tooth.translate(VX + sx * 0.15, 9.5, VZ - 3.5); k.add(tooth, bone); void q; }
      }
      // Campfires, flags and watchtowers
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.6, x = VX + Math.cos(a) * 5.5, z = VZ + Math.sin(a) * 5.5;
        for (let q = 0; q < 5; q++) { const st = new THREE.SphereGeometry(0.25, 6, 5); st.translate(x + Math.cos(q * 1.26) * 0.7, 0.15, z + Math.sin(q * 1.26) * 0.7); k.add(st, stone); }
        const f = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.0, 7), ember);
        f.position.set(O.x + x, O.y + 0.5, O.z + z);
        this.root.add(f);
        this.villageFx.fires.push(f);
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.2, x = VX + Math.cos(a) * 14, z = VZ + Math.sin(a) * 14;
        k.cyl(x, z, 0.08, 0, 5, darkWood, { seg: 6, collide: false });
        const fl = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.9, 6, 1), cloth);
        fl.geometry.translate(0.7, 0, 0);
        fl.position.set(O.x + x, O.y + 4.5, O.z + z);
        this.root.add(fl);
        this.villageFx.flags.push(fl);
      }
      for (const a of [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75]) {
        const x = VX + Math.cos(a) * (VR - 3), z = VZ + Math.sin(a) * (VR - 3);
        for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.cyl(x + dx * 1.1, z + dz * 1.1, 0.15, 0, 6, bark, { seg: 6, surface: 'wood' });
        k.box(x - 1.5, 6, z - 1.5, x + 1.5, 6.3, z + 1.5, wood, { surface: 'wood' });
        const r2 = new THREE.ConeGeometry(2.2, 1.6, 4); r2.rotateY(Math.PI / 4); r2.translate(x, 8.5, z); blockers.add(r2, straw, true);
      }
      this.village = { center: FOREST.clone().add(new THREE.Vector3(VX, 0, VZ)), r: VR, huts, gate: FOREST.clone().add(new THREE.Vector3(VX, 0, gz - 4)) };
    }

    // ---- Ground cabins ----
    for (let n = 0, tries = 0; n < 10 && tries < 400; tries++) {
      const w = R(4, 6), d = R(3.5, 5), x0 = R(8, S - 14), z0 = R(20, S - 14);
      if (!free(x0, z0, x0 + w, z0 + d, 3)) continue;
      claim(x0 - 1, z0 - 1, x0 + w + 1, z0 + d + 2);
      const H = 2.2, T = 0.15, door = x0 + w / 2;
      const o = { surface: 'wood' as const, blocker: true, tile: 1.5 };
      k.box(x0, 0, z0, x0 + w, H, z0 + T, wood, o);
      k.box(x0, 0, z0, x0 + T, H, z0 + d, wood, o);
      k.box(x0 + w - T, 0, z0, x0 + w, H, z0 + d, wood, o);
      k.box(x0, 0, z0 + d - T, door - 0.5, H, z0 + d, wood, o);
      k.box(door + 0.5, 0, z0 + d - T, x0 + w, H, z0 + d, wood, o);
      k.box(door - 0.5, 1.3, z0 + d - T, door + 0.5, H, z0 + d, wood, o);
      k.box(x0 + 0.1, 0.01, z0 + 0.1, x0 + w - 0.1, 0.03, z0 + d - 0.1, darkWood, { collide: false });
      const tri = new THREE.Shape();
      tri.moveTo(-0.3, 0); tri.lineTo(d + 0.3, 0); tri.lineTo(d / 2, 1.4); tri.closePath();
      const roof = new THREE.ExtrudeGeometry(tri, { depth: w + 0.6, bevelEnabled: false });
      roof.rotateY(-Math.PI / 2);
      roof.translate(x0 + w + 0.3, H, z0);
      k.add(roof, roofMat, true);
      k.box(x0 - 0.3, H - 0.05, z0 - 0.3, x0 + w + 0.3, H + 0.05, z0 + d + 0.3, darkWood, { surface: 'wood' });
      this.dens.push({ center: FOREST.clone().add(new THREE.Vector3(x0 + w / 2, 0, z0 + d + 2.5)), perch: false });
      n++;
    }

    // ---- Tunnels: skinny passages that dip under the ground ----
    // Steps lead down into an open trench at each end; the middle runs under the forest floor
    // (you can walk right over the top). The floor has holes cut where the trenches are.
    const holes: Rect[] = [];
    const sunk: { x0: number; z0: number; x1: number; z1: number; y: number }[] = [];
    for (let n = 0, tries = 0; n < 7 && tries < 400; tries++) {
      const alongX = rng() < 0.5, len = R(14, 26), W = 1.0, D = 1.3, T = 0.3, ramp = 3.4, steps = 10;
      const total = len + ramp * 2;
      const cx = R(20, S - 20), cz = R(24, S - 20);
      // Work in (u along the tunnel, v across it), then map to x/z
      const toXZ = (u0: number, v0: number, u1: number, v1: number) => alongX
        ? [cx + Math.min(u0, u1), cz + Math.min(v0, v1), cx + Math.max(u0, u1), cz + Math.max(v0, v1)] as const
        : [cx + Math.min(v0, v1), cz + Math.min(u0, u1), cx + Math.max(v0, v1), cz + Math.max(u0, u1)] as const;
      const [fx0, fz0, fx1, fz1] = toXZ(-total / 2, -W / 2 - T, total / 2, W / 2 + T);
      if (!free(fx0, fz0, fx1, fz1, 3)) continue;
      claim(fx0 - 1.5, fz0 - 1.5, fx1 + 1.5, fz1 + 1.5);
      const B = (u0: number, y0: number, v0: number, u1: number, y1: number, v1: number, mat: THREE.Material, o: Parameters<Kit['box']>[7] = {}) => {
        const [x0, z0, x1, z1] = toXZ(u0, v0, u1, v1);
        k.box(x0, y0, z0, x1, y1, z1, mat, o);
      };
      const o = { surface: 'stone' as const, blocker: true };
      // Walls, the floor and the roof over the covered part
      for (const sv of [-1, 1]) B(-total / 2, -D - 0.1, sv * W / 2, total / 2, 0, sv * (W / 2 + T), earth, o);
      B(-total / 2, -D - 0.1, -W / 2, total / 2, -D, W / 2, earth, { collide: false });
      B(-len / 2, -0.28, -W / 2 - T, len / 2, 0, W / 2 + T, earth, o);
      // The ground in here is the tunnel floor
      const [ix0, iz0, ix1, iz1] = toXZ(-total / 2, -W / 2 - 0.05, total / 2, W / 2 + 0.05);
      sunk.push({ x0: O.x + ix0, z0: O.z + iz0, x1: O.x + ix1, z1: O.z + iz1, y: O.y - D });
      // Steps down at both ends, and a hole in the floor over each trench
      for (const e of [-1, 1]) {
        for (let i = 0; i < steps; i++) {
          const top = -D + (D * (steps - i)) / (steps + 1);
          const a = e * (total / 2 - (i * ramp) / steps), b = e * (total / 2 - ((i + 1) * ramp) / steps);
          B(a, -D, -W / 2, b, top, W / 2, earth, { surface: 'stone' });
        }
        B(e * total / 2, -D - 0.1, -W / 2 - T, e * (total / 2 + 0.2), 0, W / 2 + T, earth, { collide: false });
        const [hx0, hz0, hx1, hz1] = toXZ(e * total / 2, -W / 2 - T, e * len / 2, W / 2 + T);
        holes.push({ x0: hx0, z0: hz0, x1: hx1, z1: hz1 });
        // A timber frame round the mouth where it goes under
        for (const sv of [-1, 1]) B(e * len / 2 - 0.12, -D, sv * (W / 2 - 0.12), e * len / 2 + 0.12, -0.2, sv * W / 2, darkWood, { collide: false });
        B(e * len / 2 - 0.12, -0.4, -W / 2, e * len / 2 + 0.12, -0.2, W / 2, darkWood, { collide: false });
      }
      // Glowing mushrooms along the walls so you can see down there
      for (let i = 0; i < 8; i++) {
        const t = ((i + 0.5) / 8 - 0.5) * len, side = i % 2 ? 1 : -1;
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshStandardMaterial({ color: 0x9affd0, emissive: 0x4affb0, emissiveIntensity: 1.8 }));
        const u = t, v = side * (W / 2 - 0.1);
        m.position.set(O.x + cx + (alongX ? u : v), O.y - D + 0.08, O.z + cz + (alongX ? v : u));
        this.root.add(m);
      }
      this.dens.push({ center: FOREST.clone().add(new THREE.Vector3(alongX ? cx + total / 2 + 3 : cx, 0, alongX ? cz : cz + total / 2 + 3)), perch: false });
      n++;
    }
    world.flatZones.unshift(...sunk);
    // Rebuild the forest floor with the trench holes cut out
    {
      const half = S / 2 + 20;
      const shape = new THREE.Shape();
      shape.moveTo(-half, -half); shape.lineTo(half, -half); shape.lineTo(half, half); shape.lineTo(-half, half); shape.closePath();
      for (const r of holes) {
        // Local floor coords: x - S/2, and the plane's y is -(z - S/2) once it's laid flat
        const x0 = r.x0 - S / 2, x1 = r.x1 - S / 2, y0 = -(r.z1 - S / 2), y1 = -(r.z0 - S / 2);
        const h = new THREE.Path();
        h.moveTo(x0, y0); h.lineTo(x0, y1); h.lineTo(x1, y1); h.lineTo(x1, y0); h.closePath();
        shape.holes.push(h);
      }
      floor.geometry.dispose();
      floor.geometry = new THREE.ShapeGeometry(shape);
      floorTex.repeat.set(1 / 6, 1 / 6);
    }

    // ---- Trees ----
    const trees: { x: number; z: number; r: number; h: number }[] = [];
    for (let tries = 0; trees.length < 150 && tries < 6000; tries++) {
      const x = R(4, S - 4), z = R(4, S - 4), r = R(0.8, 1.9);
      if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 6.2 + (t.r + r) * 0.8)) continue;
      if (used.some((u) => x + r + 1 > u.x0 && x - r - 1 < u.x1 && z + r + 1 > u.z0 && z - r - 1 < u.z1)) continue;
      trees.push({ x, z, r, h: R(30, 50) });
    }
    const leafCards: THREE.Matrix4[] = [];
    const leafColors: THREE.Color[] = [];
    const dummy = new THREE.Object3D();
    for (const t of trees) {
      k.cyl(t.x, t.z, t.r, 0, t.h, bark, { seg: 12, rTop: t.r * 0.6, surface: 'wood' });
      // Root flare
      k.cyl(t.x, t.z, t.r * 1.5, 0, 0.6, bark, { seg: 12, rTop: t.r, collide: false });
      // Canopy: a dark core plus lots of leaf cards
      const cr = R(5.5, 9), cy = t.h - cr * 0.3;
      const core = new THREE.IcosahedronGeometry(cr * 0.82, 1);
      core.scale(1, 0.72, 1);
      core.translate(t.x, cy, t.z);
      k.add(core, innerLeaf);
      // A couple of lower branches with their own leaf clumps
      const clumps: [number, number, number, number][] = [[t.x, cy, t.z, cr]];
      for (let b = 0; b < 4; b++) {
        const a = rng() * Math.PI * 2, by = t.h * R(0.35, 0.75), bl = R(2.5, 4.5);
        const br = new THREE.CylinderGeometry(0.12, 0.25, bl, 6);
        br.rotateZ(Math.PI / 2 - 0.4);
        br.rotateY(-a);
        br.translate(t.x + Math.cos(a) * bl / 2, by + 0.6, t.z + Math.sin(a) * bl / 2);
        k.add(br, bark);
        clumps.push([t.x + Math.cos(a) * bl, by + 1.2, t.z + Math.sin(a) * bl, R(1.6, 2.4)]);
      }
      for (const [x, y, z, rad] of clumps) {
        const n = Math.round(rad * rad * 1.4) + 6;
        for (let i = 0; i < n; i++) {
          const u = rng() * Math.PI * 2, v = Math.acos(2 * rng() - 1), d = Math.cbrt(rng()) * rad;
          dummy.position.set(O.x + x + Math.sin(v) * Math.cos(u) * d, O.y + y + Math.cos(v) * d * 0.7, O.z + z + Math.sin(v) * Math.sin(u) * d);
          dummy.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
          dummy.scale.setScalar(R(2.2, 3.4));
          dummy.updateMatrix();
          leafCards.push(dummy.matrix.clone());
          leafColors.push(new THREE.Color().setHSL(R(0.22, 0.32), R(0.45, 0.7), R(0.42, 0.62)));
        }
      }
    }
    const leafMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), swayMaterial(leaves()), leafCards.length);
    leafCards.forEach((m, i) => { leafMesh.setMatrixAt(i, m); leafMesh.setColorAt(i, leafColors[i]); });
    leafMesh.castShadow = true;
    leafMesh.receiveShadow = true;
    leafMesh.computeBoundingSphere();
    this.root.add(leafMesh);

    // ---- Treehouses on the biggest trees, with bounce mushrooms and rope bridges ----
    const big = trees.filter((t) => t.r > 1.0 && t.x > 14 && t.x < S - 14 && t.z > 20 && t.z < S - 14);
    const houses: { x: number; z: number }[] = [];
    for (const t of big) {
      if (houses.length >= 34) break;
      if (houses.some((h) => Math.hypot(h.x - t.x, h.z - t.z) < 11)) continue;
      houses.push({ x: t.x, z: t.z });
      // Deck
      const deck = new THREE.CylinderGeometry(DECK_R, DECK_R, 0.22, 20);
      deck.translate(t.x, DECK_Y - 0.11, t.z);
      k.add(deck, wood);
      this.collide({ kind: 'cyl', x: O.x + t.x, z: O.z + t.z, r: DECK_R, minY: O.y + DECK_Y - 0.22, maxY: O.y + DECK_Y, surface: 'wood' });
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        k.cyl(t.x + Math.cos(a) * (DECK_R - 0.1), t.z + Math.sin(a) * (DECK_R - 0.1), 0.05, DECK_Y, DECK_Y + 0.5, darkWood, { collide: false, seg: 5 });
      }
      const ring = new THREE.TorusGeometry(DECK_R - 0.1, 0.04, 5, 32);
      ring.rotateX(Math.PI / 2);
      ring.translate(t.x, DECK_Y + 0.5, t.z);
      k.add(ring, rope);
      // A little hut on one side of the trunk
      const side = Math.floor(rng() * 4), hx = t.x + [2.45, -2.45, 0, 0][side], hz = t.z + [0, 0, 2.45, -2.45][side];
      const hw = 1.1, Hh = 1.5, T = 0.1, o = { surface: 'wood' as const, blocker: true, tile: 1.2 };
      k.box(hx - hw, DECK_Y, hz - hw, hx + hw, DECK_Y + Hh, hz - hw + T, wood, o);
      k.box(hx - hw, DECK_Y, hz + hw - T, hx - 0.35, DECK_Y + Hh, hz + hw, wood, o);
      k.box(hx + 0.35, DECK_Y, hz + hw - T, hx + hw, DECK_Y + Hh, hz + hw, wood, o);
      k.box(hx - 0.35, DECK_Y + 0.9, hz + hw - T, hx + 0.35, DECK_Y + Hh, hz + hw, wood, o);
      k.box(hx - hw, DECK_Y, hz - hw, hx - hw + T, DECK_Y + Hh, hz + hw, wood, o);
      k.box(hx + hw - T, DECK_Y, hz - hw, hx + hw, DECK_Y + Hh, hz + hw, wood, o);
      const cone = new THREE.ConeGeometry(1.75, 1.1, 4);
      cone.rotateY(Math.PI / 4);
      cone.translate(hx, DECK_Y + Hh + 0.55, hz);
      k.add(cone, roofMat, true);
      this.chests.push(FOREST.clone().add(new THREE.Vector3(hx, DECK_Y, hz)));
      // Bounce mushroom at the foot of the tree, outside the deck: it flings you up onto it
      // Pick a side with clear sky above (no cabin roof, no other tree)
      const pr = DECK_R + 0.9;
      let pa = rng() * Math.PI * 2;
      for (let a = 0; a < 12; a++) {
        const ta = pa + a * (Math.PI / 6), x = t.x + Math.cos(ta) * pr, z = t.z + Math.sin(ta) * pr;
        const blocked = used.some((u) => x + 1 > u.x0 && x - 1 < u.x1 && z + 1 > u.z0 && z - 1 < u.z1) || trees.some((o) => o !== t && Math.hypot(o.x - x, o.z - z) < o.r + 1.2);
        if (!blocked) { pa = ta; break; }
      }
      const px = t.x + Math.cos(pa) * pr, pz = t.z + Math.sin(pa) * pr;
      k.cyl(px, pz, 0.14, 0, 0.45, dotMat, { collide: false, seg: 8 });
      const cap = new THREE.SphereGeometry(0.75, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
      cap.scale(1, 0.55, 1);
      cap.translate(px, 0.4, pz);
      k.add(cap, capMat);
      for (let i = 0; i < 5; i++) { const dg = new THREE.SphereGeometry(0.09, 6, 4); const a = i * 1.26; dg.translate(px + Math.cos(a) * 0.45, 0.62, pz + Math.sin(a) * 0.45); k.add(dg, dotMat); }
      const tag = `bouncy:pad:${houses.length - 1}`;
      this.collide({ kind: 'cyl', x: O.x + px, z: O.z + pz, r: 0.72, minY: O.y, maxY: O.y + 0.6, surface: 'fungus', tag });
      this.pads.set(tag, FOREST.clone().add(new THREE.Vector3(t.x + Math.cos(pa) * (DECK_R - 1.2), DECK_Y, t.z + Math.sin(pa) * (DECK_R - 1.2))));
      this.dens.push({ center: FOREST.clone().add(new THREE.Vector3(t.x + Math.cos(pa + Math.PI) * (DECK_R - 1), DECK_Y, t.z + Math.sin(pa + Math.PI) * (DECK_R - 1))), perch: true });
    }
    // Bridges: every treehouse to its nearest neighbours, then extra links until the whole
    // forest canopy is one network you can cross without touching the ground
    const linked = new Set<string>();
    const parent = houses.map((_, i) => i);
    const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
    const bridge = (i: number, j: number) => {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (linked.has(key)) return;
      linked.add(key);
      parent[root(i)] = root(j);
      const a = houses[i], d = Math.hypot(houses[j].x - a.x, houses[j].z - a.z);
      const b = houses[j], dx = (b.x - a.x) / d, dz = (b.z - a.z) / d;
      const sx = a.x + dx * (DECK_R - 0.3), sz = a.z + dz * (DECK_R - 0.3), ex = b.x - dx * (DECK_R - 0.3), ez = b.z - dz * (DECK_R - 0.3);
      const len = Math.hypot(ex - sx, ez - sz), yaw = Math.atan2(dx, dz);
      const span = new THREE.BoxGeometry(1.0, 0.08, len);
      span.rotateY(yaw);
      span.translate((sx + ex) / 2, DECK_Y - 0.05, (sz + ez) / 2);
      k.add(span, wood);
      for (const side of [-1, 1]) {
        const rx = Math.cos(yaw) * 0.5 * side, rz = -Math.sin(yaw) * 0.5 * side;
        const rail = new THREE.BoxGeometry(0.04, 0.04, len);
        rail.rotateY(yaw);
        rail.translate((sx + ex) / 2 + rx, DECK_Y + 0.55, (sz + ez) / 2 + rz);
        k.add(rail, rope);
        for (let s = 0; s <= len; s += 1.5) k.cyl(sx + dx * s + rx, sz + dz * s + rz, 0.03, DECK_Y - 0.05, DECK_Y + 0.55, rope, { collide: false, seg: 4 });
      }
      // Walkable: a chain of little boxes along the span
      for (let s = 0; s <= len; s += 0.45) {
        const x = O.x + sx + dx * s, z = O.z + sz + dz * s;
        this.collide({ kind: 'box', minX: x - 0.45, maxX: x + 0.45, minZ: z - 0.45, maxZ: z + 0.45, minY: O.y + DECK_Y - 0.1, maxY: O.y + DECK_Y, surface: 'wood' });
      }
    };
    const dist = (i: number, j: number) => Math.hypot(houses[i].x - houses[j].x, houses[i].z - houses[j].z);
    // A bridge is no use if another trunk stands in the way
    const clear = (i: number, j: number) => {
      const A = houses[i], B = houses[j], L = dist(i, j), dx = (B.x - A.x) / L, dz = (B.z - A.z) / L;
      return !trees.some((t) => {
        if ((t.x === A.x && t.z === A.z) || (t.x === B.x && t.z === B.z)) return false;
        const s = (t.x - A.x) * dx + (t.z - A.z) * dz;
        if (s < 0 || s > L) return false;
        return Math.abs((t.x - A.x) * dz - (t.z - A.z) * dx) < t.r + 0.8;
      });
    };
    houses.forEach((_, i) => {
      houses.map((_, j) => j).filter((j) => j !== i && dist(i, j) < 30 && clear(i, j)).sort((p, q) => dist(i, p) - dist(i, q)).slice(0, 3).forEach((j) => bridge(i, j));
    });
    for (let guard = 0; guard < houses.length; guard++) {
      let best: [number, number, number] | null = null;
      for (let i = 0; i < houses.length; i++) for (let j = i + 1; j < houses.length; j++) {
        if (root(i) === root(j)) continue;
        const d = dist(i, j);
        if (d < 48 && (!best || d < best[2]) && clear(i, j)) best = [i, j, d];
      }
      if (!best) break;
      bridge(best[0], best[1]);
    }
    this.stats = { houses: houses.length, bridges: linked.size, groups: new Set(houses.map((_, i) => root(i))).size };

    // ---- Rocks, logs, ferns ----
    for (let n = 0, tries = 0; n < 40 && tries < 800; tries++) {
      const x = R(6, S - 6), z = R(14, S - 6), r = R(0.6, 1.8);
      if (!free(x - r, z - r, x + r, z + r, 1) || trees.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + r + 1)) continue;
      const g = new THREE.IcosahedronGeometry(r, 0);
      g.scale(1, R(0.5, 0.9), R(0.8, 1.2));
      g.rotateY(rng() * 6);
      g.translate(x, r * 0.3, z);
      k.add(g, stone);
      this.collide({ kind: 'cyl', x: O.x + x, z: O.z + z, r: r * 0.85, minY: O.y, maxY: O.y + r * 0.9, surface: 'stone' });
      n++;
    }
    for (let n = 0, tries = 0; n < 14 && tries < 600; tries++) {
      const alongX = rng() < 0.5, len = R(4, 9), r = R(0.35, 0.6), x = R(10, S - 10), z = R(16, S - 10);
      const x0 = alongX ? x - len / 2 : x - r, x1 = alongX ? x + len / 2 : x + r, z0 = alongX ? z - r : z - len / 2, z1 = alongX ? z + r : z + len / 2;
      if (!free(x0, z0, x1, z1, 1) || trees.some((t) => t.x + t.r > x0 - 1 && t.x - t.r < x1 + 1 && t.z + t.r > z0 - 1 && t.z - t.r < z1 + 1)) continue;
      const g = new THREE.CylinderGeometry(r, r * 1.1, len, 10);
      g.rotateZ(Math.PI / 2);
      if (!alongX) g.rotateY(Math.PI / 2);
      g.translate(x, r, z);
      k.add(g, bark);
      this.collide({ kind: 'box', minX: O.x + x0, maxX: O.x + x1, minZ: O.z + z0, maxZ: O.z + z1, minY: O.y, maxY: O.y + r * 2, surface: 'wood' });
      claim(x0, z0, x1, z1);
      n++;
    }
    const fernTex = canvasTex(128, (g, s) => {
      g.clearRect(0, 0, s, s);
      for (let f = 0; f < 5; f++) {
        g.save(); g.translate(s / 2, s); g.rotate((f - 2) * 0.35);
        g.strokeStyle = '#2f6a22'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -s * 0.85); g.stroke();
        for (let i = 1; i < 12; i++) { const y = -i * s * 0.07, w = (12 - i) * 2.6; g.fillStyle = i % 2 ? '#3f8a2c' : '#4f9a36'; g.beginPath(); g.ellipse(-w / 2, y, w / 2, 3, -0.3, 0, Math.PI * 2); g.ellipse(w / 2, y, w / 2, 3, 0.3, 0, Math.PI * 2); g.fill(); }
        g.restore();
      }
    });
    fernTex.wrapS = fernTex.wrapT = THREE.ClampToEdgeWrapping;
    const fernGeo = new THREE.PlaneGeometry(1.4, 1.1);
    fernGeo.translate(0, 0.55, 0);
    const ferns = new THREE.InstancedMesh(fernGeo, swayMaterial(fernTex, { emissive: 0x0e2a0a }), 1800);
    for (let i = 0; i < 1800; i++) {
      const x = R(2, S - 2), z = R(2, S - 2);
      dummy.position.set(O.x + x, O.y, O.z + z);
      dummy.rotation.set(0, rng() * Math.PI, 0);
      dummy.scale.setScalar(R(0.7, 1.5));
      dummy.updateMatrix();
      ferns.setMatrixAt(i, dummy.matrix);
      ferns.setColorAt(i, new THREE.Color().setHSL(R(0.24, 0.32), 0.5, R(0.45, 0.65)));
    }
    ferns.computeBoundingSphere();
    this.root.add(ferns);

    // ---- Spawn points & extra camps on open ground ----
    for (let tries = 0; this.spawns.length < 16 && tries < 2000; tries++) {
      const x = R(10, S - 10), z = R(16, S - 10);
      if (!free(x - 1, z - 1, x + 1, z + 1, 1) || trees.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + 2.5)) continue;
      if (this.spawns.some((s) => Math.hypot(s.x - O.x - x, s.z - O.z - z) < 28)) continue;
      this.spawns.push(FOREST.clone().add(new THREE.Vector3(x, 0, z)));
    }
    for (const s of this.spawns.slice(0, 6)) this.dens.push({ center: s.clone().add(new THREE.Vector3(4, 0, 4)), perch: false });

    // ---- Build ----
    for (const c of k.colliders) this.collide(c);
    const kb = k.build(this.root);
    blockers.build(this.root);
    // Walls and roofs block the camera (the mounds' merged mesh is the last one added)
    if (kb) world.extraBlockers.push(kb);
    const mounds = this.root.children[this.root.children.length - 1];
    if (mounds) world.extraBlockers.push(mounds);
  }

  private key(cx: number, cz: number): number {
    return cx * 100003 + cz;
  }

  private collide(c: Collider): void {
    const [x0, x1, z0, z1] = c.kind === 'box' ? [c.minX, c.maxX, c.minZ, c.maxZ] : [c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r];
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const k = this.key(cx, cz);
        let list = this.grid.get(k);
        if (!list) this.grid.set(k, (list = []));
        list.push(c);
      }
    }
  }

  /** Colliders around (x, z), each once. */
  collidersNear(x: number, z: number, out: Collider[]): void {
    if (!inForest(x)) return;
    const q = ++this.query;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const list = this.grid.get(this.key(cx + i, cz + j));
      if (!list) continue;
      for (const c of list) {
        const m = c as Collider & { _q?: number };
        if (m._q === q) continue;
        m._q = q;
        out.push(c);
      }
    }
  }

  /** Village campfires flicker, flags wave. */
  updateVillage(t: number): void {
    this.villageFx.fires.forEach((f, i) => { f.scale.set(1 + Math.sin(t * 13 + i) * 0.12, 1 + Math.sin(t * 9 + i * 2) * 0.25, 1 + Math.cos(t * 11 + i) * 0.12); });
    this.villageFx.flags.forEach((f, i) => { f.rotation.y = Math.sin(t * 1.3 + i) * 0.6; f.rotation.x = Math.sin(t * 3 + i) * 0.08; });
  }

  /** A random spawn point (PvP / respawn). */
  randomSpawn(): THREE.Vector3 {
    return this.spawns[Math.floor(Math.random() * this.spawns.length)].clone();
  }
}
