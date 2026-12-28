import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { audio } from '../audio/Audio';
import type { EnemyTarget } from '../combat/Combat';
import type { WeaponId } from '../combat/weapons';
import { cyl, moveBody, segmentHitsCollider, type Body, type Collider, type Cyl } from '../game/Physics';
import type { Rng } from '../util/noise';
import type { Explosions } from '../vfx/Explosions';
import type { DepthsLevel, DoorSlot, EntityKind } from '../world/Depths';
import type { World } from '../world/World';

/**
 * The monsters of 🚪 Explore the Backrooms: one per level, each with its own (very scary)
 * look and its own trick. They all hunt you through the level's maze of rooms.
 *
 * In multiplayer the host runs the monster and everyone else gets a puppet copy that just
 * copies where it is and what it's doing.
 */

// ===========================================================================
// Models
// ===========================================================================

interface Limb { a: THREE.Group; b: THREE.Group }
interface Rig {
  root: THREE.Group;
  /** Bobs, hunches and jitters. */
  body: THREE.Group;
  head: THREE.Group;
  jaw: THREE.Group | null;
  arms: Limb[];
  legs: Limb[];
  eyes: THREE.MeshBasicMaterial[];
  height: number;
  /** Per-monster extra animation. */
  extra?: (a: Anim) => void;
}
interface Anim { t: number; dt: number; speed: number; gait: number; state: EState; stateT: number; armUp: number; jaw: number; dread: number; lit: boolean }

const S = (color: number, rough = 0.6, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });
const glow = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) });

/** A limb segment hanging down from its joint. */
function seg(parent: THREE.Object3D, len: number, r0: number, r1: number, mat: THREE.Material, radial = 10): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, radial), mat);
  m.position.y = -len / 2;
  m.castShadow = true;
  parent.add(m);
  return m;
}

function ball(parent: THREE.Object3D, r: number, mat: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  m.castShadow = true;
  parent.add(m);
  return m;
}

function box(parent: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

/** Two-part limb from a joint: upper, then lower (from the elbow/knee group). */
function limb(parent: THREE.Object3D, x: number, y: number, z: number, l1: number, l2: number, r: number, mat: THREE.Material, joint?: THREE.Material): Limb {
  const a = new THREE.Group();
  a.position.set(x, y, z);
  seg(a, l1, r, r * 0.85, mat);
  const b = new THREE.Group();
  b.position.y = -l1;
  seg(b, l2, r * 0.85, r * 0.6, mat);
  if (joint) ball(b, r * 1.15, joint);
  a.add(b);
  parent.add(a);
  return { a, b };
}

/** Long fingers with claws, at the end of a forearm. */
function hand(parent: THREE.Object3D, y: number, n: number, len: number, mat: THREE.Material, claw: THREE.Material, spread = 0.035): void {
  ball(parent, 0.05, mat, 0, y, 0, 1, 0.7, 0.6);
  for (let i = 0; i < n; i++) {
    const f = i - (n - 1) / 2;
    const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.018, len, 5), mat);
    fin.position.set(f * spread, y - len / 2, 0.02);
    fin.rotation.set(0.25, 0, f * 0.09);
    parent.add(fin);
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.08, 5), claw);
    c.position.set(f * spread + f * 0.045 * len, y - len - 0.02, 0.02 + len * 0.12);
    c.rotation.x = Math.PI + 0.35;
    parent.add(c);
  }
}

/** A row of teeth along an arc (angles in radians around the y axis). */
function teeth(parent: THREE.Object3D, n: number, rx: number, rz: number, a0: number, a1: number, y: number, size: number, mat: THREE.Material, down: boolean, curve = 0): void {
  const g = new THREE.ConeGeometry(size * 0.3, size, 4);
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0.5 : i / (n - 1);
    const a = a0 + (a1 - a0) * u;
    const t = new THREE.Mesh(g, mat);
    const lift = curve * (2 * u - 1) ** 2;
    t.position.set(Math.sin(a) * rx, y + lift * (down ? 1 : -1) + lift, Math.cos(a) * rz);
    t.rotation.x = down ? Math.PI : 0;
    t.scale.y = 0.7 + ((i * 37) % 10) / 15;
    parent.add(t);
  }
}

function eye(parent: THREE.Object3D, x: number, y: number, z: number, r: number, c: [number, number, number], out: THREE.MeshBasicMaterial[]): THREE.Mesh {
  const m = glow(...c);
  m.transparent = true;
  out.push(m);
  const e = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), m);
  e.position.set(x, y, z);
  parent.add(e);
  return e;
}

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Blotchy, veiny skin. */
function skinTex(base: string, blotch: string, vein: string, seed: number, rep = 2): THREE.CanvasTexture {
  let x = seed;
  const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
  const t = canvas(256, 256, (g) => {
    g.fillStyle = base; g.fillRect(0, 0, 256, 256);
    const img = g.getImageData(0, 0, 256, 256);
    for (let i = 0; i < img.data.length; i += 4) { const n = (rnd() - 0.5) * 22; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
    g.putImageData(img, 0, 0);
    for (let k = 0; k < 26; k++) {
      const cx = rnd() * 256, cy = rnd() * 256, r = 6 + rnd() * 28;
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      gr.addColorStop(0, blotch); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    g.strokeStyle = vein; g.lineWidth = 1.2;
    for (let k = 0; k < 14; k++) {
      let px = rnd() * 256, py = rnd() * 256;
      g.beginPath(); g.moveTo(px, py);
      for (let q = 0; q < 8; q++) { px += (rnd() - 0.5) * 30; py += rnd() * 22; g.lineTo(px, py); }
      g.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep, rep);
  return t;
}

/** Put a flat shape onto the front of an ellipsoid head (so a grin wraps right round to the ears). */
function wrapOnHead(g: THREE.BufferGeometry, rx: number, ry: number, rz: number, cy: number, lift = 0.004): void {
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const k = 1 - (x / rx) ** 2 - ((y - cy) / ry) ** 2;
    pos.setZ(i, rz * Math.sqrt(Math.max(0.02, k)) + lift);
  }
  g.computeVertexNormals();
}

function newRig(height: number): Rig {
  const root = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group();
  root.add(body);
  body.add(head);
  return { root, body, head, jaw: null, arms: [], legs: [], eyes: [], height };
}

// ---- 1. The Grinning Man (the Backrooms) ----
function buildHollow(): Rig {
  const r = newRig(3.3);
  const skin = new THREE.MeshStandardMaterial({ map: skinTex('#cbbf98', 'rgba(120, 100, 60, 0.35)', 'rgba(90, 60, 70, 0.35)', 11), roughness: 0.55 });
  const claw = S(0x1a140e, 0.5);
  const toothM = glow(1.35, 1.3, 1.15), mouthM = new THREE.MeshBasicMaterial({ color: 0x0a0203 }), socket = new THREE.MeshBasicMaterial({ color: 0x050302 });
  const paper = S(0xc8b45a, 0.9, { side: THREE.DoubleSide });
  for (const s of [-1, 1]) {
    const l = limb(r.body, 0.15 * s, 1.62, 0, 0.84, 0.8, 0.075, skin, skin);
    box(l.b, 0.09, 0.05, 0.34, skin, 0, -0.82, 0.1);
    for (let t = 0; t < 4; t++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.07, 4), claw); c.rotation.x = Math.PI / 2; c.position.set((t - 1.5) * 0.022, -0.83, 0.28); l.b.add(c); }
    r.legs.push(l);
  }
  // A long, starved torso: ribs, a sunken belly and a knobbly spine
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.12, 1.25, 14), skin);
  torso.position.y = 2.22;
  torso.castShadow = true;
  r.body.add(torso);
  ball(r.body, 0.17, skin, 0, 1.6, 0, 1, 0.6, 0.8);
  for (let i = 0; i < 6; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.2 - i * 0.01, 0.017, 6, 18, Math.PI), skin);
    rib.position.set(0, 2.6 - i * 0.11, 0.02);
    rib.rotation.x = Math.PI / 2;
    r.body.add(rib);
  }
  for (let i = 0; i < 11; i++) ball(r.body, 0.034, skin, 0, 1.7 + i * 0.12, -0.15 - Math.sin(i * 0.35) * 0.03);
  for (const s of [-1, 1]) ball(r.body, 0.07, skin, 0.25 * s, 2.82, 0, 1.2, 0.7, 1);
  // Torn wallpaper stuck to it
  for (const [x, y, z, ry] of [[0.18, 2.3, 0.08, 0.6], [-0.15, 1.95, -0.12, 2.6], [0.05, 2.6, -0.17, 3.1]]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.32), paper);
    p.position.set(x, y, z); p.rotation.set(0.1, ry, 0.2);
    r.body.add(p);
  }
  for (const s of [-1, 1]) {
    const a = limb(r.body, 0.29 * s, 2.82, 0, 1.12, 1.08, 0.05, skin, skin);
    hand(a.b, -1.08, 5, 0.6, skin, claw, 0.04);
    a.a.rotation.z = 0.08 * s;
    r.arms.push(a);
  }
  // A long neck of knobbly vertebrae
  const neck = seg(r.body, 0.36, 0.05, 0.045, skin);
  neck.position.set(0, 3.02, 0.02);
  for (let i = 0; i < 3; i++) ball(r.body, 0.04, skin, 0, 2.9 + i * 0.1, -0.03);
  // The head: a long, smooth, hairless egg. Deep black sockets with pinprick eyes, and the GRIN:
  // a thin black crescent that runs right round to where its ears should be, packed with teeth
  r.head.position.set(0, 3.2, 0.05);
  const RX = 0.165, RY = 0.29, RZ = 0.18, CY = 0.05;
  ball(r.head, 0.2, skin, 0, CY, 0, RX / 0.2, RY / 0.2, RZ / 0.2);
  for (const s of [-1, 1]) {
    const sk = new THREE.Mesh(new THREE.CircleGeometry(0.034, 16), socket);
    sk.geometry.scale(1.1, 1.35, 1);
    sk.geometry.translate(0.07 * s, 0.14, 0);
    wrapOnHead(sk.geometry, RX, RY, RZ, CY, 0.002);
    r.head.add(sk);
    eye(r.head, 0.07 * s, 0.135, Math.sqrt(1 - (0.07 / RX) ** 2 - ((0.135 - CY) / RY) ** 2) * RZ - 0.004, 0.009, [3, 3, 2.8], r.eyes);
  }
  const W = 0.158, top = (x: number) => -0.02 + 0.09 * (x / W) ** 2, bot = (x: number) => -0.075 + 0.13 * (x / W) ** 4;
  const grin = new THREE.Shape();
  grin.moveTo(-W, top(-W));
  for (let i = -20; i <= 20; i++) { const x = (i / 20) * W; grin.lineTo(x, top(x)); }
  for (let i = 20; i >= -20; i--) { const x = (i / 20) * W; grin.lineTo(x, bot(x) + (Math.abs(x) > W * 0.97 ? 0.01 : 0)); }
  const gg = new THREE.ShapeGeometry(grin, 2);
  // (tessellate so it bends round the head smoothly)
  const fine = gg.toNonIndexed();
  wrapOnHead(fine, RX, RY, RZ, CY, 0.003);
  r.head.add(new THREE.Mesh(fine, mouthM));
  const tg = new THREE.ConeGeometry(0.009, 0.034, 4);
  const putTooth = (x: number, y: number, down: boolean, sz: number) => {
    const k = 1 - (x / RX) ** 2 - ((y - CY) / RY) ** 2;
    const z = RZ * Math.sqrt(Math.max(0.02, k)) + 0.001;
    const t = new THREE.Mesh(tg, toothM);
    t.position.set(x, y + (down ? -0.012 : 0.012) * sz, z);
    t.rotation.set(down ? Math.PI : 0, Math.atan2(x, z) * 0.9, 0);
    t.scale.setScalar(sz);
    r.head.add(t);
  };
  for (let i = 0; i < 26; i++) { const x = ((i + 0.5) / 26 * 2 - 1) * W * 0.96; putTooth(x, top(x), true, 0.9 + ((i * 7) % 5) * 0.12); }
  const jaw = new THREE.Group();
  r.head.add(jaw);
  for (let i = 0; i < 24; i++) { const x = ((i + 0.5) / 24 * 2 - 1) * W * 0.9; putTooth(x, bot(x), false, 0.85 + ((i * 5) % 4) * 0.12); }
  r.jaw = null;
  r.extra = (a) => {
    // Its head stretches taller the closer it gets, and ticks side to side
    r.head.scale.set(1, 1 + a.dread * 0.18, 1);
  };
  return r;
}

// ---- 2. The Drowned (the Poolrooms) ----
function buildDrowned(): Rig {
  const r = newRig(2.3);
  const skin = new THREE.MeshStandardMaterial({ map: skinTex('#8a9ca4', 'rgba(60, 80, 110, 0.4)', 'rgba(30, 40, 80, 0.55)', 23), roughness: 0.2, metalness: 0.05 }), vein = S(0x3a4a5a, 0.4), hair = S(0x050607, 0.15);
  const toothM = S(0xd8d4b8, 0.3), mouthM = S(0x1a0508, 0.5);
  for (const s of [-1, 1]) {
    const l = limb(r.body, 0.22 * s, 0.95, 0, 0.5, 0.48, 0.12, skin, skin);
    ball(l.b, 0.09, skin, 0, -0.5, 0.08, 1, 0.5, 1.6);
    r.legs.push(l);
  }
  // A bloated, waterlogged body, hunched right over
  const gut = ball(r.body, 0.48, skin, 0, 1.35, 0.05, 0.95, 1.1, 0.85);
  gut.rotation.x = 0.35;
  ball(r.body, 0.3, skin, 0, 1.85, 0.2, 1.2, 0.8, 1);
  for (let i = 0; i < 6; i++) {
    const v = new THREE.Mesh(new THREE.TorusGeometry(0.3 + i * 0.02, 0.008, 4, 10, 1.2), vein);
    v.position.set(0, 1.2 + i * 0.1, 0.2);
    v.rotation.set(0.4, i, 0.3);
    r.body.add(v);
  }
  for (const s of [-1, 1]) {
    const a = limb(r.body, 0.42 * s, 1.95, 0.25, 0.85, 0.85, 0.055, skin, skin);
    hand(a.b, -0.85, 4, 0.32, skin, toothM, 0.045);
    r.arms.push(a);
  }
  // Head hangs low and forward; long black hair drips down over the face
  r.head.position.set(0, 2.0, 0.48);
  ball(r.head, 0.25, skin, 0, 0, 0, 0.95, 1.05, 1);
  const mouth = new THREE.Group();
  mouth.position.set(0, -0.08, 0.2);
  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.09, 16), mouthM);
  mouth.add(hole);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const t = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.05, 4), toothM);
    t.position.set(Math.cos(a) * 0.08, Math.sin(a) * 0.08, 0.01);
    t.rotation.z = a + Math.PI / 2;
    mouth.add(t);
  }
  r.head.add(mouth);
  r.jaw = mouth;
  // One milky eye staring out between the strands
  ball(r.head, 0.045, S(0xe8eef0, 0.2), 0.08, 0.08, 0.2);
  eye(r.head, 0.085, 0.08, 0.24, 0.012, [2.6, 2.8, 3], r.eyes);
  const strands: THREE.Mesh[] = [];
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2;
    const front = Math.cos(a) > 0.2;
    const len = 0.7 + Math.random() * 0.6 + (front ? 0.3 : 0);
    const sx = Math.sin(a) * 0.22, sz = Math.cos(a) * 0.22;
    const gap = front && Math.abs(Math.sin(a)) < 0.45 && Math.sin(a) > 0.15; // a parting over the eye
    if (gap) continue;
    const pts = [new THREE.Vector3(sx * 0.6, 0.24, sz * 0.6), new THREE.Vector3(sx * 1.15, 0.05, sz * 1.15), new THREE.Vector3(sx * 1.1, -len * 0.5, sz * 1.1 + (front ? 0.05 : 0)), new THREE.Vector3(sx, -len, sz + (front ? 0.08 : 0))];
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.012 + Math.random() * 0.01, 4), hair);
    r.head.add(tube);
    strands.push(tube);
  }
  // Water dripping off it
  const drips: THREE.Mesh[] = [];
  const dripM = S(0x9ae0f0, 0.05, { transparent: true, opacity: 0.7 });
  for (let i = 0; i < 6; i++) { const d = ball(r.root, 0.018, dripM); drips.push(d); }
  r.extra = (a) => {
    strands.forEach((s, i) => (s.rotation.x = Math.sin(a.t * 2 + i) * 0.04 * (1 + a.speed * 0.3)));
    drips.forEach((d, i) => {
      const u = (a.t * 0.9 + i / 6) % 1;
      d.position.set(Math.sin(i * 2.3) * 0.4, 1.9 * (1 - u * u), 0.3 + Math.cos(i * 1.7) * 0.25);
    });
  };
  return r;
}

// ---- 3. The Party Host (the Party Room) ----
function buildParty(): Rig {
  const r = newRig(3.1);
  const stripes = canvas(64, 64, (g) => {
    for (let x = 0; x < 64; x += 16) { g.fillStyle = '#b8202a'; g.fillRect(x, 0, 8, 64); g.fillStyle = '#e8dcc8'; g.fillRect(x + 8, 0, 8, 64); }
    for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(40, 20, 10, 0.25)'; g.fillRect(Math.random() * 64, Math.random() * 64, 6, 6); }
  });
  stripes.wrapS = stripes.wrapT = THREE.RepeatWrapping;
  stripes.repeat.set(3, 2);
  const suit = new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.8 });
  const glove = S(0xf0ece4, 0.7), nail = S(0x0a0a0a, 0.3), neckM = S(0x8a8478, 0.5), shoe = S(0xa01818, 0.4);
  for (const s of [-1, 1]) {
    const l = limb(r.body, 0.14 * s, 1.55, 0, 0.82, 0.78, 0.07, suit);
    ball(l.b, 0.12, shoe, 0, -0.8, 0.12, 0.9, 0.55, 1.9);
    r.legs.push(l);
  }
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.17, 1.1, 14), suit);
  torso.position.y = 2.1;
  torso.castShadow = true;
  r.body.add(torso);
  ball(r.body, 0.18, suit, 0, 1.58, 0, 1.1, 0.6, 0.9);
  // Bow tie, buttons
  const gold = S(0xffd23a, 0.3, { metalness: 0.6 });
  for (const s of [-1, 1]) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.14, 6), gold); c.rotation.z = (Math.PI / 2) * s; c.position.set(0.07 * s, 2.62, 0.2); r.body.add(c); }
  for (let i = 0; i < 3; i++) ball(r.body, 0.025, gold, 0, 2.35 - i * 0.2, 0.22);
  // Too-long neck, stitched
  const neck = seg(r.body, 0.62, 0.05, 0.045, neckM);
  neck.position.set(0, 3.0, 0.02);
  for (let i = 0; i < 5; i++) box(r.body, 0.11, 0.008, 0.01, S(0x1a1a1a), 0, 2.72 + i * 0.1, 0.05);
  for (const s of [-1, 1]) {
    const a = limb(r.body, 0.3 * s, 2.6, 0, 0.95, 0.9, 0.055, suit);
    hand(a.b, -0.9, 4, 0.4, glove, nail, 0.04);
    ball(a.b, 0.08, glove, 0, -0.9, 0, 1.1, 0.8, 1);
    r.arms.push(a);
  }
  // A deflated red balloon on a string, held tight
  const bal = ball(r.arms[0].b, 0.18, S(0x9a1010, 0.3), -0.1, -0.2, 0.25, 0.8, 0.55, 0.8);
  const str = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -0.95, 0), new THREE.Vector3(-0.1, -0.32, 0.25)]), new THREE.LineBasicMaterial({ color: 0xdddddd }));
  r.arms[0].b.add(str);
  // The mask: cracked white porcelain with a painted rainbow grin; black stuff leaks from the eye holes
  const mask = canvas(512, 256, (g) => {
    g.fillStyle = '#efeae0'; g.fillRect(0, 0, 512, 256);
    const cx = 128;
    // Cheeks
    for (const s of [-1, 1]) { const gr = g.createRadialGradient(cx + s * 48, 150, 0, cx + s * 48, 150, 30); gr.addColorStop(0, 'rgba(255, 70, 120, 0.7)'); gr.addColorStop(1, 'rgba(255, 70, 120, 0)'); g.fillStyle = gr; g.fillRect(cx + s * 48 - 30, 120, 60, 60); }
    // Grin: rainbow bands
    const cols = ['#ff3a3a', '#ff9a2a', '#ffe02a', '#3ad24a', '#3a8aff', '#9a3aff'];
    cols.forEach((c, i) => { g.strokeStyle = c; g.lineWidth = 6; g.beginPath(); g.arc(cx, 112, 70 - i * 5, 0.25, Math.PI - 0.25); g.stroke(); });
    g.fillStyle = '#120808'; g.beginPath(); g.arc(cx, 116, 42, 0.3, Math.PI - 0.3); g.fill();
    g.fillStyle = '#f0ead8';
    for (let i = 0; i < 12; i++) { const a = 0.4 + (i / 11) * (Math.PI - 0.8); g.beginPath(); g.moveTo(cx + Math.cos(a) * 42, 116 + Math.sin(a) * 42); g.lineTo(cx + Math.cos(a) * 30, 116 + Math.sin(a) * 30); g.lineTo(cx + Math.cos(a + 0.12) * 42, 116 + Math.sin(a + 0.12) * 42); g.fill(); }
    // Eye holes, leaking
    for (const s of [-1, 1]) {
      g.fillStyle = '#050303'; g.beginPath(); g.ellipse(cx + s * 30, 92, 13, 17, s * 0.2, 0, Math.PI * 2); g.fill();
      for (let k = 0; k < 3; k++) { g.fillRect(cx + s * 30 - 6 + k * 5, 100, 3, 30 + k * 18); g.beginPath(); g.arc(cx + s * 30 - 4.5 + k * 5, 130 + k * 18, 3, 0, 7); g.fill(); }
    }
    // Cracks
    g.strokeStyle = '#3a3028'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(cx + 10, 40); g.lineTo(cx + 22, 70); g.lineTo(cx + 14, 82); g.lineTo(cx + 34, 110); g.stroke();
    g.beginPath(); g.moveTo(cx - 60, 60); g.lineTo(cx - 44, 74); g.lineTo(cx - 50, 96); g.stroke();
  });
  r.head.position.set(0, 3.38, 0.05);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.24, 28, 20), new THREE.MeshStandardMaterial({ map: mask, roughness: 0.25 }));
  face.scale.set(0.9, 1.15, 0.9);
  face.castShadow = true;
  r.head.add(face);
  for (const s of [-1, 1]) eye(r.head, 0.075 * s, 0.075, 0.18, 0.012, [3.5, 0.6, 0.4], r.eyes);
  // Party hat with a pom-pom
  const hatTex = canvas(64, 64, (g) => { for (let y = 0; y < 64; y += 12) { g.fillStyle = y % 24 ? '#3ac8ff' : '#ff4aa0'; g.fillRect(0, y, 64, 12); } });
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.42, 14), new THREE.MeshStandardMaterial({ map: hatTex, roughness: 0.7 }));
  hat.position.set(0.06, 0.4, -0.02);
  hat.rotation.z = -0.25;
  r.head.add(hat);
  ball(r.head, 0.05, S(0xffd23a, 0.8), 0.11, 0.61, -0.02);
  const jaw = new THREE.Group();
  r.head.add(jaw);
  r.extra = (a) => {
    // A twitchy little dance as it walks; the hat wobbles; the balloon bobs
    r.body.rotation.z = Math.sin(a.t * 7) * 0.06 * Math.min(1, a.speed);
    hat.rotation.z = -0.25 + Math.sin(a.t * 9) * 0.12;
    bal.position.y = -0.2 + Math.sin(a.t * 3) * 0.03;
    if (a.state === 'surprise') { r.arms.forEach((l, i) => { l.a.rotation.z = (i ? 1 : -1) * 2.4; l.a.rotation.x = -0.4; }); }
  };
  return r;
}

