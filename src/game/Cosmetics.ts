import * as THREE from 'three';
import type { GunSkin, Hat } from './Appearance';

/**
 * Wardrobe models: hats (sit on the crown of the head, +Z forward, y=0 = top
 * of the head) and the newer accessories, plus gun paint jobs.
 */

const std = (color: THREE.ColorRepresentation, o: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o });
const felt = (color: THREE.ColorRepresentation) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.95, sheen: 1, sheenColor: new THREE.Color(0xffffff) });
const gold = () => std(0xffc23a, { metalness: 1, roughness: 0.25, emissive: 0x3a2400, emissiveIntensity: 0.4 });

function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  return o;
}

/** A hat, built around the crown of the head. `userData.spin` / `userData.bob` are animated by the model. */
export function makeHat(kind: Hat, color: number): THREE.Group {
  const g = new THREE.Group();
  const c = new THREE.Color(color);
  switch (kind) {
    case 'tophat': {
      const black = std(0x1b1a1f, { roughness: 0.5 });
      g.add(mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.008, 32), black, 0, 0.004, 0));
      g.add(mesh(new THREE.CylinderGeometry(0.056, 0.052, 0.11, 32), black, 0, 0.06, 0));
      g.add(mesh(new THREE.CylinderGeometry(0.0535, 0.0535, 0.02, 32), std(c), 0, 0.019, 0));
      break;
    }
    case 'crown': {
      const m = gold();
      g.add(mesh(new THREE.CylinderGeometry(0.062, 0.058, 0.04, 28, 1, true), std(0xffc23a, { metalness: 1, roughness: 0.25, emissive: 0x3a2400, emissiveIntensity: 0.4, side: THREE.DoubleSide }), 0, 0.02, 0));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const spike = mesh(new THREE.ConeGeometry(0.014, 0.04, 8), m, Math.sin(a) * 0.058, 0.058, Math.cos(a) * 0.058);
        g.add(spike);
        g.add(mesh(new THREE.SphereGeometry(0.007, 8, 6), m, Math.sin(a) * 0.058, 0.08, Math.cos(a) * 0.058));
        const gem = mesh(new THREE.SphereGeometry(0.008, 10, 8), new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.05, clearcoat: 1, emissive: c, emissiveIntensity: 0.25 }),
          Math.sin(a + 0.52) * 0.062, 0.02, Math.cos(a + 0.52) * 0.062);
        g.add(gem);
      }
      break;
    }
    case 'party': {
      // A striped cone with a pom-pom, worn at a jaunty angle
      const geo = new THREE.ConeGeometry(0.05, 0.13, 24, 6);
      const p = geo.attributes.position as THREE.BufferAttribute;
      const cols = new Float32Array(p.count * 3);
      const w = new THREE.Color(0xfff6e0);
      for (let i = 0; i < p.count; i++) {
        const col = Math.sin(p.getY(i) * 110 + Math.atan2(p.getZ(i), p.getX(i)) * 2) > 0.3 ? w : c;
        cols.set([col.r, col.g, col.b], i * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      const hat = new THREE.Group();
      hat.add(mesh(geo, std(0xffffff, { vertexColors: true }), 0, 0.065, 0));
      hat.add(mesh(new THREE.SphereGeometry(0.017, 12, 8), felt(0xfff6e0), 0, 0.135, 0));
      hat.rotation.z = -0.25;
      hat.position.x = 0.015;
      g.add(hat);
      break;
    }
    case 'cowboy': {
      // A lathe brim that curls up at the sides, plus a pinched crown
      const brimPts = [new THREE.Vector2(0.001, 0), new THREE.Vector2(0.06, 0), new THREE.Vector2(0.09, 0.004), new THREE.Vector2(0.108, 0.016), new THREE.Vector2(0.112, 0.024)];
      const brim = new THREE.LatheGeometry(brimPts, 40);
      const bp = brim.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < bp.count; i++) {
        const x = bp.getX(i), z = bp.getZ(i);
        const side = Math.abs(x) / Math.max(0.001, Math.hypot(x, z));
        bp.setY(i, bp.getY(i) + side * side * Math.hypot(x, z) * 0.35 - (1 - side) * 0.004);
      }
      brim.computeVertexNormals();
      const m = std(c, { roughness: 0.85, side: THREE.DoubleSide });
      g.add(mesh(brim, m, 0, 0.004, 0));
      const crown = mesh(new THREE.SphereGeometry(0.058, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, 0.004, 0);
      crown.scale.set(1, 1.25, 1.15);
      g.add(crown);
      g.add(mesh(new THREE.CylinderGeometry(0.059, 0.059, 0.014, 28, 1, true), std(0x3a2414, { side: THREE.DoubleSide }), 0, 0.014, 0));
      break;
    }
    case 'beanie': {
      const m = felt(c);
      const cap = mesh(new THREE.SphereGeometry(0.074, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, -0.012, 0);
      cap.scale.y = 1.05;
      g.add(cap);
      const cuff = mesh(new THREE.TorusGeometry(0.072, 0.014, 10, 32), felt(c.clone().multiplyScalar(0.75)), 0, -0.006, 0);
      cuff.rotation.x = Math.PI / 2;
      g.add(cuff);
      g.add(mesh(new THREE.SphereGeometry(0.024, 14, 10), felt(0xfaf4ea), 0, 0.072, 0));
      break;
    }
    case 'wizard': {
      const m = std(c, { roughness: 0.8 });
      g.add(mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.007, 32), m, 0, 0.004, 0));
      // A tall cone with a droopy bent tip
      const cone = new THREE.ConeGeometry(0.06, 0.22, 24, 12);
      cone.translate(0, 0.11, 0);
      const p = cone.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        p.setZ(i, p.getZ(i) - Math.pow(y / 0.22, 2.5) * 0.06);
      }
      cone.computeVertexNormals();
      g.add(mesh(cone, m, 0, 0.004, 0));
      const starMat = std(0xffe27a, { emissive: 0xffc23a, emissiveIntensity: 0.8 });
      for (const [x, y, z] of [[0.04, 0.05, 0.03], [-0.03, 0.09, 0.03], [0.01, 0.14, 0.0]]) {
        const st = mesh(new THREE.OctahedronGeometry(0.009), starMat, x, y, z);
        g.add(st);
      }
      break;
    }
    case 'santa': {
      // Floppy red felt cone flopping to one side, fluffy white brim and pom-pom
      const m = std(c, { roughness: 0.95 });
      const cone = new THREE.ConeGeometry(0.068, 0.2, 24, 14);
      cone.translate(0, 0.1, 0);
      const p = cone.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const k = Math.pow(Math.max(0, p.getY(i)) / 0.2, 2.2);
        p.setX(i, p.getX(i) + k * 0.07);
        p.setY(i, p.getY(i) - k * 0.07);
        p.setZ(i, p.getZ(i) - k * 0.03);
      }
      cone.computeVertexNormals();
      g.add(mesh(cone, m, 0, 0.0, 0));
      const fur = felt(0xfbf8f2);
      const brim = mesh(new THREE.TorusGeometry(0.07, 0.02, 12, 36), fur, 0, 0.006, 0);
      brim.rotation.x = Math.PI / 2;
      g.add(brim);
      g.add(mesh(new THREE.SphereGeometry(0.024, 16, 12), fur, 0.07, 0.13, -0.03));
      break;
    }
    case 'elf': {
      // Tall pointy hat with a zig-zag cuff and a jingle bell on the tip
      const m = felt(c);
      const cone = new THREE.ConeGeometry(0.06, 0.2, 24, 12);
      cone.translate(0, 0.1, 0);
      const p = cone.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - Math.pow(p.getY(i) / 0.2, 3) * 0.08);
      cone.computeVertexNormals();
      g.add(mesh(cone, m, 0, 0.004, 0));
      const cuffMat = felt(0xd8392f);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const tri = mesh(new THREE.ConeGeometry(0.018, 0.035, 4), cuffMat, Math.sin(a) * 0.064, 0.0, Math.cos(a) * 0.064);
        tri.rotation.x = Math.PI;
        g.add(tri);
      }
      const cuff = mesh(new THREE.TorusGeometry(0.064, 0.01, 8, 32), cuffMat, 0, 0.012, 0);
      cuff.rotation.x = Math.PI / 2;
      g.add(cuff);
      g.add(mesh(new THREE.SphereGeometry(0.016, 14, 10), gold(), 0, 0.2, -0.08));
      break;
    }
    case 'antlers': {
      // Reindeer antlers on a headband, with little fuzzy ears
      const band = mesh(new THREE.TorusGeometry(0.075, 0.008, 8, 30, Math.PI), std(c), 0, -0.02, 0);
      band.rotation.y = Math.PI / 2;
      g.add(band);
      const horn = std(0x7a5534, { roughness: 0.8 });
      for (const s of [-1, 1]) {
        const ant = new THREE.Group();
        const main = mesh(new THREE.CylinderGeometry(0.008, 0.013, 0.13, 8), horn, 0, 0.065, 0);
        ant.add(main);
        for (const [y, len, rz] of [[0.04, 0.06, 0.9], [0.08, 0.055, -0.8], [0.11, 0.045, 0.85]] as const) {
          const tine = mesh(new THREE.CylinderGeometry(0.005, 0.008, len, 6), horn, Math.sin(rz) * len * 0.5 * s, y + Math.cos(rz) * len * 0.5, 0);
          tine.rotation.z = -rz * s;
          ant.add(tine);
        }
        ant.position.set(0.052 * s, -0.01, 0);
        ant.rotation.z = -0.35 * s;
        g.add(ant);
        const ear = mesh(new THREE.SphereGeometry(0.02, 10, 8), felt(0x8a6040), 0.07 * s, 0.01, 0.02);
        ear.scale.set(0.6, 1.2, 0.4);
        ear.rotation.z = -0.8 * s;
        g.add(ear);
      }
      break;
    }
    case 'propeller': {
      const geo = new THREE.SphereGeometry(0.07, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
      const p = geo.attributes.position as THREE.BufferAttribute;
      const cols = new Float32Array(p.count * 3);
      const palette = [new THREE.Color(0xe8453c), new THREE.Color(0xf6c53b), new THREE.Color(0x3a8be0), new THREE.Color(0x4cbf5a)];
      for (let i = 0; i < p.count; i++) {
        const a = Math.atan2(p.getZ(i), p.getX(i));
        const col = palette[((Math.floor(((a + Math.PI) / (Math.PI * 2)) * 4) % 4) + 4) % 4];
        cols.set([col.r, col.g, col.b], i * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      const cap = mesh(geo, std(0xffffff, { vertexColors: true, roughness: 0.7 }), 0, -0.01, 0);
      cap.scale.y = 0.85;
      g.add(cap);
      const brim = mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.005, 20, 1, false, -0.9, 1.8), std(c), 0, -0.006, 0.05);
      g.add(brim);
      g.add(mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.03, 6), std(0x999999, { metalness: 0.8 }), 0, 0.065, 0));
      const prop = new THREE.Group();
      prop.position.y = 0.08;
      for (const s of [-1, 1]) {
        const blade = mesh(new THREE.BoxGeometry(0.07, 0.003, 0.018), std(c), s * 0.035, 0, 0);
        blade.rotation.x = 0.3 * s;
        prop.add(blade);
      }
      prop.userData.spin = 14;
      g.add(prop);
      break;
    }
    case 'viking': {
      const metal = std(0x9aa0a8, { metalness: 0.85, roughness: 0.35 });
      const dome = mesh(new THREE.SphereGeometry(0.072, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), metal, 0, -0.012, 0);
      g.add(dome);
      const band = mesh(new THREE.TorusGeometry(0.072, 0.009, 8, 32), std(c, { metalness: 0.5, roughness: 0.4 }), 0, -0.006, 0);
      band.rotation.x = Math.PI / 2;
      g.add(band);
      const horn = new THREE.TorusGeometry(0.05, 0.012, 8, 16, Math.PI * 0.55);
      // Taper the horn toward its tip
      const hp = horn.attributes.position as THREE.BufferAttribute;
      const cx = new THREE.Vector3();
      for (let i = 0; i < hp.count; i++) {
        const x = hp.getX(i), y = hp.getY(i);
        const a = Math.atan2(y, x);
        const k = 1 - (a / (Math.PI * 0.55)) * 0.8;
        cx.set(Math.cos(a) * 0.05, Math.sin(a) * 0.05, 0);
        hp.setXYZ(i, cx.x + (x - cx.x) * k, cx.y + (y - cx.y) * k, hp.getZ(i) * k);
      }
      horn.computeVertexNormals();
      const ivory = std(0xf1e6cc, { roughness: 0.5 });
      for (const s of [-1, 1]) {
        const h = mesh(horn, ivory, s * 0.115, 0.0, 0);
        h.rotation.set(0, s > 0 ? Math.PI : 0, -0.3);
        h.scale.set(1, 1.1, 1);
        g.add(h);
      }
      break;
    }
    case 'halo': {
      const ring = mesh(new THREE.TorusGeometry(0.058, 0.008, 10, 40), std(0xfff1b0, { emissive: 0xffd65a, emissiveIntensity: 1.4, metalness: 0.4 }), 0, 0.075, 0);
      ring.rotation.x = Math.PI / 2;
      ring.castShadow = false;
      ring.userData.bob = true;
      g.add(ring);
      break;
    }
    case 'chef': {
      // A white band with a big puffy top
      const w = std(0xfbfaf6, { roughness: 0.9 });
      g.add(mesh(new THREE.CylinderGeometry(0.064, 0.062, 0.05, 28), w, 0, 0.02, 0));
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        g.add(mesh(new THREE.SphereGeometry(0.04, 14, 10), w, Math.sin(a) * 0.042, 0.075, Math.cos(a) * 0.042));
      }
      g.add(mesh(new THREE.SphereGeometry(0.05, 16, 12), w, 0, 0.09, 0));
      break;
    }
    case 'pirate': {
      // A black tricorn: three brims turned up, and a white skull badge at the front
      const blk = std(0x18161a, { roughness: 0.7, side: THREE.DoubleSide });
      const crown = mesh(new THREE.SphereGeometry(0.06, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), blk, 0, 0, 0);
      crown.scale.y = 0.95;
      g.add(crown);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const brim = mesh(new THREE.BoxGeometry(0.11, 0.045, 0.008), blk, Math.sin(a) * 0.065, 0.02, Math.cos(a) * 0.065);
        brim.rotation.y = a;
        brim.rotation.x = -0.35;
        g.add(brim);
        const trim = mesh(new THREE.BoxGeometry(0.112, 0.006, 0.01), gold(), Math.sin(a) * 0.069, 0.042, Math.cos(a) * 0.069);
        trim.rotation.y = a;
        trim.rotation.x = -0.35;
        g.add(trim);
      }
      const bone = std(0xf4efe4, { roughness: 0.5 });
      g.add(mesh(new THREE.SphereGeometry(0.012, 10, 8), bone, 0, 0.035, 0.066));
      const x1 = mesh(new THREE.BoxGeometry(0.03, 0.004, 0.004), bone, 0, 0.02, 0.068); x1.rotation.z = 0.7; g.add(x1);
      const x2 = mesh(new THREE.BoxGeometry(0.03, 0.004, 0.004), bone, 0, 0.02, 0.068); x2.rotation.z = -0.7; g.add(x2);
      break;
    }
    case 'flowers': {
      // A ring of little flowers with leaves
      const leaf = std(0x4f9a34, { roughness: 0.7 });
      const petals = [0xff8ac2, 0xffe25a, 0xffffff, 0xc89aff];
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2, x = Math.sin(a) * 0.062, z = Math.cos(a) * 0.062;
        const pm = std(petals[i % petals.length], { roughness: 0.6 });
        for (let q = 0; q < 5; q++) {
          const b = (q / 5) * Math.PI * 2;
          g.add(mesh(new THREE.SphereGeometry(0.008, 8, 6), pm, x + Math.cos(b) * 0.009, 0.01 + Math.sin(b) * 0.009 * 0.6, z));
        }
        g.add(mesh(new THREE.SphereGeometry(0.006, 8, 6), std(0xffc23a), x, 0.01, z + Math.sign(z || 1) * 0.002));
        const l = mesh(new THREE.SphereGeometry(0.01, 8, 6), leaf, Math.sin(a + 0.3) * 0.064, 0.004, Math.cos(a + 0.3) * 0.064);
        l.scale.set(1.6, 0.4, 0.8);
        g.add(l);
      }
      break;
    }
    case 'cap': {
      // A baseball cap with the bill pointing backwards, and a button on top
      const m = std(c, { roughness: 0.8 });
      const crown = mesh(new THREE.SphereGeometry(0.068, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, -0.01, 0);
      crown.scale.y = 0.85;
      g.add(crown);
      const bill = mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.008, 24, 1, false, -Math.PI / 2, Math.PI), std(c.clone().multiplyScalar(0.7), { roughness: 0.8 }), 0, -0.006, -0.05);
      bill.scale.set(1, 1, 1.1);
      bill.rotation.x = 0.12;
      g.add(bill);
      g.add(mesh(new THREE.SphereGeometry(0.008, 8, 6), m, 0, 0.049, 0));
      break;
    }
    case 'bunny': {
      // A headband with two tall ears (one a little floppy)
      const fur = std(0xf6f2ec, { roughness: 0.95 }), pink = std(0xffb3c8, { roughness: 0.8 });
      const band = mesh(new THREE.TorusGeometry(0.066, 0.006, 8, 32, Math.PI), std(c), 0, 0, 0);
      band.rotation.y = Math.PI / 2;
      g.add(band);
      for (const s of [-1, 1]) {
        const ear = new THREE.Group();
        const outer = mesh(new THREE.SphereGeometry(0.032, 16, 12), fur, 0, 0.09, 0);
        outer.scale.set(0.85, 3, 0.5);
        const inner = mesh(new THREE.SphereGeometry(0.022, 14, 10), pink, 0, 0.088, 0.01);
        inner.scale.set(0.75, 2.8, 0.35);
        ear.add(outer, inner);
        ear.position.set(s * 0.03, 0, 0);
        ear.rotation.z = -s * 0.18;
        if (s > 0) ear.rotation.x = -0.5; // floppy one
        g.add(ear);
      }
      break;
    }
    case 'none':
      break;
  }
  return g;
}

