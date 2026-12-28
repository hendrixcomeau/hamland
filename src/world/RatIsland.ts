import { makeCheeseCar } from '../combat/CheeseCar';
import { makeRatPlane } from '../game/Gear';
import { BackroomsMap, backroomsMaterials, BR, BR_ENTRY_ROW, BR_WALL_T, BR_X1, BR_Z1 } from './Backrooms';
import * as THREE from 'three';
import { glowTexture, plankTexture } from '../combat/WeaponPickups';
import type { RaiderKind } from '../creatures/Raiders';
import { box, segmentHitsCollider, type Collider } from '../game/Physics';
import { Kit } from './Kit';
import { mulberry32 } from '../util/noise';

/**
 * Level 3: the rats' airfield and Rat Island.
 *
 * Once the Dark Rat falls, the rats open a little airfield east of the burrow:
 * a runway, a tin-can hangar, a control tower, and a plane worth stealing. Sneak
 * in, take the plane and fly south over the sea to Rat Island, where a huge rat
 * castle waits on a plateau. Guards patrol everywhere, each showing a vision cone
 * on the ground; hold Shift to sneak past.
 *
 * The airfield is a flattened field in the home world (it's always flat; its
 * buildings and guards only appear once level 3 is open). The island is its own
 * region of the streamed world (everything with z < ISLAND_MIN_Z): open sea with
 * one island in it.
 */

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

export const ISLAND_MIN_Z = -30000;
export const inIsland = (z: number): boolean => z < ISLAND_MIN_Z;
/** Island centre. */
export const ISLAND = new THREE.Vector2(0, -40000);
export const ISLAND_R = 270;
/** The castle, on its plateau (a square CASTLE_HALF across each way from the centre). */
export const CASTLE = new THREE.Vector2(ISLAND.x - 20, ISLAND.y - 60);
export const CASTLE_HALF = 70;
export const CASTLE_FLOOR = 6;
const PLATEAU_R = 106;
/** Beach runway on the island's east side, running north–south. */
export const ISLAND_RUNWAY = { x: ISLAND.x + 160, z0: ISLAND.y - 90, z1: ISLAND.y + 130, h: 2.2, halfW: 5 };

/**
 * The dungeons under the castle: a maze of halls full of rats, reached down the
 * stairs behind the keep's locked door. (Built as its own sealed, roofed area far
 * out at sea, like the caves; the stairs take you there.) Local origin at DUNGEON.
 */
export const DUNGEON = new THREE.Vector2(ISLAND.x + 3000, ISLAND.y);
export const DUNGEON_FLOOR = 2;
/** Hall pitch: halls are 20 across with 6-thick walls between them, on a 3×3 grid. */
const DUN_P = 26;
const DUN_MIN = -17, DUN_MAX = 2 * DUN_P + 17;
/** The fake pillar in the throne room (local coords) and its secret room's floor height (rocket-jump to reach it). */
const FAKE_PILLAR = { x: 130, z: 74, floor: 7 };
/** Its neighbour is hollow too: the rat plane's hangar. */
const PLANE_PILLAR = { x: 116, z: 74 };
/** The King Rat's throne room: a giant hall east of the deepest hall (local coords; corridor from x = DUN_MAX - 1). */
const THR = { x0: 76, x1: 156, z0: 12, z1: 92, h: 18 };
export const inThroneRoom = (x: number, z: number): boolean => {
  const lx = x - DUNGEON.x, lz = z - DUNGEON.y;
  return lx > THR.x0 && lx < THR.x1 && lz > THR.z0 && lz < THR.z1;
};
/** Through the fake wall behind the throne: the Backrooms (see Backrooms.ts). */
export const inBackrooms = (x: number, z: number): boolean => {
  const lx = x - DUNGEON.x, lz = z - DUNGEON.y;
  return lx > BR.x0 && lx < BR_X1 && lz > BR.z0 && lz < BR_Z1;
};
export const inDungeon = (x: number, z: number): boolean => {
  const lx = x - DUNGEON.x, lz = z - DUNGEON.y;
  return (lx > DUN_MIN && lx < DUN_MAX && lz > DUN_MIN && lz < DUN_MAX)
    || (lx >= DUN_MAX - 1 && lx < THR.x1 + 4 && lz > THR.z0 - 4 && lz < THR.z1 + 4)
    || (lx >= THR.x1 && lx < BR_X1 + 1 && lz > BR.z0 - 1 && lz < BR_Z1 + 1);
};
/** No grappling hook in the castle or the dungeons. */
export const noGrappleAt = (x: number, z: number): boolean =>
  inDungeon(x, z) || (inIsland(z) && Math.abs(x - CASTLE.x) < CASTLE_HALF + 8 && Math.abs(z - CASTLE.y) < CASTLE_HALF + 8);

/** The rats' airfield in the home world (runway along X, apron + hangar on the +Z side). */
export const AIRPORT = new THREE.Vector2(100, -100);
const RUNWAY_HALF = 45;

/** Close enough to the airfield that Shift sneaks and the guards watch. */
export const nearAirport = (x: number, z: number): boolean => Math.hypot(x - AIRPORT.x, z - AIRPORT.y - 10) < 70;
/** Rat territory: Shift sneaks here instead of sprinting. */
export const inRatTerritory = (x: number, z: number): boolean => inIsland(z) || nearAirport(x, z);

/** No random rat camps on the island or on the airfield. */
export const level3CampFree = (x: number, z: number): boolean => !inIsland(z) && Math.hypot(x - AIRPORT.x, z - AIRPORT.y) > 75;

const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Distance from (x, z) to a rectangle (0 inside). */
const rectDist = (x: number, z: number, cx: number, cz: number, hx: number, hz: number) =>
  Math.hypot(Math.max(Math.abs(x - cx) - hx, 0), Math.max(Math.abs(z - cz) - hz, 0));

/** 0..1 flattening for the airfield (runway + apron). The height comes from the terrain. */
export function airportFlatK(x: number, z: number): number {
  if (Math.abs(x - AIRPORT.x) > 80 || Math.abs(z - AIRPORT.y) > 60) return 0;
  const run = rectDist(x, z, AIRPORT.x, AIRPORT.y, RUNWAY_HALF + 5, 6);
  const apron = rectDist(x, z, AIRPORT.x, AIRPORT.y + 17, 36, 14);
  return 1 - sstep(0, 14, Math.min(run, apron));
}

/** Island flats: the castle plateau and the beach runway. */
export function islandFlat(x: number, z: number): { k: number; h: number } {
  const dc = Math.hypot(x - CASTLE.x, z - CASTLE.y);
  const kc = 1 - sstep(PLATEAU_R, PLATEAU_R + 22, dc);
  const R = ISLAND_RUNWAY;
  const dr = rectDist(x, z, R.x, (R.z0 + R.z1) / 2, R.halfW + 2, (R.z1 - R.z0) / 2);
  const kr = 1 - sstep(0, 10, dr);
  return kc >= kr ? { k: kc, h: CASTLE_FLOOR } : { k: kr, h: R.h };
}

/** Circles where trees, mushrooms and the like must not grow. */
export function level3Exclusions(): { x: number; z: number; r: number }[] {
  const out: { x: number; z: number; r: number }[] = [];
  for (let x = -RUNWAY_HALF - 5; x <= RUNWAY_HALF + 5; x += 10) out.push({ x: AIRPORT.x + x, z: AIRPORT.y, r: 9 });
  for (let x = -34; x <= 34; x += 12) out.push({ x: AIRPORT.x + x, z: AIRPORT.y + 18, r: 14 });
  out.push({ x: CASTLE.x, z: CASTLE.y, r: PLATEAU_R + 4 });
  const R = ISLAND_RUNWAY;
  for (let z = R.z0; z <= R.z1; z += 10) out.push({ x: R.x, z, r: 9 });
  out.push({ x: DUNGEON.x + DUN_P, z: DUNGEON.y + DUN_P, r: 64 });
  out.push({ x: DUNGEON.x + (THR.x0 + THR.x1) / 2, z: DUNGEON.y + (THR.z0 + THR.z1) / 2, r: 62 });
  out.push({ x: DUNGEON.x + (BR.x0 + BR_X1) / 2, z: DUNGEON.y + (BR.z0 + BR_Z1) / 2, r: 122 });
  out.push({ x: DUNGEON.x + (THR.x1 + BR.x0) / 2, z: DUNGEON.y + 52, r: 10 });
  return out;
}

// ---------------------------------------------------------------------------
// Guards
// ---------------------------------------------------------------------------

export interface GuardRoute {
  pts: THREE.Vector3[];
  /** Sentries (one point): the way they face while sweeping their gaze. */
  face?: number;
}
export interface GuardPost {
  key: string;
  center: THREE.Vector3;
  roster: RaiderKind[];
  routes: GuardRoute[];
  leash: number;
}

// ---------------------------------------------------------------------------
// Textures
// ---------------------------------------------------------------------------

function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, repeat = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function stoneTexture(): THREE.CanvasTexture {
  return canvasTex(256, 256, (ctx) => {
    const rng = mulberry32(31);
    ctx.fillStyle = '#4a4744';
    ctx.fillRect(0, 0, 256, 256);
    const rows = 6;
    for (let r = 0; r < rows; r++) {
      const y = (r * 256) / rows, h = 256 / rows;
      let x = r % 2 ? -32 : 0;
      while (x < 256) {
        const w = 52 + rng() * 40;
        const l = 112 + rng() * 40;
        ctx.fillStyle = `rgb(${l},${l - 4},${l - 10})`;
        ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
        // Speckle + a little shading toward the bottom of each block
        for (let k = 0; k < 30; k++) {
          ctx.fillStyle = `rgba(${rng() < 0.5 ? '40,38,36' : '200,196,188'},${0.08 + rng() * 0.1})`;
          ctx.fillRect(x + 2 + rng() * (w - 6), y + 2 + rng() * (h - 6), 2 + rng() * 4, 2 + rng() * 3);
        }
        const g = ctx.createLinearGradient(0, y, 0, y + h);
        g.addColorStop(0, 'rgba(255,255,255,0.06)');
        g.addColorStop(1, 'rgba(0,0,0,0.18)');
        ctx.fillStyle = g;
        ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
        x += w;
      }
    }
  }, true);
}

function asphaltTexture(): THREE.CanvasTexture {
  return canvasTex(128, 128, (ctx) => {
    const rng = mulberry32(5);
    ctx.fillStyle = '#34363a';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 900; i++) {
      const l = 30 + rng() * 60;
      ctx.fillStyle = `rgba(${l},${l},${l + 4},0.5)`;
      ctx.fillRect(rng() * 128, rng() * 128, 1.5, 1.5);
    }
  }, true);
}

function ratFlagTexture(bg = '#5a1414'): THREE.CanvasTexture {
  return canvasTex(128, 192, (ctx) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 128, 192);
    ctx.fillStyle = '#c9a227';
    ctx.fillRect(0, 0, 128, 8); ctx.fillRect(0, 184, 128, 8);
    // Swallow-tail cut at the bottom
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath(); ctx.moveTo(30, 192); ctx.lineTo(64, 160); ctx.lineTo(98, 192); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    drawRatSkull(ctx, 64, 84, 1, '#ece4cf', bg);
  });
}

