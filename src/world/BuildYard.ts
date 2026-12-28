import * as THREE from 'three';
import type { Collider } from '../game/Physics';
import { FLOORS, TREELANDS, WALLS, YARD, col, planks, texMat } from './Treelands';

/**
 * The Build Yard: a big empty lot behind the treehouse where you build anything, piece by
 * piece, for seeds. Walls (pick width, height, window or doorway, wallpaper), floors and
 * raised platforms, stairs, roofs (style, size, colour) and furniture. Aim with the
 * crosshair; a see-through preview shows where it goes.
 *
 * Pieces are stored local to TREELANDS: (x, z) is the footprint centre, y its base.
 */
export type PieceKind = 'wall' | 'floor' | 'stairs' | 'roof' | 'furn';
export interface YardPiece {
  t: PieceKind;
  x: number; y: number; z: number;
  /** Quarter turns. */
  r: number;
  /** Width (along local x), height (walls; floor elevation; stairs rise), depth (local z). */
  w: number; h: number; d: number;
  /** Wallpaper / floor id, roof style, or furniture id. */
  s: string;
  /** Wall opening (window/door style) or roof colour. */
  o?: string;
}

export const MAX_PIECES = 400;
export const WALL_W = [1, 2, 3, 4];
export const WALL_H = [0.5, 1, 1.5, 2, 2.6];
export const OPENINGS: Record<string, { name: string; icon: string; price: number; minH: number; minW: number }> = {
  none: { name: 'Plain', icon: '🧱', price: 0, minH: 0, minW: 0 },
  square: { name: 'Square window', icon: '🔲', price: 10, minH: 1.5, minW: 1 },
  wide: { name: 'Wide window', icon: '🪟', price: 15, minH: 1.5, minW: 2 },
  round: { name: 'Round window', icon: '⭕', price: 15, minH: 1.5, minW: 1 },
  arch: { name: 'Arched window', icon: '🌙', price: 20, minH: 1.5, minW: 1 },
  door: { name: 'Doorway', icon: '🔳', price: 10, minH: 1.5, minW: 1 },
  doorx: { name: 'Doorway with a door', icon: '🚪', price: 25, minH: 1.5, minW: 1 },
  fake: { name: 'Fake wall (walk right through it!)', icon: '👻', price: 15, minH: 0, minW: 0 },
};
/** Biggest you can size a piece by holding: this long/wide, and walls/stairs this tall (metres). */
export const MAX_LEN = 20, MAX_TALL = 8;
export const FLOOR_SIZES = [1, 2, 3, 4];
export const FLOOR_ELEV = [0, 0.6, 1.3, 2.6];
export const STAIR_RISE = [0.6, 1.3, 2.6];
export const ROOF_STYLES: Record<string, { name: string; icon: string; perM2: number }> = {
  flat: { name: 'Flat', icon: '▬', perM2: 3 },
  gable: { name: 'Pointed', icon: '🏠', perM2: 5 },
  pyramid: { name: 'Pyramid', icon: '🔺', perM2: 6 },
  dome: { name: 'Dome', icon: '🟠', perM2: 8 },
};
export const ROOF_SIZES = [2, 3, 4, 6];
export const ROOF_COLORS: Record<string, { name: string; hex: number; price: number }> = {
  red: { name: 'Red', hex: 0xc23b2e, price: 0 },
  blue: { name: 'Blue', hex: 0x2f6fd0, price: 0 },
  green: { name: 'Green', hex: 0x3a9a4a, price: 0 },
  brown: { name: 'Brown', hex: 0x6a4a2e, price: 0 },
  purple: { name: 'Purple', hex: 0x8a4ad0, price: 10 },
  pink: { name: 'Pink', hex: 0xff8ac0, price: 10 },
  gold: { name: 'Gold', hex: 0xe0b030, price: 40 },
};
export const YARD_FURN: Record<string, { name: string; icon: string; price: number; w: number; d: number; h: number; solid?: boolean }> = {
  bed: { name: 'Bed', icon: '🛏️', price: 80, w: 1.0, d: 1.9, h: 0.5 },
  couch: { name: 'Couch', icon: '🛋️', price: 90, w: 2.2, d: 0.8, h: 0.8 },
  table: { name: 'Table', icon: '🍽️', price: 40, w: 1.4, d: 0.9, h: 0.5 },
  chair: { name: 'Chair', icon: '🪑', price: 25, w: 0.5, d: 0.5, h: 0.9 },
  lamp: { name: 'Floor Lamp', icon: '💡', price: 30, w: 0.4, d: 0.4, h: 1.5 },
  plant: { name: 'Potted Plant', icon: '🪴', price: 25, w: 0.5, d: 0.5, h: 0.9 },
  flowers: { name: 'Flower Pot', icon: '🌷', price: 15, w: 0.4, d: 0.4, h: 0.6 },
  tv: { name: 'Big TV', icon: '📺', price: 70, w: 1.2, d: 0.4, h: 1.2 },
  bookshelf: { name: 'Bookshelf', icon: '📚', price: 45, w: 1.4, d: 0.4, h: 1.5 },
  rug: { name: 'Rug', icon: '🟠', price: 20, w: 2, d: 1.4, h: 0.03, solid: false },
  fridge: { name: 'Fridge', icon: '🧊', price: 60, w: 0.9, d: 0.8, h: 1.6 },
  tub: { name: 'Bathtub', icon: '🛁', price: 90, w: 1.9, d: 1.0, h: 0.45 },
  fishtank: { name: 'Fish Tank', icon: '🐠', price: 60, w: 0.9, d: 0.45, h: 1.05 },
  piano: { name: 'Piano', icon: '🎹', price: 150, w: 1.8, d: 0.7, h: 1.2 },
  arcade: { name: 'Arcade Cabinet', icon: '🕹️', price: 120, w: 0.8, d: 0.6, h: 1.5 },
  trophy: { name: 'Trophy', icon: '🏆', price: 50, w: 0.4, d: 0.4, h: 0.85 },
  beanbag: { name: 'Bean Bag', icon: '🫘', price: 35, w: 0.8, d: 0.8, h: 0.45 },
  balloons: { name: 'Balloons', icon: '🎈', price: 25, w: 0.6, d: 0.6, h: 2.0, solid: false },
  toilet: { name: 'Toilet', icon: '🚽', price: 40, w: 0.55, d: 0.75, h: 0.85 },
  pc: { name: 'Gaming PC (play arcade games!)', icon: '🖥️', price: 120, w: 1.3, d: 0.7, h: 1.3 },
  espresso: { name: 'Espresso Machine (refills energy!)', icon: '☕', price: 80, w: 0.7, d: 0.5, h: 1.15 },
  closet: { name: 'Closet (buy hats & glasses!)', icon: '👗', price: 100, w: 1.4, d: 0.65, h: 2.0 },
};

export function stairSteps(rise: number): number {
  return Math.ceil(rise / 0.15);
}

/** Seeds a piece costs (wallpaper/floor patterns are bought separately, once). */
export function pieceCost(p: YardPiece): number {
  switch (p.t) {
    case 'wall': return Math.ceil(p.w * p.h * 4) + (OPENINGS[p.o ?? 'none']?.price ?? 0);
    case 'floor': return p.w * p.d * 3 + (p.h > 0 ? Math.ceil(p.w * p.d * 2 + p.h * 6) : 0);
    case 'stairs': return Math.ceil(stairSteps(p.h) * p.w * 1.5);
    case 'roof': return Math.ceil(p.w * p.d * (ROOF_STYLES[p.s]?.perM2 ?? 4)) + (ROOF_COLORS[p.o ?? 'red']?.price ?? 0);
    case 'furn': return YARD_FURN[p.s]?.price ?? 50;
  }
}

