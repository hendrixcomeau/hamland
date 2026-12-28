import * as THREE from 'three';
import type { Body, Box, Collider } from '../game/Physics';
import { Kit } from './Kit';
import { box as colBox } from '../game/Physics';

/**
 * 🏁 The Treelands Obby: an obstacle course in the air off the east side of the deck.
 * Leaf pads to hop across, platforms that slide side to side, planks that crumble under you,
 * bouncy mushrooms, and skinny branches; then (past checkpoint 4) the hard half: tiny stepping
 * stones, fast sliders, blocks that blink out of existence and a high beam run to a golden finish.
 * It gets harder the further you go.
 * Fall off and you're back at your last checkpoint flag.
 *
 * All positions are relative to the Treelands deck (`origin`).
 */

export type ObbyEvent =
  | { kind: 'start' }
  | { kind: 'checkpoint'; n: number }
  | { kind: 'finish'; time: number }
  | { kind: 'bounce' }
  | { kind: 'crumble' };

interface Mover { mesh: THREE.Object3D; col: Box; base: THREE.Vector3; half: number; amp: number; speed: number; ph: number; axis?: 'x' | 'z' }
/** A block that blinks out of existence for a moment, over and over (it flashes first to warn you). */
interface Blinker { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; col: Box; period: number; ph: number }
interface Crumble { mesh: THREE.Mesh; col: Box; base: THREE.Vector3; half: number; top: number; t: number; state: 'ok' | 'shake' | 'gone'; delay?: number }
interface Pad { x: number; z: number; top: number; r: number }
interface Zone { x0: number; x1: number; z0: number; z1: number; top: number }

function label(text: string, w = 2.4, bg = '#6a4424', fg = '#ffe9b0'): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const x = c.getContext('2d')!;
  x.fillStyle = bg; x.fillRect(0, 0, 512, 128);
  x.fillStyle = fg; x.font = 'bold 54px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 256, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide }));
}

export class Obby {
  readonly root = new THREE.Group();
  private readonly movers: Mover[] = [];
  private readonly blinkers: Blinker[] = [];
  private readonly crumbles: Crumble[] = [];
  private readonly mushrooms: Pad[] = [];
  private readonly checkpoints: { zone: Zone; flag: THREE.MeshStandardMaterial; spawn: THREE.Vector3 }[] = [];
  private readonly startZone: Zone;
  private readonly firstPad: Zone;
  private readonly finish: Zone;
  private readonly spinners: THREE.Object3D[] = [];
  private t = 0;
  /** -1: not on the course. 0: at the start. 1..n: last checkpoint reached. */
  private cp = -1;
  private running = false;
  private runT = 0;
  private done = false;
  /** Your own flag (R on the course): fall off and you come back here instead of the last checkpoint. */
  private myFlag: THREE.Vector3 | null = null;
  private readonly flagMesh: THREE.Group;
  private readonly flagCloth: THREE.Mesh;

