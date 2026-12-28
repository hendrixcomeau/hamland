import * as THREE from 'three';
import { createFurUniforms, makeFurMaterial, PATTERN_INDEX, type FurUniforms } from '../render/FurMaterial';
import { sdEllipsoid, smin, surfaceNets } from '../util/SurfaceNets';
import { accessoryColorOf, DEFAULT_APPEARANCE, gunLookFor, type Accessory, type HamsterAppearance } from './Appearance';
import { HAT_HEIGHT, makeBowtie, makeCandyCane, makeCape, makeChain, makeGlasses, makeHat, makeHeadphones, makeHeartGlasses, makeJingleCollar, makeMonocle, makePearls, makeTangledLights, makeVisor, makeWings, paintGun } from './Cosmetics';
import { makeItemMesh, type HeldKind } from './Items';
import { gild, makeFootWeaponMesh, makeHarness } from '../combat/FootWeapons';
import type { FootWeaponId } from '../combat/weapons';
import { audio } from '../audio/Audio';

export type Activity = 'idle' | 'move' | 'eat' | 'drink' | 'dig' | 'groom' | 'sleep' | 'alert' | 'glide' | 'wheel';
export type Impulse = 'sneeze' | 'gulp' | 'startle' | 'pounce';

/** Emote-wheel emotes: dances (with a song each) plus reactions and tricks. */
export type DanceId = 'wiggle' | 'spin' | 'jacks' | 'breakdance' | 'floss' | 'moonwalk' | 'roof' | 'worm'
  | 'robot' | 'chicken' | 'headbang' | 'sprinkler' | 'hula' | 'disco'
  | 'macarena' | 'ratdance' | 'runningman' | 'shuffle' | 'dab' | 'twist'
  | 'wave' | 'laugh' | 'cry' | 'angry' | 'clap' | 'bow' | 'shrug' | 'love'
  | 'backflip' | 'sit' | 'sleep' | 'flex' | 'salute' | 'playdead' | 'meditate' | 'cheer'
  | 'noodle' | 'penguin' | 'jelly' | 'helicopter' | 'sneaky' | 'flail' | 'bellyflop' | 'kazotsky' | 'pinky';
/** The emote wheel's pages (hold Q, then press 1–5 to switch). Pages 0–2 are dances with songs. */
export const EMOTE_PAGES: { name: string; icon: string }[] = [
  { name: 'Dances', icon: '💃' },
  { name: 'More Dances', icon: '🎶' },
  { name: 'Party Dances', icon: '🪩' },
  { name: 'Reactions', icon: '😄' },
  { name: 'Tricks', icon: '🎪' },
];
/**
 * Every emote. Dances (pages 0–1) have a song each and their bpm matches it
 * (src/audio/DanceMusic.ts) so the moves land on the beat; for the others bpm
 * is just the rhythm of the move. `fx` floats above your head now and then.
 */
export const SONG_PAGES = 3;
export const DANCES: { id: DanceId; name: string; icon: string; bpm: number; page: number; fx?: string }[] = [
  { id: 'wiggle', name: 'Booty Wiggle', icon: '🍑', bpm: 100, page: 0 },
  { id: 'spin', name: 'Pirouette', icon: '🌀', bpm: 120, page: 0 },
  { id: 'jacks', name: 'Jumping Jacks', icon: '🤸', bpm: 128, page: 0 },
  { id: 'breakdance', name: 'Windmill', icon: '🌪️', bpm: 100, page: 0 },
  { id: 'floss', name: 'The Floss', icon: '🦷', bpm: 124, page: 0 },
  { id: 'moonwalk', name: 'Moonwalk', icon: '🌙', bpm: 108, page: 0 },
  { id: 'roof', name: 'Raise the Roof', icon: '🙌', bpm: 92, page: 0 },
  { id: 'worm', name: 'The Worm', icon: '🐛', bpm: 96, page: 0 },
  { id: 'noodle', name: 'Noodle Arms', icon: '🍜', bpm: 112, page: 0 },
  { id: 'penguin', name: 'Penguin Waddle', icon: '🐧', bpm: 104, page: 0 },
  { id: 'robot', name: 'The Robot', icon: '🤖', bpm: 110, page: 1 },
  { id: 'chicken', name: 'Chicken Dance', icon: '🐔', bpm: 128, page: 1 },
  { id: 'headbang', name: 'Headbang', icon: '🤘', bpm: 140, page: 1 },
  { id: 'sprinkler', name: 'The Sprinkler', icon: '💦', bpm: 122, page: 1 },
  { id: 'hula', name: 'Hula', icon: '🌺', bpm: 92, page: 1 },
  { id: 'disco', name: 'Disco Point', icon: '🕺', bpm: 118, page: 1 },
  { id: 'jelly', name: 'Jelly Wobble', icon: '🍮', bpm: 96, page: 1 },
  { id: 'helicopter', name: 'Helicopter', icon: '🚁', bpm: 130, page: 1 },
  { id: 'sneaky', name: 'Sneaky Tiptoes', icon: '🤫', bpm: 88, page: 1 },
  { id: 'macarena', name: 'Macarena', icon: '🙆', bpm: 103, page: 2 },
  { id: 'ratdance', name: 'Rat Dance', icon: '🐀', bpm: 120, page: 2 },
  { id: 'runningman', name: 'Running Man', icon: '🏃', bpm: 118, page: 2 },
  { id: 'shuffle', name: 'Shuffle', icon: '👟', bpm: 128, page: 2 },
  { id: 'dab', name: 'Dab', icon: '😎', bpm: 140, page: 2 },
  { id: 'twist', name: 'The Twist', icon: '🌀', bpm: 152, page: 2 },
  { id: 'flail', name: 'Wacky Tube Ham', icon: '🎈', bpm: 126, page: 2 },
  { id: 'bellyflop', name: 'Belly Flop', icon: '🤽', bpm: 100, page: 2 },
  { id: 'kazotsky', name: 'Squat Kicks', icon: '🦵', bpm: 136, page: 2 },
  { id: 'pinky', name: 'Pinky Up', icon: '💅', bpm: 118, page: 1 },
  { id: 'wave', name: 'Wave', icon: '👋', bpm: 110, page: 3, fx: '👋' },
  { id: 'laugh', name: 'Laugh', icon: '😂', bpm: 150, page: 3, fx: '😂' },
  { id: 'cry', name: 'Cry', icon: '😭', bpm: 80, page: 3, fx: '💧' },
  { id: 'angry', name: 'Tantrum', icon: '😠', bpm: 132, page: 3, fx: '💢' },
  { id: 'clap', name: 'Clap', icon: '👏', bpm: 120, page: 3, fx: '👏' },
  { id: 'bow', name: 'Bow', icon: '🙇', bpm: 60, page: 3 },
  { id: 'shrug', name: 'Shrug', icon: '🤷', bpm: 90, page: 3, fx: '❓' },
  { id: 'love', name: 'Love', icon: '😍', bpm: 84, page: 3, fx: '💖' },
  { id: 'backflip', name: 'Backflip', icon: '🔄', bpm: 75, page: 4 },
  { id: 'sit', name: 'Sit & Chill', icon: '😌', bpm: 60, page: 4 },
  { id: 'sleep', name: 'Nap', icon: '💤', bpm: 40, page: 4, fx: '💤' },
  { id: 'flex', name: 'Flex', icon: '💪', bpm: 100, page: 4, fx: '💪' },
  { id: 'salute', name: 'Salute', icon: '🫡', bpm: 80, page: 4 },
  { id: 'playdead', name: 'Play Dead', icon: '😵', bpm: 70, page: 4, fx: '💫' },
  { id: 'meditate', name: 'Meditate', icon: '🧘', bpm: 50, page: 4, fx: '✨' },
  { id: 'cheer', name: 'Cheer', icon: '🎉', bpm: 140, page: 4, fx: '🎉' },
];

/** Everything the model needs to animate. Shared by the local player and remote peers. */
export interface HamsterAnimState {
  speed: number;
  grounded: boolean;
  cheekFill: number; // 0..1
  activity: Activity;
  held: HeldKind | null;
  /** 0..1 progress through the current eat (food shrinks as it's eaten). */
  eatProgress: number;
  dizzy: boolean;
  glow: number; // 0..1
}

export const IDLE_STATE: HamsterAnimState = {
  speed: 0, grounded: true, cheekFill: 0, activity: 'idle', held: null, eatProgress: 0, dizzy: false, glow: 0,
};

const FUR_SHELLS = 18;

// ---------------------------------------------------------------------------
// Body shape (+Z forward, feet at y=0)
// ---------------------------------------------------------------------------

const HEAD_C = new THREE.Vector3(0, 0.235, 0.2);
const MUZZLE_C = new THREE.Vector3(0, 0.195, 0.295);
const NECK = new THREE.Vector3(0, 0.22, 0.1);
/** Sit-up pivot at the haunches. */
const PIVOT = new THREE.Vector3(0, 0.06, -0.13);

function hamsterSDF(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  let d = sdEllipsoid(x, y, z, 0, 0.185, -0.03, 0.2, 0.165, 0.245);
  d = smin(d, sdEllipsoid(ax, y, z, 0.085, 0.13, -0.12, 0.115, 0.11, 0.13), 0.07);
  d = smin(d, sdEllipsoid(x, y, z, 0, 0.165, 0.11, 0.155, 0.14, 0.13), 0.06);
  d = smin(d, sdEllipsoid(x, y, z, HEAD_C.x, HEAD_C.y, HEAD_C.z, 0.13, 0.12, 0.135), 0.07);
  d = smin(d, sdEllipsoid(x, y, z, MUZZLE_C.x, MUZZLE_C.y, MUZZLE_C.z, 0.068, 0.058, 0.07), 0.05);
  d = smin(d, sdEllipsoid(ax, y, z, 0.078, 0.185, 0.24, 0.066, 0.06, 0.066), 0.04);
  return Math.max(d, 0.025 - y);
}

