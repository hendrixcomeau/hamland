import * as THREE from 'three';
import { plankTexture } from '../combat/WeaponPickups';
import type { Collider } from '../game/Physics';
import { mulberry32 } from '../util/noise';
import { Kit } from './Kit';
import { Obby } from './Obby';
import type { YardPiece } from './BuildYard';

/**
 * The Treelands: a treehouse high in a giant tree, reached through the little doghouse
 * at home. The treehouse is stories of rooms off a hallway, with switchback stairs.
 * You start with a kitchen, a bathroom, a bedroom and a gaming room, and spend seeds
 * on wallpaper, floors, furniture, more rooms, and new games for the gaming-room computer.
 *
 * Coordinates: the building's corner sits at TREELANDS (local x 0..12, z 0..8), on a
 * big wooden deck. Each story is SH tall; rooms are 6 × 5 with the hallway in front.
 */
export const TREELANDS = new THREE.Vector3(-12000, 200, 0);
/** Everything west of here is the Treelands (heaven is at x ≈ -7000). */
export const inTreelands = (x: number): boolean => x < -10000;

const SH = 2.8; // story height (floor to floor)
const CEIL = 2.62; // wall height (underside of the next slab)
const W = 12, D = 8, ROOM_D = 5, STAIR_Z = 6.4;
const STEPS = 19, STEP_W = 0.2;
export const MAX_ROOMS = 12;
/** The Build Yard behind the treehouse (local to TREELANDS): build anything, piece by piece. */
export const YARD = { x0: -26, z0: -38, x1: 38, z1: -14 } as const;
/** The Builder's Bench, at the front edge of the yard. */
export const YARD_BENCH = new THREE.Vector3(6, 0, -12.6);

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------

export type RoomType = 'bedroom' | 'kitchen' | 'gaming' | 'bathroom' | 'library' | 'art' | 'music' | 'garden' | 'disco' | 'lounge'
  // Shops: their own buildings on the plots around the treehouse
  | 'sushi' | 'tacos' | 'icecream' | 'pizza' | 'arcadehall' | 'pool' | 'cinema';

export const ROOM_TYPES: Record<RoomType, { name: string; icon: string; wall: string; floor: string; desc: string; shop?: number; job?: boolean; color?: number }> = {
  bedroom: { name: 'Bedroom', icon: '🛏️', wall: 'cream', floor: 'planks', desc: 'A cosy bed, a nightstand and a wardrobe.' },
  kitchen: { name: 'Kitchen', icon: '🍳', wall: 'mint', floor: 'checks', desc: 'Counter, stove, table and a fridge full of snacks (heals you).' },
  gaming: { name: 'Gaming Room', icon: '🎮', wall: 'night', floor: 'carpet', desc: 'A computer with games you can play for seeds.' },
  bathroom: { name: 'Bathroom', icon: '🛁', wall: 'sky', floor: 'tiles', desc: 'Bubble bath, toilet, sink and mirror.' },
  library: { name: 'Library', icon: '📚', wall: 'wood', floor: 'planks', desc: 'Walls of books and a big comfy armchair.' },
  art: { name: 'Art Studio', icon: '🎨', wall: 'cream', floor: 'planks', desc: 'Easels, paint pots and splats everywhere.' },
  music: { name: 'Music Room', icon: '🎹', wall: 'candy', floor: 'carpet', desc: 'A little piano and a drum kit.' },
  garden: { name: 'Garden Room', icon: '🌷', wall: 'sky', floor: 'grass', desc: 'Grass underfoot, flower pots and a tiny pond.' },
  disco: { name: 'Disco Room', icon: '🪩', wall: 'night', floor: 'disco', desc: 'A light-up dance floor and a spinning disco ball.' },
  lounge: { name: 'Lounge', icon: '🛋️', wall: 'lilac', floor: 'carpet', desc: 'A big comfy couch, a coffee table and a TV.' },
  sushi: { name: 'Sushi Bar', icon: '🍣', wall: 'ocean', floor: 'darkwood', desc: 'A conveyor belt of sushi. Work the counter: roll orders for seeds!', shop: 900, job: true, color: 0xd8483a },
  tacos: { name: 'Taco Shack', icon: '🌮', wall: 'sunflower', floor: 'checks', desc: 'A sizzling grill. Work the counter: make tacos for seeds!', shop: 900, job: true, color: 0xf0a020 },
  icecream: { name: 'Ice Cream Parlor', icon: '🍦', wall: 'candy', floor: 'candyfloor', desc: 'Tubs of every flavour. Scoop cones for customers to earn seeds!', shop: 1100, job: true, color: 0xff8ac0 },
  pizza: { name: 'Pizza Place', icon: '🍕', wall: 'checker', floor: 'darkwood', desc: 'A brick oven. Top pizzas to order and earn seeds!', shop: 1300, job: true, color: 0x3a9a4a },
  arcadehall: { name: 'Arcade Hall', icon: '🕹️', wall: 'galaxy', floor: 'stars', desc: 'Rows of flashing cabinets that play all your arcade games.', shop: 1500, color: 0x7a3ad0 },
  pool: { name: 'Pool House', icon: '🏊', wall: 'ocean', floor: 'tiles', desc: 'An indoor pool with a bouncy diving board and floaties.', shop: 1800, color: 0x3a8adf },
  cinema: { name: 'Movie Theater', icon: '🎬', wall: 'night', floor: 'rug', desc: 'A glowing big screen, comfy seats and a popcorn stand.', shop: 2000, color: 0x2a2a3a },
};
/** Shops you can build on the plots around the treehouse. */
export const SHOPS: RoomType[] = ['sushi', 'tacos', 'icecream', 'pizza', 'arcadehall', 'pool', 'cinema', 'lounge'];
/** Shop plots (corner, local to TREELANDS): three each side of the treehouse, doors facing the plaza. */
export const PLOTS: [number, number][] = [[-7, 0], [-14, 0], [-21, 0], [13, 0], [20, 0], [27, 0]];
export function shopPrice(t: RoomType): number {
  return ROOM_TYPES[t].shop ?? 600;
}
/** Rooms you can add (the four starters too, if you want another). */
export const BUILDABLE: RoomType[] = ['bedroom', 'kitchen', 'gaming', 'bathroom', 'library', 'art', 'music', 'garden', 'disco', 'lounge'];

type Pattern = 'plain' | 'stripes' | 'dots' | 'stars' | 'planks' | 'checks' | 'flowers' | 'hearts' | 'waves';
export const WALLS: Record<string, { name: string; price: number; a: string; b: string; pattern: Pattern }> = {
  cream: { name: 'Plain Cream', price: 0, a: '#f3e6c8', b: '#e9d8b4', pattern: 'plain' },
  mint: { name: 'Mint Stripes', price: 0, a: '#cfeedd', b: '#b4e0c8', pattern: 'stripes' },
  sky: { name: 'Sky Blue', price: 0, a: '#cfe6f7', b: '#ffffff', pattern: 'dots' },
  night: { name: 'Starry Night', price: 0, a: '#22264a', b: '#f6e27a', pattern: 'stars' },
  wood: { name: 'Wood Panels', price: 0, a: '#a0703f', b: '#8a5d33', pattern: 'planks' },
  candy: { name: 'Candy Pink', price: 0, a: '#f8cfe0', b: '#ffffff', pattern: 'stripes' },
  sunflower: { name: 'Sunflowers', price: 40, a: '#fff1b8', b: '#e0a020', pattern: 'flowers' },
  hearts: { name: 'Love Hearts', price: 40, a: '#ffe0e8', b: '#e0507a', pattern: 'hearts' },
  ocean: { name: 'Ocean Waves', price: 45, a: '#9fd8e8', b: '#3c8fbf', pattern: 'waves' },
  lilac: { name: 'Lilac Dots', price: 30, a: '#e2d4f4', b: '#9b7fd0', pattern: 'dots' },
  lime: { name: 'Zesty Lime', price: 30, a: '#d8f27a', b: '#b0d040', pattern: 'stripes' },
  galaxy: { name: 'Galaxy', price: 70, a: '#120a2a', b: '#c9a0ff', pattern: 'stars' },
  checker: { name: 'Retro Checks', price: 50, a: '#f0f0f0', b: '#e05a3a', pattern: 'checks' },
  gold: { name: 'Golden Palace', price: 120, a: '#d8b14a', b: '#fff0a0', pattern: 'stripes' },
};
export const FLOORS: Record<string, { name: string; price: number; a: string; b: string; pattern: Pattern }> = {
  planks: { name: 'Wood Planks', price: 0, a: '#b58350', b: '#9a6b3e', pattern: 'planks' },
  checks: { name: 'Kitchen Tiles', price: 0, a: '#f4f1ea', b: '#3d3d46', pattern: 'checks' },
  carpet: { name: 'Fluffy Carpet', price: 0, a: '#5b4a9c', b: '#6a59ab', pattern: 'plain' },
  tiles: { name: 'Bath Tiles', price: 0, a: '#e8f4f8', b: '#bcd8e4', pattern: 'checks' },
  grass: { name: 'Soft Grass', price: 0, a: '#6fbf4a', b: '#5aa83a', pattern: 'stripes' },
  disco: { name: 'Disco Floor', price: 0, a: '#ff4fa8', b: '#4fd0ff', pattern: 'checks' },
  rug: { name: 'Red Carpet', price: 40, a: '#b3262e', b: '#c0353d', pattern: 'plain' },
  marble: { name: 'Marble', price: 80, a: '#f2f2ee', b: '#d6d6d0', pattern: 'waves' },
  candyfloor: { name: 'Candy Stripes', price: 45, a: '#ffd0e4', b: '#ffffff', pattern: 'stripes' },
  darkwood: { name: 'Dark Oak', price: 50, a: '#5a3a22', b: '#4a2e1a', pattern: 'planks' },
  stars: { name: 'Star Floor', price: 90, a: '#1a1440', b: '#ffe070', pattern: 'stars' },
};
export const FURNITURE: Record<string, { name: string; icon: string; price: number; desc: string }> = {
  rug: { name: 'Round Rug', icon: '🟠', price: 20, desc: 'A soft round rug in the middle of the room.' },
  plant: { name: 'Potted Plant', icon: '🪴', price: 25, desc: 'A leafy plant for the corner.' },
  lamp: { name: 'Floor Lamp', icon: '💡', price: 30, desc: 'A warm glowing lamp.' },
  poster: { name: 'Sunflower Poster', icon: '🖼️', price: 20, desc: 'A big poster on the wall.' },
  bookshelf: { name: 'Bookshelf', icon: '📚', price: 45, desc: 'Packed with tiny books.' },
  beanbag: { name: 'Bean Bag', icon: '🫘', price: 35, desc: 'Squishy! Hop on it.' },
  fishtank: { name: 'Fish Tank', icon: '🐠', price: 60, desc: 'Glowing water and little fish.' },
  tv: { name: 'Big TV', icon: '📺', price: 70, desc: 'A TV on a stand, by the door.' },
  trophy: { name: 'Golden Trophy', icon: '🏆', price: 50, desc: 'For the champion hamster.' },
  arcade: { name: 'Arcade Cabinet', icon: '🕹️', price: 120, desc: 'A flashing retro cabinet.' },
  discoball: { name: 'Disco Ball', icon: '🪩', price: 80, desc: 'Spins on the ceiling and throws sparkles.' },
  balloons: { name: 'Party Balloons', icon: '🎈', price: 25, desc: 'A bunch of bright balloons.' },
  couch: { name: 'Couch', icon: '🛋️', price: 90, desc: 'A comfy couch. Upgrade its style in ✨ Upgrades.' },
};

/**
 * Upgrades: swap a room's furniture for a fancier version. Buy a style once and use it anywhere.
 * `rooms`: which room types have this piece (the couch: any room you've put one in, and lounges).
 */
