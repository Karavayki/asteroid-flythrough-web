/**
 * Sound effects: the game queues the right cue for each event, quiet in the title demo, panned
 * and softer with distance; the board mutes, spaces out repeats and caps crowds; every sound is
 * short, soft and fades out.
 */
import { describe, expect, it } from "vitest";
import { COOLDOWN, CROWD_MAX, type MuteStore, PRIORITY, SoundBoard } from "../src/audio/board";
import { MAX_LAYER_GAIN, MAX_LENGTH, RECIPES, SMOOTH_WAVES, playRecipe } from "../src/audio/synth";
import * as C from "../src/core/config";
import { Game, RUN_GAP } from "../src/core/game";
import { MAX_QUEUED, SOUND_NAMES, type SoundCue, type SoundName } from "../src/core/sounds";
import { v3 } from "../src/core/vec";
import { DT, emptyField, place } from "./helpers";

const cue = (name: SoundName): SoundCue => ({ name, pan: 0, gain: 1, step: 1 });
const memStore = () => {
  const s = { v: null as string | null, get: () => s.v, set: (v: string) => (s.v = v) };
  return s as MuteStore & { v: string | null };
};
const names = (g: Game) => g.sounds.map((c) => c.name);

describe("the game queues a sound for each event", () => {
  it("start, pause, go on", () => {
    const g = new Game(1);
    g.handleKey("Enter");
    g.handleKey("KeyP");
    g.handleKey("KeyP");
    expect(names(g)).toEqual(["start", "pause", "unpause"]);
  });
  it("a shot: fire; a hit: fire and hit, from where the rock was", () => {
    const { game, field } = emptyField();
    game.start();
    game.sounds.length = 0;
    const c = game.camera.position;
    place(field, "asteroid", v3(c.x, c.y, c.z - 3000), { scale: 100 });
    game.handleKey("Space");
    game.update(DT);
    expect(names(game)).toEqual(["fire", "hit"]);
    const hit = game.sounds[1];
    expect(hit.gain).toBeGreaterThan(0.5);
    expect(Math.abs(hit.pan)).toBeLessThan(0.05);
  });
  it("quick hits climb: each hit in a run is one step higher", () => {
    const { game, field } = emptyField();
    game.start();
    const steps: number[] = [];
    for (let k = 0; k < 4; k++) {
      const c = game.camera.position;
      place(field, "asteroid", v3(c.x, c.y, c.z - 3000), { scale: 100 });
      game.sounds.length = 0;
      game.handleKey("Space");
      game.update(DT);
      steps.push(game.sounds.find((s) => s.name === "hit")!.step);
      for (let i = 0; i < 20; i++) game.update(DT);
    }
    expect(steps).toEqual([1, 2, 3, 4]);
    for (let i = 0; i < (RUN_GAP + 0.2) * 60; i++) game.update(DT);
    const c = game.camera.position;
    place(field, "asteroid", v3(c.x, c.y, c.z - 3000), { scale: 100 });
    game.sounds.length = 0;
    game.handleKey("Space");
    game.update(DT);
    expect(game.sounds.find((s) => s.name === "hit")!.step).toBe(1);
  });
  it("sounds come from their side: a saucer zap on the right pans right", () => {
    const g = new Game(1);
    g.start();
    g.sounds.length = 0;
    const c = g.camera.position;
    g.worldSound("saucerZap", v3(c.x + 3000, c.y, c.z));
    g.worldSound("saucerZap", v3(c.x - 3000, c.y, c.z));
    expect(g.sounds[0].pan).toBeGreaterThan(0.5);
    expect(g.sounds[1].pan).toBeLessThan(-0.5);
  });
  it("far sounds are quieter, and past hearing range silent", () => {
    const g = new Game(1);
    g.start();
    g.sounds.length = 0;
    const c = g.camera.position;
    g.worldSound("hit", v3(c.x, c.y, c.z - 1000));
    g.worldSound("hit", v3(c.x, c.y, c.z - 7000));
    g.worldSound("hit", v3(c.x, c.y, c.z - C.HEARING_RANGE - 10));
    expect(g.sounds).toHaveLength(2);
    expect(g.sounds[0].gain).toBeGreaterThan(g.sounds[1].gain);
  });
  it("bumping into a rock: a thud, but not again and again while you scrape along", () => {
    const { game, field } = emptyField();
    game.start();
    game.sounds.length = 0;
    const c = game.camera.position;
    place(field, "asteroid", v3(c.x, c.y, c.z - 300), { scale: 150 });
    for (let i = 0; i < 30; i++) game.update(DT);
    expect(names(game).filter((n) => n === "bump")).toHaveLength(1);
    expect(game.sinceBump).toBeLessThan(0.5);
  });
  it("the title demo is silent", () => {
    const g = new Game(3);
    for (let i = 0; i < 60 * 20; i++) g.update(DT);
    expect(g.sounds).toHaveLength(0);
  });
  it("the queue can't grow if nobody plays it", () => {
    const g = new Game(1);
    for (let i = 0; i < 100; i++) g.sound("fire");
    expect(g.sounds.length).toBe(MAX_QUEUED);
  });
  it("a new best score chimes once a game", () => {
    const { game, field } = emptyField();
    game.start();
    let bests = 0;
    for (let k = 0; k < 4; k++) {
      const c = game.camera.position;
      place(field, "asteroid", v3(c.x, c.y, c.z - 3000), { scale: 100 });
      game.handleKey("Space");
      game.update(DT);
      bests += names(game).filter((n) => n === "best").length;
      game.sounds.length = 0;
      for (let i = 0; i < 20; i++) game.update(DT);
    }
    expect(bests).toBe(1);
  });
});

