/** The asteroid field (src/asteroid_field.py): wrapping, shooting, saucers, effects, bumping. */
import { describe, expect, it } from "vitest";
import * as C from "../src/core/config";
import { Field, SAUCER_PASS_RANGE, STATION_BOX } from "../src/core/field";
import { Rng } from "../src/core/rng";
import { rockMesh, shapeParams } from "../src/core/shapes";
import { add, dist, dot, length, normalize, rotate, scale, sub, v3 } from "../src/core/vec";
import { DT, emptyField, place } from "./helpers";

const eye = (position = v3(), front = v3(0, 0, -1), up = v3(0, 1, 0)) => ({ position, front, up });

describe("the field", () => {
  it("has the original's 800 rocks, 120 stations and 4 saucers, all inside the cube", () => {
    const f = new Field(3);
    const count = (k: string) => f.entities.filter((e) => e.kind === k).length;
    expect(count("asteroid")).toBe(C.ASTEROID_COUNT);
    expect(count("station")).toBe(C.SPACE_STATION_COUNT);
    expect(count("saucer")).toBe(C.FLYING_SAUCER_COUNT);
    for (const e of f.entities) for (const k of ["x", "y", "z"] as const) expect(Math.abs(e.pos[k])).toBeLessThanOrEqual(C.HALF_FIELD);
    expect(new Set(f.entities.map((e) => e.id)).size).toBe(f.entities.length);
  });
  it("sizes, spins and speeds are in the original's ranges", () => {
    const f = new Field(5);
    for (const e of f.entities) {
      expect(length(e.axis)).toBeCloseTo(1, 9);
      if (e.kind === "asteroid") {
        expect(e.scale).toBeGreaterThanOrEqual(C.ASTEROID_SCALE_MIN);
        expect(e.scale).toBeLessThanOrEqual(C.ASTEROID_SCALE_MAX);
        expect(e.spin).toBeGreaterThanOrEqual(C.ASTEROID_ROT_SPEED_MIN);
        expect(e.shape).toBeGreaterThanOrEqual(0);
        expect(e.shape).toBeLessThan(C.SHAPE_COUNT);
      } else if (e.kind === "station") {
        expect(e.scale).toBeGreaterThanOrEqual(C.STATION_SCALE_MIN);
        expect(e.scale).toBeLessThanOrEqual(C.STATION_SCALE_MAX);
        expect(length(e.vel)).toBe(0);
      } else {
        expect(e.axis.y).toBe(1);
        expect(Math.abs(e.vel.x)).toBeLessThanOrEqual(C.SAUCER_SPEED_XZ);
        expect(Math.abs(e.vel.y)).toBeLessThanOrEqual(C.SAUCER_SPEED_Y);
      }
    }
  });
  it("the same seed makes the same field", () => {
    expect(new Field(9).entities).toEqual(new Field(9).entities);
  });
});

describe("wrapping around the camera", () => {
  it("keeps everything inside the cube around the camera, even after a big jump", () => {
    const f = new Field(1);
    const cam = v3();
    for (const jump of [v3(30000, 0, 0), v3(-1e6, 2e6, 123456), v3(0.5, 0, -99999)]) {
      cam.x += jump.x;
      cam.y += jump.y;
      cam.z += jump.z;
      f.update(DT, eye(cam));
      for (const e of f.entities) if (!e.dead) for (const k of ["x", "y", "z"] as const) expect(Math.abs(e.pos[k] - cam[k])).toBeLessThanOrEqual(C.HALF_FIELD + 1e-6);
    }
  });
  it("a rock that wraps comes back as a new rock (new size and spin)", () => {
    const { field } = emptyField();
    const e = place(field, "asteroid", v3(C.HALF_FIELD - 1, 0, 0), { vel: v3(100, 0, 0), scale: 77, spin: 2 });
    field.update(0.1, eye());
    expect(e.pos.x).toBeLessThan(0);
    expect(e.scale).not.toBe(77);
  });
  it("a rock that doesn't wrap keeps its looks and drifts and spins", () => {
    const { field } = emptyField();
    const e = place(field, "asteroid", v3(0, 0, -5000), { vel: v3(1, 0, 0), scale: 77, spin: 2 });
    field.update(0.5, eye());
    expect(e.scale).toBe(77);
    expect(e.pos.x).toBeCloseTo(0.5, 9);
    expect(e.angle).toBeCloseTo(1, 9);
  });
});

