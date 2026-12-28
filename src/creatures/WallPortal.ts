import * as THREE from 'three';

/**
 * A tall oval hole torn in a Backrooms wall: a burning red rim around a swirling
 * black-red void. The Flickerman walks into one and steps out of another.
 */
let swirlTex: THREE.CanvasTexture | null = null;

function swirl(): THREE.CanvasTexture {
  if (swirlTex) return swirlTex;
  const s = 256, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s / 2);
  grad.addColorStop(0, '#000000');
  grad.addColorStop(0.55, '#120203');
  grad.addColorStop(0.85, '#4a0608');
  grad.addColorStop(1, '#a3150f');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  // Spiral arms
  g.translate(s / 2, s / 2);
  for (let arm = 0; arm < 5; arm++) {
    g.beginPath();
    for (let k = 0; k <= 60; k++) {
      const r = (k / 60) * (s / 2);
      const a = arm * ((Math.PI * 2) / 5) + k * 0.09;
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.strokeStyle = `rgba(${150 + arm * 15}, 20, 15, 0.55)`;
    g.lineWidth = 6;
    g.stroke();
  }
  swirlTex = new THREE.CanvasTexture(c);
  swirlTex.colorSpace = THREE.SRGBColorSpace;
  return swirlTex;
}

export class WallPortal {
  readonly group = new THREE.Group();
  private t = 0;
  private closeT = -1;
  done = false;
  private readonly inner: THREE.Mesh;
  private readonly inner2: THREE.Mesh;
  private readonly rim: THREE.Mesh;
  private readonly light: THREE.PointLight;
  private readonly mats: THREE.Material[] = [];

  /** `at`: the point on the wall's face at floor level; `normal`: out of the wall into the room. */
  constructor(scene: THREE.Scene, readonly at: THREE.Vector3, readonly normal: THREE.Vector3, private life: number) {
    const tex = swirl();
    const m1 = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    const m2 = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending });
    const rm = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.28, 0.16) });
    this.mats.push(m1, m2, rm);
    this.inner = new THREE.Mesh(new THREE.CircleGeometry(1, 48), m1);
    this.inner2 = new THREE.Mesh(new THREE.CircleGeometry(0.96, 48), m2);
    this.inner2.position.z = 0.01;
    this.rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.07, 8, 64), rm);
    const oval = new THREE.Group();
    oval.scale.set(0.95, 1.8, 1);
    oval.add(this.inner, this.inner2, this.rim);
    this.group.add(oval);
    this.light = new THREE.PointLight(0xff2a14, 0, 9, 1.6);
    this.light.position.z = 0.6;
    this.group.add(this.light);
    this.group.position.copy(at).addScaledVector(normal, 0.04);
    this.group.position.y += 1.85;
    this.group.lookAt(this.group.position.clone().add(normal));
    this.group.scale.setScalar(0.001);
    scene.add(this.group);
  }

  close(): void {
    if (this.closeT < 0) this.closeT = 0;
  }

  update(dt: number): void {
    if (this.done) return;
    this.t += dt;
    this.life -= dt;
    if (this.life <= 0) this.close();
    // Tears open with an overshoot, flickers, then snaps shut
    let k: number;
    if (this.closeT >= 0) {
      this.closeT += dt;
      k = Math.max(0, 1 - this.closeT / 0.35);
      if (k <= 0) { this.dispose(); return; }
    } else {
      const o = Math.min(1, this.t / 0.5);
      k = 1 + 2.2 * Math.pow(o - 1, 3) + 1.2 * Math.pow(o - 1, 2); // ease-out-back
    }
    const jitter = 1 + (Math.random() - 0.5) * 0.04;
    this.group.scale.set(k * jitter, k, 1);
    this.inner.rotation.z = -this.t * 2.2;
    this.inner2.rotation.z = this.t * 3.1;
    this.light.intensity = (6 + Math.sin(this.t * 31) * 1.5 + Math.random() * 2) * k;
    const rm = this.rim.material as THREE.MeshBasicMaterial;
    const g = 0.7 + Math.random() * 0.5;
    rm.color.setRGB(2.6 * g, 0.28 * g, 0.16 * g);
  }

  dispose(): void {
    if (this.done) return;
    this.done = true;
    this.group.removeFromParent();
    this.group.traverse((x) => { const m = x as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
    for (const m of this.mats) m.dispose();
  }
}
