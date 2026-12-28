import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { CONFIG } from '../game/config';
import { mulberry32, smoothstep } from '../util/noise';

const C = (hex: number) => new THREE.Color(hex);
const FOG_NIGHT = C(0x0a1020), FOG_DUSK = C(0xc98f6a), FOG_DAY = C(0xb8cfdf);
const HEMI_SKY_NIGHT = C(0x4a5f9e), HEMI_SKY_DAY = C(0x9fc0e8);
const HEMI_GROUND_NIGHT = C(0x0d0d14), HEMI_GROUND_DAY = C(0x5a4a32);
const SUN_LOW = C(0xffb27a), SUN_HIGH = C(0xfff4e2), MOON = C(0xa9bfff);

/**
 * Day/night: Preetham sky with clouds, a sun/moon directional light whose shadow
 * frustum follows the player, sky-derived environment lighting, stars and fireflies.
 * `time` is 0..1 where 0 = midnight and 0.5 = noon. Hamsters are nocturnal!
 */
export class SkySystem {
  time: number = CONFIG.day.startTime;
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.6);
  private readonly sky = new Sky();
  private readonly envSky = new Sky();
  private readonly envScene = new THREE.Scene();
  private readonly pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private lastEnvSunY = 99;
  private readonly stars: THREE.Points;
  private readonly moon: THREE.Mesh;
  private readonly fireflies: THREE.InstancedMesh;
  private readonly flyState: { anchor: THREE.Vector3; phase: number; speed: number }[] = [];
  private readonly sunDir = new THREE.Vector3();
  private daylight = 1;
  private elapsed = 0;

  constructor(
    private readonly scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    private readonly groundAt: (x: number, z: number) => number,
  ) {
    this.pmrem = new THREE.PMREMGenerator(renderer);

    this.sky.scale.setScalar(1800);
    this.sky.frustumCulled = false;
    const u = this.sky.material.uniforms;
    u.turbidity.value = 3.5;
    u.rayleigh.value = 1.2;
    u.mieCoefficient.value = 0.0022;
    u.mieDirectionalG.value = 0.82;
    if (u.cloudCoverage) u.cloudCoverage.value = 0.45;
    if (u.cloudDensity) u.cloudDensity.value = 0.5;
    scene.add(this.sky);

    this.envSky.scale.setScalar(50);
    Object.assign(this.envSky.material.uniforms.turbidity, { value: 5 });
    this.envSky.material.uniforms.rayleigh.value = 1.4;
    if (this.envSky.material.uniforms.showSunDisc) this.envSky.material.uniforms.showSunDisc.value = 0;
    this.envScene.add(this.envSky);

    scene.add(this.hemi);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const cam = this.sun.shadow.camera;
    cam.left = -30; cam.right = 30; cam.top = 30; cam.bottom = -30; cam.near = 1; cam.far = 220;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun, this.sun.target);

    scene.fog = new THREE.FogExp2(FOG_DAY.clone(), 0.0075);

    // Stars
    const rng = mulberry32(123);
    const starPos = new Float32Array(3000 * 3);
    for (let i = 0; i < 3000; i++) {
      const v = new THREE.Vector3(rng() - 0.5, rng() * 0.9 + 0.05, rng() - 0.5).normalize().multiplyScalar(1500);
      starPos.set([v.x, v.y, v.z], i * 3);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.stars.frustumCulled = false;
    scene.add(this.stars);

    this.moon = new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.7, 1.9), fog: false, transparent: true }));
    this.moon.frustumCulled = false;
    scene.add(this.moon);

    // Fireflies: tiny HDR-bright points that bloom at night
    const flies = 70;
    this.fireflies = new THREE.InstancedMesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(10, 11, 3) }), flies);
    this.fireflies.frustumCulled = false;
    for (let i = 0; i < flies; i++) this.flyState.push({ anchor: new THREE.Vector3(1e9, 0, 0), phase: rng() * 100, speed: 0.3 + rng() * 0.6 });
    scene.add(this.fireflies);
  }

  advance(dt: number): void {
    this.time = (this.time + dt / CONFIG.day.lengthSec) % 1;
  }

  get isNight(): boolean {
    return this.daylight < 0.3;
  }

  get light(): number {
    return this.daylight;
  }

  get sunDirection(): THREE.Vector3 {
    return this.sunDir;
  }

  get clock(): string {
    const mins = Math.floor(this.time * 24 * 60);
    return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
  }

  /** Underground: no sky, no sun, dark warm fog. */
  underground = false;
  /** Deep Caverns lighting: zone-tinted fog and exposure (null = the cramped burrow look). */
  /** `day`: an outdoor level in daylight (a bright sky-coloured background instead of black). */
  cave: { fog: THREE.Color; density: number; exposure: number; hemi: number; day?: boolean } | null = null;
  private readonly dayBg = new THREE.Color();
  /** Heaven: bright golden-white haze hides the world far below. */
  heaven = false;
  /** The Shadowlands: eternal violet dusk under a huge pale moon. */
  shadow = false;
  private readonly shadowBg = new THREE.Color(0x0c0614);

  update(dt: number, focus: THREE.Vector3, camera: THREE.Camera, renderer: THREE.WebGLRenderer): void {
    this.elapsed += dt;
    const ang = (this.time - 0.25) * Math.PI * 2; // sunrise 06:00
    const elev = Math.sin(ang);
    const az = ang * 0.9 + 0.6;
    this.sunDir.set(Math.cos(az) * Math.cos(Math.asin(elev)), elev, Math.sin(az) * Math.cos(Math.asin(elev))).normalize();
    const d = smoothstep(-0.1, 0.22, elev);
    this.daylight = d;
    const golden = smoothstep(0.45, 0.05, elev) * d;

    // Sky dome follows the camera
    this.sky.position.copy(camera.position);
    const su = this.sky.material.uniforms;
    su.sunPosition.value.copy(this.sunDir);
    if (su.time) su.time.value = this.elapsed;

    // Light: the sun by day, the moon by night (opposite side of the sky)
    const lightDir = d > 0.02 ? this.sunDir.clone() : this.sunDir.clone().negate();
    lightDir.y = Math.max(lightDir.y, 0.25);
    lightDir.normalize();
    const texel = 60 / this.sun.shadow.mapSize.x;
    const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(fx, focus.y, fz);
    this.sun.position.set(fx, focus.y, fz).addScaledVector(lightDir, 120);
    this.sun.color.copy(MOON).lerp(SUN_HIGH, d).lerp(SUN_LOW, golden * 0.8);
    this.sun.intensity = THREE.MathUtils.lerp(0.9, 2.3, d);

    this.hemi.color.copy(HEMI_SKY_NIGHT).lerp(HEMI_SKY_DAY, d);
    this.hemi.groundColor.copy(HEMI_GROUND_NIGHT).lerp(HEMI_GROUND_DAY, d);
    this.hemi.intensity = THREE.MathUtils.lerp(1.1, 0.28, d);

    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(FOG_NIGHT).lerp(FOG_DAY, d).lerp(FOG_DUSK, golden * 0.6);
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.35, 0.5, d);
    renderer.toneMappingExposure = THREE.MathUtils.lerp(1.35, 0.48, d);

    // Re-bake environment lighting when the sun has moved enough
    if (Math.abs(this.sunDir.y - this.lastEnvSunY) > 0.025) {
      this.lastEnvSunY = this.sunDir.y;
      this.envSky.material.uniforms.sunPosition.value.copy(this.sunDir);
      const rt = this.pmrem.fromScene(this.envScene as unknown as THREE.Scene, 0, 0.1, 100);
      this.envRT?.dispose();
      this.envRT = rt;
      this.scene.environment = rt.texture;
    }

    // Night sky
    const night = 1 - d;
    this.stars.position.copy(camera.position);
    (this.stars.material as THREE.PointsMaterial).opacity = smoothstep(0.4, 1, night);
    this.moon.position.copy(camera.position).addScaledVector(this.sunDir, -1300);
    (this.moon.material as THREE.MeshBasicMaterial).opacity = smoothstep(0.3, 0.8, night);
    this.moon.visible = this.moon.position.y > camera.position.y - 50;

    this.updateFireflies(focus, night);

    this.sky.visible = !this.underground;
    if (this.underground) {
      this.sun.intensity = 0;
      this.hemi.color.setHex(0x6a5848);
      this.hemi.groundColor.setHex(0x1a120c);
      this.hemi.intensity = 0.35;
      const cv = this.cave;
      fog.color.copy(cv ? cv.fog : new THREE.Color(0x0e0a07));
      fog.density = cv ? cv.density : 0.075;
      this.scene.environmentIntensity = 0.06;
      renderer.toneMappingExposure = cv ? cv.exposure : 1.15;
      if (cv) {
        this.hemi.color.setHex(0x5a6a80);
        this.hemi.groundColor.setHex(0x14100c);
        this.hemi.intensity = cv.hemi;
        if (cv.day) { this.hemi.color.setHex(0xf0f6ff); this.hemi.groundColor.setHex(0x6a8a4a); this.scene.environmentIntensity = 0.5; }
      }
      this.stars.visible = false;
      this.moon.visible = false;
      this.fireflies.visible = false;
    } else if (this.heaven) {
      this.sky.visible = true;
      this.sun.intensity = 2.2;
      this.sun.color.setHex(0xfff1d8);
      this.hemi.color.setHex(0xfff6e8);
      this.hemi.groundColor.setHex(0xd8d0ff);
      this.hemi.intensity = 0.9;
      fog.color.setHex(0xfff2df);
      fog.density = 0.022;
      this.scene.environmentIntensity = 0.6;
      renderer.toneMappingExposure = 0.55;
      this.stars.visible = false;
      this.moon.visible = false;
      this.fireflies.visible = false;
    } else if (this.shadow) {
      this.sky.visible = false;
      this.sun.color.setHex(0xb49aff);
      this.sun.intensity = 0.95;
      this.hemi.color.setHex(0x6a4aa8);
      this.hemi.groundColor.setHex(0x120a18);
      this.hemi.intensity = 0.75;
      fog.color.setHex(0x1c0f2a);
      fog.density = 0.016;
      this.scene.environmentIntensity = 0.12;
      renderer.toneMappingExposure = 1.05;
      this.stars.visible = true;
      (this.stars.material as THREE.PointsMaterial).opacity = 0.9;
      this.moon.visible = true;
      this.moon.position.copy(camera.position).add(new THREE.Vector3(-500, 650, 900));
      (this.moon.material as THREE.MeshBasicMaterial).opacity = 1;
      (this.moon.material as THREE.MeshBasicMaterial).color.setRGB(1.5, 1.1, 2.2);
      this.fireflies.visible = false;
    } else {
      fog.density = 0.0075;
      this.stars.visible = true;
    }
    if (!this.shadow) (this.moon.material as THREE.MeshBasicMaterial).color.setRGB(1.6, 1.7, 1.9);
    this.scene.background = this.shadow && !this.underground && !this.heaven ? this.shadowBg : this.underground && this.cave?.day ? this.dayBg.copy(fog.color) : null;
  }

  private updateFireflies(focus: THREE.Vector3, night: number): void {
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const t = this.elapsed;
    const vis = smoothstep(0.55, 0.9, night);
    this.fireflies.visible = vis > 0.01;
    if (!this.fireflies.visible) return;
    this.flyState.forEach((f, i) => {
      if (f.anchor.distanceTo(focus) > 28) {
        const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 22;
        const x = focus.x + Math.cos(a) * r, z = focus.z + Math.sin(a) * r;
        f.anchor.set(x, this.groundAt(x, z) + 0.6 + Math.random() * 2.2, z);
      }
      const ph = f.phase + t * f.speed;
      p.set(f.anchor.x + Math.sin(ph * 1.3) * 1.2, f.anchor.y + Math.sin(ph * 2.1) * 0.4, f.anchor.z + Math.cos(ph * 0.9) * 1.2);
      const blink = Math.max(0, Math.sin(ph * 3.7)) ** 3;
      m.compose(p, new THREE.Quaternion(), new THREE.Vector3(1, 1, 1).multiplyScalar(vis * (0.25 + blink)));
      this.fireflies.setMatrixAt(i, m);
    });
    this.fireflies.instanceMatrix.needsUpdate = true;
  }
}
