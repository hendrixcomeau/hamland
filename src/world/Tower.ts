import * as THREE from 'three';
import { cyl, type Collider } from '../game/Physics';
import { barkTextures, woodRingsTexture } from '../render/textures';
import { mulberry32 } from '../util/noise';
import type { World } from './World';

/**
 * The Lookout Stump: a giant old tree stump near home with a spiral staircase
 * of bracket fungi winding up its side (each step is low enough to just walk
 * up), and a flat top with a view of the whole garden — and a loot box.
 */
export class LookoutTower {
  readonly center: THREE.Vector3;
  readonly topY: number;
  readonly group = new THREE.Group();
  readonly colliders: Collider[] = [];
  static readonly STEPS = 58;
  static readonly RISE = 0.15;
  static readonly TRUNK_R = 1.35;

  constructor(scene: THREE.Scene, world: World, seed: number, avoid: THREE.Vector3[]) {
    // Pick a dry, open spot 15–24 units from home, away from other landmarks
    const t = world.terrain;
    const rng = mulberry32(seed ^ 0x70e7);
    let best = new THREE.Vector3(-17, 0, -10);
    search: for (let r = 15; r < 26; r += 1.5) {
      for (let k = 0; k < 24; k++) {
        const a = rng() * Math.PI * 2;
        const x = Math.sin(a) * r, z = Math.cos(a) * r;
        let ok = true;
        for (let j = 0; j < 10 && ok; j++) {
          const ja = (j / 10) * Math.PI * 2;
          if (t.waterDepth(x + Math.cos(ja) * 4, z + Math.sin(ja) * 4) > -0.2) ok = false;
        }
        if (!ok || avoid.some((p) => Math.hypot(p.x - x, p.z - z) < 9)) continue;
        for (const c of world.collidersNear(x, z)) {
          if (c.kind === 'cyl' && Math.hypot(c.x - x, c.z - z) < c.r + 3.2) { ok = false; break; }
          if (c.kind === 'box' && x > c.minX - 3.2 && x < c.maxX + 3.2 && z > c.minZ - 3.2 && z < c.maxZ + 3.2) { ok = false; break; }
        }
        if (!ok) continue;
        best = new THREE.Vector3(x, 0, z);
        break search;
      }
    }
    // Stairs start from the LOWEST ground around the stump so the first step is always reachable
    let base = Infinity;
    for (let k = 0; k < 24; k++) {
      const ka = (k / 24) * Math.PI * 2;
      base = Math.min(base, world.groundAt(best.x + Math.sin(ka) * (LookoutTower.TRUNK_R + 0.5), best.z + Math.cos(ka) * (LookoutTower.TRUNK_R + 0.5)));
    }
    base -= 0.05;
    this.center = new THREE.Vector3(best.x, base, best.z);
    const R = LookoutTower.TRUNK_R;
    const H = LookoutTower.STEPS * LookoutTower.RISE;
    this.topY = base + H + 0.12;
    this.group.position.copy(this.center);
    scene.add(this.group);

    // Trunk: tapered, gnarled bark cylinder with a flared root base
    const bark = barkTextures();
    const map = bark.map.clone(); map.repeat.set(3, 4); map.needsUpdate = true;
    const nrm = bark.normal.clone(); nrm.repeat.set(3, 4); nrm.needsUpdate = true;
    const barkMat = new THREE.MeshStandardMaterial({ map, normalMap: nrm, normalScale: new THREE.Vector2(1.5, 1.5), roughness: 0.92 });
    const trunkGeo = new THREE.CylinderGeometry(R * 0.95, R * 1.25, H + 0.5, 48, 24, true);
    const tp = trunkGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < tp.count; i++) {
      const x = tp.getX(i), y = tp.getY(i), z = tp.getZ(i);
      const a = Math.atan2(z, x);
      const k = 1 + Math.sin(a * 7 + y * 0.8) * 0.04 + Math.sin(a * 13 - y * 1.7) * 0.02 + Math.max(0, -y / (H / 2) - 0.7) * 0.4 * (0.5 + 0.5 * Math.sin(a * 5));
      tp.setXYZ(i, x * k, y, z * k);
    }
    trunkGeo.computeVertexNormals();
    const trunk = new THREE.Mesh(trunkGeo, barkMat);
    trunk.position.y = (H + 0.5) / 2 - 0.4;
    trunk.castShadow = trunk.receiveShadow = true;
    this.group.add(trunk);
    // Sawn top showing growth rings
    const top = new THREE.Mesh(new THREE.CircleGeometry(R * 0.97, 48), new THREE.MeshStandardMaterial({ map: woodRingsTexture(), roughness: 0.85 }));
    top.rotation.x = -Math.PI / 2;
    top.position.y = H + 0.1;
    top.receiveShadow = true;
    this.group.add(top);
    this.colliders.push(cyl(best.x, best.z, R * 1.02, base - 1, base + H + 0.1, undefined, 'wood'));

