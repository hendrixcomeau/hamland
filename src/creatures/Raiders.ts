import * as THREE from 'three';
import { audio } from '../audio/Audio';
import type { EnemyTarget } from '../combat/Combat';
import type { WeaponId } from '../combat/weapons';
import { moveBody, type Body } from '../game/Physics';
import type { Particles } from '../game/Particles';
import { brushedMetal, leather, repeated } from '../render/surfaceTextures';
import { barkTextures } from '../render/textures';
import { hashCell, mulberry32 } from '../util/noise';
import type { Explosions } from '../vfx/Explosions';
import type { EnemyEntry } from '../net/protocol';
import type { World } from '../world/World';
import { level3CampFree } from '../world/RatIsland';
import { shadowCampFree } from '../world/Shadowlands';
import { makeRat, setRatAlertGlow, setRatFurLod, type RatParts } from './models';

/**
 * Rat Raiders: hostile rat gangs living in camps around the garden.
 *
 *  - Scout:   fast and fragile; zig-zags in and nips.
 *  - Brute:   big and tanky; rears up, then CHARGES in a straight line. If it
 *             slams into something solid it's stunned — that's your window.
 *  - Slinger: keeps its distance and lobs pebbles with a lead on your movement.
 *
 * Shared behaviour: patrol the camp → spot you (the whole camp is alerted) →
 * engage → leash back to camp if you run far or hide at home. Hit reactions,
 * explosion launches, health bars, death + loot. Clearing a camp drops a loot
 * box and the gang's stolen seed hoard; camps repopulate after a while.
 */

export type RaiderKind = 'scout' | 'brute' | 'slinger';

const SPEC: Record<RaiderKind, { hp: number; speed: number; dmg: number; range: number; cd: number; detect: number; mass: number; scale: number; radius: number; look: { fur: number; belly: number; patch: number; glow: number } }> = {
  scout: { hp: 90, speed: 4.2, dmg: 8, range: 0.55, cd: 0.8, detect: 18, mass: 1, scale: 0.95, radius: 0.3, look: { fur: 0x7a7066, belly: 0xb8aea0, patch: 0x4a423a, glow: 0xffc23a } },
  brute: { hp: 380, speed: 2.6, dmg: 22, range: 0.85, cd: 1.4, detect: 15, mass: 2.6, scale: 1.55, radius: 0.5, look: { fur: 0x2e2620, belly: 0x5a4e44, patch: 0x18120e, glow: 0xff2a1a } },
  slinger: { hp: 105, speed: 3.2, dmg: 12, range: 0, cd: 1.3, detect: 22, mass: 1, scale: 1.05, radius: 0.32, look: { fur: 0x6a4a30, belly: 0xa88a6a, patch: 0x3a2818, glow: 0x5aff4a } },
};

type State = 'patrol' | 'alert' | 'chase' | 'attack' | 'windup' | 'charge' | 'stunned' | 'stagger' | 'return' | 'investigate' | 'dead';

/** A hamster the raiders can see and chase (the local player, or a remote one on the host). */
export interface RaiderTarget {
    id: string;
    center: THREE.Vector3; feet: THREE.Vector3; radius: number; vel: THREE.Vector3; active: boolean; safe: boolean;
    /** Carrying a light (lantern/headlamp on): easier for cave rats to spot. */
    lit?: boolean;
    /** How far away the noise you're making can be heard (sprinting, shooting), in metres. */
    noise?: number;
    /** Sneaking (Shift in rat territory): guards only see you close up. */
    sneak?: boolean;
    /** The local player (only they make chunks load; others are remote). */
    local?: boolean;
}

export interface RaiderHooks {
  /** Everyone the raiders might chase (solo: just you; host: every player). */
  players(): RaiderTarget[];
  /** Line of sight between two points (cave rats can't see through rock). */
  los?(a: THREE.Vector3, b: THREE.Vector3): boolean;
  damagePlayer(dmg: number, dir: THREE.Vector3, knock: number, targetId: string): void;
  /** `by` = the player who landed the killing blow. */
  onKilled(kind: RaiderKind, pos: THREE.Vector3, by: string, den: Den): void;
  onDenCleared(pos: THREE.Vector3, brute: boolean, den: Den): void;
  /** A message for one player's screen (`to` = their id; omitted = the local player). */
  toast(text: string, to?: string): void;
  /** Guest: send a hit on a puppet raider to the host. */
  sendHit?(netId: string, dmg: number, dir: THREE.Vector3, o: { splash: boolean; weapon: WeaponId; impulse: number }): void;
  /** Host: a slinger threw a pebble (so guests can see it). */
  onPebble?(from: THREE.Vector3, vel: THREE.Vector3): void;
}

/** Raider states in a fixed order (for the network). */
export const RAIDER_STATES = ['patrol', 'alert', 'chase', 'attack', 'windup', 'charge', 'stunned', 'stagger', 'return', 'investigate', 'dead'] as const;
export const RAIDER_KINDS: RaiderKind[] = ['scout', 'brute', 'slinger'];
/** Den flags sent with each raider so guests can dress puppets right. */
const DEN_CAVE = 1, DEN_GUARD = 2, DEN_PERCH = 4;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const turnToward = (cur: number, want: number, k: number) => cur + wrap(want - cur) * Math.min(1, k);
const flat = (a: THREE.Vector3, b: THREE.Vector3) => Math.hypot(a.x - b.x, a.z - b.z);

class HealthBar {
  readonly group = new THREE.Group();
  private readonly fill: THREE.Sprite;
  private readonly back: THREE.Sprite;
  show = 0;
  constructor(width: number) {
    const mk = (color: THREE.Color) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ color, depthTest: true, depthWrite: false, transparent: true }));
      s.center.set(0, 0.5);
      s.renderOrder = 10;
      return s;
    };
    this.back = mk(new THREE.Color(0.05, 0.05, 0.05));
    this.fill = mk(new THREE.Color(2.2, 0.35, 0.25));
    this.back.scale.set(width, 0.05, 1);
    this.back.position.x = -width / 2;
    this.fill.position.set(-width / 2 + 0.008, 0, 0.001);
    this.group.add(this.back, this.fill);
    this.group.visible = false;
    this.width = width;
  }
  private width: number;
  set(frac: number, dt: number): void {
    this.show = Math.max(0, this.show - dt);
    this.group.visible = this.show > 0 && frac > 0;
    this.fill.scale.set(Math.max(0.001, (this.width - 0.016) * frac), 0.034, 1);
    (this.back.material as THREE.SpriteMaterial).opacity = Math.min(1, this.show * 2) * 0.8;
    (this.fill.material as THREE.SpriteMaterial).opacity = Math.min(1, this.show * 2);
  }
}

let alertTex: THREE.Texture | null = null;
function alertSprite(): THREE.Sprite {
  if (!alertTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.font = '900 54px ui-rounded, system-ui';
    ctx.textAlign = 'center';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#3a1a00';
    ctx.strokeText('!', 32, 52);
    ctx.fillStyle = '#ffd23c';
    ctx.fillText('!', 32, 52);
    alertTex = new THREE.CanvasTexture(c);
    alertTex.colorSpace = THREE.SRGBColorSpace;
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: alertTex, transparent: true, depthWrite: false }));
  s.scale.setScalar(0.28);
  s.visible = false;
  return s;
}

let suspectTex: THREE.Texture | null = null;
function suspectSprite(): THREE.Sprite {
  if (!suspectTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.font = '900 54px ui-rounded, system-ui';
    ctx.textAlign = 'center';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#2a2000';
    ctx.strokeText('?', 32, 52);
    ctx.fillStyle = '#fff0a0';
    ctx.fillText('?', 32, 52);
    suspectTex = new THREE.CanvasTexture(c);
    suspectTex.colorSpace = THREE.SRGBColorSpace;
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: suspectTex, transparent: true, depthWrite: false, depthTest: false }));
  s.scale.setScalar(0.3);
  s.visible = false;
  s.renderOrder = 10;
  return s;
}

