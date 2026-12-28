/**
 * Weapon definitions. Shared data so every peer simulates identical projectiles
 * from a `fire` message (origin + target + weapon id [+ charge]).
 */
export type WeaponId = 'seed' | 'scatter' | 'pea' | 'bee' | 'acorn' | 'burr'
  // On-foot weapons (found around the world)
  | 'pebble' | 'straw' | 'squirt' | 'grenade' | 'beejar' | 'rocket' | 'grape' | 'grapelet'
  // Boss trophies
  | 'sniper' | 'void'
  // Environmental (exploding props)
  | 'fizz';

/** Primary weapons, in hotkey order (1–4). */
export const PRIMARIES = ['seed', 'scatter', 'pea', 'bee'] as const;
export type PrimaryId = (typeof PRIMARIES)[number];

export const WEAPON_IDS: readonly WeaponId[] = ['seed', 'scatter', 'pea', 'bee', 'acorn', 'burr', 'pebble', 'straw', 'squirt', 'grenade', 'beejar', 'rocket', 'grape', 'grapelet', 'sniper', 'void'];

export interface WeaponDef {
  id: WeaponId;
  name: string;
  icon: string;
  /** Seconds between shots. */
  interval: number;
  speed: number;
  gravity: number;
  damage: number;
  /** Random cone half-angle in radians. */
  spread: number;
  /** Projectiles per shot (scattergun pellets, bee swarm). */
  pellets: number;
  /** Heat added per shot (overheat at 1). */
  heat: number;
  /** Explosion radius (0 = direct hit only). */
  splash: number;
  /** Knockback strength applied to whatever is hit. */
  impulse: number;
  life: number;
  cooldown: number;
  /** Soft targets (critters, players, cans, dummy) a shot passes through before stopping. */
  pierce: number;
  /** Homing turn rate in rad/s (0 = none). */
  homing: number;
  /** Seconds to reach full charge (0 = not charged). */
  charge: number;
  hint: string;
}

const base = { pellets: 1, pierce: 0, homing: 0, charge: 0, cooldown: 0, splash: 0, spread: 0, heat: 0, interval: 0 };

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  seed: {
    ...base, id: 'seed', name: 'Seed Blasters', icon: '🌱', interval: 0.085, speed: 38, gravity: 4, damage: 9, spread: 0.014, heat: 0.04, impulse: 2.5, life: 2,
    hint: 'Rapid twin-barrel fire. Hold LMB.',
  },
  scatter: {
    ...base, id: 'scatter', name: 'Sunflower Scattergun', icon: '🌻', interval: 0.8, speed: 30, gravity: 6, damage: 7, spread: 0.075, pellets: 9, heat: 0.16, impulse: 1.6, life: 0.55,
    hint: 'A blast of 9 husks. Brutal up close, useless far away.',
  },
  pea: {
    ...base, id: 'pea', name: 'Pea Railgun', icon: '🫛', interval: 0.35, speed: 130, gravity: 0.5, damage: 22, heat: 0.22, impulse: 4, life: 1.2, pierce: 3, charge: 1.1,
    hint: 'Hold LMB to charge (zooms), release to fire. Pierces through targets.',
  },
  bee: {
    ...base, id: 'bee', name: 'Bumble Swarm', icon: '🐝', interval: 1.3, speed: 11, gravity: 0, damage: 13, spread: 0.5, pellets: 3, heat: 0.3, impulse: 1.2, life: 4.5, homing: 4.5,
    hint: 'Three bees that chase whatever is near your crosshair.',
  },
  acorn: {
    ...base, id: 'acorn', name: 'Acorn Mortar', icon: '🌰', speed: 17, gravity: 14, damage: 70, splash: 2.8, impulse: 9, life: 4, cooldown: 3,
    hint: 'RMB: lobbed explosive.',
  },
  burr: {
    ...base, id: 'burr', name: 'Burr Mine', icon: '🌵', speed: 0, gravity: 0, damage: 60, splash: 2.2, impulse: 8, life: 90, cooldown: 2.5,
    hint: 'F: drop a sticky burr that explodes when something comes close.',
  },
  // --- On foot ---
  pebble: {
    ...base, id: 'pebble', name: 'Twig Slingshot', icon: '🪨', interval: 0.55, speed: 24, gravity: 9, damage: 22, impulse: 5, life: 3,
    hint: 'Lobs pebbles. Punchy, with a little drop over distance.',
  },
  straw: {
    ...base, id: 'straw', name: 'Straw Pea-Shooter', icon: '🥤', interval: 0.17, speed: 44, gravity: 2, damage: 10, spread: 0.01, impulse: 2, life: 1.6,
    hint: 'Hold LMB for rapid, accurate peas.',
  },
  squirt: {
    ...base, id: 'squirt', name: 'Squirt Bottle', icon: '💦', interval: 0.05, speed: 15, gravity: 9, damage: 2, spread: 0.045, impulse: 3.5, life: 0.75,
    hint: 'Short-range water stream. Rats HATE it and run. Refill by standing in water.',
  },
  grenade: {
    ...base, id: 'grenade', name: 'Acorn Grenades', icon: '🌰', interval: 0.9, speed: 13, gravity: 14, damage: 55, splash: 2.2, impulse: 8, life: 4,
    hint: 'Throw an explosive acorn in an arc.',
  },
  beejar: {
    ...base, id: 'beejar', name: 'Bee Jar', icon: '🍯', interval: 1, speed: 12, gravity: 14, damage: 0, impulse: 0, life: 4,
    hint: 'Throw it: the jar shatters and 4 angry bees chase the nearest target.',
  },
  rocket: {
    ...base, id: 'rocket', name: 'Bottle-Rocket Bazooka', icon: '🚀', interval: 1.1, speed: 24, gravity: 1.2, damage: 210, splash: 4.2, impulse: 21, life: 4,
    hint: 'Auto-reloads. Big blast. On the ground, recoil shoves you OPPOSITE to where you aim (look straight down to launch straight up). In mid-air there is no recoil, but a blast close to you (like the ground just below) still launches you.',
  },
  grape: {
    ...base, id: 'grape', name: 'Grape Grenade', icon: '🍇', interval: 0.7, speed: 13, gravity: 14, damage: 40, splash: 1.9, impulse: 7, life: 4,
    hint: 'Cluster bomb: bursts, then 3 grapes bounce out and pop. Holds 3, reloads slowly.',
  },
  grapelet: {
    ...base, id: 'grapelet', name: 'Grape', icon: '🍇', speed: 6, gravity: 14, damage: 28, splash: 1.3, impulse: 5, life: 1.1,
    hint: '',
  },
  sniper: {
    ...base, id: 'sniper', name: 'Seed Sniper', icon: '🎯', interval: 0.95, speed: 260, gravity: 1.5, damage: 320, impulse: 12, life: 1.6, pierce: 2,
    hint: 'RMB opens the scope (stays open) and slows time. RMB again to close. One big piercing shot. Auto-reloads.',
  },
  void: {
    ...base, id: 'void', name: 'Void Orb', icon: '🔮', interval: 1.2, speed: 15, gravity: 0, damage: 190, splash: 4.6, impulse: 14, life: 1.8,
    hint: 'Fires a slow orb of darkness. Where it stops, a black hole sucks enemies in… then implodes. Recharges itself.',
  },
  fizz: {
    ...base, id: 'fizz', name: 'Fizz Can', icon: '🥫', speed: 0, gravity: 0, damage: 75, splash: 3.2, impulse: 11, life: 0,
    hint: 'Shake it, shoot it, run.',
  },
};