/** How far a hat reaches above the head (so a head-mounted gun can sit on top of it). */
export const HAT_HEIGHT: Record<Hat, number> = {
  none: 0, tophat: 0.115, crown: 0.085, party: 0.14, cowboy: 0.075, beanie: 0.09, wizard: 0.2, propeller: 0.09, viking: 0.07, halo: 0.09, santa: 0.15, elf: 0.2, antlers: 0.15, chef: 0.14, pirate: 0.06, flowers: 0.02, cap: 0.05, bunny: 0.2,
};

/** Bow tie for the front of the neck (body space). */
export function makeBowtie(color: number): THREE.Group {
  const g = new THREE.Group();
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.4, sheen: 1, sheenColor: new THREE.Color(0xffffff) });
  for (const s of [-1, 1]) {
    const lobe = mesh(new THREE.ConeGeometry(0.028, 0.055, 4), m, 0.026 * s, 0, 0);
    lobe.rotation.set(0, Math.PI / 4, (Math.PI / 2) * s);
    lobe.scale.set(1, 1, 0.5);
    g.add(lobe);
  }
  g.add(mesh(new THREE.SphereGeometry(0.012, 10, 8), m));
  return g;
}

/** A big gold chain with a medallion (body space, round the neck). */
export function makeChain(color: number, fluff: number): THREE.Group {
  const g = new THREE.Group();
  const m = gold();
  const n = 26;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const link = mesh(new THREE.TorusGeometry(0.011, 0.0035, 6, 10), m, Math.cos(a) * (0.15 + fluff), Math.sin(a) * (0.15 + fluff), 0);
    link.rotation.set(i % 2 ? Math.PI / 2 : 0, 0, a);
    g.add(link);
  }
  g.position.set(0, 0.2, 0.075);
  g.rotation.x = -0.55;
  g.scale.set(1.05, 0.85, 1);
  const med = new THREE.Group();
  med.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.008, 24), m));
  med.add(mesh(new THREE.OctahedronGeometry(0.014), new THREE.MeshPhysicalMaterial({ color, roughness: 0.05, clearcoat: 1, emissive: color, emissiveIntensity: 0.3 }), 0, 0.006, 0));
  med.children.forEach((o) => (o.rotation.x = Math.PI / 2));
  med.position.set(0, 0.085, 0.27 + fluff);
  med.rotation.x = -0.25;
  const out = new THREE.Group();
  out.add(g, med);
  return out;
}

