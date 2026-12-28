import * as THREE from 'three';
import { barkTextures, woodRingsTexture } from '../render/textures';
import { brushedMetal, leather, repeated, scuffedPlastic, twine } from '../render/surfaceTextures';
import { FOOT_IDS, FOOT_WEAPONS, MAX_AMMO, WEAPONS, type FootWeaponId } from './weapons';

/**
 * On-foot weapons: little contraptions a hamster can strap to a back harness.
 * Meshes point down +Z; `userData.muzzle` marks where projectiles leave.
 * Sized for a ~0.5-unit hamster.
 */

// ---------------------------------------------------------------------------
// Shared materials (lazy: textures are generated on first use)
// ---------------------------------------------------------------------------

let mats: ReturnType<typeof makeMats> | null = null;
function makeMats() {
  const bark = barkTextures();
  const barkMap = bark.map.clone(); barkMap.repeat.set(1, 3); barkMap.needsUpdate = true;
  const barkN = bark.normal.clone(); barkN.repeat.set(1, 3); barkN.needsUpdate = true;
  const lth = repeated(leather(0x6e4526), 2, 2);
  const lthDark = repeated(leather(0x5a3820), 2, 2);
  const tw = repeated(twine(), 1, 1);
  const brass = brushedMetal(0xc9a24a);
  const steel = brushedMetal(0xb8bcc2);
  return {
    bark: new THREE.MeshStandardMaterial({ map: barkMap, normalMap: barkN, normalScale: new THREE.Vector2(1.4, 1.4), roughness: 0.9 }),
    cutWood: new THREE.MeshStandardMaterial({ map: woodRingsTexture(), roughness: 0.8 }),
    twine: new THREE.MeshStandardMaterial({ ...tw, roughness: 1 }),
    latex: new THREE.MeshPhysicalMaterial({ color: 0xc9772c, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.3, sheen: 0.3, transparent: true, opacity: 0.92 }),
    leather: new THREE.MeshStandardMaterial({ ...lth, normalScale: new THREE.Vector2(0.8, 0.8), side: THREE.DoubleSide }),
    leatherDark: new THREE.MeshStandardMaterial({ ...lthDark, normalScale: new THREE.Vector2(0.8, 0.8), side: THREE.DoubleSide }),
    brass: new THREE.MeshStandardMaterial({ ...brass, metalness: 1 }),
    steel: new THREE.MeshStandardMaterial({ ...steel, metalness: 1 }),
    stone: new THREE.MeshStandardMaterial({ color: 0x8a867e, roughness: 0.82, flatShading: false }),
    podSkin: new THREE.MeshPhysicalMaterial({ color: 0x5c9a2c, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.4, sheen: 0.5, sheenColor: new THREE.Color(0xb8e08a), side: THREE.DoubleSide }),
    pea: new THREE.MeshPhysicalMaterial({ color: 0x86c53f, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.25 }),
    rubberBand: new THREE.MeshStandardMaterial({ color: 0xc9a77a, roughness: 0.6 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xeef8f4, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.28, clearcoat: 1, clearcoatRoughness: 0.03, ior: 1.5, specularIntensity: 1, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6 }),
    bottle: new THREE.MeshPhysicalMaterial({ color: 0xdfeefa, roughness: 0.22, transparent: true, opacity: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.15, depthWrite: false, side: THREE.DoubleSide }),
    water: new THREE.MeshPhysicalMaterial({ color: 0x5aa8e6, roughness: 0.05, transparent: true, opacity: 0.55, clearcoat: 1, depthWrite: false }),
    honey: new THREE.MeshPhysicalMaterial({ color: 0xb85f04, roughness: 0.1, transparent: true, opacity: 0.96, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0x6a3000, emissiveIntensity: 0.55 }),
    sprayer: new THREE.MeshPhysicalMaterial({ ...scuffedPlastic(0x1f9e8f), roughness: 0.35, clearcoat: 0.3 }),
    sprayerDark: new THREE.MeshStandardMaterial({ color: 0x1b1e21, roughness: 0.5 }),
    wax: new THREE.MeshStandardMaterial({ color: 0xe8b84a, roughness: 0.55 }),
  };
}
const M = () => (mats ??= makeMats());

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Tube along a curve whose radius varies with t (0..1). */
function shapedTube(curve: THREE.Curve<THREE.Vector3>, segs: number, radial: number, r: (t: number) => number): THREE.BufferGeometry {
  const g = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const c = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    curve.getPointAt(i / segs, c);
    const rr = r(i / segs);
    for (let j = 0; j <= radial; j++) {
      const idx = i * (radial + 1) + j;
      p.fromBufferAttribute(pos, idx).sub(c).multiplyScalar(rr).add(c);
      pos.setXYZ(idx, p.x, p.y, p.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

/** Lumpy stone. */
function stoneGeometry(r: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 3);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = Math.sin(v.x * 90 + seed) * Math.sin(v.y * 70 + seed * 2) * Math.sin(v.z * 80) * 0.12 + Math.sin(v.x * 300) * Math.sin(v.z * 280) * 0.02;
    v.multiplyScalar(1 + n).multiply(V(1.15, 0.8, 1));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

function muzzleAt(g: THREE.Group, x: number, y: number, z: number): void {
  const m = new THREE.Object3D();
  m.position.set(x, y, z);
  g.add(m);
  g.userData.muzzle = m;
}

/** Binding wraps (twine) around a curve between t0..t1. */
function bindings(g: THREE.Group, curve: THREE.Curve<THREE.Vector3>, t0: number, t1: number, n: number, r: number): void {
  const geo = new THREE.TorusGeometry(r, r * 0.17, 6, 16);
  const p = new THREE.Vector3(), tan = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const t = t0 + ((t1 - t0) * i) / Math.max(1, n - 1);
    curve.getPointAt(t, p);
    curve.getTangentAt(t, tan);
    const w = new THREE.Mesh(geo, M().twine);
    w.position.copy(p);
    w.quaternion.setFromUnitVectors(V(0, 0, 1), tan);
    w.rotateZ(i * 0.7);
    g.add(w);
  }
}

// ---------------------------------------------------------------------------
// 1 — Twig slingshot
// ---------------------------------------------------------------------------

function slingshot(): THREE.Group {
  const g = new THREE.Group();
  const m = M();
  const handle = new THREE.CatmullRomCurve3([V(0, 0.012, -0.2), V(0.004, 0.016, -0.1), V(-0.003, 0.022, 0), V(0, 0.03, 0.05)]);
  g.add(new THREE.Mesh(shapedTube(handle, 16, 12, (t) => 0.02 - t * 0.003 + Math.sin(t * 17) * 0.0008), m.bark));
  // Knot on the handle
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.009, 10, 8), m.bark);
  knot.position.set(0.016, 0.02, -0.06);
  knot.scale.set(1, 0.7, 1.3);
  g.add(knot);
  const tips: THREE.Vector3[] = [];
  for (const s of [-1, 1]) {
    const prong = new THREE.CatmullRomCurve3([V(0, 0.03, 0.045), V(s * 0.03, 0.06, 0.08), V(s * 0.052, 0.11, 0.1), V(s * 0.058, 0.155, 0.11)]);
    g.add(new THREE.Mesh(shapedTube(prong, 14, 10, (t) => 0.016 - t * 0.005), m.bark));
    // Sawn tip showing rings
    const end = prong.getPointAt(1), tan = prong.getTangentAt(1);
    const cap = new THREE.Mesh(new THREE.CircleGeometry(0.011, 16), m.cutWood);
    cap.position.copy(end);
    cap.quaternion.setFromUnitVectors(V(0, 0, 1), tan);
    g.add(cap);
    bindings(g, prong, 0.72, 0.9, 5, 0.0125);
    tips.push(prong.getPointAt(0.8));
  }
  bindings(g, handle, 0.12, 0.62, 14, 0.0215);
  // Latex bands, drawn back to a leather pouch holding a stone
  const pouchC = V(0, 0.105, -0.035);
  for (const [i, tip] of tips.entries()) {
    const s = i === 0 ? -1 : 1;
    const end = pouchC.clone().add(V(s * 0.022, 0, 0));
    const band = new THREE.CatmullRomCurve3([tip, tip.clone().lerp(end, 0.5).add(V(s * 0.006, -0.004, 0)), end]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(band, 16, 0.0048, 8, false), m.latex));
  }
  const pouch = new THREE.Mesh(new THREE.SphereGeometry(0.028, 18, 12, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.5), m.leatherDark);
  pouch.rotation.x = Math.PI / 2;
  pouch.scale.set(1, 1, 0.9);
  pouch.position.copy(pouchC).add(V(0, 0, 0.012));
  g.add(pouch);
  const stone = new THREE.Mesh(stoneGeometry(0.017, 2), m.stone);
  stone.position.copy(pouchC).add(V(0, 0.004, 0.006));
  g.add(stone);
  muzzleAt(g, 0, 0.12, 0.12);
  return g;
}

