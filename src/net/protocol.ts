/**
 * Wire protocol shared by all peers. Every message that crosses the network is
 * defined here, so adding multiplayer features means extending this union.
 *
 * Bump PROTOCOL_VERSION on any breaking change; peers with mismatched versions
 * should refuse to connect (see `hello`).
 */
import type { WeaponId } from '../combat/weapons';

export const PROTOCOL_VERSION = 3;

export type Vec3 = [number, number, number];

export type CollectibleKind = 'seed' | 'treat';

/** Bit flags packed into PlayerSnapshot.flags to keep snapshots small. */
export const ANIM_FLAGS = {
  GROUNDED: 1 << 0,
  DIZZY: 1 << 1,
  GLOWING: 1 << 2,
  IN_BALL: 1 << 3,
  SNEAK: 1 << 4,
  IN_PLANE: 1 << 5,
  /** Knocked out / in heaven: enemies ignore them. */
  INACTIVE: 1 << 6,
  /** Carrying a light underground. */
  LIT: 1 << 7,
  /** Inside the home burrow (safe from raiders). */
  SAFE: 1 << 8,
  /** Riding along in someone else's Cheese Car or plane (see PlayerSnapshot.ride). */
  RIDING: 1 << 9,
} as const;

/** Index tables keep snapshots compact (a number instead of a string). Append only! */
export const ACTIVITY_CODES = ['idle', 'move', 'eat', 'drink', 'dig', 'groom', 'sleep', 'alert', 'glide', 'wheel'] as const;
export const HELD_CODES = ['seed', 'strawberry', 'cricket', 'mushroom', 'glowcap', 'dandelion', 'trinket'] as const;

export interface PlayerProfile {
  id: string;
  name: string;
  /** Validated with sanitizeAppearance() on receipt. */
  appearance: unknown;
}

/** Sent ~15x/sec by each peer about its own hamster. Peers are authoritative for their own movement. */
export interface PlayerSnapshot {
  id: string;
  seq: number;
  /** Sender's clock (ms) — used for interpolation, not synchronization. */
  t: number;
  p: Vec3;
  yaw: number;
  spd: number;
  cheeks: number; // 0..1
  flags: number;
  /** Index into ACTIVITY_CODES. */
  act: number;
  /** Index into HELD_CODES, or -1. */
  held: number;
  /** Battle ball state when IN_BALL: [qx, qy, qz, qw, aimYaw, pitchL, pitchR, deploy, primaryIndex, charge, ballIdIndex, carHeading, carDrift]. */
  ball?: number[];
  /** Index into FOOT_IDS of the weapon strapped on, if any. */
  wpn?: number;
  /** Wheel angle when IN_WHEEL so peers can spin the shared wheel. */
  wheel?: number;
  /** Plane when IN_PLANE: [x, y, z, qx, qy, qz, qw, throttle]. */
  pl?: number[];
  /** How far away rats can hear this player right now (m). */
  nz?: number;
  /** When RIDING: the id of the player whose car / plane we're in. */
  ride?: string;
}

/** What a player has unlocked (the host's world opens everything any player has). */
export interface Progress { rift: boolean; level3: boolean }

/** One raider as the host sees it: [netId, kind, x, y, z, yaw, state, hp 0..1, suspicion 0..1, head yaw, den flags]. */
export type EnemyEntry = [string, number, number, number, number, number, number, number, number, number, number];

export interface CollectibleInfo {
  id: string;
  kind: CollectibleKind;
  p: Vec3;
}

/** The bosses that can be fought together in multiplayer. */
export type BossKind = 'army' | 'king' | 'dark' | 'throne' | 'flicker';
/** Boss progress: in multiplayer everyone plays with the least-progressed player's. */
export interface BossSave {
  campsCleared: number; nextArmyAt: number; armiesBeaten: number; darkBeaten: number;
  islandVisited: boolean; throneFound: boolean; castleKey: boolean; dungeonOpen: boolean;
  throneKingBeaten: boolean; backroomsBeaten: boolean;
}

