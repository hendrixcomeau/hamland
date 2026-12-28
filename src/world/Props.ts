import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { barkTextures, leafClusterTexture } from '../render/textures';
import { fbm3, mulberry32, smoothstep, type Rng } from '../util/noise';

/**
 * Procedural prop library. Geometries are generated once and cached; chunks
 * place instances of them. All parts carry vertex colors so a prop can be one draw call.
 */

const V = (x: number, y: number) => new THREE.Vector2(x, y);
const col = (hex: number) => new THREE.Color(hex);

/** Normalize a geometry for merging: non-indexed, position+normal+color only. */
function prep(geo: THREE.BufferGeometry, color: THREE.Color | ((p: THREE.Vector3, n: THREE.Vector3) => THREE.Color), m?: THREE.Matrix4): THREE.BufferGeometry {
  let g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.normal) g.computeVertexNormals();
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  if (m) g.applyMatrix4(m);
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const c = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const cc = typeof color === 'function' ? color(p.fromBufferAttribute(pos, i), n.fromBufferAttribute(nor, i)) : color;
    c[i * 3] = cc.r; c[i * 3 + 1] = cc.g; c[i * 3 + 2] = cc.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

const mat4 = (pos: THREE.Vector3, rot: THREE.Euler, scale: THREE.Vector3 | number) =>
  new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(rot), typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : scale);

const vcMat = (opts: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, ...opts });

// ---------------------------------------------------------------------------
// Rocks
// ---------------------------------------------------------------------------

const rockCache = new Map<string, THREE.BufferGeometry>();
export const rockMaterial = vcMat({ roughness: 0.88 });

export function rockGeometry(variant: number, detail: number): THREE.BufferGeometry {
  const key = `${variant}:${detail}`;
  const hit = rockCache.get(key);
  if (hit) return hit;
  const rng = mulberry32(1000 + variant);
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const squash = 0.45 + rng() * 0.35, stretch = 1 + rng() * 0.5, off = rng() * 100;
  const p = new THREE.Vector3();
  const stone = col(rng() < 0.5 ? 0x8a857c : 0x7b756b), dark = col(0x4a4640), moss = col(0x5a7a2c), lichen = col(0xa9a77a);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).normalize();
    const n = fbm3(p.x * 1.4 + off, p.y * 1.4, p.z * 1.4, 4);
    const fine = fbm3(p.x * 7 + off, p.y * 7, p.z * 7, 3);
    // Faceted, chipped stone: quantize the low-frequency displacement a little
    const r = 1 + n * 0.38 + fine * 0.05 + Math.round(n * 4) / 4 * 0.06;
    const up = p.y;
    p.multiplyScalar(r);
    p.x *= stretch;
    p.y *= squash;
    if (p.y < -0.15) p.y = -0.15 + (p.y + 0.15) * 0.25;
    pos.setXYZ(i, p.x, p.y, p.z);
    c.copy(stone).lerp(dark, smoothstep(0.05, -0.3, n) * 0.7);
    c.multiplyScalar(0.85 + fine * 0.3);
    c.lerp(moss, smoothstep(0.35, 0.85, up) * smoothstep(-0.15, 0.25, fbm3(p.x * 2.5, p.y * 2.5 + off, p.z * 2.5, 3)) * 0.9);
    c.lerp(lichen, smoothstep(0.55, 0.75, fbm3(p.x * 5 - off, p.y * 5, p.z * 5, 2) * 0.5 + 0.5) * 0.5);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  rockCache.set(key, g);
  return g;
}

/** A rock with distance LODs. Returns the object plus its approximate footprint. */
export function makeRock(variant: number, size: number): THREE.LOD {
  const lod = new THREE.LOD();
  for (const [detail, dist] of [[4, 0], [3, 30], [1, 90]] as const) {
    const m = new THREE.Mesh(rockGeometry(variant % 8, detail), rockMaterial);
    m.castShadow = detail > 1;
    m.receiveShadow = true;
    lod.addLevel(m, dist * Math.max(1, size * 0.6));
  }
  lod.scale.setScalar(size);
  return lod;
}

// ---------------------------------------------------------------------------
// Trees (hamster scale: trunks are walls, canopies are the sky)
// ---------------------------------------------------------------------------

let barkMat: THREE.MeshStandardMaterial | null = null;
let leafMat: THREE.MeshStandardMaterial | null = null;
const trunkCache = new Map<number, THREE.BufferGeometry>();
const leafCardGeo = new THREE.PlaneGeometry(1, 1);