export const STYLES: Record<string, { name: string; icon: string; rooms: RoomType[]; options: Record<string, { name: string; price: number }> }> = {
  bed: { name: 'Bed', icon: '🛏️', rooms: ['bedroom'], options: {
    wood: { name: 'Wooden Bed', price: 0 }, bunk: { name: 'Bunk Beds', price: 180 }, canopy: { name: 'Canopy Bed', price: 260 },
    racecar: { name: 'Race-Car Bed', price: 320 }, cloud: { name: 'Cloud Bed', price: 400 } } },
  couch: { name: 'Couch', icon: '🛋️', rooms: ['lounge'], options: {
    comfy: { name: 'Comfy Couch', price: 0 }, leather: { name: 'Leather Sofa', price: 160 }, rainbow: { name: 'Rainbow Couch', price: 220 },
    corner: { name: 'Corner Sofa', price: 280 }, marshmallow: { name: 'Marshmallow Couch', price: 350 } } },
  tub: { name: 'Bathtub', icon: '🛁', rooms: ['bathroom'], options: {
    white: { name: 'White Tub', price: 0 }, gold: { name: 'Golden Tub', price: 300 }, hottub: { name: 'Bubbling Hot Tub', price: 380 } } },
  chair: { name: 'Gaming Chair', icon: '💺', rooms: ['gaming'], options: {
    red: { name: 'Red Chair', price: 0 }, racer: { name: 'Racing Chair', price: 180 }, throne: { name: 'Gamer Throne', price: 350 } } },
  fridge: { name: 'Fridge', icon: '🧊', rooms: ['kitchen'], options: {
    white: { name: 'White Fridge', price: 0 }, retro: { name: 'Retro Pink Fridge', price: 150 }, double: { name: 'Double Steel Fridge', price: 240 } } },
  table: { name: 'Kitchen Table', icon: '🍽️', rooms: ['kitchen'], options: {
    round: { name: 'Round Table', price: 0 }, long: { name: 'Long Dining Table', price: 160 } } },
};
/** Which upgradable pieces a room has. */
export function styleSlots(r: RoomSave): string[] {
  return Object.keys(STYLES).filter((k) => STYLES[k].rooms.includes(r.type) || (k === 'couch' && r.items.includes('couch')));
}
export function styleOf(r: RoomSave, slot: string): string {
  return r.styles?.[slot] ?? Object.keys(STYLES[slot].options)[0];
}

export interface RoomSave { type: RoomType; wall: string; floor: string; items: string[]; styles?: Record<string, string> }
export interface ShopSave extends RoomSave { plot: number }
export interface TreehouseSave { rooms: RoomSave[]; owned: string[]; games: string[]; shops: ShopSave[]; yard: YardPiece[] }
/** A room reference: 0..11 = treehouse rooms, SHOP_REF + plot = a shop. */
export const SHOP_REF = 100;
export function roomByRef(st: TreehouseSave, ref: number): RoomSave | undefined {
  return ref >= SHOP_REF ? st.shops.find((s) => s.plot === ref - SHOP_REF) : st.rooms[ref];
}

export function newRoom(type: RoomType): RoomSave {
  return { type, wall: ROOM_TYPES[type].wall, floor: ROOM_TYPES[type].floor, items: [] };
}
export function defaultTreehouse(): TreehouseSave {
  return { rooms: [newRoom('kitchen'), newRoom('bathroom'), newRoom('bedroom'), newRoom('gaming')], owned: [], games: ['seedcatch'], shops: [], yard: [] };
}
/** Rooms are a big saving-up goal: 400 for the 5th, then 200 more each time. */
export function roomPrice(count: number): number {
  return 400 + (count - 4) * 200;
}
/** Tidy a loaded save: unknown ids dropped, at least the four starter rooms. */
export function cleanTreehouse(v: unknown): TreehouseSave {
  const d = defaultTreehouse();
  if (!v || typeof v !== 'object') return d;
  const o = v as Partial<TreehouseSave>;
  const strs = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : []);
  const room = (r: unknown): RoomSave | null => {
    if (!r || typeof r !== 'object' || !((r as RoomSave).type in ROOM_TYPES)) return null;
    const rr = r as RoomSave;
    const styles: Record<string, string> = {};
    if (rr.styles && typeof rr.styles === 'object') for (const [k, v] of Object.entries(rr.styles)) if (k in STYLES && typeof v === 'string' && v in STYLES[k].options) styles[k] = v;
    return { type: rr.type, wall: rr.wall in WALLS ? rr.wall : ROOM_TYPES[rr.type].wall, floor: rr.floor in FLOORS ? rr.floor : ROOM_TYPES[rr.type].floor, items: [...new Set(strs(rr.items).filter((i) => i in FURNITURE))], styles };
  };
  const rooms = Array.isArray(o.rooms) ? o.rooms.slice(0, MAX_ROOMS).map(room).filter((r): r is RoomSave => !!r && !ROOM_TYPES[r.type].shop) : [];
  const shops: ShopSave[] = [];
  if (Array.isArray(o.shops)) for (const sv of o.shops) {
    const r = room(sv), plot = Number((sv as ShopSave)?.plot);
    if (r && Number.isInteger(plot) && plot >= 0 && plot < PLOTS.length && !shops.some((x) => x.plot === plot)) shops.push({ ...r, plot });
  }
  return { rooms: rooms.length >= 4 ? rooms : d.rooms, owned: strs(o.owned).slice(0, 200), games: [...new Set(['seedcatch', ...strs(o.games)])].slice(0, 20), shops, yard: [] };
}

// ---------------------------------------------------------------------------
// Textures & materials
// ---------------------------------------------------------------------------

const texCache = new Map<string, THREE.CanvasTexture>();
function patternTex(key: string, a: string, b: string, pattern: Pattern): THREE.CanvasTexture {
  const hit = texCache.get(key);
  if (hit) return hit;
  const s = 128, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  g.fillStyle = a;
  g.fillRect(0, 0, s, s);
  g.fillStyle = b;
  g.strokeStyle = b;
  const rng = mulberry32(key.length * 977 + key.charCodeAt(0));
  switch (pattern) {
    case 'plain':
      for (let i = 0; i < 260; i++) { g.globalAlpha = 0.18; g.fillRect(rng() * s, rng() * s, 2, 2); }
      break;
    case 'stripes':
      for (let x = 0; x < s; x += 32) g.fillRect(x, 0, 14, s);
      break;
    case 'dots':
      for (let y = 16; y < s; y += 32) for (let x = (y / 32) % 2 ? 0 : 16; x < s + 16; x += 32) { g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill(); }
      break;
    case 'stars':
      for (let i = 0; i < 28; i++) { const r = 1 + rng() * 2.5; g.globalAlpha = 0.5 + rng() * 0.5; g.beginPath(); g.arc(rng() * s, rng() * s, r, 0, Math.PI * 2); g.fill(); }
      break;
    case 'planks':
      for (let y = 0; y < s; y += 21) { g.globalAlpha = 0.6; g.fillRect(0, y, s, 2); g.fillRect(((y * 7) % s), y, 2, 21); }
      break;
    case 'checks':
      for (let y = 0; y < s; y += 32) for (let x = (y / 32) % 2 ? 32 : 0; x < s; x += 64) g.fillRect(x, y, 32, 32);
      break;
    case 'flowers':
      for (let y = 20; y < s; y += 44) for (let x = (y / 44) % 2 ? 0 : 22; x < s + 22; x += 44) {
        for (let k = 0; k < 6; k++) { const an = (k / 6) * Math.PI * 2; g.beginPath(); g.ellipse(x + Math.cos(an) * 7, y + Math.sin(an) * 7, 5, 3, an, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = '#6a3a10'; g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill(); g.fillStyle = b;
      }
      break;
    case 'hearts':
      g.font = '22px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let y = 16; y < s; y += 32) for (let x = (y / 32) % 2 ? 0 : 16; x < s + 16; x += 32) g.fillText('♥', x, y);
      break;
    case 'waves':
      g.lineWidth = 5;
      for (let y = 10; y < s; y += 24) { g.beginPath(); for (let x = 0; x <= s; x += 4) g.lineTo(x, y + Math.sin((x / s) * Math.PI * 4) * 5); g.stroke(); }
      break;
  }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, t);
  return t;
}

const matCache = new Map<string, THREE.Material>();
/** Self-lit a little, so rooms read well even in the sun's shadow and at night. */
export function texMat(kind: 'wall' | 'floor', id: string): THREE.Material {
  const key = kind + ':' + id;
  const hit = matCache.get(key);
  if (hit) return hit;
  const d = kind === 'wall' ? WALLS[id] : FLOORS[id];
  const tex = patternTex(key, d.a, d.b, d.pattern);
  const m = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: id === 'disco' ? 0.9 : 0.42, roughness: 0.9 });
  matCache.set(key, m);
  return m;
}
export function col(hex: number, glow = 0.25, extra: THREE.MeshStandardMaterialParameters = {}): THREE.Material {
  const key = `c:${hex}:${glow}:${JSON.stringify(extra)}`;
  const hit = matCache.get(key);
  if (hit) return hit;
  const m = new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: glow, roughness: 0.7, ...extra });
  matCache.set(key, m);
  return m;
}
let plankMat: THREE.MeshStandardMaterial | null = null;
export function planks(): THREE.MeshStandardMaterial {
  if (!plankMat) {
    const t = plankTexture().clone();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.needsUpdate = true;
    plankMat = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.22, roughness: 0.85 });
  }
  return plankMat;
}

// ---------------------------------------------------------------------------
// The little doghouse (at home, and on the deck to go back)
// ---------------------------------------------------------------------------

export function makeDoghouse(sign: string): THREE.Group {
  const g = new THREE.Group();
  const wall = new THREE.MeshStandardMaterial({ color: 0xd9b47a, roughness: 0.8 });
  const roof = new THREE.MeshStandardMaterial({ color: 0xc23b2e, roughness: 0.6 });
  const dark = new THREE.MeshBasicMaterial({ color: 0x140c06 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.85, 1.3), wall);
  body.position.y = 0.425;
  g.add(body);
  for (const s of [-1, 1]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.98), roof);
    r.position.set(0, 1.08, s * 0.33);
    r.rotation.x = s * 0.72;
    g.add(r);
  }
  // Gable ends
  const tri = new THREE.Shape();
  tri.moveTo(-0.65, 0); tri.lineTo(0.65, 0); tri.lineTo(0, 0.55); tri.closePath();
  const gable = new THREE.ExtrudeGeometry(tri, { depth: 1.3, bevelEnabled: false });
  gable.translate(0, 0, -0.65);
  const gm = new THREE.Mesh(gable, wall);
  gm.rotation.y = Math.PI / 2;
  gm.position.y = 0.85;
  g.add(gm);
  // Arched doorway on the +z face
  const arch = new THREE.Shape();
  arch.moveTo(-0.26, 0); arch.lineTo(0.26, 0); arch.lineTo(0.26, 0.42); arch.absarc(0, 0.42, 0.26, 0, Math.PI, false); arch.closePath();
  const door = new THREE.Mesh(new THREE.ShapeGeometry(arch, 16), dark);
  door.position.set(0, 0.0, 0.655);
  g.add(door);
  // Name plate
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const x = c.getContext('2d')!;
  x.fillStyle = '#5a3a1c'; x.fillRect(0, 0, 256, 64);
  x.fillStyle = '#ffe9b0'; x.font = 'bold 34px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(sign, 128, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.16), new THREE.MeshBasicMaterial({ map: tex }));
  plate.position.set(0, 1.0, 0.68);
  g.add(plate);
  // A bone over the door, and a food bowl
  const boneM = new THREE.MeshStandardMaterial({ color: 0xf4efe2, roughness: 0.5 });
  const bone = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.2, 4, 8), boneM);
  bone.rotation.z = Math.PI / 2;
  bone.position.set(0, 0.8, 0.67);
  g.add(bone);
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.08, 16), new THREE.MeshStandardMaterial({ color: 0x2f6fd0, roughness: 0.4 }));
  bowl.position.set(0.5, 0.04, 0.9);
  g.add(bowl);
  g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  return g;
}

// ---------------------------------------------------------------------------
// The Treelands
// ---------------------------------------------------------------------------