export type NetMessage =
  | { type: 'hello'; v: number; profile: PlayerProfile; role: 'host' | 'guest'; pub?: boolean; prog?: Progress; /** Host: just started hosting (code clash check). */ fresh?: boolean }
  /** Someone (newly) is the host: after a host leaves, or when the host flips public/private. */
  | { type: 'host'; pub: boolean }
  /** Guest → host: what I've unlocked. Host → all: what this world has open. */
  | { type: 'prog'; prog: Progress }
  | { type: 'flags'; prog: Progress; door: boolean }
  /** Host → guest: the raiders near you (~10/s). */
  | { type: 'enemies'; e: EnemyEntry[] }
  /** Guest → host: I hit this raider. */
  | { type: 'enemy-hit'; id: string; dmg: number; dir: Vec3; splash: boolean; impulse: number; w: WeaponId }
  /** Host → all: a raider died; `by` gets the loot. */
  | { type: 'enemy-killed'; kind: number; p: Vec3; by: string }
  /** Host → victim: a raider bit you / a pebble hit you. */
  | { type: 'rat-hit'; dmg: number; dir: Vec3; knock: number }
  /** Host → all: a camp/squad was wiped out here. */
  | { type: 'den-cleared'; p: Vec3; brute: boolean; guard: boolean }
  /** Host → all: a slinger threw a pebble (visual only). */
  | { type: 'pebble'; o: Vec3; v: Vec3 }
  /** Host → one: a message for that player's screen. */
  | { type: 'toast'; text: string }
  /** Anyone → all: the castle door to the dungeons was unlocked. */
  | { type: 'door' }
  /** Guest → host: I made a noise here (rats nearby may hear it). */
  | { type: 'noise'; p: Vec3; r: number; a: number }
  /** Anyone → all (or one newcomer): I joined / left voice chat (private games only). */
  | { type: 'voice'; on: boolean }
  /** Battle Forest (PvP): host → all vote / start / end; anyone → host ballot. */
  | { type: 'pvp'; ev: 'vote' | 'ballot' | 'start' | 'end'; opts?: number[]; mins?: number }
  /**
   * Anyone → all: shared boss fights. `save` = my own boss progress (everyone plays the lowest
   * player's); `start` = a boss fight began here; `hp` = I took `dmg` off the boss; `down` = it fell.
   */
  | { type: 'boss'; ev: 'save' | 'start' | 'hp' | 'down'; kind?: BossKind; save?: BossSave; at?: Vec3; dmg?: number }
  /**
   * 🚪 Explore the Backrooms (multiplayer). Host → all: `start` a run (seed), the monster's state (`mon`, ~12/s),
   * acid globs (`acid`), `end` the run. Anyone → all: `level` = we're moving on to level `lv`.
   * Guest → host: `hit` the monster for `dmg`; `see` = I can see it (`lit`: my flashlight's on it).
   * Host → one: `hurt` = the monster hit you.
   */
  | { type: 'deep'; ev: 'start' | 'level' | 'mon' | 'hit' | 'hurt' | 'see' | 'end' | 'acid' | 'haz' | 'fx'; lv?: number; seed?: number; loop?: number; s?: number[]; dmg?: number; dir?: Vec3; knock?: number; lit?: boolean; o?: Vec3; v?: Vec3; why?: string; k?: string; r?: number; delay?: number; dur?: number; ground?: boolean }
  | { type: 'state'; s: PlayerSnapshot }
  /** Host → newly joined peer: full world snapshot. */
  | { type: 'world-sync'; seed: number; items: CollectibleInfo[]; dayTime: number }
  /** Host → all: new collectibles appeared. */
  | { type: 'item-spawn'; items: CollectibleInfo[] }
  /** Client → host: "I touched this item, may I have it?" */
  | { type: 'item-claim'; id: string }
  /** Host → all: item is gone; `by` gets the credit. */
  | { type: 'item-removed'; id: string; by: string }
  | { type: 'chat'; text: string }
  /**
   * Combat. Shots are broadcast so peers can render them; the *shooter* decides
   * hits on players and tells the victim ("favor the shooter"). TODO: host-side
   * validation (rate of fire, line of sight) before this ships publicly.
   */
  /** `c` = pea railgun charge (0..1). Burr mines use `o` as the drop point. */
  | { type: 'fire'; w: WeaponId; o: Vec3; target: Vec3; c?: number }
  | { type: 'hit'; target: string; dmg: number; w: WeaponId; dir: Vec3 }
  | { type: 'ko'; victim: string; by: string }
  /** A peer changed their look in the customize menu. */
  | { type: 'appearance'; appearance: unknown }
  /** Shared-world interaction (picked dandelion, nibbled mushroom, dug hole). TODO(multiplayer): apply on receipt. */
  | { type: 'world-event'; kind: 'consume' | 'nibble' | 'dig'; id?: string; p?: Vec3 };

export type NetMessageType = NetMessage['type'];

export function encode(msg: NetMessage): string {
  return JSON.stringify(msg);
}

/** Parse and minimally validate an incoming message. Never trust peers. */
export function decode(raw: unknown): NetMessage | null {
  if (typeof raw !== 'string' || raw.length > 64_000) return null;
  try {
    const msg = JSON.parse(raw) as { type?: unknown };
    if (!msg || typeof msg.type !== 'string') return null;
    const known: NetMessageType[] = ['hello', 'state', 'world-sync', 'item-spawn', 'item-claim', 'item-removed', 'chat', 'appearance', 'world-event', 'fire', 'hit', 'ko',
      'host', 'prog', 'flags', 'enemies', 'enemy-hit', 'enemy-killed', 'rat-hit', 'den-cleared', 'pebble', 'toast', 'door', 'noise', 'voice', 'pvp', 'boss', 'deep'];
    return known.includes(msg.type as NetMessageType) ? (msg as NetMessage) : null;
  } catch {
    return null;
  }
}
