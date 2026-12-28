import * as THREE from 'three';
import { glowTexture } from '../combat/WeaponPickups';
import { cyl, type Collider } from '../game/Physics';
import { mulberry32 } from '../util/noise';

/**
 * The Shadowlands: a whole new stretch of land that opens up once the King Rat
 * falls. A rift tears open near the burrow; step through and you're in a dim
 * violet country of ash, black glass and purple crystals, with the Dark Rat's
 * arena of obsidian spires waiting in the middle.
 *
 * It's real streamed terrain (same chunk system as home), so it goes on as far as
 * you care to explore, with its own rat camps. The region is everything with
 * z > SHADOW_MIN_Z.
 */
export const SHADOW_MIN_Z = 30000;
/** Where you arrive through the rift. */
export const SHADOW_ARRIVAL = new THREE.Vector2(0, 40000);
/** The Dark Rat's arena. */
export const SHADOW_ARENA = new THREE.Vector2(0, 40085);
export const ARENA_R = 30;

export const inShadowlands = (z: number): boolean => z > SHADOW_MIN_Z;
/** Keep random rat camps out of the arrival clearing and the arena. */
export const shadowCampFree = (x: number, z: number): boolean =>
  !inShadowlands(z) || (Math.hypot(x - SHADOW_ARRIVAL.x, z - SHADOW_ARRIVAL.y) > 45 && Math.hypot(x - SHADOW_ARENA.x, z - SHADOW_ARENA.y) > ARENA_R + 30);

/** 0..1 flattening for the arrival clearing and the arena floor. */
export function shadowFlat(x: number, z: number): { k: number; h: number } {
  const da = Math.hypot(x - SHADOW_ARRIVAL.x, z - SHADOW_ARRIVAL.y);
  const db = Math.hypot(x - SHADOW_ARENA.x, z - SHADOW_ARENA.y);
  const ka = 1 - THREE.MathUtils.smoothstep(da, 12, 26);
  const kb = 1 - THREE.MathUtils.smoothstep(db, ARENA_R + 2, ARENA_R + 16);
  // The path between them
  const onPath = Math.abs(x - SHADOW_ARRIVAL.x) < 7 && z > SHADOW_ARRIVAL.y && z < SHADOW_ARENA.y ? 1 - THREE.MathUtils.smoothstep(Math.abs(x), 3, 7) : 0;
  return { k: Math.max(ka, kb, onPath * 0.85), h: 3.2 };
}

interface Rift { group: THREE.Group; mat: THREE.ShaderMaterial; pos: THREE.Vector3; light: THREE.PointLight }

