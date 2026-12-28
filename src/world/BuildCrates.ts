import * as THREE from 'three';
import { plankTexture } from '../combat/WeaponPickups';
import { box, type Box } from '../game/Physics';

/** Edge length of a building crate (the hamster can hop about 0.6, so one crate is always climbable). */
export const CRATE = 0.5;
const MAX_CRATES = 100;
const CRATE_HP = 80;

interface Built { id: number; mesh: THREE.Group; col: Box; hp: number; pop: number }

/**
 * Middle-click building: wooden crates that snap to a 0.5 grid. Aim at the
 * ground to put one down, at the side or top of a crate to stack the next one
 * onto that face (so you can build stairs, walls, towers and bridges out over
 * nothing), or at open sky to drop one just in front of your feet. They're solid
 * and you can stand on them. Explosions (and enough shots) smash them; past the
 * limit the oldest one crumbles away.
 */
export class BuildCrates {
  readonly root = new THREE.Group();
  readonly colliders: Box[] = [];
  private readonly list: Built[] = [];
  private nextId = 1;
  private readonly geo = new THREE.BoxGeometry(CRATE, CRATE, CRATE);
  private readonly frameGeo: THREE.BufferGeometry;
  private mat: THREE.MeshStandardMaterial | null = null;
  private readonly frameMat = new THREE.MeshStandardMaterial({ color: 0x5a3a1c, roughness: 0.85 });
  private readonly ghost: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
    // Darker plank frame round every edge (12 thin bars merged into one geometry)
    const bars: THREE.BufferGeometry[] = [];
    const h = CRATE / 2, b = 0.045, L = CRATE + 0.006;
    for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      bars.push(new THREE.BoxGeometry(L, b, b).translate(0, sy * (h - b / 2 + 0.003), sx * (h - b / 2 + 0.003)));
      bars.push(new THREE.BoxGeometry(b, L, b).translate(sx * (h - b / 2 + 0.003), 0, sy * (h - b / 2 + 0.003)));
      bars.push(new THREE.BoxGeometry(b, b, L).translate(sx * (h - b / 2 + 0.003), sy * (h - b / 2 + 0.003), 0));
    }
    this.frameGeo = mergeBoxes(bars);
    this.ghost = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.25, depthWrite: false }));
    this.ghost.visible = false;
    scene.add(this.ghost);
  }

  get count(): number {
    return this.list.length;
  }

  /** The built crate whose box contains this point (slightly inflated), if any. */
  crateAt(p: THREE.Vector3, pad = 0.02): Built | null {
    for (const c of this.list) {
      const b = c.col;
      if (p.x > b.minX - pad && p.x < b.maxX + pad && p.y > b.minY - pad && p.y < b.maxY + pad && p.z > b.minZ - pad && p.z < b.maxZ + pad) return c;
    }
    return null;
  }

  /**
   * Where a crate would go for this aim. `hit` is the first solid thing under the
   * crosshair (null = open sky); `fallback` is used when there's nothing to build on.
   * Returns the crate's min corner (x, y, z).
   */
  plan(hit: { point: THREE.Vector3; normal: THREE.Vector3 } | null, fallback: THREE.Vector3, groundAt: (x: number, z: number) => number): THREE.Vector3 {
    const snap = (v: number) => Math.floor(v / CRATE) * CRATE;
    if (hit) {
      const on = this.crateAt(hit.point.clone().addScaledVector(hit.normal, -0.03));
      if (on) {
        // Stack onto the face you're pointing at
        const n = hit.normal;
        const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
        const o = new THREE.Vector3(on.col.minX, on.col.minY, on.col.minZ);
        if (ay >= ax && ay >= az) o.y += Math.sign(n.y) * CRATE;
        else if (ax >= az) o.x += Math.sign(n.x) * CRATE;
        else o.z += Math.sign(n.z) * CRATE;
        return o;
      }
      // Ground (or a rock, log…): sit on top of it on the grid
      const p = hit.point.clone().addScaledVector(hit.normal, 0.05);
      const x = snap(p.x), z = snap(p.z);
      const y = hit.normal.y > 0.5 ? Math.max(hit.point.y, groundAt(x + CRATE / 2, z + CRATE / 2)) - 0.03 : p.y - CRATE / 2;
      return new THREE.Vector3(x, y, z);
    }
    return new THREE.Vector3(snap(fallback.x), fallback.y, snap(fallback.z));
  }

  /** True if a crate with this min corner would overlap an existing one. */
  occupied(o: THREE.Vector3): boolean {
    const c = o.clone().addScalar(CRATE / 2);
    return !!this.crateAt(c, -0.06);
  }

  showGhost(o: THREE.Vector3 | null, ok = true): void {
    this.ghost.visible = !!o;
    if (!o) return;
    this.ghost.position.copy(o).addScalar(CRATE / 2);
    (this.ghost.material as THREE.MeshBasicMaterial).color.setHex(ok ? 0x9fe8ff : 0xff6a5a);
  }

  /** Build one. Returns the new collider and anything that had to crumble to make room. */
  place(o: THREE.Vector3): { col: Box; removed: Box[]; at: THREE.Vector3 } {
    this.mat ??= new THREE.MeshStandardMaterial({ map: plankTexture(), roughness: 0.82, color: 0xd8b088 });
    const id = this.nextId++;
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(this.geo, this.mat);
    body.castShadow = body.receiveShadow = true;
    mesh.add(body);
    const frame = new THREE.Mesh(this.frameGeo, this.frameMat);
    frame.castShadow = true;
    mesh.add(frame);
    // A diagonal brace on each side
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.035, CRATE * 1.3, 0.02), this.frameMat);
    for (const [rx, ry, px, pz] of [[0, 0, 0, CRATE / 2 + 0.008], [0, 0, 0, -CRATE / 2 - 0.008], [0, Math.PI / 2, CRATE / 2 + 0.008, 0], [0, Math.PI / 2, -CRATE / 2 - 0.008, 0]]) {
      const bm = brace.clone();
      bm.rotation.set(rx, ry, Math.PI / 4);
      bm.position.set(px, 0, pz);
      mesh.add(bm);
    }
    mesh.position.copy(o).addScalar(CRATE / 2);
    mesh.rotation.y = 0;
    mesh.scale.setScalar(0.3);
    this.root.add(mesh);
    const col = box(o.x, o.y, o.z, o.x + CRATE, o.y + CRATE, o.z + CRATE);
    col.surface = 'wood';
    col.ref = `build:${id}`;
    this.colliders.push(col);
    this.list.push({ id, mesh, col, hp: CRATE_HP, pop: 0 });
    const removed: Box[] = [];
    while (this.list.length > MAX_CRATES) removed.push(this.remove(this.list[0]));
    return { col, removed, at: mesh.position.clone() };
  }

  /** Damage from a shot or blast. Returns the collider if it broke. */
  hit(ref: string, damage: number): { col: Box; at: THREE.Vector3 } | null {
    const c = this.list.find((x) => `build:${x.id}` === ref);
    if (!c) return null;
    c.hp -= damage;
    c.mesh.rotation.z = (Math.random() - 0.5) * 0.08; // wobble
    if (c.hp > 0) return null;
    const at = c.mesh.position.clone();
    return { col: this.remove(c), at };
  }

  /** Crates inside a blast radius (for explosions). */
  inRadius(at: THREE.Vector3, r: number): string[] {
    return this.list.filter((c) => c.mesh.position.distanceTo(at) < r + CRATE * 0.6).map((c) => `build:${c.id}`);
  }

  private remove(c: Built): Box {
    this.list.splice(this.list.indexOf(c), 1);
    c.mesh.removeFromParent();
    const i = this.colliders.indexOf(c.col);
    if (i >= 0) this.colliders.splice(i, 1);
    return c.col;
  }

  update(dt: number): void {
    for (const c of this.list) {
      if (c.pop < 1) {
        c.pop = Math.min(1, c.pop + dt * 7);
        // Pop in with a little overshoot
        const k = c.pop;
        c.mesh.scale.setScalar(0.3 + 0.7 * k + Math.sin(k * Math.PI) * 0.15);
      }
      c.mesh.rotation.z *= Math.exp(-dt * 12);
    }
  }
}

function mergeBoxes(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  let base = 0;
  for (const g of list) {
    const p = g.attributes.position.array, n = g.attributes.normal.array, u = g.attributes.uv.array;
    pos.push(...p); nor.push(...n); uv.push(...u);
    for (const i of g.index!.array) idx.push(i + base);
    base += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}
