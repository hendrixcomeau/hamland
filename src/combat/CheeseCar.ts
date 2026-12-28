import * as THREE from 'three';

/**
 * The Cheese Car: a classic triangular slice of holey cheese on four chunky wheels.
 * Pointy end forward, the curved rind at the back with a cracker spoiler, holes
 * punched right through it, and a big hole in the middle-back that the hamster sits
 * in like a cockpit. Found in the secret room inside a fake pillar in the King Rat's
 * throne room; it replaces your hamster ball.
 *
 * Built around the ball's centre (y = 0, ground at y = -r), facing +z.
 * `wheels` spin with speed; `front` wheels also steer; `body` leans in drifts.
 */
export interface CheeseCarParts {
  group: THREE.Group;
  body: THREE.Group;
  wheels: THREE.Object3D[];
  front: THREE.Object3D[];
}

/** How high the hamster's feet sit above the ground in the cockpit. */
export const CHEESE_SEAT = 0.16;

/** Where a friend rides along: on the cheesy bonnet in front of the cockpit. `center` = the car's ball centre. */
export function carPassengerSeat(center: THREE.Vector3, heading: number, out = new THREE.Vector3(), r = 0.55): THREE.Vector3 {
  const lz = r * 0.62, ly = -r + CHEESE_SEAT - 0.02 + r * 0.5;
  return out.set(center.x + Math.sin(heading) * lz, center.y + ly, center.z + Math.cos(heading) * lz);
}