export class Shadowlands {
  readonly root = new THREE.Group();
  built = false;
  homeRift: Rift | null = null;
  backRift: Rift | null = null;
  readonly colliders: Collider[] = [];
  private t = 0;
  private readonly flames: { s: THREE.Sprite; base: number; ph: number }[] = [];
  private readonly motes: THREE.Points;
  private readonly motesBase: Float32Array;

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
    // Drifting violet ash, following the player while they're in the Shadowlands
    const n = 500;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 60;
      pos[i * 3 + 1] = Math.random() * 14;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 60;
    }
    this.motesBase = pos.slice();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.motes = new THREE.Points(g, new THREE.PointsMaterial({ map: glowTexture(), color: new THREE.Color(1.4, 0.6, 2.4), size: 0.22, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.motes.frustumCulled = false;
    this.motes.visible = false;
    scene.add(this.motes);
  }

  /** The rift beside the burrow (appears once the King Rat is beaten). */
  openHomeRift(at: THREE.Vector3, yaw: number): Collider[] {
    if (this.homeRift) return [];
    this.homeRift = makeRift(at, yaw);
    this.root.add(this.homeRift.group);
    const cols = riftColliders(at, yaw);
    this.colliders.push(...cols);
    return cols;
  }

  riftNear(p: THREE.Vector3): 'enter' | 'exit' | null {
    for (const [r, act] of [[this.homeRift, 'enter'], [this.backRift, 'exit']] as const) {
      if (r && Math.hypot(p.x - r.pos.x, p.z - r.pos.z) < 1.6 && Math.abs(p.y - r.pos.y) < 2.5) return act;
    }
    return null;
  }

  /** Build the arrival rift and the arena (once). Returns new colliders. */
  build(groundAt: (x: number, z: number) => number): Collider[] {
    if (this.built) return [];
    this.built = true;
    const out: Collider[] = [];
    const ax = SHADOW_ARRIVAL.x, az = SHADOW_ARRIVAL.y;
    const back = new THREE.Vector3(ax, groundAt(ax, az - 3), az - 3);
    this.backRift = makeRift(back, 0);
    this.root.add(this.backRift.group);
    out.push(...riftColliders(back, 0));

    const rng = mulberry32(0x5a0d);
    const obsidian = new THREE.MeshStandardMaterial({ color: 0x120c1a, roughness: 0.38, metalness: 0.3, flatShading: true });
    const vein = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.5, 3) });
    const crystalMat = new THREE.MeshStandardMaterial({ color: 0x5a2a9a, emissive: 0x8a3aff, emissiveIntensity: 1.6, roughness: 0.4, metalness: 0.1, flatShading: true });
    const ash = new THREE.MeshStandardMaterial({ color: 0x2a2230, roughness: 0.95, flatShading: true });
    const deadWood = new THREE.MeshStandardMaterial({ color: 0x241c22, roughness: 0.9 });

    // --- The arena: a ring of tall obsidian spires with glowing veins ---
    const cx = SHADOW_ARENA.x, cz = SHADOW_ARENA.y;
    const N = 14;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      if (Math.abs(Math.atan2(Math.sin(a + Math.PI / 2), Math.cos(a + Math.PI / 2))) < 0.3) continue; // gap facing the path in
      const r = ARENA_R + 1 + rng() * 2;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      const y = groundAt(x, z);
      const h = 7 + rng() * 6, w = 1.1 + rng() * 0.6;
      const spire = new THREE.Mesh(new THREE.ConeGeometry(w, h, 6, 3), obsidian);
      spire.position.set(x, y + h / 2 - 0.3, z);
      spire.rotation.set((rng() - 0.5) * 0.15, rng() * 6, (rng() - 0.5) * 0.15);
      spire.castShadow = true;
      this.root.add(spire);
      const v = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.09, h * 0.7, 5), vein);
      v.position.set(x + Math.cos(a) * -w * 0.55, y + h * 0.35, z + Math.sin(a) * -w * 0.55);
      v.rotation.z = (rng() - 0.5) * 0.2;
      this.root.add(v);
      out.push(cyl(x, z, w * 0.8, y - 1, y + h * 0.8, undefined, 'stone'));
      // Purple flame on every other spire
      if (i % 2 === 0) this.addFlame(new THREE.Vector3(x - Math.cos(a) * w * 0.9, y + 1.6, z - Math.sin(a) * w * 0.9), 1.4);
    }
    // Sigil on the arena floor
    const sigil = new THREE.Mesh(new THREE.RingGeometry(ARENA_R * 0.55, ARENA_R * 0.57, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.25, 1.8), transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    sigil.position.set(cx, groundAt(cx, cz) + 0.06, cz);
    this.root.add(sigil);
    const inner = new THREE.Mesh(new THREE.RingGeometry(3.6, 3.8, 6).rotateX(-Math.PI / 2), sigil.material);
    inner.position.copy(sigil.position);
    this.root.add(inner);
    // Broken black-glass pillars inside the arena: cover from the beam!
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      const r = ARENA_R * (0.4 + (i % 2) * 0.22);
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      const y = groundAt(x, z);
      const h = 2.2 + rng() * 1.6;
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.9, h, 7), obsidian);
      p.position.set(x, y + h / 2 - 0.1, z);
      p.rotation.y = rng() * 6;
      p.castShadow = p.receiveShadow = true;
      this.root.add(p);
      const top = new THREE.Mesh(new THREE.DodecahedronGeometry(0.6, 0), obsidian);
      top.position.set(x + 0.3, y + h + 0.1, z);
      top.rotation.set(rng(), rng(), rng());
      this.root.add(top);
      out.push(cyl(x, z, 0.85, y - 0.5, y + h + 0.4, undefined, 'stone'));
    }

    // --- The path in: braziers ---
    for (let zz = az + 14; zz < cz - ARENA_R; zz += 14) {
      for (const s of [-1, 1]) {
        const x = ax + s * 5.5, y = groundAt(x, zz);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 1.6, 6), obsidian);
        post.position.set(x, y + 0.8, zz);
        this.root.add(post);
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.2, 0.3, 8, 1, true), obsidian);
        (bowl.material as THREE.Material).side = THREE.DoubleSide;
        bowl.position.set(x, y + 1.7, zz);
        this.root.add(bowl);
        this.addFlame(new THREE.Vector3(x, y + 2.05, zz), 1);
        out.push(cyl(x, zz, 0.3, y, y + 1.85, undefined, 'stone'));
      }
    }

    // --- Scattered landmarks around: crystal clusters, black-glass shards, dead trees ---
    for (let i = 0; i < 70; i++) {
      const a = rng() * Math.PI * 2, r = 22 + rng() * 140;
      const x = (ax + cx) / 2 + Math.cos(a) * r, z = (az + cz) / 2 + Math.sin(a) * r;
      if (Math.hypot(x - cx, z - cz) < ARENA_R + 6 || Math.hypot(x - ax, z - az) < 14 || Math.abs(x - ax) < 8 && z > az && z < cz) continue;
      const y = groundAt(x, z);
      if (y < 0.3) continue;
      const kind = rng();
      if (kind < 0.4) {
        // Crystal cluster
        const g = new THREE.Group();
        const n = 3 + Math.floor(rng() * 4);
        let rad = 0;
        for (let j = 0; j < n; j++) {
          const h = 0.8 + rng() * 2.2;
          const c = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.22 + rng() * 0.15, h, 5), crystalMat);
          c.position.set((rng() - 0.5) * 0.9, h / 2 - 0.1, (rng() - 0.5) * 0.9);
          c.rotation.set((rng() - 0.5) * 0.8, rng() * 6, (rng() - 0.5) * 0.8);
          g.add(c);
          rad = Math.max(rad, Math.hypot(c.position.x, c.position.z) + 0.3);
        }
        g.position.set(x, y, z);
        this.root.add(g);
        out.push(cyl(x, z, rad, y - 0.3, y + 1.5, undefined, 'stone'));
      } else if (kind < 0.7) {
        // Black glass shard
        const h = 1.5 + rng() * 3.5;
        const m = new THREE.Mesh(new THREE.TetrahedronGeometry(1, 1), obsidian);
        m.scale.set(0.6 + rng() * 0.6, h, 0.6 + rng() * 0.5);
        m.position.set(x, y + h * 0.5, z);
        m.rotation.set((rng() - 0.5) * 0.5, rng() * 6, (rng() - 0.5) * 0.5);
        m.castShadow = true;
        this.root.add(m);
        out.push(cyl(x, z, 0.7, y - 0.3, y + h * 0.9, undefined, 'stone'));
      } else if (kind < 0.9) {
        // Dead twisted tree
        const g = new THREE.Group();
        const h = 3 + rng() * 3;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.35, h, 7), deadWood);
        trunk.position.y = h / 2;
        trunk.rotation.z = (rng() - 0.5) * 0.25;
        g.add(trunk);
        for (let j = 0; j < 4; j++) {
          const bl = 1 + rng() * 1.6;
          const br = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.09, bl, 5), deadWood);
          const ba = rng() * Math.PI * 2;
          br.position.set(Math.cos(ba) * bl * 0.35, h * (0.55 + rng() * 0.4), Math.sin(ba) * bl * 0.35);
          br.rotation.set(Math.sin(ba) * 0.9, 0, -Math.cos(ba) * 0.9);
          g.add(br);
        }
        g.position.set(x, y - 0.1, z);
        g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
        this.root.add(g);
        out.push(cyl(x, z, 0.35, y - 0.3, y + h, undefined, 'wood'));
      } else {
        // Ash mound with a smouldering violet heart
        const m = new THREE.Mesh(new THREE.SphereGeometry(1.1 + rng(), 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), ash);
        m.scale.y = 0.45;
        m.position.set(x, y - 0.05, z);
        this.root.add(m);
        this.addFlame(new THREE.Vector3(x, y + 0.45, z), 0.6);
      }
    }
    this.colliders.push(...out);
    return out;
  }

  private addFlame(at: THREE.Vector3, size: number): void {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(1.8, 0.5, 3.4), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    s.position.copy(at);
    s.scale.setScalar(size);
    this.root.add(s);
    this.flames.push({ s, base: size, ph: Math.random() * 10 });
    if (this.flames.length % 3 === 1) {
      const l = new THREE.PointLight(0x9a4aff, 2.5 * size, 9, 1.8);
      l.position.copy(at);
      this.root.add(l);
    }
  }

  update(dt: number, focus: THREE.Vector3, active: boolean): void {
    this.t += dt;
    for (const r of [this.homeRift, this.backRift]) {
      if (!r) continue;
      r.mat.uniforms.uTime.value = this.t;
      r.group.children[1].rotation.z += dt * 0.6;
      r.light.intensity = 4 + Math.sin(this.t * 3) * 1.2;
    }
    if (!active) { this.motes.visible = false; return; }
    for (const f of this.flames) f.s.scale.setScalar(f.base * (0.85 + 0.2 * Math.sin(this.t * 9 + f.ph) + Math.random() * 0.08));
    this.motes.visible = true;
    const p = this.motes.geometry.attributes.position as THREE.BufferAttribute;
    const wrap = (v: number) => ((((v + 30) % 60) + 60) % 60) - 30;
    for (let i = 0; i < p.count; i++) {
      const bx = this.motesBase[i * 3], by = this.motesBase[i * 3 + 1], bz = this.motesBase[i * 3 + 2];
      const y = (by + this.t * 0.4) % 14;
      p.setXYZ(i, focus.x + wrap(bx - focus.x + Math.sin(this.t * 0.3 + i) * 2), focus.y - 3 + y, focus.z + wrap(bz - focus.z + Math.cos(this.t * 0.25 + i) * 2));
    }
    p.needsUpdate = true;
  }
}

