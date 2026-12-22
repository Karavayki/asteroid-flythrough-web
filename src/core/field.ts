/**
 * The asteroid field (src/asteroid_field.py): rocks, space stations and flying saucers in a cube
 * that wraps around the camera, the player's laser, the saucers' lasers and the effects they leave.
 * Plain TypeScript: no drawing here.
 */
import * as C from "./config";
import { Rng } from "./rng";
import { hitShapes } from "./shapes";
import { add, addScaled, addScaledTo, copy, dot, finite, length, normalize, rotate, scale, sub, v3, type V3 } from "./vec";

export type Kind = "asteroid" | "station" | "saucer";

export interface Entity {
  id: number;
  kind: Kind;
  /** which of the five rock shapes (rocks only) */
  shape: number;
  pos: V3;
  scale: number;
  /** unit spin axis */
  axis: V3;
  angle: number;
  spin: number;
  vel: V3;
  dead: boolean;
  deadTimer: number;
  zapCooldown: number;
  /** saucers: was it close to the camera last frame (for the fly-by sound) */
  near: boolean;
}

export interface Laser {
  kind: "laser";
  by: "player" | "saucer";
  /** world start point (saucer lasers) */
  from: V3;
  to: V3;
  timer: number;
  max: number;
  /** player lasers start at the gun, which moves with the camera */
  fromGun: boolean;
  hit: boolean;
}

export interface Spark {
  kind: "spark";
  pos: V3;
  timer: number;
  max: number;
  /** each burst scatters its own way */
  seed: number;
  /** size of the rock that burst, for the flash */
  size: number;
}

export type Effect = Laser | Spark;

export type FieldEvent =
  | { type: "fire"; hit: boolean }
  | { type: "hit"; pos: V3; size: number; by: "player" | "saucer" }
  | { type: "saucerZap"; pos: V3 }
  | { type: "saucerPass"; pos: V3 }
  | { type: "bump"; pos: V3; what: Kind };

/** A view of the camera: where it is and which way it points. */
export interface Eye {
  position: V3;
  front: V3;
  up: V3;
}

/** Half-sizes of a station's box (in model units, see src/render/models.ts). */
export const STATION_BOX: readonly [number, number, number] = [14.1, 4.6, 28.1];
/** Saucers come this close before you hear them go by. */
export const SAUCER_PASS_RANGE = 3500;

export class Field {
  entities: Entity[] = [];
  effects: Effect[] = [];
  events: FieldEvent[] = [];
  readonly rng: Rng;
  /** rock half-sizes per shape, in rock units */
  readonly eggs: [number, number, number][];
  private nextSparkSeed = 1;

  constructor(seed?: number, center: V3 = v3()) {
    this.rng = new Rng(seed);
    this.eggs = hitShapes();
    let id = 0;
    const counts: [Kind, number][] = [
      ["asteroid", C.ASTEROID_COUNT],
      ["station", C.SPACE_STATION_COUNT],
      ["saucer", C.FLYING_SAUCER_COUNT],
    ];
    for (const [kind, n] of counts)
      for (let i = 0; i < n; i++) {
        const e: Entity = {
          id: id++,
          kind,
          shape: 0,
          pos: v3(),
          scale: 1,
          axis: v3(0, 1, 0),
          angle: 0,
          spin: 0,
          vel: v3(),
          dead: false,
          deadTimer: 0,
          zapCooldown: 0,
          near: false,
        };
        e.pos = v3(
          this.rng.uniform(-C.HALF_FIELD, C.HALF_FIELD) + center.x,
          this.rng.uniform(-C.HALF_FIELD, C.HALF_FIELD) + center.y,
          this.rng.uniform(-C.HALF_FIELD, C.HALF_FIELD) + center.z,
        );
        this.randomize(e);
        this.entities.push(e);
      }
  }

  private randomAxis(): V3 {
    const a = v3(this.rng.uniform(-1, 1), this.rng.uniform(-1, 1), this.rng.uniform(-1, 1));
    return length(a) > 1e-6 ? normalize(a) : v3(1, 0, 0);
  }