// ---------------------------------------------------------------------------
// 2 — Bendy-straw pea shooter
// ---------------------------------------------------------------------------

let stripeTex: THREE.Texture | null = null;
function strawTexture(): THREE.Texture {
  if (stripeTex) return stripeTex;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f7f4ee';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#d9323f';
  // Spiral stripe: diagonal band that wraps seamlessly
  for (let k = -2; k < 10; k++) {
    ctx.beginPath();
    ctx.moveTo(k * 32, 0); ctx.lineTo(k * 32 + 12, 0); ctx.lineTo(k * 32 + 12 + 32, 64); ctx.lineTo(k * 32 + 32, 64);
    ctx.fill();
  }
  stripeTex = new THREE.CanvasTexture(c);
  stripeTex.colorSpace = THREE.SRGBColorSpace;
  stripeTex.wrapS = stripeTex.wrapT = THREE.RepeatWrapping;
  stripeTex.repeat.set(5, 1);
  stripeTex.anisotropy = 4;
  return stripeTex;
}

function strawShooter(): THREE.Group {
  const g = new THREE.Group();
  const m = M();
  const mat = new THREE.MeshPhysicalMaterial({ map: strawTexture(), roughness: 0.28, clearcoat: 0.6, clearcoatRoughness: 0.2, side: THREE.DoubleSide });
  const path = new THREE.CatmullRomCurve3([
    V(0, 0.15, -0.17), V(0, 0.125, -0.16), V(0, 0.07, -0.13), V(0, 0.05, -0.09), V(0, 0.048, 0.05), V(0, 0.048, 0.25),
  ]);
  // Accordion ridges around the bend (t≈0.12–0.33)
  const R = 0.017;
  g.add(new THREE.Mesh(shapedTube(path, 160, 16, (t) => (t > 0.12 && t < 0.33 ? R * (1 + 0.13 * Math.max(0, Math.sin(t * 380))) : R)), mat));
  // Rubber band holding the pod
  const pod = new THREE.Group();
  pod.position.set(0, 0.088, 0.04);
  g.add(pod);
  for (const s of [-1, 1]) {
    const half = new THREE.Mesh(new THREE.SphereGeometry(0.03, 20, 12, Math.PI / 2 + (s > 0 ? 0 : Math.PI), Math.PI * 0.85, 0, Math.PI), m.podSkin);
    half.scale.set(0.8, 0.55, 3.2);
    half.rotation.z = s * 0.35;
    pod.add(half);
  }
  for (const z of [-0.088, 0.088]) {
    const tipM = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.02, 8), m.podSkin);
    tipM.rotation.x = z > 0 ? Math.PI / 2 : -Math.PI / 2;
    tipM.position.z = z + Math.sign(z) * 0.008;
    pod.add(tipM);
  }
  for (let i = 0; i < 5; i++) {
    const pea = new THREE.Mesh(new THREE.SphereGeometry(0.0145 + (i % 2) * 0.0015, 14, 10), m.pea);
    pea.position.set(0, 0.004, -0.06 + i * 0.03);
    pod.add(pea);
  }
  for (const z of [-0.03, 0.12]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0035, 6, 20), m.rubberBand);
    band.scale.set(0.9, 1.25, 1);
    band.position.set(0, 0.068, z);
    g.add(band);
  }
  muzzleAt(g, 0, 0.048, 0.26);
  return g;
}

// ---------------------------------------------------------------------------
// 3 — Trigger spray bottle
// ---------------------------------------------------------------------------

let labelTex: THREE.Texture | null = null;
function bottleLabel(): THREE.Texture {
  if (labelTex) return labelTex;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f4efe4';
  ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = '#2a8fd6';
  ctx.fillRect(0, 0, 256, 14);
  ctx.fillRect(0, 82, 256, 14);
  ctx.fillStyle = '#1d4f7a';
  ctx.font = '800 30px ui-rounded, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('RAT-B-GONE', 128, 52);
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText('pure garden water · do not drink', 128, 72);
  labelTex = new THREE.CanvasTexture(c);
  labelTex.colorSpace = THREE.SRGBColorSpace;
  return labelTex;
}

