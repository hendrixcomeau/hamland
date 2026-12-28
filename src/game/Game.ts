import * as THREE from 'three';
import { BattleBall } from '../combat/BattleBall';
import { CHEESE_SEAT, carPassengerSeat } from '../combat/CheeseCar';
import { Combat } from '../combat/Combat';
import { Arsenal } from '../combat/FootWeapons';
import { audio, type FootSurface } from '../audio/Audio';
import { WeaponPickups } from '../combat/WeaponPickups';
import { LootSystem } from '../loot/LootSystem';
import { RAIDER_KINDS, RaiderManager, type RaiderKind, type RaiderTarget } from '../creatures/Raiders';
import { LookoutTower } from '../world/Tower';
import { TeleportFlag } from '../world/TeleportFlag';
import { Heaven } from '../world/Heaven';
import { KingRat } from '../creatures/KingRat';
import { DarkRat } from '../creatures/DarkRat';
import { Flickerman } from '../creatures/Flickerman';
import { Arena, ARENA } from '../world/Arena';
import { Forest, inForest } from '../world/Forest';
import { RatAirForce } from '../creatures/RatPlanes';
import { DepthsLevel, LEVELS } from '../world/Depths';
import { backroomsMaterials } from '../world/Backrooms';
import { Entity, type EntityHooks, type HazardKind, type ThrowKind } from '../creatures/Entities';
import { segmentHitsCollider } from './Physics';
import { BuildCrates, CRATE } from '../world/BuildCrates';
import { EmoteWheel } from '../ui/EmoteWheel';
import { DANCES, SONG_PAGES, type DanceId } from './HamsterModel';
import { ARENA_R, inShadowlands, SHADOW_ARENA, SHADOW_ARRIVAL, Shadowlands } from '../world/Shadowlands';
import { AIRPORT, CASTLE, CASTLE_FLOOR, CASTLE_HALF, DUNGEON, DUNGEON_FLOOR, inBackrooms, inDungeon, inThroneRoom, inIsland, noGrappleAt, inRatTerritory, ISLAND, ISLAND_R, ISLAND_RUNWAY, nearAirport, RatIsland } from '../world/RatIsland';
import { Plane, PLANE, type CrashWhy, type PlaneWorld } from './Plane';
import type { Den } from '../creatures/Raiders';
import { GrappleVisual, makeGlider, makeRatPlane } from './Gear';
import { FLOOR_Y, type Entrance, type Network } from '../world/Underground';
import { CAVE_MIN_X, type CaveTheme, type Rubble, type Vein } from '../world/Caverns';
import { CAVE_ITEMS, GEMS, MAX_HEARTS, type CaveItemId } from '../loot/LootTable';
import { setRatReveal } from '../creatures/models';
import { hashCell, mulberry32 } from '../util/noise';
import { describe, POWERUPS, RARITY, rollDrop, type LootItem, type PowerUpId } from '../loot/LootTable';
import { BALL, FOOT_IDS, LOOT_IDS, PRIMARIES, WEAPONS, type FootWeaponId } from '../combat/weapons';
import { CreatureManager, Ladybug, Rat, type CreatureEnv } from '../creatures/Creatures';
import { NetworkManager, type GameMsg } from '../net/NetworkManager';
import { ANIM_FLAGS } from '../net/protocol';
import { MultiplayerMenu } from '../ui/MultiplayerMenu';
import { VoiceChat } from '../net/VoiceChat';
import type { BossKind, BossSave, CollectibleKind } from '../net/protocol';
import { RemotePlayers } from '../net/RemotePlayers';
import { QUALITY, RenderPipeline, type Quality } from '../render/RenderPipeline';
import { CustomizeMenu } from '../ui/CustomizeMenu';
import { JournalPanel } from '../ui/JournalPanel';
import { StorePanel, type StoreItem } from '../ui/StorePanel';
import { PcPanel, PianoPanel } from '../ui/Gadgets';
import { UpgradePanel } from '../ui/UpgradePanel';
import { TreehousePanel, type TreeAction } from '../ui/TreehousePanel';
import { YardPanel } from '../ui/YardPanel';
import { BuildYard, furnitureModel, MAX_PIECES, MAX_TALL, OPENINGS, pieceCost, pieceName, type Aim, type YardPiece } from '../world/BuildYard';
import { ArcadePanel, GAMES, JOBS } from '../ui/Arcade';
import { FLOORS, FURNITURE, MAX_ROOMS, PLOTS, ROOM_TYPES, STYLES, TREELANDS, Treelands, WALLS, YARD_BENCH, makeDoghouse, newRoom, roomByRef, roomPrice, shopPrice, type RoomType, type TreehouseSave } from '../world/Treelands';
import { Upgrades, STAT_INFO, type UpgradeStat } from '../combat/Upgrades';
import { BALLS, BALL_IDS, SECRET_BALLS, type BallId } from '../combat/balls';
import { World, type Interactable, type Zone } from '../world/World';
import { hasRatPlane, loadAppearance, RAT_PLANE_KEY, saveAppearance, type Accessory, type Hat, type HamsterAppearance } from './Appearance';
import { CLOSET, buyWearable, ownsWearable } from './Closet';
import { CameraRig } from './CameraRig';
import type { Collider } from './Physics';
import { Collectibles } from './Collectibles';
import { CONFIG } from './config';
import { HUD } from './HUD';
import { Input, type InputFrame } from './Input';
import { TRINKETS } from './Items';
import { Journal } from './Journal';
import { Particles } from './Particles';
import { Player } from './Player';
import { loadSave, writeSave } from './Save';
import { Stats } from './Stats';

const STEP = 1 / CONFIG.sim.hz;
const QUALITY_ORDER: Quality[] = ['low', 'medium', 'high'];

/** What E would act on right now. */
type Focus =
  | { type: 'zone'; zone: Zone }
  | { type: 'item'; it: Interactable }
  | { type: 'ladybug'; bug: Ladybug }
  | { type: 'water' }
  | { type: 'dock' }
  | { type: 'chest' }
  | { type: 'tunnel'; enter: Entrance | null }
  | { type: 'cave'; act: 'enter' | 'exit' }
  | { type: 'rift'; act: 'enter' | 'exit' }
  | { type: 'vein'; vein: Vein }
  | { type: 'rubble'; rubble: Rubble }
  | { type: 'plane' }
  | { type: 'castleDoor' }
  | { type: 'dstairs'; act: 'down' | 'up' }
  | { type: 'doghouse' }
  | { type: 'treeExit' }
  | { type: 'decorate'; room: number }
  | { type: 'computer' }
  | { type: 'fridge' }
  | { type: 'bed' }
  | { type: 'plot'; plot: number }
  | { type: 'job'; kind: RoomType }
  | { type: 'bench' }
  | { type: 'closet' }
  | { type: 'espresso' }
  | { type: 'pc' }
  | { type: 'piano' }
  | { type: 'ride'; id: string; kind: 'car' | 'plane' }
  | { type: 'forestGate'; act: 'enter' | 'exit' }
  | { type: 'deepPortal' };

/** Any boss that can fight in the Rat Arena. */
type ArenaBoss = { update(dt: number, w: World): void; readonly alive: boolean; readonly gone: boolean; hp: number; readonly maxHp: number; dispose(): void; collider: Collider; root: THREE.Object3D };

/**
 * Owns the render loop and a fixed-timestep simulation.
 *
 * Frame:  sample input → run N fixed ticks → interpolate visuals → stream world → render.
 * Tick:   interactions → movement/physics → pickups → creatures → stats → clock → network.
 */
export class Game {
  private readonly pipeline: RenderPipeline;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly input: Input;
  private readonly world: World;
  private readonly player: Player;
  private readonly stats = new Stats();
  private readonly collectibles: Collectibles;
  private readonly creatures: CreatureManager;
  private readonly particles: Particles;
  private readonly rig: CameraRig;
  private readonly hud: HUD;
  private readonly net: NetworkManager;
  private readonly remotes: RemotePlayers;
  private readonly journal: Journal;
  private readonly trinkets: Set<string>;
  private readonly customize: CustomizeMenu;
  private readonly journalPanel: JournalPanel;
  private readonly storePanel: StorePanel;
  private readonly pianoPanel = new PianoPanel(() => audio.instrumentBus());
  private readonly pcPanel = new PcPanel(() => audio.instrumentBus());
  private readonly multiplayerMenu: MultiplayerMenu;
  private readonly voice: VoiceChat;
  private talkHeld = false;
  private voiceMicWas = false;
  private voiceDeniedWas = false;
  private voiceWasOn = false;
  private talkWasHeld = false;
  private readonly upgradePanel: UpgradePanel;
  private upgrades = new Upgrades();
  private readonly ownedBalls = new Set<BallId>(['classic']);
  private appearance: HamsterAppearance;
  private readonly ball: BattleBall;
  private readonly combat: Combat;
  /** The hamster's own health (the ball's armor absorbs damage first). */
  private hp: number = BALL.hamsterHealth;
  private sinceHurt = 99;
  private koTimer = 0;
  private ballLockout = 0;
  private shake = 0;
  private readonly aim = new THREE.Vector3();
  private shownBallHelp = false;
  private lastWeapon: string = 'seed';
  private readonly arsenal = new Arsenal();
  private readonly pickups: WeaponPickups;
  private readonly loot: LootSystem;
  private readonly raiders: RaiderManager;
  private readonly tower: LookoutTower;
  private readonly flag: TeleportFlag;
  private readonly glider = makeGlider();
  private readonly ratPlaneVis = makeRatPlane();
  private ratPlaneOwned = hasRatPlane();
  private slideDustAt = 0;
  /** The afterlife course; built the first time you're knocked out. */
  private heaven: Heaven | null = null;
  private get inHeaven(): boolean {
    return !!this.heaven?.active;
  }
  /** The Treelands treehouse; built the first time you go through the doghouse. */
  private treelands: Treelands | null = null;
  private treehouse: TreehouseSave;
  private get inTree(): boolean {
    return !!this.treelands?.active;
  }
  /** Front of the doghouse at home (E here to go to the Treelands). */
  private readonly doghouseDoor = new THREE.Vector3();
  private doghouseYaw = 0;
  private treeSeen = false;
  private readonly treehousePanel: TreehousePanel;
  /** The Build Yard behind the treehouse, and what you're doing with it. */
  private yard: BuildYard | null = null;
  private readonly yardPanel: YardPanel;
  /**
   * `drag`: hold the click to SIZE one piece: press at one corner, look along to set the length
   * (and for walls, look up to set the height), let go to build it.
   */
  private yardTool: {
    mode: 'place' | 'remove'; piece: YardPiece | null; status: string;
    /** H on a piece: build at the height of its top (metres above the deck), floating, until H on the ground. */
    level?: number | null;
    drag?: { a0: Aim; start: THREE.Vector3; base: number; end: THREE.Vector3; h: number; look0: number; moved: boolean; single: YardPiece | null; seed: YardPiece; cur: YardPiece | null } | null;
  } | null = null;
  private lastFireFrame = false;
  // Rat Arena (single player), the Deep Forest (normal play) and the Battle Forest (PvP)
  private arenaWorld: Arena | null = null;
  private arena: {
    wave: number; state: 'intro' | 'fight' | 'break'; t: number; dens: Den[]; earned: number; hype: number;
    boss: { kind: 'king' | 'dark' | 'watcher'; b: ArenaBoss; down: boolean } | null; total: number;
  } | null = null;
  private forest: Forest | null = null;
  private inWoods = false;
  private woodsDens: Den[] = [];
  /** 🐀 The giant rat village siege (Deep Forest): a thousand rats and ten rat planes. */
  private village: { state: 'idle' | 'siege' | 'cool'; den: Den | null; air: RatAirForce | null; spawned: number; killed: number; spawnT: number; cool: number; wins: number } = { state: 'idle', den: null, air: null, spawned: 0, killed: 0, spawnT: 0, cool: 0, wins: 0 };
  private static readonly HORDE = 1000;
  private woodsLooted = false;
  private readonly forestGateHome = new THREE.Vector3();
  private pvp: { end: number; total: number; kills: Map<string, number>; ammo: Map<FootWeaponId, number> } | null = null;
  private pvpVote: { until: number; opts: number[]; ballots: Map<string, number>; mine: number; el: HTMLElement } | null = null;
  /** Off the normal map (no creatures, collectibles, tunnels or armies streaming in). */
  private get offMap(): boolean {
    return this.inTree || !!this.arena || this.inWoods || !!this.pvp || !!this.deep;
  }
  /** Riding along in a friend's Cheese Car or plane. */
  private riding: { id: string; kind: 'car' | 'plane' } | null = null;
  /** Who's riding with us (for "hopped in / out" toasts). */
  private myRider: string | null = null;
  private readonly arcade: ArcadePanel;
  private gliderOpen = 0;
  private grappleVis!: GrappleVisual;
  /** Grappling hook in flight / hooked / reeling back. */
  private hook: { phase: 'fly' | 'attached' | 'retract'; pos: THREE.Vector3; dir: THREE.Vector3; target: THREE.Vector3 | null; travelled: number; t: number; best: number; stuck: number } | null = null;
  private static readonly HOOK_RANGE = 90;
  private static readonly HOOK_SPEED = 110;
  private readonly lantern = new THREE.PointLight(0xffc890, 0, 10, 1.4);
  /** Set while exploring a tunnel network. */
  private under: { e: Entrance; net: Network } | null = null;
  // ---- Deep Caverns ----
  private inCave = false;
  private cavePopulated = false;
  /** Your light (lantern / headlamp). Off = harder for cave rats to see you. */
  private lanternOn = true;
  /** F out in the open: your flashlight (in the caves F works the lantern). */
  private flashOn = false;
  private readonly flashBeam = (() => {
    const g = new THREE.ConeGeometry(1.4, 7, 24, 1, true);
    g.translate(0, -3.5, 0);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xfff2c8, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.visible = false;
    return m;
  })();
  private glowsticks = 0;
  private readonly caveGear = new Set<CaveItemId>();
  private hearts = 0;
  private nightVision = 0;
  private pingCd = 0;
  private revealT = 0;
  private holdT = 0;
  private heatHint = -99;
  private readonly headlamp = new THREE.SpotLight(0xfff2dc, 0, 22, 0.42, 0.45, 1.3);
  private readonly thrown: { mesh: THREE.Mesh; vel: THREE.Vector3; light: THREE.PointLight; t: number; landed: boolean }[] = [];
  private readonly pings: { mesh: THREE.Mesh; t: number }[] = [];
  private entranceTimer = 0;
  /** Power-up seconds remaining. */
  private readonly buffs: Record<PowerUpId, number> = { rapid: 0, damage: 0, bottomless: 0 };
  /** Overshield (absorbs damage before health). */
  private shield = 0;
  private readonly golden = new Set<FootWeaponId>();
  private chestProgress = 0;
  private lastRocketJumpToast = -99;
  private firedWeapon: FootWeaponId | null = null;
  /** Seconds since the last on-foot shot (the hamster keeps facing the aim briefly). */
  private sinceShot = 99;
  private prevFireHeld = false;
  private shownUnarmedHint = -99;
  private refillToast = false;
  private stepDist = 0;
  private sfxTimer = 0;
  private nearWater = 0;
  private waterProbe = 0;

  private running = false;
  private started = false;
  private hasLockedOnce = false;
  private lastTime = 0;
  private accumulator = 0;
  private elapsed = 0;
  private edges = { jump: false, interact: false, eat: false, decoy: false, ball: false, boost: false, alt: false, cycle: false, grapple: false, build: false, rot: false, click: false, select: -1 };
  private focus: Focus | null = null;
  private pouchFullHint = 0;
  private saveTimer = 0;
  private hudTimer = 0;
  private fxTimer = 0;
  private sneezeTimer = -1;
  private lastRatToast = -99;
  private lastDigHint = -99;
  private concealment = 0;
  private playerSafe = true;

  constructor(container: HTMLElement) {
    const params = new URLSearchParams(location.search);
    const q = params.get('quality') as Quality | null;
    const quality: Quality = q && q in QUALITY ? q : (localStorage.getItem('hamster-sim/quality') as Quality | null) ?? 'high';
    this.pipeline = new RenderPipeline(container, quality);
    const renderer = this.pipeline.renderer;

    this.camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.03, 2600);
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.pipeline.setSize(window.innerWidth, window.innerHeight);
    });

    this.appearance = loadAppearance();
    this.player = new Player(this.appearance);
    this.world = new World(this.scene, renderer, CONFIG.world.seed);
    this.pipeline.attachScene(this.scene, this.camera);
    this.applyQuality();
    // Can't keep up even at reduced resolution: step the preset down (once per tier).
    this.pipeline.onStruggling = () => {
      const i = QUALITY_ORDER.indexOf(this.pipeline.quality);
      if (i <= 0 || !this.running) return;
      const next = QUALITY_ORDER[i - 1];
      this.pipeline.setQuality(next);
      localStorage.setItem('hamster-sim/quality', next);
      this.applyQuality();
      this.hud.toast(`Graphics lowered to ${next} to keep things smooth (O to change)`);
      this.refreshNetBadge();
    };
    this.rig = new CameraRig(this.camera, (x, z) => this.world.groundAt(x, z));
    this.rig.lookSpeed = this.lookSpeed;
    this.particles = new Particles(this.scene);
    this.creatures = new CreatureManager(this.scene);

    // Networking: solo until you host or join (K), or open an invite link (?room=CODE).
    this.net = new NetworkManager({ name: this.appearance.name, appearance: this.appearance }, () => ({ rift: !!this.shadow.homeRift, level3: this.level3Open }));
    this.remotes = new RemotePlayers(this.scene);
    this.collectibles = new Collectibles(this.scene, this.world, this.net);
    this.ball = new BattleBall(this.world.terrain, this.appearance.accessoryColor, (x, z) => (x < -13000 ? this.world.flatAt(x, z) : null));
    this.scene.add(this.ball.model.root);
    this.pickups = new WeaponPickups(this.scene, this.world, CONFIG.world.seed);
    this.pickups.setDockAccent(this.appearance.accessoryColor);
    this.combat = new Combat(this.scene, this.world, this.particles, this.creatures, {
      remoteTargets: () => this.remotes.targets(),
      hitRemote: (id, dmg, dir, w) => this.net.sendHit(id, Math.round(dmg), w, [dir.x, dir.y, dir.z]),
      hitMarker: (kill) => {
        this.hud.hitMarker(kill);
        audio.play(kill ? 'kill' : 'hitmarker');
      },
      dropSeed: (pos) => this.collectibles.spawnAt(pos, 'seed'),
      shake: (at) => (this.shake = Math.max(this.shake, Math.max(0, 1 - at.distanceTo(this.player.pos) / 12) * 0.5)),
      toast: (t) => this.hud.toast(t),
      hitRef: (ref, dmg, dir, point, remote) => (ref.startsWith('build:') ? this.hitCrate(ref, dmg) : this.loot.hitRef(ref, dmg, dir, point, remote)),
      onExplosion: (at, r, dmg, remote) => {
        for (const ref of this.crates.inRadius(at, r)) this.hitCrate(ref, dmg * 2);
        this.loot.onExplosion(at, r, dmg, remote);
      },
      blastSelf: (at, r, impulse, dmg, w) => this.blastSelf(at, r, impulse, dmg, w),
      enemies: () => {
        const list: import('../combat/Combat').EnemyTarget[] = [...this.raiders.targets];
        if (this.army?.king?.alive) list.push(this.army.king);
        if (this.throneFight?.king?.alive) list.push(this.throneFight.king);
        if (this.flicker?.alive) list.push(this.flicker);
        if (this.deep?.mon?.alive) list.push(this.deep.mon);
        if (this.village.air) list.push(...this.village.air.targets);
        if (this.dark?.alive) list.push(...this.dark.parts(), this.dark);
        return list;
      },
      onRatRouted: (pos) => {
        this.countRatKill();
        const x = Math.random();
        if (x < 0.15) this.loot.dropChest(pos, 'rare');
        else if (x < 0.6) this.loot.spawnDrop(this.rollDropHere(), pos.clone().add(new THREE.Vector3(0, 0.3, 0)));
      },
      onDummyDown: (pos) => {
        if (Math.random() < 0.35) this.loot.dropChest(pos.clone().add(new THREE.Vector3(-1.2, 0, 0)));
        else this.loot.spawnDrop(this.rollDropHere(), pos);
      },
      damageMul: (w) => (this.buffs.damage > 0 ? 2 : 1) * ((FOOT_IDS as readonly string[]).includes(w) && this.golden.has(w as FootWeaponId) ? 1.5 : 1),
      selfTarget: () => (this.player.mode === 'ball'
        ? { id: this.net.localId, center: this.ball.center, radius: BALL.radius }
        : { id: this.net.localId, center: this.player.pos.clone().add(new THREE.Vector3(0, 0.2, 0)), radius: 0.3 }),
    });
    this.loot = new LootSystem(this.scene, this.world, this.combat, this.particles, CONFIG.world.seed, {
      context: () => ({ owned: FOOT_IDS.filter((w) => this.arsenal.owns(w)), golden: [...this.golden], hasUnfoundTrinkets: TRINKETS.some((t) => !this.trinkets.has(t.id)), seedMul: this.seedMul, caveOwned: [...this.caveGear], hearts: this.hearts }),
      collect: (item) => this.collectLoot(item),
      banner: (r, title) => {
        this.hud.banner(RARITY[r].css, title, r === 'legendary' ? 'JACKPOT!' : r === 'epic' ? 'Nice!' : '');
        audio.play('banner');
        if (r === 'legendary' || r === 'epic') this.shake = Math.max(this.shake, 0.25);
      },
      toast: (t) => this.hud.toast(t),
    });
    this.raiders = new RaiderManager(this.scene, this.world, this.particles, this.combat.vfx, CONFIG.world.seed, {
      players: () => this.raiderTargets(),
      sendHit: (netId, dmg, dir, o) => this.net.toHost({ type: 'enemy-hit', id: netId, dmg: Math.round(dmg), dir: [dir.x, dir.y, dir.z], splash: o.splash, impulse: o.impulse, w: o.weapon }),
      onPebble: (from, vel) => { if (this.net.peerCount) this.net.send({ type: 'pebble', o: [from.x, from.y, from.z], v: [vel.x, vel.y, vel.z] }, undefined, false); },
      los: (a, b) => (a.x > CAVE_MIN_X ? this.world.caverns.lineOfSight(a, b)
        : inIsland(a.z) || nearAirport(a.x, a.z) ? this.level3.lineOfSight(a, b) : true),
      damagePlayer: (dmg, dir, knock, targetId) => {
        if (targetId && targetId !== this.net.localId) {
          this.net.send({ type: 'rat-hit', dmg: dmg * this.threatDamage, dir: [dir.x, dir.y, dir.z], knock }, targetId);
          return;
        }
        this.applyRatHit(dmg * this.threatDamage, dir, knock);
      },
      onKilled: (kind, pos, by, den) => {
        if (den && den === this.village.den) { this.villageKill(pos); return; }
        if (by && by !== this.net.localId) {
          this.net.send({ type: 'enemy-killed', kind: RAIDER_KINDS.indexOf(kind), p: [pos.x, pos.y, pos.z], by });
          return;
        }
        this.ratKillReward(kind, pos);
      },
      onDenCleared: (pos, brute, den) => {
        if (this.net.peerCount && !den.army) this.net.send({ type: 'den-cleared', p: [pos.x, pos.y, pos.z], brute, guard: den.guard });
        this.denClearedReward(pos, brute, den.army, den.guard);
      },
      toast: (t, to) => {
        if (to && to !== this.net.localId) this.net.send({ type: 'toast', text: t }, to);
        else this.hud.toast(t);
      },
    });
    this.voice = new VoiceChat(this.net, (id) => this.remotes.headOf(id));
    this.multiplayerMenu = new MultiplayerMenu(this.net, this.voice, () => this.closeMenu());
    // Landmarks: the lookout stump, a burrow into the tunnels, buried treasure
    const homeDen = this.raiders.dens.get('home')?.center;
    const avoid = [new THREE.Vector3(-1.1, 0, 1.2), new THREE.Vector3(1.7, 0, 0.3), new THREE.Vector3(9.5, 0, 8), new THREE.Vector3(10.5, 0, 3.5),
      new THREE.Vector3(-3, 0, -5), new THREE.Vector3(5.5, 0, -4), ...(homeDen ? [homeDen] : [])];
    this.tower = new LookoutTower(this.scene, this.world, CONFIG.world.seed, avoid);
    this.flag = new TeleportFlag(this.scene);
    this.grappleVis = new GrappleVisual(this.scene);
    this.player.model.root.add(this.glider);
    this.ratPlaneVis.visible = false;
    this.player.model.root.add(this.ratPlaneVis);
    this.world.extraBlockers.push(this.tower.group);
    const top = this.tower.center.clone();
    top.y = this.tower.topY;
    this.loot.spawnChest('tower', top.add(new THREE.Vector3(0.4, 0, 0.3)), 'rare', 0.6, true, true);
    avoid.push(this.tower.center);
    const holeAt = this.findOpenSpot(13, 21, avoid, 0x401e);
    if (holeAt) { this.world.underground.addEntrance('home', holeAt); avoid.push(holeAt); }
    const xAt = this.findOpenSpot(8, 12, avoid, 0x7ea5);
    if (xAt) this.loot.addTreasure('home-x', xAt, 'rare');
    this.world.underground.onPopulate = (net) => this.populateNetwork(net);
    this.riftSpot = this.findOpenSpot(20, 30, avoid, 0x5ad0);
    if (this.riftSpot) avoid.push(this.riftSpot);
    const mouthAt = this.findOpenSpot(34, 60, avoid, 0xca7e5);
    if (mouthAt) {
      const yaw = Math.atan2(-mouthAt.x, -mouthAt.z); // opening faces home
      for (const c of this.world.caverns.buildMouth(mouthAt, yaw, (x, z) => this.world.groundAt(x, z))) this.world.dynamicColliders.push(c);
      avoid.push(mouthAt);
    }
    this.scene.add(this.lantern);
    this.headlamp.castShadow = false;
    this.scene.add(this.headlamp, this.headlamp.target);
    this.wireNetwork();

    // Player + saved progress
    const save = loadSave();
    this.upgrades = new Upgrades(save.upgrades);
    this.campsCleared = save.campsCleared;
    this.ratsKilled = save.ratsKilled;
    for (const g of save.caveGear) if (g in CAVE_ITEMS) this.caveGear.add(g as CaveItemId);
    this.hearts = save.hearts;
    this.glowsticks = save.glowsticks;
    this.applyCaveGear();
    this.armiesBeaten = save.armiesBeaten;
    this.darkBeaten = save.darkBeaten;
    this.islandVisited = save.islandVisited;
    this.throneFound = save.throneFound;
    this.throneKingBeaten = save.throneKingBeaten;
    this.backroomsBeaten = save.backroomsBeaten;
    this.treehouse = save.treehouse;
    this.buildDoghouse();
    this.buildForestGate();
    this.buildDeepPortal();
    document.getElementById('deep-btn')?.addEventListener('click', () => this.openDeepPick());
    this.castleKey = save.castleKey;
    this.dungeonOpen = save.dungeonOpen;
    this.nextArmyAt = save.nextArmyAt || Game.ARMY_EVERY;
    this.applyThreat();
    this.player.hoard = save.hoard;
    this.player.wheelDistance = save.wheelDistance;
    this.journal = new Journal(save.journal);
    this.trinkets = new Set(save.trinkets);
    this.world.home.setStash(save.hoard);
    this.world.home.setTrinkets([...this.trinkets]);
    for (const [id, n] of Object.entries(save.weapons)) if ((FOOT_IDS as readonly string[]).includes(id)) this.arsenal.ammo.set(id as FootWeaponId, n);
    for (const id of save.golden) if ((FOOT_IDS as readonly string[]).includes(id)) { this.golden.add(id as FootWeaponId); this.player.model.gildWeapon(id as FootWeaponId); }
    for (const id of save.balls) if (id in BALLS) this.ownedBalls.add(id as BallId);
    // Already beat the King before the Seed Sniper existed? Here's your trophy.
    if (this.armiesBeaten > 0 && !this.arsenal.owns('sniper')) {
      this.arsenal.give('sniper');
      setTimeout(() => this.hud.toast('🎯 For beating the King Rat: the SEED SNIPER is yours (key 8)! RMB scopes in and slows time.'), 4000);
    }
    this.openRift(false); // the Shadowlands rift is open from the start: no need to beat the rat army first
    if (this.darkBeaten > 0) this.openLevel3(false);
    if (save.flag) this.flag.plant(new THREE.Vector3(...save.flag), 0);
    if (save.ball in BALLS && this.ownedBalls.has(save.ball as BallId)) this.ball.setVariant(save.ball as BallId, this.appearance.accessoryColor);
    this.player.teleport(this.world.spawnPoint, this.world.home.spawnYaw);
    this.rig.yaw = this.world.home.spawnYaw;
    this.scene.add(this.player.model.root);

    this.world.chunks.primeAround(this.player.pos, 1);
    this.collectibles.spawnAround(this.player.pos, CONFIG.collectibles.initial);

    this.input = new Input(renderer.domElement);
    window.addEventListener('pointerdown', () => audio.unlock());
    window.addEventListener('keydown', () => audio.unlock());
    // Coming back to the tab / window: wake the audio back up
    window.addEventListener('focus', () => audio.unlock());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) audio.unlock(); });
    this.hud = new HUD(() => this.resume(), () => this.openCustomize(), () => this.openStore(), () => this.openMultiplayer(), () => this.openArenaPick());
    this.storePanel = new StorePanel(() => this.closeMenu(), (ok) => audio.play(ok ? 'pickup' : 'click', { vol: ok ? 1 : 0.6 }));
    this.upgradePanel = new UpgradePanel(() => this.closeMenu(), (ok) => audio.play(ok ? 'upgrade' : 'dry-fire', { vol: ok ? 1 : 0.8 }));
    this.customize = new CustomizeMenu((a) => this.applyAppearance(a), () => this.closeMenu());
    this.journalPanel = new JournalPanel(this.journal, () => this.closeMenu());
    this.treehousePanel = new TreehousePanel(() => this.closeMenu(), (ok) => audio.play(ok ? 'pickup' : 'click', { vol: ok ? 1 : 0.6 }));
    this.yardPanel = new YardPanel(() => this.closeMenu(), (ok) => audio.play(ok ? 'pickup' : 'click', { vol: ok ? 1 : 0.6 }));
    this.arcade = new ArcadePanel(() => this.closeMenu(), (e) => audio.play(e === 'win' ? 'chime' : e === 'buy' ? 'pickup' : 'click', { vol: e === 'bad' ? 0.6 : 1 }));
    this.input.onLockChange((locked) => {
      if (locked) this.hasLockedOnce = true;
      else if (this.hasLockedOnce && this.running) this.pause();
    });
    this.refreshNetBadge();
    this.hud.showOverlay('start');
    this.refreshHud();
  }

  start(): void {
    void this.net.start();
    requestAnimationFrame((t) => {
      this.lastTime = t / 1000;
      requestAnimationFrame(this.frame);
    });
  }

  // ---------------- Menus & flow ----------------

  private resume(): void {
    audio.unlock();
    this.input.releaseAll();
    if (audio.muted) setTimeout(() => this.hud.toast('🔇 Sound is muted. Press M to turn it back on.'), 300);
    if (!this.started) {
      setTimeout(() => this.hud.toast('🎯 A weapon rack and the 🟠 Battle Ball dock are right by the burrow. Light beams out in the wild mark supply crates 🎁'), 800);
    }
    this.running = true;
    this.started = true;
    this.hud.showOverlay(null);
    this.input.requestLock();
  }

  private pause(): void {
    this.running = false;
    this.input.releaseAll();
    this.hud.showOverlay('pause');
    this.saveProgress();
  }

  private get menuOpen(): boolean {
    return this.customize.isOpen || this.journalPanel.isOpen || this.storePanel.isOpen || this.upgradePanel.isOpen || this.multiplayerMenu.isOpen || this.treehousePanel.isOpen || this.arcade.isOpen || this.yardPanel.isOpen || this.pianoPanel.isOpen || this.pcPanel.isOpen;
  }

  private enterMenu(): void {
    this.running = false;
    this.input.releaseAll();
    this.hud.showOverlay(null);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private openCustomize(): void {
    this.enterMenu();
    this.customize.open(this.appearance);
  }

  private openMultiplayer(): void {
    this.enterMenu();
    this.multiplayerMenu.open();
  }

  /** 👗 A closet you built: buy special hats, glasses and wearables (they go on right away, and stay in Customize). */
  private openCloset(): void {
    this.enterMenu();
    this.storePanel.open({
      seeds: () => this.player.hoard + this.player.pouch,
      items: () => CLOSET.map((c): StoreItem => {
        const own = ownsWearable(c.id);
        const worn = c.kind === 'hat' ? this.appearance.hat === c.id : this.appearance.accessories.includes(c.id as Accessory);
        return { id: c.id, cat: c.kind, icon: c.icon, name: c.name, desc: c.desc, price: own ? 0 : c.price, action: !own ? 'Buy' : worn ? 'Take off' : 'Wear', enabled: true, tag: own ? 'Yours' : undefined };
      }),
      buy: (id) => {
        const c = CLOSET.find((x) => x.id === id);
        if (!c) return { ok: false, msg: '?' };
        if (!ownsWearable(id)) {
          if (!this.spendSeeds(c.price)) return { ok: false, msg: `Not enough seeds: you need ${c.price - this.seedsTotal()} more.` };
          buyWearable(id);
          this.saveProgress();
        }
        // Put it on (or take it off)
        const a = this.appearance;
        if (c.kind === 'hat') this.applyAppearance({ ...a, hat: a.hat === id ? 'none' : (id as Hat) });
        else {
          const acc = id as Accessory, has = a.accessories.includes(acc);
          this.applyAppearance({ ...a, accessories: has ? a.accessories.filter((x) => x !== acc) : [...a.accessories, acc] });
        }
        const on = c.kind === 'hat' ? this.appearance.hat === id : this.appearance.accessories.includes(id as Accessory);
        return { ok: true, msg: on ? `${c.icon} You're wearing the ${c.name}! (Change it any time in Customize, C)` : `Took off the ${c.name}.` };
      },
    }, {
      title: '👗 The Closet',
      cats: [{ id: 'hat', label: '🎩 Hats' }, { id: 'glasses', label: '😎 Glasses' }, { id: 'wear', label: '✨ Cool stuff' }],
      foot: 'Bought things are yours for good: wear them from here or the Customize menu (C).',
      close: 'Close (Esc)',
    });
  }

  private openStore(): void {
    this.enterMenu();
    this.storePanel.open({
      seeds: () => this.player.hoard + this.player.pouch,
      items: () => this.storeItems(),
      buy: (id) => this.buy(id),
    });
  }

  private openUpgrades(): void {
    this.enterMenu();
    this.upgradePanel.open({
      seeds: () => this.player.hoard + this.player.pouch,
      owns: (id) => this.arsenal.owns(id),
      upgrades: this.upgrades,
      buy: (id, stat: UpgradeStat) => {
        if (!this.arsenal.owns(id)) return { ok: false, msg: 'Find or buy this weapon first.' };
        const cost = this.upgrades.cost(id, stat);
        if (cost === null) return { ok: false, msg: 'Already maxed out!' };
        if (!this.spendSeeds(cost)) return { ok: false, msg: `Not enough seeds: you need ${cost - (this.player.hoard + this.player.pouch)} more.` };
        this.upgrades.raise(id, stat);
        this.saveProgress();
        return { ok: true, msg: `${WEAPONS[id].icon} ${WEAPONS[id].name}: ${STAT_INFO[stat].name} is now level ${this.upgrades.level(id, stat)}!` };
      },
    }, this.arsenal.equipped);
  }

  private openJournal(): void {
    this.enterMenu();
    this.journalPanel.open();
  }

  private closeMenu(): void {
    if (this.started) this.resume();
    else this.hud.showOverlay('start');
  }

  private applyAppearance(a: HamsterAppearance): void {
    this.appearance = a;
    saveAppearance(a);
    this.player.model.setAppearance(a);
    this.ball.setVariant(this.ball.variant, a.accessoryColor);
    this.pickups.setDockAccent(a.accessoryColor);
    this.net.setProfile({ name: a.name, appearance: a });
    this.hud.toast(`Looking good, ${a.name}!`);
  }

  private qualityLabel(): string {
    return `Graphics: ${this.pipeline.quality}`;
  }

  private applyQuality(): void {
    const s = this.pipeline.settings;
    this.world.chunks.viewRadius = s.viewRadius;
    this.player.model.setFurDetail(s.furStep);
    this.world.chunks.setGrassDensity(s.grassDensity);
    this.world.sky.sun.shadow.mapSize.set(s.shadowMap, s.shadowMap);
    this.world.sky.sun.shadow.map?.dispose();
    this.world.sky.sun.shadow.map = null;
  }

  private cycleQuality(): void {
    const next = QUALITY_ORDER[(QUALITY_ORDER.indexOf(this.pipeline.quality) + 1) % QUALITY_ORDER.length];
    this.pipeline.setQuality(next);
    localStorage.setItem('hamster-sim/quality', next);
    this.applyQuality();
    this.hud.toast(`Graphics quality: ${next}`);
    this.refreshNetBadge();
  }

  private wireNetwork(): void {
    this.net.onStatus.add(() => this.hud && this.refreshNetBadge());
    this.net.onSession.add(() => this.onNetSession());
    this.net.onGame.add((from, m) => this.onGameMsg(from, m));
    this.net.onBecameHost.add(() => {
      this.raiders.setPuppet(false);
      if (this.net.peerCount) {
        this.hud.toast('👑 You are now the host: the rats follow your world.');
        this.net.send({ type: 'flags', prog: { rift: !!this.shadow.homeRift, level3: this.level3Open }, door: this.dungeonOpen || this.sharedDoor });
      }
    });
    this.net.onPeerJoined.add((p) => {
      this.remotes.add(p);
      this.bossSentKey = ''; // tell the newcomer our boss save
      this.hud.toast(`🐹 ${p.name} scurried in!`);
      // Host: tell the newcomer what's open in this world
      if (this.net.isHost) this.net.send({ type: 'flags', prog: { rift: !!this.shadow.homeRift, level3: this.level3Open }, door: this.dungeonOpen || this.sharedDoor }, p.id);
    });
    this.net.onPeerAppearance.add((id, a) => this.remotes.setAppearance(id, a));
    this.net.onPeerLeft.add((id) => {
      if (this.net.inSession) this.hud.toast(`👋 ${this.net.nameOf(id)} left the game.`);
      this.remotes.remove(id);
      if (this.peerBoss.delete(id)) this.recomputeBoss();
    });
    this.net.onRemoteState.add((s) => this.remotes.push(s));
    this.net.onWorldSyncRequested.add((peerId) =>
      this.net.sendWorldSync(peerId, this.world.seed, this.collectibles.snapshot(), this.world.sky.time));
    // TODO(multiplayer): if the host's seed differs from ours, rebuild the World with it.
    this.net.onWorldSync.add((_seed, _items, dayTime) => (this.world.sky.time = dayTime));
    this.collectibles.onGrantedToMe.add((kind) => this.award(kind));
    // Combat: render other players' shots; take hits they report on us.
    this.net.onFire.add((_from, w, o, target, charge) => this.combat.fire(w, new THREE.Vector3(...o), new THREE.Vector3(...target), true, charge));
    this.net.onHit.add((from, dmg, _w, dir) => this.takeDamage(dmg, from, new THREE.Vector3(...dir)));
    this.net.onKnockout.add((victim, by) => {
      if (this.pvp) this.pvp.kills.set(by, (this.pvp.kills.get(by) ?? 0) + 1);
      if (by === this.net.localId) this.hud.toast(this.pvp ? `💥 You knocked out ${this.net.nameOf(victim)}!` : 'You knocked out a rival hamster!');
      else if (victim !== this.net.localId) this.hud.toast('A hamster got knocked out!');
    });
  }

  // ---------------- Multiplayer: shared raiders ----------------

  /** Our hamster for the network: the basics plus sneaking, the plane, and whether rats can see/hear us. */
  private netSnapshot(): ReturnType<Player['snapshot']> {
    const p = this.player;
    const s = p.snapshot();
    if (p.sneaking) s.flags |= ANIM_FLAGS.SNEAK;
    if (this.koTimer > 0 || this.inHeaven || this.inTree) s.flags |= ANIM_FLAGS.INACTIVE;
    if (this.inCave && this.lanternOn) s.flags |= ANIM_FLAGS.LIT;
    if (this.world.home.isInside(p.pos)) s.flags |= ANIM_FLAGS.SAFE;
    if (p.mode === 'ride' && this.riding) {
      s.flags |= ANIM_FLAGS.RIDING;
      s.ride = this.riding.id;
    }
    if (p.mode === 'plane') {
      const pl = this.plane, q = pl.group.quaternion;
      s.flags |= ANIM_FLAGS.IN_PLANE;
      s.pl = [pl.pos.x, pl.pos.y, pl.pos.z, q.x, q.y, q.z, q.w, pl.throttle].map((n) => +n.toFixed(3));
    }
    const nz = this.playerNoise();
    if (nz > 0) s.nz = +nz.toFixed(1);
    return s;
  }

  /** Everyone the raiders can chase: you, plus (when hosting) every other player. */
  private raiderTargets(): RaiderTarget[] {
    const p = this.player;
    const inBall = p.mode === 'ball';
    const out: RaiderTarget[] = [{
      id: this.net.localId,
      local: true,
      center: inBall ? this.ball.center : p.pos.clone().add(new THREE.Vector3(0, 0.18, 0)),
      feet: inBall ? this.ball.body.pos : p.pos,
      radius: inBall ? BALL.radius : 0.25,
      vel: inBall ? this.ball.body.vel : p.body.vel,
      active: (p.mode === 'normal' || inBall) && this.koTimer <= 0 && !this.inHeaven && !this.inTree,
      safe: this.world.home.isInside(p.pos) || Math.hypot(p.pos.x, p.pos.z) < 14,
      lit: this.inCave && this.lanternOn,
      noise: this.playerNoise(),
      sneak: p.mode === 'normal' && p.sneaking,
    }];
    if (this.net.role === 'host') {
      for (const r of this.remotes.infos()) {
        const f = r.flags;
        const ball = (f & ANIM_FLAGS.IN_BALL) !== 0;
        out.push({
          id: r.id,
          center: r.feet.clone().add(new THREE.Vector3(0, ball ? BALL.radius : 0.18, 0)),
          feet: r.feet,
          radius: ball ? BALL.radius : 0.25,
          vel: r.vel,
          active: (f & (ANIM_FLAGS.INACTIVE | ANIM_FLAGS.IN_PLANE)) === 0,
          safe: (f & ANIM_FLAGS.SAFE) !== 0 || Math.hypot(r.feet.x, r.feet.z) < 14,
          lit: (f & ANIM_FLAGS.LIT) !== 0,
          noise: r.noise,
          sneak: (f & ANIM_FLAGS.SNEAK) !== 0,
        });
      }
    }
    return out;
  }

  /** A raider bit you (or a pebble hit you). */
  private applyRatHit(dmg: number, dir: THREE.Vector3, knock: number): void {
    const p = this.player;
    this.takeDamage(dmg, 'raider', new THREE.Vector3());
    const body = p.mode === 'ball' ? this.ball.body : p.body;
    body.vel.addScaledVector(dir, knock);
    if (knock > 3) { body.vel.y = Math.max(body.vel.y, knock * 0.6); body.grounded = false; }
    if (p.mode === 'normal') p.knock = Math.max(p.knock, 0.25);
    this.shake = Math.max(this.shake, Math.min(0.4, dmg / 40));
  }

  /** You knocked out a raider: count it and drop its loot. */
  private ratKillReward(kind: RaiderKind, pos: THREE.Vector3): void {
    this.countRatKill();
    const at = pos.clone().add(new THREE.Vector3(0, 0.3, 0));
    if (kind === 'brute') {
      this.loot.spawnDrop(this.rollDropHere(), at);
      this.loot.spawnDrop(this.rollDropHere(), at);
      if (Math.random() < 0.4) this.loot.dropChest(pos, 'rare');
    } else if (Math.random() < (kind === 'slinger' ? 0.55 : 0.45)) this.loot.spawnDrop(this.rollDropHere(), at);
  }

  /** A camp (or guard squad) was wiped out: everyone nearby gets their own reward. */
  private denClearedReward(pos: THREE.Vector3, brute: boolean, army: boolean, guard: boolean): void {
    if (army) return; // the army's ranks: the King is the real prize
    if (guard) {
      // A guard squad down: a few seeds, but more guards come on duty later
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const sp = new THREE.Vector3(pos.x + Math.cos(a) * 0.8, pos.y, pos.z + Math.sin(a) * 0.8);
        if (Math.abs(this.world.groundAt(sp.x, sp.z) - pos.y) < 0.5) sp.y = this.world.groundAt(sp.x, sp.z);
        this.collectibles.spawnAt(sp, 'seed');
      }
      this.hud.toast('🐀 That guard squad is down! (More will come on duty later.)');
      return;
    }
    if (!inForest(pos.x)) this.onCampCleared();
    this.hud.banner('#ffd23c', 'Rat camp cleared!', 'Their stolen seed hoard is yours');
    audio.play('loot', { at: pos, pitch: 2 });
    this.loot.dropChest(pos.clone().add(new THREE.Vector3(1, 0, 0)), brute ? 'epic' : 'rare');
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const sp = new THREE.Vector3(pos.x + 0.9 + Math.cos(a) * 0.6, 0, pos.z + 0.7 + Math.sin(a) * 0.6);
      sp.y = this.world.groundAt(sp.x, sp.z);
      this.collectibles.spawnAt(sp, 'seed');
    }
    this.discover('rat');
  }

  /** A noise rats might hear (engine, sonar, mining…). Guests forward it to the host, who runs the rats. */
  private makeNoise(at: THREE.Vector3, r: number, amount: number): void {
    this.raiders.hear(at, r, amount);
    if (this.net.role === 'guest') this.net.toHost({ type: 'noise', p: [at.x, at.y, at.z], r, a: amount });
  }

  private enemySendT = 0;
  private whereT = 0;

  /** Host: send each guest the raiders near them (~10/s); keep the public listing's "where" fresh. */
  private hostNetTick(dt: number): void {
    if (this.net.role !== 'host') return;
    this.whereT -= dt;
    if (this.whereT <= 0) {
      this.whereT = 2;
      this.net.setWhere(this.whereLabel());
    }
    if (!this.net.peerCount) return;
    this.enemySendT -= dt;
    if (this.enemySendT <= 0) {
      this.enemySendT = 0.1;
      for (const r of this.remotes.infos()) this.net.send({ type: 'enemies', e: this.raiders.netEntries(r.feet) }, r.id, false);
    }
  }

  private whereLabel(): string {
    const p = this.player.pos;
    if (inBackrooms(p.x, p.z)) return '🟨 The Backrooms';
    if (inDungeon(p.x, p.z)) return '🕯️ The Dungeons';
    if (inIsland(p.z)) return '🏝️ Rat Island';
    if (inShadowlands(p.z)) return '🌑 The Shadowlands';
    if (this.inCave) return '⛏️ Deep Caverns';
    if (this.under) return '🕳️ Tunnels';
    if (nearAirport(p.x, p.z)) return '✈️ Rat Airfield';
    return '🌻 The Garden';
  }

  /** This world opens up everything any player in it has unlocked (just for this session). */
  private openProgress(prog: { rift: boolean; level3: boolean }): void {
    if (prog.rift && !this.shadow.homeRift) this.openRift(false);
    if (prog.level3 && !this.level3Open) this.openLevel3(false);
  }

  private sharedDoor = false;
  private bossWaitToastAt = -999;

  private onGameMsg(from: string, m: GameMsg): void {
    const v = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);
    switch (m.type) {
      case 'pvp':
        this.onPvpMsg(from, m);
        break;
      case 'boss':
        this.onBossMsg(from, m);
        break;
      case 'deep':
        this.onDeepMsg(from, m);
        break;
      case 'enemies':
        if (this.net.role === 'guest' && Array.isArray(m.e)) this.raiders.applyNet(m.e.slice(0, 200));
        break;
      case 'enemy-hit':
        this.raiders.remoteHit(String(m.id), Math.max(0, Number(m.dmg) || 0), v(m.dir), { splash: !!m.splash, weapon: m.w, impulse: Math.min(20, Number(m.impulse) || 0) }, from);
        break;
      case 'enemy-killed':
        if (m.by === this.net.localId) this.ratKillReward(RAIDER_KINDS[m.kind] ?? 'scout', v(m.p));
        break;
      case 'rat-hit':
        this.applyRatHit(Math.min(80, Math.max(0, Number(m.dmg) || 0)), v(m.dir), Math.min(10, Number(m.knock) || 0));
        break;
      case 'den-cleared': {
        const at = v(m.p);
        if (at.distanceTo(this.player.pos) < 90) this.denClearedReward(at, m.brute, false, m.guard);
        break;
      }
      case 'pebble':
        this.raiders.showPebble(v(m.o), v(m.v));
        break;
      case 'toast':
        this.hud.toast(String(m.text).slice(0, 200));
        break;
      case 'door':
        this.sharedDoor = true;
        if (this.level3.islandBuilt && !this.level3.doorOpen) this.level3.openDoor();
        break;
      case 'noise':
        this.raiders.hear(v(m.p), Math.min(30, Number(m.r) || 0), Math.min(2, Number(m.a) || 0));
        break;
      case 'prog':
        // A guest's unlocks open up our (the host's) world too; tell everyone what's open
        this.openProgress(m.prog);
        this.net.send({ type: 'flags', prog: { rift: !!this.shadow.homeRift, level3: this.level3Open }, door: this.dungeonOpen || this.sharedDoor });
        break;
      case 'flags':
        this.openProgress(m.prog);
        if (m.door) { this.sharedDoor = true; if (this.level3.islandBuilt) this.level3.openDoor(true); }
        break;
    }
  }

  /** Role changed (hosting, joined someone, back to solo): who runs the raiders. */
  private onNetSession(): void {
    this.raiders.setPuppet(this.net.role === 'guest');
    this.refreshNetBadge();
  }

  /** Voice chat: push-to-talk, the 🔊 over whoever's talking, and the HUD pill. */
  private updateVoice(): void {
    const v = this.voice;
    // Voice just works: it starts by itself in a game and the browser asks once for the mic
    if (v.hasMic && !this.voiceMicWas) this.hud.toast('🎙️ Voice chat is on: just talk! 0 mutes everyone · K to mute one player.');
    if (v.micDenied && !this.voiceDeniedWas) this.hud.toast('🎧 Microphone blocked: you can hear everyone but they can\'t hear you. Allow it with the 🔒 icon in the address bar, then press "Allow microphone" in the Multiplayer menu (K).');
    this.voiceMicWas = v.hasMic;
    this.voiceDeniedWas = v.micDenied;
    this.talkWasHeld = this.talkHeld;
    v.update(this.talkHeld);
    this.voiceWasOn = v.enabled;
    for (const r of this.net.players()) if (!r.you) this.remotes.setSpeaking(r.id, v.isSpeaking(r.id));
    if (!v.enabled) { this.hud.setVoice(null); return; }
    let text: string;
    if (v.transmitting) text = v.speaking ? '🎙️ Talking…' : '🎙️ Voice on';
    else if (v.micDenied) text = '🎧 Listening only (mic blocked)';
    else if (v.micMuted) text = '🤐 Your mic is muted';
    else text = '🎙️ Allow the microphone to talk';
    text += v.muteAll ? ' · 🔇 Everyone muted (0)' : ' · 0 mutes all';
    this.hud.setVoice(text, v.transmitting);
  }

  /** 0: mute / unmute everyone in voice chat. */
  private toggleMuteAll(): void {
    const v = this.voice;
    if (!v.enabled) return;
    v.setMuteAll(!v.muteAll);
    audio.play('click');
    this.hud.toast(v.muteAll ? '🔇 Everyone is muted. Press 0 to hear them again.' : '🔈 Everyone unmuted (anyone you muted by name stays muted).');
  }

  private refreshNetBadge(): void {
    const n = this.net;
    let text = 'Single-player';
    if (n.role === 'host') text = `👑 Hosting ${n.code} · ${1 + n.peerCount} 🐹 · ${n.isPublic ? 'public' : 'private'}`;
    else if (n.role === 'guest') text = n.status === 'online' ? `🎮 In ${n.code} · ${1 + n.peerCount} 🐹` : `⏳ Joining ${n.code}…`;
    this.hud.setNetText(`${text} · K: multiplayer · ${this.qualityLabel()}`);
  }

  /** Boss fights are solo for now: in a multiplayer game the King's army and the Dark Rat wait. */
  private get bossesPaused(): boolean {
    return false; // boss fights work in multiplayer now (shared health, see "Shared boss fights")
  }

  // ---------------- Battle Ball ----------------

  private toggleBall(): void {
    const p = this.player;
    if (p.mode === 'ball') {
      if (this.world.terrain.waterDepth(this.ball.body.pos.x, this.ball.body.pos.z) > 0.3) {
        this.hud.toast("Can't hop out over deep water!");
        return;
      }
      this.exitBall();
      return;
    }
    if (p.mode !== 'normal') return;
    if (this.inTree) {
      this.hud.toast('🌳 No room for a Battle Ball in the treehouse!');
      return;
    }
    if (this.inHeaven) {
      this.hud.toast('👼 No Battle Balls in heaven. Run!');
      return;
    }
    if (this.under) {
      this.hud.toast("It's too cramped down here for the Battle Ball!");
      return;
    }
    if (this.inCave) {
      this.hud.toast('🔦 The Battle Ball is far too loud for the caverns. Sneak!');
      return;
    }
    if (this.ballLockout > 0) {
      this.hud.toast(`Ball repairing… ${Math.ceil(this.ballLockout)}s`);
      return;
    }
    p.mode = 'ball';
    p.action = null;
    p.dandelion = null;
    this.ball.enter(p.pos, p.body.vel);
    audio.play('ball-in', { at: p.pos });
    this.particles.emit('sparkle', p.pos.clone().add(new THREE.Vector3(0, 0.5, 0)), 20, undefined, 1);
    if (this.ball.isCar) {
      this.hud.toast('🧀 Cheese Car! W/S drive · steer with the mouse · A/D or mouse steer · hold E to drift · 1–9 + LMB fire your own weapons · B to hop out');
    } else if (!this.shownBallHelp) {
      this.shownBallHelp = true;
      this.hud.toast('Battle Ball deployed! LMB fire · 1–4 / Q switch weapon · RMB acorn mortar · F burr mine · Shift boost · B to hop out');
    }
  }

  private exitBall(): void {
    const p = this.player;
    p.mode = 'normal';
    this.ball.exit();
    audio.play('ball-out', { at: this.ball.body.pos });
    p.teleport(this.ball.body.pos.clone(), p.yaw);
    p.body.vel.copy(this.ball.body.vel).multiplyScalar(0.4);
    p.ballSnapshot = null;
  }

  /** Damage from another player (or anything else that hurts). Armor first, then health. */
  takeDamage(dmg: number, from: string, dir: THREE.Vector3): void {
    const p = this.player;
    if (this.koTimer > 0 || this.inHeaven || this.inTree || this.spawnGrace > 0) return;
    this.sinceHurt = 0;
    let rest = dmg;
    if (p.mode === 'ball') {
      rest = this.ball.takeDamage(dmg);
      this.ball.body.vel.addScaledVector(dir, Math.min(6, dmg * 0.15));
      if (this.ball.armor <= 0) {
        this.particles.emit('sparkle', this.ball.center, 30, undefined, 1.5);
        this.particles.emit('chip', this.ball.center, 16, undefined, 1.5);
        this.hud.toast('💥 Your ball cracked! Repairing…');
        audio.play('shatter', { at: this.ball.center });
        this.ballLockout = BALL.redeployDelay;
        this.exitBall();
      }
    } else {
      p.body.vel.addScaledVector(dir, Math.min(6, dmg * 0.2));
      p.model.trigger('startle');
    }
    if (this.shield > 0 && rest > 0) {
      const s = Math.min(this.shield, rest);
      this.shield -= s;
      rest -= s;
      if (this.shield <= 0) { audio.play('shatter', { at: p.pos, vol: 0.5 }); this.hud.toast('🛡️ Shield broken!'); }
    }
    this.hp -= rest;
    audio.play(p.mode === 'ball' ? 'ball-hit' : 'hit-flesh', { at: p.pos });
    if (p.mode !== 'ball' && rest > 0) audio.play('hurt', { at: p.pos, vol: Math.min(1.2, 0.5 + rest / 30), pitch: 0.9 + Math.random() * 0.2 });
    this.hud.setDanger(true);
    if (this.hp <= 0) {
      this.hp = 0;
      this.koTimer = 3;
      if (p.mode === 'ball') this.exitBall();
      p.mode = 'sleep';
      p.action = null;
      this.hud.setSleeping(true);
      if (this.pvp) this.pvp.kills.set(from, (this.pvp.kills.get(from) ?? 0) + 1);
      this.hud.toast(this.arena ? '😵 Knocked out in the arena!' : this.pvp ? '😵 Knocked out! Back in 3 seconds…' : this.deep ? '😵 It got you…' : this.flicker ? '😵 It got you…' : this.throneFight ? '😵 The King knocked you out…' : '😵 You were knocked out… heading back to your base.');
      audio.stinger('defeat');
      this.net.sendKnockout(from);
    }
  }

  private discover(id: string): void {
    const e = this.journal.discover(id);
    if (e) {
      audio.play('chime', { vol: 0.7 });
      this.hud.toast(`📖 New journal entry: ${e.name}`);
      this.saveProgress();
    }
  }

  // ---------------- Frame loop ----------------

  private frame = (timeMs: number): void => {
    requestAnimationFrame(this.frame);
    const now = timeMs / 1000;
    const dt = Math.min(now - this.lastTime, 0.1);
    this.lastTime = now;

    const inp = this.input.sample();
    this.talkHeld = inp.talkHeld;
    if (inp.muteAllPressed) this.toggleMuteAll();
    if (inp.journalPressed) {
      if (this.journalPanel.isOpen) this.journalPanel.close();
      else if (!this.menuOpen) this.openJournal();
    }
    if (inp.customizePressed && !this.menuOpen) this.openCustomize();
    if (inp.multiplayerPressed && !this.menuOpen) this.openMultiplayer();
    if (inp.storePressed) {
      if (this.storePanel.isOpen) this.storePanel.close();
      else if (!this.menuOpen) this.openStore();
    }
    if (inp.upgradePressed) {
      if (this.upgradePanel.isOpen) this.upgradePanel.close();
      else if (!this.menuOpen) this.openUpgrades();
    }
    if (inp.mutePressed) this.hud.toast(audio.toggleMute() ? '🔇 Sound off (N)' : '🔊 Sound on (N)');

    if (this.running) {
      this.edges.jump ||= inp.jumpPressed;
      this.edges.interact ||= inp.interactPressed;
      this.edges.eat ||= inp.eatPressed;
      this.edges.decoy ||= inp.decoyPressed;
      this.edges.ball ||= inp.ballPressed;
      this.edges.boost ||= inp.boostPressed;
      this.edges.alt ||= inp.altPressed;
      // In the battle ball, tapping Q still cycles weapons (on release); holding it opens the emote wheel
      const ballGuns = this.player.mode === 'ball' && !this.ball.isCar;
      if (inp.emoteHeld) this.qHeldT += dt;
      else {
        if (this.qHeldT > 0 && ballGuns && !this.emoteWheel.isOpen && this.qHeldT < Game.EMOTE_HOLD) this.edges.cycle = true;
        this.qHeldT = 0;
      }
      this.edges.grapple ||= inp.grapplePressed;
      this.edges.build ||= inp.buildPressed;
      this.edges.rot ||= inp.cyclePressed;
      this.edges.click ||= inp.firePressed || (inp.fireHeld && !this.lastFireFrame);
      this.lastFireFrame = inp.fireHeld;
      // With the emote wheel open, 1–5 flip between wheels instead of picking a weapon
      if (inp.weaponSelect >= 0 && this.emoteWheel.isOpen) {
        if (this.emoteWheel.setPage(inp.weaponSelect)) audio.play('click', { pitch: 1.1 + inp.weaponSelect * 0.12, vol: 0.6 });
      } else if (inp.weaponSelect >= 0 && this.pvpVote && inp.weaponSelect < this.pvpVote.opts.length) this.castBallot(inp.weaponSelect);
      else if (inp.weaponSelect >= 0) this.edges.select = inp.weaponSelect;
      if (inp.qualityPressed) this.cycleQuality();
      if (inp.flagPressed) this.plantFlag(true);
      if (inp.teleportPressed) this.useTeleport();
      if (inp.homePressed && this.yardTool && this.inTree) this.yardLevel();
      else if (inp.homePressed) {
        const h = this.homeTarget();
        this.rig.yaw = Math.atan2(h.x - this.player.pos.x, h.z - this.player.pos.z);
      }
      // Emote wheel: hold Q (on foot, in a ball or the Cheese Car, or flying a plane);
      // the mouse picks an emote instead of turning the camera
      let lookX = inp.lookDX, lookY = inp.lookDY;
      const m = this.player.mode;
      const canEmote = (m === 'normal' || m === 'ball' || m === 'plane' || m === 'ride') && !this.menuOpen && !this.scoped && this.koTimer <= 0 && !this.yardTool;
      if (!inp.emoteHeld) this.wheelLatch = false;
      if (inp.emoteHeld && canEmote && !this.emoteWheel.isOpen && !this.wheelLatch && (!ballGuns || this.qHeldT >= Game.EMOTE_HOLD)) {
        this.emoteWheel.open();
        this.wheelOpenedAt = performance.now();
        audio.play('click', { pitch: 1.4, vol: 0.6 });
      }
      let zoom = inp.zoomDelta;
      if (this.emoteWheel.isOpen) {
        const W = this.emoteWheel;
        W.feed(lookX, lookY);
        lookX = lookY = 0;
        // Scrolling (two-finger scroll on a trackpad, or the mouse wheel) steps round the wheel
        if (zoom) { W.step(zoom); audio.play('click', { pitch: 1.8, vol: 0.3 }); }
        zoom = 0;
        // Clicks and right-clicks belong to the wheel while it's up (no shooting / scoping)
        const click = inp.firePressed, cancel = inp.altPressed;
        inp.fireHeld = false;
        this.edges.alt = false;
        this.edges.click = false;
        const finish = () => {
          const pick = W.close();
          if (pick) this.startDance(pick);
          // Open the wheel and close it without picking to stop dancing
          else if (this.dance) this.stopDance();
        };
        if (!canEmote) W.close();
        else if (!W.sticky) {
          if (!inp.emoteHeld) {
            // A quick tap with nothing picked keeps it open, so trackpads can use it
            if (performance.now() - this.wheelOpenedAt < 300 && !W.hasSelection) W.stick();
            else finish();
          }
        } else if (cancel) { W.close(); this.fireBlock = true; }
        else if (click || inp.cyclePressed) {
          finish();
          this.fireBlock = true; // don't fire the weapon with that click
          if (inp.cyclePressed) this.wheelLatch = true; // and don't reopen while Q is still down
        }
      }
      // After clicking on the wheel, ignore the mouse button until it's let go
      if (this.fireBlock) { if (!inp.fireHeld && !this.lastFireFrame) this.fireBlock = false; inp.fireHeld = false; }
      this.rig.applyLook(lookX, lookY, zoom);
      // Sniper scope bullet-time: the world slows to a crawl while you line up a shot
      const wantScale = this.scoped ? 0.3 : 1;
      this.timeScale += (wantScale - this.timeScale) * (1 - Math.exp(-(this.scoped ? 8 : 5) * dt));
      if (Math.abs(this.timeScale - wantScale) < 0.01) this.timeScale = wantScale;
      this.accumulator += dt * this.timeScale;
      while (this.accumulator >= STEP) {
        this.tick(STEP, inp);
        this.accumulator -= STEP;
      }
      this.elapsed += dt;
    }

    const alpha = this.running ? this.accumulator / STEP : 1;
    this.player.render(dt, alpha);
    this.renderPlane(dt, alpha);
    // Battle ball: aim at whatever is under the crosshair
    const inBall = this.player.mode === 'ball';
    const carGuns = inBall && this.ball.isCar;
    const armed = (this.player.mode === 'normal' || carGuns) && !!this.arsenal.equipped;
    this.player.model.setWeapon(armed ? this.arsenal.equipped : null);
    let locked: THREE.Vector3 | null = null;
    let aimAssisted = false;
    if (armed) {
      this.aim.copy(this.combat.aimPoint(this.camera, this.rig.actualDistance + 0.35));
      if (this.arsenal.equipped === 'straw') { locked = this.autoAim(WEAPONS.straw.speed); aimAssisted = true; }
      if (this.arsenal.equipped === 'rocket') {
        // Bazooka locks on too, except when you're looking down to rocket-jump
        const look = new THREE.Vector3();
        this.camera.getWorldDirection(look);
        if (look.y > -0.85) { locked = this.autoAim(WEAPONS.rocket.speed); aimAssisted = true; }
      }
      const m = this.player.model;
      const base = this.player.model.root.position;
      const yaw = Math.atan2(this.aim.x - base.x, this.aim.z - base.z);
      const from = m.weaponMuzzle(new THREE.Vector3());
      const pitch = Math.atan2(this.aim.y - from.y, Math.hypot(this.aim.x - from.x, this.aim.z - from.z));
      m.aimWeapon(Math.atan2(Math.sin(yaw - m.root.rotation.y), Math.cos(yaw - m.root.rotation.y)), pitch, this.arsenal.equipped === 'rocket');
      if (this.arsenal.equipped === 'squirt') m.setWeaponAmmo(this.arsenal.water / this.arsenal.maxAmmo('squirt'));
    }
    if (inBall || this.ball.deploy > 0) {
      if (inBall) {
        if (!carGuns) {
          this.aim.copy(this.combat.aimPoint(this.camera));
          if (this.ball.weapon === 'pea') { locked = this.autoAim(WEAPONS.pea.speed); aimAssisted = true; }
        }
        this.ball.aimAt(this.aim, dt);
      }
      this.ball.render(dt);
    }
    this.rig.heightOffset += ((inBall ? (carGuns ? 1.15 : 0.75) : armed ? 0.32 : 0) - this.rig.heightOffset) * (1 - Math.exp(-6 * dt));
    this.rig.minPitch = inBall ? -0.55 : armed ? -0.45 : -0.25;
    // Paragliding: camera slides under the hamster and flight instruments appear
    this.lastSprint = inp.sprint;
    this.updateUnderView(dt);
    if (inBall && this.rig.distance < 3.6) this.rig.distance += (3.6 - this.rig.distance) * (1 - Math.exp(-4 * dt));
    if (this.player.mode === 'plane') {
      // Chase cam behind the plane; you can look up and down a long way to steer
      this.rig.minPitch = -0.75;
      if (this.rig.distance < 6) this.rig.distance += (6 - this.rig.distance) * (1 - Math.exp(-3 * dt));
    }
    // Pea railgun charge zooms the view in
    this.updateScopeView(dt);
    const wantFov = (this.scoped ? 13 : 55 * (inBall ? 1 - 0.42 * this.ball.charge : 1)) + this.illusionFov;
    if (Math.abs(this.camera.fov - wantFov) > 0.01) {
      this.camera.fov += (wantFov - this.camera.fov) * (1 - Math.exp(-(this.scoped ? 22 : 10) * dt));
      this.camera.updateProjectionMatrix();
    }
    this.world.home.setWheelAngle(this.player.wheelAngle);
    const inside = this.world.home.isInside(this.player.pos);
    const focus = this.player.model.root.position;
    const inDun = inDungeon(this.player.pos.x, this.player.pos.z);
    this.lantern.intensity = this.under ? 3.2 : this.inCave && this.lanternOn ? 4 : inDun ? 3.5 : this.deep ? (this.deep.level.def.theme === 'halls' ? 0.5 : 1.4) : 0;
    this.lantern.distance = this.inCave ? 11 : 10;
    if (this.under || this.inCave || inDun || this.deep) {
      this.lantern.position.copy(this.player.model.root.position).add(new THREE.Vector3(0, this.inCave ? 1.1 : 1.3, 0));
      if (this.under) this.rig.distance = Math.min(this.rig.distance, 2.3);
    }
    this.renderCave(dt);
    const inShadow = inShadowlands(this.player.pos.z) && !this.inHeaven;
    this.world.sky.shadow = inShadow;
    this.shadow.update(dt, this.player.model.root.position, inShadow);
    this.tower.update(this.elapsed);
    this.flag.update(dt);
    this.renderGear(dt);
    this.world.update(dt, focus, this.camera, this.pipeline.renderer, inside, this.under ? this.under.e.pos : this.inCave && this.world.caverns.mouth ? this.world.caverns.mouth.pos : this.inHeaven || this.offMap ? this.world.spawnPoint : focus);
    this.collectibles.animate(this.elapsed, 1 - this.world.sky.light);
    this.remotes.localId = this.net.localId;
    this.remotes.localSeat = () => {
      const p = this.player;
      if (p.mode === 'ball' && this.ball.isCar) {
        const h = this.ball.heading;
        return { kind: 'car', seat: carPassengerSeat(this.ball.center, h), yaw: h, quat: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), h) };
      }
      if (p.mode === 'plane') { this.plane.group.updateMatrixWorld(); return { kind: 'plane', seat: this.plane.backSeat(), yaw: this.plane.yaw, quat: this.plane.group.quaternion.clone() }; }
      return null;
    };
    this.remotes.update(dt);
    // Someone hopped in (or out of) our car / plane
    const rider = this.net.peerCount ? this.remotes.riderOf(this.net.localId) : null;
    if (rider !== this.myRider) {
      if (rider) { this.hud.toast(`🐹 ${this.remotes.nameOf(rider)} hopped in for a ride!`); audio.play('squeak', { pitch: 1.4, vol: 0.6 }); }
      else if (this.myRider) this.hud.toast(`👋 ${this.remotes.nameOf(this.myRider)} hopped out.`);
      this.myRider = rider;
    }
    this.updateVoice();
    this.rig.update(dt, focus, this.world.cameraBlockers(focus, !inside));
    this.applyFlightCam();
    if (this.player.dizzy > 0) this.camera.rotateZ(Math.sin(this.elapsed * 1.7) * 0.07 * Math.min(1, this.player.dizzy / 2));
    if (this.shake > 0.001) {
      this.camera.position.add(new THREE.Vector3((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake).multiplyScalar(0.4));
      this.shake *= Math.exp(-8 * dt);
    }
    if (!aimAssisted) this.lockOn = null; // switching weapons drops the lock
    this.hud.setLock(locked ? this.screenPos(locked) : null);
    this.combat.render(dt, this.camera);
    this.pickups.animate(dt, this.camera, this.player.mode === 'ball');
    this.loot.animate(this.camera);
    const pl = this.player;
    const env = this.inHeaven ? 'heaven' : this.inTree ? (this.treelands!.insideHouse(pl.pos) ? 'home' : 'outdoor') : pl.pos.x > 6000 ? 'cave' : this.world.home.isInside(pl.pos) ? 'home' : 'outdoor';
    const airborne = pl.mode === 'normal' && !pl.body.grounded;
    audio.update(dt, {
      camera: this.camera, night: this.world.sky.isNight, nearWater: this.nearWater, inside,
      ballRoll: inBall && this.ball.body.grounded ? this.ball.speed : 0, charge: inBall ? this.ball.charge : 0, bees: this.combat.beeCount,
      env, health: this.inHeaven ? 1 : this.hp / BALL.hamsterHealth,
      airSpeed: airborne ? pl.body.vel.length() : inBall && !this.ball.body.grounded ? this.ball.body.vel.length() * 0.6 : 0,
      gliding: pl.glider && pl.mode === 'normal',
      reel: this.hook?.phase === 'attached' && pl.grapple ? pl.body.vel.length() : 0,
      paused: !this.running,
      engine: this.player.mode === 'plane' ? Math.max(0.02, this.plane.throttle) : 0,
    });
    this.particles.update(dt, this.camera, window.innerHeight, 0.25 + this.world.sky.light * 0.75);

    this.hudTimer += dt;
    if (this.hudTimer > 1 / 20) {
      this.hudTimer = 0;
      this.refreshHud();
    }

    this.pipeline.render(this.scene, this.camera);
  };

  // ---------------- Fixed simulation tick ----------------

  private ahead(d: number): THREE.Vector3 {
    const p = this.player.pos;
    return new THREE.Vector3(p.x + Math.sin(this.player.yaw) * d, p.y + 0.05, p.z + Math.cos(this.player.yaw) * d);
  }

  private tick(dt: number, inp: InputFrame): void {
    const p = this.player;
    const e = this.edges;
    this.edges = { jump: false, interact: false, eat: false, decoy: false, ball: false, boost: false, alt: false, cycle: false, grapple: false, build: false, rot: false, click: false, select: -1 };
    const wasGrounded = p.body.grounded;

    p.beginStep(dt);
    if (p.mode !== 'normal') p.sneaking = false;
    this.updateEmoteFx(dt);
    this.focus = this.findFocus();
    p.drinking = false;
    this.ballLockout = Math.max(0, this.ballLockout - dt);
    if (e.ball && this.koTimer <= 0) this.toggleBall();

    // Emotes keep going through anything (walk, jump, shoot, get hit, hop in the ball or a plane…)
    // until you open the wheel and pick nothing. While gliding the pose pauses, music keeps playing.
    if (this.dance) this.stepDance(dt);
    switch (p.mode) {
      case 'normal': {
        if (e.build) this.buildCrate();
        else if (inp.buildHeld) this.dragWall();
        if (!inp.buildHeld) this.wallDrag = null;
        if (this.yardTool && e.alt) this.endYardTool();
        else if (e.alt && this.arsenal.equipped === 'sniper') {
          if (!this.scoped && p.glider) {
            // One steady aim per flight: land to brace yourself again
            if (this.scopeFlightUsed) {
              this.hud.toast('🎯 You already scoped in this flight. Land to steady your aim again.');
              audio.play('dry-fire', { at: p.pos, pitch: 1.4 });
            } else {
              this.scopeFlightUsed = true;
              this.setScoped(true);
              this.hud.toast('🎯 Mid-air scope! This is your one scope for this flight. Land to get it back.');
            }
          } else this.setScoped(!this.scoped);
        }
        if (e.interact) this.interact();
        if (p.mode !== 'normal') break;
        const zone = this.focus?.type === 'zone' ? this.focus.zone : null;
        p.drinking = inp.interactHeld && (this.focus?.type === 'water' || zone?.kind === 'water');
        const atBowl = inp.interactHeld && zone?.kind === 'bowl';
        if (atBowl && !p.action) p.startAction('eat', 0.9, 'seed');
        if (e.eat) this.eatFromPouch();
        if (e.decoy && !this.yardTool && this.inTree && this.yardStash) {
          // X again: the piece you put away comes back
          this.yardTool = { mode: 'place', piece: { ...this.yardStash }, status: '' };
          this.yardStash = null;
          e.decoy = false; // (don't let the same press put it straight back away)
          audio.play('click', { pitch: 1.5 });
          this.hud.toast('🔨 Got it back! Click to place.');
        } else if (e.decoy && !this.yardTool) this.dropDecoy();
        if (e.select >= 0) this.selectFootWeapon(e.select);
        this.updateDig(dt, inp);
        if (this.yardTool) this.tickYard(e, inp);
        else this.updateFootWeapon(dt, inp);
        this.tickYardDelete(inp);
        // (once per key press, even if the sim runs a few steps this frame)
        if ((inp.copyPressed || inp.undoPressed) && this.elapsed - this.yardKeyAt > 0.1) {
          this.yardKeyAt = this.elapsed;
          if (inp.copyPressed) this.copyYardPiece();
          if (inp.undoPressed && !this.yardSel && !this.yardTool?.drag) this.undoYard();
        }

        const busy = p.drinking || atBowl || p.action?.kind === 'dig';
        const jumpUsed = this.updateGrapple(dt, e.grapple && !busy, e.jump);
        // Rat territory: Shift sneaks (slow, crouched, hard to see) instead of sprinting
        const territory = inRatTerritory(p.pos.x, p.pos.z);
        p.sneaking = territory && inp.sprint && p.body.grounded && !this.dance;
        // No flying in the castle or the dungeons: the paraglider won't open (and folds if you glide in)
        let jumpIn = e.jump;
        p.planeGlider = this.appearance.glider === 'plane' && this.ratPlaneOwned;
        // (The rat plane is allowed: it was built in the castle, after all)
        // No flying on the Treelands obby either (paraglider OR rat plane): you have to jump it
        if (this.inTree && this.treelands?.obby.inArea(p.pos) && (p.glider || (jumpIn && !p.body.grounded && !p.dandelion))) {
          if (p.glider) audio.play('glider-close', { at: p.pos });
          p.glider = false;
          if (jumpIn && !p.body.grounded) jumpIn = false;
          if (this.elapsed - this.grappleToastAt > 3) {
            this.grappleToastAt = this.elapsed;
            this.hud.toast('🚫 No flying on the obby! You have to jump it.');
          }
        } else if (!p.planeGlider && noGrappleAt(p.pos.x, p.pos.z) && (p.glider || (jumpIn && !p.body.grounded && !p.dandelion))) {
          if (p.glider) audio.play('glider-close', { at: p.pos });
          p.glider = false;
          if (jumpIn && !p.body.grounded) jumpIn = false;
          if (this.elapsed - this.grappleToastAt > 3) {
            this.grappleToastAt = this.elapsed;
            this.hud.toast('🚫 No paragliding in the castle! (The rat plane can fly in here, if you find it…)');
          }
        }
        p.stepNormal(
          dt,
          busy ? 0 : inp.moveX,
          busy ? 0 : inp.moveY,
          inp.sprint && !this.dance && !(territory && p.body.grounded), // dancing: strut along at walking pace
          jumpIn && !busy && !jumpUsed,
          this.rig.yaw,
          this.stats.speedMultiplier * (1 - 0.25 * p.pouchFill) * (p.dizzy > 0 ? 0.8 : 1),
          this.world.collidersNear(p.pos.x, p.pos.z),
          this.world,
        );
        if (p.body.landed) this.onLanded(wasGrounded);
        if (p.body.grounded) this.scopeFlightUsed = false;
        if (p.glideEvent) {
          if (p.glideEvent === 'tired') {
            this.hud.toast(p.planeGlider ? '😮‍💨 The rat plane is out of puff! Land to rest, then fly again.' : '😮‍💨 Too tired to hold on! The paraglider folds… land to rest your arms.');
            audio.play('glider-close', { at: p.pos, pitch: 0.8 });
          } else if (this.elapsed - this.glideDeniedAt > 2) {
            this.glideDeniedAt = this.elapsed;
            this.hud.toast('😮‍💨 No stamina left to glide. Land to rest, then you can fly again.');
            audio.play('dry-fire', { at: p.pos, pitch: 0.6 });
          }
          p.glideEvent = null;
        }
        this.checkDeepWater();
        // Face where you're shooting
        if (this.arsenal.equipped && this.arsenal.equipped !== 'rocket' && (inp.fireHeld || this.sinceShot < 0.6)) {
          const want = Math.atan2(this.aim.x - p.pos.x, this.aim.z - p.pos.z);
          p.yaw += Math.atan2(Math.sin(want - p.yaw), Math.cos(want - p.yaw)) * (1 - Math.exp(-20 * dt));
        }
        if (p.dandelionSpent) {
          p.dandelionSpent = false;
          this.particles.emit('pappus', p.pos.clone().add(new THREE.Vector3(0, 0.5, 0)), 40, undefined, 0.8);
          this.hud.toast('Your dandelion clock is all puffed out.');
        }
        const g = this.world.groundAt(p.pos.x, p.pos.z);
        if (p.pos.y < g - 1.5) p.teleport(new THREE.Vector3(p.pos.x, g + 0.5, p.pos.z));

        // Ambient behaviors
        if (p.idleTime > 8 && !p.action && p.body.grounded) {
          p.startAction('groom', 3.5);
        }
        this.ambientEffects(dt);
        break;
      }
      case 'ball': {
        const yaw = this.rig.yaw;
        const dirX = Math.sin(yaw) * inp.moveY - Math.cos(yaw) * inp.moveX;
        const dirZ = Math.cos(yaw) * inp.moveY + Math.sin(yaw) * inp.moveX;
        const l = Math.hypot(dirX, dirZ) || 1;
        const k = Math.min(1, Math.hypot(dirX, dirZ)) / l;
        const car = this.ball.isCar;
        // The Cheese Car has no ball guns: you shoot your own weapons from the cockpit
        const shots = this.ball.step(dt, car
          ? { dirX: 0, dirZ: 0, boost: e.boost, jump: e.jump, fire: false, altFire: false, throttle: inp.moveY, steer: inp.moveX, drift: inp.interactHeld, camYaw: yaw }
          : { dirX: dirX * k, dirZ: dirZ * k, boost: e.boost, jump: e.jump, fire: inp.fireHeld, altFire: e.alt, mine: e.eat || inp.lanternPressed, cycle: e.cycle, select: e.select },
          this.world.collidersNear(this.ball.body.pos.x, this.ball.body.pos.z));
        if (car) {
          if (e.select >= 0) this.selectFootWeapon(e.select);
          if (e.alt && this.arsenal.equipped === 'sniper') this.setScoped(!this.scoped);
          this.updateFootWeapon(dt, inp);
          // The camera swings round with the car in a drift, so you come out of it facing the new way
          if (Math.abs(this.ball.drift) > 0.2) {
            const d = this.ball.heading - this.rig.yaw;
            this.rig.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * (1 - Math.exp(-3.5 * dt));
          }
          // Drifting: tyre smoke from the back wheels
          if (Math.abs(this.ball.drift) > 0.4 && this.ball.body.grounded) {
            this.fxTimer -= dt;
            if (this.fxTimer <= 0) {
              this.fxTimer = 0.05;
              const h = this.ball.heading;
              for (const sd of [-1, 1]) {
                const at = this.ball.body.pos.clone().add(new THREE.Vector3(-Math.sin(h) * 0.35 + sd * Math.cos(h) * 0.5, 0.1, -Math.cos(h) * 0.35 - sd * Math.sin(h) * 0.5));
                this.particles.emit('smoke', at, 1, undefined, 0.3);
              }
            }
          }
          if (this.ball.driftBoost) {
            this.particles.emit('spark', this.ball.body.pos.clone().add(new THREE.Vector3(0, 0.2, 0)), 14, undefined, 1);
            audio.play('boost', { at: this.ball.body.pos, pitch: 1.3 });
            this.hud.toast('🧀💨 Drift boost!');
          }
        }
        if (!car && this.ball.weapon !== this.lastWeapon) {
          this.lastWeapon = this.ball.weapon;
          const w = WEAPONS[this.ball.weapon];
          this.hud.toast(`${w.icon} ${w.name} — ${w.hint}`);
        }
        for (const s of shots) {
          this.combat.fire(s.weapon, s.origin, this.aim, false, s.charge ?? 0);
          this.net.sendFire(s.weapon, [s.origin.x, s.origin.y, s.origin.z], [this.aim.x, this.aim.y, this.aim.z], s.charge);
        }
        if (e.boost && this.ball.boostCooldown > this.ball.stats.boostCooldown - 0.05) {
          this.particles.emit('smoke', this.ball.body.pos, 8, undefined, 0.6);
          audio.play('boost', { at: this.ball.body.pos });
        }
        if (e.jump && this.ball.body.vel.y > this.ball.stats.jumpVelocity - 0.5) audio.play('bounce', { at: this.ball.body.pos, pitch: 1.4, vol: 0.5 });
        // The hamster runs inside, facing where it's rolling (or aiming when still)
        // (In the Cheese Car it sits in the cockpit facing the nose instead)
        p.body.pos.copy(this.ball.body.pos).add(new THREE.Vector3(0, car ? CHEESE_SEAT : 0.05, 0));
        p.body.grounded = true;
        p.ballSpeed = car ? 0 : this.ball.speed;
        const v = this.ball.body.vel;
        const want = car ? this.ball.heading : this.ball.speed > 0.4 ? Math.atan2(v.x, v.z) : this.ball.aimYaw;
        p.yaw += Math.atan2(Math.sin(want - p.yaw), Math.cos(want - p.yaw)) * (1 - Math.exp(-(car ? 30 : 8) * dt));
        const q = this.ball.roll;
        p.ballSnapshot = [q.x, q.y, q.z, q.w, this.ball.aimYaw, this.ball.aimPitch[0], this.ball.aimPitch[1], this.ball.deploy,
          PRIMARIES.indexOf(this.ball.weapon), this.ball.charge, BALL_IDS.indexOf(this.ball.variant), this.ball.heading, this.ball.drift];
        // Ramming: bowl rats over at speed
        if (this.ball.speed > 2.5) {
          for (const c of this.creatures.list) {
            if (c instanceof Rat && c.pos.distanceTo(this.ball.body.pos) < BALL.radius + 0.45 && c.state !== 'flee') {
              c.hit(this.ball.speed * 5 * this.ball.stats.ramMul, c.pos.clone().sub(this.ball.body.pos).setY(0.3).normalize());
              this.particles.emit('crumb', c.pos, 8);
              this.hud.hitMarker(false);
            }
          }
        }
        if (this.ball.lastImpact && this.ball.lastImpact.speed > 4) {
          this.particles.emit('spark', this.ball.center.addScaledVector(this.ball.lastImpact.normal, -BALL.radius), 8, this.ball.lastImpact.normal, 0.8);
          audio.play('ball-hit', { at: this.ball.center, vol: Math.min(1.3, this.ball.lastImpact.speed / 6) });
          this.shake = Math.max(this.shake, 0.15);
        }
        break;
      }
      case 'plane':
        this.stepPlane(dt, inp, e.interact);
        break;
      case 'ride':
        this.stepRide(e);
        break;
      case 'wheel':
        if (e.interact || e.jump) this.exitWheel();
        else p.stepWheel(dt, inp.moveY, inp.sprint, this.world.wheel.radius);
        break;
      case 'sleep':
        if (this.koTimer > 0) {
          this.koTimer -= dt;
          if (this.koTimer <= 0) {
            p.mode = 'normal';
            this.hud.setSleeping(false);
            if (this.arena) this.endArena('ko');
            else if (this.deep) this.respawnDeep();
            else if (this.pvp) this.respawnPvp();
            else if (this.inWoods) this.respawnWoods();
            // Knocked out by the King in his throne room: back up just outside the gate
            else if (this.throneFight) this.respawnAtThroneGate();
            // Caught by the Flickerman: you come to in the throne room, in front of the fake wall
            else if (this.flicker) this.respawnFromBackrooms();
            // Knocked out anywhere else: you wake up safe back at your base
            else this.respawnAtBase();
          }
        } else if (inp.moveX || inp.moveY || e.jump || e.interact) {
          p.mode = 'normal';
          this.hud.setSleeping(false);
          this.hud.toast('*yawn* Good morning!');
        }
        this.fxTimer -= dt;
        if (this.fxTimer <= 0) {
          this.fxTimer = 1.3;
          this.particles.emit('zzz', p.pos.clone().add(new THREE.Vector3(0, 0.45, 0)), 1, new THREE.Vector3(0.2, 1, 0), 0.1);
        }
        break;
    }

    if (p.action?.kind === 'eat' && this.focus?.type === 'zone' && this.focus.zone.kind === 'bowl' && inp.interactHeld) {
      this.heal(10 * dt); // the food bowl heals you
    }

    if (p.mode === 'normal') {
      const result = this.collectibles.tryPickup(p.pos, CONFIG.pouch.capacity - p.pouch);
      result.collected.forEach((k) => this.award(k));
      this.pouchFullHint = result.blocked ? 1.5 : Math.max(0, this.pouchFullHint - dt);
    }
    if (!this.inHeaven && !this.offMap) this.collectibles.simulate(dt, p.pos);
    for (const ev of this.pickups.update(dt, p.pos, p.mode === 'normal')) this.onWeaponPickup(ev.weapon, ev.pos, ev.from);
    p.weaponCode = (p.mode === 'normal' || (p.mode === 'ball' && this.ball.isCar)) && this.arsenal.equipped ? FOOT_IDS.indexOf(this.arsenal.equipped) : -1;

    this.tickSounds(dt, wasGrounded);
    this.tickLoot(dt, inp);
    this.tickCave(dt, inp);

    // Combat world: projectiles, shooting range physics, health regen
    if (p.mode !== 'ball') this.ball.step(dt, { dirX: 0, dirZ: 0, boost: false, jump: false, fire: false, altFire: false }, []); // cooldowns + retract animation
    this.combat.step(dt);
    const pushers = p.mode === 'ball'
      ? [{ pos: this.ball.center, r: BALL.radius, vel: this.ball.body.vel }]
      : [{ pos: p.pos.clone().add(new THREE.Vector3(0, 0.2, 0)), r: 0.25, vel: p.body.vel }];
    this.combat.range.update(dt, pushers);
    this.sinceHurt += dt;
    this.spawnGrace = Math.max(0, this.spawnGrace - dt);
    // Harder: health only trickles back slowly once you've been out of a fight for a while (eat seeds to heal faster)
    if (this.sinceHurt > 10 && this.hp < BALL.hamsterHealth) this.hp = Math.min(BALL.hamsterHealth, this.hp + 4 * dt);

    // Stealth & safety
    const moving = p.horizontalSpeed > 0.3;
    this.concealment = this.world.home.isInside(p.pos) ? 1 : this.world.terrain.meadow(p.pos.x, p.pos.z) * (p.sprinting ? 0.3 : moving ? 0.7 : 1);
    const h = this.homeTarget();
    this.playerSafe = !this.inCave && !inShadowlands(p.pos.z) && !inIsland(p.pos.z) && (this.world.home.isInside(p.pos) || Math.hypot(p.pos.x - h.x, p.pos.z - h.z) < 14 || p.mode !== 'normal');
    if (!this.under && !this.inHeaven && !this.inCave && !this.offMap) this.creatures.update(dt, this.creatureEnv());
    if (this.inHeaven) this.tickHeaven();
    if (this.inTree) this.tickTreelands();
    this.tickBossNet();
    if (this.arena) this.tickArena(dt);
    if (this.deep) this.tickDeep(dt);
    else this.animateDeepPortal(dt);
    if (this.pvp || this.pvpVote) this.tickPvp();
    if (this.inWoods) this.tickWoods();
    if (!this.offMap) {
      this.streamEntrances(dt);
      this.streamTreeCamps(dt);
    }

    const wheelEffort = p.mode === 'wheel' ? Math.min(Math.abs(p.wheelSpeed) / CONFIG.wheel.walkSpeed, 1.6) : 0;
    this.stats.tick(dt, { sprinting: p.sprinting, wheelEffort, sleeping: p.mode === 'sleep', isNight: this.world.sky.isNight });
    this.world.sky.advance(dt * (p.mode === 'sleep' ? CONFIG.day.sleepTimeScale : 1));
    this.net.update(dt, this.netSnapshot());
    this.hostNetTick(dt);

    this.saveTimer += dt;
    if (this.saveTimer > 5) {
      this.saveTimer = 0;
      this.saveProgress();
    }
  }

  /** Footsteps, chewing, digging, drinking, and how much water is nearby (for ambience). */
  private tickSounds(dt: number, wasGrounded: boolean): void {
    const p = this.player;
    const t = this.world.terrain;
    if (p.mode === 'normal') {
      if (wasGrounded && !p.body.grounded && p.body.vel.y > 2) audio.play('jump', { at: p.pos });
      if (p.body.grounded) {
        this.stepDist += p.horizontalSpeed * dt;
        if (this.stepDist > (p.sprinting ? 0.34 : 0.22)) {
          this.stepDist = 0;
          audio.footstep(this.footSurface(), p.pos, { vol: 0.8 + p.horizontalSpeed * 0.08, run: p.sprinting ? 1 : Math.min(0.6, p.horizontalSpeed / 6) });
        }
      }
    } else if (p.mode === 'wheel') {
      this.stepDist += Math.abs(p.wheelSpeed) * dt;
      if (this.stepDist > 0.24) {
        this.stepDist = 0;
        audio.footstep('plastic', p.pos, { vol: 0.7, pitch: 0.85, run: Math.min(1, Math.abs(p.wheelSpeed) / 6) });
      }
    }
    this.sfxTimer -= dt;
    if (this.sfxTimer <= 0) {
      const a = p.action?.kind;
      if (a === 'eat') { audio.play('crunch', { at: p.pos, vol: 0.8 }); this.sfxTimer = 0.3; }
      else if (a === 'dig') { audio.play('dig', { at: p.pos }); this.sfxTimer = 0.26; }
      else if (p.drinking) { audio.play('drink', { at: p.pos }); this.sfxTimer = 0.32; }
      else this.sfxTimer = 0.05;
    }
    this.waterProbe -= dt;
    if (this.waterProbe <= 0) {
      this.waterProbe = 0.5;
      let n = 0;
      for (let i = 0; i < 16; i++) {
        const a = (i / 8) * Math.PI * 2, r = i < 8 ? 4 : 11;
        const wx = p.pos.x + Math.cos(a) * r, wz = p.pos.z + Math.sin(a) * r;
        if ((this.inCave ? this.world.caverns.waterDepth(wx, wz) : t.waterDepth(wx, wz)) > 0) n += i < 8 ? 1.5 : 0.5;
      }
      this.nearWater = Math.min(1, n / 8);
      if (this.inCave) this.nearWater = Math.max(this.nearWater, 1 - p.pos.distanceTo(this.world.caverns.waterfall) / 22);
    }
  }

  private ambientEffects(dt: number): void {
    const p = this.player;
    const t = this.world.terrain;
    this.fxTimer -= dt;
    if (this.fxTimer <= 0) {
      this.fxTimer = 0.12;
      if (p.horizontalSpeed > 1 && t.waterDepth(p.pos.x, p.pos.z) > 0.02) this.particles.emit('splash', p.pos, 4, undefined, 0.6);
      if (p.glow > 0 && Math.random() < 0.5) this.particles.emit('sparkle', p.pos.clone().add(new THREE.Vector3(0, 0.3, 0)), 1, undefined, 0.5);
    }
    if (this.sneezeTimer > 0) {
      this.sneezeTimer -= dt;
      if (this.sneezeTimer <= 0) {
        p.model.trigger('sneeze');
        this.particles.emit('spore', this.ahead(0.35).add(new THREE.Vector3(0, 0.15, 0)), 6, new THREE.Vector3(Math.sin(p.yaw), 0.2, Math.cos(p.yaw)), 0.3);
        p.body.vel.x -= Math.sin(p.yaw) * 1.5;
        p.body.vel.z -= Math.cos(p.yaw) * 1.5;
      }
    }
    // Sunflower discovery
    if (!this.journal.has('sunflower') && this.world.chunks.sunflowersNear(p.pos.x, p.pos.z, 6).length) this.discover('sunflower');
  }

  /** What the hamster is standing on, for footstep and landing sounds. */
  private footSurface(): FootSurface {
    const p = this.player;
    if (this.inHeaven) return 'cloud';
    if (p.pos.x > CAVE_MIN_X && !p.body.groundCollider) {
      const cv = this.world.caverns;
      if (cv.waterDepth(p.pos.x, p.pos.z) > 0.02) return 'water';
      const z: Record<CaveTheme, FootSurface> = { entry: 'dirt', shroom: 'leaf', crystal: 'stone', lake: 'stone', magma: 'stone', warren: 'dirt', vault: 'stone', grotto: 'grass', passage: 'tunnel' };
      return z[cv.zoneAt(p.pos.x, p.pos.z)];
    }
    if (p.pos.x > 6000 && !p.body.groundCollider) return 'tunnel';
    const t = this.world.terrain;
    const c = p.body.groundCollider;
    if (c) {
      switch (c.surface) {
        case 'wood': return 'wood';
        case 'stone': return 'stone';
        case 'fungus': return 'fungus';
        case 'plant': return 'leaf';
        case 'metal': return 'metal';
        case 'plastic': return 'plastic';
      }
      return this.world.home.isInside(p.pos) ? 'bedding' : 'wood';
    }
    if (this.world.home.isInside(p.pos)) return 'bedding';
    if (t.waterDepth(p.pos.x, p.pos.z) > 0.02) return 'water';
    const h = t.heightAt(p.pos.x, p.pos.z);
    const n = { x: 0, y: 1, z: 0 };
    t.normalAt(p.pos.x, p.pos.z, n);
    if (n.y < 0.78) return 'stone'; // steep slopes are bare rock
    const [grass, dirt, sand] = t.splat(p.pos.x, p.pos.z, h);
    if (sand > 0.5) return 'sand';
    if (dirt > grass) return 'dirt';
    return t.meadow(p.pos.x, p.pos.z) < 0.15 && Math.random() < 0.3 ? 'leaf' : 'grass';
  }

  private onLanded(wasGrounded: boolean): void {
    const p = this.player;
    const tag = p.body.groundCollider?.tag;
    if (!wasGrounded && tag?.startsWith('bouncy:pad') && this.forest) {
      // Forest bounce mushroom: flings you up onto the treehouse deck
      const to = this.forest.pads.get(tag);
      p.bounce(12.8);
      if (to) { const dx = to.x - p.pos.x, dz = to.z - p.pos.z; p.body.vel.x = dx / 1.35; p.body.vel.z = dz / 1.35; p.knock = 1.4; } // hold the fling (little air control)
      audio.play('bounce', { at: p.pos, pitch: 0.7 });
    } else if (!wasGrounded && tag === 'bouncy:beanbag') {
      p.bounce(Math.min(6.5, 4.5 + (p.body.impactSpeed ?? 0) * 0.3));
      audio.play('bounce', { at: p.pos, pitch: 0.8 });
    } else if (!wasGrounded && tag?.startsWith('bouncy:')) {
      const it = this.world.findInteractable(tag.slice(7));
      p.bounce(Math.min(11.5, 8.5 + (p.body.impactSpeed ?? 0) * 0.35));
      audio.play('bounce', { at: p.pos });
      if (it) {
        this.world.puff(it);
        this.particles.emit('spore', new THREE.Vector3(it.pos.x, it.top ?? it.pos.y + 0.5, it.pos.z), 14, undefined, 1);
      }
      if (Math.random() < 0.35) this.sneezeTimer = 0.9;
      this.discover('mushroom-puffball');
    } else if ((p.body.impactSpeed ?? 0) > 6) {
      this.particles.emit('dirt', p.pos, 6, undefined, 1);
      audio.land(this.footSurface(), p.pos, p.body.impactSpeed ?? 6);
    } else if (!wasGrounded) audio.land(this.footSurface(), p.pos, p.body.impactSpeed ?? 2);
  }

  private creatureEnv(): CreatureEnv {
    const p = this.player;
    return {
      world: this.world,
      playerPos: p.pos,
      playerSpeed: p.horizontalSpeed,
      playerPouch: p.pouch,
      concealment: this.concealment,
      playerGlowing: p.glow > 0,
      playerSafe: this.playerSafe,
      isNight: this.world.sky.isNight,
      light: this.world.sky.light,
      seeds: () => this.collectibles.looseSeeds(),
      claimSeed: (id) => this.collectibles.claimByCreature(id),
      events: {
        cricketCaught: () => {
          p.model.trigger('pounce');
          p.startAction('eat', 1.8, 'cricket');
          this.heal(14);
          this.particles.emit('crumb', this.ahead(0.3), 8);
          this.hud.toast('Pounce! Caught a cricket!');
          audio.play('crunch', { at: p.pos });
          this.discover('cricket');
        },
        butterflySeen: (species) => this.discover(`butterfly-${species}`),
        ratNoticed: () => {
          if (this.elapsed - this.lastRatToast > 10) {
            this.hud.toast('🐀 A rat spotted you — run!');
            this.lastRatToast = this.elapsed;
          }
          p.model.trigger('startle');
          const hunter = this.creatures.huntingRat;
          if (hunter) audio.play('rat', { at: hunter.pos });
          audio.play('alert', { vol: 0.8 });
          if (!p.action && p.horizontalSpeed < 0.3) p.startAction('alert', 1.2);
          this.discover('rat');
        },
        ratContact: (rat: Rat) => this.ratContact(rat),
      },
    };
  }

  private ratContact(rat: Rat): void {
    const p = this.player;
    audio.play('rat', { at: rat.pos, pitch: 0.85 });
    audio.play('thud', { at: p.pos });
    const away = new THREE.Vector3(p.pos.x - rat.pos.x, 0, p.pos.z - rat.pos.z).normalize();
    p.body.vel.addScaledVector(away, 5);
    p.body.vel.y = 3;
    p.body.grounded = false;
    p.action = null;
    p.model.trigger('startle');
    if (p.pouch > 0) {
      const stolen = Math.min(p.pouch, 3 + Math.floor(Math.random() * 3));
      p.pouch -= stolen;
      this.particles.emit('crumb', p.pos.clone().add(new THREE.Vector3(0, 0.2, 0)), 14, undefined, 1.2);
      this.hud.toast(`The rat stole ${stolen} seed${stolen > 1 ? 's' : ''}!`);
      rat.scurryOff(6);
    } else {
      this.hud.toast('The rat bowled you over — but your cheeks were empty!');
      rat.scurryOff(3);
    }
  }

  // ---------------- Interactions ----------------

  private findFocus(): Focus | null {
    const p = this.player;
    const pos = p.pos;
    if (p.mode !== 'normal') return null;
    if (this.net.peerCount && !this.riding) {
      const v = this.remotes.nearVehicle(pos);
      if (v) return { type: 'ride', id: v.id, kind: v.kind };
    }
    if (this.inTree) {
      const T = this.treelands!;
      const room = T.designNear(pos);
      if (room >= 0) return { type: 'decorate', room };
      if (T.computerNear(pos)) return { type: 'computer' };
      const job = T.jobNear(pos);
      if (job) return { type: 'job', kind: job };
      const plot = T.plotNear(pos);
      if (plot >= 0) return { type: 'plot', plot };
      const bench = TREELANDS.clone().add(YARD_BENCH);
      if (Math.hypot(pos.x - bench.x, pos.z - bench.z) < 1.35 && Math.abs(pos.y - bench.y) < 0.8) return { type: 'bench' };
      if (this.yard?.furnNear(pos, 'closet')) return { type: 'closet' };
      if (this.yard?.furnNear(pos, 'espresso', 0.9) || T.obby.cafeNear(pos)) return { type: 'espresso' };
      if (this.yard?.furnNear(pos, 'pc', 1.0)) return { type: 'pc' };
      if (this.yard?.furnNear(pos, 'piano', 0.9)) return { type: 'piano' };
      if (T.fridgeNear(pos)) return { type: 'fridge' };
      if (T.bedNear(pos)) return { type: 'bed' };
      if (T.exitNear(pos)) return { type: 'treeExit' };
      return null;
    }
    let best: Focus | null = null;
    let bestScore = Infinity;
    for (const z of this.world.zones) {
      if (Math.abs(pos.y - z.y) > 0.6) continue;
      const d = Math.hypot(pos.x - z.x, pos.z - z.z) / z.radius;
      if (d < 1 && d < bestScore) { best = { type: 'zone', zone: z }; bestScore = d; }
    }
    for (const it of this.world.interactablesNear(pos, 3)) {
      if (Math.abs(pos.y - it.pos.y) > (it.kind === 'puffball' ? 0.4 : 0.8)) continue;
      const d = Math.hypot(pos.x - it.pos.x, pos.z - it.pos.z) / it.radius;
      if (d < 1 && d < bestScore) { best = { type: 'item', it }; bestScore = d; }
    }
    const bug = this.creatures.nearest<Ladybug>('ladybug', pos, 0.8);
    if (bug?.befriendable) best = { type: 'ladybug', bug };
    if (!best && this.world.waterAhead(pos, p.yaw)) best = { type: 'water' };
    if (this.pickups.nearDock(pos)) best = { type: 'dock' };
    if (this.loot.nearestChest(pos)) best = { type: 'chest' };
    if (this.under) { if (this.world.underground.exitNear(pos)) best = { type: 'tunnel', enter: null }; }
    else if (this.inCave) {
      const cv = this.world.caverns;
      const v = cv.veinNear(pos), rb = cv.rubbleNear(pos);
      if (v) best = { type: 'vein', vein: v };
      else if (rb) best = { type: 'rubble', rubble: rb };
      else if (cv.exitNear(pos)) best = { type: 'cave', act: 'exit' };
    } else {
      const e = this.world.underground.entranceNear(pos); if (e) best = { type: 'tunnel', enter: e };
      if (this.world.caverns.mouthNear(pos)) best = { type: 'cave', act: 'enter' };
      const rift = this.shadow.riftNear(pos);
      if (rift) best = { type: 'rift', act: rift };
      if (Math.hypot(pos.x - this.doghouseDoor.x, pos.z - this.doghouseDoor.z) < 0.85 && Math.abs(pos.y - this.doghouseDoor.y) < 0.8) best = { type: 'doghouse' };
      if (!this.offMap && Math.hypot(pos.x - this.forestGateHome.x, pos.z - this.forestGateHome.z) < 1.8 && Math.abs(pos.y - this.forestGateHome.y) < 1.2) best = { type: 'forestGate', act: 'enter' };
      if (!this.offMap && Math.hypot(pos.x - this.deepPortal.x, pos.z - this.deepPortal.z) < 1.6 && Math.abs(pos.y - this.deepPortal.y) < 1.2) best = { type: 'deepPortal' };
      if (this.inWoods && this.forest && Math.hypot(pos.x - this.forest.gate.x, pos.z - this.forest.gate.z) < 2 && Math.abs(pos.y - this.forest.gate.y) < 1) best = { type: 'forestGate', act: 'exit' };
      const pl = this.plane;
      if (pl.state === 'parked' && Math.hypot(pos.x - pl.pos.x, pos.z - pl.pos.z) < 1.9 && Math.abs(pos.y - pl.pos.y) < 1.2) best = { type: 'plane' };
      const L3 = this.level3;
      if (L3.islandBuilt && inIsland(pos.z)) {
        if (!L3.doorOpen && pos.distanceTo(L3.throneDoor) < 3) best = { type: 'castleDoor' };
        if (Math.hypot(pos.x - L3.stairsDown.x, pos.z - L3.stairsDown.z) < 2.2 && Math.abs(pos.y - L3.stairsDown.y) < 1.5) best = { type: 'dstairs', act: 'down' };
        if (Math.hypot(pos.x - L3.stairsUp.x, pos.z - L3.stairsUp.z) < 2.2 && Math.abs(pos.y - L3.stairsUp.y) < 1.5) best = { type: 'dstairs', act: 'up' };
      }
    }
    return best;
  }

  private interact(): void {
    const p = this.player;
    const f = this.focus;
    if (!f) {
      if (p.dandelion) this.blowDandelion();
      return;
    }
    switch (f.type) {
      case 'zone':
        this.interactZone(f.zone);
        break;
      case 'ladybug':
        f.bug.flyAway(p.pos);
        p.startAction('alert', 1.2);
        this.hud.toast('*sniff sniff* The ladybug flutters away.');
        this.discover('ladybug');
        break;
      case 'water':
        break;
      case 'dock':
        this.toggleBall();
        break;
      case 'chest':
        break; // hold-to-open is handled every tick
      case 'plane':
        this.enterPlane();
        break;
      case 'castleDoor':
        if (!this.castleKey) {
          this.hud.toast('🔒 The door is locked. Find the key! It\'s somewhere in the castle…');
          audio.play('dry-fire', { at: p.pos, pitch: 0.5 });
        } else {
          this.dungeonOpen = true;
          this.level3.openDoor();
          this.net.send({ type: 'door' });
          this.saveProgress();
          audio.play('rift', { at: p.pos, pitch: 0.5, vol: 0.6 });
          audio.play('thud', { at: p.pos, pitch: 0.4, vol: 1.2 });
          this.shake = Math.max(this.shake, 0.3);
          this.hud.banner('#c9a227', '🗝️ THE DOOR GRINDS OPEN!', 'Behind it, a long stairway leads down the back of the keep… down into the dungeons.');
        }
        break;
      case 'dstairs':
        this.takeDungeonStairs(f.act);
        break;
      case 'doghouse':
        this.enterTreelands();
        break;
      case 'treeExit':
        this.leaveTreelands();
        break;
      case 'decorate':
        this.openTreehouse(f.room);
        break;
      case 'computer':
        this.openArcade();
        break;
      case 'plot':
        this.enterMenu();
        this.treehousePanel.openPlot({ seeds: () => this.seedsTotal(), state: () => this.treehouse, act: (a) => this.treeAct(a) }, f.plot);
        break;
      case 'job':
        this.openShift(f.kind);
        break;
      case 'bench':
        this.openYard();
        break;
      case 'closet':
        this.openCloset();
        break;
      case 'pc':
        this.enterMenu();
        this.pcPanel.open(() => this.closeMenu(), {
          arcade: (start) => this.openArcade(start),
          quality: () => this.pipeline.quality,
          setQuality: (q) => {
            if (!QUALITY_ORDER.includes(q as Quality) || q === this.pipeline.quality) return;
            this.pipeline.setQuality(q as Quality);
            localStorage.setItem('hamster-sim/quality', q);
            this.applyQuality();
            this.refreshNetBadge();
          },
          muted: () => audio.muted,
          setMuted: (m) => { if (audio.muted !== m) audio.toggleMute(); },
          sens: () => this.lookSpeed,
          setSens: (v) => this.setLookSpeed(v),
          stats: () => this.pcStats(),
        });
        break;
      case 'piano':
        this.enterMenu();
        this.pianoPanel.open(() => this.closeMenu());
        break;
      case 'espresso':
        if (this.stats.energy >= 99) this.hud.toast('☕ You\'re already full of beans! Come back when you\'re tired.');
        else {
          this.stats.energy = 100;
          p.startAction('eat', 1.0, 'seed');
          audio.play('chime', { at: p.pos, pitch: 1.6 });
          this.hud.toast('☕ A tiny hamster espresso! ENERGY FULL. Zoom zoom!');
        }
        break;
      case 'ride':
        this.startRide(f.id, f.kind);
        break;
      case 'forestGate':
        if (f.act === 'enter') this.enterWoods(); else this.leaveWoods();
        break;
      case 'deepPortal':
        this.openDeepPick();
        break;
      case 'fridge':
        if (this.hp >= BALL.hamsterHealth) this.hud.toast('🧀 You\'re full! Come back when you\'re hurt.');
        else {
          this.heal(BALL.hamsterHealth);
          p.startAction('eat', 1.2, 'mushroom');
          audio.play('chime', { pitch: 1.3 });
          this.hud.toast('🧀 A cheesy snack from the fridge. Fully healed!');
        }
        break;
      case 'bed':
        if (this.stats.energy < 95) {
          p.mode = 'sleep';
          p.action = null;
          p.body.vel.set(0, 0, 0);
          this.hud.setSleeping(true);
        } else this.hud.toast('🛏️ Not sleepy right now!');
        break;
      case 'tunnel':
        if (f.enter) this.enterTunnel(f.enter);
        else this.exitTunnel();
        break;
      case 'cave':
        if (f.act === 'enter') this.enterCave();
        else this.exitCave();
        break;
      case 'rift':
        if (f.act === 'enter') this.enterShadowlands();
        else this.exitShadowlands();
        break;
      case 'vein':
      case 'rubble':
        break; // hold E: handled every tick
      case 'item':
        this.interactItem(f.it);
        break;
    }
  }

  private interactItem(it: Interactable): void {
    const p = this.player;
    const w = this.world;
    switch (it.kind) {
      case 'dandelion':
        if (p.dandelion) { this.blowDandelion(); return; }
        w.consume(it);
        p.dandelion = { glides: 3, time: 90, gliding: false };
        this.particles.emit('pappus', it.pos.clone().add(new THREE.Vector3(0, 1.5, 0)), 10);
        this.hud.toast('Grabbed a dandelion clock! Jump off something high to glide.');
        this.discover('dandelion');
        break;
      case 'puffball':
        w.puff(it);
        this.particles.emit('spore', new THREE.Vector3(it.pos.x, it.top ?? it.pos.y + 0.4, it.pos.z), 12);
        this.sneezeTimer = 0.6;
        this.discover('mushroom-puffball');
        break;
      case 'mushroom':
      case 'glowcap': {
        if (it.cooldown > w.now) {
          this.hud.toast("You've nibbled this one recently.");
          return;
        }
        it.cooldown = w.now + 45;
        const kind = it.kind === 'glowcap' ? 'glowcap' : it.mushroom!;
        p.startAction('eat', 1.6, kind === 'glowcap' ? 'glowcap' : 'mushroom');
        this.particles.emit('crumb', this.ahead(0.3), 5);
        switch (kind) {
          case 'bolete': this.heal(18); this.hud.toast('Mmm, a hearty bolete.'); break;
          case 'parasol': this.heal(12); this.hud.toast('A nutty parasol nibble.'); break;
          case 'amanita':
            this.heal(4);
            p.dizzy = 14;
            this.hud.toast('Uh oh… that was a Fly Amanita. Everything is spinning!');
            break;
          case 'glowcap':
            p.glow = 60;
            this.hud.toast('✨ You start to glow! Rats will keep their distance.');
            break;
          default: break;
        }
        this.discover(`mushroom-${kind}`);
        break;
      }
    }
  }

  private interactZone(zone: Zone): void {
    const p = this.player;
    switch (zone.kind) {
      case 'house':
        if (p.pouch > 0) {
          const n = p.pouch;
          p.hoard += n;
          p.pouch = 0;
          this.world.home.setStash(p.hoard);
          this.hud.toast(`Stashed ${n} seed${n > 1 ? 's' : ''}! Hoard: ${p.hoard}`);
          audio.play('chime');
          this.saveProgress();
        } else if (this.stats.energy < 95) {
          p.mode = 'sleep';
          p.action = null;
          p.body.vel.set(0, 0, 0);
          this.hud.setSleeping(true);
        } else {
          this.hud.toast('Not sleepy right now — go explore!');
        }
        break;
      case 'wheel':
        p.mode = 'wheel';
        p.action = null;
        p.wheelSpeed = 0;
        p.teleport(this.world.wheel.entry, 0);
        this.rig.yaw = Math.PI / 2;
        this.hud.toast('Wheel time! Hold W to run.');
        break;
      case 'water':
      case 'bowl':
        break; // hold-to-use, handled in tick()
    }
  }

  private blowDandelion(): void {
    const p = this.player;
    if (!p.dandelion) return;
    p.dandelion = null;
    this.particles.emit('pappus', p.pos.clone().add(new THREE.Vector3(Math.sin(p.yaw) * 0.3, 0.45, Math.cos(p.yaw) * 0.3)), 60,
      new THREE.Vector3(Math.sin(p.yaw), 0.4, Math.cos(p.yaw)), 0.7);
    this.hud.toast('Fwoosh! Make a wish.');
  }

  private updateDig(dt: number, inp: InputFrame): void {
    const p = this.player;
    const digging = p.action?.kind === 'dig';
    if (!inp.digHeld) {
      if (digging) p.action = null;
      return;
    }
    if (!digging) {
      if (p.action || !p.body.grounded || p.horizontalSpeed > 0.5) return;
      const spot = this.ahead(0.35);
      const reason = this.world.digBlocker(new THREE.Vector3(spot.x, p.pos.y, spot.z));
      if (reason) {
        if (this.elapsed - this.lastDigHint > 2) { this.hud.toast(reason); this.lastDigHint = this.elapsed; }
        return;
      }
      p.startAction('dig', this.caveGear.has('claws') ? 0.6 : 1.8);
      return;
    }
    const a = p.action!;
    a.t += dt;
    this.fxTimer -= dt;
    if (this.fxTimer <= 0) {
      this.fxTimer = 0.07;
      this.particles.emit('dirt', this.ahead(0.3), 3, new THREE.Vector3(-Math.sin(p.yaw) * 0.6, 0.8, -Math.cos(p.yaw) * 0.6), 0.6);
    }
    if (a.t >= a.dur) {
      p.action = null;
      this.finishDig();
    }
  }

  private finishDig(): void {
    const p = this.player;
    const spot = this.ahead(0.35);
    const tr = this.loot.nearestTreasure(spot, 1.2) ?? this.loot.nearestTreasure(p.pos, 1.2);
    if (tr) {
      this.loot.digTreasure(tr.id);
      this.stats.add('energy', -2);
      return;
    }
    this.world.addDigHole(spot);
    const dirt = this.world.terrain.dirt(spot.x, spot.z);
    const roll = Math.random();
    const unfound = TRINKETS.filter((t) => !this.trinkets.has(t.id));
    const trinketChance = 0.07 + dirt * 0.2;
    if (roll < trinketChance && unfound.length) {
      const t = unfound[Math.floor(Math.random() * unfound.length)];
      this.trinkets.add(t.id);
      this.world.home.setTrinkets([...this.trinkets]);
      this.particles.emit('sparkle', spot.clone().add(new THREE.Vector3(0, 0.2, 0)), 30, undefined, 1.2);
      this.hud.toast(`${t.icon} You dug up a ${t.name}! It's now on display at home.`);
      this.discover(`trinket-${t.id}`);
    } else if (roll < trinketChance + 0.4) {
      const n = Math.min(CONFIG.pouch.capacity - p.pouch, 2 + Math.floor(Math.random() * 3));
      if (n > 0) {
        p.pouch += n;
        p.model.trigger('gulp');
        this.hud.toast(`Found ${n} buried seeds!`);
      } else this.hud.toast('Found buried seeds — but your cheeks are full!');
    } else if (roll < trinketChance + 0.5) {
      this.hud.toast('An earthworm wriggles away. Ew.');
    } else {
      this.hud.toast('Nothing here but dirt.');
    }
    this.stats.add('energy', -2);
  }

  private dropDecoy(): void {
    const p = this.player;
    if (p.pouch <= 0) {
      this.hud.toast('No seeds to drop.');
      return;
    }
    p.pouch--;
    const back = new THREE.Vector3(p.pos.x - Math.sin(p.yaw) * 0.6, 0, p.pos.z - Math.cos(p.yaw) * 0.6);
    back.y = this.world.groundAt(back.x, back.z);
    this.collectibles.spawnAt(back, 'seed', 4);
    p.model.trigger('gulp');
  }

  private exitWheel(): void {
    const p = this.player;
    p.mode = 'normal';
    p.wheelSpeed = 0;
    p.teleport(this.world.wheel.exit, this.world.wheel.exitYaw);
    this.saveProgress();
  }

  // ---------------- Tunnels ----------------

  /** A dry, open spot in a ring around home, away from other landmarks. */
  private findOpenSpot(minR: number, maxR: number, avoid: THREE.Vector3[], salt: number): THREE.Vector3 | null {
    const t = this.world.terrain;
    const rng = mulberry32(CONFIG.world.seed ^ salt);
    for (let i = 0; i < 80; i++) {
      const a = rng() * Math.PI * 2, r = minR + rng() * (maxR - minR);
      const x = Math.sin(a) * r, z = Math.cos(a) * r;
      if (t.waterDepth(x, z) > -0.3 || avoid.some((p) => Math.hypot(p.x - x, p.z - z) < 4)) continue;
      if (this.world.collidersNear(x, z).some((c) => !c.disabled && (c.kind === 'cyl' ? Math.hypot(c.x - x, c.z - z) < c.r + 1 : x > c.minX - 1 && x < c.maxX + 1 && z > c.minZ - 1 && z < c.maxZ + 1))) continue;
      return new THREE.Vector3(x, this.world.groundAt(x, z), z);
    }
    return null;
  }

  /** More burrow holes out in the wild (one network each). */
  private streamEntrances(dt: number): void {
    this.entranceTimer -= dt;
    if (this.entranceTimer > 0 || this.under || this.inCave) return;
    this.entranceTimer = 1;
    const p = this.player.pos;
    const CELL = 64;
    const cx0 = Math.floor(p.x / CELL), cz0 = Math.floor(p.z / CELL);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const cx = cx0 + dx, cz = cz0 + dz;
      const key = `${cx},${cz}`;
      if (this.world.underground.entrances.has(key)) continue;
      const rng = mulberry32(hashCell(cx, cz, CONFIG.world.seed ^ 0x7e55));
      if (rng() > 0.25) continue;
      const x = (cx + 0.2 + rng() * 0.6) * CELL, z = (cz + 0.2 + rng() * 0.6) * CELL;
      if (Math.hypot(x, z) < 30 || !this.world.chunks.isLoaded(x, z) || this.world.terrain.waterDepth(x, z) > -0.3) continue;
      if (this.world.collidersNear(x, z).some((c) => c.kind === 'cyl' && Math.hypot(c.x - x, c.z - z) < c.r + 1)) continue;
      this.world.underground.addEntrance(key, new THREE.Vector3(x, this.world.groundAt(x, z), z));
    }
  }

  private enterTunnel(e: Entrance): void {
    const p = this.player;
    if (p.mode === 'ball') this.exitBall();
    const net = this.world.underground.open(e);
    this.under = { e, net };
    const c = net.entry;
    p.teleport(new THREE.Vector3(c.x - 1, FLOOR_Y, c.z), Math.PI / 2);
    p.body.vel.set(0, 0, 0);
    this.rig.snap();
    this.world.sky.underground = true;
    this.particles.emit('dirt', e.pos, 16, new THREE.Vector3(0, 1.5, 0), 0.8);
    audio.play('dig', { at: e.pos });
    this.hud.toast('🕳️ You squeeze into the tunnels… Rats live down here. Stand under the light shaft and press E to climb out.');
    this.discover('rat');
  }

  private exitTunnel(): void {
    if (!this.under) return;
    const p = this.player;
    const e = this.under.e;
    this.under = null;
    this.world.sky.underground = false;
    const out = e.pos.clone().add(new THREE.Vector3(1.2, 0, 0));
    out.y = this.world.groundAt(out.x, out.z);
    p.teleport(out, Math.PI / 2);
    p.body.vel.set(0, 0, 0);
    this.rig.snap();
    audio.play('jump', { at: out });
    this.hud.toast('☀️ Back in the fresh air!');
  }

  /** First visit: fill a network with a rat den, treasure, seeds and dig spots. */
  private populateNetwork(net: Network): void {
    const rng = mulberry32(hashCell(net.id, 5, CONFIG.world.seed));
    for (const [i, c] of net.chambers.entries()) {
      const at = new THREE.Vector3(c.x, FLOOR_Y, c.z);
      const spot = (r: number) => {
        const a = rng() * Math.PI * 2, d = rng() * r;
        return new THREE.Vector3(c.x + Math.sin(a) * d, FLOOR_Y, c.z + Math.cos(a) * d);
      };
      switch (c.kind) {
        case 'den': {
          const roster: RaiderKind[] = rng() < 0.5 ? ['scout', 'scout', 'slinger', 'brute'] : ['scout', 'slinger', 'slinger', 'scout', 'brute'];
          this.raiders.addStaticDen(`u${net.id}`, at, roster).localOnly = true;
          break;
        }
        case 'treasure':
          this.loot.spawnChest(`u${net.id}c`, at.clone().add(new THREE.Vector3(0, 0, -0.6)), this.loot.pity.roll(Math.random, 'rare'), rng() * 6, false, true);
          this.loot.addTreasure(`u${net.id}x0`, spot(c.r - 1.2), 'rare');
          this.loot.addTreasure(`u${net.id}x1`, spot(c.r - 1.2), 'common');
          for (let k = 0; k < 6; k++) this.collectibles.spawnAt(spot(c.r - 0.8), 'seed');
          break;
        case 'plain':
          for (let k = 0; k < 3 + Math.floor(rng() * 4); k++) this.collectibles.spawnAt(spot(c.r - 0.8), 'seed');
          if (rng() < 0.5) this.loot.addTreasure(`u${net.id}x${i + 2}`, spot(c.r - 1), 'common');
          if (rng() < 0.4) this.collectibles.spawnAt(spot(c.r - 0.8), 'treat');
          break;
        case 'entry':
          break;
      }
    }
  }

  // ---------------- Deep Caverns ----------------

  private static readonly CAVE_FOG: Record<CaveTheme, [number, number]> = {
    entry: [0x0e0c0a, 0.034], shroom: [0x061614, 0.028], crystal: [0x120a1c, 0.028], lake: [0x04101a, 0.02], magma: [0x1c0804, 0.032],
    warren: [0x120c06, 0.034], vault: [0x161006, 0.04], grotto: [0x0a140a, 0.04], passage: [0x0a0908, 0.048],
  };
  private readonly caveFog = new THREE.Color(0x0e0c0a);
  private caveFogDensity = 0.04;

  /** How far away rats can hear you right now (sprinting, shooting). */
  private playerNoise(): number {
    const p = this.player;
    let n = 0;
    if (p.mode === 'normal' && p.body.grounded && p.sprinting && p.horizontalSpeed > 2) n = 5.5;
    // Rat territory: guards hear your footsteps close by, unless you sneak
    if (p.mode === 'normal' && p.body.grounded && !p.sneaking && p.horizontalSpeed > 0.6 && inRatTerritory(p.pos.x, p.pos.z)) n = Math.max(n, 2.6);
    if (this.sinceShot < 1) n = Math.max(n, 13);
    return n;
  }

  /** Permanent cave gear and Crystal Hearts take effect. */
  private applyCaveGear(): void {
    (BALL as unknown as { hamsterHealth: number }).hamsterHealth = 250 + 25 * this.hearts;
    this.player.jumpMul = this.caveGear.has('springs') ? 1.35 : 1;
  }

  private enterCave(): void {
    const p = this.player;
    const cv = this.world.caverns;
    if (p.mode === 'ball') this.exitBall();
    if (!cv.built) cv.build(CONFIG.world.seed);
    if (!this.cavePopulated) {
      this.cavePopulated = true;
      for (const d of cv.dens) this.raiders.addCaveDen(d.key, d.center, d.roster, d.patrol);
      for (const l of cv.loot) this.loot.spawnChest(l.id, l.pos, l.rarity, Math.random() * 6, false, false, true);
      for (const sp of cv.seedSpots) this.collectibles.spawnAt(sp, 'seed');
    }
    cv.setActive(true);
    this.inCave = true;
    this.world.sky.underground = true;
    p.glider = false;
    p.grapple = null;
    this.hook = null;
    p.teleport(cv.spawn.clone(), Math.PI / 2);
    p.body.vel.set(0, 0, 0);
    this.rig.yaw = p.yaw;
    this.rig.snap();
    audio.play('dig', { at: p.pos });
    audio.play('teleport-in', { at: p.pos, pitch: 0.6, vol: 0.5 });
    this.hud.banner('#7fe8ff', '⛏️ THE DEEP CAVERNS', 'Miner rats patrol with headlamps: stay out of their light! F lantern · V squeak-sonar · Z glowstick');
  }

  /** Drop all cave-only state (leaving, dying, teleporting home). */
  private leaveCaveState(): void {
    this.inCave = false;
    this.world.sky.underground = false;
    this.world.sky.cave = null;
    this.world.caverns.setActive(false);
    this.headlamp.intensity = 0;
    this.holdT = 0;
    for (const g of this.thrown) { g.mesh.removeFromParent(); g.light.removeFromParent(); }
    this.thrown.length = 0;
  }

  private exitCave(): void {
    const p = this.player;
    const m = this.world.caverns.mouth;
    this.leaveCaveState();
    const out = m ? m.pos.clone().add(new THREE.Vector3(Math.sin(m.yaw) * 2.2, 0, Math.cos(m.yaw) * 2.2)) : this.world.spawnPoint.clone();
    out.y = this.world.groundAt(out.x, out.z);
    this.world.chunks.primeAround(out, 1);
    p.teleport(out, m ? m.yaw : 0);
    p.body.vel.set(0, 0, 0);
    this.rig.yaw = p.yaw;
    this.rig.snap();
    audio.play('jump', { at: out });
    this.hud.toast('☀️ Back up into the daylight!');
    this.saveProgress();
  }

  private tickCave(dt: number, inp: InputFrame): void {
    const p = this.player;
    this.pingCd = Math.max(0, this.pingCd - dt);
    this.nightVision = Math.max(0, this.nightVision - dt);
    if (this.revealT > 0) {
      this.revealT -= dt;
      if (this.revealT <= 0) for (const r of this.raiders.targets) setRatReveal(r.parts, false);
    }
    if (inp.lanternPressed && !this.inCave && p.mode === 'normal') {
      this.flashOn = !this.flashOn;
      audio.play('click', { at: p.pos });
      this.hud.toast(this.flashOn ? '🔦 Flashlight on (F)' : '🔦 Flashlight off');
    } else if (inp.lanternPressed && this.inCave) {
      this.lanternOn = !this.lanternOn;
      audio.play('click', { at: p.pos });
      this.hud.toast(this.lanternOn ? `🔦 ${this.caveGear.has('headlamp') ? 'Headlamp' : 'Lantern'} on: you can see, but rats can see you from further away.` : '🌑 Light off: sneaky! Rats have to catch you in their beams.');
    }
    if (inp.pingPressed && p.mode === 'normal') this.squeakPing();
    if (inp.glowstickPressed && p.mode === 'normal') this.throwGlowstick();
    this.updateGlowsticks(dt);
    if (!this.inCave) { this.holdT = 0; return; }
    // Hold E: mine a crystal vein / dig through rubble
    const f = this.focus;
    if ((f?.type === 'vein' || f?.type === 'rubble') && inp.interactHeld && p.mode === 'normal') {
      const claws = this.caveGear.has('claws');
      const dur = f.type === 'vein' ? (claws ? 0.9 : 2.4) : (claws ? 1.4 : 4.5);
      const at = f.type === 'vein' ? f.vein.pos : f.rubble.pos;
      this.holdT += dt / dur;
      p.yaw = Math.atan2(at.x - p.pos.x, at.z - p.pos.z);
      if (!p.action) p.startAction('dig', dur);
      if (Math.random() < dt * 7) {
        audio.play(f.type === 'vein' ? 'hit-stone' : 'dig', { at, pitch: 0.8 + Math.random() * 0.5 });
        this.particles.emit(f.type === 'vein' ? 'sparkle' : 'dirt', at.clone().add(new THREE.Vector3(0, 0.3, 0)), 3, new THREE.Vector3(0, 1.2, 0), 0.5);
      }
      if (this.holdT >= 1) {
        this.holdT = 0;
        p.action = null;
        if (f.type === 'vein') this.finishMine(f.vein);
        else this.finishRubble(f.rubble);
      }
    } else this.holdT = Math.max(0, this.holdT - dt * 2);
    // Lava: scorching hot up close
    const heat = this.world.caverns.heat(p.pos.x, p.pos.z);
    if (heat > 0 && p.mode === 'normal' && this.koTimer <= 0) {
      this.takeDamage(heat * 14 * dt, 'env', new THREE.Vector3());
      if (this.elapsed - this.heatHint > 4) { this.heatHint = this.elapsed; this.hud.toast('🔥 Too hot! Keep away from the lava.'); }
      if (Math.random() < dt * 10) this.particles.emit('sparkle', p.pos.clone().add(new THREE.Vector3(0, 0.2, 0)), 1, new THREE.Vector3(0, 1.5, 0), 0.4);
    }
  }

  private finishMine(v: Vein): void {
    this.world.caverns.mineVein(v);
    const at = v.pos.clone().add(new THREE.Vector3(0, 0.4, 0));
    const pool: (keyof typeof GEMS)[] = ['amethyst', 'amethyst', 'ruby', 'sapphire', 'emerald'];
    const n = 1 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) this.loot.spawnDrop({ kind: 'gem', gem: Math.random() < 0.04 ? 'diamond' : pool[Math.floor(Math.random() * pool.length)], rarity: 'rare' }, at);
    if (Math.random() < 0.3) this.loot.spawnDrop({ kind: 'cave', id: 'glowsticks', rarity: 'common' }, at);
    this.combat.vfx.burst(at, new THREE.Color(0.4, 0.95, 1), 0.7);
    this.particles.emit('sparkle', at, 24, new THREE.Vector3(0, 2, 0), 1.2);
    audio.play('shatter', { at });
    this.makeNoise(at, 9, 0.5);
    this.hud.toast('💎 Crystal vein mined! (The clinking might have been heard…)');
  }

  private finishRubble(rb: Rubble): void {
    this.world.caverns.clearRubble(rb);
    this.particles.emit('dirt', rb.pos.clone().add(new THREE.Vector3(0, 0.5, 0)), 40, new THREE.Vector3(0, 2, 0), 1.6);
    this.combat.vfx.poof(rb.pos.clone().add(new THREE.Vector3(0, 0.5, 0)), 1.2);
    audio.play('wood-break', { at: rb.pos, pitch: 0.5 });
    audio.play('thud', { at: rb.pos, pitch: 0.6 });
    this.shake = Math.max(this.shake, 0.2);
    this.hud.banner('#c0ff90', '🪨 You tunneled through!', 'A hidden grotto lies beyond…');
  }

  /** V: squeak-sonar. Shows rats through the rock for a few seconds, but nearby rats hear it. */
  private squeakPing(): void {
    const p = this.player;
    if (this.pingCd > 0) { this.hud.toast(`🔊 Squeak-sonar recharging… ${Math.ceil(this.pingCd)}s`); return; }
    const echo = this.caveGear.has('echo');
    this.pingCd = echo ? 6 : 12;
    const range = echo ? 50 : 26;
    let n = 0;
    for (const r of this.raiders.targets) {
      if (!r.alive || r.pos.distanceTo(p.pos) > range) continue;
      setRatReveal(r.parts, true);
      n++;
    }
    this.revealT = 6;
    this.makeNoise(p.pos, 6, 0.6);
    audio.play('sonar', { at: p.pos, pitch: echo ? 0.85 : 1 });
    p.model.trigger('startle');
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: echo ? new THREE.Color(1.6, 0.8, 2.4) : new THREE.Color(0.8, 1.8, 2.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    ring.position.copy(p.pos).add(new THREE.Vector3(0, 0.15, 0));
    ring.userData.range = range;
    this.scene.add(ring);
    this.pings.push({ mesh: ring, t: 0 });
    let geodes = '';
    if (echo) {
      let best = Infinity;
      for (const c of this.loot.chests.values()) if (c.geode && c.state === 'idle') best = Math.min(best, c.pos.distanceTo(p.pos));
      if (best < 200) geodes = ` · nearest geode ${Math.round(best)} m`;
    }
    this.hud.toast(`🔊 Squeak! ${n ? `${n} rat${n > 1 ? 's' : ''} nearby` : 'No rats nearby'}${geodes}`);
  }

  /** Z: toss a glowstick. Lights up the dark; cave rats that see it wander over to look. */
  private throwGlowstick(): void {
    const p = this.player;
    if (this.glowsticks <= 0) { this.hud.toast('🧪 No glowsticks. Crystal geodes and veins underground have them.'); return; }
    this.glowsticks--;
    const color = [0x60ff80, 0xff60d0, 0x60d0ff, 0xffe060][Math.floor(Math.random() * 4)];
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.16, 4, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(4) }));
    mesh.position.copy(p.pos).add(new THREE.Vector3(0, 0.4, 0));
    const look = new THREE.Vector3();
    this.camera.getWorldDirection(look);
    const dir = new THREE.Vector3(look.x, 0, look.z).normalize();
    const vel = dir.multiplyScalar(7.5).setY(3.5 + Math.max(0, look.y) * 4);
    const light = new THREE.PointLight(color, 3, 8, 1.6);
    mesh.add(light);
    this.scene.add(mesh);
    this.thrown.push({ mesh, vel, light, t: 45, landed: false });
    audio.play('throw', { at: p.pos, pitch: 1.4 });
  }

  private updateGlowsticks(dt: number): void {
    for (let i = this.thrown.length - 1; i >= 0; i--) {
      const g = this.thrown[i];
      const m = g.mesh;
      if (!g.landed) {
        g.vel.y -= 9.8 * dt;
        const nx = m.position.x + g.vel.x * dt, nz = m.position.z + g.vel.z * dt;
        if (this.world.isBlocked(nx, nz, m.position.y) && m.position.y < this.world.groundAt(nx, nz) + 2) { g.vel.x *= -0.3; g.vel.z *= -0.3; }
        m.position.addScaledVector(g.vel, dt);
        m.rotation.x += dt * 12;
        const gy = this.world.groundAt(m.position.x, m.position.z);
        if (m.position.y <= gy + 0.03) {
          g.landed = true;
          m.position.y = gy + 0.03;
          m.rotation.set(Math.PI / 2, Math.random() * 3, 0);
          audio.play('click', { at: m.position, pitch: 1.6 });
          if (this.inCave) this.raiders.addLure(m.position, 40);
        }
      }
      g.t -= dt;
      g.light.intensity = 3 * Math.min(1, g.t / 5);
      (m.material as THREE.MeshBasicMaterial).color.multiplyScalar(g.t < 5 ? 0.995 : 1);
      if (g.t <= 0) { m.removeFromParent(); this.thrown.splice(i, 1); }
    }
  }

  /** Per frame: cave fog/exposure by zone, night vision, the headlamp beam, sonar rings. */
  private renderCave(dt: number): void {
    const p = this.player;
    for (let i = this.pings.length - 1; i >= 0; i--) {
      const pg = this.pings[i];
      pg.t += dt;
      const k = pg.t / 1.1;
      pg.mesh.scale.setScalar(0.5 + k * (pg.mesh.userData.range as number));
      (pg.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - k);
      if (k >= 1) { pg.mesh.removeFromParent(); this.pings.splice(i, 1); }
    }
    const flash = !this.inCave && this.flashOn && this.flashDeadT <= 0 && p.mode === 'normal';
    const lamp = flash || (this.inCave && this.lanternOn && this.caveGear.has('headlamp') && p.mode === 'normal');
    this.headlamp.intensity = lamp ? (flash ? 22 : 14) : 0;
    this.flashBeam.visible = flash;
    if (!this.flashBeam.parent) this.scene.add(this.flashBeam);
    if (lamp) {
      const look = new THREE.Vector3();
      this.camera.getWorldDirection(look);
      const head = p.model.root.position.clone().add(new THREE.Vector3(0, 0.45, 0));
      this.headlamp.position.copy(head);
      this.headlamp.target.position.copy(head).add(new THREE.Vector3(look.x, Math.min(look.y, 0) - 0.15, look.z).normalize().multiplyScalar(6));
      this.headlamp.target.updateMatrixWorld();
      if (flash) {
        this.flashBeam.position.copy(head);
        this.flashBeam.lookAt(this.headlamp.target.position);
      }
    }
    if (!this.inCave) return;
    const [col, dens] = Game.CAVE_FOG[this.world.caverns.zoneAt(p.pos.x, p.pos.z)];
    const k = 1 - Math.exp(-dt * 1.2);
    this.caveFog.lerp(new THREE.Color(col), k);
    this.caveFogDensity += (dens - this.caveFogDensity) * k;
    const nv = this.nightVision > 0;
    this.world.sky.cave = {
      fog: nv ? this.caveFog.clone().lerp(new THREE.Color(0x0a2a14), 0.6) : this.caveFog,
      density: this.caveFogDensity * (nv ? 0.35 : 1),
      exposure: nv ? 2.8 : 1.3,
      hemi: nv ? 1.6 : 0.4,
    };
  }

  // ---------------- Seed Store ----------------

  private static readonly WEAPON_PRICE: Record<FootWeaponId, number> = { pebble: 15, squirt: 20, straw: 25, grenade: 35, beejar: 40, grape: 55, rocket: 80, sniper: 0, void: 0 };
  private static readonly SUPPLIES: { id: string; icon: string; name: string; desc: string; price: number }[] = [
    { id: 'snack', icon: '🍓', name: 'Strawberry Snack', desc: '+50 health', price: 8 },
    { id: 'shield', icon: '🛡️', name: 'Acorn-Shell Shield', desc: '+50 overshield', price: 15 },
    { id: 'rapid', icon: '⚡', name: 'Rapid Fire (20s)', desc: 'Fire rate ×2', price: 25 },
    { id: 'damage', icon: '💥', name: 'Double Damage (20s)', desc: 'Shots hit twice as hard', price: 30 },
    { id: 'bottomless', icon: '♾️', name: 'Bottomless Pouch (15s)', desc: 'No ammo use, no overheating', price: 30 },
    { id: 'gild', icon: '✨', name: 'Gild Equipped Weapon', desc: '+50% damage, forever. Gold-plated.', price: 150 },
  ];

  private storeItems(): StoreItem[] {
    const items: StoreItem[] = [];
    for (const id of LOOT_IDS) {
      const w = WEAPONS[id];
      const owned = this.arsenal.owns(id);
      const selfReload = id === 'rocket' || id === 'grape';
      const full = owned && (this.arsenal.ammo.get(id) ?? 0) >= this.arsenal.maxAmmo(id);
      const price = owned ? Math.ceil(Game.WEAPON_PRICE[id] / 3) : Game.WEAPON_PRICE[id];
      items.push({
        id: `w:${id}`, cat: 'weapons', icon: w.icon, name: w.name + (this.golden.has(id) ? ' ✨' : ''), desc: w.hint,
        price: owned && (selfReload || full) ? 0 : price,
        action: !owned ? 'Buy' : selfReload ? 'Owned' : full ? 'Full' : 'Refill ammo',
        enabled: !owned || (!selfReload && !full), tag: owned ? `key ${FOOT_IDS.indexOf(id) + 1}` : undefined,
      });
    }
    for (const id of BALL_IDS) {
      const b = BALLS[id];
      const owned = this.ownedBalls.has(id);
      if (SECRET_BALLS.includes(id) && !owned) continue; // found, not sold
      const equipped = this.ball.variant === id;
      const st = b.stats;
      items.push({
        id: `b:${id}`, cat: 'balls', icon: b.icon, name: b.name, price: owned ? 0 : b.price,
        desc: `${b.desc} Armor ${st.armor} · speed ${st.maxSpeed} · jump ${st.jumpVelocity}${st.ramMul > 1.5 ? ' · ram ×' + st.ramMul : ''}`,
        action: equipped ? 'Equipped' : owned ? 'Equip' : 'Buy', enabled: !equipped, tag: equipped ? 'IN USE' : undefined,
      });
    }
    for (const s of Game.SUPPLIES) {
      const eq = this.arsenal.equipped;
      const gildOk = s.id !== 'gild' || (!!eq && !this.golden.has(eq));
      items.push({ id: `s:${s.id}`, cat: 'supplies', icon: s.icon, name: s.name, desc: s.id === 'gild' ? (eq ? `${s.desc} (${WEAPONS[eq].name})` : 'Equip a weapon first (1–9).') : s.desc, price: s.price, action: 'Buy', enabled: gildOk });
    }
    return items;
  }

  private spendSeeds(n: number): boolean {
    const p = this.player;
    if (p.hoard + p.pouch < n) return false;
    const fromHoard = Math.min(p.hoard, n);
    p.hoard -= fromHoard;
    p.pouch -= n - fromHoard;
    this.world.home.setStash(p.hoard);
    return true;
  }

  private buy(key: string): { ok: boolean; msg: string } {
    const [kind, id] = key.split(':');
    const item = this.storeItems().find((i) => i.id === key);
    if (!item || !item.enabled) return { ok: false, msg: 'Not available.' };
    if (item.price > 0 && !this.spendSeeds(item.price)) return { ok: false, msg: `Not enough seeds — you need ${item.price - (this.player.hoard + this.player.pouch)} more.` };
    let msg = '';
    if (kind === 'w') {
      const w = id as FootWeaponId;
      const had = this.arsenal.owns(w);
      this.arsenal.ammo.set(w, this.arsenal.maxAmmo(w));
      if (!had) { this.arsenal.equipped = w; msg = `${WEAPONS[w].icon} ${WEAPONS[w].name} is yours! Press ${FOOT_IDS.indexOf(w) + 1} to equip.`; }
      else msg = `${WEAPONS[w].icon} Ammo refilled.`;
    } else if (kind === 'b') {
      const b = id as BallId;
      this.ownedBalls.add(b);
      this.ball.setVariant(b, this.appearance.accessoryColor);
      msg = `${BALLS[b].icon} ${BALLS[b].name} equipped — press B to roll out!`;
    } else {
      const p = this.player;
      switch (id) {
        case 'snack': this.hp = Math.min(BALL.hamsterHealth, this.hp + 50); msg = '🍓 Yum! +50 health'; break;
        case 'shield': this.shield = Math.min(100, this.shield + 50); msg = '🛡️ +50 shield'; break;
        case 'rapid': case 'damage': case 'bottomless': this.buffs[id] += POWERUPS[id].secs; msg = `${POWERUPS[id].icon} ${POWERUPS[id].name} active!`; break;
        case 'gild': {
          const eq = this.arsenal.equipped!;
          this.golden.add(eq);
          p.model.gildWeapon(eq);
          msg = `✨ Your ${WEAPONS[eq].name} is now GOLDEN.`;
          break;
        }
      }
    }
    this.saveProgress();
    return { ok: true, msg: item.price > 0 ? `${msg} (−${item.price} 🌻)` : msg };
  }

  // ---------------- Loot ----------------

  private rollDropHere(): LootItem {
    return rollDrop({ owned: FOOT_IDS.filter((w) => this.arsenal.owns(w)), golden: [...this.golden], hasUnfoundTrinkets: false, seedMul: this.seedMul });
  }

  /** Apply a picked-up loot item. Returns false if it can't be used right now (it stays on the ground). */
  private collectLoot(item: LootItem): boolean {
    const p = this.player;
    const at = p.mode === 'ball' ? this.ball.center : p.pos;
    const css = RARITY[item.rarity].css;
    const d = describe(item);
    switch (item.kind) {
      case 'ammo': {
        const had = this.arsenal.owns(item.weapon);
        const gained = this.arsenal.give(item.weapon);
        if (had && gained <= 0) return false;
        if (!had && !this.arsenal.equipped && p.mode === 'normal') this.arsenal.select(FOOT_IDS.indexOf(item.weapon));
        this.hud.feed(d.icon, had ? `+${Math.round(gained)} ${WEAPONS[item.weapon].name} ammo` : `${WEAPONS[item.weapon].name} (key ${FOOT_IDS.indexOf(item.weapon) + 1})`, css);
        audio.play('pickup', { at });
        break;
      }
      case 'weapon': {
        const had = this.arsenal.owns(item.weapon);
        this.arsenal.give(item.weapon);
        if (!had && !this.arsenal.equipped && p.mode === 'normal') this.arsenal.select(FOOT_IDS.indexOf(item.weapon));
        this.hud.feed(d.icon, had ? `${WEAPONS[item.weapon].name} ammo` : `NEW: ${WEAPONS[item.weapon].name} (key ${FOOT_IDS.indexOf(item.weapon) + 1})`, css);
        audio.play('equip', { at });
        break;
      }
      case 'golden':
        this.golden.add(item.weapon);
        this.arsenal.give(item.weapon);
        p.model.gildWeapon(item.weapon);
        if (p.mode === 'normal') this.arsenal.equipped = item.weapon;
        this.hud.feed('✨', `GOLDEN ${WEAPONS[item.weapon].name} — +50% damage`, css);
        this.hud.banner(css, `Golden ${WEAPONS[item.weapon].name}`, 'Legendary weapon');
        audio.play('powerup', { at, pitch: 0.8 });
        break;
      case 'health':
        if (this.hp >= BALL.hamsterHealth) return false;
        this.hp = Math.min(BALL.hamsterHealth, this.hp + item.amount);
        this.hud.feed(d.icon, d.text, css);
        audio.play('heal', { at });
        break;
      case 'shield':
        if (this.shield >= 100) return false;
        this.shield = Math.min(100, this.shield + item.amount);
        this.hud.feed(d.icon, d.text, css);
        audio.play('shield', { at });
        break;
      case 'seeds': {
        // Fill your cheeks; whatever doesn't fit goes straight into your stash
        const n = Math.min(CONFIG.pouch.capacity - p.pouch, item.n);
        p.pouch += n;
        const banked = item.n - n;
        if (banked > 0) {
          p.hoard += banked;
          this.world.home.setStash(p.hoard);
        }
        if (n > 0) p.model.trigger('gulp');
        this.hud.feed(d.icon, banked > 0 ? `+${item.n} seeds (${banked} to your stash)` : `+${n} seeds`, css);
        audio.play('pickup', { at });
        break;
      }
      case 'powerup': {
        const pu = POWERUPS[item.id];
        this.buffs[item.id] = Math.max(this.buffs[item.id], 0) + pu.secs;
        this.hud.feed(pu.icon, `${pu.name} — ${pu.desc}`, css);
        this.hud.banner(`#${pu.color.toString(16).padStart(6, '0')}`, pu.name, pu.desc);
        this.combat.vfx.burst(at.clone().add(new THREE.Vector3(0, 0.3, 0)), new THREE.Color(pu.color), 0.8);
        audio.play('powerup', { at });
        break;
      }
      case 'gem': {
        const g = GEMS[item.gem];
        p.hoard += g.value;
        this.world.home.setStash(p.hoard);
        this.hud.feed('💎', `${g.name}! +${g.value} seeds to your stash`, css);
        audio.play('chime', { at, pitch: 1.2 + Math.random() * 0.3 });
        break;
      }
      case 'cave': {
        const info = CAVE_ITEMS[item.id];
        if (item.id === 'glowsticks') {
          this.glowsticks += 4;
          this.hud.feed(info.icon, `Glowsticks ×4 (you have ${this.glowsticks}) · Z to throw`, css);
        } else if (item.id === 'tonic') {
          this.nightVision += 90;
          this.hud.feed(info.icon, 'Glowcap Tonic: night vision for 90s', css);
          this.hud.banner('#60ff90', '🍄 Night vision!', 'The darkness lifts for 90 seconds');
        } else if (item.id === 'heart' && this.hearts < MAX_HEARTS) {
          this.hearts++;
          this.applyCaveGear();
          this.hp = Math.min(BALL.hamsterHealth, this.hp + 25);
          this.hud.feed(info.icon, `Crystal Heart: max health ${BALL.hamsterHealth}`, css);
          this.hud.banner('#ff70b0', '💖 Crystal Heart', `Max health is now ${BALL.hamsterHealth}`);
        } else if (item.id !== 'heart' && !this.caveGear.has(item.id)) {
          this.caveGear.add(item.id);
          this.applyCaveGear();
          this.hud.feed(info.icon, info.name, css);
          this.hud.banner(css, `${info.icon} ${info.name}`, info.desc);
        } else {
          // Already have it: it's worth a pile of seeds instead
          p.hoard += 30;
          this.world.home.setStash(p.hoard);
          this.hud.feed(info.icon, `Spare ${info.name}: +30 seeds to your stash`, css);
        }
        audio.play('powerup', { at, pitch: 0.9 });
        this.saveProgress();
        break;
      }
      case 'trinket': {
        const unfound = TRINKETS.filter((t) => !this.trinkets.has(t.id));
        if (!unfound.length) { this.hud.feed('🌻', '+5 seeds', css); p.pouch = Math.min(CONFIG.pouch.capacity, p.pouch + 5); break; }
        const t = unfound[Math.floor(Math.random() * unfound.length)];
        this.trinkets.add(t.id);
        this.world.home.setTrinkets([...this.trinkets]);
        this.hud.feed(t.icon, `${t.name} (on display at home)`, css);
        this.discover(`trinket-${t.id}`);
        audio.play('chime', { at });
        break;
      }
    }
    return true;
  }

  /** Explosion push on the local hamster: rocket jumps, fizz cans, getting caught in your own grenade. */
  private rocketFiredAirborne = false;
  /** How close a mid-air rocket's blast must be to launch you. */
  private static readonly AIR_ROCKET_REACH = 2.6;

  private blastSelf(at: THREE.Vector3, radius: number, impulse: number, damage: number, w: string): void {
    const p = this.player;
    if (this.koTimer > 0) return;
    const inBall = p.mode === 'ball';
    if (p.mode !== 'normal' && !inBall) return;
    // Rockets fired mid-air have no recoil; only a blast close by (e.g. the ground
    // right under you) launches you.
    // The Cheese Car is heavy: your own bazooka doesn't launch it
    if (inBall && this.ball.isCar && w === 'rocket') {
      const f = 1 - this.ball.center.distanceTo(at) / (radius * 1.15);
      if (damage > 0 && f > 0) this.takeDamage(damage * 0.5 * f, this.net.localId, new THREE.Vector3());
      return;
    }
    const airShot = w === 'rocket' && !inBall && this.rocketFiredAirborne;
    const c = inBall ? this.ball.center : p.pos.clone().add(new THREE.Vector3(0, 0.15, 0));
    const reach = airShot ? Game.AIR_ROCKET_REACH : radius * 1.15;
    const d = c.distanceTo(at);
    if (d > reach) return;
    const f = 1 - d / reach;
    const dir = c.clone().sub(at);
    if (Math.hypot(dir.x, dir.z) < 0.35 && dir.y >= 0) dir.set(0, 1, 0); // blast right under you: straight up
    dir.y = Math.max(dir.y, 0) + 0.35;
    dir.normalize();
    const push = impulse * f * (inBall ? 0.75 : 0.85);
    const body = inBall ? this.ball.body : p.body;
    body.vel.addScaledVector(dir, push);
    // Mostly-upward blasts (rocket at your feet) get an extra kick so jumps feel great
    const upward = Math.max(0, dir.y);
    body.vel.y = Math.max(body.vel.y, push * (0.45 + upward * 0.38));
    body.grounded = false;
    if (!inBall) {
      p.knock = 0.6;
      p.action = null;
      if (w === 'rocket' && body.vel.y > 7 && this.elapsed - this.lastRocketJumpToast > 20) {
        this.lastRocketJumpToast = this.elapsed;
        this.hud.toast('🚀 ROCKET JUMP!');
      }
    }
    this.shake = Math.max(this.shake, 0.35 * f);
    if (damage > 0) {
      const dmg = damage * f;
      // takeDamage adds its own (small) shove; skip it by passing a zero direction
      this.takeDamage(dmg, w === 'fizz' ? 'env' : this.net.localId, new THREE.Vector3());
    }
  }

  private tickLoot(dt: number, inp: InputFrame): void {
    const p = this.player;
    for (const k of Object.keys(this.buffs) as PowerUpId[]) {
      if (this.buffs[k] > 0) {
        this.buffs[k] = Math.max(0, this.buffs[k] - dt);
        if (this.buffs[k] === 0) { this.hud.toast(`${POWERUPS[k].icon} ${POWERUPS[k].name} wore off.`); audio.play('ball-out', { vol: 0.5 }); }
      }
    }
    this.ball.rateMul = this.buffs.rapid > 0 ? 0.5 : 1;
    this.ball.noHeat = this.buffs.bottomless > 0;
    const collector = p.mode === 'ball' ? this.ball.center.clone().add(new THREE.Vector3(0, -0.2, 0)) : p.pos;
    this.loot.update(dt, collector, p.mode === 'normal' || p.mode === 'ball');
    if (p.mode === 'ball') {
      this.loot.ram(this.ball.center, BALL.radius, this.ball.body.vel);
      if (this.raiders.ram(this.ball.center, BALL.radius, this.ball.body.vel.clone().multiplyScalar(this.ball.stats.ramMul)).length) this.hud.hitMarker(false);
    }
    if (!this.inHeaven && !this.inTree) this.raiders.update(dt, p.mode === 'ball' ? this.ball.body.pos : p.pos);
    this.updateArmy(dt);
    this.updateDark(dt);
    this.updateLevel3(dt);
    if (this.dance && (p.mode === 'wheel' || p.mode === 'sleep')) this.stopDance();
    this.crates.update(dt);
    if (this.scoped && ((p.mode !== 'normal' && !(p.mode === 'ball' && this.ball.isCar)) || this.arsenal.equipped !== 'sniper' || this.koTimer > 0 || this.inHeaven)) this.setScoped(false);
    // Hold E on a loot box
    this.chestProgress = 0;
    if (p.mode === 'normal') {
      const c = this.loot.nearestChest(p.pos);
      if (c) {
        this.chestProgress = this.loot.channel(c, dt, inp.interactHeld);
        if (inp.interactHeld && !p.action) p.startAction('alert', 0.3);
        if (inp.interactHeld) p.yaw = Math.atan2(c.pos.x - p.pos.x, c.pos.z - p.pos.z);
      }
    }
  }

  /** Current lock-on (sticky auto-aim) target, keyed by the enemy object itself. */
  private lockOn: { key: object; center: () => THREE.Vector3; vel: () => THREE.Vector3; alive: () => boolean } | null = null;
  /** Look within this angle of an enemy to lock on (~8°)… */
  private static readonly LOCK_ACQUIRE = 0.14;
  /** …and the lock holds until you look this far away from it (~26°). */
  private static readonly LOCK_BREAK = 0.45;
  private static readonly LOCK_RANGE = 35;

  /**
   * Sticky aim assist for the pea weapons. Look close enough to an enemy and it
   * locks on; the lock then follows that enemy (leading its movement) until you
   * look well away from it, it dies, or it gets out of range. Overwrites `this.aim`.
   */
  private autoAim(projSpeed: number): THREE.Vector3 | null {
    const cam = this.camera.position;
    const fwd = new THREE.Vector3();
    this.camera.getWorldDirection(fwd);
    const angleTo = (c: THREE.Vector3) => {
      const to = c.clone().sub(cam);
      const d = to.length();
      return d > Game.LOCK_RANGE || d < 0.5 ? Infinity : to.normalize().angleTo(fwd);
    };
    // Keep the current lock while it's valid and you haven't looked too far away
    if (this.lockOn && (!this.lockOn.alive() || angleTo(this.lockOn.center()) > Game.LOCK_BREAK)) this.lockOn = null;
    if (!this.lockOn) {
      let bestAng = Game.LOCK_ACQUIRE;
      const consider = (t: NonNullable<Game['lockOn']>) => {
        if (!t.alive()) return;
        const ang = angleTo(t.center());
        if (ang < bestAng) { bestAng = ang; this.lockOn = t; }
      };
      const zero = () => new THREE.Vector3();
      for (const r of this.raiders.targets) consider({ key: r, center: () => r.center, vel: () => r.body.vel, alive: () => r.alive });
      const fm = this.flicker;
      if (fm) consider({ key: fm, center: () => fm.center, vel: () => fm.body.vel, alive: () => fm.alive });
      const dm = this.deep?.mon;
      if (dm) consider({ key: dm, center: () => dm.center, vel: () => dm.body.vel, alive: () => dm.alive });
      for (const king of [this.army?.king, this.throneFight?.king]) {
        if (king) consider({ key: king, center: () => king.center, vel: () => king.body.vel, alive: () => king.alive });
      }
      const dark = this.dark;
      if (dark) {
        for (const t of dark.parts()) consider({ key: t.key as object, center: () => t.center, vel: zero, alive: () => t.alive });
        consider({ key: dark, center: () => dark.center, vel: zero, alive: () => dark.alive });
      }
      for (const c of this.creatures.list) if (c instanceof Rat) consider({ key: c, center: () => c.pos.clone().add(new THREE.Vector3(0, 0.25, 0)), vel: () => c.body.vel, alive: () => !c.dead });
      const range = this.combat.range;
      const ds = range.dummyShape;
      consider({ key: range, center: () => new THREE.Vector3(ds.x, (ds.y0 + ds.y1) / 2, ds.z), vel: zero, alive: () => range.dummy.hp > 0 });
      for (const rt of this.remotes.targets()) {
        const find = () => this.remotes.targets().find((x) => x.id === rt.id);
        consider({ key: rt, center: () => find()?.center ?? rt.center, vel: zero, alive: () => !!find() });
      }
      if (this.lockOn) audio.play('click', { at: this.player.pos });
    }
    const lock = this.lockOn as Game['lockOn'];
    if (!lock) return null;
    const c = lock.center().clone();
    const from = this.player.mode === 'ball' ? this.ball.center : this.player.pos;
    const t = c.distanceTo(from) / projSpeed;
    this.aim.copy(c).addScaledVector(lock.vel().clone().setY(0), t);
    return c;
  }

  private screenPos(p: THREE.Vector3): { x: number; y: number } | null {
    const v = p.clone().project(this.camera);
    if (v.z > 1) return null;
    return { x: ((v.x + 1) / 2) * window.innerWidth, y: ((1 - v.y) / 2) * window.innerHeight };
  }

  // ---------------- On-foot weapons ----------------

  private selectFootWeapon(index: number): void {
    const id = FOOT_IDS[index];
    if (!id) return;
    const w = WEAPONS[id];
    switch (this.arsenal.select(index)) {
      case 'equipped':
        audio.play('equip', { at: this.player.pos });
        this.hud.toast(`${w.icon} ${w.name} ready — ${w.hint}`);
        break;
      case 'holstered':
        audio.play('click', { at: this.player.pos });
        this.hud.toast(`${w.icon} Holstered.`);
        break;
      case 'missing':
        this.hud.toast(`You haven't found a ${w.name} yet. Check the rack at home or look for 🎁 crate beams.`);
        break;
    }
  }

  private updateFootWeapon(dt: number, inp: InputFrame): void {
    const p = this.player;
    this.sinceShot += dt;
    for (const id of this.arsenal.tick(dt, this.firedWeapon)) audio.play(id === 'grape' ? 'pickup' : 'reload', { at: p.pos, pitch: id === 'grape' ? 0.6 : id === 'rocket' ? 0.7 : id === 'void' ? 0.5 : 1, vol: id === 'sniper' ? 0.5 : 1 });
    this.firedWeapon = null;
    const pressed = inp.fireHeld && !this.prevFireHeld;
    this.prevFireHeld = inp.fireHeld;
    const id = this.arsenal.equipped;
    if (!id) {
      if (pressed && this.elapsed - this.shownUnarmedHint > 8) {
        this.shownUnarmedHint = this.elapsed;
        this.hud.toast(this.arsenal.ammo.size ? 'No weapon out. Press 1–9 to equip one.' : 'Unarmed! Grab a weapon from the rack by the burrow, or follow a 🎁 light beam.');
      }
      return;
    }
    // Refill the squirt bottle by wading
    if (this.world.terrain.waterDepth(p.pos.x, p.pos.z) > 0.02 || p.drinking) {
      if (this.arsenal.refillWater(dt) && !this.refillToast) {
        this.refillToast = true;
        this.hud.toast('💦 Refilling the squirt bottle…');
      }
    } else this.refillToast = false;

    const canFire = !p.dandelion && p.action?.kind !== 'eat' && p.action?.kind !== 'dig' && !p.drinking;
    if (inp.fireHeld && canFire && (p.action?.kind === 'groom' || p.action?.kind === 'alert')) p.action = null;
    if (pressed && canFire && (this.arsenal.ammo.get(id) ?? 0) < 1) {
      audio.play('dry-fire', { at: p.pos });
      this.hud.toast(id === 'squirt' ? '💦 Empty! Stand in water to refill.' : id === 'rocket' || id === 'sniper' ? `${WEAPONS[id].icon} Reloading…` : id === 'void' ? '🔮 The orb is still gathering darkness…' : id === 'grape' ? '🍇 Growing more grapes…' : `Out of ammo for the ${WEAPONS[id].name}.`);
    }
    if (!this.arsenal.step(dt, inp.fireHeld && canFire, { rateMul: this.buffs.rapid > 0 ? 0.5 : 1, free: this.buffs.bottomless > 0 })) return;
    // Muzzle offset from the drawn model, applied to the simulated position
    let origin = p.model.weaponMuzzle(new THREE.Vector3()).sub(p.model.root.position).add(p.pos);
    let target = this.aim;
    if (id === 'sniper' && this.scoped) {
      // Through the scope: the round leaves from your eye, dead on the crosshair
      const fwd = new THREE.Vector3();
      this.camera.getWorldDirection(fwd);
      origin = this.camera.position.clone().addScaledVector(fwd, 0.3);
      target = this.combat.aimPoint(this.camera, 0.3);
      this.shake = Math.max(this.shake, 0.06);
      this.scopeKick = 1;
    } else if (id === 'sniper') this.shake = Math.max(this.shake, 0.12);
    // Only a rocket fired with your feet on the ground can launch you
    if (id === 'rocket') this.rocketFiredAirborne = !p.body.grounded;
    if (id === 'rocket' && p.body.grounded && p.mode === 'normal') {
      // Recoil: the bazooka shoves you the opposite way to where you're aiming.
      const camFwd = new THREE.Vector3();
      this.camera.getWorldDirection(camFwd);
      const straightDown = camFwd.y < -0.97;
      let back = origin.clone().sub(this.aim).normalize();
      if (straightDown) {
        // Looking straight down: blast directly beneath you and go straight up, no angle
        target = new THREE.Vector3(p.pos.x, this.world.groundAt(p.pos.x, p.pos.z), p.pos.z);
        back = new THREE.Vector3(0, 1, 0);
        p.body.vel.x = 0;
        p.body.vel.z = 0;
      }
      const kick = 9;
      p.body.vel.addScaledVector(back, kick);
      if (back.y > 0.2) {
        p.body.vel.y = Math.max(p.body.vel.y, back.y * kick);
        p.body.grounded = false;
      }
      p.knock = Math.max(p.knock, 0.5);
    }
    this.combat.fire(id, origin, target);
    this.firedWeapon = id;
    this.net.sendFire(id, [origin.x, origin.y, origin.z], [target.x, target.y, target.z]);
    p.model.weaponKick();
    this.sinceShot = 0;
    p.idleTime = 0;
  }

  private onWeaponPickup(id: FootWeaponId, at: THREE.Vector3, from: 'crate' | 'rack'): void {
    const w = WEAPONS[id];
    const isNew = !this.arsenal.owns(id);
    const gained = this.arsenal.give(id);
    this.particles.emit('sparkle', at, 24, new THREE.Vector3(0, 1, 0), 1);
    audio.play(from === 'crate' ? 'crate' : 'pickup', { at });
    if (isNew) audio.play('equip', { at, vol: 0.8 });
    if (from === 'crate') this.particles.emit('chip', at, 10, new THREE.Vector3(0, 1.5, 0), 0.8);
    const slot = FOOT_IDS.indexOf(id) + 1;
    if (isNew) {
      if (!this.arsenal.equipped) this.arsenal.select(slot - 1);
      this.hud.toast(`${w.icon} Got the ${w.name}! (key ${slot}) — ${w.hint} LMB to fire.`);
    } else {
      this.hud.toast(gained > 0 ? `${w.icon} +${Math.round(gained)} ${w.name} ammo` : `${w.icon} ${w.name} ammo already full`);
    }
  }

  /** Restore health (food, snacks). */
  private heal(n: number): void {
    this.hp = Math.min(BALL.hamsterHealth, this.hp + n);
  }

  private eatFromPouch(): void {
    const p = this.player;
    if (p.pouch <= 0) {
      this.hud.toast('Your cheeks are empty.');
      return;
    }
    p.pouch--;
    p.startAction('eat', 1.4, 'seed');
    this.heal(20); // eating a seed heals a little
  }

  private award(kind: CollectibleKind): void {
    if (kind === 'seed') {
      this.player.pouch = Math.min(CONFIG.pouch.capacity, this.player.pouch + 1);
      audio.play('pickup', { at: this.player.pos, vol: 0.8 });
      this.player.model.trigger('gulp');
    } else {
      this.heal(25);
      this.player.startAction('eat', 1.8, 'strawberry');
      this.hud.toast('Yum! A wild strawberry!');
      this.discover('strawberry');
    }
  }

  // ---------------- HUD / persistence ----------------

  private promptText(): string | null {
    const p = this.player;
    if (p.mode === 'wheel') return 'W run · Shift sprint · E hop off';
    if (p.mode === 'plane') {
      const pl = this.plane;
      if (pl.grounded) return pl.speed < 3 ? 'W throttle up · Mouse steer · E hop out' : `W/S throttle · get to ${Math.round(PLANE.takeoff * 0.9 * 3.6)} km/h, then Space or look up to take off`;
      return 'Mouse steer · Space climb · Shift dive · W/S throttle · E bail out 🪂';
    }
    if (p.mode === 'sleep') return 'Sleeping… move to wake up';
    if (p.mode === 'ride' && this.riding) return `Riding with ${this.remotes.nameOf(this.riding.id)} ${this.riding.kind === 'car' ? '🧀' : '✈️'} · Q emotes · E / B / Space hop out`;
    const yt = this.yardTool;
    if (yt?.mode === 'place' && yt.piece) {
      const why = yt.status === 'aim' ? ' · aim at the yard' : yt.status === 'out' ? ' · doesn\'t fit there' : yt.status === 'poor' ? ' · not enough seeds!' : '';
      const shown = yt.drag?.cur ?? yt.piece;
      if (yt.drag) return `🔨 Sizing: ${pieceName(shown)} · 🌻${pieceCost(shown)}${why} · ${shown.t === 'stairs' ? 'look up for higher, down for lower' : shown.t === 'wall' ? 'look along to make it longer or shorter, look UP for height' : 'look around to make it bigger or smaller'} · let go to build`;
      const sizable = yt.piece.t !== 'furn';
      const lvl = yt.level != null ? ` · 📏 ${yt.level} m up` : ' · H on a piece: build at its height';
      return `🔨 ${pieceName(yt.piece)}${lvl} · 🌻${pieceCost(yt.piece)}${why} · ${yt.piece.t === 'stairs' ? 'LMB click, or HOLD and look up / down to change how high they go' : sizable ? 'LMB click, or HOLD and look to size it' : 'LMB place'} · Q rotate · X put away · RMB done`;
    }
    if (yt?.mode === 'remove') return this.yardSel ? `🗑️ Selected ${this.yardSel.picked.length} · let go to remove` : '🗑️ Removing: click a piece, or HOLD and look around to select lots (½ seeds back) · X or RMB done';
    if (p.action?.kind === 'dig') return 'Digging…';
    const f = this.focus;
    if (f) {
      switch (f.type) {
        case 'zone':
          switch (f.zone.kind) {
            case 'house': return p.pouch > 0 ? `E — Stash ${p.pouch} seed${p.pouch > 1 ? 's' : ''}` : 'E — Sleep';
            case 'wheel': return 'E — Hop on the wheel';
            case 'water': return 'Hold E — Drink';
            case 'bowl': return this.hp >= BALL.hamsterHealth ? 'Fully healed' : 'Hold E — Eat (heals)';
          }
          break;
        case 'water': return 'Hold E — Drink';
        case 'ladybug': return 'E — Sniff the ladybug';
        case 'tunnel': return f.enter ? 'E — Crawl into the tunnel 🕳️' : 'E — Climb back up to the surface ☀️';
        case 'cave': return f.act === 'enter' ? 'E — Enter the Deep Caverns ⛏️' : 'E — Climb the roots back to the surface ☀️';
        case 'rift': return f.act === 'enter' ? 'E — Step through the rift into the Shadowlands 🌑' : 'E — Step back through the rift, home ☀️';
        case 'plane': return this.plane.stolen ? 'E — Climb into the plane ✈️' : 'E — Steal the rats\' plane! ✈️';
        case 'castleDoor': return this.castleKey ? 'E — Unlock the door with the key 🗝️' : '🔒 Locked: find the key somewhere in the castle';
        case 'dstairs': return f.act === 'down' ? 'E — Go down into the dungeons 🕯️' : 'E — Climb the stairs back up to the castle 🏰';
        case 'doghouse': return 'E — Crawl into the doghouse… 🌳 to the Treelands';
        case 'treeExit': return 'E — Go home through the doghouse 🏠';
        case 'decorate': { const r = roomByRef(this.treehouse, f.room); return r ? `E — Decorate the ${ROOM_TYPES[r.type].name} 🎨` : null; }
        case 'computer': return 'E — Play arcade games 🕹️';
        case 'plot': return 'E — Build a shop here 🏗️';
        case 'deepPortal': return 'E — Explore the Backrooms 🚪 (10 scary levels · single player or multiplayer)';
        case 'forestGate': return f.act === 'enter' ? 'E — Take the path into the Deep Forest 🌲 (lots of rats!)' : 'E — Follow the path back home 🏠';
        case 'ride': return `E — Ride along in ${this.remotes.nameOf(f.id)}'s ${f.kind === 'car' ? 'Cheese Car 🧀' : 'plane ✈️'}`;
        case 'bench': return 'E — Builder\'s Bench: build walls, roofs, floors & more 🔨';
        case 'closet': return 'E — 👗 Closet: buy hats, glasses & cool things to wear';
        case 'pc': return 'E — 🖥️ Use the PC (arcade, paint, notes, calculator, piano)';
        case 'piano': return 'E — 🎹 Play the piano';
        case 'espresso': return this.stats.energy >= 99 ? '☕ Espresso machine: you\'re already full of beans' : 'E — ☕ Make an espresso (refills your energy)';
        case 'job': return `E — Work a shift at the ${ROOM_TYPES[f.kind].name} ${ROOM_TYPES[f.kind].icon} (earn seeds)`;
        case 'fridge': return this.hp >= BALL.hamsterHealth ? 'Fridge: you\'re already full' : 'E — Grab a snack from the fridge 🧀 (heals)';
        case 'bed': return this.stats.energy < 95 ? 'E — Take a nap 🛏️' : 'Bed: not sleepy right now';
        case 'vein': return this.holdT > 0 ? `⛏️ Mining… ${Math.round(this.holdT * 100)}%` : 'Hold E — Mine the crystal vein ⛏️';
        case 'rubble': return this.holdT > 0 ? `🪨 Digging through… ${Math.round(this.holdT * 100)}%` : 'Hold E — Dig through the rubble 🪨';
        case 'chest': {
          const c = this.loot.nearestChest(p.pos);
          return c ? `Hold E — Open ${RARITY[c.rarity].label} Loot Box` : null;
        }
        case 'dock': return this.ballLockout > 0 ? `Battle Ball repairing… ${Math.ceil(this.ballLockout)}s` : 'E — Hop into the Battle Ball';
        case 'item': {
          const it = f.it;
          if (it.kind === 'dandelion') return p.dandelion ? 'E — Blow your dandelion' : 'E — Grab the dandelion clock';
          if (it.kind === 'puffball') return 'Jump on it to bounce! · E — Poke';
          const name = it.kind === 'glowcap' ? 'glowcaps' : it.mushroom === 'amanita' ? (this.journal.has('mushroom-amanita') ? 'Fly Amanita (poisonous!)' : 'red mushroom') : it.mushroom;
          return it.cooldown > this.world.now ? 'Regrowing…' : `E — Nibble the ${name}`;
        }
      }
    }
    if (this.loot.nearestTreasure(p.pos)) return 'Hold G — Dig up the buried treasure! ✖️';
    if (this.pouchFullHint > 0) return 'Cheeks full! Take them home (E at the log) or eat one (L)';
    return null;
  }

  private refreshHud(): void {
    const p = this.player;
    this.hud.setStats(this.stats);
    this.hud.setPouch(p.pouch, CONFIG.pouch.capacity);
    this.hud.setProgress(p.hoard, p.wheelDistance);
    this.hud.setClock(this.world.sky.clock, this.world.sky.isNight);
    this.hud.setPrompt(this.running ? this.promptText() : null);
    const h = this.homeTarget();
    const heading = Math.atan2(Math.sin(this.rig.yaw), -Math.cos(this.rig.yaw));
    const crate = this.pickups.nearestCrate(p.pos);
    const den = this.raiders.nearestDen(p.pos);
    this.hud.setCompass(heading, Math.atan2(h.x - p.pos.x, -(h.z - p.pos.z)), Math.hypot(h.x - p.pos.x, h.z - p.pos.z),
      crate ? { bearing: Math.atan2(crate.pos.x - p.pos.x, -(crate.pos.z - p.pos.z)), dist: Math.hypot(crate.pos.x - p.pos.x, crate.pos.z - p.pos.z) } : null,
      den ? { bearing: Math.atan2(den.center.x - p.pos.x, -(den.center.z - p.pos.z)), dist: Math.hypot(den.center.x - p.pos.x, den.center.z - p.pos.z) } : null,
      this.flag.planted && !this.under ? { bearing: Math.atan2(this.flag.pos.x - p.pos.x, -(this.flag.pos.z - p.pos.z)), dist: Math.hypot(this.flag.pos.x - p.pos.x, this.flag.pos.z - p.pos.z) } : null,
      this.level3Goal() ?? this.forestMark());
    this.hud.setArsenal(p.mode === 'normal' || (p.mode === 'ball' && this.ball.isCar) ? FOOT_IDS.map((id) => ({ id, ammo: this.arsenal.ammo.get(id) ?? -1, max: this.arsenal.maxAmmo(id) })) : null, this.arsenal.equipped);
    const chips: { text: string; kind: 'good' | 'bad' | 'info' }[] = [];
    const rat = this.creatures.huntingRat;
    if (rat) chips.push({ text: '🐀 Hunted!', kind: 'bad' });
    if (audio.muted) chips.push({ text: '🔇 Muted (press M)', kind: 'info' });
    if (p.dizzy > 0) chips.push({ text: `🌀 Dizzy ${Math.ceil(p.dizzy)}s`, kind: 'bad' });
    if (p.glow > 0) chips.push({ text: `✨ Glowing ${Math.ceil(p.glow)}s`, kind: 'good' });
    if (p.dandelion) chips.push({ text: `🌬️ Dandelion ×${p.dandelion.glides}`, kind: 'info' });
    if (this.inHeaven) chips.push({ text: '👼 In heaven: reach the gate!', kind: 'info' });
    if (this.inTree) chips.push({ text: '🌳 Treelands · 🎨 paint pots decorate · 🏁 obby off the east side · T goes home', kind: 'info' });
    if (this.inTree && this.treelands?.obby.active) chips.push({ text: `🏁 Obby ${this.treelands.obby.time.toFixed(1)}s · R plants your flag`, kind: 'good' });
    if (p.mode === 'plane') {
      const pl = this.plane;
      chips.push({ text: `✈️ ${Math.round(pl.speed * 0.25 * 3.6)} km/h · ⛰️ ${Math.round(pl.altitude * 0.25)} m · 🔥 ${Math.round(pl.throttle * 100)}%`, kind: 'info' });
      if (!pl.grounded && pl.speed < PLANE.stall + 1) chips.push({ text: '⚠️ Too slow! Throttle up (W)', kind: 'bad' });
      else if (!pl.grounded && pl.altitude < 6 && pl.speed > PLANE.landMax) chips.push({ text: '⚠️ Too fast to land: throttle down (S)', kind: 'bad' });
    } else if (p.mode === 'normal' && inRatTerritory(p.pos.x, p.pos.z)) {
      let sus = 0;
      for (const r of this.raiders.targets) if (r.alive && r.den.guard && (r.state === 'patrol' || r.state === 'investigate' || r.state === 'return')) sus = Math.max(sus, r.suspicion);
      if (sus > 0.05) chips.push({ text: sus > 0.6 ? '👁️ A guard is onto you!' : '👁️ A guard noticed something…', kind: 'bad' });
      chips.push(p.sneaking ? { text: '🤫 Sneaking', kind: 'good' } : { text: '👣 Hold Shift to sneak', kind: 'info' });
      if (inIsland(p.pos.z) && this.castleKey && !this.dungeonOpen) chips.push({ text: '🗝️ Castle key', kind: 'good' });
    }
    if (this.inCave || this.under) {
      let sus = 0;
      for (const r of this.raiders.targets) if (r.alive && r.den.cave && (r.state === 'patrol' || r.state === 'investigate' || r.state === 'return')) sus = Math.max(sus, r.suspicion);
      if (sus > 0.05) chips.push({ text: sus > 0.6 ? '👁️ A rat is onto you!' : '👁️ Something noticed you…', kind: 'bad' });
      chips.push({ text: this.lanternOn ? '🔦 Light on (F)' : '🌑 Sneaking: light off (F)', kind: this.lanternOn ? 'info' : 'good' });
      chips.push({ text: this.pingCd > 0 ? `🔊 Sonar ${Math.ceil(this.pingCd)}s` : '🔊 Sonar ready (V)', kind: 'info' });
    }
    if (this.glowsticks > 0) chips.push({ text: `🧪 Glowsticks ×${this.glowsticks} (Z)`, kind: 'info' });
    if (this.nightVision > 0) chips.push({ text: `🍄 Night vision ${Math.ceil(this.nightVision)}s`, kind: 'good' });
    else {
      if (this.concealment > 0.55 && p.mode === 'normal' && !this.world.home.isInside(p.pos)) chips.push({ text: '🌿 Hidden', kind: 'good' });
      if (this.playerSafe && p.mode === 'normal') chips.push({ text: '🏠 Safe', kind: 'good' });
    }
    if (this.hp < BALL.hamsterHealth) chips.push({ text: `❤️ ${Math.ceil(this.hp)}`, kind: this.hp < BALL.hamsterHealth * 0.3 ? 'bad' : 'info' });
    if (this.ballLockout > 0) chips.push({ text: `🔧 Ball ${Math.ceil(this.ballLockout)}s`, kind: 'info' });
    for (const k of Object.keys(this.buffs) as PowerUpId[]) {
      if (this.buffs[k] > 0) chips.push({ text: `${POWERUPS[k].icon} ${POWERUPS[k].name} ${Math.ceil(this.buffs[k])}s`, kind: 'good' });
    }
    this.hud.setVitals(p.mode === 'normal' ? { hp: this.hp / BALL.hamsterHealth, shield: this.shield / 100, show: !!this.arsenal.equipped || this.hp < BALL.hamsterHealth || this.shield > 0 } : null);
    this.hud.setPromptProgress(this.chestProgress);
    this.hud.setStatus(chips);
    this.hud.setDanger((!!rat && rat.state === 'chase') || this.sinceHurt < 0.4);
    const b = this.ball;
    this.hud.setCombat({
      show: p.mode === 'ball', car: b.isCar,
      armor: b.armor / b.stats.armor, hp: this.hp / BALL.hamsterHealth, heat: b.heat, overheated: b.overheated > 0,
      mortarReady: b.mortarCooldown <= 0, boostReady: b.boostCooldown <= 0,
      mineReady: b.burrCooldown <= 0, mines: this.combat.mines.filter((m) => !m.remote).length,
      weapon: PRIMARIES.indexOf(b.weapon), charge: b.charge,
    });
  }

  // ---------------- Grappling hook & paraglider ----------------

  /**
   * R fires the hook at the crosshair; it flies out, and if it bites into the ground
   * or an obstacle within range it reels you in. R or Space lets go (Space gives a
   * hop, handy for opening the paraglider). Returns true if it consumed the jump press.
   */
  private updateGrapple(dt: number, pressed: boolean, jump: boolean): boolean {
    const p = this.player;
    const release = (hop: number) => {
      if (p.grapple) p.body.vel.y = Math.max(p.body.vel.y, hop);
      p.grapple = null;
      if (this.hook) this.hook.phase = 'retract';
    };
    if (p.mode !== 'normal') { p.grapple = null; p.glider = false; this.hook = null; return false; }
    if (pressed) {
      if (this.hook && this.hook.phase !== 'retract') {
        release(3);
        audio.play('click', { at: p.pos });
      } else if (!this.hook && this.inTree && this.treelands?.obby.inArea(p.pos)) {
        // On the obby, R plants your own respawn flag instead (no grappling here)
        const r = this.treelands.obby.placeFlag(p.body);
        if (r === 'ok') { audio.play('chime', { at: p.pos, pitch: 1.4 }); this.hud.toast('🚩 Flag planted! Fall off and you come back here. (R again moves it)'); }
        else {
          audio.play('dry-fire', { at: p.pos });
          this.hud.toast(r === 'air' ? '🚩 Land first, then plant your flag.' : r === 'unsafe' ? '🚩 Not on something that moves, crumbles or bounces! Pick solid ground.' : '🚩 Start the obby first (step on the START pad), then you can plant flags. No grappling on the obby!');
        }
      } else if (!this.hook && noGrappleAt(p.pos.x, p.pos.z)) {
        if (this.elapsed - this.grappleToastAt > 3) {
          this.grappleToastAt = this.elapsed;
          this.hud.toast('🚫 The grappling hook won\'t work in the castle or the dungeons. Sneak!');
          audio.play('dry-fire', { at: p.pos });
        }
      } else if (!this.hook) {
        const aim = this.combat.aimPoint(this.camera, this.rig.actualDistance + 0.35);
        const from = p.pos.clone().add(new THREE.Vector3(0, 0.25, 0));
        const dir = aim.clone().sub(from).normalize();
        let hit = this.combat.castSolid(from, from.clone().addScaledVector(dir, Game.HOOK_RANGE));
        // (it won't catch on the obby's platforms, even aimed from the deck)
        if (hit && this.inTree && this.treelands?.obby.inArea(hit.point)) hit = null;
        this.hook = { phase: 'fly', pos: from.clone(), dir, target: hit ? hit.point.clone().addScaledVector(hit.normal, 0.05) : null, travelled: 0, t: 0, best: Infinity, stuck: 0 };
        audio.play('grapple-fire', { at: p.pos });
        p.glider = false;
      }
    }
    const h = this.hook;
    if (!h) return false;
    h.t += dt;
    if (h.phase === 'fly') {
      const step = Game.HOOK_SPEED * dt;
      h.travelled += step;
      const goal = h.target ? h.target.distanceTo(p.pos.clone().add(new THREE.Vector3(0, 0.25, 0))) : Game.HOOK_RANGE;
      h.pos.addScaledVector(h.dir, step);
      if (h.target && (h.travelled >= goal || h.pos.distanceTo(h.target) < step)) {
        h.pos.copy(h.target);
        h.phase = 'attached';
        h.t = 0;
        // Aim to arrive just short of the surface, a little above it
        p.grapple = h.target.clone().addScaledVector(h.dir, -0.35).add(new THREE.Vector3(0, 0.15, 0));
        audio.play('grapple-latch', { at: h.target });
        this.particles.emit('dirt', h.target, 6, new THREE.Vector3(0, 1, 0), 0.4);
      } else if (!h.target && h.travelled > Game.HOOK_RANGE) {
        h.phase = 'retract';
        audio.play('click', { at: p.pos });
      }
    } else if (h.phase === 'attached') {
      const d = p.grapple ? p.pos.distanceTo(p.grapple) : 0;
      if (jump) { release(5); return true; }
      // Made progress? Otherwise we're snagged on something: let go.
      if (d < h.best - 0.05) { h.best = d; h.stuck = 0; } else h.stuck += dt;
      if (d < 0.6 || h.t > 7 || h.stuck > 0.5) {
        release(4.5); // pop up so you land on top of ledges
      }
    } else {
      const back = p.pos.clone().add(new THREE.Vector3(0, 0.25, 0)).sub(h.pos);
      const len = back.length();
      if (len < 1.2) { this.hook = null; return false; }
      h.dir.copy(back).normalize().negate();
      h.pos.addScaledVector(back.normalize(), Math.min(len, Game.HOOK_SPEED * 1.3 * dt));
    }
    return false;
  }

  // ---------------- Paraglider flight view & instruments ----------------

  /** 0..1 blend from the normal chase camera to the under-the-hamster flight camera. */
  private flightCam = 0;
  /** Shift held this frame (the glider dives with it). */
  private lastSprint = false;
  private flight = { time: 0, dist: 0, maxAlt: 0, last: new THREE.Vector3(), vy: 0 };
  private wasFlying = false;

  /** Per frame: fade the flight view in/out and update the side-of-screen instruments. */
  private updateUnderView(dt: number): void {
    const p = this.player;
    const flying = p.glider && p.mode === 'normal';
    const on = flying && !this.scoped; // looking down the scope replaces the flight view
    const pos = p.model.root.position;
    if (flying && !this.wasFlying) this.flight = { time: 0, dist: 0, maxAlt: 0, last: pos.clone(), vy: 0 };
    this.wasFlying = flying;
    this.flightCam = on ? Math.min(1, this.flightCam + dt * 3) : Math.max(0, this.flightCam - dt * 4);
    // Stamina bar: shows while flying, or until it has refilled after landing
    const stam = p.glideStamina / Player.GLIDE_MAX;
    const sb = document.getElementById('glide-stam')!;
    const showStam = p.mode === 'normal' && (flying || (stam < 1 && !p.body.grounded));
    sb.classList.toggle('show', showStam);
    sb.classList.toggle('low', stam < 0.25);
    sb.classList.toggle('empty', stam <= 0);
    (sb.querySelector('.gs-fill') as HTMLElement).style.width = `${(stam * 100).toFixed(1)}%`;
    (sb.querySelector('.gs-secs') as HTMLElement).textContent = stam <= 0 ? 'land to rest' : `${Math.ceil(p.glideStamina)} s`;
    const el = document.getElementById('flight-hud')!;
    el.classList.toggle('show', on);
    if (!on) return;
    // Flight stats
    const f = this.flight;
    const alt = Math.max(0, pos.y - this.world.groundAt(pos.x, pos.z));
    f.time += dt;
    f.dist += Math.hypot(pos.x - f.last.x, pos.z - f.last.z);
    f.vy += ((dt > 0 ? (pos.y - f.last.y) / dt : 0) - f.vy) * (1 - Math.exp(-6 * dt));
    f.last.copy(pos);
    f.maxAlt = Math.max(f.maxAlt, alt);
    const m = (u: number) => u * 0.25; // world units → "metres" (same scale as the compass)
    const air = m(p.horizontalSpeed);
    // Heading: where you're flying, or where you're looking when hanging still
    const hv = p.body.vel;
    const hdg = Math.hypot(hv.x, hv.z) > 0.5 ? Math.atan2(hv.x, -hv.z) : Math.atan2(Math.sin(this.rig.yaw), -Math.cos(this.rig.yaw));
    const heading = ((hdg * 180) / Math.PI + 360) % 360;
    const card = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(heading / 45) % 8];
    const h = this.homeTarget();
    const homeD = Math.hypot(h.x - pos.x, h.z - pos.z);
    const homeAng = Math.atan2(h.x - pos.x, h.z - pos.z) - this.rig.yaw; // relative to view
    const overWater = this.world.terrain.waterDepth(pos.x, pos.z) > 0.32;
    const set = (sel: string, text: string) => { (el.querySelector(sel) as HTMLElement).textContent = text; };
    set('.fh-alt', m(alt).toFixed(1));
    const vy = m(f.vy);
    set('.fh-vs', `${vy >= 0 ? '▲' : '▼'} ${Math.abs(vy).toFixed(1)} m/s`);
    (el.querySelector('.fh-vs') as HTMLElement).className = `fh-vs ${vy > 0.05 ? 'up' : 'down'}`;
    set('.fh-air', `${air.toFixed(1)} m/s`);
    set('.fh-head', `${card} ${Math.round(heading)}°`);
    set('.fh-time', `${Math.floor(f.time / 60)}:${String(Math.floor(f.time % 60)).padStart(2, '0')}`);
    set('.fh-dist', `${m(f.dist).toFixed(0)} m`);
    set('.fh-max', `${m(f.maxAlt).toFixed(1)} m`);
    set('.fh-glide', p.horizontalSpeed < 0.3 ? 'hovering' : f.vy < -0.05 ? `${(p.horizontalSpeed / -f.vy).toFixed(1)} : 1` : '∞');
    set('.fh-home', `${m(homeD).toFixed(0)} m`);
    (el.querySelector('.fh-arrow') as HTMLElement).style.transform = `rotate(${(-homeAng * 180) / Math.PI + 180}deg)`;
    // Altitude tape: marker climbs a 0–20 m scale
    (el.querySelector('.fh-marker') as HTMLElement).style.bottom = `${Math.min(100, (m(alt) / 20) * 100)}%`;
    const warn: string[] = [];
    if (m(alt) < 0.6 && f.vy < -0.2) warn.push('⚠ PULL UP: landing!');
    if (overWater) warn.push('💧 Over water');
    if (this.lastSprint) warn.push('🪂 DIVING (tiring!)');
    if (stam < 0.25) warn.push(stam <= 0 ? '😮‍💨 EXHAUSTED' : '😮‍💨 Arms tiring: land soon!');
    if (p.body.vel.y > 0.5) warn.push('🔥 Rising!');
    set('.fh-warn', warn.join('  '));
  }

  /** After the chase camera has updated: slide the camera under the hamster while gliding. */
  private applyFlightCam(): void {
    const k = this.flightCam;
    if (k <= 0) return;
    const e = k * k * (3 - 2 * k);
    const pos = this.player.model.root.position;
    // Look where the mouse points (same yaw/pitch as the chase camera)
    const look = this.rig.target.clone().sub(this.camera.position).normalize();
    const under = new THREE.Vector3(pos.x, pos.y - 0.45, pos.z).addScaledVector(new THREE.Vector3(look.x, 0, look.z).normalize(), -0.15);
    under.y = Math.max(under.y, this.world.groundAt(under.x, under.z) + 0.12);
    this.camera.position.lerp(under, e);
    this.camera.lookAt(this.camera.position.clone().add(look));
  }

  private renderGear(dt: number): void {
    const p = this.player;
    // Paraglider canopy pops open / folds away
    const plane = p.planeGlider;
    const open = p.mode === 'normal' && (p.glider || (plane && p.slideT > 0));
    if (open && this.gliderOpen === 0) audio.play(plane ? 'boost' : 'glider-open', { at: p.pos });
    if (!open && this.gliderOpen === 1) audio.play('glider-close', { at: p.pos });
    this.gliderOpen = open ? Math.min(1, this.gliderOpen + dt * (plane ? 8 : 4)) : Math.max(0, this.gliderOpen - dt * 6);
    // The rat plane: you ride on its back, the propeller whirs, it banks and skids
    const rp = this.ratPlaneVis;
    rp.visible = plane && this.gliderOpen > 0.01;
    if (rp.visible) {
      const k = this.gliderOpen;
      rp.scale.setScalar(1.35 * (1 - Math.pow(1 - k, 3)));
      rp.position.set(0, -0.17, 0.02);
      const t = this.elapsed;
      rp.rotation.z = p.slideT > 0 ? Math.sin(t * 30) * 0.04 : Math.sin(t * 1.9) * 0.08;
      rp.rotation.x = p.slideT > 0 ? 0 : -0.05 + Math.sin(t * 2.3) * 0.03;
      const prop = rp.getObjectByName('prop');
      if (prop) prop.rotation.z += dt * (p.slideT > 0 ? 12 : 45);
      if (p.slideT > 0 && t > this.slideDustAt) {
        this.slideDustAt = t + 0.08;
        this.combat.vfx.poof(p.pos.clone().add(new THREE.Vector3(0, 0.05, 0)), 0.25);
        if (Math.random() < 0.35) audio.play('step', { at: p.pos, pitch: 0.6 + Math.random() * 0.3, vol: 0.6 });
      }
    }
    this.glider.visible = !plane && this.gliderOpen > 0.01;
    if (this.glider.visible) {
      const k = this.gliderOpen;
      const s = (1 - Math.pow(1 - k, 3)) * (1 + Math.sin(k * Math.PI) * 0.1);
      this.glider.scale.set(s, Math.max(0.05, s), Math.max(0.05, s));
      // Bank into turns and sway a little
      const t = this.elapsed;
      this.glider.rotation.z = Math.sin(t * 1.7) * 0.05;
      this.glider.rotation.x = -0.12 + Math.sin(t * 2.3) * 0.03;
    }
    // Hook and rope
    const h = this.hook;
    if (!h) { this.grappleVis.hide(); return; }
    const paw = p.model.root.position.clone().add(new THREE.Vector3(0, 0.25, 0));
    this.grappleVis.show(paw, h.pos, h.dir);
  }

  /** Came down in deep water (gliding, rocket jump…): paddle back to the nearest shore. */
  private checkDeepWater(): void {
    const p = this.player;
    const t = this.world.terrain;
    if (this.inHeaven || this.offMap || this.under || p.grapple) return;
    if (t.waterDepth(p.pos.x, p.pos.z) <= 0.32 || p.pos.y > t.waterLevel + 0.25) return;
    // Search outward in rings for dry land
    for (let r = 1; r <= 40; r += 1) {
      const n = Math.max(8, Math.round(r * 4));
      let best: THREE.Vector3 | null = null;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const x = p.pos.x + Math.sin(a) * r, z = p.pos.z + Math.cos(a) * r;
        if (t.waterDepth(x, z) < -0.1) { best = new THREE.Vector3(x, this.world.groundAt(x, z), z); break; }
      }
      if (best) {
        this.particles.emit('splash', new THREE.Vector3(p.pos.x, t.waterLevel, p.pos.z), 20, undefined, 1);
        audio.play('splash', { at: p.pos });
        p.glider = false;
        p.teleport(best, Math.atan2(best.x - p.pos.x, best.z - p.pos.z));
        this.hud.toast('💦 Splash! You paddled back to shore.');
        return;
      }
    }
  }

  private treeCampTimer = 0;
  private readonly treeCampsSeen = new Set<string>();

  /** About two thirds of giant-tree decks host a slinger camp that pelts you from above. */
  private streamTreeCamps(dt: number): void {
    if ((this.treeCampTimer -= dt) > 0 || this.under || this.inHeaven || this.inCave) return;
    this.treeCampTimer = 1;
    const p = this.player.pos;
    for (const d of this.world.chunks.decksNear(p.x, p.z, 70)) {
      const key = `deck:${Math.round(d.x)},${Math.round(d.z)}`;
      if (this.treeCampsSeen.has(key)) continue;
      this.treeCampsSeen.add(key);
      const rng = mulberry32(hashCell(Math.round(d.x), Math.round(d.z), CONFIG.world.seed ^ 0x7ee));
      if (rng() > 0.65) continue;
      // Camp sits on the deck ring between trunk and rim
      const a = rng() * Math.PI * 2, mid = (d.trunkR + d.deckR) / 2;
      const at = new THREE.Vector3(d.x + Math.cos(a) * mid, d.top, d.z + Math.sin(a) * mid);
      const roster: ('slinger')[] = rng() < 0.5 ? ['slinger', 'slinger'] : ['slinger', 'slinger', 'slinger'];
      const den = this.raiders.addStaticDen(key, at, roster);
      den.perch = true;
    }
  }

  // ---------------- Escalation, the rat army & the King Rat ----------------

  /** Rat camps you've cleared (ever). Each one makes rats tougher. */
  private campsCleared = 0;
  /** Rats defeated (ever). Each one makes loot-box seed bags 2% bigger, up to 4×. */
  private ratsKilled = 0;
  private get seedMul(): number {
    return Math.min(4, 1 + this.ratsKilled * 0.02);
  }

  private countRatKill(): void {
    this.ratsKilled++;
    if (this.ratsKilled % 25 === 0) {
      setTimeout(() => this.hud.toast(`🌻 ${this.ratsKilled} rats defeated! Loot boxes now hold ×${this.seedMul.toFixed(1)} seeds.`), 1200);
      this.saveProgress();
    }
  }
  private armiesBeaten = 0;
  /** The army marches when campsCleared reaches this. */
  private nextArmyAt = 5;
  private static readonly ARMY_EVERY = 5;
  private threatDamage = 1;
  private armyTimer = -1;
  private army: { den: Den; deckDens: Den[]; phase: 'march' | 'king' | 'won'; king: KingRat | null; total: number; t: number } | null = null;

  /** Threat level: rat health and damage grow with every camp you clear (and every army you beat). */
  private applyThreat(): void {
    const n = this.campsCleared + this.armiesBeaten * 3;
    this.raiders.level = Math.min(4, 1 + 0.15 * n);
    this.threatDamage = Math.min(2.5, 1 + 0.08 * n);
  }

  private get threatLevel(): number {
    return 1 + this.campsCleared + this.armiesBeaten * 3;
  }

  private onCampCleared(): void {
    this.campsCleared++;
    audio.stinger('victory');
    this.applyThreat();
    const left = this.nextArmyAt - this.campsCleared;
    if (this.armiesBeaten > 0) { // the King is beaten for good: no more armies
      setTimeout(() => this.hud.toast(`🐀 Camp cleared! The rats grow stronger (threat ${this.threatLevel}).`), 2500);
      this.saveProgress();
      return;
    }
    setTimeout(() => {
      if (left <= 0) this.hud.toast('⚔️ You hear war drums in the distance… the RAT ARMY is coming!');
      else this.hud.toast(`🐀 The rats grow stronger (threat ${this.threatLevel}). ${left} more camp${left > 1 ? 's' : ''} until their army marches!`);
    }, 2500);
    if (left <= 0 && !this.army) this.armyTimer = 8;
    this.saveProgress();
  }

  private updateArmy(dt: number): void {
    if (this.armyTimer > 0) {
      this.armyTimer -= dt;
      if (this.armyTimer <= 0) {
        const p = this.player;
        if (this.bossesPaused) {
          this.armyTimer = 10; // boss fights are solo for now: the army waits until you play alone
          if (this.elapsed - this.bossWaitToastAt > 120) { this.bossWaitToastAt = this.elapsed; this.hud.toast('⚔️ The rat army is gathering… it will march when you\'re playing solo (boss fights are single-player for now).'); }
        } else if (this.inHeaven || this.offMap || this.under || this.inCave || this.dark || (p.mode !== 'normal' && p.mode !== 'ball')) this.armyTimer = 5; // wait for a fair moment
        else this.startArmy();
      }
    }
    const a = this.army;
    if (!a) { if (!this.dark && !this.throneFight && !this.flicker) this.hud.setBoss(null); return; }
    a.t += dt;
    const alive = a.den.raiders.filter((r) => r.alive).length;
    // Lost them (ran very far away): the army gives up for now
    if (!a.den.active && a.phase === 'march') { this.endArmy(false); return; }
    if (a.phase === 'march' && (alive <= Math.ceil(a.total * 0.4) || a.t > 50)) this.kingArrives();
    if (a.king) {
      a.king.update(dt, this.world);
      if (!a.king.alive && a.phase === 'king') this.kingDefeated();
      if (a.king.gone) { this.removeKing(a.king); a.king = null; }
    }
    if (a.phase === 'won' && !a.king) { this.endArmy(true); return; }
    this.hud.setBoss(a.king?.alive ? { name: '👑 The King Rat & Rufus the Hound', frac: a.king.hp / a.king.maxHp } : null, a.phase === 'march' ? `⚔️ Rat army: ${alive} left` : null);
  }

  private startArmy(forceAt?: THREE.Vector3): void {
    if (this.armiesBeaten > 0) return; // beaten for good
    const p = this.player.pos;
    const t = this.world.terrain;
    // March in from ~38 units away, on dry land (or where a friend's army is marching from)
    let at: THREE.Vector3 | null = forceAt?.clone() ?? null;
    const base = Math.random() * Math.PI * 2;
    for (let i = 0; i < 24 && !at; i++) {
      const a = base + (i / 24) * Math.PI * 2;
      const x = p.x + Math.sin(a) * 38, z = p.z + Math.cos(a) * 38;
      if (t.waterDepth(x, z) < -0.3) at = new THREE.Vector3(x, this.world.groundAt(x, z), z);
    }
    if (!at) { this.armyTimer = 10; return; }
    const n = this.armiesBeaten;
    const roster: ('scout' | 'slinger' | 'brute')[] = [
      ...Array(6 + 2 * n).fill('scout'), ...Array(4 + n).fill('slinger'), ...Array(2 + n).fill('brute'),
    ];
    const den = this.raiders.spawnArmy(`army-${Date.now()}`, at, roster, true); // each player runs their own copy of a boss fight's rats
    if (!forceAt) this.bossSend('start', 'army', at);
    // Snipers climb into every nearby treetop
    const deckDens: Den[] = [];
    for (const d of this.world.chunks.decksNear(p.x, p.z, 90)) {
      const key = `army-deck:${Math.round(d.x)},${Math.round(d.z)}`;
      const existing = this.raiders.dens.get(`deck:${Math.round(d.x)},${Math.round(d.z)}`);
      if (existing && !existing.cleared) continue; // already manned
      const ang = Math.random() * Math.PI * 2, mid = (d.trunkR + d.deckR) / 2;
      const c = new THREE.Vector3(d.x + Math.cos(ang) * mid, d.top, d.z + Math.sin(ang) * mid);
      const dd = this.raiders.addStaticDen(key, c, ['slinger', 'slinger']);
      dd.perch = true;
      dd.army = true;
      dd.localOnly = true;
      deckDens.push(dd);
    }
    this.army = { den, deckDens, phase: 'march', king: null, total: roster.length, t: 0 };
    audio.play('horn', { at: at });
    audio.play('banner');
    this.shake = Math.max(this.shake, 0.3);
    this.hud.banner('#d23c3c', '⚔️ THE RAT ARMY MARCHES!', `${roster.length} raiders and snipers in the trees. Survive and the King himself will ride out…`);
  }

  /** Seconds of post-respawn protection (no damage). */
  private spawnGrace = 0;

  /** Knocked out during the army / King battle: get back up a short way from the fight. */
  private respawnAtBattle(): void {
    const a = this.army!;
    const p = this.player;
    const t = this.world.terrain;
    const fight = a.king?.alive ? a.king.pos : a.den.center;
    // Back off from the fight along the way you were facing it (fallback: any dry direction)
    const away = p.pos.clone().sub(fight).setY(0);
    const base = away.lengthSq() > 0.01 ? Math.atan2(away.x, away.z) : Math.random() * Math.PI * 2;
    let at: THREE.Vector3 | null = null;
    for (let i = 0; i < 16 && !at; i++) {
      const ang = base + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.4;
      const x = fight.x + Math.sin(ang) * 16, z = fight.z + Math.cos(ang) * 16;
      if (t.waterDepth(x, z) < -0.2) at = new THREE.Vector3(x, this.world.groundAt(x, z), z);
    }
    at ??= p.pos.clone();
    this.world.chunks.primeAround(at, 1);
    p.teleport(at, Math.atan2(fight.x - at.x, fight.z - at.z));
    p.body.vel.set(0, 0, 0);
    this.rig.yaw = p.yaw;
    this.rig.snap();
    this.hp = BALL.hamsterHealth;
    this.spawnGrace = 3;
    this.sinceHurt = 0;
    this.combat.vfx.burst(at.clone().add(new THREE.Vector3(0, 0.3, 0)), new THREE.Color(1, 0.85, 0.4), 0.8);
    audio.play('revive', { at });
    this.hud.toast('💪 Back on your feet with full health! The battle rages on…');
  }

  private kingArrives(forceAt?: THREE.Vector3): void {
    const a = this.army!;
    a.phase = 'king';
    const p = this.player.pos;
    const from = a.den.center.clone().sub(p).setY(0).normalize();
    if (!Number.isFinite(from.x)) from.set(1, 0, 0);
    const at = forceAt?.clone() ?? p.clone().addScaledVector(from, 22);
    at.y = this.world.groundAt(at.x, at.z);
    if (!forceAt) this.bossSend('start', 'king', at);
    a.king = this.makeKing(at, a.den, Math.min(3, 1 + 0.25 * this.armiesBeaten + 0.05 * this.campsCleared));
    audio.play('horn', { at, pitch: 1.2 });
    audio.play('bark', { at });
    this.hud.banner('#ffcc33', '👑 THE KING RAT RIDES IN!', 'Riding Rufus the hound, with a cannon. Dodge his charges sideways!');
  }

  /** The King Rat on Rufus, hooked up to the game (hurts you, summons scouts into `den`). */
  private makeKing(at: THREE.Vector3, den: Den, hpMul: number): KingRat {
    const king = new KingRat(this.scene, at, this.combat.vfx, {
      player: () => {
        const pl = this.player;
        const inBall = pl.mode === 'ball';
        return {
          feet: inBall ? this.ball.body.pos : pl.pos,
          center: inBall ? this.ball.center : pl.pos.clone().add(new THREE.Vector3(0, 0.18, 0)),
          vel: inBall ? this.ball.body.vel : pl.body.vel,
          active: (pl.mode === 'normal' || inBall) && this.koTimer <= 0 && !this.inHeaven,
        };
      },
      damagePlayer: (dmg, dir, knock) => {
        const pl = this.player;
        this.takeDamage(dmg * this.threatDamage, 'raider', new THREE.Vector3());
        const body = pl.mode === 'ball' ? this.ball.body : pl.body;
        body.vel.addScaledVector(dir, knock);
        if (knock > 3) { body.vel.y = Math.max(body.vel.y, knock * 0.5); body.grounded = false; }
        if (pl.mode === 'normal') pl.knock = Math.max(pl.knock, 0.3);
      },
      summon: (pos) => {
        pos.y = this.world.groundAt(pos.x, pos.z);
        this.raiders.summon(den, 'scout', pos);
        this.particles.emit('dirt', pos, 10, new THREE.Vector3(0, 2, 0), 0.8);
      },
      shake: (amt) => (this.shake = Math.max(this.shake, amt)),
      warn: (text) => { this.hud.toast(text); audio.play('click', { pitch: 0.6 }); },
    }, hpMul);
    // Solid to the hamster, and the camera won't clip inside him
    this.world.dynamicColliders.push(king.collider);
    this.world.extraBlockers.push(king.root);
    return king;
  }

  private kingDefeated(): void {
    const a = this.army!;
    const k = a.king!;
    a.phase = 'won';
    const at = k.pos.clone();
    setTimeout(() => {
      this.loot.dropChest(at.clone().add(new THREE.Vector3(1.5, 0, 0)), 'legendary');
      this.loot.dropChest(at.clone().add(new THREE.Vector3(-1.5, 0, 0)), 'epic');
      // Double the seeds: two rings of them
      for (let i = 0; i < 32; i++) {
        const ang = (i / 16) * Math.PI * 2 + (i >= 16 ? 0.2 : 0);
        const r = i < 16 ? 1.2 : 2.1;
        const sp = new THREE.Vector3(at.x + Math.cos(ang) * r, 0, at.z + Math.sin(ang) * r);
        sp.y = this.world.groundAt(sp.x, sp.z);
        this.collectibles.spawnAt(sp, 'seed');
      }
      this.player.hoard += 120;
      this.world.home.setStash(this.player.hoard);
    }, 1500);
    this.armiesBeaten++;
    this.nextArmyAt = this.campsCleared + Game.ARMY_EVERY;
    this.applyThreat();
    this.saveProgress();
    audio.stinger('fanfare');
    const firstWin = !this.arsenal.owns('sniper');
    this.hud.banner('#ffcc33', '👑 KING RAT DEFEATED!', firstWin
      ? '+120 seeds to your stash, a Legendary and an Epic loot box… and the King\'s own SEED SNIPER (key 8)!'
      : '+120 seeds to your stash, a Legendary and an Epic loot box. The King Rat is gone for good!');
    this.arsenal.give('sniper');
    if (firstWin) setTimeout(() => this.hud.toast('🎯 Seed Sniper: press 8, then RIGHT-CLICK to open the scope (time slows). Right-click again to close it.'), 5000);
    const riftWasOpen = !!this.shadow.homeRift;
    setTimeout(() => this.openRift(!riftWasOpen), 7500);
  }

  private removeKing(k: KingRat): void {
    k.dispose();
    const dc = this.world.dynamicColliders, i = dc.indexOf(k.collider);
    if (i >= 0) dc.splice(i, 1);
    const eb = this.world.extraBlockers, j = eb.indexOf(k.root);
    if (j >= 0) eb.splice(j, 1);
  }

  /** Clean up the army (won = after victory; otherwise they retreat for now). */
  private endArmy(won: boolean): void {
    const a = this.army;
    if (!a) return;
    if (a.king) this.removeKing(a.king);
    // Survivors scatter
    this.raiders.removeDen(a.den);
    for (const d of a.deckDens) this.raiders.removeDen(d);
    this.army = null;
    this.hud.setBoss(null);
    if (!won) {
      this.nextArmyAt = this.campsCleared + 2;
      this.saveProgress();
      setTimeout(() => this.hud.toast('🐀 The rat army retreats… for now. Clear 2 more camps and they\'ll be back.'), 3000);
    }
  }

  // ---------------- Building crates (M) ----------------

  private readonly crates = new BuildCrates(this.scene);
  private buildHintShown = false;

  /** Holding M: the grid cell the last crate went in, so sweeping the crosshair lays a wall. */
  private wallDrag: { x: number; z: number; wall: boolean; y: number } | null = null;
  private static readonly WALL_HIGH = 2;

  /** Where the crosshair hits for building, or null for open sky. */
  private buildAim(): { hit: ReturnType<Combat['castSolid']>; fwd: THREE.Vector3 } {
    const fwd = new THREE.Vector3();
    this.camera.getWorldDirection(fwd);
    const from = this.camera.position.clone();
    const reach = this.rig.actualDistance + 5.5;
    return { hit: this.combat.castSolid(from, from.clone().addScaledVector(fwd, reach)), fwd };
  }

  /** Put a crate in (no checks or messages beyond the quiet ones a wall sweep needs). Returns false if it can't go there. */
  private placeCrate(o: THREE.Vector3, quiet: boolean): boolean {
    const p = this.player;
    const c = o.clone().addScalar(CRATE / 2);
    if (c.distanceTo(p.pos.clone().add(new THREE.Vector3(0, 0.2, 0))) > 6.5) return false;
    if (this.crates.occupied(o)) return false;
    const r = p.body.radius;
    if (p.pos.x + r > o.x && p.pos.x - r < o.x + CRATE && p.pos.z + r > o.z && p.pos.z - r < o.z + CRATE
      && p.pos.y + p.body.height > o.y && p.pos.y < o.y + CRATE) return false; // don't wall yourself in
    const res = this.crates.place(o);
    this.world.dynamicColliders.push(res.col);
    for (const old of res.removed) this.dropCollider(old);
    audio.play('hit-wood', { at: res.at, pitch: 0.8 + Math.random() * 0.2, vol: quiet ? 0.5 : 1 });
    if (!quiet) audio.play('thud', { at: res.at, vol: 0.5, pitch: 1.3 });
    this.particles.emit('chip', res.at, quiet ? 3 : 6, new THREE.Vector3(0, 1, 0), 0.5);
    return true;
  }

  /** A column of crates standing on the ground at this grid cell. */
  private wallColumn(x: number, z: number): void {
    const y = this.world.groundAt(x + CRATE / 2, z + CRATE / 2) - 0.03;
    for (let k = 0; k < Game.WALL_HIGH; k++) {
      const o = new THREE.Vector3(x, y + k * CRATE, z);
      if (!this.crates.occupied(o)) this.placeCrate(o, true);
    }
  }

  /** M still held: when the crosshair moves to a new cell, wall up every cell along the way. */
  private dragWall(): void {
    const snap = (v: number) => Math.floor(v / CRATE) * CRATE;
    let d = this.wallDrag;
    if (!d) {
      // The first tap couldn't build (taken or too far)? Start the sweep from where you're aiming anyway
      const { hit } = this.buildAim();
      if (!hit) return;
      d = this.wallDrag = { x: snap(hit.point.x), z: snap(hit.point.z), wall: false, y: hit.point.y };
      return;
    }
    // Follow the crosshair across the ground at the wall's starting height, looking straight
    // through the crates already built (otherwise the wall would grow back toward you)
    const fwd = new THREE.Vector3();
    this.camera.getWorldDirection(fwd);
    const from = this.camera.position;
    if (fwd.y > -0.03) return; // looking at the sky
    const t = (d.y - from.y) / fwd.y;
    if (t < 0) return;
    const pt = from.clone().addScaledVector(fwd, t);
    // Keep it within building reach of you
    const off = new THREE.Vector3(pt.x - this.player.pos.x, 0, pt.z - this.player.pos.z);
    if (off.length() > 5.5) { off.setLength(5.5); pt.set(this.player.pos.x + off.x, pt.y, this.player.pos.z + off.z); }
    const x = snap(pt.x), z = snap(pt.z);
    if (x === d.x && z === d.z) return;
    if (Math.hypot(x - d.x, z - d.z) > 8) { d.x = x; d.z = z; return; } // a wild flick across the map: start fresh
    if (!d.wall) { d.wall = true; this.wallColumn(d.x, d.z); this.hud.toast('🧱 Wall mode! Keep holding M and sweep to build.'); }
    // Walk the grid from the last cell to this one so a fast sweep leaves no gaps
    const steps = Math.max(Math.abs(x - d.x), Math.abs(z - d.z)) / CRATE;
    for (let i = 1; i <= steps; i++) {
      const cx = snap(d.x + ((x - d.x) * i) / steps + CRATE / 2), cz = snap(d.z + ((z - d.z) * i) / steps + CRATE / 2);
      this.wallColumn(cx, cz);
    }
    d.x = x; d.z = z;
  }

  private buildCrate(): void {
    const p = this.player;
    if (this.inHeaven) { this.hud.toast('☁️ Nothing to build with up here.'); return; }
    if (this.inTree) { this.hud.toast('🌳 No crates in the treehouse: decorate it with the 🎨 paint pots instead!'); return; }
    const fwd = new THREE.Vector3();
    this.camera.getWorldDirection(fwd);
    const from = this.camera.position.clone();
    const reach = this.rig.actualDistance + 5.5;
    const hit = this.combat.castSolid(from, from.clone().addScaledVector(fwd, reach));
    // Nothing under the crosshair: drop one just in front of your feet (bridges out over gaps!)
    const flat = new THREE.Vector3(fwd.x, 0, fwd.z).normalize();
    const fallback = p.pos.clone().addScaledVector(flat, CRATE * 1.1);
    fallback.y = p.pos.y - (p.body.grounded ? 0 : CRATE); // in mid-air: a step under you to land on
    const o = this.crates.plan(hit, fallback, (x, z) => this.world.groundAt(x, z));
    const c = o.clone().addScalar(CRATE / 2);
    if (c.distanceTo(p.pos.clone().add(new THREE.Vector3(0, 0.2, 0))) > 6) { this.hud.toast('📦 Too far away to build there.'); audio.play('dry-fire', { pitch: 1.3 }); return; }
    if (this.crates.occupied(o)) { audio.play('dry-fire', { pitch: 1.3 }); return; }
    // Would it trap the hamster inside? Building right under your feet lifts you on top (tower up!)
    const r = p.body.radius;
    const overlaps = p.pos.x + r > o.x && p.pos.x - r < o.x + CRATE && p.pos.z + r > o.z && p.pos.z - r < o.z + CRATE
      && p.pos.y + p.body.height > o.y && p.pos.y < o.y + CRATE;
    if (overlaps) {
      if (o.y + CRATE - p.pos.y > 0.62) { this.hud.toast('📦 No room: you\'re in the way!'); audio.play('dry-fire', { pitch: 1.3 }); return; }
      p.body.pos.y = o.y + CRATE + 0.01;
      p.body.vel.y = Math.max(0, p.body.vel.y);
    }
    const res = this.crates.place(o);
    this.wallDrag = { x: o.x, z: o.z, wall: false, y: this.world.groundAt(o.x + CRATE / 2, o.z + CRATE / 2) };
    this.world.dynamicColliders.push(res.col);
    for (const old of res.removed) this.dropCollider(old);
    audio.play('hit-wood', { at: res.at, pitch: 0.8 + Math.random() * 0.2 });
    audio.play('thud', { at: res.at, vol: 0.5, pitch: 1.3 });
    this.particles.emit('chip', res.at, 6, new THREE.Vector3(0, 1, 0), 0.5);
    if (!this.buildHintShown) {
      this.buildHintShown = true;
      this.hud.toast('📦 Crate built! Hold M and sweep the mouse to build a wall. Aim at a crate to stack onto it. Up to 100 at once (the oldest crumble).');
    }
  }

  private hitCrate(ref: string, dmg: number): boolean {
    const broke = this.crates.hit(ref, dmg);
    if (broke) {
      this.dropCollider(broke.col);
      this.combat.vfx.poof(broke.at, 0.6);
      this.particles.emit('chip', broke.at, 16, new THREE.Vector3(0, 2, 0), 1.2);
      audio.play('wood-break', { at: broke.at });
    }
    return true;
  }

  private dropCollider(c: import('./Physics').Collider): void {
    const dc = this.world.dynamicColliders, i = dc.indexOf(c);
    if (i >= 0) dc.splice(i, 1);
  }

  // ---------------- Emotes: dances (hold Q) ----------------

  private readonly emoteWheel = new EmoteWheel();
  private dance: { id: DanceId; t: number; beat: number; phase: number } | null = null;
  /** How long Q has been held (in the battle ball a short tap cycles weapons instead). */
  private qHeldT = 0;
  /** When the wheel opened (a quick tap makes it stay open), and keys to stop it reopening / firing. */
  private wheelOpenedAt = 0;
  private wheelLatch = false;
  private fireBlock = false;
  private static readonly EMOTE_HOLD = 0.22;

  private startDance(id: DanceId): void {
    const p = this.player;
    const onFoot = p.mode === 'normal';
    if (!onFoot && p.mode !== 'ball' && p.mode !== 'plane' && p.mode !== 'ride') return;
    if (onFoot && !p.body.grounded) { this.hud.toast('💃 Land first, then dance!'); return; }
    const d = DANCES.find((x) => x.id === id)!;
    if (this.dance) audio.stopDanceMusic();
    this.dance = { id, t: 0, beat: -1, phase: 0 };
    p.action = null;
    // Shake it at the camera; reactions are played to the camera too (in a vehicle you face where it goes)
    if (!onFoot) { /* keep facing the way the ball / car / plane is heading */ }
    else if (id === 'wiggle') p.yaw = this.rig.yaw;
    else if (d.page === 3 || id === 'flex' || id === 'salute' || id === 'cheer') p.yaw = this.rig.yaw + Math.PI;
    const isDance = d.page < SONG_PAGES;
    this.hud.toast(`${d.icon} ${d.name}! (keeps going until you open the wheel with Q and pick nothing)`);
    if (isDance) audio.startDanceMusic(id);
    if (id === 'salute') audio.play('squeak', { at: p.pos, pitch: 1.5, vol: 0.5 });
  }

  /** Little emoji that float up from your head during some emotes (💖, 💤, 😂…). */
  private readonly emoteFx: { el: HTMLElement; pos: THREE.Vector3; t: number; dx: number }[] = [];

  private spawnEmoteFx(icon: string): void {
    if (this.emoteFx.length > 12) return;
    const el = document.createElement('div');
    el.className = 'emote-fx';
    el.textContent = icon;
    document.body.appendChild(el);
    const pos = this.player.pos.clone();
    pos.y += 0.42;
    this.emoteFx.push({ el, pos, t: 0, dx: (Math.random() - 0.5) * 0.25 });
  }

  private updateEmoteFx(dt: number): void {
    const v = new THREE.Vector3();
    for (let i = this.emoteFx.length - 1; i >= 0; i--) {
      const f = this.emoteFx[i];
      f.t += dt;
      if (f.t > 1.8) { f.el.remove(); this.emoteFx.splice(i, 1); continue; }
      f.pos.y += dt * 0.28;
      f.pos.x += f.dx * dt;
      v.copy(f.pos).project(this.camera);
      if (v.z > 1) { f.el.style.opacity = '0'; continue; }
      const x = (v.x + 1) / 2 * window.innerWidth, y = (1 - v.y) / 2 * window.innerHeight;
      const pop = Math.min(1, f.t * 6);
      const a = Math.min(1, (1.8 - f.t) / 0.6);
      f.el.style.opacity = String(a);
      f.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${0.5 + pop * 0.5}) rotate(${Math.sin(f.t * 4) * 10}deg)`;
    }
  }

  /** Per-beat sounds (and floating emoji) for the emotes that aren't dances. */
  private emoteBeat(id: DanceId, beat: number): void {
    const at = this.player.pos;
    const sq = (pitch: number, vol: number) => audio.play('squeak', { at, pitch: pitch + Math.random() * 0.15, vol });
    switch (id) {
      case 'clap': audio.play('dance-clap', { at, vol: 0.55 }); break;
      case 'laugh': sq(1.7 + (beat % 3) * 0.12, 0.35); break;
      case 'cry': if (beat % 2 === 0) sq(0.7, 0.4); break;
      case 'angry': audio.play('dance-stomp', { at, vol: 0.45 }); if (beat % 4 === 0) sq(0.55, 0.45); break;
      case 'wave': if (beat % 4 === 0) sq(1.4, 0.4); break;
      case 'love': if (beat % 4 === 0) sq(1.15, 0.35); break;
      case 'shrug': if (beat % 2 === 0) sq(1.3, 0.35); break;
      case 'cheer': sq(1.8, 0.3); if (beat % 2 === 0) audio.play('dance-clap', { at, vol: 0.4 }); break;
      case 'sleep': if (beat % 3 === 0) sq(0.45, 0.18); break;
      case 'flex': if (beat % 2 === 0) audio.play('dance-stomp', { at, vol: 0.3, pitch: 1.3 }); break;
    }
  }

  private stopDance(): void {
    if (this.dance) audio.stopDanceMusic();
    this.dance = null;
    this.player.model.dance = null;
  }

  private stepDance(dt: number): void {
    const d = this.dance!;
    const p = this.player;
    d.t += dt;
    // Hanging from the paraglider: pause the moves (the music keeps going)
    p.model.dance = p.glider ? null : { id: d.id, t: d.t };
    p.idleTime = 0;
    const info = DANCES.find((x) => x.id === d.id)!;
    const bpm = info.bpm;
    const beat = Math.floor((d.t * bpm) / 60);
    if (beat !== d.beat) {
      d.beat = beat;
      // Dancers give a happy squeak every couple of bars; the other emotes have their own sounds
      if (d.id === 'macarena' && beat % 16 === 15) audio.play('squeak', { at: p.pos, pitch: 1.6, vol: 0.6 }); // hey!
      if (info.page < SONG_PAGES) { if (beat % 8 === 7) audio.play('squeak', { at: p.pos, pitch: 1.2 + Math.random() * 0.4, vol: 0.5 }); }
      else this.emoteBeat(d.id, beat);
      if (info.fx && beat % (d.id === 'sleep' ? 1 : 2) === 0) this.spawnEmoteFx(info.fx);
    }
    if (d.id === 'backflip') {
      // Matches the model's flip: spring at 22% of each 2-beat cycle, land at 78%
      const c = ((d.t * bpm / 60) % 2) / 2;
      if (d.phase < 0.22 && c >= 0.22) audio.play('jump', { at: p.pos, pitch: 1.2 });
      if (d.phase < 0.78 && c >= 0.78) audio.play('land', { at: p.pos });
      d.phase = c;
    }
    // The moonwalk glides you backwards; the worm scoots you forward
    const walking = p.horizontalSpeed > 0.3 || p.mode !== 'normal';
    const glide = walking ? 0 : d.id === 'moonwalk' ? -0.55 : d.id === 'worm' ? 0.3 * Math.max(0, Math.sin((d.t * bpm / 60) * Math.PI)) : 0;
    if (glide) {
      const nx = p.pos.x + Math.sin(p.yaw) * glide * dt, nz = p.pos.z + Math.cos(p.yaw) * glide * dt;
      const blocked = this.world.isBlocked(nx, nz) || this.world.collidersNear(nx, nz).some((c) => c.kind === 'cyl'
        ? Math.hypot(c.x - nx, c.z - nz) < c.r + p.body.radius && p.pos.y < c.maxY && p.pos.y + 0.3 > c.minY
        : nx > c.minX - p.body.radius && nx < c.maxX + p.body.radius && nz > c.minZ - p.body.radius && nz < c.maxZ + p.body.radius && p.pos.y < c.maxY - 0.05 && p.pos.y + 0.3 > c.minY);
      if (!blocked) { p.body.pos.x = nx; p.body.pos.z = nz; }
    }
  }

  // ---------------- Seed Sniper scope ----------------

  /** Scoped in: first-person through the Seed Sniper's scope, with bullet-time. */
  private scoped = false;
  /** Game speed (1 = normal; eases to 0.3 while scoped). */
  private timeScale = 1;
  private scopeKick = 0;
  /** The scope has been used during this flight (resets on landing). */
  private scopeFlightUsed = false;
  private glideDeniedAt = -99;
  private scopePrevPitch = 0;

  private setScoped(on: boolean): void {
    if (on === this.scoped) return;
    this.scoped = on;
    document.body.classList.toggle('scoped', on);
    document.body.classList.toggle('slowmo', on);
    audio.play(on ? 'scope-in' : 'scope-out', { at: this.player.pos });
    audio.play(on ? 'slowmo-in' : 'slowmo-out', { vol: 0.8 });
    this.rig.sensMul = on ? 0.28 : 1;
    if (on) { this.scopePrevPitch = this.rig.pitch; this.rig.minPitch = -1.3; }
    else { this.rig.scopeEye = null; this.rig.pitch = Math.max(-0.45, Math.min(1.2, this.rig.pitch)); this.rig.snap(); }
    this.player.model.root.visible = !on;
  }

  private updateScopeView(dt: number): void {
    if (!this.scoped) {
      if (this.rig.scopeEye) this.rig.scopeEye = null;
      return;
    }
    const p = this.player;
    const eye = (this.rig.scopeEye ??= new THREE.Vector3());
    eye.copy(p.model.root.position).add(new THREE.Vector3(0, 0.42, 0));
    this.rig.minPitch = -1.3;
    // Recoil: the scope kicks up and settles
    if (this.scopeKick > 0) {
      this.rig.pitch -= this.scopeKick * 0.05;
      this.scopeKick = Math.max(0, this.scopeKick - dt * 8);
    }
    this.player.model.root.visible = false;
    // Range readout
    const aim = this.combat.aimPoint(this.camera, 0.3);
    const el = document.getElementById('scope-range');
    if (el) el.textContent = `${Math.round(aim.distanceTo(this.camera.position))} m`;
  }

  // ---------------- The Shadowlands & the Dark Rat ----------------

  private readonly shadow = new Shadowlands(this.scene);
  private riftSpot: THREE.Vector3 | null = null;
  private dark: DarkRat | null = null;
  private darkBeaten = 0;
  /** Seconds before the Dark Rat can rise again after you beat him (or fled). */
  private darkCooldown = 0;

  /** The rift to the Shadowlands tears open near the burrow. */
  private openRift(announce: boolean): void {
    if (this.shadow.homeRift) return;
    const at = this.riftSpot?.clone() ?? new THREE.Vector3(-18, 0, 12);
    at.y = this.world.groundAt(at.x, at.z);
    const yaw = Math.atan2(-at.x, -at.z); // faces home
    for (const c of this.shadow.openHomeRift(at, yaw)) this.world.dynamicColliders.push(c);
    if (announce) {
      audio.play('rift', { at });
      audio.play('dark-laugh', { at, vol: 0.6 });
      this.shake = Math.max(this.shake, 0.25);
      this.combat.vfx.burst(at.clone().add(new THREE.Vector3(0, 1.8, 0)), new THREE.Color(0.6, 0.2, 1.4), 2);
      this.hud.banner('#b46aff', '🌑 A RIFT TEARS OPEN!', 'Beyond it lie the Shadowlands, a whole new land. Something dark waits there… Follow the purple glow near your burrow.');
    }
  }

  private enterShadowlands(): void {
    const p = this.player;
    if (p.mode === 'ball') this.exitBall();
    for (const c of this.shadow.build((x, z) => this.world.groundAt(x, z))) this.world.dynamicColliders.push(c);
    const to = new THREE.Vector3(SHADOW_ARRIVAL.x, 0, SHADOW_ARRIVAL.y + 1.5);
    to.y = this.world.groundAt(to.x, to.z);
    this.warp(to, 0);
    audio.play('rift', { at: to, vol: 0.7 });
    if (this.darkBeaten === 0) this.hud.banner('#b46aff', '🌑 THE SHADOWLANDS', 'Follow the violet braziers to the ring of black spires… the Dark Rat is waiting.');
    else this.hud.banner('#b46aff', '🌑 THE SHADOWLANDS', 'The Dark Rat is gone for good. His arena stands empty; explore all you like.');
  }

  private exitShadowlands(): void {
    const r = this.shadow.homeRift;
    if (this.dark?.alive) this.endDark(false);
    const out = r ? r.pos.clone().add(new THREE.Vector3(Math.sin(r.group.rotation.y) * 2.2, 0, Math.cos(r.group.rotation.y) * 2.2)) : this.world.spawnPoint.clone();
    out.y = this.world.groundAt(out.x, out.z);
    this.warp(out, r ? r.group.rotation.y : 0);
    this.hud.toast('☀️ Back home through the rift.');
    this.saveProgress();
  }

  private updateDark(dt: number): void {
    this.darkCooldown = Math.max(0, this.darkCooldown - dt);
    const p = this.player;
    const inShadow = inShadowlands(p.pos.z);
    if (!this.dark) {
      // Walk into the ring of spires and he rises
      if (inShadow && this.darkBeaten === 0 && this.shadow.built && this.darkCooldown <= 0 && !this.army && !this.bossesPaused && p.mode === 'normal' && this.koTimer <= 0
        && Math.hypot(p.pos.x - SHADOW_ARENA.x, p.pos.z - SHADOW_ARENA.y) < ARENA_R - 4) this.startDark();
      return;
    }
    const d = this.dark;
    // Left the Shadowlands (teleported home, heaven…): he sinks back into the dark
    if (!inShadow && d.alive && !this.inHeaven && this.koTimer <= 0) { this.endDark(false); return; }
    d.update(dt, this.world);
    if (!d.alive && !this.darkWon) this.darkDefeated();
    if (d.gone) { this.endDark(true); return; }
    if (d.alive) {
      const st = d.status;
      this.hud.setBoss({ name: `🌑 The Dark Rat · Phase ${d.phase}${st ? ` · ${st}` : ''}`, frac: d.hp / d.maxHp });
    }
  }

  private darkWon = false;

  private startDark(remote = false): void {
    const at = new THREE.Vector3(SHADOW_ARENA.x, 0, SHADOW_ARENA.y + 8);
    at.y = this.world.groundAt(at.x, at.z) + 0.9;
    this.darkWon = false;
    const mul = Math.min(3, 1 + 0.35 * this.darkBeaten + 0.1 * this.armiesBeaten);
    const den = this.raiders.spawnArmy(`shadow-adds-${Date.now()}`, new THREE.Vector3(SHADOW_ARENA.x, at.y, SHADOW_ARENA.y), [], true);
    this.darkAdds = den;
    if (!remote) this.bossSend('start', 'dark', at);
    this.dark = this.makeDark(at, den, mul, () => this.dark?.collider);
    audio.play('rift', { at, pitch: 0.7 });
    this.shake = Math.max(this.shake, 0.4);
    this.hud.banner('#b46aff', '🌑 THE DARK RAT RISES!', 'Shoot his 3 orbiting crystals to break his shield, then hit his glowing heart. Dodge the beam AFTER the line flashes; jump his shockwave rings.');
  }

  /** The Dark Rat, hooked up to the game (hurts you, summons adds into `den`). */
  private makeDark(at: THREE.Vector3, den: Den, mul: number, self: () => Collider | undefined): DarkRat {
    const d = new DarkRat(this.scene, at, this.combat.vfx, {
      player: () => {
        const pl = this.player;
        const inBall = pl.mode === 'ball';
        return {
          feet: inBall ? this.ball.body.pos : pl.pos,
          center: inBall ? this.ball.center : pl.pos.clone().add(new THREE.Vector3(0, 0.18, 0)),
          vel: inBall ? this.ball.body.vel : pl.body.vel,
          active: (pl.mode === 'normal' || inBall) && this.koTimer <= 0 && !this.inHeaven && this.spawnGrace <= 0,
          grounded: inBall ? this.ball.body.grounded : pl.body.grounded,
        };
      },
      damagePlayer: (dmg, dir, knock) => {
        const pl = this.player;
        this.takeDamage(dmg * this.threatDamage, 'raider', new THREE.Vector3());
        const body = pl.mode === 'ball' ? this.ball.body : pl.body;
        body.vel.addScaledVector(dir, knock);
        if (knock > 3) { body.vel.y = Math.max(body.vel.y, knock * 0.5); body.grounded = false; }
        if (pl.mode === 'normal') pl.knock = Math.max(pl.knock, 0.3);
        this.shake = Math.max(this.shake, Math.min(0.45, dmg / 50));
      },
      summon: (pos) => {
        pos.y = this.world.groundAt(pos.x, pos.z);
        this.raiders.summon(den, Math.random() < 0.3 ? 'slinger' : 'scout', pos);
        this.combat.vfx.poof(pos.clone().add(new THREE.Vector3(0, 0.3, 0)), 0.7);
      },
      shake: (amt) => (this.shake = Math.max(this.shake, amt)),
      warn: (text) => { this.hud.toast(text); audio.play('click', { pitch: 0.5 }); },
      solidHit: (a, b) => this.combat.castSolid(a, b, self())?.point ?? null,
      pushPlayer: (dv) => {
        const pl = this.player;
        const body = pl.mode === 'ball' ? this.ball.body : pl.body;
        body.pos.add(dv);
      },
    }, mul);
    this.world.dynamicColliders.push(d.collider);
    this.world.extraBlockers.push(d.root);
    return d;
  }

  /** Remove any boss (its collider and camera blocker too). */
  private dropBoss(b: { dispose(): void; collider: Collider; root: THREE.Object3D }): void {
    b.dispose();
    const dc = this.world.dynamicColliders, i = dc.indexOf(b.collider);
    if (i >= 0) dc.splice(i, 1);
    const eb = this.world.extraBlockers, j = eb.indexOf(b.root);
    if (j >= 0) eb.splice(j, 1);
  }

  private darkAdds: Den | null = null;

  private darkDefeated(): void {
    const d = this.dark!;
    this.darkWon = true;
    const at = d.pos.clone();
    at.y = this.world.groundAt(at.x, at.z);
    this.darkBeaten++;
    this.applyThreat();
    this.saveProgress(); // beaten for good, even if you quit before the chest lands
    setTimeout(() => {
      const c = this.loot.spawnChest(`shadow-${Date.now()}`, at.clone(), 'legendary', Math.random() * 6, false, false, false, true);
      c.group.position.y += 3;
      this.combat.vfx.burst(at.clone().add(new THREE.Vector3(0, 0.8, 0)), new THREE.Color(0.6, 0.2, 1.4), 2);
      for (let i = 0; i < 40; i++) {
        const ang = (i / 20) * Math.PI * 2;
        const r = i < 20 ? 2.2 : 3.2;
        const sp = new THREE.Vector3(at.x + Math.cos(ang) * r, 0, at.z + Math.sin(ang) * r);
        sp.y = this.world.groundAt(sp.x, sp.z);
        this.collectibles.spawnAt(sp, 'seed');
      }
      this.player.hoard += 200;
      this.world.home.setStash(this.player.hoard);
      this.saveProgress();
    }, 2000);
    audio.stinger('fanfare');
    if (!this.level3Open) setTimeout(() => this.openLevel3(true), 9000);
    this.hud.banner('#b46aff', '🌑 THE DARK RAT IS DEFEATED!', `+200 seeds to your stash and his SHADOW CHEST${this.arsenal.owns('void') ? '' : ' (with a weapon you\'ve never seen)'}! Hold E to open it.`);
  }

  private endDark(won: boolean): void {
    const d = this.dark;
    if (!d) return;
    d.dispose();
    const dc = this.world.dynamicColliders, i = dc.indexOf(d.collider);
    if (i >= 0) dc.splice(i, 1);
    const eb = this.world.extraBlockers, j = eb.indexOf(d.root);
    if (j >= 0) eb.splice(j, 1);
    if (this.darkAdds) { this.raiders.removeDen(this.darkAdds); this.darkAdds = null; }
    this.dark = null;
    this.hud.setBoss(null);
    this.darkCooldown = won ? 0 : 8;
    if (!won) this.hud.toast('🌑 The Dark Rat sinks back into the shadows… he\'ll be waiting in his arena.');
  }

  // ---------------- Level 3: the rats' airfield, the plane & Rat Island ----------------

  private readonly level3 = new RatIsland(this.scene);
  private readonly plane = new Plane(this.scene);
  private level3Open = false;
  private islandVisited = false;
  private throneFound = false;
  private castleKey = false;
  private dungeonOpen = false;
  private dungeonSky = false;
  private grappleToastAt = -99;
  /** Flying through the cloud bank between the airfield and the island. */
  private crossing: { t: number; to: 'island' | 'home'; warped: boolean } | null = null;
  private planeRespawn = 0;
  private rigDistBeforePlane = 4;
  private sneakHintShown = false;
  private seaHintAt = -99;
  private throneToastAt = -99;
  private crouch = 0;
  private fadeEl: HTMLElement | null = null;
  private readonly planeWorld: PlaneWorld = {
    groundAt: (x, z) => this.world.groundAt(x, z),
    waterDepth: (x, z) => this.world.terrain.waterDepth(x, z),
    solidAt: (q) => this.world.collidersNear(q.x, q.z).some((c) => {
      if (c.disabled || c.oneWay || q.y < c.minY || q.y > c.maxY) return false;
      return c.kind === 'box' ? q.x > c.minX && q.x < c.maxX && q.z > c.minZ && q.z < c.maxZ : Math.hypot(q.x - c.x, q.z - c.z) < c.r;
    }),
  };

  /** The rats open their airfield (after the Dark Rat falls). */
  private openLevel3(announce: boolean): void {
    if (this.level3Open) return;
    this.level3Open = true;
    for (const c of this.level3.buildAirport((x, z) => this.world.groundAt(x, z))) this.world.dynamicColliders.push(c);
    this.world.extraBlockers.push(...this.level3.blockers);
    for (const g of this.level3.airportGuards) this.raiders.addGuardDen(g.key, g.center, g.roster, g.routes, g.leash);
    this.plane.park(this.level3.airportPlane.pos, this.level3.airportPlane.yaw);
    if (announce) {
      audio.play('horn', { vol: 0.7 });
      this.hud.banner('#5aa0ff', '✈️ LEVEL 3: THE RAT AIRFIELD', 'The rats have built a little airfield (follow ✈️ on your compass). Sneak in with Shift, steal their plane and fly SOUTH to Rat Island!');
    }
  }

  private buildIsland(): void {
    if (this.level3.islandBuilt) return;
    const before = this.level3.blockers.length;
    for (const c of this.level3.buildIsland((x, z) => this.world.groundAt(x, z))) this.world.dynamicColliders.push(c);
    for (const c of this.level3.buildDungeon()) this.world.dynamicColliders.push(c);
    this.level3.setCheeseCar(!this.ownedBalls.has('cheese'));
    this.level3.setRatPlane(!this.ratPlaneOwned);
    this.world.extraBlockers.push(...this.level3.blockers.slice(before));
    for (const g of [...this.level3.islandGuards, ...this.level3.dungeonGuards]) this.raiders.addGuardDen(g.key, g.center, g.roster, g.routes, g.leash);
    // Treasure on the keep's upper floor and down in the dungeons, for anyone sneaky enough
    this.loot.spawnChest(`castle-${Date.now()}`, this.level3.chestSpot, 'epic', -Math.PI / 2, false, true);
    this.loot.spawnChest(`dungeon-${Date.now()}`, this.level3.dungeonChest, 'legendary', -Math.PI / 2, false, true);
    if (!this.castleKey) this.level3.placeKey();
    if (this.dungeonOpen || this.sharedDoor) this.level3.openDoor(true);
  }

  /** Park the plane where the player can use it: on the island if they're there, else at the airfield. */
  private parkPlaneForRegion(): void {
    if (inIsland(this.player.pos.z)) {
      this.buildIsland();
      this.plane.park(this.level3.islandPlane.pos, this.level3.islandPlane.yaw);
    } else this.plane.park(this.level3.airportPlane.pos, this.level3.airportPlane.yaw);
  }

  private enterPlane(): void {
    const p = this.player, pl = this.plane;
    if (pl.state !== 'parked') return;
    if (this.scoped) this.setScoped(false);
    p.mode = 'plane';
    p.glider = false;
    p.grapple = null;
    this.hook = null;
    p.sneaking = false;
    p.action = null;
    p.body.vel.set(0, 0, 0);
    pl.state = 'flying';
    this.rigDistBeforePlane = this.rig.distance;
    this.rig.yaw = pl.yaw;
    const first = !pl.stolen;
    pl.stolen = true;
    audio.play('ball-in', { at: pl.pos });
    audio.play('boost', { at: pl.pos, pitch: 0.6 });
    // The engine coughs into life: nearby guards hear it
    this.makeNoise(pl.pos, 18, 1.2);
    if (first) {
      this.hud.banner('#5aa0ff', '✈️ YOU STOLE THE PLANE!', 'Hold W to throttle up, steer with the mouse. Once you\'re fast, press Space (or look up) to take off!');
      if (!this.islandVisited) setTimeout(() => this.hud.toast('🏝️ Rat Island is far to the SOUTH, over the sea. Follow 🏝️ on your compass.'), 6000);
    } else this.hud.toast('✈️ W/S throttle · mouse steer · Space climb · Shift dive · E hop out (or bail out in the air)');
  }

  /** Back on your paws (the plane stays where it is). */
  private leavePlaneState(): void {
    const p = this.player;
    p.mode = 'normal';
    p.model.root.quaternion.identity();
    this.rig.distance = this.rigDistBeforePlane;
  }

  private exitPlane(): void {
    const p = this.player, pl = this.plane;
    if (pl.grounded) {
      if (pl.speed > 3) { this.hud.toast('🛑 Too fast to hop out! Hold S to slow down first.'); return; }
      this.leavePlaneState();
      pl.state = 'parked';
      pl.speed = pl.throttle = 0;
      const out = pl.pos.clone().addScaledVector(pl.right, 1.5);
      out.y = this.world.groundAt(out.x, out.z);
      p.teleport(out, pl.yaw);
      p.body.vel.set(0, 0, 0);
      audio.play('ball-out', { at: out });
      return;
    }
    // Bail out: pop out the top with the paraglider open; the plane goes down on its own
    const seat = pl.seat();
    this.leavePlaneState();
    p.teleport(seat.add(new THREE.Vector3(0, 0.5, 0)), pl.yaw);
    p.body.vel.copy(pl.forward.multiplyScalar(pl.speed * 0.3)).add(new THREE.Vector3(0, 3, 0));
    p.body.grounded = false;
    p.glider = true;
    p.glideStamina = Player.GLIDE_MAX;
    pl.state = 'ghost';
    audio.play('glider-open', { at: p.pos });
    this.hud.toast('🪂 Bailed out! The plane is going down…');
  }

  private stepPlane(dt: number, inp: InputFrame, interact: boolean): void {
    const p = this.player, pl = this.plane;
    if (interact) { this.exitPlane(); if (p.mode !== 'plane') return; }
    // Look up to climb, down to dive; Space pulls up hard, Shift pushes the nose down
    const pitch = THREE.MathUtils.clamp((0.32 - this.rig.pitch) * 1.5, -0.6, 0.5) + (inp.jumpHeld ? 0.45 : 0) - (inp.sprint ? 0.5 : 0);
    let ev = pl.step(dt, { throttle: inp.moveY, yaw: this.rig.yaw - inp.moveX * 0.7, pitch }, this.planeWorld);
    // (Planes can fly in the castle now: just don't hit the walls and towers)
    if (ev?.kind === 'crash') { this.planeCrashed(ev.why, true); return; }
    p.body.pos.copy(pl.seat());
    p.body.vel.copy(pl.forward.multiplyScalar(pl.speed));
    p.body.grounded = true;
    p.yaw = pl.yaw;
    if (ev?.kind === 'takeoff') {
      audio.play('boost', { at: pl.pos, pitch: 0.8 });
      this.hud.toast(inIsland(pl.pos.z) ? '🛫 Airborne! Fly away from the island to head home.' : this.islandVisited ? '🛫 Airborne! Head SOUTH (🏝️ on the compass) for Rat Island.' : '🛫 Airborne! Now fly SOUTH, follow 🏝️ on the compass, out over the sea.');
    } else if (ev?.kind === 'landed') {
      audio.play('thud', { at: pl.pos, vol: 1.2, pitch: 0.7 });
      this.shake = Math.max(this.shake, 0.2);
      this.hud.toast('🛬 Touchdown! Hold S to brake, then E to hop out.');
    }
    if (!pl.grounded && pl.throttle > 0.5 && Math.random() < dt * 6) this.particles.emit('smoke', pl.pos.clone().addScaledVector(pl.forward, -1.2).add(new THREE.Vector3(0, 0.5, 0)), 1, undefined, 0.2);
    // Out over the sea…
    if (!pl.grounded && !this.crossing) {
      if (inIsland(pl.pos.z)) {
        if (Math.hypot(pl.pos.x - ISLAND.x, pl.pos.z - ISLAND.y) > ISLAND_R + 230) this.startCrossing('home');
      } else if (pl.pos.z < AIRPORT.y - 230) this.startCrossing('island');
      else if (Math.hypot(pl.pos.x - AIRPORT.x, pl.pos.z - AIRPORT.y) > 260 && this.elapsed - this.seaHintAt > 20) {
        this.seaHintAt = this.elapsed;
        this.hud.toast('🏝️ Rat Island is to the SOUTH: turn toward 🏝️ on your compass.');
      }
    }
  }

  private planeCrashed(why: CrashWhy, withPilot: boolean): void {
    const pl = this.plane;
    const at = pl.pos.clone().add(new THREE.Vector3(0, 0.5, 0));
    const wet = why === 'water';
    if (wet) {
      this.particles.emit('splash', at, 40, new THREE.Vector3(0, 1, 0), 1.2);
      audio.play('splash', { at, vol: 1.4 });
    } else {
      this.combat.vfx.explosion(at, 2.2);
      audio.play('explosion', { at });
    }
    this.shake = Math.max(this.shake, withPilot ? 0.6 : 0.3);
    pl.state = 'wreck';
    this.planeRespawn = 6;
    if (!withPilot) return;
    const p = this.player;
    this.leavePlaneState();
    if (wet || this.world.terrain.waterDepth(at.x, at.z) > 0.3) {
      // Swim for it: wash up at the nearest runway
      const to = inIsland(at.z) ? this.level3.beachSpot.clone() : this.level3.airportPlane.pos.clone().add(new THREE.Vector3(6, 0, -4));
      to.y = this.world.groundAt(to.x, to.z);
      this.warp(to, 0);
    } else {
      const out = at.clone();
      out.y = this.world.groundAt(out.x, out.z) + 0.2;
      p.teleport(out, pl.yaw);
      p.body.vel.set(0, 5, 0);
      p.body.grounded = false;
    }
    const msg: Record<CrashWhy, string> = {
      fast: 'Too fast! Throttle down (S) before you land.',
      steep: 'Too steep! Come down gently, nose level.',
      water: 'Splash! Planes don\'t float. You swim for the shore…',
      hit: 'You flew into something!',
      net: 'The rats\' anti-plane nets snagged you! No flying over the castle.',
    };
    this.hud.toast(`💥 ${msg[why]} The rats have another plane on the runway.`);
    this.takeDamage(wet ? 10 : 30, 'crash', new THREE.Vector3(0, 1, 0));
  }

  private startCrossing(to: 'island' | 'home'): void {
    this.crossing = { t: 0, to, warped: false };
    if (!this.fadeEl) {
      this.fadeEl = document.createElement('div');
      this.fadeEl.id = 'cloud-fade';
      document.body.appendChild(this.fadeEl);
    }
    void this.fadeEl.offsetWidth;
    this.fadeEl.classList.add('on');
    this.hud.toast(to === 'island' ? '☁️ Out over the sea, through the clouds…' : '☁️ Heading home over the sea…');
  }

  private updateCrossing(dt: number): void {
    const c = this.crossing!;
    c.t += dt;
    const pl = this.plane;
    if (!c.warped && c.t > 0.9) {
      c.warped = true;
      if (this.player.mode === 'plane' && pl.state === 'flying') {
        if (c.to === 'island') {
          this.buildIsland();
          const R = ISLAND_RUNWAY;
          pl.relocate(new THREE.Vector3(R.x, R.h + 30, ISLAND.y + ISLAND_R + 140), Math.PI);
        } else {
          pl.relocate(new THREE.Vector3(AIRPORT.x + 200, this.world.terrain.airportHeight + 26, AIRPORT.y), -Math.PI / 2);
        }
        this.world.chunks.primeAround(pl.pos, 1);
        this.player.body.pos.copy(pl.seat());
        this.rig.yaw = pl.yaw;
        this.rig.snap();
      }
    }
    if (c.t > 1.7) {
      this.fadeEl?.classList.remove('on');
      this.crossing = null;
      if (c.to === 'island') {
        const first = !this.islandVisited;
        this.islandVisited = true;
        this.saveProgress();
        this.hud.banner('#d23c3c', '🏝️ RAT ISLAND', first
          ? 'Land on the beach runway straight ahead (slow down with S!). Then sneak into the castle: hold Shift and stay out of the guards\' vision cones.'
          : 'Land on the beach runway straight ahead, then sneak into the castle.');
      } else this.hud.toast('🏡 Home! The airfield runway is straight ahead. Throttle down and land gently.');
    }
  }

  private updateLevel3(dt: number): void {
    this.level3.update(dt, this.player.pos);
    if (!this.level3Open) return;
    const p = this.player, pl = this.plane;
    const onIsland = inIsland(p.pos.z);
    if (onIsland || (this.net.role === 'host' && this.remotes.positions().some((q) => inIsland(q.z)))) this.buildIsland();
    if (this.crossing) this.updateCrossing(dt);
    // Pilotless after a bail-out: spirals down and breaks up
    if (pl.state === 'ghost') {
      const ev = pl.step(dt, { throttle: -1, yaw: pl.yaw + 0.6, pitch: -0.55 }, this.planeWorld);
      if (ev?.kind === 'crash' || ev?.kind === 'landed') this.planeCrashed(ev.kind === 'crash' ? ev.why : 'steep', false);
    }
    // A fresh plane waits for you in whichever region you're in
    if (pl.state === 'wreck') {
      this.planeRespawn -= dt;
      if (this.planeRespawn <= 0) this.parkPlaneForRegion();
    } else if (pl.state === 'parked' && inIsland(pl.pos.z) !== onIsland) this.parkPlaneForRegion();
    // The bosses keep coming whether you're on foot or driving (Battle Ball / Cheese Car)
    if (p.mode === 'normal' || p.mode === 'ball') {
      this.updateThroneRoom(dt);
      this.updateBackrooms(dt);
    }
    if (p.mode !== 'normal') return;
    // Washed into the sea: paddle back to the beach
    if (onIsland && p.body.grounded && this.world.terrain.waterDepth(p.pos.x, p.pos.z) > 0.3) {
      const to = this.level3.beachSpot.clone();
      to.y = this.world.groundAt(to.x, to.z);
      this.warp(to, 0);
      this.hud.toast('🌊 You paddle back to the beach.');
    }
    if (!this.sneakHintShown && inRatTerritory(p.pos.x, p.pos.z)) {
      this.sneakHintShown = true;
      this.hud.toast('🤫 Rat territory! Hold Shift to SNEAK. Guards only see you inside their cones: the bright part if you sneak, the whole cone if you walk.');
    }
    // The castle key
    if (onIsland && this.level3.keyPresent && Math.hypot(p.pos.x - this.level3.keySpot.x, p.pos.z - this.level3.keySpot.z) < 1.1 && Math.abs(p.pos.y - this.level3.keySpot.y) < 1.5) {
      this.level3.takeKey();
      this.castleKey = true;
      this.saveProgress();
      audio.play('loot', { at: p.pos, pitch: 1.4 });
      audio.play('chime', { at: p.pos });
      this.hud.banner('#c9a227', '🗝️ YOU FOUND THE CASTLE KEY!', 'Now sneak up to the locked door on the keep\'s upper floor and press E to open it.');
    }
    // The secret room in the fake pillar: the Cheese Car
    const L3 = this.level3;
    // …and in the pillar next door: the rat plane
    if (L3.ratPlanePresent && Math.hypot(p.pos.x - L3.ratPlaneSpot.x, p.pos.z - L3.ratPlaneSpot.z) < 1.4 && Math.abs(p.pos.y - L3.ratPlaneSpot.y) < 1.2) {
      L3.setRatPlane(false);
      this.ratPlaneOwned = true;
      try { localStorage.setItem(RAT_PLANE_KEY, '1'); } catch { /* private mode */ }
      this.applyAppearance({ ...this.appearance, glider: 'plane' });
      this.saveProgress();
      audio.stinger('fanfare');
      audio.play('loot', { at: p.pos, pitch: 1.3 });
      this.hud.banner('#5ab4e8', '🐀✈️ YOU FOUND THE RAT PLANE!', 'It\'s your new glider: jump in mid-air to fly it. Twice as fast as the paraglider, it even flies in the castle, and if you land fast you skid along the ground! Switch back to the paraglider in 🎨 Customize.');
    }
    if (L3.cheeseCarPresent && Math.hypot(p.pos.x - L3.cheeseCarSpot.x, p.pos.z - L3.cheeseCarSpot.z) < 1.4 && Math.abs(p.pos.y - L3.cheeseCarSpot.y) < 1.2) {
      L3.setCheeseCar(false);
      this.ownedBalls.add('cheese');
      this.ball.setVariant('cheese', this.appearance.accessoryColor);
      this.saveProgress();
      audio.stinger('fanfare');
      audio.play('loot', { at: p.pos, pitch: 1.2 });
      this.hud.banner('#f6c33a', '🧀 YOU FOUND THE CHEESE CAR!', 'A secret room inside a fake pillar! The Cheese Car replaces your hamster ball: press B to drive it. Fastest ride there is, and it rams like a truck. (Swap back any time in the Seed Store, Y.)');
    }
  }

  // ---------------- Level 3 boss: the King Rat in his throne room ----------------

  private throneKingBeaten = false;
  private throneFight: { king: KingRat | null; den: Den; t: number; won: boolean } | null = null;
  private gateToastAt = -99;

  /** The portcullis opens as you come close; walk in and it slams shut behind you, and the King rides out. */
  private updateThroneRoom(dt: number): void {
    const L3 = this.level3;
    if (!L3.dungeonBuilt) return;
    const p = this.player;
    const f = this.throneFight;
    if (f) { this.stepThroneFight(dt, f); return; }
    if (this.throneKingBeaten) { if (!L3.gateOpen) L3.setGate(true, true); return; }
    const near = inDungeon(p.pos.x, p.pos.z) && Math.hypot(p.pos.x - L3.bossGate.x, p.pos.z - L3.bossGate.z) < 7;
    if (near && !L3.gateOpen) {
      if (this.bossesPaused) {
        if (this.elapsed - this.gateToastAt > 20) {
          this.gateToastAt = this.elapsed;
          this.hud.toast('🔒 The great gate stays shut… the King Rat only fights when you\'re playing solo (boss fights are single-player for now).');
        }
      } else {
        L3.setGate(true);
        audio.play('horn', { at: L3.bossGate, pitch: 0.6 });
        this.shake = Math.max(this.shake, 0.15);
        if (!this.throneFound) {
          this.throneFound = true;
          this.saveProgress();
          audio.stinger('danger');
          this.hud.banner('#d23c3c', '💀 THE GREAT GATE GRINDS OPEN…', 'A giant hall lies beyond. Something BIG is waiting on the throne. Heal up first!');
        } else this.hud.toast('💀 The great gate grinds open…');
      }
    }
    // Step inside the throne room: the gate slams shut behind you
    if (L3.gateOpen && !this.bossesPaused && inThroneRoom(p.pos.x, p.pos.z) && p.pos.x > L3.throneTriggerX && this.koTimer <= 0) this.startThroneFight();
  }

  private startThroneFight(remote = false): void {
    const L3 = this.level3;
    if (!remote) this.bossSend('start', 'throne', L3.throneCenter);
    L3.setGate(false);
    audio.play('hit-metal', { at: L3.bossGate, pitch: 0.4 });
    audio.play('thud', { at: L3.bossGate, pitch: 0.5 });
    this.shake = Math.max(this.shake, 0.45);
    const den = this.raiders.spawnArmy(`throne-${Date.now()}`, L3.throneCenter, [], true);
    this.throneFight = { king: null, den, t: 0, won: false };
    this.hud.banner('#d23c3c', '🔒 THE GATE SLAMS SHUT BEHIND YOU!', 'There\'s no way out now…');
    audio.stinger('danger');
  }

  private stepThroneFight(dt: number, f: NonNullable<Game['throneFight']>): void {
    const L3 = this.level3;
    f.t += dt;
    if (!f.king && !f.won && f.t > 2.5) {
      const at = L3.kingSpawn.clone();
      at.y = this.world.groundAt(at.x, at.z);
      f.king = this.makeKing(at, f.den, 1.8);
      audio.play('horn', { at, pitch: 1.2 });
      audio.play('bark', { at });
      this.hud.banner('#ffcc33', '👑 THE KING RAT!', 'He fled to his castle after you beat his army, and he\'s back on Rufus the hound, angrier than ever. Hide behind the pillars and make Rufus crash into them!');
    }
    const k = f.king;
    if (k) {
      k.update(dt, this.world);
      if (!k.alive && !f.won) this.throneKingDefeated(f);
      if (k.gone) { this.removeKing(k); f.king = null; }
    }
    this.hud.setBoss(k?.alive ? { name: '👑 The King Rat & Rufus (throne room)', frac: k.hp / k.maxHp } : null, null);
    // Fight over (won and the King has faded), or you're no longer in the room (knocked out and moved): wrap up
    const p = this.player.pos;
    if (f.won && !f.king) this.endThroneFight();
    else if (!f.won && this.koTimer <= 0 && !inThroneRoom(p.x, p.z)) this.endThroneFight();
  }

  private throneKingDefeated(f: NonNullable<Game['throneFight']>): void {
    f.won = true;
    const at = f.king!.pos.clone();
    this.throneKingBeaten = true;
    this.saveProgress();
    // Any rats he summoned flee
    for (const r of f.den.raiders) if (r.alive) r.hit(9999, new THREE.Vector3(0, 1, 0), { splash: false, remote: false, weapon: 'seed', impulse: 1 });
    setTimeout(() => {
      this.loot.dropChest(at.clone().add(new THREE.Vector3(0, 0, -1.8)), 'legendary');
      this.loot.dropChest(at.clone().add(new THREE.Vector3(0, 0, 1.8)), 'legendary');
      this.loot.dropChest(at.clone().add(new THREE.Vector3(-2, 0, 0)), 'epic');
      for (let i = 0; i < 40; i++) {
        const ang = (i / 20) * Math.PI * 2 + (i >= 20 ? 0.15 : 0);
        const r = i < 20 ? 1.4 : 2.6;
        const sp = new THREE.Vector3(at.x + Math.cos(ang) * r, 0, at.z + Math.sin(ang) * r);
        sp.y = this.world.groundAt(sp.x, sp.z);
        this.collectibles.spawnAt(sp, 'seed');
      }
      this.player.hoard += 250;
      this.world.home.setStash(this.player.hoard);
    }, 1500);
    audio.stinger('fanfare');
    this.hud.banner('#ffcc33', '👑 THE KING RAT IS DEFEATED!', 'Rat Island is yours! +250 seeds to your stash and two Legendary loot boxes. The gate is open again.');
    setTimeout(() => this.level3.setGate(true), 3000);
  }

  private endThroneFight(): void {
    const f = this.throneFight;
    if (!f) return;
    if (f.king) this.removeKing(f.king);
    this.raiders.removeDen(f.den);
    this.throneFight = null;
    this.hud.setBoss(null);
    // Lost: the gate shuts; it opens again when you come back for another go
    if (!this.throneKingBeaten) this.level3.setGate(false, true);
  }

  // ---------------- The Backrooms (through the fake wall behind the throne) ----------------

  private backroomsBeaten = false;
  private backroomsSeen = false;
  private flicker: Flickerman | null = null;
  private flickerSpawnT = 0;
  private flickerAwayT = 0;
  private flickerWon = false;
  /** Backrooms light level (1 = steady; lower while the Flickerman is close). */
  private brLight = 1;
  private heartT = 0;
  private brToastAt = -99;

  /** Seconds left of a Backrooms blackout (it's close, or it just appeared behind you). */
  private brBlackout = 0;

  private updateBackrooms(dt: number): void {
    const L3 = this.level3;
    if (!L3.dungeonBuilt) return;
    const p = this.player.pos;
    const inside = inBackrooms(p.x, p.z);
    if (inside && !this.backroomsSeen) {
      this.backroomsSeen = true;
      audio.stinger('danger');
      this.hud.banner('#d8c25a', '🟨 THE BACKROOMS', this.backroomsBeaten
        ? 'Just the hum of the lights now. Whatever lived here is gone.'
        : 'You slipped through a FAKE WALL behind the throne… Old carpet. Humming lights. Endless yellow rooms. You are not alone.');
    }
    const m = this.flicker;
    if (!m) {
      this.brLight += (1 - this.brLight) * Math.min(1, dt * 2);
      L3.setBackroomsLight(this.brLight);
      if (!inside || this.backroomsBeaten || this.koTimer > 0) { this.flickerSpawnT = 0; return; }
      if (this.bossesPaused) {
        if (this.elapsed - this.brToastAt > 30) { this.brToastAt = this.elapsed; this.hud.toast('🟨 It\'s quiet… the thing in the Backrooms only hunts when you\'re playing solo.'); }
        return;
      }
      this.flickerSpawnT += dt;
      if (this.flickerSpawnT > 7) this.spawnFlickerman();
      return;
    }
    m.update(dt, this.world);
    // The lights flicker and dim as it closes in; your heart pounds
    const dread = m.alive ? m.dread : 0;
    // Close up the flicker gets violent, with full blackouts where only its eyes show
    this.brBlackout = Math.max(0, this.brBlackout - dt);
    if (dread > 0.7 && this.brBlackout <= 0 && Math.random() < dt * (dread - 0.6) * 1.5) this.brBlackout = 0.15 + Math.random() * 0.35;
    const k = this.brBlackout > 0 ? 0.0
      : dread > 0.05 && Math.random() < dread * 0.35 ? 0.05 + Math.random() * 0.35 : 1 - dread * 0.55;
    this.brLight += (k - this.brLight) * Math.min(1, dt * (this.brBlackout > 0 ? 60 : 20));
    audio.setDread(inside ? dread : 0);
    this.hud.setDread(inside ? dread : 0);
    L3.setBackroomsLight(this.brLight);
    this.heartT -= dt;
    if (dread > 0.3 && this.heartT <= 0 && m.alive) { this.heartT = 1.1 - dread * 0.6; audio.play('heartbeat', { vol: 0.5 + dread * 0.6 }); }
    this.hud.setBoss(m.alive ? { name: '👁️ The Flickerman', frac: m.hp / m.maxHp } : null, null);
    if (!m.alive && !this.flickerWon) this.flickermanDefeated(m);
    if (m.gone) { this.removeFlicker(); return; }
    // Got away (back through the wall)? It loses interest after a bit (and comes back fresh next time)
    if (!inside && this.koTimer <= 0 && m.alive) {
      this.flickerAwayT += dt;
      if (this.flickerAwayT > 4) { this.removeFlicker(); this.hud.toast('🟨 The humming behind the wall fades… for now.'); }
    } else this.flickerAwayT = 0;
  }

  private spawnFlickerman(remote = false): void {
    const L3 = this.level3, map = L3.backrooms, p = this.player.pos;
    if (!remote) this.bossSend('start', 'flicker', p);
    const o = { x: DUNGEON.x, z: DUNGEON.y, y: DUNGEON_FLOOR };
    const me = map.cellOf(p.x, p.z, o.x, o.z);
    if (!me) return;
    const dist = map.distancesFrom(me[0], me[1]);
    const far: number[] = [];
    for (let i = 0; i < dist.length; i++) if (dist[i] >= 7 && dist[i] <= 11) far.push(i);
    const pick = far.length ? far[Math.floor(Math.random() * far.length)] : dist.indexOf(Math.max(...dist));
    const at = map.center(Math.floor(pick / 20), pick % 20, o.x, o.z, this.world.groundAt(o.x + 200, o.z));
    this.flicker = new Flickerman(this.scene, at, this.combat.vfx, this.flickerHooks(() => inBackrooms(this.player.pos.x, this.player.pos.z)), map, o);
    this.world.dynamicColliders.push(this.flicker.collider);
    this.world.extraBlockers.push(this.flicker.root);
    this.flickerWon = false;
    this.flickerAwayT = 0;
    audio.play('growl', { at, pitch: 1.6, vol: 1.2 });
    this.hud.banner('#d8c25a', '👁️ SOMETHING IS COMING', 'The lights flicker when it\'s close. It\'s faster than you. Don\'t take your eyes off it, and back away when its arms go up!');
  }

  /** Hooks for a Flickerman; `where()` says whether you're in its hunting ground. */
  private flickerHooks(where: () => boolean): ConstructorParameters<typeof Flickerman>[3] {
    return {
      player: () => {
        const pl = this.player;
        const inBall = pl.mode === 'ball';
        return {
          feet: inBall ? this.ball.body.pos : pl.pos,
          center: inBall ? this.ball.center : pl.pos.clone().add(new THREE.Vector3(0, 0.18, 0)),
          active: (pl.mode === 'normal' || inBall) && this.koTimer <= 0 && where(),
          vel: inBall ? this.ball.body.vel : pl.body.vel,
        };
      },
      camera: () => ({ pos: this.camera.position, dir: this.camera.getWorldDirection(new THREE.Vector3()) }),
      scare: () => {
        // It's right behind you: lights die, a shriek, the screen flashes
        this.brBlackout = 0.45;
        audio.play('shriek', { vol: 1.3 });
        audio.duck(0.7, 0.4);
        this.shake = Math.max(this.shake, 0.6);
        this.hud.scare();
      },
      damagePlayer: (dmg, dir, knock) => {
        const pl = this.player;
        this.takeDamage(dmg, 'raider', new THREE.Vector3());
        const body = pl.mode === 'ball' ? this.ball.body : pl.body;
        body.vel.addScaledVector(dir, knock);
        body.vel.y = Math.max(body.vel.y, knock * 0.45);
        body.grounded = false;
        if (pl.mode === 'normal') pl.knock = Math.max(pl.knock, 0.35);
      },
      shake: (amt) => (this.shake = Math.max(this.shake, amt)),
      warn: (text) => this.hud.toast(text),
    };
  }

  private removeFlicker(): void {
    const m = this.flicker;
    if (!m) return;
    m.dispose();
    const dc = this.world.dynamicColliders, i = dc.indexOf(m.collider);
    if (i >= 0) dc.splice(i, 1);
    const eb = this.world.extraBlockers, j = eb.indexOf(m.root);
    if (j >= 0) eb.splice(j, 1);
    this.flicker = null;
    this.flickerSpawnT = 0;
    this.hud.setBoss(null);
    audio.setDread(0);
    this.hud.setDread(0);
  }

  private flickermanDefeated(m: Flickerman): void {
    this.flickerWon = true;
    this.backroomsBeaten = true;
    this.saveProgress();
    const at = m.pos.clone();
    setTimeout(() => {
      for (const [dx, dz, r] of [[1.8, 0, 'legendary'], [-1.8, 0, 'legendary'], [0, 1.8, 'legendary'], [0, -1.8, 'epic']] as const) {
        this.loot.dropChest(at.clone().add(new THREE.Vector3(dx, 0, dz)), r);
      }
      for (let i = 0; i < 40; i++) {
        const ang = (i / 20) * Math.PI * 2;
        const r = i < 20 ? 2.6 : 3.4;
        const sp = new THREE.Vector3(at.x + Math.cos(ang) * r, 0, at.z + Math.sin(ang) * r);
        sp.y = this.world.groundAt(sp.x, sp.z);
        this.collectibles.spawnAt(sp, 'seed');
      }
      this.player.hoard += 400;
      this.world.home.setStash(this.player.hoard);
    }, 1800);
    audio.stinger('fanfare');
    this.hud.banner('#ffcc33', '👁️ THE FLICKERMAN IS GONE!', 'The lights stop flickering. +400 seeds to your stash and THREE Legendary loot boxes. You beat the Backrooms!');
  }

  /** Caught in the Backrooms: wake up in the throne room, in front of the fake wall. */
  private respawnFromBackrooms(): void {
    const p = this.player;
    this.removeFlicker();
    const at = this.level3.backroomsWake.clone();
    at.y = this.world.groundAt(at.x, at.z);
    p.teleport(at, Math.PI / 2);
    p.body.vel.set(0, 0, 0);
    p.knock = 0;
    this.rig.yaw = p.yaw;
    this.rig.snap();
    this.hp = BALL.hamsterHealth;
    this.spawnGrace = 3;
    this.sinceHurt = 0;
    this.lockOn = null;
    this.brLight = 1;
    audio.play('revive', { at });
    this.hud.toast('😰 You wake up in the throne room, shaking. The fake wall hums behind the throne… go back if you dare.');
  }

  /** Knocked out by the King: get back up outside the gate (the fight resets). */
  private respawnAtThroneGate(): void {
    const p = this.player;
    this.endThroneFight();
    const at = this.level3.gateOutside.clone();
    at.y = this.world.groundAt(at.x, at.z);
    p.teleport(at, -Math.PI / 2);
    p.body.vel.set(0, 0, 0);
    p.knock = 0;
    this.rig.yaw = p.yaw;
    this.rig.snap();
    this.hp = BALL.hamsterHealth;
    this.spawnGrace = 3;
    this.sinceHurt = 0;
    this.lockOn = null;
    this.combat.vfx.burst(at.clone().add(new THREE.Vector3(0, 0.3, 0)), new THREE.Color(1, 0.85, 0.4), 0.8);
    audio.play('revive', { at });
    this.hud.toast('💪 Back on your feet outside the great gate, with full health. Walk in to face the King again!');
  }

  /** Down the stairs into the dungeons, or back up to the castle. */
  private takeDungeonStairs(act: 'down' | 'up'): void {
    const L3 = this.level3;
    if (act === 'down') {
      const to = L3.dungeonArrival.clone();
      to.y = this.world.groundAt(to.x, to.z);
      this.warp(to, Math.PI / 2);
      audio.play('step', { at: to, pitch: 0.6 });
      this.hud.banner('#8a5a2a', '🕯️ THE DUNGEONS', 'A maze of halls, full of rats. Sneak (Shift) or fight your way to the deepest hall. No grappling hook down here!');
    } else {
      const to = L3.stairsDown.clone().add(new THREE.Vector3(0, 0, -2.5));
      to.y = this.world.groundAt(to.x, to.z);
      this.warp(to, Math.PI);
      this.hud.toast('🏰 Back up the stairs, behind the keep.');
    }
  }

  /** The hamster rides in the cockpit; sneaking crouches it low. */
  private renderPlane(dt: number, alpha: number): void {
    const p = this.player, pl = this.plane;
    // The dungeons are dark, smoky and torch-lit
    if (this.deep && !this.inCave && !this.under) {
      // Explore the Backrooms: each level has its own fog and light (dimming as the monster closes in)
      const def = this.deep.level.def, k = this.deep.light;
      this.world.sky.underground = true;
      this.world.sky.cave = { fog: new THREE.Color(def.fog).multiplyScalar(0.3 + 0.7 * k), density: def.density, exposure: def.exposure, hemi: def.hemi * (0.25 + 0.75 * k), day: !!def.day };
      this.dungeonSky = true;
    } else if (inBackrooms(p.pos.x, p.pos.z) && !this.inCave && !this.under) {
      // The Backrooms: flat, sickly fluorescent light that flickers when the monster is near
      const k = this.brLight;
      this.world.sky.underground = true;
      this.world.sky.cave = { fog: new THREE.Color(0x6e6136).multiplyScalar(0.4 + 0.6 * k), density: 0.028, exposure: 1.7, hemi: 1.9 * k };
      this.dungeonSky = true;
    } else if (inDungeon(p.pos.x, p.pos.z) && !this.inCave && !this.under) {
      this.world.sky.underground = true;
      this.world.sky.cave = { fog: new THREE.Color(0x2a1c10), density: 0.012, exposure: 2, hemi: 1.15 };
      this.dungeonSky = true;
    } else if (this.dungeonSky) {
      this.dungeonSky = false;
      if (!this.inCave && !this.under) { this.world.sky.cave = null; this.world.sky.underground = false; }
    }
    pl.render(dt, alpha, p.mode === 'plane' || pl.state === 'ghost');
    const root = p.model.root;
    if (p.mode === 'plane') {
      pl.seat(root.position);
      root.quaternion.copy(pl.group.quaternion);
    }
    this.crouch += ((p.sneaking ? 1 : 0) - this.crouch) * (1 - Math.exp(-12 * dt));
    root.scale.set(1 + this.crouch * 0.1, 1 - this.crouch * 0.3, 1 + this.crouch * 0.06);
  }

  /** Compass marker for level 3: the airfield, the way to the island, the castle. */
  private level3Goal(): { icon: string; bearing: number; dist: number } | null {
    if (!this.level3Open) return null;
    const p = this.player.pos;
    const mark = (icon: string, x: number, z: number) => ({ icon, bearing: Math.atan2(x - p.x, -(z - p.z)), dist: Math.hypot(x - p.x, z - p.z) });
    if (inBackrooms(p.x, p.z)) return null;
    if (inDungeon(p.x, p.z)) return this.throneKingBeaten || inThroneRoom(p.x, p.z) ? null : mark('👑', this.level3.bossGate.x, this.level3.bossGate.z);
    if (inIsland(p.z)) {
      const L3 = this.level3;
      const inCastle = noGrappleAt(p.x, p.z);
      if (!inCastle) return mark('🏰', CASTLE.x + CASTLE_HALF + 6, CASTLE.y);
      if (this.dungeonOpen) return mark('🕯️', L3.stairsDown.x, L3.stairsDown.z);
      return this.castleKey ? mark('🚪', L3.throneDoor.x, L3.throneDoor.z) : null;
    }
    if (this.player.mode === 'plane' && !this.plane.grounded) return { icon: '🏝️', bearing: Math.PI, dist: Math.max(0, p.z - (AIRPORT.y - 230)) };
    if (inShadowlands(p.z) || this.inCave || this.under || this.inHeaven || this.offMap) return null;
    const g = mark('✈️', AIRPORT.x, AIRPORT.y + 12);
    return g.dist > 12 ? g : null;
  }

  /** Knocked out: wake up at home by the burrow with full health and a moment of protection. */
  private respawnAtBase(): void {
    const p = this.player;
    if (this.under) { this.under = null; this.world.sky.underground = false; }
    if (this.inCave) this.leaveCaveState();
    if (this.dark?.alive) this.endDark(false);
    p.glider = false;
    p.grapple = null;
    this.hook = null;
    p.dandelion = null;
    const home = this.world.spawnPoint.clone();
    this.world.chunks.primeAround(home, 1);
    p.teleport(home, this.world.home.spawnYaw);
    p.body.vel.set(0, 0, 0);
    p.knock = 0;
    this.rig.yaw = this.world.home.spawnYaw;
    this.rig.snap();
    this.hp = BALL.hamsterHealth;
    this.spawnGrace = 3;
    this.sinceHurt = 0;
    this.lockOn = null;
    this.combat.vfx.burst(home.clone().add(new THREE.Vector3(0, 0.3, 0)), new THREE.Color(1, 0.85, 0.4), 0.8);
    audio.play('revive', { at: home });
    this.hud.toast('🏠 You woke up back at your base with full health.');
  }

  /** Knocked out fighting the Dark Rat: back up at the edge of the arena. */
  private respawnAtArena(): void {
    const p = this.player;
    const at = new THREE.Vector3(SHADOW_ARENA.x, 0, SHADOW_ARENA.y - ARENA_R + 3);
    at.y = this.world.groundAt(at.x, at.z);
    p.teleport(at, 0);
    p.body.vel.set(0, 0, 0);
    this.rig.yaw = 0;
    this.rig.snap();
    this.hp = BALL.hamsterHealth;
    this.spawnGrace = 3;
    this.sinceHurt = 0;
    this.combat.vfx.burst(at.clone().add(new THREE.Vector3(0, 0.3, 0)), new THREE.Color(0.8, 0.5, 1), 0.8);
    audio.play('revive', { at });
    this.hud.toast('💪 Back on your feet with full health! The Dark Rat is still here…');
  }

  // ---------------- Multiplayer: the shared boss save & shared boss fights ----------------
  //
  // In a multiplayer game everyone plays with the boss save of whoever is furthest behind, so
  // you can all fight the same bosses together. Your own save is kept safe: it's remembered when
  // the game starts, never written lower, and comes back (plus anything new you beat) when you're
  // playing alone again. Each player runs their own copy of a boss fight, but the boss's health is
  // shared: every hit is sent to everyone, and when it falls it falls for everybody.

  /** Your own boss save while you're playing with someone else's (null = playing solo). */
  private bossReal: BossSave | null = null;
  private readonly peerBoss = new Map<string, BossSave>();
  private bossSentKey = '';
  private bossFrom = '';
  private bossHitToastAt = -99;
  /** Per boss: its health after the last sync, and whether we've reported it down. */
  private readonly bossNet = new WeakMap<object, { hp: number; down: boolean }>();

  private get mpBoss(): boolean {
    return this.net.inSession && this.net.peerCount > 0;
  }

  private ownBoss(): BossSave {
    return {
      campsCleared: this.campsCleared, nextArmyAt: this.nextArmyAt, armiesBeaten: this.armiesBeaten, darkBeaten: this.darkBeaten,
      islandVisited: this.islandVisited, throneFound: this.throneFound, castleKey: this.castleKey, dungeonOpen: this.dungeonOpen,
      throneKingBeaten: this.throneKingBeaten, backroomsBeaten: this.backroomsBeaten,
    };
  }

  private static mergeBoss(a: BossSave, b: BossSave): BossSave {
    const beatKing = a.armiesBeaten > 0 || b.armiesBeaten > 0;
    return {
      campsCleared: Math.max(a.campsCleared, b.campsCleared),
      // Before the King is beaten, the army comes after the most camps of the two
      nextArmyAt: beatKing ? Math.max(a.nextArmyAt, b.nextArmyAt) : Math.min(a.armiesBeaten ? Infinity : a.nextArmyAt, b.armiesBeaten ? Infinity : b.nextArmyAt),
      armiesBeaten: Math.max(a.armiesBeaten, b.armiesBeaten), darkBeaten: Math.max(a.darkBeaten, b.darkBeaten),
      islandVisited: a.islandVisited || b.islandVisited, throneFound: a.throneFound || b.throneFound,
      castleKey: a.castleKey || b.castleKey, dungeonOpen: a.dungeonOpen || b.dungeonOpen,
      throneKingBeaten: a.throneKingBeaten || b.throneKingBeaten, backroomsBeaten: a.backroomsBeaten || b.backroomsBeaten,
    };
  }

  /** How far along a boss save is (lower = further behind). */
  private static bossRank(s: BossSave): number[] {
    const bosses = (s.armiesBeaten > 0 ? 1 : 0) + (s.darkBeaten > 0 ? 1 : 0) + (s.throneKingBeaten ? 1 : 0) + (s.backroomsBeaten ? 1 : 0);
    const steps = [s.islandVisited, s.castleKey, s.dungeonOpen, s.throneFound].filter(Boolean).length;
    return [bosses, steps, s.campsCleared];
  }

  private static cleanBoss(raw: unknown): BossSave | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const n = (v: unknown) => (Number.isFinite(v) ? Math.max(0, Math.min(1e6, Math.floor(Number(v)))) : 0);
    return {
      campsCleared: n(r.campsCleared), nextArmyAt: n(r.nextArmyAt) || Game.ARMY_EVERY, armiesBeaten: n(r.armiesBeaten), darkBeaten: n(r.darkBeaten),
      islandVisited: r.islandVisited === true, throneFound: r.throneFound === true, castleKey: r.castleKey === true, dungeonOpen: r.dungeonOpen === true,
      throneKingBeaten: r.throneKingBeaten === true, backroomsBeaten: r.backroomsBeaten === true,
    };
  }

  private applyBoss(s: BossSave): void {
    this.campsCleared = s.campsCleared;
    this.nextArmyAt = s.nextArmyAt;
    this.armiesBeaten = s.armiesBeaten;
    this.darkBeaten = s.darkBeaten;
    this.islandVisited = s.islandVisited;
    this.throneFound = s.throneFound;
    this.castleKey = s.castleKey;
    this.dungeonOpen = s.dungeonOpen;
    this.throneKingBeaten = s.throneKingBeaten;
    this.backroomsBeaten = s.backroomsBeaten;
    this.applyThreat();
    // The army may be due (or no longer due) under this save
    if (this.armiesBeaten === 0 && this.campsCleared >= this.nextArmyAt && !this.army && this.armyTimer < 0) this.armyTimer = 20;
  }

  private get bossFightOn(): boolean {
    return !!(this.army || this.dark || this.throneFight || this.flicker);
  }

  /** Everyone plays with the lowest player's boss save. */
  private recomputeBoss(): void {
    if (!this.bossReal || this.bossFightOn) return; // (never swap saves mid-fight)
    this.bossReal = Game.mergeBoss(this.bossReal, this.ownBoss());
    let best = { id: this.net.localId, s: this.bossReal };
    for (const [id, s] of this.peerBoss) {
      const a = Game.bossRank(s), b = Game.bossRank(best.s);
      const cmp = a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || (id < best.id ? -1 : 1);
      if (cmp < 0) best = { id, s };
    }
    if (JSON.stringify(best.s) === JSON.stringify(this.ownBoss())) { this.bossFrom = best.id; return; }
    this.applyBoss(best.s);
    if (best.id !== this.bossFrom) {
      this.bossFrom = best.id;
      if (best.id === this.net.localId) this.hud.toast('🤝 Everyone is playing with your boss save.');
      else this.hud.toast(`🤝 Playing with ${this.net.nameOf(best.id)}'s boss save so you can beat the same bosses together. Your own save is safe and comes back when you play solo!`);
    }
  }

  private bossSend(ev: 'start' | 'hp' | 'down', kind: BossKind, at?: THREE.Vector3, dmg?: number): void {
    if (!this.mpBoss) return;
    this.net.send({ type: 'boss', ev, kind, at: at ? [at.x, at.y, at.z] : undefined, dmg });
  }

  /** The boss fights going on right now (arena bosses are solo, so they're not here). */
  private sharedBosses(): [BossKind, { hp: number; alive: boolean; kill(): void }][] {
    const out: [BossKind, { hp: number; alive: boolean; kill(): void }][] = [];
    if (this.army?.king) out.push(['king', this.army.king]);
    if (this.throneFight?.king) out.push(['throne', this.throneFight.king]);
    if (this.dark) out.push(['dark', this.dark]);
    if (this.flicker) out.push(['flicker', this.flicker]);
    return out;
  }

  private tickBossNet(): void {
    const mp = this.mpBoss;
    if (mp && !this.bossReal) { this.bossReal = this.ownBoss(); this.bossSentKey = ''; this.bossFrom = this.net.localId; }
    else if (!mp && this.bossReal) {
      // Playing solo again: your own boss save comes back, plus anything new you beat
      const was = JSON.stringify(this.ownBoss());
      if (!this.bossFightOn) {
        this.applyBoss(Game.mergeBoss(this.bossReal, this.ownBoss()));
        this.bossReal = null;
        this.peerBoss.clear();
        this.bossFrom = '';
        if (JSON.stringify(this.ownBoss()) !== was) this.hud.toast('💾 Playing solo again: your own boss save is back.');
        this.saveProgress();
      }
    }
    if (mp && this.bossReal) {
      const mine = Game.mergeBoss(this.bossReal, this.ownBoss());
      const key = JSON.stringify(mine);
      if (key !== this.bossSentKey) {
        this.bossSentKey = key;
        this.net.send({ type: 'boss', ev: 'save', save: mine });
        this.recomputeBoss();
      } else if (this.bossFrom === '' || !this.bossFightOn) this.recomputeBoss();
    }
    // Shared health: send whatever we knocked off since last frame; say when it falls
    for (const [kind, b] of this.sharedBosses()) {
      let st = this.bossNet.get(b);
      if (!st) { st = { hp: b.hp, down: !b.alive }; this.bossNet.set(b, st); }
      const dealt = st.hp - b.hp;
      if (dealt > 0.01) this.bossSend('hp', kind, undefined, dealt);
      st.hp = b.hp;
      if (!b.alive && !st.down) { st.down = true; this.bossSend('down', kind); }
    }
  }

  private onBossMsg(from: string, m: Extract<GameMsg, { type: 'boss' }>): void {
    if (m.ev === 'save') {
      const s = Game.cleanBoss(m.save);
      if (!s) return;
      this.peerBoss.set(from, s);
      this.recomputeBoss();
      return;
    }
    const kind = m.kind;
    if (m.ev === 'hp' || m.ev === 'down') {
      const hit = this.sharedBosses().find(([k]) => k === kind);
      if (!hit) return;
      const b = hit[1], st = this.bossNet.get(b);
      if (!b.alive) return;
      const dmg = Math.min(5000, Math.max(0, Number(m.dmg) || 0));
      if (m.ev === 'down' || b.hp - dmg <= 0.5) { b.kill(); if (st) st.down = true; }
      else b.hp -= dmg;
      if (st) st.hp = b.hp;
      if (m.ev === 'hp' && this.elapsed - this.bossHitToastAt > 6) { this.bossHitToastAt = this.elapsed; this.hud.toast(`💥 ${this.net.nameOf(from)} is hitting the boss too!`); }
      return;
    }
    // 'start': join in if you're there (and haven't beaten it on this save)
    const at = Array.isArray(m.at) && m.at.length === 3 && m.at.every(Number.isFinite) ? new THREE.Vector3(m.at[0], m.at[1], m.at[2]) : null;
    const p = this.player;
    if (this.arena || this.pvp || this.offMap || this.koTimer > 0 || (p.mode !== 'normal' && p.mode !== 'ball')) return;
    const near = (r: number) => !!at && Math.hypot(at.x - p.pos.x, at.z - p.pos.z) < r;
    const who = this.net.nameOf(from);
    if (kind === 'army' && at && !this.army && this.armiesBeaten === 0 && near(150)) {
      this.armyTimer = -1;
      this.startArmy(at);
      this.hud.toast(`⚔️ ${who}'s rat army is marching: fight it together!`);
    } else if (kind === 'king' && at && this.army && this.army.phase === 'march') this.kingArrives(at);
    else if (kind === 'dark' && !this.dark && this.darkBeaten === 0 && this.shadow.built && inShadowlands(p.pos.z) && near(ARENA_R + 60)) this.startDark(true);
    else if (kind === 'throne' && !this.throneFight && !this.throneKingBeaten && this.level3.dungeonBuilt && inThroneRoom(p.pos.x, p.pos.z)) this.startThroneFight(true);
    else if (kind === 'flicker' && !this.flicker && !this.backroomsBeaten && inBackrooms(p.pos.x, p.pos.z)) this.spawnFlickerman(true);
  }

  // ---------------- Modes: the Rat Arena, the Deep Forest, the Battle Forest ----------------

  /** Title-screen ⚔️ Arena: pick 🏟️ single player (the Rat Arena) or 🌲 multiplayer (a Battle Forest vote). */
  private openArenaPick(): void {
    this.enterMenu();
    const el = document.getElementById('arena-pick')!;
    const peers = this.net.peerCount;
    const best = Number(localStorage.getItem('hamster-sim/arena-best') ?? 0);
    el.innerHTML = `<div class="menu-card ap-card">
      <h2>⚔️ Arena</h2>
      <p class="ap-sub">How do you want to fight?</p>
      <div class="ap-row">
        <button class="ap-opt" data-k="solo"><b>🏟️ Single player</b><span>The Rat Arena: survive waves of rats, bosses on waves 5, 10 and 15. Seeds every wave.${best ? ` Your best: wave ${best}.` : ''}</span></button>
        <button class="ap-opt" data-k="multi"><b>🌲 Multiplayer</b><span>${peers > 0 ? `Battle Forest PvP with the ${peers + 1} hamsters in your game. ${this.net.isHost ? 'Everyone votes on the round time.' : 'Only the host can start it.'}` : 'Battle Forest PvP. Host or join a game with friends first, then pick this again.'}</span></button>
      </div>
      <button class="ghost ap-back">Back</button>
    </div>`;
    el.classList.add('show');
    const close = () => el.classList.remove('show');
    el.querySelector<HTMLElement>('.ap-back')!.onclick = () => { close(); audio.play('click'); this.closeMenu(); };
    el.querySelectorAll<HTMLElement>('.ap-opt').forEach((b) => b.onclick = () => {
      close();
      audio.play('click');
      if (b.dataset.k === 'solo') { this.resume(); if (!this.arena) this.enterArena(); return; }
      if (peers === 0) { this.openMultiplayer(); this.hud.toast('🌐 Host or join a game, then press ⚔️ Arena → Multiplayer again.'); return; }
      this.resume();
      if (!this.net.isHost) { this.hud.toast('⚔️ Only the host can start a Battle Forest. Ask them!'); return; }
      if (!this.pvp && !this.pvpVote) this.startPvpVote();
    });
  }

  /** Get out of whatever you're in before being whisked off to a mode. */
  private leaveEverything(): void {
    const p = this.player;
    if (this.yardTool) this.endYardTool();
    if (this.inTree) this.leaveTreelands();
    if (this.inWoods) this.leaveWoods(true);
    if (this.riding) this.endRide(null);
    if (p.mode === 'ball') this.exitBall();
    if (p.mode === 'plane') this.leavePlaneState();
    if (p.mode === 'wheel') this.exitWheel();
    if (p.mode === 'sleep' && this.koTimer <= 0) { p.mode = 'normal'; this.hud.setSleeping(false); }
    if (this.under) { this.under = null; this.world.sky.underground = false; }
    if (this.inCave) this.leaveCaveState();
    if (this.scoped) this.setScoped(false);
    if (this.dance) this.stopDance();
    p.glider = false;
    p.grapple = null;
    this.hook = null;
  }

  private teleportTo(at: THREE.Vector3, yaw: number): void {
    const p = this.player;
    p.teleport(at, yaw);
    p.body.vel.set(0, 0, 0);
    this.rig.yaw = yaw;
    this.rig.snap();
  }

  // ---- 🏟️ Rat Arena ----

  private enterArena(): void {
    this.leaveEverything();
    if (!this.arenaWorld) this.arenaWorld = new Arena(this.scene, this.world);
    const A = this.arenaWorld;
    this.teleportTo(A.center.clone().add(new THREE.Vector3(0, 0.05, 6)), Math.PI);
    this.hp = BALL.hamsterHealth;
    this.spawnGrace = 2;
    this.arena = { wave: 0, state: 'intro', t: 5, dens: [], earned: 0, hype: 0.6, boss: null, total: 0 };
    audio.play('horn', { pitch: 1.1 });
    audio.stinger('danger');
    this.hud.banner('#d23c3c', '🏟️ THE RAT ARENA', 'Survive wave after wave of rats. Seeds after every wave, more each time. The King Rat rides out on wave 5, the Dark Rat rises on wave 10, the Flickerman comes on wave 15… Walk out the green EXIT gate (or press T) to leave. Knock a rat out of the arena and it is gone!');
  }

  private tickArena(dt: number): void {
    const a = this.arena!, A = this.arenaWorld!, p = this.player;
    a.hype = Math.max(0, a.hype - dt * 0.4);
    A.update(dt, a.hype);
    // Walk out the open south gate (or get flung over a wall) and you've left the arena
    if (this.koTimer <= 0 && A.outside(p.pos, 1.5)) { this.endArena('quit'); return; }
    // Any rat that flies out of the arena is done for
    for (const d of a.dens) for (const r of d.raiders) {
      if (r.alive && A.outside(r.pos)) {
        r.hit(9999, new THREE.Vector3(0, 1, 0), { splash: false, remote: false, weapon: 'pebble', impulse: 0 });
        this.combat.vfx.burst(r.pos.clone().add(new THREE.Vector3(0, 0.3, 0)), new THREE.Color(1, 0.9, 0.5), 0.6);
      }
    }
    a.t -= dt;
    if (a.state !== 'fight') {
      const total = a.state === 'intro' ? 5 : 8;
      this.hud.setBoss({ name: a.state === 'intro' ? `🏟️ Get ready… wave 1 in ${Math.ceil(Math.max(0, a.t))}` : `🏟️ Wave ${a.wave + 1} in ${Math.ceil(Math.max(0, a.t))} · 🌻 ${a.earned} earned`, frac: Math.max(0, a.t) / total });
      if (a.t <= 0) this.startWave();
      return;
    }
    const left = a.dens.reduce((n, d) => n + d.raiders.filter((r) => r.alive).length, 0);
    const boss = a.boss;
    if (boss) {
      boss.b.update(dt, this.world);
      if (boss.kind === 'watcher') { const dr = (boss.b as Flickerman).dread; audio.setDread(dr); this.hud.setDread(dr); }
      if (boss.b.alive) {
        const names = { king: '👑 The King Rat', dark: '🌑 The Dark Rat', watcher: '👁️ The Flickerman' };
        this.hud.setBoss({ name: `${names[boss.kind]} · wave ${a.wave}${left ? ` · ${left} rats` : ''}`, frac: boss.b.hp / boss.b.maxHp });
      } else if (!boss.down) {
        boss.down = true;
        a.hype = 1;
        audio.stinger('fanfare');
        this.shake = Math.max(this.shake, 0.4);
        if (boss.kind === 'watcher') { audio.setDread(0); this.hud.setDread(0); }
        this.hud.toast(`💥 ${boss.kind === 'king' ? 'The King Rat' : boss.kind === 'dark' ? 'The Dark Rat' : 'The Flickerman'} is down!`);
      }
      if (boss.b.gone) { this.dropBoss(boss.b); a.boss = null; }
    } else this.hud.setBoss({ name: `⚔️ Wave ${a.wave} · ${left} rat${left === 1 ? '' : 's'} left`, frac: a.total ? left / a.total : 0 });
    if (left === 0 && (!a.boss || a.boss.down)) this.waveCleared();
  }

  private startWave(): void {
    const a = this.arena!, A = this.arenaWorld!;
    a.wave++;
    a.state = 'fight';
    for (const d of a.dens) this.raiders.removeDen(d);
    a.dens = [];
    const n = a.wave, bossWave = n % 5 === 0;
    const scouts = 3 + n * 2, slingers = n >= 2 ? Math.floor(n * 0.8) : 0, brutes = n >= 3 ? Math.floor((n - 1) / 2) : 0;
    const scale = bossWave ? 0.5 : 1;
    const roster: RaiderKind[] = [
      ...Array(Math.ceil(scouts * scale)).fill('scout'), ...Array(Math.floor(slingers * scale)).fill('slinger'), ...Array(Math.floor(brutes * scale)).fill('brute'),
    ];
    a.total = roster.length;
    const gates = A.spawnGates;
    gates.forEach((g, i) => {
      const part = roster.filter((_, j) => j % gates.length === i);
      if (part.length) a.dens.push(this.raiders.spawnArmy(`arena-${Date.now()}-${i}`, g, part));
    });
    audio.play('horn', { pitch: 1 + n * 0.01 });
    this.shake = Math.max(this.shake, 0.2);
    if (bossWave) {
      const cycle = n / 5 - 1, kinds = ['king', 'dark', 'watcher'] as const;
      this.spawnArenaBoss(kinds[cycle % 3], 1 + Math.floor(cycle / 3) * 0.6);
    } else this.hud.banner('#d23c3c', `⚔️ WAVE ${n}`, `${roster.length} rats pour in through the gates!${n === 4 ? ' Something big is coming next wave…' : ''}`);
  }

  private spawnArenaBoss(kind: 'king' | 'dark' | 'watcher', mul: number): void {
    const a = this.arena!, A = this.arenaWorld!;
    const den = a.dens[0] ?? this.raiders.spawnArmy(`arena-boss-${Date.now()}`, A.center, []);
    if (!a.dens.includes(den)) a.dens.push(den);
    const at = A.center.clone().add(new THREE.Vector3(0, 0, -14));
    if (kind === 'king') {
      a.boss = { kind, b: this.makeKing(at, den, 1.2 * mul), down: false };
      audio.play('bark', { at });
      this.hud.banner('#ffcc33', '👑 THE KING RAT RIDES IN!', 'Riding Rufus the hound, with a cannon. Dodge his charges sideways, use the pillars!');
    } else if (kind === 'dark') {
      at.y += 0.9;
      let d: DarkRat | null = null;
      d = this.makeDark(at, den, mul, () => d?.collider);
      a.boss = { kind, b: d, down: false };
      audio.play('rift', { at, pitch: 0.7 });
      this.hud.banner('#b46aff', '🌑 THE DARK RAT RISES!', 'Shoot his 3 orbiting crystals to break his shield, then hit his glowing heart. Dodge the beam after the line flashes; jump his shockwave rings.');
    } else {
      const f = new Flickerman(this.scene, at, this.combat.vfx, this.flickerHooks(() => A.inside(this.player.pos)), A.map, A.origin);
      this.world.dynamicColliders.push(f.collider);
      this.world.extraBlockers.push(f.root);
      a.boss = { kind, b: f, down: false };
      audio.play('growl', { at, pitch: 1.6, vol: 1.2 });
      this.hud.banner('#d8c25a', '👁️ THE FLICKERMAN', 'It walks through portals in the walls and appears behind you. Keep your eyes on it, and back away when its arms go up!');
    }
  }

  private waveCleared(): void {
    const a = this.arena!;
    const bossWave = a.wave % 5 === 0;
    const seeds = 10 + a.wave * 5 + (bossWave ? 50 * (a.wave / 5 + 1) : 0);
    this.player.hoard += seeds;
    a.earned += seeds;
    this.world.home.setStash(this.player.hoard);
    this.hp = Math.min(BALL.hamsterHealth, this.hp + BALL.hamsterHealth * 0.4);
    for (const d of a.dens) this.raiders.removeDen(d);
    a.dens = [];
    a.state = 'break';
    a.t = 8;
    a.hype = 1;
    audio.play('loot', { pitch: 1.4 });
    audio.play('chime');
    this.hud.banner('#5aa83a', `✅ WAVE ${a.wave} CLEARED!`, `+🌻${seeds} seeds (that's 🌻${a.earned} this run). You got some health back. Next wave in 8 seconds…`);
    const best = Number(localStorage.getItem('hamster-sim/arena-best') ?? 0);
    if (a.wave > best) localStorage.setItem('hamster-sim/arena-best', String(a.wave));
    this.saveProgress();
  }

  private endArena(why: 'ko' | 'quit'): void {
    const a = this.arena;
    if (!a) return;
    for (const d of a.dens) this.raiders.removeDen(d);
    if (a.boss) { this.dropBoss(a.boss.b); if (a.boss.kind === 'watcher') { audio.setDread(0); this.hud.setDread(0); } }
    this.arena = null;
    this.hud.setBoss(null);
    const survived = Math.max(0, a.wave - (a.state === 'fight' ? 1 : 0));
    const best = Number(localStorage.getItem('hamster-sim/arena-best') ?? 0);
    if (why === 'ko') this.respawnAtBase();
    else { this.teleportTo(this.world.spawnPoint.clone(), this.world.home.spawnYaw); this.world.chunks.primeAround(this.player.pos, 1); }
    this.hud.banner('#d23c3c', why === 'ko' ? '🏟️ KNOCKED OUT IN THE ARENA' : '🏟️ YOU LEFT THE ARENA', `You cleared ${survived} wave${survived === 1 ? '' : 's'} and earned 🌻${a.earned} seeds. Best: wave ${best}. Press ⚔️ Arena on the menu for another go!`);
    this.saveProgress();
  }

  // ---- 🚪 Explore the Backrooms (15 levels, single player or multiplayer) ----

  private deep: {
    lv: number; startLv: number; seed: number; loop: number; multi: boolean; level: DepthsLevel; mon: Entity | null;
    spawnT: number; t: number; light: number; blackout: number; nextBlackout: number; hinted: boolean;
    sendT: number; seeT: number; othersSeen: number; othersLit: number; target: string | null; won: boolean; heartT: number;
  } | null = null;
  /** Things monsters throw/spit: acid globs, balloon bombs, porcelain shards. */
  private readonly acid: { mesh: THREE.Mesh; vel: THREE.Vector3; t: number; kind: 'acid' | ThrowKind }[] = [];
  /** Danger zones on the floor (a warning ring, then it hurts). */
  private readonly hazards: { kind: HazardKind; at: THREE.Vector3; r: number; delay: number; dmg: number; dur: number; ground: boolean; t: number; mesh: THREE.Group; fill: THREE.Mesh; done: boolean }[] = [];
  /** Seconds left with your flashlight dead (the Runner snuffed it). */
  private flashDeadT = 0;
  private readonly deepPortal = new THREE.Vector3();
  private deepPortalYaw = 0;
  private deepPortalFx: { swirl: THREE.Mesh; panel: THREE.MeshBasicMaterial; light: THREE.PointLight } | null = null;
  private static readonly DEEP_KEY = 'hamster-sim/backrooms-run';

  private deepStats(): { best: number; escapes: number } {
    try {
      const s = JSON.parse(localStorage.getItem(Game.DEEP_KEY) ?? '{}') as { best?: unknown; escapes?: unknown };
      return { best: Math.max(0, Math.min(LEVELS.length, Number(s.best) || 0)), escapes: Math.max(0, Math.min(999, Number(s.escapes) || 0)) };
    } catch { return { best: 0, escapes: 0 }; }
  }

  private saveDeepStats(s: { best: number; escapes: number }): void {
    localStorage.setItem(Game.DEEP_KEY, JSON.stringify(s));
  }

  /** 🚪 Pick single player or multiplayer for Explore the Backrooms. */
  private openDeepPick(): void {
    this.enterMenu();
    const el = document.getElementById('arena-pick')!;
    const peers = this.net.peerCount;
    const st = this.deepStats();
    el.innerHTML = `<div class="menu-card ap-card deep-card">
      <h2>🚪 Explore the Backrooms</h2>
      <p class="ap-sub">${LEVELS.length} levels. Each has a monster. Run away from it… or beat it to open an EXIT door. Or find the ONE secret wall you can walk straight through. F = flashlight.</p>
      <div class="ap-row">
        <button class="ap-opt" data-k="solo"><b>🔦 Single player</b><span>Just you. ${st.escapes ? `You've escaped ${st.escapes} time${st.escapes === 1 ? '' : 's'} (it gets harder every time).` : st.best ? `Your best: level ${st.best}.` : `Can you make it to level ${LEVELS.length}?`}</span></button>
        <button class="ap-opt" data-k="multi"><b>👥 Multiplayer</b><span>${peers > 0 ? `Explore together with the ${peers + 1} hamsters in your game. ${this.net.isHost ? 'Everyone comes with you.' : 'Only the host can start it.'}` : 'Host or join a game with friends first, then pick this again.'}</span></button>
      </div>
      <p class="ap-sub deep-levels">${LEVELS.map((l, i) => `${i + 1} ${l.title.split(' · ')[1].replace(/^The /, '')}${l.find ? ' 🔍' : ''}`).join(' · ')}<br>🔍 = find the way out: a hidden EXIT door, or the wall with the little paw-print mark</p>
      <button class="ghost ap-back">Back</button>
    </div>`;
    el.classList.add('show');
    const close = () => el.classList.remove('show');
    el.querySelector<HTMLElement>('.ap-back')!.onclick = () => { close(); audio.play('click'); this.closeMenu(); };
    el.querySelectorAll<HTMLElement>('.ap-opt').forEach((b) => b.onclick = () => {
      close();
      audio.play('click');
      if (b.dataset.k === 'solo') { this.openDeepLevels(false); return; }
      if (peers === 0) { this.resume(); this.openMultiplayer(); this.hud.toast('🌐 Host or join a game, then step into the Backrooms portal again and pick Multiplayer.'); return; }
      if (!this.net.isHost) { this.resume(); this.hud.toast('🚪 Only the host can start a Backrooms run for everyone. Ask them!'); return; }
      this.openDeepLevels(true);
    });
  }

  /** Pick which level to start on: level 1, or any level you've already reached. */
  private openDeepLevels(multi: boolean): void {
    const el = document.getElementById('arena-pick')!;
    const best = Math.max(1, this.deepStats().best);
    el.innerHTML = `<div class="menu-card ap-card deep-card">
      <h2>🚪 Where do you want to start?</h2>
      <p class="ap-sub">Start from level 1 for the full run (escaping gives +500 seeds and loot boxes), or jump back into any level you've already been to. ${multi ? 'Everyone in your game comes with you.' : ''}</p>
      <div class="deep-grid">${LEVELS.map((l, i) => {
        const open = i < best;
        return `<button class="deep-lv${open ? '' : ' locked'}" data-lv="${i}" ${open ? '' : 'disabled'} style="--c:${l.color}"><b>${open ? i + 1 : '🔒'}</b><span>${open ? l.title.split(' · ')[1] + (l.find ? ' 🔍' : '') : 'Not reached yet'}</span></button>`;
      }).join('')}</div>
      <button class="ghost ap-back">Back</button>
    </div>`;
    el.classList.add('show');
    const close = () => el.classList.remove('show');
    el.querySelector<HTMLElement>('.ap-back')!.onclick = () => { audio.play('click'); this.openDeepPick(); };
    el.querySelectorAll<HTMLButtonElement>('.deep-lv:not(.locked)').forEach((b) => b.onclick = () => {
      close();
      audio.play('click');
      this.resume();
      const lv = Math.max(0, Math.min(best - 1, Number(b.dataset.lv) || 0));
      const seed = Math.floor(Math.random() * 1e6), loop = this.deepStats().escapes;
      if (multi) this.net.send({ type: 'deep', ev: 'start', seed, loop, lv });
      if (this.deep) this.leaveDeep(false);
      this.enterDeep(lv, seed, loop, multi);
    });
  }

  private enterDeep(lv: number, seed: number, loop: number, multi: boolean): void {
    this.leaveEverything();
    if (this.arena) this.endArena('quit');
    if (this.pvp) this.endPvp(true);
    if (this.flicker) this.removeFlicker();
    const level = new DepthsLevel(this.scene, this.world, lv, seed + lv * 7);
    this.deep = { lv, startLv: lv, seed, loop, multi, level, mon: null, spawnT: lv === 0 ? 10 : 8, t: 0, light: 1, blackout: 0, nextBlackout: 12, hinted: false, sendT: 0, seeT: 0, othersSeen: 0, othersLit: 0, target: null, won: false, heartT: 0 };
    this.arriveDeep();
  }

  /** Into the current level: at the start, full health, and the level's title card. */
  private arriveDeep(): void {
    const D = this.deep!, L = D.level, def = L.def;
    this.deepTeleport(L.spawn.clone(), L.spawnYaw);
    this.hp = BALL.hamsterHealth;
    this.spawnGrace = 3;
    this.sinceHurt = 0;
    this.lockOn = null;
    audio.play('teleport-in', { at: this.player.pos });
    audio.stinger('danger');
    this.hud.banner(def.color, `🚪 ${def.title.toUpperCase()}`, `${def.intro} ${def.find ? `🔍 FIND THE WAY OUT: there's a hidden green EXIT door deep in here, and the secret wall has a little paw-print mark on it. Beating ${def.monsterName} WON'T open a door on this level.` : `Find the ONE secret wall you can walk through, or beat ${def.monsterName} to open an exit.`} T to give up and go home.${['halls', 'corn', 'static'].includes(def.theme) ? ' Press F for your flashlight!' : ''}`);
    const st = this.deepStats();
    if (D.lv + 1 > st.best) { st.best = D.lv + 1; this.saveDeepStats(st); }
  }

  /** Move on to the next level (or out, after the last one). */
  private deepNext(why: 'secret' | 'beat' | 'exit', remote = false): void {
    const D = this.deep;
    if (!D) return;
    const next = D.lv + 1;
    if (!remote && D.multi) this.net.send({ type: 'deep', ev: 'level', lv: next, why });
    // A few seeds for every level you get through
    const seeds = 30 + D.lv * 12;
    this.player.hoard += seeds;
    this.world.home.setStash(this.player.hoard);
    audio.play('teleport-out', { at: this.player.pos });
    if (next >= LEVELS.length) { this.deepEscaped(); return; }
    this.clearDeepLevel();
    D.lv = next;
    D.level = new DepthsLevel(this.scene, this.world, next, D.seed + next * 7);
    D.mon = null; D.spawnT = 8; D.t = 0; D.light = 1; D.blackout = 0; D.nextBlackout = 12; D.hinted = false; D.won = false; D.target = null;
    this.arriveDeep();
    this.hud.toast(why === 'secret' ? `🕳️ ${remote ? 'Someone found' : 'You found'} the SECRET WALL! +🌻${seeds}` : why === 'exit' ? `🚪 ${remote ? 'Someone found' : 'You found'} the hidden EXIT! +🌻${seeds}` : `🚪 Through the exit! +🌻${seeds}`);
    this.saveProgress();
  }

  /** Through all of them: you escaped! Big rewards, and it can be done again (a bit harder each time). */
  private deepEscaped(): void {
    const st = this.deepStats();
    const full = (this.deep?.startLv ?? 0) === 0;
    if (!full) {
      // Started partway through: you got out, but the big prize is for the whole run
      st.best = LEVELS.length;
      this.saveDeepStats(st);
      this.leaveDeep(false);
      this.player.hoard += 150;
      this.world.home.setStash(this.player.hoard);
      audio.stinger('fanfare');
      this.hud.banner('#ffcc33', '🚪 YOU GOT OUT!', '+150 seeds. Start from level 1 and make it all the way through for the full escape: +500 seeds and loot boxes.');
      this.saveProgress();
      return;
    }
    st.escapes++;
    st.best = LEVELS.length;
    this.saveDeepStats(st);
    this.leaveDeep(false);
    const home = this.player.pos.clone();
    this.player.hoard += 500;
    this.world.home.setStash(this.player.hoard);
    setTimeout(() => {
      for (const [dx, dz, r] of [[1.6, 0, 'legendary'], [-1.6, 0, 'legendary'], [0, 1.6, 'epic']] as const) this.loot.dropChest(home.clone().add(new THREE.Vector3(dx, 0, dz)), r);
    }, 800);
    audio.stinger('fanfare');
    this.hud.banner('#ffcc33', '🏆 YOU ESCAPED THE BACKROOMS!', `All ${LEVELS.length} levels! +500 seeds and loot boxes. That's ${st.escapes} escape${st.escapes === 1 ? '' : 's'}. The portal is still here… and next time the monsters are tougher.`);
    this.saveProgress();
  }

  private clearDeepLevel(): void {
    const D = this.deep;
    if (!D) return;
    if (D.mon) this.removeDeepMon();
    for (const a of this.acid) a.mesh.removeFromParent();
    this.acid.length = 0;
    for (const h of this.hazards) h.mesh.removeFromParent();
    this.hazards.length = 0;
    this.flashDeadT = 0;
    D.level.dispose();
  }

  private removeDeepMon(): void {
    const D = this.deep, m = D?.mon;
    if (!D || !m) return;
    m.dispose();
    const dc = this.world.dynamicColliders, i = dc.indexOf(m.collider);
    if (i >= 0) dc.splice(i, 1);
    const eb = this.world.extraBlockers, j = eb.indexOf(m.root);
    if (j >= 0) eb.splice(j, 1);
    D.mon = null;
    this.hud.setBoss(null);
  }

  /** Back home (by the portal). `announce`: the host ending the run tells everyone. */
  private leaveDeep(announce: boolean, msg?: string): void {
    const D = this.deep;
    if (!D) return;
    if (announce && D.multi && this.net.isHost) this.net.send({ type: 'deep', ev: 'end' });
    this.clearDeepLevel();
    this.deep = null;
    this.clearIllusions();
    this.hud.setBoss(null);
    audio.setDread(0);
    this.hud.setDread(0);
    this.world.sky.cave = null;
    this.world.sky.underground = false;
    this.dungeonSky = false;
    const th = this.deepPortalYaw;
    const at = this.deepPortal.clone().add(new THREE.Vector3(Math.sin(th) * 1.6, 0.05, Math.cos(th) * 1.6));
    at.y = this.world.groundAt(at.x, at.z) + 0.05;
    this.world.chunks.primeAround(at, 1);
    this.deepTeleport(at, th);
    if (msg) this.hud.toast(msg);
  }

  /** Knocked out in there: you wake up at the start of the level. */
  /**
   * Move you somewhere in (or out of) the Backrooms, taking your car / ball / plane with you.
   * (Only moving the hamster left the car behind, and since you follow your car, the next frame
   * put you straight back outside the level: "the fog swallows you", over and over.)
   */
  private deepTeleport(at: THREE.Vector3, yaw: number): void {
    const p = this.player;
    if (this.riding) this.endRide(null);
    if (p.mode === 'plane') this.leavePlaneState();
    if (p.mode === 'ball') {
      this.ball.body.pos.copy(at);
      this.ball.body.vel.set(0, 0, 0);
    }
    this.teleportTo(at, yaw);
  }

  private respawnDeep(): void {
    const D = this.deep!;
    this.deepTeleport(D.level.spawn.clone(), D.level.spawnYaw);
    this.hp = BALL.hamsterHealth;
    this.spawnGrace = 4;
    this.sinceHurt = 0;
    this.lockOn = null;
    audio.play('revive', { at: this.player.pos });
    this.hud.toast('😰 You wake up back at the start of the level, shaking. It\'s still out there…');
  }

  private spawnDeepMonster(puppetAt?: THREE.Vector3): void {
    const D = this.deep!, L = D.level, map = L.map, o = L.origin;
    let at = puppetAt;
    if (!at) {
      const me = map.cellOf(L.spawn.x, L.spawn.z, o.x, o.z) ?? [0, 0];
      const dist = map.distancesFrom(me[0], me[1]);
      let max = 0;
      for (let i = 0; i < dist.length; i++) max = Math.max(max, dist[i]);
      const far: number[] = [];
      for (let i = 0; i < dist.length; i++) if (dist[i] >= Math.min(7, max * 0.5) && dist[i] <= Math.max(9, max * 0.7)) far.push(i);
      const pick = far.length ? far[Math.floor(Math.random() * far.length)] : dist.indexOf(max);
      at = map.center(Math.floor(pick / map.n), pick % map.n, o.x, o.z, o.y);
    }
    const players = D.multi ? 1 + this.remotes.infos().filter((r) => L.inside(r.feet)).length : 1;
    const hpMul = (1 + D.loop * 0.2) * (1 + (players - 1) * 0.5);
    const puppet = D.multi && !this.net.isHost;
    const m = new Entity(this.scene, L.def.monster, at, this.combat.vfx, this.deepHooks(), L, puppet, hpMul);
    if (puppet) m.onPuppetHit = (dmg) => this.net.toHost({ type: 'deep', ev: 'hit', dmg: Math.round(dmg) });
    D.mon = m;
    this.world.dynamicColliders.push(m.collider);
    this.world.extraBlockers.push(m.root);
    audio.play('growl', { at, pitch: 0.8, vol: 1.3 });
    this.hud.banner(L.def.color, `${L.def.monsterName.toUpperCase()} IS HERE`, L.def.tip);
  }

  /** Who the monster is after: the closest hamster in the level (host / solo). */
  private deepTarget(): { id: string | null; feet: THREE.Vector3; vel: THREE.Vector3; active: boolean; grounded: boolean } | null {
    const D = this.deep!, L = D.level, m = D.mon, p = this.player;
    const opts: { id: string | null; feet: THREE.Vector3; vel: THREE.Vector3; active: boolean; grounded: boolean }[] = [];
    const inBall = p.mode === 'ball';
    if (L.inside(p.pos)) opts.push({ id: null, feet: inBall ? this.ball.body.pos : p.pos, vel: inBall ? this.ball.body.vel : p.body.vel, active: (p.mode === 'normal' || inBall) && this.koTimer <= 0 && this.spawnGrace <= 0, grounded: inBall ? this.ball.body.grounded : p.body.grounded });
    if (D.multi) for (const r of this.remotes.infos()) if (L.inside(r.feet)) opts.push({ id: r.id, feet: r.feet, vel: r.vel, active: true, grounded: r.feet.y < L.origin.y + 0.4 });
    if (!opts.length || !m) return null;
    const live = opts.filter((x) => x.active);
    const pool = live.length ? live : opts;
    let best = pool[0], bd = Infinity;
    for (const x of pool) { const d = x.feet.distanceToSquared(m.pos) * (x.id === D.target ? 0.7 : 1); if (d < bd) { bd = d; best = x; } }
    D.target = best.id;
    return best;
  }

  private hurtLocal(dmg: number, dir: THREE.Vector3, knock: number): void {
    const pl = this.player;
    if (this.spawnGrace > 0) return;
    this.takeDamage(dmg, 'raider', new THREE.Vector3());
    const body = pl.mode === 'ball' ? this.ball.body : pl.body;
    body.vel.addScaledVector(dir, knock);
    body.vel.y = Math.max(body.vel.y, knock * 0.45);
    body.grounded = false;
    if (pl.mode === 'normal') pl.knock = Math.max(pl.knock, 0.35);
  }

  private deepHooks(): EntityHooks {
    return {
      target: () => this.deepTarget(),
      camera: () => ({ pos: this.camera.position, dir: this.camera.getWorldDirection(new THREE.Vector3()) }),
      others: () => { const now = performance.now(), D = this.deep; return { seen: !!D && now < D.othersSeen, lit: !!D && now < D.othersLit }; },
      flashlight: () => this.flashOn && this.flashDeadT <= 0 && this.player.mode === 'normal',
      dark: () => (this.deep?.blackout ?? 0) > 0,
      damage: (dmg, dir, knock) => {
        const D = this.deep;
        if (!D) return;
        if (D.target) this.net.send({ type: 'deep', ev: 'hurt', dmg, dir: [dir.x, dir.y, dir.z], knock }, D.target);
        else this.hurtLocal(dmg, dir, knock);
      },
      shake: (amt) => (this.shake = Math.max(this.shake, amt)),
      scare: () => {
        if (!this.deep) return;
        this.deep.blackout = Math.max(this.deep.blackout, 0.4);
        audio.play('shriek', { vol: 1.3 });
        audio.duck(0.7, 0.4);
        this.shake = Math.max(this.shake, 0.6);
        this.hud.scare();
        if (this.deep.level.def.monster === 'eyes') this.flashFace();
      },
      toast: (t) => this.hud.toast(t),
      spit: (from, vel) => {
        this.spawnAcid(from, vel);
        if (this.deep?.multi) this.net.send({ type: 'deep', ev: 'acid', o: [from.x, from.y, from.z], v: [vel.x, vel.y, vel.z] }, undefined, false);
      },
      stomp: () => {},
      throwThing: (kind, from, vel) => {
        this.spawnAcid(from, vel, kind);
        if (this.deep?.multi) this.net.send({ type: 'deep', ev: 'acid', k: kind, o: [from.x, from.y, from.z], v: [vel.x, vel.y, vel.z] }, undefined, false);
      },
      hazard: (kind, at, r, delay, dmg, o) => {
        this.addHazard(kind, at, r, delay, dmg, o?.dur ?? 0, !!o?.ground);
        if (this.deep?.multi) this.net.send({ type: 'deep', ev: 'haz', k: kind, o: [at.x, at.y, at.z], r, delay, dmg, dur: o?.dur ?? 0, ground: !!o?.ground });
      },
      blackout: (sec) => {
        if (this.deep) this.deep.blackout = Math.max(this.deep.blackout, sec);
        if (this.deep?.multi) this.net.send({ type: 'deep', ev: 'fx', k: 'blackout', dur: sec });
      },
      illusion: (kind, sec) => {
        const D = this.deep;
        if (!D) return;
        if (kind === 'hypno') {
          this.hypnotize(sec);
          if (D.multi) this.net.send({ type: 'deep', ev: 'fx', k: 'hypno', dur: sec });
        } else if (kind === 'warp') {
          // Only the one it's after gets moved
          if (D.target) this.net.send({ type: 'deep', ev: 'fx', k: 'warp' }, D.target);
          else this.warpPlayer();
        } else {
          this.flashFace();
          if (D.multi) this.net.send({ type: 'deep', ev: 'fx', k: 'face' });
        }
      },
      snuff: (sec) => {
        this.snuffFlash(sec);
        if (this.deep?.multi) this.net.send({ type: 'deep', ev: 'fx', k: 'snuff', dur: sec });
      },
    };
  }

  /** A glob of acid (Specimen Six). Everyone checks whether it hit them. */
  private spawnAcid(from: THREE.Vector3, vel: THREE.Vector3, kind: 'acid' | ThrowKind = 'acid'): void {
    let mesh: THREE.Mesh;
    if (kind === 'crow') {
      // A crow: a black body with flapping wings and a red eye
      const black = new THREE.MeshStandardMaterial({ color: 0x07070a, roughness: 0.4 });
      mesh = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), black);
      mesh.scale.set(0.8, 0.8, 1.6);
      for (const s of [-1, 1]) {
        const w = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.18), new THREE.MeshStandardMaterial({ color: 0x07070a, roughness: 0.5, side: THREE.DoubleSide }));
        w.geometry.translate(s * 0.25, 0, 0);
        w.rotation.x = -Math.PI / 2;
        w.name = s < 0 ? 'wl' : 'wr';
        mesh.add(w);
      }
      const eyeM = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.2, 0.1) }));
      eyeM.position.set(0.05, 0.05, 0.11);
      mesh.add(eyeM);
    } else if (kind === 'eyeball') {
      // A bloodshot eyeball that hunts you
      const c = document.createElement('canvas');
      c.width = 64; c.height = 32;
      const g = c.getContext('2d')!;
      g.fillStyle = '#f0e8e0'; g.fillRect(0, 0, 64, 32);
      g.strokeStyle = 'rgba(180, 20, 20, 0.8)'; g.lineWidth = 1;
      for (let i = 0; i < 12; i++) { g.beginPath(); g.moveTo(Math.random() < 0.5 ? 0 : 32, Math.random() * 32); g.lineTo(48 + (Math.random() - 0.5) * 16, 16 + (Math.random() - 0.5) * 12); g.stroke(); }
      g.fillStyle = '#d03020'; g.beginPath(); g.arc(48, 16, 7, 0, 7); g.fill();
      g.fillStyle = '#000'; g.beginPath(); g.arc(48, 16, 3.5, 0, 7); g.fill();
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      mesh = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(1.3, 1.2, 1.2) }));
    } else if (kind === 'syringe') {
      mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.2, 1.2) }));
      mesh.geometry.rotateX(Math.PI / 2);
      const needle = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.006, 0.2, 5), new THREE.MeshStandardMaterial({ color: 0xc8c8c8, metalness: 0.9, roughness: 0.2 }));
      needle.geometry.rotateX(Math.PI / 2);
      needle.position.z = 0.24;
      mesh.add(needle);
    } else if (kind === 'block') {
      const cols = [0xd84a4a, 0x4a8ad8, 0xe0b83a, 0x5ab85a];
      mesh = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 0.45), new THREE.MeshStandardMaterial({ color: cols[Math.floor(Math.random() * cols.length)], roughness: 0.6 }));
    } else if (kind === 'balloon') {
      const cols = [0xff4a6a, 0x4ab8ff, 0xffd23a, 0x7aff5a, 0xb86aff];
      mesh = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10), new THREE.MeshStandardMaterial({ color: cols[Math.floor(Math.random() * cols.length)], roughness: 0.25, emissive: 0x220000 }));
      mesh.scale.set(1, 1.2, 1);
    } else if (kind === 'shard') {
      mesh = new THREE.Mesh(new THREE.TetrahedronGeometry(0.12), new THREE.MeshStandardMaterial({ color: 0xe8d8c0, roughness: 0.3 }));
    } else mesh = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 3, 0.8) }));
    mesh.position.copy(from);
    this.scene.add(mesh);
    this.acid.push({ mesh, vel: vel.clone(), t: 0, kind });
  }

  /** Seconds left of the Eyes' hypnosis. */
  private hypnoT = 0;
  /** How much the Eyes are bending the view's FOV right now. */
  private illusionFov = 0;
  private illusionEl: HTMLDivElement | null = null;

  private hypnotize(sec: number): void {
    this.hypnoT = Math.max(this.hypnoT, sec);
    this.player.dizzy = Math.max(this.player.dizzy, sec);
    this.shake = Math.max(this.shake, 0.3);
  }

  /**
   * The Eyes (the last level) mess with your head: your vision blurs, colours shift, the view
   * stretches in and out, the houses morph, a spiral turns in front of your eyes, and fake copies
   * of the eyes hang round you. All worse the closer it is, and MUCH worse when it hypnotizes you.
   */
  private tickIllusions(dt: number): void {
    const D = this.deep;
    if (!D || D.level.def.monster !== 'eyes') { if (this.illusionFov || this.hypnoT) this.clearIllusions(); return; }
    this.hypnoT = Math.max(0, this.hypnoT - dt);
    const m = D.mon, t = this.elapsed;
    const near = m?.alive ? m.dread : 0;
    const hyp = Math.min(1, this.hypnoT / 1.2);
    const I = Math.min(1.6, 0.12 + near * 0.9 + hyp);
    D.level.illusion = I;
    const blur = Math.max(0, near * 3.5 + hyp * 5 - 0.4);
    const canvas = this.pipeline.renderer.domElement;
    canvas.style.filter = `blur(${blur.toFixed(2)}px) hue-rotate(${(Math.sin(t * 0.6) * I * 50).toFixed(1)}deg) saturate(${(1 + I * 0.6).toFixed(2)}) contrast(${(1 + I * 0.15).toFixed(2)})`;
    this.illusionFov = Math.sin(t * 1.3) * I * 9 + Math.sin(t * 3.1) * hyp * 6;
    if (!this.illusionEl) {
      this.illusionEl = document.createElement('div');
      this.illusionEl.id = 'illusion-fx';
      document.body.appendChild(this.illusionEl);
    }
    const el = this.illusionEl;
    el.style.opacity = String(Math.min(0.55, hyp * 0.5 + Math.max(0, near - 0.5) * 0.25));
    el.style.transform = `translate(-50%, -50%) rotate(${(t * 70) % 360}deg) scale(${(1.2 + Math.sin(t * 2) * 0.15).toFixed(3)})`;
    // Its face flashes across your screen now and then when it's close
    this.faceT -= dt;
    if (this.faceT <= 0) { this.faceT = 7 + Math.random() * 9; if (near > 0.4) this.flashFace(); }
  }

  private faceT = 8;
  private faceEl: HTMLDivElement | null = null;

  /** A creepy face flashes across your screen. */
  private flashFace(): void {
    if (!this.faceEl) {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 640;
      const g = c.getContext('2d')!;
      // A long, pale, sunken face: two huge black eyes and a black mouth stretched open
      const skin = g.createRadialGradient(256, 300, 40, 256, 320, 300);
      skin.addColorStop(0, '#e8e2d6'); skin.addColorStop(0.6, '#b8b0a2'); skin.addColorStop(1, 'rgba(40, 36, 30, 0)');
      g.fillStyle = skin;
      g.beginPath(); g.ellipse(256, 320, 200, 290, 0, 0, 7); g.fill();
      for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(60, 50, 40, ${Math.random() * 0.12})`; g.fillRect(56 + Math.random() * 400, 40 + Math.random() * 560, 3, 3); }
      g.fillStyle = 'rgba(70, 60, 55, 0.5)';
      for (const s of [-1, 1]) { g.beginPath(); g.ellipse(256 + s * 85, 250, 80, 95, s * 0.2, 0, 7); g.fill(); g.beginPath(); g.ellipse(256 + s * 120, 420, 50, 70, 0, 0, 7); g.fill(); }
      g.fillStyle = '#000';
      for (const s of [-1, 1]) { g.beginPath(); g.ellipse(256 + s * 85, 245, 58, 74, s * 0.28, 0, 7); g.fill(); }
      g.fillStyle = '#fff';
      for (const s of [-1, 1]) { g.beginPath(); g.arc(256 + s * 80, 250, 4, 0, 7); g.fill(); }
      g.fillStyle = '#000';
      g.beginPath(); g.ellipse(256, 480, 62, 105, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(250, 300, 12, 90);
      const el = document.createElement('div');
      el.id = 'face-flash';
      el.style.backgroundImage = `url(${c.toDataURL()})`;
      document.body.appendChild(el);
      this.faceEl = el;
    }
    const el = this.faceEl;
    el.classList.remove('go', 'go2');
    void el.offsetWidth;
    el.classList.add(Math.random() < 0.5 ? 'go' : 'go2');
    audio.play('shriek', { vol: 1.2, pitch: 0.7 + Math.random() * 0.3 });
    this.shake = Math.max(this.shake, 0.4);
  }

  /** The Eyes move YOU: somewhere else in the street, facing a random way. */
  private warpPlayer(): void {
    const D = this.deep;
    if (!D || this.koTimer > 0) return;
    const L = D.level, map = L.map, o = L.origin, p = this.player;
    for (let tries = 0; tries < 30; tries++) {
      const i = Math.floor(Math.random() * map.n), j = Math.floor(Math.random() * map.n);
      if (L.reach[i * map.n + j] < 0) continue;
      const at = map.center(i, j, o.x, o.z, o.y).add(new THREE.Vector3((Math.random() - 0.5) * L.def.cell * 0.5, 0.05, (Math.random() - 0.5) * L.def.cell * 0.5));
      const d = Math.hypot(at.x - p.pos.x, at.z - p.pos.z);
      if (d < 15 || d > 70) continue;
      // Not inside a house
      if (this.world.collidersNear(at.x, at.z).some((c) => !c.disabled && (c.kind === 'box' ? at.x > c.minX - 0.8 && at.x < c.maxX + 0.8 && at.z > c.minZ - 0.8 && at.z < c.maxZ + 0.8 : Math.hypot(at.x - c.x, at.z - c.z) < c.r + 0.8))) continue;
      this.flashFace();
      this.deepTeleport(at, Math.random() * Math.PI * 2);
      D.blackout = Math.max(D.blackout, 0.35);
      this.spawnGrace = Math.max(this.spawnGrace, 0.6);
      this.hud.toast('👁️ It MOVED you… where are you?');
      return;
    }
  }

  private clearIllusions(): void {
    this.hypnoT = 0;
    this.illusionFov = 0;
    this.pipeline.renderer.domElement.style.filter = '';
    if (this.illusionEl) this.illusionEl.style.opacity = '0';
  }

  private snuffFlash(sec: number): void {
    this.flashDeadT = Math.max(this.flashDeadT, sec);
    if (this.deep) this.deep.blackout = Math.max(this.deep.blackout, 0.3);
  }

  private static readonly HAZ_COLOR: Record<HazardKind, number> = { flood: 0x3ab8ff, slam: 0xff7a2a, pounce: 0xff3a3a, sweep: 0xffd23a, bile: 0x5aff4a, door: 0xc04aff, grab: 0xb8e05a, tantrum: 0xff6ac1, signal: 0xe8e8ff, gaze: 0xff2a4a };

  /** A warning ring on the floor; when it fills up, anyone inside gets hurt. */
  private addHazard(kind: HazardKind, at: THREE.Vector3, r: number, delay: number, dmg: number, dur: number, ground: boolean): void {
    const g = new THREE.Group();
    const col = Game.HAZ_COLOR[kind];
    const ring = new THREE.Mesh(new THREE.RingGeometry(r * 0.92, r, 40), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    const fill = new THREE.Mesh(new THREE.CircleGeometry(r, 40), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
    for (const m of [ring, fill]) { m.rotation.x = -Math.PI / 2; g.add(m); }
    fill.scale.setScalar(0.01);
    g.position.set(at.x, this.world.groundAt(at.x, at.z) + 0.06, at.z);
    this.scene.add(g);
    this.hazards.push({ kind, at: g.position.clone(), r, delay, dmg, dur, ground, t: 0, mesh: g, fill, done: false });
  }

  private tickHazards(dt: number): void {
    const p = this.player;
    const inBall = p.mode === 'ball';
    const feet = inBall ? this.ball.body.pos : p.pos;
    const grounded = inBall ? this.ball.body.grounded : p.body.grounded;
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.t += dt;
      const inside = Math.hypot(feet.x - h.at.x, feet.z - h.at.z) < h.r && Math.abs(feet.y - h.at.y) < 2.5;
      if (h.t < h.delay) {
        // Filling up: get out!
        h.fill.scale.setScalar(Math.max(0.01, h.t / h.delay));
        (h.fill.material as THREE.MeshBasicMaterial).opacity = 0.25 + Math.sin(h.t * 20) * 0.1;
        continue;
      }
      if (!h.done) {
        h.done = true;
        const at = h.at.clone().add(new THREE.Vector3(0, 0.2, 0));
        const col = new THREE.Color(Game.HAZ_COLOR[h.kind]);
        this.combat.vfx.burst(at, col, h.r * 0.5);
        if (h.kind === 'sweep' || h.kind === 'slam' || h.kind === 'pounce' || h.kind === 'tantrum' || h.kind === 'gaze') this.combat.vfx.explosion(at, Math.min(3, h.r * 0.6), { tint: col, debrisColors: [0x3a3020, 0x6a5a40] });
        audio.play(h.kind === 'flood' ? 'splash' : h.kind === 'bile' ? 'fizz' : h.kind === 'door' ? 'wood-break' : h.kind === 'grab' ? 'bone-crack' : h.kind === 'signal' ? 'static' : 'thud', { at, vol: 1.3 });
        if (h.dur <= 0 && inside && !(h.ground && !grounded) && this.koTimer <= 0) {
          this.hurtLocal(h.dmg, feet.clone().sub(h.at).setY(0).normalize(), h.kind === 'sweep' ? 12 : 6);
          if (h.kind === 'flood') { p.body.vel.set(0, 0, 0); this.hud.toast('🌊 Hands from the water grab you!'); }
          if (h.kind === 'door') this.hud.toast('🚪 Something grabbed you out of the door!');
          if (h.kind === 'grab') { p.body.vel.set(0, 0, 0); this.hud.toast('🖐️ Hands from the ground grab you!'); }
          if (h.kind === 'gaze') this.hud.toast('👁️ Its gaze BURNS!');
          if (h.kind === 'signal') { p.dizzy = Math.max(p.dizzy, 3); this.hud.toast('📺 The signal scrambles your brain!'); }
        }
      }
      if (h.dur > 0 && h.t < h.delay + h.dur) {
        // A lasting pool (bile): it hurts while you stand in it
        (h.fill.material as THREE.MeshBasicMaterial).opacity = 0.45 + Math.sin(h.t * 6) * 0.1;
        if (inside && this.koTimer <= 0 && this.spawnGrace <= 0) { this.takeDamage(h.dmg * dt, 'raider', new THREE.Vector3()); if (Math.random() < dt * 3) audio.play('fizz', { at: feet, vol: 0.6 }); }
        continue;
      }
      const fade = Math.max(0, 1 - (h.t - h.delay - Math.max(0, h.dur)) / 0.4);
      (h.fill.material as THREE.MeshBasicMaterial).opacity = 0.5 * fade;
      ((h.mesh.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.9 * fade;
      if (fade <= 0) {
        h.mesh.removeFromParent();
        h.mesh.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
        this.hazards.splice(i, 1);
      }
    }
  }

  private tickAcid(dt: number): void {
    const p = this.player;
    for (let i = this.acid.length - 1; i >= 0; i--) {
      const a = this.acid[i];
      a.t += dt;
      if (a.kind === 'crow' || a.kind === 'eyeball') {
        // Crows (and eyeballs) chase you for a while
        const want = p.pos.clone().add(new THREE.Vector3(0, 0.4, 0)).sub(a.mesh.position);
        if (a.t > 0.5 && a.t < 3.6) a.vel.lerp(want.normalize().multiplyScalar(a.kind === 'eyeball' ? 8 : 9.5), Math.min(1, dt * 2.2));
        a.mesh.lookAt(a.mesh.position.clone().add(a.vel));
        const flap = Math.sin(a.t * 26) * 0.8;
        for (const w of a.mesh.children) if (w.name) w.rotation.y = (w.name === 'wl' ? 1 : -1) * flap;
      } else a.vel.y -= (a.kind === 'balloon' ? 3 : a.kind === 'shard' ? 4 : a.kind === 'syringe' ? 2 : 18) * dt;
      if (a.kind === 'shard' || a.kind === 'block') a.mesh.rotation.set(a.t * (a.kind === 'block' ? 5 : 14), a.t * 9, 0);
      if (a.kind === 'syringe') a.mesh.lookAt(a.mesh.position.clone().add(a.vel));
      const prev = a.mesh.position.clone();
      a.mesh.position.addScaledVector(a.vel, dt);
      const at = a.mesh.position;
      const me = p.pos.clone().add(new THREE.Vector3(0, 0.25, 0));
      let done = a.t > (a.kind === 'balloon' ? 3.5 : a.kind === 'crow' || a.kind === 'eyeball' ? 5 : 4) || at.y < this.world.groundAt(at.x, at.z);
      for (const c of this.world.collidersNear(at.x, at.z)) {
        if (c.kind !== 'box' || done) continue;
        const h = segmentHitsCollider(c, prev, at);
        if (h && h.t >= 0 && h.t <= 1) done = true;
      }
      if (at.distanceTo(me) < (a.kind === 'balloon' ? 1.1 : a.kind === 'crow' || a.kind === 'block' || a.kind === 'eyeball' ? 0.85 : 0.7)) {
        done = true;
        if (a.kind !== 'balloon') {
          const dmg = { acid: 28, shard: 30, crow: 18, syringe: 24, block: 34, eyeball: 22 }[a.kind];
          this.hurtLocal(dmg, a.vel.clone().setY(0).normalize(), a.kind === 'block' ? 8 : 4);
          if (a.kind === 'syringe') p.dizzy = Math.max(p.dizzy, 4);
          this.hud.toast({ acid: '🧪 Acid! Ouch!', shard: '🧍 Porcelain shards!', crow: '🐦 Pecked by a crow!', syringe: '💉 Stuck by a syringe! You feel dizzy…', block: '🧸 Bonk! A toy block!', eyeball: '👁️ An eyeball hit you! Gross!' }[a.kind]);
        }
      }
      if (done && a.kind === 'balloon') {
        // POP: a little blast (and a shower of confetti)
        this.combat.vfx.explosion(at.clone(), 1.6, { tint: new THREE.Color(1, 0.5, 0.8), debrisColors: [0xff4a6a, 0x4ab8ff, 0xffd23a] });
        audio.play('explosion', { at, pitch: 1.6, vol: 0.9 });
        const dd = at.distanceTo(me);
        if (dd < 2.4) this.hurtLocal(Math.round(40 * (1 - dd / 3)), me.clone().sub(at).setY(0.3).normalize(), 7);
        a.mesh.removeFromParent();
        a.mesh.geometry.dispose();
        this.acid.splice(i, 1);
      } else if (done) {
        const col = a.kind === 'shard' ? new THREE.Color(1, 0.95, 0.85) : a.kind === 'crow' ? new THREE.Color(0.1, 0.1, 0.12) : a.kind === 'eyeball' ? new THREE.Color(0.9, 0.2, 0.2) : a.kind === 'syringe' ? new THREE.Color(0.5, 1, 0.7) : a.kind === 'block' ? new THREE.Color(1, 0.8, 0.4) : new THREE.Color(0.4, 1, 0.3);
        this.combat.vfx.burst(at.clone(), col, 0.5);
        audio.play(a.kind === 'shard' || a.kind === 'syringe' ? 'shatter' : a.kind === 'crow' ? 'caw' : a.kind === 'eyeball' ? 'gurgle' : a.kind === 'block' ? 'hit-wood' : 'fizz', { at, vol: 0.8 });
        a.mesh.removeFromParent();
        a.mesh.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
        this.acid.splice(i, 1);
      }
    }
  }

  private tickDeep(dt: number): void {
    const D = this.deep!, L = D.level, p = this.player, def = L.def;
    D.t += dt;
    // A guest whose game ended
    if (D.multi && !this.net.inSession) { this.leaveDeep(false, '🔌 The multiplayer game ended, so you came back home.'); return; }
    // Fell through somehow: back to the start
    // Fell through, or glided / grappled over the edge of the level: back to the start
    if (this.koTimer <= 0 && (p.pos.y < L.origin.y - 12 || !L.inside(p.pos))) {
      if (p.glider) p.glider = false;
      p.grapple = null;
      this.hook = null;
      this.deepTeleport(L.spawn.clone(), L.spawnYaw);
      this.hud.toast('🌫️ The fog swallows you… and you\'re back where you started.');
    }
    // The monster shows up a little while after you arrive (the host runs it in multiplayer)
    if (!D.mon && !D.won && (!D.multi || this.net.isHost)) {
      D.spawnT -= dt;
      if (D.spawnT <= 0) this.spawnDeepMonster();
    }
    const m = D.mon;
    if (m) {
      m.update(dt, this.world);
      if (D.multi && this.net.isHost) {
        D.sendT -= dt;
        if (D.sendT <= 0) { D.sendT = 1 / 12; this.net.send({ type: 'deep', ev: 'mon', lv: D.lv, s: m.snapshot() }, undefined, false); }
      } else if (D.multi) {
        // Tell the host when we can see it (it matters for the Mannequin, and the Runner hates our flashlight)
        D.seeT -= dt;
        const lit = m.seenLocal && this.flashOn && this.flashDeadT <= 0 && p.mode === 'normal' && m.pos.distanceTo(p.pos) < 18;
        if (m.seenLocal && D.seeT <= 0) { D.seeT = 0.2; this.net.toHost({ type: 'deep', ev: 'see', lit }, false); }
      }
      if (!m.alive && !D.won) this.deepMonsterDown(m);
      if (m.gone) this.removeDeepMon();
    }
    L.pushDoors(p.pos, 2.6);
    // Lights: they flicker and dim as it closes in, with blackouts up close (and now and then in the Mannequin Room)
    const dread = m && m.alive ? m.dread : 0;
    D.blackout = Math.max(0, D.blackout - dt);
    if (dread > 0.7 && D.blackout <= 0 && Math.random() < dt * (dread - 0.6) * 1.5) D.blackout = 0.15 + Math.random() * 0.35;
    if (def.theme === 'mannequins' && m?.alive) {
      D.nextBlackout -= dt;
      if (D.nextBlackout <= 0) { D.nextBlackout = 9 + Math.random() * 9; D.blackout = 0.6 + Math.random() * 0.7; audio.play('click', { vol: 1.2, pitch: 0.4 }); }
    }
    const k = D.blackout > 0 ? 0 : dread > 0.05 && Math.random() < dread * 0.35 ? 0.05 + Math.random() * 0.35 : 1 - dread * 0.5;
    D.light += (k - D.light) * Math.min(1, dt * (D.blackout > 0 ? 60 : 20));
    L.update(dt, p.pos, D.light);
    audio.setDread(dread);
    this.hud.setDread(dread);
    D.heartT -= dt;
    if (dread > 0.3 && D.heartT <= 0) { D.heartT = 1.1 - dread * 0.6; audio.play('heartbeat', { vol: 0.5 + dread * 0.6 }); }
    this.hud.setBoss(m?.alive ? { name: `${def.monsterName} · ${def.title}`, frac: m.hp / m.maxHp } : null, null);
    this.tickAcid(dt);
    this.tickHazards(dt);
    this.tickIllusions(dt);
    this.flashDeadT = Math.max(0, this.flashDeadT - dt);
    // The ways on: through the secret wall, or out of the exit door once the monster's beaten
    if (this.koTimer <= 0) {
      if (L.throughSecret(p.pos)) { this.deepNext('secret'); return; }
      if (L.atHiddenExit(p.pos)) { this.deepNext('exit'); return; }
      if (L.exit && Math.hypot(p.pos.x - L.exit.at.x, p.pos.z - L.exit.at.z) < 1.3) { this.deepNext('beat'); return; }
    }
    // Lost for ages? A hint about which way the draught comes from
    if (!D.hinted && D.t > 150) {
      D.hinted = true;
      const n = L.secret.normal;
      const side = n.x > 0 ? 'east' : n.x < 0 ? 'west' : n.z > 0 ? 'south' : 'north';
      this.hud.toast(def.find ? `🌬️ A cold draught from the far ${side} wall… look for the little paw-print mark. (There's a hidden EXIT door deep in here too: look for green light.)` : `🌬️ You feel a cold draught… it seems to come from the far ${side} wall. Walls that shimmer aren't always walls.`);
    }
  }

  /** The monster's down: an EXIT door opens where it fell. */
  private deepMonsterDown(m: Entity): void {
    const D = this.deep!;
    D.won = true;
    const seeds = 60 + D.lv * 20;
    this.player.hoard += seeds;
    this.world.home.setStash(this.player.hoard);
    audio.stinger('fanfare');
    if (D.level.def.find) {
      // A find-the-way-out level: no door where it fell, you still have to find your way out
      this.hud.banner('#7aff8a', `💀 YOU BEAT ${D.level.def.monsterName.toUpperCase()}!`, `+🌻${seeds} seeds. But no door opens here… find the hidden green EXIT door, or the wall with the little paw-print mark.`);
      this.saveProgress();
      return;
    }
    D.level.openExit(m.pos);
    this.hud.banner('#7aff8a', `💀 YOU BEAT ${D.level.def.monsterName.toUpperCase()}!`, `+🌻${seeds} seeds. A glowing EXIT door opened where it fell. Walk into it to go deeper${D.lv === LEVELS.length - 1 ? '… and ESCAPE' : ''}!`);
    this.saveProgress();
  }

  private onDeepMsg(from: string, m: Extract<GameMsg, { type: 'deep' }>): void {
    const D = this.deep;
    const fromHost = from === this.net.hostId;
    const vec = (a: unknown) => Array.isArray(a) && a.length === 3 && a.every((x) => Number.isFinite(x)) ? new THREE.Vector3(a[0], a[1], a[2]) : null;
    switch (m.ev) {
      case 'start':
        if (!fromHost || typeof m.seed !== 'number') return;
        if (D) this.leaveDeep(false);
        this.resume();
        this.enterDeep(Math.max(0, Math.min(LEVELS.length - 1, Number(m.lv) | 0)), m.seed | 0, Math.max(0, Math.min(50, Number(m.loop) || 0)), true);
        this.hud.toast(`🚪 ${this.net.nameOf(from)} took everyone into the Backrooms! Stick together…`);
        break;
      case 'level':
        if (D?.multi && m.lv === D.lv + 1) this.deepNext(m.why === 'beat' ? 'beat' : m.why === 'exit' ? 'exit' : 'secret', true);
        break;
      case 'mon':
        if (!D?.multi || this.net.isHost || !fromHost || m.lv !== D.lv || !Array.isArray(m.s)) return;
        if (!D.mon && !D.won) {
          const at = vec(m.s.slice(0, 3));
          if (at) this.spawnDeepMonster(at);
        }
        D.mon?.applySnapshot(m.s.slice(0, 8));
        break;
      case 'hit':
        if (!D?.mon || !this.net.isHost || D.mon.puppet) return;
        D.mon.hit(Math.max(0, Math.min(400, Number(m.dmg) || 0)), new THREE.Vector3(), { splash: false, remote: false, weapon: 'pebble', impulse: 0 });
        break;
      case 'hurt': {
        if (!D || !fromHost) return;
        const dir = vec(m.dir) ?? new THREE.Vector3();
        this.hurtLocal(Math.max(0, Math.min(150, Number(m.dmg) || 0)), dir, Math.max(0, Math.min(15, Number(m.knock) || 0)));
        this.shake = Math.max(this.shake, 0.5);
        break;
      }
      case 'see':
        if (!D || !this.net.isHost) return;
        D.othersSeen = performance.now() + 400;
        if (m.lit) D.othersLit = performance.now() + 400;
        break;
      case 'acid': {
        if (!D || !fromHost) return;
        const o = vec(m.o), v = vec(m.v);
        const kinds: ThrowKind[] = ['balloon', 'shard', 'crow', 'syringe', 'block', 'eyeball'];
        const kind = kinds.find((x) => x === m.k) ?? 'acid';
        if (o && v && D.level.inside(o)) this.spawnAcid(o, v, kind);
        break;
      }
      case 'haz': {
        if (!D || !fromHost) return;
        const o = vec(m.o);
        const kinds: HazardKind[] = ['flood', 'slam', 'pounce', 'sweep', 'bile', 'door', 'grab', 'tantrum', 'signal', 'gaze'];
        const kind = kinds.find((x) => x === m.k);
        const num = (x: unknown, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number(x) || 0));
        if (o && kind && D.level.inside(o)) this.addHazard(kind, o, num(m.r, 0.5, 10), num(m.delay, 0, 3), num(m.dmg, 0, 120), num(m.dur, 0, 8), !!m.ground);
        break;
      }
      case 'fx':
        if (!D || !fromHost) return;
        if (m.k === 'blackout') D.blackout = Math.max(D.blackout, Math.min(3, Number(m.dur) || 0));
        if (m.k === 'hypno') this.hypnotize(Math.min(6, Number(m.dur) || 0));
        if (m.k === 'warp') this.warpPlayer();
        if (m.k === 'face') this.flashFace();
        if (m.k === 'snuff') { this.snuffFlash(Math.min(6, Number(m.dur) || 0)); this.hud.toast('🌑 Your flashlight died!'); }
        break;
      case 'end':
        if (D?.multi && fromHost) this.leaveDeep(false, '🚪 The host ended the Backrooms run. You\'re home.');
        break;
    }
  }

  /** A humming yellow doorway right next to where you wake up: the way into the Backrooms. */
  private buildDeepPortal(): void {
    const sp = this.world.spawnPoint, yaw = this.world.home.spawnYaw;
    const right = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
    const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const at = sp.clone().addScaledVector(right, 3.2).addScaledVector(fwd, 0.6);
    at.y = this.world.groundAt(at.x, at.z);
    this.deepPortal.copy(at);
    const g = new THREE.Group();
    const frame = new THREE.MeshStandardMaterial({ color: 0x3a2e1a, roughness: 0.8 });
    const M = backroomsMaterials();
    const inside = new THREE.MeshBasicMaterial({ map: (M.wall as THREE.MeshStandardMaterial).map, color: new THREE.Color(1.5, 1.4, 0.9), side: THREE.DoubleSide });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.1, 0.16), frame);
      post.position.set(s * 0.62, 1.05, 0);
      post.castShadow = true;
      g.add(post);
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.16, 0.16), frame);
    top.position.y = 2.1;
    g.add(top);
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(1.08, 2.02), inside);
    fill.position.y = 1.01;
    g.add(fill);
    const swirl = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.5, 32), new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    swirl.position.set(0, 1.05, 0.02);
    g.add(swirl);
    const panel = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.1, 1.6) });
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.25), panel);
    lamp.position.set(0, 2.32, 0);
    g.add(lamp);
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const x = c.getContext('2d')!;
    x.fillStyle = '#2a2414'; x.fillRect(0, 0, 512, 128);
    x.fillStyle = '#f0dc7a'; x.font = 'bold 54px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('🚪 BACKROOMS', 256, 68);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    for (const s of [1, -1]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.32), new THREE.MeshBasicMaterial({ map: tex }));
      sign.position.set(0, 2.6, 0.03 * s);
      sign.rotation.y = s > 0 ? 0 : Math.PI;
      g.add(sign);
    }
    const light = new THREE.PointLight(0xffe08a, 2.5, 7, 1.5);
    light.position.set(0, 1.4, 0.6);
    g.add(light);
    const ray = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, 30, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xffe07a, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ray.position.y = 16;
    g.add(ray);
    // Facing where you wake up
    const th = Math.atan2(Math.cos(yaw), -Math.sin(yaw));
    this.deepPortalYaw = th;
    g.position.copy(at);
    g.rotation.y = th;
    this.scene.add(g);
    for (const s of [-1, 1]) {
      this.world.home.colliders.push({ kind: 'cyl', x: at.x + Math.cos(th) * s * 0.62, z: at.z - Math.sin(th) * s * 0.62, r: 0.12, minY: at.y, maxY: at.y + 2.2, surface: 'wood' });
    }
    this.deepPortalFx = { swirl, panel, light };
  }

  private animateDeepPortal(dt: number): void {
    const fx = this.deepPortalFx;
    if (!fx || this.offMap) return;
    fx.swirl.rotation.z += dt * 1.5;
    const flick = Math.random() < 0.04 ? 0.2 : 1;
    fx.panel.color.setRGB(2.2 * flick, 2.1 * flick, 1.6 * flick);
    fx.light.intensity = 2.5 * flick;
  }

  // ---- 🌲 The Deep Forest (normal play) ----

  /** On the compass near home: 🌲 points at the Deep Forest path. */
  private forestMark(): { icon: string; bearing: number; dist: number } | null {
    const p = this.player.pos, g = this.forestGateHome;
    if (this.offMap || this.under || this.inCave) return null;
    const dist = Math.hypot(g.x - p.x, g.z - p.z);
    if (dist > 160 || dist < 1) return null;
    return { icon: '🌲', bearing: Math.atan2(g.x - p.x, -(g.z - p.z)), dist };
  }

  /** An archway at the edge of home: the path into the Deep Forest. */
  private buildForestGate(): void {
    const t = this.world.terrain;
    const at = new THREE.Vector3(t.homeX - 8.5, t.homeHeight, t.homeZ + 5.5);
    this.forestGateHome.copy(at);
    const g = new THREE.Group();
    const bark = new THREE.MeshStandardMaterial({ color: 0x5a3f28, roughness: 1 });
    const leaf = new THREE.MeshStandardMaterial({ color: 0x3f7a2e, roughness: 0.95, flatShading: true });
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 1.9, 8), bark);
      post.position.set(s * 0.75, 0.95, 0);
      post.castShadow = true;
      g.add(post);
      this.world.home.colliders.push({ kind: 'cyl', x: at.x + s * 0.75, z: at.z, r: 0.17, minY: at.y, maxY: at.y + 1.9, surface: 'wood' });
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.16, 0.2), bark);
    beam.position.y = 1.9;
    g.add(beam);
    for (let i = 0; i < 7; i++) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32 + (i % 3) * 0.08, 0), leaf);
      m.position.set(-0.9 + i * 0.3, 2.05 + Math.sin(i) * 0.1, (i % 2) * 0.12);
      g.add(m);
    }
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const x = c.getContext('2d')!;
    x.fillStyle = '#4a3020'; x.fillRect(0, 0, 512, 128);
    x.fillStyle = '#d8f0b0'; x.font = 'bold 58px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('🌲 DEEP FOREST', 256, 68);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    for (const s of [1, -1]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.35), new THREE.MeshBasicMaterial({ map: tex }));
      sign.position.set(0, 1.55, 0.12 * s);
      sign.rotation.y = s > 0 ? 0 : Math.PI;
      g.add(sign);
    }
    // A soft green glow and a tall light beam so you can spot it from across the garden
    const glow = new THREE.PointLight(0x9aff7a, 2.5, 8, 1.5);
    glow.position.set(0, 1.2, 0);
    g.add(glow);
    const ray = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 40, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0x7aff6a, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ray.position.y = 21;
    g.add(ray);
    const swirl = new THREE.Mesh(new THREE.CircleGeometry(0.7, 24), new THREE.MeshBasicMaterial({ color: 0x5aff6a, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    swirl.position.y = 0.85;
    g.add(swirl);
    g.scale.setScalar(1.6);
    g.position.copy(at);
    g.rotation.y = Math.atan2(t.homeX - at.x, t.homeZ - at.z);
    this.scene.add(g);
    // The arch is bigger now: move its posts' colliders out with it
    for (const c of this.world.home.colliders) if (c.kind === 'cyl' && c.surface === 'wood' && Math.abs(c.z - at.z) < 0.01 && Math.abs(Math.abs(c.x - at.x) - 0.75) < 0.01) {
      const side = Math.sign(c.x - at.x), yaw = g.rotation.y;
      c.x = at.x + Math.cos(yaw) * side * 1.2; c.z = at.z - Math.sin(yaw) * side * 1.2; c.r = 0.27; c.maxY = at.y + 3;
    }
  }

  private ensureForest(): Forest {
    if (!this.forest) this.forest = new Forest(this.scene, this.world);
    return this.forest;
  }

  private enterWoods(): void {
    this.leaveEverything();
    const F = this.ensureForest();
    this.inWoods = true;
    this.teleportTo(F.gate.clone().add(new THREE.Vector3(0, 0.05, 2.5)), 0);
    const kinds: RaiderKind[][] = [['scout', 'scout', 'slinger'], ['scout', 'scout', 'brute', 'slinger'], ['scout', 'slinger', 'slinger'], ['brute', 'scout', 'scout', 'scout']];
    F.dens.forEach((d, i) => {
      const den = this.raiders.addStaticDen(`woods-${i}`, d.center, d.perch ? ['slinger', 'slinger'] : kinds[i % kinds.length]);
      if (d.perch) den.perch = true;
      this.woodsDens.push(den);
    });
    if (!this.woodsLooted) {
      this.woodsLooted = true;
      F.chests.slice(0, 10).forEach((c, i) => this.loot.dropChest(c.clone().add(new THREE.Vector3(0, 0.02, 0)), i % 4 === 0 ? 'epic' : 'rare'));
    }
    audio.stinger('danger');
    this.hud.banner('#3f8a2c', '🌲 THE DEEP FOREST', `Giant trees, treehouses and rope bridges (bounce on the red mushrooms to get up), cabins and tunnels… and ${F.dens.length} rat camps. The path at the start (or T) takes you home.`);
  }

  private leaveWoods(silent = false): void {
    if (!this.inWoods) return;
    this.endVillage();
    for (const d of this.woodsDens) this.raiders.removeDen(d);
    this.woodsDens = [];
    this.inWoods = false;
    if (silent) return;
    const g = this.forestGateHome;
    const t = this.world.terrain;
    const yaw = Math.atan2(t.homeX - g.x, t.homeZ - g.z);
    this.teleportTo(g.clone().add(new THREE.Vector3(Math.sin(yaw) * 1.2, 0.05, Math.cos(yaw) * 1.2)), yaw);
    this.world.chunks.primeAround(this.player.pos, 1);
    this.hud.toast('🏠 Back home. The forest path is here whenever you want more.');
  }

  private respawnWoods(): void {
    const F = this.forest!;
    this.teleportTo(F.gate.clone().add(new THREE.Vector3(0, 0.05, 2.5)), 0);
    this.hp = BALL.hamsterHealth;
    this.spawnGrace = 3;
    this.sinceHurt = 0;
    audio.play('revive', { at: this.player.pos });
    this.hud.toast('💪 Back on your feet at the forest gate!');
  }

  private tickWoods(): void {
    const F = this.forest!, p = this.player;
    if (p.pos.y < F.gate.y - 10 && this.koTimer <= 0) this.respawnWoods();
    F.updateVillage(this.elapsed);
    this.tickVillage(STEP);
  }

  /** 🐀 The rat village: walk in and the horde pours out of the huts, and the air force takes off. */
  private tickVillage(dt: number): void {
    const F = this.forest!, V = this.village, p = this.player, c = F.village.center;
    const dist = Math.hypot(p.pos.x - c.x, p.pos.z - c.z);
    if (V.state === 'cool') {
      V.cool -= dt;
      if (V.cool <= 0) { V.state = 'idle'; if (dist < 90) this.hud.toast('🐀 The rat village has rebuilt… and it\'s full of rats again!'); }
      return;
    }
    if (V.state === 'idle') {
      if (dist < F.village.r + 1 && this.koTimer <= 0 && !this.pvp) this.startVillage();
      return;
    }
    // The siege
    const den = V.den!, air = V.air!;
    air.update(dt);
    V.spawnT -= dt;
    const alive = den.raiders.filter((r) => r.alive).length;
    if (V.spawnT <= 0 && V.spawned < Game.HORDE && alive < 45) {
      V.spawnT = 0.12;
      const hut = F.village.huts[Math.floor(Math.random() * F.village.huts.length)];
      const at = hut.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 0, (Math.random() - 0.5) * 1.2));
      at.y = this.world.groundAt(at.x, at.z);
      this.raiders.summon(den, Math.random() < 0.75 ? 'scout' : 'slinger', at, 0.25);
      V.spawned++;
    }
    const ratsLeft = Game.HORDE - V.killed, planes = air.left;
    this.hud.setBoss({ name: `🐀 RAT VILLAGE · ${ratsLeft.toLocaleString()} rats · ✈️ ${planes} planes`, frac: (ratsLeft + planes * 25) / (Game.HORDE + 250) }, null);
    if (ratsLeft <= 0 && planes === 0) this.winVillage();
  }

  private startVillage(): void {
    const F = this.forest!, V = this.village;
    V.state = 'siege';
    V.spawned = 0; V.killed = 0; V.spawnT = 1.5;
    V.den = this.raiders.spawnArmy(`village-${Date.now()}`, F.village.center, [], true);
    V.air = new RatAirForce(this.scene, F.village.center, this.combat.vfx, {
      target: () => this.player.pos.clone(),
      groundAt: (x, z) => this.world.groundAt(x, z),
      bomb: (at, r) => {
        const p = this.player, d = at.distanceTo(p.pos);
        if (d < r && this.koTimer <= 0) this.applyRatHit(Math.round(34 * (1 - d / (r + 0.5))), p.pos.clone().sub(at).setY(0.4).normalize(), 6);
      },
      shake: (a) => (this.shake = Math.max(this.shake, a)),
    });
    audio.play('horn', { vol: 1, pitch: 0.6 });
    audio.stinger('danger');
    this.shake = Math.max(this.shake, 0.4);
    this.hud.banner('#c8402a', '🐀 THE RAT VILLAGE ATTACKS!', `You walked right into it! ${Game.HORDE.toLocaleString()} rats are pouring out of the huts, and 10 RAT PLANES are taking off. Beat every rat and shoot down every plane! (Look up: a red ring on the ground means a bomb is falling there.)`);
  }

  private villageKill(pos: THREE.Vector3): void {
    this.village.killed++;
    // (a thousand rats: just the odd seed or drop each, or the ground would be carpeted)
    const x = Math.random();
    if (x < 0.04) this.loot.spawnDrop(this.rollDropHere(), pos.clone().add(new THREE.Vector3(0, 0.3, 0)));
    else if (x < 0.25) this.collectibles.spawnAt(pos.clone(), 'seed');
    const k = this.village.killed;
    if (k % 100 === 0 && k < Game.HORDE) this.hud.toast(`🐀 ${k} rats down… ${(Game.HORDE - k).toLocaleString()} to go!`);
  }

  private winVillage(): void {
    const V = this.village, p = this.player;
    V.wins++;
    this.endVillage();
    V.state = 'cool';
    V.cool = 60;
    const seeds = 800;
    p.hoard += seeds;
    this.world.home.setStash(p.hoard);
    [[1.6, 0, 'legendary'], [-1.6, 0, 'legendary'], [0, 1.6, 'epic'], [0, -1.6, 'epic']].forEach(([dx, dz, r]) => this.loot.dropChest(p.pos.clone().add(new THREE.Vector3(dx as number, 0, dz as number)), r as 'epic' | 'legendary'));
    audio.stinger('fanfare');
    this.hud.banner('#ffcc33', '🏆 THE RAT VILLAGE HAS FALLEN!', `All ${Game.HORDE.toLocaleString()} rats beaten and all 10 planes shot down! +🌻${seeds} seeds and 4 loot boxes. (That's ${V.wins} time${V.wins === 1 ? '' : 's'}.) The rats will rebuild in a minute… come back for more!`);
    this.saveProgress();
  }

  private endVillage(): void {
    const V = this.village;
    if (V.den) { this.raiders.removeDen(V.den); V.den = null; }
    if (V.air) { V.air.dispose(); V.air = null; }
    if (V.state === 'siege') V.state = 'idle';
    this.hud.setBoss(null);
  }

  // ---- ⚔️ Battle Forest (multiplayer PvP) ----

  private startPvpVote(): void {
    const opts = [3, 5, 8];
    this.net.send({ type: 'pvp', ev: 'vote', opts });
    this.showVote(opts);
    setTimeout(() => this.tallyVotes(), 12500);
    this.hud.toast('⚔️ Battle Forest! Everyone votes on how long the round is.');
  }

  private showVote(opts: number[]): void {
    this.pvpVote?.el.remove();
    const el = document.createElement('div');
    el.id = 'pvp-vote';
    document.getElementById('hud')?.appendChild(el);
    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-v]');
      if (b) this.castBallot(Number(b.dataset.v));
    });
    this.pvpVote = { until: performance.now() + 12000, opts, ballots: new Map(), mine: -1, el };
    this.renderVote();
    audio.play('horn', { pitch: 1.3, vol: 0.6 });
  }

  private renderVote(): void {
    const v = this.pvpVote;
    if (!v) return;
    const left = Math.max(0, Math.ceil((v.until - performance.now()) / 1000));
    const counts = v.opts.map((o) => [...v.ballots.values()].filter((b) => b === o).length);
    v.el.innerHTML = `<div class="pv-title">⚔️ BATTLE FOREST · vote: how long is the round? <b>${left}s</b></div>
      <div class="pv-opts">${v.opts.map((o, i) => `<span class="pv-opt ${v.mine === i ? 'on' : ''}" data-v="${i}"><kbd>${i + 1}</kbd> ${o} min${this.net.isHost && counts[i] ? ` · ${counts[i]} vote${counts[i] > 1 ? 's' : ''}` : ''}</span>`).join('')}</div>
      <div class="pv-hint">Press 1, 2 or 3 (or click)</div>`;
  }

  private castBallot(i: number): void {
    const v = this.pvpVote;
    if (!v || i < 0 || i >= v.opts.length) return;
    v.mine = i;
    if (this.net.isHost) v.ballots.set(this.net.localId, v.opts[i]);
    else this.net.toHost({ type: 'pvp', ev: 'ballot', mins: v.opts[i] });
    audio.play('click', { pitch: 1.4 });
    this.renderVote();
  }

  private tallyVotes(): void {
    const v = this.pvpVote;
    if (!v || !this.net.isHost) return;
    const counts = new Map<number, number>();
    for (const b of v.ballots.values()) counts.set(b, (counts.get(b) ?? 0) + 1);
    const top = Math.max(0, ...counts.values());
    const tied = [...counts.entries()].filter(([, c]) => c === top && top > 0).map(([m]) => m);
    const mins = tied.length ? tied[Math.floor(Math.random() * tied.length)] : 5;
    this.net.send({ type: 'pvp', ev: 'start', mins });
    this.startPvp(mins);
  }

  private onPvpMsg(from: string, m: Extract<GameMsg, { type: 'pvp' }>): void {
    switch (m.ev) {
      case 'vote':
        if (!this.net.isHost && Array.isArray(m.opts)) this.showVote(m.opts.slice(0, 3).map((n) => Math.max(1, Math.min(15, Number(n) || 5))));
        break;
      case 'ballot':
        if (this.net.isHost && this.pvpVote && typeof m.mins === 'number') { this.pvpVote.ballots.set(from, m.mins); this.renderVote(); }
        break;
      case 'start':
        if (!this.pvp && typeof m.mins === 'number') this.startPvp(Math.max(1, Math.min(15, m.mins)));
        break;
      case 'end':
        if (this.pvp) this.endPvp(false);
        break;
    }
  }

  private startPvp(mins: number): void {
    this.pvpVote?.el.remove();
    this.pvpVote = null;
    if (this.arena) this.endArena('quit');
    this.leaveEverything();
    const F = this.ensureForest();
    const ids = this.net.players().map((p) => p.id).sort();
    const at = F.spawns[Math.max(0, ids.indexOf(this.net.localId)) % F.spawns.length];
    this.teleportTo(at.clone().add(new THREE.Vector3(0, 0.05, 0)), Math.random() * Math.PI * 2);
    this.hp = BALL.hamsterHealth;
    this.spawnGrace = 3;
    // Everyone gets the same starter kit for the round (your own arsenal comes back after)
    const ammo = new Map(this.arsenal.ammo);
    for (const id of ['pebble', 'straw', 'grenade', 'rocket'] as FootWeaponId[]) { this.arsenal.give(id); this.arsenal.give(id); }
    this.pvp = { end: performance.now() + mins * 60_000, total: mins * 60_000, kills: new Map(), ammo };
    audio.play('horn', { pitch: 0.9 });
    audio.stinger('danger');
    this.hud.banner('#d23c3c', `⚔️ BATTLE FOREST · ${mins} MIN`, 'Knock out the other hamsters! Most knockouts wins. Bounce on the red mushrooms to reach the treehouses; cross the rope bridges, hide in the cabins and tunnels.');
  }

  private tickPvp(): void {
    const v = this.pvpVote;
    if (v) {
      this.renderVote();
      // Guests: if the start never arrives, drop the vote
      if (performance.now() > v.until + 6000) { v.el.remove(); this.pvpVote = null; }
    }
    const pv = this.pvp;
    if (!pv) return;
    const left = pv.end - performance.now();
    const mine = pv.kills.get(this.net.localId) ?? 0;
    let leader = '', lk = 0;
    for (const [id, k] of pv.kills) if (k > lk) { lk = k; leader = this.net.nameOf(id); }
    const s = Math.max(0, Math.ceil(left / 1000));
    this.hud.setBoss({ name: `⚔️ ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} · You: ${mine} KO${mine === 1 ? '' : 's'}${leader ? ` · 👑 ${leader} (${lk})` : ''}`, frac: Math.max(0, left) / pv.total });
    if (this.player.pos.y < this.forest!.gate.y - 10 && this.koTimer <= 0) this.respawnPvp();
    if (left <= 0) this.endPvp(false);
  }

  private respawnPvp(): void {
    this.teleportTo(this.forest!.randomSpawn().add(new THREE.Vector3(0, 0.05, 0)), Math.random() * Math.PI * 2);
    this.hp = BALL.hamsterHealth;
    this.spawnGrace = 3;
    this.sinceHurt = 0;
    audio.play('revive', { at: this.player.pos });
    this.hud.toast('💪 Back in the fight! (3 seconds of protection)');
  }

  private endPvp(left: boolean): void {
    const pv = this.pvp;
    if (!pv) return;
    this.pvp = null;
    this.hud.setBoss(null);
    const rows = this.net.players().map((p) => ({ name: p.you ? `${p.name} (you)` : p.name, k: pv.kills.get(p.id) ?? 0, you: p.you })).sort((a, b) => b.k - a.k);
    const mine = pv.kills.get(this.net.localId) ?? 0, top = rows[0]?.k ?? 0;
    const won = !left && mine > 0 && mine === top;
    const reward = left ? 0 : 20 + mine * 10 + (won ? 100 : 0);
    // Your own arsenal back
    this.arsenal.ammo.clear();
    for (const [k, v] of pv.ammo) this.arsenal.ammo.set(k, v);
    if (this.arsenal.equipped && !this.arsenal.owns(this.arsenal.equipped)) this.arsenal.equipped = null;
    if (reward) { this.player.hoard += reward; this.world.home.setStash(this.player.hoard); }
    this.teleportTo(this.world.spawnPoint.clone(), this.world.home.spawnYaw);
    this.world.chunks.primeAround(this.player.pos, 1);
    this.hp = BALL.hamsterHealth;
    this.saveProgress();
    const board = rows.slice(0, 6).map((r, i) => `${['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`} ${r.name}: ${r.k}`).join(' · ');
    if (left) this.hud.banner('#d23c3c', '⚔️ YOU LEFT THE BATTLE', board);
    else {
      this.hud.banner('#ffcc33', top > 0 ? `🏆 ${rows[0].name.replace(' (you)', '')} WINS THE BATTLE FOREST!` : '⚔️ TIME! Nobody got a knockout', `${board}  ·  You get 🌻${reward} seeds${won ? ' (including 100 for winning!)' : ''}`);
      audio.stinger(won ? 'fanfare' : 'danger');
    }
  }


  // ---------------- Treelands (through the doghouse at home) ----------------

  /** The little doghouse near your stuff at home. */
  private buildDoghouse(): void {
    const t = this.world.terrain;
    const at = new THREE.Vector3(t.homeX + 6.3, t.homeHeight, t.homeZ + 3.4);
    // Door faces back toward the middle of home
    this.doghouseYaw = Math.atan2(t.homeX - at.x, t.homeZ - at.z);
    const dog = makeDoghouse('TREELANDS');
    dog.position.copy(at);
    dog.rotation.y = this.doghouseYaw;
    this.scene.add(dog);
    this.world.home.colliders.push({ kind: 'cyl', x: at.x, z: at.z, r: 0.78, minY: at.y, maxY: at.y + 1.0, surface: 'wood' });
    this.doghouseDoor.set(at.x + Math.sin(this.doghouseYaw) * 1.05, at.y, at.z + Math.cos(this.doghouseYaw) * 1.05);
  }

  private enterTreelands(): void {
    const p = this.player;
    if (!this.treelands) {
      this.treelands = new Treelands(this.scene, this.world.dynamicColliders, this.world.extraBlockers, this.treehouse);
      this.yard = new BuildYard(this.scene, this.world.dynamicColliders, this.world.extraBlockers, this.treehouse.yard);
      this.treelands.obby.addCafes(() => furnitureModel('espresso'));
    }
    const T = this.treelands;
    T.active = true;
    if (this.scoped) this.setScoped(false);
    p.glider = false;
    p.grapple = null;
    this.hook = null;
    p.teleport(T.arrival.clone().add(new THREE.Vector3(0, 0.05, 0)), T.arrivalYaw);
    p.body.vel.set(0, 0, 0);
    this.rig.yaw = T.arrivalYaw;
    this.rig.snap();
    audio.play('teleport-in', { pitch: 1.2 });
    if (!this.treeSeen) {
      this.treeSeen = true;
      this.hud.banner('#5aa83a', '🌳 THE TREELANDS', 'Your very own treehouse, high in a giant tree! Kitchen, bathroom, bedroom and a gaming room. Spend seeds to decorate (🎨 paint pots by each door) and build more rooms.');
    } else this.hud.toast('🌳 Back at your treehouse!');
  }

  private leaveTreelands(): void {
    const p = this.player;
    if (!this.treelands) return;
    if (this.yardTool) this.endYardTool();
    this.treelands.active = false;
    this.treelands.obby.reset();
    p.glider = false;
    p.grapple = null;
    this.hook = null;
    const out = this.doghouseDoor.clone().add(new THREE.Vector3(Math.sin(this.doghouseYaw) * 0.4, 0.05, Math.cos(this.doghouseYaw) * 0.4));
    p.teleport(out, this.doghouseYaw);
    p.body.vel.set(0, 0, 0);
    this.rig.yaw = this.doghouseYaw;
    this.rig.snap();
    this.world.chunks.primeAround(p.pos, 1);
    audio.play('teleport-in', { pitch: 0.9 });
    this.hud.toast('🏠 Home again. The doghouse leads back to the Treelands any time.');
  }

  private tickTreelands(): void {
    const T = this.treelands!;
    const p = this.player;
    T.update(STEP, p.pos);
    this.yard?.update(STEP, p.pos);
    this.tickObby();
    // Fell off the obby? Back to your last checkpoint
    const cp = p.pos.y < TREELANDS.y - 18 || T.obby.fellBelow(p.pos) ? T.obby.respawn() : null;
    if (cp) {
      p.teleport(cp, Math.PI / 2);
      p.body.vel.set(0, 0, 0);
      p.glider = false;
      this.rig.yaw = Math.PI / 2;
      this.rig.snap();
      audio.play('teleport-in', { at: p.pos, vol: 0.6 });
      this.hud.toast(T.obby.hasFlag ? '🚩 Oops! Back to your flag.' : '🏁 Oops! Back to your last checkpoint. (Press R to plant your own flag anywhere)');
    } else if (p.pos.y < TREELANDS.y - 18) {
      // Fell off the deck? A branch catches you
      p.teleport(T.arrival.clone().add(new THREE.Vector3(0, 0.05, 0)), T.arrivalYaw);
      p.body.vel.set(0, 0, 0);
      p.glider = false;
      this.rig.yaw = T.arrivalYaw;
      this.rig.snap();
      this.hud.toast('🍃 Whoa! A big leafy branch caught you and flicked you back onto the deck.');
    }
  }

  private static readonly OBBY_KEY = 'hamster-sim/obby';

  /** 🏁 The Treelands obby: checkpoints, the timer and the prize at the finish. */
  private tickObby(): void {
    const T = this.treelands!, p = this.player, O = TREELANDS;
    if ((p.grapple || this.hook) && T.obby.inArea(p.pos)) { p.grapple = null; if (this.hook) this.hook.phase = 'retract'; }
    const onDeck = p.pos.x < O.x + 42.6 && Math.abs(p.pos.y - O.y) < 1.2;
    for (const e of T.obby.update(STEP, p.body, onDeck)) {
      if (e.kind === 'start') { audio.play('horn', { vol: 0.5, pitch: 1.3 }); this.hud.toast('🏁 GO! The clock is running. Fall off and you go back to the last checkpoint.'); }
      else if (e.kind === 'checkpoint') {
        // Seeds for every checkpoint, LOTS more for the harder ones further along (100, 200, ... 1500)
        const bonus = e.n * 100;
        this.player.hoard += bonus;
        this.world.home.setStash(this.player.hoard);
        audio.play('chime', { at: p.pos });
        this.hud.toast(`🚩 Checkpoint ${e.n} of ${T.obby.checkpointCount}! +🌻${bonus} seeds (${T.obby.time.toFixed(1)}s)${e.n === 4 ? ' — the HARD half starts here!' : e.n === 8 ? ' — the EXTRA-hard part starts here!' : e.n === 12 ? ' — the SUPER part starts here, way up high!' : ''}`);
      }
      else if (e.kind === 'bounce') { audio.play('bounce', { at: p.pos, pitch: 0.8 }); }
      else if (e.kind === 'crumble') { audio.play('wood-break', { at: p.pos, vol: 0.5, pitch: 1.4 }); }
      else if (e.kind === 'finish') {
        let st = { best: 0, wins: 0 };
        try { const v = JSON.parse(localStorage.getItem(Game.OBBY_KEY) ?? '{}') as { best?: unknown; wins?: unknown }; st = { best: Math.max(0, Number(v.best) || 0), wins: Math.max(0, Number(v.wins) || 0) }; } catch { /* (a fresh start) */ }
        const first = st.wins === 0, record = !st.best || e.time < st.best;
        st.wins++;
        if (record) st.best = e.time;
        localStorage.setItem(Game.OBBY_KEY, JSON.stringify(st));
        const seeds = first ? 10000 : 2000 + (record ? 1000 : 0);
        this.player.hoard += seeds;
        this.world.home.setStash(this.player.hoard);
        if (first) this.loot.dropChest(p.pos.clone().add(new THREE.Vector3(-1.2, 0, 0)), 'epic');
        audio.stinger('fanfare');
        this.hud.banner('#ffc83a', '🏆 OBBY COMPLETE!', `${e.time.toFixed(1)} seconds${record && !first ? ' — a NEW BEST TIME!' : ''}${!record ? ` (best: ${st.best.toFixed(1)}s)` : ''}. +🌻${seeds} seeds${first ? ' and a loot box' : ''}! Jump off to go back to the deck, or go back to the START and beat your time.`);
        this.saveProgress();
      }
    }
  }

  private seedsTotal(): number {
    return this.player.hoard + this.player.pouch;
  }

  private openTreehouse(room: number): void {
    this.enterMenu();
    this.treehousePanel.open({ seeds: () => this.seedsTotal(), state: () => this.treehouse, act: (a) => this.treeAct(a) }, room);
  }

  private treeAct(a: TreeAction): { ok: boolean; msg: string } {
    const st = this.treehouse, T = this.treelands!;
    const poor = (price: number) => ({ ok: false, msg: `Not enough seeds: you need ${price - this.seedsTotal()} more.` });
    const done = (msg: string) => { this.saveProgress(); return { ok: true, msg }; };
    switch (a.kind) {
      case 'wall':
      case 'floor': {
        const d = (a.kind === 'wall' ? WALLS : FLOORS)[a.id];
        const room = roomByRef(st, a.room);
        if (!d || !room) return { ok: false, msg: 'Hmm, that doesn\'t exist.' };
        const key = `${a.kind}:${a.id}`;
        const had = d.price === 0 || st.owned.includes(key);
        if (!had) { if (!this.spendSeeds(d.price)) return poor(d.price); st.owned.push(key); }
        room[a.kind] = a.id;
        T.refreshRoom(a.room);
        return done(had ? `🎨 ${d.name} it is!` : `🎨 Bought ${d.name}! You can use it in any room now.`);
      }
      case 'item': {
        const d = FURNITURE[a.id], room = roomByRef(st, a.room);
        if (!d || !room || room.items.includes(a.id)) return { ok: false, msg: 'Already in this room.' };
        if (!this.spendSeeds(d.price)) return poor(d.price);
        room.items.push(a.id);
        T.refreshRoom(a.room);
        return done(`${d.icon} ${d.name} placed in the ${ROOM_TYPES[room.type].name}!`);
      }
      case 'remove': {
        const room = roomByRef(st, a.room);
        if (!room) return { ok: false, msg: '?' };
        room.items = room.items.filter((i) => i !== a.id);
        T.refreshRoom(a.room);
        return done(`Removed the ${FURNITURE[a.id]?.name ?? a.id}.`);
      }
      case 'style': {
        const S = STYLES[a.slot], o = S?.options[a.id], room = roomByRef(st, a.room);
        if (!o || !room) return { ok: false, msg: '?' };
        const key = `style:${a.slot}:${a.id}`;
        const had = o.price === 0 || st.owned.includes(key);
        if (!had) { if (!this.spendSeeds(o.price)) return poor(o.price); st.owned.push(key); }
        room.styles = { ...room.styles, [a.slot]: a.id };
        T.refreshRoom(a.room);
        if (!had) audio.play('upgrade');
        return done(had ? `${S.icon} Swapped in the ${o.name}!` : `${S.icon} New ${o.name}! You can use it in any room now.`);
      }
      case 'shop': {
        const type = a.type as RoomType;
        if (!ROOM_TYPES[type] || a.plot < 0 || a.plot >= PLOTS.length || st.shops.some((x) => x.plot === a.plot)) return { ok: false, msg: 'Can\'t build there.' };
        const price = shopPrice(type);
        if (!this.spendSeeds(price)) return poor(price);
        st.shops.push({ ...newRoom(type), plot: a.plot });
        T.rebuildShops();
        audio.play('upgrade');
        this.hud.banner('#5aa83a', `${ROOM_TYPES[type].icon} ${ROOM_TYPES[type].name.toUpperCase()} BUILT!`, ROOM_TYPES[type].job ? 'Go inside and press E at the counter to work a shift and earn seeds.' : 'Go inside and have a look! Decorate it with the 🎨 paint pot by the door.');
        return done(`${ROOM_TYPES[type].icon} Built a ${ROOM_TYPES[type].name}!`);
      }
      case 'room': {
        if (!(a.type in ROOM_TYPES) || ROOM_TYPES[a.type as RoomType].shop) return { ok: false, msg: '?' };
        if (st.rooms.length >= MAX_ROOMS) return { ok: false, msg: 'Your treehouse is as big as it gets!' };
        const price = roomPrice(st.rooms.length);
        if (!this.spendSeeds(price)) return poor(price);
        const type = a.type as RoomType;
        st.rooms.push(newRoom(type));
        const newStory = st.rooms.length % 2 === 1;
        T.rebuild(st);
        audio.play('upgrade');
        return done(`🏗️ Built a ${ROOM_TYPES[type].name}!${newStory ? ' A whole new story, with stairs going up to it.' : ' It\'s on the top story.'}`);
      }
    }
  }

  private openYard(): void {
    this.enterMenu();
    const st = this.treehouse;
    this.yardPanel.open({
      seeds: () => this.seedsTotal(),
      state: () => st,
      pieces: () => this.yard?.count ?? 0,
      buyPattern: (kind, id) => {
        const d = (kind === 'wall' ? WALLS : FLOORS)[id];
        if (!d) return { ok: false, msg: '?' };
        if (!this.spendSeeds(d.price)) return { ok: false, msg: `Not enough seeds: you need ${d.price - this.seedsTotal()} more.` };
        st.owned.push(`${kind}:${id}`);
        this.saveProgress();
        return { ok: true, msg: `🎨 Bought ${d.name}! Use it anywhere.` };
      },
      place: (p) => {
        this.yardTool = { mode: 'place', piece: { ...p }, status: '' };
        this.hud.toast('🔨 Aim with the crosshair · LMB place (or HOLD and look along / up to size a wall, floor or roof, let go to build) · Q rotate · X put it away (X again: back) · RMB done');
      },
      remove: () => {
        this.yardTool = { mode: 'remove', piece: null, status: '' };
        this.hud.toast('🗑️ Click a piece to remove it, or HOLD and look around to select lots, let go to remove them (half the seeds back) · RMB done');
      },
    });
  }

  private endYardTool(): void {
    this.yardTool = null;
    this.yard?.showGhost(null, false);
    this.yard?.mark(-1);
    this.hud.toast('🔨 Done building. Back to the bench (E) for more.');
  }

  /** Selecting yard pieces to knock down: where you started holding, and where you're looking now. */
  private yardSel: { start: THREE.Vector3; end: THREE.Vector3; y: number; moved: boolean; picked: number[]; touched: Set<YardPiece> } | null = null;

  /**
   * Knocking down what you built: hold Delete (or Backspace), or LMB in remove mode (X).
   * Just hold on one piece, or hold and look around to drag a red square over lots of them,
   * then let go: everything outlined comes down, half the seeds back.
   */
  private tickYardDelete(inp: InputFrame): void {
    const Y = this.yard;
    if (!Y) return;
    const removeMode = this.yardTool?.mode === 'remove';
    const held = (inp.deleteHeld || (removeMode && inp.fireHeld)) && this.inTree && this.player.mode === 'normal' && Y.near(this.player.pos, 12);
    const a = this.inTree && Y.near(this.player.pos, 12) ? Y.aim(this.camera.position, this.camera.getWorldDirection(new THREE.Vector3())) : null;
    let S = this.yardSel;
    if (held && !S && a) S = this.yardSel = { start: a.point.clone(), end: a.point.clone(), y: a.base, moved: false, picked: [], touched: new Set() };
    if (held && S) {
      if (a) S.end.copy(a.point);
      if (!S.moved && Math.hypot(S.end.x - S.start.x, S.end.z - S.start.z) > 0.6) S.moved = true;
      const L = (v: THREE.Vector3) => ({ x: v.x - TREELANDS.x, z: v.z - TREELANDS.z });
      const p0 = L(S.start), p1 = L(S.end);
      const r = { x0: Math.min(p0.x, p1.x), z0: Math.min(p0.z, p1.z), x1: Math.max(p0.x, p1.x), z1: Math.max(p0.z, p1.z), y: S.y };
      // Everything you've looked at while holding, plus everything inside the square you've dragged
      const hov = a && a.item >= 0 ? Y.piece(a.item) : null;
      if (hov) S.touched.add(hov);
      const set = new Set(S.moved ? Y.inRect(r.x0 - 0.25, r.z0 - 0.25, r.x1 + 0.25, r.z1 + 0.25) : []);
      for (let i = 0; i < Y.count; i++) { const q = Y.piece(i); if (q && S.touched.has(q)) set.add(i); }
      S.picked = [...set];
      Y.markMany(S.picked, S.moved ? r : null);
      return;
    }
    if (S) {
      // Let go: down they all come
      this.yardSel = null;
      Y.markMany([], null);
      let back = 0, n = 0, last: YardPiece | null = null;
      const gone: YardPiece[] = [];
      for (const i of [...S.picked].sort((x, y) => y - x)) {
        const p = Y.remove(i);
        if (!p) continue;
        back += Math.floor(pieceCost(p) / 2);
        n++;
        last = p;
        gone.push(p);
      }
      if (n) {
        this.pushYardUndo({ added: [], removed: gone, seeds: -back, what: n === 1 && last ? `deleting ${pieceName(last)}` : `deleting ${n} pieces` });
        this.player.hoard += back;
        this.world.home.setStash(this.player.hoard);
        audio.play('pickup', { pitch: 0.8 });
        this.hud.toast(n === 1 && last ? `🗑️ Deleted: ${pieceName(last)} (+🌻${back})` : `🗑️ Deleted ${n} pieces (+🌻${back})`);
        this.saveProgress();
      }
      return;
    }
    // Remove mode, not holding: outline whatever you're looking at
    Y.markMany(removeMode && a && a.item >= 0 ? [a.item] : [], null);
  }

  /** What ⌘Z can take back: pieces built and knocked down, and the seeds that changed hands. */
  private yardKeyAt = -1;
  /** The piece you put away with X (X again brings it back). */
  private yardStash: YardPiece | null = null;
  private yardUndo: { added: YardPiece[]; removed: YardPiece[]; seeds: number; what: string }[] = [];

  private pushYardUndo(u: { added: YardPiece[]; removed: YardPiece[]; seeds: number; what: string }): void {
    this.yardUndo.push(u);
    if (this.yardUndo.length > 50) this.yardUndo.shift();
  }

  /** ⌘Z / Ctrl+Z: undo the last thing you did in the Build Yard (seeds back, or paid back). */
  private undoYard(): void {
    const Y = this.yard;
    if (!Y || !this.inTree) return;
    const u = this.yardUndo.pop();
    if (!u) { this.hud.toast('↩️ Nothing to undo.'); return; }
    for (const p of u.added) { const i = Y.indexOf(p); if (i >= 0) Y.remove(i); }
    for (const p of u.removed) if (Y.count < MAX_PIECES) Y.add(p);
    // Built something: seeds back. Knocked something down: the refund goes back
    this.player.hoard = Math.max(0, this.player.hoard + u.seeds);
    this.world.home.setStash(this.player.hoard);
    Y.markMany([], null);
    audio.play('click', { pitch: 0.9 });
    this.hud.toast(`↩️ Undid ${u.what} (${u.seeds >= 0 ? '+' : '−'}🌻${Math.abs(u.seeds)})`);
    this.saveProgress();
  }

  /** H while building: match the height of the piece you're looking at (H on the ground: back down). */
  private yardLevel(): void {
    const Y = this.yard, tool = this.yardTool;
    if (!Y || !tool) return;
    const a = Y.aim(this.camera.position, this.camera.getWorldDirection(new THREE.Vector3()));
    const i = a?.item ?? -1;
    if (i < 0) {
      tool.level = null;
      this.hud.toast('📏 Back to building on the ground.');
    } else {
      const top = Math.round(Y.topOf(i) * 100) / 100;
      tool.level = top;
      if (tool.mode === 'remove' && tool.piece) tool.mode = 'place';
      const p = Y.piece(i);
      this.hud.toast(`📏 Building ${top} m up (the top of that ${p ? pieceName(p) : 'piece'}). Floors will float there. H on the ground to go back down.`);
    }
    audio.play('click', { pitch: 1.4 });
  }

  /** ⌘C / Ctrl+C on something you built: pick up a copy of it (same size, pattern and turn) to place more. */
  private copyYardPiece(): void {
    const Y = this.yard;
    if (!Y || !this.inTree || !Y.near(this.player.pos, 12)) return;
    const a = Y.aim(this.camera.position, this.camera.getWorldDirection(new THREE.Vector3()));
    const p = a && a.item >= 0 ? Y.piece(a.item) : null;
    if (!p) { this.hud.toast('📋 Look at something you built, then ⌘C (Ctrl+C) to copy it.'); return; }
    this.yardTool = { mode: 'place', piece: { ...p, x: 0, y: 0, z: 0 }, status: '' };
    Y.markMany([], null);
    audio.play('click', { pitch: 1.6 });
    this.hud.toast(`📋 Copied: ${pieceName(p)} (🌻${pieceCost(p)} each). Click to place copies · hold to resize · RMB done`);
  }

  /** Placing or removing yard pieces with the crosshair. */
  private tickYard(e: typeof this.edges, inp: InputFrame): void {
    const Y = this.yard, tool = this.yardTool!;
    this.prevFireHeld = inp.fireHeld; // so letting go of the tool doesn't fire your weapon
    if (!Y || !this.inTree) { this.endYardTool(); return; }
    // X: put the building piece away (empty paws), X again gets it back
    if (e.decoy) {
      this.yardStash = tool.mode === 'place' && tool.piece ? { ...tool.piece } : null;
      this.yardTool = null;
      tool.drag = null;
      Y.showGhost(null, false);
      Y.markMany([], null);
      Y.mark(-1);
      audio.play('click', { pitch: 1.1 });
      this.hud.toast(this.yardStash ? '🫳 Put it away. Press X again to get it back.' : '🫳 Done removing.');
      return;
    }
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    let a = Y.near(this.player.pos, 12) ? Y.aim(this.camera.position, dir) : null;
    // Height set with H: aim at that level in mid-air (so a floor can go up on top of your walls)
    if (tool.level != null && tool.mode === 'place' && Y.near(this.player.pos, 12)) {
      const h = TREELANDS.y + tool.level, o = this.camera.position;
      const t = Math.abs(dir.y) > 1e-3 ? (h - o.y) / dir.y : -1;
      a = t > 0 && t < 24 ? { point: o.clone().addScaledVector(dir, t), base: h, item: -1 } : null;
    }
    if (tool.mode !== 'place') tool.drag = null;
    if (tool.mode === 'place' && tool.piece) {
      const piece = tool.piece;
      if (e.rot) { piece.r = (piece.r + 1) % 4; audio.play('click', { pitch: 1.1 }); }
      const sizable = piece.t !== 'furn';
      const build = (pc: YardPiece) => {
        const cost = pieceCost(pc);
        if (Y.count >= MAX_PIECES) this.hud.toast(`🔨 That's the most pieces the yard can hold (${MAX_PIECES}). Remove some first.`);
        else if (!this.spendSeeds(cost)) { this.hud.toast(`Not enough seeds: you need ${cost - this.seedsTotal()} more.`); audio.play('dry-fire', { pitch: 1.3 }); }
        else {
          Y.add(pc);
          // A doorway or window put into a wall cuts a hole in that wall (just where it goes)
          const cut = pc.t === 'wall' && pc.o && pc.o !== 'none' ? Y.cutFor(pc) : { removed: [], added: [] };
          if (cut.removed.length) this.hud.toast(pc.o === 'fake' ? '👻 Secret passage! That bit of wall is fake now: it looks solid, but you can walk right through it.' : `🚪 ${OPENINGS[pc.o!]?.name ?? 'Opening'} cut into the wall!`);
          this.pushYardUndo({ added: [pc, ...cut.added], removed: cut.removed, seeds: cost, what: `building a ${pieceName(pc)}` });
          audio.play('thud', { at: this.player.pos, pitch: 1.5, vol: 0.6 });
          this.saveProgress();
        }
      };
      // Press: start sizing (walls, floors, roofs) at the spot you're aiming at
      if (e.click && a && sizable && !tool.drag) {
        // Aiming at a wall with a wall piece: turn to line up with it (so a doorway slots right in)
      const hitWall = a.item >= 0 ? Y.piece(a.item) : null;
      if (piece.t === 'wall' && hitWall?.t === 'wall') piece.r = hitWall.r;
      const single = Y.place(piece, a);
        // (it starts at its normal size; if that doesn't quite fit here, still size it from this spot)
        const seed = single ?? { ...piece, x: Math.round((a.point.x - TREELANDS.x) * 2) / 2, y: Math.round((a.base - TREELANDS.y) * 100) / 100, z: Math.round((a.point.z - TREELANDS.z) * 2) / 2 };
        tool.drag = { a0: { point: a.point.clone(), base: a.base, item: a.item }, start: a.point.clone(), base: a.base, end: a.point.clone(), h: piece.h, look0: this.camera.getWorldDirection(new THREE.Vector3()).y, moved: false, single, seed, cur: single };
        audio.play('click', { pitch: 1.6 });
      }
      const D = tool.drag;
      if (D && inp.fireHeld) {
        // Holding: where you look along the ground sets the length (and width)...
        const o = this.camera.position;
        const tf = dir.y < -0.02 ? (D.base - o.y) / dir.y : -1;
        const onGround = tf > 0 && tf < 24;
        if (onGround) D.end.copy(o).addScaledVector(dir, tf);
        // ...and for a wall, looking UP sets how tall it is
        // (how high up you're looking, measured at the far end of the wall, whichever way you face it)
        // (it starts at its normal height: looking up above the ground makes it taller from there, back down shorter)
        if (piece.t === 'wall') D.h = Math.min(MAX_TALL, piece.h + Math.max(0, dir.y - Math.max(D.look0, -0.05)) * 12);
        // Stairs: look up to make them go higher, down to make them lower (they stay where you started)
        if (piece.t === 'stairs') {
          D.h = Math.min(MAX_TALL, Math.max(0.3, Math.round((piece.h + (dir.y - D.look0) * 8) * 10) / 10));
          if (!D.moved && Math.abs(D.h - piece.h) > 0.05) D.moved = true;
          D.cur = D.moved ? Y.place({ ...piece, h: D.h }, D.a0) : D.single;
        } else {
          if (!D.moved && (D.end.distanceTo(D.start) > 0.45 || Math.abs(D.h - piece.h) > 0.3)) D.moved = true;
          D.cur = D.moved ? Y.stretch(D.seed, D.end.x - D.start.x, D.end.z - D.start.z, D.h) : D.single;
        }
        const afford = !!D.cur && this.seedsTotal() >= pieceCost(D.cur);
        tool.status = !D.cur ? 'out' : !afford ? 'poor' : 'ok';
        Y.showGhost(D.cur, afford && Y.count < MAX_PIECES);
      } else if (D) {
        // Let go: build it
        tool.drag = null;
        if (D.cur) build(D.cur);
        else { this.hud.toast('🔨 That doesn\'t fit in the yard.'); audio.play('dry-fire', { pitch: 1.3 }); }
      } else {
        const placed = a ? Y.place(piece, a) : null;
        const cost = pieceCost(piece);
        const afford = this.seedsTotal() >= cost;
        tool.status = !a ? 'aim' : !placed ? 'out' : !afford ? 'poor' : 'ok';
        Y.showGhost(placed ?? (a ? { ...piece, x: a.point.x - TREELANDS.x, y: a.base - TREELANDS.y, z: a.point.z - TREELANDS.z } : null), !!placed && afford && Y.count < MAX_PIECES);
        // Stairs and furniture: just click to place
        if (e.click && placed && !sizable) build(placed);
      }
      Y.mark(-1);
    } else {
      // (removing, one piece or a whole dragged square of them, is in tickYardDelete)
      Y.showGhost(null, false);
    }
  }

  // ---------------- Riding along with a friend ----------------

  private startRide(id: string, kind: 'car' | 'plane'): void {
    const p = this.player;
    if (p.mode !== 'normal' || !this.remotes.vehicleOf(id)) return;
    if (this.scoped) this.setScoped(false);
    p.glider = false;
    p.grapple = null;
    this.hook = null;
    p.action = null;
    p.mode = 'ride';
    this.riding = { id, kind };
    this.stepRide(null);
    audio.play('squeak', { pitch: 1.5, vol: 0.6 });
    this.hud.toast(`${kind === 'car' ? '🧀' : '✈️'} Riding with ${this.remotes.nameOf(id)}! E, B or Space to hop out.`);
  }

  /** Sit in the friend's seat; hop out on E / B / Space, or if they leave their vehicle. */
  private stepRide(e: typeof this.edges | null): void {
    const p = this.player, r = this.riding;
    const v = r ? this.remotes.vehicleOf(r.id) : null;
    if (!r || !v || v.kind !== r.kind) {
      this.endRide(r ? `👋 ${this.remotes.nameOf(r.id)} got out, so you hopped out too.` : null);
      return;
    }
    p.body.pos.copy(v.seat);
    p.body.vel.set(0, 0, 0);
    p.body.grounded = true;
    p.yaw = v.yaw;
    if (e && (e.interact || e.ball || e.jump)) this.endRide(null);
  }

  private endRide(msg: string | null): void {
    const p = this.player, r = this.riding;
    this.riding = null;
    if (p.mode !== 'ride') return;
    p.mode = 'normal';
    // Step off to the side; jumping out of a plane up high opens your paraglider
    const side = new THREE.Vector3(-Math.cos(p.yaw), 0, Math.sin(p.yaw));
    const at = p.body.pos.clone().addScaledVector(side, r?.kind === 'plane' ? 1.6 : 1.0);
    const ground = this.world.groundAt(at.x, at.z);
    const high = at.y - ground > 4;
    p.teleport(at.setY(Math.max(at.y, ground) + 0.05), p.yaw);
    if (high) { p.glider = true; this.hud.toast('🪂 You jumped out! Paraglider open.'); }
    else if (msg) this.hud.toast(msg);
    else this.hud.toast('Hopped out!');
    audio.play('jump', { at: p.pos });
  }

  private openShift(kind: RoomType): void {
    if (!JOBS[kind]) return;
    this.enterMenu();
    this.arcade.openShift({
      seeds: () => this.seedsTotal(),
      owns: () => true,
      buy: () => ({ ok: false, msg: '' }),
      reward: (_id, n) => {
        this.player.hoard += n;
        this.world.home.setStash(this.player.hoard);
        this.saveProgress();
      },
    }, kind);
  }

  /** Mouse look speed (1 = normal), saved. */
  private lookSpeed = Math.max(0.25, Math.min(3, Number(localStorage.getItem('hamster-sim/look-speed')) || 1));

  private setLookSpeed(v: number): void {
    this.lookSpeed = Math.max(0.25, Math.min(3, v));
    this.rig.lookSpeed = this.lookSpeed;
    localStorage.setItem('hamster-sim/look-speed', String(this.lookSpeed));
  }

  /** 📊 For the PC's My Stats app. */
  private pcStats(): [string, string][] {
    const read = (k: string) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') as Record<string, unknown> | null; } catch { return null; } };
    const obby = read('hamster-sim/obby') as { best?: number; wins?: number } | null;
    const arcade = (read('hamster-sim/arcade/v1') ?? {}) as Record<string, number>;
    const topGame = Object.entries(arcade).sort((a, b) => b[1] - a[1])[0];
    return [
      ['🌻 Seeds in your stash', String(Math.floor(this.player.hoard))],
      ['🐹 Name', this.appearance.name],
      ['🏠 Treehouse rooms', String(this.treehouse.rooms.length)],
      ['🔨 Pieces built in the yard', String(this.yard?.count ?? 0)],
      ['👗 Closet things owned', `${CLOSET.filter((c) => ownsWearable(c.id)).length} / ${CLOSET.length}`],
      ['🏁 Obby', obby?.wins ? `${obby.wins} finished · best ${Number(obby.best).toFixed(1)} s` : 'not finished yet'],
      ['🕹️ Arcade games owned', String(Object.keys(GAMES).filter((id) => GAMES[id].price === 0 || this.treehouse.games.includes(id)).length)],
      ['🏅 Best arcade score', topGame ? `${topGame[1]} (${GAMES[topGame[0]]?.name ?? topGame[0]})` : '—'],
    ];
  }

  private openArcade(start?: string): void {
    this.enterMenu();
    const st = this.treehouse;
    this.arcade.open({
      seeds: () => this.seedsTotal(),
      owns: (id) => GAMES[id]?.price === 0 || st.games.includes(id),
      buy: (id) => {
        const g = GAMES[id];
        if (!g) return { ok: false, msg: '?' };
        if (!this.spendSeeds(g.price)) return { ok: false, msg: `Not enough seeds: you need ${g.price - this.seedsTotal()} more.` };
        st.games.push(id);
        this.saveProgress();
        return { ok: true, msg: `${g.icon} ${g.name} installed! Click ▶ Play.` };
      },
      reward: (_id, n) => {
        this.player.hoard += n;
        this.world.home.setStash(this.player.hoard);
        this.saveProgress();
      },
    }, start);
  }

  // ---------------- Heaven ----------------

  /** Knocked out: wake up at the start of the heaven course. */
  private enterHeaven(): void {
    const p = this.player;
    if (this.under) {
      this.under = null;
      this.world.sky.underground = false;
    }
    if (this.inCave) this.leaveCaveState();
    if (!this.heaven) {
      this.heaven = new Heaven(this.scene);
      for (const c of this.heaven.colliders) this.world.dynamicColliders.push(c);
    }
    this.heaven.enter();
    this.world.sky.heaven = true;
    this.arsenal.equipped = null;
    p.glider = false;
    p.grapple = null;
    this.hook = null;
    p.dandelion = null;
    this.hp = BALL.hamsterHealth;
    this.toHeavenSpot(this.heaven.start);
    audio.play('angel', { pitch: 0.75 });
    audio.play('revive', { pitch: 0.8, vol: 0.6 });
    this.hud.banner('#ffd35a', '👼 HEAVEN', 'Run to the golden gate to come back to life. Don\'t let the angels catch you!');
  }

  private toHeavenSpot(at: THREE.Vector3): void {
    const h = this.heaven!;
    const p = this.player;
    p.teleport(at.clone().add(new THREE.Vector3(0, 0.05, 0)), h.startYaw);
    p.body.vel.set(0, 0, 0);
    this.rig.yaw = h.startYaw;
    this.rig.snap();
  }

  private tickHeaven(): void {
    const h = this.heaven!;
    const p = this.player;
    switch (h.update(STEP, p.pos)) {
      case 'caught':
        this.combat.vfx.burst(p.pos.clone().add(new THREE.Vector3(0, 0.3, 0)), new THREE.Color(1, 0.9, 0.5), 1);
        audio.play('angel', { at: p.pos, pitch: 0.6, vol: 1.4 });
        audio.play('teleport-out', { at: p.pos, pitch: 0.7, vol: 0.6 });
        this.hud.toast('👼 An angel caught you! Back you go…');
        this.toHeavenSpot(h.respawn);
        h.resetAngels();
        this.shake = 0.3;
        break;
      case 'fell':
        this.hud.toast('☁️ You fell through the clouds! Try again.');
        this.toHeavenSpot(h.respawn);
        h.resetAngels();
        break;
      case 'checkpoint':
        audio.play('chime', { at: p.pos });
        audio.play('twinkle', { at: p.pos, vol: 2 });
        this.hud.toast('✨ Checkpoint! If you get caught now, you start from here.');
        break;
      case 'gate':
        this.exitHeaven();
        break;
    }
  }

  private exitHeaven(): void {
    const h = this.heaven!;
    const p = this.player;
    h.exit();
    this.world.sky.heaven = false;
    this.hp = BALL.hamsterHealth;
    this.sinceHurt = 99;
    p.teleport(this.world.spawnPoint, this.world.home.spawnYaw);
    p.body.vel.set(0, 0, 0);
    this.world.chunks.primeAround(this.world.spawnPoint, 1);
    this.rig.yaw = this.world.home.spawnYaw;
    this.rig.snap();
    audio.play('revive', { at: p.pos, vol: 1.2 });
    this.hud.banner('#ffd35a', '✨ SECOND CHANCE', 'You made it through the golden gate. Welcome back!');
  }

  // ---------------- Teleport flag ----------------

  /** Why you can't teleport right now because you're in a fight, or null if you can. */
  private battleReason(): string | null {
    const p = this.player.pos;
    if (this.sinceHurt < 5) return 'you just got hit';
    if (this.dark?.alive) return 'the Dark Rat has you trapped in his arena';
    const near = (q: THREE.Vector3, r: number) => Math.hypot(q.x - p.x, q.z - p.z) < r;
    const hostile = ['alert', 'chase', 'attack', 'windup', 'charge'];
    if (this.raiders.targets.some((r) => r.alive && hostile.includes(r.state) && near(r.pos, 30))) return 'raiders are after you';
    if (this.creatures.huntingRat) return 'a rat is hunting you';
    if (this.sinceShot < 3 && this.raiders.targets.some((r) => r.alive && near(r.pos, 25))) return "you're mid-fight";
    return null;
  }

  /** P: plant (or move) the flag where you stand. */
  private plantFlag(announce = true): boolean {
    const p = this.player;
    if (this.under || this.inCave) { if (announce) this.hud.toast("🚩 The flag won't stand up underground. Plant it above ground."); return false; }
    if (this.inHeaven) { if (announce) this.hud.toast('👼 Flags won\'t stick in clouds.'); return false; }
    if (this.offMap) { if (announce) this.hud.toast('🚩 Plant your flag back home. Here, T takes you home.'); return false; }
    if (p.mode !== 'normal') { if (announce) this.hud.toast('🚩 Hop out first to plant your flag.'); return false; }
    const at = new THREE.Vector3(p.pos.x, Math.max(p.pos.y, this.world.groundAt(p.pos.x, p.pos.z)), p.pos.z);
    // Stand it a little to your side so you don't spawn inside the pole
    at.x += Math.cos(p.yaw) * 0.6;
    at.z -= Math.sin(p.yaw) * 0.6;
    at.y = Math.max(this.world.groundAt(at.x, at.z), p.body.grounded ? p.pos.y : this.world.groundAt(at.x, at.z));
    this.flag.plant(at, p.yaw);
    this.flagReturn.copy(p.pos);
    this.combat.vfx.burst(at.clone().add(new THREE.Vector3(0, 0.4, 0)), new THREE.Color(0.3, 0.85, 1), 0.6);
    audio.play('flag', { at });
    if (announce) this.hud.toast('🚩 Flag planted! From home, press T to teleport back here.');
    this.saveProgress();
    return true;
  }

  /** Where T at home drops you: where you stood when you planted the flag. */
  private readonly flagReturn = new THREE.Vector3();

  /** T: away from home → warp home. At home → warp to your flag. (Only P ever moves the flag.) */
  private useTeleport(): void {
    const p = this.player;
    if (this.inHeaven) { this.hud.toast('👼 No shortcuts out of heaven! Run to the golden gate.'); return; }
    if (this.inTree) { this.leaveTreelands(); return; }
    if (this.arena) { this.endArena('quit'); return; }
    if (this.deep) { this.leaveDeep(true, '🏠 You got out of the Backrooms. The portal by your spawn takes you back in.'); return; }
    if (this.inWoods) { this.leaveWoods(); return; }
    if (this.pvp) { this.endPvp(true); return; }
    if (p.mode === 'ball') { this.hud.toast('🌀 Hop out of the Battle Ball (B) to teleport.'); return; }
    if (p.mode !== 'normal') { this.hud.toast("🌀 Can't teleport right now."); return; }
    const why = this.battleReason();
    if (why) {
      this.hud.toast(`⚔️ Can't teleport during a battle: ${why}!`);
      audio.play('click', { at: p.pos });
      return;
    }
    const home = this.world.spawnPoint;
    const atHome = !this.under && !this.inCave && (this.world.home.isInside(p.pos) || Math.hypot(p.pos.x - home.x, p.pos.z - home.z) < 10);
    if (atHome) {
      if (!this.flag.planted) { this.hud.toast('🚩 No flag yet. Press P out in the world to plant one.'); return; }
      const dest = this.flagReturn.lengthSq() > 0 ? this.flagReturn.clone() : this.flag.pos.clone().add(new THREE.Vector3(0.6, 0, 0));
      if (Math.hypot(dest.x - this.flag.pos.x, dest.z - this.flag.pos.z) > 3) dest.copy(this.flag.pos).add(new THREE.Vector3(0.6, 0, 0));
      dest.y = Math.max(dest.y, this.world.groundAt(dest.x, dest.z));
      this.warp(dest, p.yaw);
      this.hud.toast('🚩 Whoosh! Back at your flag.');
    } else {
      // Only P places the flag; T just takes you home
      if (this.under) this.exitTunnel();
      if (this.inCave) this.leaveCaveState();
      this.warp(home.clone(), this.world.home.spawnYaw);
      this.hud.toast(this.flag.planted ? '🏠 Home! Press T again to warp to your flag.' : '🏠 Home! Plant a flag with P to have somewhere to warp back to.');
    }
  }

  private warp(dest: THREE.Vector3, yaw: number): void {
    const p = this.player;
    const from = p.pos.clone();
    this.combat.vfx.burst(from.clone().add(new THREE.Vector3(0, 0.3, 0)), new THREE.Color(0.3, 0.85, 1), 0.9);
    this.combat.vfx.poof(from.clone().add(new THREE.Vector3(0, 0.2, 0)), 0.5);
    audio.play('teleport-out', { at: from });
    this.world.chunks.primeAround(dest, 1);
    p.teleport(dest, yaw);
    p.body.vel.set(0, 0, 0);
    p.knock = 0;
    p.grapple = null;
    p.glider = false;
    this.hook = null;
    this.lockOn = null;
    this.rig.yaw = yaw;
    this.rig.snap();
    this.combat.vfx.burst(dest.clone().add(new THREE.Vector3(0, 0.3, 0)), new THREE.Color(0.3, 0.85, 1), 0.9);
    audio.play('teleport-in', { at: dest });
  }

  private homeTarget(): { x: number; z: number } {
    if (this.heaven?.active) return { x: this.heaven.gate.x, z: this.heaven.gate.z };
    if (this.under) return { x: this.under.net.entry.x, z: this.under.net.entry.z };
    if (this.inCave) return { x: this.world.caverns.exitSpot.x, z: this.world.caverns.exitSpot.z };
    if (inShadowlands(this.player.pos.z) && this.shadow.backRift) return { x: this.shadow.backRift.pos.x, z: this.shadow.backRift.pos.z };
    if (inDungeon(this.player.pos.x, this.player.pos.z)) return { x: this.level3.stairsUp.x, z: this.level3.stairsUp.z };
    if (inIsland(this.player.pos.z)) {
      // On Rat Island, "home" is your way home: the plane
      const pl = this.plane;
      const at = pl.state !== 'wreck' && inIsland(pl.pos.z) ? pl.pos : this.level3.islandPlane.pos;
      return { x: at.x, z: at.z };
    }
    const z = this.world.zones.find((zone) => zone.kind === 'house');
    return z ? { x: z.x + 3.5, z: z.z } : { x: this.world.terrain.homeX, z: this.world.terrain.homeZ };
  }

  private saveProgress(): void {
    // In multiplayer you play with the lowest player's boss save, but your own is never lowered
    const b = this.bossReal ? Game.mergeBoss(this.bossReal, this.ownBoss()) : this.ownBoss();
    writeSave({
      hoard: this.player.hoard, wheelDistance: this.player.wheelDistance, journal: this.journal.ids, trinkets: [...this.trinkets],
      balls: [...this.ownedBalls], ball: this.ball.variant, weapons: Object.fromEntries(this.arsenal.ammo), golden: [...this.golden],
      upgrades: this.upgrades.toJSON(),
      ratsKilled: this.ratsKilled, campsCleared: b.campsCleared, armiesBeaten: b.armiesBeaten, nextArmyAt: b.nextArmyAt,
      flag: this.flag.planted ? [this.flag.pos.x, this.flag.pos.y, this.flag.pos.z] : undefined,
      caveGear: [...this.caveGear], hearts: this.hearts, glowsticks: this.glowsticks, darkBeaten: b.darkBeaten,
      islandVisited: b.islandVisited, throneFound: b.throneFound, throneKingBeaten: b.throneKingBeaten, backroomsBeaten: b.backroomsBeaten, castleKey: b.castleKey, dungeonOpen: b.dungeonOpen,
      treehouse: this.treehouse,
    });
  }

  get debug() {
    return { player: this.player, stats: this.stats, net: this.net, world: this.world, rig: this.rig, creatures: this.creatures, journal: this.journal, ball: this.ball, combat: this.combat, audio, arsenal: this.arsenal, pickups: this.pickups };
  }
}