    // Spiral staircase of bracket fungi
    const shelfGeo = bracketGeometry();
    const shelfMats = [0xe8b860, 0xd89a48, 0xf0d090].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, vertexColors: true }));
    const stepR = R + 0.5;
    const dTheta = 0.46 / stepR;
    const a0 = rng() * Math.PI * 2;
    for (let i = 0; i < LookoutTower.STEPS; i++) {
      const a = a0 + i * dTheta;
      const y = (i + 1) * LookoutTower.RISE;
      const sx = Math.sin(a) * stepR, sz = Math.cos(a) * stepR;
      const m = new THREE.Mesh(shelfGeo, shelfMats[i % 3]);
      m.position.set(Math.sin(a) * (R + 0.08), y - 0.06, Math.cos(a) * (R + 0.08));
      m.rotation.y = a;
      m.scale.setScalar(0.95 + ((i * 7) % 5) * 0.03);
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
      this.colliders.push(cyl(best.x + sx, best.z + sz, 0.42, base + y - 0.25, base + y, undefined, 'fungus'));
    }
    // Lookout platform: a broad shelf fungus crowning the stump, ringed with twig railings
    const plat = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.6, R + 0.2, 0.2, 40), new THREE.MeshStandardMaterial({ color: 0xe0b070, roughness: 0.75 }));
    plat.position.y = H + 0.02;
    plat.castShadow = plat.receiveShadow = true;
    this.group.add(plat);
    this.colliders.push(cyl(best.x, best.z, R + 0.55, base + H - 0.2, this.topY, undefined, 'fungus'));
    const twig = new THREE.MeshStandardMaterial({ map: bark.map, roughness: 0.9 });
    const lastA = a0 + (LookoutTower.STEPS - 1) * dTheta;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      if (Math.abs(Math.atan2(Math.sin(a - lastA), Math.cos(a - lastA))) < 0.5) continue; // gap where the stairs arrive
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.45, 6), twig);
      post.position.set(Math.sin(a) * (R + 0.5), H + 0.32, Math.cos(a) * (R + 0.5));
      post.castShadow = true;
      this.group.add(post);
    }
    // Pennant so you can spot it from afar
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 2.2, 6), twig);
    pole.position.set(0, H + 1.2, 0);
    this.group.add(pole);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.45), new THREE.MeshStandardMaterial({ color: 0xff8a3d, side: THREE.DoubleSide, roughness: 0.8 }));
    flag.position.set(0.42, H + 2.05, 0);
    this.group.add(flag);
    this.flag = flag;
    for (const c of this.colliders) world.dynamicColliders.push(c);
  }

  private flag: THREE.Mesh;

  update(t: number): void {
    this.flag.rotation.y = Math.sin(t * 2.2) * 0.3;
  }

  /** Meshes the camera should not clip through. */
  get blockers(): THREE.Object3D[] {
    return [this.group];
  }
}

let shelf: THREE.BufferGeometry | null = null;
/** A half-disc bracket fungus with concentric growth bands (vertex colours) and a rounded lip. */
function bracketGeometry(): THREE.BufferGeometry {
  if (shelf) return shelf;
  const g = new THREE.CylinderGeometry(0.8, 0.68, 0.12, 28, 1, false, -Math.PI / 2, Math.PI);
  g.translate(0, 0, 0);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const r = Math.hypot(x, z);
    // Dome the top slightly and droop the outer lip
    pos.setY(i, y + (y > 0 ? 0.03 * (1 - r / 0.8) : 0) - r * r * 0.06);
    const band = 0.75 + 0.25 * Math.sin(r * 40);
    col.set([band, band * 0.97, band * 0.92], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // Shelf sticks outward along local +Z (the mesh is yawed to face away from the trunk)
  g.computeVertexNormals();
  shelf = g;
  return g;
}