/** A crude rat skull (the rats' sigil). */
function drawRatSkull(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, bone: string, hole: string): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.fillStyle = bone;
  ctx.beginPath(); ctx.ellipse(0, -4, 26, 22, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-16, 6); ctx.lineTo(0, 40); ctx.lineTo(16, 6); ctx.fill();
  ctx.beginPath(); ctx.arc(-22, -26, 12, 0, Math.PI * 2); ctx.arc(22, -26, 12, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = hole;
  ctx.beginPath(); ctx.ellipse(-10, -4, 7, 8, 0, 0, Math.PI * 2); ctx.ellipse(10, -4, 7, 8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(-4, 28, 3, 10); ctx.fillRect(1, 28, 3, 10);
  // Crossed bones behind
  ctx.restore();
}

function signTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  return canvasTex(512, 128, (ctx) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = fg;
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 496, 112);
    ctx.font = '900 76px ui-rounded, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = fg;
    ctx.fillText(text, 256, 68);
  });
}

function emblemTexture(): THREE.CanvasTexture {
  return canvasTex(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 10, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,60,40,0.9)');
    g.addColorStop(1, 'rgba(255,20,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    drawRatSkull(ctx, 64, 66, 1.25, '#ffd9c0', '#5a0a00');
  });
}

// ---------------------------------------------------------------------------
// Geometry kit: boxes/cylinders in local coords, merged per material, with colliders
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Materials (shared)
// ---------------------------------------------------------------------------

let MATS: ReturnType<typeof makeMats> | null = null;
function makeMats() {
  const stoneMap = stoneTexture();
  const plank = plankTexture().clone();
  plank.wrapS = plank.wrapT = THREE.RepeatWrapping;
  plank.needsUpdate = true;
  const asphalt = asphaltTexture();
  return {
    stone: new THREE.MeshStandardMaterial({ map: stoneMap, color: 0xc8c2b8, roughness: 0.92 }),
    darkStone: new THREE.MeshStandardMaterial({ map: stoneMap, color: 0x8a847c, roughness: 0.9 }),
    floor: new THREE.MeshStandardMaterial({ map: stoneMap, color: 0x9a8f80, roughness: 0.85 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x7a2a22, roughness: 0.75, flatShading: true }),
    wood: new THREE.MeshStandardMaterial({ map: plank, color: 0xd8c0a0, roughness: 0.85 }),
    darkWood: new THREE.MeshStandardMaterial({ map: plank, color: 0x6a4a30, roughness: 0.85 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x3a3a3e, roughness: 0.45, metalness: 0.8 }),
    tin: new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.35, metalness: 0.85, side: THREE.DoubleSide }),
    hay: new THREE.MeshStandardMaterial({ color: 0xd9b45a, roughness: 1 }),
    red: new THREE.MeshStandardMaterial({ color: 0x8a1a1a, roughness: 0.9 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd4a52a, roughness: 0.35, metalness: 0.9 }),
    cheese: new THREE.MeshStandardMaterial({ color: 0xf2c94c, roughness: 0.6 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x9fd8ff, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.45 }),
    asphalt: new THREE.MeshStandardMaterial({ map: asphalt, color: 0xffffff, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2 }),
    concrete: new THREE.MeshStandardMaterial({ map: asphalt, color: 0xd8cbb0, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2 }),
    paint: new THREE.MeshStandardMaterial({ color: 0xf4f0e0, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -4 }),
    orange: new THREE.MeshStandardMaterial({ color: 0xf07a1a, roughness: 0.7, side: THREE.DoubleSide }),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.6, 0.6) }),
    redLamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.3, 0.2) }),
  };
}
const mats = () => (MATS ??= makeMats());

// ---------------------------------------------------------------------------
// The level
// ---------------------------------------------------------------------------

interface Flame { s: THREE.Sprite; base: number; ph: number }

