/**
 * The five rock shapes, made the way generate_asteroids.py made them: a sphere whose surface is
 * pushed in and out by two waves and a little roughness, then stretched along x, y and z.
 * The same shape can be built at several levels of detail; they all share the same surface.
 */
import { SHAPE_COUNT } from "./config";
import { Rng } from "./rng";

export interface ShapeParams {
  freq1: number;
  freq2: number;
  amp1: number;
  amp2: number;
  stretch: [number, number, number];
}

export interface Mesh {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

/** Same random ranges as generate_asteroids.py, but seeded so every visit gets the same rocks. */
export function shapeParams(seed = 2026): ShapeParams[] {
  const rng = new Rng(seed);
  const out: ShapeParams[] = [];
  for (let i = 0; i < SHAPE_COUNT; i++) {
    const freq1 = rng.uniform(1, 4);
    const freq2 = rng.uniform(3, 6);
    const amp1 = rng.uniform(0.15, 0.4);
    const amp2 = rng.uniform(0.05, 0.15);
    const stretch: [number, number, number] = [rng.uniform(0.6, 1.5), rng.uniform(0.6, 1.5), rng.uniform(0.6, 1.5)];
    out.push({ freq1, freq2, amp1, amp2, stretch });
  }
  return out;
}

/** An icosphere of radius 1 with shared (indexed) vertices; `detail` 0 is the 20-face icosahedron. */
export function icosphere(detail: number): { positions: number[]; indices: number[] } {
  const t = (1 + Math.sqrt(5)) / 2;
  const pos: number[] = [];
  const push = (x: number, y: number, z: number) => {
    const l = Math.hypot(x, y, z);
    pos.push(x / l, y / l, z / l);
    return pos.length / 3 - 1;
  };
  for (const [x, y, z] of [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ]) push(x, y, z);
  let faces = [
    0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
    3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
  ];
  for (let d = 0; d < detail; d++) {
    const mids = new Map<number, number>();
    const mid = (a: number, b: number) => {
      const key = a < b ? a * 1e6 + b : b * 1e6 + a;
      let m = mids.get(key);
      if (m === undefined) {
        m = push(pos[a * 3] + pos[b * 3], pos[a * 3 + 1] + pos[b * 3 + 1], pos[a * 3 + 2] + pos[b * 3 + 2]);
        mids.set(key, m);
      }
      return m;
    };
    const next: number[] = [];
    for (let i = 0; i < faces.length; i += 3) {
      const [a, b, c] = [faces[i], faces[i + 1], faces[i + 2]];
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      next.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
    }
    faces = next;
  }
  return { positions: pos, indices: faces };
}

/** Small fixed roughness for a point on the sphere: the same point always gets the same value, at any detail. */
export function roughness(x: number, y: number, z: number): number {
  const q = (v: number) => Math.round(v * 1e5);
  let h = Math.imul(q(x), 0x27d4eb2d) ^ Math.imul(q(y), 0x165667b1) ^ Math.imul(q(z), 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967296) * 0.06 - 0.03;
}

/** How far the surface moves out (+) or in (-) at a point on the unit sphere. */
export function displacement(p: ShapeParams, x: number, y: number, z: number): number {
  const n1 = Math.sin(x * p.freq1) * Math.cos(y * p.freq1) * Math.sin(z * p.freq1);
  const n2 = Math.sin(x * p.freq2 + 1) * Math.cos(y * p.freq2 + 2) * Math.sin(z * p.freq2 + 3);
  return n1 * p.amp1 + n2 * p.amp2 + roughness(x, y, z);
}

/** Build one rock at one level of detail, with smooth (area-weighted) normals. */
export function rockMesh(p: ShapeParams, detail: number): Mesh {
  const { positions: sphere, indices } = icosphere(detail);
  const n = sphere.length / 3;
  const positions = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = sphere[i * 3];
    const y = sphere[i * 3 + 1];
    const z = sphere[i * 3 + 2];
    const r = 1 + displacement(p, x, y, z);
    positions[i * 3] = x * r * p.stretch[0];
    positions[i * 3 + 1] = y * r * p.stretch[1];
    positions[i * 3 + 2] = z * r * p.stretch[2];
  }
  return { positions, normals: vertexNormals(positions, indices), indices: Uint32Array.from(indices) };
}

export function vertexNormals(pos: Float32Array, idx: ArrayLike<number>): Float32Array {
  const nrm = new Float32Array(pos.length);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3;
    const b = idx[i + 1] * 3;
    const c = idx[i + 2] * 3;
    const ux = pos[b] - pos[a];
    const uy = pos[b + 1] - pos[a + 1];
    const uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a];
    const vy = pos[c + 1] - pos[a + 1];
    const vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      nrm[k] += nx;
      nrm[k + 1] += ny;
      nrm[k + 2] += nz;
    }
  }
  for (let i = 0; i < nrm.length; i += 3) {
    const l = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) || 1;
    nrm[i] /= l;
    nrm[i + 1] /= l;
    nrm[i + 2] /= l;
  }
  return nrm;
}

/** Half-size of the rock along its own x, y and z: the box (and the egg shape) that holds all of it. */
export function extents(m: Mesh): [number, number, number] {
  const e: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < m.positions.length; i += 3)
    for (let k = 0; k < 3; k++) e[k] = Math.max(e[k], Math.abs(m.positions[i + k]));
  return e;
}

/**
 * The egg (ellipsoid) used for hits and bumps, as half-sizes in rock units: the stretch of the
 * rock times its largest bump. Every point of the rock is inside it, so a shot at any part of the
 * rock you can see counts.
 */
export function hitEgg(p: ShapeParams, detail = 4): [number, number, number] {
  const { positions } = icosphere(detail);
  let rmax = 0;
  for (let i = 0; i < positions.length; i += 3) rmax = Math.max(rmax, 1 + displacement(p, positions[i], positions[i + 1], positions[i + 2]));
  return [p.stretch[0] * rmax, p.stretch[1] * rmax, p.stretch[2] * rmax];
}

export function hitShapes(seed = 2026, detail = 4): [number, number, number][] {
  return shapeParams(seed).map((p) => hitEgg(p, detail));
}
