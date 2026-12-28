import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Collider } from '../game/Physics';
import { mulberry32, type Rng } from '../util/noise';
import { BackroomsMap, backroomsMaterials } from './Backrooms';
import { Kit } from './Kit';
import type { World } from './World';
import { blackEyesModel, mannequinGeometry, scarecrowDecoy } from '../creatures/Entities';

/**
 * 🚪 Explore the Backrooms: a game mode of 15 levels, each a different place with its own
 * monster. Every level has exactly ONE secret wall you can walk straight through (that's
 * the sneaky way on), or you can beat the monster and an exit door opens where it fell.
 *
 * Each level is built far off the map (one at a time) on a grid of rooms (a BackroomsMap),
 * so the monsters can find their way to you through the maze.
 */
export const DEEP_BASE = -40000;
export const DEEP_Y = 50;
/** Is this x in the Backrooms mode's part of the world? (Far west, past the Deep Forest: built floors live at x < -13000.) */
export const inDeep = (x: number): boolean => x > DEEP_BASE - 600 && x < DEEP_BASE + 10000;
/** Where level `i` is built (10 to a row; the next row is further south). */
export const deepOrigin = (i: number): THREE.Vector3 => new THREE.Vector3(DEEP_BASE + (i % 10) * 1000, DEEP_Y, Math.floor(i / 10) * 2000);

export type EntityKind = 'hollow' | 'drowned' | 'party' | 'monitor' | 'crawler' | 'specimen' | 'tall' | 'doorman' | 'runner' | 'mannequin'
  | 'neighbor' | 'scarecrow' | 'nurse' | 'doll' | 'static' | 'eyes';
type Style = 'maze' | 'open' | 'halls' | 'doors';
type Theme = 'backrooms' | 'pool' | 'party' | 'school' | 'pipes' | 'labs' | 'field' | 'doors' | 'halls' | 'mannequins'
  | 'suburb' | 'corn' | 'hospital' | 'nursery' | 'static';
/** Out under the sky (no ceiling, lamp posts instead of ceiling lights). */
const SKY = (t: Theme): boolean => t === 'field' || t === 'suburb' || t === 'corn';

export interface LevelDef {
  theme: Theme;
  title: string;
  color: string;
  intro: string;
  monster: EntityKind;
  monsterName: string;
  /** How to survive it (shown when it appears). */
  tip: string;
  n: number;
  cell: number;
  h: number;
  style: Style;
  loops: number;
  fog: number;
  density: number;
  exposure: number;
  hemi: number;
  /** Ceiling panel glow (HDR). */
  panel: [number, number, number];
  lightColor: number;
  lightI: number;
  /** Fraction of rooms with a light. */
  lit: number;
  /**
   * A "find the way out" level: there's a hidden EXIT door somewhere deep in the maze, and the secret
   * wall has a little marker on it. Beating the monster does NOT open a door here.
   */
  find?: boolean;
  /** Outdoors in daylight (a bright sky). */
  day?: boolean;
}

export const LEVELS: LevelDef[] = [
  { theme: 'backrooms', title: 'Level 1 · The Backrooms', color: '#d8c25a', intro: 'Yellow wallpaper. Damp carpet. The hum of the lights. Somewhere in here is a wall that isn\'t really a wall…',
    monster: 'hollow', monsterName: '😁 The Grinning Man', tip: 'It smiles in the dark. If you look away it gets closer. Keep it in sight and back off when its arms go up!',
    n: 14, cell: 8, h: 4.5, style: 'maze', loops: 0.33, fog: 0x6e6136, density: 0.03, exposure: 1.7, hemi: 1.8, panel: [2.2, 2.1, 1.7], lightColor: 0xfff2b0, lightI: 9, lit: 0.85 },
  { theme: 'pool', title: 'Level 2 · The Poolrooms', color: '#5ad0e0', intro: 'Endless white tiles and warm, still water. It\'s too quiet. Something is under the surface.',
    monster: 'drowned', monsterName: '🌊 The Drowned', tip: 'It sinks into the water and comes up somewhere else, close to you. Watch the pools!',
    n: 12, cell: 10, h: 6, style: 'maze', loops: 0.55, fog: 0x8fd8e0, density: 0.022, exposure: 1.9, hemi: 2.1, panel: [2.4, 2.6, 2.7], lightColor: 0xdffcff, lightI: 10, lit: 0.8 },
  { theme: 'party', title: 'Level 3 · The Party Room', color: '#ff6ac1', intro: 'Balloons. Streamers. Cake nobody has touched in years. Somebody is still here, waiting for the guests…',
    monster: 'party', monsterName: '🎉 The Party Host', tip: 'It jumps out with a SURPRISE! when you least expect it. Keep moving and don\'t let it corner you.',
    n: 12, cell: 9, h: 5, style: 'maze', loops: 0.4, fog: 0x4a2a46, density: 0.03, exposure: 1.6, hemi: 1.5, panel: [2.2, 1.6, 2.0], lightColor: 0xff9ad8, lightI: 9, lit: 0.7, find: true },
  { theme: 'school', title: 'Level 4 · The School', color: '#8ab04a', intro: 'Lockers, desks, a clock that never moves. Don\'t be in the halls when the bell rings.',
    monster: 'monitor', monsterName: '🔔 The Hall Monitor', tip: 'When the BELL rings it sprints. Hide in a classroom or get far away until it calms down!',
    n: 12, cell: 9, h: 4.5, style: 'maze', loops: 0.35, fog: 0x4f5440, density: 0.03, exposure: 1.6, hemi: 1.6, panel: [2.2, 2.3, 2.1], lightColor: 0xf2ffe6, lightI: 9, lit: 0.75 },
  { theme: 'pipes', title: 'Level 5 · The Pipe Rooms', color: '#d07a3a', intro: 'Hot, dark and loud. Pipes everywhere, hissing steam. Listen for the clicking in the ceiling…',
    monster: 'crawler', monsterName: '🕷️ The Crawler', tip: 'It\'s FAST and drops from the ceiling behind you. It can\'t take many hits, so turn and fight!',
    n: 16, cell: 6, h: 4, style: 'maze', loops: 0.3, fog: 0x2a1a10, density: 0.045, exposure: 1.5, hemi: 0.8, panel: [2.6, 1.5, 0.6], lightColor: 0xff9a4a, lightI: 8, lit: 0.55, find: true },
  { theme: 'labs', title: 'Level 6 · The Labs', color: '#4ae0a0', intro: 'Clean white rooms, humming machines and big glass tanks. One of the tanks is broken. And empty.',
    monster: 'specimen', monsterName: '🧪 Specimen Six', tip: 'It\'s slow but tough, and SPITS acid from far away. Duck behind walls when it rears back.',
    n: 12, cell: 9, h: 5, style: 'maze', loops: 0.4, fog: 0x2e4a48, density: 0.028, exposure: 1.8, hemi: 1.6, panel: [2.0, 2.6, 2.6], lightColor: 0xd6fff6, lightI: 9, lit: 0.8 },
  { theme: 'field', title: 'Level 7 · The Sunken Fields', color: '#8aa05a', intro: 'A giant field of grass under a dead sky. Whole houses have sunk into the ground. Something very, very tall walks here.',
    monster: 'tall', monsterName: '🌾 The Long Walker', tip: 'It\'s HUGE and its eye is a searchlight. Hide behind the sunken houses, and jump when it stomps!',
    n: 14, cell: 12, h: 30, style: 'open', loops: 0, fog: 0x39402f, density: 0.018, exposure: 1.4, hemi: 1.2, panel: [1, 1, 1], lightColor: 0xffe9a8, lightI: 0, lit: 0 },
  { theme: 'doors', title: 'Level 8 · The Room of Doors', color: '#c0704a', intro: 'Doors. Hundreds of doors, on every wall. Most of them don\'t lead anywhere. Most of them.',
    monster: 'doorman', monsterName: '🚪 The Doorman', tip: 'Knock knock. It goes into one door and comes out of ANOTHER near you. Listen for the knocking!',
    n: 12, cell: 8, h: 4.5, style: 'doors', loops: 0.35, fog: 0x2a1510, density: 0.032, exposure: 1.6, hemi: 1.3, panel: [2.4, 1.8, 1.2], lightColor: 0xffc890, lightI: 8, lit: 0.7, find: true },
  { theme: 'halls', title: 'Level 9 · The Long Dark', color: '#7a7a9a', intro: 'Long, long hallways and almost no light. Press F for your flashlight. Things in the dark HATE the light.',
    monster: 'runner', monsterName: '🌑 The Runner', tip: 'It sprints in the dark. Shine your FLASHLIGHT (F) on it to slow and burn it!',
    n: 22, cell: 4.5, h: 3.4, style: 'halls', loops: 0, fog: 0x050507, density: 0.06, exposure: 1.3, hemi: 0.25, panel: [1.6, 1.6, 1.8], lightColor: 0xc8d0ff, lightI: 5, lit: 0.12 },
  { theme: 'mannequins', title: 'Level 10 · The Mannequin Room', color: '#e0d0b0', intro: 'A dim old showroom full of mannequins. They\'re just mannequins. Probably. Don\'t blink.',
    monster: 'mannequin', monsterName: '🧍 The Mannequin', tip: 'It looks EXACTLY like all the other mannequins. It only moves when NOBODY is looking… so if one is closer than it was a second ago, that\'s the one. Hit it while it\'s frozen.',
    n: 12, cell: 10, h: 5, style: 'maze', loops: 0.5, fog: 0x2a2420, density: 0.035, exposure: 1.5, hemi: 1.1, panel: [2.2, 2.0, 1.7], lightColor: 0xffe2c0, lightI: 8, lit: 0.6, find: true },
  { theme: 'corn', title: 'Level 11 · The Corn Maze', color: '#d8a838', intro: 'Corn taller than a house, a full moon, crows… and scarecrows. Lots of scarecrows. One of them wasn\'t there a minute ago.',
    monster: 'scarecrow', monsterName: '🌽 The Scarecrow', tip: 'It hides among the other scarecrows (its eyes burn brighter). When the crows come, RUN: they chase you, and they tell it where you are!',
    n: 13, cell: 8, h: 5, style: 'maze', loops: 0.35, fog: 0x16180e, density: 0.034, exposure: 1.4, hemi: 0.8, panel: [2.8, 1.8, 0.8], lightColor: 0xffa040, lightI: 10, lit: 0.3 },
  { theme: 'hospital', title: 'Level 12 · The Hospital', color: '#7ab0a0', intro: 'Ward after ward of empty beds. Curtains that move on their own. The lights buzz… and every time they flicker, something gets closer.',
    monster: 'nurse', monsterName: '💉 The Night Nurse', tip: 'Every time the lights FLICKER she jumps closer. Dodge her syringes: they make you dizzy and slow!',
    n: 12, cell: 9, h: 4.5, style: 'maze', loops: 0.4, fog: 0x1c2824, density: 0.03, exposure: 1.6, hemi: 1.3, panel: [2.0, 2.4, 2.2], lightColor: 0xe0fff0, lightI: 9, lit: 0.6, find: true },
  { theme: 'nursery', title: 'Level 13 · The Nursery', color: '#f0a0c0', intro: 'You are VERY small here. Giant toy blocks, a crib like a cage and a music box that won\'t stop playing. Somebody wants to play with you.',
    monster: 'doll', monsterName: '🧸 The Big Doll', tip: 'It crawls FAST on its long arms and throws its toys. When it throws a TANTRUM, get out of the rings!',
    n: 10, cell: 12, h: 9, style: 'maze', loops: 0.5, fog: 0x2a1a24, density: 0.026, exposure: 1.5, hemi: 1.2, panel: [2.4, 1.9, 2.0], lightColor: 0xffc8e0, lightI: 12, lit: 0.6 },
  { theme: 'static', title: 'Level 14 · The Static Rooms', color: '#c0c0c0', intro: 'Old living rooms, forever. Every TV is on, every TV shows static, and sometimes there\'s a face in the static. Somewhere in here is the way to the very last place.',
    monster: 'static', monsterName: '📺 The Broadcast', tip: 'It climbs out of ANY TV. When it sends THE SIGNAL, get away from the screens!',
    n: 12, cell: 9, h: 4.2, style: 'maze', loops: 0.45, fog: 0x0e0e12, density: 0.04, exposure: 1.4, hemi: 0.6, panel: [1.6, 1.5, 1.3], lightColor: 0xffd8a0, lightI: 7, lit: 0.4, find: true },
  { theme: 'suburb', title: 'Level 15 · The Sinking Suburb', color: '#e05a5a', intro: 'The LAST level. A bright, sunny street… too quiet. Big, cheerful houses sinking into their lawns, far apart. And black EYES. In every window, in the grass, everywhere. They all belong to one thing, and it\'s watching you. Nothing here is quite what it looks like.',
    monster: 'eyes', monsterName: '👁️ The Eyes', tip: 'The final boss: just two black eyes. Look away and it TELEPORTS (sometimes even while you watch). The closer it gets the blurrier everything goes, and the world starts to MORPH. Don\'t look into its eyes for long or it hypnotizes you. Stay out of its burning gaze!',
    n: 14, cell: 16, h: 30, style: 'open', loops: 0, fog: 0xbcd4e6, density: 0.008, exposure: 1.5, hemi: 2.4, panel: [2.6, 2.2, 1.4], lightColor: 0xffc880, lightI: 16, lit: 0, day: true },
];

// ---------------------------------------------------------------------------
// Textures
// ---------------------------------------------------------------------------

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function noiseFill(g: CanvasRenderingContext2D, s: number, rng: Rng, amt: number): void {
  const img = g.getImageData(0, 0, s, s);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rng() - 0.5) * amt;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
}