/** A superhero cape draped over the back (body space), hugging the body's curve. */
export function makeCape(color: number, fluff: number): THREE.Mesh {
  const rows = 14, cols = 20;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const z = 0.1 - v * 0.42;
    const f = Math.max(0.35, Math.sqrt(Math.max(0, 1 - ((z + 0.03) / 0.27) ** 2)));
    const rx = 0.2 * f + 0.02 + fluff, ry = 0.165 * f + 0.02 + fluff;
    const drop = Math.max(0, v - 0.6) * 0.25; // the hem hangs down past the rump
    for (let j = 0; j <= cols; j++) {
      const a = (j / cols - 0.5) * 3.4 * (0.75 + v * 0.25);
      pos.push(Math.sin(a) * rx * (1 + v * 0.12), 0.185 + Math.cos(a) * ry - drop, z);
      uv.push(j / cols, v);
    }
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const a = i * (cols + 1) + j, b = a + cols + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = mesh(geo, new THREE.MeshPhysicalMaterial({ color, roughness: 0.6, sheen: 1, sheenColor: new THREE.Color(0xffffff), side: THREE.DoubleSide }));
  m.userData.cape = true;
  return m;
}

/** Sunglasses, positioned from the eye meshes (head space). */
export function makeGlasses(color: number, eyes: THREE.Vector3[]): THREE.Group {
  const g = new THREE.Group();
  const lens = new THREE.MeshPhysicalMaterial({ color: 0x101018, roughness: 0.05, clearcoat: 1, metalness: 0.3 });
  const frame = std(color, { roughness: 0.3 });
  const centers: THREE.Vector3[] = [];
  for (const e of eyes) {
    const s = Math.sign(e.x);
    const dir = new THREE.Vector3(0.45 * s, 0.1, 1).normalize();
    const c = e.clone().addScaledVector(dir, 0.03);
    centers.push(c);
    const l = mesh(new THREE.CircleGeometry(0.036, 24), lens);
    l.position.copy(c);
    l.lookAt(c.clone().add(dir));
    g.add(l);
    const rim = mesh(new THREE.TorusGeometry(0.037, 0.005, 6, 24), frame);
    rim.position.copy(c);
    rim.lookAt(c.clone().add(dir));
    g.add(rim);
    // Arm back toward the ear
    const arm = mesh(new THREE.BoxGeometry(0.006, 0.006, 0.09), frame, c.x + s * 0.03, c.y + 0.005, c.z - 0.05);
    arm.rotation.y = s * 0.5;
    g.add(arm);
  }
  const [a, b] = centers;
  const bridge = mesh(new THREE.CylinderGeometry(0.004, 0.004, a.distanceTo(b) - 0.07, 6), frame);
  bridge.position.copy(a).add(b).multiplyScalar(0.5).add(new THREE.Vector3(0, 0.008, 0.004));
  bridge.rotation.z = Math.PI / 2;
  g.add(bridge);
  return g;
}