export class RatIsland {
  readonly root = new THREE.Group();
  readonly colliders: Collider[] = [];
  readonly blockers: THREE.Object3D[] = [];
  airportBuilt = false;
  islandBuilt = false;
  /** Parked-plane spots (the stolen plane always waits at the one in your region). */
  airportPlane = { pos: new THREE.Vector3(), yaw: Math.PI };
  islandPlane = { pos: new THREE.Vector3(), yaw: 0 };
  airportGuards: GuardPost[] = [];
  islandGuards: GuardPost[] = [];
  /** The sealed throne-room door (top of the keep's stairs). */
  throneDoor = new THREE.Vector3();
  /** A treasure chest on the keep's upper floor. */
  chestSpot = new THREE.Vector3();
  /** The locked door (opens with the castle key) and the stairs behind it. */
  private door: THREE.Group | null = null;
  private doorY = 0;
  doorCol: Collider | null = null;
  private doorT = -1;
  doorOpen = false;
  keySpot = new THREE.Vector3();
  private key: THREE.Group | null = null;
  /** Bottom of the stairway behind the keep: the way down into the dungeons. */
  stairsDown = new THREE.Vector3();
  dungeonBuilt = false;
  dungeonGuards: GuardPost[] = [];
  dungeonArrival = new THREE.Vector3();
  stairsUp = new THREE.Vector3();
  bossGate = new THREE.Vector3();
  /** The portcullis between the deepest hall and the throne room. */
  private gate: THREE.Group | null = null;
  private gateCol: Collider | null = null;
  private gateY = 0;
  /** 0 = shut … 1 = fully up. */
  private gateK = 0;
  gateOpen = false;
  /** Walk past this x (world) inside the throne room and the gate slams shut behind you. */
  throneTriggerX = 0;
  kingSpawn = new THREE.Vector3();
  throneCenter = new THREE.Vector3();
  /** Just outside the gate, in the deepest hall (where you get back up if the King knocks you out). */
  gateOutside = new THREE.Vector3();
  private readonly dunLights: THREE.PointLight[] = [];
  /** The Backrooms maze (for the monster's pathfinding). */
  readonly backrooms = new BackroomsMap();
  /** Just inside the Backrooms; and where you wake up (in front of the throne) if the monster gets you. */
  backroomsEntry = new THREE.Vector3();
  backroomsWake = new THREE.Vector3();
  private brPanel: THREE.MeshBasicMaterial | null = null;
  /** The Cheese Car on display in the fake pillar's secret room. */
  cheeseCarSpot = new THREE.Vector3();
  private cheeseCar: THREE.Group | null = null;
  /** The rat plane (your plane-glider) in the next pillar over. */
  ratPlaneSpot = new THREE.Vector3();
  private ratPlane: THREE.Group | null = null;
  private ratPlaneGlow: THREE.Sprite | null = null;
  private cheeseGlow: THREE.Sprite | null = null;
  dungeonChest = new THREE.Vector3();
  private readonly lights: THREE.PointLight[] = [];
  /** Where you wash up if you end up in the sea. */
  beachSpot = new THREE.Vector3();
  private readonly flames: Flame[] = [];
  private sock: THREE.Object3D | null = null;
  private dish: THREE.Object3D | null = null;
  private beacon: THREE.MeshBasicMaterial | null = null;
  private readonly flags: THREE.Object3D[] = [];
  private t = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
  }

  /** Lights only switch on while you're on the island (lots of lights slow every scene down). */
  private addLight(color: number, intensity: number, dist: number, at: THREE.Vector3): void {
    const l = new THREE.PointLight(color, intensity, dist, 1.4);
    l.position.copy(at);
    l.visible = false;
    this.root.add(l);
    this.lights.push(l);
  }

  /** The castle key, glowing on its table. */
  placeKey(): void {
    if (this.key) return;
    const g = new THREE.Group();
    const gold = mats().gold;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.05, 8, 18), gold);
    ring.position.y = 0.22;
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.5, 0.07), gold);
    shaft.position.y = -0.15;
    const bit1 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.07), gold);
    bit1.position.set(0.08, -0.32, 0);
    const bit2 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.07), gold);
    bit2.position.set(0.06, -0.18, 0);
    g.add(ring, shaft, bit1, bit2);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(2, 1.6, 0.5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(1.4);
    g.add(glow);
    g.position.copy(this.keySpot).add(new THREE.Vector3(0, 0.55, 0));
    this.root.add(g);
    this.key = g;
  }

  takeKey(): void {
    this.key?.removeFromParent();
    this.key = null;
  }

  get keyPresent(): boolean {
    return !!this.key;
  }

  /** Raise (open) or drop (shut) the throne-room portcullis. */
  setGate(open: boolean, instant = false): void {
    this.gateOpen = open;
    if (this.gateCol) this.gateCol.disabled = open;
    if (instant) this.gateK = open ? 1 : 0;
  }

  /** Backrooms lights: 1 = steady hum, lower = flickering/dimming. */
  setBackroomsLight(k: number): void {
    this.brPanel?.color.setRGB(2.2 * k, 2.1 * k, 1.7 * k);
  }

  /** Dungeon lights only switch on while you're down there. */
  private addDunLight(color: number, intensity: number, dist: number, at: THREE.Vector3): void {
    const l = new THREE.PointLight(color, intensity, dist, 1.2);
    l.position.copy(at);
    l.visible = false;
    this.root.add(l);
    this.dunLights.push(l);
  }

  /** Unlock the door: it grinds up into the wall. */
  openDoor(instant = false): void {
    if (this.doorOpen || !this.door || !this.doorCol) return;
    this.doorOpen = true;
    this.doorCol.disabled = true;
    if (instant) this.door.position.y = this.doorY + 9.2;
    else this.doorT = 0;
  }

  private addFlame(at: THREE.Vector3, size = 0.9, color = new THREE.Color(2.4, 1.1, 0.35)): void {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    s.position.copy(at);
    s.scale.setScalar(size);
    this.root.add(s);
    this.flames.push({ s, base: size, ph: Math.random() * 10 });
  }

  /** A wall torch: iron bracket + flame. `nx, nz` = the way the wall faces. */
  private torch(k: Kit, x: number, y: number, z: number, nx: number, nz: number): void {
    const M = mats();
    const bx = x + nx * 0.16, bz = z + nz * 0.16, hx = nx ? 0.15 : 0.06, hz = nz ? 0.15 : 0.06;
    k.box(bx - hx, y - 0.5, bz - hz, bx + hx, y, bz + hz, M.iron, { collide: false });
    k.cyl(x + nx * 0.3, z + nz * 0.3, 0.12, y, y + 0.25, M.iron, { collide: false, rTop: 0.18, seg: 8 });
    this.addFlame(new THREE.Vector3(k.ox + x + nx * 0.3, k.oy + y + 0.45, k.oz + z + nz * 0.3), 0.8);
  }

  private banner(x: number, y: number, z: number, w: number, h: number, yaw: number, tex: THREE.Texture): void {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9 }));
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    m.castShadow = true;
    this.root.add(m);
  }

  private flagPole(k: Kit, x: number, z: number, h: number, y0 = 0): void {
    const M = mats();
    k.cyl(x, z, 0.08, y0, h, M.iron, { collide: false, seg: 8 });
    const f = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.1), new THREE.MeshStandardMaterial({ map: ratFlagTexture('#2a2420'), side: THREE.DoubleSide, transparent: true, alphaTest: 0.4 }));
    f.geometry.translate(0.8, 0, 0);
    f.position.set(k.ox + x, k.oy + h - 0.6, k.oz + z);
    this.root.add(f);
    this.flags.push(f);
  }

  private crate(k: Kit, x: number, z: number, s: number, y = 0, yaw = 0): void {
    void yaw;
    const M = mats();
    k.box(x - s / 2, y, z - s / 2, x + s / 2, y + s, z + s / 2, M.wood, { surface: 'wood', tile: s });
    // Dark slats on the faces
    k.box(x - s / 2 - 0.02, y + s * 0.42, z - s / 2 - 0.02, x + s / 2 + 0.02, y + s * 0.58, z + s / 2 + 0.02, M.darkWood, { collide: false, tile: s });
  }

  private barrel(k: Kit, x: number, z: number, r = 0.6, h = 1.3): void {
    const M = mats();
    k.cyl(x, z, r, 0, h, M.darkWood, { surface: 'wood', seg: 14, tile: 1 });
    for (const yy of [0.2, h - 0.3]) k.cyl(x, z, r + 0.03, yy, yy + 0.1, M.iron, { collide: false, seg: 14 });
  }

  private hay(k: Kit, x: number, z: number, along: 'x' | 'z'): void {
    const M = mats();
    if (along === 'x') k.box(x - 1, 0, z - 0.6, x + 1, 1.1, z + 0.6, M.hay, { surface: 'plant', tile: 1 });
    else k.box(x - 0.6, 0, z - 1, x + 0.6, 1.1, z + 1, M.hay, { surface: 'plant', tile: 1 });
  }

  // -------------------------------------------------------------------------
  // The airfield (home world)
  // -------------------------------------------------------------------------

  buildAirport(groundAt: (x: number, z: number) => number): Collider[] {
    if (this.airportBuilt) return [];
    this.airportBuilt = true;
    const M = mats();
    const ax = AIRPORT.x, az = AIRPORT.y, ay = groundAt(ax, az);
    const k = new Kit(ax, ay, az);
    const flat = (w: number, d: number, x: number, z: number, y: number, mat: THREE.Material) => {
      const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
      g.translate(x, y, z);
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 4, uv.getY(i) * d / 4);
      k.add(g, mat);
    };
    // Runway, apron, markings
    flat(RUNWAY_HALF * 2, 7, 0, 0, 0.03, M.asphalt);
    flat(44, 16, 0, 12, 0.03, M.concrete);
    for (let x = -RUNWAY_HALF + 6; x < RUNWAY_HALF - 5; x += 5) k.box(x - 1, 0.035, -0.12, x + 1, 0.045, 0.12, M.paint, { collide: false });
    for (const end of [-1, 1]) for (let z = -2.6; z <= 2.6; z += 0.75) {
      const x = end * (RUNWAY_HALF - 2.5);
      k.box(x - 1.5, 0.035, z - 0.18, x + 1.5, 0.045, z + 0.18, M.paint, { collide: false });
    }
    // Edge lights
    for (let x = -RUNWAY_HALF; x <= RUNWAY_HALF; x += 6) for (const z of [-3.9, 3.9]) k.box(x - 0.08, 0, z - 0.08, x + 0.08, 0.16, z + 0.08, Math.abs(x) > RUNWAY_HALF - 1 ? M.redLamp : M.lamp, { collide: false });

    // Hangar: half a giant tin can, open toward the runway
    {
      const R = 6, z0 = 18, z1 = 30;
      const shell = new THREE.CylinderGeometry(R, R, z1 - z0, 28, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2);
      shell.translate(0, 0, (z0 + z1) / 2);
      k.add(shell, M.tin, true);
      // Corrugation rings
      for (let z = z0 + 0.5; z < z1; z += 1) {
        const ring = new THREE.TorusGeometry(R + 0.02, 0.05, 4, 28, Math.PI);
        ring.translate(0, 0, z);
        k.add(ring, M.tin);
      }
      const back = new THREE.CircleGeometry(R, 28, 0, Math.PI);
      back.translate(0, 0, z1);
      k.add(back, M.tin, true);
      k.colliders.push(
        box(ax - R, ay, az + z1 - 0.2, ax + R, ay + R, az + z1 + 0.2),
        box(ax - R - 0.2, ay, az + z0, ax - R + 0.6, ay + 3.5, az + z1),
        box(ax + R - 0.6, ay, az + z0, ax + R + 0.2, ay + 3.5, az + z1),
      );
      for (const c of k.colliders.slice(-3)) c.surface = 'metal';
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), new THREE.MeshStandardMaterial({ map: signTexture('RAT AIR ✈', '#2a2420', '#f2c94c'), roughness: 0.7 }));
      sign.position.set(ax, ay + 6.9, az + z0 - 0.05);
      sign.rotation.y = Math.PI;
      this.root.add(sign);
      k.box(-3.1, 6.1, z0 - 0.1, 3.1, 6.15, z0 + 0.4, M.iron, { collide: false });
      // Stuff inside
      this.crate(k, -4, 27.5, 1.4);
      this.crate(k, -4, 26, 1.1, 0);
      this.barrel(k, 4.2, 27.6);
      this.barrel(k, 3.4, 28.4, 0.5, 1.1);
    }

    // Control tower: stacked tin cans with a glass cabin and a spinning radar dish
    {
      const tx = -28, tz = 12;
      k.cyl(tx, tz, 2.2, 0, 4, M.tin, { surface: 'metal', seg: 20 });
      k.cyl(tx, tz, 1.8, 4, 8, M.tin, { surface: 'metal', seg: 20 });
      for (const yy of [3.9, 7.9]) k.cyl(tx, tz, 2.25, yy, yy + 0.2, M.iron, { collide: false, seg: 20 });
      k.box(tx - 2.3, 8, tz - 2.3, tx + 2.3, 8.2, tz + 2.3, M.iron, { surface: 'metal' });
      k.box(tx - 2.2, 8.2, tz - 2.2, tx + 2.2, 10.4, tz + 2.2, M.glass, { collide: false });
      k.box(tx - 2.5, 10.4, tz - 2.5, tx + 2.5, 10.7, tz + 2.5, M.darkWood, { collide: false });
      k.cyl(tx + 1.4, tz - 1.4, 0.05, 10.7, 12.5, M.iron, { collide: false, seg: 6 });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), (this.beacon = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.2, 0.1) })));
      bulb.position.set(ax + tx + 1.4, ay + 12.6, az + tz - 1.4);
      this.root.add(bulb);
      const dish = new THREE.Group();
      const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 8, 0, Math.PI * 2, 0, Math.PI / 3), M.tin);
      bowl.rotation.x = -Math.PI / 2 - 0.5;
      dish.add(bowl);
      dish.position.set(ax + tx - 1, ay + 11.4, az + tz + 1);
      k.cyl(tx - 1, tz + 1, 0.08, 10.7, 11.3, M.iron, { collide: false, seg: 6 });
      this.root.add(dish);
      this.dish = dish;
    }

    // Windsock
    {
      const wx = 32, wz = 8;
      k.cyl(wx, wz, 0.07, 0, 5, M.iron, { collide: false, seg: 8 });
      const sock = new THREE.Group();
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.15, 1.8, 12, 4, true), M.orange);
      cone.rotation.z = Math.PI / 2;
      cone.position.x = 0.9;
      sock.add(cone);
      sock.position.set(ax + wx, ay + 4.9, az + wz);
      this.root.add(sock);
      this.sock = sock;
    }

    // Fuel thimbles, crates (cover!), a flag
    this.barrel(k, 14, 16, 0.55, 1.1);
    this.barrel(k, 15.3, 16.6, 0.55, 1.1);
    this.barrel(k, 14.5, 17.6, 0.55, 1.1);
    this.crate(k, 8, 7, 1.5);
    this.crate(k, -12, 7.6, 1.5);
    this.crate(k, -13.6, 8.8, 1.2);
    this.crate(k, -12.2, 7.8, 1.0, 1.5);
    this.crate(k, 19, 7.6, 1.4);
    this.crate(k, -7, 18.5, 1.6);
    this.crate(k, 10, 21, 1.3);
    this.hay(k, -18, 10, 'z');
    this.hay(k, 22, 14, 'x');
    this.flagPole(k, -20, 20, 6);
    this.flagPole(k, 20, -6, 5);

    const blocker = k.build(this.root);
    if (blocker) this.blockers.push(blocker);
    this.colliders.push(...k.colliders);

    this.airportPlane = { pos: new THREE.Vector3(ax, ay, az + 12), yaw: Math.PI };
    const P = (x: number, z: number) => new THREE.Vector3(ax + x, groundAt(ax + x, az + z), az + z);
    this.airportGuards = [{
      key: 'guard:airport',
      center: P(0, 10),
      roster: ['scout', 'slinger', 'scout', 'brute'],
      leash: 32,
      routes: [
        { pts: [P(-18, 5.5), P(18, 5.5)] },
        { pts: [P(-38, -5.5), P(38, -5.5)] },
        { pts: [P(6, 15)], face: -Math.PI / 2 },
        { pts: [P(-24, 17), P(-9, 23)] },
      ],
    }];
    return k.colliders;
  }

  // -------------------------------------------------------------------------
  // Rat Island
  // -------------------------------------------------------------------------

  buildIsland(groundAt: (x: number, z: number) => number): Collider[] {
    if (this.islandBuilt) return [];
    this.islandBuilt = true;
    const out: Collider[] = [];
    out.push(...this.buildCastle(groundAt));
    out.push(...this.buildBeach(groundAt));
    this.colliders.push(...out);
    return out;
  }

  private buildBeach(groundAt: (x: number, z: number) => number): Collider[] {
    const M = mats();
    const R = ISLAND_RUNWAY;
    const k = new Kit(R.x, R.h, (R.z0 + R.z1) / 2);
    const len = R.z1 - R.z0;
    const g = new THREE.PlaneGeometry(7, len).rotateX(-Math.PI / 2);
    g.translate(0, 0.03, 0);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 7 / 4, uv.getY(i) * len / 4);
    k.add(g, M.asphalt);
    for (let z = -len / 2 + 6; z < len / 2 - 5; z += 5) k.box(-0.12, 0.035, z - 1, 0.12, 0.045, z + 1, M.paint, { collide: false });
    for (let z = -len / 2; z <= len / 2; z += 6) for (const x of [-3.9, 3.9]) k.box(x - 0.08, 0, z - 0.08, x + 0.08, 0.16, z + 0.08, M.lamp, { collide: false });
    // A little shack, crates and a windsock by the north end (near where the plane waits)
    const sz = -len / 2 + 14;
    k.box(-11, 0, sz - 3, -6, 3, sz + 3, M.wood, { surface: 'wood', blocker: true });
    k.box(-11.4, 3, sz - 3.4, -5.6, 3.3, sz + 3.4, M.roof, { collide: false });
    this.crate(k, -6.5, sz + 5, 1.3);
    this.crate(k, -7.6, sz + 6.2, 1.1);
    this.barrel(k, 6.5, sz - 2);
    this.flagPole(k, 7, sz + 4, 6);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.25), new THREE.MeshStandardMaterial({ map: signTexture('RAT ISLAND', '#5a1414', '#ece4cf'), roughness: 0.7 }));
    sign.position.set(R.x - 5.95, R.h + 2.2, k.oz + sz);
    sign.rotation.y = Math.PI / 2;
    this.root.add(sign);
    const blocker = k.build(this.root);
    if (blocker) this.blockers.push(blocker);

    this.islandPlane = { pos: new THREE.Vector3(R.x, R.h, R.z0 + 10), yaw: 0 };
    this.beachSpot.set(R.x - 3, R.h, R.z1 - 8);
    // Shore patrol between the runway and the castle gate
    const P = (x: number, z: number) => new THREE.Vector3(x, groundAt(x, z), z);
    this.islandGuards.push({
      key: 'guard:shore',
      center: P(CASTLE.x + CASTLE_HALF + 20, CASTLE.y),
      roster: ['scout', 'scout', 'slinger'],
      leash: 30,
      routes: [
        { pts: [P(CASTLE.x + CASTLE_HALF + 14, CASTLE.y - 30), P(CASTLE.x + CASTLE_HALF + 14, CASTLE.y + 30)] },
        { pts: [P(CASTLE.x + CASTLE_HALF + 32, CASTLE.y + 20), P(CASTLE.x + CASTLE_HALF + 32, CASTLE.y - 24)] },
        { pts: [P(CASTLE.x - 30, CASTLE.y + CASTLE_HALF + 12), P(CASTLE.x - 70, CASTLE.y + CASTLE_HALF + 12)] },
      ],
    });
    return k.colliders;
  }

  private buildCastle(groundAt: (x: number, z: number) => number): Collider[] {
    const M = mats();
    const cx = CASTLE.x, cz = CASTLE.y, F = groundAt(cx, cz);
    const k = new Kit(cx, F, cz);
    const S = CASTLE_HALF, T = 3, WH = 16, GATE = 6, GH = 11;
    const blk = { blocker: true };

    // --- Curtain walls (the gate in the east wall is the only way in) ---
    k.box(-S, -4, -S, S, WH, -S + T, M.stone, blk);
    k.box(-S, -4, S - T, S, WH, S, M.stone, blk);
    k.box(-S, -4, -S + T, -S + T, WH, S - T, M.stone, blk);
    k.box(S - T, -4, -S + T, S, WH, -GATE, M.stone, blk);
    k.box(S - T, -4, GATE, S, WH, S - T, M.stone, blk);
    k.box(S - T, GH, -GATE, S, WH, GATE, M.stone, blk);
    // Buttresses along the outside of the walls
    for (let t = -S + 14; t < S - 10; t += 14) {
      k.box(t - 1, -4, -S - 1.5, t + 1, WH - 3, -S, M.darkStone);
      k.box(t - 1, -4, S, t + 1, WH - 3, S + 1.5, M.darkStone);
      k.box(-S - 1.5, -4, t - 1, -S, WH - 3, t + 1, M.darkStone);
      if (Math.abs(t) > 16) k.box(S, -4, t - 1, S + 1.5, WH - 3, t + 1, M.darkStone);
    }
    // Merlons along the wall tops
    for (let t = -S + 1.5; t < S - 1; t += 2.6) {
      k.box(t - 0.65, WH, -S, t + 0.65, WH + 1.6, -S + 0.8, M.stone, { collide: false });
      k.box(t - 0.65, WH, S - 0.8, t + 0.65, WH + 1.6, S, M.stone, { collide: false });
      k.box(-S, WH, t - 0.65, -S + 0.8, WH + 1.6, t + 0.65, M.stone, { collide: false });
      if (Math.abs(t) > 14) k.box(S - 0.8, WH, t - 0.65, S, WH + 1.6, t + 0.65, M.stone, { collide: false });
    }
    // Corner towers with tall red cone roofs, and mid-wall towers
    const towers: [number, number, number, number][] = [[-S, -S, 9, 28], [S, -S, 9, 28], [-S, S, 9, 28], [S, S, 9, 28], [0, -S, 6, 22], [-S, 0, 6, 22], [0, S, 6, 22]];
    for (const [x, z, r, h] of towers) {
      k.cyl(x, z, r, -4, h, M.stone, { seg: 24, tile: 2, blocker: true });
      k.cyl(x, z, r + 0.6, h - 0.6, h, M.darkStone, { collide: false, seg: 24 });
      const n = Math.round(r * 1.6);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        k.box(x + Math.cos(a) * (r - 0.3) - 0.6, h, z + Math.sin(a) * (r - 0.3) - 0.6, x + Math.cos(a) * (r - 0.3) + 0.6, h + 1.5, z + Math.sin(a) * (r - 0.3) + 0.6, M.stone, { collide: false });
      }
      // Arrow-slit windows
      for (const yy of [h * 0.45, h * 0.7]) for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        k.box(x + Math.cos(a) * r - 0.25, yy, z + Math.sin(a) * r - 0.25, x + Math.cos(a) * r + 0.25, yy + 2, z + Math.sin(a) * r + 0.25, M.iron, { collide: false });
      }
      k.cone(x, z, r + 1.2, h + 1.2, r * 1.5, M.roof, 24);
      this.flagPole(k, x, z, h + r * 1.5 + 5, h);
    }
    // Gatehouse towers, portcullis (raised), open gate doors
    for (const s of [-1, 1]) {
      const z0 = s < 0 ? -GATE - 10 : GATE, z1 = s < 0 ? -GATE : GATE + 10;
      k.box(S - 5, -4, z0, S + 5, 24, z1, M.stone, blk);
      for (let i = 0; i < 4; i++) {
        k.box(S - 5 + i * 2.8, 24, z0, S - 3.8 + i * 2.8, 25.6, z0 + 0.8, M.stone, { collide: false });
        k.box(S - 5 + i * 2.8, 24, z1 - 0.8, S - 3.8 + i * 2.8, 25.6, z1, M.stone, { collide: false });
      }
      k.box(S + 5, 10, z0 + 3, S + 5.3, 12.5, z0 + 4, M.iron, { collide: false });
      k.box(S, 0, s * GATE - (s < 0 ? 0.5 : 0), S + 5.6, GH - 0.4, s * GATE + (s > 0 ? 0.5 : 0), M.darkWood, { surface: 'wood' });
      this.banner(cx + S + 5.04, F + 15, cz + s * (GATE + 5), 4.5, 7, Math.PI / 2, ratFlagTexture());
      this.torch(k, S + 5, 6, s * (GATE + 1.5), 1, 0);
    }
    k.box(S + 5, GH, -GATE - 0.5, S + 5.8, GH + 2.5, GATE + 0.5, M.darkStone, { collide: false });
    for (let z = -GATE + 0.6; z <= GATE - 0.6; z += 1.2) {
      k.box(S - 1.6, GH - 1.2, z - 0.09, S - 1.4, GH, z + 0.09, M.iron, { collide: false });
      k.cone(S - 1.5, z, 0.14, GH - 1.6, 0.4, M.iron, 6);
    }
    // A stone road from the gate to the keep door
    k.box(0, 0.0, -24, S - T, 0.05, -16, M.floor, { collide: false, tile: 3 });

    // --- The keep ---
    const KX0 = -60, KX1 = 0, KZ0 = -50, KZ1 = 10, KT = 2.5, KH = 32, MZ = 10, DZ0 = -24, DZ1 = -16, DH = 9;
    const DZ = (DZ0 + DZ1) / 2;
    k.box(KX0, -1, KZ0, KX1, KH, KZ0 + KT, M.darkStone, blk);
    k.box(KX0, -1, KZ1 - KT, KX1, KH, KZ1, M.darkStone, blk);
    k.box(KX0, -1, KZ0 + KT, KX0 + KT, KH, DZ0, M.darkStone, blk);
    k.box(KX0, -1, DZ1, KX0 + KT, KH, KZ1 - KT, M.darkStone, blk);
    k.box(KX0, -1, DZ0, KX0 + KT, MZ, DZ1, M.darkStone, blk);
    k.box(KX0, MZ + 9, DZ0, KX0 + KT, KH, DZ1, M.darkStone, blk);
    k.box(KX1 - KT, -1, KZ0 + KT, KX1, KH, DZ0, M.darkStone, blk);
    k.box(KX1 - KT, -1, DZ1, KX1, KH, KZ1 - KT, M.darkStone, blk);
    k.box(KX1 - KT, DH, DZ0, KX1, KH, DZ1, M.darkStone, blk);
    k.box(KX0, KH, KZ0, KX1, KH + 1.2, KZ1, M.darkStone, blk);
    // Door frame
    k.box(KX1, 0, DZ0 - 0.7, KX1 + 0.6, DH + 0.7, DZ0, M.darkWood, { surface: 'wood' });
    k.box(KX1, 0, DZ1, KX1 + 0.6, DH + 0.7, DZ1 + 0.7, M.darkWood, { surface: 'wood' });
    k.box(KX1, DH, DZ0 - 0.7, KX1 + 0.6, DH + 0.7, DZ1 + 0.7, M.darkWood, { collide: false });
    // Tall arched windows (dark glass) high on the keep
    for (let t = KZ0 + 8; t < KZ1 - 4; t += 10) for (const x of [KX0 - 0.05, KX1 + 0.05]) {
      if (x > 0 && t > DZ0 - 4 && t < DZ1 + 4) continue;
      k.box(x - 0.1, 16, t - 1, x + 0.1, 22, t + 1, M.iron, { collide: false });
    }
    // Battlements, corner turrets, a great central tower
    for (let t = KX0 + 1.5; t < KX1 - 1; t += 2.6) {
      k.box(t - 0.65, KH + 1.2, KZ0, t + 0.65, KH + 2.8, KZ0 + 0.8, M.darkStone, { collide: false });
      k.box(t - 0.65, KH + 1.2, KZ1 - 0.8, t + 0.65, KH + 2.8, KZ1, M.darkStone, { collide: false });
    }
    for (let t = KZ0 + 1.5; t < KZ1 - 1; t += 2.6) {
      k.box(KX0, KH + 1.2, t - 0.65, KX0 + 0.8, KH + 2.8, t + 0.65, M.darkStone, { collide: false });
      k.box(KX1 - 0.8, KH + 1.2, t - 0.65, KX1, KH + 2.8, t + 0.65, M.darkStone, { collide: false });
    }
    for (const [x, z] of [[KX0, KZ0], [KX1, KZ0], [KX0, KZ1], [KX1, KZ1]]) {
      k.cyl(x, z, 4, KH - 6, KH + 8, M.darkStone, { seg: 18, tile: 2 });
      k.cone(x, z, 5, KH + 8, 9, M.roof, 18);
    }
    const TX = (KX0 + KX1) / 2, TZ = (KZ0 + KZ1) / 2;
    k.box(TX - 9, KH + 1.2, TZ - 9, TX + 9, KH + 16, TZ + 9, M.darkStone, { collide: false, blocker: true });
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) {
      const t = -8 + i * 2.66;
      k.box(TX + t - 0.6, KH + 16, TZ + s * 8.6 - 0.4, TX + t + 0.6, KH + 17.6, TZ + s * 8.6 + 0.4, M.darkStone, { collide: false });
      k.box(TX + s * 8.6 - 0.4, KH + 16, TZ + t - 0.6, TX + s * 8.6 + 0.4, KH + 17.6, TZ + t + 0.6, M.darkStone, { collide: false });
    }
    k.cone(TX, TZ, 7, KH + 17.6, 14, M.roof, 4);
    this.flagPole(k, TX, TZ, KH + 38, KH + 25);
    this.banner(cx + KX1 + 0.05, F + 20, cz + DZ, 7, 11, Math.PI / 2, ratFlagTexture());
    this.torch(k, KX1, 5, DZ0 - 2, 1, 0);
    this.torch(k, KX1, 5, DZ1 + 2, 1, 0);

    // Inside: the great hall
    k.box(KX0 + KT, -0.2, KZ0 + KT, KX1 - KT, 0.02, KZ1 - KT, M.floor, { collide: false, tile: 3 });
    k.box(-40, 0.02, DZ - 2.5, KX1 - KT, 0.05, DZ + 2.5, M.red, { collide: false });
    for (const x of [-9, -19, -29, -38]) for (const z of [-40, DZ - 7, DZ + 7, 0]) {
      if (x === -38 && (z === DZ - 7 || z === DZ + 7)) continue;
      k.cyl(x, z, 1.2, 0, KH, M.stone, { seg: 16, tile: 2 });
      k.box(x - 1.5, 0, z - 1.5, x + 1.5, 0.7, z + 1.5, M.darkStone, { collide: false });
    }
    // Two long feast tables with benches and cheese
    for (const tz of [-35, -5]) {
      k.box(-33, 0, tz - 1.2, -11, 0.9, tz + 1.2, M.wood, { surface: 'wood' });
      k.box(-33, 0, tz - 2.3, -11, 0.45, tz - 1.6, M.darkWood, { surface: 'wood' });
      k.box(-33, 0, tz + 1.6, -11, 0.45, tz + 2.3, M.darkWood, { surface: 'wood' });
      for (let x = -32; x <= -12; x += 1.9) {
        const g = new THREE.CylinderGeometry(0.3, 0.3, 0.25, 3).rotateY(x);
        g.translate(x, 1.03, tz + Math.sin(x) * 0.5);
        k.add(g, M.cheese);
      }
    }
    // A throne-like chair at the head of each table, barrels and crates around the hall
    for (const [x, z] of [[-6, -46], [-7.4, -46.2], [-6.6, 5.8], [-37, 7.5], [-38.2, 7]] as const) this.barrel(k, x, z);
    for (const [x, z, sz] of [[-12, 6.5, 1.5], [-14, -46, 1.5], [-26, -46.5, 1.2]] as const) this.crate(k, x, z, sz);
    // Upper floor (west side) on posts, with a railing
    k.box(KX0 + KT, MZ - 0.6, KZ0 + KT, -40, MZ, KZ1 - KT, M.wood, { surface: 'wood', tile: 3, blocker: true });
    for (const z of [-34, -20, -6, 4]) k.cyl(-40.6, z, 0.5, 0, MZ - 0.6, M.darkWood, { surface: 'wood', seg: 10 });
    k.box(-40.3, MZ, -42.8, -40, MZ + 1, KZ1 - KT, M.darkWood, { surface: 'wood' });
    // The stairs up, along the north wall
    {
      const N = 67, xs = -2, xe = -40, z0 = KZ0 + KT, z1 = -43;
      const tread = (xs - xe) / N, rise = MZ / N;
      for (let i = 0; i < N; i++) k.box(xs - (i + 1) * tread, 0, z0, xs - i * tread, (i + 1) * rise, z1, M.stone, { tile: 2 });
      k.box(xe + 0.5, 0, z1, xs, 0.9, z1 + 0.3, M.darkStone, { collide: false });
    }
    // The throne-room door, sealed, with braziers either side
    {
      const x = KX0 + KT;
      const door = new THREE.Group();
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(KT - 0.3, 9, DZ1 - DZ0), M.darkWood);
      leaf.castShadow = leaf.receiveShadow = true;
      door.add(leaf);
      for (const y of [-3, 0, 3]) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(KT - 0.1, 0.35, DZ1 - DZ0), M.iron);
        band.position.y = y;
        door.add(band);
      }
      const lock = new THREE.Mesh(new THREE.BoxGeometry(KT, 1, 0.8), M.gold);
      lock.position.set(0, -0.5, 1.6);
      door.add(lock);
      door.position.set(cx + KX0 + KT / 2, F + MZ + 4.5, cz + DZ);
      this.root.add(door);
      this.door = door;
      this.doorY = door.position.y;
      this.doorCol = box(cx + KX0 + 0.15, F + MZ, cz + DZ0, cx + KX0 + KT - 0.15, F + MZ + 9, cz + DZ1);
      this.doorCol.surface = 'wood';
      k.colliders.push(this.doorCol);
      k.box(x, MZ + 9, DZ0 - 1, x + 0.9, MZ + 10, DZ1 + 1, M.stone, { collide: false });
      const em = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ map: emblemTexture(), transparent: true, depthWrite: false, color: new THREE.Color(1.6, 1.2, 1.2) }));
      em.position.set(cx + x + 0.65, F + MZ + 5, cz + DZ);
      em.rotation.y = Math.PI / 2;
      this.root.add(em);
      for (const z of [DZ0 - 2, DZ1 + 2]) {
        k.cyl(x + 1.5, z, 0.3, MZ, MZ + 1.8, M.iron, { seg: 8 });
        k.cyl(x + 1.5, z, 0.65, MZ + 1.8, MZ + 2.2, M.iron, { collide: false, seg: 10, rTop: 0.8 });
        this.addFlame(new THREE.Vector3(cx + x + 1.5, F + MZ + 2.8, cz + z), 1.7, new THREE.Color(2.6, 0.6, 0.25));
      }
      this.addLight(0xff5530, 2.6, 18, new THREE.Vector3(cx + x + 3, F + MZ + 4, cz + DZ));
      this.throneDoor.set(cx + x + 2, F + MZ, cz + DZ);
    }
    // Behind the door: a landing outside the keep and a long stairway down along
    // its west side, sealed off from the alley, to an archway into the dungeons
    {
      const X0 = -S + T, X1 = KX0, N = 67, tread = 0.4, rise = MZ / N, zs = DZ1 + 1;
      k.box(X0, -4, -27, X1, WH, -25.5, M.stone, blk);
      k.box(X0, -1, -25.5, X1, MZ, zs, M.stone, { tile: 2 });
      for (let i = 0; i < N - 1; i++) k.box(X0, -1, zs + i * tread, X1, MZ - (i + 1) * rise, zs + (i + 1) * tread, M.stone, { tile: 2 });
      const zb = zs + N * tread + 2.5; // the archway wall
      k.box(X0, -4, zb, X1, WH, zb + 1.5, M.stone, blk);
      // The keep ends at KZ1: carry its west wall on to the archway wall, so the stairwell's only
      // way in is through the locked door (this gap used to let you walk in from the courtyard)
      k.box(KX0, -1, KZ1 - 0.5, KX0 + KT, WH, zb + 1.5, M.stone, blk);
      k.box(-64.6, 0, zb - 0.25, -64, 4.4, zb, M.darkStone, { collide: false });
      k.box(-61, 0, zb - 0.25, -60.4, 4.4, zb, M.darkStone, { collide: false });
      k.box(-64.6, 4, zb - 0.25, -60.4, 4.6, zb, M.darkStone, { collide: false });
      const hole = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 4), new THREE.MeshBasicMaterial({ color: 0x030202 }));
      hole.position.set(cx - 62.5, F + 2, cz + zb - 0.02);
      hole.rotation.y = Math.PI;
      this.root.add(hole);
      // A few steps visible going down into the dark
      for (let i = 0; i < 4; i++) k.box(-64, 0, zb - 0.3 - i * 0.05, -61, 0.04, zb - 0.28 - i * 0.05, M.iron, { collide: false });
      this.torch(k, X1, 5, -18, -1, 0);
      this.torch(k, X1, 3, 2, -1, 0);
      this.torch(k, X1, 2.5, zb - 3, -1, 0);
      this.stairsDown.set(cx - 62.5, F, cz + zb - 1.2);
    }
    // The key: on a little table in the north alley, behind the keep
    k.box(-42.6, 0, -62, -41.4, 0.7, -61, M.darkWood, { surface: 'wood' });
    this.keySpot.set(cx - 42, F + 0.75, cz - 61.5);
    // Upper-floor treasure + weapon racks
    this.chestSpot.set(cx - 50, F + MZ, cz + 3);
    this.barrel(k, -55, 6);
    for (let z = -40; z <= -34; z += 1.5) k.box(-57.4, MZ, z - 0.06, -57, MZ + 2, z + 0.06, M.iron, { collide: false });
    // Hall torches + warm light
    for (const [x, z, nx, nz] of [[KX1 - KT, -38, -1, 0], [KX1 - KT, 2, -1, 0], [-10, KZ1 - KT, 0, -1], [-22, KZ1 - KT, 0, -1], [-34, KZ1 - KT, 0, -1],
      [-50, KZ1 - KT, 0, -1], [-14, KZ0 + KT, 0, 1], [-30, KZ0 + KT, 0, 1], [KX0 + KT, -36, 1, 0], [KX0 + KT, -4, 1, 0]] as const) {
      this.torch(k, x, 5, z, nx, nz);
    }
    for (const [x, y, z] of [[-8, 6, DZ], [-22, 6, DZ], [-34, 6, DZ], [-50, MZ + 5, -6]]) this.addLight(0xffa050, 3, 22, new THREE.Vector3(cx + x, F + y, cz + z));

    // --- Courtyard: barracks, a statue of the rat king, cover to sneak between ---
    // Barracks along the north wall (solid, with doors and a sloping roof)
    k.box(10, 0, -S + T, 50, 7, -S + T + 10, M.stone, { blocker: true });
    k.box(9, 7, -S + T - 0.5, 51, 7.6, -S + T + 11, M.roof, { collide: false });
    for (const x of [18, 30, 42]) k.box(x - 1.2, 0, -S + T + 10, x + 1.2, 3.4, -S + T + 10.3, M.darkWood, { collide: false });
    // Statue: a giant stone rat on a plinth
    {
      const sx = 28, sz = 12;
      k.box(sx - 4, 0, sz - 4, sx + 4, 2.5, sz + 4, M.darkStone, { tile: 2 });
      const body = new THREE.SphereGeometry(2.4, 16, 12).scale(1, 0.9, 1.5);
      body.translate(sx, 5.2, sz);
      k.add(body, M.stone);
      const head = new THREE.SphereGeometry(1.4, 14, 10).scale(1, 0.9, 1.3);
      head.translate(sx + 0, 7.6, sz + 3);
      k.add(head, M.stone);
      const snout = new THREE.ConeGeometry(0.8, 2, 10).rotateX(Math.PI / 2);
      snout.translate(sx, 7.3, sz + 4.8);
      k.add(snout, M.stone);
      for (const s of [-1, 1]) {
        const ear = new THREE.SphereGeometry(0.8, 10, 8).scale(1, 1, 0.3);
        ear.translate(sx + s * 1, 8.9, sz + 2.4);
        k.add(ear, M.stone);
      }
      const crown = new THREE.CylinderGeometry(0.9, 0.7, 0.8, 8, 1, true);
      crown.translate(sx, 9.2, sz + 2.8);
      k.add(crown, M.gold);
      const tail = new THREE.TorusGeometry(2.2, 0.3, 8, 20, Math.PI * 1.2).rotateY(Math.PI / 2);
      tail.translate(sx, 3.6, sz - 4.2);
      k.add(tail, M.stone);
      k.colliders.push({ kind: 'cyl', x: cx + sx, z: cz + sz, r: 2.6, minY: F + 2.5, maxY: F + 9.5, surface: 'stone' });
    }
    // Well
    k.cyl(40, 40, 2, 0, 1.2, M.stone, { seg: 18, tile: 1 });
    for (const s of [-1, 1]) k.cyl(40 + s * 1.7, 40, 0.15, 1.2, 3.4, M.darkWood, { collide: false, seg: 6 });
    k.cone(40, 40, 2.7, 3.3, 1.5, M.roof, 4);
    // Crates, hay and barrels: cover all the way from the gate (and the crack) to the keep
    const crates: [number, number, number, number?][] = [
      [60, -24, 1.6], [54, 17, 1.6], [54.2, 18.3, 1.1, 1.6], [48, -8, 1.5], [44, 22, 1.4], [38, -26, 1.6], [37.8, -27.4, 1.2],
      [24, -8, 1.5], [22, -34, 1.6], [12, -10, 1.4], [12, 34, 1.5], [6, 52, 1.6], [26, 52, 1.4], [52, 54, 1.6], [52, -54, 1.5],
      [-12, 30, 1.5], [-30, 32, 1.6], [-31.5, 33.4, 1.2], [-50, 22, 1.5], [-56, 48, 1.6], [-40, 58, 1.4], [-20, 50, 1.5], [0, 22, 1.4],
      [-61.6, -30, 1.6], [-10, -58, 1.5], [-36, -60, 1.6], [-54, -58, 1.4],
    ];
    for (const [x, z, sz, y] of crates) this.crate(k, x, z, sz, y ?? 0);
    for (const [x, z, a] of [[34, 6, 'x'], [42, -38, 'z'], [16, 20, 'z'], [-8, 44, 'x'], [-44, 36, 'z'], [30, -52, 'x'], [-24, 40, 'x'], [8, -26, 'z']] as const) this.hay(k, x, z, a);
    for (const [x, z] of [[18, -20], [19.2, -20.6], [18.6, -19.2], [-38, 18], [-39.1, 18.7], [60, -40], [60.2, 42], [4, 36]]) this.barrel(k, x, z);
    // Wall torches around the yards
    for (const [x, z, nx, nz] of [[S - T, -30, -1, 0], [S - T, 30, -1, 0], [S - T, -56, -1, 0], [S - T, 56, -1, 0], [20, S - T, 0, -1], [-20, S - T, 0, -1],
      [-55, S - T, 0, -1], [-S + T, 30, 1, 0], [-S + T, -30, 1, 0], [-30, -S + T, 0, 1], [56, -S + T, 0, 1]] as const) {
      this.torch(k, x, 5.5, z, nx, nz);
    }

    const blocker = k.build(this.root);
    if (blocker) this.blockers.push(blocker);

    // --- Guards ---
    const P = (x: number, z: number, y = 0) => new THREE.Vector3(cx + x, F + y, cz + z);
    const E = Math.PI / 2;
    this.islandGuards.push(
      {
        key: 'guard:gate', center: P(60, 0), roster: ['slinger', 'scout', 'scout'], leash: 26,
        routes: [{ pts: [P(63, -10)], face: E - 0.5 }, { pts: [P(63, 10)], face: E + 0.5 }, { pts: [P(57, -20), P(57, 20)] }],
      },
      {
        key: 'guard:yard', center: P(32, 0), roster: ['scout', 'scout', 'slinger', 'brute', 'scout', 'slinger'], leash: 32,
        routes: [
          { pts: [P(50, -48), P(50, 48), P(15, 48), P(15, -48)] },
          { pts: [P(36, 62), P(36, -54)] },
          { pts: [P(8, DZ)], face: E },
          { pts: [P(46, 2), P(20, 2)] },
          { pts: [P(44, -42), P(10, -42)] },
          { pts: [P(40, 30), P(16, 30)] },
        ],
      },
      {
        key: 'guard:south', center: P(-30, 40), roster: ['scout', 'slinger', 'scout'], leash: 28,
        routes: [{ pts: [P(-62, 26), P(-4, 26)] }, { pts: [P(-26, 62), P(-26, 18)] }, { pts: [P(-50, 46), P(-10, 46)] }],
      },
      {
        key: 'guard:north', center: P(-10, -59), roster: ['scout', 'slinger'], leash: 26,
        routes: [{ pts: [P(-64, -54), P(44, -54)] }, { pts: [P(-58, -64.5), P(-20, -64.5)] }],
      },
      {
        key: 'guard:hall', center: P(-22, DZ), roster: ['scout', 'scout', 'brute', 'slinger', 'scout'], leash: 26,
        routes: [
          { pts: [P(-5, 4), P(-36, 4)] },
          { pts: [P(-14, -30.5), P(-30, -30.5)] },
          { pts: [P(-20, DZ)], face: E },
          { pts: [P(-36, -10), P(-36, -30)] },
          { pts: [P(-6, -12), P(-6, -30)] },
        ],
      },
      {
        key: 'guard:upper', center: P(-48, DZ, MZ), roster: ['slinger', 'scout', 'scout'], leash: 20,
        routes: [{ pts: [P(-45, -42, MZ), P(-45, 6, MZ)] }, { pts: [P(-50, DZ, MZ)], face: E }, { pts: [P(-53, -2, MZ), P(-53, 6, MZ)] }],
      },
    );
    return k.colliders;
  }

  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // The dungeons: a 3×3 maze of halls, full of rats
  // -------------------------------------------------------------------------

  /** Which neighbouring halls connect ([col,row] pairs). A winding route, plus a side branch with treasure. */
  private static readonly DUN_LINKS: [number, number, number, number][] = [
    [0, 0, 1, 0], [1, 0, 2, 0], [1, 0, 1, 1], [1, 1, 0, 1], [1, 1, 2, 1], [2, 0, 2, 1], [0, 1, 0, 2], [0, 2, 1, 2], [1, 2, 2, 2],
  ];

  buildDungeon(): Collider[] {
    if (this.dungeonBuilt) return [];
    this.dungeonBuilt = true;
    const M = mats();
    const ox = DUNGEON.x, oz = DUNGEON.y, F = DUNGEON_FLOOR;
    const k = new Kit(ox, F, oz);
    const P = DUN_P, H = 7, lo = DUN_MIN + 1, hi = DUN_MAX - 1;
    const c = (i: number) => i * P;
    const linked = (a: number, b: number, cc: number, d: number) => RatIsland.DUN_LINKS.some(([p, q, r, t]) => (p === a && q === b && r === cc && t === d) || (p === cc && q === d && r === a && t === b));
    // Floor, ceiling, outer walls
    k.box(lo, -0.3, lo, hi, 0.03, hi, M.floor, { collide: false, tile: 3 });
    k.box(lo, H, lo, hi, H + 1, hi, M.darkStone, { blocker: true });
    k.box(lo, -1, lo, lo + 6, H, hi, M.darkStone, { blocker: true });
    const GZ = c(2); // the corridor to the throne room leaves the deepest hall here
    k.box(hi - 6, -1, lo, hi, H, GZ - 4, M.darkStone, { blocker: true });
    k.box(hi - 6, -1, GZ + 4, hi, H, hi, M.darkStone, { blocker: true });
    k.box(lo + 6, -1, lo, hi - 6, H, lo + 6, M.darkStone, { blocker: true });
    k.box(lo + 6, -1, hi - 6, hi - 6, H, hi, M.darkStone, { blocker: true });
    // Thick walls between halls, with 4-wide passages where halls connect
    const segs = (from: number, to: number, gaps: number[], make: (a: number, b: number) => void) => {
      let a = from;
      for (const g of gaps.sort((p, q) => p - q)) { if (g - 2 > a) make(a, g - 2); a = g + 2; }
      if (to > a) make(a, to);
    };
    for (let i = 0; i < 2; i++) {
      const x0 = c(i) + 10, x1 = c(i) + 16;
      const gaps = [0, 1, 2].filter((j) => linked(i, j, i + 1, j)).map((j) => c(j));
      segs(lo + 6, hi - 6, gaps, (a, b) => k.box(x0, -1, a, x1, H, b, M.stone, { blocker: true }));
      for (const g of gaps) for (const s of [-1, 1]) k.box(x0, 0, g + s * 2 - 0.3, x1, H, g + s * 2 + 0.3, M.darkStone, { collide: false });
    }
    for (let j = 0; j < 2; j++) {
      const z0 = c(j) + 10, z1 = c(j) + 16;
      for (let i = 0; i < 3; i++) {
        const gaps = linked(i, j, i, j + 1) ? [c(i)] : [];
        segs(c(i) - 10, c(i) + 10, gaps, (a, b) => k.box(a, -1, z0, b, H, z1, M.stone, { blocker: true }));
      }
    }
    // Each hall: pillars, cover, torches, chains
    const rng = mulberry32(404);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const x = c(i), z = c(j);
      for (const [px, pz] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) {
        k.cyl(x + px, z + pz, 1, 0, H, M.stone, { seg: 14, tile: 2 });
        k.box(x + px - 1.3, 0, z + pz - 1.3, x + px + 1.3, 0.5, z + pz + 1.3, M.darkStone, { collide: false });
      }
      if (i + j > 0) {
        this.crate(k, x - 3, z + 3, 1.4);
        this.crate(k, x + 3, z - 3, 1.4);
        this.barrel(k, x - 9.2, z + 3.5);
        this.barrel(k, x + 9.2, z - 3.5);
        if (rng() < 0.6) this.crate(k, x + 3.2, z - 3.1, 0.9, 1.4);
      }
      for (const [tx, tz, nx, nz] of [[x, z - 10, 0, 1], [x, z + 10, 0, -1], [x - 10, z, 1, 0], [x + 10, z, -1, 0]] as const) {
        // Skip torches where a passage opens
        const open = (nz === 1 && j > 0 && linked(i, j - 1, i, j)) || (nz === -1 && j < 2 && linked(i, j, i, j + 1))
          || (nx === 1 && i > 0 && linked(i - 1, j, i, j)) || (nx === -1 && i < 2 && linked(i, j, i + 1, j));
        if (!open) this.torch(k, tx + (nz ? 4 : 0), 3.6, tz + (nx ? 4 : 0), nx, nz);
      }
      // A big warm light in every hall (the halls used to be very dark)
      this.addDunLight(0xffb070, 7, 30, new THREE.Vector3(ox + x, F + 5.5, oz + z));
      // Hanging chains
      for (let n = 0; n < 3; n++) k.cyl(x + (rng() - 0.5) * 14, z + (rng() - 0.5) * 14, 0.05, H - 1.5 - rng() * 2, H, M.iron, { collide: false, seg: 5 });
    }
    // Arrival: stairs climbing up out of hall (0,0) on its west side
    for (let n = 0; n < 8; n++) k.box(-10, n * 0.3, -2, -10 + 3 - n * 0.35, (n + 1) * 0.3, 2, M.stone, { collide: false });
    const up = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ color: 0x030202 }));
    up.position.set(ox - 9.95, F + 2, oz);
    up.rotation.y = Math.PI / 2;
    this.root.add(up);
    this.stairsUp.set(ox - 8.4, F, oz);
    this.dungeonArrival.set(ox - 6, F, oz);
    // The deepest hall: a huge portcullis with the rats' sigil. Beyond it, the King Rat's throne room.
    {
      const gx = c(2) + 11, gz = c(2);
      const gate = new THREE.Group();
      for (let t = -3.6; t <= 3.6; t += 0.6) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.22, H, 0.16), M.iron);
        bar.position.set(0, 0, t);
        bar.castShadow = true;
        gate.add(bar);
      }
      for (const y of [-2.4, 0, 2.4]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 8), M.iron);
        rail.position.y = y;
        gate.add(rail);
      }
      for (let t = -3.6; t <= 3.6; t += 0.6) {
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.5, 6), M.iron);
        tip.rotation.x = Math.PI;
        tip.position.set(0, -H / 2 - 0.2, t);
        gate.add(tip);
      }
      const em = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.MeshBasicMaterial({ map: emblemTexture(), transparent: true, depthWrite: false, color: new THREE.Color(1.8, 1.2, 1.2), side: THREE.DoubleSide }));
      em.position.set(-0.25, 1.2, 0);
      em.rotation.y = -Math.PI / 2;
      gate.add(em);
      gate.position.set(ox + gx, F + H / 2, oz + gz);
      this.root.add(gate);
      this.gate = gate;
      this.gateY = gate.position.y;
      this.gateCol = box(ox + gx - 0.4, F - 1, oz + gz - 4, ox + gx + 0.4, F + H, oz + gz + 4);
      this.gateCol.surface = 'stone';
      k.colliders.push(this.gateCol);
      this.gateK = 0;
      this.gateOpen = false;
      for (const s2 of [-1, 1]) {
        k.cyl(gx - 3, gz + s2 * 5.5, 0.3, 0, 1.6, M.iron, { seg: 8 });
        this.addFlame(new THREE.Vector3(ox + gx - 3, F + 2.3, oz + gz + s2 * 5.5), 1.6, new THREE.Color(2.6, 0.6, 0.25));
      }
      this.bossGate.set(ox + gx - 2, F, oz + gz);
      this.gateOutside.set(ox + gx - 7, F, oz + gz);

      // Corridor through to the throne room
      const cx0 = hi, cx1 = THR.x0;
      k.box(cx0, -0.3, gz - 4, cx1, 0.03, gz + 4, M.floor, { collide: false, tile: 3 });
      k.box(cx0, -1, gz - 6, cx1, H, gz - 4, M.darkStone, { blocker: true });
      k.box(cx0, -1, gz + 4, cx1, H, gz + 6, M.darkStone, { blocker: true });
      k.box(cx0, H, gz - 6, cx1, H + 1, gz + 6, M.darkStone, { blocker: true });

      // The throne room: a giant hall
      const { x0, x1, z0, z1, h: RH } = THR, W = 4, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      k.box(x0, -0.3, z0, x1, 0.03, z1, M.floor, { collide: false, tile: 4 });
      k.box(x0 - W, RH, z0 - W, x1 + W, RH + 1, z1 + W, M.darkStone, { blocker: true });
      k.box(x0 - W, -1, z0 - W, x0, RH, gz - 4, M.darkStone, { blocker: true, tile: 3 });
      k.box(x0 - W, -1, gz + 4, x0, RH, z1 + W, M.darkStone, { blocker: true, tile: 3 });
      k.box(x0 - W, H, gz - 4, x0, RH, gz + 4, M.darkStone, { blocker: true });
      // East wall, with a FAKE section right behind the throne (looks solid, walk straight through)
      k.box(x1, -1, z0 - W, x1 + W, RH, gz - 2, M.darkStone, { blocker: true, tile: 3 });
      k.box(x1, -1, gz + 2, x1 + W, RH, z1 + W, M.darkStone, { blocker: true, tile: 3 });
      k.box(x1, 6, gz - 2, x1 + W, RH, gz + 2, M.darkStone, { blocker: true, tile: 3 });
      k.box(x1, -1, gz - 2, x1 + W, 6, gz + 2, M.darkStone, { collide: false, tile: 3 });
      // The only clue: a thin line of sickly yellow light leaking out under it
      const leak = new THREE.Mesh(new THREE.PlaneGeometry(4, 0.12), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.4, 0.55), transparent: true, opacity: 0.8 }));
      leak.position.set(ox + x1 - 0.02, F + 1.26, oz + gz);
      leak.rotation.y = -Math.PI / 2;
      this.root.add(leak);
      // Behind it: a dark passage that drops down into the Backrooms
      k.box(x1 + W, -0.3, gz - 2, BR.x0, 0.03, gz + 2, M.darkStone, { collide: false, tile: 2 });
      k.box(x1 + W, -1, gz - 3, BR.x0, 6, gz - 2, M.darkStone, { blocker: true });
      k.box(x1 + W, -1, gz + 2, BR.x0, 6, gz + 3, M.darkStone, { blocker: true });
      k.box(x1 + W, 6, gz - 3, BR.x0, 7, gz + 3, M.darkStone, { blocker: true });
      this.backroomsWake.set(ox + x1 - 16, F, oz + gz + 6);
      k.box(x0, -1, z0 - W, x1, RH, z0, M.darkStone, { blocker: true, tile: 3 });
      k.box(x0, -1, z1, x1, RH, z1 + W, M.darkStone, { blocker: true, tile: 3 });
      // Red carpet up to the throne
      k.box(x0, 0.03, gz - 3, x1 - 12, 0.07, gz + 3, M.red, { collide: false });
      // Two rows of huge pillars (cover from the cannon, and things for the hound to crash into)
      for (let x = x0 + 12; x <= x1 - 16; x += 14) for (const z of [z0 + 18, z1 - 18]) {
        if ((x === FAKE_PILLAR.x || x === PLANE_PILLAR.x) && z === FAKE_PILLAR.z) {
          this.buildFakePillar(k, M, ox, F, oz, x, z, RH, x === PLANE_PILLAR.x ? 'plane' : 'car');
          k.box(x - 2.8, 0, z - 2.8, x + 2.8, 0.8, z + 2.8, M.darkStone, { collide: false });
          k.box(x - 2.8, RH - 1, z - 2.8, x + 2.8, RH, z + 2.8, M.darkStone, { collide: false });
          continue;
        }
        k.cyl(x, z, 2.2, 0, RH, M.stone, { seg: 18, tile: 3 });
        k.box(x - 2.8, 0, z - 2.8, x + 2.8, 0.8, z + 2.8, M.darkStone, { collide: false });
        k.box(x - 2.8, RH - 1, z - 2.8, x + 2.8, RH, z + 2.8, M.darkStone, { collide: false });
      }
      // Braziers along the carpet
      for (let x = x0 + 8; x <= x1 - 16; x += 14) for (const s2 of [-1, 1]) {
        k.cyl(x, gz + s2 * 6, 0.35, 0, 1.6, M.iron, { seg: 8 });
        k.cyl(x, gz + s2 * 6, 0.8, 1.6, 2.1, M.iron, { collide: false, seg: 10, rTop: 1 });
        this.addFlame(new THREE.Vector3(ox + x, F + 3, oz + gz + s2 * 6), 2, new THREE.Color(2.6, 0.9, 0.3));
      }
      // The throne on its dais
      k.box(x1 - 12, 0, gz - 9, x1, 1.2, gz + 9, M.darkStone, { tile: 2 });
      k.box(x1 - 14, 0, gz - 7, x1 - 12, 0.6, gz + 7, M.darkStone);
      k.box(x1 - 6, 1.2, gz - 2.5, x1 - 3, 3, gz + 2.5, M.red);
      k.box(x1 - 3, 1.2, gz - 3, x1 - 1.5, 10, gz + 3, M.gold);
      k.box(x1 - 6.5, 1.2, gz - 3.2, x1 - 3, 4.2, gz - 2.4, M.gold);
      k.box(x1 - 6.5, 1.2, gz + 2.4, x1 - 3, 4.2, gz + 3.2, M.gold);
      for (const s2 of [-1, 0, 1]) k.cone(x1 - 2.2, gz + s2 * 2, 0.5, 10, 1.6, M.gold, 6);
      // Piles of stolen seeds and cheese around the dais
      for (const [x, z] of [[x1 - 9, gz - 12], [x1 - 9, gz + 12], [x1 - 4, gz - 13], [x1 - 4, gz + 13]] as const) this.barrel(k, x, z);
      for (const [x, z, sz] of [[x1 - 6, z0 + 6, 2], [x1 - 6, z1 - 6, 2], [x0 + 6, z0 + 6, 1.6], [x0 + 6, z1 - 6, 1.6]] as const) this.crate(k, x, z, sz);
      // Banners
      this.banner(ox + x1 - 0.05, F + 12, oz + gz, 8, 10, -Math.PI / 2, ratFlagTexture());
      for (const z of [gz - 22, gz + 22]) this.banner(ox + x1 - 0.05, F + 11, oz + z, 5, 9, -Math.PI / 2, ratFlagTexture());
      for (let x = x0 + 12; x <= x1 - 16; x += 28) {
        this.banner(ox + x, F + 11, oz + z0 + 0.05, 5, 8, 0, ratFlagTexture());
        this.banner(ox + x, F + 11, oz + z1 - 0.05, 5, 8, Math.PI, ratFlagTexture());
      }
      // Wall torches
      for (let x = x0 + 5; x < x1 - 2; x += 10) {
        this.torch(k, x, 5, z0, 0, 1);
        this.torch(k, x, 5, z1, 0, -1);
      }
      for (const z of [z0 + 10, z1 - 10]) this.torch(k, x1, 5, z, -1, 0);
      // Big warm lights: this room is bright
      for (const [x, z] of [[x0 + 14, mz], [mx, mz], [x1 - 14, mz], [mx, z0 + 14], [mx, z1 - 14]] as const) {
        this.addDunLight(0xffb070, 9, 48, new THREE.Vector3(ox + x, F + 12, oz + z));
      }
      this.throneTriggerX = ox + x0 + 10;
      this.kingSpawn.set(ox + x1 - 20, F, oz + gz);
      this.throneCenter.set(ox + mx, F, oz + mz);
    }
    // Treasure in the side hall
    this.dungeonChest.set(ox + c(2) + 7, F, oz + c(1) + 6);
    const blocker = k.build(this.root);
    if (blocker) this.blockers.push(blocker);
    this.colliders.push(...k.colliders);
    // The Backrooms (own colliders: kept out of the guards' line-of-sight checks)
    const backCols = this.buildBackrooms(ox, F, oz);

    // Rats: every hall but the arrival hall is full of them
    const W = (x: number, z: number) => new THREE.Vector3(ox + x, F, oz + z);
    const rosters: RaiderKind[][] = [['scout', 'scout', 'slinger', 'scout'], ['scout', 'brute', 'slinger', 'scout'], ['slinger', 'scout', 'scout', 'brute', 'scout']];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      if (i + j === 0) continue;
      const x = c(i), z = c(j);
      const roster = rosters[(i * 3 + j) % 3];
      this.dungeonGuards.push({
        key: `guard:dun${i}${j}`, center: W(x, z), roster, leash: 22,
        routes: [
          { pts: [W(x - 8, z - 8), W(x + 8, z - 8), W(x + 8, z + 8), W(x - 8, z + 8)] },
          { pts: [W(x, z - 8), W(x, z + 8)] },
          { pts: [W(x - 8, z), W(x + 8, z)] },
          { pts: [W(x + 4, z + 4)], face: rng() * 6.28 },
          { pts: [W(x - 4, z - 4)], face: rng() * 6.28 },
        ],
      });
    }
    return [...k.colliders, ...backCols];
  }

  /**
   * One throne-room pillar is hollow: a gap high up (rocket-jump to reach it) opens into
   * a little secret room with the Cheese Car on display.
   */
  private buildFakePillar(k: Kit, M: ReturnType<typeof mats>, ox: number, F: number, oz: number, x: number, z: number, RH: number, what: 'car' | 'plane'): void {
    const R = 2.2, Y0 = FAKE_PILLAR.floor, Y1 = Y0 + 3, GAP = 1.5;
    // Solid below the secret room (its top is the room's floor) and above it (its ceiling)
    k.cyl(x, z, R, 0, Y0, M.stone, { seg: 18, tile: 3 });
    k.colliders.push({ kind: 'cyl', x: ox + x, z: oz + z, r: R, minY: F + Y1, maxY: F + RH, surface: 'stone' });
    // The walls around the room: a ring of posts, leaving the gap open (it faces the carpet)
    for (let a = 0; a < Math.PI * 2; a += 0.22) {
      if (Math.abs(Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI))) < GAP / 2 + 0.12) continue;
      k.colliders.push({ kind: 'cyl', x: ox + x + Math.sin(a) * 1.95, z: oz + z + Math.cos(a) * 1.95, r: 0.42, minY: F + Y0, maxY: F + Y1, surface: 'stone' });
    }
    // Looks: the band with the gap, and the top, are two-sided so they look right from inside
    const stone2 = (M.stone as THREE.MeshStandardMaterial).clone();
    stone2.side = THREE.DoubleSide;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(R, R, Y1 - Y0, 24, 1, true, Math.PI + GAP / 2, Math.PI * 2 - GAP), stone2);
    band.position.set(ox + x, F + (Y0 + Y1) / 2, oz + z);
    band.castShadow = band.receiveShadow = true;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(R, R, RH - Y1, 24, 1, false), stone2);
    top.position.set(ox + x, F + (Y1 + RH) / 2, oz + z);
    top.castShadow = top.receiveShadow = true;
    this.root.add(band, top);
    // Inside: a cheesy little floor and a warm glow that leaks out of the gap (the only clue)
    const floor = new THREE.Mesh(new THREE.CircleGeometry(R - 0.05, 24), new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(ox + x, F + Y0 + 0.01, oz + z);
    this.root.add(floor);
    this.addDunLight(0xffc24a, 4, 7, new THREE.Vector3(ox + x, F + Y0 + 2, oz + z));
    if (what === 'plane') {
      this.ratPlaneSpot.set(ox + x, F + Y0, oz + z);
      const plane = makeRatPlane();
      plane.position.copy(this.ratPlaneSpot).add(new THREE.Vector3(0, 0.35, 0));
      plane.rotation.y = 0.6;
      plane.scale.setScalar(1.5);
      this.root.add(plane);
      this.ratPlane = plane;
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(0.6, 1.2, 1.6), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.scale.setScalar(2.4);
      glow.position.copy(this.ratPlaneSpot).add(new THREE.Vector3(0, 0.6, 0));
      this.root.add(glow);
      this.ratPlaneGlow = glow;
      return;
    }
    this.cheeseCarSpot.set(ox + x, F + Y0, oz + z);
    const car = makeCheeseCar(0.55);
    car.group.position.copy(this.cheeseCarSpot).add(new THREE.Vector3(0, 0.55, 0));
    car.group.scale.setScalar(1.2);
    this.root.add(car.group);
    this.cheeseCar = car.group;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(1.6, 1.2, 0.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(2.4);
    glow.position.copy(this.cheeseCarSpot).add(new THREE.Vector3(0, 0.6, 0));
    this.root.add(glow);
    this.cheeseGlow = glow;
  }

  /** Show / hide the Cheese Car in its secret room (gone once you've taken it). */
  setCheeseCar(present: boolean): void {
    if (this.cheeseCar) this.cheeseCar.visible = present;
    if (this.cheeseGlow) this.cheeseGlow.visible = present;
  }

  /** Show / hide the rat plane in its pillar hangar (gone once you've taken it). */
  setRatPlane(present: boolean): void {
    if (this.ratPlane) this.ratPlane.visible = present;
    if (this.ratPlaneGlow) this.ratPlaneGlow.visible = present;
  }

  get ratPlanePresent(): boolean {
    return !!this.ratPlane?.visible;
  }

  get cheeseCarPresent(): boolean {
    return !!this.cheeseCar?.visible;
  }

  /** The Backrooms: yellow wallpaper, damp carpet, buzzing lights, and a maze of rooms. */
  private buildBackrooms(ox: number, F: number, oz: number): Collider[] {
    const k = new Kit(ox, F, oz);
    const M = backroomsMaterials();
    this.brPanel = M.panel;
    const map = this.backrooms;
    const { x0, z0, n, cell: C, h: H } = BR;
    const x1 = BR_X1, z1 = BR_Z1, T = BR_WALL_T, gz = z0 + (BR_ENTRY_ROW + 0.5) * C;
    k.box(x0, -0.3, z0, x1, 0.03, z1, M.carpet, { collide: false, tile: 3 });
    k.box(x0 - 1, H, z0 - 1, x1 + 1, H + 1, z1 + 1, M.ceiling, { blocker: true, tile: 1.5 });
    // Outer walls (the west one has the way in)
    k.box(x0 - 1, -1, z0 - 1, x0, H, gz - 2, M.wall, { blocker: true });
    k.box(x0 - 1, -1, gz + 2, x0, H, z1 + 1, M.wall, { blocker: true });
    k.box(x1, -1, z0 - 1, x1 + 1, H, z1 + 1, M.wall, { blocker: true });
    k.box(x0, -1, z0 - 1, x1, H, z0, M.wall, { blocker: true });
    k.box(x0, -1, z1, x1, H, z1 + 1, M.wall, { blocker: true });
    // Inner walls: solid runs merged, doorways as two stubs with a 3 m gap
    const wallX = (x: number, za: number, zb: number) => k.box(x - T, 0, za, x + T, H, zb, M.wall, { blocker: true });
    const wallZ = (z: number, xa: number, xb: number) => k.box(xa, 0, z - T, xb, H, z + T, M.wall, { blocker: true });
    for (let i = 0; i < n - 1; i++) {
      const x = x0 + (i + 1) * C;
      let run = -1;
      for (let j = 0; j <= n; j++) {
        const e = j < n ? map.ew[i][j] : 'open';
        if (e === 'wall') { if (run < 0) run = j; continue; }
        if (run >= 0) { wallX(x, z0 + run * C, z0 + j * C); run = -1; }
        if (e === 'door') { wallX(x, z0 + j * C, z0 + j * C + 2.5); wallX(x, z0 + j * C + 5.5, z0 + (j + 1) * C); }
      }
    }
    for (let j = 0; j < n - 1; j++) {
      const z = z0 + (j + 1) * C;
      let run = -1;
      for (let i = 0; i <= n; i++) {
        const e = i < n ? map.sw[i][j] : 'open';
        if (e === 'wall') { if (run < 0) run = i; continue; }
        if (run >= 0) { wallZ(z, x0 + run * C, x0 + i * C); run = -1; }
        if (e === 'door') { wallZ(z, x0 + i * C, x0 + i * C + 2.5); wallZ(z, x0 + i * C + 5.5, x0 + (i + 1) * C); }
      }
    }
    // A fluorescent panel in the middle of every room (a few missing, for that unsettling feel)
    const rng = mulberry32(31);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (rng() < 0.12) continue;
      const cx = x0 + (i + 0.5) * C, cz = z0 + (j + 0.5) * C;
      k.box(cx - 1.4, H - 0.06, cz - 0.5, cx + 1.4, H, cz + 0.5, M.panel, { collide: false });
    }
    this.backroomsEntry.set(ox + x0 + 3, F, oz + gz);
    const blocker = k.build(this.root);
    if (blocker) this.blockers.push(blocker);
    return k.colliders;
  }

  /** Can a guard at `a` see `b`? (Walls, crates and hay bales block their view.) */
  lineOfSight(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y), maxY = Math.max(a.y, b.y);
    const minZ = Math.min(a.z, b.z), maxZ = Math.max(a.z, b.z);
    for (const c of this.colliders) {
      if (c.kind === 'box') {
        if (c.maxX < minX || c.minX > maxX || c.maxZ < minZ || c.minZ > maxZ || c.maxY < minY || c.minY > maxY) continue;
      } else if (c.x + c.r < minX || c.x - c.r > maxX || c.z + c.r < minZ || c.z - c.r > maxZ || c.maxY < minY || c.minY > maxY) continue;
      const h = segmentHitsCollider(c, a, b);
      if (h && h.t > 0.02 && h.t < 0.98) return false;
    }
    return true;
  }

  update(dt: number, focus?: THREE.Vector3): void {
    this.t += dt;
    const t = this.t;
    const lit = !!focus && inIsland(focus.z) && Math.hypot(focus.x - CASTLE.x, focus.z - CASTLE.y) < 200;
    for (const l of this.lights) l.visible = lit;
    const dun = !!focus && inDungeon(focus.x, focus.z) && !inBackrooms(focus.x, focus.z);
    for (const l of this.dunLights) l.visible = dun;
    if (this.cheeseCar?.visible) this.cheeseCar.rotation.y = t * 0.6;
    if (this.gate) {
      const want = this.gateOpen ? 1 : 0;
      // Rises slowly; slams down fast
      this.gateK = want > this.gateK ? Math.min(1, this.gateK + dt / 2.5) : Math.max(0, this.gateK - dt / 0.35);
      this.gate.position.y = this.gateY + this.gateK * 6.6;
    }
    if (this.key) {
      this.key.rotation.y = t * 2;
      this.key.position.y = this.keySpot.y + 0.55 + Math.sin(t * 2.5) * 0.08;
    }
    if (this.door && this.doorT >= 0) {
      this.doorT += dt;
      const k = Math.min(1, this.doorT / 2.2);
      this.door.position.y = this.doorY + 9.2 * k * k * (3 - 2 * k) + (k < 1 ? Math.sin(this.doorT * 60) * 0.03 : 0);
      if (k >= 1) this.doorT = -1;
    }
    for (const f of this.flames) {
      const k = 1 + Math.sin(t * 13 + f.ph) * 0.08 + Math.sin(t * 7.3 + f.ph * 2) * 0.06;
      f.s.scale.set(f.base * k, f.base * k * 1.2, 1);
    }
    if (this.sock) this.sock.rotation.y = -0.6 + Math.sin(t * 0.3) * 0.5;
    if (this.sock) this.sock.rotation.z = -0.1 + Math.sin(t * 2.1) * 0.05;
    if (this.dish) this.dish.rotation.y = t * 0.9;
    if (this.beacon) this.beacon.color.setRGB(Math.sin(t * 4) > 0 ? 3 : 0.3, 0.2, 0.1);
    for (const [i, f] of this.flags.entries()) f.rotation.y = Math.sin(t * 1.6 + i) * 0.35 - 0.4;
  }
}