// ---- 4. The Hall Monitor (the School) ----
function buildMonitor(): Rig {
  const r = newRig(3.4);
  const skin = new THREE.MeshStandardMaterial({ map: skinTex('#c4b49a', 'rgba(110, 80, 70, 0.35)', 'rgba(80, 50, 70, 0.35)', 41), roughness: 0.55 }), shirt = S(0xd8d4c4, 0.8), vest = S(0x5a5a2a, 0.9), slacks = S(0x3a3a40, 0.8), shoe = S(0x1a1410, 0.4);
  const ruler = new THREE.MeshStandardMaterial({ map: canvas(16, 128, (g) => { g.fillStyle = '#d8b878'; g.fillRect(0, 0, 16, 128); g.fillStyle = '#3a2a10'; for (let y = 0; y < 128; y += 8) g.fillRect(0, y, y % 32 ? 5 : 10, 1); }), roughness: 0.6 });
  for (const s of [-1, 1]) {
    const l = limb(r.body, 0.14 * s, 1.62, 0, 0.84, 0.82, 0.07, slacks);
    box(l.b, 0.11, 0.07, 0.3, shoe, 0, -0.84, 0.08);
    r.legs.push(l);
  }
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 1.15, 12), vest);
  torso.position.y = 2.2;
  torso.castShadow = true;
  r.body.add(torso);
  box(r.body, 0.2, 0.5, 0.02, shirt, 0, 2.5, 0.2);
  // Whistle on a lanyard
  const lan = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.008, 4, 16, Math.PI), S(0xb02020));
  lan.rotation.set(Math.PI, 0, 0);
  lan.position.set(0, 2.72, 0.1);
  r.body.add(lan);
  box(r.body, 0.05, 0.03, 0.08, S(0xc0c0c0, 0.2, { metalness: 0.9 }), 0, 2.56, 0.24);
  for (const s of [-1, 1]) {
    const a = limb(r.body, 0.29 * s, 2.74, 0, 1.0, 0.95, 0.05, shirt);
    ball(a.b, 0.06, skin, 0, -0.95, 0);
    // Fingers like long wooden rulers
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.7, 0.008), ruler);
      f.position.set((i - 1.5) * 0.04, -1.32, 0.03);
      f.rotation.set(0.15, 0, (i - 1.5) * 0.07);
      a.b.add(f);
    }
    r.arms.push(a);
  }
  // The neck: far too long, bent right over, so the head hangs UPSIDE DOWN in front of its chest
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 2.75, 0), new THREE.Vector3(0, 3.2, 0.02), new THREE.Vector3(0, 3.45, 0.25), new THREE.Vector3(0, 3.3, 0.5), new THREE.Vector3(0, 2.95, 0.58)]);
  const neckM = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.045, 8), skin);
  neckM.castShadow = true;
  r.body.add(neckM);
  for (let i = 1; i < 8; i++) { const p = curve.getPoint(i / 8); ball(r.body, 0.05, skin, p.x, p.y, p.z); }
  const n3 = new THREE.Group();
  n3.position.set(0, 2.95, 0.58);
  r.body.add(n3);
  n3.add(r.head);
  r.head.position.set(0, -0.2, 0.02);
  r.head.rotation.set(0, 0, Math.PI);
  ball(r.head, 0.2, skin, 0, 0, 0, 0.85, 1.25, 0.9);
  // Comb-over
  for (let i = 0; i < 7; i++) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.006, 3, 10, 2.4), S(0x2a2a2a)); h.position.set(0, 0.12, 0); h.rotation.set(0.3, i * 0.15 - 0.4, 0); r.head.add(h); }
  // Round glasses with lenses that GLOW
  for (const s of [-1, 1]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.008, 6, 16), S(0x1a1a1a, 0.3, { metalness: 0.8 }));
    rim.position.set(0.075 * s, 0.07, 0.17);
    r.head.add(rim);
    const lensM = glow(3, 3, 2.7); lensM.transparent = true;
    r.eyes.push(lensM);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.05, 16), lensM);
    lens.position.set(0.075 * s, 0.07, 0.175);
    r.head.add(lens);
  }
  // A huge hollow mouth
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.12, 0.12);
  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.07, 16), S(0x050202, 1));
  hole.scale.set(1, 1.6, 1);
  hole.position.z = 0.05;
  jaw.add(hole);
  r.head.add(jaw);
  r.jaw = jaw;
  r.extra = (a) => {
    // During the bell it shakes its upside-down head like mad
    const mad = a.state === 'hunt' && a.speed > 6;
    r.head.rotation.y = mad ? Math.sin(a.t * 40) * 0.5 : Math.sin(a.t * 0.8) * 0.15;
    r.head.rotation.z = Math.PI + (mad ? Math.sin(a.t * 30) * 0.3 : Math.sin(a.t * 0.6) * 0.1);
    n3.rotation.x = mad ? Math.sin(a.t * 25) * 0.15 : 0;
  };
  return r;
}

// ---- 5. The Crawler (the Pipe Rooms) ----
function buildCrawler(): Rig {
  const r = newRig(1.3);
  const skin = new THREE.MeshStandardMaterial({ map: skinTex('#bcb0a2', 'rgba(120, 70, 70, 0.4)', 'rgba(90, 40, 60, 0.45)', 57), roughness: 0.45 }), dark = S(0x1a0c0c, 0.8), spike = S(0x3a2a24, 0.5);
  // A long, pale body slung low between six long, human arms
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.9, 6, 12), skin);
  torso.rotation.x = Math.PI / 2;
  torso.position.set(0, 0.75, -0.1);
  torso.castShadow = true;
  r.body.add(torso);
  for (let i = 0; i < 8; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.14, 5), spike); c.position.set(0, 0.97, -0.55 + i * 0.13); c.rotation.x = -0.4; r.body.add(c); }
  for (let i = 0; i < 6; i++) {
    const side = i % 2 ? 1 : -1, row = Math.floor(i / 2);
    // Each leg is a long human arm: the upper arm goes up and out, the elbow sits high above the
    // body, and the forearm reaches all the way down to the floor, where a hand grips it
    const a = new THREE.Group();
    a.position.set(0.17 * side, 0.82, 0.32 - row * 0.4);
    const up = seg(a, 0.95, 0.05, 0.042, skin);
    up.position.y = 0.475;
    ball(a, 0.06, skin);
    a.rotation.set(0, 0, -side * 0.7);
    const b = new THREE.Group();
    b.position.y = 0.95;
    seg(b, 1.7, 0.042, 0.025, skin);
    ball(b, 0.055, skin);
    hand(b, -1.7, 4, 0.18, skin, spike, 0.03);
    b.rotation.z = side * 1.15;
    a.add(b);
    r.body.add(a);
    r.legs.push({ a, b });
  }
  // A face at the front, tilted to look up at you: six little red eyes and a mouth that splits down the middle
  r.head.position.set(0, 0.85, 0.66);
  r.head.scale.setScalar(1.35);
  ball(r.head, 0.2, skin, 0, 0, 0, 0.9, 0.95, 1);
  // A human face… two wide, staring black eyes, and a cluster of little red ones above them
  for (const s of [-1, 1]) {
    ball(r.head, 0.026, S(0x020101, 0.2), 0.07 * s, 0.03, 0.175, 1.3, 0.8, 0.5);
    eye(r.head, 0.07 * s, 0.032, 0.187, 0.006, [4, 0.6, 0.4], r.eyes);
  }
  for (const [x, y] of [[-0.05, 0.12], [0.05, 0.12], [-0.1, 0.1], [0.1, 0.1], [0, 0.15], [-0.025, 0.17], [0.025, 0.17]]) eye(r.head, x, y, 0.17, 0.013, [4, 0.3, 0.2], r.eyes);
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.06, 0.15);
  for (const s of [-1, 1]) {
    const half = new THREE.Group();
    half.position.x = 0.0;
    box(half, 0.07, 0.14, 0.05, skin, 0.04 * s, -0.04, 0);
    teeth(half, 4, 0.0, 0.0, 0, 0, 0, 0.04, S(0xe8e0c8, 0.3), true);
    half.children.slice(1).forEach((t, k) => t.position.set(0.01 * s, -k * 0.035, 0.02));
    half.userData.s = s;
    jaw.add(half);
  }
  box(jaw, 0.02, 0.16, 0.02, dark, 0, -0.04, 0.01);
  r.head.add(jaw);
  r.jaw = jaw;
  r.extra = (a) => {
    // Tripod gait: three legs at a time
    r.legs.forEach((l, i) => {
      const side = i % 2 ? 1 : -1;
      const ph = a.gait * 1.4 + (i % 2 === Math.floor(i / 2) % 2 ? 0 : Math.PI);
      const lift = Math.max(0, Math.sin(ph)) * Math.min(1, a.speed * 0.3);
      l.a.rotation.x = Math.cos(ph) * 0.35 * Math.min(1, a.speed * 0.3);
      l.a.rotation.z = -side * (0.7 + lift * 0.25);
      l.b.rotation.z = side * (1.15 - lift * 0.35);
    });
    jaw.children.forEach((h) => { if (h.userData.s) h.rotation.z = (h.userData.s as number) * a.jaw * 0.6; });
    r.head.rotation.z = Math.sin(a.t * 11) * 0.1 * a.dread;
  };
  return r;
}

// ---- 6. Specimen Six (the Labs) ----
function buildSpecimen(): Rig {
  const r = newRig(2.8);
  // Lumpy flesh with sickly patches (vertex colours), pulsing veins
  const g = new THREE.IcosahedronGeometry(0.75, 4);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = Math.sin(v.x * 7) * Math.cos(v.y * 6) * 0.08 + Math.sin(v.z * 11 + v.y * 4) * 0.05 + Math.max(0, Math.sin(v.x * 3 + v.z * 2)) * 0.12;
    v.multiplyScalar(1 + n);
    pos.setXYZ(i, v.x, v.y * 1.15, v.z);
    const k = Math.max(0, Math.sin(v.x * 9 + v.y * 5)) ** 3;
    const gr = Math.max(0, Math.sin(v.y * 4 - v.z * 6)) ** 6;
    col[i * 3] = 0.62 - k * 0.3 - gr * 0.25; col[i * 3 + 1] = 0.3 - k * 0.2 + gr * 0.3; col[i * 3 + 2] = 0.3 - k * 0.15;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('normal');
  const sm = mergeVertices(g, 1e-4);
  sm.computeVertexNormals();
  const veins = canvas(256, 256, (c) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, 256, 256);
    c.strokeStyle = '#3aff6a'; c.lineWidth = 1.6;
    for (let k = 0; k < 22; k++) { let px = Math.random() * 256, py = Math.random() * 256; c.beginPath(); c.moveTo(px, py); for (let q = 0; q < 10; q++) { px += (Math.random() - 0.5) * 34; py += (Math.random() - 0.5) * 34; c.lineTo(px, py); } c.stroke(); }
  });
  veins.wrapS = veins.wrapT = THREE.RepeatWrapping;
  const flesh = new THREE.MeshStandardMaterial({ vertexColors: true, map: skinTex('#d8a8a0', 'rgba(120, 20, 30, 0.6)', 'rgba(60, 10, 40, 0.6)', 77), roughness: 0.3, emissive: 0xffffff, emissiveMap: veins, emissiveIntensity: 0.6 });
  const mass = new THREE.Mesh(sm, flesh);
  mass.position.y = 1.75;
  mass.castShadow = true;
  r.body.add(mass);
  const skin = new THREE.MeshStandardMaterial({ map: skinTex('#b07068', 'rgba(110, 20, 30, 0.5)', 'rgba(60, 10, 40, 0.5)', 81), roughness: 0.35 }), bone = S(0xe0d6c0, 0.5), metal = S(0x8a9090, 0.3, { metalness: 0.8 }), tube = S(0xc8e0d8, 0.2, { transparent: true, opacity: 0.7 });
  // Stumpy legs
  for (const s of [-1, 1]) {
    const l = limb(r.body, 0.3 * s, 1.15, 0, 0.55, 0.55, 0.16, skin, skin);
    ball(l.b, 0.15, skin, 0, -0.55, 0.08, 1.1, 0.5, 1.4);
    r.legs.push(l);
  }
  // One huge arm, and two thin ones
  const big = limb(r.body, -0.72, 2.05, 0.05, 0.75, 0.75, 0.15, skin, skin);
  ball(big.b, 0.24, skin, 0, -0.8, 0, 1, 1.2, 1);
  hand(big.b, -0.95, 3, 0.3, skin, bone, 0.08);
  r.arms.push(big);
  const thin = limb(r.body, 0.6, 2.2, 0.15, 0.7, 0.75, 0.045, skin, skin);
  hand(thin.b, -0.75, 5, 0.3, skin, bone);
  r.arms.push(thin);
  const thin2 = limb(r.body, 0.5, 1.7, 0.35, 0.55, 0.6, 0.04, skin, skin);
  hand(thin2.b, -0.6, 3, 0.25, skin, bone);
  thin2.a.rotation.set(-0.6, 0, 0.5);
  // Exposed ribs on one side
  for (let i = 0; i < 5; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.025, 5, 12, 1.4), bone);
    rib.position.set(0.15, 1.5 + i * 0.13, 0.1);
    rib.rotation.set(Math.PI / 2, 0, -0.3);
    r.body.add(rib);
  }
  // Eyes all over it, all looking at you
  const eyeBalls: THREE.Group[] = [];
  const white = S(0xf0ece0, 0.15);
  for (const [x, y, z, s] of [[0.25, 2.25, 0.55, 0.12], [-0.2, 2.35, 0.55, 0.09], [0.45, 1.95, 0.5, 0.07], [-0.4, 1.9, 0.6, 0.1], [0.05, 2.6, 0.4, 0.06], [-0.05, 1.6, 0.68, 0.08], [0.55, 2.4, 0.25, 0.06], [-0.55, 2.35, 0.35, 0.07]]) {
    const e = new THREE.Group();
    e.position.set(x, y, z);
    ball(e, s, white);
    eye(e, 0, 0, s * 0.9, s * 0.35, [0.3, 3.2, 0.8], r.eyes);
    r.body.add(e);
    eyeBalls.push(e);
  }
  // A vertical mouth down its front
  r.head.position.set(0, 1.85, 0.78);
  const jaw = new THREE.Group();
  for (const s of [-1, 1]) {
    const lip = new THREE.Group();
    ball(lip, 0.06, skin, 0.05 * s, 0, 0, 0.6, 6.5, 0.8);
    for (let i = 0; i < 11; i++) { const t = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.09, 4), bone); t.position.set(0.0, -0.36 + i * 0.072, 0.03); t.rotation.z = (Math.PI / 2) * s; lip.add(t); }
    lip.userData.s = s;
    jaw.add(lip);
  }
  const maw = ball(r.head, 0.08, new THREE.MeshBasicMaterial({ color: 0x1a0204 }), 0, 0, -0.02, 0.8, 5, 0.5);
  maw.castShadow = false;
  r.head.add(jaw);
  r.jaw = jaw;
  // A broken tank collar and IV tubes trailing from its back
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.05, 6, 20), metal);
  collar.position.y = 2.55;
  collar.rotation.x = Math.PI / 2 + 0.2;
  r.body.add(collar);
  for (let i = 0; i < 4; i++) {
    const pts = [new THREE.Vector3(-0.3 + i * 0.2, 2.2, -0.6), new THREE.Vector3(-0.4 + i * 0.25, 1.6, -1.0), new THREE.Vector3(-0.3 + i * 0.2, 0.4, -1.3), new THREE.Vector3(-0.2 + i * 0.2, 0.02, -1.8)];
    r.body.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.025, 5), tube));
  }
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.12), new THREE.MeshBasicMaterial({ map: canvas(64, 32, (c) => { c.fillStyle = '#e8e8d8'; c.fillRect(0, 0, 64, 32); c.fillStyle = '#a01010'; c.font = 'bold 22px monospace'; c.fillText('S-06', 6, 24); }), color: 0x9a9a9a }));
  tag.position.set(-0.5, 1.4, 0.55);
  tag.rotation.y = -0.4;
  r.body.add(tag);
  r.extra = (a) => {
    const breathe = 1 + Math.sin(a.t * 2.2) * 0.03;
    mass.scale.set(breathe, 1 / breathe, breathe);
    flesh.emissiveIntensity = 0.5 + Math.sin(a.t * 3) * 0.3;
    eyeBalls.forEach((e, i) => { e.rotation.y = Math.sin(a.t * 0.7 + i) * 0.3; e.scale.y = (Math.sin(a.t * 0.9 + i * 2.1) > 0.97 ? 0.15 : 1); });
    jaw.children.forEach((h) => { if (h.userData.s) h.position.x = (h.userData.s as number) * (0.02 + a.jaw * 0.14); });
    maw.scale.x = 0.8 + a.jaw * 2;
  };
  return r;
}