describe("the sound board", () => {
  it("spaces out repeats of the same sound", () => {
    const b = new SoundBoard();
    expect(b.accept(cue("saucerPass"), 10)).toBe(true);
    expect(b.accept(cue("saucerPass"), 10 + COOLDOWN.saucerPass / 2)).toBe(false);
    expect(b.accept(cue("fire"), 10.01)).toBe(true);
    expect(b.accept(cue("saucerPass"), 10 + COOLDOWN.saucerPass + 0.01)).toBe(true);
  });
  it("lets only a few sounds start at once, but screen changes always get through", () => {
    const b = new SoundBoard();
    let ok = 0;
    for (let i = 0; i < 20; i++) if (b.accept(cue(i % 2 ? "fire" : "hit"), 5 + i * 0.1 * 0.1 + (i % 2) * 0.0)) ok++;
    expect(ok).toBeLessThanOrEqual(CROWD_MAX);
    expect(b.accept(cue("pause"), 5.2)).toBe(true);
    expect(b.accept(cue("fire"), 7)).toBe(true);
  });
  it("mute silences everything and is remembered", () => {
    const store = memStore();
    const b = new SoundBoard(store);
    b.toggle();
    expect(store.v).toBe("1");
    for (const n of SOUND_NAMES) expect(b.accept(cue(n), 100)).toBe(false);
    const again = new SoundBoard(store);
    expect(again.muted).toBe(true);
    again.toggle();
    expect(new SoundBoard(store).muted).toBe(false);
  });
  it("every sound has a cooldown; big moments are few", () => {
    for (const n of SOUND_NAMES) expect(COOLDOWN[n]).toBeGreaterThanOrEqual(0);
    expect(PRIORITY.size).toBeLessThanOrEqual(4);
  });
});