export function pieceName(p: YardPiece): string {
  switch (p.t) {
    case 'wall': return p.o === 'fake' ? `${p.w}×${p.h} m 👻 fake wall` : `${p.w}×${p.h} m wall${p.o && p.o !== 'none' ? ` (${OPENINGS[p.o].name.toLowerCase()})` : ''}`;
    case 'floor': return p.h > 0 ? `${p.w}×${p.d} m platform (${p.h} m up)` : `${p.w}×${p.d} m floor`;
    case 'stairs': return `Stairs (${p.h} m up)`;
    case 'roof': return `${p.w}×${p.d} m ${ROOF_STYLES[p.s].name.toLowerCase()} roof`;
    case 'furn': return YARD_FURN[p.s].name;
  }
}

/** Footprint (world-axis width, depth) after rotation. */
function footprint(p: YardPiece): [number, number] {
  const d = p.t === 'wall' ? 0.12 : p.t === 'stairs' ? stairSteps(p.h) * 0.2 : p.d;
  return p.r % 2 ? [d, p.w] : [p.w, d];
}

export function cleanYard(v: unknown): YardPiece[] {
  if (!Array.isArray(v)) return [];
  const num = (n: unknown, lo: number, hi: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo);
  return v.slice(0, MAX_PIECES).flatMap((raw): YardPiece[] => {
    if (!raw || typeof raw !== 'object') return [];
    const q = raw as YardPiece;
    if (!['wall', 'floor', 'stairs', 'roof', 'furn'].includes(q.t) || typeof q.s !== 'string') return [];
    if (q.t === 'furn' && !(q.s in YARD_FURN)) return [];
    if (q.t === 'roof' && !(q.s in ROOF_STYLES)) return [];
    if (q.t === 'wall' && !(q.s in WALLS)) return [];
    if (q.t === 'floor' && !(q.s in FLOORS)) return [];
    return [{ t: q.t, x: num(q.x, YARD.x0, YARD.x1), y: num(q.y, 0, 14), z: num(q.z, YARD.z0, YARD.z1), r: Math.round(num(q.r, 0, 3)), w: num(q.w, 0.4, MAX_LEN), h: num(q.h, 0, MAX_TALL), d: num(q.d, 0, MAX_LEN), s: q.s, ...(typeof q.o === 'string' ? { o: q.o } : {}) }];
  });
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

const glassMat = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.3, roughness: 0.05, emissive: 0x5a8ab0, emissiveIntensity: 0.3, side: THREE.DoubleSide });

/** Opening in a w×h wall, in wall coords (x 0..w, y 0..h). Door is returned as a gap. */
function openingShape(o: string, w: number, h: number): { hole: THREE.Path | null; door: [number, number, number] | null } {
  const cx = w / 2;
  switch (o) {
    case 'square': { const s = Math.min(0.8, w - 0.4, h * 0.4), cy = h * 0.58; const p = new THREE.Path(); p.moveTo(cx - s / 2, cy - s / 2); p.lineTo(cx + s / 2, cy - s / 2); p.lineTo(cx + s / 2, cy + s / 2); p.lineTo(cx - s / 2, cy + s / 2); p.closePath(); return { hole: p, door: null }; }
    case 'wide': { const a = Math.max(0.8, w - 0.6), b = Math.min(0.7, h * 0.35), cy = h * 0.58; const p = new THREE.Path(); p.moveTo(cx - a / 2, cy - b / 2); p.lineTo(cx + a / 2, cy - b / 2); p.lineTo(cx + a / 2, cy + b / 2); p.lineTo(cx - a / 2, cy + b / 2); p.closePath(); return { hole: p, door: null }; }
    case 'round': { const r = Math.min(0.4, (w - 0.4) / 2, h * 0.22); const p = new THREE.Path(); p.absarc(cx, h * 0.6, r, 0, Math.PI * 2, false); return { hole: p, door: null }; }
    case 'arch': { const a = Math.min(0.8, w - 0.4), y0 = h * 0.3, y1 = h * 0.6; const p = new THREE.Path(); p.moveTo(cx - a / 2, y0); p.lineTo(cx + a / 2, y0); p.lineTo(cx + a / 2, y1); p.absarc(cx, y1, a / 2, 0, Math.PI, false); p.closePath(); return { hole: p, door: null }; }
    case 'door':
    case 'doorx': { const a = Math.min(0.9, w - 0.3), dh = Math.min(1.3, h - 0.2); return { hole: null, door: [cx - a / 2, cx + a / 2, dh] }; }
    default: return { hole: null, door: null };
  }
}

interface Built { group: THREE.Group; local: [number, number, number, number, number, number][] }

function box(g: THREE.Group, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  return m;
}
function cyl(g: THREE.Group, x: number, z: number, r: number, y0: number, y1: number, mat: THREE.Material, rTop = r): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, r, y1 - y0, 14), mat);
  m.position.set(x, (y0 + y1) / 2, z);
  m.castShadow = true;
  g.add(m);
  return m;
}
function ball(g: THREE.Group, x: number, y: number, z: number, r: number, mat: THREE.Material, sy = 1): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat);
  m.position.set(x, y, z);
  m.scale.y = sy;
  g.add(m);
  return m;
}

/**
 * Map a mesh's texture from where it sits in the YARD, not from the piece itself: floors side by side
 * then carry on the same pattern across the join, all facing the same way, however each one is turned
 * or sized. `tile`: metres per repeat of the pattern.
 */
function yardUV(m: THREE.Mesh, p: YardPiece, tile: number): void {
  const g = m.geometry, pos = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv;
  const th = (p.r * Math.PI) / 2, c = Math.cos(th), sn = Math.sin(th);
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i) + m.position.x, ly = pos.getY(i) + m.position.y, lz = pos.getZ(i) + m.position.z;
    // (same turn as the piece's group: rotation.y = r × 90°)
    const wx = p.x + lx * c + lz * sn, wz = p.z - lx * sn + lz * c;
    const nx = nrm.getX(i) * c + nrm.getZ(i) * sn, ny = nrm.getY(i);
    if (Math.abs(ny) > 0.5) uv.setXY(i, wx / tile, -wz / tile);
    else if (Math.abs(nx) > 0.5) uv.setXY(i, wz / tile, (p.y + ly) / tile);
    else uv.setXY(i, wx / tile, (p.y + ly) / tile);
  }
  uv.needsUpdate = true;
}