function trunkGeometry(variant: number): THREE.BufferGeometry {
  const hit = trunkCache.get(variant);
  if (hit) return hit;
  const rng = mulberry32(2000 + variant);
  const H = 70, radial = 56, rows = 70;
  const g = new THREE.CylinderGeometry(1, 1, H, radial, rows, true);
  g.translate(0, H / 2 - 2, 0);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const phase = rng() * 10, lobes = 4 + Math.floor(rng() * 3), lean = (rng() - 0.5) * 3;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const th = Math.atan2(z, x);
    const taper = 1 - (y / H) * 0.45;
    const flare = Math.exp(-Math.max(0, y) / 2.4);
    const buttress = 1 + 1.4 * flare * Math.pow(Math.max(0, Math.sin(th * lobes + phase)), 2) + 0.5 * flare;
    const ridges = 1 + 0.035 * Math.sin(th * 23 + fbm3(x * 0.5, y * 0.08, z * 0.5, 2) * 6) + fbm3(x * 2, y * 0.3, z * 2, 3) * 0.05;
    const r = taper * buttress * ridges;
    const bend = Math.sin(y * 0.035 + phase) * 1.2 * (y / H) + lean * (y / H) * (y / H);
    pos.setXYZ(i, Math.cos(th) * r + bend, y, Math.sin(th) * r);
    uv.setXY(i, uv.getX(i) * 5, (y + 2) / 5);
  }
  g.computeVertexNormals();
  trunkCache.set(variant, g);
  return g;
}

export interface TreeResult {
  group: THREE.Group;
  trunk: THREE.Mesh;
  radius: number;
  /** Surface-root collider samples in tree-local space: [x, z, r, topY]. */
  roots: [number, number, number, number][];
  /** Leaf-cluster centres (tree-local) and their radii, for treetop platforms. */
  canopy: { at: THREE.Vector3; r: number }[];
}

export function makeTree(rng: Rng, radius: number, groundRel: (dx: number, dz: number) => number = () => 0): TreeResult {
  if (!barkMat) {
    const b = barkTextures();
    barkMat = new THREE.MeshStandardMaterial({ map: b.map, normalMap: b.normal, normalScale: new THREE.Vector2(1.6, 1.6), roughness: 0.95 });
    leafMat = new THREE.MeshStandardMaterial({ map: leafClusterTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7 });
  }
  const group = new THREE.Group();
  const trunk = new THREE.Mesh(trunkGeometry(Math.floor(rng() * 4)), barkMat);
  trunk.scale.set(radius, 1, radius);
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  group.add(trunk);

  // Surface roots snaking out over the ground — obstacles to scramble over
  const roots: [number, number, number, number][] = [];
  const nRoots = 5 + Math.floor(rng() * 3);
  for (let i = 0; i < nRoots; i++) {
    const a = (i / nRoots) * Math.PI * 2 + rng() * 0.6;
    const L = radius * 2 + 2 + rng() * 4;
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      const dist = radius * 0.9 + L * t;
      const wob = Math.sin(t * 5 + a * 3) * 0.6 * t;
      const x = Math.cos(a) * dist - Math.sin(a) * wob, z = Math.sin(a) * dist + Math.cos(a) * wob;
      pts.push(new THREE.Vector3(x, groundRel(x, z) + 0.35 * (1 - t) - t * t * 0.4, z));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const r0 = radius * 0.32;
    const rootGeo = taperedTube(curve, 20, 10, r0, 0.04);
    const ruv = rootGeo.attributes.uv as THREE.BufferAttribute;
    for (let k = 0; k < ruv.count; k++) ruv.setXY(k, ruv.getX(k) * L * 0.4, ruv.getY(k) * 2);
    const root = new THREE.Mesh(rootGeo, barkMat);
    root.castShadow = true;
    root.receiveShadow = true;
    group.add(root);
    for (const t of [0.2, 0.45, 0.7]) {
      const p = curve.getPointAt(t);
      const r = r0 + (0.04 - r0) * t;
      roots.push([p.x, p.z, r, p.y + r * 0.85]);
    }
  }

  // Branches + leaf clusters high above
  const branchMat = barkMat;
  const nBranches = 6 + Math.floor(rng() * 4);
  const clusters: THREE.Vector3[] = [];
  for (let b = 0; b < nBranches; b++) {
    const y = 26 + rng() * 30;
    const a = rng() * Math.PI * 2;
    const len = 10 + rng() * 10;
    const end = new THREE.Vector3(Math.cos(a) * len, y + 6 + rng() * 8, Math.sin(a) * len);
    const start = new THREE.Vector3(0, y, 0);
    const dir = end.clone().sub(start);
    const br = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.12, radius * 0.3, dir.length(), 10), branchMat);
    br.position.copy(start).addScaledVector(dir, 0.5);
    br.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    br.castShadow = true;
    group.add(br);
    clusters.push(end);
  }
  clusters.push(new THREE.Vector3(0, 62, 0));

  const perCluster = 70;
  const leaves = new THREE.InstancedMesh(leafCardGeo, leafMat!, clusters.length * perCluster);
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  let i = 0;
  const canopy: { at: THREE.Vector3; r: number }[] = [];
  for (const center of clusters) {
    const cr = 6 + rng() * 4;
    canopy.push({ at: center.clone(), r: cr });
    for (let k = 0; k < perCluster; k++) {
      const d = new THREE.Vector3(rng() - 0.5, (rng() - 0.5) * 0.7, rng() - 0.5).normalize().multiplyScalar(Math.cbrt(rng()) * cr);
      const p = center.clone().add(d);
      m.compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(rng() * 6.28, rng() * 6.28, rng() * 6.28)), new THREE.Vector3(1, 1, 1).multiplyScalar(4 + rng() * 3));
      leaves.setMatrixAt(i, m);
      const shade = 0.55 + 0.45 * smoothstep(-cr, cr, d.y) ;
      leaves.setColorAt(i, c.setRGB(shade * (0.9 + rng() * 0.2), shade, shade * (0.85 + rng() * 0.2)));
      i++;
    }
  }
  leaves.castShadow = true;
  leaves.computeBoundingSphere();
  group.add(leaves);
  return { group, trunk, radius: radius * 1.05, roots, canopy };
}

