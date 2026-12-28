import * as THREE from 'three';
import { box, cyl, type Collider } from '../game/Physics';
import { barkTextures, woodRingsTexture } from '../render/textures';
import { fbm3, mulberry32, smoothstep } from '../util/noise';
import { makeTrinketMesh, TRINKETS, type TrinketId } from '../game/Items';
import { makeMushroom } from './Props';
import type { Terrain } from './Terrain';

export type ZoneKind = 'house' | 'wheel' | 'water' | 'bowl';

export interface Zone {
  id: string;
  kind: ZoneKind;
  x: number;
  z: number;
  y: number;
  radius: number;
}

export interface WheelInfo {
  spinner: THREE.Group;
  radius: number;
  entry: THREE.Vector3;
  exit: THREE.Vector3;
  exitYaw: number;
}

const phys = (color: number, o: THREE.MeshPhysicalMaterialParameters = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.5, ...o });

/** The hamster's home base: a hollow log burrow plus a few found-object comforts. */
export class Home {
  readonly root = new THREE.Group();
  readonly colliders: Collider[] = [];
  readonly blockers: THREE.Object3D[] = [];
  readonly logBlockers: THREE.Object3D[] = [];
  readonly zones: Zone[] = [];
  readonly spawn = new THREE.Vector3();
  readonly spawnYaw = Math.PI;
  wheel!: WheelInfo;

  private readonly logMaterials: THREE.Material[] = [];
  private logRect = { minX: 0, maxX: 0, minZ: 0, maxZ: 0, maxY: 0 };
  private stashPile!: THREE.Mesh;
  private logOpacity = 1;
  private readonly trinketShelf = new THREE.Group();
  private stashBaseY = 0;

