/**
 * A simple pilot that flies the camera on the title screen and in the long tests: it picks a
 * rock ahead, turns towards it with the same controls a player has, and shoots it.
 */
import type { Controls, FlyCamera } from "./camera";
import { NO_CONTROLS } from "./camera";
import type { Entity, Field } from "./field";
import { Rng } from "./rng";
import { DEG, dot, length, normalize, sub } from "./vec";

export class Autopilot {
  target: Entity | null = null;
  private rethink = 0;
  private boostFor = 0;
  private rng: Rng;
  /** seconds between shots (the title demo shoots less eagerly than the test pilot) */
  shotGap: number;
  private sinceShot = 0;

  constructor(seed = 1, shotGap = 0.8) {
    this.rng = new Rng(seed);
    this.shotGap = shotGap;
  }

  /** Controls for this frame, and whether to fire. */
  fly(dt: number, cam: FlyCamera, field: Field): { controls: Controls; fire: boolean } {
    const c: Controls = { ...NO_CONTROLS };
    this.rethink -= dt;
    this.sinceShot += dt;
    if (this.target && (this.target.dead || this.rethink <= 0)) this.target = null;
    if (!this.target) {
      this.rethink = 1.5;
      let best = 0.75; // within about 40 degrees
      for (const e of field.entities) {
        if (e.kind !== "asteroid" || e.dead) continue;
        const v = sub(e.pos, cam.position);
        const d = length(v);
        if (d < 1500 || d > 9000) continue;
        const cos = dot(v, cam.front) / d;
        if (cos > best) {
          best = cos;
          this.target = e;
        }
      }
    }
    let fire = false;
    if (this.target) {
      const want = normalize(sub(this.target.pos, cam.position));
      const wantPitch = Math.asin(Math.max(-1, Math.min(1, want.y))) / DEG;
      const wantYaw = Math.atan2(want.z, want.x) / DEG;
      let dy = wantYaw - cam.yaw;
      dy = ((((dy + 180) % 360) + 360) % 360) - 180;
      const dp = wantPitch - cam.pitch;
      const dead = 0.6;
      c.turnLeft = dy < -dead;
      c.turnRight = dy > dead;
      c.turnUp = dp > dead;
      c.turnDown = dp < -dead;
      const d = length(sub(this.target.pos, cam.position));
      const g = field.egg(this.target);
      const aim = Math.atan(Math.min(g[0], g[1], g[2]) / d) / DEG;
      if (Math.abs(dy) < aim && Math.abs(dp) < aim && this.sinceShot >= this.shotGap) {
        fire = true;
        this.sinceShot = 0;
      }
    } else {
      // nothing ahead: drift back towards level flight and look around
      c.turnDown = cam.pitch > 20;
      c.turnUp = cam.pitch < -20;
      c.turnRight = true;
    }
    this.boostFor -= dt;
    if (this.boostFor < -4 && this.rng.random() < dt * 0.3) this.boostFor = this.rng.uniform(1, 3);
    c.faster = this.boostFor > 0;
    return { controls: c, fire };
  }
}
