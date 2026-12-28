import * as THREE from 'three';

export type SDF = (x: number, y: number, z: number) => number;

/**
 * Polygonize a signed distance field with Naive Surface Nets, then project the
 * vertices onto the true surface and use the SDF gradient for smooth normals.
 * Produces a single watertight organic mesh — far smoother than unioned primitives.
 */
export function surfaceNets(sdf: SDF, min: THREE.Vector3, max: THREE.Vector3, cell: number): THREE.BufferGeometry {
  const nx = Math.ceil((max.x - min.x) / cell) + 1;
  const ny = Math.ceil((max.y - min.y) / cell) + 1;
  const nz = Math.ceil((max.z - min.z) / cell) + 1;
  const idx = (x: number, y: number, z: number) => x + nx * (y + ny * z);

  const field = new Float32Array(nx * ny * nz);
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) field[idx(x, y, z)] = sdf(min.x + x * cell, min.y + y * cell, min.z + z * cell);

  const cellVert = new Int32Array(nx * ny * nz).fill(-1);
  const positions: number[] = [];
  const corners = [
    [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
  ];
  const edges = [
    [0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const v = new Float32Array(8);

  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const [cx, cy, cz] = corners[c];
          v[c] = field[idx(x + cx, y + cy, z + cz)];
          if (v[c] < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, n = 0;
        for (const [a, b] of edges) {
          if ((v[a] < 0) === (v[b] < 0)) continue;
          const t = v[a] / (v[a] - v[b]);
          const ca = corners[a], cb = corners[b];
          sx += ca[0] + (cb[0] - ca[0]) * t;
          sy += ca[1] + (cb[1] - ca[1]) * t;
          sz += ca[2] + (cb[2] - ca[2]) * t;
          n++;
        }
        cellVert[idx(x, y, z)] = positions.length / 3;
        positions.push(min.x + (x + sx / n) * cell, min.y + (y + sy / n) * cell, min.z + (z + sz / n) * cell);
      }

  // Faces: one quad per sign-changing grid edge, connecting the 4 cells around it.
  const indices: number[] = [];
  for (let z = 1; z < nz - 1; z++)
    for (let y = 1; y < ny - 1; y++)
      for (let x = 1; x < nx - 1; x++) {
        const inside = field[idx(x, y, z)] < 0;
        // X edge: (x,y,z)->(x+1,y,z); cells around share y-1/z-1
        if (x < nx - 1 && inside !== field[idx(x + 1, y, z)] < 0) {
          quad(cellVert[idx(x, y, z)], cellVert[idx(x, y - 1, z)], cellVert[idx(x, y - 1, z - 1)], cellVert[idx(x, y, z - 1)], inside);
        }
        if (y < ny - 1 && inside !== field[idx(x, y + 1, z)] < 0) {
          quad(cellVert[idx(x, y, z)], cellVert[idx(x, y, z - 1)], cellVert[idx(x - 1, y, z - 1)], cellVert[idx(x - 1, y, z)], inside);
        }
        if (z < nz - 1 && inside !== field[idx(x, y, z + 1)] < 0) {
          quad(cellVert[idx(x, y, z)], cellVert[idx(x - 1, y, z)], cellVert[idx(x - 1, y - 1, z)], cellVert[idx(x, y - 1, z)], inside);
        }
      }

  function quad(a: number, b: number, c: number, d: number, flip: boolean) {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) indices.push(a, b, c, a, c, d);
    else indices.push(a, c, b, a, d, c);
  }

  // Project onto the surface and compute gradient normals.
  const normals = new Float32Array(positions.length);
  const e = cell * 0.5;
  for (let i = 0; i < positions.length; i += 3) {
    let px = positions[i], py = positions[i + 1], pz = positions[i + 2];
    let gx = 0, gy = 0, gz = 0;
    for (let iter = 0; iter < 3; iter++) {
      const d = sdf(px, py, pz);
      gx = sdf(px + e, py, pz) - sdf(px - e, py, pz);
      gy = sdf(px, py + e, pz) - sdf(px, py - e, pz);
      gz = sdf(px, py, pz + e) - sdf(px, py, pz - e);
      const len = Math.hypot(gx, gy, gz) || 1;
      gx /= len; gy /= len; gz /= len;
      const step = Math.max(-cell, Math.min(cell, d));
      px -= gx * step; py -= gy * step; pz -= gz * step;
    }
    positions[i] = px; positions[i + 1] = py; positions[i + 2] = pz;
    normals[i] = gx; normals[i + 1] = gy; normals[i + 2] = gz;
  }

  // Orient every triangle to agree with the SDF gradient (robust to winding conventions).
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const nx2 = normals[a] + normals[b] + normals[c];
    const ny2 = normals[a + 1] + normals[b + 1] + normals[c + 1];
    const nz2 = normals[a + 2] + normals[b + 2] + normals[c + 2];
    if (fx * nx2 + fy * ny2 + fz * nz2 < 0) {
      const tmp = indices[t + 1];
      indices[t + 1] = indices[t + 2];
      indices[t + 2] = tmp;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setIndex(indices);
  return geo;
}

/** Ellipsoid SDF approximation (good enough for blending organic shapes). */
export function sdEllipsoid(x: number, y: number, z: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): number {
  const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
  const k0 = Math.hypot(px, py, pz);
  const k1 = Math.hypot(px / rx, py / ry, pz / rz);
  return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}

/** Polynomial smooth minimum: blends two distances with radius k. */
export function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