export function makeCheeseCar(r = 0.55): CheeseCarParts {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  const cheeseTop = new THREE.MeshPhysicalMaterial({ color: 0xf8c83e, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.45, sheen: 0.5, sheenColor: new THREE.Color(0xfff2b8) });
  const cheeseCut = new THREE.MeshStandardMaterial({ color: 0xefb52c, roughness: 0.7 });
  const rindMat = new THREE.MeshStandardMaterial({ color: 0xd9871a, roughness: 0.55 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x1d1b1a, roughness: 0.85 });
  const hub = new THREE.MeshStandardMaterial({ color: 0xffe27a, metalness: 0.6, roughness: 0.3 });
  const cracker = new THREE.MeshStandardMaterial({ color: 0xd9a35c, roughness: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 0.6 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 1, roughness: 0.2 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xbfe6ff, roughness: 0.05, transmission: 0.6, transparent: true, opacity: 0.45, side: THREE.DoubleSide });

  // Slice footprint (top view). Shape coords: x = world x, y = -world z (see rotation below).
  const nose = r * 1.5;          // pointy tip, forward
  const back = -r * 0.8;        // the rind edge
  const half = r * 0.92;         // half-width at the back
  const T = r * 0.5;             // slice thickness
  const yb = -r + CHEESE_SEAT - 0.02; // underside of the slice
  const P = (x: number, z: number) => new THREE.Vector2(x, -z);
  const sh = new THREE.Shape();
  // Edges from the back corners to the nose, with a round "bite" taken out of each side.
  const edge = (side: number, biteAt: number, biteR: number): THREE.Vector2[] => {
    const pts: THREE.Vector2[] = [];
    const ax = side * half, az = back;
    const steps = 14;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = ax * (1 - t), z = az + (nose - az) * t;
      const d = Math.abs(t - biteAt) * Math.hypot(ax, nose - az);
      if (d < biteR) {
        // Push the edge inward to make a semicircular bite
        const inward = Math.sqrt(biteR * biteR - d * d);
        pts.push(P(x - side * inward * 0.9, z));
      } else pts.push(P(x, z));
    }
    return pts;
  };
  const left = edge(-1, 0.42, r * 0.17);
  const right = edge(1, 0.25, r * 0.13);
  // The back edge is a circular arc (part of the cheese wheel's rim), bulging backward
  const bulge = r * 0.2;
  const R0 = (half * half + bulge * bulge) / (2 * bulge);
  const cz = back - bulge + R0;
  const alpha = Math.asin(half / R0);
  const rim = (rad: number, a: number) => P(Math.sin(a) * rad, cz - Math.cos(a) * rad);
  // Start at the nose, down the right edge, round the rind arc, up the left edge.
  sh.moveTo(0, -nose);
  for (let i = right.length - 2; i >= 0; i--) sh.lineTo(right[i].x, right[i].y);
  for (let i = 1; i < 16; i++) { const v = rim(R0, alpha - (i / 16) * 2 * alpha); sh.lineTo(v.x, v.y); }
  for (let i = 0; i < left.length - 1; i++) sh.lineTo(left[i].x, left[i].y);
  sh.closePath();
  // Holes right through the slice (the big one at the back is the cockpit)
  const holeSpots: [number, number, number][] = [
    [0, -r * 0.28, r * 0.34],   // cockpit
    [r * 0.12, r * 0.62, r * 0.12],
    [-r * 0.1, r * 1.0, r * 0.07],
    [r * 0.5, -r * 0.55, r * 0.1],
    [-r * 0.52, -r * 0.5, r * 0.13],
    [-r * 0.2, r * 0.38, r * 0.06],
  ];
  for (const [x, z, hr] of holeSpots) {
    const h = new THREE.Path();
    h.absarc(x, -z, hr, 0, Math.PI * 2, true);
    sh.holes.push(h);
  }
  const geo = new THREE.ExtrudeGeometry(sh, { depth: T, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.035, bevelSegments: 4, curveSegments: 24 });
  geo.rotateX(-Math.PI / 2); // extrusion goes up; shape y becomes -z
  const slice = new THREE.Mesh(geo, [cheeseTop, cheeseCut]);
  slice.position.y = yb;
  slice.castShadow = true;
  slice.receiveShadow = true;
  body.add(slice);

  // Shallow craters on the top (holes that don't go all the way through)
  const crater = new THREE.CircleGeometry(1, 18);
  for (const [x, z, s] of [[r * 0.35, r * 0.15, 0.06], [-r * 0.4, r * 0.05, 0.05], [r * 0.05, r * 0.85, 0.04], [-r * 0.15, -r * 0.75, 0.045], [r * 0.25, -r * 0.8, 0.035]] as const) {
    const c = new THREE.Mesh(crater, cheeseCut);
    c.scale.setScalar(s);
    c.rotation.x = -Math.PI / 2;
    c.position.set(x, yb + T + 0.037, z);
    body.add(c);
  }

  // The rind: a curved orange band hugging the back edge
  const rindShape = new THREE.Shape();
  const inner = R0 - 0.03, outer = R0 + 0.06, n = 20;
  for (let i = 0; i <= n; i++) {
    const v = rim(outer, -alpha + (i / n) * 2 * alpha);
    if (i === 0) rindShape.moveTo(v.x, v.y); else rindShape.lineTo(v.x, v.y);
  }
  for (let i = n; i >= 0; i--) { const v = rim(inner, -alpha + (i / n) * 2 * alpha); rindShape.lineTo(v.x, v.y); }
  const rindGeo = new THREE.ExtrudeGeometry(rindShape, { depth: T + 0.06, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2 });
  rindGeo.rotateX(-Math.PI / 2);
  const rind = new THREE.Mesh(rindGeo, rindMat);
  rind.position.y = yb - 0.03;
  rind.castShadow = true;
  body.add(rind);

  // Cockpit: a seat cushion in the hole, a little windscreen and a steering wheel
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.32, r * 0.32, 0.04, 24), new THREE.MeshStandardMaterial({ color: 0xb5332b, roughness: 0.7 }));
  seat.position.set(0, -r + CHEESE_SEAT - 0.02, -r * 0.28);
  body.add(seat);
  const ws = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.36, r * 0.36, r * 0.32, 20, 1, true, -0.9, 1.8), glass);
  ws.position.set(0, yb + T + r * 0.16, -r * 0.28);
  body.add(ws);
  const frame = new THREE.Mesh(new THREE.TorusGeometry(r * 0.36, 0.012, 6, 20, 1.8), chrome);
  frame.rotation.set(Math.PI / 2, 0, Math.PI / 2 - 0.9);
  frame.position.set(0, yb + T + r * 0.32, -r * 0.28);
  body.add(frame);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 16), dark);
  wheel.position.set(0, yb + T + 0.06, r * 0.02);
  wheel.rotation.x = -0.9;
  body.add(wheel);
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.12, 6), dark);
  column.position.set(0, yb + T + 0.02, r * 0.06);
  column.rotation.x = -0.9;
  body.add(column);

  // Cracker spoiler on two little posts, behind the rind
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.18, 6), rindMat);
    post.position.set(s * half * 0.45, yb + T + 0.11, back - bulge * 0.6);
    body.add(post);
  }
  const sp = new THREE.Mesh(new THREE.BoxGeometry(half * 1.5, 0.035, 0.2), cracker);
  sp.position.set(0, yb + T + 0.21, back - bulge * 0.7);
  sp.rotation.x = 0.15;
  sp.castShadow = true;
  body.add(sp);
  for (let i = 0; i < 8; i++) {
    const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.01, 6), cheeseCut);
    dot.position.set((i - 3.5) * half * 0.17, yb + T + 0.23, back - bulge * 0.7);
    body.add(dot);
  }
  // Twin exhausts under the rind
  for (const s of [-1, 1]) {
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.14, 10), chrome);
    ex.rotation.x = Math.PI / 2;
    ex.position.set(s * half * 0.35, yb + 0.03, back - bulge - 0.04);
    body.add(ex);
  }
  // Headlights just behind the nose, on the top edge
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 2.4, 1.6) }));
    hl.position.set(s * r * 0.17, yb + T * 0.6, nose - r * 0.32);
    body.add(hl);
  }

  // Wheels: big at the back, smaller at the front, on axles under the slice
  const wheels: THREE.Object3D[] = [];
  const front: THREE.Object3D[] = [];
  const widthAt = (z: number) => half * (nose - z) / (nose - back);
  for (const [z, wr, isFront] of [[r * 0.72, r * 0.27, true], [-r * 0.6, r * 0.33, false]] as const) {
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, widthAt(z) * 2 + 0.16, 6), dark);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, -r + wr, z);
    g.add(axle);
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group(); // steers (front only)
      pivot.position.set(s * (widthAt(z) + 0.09), -r + wr, z);
      const w = new THREE.Group();     // spins
      const t = new THREE.Mesh(new THREE.CylinderGeometry(wr, wr, 0.12, 22), tyre);
      t.rotation.z = Math.PI / 2;
      t.castShadow = true;
      w.add(t);
      const h = new THREE.Mesh(new THREE.CylinderGeometry(wr * 0.55, wr * 0.55, 0.13, 6), hub);
      h.rotation.z = Math.PI / 2;
      w.add(h);
      // A cheese-hole hubcap so you can see them spin
      const cap = new THREE.Mesh(new THREE.CircleGeometry(wr * 0.16, 10), cheeseCut);
      cap.position.set(s * 0.066, wr * 0.25, 0);
      cap.rotation.y = s * Math.PI / 2;
      w.add(cap);
      pivot.add(w);
      g.add(pivot);
      wheels.push(w);
      if (isFront) front.push(pivot);
    }
  }
  return { group: g, body, wheels, front };
}
