import { Arsenal } from './FootWeapons';
import { FOOT_IDS, MAX_AMMO, WEAPONS, type FootWeaponId, type WeaponDef } from './weapons';

/**
 * Weapon upgrades bought with seeds from the Upgrade Bench (U).
 *
 * Each on-foot weapon has a handful of stats that go from level 0 to 5. Applying
 * upgrades rewrites the live weapon tables (WEAPONS / MAX_AMMO / Arsenal.RELOAD)
 * from untouched base copies, so every system that reads them (firing, damage,
 * splash, ammo, reloads, HUD) picks the new values up automatically.
 */
export type UpgradeStat = 'power' | 'speed' | 'velocity' | 'blast' | 'ammo' | 'reload';

export const UPGRADE_MAX = 5;
/** Seed cost of going from level n to n+1. */
export const UPGRADE_COST = [20, 40, 70, 110, 160];
/** Special prices: the bazooka's range upgrade is a bargain. */
const COST_OVERRIDE: Record<string, number[]> = { 'rocket:velocity': [2, 3, 4, 5, 6] };

export const STAT_INFO: Record<UpgradeStat, { icon: string; name: string; desc: string }> = {
  power: { icon: '💥', name: 'Power', desc: '+20% damage per level' },
  speed: { icon: '⚡', name: 'Fire rate', desc: '9% less time between shots per level' },
  velocity: { icon: '🎯', name: 'Velocity / range', desc: '+12% projectile speed: flatter, longer-range shots' },
  blast: { icon: '🌋', name: 'Blast radius', desc: '+12% explosion size and +10% knockback' },
  ammo: { icon: '📦', name: 'Ammo capacity', desc: '+30% max ammo per level' },
  reload: { icon: '🔄', name: 'Reload speed', desc: '12% faster self-reload per level' },
};

/** Which stats each weapon can upgrade. */
export const WEAPON_STATS: Record<FootWeaponId, UpgradeStat[]> = {
  pebble: ['power', 'speed', 'velocity', 'ammo'],
  straw: ['power', 'speed', 'velocity', 'ammo'],
  squirt: ['power', 'speed', 'velocity', 'ammo'],
  grenade: ['power', 'speed', 'blast', 'ammo'],
  beejar: ['power', 'speed', 'blast', 'ammo'],
  rocket: ['power', 'speed', 'velocity', 'blast', 'ammo', 'reload'],
  grape: ['power', 'speed', 'blast', 'ammo', 'reload'],
  sniper: ['power', 'speed', 'ammo', 'reload'],
  void: ['power', 'blast', 'ammo', 'reload'],
};

// Pristine copies of everything upgrades touch
const BASE_W = new Map<string, WeaponDef>();
for (const id of [...FOOT_IDS, 'grapelet'] as const) BASE_W.set(id, { ...WEAPONS[id] });
const BASE_AMMO = { ...MAX_AMMO };
const BASE_RELOAD = Object.fromEntries(Object.entries(Arsenal.RELOAD).map(([k, v]) => [k, { ...v! }])) as typeof Arsenal.RELOAD;

export class Upgrades {
  private readonly levels = new Map<string, number>();

  constructor(saved: Record<string, number> = {}) {
    for (const [k, v] of Object.entries(saved)) {
      const [w, s] = k.split(':') as [FootWeaponId, UpgradeStat];
      if (WEAPON_STATS[w]?.includes(s)) this.levels.set(k, Math.max(0, Math.min(UPGRADE_MAX, Math.floor(v))));
    }
    this.apply();
  }

  level(w: FootWeaponId, s: UpgradeStat): number {
    return this.levels.get(`${w}:${s}`) ?? 0;
  }

  /** Total levels bought for a weapon (for the "★" summary). */
  total(w: FootWeaponId): number {
    return WEAPON_STATS[w].reduce((n, s) => n + this.level(w, s), 0);
  }

  cost(w: FootWeaponId, s: UpgradeStat): number | null {
    const l = this.level(w, s);
    if (l >= UPGRADE_MAX) return null;
    return (COST_OVERRIDE[`${w}:${s}`] ?? UPGRADE_COST)[l];
  }

  raise(w: FootWeaponId, s: UpgradeStat): void {
    this.levels.set(`${w}:${s}`, Math.min(UPGRADE_MAX, this.level(w, s) + 1));
    this.apply();
  }

  toJSON(): Record<string, number> {
    return Object.fromEntries([...this.levels].filter(([, v]) => v > 0));
  }

  /** The stat's current value and its value one level up, for the menu. */
  preview(w: FootWeaponId, s: UpgradeStat): { now: string; next: string | null } {
    const l = this.level(w, s);
    const f = (lvl: number) => this.valueAt(w, s, lvl);
    return { now: f(l), next: l < UPGRADE_MAX ? f(l + 1) : null };
  }

  private valueAt(w: FootWeaponId, s: UpgradeStat, l: number): string {
    const b = BASE_W.get(w)!;
    const r = BASE_RELOAD[w];
    switch (s) {
      case 'power': return `${Math.round(b.damage * (1 + 0.2 * l))} dmg`;
      case 'speed': return `${(1 / (b.interval * (1 - 0.09 * l))).toFixed(1)}/s`;
      case 'velocity': return `${Math.round(b.speed * (1 + 0.12 * l))} m/s`;
      case 'blast': return `${(b.splash * (1 + 0.12 * l)).toFixed(1)} m`;
      case 'ammo': return `${ammoAt(w, l)}`;
      case 'reload': return r ? `${(r.per * (1 - 0.12 * l)).toFixed(2)} s` : '-';
    }
  }

  /** Rewrite the live tables from base values + levels. */
  apply(): void {
    for (const w of FOOT_IDS) {
      const b = BASE_W.get(w)!;
      const live = WEAPONS[w];
      const L = (s: UpgradeStat) => this.level(w, s);
      live.damage = Math.round(b.damage * (1 + 0.2 * L('power')));
      live.interval = b.interval * (1 - 0.09 * L('speed'));
      live.speed = b.speed * (1 + 0.12 * L('velocity'));
      live.splash = b.splash * (1 + 0.12 * L('blast'));
      live.impulse = b.impulse * (1 + 0.1 * L('blast'));
      MAX_AMMO[w] = ammoAt(w, L('ammo'));
      const r = BASE_RELOAD[w];
      if (r) Arsenal.RELOAD[w] = { per: r.per * (1 - 0.12 * L('reload')), delay: r.delay };
    }
    // The grape grenade's bomblets share its power and blast upgrades
    const gb = BASE_W.get('grapelet')!, g = WEAPONS.grapelet;
    g.damage = Math.round(gb.damage * (1 + 0.2 * this.level('grape', 'power')));
    g.splash = gb.splash * (1 + 0.12 * this.level('grape', 'blast'));
    g.impulse = gb.impulse * (1 + 0.1 * this.level('grape', 'blast'));
  }
}

function ammoAt(w: FootWeaponId, l: number): number {
  const b = BASE_AMMO[w];
  return Math.max(b + l, Math.round(b * (1 + 0.3 * l)));
}