/** Build a piece in its own local frame (centred, base at y 0); `local` lists solid boxes. */
function buildPiece(p: YardPiece): Built {
  const g = new THREE.Group();
  const local: Built['local'] = [];
  const solidBox = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => local.push([x0, y0, z0, x1, y1, z1]);
  const W = p.w, H = p.h, D = p.d;
  switch (p.t) {
    case 'wall': {
      const T = 0.12;
      const { hole, door } = openingShape(p.o ?? 'none', W, H);
      const shape = new THREE.Shape();
      if (door) {
        const [a, b, dh] = door;
        shape.moveTo(0, 0); shape.lineTo(a, 0); shape.lineTo(a, dh); shape.lineTo(b, dh); shape.lineTo(b, 0); shape.lineTo(W, 0); shape.lineTo(W, H); shape.lineTo(0, H); shape.closePath();
        solidBox(-W / 2, 0, -T / 2, -W / 2 + a, H, T / 2);
        solidBox(-W / 2 + b, 0, -T / 2, W / 2, H, T / 2);
        solidBox(-W / 2 + a, dh, -T / 2, -W / 2 + b, H, T / 2);
      } else {
        shape.moveTo(0, 0); shape.lineTo(W, 0); shape.lineTo(W, H); shape.lineTo(0, H); shape.closePath();
        if (hole) shape.holes.push(hole);
        solidBox(-W / 2, 0, -T / 2, W / 2, H, T / 2);
      }
      const geo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false });
      geo.translate(-W / 2, 0, -T / 2);
      const m = new THREE.Mesh(geo, texMat('wall', p.s));
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      if (hole) {
        const glass = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(hole.getPoints(24))), glassMat);
        glass.position.set(-W / 2, 0, 0);
        g.add(glass);
      }
      // A real door in the doorway: hinged on one side, it swings open by itself when you come close
      if (door && p.o === 'doorx') {
        const [a, b, dh] = door;
        const hinge = new THREE.Group();
        hinge.position.set(-W / 2 + a, 0, 0);
        const dw = b - a;
        const wood = col(0x8a5a32, 0.25);
        box(hinge, 0.01, 0.01, -0.03, dw - 0.01, dh - 0.01, 0.03, wood);
        // panels and a golden knob on both sides
        for (const zs of [-1, 1]) {
          box(hinge, 0.1, dh * 0.55, zs * 0.03, dw - 0.1, dh - 0.1, zs * 0.045, col(0x9a6a40, 0.3));
          box(hinge, 0.1, 0.1, zs * 0.03, dw - 0.1, dh * 0.5, zs * 0.045, col(0x9a6a40, 0.3));
          ball(hinge, dw - 0.12, dh * 0.48, zs * 0.06, 0.035, col(0xffc83a, 0.3));
        }
        g.add(hinge);
        g.userData.door = hinge;
      }
      // A little trim along the top (sitting a hair above the wall's own top face, so the two
      // don't fight over the same pixels and flicker white)
      box(g, -W / 2 - 0.005, H - 0.04, -T / 2 - 0.012, W / 2 + 0.005, H + 0.012, T / 2 + 0.012, col(0x7a5130, 0.2));
      break;
    }
    case 'floor': {
      const top = H, mat = texMat('floor', p.s);
      const slab = box(g, -W / 2, Math.max(0, top - 0.12), -D / 2, W / 2, top + (H === 0 ? 0.03 : 0), D / 2, mat);
      slab.receiveShadow = true;
      yardUV(slab, p, 1.2);
      solidBox(-W / 2, Math.max(0, top - 0.12), -D / 2, W / 2, top + (H === 0 ? 0.03 : 0), D / 2);
      if (H > 0) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const x = sx * (W / 2 - 0.08), z = sz * (D / 2 - 0.08);
        cyl(g, x, z, 0.06, 0, top - 0.12, col(0x7a5130, 0.2));
        solidBox(x - 0.06, 0, z - 0.06, x + 0.06, top - 0.12, z + 0.06);
      }
      break;
    }
    case 'stairs': {
      const n = stairSteps(H), run = n * 0.2, wood = planks(), trim = col(0x7a5130, 0.2);
      for (let i = 0; i < n; i++) {
        const top = ((i + 1) / n) * H, z0 = -run / 2 + i * 0.2;
        box(g, -W / 2, 0, z0, W / 2, top, z0 + 0.2, i % 2 ? wood : trim);
        solidBox(-W / 2, 0, z0, W / 2, top, z0 + 0.2);
      }
      break;
    }
    case 'roof': {
      const c = col(ROOF_COLORS[p.o ?? 'red']?.hex ?? 0xc23b2e, 0.2, { roughness: 0.6 });
      const rh = Math.min(W, D) * 0.42, ow = W + 0.2, od = D + 0.2;
      box(g, -ow / 2, 0, -od / 2, ow / 2, 0.12, od / 2, c);
      solidBox(-ow / 2, 0, -od / 2, ow / 2, 0.12, od / 2);
      if (p.s === 'gable') {
        const tri = new THREE.Shape();
        tri.moveTo(-od / 2, 0); tri.lineTo(od / 2, 0); tri.lineTo(0, rh); tri.closePath();
        const geo = new THREE.ExtrudeGeometry(tri, { depth: ow, bevelEnabled: false });
        geo.rotateY(Math.PI / 2);
        geo.translate(-ow / 2, 0.12, 0);
        const m = new THREE.Mesh(geo, c);
        m.castShadow = true;
        g.add(m);
      } else if (p.s === 'pyramid') {
        const geo = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
        geo.rotateY(Math.PI / 4);
        const m = new THREE.Mesh(geo, c);
        m.scale.set(ow, rh, od);
        m.position.y = 0.12 + rh / 2;
        m.castShadow = true;
        g.add(m);
      } else if (p.s === 'dome') {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), c);
        m.scale.set(ow, rh * 2.2, od);
        m.position.y = 0.12;
        m.castShadow = true;
        g.add(m);
        ball(g, 0, 0.12 + rh * 1.1 + 0.08, 0, 0.1, col(0xffe060, 0.8));
      }
      break;
    }
    case 'furn': {
      const f = YARD_FURN[p.s];
      const hw = f.w / 2, hd = f.d / 2;
      if (f.solid !== false) solidBox(-hw, 0, -hd, hw, f.h, hd);
      const C = (hex: number, glow = 0.3, extra: THREE.MeshStandardMaterialParameters = {}) => col(hex, glow, extra);
      switch (p.s) {
        case 'bed':
          box(g, -hw, 0, -hd, hw, 0.22, hd, C(0x8a5d33)); box(g, -hw + 0.04, 0.22, -hd + 0.04, hw - 0.04, 0.36, hd - 0.04, C(0xf8f4ff, 0.45));
          box(g, -hw + 0.06, 0.36, hd - 0.45, hw - 0.06, 0.44, hd - 0.06, C(0xffffff, 0.5)); box(g, -hw + 0.04, 0.36, -hd + 0.04, hw - 0.04, 0.4, hd - 0.55, C(0x5a8adf, 0.35));
          box(g, -hw, 0, hd - 0.08, hw, 0.75, hd, C(0x7a5130));
          break;
        case 'couch':
          box(g, -hw + 0.12, 0.05, -hd, hw - 0.12, 0.3, hd, C(0x6a7fb0)); box(g, -hw + 0.12, 0.3, hd - 0.18, hw - 0.12, 0.8, hd, C(0x6a7fb0));
          box(g, -hw, 0, -hd, -hw + 0.12, 0.5, hd, C(0x5a6fa0)); box(g, hw - 0.12, 0, -hd, hw, 0.5, hd, C(0x5a6fa0));
          for (const x of [-0.6, 0, 0.6]) box(g, x - 0.3, 0.3, -hd + 0.02, x + 0.3, 0.38, hd - 0.2, C(0x7a8fc0, 0.42));
          break;
        case 'table':
          box(g, -hw, 0.44, -hd, hw, 0.5, hd, C(0xc89060)); for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, sx * (hw - 0.1) - 0.04, 0, sz * (hd - 0.1) - 0.04, sx * (hw - 0.1) + 0.04, 0.44, sz * (hd - 0.1) + 0.04, C(0x8a5d33));
          break;
        case 'chair':
          box(g, -hw, 0.3, -hd, hw, 0.36, hd, C(0xe05a3a)); box(g, -hw, 0.36, hd - 0.06, hw, 0.9, hd, C(0xe05a3a));
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, sx * (hw - 0.05) - 0.03, 0, sz * (hd - 0.05) - 0.03, sx * (hw - 0.05) + 0.03, 0.3, sz * (hd - 0.05) + 0.03, C(0x8a5d33));
          break;
        case 'lamp': cyl(g, 0, 0, 0.15, 0, 0.04, C(0x55555f)); cyl(g, 0, 0, 0.025, 0, 1.3, C(0x55555f)); cyl(g, 0, 0, 0.22, 1.25, 1.5, C(0xfff0b0, 1.5), 0.14); break;
        case 'plant': cyl(g, 0, 0, 0.2, 0, 0.32, C(0xc0603a), 0.24); for (let i = 0; i < 5; i++) ball(g, Math.cos(i * 1.3) * 0.1, 0.5 + i * 0.08, Math.sin(i * 1.3) * 0.1, 0.18, C(0x3f9a3a), 1.4); break;
        case 'flowers': cyl(g, 0, 0, 0.16, 0, 0.25, C(0xc0603a), 0.19); for (let i = 0; i < 4; i++) { cyl(g, (i - 1.5) * 0.06, 0, 0.01, 0.25, 0.5 + i * 0.03, C(0x3a8a2a)); ball(g, (i - 1.5) * 0.06, 0.52 + i * 0.03, 0, 0.05, C([0xff5a8a, 0xffd24a, 0xffffff, 0xb05aff][i], 0.6)); } break;
        case 'tv': box(g, -hw, 0, -hd, hw, 0.45, hd, C(0x3a2a20)); box(g, -hw + 0.05, 0.45, -0.04, hw - 0.05, 1.2, 0.04, C(0x111118)); box(g, -hw + 0.1, 0.5, 0.041, hw - 0.1, 1.15, 0.045, C(0x5aff8a, 1.4)); break;
        case 'bookshelf':
          box(g, -hw, 0, -hd, hw, f.h, hd, C(0x6a4424));
          for (let r = 0; r < 3; r++) for (let n = 0; n < 7; n++) box(g, -hw + 0.08 + n * 0.18, 0.1 + r * 0.48, hd, -hw + 0.22 + n * 0.18, 0.45 + r * 0.48, hd + 0.03, C([0xc0392b, 0x2e86c1, 0x27ae60, 0xf1c40f, 0x8e44ad][(r + n) % 5], 0.4));
          break;
        case 'rug': { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.03, 28), C(0xe08a3a, 0.35)); m.scale.set(f.w, 1, f.d); m.position.y = 0.015; g.add(m); break; }
        case 'fridge': box(g, -hw, 0, -hd, hw, f.h, hd, C(0xf4f6fa, 0.35)); box(g, hw - 0.15, 0.5, hd, hw - 0.1, 1.3, hd + 0.03, C(0x9a9aa4)); box(g, -hw, 1.05, hd, hw, 1.08, hd + 0.01, C(0x9a9aa4)); break;
        case 'tub': {
          // A rounded claw-foot tub: curved white shell, bubbly water, a chrome tap and a rubber duck
          const white = C(0xfbfbfd, 0.32, { roughness: 0.25 }), chrome = C(0xd8dde6, 0.2, { metalness: 0.9, roughness: 0.2 }), gold = C(0xffc83a, 0.4, { metalness: 0.8, roughness: 0.3 });
          const rr = (w: number, d: number, r: number) => {
            const sh = new THREE.Shape();
            sh.moveTo(-w / 2 + r, -d / 2); sh.lineTo(w / 2 - r, -d / 2); sh.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
            sh.lineTo(w / 2, d / 2 - r); sh.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2); sh.lineTo(-w / 2 + r, d / 2);
            sh.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r); sh.lineTo(-w / 2, -d / 2 + r); sh.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
            return sh;
          };
          const lift = 0.1, top = f.h;
          const outer = rr(f.w, f.d, f.d * 0.45), inner = rr(f.w - 0.12, f.d - 0.12, (f.d - 0.12) * 0.45);
          outer.holes.push(inner);
          const shellGeo = new THREE.ExtrudeGeometry(outer, { depth: top - lift, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 3, curveSegments: 14 });
          shellGeo.rotateX(-Math.PI / 2);
          const shell = new THREE.Mesh(shellGeo, white);
          shell.position.y = lift;
          shell.castShadow = shell.receiveShadow = true;
          g.add(shell);
          const floorGeo = new THREE.ShapeGeometry(rr(f.w - 0.1, f.d - 0.1, (f.d - 0.1) * 0.45), 14);
          floorGeo.rotateX(-Math.PI / 2);
          const bottom = new THREE.Mesh(floorGeo, white);
          bottom.position.y = lift + 0.01;
          g.add(bottom);
          const water = new THREE.Mesh(floorGeo.clone(), C(0x7fd0ff, 0.5, { transparent: true, opacity: 0.75, roughness: 0.05 }));
          water.position.y = top - 0.12;
          g.add(water);
          for (let i = 0; i < 14; i++) ball(g, -hw + 0.3 + (i % 7) * 0.2 + (i > 6 ? 0.1 : 0), top - 0.1, i > 6 ? 0.1 : -0.12, 0.05 + (i % 3) * 0.015, C(0xffffff, 0.6), 0.7);
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) { ball(g, sx * (hw - 0.22), 0.06, sz * (hd - 0.14), 0.06, gold, 0.9); cyl(g, sx * (hw - 0.22), sz * (hd - 0.14), 0.03, 0.06, lift + 0.03, gold); }
          // Tap at one end: a pipe up, a curved spout and two knobs
          cyl(g, -hw + 0.05, 0, 0.025, top, top + 0.25, chrome);
          const spout = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.02, 8, 16, Math.PI), chrome);
          spout.position.set(-hw + 0.13, top + 0.25, 0);
          g.add(spout);
          for (const sz of [-1, 1]) { cyl(g, -hw + 0.05, sz * 0.12, 0.012, top, top + 0.1, chrome); ball(g, -hw + 0.05, top + 0.12, sz * 0.12, 0.03, C(sz < 0 ? 0xff5a5a : 0x5a8aff, 0.5)); }
          // Rubber duck
          ball(g, 0.25, top - 0.06, 0.05, 0.07, C(0xffd23a, 0.5), 0.8);
          ball(g, 0.29, top + 0.03, 0.05, 0.045, C(0xffd23a, 0.5));
          ball(g, 0.335, top + 0.025, 0.05, 0.022, C(0xff8a2a, 0.5), 0.6);
          break;
        }
        case 'toilet': {
          // A white toilet: tank at the back, round bowl, a seat and lid (lid up), chrome flush handle
          const white = C(0xfbfbfd, 0.32, { roughness: 0.25 }), chrome = C(0xd8dde6, 0.2, { metalness: 0.9, roughness: 0.2 });
          const ped = cyl(g, 0, 0.05, 0.13, 0, 0.32, white, 0.11);
          ped.scale.z = 1.3;
          const bowl = cyl(g, 0, 0.08, 0.2, 0.3, 0.44, white, 0.24);
          bowl.scale.z = 1.25;
          const seat = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.035, 10, 28), white);
          seat.rotation.x = Math.PI / 2;
          seat.scale.set(1, 1.25, 0.7);
          seat.position.set(0, 0.46, 0.08);
          g.add(seat);
          const hole = new THREE.Mesh(new THREE.CircleGeometry(0.17, 24), C(0x7fd0ff, 0.5));
          hole.rotation.x = -Math.PI / 2;
          hole.scale.set(1, 1.25, 1);
          hole.position.set(0, 0.4, 0.08);
          g.add(hole);
          box(g, -hw + 0.02, 0.44, -hd, hw - 0.02, f.h, -hd + 0.22, white);
          box(g, -hw, f.h, -hd - 0.01, hw, f.h + 0.04, -hd + 0.24, white);
          const lid = box(g, -0.21, 0.47, -hd + 0.23, 0.21, 0.79, -hd + 0.26, white);
          lid.rotation.x = -0.12;
          box(g, hw - 0.12, f.h - 0.12, -hd + 0.22, hw - 0.02, f.h - 0.09, -hd + 0.25, chrome);
          break;
        }
        case 'pc': {
          // A desk with a glowing monitor, keyboard, mouse, an RGB tower and a comfy chair
          const desk = C(0x3a3a44, 0.2), black = C(0x15151a, 0.12);
          box(g, -hw, 0.7, -hd, hw, 0.75, hd, desk);
          for (const sx of [-1, 1]) box(g, sx * (hw - 0.04) - 0.03, 0, -hd + 0.03, sx * (hw - 0.04) + 0.03, 0.7, hd - 0.03, desk);
          // monitor (screen faces the front, +z)
          box(g, -0.42, 0.85, -hd + 0.08, 0.42, 1.3, -hd + 0.12, black);
          const screen = box(g, -0.39, 0.88, -hd + 0.121, 0.39, 1.27, -hd + 0.125, C(0x3a8aff, 1.3));
          screen.castShadow = false;
          box(g, -0.3, 1.1, -hd + 0.126, 0.05, 1.18, -hd + 0.128, C(0xffd23a, 1.6));
          box(g, -0.3, 0.96, -hd + 0.126, 0.25, 1.0, -hd + 0.128, C(0x3ad06a, 1.6));
          cyl(g, 0, -hd + 0.1, 0.02, 0.75, 0.86, black);
          box(g, -0.1, 0.75, -hd + 0.05, 0.1, 0.76, -hd + 0.16, black);
          // keyboard and mouse
          box(g, -0.3, 0.75, 0.0, 0.2, 0.77, 0.15, black);
          for (let r = 0; r < 3; r++) for (let k = 0; k < 10; k++) box(g, -0.28 + k * 0.047, 0.77, 0.015 + r * 0.045, -0.245 + k * 0.047, 0.775, 0.05 + r * 0.045, C([0xff3a5a, 0xffd23a, 0x3ad06a, 0x3a8aff, 0xd03aff][(k + r) % 5], 0.9));
          ball(g, 0.32, 0.77, 0.07, 0.035, black, 0.5);
          // RGB tower beside the desk
          box(g, hw - 0.3, 0.75, -hd + 0.05, hw - 0.05, 1.25, -hd + 0.45, black);
          box(g, hw - 0.301, 0.8, -hd + 0.1, hw - 0.299, 1.2, -hd + 0.4, C(0xd03aff, 1.5));
          for (let i = 0; i < 2; i++) { const fan = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 18), C(i ? 0x3affd0 : 0xff3a8a, 1.6)); fan.position.set(hw - 0.175, 0.92 + i * 0.17, -hd + 0.451); g.add(fan); }
          // gaming chair
          box(g, -0.22, 0.42, hd + 0.1, 0.22, 0.48, hd + 0.5, C(0xd83a2a, 0.35));
          box(g, -0.22, 0.48, hd + 0.46, 0.22, 1.05, hd + 0.52, C(0xd83a2a, 0.35));
          box(g, -0.1, 0.7, hd + 0.455, 0.1, 0.95, hd + 0.46, black);
          cyl(g, 0, hd + 0.3, 0.03, 0.08, 0.42, black);
          for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; ball(g, Math.cos(a) * 0.2, 0.04, hd + 0.3 + Math.sin(a) * 0.2, 0.035, black); }
          break;
        }
        case 'espresso': {
          // A shiny espresso machine on a little counter: chrome body, a red top, gauge, group head, portafilter, a cup
          const chrome = C(0xd8dde6, 0.25, { metalness: 0.9, roughness: 0.18 }), black = C(0x1a1a20, 0.15), red = C(0xd83a2a, 0.4, { roughness: 0.3 });
          box(g, -hw, 0, -hd, hw, 0.6, hd, C(0x7a5130, 0.25));
          box(g, -hw - 0.02, 0.6, -hd - 0.02, hw + 0.02, 0.63, hd + 0.02, C(0xf4efe2, 0.35));
          const body = box(g, -0.28, 0.63, -0.2, 0.28, 1.08, 0.12, chrome);
          body.castShadow = true;
          box(g, -0.29, 1.08, -0.21, 0.29, 1.13, 0.13, red);
          box(g, -0.27, 0.63, 0.12, 0.27, 0.66, 0.24, black); // drip tray
          for (let i = 0; i < 6; i++) box(g, -0.24 + i * 0.09, 0.661, 0.13, -0.2 + i * 0.09, 0.663, 0.23, chrome);
          // pressure gauge
          const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 20), C(0xffffff, 0.6));
          gauge.rotation.x = Math.PI / 2; gauge.position.set(-0.14, 0.98, 0.125); g.add(gauge);
          const needle = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.035, 0.003), red);
          needle.position.set(-0.13, 0.99, 0.137); needle.rotation.z = -0.6; g.add(needle);
          // group head + portafilter with a black handle
          cyl(g, 0.05, 0.07, 0.05, 0.84, 0.92, chrome);
          cyl(g, 0.05, 0.07, 0.045, 0.8, 0.84, chrome);
          const handle = box(g, 0.05 - 0.018, 0.8, 0.07, 0.05 + 0.018, 0.83, 0.24, black);
          handle.rotation.y = 0.25;
          // buttons
          for (let i = 0; i < 3; i++) ball(g, 0.12 + i * 0.05, 0.98, 0.125, 0.015, C([0x3ad06a, 0xffd23a, 0xd83a2a][i], 0.9));
          // steam wand
          cyl(g, 0.24, 0.05, 0.008, 0.72, 0.95, chrome);
          // a little cup with a saucer and steam
          cyl(g, 0.05, 0.12, 0.05, 0.667, 0.672, C(0xffffff, 0.5));
          cyl(g, 0.05, 0.12, 0.028, 0.672, 0.72, C(0xffffff, 0.5), 0.034);
          cyl(g, 0.05, 0.12, 0.03, 0.718, 0.72, C(0x4a2a14, 0.3));
          for (let i = 0; i < 3; i++) { const st = ball(g, 0.05 + Math.sin(i * 2) * 0.01, 0.76 + i * 0.05, 0.12, 0.018 + i * 0.006, C(0xffffff, 0.8, { transparent: true, opacity: 0.35 - i * 0.08, depthWrite: false })); st.castShadow = false; }
          break;
        }
        case 'closet': {
          // A tall wooden wardrobe with two doors, golden knobs, and a hanger sign on top
          const wood = C(0x8a5a32, 0.25), dark = C(0x6a4424, 0.2), gold = C(0xffc83a, 0.6, { metalness: 0.8, roughness: 0.3 });
          box(g, -hw, 0.08, -hd, hw, f.h, hd, wood);
          box(g, -hw - 0.04, f.h, -hd - 0.04, hw + 0.04, f.h + 0.08, hd + 0.04, dark);
          box(g, -hw + 0.02, 0, -hd + 0.02, hw - 0.02, 0.08, hd - 0.02, dark);
          for (const sx of [-1, 1]) {
            const x0 = sx < 0 ? -hw + 0.06 : 0.02, x1 = sx < 0 ? -0.02 : hw - 0.06;
            box(g, x0, 0.16, hd, x1, f.h - 0.08, hd + 0.02, C(0x9a6a40, 0.3));
            box(g, x0 + 0.07, 1.1, hd + 0.02, x1 - 0.07, f.h - 0.2, hd + 0.03, C(0xa87a4a, 0.3));
            box(g, x0 + 0.07, 0.3, hd + 0.02, x1 - 0.07, 0.98, hd + 0.03, C(0xa87a4a, 0.3));
            ball(g, sx * 0.08, 1.02, hd + 0.05, 0.03, gold);
          }
          // a little hanger on top, and a hat box
          const hanger = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.008, 6, 16, Math.PI), gold);
          hanger.position.set(-0.25, f.h + 0.16, 0);
          g.add(hanger);
          box(g, -0.42, f.h + 0.08, -0.01, -0.08, f.h + 0.1, 0.01, gold);
          cyl(g, 0.3, 0, 0.18, f.h + 0.08, f.h + 0.3, C(0xff8ac2, 0.4));
          cyl(g, 0.3, 0, 0.19, f.h + 0.28, f.h + 0.32, C(0xffffff, 0.5));
          break;
        }
        case 'fishtank': {
          // A proper aquarium on a wooden stand: glass with black edges, a lit lid, gravel, plants that sway,
          // a little castle, a rock, bubbles rising from a stone, and fish swimming laps (animated in update())
          const black = C(0x15151a, 0.15), standH = 0.5, top = f.h, inW = hw - 0.03, inD = hd - 0.03;
          box(g, -hw, 0, -hd, hw, standH, hd, C(0x6a4424, 0.25));
          box(g, -hw + 0.05, 0.08, hd, -0.02, standH - 0.06, hd + 0.01, C(0x7a5434, 0.3));
          box(g, 0.02, 0.08, hd, hw - 0.05, standH - 0.06, hd + 0.01, C(0x7a5434, 0.3));
          const glass = new THREE.MeshPhysicalMaterial({ color: 0xcfefff, roughness: 0.02, transmission: 0.2, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false });
          const tank = box(g, -inW, standH, -inD, inW, top - 0.04, inD, glass);
          tank.castShadow = false;
          const water = box(g, -inW + 0.01, standH + 0.01, -inD + 0.01, inW - 0.01, top - 0.1, inD - 0.01, new THREE.MeshPhysicalMaterial({ color: 0x3ab0ff, roughness: 0.1, transparent: true, opacity: 0.28, depthWrite: false, emissive: 0x0a4a8a, emissiveIntensity: 0.25 }));
          water.castShadow = false;
          water.renderOrder = 1;
          // black edges and the lid with a light strip
          for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(g, x * inW - 0.015, standH, z * inD - 0.015, x * inW + 0.015, top - 0.04, z * inD + 0.015, black);
          box(g, -hw, standH, -hd, hw, standH + 0.03, hd, black);
          box(g, -hw, top - 0.04, -hd, hw, top, hd, black);
          box(g, -inW + 0.05, top - 0.045, -0.03, inW - 0.05, top - 0.04, 0.03, C(0xeaf6ff, 1.6));
          // gravel: a bed with colourful pebbles
          box(g, -inW + 0.01, standH + 0.03, -inD + 0.01, inW - 0.01, standH + 0.07, inD - 0.01, C(0xc8a878, 0.3));
          const pebble = [0xff7a8a, 0x7ad0ff, 0xffe07a, 0xa8ff9a, 0xffffff];
          for (let n = 0; n < 34; n++) ball(g, -inW + 0.03 + ((n * 37) % 100) / 100 * (inW * 2 - 0.06), standH + 0.075, -inD + 0.03 + ((n * 61) % 100) / 100 * (inD * 2 - 0.06), 0.012, C(pebble[n % 5], 0.4), 0.6);
          const anim: { o: THREE.Object3D; k: string; a: number; b: number; c: number }[] = [];
          // plants (each blade sways)
          for (let n = 0; n < 7; n++) {
            const blade = new THREE.Group();
            const px = -inW + 0.08 + (n / 6) * (inW * 2 - 0.16), pz = -inD + 0.05 + (n % 3) * 0.04;
            blade.position.set(px, standH + 0.07, pz);
            const hgt = 0.22 + (n % 3) * 0.08;
            const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.025, hgt, 0.008), C(n % 2 ? 0x3ab04a : 0x5ad06a, 0.45));
            leaf.position.y = hgt / 2;
            blade.add(leaf);
            g.add(blade);
            anim.push({ o: blade, k: 'sway', a: n * 1.3, b: 0, c: 0 });
          }
          // a little castle and a rock
          cyl(g, 0.18, 0.05, 0.05, standH + 0.07, standH + 0.22, C(0xd8c8a8, 0.35));
          cyl(g, 0.18, 0.05, 0.055, standH + 0.22, standH + 0.3, C(0xd85a5a, 0.4), 0.001);
          box(g, 0.16, standH + 0.07, 0.096, 0.2, standH + 0.12, 0.1, C(0x2a2a2a, 0.1));
          ball(g, -0.22, standH + 0.09, 0.06, 0.06, C(0x8a8a90, 0.25), 0.6);
          // fish: a body, a tail and an eye; each swims its own loop
          const fishCols = [0xff8a2a, 0xffd23a, 0x3a8aff, 0xff5aa0];
          for (let n = 0; n < 4; n++) {
            const fish = new THREE.Group();
            const bodyM = C(fishCols[n], 0.6);
            const bodyMesh = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), bodyM);
            bodyMesh.scale.set(1.6, 1, 0.6);
            fish.add(bodyMesh);
            const tail = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.04, 4), bodyM);
            tail.rotation.z = Math.PI / 2;
            tail.position.x = -0.06;
            tail.scale.z = 0.3;
            fish.add(tail);
            for (const sz of [-1, 1]) { const eye = new THREE.Mesh(new THREE.SphereGeometry(0.006, 6, 4), C(0x111111, 0.1)); eye.position.set(0.03, 0.006, sz * 0.016); fish.add(eye); }
            g.add(fish);
            anim.push({ o: fish, k: 'fish', a: n * 1.7, b: standH + 0.15 + n * 0.08, c: 0.6 + n * 0.15 });
          }
          // bubbles rising from an air stone
          ball(g, -inW + 0.1, standH + 0.08, inD - 0.08, 0.02, C(0x4a4a50, 0.2), 0.6);
          for (let n = 0; n < 6; n++) {
            const bub = new THREE.Mesh(new THREE.SphereGeometry(0.01 + (n % 3) * 0.003, 8, 6), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, roughness: 0, depthWrite: false }));
            bub.position.set(-inW + 0.1, standH + 0.1, inD - 0.08);
            g.add(bub);
            anim.push({ o: bub, k: 'bubble', a: n / 6, b: standH + 0.1, c: top - 0.12 });
          }
          g.userData.anim = anim;
          g.userData.tank = { inW: inW - 0.08, inD: inD - 0.06 };
          break;
        }
        case 'piano':
          box(g, -hw, 0, -hd, hw, 0.7, hd, C(0x15151a, 0.15)); box(g, -hw + 0.05, 0.7, -hd + 0.15, hw - 0.05, 0.73, hd - 0.3, C(0xffffff, 0.5));
          for (let n = 0; n < 12; n++) if (n % 7 !== 2 && n % 7 !== 6) box(g, -hw + 0.15 + n * 0.13, 0.73, -hd + 0.15, -hw + 0.22 + n * 0.13, 0.76, -hd + 0.35, C(0x15151a, 0.1));
          box(g, -hw, 0.7, hd - 0.12, hw, f.h, hd, C(0x15151a, 0.15));
          break;
        case 'arcade': box(g, -hw, 0, -hd, hw, f.h, hd, C(0x7a3ad0, 0.35)); box(g, -hw + 0.08, 0.85, -hd - 0.001, hw - 0.08, 1.35, -hd, C(0x3affd0, 1.8)); box(g, -hw + 0.05, 0.65, -hd - 0.2, hw - 0.05, 0.72, -hd, C(0x22222a)); break;
        case 'trophy': box(g, -hw, 0, -hd, hw, 0.5, hd, C(0xf4efe2)); cyl(g, 0, 0, 0.1, 0.5, 0.75, C(0xffc83a, 0.9), 0.06); cyl(g, 0, 0, 0.16, 0.75, 0.85, C(0xffc83a, 0.9), 0.12); break;
        case 'beanbag': ball(g, 0, 0.22, 0, 0.4, C(0x3ab0ff, 0.35), 0.55); break;
        case 'balloons': for (let n = 0; n < 5; n++) { ball(g, Math.cos(n * 1.3) * 0.18, 1.5 + (n % 3) * 0.2, Math.sin(n * 1.3) * 0.18, 0.17, C([0xff3a5a, 0x3a8aff, 0xffd23a, 0x3ad06a, 0xd03aff][n], 0.5), 1.2); cyl(g, Math.cos(n * 1.3) * 0.05, Math.sin(n * 1.3) * 0.05, 0.005, 0, 1.4, C(0xffffff)); } break;
      }
      break;
    }
  }
  return { group: g, local };
}