/** Over-ear headphones (head space). */
export function makeHeadphones(color: number, headC: THREE.Vector3): THREE.Group {
  const g = new THREE.Group();
  const shell = std(color, { roughness: 0.35 });
  const pad = std(0x222226, { roughness: 0.9 });
  const band = mesh(new THREE.TorusGeometry(0.142, 0.01, 8, 32, Math.PI), shell, headC.x, headC.y + 0.01, headC.z - 0.02);
  g.add(band);
  for (const s of [-1, 1]) {
    const cup = mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.03, 20), shell, s * 0.142, headC.y + 0.0, headC.z - 0.02);
    cup.rotation.z = Math.PI / 2;
    g.add(cup);
    const cushion = mesh(new THREE.TorusGeometry(0.028, 0.009, 8, 16), pad, s * 0.125, headC.y, headC.z - 0.02);
    cushion.rotation.y = Math.PI / 2;
    g.add(cushion);
  }
  return g;
}

/** Canvas textures for the patterned gun skins (made once, shared). */
const skinTex = new Map<string, THREE.CanvasTexture>();
function patternTexture(kind: 'camo' | 'galaxy' | 'lava' | 'candy' | 'wood'): THREE.CanvasTexture {
  let t = skinTex.get(kind);
  if (t) return t;
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const blobs = (cols: string[], n: number, r0: number, r1: number) => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = cols[i % cols.length];
      const x = rnd() * S, y = rnd() * S, r = r0 + rnd() * (r1 - r0);
      for (const [dx, dy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
        g.beginPath();
        g.ellipse(x + dx, y + dy, r, r * (0.5 + rnd() * 0.6), rnd() * 3, 0, Math.PI * 2);
        g.fill();
      }
    }
  };
  switch (kind) {
    case 'camo':
      g.fillStyle = '#6b7a3c'; g.fillRect(0, 0, S, S);
      blobs(['#3f4a22', '#8c7a4a', '#2a2a1c', '#56662e'], 40, 6, 18);
      break;
    case 'galaxy': {
      const gr = g.createLinearGradient(0, 0, S, S);
      gr.addColorStop(0, '#120828'); gr.addColorStop(0.5, '#2a0f52'); gr.addColorStop(1, '#0b1a3e');
      g.fillStyle = gr; g.fillRect(0, 0, S, S);
      g.globalAlpha = 0.35; blobs(['#7a3cff', '#ff4fd8', '#2fa8ff'], 14, 10, 28); g.globalAlpha = 1;
      for (let i = 0; i < 90; i++) { g.fillStyle = rnd() < 0.8 ? '#ffffff' : '#ffe27a'; g.fillRect(rnd() * S, rnd() * S, rnd() < 0.9 ? 1 : 2, rnd() < 0.9 ? 1 : 2); }
      break;
    }
    case 'lava':
      g.fillStyle = '#1c1210'; g.fillRect(0, 0, S, S);
      g.strokeStyle = '#ff6a1a'; g.lineWidth = 2;
      for (let i = 0; i < 26; i++) {
        g.beginPath();
        let x = rnd() * S, y = rnd() * S;
        g.moveTo(x, y);
        for (let k = 0; k < 4; k++) { x += (rnd() - 0.5) * 34; y += (rnd() - 0.5) * 34; g.lineTo(x, y); }
        g.stroke();
      }
      break;
    case 'candy':
      g.fillStyle = '#fff4f6'; g.fillRect(0, 0, S, S);
      g.fillStyle = '#ff4f86';
      for (let i = -S; i < S * 2; i += 24) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 12, 0); g.lineTo(i + 12 - S, S); g.lineTo(i - S, S); g.fill(); }
      break;
    case 'wood':
      g.fillStyle = '#9a6234'; g.fillRect(0, 0, S, S);
      for (let y = 0; y < S; y += 2) {
        g.strokeStyle = `rgba(${60 + rnd() * 40},${30 + rnd() * 20},10,${0.25 + rnd() * 0.35})`;
        g.beginPath(); g.moveTo(0, y);
        for (let x = 0; x <= S; x += 16) g.lineTo(x, y + Math.sin(x * 0.05 + y * 0.3) * 3);
        g.stroke();
      }
      break;
  }
  t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  skinTex.set(kind, t);
  return t;
}

