/**
 * Soak / invariant test: plays the real game loop headless on many seeds, with the test pilot
 * and with a "button masher" that holds random keys, and checks after every frame that:
 * every number is a real number, everything stays inside the cube around the camera, the
 * camera is never inside a rock, effects don't pile up, the count of things never changes,
 * and the score only counts your own hits. Drawing is checked in the browser by e2e/.
 *
 *   npm test                     4 seeds x 2 pilots x 90 s
 *   SOAK=long npm run test:soak  10 seeds x 2 pilots x 600 s
 */
import { describe, expect, it } from "vitest";
import * as C from "../src/core/config";
import { Game } from "../src/core/game";
import { Rng } from "../src/core/rng";
import { finite } from "../src/core/vec";
import { DT } from "./helpers";

const LONG = process.env.SOAK === "long";
const SEEDS = LONG ? 10 : 4;
const SECONDS = LONG ? 600 : 90;

const KEYS = ["KeyW", "KeyS", "KeyA", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

function check(g: Game, where: string, fails: string[]) {
  const f = g.field;
  const cam = g.camera.position;
  if (!f.healthy()) fails.push(`${where}: a number went bad`);
  if (!finite(cam) || !finite(g.camera.front)) fails.push(`${where}: camera went bad`);
  if (Math.abs(g.camera.pitch) > C.PITCH_LIMIT || Math.abs(g.camera.yaw) > 180) fails.push(`${where}: camera angle out of range`);
  let alive = 0;
  for (const e of f.entities) {
    if (e.dead) continue;
    alive++;
    for (const k of ["x", "y", "z"] as const)
      if (Math.abs(e.pos[k] - cam[k]) > C.HALF_FIELD + 1e-6) fails.push(`${where}: ${e.kind} ${e.id} outside the field`);
    if (e.kind === "asteroid") {
      const l = f.toLocal(e, cam);
      const [ax, ay, az] = f.egg(e);
      if (Math.hypot(l.x / ax, l.y / ay, l.z / az) < 1) fails.push(`${where}: camera inside rock ${e.id}`);
    }
  }
  if (alive < C.ASTEROID_COUNT * 0.5) fails.push(`${where}: too many rocks broken at once (${alive} alive)`);
  if (f.entities.length !== C.ASTEROID_COUNT + C.SPACE_STATION_COUNT + C.FLYING_SAUCER_COUNT) fails.push(`${where}: entity count changed`);
  if (f.effects.length > 120) fails.push(`${where}: effects piling up (${f.effects.length})`);
  if (f.events.length) fails.push(`${where}: events not handled`);
  if (g.score !== g.hits || g.hits > g.shots || g.score > g.best) fails.push(`${where}: score ${g.score} hits ${g.hits} shots ${g.shots} best ${g.best}`);
}

function soak(seed: number, pilot: "auto" | "masher") {
  const fails: string[] = [];
  const g = new Game(seed);
  const rng = new Rng(seed * 31 + 1);
  // a little of the title demo first
  for (let i = 0; i < 300; i++) g.update(DT);
  check(g, `seed ${seed} title`, fails);
  g.handleKey("Enter");
  g.autoplay = pilot === "auto";
  const held = new Set<string>();
  let lastScore = 0;
  let distance = 0;
  let totalHits = 0;
  for (let i = 0; i < SECONDS * 60 && fails.length < 10; i++) {
    if (pilot === "masher" && i % 30 === 0) {
      held.clear();
      for (const k of KEYS) if (rng.random() < 0.3) held.add(k);
      if (rng.random() < 0.6) g.handleKey("Space");
    }
    // now and then a pause, a rest, and a fresh start
    if (i % 1800 === 900) {
      g.handleKey("KeyP");
      for (let k = 0; k < 30; k++) g.update(DT, held);
      g.handleKey("KeyP");
    }
    if (i % 7200 === 7000) {
      totalHits += g.hits;
      g.start();
      lastScore = 0;
    }
    // uneven frame times, like a real browser
    const dt = i % 97 === 0 ? 0.09 : DT * (0.8 + 0.4 * rng.random());
    const before = { ...g.camera.position };
    g.update(dt, held);
    distance += Math.hypot(g.camera.position.x - before.x, g.camera.position.y - before.y, g.camera.position.z - before.z);
    g.sounds.length = 0;
    if (g.score < lastScore) fails.push(`seed ${seed} frame ${i}: score went down`);
    lastScore = g.score;
    check(g, `seed ${seed} ${pilot} frame ${i}`, fails);
  }
  totalHits += g.hits;
  return { fails, g, distance, totalHits };
}

describe("soak", () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    it(`seed ${seed}, test pilot, ${SECONDS} s`, () => {
      const { fails, distance, totalHits } = soak(seed, "auto");
      expect(fails).toEqual([]);
      expect(totalHits).toBeGreaterThan(SECONDS / 20); // the pilot really breaks rocks (the score restarts every 2 minutes)
      expect(distance).toBeGreaterThan(SECONDS * 1000);
    });
    it(`seed ${seed}, button masher, ${SECONDS} s`, () => {
      const { fails, g } = soak(seed, "masher");
      expect(fails).toEqual([]);
      expect(g.shots).toBeGreaterThan(0);
    });
  }
});
