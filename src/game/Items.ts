import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../util/noise';

/**
 * Small hand-held and pickup items. Used by collectibles in the world, by the
 * hamster's paws while eating/holding, and by the trinket display at home.
 */
export type HeldKind = 'seed' | 'strawberry' | 'cricket' | 'mushroom' | 'glowcap' | 'dandelion' | 'trinket';

export const TRINKETS = [
  { id: 'marble', name: 'Glass Marble', icon: '🔮' },
  { id: 'button', name: 'Brass Button', icon: '🔘' },
  { id: 'quartz', name: 'Quartz Crystal', icon: '💎' },
  { id: 'ring', name: 'Lost Ring', icon: '💍' },
  { id: 'bead', name: 'Blue Bead', icon: '🔵' },
  { id: 'key', name: 'Tiny Key', icon: '🗝️' },
  { id: 'brick', name: 'Toy Brick', icon: '🧱' },
  { id: 'coin', name: 'Old Coin', icon: '🪙' },
] as const;
export type TrinketId = (typeof TRINKETS)[number]['id'];

// ---------------------------------------------------------------------------
// Food
// ---------------------------------------------------------------------------

let seedGeo: THREE.BufferGeometry | null = null;
export function seedGeometry(): THREE.BufferGeometry {
  if (seedGeo) return seedGeo;
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    pts.push(new THREE.Vector2(Math.sin(t * Math.PI) * (0.6 + 0.4 * t) * 0.05, (t - 0.5) * 0.19));
  }
  const g = new THREE.LatheGeometry(pts, 20);
  g.scale(1, 1, 0.55);
  g.rotateX(Math.PI / 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const dark = new THREE.Color(0x1f1c1a), light = new THREE.Color(0xd9d2c2), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const a = Math.atan2(pos.getY(i), pos.getX(i));
    c.copy(dark).lerp(light, Math.pow(Math.max(0, Math.cos(a * 4)), 6) * 0.85);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  seedGeo = g;
  return g;
}
export const seedMaterial = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.35, clearcoat: 0.5, clearcoatRoughness: 0.3 });

let berryGeo: THREE.BufferGeometry | null = null;
const berryMat = new THREE.MeshPhysicalMaterial({ color: 0xd8203a, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 });
const acheneGeo = new THREE.SphereGeometry(0.007, 4, 3);
const acheneMat = new THREE.MeshStandardMaterial({ color: 0xf3d26b });
const calyxGeo = new THREE.ConeGeometry(0.06, 0.04, 6, 1, true);
const calyxMat = new THREE.MeshStandardMaterial({ color: 0x3f8a2a, side: THREE.DoubleSide });

function strawberry(): THREE.Group {
  if (!berryGeo) {
    berryGeo = new THREE.SphereGeometry(0.11, 20, 14);
    const p = berryGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const k = 1 - Math.max(0, -y) * 3.2;
      p.setXYZ(i, p.getX(i) * k, y * 1.15, p.getZ(i) * k);
    }
    berryGeo.computeVertexNormals();
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(berryGeo, berryMat));
  for (let i = 0; i < 40; i++) {
    const y = -0.09 + (i / 40) * 0.18;
    const a = i * 2.4;
    const ring = Math.sqrt(Math.max(0, 0.11 * 0.11 - y * y)) * (1 - Math.max(0, -y) * 3.2);
    const d = new THREE.Mesh(acheneGeo, acheneMat);
    d.position.set(Math.cos(a) * ring, y * 1.15, Math.sin(a) * ring);
    g.add(d);
  }
  const calyx = new THREE.Mesh(calyxGeo, calyxMat);
  calyx.position.y = 0.13;
  calyx.rotation.x = Math.PI;
  g.add(calyx);
  return g;
}

function mushroomBite(glow: boolean): THREE.Group {
  const g = new THREE.Group();
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.07, 14, 8, 0, Math.PI * 1.4, 0, Math.PI / 2),
    glow ? new THREE.MeshStandardMaterial({ color: 0x9ff0dc, emissive: 0x2fffd0, emissiveIntensity: 1.5 }) : new THREE.MeshStandardMaterial({ color: 0x8a5a32, roughness: 0.7 }));
  cap.scale.y = 0.7;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.08, 10), new THREE.MeshStandardMaterial({ color: 0xece2cf }));
  stem.position.y = -0.04;
  g.add(cap, stem);
  return g;
}

// ---------------------------------------------------------------------------
// Dandelion clock (seed head) — a world prop and a held glider
// ---------------------------------------------------------------------------

let clockHeadGeo: THREE.BufferGeometry | null = null;
export const clockMaterial = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.9, emissive: 0x222018 });
export function clockHeadGeometry(): THREE.BufferGeometry {
  if (clockHeadGeo) return clockHeadGeo;
  const rng = mulberry32(31);
  const parts: THREE.BufferGeometry[] = [];
  const stalk = new THREE.CylinderGeometry(0.0018, 0.0018, 1, 3);
  const tuft = new THREE.ConeGeometry(0.016, 0.014, 8, 1, true);
  for (let i = 0; i < 220; i++) {
    // Fibonacci sphere for even coverage
    const y = 1 - (i / 219) * 2, rr = Math.sqrt(1 - y * y), th = i * 2.39996 + rng() * 0.2;
    const d = new THREE.Vector3(Math.cos(th) * rr, y, Math.sin(th) * rr).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    const len = 0.17 + rng() * 0.02;
    parts.push(stalk.clone().applyMatrix4(new THREE.Matrix4().compose(d.clone().multiplyScalar(len / 2), q, new THREE.Vector3(1, len, 1))));
    parts.push(tuft.clone().applyMatrix4(new THREE.Matrix4().compose(d.clone().multiplyScalar(len), q, new THREE.Vector3(1, 1, 1))));
  }
  parts.push(new THREE.SphereGeometry(0.035, 10, 8));
  for (const p of parts) for (const n of Object.keys(p.attributes)) if (n !== 'position' && n !== 'normal') p.deleteAttribute(n);
  clockHeadGeo = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
  return clockHeadGeo;
}

