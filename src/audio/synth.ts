/**
 * The sounds themselves, made with the Web Audio API: no sound files, so nothing to license.
 * Gentle on purpose, nothing arcade-like: only sine and soft triangle tones and filtered noise
 * (no square or sawtooth buzz), no wobble or vibrato, every sound eases in and fades out, under
 * 1.5 s, and quiet. Small random changes in pitch keep repeats fresh.
 */
import type { SoundName } from "../core/sounds";
import type { Sample, SampleBank, SampleSet } from "./samples";

export interface Voice {
  ctx: BaseAudioContext;
  /** where this sound goes (a stereo panner into the master chain) */
  out: AudioNode;
  /** start time, in the context's clock */
  t: number;
  /** pitch factor, around 1 */
  pitch: number;
  /** how many hits in a quick run */
  step: number;
  rnd: () => number;
  /** recorded takes, when they have loaded */
  bank?: SampleBank;
}

/** Each recipe schedules its sound at v.t and returns how long it lasts, in seconds. */
export type Recipe = (v: Voice) => number;

/** Loudest a single layer may be (the tests hold every recipe to this). */
export const MAX_LAYER_GAIN = 0.25;
/** Longest any sound may last. */
export const MAX_LENGTH = 1.5;
/** Every layer eases in over at least this long, so nothing clicks or snaps. */
export const MIN_ATTACK = 0.006;
/** The only waveforms allowed: no square or sawtooth (they sound like 8-bit games). */
export const SMOOTH_WAVES: readonly OscillatorType[] = ["sine", "triangle"];

const T = 0.0001; // "silent" for exponential ramps

function envelope(v: Voice, start: number, peak: number, attack: number, dur: number, dest: AudioNode): GainNode {
  const g = v.ctx.createGain();
  g.gain.setValueAtTime(T, start);
  g.gain.linearRampToValueAtTime(peak, start + Math.max(attack, MIN_ATTACK));
  g.gain.exponentialRampToValueAtTime(T, start + dur);
  g.connect(dest);
  return g;
}

interface OscOpts {
  type?: OscillatorType;
  /** pitch curve: [seconds from start, Hz], exponential between points */
  f: [number, number][];
  start?: number;
  dur: number;
  peak: number;
  attack?: number;
  vibrato?: [rate: number, depthHz: number];
  /** a filter between the oscillator and its envelope */
  filter?: { type: BiquadFilterType; f: [number, number][]; q?: number };
  dest?: AudioNode;
}

function osc(v: Voice, o: OscOpts): OscillatorNode {
  const { ctx } = v;
  const t0 = v.t + (o.start ?? 0);
  const n = ctx.createOscillator();
  n.type = o.type ?? "sine";
  n.frequency.setValueAtTime(o.f[0][1], t0);
  for (const [dt, hz] of o.f.slice(1)) n.frequency.exponentialRampToValueAtTime(hz, t0 + dt);
  const env = envelope(v, t0, o.peak, o.attack ?? 0.006, o.dur, o.dest ?? v.out);
  let into: AudioNode = env;
  if (o.filter) {
    const bq = ctx.createBiquadFilter();
    bq.type = o.filter.type;
    bq.Q.value = o.filter.q ?? 1;
    bq.frequency.setValueAtTime(o.filter.f[0][1], t0);
    for (const [dt, hz] of o.filter.f.slice(1)) bq.frequency.exponentialRampToValueAtTime(hz, t0 + dt);
    bq.connect(env);
    into = bq;
  }
  n.connect(into);
  if (o.vibrato) {
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = o.vibrato[0];
    depth.gain.value = o.vibrato[1];
    lfo.connect(depth).connect(n.frequency);
    lfo.start(t0);
    lfo.stop(t0 + o.dur + 0.02);
  }
  n.start(t0);
  n.stop(t0 + o.dur + 0.02);
  return n;
}

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseBuffers.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
    const d = b.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      d[i] = (seed / 0x3fffffff - 1) * 0.9;
    }
    noiseBuffers.set(ctx, b);
  }
  return b;
}

interface NoiseOpts {
  start?: number;
  dur: number;
  peak: number;
  attack?: number;
  filter: { type: BiquadFilterType; f: [number, number][]; q?: number };
}