interface RoomInfo {
  /** 0..11 for treehouse rooms, SHOP_REF + plot for shops. */
  ref: number;
  /** Room corner in world space (floor level). */
  corner: THREE.Vector3;
  /** Where you stand (in the hallway / outside the shop door) to decorate it. */
  design: THREE.Vector3;
  group: THREE.Group;
  colliders: Collider[];
  blocker: THREE.Object3D | null;
  computer: THREE.Vector3 | null;
  fridge: THREE.Vector3 | null;
  bed: THREE.Vector3 | null;
  /** Shop counter: where you stand to work a shift. */
  job: THREE.Vector3 | null;
}

export class Treelands {
  readonly root = new THREE.Group();
  /** 🏁 The obstacle course off the east side of the deck. */
  readonly obby: Obby;
  active = false;
  /** Front of the treehouse door, where you arrive. */
  readonly arrival = TREELANDS.clone().add(new THREE.Vector3(2.5, 0, 11));
  readonly arrivalYaw = Math.PI;
  /** The doghouse on the deck that takes you home. */
  readonly exitDoor = TREELANDS.clone().add(new THREE.Vector3(9.6, 0, 13.8));
  private readonly building = new THREE.Group();
  private buildingColliders: Collider[] = [];
  private buildingBlocker: THREE.Object3D | null = null;
  private rooms: RoomInfo[] = [];
  private shops: RoomInfo[] = [];
  private readonly forSale = new THREE.Group();
  private readonly spinners: THREE.Object3D[] = [];
  private readonly disco: THREE.MeshStandardMaterial[] = [];
  private readonly light = new THREE.PointLight(0xffe2b0, 0, 7, 1.4);
  private t = 0;
  private storyCount = 0;

  constructor(scene: THREE.Scene, private readonly cols: Collider[], private readonly blockers: THREE.Object3D[], private state: TreehouseSave) {
    scene.add(this.root);
    this.root.add(this.building);
    this.root.add(this.light);
    this.root.add(this.forSale);
    this.buildOutside();
    this.obby = new Obby(this.root, this.cols, TREELANDS);
    this.rebuild(state);
  }

  get stories(): number {
    return this.storyCount;
  }

  // ---- Outside: the deck, the giant tree, a sea of leaves ----