/** A one-way platform in tree-local space: centre, radius and top height. */
export interface TreePlatform { x: number; z: number; r: number; top: number }

let deckMat: THREE.MeshStandardMaterial | null = null;
let padMat: THREE.MeshStandardMaterial | null = null;

/**
 * Treetop platforms for a giant tree: a round plank deck ringing the trunk high
 * up, plus a couple of big leaf pads out under the branch-end canopies. They're
 * one-way: jump, glide, grapple or rocket up through them and land on top.
 * Uses its own RNG (seeded per tree) so the rest of the chunk generates unchanged.
 */
export function makeTreePlatforms(seed: number, radius: number, canopy: { at: THREE.Vector3; r: number }[], plank: THREE.Texture): { group: THREE.Group; platforms: TreePlatform[] } {
  const rng = mulberry32(seed);
  if (!deckMat) {
    const map = plank.clone();
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(3, 3);
    map.needsUpdate = true;
    deckMat = new THREE.MeshStandardMaterial({ map, roughness: 0.85 });
    padMat = new THREE.MeshStandardMaterial({ color: 0x5f9a3a, roughness: 0.6, side: THREE.DoubleSide, emissive: 0x0e2a08 });
  }
  const group = new THREE.Group();
  const platforms: TreePlatform[] = [];
  // Main deck around the trunk
  const deckY = 30 + rng() * 4;
  const deckR = radius * 1.3 + 3.2;
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(deckR, deckR * 0.92, 0.35, 40), deckMat);
  deck.position.y = deckY - 0.175;
  deck.castShadow = deck.receiveShadow = true;
  group.add(deck);
  // Rim log and support struts back to the trunk
  const rim = new THREE.Mesh(new THREE.TorusGeometry(deckR, 0.12, 8, 48), deckMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = deckY;
  group.add(rim);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const from = new THREE.Vector3(Math.cos(a) * radius * 0.9, deckY - 4, Math.sin(a) * radius * 0.9);
    const to = new THREE.Vector3(Math.cos(a) * deckR * 0.85, deckY - 0.3, Math.sin(a) * deckR * 0.85);
    const dir = to.clone().sub(from);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, dir.length(), 6), deckMat);
    strut.position.copy(from).addScaledVector(dir, 0.5);
    strut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    group.add(strut);
  }
  platforms.push({ x: 0, z: 0, r: deckR, top: deckY });
  // Leaf pads under two of the branch-end canopies (skip the crown cluster on the trunk axis)
  const ends = canopy.filter((c) => Math.hypot(c.at.x, c.at.z) > 4).sort(() => rng() - 0.5).slice(0, 2);
  for (const c of ends) {
    const top = c.at.y - c.r * 0.45 - 0.6;
    const pr = 2.4 + rng() * 0.8;
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(pr, pr * 0.85, 0.22, 20), padMat!);
    pad.position.set(c.at.x, top - 0.11, c.at.z);
    pad.castShadow = pad.receiveShadow = true;
    group.add(pad);
    platforms.push({ x: c.at.x, z: c.at.z, r: pr, top });
  }
  return { group, platforms };
}

// ---------------------------------------------------------------------------
// Sunflowers
// ---------------------------------------------------------------------------

const sunflowerHeads: THREE.BufferGeometry[] = [];
let leafGeoCache: THREE.BufferGeometry | null = null;
export const plantMaterial = vcMat({ roughness: 0.65, side: THREE.DoubleSide });

