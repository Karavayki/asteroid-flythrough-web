/** The flying camera (src/camera.py): speeds, turning, limits. */
import { describe, expect, it } from "vitest";
import { FlyCamera, NO_CONTROLS } from "../src/core/camera";
import { CAMERA_BASE_SPEED, CAMERA_STRAFE_SPEED, CAMERA_TURN_SPEED, PITCH_LIMIT } from "../src/core/config";
import { cross, dot, length, v3 } from "../src/core/vec";

const step = (c: FlyCamera, secs: number, ctl: Partial<typeof NO_CONTROLS> = {}) => {
  for (let i = 0; i < Math.round(secs * 60); i++) c.update(1 / 60, { ...NO_CONTROLS, ...ctl });
};

describe("flying camera", () => {
  it("starts looking down -Z with a level horizon", () => {
    const c = new FlyCamera();
    expect(c.front.z).toBeCloseTo(-1);
    expect(c.up.y).toBeCloseTo(1);
    expect(c.right.x).toBeCloseTo(1);
  });
  it("drifts forward at the base speed, twice as fast with W, stops with S", () => {
    const a = new FlyCamera();
    step(a, 1);
    expect(a.position.z).toBeCloseTo(-CAMERA_BASE_SPEED, 3);
    const b = new FlyCamera();
    step(b, 1, { faster: true });
    expect(b.position.z).toBeCloseTo(-2 * CAMERA_BASE_SPEED, 3);
    expect(b.speed).toBe(2 * CAMERA_BASE_SPEED);
    const c = new FlyCamera();
    step(c, 1, { slower: true });
    expect(length(c.position)).toBeCloseTo(0, 6);
  });
  it("slides sideways with A and D", () => {
    const c = new FlyCamera();
    step(c, 1, { right: true, slower: true });
    expect(c.position.x).toBeCloseTo(CAMERA_STRAFE_SPEED, 3);
    step(c, 2, { left: true, slower: true });
    expect(c.position.x).toBeCloseTo(-CAMERA_STRAFE_SPEED, 3);
  });
  it("turns 50 degrees a second and keeps its three directions square to each other", () => {
    const c = new FlyCamera();
    step(c, 1, { turnRight: true });
    expect(c.yaw).toBeCloseTo(-90 + CAMERA_TURN_SPEED, 3);
    step(c, 0.5, { turnUp: true, turnLeft: true });
    expect(c.pitch).toBeCloseTo(CAMERA_TURN_SPEED / 2, 3);
    for (const [a, b] of [[c.front, c.up], [c.front, c.right], [c.up, c.right]]) expect(dot(a, b)).toBeCloseTo(0, 9);
    for (const v of [c.front, c.up, c.right]) expect(length(v)).toBeCloseTo(1, 9);
    // right-handed: right x up = -front... i.e. front x up = right
    const r = cross(c.front, c.up);
    expect(dot(r, c.right)).toBeCloseTo(1, 9);
  });
  it("can't flip over: looking up or down stops just short of straight", () => {
    const c = new FlyCamera();
    step(c, 10, { turnUp: true });
    expect(c.pitch).toBe(PITCH_LIMIT);
    expect(c.up.y).toBeGreaterThan(0);
    step(c, 10, { turnDown: true });
    expect(c.pitch).toBe(-PITCH_LIMIT);
  });
  it("yaw stays a small number however long you circle", () => {
    const c = new FlyCamera();
    step(c, 120, { turnRight: true });
    expect(Math.abs(c.yaw)).toBeLessThanOrEqual(180);
  });
  it("lookAlong points the camera where asked", () => {
    const c = new FlyCamera();
    const d = v3(1, 0.5, 2);
    c.lookAlong(d);
    expect(dot(c.front, v3(1 / length(d), 0.5 / length(d), 2 / length(d)))).toBeCloseTo(1, 9);
  });
});