function squirtBottle(): THREE.Group {
  const g = new THREE.Group();
  const m = M();
  // Bottle profile (axis = +Y), then laid along +Z
  const prof = [V(0, 0, 0), V(0.038, 0, 0), V(0.047, 0.006, 0), V(0.05, 0.02, 0), V(0.05, 0.15, 0), V(0.046, 0.175, 0), V(0.032, 0.196, 0), V(0.02, 0.208, 0), V(0.019, 0.226, 0)]
    .map((p) => new THREE.Vector2(p.x, p.y));
  const body = new THREE.Group();
  body.rotation.x = Math.PI / 2;
  body.position.set(0, 0.058, -0.15);
  g.add(body);
  const bottle = new THREE.Mesh(new THREE.LatheGeometry(prof, 36), m.bottle);
  bottle.renderOrder = 2;
  body.add(bottle);
  const water = new THREE.Mesh(new THREE.LatheGeometry(prof.slice(0, 5).map((p) => new THREE.Vector2(Math.max(0, p.x - 0.004), p.y + 0.003)), 28), m.water);
  water.renderOrder = 1;
  body.add(water);
  g.userData.water = water;
  const label = new THREE.Mesh(new THREE.CylinderGeometry(0.0505, 0.0505, 0.075, 36, 1, true, Math.PI * 0.15, Math.PI * 1.3), new THREE.MeshStandardMaterial({ map: bottleLabel(), roughness: 0.6 }));
  label.position.y = 0.08;
  label.rotation.y = Math.PI;
  body.add(label);
  const dip = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.2, 6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, transparent: true, opacity: 0.7 }));
  dip.position.set(0, 0.11, -0.03);
  dip.rotation.x = 0.12;
  body.add(dip);
  // Threaded collar
  const collarProf: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) collarProf.push(new THREE.Vector2(0.026 + (i % 2) * 0.0015, 0.212 + i * 0.0017));
  collarProf.push(new THREE.Vector2(0.018, 0.24));
  body.add(new THREE.Mesh(new THREE.LatheGeometry(collarProf, 28), m.sprayer));
  // Sprayer head: extruded side profile (in the bottle's local frame: x = across, y = along axis)
  const head = new THREE.Shape();
  head.moveTo(-0.02, 0.0);
  head.lineTo(0.022, 0.0);
  head.quadraticCurveTo(0.03, 0.035, 0.026, 0.06);
  head.lineTo(0.016, 0.1);
  head.lineTo(-0.012, 0.1);
  head.quadraticCurveTo(-0.028, 0.06, -0.02, 0.0);
  const headGeo = new THREE.ExtrudeGeometry(head, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 3, curveSegments: 10 });
  headGeo.translate(0, 0, -0.02);
  // Map: shape-x → world +y (up), shape-y → world +z (forward), extrude → world x
  headGeo.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1));
  const hm = new THREE.Mesh(headGeo, m.sprayer);
  hm.position.set(0, 0.058, 0.088);
  g.add(hm);
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.018, 6), m.sprayerDark);
  nozzle.rotation.x = Math.PI / 2;
  nozzle.position.set(0, 0.07, 0.195);
  g.add(nozzle);
  const orifice = new THREE.Mesh(new THREE.CircleGeometry(0.0025, 10), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  orifice.position.set(0, 0.07, 0.2045);
  g.add(orifice);
  // Trigger lever
  const trig = new THREE.Shape();
  trig.moveTo(0, 0);
  trig.quadraticCurveTo(-0.012, -0.03, -0.004, -0.07);
  trig.lineTo(0.008, -0.068);
  trig.quadraticCurveTo(0.002, -0.03, 0.012, 0);
  const trigGeo = new THREE.ExtrudeGeometry(trig, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2 });
  trigGeo.translate(0, 0, -0.01);
  const tm = new THREE.Mesh(trigGeo, m.sprayer);
  tm.rotation.set(0, Math.PI / 2, 0);
  tm.scale.set(1, 0.6, 1);
  tm.position.set(0, 0.04, 0.165);
  g.add(tm);
  muzzleAt(g, 0, 0.07, 0.21);
  return g;
}

// ---------------------------------------------------------------------------
// 4 — Acorn grenades on a leather bandolier
// ---------------------------------------------------------------------------