// --- a stand-in for the Web Audio API that records what each sound schedules -------------
class FakeParam {
  value = 0;
  targets: number[] = [];
  last = 0;
  setValueAtTime(v: number) {
    this.value = v;
    this.targets.push(v);
    return this;
  }
  linearRampToValueAtTime(v: number) {
    this.targets.push(v);
    this.last = v;
    return this;
  }
  exponentialRampToValueAtTime(v: number) {
    expect(v).toBeGreaterThan(0);
    this.targets.push(v);
    this.last = v;
    return this;
  }
}
class FakeNode {
  connect<T>(n: T): T {
    return n;
  }
}
class FakeCtx {
  sampleRate = 8000;
  currentTime = 0;
  gains: FakeParam[] = [];
  freqs: number[] = [];
  oscs: { type: string }[] = [];
  /** [value, time] of every ramp up from silence: how quickly each layer starts */
  attacks: number[] = [];
  stops: number[] = [];
  sources = 0;
  private src() {
    this.sources++;
    const ctx = this;
    return Object.assign(new FakeNode(), {
      start() {},
      stop(t: number) {
        ctx.stops.push(t);
      },
    });
  }
  createGain() {
    const g = Object.assign(new FakeNode(), { gain: new FakeParam() });
    let startT = 0;
    const set = g.gain.setValueAtTime.bind(g.gain);
    g.gain.setValueAtTime = (v: number, t?: number) => {
      startT = t ?? 0;
      return set(v);
    };
    const lin = g.gain.linearRampToValueAtTime.bind(g.gain);
    g.gain.linearRampToValueAtTime = (v: number, t?: number) => {
      this.attacks.push((t ?? 0) - startT);
      return lin(v);
    };
    this.gains.push(g.gain);
    return g;
  }
  createOscillator() {
    const f = new FakeParam();
    const orig = f.setValueAtTime.bind(f);
    f.setValueAtTime = (v: number) => {
      this.freqs.push(v);
      return orig(v);
    };
    const o = Object.assign(this.src(), { type: "sine", frequency: f });
    this.oscs.push(o);
    return o;
  }
  createBufferSource() {
    return Object.assign(this.src(), { buffer: null, loop: false });
  }
  createBuffer(_c: number, n: number) {
    const d = new Float32Array(n);
    return { getChannelData: () => d };
  }
  createBiquadFilter() {
    return Object.assign(new FakeNode(), { type: "lowpass", Q: new FakeParam(), frequency: new FakeParam() });
  }
  createStereoPanner() {
    return Object.assign(new FakeNode(), { pan: new FakeParam() });
  }
}

function render(name: SoundName, step = 1, rnd = () => 0.5, gain = 1) {
  const ctx = new FakeCtx();
  const length = playRecipe(ctx as unknown as BaseAudioContext, new FakeNode() as unknown as AudioNode, name, { t: 1, pan: 0, gain, step, rnd });
  return { ctx, length };
}

describe("every sound is short, soft and fades out", () => {
  it("there is a sound for every cue", () => {
    for (const n of SOUND_NAMES) expect(typeof RECIPES[n]).toBe("function");
  });
  for (const n of SOUND_NAMES) {
    it(n, () => {
      for (const step of [1, 3, 12]) {
        const { ctx, length } = render(n, step);
        expect(ctx.sources).toBeGreaterThan(0);
        expect(length).toBeGreaterThan(0.05);
        expect(length).toBeLessThanOrEqual(MAX_LENGTH);
        for (const t of ctx.stops) expect(t - 1).toBeLessThanOrEqual(MAX_LENGTH + 0.05);
        const envs = ctx.gains.filter((g) => g.targets.length >= 3);
        expect(envs.length).toBeGreaterThan(0);
        for (const g of envs) {
          expect(Math.max(...g.targets)).toBeLessThanOrEqual(MAX_LAYER_GAIN);
          expect(g.last).toBeLessThanOrEqual(0.001);
        }
        for (const f of ctx.freqs) expect(f).toBeLessThan(6000);
        // gentle, not arcade: only round waveforms, and every layer eases in (no clicks)
        for (const o of ctx.oscs) expect(SMOOTH_WAVES).toContain(o.type);
        for (const a of ctx.attacks) expect(a).toBeGreaterThanOrEqual(0.006 - 1e-9);
      }
    });
  }
  it("no wobble: nothing uses vibrato (a wavering pitch is what makes space sounds queasy)", () => {
    for (const n of SOUND_NAMES) {
      const { ctx } = render(n, 3);
      // a vibrato would add a second, very low oscillator (under 20 Hz)
      for (const f of ctx.freqs) expect(f).toBeGreaterThanOrEqual(20);
    }
  });
  it("distance turns a sound down", () => {
    const { ctx } = render("hit", 1, () => 0.5, 0.3);
    expect(ctx.gains[0].value).toBeCloseTo(0.3, 6);
  });
  it("repeats vary: the same shot comes out at different pitches", () => {
    const pitches = new Set([0.05, 0.3, 0.6, 0.95].map((r) => render("fire", 1, () => r).ctx.freqs[0].toFixed(1)));
    expect(pitches.size).toBeGreaterThanOrEqual(3);
  });
  it("tunes stay in tune", () => {
    for (const n of ["start", "best"] as const) expect(render(n, 1, () => 0.05).ctx.freqs).toEqual(render(n, 1, () => 0.95).ctx.freqs);
  });
});
