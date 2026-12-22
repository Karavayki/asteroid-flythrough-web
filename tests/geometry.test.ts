/** The rock shapes: closed, smooth, the same at every level of detail, and held by their hit egg. */
import { describe, expect, it } from "vitest";
import { SHAPE_COUNT } from "../src/core/config";
import { LOD_DETAILS } from "../src/core/lod";
import { displacement, hitEgg, icosphere, rockMesh, shapeParams } from "../src/core/shapes";

describe("icosphere", () => {
  for (const d of [0, 1, 2, 3, 4]) {
    it(`detail ${d}: right size, on the unit sphere, closed`, () => {
      const { positions, indices } = icosphere(d);
      expect(indices.length / 3).toBe(20 * 4 ** d);
      expect(positions.length / 3).toBe(10 * 4 ** d + 2);
      for (let i = 0; i < positions.length; i += 3) expect(Math.hypot(positions[i], positions[i + 1], positions[i + 2])).toBeCloseTo(1, 9);
      // every edge is shared by exactly two triangles, in opposite directions (a closed, consistently wound surface)
      const edges = new Map<string, number>();
      for (let i = 0; i < indices.length; i += 3)
        for (let k = 0; k < 3; k++) {
          const a = indices[i + k];
          const b = indices[i + ((k + 1) % 3)];
          edges.set(`${a}>${b}`, (edges.get(`${a}>${b}`) ?? 0) + 1);
        }
      for (const [e, n] of edges) {
        expect(n).toBe(1);
        const [a, b] = e.split(">");
        expect(edges.get(`${b}>${a}`)).toBe(1);
      }
    });
  }
  it("triangles face outwards", () => {
    const { positions: p, indices: ix } = icosphere(2);
    for (let i = 0; i < ix.length; i += 3) {
      const [a, b, c] = [ix[i] * 3, ix[i + 1] * 3, ix[i + 2] * 3];
      const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
      const v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      expect(n[0] * p[a] + n[1] * p[a + 1] + n[2] * p[a + 2]).toBeGreaterThan(0);
    }
  });
});

describe("rock shapes", () => {
  const params = shapeParams();
  it("five shapes, the same every visit, within the original's random ranges", () => {
    expect(params).toHaveLength(SHAPE_COUNT);
    expect(shapeParams()).toEqual(params);
    for (const p of params) {
      expect(p.freq1).toBeGreaterThanOrEqual(1);
      expect(p.freq1).toBeLessThan(4);
      expect(p.freq2).toBeGreaterThanOrEqual(3);
      expect(p.freq2).toBeLessThan(6);
      expect(p.amp1).toBeGreaterThanOrEqual(0.15);
      expect(p.amp1).toBeLessThan(0.4);
      expect(p.amp2).toBeGreaterThanOrEqual(0.05);
      expect(p.amp2).toBeLessThan(0.15);
      for (const s of p.stretch) {
        expect(s).toBeGreaterThanOrEqual(0.6);
        expect(s).toBeLessThan(1.5);
      }
    }
    // and they differ from each other
    expect(new Set(params.map((p) => p.freq1.toFixed(6))).size).toBe(SHAPE_COUNT);
  });
  it("the surface never folds in on itself: every point stays outside the centre", () => {
    for (const p of params) {
      const { positions } = icosphere(4);
      for (let i = 0; i < positions.length; i += 3) expect(1 + displacement(p, positions[i], positions[i + 1], positions[i + 2])).toBeGreaterThan(0.2);
    }
  });
  it("meshes have real numbers, unit normals that point outwards", () => {
    for (const p of params)
      for (const d of LOD_DETAILS) {
        const m = rockMesh(p, d);
        expect(m.positions.every(Number.isFinite)).toBe(true);
        let outward = 0;
        for (let i = 0; i < m.normals.length; i += 3) {
          expect(Math.hypot(m.normals[i], m.normals[i + 1], m.normals[i + 2])).toBeCloseTo(1, 4);
          if (m.normals[i] * m.positions[i] + m.normals[i + 1] * m.positions[i + 1] + m.normals[i + 2] * m.positions[i + 2] > 0) outward++;
        }
        expect(outward / (m.normals.length / 3)).toBeGreaterThan(0.97);
      }
  });
  it("a far (coarse) rock is the same rock as a near one: its corners sit on the detailed surface", () => {
    for (const p of params) {
      const fine = rockMesh(p, 4).positions;
      const coarse = rockMesh(p, 1).positions;
      const set = new Set<string>();
      for (let i = 0; i < fine.length; i += 3) set.add(`${fine[i].toFixed(4)},${fine[i + 1].toFixed(4)},${fine[i + 2].toFixed(4)}`);
      for (let i = 0; i < coarse.length; i += 3) expect(set.has(`${coarse[i].toFixed(4)},${coarse[i + 1].toFixed(4)},${coarse[i + 2].toFixed(4)}`)).toBe(true);
    }
  });
  it("the hit egg holds every point of the rock, at every level of detail, but not much more", () => {
    for (const p of params) {
      const [ax, ay, az] = hitEgg(p);
      for (const d of LOD_DETAILS) {
        const m = rockMesh(p, d).positions;
        let most = 0;
        for (let i = 0; i < m.length; i += 3) {
          const k = Math.hypot(m[i] / ax, m[i + 1] / ay, m[i + 2] / az);
          expect(k).toBeLessThanOrEqual(1 + 1e-6);
          most = Math.max(most, k);
        }
        if (d === 4) expect(most).toBeGreaterThan(0.999); // touches the rock somewhere
      }
    }
  });
});
