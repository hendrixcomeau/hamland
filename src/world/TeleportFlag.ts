import * as THREE from 'three';
import { glowTexture } from '../combat/WeaponPickups';

/**
 * Your teleport flag: a twig pole with a waving cloth pennant, a glowing ring
 * at its foot and a faint light pillar so you can spot it from a distance.
 * Plant it with P (or T away from home); T at home warps you back to it.
 */
export class TeleportFlag {
  readonly group = new THREE.Group();
  readonly pos = new THREE.Vector3();
  planted = false;
  private readonly cloth: THREE.Mesh;
  private readonly clothBase: Float32Array;
  private readonly ring: THREE.Mesh;
  private readonly pillar: THREE.Mesh;
  private readonly glow: THREE.Sprite;
  private t = 0;
  private pop = 0;

  constructor(scene: THREE.Scene) {
    const g = this.group;
    // Pole: a straight twig with a little acorn-cap finial
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.026, 1.3, 8), new THREE.MeshStandardMaterial({ color: 0x7a5232, roughness: 0.85 }));
    pole.position.y = 0.65;
    pole.castShadow = true;
    g.add(pole);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), new THREE.MeshStandardMaterial({ color: 0xffd27a, roughness: 0.4, metalness: 0.3, emissive: 0x553300 }));
    cap.position.y = 1.32;
    g.add(cap);
    // Cloth pennant (vertices waved in update)
    const clothGeo = new THREE.PlaneGeometry(0.55, 0.34, 10, 4);
    clothGeo.translate(0.275, 0, 0);
    this.clothBase = (clothGeo.attributes.position.array as Float32Array).slice();
    this.cloth = new THREE.Mesh(clothGeo, new THREE.MeshStandardMaterial({
      color: 0x3ad6ff, emissive: 0x0a4a66, roughness: 0.7, side: THREE.DoubleSide,
    }));
    this.cloth.position.set(0.02, 1.1, 0);
    this.cloth.castShadow = true;
    g.add(this.cloth);
    // Glowing ring on the ground
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 40), new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.4, 1.6, 2.2), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.03;
    g.add(this.ring);
    // Faint pillar of light, visible from afar
    const pillarGeo = new THREE.CylinderGeometry(0.12, 0.3, 14, 16, 1, true);
    pillarGeo.translate(0, 7, 0);
    this.pillar = new THREE.Mesh(pillarGeo, new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.25, 0.8, 1.2), transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
    }));
    g.add(this.pillar);
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(0.5, 1.4, 2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.glow.scale.setScalar(1.2);
    this.glow.position.y = 0.2;
    g.add(this.glow);
    g.visible = false;
    scene.add(g);
  }

  plant(at: THREE.Vector3, yaw: number): void {
    this.pos.copy(at);
    this.group.position.copy(at);
    this.group.rotation.y = yaw + Math.PI / 2;
    this.group.visible = true;
    this.planted = true;
    this.pop = 0;
  }

  remove(): void {
    this.planted = false;
    this.group.visible = false;
  }

  update(dt: number): void {
    if (!this.planted) return;
    this.t += dt;
    // Spring up out of the ground when planted
    this.pop = Math.min(1, this.pop + dt * 3);
    const s = 1 - Math.pow(1 - this.pop, 3) + Math.sin(this.pop * Math.PI) * 0.15;
    this.group.scale.setScalar(Math.max(0.01, s));
    // Wave the cloth: more movement toward the free edge
    const pos = this.cloth.geometry.attributes.position as THREE.BufferAttribute;
    const b = this.clothBase;
    for (let i = 0; i < pos.count; i++) {
      const x = b[i * 3], y = b[i * 3 + 1];
      const k = x / 0.55;
      pos.setZ(i, Math.sin(this.t * 6 - x * 9 + y * 2) * 0.05 * k);
      pos.setY(i, y - k * k * 0.03);
    }
    pos.needsUpdate = true;
    this.cloth.geometry.computeVertexNormals();
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 3);
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.5 + pulse * 0.4;
    this.ring.scale.setScalar(1 + pulse * 0.12);
    (this.pillar.material as THREE.MeshBasicMaterial).opacity = 0.08 + pulse * 0.06;
    this.glow.material.opacity = 0.5 + pulse * 0.3;
  }
}
