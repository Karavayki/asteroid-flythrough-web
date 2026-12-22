import { describe, expect, it } from "vitest";
import { CAMERA_FOV } from "../src/core/config";
import { LOD_DETAILS, LOD_MIN_PX, lodFor, screenRadius, verticalFov } from "../src/core/lod";

describe("levels of detail and the view", () => {
  it("bigger on screen means more detail, and every size has a level", () => {
    let lastDetail = 0;
    for (const px of [0, 1, 4, 5, 10, 18, 50, 70, 200, Infinity]) {
      const l = lodFor(px);
      expect(l).toBeGreaterThanOrEqual(0);
      expect(l).toBeLessThan(LOD_DETAILS.length);
      expect(LOD_DETAILS[l]).toBeGreaterThanOrEqual(lastDetail);
      lastDetail = LOD_DETAILS[l];
    }
    expect(lodFor(LOD_MIN_PX[0])).toBe(0);
  });
  it("screen size: half as far is twice as big; inside it is huge", () => {
    const a = screenRadius(100, 4000, 100, 720);
    expect(screenRadius(100, 2000, 100, 720)).toBeCloseTo(a * 2, 6);
    expect(screenRadius(100, 50, 100, 720)).toBe(Infinity);
  });
  it("the original's 100 degree view at 16:9; never wider than that up and down", () => {
    expect(verticalFov(16 / 9)).toBeCloseTo(CAMERA_FOV, 6);
    expect(verticalFov(21 / 9)).toBeLessThan(CAMERA_FOV);
    expect(verticalFov(9 / 16)).toBe(CAMERA_FOV);
    expect(verticalFov(4 / 3)).toBe(CAMERA_FOV);
  });
  it("on wide screens the sideways view stays the original's", () => {
    const side = (aspect: number) => 2 * Math.atan(Math.tan((verticalFov(aspect) / 2) * (Math.PI / 180)) * aspect);
    expect(side(21 / 9)).toBeCloseTo(side(16 / 9), 6);
  });
});
