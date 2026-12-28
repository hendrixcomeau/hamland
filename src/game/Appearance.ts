import { randomHamsterName } from './Names';
import { FOOT_IDS } from '../combat/weapons';

/** How many colour slots every gun has (1 = its biggest part … 5 = its smallest details). */
export const GUN_COLOR_SLOTS = 5;
/** One gun's look: a style plus its part colours. */
export interface GunLook { skin: GunSkin; colors: number[] }

/** Everything about how a hamster looks. Serializable — it is sent to peers in the player profile. */
export type CoatPattern = 'solid' | 'banded' | 'pied' | 'stripe' | 'agouti';
export type EyeColor = 'black' | 'ruby' | 'garnet';
export type FurLength = 'short' | 'long';
export type BodySize = 'dwarf' | 'standard' | 'chonky';
export const ACCESSORIES = ['none', 'daisy', 'acorn', 'scarf', 'bow', 'glasses', 'bowtie', 'cape', 'chain', 'headphones', 'lights', 'jingle', 'rudolph', 'candycane', 'shades', 'hearts', 'monocle', 'pearls', 'wings'] as const;
export type Accessory = (typeof ACCESSORIES)[number];
export const HATS = ['none', 'tophat', 'crown', 'party', 'cowboy', 'beanie', 'wizard', 'propeller', 'viking', 'halo', 'santa', 'elf', 'antlers', 'chef', 'pirate', 'flowers', 'cap', 'bunny'] as const;
export type Hat = (typeof HATS)[number];
/** Round = the classic hamster. Dancer = taller and slimmer with long noodle arms and legs, made for busting moves. */
export type BodyBuild = 'round' | 'dancer';
export const GUN_SKINS = ['stock', 'paint', 'chrome', 'gold', 'neon', 'rainbow', 'toy', 'ice', 'camo', 'galaxy', 'lava', 'candy', 'wood'] as const;
export type GunSkin = (typeof GUN_SKINS)[number];
/** Where the weapon is carried: the back turret harness, a shoulder mount, held in the paws, or on top of the head. */
export type GunGrip = 'back' | 'shoulder' | 'paws' | 'head';
export const GUN_GRIPS = ['back', 'shoulder', 'paws', 'head'] as const;
export type GliderStyle = 'para' | 'plane';

export interface HamsterAppearance {
  name: string;
  fur: number;
  belly: number;
  /** Secondary color: patches (pied), dorsal stripe (stripe), saddle shading otherwise. */
  patch: number;
  pattern: CoatPattern;
  eyes: EyeColor;
  furLength: FurLength;
  size: BodySize;
  /** Everything you're wearing besides the hat (any number of them at once; never 'none'). */
  accessories: Accessory[];
  /** Default accessory colour (and your Battle Ball's accent). */
  accessoryColor: number;
  /** Each accessory's own colour (falls back to accessoryColor). */
  accessoryColors: Partial<Record<Accessory, number>>;
  build: BodyBuild;
  hat: Hat;
  hatColor: number;
  gunSkin: GunSkin;
  /** Gun part colours (GUN_COLOR_SLOTS of them): colour 1 goes on each gun's biggest part, colour 2 the next… */
  gunColors: number[];
  /** Per-weapon looks that override the all-guns style (keyed by weapon id). */
  gunCustom: Record<string, GunLook>;
  /** Golden (legendary) weapons show up gold (true) or keep your paint job (false). */
  showGold: boolean;
  grip: GunGrip;
  /** What opens when you jump in mid-air: the paraglider, or the rat plane (once you've found it). */
  glider: GliderStyle;
}

export interface Preset {
  label: string;
  look: Omit<HamsterAppearance, 'name' | 'accessories' | 'accessoryColor' | 'accessoryColors' | 'build' | 'hat' | 'hatColor' | 'gunSkin' | 'gunColors' | 'gunCustom' | 'showGold' | 'grip' | 'glider'>;
}

export const PRESETS: Record<string, Preset> = {
  golden: { label: 'Golden Syrian', look: { fur: 0xc9853f, belly: 0xf4e9d8, patch: 0x8a5428, pattern: 'solid', eyes: 'black', furLength: 'short', size: 'standard' } },
  teddy: { label: 'Teddy Bear', look: { fur: 0xb98a5c, belly: 0xefe2cc, patch: 0x7a5432, pattern: 'solid', eyes: 'black', furLength: 'long', size: 'chonky' } },
  black: { label: 'Black Bear', look: { fur: 0x2a2522, belly: 0x3a332e, patch: 0x151210, pattern: 'solid', eyes: 'black', furLength: 'short', size: 'chonky' } },
  panda: { label: 'Panda', look: { fur: 0xf2ede4, belly: 0xf7f3ec, patch: 0x221d1a, pattern: 'pied', eyes: 'black', furLength: 'short', size: 'standard' } },
  banded: { label: 'Banded', look: { fur: 0xb5773d, belly: 0xf6efe2, patch: 0x7d4f26, pattern: 'banded', eyes: 'black', furLength: 'short', size: 'standard' } },
  cinnamon: { label: 'Cinnamon', look: { fur: 0xd0773a, belly: 0xf3dcc0, patch: 0xa7552a, pattern: 'solid', eyes: 'ruby', furLength: 'short', size: 'standard' } },
  winterWhite: { label: 'Winter White', look: { fur: 0x9a9690, belly: 0xf4f2ee, patch: 0x3b3530, pattern: 'stripe', eyes: 'black', furLength: 'short', size: 'dwarf' } },
  robo: { label: 'Roborovski', look: { fur: 0xd2a873, belly: 0xfbf7f0, patch: 0x9c7447, pattern: 'agouti', eyes: 'black', furLength: 'short', size: 'dwarf' } },
  albino: { label: 'Albino', look: { fur: 0xf8f5ef, belly: 0xffffff, patch: 0xe6e0d6, pattern: 'solid', eyes: 'ruby', furLength: 'long', size: 'standard' } },
};