function stains(g: CanvasRenderingContext2D, s: number, rng: Rng, n: number, rgb: string, a: number): void {
  for (let k = 0; k < n; k++) {
    const x = rng() * s, y = rng() * s, r = 8 + rng() * 34;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${rgb}, ${a})`);
    gr.addColorStop(1, `rgba(${rgb}, 0)`);
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

function tileTex(base: string, grout: string, cells: number, rng: Rng, dirt = 0.15): THREE.CanvasTexture {
  return canvasTex(256, (g, s) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    noiseFill(g, s, rng, 10);
    const w = s / cells;
    g.fillStyle = grout;
    for (let i = 0; i <= cells; i++) { g.fillRect(i * w - 1.5, 0, 3, s); g.fillRect(0, i * w - 1.5, s, 3); }
    stains(g, s, rng, 6, '60, 70, 60', dirt);
  });
}

interface Mats { floor: THREE.Material; wall: THREE.Material; ceil: THREE.Material; trim: THREE.Material; panel: THREE.MeshBasicMaterial; floorTile: number; wallTile: number }

function themeMats(theme: Theme, rng: Rng, def: LevelDef): Mats {
  const std = (map: THREE.Texture | null, color = 0xffffff, rough = 0.9, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ map, color, roughness: rough, ...extra });
  const panel = new THREE.MeshBasicMaterial({ color: new THREE.Color(...def.panel) });
  switch (theme) {
    case 'backrooms': {
      const M = backroomsMaterials();
      return { floor: M.carpet, wall: M.wall, ceil: M.ceiling, trim: M.trim, panel, floorTile: 3, wallTile: 2 };
    }
    case 'pool': {
      const t = tileTex('#eef4f2', '#9fc4c6', 8, rng, 0.08);
      return { floor: std(t, 0xffffff, 0.25, { metalness: 0.05 }), wall: std(t, 0xffffff, 0.3), ceil: std(t, 0xe8f0ee, 0.6), trim: std(null, 0x3aa0b8, 0.4), panel, floorTile: 2, wallTile: 2 };
    }
    case 'party': {
      const wall = canvasTex(256, (g, s) => {
        g.fillStyle = '#e8b8d0'; g.fillRect(0, 0, s, s);
        for (let x = 0; x < s; x += 32) { g.fillStyle = 'rgba(255, 255, 255, 0.35)'; g.fillRect(x, 0, 14, s); }
        const cols = ['#ff5a7a', '#5ac8ff', '#ffd23a', '#8aff6a', '#c07aff'];
        for (let i = 0; i < 18; i++) {
          const x = rng() * s, y = rng() * s * 0.8, c = cols[i % cols.length];
          g.fillStyle = c; g.beginPath(); g.ellipse(x, y, 9, 11, 0, 0, Math.PI * 2); g.fill();
          g.strokeStyle = 'rgba(80, 60, 60, 0.6)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y + 11); g.quadraticCurveTo(x + 5, y + 24, x - 2, y + 36); g.stroke();
        }
        stains(g, s, rng, 10, '90, 50, 50', 0.22);
      });
      const carpet = canvasTex(256, (g, s) => {
        g.fillStyle = '#5a3a7a'; g.fillRect(0, 0, s, s);
        noiseFill(g, s, rng, 26);
        const cols = ['#ff5a7a', '#5ac8ff', '#ffd23a', '#8aff6a', '#ffffff'];
        for (let i = 0; i < 260; i++) { g.fillStyle = cols[i % cols.length]; g.save(); g.translate(rng() * s, rng() * s); g.rotate(rng() * 6); g.fillRect(-3, -1.5, 6, 3); g.restore(); }
        stains(g, s, rng, 6, '20, 10, 20', 0.35);
      });
      return { floor: std(carpet, 0xffffff, 1), wall: std(wall, 0xffffff, 0.9), ceil: std(null, 0xd8c8d8, 0.9), trim: std(null, 0xffd23a, 0.5), panel, floorTile: 3, wallTile: 2.5 };
    }
    case 'school': {
      const wall = canvasTex(256, (g, s) => {
        g.fillStyle = '#e8e2c8'; g.fillRect(0, 0, s, s);
        g.fillStyle = '#5a7a52'; g.fillRect(0, s * 0.55, s, s * 0.45);
        g.fillStyle = '#3a4a34'; g.fillRect(0, s * 0.53, s, 6);
        noiseFill(g, s, rng, 12);
        stains(g, s, rng, 8, '70, 60, 40', 0.2);
      });
      wall.wrapT = THREE.ClampToEdgeWrapping;
      const lino = canvasTex(256, (g, s) => {
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#d8d0b8' : '#9a8f78'; g.fillRect(x * 32, y * 32, 32, 32); }
        noiseFill(g, s, rng, 14);
        stains(g, s, rng, 8, '50, 40, 30', 0.25);
      });
      return { floor: std(lino, 0xffffff, 0.5), wall: std(wall, 0xffffff, 0.9), ceil: std(tileTex('#e6e2d4', '#b0aa98', 4, rng, 0.2), 0xffffff, 0.9), trim: std(null, 0x3a4a34, 0.7), panel, floorTile: 4, wallTile: 4.5 };
    }
    case 'pipes': {
      const conc = canvasTex(256, (g, s) => {
        g.fillStyle = '#4a4440'; g.fillRect(0, 0, s, s);
        noiseFill(g, s, rng, 30);
        stains(g, s, rng, 14, '30, 20, 10', 0.45);
        stains(g, s, rng, 6, '120, 60, 20', 0.25);
      });
      return { floor: std(conc, 0x8a8078, 1), wall: std(conc, 0xffffff, 1), ceil: std(conc, 0x6a6460, 1), trim: std(null, 0x6a4a30, 0.5, { metalness: 0.6 }), panel, floorTile: 3, wallTile: 3 };
    }
    case 'labs': {
      const wall = canvasTex(256, (g, s) => {
        g.fillStyle = '#e6ecec'; g.fillRect(0, 0, s, s);
        g.strokeStyle = 'rgba(120, 140, 140, 0.5)'; g.lineWidth = 2;
        for (let x = 0; x <= s; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, s); g.stroke(); }
        g.beginPath(); g.moveTo(0, s * 0.5); g.lineTo(s, s * 0.5); g.stroke();
        noiseFill(g, s, rng, 6);
        stains(g, s, rng, 4, '60, 120, 80', 0.12);
      });
      const floor = canvasTex(256, (g, s) => {
        g.fillStyle = '#9aa4a4'; g.fillRect(0, 0, s, s);
        noiseFill(g, s, rng, 12);
        stains(g, s, rng, 5, '40, 90, 60', 0.18);
      });
      return { floor: std(floor, 0xffffff, 0.35, { metalness: 0.1 }), wall: std(wall, 0xffffff, 0.6), ceil: std(tileTex('#f0f4f4', '#b8c4c4', 4, rng, 0.05), 0xffffff, 0.8), trim: std(null, 0x2a8a6a, 0.5), panel, floorTile: 4, wallTile: 3 };
    }
    case 'field': {
      const grass = canvasTex(256, (g, s) => {
        g.fillStyle = '#3a4a26'; g.fillRect(0, 0, s, s);
        for (let i = 0; i < 2400; i++) { g.fillStyle = `rgba(${40 + rng() * 50}, ${60 + rng() * 50}, ${20 + rng() * 20}, 0.7)`; g.fillRect(rng() * s, rng() * s, 1.5, 4 + rng() * 5); }
        stains(g, s, rng, 8, '30, 26, 16', 0.4);
      });
      const hedge = canvasTex(256, (g, s) => {
        g.fillStyle = '#1a2414'; g.fillRect(0, 0, s, s);
        for (let i = 0; i < 1600; i++) { g.fillStyle = `rgba(${20 + rng() * 30}, ${40 + rng() * 40}, ${15 + rng() * 15}, 0.8)`; g.beginPath(); g.arc(rng() * s, rng() * s, 2 + rng() * 4, 0, 7); g.fill(); }
      });
      return { floor: std(grass, 0xffffff, 1), wall: std(hedge, 0xffffff, 1), ceil: std(null, 0x222222, 1), trim: std(null, 0x5a4a3a, 0.9), panel, floorTile: 6, wallTile: 4 };
    }
    case 'doors': {
      const wall = canvasTex(256, (g, s) => {
        g.fillStyle = '#5a1e1a'; g.fillRect(0, 0, s, s);
        g.fillStyle = 'rgba(180, 120, 60, 0.18)';
        for (let y = 10; y < s; y += 40) for (let x = (y / 40) % 2 ? 0 : 20; x < s; x += 40) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + 8, y + 10); g.lineTo(x, y + 20); g.lineTo(x - 8, y + 10); g.fill(); }
        noiseFill(g, s, rng, 12);
        stains(g, s, rng, 10, '20, 5, 5', 0.35);
      });
      const planks = canvasTex(256, (g, s) => {
        for (let y = 0; y < s; y += 32) { g.fillStyle = `rgb(${90 + rng() * 25}, ${58 + rng() * 15}, ${34 + rng() * 10})`; g.fillRect(0, y, s, 32); g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(0, y, s, 2); }
        noiseFill(g, s, rng, 16);
        stains(g, s, rng, 6, '20, 10, 5', 0.35);
      });
      return { floor: std(planks, 0xffffff, 0.8), wall: std(wall, 0xffffff, 0.9), ceil: std(null, 0x3a2620, 1), trim: std(null, 0x3a2414, 0.7), panel, floorTile: 3, wallTile: 2.5 };
    }
    case 'halls': {
      const conc = canvasTex(256, (g, s) => {
        g.fillStyle = '#3a3a40'; g.fillRect(0, 0, s, s);
        noiseFill(g, s, rng, 22);
        g.fillStyle = 'rgba(0, 0, 0, 0.35)'; g.fillRect(0, s * 0.85, s, s * 0.15);
        stains(g, s, rng, 10, '10, 10, 15', 0.5);
      });
      return { floor: std(conc, 0x55555a, 0.4, { metalness: 0.1 }), wall: std(conc, 0xffffff, 1), ceil: std(conc, 0x2a2a2e, 1), trim: std(null, 0x222226, 0.6), panel, floorTile: 3, wallTile: 3 };
    }
    case 'suburb': {
      const lawn = canvasTex(256, (g, s) => {
        g.fillStyle = '#4a8a32'; g.fillRect(0, 0, s, s);
        for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${70 + rng() * 60}, ${130 + rng() * 60}, ${40 + rng() * 30}, 0.6)`; g.fillRect(rng() * s, rng() * s, 1.5, 3 + rng() * 5); }
        stains(g, s, rng, 10, '20, 18, 10', 0.45);
      });
      const fence = canvasTex(256, (g, s) => {
        for (let x = 0; x < s; x += 32) { g.fillStyle = `rgb(${200 + rng() * 30}, ${180 + rng() * 25}, ${140 + rng() * 20})`; g.fillRect(x, 0, 30, s); g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x + 30, 0, 2, s); }
        noiseFill(g, s, rng, 14);
        stains(g, s, rng, 6, '60, 70, 40', 0.25);
      });
      return { floor: std(lawn, 0xffffff, 1), wall: std(fence, 0xffffff, 1), ceil: std(null, 0x222222, 1), trim: std(null, 0x3a3a3a, 0.5, { metalness: 0.5 }), panel, floorTile: 6, wallTile: 4 };
    }
    case 'corn': {
      const dirt = canvasTex(256, (g, s) => {
        g.fillStyle = '#3a2e20'; g.fillRect(0, 0, s, s);
        noiseFill(g, s, rng, 30);
        for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(${150 + rng() * 60}, ${120 + rng() * 40}, 60, 0.5)`; g.save(); g.translate(rng() * s, rng() * s); g.rotate(rng() * 6); g.fillRect(-4, -0.5, 8, 1); g.restore(); }
        stains(g, s, rng, 8, '15, 10, 5', 0.5);
      });
      const corn = canvasTex(256, (g, s) => {
        g.fillStyle = '#0e140a'; g.fillRect(0, 0, s, s);
        for (let i = 0; i < 70; i++) {
          const x = rng() * s, c = `rgb(${50 + rng() * 50}, ${70 + rng() * 50}, ${25 + rng() * 20})`;
          g.fillStyle = c; g.fillRect(x, 0, 3 + rng() * 2, s);
          g.strokeStyle = c; g.lineWidth = 3;
          for (let q = 0; q < 5; q++) { const y = rng() * s, dir = rng() < 0.5 ? -1 : 1; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + dir * 20, y - 14, x + dir * 38, y + 10); g.stroke(); }
          if (rng() < 0.3) { g.fillStyle = `rgb(${180 + rng() * 40}, ${150 + rng() * 40}, 70)`; g.fillRect(x - 3, rng() * s, 7, 18); }
        }
        stains(g, s, rng, 12, '0, 0, 0', 0.5);
      });
      return { floor: std(dirt, 0xffffff, 1), wall: std(corn, 0xffffff, 1, { side: THREE.DoubleSide }), ceil: std(null, 0x111111, 1), trim: std(null, 0x4a3a24, 0.9), panel, floorTile: 4, wallTile: 5 };
    }
    case 'hospital': {
      const wall = canvasTex(256, (g, s) => {
        g.fillStyle = '#d8e0d4'; g.fillRect(0, 0, s, s);
        const tile = 21;
        for (let y = s * 0.55; y < s; y += tile) for (let x = 0; x < s; x += tile) { g.fillStyle = `rgb(${120 + rng() * 15}, ${170 + rng() * 15}, ${150 + rng() * 15})`; g.fillRect(x + 1, y + 1, tile - 2, tile - 2); }
        g.fillStyle = '#4a6a5a'; g.fillRect(0, s * 0.53, s, 6);
        noiseFill(g, s, rng, 10);
        stains(g, s, rng, 12, '80, 70, 40', 0.3);
        stains(g, s, rng, 3, '90, 20, 15', 0.2);
      });
      wall.wrapT = THREE.ClampToEdgeWrapping;
      const lino = canvasTex(256, (g, s) => {
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#c8ccc8' : '#7a8a8a'; g.fillRect(x * 32, y * 32, 32, 32); }
        noiseFill(g, s, rng, 12);
        stains(g, s, rng, 10, '50, 50, 30', 0.3);
      });
      return { floor: std(lino, 0xffffff, 0.35, { metalness: 0.05 }), wall: std(wall, 0xffffff, 0.8), ceil: std(tileTex('#e0e4dc', '#a8aca4', 4, rng, 0.3), 0xffffff, 0.9), trim: std(null, 0x4a6a5a, 0.6), panel, floorTile: 4, wallTile: 4.5 };
    }
    case 'nursery': {
      const wall = canvasTex(256, (g, s) => {
        for (let x = 0; x < s; x += 32) { g.fillStyle = (x / 32) % 2 ? '#e8d8b8' : '#e0c4c8'; g.fillRect(x, 0, 32, s); }
        // Faded ducks and stars
        for (let i = 0; i < 10; i++) {
          const x = rng() * s, y = rng() * s;
          if (i % 2) { g.fillStyle = 'rgba(230, 200, 90, 0.55)'; g.beginPath(); g.ellipse(x, y, 10, 7, 0, 0, 7); g.fill(); g.beginPath(); g.arc(x + 8, y - 7, 5, 0, 7); g.fill(); g.fillStyle = 'rgba(220, 130, 60, 0.6)'; g.fillRect(x + 12, y - 8, 5, 3); }
          else { g.fillStyle = 'rgba(150, 170, 220, 0.5)'; g.beginPath(); for (let q = 0; q < 10; q++) { const a = (q / 10) * Math.PI * 2, rr = q % 2 ? 4 : 10; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.fill(); }
        }
        noiseFill(g, s, rng, 12);
        stains(g, s, rng, 12, '90, 70, 50', 0.3);
        // Peeling: torn strips showing grey plaster
        for (let i = 0; i < 3; i++) { g.fillStyle = 'rgba(150, 140, 130, 0.8)'; const x = rng() * s, y = rng() * s; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 20 + rng() * 20, y + 4); g.lineTo(x + 10, y + 40 + rng() * 30); g.fill(); }
      });
      const planks = canvasTex(256, (g, s) => {
        for (let y = 0; y < s; y += 42) { g.fillStyle = `rgb(${150 + rng() * 25}, ${110 + rng() * 20}, ${70 + rng() * 15})`; g.fillRect(0, y, s, 42); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y, s, 2); }
        noiseFill(g, s, rng, 14);
        stains(g, s, rng, 6, '40, 25, 10', 0.3);
      });
      return { floor: std(planks, 0xffffff, 0.7), wall: std(wall, 0xffffff, 0.9), ceil: std(null, 0x8a9ab8, 1), trim: std(null, 0xf0e8e0, 0.6), panel, floorTile: 4, wallTile: 4 };
    }
    case 'static': {
      const wall = canvasTex(256, (g, s) => {
        g.fillStyle = '#6a4a28'; g.fillRect(0, 0, s, s);
        for (let y = 0; y < s; y += 64) for (let x = ((y / 64) % 2) * 32; x < s; x += 64) {
          g.fillStyle = 'rgba(210, 130, 40, 0.55)'; g.beginPath(); g.arc(x, y + 32, 22, 0, 7); g.fill();
          g.fillStyle = 'rgba(120, 60, 20, 0.8)'; g.beginPath(); g.arc(x, y + 32, 12, 0, 7); g.fill();
          g.fillStyle = 'rgba(230, 190, 90, 0.5)'; for (let q = 0; q < 6; q++) { const a = q / 6 * Math.PI * 2; g.beginPath(); g.arc(x + Math.cos(a) * 17, y + 32 + Math.sin(a) * 17, 5, 0, 7); g.fill(); }
        }
        noiseFill(g, s, rng, 14);
        stains(g, s, rng, 12, '20, 10, 0', 0.4);
      });
      const shag = canvasTex(256, (g, s) => {
        g.fillStyle = '#4a4a22'; g.fillRect(0, 0, s, s);
        for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(${80 + rng() * 60}, ${80 + rng() * 40}, ${20 + rng() * 20}, 0.6)`; g.fillRect(rng() * s, rng() * s, 1.5, 1.5); }
        stains(g, s, rng, 8, '20, 15, 5', 0.4);
      });
      return { floor: std(shag, 0xffffff, 1), wall: std(wall, 0xffffff, 0.9), ceil: std(null, 0x8a7a60, 1), trim: std(null, 0x3a2412, 0.6), panel, floorTile: 3, wallTile: 3 };
    }
    case 'mannequins': {
      const floor = tileTex('#d8d2c8', '#8a8278', 4, rng, 0.25);
      const wall = canvasTex(256, (g, s) => {
        g.fillStyle = '#b8a890'; g.fillRect(0, 0, s, s);
        for (let x = 0; x < s; x += 64) { g.fillStyle = 'rgba(90, 70, 50, 0.18)'; g.fillRect(x, 0, 4, s); }
        noiseFill(g, s, rng, 12);
        stains(g, s, rng, 10, '60, 40, 30', 0.28);
      });
      return { floor: std(floor, 0xffffff, 0.3, { metalness: 0.05 }), wall: std(wall, 0xffffff, 0.9), ceil: std(null, 0x5a5048, 1), trim: std(null, 0x4a3a2a, 0.7), panel, floorTile: 4, wallTile: 3 };
    }
  }
}

// ---------------------------------------------------------------------------
// One level
// ---------------------------------------------------------------------------

/** A door on a wall (the Room of Doors): the Doorman goes in one and comes out of another. */
export interface DoorSlot { pos: THREE.Vector3; normal: THREE.Vector3; pivot: THREE.Group; open: number; want: number; fake: boolean }

export class DepthsLevel {
  readonly root = new THREE.Group();
  readonly def: LevelDef;
  readonly map: BackroomsMap;
  readonly origin: { x: number; z: number; y: number };
  readonly spawn = new THREE.Vector3();
  readonly spawnYaw = Math.PI / 2;
  /** The one secret wall: walk through it to get to the next level. */
  readonly secret: { a: THREE.Vector3; b: THREE.Vector3; normal: THREE.Vector3; mat: THREE.MeshStandardMaterial | null } = { a: new THREE.Vector3(), b: new THREE.Vector3(), normal: new THREE.Vector3(), mat: null };
  /** Exit door that opens where the monster fell. */
  exit: { at: THREE.Vector3; group: THREE.Group; light: THREE.PointLight } | null = null;
  /** ("Find the way out" levels) the hidden EXIT door, deep in the maze. */
  hiddenExit: { at: THREE.Vector3; normal: THREE.Vector3; glow: THREE.MeshBasicMaterial } | null = null;
  readonly doors: DoorSlot[] = [];
  /** Water surfaces (Poolrooms): the Drowned comes up out of these. */
  readonly pools: THREE.Vector3[] = [];
  /** TVs (the Static Rooms): the Broadcast climbs out of these. */
  readonly tvs: { pos: THREE.Vector3; normal: THREE.Vector3 }[] = [];
  /** Scarecrow posts (the Corn Maze): the Scarecrow hides among them. */
  readonly posts: THREE.Vector3[] = [];
  /** Cells you can get to from the start. */
  readonly reach: Int16Array;
  private readonly colliders: Collider[] = [];
  private readonly blockers: THREE.Object3D[] = [];
  private readonly flat: World['flatZones'][number];
  private readonly lightSpots: THREE.Vector3[] = [];
  private readonly pool: THREE.PointLight[] = [];
  private poolT = 0;
  private readonly panel: THREE.MeshBasicMaterial;
  private readonly anims: ((t: number, dt: number) => void)[] = [];
  private t = 0;
  /** How hard the Eyes are messing with your head (0 = not at all): the last level morphs and fills with fake eyes. */
  illusion = 0;
  /** Where you are (the watching eyes turn to follow you). */
  private readonly focus = new THREE.Vector3();
  private readonly W: number;