let acornParts: { nut: THREE.BufferGeometry; cap: THREE.BufferGeometry; stem: THREE.BufferGeometry; nutMat: THREE.Material; capMat: THREE.Material } | null = null;
/** A photo-real-ish acorn: glossy striped nut, scaly cupule, little stem. Long axis = +Y, cap up. */
export function makeAcorn(): THREE.Group {
  if (!acornParts) {
    // Nut: pointed tip, widest ~40% from the top, rounded shoulder under the cap
    const nutPts: THREE.Vector2[] = [];
    for (let i = 0; i <= 28; i++) {
      const t = i / 28; // 0 = tip, 1 = top
      const r = 0.05 * Math.pow(Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.5), 0.85) * (1 - Math.pow(Math.max(0, t - 0.8) / 0.2, 2) * 0.35);
      nutPts.push(new THREE.Vector2(Math.max(0.0008, r), t * 0.14 - 0.075));
    }
    const nut = new THREE.LatheGeometry(nutPts, 36);
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const ctx = c.getContext('2d')!;
    // Lathe UV: u = around, v = along profile (0 = tip)
    const grad = ctx.createLinearGradient(0, 128, 0, 0);
    grad.addColorStop(0, '#2e1c0c'); grad.addColorStop(0.08, '#5a3414'); grad.addColorStop(0.35, '#8a5424');
    grad.addColorStop(0.8, '#9c6a32'); grad.addColorStop(1, '#c8a46a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 26; i++) {
      ctx.strokeStyle = i % 3 ? 'rgba(60,32,10,0.22)' : 'rgba(220,180,120,0.12)';
      ctx.lineWidth = 2 + (i % 4);
      const x = (i * 97) % 256;
      ctx.beginPath(); ctx.moveTo(x, 128); ctx.bezierCurveTo(x + 4, 80, x - 3, 40, x + 2, 0); ctx.stroke();
    }
    const nutTex = new THREE.CanvasTexture(c);
    nutTex.colorSpace = THREE.SRGBColorSpace;
    // Cupule: shallow bowl covering the top third, rows of overlapping scales
    const capPts = [[0.0, 0.082], [0.02, 0.081], [0.04, 0.076], [0.054, 0.066], [0.058, 0.052], [0.055, 0.04], [0.049, 0.034], [0.046, 0.04], [0.04, 0.055], [0.0, 0.064]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    const cap = new THREE.LatheGeometry(capPts, 48);
    const cc = document.createElement('canvas');
    cc.width = 256; cc.height = 64;
    const cx = cc.getContext('2d')!;
    cx.fillStyle = '#5c4630';
    cx.fillRect(0, 0, 256, 64);
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 24; col++) {
        const x = col * (256 / 24) + (row % 2) * 5, y = 6 + row * 8;
        const g = cx.createRadialGradient(x, y - 2, 0, x, y, 7);
        g.addColorStop(0, '#a88a62'); g.addColorStop(0.7, '#7a5e40'); g.addColorStop(1, '#3a2a1a');
        cx.fillStyle = g;
        cx.beginPath(); cx.ellipse(x, y, 5.5, 5, 0, 0, Math.PI * 2); cx.fill();
      }
    }
    const capTex = new THREE.CanvasTexture(cc);
    capTex.colorSpace = THREE.SRGBColorSpace;
    acornParts = {
      nut, cap,
      stem: new THREE.CylinderGeometry(0.0035, 0.005, 0.02, 8).translate(0, 0.09, 0),
      nutMat: new THREE.MeshPhysicalMaterial({ map: nutTex, roughness: 0.38, clearcoat: 0.55, clearcoatRoughness: 0.3 }),
      capMat: new THREE.MeshStandardMaterial({ map: capTex, bumpMap: capTex, bumpScale: 2.5, roughness: 0.95 }),
    };
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(acornParts.nut, acornParts.nutMat));
  g.add(new THREE.Mesh(acornParts.cap, acornParts.capMat));
  g.add(new THREE.Mesh(acornParts.stem, acornParts.capMat));
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return g;
}

function grenadeBandolier(): THREE.Group {
  const g = new THREE.Group();
  const m = M();
  // Leather strap lying across the back
  const strapC = new THREE.CatmullRomCurve3([V(-0.1, -0.01, -0.06), V(-0.05, 0.012, -0.01), V(0.05, 0.012, 0.03), V(0.1, -0.01, 0.07)]);
  const strapGeo = new THREE.TubeGeometry(strapC, 24, 0.012, 4, false);
  strapGeo.scale(1, 0.35, 1);
  g.add(new THREE.Mesh(strapGeo, m.leather));
  for (let i = 0; i < 3; i++) {
    const t = 0.25 + i * 0.25;
    const p = strapC.getPointAt(t);
    const a = makeAcorn();
    a.scale.setScalar(0.85);
    a.position.copy(p).add(V(0, 0.045, 0));
    a.rotation.set(0.25 * (i - 1), i * 1.7, 0.15 * (1 - i));
    g.add(a);
    // Loop + rivet holding each acorn
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.006, 6, 20), m.leatherDark);
    loop.position.copy(p).add(V(0, 0.032, 0));
    loop.rotation.x = Math.PI / 2;
    loop.scale.set(1, 1, 0.6);
    g.add(loop);
    const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.005, 8, 6), m.brass);
    rivet.position.copy(p).add(V(0, 0.006, 0.012));
    g.add(rivet);
  }
  muzzleAt(g, 0, 0.12, 0.06);
  return g;
}

// ---------------------------------------------------------------------------
// 5 — Mason jar of bees
// ---------------------------------------------------------------------------

function beeJar(): THREE.Group {
  const g = new THREE.Group();
  const m = M();
  const prof = [[0, 0], [0.04, 0], [0.052, 0.004], [0.056, 0.014], [0.056, 0.105], [0.052, 0.125], [0.042, 0.137], [0.04, 0.142], [0.04, 0.16]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  const jar = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), m.glass);
  jar.renderOrder = 3;
  g.add(jar);
  // Thick glass base rim + embossed shoulder rings
  for (const [y, r] of [[0.004, 0.052], [0.11, 0.055]] as const) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0025, 6, 40), m.glass);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    g.add(ring);
  }
  // Honey with a meniscus, plus a chunk of comb
  const honeyProf = [[0, 0.004], [0.05, 0.004], [0.053, 0.012], [0.053, 0.05], [0.05, 0.054], [0, 0.052]].map(([x, y]) => new THREE.Vector2(x, y));
  const honey = new THREE.Mesh(new THREE.LatheGeometry(honeyProf, 32), m.honey);
  honey.renderOrder = 1;
  g.add(honey);
  const comb = new THREE.Group();
  for (let i = 0; i < 7; i++) {
    const a = (i / 6) * Math.PI * 2;
    const cell = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.02, 6, 1, true), m.wax);
    cell.position.set(i === 6 ? 0 : Math.cos(a) * 0.015, 0, i === 6 ? 0 : Math.sin(a) * 0.015);
    comb.add(cell);
  }
  comb.position.set(0.012, 0.06, -0.008);
  comb.rotation.set(0.5, 0.3, 0.2);
  g.add(comb);
  // Two-piece lid: knurled screw band + flat disc with punched air holes
  const bandProf: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) bandProf.push(new THREE.Vector2(0.046 + (i % 2) * 0.0012, 0.14 + i * 0.0018));
  bandProf.push(new THREE.Vector2(0.042, 0.163), new THREE.Vector2(0.03, 0.164));
  g.add(new THREE.Mesh(new THREE.LatheGeometry(bandProf, 48), m.brass));
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.003, 32), m.steel);
  disc.position.y = 0.1635;
  g.add(disc);
  const holeMat = new THREE.MeshBasicMaterial({ color: 0x050505 });
  for (let i = 0; i < 7; i++) {
    const a = (i / 6) * Math.PI * 2;
    const h = new THREE.Mesh(new THREE.CircleGeometry(0.0035, 8), holeMat);
    h.rotation.x = -Math.PI / 2;
    h.position.set(i === 6 ? 0 : Math.cos(a) * 0.017, 0.1652, i === 6 ? 0 : Math.sin(a) * 0.017);
    g.add(h);
  }
  // Bees bumbling inside
  const bees: THREE.Object3D[] = [];
  for (let i = 0; i < 3; i++) {
    const b = makeMiniBee();
    g.add(b);
    bees.push(b);
  }
  g.userData.bees = bees;
  g.scale.setScalar(1.05);
  muzzleAt(g, 0, 0.17, 0.03);
  return g;
}

