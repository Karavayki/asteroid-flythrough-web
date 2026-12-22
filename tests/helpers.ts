import { Game } from "../src/core/game";
import type { Entity, Field } from "../src/core/field";
import { add, normalize, scale, sub, v3, type V3 } from "../src/core/vec";

export const DT = 1 / 60;

/** A field with nothing in it but the entities a test puts there. */
export function emptyField(game = new Game(1)): { game: Game; field: Field } {
  const field = game.field;
  for (const e of field.entities) {
    // park everything far away and asleep
    e.dead = true;
    e.deadTimer = 1e9;
  }
  return { game, field };
}

/** Wake one entity of a kind, place it, stop its drift. */
export function place(field: Field, kind: Entity["kind"], pos: V3, opts: Partial<Entity> = {}): Entity {
  const e = field.entities.find((x) => x.kind === kind && x.dead && x.deadTimer > 1e8)!;
  Object.assign(e, { dead: false, deadTimer: 0, pos, vel: v3(), spin: 0, angle: 0, axis: v3(0, 1, 0), zapCooldown: 0 }, opts);
  return e;
}

/** A point `d` units in front of the eye. */
export const ahead = (from: V3, dir: V3, d: number): V3 => add(from, scale(normalize(dir), d));
export const dirTo = (a: V3, b: V3): V3 => normalize(sub(b, a));