function sunflowerHead(variant: number): THREE.BufferGeometry {
  if (sunflowerHeads[variant]) return sunflowerHeads[variant];
  const rng = mulberry32(3000 + variant);
  const parts: THREE.BufferGeometry[] = [];
  const R = 1.25;
  // Green back
  parts.push(prep(new THREE.SphereGeometry(R * 1.02, 32, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), col(0x587a2a),
    mat4(new THREE.Vector3(0, 0, -0.05), new THREE.Euler(-Math.PI / 2, 0, 0), new THREE.Vector3(1, 1, 0.35))));
  // Seeds in a golden-angle spiral
  const N = 460;
  const seed = new THREE.IcosahedronGeometry(1, 0);
  for (let i = 0; i < N; i++) {
    const t = Math.sqrt(i / N);
    const r = R * 0.98 * t, a = i * 2.399963;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    const z = 0.18 * (1 - t * t) + 0.02;
    const cc = new THREE.Color().setHSL(0.08 - t * 0.02, 0.5 - t * 0.2, 0.12 + (1 - t) * 0.18 + rng() * 0.05);
    if (t < 0.25) cc.lerp(col(0x6b7a2a), (0.25 - t) * 3);
    const s = 0.045 + t * 0.03;
    parts.push(prep(seed.clone(), cc, mat4(new THREE.Vector3(x, y, z), new THREE.Euler(0, 0, a), new THREE.Vector3(s * 1.6, s, s * 0.8))));
  }
  // Petals: two staggered rings, cupped
  const petalShape = new THREE.Shape();
  petalShape.moveTo(0, 0);
  petalShape.bezierCurveTo(0.16, 0.25, 0.14, 0.75, 0, 1);
  petalShape.bezierCurveTo(-0.14, 0.75, -0.16, 0.25, 0, 0);
  const petal = new THREE.ShapeGeometry(petalShape, 8);
  const pp = petal.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pp.count; i++) pp.setZ(i, pp.getX(i) * pp.getX(i) * 1.8 + pp.getY(i) * pp.getY(i) * 0.12);
  petal.computeVertexNormals();
  for (let ring = 0; ring < 2; ring++) {
    const n = 26;
    for (let k = 0; k < n; k++) {
      const a = ((k + ring * 0.5) / n) * Math.PI * 2;
      const len = 0.95 + rng() * 0.25;
      const m = new THREE.Matrix4()
        .makeRotationZ(a - Math.PI / 2)
        .multiply(new THREE.Matrix4().makeTranslation(0, R * 0.92, 0.05 - ring * 0.04))
        .multiply(new THREE.Matrix4().makeRotationX(-0.25 - ring * 0.15 + (rng() - 0.5) * 0.2))
        .multiply(new THREE.Matrix4().makeScale(1.25, len, 1));
      parts.push(prep(petal.clone(), (p) => new THREE.Color().setHSL(0.12 + rng() * 0.012, 0.95, 0.5 - Math.abs(p.z) * 0.1), m));
    }
  }
  const g = mergeGeometries(parts)!;
  g.computeBoundingSphere();
  sunflowerHeads[variant] = g;
  return g;
}

function sunflowerLeaf(): THREE.BufferGeometry {
  if (leafGeoCache) return leafGeoCache;
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.7, 0.2, 0.9, 1.1, 0, 2.2);
  s.bezierCurveTo(-0.9, 1.1, -0.7, 0.2, 0, 0);
  const g = new THREE.ShapeGeometry(s, 10);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, -y * y * 0.12 + Math.abs(x) * 0.25);
  }
  g.computeVertexNormals();
  leafGeoCache = prep(g, (pt) => col(0x3f6b22).lerp(col(0x6c9a35), Math.abs(pt.x) * 0.8));
  return leafGeoCache;
}

export function makeSunflower(rng: Rng): { group: THREE.Group; height: number; head: THREE.Mesh } {
  const group = new THREE.Group();
  const H = 8 + rng() * 5;
  const lean = new THREE.Vector3((rng() - 0.5) * 1.2, 0, (rng() - 0.5) * 1.2);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.3, 0),
    new THREE.Vector3(lean.x * 0.2, H * 0.35, lean.z * 0.2),
    new THREE.Vector3(lean.x * 0.6, H * 0.7, lean.z * 0.6),
    new THREE.Vector3(lean.x, H, lean.z),
  ]);
  const stalk = new THREE.Mesh(prep(new THREE.TubeGeometry(curve, 24, 0.2, 10, false), col(0x46682a)), plantMaterial);
  stalk.castShadow = true;
  group.add(stalk);

  const nLeaves = 5 + Math.floor(rng() * 3);
  for (let i = 0; i < nLeaves; i++) {
    const t = 0.15 + (i / nLeaves) * 0.7;
    const p = curve.getPoint(t);
    const leaf = new THREE.Mesh(sunflowerLeaf(), plantMaterial);
    leaf.position.copy(p);
    leaf.rotation.set(-1.0 - rng() * 0.3, rng() * Math.PI * 2, 0, 'YXZ');
    leaf.scale.setScalar(1.1 + (1 - t) * 0.8);
    leaf.castShadow = true;
    group.add(leaf);
  }

  const head = new THREE.Mesh(sunflowerHead(Math.floor(rng() * 3)), plantMaterial);
  const top = curve.getPoint(1);
  head.position.copy(top);
  head.rotation.set(0.55 + rng() * 0.2, rng() * Math.PI * 2, 0, 'YXZ');
  head.scale.setScalar(0.7);
  head.castShadow = true;
  group.add(head);
  return { group, height: H, head };
}