describe("the player's laser", () => {
  it("breaks the nearest rock on the line of sight, not the one behind it", () => {
    const { field } = emptyField();
    const far = place(field, "asteroid", v3(0, 0, -6000), { scale: 100 });
    const near = place(field, "asteroid", v3(0, 0, -3000), { scale: 100 });
    expect(field.shoot(eye())).toBe(near);
    expect(near.dead).toBe(true);
    expect(near.deadTimer).toBe(C.DEAD_TIME);
    expect(far.dead).toBe(false);
    const laser = field.effects.find((e) => e.kind === "laser")!;
    expect(laser.kind === "laser" && laser.hit && dist(laser.to, near.pos)).toBe(0);
    expect(field.effects.some((e) => e.kind === "spark")).toBe(true);
  });
  it("misses rocks behind you, beside the line, already broken, or past the edge of sight", () => {
    const { field } = emptyField();
    place(field, "asteroid", v3(0, 0, 3000), { scale: 100 });
    place(field, "asteroid", v3(800, 0, -3000), { scale: 100 });
    place(field, "asteroid", v3(0, 0, -2000), { scale: 100, dead: true, deadTimer: 1 });
    place(field, "asteroid", v3(0, 0, -C.LASER_RANGE - 500), { scale: 100 });
    expect(field.shoot(eye())).toBeNull();
    const laser = field.effects[0];
    expect(laser.kind).toBe("laser");
    if (laser.kind === "laser") {
      expect(laser.hit).toBe(false);
      expect(dist(laser.to, v3())).toBeCloseTo(C.MISS_LENGTH, 6);
    }
    expect(field.effects.some((e) => e.kind === "spark")).toBe(false);
  });
  it("starts at the gun, ahead of and below the camera", () => {
    const g = Field.gun(eye(v3(10, 20, 30)));
    expect(g).toEqual(v3(10, 20 - C.GUN_BELOW, 30 - C.GUN_AHEAD));
  });
  it("the hit test follows the rock's real shape: long rocks are hit at their tips", () => {
    const { field } = emptyField();
    // find the longest shape and lay it across the line of sight
    const eggs = field.eggs;
    const s = eggs.findIndex((e) => e[0] === Math.max(...eggs.map((g) => g[0])));
    const e = place(field, "asteroid", v3(0, 0, -4000), { scale: 100, shape: s });
    const tip = eggs[s][0] * 100;
    const o = v3(tip * 0.97, 0, 0);
    expect(field.rayHit(e, o, v3(0, 0, -1))).toBeLessThan(Infinity);
    expect(field.rayHit(e, v3(tip * 1.03, 0, 0), v3(0, 0, -1))).toBe(Infinity);
  });
  it("whenever a ray touches the real rock surface, the hit test says hit", () => {
    const { field } = emptyField();
    const rng = new Rng(11);
    const params = shapeParams();
    for (let trial = 0; trial < 60; trial++) {
      const shape = trial % C.SHAPE_COUNT;
      const e = place(field, "asteroid", v3(rng.uniform(-50, 50), rng.uniform(-50, 50), -3000), {
        scale: rng.uniform(50, 200),
        shape,
        axis: normalize(v3(rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))),
        angle: rng.uniform(0, 6),
      });
      // aim at a random vertex of the real mesh
      const m = rockMesh(params[shape], 2).positions;
      const k = rng.randrange(m.length / 3) * 3;
      const local = v3(m[k] * e.scale, m[k + 1] * e.scale, m[k + 2] * e.scale);
      const world = add(rotate(local, e.axis, e.angle), e.pos);
      const o = v3(0, 0, 0);
      const d = normalize(sub(world, o));
      const t = field.rayHit(e, o, d);
      expect(t).toBeLessThanOrEqual(dist(world, o) + 1e-6);
      e.dead = true;
      e.deadTimer = 1e9;
    }
  });
  it("a broken rock comes back after 2 seconds at the far left or right edge, out of sight", () => {
    const { field } = emptyField();
    const e = place(field, "asteroid", v3(0, 0, -3000), { scale: 100 });
    field.shoot(eye());
    const cam = v3(500, 600, 700);
    for (let t = 0; t < C.DEAD_TIME - 0.05; t += DT) field.update(DT, eye(cam));
    expect(e.dead).toBe(true);
    for (let i = 0; i < 6; i++) field.update(DT, eye(cam));
    expect(e.dead).toBe(false);
    expect(Math.abs(e.pos.x - cam.x)).toBeCloseTo(C.HALF_FIELD, 0);
    expect(dist(e.pos, cam)).toBeGreaterThan(C.CAMERA_FAR);
  });
  it("laser and sparks fade after 0.15 s and 0.2 s", () => {
    const { field } = emptyField();
    place(field, "asteroid", v3(0, 0, -3000), { scale: 100 });
    field.shoot(eye());
    for (let i = 0; i < 10; i++) field.update(DT, eye());
    expect(field.effects.map((e) => e.kind)).toEqual(["spark"]);
    for (let i = 0; i < 3; i++) field.update(DT, eye());
    expect(field.effects).toHaveLength(0);
  });
});

