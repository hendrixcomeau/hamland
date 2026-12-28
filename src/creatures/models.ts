import * as THREE from 'three';
import { createFurUniforms, makeFurMaterial } from '../render/FurMaterial';
import { mulberry32 } from '../util/noise';
import { sdEllipsoid, smin, surfaceNets } from '../util/SurfaceNets';

/** Geometries shared between instances; never disposed per creature. */
export const sharedGeometries = new WeakSet<THREE.BufferGeometry>();

const S = new THREE.SphereGeometry(1, 16, 12);
sharedGeometries.add(S);

function blob(mat: THREE.Material, pos: [number, number, number], scale: [number, number, number], parent: THREE.Object3D): THREE.Mesh {
  const m = new THREE.Mesh(S, mat);
  m.position.set(...pos);
  m.scale.set(...scale);
  m.castShadow = true;
  parent.add(m);
  return m;
}

function limb(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, parent: THREE.Object3D): THREE.Mesh {
  const d = b.clone().sub(a);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.7, r, d.length(), 6), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  m.castShadow = true;
  parent.add(m);
  return m;
}

function antenna(from: THREE.Vector3, ctrl: THREE.Vector3, to: THREE.Vector3, r: number, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, ctrl, to), 12, r, 4), mat);
  m.userData.noAO = true;
  return m;
}

// ---------------------------------------------------------------------------
// Cricket
// ---------------------------------------------------------------------------

export interface CricketParts { root: THREE.Group; hindLegs: THREE.Group[]; antennae: THREE.Group }