// ---- 7. The Long Walker (the Sunken Fields) ----
function buildTall(): Rig {
  const r = newRig(10);
  const skin = new THREE.MeshStandardMaterial({ map: skinTex('#4a4440', 'rgba(20, 15, 10, 0.5)', 'rgba(10, 5, 5, 0.5)', 91), roughness: 0.7 }), cloth = S(0x14110e, 1, { side: THREE.DoubleSide }), face = new THREE.MeshStandardMaterial({ map: skinTex('#b8b0a4', 'rgba(90, 70, 60, 0.4)', 'rgba(60, 40, 50, 0.4)', 93, 1), roughness: 0.6 });
  for (const s of [-1, 1]) {
    const l = limb(r.body, 0.22 * s, 6.6, 0, 3.4, 3.25, 0.13, skin, skin);
    box(l.b, 0.14, 0.08, 0.55, skin, 0, -3.25, 0.15);
    r.legs.push(l);
  }
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.24, 1.8, 10), skin);
  torso.position.y = 7.5;
  torso.castShadow = true;
  r.body.add(torso);
  // Tattered strips of cloth hanging off its shoulders, blowing in a wind you can't feel
  const strips: THREE.Mesh[] = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const len = 2 + Math.random() * 2.5;
    const sg = new THREE.PlaneGeometry(0.25, len, 1, 5);
    sg.translate(0, -len / 2, 0);
    const m = new THREE.Mesh(sg, cloth);
    m.position.set(Math.sin(a) * 0.36, 8.3, Math.cos(a) * 0.36);
    m.rotation.y = a;
    r.body.add(m);
    strips.push(m);
  }
  for (const s of [-1, 1]) {
    const a = limb(r.body, 0.42 * s, 8.25, 0, 3.4, 3.2, 0.09, skin, skin);
    hand(a.b, -3.2, 4, 0.9, skin, skin, 0.06);
    r.arms.push(a);
  }
  // A small head on a long neck: a drooping, sad, wrong face and one enormous eye that shines like a searchlight
  const neck = seg(r.body, 0.8, 0.08, 0.06, skin);
  neck.position.set(0, 9.0, 0.05);
  r.head.position.set(0, 9.45, 0.15);
  ball(r.head, 0.3, face, 0, 0, 0, 0.9, 1.5, 0.85);
  const droop = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.6, 10), face);
  droop.rotation.x = Math.PI;
  droop.position.set(0, -0.45, 0.06);
  r.head.add(droop);
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.3, 0.2);
  const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.06, 10), S(0x000000, 1));
  mouth.scale.set(1, 2, 1);
  jaw.add(mouth);
  r.head.add(jaw);
  r.jaw = jaw;
  eye(r.head, 0, 0.12, 0.24, 0.1, [6, 5.8, 5], r.eyes);
  const spot = new THREE.PointLight(0xfff0d0, 40, 26, 1.2);
  spot.position.set(0, -4, 7);
  const tgt = new THREE.Object3D();
  r.head.add(spot, tgt);
  const beam = new THREE.Mesh(new THREE.ConeGeometry(4, 22, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beam.geometry.translate(0, -11, 0);
  const beamHolder = new THREE.Group();
  beamHolder.position.set(0, 0.12, 0.25);
  beamHolder.rotation.x = -Math.atan2(10, 6);
  beamHolder.add(beam);
  r.head.add(beamHolder);
  r.head.userData.spot = spot;
  r.head.userData.tgt = tgt;
  r.head.userData.beam = beamHolder;
  r.extra = (a) => {
    strips.forEach((s, i) => { s.rotation.x = Math.sin(a.t * 1.3 + i) * 0.25 + 0.1; s.rotation.z = Math.sin(a.t * 0.9 + i * 2) * 0.15; });
    // The searchlight sweeps side to side
    const sweep = Math.sin(a.t * 0.6) * 0.5;
    r.head.rotation.y = sweep;
  };
  return r;
}

// ---- 8. The Doorman (the Room of Doors) ----
function buildDoorman(): Rig {
  const r = newRig(3.0);
  const skin = new THREE.MeshStandardMaterial({ map: skinTex('#bdb6ae', 'rgba(90, 80, 90, 0.4)', 'rgba(70, 50, 80, 0.4)', 63), roughness: 0.5 }), coat = S(0x5a1414, 0.7), brass = S(0xc8a040, 0.25, { metalness: 0.9 }), dark = S(0x050505, 1), trousers = S(0x1a1a1e, 0.8);
  for (const s of [-1, 1]) {
    const l = limb(r.body, 0.12 * s, 1.5, 0, 0.78, 0.76, 0.06, trousers);
    box(l.b, 0.09, 0.05, 0.28, dark, 0, -0.76, 0.08);
    r.legs.push(l);
  }
  // Squashed flat, like it squeezed through the gap under a door
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.2, 0.14), coat);
  torso.position.y = 2.1;
  torso.castShadow = true;
  r.body.add(torso);
  for (let i = 0; i < 4; i++) ball(r.body, 0.025, brass, 0.1, 2.5 - i * 0.22, 0.08);
  // A ring of keys on its belt
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.01, 5, 12), brass);
  ring.position.set(-0.18, 1.5, 0.08);
  r.body.add(ring);
  for (let i = 0; i < 5; i++) { const k = box(r.body, 0.02, 0.13, 0.005, brass, -0.18 + (i - 2) * 0.025, 1.38, 0.09); k.rotation.z = (i - 2) * 0.2; }
  for (const s of [-1, 1]) {
    const a = limb(r.body, 0.28 * s, 2.65, 0, 1.0, 0.95, 0.045, coat);
    hand(a.b, -0.95, 4, 0.45, skin, brass, 0.03);
    // Knuckles like doorknobs
    ball(a.b, 0.06, brass, 0, -0.96, 0.04);
    r.arms.push(a);
  }
  // A long, flat head with three eyes in a column, and a brass mail slot for a mouth
  const neck = seg(r.body, 0.3, 0.04, 0.04, skin);
  neck.position.set(0, 2.95, 0);
  r.head.position.set(0, 3.35, 0.02);
  ball(r.head, 0.2, skin, 0, 0, 0, 0.7, 1.55, 0.36);
  for (const s of [-1, 1]) ball(r.head, 0.05, skin, 0.1 * s, 0.05, 0.02, 0.6, 2.2, 0.6);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.1, 14), coat);
  cap.position.set(0, 0.32, 0);
  cap.scale.z = 0.6;
  r.head.add(cap);
  ball(cap, 0.025, brass, 0, 0.02, 0.07);
  // Three eyes, one above the other, in sockets like keyholes
  for (let i = 0; i < 3; i++) {
    const kh = new THREE.Mesh(new THREE.CircleGeometry(0.035, 12), S(0x050505, 1));
    kh.position.set(0, 0.2 - i * 0.11, 0.073);
    r.head.add(kh);
    eye(r.head, 0, 0.2 - i * 0.11, 0.076, 0.016, [3.4, 2.6, 0.8], r.eyes);
  }
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.17, 0.068);
  box(jaw, 0.2, 0.025, 0.012, brass, 0, 0.04, 0);
  box(jaw, 0.2, 0.025, 0.012, brass, 0, -0.04, 0);
  const slot = box(jaw, 0.18, 0.05, 0.005, dark, 0, 0, -0.002);
  teeth(jaw, 8, 0, 0, 0, 0, 0.025, 0.03, S(0xe8e0d0, 0.3), true);
  jaw.children.slice(4).forEach((t, k) => t.position.set(-0.07 + k * 0.02, 0.02, 0.004));
  r.head.add(jaw);
  r.jaw = jaw;
  r.extra = (a) => {
    slot.scale.y = 1 + a.jaw * 3;
    r.head.rotation.z = Math.sin(a.t * 0.5) * 0.08 + (a.dread > 0.6 ? Math.sin(a.t * 20) * 0.05 : 0);
  };
  return r;
}

// ---- 9. The Runner (the Long Dark) ----
function buildRunner(): Rig {
  const r = newRig(1.4);
  const skin = S(0x0b0b0d, 0.3, { metalness: 0.15, emissive: 0x000000 }), toothM = glow(1.6, 1.6, 1.5), gum = S(0x200508, 0.4);
  // On all fours: a long, starved black body
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 1.3, 6, 12), skin);
  torso.rotation.x = Math.PI / 2 - 0.15;
  torso.position.set(0, 1.05, 0);
  torso.castShadow = true;
  r.body.add(torso);
  for (let i = 0; i < 10; i++) ball(r.body, 0.045, skin, 0, 1.25 + Math.sin(i / 3) * 0.04, -0.6 + i * 0.13);
  for (let i = 0; i < 6; i++) { const rib = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.015, 4, 12, Math.PI), skin); rib.position.set(0, 1.05, -0.1 + i * 0.1); rib.rotation.set(0, Math.PI / 2, Math.PI); r.body.add(rib); }
  // Front legs are long arms, back legs fold like a dog's
  for (const s of [-1, 1]) {
    const a = limb(r.body, 0.18 * s, 1.15, 0.6, 0.6, 0.62, 0.05, skin, skin);
    hand(a.b, -0.62, 4, 0.2, skin, toothM, 0.03);
    r.arms.push(a);
    const l = limb(r.body, 0.17 * s, 1.0, -0.65, 0.5, 0.55, 0.06, skin, skin);
    box(l.b, 0.08, 0.04, 0.24, skin, 0, -0.55, 0.06);
    r.legs.push(l);
  }
  // A long eyeless head with a mouth that opens far too wide, full of pale teeth (the only thing you'll see)
  r.head.position.set(0, 1.25, 0.95);
  ball(r.head, 0.2, skin, 0, 0.04, 0.1, 0.8, 0.7, 1.7);
  teeth(r.head, 16, 0.12, 0.3, -1.3, 1.3, -0.07, 0.07, toothM, true);
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.06, -0.05);
  const lower = ball(jaw, 0.16, skin, 0, -0.04, 0.2, 0.75, 0.4, 1.6);
  lower.castShadow = false;
  teeth(jaw, 14, 0.11, 0.28, -1.2, 1.2, 0.0, 0.06, toothM, false);
  jaw.children.slice(1).forEach((t) => (t.position.z += 0.15));
  ball(jaw, 0.1, gum, 0, 0.0, 0.18, 0.9, 0.4, 1.5);
  r.head.add(jaw);
  r.jaw = jaw;
  r.head.children.slice(1).forEach((t) => (t.position.z += 0.15));
  r.extra = (a) => {
    // Gallop: front and back pairs out of step
    const sp = Math.min(1, a.speed * 0.15);
    r.arms.forEach((l, i) => { l.a.rotation.x = Math.sin(a.gait * 1.4 + i * 0.4) * 0.8 * sp - 0.2; l.b.rotation.x = -0.3 - Math.max(0, Math.sin(a.gait * 1.4 + i * 0.4)) * 0.6 * sp; });
    r.legs.forEach((l, i) => { l.a.rotation.x = Math.sin(a.gait * 1.4 + Math.PI + i * 0.4) * 0.8 * sp + 0.4; l.b.rotation.x = -0.9 - Math.max(0, Math.sin(a.gait * 1.4 + Math.PI)) * 0.4 * sp; });
    r.body.rotation.x = Math.sin(a.gait * 2.8) * 0.06 * sp;
    // Burning in the light: it smokes and glows
    (skin.emissive as THREE.Color).setRGB(a.lit ? 0.5 + Math.random() * 0.4 : 0, a.lit ? 0.08 : 0, 0);
  };
  return r;
}

// ---- 10. The Mannequin ----
function buildMannequin(cracked: boolean, plastic?: THREE.Material): Rig {
  const r = newRig(1.95);
  const skin = plastic ?? S(0xd8c0a0, 0.45);
  const joint = skin;
  for (const s of [-1, 1]) {
    const l = limb(r.body, 0.1 * s, 0.98, 0, 0.48, 0.46, 0.06, skin, joint);
    ball(l.a, 0.065, joint);
    box(l.b, 0.08, 0.05, 0.22, skin, 0, -0.47, 0.05);
    r.legs.push(l);
  }
  const hips = ball(r.body, 0.15, skin, 0, 1.02, 0, 1.15, 0.65, 0.8);
  hips.castShadow = true;
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.12, 0.55, 12), skin);
  torso.position.y = 1.32;
  torso.castShadow = true;
  r.body.add(torso);
  ball(r.body, 0.17, skin, 0, 1.55, 0, 1.1, 0.6, 0.75);
  ball(r.body, 0.04, joint, 0, 1.68, 0);
  for (const s of [-1, 1]) {
    const a = limb(r.body, 0.21 * s, 1.6, 0, 0.33, 0.33, 0.04, skin, joint);
    ball(a.a, 0.05, joint);
    // Stiff, flat hands
    const h = box(a.b, 0.06, 0.16, 0.025, skin, 0, -0.42, 0);
    h.rotation.z = 0.1 * s;
    if (cracked) for (let f = 0; f < 4; f++) { const fin = box(a.b, 0.012, 0.22, 0.012, skin, -0.022 + f * 0.015, -0.6, 0); fin.rotation.x = 0.1; }
    r.arms.push(a);
  }
  r.head.position.set(0, 1.86, 0);
  seg(r.body, 0.12, 0.035, 0.035, skin).position.set(0, 1.74, 0);
  ball(r.head, 0.11, skin, 0, 0, 0, 0.82, 1.12, 0.9);
  if (cracked) {
    // Up close: the face is cracked open, and something is looking out of the crack
    const crack = new THREE.Mesh(new THREE.CircleGeometry(0.05, 7), S(0x050202, 1));
    crack.position.set(0.02, 0.02, 0.1);
    crack.scale.set(0.8, 1.4, 1);
    crack.rotation.z = 0.4;
    r.head.add(crack);
    eye(r.head, 0.025, 0.035, 0.103, 0.012, [4, 0.2, 0.15], r.eyes);
    const lines = new THREE.MeshBasicMaterial({ color: 0x1a1008 });
    for (let i = 0; i < 4; i++) { const l = box(r.head, 0.004, 0.07, 0.004, lines, 0.02 + Math.cos(i * 1.6) * 0.06, 0.02 + Math.sin(i * 1.6) * 0.06, 0.098); l.rotation.z = i * 1.6; }
    const jaw = new THREE.Group();
    jaw.position.set(0, -0.06, 0.08);
    teeth(jaw, 7, 0.035, 0.02, -1, 1, 0, 0.02, S(0xe8e0d0, 0.3), true);
    r.head.add(jaw);
    r.jaw = jaw;
  }
  return r;
}

/** Strike a random stiff pose (mannequins). */
function pose(r: Rig, rng: () => number): void {
  r.arms.forEach((a, i) => { a.a.rotation.set((rng() - 0.6) * 2.2, 0, (i ? 1 : -1) * (0.1 + rng() * 0.9)); a.b.rotation.x = -rng() * 1.6; });
  r.legs.forEach((l) => { l.a.rotation.x = (rng() - 0.5) * 0.4; l.b.rotation.x = rng() * 0.2; });
  r.head.rotation.set((rng() - 0.5) * 0.5, (rng() - 0.5) * 1.4, (rng() - 0.5) * 0.6);
  r.body.rotation.y = (rng() - 0.5) * 0.4;
}

/** A static mannequin, posed and merged into one geometry (the Mannequin Room has dozens). */
export function mannequinGeometry(rng: Rng): THREE.BufferGeometry {
  const r = buildMannequin(false);
  pose(r, rng);
  r.root.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  r.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    parts.push(g.index ? g.toNonIndexed() : g);
  });
  return mergeGeometries(parts, false) ?? new THREE.BufferGeometry();
}

// ---- 11. The Neighbor (the Sinking Suburb) ----
function buildNeighbor(): Rig {
  const r = newRig(2.95);
  const skin = new THREE.MeshStandardMaterial({ map: skinTex('#d4cec4', 'rgba(120, 110, 130, 0.35)', 'rgba(90, 70, 110, 0.45)', 111), roughness: 0.5 });
  const robe = new THREE.MeshStandardMaterial({ map: skinTex('#5a2a30', 'rgba(20, 10, 10, 0.5)', 'rgba(30, 20, 10, 0.3)', 113, 1), roughness: 0.95, side: THREE.DoubleSide });
  const nail = S(0x2a2420, 0.5), black = new THREE.MeshBasicMaterial({ color: 0x020202 }), hair = S(0x15120f, 0.8);
  // Long, bare, bony legs
  for (const s of [-1, 1]) {
    const l = limb(r.body, 0.12 * s, 1.5, 0, 0.78, 0.74, 0.055, skin, skin);
    box(l.b, 0.08, 0.04, 0.3, skin, 0, -0.75, 0.09);
    for (let t = 0; t < 5; t++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.01, 0.05, 4), nail); c.rotation.x = Math.PI / 2; c.position.set((t - 2) * 0.017, -0.76, 0.25); l.b.add(c); }
    r.legs.push(l);
  }
  // A thin chest under a filthy, open bathrobe
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.12, 1.1, 12), skin);
  torso.position.y = 2.05;
  torso.castShadow = true;
  r.body.add(torso);
  for (let i = 0; i < 5; i++) { const rib = new THREE.Mesh(new THREE.TorusGeometry(0.17 - i * 0.01, 0.014, 5, 16, Math.PI), skin); rib.position.set(0, 2.35 - i * 0.1, 0.02); rib.rotation.x = Math.PI / 2; r.body.add(rib); }
  const robeG = new THREE.CylinderGeometry(0.24, 0.36, 1.45, 16, 4, true, 0.55, Math.PI * 2 - 1.1);
  const rb = new THREE.Mesh(robeG, robe);
  rb.position.y = 1.85;
  rb.castShadow = true;
  r.body.add(rb);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 5, 16), robe);
  belt.position.y = 1.75;
  belt.rotation.x = Math.PI / 2;
  r.body.add(belt);
  const tail = box(r.body, 0.04, 0.5, 0.01, robe, 0.12, 1.5, 0.2);
  tail.rotation.z = 0.15;
  for (const s of [-1, 1]) ball(r.body, 0.08, robe, 0.24 * s, 2.55, 0, 1.3, 0.8, 1.1);
  // Arms far too long: its fingertips hang down past its knees
  for (const s of [-1, 1]) {
    const a = limb(r.body, 0.3 * s, 2.55, 0, 1.0, 0.98, 0.045, skin, skin);
    hand(a.b, -0.98, 5, 0.42, skin, nail, 0.03);
    // A loose robe sleeve
    const sl = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 0.7, 10, 1, true), robe);
    sl.position.y = -0.35;
    a.a.add(sl);
    r.arms.push(a);
  }
  // The neck is BROKEN: the head hangs off to one side (it pivots at the base of the neck),
  // and sometimes it snaps straight up
  r.head.position.set(0, 2.68, 0.02);
  const face = new THREE.Group();
  face.position.y = 0.3;
  r.head.add(face);
  const nk = seg(r.head, 0.2, 0.045, 0.05, skin);
  nk.position.y = 0.1;
  for (let i = 0; i < 2; i++) ball(r.head, 0.04, skin, 0, 0.06 + i * 0.08, -0.03);
  const RX = 0.14, RY = 0.2, RZ = 0.15, CY = 0;
  ball(face, 0.2, skin, 0, CY, 0, RX / 0.2, RY / 0.2, RZ / 0.2);
  // Huge black eyes, like holes, with a tiny white pinprick deep inside each
  for (const s of [-1, 1]) {
    const sk = new THREE.Mesh(new THREE.CircleGeometry(0.045, 18), black);
    sk.geometry.scale(1, 1.4, 1);
    sk.geometry.translate(0.055 * s, 0.04, 0);
    wrapOnHead(sk.geometry, RX, RY, RZ, CY, 0.002);
    face.add(sk);
    eye(face, 0.055 * s, 0.03, Math.sqrt(1 - (0.055 / RX) ** 2 - (0.03 / RY) ** 2) * RZ - 0.006, 0.006, [4, 4, 4], r.eyes);
  }
  // A small round mouth, open in an endless silent scream
  const jaw = new THREE.Group();
  const m = new THREE.Mesh(new THREE.CircleGeometry(0.028, 16), black);
  m.geometry.scale(1, 1.6, 1);
  m.geometry.translate(0, -0.1, 0);
  wrapOnHead(m.geometry, RX, RY, RZ, CY, 0.003);
  jaw.add(m);
  face.add(jaw);
  // Thin, greasy strands of hair
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const len = 0.25 + Math.random() * 0.35;
    const h = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.007, len, 4), hair);
    h.position.set(Math.sin(a) * 0.11, 0.12 - len / 2 + 0.05, Math.cos(a) * 0.11 - 0.03);
    h.rotation.set(Math.cos(a) * 0.2, 0, -Math.sin(a) * 0.2);
    if (Math.cos(a) > 0.6) continue;
    face.add(h);
  }
  let snap = 0;
  r.extra = (a) => {
    // Mouth stretches open when it attacks
    m.scale.set(1, 1 + a.jaw * 1.2, 1);
    // The head lolls on the broken neck… and SNAPS upright when it's close to you
    snap += ((a.dread > 0.6 || a.state === 'windup' || a.state === 'stare' ? 1 : 0) - snap) * Math.min(1, a.dt * (snap < 0.5 ? 14 : 2));
    r.head.rotation.z = (1 - snap) * (-1.65 + Math.sin(a.t * 0.7) * 0.12);
    r.head.rotation.x = (1 - snap) * 0.25;
    face.rotation.z = (1 - snap) * 0.5;
  };
  return r;
}

// ---- 12. The Scarecrow (the Corn Maze) ----
function burlapTex(face: boolean): THREE.CanvasTexture {
  let x = 7;
  const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
  return canvas(256, 256, (g) => {
    g.fillStyle = '#a08a5a'; g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 3) { g.fillStyle = `rgba(60, 45, 20, ${0.15 + rnd() * 0.2})`; g.fillRect(0, y, 256, 1); }
    for (let xx = 0; xx < 256; xx += 3) { g.fillStyle = `rgba(200, 180, 120, ${0.08 + rnd() * 0.12})`; g.fillRect(xx, 0, 1, 256); }
    for (let k = 0; k < 18; k++) {
      const cx = rnd() * 256, cy = rnd() * 256, rr = 8 + rnd() * 30;
      const gr = g.createRadialGradient(cx, cy, 0, cx, cy, rr);
      gr.addColorStop(0, 'rgba(40, 25, 10, 0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
    }
    if (!face) return;
    // A stitched-shut grin, much too wide
    g.strokeStyle = '#140c06'; g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(40, 150); g.quadraticCurveTo(128, 215, 216, 150); g.stroke();
    g.lineWidth = 3;
    for (let i = 0; i <= 12; i++) {
      const u = i / 12, px = 40 + u * 176, py = 150 + Math.sin(u * Math.PI) * 32;
      g.beginPath(); g.moveTo(px - 4, py - 14); g.lineTo(px + 4, py + 14); g.stroke();
    }
  });
}