  constructor(private readonly scene: THREE.Scene, private readonly world: World, readonly index: number, seed: number) {
    const def = LEVELS[index];
    this.def = def;
    const O = deepOrigin(index);
    this.origin = { x: O.x, z: O.z, y: O.y };
    const { n, cell: C } = def;
    this.W = n * C;
    const W = this.W;
    const rng = mulberry32(seed * 7919 + index * 101);
    // ---- Layout ----
    const mid = Math.floor(n / 2);
    if (def.style === 'open') this.map = new BackroomsMap(seed, { n, cell: C, x0: 0, z0: 0, open: true });
    else if (def.style === 'halls') this.map = this.hallsMap(seed, n, C, rng);
    else this.map = new BackroomsMap(seed + index * 31, { n, cell: C, x0: 0, z0: 0, start: mid, entryRow: -1, loops: def.loops });
    const map = this.map;
    if (def.style === 'doors') {
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        if (map.ew[i][j] === 'open') map.ew[i][j] = 'door';
        if (map.sw[i][j] === 'open') map.sw[i][j] = 'door';
      }
    }
    const startRow = def.style === 'halls' ? this.hallRowNear(mid) : mid;
    this.reach = map.distancesFrom(0, startRow);
    this.spawn.copy(map.center(0, startRow, O.x, O.z, O.y)).add(new THREE.Vector3(C * 0.15, 0.05, 0));
    this.flat = { x0: O.x - 12, x1: O.x + W + 12, z0: O.z - 12, z1: O.z + W + 12, y: O.y };
    world.flatZones.unshift(this.flat);
    // ---- Geometry ----
    const M = themeMats(def.theme, rng, def);
    this.panel = M.panel;
    const k = new Kit(O.x, O.y, O.z);
    const H = def.h, T = 0.25;
    k.box(-1, -0.4, -1, W + 1, 0.0, W + 1, M.floor, { collide: false, tile: M.floorTile });
    if (!SKY(def.theme)) k.box(-1, H, -1, W + 1, H + 0.6, W + 1, M.ceil, { blocker: true, tile: 2 });
    // The secret wall: one stretch of the outer wall, far from the start, that you can walk through
    const secret = this.pickSecret(rng);
    const outerH = def.style === 'open' ? 9 : H;
    for (let c = 0; c < n; c++) {
      const segs: [number, number, number, number, 'W' | 'E' | 'N' | 'S'][] = [
        [-1, c * C, 0, (c + 1) * C, 'W'], [W, c * C, W + 1, (c + 1) * C, 'E'],
        [c * C, -1, (c + 1) * C, 0, 'N'], [c * C, W, (c + 1) * C, W + 1, 'S'],
      ];
      for (const [x0, z0, x1, z1, side] of segs) {
        if (secret.side === side && secret.c === c) continue;
        k.box(x0, -0.4, z0, x1, outerH, z1, M.wall, { blocker: true, tile: M.wallTile });
      }
    }
    for (const [x0, z0, x1, z1] of [[-1, -1, 0, 0], [W, -1, W + 1, 0], [-1, W, 0, W + 1], [W, W, W + 1, W + 1]]) k.box(x0, -0.4, z0, x1, outerH, z1, M.wall, { blocker: true, tile: M.wallTile });
    this.buildSecret(secret, M, k, outerH);
    // Inner walls (runs merged; doorways leave a gap in the middle)
    const dw = Math.min(3, C * 0.42), g0 = (C - dw) / 2, g1 = (C + dw) / 2;
    const dead = (i: number, j: number) => this.reach[i * n + j] < 0;
    const wallX = (x: number, za: number, zb: number) => k.box(x - T, 0, za, x + T, H, zb, M.wall, { blocker: true, tile: M.wallTile });
    const wallZ = (z: number, xa: number, xb: number) => k.box(xa, 0, z - T, xb, H, z + T, M.wall, { blocker: true, tile: M.wallTile });
    const doorways: { x: number; z: number; alongZ: boolean }[] = [];
    if (def.style !== 'open') {
      for (let i = 0; i < n - 1; i++) {
        const x = (i + 1) * C;
        let run = -1;
        for (let j = 0; j <= n; j++) {
          const e = j < n ? map.ew[i][j] : 'open';
          const skip = j < n && e === 'wall' && dead(i, j) && dead(i + 1, j);
          if (e === 'wall' && !skip) { if (run < 0) run = j; continue; }
          if (run >= 0) { wallX(x, run * C, j * C); run = -1; }
          if (e === 'door') { wallX(x, j * C, j * C + g0); wallX(x, j * C + g1, (j + 1) * C); doorways.push({ x, z: (j + 0.5) * C, alongZ: true }); }
        }
      }
      for (let j = 0; j < n - 1; j++) {
        const z = (j + 1) * C;
        let run = -1;
        for (let i = 0; i <= n; i++) {
          const e = i < n ? map.sw[i][j] : 'open';
          const skip = i < n && e === 'wall' && dead(i, j) && dead(i, j + 1);
          if (e === 'wall' && !skip) { if (run < 0) run = i; continue; }
          if (run >= 0) { wallZ(z, run * C, i * C); run = -1; }
          if (e === 'door') { wallZ(z, i * C, i * C + g0); wallZ(z, i * C + g1, (i + 1) * C); doorways.push({ x: (i + 0.5) * C, z, alongZ: false }); }
        }
      }
      // A header over every doorway (not in the corn: it's open to the sky)
      for (const d of SKY(def.theme) ? [] : doorways) {
        if (d.alongZ) k.box(d.x - T, Math.min(H, 3.2), d.z - dw / 2, d.x + T, H, d.z + dw / 2, M.wall, { blocker: true, tile: M.wallTile });
        else k.box(d.x - dw / 2, Math.min(H, 3.2), d.z - T, d.x + dw / 2, H, d.z + T, M.wall, { blocker: true, tile: M.wallTile });
      }
    }
    // ---- Lights: glowing panels in most rooms; a few real lights follow you around ----
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (dead(i, j) || def.lit <= 0) continue;
      if (rng() > def.lit && !(i === 0 && j === startRow)) continue;
      const cx = (i + 0.5) * C, cz = (j + 0.5) * C;
      if (def.theme === 'suburb' && j % 4 !== 1 && i % 5 !== 3) continue; // (street lights only along the roads)
      if (SKY(def.theme)) {
        // Outdoors: a street lamp (or a lantern on a pole in the corn) in the corner of the room
        const lx = cx + C * 0.32, lz = cz + C * 0.32, lh = def.theme === 'corn' ? 2.4 : 4.2;
        k.cyl(lx, lz, 0.07, 0, lh, M.trim, { seg: 8, surface: 'metal' });
        k.box(lx - 0.22, lh, lz - 0.22, lx + 0.22, lh + 0.12, lz + 0.22, M.trim, { collide: false });
        k.box(lx - 0.16, lh - 0.3, lz - 0.16, lx + 0.16, lh, lz + 0.16, M.panel, { collide: false });
        this.lightSpots.push(new THREE.Vector3(O.x + lx, O.y + lh - 0.4, O.z + lz));
        continue;
      }
      const pw = Math.min(1.4, C * 0.18);
      k.box(cx - pw, H - 0.06, cz - 0.45, cx + pw, H, cz + 0.45, M.panel, { collide: false });
      this.lightSpots.push(new THREE.Vector3(O.x + cx, O.y + H - 0.4, O.z + cz));
    }
    for (let i = 0; i < 5; i++) {
      const l = new THREE.PointLight(def.lightColor, 0, Math.max(14, C * 2.2), 1.3);
      this.root.add(l);
      this.pool.push(l);
    }
    // ---- Theme decorations ----
    this.decorate(k, M, rng, doorways, dw, startRow);
    if (def.find) { this.buildMarker(); this.buildHiddenExit(k, rng); }
    const blocker = k.build(this.root);
    if (blocker) this.blockers.push(blocker);
    for (const c of k.colliders) { world.dynamicColliders.push(c); this.colliders.push(c); }
    for (const b of this.blockers) world.extraBlockers.push(b);
    scene.add(this.root);
  }

  /** Long, dark hallways: long east-west corridors, joined here and there by short north-south ones. */
  private hallsMap(seed: number, n: number, C: number, rng: Rng): BackroomsMap {
    const m = new BackroomsMap(seed, { n, cell: C, x0: 0, z0: 0, open: true });
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { m.ew[i][j] = 'wall'; m.sw[i][j] = 'wall'; }
    const rows: number[] = [];
    for (let j = 1; j < n - 1; j += 3) rows.push(j);
    for (const j of rows) for (let i = 0; i < n - 1; i++) m.ew[i][j] = 'open';
    for (let r = 0; r < rows.length - 1; r++) {
      const a = rows[r], b = rows[r + 1];
      const links = 2 + Math.floor(rng() * 2);
      for (let q = 0; q < links; q++) {
        const i = q === 0 ? n - 1 - Math.floor(rng() * 3) : Math.floor(rng() * n);
        for (let j = a; j < b; j++) m.sw[i][j] = 'open';
      }
    }
    // Side rooms off the corridors (dead ends to hide in… or get trapped in)
    for (let k = 0; k < n; k++) {
      const j = rows[Math.floor(rng() * rows.length)], i = 2 + Math.floor(rng() * (n - 4));
      if (j + 1 < n && rng() < 0.5) m.sw[i][j] = m.sw[i][j] === 'wall' ? 'door' : m.sw[i][j];
      else if (j - 1 >= 0) m.sw[i][j - 1] = m.sw[i][j - 1] === 'wall' ? 'door' : m.sw[i][j - 1];
    }
    return m;
  }

  private hallRowNear(j0: number): number {
    let best = 1;
    for (let j = 1; j < this.def.n - 1; j += 3) if (Math.abs(j - j0) < Math.abs(best - j0)) best = j;
    return best;
  }

  /** A stretch of outer wall a long way (through the maze) from the start. */
  private pickSecret(rng: Rng): { side: 'W' | 'E' | 'N' | 'S'; c: number } {
    const n = this.def.n, d = this.reach;
    let max = 0;
    for (let i = 0; i < d.length; i++) max = Math.max(max, d[i]);
    const opts: { side: 'W' | 'E' | 'N' | 'S'; c: number }[] = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const v = d[i * n + j];
      if (v < max * 0.6) continue;
      if (i === n - 1) opts.push({ side: 'E', c: j });
      if (j === 0) opts.push({ side: 'N', c: i });
      if (j === n - 1) opts.push({ side: 'S', c: i });
      if (i === 0 && v > max * 0.75) opts.push({ side: 'W', c: j });
    }
    return opts.length ? opts[Math.floor(rng() * opts.length)] : { side: 'E', c: n - 1 };
  }

  /** The secret wall looks just like the others (a tiny shimmer if you look closely), with a dim passage behind it. */
  private buildSecret(s: { side: 'W' | 'E' | 'N' | 'S'; c: number }, M: Mats, k: Kit, H: number): void {
    const C = this.def.cell, W = this.W, O = this.origin;
    const a0 = s.c * C, a1 = (s.c + 1) * C;
    const D = 3.5;
    const mat = (M.wall as THREE.MeshStandardMaterial).clone();
    mat.emissive = new THREE.Color(0x000000);
    this.secret.mat = mat;
    const dark = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 1 });
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 2.5, 2.5) });
    let x0: number, x1: number, z0: number, z1: number;
    const Hc = Math.min(H, 4);
    if (s.side === 'E' || s.side === 'W') {
      const xa = s.side === 'E' ? W : -1, xb = s.side === 'E' ? W + 1 : 0;
      k.box(xa, -0.4, a0, xb, H, a1, mat, { collide: false, tile: M.wallTile });
      const out = s.side === 'E' ? 1 : -1;
      x0 = s.side === 'E' ? W + 1 : -1 - D; x1 = s.side === 'E' ? W + 1 + D : -1;
      z0 = a0; z1 = a1;
      k.box(x0, -0.4, z0 - 0.5, x1, Hc, z0, dark, { blocker: true });
      k.box(x0, -0.4, z1, x1, Hc, z1 + 0.5, dark, { blocker: true });
      k.box(out > 0 ? x1 : x0 - 0.5, -0.4, z0, out > 0 ? x1 + 0.5 : x0, Hc, z1, dark, { blocker: true });
      k.box(out > 0 ? x1 - 0.05 : x0, 0.6, (z0 + z1) / 2 - 0.8, out > 0 ? x1 : x0 + 0.05, 2.8, (z0 + z1) / 2 + 0.8, glow, { collide: false });
      this.secret.a.set(O.x + (s.side === 'E' ? W : 0), O.y, O.z + a0);
      this.secret.b.set(O.x + (s.side === 'E' ? W : 0), O.y, O.z + a1);
      this.secret.normal.set(out, 0, 0);
    } else {
      const za = s.side === 'S' ? W : -1, zb = s.side === 'S' ? W + 1 : 0;
      k.box(a0, -0.4, za, a1, H, zb, mat, { collide: false, tile: M.wallTile });
      const out = s.side === 'S' ? 1 : -1;
      z0 = s.side === 'S' ? W + 1 : -1 - D; z1 = s.side === 'S' ? W + 1 + D : -1;
      x0 = a0; x1 = a1;
      k.box(x0 - 0.5, -0.4, z0, x0, Hc, z1, dark, { blocker: true });
      k.box(x1, -0.4, z0, x1 + 0.5, Hc, z1, dark, { blocker: true });
      k.box(x0, -0.4, out > 0 ? z1 : z0 - 0.5, x1, Hc, out > 0 ? z1 + 0.5 : z0, dark, { blocker: true });
      k.box((x0 + x1) / 2 - 0.8, 0.6, out > 0 ? z1 - 0.05 : z0, (x0 + x1) / 2 + 0.8, 2.8, out > 0 ? z1 : z0 + 0.05, glow, { collide: false });
      this.secret.a.set(O.x + a0, O.y, O.z + (s.side === 'S' ? W : 0));
      this.secret.b.set(O.x + a1, O.y, O.z + (s.side === 'S' ? W : 0));
      this.secret.normal.set(0, 0, out);
    }
    k.box(x0, Hc, z0, x1, Hc + 0.4, z1, dark, { blocker: true });
  }

  /** A little marker on the secret wall (find-the-way-out levels): a chalk paw print and an arrow. */
  private buildMarker(): void {
    const n = this.secret.normal;
    const tex = canvasTex(128, (g, s) => {
      g.clearRect(0, 0, s, s);
      g.fillStyle = 'rgba(255, 255, 255, 0.92)';
      // A hamster paw print
      g.beginPath(); g.ellipse(64, 78, 20, 16, 0, 0, 7); g.fill();
      for (const [x, y] of [[38, 50], [54, 40], [74, 40], [90, 50]]) { g.beginPath(); g.ellipse(x, y, 7, 9, 0, 0, 7); g.fill(); }
      // and a little arrow pointing at the wall
      g.strokeStyle = 'rgba(255, 255, 255, 0.92)'; g.lineWidth = 6; g.lineCap = 'round';
      g.beginPath(); g.moveTo(40, 112); g.lineTo(88, 112); g.moveTo(76, 102); g.lineTo(88, 112); g.lineTo(76, 122); g.stroke();
    });
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.3, 1.1, 0.5), transparent: true, depthWrite: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.55), mat);
    const mid = this.secretMid;
    m.position.set(mid.x - n.x * 0.03, this.origin.y + 1.05, mid.z - n.z * 0.03);
    m.lookAt(m.position.clone().sub(n));
    this.root.add(m);
    this.anims.push((t) => { const k = 0.85 + Math.sin(t * 2) * 0.15; mat.color.setRGB(1.3 * k, 1.1 * k, 0.5 * k); });
  }

  /** The hidden EXIT door: in a wall of a room far from the start (no beacon: you have to explore). */
  private buildHiddenExit(k: Kit, rng: Rng): void {
    const n = this.def.n, d = this.reach, O = this.origin, H = this.def.h;
    let max = 0;
    for (let i = 0; i < d.length; i++) max = Math.max(max, d[i]);
    const sm = this.secretMid;
    const opts: { pos: THREE.Vector3; normal: THREE.Vector3 }[] = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (d[i * n + j] < max * 0.65) continue;
      for (const f of this.map.wallFaces(i, j, 0, 0, 0)) {
        if (Math.hypot(O.x + f.pos.x - sm.x, O.z + f.pos.z - sm.z) < this.def.cell * 2.5) continue;
        opts.push(f);
      }
    }
    if (!opts.length) return;
    const f = opts[Math.floor(rng() * opts.length)];
    const along = new THREE.Vector3(-f.normal.z, 0, f.normal.x);
    const ax = Math.abs(along.x) > 0.5;
    const c = f.pos.clone().addScaledVector(f.normal, 0.03);
    const frame = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.6 });
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 3.0, 1.4) });
    const bx = (u0: number, u1: number, y0: number, y1: number, t: number, m: THREE.Material) => {
      const a = c.clone().addScaledVector(along, u0), b = c.clone().addScaledVector(along, u1);
      k.box(Math.min(a.x, b.x) - (ax ? 0 : t), y0, Math.min(a.z, b.z) - (ax ? t : 0), Math.max(a.x, b.x) + (ax ? 0 : t), y1, Math.max(a.z, b.z) + (ax ? t : 0), m, { collide: false });
    };
    // Green light pouring out round a door left a crack open
    bx(-0.6, 0.6, 0, 2.3, 0.02, glow);
    bx(-0.72, -0.6, 0, 2.42, 0.08, frame);
    bx(0.6, 0.72, 0, 2.42, 0.08, frame);
    bx(-0.72, 0.72, 2.3, 2.42, 0.08, frame);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.25, 0.06), new THREE.MeshStandardMaterial({ color: 0x3a2a20, roughness: 0.7 }));
    leaf.geometry.translate(0.575, 1.125, 0);
    const hinge = c.clone().addScaledVector(along, -0.58).addScaledVector(f.normal, 0.05);
    leaf.position.set(O.x + hinge.x, O.y, O.z + hinge.z);
    leaf.rotation.y = Math.atan2(along.x, along.z) - Math.PI / 2 - 0.35;
    this.root.add(leaf);
    // A little EXIT sign above it
    const sign = canvasTex(128, (g) => { g.fillStyle = '#062a0a'; g.fillRect(0, 0, 128, 48); g.fillStyle = '#6aff7a'; g.font = 'bold 32px sans-serif'; g.textAlign = 'center'; g.fillText('EXIT', 64, 36); });
    sign.wrapS = sign.wrapT = THREE.ClampToEdgeWrapping;
    sign.repeat.set(1, 0.375);
    const sm2 = new THREE.MeshBasicMaterial({ map: sign, color: new THREE.Color(1.6, 1.6, 1.6) });
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.26), sm2);
    sg.position.set(O.x + c.x + f.normal.x * 0.03, O.y + Math.min(H - 0.3, 2.7), O.z + c.z + f.normal.z * 0.03);
    sg.lookAt(sg.position.clone().add(f.normal));
    this.root.add(sg);
    this.hiddenExit = { at: new THREE.Vector3(O.x + c.x, O.y, O.z + c.z).addScaledVector(f.normal, 0.5), normal: f.normal.clone(), glow };
    this.anims.push((t) => { const k2 = Math.random() < 0.03 ? 0.3 : 1; glow.color.setRGB(1.2 * k2, (2.6 + Math.sin(t * 3) * 0.4) * k2, 1.4 * k2); });
  }

  /** Standing in the hidden EXIT door? */
  atHiddenExit(p: THREE.Vector3): boolean {
    const e = this.hiddenExit;
    return !!e && Math.hypot(p.x - e.at.x, p.z - e.at.z) < 1.0 && Math.abs(p.y - e.at.y) < 2;
  }

  /** Has this point gone through the secret wall? */
  throughSecret(p: THREE.Vector3): boolean {
    const s = this.secret, n = s.normal;
    const along = n.x !== 0 ? p.z : p.x;
    const lo = n.x !== 0 ? Math.min(s.a.z, s.b.z) : Math.min(s.a.x, s.b.x);
    const hi = n.x !== 0 ? Math.max(s.a.z, s.b.z) : Math.max(s.a.x, s.b.x);
    if (along < lo - 0.5 || along > hi + 0.5) return false;
    const out = n.x !== 0 ? (p.x - s.a.x) * n.x : (p.z - s.a.z) * n.z;
    return out > 1.4;
  }

  /** Where the secret wall is (for the hint once you've been here a while). */
  get secretMid(): THREE.Vector3 {
    return this.secret.a.clone().add(this.secret.b).multiplyScalar(0.5);
  }

  inside(p: THREE.Vector3): boolean {
    const O = this.origin;
    return p.x > O.x - 8 && p.x < O.x + this.W + 8 && p.z > O.z - 8 && p.z < O.z + this.W + 8 && p.y > O.y - 20;
  }

  /** The monster fell: a glowing exit door opens on the spot. */
  openExit(at: THREE.Vector3): void {
    if (this.exit) return;
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.6 });
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 3.2, 1.8), transparent: true, opacity: 0.9, side: THREE.DoubleSide });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.6, 0.18), wood);
      post.position.set(s * 0.8, 1.3, 0);
      g.add(post);
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.18, 0.18), wood);
    top.position.y = 2.6;
    g.add(top);
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 2.5), glow);
    fill.position.y = 1.25;
    g.add(fill);
    const fill2 = fill.clone();
    fill2.rotation.y = Math.PI / 2;
    g.add(fill2);
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const x = c.getContext('2d')!;
    x.fillStyle = '#0a3a12'; x.fillRect(0, 0, 256, 64);
    x.fillStyle = '#8aff9a'; x.font = 'bold 44px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('EXIT ➜', 128, 34);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.25), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
      sign.position.set(Math.sin(r) * 0.12, 2.95, Math.cos(r) * 0.12);
      sign.rotation.y = r;
      g.add(sign);
    }
    const light = new THREE.PointLight(0x7aff8a, 6, 12, 1.4);
    light.position.y = 1.4;
    g.add(light);
    g.position.set(at.x, this.origin.y, at.z);
    this.root.add(g);
    this.exit = { at: g.position.clone(), group: g, light };
  }

  /** Lights flicker with `k` (1 = steady, 0 = black). */
  update(dt: number, focus: THREE.Vector3, k: number): void {
    this.focus.copy(focus);
    this.t += dt;
    const t = this.t;
    for (const a of this.anims) a(t, dt);
    const def = this.def;
    this.panel.color.setRGB(def.panel[0] * k, def.panel[1] * k, def.panel[2] * k);
    this.poolT -= dt;
    if (this.poolT <= 0) {
      this.poolT = 0.3;
      const near = this.lightSpots.map((s) => ({ s, d: s.distanceToSquared(focus) })).sort((a, b) => a.d - b.d).slice(0, this.pool.length);
      this.pool.forEach((l, i) => { const s = near[i]; l.userData.on = !!s; if (s) l.position.copy(s.s); });
    }
    for (const l of this.pool) l.intensity = l.userData.on ? def.lightI * k : 0;
    // The secret wall shimmers, very faintly, when you're close to it
    if (this.secret.mat) {
      const d = this.secretMid.distanceTo(focus);
      const e = d < 7 ? (1 - d / 7) * (0.05 + Math.max(0, Math.sin(t * 2.3)) * 0.07) : 0;
      this.secret.mat.emissive.setRGB(e, e * 0.9, e * 1.2);
    }
    if (this.exit) {
      this.exit.group.rotation.y += dt * 0.6;
      this.exit.light.intensity = 5 + Math.sin(t * 4) * 1.5;
    }
    // Doors swing open toward whoever's close (and shut again slowly)
    for (const d of this.doors) {
      d.open += (d.want - d.open) * Math.min(1, dt * (d.want > d.open ? 5 : 1.2));
      d.pivot.rotation.y = -d.open * 1.6;
      d.want = 0;
    }
  }

  /** Open any real doorway door near these points (you, the monster). */
  pushDoors(p: THREE.Vector3, r = 2.4): void {
    for (const d of this.doors) if (!d.fake && Math.abs(d.pos.x - p.x) < r && Math.abs(d.pos.z - p.z) < r) d.want = 1;
  }

  dispose(): void {
    const w = this.world;
    for (const c of this.colliders) { const i = w.dynamicColliders.indexOf(c); if (i >= 0) w.dynamicColliders.splice(i, 1); }
    for (const b of this.blockers) { const i = w.extraBlockers.indexOf(b); if (i >= 0) w.extraBlockers.splice(i, 1); }
    const fi = w.flatZones.indexOf(this.flat);
    if (fi >= 0) w.flatZones.splice(fi, 1);
    this.root.removeFromParent();
    const mats = new Set<THREE.Material>();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh && !(o as THREE.InstancedMesh).isInstancedMesh) return;
      m.geometry.dispose();
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x);
    });
    for (const m of mats) { for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose(); m.dispose(); }
  }

  // -------------------------------------------------------------------------
  // Decorations, per theme
  // -------------------------------------------------------------------------

  private decorate(k: Kit, M: Mats, rng: Rng, doorways: { x: number; z: number; alongZ: boolean }[], dw: number, startRow: number): void {
    const def = this.def, n = def.n, C = def.cell, H = def.h, O = this.origin;
    const rooms: [number, number][] = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (this.reach[i * n + j] >= 0 && !(i <= 1 && Math.abs(j - startRow) <= 1)) rooms.push([i, j]);
    const cx = (i: number) => (i + 0.5) * C, cz = (j: number) => (j + 0.5) * C;
    const std = (color: number, rough = 0.8, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });
    const glowMat = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) });
    const add = (o: THREE.Object3D) => { this.root.add(o); return o; };
    const W = this.W;
    // Baseboards everywhere indoors
    if (!SKY(def.theme) && def.theme !== 'halls') {
      k.box(0, 0, 0, W, 0.18, 0.06, M.trim, { collide: false });
      k.box(0, 0, W - 0.06, W, 0.18, W, M.trim, { collide: false });
    }
    switch (def.theme) {
      case 'backrooms': {
        // Old pillars in the big halls, a wet patch or two, and a lonely chair
        const chair = std(0x6a5a3a);
        for (const [i, j] of rooms) {
          const r = rng();
          if (r < 0.06) {
            const x = cx(i) + (rng() - 0.5) * 3, z = cz(j) + (rng() - 0.5) * 3;
            k.box(x - 0.3, 0.45, z - 0.3, x + 0.3, 0.52, z + 0.3, chair, { collide: false });
            for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(x + dx * 0.25 - 0.03, 0, z + dz * 0.25 - 0.03, x + dx * 0.25 + 0.03, 0.45, z + dz * 0.25 + 0.03, chair, { collide: false });
            k.box(x - 0.3, 0.52, z + 0.24, x + 0.3, 1.1, z + 0.3, chair, { collide: false });
            k.colliders.push({ kind: 'box', minX: O.x + x - 0.3, maxX: O.x + x + 0.3, minY: O.y, maxY: O.y + 0.52, minZ: O.z + z - 0.3, maxZ: O.z + z + 0.3, surface: 'wood' });
          } else if (r < 0.14) {
            k.cyl(cx(i) + C * 0.3, cz(j) + C * 0.3, 0.35, 0, H, M.wall, { tile: 2 });
          } else if (r < 0.2) {
            const wet = new THREE.Mesh(new THREE.CircleGeometry(0.8 + rng() * 1.2, 20), new THREE.MeshStandardMaterial({ color: 0x3a3418, roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.55 }));
            wet.rotation.x = -Math.PI / 2;
            wet.position.set(O.x + cx(i) + (rng() - 0.5) * 3, O.y + 0.012, O.z + cz(j) + (rng() - 0.5) * 3);
            add(wet);
          }
        }
        break;
      }
      case 'pool': {
        // Sunken pools of still water (the floor is raised around them), with ladders; tiled pillars
        const water = new THREE.MeshStandardMaterial({ color: 0x3ac8e0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.62, emissive: 0x0a3a44, emissiveIntensity: 0.6 });
        const wtex = canvasTex(128, (g, s) => {
          g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s);
          g.strokeStyle = 'rgba(180, 240, 255, 0.8)'; g.lineWidth = 2;
          for (let i = 0; i < 14; i++) { g.beginPath(); const y = rng() * s; g.moveTo(0, y); for (let x = 0; x <= s; x += 16) g.lineTo(x, y + Math.sin(x * 0.1 + i) * 4); g.stroke(); }
        });
        water.map = wtex;
        wtex.repeat.set(2, 2);
        this.anims.push((t) => { wtex.offset.set(t * 0.02, t * 0.013); });
        const metal = std(0xd0d8dc, 0.3, { metalness: 0.8 });
        for (const [i, j] of rooms) {
          const r = rng();
          if (r < 0.4) {
            const s = C * (0.28 + rng() * 0.1), x = cx(i), z = cz(j);
            const m = new THREE.Mesh(new THREE.PlaneGeometry(s * 2, s * 2), water);
            m.rotation.x = -Math.PI / 2;
            m.position.set(O.x + x, O.y + 0.06, O.z + z);
            add(m);
            k.box(x - s - 0.12, 0, z - s - 0.12, x + s + 0.12, 0.05, z + s + 0.12, M.trim, { collide: false });
            this.pools.push(new THREE.Vector3(O.x + x, O.y, O.z + z));
            // Ladder
            for (const dx of [-0.25, 0.25]) k.cyl(x + dx, z - s + 0.1, 0.03, 0, 0.9, metal, { collide: false, seg: 6 });
            k.box(x - 0.27, 0.88, z - s + 0.07, x + 0.27, 0.92, z - s + 0.13, metal, { collide: false });
          } else if (r < 0.55) {
            for (const [dx, dz] of [[-1, -1], [1, 1]]) k.box(cx(i) + dx * C * 0.25 - 0.4, 0, cz(j) + dz * C * 0.25 - 0.4, cx(i) + dx * C * 0.25 + 0.4, H, cz(j) + dz * C * 0.25 + 0.4, M.wall, { tile: 2 });
          }
        }
        break;
      }
      case 'party': {
        const cols = [0xff4a6a, 0x4ab8ff, 0xffd23a, 0x7aff5a, 0xb86aff, 0xff8a3a];
        const balloonGeo = new THREE.SphereGeometry(0.32, 14, 12);
        balloonGeo.scale(1, 1.2, 1);
        const balloonMats = cols.map((c) => std(c, 0.25, { metalness: 0.1 }));
        const string = new THREE.LineBasicMaterial({ color: 0xdddddd });
        const table = std(0xf0f0f0, 0.7), cake = std(0xf4d0e0, 0.6), icing = std(0x7a3a2a, 0.5), flame = glowMat(4, 2.4, 0.6);
        for (const [i, j] of rooms) {
          const r = rng();
          if (r < 0.45) {
            // A bunch of balloons, bobbing
            const grp = new THREE.Group();
            const bx = cx(i) + (rng() - 0.5) * C * 0.5, bz = cz(j) + (rng() - 0.5) * C * 0.5;
            const cnt = 3 + Math.floor(rng() * 5);
            for (let q = 0; q < cnt; q++) {
              const b = new THREE.Mesh(balloonGeo, balloonMats[Math.floor(rng() * balloonMats.length)]);
              const hx = (rng() - 0.5) * 0.9, hz = (rng() - 0.5) * 0.9, hy = 2.2 + rng() * 1.6;
              b.position.set(hx, hy, hz);
              grp.add(b);
              const lg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(hx, hy - 0.38, hz), new THREE.Vector3(0, 0.9, 0)]);
              grp.add(new THREE.Line(lg, string));
            }
            grp.position.set(O.x + bx, O.y, O.z + bz);
            add(grp);
            const ph = rng() * 6;
            this.anims.push((t) => { grp.position.y = O.y + Math.sin(t * 0.8 + ph) * 0.08; grp.rotation.y = Math.sin(t * 0.3 + ph) * 0.3; });
            k.box(bx - 0.15, 0, bz - 0.15, bx + 0.15, 0.9, bz + 0.15, std(0x888888), { collide: false });
          } else if (r < 0.65) {
            // A party table with a cake and lit candles
            const x = cx(i), z = cz(j);
            k.box(x - 1.2, 0.85, z - 0.7, x + 1.2, 0.95, z + 0.7, table, { surface: 'wood' });
            for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(x + dx * 1.05 - 0.05, 0, z + dz * 0.55 - 0.05, x + dx * 1.05 + 0.05, 0.85, z + dz * 0.55 + 0.05, table, { collide: false });
            k.cyl(x, z, 0.4, 0.95, 1.25, cake, { collide: false });
            k.cyl(x, z, 0.28, 1.25, 1.48, cake, { collide: false });
            k.cyl(x, z, 0.29, 1.4, 1.5, icing, { collide: false });
            for (let q = 0; q < 5; q++) {
              const a = (q / 5) * Math.PI * 2;
              k.cyl(x + Math.cos(a) * 0.17, z + Math.sin(a) * 0.17, 0.015, 1.5, 1.66, std(cols[q % cols.length]), { collide: false, seg: 5 });
              k.cone(x + Math.cos(a) * 0.17, z + Math.sin(a) * 0.17, 0.02, 1.66, 0.05, flame, 5);
            }
            // Party hats left lying around
            for (let q = 0; q < 3; q++) k.cone(x + (rng() - 0.5) * 2, z + (rng() - 0.5) * 1.2, 0.09, 0.95, 0.25, balloonMats[q % 6], 10);
          }
        }
        // Streamers along the top of the walls, and "HAPPY BIRTHDAY" banners with something else scrawled over them
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
          if (this.reach[i * n + j] < 0) continue;
          for (const f of this.map.wallFaces(i, j, 0, 0, 0)) {
            if (rng() > 0.4) continue;
            const along = new THREE.Vector3(-f.normal.z, 0, f.normal.x);
            const pts: THREE.Vector3[] = [];
            for (let q = 0; q <= 10; q++) {
              const u = (q / 10 - 0.5) * C * 0.85;
              pts.push(new THREE.Vector3(O.x + f.pos.x + along.x * u + f.normal.x * 0.08, O.y + H - 0.35 - Math.sin((q / 10) * Math.PI * 3) ** 2 * 0.45, O.z + f.pos.z + along.z * u + f.normal.z * 0.08));
            }
            const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, 0.03, 4), balloonMats[Math.floor(rng() * 6)]);
            add(tube);
          }
        }
        const banner = canvasTex(512, (g) => {
          g.fillStyle = '#fff2a8'; g.fillRect(0, 0, 512, 512);
          g.fillStyle = '#ff4a8a'; g.font = 'bold 64px sans-serif'; g.textAlign = 'center';
          g.fillText('HAPPY BIRTHDAY', 256, 120);
          g.fillStyle = 'rgba(120, 0, 0, 0.85)'; g.font = 'bold 72px serif';
          g.save(); g.translate(256, 330); g.rotate(-0.08); g.fillText('STAY FOREVER', 0, 0); g.restore();
        });
        const bm = new THREE.MeshBasicMaterial({ map: banner, color: 0x9a9a8a, side: THREE.DoubleSide });
        let placed = 0;
        for (const [i, j] of rooms) {
          if (placed > 10 || rng() > 0.15) continue;
          const f = this.map.wallFaces(i, j, O.x, O.z, O.y)[0];
          if (!f) continue;
          const b = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.3), bm);
          b.position.copy(f.pos).addScaledVector(f.normal, 0.05).setY(O.y + 2.4);
          b.lookAt(b.position.clone().add(f.normal));
          add(b);
          placed++;
        }
        break;
      }
      case 'school': {
        const locker = canvasTex(128, (g, s) => {
          g.fillStyle = '#4a6a9a'; g.fillRect(0, 0, s, s);
          g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(s / 2 - 1, 0, 2, s);
          for (const x of [0, s / 2]) { for (let y = 12; y < 40; y += 6) g.fillRect(x + 12, y, s / 2 - 24, 2); g.fillStyle = '#c0c0c0'; g.fillRect(x + s / 2 - 14, s * 0.55, 4, 14); g.fillStyle = 'rgba(0,0,0,0.35)'; }
        });
        const lockerMat = new THREE.MeshStandardMaterial({ map: locker, roughness: 0.5, metalness: 0.4 });
        const wood = std(0x9a6a3a, 0.7), steel = std(0x5a5a5a, 0.5, { metalness: 0.6 });
        const board = canvasTex(512, (g) => {
          g.fillStyle = '#1e3a26'; g.fillRect(0, 0, 512, 256);
          g.fillStyle = 'rgba(255,255,255,0.75)'; g.font = '34px serif';
          g.fillText('2 + 2 = 5', 30, 60);
          g.fillText('YOU ARE LATE', 30, 120);
          g.font = '28px serif'; g.fillText('no running in the halls', 30, 180);
          g.fillText('it can hear you', 30, 230);
        });
        const boardMat = new THREE.MeshBasicMaterial({ map: board, color: 0x8a8a8a });
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
          if (this.reach[i * n + j] < 0) continue;
          const faces = this.map.wallFaces(i, j, 0, 0, 0);
          const classroom = (i * 7 + j * 3) % 4 === 0;
          for (const f of faces) {
            const along = new THREE.Vector3(-f.normal.z, 0, f.normal.x);
            if (!classroom && rng() < 0.7) {
              // A row of lockers
              const L = C * 0.7, d = 0.45;
              const c = f.pos.clone().addScaledVector(f.normal, d / 2);
              const ax = Math.abs(along.x) > 0.5;
              k.box(ax ? c.x - L / 2 : c.x - d / 2, 0, ax ? c.z - d / 2 : c.z - L / 2, ax ? c.x + L / 2 : c.x + d / 2, 1.9, ax ? c.z + d / 2 : c.z + L / 2, lockerMat, { surface: 'metal', tile: 0.9 });
            } else if (classroom && rng() < 0.5) {
              const b = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.5), boardMat);
              b.position.set(O.x + f.pos.x + f.normal.x * 0.04, O.y + 1.9, O.z + f.pos.z + f.normal.z * 0.04);
              b.lookAt(b.position.clone().add(f.normal));
              add(b);
            }
          }
          if (classroom) {
            // Rows of little desks
            for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
              if (rng() < 0.2) continue;
              const x = cx(i) + a * 2.2, z = cz(j) + b * 2.2;
              const tip = rng() < 0.15;
              if (tip) { k.box(x - 0.5, 0, z - 0.35, x + 0.5, 0.06, z + 0.35, wood, { collide: false }); continue; }
              k.box(x - 0.5, 0.72, z - 0.35, x + 0.5, 0.78, z + 0.35, wood, { surface: 'wood' });
              for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(x + dx * 0.44 - 0.02, 0, z + dz * 0.29 - 0.02, x + dx * 0.44 + 0.02, 0.72, z + dz * 0.29 + 0.02, steel, { collide: false });
              k.box(x - 0.22, 0.42, z + 0.5, x + 0.22, 0.46, z + 0.9, wood, { collide: false });
              k.box(x - 0.22, 0.46, z + 0.88, x + 0.22, 0.9, z + 0.92, wood, { collide: false });
            }
          }
        }
        // Clocks stuck at the same minute
        const clockTex = canvasTex(128, (g, s) => {
          g.fillStyle = '#f4f0e0'; g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 4, 0, 7); g.fill();
          g.strokeStyle = '#222'; g.lineWidth = 5; g.stroke();
          g.lineWidth = 4; g.beginPath(); g.moveTo(s / 2, s / 2); g.lineTo(s / 2, 18); g.stroke();
          g.beginPath(); g.moveTo(s / 2, s / 2); g.lineTo(s / 2 + 26, s / 2 + 22); g.stroke();
        });
        const clockMat = new THREE.MeshBasicMaterial({ map: clockTex, transparent: true, color: 0xb0b0a0 });
        for (const [i, j] of rooms) {
          if (rng() > 0.12) continue;
          const f = this.map.wallFaces(i, j, O.x, O.z, O.y)[0];
          if (!f) continue;
          const cl = new THREE.Mesh(new THREE.CircleGeometry(0.35, 24), clockMat);
          cl.position.copy(f.pos).addScaledVector(f.normal, 0.04).setY(O.y + 3.3);
          cl.lookAt(cl.position.clone().add(f.normal));
          add(cl);
        }
        break;
      }
      case 'pipes': {
        // Pipes along every wall at different heights, some up into the ceiling, valves, and hissing steam
        const pipeMats = [std(0x6a5a4a, 0.5, { metalness: 0.7 }), std(0x8a3a20, 0.6, { metalness: 0.5 }), std(0x3a4a3a, 0.6, { metalness: 0.6 })];
        const valve = std(0xb02020, 0.5, { metalness: 0.3 });
        const bulb = glowMat(3, 1.6, 0.5);
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
          if (this.reach[i * n + j] < 0) continue;
          for (const f of this.map.wallFaces(i, j, 0, 0, 0)) {
            const along = new THREE.Vector3(-f.normal.z, 0, f.normal.x);
            const cnt = 1 + Math.floor(rng() * 3);
            for (let q = 0; q < cnt; q++) {
              const y = 0.4 + rng() * (H - 0.8), r = 0.06 + rng() * 0.14, off = r + 0.05;
              const c = f.pos.clone().addScaledVector(f.normal, off);
              const g = new THREE.CylinderGeometry(r, r, C, 10);
              g.rotateZ(Math.PI / 2);
              if (Math.abs(along.z) > 0.5) g.rotateY(Math.PI / 2);
              g.translate(c.x, y, c.z);
              k.add(g, pipeMats[Math.floor(rng() * 3)]);
              if (rng() < 0.2) {
                const v = new THREE.TorusGeometry(r + 0.08, 0.025, 6, 12);
                if (Math.abs(along.x) > 0.5) v.rotateY(Math.PI / 2);
                v.translate(c.x + f.normal.x * (r + 0.04), y, c.z + f.normal.z * (r + 0.04));
                k.add(v, valve);
              }
            }
            if (rng() < 0.25) {
              const r = 0.12 + rng() * 0.1, u = (rng() - 0.5) * C * 0.7;
              k.cyl(f.pos.x + along.x * u + f.normal.x * (r + 0.05), f.pos.z + along.z * u + f.normal.z * (r + 0.05), r, 0, H, pipeMats[Math.floor(rng() * 3)], { collide: false });
            }
          }
          // Caged bulbs instead of panels in some rooms
          if (rng() < 0.3) k.box(cx(i) - 0.08, H - 0.5, cz(j) - 0.08, cx(i) + 0.08, H - 0.34, cz(j) + 0.08, bulb, { collide: false });
        }
        // Steam vents
        const steamTex = canvasTex(64, (g, s) => { const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, s, s); });
        const steamMat = new THREE.SpriteMaterial({ map: steamTex, color: 0xd8c8b8, transparent: true, depthWrite: false, opacity: 0.5 });
        for (const [i, j] of rooms) {
          if (rng() > 0.12) continue;
          const at = new THREE.Vector3(O.x + cx(i) + (rng() - 0.5) * 2, O.y, O.z + cz(j) + (rng() - 0.5) * 2);
          k.cyl(at.x - O.x, at.z - O.z, 0.25, 0, 0.12, pipeMats[0], { collide: false });
          const puffs: THREE.Sprite[] = [];
          for (let q = 0; q < 6; q++) { const sp = new THREE.Sprite(steamMat); add(sp); puffs.push(sp); }
          this.anims.push((t) => puffs.forEach((sp, q) => {
            const u = (t * 0.6 + q / 6) % 1;
            sp.position.set(at.x + Math.sin(q * 3 + t) * 0.2 * u, at.y + 0.2 + u * (H - 0.4), at.z + Math.cos(q * 2 + t) * 0.2 * u);
            sp.scale.setScalar(0.4 + u * 1.8);
          }));
        }
        break;
      }
      case 'labs': {
        const glass = new THREE.MeshStandardMaterial({ color: 0x8affd0, transparent: true, opacity: 0.25, roughness: 0.05, metalness: 0.1, side: THREE.DoubleSide, depthWrite: false });
        const liquid = new THREE.MeshStandardMaterial({ color: 0x2aff8a, transparent: true, opacity: 0.38, emissive: 0x0a8a3a, emissiveIntensity: 1.4, depthWrite: false });
        const steel = std(0xb8c0c4, 0.3, { metalness: 0.8 }), dark = std(0x1a1a1a, 0.9), bench = std(0xdfe6e6, 0.5);
        const thing = std(0x5a3a3a, 0.6, { transparent: true, opacity: 0.8 });
        const beakerCols = [glowMat(0.4, 3, 1.2), glowMat(3, 0.6, 2.4), glowMat(0.6, 1.8, 3.2)];
        let broken = false;
        for (const [i, j] of rooms) {
          const r = rng(), x = cx(i), z = cz(j);
          if (r < 0.3) {
            // Specimen tanks (one is smashed, and empty)
            const smash = !broken && rng() < 0.3;
            if (smash) broken = true;
            for (const dx of [-1.6, 1.6]) {
              const tx = x + dx, tz = z;
              k.cyl(tx, tz, 0.75, 0, 0.35, steel);
              k.cyl(tx, tz, 0.75, 3.05, 3.4, steel, { collide: false });
              const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 2.7, 18, 1, true), glass);
              tank.position.set(O.x + tx, O.y + 1.7, O.z + tz);
              add(tank);
              k.colliders.push({ kind: 'cyl', x: O.x + tx, z: O.z + tz, r: 0.7, minY: O.y, maxY: O.y + 3.4, surface: 'metal' });
              if (smash && dx > 0) {
                for (let q = 0; q < 8; q++) k.box(tx + (rng() - 0.5) * 3, 0, tz + (rng() - 0.5) * 3, tx + (rng() - 0.5) * 3 + 0.2, 0.03, tz + (rng() - 0.5) * 3 + 0.15, glass, { collide: false });
                const puddle = new THREE.Mesh(new THREE.CircleGeometry(1.6, 20), liquid);
                puddle.rotation.x = -Math.PI / 2;
                puddle.position.set(O.x + tx, O.y + 0.015, O.z + tz + 0.5);
                add(puddle);
                continue;
              }
              const fluid = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 2.4, 18), liquid);
              fluid.position.set(O.x + tx, O.y + 1.6, O.z + tz);
              add(fluid);
              // A dark shape curled up in the tank
              const body = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), thing);
              body.scale.set(0.8, 1.3, 0.7);
              body.position.set(O.x + tx, O.y + 1.6, O.z + tz);
              add(body);
              const ph = rng() * 6;
              this.anims.push((t) => { body.position.y = O.y + 1.6 + Math.sin(t * 0.7 + ph) * 0.12; body.rotation.y = t * 0.2 + ph; });
            }
          } else if (r < 0.6) {
            // A lab bench with glowing beakers and a monitor
            k.box(x - 1.6, 0.9, z - 0.5, x + 1.6, 0.98, z + 0.5, bench, { surface: 'metal' });
            k.box(x - 1.55, 0, z - 0.45, x + 1.55, 0.9, z + 0.45, steel, { collide: false });
            for (let q = 0; q < 4; q++) k.cyl(x - 1.2 + q * 0.6 + rng() * 0.2, z + (rng() - 0.5) * 0.5, 0.06 + rng() * 0.05, 0.98, 1.2 + rng() * 0.15, beakerCols[q % 3], { collide: false, seg: 8 });
            k.box(x + 0.6, 0.98, z - 0.1, x + 1.2, 1.4, z, dark, { collide: false });
            k.box(x + 0.63, 1.01, z + 0.001, x + 1.17, 1.37, z + 0.01, glowMat(0.2, 1.2, 0.6), { collide: false });
          }
        }
        // Red alarm lights that spin and flash
        const alarm = glowMat(4, 0.2, 0.1);
        const alarms: THREE.Mesh[] = [];
        for (const [i, j] of rooms) {
          if (rng() > 0.1) continue;
          const a = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), alarm);
          a.rotation.x = Math.PI;
          a.position.set(O.x + cx(i) + C * 0.3, O.y + H - 0.02, O.z + cz(j) + C * 0.3);
          add(a);
          alarms.push(a);
        }
        this.anims.push((t) => { const on = Math.sin(t * 5) > 0; alarm.color.setRGB(on ? 4 : 0.4, 0.2, 0.1); });
        break;
      }
      case 'field': {
        // Grass tufts everywhere, dead trees, fence posts, and houses half swallowed by the ground
        const blade = new THREE.ConeGeometry(0.05, 0.9, 3);
        blade.translate(0, 0.45, 0);
        const tufts = new THREE.InstancedMesh(blade, std(0x4a5a2e, 1), 4000);
        const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), s4 = new THREE.Vector3();
        for (let q = 0; q < 4000; q++) {
          const x = rng() * W, z = rng() * W;
          q4.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.5, rng() * 6, (rng() - 0.5) * 0.5));
          s4.set(1, 0.6 + rng() * 1.2, 1);
          m4.compose(new THREE.Vector3(O.x + x, O.y, O.z + z), q4, s4);
          tufts.setMatrixAt(q, m4);
        }
        add(tufts);
        const siding = canvasTex(128, (g, s) => {
          g.fillStyle = '#b8b0a0'; g.fillRect(0, 0, s, s);
          for (let y = 0; y < s; y += 12) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, y, s, 2); }
          noiseFill(g, s, rng, 20);
          stains(g, s, rng, 8, '40, 50, 30', 0.5);
        });
        const wallM = new THREE.MeshStandardMaterial({ map: siding, roughness: 0.95 });
        const roofM = std(0x3a2a2a, 0.95), winLit = glowMat(2.4, 1.8, 0.7), winDark = std(0x0a0a0a, 0.3), bark = std(0x2a2420, 1);
        const sky = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8), glowMat(1.4, 1.3, 1.1));
        sky.position.set(O.x + W * 0.8, O.y + 70, O.z - 60);
        sky.scale.setScalar(8);
        add(sky);
        for (const [i, j] of rooms) {
          const r = rng(), x = cx(i) + (rng() - 0.5) * C * 0.4, z = cz(j) + (rng() - 0.5) * C * 0.4;
          if (r < 0.38) {
            const hw = 2.4 + rng() * 1.4, hd = 2.2 + rng() * 1.2, show = 1 + rng() * 1.6;
            const g = new THREE.Group();
            const body = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, show + 2, hd * 2), wallM);
            body.position.y = (show - 2) / 2;
            g.add(body);
            const tri = new THREE.Shape([new THREE.Vector2(-hd - 0.35, 0), new THREE.Vector2(hd + 0.35, 0), new THREE.Vector2(0, hd * 0.85)]);
            const rg = new THREE.ExtrudeGeometry(tri, { depth: hw * 2 + 0.5, bevelEnabled: false });
            rg.translate(0, 0, -(hw * 2 + 0.5) / 2);
            rg.rotateY(Math.PI / 2);
            const roof = new THREE.Mesh(rg, roofM);
            roof.position.y = show;
            g.add(roof);
            const ch = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.6, 0.6), std(0x5a2a20));
            ch.position.set(hw * 0.5, show + 1.2, 0);
            g.add(ch);
            // Windows just above the ground line; a few still have a light on
            for (const s of [-1, 1]) for (const u of [-0.5, 0.5]) {
              const w = new THREE.Mesh(new THREE.PlaneGeometry(0.9, Math.min(0.8, show * 0.6)), rng() < 0.3 ? winLit : winDark);
              w.position.set(u * hw, show * 0.45, s * (hd + 0.01));
              if (s < 0) w.rotation.y = Math.PI;
              g.add(w);
            }
            g.position.set(O.x + x, O.y, O.z + z);
            g.rotation.set((rng() - 0.5) * 0.08, Math.floor(rng() * 4) * (Math.PI / 2), (rng() - 0.5) * 0.1);
            add(g);
            g.updateMatrixWorld(true);
            const bb = new THREE.Box3().setFromObject(body);
            // (shrunk a touch: the tilt makes the box a little bigger than the walls)
            k.colliders.push({ kind: 'box', minX: bb.min.x + 0.15, maxX: bb.max.x - 0.15, minY: O.y - 1, maxY: O.y + show + 0.1, minZ: bb.min.z + 0.15, maxZ: bb.max.z - 0.15, surface: 'wood' });
            this.blockers.push(body);
          } else if (r < 0.5) {
            // A dead tree
            const h = 4 + rng() * 5;
            k.cyl(x, z, 0.25, 0, h, bark, { rTop: 0.08, seg: 7 });
            for (let q = 0; q < 4; q++) {
              const b = new THREE.CylinderGeometry(0.03, 0.09, 1.6 + rng() * 1.5, 5);
              b.translate(0, 0.9, 0);
              b.rotateZ(0.6 + rng() * 0.6);
              b.rotateY(rng() * 6);
              b.translate(x, h * (0.55 + rng() * 0.4), z);
              k.add(b, bark);
            }
          } else if (r < 0.62) {
            for (let q = 0; q < 5; q++) k.box(x + q * 1.1 - 0.06, 0, z - 0.06, x + q * 1.1 + 0.06, 0.7 + rng() * 0.4, z + 0.06, bark, { collide: false });
            k.box(x - 0.1, 0.5, z - 0.03, x + 4.5, 0.58, z + 0.03, bark, { collide: false });
          }
        }
        break;
      }
      case 'doors': {
        // Every doorway has a door that swings open; the walls are covered in doors that lead nowhere
        const doorTex = canvasTex(128, (g, s) => {
          g.fillStyle = '#6a4228'; g.fillRect(0, 0, s, s);
          g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 4;
          g.strokeRect(14, 10, s - 28, s * 0.38); g.strokeRect(14, s * 0.55, s - 28, s * 0.38);
          noiseFill(g, s, rng, 18);
        });
        const doorCols = [0x6a4228, 0x4a2a1a, 0x8a5a3a, 0x3a3a4a, 0x7a2a2a, 0x2a4a3a];
        const doorMats = doorCols.map((c) => new THREE.MeshStandardMaterial({ map: doorTex, color: new THREE.Color(c).multiplyScalar(1.6), roughness: 0.7 }));
        const frame = std(0x2a1a10, 0.7), voidM = std(0x000000, 1), knob = std(0xd0a040, 0.3, { metalness: 0.9 });
        const leafGeo = (w: number, h: number) => {
          const leaf = new THREE.BoxGeometry(w, h, 0.07);
          leaf.translate(w / 2, h / 2, 0);
          return leaf;
        };
        const knobGeo = new THREE.SphereGeometry(0.05, 8, 6);
        const makeDoor = (pos: THREE.Vector3, normal: THREE.Vector3, w: number, h: number, fake: boolean) => {
          const along = new THREE.Vector3(-normal.z, 0, normal.x);
          const pivot = new THREE.Group();
          const leaf = new THREE.Mesh(leafGeo(w, h), doorMats[Math.floor(rng() * doorMats.length)]);
          const kb = new THREE.Mesh(knobGeo, knob);
          kb.position.set(w - 0.12, h * 0.48, 0.07);
          leaf.add(kb);
          pivot.add(leaf);
          // Hinge on one side of the opening
          const hinge = pos.clone().addScaledVector(along, -w / 2);
          const holder = new THREE.Group();
          holder.position.set(O.x + hinge.x, O.y, O.z + hinge.z);
          holder.rotation.y = Math.atan2(along.x, along.z) - Math.PI / 2;
          holder.add(pivot);
          add(holder);
          // Frame
          const fx = (u: number, y0: number, y1: number, t: number) => {
            const c = pos.clone().addScaledVector(along, u).addScaledVector(normal, fake ? 0.04 : 0);
            const ax = Math.abs(along.x) > 0.5;
            k.box(ax ? c.x - t : c.x - 0.12, y0, ax ? c.z - 0.12 : c.z - t, ax ? c.x + t : c.x + 0.12, y1, ax ? c.z + 0.12 : c.z + t, frame, { collide: false });
          };
          fx(-w / 2 - 0.06, 0, h + 0.1, 0.06); fx(w / 2 + 0.06, 0, h + 0.1, 0.06);
          const top = pos.clone().addScaledVector(normal, fake ? 0.04 : 0);
          const ax = Math.abs(along.x) > 0.5;
          k.box(ax ? top.x - w / 2 - 0.12 : top.x - 0.12, h, ax ? top.z - 0.12 : top.z - w / 2 - 0.12, ax ? top.x + w / 2 + 0.12 : top.x + 0.12, h + 0.14, ax ? top.z + 0.12 : top.z + w / 2 + 0.12, frame, { collide: false });
          if (fake) {
            // Behind a fake door: just black
            const back = pos.clone().addScaledVector(normal, 0.015);
            k.box(ax ? back.x - w / 2 : back.x - 0.005, 0, ax ? back.z - 0.005 : back.z - w / 2, ax ? back.x + w / 2 : back.x + 0.005, h, ax ? back.z + 0.005 : back.z + w / 2, voidM, { collide: false });
            holder.position.addScaledVector(normal, 0.06);
          }
          this.doors.push({ pos: new THREE.Vector3(O.x + pos.x, O.y, O.z + pos.z), normal: normal.clone(), pivot, open: 0, want: 0, fake });
        };
        for (const d of doorways) makeDoor(new THREE.Vector3(d.x, 0, d.z), d.alongZ ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1), dw * 0.92, 2.9, false);
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
          if (this.reach[i * n + j] < 0) continue;
          for (const f of this.map.wallFaces(i, j, 0, 0, 0)) {
            const along = new THREE.Vector3(-f.normal.z, 0, f.normal.x);
            const cnt = rng() < 0.5 ? 2 : 1;
            for (let q = 0; q < cnt; q++) {
              const u = cnt === 1 ? (rng() - 0.5) * C * 0.3 : (q - 0.5) * C * 0.45;
              const w = 0.9 + rng() * 0.3, h = 2.1 + rng() * 0.5;
              makeDoor(f.pos.clone().addScaledVector(along, u), f.normal, w, h, true);
            }
          }
        }
        break;
      }
      case 'halls': {
        // Exit signs that don't go anywhere, and the odd dripping pipe
        const sign = canvasTex(128, (g) => { g.fillStyle = '#0a2a0a'; g.fillRect(0, 0, 128, 48); g.fillStyle = '#4aff6a'; g.font = 'bold 30px sans-serif'; g.fillText('EXIT', 30, 36); });
        sign.repeat.set(1, 0.375);
        const sm = new THREE.MeshBasicMaterial({ map: sign, color: new THREE.Color(1.4, 1.4, 1.4) });
        for (const [i, j] of rooms) {
          if (rng() > 0.05) continue;
          const f = this.map.wallFaces(i, j, O.x, O.z, O.y)[0];
          if (!f) continue;
          const s = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.26), sm);
          s.position.copy(f.pos).addScaledVector(f.normal, 0.03).setY(O.y + H - 0.5);
          s.lookAt(s.position.clone().add(f.normal));
          add(s);
        }
        break;
      }
      case 'suburb': {
        // A street at night: roads, half-swallowed houses tipping over, cars sinking into the asphalt,
        // picket fences, mailboxes, and a swing set that moves on its own
        const blade = new THREE.ConeGeometry(0.05, 0.8, 3);
        blade.translate(0, 0.4, 0);
        const tufts = new THREE.InstancedMesh(blade, std(0x5a9a3a, 1), 3000);
        const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), s4 = new THREE.Vector3();
        for (let q = 0; q < 3000; q++) {
          q4.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.5, rng() * 6, (rng() - 0.5) * 0.5));
          s4.set(1, 0.5 + rng(), 1);
          m4.compose(new THREE.Vector3(O.x + rng() * W, O.y, O.z + rng() * W), q4, s4);
          tufts.setMatrixAt(q, m4);
        }
        add(tufts);
        // Every light is out. Instead: EYES, everywhere, watching you (and a giant one in the sky)
        const eyeSpots: { p: THREE.Vector3; s: number }[] = [];
        const morphers: { o: THREE.Object3D; ph: number; rot: THREE.Euler }[] = [];
        const asphalt = std(0x1c1c1e, 0.7), lineM = glowMat(0.5, 0.42, 0.1), white = std(0xb8b4a8, 0.9);
        const roadRows = new Set<number>(), roadCols = new Set<number>();
        for (let j = 1; j < n; j += 4) roadRows.add(j);
        for (let i = 3; i < n; i += 5) roadCols.add(i);
        for (const j of roadRows) {
          k.box(0, 0.0, cz(j) - C * 0.32, W, 0.03, cz(j) + C * 0.32, asphalt, { collide: false, tile: 6 });
          for (let x = 1; x < W; x += 4) k.box(x, 0.03, cz(j) - 0.08, x + 2, 0.035, cz(j) + 0.08, lineM, { collide: false });
        }
        for (const i of roadCols) k.box(cx(i) - C * 0.32, 0.005, 0, cx(i) + C * 0.32, 0.032, W, asphalt, { collide: false, tile: 6 });
        const siding = canvasTex(128, (g, s) => {
          g.fillStyle = '#f4f0e8'; g.fillRect(0, 0, s, s);
          for (let y = 0; y < s; y += 12) { g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(0, y, s, 2); }
          noiseFill(g, s, rng, 10);
          stains(g, s, rng, 4, '60, 80, 40', 0.2);
        });
        const wallCols = [0xffffff, 0xffe27a, 0x9ad8ff, 0xa8f0a0, 0xffb0c8, 0xffc890];
        const wallMs = wallCols.map((c) => new THREE.MeshStandardMaterial({ map: siding, color: c, roughness: 0.95 }));
        const roofMs = [0xc83a2a, 0x3a5ac8, 0x2a8a4a, 0x8a4ac8, 0xe07a2a].map((c) => std(c, 0.7)), winDark = std(0x0a0e18, 0.15, { metalness: 0.3 }), doorM = std(0xc83a3a, 0.5), trimW = std(0xffffff, 0.6);
        const carCols = [0x5a1a1a, 0x1a2a4a, 0x3a3a3a, 0x4a4a2a];
        const glass = std(0x0a0c10, 0.1, { metalness: 0.5 }), tire = std(0x0a0a0a, 0.9);
        const swings: THREE.Group[] = [];
        for (const [i, j] of rooms) {
          const onRoad = roadRows.has(j) || roadCols.has(i);
          const r = rng();
          if (onRoad) {
            if (r < 0.12) {
              // A car sinking into the road, nose first
              const g = new THREE.Group();
              const col = std(carCols[Math.floor(rng() * carCols.length)], 0.35, { metalness: 0.5 });
              const b = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.75, 4.2), col);
              b.position.y = 0.2;
              g.add(b);
              const cab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.6, 2.1), glass);
              cab.position.set(0, 0.85, -0.3);
              g.add(cab);
              for (const [wx, wz] of [[-0.95, 1.3], [0.95, 1.3], [-0.95, -1.3], [0.95, -1.3]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.25, 14), tire); w.rotation.z = Math.PI / 2; w.position.set(wx, -0.05, wz); g.add(w); }
              const head = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.15, 0.05), rng() < 0.5 ? glowMat(2.5, 2.4, 1.8) : std(0x222222, 0.3));
              head.position.set(0, 0.3, 2.11);
              g.add(head);
              const x = roadCols.has(i) ? cx(i) : cx(i) + (rng() - 0.5) * C * 0.4, z = roadRows.has(j) ? cz(j) : cz(j) + (rng() - 0.5) * C * 0.4;
              g.position.set(O.x + x, O.y - 0.15, O.z + z);
              g.rotation.set(0.25 + rng() * 0.15, roadRows.has(j) ? Math.PI / 2 + (rng() - 0.5) * 0.5 : (rng() - 0.5) * 0.5, (rng() - 0.5) * 0.2);
              add(g);
              g.updateMatrixWorld(true);
              const bb = new THREE.Box3().setFromObject(b);
              k.colliders.push({ kind: 'box', minX: bb.min.x + 0.3, maxX: bb.max.x - 0.3, minY: O.y - 1, maxY: bb.max.y, minZ: bb.min.z + 0.3, maxZ: bb.max.z - 0.3, surface: 'metal' });
            } else if (r < 0.25) {
              // A mailbox at the curb
              const x = cx(i) + C * 0.42, z = cz(j) + (rng() - 0.5) * C * 0.5;
              k.box(x - 0.05, 0, z - 0.05, x + 0.05, 1.05, z + 0.05, white, { collide: false });
              k.box(x - 0.2, 1.05, z - 0.14, x + 0.2, 1.35, z + 0.14, std(0x2a2a3a, 0.5, { metalness: 0.4 }), { collide: false });
            }
            continue;
          }
          const houseCell = (i + j) % 2 === 0;
          if (houseCell && r < 0.75) {
            // A house, sinking and tipping over (far apart now, with dark lawn between)
            const hw = 4 + rng() * 1.5, hd = 3.6 + rng() * 1.4, show = 2.4 + rng() * 2;
            const g = new THREE.Group();
            const wm = wallMs[Math.floor(rng() * wallMs.length)];
            const body = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, show + 3, hd * 2), wm);
            body.position.y = (show - 3) / 2;
            g.add(body);
            const tri = new THREE.Shape([new THREE.Vector2(-hd - 0.4, 0), new THREE.Vector2(hd + 0.4, 0), new THREE.Vector2(0, hd * 0.9)]);
            const rg = new THREE.ExtrudeGeometry(tri, { depth: hw * 2 + 0.5, bevelEnabled: false });
            rg.translate(0, 0, -(hw * 2 + 0.5) / 2);
            rg.rotateY(Math.PI / 2);
            const roof = new THREE.Mesh(rg, roofMs[Math.floor(rng() * roofMs.length)]);
            roof.position.y = show;
            g.add(roof);
            // Upstairs windows (and a dormer); the front door is half under the lawn
            for (const s of [-1, 1]) for (const u of [-0.5, 0.5]) {
              const w = new THREE.Mesh(new THREE.PlaneGeometry(1.5, Math.min(1.6, show * 0.5)), winDark);
              const fr = new THREE.Mesh(new THREE.PlaneGeometry(1.7, Math.min(1.6, show * 0.5) + 0.2), trimW);
              fr.position.set(u * hw, show * 0.5, s * (hd + 0.005));
              if (s < 0) fr.rotation.y = Math.PI;
              g.add(fr);
              w.position.set(u * hw, show * 0.5, s * (hd + 0.012));
              if (s < 0) w.rotation.y = Math.PI;
              g.add(w);
              if (rng() < 0.55) w.userData.eyes = true;
            }
            const door = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 2.2), doorM);
            door.position.set(0, Math.min(1.1, show - 1.1), hd + 0.012);
            g.add(door);
            g.position.set(O.x + cx(i) + (rng() - 0.5) * C * 0.2, O.y, O.z + cz(j) + (rng() - 0.5) * C * 0.2);
            g.rotation.set((rng() - 0.5) * 0.36, Math.floor(rng() * 4) * (Math.PI / 2), (rng() - 0.5) * 0.36);
            add(g);
            morphers.push({ o: g, ph: rng() * 6, rot: g.rotation.clone() });
            g.updateMatrixWorld(true);
            for (const w of g.children) if (w.userData.eyes) eyeSpots.push({ p: w.getWorldPosition(new THREE.Vector3()).addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(w.getWorldQuaternion(new THREE.Quaternion())), 0.08), s: 1.0 });
            const bb = new THREE.Box3().setFromObject(body);
            k.colliders.push({ kind: 'box', minX: bb.min.x + 0.45, maxX: bb.max.x - 0.45, minY: O.y - 1, maxY: O.y + show + 0.1, minZ: bb.min.z + 0.45, maxZ: bb.max.z - 0.45, surface: 'wood' });
            this.blockers.push(body);
            // A white picket fence along the front
            if (rng() < 0.6) {
              const fz = cz(j) + C * 0.45, x0 = cx(i) - C * 0.4;
              for (let q = 0; q < 9; q++) { const tilt = (rng() - 0.5) * 0.3; const p = new THREE.BoxGeometry(0.1, 0.9, 0.04); p.translate(0, 0.45, 0); p.rotateZ(tilt); p.translate(x0 + q * C * 0.1, 0, fz); k.add(p, white); }
              k.box(x0 - 0.05, 0.55, fz - 0.03, x0 + C * 0.85, 0.62, fz + 0.03, white, { collide: false });
            }
          } else if (!houseCell && r > 0.8) {
            // A dead street light (they're all out)
            const x = cx(i) + (rng() - 0.5) * C * 0.5, z = cz(j) + (rng() - 0.5) * C * 0.5, pole = std(0x2a2a2c, 0.5, { metalness: 0.6 });
            k.cyl(x, z, 0.08, 0, 4.5, pole, { seg: 8, surface: 'metal' });
            k.box(x - 0.05, 4.4, z - 0.05, x + 1.2, 4.5, z + 0.05, pole, { collide: false });
            k.box(x + 0.9, 4.2, z - 0.18, x + 1.3, 4.4, z + 0.18, std(0x101010, 0.3), { collide: false });
          } else if (!houseCell && r < 0.08 && swings.length < 3) {
            // A swing set. One swing is moving. There's no wind.
            const x = cx(i), z = cz(j), metal = std(0x6a2a2a, 0.6, { metalness: 0.5 });
            for (const s of [-1, 1]) for (const dz of [-0.6, 0.6]) { const leg = new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6); leg.rotateX(dz > 0 ? -0.25 : 0.25); leg.translate(x + s * 1.6, 1.25, z + dz * 0.5); k.add(leg, metal); }
            k.box(x - 1.7, 2.45, z - 0.05, x + 1.7, 2.55, z + 0.05, metal, { collide: false });
            for (const sx of [-0.7, 0.7]) {
              const sw = new THREE.Group();
              sw.position.set(O.x + x + sx, O.y + 2.45, O.z + z);
              for (const dx of [-0.25, 0.25]) { const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.9, 4), metal); ch.position.set(dx, -0.95, 0); sw.add(ch); }
              const seat = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.05, 0.25), std(0x1a1a1a, 0.8));
              seat.position.y = -1.9;
              sw.add(seat);
              add(sw);
              swings.push(sw);
            }
          }
        }
        // Eyes in the grass, under cars, on the roofs, peeking from behind the houses…
        for (let q = 0; q < 320; q++) {
          const x = rng() * W, z = rng() * W;
          if (x < C * 1.2 && Math.abs(z - W / 2) < C * 1.2) continue;
          eyeSpots.push({ p: new THREE.Vector3(O.x + x, O.y + 0.4 + rng() * (rng() < 0.2 ? 4 : 1.4), O.z + z), s: 0.8 + rng() * 0.9 });
        }
        const eyeTex = canvasTex(128, (g) => {
          g.clearRect(0, 0, 128, 128);
          for (const cxp of [34, 94]) {
            g.save();
            g.translate(cxp, 64);
            const gr = g.createRadialGradient(0, 0, 2, 0, 0, 26);
            // All black, like its own eyes, with a pinprick of white
            gr.addColorStop(0, 'rgba(0, 0, 0, 1)'); gr.addColorStop(0.7, 'rgba(0, 0, 0, 0.95)'); gr.addColorStop(1, 'rgba(0, 0, 0, 0)');
            g.fillStyle = gr;
            g.rotate(cxp < 64 ? 0.25 : -0.25);
            g.beginPath(); g.moveTo(-28, 0); g.quadraticCurveTo(0, -22, 28, 0); g.quadraticCurveTo(0, 22, -28, 0); g.fill();
            g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 2.2, 0, 7); g.fill();
            g.restore();
          }
        });
        eyeTex.wrapS = eyeTex.wrapT = THREE.ClampToEdgeWrapping;
        const eyeM = new THREE.MeshBasicMaterial({ map: eyeTex, color: new THREE.Color(2.5, 2.5, 2.5), transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
        const eyes = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 0.5), eyeM, eyeSpots.length);
        eyes.frustumCulled = false;
        add(eyes);
        const blink = eyeSpots.map(() => ({ t: rng() * 6, open: 1 }));
        const em = new THREE.Matrix4(), eq = new THREE.Quaternion(), es = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
        // A bright sun (it's a lovely day. Nothing is wrong. Nothing at all.)
        const sun = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.6, 2.6), fog: false }));
        sun.position.set(O.x + W * 0.5, O.y + 110, O.z - 120);
        sun.scale.setScalar(10);
        add(sun);
        this.anims.push((_t, dt) => {
          const f = this.focus;
          eyeSpots.forEach((e, q) => {
            const b = blink[q];
            b.t -= dt;
            if (b.t <= 0) b.t = 2 + Math.random() * 7;
            const d = Math.hypot(e.p.x - f.x, e.p.z - f.z);
            // They blink… and they shut (and are gone) when you get close
            const want = (b.t < 0.15 ? 0.05 : 1) * (d < 5 ? 0 : Math.min(1, (d - 5) / 3));
            b.open += (want - b.open) * Math.min(1, dt * 12);
            eq.setFromAxisAngle(up, Math.atan2(f.x - e.p.x, f.z - e.p.z));
            es.set(e.s, e.s * Math.max(0.02, b.open), 1);
            em.compose(e.p, eq, es);
            eyes.setMatrixAt(q, em);
          });
          eyes.instanceMatrix.needsUpdate = true;
        });
        // When the Eyes get into your head, the whole street MORPHS: houses stretch, squash, lean and twist,
        // the grass swells… and fake pairs of black eyes hang in the air all round you
        morphers.push({ o: tufts, ph: 0, rot: tufts.rotation.clone() });
        const phantoms = Array.from({ length: 8 }, (_, q) => ({ m: blackEyesModel(), a: (q / 8) * Math.PI * 2, r: 9 + rng() * 9, h: rng() * 2 - 0.5, op: 0 }));
        for (const ph of phantoms) { ph.m.root.visible = false; add(ph.m.root); }
        this.anims.push((t, dt) => {
          const I = this.illusion, f = this.focus;
          for (const m of morphers) {
            const k = m.o === tufts ? 0.6 : 1;
            m.o.scale.set(1 + Math.sin(t * 0.9 + m.ph) * 0.2 * I * k, 1 + Math.sin(t * 1.3 + m.ph * 2) * 0.3 * I * k, 1 + Math.cos(t * 0.8 + m.ph) * 0.2 * I * k);
            if (m.o !== tufts) m.o.rotation.set(m.rot.x + Math.sin(t * 0.7 + m.ph) * 0.12 * I, m.rot.y + Math.sin(t * 0.5 + m.ph) * 0.25 * I, m.rot.z + Math.cos(t * 0.6 + m.ph) * 0.12 * I);
          }
          for (const ph of phantoms) {
            ph.a += dt * 0.15;
            const x = f.x + Math.cos(ph.a) * ph.r, z = f.z + Math.sin(ph.a) * ph.r;
            ph.m.root.position.set(x, O.y + ph.h + Math.sin(t + ph.a * 3) * 0.3, z);
            ph.m.root.rotation.y = Math.atan2(f.x - x, f.z - z);
            const want = Math.max(0, Math.min(1, (I - 0.35) * 1.5));
            ph.op += (want - ph.op) * Math.min(1, dt * 2);
            ph.m.root.visible = ph.op > 0.02;
            if (!ph.m.root.visible) continue;
            for (const mt of ph.m.mats) mt.opacity = ((mt.userData.baseOpacity as number) ?? 1) * ph.op;
            ph.m.animate(t + ph.a * 5);
          }
        });
        this.anims.push((t) => { if (swings[0]) swings[0].rotation.x = Math.sin(t * 1.6) * 0.55; for (let q = 1; q < swings.length; q++) swings[q].rotation.x = Math.sin(t * 0.7 + q) * 0.04; });
        break;
      }
      case 'corn': {
        // Corn walls taller than a house (real stalks along every wall), scarecrows everywhere,
        // jack-o'-lanterns and hay bales, under a big full moon
        const stalks: THREE.Matrix4[] = [];
        const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion();
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
          if (this.reach[i * n + j] < 0) continue;
          for (const f of this.map.wallFaces(i, j, 0, 0, 0)) {
            const along = new THREE.Vector3(-f.normal.z, 0, f.normal.x);
            for (let q = 0; q < 7; q++) {
              const p = f.pos.clone().addScaledVector(along, (q / 6 - 0.5) * C * 0.85 + (rng() - 0.5) * 0.4).addScaledVector(f.normal, 0.3 + rng() * 0.35);
              q4.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.15 - f.normal.z * 0.1, rng() * 6, (rng() - 0.5) * 0.15 + f.normal.x * 0.1));
              m4.compose(new THREE.Vector3(O.x + p.x, O.y, O.z + p.z), q4, new THREE.Vector3(1, 0.85 + rng() * 0.35, 1));
              stalks.push(m4.clone());
            }
          }
        }
        const stalkG = new THREE.CylinderGeometry(0.025, 0.045, H, 5);
        stalkG.translate(0, H / 2, 0);
        const leafG = new THREE.PlaneGeometry(0.12, 1.0);
        leafG.translate(0, 0.5, 0);
        const leaves: THREE.BufferGeometry[] = [];
        for (let q = 0; q < 5; q++) { const l = leafG.clone(); l.rotateZ(0.8 + q * 0.12); l.rotateY(q * 1.7); l.translate(0, H * (0.2 + q * 0.14), 0); leaves.push(l); }
        const tassel = new THREE.ConeGeometry(0.07, 0.45, 4);
        tassel.translate(0, H + 0.2, 0);
        const plant = mergeGeometries([stalkG, ...leaves, tassel], false);
        const im = new THREE.InstancedMesh(plant ?? stalkG, std(0x4a5a2a, 1, { side: THREE.DoubleSide }), stalks.length);
        stalks.forEach((mm, q) => im.setMatrixAt(q, mm));
        add(im);
        const moon = new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 10), glowMat(2.2, 2.0, 1.4));
        moon.position.set(O.x + W * 0.7, O.y + 60, O.z - 50);
        moon.scale.setScalar(10);
        add(moon);
        // Scarecrows on posts (the real one hides among them)
        const decoy = scarecrowDecoy();
        const pumpkin = std(0xd86a1a, 0.6), stem = std(0x3a4a1a, 0.9);
        const faceTex = canvasTex(64, (g) => {
          g.clearRect(0, 0, 64, 64);
          g.fillStyle = '#fff';
          g.beginPath(); g.moveTo(14, 26); g.lineTo(24, 12); g.lineTo(30, 26); g.fill();
          g.beginPath(); g.moveTo(34, 26); g.lineTo(40, 12); g.lineTo(50, 26); g.fill();
          g.beginPath(); g.moveTo(10, 36); g.lineTo(54, 36); g.lineTo(46, 52); g.lineTo(40, 46); g.lineTo(32, 54); g.lineTo(24, 46); g.lineTo(18, 52); g.fill();
        });
        faceTex.wrapS = faceTex.wrapT = THREE.ClampToEdgeWrapping;
        const faceM = new THREE.MeshBasicMaterial({ map: faceTex, color: new THREE.Color(3, 1.6, 0.3), transparent: true, depthWrite: false });
        const hay = canvasTex(128, (g, s) => {
          g.fillStyle = '#b89a48'; g.fillRect(0, 0, s, s);
          for (let i = 0; i < 600; i++) { g.strokeStyle = `rgba(${120 + rng() * 100}, ${100 + rng() * 70}, 40, 0.7)`; g.beginPath(); const x = rng() * s, y = rng() * s; g.moveTo(x, y); g.lineTo(x + (rng() - 0.5) * 20, y + (rng() - 0.5) * 6); g.stroke(); }
        });
        const hayM = new THREE.MeshStandardMaterial({ map: hay, roughness: 1 });
        for (const [i, j] of rooms) {
          const r = rng();
          const x = cx(i) + (rng() - 0.5) * C * 0.4, z = cz(j) + (rng() - 0.5) * C * 0.4;
          if (r < 0.16) {
            const d = decoy.clone();
            d.position.set(O.x + x, O.y, O.z + z);
            d.rotation.y = rng() * Math.PI * 2;
            add(d);
            k.colliders.push({ kind: 'cyl', x: O.x + x, z: O.z + z, r: 0.3, minY: O.y, maxY: O.y + 2.6, surface: 'wood' });
            this.posts.push(new THREE.Vector3(O.x + x + 1.2, O.y, O.z + z));
          } else if (r < 0.3) {
            for (let q = 0; q < 1 + Math.floor(rng() * 3); q++) {
              const px = x + (rng() - 0.5) * 2, pz = z + (rng() - 0.5) * 2, s = 0.3 + rng() * 0.2, yaw = rng() * Math.PI * 2;
              const p = new THREE.SphereGeometry(s, 14, 10);
              p.scale(1.2, 0.85, 1.2);
              p.translate(px, s * 0.8, pz);
              k.add(p, pumpkin);
              k.cyl(px, pz, 0.04, s * 1.5, s * 1.85, stem, { collide: false, seg: 5 });
              const f = new THREE.Mesh(new THREE.PlaneGeometry(s * 1.3, s * 1.3), faceM);
              f.position.set(O.x + px + Math.sin(yaw) * s * 1.2, O.y + s * 0.85, O.z + pz + Math.cos(yaw) * s * 1.2);
              f.rotation.y = yaw;
              add(f);
            }
          } else if (r < 0.38) {
            const yaw = rng() < 0.5;
            const hx = yaw ? 0.6 : 1.1, hz = yaw ? 1.1 : 0.6;
            k.box(x - hx, 0, z - hz, x + hx, 1.0, z + hz, hayM, { tile: 1.5, surface: 'wood' });
            if (rng() < 0.4) k.box(x - hx * 0.9, 1.0, z - hz * 0.9, x + hx * 0.9, 1.9, z + hz * 0.9, hayM, { tile: 1.5, surface: 'wood' });
          }
        }
        // Crows on top of the corn, watching
        const crowG = new THREE.SphereGeometry(0.12, 8, 6);
        crowG.scale(0.8, 0.8, 1.5);
        const crows = new THREE.InstancedMesh(crowG, std(0x050508, 0.4), 40);
        for (let q = 0; q < 40; q++) {
          const mm = stalks[Math.floor(rng() * stalks.length)];
          const p = new THREE.Vector3().setFromMatrixPosition(mm);
          m4.compose(p.setY(O.y + H * 1.02), q4.setFromEuler(new THREE.Euler(0, rng() * 6, 0)), new THREE.Vector3(1, 1, 1));
          crows.setMatrixAt(q, m4);
        }
        add(crows);
        break;
      }
      case 'hospital': {
        // Wards of empty beds, curtains that sway, wheelchairs, IV stands and gurneys
        const metal = std(0xb8bcbc, 0.35, { metalness: 0.7 }), sheet = std(0xd8dcd4, 0.9), pillow = std(0xe8e8e0, 0.9), blue = std(0x5a7a8a, 0.8);
        const curtainTex = canvasTex(128, (g, s) => {
          for (let x = 0; x < s; x += 8) { g.fillStyle = `rgb(${150 + ((x / 8) % 2) * 20}, ${185 + ((x / 8) % 2) * 15}, ${175})`; g.fillRect(x, 0, 8, s); }
          noiseFill(g, s, rng, 10);
          stains(g, s, rng, 6, '80, 60, 30', 0.35);
        });
        const curtainM = new THREE.MeshStandardMaterial({ map: curtainTex, roughness: 0.9, side: THREE.DoubleSide });
        const bagM = new THREE.MeshStandardMaterial({ color: 0xc8e8d0, roughness: 0.2, transparent: true, opacity: 0.5 });
        const stainM = new THREE.MeshStandardMaterial({ color: 0x3a1a10, roughness: 0.4, transparent: true, opacity: 0.55, depthWrite: false });
        const curtains: THREE.Mesh[] = [];
        const bed = (x: number, z: number, along: boolean, covered: boolean) => {
          const hx = along ? 1.0 : 0.5, hz = along ? 0.5 : 1.0;
          k.box(x - hx, 0.55, z - hz, x + hx, 0.7, z + hz, metal, { collide: false });
          for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box(x + dx * (hx - 0.05) - 0.03, 0, z + dz * (hz - 0.05) - 0.03, x + dx * (hx - 0.05) + 0.03, 0.55, z + dz * (hz - 0.05) + 0.03, metal, { collide: false });
          k.box(x - hx + 0.05, 0.7, z - hz + 0.05, x + hx - 0.05, 0.85, z + hz - 0.05, sheet, { collide: false });
          const px = along ? x - hx + 0.3 : x, pz = along ? z : z - hz + 0.3;
          k.box(px - (along ? 0.18 : 0.35), 0.85, pz - (along ? 0.35 : 0.18), px + (along ? 0.18 : 0.35), 0.97, pz + (along ? 0.35 : 0.18), pillow, { collide: false });
          // Head rail
          if (along) k.box(x - hx - 0.04, 0.55, z - hz, x - hx + 0.02, 1.15, z + hz, metal, { collide: false });
          else k.box(x - hx, 0.55, z - hz - 0.04, x + hx, 1.15, z - hz + 0.02, metal, { collide: false });
          if (covered) {
            // Something lying under the sheet
            for (let q = 0; q < 3; q++) { const b = new THREE.SphereGeometry(0.22 - q * 0.03, 10, 8); b.scale(along ? 1.6 : 1, 0.5, along ? 1 : 1.6); b.translate(along ? x - 0.4 + q * 0.55 : x, 0.9, along ? z : z - 0.4 + q * 0.55); k.add(b, sheet); }
          }
          k.colliders.push({ kind: 'box', minX: O.x + x - hx, maxX: O.x + x + hx, minY: O.y, maxY: O.y + 0.85, minZ: O.z + z - hz, maxZ: O.z + z + hz, surface: 'metal' });
        };
        for (const [i, j] of rooms) {
          const r = rng(), x = cx(i), z = cz(j);
          if (r < 0.35) {
            // A small ward: two or three beds, each with a curtain
            const cnt = 2 + Math.floor(rng() * 2);
            for (let q = 0; q < cnt; q++) {
              const bx = x - C * 0.3 + q * C * 0.3, bz = z - C * 0.22;
              bed(bx, bz, false, rng() < 0.15);
              if (rng() < 0.7) {
                k.box(bx + 0.75, H - 0.6, bz - 1.2, bx + 0.79, H - 0.56, bz + 1.2, metal, { collide: false });
                const cg = new THREE.PlaneGeometry(2.3, H - 1.0, 1, 6);
                cg.translate(0, -(H - 1.0) / 2, 0);
                const c = new THREE.Mesh(cg, curtainM);
                c.position.set(O.x + bx + 0.77, O.y + H - 0.62, O.z + bz);
                c.rotation.y = Math.PI / 2;
                c.userData.ph = rng() * 6;
                add(c);
                curtains.push(c);
              }
            }
          } else if (r < 0.45) {
            // A wheelchair, turned to face the wall
            const wx = x + (rng() - 0.5) * C * 0.4, wz = z + (rng() - 0.5) * C * 0.4, yaw = rng() * 6;
            const g = new THREE.Group();
            for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.03, 6, 18), metal); w.position.set(s * 0.3, 0.32, 0); w.rotation.y = Math.PI / 2; g.add(w); }
            const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.45), blue); seat.position.y = 0.5; g.add(seat);
            const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.05), blue); back.position.set(0, 0.8, -0.22); back.rotation.x = -0.1; g.add(back);
            g.position.set(O.x + wx, O.y, O.z + wz);
            g.rotation.y = yaw;
            add(g);
            k.colliders.push({ kind: 'cyl', x: O.x + wx, z: O.z + wz, r: 0.4, minY: O.y, maxY: O.y + 1, surface: 'metal' });
          } else if (r < 0.55) {
            // A gurney left in the middle of the room, and an IV stand
            bed(x + (rng() - 0.5) * 2, z + (rng() - 0.5) * 2, rng() < 0.5, rng() < 0.3);
            const ix = x + C * 0.3, iz = z - C * 0.3;
            k.cyl(ix, iz, 0.025, 0, 2.0, metal, { collide: false, seg: 6 });
            k.box(ix - 0.25, 0, iz - 0.03, ix + 0.25, 0.04, iz + 0.03, metal, { collide: false });
            k.box(ix - 0.12, 1.55, iz - 0.04, ix + 0.12, 1.9, iz + 0.04, bagM, { collide: false });
          }
          if (rng() < 0.15) {
            const st = new THREE.Mesh(new THREE.CircleGeometry(0.4 + rng() * 0.7, 14), stainM);
            st.rotation.x = -Math.PI / 2;
            st.position.set(O.x + x + (rng() - 0.5) * 3, O.y + 0.012, O.z + z + (rng() - 0.5) * 3);
            add(st);
          }
        }
        this.anims.push((t) => { for (const c of curtains) { c.rotation.z = Math.sin(t * 0.8 + (c.userData.ph as number)) * 0.06; c.scale.x = 0.9 + Math.sin(t * 0.5 + (c.userData.ph as number)) * 0.1; } });
        break;
      }
      case 'nursery': {
        // You're tiny here: giant alphabet blocks, a crib like a cage, a rocking horse, a torn teddy bear,
        // crayons as long as you are, and a music box that turns all by itself
        const letters = 'ABCDEFXYZ';
        const blockCols = ['#d84a4a', '#4a8ad8', '#e0b83a', '#5ab85a', '#b85ad8', '#e07a3a'];
        const blockMats = blockCols.map((c, q) => new THREE.MeshStandardMaterial({ roughness: 0.6, map: canvasTex(128, (g, s) => {
          g.fillStyle = '#e8dcc0'; g.fillRect(0, 0, s, s);
          g.fillStyle = c; g.fillRect(8, 8, s - 16, s - 16);
          g.fillStyle = '#f4ecd8'; g.font = 'bold 84px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(letters[(q * 3 + 1) % letters.length], s / 2, s / 2 + 6);
          noiseFill(g, s, rng, 14);
          stains(g, s, rng, 3, '40, 30, 20', 0.3);
        }) }));
        const cube = (x: number, y: number, z: number, s: number, m: THREE.Material, yaw: number) => {
          const b = new THREE.BoxGeometry(s, s, s);
          b.rotateY(yaw);
          b.translate(x, y + s / 2, z);
          k.add(b, m);
          const h = s / 2 * (Math.abs(Math.cos(yaw)) + Math.abs(Math.sin(yaw))) * 0.9;
          k.colliders.push({ kind: 'box', minX: O.x + x - h, maxX: O.x + x + h, minY: O.y + y, maxY: O.y + y + s, minZ: O.z + z - h, maxZ: O.z + z + h, surface: 'wood' });
        };
        const wood = std(0xe8e0d0, 0.6), fur = new THREE.MeshStandardMaterial({ map: canvasTex(128, (g, s) => { g.fillStyle = '#8a5a34'; g.fillRect(0, 0, s, s); noiseFill(g, s, rng, 40); stains(g, s, rng, 8, '40, 20, 10', 0.4); }), roughness: 1 });
        const button = std(0x050505, 0.2), stuffing = std(0xe8e4d8, 1), horseM = std(0xe8e0d0, 0.5), mane = std(0x5a2a1a, 0.9), red = std(0xb82a2a, 0.5);
        const rockers: THREE.Group[] = [], dancers: THREE.Object3D[] = [];
        let bear = false, crib = false;
        for (const [i, j] of rooms) {
          const r = rng(), x = cx(i), z = cz(j);
          if (r < 0.28) {
            // A pile of alphabet blocks (climb them!)
            const cnt = 1 + Math.floor(rng() * 3);
            for (let q = 0; q < cnt; q++) cube(x + (rng() - 0.5) * C * 0.5, 0, z + (rng() - 0.5) * C * 0.5, 1.4 + rng() * 0.8, blockMats[Math.floor(rng() * blockMats.length)], rng() * 1.5);
            if (rng() < 0.5) cube(x, 0, z, 1.8, blockMats[Math.floor(rng() * blockMats.length)], 0.2), cube(x + 0.1, 1.8, z - 0.1, 1.3, blockMats[Math.floor(rng() * blockMats.length)], 0.7);
          } else if (r < 0.36 && !crib) {
            crib = true;
            // A huge crib: bars like a cage
            const hx = C * 0.3, hz = C * 0.2, h = 4.5;
            for (let q = 0; q <= 16; q++) { const u = -hx + (q / 16) * hx * 2; for (const s of [-1, 1]) k.cyl(x + u, z + s * hz, 0.06, 0, h, wood, { collide: false, seg: 6 }); }
            for (let q = 0; q <= 10; q++) { const u = -hz + (q / 10) * hz * 2; for (const s of [-1, 1]) k.cyl(x + s * hx, z + u, 0.06, 0, h, wood, { collide: false, seg: 6 }); }
            for (const s of [-1, 1]) { k.box(x - hx - 0.1, h, z + s * hz - 0.1, x + hx + 0.1, h + 0.2, z + s * hz + 0.1, wood); k.box(x + s * hx - 0.1, h, z - hz, x + s * hx + 0.1, h + 0.2, z + hz, wood); }
            for (const s of [-1, 1]) { k.colliders.push({ kind: 'box', minX: O.x + x - hx, maxX: O.x + x + hx, minY: O.y, maxY: O.y + h, minZ: O.z + z + s * hz - 0.08, maxZ: O.z + z + s * hz + 0.08, surface: 'wood' }); k.colliders.push({ kind: 'box', minX: O.x + x + s * hx - 0.08, maxX: O.x + x + s * hx + 0.08, minY: O.y, maxY: O.y + h, minZ: O.z + z - hz, maxZ: O.z + z + hz, surface: 'wood' }); }
            k.box(x - hx, 1.2, z - hz, x + hx, 1.6, z + hz, std(0xd8c8c8, 0.9), { collide: false });
          } else if (r < 0.44 && !bear) {
            bear = true;
            // A giant, torn teddy bear slumped against the wall, one button eye hanging off
            const g = new THREE.Group();
            const part = (rad: number, px: number, py: number, pz: number, sx = 1, sy = 1, sz = 1, m: THREE.Material = fur) => { const p = new THREE.Mesh(new THREE.SphereGeometry(rad, 16, 12), m); p.position.set(px, py, pz); p.scale.set(sx, sy, sz); p.castShadow = true; g.add(p); return p; };
            part(1.6, 0, 1.6, 0, 1, 1.1, 0.9);
            const head = new THREE.Group(); head.position.set(0, 3.7, 0.2); head.rotation.z = 0.35; g.add(head);
            const hp = (rad: number, px: number, py: number, pz: number, m: THREE.Material = fur, sx = 1, sy = 1, sz = 1) => { const p = new THREE.Mesh(new THREE.SphereGeometry(rad, 16, 12), m); p.position.set(px, py, pz); p.scale.set(sx, sy, sz); head.add(p); return p; };
            hp(1.15, 0, 0, 0);
            hp(0.45, -0.85, 0.9, 0); hp(0.45, 0.85, 0.9, 0);
            hp(0.5, 0, -0.3, 0.9, std(0xc8a070, 1), 1, 0.8, 0.8);
            hp(0.14, 0, -0.15, 1.3, button);
            hp(0.16, -0.4, 0.25, 1.0, button, 1, 1, 0.4);
            hp(0.16, 0.45, -0.25, 1.1, button, 1, 1, 0.4);
            hp(0.3, 0.42, 0.3, 0.92, stuffing, 1, 0.8, 0.4);
            for (const s of [-1, 1]) { part(0.55, s * 1.5, 1.8, 0.4, 0.8, 1.6, 0.8).rotation.z = s * 0.8; part(0.6, s * 0.9, 0.5, 1.2, 0.9, 0.8, 1.5); }
            part(0.5, 0.3, 1.2, 1.35, 1, 1.4, 0.4, stuffing);
            g.position.set(O.x + x, O.y, O.z + z - C * 0.3);
            g.rotation.y = rng() * 0.6 - 0.3;
            add(g);
            k.colliders.push({ kind: 'cyl', x: O.x + x, z: O.z + z - C * 0.3, r: 1.7, minY: O.y, maxY: O.y + 3.2, surface: 'plant' });
          } else if (r < 0.5) {
            // A rocking horse, rocking slowly. Nobody's on it.
            const g = new THREE.Group();
            const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.55, 1.6, 6, 12), horseM); body.rotation.z = Math.PI / 2; body.position.y = 2.0; g.add(body);
            const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 1.2, 10), horseM); neck.position.set(1.1, 2.7, 0); neck.rotation.z = -0.6; g.add(neck);
            const hd = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 0.45), horseM); hd.position.set(1.65, 3.2, 0); hd.rotation.z = -0.4; g.add(hd);
            for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), button); e.position.set(1.65, 3.3, s * 0.23); g.add(e); }
            const mn = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.3, 0.1), mane); mn.position.set(0.95, 3.1, 0); mn.rotation.z = -0.6; g.add(mn);
            const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.12, 1.1), red); saddle.position.y = 2.55; g.add(saddle);
            for (const s of [-1, 1]) for (const dx of [-0.7, 0.7]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.5, 8), horseM); l.position.set(dx, 1.0, s * 0.35); l.rotation.x = s * 0.2; g.add(l); }
            for (const s of [-1, 1]) { const rk = new THREE.Mesh(new THREE.TorusGeometry(4, 0.1, 6, 30, 0.7), wood); rk.rotation.z = -Math.PI / 2 - 0.35; rk.position.set(0, 4.25, s * 0.5); g.add(rk); }
            const pivot = new THREE.Group();
            pivot.position.set(O.x + x, O.y, O.z + z);
            pivot.rotation.y = rng() * 6;
            pivot.add(g);
            add(pivot);
            rockers.push(g);
            k.colliders.push({ kind: 'cyl', x: O.x + x, z: O.z + z, r: 1.4, minY: O.y, maxY: O.y + 2.6, surface: 'wood' });
          } else if (r < 0.56) {
            // A music box, still turning
            k.box(x - 1, 0, z - 0.7, x + 1, 1.0, z + 0.7, std(0x8a4a6a, 0.5), { surface: 'wood' });
            k.box(x - 1.02, 0.95, z - 0.72, x + 1.02, 1.05, z + 0.72, std(0xd8b860, 0.3, { metalness: 0.8 }), { collide: false });
            const d = new THREE.Group();
            const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.3, 12), std(0xf0c8d8, 0.6)); skirt.position.y = 0.3; d.add(skirt);
            const bd = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.35, 8), std(0xf0e0d0, 0.4)); bd.position.y = 0.6; d.add(bd);
            const hd = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), std(0xf0e0d0, 0.4)); hd.position.y = 0.85; d.add(hd);
            const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.5, 5), std(0xf0e0d0, 0.4)); arm.position.y = 0.95; arm.rotation.z = 0.3; d.add(arm);
            d.position.set(O.x + x, O.y + 1.05, O.z + z);
            add(d);
            dancers.push(d);
          } else if (r < 0.7) {
            // Crayons, lying where they rolled
            const cols = [0xd83a3a, 0x3a6ad8, 0x3ab85a, 0xe0c83a, 0x8a3ad8, 0x1a1a1a];
            for (let q = 0; q < 2 + Math.floor(rng() * 3); q++) {
              const m = std(cols[Math.floor(rng() * cols.length)], 0.7);
              const len = 3 + rng() * 1.5, yaw = rng() * 6, px = x + (rng() - 0.5) * C * 0.5, pz = z + (rng() - 0.5) * C * 0.5;
              const c = new THREE.CylinderGeometry(0.22, 0.22, len, 8);
              const tip = new THREE.ConeGeometry(0.22, 0.6, 8);
              tip.translate(0, len / 2 + 0.3, 0);
              for (const g of [c, tip]) { g.rotateZ(Math.PI / 2); g.rotateY(yaw); g.translate(px, 0.22, pz); k.add(g, m); }
              k.colliders.push({ kind: 'cyl', x: O.x + px, z: O.z + pz, r: 0.4, minY: O.y, maxY: O.y + 0.44, surface: 'wood' });
            }
          }
        }
        this.anims.push((t) => {
          rockers.forEach((g, q) => { g.rotation.z = Math.sin(t * 1.3 + q) * 0.12; });
          dancers.forEach((d) => { d.rotation.y = t * 1.4; });
        });
        break;
      }
      case 'static': {
        // Old living rooms: every TV is on and showing static (and sometimes a face in the static),
        // couches facing the screens, lamps, rugs, and family photos with no faces
        const scr = document.createElement('canvas');
        scr.width = 64; scr.height = 48;
        const sg = scr.getContext('2d')!;
        const stTex = new THREE.CanvasTexture(scr);
        stTex.colorSpace = THREE.SRGBColorSpace;
        stTex.magFilter = THREE.NearestFilter;
        const screenM = new THREE.MeshBasicMaterial({ map: stTex, color: new THREE.Color(1.5, 1.5, 1.7) });
        let redraw = 0, faceT = 0, nextFace = 6;
        this.anims.push((t, dt) => {
          redraw -= dt;
          nextFace -= dt;
          if (nextFace <= 0) { nextFace = 8 + Math.random() * 10; faceT = 0.5; }
          faceT -= dt;
          if (redraw > 0) return;
          redraw = 0.07;
          const img = sg.createImageData(64, 48);
          for (let q = 0; q < img.data.length; q += 4) { const v = Math.random() * 230; img.data[q] = v; img.data[q + 1] = v; img.data[q + 2] = v; img.data[q + 3] = 255; }
          sg.putImageData(img, 0, 0);
          if (faceT > 0) {
            sg.fillStyle = 'rgba(240, 240, 240, 0.8)'; sg.beginPath(); sg.ellipse(32, 24, 14, 18, 0, 0, 7); sg.fill();
            sg.fillStyle = '#000'; sg.beginPath(); sg.ellipse(26, 20, 3, 5, 0, 0, 7); sg.fill(); sg.beginPath(); sg.ellipse(38, 20, 3, 5, 0, 0, 7); sg.fill(); sg.beginPath(); sg.ellipse(32, 33, 4, 6, 0, 0, 7); sg.fill();
          }
          sg.fillStyle = 'rgba(0,0,0,0.3)'; sg.fillRect(0, ((t * 25) % 56) - 8, 64, 8);
          stTex.needsUpdate = true;
        });
        const woodM = std(0x4a2e18, 0.55), dark = std(0x141210, 0.5), fabrics = [std(0x6a5a2a, 1), std(0x7a3a1a, 1), std(0x3a4a2a, 1), std(0x5a3a4a, 1)];
        const shade = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.4, 0.8), side: THREE.DoubleSide });
        const rugM = [std(0x7a4a1a, 1), std(0x4a2a1a, 1), std(0x6a6a3a, 1)];
        const photo = canvasTex(64, (g, s) => {
          g.fillStyle = '#4a3a2a'; g.fillRect(0, 0, s, s);
          g.fillStyle = '#c8b898'; g.fillRect(5, 5, s - 10, s - 10);
          for (const px of [20, 44]) { g.fillStyle = '#3a3028'; g.beginPath(); g.arc(px, 26, 8, 0, 7); g.fill(); g.fillRect(px - 9, 34, 18, 26); }
          noiseFill(g, s, rng, 20);
        });
        const photoM = new THREE.MeshStandardMaterial({ map: photo, roughness: 0.6 });
        for (const [i, j] of rooms) {
          const faces = this.map.wallFaces(i, j, 0, 0, 0);
          const r = rng();
          if (r < 0.5 && faces.length) {
            // A TV against one wall…
            const f = faces[Math.floor(rng() * faces.length)];
            const along = new THREE.Vector3(-f.normal.z, 0, f.normal.x);
            const p = f.pos.clone().addScaledVector(f.normal, 0.7).addScaledVector(along, (rng() - 0.5) * C * 0.3);
            const ax = Math.abs(f.normal.x) > 0.5;
            const sx = ax ? 0.45 : 0.7, sz = ax ? 0.7 : 0.45;
            k.box(p.x - sx, 0, p.z - sz, p.x + sx, 0.6, p.z + sz, woodM, { surface: 'wood' });
            const tv = new THREE.BoxGeometry(ax ? 0.7 : 1.1, 0.85, ax ? 1.1 : 0.7);
            tv.translate(p.x, 1.03, p.z);
            k.add(tv, woodM);
            const s = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.62), screenM);
            s.position.set(O.x + p.x + f.normal.x * 0.36, O.y + 1.05, O.z + p.z + f.normal.z * 0.36);
            s.lookAt(s.position.clone().add(f.normal));
            add(s);
            for (const dz of [-0.1, 0.1]) { const a = new THREE.CylinderGeometry(0.01, 0.01, 0.8, 4); a.translate(0, 0.4, 0); a.rotateZ(dz * 5); a.rotateY(Math.atan2(along.x, along.z)); a.translate(p.x, 1.45, p.z); k.add(a, dark); }
            this.tvs.push({ pos: new THREE.Vector3(O.x + p.x, O.y, O.z + p.z), normal: f.normal.clone() });
            // …and a couch facing it
            if (rng() < 0.7) {
              const c = p.clone().addScaledVector(f.normal, C * 0.45);
              const fm = fabrics[Math.floor(rng() * fabrics.length)];
              const lx = ax ? 0.5 : 1.3, lz = ax ? 1.3 : 0.5;
              k.box(c.x - lx, 0, c.z - lz, c.x + lx, 0.5, c.z + lz, fm, { surface: 'wood' });
              const b = c.clone().addScaledVector(f.normal, 0.4);
              k.box(b.x - (ax ? 0.12 : lx), 0.5, b.z - (ax ? lz : 0.12), b.x + (ax ? 0.12 : lx), 1.1, b.z + (ax ? lz : 0.12), fm, { collide: false });
              for (const sd of [-1, 1]) { const a = c.clone().addScaledVector(along, sd * 1.25); k.box(a.x - (ax ? lx : 0.12), 0.5, a.z - (ax ? 0.12 : lz), a.x + (ax ? lx : 0.12), 0.8, a.z + (ax ? 0.12 : lz), fm, { collide: false }); }
            }
          } else if (r < 0.65) {
            // A floor lamp, still on
            const x = cx(i) + C * 0.33, z = cz(j) - C * 0.33;
            k.cyl(x, z, 0.03, 0, 1.7, dark, { collide: false, seg: 6 });
            k.cyl(x, z, 0.2, 0, 0.04, dark, { collide: false, seg: 10 });
            const sh = new THREE.CylinderGeometry(0.18, 0.32, 0.38, 14, 1, true);
            sh.translate(x, 1.75, z);
            k.add(sh, shade);
          }
          if (rng() < 0.35) {
            const rug = new THREE.Mesh(new THREE.CircleGeometry(1.2 + rng() * 0.8, 20), rugM[Math.floor(rng() * rugM.length)]);
            rug.rotation.x = -Math.PI / 2;
            rug.scale.x = 1.5;
            rug.position.set(O.x + cx(i), O.y + 0.01, O.z + cz(j));
            add(rug);
          }
          if (faces.length && rng() < 0.3) {
            const f = faces[Math.floor(rng() * faces.length)];
            const pf = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.6), photoM);
            pf.position.set(O.x + f.pos.x + f.normal.x * 0.3, O.y + 1.9, O.z + f.pos.z + f.normal.z * 0.3);
            pf.lookAt(pf.position.clone().add(f.normal));
            pf.rotation.z += (rng() - 0.5) * 0.2;
            add(pf);
          }
        }
        break;
      }
      case 'mannequins': {
        // Crowds of mannequins in stiff poses, clothing rails, and spotlights on the floor
        const geos: THREE.BufferGeometry[] = [];
        // A handful of poses, reused (building each one from scratch is slow)
        const poses = Array.from({ length: 6 }, () => mannequinGeometry(rng));
        const rail = std(0x8a8a8a, 0.4, { metalness: 0.8 });
        const cloth = [std(0x5a3a3a, 1), std(0x2a3a5a, 1), std(0x4a4a3a, 1)];
        for (const [i, j] of rooms) {
          const cnt = Math.floor(rng() * 5);
          for (let q = 0; q < cnt; q++) {
            const x = cx(i) + (rng() - 0.5) * C * 0.7, z = cz(j) + (rng() - 0.5) * C * 0.7;
            const g = poses[Math.floor(rng() * poses.length)].clone();
            g.rotateY(rng() * Math.PI * 2);
            g.translate(O.x + x, O.y, O.z + z);
            geos.push(g);
            k.colliders.push({ kind: 'cyl', x: O.x + x, z: O.z + z, r: 0.3, minY: O.y, maxY: O.y + 1.9, surface: 'plastic' });
          }
          if (rng() < 0.2) {
            const x = cx(i), z = cz(j) + C * 0.3;
            k.box(x - 1.3, 1.7, z - 0.03, x + 1.3, 1.75, z + 0.03, rail, { collide: false });
            for (const dx of [-1.3, 1.3]) k.box(x + dx - 0.03, 0, z - 0.03, x + dx + 0.03, 1.75, z + 0.03, rail, { collide: false });
            for (let q = 0; q < 6; q++) k.box(x - 1.1 + q * 0.42, 0.75, z - 0.25, x - 0.85 + q * 0.42, 1.65, z + 0.25, cloth[q % 3], { collide: false });
          }
        }
        if (geos.length) {
          const merged = mergeGeometries(geos, false);
          if (merged) {
            const m = new THREE.Mesh(merged, std(0xd8c0a0, 0.45));
            m.castShadow = true;
            add(m);
          }
        }
        break;
      }
    }
  }
}