export function makeCricket(): CricketParts {
  const root = new THREE.Group();
  const body = new THREE.MeshPhysicalMaterial({ color: 0x2a1c12, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  const wing = new THREE.MeshPhysicalMaterial({ color: 0x5a3f28, roughness: 0.4, clearcoat: 0.8 });
  const leg = new THREE.MeshStandardMaterial({ color: 0x3a2818, roughness: 0.5 });
  const eye = new THREE.MeshPhysicalMaterial({ color: 0x111111, roughness: 0.1, clearcoat: 1 });

  blob(body, [0, 0.06, -0.07], [0.052, 0.045, 0.1], root);
  blob(body, [0, 0.066, 0.03], [0.045, 0.043, 0.045], root);
  blob(body, [0, 0.07, 0.075], [0.038, 0.04, 0.036], root);
  blob(wing, [0, 0.093, -0.05], [0.046, 0.014, 0.095], root);
  for (const s of [-1, 1]) blob(eye, [0.028 * s, 0.085, 0.088], [0.013, 0.013, 0.013], root);
  // cerci
  for (const s of [-1, 1]) limb(new THREE.Vector3(0.015 * s, 0.06, -0.16), new THREE.Vector3(0.04 * s, 0.07, -0.24), 0.004, leg, root);

  const antennae = new THREE.Group();
  for (const s of [-1, 1]) {
    antennae.add(antenna(new THREE.Vector3(0.012 * s, 0.09, 0.1), new THREE.Vector3(0.08 * s, 0.2, 0.2), new THREE.Vector3(0.14 * s, 0.12, -0.05), 0.0025, leg));
  }
  root.add(antennae);

  // front/middle legs
  for (const s of [-1, 1]) {
    for (const [z, reach] of [[0.05, 0.08], [0.0, 0.03]] as const) {
      const hip = new THREE.Vector3(0.035 * s, 0.055, z);
      const knee = new THREE.Vector3(0.07 * s, 0.06, z + reach * 0.4);
      const foot = new THREE.Vector3(0.09 * s, 0.0, z + reach);
      limb(hip, knee, 0.007, leg, root);
      limb(knee, foot, 0.005, leg, root);
    }
  }
  // big jumping hind legs
  const hindLegs: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    g.position.set(0.04 * s, 0.06, -0.03);
    const femur = blob(body, [0.02 * s, 0.035, -0.05], [0.016, 0.024, 0.07], g);
    femur.rotation.x = 0.6;
    const knee = new THREE.Vector3(0.03 * s, 0.075, -0.115);
    limb(knee, new THREE.Vector3(0.04 * s, -0.06, -0.12), 0.006, leg, g);
    root.add(g);
    hindLegs.push(g);
  }
  root.scale.setScalar(1.25);
  return { root, hindLegs, antennae };
}

// ---------------------------------------------------------------------------
// Ladybug
// ---------------------------------------------------------------------------

export interface LadybugParts { root: THREE.Group; elytra: THREE.Group[]; wings: THREE.Mesh[] }

export function makeLadybug(seed: number): LadybugParts {
  const rng = mulberry32(seed);
  const root = new THREE.Group();
  const black = new THREE.MeshPhysicalMaterial({ color: 0x0c0c0c, roughness: 0.25, clearcoat: 1 });
  const red = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05 });
  const R = 0.08;
  const spots = Array.from({ length: 7 }, () => new THREE.Vector3(rng() - 0.5, 0.4 + rng() * 0.6, rng() - 0.5).normalize());
  const elytra: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const hinge = new THREE.Group();
    hinge.position.set(0, 0.04, 0.05);
    const g = new THREE.SphereGeometry(R, 28, 14, s < 0 ? -Math.PI / 2 : Math.PI / 2, Math.PI, 0, Math.PI / 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    const col = new Float32Array(p.count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      const spot = spots.some((sp) => v.distanceTo(new THREE.Vector3(sp.x * s, sp.y, sp.z)) < 0.24);
      const c = spot ? [0.02, 0.02, 0.02] : [0.75, 0.04, 0.03];
      col.set(c, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const half = new THREE.Mesh(g, red);
    half.scale.set(1, 0.75, 1.2);
    half.position.set(0, 0, -0.05);
    half.castShadow = true;
    hinge.add(half);
    root.add(hinge);
    elytra.push(hinge);
  }
  blob(black, [0, 0.035, -0.01], [0.072, 0.03, 0.09], root); // underside
  const pron = blob(black, [0, 0.04, 0.065], [0.055, 0.035, 0.035], root);
  pron.rotation.x = -0.2;
  const white = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.4 });
  for (const s of [-1, 1]) blob(white, [0.033 * s, 0.05, 0.075], [0.014, 0.012, 0.012], root);
  blob(black, [0, 0.03, 0.095], [0.03, 0.024, 0.022], root);
  for (const s of [-1, 1]) for (const z of [0.05, 0.0, -0.05]) limb(new THREE.Vector3(0.04 * s, 0.025, z), new THREE.Vector3(0.085 * s, 0.0, z + 0.015), 0.004, black, root);

  const wingMat = new THREE.MeshPhysicalMaterial({ color: 0xc9b99a, roughness: 0.2, transparent: true, opacity: 0.55, side: THREE.DoubleSide, iridescence: 0.6 });
  const wings: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.07), wingMat);
    w.geometry.translate(0.08 * s, 0, 0);
    w.rotation.x = -Math.PI / 2;
    w.position.set(0, 0.075, -0.01);
    w.visible = false;
    w.userData.noAO = true;
    root.add(w);
    wings.push(w);
  }
  root.scale.setScalar(1.3);
  return { root, elytra, wings };
}

// ---------------------------------------------------------------------------
// Butterflies
// ---------------------------------------------------------------------------

export type ButterflySpecies = 'monarch' | 'white' | 'blue';
const wingTexCache = new Map<ButterflySpecies, THREE.Texture>();