// ---------------------------------------------------------------------------
// Mushrooms
// ---------------------------------------------------------------------------

export type MushroomKind = 'amanita' | 'bolete' | 'parasol';
const mushroomCache = new Map<string, THREE.BufferGeometry>();

function mushroomGeometry(kind: MushroomKind, variant: number): THREE.BufferGeometry {
  const key = `${kind}:${variant}`;
  const hit = mushroomCache.get(key);
  if (hit) return hit;
  const rng = mulberry32(4000 + variant * 7 + kind.length);
  const spec = {
    amanita: { capR: 1, capH: 0.55, stemR: 0.22, stemH: 1.4, cap: 0xc8281e, stem: 0xf4eee0 },
    bolete: { capR: 1, capH: 0.6, stemR: 0.42, stemH: 1.0, cap: 0x7a4a26, stem: 0xd9c8a3 },
    parasol: { capR: 1.2, capH: 0.3, stemR: 0.12, stemH: 2.2, cap: 0xc9b08a, stem: 0xece2cf },
  }[kind];
  const parts: THREE.BufferGeometry[] = [];

  // Stem with bulbous base
  const stemPts: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const bulge = kind === 'bolete' ? 1 + 0.5 * Math.sin(t * Math.PI * 0.9) : 1 + 0.35 * Math.exp(-t * 8);
    stemPts.push(V(spec.stemR * bulge * (1 - t * 0.15), t * spec.stemH));
  }
  stemPts.unshift(V(0, 0));
  stemPts.push(V(0, spec.stemH));
  parts.push(prep(new THREE.LatheGeometry(stemPts, 20), (p) => col(spec.stem).multiplyScalar(0.8 + 0.2 * (p.y / spec.stemH))));
  if (kind === 'amanita') {
    // Skirt ring
    const ring = [V(spec.stemR * 1.05, spec.stemH * 0.78), V(spec.stemR * 1.9, spec.stemH * 0.68), V(spec.stemR * 1.85, spec.stemH * 0.66), V(spec.stemR * 1.02, spec.stemH * 0.75)];
    parts.push(prep(new THREE.LatheGeometry(ring, 20), col(0xf1ead8)));
  }

  // Cap (top dome + gills underside)
  const capPts: THREE.Vector2[] = [V(0, spec.capH)];
  for (let i = 1; i <= 16; i++) {
    const a = (i / 16) * (Math.PI / 2) * 1.08;
    capPts.push(V(Math.sin(a) * spec.capR, Math.cos(a) * spec.capH));
  }
  capPts.push(V(spec.capR * 0.93, -0.05), V(spec.stemR * 1.1, 0.0), V(0, 0.02));
  const capGeo = new THREE.LatheGeometry(capPts, 40);
  const off = rng() * 50;
  parts.push(prep(capGeo, (p, n) => {
    if (n.y < 0.1 && p.y < 0.05) return col(kind === 'bolete' ? 0xc9b25a : 0xe8dcc4); // gills / pores
    const c = col(spec.cap).multiplyScalar(0.8 + 0.3 * (p.y / spec.capH));
    if (kind === 'amanita') {
      const spot = fbm3(p.x * 4 + off, p.y * 4, p.z * 4, 2);
      if (spot > 0.35) c.lerp(col(0xfaf4e6), 0.95);
    } else if (kind === 'parasol') {
      c.lerp(col(0x6b4f33), smoothstep(0.6, 0.0, Math.hypot(p.x, p.z)) * 0.8);
    }
    return c;
  }, mat4(new THREE.Vector3(0, spec.stemH * 0.97, 0), new THREE.Euler(), 1)));

  const g = mergeGeometries(parts)!;
  g.userData = { capR: spec.capR, capTop: spec.stemH + spec.capH, stemR: spec.stemR, capBottom: spec.stemH * 0.95 };
  mushroomCache.set(key, g);
  return g;
}

export interface MushroomResult {
  mesh: THREE.Mesh;
  capR: number;
  capTop: number;
  capBottom: number;
  stemR: number;
}

