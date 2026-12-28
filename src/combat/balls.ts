/**
 * Battle Ball variants sold in the store. Each has different handling and a
 * distinct look (shell tint, trim and extras).
 */
export type BallId = 'classic' | 'turbo' | 'tank' | 'bouncy' | 'golden' | 'cheese';

export interface BallStats {
  armor: number;
  armorRegenRate: number;
  accel: number;
  maxSpeed: number;
  boostImpulse: number;
  boostCooldown: number;
  jumpVelocity: number;
  /** Ramming damage multiplier. */
  ramMul: number;
  /** How much speed is kept bouncing off obstacles (0.45 = normal). */
  restitution: number;
}

export interface BallLook {
  shell: number;
  opacity: number;
  iridescence: number;
  /** Trim colour; undefined = use the hamster's accessory colour. */
  trim?: number;
  extras: 'none' | 'fins' | 'spikes' | 'dots' | 'gold' | 'cheese';
}

export const BALLS: Record<BallId, { id: BallId; name: string; icon: string; price: number; desc: string; stats: BallStats; look: BallLook }> = {
  classic: {
    id: 'classic', name: 'Classic Ball', icon: '🔵', price: 0, desc: 'Balanced all-rounder.',
    stats: { armor: 250, armorRegenRate: 25, accel: 11, maxSpeed: 7, boostImpulse: 9, boostCooldown: 4, jumpVelocity: 5.2, ramMul: 1, restitution: 0.45 },
    look: { shell: 0xeaf6ff, opacity: 0.16, iridescence: 0.35, extras: 'none' },
  },
  turbo: {
    id: 'turbo', name: 'Turbo Ball', icon: '⚡', price: 60, desc: 'Much faster, quicker boost — but thinner armor.',
    stats: { armor: 170, armorRegenRate: 30, accel: 16, maxSpeed: 10.5, boostImpulse: 12, boostCooldown: 2.2, jumpVelocity: 5.5, ramMul: 1.2, restitution: 0.45 },
    look: { shell: 0xfff2a0, opacity: 0.2, iridescence: 0.6, trim: 0xffb000, extras: 'fins' },
  },
  tank: {
    id: 'tank', name: 'Tank Ball', icon: '🛡️', price: 90, desc: 'Huge armor and spiked ramming. Slow and heavy.',
    stats: { armor: 460, armorRegenRate: 40, accel: 8, maxSpeed: 5.5, boostImpulse: 8, boostCooldown: 5, jumpVelocity: 4.2, ramMul: 2.6, restitution: 0.25 },
    look: { shell: 0x8a9098, opacity: 0.32, iridescence: 0.1, trim: 0x4a5058, extras: 'spikes' },
  },
  bouncy: {
    id: 'bouncy', name: 'Bouncy Ball', icon: '🎾', price: 70, desc: 'Super-high jumps and it bounces off everything.',
    stats: { armor: 220, armorRegenRate: 25, accel: 12, maxSpeed: 8, boostImpulse: 10, boostCooldown: 3.5, jumpVelocity: 9, ramMul: 1, restitution: 0.92 },
    look: { shell: 0xffa8d8, opacity: 0.28, iridescence: 0.8, trim: 0xff4aa0, extras: 'dots' },
  },
  golden: {
    id: 'golden', name: 'Golden Ball', icon: '👑', price: 200, desc: 'Fast, tough and shiny. The best ball money (seeds) can buy.',
    stats: { armor: 340, armorRegenRate: 35, accel: 13, maxSpeed: 8.8, boostImpulse: 11, boostCooldown: 3, jumpVelocity: 6, ramMul: 1.6, restitution: 0.5 },
    look: { shell: 0xffe6a0, opacity: 0.22, iridescence: 0.9, trim: 0xffc030, extras: 'gold' },
  },
  cheese: {
    id: 'cheese', name: 'Cheese Car', icon: '🧀', price: 0, desc: 'A secret: the fastest ride there is, and it rams like a truck. (Found, not sold.)',
    stats: { armor: 320, armorRegenRate: 35, accel: 17, maxSpeed: 11.5, boostImpulse: 13, boostCooldown: 2.5, jumpVelocity: 6, ramMul: 2.2, restitution: 0.3 },
    look: { shell: 0xf6c33a, opacity: 0, iridescence: 0, trim: 0xe8a21c, extras: 'cheese' },
  },
};

/** Balls you can only find (not buy). */
export const SECRET_BALLS: readonly BallId[] = ['cheese'];

export const BALL_IDS = Object.keys(BALLS) as BallId[];
