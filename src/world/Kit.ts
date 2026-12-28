import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, type Collider, type Surface } from '../game/Physics';

/**
 * Geometry kit: boxes/cylinders in local coords, merged per material, with colliders.
 * Used for the castle and dungeons on Rat Island and for the Treelands treehouse.
 */

/** Texture coordinates from the box's own position, so stone blocks stay the same size on every wall. */
export function worldUV(g: THREE.BufferGeometry, tile: number): void {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (nx > 0.5) uv.setXY(i, z / tile, y / tile);
    else if (ny > 0.5) uv.setXY(i, x / tile, z / tile);
    else uv.setXY(i, x / tile, y / tile);
  }
}

export interface KitOpts { collide?: boolean; surface?: Surface; blocker?: boolean; tile?: number }

export class Kit {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly blockParts: THREE.BufferGeometry[] = [];
  readonly colliders: Collider[] = [];
  constructor(readonly ox: number, readonly oy: number, readonly oz: number) {}

  add(g: THREE.BufferGeometry, mat: THREE.Material, blocker = false): void {
    g.translate(this.ox, this.oy, this.oz);
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]); // (polyhedra come unindexed)
    list.push(g);
    if (blocker) this.blockParts.push(g);
  }

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: THREE.Material, o: KitOpts = {}): void {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    worldUV(g, o.tile ?? 2);
    this.add(g, mat, o.blocker);
    if (o.collide !== false) {
      const c = box(this.ox + x0, this.oy + y0, this.oz + z0, this.ox + x1, this.oy + y1, this.oz + z1);
      c.surface = o.surface ?? 'stone';
      this.colliders.push(c);
    }
  }

  cyl(x: number, z: number, r: number, y0: number, y1: number, mat: THREE.Material, o: KitOpts & { seg?: number; rTop?: number } = {}): void {
    const g = new THREE.CylinderGeometry(o.rTop ?? r, r, y1 - y0, o.seg ?? 16);
    g.translate(x, (y0 + y1) / 2, z);
    if (o.tile) worldUV(g, o.tile);
    this.add(g, mat, o.blocker);
    if (o.collide !== false) {
      this.colliders.push({ kind: 'cyl', x: this.ox + x, z: this.oz + z, r, minY: this.oy + y0, maxY: this.oy + y1, surface: o.surface ?? 'stone' });
    }
  }

  cone(x: number, z: number, r: number, y0: number, h: number, mat: THREE.Material, seg = 16): void {
    const g = new THREE.ConeGeometry(r, h, seg);
    g.translate(x, y0 + h / 2, z);
    this.add(g, mat);
  }

  /** Merge everything into a few meshes; returns the camera-blocking mesh (walls, roofs). */
  build(root: THREE.Group): THREE.Mesh | null {
    for (const [mat, list] of this.parts) {
      const geo = mergeGeometries(list, false);
      if (!geo) continue;
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = !(mat as THREE.MeshBasicMaterial).transparent;
      m.receiveShadow = true;
      root.add(m);
    }
    let blocker: THREE.Mesh | null = null;
    if (this.blockParts.length) {
      const geo = mergeGeometries(this.blockParts.map((g) => {
        const c = new THREE.BufferGeometry();
        c.setAttribute('position', g.attributes.position);
        c.setIndex(g.index);
        return c;
      }), false);
      if (geo) {
        geo.computeBoundingSphere();
        blocker = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ visible: false }));
        root.add(blocker);
      }
    }
    this.parts.clear();
    this.blockParts.length = 0;
    return blocker;
  }
}