export const DEFAULT_APPEARANCE: HamsterAppearance = {
  name: 'Hammy',
  ...PRESETS.golden.look,
  accessories: [],
  accessoryColor: 0xd9434f,
  accessoryColors: {},
  build: 'round',
  hat: 'none',
  hatColor: 0x3a5fd9,
  gunSkin: 'stock',
  gunColors: [0x2fb7a0, 0xf2c14e, 0x2b2b33, 0xe2524a, 0xf4f0e6],
  gunCustom: {},
  showGold: true,
  grip: 'back',
  glider: 'para',
};

const KEY = 'hamster-sim/appearance/v1';
const oneOf = <T extends string>(v: unknown, opts: readonly T[], d: T): T => (opts.includes(v as T) ? (v as T) : d);
const color = (v: unknown, d: number) => (typeof v === 'number' && v >= 0 && v <= 0xffffff ? Math.floor(v) : d);

/** Validate untrusted input (localStorage or a peer) into a safe appearance. */
export function sanitizeAppearance(raw: unknown): HamsterAppearance {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_APPEARANCE;
  return {
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 20) : d.name,
    fur: color(r.fur, d.fur),
    belly: color(r.belly, d.belly),
    patch: color(r.patch, d.patch),
    pattern: oneOf(r.pattern, ['solid', 'banded', 'pied', 'stripe', 'agouti'] as const, d.pattern),
    eyes: oneOf(r.eyes, ['black', 'ruby', 'garnet'] as const, d.eyes),
    furLength: oneOf(r.furLength, ['short', 'long'] as const, d.furLength),
    size: oneOf(r.size, ['dwarf', 'standard', 'chonky'] as const, d.size),
    accessories: accessoryList(r.accessories, r.accessory),
    accessoryColor: color(r.accessoryColor, d.accessoryColor),
    accessoryColors: accessoryColors(r.accessoryColors),
    build: oneOf(r.build, ['round', 'dancer'] as const, d.build),
    hat: oneOf(r.hat, HATS, d.hat),
    hatColor: color(r.hatColor, d.hatColor),
    gunSkin: oneOf(r.gunSkin, GUN_SKINS, d.gunSkin),
    gunColors: gunColors(r.gunColors, [r.gunColor, r.gunColor2, r.gunColor3]),
    gunCustom: gunCustom(r.gunCustom),
    showGold: typeof r.showGold === 'boolean' ? r.showGold : d.showGold,
    grip: oneOf(r.grip, GUN_GRIPS, d.grip),
    glider: oneOf(r.glider, ['para', 'plane'] as const, d.glider),
  };
}

/** A list of accessories (older saves and peers had a single `accessory`). */
function accessoryList(list: unknown, legacy: unknown): Accessory[] {
  const src = Array.isArray(list) ? list : [legacy];
  const out: Accessory[] = [];
  for (const v of src) if (typeof v === 'string' && v !== 'none' && (ACCESSORIES as readonly string[]).includes(v) && !out.includes(v as Accessory)) out.push(v as Accessory);
  return out;
}

function accessoryColors(v: unknown): Partial<Record<Accessory, number>> {
  const out: Partial<Record<Accessory, number>> = {};
  if (!v || typeof v !== 'object') return out;
  for (const id of ACCESSORIES) {
    const c = (v as Record<string, unknown>)[id];
    if (typeof c === 'number' && c >= 0 && c <= 0xffffff) out[id] = Math.floor(c);
  }
  return out;
}

/** The colour one accessory is worn in. */
export function accessoryColorOf(a: HamsterAppearance, id: Accessory): number {
  return a.accessoryColors[id] ?? a.accessoryColor;
}

function gunColors(v: unknown, legacy: unknown[] = []): number[] {
  const arr = Array.isArray(v) ? v : legacy;
  return DEFAULT_APPEARANCE.gunColors.map((d, i) => color(arr[i], d));
}

function gunCustom(v: unknown): Record<string, GunLook> {
  const out: Record<string, GunLook> = {};
  if (!v || typeof v !== 'object') return out;
  for (const id of FOOT_IDS) {
    const g = (v as Record<string, unknown>)[id] as { skin?: unknown; colors?: unknown } | undefined;
    if (!g || typeof g !== 'object') continue;
    out[id] = { skin: oneOf(g.skin, GUN_SKINS, 'stock'), colors: gunColors(g.colors) };
  }
  return out;
}

/** The look a particular weapon wears: its own custom look, or the all-guns style. */
export function gunLookFor(a: HamsterAppearance, id: string): GunLook {
  return a.gunCustom[id] ?? { skin: a.gunSkin, colors: a.gunColors };
}

export function loadAppearance(): HamsterAppearance {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const a = sanitizeAppearance(JSON.parse(raw));
      // Old saves kept the shared default name: give them their own
      if (a.name === DEFAULT_APPEARANCE.name) { a.name = randomHamsterName(); saveAppearance(a); }
      return a;
    }
  } catch {
    /* ignore */
  }
  // First time playing: a random name of your own (saved, so it sticks)
  const a = { ...DEFAULT_APPEARANCE, name: randomHamsterName() };
  saveAppearance(a);
  return a;
}

export function saveAppearance(a: HamsterAppearance): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(a));
  } catch {
    /* ignore */
  }
}

/** Found the rat plane in the castle? (Kept per browser, like the appearance.) */
export const RAT_PLANE_KEY = 'hamster-sim/rat-plane';
export const hasRatPlane = (): boolean => { try { return localStorage.getItem(RAT_PLANE_KEY) === '1'; } catch { return false; } };