/**
 * Which colour slot a weapon part belongs to, so "Colour 1" means the same
 * kind of part on every gun: 0 = body (the main shell), 1 = trim (the metal
 * bits: barrels, bands, bolts), 2 = grip (dark handles, straps, rubber).
 */
export function partSlot(stock: THREE.MeshStandardMaterial): 0 | 1 | 2 {
  if (stock.metalness >= 0.5) return 1;
  const hsl = { h: 0, s: 0, l: 0 };
  stock.color.getHSL(hsl);
  if (hsl.l < 0.16 || stock.roughness > 0.86) return 2;
  return 0;
}

/**
 * Colour slots for one gun: its paintable parts grouped by material and ranked
 * by size, so colour 1 always lands on the gun's biggest part, colour 2 on the
 * next biggest, and so on (wrapping round if a gun has more parts than slots).
 */
function colorSlots(obj: THREE.Object3D, slots: number): Map<string, number> {
  const cached = obj.userData.colorSlots as Map<string, number> | undefined;
  if (cached && cached.size) return cached;
  const area = new Map<string, number>();
  const box = new THREE.Box3(), size = new THREE.Vector3(), sc = new THREE.Vector3();
  obj.updateMatrixWorld(true);
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const stock = (m.userData.stockMat ?? m.material) as THREE.MeshStandardMaterial;
    if (Array.isArray(stock) || stock.transparent || !stock.isMeshStandardMaterial) return;
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    box.copy(m.geometry.boundingBox!);
    box.getSize(size);
    m.getWorldScale(sc);
    size.multiply(sc);
    const a = 2 * (size.x * size.y + size.y * size.z + size.z * size.x);
    area.set(stock.uuid, (area.get(stock.uuid) ?? 0) + a);
  });
  const ranked = [...area.entries()].sort((a, b) => b[1] - a[1]);
  const map = new Map<string, number>(ranked.map(([uuid], i) => [uuid, i % slots]));
  obj.userData.colorSlots = map;
  return map;
}

/**
 * Repaint a weapon mesh. The original materials are kept in userData so the
 * paint can be changed (or stripped back to stock) any number of times.
 * `colors`: one per colour slot (colour 1 = the biggest part).
 */