  private buildOutside(): void {
    const O = TREELANDS;
    const k = new Kit(O.x, O.y, O.z);
    const deck = planks();
    const X0 = -30, X1 = 42, Z0 = -41, Z1 = 24;
    k.box(X0, -0.35, Z0, X1, 0, Z1, deck, { surface: 'wood', tile: 1.5 });
    // Railing round the deck edge
    const rail = col(0x7a5130, 0.15);
    k.box(X0, 0, Z0 - 0.1, X1, 0.42, Z0 + 0.05, rail, { surface: 'wood' });
    k.box(X0, 0, Z1 - 0.05, X1, 0.42, Z1 + 0.1, rail, { surface: 'wood' });
    k.box(X0 - 0.1, 0, Z0, X0 + 0.05, 0.42, Z1, rail, { surface: 'wood' });
    // (east railing has a gap for the 🏁 obby start)
    k.box(X1 - 0.05, 0, Z0, X1 + 0.1, 0.42, -2.5, rail, { surface: 'wood' });
    k.box(X1 - 0.05, 0, 1.5, X1 + 0.1, 0.42, Z1, rail, { surface: 'wood' });
    k.box(X1, -0.35, -2.5, 43, 0, 1.5, deck, { surface: 'wood', tile: 1.5 });
    for (let x = X0; x <= X1; x += 2) for (const z of [Z0, Z1]) k.box(x - 0.06, 0, z - 0.06, x + 0.06, 0.5, z + 0.06, rail, { collide: false });
    // A path of lighter planks along the shop fronts, and round the side to the yard
    k.box(X0 + 1, 0.001, 5.4, X1 - 1, 0.012, 7.2, col(0xd8b07a, 0.3), { collide: false });
    for (const x of [-25.5, 37.5]) k.box(x - 0.9, 0.001, -13, x + 0.9, 0.012, 5.4, col(0xd8b07a, 0.3), { collide: false });
    // The Build Yard: a big empty lot of pale boards with a painted border
    k.box(YARD.x0, 0.002, YARD.z0, YARD.x1, 0.014, YARD.z1, col(0xe8cfa0, 0.32), { collide: false });
    const edge = col(0xffffff, 0.6);
    k.box(YARD.x0, 0.014, YARD.z0, YARD.x1, 0.02, YARD.z0 + 0.12, edge, { collide: false });
    k.box(YARD.x0, 0.014, YARD.z1 - 0.12, YARD.x1, 0.02, YARD.z1, edge, { collide: false });
    k.box(YARD.x0, 0.014, YARD.z0, YARD.x0 + 0.12, 0.02, YARD.z1, edge, { collide: false });
    k.box(YARD.x1 - 0.12, 0.014, YARD.z0, YARD.x1, 0.02, YARD.z1, edge, { collide: false });
    for (let x = YARD.x0 + 1; x < YARD.x1; x += 1) k.box(x - 0.01, 0.014, YARD.z0, x + 0.01, 0.016, YARD.z1, col(0xd8bc88, 0.3), { collide: false });
    // Builder's Bench: a workbench with a saw and planks
    const B = YARD_BENCH;
    k.box(B.x - 0.8, 0, B.z - 0.35, B.x + 0.8, 0.5, B.z + 0.35, col(0x9a6b3e, 0.25), { surface: 'wood' });
    k.box(B.x - 0.85, 0.5, B.z - 0.4, B.x + 0.85, 0.56, B.z + 0.4, col(0xc89060, 0.3), { surface: 'wood' });
    for (let i = 0; i < 3; i++) k.box(B.x - 0.6, 0.56 + i * 0.05, B.z - 0.25 + i * 0.04, B.x + 0.2, 0.6 + i * 0.05, B.z - 0.1 + i * 0.04, col(0xe0b070, 0.3), { collide: false });
    k.box(B.x + 0.3, 0.56, B.z, B.x + 0.7, 0.58, B.z + 0.12, col(0xc8ccd4, 0.4, { metalness: 0.7 }), { collide: false });
    // The giant tree behind the house, and the branches holding up the deck
    const bark = col(0x6b4a2e, 0.12, { roughness: 1 });
    k.cyl(6, -7.5, 3.4, -90, 46, bark, { seg: 24, rTop: 2.6, surface: 'wood' });
    const root = new THREE.Group();
    k.build(root);
    this.root.add(root);
    const branch = (x: number, z: number, len: number, rx: number, rz: number) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.2, len, 12), bark);
      m.rotation.set(rx, 0, rz);
      // Sink it so its top end stays just under the deck (no branch poking up through the floor)
      const up = new THREE.Vector3(0, 1, 0).applyEuler(m.rotation);
      const top = up.y * len / 2 + 0.7 * Math.sqrt(Math.max(0, 1 - up.y * up.y)); // (the tilted rim reaches a bit higher)
      m.position.set(O.x + x, O.y - 0.4 - top, O.z + z);
      m.castShadow = true;
      this.root.add(m);
    };
    branch(0, 4, 18, 0.5, 0.35);
    branch(12, 6, 18, 0.55, -0.35);
    branch(6, 12, 16, -0.4, 0);
    branch(-14, 6, 22, 0.3, 0.6);
    branch(26, 6, 22, 0.3, -0.6);
    branch(-6, 14, 18, -0.5, 0.3);
    branch(20, 14, 18, -0.5, -0.3);
    for (const [x, z] of [[-18, -20], [-2, -30], [16, -30], [32, -20], [-24, 18], [36, 18], [6, 20]]) branch(x, z, 24, (z > 0 ? -1 : 1) * 0.35, (x > 6 ? -1 : 1) * 0.35);
    // Leaves: a canopy over the tree, more giant trees around, a sea of leaves below
    const rng = mulberry32(4242);
    const leafGeo = new THREE.IcosahedronGeometry(1, 2);
    const leafMats = [0x3f7a2e, 0x4f8c34, 0x356a28, 0x5a9a3a].map((c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.12, roughness: 0.95, flatShading: true }));
    const blob = (x: number, y: number, z: number, r: number, sy = 0.7) => {
      const m = new THREE.Mesh(leafGeo, leafMats[Math.floor(rng() * leafMats.length)]);
      m.position.set(O.x + x, O.y + y, O.z + z);
      m.scale.set(r, r * sy, r);
      m.rotation.y = rng() * 6;
      m.castShadow = r < 14;
      m.receiveShadow = true;
      this.root.add(m);
    };
    for (let i = 0; i < 9; i++) { const a = rng() * Math.PI * 2, d = 3 + rng() * 9; blob(6 + Math.cos(a) * d, 34 + rng() * 12, -7.5 + Math.sin(a) * d, 7 + rng() * 5); }
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rng() * 0.4, d = 80 + rng() * 60;
      const tx = 6 + Math.cos(a) * d;
      let tz = 6 + Math.sin(a) * d;
      // (keep the giant trees out of the 🏁 obby's way)
      if (tx > 35 && tx < 110 && tz > -70 && tz < 15) tz -= 45;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 4, 120, 16), bark);
      trunk.position.set(O.x + tx, O.y - 30, O.z + tz);
      this.root.add(trunk);
      for (let j = 0; j < 5; j++) blob(tx + (rng() - 0.5) * 16, 22 + rng() * 16, tz + (rng() - 0.5) * 16, 8 + rng() * 6);
    }
    for (let i = 0; i < 36; i++) { const a = rng() * Math.PI * 2, d = 10 + rng() * 170; blob(6 + Math.cos(a) * d, -34 - rng() * 8, 6 + Math.sin(a) * d, 16 + rng() * 16, 0.45); }
    // A signpost by the door
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const x = c.getContext('2d')!;
    x.fillStyle = '#6a4424'; x.fillRect(0, 0, 512, 128);
    x.fillStyle = '#ffe9b0'; x.font = 'bold 60px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('🌳 TREELANDS', 256, 68);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.4), new THREE.MeshBasicMaterial({ map: tex }));
    sign.position.copy(O).add(new THREE.Vector3(5.2, 1.0, 9.4));
    this.root.add(sign);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.0, 0.08), rail);
    post.position.copy(O).add(new THREE.Vector3(5.2, 0.5, 9.35));
    this.root.add(post);
    // Signs: to the yard, and over it
    const yardSign = this.label('🔨 BUILD YARD · E at the bench', O.clone().add(new THREE.Vector3(YARD_BENCH.x, 1.25, YARD_BENCH.z - 0.42)));
    yardSign.rotation.y = Math.PI;
    yardSign.scale.setScalar(1.6);
    this.root.add(yardSign);
    for (const x of [-25.5, 37.5]) {
      const s1 = this.label('🔨 Build Yard → (round the back)', O.clone().add(new THREE.Vector3(x, 1.0, 4.6)));
      this.root.add(s1);
      const p1 = post.clone();
      p1.position.copy(O).add(new THREE.Vector3(x, 0.5, 4.55));
      this.root.add(p1);
    }
    // The doghouse home
    const dog = makeDoghouse('HOME');
    dog.position.copy(this.exitDoor).add(new THREE.Vector3(0, 0, -0.75));
    this.root.add(dog);
    this.cols.push(...this.boxCols(dog.position, 0.7, 0.95), ...k.colliders);
  }

  private boxCols(at: THREE.Vector3, half: number, h: number): Collider[] {
    return [{ kind: 'box', minX: at.x - half, maxX: at.x + half, minZ: at.z - half, maxZ: at.z + half, minY: at.y, maxY: at.y + h, surface: 'wood' }];
  }

  // ---- The treehouse ----

  /** Rebuild everything (after adding a room or loading a save). */
  rebuild(state: TreehouseSave): void {
    this.state = state;
    for (const r of this.rooms) this.dropRoom(r);
    this.rooms = [];
    this.building.clear();
    this.removeCols(this.buildingColliders);
    if (this.buildingBlocker) { const i = this.blockers.indexOf(this.buildingBlocker); if (i >= 0) this.blockers.splice(i, 1); }
    this.spinners.length = 0;
    this.disco.length = 0;
    const S = Math.ceil(state.rooms.length / 2);
    this.storyCount = S;
    const O = TREELANDS;
    const k = new Kit(O.x, O.y, O.z);
    const wood = planks();
    const trim = col(0x7a5130, 0.18);
    const ceiling = col(0xf6ecd8, 0.45);
    const glass = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.25, roughness: 0.05, emissive: 0x5a8ab0, emissiveIntensity: 0.3 });
    const lamp = col(0xfff3c4, 1.6);
    const T = 0.06, TO = 0.1;
    // Wall run along x (at z) or z (at x) with door/window openings: [from, to, bottom, top]
    const wallX = (z: number, x0: number, x1: number, y0: number, open: number[][] = [], t = T) => {
      let a = x0;
      for (const [o0, o1, lo, hi] of [...open].sort((p, q) => p[0] - q[0])) {
        if (o0 > a) k.box(a, y0, z - t, o0, y0 + CEIL, z + t, wood, { surface: 'wood', blocker: true, tile: 1.5 });
        if (lo > 0) k.box(o0, y0, z - t, o1, y0 + lo, z + t, wood, { surface: 'wood', blocker: true, tile: 1.5 });
        k.box(o0, y0 + hi, z - t, o1, y0 + CEIL, z + t, wood, { surface: 'wood', blocker: true, tile: 1.5 });
        if (lo > 0) k.box(o0, y0 + lo, z - 0.01, o1, y0 + hi, z + 0.01, glass, { surface: 'wood' });
        a = o1;
      }
      if (a < x1) k.box(a, y0, z - t, x1, y0 + CEIL, z + t, wood, { surface: 'wood', blocker: true, tile: 1.5 });
    };
    const wallZ = (x: number, z0: number, z1: number, y0: number, t = T) => k.box(x - t, y0, z0, x + t, y0 + CEIL, z1, wood, { surface: 'wood', blocker: true, tile: 1.5 });
    const stairX = (s: number): [number, number] => (s % 2 === 0 ? [7, 7 + STEPS * STEP_W] : [5 - STEPS * STEP_W, 5]);
    for (let s = 0; s < S; s++) {
      const y = s * SH;
      // Floor slab (with the stairwell hole above the stairs of the story below)
      if (s === 0) k.box(0, -0.12, 0, W, 0, D, wood, { surface: 'wood', tile: 1.5 });
      else {
        const [h0, h1] = stairX(s - 1);
        k.box(0, y - 0.18, 0, W, y, STAIR_Z, wood, { surface: 'wood', tile: 1.5 });
        k.box(0, y - 0.18, STAIR_Z, h0, y, D, wood, { surface: 'wood', tile: 1.5 });
        k.box(h1, y - 0.18, STAIR_Z, W, y, D, wood, { surface: 'wood', tile: 1.5 });
        // Railing round the hole (the landing end stays open)
        k.box(h0, y, STAIR_Z - 0.04, h1, y + 0.42, STAIR_Z + 0.02, trim, { surface: 'wood' });
        const lowEnd = (s - 1) % 2 === 0 ? h0 : h1;
        k.box(lowEnd - 0.03, y, STAIR_Z, lowEnd + 0.03, y + 0.42, D, trim, { surface: 'wood' });
        k.box(h0, y - 0.18, STAIR_Z - 0.02, h1, y - 0.1, STAIR_Z + 0.02, trim, { collide: false });
      }
      // Ceiling underside (the next slab's bottom) for the top story, plus lamps
      if (s === S - 1) k.box(-0.1, y + CEIL, -0.1, W + 0.1, y + CEIL + 0.18, D + 0.1, ceiling, { surface: 'wood' });
      for (const lx of [3, 9]) k.box(lx - 0.5, y + CEIL - 0.04, 2.1, lx + 0.5, y + CEIL, 2.9, lamp, { collide: false });
      for (const lx of [2, 6, 10]) k.box(lx - 0.25, y + CEIL - 0.04, 5.5, lx + 0.25, y + CEIL, 5.9, lamp, { collide: false });
      // Outer walls: back (windows), sides, front (the door downstairs, windows above)
      wallX(0, 0, W, y, [[2, 4, 1.0, 1.9], [8, 10, 1.0, 1.9]], TO);
      wallZ(0, -TO, D + TO, y, TO);
      wallZ(W, -TO, D + TO, y, TO);
      wallX(D, 0, W, y, s === 0 ? [[2, 3, 0, 1.3]] : [[2, 3.4, 1.0, 1.8], [8, 9.4, 1.0, 1.8]], TO);
      // Room walls: along the hallway (a door into each room) and between the two rooms
      wallX(ROOM_D, 0, W, y, [[2.55, 3.45, 0, 1.25], [8.55, 9.45, 0, 1.25]]);
      wallZ(6, 0, ROOM_D, y);
      // Stairs up (not on the top story)
      if (s < S - 1) {
        const [a, b] = stairX(s);
        for (let i = 0; i < STEPS; i++) {
          const top = y + ((i + 1) / STEPS) * SH;
          const x0 = s % 2 === 0 ? a + i * STEP_W : b - (i + 1) * STEP_W;
          k.box(x0, y, STAIR_Z + 0.02, x0 + STEP_W, top, D - TO, i % 2 ? wood : trim, { surface: 'wood', tile: 1.5 });
        }
      }
    }
    // Roof: a red gable over the top story
    const topY = S * SH - SH + CEIL + 0.18;
    const tri = new THREE.Shape();
    tri.moveTo(-0.6, 0); tri.lineTo(D + 0.6, 0); tri.lineTo(D / 2, 2.1); tri.closePath();
    const roofG = new THREE.ExtrudeGeometry(tri, { depth: W + 1.2, bevelEnabled: false });
    roofG.rotateY(-Math.PI / 2);
    roofG.translate(W + 0.6, topY, 0);
    k.add(roofG, col(0xb5372b, 0.15), true);
    // Porch light and a doormat by the door
    k.box(2, 0, 8.12, 3, 0.02, 8.9, col(0x8a3a2a, 0.2), { collide: false });
    k.box(3.2, 1.25, D + 0.1, 3.38, 1.45, D + 0.22, lamp, { collide: false });
    this.buildingBlocker = k.build(this.building);
    if (this.buildingBlocker) this.blockers.push(this.buildingBlocker);
    this.buildingColliders = k.colliders;
    this.cols.push(...this.buildingColliders);
    state.rooms.forEach((_, i) => this.rooms.push(this.buildRoom(i)));
    this.rebuildShops();
  }

  /** (Re)build every shop and the "for sale" signs on the empty plots. */
  rebuildShops(): void {
    for (const r of this.shops) this.dropRoom(r);
    this.shops = this.state.shops.map((sh) => this.buildRoom(SHOP_REF + sh.plot));
    this.forSale.clear();
    PLOTS.forEach(([px, pz], i) => {
      if (this.state.shops.some((sh) => sh.plot === i)) return;
      const O = TREELANDS.clone().add(new THREE.Vector3(px, 0, pz));
      const line = col(0xfff0b0, 0.8);
      for (const [x0, z0, x1, z1] of [[0, 0, 6, 0.08], [0, 4.92, 6, 5], [0, 0, 0.08, 5], [5.92, 0, 6, 5]]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.015, z1 - z0), line);
        m.position.copy(O).add(new THREE.Vector3((x0 + x1) / 2, 0.01, (z0 + z1) / 2));
        this.forSale.add(m);
      }
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.9, 0.07), col(0x7a5130, 0.2));
      post.position.copy(O).add(new THREE.Vector3(3, 0.45, 5.3));
      this.forSale.add(post);
      this.forSale.add(this.label('🏗️ FOR SALE · E to build', O.clone().add(new THREE.Vector3(3, 0.95, 5.34))));
    });
  }

  private removeCols(list: Collider[]): void {
    for (const c of list) { const i = this.cols.indexOf(c); if (i >= 0) this.cols.splice(i, 1); }
  }

  private dropRoom(r: RoomInfo): void {
    if (r.blocker) { const i = this.blockers.indexOf(r.blocker); if (i >= 0) this.blockers.splice(i, 1); }
    r.group.removeFromParent();
    r.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
    this.removeCols(r.colliders);
  }

  /** Redo one room's (or shop's) wallpaper, floor and furniture. */
  refreshRoom(ref: number): void {
    const list = ref >= SHOP_REF ? this.shops : this.rooms;
    const i = list.findIndex((r) => r.ref === ref);
    if (i < 0) return;
    this.dropRoom(list[i]);
    this.spinners.length = 0;
    this.disco.length = 0;
    list[i] = this.buildRoom(ref);
    // Spinners/disco lights of every other room
    for (const r of [...this.rooms, ...this.shops]) if (r !== list[i]) r.group.traverse((o) => this.trackAnim(o));
  }

  private trackAnim(o: THREE.Object3D): void {
    if (o.userData.spin) this.spinners.push(o);
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (o.userData.disco && m) this.disco.push(m);
  }

  private buildRoom(ref: number): RoomInfo {
    const shop = ref >= SHOP_REF;
    const r = roomByRef(this.state, ref)!;
    let corner: THREE.Vector3, side: number;
    if (shop) {
      const [px, pz] = PLOTS[ref - SHOP_REF];
      corner = TREELANDS.clone().add(new THREE.Vector3(px, 0, pz));
      side = -1; // both side walls are outer walls
    } else {
      side = ref % 2;
      corner = TREELANDS.clone().add(new THREE.Vector3(side * 6, Math.floor(ref / 2) * SH, 0));
    }
    const k = new Kit(corner.x, corner.y, corner.z);
    const group = new THREE.Group();
    const info: RoomInfo = { ref, corner, design: corner.clone().add(new THREE.Vector3(4.15, 0, 5.55)), group, colliders: [], blocker: null, computer: null, fridge: null, bed: null, job: null };
    if (shop) this.shopShell(k, group, r, corner);
    // Wallpaper and floor (thin panels just inside the walls)
    const wm = texMat('wall', r.wall), fm = texMat('floor', r.floor);
    // Wall faces (outer walls are thicker than inner ones); panels sit just in front of them
    const H = CEIL, gap = 0.012, th = 0.008;
    const back = 0.1 + gap, left = (side !== 1 ? 0.1 : 0.06) + gap, right = 6 - (side !== 0 ? 0.1 : 0.06) - gap, front = ROOM_D - 0.06 - gap;
    k.box(left, 0.005, back, right, 0.02, front, fm, { collide: false, tile: 1.2 });
    // Back wall, around the window (2..4, 1.0..1.9)
    k.box(left, 0, back, 2, H, back + th, wm, { collide: false, tile: 1.2 });
    k.box(4, 0, back, right, H, back + th, wm, { collide: false, tile: 1.2 });
    k.box(2, 0, back, 4, 1.0, back + th, wm, { collide: false, tile: 1.2 });
    k.box(2, 1.9, back, 4, H, back + th, wm, { collide: false, tile: 1.2 });
    k.box(left, 0, back, left + th, H, front, wm, { collide: false, tile: 1.2 });
    k.box(right - th, 0, back, right, H, front, wm, { collide: false, tile: 1.2 });
    // Front, around the door (2.55..3.45, up to 1.25)
    k.box(left, 0, front - th, 2.55, H, front, wm, { collide: false, tile: 1.2 });
    k.box(3.45, 0, front - th, right, H, front, wm, { collide: false, tile: 1.2 });
    k.box(2.55, 1.25, front - th, 3.45, H, front, wm, { collide: false, tile: 1.2 });
    // Door sign in the hallway: the room's icon over the door, a paint pot to decorate
    this.furnish(k, group, r, info);
    info.blocker = k.build(group);
    if (info.blocker) this.blockers.push(info.blocker);
    // Hallway: a name board over the door and a paint pot (decorate here)
    group.add(this.label(`${ROOM_TYPES[r.type].icon} ${ROOM_TYPES[r.type].name}`, corner.clone().add(new THREE.Vector3(3, 1.55, ROOM_D + 0.075))));
    group.add(this.paintPot(info.design));
    this.root.add(group);
    info.colliders = k.colliders;
    this.cols.push(...k.colliders);
    group.traverse((o) => this.trackAnim(o));
    return info;
  }

  /** A shop's own little building: walls in the shop's colour, a flat roof, an awning and a big sign. */
  private shopShell(k: Kit, group: THREE.Group, r: RoomSave, corner: THREE.Vector3): void {
    const info = ROOM_TYPES[r.type];
    const wall = col(info.color ?? 0xb58350, 0.18);
    const glass = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.25, roughness: 0.05, emissive: 0x5a8ab0, emissiveIntensity: 0.3 });
    const o = { surface: 'wood' as const, blocker: true };
    // Back (with a window), sides, front (with the door)
    k.box(-0.1, 0, -0.1, 2, CEIL, 0.1, wall, o);
    k.box(4, 0, -0.1, 6.1, CEIL, 0.1, wall, o);
    k.box(2, 0, -0.1, 4, 1.0, 0.1, wall, o);
    k.box(2, 1.9, -0.1, 4, CEIL, 0.1, wall, o);
    k.box(2, 1.0, -0.01, 4, 1.9, 0.01, glass, { surface: 'wood' });
    k.box(-0.1, 0, 0.1, 0.1, CEIL, ROOM_D + 0.06, wall, o);
    k.box(5.9, 0, 0.1, 6.1, CEIL, ROOM_D + 0.06, wall, o);
    k.box(0.1, 0, ROOM_D - 0.06, 2.55, CEIL, ROOM_D + 0.06, wall, o);
    k.box(3.45, 0, ROOM_D - 0.06, 5.9, CEIL, ROOM_D + 0.06, wall, o);
    k.box(2.55, 1.25, ROOM_D - 0.06, 3.45, CEIL, ROOM_D + 0.06, wall, o);
    // Roof, ceiling lamps, a striped awning over the door
    k.box(-0.25, CEIL, -0.25, 6.25, CEIL + 0.18, ROOM_D + 0.3, col(0x6a4a2e, 0.15), o);
    k.box(-0.25, CEIL + 0.18, ROOM_D + 0.1, 6.25, CEIL + 0.3, ROOM_D + 0.3, col(info.color ?? 0xb58350, 0.3), { collide: false });
    for (const lx of [1.6, 4.4]) k.box(lx - 0.5, CEIL - 0.04, 2.1, lx + 0.5, CEIL, 2.9, col(0xfff3c4, 1.6), { collide: false });
    for (let i = 0; i < 8; i++) k.box(0.3 + i * 0.675, 1.62, ROOM_D + 0.06, 0.3 + (i + 1) * 0.675, 1.68, ROOM_D + 0.75, col(i % 2 ? 0xffffff : (info.color ?? 0xd8483a), 0.4), { collide: false });
    // Big sign above the roof edge
    const sign = this.label(`${info.icon} ${info.name.toUpperCase()}`, corner.clone().add(new THREE.Vector3(3, CEIL + 0.62, ROOM_D + 0.32)));
    sign.scale.setScalar(2.3);
    group.add(sign);
  }

  private label(text: string, at: THREE.Vector3): THREE.Mesh {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 96;
    const x = c.getContext('2d')!;
    x.fillStyle = '#fff6e0'; x.fillRect(0, 0, 512, 96);
    x.strokeStyle = '#7a5130'; x.lineWidth = 8; x.strokeRect(4, 4, 504, 88);
    x.fillStyle = '#4a3020'; x.font = 'bold 50px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(text, 256, 52);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.26), new THREE.MeshBasicMaterial({ map: tex }));
    m.position.copy(at);
    return m;
  }

  private paintPot(at: THREE.Vector3): THREE.Group {
    const g = new THREE.Group();
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.12, 0.2, 16), col(0xdedede, 0.3, { metalness: 0.5 }));
    pot.position.y = 0.1;
    const paint = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.02, 16), col(0xff5a8a, 0.6));
    paint.position.y = 0.2;
    const brush = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 6), col(0x9a6b3e, 0.2));
    brush.position.set(0.04, 0.3, 0);
    brush.rotation.z = -0.4;
    const swatch = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.02), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.4 }));
    swatch.position.set(0, 0.62, -0.42);
    g.add(pot, paint, brush);
    // A little "🎨" board on the wall behind the pot
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d')!;
    x.font = '96px serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('🎨', 64, 70);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sm = swatch.material as THREE.MeshStandardMaterial;
    sm.map = tex;
    sm.emissiveMap = tex;
    g.add(swatch);
    g.position.copy(at);
    g.userData.spin = false;
    return g;
  }

  /** The room's own furniture for its type, plus whatever you've bought for it. */
  private furnish(k: Kit, group: THREE.Group, r: RoomSave, info: RoomInfo): void {
    const b = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number, solid = false, glow = 0.25) =>
      k.box(x0, y0, z0, x1, y1, z1, col(color, glow), { collide: solid, surface: 'wood' });
    const cyl = (x: number, z: number, rad: number, y0: number, y1: number, color: number, solid = false, glow = 0.25) =>
      k.cyl(x, z, rad, y0, y1, col(color, glow), { collide: solid, seg: 16 });
    const C = info.corner;
    /** An invisible solid box (for furniture made of round bits). */
    const solid = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
      k.colliders.push({ kind: 'box', minX: C.x + x0, maxX: C.x + x1, minY: C.y + y0, maxY: C.y + y1, minZ: C.z + z0, maxZ: C.z + z1, surface: 'fungus' });
    const ball = (x: number, y: number, z: number, rad: number, color: number, glow = 0.35, sy = 1) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(rad, 12, 10), col(color, glow));
      m.position.copy(C).add(new THREE.Vector3(x, y, z));
      m.scale.y = sy;
      group.add(m);
      return m;
    };
    const wheel = (x: number, y: number, z: number, rad: number) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, 0.08, 16), col(0x15151a, 0.1));
      m.rotation.x = Math.PI / 2;
      m.position.copy(C).add(new THREE.Vector3(x, y, z));
      group.add(m);
    };
    /** A couch at x0..x0+w; dir +1 faces +z (back against z0), -1 faces -z. */
    const couch = (x0: number, z0: number, w: number, dir: 1 | -1) => {
      const st = styleOf(r, 'couch');
      const z1 = z0 + 0.75 * dir, zb = z0 + 0.18 * dir;
      const lo = Math.min(z0, z1), hi = Math.max(z0, z1), blo = Math.min(z0, zb), bhi = Math.max(z0, zb);
      const c = st === 'leather' ? 0x5a3020 : st === 'marshmallow' ? 0xfff6f0 : st === 'corner' ? 0x4a8a7a : st === 'rainbow' ? 0xa050e0 : 0x6a7fb0;
      if (st === 'marshmallow') {
        for (let i = 0; i < 4; i++) { ball(x0 + 0.37 + i * (w - 0.74) / 3, 0.22, (lo + hi) / 2, 0.36, 0xfff6f0, 0.5, 0.6); ball(x0 + 0.37 + i * (w - 0.74) / 3, 0.6, (blo + bhi) / 2, 0.3, 0xffe0ec, 0.5, 0.8); }
        solid(x0, 0, lo, x0 + w, 0.3, hi);
        return;
      }
      if (st === 'rainbow') {
        const cs = [0xff4a4a, 0xffa020, 0xffe040, 0x40c060, 0x4080ff, 0xa050e0];
        for (let i = 0; i < 6; i++) { const a = x0 + (i * w) / 6, e = x0 + ((i + 1) * w) / 6; b(a, 0.05, lo, e, 0.3, hi, cs[i], false, 0.45); b(a, 0.3, blo, e, 0.78, bhi, cs[i], false, 0.45); }
        solid(x0, 0, lo, x0 + w, 0.3, hi);
      } else {
        b(x0, 0.05, lo, x0 + w, 0.3, hi, c, true, st === 'leather' ? 0.15 : 0.3);
        b(x0, 0.3, blo, x0 + w, 0.78, bhi, c, false, st === 'leather' ? 0.15 : 0.3);
        for (let i = 0; i < 3; i++) b(x0 + 0.1 + i * (w - 0.2) / 3 + 0.03, 0.3, lo + (dir > 0 ? 0.2 : 0), x0 + 0.1 + (i + 1) * (w - 0.2) / 3 - 0.03, 0.38, hi - (dir > 0 ? 0 : 0.2), c, false, st === 'leather' ? 0.25 : 0.42);
      }
      b(x0 - 0.12, 0, lo, x0, 0.5, hi, c, true, 0.25);
      b(x0 + w, 0, lo, x0 + w + 0.12, 0.5, hi, c, true, 0.25);
      if (st === 'corner') { const zz = dir > 0 ? hi : lo - 1.1; b(x0 + w - 0.75, 0.05, Math.min(zz, zz + 1.1), x0 + w, 0.3, Math.max(zz, zz + 1.1), c, true, 0.3); b(x0 + w - 0.18, 0.3, Math.min(zz, zz + 1.1), x0 + w, 0.78, Math.max(zz, zz + 1.1), c, false, 0.3); }
      for (const [px, pc] of [[x0 + 0.35, 0xffd24a], [x0 + w - 0.35, 0xff6a9a]] as const) ball(px, 0.45, (blo + bhi) / 2 + 0.12 * dir, 0.13, pc, 0.45, 0.8);
    };
    switch (r.type) {
      case 'bedroom': {
        const bed = styleOf(r, 'bed');
        if (bed === 'bunk') {
          for (const y of [0, 0.95]) { b(0.3, y, 0.25, 2.1, y + 0.18, 1.45, 0x9a6b3e, true); b(0.35, y + 0.18, 0.3, 2.05, y + 0.3, 1.4, 0xf8f4ff, y === 0, 0.4); b(0.95, y + 0.3, 0.3, 2.05, y + 0.34, 1.4, y ? 0xe05a5a : 0x5a8adf, false, 0.35); b(0.35, y + 0.3, 0.3, 0.85, y + 0.38, 1.4, 0xffffff, false, 0.5); }
          for (const [x, z] of [[0.3, 0.25], [2.02, 0.25], [0.3, 1.37], [2.02, 1.37]]) b(x, 0, z, x + 0.08, 1.6, z + 0.08, 0x7a5130, true);
          for (let i = 0; i < 4; i++) b(2.1, 0.25 + i * 0.25, 1.45, 2.2, 0.29 + i * 0.25, 1.55, 0x7a5130, true);
          b(0.3, 1.13, 1.35, 2.1, 1.35, 1.45, 0x7a5130);
        } else if (bed === 'canopy') {
          b(0.3, 0, 0.25, 2.1, 0.22, 1.45, 0xf4efe2, true);
          b(0.35, 0.22, 0.3, 2.05, 0.34, 1.4, 0xfff0f6, true, 0.45);
          b(0.95, 0.34, 0.3, 2.05, 0.38, 1.4, 0xff8ac0, false, 0.45);
          b(0.35, 0.34, 0.3, 0.85, 0.42, 1.4, 0xffffff, false, 0.5);
          for (const [x, z] of [[0.3, 0.25], [2.02, 0.25], [0.3, 1.37], [2.02, 1.37]]) b(x, 0, z, x + 0.08, 1.9, z + 0.08, 0xf4efe2, true, 0.4);
          k.box(0.25, 1.9, 0.2, 2.15, 1.95, 1.5, new THREE.MeshStandardMaterial({ color: 0xffb0d8, emissive: 0xff80b0, emissiveIntensity: 0.4, transparent: true, opacity: 0.75 }), { collide: false });
          for (const x of [0.28, 2.1]) k.box(x, 0.6, 0.25, x + 0.02, 1.9, 1.45, new THREE.MeshStandardMaterial({ color: 0xffd0e8, emissive: 0xff90c0, emissiveIntensity: 0.3, transparent: true, opacity: 0.4 }), { collide: false });
        } else if (bed === 'racecar') {
          b(0.25, 0.08, 0.2, 2.15, 0.38, 1.5, 0xe02a2a, true, 0.35);
          b(0.35, 0.38, 0.35, 1.95, 0.46, 1.35, 0xf8f4ff, true, 0.45);
          b(1.9, 0.38, 0.2, 2.15, 0.6, 1.5, 0xe02a2a, false, 0.35);
          b(0.25, 0.38, 0.2, 0.45, 0.78, 1.5, 0xe02a2a, false, 0.35);
          b(0.25, 0.7, 0.2, 0.45, 0.78, 1.5, 0xffffff, false, 0.5);
          for (const x of [0.6, 1.8]) for (const z of [0.16, 1.54]) wheel(x, 0.2, z, 0.2);
          b(2.15, 0.25, 0.4, 2.18, 0.35, 0.6, 0xfff0a0, false, 1.5); b(2.15, 0.25, 1.1, 2.18, 0.35, 1.3, 0xfff0a0, false, 1.5);
        } else if (bed === 'cloud') {
          for (let i = 0; i < 7; i++) ball(0.55 + (i % 4) * 0.45, 0.3 + (i > 3 ? 0.06 : 0), 0.55 + (i > 3 ? 0.55 : 0), 0.36, 0xffffff, 0.65, 0.55);
          solid(0.3, 0, 0.25, 2.1, 0.36, 1.45);
          ball(0.6, 0.5, 0.85, 0.2, 0xe8f0ff, 0.6, 0.6);
        } else {
          b(0.3, 0, 0.25, 2.1, 0.22, 1.45, 0x8a5d33, true); // frame
          b(0.35, 0.22, 0.3, 2.05, 0.34, 1.4, 0xf8f4ff, true, 0.4); // mattress
          b(0.35, 0.34, 0.3, 0.85, 0.42, 1.4, 0xffffff, false, 0.5); // pillow
          b(0.95, 0.34, 0.3, 2.05, 0.38, 1.4, 0x5a8adf, false, 0.35); // blanket
          b(0.3, 0, 0.18, 2.1, 0.75, 0.28, 0x7a5130); // headboard
        }
        b(2.25, 0, 0.25, 2.75, 0.45, 0.75, 0x9a6b3e, true); // nightstand
        cyl(2.5, 0.5, 0.08, 0.45, 0.7, 0xffe7a0, false, 1.2); // lamp
        b(4.5, 0, 0.2, 5.75, 1.7, 0.85, 0xa0703f, true); // wardrobe
        b(5.1, 0.2, 0.86, 5.14, 1.5, 0.88, 0x5a3a22);
        info.bed = C.clone().add(new THREE.Vector3(1.2, 0, 1.75));
        break;
      }
      case 'kitchen':
        b(0.2, 0, 0.2, 3.6, 0.55, 0.8, 0xe8e0d0, true); // counter
        b(0.2, 0.55, 0.2, 3.6, 0.6, 0.8, 0x6a6a72, true);
        b(1.0, 0.6, 0.3, 1.8, 0.62, 0.7, 0x222228); // stove top
        for (const [x, z] of [[1.2, 0.4], [1.6, 0.4], [1.2, 0.6], [1.6, 0.6]]) cyl(x, z, 0.08, 0.62, 0.635, 0xff5a2a, false, 0.8);
        b(2.4, 0.6, 0.3, 3.2, 0.66, 0.7, 0x9ad8ff, false, 0.4); // sink
        {
          const fr = styleOf(r, 'fridge');
          if (fr === 'double') {
            b(4.1, 0, 0.2, 5.75, 1.75, 0.95, 0xc8ccd4, true, 0.3, );
            b(4.91, 0.05, 0.95, 4.94, 1.7, 0.97, 0x55555f);
            for (const x of [4.8, 5.05]) b(x, 0.6, 0.96, x + 0.04, 1.3, 1.0, 0x9a9aa4);
            b(4.3, 1.2, 0.951, 4.7, 1.5, 0.96, 0x5ad0ff, false, 1.2);
          } else {
            const c = fr === 'retro' ? 0xff9ac0 : 0xf4f6fa;
            b(4.6, 0, 0.2, 5.6, 1.6, 0.95, c, true, 0.35);
            b(5.45, 0.5, 0.96, 5.5, 1.3, 0.98, fr === 'retro' ? 0xe8e8f0 : 0x9a9aa4, false, fr === 'retro' ? 0.6 : 0.25);
            if (fr === 'retro') { b(4.6, 1.05, 0.95, 5.6, 1.08, 0.97, 0xe8e8f0, false, 0.6); ball(5.1, 1.62, 0.55, 0.42, c, 0.35, 0.25); }
          }
        }
        if (styleOf(r, 'table') === 'long') {
          b(1.4, 0.42, 2.55, 4.8, 0.48, 3.45, 0xa0703f, true);
          for (const x of [1.5, 4.6]) for (const z of [2.65, 3.25]) b(x, 0, z, x + 0.1, 0.42, z + 0.1, 0x7a5130, true);
          for (const x of [1.9, 3.1, 4.3]) for (const z of [2.2, 3.8]) { cyl(x, z, 0.2, 0.26, 0.3, 0xe05a3a, true); cyl(x, z, 0.04, 0, 0.26, 0x6a6a72); }
          b(2.6, 0.48, 2.7, 3.8, 0.49, 3.3, 0xffffff, false, 0.4);
        } else {
          cyl(3.2, 3.0, 0.7, 0.42, 0.47, 0xc89060, true); // table
          cyl(3.2, 3.0, 0.08, 0, 0.42, 0x8a5d33, true);
          for (const [x, z] of [[2.2, 3.0], [4.2, 3.0]]) { cyl(x, z, 0.22, 0.26, 0.3, 0xe05a3a, true); cyl(x, z, 0.04, 0, 0.26, 0x6a6a72); }
        }
        cyl(3.0, 2.9, 0.12, 0.47, 0.52, 0xffffff, false, 0.4); // plate
        b(3.25, 0.47, 3.0, 3.4, 0.56, 3.12, 0xffd24a, false, 0.6); // cheese!
        info.fridge = C.clone().add(new THREE.Vector3(5.1, 0, 1.3));
        break;
      case 'gaming': {
        b(1.8, 0.48, 0.2, 4.2, 0.54, 0.9, 0x2a2a36, true); // desk
        for (const x of [1.9, 4.1]) b(x - 0.05, 0, 0.25, x + 0.05, 0.48, 0.85, 0x1a1a22, true);
        b(2.45, 0.54, 0.3, 3.55, 1.25, 0.36, 0x111118); // monitor
        b(2.5, 0.59, 0.361, 3.5, 1.2, 0.37, 0x3ad0ff, false, 1.6); // screen
        b(2.95, 0.54, 0.4, 3.05, 0.6, 0.5, 0x111118);
        b(2.6, 0.54, 0.6, 3.4, 0.56, 0.78, 0x33334a, false, 0.5); // keyboard
        {
          const ch = styleOf(r, 'chair');
          if (ch === 'throne') {
            b(2.55, 0, 1.25, 3.45, 0.32, 1.85, 0xd8a820, true, 0.5);
            b(2.65, 0.32, 1.3, 3.35, 0.38, 1.75, 0xc0203a, false, 0.4);
            b(2.55, 0.32, 1.72, 3.45, 1.55, 1.85, 0xd8a820, false, 0.5);
            b(2.68, 0.45, 1.71, 3.32, 1.4, 1.72, 0xc0203a, false, 0.4);
            for (const x of [2.6, 3.0, 3.4]) ball(x, 1.62, 1.78, 0.07, 0xffe060, 0.9);
            b(2.45, 0, 1.25, 2.55, 0.6, 1.85, 0xd8a820, true, 0.5); b(3.45, 0, 1.25, 3.55, 0.6, 1.85, 0xd8a820, true, 0.5);
          } else if (ch === 'racer') {
            b(2.7, 0.05, 1.25, 3.3, 0.3, 1.8, 0x1a1a22, true);
            b(2.7, 0.3, 1.68, 3.3, 1.25, 1.8, 0x1a1a22);
            b(2.62, 0.3, 1.6, 2.72, 1.1, 1.8, 0xe02a2a, false, 0.5); b(3.28, 0.3, 1.6, 3.38, 1.1, 1.8, 0xe02a2a, false, 0.5);
            b(2.85, 0.6, 1.67, 3.15, 1.15, 1.68, 0xe02a2a, false, 0.6);
            cyl(3.0, 1.5, 0.04, 0, 0.05, 0x55555f);
          } else {
            b(2.7, 0, 1.25, 3.3, 0.3, 1.8, 0xe03a5a, true); // chair seat
            b(2.7, 0.3, 1.7, 3.3, 0.9, 1.8, 0xe03a5a);
          }
        }
        // Neon strips along the walls
        b(0.12, 2.3, 0.12, 5.88, 2.34, 0.16, 0xff3ad0, false, 2.2);
        b(0.12, 0.05, 0.12, 0.16, 0.09, 4.88, 0x3affd0, false, 2.2);
        b(5.84, 0.05, 0.12, 5.88, 0.09, 4.88, 0x3affd0, false, 2.2);
        info.computer = C.clone().add(new THREE.Vector3(3.0, 0, 1.15));
        break;
      }
      case 'bathroom':
        {
          const tub = styleOf(r, 'tub');
          if (tub === 'hottub') {
            cyl(1.3, 0.95, 0.75, 0, 0.45, 0x8a5d33, true, 0.25);
            cyl(1.3, 0.95, 0.64, 0.3, 0.47, 0x5ae0ff, false, 0.8);
            for (let i = 0; i < 10; i++) { const m = ball(1.3 + Math.cos(i * 0.63) * 0.4, 0.45, 0.95 + Math.sin(i * 0.63) * 0.4, 0.05 + (i % 3) * 0.02, 0xffffff, 0.7); m.userData.spin = true; }
            for (let i = 0; i < 3; i++) ball(1.1 + i * 0.2, 0.85 + i * 0.15, 0.9, 0.14, 0xffffff, 0.5).scale.setScalar(1 + i * 0.3);
          } else {
            const gold = tub === 'gold';
            k.box(0.3, 0, 0.25, 2.4, 0.42, 1.35, col(gold ? 0xe0b030 : 0xffffff, gold ? 0.45 : 0.35, gold ? { metalness: 0.8, roughness: 0.25 } : {}), { collide: true });
            b(0.42, 0.3, 0.37, 2.28, 0.4, 1.23, 0x8fd8ff, false, 0.6); // water
            if (gold) for (const x of [0.35, 2.3]) for (const z of [0.3, 1.25]) ball(x, 0.04, z, 0.07, 0xe0b030, 0.5);
            for (let i = 0; i < 7; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.06 + (i % 3) * 0.03, 10, 8), col(0xffffff, 0.6, { transparent: true, opacity: 0.85 })); m.position.copy(C).add(new THREE.Vector3(0.6 + i * 0.24, 0.45, 0.6 + (i % 2) * 0.3)); group.add(m); }
          }
        }
        cyl(4.9, 0.6, 0.25, 0, 0.32, 0xffffff, true, 0.35); // toilet
        b(4.7, 0, 0.18, 5.1, 0.7, 0.3, 0xffffff, true, 0.35);
        cyl(4.9, 0.6, 0.27, 0.32, 0.35, 0xf0f0f8, false, 0.35);
        b(5.6, 0, 2.4, 5.88, 0.6, 3.1, 0xe8e8ee, true, 0.35); // sink cabinet
        b(5.62, 0.6, 2.5, 5.86, 0.64, 3.0, 0x9ad8ff, false, 0.5);
        b(5.86, 0.9, 2.45, 5.89, 1.6, 3.05, 0xd8f0ff, false, 0.9); // mirror
        b(2.6, 0.005, 1.6, 3.6, 0.03, 2.3, 0x5ac8a0, false, 0.4); // bath mat
        break;
      case 'library':
        for (const [x0, x1] of [[0.2, 2.6], [3.4, 5.8]]) {
          b(x0, 0, 0.15, x1, 2.2, 0.55, 0x6a4424, true);
          for (let row = 0; row < 4; row++) for (let n = 0; n < 9; n++) {
            const w = (x1 - x0 - 0.1) / 9;
            const colors = [0xc0392b, 0x2e86c1, 0x27ae60, 0xf1c40f, 0x8e44ad, 0xe67e22];
            b(x0 + 0.05 + n * w, 0.08 + row * 0.53, 0.5, x0 + 0.05 + (n + 0.85) * w, 0.08 + row * 0.53 + 0.38 + (n % 3) * 0.04, 0.56, colors[(row * 9 + n) % colors.length], false, 0.4);
          }
        }
        b(2.4, 0, 2.6, 3.6, 0.35, 3.5, 0x8a2a3a, true); // armchair
        b(2.4, 0.35, 3.3, 3.6, 0.95, 3.5, 0x8a2a3a);
        b(2.4, 0.35, 2.6, 2.55, 0.6, 3.3, 0x8a2a3a); b(3.45, 0.35, 2.6, 3.6, 0.6, 3.3, 0x8a2a3a);
        break;
      case 'art':
        for (const [x, z, c] of [[1.2, 1.2, 0xffd24a], [3.2, 0.9, 0x5ac8ff], [4.8, 1.5, 0xff6a9a]] as const) {
          b(x - 0.04, 0, z - 0.04, x + 0.04, 1.2, z + 0.04, 0x8a5d33); // easel
          b(x - 0.4, 0.55, z + 0.05, x + 0.4, 1.15, z + 0.08, 0xffffff, false, 0.5); // canvas
          b(x - 0.3, 0.65, z + 0.081, x + 0.3, 1.05, z + 0.085, c, false, 0.7);
        }
        for (let i = 0; i < 9; i++) { const rr = 0.15 + (i % 3) * 0.08; cyl(0.8 + (i * 0.61) % 4.6, 2.4 + ((i * 1.7) % 2.2), rr, 0.022, 0.03, [0xff3a3a, 0x3a8aff, 0xffd23a, 0x3ad06a, 0xd03aff][i % 5], false, 0.6); }
        for (let i = 0; i < 4; i++) cyl(0.5 + i * 0.35, 4.4, 0.1, 0, 0.18, [0xff3a3a, 0x3a8aff, 0xffd23a, 0x3ad06a][i], true, 0.5);
        break;
      case 'music':
        b(0.4, 0, 0.2, 2.4, 0.7, 0.8, 0x15151a, true); // piano
        b(0.45, 0.7, 0.45, 2.35, 0.73, 0.8, 0xffffff, false, 0.5);
        for (let n = 0; n < 14; n++) if (n % 7 !== 2 && n % 7 !== 6) b(0.55 + n * 0.13, 0.73, 0.45, 0.62 + n * 0.13, 0.76, 0.65, 0x15151a);
        b(0.4, 0.7, 0.2, 2.4, 1.3, 0.3, 0x15151a);
        b(1.0, 0, 1.0, 1.8, 0.35, 1.3, 0x3a2a20, true); // bench
        cyl(4.6, 1.3, 0.45, 0, 0.45, 0xd03a3a, true, 0.4); // drum
        cyl(4.6, 1.3, 0.46, 0.45, 0.47, 0xf8f8f8, false, 0.5);
        cyl(5.3, 2.0, 0.28, 0, 0.6, 0xd03a3a, true, 0.4);
        cyl(3.9, 2.0, 0.3, 0.9, 0.92, 0xffd24a, false, 0.7); // cymbal
        cyl(3.9, 2.0, 0.02, 0, 0.9, 0x9a9aa4);
        break;
      case 'garden':
        for (let i = 0; i < 6; i++) {
          const x = 0.5 + (i % 3) * 2.4, z = i < 3 ? 0.5 : 4.4;
          cyl(x, z, 0.25, 0, 0.35, 0xc0603a, true);
          for (let f = 0; f < 3; f++) { cyl(x + (f - 1) * 0.1, z, 0.012, 0.35, 0.8 + f * 0.1, 0x3a8a2a); const m = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), col([0xff5a8a, 0xffd24a, 0xffffff, 0xb05aff][(i + f) % 4], 0.6)); m.position.copy(C).add(new THREE.Vector3(x + (f - 1) * 0.1, 0.82 + f * 0.1, z)); group.add(m); }
        }
        cyl(3.6, 2.5, 0.9, 0.0, 0.05, 0x3a8adf, false, 0.6); // pond
        cyl(3.6, 2.5, 1.0, 0.0, 0.035, 0x8a8a80, false, 0.3);
        b(1.0, 0, 2.2, 1.9, 0.3, 2.6, 0x9a6b3e, true); // bench
        break;
      case 'disco':
        // The floor squares light up (handled in update via userData.disco)
        for (let x = 0; x < 4; x++) for (let z = 0; z < 3; z++) {
          const m = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.02, 0.9), new THREE.MeshStandardMaterial({ color: 0x15151c, emissive: 0xff4fa8, emissiveIntensity: 1, roughness: 0.4 }));
          m.position.copy(C).add(new THREE.Vector3(1.2 + x, 0.03, 1.2 + z));
          m.userData.disco = true;
          group.add(m);
        }
        b(0.3, 0, 0.2, 1.3, 0.9, 0.7, 0x22222a, true); b(4.7, 0, 0.2, 5.7, 0.9, 0.7, 0x22222a, true); // speakers
        cyl(0.8, 0.71, 0.3, 0.3, 0.32, 0x55555f); cyl(5.2, 0.71, 0.3, 0.3, 0.32, 0x55555f);
        if (!r.items.includes('discoball')) this.discoBall(group, C.clone().add(new THREE.Vector3(3, CEIL - 0.45, 2.5)));
        break;
    }
    // Shops and the lounge
    const counter = (color: number, top: number) => { b(0.4, 0, 0.35, 5.6, 0.55, 1.05, color, true, 0.3); b(0.35, 0.55, 0.3, 5.65, 0.6, 1.1, top, true, 0.35); };
    switch (r.type) {
      case 'lounge':
        couch(1.5, 0.25, 3, 1);
        b(2.3, 0, 1.6, 3.7, 0.3, 2.3, 0x8a5d33, true); // coffee table
        cyl(2.7, 1.95, 0.1, 0.3, 0.4, 0xffffff, false, 0.4); ball(3.3, 0.36, 1.95, 0.08, 0xff5a3a, 0.5);
        b(1.9, 0, 4.5, 4.1, 0.4, 4.85, 0x3a2a20, true); b(2.0, 0.4, 4.78, 4.0, 1.5, 4.84, 0x111118); b(2.05, 0.45, 4.775, 3.95, 1.45, 4.78, 0x5ac8ff, false, 1.4);
        cyl(5.4, 0.6, 0.22, 0, 0.35, 0xc0603a, true); for (let i = 0; i < 4; i++) ball(5.4 + Math.cos(i * 1.6) * 0.1, 0.55 + i * 0.1, 0.6 + Math.sin(i * 1.6) * 0.1, 0.2, 0x3f9a3a, 0.3, 1.3);
        break;
      case 'sushi':
        counter(0x6a4424, 0x2a2a30);
        for (let i = 0; i < 9; i++) { // plates on the belt
          const x = 0.7 + i * 0.58;
          cyl(x, 0.7, 0.16, 0.6, 0.63, [0xd83a3a, 0x3a8adf, 0xf0c020][i % 3], false, 0.5);
          cyl(x, 0.7, 0.07, 0.63, 0.72, 0xffffff, false, 0.5);
          cyl(x, 0.7, 0.072, 0.7, 0.73, [0xff7a5a, 0xffb090, 0x3a5a2a][i % 3], false, 0.5);
        }
        for (const x of [1.0, 2.0, 4.0, 5.0]) { cyl(x, 1.6, 0.2, 0.36, 0.42, 0xd83a3a, true); cyl(x, 1.6, 0.04, 0, 0.36, 0x2a2a30); }
        for (const x of [1.2, 3, 4.8]) { ball(x, 2.2, 2.5, 0.22, 0xff4a3a, 1.2, 1.3); }
        info.job = C.clone().add(new THREE.Vector3(3, 0, 1.7));
        break;
      case 'tacos':
        counter(0xe06a20, 0xf0e0c0);
        b(1.2, 0.6, 0.4, 2.6, 0.66, 0.95, 0x22222a); for (let i = 0; i < 5; i++) b(1.25 + i * 0.27, 0.66, 0.45, 1.33 + i * 0.27, 0.67, 0.9, 0xff6a20, false, 1.2); // grill
        for (const [x, c] of [[3.4, 0xd82a2a], [3.6, 0x3ab04a], [3.8, 0xffd040]] as const) cyl(x, 0.6, 0.06, 0.6, 0.9, c, false, 0.6);
        b(4.3, 0.6, 0.45, 5.3, 0.7, 0.95, 0xffe8b0, false, 0.5); // tortillas
        cyl(0.45, 4.45, 0.2, 0, 0.3, 0xc0603a, true); cyl(0.45, 4.45, 0.1, 0.3, 0.85, 0x4a9a3a, false, 0.35); // cactus
        for (let i = 0; i < 12; i++) b(0.3 + i * 0.45, 2.3, 0.15, 0.6 + i * 0.45, 2.45, 0.17, [0xff4a6a, 0x40c0ff, 0xffd040, 0x60d060][i % 4], false, 0.6); // bunting
        for (const x of [1.5, 4.5]) { cyl(x, 3.2, 0.45, 0.4, 0.45, 0xffd040, true); cyl(x, 3.2, 0.05, 0, 0.4, 0x55555f, true); }
        info.job = C.clone().add(new THREE.Vector3(3, 0, 1.7));
        break;
      case 'icecream':
        counter(0xffffff, 0xff8ac0);
        for (let i = 0; i < 7; i++) cyl(0.9 + i * 0.7, 0.7, 0.2, 0.6, 0.7, [0xfff0d0, 0x7a4a2a, 0xff9ac0, 0x9ae0a0, 0xffe080, 0xb0a0ff, 0xffffff][i], false, 0.55);
        k.box(0.5, 0.6, 0.35, 5.5, 0.85, 1.05, new THREE.MeshStandardMaterial({ color: 0xd8f0ff, transparent: true, opacity: 0.3, emissive: 0x8ab0d0, emissiveIntensity: 0.4 }), { collide: false });
        for (const x of [1.5, 4.5]) { cyl(x, 3.3, 0.45, 0.4, 0.45, 0xffffff, true, 0.4); cyl(x, 3.3, 0.04, 0, 1.4, 0xcccccc); const u = new THREE.Mesh(new THREE.ConeGeometry(0.7, 0.3, 12), col(x < 3 ? 0xff8ac0 : 0x7ad0ff, 0.45)); u.position.copy(C).add(new THREE.Vector3(x, 1.5, 3.3)); group.add(u); }
        info.job = C.clone().add(new THREE.Vector3(3, 0, 1.7));
        break;
      case 'pizza':
        b(4.2, 0, 0.15, 5.8, 1.4, 1.2, 0xa0442a, true); // brick oven
        b(4.6, 0.3, 1.19, 5.4, 0.9, 1.21, 0x1a0a05); b(4.7, 0.35, 1.18, 5.3, 0.6, 1.19, 0xff6a20, false, 1.5);
        b(0.4, 0, 0.35, 3.9, 0.55, 1.05, 0xf4efe2, true, 0.3); b(0.35, 0.55, 0.3, 3.95, 0.6, 1.1, 0x5a5a62, true);
        cyl(1.4, 0.7, 0.35, 0.6, 0.63, 0xffd890, false, 0.45); cyl(1.4, 0.7, 0.3, 0.63, 0.64, 0xd83a2a, false, 0.5);
        for (const x of [1.6, 4.4]) { b(x - 0.5, 0.42, 2.8, x + 0.5, 0.46, 3.6, 0xffffff, true, 0.4); for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) if ((i + j) % 2) b(x - 0.5 + i * 0.25, 0.461, 2.8 + j * 0.267, x - 0.25 + i * 0.25, 0.465, 3.067 + j * 0.267, 0xd83a2a, false, 0.4); cyl(x, 3.2, 0.06, 0, 0.42, 0x55555f, true); }
        info.job = C.clone().add(new THREE.Vector3(2.2, 0, 1.7));
        break;
      case 'arcadehall':
        for (let i = 0; i < 5; i++) {
          const x = 0.5 + i * 1.05;
          const c = [0x7a3ad0, 0xd03a7a, 0x3a7ad0, 0x3ad07a, 0xd0a03a][i];
          b(x, 0, 0.2, x + 0.8, 1.5, 0.75, c, true, 0.35);
          b(x + 0.08, 0.85, 0.751, x + 0.72, 1.35, 0.76, [0x3affd0, 0xff3ad0, 0xffd03a, 0x3ad0ff, 0xff6a3a][i], false, 1.8);
          b(x + 0.05, 0.65, 0.75, x + 0.75, 0.72, 0.95, 0x22222a, true);
        }
        b(0.12, 2.3, 0.12, 5.88, 2.34, 0.16, 0xff3ad0, false, 2.2);
        info.computer = C.clone().add(new THREE.Vector3(3, 0, 1.35));
        break;
      case 'pool': {
        b(0.5, 0.0, 0.5, 5.5, 0.06, 3.9, 0xe8f4f8, false, 0.4); // tile rim
        const water = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.02, 3.0), new THREE.MeshStandardMaterial({ color: 0x3ab0ff, emissive: 0x2a90e0, emissiveIntensity: 0.6, transparent: true, opacity: 0.85, roughness: 0.05 }));
        water.position.copy(C).add(new THREE.Vector3(3, 0.07, 2.2));
        water.userData.disco = false;
        group.add(water);
        for (const [x, z, c] of [[1.6, 1.4, 0xff5a5a], [4.2, 2.8, 0xffd040], [2.8, 3.2, 0x5ad07a]] as const) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.1, 8, 20), col(c, 0.5)); t.rotation.x = Math.PI / 2; t.position.copy(C).add(new THREE.Vector3(x, 0.12, z)); t.userData.spin = true; group.add(t); }
        // Bouncy diving board
        b(2.6, 0.0, 3.9, 3.4, 0.25, 4.1, 0xb0b0b8, true);
        k.box(2.6, 0.25, 3.0, 3.4, 0.33, 4.4, col(0x3a8adf, 0.4), { collide: false });
        k.colliders.push({ kind: 'box', minX: C.x + 2.6, maxX: C.x + 3.4, minZ: C.z + 3.0, maxZ: C.z + 4.4, minY: C.y + 0.25, maxY: C.y + 0.33, surface: 'wood', tag: 'bouncy:beanbag' });
        for (const x of [0.6, 5.0]) { b(x, 0, 4.2, x + 0.4, 0.2, 4.85, 0xffffff, true, 0.4); b(x, 0.2, 4.7, x + 0.4, 0.5, 4.85, 0xffffff, false, 0.4); }
        break;
      }
      case 'cinema': {
        const screen = new THREE.Mesh(new THREE.BoxGeometry(4.8, 1.6, 0.02), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x88aaff, emissiveIntensity: 1 }));
        screen.position.copy(C).add(new THREE.Vector3(3, 1.4, 0.13));
        screen.userData.disco = true;
        group.add(screen);
        b(0.4, 0.5, 0.11, 0.6, 2.3, 0.2, 0x8a1a2a, false, 0.3); b(5.4, 0.5, 0.11, 5.6, 2.3, 0.2, 0x8a1a2a, false, 0.3);
        for (const [z, y] of [[2.0, 0], [2.9, 0.15], [3.8, 0.3]] as const) {
          if (y > 0) b(0.2, 0, z - 0.35, 5.8, y, z + 0.45, 0x3a1a20, true, 0.2);
          for (const x of [0.5, 1.2, 1.9, 3.7, 4.4, 5.1]) { b(x - 0.28, y, z - 0.25, x + 0.28, y + 0.25, z + 0.25, 0xc02a3a, true, 0.35); b(x - 0.28, y + 0.25, z + 0.15, x + 0.28, y + 0.65, z + 0.25, 0xc02a3a, false, 0.35); }
        }
        b(5.0, 0, 4.3, 5.7, 0.8, 4.85, 0xd82a2a, true, 0.4); for (let i = 0; i < 6; i++) ball(5.15 + (i % 3) * 0.2, 0.85, 4.45 + Math.floor(i / 3) * 0.2, 0.08, 0xfff4c0, 0.6);
        break;
      }
      default: break;
    }
    // Things you've bought for this room
    for (const id of r.items) {
      switch (id) {
        case 'rug': cyl(3, 2.9, 1.0, 0.022, 0.034, 0xe08a3a, false, 0.35); cyl(3, 2.9, 0.7, 0.034, 0.038, 0xf4c06a, false, 0.35); break;
        case 'plant': cyl(0.45, 4.45, 0.2, 0, 0.32, 0xc0603a, true); for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), col(0x3f9a3a, 0.3)); m.position.copy(C).add(new THREE.Vector3(0.45 + Math.cos(i * 1.3) * 0.12, 0.5 + i * 0.08, 4.45 + Math.sin(i * 1.3) * 0.12)); m.scale.y = 1.4; group.add(m); } break;
        case 'lamp': cyl(5.5, 4.45, 0.15, 0, 0.04, 0x55555f, true); cyl(5.5, 4.45, 0.025, 0, 1.3, 0x55555f); cyl(5.5, 4.45, 0.22, 1.25, 1.5, 0xfff0b0, false, 1.5); break;
        case 'poster': b(0.106, 1.0, 2.8, 0.12, 1.9, 3.9, 0xffd24a, false, 0.6); b(0.121, 1.2, 3.1, 0.125, 1.7, 3.6, 0x6a3a10, false, 0.5); break;
        case 'bookshelf': b(5.5, 0, 1.6, 5.9, 1.4, 3.0, 0x6a4424, true); for (let n = 0; n < 8; n++) b(5.45, 0.1 + (n % 2) * 0.65, 1.7 + (n >> 1) * 0.32, 5.5, 0.55 + (n % 2) * 0.65, 1.95 + (n >> 1) * 0.32, [0xc0392b, 0x2e86c1, 0x27ae60, 0xf1c40f][n % 4], false, 0.4); break;
        case 'beanbag': { const m = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), col(0x3ab0ff, 0.35)); m.scale.y = 0.55; m.position.copy(C).add(new THREE.Vector3(1.0, 0.2, 3.3)); group.add(m); k.colliders.push({ kind: 'cyl', x: C.x + 1, z: C.z + 3.3, r: 0.38, minY: C.y, maxY: C.y + 0.3, surface: 'fungus', tag: 'bouncy:beanbag' }); break; }
        case 'fishtank': b(0.12, 0, 1.8, 0.62, 0.5, 2.7, 0x6a4424, true); b(0.14, 0.5, 1.82, 0.6, 1.05, 2.68, 0x5ad0ff, true, 0.9); for (let n = 0; n < 3; n++) { const f = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), col(0xff8a2a, 0.8)); f.scale.x = 1.6; f.position.copy(C).add(new THREE.Vector3(0.38, 0.65 + n * 0.12, 2.0 + n * 0.25)); f.userData.fish = n; group.add(f); } break;
        case 'tv': b(4.1, 0, 4.55, 5.3, 0.45, 4.85, 0x3a2a20, true); b(4.15, 0.45, 4.78, 5.25, 1.15, 4.84, 0x111118); b(4.2, 0.5, 4.775, 5.2, 1.1, 4.78, 0x5aff8a, false, 1.4); break;
        case 'trophy': b(1.2, 0, 4.25, 1.6, 0.5, 4.65, 0xf4efe2, true); cyl(1.4, 4.45, 0.1, 0.5, 0.75, 0xffc83a, false, 0.9); cyl(1.4, 4.45, 0.16, 0.75, 0.82, 0xffc83a, false, 0.9); break;
        case 'arcade': b(4.6, 0, 3.0, 5.4, 1.5, 3.5, 0x5a2a9a, true); b(4.65, 0.85, 2.99, 5.35, 1.35, 3.0, 0x3affd0, false, 1.8); b(4.7, 0.65, 2.9, 5.3, 0.75, 3.0, 0x222228); break;
        case 'discoball': this.discoBall(group, C.clone().add(new THREE.Vector3(3, CEIL - 0.45, 2.5))); break;
        case 'couch': if (r.type !== 'lounge') couch(1.6, 4.05, 2.8, -1); break;
        case 'balloons': for (let n = 0; n < 5; n++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), col([0xff3a5a, 0x3a8aff, 0xffd23a, 0x3ad06a, 0xd03aff][n], 0.5)); m.scale.y = 1.2; m.position.copy(C).add(new THREE.Vector3(5.2 + Math.cos(n * 1.3) * 0.2, 1.6 + (n % 3) * 0.2, 0.6 + Math.sin(n * 1.3) * 0.2)); m.userData.spin = true; group.add(m); } break;
      }
    }
  }

  private discoBall(group: THREE.Group, at: THREE.Vector3): void {
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.15, emissive: 0x8888aa, emissiveIntensity: 0.6, flatShading: true }));
    ball.position.copy(at);
    ball.userData.spin = true;
    const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.4, 4), col(0x888888));
    wire.position.copy(at).add(new THREE.Vector3(0, 0.35, 0));
    group.add(ball, wire);
  }

  // ---- Where is the player? ----

  /** Which room they're in (or -1 in the hallway / outside). */
  roomAt(p: THREE.Vector3): number {
    const lx = p.x - TREELANDS.x, lz = p.z - TREELANDS.z, s = Math.floor((p.y - TREELANDS.y + 0.3) / SH);
    if (lx < 0 || lx > W || lz < 0 || lz > ROOM_D || s < 0) return -1;
    const i = s * 2 + (lx < 6 ? 0 : 1);
    return i < this.rooms.length ? i : -1;
  }

  insideHouse(p: THREE.Vector3): boolean {
    const lx = p.x - TREELANDS.x, lz = p.z - TREELANDS.z;
    if (p.y < TREELANDS.y - 0.5) return false;
    if (lx > 0 && lx < W && lz > 0 && lz < D) return true;
    return this.state.shops.some((sh) => { const [px, pz] = PLOTS[sh.plot]; return lx > px && lx < px + 6 && lz > pz && lz < pz + ROOM_D; });
  }

  private near(a: THREE.Vector3 | null, p: THREE.Vector3, r: number): boolean {
    return !!a && Math.hypot(a.x - p.x, a.z - p.z) < r && Math.abs(a.y - p.y) < 0.8;
  }

  /** Room ref whose paint pot you're at, or -1. */
  designNear(p: THREE.Vector3): number {
    return [...this.rooms, ...this.shops].find((r) => this.near(r.design, p, 0.75))?.ref ?? -1;
  }

  /** An empty plot's "for sale" sign, or -1. */
  plotNear(p: THREE.Vector3): number {
    return PLOTS.findIndex(([px, pz], i) => !this.state.shops.some((sh) => sh.plot === i) && this.near(TREELANDS.clone().add(new THREE.Vector3(px + 3, 0, pz + 5.6)), p, 1.0));
  }

  /** At a shop counter? Returns the shop's type. */
  jobNear(p: THREE.Vector3): RoomType | null {
    const r = this.shops.find((x) => this.near(x.job, p, 0.8));
    return r ? roomByRef(this.state, r.ref)!.type : null;
  }

  computerNear(p: THREE.Vector3): boolean {
    return [...this.rooms, ...this.shops].some((r) => this.near(r.computer, p, 0.85));
  }

  fridgeNear(p: THREE.Vector3): boolean {
    return this.rooms.some((r) => this.near(r.fridge, p, 0.85));
  }

  bedNear(p: THREE.Vector3): boolean {
    return this.rooms.some((r) => this.near(r.bed, p, 0.9));
  }

  exitNear(p: THREE.Vector3): boolean {
    return this.near(this.exitDoor, p, 0.9);
  }

  update(dt: number, player: THREE.Vector3): void {
    this.t += dt;
    for (const o of this.spinners) o.rotation.y += dt * 1.2;
    for (let i = 0; i < this.disco.length; i++) {
      const h = (this.t * 0.4 + i * 0.137) % 1;
      this.disco[i].emissive.setHSL(h, 1, 0.45);
      this.disco[i].emissiveIntensity = 0.25 + 1.1 * Math.max(0, Math.sin(this.t * 6 + i * 1.7));
    }
    // A warm light that follows you indoors (rooms are otherwise lit by their own glow)
    const inside = this.insideHouse(player);
    this.light.intensity += ((inside ? 2.4 : 0) - this.light.intensity) * Math.min(1, dt * 4);
    this.light.position.set(player.x, player.y + 1.6, player.z);
  }
}
