import { LOOT_IDS as FOOT_IDS, type FootWeaponId } from '../combat/weapons';

/**
 * Loot rules: rarity tiers, weighted rolls with a pity timer, and what each
 * tier can contain. Kept as pure data/functions so a host can roll loot
 * authoritatively in multiplayer and broadcast the result.
 */
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
export const RARITIES: Rarity[] = ['common', 'rare', 'epic', 'legendary'];

export const RARITY: Record<Rarity, { label: string; color: number; css: string; weight: number; items: [number, number] }> = {
  common: { label: 'Common', color: 0xd9dee6, css: '#d9dee6', weight: 62, items: [2, 3] },
  rare: { label: 'Rare', color: 0x3d9bff, css: '#4da6ff', weight: 27, items: [3, 3] },
  epic: { label: 'Epic', color: 0xb05cff, css: '#c07aff', weight: 9, items: [3, 4] },
  legendary: { label: 'Legendary', color: 0xffb020, css: '#ffc040', weight: 2, items: [4, 5] },
};

export type PowerUpId = 'rapid' | 'damage' | 'bottomless';
export const POWERUPS: Record<PowerUpId, { name: string; icon: string; color: number; secs: number; desc: string }> = {
  rapid: { name: 'Rapid Fire', icon: '⚡', color: 0xffe04a, secs: 20, desc: 'Fire rate ×2' },
  damage: { name: 'Double Damage', icon: '💥', color: 0xff4a3a, secs: 20, desc: 'Your shots hit twice as hard' },
  bottomless: { name: 'Bottomless Pouch', icon: '♾️', color: 0x4ae0ff, secs: 15, desc: 'No ammo use, no overheating' },
};

export type LootItem =
  | { kind: 'ammo'; weapon: FootWeaponId; rarity: Rarity }
  | { kind: 'weapon'; weapon: FootWeaponId; rarity: Rarity }
  | { kind: 'golden'; weapon: FootWeaponId; rarity: Rarity }
  | { kind: 'health'; amount: number; rarity: Rarity }
  | { kind: 'shield'; amount: number; rarity: Rarity }
  | { kind: 'seeds'; n: number; rarity: Rarity }
  | { kind: 'powerup'; id: PowerUpId; rarity: Rarity }
  | { kind: 'trinket'; rarity: Rarity }
  | { kind: 'gem'; gem: GemId; rarity: Rarity }
  | { kind: 'cave'; id: CaveItemId; rarity: Rarity };

/** Gems from the Deep Caverns: carried home, they're worth seeds in your stash. */
export type GemId = 'amethyst' | 'ruby' | 'sapphire' | 'emerald' | 'diamond';
export const GEMS: Record<GemId, { name: string; color: number; value: number }> = {
  amethyst: { name: 'Amethyst', color: 0xb070ff, value: 15 },
  ruby: { name: 'Ruby', color: 0xff3050, value: 25 },
  sapphire: { name: 'Sapphire', color: 0x3070ff, value: 30 },
  emerald: { name: 'Emerald', color: 0x30e070, value: 40 },
  diamond: { name: 'Diamond', color: 0xe0f8ff, value: 100 },
};

/** Unique gear and consumables found only in crystal geodes underground. */
export type CaveItemId = 'glowsticks' | 'tonic' | 'headlamp' | 'claws' | 'echo' | 'springs' | 'heart';
export const CAVE_ITEMS: Record<CaveItemId, { name: string; icon: string; desc: string; permanent: boolean }> = {
  glowsticks: { name: 'Glowsticks ×4', icon: '🧪', desc: 'Z: throw one. Lights the dark, and curious rats wander over to look', permanent: false },
  tonic: { name: 'Glowcap Tonic', icon: '🍄', desc: 'Night vision for 90 seconds', permanent: false },
  headlamp: { name: 'Spelunker Headlamp', icon: '🔦', desc: 'A strong forward beam (L to switch it off and sneak)', permanent: true },
  claws: { name: 'Mole Claws', icon: '⛏️', desc: 'Dig, mine and tunnel through rubble 3× faster', permanent: true },
  echo: { name: 'Echo Crystal', icon: '🔮', desc: 'V squeak-sonar reaches twice as far, recharges faster and finds geodes', permanent: true },
  springs: { name: 'Cricket-Leg Springs', icon: '🦗', desc: 'Jump 35% higher', permanent: true },
  heart: { name: 'Crystal Heart', icon: '💖', desc: '+25 max health, forever', permanent: true },
};
export const MAX_HEARTS = 4;