export function makeMushroom(kind: MushroomKind, variant: number, scale: number): MushroomResult {
  const g = mushroomGeometry(kind, variant % 3);
  const mesh = new THREE.Mesh(g, plantMaterial);
  mesh.scale.setScalar(scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const u = g.userData as { capR: number; capTop: number; stemR: number; capBottom: number };
  return { mesh, capR: u.capR * scale, capTop: u.capTop * scale, capBottom: u.capBottom * scale, stemR: u.stemR * scale };
}

// ---------------------------------------------------------------------------
// Ground cover (instanced decor)
// ---------------------------------------------------------------------------

let daisyGeo: THREE.BufferGeometry | null = null;
export function daisyGeometry(): THREE.BufferGeometry {
  if (daisyGeo) return daisyGeo;
  const parts: THREE.BufferGeometry[] = [];
  parts.push(prep(new THREE.CylinderGeometry(0.018, 0.025, 1, 5), col(0x4f7f2a), mat4(new THREE.Vector3(0, 0.5, 0), new THREE.Euler(), 1)));
  parts.push(prep(new THREE.SphereGeometry(0.07, 10, 6), col(0xf2b51c), mat4(new THREE.Vector3(0, 1.0, 0), new THREE.Euler(), new THREE.Vector3(1, 0.5, 1))));
  const petal = new THREE.PlaneGeometry(0.05, 0.2, 1, 4);
  const pp = petal.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pp.count; i++) pp.setZ(i, (pp.getY(i) + 0.1) * (pp.getY(i) + 0.1) * 1.4 - Math.abs(pp.getX(i)) * 0.3);
  petal.computeVertexNormals();
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const m = new THREE.Matrix4()
      .makeTranslation(0, 1.0, 0)
      .multiply(new THREE.Matrix4().makeRotationY(a))
      .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2 + 0.25))
      .multiply(new THREE.Matrix4().makeTranslation(0, 0.13, 0));
    parts.push(prep(petal.clone(), col(0xfbfbf6), m));
  }
  daisyGeo = mergeGeometries(parts)!;
  return daisyGeo;
}

let dandelionGeo: THREE.BufferGeometry | null = null;
export function dandelionGeometry(): THREE.BufferGeometry {
  if (dandelionGeo) return dandelionGeo;
  const parts: THREE.BufferGeometry[] = [];
  parts.push(prep(new THREE.CylinderGeometry(0.02, 0.025, 1, 5), col(0x6a8f3a), mat4(new THREE.Vector3(0, 0.5, 0), new THREE.Euler(), 1)));
  const floret = new THREE.ConeGeometry(0.012, 0.12, 3);
  const rng = mulberry32(5);
  for (let k = 0; k < 70; k++) {
    const d = new THREE.Vector3(rng() - 0.5, rng() * 0.8, rng() - 0.5).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(0, 1.0, 0).addScaledVector(d, 0.06), q, new THREE.Vector3(1, 1, 1));
    parts.push(prep(floret.clone(), new THREE.Color().setHSL(0.13, 0.95, 0.5 + rng() * 0.08), m));
  }
  dandelionGeo = mergeGeometries(parts)!;
  return dandelionGeo;
}

let cloverGeo: THREE.BufferGeometry | null = null;
export function cloverGeometry(): THREE.BufferGeometry {
  if (cloverGeo) return cloverGeo;
  const parts: THREE.BufferGeometry[] = [];
  parts.push(prep(new THREE.CylinderGeometry(0.008, 0.01, 0.25, 4), col(0x587f2c), mat4(new THREE.Vector3(0, 0.125, 0), new THREE.Euler(), 1)));
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.09, 0.02, 0.12, 0.14, 0.05, 0.15);
  s.bezierCurveTo(0.02, 0.15, 0, 0.12, 0, 0.11);
  s.bezierCurveTo(0, 0.12, -0.02, 0.15, -0.05, 0.15);
  s.bezierCurveTo(-0.12, 0.14, -0.09, 0.02, 0, 0);
  const leaf = new THREE.ShapeGeometry(s, 8);
  const lp = leaf.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < lp.count; i++) {
    const x = lp.getX(i), y = lp.getY(i);
    lp.setZ(i, Math.abs(x) * 0.35 - (x * x + (y - 0.08) * (y - 0.08)) * 1.2); // midrib fold + cup
  }
  leaf.computeVertexNormals();
  for (let k = 0; k < 3; k++) {
    const m = new THREE.Matrix4()
      .makeTranslation(0, 0.25, 0)
      .multiply(new THREE.Matrix4().makeRotationY((k / 3) * Math.PI * 2))
      .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2 + 0.2));
    parts.push(prep(leaf.clone(), (p) => col(0x3e7a24).lerp(col(0xa8c98a), smoothstep(0.06, 0.09, Math.hypot(p.x, p.z - 0)) * 0.3), m));
  }
  cloverGeo = mergeGeometries(parts)!;
  return cloverGeo;
}

let pebbleGeo: THREE.BufferGeometry | null = null;
export function pebbleGeometry(): THREE.BufferGeometry {
  if (pebbleGeo) return pebbleGeo;
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 2);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const r = 1 + fbm3(x * 1.5, y * 1.5, z * 1.5, 2) * 0.25;
    pos.setXYZ(i, x * r * 1.2, Math.max(-0.2, y * r * 0.6), z * r);
  }
  g.computeVertexNormals();
  pebbleGeo = prep(g, col(0xffffff));
  return pebbleGeo;
}