export function paintGun(obj: THREE.Object3D, skin: GunSkin, colors: number[]): void {
  const prev = obj.userData.paintMats as THREE.Material[] | undefined;
  prev?.forEach((m) => m.dispose());
  const made: THREE.Material[] = [];
  const cache = new Map<string, THREE.Material>();
  const cols = colors.map((c) => new THREE.Color(c));
  // Record every part's stock material before working out the colour slots
  obj.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.userData.stockMat ??= m.material; });
  const ranks = colorSlots(obj, cols.length);
  let n = 0;
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const stock = (m.userData.stockMat ??= m.material) as THREE.MeshStandardMaterial;
    n++;
    // Only lit "standard" parts take paint (not glass, water, glowing lenses or the black bore holes)
    if (skin === 'stock' || Array.isArray(stock) || stock.transparent || !(stock as THREE.MeshStandardMaterial).isMeshStandardMaterial || m.userData.noPaint) { m.material = stock; return; }
    const slot = partSlot(stock);
    const key = skin === 'rainbow' ? `${stock.uuid}:${n % 7}` : stock.uuid;
    let mat = cache.get(key);
    if (!mat) {
      const src = { h: 0, s: 0, l: 0 };
      stock.color.getHSL(src);
      const c = stock.clone() as THREE.MeshStandardMaterial;
      c.map = null;
      c.emissive = new THREE.Color(0);
      c.emissiveMap = null;
      c.emissiveIntensity = 1;
      const want = cols[ranks.get(stock.uuid) ?? 0];
      switch (skin) {
        case 'paint':
          // Custom colours: straight from the colour slot
          c.color.copy(want);
          c.metalness = slot === 1 ? 0.7 : Math.min(stock.metalness, 0.2);
          c.roughness = slot === 2 ? 0.8 : slot === 1 ? 0.3 : 0.42;
          break;
        case 'chrome':
          c.color.setScalar(0.75 + src.l * 0.25);
          c.metalness = 1;
          c.roughness = 0.12;
          break;
        case 'gold':
          c.color.setHex(slot === 2 ? 0x6b4a1a : 0xffc040).lerp(stock.color, 0.12);
          c.metalness = slot === 2 ? 0.3 : 1;
          c.roughness = 0.22;
          c.emissive.setHex(0x3a2400);
          c.emissiveIntensity = 0.5;
          break;
        case 'neon':
          c.color.copy(want).multiplyScalar(0.22);
          c.emissive.copy(want);
          c.emissiveIntensity = (ranks.get(stock.uuid) ?? 0) === 0 ? 0.35 : 1.1;
          c.roughness = 0.3;
          break;
        case 'rainbow':
          c.color.setHSL((n % 7) / 7, 0.75, Math.min(0.7, 0.4 + src.l * 0.3));
          c.roughness = 0.35;
          break;
        case 'toy':
          // Chunky primary-coloured plastic
          c.color.setHex([0xe8392f, 0x2f7de8, 0xf6c53b][slot]);
          c.metalness = 0;
          c.roughness = 0.25;
          break;
        case 'ice':
          c.color.setHex(slot === 2 ? 0x7fb8e0 : 0xd8f2ff);
          c.metalness = 0.1;
          c.roughness = 0.05;
          c.emissive.setHex(0x1a4a6a);
          c.emissiveIntensity = 0.35;
          break;
        case 'camo': case 'galaxy': case 'lava': case 'candy': case 'wood': {
          const tex = patternTexture(skin);
          c.map = tex;
          c.color.setHex(0xffffff);
          c.metalness = skin === 'galaxy' ? 0.3 : 0;
          c.roughness = skin === 'candy' ? 0.25 : skin === 'galaxy' ? 0.3 : 0.75;
          if (slot === 1 && skin !== 'galaxy') { c.map = null; c.color.setHex(skin === 'wood' ? 0xc9a050 : 0x3a3a40); c.metalness = 0.8; c.roughness = 0.35; }
          if (skin === 'lava' || skin === 'galaxy') { c.emissiveMap = tex; c.emissive.setHex(0xffffff); c.emissiveIntensity = skin === 'lava' ? 1.2 : 0.5; }
          break;
        }
      }
      c.needsUpdate = true;
      cache.set(key, c);
      made.push(c);
      mat = c;
    }
    m.material = mat;
  });
  obj.userData.paintMats = made;
}

// ---------------------------------------------------------------------------
// Christmas
// ---------------------------------------------------------------------------

const BULB_COLORS = [0xff2a2a, 0x22dd55, 0x2a7bff, 0xffd02a, 0xff7a1a];

/**
 * A string of Christmas lights wrapped (and tangled) around the hamster's body,
 * with a plug dangling off the end. Bulbs twinkle: each bulb material carries
 * `userData.twinkle` = its phase, animated by the model.
 */
