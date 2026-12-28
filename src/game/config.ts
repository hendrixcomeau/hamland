/** Central tuning knobs. 1 world unit ≈ 25 cm; the hamster is ~0.6 long. */
export const CONFIG = {
  /** Fixed simulation rate. A fixed tick keeps physics stable and makes future netcode deterministic-ish. */
  sim: { hz: 60 },

  hamster: {
    radius: 0.25,
    height: 0.38,
    walkSpeed: 2.9,
    sprintSpeed: 5.2,
    accel: 14,
    airControl: 0.35,
    jumpVelocity: 4.2,
    gravity: 14,
    stepHeight: 0.18,
    turnSpeed: 10,
  },

  pouch: { capacity: 40, fullnessPerSeed: 25 },

  wheel: { walkSpeed: 3.2, sprintSpeed: 5.5, reverseSpeed: 1.5 },

  stats: {
    fullnessDecay: 0.35,
    hydrationDecay: 0.45,
    energyDecay: 0.15,
    happinessDecay: 0.12,
    drinkRate: 18,
    bowlEatRate: 10,
    sleepEnergyRate: 6,
  },

  /** Every peer must use the same seed to see the same world. */
  world: { seed: 1337 },

  camera: { distance: 2.8, minDistance: 1.0, maxDistance: 9, height: 0.35, sensitivity: 0.0025 },

  day: { lengthSec: 600, startTime: 0.3, sleepTimeScale: 10 },

  collectibles: { max: 40, initial: 26, respawnSec: 1.5, treatChance: 0.08, pickupRadius: 0.7, spawnMin: 5, spawnMax: 45, despawnDistance: 80 },

  net: { sendHz: 15, interpolationDelayMs: 120, maxPeers: 8 },
} as const;
