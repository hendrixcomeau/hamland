import * as THREE from 'three';
import { level3Exclusions } from './RatIsland';
import { CONFIG } from '../game/config';
import type { Collider, PhysicsWorld } from '../game/Physics';
import { waterNormalTexture } from '../render/textures';
import { ChunkManager, type Interactable } from './ChunkManager';
import { glowcapMaterial } from './Props';
import { Home, type WheelInfo, type Zone } from './Home';
import { worldUniforms } from './materials';
import { SkySystem } from './SkySystem';
import { Underground, UNDER_X } from './Underground';
import { Caverns, CAVE_MIN_X } from './Caverns';
import { Terrain } from './Terrain';

export type { Zone, ZoneKind } from './Home';
export type { Interactable, InteractKind } from './ChunkManager';

/** Facade over everything in the environment. Game code talks only to this. */
export class World implements PhysicsWorld {
  readonly terrain: Terrain;
  readonly chunks: ChunkManager;
  readonly home: Home;
  readonly sky: SkySystem;
  readonly underground: Underground;
  readonly caverns: Caverns;
  private readonly water: THREE.Mesh;
  private readonly waterMat: THREE.MeshPhysicalMaterial;
  private readonly colliderScratch: Collider[] = [];
  /** Interactables used up this session (picked dandelion clocks). */
  private readonly consumed = new Set<string>();
  private readonly puffs: { obj: THREE.Object3D; base: number; t: number }[] = [];
  private readonly holes: THREE.Group[] = [];
  private readonly holeMats = {
    pit: new THREE.MeshStandardMaterial({ color: 0x1e150d, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }),
    mound: new THREE.MeshStandardMaterial({ color: 0x5c4431, roughness: 1 }),
  };
  /** Seconds since start — interactable cooldowns are stored as absolute times. */
  now = 0;
  private readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, readonly seed: number = CONFIG.world.seed) {
    this.scene = scene;
    this.terrain = new Terrain(seed);
    this.underground = new Underground(scene, this.terrain, seed);
    this.caverns = new Caverns(scene, seed);
    // The sealed underground region: tunnels, and past CAVE_MIN_X the Deep Caverns
    const tunnelFloor = this.terrain.under!;
    this.terrain.under = (x, z) => (x > CAVE_MIN_X ? this.caverns.floorAt(x, z) : tunnelFloor(x, z));
    this.chunks = new ChunkManager(scene, this.terrain, seed);
    this.chunks.isConsumed = (id) => this.consumed.has(id);
    this.home = new Home(scene, this.terrain);
    this.chunks.exclusions.push({ x: this.terrain.homeX, z: this.terrain.homeZ, r: 13 }, ...level3Exclusions());
    this.sky = new SkySystem(scene, renderer, (x, z) => this.terrain.heightAt(x, z));

    // One large water sheet at a fixed level that follows the player; terrain hides it where dry.
    const n1 = waterNormalTexture().clone();
    const n2 = waterNormalTexture().clone();
    n1.repeat.set(60, 60); n2.repeat.set(37, 37);
    n1.needsUpdate = n2.needsUpdate = true;
    this.waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x1f4a4f, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.82,
      normalMap: n1, normalScale: new THREE.Vector2(0.35, 0.35),
      clearcoat: 1, clearcoatRoughness: 0.03, clearcoatNormalMap: n2, clearcoatNormalScale: new THREE.Vector2(0.25, 0.25),
    });
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(480, 480), this.waterMat);
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.y = this.terrain.waterLevel;
    this.water.receiveShadow = true;
    scene.add(this.water);
  }

  get zones(): Zone[] {
    return this.home.zones;
  }

  get wheel(): WheelInfo {
    return this.home.wheel;
  }

  get spawnPoint(): THREE.Vector3 {
    return this.home.spawn;
  }

  /** Built areas off the map (Rat Arena, the Deep Forest): flat floors instead of terrain. */
  readonly flatZones: { x0: number; x1: number; z0: number; z1: number; y: number }[] = [];
  /** Extra collider lookups (big built areas keep their own spatial grid). */
  readonly colliderSources: ((x: number, z: number, out: Collider[]) => void)[] = [];

  /** The flat built floor here, if any. */
  flatAt(x: number, z: number): number | null {
    for (const f of this.flatZones) if (x > f.x0 && x < f.x1 && z > f.z0 && z < f.z1) return f.y;
    return null;
  }

  // ---- PhysicsWorld ----
  groundAt(x: number, z: number): number {
    if (x < -13000) { const f = this.flatAt(x, z); if (f !== null) return f; }
    return this.terrain.heightAt(x, z);
  }

  isBlocked(x: number, z: number, y?: number): boolean {
    if (x > CAVE_MIN_X) return this.caverns.blocked(x, z);
    if (x > UNDER_X) return !this.underground.inside(x, z);
    if (x < -6000) return false; // heaven: walking on clouds, whatever is below
    if (y !== undefined && y > this.terrain.waterLevel + 0.35) return false; // flying over water
    return this.terrain.waterDepth(x, z) > 0.32;
  }

  /** Small movable/breakable things (loot crates, chests, soda cans). Cylinders only. */
  readonly dynamicColliders: Collider[] = [];

  collidersNear(x: number, z: number): Collider[] {
    const out = this.colliderScratch;
    out.length = 0;
    if (x > CAVE_MIN_X) {
      for (const c of this.dynamicColliders) if (near(c, x, z)) out.push(c);
      return this.caverns.collidersNear(x, z, out);
    }
    for (const c of this.home.colliders) out.push(c);
    for (const c of this.dynamicColliders) if (near(c, x, z)) out.push(c);
    if (x < -13000) for (const src of this.colliderSources) src(x, z, out);
    return this.chunks.collidersNear(x, z, out);
  }

  cameraBlockers(p: THREE.Vector3, includeHome: boolean): THREE.Object3D[] {
    if (p.x > CAVE_MIN_X) return this.caverns.blockers(p);
    if (p.x > UNDER_X) return this.underground.blockers(p);
    const out: THREE.Object3D[] = [...this.home.blockers, ...this.extraBlockers];
    if (includeHome) out.push(...this.home.logBlockers);
    return this.chunks.blockersNear(p.x, p.z, out);
  }

  interactablesNear(p: THREE.Vector3, r: number): Interactable[] {
    return this.chunks.interactablesNear(p.x, p.z, []).filter((it) => !this.consumed.has(it.id) && Math.hypot(it.pos.x - p.x, it.pos.z - p.z) < r);
  }

  findInteractable(id: string): Interactable | undefined {
    const [cx, cz] = id.split(':')[0].split(',').map(Number);
    return this.chunks.interactablesNear(cx * 32 + 16, cz * 32 + 16, []).find((it) => it.id === id);
  }

  consume(it: Interactable): void {
    this.consumed.add(it.id);
    it.object.visible = false;
  }

  /** Squash-and-stretch a puffball when it's bounced on. */
  puff(it: Interactable): void {
    this.puffs.push({ obj: it.object, base: it.object.scale.x, t: 0 });
  }

  /** Can the hamster dig here? Returns a reason string if not. */
  digBlocker(p: THREE.Vector3): string | null {
    if (this.terrain.waterDepth(p.x, p.z) > -0.1) return 'Too wet to dig here.';
    if (Math.abs(p.y - this.groundAt(p.x, p.z)) > 0.1) return 'Need solid ground to dig.';
    if (this.home.isInside(p)) return "Don't dig up your own nest!";
    if (this.holes.some((h) => Math.hypot(h.position.x - p.x, h.position.z - p.z) < 1.5)) return 'Already dug here.';
    return null;
  }

  addDigHole(p: THREE.Vector3): void {
    const g = new THREE.Group();
    const pit = new THREE.Mesh(new THREE.CircleGeometry(0.2, 20), this.holeMats.pit);
    pit.rotation.x = -Math.PI / 2;
    pit.position.y = 0.012;
    const mound = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.07, 8, 24), this.holeMats.mound);
    mound.rotation.x = -Math.PI / 2;
    mound.scale.z = 0.45;
    mound.position.y = 0.01;
    mound.castShadow = mound.receiveShadow = true;
    g.add(pit, mound);
    g.position.set(p.x, this.groundAt(p.x, p.z), p.z);
    this.scene.add(g);
    this.holes.push(g);
    if (this.holes.length > 40) {
      const old = this.holes.shift()!;
      old.removeFromParent();
      old.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose());
    }
  }

  /** Is there drinkable water just in front of the hamster? */
  waterAhead(p: THREE.Vector3, yaw: number): boolean {
    for (const d of [0.35, 0.6]) {
      const x = p.x + Math.sin(yaw) * d, z = p.z + Math.cos(yaw) * d;
      if (this.terrain.waterDepth(x, z) > 0.02 && Math.abs(p.y - this.terrain.waterLevel) < 0.6) return true;
    }
    return false;
  }

  /**
   * Pick a spot for a collectible near `center`. Prefers the ground under sunflowers,
   * otherwise any dry spot in a ring around the player. Returns null if unlucky.
   */
  randomSpawnNear(center: THREE.Vector3, minR: number, maxR: number, rng = Math.random): { pos: THREE.Vector3; nearSunflower: boolean } | null {
    const flowers = this.chunks.sunflowersNear(center.x, center.z, maxR);
    for (let attempt = 0; attempt < 12; attempt++) {
      let x: number, z: number, near = false;
      if (flowers.length && rng() < 0.6) {
        const f = flowers[Math.floor(rng() * flowers.length)];
        const a = rng() * Math.PI * 2, r = 0.6 + rng() * 3.5;
        x = f.x + Math.cos(a) * r; z = f.z + Math.sin(a) * r;
        near = true;
      } else {
        const a = rng() * Math.PI * 2, r = minR + rng() * (maxR - minR);
        x = center.x + Math.cos(a) * r; z = center.z + Math.sin(a) * r;
      }
      if (x > UNDER_X && !this.underground.inside(x, z)) continue;
      if (!this.chunks.isLoaded(x, z)) continue;
      const y = this.terrain.heightAt(x, z);
      if (y < this.terrain.waterLevel + 0.1) continue;
      const blocked = this.collidersNear(x, z).some((c) => {
        if (c.minY > y + 0.3 || c.maxY < y) return false;
        return c.kind === 'cyl' ? Math.hypot(x - c.x, z - c.z) < c.r + 0.15 : x > c.minX - 0.15 && x < c.maxX + 0.15 && z > c.minZ - 0.15 && z < c.maxZ + 0.15;
      });
      if (!blocked) return { pos: new THREE.Vector3(x, y, z), nearSunflower: near };
    }
    return null;
  }

  /** Extra camera blockers (landmarks like the lookout stump). */
  readonly extraBlockers: THREE.Object3D[] = [];

  update(dt: number, focus: THREE.Vector3, camera: THREE.Camera, renderer: THREE.WebGLRenderer, playerInside: boolean, streamFocus: THREE.Vector3 = focus): void {
    this.now += dt;
    worldUniforms.uTime.value += dt;
    worldUniforms.uPlayer.value.copy(focus);
    this.chunks.update(streamFocus);
    this.underground.update(dt);
    this.caverns.update(dt);
    this.home.update(dt, playerInside);
    this.sky.update(dt, focus, camera, renderer);
    worldUniforms.uSunDir.value.copy(this.sky.sunDirection);
    worldUniforms.uSunColor.value.copy(this.sky.sun.color).multiplyScalar(this.sky.light);
    glowcapMaterial.emissiveIntensity = 0.15 + (1 - this.sky.light) * 2.4;
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.t += dt;
      const k = Math.min(1, p.t / 0.5);
      const squash = Math.sin(k * Math.PI) * (1 - k) * 0.6;
      p.obj.scale.set(p.base * (1 + squash * 0.4), p.base * (1 - squash), p.base * (1 + squash * 0.4));
      if (k >= 1) this.puffs.splice(i, 1);
    }

    // Keep the water sheet under the player, snapped so its texture doesn't swim.
    const snap = 480 / 60 * 8;
    this.water.position.x = Math.round(focus.x / snap) * snap;
    this.water.position.z = Math.round(focus.z / snap) * snap;
    const t = worldUniforms.uTime.value;
    this.waterMat.normalMap!.offset.set(t * 0.004, t * 0.002);
    this.waterMat.clearcoatNormalMap!.offset.set(-t * 0.003, t * 0.005);
  }
}

/** Dynamic collider within 8 units of (x, z)? (cylinders: bosses, chests…; boxes: built crates) */
function near(c: Collider, x: number, z: number): boolean {
  if (c.kind === 'cyl') return Math.abs(c.x - x) < 8 && Math.abs(c.z - z) < 8;
  return c.minX < x + 8 && c.maxX > x - 8 && c.minZ < z + 8 && c.maxZ > z - 8;
}
