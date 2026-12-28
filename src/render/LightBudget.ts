import * as THREE from 'three';

/** Layer the camera never renders: point lights parked here cost nothing per pixel. */
const HIDDEN_LAYER = 31;

/**
 * Caps how many point lights the GPU actually shades with.
 *
 * Gameplay code keeps creating and animating ordinary `THREE.PointLight`s (muzzle
 * flashes, chest glows, explosions, the lantern…). Those become "virtual": they
 * are moved to a layer the camera can't see, so three.js ignores them. Each frame
 * the most important lit ones are copied onto a small fixed pool of real lights.
 *
 * Two wins: every lit pixel loops over `POOL` lights instead of all of them
 * (13+ with chests about), and the light count never changes, so three.js never
 * has to recompile every shader when a chest spawns or despawns (a big hitch,
 * especially in Firefox).
 */
export class LightBudget {
  private readonly pool: THREE.PointLight[] = [];
  private virtual: THREE.PointLight[] = [];
  private scanTimer = 0;
  private readonly tmp = new THREE.Vector3();
  private readonly scored: { l: THREE.PointLight; s: number }[] = [];

  constructor(private readonly scene: THREE.Scene, readonly size = 4) {
    for (let i = 0; i < size; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 1, 2);
      l.userData.budgetPool = true;
      scene.add(l);
      this.pool.push(l);
    }
  }

  /** Call once per frame before rendering. */
  update(camera: THREE.Camera): void {
    // New lights appear when chests/remote players spawn; rescan a few times a second.
    if (--this.scanTimer <= 0) {
      this.scanTimer = 20;
      const found: THREE.PointLight[] = [];
      this.scene.traverse((o) => {
        const l = o as THREE.PointLight;
        if (l.isPointLight && !l.userData.budgetPool) {
          l.layers.set(HIDDEN_LAYER);
          found.push(l);
        }
      });
      this.virtual = found;
    }
    const cam = camera.position;
    const scored = this.scored;
    scored.length = 0;
    for (const l of this.virtual) {
      if (l.intensity <= 0.001 || !visibleInTree(l) || !l.parent) continue;
      l.getWorldPosition(this.tmp);
      const d = this.tmp.distanceTo(cam);
      const reach = (l.distance || 20) + 6;
      if (d > reach + 25) continue;
      // Bright and close to the camera wins
      scored.push({ l, s: l.intensity * (l.distance || 10) / (1 + d * d * 0.02) });
    }
    scored.sort((a, b) => b.s - a.s);
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      const v = scored[i]?.l;
      if (!v) { p.intensity = 0; continue; }
      v.getWorldPosition(p.position);
      p.color.copy(v.color);
      p.intensity = v.intensity;
      p.distance = v.distance;
      p.decay = v.decay;
    }
  }
}

function visibleInTree(o: THREE.Object3D | null): boolean {
  while (o) {
    if (!o.visible) return false;
    o = o.parent;
  }
  return true;
}