export interface LootContext {
  owned: readonly FootWeaponId[];
  golden: readonly FootWeaponId[];
  hasUnfoundTrinkets: boolean;
  /** Multiplies seed bags/drops (grows with how many rats you've defeated). */
  seedMul?: number;
  /** Cave gear already owned and Crystal Hearts eaten (for geode rolls). */
  caveOwned?: readonly CaveItemId[];
  hearts?: number;
}

/** What's inside a crystal geode (underground loot box). */
export function rollGeode(rarity: Rarity, ctx: LootContext, rng: () => number = Math.random): LootItem[] {
  const out: LootItem[] = [];
  const owned = ctx.caveOwned ?? [];
  const gear = (['headlamp', 'claws', 'echo', 'springs'] as CaveItemId[]).filter((g) => !owned.includes(g));
  const canHeart = (ctx.hearts ?? 0) < MAX_HEARTS;
  const tier = RARITIES.indexOf(rarity);
  // Headline: a piece of permanent gear you don't have yet
  if (gear.length && (tier >= 2 || rng() < 0.6)) out.push({ kind: 'cave', id: pick(gear, rng), rarity: tier >= 2 ? rarity : 'epic' });
  else if (canHeart && tier >= 2) out.push({ kind: 'cave', id: 'heart', rarity });
  else out.push({ kind: 'cave', id: 'tonic', rarity: 'rare' });
  if (tier >= 3 && canHeart && !out.some((i) => i.kind === 'cave' && i.id === 'heart')) out.push({ kind: 'cave', id: 'heart', rarity });
  // Gems
  const gems: GemId[] = ['amethyst', 'amethyst', 'ruby', 'ruby', 'sapphire', 'emerald'];
  const nGems = 1 + tier + Math.floor(rng() * 2);
  for (let i = 0; i < nGems; i++) out.push({ kind: 'gem', gem: pick(gems, rng), rarity: 'rare' });
  if (tier >= 3 || (tier === 2 && rng() < 0.35)) out.push({ kind: 'gem', gem: 'diamond', rarity: 'legendary' });
  out.push({ kind: 'cave', id: 'glowsticks', rarity: 'common' });
  if (rng() < 0.4) out.push({ kind: 'cave', id: 'tonic', rarity: 'rare' });
  const [sLo, sHi] = ([[15, 20], [20, 30], [30, 45], [60, 90]] as [number, number][])[tier];
  out.push({ kind: 'seeds', n: Math.round((sLo + Math.floor(rng() * (sHi - sLo + 1))) * (ctx.seedMul ?? 1)), rarity });
  return out;
}

/** The Dark Rat's Shadow Chest: the Void Orb the first time, then a hoard. */
export function rollShadow(ctx: LootContext, rng: () => number = Math.random): LootItem[] {
  const out: LootItem[] = [];
  if (!ctx.owned.includes('void')) out.push({ kind: 'weapon', weapon: 'void', rarity: 'legendary' });
  else out.push({ kind: 'ammo', weapon: 'void', rarity: 'legendary' });
  const notGolden = ctx.owned.filter((w) => FOOT_IDS.includes(w) && !ctx.golden.includes(w));
  if (notGolden.length) out.push({ kind: 'golden', weapon: pick(notGolden, rng), rarity: 'legendary' });
  const powerups = Object.keys(POWERUPS) as PowerUpId[];
  out.push({ kind: 'powerup', id: pick(powerups, rng), rarity: 'epic' });
  out.push({ kind: 'powerup', id: pick(powerups, rng), rarity: 'epic' });
  out.push({ kind: 'shield', amount: 100, rarity: 'epic' });
  out.push({ kind: 'health', amount: 100, rarity: 'rare' });
  if (ctx.hasUnfoundTrinkets) out.push({ kind: 'trinket', rarity: 'legendary' });
  out.push({ kind: 'gem', gem: 'diamond', rarity: 'legendary' });
  out.push({ kind: 'gem', gem: 'emerald', rarity: 'epic' });
  out.push({ kind: 'seeds', n: Math.round((180 + Math.floor(rng() * 80)) * (ctx.seedMul ?? 1)), rarity: 'legendary' });
  return out;
}

