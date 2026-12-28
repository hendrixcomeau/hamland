import * as THREE from 'three';
import type { Particles } from '../game/Particles';
import type { World } from '../world/World';

/**
 * Explosion + destruction VFX, built from layered elements like a real game's
 * effect: (1) a churning, noise-displaced fireball that burns out, (2) smoke
 * volumes that rise and dissolve, (3) a ground shockwave ring + dust skirt,
 * (4) a bright flash + light pulse, (5) physical debris chunks that bounce,
 * spin and trail smoke, (6) sparks/embers from the shared particle system.
 *
 * Everything is pooled so big chain reactions stay cheap.
 */

// Compact 3D simplex noise (Ashima / Ian McEwan, MIT)
const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1./289.))*289.;}
vec4 mod289(vec4 x){return x-floor(x*(1./289.))*289.;}
vec4 permute(vec4 x){return mod289(((x*34.)+1.)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1./6.,1./3.);const vec4 D=vec4(0.,.5,1.,2.);
  vec3 i=floor(v+dot(v,C.yyy));vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz);vec3 l=1.-g;vec3 i1=min(g.xyz,l.zxy);vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx;vec3 x2=x0-i2+C.yyy;vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.,i1.z,i2.z,1.))+i.y+vec4(0.,i1.y,i2.y,1.))+i.x+vec4(0.,i1.x,i2.x,1.));
  float n_=.142857142857;vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.*floor(p*ns.z*ns.z);vec4 x_=floor(j*ns.z);vec4 y_=floor(j-7.*x_);
  vec4 x=x_*ns.x+ns.yyyy;vec4 y=y_*ns.x+ns.yyyy;vec4 h=1.-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy);vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.+1.;vec4 s1=floor(b1)*2.+1.;vec4 sh=-step(h,vec4(0.));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x);vec3 p1=vec3(a0.zw,h.y);vec3 p2=vec3(a1.xy,h.z);vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.);m=m*m;
  return 42.*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