function buildScarecrow(): Rig {
  const r = newRig(2.75);
  const pole = S(0x3a2a1a, 0.9), sack = new THREE.MeshStandardMaterial({ map: burlapTex(false), roughness: 1 }), face = new THREE.MeshStandardMaterial({ map: burlapTex(true), roughness: 1 });
  const coat = new THREE.MeshStandardMaterial({ map: skinTex('#3a3a2a', 'rgba(20, 15, 5, 0.5)', 'rgba(60, 40, 20, 0.35)', 121, 1), roughness: 1 }), straw = S(0xc8a848, 1), rope = S(0x6a5030, 1), hat = S(0x2a2218, 1, { side: THREE.DoubleSide });
  const rust = S(0x6a3a1a, 0.6, { metalness: 0.6 }), black = new THREE.MeshBasicMaterial({ color: 0x050302 });
  // It stands on its pole, and HOPS. Its stuffed legs just dangle.
  const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.4, 7), pole);
  p.position.y = 1.2;
  p.castShadow = true;
  r.body.add(p);
  for (const s of [-1, 1]) {
    const l = limb(r.body, 0.13 * s, 1.35, 0.05, 0.5, 0.5, 0.08, coat);
    for (let i = 0; i < 6; i++) { const st = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.22, 3), straw); st.position.set((Math.random() - 0.5) * 0.1, -0.55, (Math.random() - 0.5) * 0.1); st.rotation.set(Math.PI + (Math.random() - 0.5) * 0.8, 0, (Math.random() - 0.5) * 0.8); l.b.add(st); }
    r.legs.push(l);
  }
  // A ragged coat stuffed with straw (straw poking out everywhere)
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 1.0, 7, 2), coat);
  torso.position.y = 1.95;
  torso.castShadow = true;
  r.body.add(torso);
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2, y = 1.45 + Math.random() * 1.05;
    const st = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.18 + Math.random() * 0.15, 3), straw);
    st.position.set(Math.sin(a) * 0.29, y, Math.cos(a) * 0.29);
    st.rotation.set(Math.cos(a) * 1.3, 0, -Math.sin(a) * 1.3);
    r.body.add(st);
  }
  const rp = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.02, 5, 14), rope);
  rp.position.y = 1.55;
  rp.rotation.x = Math.PI / 2;
  r.body.add(rp);
  // The crossbar its arms are tied to
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.9, 6), pole);
  bar.rotation.z = Math.PI / 2;
  bar.position.y = 2.38;
  r.body.add(bar);
  for (const s of [-1, 1]) {
    const a = limb(r.body, 0.3 * s, 2.4, 0, 0.55, 0.5, 0.07, coat);
    if (s > 0) {
      // A rusty sickle for a hand
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.3, 6), pole);
      h.position.y = -0.62;
      a.b.add(h);
      const blade = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.018, 4, 18, Math.PI * 1.1), rust);
      blade.scale.z = 0.4;
      blade.position.set(0, -0.78, 0.18);
      blade.rotation.set(0, Math.PI / 2, 0.4);
      a.b.add(blade);
    } else {
      for (let i = 0; i < 7; i++) { const st = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.3, 3), straw); st.position.set((i - 3) * 0.02, -0.62, 0); st.rotation.set(Math.PI + (Math.random() - 0.5) * 0.5, 0, (i - 3) * 0.12); a.b.add(st); }
    }
    r.arms.push(a);
  }
  // A burlap sack for a head, tied at the neck with rope
  r.head.position.set(0, 2.82, 0.02);
  const RX = 0.22, RY = 0.27, RZ = 0.21, CY = 0;
  ball(r.head, 0.2, sack, 0, CY, 0, RX / 0.2, RY / 0.2, RZ / 0.2);
  const facePlane = new THREE.PlaneGeometry(0.36, 0.36, 16, 16);
  wrapOnHead(facePlane, RX, RY, RZ, CY, 0.004);
  r.head.add(new THREE.Mesh(facePlane, face));
  const knot = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 5, 14), rope);
  knot.position.y = -0.24;
  knot.rotation.x = Math.PI / 2;
  r.head.add(knot);
  for (let i = 0; i < 6; i++) ball(r.head, 0.05, sack, Math.cos(i) * 0.1, -0.3, Math.sin(i) * 0.1 - 0.02, 1, 1.6, 1);
  // Two ragged holes cut for eyes, with something orange and burning looking out
  for (const s of [-1, 1]) {
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.05, 3), black);
    hole.geometry.rotateZ(s * 0.3 + Math.PI);
    hole.geometry.translate(0.08 * s, 0.06, 0);
    wrapOnHead(hole.geometry, RX, RY, RZ, CY, 0.006);
    r.head.add(hole);
    eye(r.head, 0.08 * s, 0.05, Math.sqrt(1 - (0.08 / RX) ** 2 - (0.05 / RY) ** 2) * RZ - 0.01, 0.018, [4, 1.6, 0.2], r.eyes);
  }
  // A big, floppy, crooked hat
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.47, 0.02, 18), hat);
  brim.position.y = 0.2;
  brim.rotation.set(0.12, 0, -0.1);
  r.head.add(brim);
  const crown = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.55, 10), hat);
  crown.position.set(0.02, 0.45, -0.02);
  crown.rotation.set(-0.2, 0, -0.35);
  r.head.add(crown);
  // A crow sits on its shoulder
  const crow = new THREE.Group();
  const feather = S(0x07070a, 0.4);
  ball(crow, 0.07, feather, 0, 0, 0, 0.8, 0.8, 1.4);
  ball(crow, 0.045, feather, 0, 0.07, 0.08);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.07, 4), S(0x2a2a2a, 0.3));
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, 0.07, 0.14);
  crow.add(beak);
  eye(crow, 0.025, 0.085, 0.11, 0.008, [3, 0.2, 0.1], r.eyes);
  eye(crow, -0.025, 0.085, 0.11, 0.008, [3, 0.2, 0.1], r.eyes);
  crow.position.set(-0.5, 2.5, 0);
  r.body.add(crow);
  r.jaw = null;
  r.extra = (a) => {
    // Hop… hop… hop on its pole (it doesn't walk)
    const hop = Math.abs(Math.sin(a.gait * 0.7)) * Math.min(0.35, a.speed * 0.07);
    r.body.position.y += hop;
    r.body.rotation.z = Math.sin(a.gait * 0.7) * Math.min(0.12, a.speed * 0.02);
    // Arms stay stretched out along the bar (they swing down to slash)
    r.arms.forEach((l, i) => { const s = i === 0 ? -1 : 1; l.a.rotation.z = s * (1.45 - a.armUp * 1.1) + Math.sin(a.t * 2 + i) * 0.05; l.a.rotation.x = -a.armUp * 1.2; l.b.rotation.x = -a.armUp * 0.8; });
    // Dangling legs
    r.legs.forEach((l, i) => { l.a.rotation.x = Math.sin(a.t * 3 + i * 2) * 0.15 + hop * 0.8; l.a.rotation.z = (i ? 1 : -1) * 0.1; l.b.rotation.x = 0.2; });
    // The head lolls; it cocks to one side when it hears you
    r.head.rotation.z = -0.35 + Math.sin(a.t * 0.8) * 0.1 + (a.dread > 0.6 ? Math.sin(a.t * 17) * 0.06 : 0);
    crow.rotation.y = Math.sin(a.t * 1.7) * 0.8;
    crow.visible = a.state !== 'throw';
  };
  return r;
}

/** A still scarecrow on a post (the Corn Maze is full of them), baked down to a few meshes. */
export function scarecrowDecoy(): THREE.Group {
  const r = buildScarecrow();
  // (the real one's eyes burn a little brighter…)
  for (const m of r.eyes) m.color.multiplyScalar(0.45);
  return bake(r);
}

/** Merge a rig's meshes by material (lots of copies of one model, cheaply). */
function bake(r: Rig): THREE.Group {
  r.root.updateMatrixWorld(true);
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  r.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    let g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (g.index) g = g.toNonIndexed();
    const list = byMat.get(m.material) ?? [];
    list.push(g);
    byMat.set(m.material, list);
  });
  const out = new THREE.Group();
  for (const [mat, list] of byMat) {
    const g = mergeGeometries(list, false);
    if (!g) continue;
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = true;
    out.add(mesh);
  }
  return out;
}

// ---- 13. The Night Nurse (the Hospital) ----
function buildNurse(): Rig {
  const r = newRig(2.45);
  const skin = new THREE.MeshStandardMaterial({ map: skinTex('#b8b4a0', 'rgba(80, 90, 60, 0.4)', 'rgba(60, 40, 60, 0.45)', 131), roughness: 0.55 });
  const dress = new THREE.MeshStandardMaterial({ map: skinTex('#8a9a8a', 'rgba(60, 50, 30, 0.45)', 'rgba(70, 20, 20, 0.35)', 133, 1), roughness: 0.9, side: THREE.DoubleSide });
  const bandTex = canvas(128, 128, (g) => {
    g.fillStyle = '#d8d0b8'; g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 10) { g.fillStyle = 'rgba(90, 70, 40, 0.35)'; g.fillRect(0, y, 128, 2); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, y + 3, 128, 3); }
    for (let k = 0; k < 6; k++) { const x = Math.random() * 128, y = Math.random() * 128, rr = 6 + Math.random() * 14; const gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, 'rgba(110, 30, 20, 0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
  });
  bandTex.wrapS = bandTex.wrapT = THREE.RepeatWrapping;
  const band = new THREE.MeshStandardMaterial({ map: bandTex, roughness: 0.95 });
  const glass = new THREE.MeshStandardMaterial({ color: 0xcce8e8, roughness: 0.05, transparent: true, opacity: 0.35 }), fluid = glow(0.6, 2.4, 1.2), steel = S(0xb8b8b8, 0.25, { metalness: 0.9 }), shoe = S(0x1a1a1a, 0.5), black = new THREE.MeshBasicMaterial({ color: 0x030202 });
  // Thin legs in laddered stockings, bent backwards slightly wrong
  for (const s of [-1, 1]) {
    const l = limb(r.body, 0.1 * s, 1.2, 0, 0.62, 0.6, 0.05, skin, skin);
    box(l.b, 0.08, 0.06, 0.24, shoe, 0, -0.6, 0.06);
    r.legs.push(l);
  }
  // A stained old uniform, hanging off a body that's far too thin
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.38, 0.75, 14, 3, true), dress);
  skirt.position.y = 1.25;
  r.body.add(skirt);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.17, 0.75, 12), dress);
  torso.position.y = 1.95;
  torso.castShadow = true;
  r.body.add(torso);
  const apron = box(r.body, 0.3, 0.9, 0.01, S(0xc8c0a8, 0.9), 0, 1.45, 0.25);
  apron.rotation.x = -0.15;
  for (const s of [-1, 1]) ball(r.body, 0.08, dress, 0.22 * s, 2.28, 0, 1.2, 0.8, 1);
  // Left: long bony fingers holding a scalpel. Right: the whole forearm IS a giant syringe.
  {
    const a = limb(r.body, -0.27, 2.3, 0, 0.85, 0.8, 0.04, skin, skin);
    hand(a.b, -0.8, 5, 0.38, skin, steel, 0.028);
    const sc = box(a.b, 0.012, 0.18, 0.004, steel, 0.02, -1.25, 0.04);
    sc.rotation.x = 0.4;
    r.arms.push(a);
  }
  {
    const a = limb(r.body, 0.27, 2.3, 0, 0.85, 0.05, 0.04, skin, skin);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.75, 14), glass);
    barrel.position.y = -0.4;
    a.b.add(barrel);
    const juice = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.6, 12), fluid);
    juice.position.y = -0.45;
    a.b.add(juice);
    for (const y of [-0.05, -0.78]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.012, 5, 16), steel); ring.rotation.x = Math.PI / 2; ring.position.y = y; a.b.add(ring); }
    const needle = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.01, 0.55, 6), steel);
    needle.position.y = -1.05;
    a.b.add(needle);
    a.b.userData.juice = juice;
    r.arms.push(a);
  }
  // A crooked neck, and a head wound round and round in old, stained bandages
  const neck = seg(r.body, 0.3, 0.045, 0.04, skin);
  neck.position.set(0, 2.48, 0.03);
  r.head.position.set(0, 2.66, 0.08);
  const RX = 0.13, RY = 0.17, RZ = 0.15, CY = 0;
  ball(r.head, 0.2, band, 0, CY, 0, RX / 0.2, RY / 0.2, RZ / 0.2);
  for (let i = 0; i < 6; i++) {
    const w = new THREE.Mesh(new THREE.TorusGeometry(0.145 - Math.abs(i - 2.5) * 0.012, 0.018, 5, 18), band);
    w.position.y = -0.12 + i * 0.05;
    w.rotation.set(Math.PI / 2 + (Math.random() - 0.5) * 0.5, 0, (Math.random() - 0.5) * 0.4);
    r.head.add(w);
  }
  // Loose bandage ends hanging down
  for (const s of [-1, 1]) { const end = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.35), band); end.position.set(0.1 * s, -0.25, -0.08); end.rotation.set(0.1, 0, s * 0.2); (end.material as THREE.Material).side = THREE.DoubleSide; r.head.add(end); }
  // An old nurse's cap
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.12), S(0xd8d4c8, 0.8));
  cap.position.set(0, 0.18, -0.01);
  cap.rotation.x = -0.25;
  r.head.add(cap);
  // One gap in the bandages: one eye, wide open, never blinking
  const gap = new THREE.Mesh(new THREE.CircleGeometry(0.035, 14), black);
  gap.geometry.scale(1.6, 0.8, 1);
  gap.geometry.translate(0.04, 0.035, 0);
  wrapOnHead(gap.geometry, RX, RY, RZ, CY, 0.022);
  r.head.add(gap);
  eye(r.head, 0.045, 0.035, Math.sqrt(1 - (0.045 / RX) ** 2 - (0.035 / RY) ** 2) * RZ + 0.012, 0.016, [3.5, 3.4, 2.2], r.eyes);
  // A slit in the bandages where the mouth is, with teeth in it
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.07, RZ * 0.92 + 0.02);
  const slit = box(jaw, 0.12, 0.02, 0.01, black, 0, 0, 0);
  teeth(jaw, 9, 0.05, 0.005, -1.2, 1.2, 0.012, 0.022, S(0xd8cfa8, 0.3), true);
  r.head.add(jaw);
  r.jaw = jaw;
  let twitch = 0;
  r.extra = (a) => {
    slit.scale.y = 1 + a.jaw * 3;
    jaw.rotation.x = 0;
    // Violent little twitches of the head
    twitch -= a.dt;
    if (twitch <= 0) { twitch = 0.2 + Math.random() * 1.2; r.head.rotation.set((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 1.2); }
    const j = r.arms[1].b.userData.juice as THREE.Mesh;
    (j.material as THREE.MeshBasicMaterial).color.setRGB(0.6, 1.6 + Math.sin(a.t * 4) * 0.8, 1.2);
  };
  return r;
}

// ---- 14. The Big Doll (the Nursery) ----
function buildDoll(): Rig {
  const r = newRig(2.3);
  const china = new THREE.MeshStandardMaterial({ map: canvas(256, 256, (g) => {
    g.fillStyle = '#f2e6da'; g.fillRect(0, 0, 256, 256);
    // Cracks spidering across the porcelain
    g.strokeStyle = 'rgba(30, 15, 10, 0.85)'; g.lineWidth = 1.4;
    for (let k = 0; k < 9; k++) {
      let px = 40 + Math.random() * 170, py = 30 + Math.random() * 190;
      g.beginPath(); g.moveTo(px, py);
      for (let q = 0; q < 7; q++) { px += (Math.random() - 0.5) * 40; py += (Math.random() - 0.5) * 40; g.lineTo(px, py); }
      g.stroke();
    }
    for (let k = 0; k < 10; k++) { const x = Math.random() * 256, y = Math.random() * 256, rr = 10 + Math.random() * 30; const gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, 'rgba(90, 70, 50, 0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
  }), roughness: 0.25 });
  const dress = new THREE.MeshStandardMaterial({ map: skinTex('#c89aa8', 'rgba(70, 40, 40, 0.45)', 'rgba(255, 255, 255, 0.25)', 141, 2), roughness: 0.9, side: THREE.DoubleSide });
  const hairM = S(0xb89a5a, 0.7), black = new THREE.MeshBasicMaterial({ color: 0x020101 }), lace = S(0xe8e0d8, 0.9, { side: THREE.DoubleSide }), blush = new THREE.MeshBasicMaterial({ color: 0xe07a80, transparent: true, opacity: 0.55 });
  // A little body in a frilly dress… carried by four long, spindly porcelain arms, like a spider
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 0.5, 14), dress);
  torso.position.set(0, 1.05, -0.1);
  torso.rotation.x = 0.5;
  torso.castShadow = true;
  r.body.add(torso);
  const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.45, 18, 1, true), dress);
  skirt.position.set(0, 0.85, -0.25);
  skirt.rotation.x = 0.5;
  r.body.add(skirt);
  const frill = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.04, 5, 24), lace);
  frill.position.set(0, 0.66, -0.37);
  frill.rotation.x = Math.PI / 2 + 0.5;
  r.body.add(frill);
  for (const [x, z, s] of [[0.22, 0.25, 1], [-0.22, 0.25, -1], [0.22, -0.35, 1], [-0.22, -0.35, -1]] as const) {
    const l = limb(r.body, x, 1.1, z, 0.9, 1.5, 0.04, china, china);
    // tiny baby hands on the ends
    ball(l.b, 0.055, china, 0, -1.52, 0.02, 1, 0.6, 1.2);
    for (let f = 0; f < 4; f++) { const fin = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.04, 2, 5), china); fin.position.set((f - 1.5) * 0.022, -1.53, 0.07); fin.rotation.x = Math.PI / 2; l.b.add(fin); }
    l.a.rotation.z = s * 1.7;
    l.b.rotation.z = -s * 1.1;
    r.legs.push(l);
  }
  // Two little doll arms in front (reaching for you)
  for (const s of [-1, 1]) {
    const a = limb(r.body, 0.17 * s, 1.25, 0.1, 0.3, 0.28, 0.035, china, china);
    ball(a.b, 0.04, china, 0, -0.3, 0);
    r.arms.push(a);
  }
  // The HEAD: huge and round, cracked porcelain, rosy cheeks, ringlets of hair…
  r.head.position.set(0, 1.55, 0.3);
  const RX = 0.4, RY = 0.42, RZ = 0.38, CY = 0;
  ball(r.head, 0.2, china, 0, CY, 0, RX / 0.2, RY / 0.2, RZ / 0.2);
  for (let i = 0; i < 34; i++) {
    // (round the back and sides only, never over the face)
    const a = (i / 34) * Math.PI * 1.25 + Math.PI * 0.375, y = 0.05 + Math.random() * 0.3;
    const curl = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.02, 5, 10), hairM);
    curl.position.set(Math.sin(a) * 0.36, y, Math.cos(a) * 0.34);
    curl.rotation.set(Math.random() * 3, a, 0);
    r.head.add(curl);
    if (i % 2 === 0) { const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.02, 0.4, 6), hairM); ring.position.set(Math.sin(a) * 0.38, -0.2, Math.cos(a) * 0.36); r.head.add(ring); }
  }
  ball(r.head, 0.3, hairM, 0, 0.2, -0.1, 1.32, 0.78, 1.2);
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.035, 6, 12), S(0x8a2a3a, 0.6));
  bow.scale.set(1.6, 0.8, 0.5);
  bow.position.set(0.2, 0.38, 0.05);
  r.head.add(bow);
  for (const s of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.CircleGeometry(0.07, 14), blush);
    c.geometry.translate(0.21 * s, -0.12, 0);
    wrapOnHead(c.geometry, RX, RY, RZ, CY, 0.003);
    r.head.add(c);
  }
  // Left eye: a big glassy blue eye that never stops staring. Right eye: an empty black hole… with a red light deep inside.
  const iris = new THREE.MeshBasicMaterial({ map: canvas(64, 64, (g) => {
    g.fillStyle = '#f4f0ea'; g.fillRect(0, 0, 64, 64);
    const gr = g.createRadialGradient(32, 32, 2, 32, 32, 22); gr.addColorStop(0, '#000'); gr.addColorStop(0.3, '#000'); gr.addColorStop(0.35, '#3a7ab8'); gr.addColorStop(1, '#0a2a4a');
    g.fillStyle = gr; g.beginPath(); g.arc(32, 32, 22, 0, 7); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.8)'; g.beginPath(); g.arc(24, 24, 4, 0, 7); g.fill();
  }) });
  r.eyes.push(iris);
  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), iris);
  eyeL.rotation.y = -Math.PI / 2;
  eyeL.position.set(-0.14, 0.05, Math.sqrt(1 - (0.14 / RX) ** 2 - (0.05 / RY) ** 2) * RZ - 0.04);
  r.head.add(eyeL);
  for (let i = 0; i < 7; i++) { const lash = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.006, 0.07, 3), black); lash.position.set(-0.14 + (i - 3) * 0.025, 0.14, eyeL.position.z + 0.02); lash.rotation.set(0.6, 0, (i - 3) * 0.15); r.head.add(lash); }
  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.085, 7), black);
  hole.geometry.translate(0.14, 0.05, 0);
  wrapOnHead(hole.geometry, RX, RY, RZ, CY, 0.003);
  r.head.add(hole);
  eye(r.head, 0.14, 0.05, Math.sqrt(1 - (0.14 / RX) ** 2 - (0.05 / RY) ** 2) * RZ - 0.03, 0.014, [4, 0.3, 0.2], r.eyes);
  // A tiny rosebud mouth… that splits open wide into rows of little teeth
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.2, RZ * 0.9);
  const lips = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), S(0xa83040, 0.35));
  lips.scale.set(1.2, 0.6, 0.6);
  jaw.add(lips);
  const maw = new THREE.Mesh(new THREE.CircleGeometry(0.1, 16), black);
  maw.position.z = 0.02;
  jaw.add(maw);
  teeth(jaw, 12, 0.09, 0.02, -1.4, 1.4, 0.03, 0.03, S(0xf0e8d8, 0.3), true);
  teeth(jaw, 12, 0.09, 0.02, -1.4, 1.4, -0.03, 0.03, S(0xf0e8d8, 0.3), false);
  r.head.add(jaw);
  r.jaw = jaw;
  r.extra = (a) => {
    // Spider-walk on its four long arms
    const sp = Math.min(1, a.speed * 0.2);
    r.legs.forEach((l, i) => {
      const ph = a.gait * 1.6 + (i === 0 || i === 3 ? 0 : Math.PI);
      const s = i % 2 === 0 ? 1 : -1;
      l.a.rotation.z = s * (1.7 + Math.max(0, Math.sin(ph)) * 0.25 * sp);
      l.a.rotation.x = Math.cos(ph) * 0.45 * sp + (i < 2 ? -0.3 : 0.3);
      l.b.rotation.z = -s * 1.1;
      l.b.rotation.x = 0;
    });
    // The mouth splits open, the head cocks… and sometimes it spins all the way round
    const open = Math.min(1, a.jaw * 1.4);
    lips.visible = open < 0.3;
    maw.scale.set(0.2 + open * 0.9, 0.05 + open * 0.9, 1);
    jaw.children.slice(2).forEach((t) => (t.visible = open > 0.3));
    jaw.rotation.x = 0;
    r.head.rotation.z = Math.sin(a.t * 0.9) * 0.35;
    r.head.rotation.y = a.dread > 0.5 ? Math.sin(a.t * 0.5) * 0.4 : Math.sin(a.t * 0.4) * 0.15;
    r.head.rotation.x = 0;
  };
  return r;
}