describe("flying saucers", () => {
  const setup = () => {
    const { field } = emptyField();
    const s = place(field, "saucer", v3(0, 0, 0), { vel: v3(2000, 0, 0), scale: 2 });
    return { field, s };
  };
  it("zap a rock ahead of them, within 4 seconds of flight", () => {
    const { field, s } = setup();
    const a = place(field, "asteroid", v3(7000, 500, 0), { scale: 100 });
    field.update(DT, eye(v3(0, 0, 15000)));
    expect(a.dead).toBe(true);
    expect(s.zapCooldown).toBe(C.SAUCER_ZAP_COOLDOWN);
    expect(field.events.some((e) => e.type === "saucerZap")).toBe(true);
    expect(field.events.some((e) => e.type === "hit" && e.by === "saucer")).toBe(true);
  });
  it("leave rocks alone that are too far, outside the 30 degree cone, or behind", () => {
    const { field } = setup();
    const rocks = [v3(9000, 0, 0), v3(3000, 3000, 0), v3(-3000, 0, 0)].map((p) => place(field, "asteroid", p, { scale: 100 }));
    for (let i = 0; i < 5; i++) field.update(DT, eye(v3(0, 0, 15000)));
    for (const r of rocks) expect(r.dead).toBe(false);
  });
  it("wait a second between zaps", () => {
    const { field } = setup();
    const a = place(field, "asteroid", v3(3000, 0, 0), { scale: 100 });
    const b = place(field, "asteroid", v3(4000, 0, 0), { scale: 100 });
    field.update(DT, eye(v3(0, 0, 15000)));
    expect([a.dead, b.dead]).toEqual([true, false]);
    for (let t = 0; t < 0.9; t += DT) field.update(DT, eye(v3(0, 0, 15000)));
    expect(b.dead).toBe(false);
    for (let t = 0; t < 0.3; t += DT) field.update(DT, eye(v3(0, 0, 15000)));
    expect(b.dead).toBe(true);
  });
  it("make a fly-by sound once when they come close", () => {
    const { field } = setup();
    const cam = v3(SAUCER_PASS_RANGE + 1000, 0, 0);
    let passes = 0;
    for (let i = 0; i < 300; i++) {
      field.update(DT, eye(cam));
      passes += field.events.filter((e) => e.type === "saucerPass").length;
      field.events.length = 0;
    }
    expect(passes).toBe(1);
  });
});

describe("bumping (new: the original let you fly through rocks)", () => {
  it("the camera is pushed out of a rock, to just outside its egg", () => {
    const { field } = emptyField();
    const e = place(field, "asteroid", v3(0, 0, -1000), { scale: 120, axis: normalize(v3(1, 2, 3)), angle: 1.2 });
    const p = v3(10, 20, -1000);
    expect(field.pushOut(p)).toBe(e);
    const l = field.toLocal(e, p);
    const [ax, ay, az] = field.egg(e);
    const k = Math.hypot(l.x / (ax + C.BUMP_MARGIN), l.y / (ay + C.BUMP_MARGIN), l.z / (az + C.BUMP_MARGIN));
    expect(k).toBeGreaterThanOrEqual(1);
    expect(k).toBeLessThan(1.01);
    expect(field.pushOut(p)).toBeNull();
  });
  it("and out of a station's box", () => {
    const { field } = emptyField();
    const st = place(field, "station", v3(0, 0, 0), { scale: 4 });
    const p = v3(1, 1, 5);
    expect(field.pushOut(p)).toBe(st);
    const l = field.toLocal(st, p);
    const out =
      Math.abs(l.x) >= STATION_BOX[0] * 4 + C.BUMP_MARGIN ||
      Math.abs(l.y) >= STATION_BOX[1] * 4 + C.BUMP_MARGIN ||
      Math.abs(l.z) >= STATION_BOX[2] * 4 + C.BUMP_MARGIN;
    expect(out).toBe(true);
  });
  it("broken rocks and saucers don't block", () => {
    const { field } = emptyField();
    place(field, "asteroid", v3(0, 0, 0), { scale: 120, dead: true, deadTimer: 1 });
    place(field, "saucer", v3(0, 0, 0), { scale: 2 });
    expect(field.pushOut(v3())).toBeNull();
  });
  it("flying straight at a rock slides you around it instead of through it", () => {
    const { field } = emptyField();
    const e = place(field, "asteroid", v3(3, -2, -3000), { scale: 150 });
    const p = v3();
    const fwd = v3(0, 0, -1);
    let minK = Infinity;
    for (let i = 0; i < 300; i++) {
      p.z += fwd.z * 1500 * DT;
      field.pushOut(p);
      const l = field.toLocal(e, p);
      const [ax, ay, az] = field.egg(e);
      minK = Math.min(minK, Math.hypot(l.x / ax, l.y / ay, l.z / az));
    }
    expect(minK).toBeGreaterThan(1);
    expect(p.z).toBeLessThan(-3000); // got past it
    expect(dot(scale(p, 1), fwd)).toBeGreaterThan(3000);
  });
});