/** Soft light cone for a headlamp: bright at the lamp, fading out along its length. */
const beamMaterialBase = new THREE.ShaderMaterial({
  uniforms: { uColor: { value: new THREE.Color(1, 0.95, 0.8) }, uAlpha: { value: 1 } },
  vertexShader: `varying float vL; varying vec3 vN; varying vec3 vV;
    void main() { vL = clamp(uv.y, 0.0, 1.0); vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform vec3 uColor; uniform float uAlpha; varying float vL; varying vec3 vN; varying vec3 vV;
    void main() {
      float rim = abs(dot(normalize(vN + 1e-5), normalize(vV + 1e-5)));
      rim = rim * sqrt(rim);
      float a = clamp(vL * vL * rim * 0.22 * uAlpha, 0.0, 1.0);
      gl_FragColor = vec4(uColor * a, a);
    }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
});

export interface Headlamp { beam: THREE.Mesh; mat: THREE.ShaderMaterial; lens: THREE.MeshBasicMaterial; spot: THREE.Mesh; light: THREE.PointLight }

/** Miner's helmet with a lamp; the light cone points where the rat is looking. */
function addHeadlamp(parts: RatParts, scale: number): Headlamp {
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xe0b020, roughness: 0.45, metalness: 0.3 }));
  helmet.scale.set(1, 0.8, 1.15);
  helmet.position.set(0, 0.05, -0.02);
  parts.head.add(helmet);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.01, 18), helmet.material);
  brim.position.set(0, 0.05, -0.01);
  parts.head.add(brim);
  const lampBody = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.04, 12), new THREE.MeshStandardMaterial({ color: 0x404040, metalness: 0.7, roughness: 0.4 }));
  lampBody.rotation.x = Math.PI / 2;
  lampBody.position.set(0, 0.1, 0.08);
  parts.head.add(lampBody);
  const lens = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.6, 3.6) });
  const lensMesh = new THREE.Mesh(new THREE.CircleGeometry(0.026, 14), lens);
  lensMesh.position.set(0, 0.1, 0.101);
  parts.head.add(lensMesh);
  // Cone: apex at the lamp, opening forward and a little down
  const len = 5 / scale;
  // Narrow at the lamp (top, uv.y = 1), opening out to the far end (uv.y = 0)
  const geo = new THREE.CylinderGeometry(0.03 / scale, 1.25 / scale, len, 24, 1, true);
  geo.translate(0, -len / 2, 0);
  geo.rotateX(Math.PI / 2);
  const mat = beamMaterialBase.clone();
  mat.uniforms = { uColor: { value: new THREE.Color(1, 0.95, 0.8) }, uAlpha: { value: 1 } };
  const beam = new THREE.Mesh(geo, mat);
  beam.position.set(0, 0.1, 0.1);
  beam.rotation.x = 0.22;
  beam.renderOrder = 5;
  parts.head.add(beam);
  // Pool of light on the floor (world space, placed each frame)
  const spot = new THREE.Mesh(new THREE.CircleGeometry(0.9, 24), new THREE.MeshBasicMaterial({ map: spotTexture(), color: new THREE.Color(1.4, 1.3, 1.1), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 }));
  spot.rotation.x = -Math.PI / 2;
  const light = new THREE.PointLight(0xfff0d0, 1.4, 5, 2);
  return { beam, mat, lens, spot, light };
}

let spotTex: THREE.Texture | null = null;
function spotTexture(): THREE.Texture {
  if (spotTex) return spotTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.3)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  spotTex = new THREE.CanvasTexture(c);
  return spotTex;
}

/** How far guards can see you (in their cone): walking, and sneaking. */
export const GUARD_SIGHT = 10;
export const SNEAK_SIGHT = 5;
const CONE_HALF = 0.5;

export interface VisionCone { group: THREE.Group; outer: THREE.MeshBasicMaterial; core: THREE.MeshBasicMaterial; edge: THREE.LineBasicMaterial }

/**
 * Guard's vision cone, painted on the ground in front of it: the faint outer
 * part is how far it sees you walking, the brighter inner part how far it sees
 * you sneaking. Yellow when calm, orange as it grows suspicious, red once it's
 * found you.
 */
function makeVisionCone(): VisionCone {
  const group = new THREE.Group();
  const mk = (r: number, opacity: number) => {
    const mat = new THREE.MeshBasicMaterial({ color: 0xfff0a0, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, side: THREE.DoubleSide });
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 22, -Math.PI / 2 - CONE_HALF, CONE_HALF * 2).rotateX(-Math.PI / 2), mat);
    m.renderOrder = 4;
    group.add(m);
    return mat;
  };
  const outer = mk(GUARD_SIGHT, 0.12);
  const core = mk(SNEAK_SIGHT, 0.16);
  // Outline so the edge reads clearly on any ground
  const pts: THREE.Vector3[] = [new THREE.Vector3()];
  for (let i = 0; i <= 22; i++) {
    const a = -CONE_HALF + (i / 22) * CONE_HALF * 2;
    pts.push(new THREE.Vector3(Math.sin(a) * GUARD_SIGHT, 0, Math.cos(a) * GUARD_SIGHT));
  }
  pts.push(new THREE.Vector3());
  const edge = new THREE.LineBasicMaterial({ color: 0xfff0a0, transparent: true, opacity: 0.45, depthWrite: false });
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), edge);
  line.renderOrder = 4;
  group.add(line);
  group.position.y = 0.06;
  return { group, outer, core, edge };
}

// ---------------------------------------------------------------------------
// Gear (so the gang reads as a gang)
// ---------------------------------------------------------------------------

function addGear(kind: RaiderKind, parts: RatParts): void {
  const cloth = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, side: THREE.DoubleSide });
  if (kind === 'scout') {
    // Red bandana tied around the head, tails flapping behind
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.022, 8, 24), cloth(0xc0282a));
    band.rotation.set(Math.PI / 2 + 0.35, 0, 0);
    band.scale.set(1, 1.15, 0.7);
    band.position.set(0, 0.07, -0.01);
    parts.head.add(band);
    for (const s of [-1, 1]) {
      const tail = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.1), cloth(0xc0282a));
      tail.position.set(0.02 * s, 0.05, -0.1);
      tail.rotation.set(0.9, 0.3 * s, 0.2 * s);
      parts.head.add(tail);
    }
  } else if (kind === 'brute') {
    // Bottle-cap helmet with crimped edge + spiked collar
    const cap = new THREE.Group();
    const crimp = new THREE.CylinderGeometry(0.1, 0.1, 0.035, 42, 1, true);
    const pos = crimp.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
      const a = Math.atan2(z, x);
      const k = y < 0 ? 1 + 0.08 * Math.abs(Math.sin(a * 10.5)) : 0.96;
      pos.setXYZ(i, x * k, y, z * k);
    }
    crimp.computeVertexNormals();
    const red = new THREE.MeshStandardMaterial({ ...brushedMetal(0xc0282a), metalness: 0.7, roughness: 0.35, side: THREE.DoubleSide });
    cap.add(new THREE.Mesh(crimp, red));
    const top = new THREE.Mesh(new THREE.CircleGeometry(0.096, 36), red);
    top.rotation.x = -Math.PI / 2;
    top.position.y = 0.0175;
    cap.add(top);
    cap.position.set(0, 0.1, 0.0);
    cap.rotation.set(-0.25, 0, 0.12);
    parts.head.add(cap);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.018, 8, 28), new THREE.MeshStandardMaterial({ ...repeated(leather(0x2a1a10), 3, 1), roughness: 0.6 }));
    collar.rotation.x = Math.PI / 2 - 0.3;
    collar.position.set(0, 0.17, 0.24);
    parts.body.add(collar);
    const steel = new THREE.MeshStandardMaterial({ ...brushedMetal(0xc8ccd2), metalness: 1 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.04, 6), steel);
      spike.position.set(Math.cos(a) * 0.145, 0.17 + Math.sin(a) * 0.04, 0.24 + Math.sin(a) * 0.13);
      spike.lookAt(spike.position.clone().add(new THREE.Vector3(Math.cos(a), Math.sin(a) * 0.3, Math.sin(a))));
      spike.rotateX(Math.PI / 2);
      parts.body.add(spike);
    }
    // Battle scar
    const scar = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.05, 0.004), new THREE.MeshStandardMaterial({ color: 0xd8a8a0 }));
    scar.position.set(0.05, 0.06, 0.13);
    scar.rotation.z = 0.5;
    parts.head.add(scar);
  } else {
    // Green face mask + sling strap with a pebble pouch
    const mask = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.018, 8, 24, Math.PI * 1.2), cloth(0x3f7a2a));
    mask.rotation.set(0.2, 0, Math.PI * 1.1);
    mask.position.set(0, 0.02, 0.12);
    parts.head.add(mask);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.012, 6, 30), new THREE.MeshStandardMaterial({ ...repeated(leather(0x5a3820), 3, 1), roughness: 0.7 }));
    strap.rotation.set(0, Math.PI / 2, 0.6);
    strap.position.set(0, 0.16, 0.02);
    parts.body.add(strap);
    const pouch = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshStandardMaterial({ ...repeated(leather(0x6a4428), 1, 1), roughness: 0.75 }));
    pouch.scale.set(0.8, 1, 0.7);
    pouch.position.set(0.14, 0.1, -0.05);
    parts.body.add(pouch);
  }
  parts.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
}

// ---------------------------------------------------------------------------
// Raider
// ---------------------------------------------------------------------------

export class Raider implements EnemyTarget {
  readonly key = this;
  readonly root = new THREE.Group();
  readonly parts: RatParts;
  readonly pos = new THREE.Vector3();
  readonly body: Body;
  readonly spec: (typeof SPEC)[RaiderKind];
  readonly bar: HealthBar;
  readonly alertMark = alertSprite();
  yaw = Math.random() * 6.28;
  hp: number;
  state: State = 'patrol';
  /** Treetop camp raiders: the spot on the deck they hold (null = free to roam). */
  perchSpot: THREE.Vector3 | null = null;
  /** 0..1: how lit-up it is (rats glow once they've seen you). */
  private alertGlow = 0;
  stateT = 0;
  t = Math.random() * 10;
  cd = 0;
  chargeCd = 2;
  soggy = 0;
  private flinch = 0;
  private spin = 0;
  private patrolTarget = new THREE.Vector3();
  private stuck = 0;
  private strafe = Math.random() < 0.5 ? -1 : 1;
  private sitUp = 0;
  private lunge = 0;
  private stepAcc = 0;
  /** Cave rats: miner's headlamp + how suspicious they are (0..1; at 1 they've found you). */
  readonly lamp: Headlamp | null = null;
  /** Castle/airfield guards: vision cone on the ground. */
  readonly cone: VisionCone | null = null;
  /** Its own beat (guards each walk their own; cave gangs share the den's). */
  route: THREE.Vector3[] = [];
  /** Sentry: the way it faces while standing its post. */
  face: number | null = null;
  readonly suspectMark = suspectSprite();
  suspicion = 0;
  private scan = 0;
  private wp = 0;
  private pause = 0;
  private lookAt: THREE.Vector3 | null = null;
  private lureAt: THREE.Vector3 | null = null;
  readonly lureSeen = new Set<number>();
  private didHit = false;
  readonly centerV = new THREE.Vector3();
  removed = false;
  /** Network id (host-assigned): "<den key>#<n>". */
  netId = '';
  /** Who it's after right now (a player id). */
  targetId = '';
  /** Who hit it last (gets the kill). */
  lastHitBy = '';
  /** Guest side: a copy of the host's raider; no AI, just follows the host's snapshots. */
  puppet = false;
  readonly netPos = new THREE.Vector3();
  netYaw = 0;
  netHead = 0;
  netSeen = 0;

  /** Health at full (base × the manager's threat level when it spawned). */
  readonly maxHp: number;

  constructor(readonly kind: RaiderKind, readonly den: Den, at: THREE.Vector3, hpMul = 1) {
    this.spec = SPEC[kind];
    this.maxHp = Math.round(this.spec.hp * hpMul);
    this.hp = this.maxHp;
    this.parts = makeRat(this.spec.look);
    addGear(kind, this.parts);
    this.parts.root.scale.multiplyScalar(this.spec.scale);
    this.root.add(this.parts.root);
    this.pos.copy(at);
    this.body = { pos: this.pos, vel: new THREE.Vector3(), radius: this.spec.radius * 0.8, height: 0.4 * this.spec.scale, grounded: true };
    this.bar = new HealthBar(kind === 'brute' ? 0.7 : 0.45);
    this.root.add(this.bar.group, this.alertMark, this.suspectMark);
    this.bar.group.position.y = 0.62 * this.spec.scale + 0.1;
    this.alertMark.position.y = 0.62 * this.spec.scale + 0.3;
    this.suspectMark.position.y = 0.62 * this.spec.scale + 0.3;
    this.patrolTarget.copy(at);
    if (den.cave) {
      this.lamp = addHeadlamp(this.parts, this.spec.scale);
      this.wp = Math.floor(Math.random() * Math.max(1, den.patrol.length));
      this.route = den.patrol;
    }
    if (den.guard) {
      this.cone = makeVisionCone();
      this.root.add(this.cone.group);
    }
  }

  get alive(): boolean { return this.state !== 'dead'; }
  get radius(): number { return this.spec.radius; }
  get center(): THREE.Vector3 { return this.centerV.copy(this.pos).add(new THREE.Vector3(0, 0.2 * this.spec.scale, 0)); }

  private set(s: State): void {
    this.state = s;
    this.stateT = 0;
  }

  alert(): void {
    this.suspicion = 1;
    this.suspectMark.visible = false;
    if (this.state === 'patrol' || this.state === 'return' || this.state === 'investigate') {
      this.set('alert');
      this.alertMark.visible = true;
      audio.play('rat', { at: this.pos, pitch: this.kind === 'brute' ? 0.6 : this.kind === 'scout' ? 1.2 : 1 });
    }
  }

  /** Set by the manager so a puppet can forward hits. */
  mgr: RaiderManager | null = null;

  hit(damage: number, dir: THREE.Vector3, o: { splash: boolean; remote: boolean; weapon: WeaponId; impulse: number }, by = ''): boolean {
    if (this.state === 'dead') return false;
    if (this.puppet) {
      // The host decides; show the hit right away so it feels responsive
      this.bar.show = 4;
      this.flinch = 0.2;
      if (o.weapon === 'squirt') this.soggy = 3;
      audio.play('squeak', { at: this.pos, pitch: this.kind === 'brute' ? 0.5 : 0.8 });
      this.mgr?.hooks.sendHit?.(this.netId, damage, dir, o);
      return false;
    }
    if (by) this.lastHitBy = by;
    // Stunned brutes take bonus damage — reward the dodge
    const mult = this.state === 'stunned' ? 1.5 : 1;
    this.hp -= damage * mult;
    this.bar.show = 4;
    this.flinch = 0.2;
    if (o.weapon === 'squirt') this.soggy = 3;
    const m = this.spec.mass;
    const v = this.body.vel;
    if (o.splash) {
      // Blasted into the air
      v.addScaledVector(dir, (o.impulse * 0.9) / m);
      v.y = Math.max(v.y, (o.impulse * 0.75) / m);
      this.body.grounded = false;
      this.spin = (Math.random() - 0.5) * 20;
      if (this.state !== 'stunned') this.set('stagger');
    } else {
      v.addScaledVector(dir, Math.min(3, o.impulse * 0.5) / m);
      if (damage > this.maxHp * 0.3 && this.state !== 'charge') this.set('stagger');
    }
    this.den.alertAll();
    if (this.hp <= 0) {
      this.set('dead');
      this.bar.show = 0;
      this.alertMark.visible = false;
      audio.play('rat', { at: this.pos, pitch: 0.55, vol: 1.2 });
      return true;
    }
    audio.play('squeak', { at: this.pos, pitch: this.kind === 'brute' ? 0.5 : 0.8 });
    return false;
  }

  /** Guest: follow the host's snapshot (smoothly), and animate. */
  private puppetStep(dt: number, w: World): void {
    this.t += dt;
    this.stateT += dt;
    this.flinch = Math.max(0, this.flinch - dt);
    this.soggy = Math.max(0, this.soggy - dt);
    const k = 1 - Math.exp(-10 * dt);
    const before = this.pos.clone();
    if (this.pos.distanceTo(this.netPos) > 6) this.pos.copy(this.netPos);
    else this.pos.lerp(this.netPos, k);
    this.yaw = turnToward(this.yaw, this.netYaw, k * 1.2);
    this.body.vel.copy(this.pos).sub(before).divideScalar(Math.max(dt, 1e-3));
    this.body.grounded = Math.abs(this.pos.y - w.groundAt(this.pos.x, this.pos.z)) < 0.3 || this.body.vel.y > -0.5;
    this.scan = this.netHead;
    this.suspectMark.visible = this.suspicion > 0.05 && this.suspicion < 1 && this.state !== 'dead' && (this.state === 'patrol' || this.state === 'investigate' || this.state === 'return');
    if (this.suspectMark.visible) {
      this.suspectMark.scale.setScalar(0.22 + this.suspicion * 0.2);
      (this.suspectMark.material as THREE.SpriteMaterial).color.setRGB(1, 1 - this.suspicion * 0.6, 1 - this.suspicion);
    }
    if (this.alertMark.visible && this.state !== 'alert') this.alertMark.visible = false;
    this.animate(dt);
  }

  /** Guest: apply one host snapshot entry. */
  applyNet(e: EnemyEntry, now: number): void {
    this.netPos.set(e[2], e[3], e[4]);
    this.netYaw = e[5];
    const st = RAIDER_STATES[e[6]] ?? 'patrol';
    if (st !== this.state) {
      if (st === 'alert') { this.alertMark.visible = true; audio.play('rat', { at: this.pos, pitch: this.kind === 'brute' ? 0.6 : 1 }); }
      if (st === 'dead') { this.bar.show = 0; this.alertMark.visible = false; audio.play('rat', { at: this.pos, pitch: 0.55, vol: 1.2 }); }
      this.state = st;
      this.stateT = 0;
    }
    const hp = Math.max(0, e[7]) * this.maxHp;
    if (hp < this.hp - 0.5) this.bar.show = 4;
    this.hp = hp;
    this.suspicion = e[8];
    this.netHead = e[9];
    this.netSeen = now;
  }

  /** Host: this raider as a network entry. */
  toNet(): EnemyEntry {
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const f = (this.den.cave ? DEN_CAVE : 0) | (this.den.guard ? DEN_GUARD : 0) | (this.den.perch ? DEN_PERCH : 0);
    return [this.netId, RAIDER_KINDS.indexOf(this.kind), r2(this.pos.x), r2(this.pos.y), r2(this.pos.z), r2(this.yaw), RAIDER_STATES.indexOf(this.state), r2(this.hp / this.maxHp), r2(this.suspicion), r2(this.parts.head.rotation.y), f];
  }

  update(dt: number, w: World, mgr: RaiderManager): void {
    if (this.puppet) { this.puppetStep(dt, w); return; }
    this.t += dt;
    this.stateT += dt;
    this.cd -= dt;
    this.chargeCd -= dt;
    this.soggy = Math.max(0, this.soggy - dt);
    this.flinch = Math.max(0, this.flinch - dt);
    const pl = mgr.targetFor(this);
    const d = flat(this.pos, pl.feet);
    const s = this.spec;
    const slow = this.soggy > 0 ? 0.55 : 1;
    let speed = 0;
    let goal: THREE.Vector3 | null = null;
    const toPlayerYaw = Math.atan2(pl.feet.x - this.pos.x, pl.feet.z - this.pos.z);
    const leashed = flat(pl.feet, this.den.center) > this.den.leash || pl.safe || !pl.active;

    switch (this.state) {
      case 'patrol':
        if (this.den.stealth) {
          [speed, goal] = this.cavePatrol(dt, mgr, pl, leashed);
          break;
        }
        speed = 0.9;
        if (flat(this.pos, this.patrolTarget) < 0.5 || this.stateT > 8) {
          const a = Math.random() * Math.PI * 2, r = 1 + Math.random() * 3.5;
          this.patrolTarget.set(this.den.center.x + Math.cos(a) * r, 0, this.den.center.z + Math.sin(a) * r);
          this.stateT = 0;
        }
        goal = this.patrolTarget;
        if (Math.sin(this.t * 0.9) > 0.6) speed = 0;
        if (!leashed && d < s.detect) {
          this.den.alertAll();
          mgr.noticed(this);
        }
        break;
      case 'alert':
        this.yaw = turnToward(this.yaw, toPlayerYaw, dt * 8);
        this.sitUp = 1;
        if (this.stateT > 0.6) { this.alertMark.visible = false; this.set('chase'); }
        break;
      case 'chase': {
        if (leashed) { this.set('return'); break; }
        if (this.kind === 'slinger') {
          // Keep at range; strafe; throw
          const want = d < 5 ? -1 : d > 10 ? 1 : 0;
          speed = s.speed * 0.8;
          const side = toPlayerYaw + Math.PI / 2 * this.strafe;
          const dir = new THREE.Vector3(Math.sin(toPlayerYaw) * want + Math.sin(side) * 0.6, 0, Math.cos(toPlayerYaw) * want + Math.cos(side) * 0.6);
          goal = this.pos.clone().addScaledVector(dir, 2);
          if (Math.random() < dt * 0.4) this.strafe *= -1;
          if (this.cd <= 0 && d < 16) this.set('windup');
        } else if (this.kind === 'brute') {
          speed = s.speed;
          goal = pl.feet;
          if (this.chargeCd <= 0 && d > 2.5 && d < 9) this.set('windup');
          else if (d < s.range + pl.radius && this.cd <= 0) this.set('attack');
        } else {
          // Scout: zig-zag approach
          speed = s.speed;
          const zig = d > 1.5 ? Math.sin(this.t * 5) * 0.6 : 0;
          goal = this.pos.clone().add(new THREE.Vector3(Math.sin(toPlayerYaw + zig) * 2, 0, Math.cos(toPlayerYaw + zig) * 2));
          if (d < s.range + pl.radius && this.cd <= 0) this.set('attack');
        }
        break;
      }
      case 'attack': {
        // Lunge bite: crouch, snap forward, connect at the peak
        this.yaw = turnToward(this.yaw, toPlayerYaw, dt * 12);
        this.lunge = Math.sin(Math.min(1, this.stateT / 0.35) * Math.PI);
        if (this.stateT > 0.15 && this.stateT < 0.25) {
          this.body.vel.x += Math.sin(this.yaw) * 14 * dt;
          this.body.vel.z += Math.cos(this.yaw) * 14 * dt;
        }
        if (!this.didHit && this.stateT > 0.2 && d < s.range + pl.radius + 0.15 && Math.abs(pl.feet.y - this.pos.y) < 0.7) {
          this.didHit = true;
          mgr.hooks.damagePlayer(s.dmg, new THREE.Vector3(Math.sin(this.yaw), 0.2, Math.cos(this.yaw)), this.kind === 'brute' ? 4 : 1.5, pl.id);
          audio.play('rat', { at: this.pos, pitch: 1.3, vol: 0.8 });
        }
        if (this.stateT > 0.45) { this.didHit = false; this.cd = s.cd; this.lunge = 0; this.set('chase'); }
        break;
      }
      case 'windup':
        this.yaw = turnToward(this.yaw, toPlayerYaw, dt * 10);
        if (this.kind === 'brute') {
          // Rear up and scrape: telegraph the charge
          this.sitUp = 1;
          if (Math.random() < dt * 20) mgr.particles.emit('dirt', this.pos, 2, new THREE.Vector3(-Math.sin(this.yaw), 0.6, -Math.cos(this.yaw)), 0.4);
          if (this.stateT > 0.7) {
            this.set('charge');
            audio.play('rat', { at: this.pos, pitch: 0.5, vol: 1.3 });
          }
        } else {
          // Slinger wind-up then throw with lead
          this.sitUp = 1;
          if (this.stateT > 0.4) {
            mgr.throwPebble(this, pl.center, pl.vel);
            // Treetop snipers reload twice as slowly
            this.cd = (s.cd + Math.random() * 0.6) * (this.perchSpot ? 2 : 1);
            this.set('chase');
          }
        }
        break;
      case 'charge': {
        speed = 6.8;
        goal = this.pos.clone().add(new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(3));
        this.yaw = turnToward(this.yaw, toPlayerYaw, dt * 0.8); // barely steers
        if (Math.random() < dt * 25) mgr.particles.emit('dirt', this.pos, 2, new THREE.Vector3(0, 0.8, 0), 0.5);
        if (!this.didHit && d < s.range + pl.radius + 0.1 && pl.feet.y - this.pos.y < 0.9 * s.scale) {
          this.didHit = true;
          mgr.hooks.damagePlayer(32, new THREE.Vector3(Math.sin(this.yaw), 0.5, Math.cos(this.yaw)), 8, pl.id);
          audio.play('thud', { at: this.pos, vol: 1.3 });
        }
        if (this.stuck > 0.2 && this.stateT > 0.25) {
          // Slammed into something: dazed
          this.set('stunned');
          audio.play('thud', { at: this.pos, pitch: 0.6, vol: 1.2 });
          mgr.particles.emit('sparkle', this.pos.clone().add(new THREE.Vector3(0, 0.6, 0)), 10, undefined, 0.6);
          mgr.hooks.toast('💫 The brute is stunned — hit it now!', pl.id);
        } else if (this.stateT > 1.3) {
          this.didHit = false;
          this.chargeCd = 4 + Math.random() * 2;
          this.set('chase');
        }
        break;
      }
      case 'stunned':
        if (Math.random() < dt * 6) mgr.particles.emit('sparkle', this.pos.clone().add(new THREE.Vector3(0, 0.55 * s.scale, 0)), 1, undefined, 0.3);
        if (this.stateT > 2) { this.didHit = false; this.chargeCd = 3; this.set('chase'); }
        break;
      case 'stagger':
        if (this.stateT > 0.45 && this.body.grounded) this.set(leashed ? 'return' : 'chase');
        break;
      case 'return':
        speed = s.speed * 0.8;
        goal = this.den.stealth && this.route.length ? this.route[this.wp % this.route.length] : this.den.center;
        this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.08 * dt);
        if (flat(this.pos, goal) < (this.den.guard ? 0.8 : 2)) { this.suspicion = 0; this.set('patrol'); }
        if (this.den.stealth) { if (this.watch(dt, mgr, pl, leashed)) this.discovered(mgr); }
        else if (!leashed && d < s.detect * 0.8) this.set('chase');
        break;
      case 'investigate': {
        // Wander over to a glowstick (or a noise) to see what it is
        const at = this.lureAt ?? this.den.center;
        speed = 1.7;
        goal = at;
        if (flat(this.pos, at) < 1.3) {
          speed = 0;
          this.scan = Math.sin(this.t * 2.4) * 0.9;
          this.sitUp = 1;
        }
        if (this.stateT > 12 || (flat(this.pos, at) < 1.3 && this.stateT > 5)) { this.lureAt = null; this.set('return'); }
        if (this.watch(dt, mgr, pl, leashed)) this.discovered(mgr);
        break;
      }
      case 'dead':
        break;
    }

    // Steering + physics
    const v = this.body.vel;
    if (this.state !== 'dead' && this.state !== 'stagger' && this.state !== 'stunned' && goal && speed > 0 && this.body.grounded) {
      const want = Math.atan2(goal.x - this.pos.x, goal.z - this.pos.z) + (this.stuck > 0 && this.state !== 'charge' ? 1.3 : 0);
      if (this.state !== 'charge') this.yaw = turnToward(this.yaw, want, dt * 7);
      const k = 1 - Math.exp(-8 * dt);
      v.x += (Math.sin(this.yaw) * speed * slow - v.x) * k;
      v.z += (Math.cos(this.yaw) * speed * slow - v.z) * k;
    } else if (this.body.grounded) {
      v.x *= Math.exp(-6 * dt);
      v.z *= Math.exp(-6 * dt);
    }
    // Raiders won't enter the hamster's home clearing
    const hd = Math.hypot(this.pos.x, this.pos.z);
    if (hd < 15 && this.state !== 'dead') { v.x += (this.pos.x / hd) * 10 * dt; v.z += (this.pos.z / hd) * 10 * dt; }
    const before = Math.hypot(v.x, v.z);
    moveBody(this.body, dt, w.collidersNear(this.pos.x, this.pos.z), w, 0.2, 14);
    this.stuck = speed > 1 && Math.hypot(v.x, v.z) < before * 0.35 ? 0.6 : Math.max(0, this.stuck - dt);
    this.animate(dt);
  }

  /** Cave patrol: walk a beat between waypoints, pause, sweep the headlamp around. */
  private cavePatrol(dt: number, mgr: RaiderManager, pl: RaiderTarget, leashed: boolean): [number, THREE.Vector3 | null] {
    let speed = 1.05;
    let goal: THREE.Vector3 | null = null;
    const route = this.route;
    if (route.length > 1) {
      const wp = route[this.wp % route.length];
      if (flat(this.pos, wp) < 0.8 && this.pause <= 0) {
        this.pause = 1.5 + Math.random() * 2.5;
        this.wp = (this.wp + 1 + (!this.den.guard && Math.random() < 0.25 ? 1 : 0)) % route.length;
      }
      goal = route[this.wp % route.length];
    } else if (route.length === 1) {
      // Sentry: hold the post, face the watch direction, sweep the gaze
      if (flat(this.pos, route[0]) > 0.5) goal = route[0];
      else {
        speed = 0;
        if (this.face !== null && !(this.suspicion > 0.05 && this.lookAt)) this.yaw = turnToward(this.yaw, this.face, dt * 3);
      }
    }
    if (this.pause > 0) { this.pause -= dt; speed = 0; }
    // Sweep the lamp: slow while walking, wide looks while stopped
    this.scan = Math.sin(this.t * (speed > 0 ? 0.8 : 1.6) + this.den.center.x) * (speed > 0 ? 0.45 : 0.95);
    // Something caught its eye: stop and stare that way
    if (this.suspicion > 0.05 && this.lookAt) {
      speed = 0;
      const want = Math.atan2(this.lookAt.x - this.pos.x, this.lookAt.z - this.pos.z);
      this.yaw = turnToward(this.yaw, want, dt * 3);
      this.scan *= 0.2;
    }
    // A glowstick in view: go and have a look
    const lure = mgr.lureFor(this);
    if (lure && this.suspicion < 0.5) {
      this.lureAt = lure;
      this.set('investigate');
      audio.play('rat', { at: this.pos, pitch: 1.3, vol: 0.5 });
    }
    if (this.watch(dt, mgr, pl, leashed)) this.discovered(mgr);
    return [speed, goal];
  }

  /**
   * Can it see (or hear) you? Builds suspicion; returns true once it's sure.
   * Seen only inside the headlamp's cone with a clear line of sight, further if
   * you're carrying a light; very close, sprinting or shooting gives you away.
   */
  private watch(dt: number, mgr: RaiderManager, pl: RaiderTarget, leashed: boolean): boolean {
    let rate = 0;
    if (pl.active && !leashed) {
      const eye = this.pos.clone().setY(this.pos.y + 0.35 * this.spec.scale);
      const dx = pl.center.x - eye.x, dz = pl.center.z - eye.z;
      const dist = Math.hypot(dx, dz);
      const lit = !!pl.lit;
      const sneak = !!pl.sneak;
      // Guards on another floor (above or below) can't see you through it
      const sameLevel = Math.abs(pl.feet.y - this.pos.y) < 2.5;
      const range = this.den.guard ? (sneak ? SNEAK_SIGHT : GUARD_SIGHT) * (sameLevel ? 1 : 0.6) : (lit ? 15 : 9.5) * (sneak ? 0.65 : 1);
      if (dist < (sneak ? 0.6 : 1.2) && sameLevel) rate = 4;
      const noise = pl.noise ?? 0;
      if (noise > 0 && dist < noise) rate = Math.max(rate, 0.5 + 1.2 * (1 - dist / noise));
      if (dist < range) {
        const look = this.yaw + this.scan;
        const off = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - look), Math.cos(Math.atan2(dx, dz) - look)));
        const inCone = off < 0.5;
        const glowSeen = lit && dist < 7;
        if ((inCone || glowSeen) && (mgr.hooks.los?.(eye, pl.center) ?? true)) {
          rate = Math.max(rate, inCone ? (lit ? 1.6 : 1.1) * (sneak ? 0.75 : 1) * (1.25 - dist / range) : 0.45 * (1 - dist / 7) + 0.15);
        }
      }
    }
    if (rate > 0) {
      this.suspicion = Math.min(1, this.suspicion + rate * dt);
      this.lookAt = pl.feet.clone();
    } else this.suspicion = Math.max(0, this.suspicion - dt * 0.22);
    this.suspectMark.visible = this.suspicion > 0.05 && this.suspicion < 1 && this.state !== 'dead';
    if (this.suspectMark.visible) {
      this.suspectMark.scale.setScalar(0.22 + this.suspicion * 0.2);
      (this.suspectMark.material as THREE.SpriteMaterial).color.setRGB(1, 1 - this.suspicion * 0.6, 1 - this.suspicion);
    }
    return this.suspicion >= 1;
  }

  /** Heard a noise at `at`: grow suspicious and look that way. */
  hearNoise(at: THREE.Vector3, amount: number, mgr: RaiderManager): void {
    if (this.state !== 'patrol' && this.state !== 'investigate' && this.state !== 'return') return;
    this.suspicion = Math.min(1, this.suspicion + amount);
    this.lookAt = at.clone();
    if (this.suspicion >= 1) this.discovered(mgr);
  }

  private discovered(mgr: RaiderManager): void {
    this.suspectMark.visible = false;
    this.den.alertAll();
    mgr.noticed(this);
  }

  /** Point the headlamp's floor pool (or the guard's vision cone) where it's looking; tint by mood. */
  updateLamp(w: World): void {
    const C = this.cone;
    if (C) {
      const alive = this.state !== 'dead';
      C.group.visible = alive;
      if (alive) {
        const hostile = this.state !== 'patrol' && this.state !== 'return' && this.state !== 'investigate';
        const col = hostile ? new THREE.Color(1, 0.18, 0.12) : new THREE.Color(1, 0.94, 0.62).lerp(new THREE.Color(1, 0.45, 0.1), this.suspicion);
        C.outer.color.copy(col);
        C.core.color.copy(col);
        C.edge.color.copy(col);
        C.outer.opacity = hostile ? 0.07 : 0.1 + this.suspicion * 0.08;
        C.core.opacity = hostile ? 0.1 : 0.15 + this.suspicion * 0.1;
        C.group.rotation.y = this.parts.head.rotation.y;
      }
    }
    const L = this.lamp;
    if (!L) return;
    const alive = this.state !== 'dead';
    L.beam.visible = L.spot.visible = alive;
    L.light.intensity = alive ? 1.4 : 0;
    if (!alive) return;
    const hostile = this.state !== 'patrol' && this.state !== 'return' && this.state !== 'investigate';
    const col = hostile ? new THREE.Color(1, 0.25, 0.15) : new THREE.Color(1, 0.95, 0.8).lerp(new THREE.Color(1, 0.7, 0.2), this.suspicion);
    L.mat.uniforms.uColor.value.copy(col);
    L.lens.color.copy(col).multiplyScalar(5);
    (L.spot.material as THREE.MeshBasicMaterial).color.copy(col).multiplyScalar(1.3);
    L.light.color.copy(col);
    const look = this.yaw + this.parts.head.rotation.y;
    const fx = this.pos.x + Math.sin(look) * 2.6 * this.spec.scale, fz = this.pos.z + Math.cos(look) * 2.6 * this.spec.scale;
    const gy = w.groundAt(fx, fz);
    L.spot.position.set(fx, Math.min(gy, this.pos.y + 1) + 0.1, fz);
    L.light.position.set(fx, gy + 0.6, fz);
  }

  private animate(dt: number): void {
    const p = this.parts;
    const spd = Math.hypot(this.body.vel.x, this.body.vel.z);
    const sitWant = this.state === 'alert' || this.state === 'windup' ? 1 : 0;
    this.sitUp += (sitWant - this.sitUp) * (1 - Math.exp(-10 * dt));
    if (this.state === 'dead') {
      // Topple onto its side, legs up
      p.root.rotation.z += (Math.PI / 2 - p.root.rotation.z) * (1 - Math.exp(-10 * dt));
      p.root.rotation.x *= 0.9;
    } else if (!this.body.grounded) {
      p.root.rotation.x += this.spin * dt;
    } else {
      p.root.rotation.x *= Math.exp(-12 * dt);
      p.root.rotation.z = this.state === 'stunned' ? Math.sin(this.t * 8) * 0.12 : 0;
    }
    p.body.rotation.x = -this.sitUp * 0.55 + this.lunge * 0.25;
    p.body.rotation.z = this.flinch > 0 ? Math.sin(this.t * 70) * 0.3 : 0;
    // Glow up once it has spotted you; flicker hot while winding up / charging
    const seen = this.state !== 'patrol' && this.state !== 'return' && this.state !== 'investigate' && this.state !== 'dead';
    this.alertGlow += ((seen ? 1 : 0) - this.alertGlow) * (1 - Math.exp(-(seen ? 6 : 1.5) * dt));
    setRatAlertGlow(p, this.state === 'dead' ? 0 : this.alertGlow, this.flinch * 10 + (this.state === 'charge' || this.state === 'windup' ? 0.6 + Math.sin(this.t * 30) * 0.4 : 0));
    p.body.position.y = Math.abs(Math.sin(this.t * spd * 3)) * 0.035 * Math.min(1, spd) + this.sitUp * 0.05;
    // Scurrying claws: you can hear a pack (or a brute) coming before you see it
    if (this.body.grounded && spd > 1.2 && this.state !== 'dead') {
      this.stepAcc += spd * dt;
      if (this.stepAcc > (this.kind === 'brute' ? 0.55 : 0.32)) {
        this.stepAcc = 0;
        audio.play(this.kind === 'brute' ? 'thud' : 'step', { at: this.pos, vol: this.kind === 'brute' ? 0.35 : 0.9, pitch: this.kind === 'brute' ? 0.5 : 1.25 });
      }
    }
    p.head.rotation.x = this.sitUp * 0.4 - this.lunge * 0.3;
    p.head.rotation.y = this.den.stealth && (this.state === 'patrol' || this.state === 'investigate' || this.state === 'return')
      ? this.scan
      : this.state === 'patrol' && spd < 0.3 ? Math.sin(this.t * 1.7) * 0.5 : 0;
    p.paws.forEach((paw, i) => (paw.position.z = [0.16, 0.16, -0.2, -0.2][i] + Math.sin(this.t * spd * 6 + (i % 3 === 0 ? 0 : Math.PI)) * 0.06 * Math.min(1, spd)));
    // Slinger raises a paw while winding up
    if (this.kind === 'slinger') p.paws[0].position.y = 0.015 + (this.state === 'windup' ? 0.18 * Math.min(1, this.stateT / 0.3) : 0);
    p.tail.forEach((seg, i) => {
      seg.rotation.y = Math.sin(this.t * (2 + spd) - i * 0.5) * (0.12 + spd * 0.02);
      seg.rotation.x = i === 0 ? (this.state === 'chase' || this.state === 'charge' ? 0.05 : 0.25) : 0.06;
    });
    if (this.alertMark.visible) this.alertMark.position.y = 0.62 * this.spec.scale + 0.3 + Math.abs(Math.sin(this.t * 10)) * 0.05;
    this.bar.set(this.hp / this.maxHp, dt);
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.yaw;
    // Keep the HUD bits upright relative to the rotated root
    this.bar.group.rotation.y = -this.yaw;
  }
}

// ---------------------------------------------------------------------------
// Dens
// ---------------------------------------------------------------------------

export class Den {
  readonly raiders: Raider[] = [];
  cleared = false;
  clearedAt = -999;
  active = false;
  group: THREE.Group | null = null;
  flag: THREE.Object3D | null = null;
  alerted = false;
  /** Hand-placed (e.g. underground): don't wait for surface chunks to load. */
  static = false;
  /** Treetop camp: sits on a deck at center.y; its raiders stay perched and shoot down. */
  perch = false;
  /** How far from camp they'll chase you before giving up. */
  leash = 40;
  /** Part of a rat army (doesn't count as a camp; no camp props). */
  army = false;
  /** Deep Caverns gang: headlamps, patrol routes, must spot you first. */
  cave = false;
  /** Castle/airfield guards: each walks its own beat with a vision cone; must spot you first. */
  guard = false;
  routes: { pts: THREE.Vector3[]; face?: number }[] = [];
  patrol: THREE.Vector3[] = [];
  /** Has to see you before it attacks (cave gangs and guards). */
  get stealth(): boolean { return this.cave || this.guard; }
  /** Simulated on every machine separately, never shared (cave & tunnel gangs, which each player builds on entering). */
  localOnly = false;
  nextNet = 0;

  constructor(readonly key: string, readonly center: THREE.Vector3, readonly roster: RaiderKind[]) {}

  alertAll(): void {
    for (const r of this.raiders) r.alert();
  }
}

interface Pebble { pos: THREE.Vector3; vel: THREE.Vector3; mesh: THREE.Mesh; life: number; dmg: number; /** Closest it got to the player (-1 = already whizzed). */ close: number }

const CELL = 56;

export class RaiderManager {
  readonly dens = new Map<string, Den>();
  readonly raiders: Raider[] = [];
  private readonly pebbles: Pebble[] = [];
  private readonly root = new THREE.Group();
  private time = 0;
  private lastNotice = -99;
  private readonly pebbleGeo = new THREE.DodecahedronGeometry(0.035, 1);
  private readonly pebbleMat = new THREE.MeshStandardMaterial({ color: 0x8a867e, roughness: 0.85 });
  private readonly guaranteed: Den | null;
  /** Thrown glowsticks that cave rats wander over to check out. */
  private readonly lures: { id: number; pos: THREE.Vector3; t: number }[] = [];
  private lureId = 0;

  constructor(scene: THREE.Scene, private readonly world: World, readonly particles: Particles, private readonly vfx: Explosions,
    private readonly seed: number, readonly hooks: RaiderHooks) {
    scene.add(this.root);
    // One camp guaranteed within easy reach of home
    const t = world.terrain;
    let g: Den | null = null;
    const rng = mulberry32(seed ^ 0xbad);
    const a0 = rng() * Math.PI * 2;
    outer: for (let r = 26; r < 48; r += 3) {
      for (let k = 0; k < 16; k++) {
        const a = a0 + k * 0.4;
        const x = Math.sin(a) * r, z = Math.cos(a) * r;
        let dry = true;
        for (let j = 0; j < 8 && dry; j++) {
          const ja = (j / 8) * Math.PI * 2;
          if (t.waterDepth(x + Math.cos(ja) * 5, z + Math.sin(ja) * 5) > 0) dry = false;
        }
        if (!dry) continue;
        g = new Den('home', new THREE.Vector3(x, 0, z), ['scout', 'scout', 'slinger', 'brute']);
        break outer;
      }
    }
    this.guaranteed = g;
    if (g) this.dens.set(g.key, g);
  }

  /** A glowstick landed here: curious cave rats that can see it come to look. */
  addLure(pos: THREE.Vector3, secs: number): void {
    this.lures.push({ id: this.lureId++, pos: pos.clone(), t: secs });
  }

  lureFor(r: Raider): THREE.Vector3 | null {
    for (const l of this.lures) {
      if (r.lureSeen.has(l.id) || flat(l.pos, r.pos) > 16) continue;
      const eye = r.pos.clone().setY(r.pos.y + 0.4);
      if (!(this.hooks.los?.(eye, l.pos.clone().setY(l.pos.y + 0.2)) ?? true)) continue;
      r.lureSeen.add(l.id);
      return l.pos.clone();
    }
    return null;
  }

  /** A noise (mining, sonar squeak…): cave rats within `r` grow suspicious. */
  hear(at: THREE.Vector3, r: number, amount: number): void {
    for (const rat of this.raiders) {
      if (!rat.den.stealth || !rat.alive) continue;
      const d = rat.pos.distanceTo(at);
      if (d < r) rat.hearNoise(at, amount * (1 - d / r) + 0.1, this);
    }
  }

  /** A Deep Caverns gang: headlamps, a patrol beat, has to find you first. */
  addCaveDen(key: string, center: THREE.Vector3, roster: RaiderKind[], patrol: THREE.Vector3[]): Den {
    const den = this.addStaticDen(key, center, roster);
    den.cave = true;
    den.localOnly = true;
    den.leash = 45;
    den.patrol = patrol.map((p) => p.clone());
    return den;
  }

  /** Castle/airfield guards: each rat walks its own route (one point = a sentry facing `face`). */
  addGuardDen(key: string, center: THREE.Vector3, roster: RaiderKind[], routes: { pts: THREE.Vector3[]; face?: number }[], leash = 26): Den {
    const den = this.addStaticDen(key, center, roster);
    den.guard = true;
    den.leash = leash;
    den.routes = routes.map((r) => ({ pts: r.pts.map((p) => p.clone()), face: r.face }));
    return den;
  }

  addStaticDen(key: string, center: THREE.Vector3, roster: RaiderKind[]): Den {
    const den = new Den(key, center.clone(), roster);
    den.static = true;
    this.dens.set(key, den);
    return den;
  }

  /** Nearest uncleared camp (for the compass). */
  nearestDen(p: THREE.Vector3, max = 140): Den | null {
    let best: Den | null = null, bd = max;
    for (const d of this.dens.values()) {
      if (d.cleared) continue;
      const dist = flat(d.center, p);
      if (dist < bd) { bd = dist; best = d; }
    }
    return best;
  }

  get targets(): Raider[] {
    return this.raiders;
  }

  noticed(r: Raider): void {
    if (this.time - this.lastNotice > 12) {
      this.lastNotice = this.time;
      audio.play('alert', { vol: 0.9, pitch: r.kind === 'brute' ? 0.8 : 1 });
      this.hooks.toast(r.den.guard ? '🚨 A guard spotted you! Its squad is coming!' : r.den.cave ? '🔦 A miner rat spotted you! The whole gang is coming!' : r.den.roster.includes('brute') ? '🐀 Rat raiders spotted you — and they brought a BRUTE!' : '🐀 Rat raiders spotted you!', r.targetId);
    }
  }

  throwPebble(r: Raider, target: THREE.Vector3, targetVel: THREE.Vector3): void {
    const from = r.pos.clone().add(new THREE.Vector3(0, 0.35 * r.spec.scale, 0));
    // Lead the target, then solve a low ballistic arc
    const speed = 12, g = 9;
    const dist = flat(from, target);
    const tFlight = dist / speed;
    const aim = target.clone().addScaledVector(targetVel.clone().setY(0), tFlight * 0.8);
    // Hard to hit something flying overhead: much wider scatter against an airborne target
    const air = Math.max(0, target.y - this.world.groundAt(target.x, target.z) - 1);
    const spread = 0.6 + Math.min(2.6, air * 0.7);
    aim.x += (Math.random() - 0.5) * spread;
    aim.z += (Math.random() - 0.5) * spread;
    aim.y += (Math.random() - 0.5) * Math.min(1.5, air * 0.4);
    const dx = Math.hypot(aim.x - from.x, aim.z - from.z), dy = aim.y - from.y;
    const disc = speed ** 4 - g * (g * dx * dx + 2 * dy * speed * speed);
    const ang = disc >= 0 ? Math.atan((speed * speed - Math.sqrt(disc)) / (g * dx)) : Math.PI / 4;
    const flatDir = new THREE.Vector3(aim.x - from.x, 0, aim.z - from.z).normalize();
    const vel = flatDir.multiplyScalar(Math.cos(ang) * speed).setY(Math.sin(ang) * speed);
    const mesh = new THREE.Mesh(this.pebbleGeo, this.pebbleMat);
    mesh.castShadow = true;
    mesh.position.copy(from);
    this.root.add(mesh);
    // Pebbles sting less than melee; treetop snipers (shooting from way up) much less
    this.pebbles.push({ pos: from, vel, mesh, life: 3, dmg: r.spec.dmg * (r.perchSpot ? 0.07 : 0.6), close: Infinity });
    this.hooks.onPebble?.(from.clone(), vel.clone());
    audio.play('throw', { at: from, pitch: 1.3 });
  }

  /** Battle ball ramming. */
  ram(at: THREE.Vector3, radius: number, vel: THREE.Vector3): Raider[] {
    const sp = Math.hypot(vel.x, vel.z);
    const out: Raider[] = [];
    if (sp < 3) return out;
    for (const r of this.raiders) {
      if (!r.alive || flat(r.pos, at) > radius + r.radius) continue;
      if (r.hit(sp * 6, vel.clone().normalize().setY(0.4).normalize(), { splash: true, remote: false, weapon: 'seed', impulse: sp * 0.9 })) out.push(r);
      else out.push(r);
    }
    return out;
  }

  /** Threat level: multiplies the health of newly spawned raiders (rises as you clear camps). */
  level = 1;

  /** A rat army: a big alerted host that marches on you and chases far. */
  spawnArmy(key: string, center: THREE.Vector3, roster: RaiderKind[], localOnly = false): Den {
    const den = new Den(key, center.clone(), roster);
    den.localOnly = localOnly; // (set before spawning: a guest only spawns its own local-only rats)
    den.static = true;
    den.army = true;
    den.leash = 220;
    this.dens.set(key, den);
    this.spawnDen(den);
    den.alertAll();
    return den;
  }

  /** Reinforcements (e.g. summoned by the King Rat), already alerted. */
  summon(den: Den, kind: RaiderKind, at: THREE.Vector3, hpMul = 1): Raider {
    const r = new Raider(kind, den, at.clone(), this.level * hpMul);
    r.netId = `${den.key}#${den.nextNet++}`;
    r.mgr = this;
    den.raiders.push(r);
    this.raiders.push(r);
    this.root.add(r.root);
    r.alert();
    return r;
  }

  removeDen(den: Den): void {
    this.despawnDen(den);
    this.dens.delete(den.key);
  }

  private spawnDen(den: Den): void {
    den.active = true;
    if (!den.group && !den.army && !den.stealth) {
      den.group = makeCamp(den, this.world);
      this.root.add(den.group);
    }
    if (den.cleared) return;
    // Guests: the host's raiders arrive as puppets (only cave/tunnel gangs are simulated here)
    if (this.puppet && !den.localOnly) return;
    den.roster.forEach((k, i) => {
      const a = (i / den.roster.length) * Math.PI * 2;
      const ring = den.army ? 2 + (i % 3) * 1.5 : 1.8; // armies spread out in ranks
      const at = den.center.clone().add(new THREE.Vector3(Math.cos(a) * ring, 0, Math.sin(a) * ring));
      if (den.perch) {
        // Tight huddle on the deck, standing on its planks
        at.copy(den.center).add(new THREE.Vector3(Math.cos(a) * 0.8, 0.05, Math.sin(a) * 0.8));
      } else if (den.cave && den.patrol.length) {
        // Spread out along their beat
        at.copy(den.patrol[i % den.patrol.length]).add(new THREE.Vector3(Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6));
        at.y = this.world.groundAt(at.x, at.z);
      } else if (den.guard && den.routes.length) {
        // Each guard starts on its own beat (floors inside buildings keep their height)
        at.copy(den.routes[i % den.routes.length].pts[0]);
        at.y += 0.05;
      } else at.y = this.world.groundAt(at.x, at.z);
      const r = new Raider(k, den, at, this.level);
      r.netId = `${den.key}#${den.nextNet++}`;
      r.mgr = this;
      if (den.guard && den.routes.length) {
        const route = den.routes[i % den.routes.length];
        r.route = route.pts;
        r.face = route.face ?? null;
        r.yaw = route.face ?? (route.pts.length > 1 ? Math.atan2(route.pts[1].x - at.x, route.pts[1].z - at.z) : r.yaw);
      }
      if (r.lamp) this.root.add(r.lamp.spot, r.lamp.light);
      if (den.perch) r.perchSpot = at.clone();
      den.raiders.push(r);
      this.raiders.push(r);
      this.root.add(r.root);
    });
  }

  private despawnDen(den: Den): void {
    den.active = false;
    for (const r of den.raiders) {
      r.root.removeFromParent();
      r.lamp?.spot.removeFromParent();
      r.lamp?.light.removeFromParent();
      const i = this.raiders.indexOf(r);
      if (i >= 0) this.raiders.splice(i, 1);
    }
    den.raiders.length = 0;
    den.group?.removeFromParent();
    den.group = null;
  }

  private stream(spots: { p: THREE.Vector3; local: boolean }[]): void {
    for (const { p } of spots) this.streamCells(p);
    for (const den of this.dens.values()) {
      if (!den.roster.length) continue;
      let d = Infinity, ready = den.static;
      for (const sp of spots) {
        const dd = flat(den.center, sp.p);
        if (dd < d) d = dd;
        // Remote players don't load chunks here: don't wait for them to spawn a camp
        if (dd < 60 && (!sp.local || this.world.chunks.isLoaded(den.center.x, den.center.z))) ready = true;
      }
      if (!den.active && d < 60 && ready) {
        // Cleared camps repopulate after a while (only when you're not watching)
        if (den.cleared && this.time - den.clearedAt > 180 && d > 40) {
          den.cleared = false;
          if (den.flag) den.flag.rotation.z = 0;
        }
        if (!den.static) den.center.y = this.world.groundAt(den.center.x, den.center.z);
        this.spawnDen(den);
      } else if (den.active && d > 95) {
        this.despawnDen(den);
      }
    }
  }

  private streamCells(p: THREE.Vector3): void {
    const r = 2;
    const ccx = Math.floor(p.x / CELL), ccz = Math.floor(p.z / CELL);
    if (p.x < 7000) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const cx = ccx + dx, cz = ccz + dz;
      const key = `${cx},${cz}`;
      if (this.dens.has(key)) continue;
      const rng = mulberry32(hashCell(cx, cz, this.seed ^ 0x2a7));
      if (rng() > 0.32) { this.dens.set(key, new Den(key, new THREE.Vector3(1e9, 0, 1e9), [])); continue; }
      const x = (cx + 0.2 + rng() * 0.6) * CELL, z = (cz + 0.2 + rng() * 0.6) * CELL;
      const t = this.world.terrain;
      const ok = Math.hypot(x, z) > 30 && shadowCampFree(x, z) && level3CampFree(x, z) && t.waterDepth(x, z) <= 0 && t.heightAt(x, z) > t.waterLevel + 0.2
        && (!this.guaranteed || flat(this.guaranteed.center, new THREE.Vector3(x, 0, z)) > 30);
      const roll = rng();
      const roster: RaiderKind[] = roll < 0.3 ? ['scout', 'scout', 'scout', 'scout'] : roll < 0.6 ? ['scout', 'scout', 'slinger', 'slinger'] : roll < 0.85 ? ['scout', 'scout', 'slinger', 'brute'] : ['scout', 'slinger', 'slinger', 'brute', 'brute'];
      this.dens.set(key, new Den(key, ok ? new THREE.Vector3(x, 0, z) : new THREE.Vector3(1e9, 0, 1e9), ok ? roster : []));
    }
  }

  // ---- Multiplayer ----

  /** Guest mode: the host runs the raiders; we show puppets of them. */
  puppet = false;
  private readonly byNet = new Map<string, Raider>();
  private readonly puppetDens = new Map<number, Den>();
  private targets_: RaiderTarget[] = [];

  /** Switch between running the raiders (solo/host) and mirroring the host's (guest). */
  setPuppet(on: boolean): void {
    if (on === this.puppet) return;
    this.puppet = on;
    // Start clean: drop every shared raider; dens respawn (or puppets arrive) as needed
    for (const den of [...this.dens.values()]) if (den.active && !den.localOnly) this.despawnDen(den);
    for (const r of [...this.raiders]) if (r.puppet) this.removeRaider(r);
    this.byNet.clear();
  }

  /** Who should this raider go after? Sticks with its current target while hunting; otherwise the nearest hamster. */
  targetFor(r: Raider): RaiderTarget {
    const list = this.targets_;
    const hunting = r.state !== 'patrol' && r.state !== 'return' && r.state !== 'investigate';
    if (hunting && r.targetId) {
      const cur = list.find((t) => t.id === r.targetId);
      if (cur && cur.active) return cur;
    }
    let best = list[0], bd = Infinity;
    for (const t of list) {
      if (!t.active) continue;
      const d = flat(t.feet, r.pos);
      if (d < bd) { bd = d; best = t; }
    }
    r.targetId = best.id;
    return best;
  }

  /** Host: raiders near this spot, for one guest. */
  netEntries(near: THREE.Vector3, radius = 110): EnemyEntry[] {
    const out: EnemyEntry[] = [];
    for (const r of this.raiders) if (!r.puppet && !r.den.localOnly && r.netId && flat(r.pos, near) < radius) out.push(r.toNet());
    return out;
  }

  /** Host: a guest hit one of our raiders. */
  remoteHit(netId: string, dmg: number, dir: THREE.Vector3, o: { splash: boolean; weapon: WeaponId; impulse: number }, by: string): void {
    const r = this.raiders.find((x) => x.netId === netId && !x.puppet);
    if (r) r.hit(Math.min(dmg, 600), dir, { ...o, remote: true }, by);
  }

  /** Guest: the host's raiders near us. Creates, moves and retires puppets. */
  applyNet(entries: EnemyEntry[]): void {
    const now = this.time;
    for (const e of entries) {
      const id = String(e[0]);
      let r = this.byNet.get(id);
      if (!r) {
        const kind = RAIDER_KINDS[e[1]] ?? 'scout';
        r = new Raider(kind, this.puppetDen(e[10] | 0), new THREE.Vector3(e[2], e[3], e[4]), this.level);
        r.puppet = true;
        r.netId = id;
        r.mgr = this;
        r.yaw = e[5];
        r.root.position.copy(r.pos);
        this.byNet.set(id, r);
        this.raiders.push(r);
        this.root.add(r.root);
        if (r.lamp) this.root.add(r.lamp.spot, r.lamp.light);
      }
      r.applyNet(e, now);
    }
  }

  private puppetDen(flags: number): Den {
    let d = this.puppetDens.get(flags);
    if (!d) {
      d = new Den(`puppet:${flags}`, new THREE.Vector3(), []);
      d.cave = (flags & DEN_CAVE) !== 0;
      d.guard = (flags & DEN_GUARD) !== 0;
      d.perch = (flags & DEN_PERCH) !== 0;
      d.static = true;
      this.puppetDens.set(flags, d);
    }
    return d;
  }

  private removeRaider(r: Raider): void {
    r.removed = true;
    r.root.removeFromParent();
    r.lamp?.spot.removeFromParent();
    r.lamp?.light.removeFromParent();
    const i = this.raiders.indexOf(r);
    if (i >= 0) this.raiders.splice(i, 1);
    const j = r.den.raiders.indexOf(r);
    if (j >= 0) r.den.raiders.splice(j, 1);
    if (r.puppet) this.byNet.delete(r.netId);
  }

  /** A pebble seen on the host (visual only here). */
  showPebble(from: THREE.Vector3, vel: THREE.Vector3): void {
    const mesh = new THREE.Mesh(this.pebbleGeo, this.pebbleMat);
    mesh.position.copy(from);
    this.root.add(mesh);
    this.pebbles.push({ pos: from.clone(), vel: vel.clone(), mesh, life: 3, dmg: 0, close: -1 });
    audio.play('throw', { at: from, pitch: 1.3 });
  }

  update(dt: number, playerFeet: THREE.Vector3): void {
    this.time += dt;
    this.targets_ = this.hooks.players();
    const spots = this.targets_.map((t) => ({ p: t.local ? playerFeet : t.feet, local: !!t.local }));
    if (!spots.length) spots.push({ p: playerFeet, local: true });
    this.stream(spots);
    // Puppets the host stopped sending (out of range, or gone) fade away
    if (this.puppet) {
      for (const r of [...this.raiders]) {
        if (!r.puppet) continue;
        const stale = this.time - r.netSeen > 1.5;
        if (stale || (r.state === 'dead' && r.stateT > 1.4)) {
          if (r.state === 'dead') this.vfx.poof(r.pos.clone().add(new THREE.Vector3(0, 0.2, 0)), r.kind === 'brute' ? 1 : 0.6);
          this.removeRaider(r);
        }
      }
    }
    for (let i = this.lures.length - 1; i >= 0; i--) if ((this.lures[i].t -= dt) <= 0) this.lures.splice(i, 1);
    for (const r of [...this.raiders]) {
      r.update(dt, this.world, this);
      r.updateLamp(this.world);
      if (r.perchSpot) {
        // Perched slingers hold their spot on the deck (unless blasted off it)
        if (r.pos.y < r.perchSpot.y - 1) r.perchSpot = null;
        else if (r.alive && r.body.grounded) {
          r.pos.x = r.perchSpot.x;
          r.pos.z = r.perchSpot.z;
          r.body.vel.x = r.body.vel.z = 0;
        }
      }
      setRatFurLod(r.parts, Math.hypot(r.pos.x - playerFeet.x, r.pos.z - playerFeet.z));
      if (r.state === 'dead' && !r.removed && !r.puppet && r.stateT > 1.4) {
        r.removed = true;
        this.vfx.poof(r.pos.clone().add(new THREE.Vector3(0, 0.2, 0)), r.kind === 'brute' ? 1 : 0.6);
        this.hooks.onKilled(r.kind, r.pos.clone(), r.lastHitBy, r.den);
        r.root.removeFromParent();
        r.lamp?.spot.removeFromParent();
        r.lamp?.light.removeFromParent();
        this.raiders.splice(this.raiders.indexOf(r), 1);
        const den = r.den;
        den.raiders.splice(den.raiders.indexOf(r), 1);
        if (den.raiders.length === 0 && den.active && !den.cleared) {
          den.cleared = true;
          den.clearedAt = this.time;
          if (den.flag) den.flag.rotation.z = 1.4; // flag falls
          this.hooks.onDenCleared(den.center.clone(), den.roster.includes('brute'), den);
        }
      }
    }
    // Slinger pebbles
    const everyone = this.targets_;
    for (let i = this.pebbles.length - 1; i >= 0; i--) {
      const p = this.pebbles[i];
      p.life -= dt;
      p.vel.y -= 9 * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      p.mesh.rotation.x += dt * 15;
      let done = p.life <= 0;
      // Near miss: it whizzes past your ear on the way by (only the local player hears that)
      const me = everyone.find((t) => t.local);
      const dd = me?.active ? p.pos.distanceTo(me.center) : Infinity;
      if (me && dd > p.close && p.close < 1.6 && p.close > me.radius + 0.08) { audio.play('whiz', { at: p.pos }); p.close = -1; }
      else if (p.close >= 0) p.close = Math.min(p.close, dd);
      // Real pebbles (dmg > 0, host/solo) can hit anyone; puppet pebbles are just for show
      const victim = !done && p.dmg > 0 ? everyone.find((t) => t.active && p.pos.distanceTo(t.center) < t.radius + 0.08) : undefined;
      if (victim) {
        this.hooks.damagePlayer(p.dmg, p.vel.clone().normalize(), 1.5, victim.id);
        audio.play('hit-stone', { at: p.pos });
        done = true;
      } else if (!done && p.pos.y < this.world.groundAt(p.pos.x, p.pos.z)) {
        this.particles.emit('dirt', p.pos, 4, new THREE.Vector3(0, 1, 0), 0.4);
        audio.play('hit-soft', { at: p.pos, vol: 0.6 });
        done = true;
      }
      if (done) { p.mesh.removeFromParent(); this.pebbles.splice(i, 1); }
    }
    // Flags wave
    for (const den of this.dens.values()) if (den.flag && !den.cleared) den.flag.rotation.y = Math.sin(this.time * 2 + den.center.x) * 0.25;
  }
}