export function makeTangledLights(fluff: number): THREE.Group {
  const g = new THREE.Group();
  const rng = mulberry(91);
  // Body ellipsoid (body space): centre (0, 0.185, -0.03), radii x 0.2, y 0.165, z 0.27
  const onBody = (a: number, z: number, out = 1.12) => {
    const f = Math.max(0.35, Math.sqrt(Math.max(0, 1 - ((z + 0.03) / 0.27) ** 2)));
    return new THREE.Vector3(Math.sin(a) * (0.2 * f + fluff) * out, 0.185 + Math.cos(a) * (0.165 * f + fluff) * out, z);
  };
  const pts: THREE.Vector3[] = [];
  // A messy spiral from the neck to the rump, only over the top half (not under the belly)
  const N = 34;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = Math.sin(t * Math.PI * 4.6) * 1.55 + (rng() - 0.5) * 0.5;
    pts.push(onBody(a, 0.17 - t * 0.38 + (rng() - 0.5) * 0.03, 1.1 + rng() * 0.08));
  }
  // …plus a tangled knot bunched up on one shoulder
  for (let i = 0; i < 7; i++) pts.splice(8 + i, 0, onBody(1.1 + Math.sin(i * 2.1) * 0.35, 0.08 + Math.cos(i * 1.7) * 0.04, 1.2 + rng() * 0.12));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.4);
  const wire = mesh(new THREE.TubeGeometry(curve, 240, 0.0035, 5), std(0x1d4a24, { roughness: 0.5 }));
  g.add(wire);
  // Bulbs: grouped into a few shared materials (by colour and twinkle phase)
  const mats = new Map<string, THREE.MeshStandardMaterial>();
  const bulbGeo = new THREE.SphereGeometry(0.009, 10, 8).scale(1, 1.6, 1);
  const capGeo = new THREE.CylinderGeometry(0.005, 0.005, 0.008, 6);
  const capMat = std(0x2a5a2a);
  const n = 30;
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    const at = curve.getPointAt(u);
    const col = BULB_COLORS[i % BULB_COLORS.length];
    const phase = (i * 7) % 3;
    const key = `${col}:${phase}`;
    let m = mats.get(key);
    if (!m) {
      m = std(col, { emissive: col, emissiveIntensity: 1.4, roughness: 0.25 });
      m.userData.twinkle = phase * 2.1;
      mats.set(key, m);
    }
    const out = new THREE.Vector3(at.x, at.y - 0.185, at.z * 0.3).normalize();
    const bulb = mesh(bulbGeo, m, at.x + out.x * 0.012, at.y + out.y * 0.012, at.z + out.z * 0.012);
    bulb.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), out);
    const cap = mesh(capGeo, capMat, at.x + out.x * 0.003, at.y + out.y * 0.003, at.z + out.z * 0.003);
    cap.quaternion.copy(bulb.quaternion);
    g.add(bulb, cap);
  }
  // The plug, dangling off the end by the tail
  const end = pts[pts.length - 1];
  const dangle = new THREE.CatmullRomCurve3([end, end.clone().add(new THREE.Vector3(0.03, -0.05, -0.03)), end.clone().add(new THREE.Vector3(0.05, -0.12, -0.02))]);
  g.add(mesh(new THREE.TubeGeometry(dangle, 20, 0.0035, 5), std(0x1d4a24, { roughness: 0.5 })));
  const plugAt = dangle.getPointAt(1);
  g.add(mesh(new THREE.BoxGeometry(0.018, 0.028, 0.012), std(0xf2efe6), plugAt.x, plugAt.y - 0.012, plugAt.z));
  for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.003, 0.012, 0.002), std(0xd4b040, { metalness: 1, roughness: 0.3 }), plugAt.x + s * 0.004, plugAt.y - 0.032, plugAt.z));
  return g;
}

/** A ribbon collar with a big golden jingle bell at the front. */
export function makeJingleCollar(color: number, fluff: number): THREE.Group {
  const g = new THREE.Group();
  const ring = mesh(new THREE.TorusGeometry(0.15 + fluff, 0.012, 8, 40), felt(color));
  ring.position.set(0, 0.2, 0.075);
  ring.rotation.x = -0.55;
  ring.scale.set(1.05, 0.85, 1);
  g.add(ring);
  const bell = new THREE.Group();
  const gm = gold();
  bell.add(mesh(new THREE.SphereGeometry(0.03, 20, 14), gm));
  const slot = mesh(new THREE.BoxGeometry(0.044, 0.004, 0.01), std(0x2a1a08), 0, -0.006, 0.026);
  bell.add(slot);
  bell.add(mesh(new THREE.SphereGeometry(0.006, 8, 6), std(0x2a1a08), 0, -0.016, 0.026));
  const loop = mesh(new THREE.TorusGeometry(0.008, 0.003, 6, 12), gm, 0, 0.032, 0);
  bell.add(loop);
  bell.position.set(0, 0.07, 0.28 + fluff);
  bell.userData.jingle = true;
  g.add(bell);
  return g;
}

/** A big red-and-white candy cane strapped across the back. */
export function makeCandyCane(fluff: number): THREE.Group {
  const g = new THREE.Group();
  const path = new THREE.CurvePath<THREE.Vector3>();
  path.add(new THREE.LineCurve3(new THREE.Vector3(0, -0.14, 0), new THREE.Vector3(0, 0.1, 0)));
  path.add(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.1, 0), new THREE.Vector3(0, 0.17, 0), new THREE.Vector3(0.045, 0.17, 0)));
  path.add(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0.045, 0.17, 0), new THREE.Vector3(0.09, 0.17, 0), new THREE.Vector3(0.09, 0.12, 0)));
  const tube = new THREE.TubeGeometry(path, 80, 0.016, 12);
  // Diagonal stripes from the tube's own u/v
  const uv = tube.attributes.uv as THREE.BufferAttribute;
  const cols = new Float32Array(uv.count * 3);
  const red = new THREE.Color(0xd8222a), white = new THREE.Color(0xfbf6ee);
  for (let i = 0; i < uv.count; i++) {
    const c = Math.sin((uv.getX(i) * 18 + uv.getY(i)) * Math.PI * 2) > 0 ? red : white;
    cols.set([c.r, c.g, c.b], i * 3);
  }
  tube.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.add(mesh(tube, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.2, clearcoat: 1 })));
  g.position.set(0.06, 0.33 + fluff, -0.08);
  g.rotation.set(0.2, 0, -0.5);
  return g;
}

function mulberry(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}


/** Wraparound visor shades: one shiny lens across both eyes (head space). */
export function makeVisor(color: number, eyes: THREE.Vector3[]): THREE.Group {
  const g = new THREE.Group();
  const [a, b] = eyes;
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const span = a.distanceTo(b) + 0.11;
  const lensGeo = new THREE.CylinderGeometry(span * 0.62, span * 0.62, 0.05, 32, 1, true, -1.05, 2.1);
  const lens = mesh(lensGeo, new THREE.MeshPhysicalMaterial({ color: 0x14141c, roughness: 0.02, metalness: 0.6, clearcoat: 1, iridescence: 1, iridescenceIOR: 1.6, side: THREE.DoubleSide }));
  lens.position.copy(mid).add(new THREE.Vector3(0, 0.004, -span * 0.62 + 0.035));
  g.add(lens);
  const band = mesh(new THREE.CylinderGeometry(span * 0.63, span * 0.63, 0.008, 32, 1, true, -1.1, 2.2), std(color, { roughness: 0.3, side: THREE.DoubleSide }));
  band.position.copy(lens.position).add(new THREE.Vector3(0, 0.028, 0));
  g.add(band);
  return g;
}