let fallenLeafGeo: THREE.BufferGeometry | null = null;
export function fallenLeafGeometry(): THREE.BufferGeometry {
  if (fallenLeafGeo) return fallenLeafGeo;
  const s = new THREE.Shape();
  s.moveTo(0, -0.5);
  s.bezierCurveTo(0.35, -0.2, 0.3, 0.3, 0, 0.5);
  s.bezierCurveTo(-0.3, 0.3, -0.35, -0.2, 0, -0.5);
  const g = new THREE.ShapeGeometry(s, 6);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.abs(p.getX(i)) * 0.25 + Math.sin(p.getY(i) * 3) * 0.03);
  g.computeVertexNormals();
  fallenLeafGeo = prep(g, (pt) => col(0xffffff).multiplyScalar(0.8 + 0.2 * (1 - Math.abs(pt.x) * 2)),
    new THREE.Matrix4().makeRotationX(-Math.PI / 2));
  return fallenLeafGeo;
}

export const decorMaterial = vcMat({ roughness: 0.7, side: THREE.DoubleSide });

// ---------------------------------------------------------------------------
// Tapered tube (roots, stems)
// ---------------------------------------------------------------------------

export function taperedTube(curve: THREE.Curve<THREE.Vector3>, segs: number, radial: number, r0: number, r1: number): THREE.BufferGeometry {
  const g = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const c = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    curve.getPointAt(i / segs, c);
    const r = r0 + (r1 - r0) * (i / segs);
    for (let j = 0; j <= radial; j++) {
      const idx = i * (radial + 1) + j;
      p.fromBufferAttribute(pos, idx).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(idx, p.x, p.y, p.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
// Puffballs (spore trampolines)
// ---------------------------------------------------------------------------

const puffCache: THREE.BufferGeometry[] = [];
export const puffballMaterial = vcMat({ roughness: 0.92 });

export function puffballGeometry(variant: number): THREE.BufferGeometry {
  if (puffCache[variant]) return puffCache[variant];
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 4);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cream = col(0xeee6d2), tan = col(0xb89f74), speck = col(0x8a7350), c = new THREE.Color();
  const off = variant * 13.7;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const wart = Math.max(0, fbm3(x * 6 + off, y * 6, z * 6, 2) - 0.1) * 0.12;
    const r = 1 + wart + fbm3(x * 1.5, y * 1.5 + off, z * 1.5, 2) * 0.08;
    x *= r; y *= r; z *= r;
    y *= 0.78;
    if (y < 0) { const pinch = 1 - Math.min(0.45, -y * 0.55); x *= pinch; z *= pinch; }
    y = Math.max(y, -0.62);
    pos.setXYZ(i, x, y + 0.62, z);
    c.copy(cream).lerp(tan, smoothstep(0.4, -0.5, y)).lerp(speck, wart > 0.05 ? 0.5 : 0);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  puffCache[variant] = g;
  return g;
}

// ---------------------------------------------------------------------------
// Glowcaps (bioluminescent mushroom clusters)
// ---------------------------------------------------------------------------

export const glowcapMaterial = new THREE.MeshStandardMaterial({ color: 0x9fe8d6, emissive: 0x1fffc8, emissiveIntensity: 0.2, roughness: 0.45 });
export const glowStemMaterial = vcMat({ roughness: 0.7 });

export function makeGlowcapCluster(rng: Rng, count: number): THREE.Group {
  const caps: THREE.BufferGeometry[] = [];
  const stems: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 0.45;
    const h = 0.12 + rng() * 0.3, cr = 0.04 + rng() * 0.06;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const lean = new THREE.Euler((rng() - 0.5) * 0.4, 0, (rng() - 0.5) * 0.4);
    const m = mat4(new THREE.Vector3(x, 0, z), lean, 1);
    stems.push(prep(new THREE.CylinderGeometry(0.008, 0.013, h, 6).translate(0, h / 2, 0), col(0xd9e6dc), m));
    const capPts = [V(0, cr * 0.9), V(cr * 0.6, cr * 0.75), V(cr, cr * 0.25), V(cr * 0.95, 0), V(0.01, 0.005)];
    const capGeo = new THREE.LatheGeometry(capPts, 14).translate(0, h, 0);
    capGeo.applyMatrix4(m);
    caps.push(capGeo.index ? capGeo.toNonIndexed() : capGeo);
  }
  for (const c of caps) for (const n of Object.keys(c.attributes)) if (n !== 'position' && n !== 'normal') c.deleteAttribute(n);
  const g = new THREE.Group();
  const capMesh = new THREE.Mesh(mergeGeometries(caps)!, glowcapMaterial);
  const stemMesh = new THREE.Mesh(mergeGeometries(stems)!, glowStemMaterial);
  capMesh.castShadow = stemMesh.castShadow = true;
  g.add(capMesh, stemMesh);
  return g;
}

// ---------------------------------------------------------------------------
// Dandelion clocks (grab one to glide)
// ---------------------------------------------------------------------------

export function makeDandelionClock(rng: Rng, headGeo: THREE.BufferGeometry, headMat: THREE.Material): { group: THREE.Group; height: number } {
  const group = new THREE.Group();
  const H = 1.3 + rng() * 0.8;
  const lean = (rng() - 0.5) * 0.25;
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, -0.05, 0), new THREE.Vector3(lean * H * 0.3, H * 0.6, 0), new THREE.Vector3(lean * H, H, lean * 0.2));
  const stem = new THREE.Mesh(prep(taperedTube(curve, 10, 6, 0.022, 0.014), col(0x7a9a45)), plantMaterial);
  stem.castShadow = true;
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.copy(curve.getPoint(1));
  head.scale.setScalar(1.6);
  head.castShadow = true;
  // Basal rosette of toothed leaves
  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0);
  for (let i = 1; i <= 6; i++) leafShape.lineTo(0.05 + (i % 2) * 0.03, i * 0.07);
  leafShape.lineTo(0, 0.5);
  for (let i = 6; i >= 1; i--) leafShape.lineTo(-0.05 - (i % 2) * 0.03, i * 0.07);
  const leafGeo = new THREE.ShapeGeometry(leafShape);
  for (let k = 0; k < 5; k++) {
    const leaf = new THREE.Mesh(prep(leafGeo.clone(), col(0x4c7a2a)), plantMaterial);
    leaf.rotation.set(-1.35, (k / 5) * Math.PI * 2 + rng(), 0, 'YXZ');
    group.add(leaf);
  }
  group.add(stem, head);
  group.userData.head = head;
  return { group, height: H };
}