  constructor(scene: THREE.Scene, terrain: Terrain) {
    scene.add(this.root);
    const H = terrain.homeHeight;
    const cx = terrain.homeX, cz = terrain.homeZ;
    this.buildLog(cx - 3, cz - 5, H);
    this.buildWheel(cx + 5.5, cz - 4, H);
    this.buildWaterLid(cx + 2.8, cz + 2.2, H);
    this.buildSeedCap(cx - 2.8, cz + 2.4, H);
    this.spawn.set(cx + 0.5, H, cz + 5);
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.receiveShadow = true;
    });
  }

  // ---------------------------------------------------------------------------

  private buildLog(x: number, z: number, H: number) {
    const R = 1.25, L = 6.5, inner = R * 0.8;
    const cy = H + R - 0.3;
    const group = new THREE.Group();
    group.position.set(x, cy, z);
    this.root.add(group);

    const bark = barkTextures();
    const barkMap = bark.map.clone();
    barkMap.repeat.set(7, 2.5);
    barkMap.needsUpdate = true;
    const barkN = bark.normal.clone();
    barkN.repeat.set(7, 2.5);
    barkN.needsUpdate = true;
    const outerMat = new THREE.MeshStandardMaterial({ map: barkMap, normalMap: barkN, normalScale: new THREE.Vector2(1.5, 1.5), vertexColors: true, roughness: 0.95 });
    const innerMat = new THREE.MeshStandardMaterial({ color: 0x6e4c30, roughness: 1, side: THREE.BackSide });
    const ringMat = new THREE.MeshStandardMaterial({ map: woodRingsTexture(), roughness: 0.9 });
    this.logMaterials.push(outerMat, innerMat, ringMat);

    // Outer bark with moss on top
    const outerGeo = new THREE.CylinderGeometry(R, R * 1.04, L, 180, 48, true);
    const pos = outerGeo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const moss = new THREE.Color(0x6f8f34), wood = new THREE.Color(1, 1, 1), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      // Deep bark furrows running along the log, plus a few knots
      const th = Math.atan2(pz, px);
      const warp = fbm3(px * 0.6, py * 0.5, pz * 0.6, 3) * 3;
      const furrow = Math.pow(Math.abs(Math.sin(th * 26 + warp)), 0.6);
      const knot = Math.max(0, 1 - Math.hypot(th - 2.2, py - 1.1) * 2.5) + Math.max(0, 1 - Math.hypot(th + 1.3, py + 1.8) * 3);
      const r = 1 + fbm3(px * 1.5, py * 0.4, pz * 1.5, 3) * 0.05 + furrow * 0.035 + knot * 0.08;
      pos.setXYZ(i, px * r, py, pz * r);
      // After rotation, cylinder +X becomes world +Y: moss where px is high.
      const m = smoothstep(0.2, 0.9, px / R) * smoothstep(-0.1, 0.3, fbm3(px * 0.8, py * 0.5, pz * 0.8, 3));
      c.copy(wood).lerp(moss, m * 0.85);
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    outerGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    outerGeo.computeVertexNormals();
    const outer = new THREE.Mesh(outerGeo, outerMat);
    outer.rotation.z = Math.PI / 2;
    outer.castShadow = true;
    group.add(outer);

    const innerMesh = new THREE.Mesh(new THREE.CylinderGeometry(inner, inner, L, 48, 1, true), innerMat);
    innerMesh.rotation.z = Math.PI / 2;
    group.add(innerMesh);

    // End grain: open ring at the entrance (+X), closed disc at the back (-X)
    const front = new THREE.Mesh(new THREE.RingGeometry(inner, R * 1.02, 64), ringMat);
    front.rotation.y = Math.PI / 2;
    front.position.x = L / 2;
    group.add(front);
    const back = new THREE.Mesh(new THREE.CircleGeometry(R * 1.04, 64), ringMat);
    back.rotation.y = -Math.PI / 2;
    back.position.x = -L / 2;
    back.castShadow = true;
    group.add(back);

    // Bedding floor + shredded-paper nest + hoard pile
    const floorY = cy - inner + 0.2;
    const bedding = new THREE.Mesh(new THREE.BoxGeometry(L - 0.2, 0.1, 1.2), new THREE.MeshStandardMaterial({ color: 0xd8c39a, roughness: 1 }));
    bedding.position.set(0, floorY - cy - 0.05, 0);
    group.add(bedding);
    this.logMaterials.push(bedding.material as THREE.Material);

    const rng = mulberry32(9);
    const nest = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.012, 0.22), new THREE.MeshStandardMaterial({ color: 0xf3ead8, roughness: 1 }), 420);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 420; i++) {
      const a = rng() * Math.PI * 2, r = 0.2 + Math.sqrt(rng()) * 0.45;
      const ny = Math.max(0, (r - 0.25)) * 0.35 + rng() * 0.06;
      m.compose(new THREE.Vector3(-L / 2 + 1.3 + Math.cos(a) * r, floorY - cy + ny, Math.sin(a) * r * 0.9),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rng() * 0.8, rng() * 6.28, rng() * 0.8)), new THREE.Vector3(1, 1, 0.6 + rng() * 0.8));
      nest.setMatrixAt(i, m);
    }
    group.add(nest);
    this.logMaterials.push(nest.material as THREE.Material);

    this.stashPile = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.3, 24), new THREE.MeshStandardMaterial({ color: 0x3a342d, roughness: 0.8 }));
    this.stashBaseY = floorY - cy;
    this.stashPile.position.set(-L / 2 + 0.45, this.stashBaseY, 0.25);
    this.stashPile.visible = false;
    group.add(this.stashPile);

    // Trinkets the hamster has dug up are displayed here
    this.trinketShelf.position.set(-L / 2 + 1.6, floorY - cy, 0);
    group.add(this.trinketShelf);

    // A few shelf mushrooms growing out of the bark
    for (let i = 0; i < 4; i++) {
      const mush = makeMushroom('bolete', i, 0.18 + rng() * 0.12);
      mush.mesh.position.set(-L / 2 + 1 + i * 1.3, R * 0.85, (rng() - 0.5) * 0.6);
      group.add(mush.mesh);
    }

    // Colliders: walls, roof, back cap — walkable floor inside
    const wx0 = x - L / 2, wx1 = x + L / 2;
    const firstLogCollider = this.colliders.length;
    const wallIn = 0.62;
    this.colliders.push(box(wx0, H - 1, z - R - 0.05, wx1, cy + R, z - wallIn));
    this.colliders.push(box(wx0, H - 1, z + wallIn, wx1, cy + R, z + R + 0.05));
    this.colliders.push(box(wx0, cy + 0.55, z - wallIn, wx1, cy + R, z + wallIn));
    this.colliders.push(box(wx0 - 0.1, H - 1, z - R, wx0 + 0.15, cy + R, z + R));
    this.colliders.push(box(wx0, H - 1, z - wallIn, wx1, floorY, z + wallIn));
    for (let i = firstLogCollider; i < this.colliders.length; i++) this.colliders[i].surface = 'wood';
    this.logBlockers.push(outer, back);

    this.logRect = { minX: wx0, maxX: wx1, minZ: z - R, maxZ: z + R, maxY: cy + 0.4 };
    this.zones.push({ id: 'house', kind: 'house', x: x - 0.5, z, y: floorY, radius: 2.6 });
  }

  private buildWheel(wx: number, wz: number, H: number) {
    const R = 1.1, halfW = 0.3, axleY = H + 1.25;
    const group = new THREE.Group();
    group.position.set(wx, axleY, wz);
    this.root.add(group);
    const spinner = new THREE.Group();
    group.add(spinner);
    const plastic = phys(0x2fa7c9, { roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2 });
    const metal = new THREE.MeshStandardMaterial({ color: 0xc9ced3, metalness: 1, roughness: 0.28 });

    const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.04, 12, 72), plastic);
    rim.rotation.y = Math.PI / 2;
    rim.position.x = -halfW;
    spinner.add(rim);
    const backPlate = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.04, R + 0.04, 0.035, 72), plastic);
    backPlate.rotation.z = Math.PI / 2;
    backPlate.position.x = halfW;
    spinner.add(backPlate);
    for (let i = 0; i < 8; i++) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.012, R * 0.55, 0.09), new THREE.MeshStandardMaterial({ color: 0x1d6f87, roughness: 0.5 }));
      const a = (i / 8) * Math.PI * 2;
      vent.position.set(halfW - 0.02, Math.cos(a) * R * 0.55, Math.sin(a) * R * 0.55);
      vent.rotation.x = -a;
      spinner.add(vent);
    }
    const rungCount = 48;
    const rungs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.016, 0.016, halfW * 2, 8), metal, rungCount);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    const m = new THREE.Matrix4();
    for (let i = 0; i < rungCount; i++) {
      const a = (i / rungCount) * Math.PI * 2;
      rungs.setMatrixAt(i, m.compose(new THREE.Vector3(0, Math.sin(a) * R, Math.cos(a) * R), q, new THREE.Vector3(1, 1, 1)));
    }
    rungs.castShadow = true;
    spinner.add(rungs);

    const legX = halfW + 0.25;
    const between = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
      const d = b.clone().sub(a);
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 12), metal);
      mesh.position.copy(a).addScaledVector(d, 0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      mesh.castShadow = true;
      group.add(mesh);
    };
    between(new THREE.Vector3(halfW, 0, 0), new THREE.Vector3(legX, 0, 0), 0.05);
    for (const s of [1, -1]) between(new THREE.Vector3(legX, 0, 0), new THREE.Vector3(legX, -1.25, 0.8 * s), 0.04);
    group.traverse((o) => ((o as THREE.Mesh).castShadow = true));

    this.colliders.push({ ...box(wx - halfW - 0.05, H - 1, wz - R - 0.05, wx + halfW, axleY + R + 0.05, wz + R + 0.05), surface: 'plastic' });
    this.colliders.push({ ...box(wx + halfW, H - 1, wz - 0.9, wx + legX + 0.1, axleY, wz + 0.9), surface: 'metal' });
    this.blockers.push(backPlate);
    this.wheel = {
      spinner, radius: R,
      entry: new THREE.Vector3(wx, axleY - R + 0.03, wz),
      exit: new THREE.Vector3(wx - halfW - 0.65, H, wz),
      exitYaw: -Math.PI / 2,
    };
    this.zones.push({ id: 'wheel', kind: 'wheel', x: wx, z: wz, y: H, radius: 1.55 });
  }

  private buildWaterLid(x: number, z: number, H: number) {
    const profile = [new THREE.Vector2(0, 0), new THREE.Vector2(0.75, 0), new THREE.Vector2(0.8, 0.04), new THREE.Vector2(0.8, 0.22),
      new THREE.Vector2(0.76, 0.24), new THREE.Vector2(0.74, 0.06), new THREE.Vector2(0, 0.06)];
    const lid = new THREE.Mesh(new THREE.LatheGeometry(profile, 64), new THREE.MeshStandardMaterial({ color: 0x8f8a7c, metalness: 0.75, roughness: 0.38, side: THREE.DoubleSide }));
    lid.position.set(x, H, z);
    lid.castShadow = true;
    this.root.add(lid);
    const water = new THREE.Mesh(new THREE.CircleGeometry(0.74, 48), phys(0x1d4a52, { roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02 }));
    water.rotation.x = -Math.PI / 2;
    water.position.set(x, H + 0.18, z);
    this.root.add(water);
    this.colliders.push(cyl(x, z, 0.8, H - 1, H + 0.16, undefined, 'metal'));
    this.zones.push({ id: 'water-lid', kind: 'water', x, z, y: H, radius: 1.25 });
  }

  private buildSeedCap(x: number, z: number, H: number) {
    const profile = [new THREE.Vector2(0, 0), new THREE.Vector2(0.62, 0), new THREE.Vector2(0.66, 0.03), new THREE.Vector2(0.66, 0.2),
      new THREE.Vector2(0.6, 0.2), new THREE.Vector2(0.6, 0.04), new THREE.Vector2(0, 0.04)];
    const capGeo = new THREE.LatheGeometry(profile, 48);
    const pos = capGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i), pz = pos.getZ(i), r = Math.hypot(px, pz);
      if (r > 0.63) {
        const a = Math.atan2(pz, px);
        const k = 1 + 0.04 * Math.max(0, Math.sin(a * 21));
        pos.setX(i, px * k);
        pos.setZ(i, pz * k);
      }
    }
    capGeo.computeVertexNormals();
    const cap = new THREE.Mesh(capGeo, new THREE.MeshStandardMaterial({ color: 0xb8222a, metalness: 0.9, roughness: 0.3, side: THREE.DoubleSide }));
    cap.position.set(x, H, z);
    cap.castShadow = true;
    this.root.add(cap);
    const rng = mulberry32(17);
    const seeds = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 10, 6), new THREE.MeshStandardMaterial({ color: 0x2f2b27, roughness: 0.5 }), 60);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 60; i++) {
      const a = rng() * 6.28, r = Math.sqrt(rng()) * 0.5;
      m.compose(new THREE.Vector3(x + Math.cos(a) * r, H + 0.08 + rng() * 0.06, z + Math.sin(a) * r),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rng(), rng() * 6, rng())), new THREE.Vector3(1, 0.55, 1.8));
      seeds.setMatrixAt(i, m);
    }
    seeds.castShadow = true;
    this.root.add(seeds);
    this.colliders.push(cyl(x, z, 0.66, H - 1, H + 0.16, undefined, 'metal'));
    this.zones.push({ id: 'bowl', kind: 'bowl', x, z, y: H, radius: 1.1 });
  }

  // ---------------------------------------------------------------------------

  isInside(p: THREE.Vector3): boolean {
    const r = this.logRect;
    return p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ && p.y < r.maxY;
  }

  /** Show dug-up treasures inside the log. */
  setTrinkets(ids: string[]) {
    this.trinketShelf.clear();
    TRINKETS.filter((t) => ids.includes(t.id)).forEach((t, i) => {
      const m = makeTrinketMesh(t.id as TrinketId);
      m.position.set((i >> 1) * 0.45, 0, (i % 2 === 0 ? -1 : 1) * 0.38);
      m.rotation.y = i * 1.3;
      m.scale.setScalar(1.4);
      this.trinketShelf.add(m);
    });
  }

  setWheelAngle(a: number) {
    this.wheel.spinner.rotation.x = a;
  }

  setStash(count: number) {
    this.stashPile.visible = count > 0;
    const s = Math.min(1.5, 0.25 + Math.log10(1 + count) * 0.55);
    this.stashPile.scale.setScalar(s);
    this.stashPile.position.y = this.stashBaseY + (0.3 * s) / 2;
  }

  /** Fade the log when the hamster crawls inside so the camera can see in. */
  update(dt: number, playerInside: boolean) {
    const target = playerInside ? 0.18 : 1;
    this.logOpacity += (target - this.logOpacity) * (1 - Math.exp(-8 * dt));
    const transparent = this.logOpacity < 0.99;
    for (const m of this.logMaterials) {
      if (m.transparent !== transparent) {
        m.transparent = transparent;
        m.needsUpdate = true;
      }
      m.opacity = this.logOpacity;
      m.depthWrite = !transparent;
    }
  }
}
