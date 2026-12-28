import * as THREE from 'three';
import { audio } from '../audio/Audio';
import type { EnemyTarget } from '../combat/Combat';
import { glowTexture } from '../combat/WeaponPickups';
import type { WeaponId } from '../combat/weapons';
import { cyl, type Cyl } from '../game/Physics';
import type { Explosions } from '../vfx/Explosions';
import type { World } from '../world/World';
import { makeRat, setRatAlertGlow, type RatParts } from './models';

/**
 * Boss: the Dark Rat, a hooded rat sorcerer from the Shadowlands. Harder than the
 * King Rat: more health, more attacks, and he never stands still.
 *
 * - DARKNESS BEAM: a thin violet line tracks you (with a little lag), flashes
 *   white when it locks, then a thick beam of purple darkness tears down that
 *   line. Sidestep after the flash, or hide behind a tree or rock. When he's
 *   angry (under half health) the beam sweeps after you while it fires.
 *   After every beam he's drained for a moment and takes extra damage.
 * - SHADOW BOLTS: a fan of slow, homing orbs of darkness. Keep moving.
 * - DARK NOVA: get too close and he slams a shockwave ring along the ground.
 *   JUMP over the ring.
 * - BLINK: he vanishes in smoke and reappears somewhere else around you.
 * - At 2/3 and 1/3 health he TRANSFORMS into a new phase (summons shadow rats,
 *   regrows his crystals and learns new attacks).
 *
 * Weak points:
 * - SHADOW CRYSTALS orbit him and power a shield (he takes only 30% damage while
 *   any are left). Shoot them all and the shield shatters and he's STUNNED.
 * - His HEART glows through his chest while he's stunned or drained: hits there
 *   are CRITICAL (×3, and they ignore the shield).
 *
 * Phase 2 adds SHADOW SPIKES (circles on the ground, then spikes erupt) and the
 * VOID PULL (he drags you in, then novas). Phase 3 (enraged) adds the SPINNING
 * SCYTHE BEAM along the ground (jump it) and everything gets faster.
 */
export interface DarkHooks {
  player(): { feet: THREE.Vector3; center: THREE.Vector3; vel: THREE.Vector3; active: boolean; grounded: boolean };
  damagePlayer(dmg: number, dir: THREE.Vector3, knock: number): void;
  summon(at: THREE.Vector3): void;
  shake(amount: number): void;
  warn(text: string): void;
  /** First solid thing (terrain, tree, rock) on the segment a→b, or null. */
  solidHit(a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3 | null;
  /** Drag the hamster by this much this tick (the void pull: faster than walking, slower than sprinting). */
  pushPlayer(dv: THREE.Vector3): void;
}

type DState = 'enter' | 'float' | 'aim' | 'lock' | 'beam' | 'drained' | 'bolts' | 'nova' | 'blinkOut' | 'blinkIn'
  | 'transform' | 'stunned' | 'rain' | 'pull' | 'spinWarn' | 'spin' | 'dead';

interface Crystal { mesh: THREE.Group; hp: number; max: number; ang: number; target: EnemyTarget }
interface Spike { pos: THREE.Vector3; t: number; marker: THREE.Mesh; spike: THREE.Group; hit: boolean }

interface Bolt { pos: THREE.Vector3; vel: THREE.Vector3; mesh: THREE.Group; life: number }

const HOVER = 0.9;
/** Shadow smoke: dark violet instead of dust. */
const SMOKE = new THREE.Color(0.16, 0.07, 0.26); // floats this far above the ground
const BEAM_RANGE = 70;

export class DarkRat implements EnemyTarget {
  readonly key = this;
  readonly root = new THREE.Group();
  readonly pos = new THREE.Vector3();
  readonly radius = 1.05;
  readonly collider: Cyl;
  readonly maxHp: number;
  hp: number;
  state: DState = 'enter';
  private stateT = 0;
  private t = 0;
  private yaw = 0;
  private flash = 0;
  private summoned = 0;
  private deathT = 0;
  private beamCd = 2.5;
  private boltCd = 5;
  private blinkCd = 9;
  private novaCd = 0;
  private beamHit = false;
  /** Where the aim line points (lags behind the player). */
  private readonly aimAt = new THREE.Vector3();
  private readonly beamDir = new THREE.Vector3();
  private beamLen = BEAM_RANGE;
  private novaR = -1;
  private novaHit = false;
  private orbit = Math.random() < 0.5 ? 1 : -1;
  private readonly bolts: Bolt[] = [];
  /** 1 → 2 → 3 (enraged) as his health falls. */
  phase = 1;
  /** Damage the last hit actually did (after the shield / weak-point multipliers). */
  lastDealt = 0;
  private readonly crystals: Crystal[] = [];
  private readonly crystalGeo = new THREE.OctahedronGeometry(0.32, 0);
  private readonly crystalMat = new THREE.MeshStandardMaterial({ color: 0x8a3ad0, emissive: 0xd070ff, emissiveIntensity: 3.5, roughness: 0.3, metalness: 0.2, flatShading: true });
  private readonly crystalGlow = new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(2.4, 1.2, 4), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  private readonly shield: THREE.Mesh;
  private readonly heart: THREE.Mesh;
  private readonly heartTarget: EnemyTarget;
  private rainCd = 3;
  private pullCd = 7;
  private spinCd = 4;
  private readonly spikes: Spike[] = [];
  private readonly spikeGeo = new THREE.ConeGeometry(0.22, 1.6, 6).translate(0, 0.8, 0);
  private readonly spikeMat = new THREE.MeshStandardMaterial({ color: 0x1a1024, roughness: 0.3, metalness: 0.4, emissive: 0x3a0a6a, emissiveIntensity: 0.8, flatShading: true });
  private readonly markerGeo = new THREE.RingGeometry(0.8, 1, 32).rotateX(-Math.PI / 2);
  private readonly vortex: THREE.Mesh;
  private spinAng = 0;
  private spinHitCd = 0;