let miniBee: { body: THREE.BufferGeometry; mat: THREE.Material; wing: THREE.BufferGeometry; wingMat: THREE.Material } | null = null;
function makeMiniBee(): THREE.Group {
  if (!miniBee) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 8;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#f2b81c'; ctx.fillRect(0, 0, 64, 8);
    ctx.fillStyle = '#17110a';
    for (const x of [0, 24, 42, 56]) ctx.fillRect(x, 0, x ? 8 : 12, 8);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const body = new THREE.SphereGeometry(0.009, 12, 8).scale(0.85, 0.85, 1.4);
    const uv = body.attributes.uv, p = body.attributes.position;
    for (let i = 0; i < p.count; i++) uv.setXY(i, 1 - (p.getZ(i) / 0.0126 + 1) / 2, 0.5);
    miniBee = {
      body, mat: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 }),
      wing: new THREE.PlaneGeometry(0.012, 0.007).translate(0.006, 0, 0).rotateX(-Math.PI / 2),
      wingMat: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }),
    };
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(miniBee.body, miniBee.mat));
  for (const s of [1, -1]) {
    const w = new THREE.Mesh(miniBee.wing, miniBee.wingMat);
    w.position.y = 0.006;
    w.scale.x = s;
    g.add(w);
  }
  return g;
}

// ---------------------------------------------------------------------------
// 6 — Bottle-rocket bazooka (paper-towel tube + duct tape)
// ---------------------------------------------------------------------------