// ---- 15. The Broadcast (the Static Rooms) ----
function buildStatic(): Rig {
  const r = newRig(2.6);
  const suit = new THREE.MeshStandardMaterial({ map: skinTex('#141416', 'rgba(50, 50, 60, 0.35)', 'rgba(0, 0, 0, 0.3)', 151, 2), roughness: 0.75 }), shirt = S(0xc8c4b8, 0.8), tie = S(0x5a1010, 0.6);
  const skin = new THREE.MeshStandardMaterial({ map: skinTex('#9a9890', 'rgba(60, 60, 70, 0.4)', 'rgba(40, 40, 60, 0.5)', 153), roughness: 0.5 }), wood = S(0x4a2e18, 0.55), plastic = S(0x1a1814, 0.5), cable = S(0x0a0a0a, 0.6), chrome = S(0xa8a8a8, 0.2, { metalness: 1 });
  for (const s of [-1, 1]) {
    const l = limb(r.body, 0.13 * s, 1.35, 0, 0.7, 0.68, 0.065, suit);
    box(l.b, 0.1, 0.07, 0.3, S(0x0a0a0a, 0.3), 0, -0.69, 0.07);
    r.legs.push(l);
  }
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.19, 0.95, 4, 1), suit);
  torso.rotation.y = Math.PI / 4;
  torso.position.y = 1.85;
  torso.scale.set(1, 1, 0.55);
  torso.castShadow = true;
  r.body.add(torso);
  box(r.body, 0.14, 0.6, 0.02, shirt, 0, 2.0, 0.11);
  box(r.body, 0.05, 0.45, 0.02, tie, 0, 1.95, 0.125);
  for (const s of [-1, 1]) {
    const a = limb(r.body, 0.32 * s, 2.25, 0, 0.9, 0.85, 0.05, suit);
    hand(a.b, -0.86, 5, 0.42, skin, plastic, 0.03);
    // Cables spill out of its sleeves and drag along the ground
    const pts = [new THREE.Vector3(0, -0.8, 0)];
    for (let i = 1; i < 6; i++) pts.push(new THREE.Vector3((Math.random() - 0.5) * 0.3, -0.8 - i * 0.28, -i * 0.12));
    const c = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.015, 5), cable);
    a.b.add(c);
    r.arms.push(a);
  }
  // Its head is an old TV set. The screen shows static… and sometimes a face in the static.
  const neck = seg(r.body, 0.18, 0.05, 0.05, skin);
  neck.position.set(0, 2.4, 0);
  r.head.position.set(0, 2.62, 0);
  box(r.head, 0.56, 0.44, 0.42, wood, 0, 0, -0.03);
  box(r.head, 0.5, 0.38, 0.02, plastic, -0.0, 0, 0.18);
  const scr = document.createElement('canvas');
  scr.width = 64; scr.height = 48;
  const sg = scr.getContext('2d')!;
  const screenTex = new THREE.CanvasTexture(scr);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  screenTex.magFilter = THREE.NearestFilter;
  const screenM = new THREE.MeshBasicMaterial({ map: screenTex, color: new THREE.Color(1.8, 1.8, 2) });
  r.eyes.push(screenM);
  const screen = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12, Math.PI / 2 - 0.5, 1, Math.PI / 2 - 0.37, 0.74), screenM);
  screen.position.set(-0.0, 0, -0.18);
  r.head.add(screen);
  for (const [x, y] of [[0.2, 0.1], [0.2, -0.05]] as const) { const k = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.03, 10), chrome); k.rotation.x = Math.PI / 2; k.position.set(x, y, 0.19); r.head.add(k); }
  for (const s of [-1, 1]) {
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.01, 0.7, 5), chrome);
    ant.geometry.translate(0, 0.35, 0);
    ant.position.set(0.05 * s, 0.22, -0.05);
    ant.rotation.z = -s * 0.5;
    r.head.add(ant);
    ball(ant, 0.02, chrome, 0, 0.7, 0);
  }
  const back = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 0.25, 4), plastic);
  back.rotation.x = Math.PI / 2;
  back.position.z = -0.35;
  r.head.add(back);
  // A cable from the back of the TV down its spine
  const spine = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 2.6, -0.45), new THREE.Vector3(0, 2.2, -0.25), new THREE.Vector3(0.05, 1.4, -0.3), new THREE.Vector3(-0.1, 0.4, -0.6), new THREE.Vector3(0, 0.02, -1.2)]), 24, 0.02, 5), cable);
  r.body.add(spine);
  let redraw = 0;
  const drawStatic = (face: number, t: number) => {
    const img = sg.createImageData(64, 48);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255 * (0.5 + 0.5 * Math.sin(t * 40 + (i >> 8)) ** 2);
      img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    sg.putImageData(img, 0, 0);
    if (face > 0.05) {
      // A pale face pressing out of the snow: black eyes, a black open mouth
      sg.globalAlpha = Math.min(1, face);
      const gr = sg.createRadialGradient(32, 24, 2, 32, 24, 22);
      gr.addColorStop(0, 'rgba(230, 230, 230, 0.9)'); gr.addColorStop(1, 'rgba(230, 230, 230, 0)');
      sg.fillStyle = gr; sg.fillRect(0, 0, 64, 48);
      sg.fillStyle = '#000';
      sg.beginPath(); sg.ellipse(24, 20, 4, 6, 0, 0, 7); sg.fill();
      sg.beginPath(); sg.ellipse(40, 20, 4, 6, 0, 0, 7); sg.fill();
      sg.beginPath(); sg.ellipse(32, 35, 4 + face * 3, 3 + face * 7, 0, 0, 7); sg.fill();
      sg.globalAlpha = 1;
    }
    // Rolling bar
    sg.fillStyle = 'rgba(0, 0, 0, 0.35)';
    sg.fillRect(0, ((t * 30) % 60) - 6, 64, 6);
    screenTex.needsUpdate = true;
  };
  drawStatic(0, 0);
  r.extra = (a) => {
    redraw -= a.dt;
    if (redraw <= 0) { redraw = 0.06; drawStatic(Math.max(a.jaw, a.dread > 0.55 ? (a.dread - 0.55) * 2.5 : 0), a.t); }
    // The head jerks like a bad signal
    if (Math.random() < a.dt * 4) r.head.rotation.set((Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.5);
  };
  return r;
}

// ---- 15. The Eyes (the Sinking Suburb: the final boss) ----
function buildEyes(): Rig {
  // Just two eyes. Huge, glossy and completely black, hanging in the air with a smudge of dark round them,
  // and a tiny cold pinprick of light deep in each one.
  const r = newRig(2.6);
  const black = new THREE.MeshStandardMaterial({ color: 0x010101, roughness: 0.04, metalness: 0.4 });
  const smudgeTex = canvas(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, 'rgba(0, 0, 0, 0.95)'); gr.addColorStop(0.45, 'rgba(0, 0, 0, 0.55)'); gr.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  });
  // (opacity just under 1 so it always stays see-through, even at full strength)
  const smudge = new THREE.MeshBasicMaterial({ map: smudgeTex, transparent: true, opacity: 0.99, depthWrite: false, side: THREE.DoubleSide });
  r.head.position.set(0, 2.2, 0);
  const balls: THREE.Group[] = [];
  const pupils: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    g.position.set(0.5 * s, 0, 0);
    g.rotation.z = -0.28 * s; // slanted, like it's frowning at you
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.34, 32, 20), black);
    e.scale.set(1.35, 0.78, 0.6);
    e.castShadow = true;
    g.add(e);
    const p = eye(g, 0, 0, 0.205, 0.022, [3.2, 3.0, 3.0], r.eyes);
    pupils.push(p);
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.1), smudge);
    halo.position.z = -0.12;
    g.add(halo);
    r.head.add(g);
    balls.push(g);
  }
  // Black smoke drifting down from it
  const wisps: THREE.Mesh[] = [];
  for (let i = 0; i < 10; i++) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), smudge);
    w.userData.ph = Math.random() * 6;
    r.body.add(w);
    wisps.push(w);
  }
  r.extra = (a) => {
    r.body.position.y = Math.sin(a.t * 1.1) * 0.15;
    // The eyes drift a little apart and together, and WIDEN when it attacks
    const wide = 1 + a.jaw * 0.6;
    balls.forEach((g, i) => {
      const s = i === 0 ? -1 : 1;
      g.position.x = s * (0.5 + Math.sin(a.t * 0.6) * 0.06);
      g.position.y = Math.sin(a.t * 0.9 + i) * 0.04;
      g.scale.set(1, wide + Math.sin(a.t * 2.3 + i) * 0.04, 1);
    });
    pupils.forEach((p) => p.scale.setScalar(1 + a.jaw * 1.5 + a.dread * 0.6));
    wisps.forEach((w) => {
      const ph = w.userData.ph as number, k = ((a.t * 0.25 + ph) % 1);
      w.position.set(Math.sin(ph * 3) * 0.7, 2.1 - k * 1.8, Math.cos(ph * 2) * 0.2 - 0.1);
      w.scale.setScalar(0.6 + k * 1.4);
      w.rotation.z = a.t * 0.5 + ph;
      w.lookAt(w.position.clone().add(new THREE.Vector3(0, 0, 1)));
    });
    r.head.rotation.set(0, 0, Math.sin(a.t * 0.4) * 0.08);
  };
  return r;
}

/** A pair of the black eyes, for the illusions (fake copies that hang round you). */
export function blackEyesModel(): { root: THREE.Group; animate(t: number): void; mats: THREE.Material[] } {
  const r = buildEyes();
  const mats: THREE.Material[] = [];
  r.root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m && !mats.includes(m)) { mats.push(m); m.transparent = true; m.userData.baseOpacity = m.opacity; } });
  return { root: r.root, mats, animate: (t) => r.extra?.({ t, dt: 0.016, speed: 0, gait: 0, state: 'hunt', stateT: 1, armUp: 0, jaw: 0, dread: 0, lit: false }) };
}

const BUILD: Record<EntityKind, () => Rig> = {
  hollow: buildHollow, drowned: buildDrowned, party: buildParty, monitor: buildMonitor, crawler: buildCrawler,
  specimen: buildSpecimen, tall: buildTall, doorman: buildDoorman, runner: buildRunner, mannequin: () => buildMannequin(false), // (exactly like the shop dummies all round it: you can't tell which one it is)
  eyes: buildEyes, neighbor: buildNeighbor, scarecrow: buildScarecrow, nurse: buildNurse, doll: buildDoll, static: buildStatic,
};

// ===========================================================================
// The monster
// ===========================================================================

const STATES = ['emerge', 'hunt', 'windup', 'swipe', 'recover', 'vanish', 'appear', 'sink', 'rise', 'doorIn', 'doorOut', 'stare', 'spit', 'stomp', 'frozen', 'surprise', 'drop', 'burn', 'dead',
  'lunge', 'cast', 'throw', 'slam', 'sweep', 'pounce'] as const;
export type EState = typeof STATES[number];

interface KindCfg {
  hp: number; speed: number; reach: number; dmg: number; knock: number; radius: number;
  windup: number; recover: number;
  /** Seconds out of sight before it blinks somewhere (0: never). */
  blink: number;
}
const CFG: Record<EntityKind, KindCfg> = {
  hollow: { hp: 7000, speed: 5.4, reach: 2.9, dmg: 70, knock: 10, radius: 0.5, windup: 0.4, recover: 0.45, blink: 2.4 },
  drowned: { hp: 8000, speed: 4.8, reach: 2.7, dmg: 65, knock: 9, radius: 0.6, windup: 0.42, recover: 0.45, blink: 0 },
  party: { hp: 8500, speed: 5.6, reach: 2.8, dmg: 70, knock: 11, radius: 0.5, windup: 0.36, recover: 0.45, blink: 0 },
  monitor: { hp: 9000, speed: 4.1, reach: 3.1, dmg: 75, knock: 11, radius: 0.5, windup: 0.4, recover: 0.45, blink: 0 },
  crawler: { hp: 6000, speed: 7.2, reach: 2.5, dmg: 55, knock: 8, radius: 0.7, windup: 0.28, recover: 0.4, blink: 2 },
  specimen: { hp: 13000, speed: 3.6, reach: 3.1, dmg: 90, knock: 13, radius: 0.85, windup: 0.55, recover: 0.6, blink: 0 },
  tall: { hp: 15000, speed: 4.6, reach: 5.2, dmg: 80, knock: 14, radius: 0.6, windup: 0.75, recover: 0.8, blink: 0 },
  doorman: { hp: 10500, speed: 5.0, reach: 2.9, dmg: 75, knock: 11, radius: 0.5, windup: 0.36, recover: 0.45, blink: 0 },
  runner: { hp: 9500, speed: 8.8, reach: 2.7, dmg: 65, knock: 10, radius: 0.6, windup: 0.24, recover: 0.45, blink: 0 },
  mannequin: { hp: 11500, speed: 9.0, reach: 2.0, dmg: 80, knock: 9, radius: 0.4, windup: 0, recover: 0.55, blink: 0 },
  neighbor: { hp: 12500, speed: 5.8, reach: 3.2, dmg: 80, knock: 12, radius: 0.5, windup: 0.36, recover: 0.45, blink: 2.2 },
  scarecrow: { hp: 13000, speed: 6.0, reach: 3.1, dmg: 80, knock: 12, radius: 0.5, windup: 0.34, recover: 0.45, blink: 3 },
  nurse: { hp: 14000, speed: 5.3, reach: 3.0, dmg: 85, knock: 11, radius: 0.5, windup: 0.3, recover: 0.45, blink: 3 },
  doll: { hp: 15000, speed: 6.8, reach: 2.9, dmg: 85, knock: 12, radius: 0.7, windup: 0.3, recover: 0.45, blink: 2.6 },
  eyes: { hp: 20000, speed: 5.4, reach: 3.2, dmg: 90, knock: 13, radius: 0.6, windup: 0.4, recover: 0.5, blink: 1.2 },
  static: { hp: 17000, speed: 5.7, reach: 3.0, dmg: 90, knock: 12, radius: 0.5, windup: 0.32, recover: 0.45, blink: 2 },
};

export interface EntityHooks {
  /** Who it's after (the host picks the closest player). */
  target(): { feet: THREE.Vector3; vel: THREE.Vector3; active: boolean; grounded: boolean } | null;
  camera(): { pos: THREE.Vector3; dir: THREE.Vector3 };
  /** Someone else can see it (a friend told the host), and whether their flashlight is on it. */
  others(): { seen: boolean; lit: boolean };
  /** Your flashlight is on. */
  flashlight(): boolean;
  /** The lights are out right now (blackout). */
  dark(): boolean;
  damage(dmg: number, dir: THREE.Vector3, knock: number): void;
  shake(amount: number): void;
  scare(): void;
  toast(text: string): void;
  /** Spit a glob of acid (Specimen Six). */
  spit(from: THREE.Vector3, vel: THREE.Vector3): void;
  /** A stomp shockwave (the Long Walker). */
  stomp(at: THREE.Vector3, r: number): void;
  /** Throw something: balloon bombs (Party Host) or porcelain shards (Mannequin). */
  throwThing(kind: ThrowKind, from: THREE.Vector3, vel: THREE.Vector3): void;
  /**
   * A danger zone: a warning ring on the floor at `at`, then after `delay` seconds it hurts anyone
   * inside (`dur` > 0: keeps hurting `dmg` per second for that long). `ground`: jumping dodges it.
   */
  hazard(kind: HazardKind, at: THREE.Vector3, r: number, delay: number, dmg: number, o?: { dur?: number; ground?: boolean }): void;
  /** The lights die for a moment (the Grinning Man). */
  blackout(sec: number): void;
  /** Your flashlight dies for a while (the Runner). */
  snuff(sec: number): void;
  /** Mess with your head (the Eyes): blurry, swimming, bending vision. */
  illusion(kind: 'hypno' | 'warp' | 'face', sec: number): void;
}

export type HazardKind = 'flood' | 'slam' | 'pounce' | 'sweep' | 'bile' | 'door' | 'grab' | 'tantrum' | 'signal' | 'gaze';
/** Things monsters throw: balloon bombs, porcelain shards, crows (they chase you), syringes, toy blocks. */
export type ThrowKind = 'balloon' | 'shard' | 'crow' | 'syringe' | 'block' | 'eyeball';

export class Entity implements EnemyTarget {
  readonly key = this;
  readonly root = new THREE.Group();
  readonly pos = new THREE.Vector3();
  readonly body: Body;
  readonly collider: Cyl;
  readonly radius: number;
  readonly maxHp: number;
  hp: number;
  state: EState = 'emerge';
  /** How close it is to you, 0..1 (lights flicker, the screen darkens). */
  dread = 0;
  /** Is it being lit by a flashlight (the Runner)? */
  lit = false;
  /** Seen by you right now. */
  seenLocal = false;
  private readonly cfg: KindCfg;
  private readonly rig: Rig;
  private readonly mats: THREE.Material[] = [];
  private stateT = 0;
  private t = 0;
  private yaw = 0;
  private flash = 0;
  private unseen = 0;
  private skillCd = 6;
  private swipeHit = false;
  private deathT = 0;
  private path: { to: number; dist: Int16Array } | null = null;
  private stepT = 0;
  private noiseCd = 3;
  private jawOpen = 0;
  private glitchT = 0;
  private opacity = 1;
  private rage = 0;
  private litT = 0;
  private bellT = 14;
  /** Cooldown for its own special attack. */
  private atkCd = 5;
  private staredT = 0;
  private pounce: { from: THREE.Vector3; to: THREE.Vector3 } | null = null;
  private heldDoor: { slot: DoorSlot; t: number } | null = null;
  private behind = false;
  private door: { slot: DoorSlot; phase: number } | null = null;
  private dropY = 0;
  private net: { pos: THREE.Vector3; yaw: number } | null = null;