/** Tracks opens since the last Epic+/Legendary so bad luck can't last forever. */
export class LootPity {
  sinceEpic = 0;
  sinceLegendary = 0;

  roll(rng: () => number = Math.random, minimum: Rarity = 'common'): Rarity {
    let r: Rarity;
    if (this.sinceLegendary >= 14) r = 'legendary';
    else if (this.sinceEpic >= 5) r = 'epic';
    else {
      // Soft pity: each dry open nudges the odds up
      const w = { ...Object.fromEntries(RARITIES.map((k) => [k, RARITY[k].weight])) } as Record<Rarity, number>;
      w.epic += this.sinceEpic * 2;
      w.legendary += this.sinceLegendary * 0.6;
      const total = RARITIES.reduce((a, k) => a + w[k], 0);
      let x = rng() * total;
      r = 'common';
      for (const k of RARITIES) { x -= w[k]; if (x <= 0) { r = k; break; } }
    }
    if (RARITIES.indexOf(r) < RARITIES.indexOf(minimum)) r = minimum;
    this.note(r);
    return r;
  }

  note(r: Rarity): void {
    this.sinceEpic = r === 'epic' || r === 'legendary' ? 0 : this.sinceEpic + 1;
    this.sinceLegendary = r === 'legendary' ? 0 : this.sinceLegendary + 1;
  }
}

const pick = <T,>(a: readonly T[], rng: () => number): T => a[Math.floor(rng() * a.length) % a.length];

/** What's inside a box of the given rarity. Every box has at least one "headline" item. */
export function rollContents(rarity: Rarity, ctx: LootContext, rng: () => number = Math.random): LootItem[] {
  const out: LootItem[] = [];
  const [lo, hi] = RARITY[rarity].items;
  const n = lo + Math.floor(rng() * (hi - lo + 1));
  const unowned = FOOT_IDS.filter((w) => !ctx.owned.includes(w));
  const ownedL = ctx.owned.filter((w) => FOOT_IDS.includes(w));
  const notGolden = ctx.owned.filter((w) => FOOT_IDS.includes(w) && !ctx.golden.includes(w));
  const powerups = Object.keys(POWERUPS) as PowerUpId[];

  // Headline item by tier
  switch (rarity) {
    case 'common':
      out.push(ownedL.length ? { kind: 'ammo', weapon: pick(ownedL, rng), rarity } : { kind: 'weapon', weapon: pick(FOOT_IDS, rng), rarity });
      break;
    case 'rare':
      out.push(unowned.length && rng() < 0.6 ? { kind: 'weapon', weapon: pick(unowned, rng), rarity } : { kind: 'shield', amount: 50, rarity });
      break;
    case 'epic':
      out.push({ kind: 'powerup', id: pick(powerups, rng), rarity });
      if (unowned.length) out.push({ kind: 'weapon', weapon: pick(unowned, rng), rarity });
      break;
    case 'legendary': {
      const g = notGolden.length ? pick(notGolden, rng) : pick(FOOT_IDS.filter((w) => !ctx.golden.includes(w)), rng) ?? 'pebble';
      out.push({ kind: 'golden', weapon: g, rarity });
      out.push({ kind: 'powerup', id: pick(powerups, rng), rarity });
      if (ctx.hasUnfoundTrinkets) out.push({ kind: 'trinket', rarity });
      break;
    }
  }
  // Fillers
  while (out.length < n) {
    const x = rng();
    const owned = ownedL.length ? ownedL : FOOT_IDS;
    if (x < 0.4) out.push({ kind: 'ammo', weapon: pick(owned, rng), rarity: 'common' });
    else if (x < 0.6) out.push({ kind: 'health', amount: rarity === 'common' ? 25 : 50, rarity: 'common' });
    else if (x < 0.75) out.push({ kind: 'shield', amount: 25, rarity: 'rare' });
    else if (x < 0.92) out.push({ kind: 'seeds', n: Math.round((6 + Math.floor(rng() * 6)) * (ctx.seedMul ?? 1)), rarity: 'common' });
    else out.push({ kind: 'powerup', id: pick(powerups, rng), rarity: 'epic' });
  }
  // Every box also holds a bag of seeds, bigger for rarer boxes
  const [sLo, sHi] = ({ common: [8, 14], rare: [15, 25], epic: [25, 40], legendary: [50, 80] } as Record<Rarity, [number, number]>)[rarity];
  out.push({ kind: 'seeds', n: Math.round((sLo + Math.floor(rng() * (sHi - sLo + 1))) * (ctx.seedMul ?? 1)), rarity });
  return out;
}

