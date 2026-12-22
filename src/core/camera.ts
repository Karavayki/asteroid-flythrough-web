/** The flying camera: drifts forward, faster with W, stops with S, strafes with A/D, turns with the arrows (src/camera.py). */
import { CAMERA_BASE_SPEED, CAMERA_STRAFE_SPEED, CAMERA_TURN_SPEED, PITCH_LIMIT } from "./config";
import { addScaledTo, cross, DEG, normalize, v3, type V3 } from "./vec";

/** Which controls are held this frame. */
export interface Controls {
  faster: boolean;
  slower: boolean;
  left: boolean;
  right: boolean;
  turnUp: boolean;
  turnDown: boolean;
  turnLeft: boolean;
  turnRight: boolean;
}

export const NO_CONTROLS: Controls = {
  faster: false,
  slower: false,
  left: false,
  right: false,
  turnUp: false,
  turnDown: false,
  turnLeft: false,
  turnRight: false,
};

const WORLD_UP = v3(0, 1, 0);

export class FlyCamera {
  position = v3();
  /** degrees; -90 looks down -Z, like the original */
  yaw = -90;
  pitch = 0;
  front = v3(0, 0, -1);
  up = v3(0, 1, 0);
  right = v3(1, 0, 0);
  /** forward speed of the last update, world units per second (for the HUD and sounds) */
  speed = CAMERA_BASE_SPEED;

  constructor() {
    this.updateVectors();
  }

  updateVectors(): void {
    const cy = Math.cos(this.yaw * DEG);
    const sy = Math.sin(this.yaw * DEG);
    const cp = Math.cos(this.pitch * DEG);
    const sp = Math.sin(this.pitch * DEG);
    this.front = normalize(v3(cy * cp, sp, sy * cp));
    this.right = normalize(cross(this.front, WORLD_UP));
    this.up = normalize(cross(this.right, this.front));
  }

  /** Point the camera along a direction (used by the demo pilot and the tests). */
  lookAlong(dir: V3): void {
    const d = normalize(dir);
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, Math.asin(Math.max(-1, Math.min(1, d.y))) / DEG));
    this.yaw = Math.atan2(d.z, d.x) / DEG;
    this.updateVectors();
  }

  update(dt: number, c: Controls): void {
    let speed = CAMERA_BASE_SPEED;
    if (c.faster) speed += CAMERA_BASE_SPEED;
    if (c.slower) speed -= CAMERA_BASE_SPEED;
    this.speed = speed;
    addScaledTo(this.position, this.front, speed * dt);
    if (c.left) addScaledTo(this.position, this.right, -CAMERA_STRAFE_SPEED * dt);
    if (c.right) addScaledTo(this.position, this.right, CAMERA_STRAFE_SPEED * dt);

    if (c.turnUp) this.pitch += CAMERA_TURN_SPEED * dt;
    if (c.turnDown) this.pitch -= CAMERA_TURN_SPEED * dt;
    if (c.turnLeft) this.yaw -= CAMERA_TURN_SPEED * dt;
    if (c.turnRight) this.yaw += CAMERA_TURN_SPEED * dt;
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch));
    // keep yaw in (-180, 180] so it never grows without bound over a long flight
    this.yaw = ((((this.yaw + 180) % 360) + 360) % 360) - 180;
    this.updateVectors();
  }
}