/** On-foot weapons, in hotkey order (1–7), with ammo rules. */
export const FOOT_WEAPONS = [
  { id: 'pebble', ammoPerPickup: 25, maxAmmo: 60 },
  { id: 'straw', ammoPerPickup: 60, maxAmmo: 150 },
  { id: 'squirt', ammoPerPickup: 120, maxAmmo: 120 },
  { id: 'grenade', ammoPerPickup: 4, maxAmmo: 10 },
  { id: 'beejar', ammoPerPickup: 2, maxAmmo: 5 },
  { id: 'rocket', ammoPerPickup: 4, maxAmmo: 4 }, // auto-reloads (see Arsenal.tick)
  { id: 'grape', ammoPerPickup: 3, maxAmmo: 3 }, // auto-reloads slowly
  // Boss trophies (never found in crates or loot boxes)
  { id: 'sniper', ammoPerPickup: 5, maxAmmo: 5 }, // auto-reloads (King Rat trophy)
  { id: 'void', ammoPerPickup: 3, maxAmmo: 3 }, // recharges (Dark Rat's Shadow Chest)
] as const;
export type FootWeaponId = (typeof FOOT_WEAPONS)[number]['id'];
export const FOOT_IDS: readonly FootWeaponId[] = FOOT_WEAPONS.map((w) => w.id);
/** Boss trophies: earned, not found. */
export const TROPHY_IDS: readonly FootWeaponId[] = ['sniper', 'void'];
/** Weapons that turn up in crates, racks and loot boxes. */
export const LOOT_IDS: readonly FootWeaponId[] = FOOT_IDS.filter((w) => !TROPHY_IDS.includes(w));
/** Live max ammo per weapon (base values, raised by upgrades). */
export const MAX_AMMO = Object.fromEntries(FOOT_WEAPONS.map((w) => [w.id, w.maxAmmo])) as Record<FootWeaponId, number>;

/** Pea railgun damage for a 0..1 charge. */
export const peaDamage = (charge: number): number => WEAPONS.pea.damage + Math.round(98 * charge * charge);

export const BURR = { maxActive: 3, armTime: 1, triggerRadius: 1.3, fuse: 0.35 } as const;

/** The battle ball's durability model (also used for remote players in multiplayer). */
export const BALL = {
  radius: 0.55,
  armor: 250,
  hamsterHealth: 250,
  armorRegenDelay: 5,
  armorRegenRate: 25,
  accel: 11,
  maxSpeed: 7,
  boostImpulse: 9,
  boostCooldown: 4,
  jumpVelocity: 5.2,
  redeployDelay: 8,
} as const;