/** Pink heart-shaped glasses (head space). */
export function makeHeartGlasses(color: number, eyes: THREE.Vector3[]): THREE.Group {
  const g = new THREE.Group();
  const heart = new THREE.Shape();
  const k = 0.0042;
  heart.moveTo(0, -6 * k);
  heart.bezierCurveTo(-1 * k, -4 * k, -9 * k, 0, -9 * k, 4 * k);
  heart.bezierCurveTo(-9 * k, 9 * k, -2 * k, 10 * k, 0, 5 * k);
  heart.bezierCurveTo(2 * k, 10 * k, 9 * k, 9 * k, 9 * k, 4 * k);
  heart.bezierCurveTo(9 * k, 0, 1 * k, -4 * k, 0, -6 * k);
  const lensM = new THREE.MeshPhysicalMaterial({ color: 0xff5aa0, roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
  const frameM = std(color, { roughness: 0.3 });
  const centers: THREE.Vector3[] = [];
  for (const e of eyes) {
    const s = Math.sign(e.x);
    const dir = new THREE.Vector3(0.45 * s, 0.1, 1).normalize();
    const c = e.clone().addScaledVector(dir, 0.03);
    centers.push(c);
    const l = mesh(new THREE.ShapeGeometry(heart, 16), lensM);
    l.position.copy(c);
    l.lookAt(c.clone().add(dir));
    g.add(l);
    const rim = mesh(new THREE.ExtrudeGeometry(heart, { depth: 0.004, bevelEnabled: false, curveSegments: 16 }), frameM);
    rim.scale.setScalar(1.08);
    rim.position.copy(c).addScaledVector(dir, -0.003);
    rim.lookAt(c.clone().add(dir));
    g.add(rim);
    const arm = mesh(new THREE.BoxGeometry(0.006, 0.006, 0.09), frameM, c.x + s * 0.03, c.y + 0.005, c.z - 0.05);
    arm.rotation.y = s * 0.5;
    g.add(arm);
  }
  const [a, b] = centers;
  const bridge = mesh(new THREE.CylinderGeometry(0.004, 0.004, a.distanceTo(b) - 0.07, 6), frameM);
  bridge.position.copy(a).add(b).multiplyScalar(0.5).add(new THREE.Vector3(0, 0.012, 0.004));
  bridge.rotation.z = Math.PI / 2;
  g.add(bridge);
  return g;
}

/** A golden monocle over the right eye, with a little chain hanging down (head space). */
export function makeMonocle(eyes: THREE.Vector3[]): THREE.Group {
  const g = new THREE.Group();
  const e = eyes.reduce((m, v) => (v.x > m.x ? v : m), eyes[0]);
  const dir = new THREE.Vector3(0.45, 0.1, 1).normalize();
  const c = e.clone().addScaledVector(dir, 0.028);
  const glass = mesh(new THREE.CircleGeometry(0.036, 24), new THREE.MeshPhysicalMaterial({ color: 0xddeeff, roughness: 0, transmission: 0.6, transparent: true, opacity: 0.35, clearcoat: 1 }));
  glass.position.copy(c);
  glass.lookAt(c.clone().add(dir));
  g.add(glass);
  const rim = mesh(new THREE.TorusGeometry(0.037, 0.0055, 8, 28), gold());
  rim.position.copy(c);
  rim.lookAt(c.clone().add(dir));
  g.add(rim);
  for (let i = 0; i < 8; i++) {
    const link = mesh(new THREE.TorusGeometry(0.005, 0.0015, 4, 8), gold(), c.x + 0.012 + i * 0.002, c.y - 0.04 - i * 0.011, c.z - 0.004 - i * 0.004);
    link.rotation.y = i % 2 ? Math.PI / 2 : 0;
    g.add(link);
  }
  return g;
}

/** A string of pearls round the neck (body space, like the gold chain). */
export function makePearls(fluff: number): THREE.Group {
  const g = new THREE.Group();
  const m = new THREE.MeshPhysicalMaterial({ color: 0xfbf6ee, roughness: 0.15, clearcoat: 1, iridescence: 0.6, sheen: 0.5 });
  const n = 22;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const big = Math.abs(Math.sin(a / 2)) > 0.9;
    g.add(mesh(new THREE.SphereGeometry(big ? 0.021 : 0.016, 12, 10), m, Math.cos(a) * (0.165 + fluff), Math.sin(a) * (0.165 + fluff), 0));
  }
  g.position.set(0, 0.2, 0.075);
  g.rotation.x = -0.55;
  g.scale.set(1.05, 0.85, 1);
  return g;
}

/** Sparkly see-through fairy wings on the back (body space). `userData.flutter` is animated by the model. */
export function makeWings(color: number): THREE.Group {
  const g = new THREE.Group();
  const wing = new THREE.Shape();
  wing.moveTo(0, 0);
  wing.bezierCurveTo(0.05, 0.12, 0.2, 0.2, 0.24, 0.1);
  wing.bezierCurveTo(0.26, 0.02, 0.14, -0.02, 0, 0);
  const low = new THREE.Shape();
  low.moveTo(0, 0);
  low.bezierCurveTo(0.08, -0.02, 0.17, -0.1, 0.12, -0.14);
  low.bezierCurveTo(0.06, -0.16, 0.02, -0.06, 0, 0);
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.1, transparent: true, opacity: 0.55, iridescence: 1, side: THREE.DoubleSide, emissive: color, emissiveIntensity: 0.25, depthWrite: false });
  for (const s of [-1, 1]) {
    const side = new THREE.Group();
    side.add(mesh(new THREE.ShapeGeometry(wing, 16), m));
    side.add(mesh(new THREE.ShapeGeometry(low, 12), m));
    side.scale.x = s;
    side.rotation.y = s * -0.5;
    side.userData.flutter = s;
    g.add(side);
  }
  g.position.set(0, 0.3, -0.06);
  g.scale.setScalar(1.45);
  g.children.forEach((c) => c.children.forEach((o) => (o.castShadow = false)));
  return g;
}
