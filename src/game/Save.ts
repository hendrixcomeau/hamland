import { cleanTreehouse, type TreehouseSave } from '../world/Treelands';
import { cleanYard } from '../world/BuildYard';

/** Tiny localStorage persistence for progress that should survive a reload. */
export interface SaveData {
  hoard: number;
  wheelDistance: number;
  journal: string[];
  trinkets: string[];
  /** Store purchases & arsenal. */
  balls: string[];
  ball: string;
  weapons: Record<string, number>;
  golden: string[];
  /** Teleport flag position, if planted. */
  flag?: [number, number, number];
  /** Weapon upgrade levels, keyed "weapon:stat". */
  upgrades: Record<string, number>;
  /** Rat escalation: camps cleared, armies beaten, when the next army marches. */
  campsCleared: number;
  /** Rats defeated: loot-box seeds grow with it. */
  ratsKilled: number;
  armiesBeaten: number;
  nextArmyAt: number;
  /** Deep Caverns: permanent gear found in geodes, Crystal Hearts eaten, glowsticks carried. */
  caveGear: string[];
  hearts: number;
  glowsticks: number;
  /** Times the Dark Rat has been beaten. */
  darkBeaten: number;
  /** Level 3: flown to Rat Island; reached the sealed throne-room door. */
  islandVisited: boolean;
  throneFound: boolean;
  /** Found the castle key; unlocked the door to the dungeons. */
  castleKey: boolean;
  dungeonOpen: boolean;
  /** Beat the King Rat in his throne room under the castle. */
  throneKingBeaten: boolean;
  /** Beat the Flickerman in the Backrooms. */
  backroomsBeaten: boolean;
  /** Treelands: your treehouse rooms, unlocked wallpapers/floors, and arcade games. */
  treehouse: TreehouseSave;
}

const KEY = 'hamster-sim/save/v1';
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 200) : []);

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw) as Partial<SaveData>;
      return {
        hoard: Number(d.hoard) || 0,
        wheelDistance: Number(d.wheelDistance) || 0,
        journal: strings(d.journal),
        trinkets: strings(d.trinkets),
        balls: strings(d.balls),
        ball: typeof d.ball === 'string' ? d.ball : 'classic',
        weapons: d.weapons && typeof d.weapons === 'object'
          ? Object.fromEntries(Object.entries(d.weapons).filter(([, v]) => Number.isFinite(v)).slice(0, 20).map(([k, v]) => [k, Math.max(0, Number(v))]))
          : {},
        golden: strings(d.golden),
        campsCleared: Math.max(0, Number(d.campsCleared) || 0),
        ratsKilled: Math.max(0, Number(d.ratsKilled) || 0),
        armiesBeaten: Math.max(0, Number(d.armiesBeaten) || 0),
        nextArmyAt: Math.max(0, Number(d.nextArmyAt) || 0),
        caveGear: strings(d.caveGear),
        hearts: Math.max(0, Math.min(4, Number(d.hearts) || 0)),
        glowsticks: Math.max(0, Math.min(99, Number(d.glowsticks) || 0)),
        darkBeaten: Math.max(0, Number(d.darkBeaten) || 0),
        islandVisited: d.islandVisited === true,
        throneFound: d.throneFound === true,
        castleKey: d.castleKey === true,
        dungeonOpen: d.dungeonOpen === true,
        throneKingBeaten: d.throneKingBeaten === true,
        backroomsBeaten: d.backroomsBeaten === true,
        treehouse: { ...cleanTreehouse(d.treehouse), yard: cleanYard((d.treehouse as { yard?: unknown } | undefined)?.yard) },
        upgrades: d.upgrades && typeof d.upgrades === 'object'
          ? Object.fromEntries(Object.entries(d.upgrades).filter(([, v]) => Number.isFinite(v)).slice(0, 100).map(([k, v]) => [k, Number(v)]))
          : {},
        flag: Array.isArray(d.flag) && d.flag.length === 3 && d.flag.every(Number.isFinite) ? [d.flag[0], d.flag[1], d.flag[2]] : undefined,
      };
    }
  } catch {
    /* storage unavailable or corrupt — start fresh */
  }
  return { hoard: 0, wheelDistance: 0, journal: [], trinkets: [], balls: [], ball: 'classic', weapons: {}, golden: [], upgrades: {}, campsCleared: 0, ratsKilled: 0, armiesBeaten: 0, nextArmyAt: 0, caveGear: [], hearts: 0, glowsticks: 0, darkBeaten: 0, islandVisited: false, throneFound: false, castleKey: false, dungeonOpen: false, throneKingBeaten: false, backroomsBeaten: false, treehouse: cleanTreehouse(null) };
}

export function writeSave(data: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* ignore quota / private mode errors */
  }
}