  constructor(parent: THREE.Object3D, private readonly cols: Collider[], private readonly origin: THREE.Vector3) {
    parent.add(this.root);
    const O = origin;
    const k = new Kit(O.x, O.y, O.z);
    // Your own placeable flag: a little pole with a waving blue pennant
    this.flagMesh = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.4, 6), new THREE.MeshStandardMaterial({ color: 0xeeeeee, metalness: 0.5, roughness: 0.4 }));
    pole.position.y = 0.7;
    this.flagMesh.add(pole);
    const cloth = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.6, -0.18, 0), new THREE.Vector3(0, -0.38, 0)]);
    cloth.computeVertexNormals();
    this.flagCloth = new THREE.Mesh(cloth, new THREE.MeshStandardMaterial({ color: 0x3a8aff, emissive: 0x0a2a6a, emissiveIntensity: 0.6, side: THREE.DoubleSide }));
    this.flagCloth.position.set(0.03, 1.38, 0);
    this.flagMesh.add(this.flagCloth);
    this.flagMesh.visible = false;
    this.root.add(this.flagMesh);
    const std = (c: number, rough = 0.8, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, ...extra });
    const wood = std(0x9a6b3e), dark = std(0x6b4a2e, 1), leaf = std(0x4f9a34, 0.9, { emissive: 0x1a3a10, emissiveIntensity: 0.3 }), gold = std(0xffc83a, 0.3, { metalness: 0.7, emissive: 0x5a3a00, emissiveIntensity: 0.4 });
    const pad = (x: number, y: number, z: number, hx: number, hz: number, m: THREE.Material) => k.box(x - hx, y - 0.3, z - hz, x + hx, y, z + hz, m, { surface: 'wood' });
    const zoneOf = (x: number, y: number, z: number, hx: number, hz: number): Zone => ({ x0: O.x + x - hx, x1: O.x + x + hx, z0: O.z + z - hz, z1: O.z + z + hz, top: O.y + y });

    // ---- Start: a pad just past a gap in the deck railing ----
    pad(44.5, 0, -0.5, 1.6, 2, wood);
    this.startZone = zoneOf(44.5, 0, -0.5, 1.6, 2);
    const s = label('🏁 OBBY: START', 2.6, '#2a6a2a', '#ffffff');
    s.position.set(O.x + 44.5, O.y + 2.2, O.z - 2.6);
    this.root.add(s);
    for (const dx of [-1.1, 1.1]) k.box(44.5 + dx - 0.06, 0, -2.66, 44.5 + dx + 0.06, 2.5, -2.54, dark, { collide: false });

    // ---- 1. Leaf hop: floating leaf pads, zig-zagging up ----
    let first: Zone | null = null;
    // 9 pads with small gaps and a bit of zig-zag: a warm-up, but you still have to jump
    for (let i = 0; i < 9; i++) {
      const x = 47.6 + i * 2.1, y = 0.3 + i * 0.3, z = -0.5 + (i % 2 ? 0.8 : -0.8);
      k.cyl(x, z, 0.95, y - 0.25, y, leaf, { seg: 14, surface: 'plant' });
      const vein = new THREE.CylinderGeometry(0.02, 0.02, 1.5, 4);
      vein.rotateZ(Math.PI / 2);
      vein.translate(x, y + 0.01, z);
      k.add(vein, dark);
      if (!first) first = zoneOf(x, y, z, 0.95, 0.95);
    }
    this.firstPad = first!;
    this.addCheckpoint(k, wood, 67, 2.7, -0.5, '1');

    // ---- 2. Sliding platforms: they move side to side ----
    const slideM = std(0xc8783a, 0.7);
    for (let i = 0; i < 4; i++) {
      const x = 70.6 + i * 2.6, y = 2.9 + i * 0.12, z = -0.5;
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.3, 1.6), slideM);
      m.castShadow = true;
      const arrow = label('⇆', 0.6, '#c8783a', '#ffffff');
      arrow.rotation.x = -Math.PI / 2;
      arrow.position.y = 0.16;
      arrow.scale.set(1, 4, 1);
      m.add(arrow);
      this.root.add(m);
      const col: Box = { kind: 'box', minX: 0, maxX: 0, minY: O.y + y - 0.3, maxY: O.y + y, minZ: 0, maxZ: 0, surface: 'wood' };
      this.cols.push(col);
      this.movers.push({ mesh: m, col, base: new THREE.Vector3(O.x + x, O.y + y - 0.15, O.z + z), half: 0.8, amp: 1.6, speed: 0.9 + i * 0.15, ph: i * 1.6 });
    }

    // ---- 3. Crumbling planks: they fall away a moment after you step on them ----
    pad(81.0, 3.6, -0.5, 1.4, 1.4, wood);
    const crackM = std(0xd8a878, 0.9);
    // 8 planks; the last one sits centred and a little higher so the hop up to checkpoint 2 is a short one
    for (let i = 0; i < 8; i++) {
      const last = i === 7;
      const x = last ? 81.0 : 81.0 + (i % 2 ? 0.7 : -0.7), y = last ? 3.9 : 3.7, z = -3.0 - i * 1.85;
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.22, 1.3), crackM);
      m.position.set(O.x + x, O.y + y - 0.11, O.z + z);
      m.castShadow = true;
      this.root.add(m);
      const col: Box = { kind: 'box', minX: O.x + x - 0.65, maxX: O.x + x + 0.65, minY: O.y + y - 0.22, maxY: O.y + y, minZ: O.z + z - 0.65, maxZ: O.z + z + 0.65, surface: 'wood' };
      this.cols.push(col);
      this.crumbles.push({ mesh: m, col, base: m.position.clone(), half: 0.65, top: O.y + y, t: 0, state: 'ok' });
    }
    this.addCheckpoint(k, wood, 81.0, 4.0, -19.2, '2');

    // ---- 4. Bouncy mushrooms up to higher and higher ledges ----
    const cap = std(0xd83a2a, 0.5), stem = std(0xf0e8d8, 0.8), dot = std(0xffffff, 0.6);
    const mushroom = (x: number, y: number, z: number) => {
      k.cyl(x, z, 0.18, y, y + 0.35, stem, { seg: 10, collide: false });
      const g = new THREE.SphereGeometry(0.7, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
      g.scale(1, 0.55, 1);
      g.translate(x, y + 0.35, z);
      k.add(g, cap);
      for (let q = 0; q < 6; q++) { const a = q / 6 * Math.PI * 2; const d = new THREE.SphereGeometry(0.09, 6, 4); d.translate(x + Math.cos(a) * 0.4, y + 0.6, z + Math.sin(a) * 0.4); k.add(d, dot); }
      this.cols.push({ kind: 'cyl', x: O.x + x, z: O.z + z, r: 0.7, minY: O.y + y, maxY: O.y + y + 0.6, surface: 'fungus' });
      this.mushrooms.push({ x: O.x + x, z: O.z + z, top: O.y + y + 0.6, r: 0.75 });
    };
    mushroom(77.7, 4.0, -19.2);
    pad(74.1, 6.8, -19.2, 1.1, 1.1, wood);
    mushroom(74.1, 6.8, -19.2);
    pad(70.5, 9.6, -19.2, 1.1, 1.1, wood);
    mushroom(70.5, 9.6, -19.2);
    this.addCheckpoint(k, wood, 66.7, 12.4, -19.2, '3');

    // ---- 5. Tightrope branches: skinny, twisting, high up ----
    k.box(56.9, 12.1, -19.4, 65.2, 12.4, -19.0, dark, { surface: 'wood' });
    k.box(56.7, 12.1, -19.4, 57.1, 12.4, -11.0, dark, { surface: 'wood' });
    k.box(56.5, 12.0, -11.4, 58.7, 12.4, -10.0, wood, { surface: 'wood' });
    k.box(58.7, 12.4, -10.9, 63.5, 12.7, -10.5, dark, { surface: 'wood' });
    // A spinning ring to jump through at the end (just for show)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.07, 8, 24), gold);
    ring.position.set(O.x + 61.1, O.y + 13.6, O.z - 10.7);
    this.root.add(ring);
    this.spinners.push(ring);

    this.addCheckpoint(k, wood, 65.5, 12.75, -10.7, '4');

    // ======== The hard half: it gets harder the further you go ========
    const stone = std(0x9a9a8a, 0.9), fast = std(0xd84a3a, 0.6), ghost = std(0x7ad8ff, 0.4, { emissive: 0x1a6a9a, emissiveIntensity: 0.5, transparent: true, opacity: 0.85 }), beamM = std(0x4a3420, 0.9);

    // ---- 6. Stepping stones: small, with the gaps getting wider and each one a little higher (east) ----
    let x = 67, y = 12.75;
    for (let i = 0; i < 8; i++) {
      x += 1.35 + i * 0.08;
      y += 0.25;
      const z = -10.7 + (i % 2 ? 0.6 : -0.6);
      pad(x + 0.55, y, z, 0.55, 0.55, stone);
      x += 1.1;
    }
    const cp5x = x + 1.0 + 1.5;
    this.addCheckpoint(k, wood, cp5x, y + 0.25, -10.7, '5');
    y += 0.25;

    // ---- 7. Fast sliders: smaller and quicker than the first ones, sliding across your path (north) ----
    let z = -12.2;
    for (let i = 0; i < 5; i++) {
      z -= 1.5 + 0.6;
      y += 0.1;
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.3, 1.2), fast);
      m.castShadow = true;
      const arrow = label('⇆', 0.5, '#d84a3a', '#ffffff');
      arrow.position.y = 0.45;
      m.add(arrow);
      this.root.add(m);
      const col: Box = { kind: 'box', minX: 0, maxX: 0, minY: O.y + y - 0.3, maxY: O.y + y, minZ: 0, maxZ: 0, surface: 'wood' };
      this.cols.push(col);
      this.movers.push({ mesh: m, col, base: new THREE.Vector3(O.x + cp5x, O.y + y - 0.15, O.z + z), half: 0.6, amp: 2.0, speed: 1.3 + i * 0.12, ph: i * 1.9, axis: 'x' });
      z -= 0.6;
    }
    const cp6z = z - 1.4 - 1.5;
    this.addCheckpoint(k, wood, cp5x, y + 0.1, cp6z, '6');
    y += 0.1;

    // ---- 8. Blink blocks: they vanish for a moment, over and over. Watch for the flash! (west) ----
    x = cp5x - 1.5;
    for (let i = 0; i < 6; i++) {
      x -= 1.6 + i * 0.06;
      y += 0.2;
      const cx = x - 0.55;
      const mat = ghost.clone() as THREE.MeshStandardMaterial;
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.3, 1.1), mat);
      m.position.set(O.x + cx, O.y + y - 0.15, O.z + cp6z);
      this.root.add(m);
      const col: Box = { kind: 'box', minX: O.x + cx - 0.55, maxX: O.x + cx + 0.55, minY: O.y + y - 0.3, maxY: O.y + y, minZ: O.z + cp6z - 0.55, maxZ: O.z + cp6z + 0.55, surface: 'wood' };
      this.cols.push(col);
      // A wave that travels the SAME way you go: the block behind you vanishes first and the one
      // ahead stays solid, so if you keep hopping along you're always riding just ahead of it
      this.blinkers.push({ mesh: m, mat, col, period: 3.4, ph: -i * 0.75 });
      x -= 1.1;
    }
    const cp7x = x - 1.2 - 1.5;
    this.addCheckpoint(k, wood, cp7x, y + 0.2, cp6z, '7');
    y += 0.2;

    // ---- 9. The beam run: skinny beams with big gaps between them, higher and higher (west) ----
    x = cp7x - 1.5;
    for (let i = 0; i < 5; i++) {
      x -= 1.5 + i * 0.12;
      y += 0.3;
      const zc = cp6z + (i % 2 ? 0.5 : -0.5);
      k.box(x - 2.4, y - 0.3, zc - 0.17, x, y, zc + 0.17, beamM, { surface: 'wood' });
      x -= 2.4;
    }
    const cp8x = x - 1.2 - 1.5;
    this.addCheckpoint(k, wood, cp8x, y + 0.3, cp6z, '8');
    y += 0.3;

    // ======== The EXTRA-long part: even harder ========
    // ---- 10. Quick-crumble planks: smaller, and they drop almost straight away (south) ----
    const quickM = std(0xc86848, 0.9);
    z = cp6z - 1.5;
    for (let i = 0; i < 7; i++) {
      z -= 1.4;
      const px = cp8x + (i % 2 ? 0.5 : -0.5), pz = z - 0.5;
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.2, 1.0), quickM);
      m.position.set(O.x + px, O.y + y - 0.1, O.z + pz);
      m.castShadow = true;
      this.root.add(m);
      const col: Box = { kind: 'box', minX: O.x + px - 0.5, maxX: O.x + px + 0.5, minY: O.y + y - 0.2, maxY: O.y + y, minZ: O.z + pz - 0.5, maxZ: O.z + pz + 0.5, surface: 'wood' };
      this.cols.push(col);
      this.crumbles.push({ mesh: m, col, base: m.position.clone(), half: 0.5, top: O.y + y, t: 0, state: 'ok', delay: 0.35 });
      z -= 1.0;
    }
    const cp9z = z - 1.2 - 1.5;
    this.addCheckpoint(k, wood, cp8x, y + 0.2, cp9z, '9');
    y += 0.2;

    // ---- 11. Mushroom bounce chain: bounce from cap to cap, you can't stop! (east) ----
    let mx = cp8x + 1.5 + 0.75;
    // (spaced so that holding forward at a walk carries you cap to cap; sprinting overshoots!)
    for (let i = 0; i < 6; i++) {
      mushroom(mx, y - 0.6, cp9z + (i % 2 ? 0.3 : -0.3));
      mx += 3.7;
    }
    mx -= 3.7;
    const cp10x = mx + 0.7 + 1.6 + 1.5, cp10y = y + 2.0;
    this.addCheckpoint(k, wood, cp10x, cp10y, cp9z, '10');
    y = cp10y;

    // ---- 12. Tiny pillars: small tops, bigger gaps, higher every time (east) ----
    const pillarM = std(0x8a8a7a, 0.9);
    x = cp10x + 1.5;
    for (let i = 0; i < 8; i++) {
      x += 1.3 + i * 0.06;
      y += 0.35;
      const zc = cp9z + (i % 2 ? 0.55 : -0.55);
      k.box(x, y - 2.5, zc - 0.35, x + 0.7, y, zc + 0.35, pillarM, { surface: 'stone' });
      x += 0.7;
    }
    const cp11x = x + 1.2 + 1.5;
    this.addCheckpoint(k, wood, cp11x, y + 0.2, cp9z, '11');
    y += 0.2;

    // ---- 13. Fast blink blocks, climbing to the finish (north) ----
    z = cp9z + 1.5;
    for (let i = 0; i < 6; i++) {
      z += 1.55;
      y += 0.2;
      const cz = z + 0.5;
      const mat = ghost.clone() as THREE.MeshStandardMaterial;
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.3, 1.0), mat);
      m.position.set(O.x + cp11x, O.y + y - 0.15, O.z + cz);
      this.root.add(m);
      const col: Box = { kind: 'box', minX: O.x + cp11x - 0.5, maxX: O.x + cp11x + 0.5, minY: O.y + y - 0.3, maxY: O.y + y, minZ: O.z + cz - 0.5, maxZ: O.z + cz + 0.5, surface: 'wood' };
      this.cols.push(col);
      // (the same kind of wave as before, travelling your way, just quicker)
      this.blinkers.push({ mesh: m, mat, col, period: 2.8, ph: -i * 0.6 });
      z += 1.0;
    }
    const cp12z = z + 1.2 + 1.5;
    this.addCheckpoint(k, wood, cp11x, y + 0.3, cp12z, '12');
    y += 0.3;

    // ======== The SUPER part: way up high (fall and you go back to your last checkpoint) ========
    // ---- 14. Cross-sliders: small platforms sliding back and forth across your path (west) ----
    const crossM = std(0x8a4ad8, 0.6);
    x = cp11x - 1.5;
    for (let i = 0; i < 6; i++) {
      x -= 1.3;
      y += 0.15;
      const cx = x - 0.55;
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.3, 1.1), crossM);
      m.castShadow = true;
      const arrow = label('⇅', 0.5, '#8a4ad8', '#ffffff');
      arrow.position.y = 0.45;
      m.add(arrow);
      this.root.add(m);
      const col: Box = { kind: 'box', minX: 0, maxX: 0, minY: O.y + y - 0.3, maxY: O.y + y, minZ: 0, maxZ: 0, surface: 'wood' };
      this.cols.push(col);
      this.movers.push({ mesh: m, col, base: new THREE.Vector3(O.x + cx, O.y + y - 0.15, O.z + cp12z), half: 0.55, amp: 1.6, speed: 1.5 + i * 0.1, ph: i * 1.7, axis: 'z' });
      x -= 1.1;
    }
    const cp13x = x - 1.2 - 1.5;
    this.addCheckpoint(k, wood, cp13x, y + 0.15, cp12z, '13');
    y += 0.15;

    // ---- 15. Crumbling stepping stones: little ones, with gaps, and they don't wait around (west) ----
    x = cp13x - 1.5;
    for (let i = 0; i < 6; i++) {
      x -= 1.3 + i * 0.04;
      y += 0.2;
      const px = x - 0.4, pz = cp12z + (i % 2 ? 0.5 : -0.5);
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.2, 0.8), quickM);
      m.position.set(O.x + px, O.y + y - 0.1, O.z + pz);
      m.castShadow = true;
      this.root.add(m);
      const col: Box = { kind: 'box', minX: O.x + px - 0.4, maxX: O.x + px + 0.4, minY: O.y + y - 0.2, maxY: O.y + y, minZ: O.z + pz - 0.4, maxZ: O.z + pz + 0.4, surface: 'wood' };
      this.cols.push(col);
      this.crumbles.push({ mesh: m, col, base: m.position.clone(), half: 0.4, top: O.y + y, t: 0, state: 'ok', delay: 0.45 });
      x -= 0.8;
    }
    const cp14x = x - 1.2 - 1.5;
    this.addCheckpoint(k, wood, cp14x, y + 0.2, cp12z, '14');
    y += 0.2;

    // ---- 16. Tiny blink blocks, quickest of all (north) ----
    z = cp12z + 1.5;
    for (let i = 0; i < 6; i++) {
      z += 1.45;
      y += 0.2;
      const cz = z + 0.425;
      const mat = ghost.clone() as THREE.MeshStandardMaterial;
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.3, 0.85), mat);
      m.position.set(O.x + cp14x, O.y + y - 0.15, O.z + cz);
      this.root.add(m);
      const col: Box = { kind: 'box', minX: O.x + cp14x - 0.425, maxX: O.x + cp14x + 0.425, minY: O.y + y - 0.3, maxY: O.y + y, minZ: O.z + cz - 0.425, maxZ: O.z + cz + 0.425, surface: 'wood' };
      this.cols.push(col);
      this.blinkers.push({ mesh: m, mat, col, period: 2.6, ph: -i * 0.55 });
      z += 0.85;
    }
    const cp15z = z + 1.2 + 1.5;
    this.addCheckpoint(k, wood, cp14x, y + 0.2, cp15z, '15');
    y += 0.2;

    // ---- 17. The final climb: skinny pillars, each one higher (east) ----
    x = cp14x + 1.5;
    for (let i = 0; i < 7; i++) {
      x += 1.25 + i * 0.05;
      y += 0.4;
      const zc = cp15z + (i % 2 ? 0.5 : -0.5);
      k.box(x, y - 2.5, zc - 0.3, x + 0.6, y, zc + 0.3, pillarM, { surface: 'stone' });
      x += 0.6;
    }
    const fx = x + 1.2 + 2, fy = y + 0.3, fz = cp15z;

    // ---- Finish: a golden platform with a trophy ----
    k.box(fx - 2, fy - 0.35, fz - 2, fx + 2, fy, fz + 2, gold, { surface: 'metal' });
    this.finish = zoneOf(fx, fy, fz, 2, 2);
    const cup = new THREE.Group();
    const c1 = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.12, 0.5, 16), gold); c1.position.y = 0.55; cup.add(c1);
    const c2 = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.3, 8), gold); c2.position.y = 0.15; cup.add(c2);
    const c3 = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.06, 0.4), gold); c3.position.y = 0.03; cup.add(c3);
    cup.position.set(O.x + fx - 1.3, O.y + fy, O.z + fz - 1.3);
    this.root.add(cup);
    this.spinners.push(cup);
    const f = label('🏆 FINISH!', 2.6, '#a07a10', '#ffffff');
    f.position.set(O.x + fx, O.y + fy + 2.3, O.z + fz - 2.05);
    this.root.add(f);
    for (const dx of [-1.2, 1.2]) k.box(fx + dx - 0.06, fy, fz - 2.1, fx + dx + 0.06, fy + 2.55, fz - 2.0, dark, { collide: false });

    const built = new THREE.Group();
    k.build(built);
    this.root.add(built);
    this.cols.push(...k.colliders);
  }

  private addCheckpoint(k: Kit, wood: THREE.Material, x: number, y: number, z: number, name: string): void {
    const O = this.origin;
    k.box(x - 1.5, y - 0.3, z - 1.5, x + 1.5, y, z + 1.5, wood, { surface: 'wood' });
    k.box(x + 1.2, y, z - 1.25, x + 1.3, y + 2.2, z - 1.15, new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.6, roughness: 0.3 }), { collide: false });
    const flagM = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.7, side: THREE.DoubleSide, emissive: 0x000000 });
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.5), flagM);
    flag.position.set(O.x + x + 1.65, O.y + y + 1.9, O.z + z - 1.2);
    this.root.add(flag);
    const l = label(`✔ CHECKPOINT ${name}`, 1.8, '#3a3a3a', '#ffffff');
    l.position.set(O.x + x, O.y + y + 1.2, O.z + z - 1.5);
    this.root.add(l);
    this.checkpoints.push({ zone: { x0: O.x + x - 1.5, x1: O.x + x + 1.5, z0: O.z + z - 1.5, z1: O.z + z + 1.5, top: O.y + y }, flag: flagM, spawn: new THREE.Vector3(O.x + x, O.y + y + 0.05, O.z + z) });
  }

  private on(z: Zone, p: THREE.Vector3, grounded: boolean): boolean {
    return grounded && p.x > z.x0 && p.x < z.x1 && p.z > z.z0 && p.z < z.z1 && Math.abs(p.y - z.top) < 0.25;
  }

  /** Is this point over the obby (no grappling hook here: you have to jump it)? */
  inArea(p: THREE.Vector3): boolean {
    const O = this.origin;
    return p.x > O.x + 42.6 && p.x < O.x + 98 && p.z > O.z - 54 && p.z < O.z + 6 && p.y > O.y - 30;
  }

  /**
   * Plant your own flag where you're standing. Fall off and you come back to it.
   * Not on something that moves or crumbles away (you'd respawn in mid-air).
   */
  placeFlag(body: Body): 'ok' | 'notOn' | 'air' | 'unsafe' {
    const p = body.pos;
    if (this.cp < 0 || this.done || !this.inArea(p)) return 'notOn';
    if (!body.grounded) return 'air';
    const onBox = (c: Box) => p.x > c.minX - 0.3 && p.x < c.maxX + 0.3 && p.z > c.minZ - 0.3 && p.z < c.maxZ + 0.3 && Math.abs(p.y - c.maxY) < 0.4;
    if (this.movers.some((m) => onBox(m.col)) || this.crumbles.some((c) => onBox(c.col)) || this.blinkers.some((b) => onBox(b.col))) return 'unsafe';
    if (this.mushrooms.some((m) => Math.hypot(p.x - m.x, p.z - m.z) < m.r + 0.2 && Math.abs(p.y - m.top) < 0.5)) return 'unsafe';
    this.myFlag = p.clone().add(new THREE.Vector3(0, 0.05, 0));
    this.flagMesh.position.copy(p);
    this.flagMesh.visible = true;
    return 'ok';
  }

  get hasFlag(): boolean {
    return !!this.myFlag;
  }

  /** Way up in the SUPER part and fell onto the course far below? That counts as falling off. */
  fellBelow(p: THREE.Vector3): boolean {
    if (this.cp < 12 || this.done) return false;
    const r = this.respawn();
    return !!r && p.y < r.y - 6;
  }

  /** Where to put you back when you fall (null: you're not on the course, so the deck). */
  respawn(): THREE.Vector3 | null {
    if (this.cp < 0 || this.done) return null;
    if (this.myFlag) return this.myFlag.clone();
    if (this.cp === 0) return new THREE.Vector3((this.startZone.x0 + this.startZone.x1) / 2, this.startZone.top + 0.05, (this.startZone.z0 + this.startZone.z1) / 2);
    return this.checkpoints[this.cp - 1].spawn.clone();
  }

  /** Left the course (back on the deck, or gone home). */
  reset(): void {
    this.cp = -1;
    this.running = false;
    this.done = false;
    this.myFlag = null;
    this.flagMesh.visible = false;
    for (const c of this.checkpoints) { c.flag.color.setHex(0x888888); c.flag.emissive.setHex(0x000000); }
  }

  private readonly cafes: THREE.Vector3[] = [];

  /** An espresso machine on every checkpoint pad (back-left corner, facing the course). */
  addCafes(make: () => THREE.Object3D): void {
    for (const c of this.checkpoints) {
      const x = c.spawn.x - 1.05, y = c.zone.top, z = c.spawn.z - 1.1;
      const m = make();
      m.position.set(x, y, z);
      this.root.add(m);
      this.cols.push(colBox(x - 0.35, y, z - 0.25, x + 0.35, y + 1.15, z + 0.25));
      this.cafes.push(new THREE.Vector3(x, y, z));
    }
  }

  /** Standing next to one of the checkpoint espresso machines? */
  cafeNear(p: THREE.Vector3): boolean {
    return this.cafes.some((c) => Math.hypot(p.x - c.x, p.z - c.z) < 1.0 && Math.abs(p.y - c.y) < 0.8);
  }

  get checkpointCount(): number {
    return this.checkpoints.length;
  }

  get time(): number {
    return this.runT;
  }

  get active(): boolean {
    return this.running;
  }

  update(dt: number, body: Body, onDeck: boolean): ObbyEvent[] {
    const ev: ObbyEvent[] = [];
    this.t += dt;
    const t = this.t, p = body.pos;
    for (const s of this.spinners) s.rotation.y += dt * 1.5;
    if (this.flagMesh.visible) this.flagCloth.rotation.y = Math.sin(t * 4) * 0.35;
    if (this.running) this.runT += dt;
    // Sliding platforms
    for (const m of this.movers) {
      const d = Math.sin(t * m.speed + m.ph) * m.amp;
      const ax = m.axis === 'x';
      const mx = m.base.x + (ax ? d : 0), mz = m.base.z + (ax ? 0 : d);
      const prevX = m.mesh.position.x, prevZ = m.mesh.position.z;
      const fresh = m.col.maxX === 0;
      m.mesh.position.set(mx, m.base.y, mz);
      const wasOn = p.x > m.col.minX && p.x < m.col.maxX && p.z > m.col.minZ && p.z < m.col.maxZ && Math.abs(p.y - m.col.maxY) < 0.15;
      m.col.minX = mx - m.half; m.col.maxX = mx + m.half;
      m.col.minZ = mz - m.half; m.col.maxZ = mz + m.half;
      // (carry you along with it)
      if (wasOn && body.grounded && !fresh) { p.x += mx - prevX; p.z += mz - prevZ; }
    }
    // Blink blocks: solid, then a warning flash, then gone for a moment
    for (const b of this.blinkers) {
      const f = ((((t + b.ph) % b.period) + b.period) % b.period) / b.period;
      const gone = f > 0.75, warn = f > 0.55 && !gone;
      b.col.disabled = gone;
      b.mesh.visible = !gone;
      b.mat.opacity = warn ? (Math.sin(t * 30) > 0 ? 0.9 : 0.25) : 0.85;
    }
    // Crumbling planks
    for (const c of this.crumbles) {
      if (c.state === 'ok') {
        if (body.grounded && p.x > c.col.minX && p.x < c.col.maxX && p.z > c.col.minZ && p.z < c.col.maxZ && Math.abs(p.y - c.top) < 0.2) { c.state = 'shake'; c.t = 0; ev.push({ kind: 'crumble' }); }
      } else if (c.state === 'shake') {
        c.t += dt;
        c.mesh.position.set(c.base.x + (Math.random() - 0.5) * 0.06, c.base.y, c.base.z + (Math.random() - 0.5) * 0.06);
        if (c.t > (c.delay ?? 0.65)) { c.state = 'gone'; c.t = 0; c.col.disabled = true; }
      } else {
        c.t += dt;
        c.mesh.position.y = c.base.y - c.t * c.t * 6;
        c.mesh.visible = c.t < 1.2;
        if (c.t > 3) { c.state = 'ok'; c.col.disabled = false; c.mesh.position.copy(c.base); c.mesh.visible = true; }
      }
    }
    // Bouncy mushrooms
    for (const m of this.mushrooms) {
      if (Math.hypot(p.x - m.x, p.z - m.z) < m.r && p.y > m.top - 0.25 && p.y < m.top + 0.35 && body.vel.y <= 0.5) {
        body.vel.y = 9.2;
        body.grounded = false;
        ev.push({ kind: 'bounce' });
      }
    }
    const g = body.grounded;
    if (onDeck) { if (this.cp >= 0) this.reset(); return ev; }
    if (this.on(this.startZone, p, g) && (this.cp < 0 || this.done)) { this.reset(); this.cp = 0; }
    if (this.cp === 0 && !this.running && this.on(this.firstPad, p, g)) { this.running = true; this.runT = 0; ev.push({ kind: 'start' }); }
    this.checkpoints.forEach((c, i) => {
      if (this.cp >= 0 && !this.done && i + 1 > this.cp && this.on(c.zone, p, g)) {
        this.cp = i + 1;
        this.myFlag = null;
        this.flagMesh.visible = false;
        c.flag.color.setHex(0x3ad84a);
        c.flag.emissive.setHex(0x0a4a10);
        ev.push({ kind: 'checkpoint', n: i + 1 });
      }
    });
    if (this.running && !this.done && this.on(this.finish, p, g)) {
      this.done = true;
      this.running = false;
      ev.push({ kind: 'finish', time: this.runT });
    }
    return ev;
  }
}