/** Rotate a local box by quarter turns and move it to world space. */
/** Just the model of a piece of yard furniture (no collider), for putting it somewhere else in the world. */
export function furnitureModel(id: string): THREE.Group {
  return buildPiece({ t: 'furn', x: 0, y: 0, z: 0, r: 0, w: 1, h: 1, d: 1, s: id }).group;
}

function worldBox(b: [number, number, number, number, number, number], r: number, at: THREE.Vector3): Collider {
  let [x0, y0, z0, x1, y1, z1] = b;
  for (let i = 0; i < ((r % 4) + 4) % 4; i++) [x0, z0, x1, z1] = [z0, -x1, z1, -x0]; // +90° about y
  return { kind: 'box', minX: at.x + Math.min(x0, x1), maxX: at.x + Math.max(x0, x1), minY: at.y + y0, maxY: at.y + y1, minZ: at.z + Math.min(z0, z1), maxZ: at.z + Math.max(z0, z1), surface: 'wood' };
}

// ---------------------------------------------------------------------------
// The yard
// ---------------------------------------------------------------------------

interface Item { p: YardPiece; group: THREE.Group; cols: Collider[] }
export interface Aim { point: THREE.Vector3; base: number; item: number }

export class BuildYard {
  readonly root = new THREE.Group();
  private items: Item[] = [];
  private ghost: THREE.Group | null = null;
  private ghostKey = '';
  private readonly ghostOk = new THREE.MeshBasicMaterial({ color: 0x4aff7a, transparent: true, opacity: 0.45, depthWrite: false });
  private readonly ghostBad = new THREE.MeshBasicMaterial({ color: 0xff4a4a, transparent: true, opacity: 0.45, depthWrite: false });
  private readonly marker = new THREE.Box3Helper(new THREE.Box3(), 0xff4a4a);
  private readonly markers: THREE.Box3Helper[] = [];
  private t = 0;
  private selArea: THREE.Mesh | null = null;

