import { CONFIG } from './config';

export interface StatsContext {
  sprinting: boolean;
  wheelEffort: number; // 0..1+
  sleeping: boolean;
  isNight: boolean;
}

const clamp100 = (v: number) => Math.max(0, Math.min(100, v));

/**
 * Hamster needs. Only energy is tracked now (fullness, hydration and happiness
 * were removed): sprinting and wheel running tire you out, sleeping restores it.
 */
export class Stats {
  energy = 90;

  tick(dt: number, c: StatsContext): void {
    const s = CONFIG.stats;
    const exertion = (c.sprinting ? 1 : 0) + c.wheelEffort;
    if (c.sleeping) this.energy += s.sleepEnergyRate * dt;
    // Hamsters are nocturnal: daytime is tiring.
    else this.energy -= (s.energyDecay + exertion * 0.55 + (c.isNight ? 0 : 0.1)) * dt;
    this.energy = clamp100(this.energy);
  }

  add(stat: 'energy', amount: number): void {
    this[stat] = clamp100(this[stat] + amount);
  }

  /** Movement multiplier from how the hamster is feeling. */
  get speedMultiplier(): number {
    return this.energy < 15 ? 0.55 : 1;
  }

  get mood(): string {
    if (this.energy < 15) return 'Sleepy… need a nap.';
    if (this.energy > 70) return 'Full of beans!';
    return 'Content and curious.';
  }
}