function surfacePoint(from: THREE.Vector3, dir: THREE.Vector3): THREE.Vector3 {
  const d = dir.clone().normalize();
  const p = from.clone();
  for (let t = 0; t < 0.5; t += 0.002) {
    p.copy(from).addScaledVector(d, t);
    if (hamsterSDF(p.x, p.y, p.z) > 0) break;
  }
  return p;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

let cachedGeometry: THREE.BufferGeometry | null = null;

function buildBodyGeometry(): THREE.BufferGeometry {
  if (cachedGeometry) return cachedGeometry;
  const geo = surfaceNets(hamsterSDF, new THREE.Vector3(-0.26, 0.0, -0.33), new THREE.Vector3(0.26, 0.42, 0.4), 0.0085);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  const n = pos.count;
  const coat = new Float32Array(n * 3);
  const furLen = new Float32Array(n);
  const skinIndex = new Uint16Array(n * 4);
  const skinWeight = new Float32Array(n * 4);
  const cheekDelta = new Float32Array(n * 3);
  const cheekL = new THREE.Vector3(-0.1, 0.175, 0.24);
  const cheekR = new THREE.Vector3(0.1, 0.175, 0.24);
  const p = new THREE.Vector3();

  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(pos, i);
    const ny = nor.getY(i);
    let white = smooth(0.0, -0.5, ny);
    white = Math.max(white, smooth(0.075, 0.03, p.distanceTo(MUZZLE_C) - 0.02));
    white = Math.max(white, smooth(0.19, 0.15, p.y) * smooth(0.12, 0.22, p.z));
    white = Math.max(white, smooth(0.15, 0.1, p.y) * smooth(-0.05, 0.1, p.z));
    const saddle = smooth(0.55, 0.95, ny) * smooth(0.12, -0.05, p.z) * 0.55;
    const face = smooth(0.12, 0.2, p.z);
    coat[i * 3] = Math.min(1, white); coat[i * 3 + 1] = saddle; coat[i * 3 + 2] = face;

    const faceF = smooth(0.24, 0.31, p.z);
    furLen[i] = THREE.MathUtils.lerp(0.027, 0.009, faceF) * (white > 0.5 && faceF < 0.5 ? 0.8 : 1);

    const wHead = smooth(0.07, 0.17, p.z) * smooth(0.12, 0.17, p.y + p.z * 0.4);
    skinIndex[i * 4] = 0; skinIndex[i * 4 + 1] = 1;
    skinWeight[i * 4] = 1 - wHead; skinWeight[i * 4 + 1] = wHead;

    const s = 0.07;
    const bump = Math.exp(-p.distanceToSquared(cheekL) / (s * s)) + Math.exp(-p.distanceToSquared(cheekR) / (s * s));
    const k = bump * 0.085 * smooth(0.02, 0.06, Math.abs(p.x)) * smooth(0.235, 0.2, p.y);
    cheekDelta[i * 3] = nor.getX(i) * k + Math.sign(p.x) * k * 0.4;
    cheekDelta[i * 3 + 1] = nor.getY(i) * k - k * 0.2;
    cheekDelta[i * 3 + 2] = nor.getZ(i) * k;
  }
  geo.setAttribute('coat', new THREE.BufferAttribute(coat, 3));
  geo.setAttribute('furLen', new THREE.BufferAttribute(furLen, 1));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  geo.morphAttributes.position = [new THREE.BufferAttribute(cheekDelta, 3)];
  geo.morphTargetsRelative = true;
  geo.computeBoundingSphere();
  geo.boundingSphere!.radius += 0.18;
  cachedGeometry = geo;
  return geo;
}

const skin = (color: number, sheen = 0.8) =>
  new THREE.MeshPhysicalMaterial({ color, roughness: 0.6, sheen, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffc0c0) });

const EYE_COLORS = { black: [0x050403, 0x000000], ruby: [0x7a0c1c, 0x300008], garnet: [0x2e0a0e, 0x0a0002] } as const;

// ---------------------------------------------------------------------------

interface Paw { obj: THREE.Group; rest: THREE.Vector3; phase: number; side: number }

/** A furry, rigged, posable hamster (+Z forward, origin at the feet). */
export class HamsterModel {
  /** Set by the creatures module so held crickets can reuse the cricket model. */
  static cricketFactory: (() => THREE.Object3D) | undefined;

  readonly root = new THREE.Group();
  private readonly scaler = new THREE.Group();
  private readonly pivot = new THREE.Group();
  private readonly bodyBone = new THREE.Bone();
  private readonly headBone = new THREE.Bone();
  private readonly shells: THREE.SkinnedMesh[] = [];
  private readonly fur: FurUniforms = createFurUniforms();
  private readonly frontPaws: Paw[] = [];
  private readonly hindPaws: Paw[] = [];
  private readonly eyes: THREE.Mesh[] = [];
  private readonly eyeMat: THREE.MeshPhysicalMaterial;
  private readonly ears: THREE.Object3D[] = [];
  private readonly nose: THREE.Mesh;
  private readonly whiskers: THREE.Object3D[] = [];
  private readonly accessorySlot = new THREE.Group();
  private readonly hatSlot = new THREE.Group();
  private harness!: THREE.Object3D;
  /** Dancer build: noodle arms and legs (0,1 front in pivot space; 2,3 hind in scaler space). */
  private readonly limbs: THREE.Mesh[] = [];
  private readonly limbMat = new THREE.MeshStandardMaterial({ color: 0xc9853f, roughness: 1 });
  private readonly neckSlot = new THREE.Group();
  private readonly pawHold = new THREE.Group();
  private readonly mouthHold = new THREE.Group();
  private readonly heldMeshes = new Map<HeldKind, THREE.Object3D>();
  private readonly glowLight = new THREE.PointLight(0x5fffd8, 0, 3.5, 1.5);
  /** Back harness for on-foot weapons; `weaponAim` yaws/pitches toward the crosshair. */
  private readonly backMount = new THREE.Group();
  private readonly weaponAim = new THREE.Group();
  private readonly weaponMeshes = new Map<FootWeaponId, THREE.Group>();
  private weapon: FootWeaponId | null = null;
  private weaponKickT = 0;
  private aimYaw = 0;
  private aimPitch = 0;
  private appearance: HamsterAppearance = { ...DEFAULT_APPEARANCE };

  // animation state
  private phase = 0;
  private time = Math.random() * 10;
  private cheek = 0;
  private headTilt = 0;
  private blinkTimer = 2;
  private chewPhase = 0;
  private earTwitch = 0;
  private readonly pose = { sit: 0, paws: 0, chest: 0, dig: 0, groom: 0, glide: 0, curl: 0, drink: 0 };
  private impulse: { kind: Impulse; t: number } | null = null;
  /** Current emote dance (t = seconds into it), set by the game. */
  dance: { id: DanceId; t: number } | null = null;
  /** 0..1 blend in/out of dancing. */
  private danceMix = 0;
  /** How shut the eyes are for the current emote (0 open, 1 closed). */
  private danceEyes = 0;
  private lastDance: DanceId = 'wiggle';

  constructor(appearance: HamsterAppearance = DEFAULT_APPEARANCE) {
    const geo = buildBodyGeometry();

    this.root.add(this.scaler);
    this.scaler.add(this.pivot);
    this.pivot.position.copy(PIVOT);
    this.pivot.add(this.bodyBone);
    this.bodyBone.position.copy(PIVOT).negate();
    this.bodyBone.add(this.headBone);
    this.headBone.position.copy(NECK);
    this.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton([this.bodyBone, this.headBone]);

    for (let s = 0; s < FUR_SHELLS; s++) {
      const mesh = new THREE.SkinnedMesh(geo, makeFurMaterial(s / (FUR_SHELLS - 1), this.fur));
      mesh.bind(skeleton);
      mesh.castShadow = s === 0;
      mesh.receiveShadow = true;
      mesh.renderOrder = s;
      // Posing moves vertices far from the bind-pose bounds; a lone hamster is cheap to never cull.
      mesh.frustumCulled = false;
      if (s > 0) mesh.userData.noAO = true;
      this.scaler.add(mesh);
      this.shells.push(mesh);
    }

    const headLocal = (p: THREE.Vector3) => p.clone().sub(NECK);

    // Eyes
    this.eyeMat = new THREE.MeshPhysicalMaterial({ color: 0x050403, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.02 });
    const eyeGeo = new THREE.SphereGeometry(0.03, 24, 16);
    for (const s of [-1, 1]) {
      const dir = new THREE.Vector3(0.62 * s, 0.38, 0.72);
      const eye = new THREE.Mesh(eyeGeo, this.eyeMat);
      eye.position.copy(headLocal(surfacePoint(HEAD_C, dir))).addScaledVector(dir.normalize(), -0.012);
      eye.scale.set(1, 1, 0.8);
      eye.castShadow = true;
      this.headBone.add(eye);
      this.eyes.push(eye);
    }

    // Ears
    const earOuter = skin(0x8c5f4a, 0.6);
    const earInner = skin(0xe9a1a0, 1);
    const earGeo = new THREE.SphereGeometry(1, 24, 16);
    for (const s of [-1, 1]) {
      const ear = new THREE.Group();
      ear.position.copy(headLocal(surfacePoint(HEAD_C, new THREE.Vector3(0.55 * s, 0.82, -0.15)))).add(new THREE.Vector3(0, 0.012, 0));
      ear.rotation.set(-0.25, 0.5 * s, 0.45 * s);
      const outer = new THREE.Mesh(earGeo, earOuter);
      outer.scale.set(0.044, 0.05, 0.014);
      outer.castShadow = true;
      const inner = new THREE.Mesh(earGeo, earInner);
      inner.scale.set(0.033, 0.038, 0.009);
      inner.position.z = 0.007;
      ear.add(outer, inner);
      this.headBone.add(ear);
      this.ears.push(ear);
    }

    // Nose
    this.nose = new THREE.Mesh(
      new THREE.SphereGeometry(1, 20, 14),
      new THREE.MeshPhysicalMaterial({ color: 0xe07e8c, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    );
    this.nose.scale.set(0.02, 0.014, 0.013);
    this.nose.position.copy(headLocal(surfacePoint(MUZZLE_C, new THREE.Vector3(0, 0.25, 1))));
    this.headBone.add(this.nose);

    // Whiskers
    const whiskerMat = new THREE.MeshStandardMaterial({ color: 0xe8ded2, roughness: 0.35, transparent: true, opacity: 0.75 });
    for (const s of [-1, 1]) {
      const group = new THREE.Group();
      group.position.copy(headLocal(surfacePoint(MUZZLE_C, new THREE.Vector3(0.55 * s, 0.05, 0.85))));
      for (let k = 0; k < 5; k++) {
        const ang = -0.35 + k * 0.17;
        const len = 0.1 + Math.random() * 0.04;
        const curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(s * len * 0.55, Math.sin(ang) * len * 0.4 + 0.01, -len * 0.05),
          new THREE.Vector3(s * len, Math.sin(ang) * len - 0.015, -len * 0.35),
        );
        const w = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.0007, 4, false), whiskerMat);
        w.userData.noAO = true;
        group.add(w);
      }
      this.headBone.add(group);
      this.whiskers.push(group);
    }

    // Paws: front paws ride the pivot (they lift when sitting up), hind paws stay planted.
    const pawMat = skin(0xeab0a8);
    const pawGeo = new THREE.SphereGeometry(1, 16, 12);
    const makePaw = (front: boolean) => {
      const g = new THREE.Group();
      const palm = new THREE.Mesh(pawGeo, pawMat);
      palm.scale.set(0.024, 0.012, front ? 0.024 : 0.034);
      palm.castShadow = true;
      g.add(palm);
      for (let t = 0; t < 4; t++) {
        const toe = new THREE.Mesh(pawGeo, pawMat);
        toe.scale.setScalar(0.007);
        toe.position.set((t - 1.5) * 0.011, -0.002, (front ? 0.022 : 0.032) + Math.cos((t - 1.5) * 0.6) * 0.004);
        g.add(toe);
      }
      return g;
    };
    for (const s of [1, -1]) {
      const fp = makePaw(true);
      const rest = new THREE.Vector3(0.075 * s, 0.018, 0.17).sub(PIVOT);
      fp.position.copy(rest);
      this.pivot.add(fp);
      this.frontPaws.push({ obj: fp, rest, phase: s > 0 ? 0 : Math.PI, side: s });
      const hp = makePaw(false);
      const hrest = new THREE.Vector3(0.11 * s, 0.018, -0.14);
      hp.position.copy(hrest);
      this.scaler.add(hp);
      this.hindPaws.push({ obj: hp, rest: hrest, phase: s > 0 ? Math.PI : 0, side: s });
    }

    // Tail nub
    const tail = new THREE.Mesh(pawGeo, skin(0xd9a58a, 0.4));
    tail.scale.set(0.02, 0.018, 0.026);
    tail.position.set(0, 0.11, -0.29);
    this.bodyBone.add(tail);