  /** New size, spin and drift (src/asteroid_field.py _randomize_properties). */
  randomize(e: Entity): void {
    const r = this.rng;
    if (e.kind === "asteroid") {
      e.scale = r.uniform(C.ASTEROID_SCALE_MIN, C.ASTEROID_SCALE_MAX);
      e.axis = this.randomAxis();
      e.angle = r.uniform(0, Math.PI * 2);
      e.spin = r.uniform(C.ASTEROID_ROT_SPEED_MIN, C.ASTEROID_ROT_SPEED_MAX);
      e.vel = v3(r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-1, 1));
      e.shape = r.randrange(C.SHAPE_COUNT);
    } else if (e.kind === "station") {
      e.scale = r.uniform(C.STATION_SCALE_MIN, C.STATION_SCALE_MAX);
      e.axis = this.randomAxis();
      e.angle = r.uniform(0, Math.PI * 2);
      e.spin = r.uniform(C.ASTEROID_ROT_SPEED_MIN, C.ASTEROID_ROT_SPEED_MAX) / 10;
      e.vel = v3();
    } else {
      e.scale = r.uniform(C.SAUCER_SCALE_MIN, C.SAUCER_SCALE_MAX);
      e.axis = v3(0, 1, 0);
      e.angle = r.uniform(0, Math.PI * 2);
      e.spin = r.uniform(C.ASTEROID_ROT_SPEED_MIN, C.ASTEROID_ROT_SPEED_MAX) * 2;
      e.vel = v3(
        r.uniform(-C.SAUCER_SPEED_XZ, C.SAUCER_SPEED_XZ),
        r.uniform(-C.SAUCER_SPEED_Y, C.SAUCER_SPEED_Y),
        r.uniform(-C.SAUCER_SPEED_XZ, C.SAUCER_SPEED_XZ),
      );
    }
  }

  /** Half-sizes of the egg that holds this rock, in world units. */
  egg(e: Entity): [number, number, number] {
    const g = this.eggs[e.shape];
    return [g[0] * e.scale, g[1] * e.scale, g[2] * e.scale];
  }

  /** A point in the entity's own frame (unrotated, unscaled by `scale`), from a world point. */
  toLocal(e: Entity, p: V3): V3 {
    return rotate(sub(p, e.pos), e.axis, -e.angle);
  }

  fromLocal(e: Entity, p: V3): V3 {
    return add(rotate(p, e.axis, e.angle), e.pos);
  }

  /**
   * Distance along the ray (origin o, unit direction d) to where it enters the rock's egg, or
   * Infinity. The original used a sphere of 1.5 x scale, which missed long rocks and hit air
   * around round ones.
   */
  rayHit(e: Entity, o: V3, d: V3): number {
    const [ax, ay, az] = this.egg(e);
    const lo = this.toLocal(e, o);
    const ld = rotate(d, e.axis, -e.angle);
    const ox = lo.x / ax, oy = lo.y / ay, oz = lo.z / az;
    const dx = ld.x / ax, dy = ld.y / ay, dz = ld.z / az;
    const A = dx * dx + dy * dy + dz * dz;
    const B = 2 * (ox * dx + oy * dy + oz * dz);
    const Cc = ox * ox + oy * oy + oz * oz - 1;
    const disc = B * B - 4 * A * Cc;
    if (disc < 0) return Infinity;
    const s = Math.sqrt(disc);
    const t0 = (-B - s) / (2 * A);
    const t1 = (-B + s) / (2 * A);
    if (t0 >= 0) return t0;
    if (t1 >= 0) return 0; // starts inside
    return Infinity;
  }

  /** Where the gun is: a little ahead of and below the camera (src/asteroid_field.py). */
  static gun(eye: Eye): V3 {
    const d = normalize(eye.front);
    return addScaled(addScaled(eye.position, d, C.GUN_AHEAD), normalize(eye.up), -C.GUN_BELOW);
  }

  /** The player's shot: the nearest live rock on the line of sight, within sight, breaks. */
  shoot(eye: Eye): Entity | null {
    const o = eye.position;
    const d = normalize(eye.front);
    let best: Entity | null = null;
    let bestT = C.LASER_RANGE;
    for (const e of this.entities) {
      if (e.kind !== "asteroid" || e.dead) continue;
      // quick reject: the egg is inside a ball of its longest half-size
      const g = this.eggs[e.shape];
      const r = Math.max(g[0], g[1], g[2]) * e.scale;
      const L = sub(e.pos, o);
      const tca = dot(L, d);
      if (tca < -r) continue;
      if (dot(L, L) - tca * tca > r * r) continue;
      const t = this.rayHit(e, o, d);
      if (t < bestT) {
        bestT = t;
        best = e;
      }
    }
    const to = best ? copy(best.pos) : addScaled(o, d, C.MISS_LENGTH);
    this.effects.push({ kind: "laser", by: "player", from: Field.gun(eye), to, timer: C.LASER_TIME, max: C.LASER_TIME, fromGun: true, hit: !!best });
    this.events.push({ type: "fire", hit: !!best });
    if (best) this.breakRock(best, "player");
    return best;
  }

  private breakRock(e: Entity, by: "player" | "saucer"): void {
    e.dead = true;
    e.deadTimer = C.DEAD_TIME;
    this.effects.push({ kind: "spark", pos: copy(e.pos), timer: C.SPARK_TIME, max: C.SPARK_TIME, seed: this.nextSparkSeed++, size: e.scale });
    this.events.push({ type: "hit", pos: copy(e.pos), size: e.scale, by });
  }

  update(dt: number, eye: Eye): void {
    const cam = eye.position;
    // effects fade
    this.effects = this.effects.filter((f) => (f.timer -= dt) > 0);

    // saucers zap rocks ahead of them
    for (const s of this.entities) {
      if (s.kind !== "saucer") continue;
      if (s.zapCooldown > 0) {
        s.zapCooldown -= dt;
        continue;
      }
      const speed = length(s.vel);
      if (speed < 0.1) continue;
      const fwd = scale(s.vel, 1 / speed);
      const reach = speed * C.SAUCER_ZAP_LOOKAHEAD;
      for (const a of this.entities) {
        if (a.kind !== "asteroid" || a.dead) continue;
        const v = sub(a.pos, s.pos);
        const d = length(v);
        if (d < 1 || d >= reach) continue;
        if (dot(v, fwd) / d > C.SAUCER_ZAP_COS) {
          this.effects.push({ kind: "laser", by: "saucer", from: copy(s.pos), to: copy(a.pos), timer: C.LASER_TIME, max: C.LASER_TIME, fromGun: false, hit: true });
          this.events.push({ type: "saucerZap", pos: copy(s.pos) });
          this.breakRock(a, "saucer");
          s.zapCooldown = C.SAUCER_ZAP_COOLDOWN;
          break;
        }
      }
    }

    // move, spin, wrap and bring back broken rocks
    for (const e of this.entities) {
      if (e.dead) {
        e.deadTimer -= dt;
        if (e.deadTimer <= 0) {
          e.dead = false;
          this.randomize(e);
          // back at the far left or right edge of the field, out of sight
          e.pos = v3(
            cam.x + (this.rng.random() < 0.5 ? -1 : 1) * C.HALF_FIELD,
            cam.y + this.rng.uniform(-C.HALF_FIELD, C.HALF_FIELD),
            cam.z + this.rng.uniform(-C.HALF_FIELD, C.HALF_FIELD),
          );
        }
        continue;
      }
      e.angle += e.spin * dt;
      if (e.angle > Math.PI * 2) e.angle -= Math.PI * 2;
      addScaledTo(e.pos, e.vel, dt);
      if (this.wrap(e, cam)) this.randomize(e);
      if (e.kind === "saucer") {
        const near = length(sub(e.pos, cam)) < SAUCER_PASS_RANGE;
        if (near && !e.near) this.events.push({ type: "saucerPass", pos: copy(e.pos) });
        e.near = near;
      }
    }
  }

  /** Keep the entity inside the cube around the camera; true when it jumped to the other side. */
  wrap(e: Entity, cam: V3): boolean {
    let wrapped = false;
    for (const k of ["x", "y", "z"] as const) {
      const rel = e.pos[k] - cam[k];
      if (rel > C.HALF_FIELD) {
        // a fast camera can outrun one field width in a long frame: wrap as often as needed
        e.pos[k] -= C.FIELD_SIZE * Math.ceil((rel - C.HALF_FIELD) / C.FIELD_SIZE);
        wrapped = true;
      } else if (rel < -C.HALF_FIELD) {
        e.pos[k] += C.FIELD_SIZE * Math.ceil((-C.HALF_FIELD - rel) / C.FIELD_SIZE);
        wrapped = true;
      }
    }
    return wrapped;
  }

  /**
   * Keep the camera out of rocks and stations (new: the original let it fly through them, so
   * the screen filled with the inside of a rock). Moves `pos` to just outside, and returns what
   * it bumped into.
   */
  pushOut(pos: V3): Entity | null {
    let bumped: Entity | null = null;
    for (const e of this.entities) {
      if (e.dead || e.kind === "saucer") continue;
      if (e.kind === "asteroid") {
        const [ax, ay, az] = this.egg(e);
        const r = Math.max(ax, ay, az) + C.BUMP_MARGIN;
        const dx = pos.x - e.pos.x, dy = pos.y - e.pos.y, dz = pos.z - e.pos.z;
        if (dx * dx + dy * dy + dz * dz > r * r) continue;
        const l = this.toLocal(e, pos);
        const ex = ax + C.BUMP_MARGIN, ey = ay + C.BUMP_MARGIN, ez = az + C.BUMP_MARGIN;
        const k = Math.hypot(l.x / ex, l.y / ey, l.z / ez);
        if (k >= 1) continue;
        // out along the line from the centre, to just past the surface
        const safe = k > 1e-6 ? scale(l, 1.0005 / k) : v3(0, ey * 1.0005, 0);
        const w = this.fromLocal(e, safe);
        pos.x = w.x;
        pos.y = w.y;
        pos.z = w.z;
        bumped = e;
      } else {
        const hx = STATION_BOX[0] * e.scale + C.BUMP_MARGIN;
        const hy = STATION_BOX[1] * e.scale + C.BUMP_MARGIN;
        const hz = STATION_BOX[2] * e.scale + C.BUMP_MARGIN;
        const r = Math.hypot(hx, hy, hz);
        const dx = pos.x - e.pos.x, dy = pos.y - e.pos.y, dz = pos.z - e.pos.z;
        if (dx * dx + dy * dy + dz * dz > r * r) continue;
        const l = this.toLocal(e, pos);
        const px = hx - Math.abs(l.x), py = hy - Math.abs(l.y), pz = hz - Math.abs(l.z);
        if (px <= 0 || py <= 0 || pz <= 0) continue;
        // out through the nearest face of the box
        if (px <= py && px <= pz) l.x = Math.sign(l.x || 1) * hx * 1.0005;
        else if (py <= pz) l.y = Math.sign(l.y || 1) * hy * 1.0005;
        else l.z = Math.sign(l.z || 1) * hz * 1.0005;
        const w = this.fromLocal(e, l);
        pos.x = w.x;
        pos.y = w.y;
        pos.z = w.z;
        bumped = e;
      }
    }
    return bumped;
  }

  /** For tests and the drawing audit: every number in the field is a real number. */
  healthy(): boolean {
    return this.entities.every((e) => finite(e.pos) && finite(e.vel) && finite(e.axis) && Number.isFinite(e.angle) && Number.isFinite(e.scale));
  }
}