/** Small drop from breaking a crate / routing a rat (no box). */
export function rollDrop(ctx: LootContext, rng: () => number = Math.random): LootItem {
  const x = rng();
  const ownedL = ctx.owned.filter((w) => FOOT_IDS.includes(w));
  const owned = ownedL.length ? ownedL : FOOT_IDS;
  if (x < 0.45) return { kind: 'ammo', weapon: pick(owned, rng), rarity: 'common' };
  if (x < 0.65) return { kind: 'seeds', n: Math.round((4 + Math.floor(rng() * 5)) * (ctx.seedMul ?? 1)), rarity: 'common' };
  if (x < 0.82) return { kind: 'health', amount: 25, rarity: 'common' };
  if (x < 0.95) return { kind: 'shield', amount: 25, rarity: 'rare' };
  return { kind: 'powerup', id: pick(Object.keys(POWERUPS) as PowerUpId[], rng), rarity: 'epic' };
}

export function describe(item: LootItem): { icon: string; text: string } {
  const W: Record<FootWeaponId, [string, string]> = {
    pebble: ['🪨', 'Twig Slingshot'], straw: ['🥤', 'Straw Pea-Shooter'], squirt: ['💦', 'Squirt Bottle'], grenade: ['🌰', 'Acorn Grenades'], beejar: ['🍯', 'Bee Jar'], rocket: ['🚀', 'Bottle-Rocket Bazooka'], grape: ['🍇', 'Grape Grenade'],
    sniper: ['🎯', 'Seed Sniper'], void: ['🔮', 'Void Orb'],
  };
  switch (item.kind) {
    case 'ammo': return { icon: W[item.weapon][0], text: `${W[item.weapon][1]} ammo` };
    case 'weapon': return { icon: W[item.weapon][0], text: W[item.weapon][1] };
    case 'golden': return { icon: '✨', text: `GOLDEN ${W[item.weapon][1]} (+50% dmg)` };
    case 'health': return { icon: '🍓', text: `+${item.amount} health` };
    case 'shield': return { icon: '🛡️', text: `+${item.amount} shield` };
    case 'seeds': return { icon: '🌻', text: `${item.n} seeds` };
    case 'powerup': return { icon: POWERUPS[item.id].icon, text: `${POWERUPS[item.id].name} (${POWERUPS[item.id].secs}s)` };
    case 'trinket': return { icon: '💎', text: 'A rare trinket' };
    case 'gem': return { icon: '💎', text: `${GEMS[item.gem].name} (worth ${GEMS[item.gem].value} seeds)` };
    case 'cave': return { icon: CAVE_ITEMS[item.id].icon, text: CAVE_ITEMS[item.id].name };
  }
}