    // Attachment points
    this.headBone.add(this.accessorySlot);
    this.bodyBone.add(this.neckSlot);
    this.pivot.add(this.pawHold);
    this.pawHold.position.set(0, 0.02, 0.44);
    this.headBone.add(this.mouthHold);
    this.mouthHold.position.copy(headLocal(MUZZLE_C)).add(new THREE.Vector3(0, -0.04, 0.05));
    this.bodyBone.add(this.backMount);
    this.backMount.position.set(0, 0.305, -0.05);
    this.harness = makeHarness();
    this.backMount.add(this.harness, this.weaponAim);
    this.headBone.add(this.hatSlot);
    this.hatSlot.position.set(0, 0.128, 0.085);
    this.hatSlot.rotation.x = -0.18;
    // Limbs for the dancer build (hidden on the classic round hamster)
    const limbGeo = new THREE.CylinderGeometry(0.017, 0.014, 1, 10, 1, true);
    limbGeo.translate(0, 0.5, 0);
    for (let i = 0; i < 4; i++) {
      const l = new THREE.Mesh(limbGeo, this.limbMat);
      l.castShadow = true;
      l.visible = false;
      (i < 2 ? this.pivot : this.scaler).add(l);
      this.limbs.push(l);
    }
    this.weaponAim.position.y = 0.018;
    this.backMount.visible = false;
    this.bodyBone.add(this.glowLight);
    this.glowLight.position.set(0, 0.35, 0);