  constructor(
    scene: THREE.Scene, readonly kind: EntityKind, at: THREE.Vector3, readonly vfx: Explosions, readonly hooks: EntityHooks,
    readonly level: DepthsLevel, readonly puppet: boolean, hpMul = 1,
  ) {
    this.cfg = CFG[kind];
    this.maxHp = Math.round(this.cfg.hp * hpMul);
    this.hp = this.maxHp;
    this.radius = this.cfg.radius + 0.3;
    this.pos.copy(at);
    this.rig = BUILD[kind]();
    this.root.add(this.rig.root);
    const H = this.rig.height;
    this.body = { pos: this.pos, vel: new THREE.Vector3(), radius: this.cfg.radius, height: Math.min(3, H), grounded: true };
    this.collider = cyl(at.x, at.z, this.cfg.radius * 0.9, at.y, at.y + H, undefined, 'plant');
    const seen = new Set<THREE.Material>();
    this.rig.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      for (const x of Array.isArray(m) ? m : [m]) if (!seen.has(x)) { seen.add(x); this.mats.push(x); x.userData.baseOpacity = x.opacity; }
    });
    scene.add(this.root);
    this.root.position.copy(this.pos);
    this.setOpacity(0);
    if (kind === 'mannequin') pose(this.rig, Math.random);
  }

  get alive(): boolean {
    return this.state !== 'dead';
  }

  get center(): THREE.Vector3 {
    return this.pos.clone().add(new THREE.Vector3(0, Math.min(this.rig.height * 0.7, this.kind === 'tall' ? 7.5 : this.kind === 'eyes' ? 2.2 : 2.2), 0));
  }

  get gone(): boolean {
    return this.state === 'dead' && this.deathT > 2.5;
  }

  get height(): number {
    return this.rig.height;
  }

  private get solid(): boolean {
    return !['vanish', 'appear', 'emerge', 'sink', 'rise', 'doorIn', 'doorOut', 'dead'].includes(this.state) && this.opacity > 0.5;
  }

  kill(): void {
    if (!this.alive) return;
    this.hp = 0;
    this.die();
  }

  private die(): void {
    this.set('dead');
    audio.play('shriek', { at: this.pos, pitch: 0.7, vol: 1.1 });
    audio.play('growl', { at: this.pos, pitch: 0.6, vol: 1.4 });
    this.vfx.explosion(this.center, 2.4, { tint: new THREE.Color(1, 0.9, 0.7), debrisColors: [0xcfc7a8, 0x1a1712, 0x8a2020] });
  }

  /** Fired at us; puppets forward the damage to the host (Game does that). */
  hit(damage: number, dir: THREE.Vector3, o: { splash: boolean; remote: boolean; weapon: WeaponId; impulse: number }): boolean {
    if (!this.alive || !this.solid) return false;
    this.flash = 0.1;
    // Other players' shots (copies on this screen): their own game tells the host, so no damage here
    if (o.remote) return false;
    this.unseen = 0;
    if (this.puppet) { this.onPuppetHit?.(damage); return false; }
    this.hp -= damage;
    if (o.impulse > 12 && this.kind !== 'tall') this.body.vel.addScaledVector(dir.clone().setY(0).normalize(), o.impulse * 0.05);
    if (this.hp <= 0) { this.hp = 0; this.die(); return true; }
    return false;
  }

  /** (Puppets) a hit to pass on to the host. */
  onPuppetHit?: (dmg: number) => void;

  private set(s: EState): void {
    this.state = s;
    this.stateT = 0;
  }

  private setOpacity(o: number): void {
    if (Math.abs(o - this.opacity) < 0.001) return;
    this.opacity = o;
    this.root.visible = o > 0.02;
    for (const m of this.mats) {
      const base = (m.userData.baseOpacity as number) ?? 1;
      m.transparent = o < 1 || base < 1 || (m as THREE.MeshBasicMaterial).blending === THREE.AdditiveBlending;
      m.opacity = base * o;
    }
  }

  /** Clear line between two points (walls only)? */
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

  /** Can this camera see it (in front, close enough, nothing in the way)? */
  visibleFrom(cam: { pos: THREE.Vector3; dir: THREE.Vector3 }, cols: readonly Collider[], cone = 0.78): boolean {
    if (!this.root.visible) return false;
    const head = this.pos.clone().add(new THREE.Vector3(0, Math.min(this.rig.height * 0.7, 2.6), 0));
    const to = head.clone().sub(cam.pos);
    const d = to.length();
    if (d > 70) return false;
    // In the pitch dark you can only see it close up (or with a light on it)
    return to.normalize().dot(cam.dir) > cone && this.clear(cam.pos, head, cols);
  }

  /** Network snapshot (host → guests). */
  snapshot(): number[] {
    const r = (v: number) => Math.round(v * 100) / 100;
    return [r(this.pos.x), r(this.pos.y), r(this.pos.z), r(this.yaw), STATES.indexOf(this.state), Math.round(this.hp), r(this.opacity), this.lit ? 1 : 0];
  }

  applySnapshot(s: number[]): void {
    if (!Array.isArray(s) || s.length < 8 || !s.every((v) => Number.isFinite(v))) return;
    this.net = { pos: new THREE.Vector3(s[0], s[1], s[2]), yaw: s[3] };
    const st = STATES[s[4]] ?? 'hunt';
    if (st !== this.state) { if (st === 'dead') this.die(); else this.set(st); }
    this.hp = Math.max(0, Math.min(this.maxHp, s[5]));
    this.targetOpacity = s[6];
    this.lit = s[7] === 1;
  }
  private targetOpacity = 1;

  update(dt: number, world: World): void {
    this.t += dt;
    this.stateT += dt;
    this.flash = Math.max(0, this.flash - dt);
    this.rage = Math.max(0, this.rage - dt);
    const cols = world.collidersNear(this.pos.x, this.pos.z);
    const cam = this.hooks.camera();
    const visLocal = this.solid && this.visibleFrom(cam, world.dynamicColliders);
    this.seenLocal = visLocal;
    if (this.puppet) { this.updatePuppet(dt); this.animate(dt, 0); return; }

    const tg = this.hooks.target();
    const others = this.hooks.others();
    const feet = tg?.feet ?? this.pos;
    const active = !!tg?.active;
    const to = feet.clone().sub(this.pos).setY(0);
    const d = to.length();
    const seen = (visLocal && !this.hooks.dark()) || others.seen;
    this.unseen = seen ? 0 : this.unseen + dt;
    this.skillCd -= dt;
    this.noiseCd -= dt;
    const v = this.body.vel;
    const c = this.cfg;
    const L = this.level;
    let speed = 0;
    let face = Math.atan2(to.x, to.z);
    let physics = true;
    // The Runner burns in a flashlight beam
    this.lit = this.kind === 'runner' && this.solid && ((visLocal && this.hooks.flashlight() && d < 18) || others.lit);
    this.litT = this.lit ? this.litT + dt : Math.max(0, this.litT - dt * 0.5);

    switch (this.state) {
      case 'emerge':
        this.setOpacity(Math.min(1, this.stateT / 1.5));
        if (this.stateT > 1.5) this.set(this.kind === 'mannequin' ? 'frozen' : 'hunt');
        break;
      case 'frozen':
      case 'hunt': {
        if (this.kind === 'mannequin') { speed = this.huntMannequin(dt, seen, d, active, feet); break; }
        speed = c.speed * (this.rage > 0 ? 1.5 : 1);
        if (this.kind === 'monitor') {
          // The bell: it sprints, and knows exactly where you are
          this.bellT -= dt;
          if (this.bellT <= 0) { this.bellT = 18 + Math.random() * 6; this.rage = 5.5; audio.play('bell', { vol: 1.3 }); this.hooks.toast('🔔 THE BELL! It\'s coming, RUN and hide!'); this.hooks.shake(0.2); }
          if (this.rage > 0) speed = 8.6;
        }
        if (this.kind === 'runner' && this.lit) {
          speed = 1.1;
          this.hp -= 55 * dt;
          if (Math.random() < dt * 6) this.vfx.poof(this.center, 0.4, new THREE.Color(0.2, 0.2, 0.2));
          if (this.noiseCd <= 0) { this.noiseCd = 1.1; audio.play('shriek', { at: this.pos, pitch: 1.6, vol: 0.5 }); }
          if (this.hp <= 0) { this.hp = 0; this.die(); break; }
          if (this.litT > 2.2) { this.litT = 0; this.set('vanish'); audio.play('dark-blink', { at: this.pos, pitch: 0.5 }); this.hooks.toast('🌑 It ran from the light… it\'ll be back.'); break; }
        }
        if (!active) speed = 1.2;
        const direct = this.kind === 'tall' || this.kind === 'eyes' || (d < 7 && this.clear(this.pos.clone().setY(this.pos.y + 1), feet.clone().setY(feet.y + 0.3), world.dynamicColliders));
        const target = direct ? feet : this.nextWaypoint(feet);
        const dir = target.clone().sub(this.pos).setY(0);
        if (dir.lengthSq() > 0.01) dir.normalize();
        if (this.kind === 'party') dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.sin(this.t * 3) * 0.35);
        // The Long Walker takes huge, slow strides (fast, then almost still)
        const stride = this.kind === 'tall' ? 0.45 + Math.max(0, Math.sin(this.t * 2.2)) * 1.3 : 1;
        v.x += (dir.x * speed * stride - v.x) * Math.min(1, dt * 6);
        v.z += (dir.z * speed * stride - v.z) * Math.min(1, dt * 6);
        face = Math.atan2(dir.x, dir.z);
        if (this.kind === 'tall' || this.kind === 'eyes') physics = false;
        // (the Eyes would rather mess with you than swipe: its specials come first, even up close)
        if (this.kind === 'eyes' && active && this.atkCd <= 0 && this.attack(d, feet, tg!.vel, world)) break;
        // Attack when it's close
        if (d < c.reach && active) {
          if (this.kind === 'tall') { this.set('stomp'); audio.play('growl', { at: this.pos, pitch: 0.4, vol: 1.6 }); }
          else { this.set('windup'); audio.play('growl', { at: this.pos, pitch: 1.1 + Math.random() * 0.3 }); }
          break;
        }
        this.atkCd -= dt;
        if (active && this.atkCd <= 0 && this.attack(d, feet, tg!.vel, world)) break;
        if (active) this.special(d, seen, feet, cam, world);
        // Footsteps when you can't see it; its own noise when it's near
        this.stepT -= dt * Math.max(1, speed / 3);
        if (this.stepT <= 0) { this.stepT = this.kind === 'tall' ? 1.1 : 0.55; if (!seen && d < 30) audio.play('stalk', { at: this.pos, vol: (this.kind === 'tall' ? 1.4 : 0.6) + (1 - d / 30) * 0.8, pitch: this.kind === 'tall' ? 0.5 : 1 }); }
        if (this.noiseCd <= 0 && d < 16) { this.noiseCd = 3 + Math.random() * 4; this.voice(); }
        break;
      }
      case 'stare':
        v.multiplyScalar(Math.exp(-12 * dt));
        if (this.stateT > 1.3) { this.set('hunt'); this.rage = 3; audio.play('shriek', { at: this.pos, pitch: 0.6, vol: 0.8 }); this.hooks.shake(0.2); }
        break;
      case 'windup':
        v.multiplyScalar(Math.exp(-10 * dt));
        if (this.stateT > c.windup) { this.set('swipe'); this.swipeHit = false; audio.play('throw', { at: this.pos, pitch: 0.5 }); }
        break;
      case 'swipe':
        if (!this.swipeHit && this.stateT > 0.08) {
          this.swipeHit = true;
          if (active && d < c.reach + 0.6) { this.hooks.damage(c.dmg, to.clone().normalize(), c.knock); this.hooks.shake(0.5); }
        }
        v.x = Math.sin(this.yaw) * 2;
        v.z = Math.cos(this.yaw) * 2;
        if (this.stateT > 0.3) this.set('recover');
        break;
      case 'recover':
        v.multiplyScalar(Math.exp(-6 * dt));
        this.atkCd -= dt;
        // (the Eyes hit and then vanish, to turn up somewhere else)
        if (this.stateT > c.recover && this.kind === 'eyes' && Math.random() < 0.6) { this.behind = Math.random() < 0.4; this.set('vanish'); audio.play('dark-blink', { at: this.pos, pitch: 0.4, vol: 1.2 }); }
        else if (this.stateT > c.recover) this.set(this.kind === 'mannequin' ? 'frozen' : 'hunt');
        break;
      case 'stomp':
        // The Long Walker lifts a foot… and brings it down: a shockwave (jump over it!)
        v.multiplyScalar(Math.exp(-8 * dt));
        physics = false;
        if (!this.swipeHit && this.stateT > c.windup) {
          this.swipeHit = true;
          const at = this.pos.clone().addScaledVector(to.clone().normalize(), 1.5);
          this.hooks.stomp(at, 7);
          this.vfx.explosion(at.clone().setY(at.y + 0.2), 3, { tint: new THREE.Color(0.6, 0.5, 0.4), debrisColors: [0x3a4a26, 0x2a2018] });
          audio.play('explosion', { at, pitch: 0.4, vol: 1.2 });
          this.hooks.shake(0.7);
          if (active && d < 7.5 && tg?.grounded) this.hooks.damage(c.dmg, to.clone().normalize(), c.knock);
        }
        if (this.stateT > c.windup + c.recover) { this.swipeHit = false; this.set('hunt'); }
        break;
      case 'spit':
        // Specimen Six rears back, then spits three globs of acid
        v.multiplyScalar(Math.exp(-10 * dt));
        if (!this.swipeHit && this.stateT > 0.75) {
          this.swipeHit = true;
          const from = this.pos.clone().add(new THREE.Vector3(Math.sin(this.yaw) * 0.8, 1.9, Math.cos(this.yaw) * 0.8));
          const lead = feet.clone().addScaledVector(tg?.vel ?? new THREE.Vector3(), 0.5).add(new THREE.Vector3(0, 0.3, 0));
          for (const spread of [-0.12, 0, 0.12]) {
            const aim = lead.clone().sub(from);
            const flat = Math.hypot(aim.x, aim.z), tFly = Math.max(0.4, flat / 14);
            const vel = new THREE.Vector3(aim.x / tFly, aim.y / tFly + 0.5 * 18 * tFly, aim.z / tFly).applyAxisAngle(new THREE.Vector3(0, 1, 0), spread);
            this.hooks.spit(from, vel);
          }
          audio.play('squirt', { at: from, pitch: 0.5, vol: 1.3 });
        }
        if (this.stateT > 1.3) { this.swipeHit = false; this.set('hunt'); }
        break;
      case 'vanish':
        v.set(0, v.y, 0);
        this.setOpacity(Math.max(0, 1 - this.stateT / 0.35));
        if (this.stateT > 0.35) {
          let placed = false;
          if (this.kind === 'party') placed = this.placeInFront(feet, cam, world.dynamicColliders);
          else if (this.kind === 'crawler') placed = this.placeBehind(feet, cam, world.dynamicColliders, 3);
          else if (this.kind === 'scarecrow') placed = this.placeAt(L.posts, feet, cam, 5, 22);
          else if (this.kind === 'static') placed = this.placeAt(L.tvs.map((s) => s.pos.clone().addScaledVector(s.normal, 1.1)), feet, cam, 4, 20);
          else if (this.behind) placed = this.placeBehind(feet, cam, world.dynamicColliders, 3.2);
          if (!placed) this.blinkTo(feet, cam.dir, this.kind === 'runner' ? 4 : 2, this.kind === 'runner' ? 6 : 4);
          this.path = null;
          if (placed && this.kind === 'crawler') { this.dropY = L.def.h - 0.6; this.set('drop'); audio.play('bone-crack', { at: this.pos, vol: 1.3 }); }
          else if (placed && this.kind === 'party') { this.set('surprise'); }
          else this.set('appear');
          if (placed && (this.kind === 'scarecrow' || this.kind === 'static')) { this.set('appear'); if (this.kind === 'static') audio.play('static', { at: this.pos, vol: 1.4 }); else audio.play('caw', { at: this.pos, vol: 1.2 }); placed = false; }
          if (placed) this.hooks.scare();
          this.behind = false;
        }
        break;
      case 'appear':
        this.setOpacity(Math.min(1, this.stateT / 0.5));
        if (this.stateT > 0.5) { this.set('hunt'); audio.play('growl', { at: this.pos, pitch: 1.1, vol: 0.9 }); }
        break;
      case 'surprise':
        // SURPRISE!! (confetti, a scream, and its arms flung wide… then it swipes)
        v.set(0, v.y, 0);
        this.setOpacity(1);
        if (this.stateT < dt * 1.5) {
          this.vfx.burst(this.center, new THREE.Color(1, 0.4, 0.8), 1.4);
          this.vfx.burst(this.center, new THREE.Color(0.4, 0.8, 1), 1.1);
          audio.play('shriek', { at: this.pos, pitch: 1.3, vol: 1.2 });
          this.hooks.toast('🎉 SURPRISE!!');
        }
        if (this.stateT > 0.7) this.set('windup');
        break;
      case 'drop': {
        // The Crawler drops from the ceiling behind you
        physics = false;
        this.setOpacity(1);
        const k = Math.min(1, this.stateT / 0.35);
        this.dropY = (1 - k * k) * (L.def.h - 0.6);
        if (k >= 1) { this.dropY = 0; this.set('windup'); this.hooks.shake(0.3); audio.play('land', { at: this.pos, pitch: 0.5, vol: 1.5 }); }
        break;
      }
      case 'sink': {
        // The Drowned sinks down into the floor (or a pool)…
        physics = false;
        v.set(0, 0, 0);
        const k = Math.min(1, this.stateT / 1.1);
        this.dropY = -k * 2.3;
        this.setOpacity(1 - k * 0.6);
        if (k >= 1) {
          this.rise(feet, cam);
          this.set('rise');
          audio.play('splash', { at: this.pos, pitch: 0.5, vol: 1.4 });
        }
        break;
      }
      case 'rise': {
        // …and comes up somewhere near you
        physics = false;
        const k = Math.min(1, this.stateT / 1.3);
        this.dropY = -(1 - k) * 2.3;
        this.setOpacity(0.4 + k * 0.6);
        if (k >= 1) { this.dropY = 0; this.set('hunt'); audio.play('growl', { at: this.pos, pitch: 0.7, vol: 1.1 }); }
        break;
      }
      case 'doorIn': {
        // The Doorman walks up to a door, knocks… opens it, and steps through
        const D = this.door!;
        physics = false;
        v.set(0, 0, 0);
        const front = D.slot.pos.clone().addScaledVector(D.slot.normal, 0.7);
        face = Math.atan2(-D.slot.normal.x, -D.slot.normal.z);
        if (D.phase === 0) {
          const step = front.clone().sub(this.pos).setY(0), len = step.length(), go = 4.5 * dt;
          if (len <= go || this.stateT > 3) { this.pos.x = front.x; this.pos.z = front.z; D.phase = 1; this.stateT = 0; audio.play('knock', { at: D.slot.pos, vol: 1.3 }); }
          else { this.pos.x += (step.x / len) * go; this.pos.z += (step.z / len) * go; v.x = (step.x / len) * 4.5; v.z = (step.z / len) * 4.5; }
        } else {
          if (this.stateT > 0.8) D.slot.want = 1;
          const k = Math.max(0, Math.min(1, (this.stateT - 1.1) / 0.6));
          this.pos.x = front.x - D.slot.normal.x * k * 1.2;
          this.pos.z = front.z - D.slot.normal.z * k * 1.2;
          this.setOpacity(1 - k);
          if (k >= 1) {
            const out = this.pickDoor(feet, cam, world.dynamicColliders);
            if (!out) { this.blinkTo(feet, cam.dir, 2, 4); this.set('appear'); this.door = null; break; }
            this.door = { slot: out, phase: 0 };
            this.pos.set(out.pos.x - out.normal.x * 0.4, L.origin.y, out.pos.z + -out.normal.z * 0.4);
            this.yaw = Math.atan2(out.normal.x, out.normal.z);
            this.set('doorOut');
            audio.play('knock', { at: out.pos, vol: 1.5, pitch: 0.9 });
          }
        }
        break;
      }
      case 'doorOut': {
        // Knock knock… the door creaks open… and it steps out
        const D = this.door!;
        physics = false;
        v.set(0, 0, 0);
        face = Math.atan2(D.slot.normal.x, D.slot.normal.z);
        if (this.stateT > 1.0) D.slot.want = 1;
        if (this.stateT > 1.0 && this.stateT - dt <= 1.0) audio.play('creak', { at: D.slot.pos, vol: 1.3 });
        const k = Math.max(0, Math.min(1, (this.stateT - 1.4) / 0.6));
        this.pos.x = D.slot.pos.x + D.slot.normal.x * (-0.4 + k * 1.4);
        this.pos.z = D.slot.pos.z + D.slot.normal.z * (-0.4 + k * 1.4);
        this.setOpacity(k);
        if (k >= 1) { this.door = null; this.path = null; this.set('hunt'); audio.play('growl', { at: this.pos, pitch: 0.9 }); }
        break;
      }
      case 'burn':
        this.set('hunt');
        break;
      case 'lunge': {
        // Out of the dark, straight at you, very fast
        const dir = to.clone().normalize();
        v.x = dir.x * 15; v.z = dir.z * 15;
        face = Math.atan2(dir.x, dir.z);
        if (d < c.reach || this.stateT > 0.75) this.set('windup');
        break;
      }
      case 'cast':
      case 'slam':
      case 'sweep':
        // Arms up… the attack lands where the warning ring is
        v.multiplyScalar(Math.exp(-10 * dt));
        if (this.kind === 'tall' || this.kind === 'eyes') physics = false;
        if (this.state === 'slam' && this.stateT > 0.85 && this.stateT - dt <= 0.85) { this.hooks.shake(0.4); audio.play('explosion', { at: this.pos, pitch: 0.7, vol: 0.9 }); }
        if (this.state === 'sweep' && this.stateT > 1.2 && this.stateT - dt <= 1.2) { this.hooks.shake(0.6); audio.play('throw', { at: this.pos, pitch: 0.3, vol: 1.6 }); }
        if (this.stateT > (this.state === 'sweep' ? 1.7 : this.state === 'slam' ? 1.2 : 1.0)) this.set('hunt');
        break;
      case 'throw':
        v.multiplyScalar(Math.exp(-10 * dt));
        if (!this.swipeHit && this.stateT > 0.45 && this.kind !== 'party') {
          this.swipeHit = true;
          this.throwOther(feet);
        }
        if (!this.swipeHit && this.stateT > 0.45) {
          this.swipeHit = true;
          const from = this.pos.clone().add(new THREE.Vector3(Math.sin(this.yaw) * 0.6, 2.6, Math.cos(this.yaw) * 0.6));
          for (const spread of [-0.35, 0, 0.35]) {
            const aim = feet.clone().add(new THREE.Vector3(0, 0.4, 0)).sub(from);
            const flat = Math.hypot(aim.x, aim.z), tFly = Math.max(0.8, flat / 7);
            const vel = new THREE.Vector3(aim.x / tFly, aim.y / tFly + 0.5 * 3 * tFly, aim.z / tFly).applyAxisAngle(new THREE.Vector3(0, 1, 0), spread);
            this.hooks.throwThing('balloon', from, vel);
          }
          audio.play('giggle', { at: this.pos, vol: 1.2, pitch: 1.2 });
        }
        if (this.stateT > 0.9) { this.swipeHit = false; this.set('hunt'); }
        break;
      case 'pounce': {
        // The Crawler crouches… then LEAPS onto where you are
        physics = false;
        const P = this.pounce!;
        if (this.stateT < 0.4) { v.set(0, 0, 0); this.dropY = -0.25 * (this.stateT / 0.4); break; }
        const k = Math.min(1, (this.stateT - 0.4) / 0.7);
        this.pos.x = P.from.x + (P.to.x - P.from.x) * k;
        this.pos.z = P.from.z + (P.to.z - P.from.z) * k;
        v.set((P.to.x - P.from.x) / 0.7, 0, (P.to.z - P.from.z) / 0.7);
        this.dropY = Math.sin(k * Math.PI) * 3.2;
        face = Math.atan2(P.to.x - P.from.x, P.to.z - P.from.z);
        if (k >= 1) { this.dropY = 0; this.pounce = null; v.set(0, 0, 0); this.hooks.shake(0.35); audio.play('land', { at: this.pos, pitch: 0.4, vol: 1.6 }); this.set('recover'); }
        break;
      }
      case 'dead':
        this.deathT += dt;
        v.set(0, v.y, 0);
        physics = false;
        this.setOpacity(Math.max(0, 1 - this.deathT / 2.2));
        this.rig.body.rotation.x = Math.min(1.4, this.deathT * 1.4);
        break;
    }

    if (physics && this.state !== 'vanish') moveBody(this.body, dt, cols.filter((x) => x !== this.collider), { groundAt: (x, z) => world.groundAt(x, z), isBlocked: () => false }, 0.4, 14);
    else if (!physics && this.state !== 'doorIn' && this.state !== 'doorOut' && this.state !== 'pounce') { this.pos.x += v.x * dt; this.pos.z += v.z * dt; this.pos.y = world.groundAt(this.pos.x, this.pos.z); }
    // Stay inside the level
    const O = L.origin, W = L.def.n * L.def.cell;
    this.pos.x = Math.max(O.x + 0.6, Math.min(O.x + W - 0.6, this.pos.x));
    this.pos.z = Math.max(O.z + 0.6, Math.min(O.z + W - 0.6, this.pos.z));
    if (this.state === 'hunt' || this.state === 'windup' || this.state === 'emerge' || this.state === 'doorIn' || this.state === 'stomp' || this.state === 'spit' || this.state === 'surprise' || this.state === 'lunge' || this.state === 'pounce' || this.state === 'throw' || this.state === 'cast') {
      const dy = Math.atan2(Math.sin(face - this.yaw), Math.cos(face - this.yaw));
      this.yaw += dy * Math.min(1, dt * (this.kind === 'tall' ? 2 : 9));
    } else if (this.state === 'doorOut') this.yaw = face;
    // How scared should YOU be (whoever it's chasing)
    const dl = Math.hypot(cam.pos.x - this.pos.x, cam.pos.z - this.pos.z);
    const want = this.alive && this.solid ? Math.max(0, 1 - dl / (this.kind === 'tall' || this.kind === 'eyes' ? 50 : 30)) : 0;
    this.dread += (want - this.dread) * Math.min(1, dt * 3);
    if (this.heldDoor) { this.heldDoor.slot.want = 1; this.heldDoor.t -= dt; if (this.heldDoor.t <= 0) this.heldDoor = null; }
    // Doors open as it walks through them
    if (this.kind === 'doorman' || L.doors.length) L.pushDoors(this.pos, 2.2);
    this.animate(dt, Math.hypot(v.x, v.z));
  }

  /**
   * Each monster's own SPECIAL ATTACK (on top of its trick). Returns true if one started.
   * The ones that land on a spot show a warning ring first, so you can get out of the way.
   */
  private attack(d: number, feet: THREE.Vector3, tv: THREE.Vector3, world: World): boolean {
    const k = this.kind, H = this.hooks;
    const lineClear = () => this.clear(this.pos.clone().setY(this.pos.y + 1.2), feet.clone().setY(feet.y + 0.3), world.dynamicColliders);
    const fwd = feet.clone().sub(this.pos).setY(0).normalize();
    const go = (state: EState, cd: number, toast?: string) => { this.set(state); this.swipeHit = false; this.atkCd = cd + Math.random() * 3; if (toast && d < 25) H.toast(toast); return true; };
    switch (k) {
      case 'hollow':
        // LIGHTS OUT: every light dies… and it lunges at you through the dark
        if (d > 5 && d < 16 && lineClear()) { H.blackout(1.1); audio.play('shriek', { at: this.pos, pitch: 0.5, vol: 1.2 }); return go('lunge', 7, '😁 The lights die… it\'s coming!'); }
        break;
      case 'drowned':
        // FLOOD: water wells up under your feet, and hands burst out of it
        if (d < 18) { H.hazard('flood', feet.clone().addScaledVector(tv, 0.4), 2, 1.1, 50); audio.play('gurgle', { at: feet, vol: 1.5 }); return go('cast', 6, '🌊 Water under your feet: MOVE!'); }
        break;
      case 'party':
        // BALLOON BOMBS: three balloons that drift at you and pop
        if (d > 4 && d < 18 && lineClear()) return go('throw', 6, '🎈 Balloon bombs!');
        break;
      case 'monitor':
        // RULER SLAM: a long line of smashes along the floor toward you
        if (d < 13 && lineClear()) {
          for (let i = 1; i <= 5; i++) H.hazard('slam', this.pos.clone().addScaledVector(fwd, i * 2.2), 1.3, 0.85 + i * 0.06, 60);
          return go('slam', 6, '📏 Get out of the line!');
        }
        break;
      case 'crawler':
        // POUNCE: crouches, then leaps right onto you
        if (d > 4 && d < 14) {
          const to = feet.clone().addScaledVector(tv, 0.5);
          this.pounce = { from: this.pos.clone(), to };
          H.hazard('pounce', to, 2.4, 1.1, 55);
          audio.play('bone-crack', { at: this.pos, vol: 1.4 });
          return go('pounce', 5, '🕷️ It\'s going to jump!');
        }
        break;
      case 'specimen':
        // BILE FLOOD: throws up a big pool of acid all around itself
        if (d < 7) { H.hazard('bile', this.pos.clone(), 5, 0.9, 26, { dur: 5 }); audio.play('gurgle', { at: this.pos, pitch: 0.6, vol: 1.6 }); return go('cast', 8, '🧪 Acid pool! Get out!'); }
        break;
      case 'tall':
        // GROUND SWEEP: its huge hand sweeps the ground in front of it (jump over it!)
        if (d < 12) { H.hazard('sweep', this.pos.clone().addScaledVector(fwd, 4.5), 7.5, 1.2, 65, { ground: true }); return go('sweep', 7, '🌾 Its hand is coming: JUMP!'); }
        break;
      case 'doorman':
        // DOOR TRAP: a door right next to you bangs open and something grabs out of it
        {
          let best: DoorSlot | null = null, bd = 7;
          for (const sl of this.level.doors) { if (!sl.fake) continue; const dd = Math.hypot(sl.pos.x - feet.x, sl.pos.z - feet.z); if (dd < bd) { bd = dd; best = sl; } }
          if (best && d < 30) {
            H.hazard('door', best.pos.clone().addScaledVector(best.normal, 1), 2.2, 0.9, 60);
            this.heldDoor = { slot: best, t: 1.8 };
            audio.play('knock', { at: best.pos, vol: 1.6 });
            this.atkCd = 5 + Math.random() * 3;
            return false; // (it keeps on coming while the door does the work)
          }
        }
        break;
      case 'runner':
        // SNUFF: a wave of darkness kills your flashlight… then it charges
        if (d < 24 && d > 5) { H.snuff(3.5); this.rage = 2.5; audio.play('dark-blink', { at: this.pos, pitch: 0.3, vol: 1.5 }); this.atkCd = 9 + Math.random() * 4; H.toast('🌑 Your flashlight died!'); return false; }
        break;
      case 'mannequin':
        break;
      case 'neighbor':
        // HANDS FROM THE LAWN: grabbing hands burst out of the ground all around you
        if (d < 18) {
          const at = feet.clone().addScaledVector(tv, 0.45);
          H.hazard('grab', at, 1.7, 1.0, 60);
          for (let i = 0; i < 4; i++) { const a = Math.random() * 6.28; H.hazard('grab', at.clone().add(new THREE.Vector3(Math.cos(a) * 2.8, 0, Math.sin(a) * 2.8)), 1.5, 1.1 + i * 0.12, 60); }
          audio.play('bone-crack', { at: feet, vol: 1.6 });
          return go('cast', 6, '🖐️ Hands in the lawn: MOVE!');
        }
        break;
      case 'scarecrow':
        // CROWS: a flock bursts off it and chases you down
        if (d > 4 && d < 24) { audio.play('caw', { at: this.pos, vol: 1.6 }); return go('throw', 6.5, '🐦 CROWS! Keep running!'); }
        break;
      case 'nurse':
        // SEDATIVE: a fan of syringes (they make you dizzy and slow)
        if (d > 4 && d < 18 && lineClear()) return go('throw', 5, '💉 Syringes! Dodge!');
        break;
      case 'doll':
        // TANTRUM up close (it pounds the floor all around itself); hurls toy blocks from further away
        if (d < 8) {
          for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; H.hazard('tantrum', this.pos.clone().add(new THREE.Vector3(Math.cos(a) * 3.4, 0, Math.sin(a) * 3.4)), 1.7, 0.9 + (i % 2) * 0.25, 60); }
          H.hazard('tantrum', this.pos.clone(), 2.2, 0.9, 60);
          audio.play('giggle', { at: this.pos, pitch: 0.6, vol: 1.6 });
          return go('slam', 6.5, '🧸 TANTRUM! Get out of the rings!');
        }
        if (d < 20 && lineClear()) return go('throw', 5.5, '🧸 It\'s throwing its toys!');
        break;
      case 'eyes':
        // THE GAZE: a burning stare sweeps along the ground toward you; from further away it flings eyeballs that chase you
        // THE WARP: it teleports YOU somewhere else in the street (with its face in yours as you go)
        if (d < 26 && Math.random() < 0.6) { H.illusion('warp', 0); audio.play('dark-blink', { vol: 1.5, pitch: 0.4 }); return go('cast', 6); }
        if (d < 16 && lineClear()) {
          for (let i = 1; i <= 7; i++) H.hazard('gaze', this.pos.clone().addScaledVector(fwd, i * 2), 1.4, 0.8 + i * 0.07, 65);
          audio.play('shriek', { at: this.pos, pitch: 0.5, vol: 1.3 });
          return go('slam', 5.5, '👁️ THE GAZE! Get out of its line of sight!');
        }
        // HYPNOSIS: look into its eyes and everything swims, blurs and bends
        if (d < 30 && this.seenLocal) { H.illusion('hypno', 4.5); audio.play('whisper', { vol: 1.5, pitch: 0.5 }); return go('cast', 7, '👁️ Don\'t look into its eyes!'); }
        break;
      case 'static': {
        // THE SIGNAL: every TV near you screams… stay away from the screens!
        if (d > 30) break;
        H.blackout(1.2);
        H.hazard('signal', feet.clone().addScaledVector(tv, 0.4), 2.4, 1.2, 65);
        const near = this.level.tvs.map((s) => ({ s, d: Math.hypot(s.pos.x - feet.x, s.pos.z - feet.z) })).filter((x) => x.d < 14).sort((a, b) => a.d - b.d).slice(0, 3);
        for (const x of near) H.hazard('signal', x.s.pos.clone().addScaledVector(x.s.normal, 1.6), 2.6, 1.3, 65);
        audio.play('static', { vol: 1.6 });
        return go('cast', 7, '📺 THE SIGNAL! Get away from the screens!');
      }
    }
    return false;
  }

  /** The throw for the new monsters: crows, syringes, toy blocks. */
  private throwOther(feet: THREE.Vector3): void {
    const H = this.hooks, fwdYaw = this.yaw;
    const aimAt = (from: THREE.Vector3, speed: number, spread: number, lob: number) => {
      const v = feet.clone().add(new THREE.Vector3(0, 0.35, 0)).sub(from).normalize().multiplyScalar(speed).applyAxisAngle(new THREE.Vector3(0, 1, 0), spread);
      v.y += lob;
      return v;
    };
    if (this.kind === 'scarecrow') {
      const from = this.pos.clone().add(new THREE.Vector3(0, 2.5, 0));
      for (let i = 0; i < 5; i++) {
        const a = fwdYaw + (i - 2) * 0.5;
        H.throwThing('crow', from.clone().add(new THREE.Vector3(Math.sin(a) * 0.6, Math.random() * 0.4, Math.cos(a) * 0.6)), new THREE.Vector3(Math.sin(a) * 5, 2 + Math.random() * 1.5, Math.cos(a) * 5));
      }
      audio.play('caw', { at: this.pos, vol: 1.6, pitch: 1.2 });
    } else if (this.kind === 'nurse') {
      const from = this.pos.clone().add(new THREE.Vector3(Math.sin(fwdYaw) * 0.5, 1.6, Math.cos(fwdYaw) * 0.5));
      for (const spread of [-0.16, -0.05, 0.05, 0.16]) H.throwThing('syringe', from, aimAt(from, 19, spread, 0.6));
      audio.play('throw', { at: this.pos, pitch: 1.4, vol: 1.2 });
    } else if (this.kind === 'eyes') {
      const from = this.pos.clone().add(new THREE.Vector3(0, 3, 0));
      for (let i = 0; i < 6; i++) {
        const a = fwdYaw + (i - 2.5) * 0.45;
        H.throwThing('eyeball', from.clone().add(new THREE.Vector3(Math.sin(a) * 0.9, (Math.random() - 0.5) * 0.6, Math.cos(a) * 0.9)), new THREE.Vector3(Math.sin(a) * 4, 2.5 + Math.random() * 1.5, Math.cos(a) * 4));
      }
      audio.play('gurgle', { at: this.pos, pitch: 1.3, vol: 1.4 });
    } else if (this.kind === 'doll') {
      const from = this.pos.clone().add(new THREE.Vector3(Math.sin(fwdYaw) * 0.5, 1.8, Math.cos(fwdYaw) * 0.5));
      for (const spread of [-0.3, -0.1, 0.1, 0.3]) {
        const flat = Math.hypot(feet.x - from.x, feet.z - from.z), tFly = Math.max(0.6, flat / 13);
        const v = new THREE.Vector3((feet.x - from.x) / tFly, (feet.y + 0.3 - from.y) / tFly + 0.5 * 14 * tFly, (feet.z - from.z) / tFly).applyAxisAngle(new THREE.Vector3(0, 1, 0), spread);
        H.throwThing('block', from, v);
      }
      audio.play('throw', { at: this.pos, pitch: 0.7, vol: 1.3 });
    }
  }

  /** Show up at one of these spots (a scarecrow post, in front of a TV), near the player but not right on them. */
  private placeAt(spots: THREE.Vector3[], target: THREE.Vector3, cam: { dir: THREE.Vector3 }, lo: number, hi: number): boolean {
    const flat = cam.dir.clone().setY(0).normalize();
    let best: THREE.Vector3 | null = null, bs = -Infinity;
    for (const p of spots) {
      const d = Math.hypot(p.x - target.x, p.z - target.z);
      if (d < lo || d > hi) continue;
      // Prefer ones you're NOT looking at (so you turn round and it's there)
      const s = -p.clone().sub(target).setY(0).normalize().dot(flat) * 3 - Math.abs(d - (lo + hi) / 2) * 0.3 + Math.random() * 2;
      if (s > bs) { bs = s; best = p; }
    }
    if (!best) return false;
    this.pos.set(best.x, this.level.origin.y, best.z);
    this.body.vel.set(0, 0, 0);
    this.path = null;
    this.yaw = Math.atan2(target.x - best.x, target.z - best.z);
    return true;
  }

  /** Each monster's own trick, while it's hunting. */
  private special(d: number, seen: boolean, feet: THREE.Vector3, cam: { pos: THREE.Vector3; dir: THREE.Vector3 }, world: World): void {
    const k = this.kind;
    if (this.skillCd > 0) return;
    if (k === 'hollow') {
      if (seen && d > 12 && d < 35 && Math.random() < 0.02) { this.set('stare'); this.skillCd = 8; audio.play('bone-crack', { at: this.pos, vol: 1.2 }); return; }
      if (this.unseen > this.cfg.blink && d > 8) { this.behind = Math.random() < 0.4; this.set('vanish'); this.skillCd = 7; audio.play('dark-blink', { at: this.pos, pitch: 0.5 }); }
    } else if (k === 'drowned') {
      if (d > 7 || this.unseen > 2.5) { this.set('sink'); this.skillCd = 8 + Math.random() * 4; audio.play('splash', { at: this.pos, pitch: 0.4, vol: 1.2 }); audio.play('gurgle', { at: this.pos, vol: 1.3 }); }
    } else if (k === 'party') {
      if (d > 6) { this.set('vanish'); this.skillCd = 11 + Math.random() * 5; audio.play('giggle', { at: this.pos, vol: 1.4 }); this.vfx.burst(this.center, new THREE.Color(1, 0.8, 0.3), 0.8); }
    } else if (k === 'crawler') {
      if (this.unseen > this.cfg.blink && d > 6) { this.set('vanish'); this.skillCd = 7; audio.play('bone-crack', { at: this.pos, vol: 1 }); }
    } else if (k === 'specimen') {
      if (d > 5 && d < 20 && this.clear(this.pos.clone().setY(this.pos.y + 1.8), feet.clone().setY(feet.y + 0.3), world.dynamicColliders)) { this.set('spit'); this.swipeHit = false; this.skillCd = 3.5 + Math.random() * 2; audio.play('growl', { at: this.pos, pitch: 0.5, vol: 1.2 }); }
    } else if (k === 'doorman') {
      if (d > 7 || this.unseen > 3) {
        const slot = this.nearestDoor();
        if (slot) { this.door = { slot, phase: 0 }; this.set('doorIn'); this.skillCd = 9 + Math.random() * 4; }
      }
    } else if (k === 'runner') {
      if (this.unseen > 4 && d > 14 && Math.random() < 0.02) { this.set('vanish'); this.skillCd = 10; }
    } else if (k === 'eyes') {
      // Close your eyes… it blinks, and it's somewhere else (often right behind you)
      // It TELEPORTS: the moment you look away… and sometimes even while you're watching
      if (this.unseen > this.cfg.blink && d > 6) { this.behind = Math.random() < 0.5; this.set('vanish'); this.skillCd = 2.2; audio.play('whisper', { at: this.pos, pitch: 0.5, vol: 1.3 }); }
      else if (seen && d > 4 && Math.random() < 0.025) { this.behind = Math.random() < 0.35; this.set('vanish'); this.skillCd = 2.2; audio.play('dark-blink', { at: this.pos, pitch: 0.4, vol: 1.2 }); }
    } else if (k === 'neighbor') {
      // It peeks round a house at you… then it's RIGHT behind you
      if (seen && d > 12 && d < 35 && Math.random() < 0.015) { this.set('stare'); this.skillCd = 7; audio.play('bone-crack', { at: this.pos, vol: 1.3 }); return; }
      if (this.unseen > this.cfg.blink && d > 8) { this.behind = Math.random() < 0.6; this.set('vanish'); this.skillCd = 7.5; audio.play('whisper', { at: this.pos, pitch: 0.6, vol: 1.2 }); }
    } else if (k === 'scarecrow') {
      // Slips back onto one of the scarecrow posts near you (which one is it?)
      if (this.unseen > this.cfg.blink && d > 10 && this.level.posts.length) { this.set('vanish'); this.skillCd = 9 + Math.random() * 3; }
      else if (!seen && d < 30 && Math.random() < 0.006) { this.rage = 3.5; this.skillCd = 6; audio.play('caw', { at: feet, vol: 1.4 }); this.hooks.toast('🐦 The crows have spotted you… it knows where you are!'); }
    } else if (k === 'nurse') {
      // The lights flicker… and every time they do, she's closer
      if (d > 7 && (this.hooks.dark() || this.unseen > this.cfg.blink)) {
        this.hooks.blackout(0.5);
        this.blinkTo(feet, cam.dir, 1, 2);
        this.skillCd = 5 + Math.random() * 3;
        audio.play('dark-blink', { at: this.pos, pitch: 0.8, vol: 1.2 });
        return;
      }
    } else if (k === 'doll') {
      if (this.unseen > this.cfg.blink && d > 8) { this.behind = Math.random() < 0.5; this.set('vanish'); this.skillCd = 8; audio.play('musicbox', { at: this.pos, vol: 1.3 }); }
    } else if (k === 'static') {
      // Into one TV… and out of another, right near you
      if (this.unseen > this.cfg.blink && d > 9 && this.level.tvs.length) { this.set('vanish'); this.skillCd = 8 + Math.random() * 3; audio.play('static', { at: this.pos, vol: 1.2 }); }
    } else if (k === 'tall') {
      // When its searchlight lands on you, it roars and speeds up
      if (seen && d < 40 && Math.random() < 0.01) { this.rage = 4; this.skillCd = 9; audio.play('shriek', { at: this.pos, pitch: 0.35, vol: 1.4 }); this.hooks.toast('🌾 It SEES you!'); }
    }
    void cam;
  }

  /** The Mannequin: frozen while anyone looks at it; fast and silent when nobody does. */
  private huntMannequin(dt: number, seen: boolean, d: number, active: boolean, feet: THREE.Vector3): number {
    const v = this.body.vel;
    if (seen) {
      if (this.state !== 'frozen') { this.set('frozen'); pose(this.rig, Math.random); if (d < 6) audio.play('bone-crack', { at: this.pos, vol: 0.9 }); }
      v.set(0, v.y, 0);
      // Stare at it too long and it spits porcelain shards at you (even frozen!)
      this.staredT += dt;
      this.atkCd -= dt;
      if (active && this.staredT > 3 && this.atkCd <= 0 && d < 22) {
        this.atkCd = 4 + Math.random() * 2;
        this.staredT = 0;
        const from = this.pos.clone().add(new THREE.Vector3(0, 1.85, 0));
        for (const spread of [-0.12, 0, 0.12]) {
          const aim = feet.clone().add(new THREE.Vector3(0, 0.3, 0)).sub(from).normalize().multiplyScalar(17).applyAxisAngle(new THREE.Vector3(0, 1, 0), spread);
          aim.y += 1.5;
          this.hooks.throwThing('shard', from, aim);
        }
        audio.play('shatter', { at: this.pos, vol: 1.2 });
        this.flash = 0.15;
      }
      return 0;
    }
    this.staredT = 0;
    if (this.state === 'frozen') this.set('hunt');
    if (active && d < this.cfg.reach) {
      // Nobody watching and it's right there: it strikes
      this.set('swipe');
      this.swipeHit = false;
      return 0;
    }
    const speed = active ? this.cfg.speed : 1;
    const target = d < 6 ? feet : this.nextWaypoint(feet);
    const dir = target.clone().sub(this.pos).setY(0);
    if (dir.lengthSq() > 0.01) dir.normalize();
    v.x = dir.x * speed;
    v.z = dir.z * speed;
    this.yaw = Math.atan2(dir.x, dir.z);
    this.stepT -= dt;
    if (this.stepT <= 0 && d < 20) { this.stepT = 0.4; audio.play('click', { at: this.pos, pitch: 0.5, vol: 0.4 }); }
    return speed;
  }

  private voice(): void {
    const k = this.kind;
    if (k === 'hollow') audio.play('whisper', { at: this.pos, vol: 1.2 });
    else if (k === 'drowned') audio.play('gurgle', { at: this.pos, vol: 1.1 });
    else if (k === 'party') audio.play('giggle', { at: this.pos, vol: 1.1 });
    else if (k === 'monitor') audio.play('whistle', { at: this.pos, pitch: 0.7, vol: 0.6 });
    else if (k === 'crawler') audio.play('bone-crack', { at: this.pos, vol: 1.2 });
    else if (k === 'specimen') audio.play('growl', { at: this.pos, pitch: 0.45, vol: 1 });
    else if (k === 'tall') audio.play('horn', { at: this.pos, pitch: 0.25, vol: 0.5 });
    else if (k === 'doorman') audio.play('knock', { at: this.pos, vol: 0.9 });
    else if (k === 'runner') audio.play('shriek', { at: this.pos, pitch: 0.45, vol: 0.4 });
    else if (k === 'eyes') audio.play(Math.random() < 0.5 ? 'whisper' : 'gurgle', { at: this.pos, pitch: 0.6, vol: 1.2 });
    else if (k === 'neighbor') audio.play(Math.random() < 0.5 ? 'bone-crack' : 'whisper', { at: this.pos, pitch: 0.7, vol: 1.2 });
    else if (k === 'scarecrow') audio.play('caw', { at: this.pos, pitch: 0.9, vol: 0.9 });
    else if (k === 'nurse') audio.play('whisper', { at: this.pos, pitch: 1.3, vol: 1.1 });
    else if (k === 'doll') audio.play(Math.random() < 0.5 ? 'giggle' : 'musicbox', { at: this.pos, pitch: 0.85, vol: 1.1 });
    else if (k === 'static') audio.play('static', { at: this.pos, pitch: 0.8, vol: 0.8 });
  }

  // ---- Puppets (guests) just follow what the host sends ----
  private updatePuppet(dt: number): void {
    const n = this.net;
    if (n) {
      const k = Math.min(1, dt * 12);
      const prev = this.pos.clone();
      if (this.pos.distanceTo(n.pos) > 8) this.pos.copy(n.pos); else this.pos.lerp(n.pos, k);
      this.body.vel.copy(this.pos.clone().sub(prev).divideScalar(Math.max(dt, 1e-3)));
      const dy = Math.atan2(Math.sin(n.yaw - this.yaw), Math.cos(n.yaw - this.yaw));
      this.yaw += dy * k;
    }
    if (this.state === 'dead') { this.deathT += dt; this.setOpacity(Math.max(0, 1 - this.deathT / 2.2)); this.rig.body.rotation.x = Math.min(1.4, this.deathT * 1.4); }
    else this.setOpacity(this.opacity + (this.targetOpacity - this.opacity) * Math.min(1, dt * 10));
    this.dropY = this.state === 'sink' ? -Math.min(1, this.stateT / 1.1) * 2.3 : this.state === 'rise' ? -(1 - Math.min(1, this.stateT / 1.3)) * 2.3 : this.state === 'drop' ? (1 - Math.min(1, this.stateT / 0.35) ** 2) * (this.level.def.h - 0.6) : 0;
    const me = this.hooks.camera().pos;
    const d = Math.hypot(me.x - this.pos.x, me.z - this.pos.z);
    const want = this.alive && this.solid ? Math.max(0, 1 - d / (this.kind === 'tall' ? 50 : 30)) : 0;
    this.dread += (want - this.dread) * Math.min(1, dt * 3);
    if (this.level.doors.length) this.level.pushDoors(this.pos, 2.2);
    if (this.kind === 'mannequin' && this.state === 'frozen' && this.stateT < dt * 1.5) pose(this.rig, Math.random);
  }

  // ---- Animation ----
  private animate(dt: number, spd: number): void {
    const r = this.rig;
    const frozen = this.state === 'frozen';
    const gait = this.t * (3 + spd * 1.2);
    const armUp = this.state === 'windup' ? Math.min(1, this.stateT / 0.3) : this.state === 'swipe' ? 1 - this.stateT / 0.3 : this.state === 'stomp' ? Math.min(1, this.stateT / 0.5)
      : this.state === 'cast' || this.state === 'throw' ? Math.min(1, this.stateT / 0.3) : this.state === 'slam' ? (this.stateT < 0.85 ? Math.min(1, this.stateT / 0.5) : 0)
        : this.state === 'sweep' ? (this.stateT < 1.2 ? Math.min(1, this.stateT / 0.6) : 0) : this.state === 'lunge' ? 0.6 : 0;
    const wantJaw = ['windup', 'swipe', 'surprise', 'spit', 'lunge', 'cast', 'throw', 'slam', 'sweep', 'pounce'].includes(this.state) ? 1 : this.state === 'stare' ? 0.8 : this.dread > 0.4 ? 0.35 + Math.sin(this.t * 13) * 0.08 : 0.05;
    this.jawOpen += (wantJaw - this.jawOpen) * Math.min(1, dt * 14);
    if (!frozen && this.kind !== 'mannequin') {
      if (this.kind !== 'crawler' && this.kind !== 'runner') {
        r.legs.forEach((l, i) => {
          const sw = Math.sin(gait + i * Math.PI) * Math.min(0.7, spd * 0.15);
          l.a.rotation.x = this.kind === 'tall' ? sw * 0.5 : sw;
          l.b.rotation.x = (this.kind === 'tall' ? 1 : -1) * Math.max(0, -Math.sin(gait + i * Math.PI)) * Math.min(0.9, spd * 0.2);
        });
        r.arms.forEach((a, i) => {
          const s = i === 0 ? -1 : 1;
          const swing = Math.sin(gait + i * Math.PI) * Math.min(0.45, spd * 0.08);
          a.a.rotation.x = -armUp * 2.5 + (this.state === 'swipe' ? this.stateT * 6 : swing) + (this.kind === 'drowned' ? -0.6 : 0);
          a.a.rotation.z = (this.kind === 'specimen' ? 0 : 0.08 * s) + armUp * 0.3 * s;
          a.b.rotation.x = -armUp * 0.4 - (this.kind === 'drowned' ? 0.3 : 0.1);
        });
      }
      r.head.rotation.x = 0;
      if (Math.random() < dt * 2.5) r.head.rotation.z = (Math.random() - 0.5) * 0.7;
    } else if (this.kind === 'mannequin' && !frozen && this.state !== 'emerge') {
      // Moving: a jerky, stop-motion lurch, limbs snapping between poses
      if (Math.random() < dt * 8) pose(r, Math.random);
    }
    if (r.jaw && this.kind !== 'crawler' && this.kind !== 'specimen' && this.kind !== 'doorman') {
      if (this.kind === 'drowned') r.jaw.scale.setScalar(1 + this.jawOpen * 0.8);
      else r.jaw.rotation.x = this.jawOpen * (this.kind === 'runner' ? 0.9 : 1.1);
    }
    // Glitching: it jitters in place, worse the closer it is (but never while frozen)
    this.glitchT -= dt;
    if (!frozen && this.glitchT <= 0 && this.alive && Math.random() < dt * (0.5 + this.dread * 8)) {
      this.glitchT = 0.04 + Math.random() * 0.08;
      r.body.position.x = (Math.random() - 0.5) * 0.35;
      r.body.position.z = (Math.random() - 0.5) * 0.35;
    } else if (this.glitchT <= 0) { r.body.position.x = 0; r.body.position.z = 0; }
    r.body.position.y = (frozen ? 0 : Math.abs(Math.sin(gait)) * Math.min(0.08, spd * 0.02)) + this.dropY;
    if (this.state !== 'dead') {
      const hunch = this.kind === 'hollow' ? 0.25 : this.kind === 'drowned' ? 0.35 : this.kind === 'party' ? 0.1 : this.kind === 'monitor' ? 0.15 : this.kind === 'nurse' ? 0.3 : this.kind === 'neighbor' ? 0.18 : 0;
      r.body.rotation.x = this.state === 'windup' ? hunch - 0.2 : hunch;
    }
    r.extra?.({ t: this.t, dt, speed: spd, gait, state: this.state, stateT: this.stateT, armUp, jaw: this.jawOpen, dread: this.dread, lit: this.lit });
    const flashing = this.flash > 0;
    for (const m of this.mats) {
      const e = (m as THREE.MeshStandardMaterial).emissive;
      if (!e || this.kind === 'runner' || this.kind === 'specimen') continue;
      if (flashing) e.setRGB(0.9, 0.15, 0); else if (m.userData.e0 === undefined) m.userData.e0 = e.getHex(); else e.setHex(m.userData.e0 as number);
    }
    // Eyes burn red-hot as it closes in
    const red = Math.min(1, this.dread * 1.3 + (this.rage > 0 ? 0.5 : 0));
    for (const m of r.eyes) {
      if (m.userData.c0 === undefined) m.userData.c0 = m.color.clone();
      const c0 = m.userData.c0 as THREE.Color;
      m.color.setRGB(c0.r + red * 3, c0.g * (1 - red * 0.8), c0.b * (1 - red * 0.8));
    }
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    const c = this.collider;
    c.x = this.pos.x; c.z = this.pos.z; c.minY = this.pos.y + Math.min(0, this.dropY); c.maxY = this.pos.y + this.rig.height;
    c.disabled = !this.solid || !this.alive;
  }

  // ---- Finding the way and picking where to show up ----

  private nextWaypoint(target: THREE.Vector3): THREE.Vector3 {
    const L = this.level, o = L.origin, m = L.map;
    const me = m.cellOf(this.pos.x, this.pos.z, o.x, o.z), them = m.cellOf(target.x, target.z, o.x, o.z);
    if (!me || !them) return target;
    const key = them[0] * 1000 + them[1];
    if (!this.path || this.path.to !== key) this.path = { to: key, dist: m.distancesFrom(them[0], them[1]) };
    if (me[0] === them[0] && me[1] === them[1]) return target;
    const step = m.stepToward(me[0], me[1], this.path.dist);
    if (!step) return target;
    const door = m.edgeMid(me[0], me[1], step[0], step[1], o.x, o.z, this.pos.y);
    const axisX = step[0] !== me[0];
    const off = axisX ? Math.abs(this.pos.z - door.z) : Math.abs(this.pos.x - door.x);
    if (off > 0.8) return axisX ? new THREE.Vector3(door.x - (step[0] - me[0]) * 1.5, door.y, door.z) : new THREE.Vector3(door.x, door.y, door.z - (step[1] - me[1]) * 1.5);
    return m.center(step[0], step[1], o.x, o.z, this.pos.y);
  }

  /** Reappear some rooms away from the player, where they're not looking. */
  private blinkTo(target: THREE.Vector3, camDir: THREE.Vector3, lo: number, hi: number): void {
    const L = this.level, o = L.origin, m = L.map;
    const them = m.cellOf(target.x, target.z, o.x, o.z);
    if (!them) return;
    const dist = m.distancesFrom(them[0], them[1]);
    const flat = camDir.clone().setY(0).normalize();
    const options: THREE.Vector3[] = [];
    for (let i = 0; i < dist.length; i++) {
      if (dist[i] < lo || dist[i] > hi) continue;
      const c = m.center(Math.floor(i / m.n), i % m.n, o.x, o.z, o.y);
      if (c.clone().sub(target).setY(0).normalize().dot(flat) < 0.2) options.push(c);
    }
    if (!options.length) return;
    this.pos.copy(options[Math.floor(Math.random() * options.length)]);
    this.body.vel.set(0, 0, 0);
    this.path = null;
  }

  /** Right behind the player (a jump scare), if there's room. */
  private placeBehind(target: THREE.Vector3, cam: { dir: THREE.Vector3 }, cols: readonly Collider[], dist0: number): boolean {
    const back = cam.dir.clone().setY(0).normalize().multiplyScalar(-1);
    for (const dist of [dist0, dist0 * 0.8, dist0 * 1.25]) {
      const at = target.clone().addScaledVector(back, dist);
      at.y = this.level.origin.y;
      if (!this.level.map.cellOf(at.x, at.z, this.level.origin.x, this.level.origin.z)) continue;
      if (!this.clear(target.clone().setY(target.y + 0.5), at.clone().setY(at.y + 0.5), cols)) continue;
      this.pos.copy(at);
      this.body.vel.set(0, 0, 0);
      this.yaw = Math.atan2(target.x - at.x, target.z - at.z);
      return true;
    }
    return false;
  }

  /** Right in FRONT of the player (SURPRISE!). */
  private placeInFront(target: THREE.Vector3, cam: { dir: THREE.Vector3 }, cols: readonly Collider[]): boolean {
    const fwd = cam.dir.clone().setY(0).normalize();
    for (const dist of [3.4, 2.8, 4.2]) {
      const at = target.clone().addScaledVector(fwd, dist);
      at.y = this.level.origin.y;
      if (!this.level.map.cellOf(at.x, at.z, this.level.origin.x, this.level.origin.z)) continue;
      if (!this.clear(target.clone().setY(target.y + 0.5), at.clone().setY(at.y + 0.5), cols)) continue;
      this.pos.copy(at);
      this.body.vel.set(0, 0, 0);
      this.yaw = Math.atan2(target.x - at.x, target.z - at.z);
      return true;
    }
    return false;
  }

  /** The Drowned surfaces: in a pool near you if there is one, else straight up through the floor. */
  private rise(target: THREE.Vector3, cam: { pos: THREE.Vector3; dir: THREE.Vector3 }): void {
    const L = this.level;
    const flat = cam.dir.clone().setY(0).normalize();
    let best: THREE.Vector3 | null = null, bs = -Infinity;
    for (const p of L.pools) {
      const d = Math.hypot(p.x - target.x, p.z - target.z);
      if (d < 4 || d > 16) continue;
      const s = -Math.abs(d - 8) + p.clone().sub(target).setY(0).normalize().dot(flat) * 4 + Math.random() * 2;
      if (s > bs) { bs = s; best = p; }
    }
    if (best) { this.pos.set(best.x, L.origin.y, best.z); this.body.vel.set(0, 0, 0); this.path = null; }
    else this.blinkTo(target, cam.dir.clone().multiplyScalar(-1), 1, 3);
    this.yaw = Math.atan2(target.x - this.pos.x, target.z - this.pos.z);
  }

  private nearestDoor(): DoorSlot | null {
    let best: DoorSlot | null = null, bd = 14;
    for (const s of this.level.doors) {
      if (!s.fake) continue;
      const d = Math.hypot(s.pos.x - this.pos.x, s.pos.z - this.pos.z);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  /** Out of another door, near the player (one they can see, if possible). */
  private pickDoor(target: THREE.Vector3, cam: { pos: THREE.Vector3; dir: THREE.Vector3 }, cols: readonly Collider[]): DoorSlot | null {
    let best: DoorSlot | null = null, bs = -Infinity;
    for (const s of this.level.doors) {
      if (!s.fake) continue;
      const d = Math.hypot(s.pos.x - target.x, s.pos.z - target.z);
      if (d < 4 || d > 18) continue;
      const mouth = s.pos.clone().addScaledVector(s.normal, 0.3).setY(this.level.origin.y + 1.6);
      const facing = s.normal.dot(cam.pos.clone().sub(s.pos).setY(0)) > 0;
      const vis = facing && mouth.clone().sub(cam.pos).normalize().dot(cam.dir) > 0.5 && this.clear(cam.pos, mouth, cols);
      const score = (vis ? 8 : 0) - Math.abs(d - 8) * 0.4 + Math.random() * 3;
      if (score > bs) { bs = score; best = s; }
    }
    return best;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((x) => {
      const m = x as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    for (const m of this.mats) { for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose(); m.dispose(); }
  }
}

/** Just the model of a monster (for the dev preview page). */
export function entityModel(kind: EntityKind): { root: THREE.Group; height: number; animate(t: number): void } {
  const r = BUILD[kind]();
  if (kind === 'mannequin') pose(r, Math.random);
  return {
    root: r.root, height: r.height,
    animate: (t) => r.extra?.({ t, dt: 0.016, speed: 0, gait: t * 3, state: 'hunt', stateT: 1, armUp: 0, jaw: 0.6, dread: 0.6, lit: false }),
  };
}