  constructor(scene: THREE.Scene, private readonly cols: Collider[], private readonly blockers: THREE.Object3D[], private readonly list: YardPiece[]) {
    scene.add(this.root);
    this.marker.visible = false;
    this.root.add(this.marker);
    for (const p of list) this.spawn(p);
  }

  get count(): number {
    return this.items.length;
  }

  private spawn(p: YardPiece): void {
    const at = TREELANDS.clone().add(new THREE.Vector3(p.x, p.y, p.z));
    const { group, local } = buildPiece(p);
    group.position.copy(at);
    group.rotation.y = (p.r * Math.PI) / 2;
    this.root.add(group);
    const cols = local.map((b) => worldBox(b, p.r, at));
    // A 👻 fake wall looks solid but you (and the camera) go straight through it.
    // Its boxes are still kept on the item so you can aim at it to copy or delete it.
    const fake = p.t === 'wall' && p.o === 'fake';
    if (!fake) this.cols.push(...cols);
    // Things the camera can't see through: walls, roofs, and floors/stairs up off the ground
    if (fake) { /* (see-through for the camera too, so walking through it doesn't jolt the view) */ }
    else if (p.t === 'wall' || p.t === 'roof' || ((p.t === 'floor' || p.t === 'stairs') && (p.y > 0.05 || p.h > 0))) group.traverse((o) => { if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material !== glassMat) this.blockers.push(o); });
    this.items.push({ p, group, cols });
  }

  add(p: YardPiece): void {
    this.list.push(p);
    this.spawn(p);
  }

  remove(i: number): YardPiece | null {
    const it = this.items[i];
    if (!it) return null;
    this.items.splice(i, 1);
    const li = this.list.indexOf(it.p);
    if (li >= 0) this.list.splice(li, 1);
    for (const c of it.cols) { const k = this.cols.indexOf(c); if (k >= 0) this.cols.splice(k, 1); }
    it.group.traverse((o) => { const k = this.blockers.indexOf(o); if (k >= 0) this.blockers.splice(k, 1); const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
    it.group.removeFromParent();
    return it.p;
  }

  /** Is the player in (or right next to) the yard? */
  near(pos: THREE.Vector3, margin = 4): boolean {
    const x = pos.x - TREELANDS.x, z = pos.z - TREELANDS.z;
    return x > YARD.x0 - margin && x < YARD.x1 + margin && z > YARD.z0 - margin && z < YARD.z1 + margin;
  }

  /** What the crosshair points at: a piece, or the yard floor. */
  aim(origin: THREE.Vector3, dir: THREE.Vector3, maxT = 16): Aim | null {
    let best: Aim | null = null, bt = maxT;
    const inv = new THREE.Vector3(1 / dir.x, 1 / dir.y, 1 / dir.z);
    this.items.forEach((it, idx) => {
      for (const c of it.cols) {
        if (c.kind !== 'box') continue;
        let t0 = -Infinity, t1 = Infinity, axis = -1, sign = 0;
        const mins = [c.minX, c.minY, c.minZ], maxs = [c.maxX, c.maxY, c.maxZ], o = [origin.x, origin.y, origin.z], iv = [inv.x, inv.y, inv.z];
        let miss = false;
        for (let a = 0; a < 3; a++) {
          let ta = (mins[a] - o[a]) * iv[a], tb = (maxs[a] - o[a]) * iv[a], s = -1;
          if (ta > tb) { [ta, tb] = [tb, ta]; s = 1; }
          if (ta > t0) { t0 = ta; axis = a; sign = s; }
          t1 = Math.min(t1, tb);
          if (t0 > t1) { miss = true; break; }
        }
        if (miss || t0 < 0 || t0 >= bt) continue;
        bt = t0;
        const point = origin.clone().addScaledVector(dir, t0);
        // Top face: build on top of it. Side: build next to it, at its base.
        const top = axis === 1 && sign > 0;
        best = { point: top ? point : point.add(new THREE.Vector3(axis === 0 ? sign * 0.06 : 0, 0, axis === 2 ? sign * 0.06 : 0)), base: top ? c.maxY : c.minY, item: idx };
      }
    });
    // The yard floor
    const y = TREELANDS.y;
    if (dir.y < -1e-3) {
      const t = (y - origin.y) / dir.y;
      if (t > 0 && t < bt) {
        const pt = origin.clone().addScaledVector(dir, t);
        const lx = pt.x - TREELANDS.x, lz = pt.z - TREELANDS.z;
        if (lx > YARD.x0 && lx < YARD.x1 && lz > YARD.z0 && lz < YARD.z1) best = { point: pt, base: y, item: -1 };
      }
    }
    return best;
  }

  /** Snap a piece to the grid at the aim point. Returns null if it doesn't fit in the yard. */
  place(cfg: YardPiece, a: Aim): YardPiece | null {
    const [fw, fd] = footprint(cfg);
    const lx = a.point.x - TREELANDS.x, lz = a.point.z - TREELANDS.z;
    const snap = (v: number) => Math.round(v * 2) / 2;
    // Walls sit centred on grid lines; everything else lines its corner up with the grid
    let x: number, z: number;
    if (cfg.t === 'wall' && cfg.r % 2 === 0) { x = snap(lx - fw / 2) + fw / 2; z = snap(lz); }
    else if (cfg.t === 'wall') { x = snap(lx); z = snap(lz - fd / 2) + fd / 2; }
    else { x = snap(lx - fw / 2) + fw / 2; z = snap(lz - fd / 2) + fd / 2; }
    const y = Math.round((a.base - TREELANDS.y) * 100) / 100;
    const p: YardPiece = { ...cfg, x, y, z };
    return this.fits(p) ? p : null;
  }

  /** Does this piece sit inside the yard? */
  fits(p: YardPiece): boolean {
    const [fw, fd] = footprint(p);
    return !(p.x - fw / 2 < YARD.x0 - 0.01 || p.x + fw / 2 > YARD.x1 + 0.01 || p.z - fd / 2 < YARD.z0 - 0.01 || p.z + fd / 2 > YARD.z1 + 0.01 || p.y > 12);
  }

  /**
   * Drag-to-size: start from the piece at its normal size (`seed`) and grow or shrink it by how far
   * you've looked since you pressed (`dx`, `dz` in metres). The corner where it started stays put.
   * Walls get longer/shorter along their own direction and take height `h`; floors and roofs change
   * both ways. Sides snap to the half-metre grid, 0.5 to 6 long (walls up to 3 tall).
   */
  stretch(seed: YardPiece, dx: number, dz: number, h: number): YardPiece | null {
    const snap = (v: number) => Math.round(v * 2) / 2;
    const len = (v: number) => Math.min(MAX_LEN, Math.max(0.5, snap(v)));
    const [fw, fd] = footprint(seed);
    const x0 = seed.x - fw / 2, z0 = seed.z - fd / 2;
    let p: YardPiece;
    if (seed.t === 'wall') {
      const alongX = seed.r % 2 === 0;
      const w = len(seed.w + (alongX ? dx : dz));
      p = { ...seed, w, h: Math.min(MAX_TALL, Math.max(0.5, snap(h))), x: alongX ? x0 + w / 2 : seed.x, z: alongX ? seed.z : z0 + w / 2 };
    } else {
      const nw = len(fw + dx), nd = len(fd + dz), odd = seed.r % 2 === 1;
      p = { ...seed, w: odd ? nd : nw, d: odd ? nw : nd, x: x0 + nw / 2, z: z0 + nd / 2 };
    }
    return this.fits(p) ? p : null;
  }

  /** The see-through preview (null hides it). */
  showGhost(p: YardPiece | null, ok: boolean): void {
    if (!p) { if (this.ghost) this.ghost.visible = false; return; }
    const key = JSON.stringify({ ...p, x: 0, y: 0, z: 0 });
    if (key !== this.ghostKey || !this.ghost) {
      if (this.ghost) { this.ghost.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); }); this.ghost.removeFromParent(); }
      this.ghost = buildPiece(p).group;
      this.ghostKey = key;
      this.root.add(this.ghost);
    }
    const mat = ok ? this.ghostOk : this.ghostBad;
    this.ghost.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.material = mat; m.castShadow = false; } });
    this.ghost.visible = true;
    this.ghost.position.copy(TREELANDS).add(new THREE.Vector3(p.x, p.y, p.z));
    this.ghost.rotation.y = (p.r * Math.PI) / 2;
  }

  /** Outline the piece you'd remove (-1 hides it). */
  mark(i: number): void {
    const it = this.items[i];
    this.marker.visible = !!it;
    if (it) this.marker.box.setFromObject(it.group).expandByScalar(0.03);
  }

  /** Red outlines on several pieces at once, plus the red selection square on the ground (null hides it). */
  markMany(idx: number[], area: { x0: number; z0: number; x1: number; z1: number; y: number } | null): void {
    this.marker.visible = false;
    while (this.markers.length < idx.length) { const m = new THREE.Box3Helper(new THREE.Box3(), 0xff4a4a); this.root.add(m); this.markers.push(m); }
    this.markers.forEach((m, k) => {
      const it = this.items[idx[k]];
      m.visible = !!it;
      if (it) m.box.setFromObject(it.group).expandByScalar(0.03);
    });
    if (!this.selArea) {
      this.selArea = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff4a4a, transparent: true, opacity: 0.25, depthWrite: false }));
      this.selArea.renderOrder = 2;
      this.root.add(this.selArea);
    }
    this.selArea.visible = !!area;
    if (area) {
      this.selArea.position.set(TREELANDS.x + (area.x0 + area.x1) / 2, area.y + 0.03, TREELANDS.z + (area.z0 + area.z1) / 2);
      this.selArea.scale.set(Math.max(0.1, area.x1 - area.x0), 1, Math.max(0.1, area.z1 - area.z0));
    }
  }

  /** Every piece standing in this rectangle (yard coords), at any height. */
  inRect(x0: number, z0: number, x1: number, z1: number): number[] {
    const out: number[] = [];
    this.items.forEach((it, i) => { if (it.p.x >= x0 && it.p.x <= x1 && it.p.z >= z0 && it.p.z <= z1) out.push(i); });
    return out;
  }

  /** How high the top of a piece is (yard coords, metres above the deck). */
  topOf(i: number): number {
    const it = this.items[i];
    if (!it) return 0;
    return it.cols.reduce((m, c) => Math.max(m, c.maxY), -Infinity) - TREELANDS.y;
  }

  /** Doors swing open when you're close and shut again when you've gone (the doorway itself is always open). */
  update(dt: number, player: THREE.Vector3): void {
    this.t += dt;
    const t = this.t;
    for (const it of this.items) {
      // Fish tanks: fish swim, plants sway, bubbles rise
      const anim = it.group.userData.anim as { o: THREE.Object3D; k: string; a: number; b: number; c: number }[] | undefined;
      if (anim) {
        const box = it.group.userData.tank as { inW: number; inD: number };
        for (const q of anim) {
          if (q.k === 'sway') q.o.rotation.z = Math.sin(t * 1.4 + q.a) * 0.18;
          else if (q.k === 'fish') {
            const s = t * q.c * 0.6 + q.a;
            q.o.position.set(Math.sin(s) * box.inW, q.b + Math.sin(s * 2.3) * 0.03, Math.sin(s * 2) * box.inD * 0.6);
            const vx = Math.cos(s) * box.inW, vz = Math.cos(s * 2) * 2 * box.inD * 0.6;
            q.o.rotation.y = Math.atan2(-vz, vx);
            const tail = q.o.children[1];
            if (tail) tail.rotation.y = Math.sin(t * 12 + q.a) * 0.5;
          } else if (q.k === 'bubble') {
            const f = (t * 0.35 + q.a) % 1;
            q.o.position.y = q.b + f * (q.c - q.b);
            q.o.position.x = (it.group.userData.tank as { inW: number }).inW * -1 + 0.02 + Math.sin(t * 5 + q.a * 9) * 0.01;
          }
        }
      }
      const hinge = it.group.userData.door as THREE.Group | undefined;
      if (!hinge) continue;
      const near = player.distanceTo(it.group.position) < 1.6 && Math.abs(player.y - it.group.position.y - 0.5) < 1.5;
      const want = near ? -1.7 : 0;
      hinge.rotation.y += (want - hinge.rotation.y) * Math.min(1, dt * 6);
    }
  }

  /** A piece of furniture of this kind within reach of you? */
  furnNear(pos: THREE.Vector3, id: string, reach = 1.2): boolean {
    return this.items.some((it) => it.p.t === 'furn' && it.p.s === id && Math.abs(pos.y - it.group.position.y) < 1.2 &&
      Math.hypot(pos.x - it.group.position.x, pos.z - it.group.position.z) < (YARD_FURN[id]?.w ?? 1) / 2 + reach);
  }

  indexOf(p: YardPiece): number {
    return this.items.findIndex((it) => it.p === p);
  }

  /**
   * A wall with a doorway or window put INTO an existing wall: cut that wall around it instead of
   * leaving it solid. The old wall is split into the bits to the left and right, plus a strip above
   * (and below) the new piece. Returns what was taken away and what was put back.
   */
  cutFor(np: YardPiece): { removed: YardPiece[]; added: YardPiece[] } {
    const removed: YardPiece[] = [], added: YardPiece[] = [];
    if (np.t !== 'wall') return { removed, added };
    const alongX = np.r % 2 === 0;
    const b0 = (alongX ? np.x : np.z) - np.w / 2, b1 = b0 + np.w;
    const nTop = np.y + np.h;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const q = this.items[i].p;
      if (q === np || q.t !== 'wall' || q.r % 2 !== np.r % 2) continue;
      if (Math.abs(alongX ? q.z - np.z : q.x - np.x) > 0.1) continue;
      const a0 = (alongX ? q.x : q.z) - q.w / 2, a1 = a0 + q.w, qTop = q.y + q.h;
      if (!(b0 < a1 - 0.01 && b1 > a0 + 0.01 && np.y < qTop - 0.01 && nTop > q.y + 0.01)) continue;
      this.remove(i);
      removed.push(q);
      const seg = (c0: number, c1: number, y: number, h: number) => {
        if (c1 - c0 < 0.4 || h < 0.1) return;
        const m = (c0 + c1) / 2;
        added.push({ ...q, o: 'none', w: Math.round((c1 - c0) * 100) / 100, h: Math.round(h * 100) / 100, y: Math.round(y * 100) / 100, x: alongX ? m : q.x, z: alongX ? q.z : m });
      };
      seg(a0, b0, q.y, q.h);
      seg(b1, a1, q.y, q.h);
      const o0 = Math.max(a0, b0), o1 = Math.min(a1, b1);
      seg(o0, o1, nTop, qTop - nTop);
      seg(o0, o1, q.y, np.y - q.y);
    }
    for (const p of added) this.add(p);
    return { removed, added };
  }

  piece(i: number): YardPiece | null {
    return this.items[i]?.p ?? null;
  }
}
