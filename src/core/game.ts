/** The game: title screen, flying, pause, score; turns key presses into controls (src/app.py). */
import { type Controls, FlyCamera, NO_CONTROLS } from "./camera";
import { Autopilot } from "./autopilot";
import * as C from "./config";
import { Field, type FieldEvent } from "./field";
import { MAX_QUEUED, type SoundCue, type SoundName } from "./sounds";
import { dot, length, normalize, sub, type V3 } from "./vec";

export type State = "title" | "play" | "paused";

export interface Storage {
  loadBest(): number;
  saveBest(v: number): void;
}

export const memoryStorage = (): Storage => {
  let best = 0;
  return { loadBest: () => best, saveBest: (v) => (best = v) };
};

/** Keys that start the game or go on after a pause. */
export const CONFIRM = ["Enter", "NumpadEnter", "Space"];

const HELD: Record<keyof Controls, string[]> = {
  faster: ["KeyW"],
  slower: ["KeyS"],
  left: ["KeyA"],
  right: ["KeyD"],
  turnUp: ["ArrowUp"],
  turnDown: ["ArrowDown"],
  turnLeft: ["ArrowLeft"],
  turnRight: ["ArrowRight"],
};

/** Hits closer together than this count as a run, and each one sounds a little higher. */
export const RUN_GAP = 1.5;

export class Game {
  state: State = "title";
  camera = new FlyCamera();
  field: Field;
  pilot: Autopilot;
  /** the test pilot flies during play too */
  autoplay = false;
  score = 0;
  best: number;
  shots = 0;
  hits = 0;
  /** hits in the current quick run */
  run = 0;
  private lastHitAt = -99;
  /** time since start, seconds */
  t = 0;
  /** seconds since the camera last bumped into something (for the shake) */
  sinceBump = 99;
  /** seconds since the player last broke a rock (for the hit mark on the crosshair) */
  sinceHit = 99;
  wireframe = false;
  sounds: SoundCue[] = [];
  /** [update ms, draw ms, fps], filled in by the frame loop */
  perf: [number, number, number] = [0, 0, 60];
  private fireCooldown = 0;
  private bestAnnounced = false;
  private fireQueued = false;

  constructor(seed?: number, private storage: Storage = memoryStorage()) {
    this.field = new Field(seed);
    this.pilot = new Autopilot(seed ?? 1, 1.1);
    this.best = storage.loadBest();
  }

  get accuracy(): number {
    return this.shots ? this.hits / this.shots : 0;
  }

  start(): void {
    this.state = "play";
    this.score = 0;
    this.shots = 0;
    this.hits = 0;
    this.run = 0;
    this.bestAnnounced = false;
    this.pilot = new Autopilot(Math.floor(this.t * 1000) + 7, 0.6);
    this.sound("start");
  }

  handleKey(code: string): void {
    if (code === "F2") {
      this.wireframe = !this.wireframe; // the original set this flag but never used it
      return;
    }
    if (this.state === "title") {
      if (CONFIRM.includes(code)) this.start();
      return;
    }
    if (this.state === "paused") {
      if (code === "KeyP" || code === "Escape" || CONFIRM.includes(code)) {
        this.state = "play";
        this.sound("unpause");
      }
      return;
    }
    if (code === "KeyP" || code === "Escape") {
      this.state = "paused";
      this.sound("pause");
    } else if (code === "Space") this.fireQueued = true;
  }

  controlsFrom(held: ReadonlySet<string>): Controls {
    const c = { ...NO_CONTROLS };
    for (const k of Object.keys(HELD) as (keyof Controls)[]) c[k] = HELD[k].some((code) => held.has(code));
    return c;
  }

  update(dt: number, held: ReadonlySet<string> = new Set()): void {
    dt = Math.min(Math.max(dt, 0), 0.1); // like the original: never more than 0.1 s per step
    if (this.state === "paused") return;
    this.t += dt;
    this.fireCooldown -= dt;
    this.sinceBump += dt;
    this.sinceHit += dt;

    let controls: Controls;
    let fire = false;
    if (this.state === "title" || this.autoplay) {
      const p = this.pilot.fly(dt, this.camera, this.field);
      controls = p.controls;
      fire = p.fire;
    } else controls = this.controlsFrom(held);
    if (this.fireQueued) fire = true;
    this.fireQueued = false;

    this.camera.update(dt, controls);
    const bumped = this.field.pushOut(this.camera.position);
    if (bumped) {
      if (this.sinceBump > 0.4) this.worldSound("bump", bumped.pos, 0.9);
      this.sinceBump = 0;
    }
    if (fire && this.fireCooldown <= 0) {
      this.fireCooldown = C.FIRE_COOLDOWN;
      this.field.shoot(this.camera);
    }
    this.field.update(dt, this.camera);
    this.handleEvents(this.field.events);
    this.field.events.length = 0;
  }

  private handleEvents(events: FieldEvent[]): void {
    const playing = this.state === "play";
    for (const ev of events) {
      switch (ev.type) {
        case "fire":
          if (playing) {
            this.shots++;
            this.sound("fire", 0, 1, 0);
          }
          break;
        case "hit":
          if (ev.by === "player" && playing) {
            this.hits++;
            this.score++;
            this.sinceHit = 0;
            this.run = this.t - this.lastHitAt < RUN_GAP ? this.run + 1 : 1;
            this.lastHitAt = this.t;
            this.worldSound("hit", ev.pos, 1, this.run);
            if (this.score > this.best) {
              this.best = this.score;
              this.storage.saveBest(this.best);
              if (!this.bestAnnounced && this.best > 1) {
                this.bestAnnounced = true;
                this.sound("best");
              }
            }
          } else if (playing) this.worldSound("hit", ev.pos, 0.6, 1);
          break;
        case "saucerZap":
          if (playing) this.worldSound("saucerZap", ev.pos, 1);
          break;
        case "saucerPass":
          if (playing) this.worldSound("saucerPass", ev.pos, 1);
          break;
        case "bump":
          break;
      }
    }
  }

  sound(name: SoundName, pan = 0, gain = 1, step = 1): void {
    if (this.sounds.length >= MAX_QUEUED) return;
    this.sounds.push({ name, pan, gain, step });
  }

  /** A sound from a place in space: panned left or right, quieter with distance, silent past hearing range. */
  worldSound(name: SoundName, pos: V3, loud = 1, step = 1): void {
    if (this.state !== "play") return;
    const v = sub(pos, this.camera.position);
    const d = length(v);
    if (d > C.HEARING_RANGE) return;
    const pan = d > 1 ? Math.max(-1, Math.min(1, dot(normalize(v), this.camera.right))) : 0;
    const gain = loud * Math.max(0.15, 1 - d / C.HEARING_RANGE);
    this.sound(name, pan * 0.8, gain, step);
  }
}