// ---------------------------------------------------------------------------
// Camp
// ---------------------------------------------------------------------------

let flagTex: THREE.Texture | null = null;
function flagTexture(): THREE.Texture {
  if (flagTex) return flagTex;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2a2420';
  ctx.fillRect(0, 0, 128, 96);
  // Torn edge
  ctx.globalCompositeOperation = 'destination-out';
  for (let y = 0; y < 96; y += 8) { ctx.beginPath(); ctx.moveTo(128, y); ctx.lineTo(112 + Math.random() * 10, y + 4); ctx.lineTo(128, y + 8); ctx.fill(); }
  ctx.globalCompositeOperation = 'source-over';
  // Crude painted rat skull
  ctx.fillStyle = '#e8e0cc';
  ctx.beginPath(); ctx.ellipse(56, 44, 22, 18, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(40, 52); ctx.lineTo(56, 80); ctx.lineTo(72, 52); ctx.fill();
  ctx.beginPath(); ctx.arc(38, 26, 10, 0, Math.PI * 2); ctx.arc(74, 26, 10, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2a2420';
  ctx.beginPath(); ctx.arc(48, 44, 5, 0, Math.PI * 2); ctx.arc(64, 44, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(53, 70, 3, 8); ctx.fillRect(57, 70, 3, 8);
  flagTex = new THREE.CanvasTexture(c);
  flagTex.colorSpace = THREE.SRGBColorSpace;
  return flagTex;
}

function makeCamp(den: Den, world: World): THREE.Group {
  const g = new THREE.Group();
  const c = den.center;
  const y = den.perch ? c.y : world.groundAt(c.x, c.z);
  g.position.set(c.x, y, c.z);
  // On a treetop deck everything sits on the flat planks, shrunk to fit
  if (den.perch) {
    g.scale.setScalar(0.55);
    world = { groundAt: () => y } as unknown as World;
  }
  const rng = mulberry32(hashCell(Math.round(c.x), Math.round(c.z), 99));
  // Trampled dirt patch
  // Trampled dirt patch that hugs the terrain, soft-edged
  const dg = new THREE.PlaneGeometry(7, 7, 28, 28).rotateX(-Math.PI / 2);
  const dp = dg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < dp.count; i++) dp.setY(i, world.groundAt(c.x + dp.getX(i), c.z + dp.getZ(i)) - y + 0.025);
  dg.computeVertexNormals();
  const dc = document.createElement('canvas');
  dc.width = dc.height = 128;
  const dctx = dc.getContext('2d')!;
  const grad = dctx.createRadialGradient(64, 64, 10, 64, 64, 64);
  grad.addColorStop(0, 'rgba(70,52,36,0.95)');
  grad.addColorStop(0.75, 'rgba(70,52,36,0.7)');
  grad.addColorStop(1, 'rgba(70,52,36,0)');
  dctx.fillStyle = grad;
  dctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 300; i++) {
    dctx.fillStyle = `rgba(${Math.random() < 0.5 ? '40,30,20' : '110,90,64'},${0.2 + Math.random() * 0.3})`;
    const r = Math.random() * 50, a = Math.random() * 6.28;
    dctx.fillRect(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 2, 2);
  }
  const dtex = new THREE.CanvasTexture(dc);
  dtex.colorSpace = THREE.SRGBColorSpace;
  const dirt = new THREE.Mesh(dg, new THREE.MeshStandardMaterial({ map: dtex, roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  dirt.receiveShadow = true;
  g.add(dirt);
  // Bottle-cap "wall"
  const capColors = [0xc0282a, 0x2a5ac0, 0xe0b020, 0x30a050];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rng() * 0.1;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.04, 21), new THREE.MeshStandardMaterial({ ...brushedMetal(capColors[i % 4]), metalness: 0.7, roughness: 0.35 }));
    const r = 2.9 + rng() * 0.3;
    const gx = Math.cos(a) * r, gz = Math.sin(a) * r;
    cap.position.set(gx, world.groundAt(c.x + gx, c.z + gz) - y + 0.08, gz);
    cap.rotation.set(Math.PI / 2 * (0.7 + rng() * 0.3), a, 0);
    cap.castShadow = true;
    g.add(cap);
  }
  // Twig lean-to
  const bark = barkTextures();
  const twigMat = new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normal, roughness: 0.9 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 1.5, 7), twigMat);
    tw.position.set(Math.cos(a) * 0.45 - 1.2, 0.6, Math.sin(a) * 0.45 - 0.6);
    tw.rotation.set(Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4);
    tw.castShadow = true;
    g.add(tw);
  }
  // Stolen seed hoard
  const seedMat = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.5 });
  for (let i = 0; i < 24; i++) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), seedMat);
    s.scale.set(0.6, 0.5, 1.2);
    s.position.set(0.9 + (rng() - 0.5) * 0.5, 0.04 + rng() * 0.08, 0.7 + (rng() - 0.5) * 0.5);
    s.rotation.set(rng() * 3, rng() * 3, 0);
    g.add(s);
  }
  // Tin can lying on its side
  const can = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.4, 24, 1, true), new THREE.MeshStandardMaterial({ ...brushedMetal(0x9aa0a6), metalness: 1, side: THREE.DoubleSide }));
  can.rotation.set(0, rng() * 3, Math.PI / 2);
  can.position.set(-0.4, 0.16, 1.4);
  can.castShadow = true;
  g.add(can);
  // Flag on a stick (falls when the camp is cleared)
  const pole = new THREE.Group();
  pole.position.set(0.2, 0, -0.4);
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 1.6, 6), twigMat);
  stick.position.y = 0.8;
  pole.add(stick);
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.4, 6, 1), new THREE.MeshStandardMaterial({ map: flagTexture(), transparent: true, side: THREE.DoubleSide, roughness: 0.9 }));
  cloth.position.set(0.29, 1.38, 0);
  pole.add(cloth);
  g.add(pole);
  den.flag = pole;
  return g;
}
