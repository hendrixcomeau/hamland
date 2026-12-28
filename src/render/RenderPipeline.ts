import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { LightBudget } from './LightBudget';

export type Quality = 'low' | 'medium' | 'high';

export interface QualitySettings {
  pixelRatio: number;
  post: boolean;
  shadowMap: number;
  grassDensity: number;
  viewRadius: number;
  furStep: number;
}

export const QUALITY: Record<Quality, QualitySettings> = {
  low: { pixelRatio: 1, post: false, shadowMap: 1024, grassDensity: 0.45, viewRadius: 3, furStep: 2 },
  medium: { pixelRatio: Math.min(window.devicePixelRatio, 1.25), post: true, shadowMap: 2048, grassDensity: 0.75, viewRadius: 4, furStep: 1 },
  high: { pixelRatio: Math.min(window.devicePixelRatio, 1.75), post: true, shadowMap: 2048, grassDensity: 1, viewRadius: 5, furStep: 1 },
};

/**
 * Renderer + post-processing (MSAA HDR target → bloom → tone map), with
 * adaptive resolution: if frames run slow the render scale drops (down to
 * `MIN_SCALE` of the quality's pixel ratio) and creeps back up when there's headroom.
 */
export class RenderPipeline {
  readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private lights: LightBudget | null = null;
  quality: Quality;
  /** Adaptive resolution multiplier (1 = the quality's full pixel ratio). */
  scale = 1;
  adaptive = new URLSearchParams(location.search).get('dynres') !== '0';
  private static readonly MIN_SCALE = 0.55;
  private lastFrame = 0;
  private trimTimer = 0;
  private frameNo = 0;
  private winTime = 0;
  private winFrames = 0;
  private goodWindows = 0;
  private lastDrop = -1e9;
  private badAtFloor = 0;
  /** Optional picture-in-picture view (CSS pixels, origin bottom-left), e.g. the paraglider's look-below window. */
  inset: { camera: THREE.Camera; x: number; y: number; w: number; h: number } | null = null;
  /** Called when even the lowest render scale can't hold a decent frame rate. */
  onStruggling: (() => void) | null = null;

  constructor(container: HTMLElement, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.6;
    container.appendChild(this.renderer.domElement);
    this.apply();
  }

  get settings(): QualitySettings {
    return QUALITY[this.quality];
  }

  attachScene(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    this.scene = scene;
    this.camera = camera;
    this.lights = new LightBudget(scene, 4);
    this.apply();
  }

  setQuality(q: Quality): void {
    this.quality = q;
    this.scale = 1;
    this.goodWindows = 0;
    this.apply();
  }

  /** Effective device pixel ratio right now. */
  get pixelRatio(): number {
    const base = this.settings.pixelRatio;
    return Math.max(Math.min(base, 0.75), base * this.scale);
  }