function wingTexture(species: ButterflySpecies): THREE.Texture {
  const hit = wingTexCache.get(species);
  if (hit) return hit;
  const W = 256;
  const c = document.createElement('canvas');
  c.width = c.height = W;
  const ctx = c.getContext('2d')!;
  const fore = new Path2D();
  fore.moveTo(4, 120);
  fore.bezierCurveTo(40, 20, 150, 0, 245, 18);
  fore.bezierCurveTo(250, 60, 200, 110, 120, 128);
  fore.closePath();
  const hind = new Path2D();
  hind.moveTo(4, 128);
  hind.bezierCurveTo(90, 120, 190, 140, 200, 190);
  hind.bezierCurveTo(190, 240, 90, 250, 20, 200);
  hind.closePath();
  const base = { monarch: '#f0861a', white: '#f6f4ec', blue: '#3a7bff' }[species];
  const ink = { monarch: '#1a120c', white: '#2a2a2a', blue: '#0d1530' }[species];
  for (const shape of [fore, hind]) {
    ctx.fillStyle = base;
    ctx.fill(shape);
    ctx.save();
    ctx.clip(shape);
    // soft gradient toward the body
    const g = ctx.createRadialGradient(0, 128, 10, 0, 128, 220);
    g.addColorStop(0, species === 'blue' ? 'rgba(120,200,255,0.6)' : 'rgba(0,0,0,0.25)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, W);
    ctx.strokeStyle = ink;
    if (species === 'monarch') {
      ctx.lineWidth = 3.5;
      for (let i = 0; i < 9; i++) {
        const a = -1.1 + i * 0.27;
        ctx.beginPath();
        ctx.moveTo(4, 125);
        ctx.quadraticCurveTo(80 + Math.cos(a) * 40, 125 + Math.sin(a) * 60, 4 + Math.cos(a) * 260, 125 + Math.sin(a) * 260);
        ctx.stroke();
      }
    }
    ctx.lineWidth = species === 'white' ? 0 : 26;
    if (ctx.lineWidth) ctx.stroke(shape);
    if (species === 'white') {
      ctx.fillStyle = ink;
      ctx.beginPath(); ctx.ellipse(225, 30, 30, 18, 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(150, 75, 10, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 26; i++) {
        const t = i / 26;
        const x = 30 + t * 210, y = species === 'monarch' ? 14 + Math.sin(t * 3) * 6 + (i % 2) * 8 : 22 + (i % 2) * 6;
        ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  wingTexCache.set(species, tex);
  return tex;
}

export interface ButterflyParts { root: THREE.Group; wings: THREE.Group[] }

export function makeButterfly(species: ButterflySpecies): ButterflyParts {
  const root = new THREE.Group();
  const mat = new THREE.MeshPhysicalMaterial({
    map: wingTexture(species), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.55,
    iridescence: species === 'blue' ? 1 : 0, iridescenceIOR: 1.6, sheen: species === 'white' ? 0.6 : 0.2,
  });
  const wings: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const hinge = new THREE.Group();
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.36), mat);
    plane.geometry.translate(0.18, 0, 0);
    plane.rotation.x = Math.PI / 2; // canvas top (forewing) faces forward
    plane.scale.x = s;
    plane.castShadow = true;
    plane.userData.noAO = true;
    hinge.add(plane);
    hinge.position.y = 0.02;
    root.add(hinge);
    wings.push(hinge);
  }
  const body = new THREE.MeshStandardMaterial({ color: 0x1b1814, roughness: 0.6 });
  blob(body, [0, 0.015, -0.02], [0.012, 0.012, 0.07], root);
  blob(body, [0, 0.02, 0.06], [0.014, 0.014, 0.016], root);
  for (const s of [-1, 1]) {
    root.add(antenna(new THREE.Vector3(0.005 * s, 0.025, 0.07), new THREE.Vector3(0.02 * s, 0.06, 0.11), new THREE.Vector3(0.04 * s, 0.07, 0.16), 0.0018, body));
    blob(body, [0.04 * s, 0.07, 0.16], [0.006, 0.006, 0.01], root);
  }
  root.scale.setScalar(1.6);
  return { root, wings };
}

// ---------------------------------------------------------------------------
// Rat
// ---------------------------------------------------------------------------

function ratSDF(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  let d = sdEllipsoid(x, y, z, 0, 0.2, -0.05, 0.15, 0.14, 0.36);
  d = smin(d, sdEllipsoid(ax, y, z, 0.085, 0.16, -0.22, 0.11, 0.12, 0.15), 0.08);
  d = smin(d, sdEllipsoid(x, y, z, 0, 0.215, 0.3, 0.085, 0.085, 0.15), 0.08);
  d = smin(d, sdEllipsoid(x, y, z, 0, 0.195, 0.45, 0.04, 0.036, 0.1), 0.06);
  return Math.max(d, 0.04 - y);
}

let ratGeo: THREE.BufferGeometry | null = null;
function ratGeometry(): THREE.BufferGeometry {
  if (ratGeo) return ratGeo;
  const g = surfaceNets(ratSDF, new THREE.Vector3(-0.24, 0, -0.45), new THREE.Vector3(0.24, 0.4, 0.55), 0.012);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const coat = new Float32Array(pos.count * 3);
  const furLen = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const ny = nor.getY(i), z = pos.getZ(i);
    const t = Math.min(1, Math.max(0, (-ny - 0.1) / 0.6));
    coat[i * 3] = t * 0.8;
    coat[i * 3 + 1] = Math.max(0, ny - 0.5) * 1.2;
    coat[i * 3 + 2] = 0;
    furLen[i] = z > 0.38 ? 0.01 : 0.028;
  }
  g.setAttribute('coat', new THREE.BufferAttribute(coat, 3));
  g.setAttribute('furLen', new THREE.BufferAttribute(furLen, 1));
  g.computeBoundingSphere();
  g.boundingSphere!.radius += 0.1;
  sharedGeometries.add(g);
  ratGeo = g;
  return g;
}

export interface RatParts { root: THREE.Group; body: THREE.Group; head: THREE.Group; tail: THREE.Group[]; paws: THREE.Mesh[]; fur: ReturnType<typeof createFurUniforms>; eyes: THREE.MeshPhysicalMaterial; shells: THREE.Mesh[]; outline: THREE.Mesh; furStep?: number }

/**
 * Fur level-of-detail: a distant rat only needs a few of its 12 shells (each is
 * a full extra draw of the body with blending). Cheap to call every frame.
 */
/** Rats light up (fur glow + blazing eyes) once they've spotted you; k = 0..1. */
export function setRatAlertGlow(parts: RatParts, k: number, extra = 0): void {
  parts.fur.uGlow.value = 0.04 + k * 0.95 + extra;
  parts.eyes.emissiveIntensity = 0.6 + k * 10;
  // Bold white outline while it can see you (and can shoot you); thickens when winding up
  const o = parts.outline;
  const reveal = !!o.userData.reveal;
  o.visible = k > 0.12 || reveal;
  const m = o.material as THREE.ShaderMaterial;
  if (reveal) {
    // Sonar x-ray: a red silhouette you can see through rock
    m.uniforms.uWidth.value = 0.6;
    m.uniforms.uColor.value.setRGB(1, 0.25, 0.2);
  } else if (o.visible) {
    m.uniforms.uWidth.value = Math.min(1, k) * (1 + Math.min(1, extra) * 0.6);
    m.uniforms.uColor.value.setRGB(1, 1, 1);
  }
}

/** Squeak-sonar: show this rat through walls (x-ray silhouette) while `on`. */
export function setRatReveal(parts: RatParts, on: boolean): void {
  const o = parts.outline;
  if (!!o.userData.reveal === on) return;
  o.userData.reveal = on;
  const m = o.material as THREE.ShaderMaterial;
  m.depthTest = !on;
  m.transparent = on;
  m.side = on ? THREE.FrontSide : THREE.BackSide;
  o.renderOrder = on ? 20 : 0;
  m.needsUpdate = true;
}

/**
 * Inverted-hull outline: the rat body pushed out along its normals, drawn back
 * faces only in flat white. The push grows with camera distance so the outline
 * stays a few pixels thick even for far-away rats.
 */
function makeOutlineMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uWidth: { value: 1 }, uColor: { value: new THREE.Color(1, 1, 1) } },
    vertexShader: `
      uniform float uWidth;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        float d = max(1.0, -mv.z);
        mv.xyz += n * uWidth * (0.045 + d * 0.0045);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 uColor; void main() { gl_FragColor = vec4(uColor, 0.75); }`,
    side: THREE.BackSide,
  });
}