  private readonly rat: RatParts;
  private readonly body = new THREE.Group();
  private readonly cloak: THREE.Mesh;
  private readonly cloakMat: THREE.ShaderMaterial;
  private readonly orbs: THREE.Mesh[] = [];
  private readonly eyeGlow: THREE.Sprite[] = [];
  private readonly handOrb: THREE.Mesh;
  private readonly light = new THREE.PointLight(0x8a3aff, 6, 12, 1.6);
  private readonly aimLine: THREE.Mesh;
  private readonly beamCore: THREE.Mesh;
  private readonly beamGlow: THREE.Mesh;
  private readonly beamMat: THREE.ShaderMaterial;
  private readonly beamLight = new THREE.PointLight(0xa040ff, 0, 18, 1.4);
  private readonly impact: THREE.Sprite;
  private readonly novaRing: THREE.Mesh;
  private readonly novaWarn: THREE.Mesh;
  private readonly boltGeo = new THREE.SphereGeometry(0.16, 14, 10);
  private readonly boltMat = new THREE.MeshBasicMaterial({ color: 0x07020c });
  private readonly glowMat = new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(2.2, 0.7, 4), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });

  constructor(scene: THREE.Scene, at: THREE.Vector3, readonly vfx: Explosions, readonly hooks: DarkHooks, hpMul = 1) {
    this.maxHp = Math.round(7000 * hpMul);
    this.hp = this.maxHp;
    this.pos.copy(at);
    this.collider = cyl(at.x, at.z, 0.75, at.y, at.y + 2.4, undefined, 'plant');

    // ---------------- The sorcerer ----------------
    this.rat = makeRat({ fur: 0x1a1420, belly: 0x2e2638, patch: 0x0a060e, glow: 0x9a3aff });
    this.rat.root.scale.setScalar(3.6);
    // Reared up on his haunches like he's casting
    this.rat.root.rotation.x = -0.95;
    this.rat.root.position.set(0, 0.55, -0.15);
    this.body.add(this.rat.root);
    setRatAlertGlow(this.rat, 0.9);
    this.rat.outline.visible = false;
    // Glowing eyes that leave a trail of light
    for (const s of [-1, 1]) {
      const g = new THREE.Sprite(this.glowMat);
      g.scale.setScalar(0.35);
      g.position.set(0.055 * s, 0.06, 0.13);
      this.rat.head.add(g);
      this.eyeGlow.push(g);
    }
    // Hood
    const hoodMat = new THREE.MeshStandardMaterial({ color: 0x120c18, roughness: 0.85, side: THREE.DoubleSide });
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hoodMat);
    hood.position.set(0, 0.03, -0.02);
    hood.rotation.x = -0.5;
    hood.scale.set(1, 1.15, 1.1);
    this.rat.head.add(hood);
    // Horns
    const hornMat = new THREE.MeshStandardMaterial({ color: 0x2a1e30, roughness: 0.4, metalness: 0.3, emissive: 0x2a0a40, emissiveIntensity: 0.6 });
    for (const s of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.16, 10), hornMat);
      horn.position.set(0.07 * s, 0.12, -0.03);
      horn.rotation.set(-0.5, 0, -0.5 * s);
      this.rat.head.add(horn);
    }
    // Tattered cloak: a flared cone that ripples and fades to smoke at the hem
    this.cloakMat = new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uFlash: { value: 0 } },
      vertexShader: `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          float hem = 1.0 - uv.y;
          p.x += sin(uTime * 3.0 + uv.x * 18.0) * 0.08 * hem;
          p.z += cos(uTime * 2.6 + uv.x * 14.0) * 0.08 * hem;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform float uTime;
        uniform float uFlash;
        varying vec2 vUv;
        void main() {
          float rag = 0.15 + 0.12 * sin(vUv.x * 40.0) + 0.08 * sin(vUv.x * 97.0 + uTime);
          if (vUv.y < rag) discard;
          float edge = smoothstep(rag, rag + 0.25, vUv.y);
          vec3 c = mix(vec3(0.35, 0.08, 0.6), vec3(0.03, 0.01, 0.05), edge);
          c += vec3(0.9, 0.2, 0.2) * uFlash;
          gl_FragColor = vec4(c, 0.92);
        }`,
    });
    this.cloak = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 1.05, 1.9, 28, 6, true), this.cloakMat);
    this.cloak.position.y = 0.55;
    this.body.add(this.cloak);
    // A ring of dark orbs circling him
    for (let i = 0; i < 5; i++) {
      const o = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), new THREE.MeshBasicMaterial({ color: 0x07020c }));
      const g = new THREE.Sprite(this.glowMat);
      g.scale.setScalar(0.55);
      o.add(g);
      this.body.add(o);
      this.orbs.push(o);
    }
    // Casting hand: a crackling orb held out front
    this.handOrb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), new THREE.MeshBasicMaterial({ color: 0x050208 }));
    const hg = new THREE.Sprite(this.glowMat);
    hg.scale.setScalar(0.9);
    this.handOrb.add(hg);
    this.handOrb.position.set(0.35, 1.75, 0.55);
    this.body.add(this.handOrb);
    this.light.position.set(0, 1.6, 0.4);
    this.body.add(this.light);
    this.root.add(this.body);

    // ---------------- Attacks (live in world space) ----------------
    const lineGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
    this.aimLine = new THREE.Mesh(lineGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 0.5, 3.5), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.aimLine.frustumCulled = false;
    this.aimLine.visible = false;
    this.beamCore = new THREE.Mesh(lineGeo, new THREE.MeshBasicMaterial({ color: 0x050008, transparent: true, opacity: 0.95, depthWrite: false }));
    this.beamCore.frustumCulled = false;
    this.beamCore.visible = false;
    this.beamCore.renderOrder = 22;
    this.beamMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uFade: { value: 1 } },
      vertexShader: `
        varying vec3 vN; varying vec3 vV; varying float vZ;
        void main() {
          vZ = position.z;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform float uTime; uniform float uFade;
        varying vec3 vN; varying vec3 vV; varying float vZ;
        void main() {
          float rim = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          float swirl = 0.6 + 0.4 * sin(vZ * 60.0 - uTime * 40.0);
          float edge = pow(rim, 1.6);
          vec3 c = vec3(1.2, 0.3, 2.6) * (0.35 + edge * 1.6) * swirl;
          gl_FragColor = vec4(c * uFade, 1.0);
        }`,
    });
    this.beamGlow = new THREE.Mesh(lineGeo, this.beamMat);
    this.beamGlow.frustumCulled = false;
    this.beamGlow.visible = false;
    this.beamGlow.renderOrder = 23;
    this.impact = new THREE.Sprite(this.glowMat.clone());
    this.impact.visible = false;
    this.novaRing = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.6, 0.4, 3), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.novaRing.visible = false;
    this.novaWarn = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      color: 0x8a2aff, transparent: true, opacity: 0.25, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
    }));
    this.novaWarn.visible = false;
    scene.add(this.aimLine, this.beamCore, this.beamGlow, this.impact, this.novaRing, this.novaWarn, this.beamLight);

    // ---------------- Weak points ----------------
    // Shield bubble (up while any crystal survives)
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1.7, 32, 20), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uHit: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform float uTime; uniform float uHit; varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main(){
          float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.5);
          float hex = 0.5 + 0.5 * sin(vP.x * 9.0 + uTime) * sin(vP.y * 9.0 - uTime * 0.7) * sin(vP.z * 9.0);
          vec3 c = vec3(0.7, 0.25, 1.6) * (rim * 0.9 + hex * 0.08) + vec3(1.5, 0.8, 2.0) * uHit * rim;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    this.shield.position.y = 1.4;
    this.shield.visible = false;
    this.root.add(this.shield);
    // The heart: glows through his chest when he's stunned or drained
    this.heart = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.6, 1.6) }));
    const hg2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(3, 0.4, 1.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    hg2.scale.setScalar(1.6);
    this.heart.add(hg2);
    this.heart.position.set(0, 1.35, 0.95);
    this.heart.visible = false;
    this.body.add(this.heart);
    const self = this;
    this.heartTarget = {
      key: this.heart,
      get center() { self.root.updateMatrixWorld(true); return self.heart.getWorldPosition(new THREE.Vector3()); },
      radius: 0.42,
      get alive() { return self.heartExposed; },
      lastDealt: 0,
      hit(damage: number) {
        const killed = self.applyDamage(damage, true);
        (this as { lastDealt: number }).lastDealt = self.lastDealt;
        return killed;
      },
    } as EnemyTarget;
    // Void pull vortex on the ground
    this.vortex = new THREE.Mesh(new THREE.RingGeometry(0.2, 1, 48, 1), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uTime; varying vec2 vP;
        void main(){ float r = length(vP); float a = atan(vP.y, vP.x);
          float sw = 0.5 + 0.5 * sin(a * 5.0 + r * 18.0 + uTime * 9.0);
          gl_FragColor = vec4(vec3(0.8, 0.2, 1.8) * sw * smoothstep(1.0, 0.3, r) * smoothstep(0.15, 0.35, r), 1.0); }`,
    }));
    this.vortex.rotation.x = -Math.PI / 2;
    this.vortex.visible = false;
    scene.add(this.vortex);

    this.root.position.copy(this.pos);
    this.root.scale.setScalar(0.01);
    scene.add(this.root);
    audio.play('dark-laugh', { at: this.pos });
  }

  get alive(): boolean {
    return this.state !== 'dead';
  }

  get center(): THREE.Vector3 {
    return this.pos.clone().add(new THREE.Vector3(0, 1.4, 0));
  }

  get gone(): boolean {
    return this.state === 'dead' && this.deathT > 2.6;
  }

  /** Drained after a beam: weak spot exposed. */
  get vulnerable(): boolean {
    return this.state === 'drained' || this.state === 'stunned';
  }

  get heartExposed(): boolean {
    return this.alive && (this.state === 'drained' || this.state === 'stunned');
  }

  get shieldUp(): boolean {
    return this.crystals.length > 0;
  }

  /** Extra hittable bits: the shield crystals and (when exposed) his heart. */
  parts(): EnemyTarget[] {
    const out = this.crystals.map((c) => c.target);
    if (this.heartExposed) out.push(this.heartTarget);
    return out;
  }

  /** Short status for the boss bar. */
  get status(): string {
    if (this.state === 'transform') return 'TRANSFORMING…';
    if (this.state === 'stunned') return '💫 STUNNED: shoot his glowing heart!';
    if (this.state === 'drained') return '💔 DRAINED: hit the heart!';
    if (this.shieldUp) return `🛡️ Shielded: break the ${this.crystals.length} crystal${this.crystals.length > 1 ? 's' : ''}!`;
    return this.phase === 3 ? '🔥 ENRAGED' : '';
  }

  hit(damage: number, _dir: THREE.Vector3, _o: { splash: boolean; remote: boolean; weapon: WeaponId; impulse: number }): boolean {
    return this.applyDamage(damage, false);
  }

  /** Knocked out by a friend in multiplayer (the shared health ran out over there). */
  kill(): void {
    if (!this.alive) return;
    this.hp = 0;
    this.set('dead');
    this.clearAttacks();
    for (const c of this.crystals) c.mesh.removeFromParent();
    this.crystals.length = 0;
    this.shield.visible = false;
    audio.play('dark-laugh', { at: this.pos, pitch: 0.5, vol: 1.3 });
    audio.play('void-boom', { at: this.pos });
    this.vfx.explosion(this.center, 3, { tint: new THREE.Color(0.5, 0.2, 1.2), debrisColors: [0x14081e, 0x3a1460, 0x8a3aff] });
  }

  /** All damage lands here. Crits are heart hits (×3, ignore the shield). */
  private applyDamage(damage: number, crit: boolean): boolean {
    this.lastDealt = 0;
    if (!this.alive || this.state === 'enter' || this.state === 'blinkOut' || this.state === 'blinkIn' || this.state === 'transform') return false;
    let mul = 1;
    if (crit) mul = 3;
    else {
      if (this.shieldUp) mul *= 0.3;
      if (this.state === 'drained') mul *= 1.5;
      if (this.state === 'stunned') mul *= 1.5;
    }
    this.lastDealt = damage * mul;
    this.hp -= this.lastDealt;
    this.flash = 0.12;
    if (crit) {
      audio.play('shatter', { at: this.pos, pitch: 1.7, vol: 0.7 });
      this.vfx.burst(this.heart.getWorldPosition(new THREE.Vector3()), new THREE.Color(1.6, 0.3, 0.8), 0.8);
    } else if (this.shieldUp) {
      (this.shield.material as THREE.ShaderMaterial).uniforms.uHit.value = 1;
    }
    const frac = this.hp / this.maxHp;
    if (this.hp > 0 && ((this.phase === 1 && frac < 0.67) || (this.phase === 2 && frac < 0.34))) {
      this.phase++;
      this.clearAttacks();
      this.set('transform');
      audio.play('dark-laugh', { at: this.pos, pitch: 0.7, vol: 1.3 });
      audio.play('rift', { at: this.pos, pitch: 0.8 });
      this.hooks.warn(this.phase === 2
        ? '🌑 PHASE 2! He calls up shadow rats and new crystals. Watch for SPIKES and his VOID PULL!'
        : '🔥 PHASE 3: ENRAGED! New crystals, more rats, and a SPINNING BEAM along the ground: JUMP IT!');
    }
    if (this.hp <= 0) {
      this.hp = 0;
      this.set('dead');
      this.clearAttacks();
      for (const c of this.crystals) c.mesh.removeFromParent();
      this.crystals.length = 0;
      this.shield.visible = false;
      audio.play('dark-laugh', { at: this.pos, pitch: 0.5, vol: 1.3 });
      audio.play('void-boom', { at: this.pos });
      this.vfx.explosion(this.center, 3, { tint: new THREE.Color(0.5, 0.2, 1.2), debrisColors: [0x14081e, 0x3a1460, 0x8a3aff] });
      return true;
    }
    return false;
  }

  private set(s: DState): void {
    this.state = s;
    this.stateT = 0;
  }

  private get angry(): boolean {
    return this.phase >= 2;
  }

  /** Regrow the orbiting shield crystals. */
  private growCrystals(n: number): void {
    for (const c of this.crystals) c.mesh.removeFromParent();
    this.crystals.length = 0;
    const self = this;
    for (let i = 0; i < n; i++) {
      const mesh = new THREE.Group();
      const gem = new THREE.Mesh(this.crystalGeo, this.crystalMat);
      gem.scale.set(1.1, 2, 1.1);
      mesh.add(gem);
      const g = new THREE.Sprite(this.crystalGlow);
      g.scale.setScalar(2);
      mesh.add(g);
      this.root.parent!.add(mesh);
      const max = Math.round(this.maxHp * 0.045);
      const c: Crystal = {
        mesh, hp: max, max, ang: (i / n) * Math.PI * 2,
        target: {
          key: mesh,
          get center() { return mesh.position.clone(); },
          radius: 0.45,
          get alive() { return self.crystals.includes(c); },
          lastDealt: 0,
          hit(damage: number) {
            c.hp -= damage;
            (this as { lastDealt: number }).lastDealt = damage;
            gem.scale.set(1.1, 2, 1.1).multiplyScalar(1.3);
            if (c.hp > 0) { audio.play('hit-metal', { at: mesh.position, pitch: 1.6 }); return false; }
            self.breakCrystal(c);
            return true;
          },
        } as EnemyTarget,
      };
      this.crystals.push(c);
    }
    this.shield.visible = n > 0;
  }

  private breakCrystal(c: Crystal): void {
    this.crystals.splice(this.crystals.indexOf(c), 1);
    c.mesh.removeFromParent();
    audio.play('shatter', { at: c.mesh.position, pitch: 0.9 });
    this.vfx.burst(c.mesh.position.clone(), new THREE.Color(0.8, 0.3, 1.6), 1.1);
    if (this.crystals.length > 0) {
      this.hooks.warn(`💎 Crystal shattered! ${this.crystals.length} left…`);
      return;
    }
    // Shield down: he reels
    this.shield.visible = false;
    this.clearAttacks();
    this.set('stunned');
    audio.play('void-boom', { at: this.pos, pitch: 1.3, vol: 0.7 });
    this.hooks.shake(0.3);
    this.hooks.warn('🛡️ SHIELD SHATTERED! He\'s STUNNED: shoot his glowing heart for CRITICAL damage!');
  }

  private eye(): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return this.handOrb.getWorldPosition(new THREE.Vector3());
  }

  update(dt: number, world: World): void {
    this.t += dt;
    this.stateT += dt;
    this.flash = Math.max(0, this.flash - dt);
    this.beamCd -= dt;
    this.boltCd -= dt;
    this.blinkCd -= dt;
    this.novaCd -= dt;
    this.rainCd -= dt;
    this.pullCd -= dt;
    this.spinCd -= dt;
    this.spinHitCd -= dt;
    this.cloakMat.uniforms.uTime.value = this.t;
    const su = (this.shield.material as THREE.ShaderMaterial).uniforms;
    su.uTime.value = this.t;
    su.uHit.value = Math.max(0, su.uHit.value - dt * 5);
    (this.vortex.material as THREE.ShaderMaterial).uniforms.uTime.value = this.t;
    this.updateSpikes(dt, world);
    this.updateRing(dt, world);
    this.updateCrystals(dt);
    this.cloakMat.uniforms.uFlash.value = this.flash > 0 ? 1 : this.state === 'drained' ? 0.25 + 0.25 * Math.sin(this.t * 20) : 0;
    this.beamMat.uniforms.uTime.value = this.t;
    this.updateBolts(dt, world);

    const pl = this.hooks.player();
    const to = pl.feet.clone().sub(this.pos).setY(0);
    const d = to.length();
    const toYaw = Math.atan2(to.x, to.z);
    const ground = world.groundAt(this.pos.x, this.pos.z);
    let move = new THREE.Vector3();
    const angry = this.angry;

    switch (this.state) {
      case 'enter': {
        // Rises out of a pool of darkness
        const k = Math.min(1, this.stateT / 2.2);
        this.root.scale.setScalar(Math.max(0.01, k));
        if (Math.random() < 0.12) this.vfx.poof(this.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, -0.6, (Math.random() - 0.5) * 2)), 0.45, SMOKE);
        if (this.stateT > 2.4) {
          this.growCrystals(3);
          this.hooks.warn('🛡️ Crystals shield the Dark Rat! Shoot the 3 orbiting crystals to break it.');
          this.set('float');
        }
        break;
      }
      case 'transform': {
        // Rises up, spinning, untouchable; then a shockwave and new crystals
        this.root.rotation.y += dt * 8;
        if (Math.random() < 0.3) this.vfx.poof(this.center, 0.5, SMOKE);
        if (this.stateT > 1.6 && this.stateT - dt <= 1.6) {
          this.startRing(new THREE.Vector3(this.pos.x, ground, this.pos.z), 16);
          this.growCrystals(this.phase === 2 ? 3 : 4);
          for (let i = 0; i < 2 + this.phase; i++) {
            const a = Math.random() * Math.PI * 2;
            this.hooks.summon(this.pos.clone().add(new THREE.Vector3(Math.cos(a) * 4, 0, Math.sin(a) * 4)));
          }
          if (this.phase === 3) this.glowMat.color.setRGB(4, 0.7, 1.6);
        }
        if (this.stateT > 2.4) { this.beamCd = 1.5; this.rainCd = 2; this.pullCd = 5; this.spinCd = 3; this.set('float'); }
        break;
      }
      case 'stunned':
        // Shield gone: slumped on the ground, heart blazing
        if (Math.random() < dt * 4) this.vfx.poof(this.center, 0.3, SMOKE);
        if (this.stateT > 5) { this.beamCd = 0.8; this.blinkCd = 0; this.set('float'); }
        break;
      case 'rain':
        // Raises a claw: circles bloom under and around you, then spikes erupt
        if (this.stateT > 0.5 && this.stateT - dt <= 0.5) {
          const n = this.phase === 3 ? 9 : 7;
          for (let i = 0; i < n; i++) {
            const at = i === 0
              ? pl.feet.clone().addScaledVector(pl.vel.clone().setY(0), 0.6)
              : pl.feet.clone().add(new THREE.Vector3((Math.random() - 0.5) * 12, 0, (Math.random() - 0.5) * 12));
            at.y = world.groundAt(at.x, at.z);
            this.spawnSpike(at);
          }
          audio.play('dark-charge', { at: pl.feet, dur: 1.1, pitch: 1.4 });
          this.hooks.warn('⚠️ SHADOW SPIKES! Get out of the purple circles!');
        }
        if (this.stateT > 0.9) { this.rainCd = this.phase === 3 ? 6 : 8; this.set('float'); }
        break;
      case 'pull': {
        // Void pull: drags you toward him, then the nova goes off
        this.vortex.visible = true;
        this.vortex.position.set(this.pos.x, ground + 0.08, this.pos.z);
        this.vortex.scale.setScalar(9 + Math.sin(this.t * 6) * 0.4);
        if (pl.active && d < 24 && d > 1.5) this.hooks.pushPlayer(to.clone().normalize().multiplyScalar(-2.9 * dt * Math.min(1, this.stateT * 2)));
        if (this.stateT > 2) {
          this.vortex.visible = false;
          this.pullCd = this.phase === 3 ? 9 : 12;
          this.novaCd = 0;
          this.set('nova');
          this.stateT = 0.45; // short fuse after a pull
        }
        break;
      }
      case 'spinWarn':
        this.novaWarn.visible = true;
        this.novaWarn.position.set(this.pos.x, ground + 0.05, this.pos.z);
        this.novaWarn.scale.setScalar(16);
        (this.novaWarn.material as THREE.MeshBasicMaterial).opacity = 0.12 + 0.18 * Math.sin(this.t * 25) ** 2;
        if (this.stateT > 1) {
          this.novaWarn.visible = false;
          this.spinAng = this.yaw;
          this.set('spin');
          audio.play('dark-beam', { at: this.pos, dur: 2.7, pitch: 0.8 });
        }
        break;
      case 'spin': {
        // The scythe: a beam along the ground sweeping all the way round. Jump it!
        this.spinAng += dt * 2.6;
        const from = new THREE.Vector3(this.pos.x, ground + 0.28, this.pos.z);
        const dir = new THREE.Vector3(Math.sin(this.spinAng), 0, Math.cos(this.spinAng));
        const hit = this.hooks.solidHit(from.clone().addScaledVector(dir, 1), from.clone().addScaledVector(dir, 17));
        const len = hit ? hit.distanceTo(from) : 17;
        this.placeBeam(from, dir, len, 0.26);
        if (pl.active && this.spinHitCd <= 0) {
          const rel = pl.center.clone().sub(from);
          const along = rel.dot(dir);
          const off = rel.addScaledVector(dir, -along);
          if (along > 0.5 && along < len && Math.hypot(off.x, off.z) < 0.5 && Math.abs(off.y) < 0.42) {
            this.spinHitCd = 0.8;
            this.hooks.damagePlayer(30, dir.clone().setY(0.6).normalize(), 7);
          }
        }
        if (this.stateT > 2.6) {
          this.beamCore.visible = this.beamGlow.visible = this.impact.visible = false;
          this.beamLight.intensity = 0;
          this.spinCd = 9;
          this.set('drained');
        }
        break;
      }
      case 'float': {
        // Drift around you at range, always facing you
        const want = angry ? 10 : 13;
        const radial = d > want + 2 ? 1 : d < want - 3 ? -1 : 0;
        const side = new THREE.Vector3(to.z, 0, -to.x).normalize().multiplyScalar(this.orbit);
        move = to.clone().normalize().multiplyScalar(radial * 2.6).addScaledVector(side, angry ? 2.6 : 1.8);
        if (Math.random() < dt * 0.25) this.orbit *= -1;
        if (!pl.active) break;
        if (d < 4.5 && this.novaCd <= 0) { this.set('nova'); audio.play('dark-charge', { at: this.pos, dur: 0.9, pitch: 0.6 }); break; }
        if (this.blinkCd <= 0 && this.stateT > 1) { this.set('blinkOut'); break; }
        if (this.stateT < 0.6) break;
        // Pick one of the attacks that's ready
        const ready: (() => void)[] = [];
        if (this.beamCd <= 0) ready.push(() => { this.set('aim'); this.aimAt.copy(pl.center); audio.play('dark-charge', { at: this.pos, dur: angry ? 0.9 : 1.2 }); });
        if (this.boltCd <= 0) ready.push(() => this.set('bolts'));
        if (this.phase >= 2 && this.rainCd <= 0) ready.push(() => this.set('rain'));
        if (this.phase >= 2 && this.pullCd <= 0 && d > 6) ready.push(() => {
          this.set('pull');
          audio.play('void-pull', { at: this.pos, dur: 2 });
          this.hooks.warn('🌀 VOID PULL! He\'s dragging you in: SPRINT away, then JUMP the nova!');
        });
        if (this.phase === 3 && this.spinCd <= 0) ready.push(() => {
          this.set('spinWarn');
          audio.play('dark-charge', { at: this.pos, dur: 1, pitch: 0.5 });
          this.hooks.warn('🌀 SCYTHE BEAM! It sweeps along the ground: JUMP over it!');
        });
        if (ready.length) ready[Math.floor(Math.random() * ready.length)]();
        break;
      }
      case 'aim': {
        // Line tracks you with a little lag: strafe to drag it off you
        this.aimAt.lerp(pl.center, 1 - Math.exp(-(angry ? 4 : 3) * dt));
        this.showAimLine(0.025 + this.stateT * 0.02, 0.35 + 0.4 * Math.sin(this.t * 30) ** 2);
        if (this.stateT > (angry ? 0.85 : 1.15)) {
          this.set('lock');
          audio.play('scope-in', { at: this.pos, pitch: 0.5, vol: 1.5 });
        }
        break;
      }
      case 'lock':
        // Flash: the beam is coming down THIS line. Move!
        this.showAimLine(0.06, 1);
        (this.aimLine.material as THREE.MeshBasicMaterial).color.setRGB(4, 3, 5);
        if (this.stateT > 0.3) {
          (this.aimLine.material as THREE.MeshBasicMaterial).color.setRGB(2, 0.5, 3.5);
          this.aimLine.visible = false;
          this.beamDir.copy(this.aimAt).sub(this.eye()).normalize();
          this.beamHit = false;
          this.set('beam');
          audio.play('dark-beam', { at: this.pos, dur: angry ? 1.6 : 0.75 });
          this.hooks.shake(0.25);
        }
        break;
      case 'beam': {
        const dur = angry ? 1.6 : 0.75;
        // Angry: the beam sweeps after you
        if (angry) {
          const want = pl.center.clone().sub(this.eye()).normalize();
          const ang = this.beamDir.angleTo(want);
          const maxTurn = 0.55 * dt;
          if (ang > 1e-4) this.beamDir.lerp(want, Math.min(1, maxTurn / ang)).normalize();
        }
        this.fireBeam(pl, this.stateT / dur);
        if (this.stateT > dur) {
          this.beamCore.visible = this.beamGlow.visible = this.impact.visible = false;
          this.beamLight.intensity = 0;
          this.beamCd = angry ? 3.2 : 4.8;
          this.set('drained');
        }
        break;
      }
      case 'drained':
        // Spent: sags, crackles and takes extra damage
        if (Math.random() < dt * 5) this.vfx.poof(this.center, 0.25, SMOKE);
        if (this.stateT > 1.4) this.set('float');
        break;
      case 'bolts':
        if (this.stateT > 0.45) {
          const n = angry ? 8 : 5;
          const from = this.eye();
          const aim = pl.center.clone().sub(from).normalize();
          const side = new THREE.Vector3(aim.z, 0, -aim.x).normalize();
          for (let i = 0; i < n; i++) {
            const f = (i - (n - 1) / 2) / ((n - 1) / 2);
            const dir = aim.clone().addScaledVector(side, f * 0.9).add(new THREE.Vector3(0, 0.25 + Math.abs(f) * 0.2, 0)).normalize();
            this.spawnBolt(from, dir.multiplyScalar(7.5));
          }
          audio.play('dark-bolt', { at: from });
          this.boltCd = angry ? 3.5 : 5.5;
          this.set('float');
        }
        break;
      case 'nova': {
        const R = 13;
        if (this.stateT < 0.9) {
          // Gathering: a dark circle spreads under him
          this.novaWarn.visible = true;
          this.novaWarn.position.set(this.pos.x, ground + 0.05, this.pos.z);
          this.novaWarn.scale.setScalar(1 + this.stateT * 4);
          (this.novaWarn.material as THREE.MeshBasicMaterial).opacity = 0.2 + 0.25 * Math.sin(this.t * 25) ** 2;
          if (this.stateT > 0.25 && this.stateT - dt <= 0.25) this.hooks.warn('🌑 DARK NOVA! Jump over the ring!');
        } else {
          this.novaWarn.visible = false;
          this.startRing(new THREE.Vector3(this.pos.x, ground, this.pos.z), R);
          this.novaCd = 5;
          this.blinkCd = Math.min(this.blinkCd, 1); // and then he slips away
          this.set('float');
        }
        break;
      }
      case 'blinkOut': {
        this.root.scale.setScalar(Math.max(0.01, 1 - this.stateT / 0.35));
        if (this.stateT > 0.35) {
          this.vfx.poof(this.center, 1, SMOKE);
          audio.play('dark-blink', { at: this.pos });
          // Reappear somewhere around you, on dry land
          const base = Math.random() * Math.PI * 2;
          for (let i = 0; i < 12; i++) {
            const a = base + i * 0.55, r = 10 + Math.random() * 6;
            const x = pl.feet.x + Math.cos(a) * r, z = pl.feet.z + Math.sin(a) * r;
            if (world.terrain.waterDepth(x, z) < -0.2) { this.pos.set(x, world.groundAt(x, z) + HOVER, z); break; }
          }
          this.blinkCd = angry ? 6 : 9;
          this.set('blinkIn');
        }
        break;
      }
      case 'blinkIn':
        this.root.scale.setScalar(Math.min(1, this.stateT / 0.35));
        if (this.stateT < dt * 1.5) { this.vfx.poof(this.center, 1, SMOKE); audio.play('dark-blink', { at: this.pos, pitch: 0.7 }); }
        if (this.stateT > 0.4) { this.root.scale.setScalar(1); this.beamCd = Math.min(this.beamCd, 0.6); this.set('float'); }
        break;
      case 'dead':
        this.collider.disabled = true;
        this.heart.visible = false;
        this.deathT += dt;
        this.root.scale.setScalar(Math.max(0.01, 1 - this.deathT / 2.4));
        this.root.rotation.y += dt * (2 + this.deathT * 6);
        if (Math.random() < 0.15) this.vfx.poof(this.center, 0.6, SMOKE);
        this.light.intensity = Math.max(0, 6 - this.deathT * 3);
        return;
    }

    // Movement: glide, hovering above the ground, bobbing
    const k = 1 - Math.exp(-3 * dt);
    const vel = (this.root.userData.vel as THREE.Vector3 | undefined) ?? (this.root.userData.vel = new THREE.Vector3());
    const busy = this.state === 'beam' || this.state === 'lock' || this.state === 'nova' || this.state === 'enter' || this.state === 'transform'
      || this.state === 'stunned' || this.state === 'pull' || this.state === 'spinWarn' || this.state === 'spin' || this.state === 'rain';
    vel.lerp(busy ? new THREE.Vector3() : move, k);
    const nx = this.pos.x + vel.x * dt, nz = this.pos.z + vel.z * dt;
    if (world.terrain.waterDepth(nx, nz) < 0.4) { this.pos.x = nx; this.pos.z = nz; }
    const gy = world.groundAt(this.pos.x, this.pos.z);
    const hover = this.state === 'stunned' ? 0.15 : this.state === 'transform' ? HOVER + Math.min(2, this.stateT * 1.5) : HOVER + Math.sin(this.t * 1.8) * 0.18;
    this.pos.y += (gy + hover - this.pos.y) * (1 - Math.exp(-5 * dt));

    // Face the player (or the beam)
    const faceYaw = this.state === 'beam' ? Math.atan2(this.beamDir.x, this.beamDir.z) : this.state === 'spin' ? this.spinAng : toYaw;
    const dy = Math.atan2(Math.sin(faceYaw - this.yaw), Math.cos(faceYaw - this.yaw));
    if (this.state === 'spin') this.yaw = this.spinAng;
    else if (this.state !== 'transform') this.yaw += dy * (1 - Math.exp(-6 * dt));

    // Animation
    const casting = this.state === 'aim' || this.state === 'lock' || this.state === 'beam' || this.state === 'bolts';
    this.orbs.forEach((o, i) => {
      const a = this.t * (casting ? 3.5 : 1.4) + (i / this.orbs.length) * Math.PI * 2;
      const r = this.state === 'nova' ? 0.4 + Math.min(1, this.stateT) * 1.6 : 1.1;
      o.position.set(Math.cos(a) * r, 1.4 + Math.sin(a * 2 + i) * 0.25, Math.sin(a) * r);
    });
    const glow = this.state === 'lock' ? 1.8 : casting ? 1.3 : this.state === 'drained' ? 0.3 : 0.8;
    this.handOrb.scale.setScalar(glow);
    this.light.intensity = 3 + glow * 4 + (this.flash > 0 ? 8 : 0);
    const slump = this.state === 'drained' || this.state === 'stunned';
    this.rat.root.rotation.x = slump ? -0.55 : -0.95 + (casting ? -0.1 : 0);
    this.rat.head.rotation.x = Math.sin(this.t * 1.3) * 0.08 + (slump ? 0.4 : 0) + (this.state === 'stunned' ? Math.sin(this.t * 6) * 0.15 : 0);
    // Weak point: the heart blazes through his chest
    this.heart.visible = this.heartExposed;
    if (this.heart.visible) this.heart.scale.setScalar(1 + Math.sin(this.t * 10) * 0.15);
    for (const g of this.eyeGlow) g.scale.setScalar(this.state === 'lock' ? 0.6 : 0.35);
    this.root.position.copy(this.pos);
    if (this.state !== 'transform') this.root.rotation.y = this.yaw;
    const c = this.collider;
    c.x = this.pos.x;
    c.z = this.pos.z;
    c.minY = this.pos.y - HOVER;
    c.maxY = this.pos.y + 2.2;
    c.disabled = this.state === 'blinkOut' || this.state === 'blinkIn';
  }

  private showAimLine(width: number, opacity: number): void {
    const from = this.eye();
    const dir = this.aimAt.clone().sub(from).normalize();
    const end = from.clone().addScaledVector(dir, BEAM_RANGE);
    const hit = this.hooks.solidHit(from, end);
    const len = hit ? hit.distanceTo(from) : BEAM_RANGE;
    this.aimLine.visible = true;
    this.aimLine.position.copy(from);
    this.aimLine.lookAt(from.clone().add(dir));
    this.aimLine.scale.set(width, width, len);
    (this.aimLine.material as THREE.MeshBasicMaterial).opacity = opacity;
  }

  private fireBeam(pl: ReturnType<DarkHooks['player']>, k: number): void {
    const from = this.eye();
    const end = from.clone().addScaledVector(this.beamDir, BEAM_RANGE);
    const hit = this.hooks.solidHit(from, end);
    this.beamLen = hit ? hit.distanceTo(from) : BEAM_RANGE;
    const swell = Math.min(1, k * 8) * (1 - Math.max(0, k - 0.85) / 0.15);
    const w = 0.32 * swell * (1 + Math.sin(this.t * 50) * 0.08);
    const tip = this.placeBeam(from, this.beamDir, this.beamLen, w);
    if (hit && Math.random() < 0.2) this.vfx.poof(tip, 0.35, SMOKE);
    // Did it catch the hamster? (distance from the beam's line)
    if (!this.beamHit && pl.active) {
      const rel = pl.center.clone().sub(from);
      const along = rel.dot(this.beamDir);
      if (along > 0 && along < this.beamLen) {
        const off = rel.addScaledVector(this.beamDir, -along).length();
        if (off < 0.32 + w) {
          this.beamHit = true;
          this.hooks.damagePlayer(34, this.beamDir.clone().setY(0.35).normalize(), 6);
        }
      }
    }
  }

  /** Pose the beam meshes from `from` along `dir`. Returns the tip. */
  private placeBeam(from: THREE.Vector3, dir: THREE.Vector3, len: number, w: number): THREE.Vector3 {
    for (const [m, r] of [[this.beamCore, w * 0.55], [this.beamGlow, w * 1.5]] as const) {
      m.visible = true;
      m.position.copy(from);
      m.lookAt(from.clone().add(dir));
      m.scale.set(r, r, len);
    }
    const tip = from.clone().addScaledVector(dir, len);
    this.impact.visible = true;
    this.impact.position.copy(tip);
    this.impact.scale.setScalar(2.2 + Math.random() * 0.8);
    this.beamLight.position.copy(from).addScaledVector(dir, Math.min(len, 8));
    this.beamLight.intensity = 14 * Math.min(1, w / 0.25);
    return tip;
  }

  // ---- Nova / shockwave ring (runs on its own once started) ----
  private ringCenter = new THREE.Vector3();
  private ringMax = 13;

  private startRing(at: THREE.Vector3, max: number): void {
    this.ringCenter.copy(at);
    this.ringMax = max;
    this.novaR = 0.5;
    this.novaHit = false;
    audio.play('dark-nova', { at });
    this.hooks.shake(0.35);
    this.vfx.burst(at.clone().add(new THREE.Vector3(0, 0.4, 0)), new THREE.Color(0.6, 0.2, 1.4), 1.4);
  }

  private updateRing(dt: number, world: World): void {
    if (this.novaR < 0) return;
    const pl = this.hooks.player();
    this.novaR += dt * 14;
    this.novaRing.visible = true;
    this.novaRing.position.set(this.ringCenter.x, this.ringCenter.y + 0.15, this.ringCenter.z);
    this.novaRing.scale.set(this.novaR, 1, this.novaR);
    (this.novaRing.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - this.novaR / this.ringMax);
    // The ring is low: it only catches you if your feet are near the ground
    const pd = Math.hypot(pl.feet.x - this.ringCenter.x, pl.feet.z - this.ringCenter.z);
    const lowEnough = pl.feet.y - world.groundAt(pl.feet.x, pl.feet.z) < 0.55;
    if (!this.novaHit && pl.active && Math.abs(pd - this.novaR) < 0.7 && lowEnough) {
      this.novaHit = true;
      this.hooks.damagePlayer(28, pl.feet.clone().sub(this.ringCenter).setY(0).normalize().setY(0.5), 8);
    }
    if (this.novaR > this.ringMax) {
      this.novaRing.visible = false;
      this.novaR = -1;
    }
  }

  // ---- Shadow crystals (weak points) ----
  private updateCrystals(dt: number): void {
    const n = this.crystals.length;
    this.crystals.forEach((c, i) => {
      c.ang += dt * (this.phase === 3 ? 1.4 : 0.9);
      const a = c.ang + (i / Math.max(1, n)) * 0.0;
      const r = 3;
      c.mesh.position.set(this.pos.x + Math.cos(a) * r, this.pos.y + 1.2 + Math.sin(this.t * 2 + i) * 0.35, this.pos.z + Math.sin(a) * r);
      c.mesh.rotation.y += dt * 2;
      const gem = c.mesh.children[0];
      gem.scale.lerp(new THREE.Vector3(1.1, 2, 1.1), Math.min(1, dt * 10));
      (gem as THREE.Mesh).visible = this.state !== 'blinkOut' && this.state !== 'blinkIn';
    });
  }

  // ---- Shadow spikes ----
  private spawnSpike(at: THREE.Vector3): void {
    const scene = this.root.parent!;
    const marker = new THREE.Mesh(this.markerGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.3, 2.4), transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 }));
    marker.position.set(at.x, at.y + 0.05, at.z);
    marker.scale.setScalar(1.1);
    scene.add(marker);
    const spike = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(this.spikeGeo, this.spikeMat);
      const a = (i / 4) * Math.PI * 2 + Math.random();
      m.position.set(Math.cos(a) * 0.35 * (i ? 1 : 0), 0, Math.sin(a) * 0.35 * (i ? 1 : 0));
      m.rotation.set((Math.random() - 0.5) * 0.5, 0, (Math.random() - 0.5) * 0.5);
      m.scale.setScalar(i ? 0.6 + Math.random() * 0.3 : 1);
      spike.add(m);
    }
    spike.position.set(at.x, at.y - 1.8, at.z);
    spike.visible = false;
    scene.add(spike);
    this.spikes.push({ pos: at.clone(), t: 0, marker, spike, hit: false });
  }

  private updateSpikes(dt: number, world: World): void {
    const pl = this.hooks.player();
    const ERUPT = 1.15;
    for (let i = this.spikes.length - 1; i >= 0; i--) {
      const s = this.spikes[i];
      s.t += dt;
      const mm = s.marker.material as THREE.MeshBasicMaterial;
      if (s.t < ERUPT) {
        mm.opacity = 0.35 + 0.45 * Math.sin(s.t * (8 + s.t * 20)) ** 2;
        s.marker.scale.setScalar(1.1 - s.t * 0.2);
      } else {
        if (!s.spike.visible) {
          s.spike.visible = true;
          s.marker.visible = false;
          audio.play('thud', { at: s.pos, pitch: 0.7, vol: 0.8 });
          audio.play('hit-stone', { at: s.pos, pitch: 0.6 });
          // Caught standing in the circle?
          const pd = Math.hypot(pl.feet.x - s.pos.x, pl.feet.z - s.pos.z);
          if (pl.active && pd < 1.15 && pl.feet.y - world.groundAt(pl.feet.x, pl.feet.z) < 1.2) {
            this.hooks.damagePlayer(22, new THREE.Vector3(0, 1, 0), 6);
          }
        }
        const up = Math.min(1, (s.t - ERUPT) / 0.12);
        const down = Math.max(0, (s.t - ERUPT - 0.9) / 0.4);
        s.spike.position.y = s.pos.y - 1.8 + 1.8 * up - 1.8 * down;
      }
      if (s.t > ERUPT + 1.35) {
        s.marker.removeFromParent();
        (s.marker.material as THREE.Material).dispose();
        s.spike.removeFromParent();
        this.spikes.splice(i, 1);
      }
    }
  }

  private spawnBolt(from: THREE.Vector3, vel: THREE.Vector3): void {
    const mesh = new THREE.Group();
    mesh.add(new THREE.Mesh(this.boltGeo, this.boltMat));
    const g = new THREE.Sprite(this.glowMat);
    g.scale.setScalar(0.9);
    mesh.add(g);
    mesh.position.copy(from);
    this.root.parent!.add(mesh);
    this.bolts.push({ pos: from.clone(), vel, mesh, life: 5 });
  }

  private updateBolts(dt: number, world: World): void {
    const pl = this.hooks.player();
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      // Lazy homing: easy to outrun sideways, deadly if you stand still
      if (pl.active && b.life < 4.6) {
        const want = pl.center.clone().sub(b.pos).normalize().multiplyScalar(b.vel.length());
        const ang = b.vel.angleTo(want);
        const maxTurn = 1.1 * dt;
        if (ang > 1e-4) b.vel.lerp(want, Math.min(1, maxTurn / ang));
      }
      b.pos.addScaledVector(b.vel, dt);
      b.mesh.position.copy(b.pos);
      let done = b.life <= 0 || b.pos.y < world.groundAt(b.pos.x, b.pos.z);
      if (!done && pl.active && b.pos.distanceTo(pl.center) < 0.45) {
        this.hooks.damagePlayer(12, b.vel.clone().normalize(), 2);
        done = true;
      }
      if (done) {
        this.vfx.poof(b.pos, 0.35, SMOKE);
        b.mesh.removeFromParent();
        this.bolts.splice(i, 1);
      }
    }
  }

  private clearAttacks(): void {
    this.aimLine.visible = this.beamCore.visible = this.beamGlow.visible = this.impact.visible = false;
    this.novaWarn.visible = this.vortex.visible = false;
    this.beamLight.intensity = 0;
    for (const b of this.bolts) b.mesh.removeFromParent();
    this.bolts.length = 0;
  }

  dispose(): void {
    this.clearAttacks();
    this.novaRing.visible = false;
    this.novaR = -1;
    for (const c of this.crystals) c.mesh.removeFromParent();
    this.crystals.length = 0;
    for (const sp of this.spikes) { sp.marker.removeFromParent(); sp.spike.removeFromParent(); }
    this.spikes.length = 0;
    this.root.removeFromParent();
    for (const m of [this.aimLine, this.beamCore, this.beamGlow, this.impact, this.novaRing, this.novaWarn, this.beamLight, this.vortex]) m.removeFromParent();
  }
}