    this.setAppearance(appearance);
  }

  // ---------------------------------------------------------------------------
  // Appearance
  // ---------------------------------------------------------------------------

  setAppearance(a: HamsterAppearance): void {
    this.appearance = { ...a };
    this.fur.uFur.value.setHex(a.fur);
    this.fur.uBelly.value.setHex(a.belly);
    this.fur.uPatch.value.setHex(a.patch);
    this.fur.uPattern.value = PATTERN_INDEX[a.pattern];
    this.fur.uFurScale.value = a.furLength === 'long' ? 2.1 : 1;
    const [eye, glow] = EYE_COLORS[a.eyes];
    this.eyeMat.color.setHex(eye);
    this.eyeMat.emissive.setHex(glow);
    const s = { dwarf: [0.82, 0.82, 0.82], standard: [1, 1, 1], chonky: [1.15, 1.04, 1.08] }[a.size];
    const dancer = a.build === 'dancer';
    // The dancer is taller and slimmer, with long arms and legs and bigger paws
    this.scaler.scale.set(s[0] * (dancer ? 0.9 : 1), s[1] * (dancer ? 1.1 : 1), s[2] * (dancer ? 0.94 : 1));
    for (const p of [...this.frontPaws, ...this.hindPaws]) p.obj.scale.setScalar(dancer ? 1.35 : 1);
    this.limbs.forEach((l) => (l.visible = dancer));
    this.limbMat.color.setHex(a.fur).lerp(new THREE.Color(a.belly), 0.25);
    this.buildAccessory(a);
    this.buildHat(a);
    this.mountWeapon(a);
    for (const [id, m] of this.weaponMeshes) this.lookGun(id, m);
  }

  getAppearance(): HamsterAppearance {
    return { ...this.appearance };
  }

  private buildAccessory(a: HamsterAppearance): void {
    for (const slot of [this.accessorySlot, this.neckSlot]) {
      slot.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          (m.material as THREE.Material).dispose();
        }
      });
      slot.clear();
    }
    for (const id of a.accessories) this.addAccessory(a, id);
  }

  /** One accessory (you can wear any number of them at once). */
  private addAccessory(a: HamsterAppearance, id: Accessory): void {
    const hex = accessoryColorOf(a, id);
    const color = new THREE.Color(hex);
    const add = (slot: THREE.Group, mesh: THREE.Mesh) => {
      mesh.castShadow = true;
      slot.add(mesh);
      return mesh;
    };
    const fluff = a.furLength === 'long' ? 0.02 : 0;
    switch (id) {
      case 'acorn': {
        const pts = [new THREE.Vector2(0, 0.05), new THREE.Vector2(0.035, 0.048), new THREE.Vector2(0.065, 0.032),
          new THREE.Vector2(0.08, 0.008), new THREE.Vector2(0.082, -0.004), new THREE.Vector2(0.074, -0.006)];
        const g = new THREE.LatheGeometry(pts, 36);
        const p = g.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < p.count; i++) {
          const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
          const ang = Math.atan2(z, x);
          const bump = 1 + 0.06 * Math.max(0, Math.sin(ang * 18 + y * 140)) * Math.max(0, Math.sin(ang * 18 - y * 140));
          p.setXYZ(i, x * bump, y, z * bump);
        }
        g.computeVertexNormals();
        const cap = add(this.accessorySlot, new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x7a5530, roughness: 0.9, side: THREE.DoubleSide })));
        cap.position.set(0, 0.13 + fluff, 0.07);
        cap.userData.acorn = true;
        cap.rotation.set(-0.25, 0, 0.12);
        const stem = add(this.accessorySlot, new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.009, 0.04, 8), new THREE.MeshStandardMaterial({ color: 0x5a3d22 })));
        stem.position.set(0.005, 0.195 + fluff, 0.06);
        stem.userData.acorn = true;
        stem.rotation.z = -0.3;
        break;
      }
      case 'bow': {
        const mat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, sheen: 1, sheenColor: new THREE.Color(0xffffff) });
        for (const s of [-1, 1]) {
          const lobe = add(this.accessorySlot, new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.07, 16), mat));
          lobe.position.set(0.035 * s, 0.165 + fluff, 0.05);
          lobe.rotation.set(0, 0, (Math.PI / 2) * s);
          lobe.scale.set(1, 1, 0.45);
        }
        const knot = add(this.accessorySlot, new THREE.Mesh(new THREE.SphereGeometry(0.016, 12, 8), mat.clone()));
        knot.position.set(0, 0.165 + fluff, 0.05);
        break;
      }
      case 'daisy': {
        const petalMat = new THREE.MeshStandardMaterial({ color: 0xfbfbf6, roughness: 0.6, side: THREE.DoubleSide });
        const flower = new THREE.Group();
        for (let k = 0; k < 14; k++) {
          const petal = new THREE.Mesh(new THREE.PlaneGeometry(0.018, 0.06), petalMat);
          const ang = (k / 14) * Math.PI * 2;
          petal.position.set(Math.cos(ang) * 0.035, Math.sin(ang) * 0.035, 0);
          petal.rotation.z = ang - Math.PI / 2;
          petal.castShadow = true;
          flower.add(petal);
        }
        const center = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 8), new THREE.MeshStandardMaterial({ color: 0xf2b51c, roughness: 0.8 }));
        center.scale.z = 0.5;
        flower.add(center);
        flower.position.set(0.085, 0.115 + fluff, 0.0);
        flower.rotation.set(-0.3, 0.9, 0.2);
        this.accessorySlot.add(flower);
        break;
      }
      case 'scarf': {
        const g = new THREE.TorusGeometry(0.15 + fluff, 0.034, 12, 48);
        const p = g.attributes.position as THREE.BufferAttribute;
        const colors = new Float32Array(p.count * 3);
        const stripe = new THREE.Color(0xf6efe2);
        for (let i = 0; i < p.count; i++) {
          const ang = Math.atan2(p.getY(i), p.getX(i));
          const c = Math.sin(ang * 9) > 0.55 ? stripe : color;
          colors.set([c.r, c.g, c.b], i * 3);
        }
        g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        const ring = add(this.neckSlot, new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.95, sheen: 1, sheenColor: new THREE.Color(0xffffff) })));
        ring.position.set(0, 0.2, 0.075);
        ring.rotation.x = -0.55;
        ring.scale.set(1.05, 0.85, 1);
        const tail = add(this.neckSlot, new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.11, 0.018), new THREE.MeshPhysicalMaterial({ color, roughness: 0.95, sheen: 1 })));
        tail.position.set(0.12, 0.13, 0.2);
        tail.rotation.set(0.3, 0.3, 0.25);
        break;
      }
      case 'glasses':
        this.accessorySlot.add(makeGlasses(hex, this.eyes.map((e) => e.position)));
        break;
      case 'headphones':
        this.accessorySlot.add(makeHeadphones(hex, HEAD_C.clone().sub(NECK)));
        break;
      // 👗 From the closet
      case 'shades':
        this.accessorySlot.add(makeVisor(hex, this.eyes.map((e) => e.position)));
        break;
      case 'hearts':
        this.accessorySlot.add(makeHeartGlasses(hex, this.eyes.map((e) => e.position)));
        break;
      case 'monocle':
        this.accessorySlot.add(makeMonocle(this.eyes.map((e) => e.position)));
        break;
      case 'pearls':
        this.neckSlot.add(makePearls(fluff));
        break;
      case 'wings':
        this.neckSlot.add(makeWings(0xbfe8ff));
        break;
      case 'bowtie': {
        const b = makeBowtie(hex);
        b.position.set(0, 0.125, 0.262 + fluff);
        b.rotation.x = -0.3;
        this.neckSlot.add(b);
        break;
      }
      case 'chain':
        this.neckSlot.add(makeChain(hex, fluff));
        break;
      case 'cape':
        this.neckSlot.add(makeCape(hex, fluff));
        break;
      case 'lights':
        this.neckSlot.add(makeTangledLights(fluff));
        break;
      case 'jingle':
        this.neckSlot.add(makeJingleCollar(hex, fluff));
        break;
      case 'candycane':
        this.neckSlot.add(makeCandyCane(fluff));
        break;
      case 'rudolph': {
        // A big shiny red nose that glows (it pulses gently)
        const m = new THREE.MeshPhysicalMaterial({ color: 0xff2418, emissive: 0xff1a0a, emissiveIntensity: 1.2, roughness: 0.15, clearcoat: 1 });
        m.userData.twinkle = 0;
        m.userData.slow = true;
        const nose = add(this.accessorySlot, new THREE.Mesh(new THREE.SphereGeometry(0.024, 18, 14), m));
        nose.position.copy(this.nose.position).add(new THREE.Vector3(0, 0.004, 0.012));
        break;
      }
      case 'none':
        break;
    }
  }

  private buildHat(a: HamsterAppearance): void {
    this.hatSlot.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    });
    this.hatSlot.clear();
    this.hatSlot.position.y = 0.128 + (a.furLength === 'long' ? 0.018 : 0);
    // The acorn cap is a hat of its own, so a real hat replaces it (everything else stays on)
    const hideAcorn = a.hat !== 'none';
    this.accessorySlot.traverse((o) => { if (o.userData.acorn) o.visible = !hideAcorn; });
    if (a.hat !== 'none') this.hatSlot.add(makeHat(a.hat, a.hatColor));
  }

  /** Move the weapon mount to wherever this hamster likes to carry it. */
  private mountWeapon(a: HamsterAppearance): void {
    const bm = this.backMount;
    bm.removeFromParent();
    this.harness.visible = a.grip === 'back';
    bm.rotation.set(0, 0, 0);
    bm.scale.setScalar(1);
    switch (a.grip) {
      case 'back': this.bodyBone.add(bm); bm.position.set(0, 0.305, -0.05); break;
      case 'shoulder': this.bodyBone.add(bm); bm.position.set(0.19, 0.24, 0.04); bm.scale.setScalar(0.85); break;
      case 'paws': this.pivot.add(bm); bm.position.set(0, 0.05, 0.38); bm.scale.setScalar(0.8); break;
      case 'head': {
        this.headBone.add(bm);
        bm.position.set(0, 0.13 + (a.furLength === 'long' ? 0.018 : 0) + HAT_HEIGHT[a.hat], 0.08);
        bm.scale.setScalar(0.75);
        break;
      }
    }
  }

  /** Dancer limbs, longer reach, holding the gun in the paws, and hat wiggles. Runs after the dance pose. */
  private jingleSpeed = 0;

  private applyBuildAndGrip(dt: number, glide: number): void {
    const a = this.appearance;
    const m = this.danceMix;
    // Paw grip: both paws on the gun (when not dancing or gliding)
    if (this.weapon && a.grip === 'paws') {
      const w = (1 - m) * (1 - glide);
      for (const p of this.frontPaws) {
        p.obj.position.lerp(new THREE.Vector3(0.045 * p.side, 0.035, 0.37 + (p.side > 0 ? 0.03 : -0.02)), w);
        p.obj.rotation.x += (-1.3 - p.obj.rotation.x) * w;
      }
      this.backMount.visible = m < 0.5;
    } else this.backMount.visible = !!this.weapon;
    if (a.build === 'dancer') {
      const tmp = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      const reach = 1 + 0.45 * m; // long arms come out for the moves
      this.frontPaws.forEach((p, i) => {
        const sh = new THREE.Vector3(0.085 * p.side, 0.14, 0.13).sub(PIVOT);
        if (reach > 1) p.obj.position.sub(sh).multiplyScalar(reach).add(sh);
        this.placeLimb(this.limbs[i], sh, p.obj.position, tmp, up);
      });
      this.hindPaws.forEach((p, i) => {
        const hip = new THREE.Vector3(0.1 * p.side, 0.1, -0.1);
        this.placeLimb(this.limbs[2 + i], hip, p.obj.position, tmp, up);
      });
    }
    // Fairy wings flutter
    this.neckSlot.traverse((o) => {
      if (o.userData.flutter) o.rotation.y = o.userData.flutter * (-0.5 - Math.abs(Math.sin(this.time * 9)) * 0.45);
    });
    // Hats: spin the propeller, bob the halo
    this.hatSlot.traverse((o) => {
      if (o.userData.spin) o.rotation.y += o.userData.spin * dt;
      if (o.userData.bob) o.position.y = 0.075 + Math.sin(this.time * 2.5) * 0.008;
    });
    // Christmas: twinkling lights, a glowing nose, a jingling bell
    for (const slot of [this.neckSlot, this.accessorySlot]) slot.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.userData?.twinkle !== undefined) {
        const ph = m.userData.twinkle as number;
        m.emissiveIntensity = m.userData.slow ? 0.9 + Math.sin(this.time * 2.2) * 0.5 : Math.sin(this.time * 2.6 + ph) > -0.2 ? 1.6 : 0.15;
      }
      if (o.userData.jingle) o.rotation.z = Math.sin(this.time * 9) * 0.25 * Math.min(1, this.jingleSpeed);
    });
  }

  private placeLimb(l: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3, tmp: THREE.Vector3, up: THREE.Vector3): void {
    tmp.copy(to).sub(from);
    const len = tmp.length();
    l.position.copy(from);
    l.quaternion.setFromUnitVectors(up, tmp.divideScalar(Math.max(1e-4, len)));
    l.scale.set(1, len, 1);
  }

  /** Render every Nth fur shell (1 = full quality). */
  setFurDetail(step: number): void {
    this.shells.forEach((m, i) => (m.visible = i === 0 || i % step === 0 || i === this.shells.length - 1));
  }

  trigger(kind: Impulse): void {
    this.impulse = { kind, t: 0 };
    const at = this.root.position.clone().setY(this.root.position.y + 0.2);
    if (kind === 'sneeze') audio.play('sneeze', { at });
    else if (kind === 'startle') audio.play('squeak', { at });
    else if (kind === 'gulp') audio.play('gulp', { at, vol: 0.7 });
    else if (kind === 'pounce') audio.play('jump', { at, pitch: 0.8 });
  }

  private heldMesh(kind: HeldKind): THREE.Object3D {
    let m = this.heldMeshes.get(kind);
    if (!m) {
      m = makeItemMesh(kind, HamsterModel.cricketFactory);
      if (kind === 'dandelion') this.mouthHold.add(m);
      else this.pawHold.add(m);
      this.heldMeshes.set(kind, m);
    }
    return m;
  }

  // ---------------------------------------------------------------------------
  // Animation
  // ---------------------------------------------------------------------------

  /** Strap a weapon on (or take it off with null). */
  setWeapon(id: FootWeaponId | null): void {
    if (id === this.weapon) return;
    this.weapon = id;
    this.backMount.visible = !!id;
    if (id && !this.weaponMeshes.has(id)) {
      const m = makeFootWeaponMesh(id);
      this.lookGun(id, m);
      this.weaponAim.add(m);
      this.weaponMeshes.set(id, m);
    }
    for (const [k, m] of this.weaponMeshes) m.visible = k === id;
  }

  private readonly gilded = new Set<FootWeaponId>();
  /** Golden (legendary) version of a weapon. */
  gildWeapon(id: FootWeaponId): void {
    if (this.gilded.has(id)) return;
    this.gilded.add(id);
    let m = this.weaponMeshes.get(id);
    if (!m) {
      m = makeFootWeaponMesh(id);
      m.visible = this.weapon === id;
      this.weaponAim.add(m);
      this.weaponMeshes.set(id, m);
    }
    this.lookGun(id, m);
  }

  /** Forget which weapons are golden (the customize preview uses this). */
  ungildAll(): void {
    this.gilded.clear();
    for (const [id, m] of this.weaponMeshes) this.lookGun(id, m);
  }

  /** Dress a weapon: golden if it's legendary (and you want gold shown), else its paint job. */
  private lookGun(id: FootWeaponId, m: THREE.Object3D): void {
    const look = gunLookFor(this.appearance, id);
    if (this.gilded.has(id) && this.appearance.showGold) {
      paintGun(m, 'stock', look.colors); // back to the stock parts, then gild those
      gild(m);
    } else paintGun(m, look.skin, look.colors);
  }

  /** Aim relative to the body: yaw (radians, clamped to the sides) and pitch. */
  aimWeapon(relYaw: number, pitch: number, free = false): void {
    // `free`: a turret-style mount that can swivel all the way round and point straight down
    this.aimYaw = free ? relYaw : Math.max(-1.4, Math.min(1.4, relYaw));
    this.aimPitch = free ? Math.max(-1.5, Math.min(1.3, pitch)) : Math.max(-0.5, Math.min(0.9, pitch));
  }

  weaponKick(): void {
    this.weaponKickT = 1;
  }

  /** Fraction of ammo left, for weapons that show it (squirt-bottle water level). */
  setWeaponAmmo(frac: number): void {
    const water = this.weapon && this.weaponMeshes.get(this.weapon)?.userData.water as THREE.Object3D | undefined;
    if (water) {
      water.scale.set(1, Math.max(0.05, frac), 1);
      water.visible = frac > 0.01;
    }
  }

  weaponMuzzle(out: THREE.Vector3): THREE.Vector3 {
    const m = this.weapon ? (this.weaponMeshes.get(this.weapon)!.userData.muzzle as THREE.Object3D) : this.backMount;
    this.root.updateMatrixWorld(true);
    return m.getWorldPosition(out);
  }

  update(dt: number, s: HamsterAnimState): void {
    dt = Math.min(0.1, Math.max(0, dt || 0)); // timers can report odd first-frame deltas
    const k = (rate: number) => 1 - Math.exp(-rate * dt);
    this.time += dt;
    const t = this.time;
    const act = s.activity;
    const moving = Math.min(s.speed / 2.2, 1.6);

    // --- Blend pose weights toward the current activity ---
    const target = {
      sit: act === 'eat' || act === 'groom' || act === 'alert' ? 1 : act === 'drink' ? 0.35 : 0,
      paws: act === 'eat' ? 1 : 0,
      chest: act === 'alert' ? 1 : 0,
      dig: act === 'dig' ? 1 : 0,
      groom: act === 'groom' ? 1 : 0,
      glide: act === 'glide' ? 1 : 0,
      curl: act === 'sleep' ? 1 : 0,
      drink: act === 'drink' ? 1 : 0,
    };
    for (const key of Object.keys(this.pose) as (keyof typeof this.pose)[]) {
      this.pose[key] += (target[key] - this.pose[key]) * k(key === 'curl' ? 3 : 9);
    }
    const P = this.pose;

    // --- Impulses (one-shot gestures) ---
    let imp = { headX: 0, squash: 0, hop: 0, earsBack: 0 };
    if (this.impulse) {
      this.impulse.t += dt;
      const it = this.impulse.t;
      const arc = (dur: number) => Math.sin(Math.min(1, it / dur) * Math.PI);
      switch (this.impulse.kind) {
        case 'sneeze': {
          const wind = smooth(0, 0.25, it) * (1 - smooth(0.25, 0.3, it));
          const burst = smooth(0.25, 0.3, it) * (1 - smooth(0.3, 0.55, it));
          imp = { headX: -wind * 0.35 + burst * 0.55, squash: burst * 0.12, hop: burst * 0.02, earsBack: burst };
          if (it > 0.6) this.impulse = null;
          break;
        }
        case 'gulp':
          imp.headX = arc(0.25) * 0.35;
          if (it > 0.25) this.impulse = null;
          break;
        case 'startle':
          imp = { headX: -0.2, squash: -0.08 * arc(0.35), hop: arc(0.35) * 0.06, earsBack: 1 };
          if (it > 0.4) this.impulse = null;
          break;
        case 'pounce':
          imp = { headX: 0.3 * arc(0.3), squash: 0.1 * arc(0.3), hop: 0, earsBack: 0.5 };
          if (it > 0.3) this.impulse = null;
          break;
      }
    }

    // --- Gait ---
    this.phase += dt * (7 + s.speed * 6) * (moving > 0.05 ? 1 : 0);
    const stride = s.grounded && act !== 'glide' ? Math.min(moving, 1) * (1 - P.sit) : 0;

    // --- Body ---
    const breathe = Math.sin(t * (act === 'sleep' ? 2.2 : 4.5)) * (act === 'sleep' ? 0.03 : 0.012);
    const bob = Math.abs(Math.sin(this.phase)) * 0.022 * stride;
    const dizzyRoll = s.dizzy ? Math.sin(t * 2.6) * 0.14 : 0;
    this.pivot.rotation.set(-P.sit * 0.95 + P.dig * 0.3, 0, dizzyRoll);
    this.pivot.position.set(PIVOT.x, PIVOT.y + bob + P.sit * 0.015 + imp.hop - P.curl * 0.02, PIVOT.z);
    this.bodyBone.scale.set(
      1 + breathe + P.curl * 0.06 + imp.squash + P.glide * 0.1,
      1 + breathe * 0.6 - P.curl * 0.14 - imp.squash - P.glide * 0.12,
      1 - P.curl * 0.08 + P.glide * 0.05,
    );

    // --- Head ---
    const tilt = P.drink * -0.5 + P.curl * 0.4 + P.sit * 0.62 - P.chest * 0.2 + P.dig * 0.35 + Math.sin(this.phase * 2) * 0.05 * stride + imp.headX;
    this.headTilt += (tilt - this.headTilt) * k(12);
    this.headBone.rotation.x = this.headTilt + (P.groom > 0.5 ? Math.sin(t * 9) * 0.06 : 0);
    this.headBone.rotation.y = act === 'idle' || act === 'alert' ? Math.sin(t * (act === 'alert' ? 1.6 : 0.7)) * (act === 'alert' ? 0.45 : 0.15) : 0;
    this.headBone.rotation.z = s.dizzy ? Math.sin(t * 3.1 + 1) * 0.12 : 0;

    // --- Front paws: walk / eat at mouth / chest / groom / dig / glide ---
    const mouth = new THREE.Vector3(), chest = new THREE.Vector3(), groom = new THREE.Vector3();
    for (const paw of this.frontPaws) {
      const sw = Math.sin(this.phase + paw.phase);
      const pos = paw.rest.clone();
      pos.z += sw * 0.05 * stride + (!s.grounded && act !== 'glide' ? 0.03 : 0);
      pos.y += Math.max(0, sw) * 0.035 * stride;
      const chew = act === 'eat' ? Math.sin(t * 14 + paw.side) * 0.006 : 0;
      mouth.set(0.034 * paw.side, 0.03 + chew, 0.44);
      chest.set(0.05 * paw.side, 0.05, 0.36);
      groom.set(paw.side * (0.07 + Math.cos(t * 9 + paw.side) * 0.025), 0.15 + Math.sin(t * 9 + paw.side) * 0.035, 0.42);
      pos.lerp(mouth, P.paws).lerp(chest, P.chest).lerp(groom, P.groom);
      if (P.dig > 0.01) {
        const scrape = Math.sin(t * 17 + (paw.side > 0 ? 0 : Math.PI));
        pos.z += (0.05 + scrape * 0.06) * P.dig;
        pos.y += Math.max(0, -scrape) * 0.03 * P.dig;
      }
      pos.x += paw.side * 0.1 * P.glide;
      pos.y += 0.03 * P.glide;
      paw.obj.position.copy(pos);
      paw.obj.rotation.x = -1.2 * Math.max(P.paws, P.chest * 0.8, P.groom);
    }
    for (const paw of this.hindPaws) {
      const sw = Math.sin(this.phase + paw.phase);
      paw.obj.position.copy(paw.rest);
      paw.obj.position.z += sw * 0.05 * stride + (s.grounded || act === 'glide' ? 0 : -0.03) - 0.04 * P.glide;
      paw.obj.position.y += Math.max(0, sw) * 0.035 * stride;
      paw.obj.position.x += paw.side * 0.08 * P.glide;
    }

    // --- Back-mounted weapon ---
    if (this.weapon) {
      const k = 1 - Math.exp(-16 * dt);
      this.weaponAim.rotation.order = 'YXZ';
      this.weaponAim.rotation.y += Math.atan2(Math.sin(this.aimYaw - this.weaponAim.rotation.y), Math.cos(this.aimYaw - this.weaponAim.rotation.y)) * k;
      // Held in the paws: cancel out the body tilting up when sitting
      const tilt = this.appearance.grip === 'paws' ? -this.pivot.rotation.x : 0;
      this.weaponAim.rotation.x += (-this.aimPitch + tilt - this.weaponAim.rotation.x) * k;
      this.weaponKickT = Math.max(0, this.weaponKickT - dt * 8);
      this.weaponAim.position.z = -this.weaponKickT * 0.03;
      const bees = this.weaponMeshes.get(this.weapon)!.userData.bees as THREE.Object3D[] | undefined;
      bees?.forEach((b, i) => {
        const a = t * (5 + i) + i * 2;
        b.position.set(Math.cos(a) * 0.03, 0.08 + Math.sin(t * 7 + i) * 0.02, Math.sin(a) * 0.03);
        b.rotation.y = -a;
      });
    }

    // --- Held item ---
    if (s.held) this.heldMesh(s.held);
    for (const [kind, mesh] of this.heldMeshes) mesh.visible = kind === s.held;
    if (s.held && s.held !== 'dandelion') {
      const base = s.held === 'cricket' ? 0.8 : s.held === 'strawberry' ? 0.7 : 1;
      this.heldMeshes.get(s.held)!.scale.setScalar(base * (1 - s.eatProgress * 0.75));
      this.pawHold.rotation.set(0.4 + Math.sin(t * 14) * 0.05, Math.sin(t * 3) * 0.2, 0);
    } else if (s.held === 'dandelion') {
      const m = this.heldMeshes.get('dandelion')!;
      m.rotation.set(act === 'glide' ? -0.1 : -0.9, 0, Math.sin(t * 2.3) * 0.15);
    }

    this.applyDance(dt);
    this.jingleSpeed = s.speed;
    this.applyBuildAndGrip(dt, P.glide);

    // --- Face details ---
    const sniff = act === 'sleep' ? 0 : Math.max(0, Math.sin(t * 18)) * (moving < 0.1 ? 1 : 0.3) * (act === 'eat' ? 0.3 : 1);
    this.nose.scale.set(0.02 + sniff * 0.002, 0.014 - sniff * 0.0015, 0.013);
    this.whiskers.forEach((w, i) => (w.rotation.y = (i === 0 ? 1 : -1) * sniff * 0.08));

    this.earTwitch -= dt;
    if (this.earTwitch < -0.25) this.earTwitch = 2 + Math.random() * 5;
    const tw = this.earTwitch < 0 ? Math.sin(-this.earTwitch * 25) * 0.25 : 0;
    const earsBack = Math.max(imp.earsBack, P.glide, P.curl * 0.6);
    this.ears.forEach((e, i) => (e.rotation.x = -0.25 + (i === 0 ? tw : 0) + earsBack * 0.7 - P.chest * 0.4));

    // --- Cheeks + chewing ---
    this.chewPhase += dt * 20;
    const chewing = act === 'eat';
    const chew = chewing ? Math.sin(this.chewPhase) * 0.15 : 0;
    this.cheek += (s.cheekFill - this.cheek) * k(6);
    const influence = Math.max(0, this.cheek + chew * (0.3 + this.cheek));
    for (const m of this.shells) m.morphTargetInfluences![0] = influence;

    // --- Eyes ---
    this.blinkTimer -= dt;
    if (this.blinkTimer < -0.12) this.blinkTimer = 2 + Math.random() * 4;
    const squint = this.impulse?.kind === 'sneeze' ? 1 : chewing ? 0.45 : act === 'groom' ? 0.6 : 0;
    const closed = act === 'sleep' || this.blinkTimer < 0;
    for (const e of this.eyes) e.scale.y = Math.min(closed ? 0.12 : 1 - squint * 0.55, 1 - this.danceEyes * 0.88);

    // --- Glow (glowcap effect) ---
    const g = s.glow * (0.8 + Math.sin(t * 3) * 0.2);
    this.fur.uGlow.value = g * 0.5;
    this.glowLight.intensity = g * 2.2;
  }

  /** Dance moves layered over the normal pose (blends in and out smoothly). */
  private applyDance(dt: number): void {
    const d = this.dance;
    if (d) this.lastDance = d.id;
    this.danceMix += ((d ? 1 : 0) - this.danceMix) * (1 - Math.exp(-(d ? 10 : 6) * dt));
    const m = this.danceMix;
    for (const p of this.frontPaws) p.obj.rotation.z = 0;
    for (const p of this.hindPaws) p.obj.rotation.y = 0;
    if (m < 0.002) { this.scaler.rotation.set(0, 0, 0); this.scaler.position.set(0, 0, 0); this.danceEyes = 0; return; }
    const id = d?.id ?? this.lastDance;
    const bpm = DANCES.find((x) => x.id === id)!.bpm;
    const t = d?.t ?? 0;
    const w = (t * bpm / 60) * Math.PI * 2; // one cycle per beat
    const beat = Math.abs(Math.sin(w / 2)); // 0..1 bounce, peaks every beat
    const L = (a: number, b: number) => a + (b - a) * m;
    const pv = this.pivot, hb = this.headBone, bb = this.bodyBone;
    const FP = this.frontPaws, HP = this.hindPaws;
    const paw = (p: Paw, x: number, y: number, z: number, rx = -1.2) => {
      p.obj.position.lerp(new THREE.Vector3(x, y, z), m);
      p.obj.rotation.x = L(p.obj.rotation.x, rx);
    };
    let spinY = 0, rollZ = 0, booty = 0, flipX = 0, lift = 0;
    let eyes = 0;
    const sitUp = (k = 1) => { pv.rotation.x = L(pv.rotation.x, -0.95 * k); };
    switch (id) {
      case 'wiggle': {
        // Twerk: the front stays planted and still while the butt pops up and down,
        // fast (4 bounces a beat). We tip the body about a point at the chest and
        // shift it so that point never moves: only the rear goes up and down.
        const raw = Math.sin(w * 4);
        const pop = Math.sign(raw) * Math.pow(Math.abs(raw), 0.6); // snappy, not floaty
        const a = (0.32 + pop * 0.26) * m; // nose-down tilt: bigger = butt higher
        const d = 0.3; // the chest, measured forward from the pivot at the rear
        pv.rotation.x = L(pv.rotation.x, 0) + a;
        pv.position.y += d * Math.sin(a);
        pv.position.z += d - d * Math.cos(a);
        // A little jiggle on every pop
        bb.scale.y *= 1 - Math.abs(raw) * 0.06 * m;
        bb.scale.z *= 1 + Math.abs(raw) * 0.04 * m;
        for (const p of FP) paw(p, 0.085 * p.side, -0.05, 0.33, -0.1);
        // Keep the head level and looking back over its shoulder at you
        hb.rotation.x = L(hb.rotation.x, 0.1) - a * 0.3;
        hb.rotation.y = L(hb.rotation.y, 0.45);
        break;
      }
      case 'spin': {
        // Up on tiptoes, paws overhead, twirling
        sitUp(1.05);
        spinY = t * 7;
        pv.position.y += (0.03 + 0.03 * beat) * m;
        for (const p of FP) paw(p, 0.045 * p.side, 0.1, 0.53, -2);
        for (const p of HP) p.obj.position.y += 0.02 * m;
        break;
      }
      case 'jacks': {
        // Hop! Arms up wide, then down; feet out, then in
        sitUp();
        const open = (Math.sin(w) + 1) / 2;
        pv.position.y += Math.abs(Math.sin(w)) * 0.09 * m;
        for (const p of FP) paw(p, (0.06 + open * 0.12) * p.side, 0.02 + open * 0.1, 0.36 + open * 0.14, -1.2 - open * 0.8);
        for (const p of HP) { p.obj.position.x += p.side * open * 0.06 * m; p.obj.position.y += Math.abs(Math.sin(w)) * 0.09 * m; }
        break;
      }
      case 'breakdance': {
        // Windmill: on its back, legs in the air, spinning round and round
        pv.rotation.x = L(pv.rotation.x, -1.2);
        rollZ = 1.25 + Math.sin(w) * 0.25;
        spinY = t * 9;
        pv.position.y += 0.08 * m;
        for (const p of FP) paw(p, (0.12 + Math.sin(w + p.side) * 0.05) * p.side, 0.06 + Math.cos(w * 2 + p.side) * 0.05, 0.4, -1.6);
        for (const p of HP) { p.obj.position.y += (0.12 + Math.sin(w + p.side * 2) * 0.06) * m; p.obj.position.x += p.side * 0.08 * m; }
        break;
      }
      case 'floss': {
        // Paws swing side to side together (one in front, one behind), hips the other way
        sitUp();
        const sw = Math.sin(w / 2);
        pv.rotation.z = L(pv.rotation.z, -sw * 0.16);
        for (const p of FP) paw(p, sw * 0.13 + p.side * 0.035, -0.01, 0.36 + Math.cos(w / 2) * 0.07 * p.side, -0.9);
        hb.rotation.y = L(hb.rotation.y, sw * 0.2);
        break;
      }
      case 'moonwalk': {
        // Upright, leaning back, feet sliding one at a time (the game glides you backwards)
        sitUp(0.75);
        pv.rotation.x += 0.12 * m;
        for (const [i, p] of HP.entries()) {
          const ph = Math.sin(w / 2 + i * Math.PI);
          p.obj.position.z += ph * 0.06 * m;
          p.obj.position.y += Math.max(0, -ph) * 0.03 * m;
        }
        for (const p of FP) paw(p, 0.09 * p.side, -0.02, 0.32 + Math.sin(w / 2 + (p.side > 0 ? 0 : Math.PI)) * 0.04, -0.8);
        hb.rotation.x = L(hb.rotation.x, 0.4 + beat * 0.15);
        break;
      }
      case 'roof': {
        // Raise the roof: paws pump up overhead on every beat
        sitUp();
        for (const p of FP) paw(p, 0.07 * p.side, 0.06 + beat * 0.07, 0.46 + beat * 0.08, -1.8);
        pv.position.y += 0.015 * beat * m;
        hb.rotation.x = L(hb.rotation.x, 0.5 + beat * 0.25);
        break;
      }
      case 'worm': {
        // Belly down, a wave ripples through the body (the game scoots you forward)
        pv.rotation.x = L(pv.rotation.x, Math.sin(w / 2) * 0.35);
        pv.position.y += Math.max(0, Math.sin(w / 2)) * 0.05 * m;
        bb.scale.z *= 1 + Math.sin(w / 2 + 1) * 0.12 * m;
        bb.scale.y *= 1 - Math.sin(w / 2 + 1) * 0.08 * m;
        for (const p of FP) paw(p, 0.1 * p.side, -0.03, 0.3, -0.2);
        break;
      }
      case 'robot': {
        // Stiff, snapping from pose to pose on every beat (no easing in between)
        sitUp();
        const k = Math.floor(t * bpm / 60) % 4;
        const snapIn = Math.min(1, ((t * bpm / 60) % 1) * 8); // the snap itself is quick
        const poses = [[0.16, 0.02, 0.4, 0.06, 0.12, 0.5], [0.06, 0.12, 0.5, 0.16, 0.02, 0.4], [0.15, 0.08, 0.36, 0.15, 0.08, 0.36], [0.05, -0.02, 0.4, 0.05, -0.02, 0.4]];
        const prev = poses[(k + 3) % 4], cur = poses[k];
        const lerp = (i: number) => prev[i] + (cur[i] - prev[i]) * snapIn;
        paw(FP[0], lerp(0), lerp(1), lerp(2), -1.57);
        paw(FP[1], -lerp(3), lerp(4), lerp(5), -1.57);
        const yaws = [0.35, -0.35, 0, 0.2];
        pv.rotation.y = L(0, yaws[(k + 3) % 4] + (yaws[k] - yaws[(k + 3) % 4]) * snapIn);
        hb.rotation.y = L(hb.rotation.y, -pv.rotation.y * 1.4);
        hb.rotation.x = L(hb.rotation.x, 0.3);
        break;
      }
      case 'chicken': {
        // Beak snaps, wings flap, tail-feathers wiggle: one move per bar of 4
        sitUp(0.8);
        const phase = Math.floor(t * bpm / 60 / 4) % 3; // 0 beaks, 1 wings, 2 wiggle
        const fast = Math.sin(w * 2);
        if (phase === 0) {
          for (const p of FP) paw(p, 0.06 * p.side, 0.08 + Math.max(0, fast) * 0.03, 0.47, -1.6);
          hb.rotation.x = L(hb.rotation.x, 0.3 + Math.max(0, fast) * 0.3);
        } else if (phase === 1) {
          for (const p of FP) paw(p, (0.07 + Math.abs(fast) * 0.1) * p.side, 0.04, 0.34, -0.5);
          hb.rotation.x = L(hb.rotation.x, 0.15);
        } else {
          for (const p of FP) paw(p, 0.1 * p.side, 0, 0.34, -0.5);
          pv.rotation.z = L(pv.rotation.z, fast * 0.3);
          pv.position.y -= 0.02 * m;
        }
        pv.position.y += Math.abs(Math.sin(w / 2)) * 0.015 * m;
        break;
      }
      case 'headbang': {
        // Rocking out: big hard nods on every beat, one paw throwing up the horns
        sitUp(0.85);
        const nod = Math.pow(Math.abs(Math.sin(w / 2)), 0.5);
        hb.rotation.x = L(hb.rotation.x, -0.2 + nod * 0.9);
        pv.rotation.x += nod * 0.18 * m;
        paw(FP[0], 0.06, 0.13, 0.52, -2.2); // horns up!
        paw(FP[1], -0.08, 0.0 + nod * 0.03, 0.38, -0.8); // air guitar strum
        this.ears.forEach((e) => (e.rotation.x += nod * 0.6 * m));
        break;
      }
      case 'sprinkler': {
        // One paw on the head, the other arm out, body clicking round in 8 little steps then whipping back
        sitUp();
        const c = (t * bpm / 60) % 8;
        const stepPos = c < 7 ? Math.floor(c * 2) / 14 : 1 - (c - 7);
        pv.rotation.y = L(0, -0.7 + stepPos * 1.4);
        paw(FP[0], 0.03, 0.17, 0.46, -2.5); // on the head
        paw(FP[1], -0.2, 0.06, 0.4, -1.2); // arm out like the nozzle
        hb.rotation.y = L(hb.rotation.y, 0);
        break;
      }
      case 'hula': {
        // Slow, swaying hips and waving paws drifting side to side together
        sitUp();
        const sway = Math.sin(w / 2);
        pv.position.x += sway * 0.04 * m;
        pv.rotation.z = L(pv.rotation.z, -sway * 0.22);
        for (const p of FP) paw(p, sway * 0.12 + p.side * 0.06, 0.06 + Math.sin(w + p.side) * 0.035, 0.42, -1.3);
        hb.rotation.z = L(hb.rotation.z, sway * 0.18);
        hb.rotation.x = L(hb.rotation.x, 0.25);
        break;
      }
      case 'disco': {
        // Point up to the sky, then down across the body; side-step with the hips
        sitUp();
        const up = Math.floor(t * bpm / 60) % 2 === 0;
        const snap = Math.min(1, ((t * bpm / 60) % 1) * 5);
        const a0 = up ? [-0.04, 0.0, 0.38] : [0.1, 0.13, 0.49];
        const a1 = up ? [0.1, 0.13, 0.49] : [-0.04, 0.0, 0.38];
        paw(FP[0], a0[0] + (a1[0] - a0[0]) * snap, a0[1] + (a1[1] - a0[1]) * snap, a0[2] + (a1[2] - a0[2]) * snap, -2);
        paw(FP[1], -0.09, 0.02, 0.36, -0.6); // other paw on the hip
        pv.position.x += (up ? 1 : -1) * 0.03 * m;
        pv.rotation.z = L(pv.rotation.z, (up ? -1 : 1) * 0.12);
        hb.rotation.y = L(hb.rotation.y, (up ? 1 : -1) * 0.3);
        hb.rotation.x = L(hb.rotation.x, up ? 0.15 : 0.5);
        break;
      }
      // ---------- Party dances ----------
      case 'macarena': {
        // The classic 16-count: arms out (palm down, then up), hands to shoulders,
        // behind the head, onto the hips, wiggle wiggle, then hop a quarter turn: hey!
        sitUp();
        const b = (t * bpm / 60) % 16;
        const k = Math.floor(b);
        const R = FP[0], Lp = FP[1]; // side +1 and -1
        const set = (p: Paw, step: number) => {
          // Where this paw is after the step it last moved on
          if (step >= 6) paw(p, 0.05 * p.side, 0.2, 0.34, -2.9); // behind the head
          else if (step >= 4) paw(p, -0.06 * p.side, 0.1, 0.4, -1.9); // on the other shoulder
          else if (step >= 0) { paw(p, 0.07 * p.side, 0.06, 0.5, -1.55); if (step >= 2) p.obj.rotation.z = Math.PI * m; } // out front, then palm up
          else paw(p, 0.08 * p.side, -0.03, 0.34, -0.5);
        };
        if (k < 8) {
          // Right paw moves on even counts, left on odd
          set(R, k - (k % 2));
          set(Lp, k % 2 ? k - 1 : k - 2);
        } else for (const p of FP) paw(p, 0.11 * p.side, -0.01, 0.3, -0.3); // hands on hips
        if (k >= 8 && k < 15) {
          pv.rotation.z = L(pv.rotation.z, Math.sin(w) * 0.16);
          pv.position.x += Math.sin(w) * 0.025 * m;
        }
        const turn = Math.floor((t * bpm / 60) / 16);
        const hop = b >= 15 ? Math.sin((b - 15) * Math.PI) : 0;
        spinY = (turn + (b >= 15 ? (b - 15) : 0)) * (Math.PI / 2);
        pv.position.y += hop * 0.08 * m;
        for (const p of HP) p.obj.position.y += hop * 0.08 * m;
        break;
      }
      case 'ratdance': {
        // Like the viral dancing rat: standing up, legs criss-crossing on every beat
        // (out wide, then crossed over, the front foot switching each time) with a
        // little hop, while both arms swing back and forth together and the head bobs.
        sitUp(1);
        const beatF = t * bpm / 60;
        const c = (1 - Math.cos(w / 2)) / 2; // 0 = feet wide, 1 = crossed
        const front = Math.floor(beatF / 2) % 2 ? 1 : -1; // which foot crosses in front
        const hop = Math.abs(Math.sin(w / 2 * 2)) * 0.035; // up between each change
        for (const p of HP) {
          const wide = 0.14 * p.side, crossed = -0.05 * p.side;
          p.obj.position.x = L(p.obj.position.x, wide + (crossed - wide) * c);
          p.obj.position.z += (p.side === front ? 0.04 : -0.03) * c * m;
          p.obj.position.y += hop * m;
        }
        pv.position.y += hop * m;
        // Arms swing together side to side, a little behind the legs' rhythm
        const swing = Math.sin(w / 2 + 0.6);
        for (const p of FP) paw(p, swing * 0.11 + p.side * 0.05, 0.02 + Math.abs(swing) * 0.03, 0.4, -1.1);
        pv.rotation.z = L(pv.rotation.z, -swing * 0.08);
        hb.rotation.x = L(hb.rotation.x, 0.15 + Math.abs(Math.sin(w)) * 0.2);
        hb.rotation.z = L(hb.rotation.z, swing * 0.12);
        break;
      }
      case 'runningman': {
        // Running on the spot: one foot kicks forward while the other slides back, arms pumping
        sitUp(0.9);
        const ph = Math.sin(w / 2);
        for (const [i, p] of HP.entries()) {
          const s = i ? -ph : ph;
          p.obj.position.z += s * 0.07 * m;
          p.obj.position.y += Math.max(0, s) * 0.05 * m;
        }
        for (const [i, p] of FP.entries()) {
          const s = i ? ph : -ph;
          paw(p, 0.08 * p.side, 0.03 + s * 0.04, 0.42 + s * 0.05, -1.5 - s * 0.4);
        }
        pv.position.y += Math.abs(Math.sin(w)) * 0.02 * m;
        hb.rotation.x = L(hb.rotation.x, 0.25);
        break;
      }
      case 'shuffle': {
        // Heel-toe T-steps gliding side to side, arms swinging low
        sitUp(0.85);
        const ph = Math.sin(w / 2);
        const step = Math.floor(t * bpm / 60) % 2 ? 1 : -1;
        pv.position.x += ph * 0.05 * m;
        for (const p of HP) {
          p.obj.position.x += ph * 0.05 * m;
          p.obj.rotation.y = L(0, (p.side === step ? 0.6 : -0.3) * Math.abs(ph));
        }
        HP[step > 0 ? 0 : 1].obj.position.y += Math.abs(Math.sin(w)) * 0.04 * m;
        for (const p of FP) paw(p, (0.1 + ph * 0.04 * p.side) * p.side, -0.01, 0.38, -0.7);
        pv.rotation.z = L(pv.rotation.z, -ph * 0.1);
        break;
      }
      case 'dab': {
        // Bounce, bounce, DAB! (switching sides every 4 beats)
        sitUp();
        const b = (t * bpm / 60) % 4;
        const side = Math.floor(t * bpm / 60 / 4) % 2 ? -1 : 1;
        const hit = b >= 2 ? Math.min(1, (b - 2) * 6) : 0;
        const bounce = Math.abs(Math.sin(w)) * (1 - hit);
        pv.position.y += bounce * 0.03 * m;
        for (const p of FP) {
          const tuck = p.side === side; // this arm hides the face; the other shoots out
          const rest = [0.08 * p.side, 0.0 + bounce * 0.03, 0.4];
          const pose = tuck ? [-0.02 * p.side, 0.12, 0.47] : [0.22 * p.side, 0.17, 0.44];
          paw(p, rest[0] + (pose[0] - rest[0]) * hit, rest[1] + (pose[1] - rest[1]) * hit, rest[2] + (pose[2] - rest[2]) * hit, -1.2 - hit * 1.2);
        }
        hb.rotation.x = L(hb.rotation.x, 0.2 + hit * 0.5);
        hb.rotation.y = L(hb.rotation.y, hit * 0.55 * side);
        pv.rotation.z = L(pv.rotation.z, hit * 0.1 * side);
        break;
      }
      case 'twist': {
        // Twisting hips one way, shoulders the other, sinking down low and coming back up
        sitUp(0.95);
        const tw = Math.sin(w / 2);
        const low = (1 - Math.cos(t * 0.9)) / 2;
        pv.rotation.y = L(0, tw * 0.5);
        hb.rotation.y = L(hb.rotation.y, -tw * 0.45);
        pv.position.y -= low * 0.04 * m;
        for (const p of HP) p.obj.rotation.y = L(0, tw * 0.5);
        for (const p of FP) paw(p, (0.11 + tw * 0.05 * p.side) * p.side, 0.04 - low * 0.02, 0.4, -1.3);
        break;
      }
      // ---------- Goofy dances ----------
      case 'noodle': {
        // Floppy noodle arms flinging everywhere, body wobbling like spaghetti
        sitUp(0.9);
        for (const p of FP) {
          const ph = w * 1.5 + p.side * 1.7;
          paw(p, (0.1 + Math.sin(ph) * 0.09) * p.side, 0.03 + Math.cos(ph * 1.3) * 0.1, 0.4 + Math.sin(ph * 0.7) * 0.08, -1.2 + Math.sin(ph) * 1.1);
        }
        pv.rotation.z = L(pv.rotation.z, Math.sin(w) * 0.22);
        pv.rotation.y = L(0, Math.sin(w / 2) * 0.3);
        hb.rotation.z = L(hb.rotation.z, -Math.sin(w + 0.8) * 0.4);
        hb.rotation.y = L(hb.rotation.y, Math.sin(w * 0.75) * 0.5);
        bb.scale.x *= 1 + Math.sin(w * 2) * 0.06 * m;
        eyes = 1;
        break;
      }
      case 'penguin': {
        // Stiff and upright, flippers flat out, waddle-waddle side to side
        sitUp(1.05);
        const sw = Math.sin(w / 2);
        pv.rotation.z = L(pv.rotation.z, sw * 0.3);
        pv.position.x += sw * 0.03 * m;
        pv.position.y += Math.abs(sw) * 0.02 * m;
        for (const p of FP) paw(p, 0.15 * p.side, -0.02 + (p.side === Math.sign(sw) ? 0.04 : 0) * Math.abs(sw), 0.38, -0.2);
        for (const [i, p] of HP.entries()) p.obj.position.y += Math.max(0, (i ? 1 : -1) * sw) * 0.04 * m;
        hb.rotation.x = L(hb.rotation.x, 0.35);
        hb.rotation.z = L(hb.rotation.z, -sw * 0.25);
        break;
      }
      case 'jelly': {
        // Squash and stretch like a wobbly pudding
        const sq = Math.sin(w), sq2 = Math.sin(w * 2 + 0.5);
        bb.scale.y *= 1 + sq * 0.28 * m;
        bb.scale.x *= 1 - sq * 0.16 * m + sq2 * 0.05 * m;
        bb.scale.z *= 1 - sq * 0.12 * m;
        pv.position.y += Math.max(0, sq) * 0.03 * m;
        pv.rotation.z = L(pv.rotation.z, sq2 * 0.12);
        for (const p of FP) paw(p, 0.12 * p.side, 0.02 + sq * 0.05, 0.36, -0.6 - sq * 0.4);
        hb.rotation.z = L(hb.rotation.z, sq2 * 0.3);
        eyes = 1;
        break;
      }
      case 'helicopter': {
        // One paw spins overhead like a rotor; the hamster slowly spins and lifts off the ground a little
        sitUp(1);
        const rot = t * 18;
        paw(FP[0], 0.04 + Math.cos(rot) * 0.1, 0.22, 0.5 + Math.sin(rot) * 0.1, -2.6);
        paw(FP[1], -0.12, 0.0, 0.4, -0.6);
        spinY = t * 3;
        lift = 0.06 + Math.sin(w) * 0.04;
        for (const p of HP) p.obj.position.y += (0.02 + Math.sin(w * 2) * 0.015) * m;
        hb.rotation.x = L(hb.rotation.x, -0.2);
        break;
      }
      case 'sneaky': {
        // Cartoon sneak: crouched low, big exaggerated tiptoe steps, paws up like a burglar
        sitUp(0.5);
        const ph = Math.sin(w / 2);
        pv.position.y += (0.02 + Math.abs(ph) * 0.05) * m;
        pv.rotation.y = L(0, ph * 0.25);
        for (const [i, p] of HP.entries()) {
          const up = Math.max(0, (i ? 1 : -1) * ph);
          p.obj.position.y += up * 0.08 * m;
          p.obj.position.z += up * 0.05 * m;
        }
        for (const p of FP) paw(p, 0.07 * p.side, 0.1 + (p.side === Math.sign(ph) ? 0.04 : 0), 0.42, -2.2);
        hb.rotation.y = L(hb.rotation.y, Math.sin(t * 1.7) * 0.7);
        hb.rotation.x = L(hb.rotation.x, 0.15);
        break;
      }
      case 'flail': {
        // An inflatable tube guy at a car lot: bending, whipping and flailing all over
        sitUp(1);
        const a = Math.sin(w * 0.75), b2 = Math.sin(w * 1.3 + 1);
        pv.rotation.z = L(pv.rotation.z, a * 0.5);
        pv.rotation.x += Math.max(0, b2) * 0.6 * m;
        hb.rotation.z = L(hb.rotation.z, -a * 0.6);
        hb.rotation.x = L(hb.rotation.x, b2 * 0.5);
        for (const p of FP) {
          const ph = w * 1.1 + p.side * 2.3;
          paw(p, (0.12 + Math.sin(ph) * 0.1) * p.side, 0.1 + Math.sin(ph * 1.7) * 0.12, 0.45 + Math.cos(ph) * 0.06, -1.8 + Math.sin(ph * 1.7) * 1.2);
        }
        bb.scale.y *= 1 + Math.abs(a) * 0.12 * m;
        eyes = 1;
        break;
      }
      case 'bellyflop': {
        // Hop high, spread out like a starfish, SPLAT onto the belly, peel back up. Every 2 beats.
        const c = ((t * bpm / 60) / 2) % 1;
        const air = c < 0.45 ? Math.sin((c / 0.45) * Math.PI) : 0;
        const flat = c >= 0.4 && c < 0.8 ? 1 : c >= 0.8 ? 1 - (c - 0.8) / 0.2 : c / 0.4;
        lift = air * 0.22;
        pv.rotation.x = L(pv.rotation.x, -0.6 * (1 - flat) + 0.15 * flat);
        bb.scale.y *= 1 - (c >= 0.42 && c < 0.6 ? 0.3 : 0) * m;
        bb.scale.x *= 1 + (c >= 0.42 && c < 0.6 ? 0.2 : 0) * m;
        for (const p of FP) paw(p, (0.1 + flat * 0.12) * p.side, -0.02 + air * 0.06, 0.36 + flat * 0.06, -0.2 - air * 1.2);
        for (const p of HP) p.obj.position.x += p.side * flat * 0.06 * m;
        hb.rotation.x = L(hb.rotation.x, -0.3 * flat);
        eyes = c >= 0.42 && c < 0.7 ? 1 : 0;
        break;
      }
      case 'kazotsky': {
        // Squat low, arms crossed, kicking one foot out then the other
        sitUp(0.9);
        const k = Math.floor(t * bpm / 60) % 2;
        const kick = Math.abs(Math.sin(w / 2 * 2));
        pv.position.y += (-0.03 + kick * 0.03) * m;
        const foot = HP[k];
        foot.obj.position.z += kick * 0.1 * m;
        foot.obj.position.y += kick * 0.06 * m;
        foot.obj.position.x += foot.side * kick * 0.04 * m;
        for (const p of FP) paw(p, -0.03 * p.side, 0.04, 0.42, -1.4);
        pv.rotation.z = L(pv.rotation.z, (k ? 1 : -1) * kick * 0.1);
        hb.rotation.x = L(hb.rotation.x, 0.3);
        break;
      }
      case 'pinky': {
        // Up on the back paws, pinkies raised high: sway the hips, tilt the head with attitude,
        // swap which paw is up every two beats, and strike a pose on the fourth
        sitUp(0.95);
        const beat = t * bpm / 60;
        const swap = Math.floor(beat / 2) % 2;
        const pose = beat % 4 > 3.4;
        const sway = Math.sin(w / 2);
        pv.position.x += sway * 0.03 * m;
        pv.rotation.z = L(pv.rotation.z, sway * 0.12);
        pv.rotation.y = L(pv.rotation.y, pose ? 0.35 * (swap ? 1 : -1) : sway * 0.15);
        const up = FP[swap], down = FP[1 - swap];
        // The raised paw: high and out, little finger up; the other on the hip
        paw(up, 0.12 * up.side, 0.2 + Math.abs(Math.sin(w)) * 0.03, 0.55, -2.6);
        paw(down, 0.1 * down.side, 0.0, 0.3, -0.6);
        hb.rotation.x = L(hb.rotation.x, pose ? -0.15 : 0.05);
        hb.rotation.z = L(hb.rotation.z, (pose ? 0.35 : 0.15) * (swap ? -1 : 1));
        pv.position.y += Math.abs(Math.sin(w)) * 0.015 * m;
        break;
      }
      // ---------- Reactions ----------
      case 'wave': {
        // Up on the haunches, one paw high and waving side to side
        sitUp(0.9);
        const sw = Math.sin(w);
        paw(FP[0], 0.1 + sw * 0.06, 0.16, 0.5, -2.4);
        paw(FP[1], -0.07, -0.02, 0.36, -0.8);
        pv.rotation.z = L(pv.rotation.z, -0.06 + sw * 0.03);
        hb.rotation.z = L(hb.rotation.z, 0.18);
        hb.rotation.x = L(hb.rotation.x, 0.25);
        break;
      }
      case 'laugh': {
        // Leaning back, paws on the tummy, shaking with giggles
        sitUp(0.8);
        pv.rotation.x -= 0.15 * m;
        pv.position.y += Math.abs(Math.sin(w)) * 0.02 * m;
        pv.rotation.z = L(pv.rotation.z, Math.sin(w * 2) * 0.05);
        for (const p of FP) paw(p, 0.05 * p.side, -0.03 + Math.abs(Math.sin(w)) * 0.015, 0.36, -0.6);
        hb.rotation.x = L(hb.rotation.x, -0.25 + Math.sin(w) * 0.1);
        eyes = 0.75;
        break;
      }
      case 'cry': {
        // Hunched over, paws rubbing the eyes, shoulders heaving with sobs
        sitUp(0.55);
        const sob = Math.pow(Math.abs(Math.sin(w)), 3);
        pv.position.y += sob * 0.02 * m;
        pv.rotation.x += (0.15 + sob * 0.05) * m;
        for (const p of FP) paw(p, (0.035 + Math.sin(w * 2 + p.side) * 0.01) * p.side, 0.1, 0.47, -2.3);
        hb.rotation.x = L(hb.rotation.x, 0.55);
        eyes = 0.9;
        break;
      }
      case 'angry': {
        // Tantrum: stomping feet, tiny fists shaking, head down and glaring
        sitUp(0.7);
        const stomp = Math.floor(t * bpm / 60) % 2;
        HP[stomp].obj.position.y += Math.max(0, Math.sin(w / 2 * 2)) * 0.05 * m;
        pv.position.x += Math.sin(t * 60) * 0.004 * m;
        for (const p of FP) paw(p, 0.08 * p.side, 0.04 + Math.sin(t * 40 + p.side) * 0.015, 0.44, -1.8);
        hb.rotation.x = L(hb.rotation.x, 0.6);
        pv.rotation.x += 0.15 * m;
        eyes = 0.45;
        break;
      }
      case 'clap': {
        // Paws come together on every beat
        sitUp();
        const open = Math.pow(Math.abs(Math.cos(w / 2)), 0.6);
        for (const p of FP) paw(p, (0.012 + open * 0.08) * p.side, 0.05, 0.45, -1.6);
        pv.position.y += (1 - open) * 0.01 * m;
        hb.rotation.x = L(hb.rotation.x, 0.2);
        break;
      }
      case 'bow': {
        // A slow, deep bow: down, hold, back up (one bow every 4 beats)
        const c = ((t * bpm / 60) % 4) / 4;
        const down = c < 0.25 ? c / 0.25 : c < 0.6 ? 1 : c < 0.85 ? 1 - (c - 0.6) / 0.25 : 0;
        const e = down * down * (3 - 2 * down);
        sitUp(1 - e * 0.85);
        pv.rotation.x += e * 0.35 * m;
        paw(FP[0], 0.0, 0.02, 0.4, -1.2); // paw across the chest
        paw(FP[1], -0.12, -0.04 + e * 0.04, 0.28, -0.4); // the other swept out to the side
        hb.rotation.x = L(hb.rotation.x, 0.3 + e * 0.5);
        eyes = e * 0.6;
        break;
      }
      case 'shrug': {
        // Paws out palms-up, shoulders popping up, head tilted: "I dunno!"
        sitUp();
        const up = Math.pow(Math.max(0, Math.sin(w / 2)), 2);
        for (const p of FP) paw(p, 0.13 * p.side, 0.03 + up * 0.04, 0.38, -0.3);
        pv.position.y += up * 0.02 * m;
        hb.rotation.z = L(hb.rotation.z, 0.25 * up);
        hb.rotation.x = L(hb.rotation.x, 0.2);
        break;
      }
      case 'love': {
        // Paws clasped under the chin, swaying dreamily
        sitUp();
        const sway = Math.sin(w / 2);
        for (const p of FP) paw(p, (0.02 + sway * 0.01) * p.side, 0.06, 0.47, -2);
        pv.rotation.z = L(pv.rotation.z, sway * 0.12);
        hb.rotation.z = L(hb.rotation.z, sway * 0.22);
        hb.rotation.x = L(hb.rotation.x, 0.1);
        eyes = 0.5;
        break;
      }
      // ---------- Tricks ----------
      case 'backflip': {
        // Crouch, spring up and flip over backwards, land, repeat (one every 2 beats)
        const c = ((t * bpm / 60) % 2) / 2;
        const air = c > 0.22 && c < 0.78 ? (c - 0.22) / 0.56 : -1;
        const crouch = c < 0.22 ? Math.sin((c / 0.22) * Math.PI) : c >= 0.78 ? Math.sin(((c - 0.78) / 0.22) * Math.PI) : 0;
        bb.scale.y *= 1 - crouch * 0.2 * m;
        if (air >= 0) {
          flipX = -Math.PI * 2 * (air * air * (3 - 2 * air));
          lift = Math.sin(air * Math.PI) * 0.45;
          for (const p of FP) paw(p, 0.08 * p.side, 0.06, 0.44, -2);
          for (const p of HP) p.obj.position.y += 0.03 * m;
        } else for (const p of FP) paw(p, 0.08 * p.side, -0.05, 0.34, -0.4);
        break;
      }
      case 'sit': {
        // Sitting back on the haunches, paws on the tummy, looking around
        sitUp(0.85);
        pv.position.y -= 0.02 * m;
        bb.scale.x *= 1 + Math.sin(w / 2) * 0.03 * m; // slow breathing
        for (const p of FP) paw(p, 0.045 * p.side, -0.03, 0.36, -0.5);
        hb.rotation.y = L(hb.rotation.y, Math.sin(t * 0.5) * 0.5);
        hb.rotation.x = L(hb.rotation.x, 0.15);
        break;
      }
      case 'sleep': {
        // Curled into a fluffy ball, breathing slowly
        pv.rotation.x = L(pv.rotation.x, 0.25);
        pv.position.y -= 0.035 * m;
        const br = Math.sin(w / 2);
        bb.scale.y *= 1 + br * 0.05 * m;
        bb.scale.x *= 1 + br * 0.03 * m;
        for (const p of FP) paw(p, 0.03 * p.side, -0.06, 0.3, 0);
        hb.rotation.x = L(hb.rotation.x, 0.6);
        hb.rotation.z = L(hb.rotation.z, 0.3);
        eyes = 1;
        break;
      }
      case 'flex': {
        // Both arms up and bent, flexing hard on every other beat, chest puffed
        sitUp();
        const f = Math.pow(Math.max(0, Math.sin(w / 2)), 0.5);
        for (const p of FP) paw(p, (0.13 + f * 0.02) * p.side, 0.1 + f * 0.03, 0.44, -2.4 - f * 0.4);
        bb.scale.x *= 1 + f * 0.08 * m;
        bb.scale.z *= 1 + f * 0.04 * m;
        pv.rotation.x -= f * 0.08 * m;
        hb.rotation.x = L(hb.rotation.x, -0.1);
        pv.rotation.y = L(0, Math.sin(w / 4) * 0.25);
        break;
      }
      case 'salute': {
        // Standing tall and proud, paw snapped to the brow
        sitUp(1.05);
        pv.position.y += 0.01 * m;
        paw(FP[0], 0.06, 0.18, 0.5, -2.8);
        paw(FP[1], -0.05, -0.04, 0.37, -0.4);
        hb.rotation.x = L(hb.rotation.x, 0.05);
        break;
      }
      case 'playdead': {
        // Keeled over on its side, legs sticking out stiff and twitching now and then
        rollZ = 1.5;
        const twitch = Math.sin(t * 30) * (Math.sin(t * 1.3) > 0.85 ? 1 : 0);
        for (const p of FP) paw(p, 0.1 * p.side, 0.0 + twitch * 0.01, 0.38, -1.5);
        for (const p of HP) { p.obj.position.z -= 0.05 * m; p.obj.position.y += twitch * 0.01 * m; }
        hb.rotation.x = L(hb.rotation.x, -0.2);
        eyes = 1;
        break;
      }
      case 'meditate': {
        // Paws together, eyes shut, floating gently above the ground
        sitUp(0.9);
        pv.position.y += (0.14 + Math.sin(w / 2) * 0.025) * m;
        for (const p of FP) paw(p, 0.012 * p.side, 0.05, 0.46, -2);
        for (const p of HP) p.obj.position.y += (0.14 + Math.sin(w / 2) * 0.025) * m;
        hb.rotation.x = L(hb.rotation.x, 0.15);
        eyes = 1;
        break;
      }
      case 'cheer': {
        // Bouncing with both paws punching the air, one then the other
        sitUp();
        const hop = Math.abs(Math.sin(w / 2));
        pv.position.y += hop * 0.07 * m;
        for (const p of HP) p.obj.position.y += hop * 0.07 * m;
        const side = Math.floor(t * bpm / 60) % 2 ? 1 : -1;
        for (const p of FP) {
          const hi = p.side === side ? 1 : 0.4;
          paw(p, 0.08 * p.side, 0.06 + hi * 0.1, 0.44 + hi * 0.08, -1.8 - hi * 0.6);
        }
        hb.rotation.x = L(hb.rotation.x, -0.15);
        break;
      }
    }
    this.danceEyes = eyes * m;
    // Dancers nod along to the beat and flop their ears (the calmer emotes don't)
    const groove = DANCES.find((x) => x.id === id)!.page < SONG_PAGES ? 1 : 0;
    hb.rotation.x += Math.sin(w) * 0.08 * m * groove;
    this.ears.forEach((e, i) => (e.rotation.x += Math.sin(w + i) * 0.35 * m * groove));
    const yaw = (spinY + booty) * m;
    this.scaler.rotation.set(flipX * m, yaw, rollZ * m, 'YXZ');
    // Rolled onto its side/back: lift so it spins on top of the ground, not half inside it
    this.scaler.position.y = Math.sin(Math.abs(rollZ)) * 0.15 * m + lift * m;
    if (flipX) {
      // Flip about the middle of the body, not the feet
      const c = 0.13;
      this.scaler.position.y += (c - c * Math.cos(flipX)) * m;
    }
    // The booty shake pivots about the chest (0.28 forward), not the feet
    const F = 0.28 * (booty ? 1 : 0);
    this.scaler.position.x = -Math.sin(yaw) * F;
    this.scaler.position.z = F - Math.cos(yaw) * F;
    if (flipX) this.scaler.position.z -= 0.13 * Math.sin(flipX) * m;
  }

  dispose(): void {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        if (m.geometry !== cachedGeometry) m.geometry.dispose();
        (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose());
      }
    });
    this.root.removeFromParent();
  }
}