function heldDandelion(): THREE.Group {
  const g = new THREE.Group();
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.45, 6), new THREE.MeshStandardMaterial({ color: 0x6a8f3a }));
  stem.position.y = 0.22;
  const head = new THREE.Mesh(clockHeadGeometry(), clockMaterial);
  head.position.y = 0.45;
  head.scale.setScalar(0.55);
  g.add(stem, head);
  return g;
}

// ---------------------------------------------------------------------------
// Trinkets
// ---------------------------------------------------------------------------

export function makeTrinketMesh(id: TrinketId): THREE.Object3D {
  const g = new THREE.Group();
  const phys = (o: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(o);
  switch (id) {
    case 'marble': {
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.09, 24, 16), phys({ color: 0x5fb3d9, roughness: 0.02, clearcoat: 1, transparent: true, opacity: 0.72, iridescence: 0.3 })));
      const swirl = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 8, 24), phys({ color: 0xff7a3a, roughness: 0.2 }));
      swirl.rotation.set(0.6, 0.3, 0);
      g.add(swirl);
      g.position.y = 0.09;
      break;
    }
    case 'button': {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.025, 32), phys({ color: 0xc29a3a, metalness: 1, roughness: 0.25 }));
      g.add(b);
      for (const [x, z] of [[-0.025, -0.025], [0.025, -0.025], [-0.025, 0.025], [0.025, 0.025]]) {
        const h = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.03, 8), new THREE.MeshStandardMaterial({ color: 0x2a2015 }));
        h.position.set(x, 0.001, z);
        g.add(h);
      }
      g.position.y = 0.013;
      break;
    }
    case 'quartz': {
      const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), phys({ color: 0xf2e6ff, roughness: 0.05, transparent: true, opacity: 0.6, clearcoat: 1, iridescence: 0.5, emissive: 0x2a2040 }));
      c.scale.set(0.7, 1.6, 0.7);
      c.rotation.z = 0.3;
      g.add(c);
      g.position.y = 0.1;
      break;
    }
    case 'ring': {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.016, 12, 40), phys({ color: 0xe8c264, metalness: 1, roughness: 0.15 }));
      r.rotation.x = Math.PI / 2;
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.025), phys({ color: 0xc0182a, roughness: 0.05, clearcoat: 1 }));
      gem.position.set(0.09, 0.02, 0);
      g.add(r, gem);
      g.position.y = 0.018;
      break;
    }
    case 'bead': {
      const b = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.035, 16, 24), phys({ color: 0x2f6fd8, roughness: 0.1, clearcoat: 1 }));
      g.add(b);
      g.position.y = 0.08;
      break;
    }
    case 'key': {
      const brass = phys({ color: 0xc9a24a, metalness: 1, roughness: 0.3 });
      const bow = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.014, 8, 20), brass);
      bow.rotation.x = Math.PI / 2;
      bow.position.x = -0.1;
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.018, 0.018), brass);
      shaft.position.x = 0.02;
      const bit = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.018, 0.05), brass);
      bit.position.set(0.08, 0, 0.03);
      g.add(bow, shaft, bit);
      g.position.y = 0.015;
      break;
    }
    case 'brick': {
      const red = phys({ color: 0xd32b2b, roughness: 0.25, clearcoat: 0.6 });
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.1), red);
      g.add(b);
      for (const x of [-0.05, 0.05]) for (const z of [-0.025, 0.025]) {
        const s = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 14), red);
        s.position.set(x, 0.05, z);
        g.add(s);
      }
      g.position.y = 0.04;
      break;
    }
    case 'coin': {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.014, 40), phys({ color: 0xb87333, metalness: 1, roughness: 0.35 }));
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.008, 6, 40), phys({ color: 0x9a5f2a, metalness: 1, roughness: 0.4 }));
      rim.rotation.x = Math.PI / 2;
      g.add(c, rim);
      g.position.y = 0.008;
      break;
    }
  }
  const wrap = new THREE.Group();
  wrap.add(g);
  wrap.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return wrap;
}

// ---------------------------------------------------------------------------

/** Build a mesh for a held/pickup item. `cricketFactory` avoids a circular import with creatures. */
export function makeItemMesh(kind: HeldKind, cricketFactory?: () => THREE.Object3D): THREE.Object3D {
  let o: THREE.Object3D;
  switch (kind) {
    case 'seed': o = new THREE.Mesh(seedGeometry(), seedMaterial); break;
    case 'strawberry': o = strawberry(); break;
    case 'mushroom': o = mushroomBite(false); break;
    case 'glowcap': o = mushroomBite(true); break;
    case 'dandelion': o = heldDandelion(); break;
    case 'cricket': o = cricketFactory ? cricketFactory() : new THREE.Object3D(); break;
    case 'trinket': o = makeTrinketMesh('marble'); break;
  }
  o.traverse((c) => ((c as THREE.Mesh).castShadow = true));
  return o;
}
