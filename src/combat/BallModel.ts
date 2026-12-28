import { makeCheeseCar, type CheeseCarParts } from './CheeseCar';
import * as THREE from 'three';
import { seedGeometry, seedMaterial } from '../game/Items';
import { BALL, PRIMARIES, type PrimaryId } from './weapons';
import { brushedMetal, scuffedPlastic } from '../render/surfaceTextures';
import type { BallLook } from './balls';

const R = BALL.radius;

/**
 * Visual for the Battle Ball: a clear acrylic hamster ball that rolls freely,
 * wrapped by a self-levelling gimbal ring that carries twin seed blasters.
 * Used for the local player and for remote players.
 */
export class BallModel {
  readonly root = new THREE.Group();
  private readonly shell = new THREE.Group();
  private readonly gimbal = new THREE.Group();
  private readonly blasters: THREE.Group[] = [];
  private readonly barrels: THREE.Object3D[] = [];
  /** Per-weapon barrel variants: variants[weapon][blaster]. */
  private readonly variants: Record<PrimaryId, THREE.Group[]> = { seed: [], scatter: [], pea: [], bee: [] };
  private readonly tips: Record<PrimaryId, THREE.Object3D[]> = { seed: [], scatter: [], pea: [], bee: [] };
  private shown: PrimaryId = 'seed';
  private wanted: PrimaryId = 'seed';
  private extend = 1;
  private readonly coilMat: THREE.MeshStandardMaterial;
  readonly chargeLight = new THREE.PointLight(0x8cff5a, 0, 3, 2);
  private readonly flashes: THREE.Sprite[] = [];
  private readonly accentMat: THREE.MeshPhysicalMaterial;
  private readonly shellMat: THREE.MeshPhysicalMaterial;
  private readonly heatMat: THREE.MeshStandardMaterial;
  private readonly recoil = [0, 0];
  private readonly flashT = [0, 0];
  readonly muzzleLight = new THREE.PointLight(0xffc870, 0, 4, 2);

