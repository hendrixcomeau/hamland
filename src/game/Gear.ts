import * as THREE from 'three';

/**
 * Traversal gear models: the leaf-silk paraglider and the grappling hook
 * (a bent-pin claw on a thread).
 */

/** Paraglider: an arched, striped ram-air canopy with suspension lines down to a hand bar. */
export function makeGlider(): THREE.Group {
  const g = new THREE.Group();
  const span = 1.7, chord = 0.55, arch = 1.15;
  // Canopy: an arc of a cylinder lying sideways (arched left-right), with cell stripes.
  // See-through, so the camera can look down past it while you glide.
  const geo = new THREE.CylinderGeometry(arch, arch, chord, 32, 1, true, -0.85, 1.7);
  geo.rotateX(-Math.PI / 2); // arch spans left-right (X) over the head, chord runs along Z
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const a = new THREE.Color(0xff7a2f), b = new THREE.Color(0xfff1c8), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const cell = Math.floor(((x / span) + 0.5) * 9);
    c.copy(cell % 2 ? a : b);
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  const canopy = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide, transparent: true, opacity: 0.4, depthWrite: false }));
  canopy.position.y = 1.05 - arch;
  canopy.castShadow = true;
  canopy.name = 'canopy';
  g.add(canopy);
  // Suspension lines: from the canopy's leading/trailing edges down to the bar
  const pts: number[] = [];
  const barY = 0.42;
  for (let i = 0; i <= 6; i++) {
    const t = -0.85 + (i / 6) * 1.7;
    const x = Math.sin(t) * arch, y = canopy.position.y + Math.cos(t) * arch;
    for (const z of [-chord * 0.4, chord * 0.4]) pts.push(x, y, z, Math.sign(x) * 0.08, barY, 0);
  }
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.add(new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x3a3028, transparent: true, opacity: 0.7 })));
  // Hand bar the hamster hangs from
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 6), new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.8 }));
  bar.rotation.z = Math.PI / 2;
  bar.position.y = barY;
  g.add(bar);
  g.visible = false;
  return g;
}

/** Grappling hook: a three-pronged claw made from bent pins, plus a thread rope. */
export class GrappleVisual {
  readonly hook = new THREE.Group();
  private readonly rope: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    const metal = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 0.9, roughness: 0.3 });
    const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.14, 8), metal);
    shank.rotation.x = Math.PI / 2;
    this.hook.add(shank);
    for (let i = 0; i < 3; i++) {
      const prong = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 6, 12, Math.PI * 0.9), metal);
      const arm = new THREE.Group();
      arm.rotation.z = (i / 3) * Math.PI * 2;
      prong.position.set(0, 0.035, 0.06);
      prong.rotation.y = Math.PI / 2;
      arm.add(prong);
      this.hook.add(arm);
    }
    this.hook.visible = false;
    scene.add(this.hook);
    const ropeGeo = new THREE.CylinderGeometry(0.007, 0.007, 1, 5, 1, true);
    ropeGeo.translate(0, 0.5, 0);
    ropeGeo.rotateX(Math.PI / 2); // unit length along +Z
    this.rope = new THREE.Mesh(ropeGeo, new THREE.MeshStandardMaterial({ color: 0xe9dcc0, roughness: 0.9 }));
    this.rope.visible = false;
    scene.add(this.rope);
  }

  /** Draw the hook at `at` facing along `dir`, with rope back to `from`. */
  show(from: THREE.Vector3, at: THREE.Vector3, dir: THREE.Vector3): void {
    this.hook.visible = this.rope.visible = true;
    this.hook.position.copy(at);
    this.hook.lookAt(at.clone().add(dir));
    this.rope.position.copy(from);
    this.rope.lookAt(at);
    this.rope.scale.set(1, 1, Math.max(0.01, from.distanceTo(at)));
  }

  hide(): void {
    this.hook.visible = this.rope.visible = false;
  }
}

/**
 * The rat plane: a little grey rat-shaped flyer (pink nose, round ears, whiskers, a long curly
 * tail) with stubby wings and a propeller. Used as the plane-style glider: you ride on top.
 * The spinning propeller is named 'prop'.
 */
export function makeRatPlane(): THREE.Group {
  const g = new THREE.Group();
  const grey = new THREE.MeshStandardMaterial({ color: 0x8a8580, roughness: 0.7, metalness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x4a4644, roughness: 0.8 });
  const pink = new THREE.MeshStandardMaterial({ color: 0xf0a0a8, roughness: 0.6 });
  const red = new THREE.MeshStandardMaterial({ color: 0xc8402a, roughness: 0.6 });
  const black = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.3 });
  // Body: a fat rat-shaped fuselage, nose forward (+z)
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), grey);
  body.scale.set(1, 0.8, 2.1);
  g.add(body);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.22, 12), grey);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, -0.01, 0.48);
  g.add(nose);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), pink);
  tip.position.set(0, -0.01, 0.6);
  g.add(tip);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.02, 14), grey);
    ear.rotation.x = Math.PI / 2;
    ear.position.set(s * 0.12, 0.17, 0.28);
    g.add(ear);
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.022, 14), pink);
    inner.rotation.x = Math.PI / 2;
    inner.position.set(s * 0.12, 0.17, 0.285);
    g.add(inner);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), black);
    eye.position.set(s * 0.07, 0.07, 0.42);
    g.add(eye);
    for (const w of [-0.03, 0.02]) {
      const whisker = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.22, 3), dark);
      whisker.rotation.z = Math.PI / 2 + w * 4 * s;
      whisker.position.set(s * 0.12, w, 0.52);
      g.add(whisker);
    }
    // Wings: red with a grey tip
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.03, 0.22), red);
    wing.position.set(s * 0.42, -0.02, 0.05);
    wing.rotation.z = s * 0.08;
    g.add(wing);
    const wtip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.035, 0.2), grey);
    wtip.position.set(s * 0.76, 0.01, 0.05);
    g.add(wtip);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.1), red);
    fin.position.set(s * 0.12, 0.02, -0.38);
    g.add(fin);
  }
  const vfin = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16, 0.12), red);
  vfin.position.set(0, 0.1, -0.38);
  g.add(vfin);
  // A long curly pink tail out the back
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 20; i++) { const t = i / 20; pts.push(new THREE.Vector3(Math.sin(t * 7) * 0.06 * t, Math.sin(t * Math.PI) * 0.06 + t * 0.05, -0.4 - t * 0.45)); }
  const tail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.015, 5), pink);
  g.add(tail);
  // Propeller on the nose
  const prop = new THREE.Group();
  prop.name = 'prop';
  prop.position.set(0, -0.01, 0.62);
  for (const a of [0, Math.PI]) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.26, 0.012), dark);
    blade.position.y = 0.13;
    const arm = new THREE.Group();
    arm.rotation.z = a;
    arm.add(blade);
    prop.add(arm);
  }
  g.add(prop);
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
  return g;
}