/** A tall violet tear in the air, framed by black-glass shards. */
function makeRift(at: THREE.Vector3, yaw: number): Rift {
  const group = new THREE.Group();
  group.position.copy(at);
  group.rotation.y = yaw;
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * vec2(2.0, 2.0);
        float r = length(p);
        if (r > 1.0) discard;
        float a = atan(p.y, p.x);
        float swirl = 0.5 + 0.5 * sin(a * 4.0 - r * 12.0 + uTime * 3.0);
        float swirl2 = 0.5 + 0.5 * sin(a * 7.0 + r * 20.0 - uTime * 5.0);
        vec3 deep = vec3(0.02, 0.0, 0.05);
        vec3 glow = vec3(1.3, 0.35, 2.6);
        vec3 c = mix(deep, glow, pow(r, 2.5) * (0.6 + 0.4 * swirl));
        c += vec3(0.6, 0.2, 1.2) * swirl2 * smoothstep(0.3, 0.9, r) * 0.5;
        float edge = smoothstep(1.0, 0.86, r);
        gl_FragColor = vec4(c, edge);
      }`,
  });
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 3.6), mat);
  disc.position.y = 1.9;
  group.add(disc);
  const ringGrp = new THREE.Group();
  ringGrp.position.y = 1.9;
  const shardMat = new THREE.MeshStandardMaterial({ color: 0x140c1c, roughness: 0.3, metalness: 0.4, flatShading: true, emissive: 0x2a0a4a, emissiveIntensity: 0.6 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const s = new THREE.Mesh(new THREE.TetrahedronGeometry(0.28, 0), shardMat);
    s.position.set(Math.cos(a) * 1.25, Math.sin(a) * 1.95, 0);
    s.rotation.set(a, a * 2, a * 3);
    ringGrp.add(s);
  }
  group.add(ringGrp);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(1.2, 0.3, 2.4), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.scale.set(5, 6, 1);
  glow.position.y = 1.9;
  group.add(glow);
  const light = new THREE.PointLight(0x9a4aff, 4, 12, 1.6);
  light.position.set(0, 1.8, 0.6);
  group.add(light);
  return { group, mat, pos: at.clone(), light };
}

/** Two posts at the rift's edges (you walk through the middle). */
function riftColliders(at: THREE.Vector3, yaw: number): Collider[] {
  const sx = Math.cos(yaw), sz = -Math.sin(yaw);
  return [-1, 1].map((s) => cyl(at.x + sx * 1.3 * s, at.z + sz * 1.3 * s, 0.25, at.y - 0.5, at.y + 3.6, undefined, 'stone'));
}