  constructor(accent = 0xff8a3d) {
    this.root.add(this.shell, this.gimbal);
    const paint = scuffedPlastic(0xffffff);
    this.accentMat = new THREE.MeshPhysicalMaterial({ color: accent, roughnessMap: paint.roughnessMap, normalMap: paint.normalMap, normalScale: new THREE.Vector2(0.3, 0.3), roughness: 1, clearcoat: 1, clearcoatRoughness: 0.12, metalness: 0.2 });
    this.shellMat = new THREE.MeshPhysicalMaterial({
      color: 0xeaf6ff, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.16, clearcoat: 1, clearcoatRoughness: 0.02,
      iridescence: 0.35, iridescenceIOR: 1.3, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4,
    });
    // Brushed/anodised metals with real roughness + normal detail
    const steel = brushedMetal(0x8a9098), gun = brushedMetal(0x3a3e44), brassT = brushedMetal(0xc9a24a);
    const metal = new THREE.MeshStandardMaterial({ ...steel, metalness: 1, normalScale: new THREE.Vector2(0.4, 0.4) });
    const dark = new THREE.MeshStandardMaterial({ ...gun, metalness: 0.7, normalScale: new THREE.Vector2(0.4, 0.4) });
    this.heatMat = new THREE.MeshStandardMaterial({ ...gun, metalness: 0.85, emissive: 0xff4a10, emissiveIntensity: 0 });
    this.coilMat = new THREE.MeshStandardMaterial({ color: 0x3d6b2a, metalness: 0.7, roughness: 0.3, emissive: 0x7cff4a, emissiveIntensity: 0 });
    const brass = new THREE.MeshStandardMaterial({ ...brassT, metalness: 1 });
    const petal = new THREE.MeshStandardMaterial({ color: 0xf2c21a, roughness: 0.6 });
    const pod = new THREE.MeshPhysicalMaterial({ color: 0x5f9a2f, roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.3 });
    const peaMat = new THREE.MeshStandardMaterial({ color: 0x8fd14f, roughness: 0.5 });
    const boreMat = new THREE.MeshBasicMaterial({ color: 0x050505 });
    const honey = new THREE.MeshPhysicalMaterial({ color: 0xe0a030, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2 });

    // --- Rolling shell ---
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(R, 56, 36), this.shellMat);
    sphere.renderOrder = 20;
    sphere.userData.noAO = true;
    this.shell.add(sphere);
    this.rolling.push(sphere);
    const seamMat = this.accentMat;
    for (const rot of [0, Math.PI / 2]) {
      const seam = new THREE.Mesh(new THREE.TorusGeometry(R, 0.018, 10, 96), seamMat);
      seam.rotation.y = rot;
      seam.castShadow = true;
      this.shell.add(seam);
      this.rolling.push(seam);
    }
    // Air vents (dark rings) so the roll reads clearly
    const vent = new THREE.TorusGeometry(0.024, 0.005, 6, 18);
    for (let i = 0; i < 26; i++) {
      const y = 1 - (i / 25) * 2, r = Math.sqrt(1 - y * y), th = i * 2.39996;
      const n = new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r);
      const v = new THREE.Mesh(vent, dark);
      v.position.copy(n).multiplyScalar(R);
      v.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      this.shell.add(v);
      this.rolling.push(v);
    }

    // --- Gimbal ring + blasters (stay upright, yaw toward the aim) ---
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R + 0.07, 0.03, 12, 96), metal);
    ring.rotation.x = Math.PI / 2;
    ring.castShadow = true;
    this.gimbal.add(ring);
    const glintTex = makeFlashTexture();
    for (const s of [-1, 1]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.08), metal);
      pylon.position.set(s * (R + 0.11), 0, 0);
      this.gimbal.add(pylon);
      const blaster = new THREE.Group();
      blaster.position.set(s * (R + 0.2), 0, 0);
      this.gimbal.add(blaster);
      this.blasters.push(blaster);

      const housing = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.22, 8, 16), this.accentMat);
      housing.rotation.x = Math.PI / 2;
      housing.castShadow = true;
      blaster.add(housing);
      const barrel = new THREE.Group();
      blaster.add(barrel);
      this.barrels.push(barrel);
      const variant = (id: PrimaryId, tipZ: number) => {
        const g = new THREE.Group();
        g.visible = id === 'seed';
        barrel.add(g);
        const tip = new THREE.Object3D();
        tip.position.z = tipZ;
        g.add(tip);
        this.variants[id].push(g);
        this.tips[id].push(tip);
        return g;
      };

      // 1 — Seed blaster: finned tube
      {
        const g = variant('seed', 0.48);
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.04, 0.3, 16), this.heatMat);
        tube.rotation.x = Math.PI / 2;
        tube.position.z = 0.27;
        g.add(tube);
        for (let f = 0; f < 4; f++) {
          const fin = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.009, 6, 18), dark);
          fin.position.z = 0.17 + f * 0.05;
          g.add(fin);
        }
        const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.05, 16), metal);
        muzzle.rotation.x = Math.PI / 2;
        muzzle.position.z = 0.43;
        g.add(muzzle);
        const bore = new THREE.Mesh(new THREE.CircleGeometry(0.022, 16), boreMat);
        bore.position.z = 0.4555;
        g.add(bore);
      }
      // 2 — Scattergun: stubby barrel, brass bell ringed with sunflower petals
      {
        const g = variant('scatter', 0.37);
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.07, 0.18, 18), this.heatMat);
        tube.rotation.x = Math.PI / 2;
        tube.position.z = 0.22;
        g.add(tube);
        const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.062, 0.09, 24, 1, true), brass);
        bell.material = brass.clone();
        (bell.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
        bell.rotation.x = Math.PI / 2;
        bell.position.z = 0.33;
        g.add(bell);
        const pg = new THREE.SphereGeometry(1, 10, 6);
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          const pm = new THREE.Mesh(pg, petal);
          pm.scale.set(0.022, 0.055, 0.008);
          pm.position.set(Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0.355);
          pm.rotation.z = a - Math.PI / 2;
          g.add(pm);
        }
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.012, 8, 24), brass);
        band.position.z = 0.15;
        g.add(band);
      }
      // 3 — Pea railgun: long rail with glowing coils and a pea-pod scope
      {
        const g = variant('pea', 0.66);
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.52, 12), metal);
        rail.rotation.x = Math.PI / 2;
        rail.position.z = 0.38;
        g.add(rail);
        const bore = new THREE.Mesh(new THREE.CircleGeometry(0.012, 12), boreMat);
        bore.position.z = 0.641;
        g.add(bore);
        for (let k = 0; k < 4; k++) {
          const coil = new THREE.Mesh(new THREE.TorusGeometry(0.045 - k * 0.004, 0.011, 8, 22), this.coilMat);
          coil.position.z = 0.2 + k * 0.1;
          g.add(coil);
        }
        const scope = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.2, 6, 12), pod);
        scope.rotation.x = Math.PI / 2;
        scope.scale.set(1, 1, 0.75);
        scope.position.set(0, 0.095, 0.2);
        g.add(scope);
        for (let k = 0; k < 3; k++) {
          const pea = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 8), peaMat);
          pea.position.set(0, 0.112, 0.12 + k * 0.075);
          g.add(pea);
        }
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.03, 16), new THREE.MeshPhysicalMaterial({ color: 0x9fd8ff, roughness: 0, metalness: 0.2, clearcoat: 1, emissive: 0x2a6080, emissiveIntensity: 0.6 }));
        lens.position.set(0, 0.095, 0.336);
        g.add(lens);
      }
      // 4 — Bee hive pod: hexagonal honey drum with a dark entrance
      {
        const g = variant('bee', 0.33);
        const hive = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.2, 6), honey);
        hive.rotation.x = Math.PI / 2;
        hive.rotation.y = Math.PI / 6;
        hive.position.z = 0.22;
        g.add(hive);
        for (const z of [0.16, 0.27]) {
          const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.091, 0.091, 0.022, 6), dark);
          stripe.rotation.x = Math.PI / 2;
          stripe.rotation.y = Math.PI / 6;
          stripe.position.z = z;
          g.add(stripe);
        }
        const hole = new THREE.Mesh(new THREE.CircleGeometry(0.04, 16), new THREE.MeshBasicMaterial({ color: 0x120c04 }));
        hole.position.z = 0.321;
        g.add(hole);
        const lip = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.01, 8, 20), honey);
        lip.position.z = 0.32;
        g.add(lip);
      }
      // Seed hopper: a clear drum full of seeds
      const hopper = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 20), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, roughness: 0.05, clearcoat: 1, depthWrite: false }));
      hopper.position.set(0, 0.12, -0.04);
      hopper.userData.noAO = true;
      blaster.add(hopper);
      const seeds = new THREE.InstancedMesh(seedGeometry(), seedMaterial, 9);
      const m = new THREE.Matrix4();
      for (let k = 0; k < 9; k++) {
        m.compose(new THREE.Vector3(Math.cos(k * 2.4) * 0.03, 0.08 + (k % 3) * 0.03, -0.04 + Math.sin(k * 2.4) * 0.03),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(k, k * 2, 0)), new THREE.Vector3(0.6, 0.6, 0.6));
        seeds.setMatrixAt(k, m);
      }
      blaster.add(seeds);
      const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTex, color: new THREE.Color(8, 6, 3), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      flash.scale.setScalar(0.35);
      flash.visible = false;
      flash.position.z = 0.48;
      barrel.add(flash);
      this.flashes.push(flash);
    }
    this.gimbal.add(this.muzzleLight);
    this.muzzleLight.position.set(0, 0.1, 0.5);
    this.gimbal.add(this.chargeLight);
    this.chargeLight.position.set(0, 0.15, 0.6);
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh && o !== sphere) (o as THREE.Mesh).castShadow = true; });
  }

  setAccent(hex: number): void {
    this.accentMat.color.setHex(hex);
  }

  /** Kick a barrel back and show a muzzle flash. */
  shot(barrel: number): void {
    this.recoil[barrel] = 1;
    this.flashT[barrel] = 0.05;
  }

  private extras: THREE.Group | null = null;
  /** The ball's shell, seams and vents (hidden when you drive the Cheese Car). */
  private readonly rolling: THREE.Object3D[] = [];
  private car: CheeseCarParts | null = null;
  private lastPos = new THREE.Vector3();
  private wheelSpin = 0;
  private finGroup: THREE.Group | null = null;
  private baseOpacity = 0.16;

  /** Apply a store ball variant: shell tint, trim and extras (fins / spikes / dots / gold). */
  setVariant(look: BallLook, accent: number): void {
    this.shellMat.color.setHex(look.shell);
    this.shellMat.iridescence = look.iridescence;
    this.baseOpacity = look.opacity;
    this.accentMat.color.setHex(look.trim ?? accent);
    this.accentMat.metalness = look.extras === 'gold' ? 1 : 0.2;
    this.accentMat.roughness = look.extras === 'gold' ? 0.25 : 1;
    this.extras?.removeFromParent();
    this.finGroup?.removeFromParent();
    this.car?.group.removeFromParent();
    this.car = null;
    for (const o of this.rolling) o.visible = look.extras !== 'cheese';
    // The car uses your own weapons, so the ball's gun ring goes away
    for (const o of this.gimbal.children) if (o !== this.muzzleLight && o !== this.chargeLight) o.visible = look.extras !== 'cheese';
    if (look.extras === 'cheese') {
      // The Cheese Car sits upright and points where it's driving (not where you aim)
      this.car = makeCheeseCar(R);
      this.root.add(this.car.group);
    }
    this.extras = new THREE.Group();
    this.shell.add(this.extras);
    const R2 = BALL.radius;
    if (look.extras === 'spikes') {
      const steel = new THREE.MeshStandardMaterial({ ...brushedMetal(0xb8bcc2), metalness: 1 });
      const cone = new THREE.ConeGeometry(0.04, 0.14, 10);
      for (let i = 0; i < 26; i++) {
        const y = 1 - (i / 25) * 2, r = Math.sqrt(1 - y * y), th = i * 2.39996;
        const n = new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r);
        const m = new THREE.Mesh(cone, steel);
        m.position.copy(n).multiplyScalar(R2 + 0.05);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
        m.castShadow = true;
        this.extras.add(m);
      }
    } else if (look.extras === 'dots') {
      const dot = new THREE.CircleGeometry(0.06, 20);
      const mat = new THREE.MeshPhysicalMaterial({ color: look.trim ?? 0xff4aa0, roughness: 0.3, clearcoat: 1, side: THREE.DoubleSide });
      for (let i = 0; i < 18; i++) {
        const y = 1 - (i / 17) * 2, r = Math.sqrt(1 - y * y), th = i * 2.39996;
        const n = new THREE.Vector3(Math.cos(th) * r, y, Math.sin(th) * r);
        const m = new THREE.Mesh(dot, mat);
        m.position.copy(n).multiplyScalar(R2 + 0.003);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
        this.extras.add(m);
      }
    } else if (look.extras === 'fins') {
      // Racing fins on the gimbal (they stay upright)
      this.finGroup = new THREE.Group();
      const finMat = new THREE.MeshPhysicalMaterial({ color: look.trim ?? 0xffb000, roughness: 0.3, clearcoat: 1, metalness: 0.3 });
      const sh = new THREE.Shape();
      sh.moveTo(0, 0); sh.lineTo(-0.28, 0.02); sh.lineTo(-0.34, 0.22); sh.lineTo(-0.1, 0.06); sh.closePath();
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.015, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 2 });
      for (const s of [-1, 1]) {
        const f = new THREE.Mesh(geo, finMat);
        f.rotation.y = Math.PI / 2;
        f.position.set(s * 0.18, 0.05, -R2 - 0.02);
        f.castShadow = true;
        this.finGroup.add(f);
      }
      this.gimbal.add(this.finGroup);
    } else if (look.extras === 'gold') {
      const gold = new THREE.MeshStandardMaterial({ color: 0xffc030, metalness: 1, roughness: 0.2, emissive: 0x3a2400, emissiveIntensity: 0.6 });
      for (const rot of [Math.PI / 4, -Math.PI / 4]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(R2 + 0.004, 0.012, 8, 80), gold);
        ring.rotation.y = rot;
        this.extras.add(ring);
      }
      const crown = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.02, 8, 24), gold);
      crown.rotation.x = Math.PI / 2;
      crown.position.y = R2 + 0.01;
      this.extras.add(crown);
    }
  }

  /** Swap barrels (retract, swap, extend). */
  setWeapon(id: PrimaryId): void {
    this.wanted = id;
  }

  muzzleWorld(i: number, out: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return this.tips[this.wanted][i].getWorldPosition(out);
  }

  update(dt: number, s: { center: THREE.Vector3; roll: THREE.Quaternion; aimYaw: number; aimPitch: [number, number]; heat: number; deploy: number; weapon?: PrimaryId; charge?: number; heading?: number; steer?: number; drift?: number }): void {
    if (this.car) {
      const heading = s.heading ?? s.aimYaw;
      const moved = s.center.clone().sub(this.lastPos).setY(0);
      const fwd = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
      if (moved.length() < 2) this.wheelSpin += (moved.dot(fwd) / (R * 0.3));
      for (const w of this.car.wheels) w.rotation.x = this.wheelSpin;
      this.car.group.rotation.y = heading;
      for (const f of this.car.front) f.rotation.y += ((s.steer ?? 0) * 0.5 - f.rotation.y) * (1 - Math.exp(-12 * dt));
      // Lean out of the turn while drifting, and squat a little
      const lean = -(s.drift ?? 0) * 0.12;
      this.car.body.rotation.z += (lean - this.car.body.rotation.z) * (1 - Math.exp(-8 * dt));
    }
    this.lastPos.copy(s.center);
    this.root.position.copy(s.center);
    this.shell.quaternion.copy(s.roll);
    this.gimbal.rotation.y = s.aimYaw;
    const scale = 0.15 + 0.85 * easeOutBack(s.deploy);
    this.root.scale.setScalar(scale);
    this.root.visible = s.deploy > 0.01;
    this.shellMat.opacity = this.baseOpacity * s.deploy;
    if (s.weapon) this.wanted = s.weapon;
    if (this.wanted !== this.shown) {
      this.extend -= dt * 9;
      if (this.extend <= 0) {
        this.extend = 0;
        this.shown = this.wanted;
        for (const id of PRIMARIES) for (const g of this.variants[id]) g.visible = id === this.shown;
        const tipZ = this.tips[this.shown][0].position.z;
        const green = this.shown === 'pea';
        for (const f of this.flashes) {
          f.position.z = tipZ;
          f.material.color.setRGB(green ? 3 : 8, green ? 9 : 6, green ? 2 : 3);
        }
      }
    } else this.extend = Math.min(1, this.extend + dt * 7);
    const charge = s.charge ?? 0;
    this.coilMat.emissiveIntensity = charge * charge * 7 + (charge > 0.98 ? Math.sin(performance.now() / 40) * 1.5 + 1.5 : 0);
    this.chargeLight.intensity = charge * 2.5;
    for (let i = 0; i < 2; i++) {
      this.blasters[i].rotation.x = -s.aimPitch[i];
      this.recoil[i] = Math.max(0, this.recoil[i] - dt * 12);
      this.barrels[i].position.z = -this.recoil[i] * (this.shown === 'scatter' ? 0.12 : 0.06) - (1 - this.extend) * 0.2;
      this.barrels[i].scale.set(1, 1, 0.1 + 0.9 * this.extend);
      this.flashT[i] -= dt;
      this.flashes[i].visible = this.flashT[i] > 0;
      this.flashes[i].material.rotation = Math.random() * 6;
    }
    this.heatMat.emissiveIntensity = Math.max(0, s.heat - 0.3) * 4;
    this.muzzleLight.intensity = Math.max(this.flashT[0], this.flashT[1]) > 0 ? 6 : 0;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry !== seedGeometry()) m.geometry.dispose();
    });
  }
}

function easeOutBack(t: number): number {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

let flashTex: THREE.Texture | null = null;
function makeFlashTexture(): THREE.Texture {
  if (flashTex) return flashTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,210,120,0.7)');
  g.addColorStop(1, 'rgba(255,150,50,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.translate(32, 32);
    ctx.rotate((i / 6) * Math.PI * 2);
    ctx.fillStyle = 'rgba(255,240,200,0.8)';
    ctx.beginPath();
    ctx.moveTo(-3, 0); ctx.lineTo(0, 30); ctx.lineTo(3, 0);
    ctx.fill();
    ctx.restore();
  }
  flashTex = new THREE.CanvasTexture(c);
  flashTex.colorSpace = THREE.SRGBColorSpace;
  return flashTex;
}