export function setRatFurLod(parts: RatParts, dist: number): void {
  const step = dist < 9 ? 1 : dist < 22 ? 2 : dist < 45 ? 4 : 11;
  if (parts.furStep === step) return;
  parts.furStep = step;
  const n = parts.shells.length;
  parts.shells.forEach((m, i) => (m.visible = i === 0 || i === n - 1 || i % step === 0));
}

export function makeRat(look: { fur?: number; belly?: number; patch?: number; glow?: number } = {}): RatParts {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const u = createFurUniforms();
  u.uFur.value.setHex(look.fur ?? 0x4a3d33);
  u.uBelly.value.setHex(look.belly ?? 0x8f8476);
  u.uPatch.value.setHex(look.patch ?? 0x2a221c);
  u.uDensity.value = 140;
  u.uFurScale.value = 1.2;
  // Rats glow so they're easy to spot (and look a bit menacing)
  const glowCol = new THREE.Color(look.glow ?? 0xb04aff);
  u.uGlowColor.value.copy(glowCol);
  u.uGlow.value = 0.04; // dim until it spots you (see setRatAlertGlow)
  const shells = 12;
  const shellMeshes: THREE.Mesh[] = [];
  for (let s = 0; s < shells; s++) {
    const m = new THREE.Mesh(ratGeometry(), makeFurMaterial(s / (shells - 1), u));
    m.castShadow = s === 0;
    if (s > 0) m.userData.noAO = true;
    body.add(m);
    shellMeshes.push(m);
  }
  const outline = new THREE.Mesh(ratGeometry(), makeOutlineMaterial());
  outline.visible = false;
  outline.userData.noAO = true;
  outline.raycast = () => {};
  body.add(outline);
  const head = new THREE.Group();
  head.position.set(0, 0.21, 0.29);
  body.add(head);
  const pink = new THREE.MeshPhysicalMaterial({ color: 0xd9a3a0, roughness: 0.55, sheen: 1, sheenColor: new THREE.Color(0xffc8c8) });
  const eyeMat = new THREE.MeshPhysicalMaterial({ color: 0x100000, roughness: 0.05, clearcoat: 1, emissive: glowCol.clone().lerp(new THREE.Color(1, 0.1, 0.05), 0.6), emissiveIntensity: 4 });
  const ear = new THREE.MeshPhysicalMaterial({ color: 0xc89a96, roughness: 0.5, sheen: 1 });
  for (const s of [-1, 1]) {
    const e = blob(ear, [0.065 * s, 0.1, -0.02], [0.055, 0.06, 0.012], head);
    e.rotation.set(-0.2, 0.6 * s, 0.3 * s);
    blob(eyeMat, [0.07 * s, 0.045, 0.085], [0.022, 0.022, 0.019], head);
  }
  blob(pink, [0, -0.01, 0.255], [0.018, 0.014, 0.012], head);
  const tooth = new THREE.MeshStandardMaterial({ color: 0xe8c46a, roughness: 0.3 });
  for (const s of [-1, 1]) blob(tooth, [0.006 * s, -0.045, 0.23], [0.005, 0.014, 0.004], head);
  const wMat = new THREE.MeshStandardMaterial({ color: 0x222222, transparent: true, opacity: 0.6 });
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
    head.add(antenna(new THREE.Vector3(0.02 * s, -0.015, 0.23), new THREE.Vector3(0.1 * s, -0.01 + k * 0.012, 0.21), new THREE.Vector3(0.2 * s, -0.035 + k * 0.025, 0.14), 0.0012, wMat));
  }
  const paws: THREE.Mesh[] = [];
  for (const [x, z] of [[0.07, 0.16], [-0.07, 0.16], [0.09, -0.2], [-0.09, -0.2]]) paws.push(blob(pink, [x, 0.015, z], [0.022, 0.011, 0.034], root));
  // Segmented naked tail
  const tail: THREE.Group[] = [];
  let parent: THREE.Object3D = body;
  const tailMat = new THREE.MeshPhysicalMaterial({ color: 0xc79a92, roughness: 0.5, sheen: 0.6 });
  for (let i = 0; i < 12; i++) {
    const seg = new THREE.Group();
    if (i === 0) seg.position.set(0, 0.14, -0.38);
    else seg.position.set(0, 0, -0.075);
    const r0 = 0.026 * (1 - i / 13), r1 = 0.026 * (1 - (i + 1) / 13);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, 0.078, 8), tailMat);
    m.rotation.x = Math.PI / 2;
    m.position.z = -0.0375;
    m.castShadow = true;
    seg.add(m);
    parent.add(seg);
    tail.push(seg);
    parent = seg;
  }
  root.scale.setScalar(1.3);
  return { root, body, head, tail, paws, fur: u, eyes: eyeMat, shells: shellMeshes, outline };
}