function noise(v: Voice, o: NoiseOpts): void {
  const { ctx } = v;
  const t0 = v.t + (o.start ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  src.loop = true;
  const bq = ctx.createBiquadFilter();
  bq.type = o.filter.type;
  bq.Q.value = o.filter.q ?? 1;
  bq.frequency.setValueAtTime(o.filter.f[0][1], t0);
  for (const [dt, hz] of o.filter.f.slice(1)) bq.frequency.exponentialRampToValueAtTime(hz, t0 + dt);
  src.connect(bq).connect(envelope(v, t0, o.peak, o.attack ?? 0.004, o.dur, v.out));
  src.start(t0, v.rnd() * 0.3);
  src.stop(t0 + o.dur + 0.02);
}

/** a major pentatonic ladder, in semitones */
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

interface SampleOpts {
  start?: number;
  /** playback speed range [low, high]; a random speed in it is picked each time (it also moves the pitch) */
  rate: [number, number];
  /** at the end, the speed has changed by this factor (a falling pitch for something going by) */
  glide?: number;
  dur: number;
  peak: number;
  attack?: number;
  /** a low-pass between the take and its envelope; its corner is picked from this range each time */
  lowpass?: [number, number];
}

/** Play the next take of a recorded sample set; false if none is loaded (the caller then synthesizes). */
function sample(v: Voice, set: SampleSet, o: SampleOpts): boolean {
  const take: Sample | null = v.bank?.pick(set, v.rnd) ?? null;
  if (!take) return false;
  const { ctx } = v;
  const t0 = v.t + (o.start ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = take as AudioBuffer;
  const rate = o.rate[0] + (o.rate[1] - o.rate[0]) * v.rnd();
  src.playbackRate.setValueAtTime(rate, t0);
  if (o.glide) src.playbackRate.exponentialRampToValueAtTime(rate * o.glide, t0 + o.dur);
  // each repeat a little louder or softer too
  const env = envelope(v, t0, o.peak * (0.85 + 0.3 * v.rnd()), o.attack ?? 0.008, o.dur, v.out);
  if (o.lowpass) {
    const bq = ctx.createBiquadFilter();
    bq.type = "lowpass";
    bq.Q.value = 0.5;
    bq.frequency.value = o.lowpass[0] + (o.lowpass[1] - o.lowpass[0]) * v.rnd();
    src.connect(bq).connect(env);
  } else src.connect(env);
  src.start(t0);
  src.stop(t0 + o.dur + 0.02);
  return true;
}

/** A tuned hand-chime take (a real recording); falls back to a synthesized chime. */
function realChime(v: Voice, note: "D4" | "Fs4" | "A4" | "D5", hz: number, start: number, dur: number, peak: number, semitones = 0): void {
  const r = 2 ** (semitones / 12);
  if (!sample(v, `chime_${note}`, { start, rate: [r, r], dur, peak: peak * 2.2, attack: 0.006 })) chime(v, hz * r, start, dur, peak);
}

/** A soft, round chime: a sine with one faint octave above, fading slowly. */
function chime(v: Voice, hz: number, start: number, dur: number, peak: number): void {
  osc(v, { f: [[0, hz]], start, dur, peak, attack: 0.012 });
  osc(v, { f: [[0, hz * 2]], start, dur: dur * 0.45, peak: peak * 0.12, attack: 0.01 });
}

export const RECIPES: Record<SoundName, Recipe> = {
  fire(v) {
    // a soft "fwip" gliding down, never quite the same twice: three shapes, each with its own
    // glide, softness and breath, picked at random
    const p = v.pitch;
    const shape = Math.floor(v.rnd() * 3);
    const top = [880, 760, 980][shape] * p * (0.95 + 0.1 * v.rnd());
    const end = top * (0.36 + 0.12 * v.rnd());
    const len = [0.17, 0.2, 0.14][shape];
    osc(v, { f: [[0, top], [len - 0.02, end]], dur: len, peak: 0.07, attack: 0.008, filter: { type: "lowpass", f: [[0, 1800 + 800 * v.rnd()], [len - 0.02, 650]], q: 0.5 } });
    if (shape === 1) osc(v, { type: "triangle", f: [[0, top * 0.5], [len - 0.02, end * 0.5]], dur: len, peak: 0.025, attack: 0.012 });
    noise(v, { dur: len - 0.03, peak: 0.012 + 0.01 * v.rnd(), attack: 0.01, filter: { type: "bandpass", f: [[0, (2000 + 900 * v.rnd()) * p], [len - 0.03, 1000 * p]], q: 0.8 } });
    return len;
  },
  hit(v) {
    // a rock breaks: a recorded crumble of pebbles or gravel (a different take each time, at its
    // own speed and softness) over a soft low thump; quick hits in a row add a quiet rising chime
    const p = v.pitch;
    if (!sample(v, "rocks", { rate: [0.78, 1.15], dur: 0.6, peak: 0.2, attack: 0.01, lowpass: [2200, 4200] }))
      noise(v, { dur: 0.4, peak: 0.11, attack: 0.008, filter: { type: "lowpass", f: [[0, 1300 * p], [0.38, 180 * p]], q: 0.5 } });
    const thump = 95 + 25 * v.rnd();
    osc(v, { f: [[0, thump * p], [0.3, thump * 0.5 * p]], dur: 0.32, peak: 0.1, attack: 0.008 });
    const step = Math.max(1, v.step);
    if (step > 1) realChime(v, "D5", 587, 0.06, 0.6, 0.03, PENTA[Math.min(step - 2, 7)]);
    return step > 1 ? 0.66 : 0.6;
  },
  saucerZap(v) {
    // far off and soft: a quick recorded shaker swish, with a faint falling tone inside
    if (!sample(v, "swish", { rate: [0.65, 0.95], dur: 0.3, peak: 0.16, attack: 0.01, lowpass: [2200, 3600] }))
      noise(v, { dur: 0.24, peak: 0.08, attack: 0.012, filter: { type: "bandpass", f: [[0, 1900 * v.pitch], [0.22, 800 * v.pitch]], q: 1.2 } });
    const top = (600 + 140 * v.rnd()) * v.pitch;
    osc(v, { f: [[0, top], [0.2, top * 0.65]], dur: 0.22, peak: 0.03, attack: 0.012 });
    return 0.3;
  },
  saucerPass(v) {
    // a saucer going by: the glassy hum of a rubbed wine glass (one of four, each at its own
    // pitch), falling a little as it passes, under a soft whoosh of air
    const p = v.pitch;
    const glass = sample(v, "glass", { rate: [0.9, 1.1], glide: 0.9, dur: 1.3, peak: 0.13, attack: 0.3, lowpass: [2400, 3600] });
    noise(v, { dur: 1.1, peak: glass ? 0.035 : 0.07, attack: 0.35, filter: { type: "bandpass", f: [[0, 420 * p], [0.45, (950 + 400 * v.rnd()) * p], [1.05, 380 * p]], q: 1.1 } });
    if (!glass) osc(v, { f: [[0, 340 * p], [1.0, 250 * p]], dur: 1.05, peak: 0.022, attack: 0.4 });
    return glass ? 1.3 : 1.1;
  },
  bump(v) {
    // a soft, padded thud on the hull: a recorded bass drum or muted frame drum take
    if (sample(v, "thud", { rate: [0.85, 1.1], dur: 0.6, peak: 0.21, attack: 0.008, lowpass: [1400, 2400] })) return 0.6;
    osc(v, { f: [[0, 120 * v.pitch], [0.2, 58 * v.pitch]], dur: 0.24, peak: 0.15, attack: 0.008 });
    noise(v, { dur: 0.12, peak: 0.035, attack: 0.008, filter: { type: "lowpass", f: [[0, 600]], q: 0.5 } });
    return 0.24;
  },
  start(v) {
    realChime(v, "A4", 440, 0, 0.75, 0.05);
    realChime(v, "D5", 587, 0.16, 1.0, 0.05);
    return 1.16;
  },
  pause(v) {
    realChime(v, "Fs4", 370, 0, 0.5, 0.04);
    realChime(v, "D4", 294, 0.12, 0.7, 0.04);
    return 0.82;
  },
  unpause(v) {
    realChime(v, "D4", 294, 0, 0.5, 0.04);
    realChime(v, "Fs4", 370, 0.12, 0.7, 0.04);
    return 0.82;
  },
  best(v) {
    // a new best score: four soft rising hand chimes
    (["D4", "Fs4", "A4", "D5"] as const).forEach((n, i) => realChime(v, n, [294, 370, 440, 587][i], i * 0.11, 0.95, 0.035));
    return 0.33 + 0.95;
  },
};

/** How much a sound's pitch may wander between repeats (tunes stay in tune). */
export function pitchSpread(name: SoundName): number {
  switch (name) {
    case "start":
    case "pause":
    case "unpause":
    case "best":
      return 0;
    case "hit":
      return 0.08;
    default:
      return 0.06;
  }
}

/** The shared output: master volume, a gentle compressor and a soft top end. */
export function masterChain(ctx: BaseAudioContext, volume: number): GainNode {
  const master = ctx.createGain();
  master.gain.value = volume;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.knee.value = 12;
  comp.ratio.value = 4;
  comp.attack.value = 0.003;
  comp.release.value = 0.15;
  const soft = ctx.createBiquadFilter();
  soft.type = "lowpass";
  soft.frequency.value = 5200; // a rounder top end
  master.connect(comp).connect(soft).connect(ctx.destination);
  return master;
}

export function playRecipe(
  ctx: BaseAudioContext,
  master: AudioNode,
  name: SoundName,
  opts: { t: number; pan: number; gain?: number; step: number; rnd: () => number; pitch?: number; bank?: SampleBank },
): number {
  const level = ctx.createGain();
  level.gain.value = Math.max(0, Math.min(1, opts.gain ?? 1));
  level.connect(master);
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, opts.pan));
  panner.connect(level);
  const spread = pitchSpread(name);
  const pitch = opts.pitch ?? 1 + (opts.rnd() * 2 - 1) * spread;
  return RECIPES[name]({ ctx, out: panner, t: opts.t, pitch, step: opts.step, rnd: opts.rnd, bank: opts.bank });
}
