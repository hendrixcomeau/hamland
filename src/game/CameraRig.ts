import * as THREE from 'three';
import { CONFIG } from './config';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Third-person orbit camera that avoids clipping through scenery and terrain. */
export class CameraRig {
  /** yaw = 0 looks toward +Z. */
  yaw = 0;
  pitch = 0.32;
  distance: number = CONFIG.camera.distance;
  /** Extra look-at height (raised while in the battle ball). */
  heightOffset = 0;
  minPitch = -0.25;
  /** Sniper scope: first-person from this eye point (null = normal orbit camera). */
  scopeEye: THREE.Vector3 | null = null;
  /** Look sensitivity multiplier (lower while scoped in). */
  sensMul = 1;
  /** Your own mouse look speed setting (the PC's Settings app; 1 = normal). */
  lookSpeed = 1;
  private currentDistance: number = CONFIG.camera.distance;
  readonly target = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly ray = new THREE.Raycaster();
  private initialized = false;

  constructor(readonly camera: THREE.PerspectiveCamera, private readonly groundAt: (x: number, z: number) => number) {}

  applyLook(dx: number, dy: number, zoom: number): void {
    const s = CONFIG.camera.sensitivity * this.sensMul * this.lookSpeed;
    this.yaw -= dx * s;
    // Up to ~89°: you can look straight down (e.g. to bazooka-launch straight up)
    this.pitch = clamp(this.pitch + dy * s, this.minPitch, 1.55);
    if (this.scopeEye) return; // the wheel doesn't zoom out of a scope
    this.distance = clamp(this.distance + zoom * 0.4, CONFIG.camera.minDistance, CONFIG.camera.maxDistance);
  }

  /** Current camera-to-target distance (after collision pull-in). */
  get actualDistance(): number {
    return this.currentDistance;
  }

  snap(): void {
    this.initialized = false;
  }

  update(dt: number, focus: THREE.Vector3, blockers: THREE.Object3D[]): void {
    const desired = new THREE.Vector3(focus.x, focus.y + CONFIG.camera.height + this.heightOffset, focus.z);
    if (!this.initialized) {
      this.target.copy(desired);
      this.initialized = true;
    } else {
      this.target.lerp(desired, 1 - Math.exp(-14 * dt));
    }

    const cp = Math.cos(this.pitch);
    this.dir.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);

    if (this.scopeEye) {
      // Looking down the scope: the camera sits at the hamster's eye
      this.currentDistance = 0;
      this.camera.position.copy(this.scopeEye);
      this.camera.lookAt(this.scopeEye.clone().sub(this.dir));
      return;
    }

    let allowed = this.distance;
    if (blockers.length) {
      this.ray.camera = this.camera; // sprites (e.g. glows on bosses) need it to be raycast
      this.ray.set(this.target, this.dir);
      this.ray.far = this.distance;
      const hit = this.ray.intersectObjects(blockers, true)[0];
      if (hit) allowed = Math.max(0.35, hit.distance - 0.15);
    }
    // Don't let hills get between the camera and the hamster
    for (let t = 0.5; t <= 1; t += 0.25) {
      const px = this.target.x + this.dir.x * allowed * t, pz = this.target.z + this.dir.z * allowed * t;
      const py = this.target.y + this.dir.y * allowed * t;
      if (py < this.groundAt(px, pz) + 0.15) {
        allowed = Math.max(0.35, allowed * t * 0.9);
        break;
      }
    }
    this.currentDistance =
      allowed < this.currentDistance ? allowed : this.currentDistance + (allowed - this.currentDistance) * (1 - Math.exp(-4 * dt));

    const pos = this.target.clone().addScaledVector(this.dir, this.currentDistance);
    pos.y = Math.max(pos.y, this.groundAt(pos.x, pos.z) + 0.18);
    this.camera.position.copy(pos);
    this.camera.lookAt(this.target);
  }
}