let kraftTex: THREE.Texture | null = null;
function kraftTexture(): THREE.Texture {
  if (kraftTex) return kraftTex;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#b88a58';
  ctx.fillRect(0, 0, 256, 128);
  // Paper fibres
  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = `rgba(${Math.random() < 0.5 ? '90,60,30' : '230,200,150'},${0.05 + Math.random() * 0.08})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 128, 1 + Math.random() * 6, 1);
  }
  // Spiral wound seams
  ctx.strokeStyle = 'rgba(90,60,32,0.55)';
  ctx.lineWidth = 2;
  for (let k = -2; k < 6; k++) { ctx.beginPath(); ctx.moveTo(k * 64, 0); ctx.lineTo(k * 64 + 128, 128); ctx.stroke(); }
  // Hand-drawn marker warning
  ctx.fillStyle = 'rgba(30,20,12,0.85)';
  ctx.font = '700 20px "Comic Sans MS", "Marker Felt", cursive';
  ctx.fillText('DANGER!!', 70, 76);
  kraftTex = new THREE.CanvasTexture(c);
  kraftTex.colorSpace = THREE.SRGBColorSpace;
  kraftTex.wrapS = kraftTex.wrapT = THREE.RepeatWrapping;
  return kraftTex;
}

function ductTape(r: number, w: number): THREE.Mesh {
  // Slightly lumpy band with a wrinkled, semi-glossy finish
  const g = new THREE.CylinderGeometry(r, r, w, 28, 3, true);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
    const a = Math.atan2(z, x);
    const k = 1 + Math.sin(a * 7 + y * 300) * 0.02 + Math.sin(a * 17) * 0.01;
    pos.setXYZ(i, x * k, y, z * k);
  }
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ ...brushedMetal(0x9ea3a8), metalness: 0.35, roughness: 0.45, side: THREE.DoubleSide }));
}

let rocketParts: { body: THREE.BufferGeometry; nose: THREE.BufferGeometry; fin: THREE.BufferGeometry; stick: THREE.BufferGeometry; red: THREE.Material; white: THREE.Material; wood: THREE.Material } | null = null;
/** A little bottle rocket (axis = +Z, nose forward). */
export function makeRocket(): THREE.Group {
  if (!rocketParts) {
    rocketParts = {
      body: new THREE.CylinderGeometry(0.018, 0.018, 0.09, 16).rotateX(Math.PI / 2),
      nose: new THREE.ConeGeometry(0.018, 0.04, 16).rotateX(Math.PI / 2).translate(0, 0, 0.065),
      fin: new THREE.BoxGeometry(0.003, 0.022, 0.03).translate(0, 0.024, -0.035),
      stick: new THREE.CylinderGeometry(0.0025, 0.0025, 0.12, 6).rotateX(Math.PI / 2).translate(0.02, 0, -0.09),
      red: new THREE.MeshPhysicalMaterial({ color: 0xd0202a, roughness: 0.35, clearcoat: 0.8 }),
      white: new THREE.MeshPhysicalMaterial({ color: 0xf4f0e8, roughness: 0.4, clearcoat: 0.5 }),
      wood: new THREE.MeshStandardMaterial({ color: 0xc8a070, roughness: 0.8 }),
    };
  }
  const p = rocketParts;
  const g = new THREE.Group();
  g.add(new THREE.Mesh(p.body, p.red));
  g.add(new THREE.Mesh(p.nose, p.white));
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0185, 0.0185, 0.015, 16).rotateX(Math.PI / 2), p.white);
  g.add(band);
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(p.fin, p.red);
    f.rotation.z = (i / 3) * Math.PI * 2;
    g.add(f);
  }
  g.add(new THREE.Mesh(p.stick, p.wood));
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return g;
}

function bazooka(): THREE.Group {
  const g = new THREE.Group();
  const R = 0.034, L = 0.44;
  const tex = kraftTexture();
  const outer = new THREE.Mesh(new THREE.CylinderGeometry(R, R, L, 32, 1, true), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, side: THREE.FrontSide }));
  outer.rotation.x = Math.PI / 2;
  outer.position.set(0, 0.06, 0.04);
  g.add(outer);
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.93, R * 0.93, L, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 1, side: THREE.BackSide }));
  inner.rotation.x = Math.PI / 2;
  inner.position.copy(outer.position);
  g.add(inner);
  // Rolled rims
  for (const z of [-L / 2, L / 2]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R * 0.965, 0.0025, 6, 32), new THREE.MeshStandardMaterial({ color: z < 0 ? 0x2a1e14 : 0xa07848, roughness: 0.9 }));
    rim.position.set(0, 0.06, 0.04 + z);
    g.add(rim);
  }
  // Scorched exhaust end
  const scorch = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.002, R * 1.002, 0.05, 32, 1, true), new THREE.MeshStandardMaterial({ color: 0x1e1610, roughness: 1, transparent: true, opacity: 0.85 }));
  scorch.rotation.x = Math.PI / 2;
  scorch.position.set(0, 0.06, 0.04 - L / 2 + 0.025);
  g.add(scorch);
  // Duct tape bands
  for (const z of [-0.08, 0.06, 0.2]) {
    const t = ductTape(R * 1.04, 0.035);
    t.rotation.x = Math.PI / 2;
    t.position.set(0, 0.06, z);
    g.add(t);
  }
  // Clothespin grip + trigger
  const pinMat = new THREE.MeshStandardMaterial({ color: 0xd8b888, roughness: 0.75 });
  const pin = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.05, 0.016), pinMat);
  pin.position.set(0, 0.012, 0.02);
  pin.rotation.x = 0.25;
  g.add(pin);
  const spring = new THREE.Mesh(new THREE.TorusGeometry(0.006, 0.0015, 6, 12), new THREE.MeshStandardMaterial({ ...brushedMetal(0xb8bcc2), metalness: 1 }));
  spring.rotation.y = Math.PI / 2;
  spring.position.set(0, 0.02, 0.02);
  g.add(spring);
  // Bent paperclip sight
  const clip = new THREE.CatmullRomCurve3([V(0, 0.094, 0.18), V(0, 0.115, 0.18), V(0, 0.118, 0.17), V(0, 0.096, 0.16)]);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(clip, 12, 0.0016, 6, false), new THREE.MeshStandardMaterial({ ...brushedMetal(0xc8ccd2), metalness: 1 })));
  // Loaded rocket peeking out of the front
  const r = makeRocket();
  r.position.set(0, 0.06, 0.04 + L / 2 - 0.035);
  g.add(r);
  g.userData.ammoMesh = r;
  muzzleAt(g, 0, 0.06, 0.04 + L / 2 + 0.02);
  return g;
}

// ---------------------------------------------------------------------------
// 7 — Grape grenades
// ---------------------------------------------------------------------------

let grapeParts: { geo: THREE.BufferGeometry; mat: THREE.Material; stem: THREE.Material; leaf: THREE.Material; leafGeo: THREE.BufferGeometry } | null = null;
function grapeAssets() {
  if (!grapeParts) {
    // Leaf: lobed vine-leaf outline
    const sh = new THREE.Shape();
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const r = 0.05 * (0.75 + 0.25 * Math.abs(Math.sin(a * 2.5))) * (1 - 0.3 * Math.max(0, -Math.sin(a)));
      pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r + 0.03));
    }
    sh.setFromPoints(pts);
    grapeParts = {
      geo: new THREE.SphereGeometry(0.022, 18, 14),
      mat: new THREE.MeshPhysicalMaterial({ color: 0x4a1468, roughness: 0.25, clearcoat: 0.6, clearcoatRoughness: 0.5, sheen: 1, sheenColor: new THREE.Color(0xb8a8d8), sheenRoughness: 0.6 }),
      stem: new THREE.MeshStandardMaterial({ color: 0x6a5a2a, roughness: 0.8 }),
      leaf: new THREE.MeshStandardMaterial({ color: 0x4a8a2a, roughness: 0.6, side: THREE.DoubleSide }),
      leafGeo: new THREE.ShapeGeometry(sh, 2),
    };
  }
  return grapeParts;
}

/** A small bunch of grapes (cone-shaped cluster hanging from a stem). Hangs along -Y. */
export function makeGrapeCluster(n = 9): THREE.Group {
  const a = grapeAssets();
  const g = new THREE.Group();
  let k = 0;
  for (let row = 0; k < n; row++) {
    const count = Math.max(1, 4 - row);
    for (let i = 0; i < count && k < n; i++, k++) {
      const ang = (i / count) * Math.PI * 2 + row * 0.6;
      const r = count === 1 ? 0 : 0.022 * (1 - row * 0.15);
      const m = new THREE.Mesh(a.geo, a.mat);
      m.position.set(Math.cos(ang) * r, -row * 0.03, Math.sin(ang) * r);
      m.scale.set(1, 1.12, 1).multiplyScalar(0.9 + ((k * 37) % 10) / 50);
      g.add(m);
    }
  }
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.004, 0.04, 6), a.stem);
  stem.position.y = 0.03;
  stem.rotation.z = 0.3;
  g.add(stem);
  const leaf = new THREE.Mesh(a.leafGeo, a.leaf);
  leaf.position.set(0.01, 0.045, 0);
  leaf.rotation.set(-0.6, 0.4, -0.5);
  g.add(leaf);
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return g;
}

export function makeGrape(): THREE.Mesh {
  const a = grapeAssets();
  const m = new THREE.Mesh(a.geo, a.mat);
  m.scale.set(1.3, 1.45, 1.3);
  m.castShadow = true;
  return m;
}

function grapeSling(): THREE.Group {
  const g = new THREE.Group();
  const m = M();
  // A woven twine net slung over the back holding three bunches
  const net = new THREE.Mesh(new THREE.SphereGeometry(0.07, 14, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), m.twine);
  (net.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  net.scale.set(1.3, 0.8, 1.1);
  net.position.y = 0.06;
  g.add(net);
  for (let i = 0; i < 3; i++) {
    const c = makeGrapeCluster(7);
    c.position.set((i - 1) * 0.045, 0.1, (i % 2) * 0.02);
    c.rotation.set(Math.PI, i * 1.3, 0.25 * (i - 1));
    g.add(c);
    g.userData[`bunch${i}`] = c;
  }
  muzzleAt(g, 0, 0.14, 0.05);
  return g;
}

// ---------------------------------------------------------------------------
// Trophy — Seed Sniper (King Rat)
// ---------------------------------------------------------------------------

function seedSniper(): THREE.Group {
  const g = new THREE.Group();
  const m = M();
  // Polished walnut stock carved from a twig, with a thumbhole and cheek rest
  const stockShape = new THREE.Shape();
  stockShape.moveTo(-0.022, -0.21);
  stockShape.quadraticCurveTo(-0.03, -0.24, 0.005, -0.25);
  stockShape.lineTo(0.03, -0.25);
  stockShape.quadraticCurveTo(0.036, -0.2, 0.022, -0.13);
  stockShape.lineTo(0.016, -0.04);
  stockShape.lineTo(0.02, 0.09);
  stockShape.lineTo(-0.008, 0.09);
  stockShape.lineTo(-0.012, -0.02);
  stockShape.quadraticCurveTo(-0.03, -0.06, -0.012, -0.1);
  stockShape.closePath();
  const stockGeo = new THREE.ExtrudeGeometry(stockShape, { depth: 0.026, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 3, curveSegments: 10 });
  stockGeo.translate(0, 0, -0.013);
  // Shape is drawn in (y = along the gun, x = up): turn it to lie along +Z
  stockGeo.rotateZ(Math.PI / 2);
  stockGeo.rotateY(Math.PI / 2);
  stockGeo.rotateZ(Math.PI / 2);
  const walnut = new THREE.MeshStandardMaterial({ color: 0x6a3a1e, roughness: 0.45, metalness: 0.05, map: m.cutWood.map });
  const stock = new THREE.Mesh(stockGeo, walnut);
  stock.position.y = 0.02;
  g.add(stock);
  // Long blued-steel barrel with a muzzle brake
  const blued = new THREE.MeshStandardMaterial({ color: 0x2a2e36, metalness: 1, roughness: 0.32 });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.011, 0.34, 16), blued);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.034, 0.24);
  g.add(barrel);
  const brake = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.04, 16), blued);
  brake.rotation.x = Math.PI / 2;
  brake.position.set(0, 0.034, 0.42);
  g.add(brake);
  for (const sx of [-1, 1]) {
    const port = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.012, 0.022), new THREE.MeshBasicMaterial({ color: 0x050505 }));
    port.position.set(sx * 0.013, 0.034, 0.42);
    g.add(port);
  }
  // Receiver + bolt handle
  const recv = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.1), blued);
  recv.position.set(0, 0.036, 0.04);
  g.add(recv);
  const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.035, 8), m.brass);
  bolt.rotation.z = Math.PI / 2.6;
  bolt.position.set(0.024, 0.03, 0.01);
  g.add(bolt);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 12, 8), m.brass);
  knob.position.set(0.04, 0.022, 0.01);
  g.add(knob);
  // Brass scope with glinting lenses
  const scope = new THREE.Group();
  scope.position.set(0, 0.075, 0.05);
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.15, 18), m.brass);
  tube.rotation.x = Math.PI / 2;
  scope.add(tube);
  for (const [z, r] of [[-0.075, 0.019], [0.075, 0.022]] as const) {
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(r, 0.014, 0.03, 18), m.brass);
    bell.rotation.x = z > 0 ? -Math.PI / 2 : Math.PI / 2;
    bell.position.z = z + Math.sign(z) * 0.005;
    scope.add(bell);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(r * 0.85, 20), new THREE.MeshPhysicalMaterial({ color: 0x8ad0ff, emissive: 0x2a6aa0, emissiveIntensity: 0.6, roughness: 0.05, metalness: 0.2, clearcoat: 1 }));
    lens.position.z = z + Math.sign(z) * 0.021;
    if (z < 0) lens.rotation.y = Math.PI;
    scope.add(lens);
  }
  const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.014, 12), m.brass);
  turret.position.y = 0.018;
  scope.add(turret);
  for (const z of [-0.035, 0.035]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.004, 6, 16), blued);
    ring.position.z = z;
    scope.add(ring);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.03, 0.008), blued);
    post.position.set(0, -0.025, z);
    scope.add(post);
  }
  g.add(scope);
  // A crown-shaped gold badge: the King's own
  const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.004, 5), new THREE.MeshStandardMaterial({ color: 0xffc040, metalness: 1, roughness: 0.25, emissive: 0x3a2400 }));
  badge.rotation.z = Math.PI / 2;
  badge.position.set(0.017, 0.016, -0.05);
  g.add(badge);
  // Folding bipod
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.003, 0.08, 6), blued);
    leg.position.set(sx * 0.012, 0.0, 0.3);
    leg.rotation.set(0.9, 0, sx * 0.25);
    g.add(leg);
  }
  muzzleAt(g, 0, 0.034, 0.45);
  return g;
}

// ---------------------------------------------------------------------------
// Trophy — Void Orb (Dark Rat)
// ---------------------------------------------------------------------------

function voidOrb(): THREE.Group {
  const g = new THREE.Group();
  const obsidian = new THREE.MeshStandardMaterial({ color: 0x14101c, metalness: 0.6, roughness: 0.3 });
  const rune = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.8, 4) });
  // A twisted obsidian staff slung along the back
  const staff = new THREE.CatmullRomCurve3([V(0, 0.02, -0.2), V(0.01, 0.025, -0.08), V(-0.008, 0.03, 0.04), V(0, 0.04, 0.14)]);
  g.add(new THREE.Mesh(shapedTube(staff, 20, 8, (t) => 0.012 - t * 0.003 + Math.sin(t * 30) * 0.0015), obsidian));
  for (let i = 0; i < 4; i++) {
    const t = 0.15 + i * 0.2;
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.0135 - t * 0.003, 0.0018, 6, 14), rune);
    const p = staff.getPointAt(t), tan = staff.getTangentAt(t);
    r.position.copy(p);
    r.quaternion.setFromUnitVectors(V(0, 0, 1), tan);
    g.add(r);
  }
  // Claw cradle
  const head = V(0, 0.07, 0.19);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const claw = new THREE.CatmullRomCurve3([V(0, 0.04, 0.14), V(Math.cos(a) * 0.03, 0.055 + Math.sin(a) * 0.03, 0.17), V(Math.cos(a) * 0.026, 0.07 + Math.sin(a) * 0.026, 0.215), V(Math.cos(a) * 0.012, 0.07 + Math.sin(a) * 0.012, 0.235)]);
    g.add(new THREE.Mesh(shapedTube(claw, 10, 6, (t) => 0.005 * (1 - t * 0.8)), obsidian));
  }
  // The orb: a black core in a violet glow
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.022, 20, 14), new THREE.MeshStandardMaterial({ color: 0x050208, roughness: 0.1, metalness: 0.4, emissive: 0x1a0430 }));
  core.position.copy(head);
  g.add(core);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.034, 20, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.4, 3), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.position.copy(head);
  g.add(halo);
  g.userData.orb = halo;
  muzzleAt(g, head.x, head.y, head.z + 0.03);
  return g;
}

export function makeFootWeaponMesh(id: FootWeaponId): THREE.Group {
  if (id === 'sniper' || id === 'void') {
    const t = id === 'sniper' ? seedSniper() : voidOrb();
    t.traverse((o) => { const mm = o as THREE.Mesh; if (mm.isMesh && !(mm.material as THREE.Material).transparent) mm.castShadow = true; });
    return t;
  }
  const g = id === 'pebble' ? slingshot() : id === 'straw' ? strawShooter() : id === 'squirt' ? squirtBottle() : id === 'grenade' ? grenadeBandolier() : id === 'rocket' ? bazooka() : id === 'grape' ? grapeSling() : beeJar();
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m.material as THREE.Material).transparent) m.castShadow = true;
  });
  return g;
}

/** Leather harness: a strap around the hamster's middle and a stitched saddle pad with a brass buckle. */
export function makeHarness(): THREE.Group {
  const g = new THREE.Group();
  const m = M();
  const arc = new THREE.EllipseCurve(0, 0, 0.165, 0.15, -Math.PI * 0.08, Math.PI * 1.08, false, 0);
  const pts = arc.getPoints(40).map((p) => V(p.x, p.y - 0.152, 0));
  const strapGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.012, 4, false);
  strapGeo.scale(1, 1, 1.8);
  g.add(new THREE.Mesh(strapGeo, m.leather));
  const pad = new THREE.Shape();
  pad.moveTo(-0.04, -0.06);
  pad.quadraticCurveTo(-0.05, 0, -0.04, 0.06);
  pad.lineTo(0.04, 0.06);
  pad.quadraticCurveTo(0.05, 0, 0.04, -0.06);
  pad.closePath();
  const padGeo = new THREE.ExtrudeGeometry(pad, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.004, bevelSegments: 2 });
  padGeo.rotateX(-Math.PI / 2);
  const pm = new THREE.Mesh(padGeo, m.leatherDark);
  pm.position.y = -0.002;
  g.add(pm);
  const buckle = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0028, 6, 4), m.brass);
  buckle.rotation.set(0, Math.PI / 2, Math.PI / 4);
  buckle.position.set(0.158, -0.07, 0);
  g.add(buckle);
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return g;
}

/** Turn a weapon model to polished gold (materials are cloned). */
export function gild(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const src = m.material as THREE.MeshStandardMaterial;
    if (src.transparent) return;
    m.material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xffc040).lerp(src.color ?? new THREE.Color(1, 1, 1), 0.15), metalness: 1, roughness: 0.22,
      normalMap: src.normalMap ?? null, emissive: 0x3a2400, emissiveIntensity: 0.5,
    });
  });
}

/** Inventory + firing state for on-foot weapons. */
export class Arsenal {
  readonly ammo = new Map<FootWeaponId, number>();
  equipped: FootWeaponId | null = null;
  private cooldown = 0;
  /** Squirt-bottle water, refilled in water. */
  get water(): number { return this.ammo.get('squirt') ?? 0; }

  owns(id: FootWeaponId): boolean {
    return this.ammo.has(id);
  }

  /** Add a weapon (or its ammo). Returns ammo gained. */
  give(id: FootWeaponId): number {
    const def = FOOT_WEAPONS.find((w) => w.id === id)!;
    const had = this.ammo.get(id) ?? 0;
    const now = Math.min(MAX_AMMO[id], had + def.ammoPerPickup);
    this.ammo.set(id, now);
    return now - had;
  }

  maxAmmo(id: FootWeaponId): number {
    return MAX_AMMO[id];
  }

  /** Hotkey: select, or holster if it's already out. Returns the outcome for the UI. */
  select(index: number): 'equipped' | 'holstered' | 'missing' {
    const id = FOOT_IDS[index];
    if (!id || !this.owns(id)) return 'missing';
    if (this.equipped === id) {
      this.equipped = null;
      return 'holstered';
    }
    this.equipped = id;
    this.cooldown = Math.max(this.cooldown, 0.2);
    return 'equipped';
  }

  /** Advance cooldowns; returns true if a shot should fire now. */
  step(dt: number, wantFire: boolean, o: { rateMul?: number; free?: boolean } = {}): boolean {
    this.cooldown = Math.max(0, this.cooldown - dt);
    const id = this.equipped;
    if (!id || !wantFire || this.cooldown > 0) return false;
    const left = this.ammo.get(id) ?? 0;
    if (left <= 0 && !o.free) return false;
    if (!o.free) this.ammo.set(id, left - 1);
    this.cooldown = WEAPONS[id].interval * (o.rateMul ?? 1);
    return true;
  }

  /** Self-reloading weapons: seconds per round, and delay after firing before reloading starts. */
  static readonly RELOAD: Partial<Record<FootWeaponId, { per: number; delay: number }>> = {
    rocket: { per: 0.9, delay: 0.5 },
    grape: { per: 6, delay: 1 },
    sniper: { per: 1.5, delay: 0.7 },
    void: { per: 7, delay: 1.5 },
  };
  private readonly reloadT = new Map<FootWeaponId, number>();
  private readonly sinceFire = new Map<FootWeaponId, number>();
  /** 0..1 progress of the next round for each self-reloading weapon (for the HUD). */
  readonly reloadProgress = new Map<FootWeaponId, number>();

  /** Per-tick upkeep: self-reloading weapons load one round at a time. Returns the ids that just loaded a round. */
  tick(dt: number, fired: FootWeaponId | null): FootWeaponId[] {
    const loaded: FootWeaponId[] = [];
    for (const [id, r] of Object.entries(Arsenal.RELOAD) as [FootWeaponId, { per: number; delay: number }][]) {
      if (!this.owns(id)) continue;
      const since = fired === id ? 0 : (this.sinceFire.get(id) ?? 99) + dt;
      this.sinceFire.set(id, since);
      const have = this.ammo.get(id) ?? 0, max = this.maxAmmo(id);
      if (have >= max || since < r.delay) {
        this.reloadT.set(id, 0);
        this.reloadProgress.set(id, have >= max ? 1 : 0);
        continue;
      }
      const t = (this.reloadT.get(id) ?? 0) + dt;
      this.reloadProgress.set(id, Math.min(1, t / r.per));
      if (t >= r.per) {
        this.reloadT.set(id, 0);
        this.ammo.set(id, have + 1);
        loaded.push(id);
      } else this.reloadT.set(id, t);
    }
    return loaded;
  }

  refillWater(dt: number): boolean {
    if (!this.owns('squirt')) return false;
    const w = this.water, max = this.maxAmmo('squirt');
    if (w >= max) return false;
    this.ammo.set('squirt', Math.min(max, w + 80 * dt));
    return true;
  }
}