const VOLUME_VERT = /* glsl */ `
uniform float uAge; uniform float uSeed; uniform float uTurb;
varying float vN; varying vec3 vNormal; varying vec3 vView;
${NOISE}
void main(){
  vec3 p = position;
  float n = snoise(p * 1.6 + vec3(uSeed, uSeed * 0.7 - uAge * 1.8, uSeed * 1.3));
  float n2 = snoise(p * 4.2 + vec3(-uAge * 2.5, uSeed, 0.0)) * 0.45;
  float d = (n + n2) * uTurb;
  vN = n * 0.55 + n2 * 0.35 + 0.5;
  p *= 1.0 + d;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

/** Fire: blackbody ramp driven by noise + age, dissolving from the edges in. */
const FIRE_FRAG = /* glsl */ `
uniform float uAge; uniform float uHeat; uniform vec3 uTint;
varying float vN; varying vec3 vNormal; varying vec3 vView;
void main(){
  float facing = clamp(dot(vNormal, vView), 0.0, 1.0);
  float t = clamp(vN * 0.9 + facing * 0.5 - uAge * 1.1, 0.0, 1.0);
  // Soft burn-out dissolve + soft silhouette (no hard polygon edges)
  float cut = vN + facing * 0.4 - (uAge * 1.5 - 0.2);
  float a = smoothstep(0.0, 0.35, cut) * smoothstep(0.0, 0.45, facing);
  if (a < 0.01) discard;
  vec3 deep = vec3(0.55, 0.06, 0.01), mid = vec3(1.0, 0.36, 0.04), hot = vec3(1.0, 0.86, 0.55);
  vec3 c = mix(deep, mid, smoothstep(0.0, 0.55, t));
  c = mix(c, hot, smoothstep(0.5, 1.0, t));
  c *= uTint * (1.2 + 4.5 * t * t) * uHeat * a;
  gl_FragColor = vec4(c, 1.0);
}`;

/** Smoke: soft, lit from above, alpha by facing + noise, dissolves with age. */
const SMOKE_FRAG = /* glsl */ `
uniform float uAge; uniform vec3 uColor; uniform float uOpacity; uniform float uEmber; uniform vec3 uSunColor;
varying float vN; varying vec3 vNormal; varying vec3 vView;
void main(){
  float facing = clamp(dot(vNormal, vView), 0.0, 1.0);
  float cut = vN - uAge * 1.2 + 0.25;
  float a = smoothstep(0.0, 0.6, cut) * smoothstep(0.05, 0.85, facing) * uOpacity;
  if (a < 0.01) discard;
  float light = 0.55 + 0.45 * clamp(vNormal.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 c = uColor * light * (0.6 + 0.4 * uSunColor) * (0.85 + 0.3 * vN);
  // Underside glows with leftover fire early on
  c += vec3(1.0, 0.35, 0.08) * uEmber * smoothstep(0.3, 1.0, vN) * (1.0 - facing * 0.5) * 3.0;
  gl_FragColor = vec4(c, a);
}`;

interface Volume { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; fireMat: THREE.ShaderMaterial; smokeMat: THREE.ShaderMaterial; age: number; life: number; size: number; vel: THREE.Vector3; grow: number; kind: 'fire' | 'smoke'; active: boolean; ember: number }
interface Ring { mesh: THREE.Mesh; age: number; life: number; size: number; active: boolean }
interface Flash { sprite: THREE.Sprite; age: number; life: number; size: number; active: boolean }
interface LightPulse { light: THREE.PointLight; age: number; life: number; peak: number; active: boolean }
interface Chunk { pos: THREE.Vector3; vel: THREE.Vector3; rot: THREE.Euler; spin: THREE.Vector3; scale: THREE.Vector3; life: number; age: number; color: THREE.Color; smoke: boolean; burning: boolean; rest: boolean }

export type ShatterKind = 'wood' | 'metal' | 'fungus' | 'straw' | 'glass' | 'plant' | 'stone' | 'soda';

const MAX_CHUNKS = 320;

export class Explosions {
  private readonly volumes: Volume[] = [];
  private readonly rings: Ring[] = [];
  private readonly flashes: Flash[] = [];
  private readonly lights: LightPulse[] = [];
  private readonly chunks: Chunk[] = [];
  private readonly chunkMesh: THREE.InstancedMesh;
  private readonly shardMesh: THREE.InstancedMesh;
  private readonly volGeo = new THREE.IcosahedronGeometry(1, 20);
  private time = 0;

  constructor(private readonly scene: THREE.Scene, private readonly world: World, private readonly particles: Particles) {
    // Pools
    for (let i = 0; i < 40; i++) this.volumes.push(this.makeVolume());
    const ringTex = ringTexture();
    for (let i = 0; i < 8; i++) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
        map: ringTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(2.5, 1.6, 1.0),
        polygonOffset: true, polygonOffsetFactor: -6,
      }));
      mesh.visible = false;
      mesh.renderOrder = 5;
      scene.add(mesh);
      this.rings.push({ mesh, age: 0, life: 0.4, size: 1, active: false });
    }
    const flashTex = flashTexture();
    for (let i = 0; i < 8; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, color: new THREE.Color(14, 10, 6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      sprite.visible = false;
      sprite.renderOrder = 6;
      scene.add(sprite);
      this.flashes.push({ sprite, age: 0, life: 0.12, size: 1, active: false });
    }
    for (let i = 0; i < 3; i++) {
      const light = new THREE.PointLight(0xffa050, 0, 14, 1.6);
      scene.add(light);
      this.lights.push({ light, age: 0, life: 0.5, peak: 0, active: false });
    }
    // Debris: chunky blocks and thin shards, per-instance colours
    const chunkGeo = new THREE.DodecahedronGeometry(1, 0).scale(1, 0.7, 0.85);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, vertexColors: false });
    this.chunkMesh = new THREE.InstancedMesh(chunkGeo, mat, MAX_CHUNKS);
    this.chunkMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CHUNKS * 3), 3);
    this.chunkMesh.count = 0;
    this.chunkMesh.frustumCulled = false;
    this.chunkMesh.castShadow = true;
    scene.add(this.chunkMesh);
    const shardGeo = new THREE.BoxGeometry(0.35, 0.12, 1.6);
    this.shardMesh = new THREE.InstancedMesh(shardGeo, new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.2 }), MAX_CHUNKS);
    this.shardMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CHUNKS * 3), 3);
    this.shardMesh.count = 0;
    this.shardMesh.frustumCulled = false;
    this.shardMesh.castShadow = true;
    scene.add(this.shardMesh);
  }

  private makeVolume(): Volume {
    const fireMat = new THREE.ShaderMaterial({
      uniforms: { uAge: { value: 0 }, uSeed: { value: 0 }, uTurb: { value: 0.24 }, uHeat: { value: 1 }, uTint: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: VOLUME_VERT, fragmentShader: FIRE_FRAG, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    });
    const smokeMat = new THREE.ShaderMaterial({
      uniforms: { uAge: { value: 0 }, uSeed: { value: 0 }, uTurb: { value: 0.3 }, uColor: { value: new THREE.Color(0.2, 0.19, 0.18) }, uOpacity: { value: 0.85 }, uEmber: { value: 0 }, uSunColor: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: VOLUME_VERT, fragmentShader: SMOKE_FRAG, transparent: true, depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.volGeo, fireMat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return { mesh, mat: fireMat, fireMat, smokeMat, age: 0, life: 1, size: 1, vel: new THREE.Vector3(), grow: 1, kind: 'fire', active: false, ember: 0 };
  }

  private acquireVolume(kind: 'fire' | 'smoke'): Volume {
    let v = this.volumes.find((x) => !x.active);
    if (!v) v = this.volumes.reduce((a, b) => (a.age / a.life > b.age / b.life ? a : b));
    v.active = true;
    v.kind = kind;
    v.age = 0;
    v.mat = kind === 'fire' ? v.fireMat : v.smokeMat;
    v.mesh.material = v.mat;
    v.mesh.renderOrder = kind === 'smoke' ? 3 : 4;
    v.mat.uniforms.uSeed.value = Math.random() * 100;
    v.mesh.visible = true;
    return v;
  }

  private ring(at: THREE.Vector3, size: number, color?: THREE.Color): void {
    const r = this.rings.find((x) => !x.active) ?? this.rings[0];
    r.active = true; r.age = 0; r.size = size; r.life = 0.45;
    r.mesh.position.copy(at);
    r.mesh.position.y = this.world.groundAt(at.x, at.z) + 0.03;
    (r.mesh.material as THREE.MeshBasicMaterial).color.copy(color ?? new THREE.Color(2.5, 1.6, 1.0));
    r.mesh.visible = at.y - r.mesh.position.y < size * 1.2;
  }

  private flash(at: THREE.Vector3, size: number, color?: THREE.Color): void {
    const f = this.flashes.find((x) => !x.active) ?? this.flashes[0];
    f.active = true; f.age = 0; f.size = size; f.life = 0.13;
    f.sprite.position.copy(at);
    f.sprite.material.color.copy(color ?? new THREE.Color(14, 10, 6));
    f.sprite.visible = true;
  }

  private pulse(at: THREE.Vector3, peak: number, color = 0xffa050, life = 0.5): void {
    const l = this.lights.reduce((a, b) => (!a.active ? a : !b.active ? b : a.age > b.age ? a : b));
    l.active = true; l.age = 0; l.life = life; l.peak = peak;
    l.light.color.setHex(color);
    l.light.position.copy(at).add(new THREE.Vector3(0, 0.6, 0));
  }

  private debris(at: THREE.Vector3, n: number, speed: number, colors: number[], o: { shards?: boolean; size?: number; burning?: boolean; up?: number; spread?: number; life?: number } = {}): void {
    for (let i = 0; i < n; i++) {
      if (this.chunks.length >= MAX_CHUNKS) this.chunks.shift();
      const dir = new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize().multiplyScalar(o.spread ?? 1);
      dir.y = (o.up ?? 1) * (0.5 + Math.random());
      const s = (o.size ?? 0.05) * (0.5 + Math.random());
      this.chunks.push({
        pos: at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.2, 0.05, (Math.random() - 0.5) * 0.2)),
        vel: dir.normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.8)),
        rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        spin: new THREE.Vector3((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20),
        scale: o.shards ? new THREE.Vector3(s * 0.5, s * 0.5, s * (0.8 + Math.random())) : new THREE.Vector3(s, s, s),
        life: (o.life ?? 3) + Math.random(), age: 0,
        color: new THREE.Color(colors[i % colors.length]).multiplyScalar(0.75 + Math.random() * 0.4),
        smoke: !!o.burning && Math.random() < 0.6, burning: !!o.burning && Math.random() < 0.5, rest: false,
      });
      (this.chunks[this.chunks.length - 1] as Chunk & { shard?: boolean }).shard = !!o.shards;
    }
  }

  // ---------------------------------------------------------------------------
  // Public effects
  // ---------------------------------------------------------------------------

  /**
   * A full fireball explosion. `radius` is the gameplay blast radius; visuals scale with it.
   * `tint` shifts the fireball colour (e.g. green for fizzy soda).
   */
  explosion(at: THREE.Vector3, radius: number, o: { tint?: THREE.Color; debrisColors?: number[] } = {}): void {
    const s = radius / 2.6;
    // 1. Fireball core + 2 lobes
    for (let i = 0; i < 3; i++) {
      const v = this.acquireVolume('fire');
      v.life = 0.55 + Math.random() * 0.25 + s * 0.15;
      v.size = s * (i === 0 ? 0.95 : 0.55 + Math.random() * 0.25);
      v.grow = 1;
      v.vel.set((Math.random() - 0.5) * 1.5 * s, (1.2 + Math.random()) * s, (Math.random() - 0.5) * 1.5 * s);
      v.mesh.position.copy(at).add(i === 0 ? new THREE.Vector3() : new THREE.Vector3((Math.random() - 0.5) * s, Math.random() * 0.4 * s, (Math.random() - 0.5) * s));
      (v.mat.uniforms.uTint.value as THREE.Color).copy(o.tint ?? new THREE.Color(1, 1, 1));
      v.mat.uniforms.uHeat.value = 1;
    }
    // 2. Smoke column: several volumes that rise, swell and dissolve
    for (let i = 0; i < 6; i++) {
      const v = this.acquireVolume('smoke');
      v.life = 2 + Math.random() * 1.2 + s * 0.5;
      v.size = s * (0.35 + Math.random() * 0.25);
      v.grow = 1.3 + Math.random() * 0.7;
      v.ember = 1;
      v.age = -(0.12 + i * 0.05 + Math.random() * 0.08); // smoke rolls out after the fireball
      v.mesh.visible = false;
      v.vel.set((Math.random() - 0.5) * 0.8 * s, (0.6 + i * 0.3 + Math.random() * 0.4) * s, (Math.random() - 0.5) * 0.8 * s);
      v.mesh.position.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 0.6 * s, 0.1 + i * 0.12 * s, (Math.random() - 0.5) * 0.6 * s));
      const g = 0.28 + Math.random() * 0.12;
      (v.mat.uniforms.uColor.value as THREE.Color).setRGB(g, g * 0.95, g * 0.9);
      v.mat.uniforms.uOpacity.value = 0.7;
    }
    // 3. Shockwave + dust skirt
    this.ring(at, radius * 1.3);
    const ground = at.clone();
    ground.y = this.world.groundAt(at.x, at.z) + 0.05;
    if (at.y - ground.y < radius) {
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        this.particles.emit('spore', ground.clone().add(new THREE.Vector3(Math.cos(a) * 0.7 * s, 0, Math.sin(a) * 0.7 * s)), 1, new THREE.Vector3(Math.cos(a) * 3.5, 0.2, Math.sin(a) * 3.5), 0.3);
      }
      this.particles.emit('dirt', ground, Math.round(18 * s), new THREE.Vector3(0, 3, 0), 1.6);
    }
    // 4. Flash + light
    this.flash(at, radius * 1.3, new THREE.Color(6, 4.4, 2.8));
    this.pulse(at, 70 * s, 0xffa050, 0.55);
    // 5. Debris: burning chunks with smoke trails
    this.debris(at, Math.round(10 * s + 4), 6 * Math.sqrt(s), o.debrisColors ?? [0x3a2a1c, 0x5a4330, 0x2a2420], { burning: true, size: 0.05 * Math.sqrt(s), up: 1.4 });
    // 6. Sparks + embers
    this.particles.emit('spark', at, Math.round(30 * s), new THREE.Vector3(0, 2, 0), 2);
    this.particles.emit('sparkle', at, Math.round(12 * s), new THREE.Vector3(0, 1.5, 0), 1.4);
  }

  /** Something breaking apart (no fire): chunks/shards in its colours + a matching puff. */
  shatter(at: THREE.Vector3, kind: ShatterKind, size: number, colors?: number[]): void {
    const C: Record<ShatterKind, number[]> = {
      wood: [0x8a6440, 0xb48a5a, 0x5a3e26, 0xd2b07a], metal: [0x9aa0a6, 0x6a7078, 0xc8ccd0], fungus: [0xd8c8a8, 0xb03020, 0xf0e8d8],
      straw: [0xd8b860, 0xb89040, 0xe8d090], glass: [0xe8f6ff, 0xc8e8ff], plant: [0x4f7f2a, 0x6c9a35, 0xf2c21a], stone: [0x8a867e, 0x6a665e], soda: [0xd8202a, 0xe8e8e8, 0x9aa0a6],
    };
    const cols = colors ?? C[kind];
    const shards = kind === 'wood' || kind === 'glass' || kind === 'metal' || kind === 'straw' || kind === 'soda';
    this.debris(at, Math.round(10 + size * 16), 3 + size * 2.5, cols, { shards, size: 0.03 + size * 0.03, up: 1.2, life: 2.5 });
    // A soft puff volume in the material's colour
    const v = this.acquireVolume('smoke');
    v.life = 0.9 + size * 0.4;
    v.size = 0.25 + size * 0.35;
    v.grow = 2;
    v.ember = 0;
    v.vel.set(0, 0.5, 0);
    v.mesh.position.copy(at);
    const tint = new THREE.Color(kind === 'fungus' ? 0xcfc59a : kind === 'wood' ? 0x8a7a66 : kind === 'straw' ? 0xc8b078 : kind === 'plant' ? 0x6a8a4a : 0x9a9a9a);
    (v.mat.uniforms.uColor.value as THREE.Color).copy(tint).multiplyScalar(0.7);
    v.mat.uniforms.uOpacity.value = 0.55;
    if (kind === 'glass') this.particles.emit('sparkle', at, 20, new THREE.Vector3(0, 1, 0), 1.2);
    if (kind === 'fungus') this.particles.emit('spore', at, 16, new THREE.Vector3(0, 1, 0), 1);
    if (kind === 'wood' || kind === 'straw') this.particles.emit('chip', at, 14, new THREE.Vector3(0, 2, 0), 1.2);
    this.ring(at, 0.6 + size, new THREE.Color(0.8, 0.75, 0.65));
  }

  /** Small cartoon "poof" (a creature fleeing in a cloud of dust). */
  poof(at: THREE.Vector3, size = 0.5, color?: THREE.Color): void {
    for (let i = 0; i < 3; i++) {
      const v = this.acquireVolume('smoke');
      v.life = 0.8 + Math.random() * 0.3;
      v.size = size * (0.4 + Math.random() * 0.3);
      v.grow = 2.2;
      v.ember = 0;
      v.vel.set((Math.random() - 0.5) * 1.2, 0.4 + Math.random() * 0.4, (Math.random() - 0.5) * 1.2);
      v.mesh.position.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 0.3, Math.random() * 0.2, (Math.random() - 0.5) * 0.3));
      if (color) (v.mat.uniforms.uColor.value as THREE.Color).copy(color);
      else (v.mat.uniforms.uColor.value as THREE.Color).setRGB(0.6, 0.56, 0.5);
      v.mat.uniforms.uOpacity.value = 0.6;
    }
  }

  /** Coloured energy burst (loot opening, power-ups). No damage, no debris. */
  burst(at: THREE.Vector3, color: THREE.Color, size = 1): void {
    const v = this.acquireVolume('fire');
    v.life = 0.4;
    v.size = 0.18 * size;
    v.grow = 1;
    v.vel.set(0, 0.8, 0);
    v.mesh.position.copy(at);
    (v.mat.uniforms.uTint.value as THREE.Color).copy(color).multiplyScalar(0.5);
    this.ring(at, 0.9 * size, color.clone().multiplyScalar(2));
    this.flash(at, 0.7 * size, color.clone().multiplyScalar(4));
    this.pulse(at, 25 * size, color.getHex(), 0.6);
  }

  // ---------------------------------------------------------------------------

  update(dt: number, camera: THREE.Camera, sunColor?: THREE.Color): void {
    this.time += dt;
    for (const v of this.volumes) {
      if (!v.active) continue;
      v.age += dt;
      if (v.age < 0) continue;
      v.mesh.visible = true;
      const k = v.age / v.life;
      if (k >= 1) { v.active = false; v.mesh.visible = false; continue; }
      v.mesh.position.addScaledVector(v.vel, dt);
      v.vel.multiplyScalar(Math.exp(-dt * (v.kind === 'fire' ? 3 : 0.8)));
      if (v.kind === 'smoke') v.vel.y += dt * 0.3;
      // Fire: fast punch-out then hold; smoke: slow swell
      const scale = v.kind === 'fire'
        ? v.size * (1 - Math.pow(1 - Math.min(1, k * 4), 3)) * (1 + k * 0.4)
        : v.size * (0.6 + v.grow * (1 - Math.pow(1 - k, 2)));
      v.mesh.scale.setScalar(Math.max(0.001, scale));
      v.mesh.rotation.y += dt * 0.4;
      v.mat.uniforms.uAge.value = v.kind === 'fire' ? k : k * 0.95;
      if (v.kind === 'fire') v.mat.uniforms.uHeat.value = 1 - k * 0.6;
      else {
        v.mat.uniforms.uEmber.value = v.ember * Math.max(0, 1 - k * 4);
        if (sunColor) (v.mat.uniforms.uSunColor.value as THREE.Color).copy(sunColor);
      }
    }
    for (const r of this.rings) {
      if (!r.active) continue;
      r.age += dt;
      const k = r.age / r.life;
      if (k >= 1) { r.active = false; r.mesh.visible = false; continue; }
      r.mesh.scale.setScalar(r.size * (0.15 + 0.85 * (1 - Math.pow(1 - k, 3))));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - k) * (1 - k);
    }
    for (const f of this.flashes) {
      if (!f.active) continue;
      f.age += dt;
      const k = f.age / f.life;
      if (k >= 1) { f.active = false; f.sprite.visible = false; continue; }
      f.sprite.scale.setScalar(f.size * (0.6 + k * 0.6));
      f.sprite.material.opacity = 1 - k;
      f.sprite.material.rotation = this.time * 3;
    }
    for (const l of this.lights) {
      if (!l.active) { l.light.intensity = 0; continue; }
      l.age += dt;
      const k = l.age / l.life;
      if (k >= 1) { l.active = false; l.light.intensity = 0; continue; }
      l.light.intensity = l.peak * Math.pow(1 - k, 2) * (0.85 + Math.random() * 0.3);
    }

    // Debris physics
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    let nc = 0, ns = 0;
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const c = this.chunks[i] as Chunk & { shard?: boolean };
      c.age += dt;
      if (c.age > c.life) { this.chunks.splice(i, 1); continue; }
      if (!c.rest) {
        c.vel.y -= 13 * dt;
        c.pos.addScaledVector(c.vel, dt);
        c.rot.x += c.spin.x * dt; c.rot.y += c.spin.y * dt; c.rot.z += c.spin.z * dt;
        const g = this.world.groundAt(c.pos.x, c.pos.z) + c.scale.y * 0.5;
        if (c.pos.y < g) {
          c.pos.y = g;
          if (Math.abs(c.vel.y) < 1.2) { c.rest = true; c.vel.set(0, 0, 0); }
          else {
            c.vel.y = -c.vel.y * 0.35;
            c.vel.x *= 0.55; c.vel.z *= 0.55;
            c.spin.multiplyScalar(0.5);
          }
        }
        if (c.smoke && Math.random() < dt * 14) this.particles.emit(c.burning && c.age < 0.8 ? 'spark' : 'smoke', c.pos, 1, new THREE.Vector3(0, 0.6, 0), 0.15);
      }
      const shrink = Math.min(1, (c.life - c.age) / 0.6);
      q.setFromEuler(c.rot);
      m.compose(c.pos, q, c.scale.clone().multiplyScalar(shrink));
      const glow = c.burning ? Math.max(0, 1 - c.age * 1.5) : 0;
      const col = glow > 0 ? c.color.clone().lerp(new THREE.Color(4, 1.3, 0.3), glow) : c.color;
      if (c.shard) { this.shardMesh.setMatrixAt(ns, m); this.shardMesh.setColorAt(ns++, col); }
      else { this.chunkMesh.setMatrixAt(nc, m); this.chunkMesh.setColorAt(nc++, col); }
    }
    this.chunkMesh.count = nc;
    this.shardMesh.count = ns;
    this.chunkMesh.instanceMatrix.needsUpdate = true;
    this.shardMesh.instanceMatrix.needsUpdate = true;
    if (this.chunkMesh.instanceColor) this.chunkMesh.instanceColor.needsUpdate = true;
    if (this.shardMesh.instanceColor) this.shardMesh.instanceColor.needsUpdate = true;
    void camera;
  }
}

function ringTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 30, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.7, 'rgba(255,255,255,0.15)');
  g.addColorStop(0.9, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function flashTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.15, 'rgba(255,240,200,0.8)');
  g.addColorStop(0.45, 'rgba(255,170,80,0.2)');
  g.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  // Star streaks
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(64, 64);
    ctx.rotate((i / 4) * Math.PI);
    const s = ctx.createLinearGradient(-64, 0, 64, 0);
    s.addColorStop(0, 'rgba(255,220,160,0)'); s.addColorStop(0.5, 'rgba(255,230,180,0.6)'); s.addColorStop(1, 'rgba(255,220,160,0)');
    ctx.fillStyle = s;
    ctx.fillRect(-64, -1.5, 128, 3);
    ctx.restore();
  }
  return new THREE.CanvasTexture(c);
}
