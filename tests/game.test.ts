/** The game: screens, keys, score, best score. */
import { describe, expect, it } from "vitest";
import * as C from "../src/core/config";
import { Game, memoryStorage } from "../src/core/game";
import { dist, v3 } from "../src/core/vec";
import { DT, emptyField, place } from "./helpers";

const frames = (g: Game, n: number, held: string[] = []) => {
  for (let i = 0; i < n; i++) g.update(DT, new Set(held));
};

/** A game in play with one rock straight ahead. */
function aimed(distance = 3000) {
  const { game, field } = emptyField();
  game.start();
  game.sounds.length = 0;
  const c = game.camera.position;
  const rock = place(field, "asteroid", v3(c.x, c.y, c.z - distance), { scale: 120 });
  return { game, field, rock };
}

describe("screens", () => {
  it("starts on the title screen with the demo pilot flying", () => {
    const g = new Game(1);
    expect(g.state).toBe("title");
    const p0 = { ...g.camera.position };
    frames(g, 60);
    expect(dist(p0, g.camera.position)).toBeGreaterThan(500);
  });
  it("Enter or Space starts; Space on the title screen doesn't shoot", () => {
    for (const key of ["Enter", "Space", "NumpadEnter"]) {
      const g = new Game(1);
      g.handleKey(key);
      expect(g.state).toBe("play");
      frames(g, 1);
      expect(g.shots).toBe(0);
    }
  });
  it("P or Escape pauses and freezes everything; P, Escape or Enter goes on", () => {
    for (const resume of ["KeyP", "Escape", "Enter", "Space"]) {
      const g = new Game(1);
      g.start();
      g.handleKey("KeyP");
      expect(g.state).toBe("paused");
      const cam = { ...g.camera.position };
      const rocks = g.field.entities.map((e) => ({ ...e.pos }));
      frames(g, 60, ["KeyW", "ArrowLeft"]);
      expect(g.camera.position).toEqual(cam);
      expect(g.field.entities.map((e) => e.pos)).toEqual(rocks);
      g.handleKey(resume);
      expect(g.state).toBe("play");
    }
    const g = new Game(1);
    g.start();
    g.handleKey("Escape");
    expect(g.state).toBe("paused");
  });
  it("F2 shows the wire frame (the original's flag did nothing)", () => {
    const g = new Game(1);
    g.handleKey("F2");
    expect(g.wireframe).toBe(true);
    g.handleKey("F2");
    expect(g.wireframe).toBe(false);
  });
  it("a long stall counts as 0.1 s at most, like the original", () => {
    const g = new Game(1);
    g.start();
    const z = g.camera.position.z;
    g.update(5, new Set());
    expect(z - g.camera.position.z).toBeCloseTo(C.CAMERA_BASE_SPEED * 0.1, 0);
  });
});

describe("keys fly the camera", () => {
  it("WASD and the arrows", () => {
    const g = new Game(1);
    g.start();
    expect(g.controlsFrom(new Set(["KeyW", "KeyA", "ArrowUp", "ArrowRight"]))).toEqual({
      faster: true,
      slower: false,
      left: true,
      right: false,
      turnUp: true,
      turnDown: false,
      turnLeft: false,
      turnRight: true,
    });
    const { game } = emptyField();
    game.start();
    const z = game.camera.position.z;
    frames(game, 60, ["KeyW"]);
    expect(z - game.camera.position.z).toBeCloseTo(2 * C.CAMERA_BASE_SPEED, -1);
    frames(game, 60, ["ArrowRight"]);
    expect(game.camera.yaw).toBeCloseTo(-90 + C.CAMERA_TURN_SPEED, 0);
  });
});

describe("shooting and score", () => {
  it("Space shoots; a hit scores a rock", () => {
    const { game, rock } = aimed();
    game.handleKey("Space");
    frames(game, 1);
    expect(rock.dead).toBe(true);
    expect(game.score).toBe(1);
    expect(game.shots).toBe(1);
    expect(game.hits).toBe(1);
    expect(game.accuracy).toBe(1);
    expect(game.sinceHit).toBeLessThan(0.1);
  });
  it("a miss counts as a shot, not a score", () => {
    const { game } = emptyField();
    game.start();
    game.handleKey("Space");
    frames(game, 1);
    expect(game.shots).toBe(1);
    expect(game.score).toBe(0);
    expect(game.accuracy).toBe(0);
  });
  it("a held-down key can't fire a stream: shots are at least 0.12 s apart", () => {
    const { game } = emptyField();
    game.start();
    for (let i = 0; i < 60; i++) {
      game.handleKey("Space");
      frames(game, 1);
    }
    expect(game.shots).toBeLessThanOrEqual(Math.ceil(1 / C.FIRE_COOLDOWN) + 1);
    expect(game.shots).toBeGreaterThanOrEqual(7);
  });
  it("rocks the saucers break don't count for you", () => {
    const { game, field } = emptyField();
    game.start();
    const c = game.camera.position;
    place(field, "saucer", v3(c.x - 2000, c.y, c.z - 3000), { vel: v3(2000, 0, 0), scale: 2 });
    const rock = place(field, "asteroid", v3(c.x + 2000, c.y, c.z - 3000), { scale: 100 });
    frames(game, 2);
    expect(rock.dead).toBe(true);
    expect(game.score).toBe(0);
  });
  it("the title demo shoots rocks, but nothing is scored", () => {
    const g = new Game(4);
    frames(g, 60 * 30);
    expect(g.field.entities.some((e) => e.dead)).toBe(true);
    expect(g.score).toBe(0);
    expect(g.shots).toBe(0);
  });
  it("the best score is kept, and starting again resets the score but not the best", () => {
    const store = memoryStorage();
    const { game, field } = aimed();
    (game as unknown as { storage: typeof store }).storage = store;
    game.handleKey("Space");
    frames(game, 1);
    expect(game.best).toBe(1);
    expect(store.loadBest()).toBe(1);
    const c = game.camera.position;
    place(field, "asteroid", v3(c.x, c.y, c.z - 4000), { scale: 120 });
    frames(game, 10);
    game.handleKey("Space");
    frames(game, 1);
    expect(game.best).toBe(2);
    game.start();
    expect(game.score).toBe(0);
    expect(game.best).toBe(2);
    expect(new Game(1, store).best).toBe(2);
  });
});