  private apply(): void {
    const s = this.settings;
    const pr = this.pixelRatio;
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.composer?.dispose();
    this.composer = null;
    if (!s.post || !this.scene || !this.camera) return;
    // On high-DPI screens the extra pixels already smooth edges; 2× MSAA is plenty there.
    const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, samples: s.pixelRatio > 1.3 ? 2 : 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.12, 0.15, 6);
    // A single overflowed pixel (a razor-sharp specular highlight can exceed half-float
    // range → Inf) would otherwise be blurred into NaN across the whole screen.
    const hp = bloom.materialHighPassFilter;
    hp.fragmentShader = hp.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );',
      'vec4 texel = texture2D( tDiffuse, vUv ); texel = (texel.r == texel.r && texel.g == texel.g && texel.b == texel.b) ? min(texel, vec4(256.0)) : vec4(0.0);');
    hp.needsUpdate = true;
    this.composer.addPass(bloom);
    this.composer.addPass(new OutputPass());
  }

  setSize(w: number, h: number): void {
    this.renderer.setSize(w, h);
    this.composer?.setSize(w, h);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.adapt();
    this.lights?.update(camera);
    if (--this.trimTimer <= 0) {
      this.trimTimer = 20;
      trimTinyShadowCasters(scene, camera);
    }
    // When we've had to drop resolution, also refresh the sun's shadow map at half rate.
    this.frameNo++;
    const sm = this.renderer.shadowMap;
    sm.autoUpdate = this.scale > 0.9 || (this.frameNo & 1) === 0;
    if (this.composer) this.composer.render();
    else this.renderer.render(scene, camera);
    if (this.inset) this.renderInset(scene);
  }

  private renderInset(scene: THREE.Scene): void {
    const r = this.renderer, i = this.inset!;
    const cam = i.camera as THREE.PerspectiveCamera;
    if (cam.isPerspectiveCamera && Math.abs(cam.aspect - i.w / i.h) > 1e-3) { cam.aspect = i.w / i.h; cam.updateProjectionMatrix(); }
    const autoClear = r.autoClear, shadows = r.shadowMap.autoUpdate;
    r.autoClear = false;
    r.shadowMap.autoUpdate = false; // reuse this frame's shadow map
    r.setScissorTest(true);
    r.setViewport(i.x, i.y, i.w, i.h);
    r.setScissor(i.x, i.y, i.w, i.h);
    r.clear(true, true, false);
    r.render(scene, i.camera);
    r.setScissorTest(false);
    r.setViewport(0, 0, window.innerWidth, window.innerHeight);
    r.autoClear = autoClear;
    r.shadowMap.autoUpdate = shadows;
  }

  /** Watch frame pacing in ~1 s windows and nudge the render scale. */
  private adapt(): void {
    const now = performance.now();
    const ft = now - this.lastFrame;
    this.lastFrame = now;
    if (!this.adaptive || ft > 250) return; // tab was hidden / paused
    this.winTime += ft;
    this.winFrames++;
    if (this.winTime < 1000) return;
    const avg = this.winTime / this.winFrames;
    this.winTime = 0;
    this.winFrames = 0;
    let next = this.scale;
    if (avg > 19.5 && this.scale > RenderPipeline.MIN_SCALE) {
      // Under ~50 fps: drop resolution, harder the slower we are
      next = Math.max(RenderPipeline.MIN_SCALE, this.scale * (avg > 33 ? 0.75 : 0.9));
      this.lastDrop = now;
      this.goodWindows = 0;
      this.badAtFloor = 0;
    } else if (avg > 26 && this.scale <= RenderPipeline.MIN_SCALE + 0.01) {
      // Already at the lowest resolution and still under ~38 fps: ask for a lower preset
      if (++this.badAtFloor >= 4) {
        this.badAtFloor = 0;
        this.onStruggling?.();
      }
    } else if (avg < 17.6 && this.scale < 1) {
      // Holding ~60 fps (or better) for a while: try a little sharper
      if (++this.goodWindows >= (now - this.lastDrop < 15000 ? 6 : 3)) {
        next = Math.min(1, this.scale * 1.1);
        this.goodWindows = 0;
      }
    } else {
      this.goodWindows = 0;
    }
    if (Math.abs(next - this.scale) < 0.01) return;
    this.scale = next;
    const pr = this.pixelRatio;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(window.innerWidth, window.innerHeight);
    }
  }
}

const _ws = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _sc = new THREE.Vector3();
/**
 * Small parts (eyes, screws, berries, seeds…) each add a shadow-map draw call,
 * but their shadows are a few texels at most. Tiny ones never cast; small ones
 * cast only close to the camera, where you'd notice. Each mesh's size is
 * measured once (geometry bounding radius in world units).
 */
function trimTinyShadowCasters(scene: THREE.Scene, camera: THREE.Camera): void {
  const cam = camera.position;
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    let size = m.userData.shadowSize as number | undefined;
    if (size === undefined) {
      if (!m.castShadow || (m as unknown as THREE.InstancedMesh).isInstancedMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
      const g = m.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      m.updateWorldMatrix(true, false);
      m.matrixWorld.decompose(_ws, _q, _sc);
      const scale = Math.max(Math.abs(_sc.x), Math.abs(_sc.y), Math.abs(_sc.z));
      if (scale < 0.05) return; // still popping in; judge it later
      size = m.userData.shadowSize = g.boundingSphere!.radius * scale;
      if (size < 0.04) { m.castShadow = false; return; }
    }
    if (size < 0.04 || size >= 0.15) return;
    m.getWorldPosition(_ws);
    m.castShadow = _ws.distanceToSquared(cam) < 12 * 12;
  });
}