// ---------------------------------------------------------------------------
// Ground clutter: twigs, acorns, moss
// ---------------------------------------------------------------------------

let twigGeo: THREE.BufferGeometry | null = null;
export function twigGeometry(): THREE.BufferGeometry {
  if (twigGeo) return twigGeo;
  const main = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.5, 0.03, 0), new THREE.Vector3(-0.1, 0.05, 0.06), new THREE.Vector3(0.3, 0.04, -0.03), new THREE.Vector3(0.55, 0.03, 0.02)]);
  const branch = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0.05, 0.05, 0.03), new THREE.Vector3(0.15, 0.06, 0.15), new THREE.Vector3(0.22, 0.05, 0.3));
  const bark = (p: THREE.Vector3) => col(0x5a4632).multiplyScalar(0.8 + 0.3 * Math.sin(p.x * 40) * 0.5);
  twigGeo = mergeGeometries([prep(taperedTube(main, 16, 6, 0.035, 0.018), bark), prep(taperedTube(branch, 8, 5, 0.018, 0.008), bark)])!;
  return twigGeo;
}

let acornGeo: THREE.BufferGeometry | null = null;
export function acornGeometry(): THREE.BufferGeometry {
  if (acornGeo) return acornGeo;
  const nutPts: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    nutPts.push(V(Math.sin(t * Math.PI) * 0.07 * (1 - t * 0.35), t * 0.18 - 0.09));
  }
  const nut = prep(new THREE.LatheGeometry(nutPts, 16), (p) => col(0x9c6b33).lerp(col(0x6b4520), smoothstep(-0.05, 0.08, p.y)));
  const capPts = [V(0, 0.06), V(0.05, 0.055), V(0.075, 0.03), V(0.075, 0.005), V(0.06, 0.0)];
  const cap = prep(new THREE.LatheGeometry(capPts, 16), (p) => col(0x6e5434).multiplyScalar(0.8 + 0.25 * Math.abs(Math.sin(Math.atan2(p.z, p.x) * 10 + p.y * 120))),
    new THREE.Matrix4().makeTranslation(0, 0.04, 0));
  const g = mergeGeometries([nut, cap])!;
  g.rotateZ(Math.PI / 2);
  g.translate(0, 0.065, 0);
  acornGeo = g;
  return g;
}

let mossGeo: THREE.BufferGeometry | null = null;
export function mossGeometry(): THREE.BufferGeometry {
  if (mossGeo) return mossGeo;
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 3);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const r = 1 + fbm3(x * 4, y * 4, z * 4, 3) * 0.35 + Math.max(0, fbm3(x * 14, y * 14, z * 14, 2)) * 0.25;
    p.setXYZ(i, x * r, Math.max(-0.05, y * r * 0.6), z * r);
  }
  g.computeVertexNormals();
  mossGeo = prep(g, (pt) => col(0x2c4a16).lerp(col(0x5f7f2c), smoothstep(0, 0.5, pt.y)).multiplyScalar(0.8 + fbm3(pt.x * 9, pt.y * 9, pt.z * 9, 2) * 0.5));
  return mossGeo;
}
