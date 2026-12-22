/**
 * The sounds themselves, made with the Web Audio API: no sound files, so nothing to license.
 * Every sound is short (under 1.5 s) and soft; small random changes in pitch keep repeats fresh.
 */
import type { SoundName } from "../core/sounds";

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
}

/** Each recipe schedules its sound at v.t and returns how long it lasts, in seconds. */
export type Recipe = (v: Voice) => number;

/** Loudest a single layer may be (the tests hold every recipe to this). */
export const MAX_LAYER_GAIN = 0.25;
/** Longest any sound may last. */
export const MAX_LENGTH = 1.5;

const T = 0.0001; // "silent" for exponential ramps

function envelope(v: Voice, start: number, peak: number, attack: number, dur: number, dest: AudioNode): GainNode {
  const g = v.ctx.createGain();
  g.gain.setValueAtTime(T, start);
  g.gain.linearRampToValueAtTime(peak, start + attack);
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

/** A soft bell: a sine with two quieter overtones that fade faster. */
function bell(v: Voice, hz: number, start: number, dur: number, peak: number): void {
  osc(v, { f: [[0, hz]], start, dur, peak, attack: 0.004 });
  // overtones only while they stay mellow (nothing shrill up top)
  if (hz * 2.76 < 5000) osc(v, { f: [[0, hz * 2.76]], start, dur: dur * 0.5, peak: peak * 0.22, attack: 0.003 });
  if (hz * 5.4 < 5000) osc(v, { f: [[0, hz * 5.4]], start, dur: dur * 0.25, peak: peak * 0.07, attack: 0.002 });
}

/** a major pentatonic ladder, in semitones */
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const semis = (hz: number, s: number) => hz * 2 ** (s / 12);

export const RECIPES: Record<SoundName, Recipe> = {
  fire(v) {
    // a soft "pew": a falling whistle with a little breath on top
    const p = v.pitch;
    osc(v, { type: "triangle", f: [[0, 1500 * p], [0.16, 340 * p]], dur: 0.17, peak: 0.1, attack: 0.004, filter: { type: "lowpass", f: [[0, 3200], [0.16, 900]] } });
    osc(v, { f: [[0, 760 * p], [0.12, 260 * p]], dur: 0.13, peak: 0.07, attack: 0.003 });
    noise(v, { dur: 0.06, peak: 0.025, filter: { type: "highpass", f: [[0, 3000]] } });
    return 0.17;
  },
  hit(v) {
    // a crumbly crunch, then a little chime that climbs with each hit in a quick run
    const p = v.pitch;
    noise(v, { dur: 0.32, peak: 0.16, attack: 0.003, filter: { type: "lowpass", f: [[0, 1800 * p], [0.3, 160 * p]], q: 0.7 } });
    osc(v, { f: [[0, 120 * p], [0.25, 48 * p]], dur: 0.28, peak: 0.14, attack: 0.004 });
    const step = Math.max(1, v.step);
    if (step > 1) bell(v, semis(659, PENTA[Math.min(step - 2, PENTA.length - 1)]), 0.05, 0.3, 0.05);
    return step > 1 ? 0.35 : 0.32;
  },
  saucerZap(v) {
    // far-away ray gun: a wobbly buzz
    osc(v, { type: "sawtooth", f: [[0, 900 * v.pitch], [0.2, 520 * v.pitch]], dur: 0.22, peak: 0.07, vibrato: [28, 90], filter: { type: "bandpass", f: [[0, 1400]], q: 2 } });
    return 0.22;
  },
  saucerPass(v) {
    // the classic flying-saucer warble going by
    const p = v.pitch;
    osc(v, { f: [[0, 520 * p], [0.45, 760 * p], [0.9, 430 * p]], dur: 0.95, peak: 0.07, attack: 0.15, vibrato: [7, 55 * p] });
    osc(v, { type: "triangle", f: [[0, 1040 * p], [0.45, 1520 * p], [0.9, 860 * p]], dur: 0.9, peak: 0.018, attack: 0.2, vibrato: [7, 110 * p] });
    return 0.95;
  },
  bump(v) {
    // a soft thud on the hull
    osc(v, { f: [[0, 150 * v.pitch], [0.18, 60 * v.pitch]], dur: 0.22, peak: 0.18, attack: 0.003 });
    noise(v, { dur: 0.09, peak: 0.06, filter: { type: "lowpass", f: [[0, 900]] } });
    return 0.22;
  },
  start(v) {
    bell(v, 523, 0, 0.35, 0.08);
    bell(v, 784, 0.1, 0.5, 0.08);
    return 0.6;
  },
  pause(v) {
    osc(v, { f: [[0, 660]], dur: 0.09, peak: 0.07 });
    osc(v, { f: [[0, 440]], start: 0.08, dur: 0.12, peak: 0.07 });
    return 0.2;
  },
  unpause(v) {
    osc(v, { f: [[0, 440]], dur: 0.09, peak: 0.07 });
    osc(v, { f: [[0, 660]], start: 0.08, dur: 0.12, peak: 0.07 });
    return 0.2;
  },
  best(v) {
    // a new best score: a quick rising sparkle
    [0, 2, 4, 7, 12].forEach((s, i) => bell(v, semis(784, s), i * 0.06, 0.4, 0.05));
    return 0.24 + 0.4;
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
      return 0.12;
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
  soft.frequency.value = 7000;
  master.connect(comp).connect(soft).connect(ctx.destination);
  return master;
}

export function playRecipe(
  ctx: BaseAudioContext,
  master: AudioNode,
  name: SoundName,
  opts: { t: number; pan: number; gain?: number; step: number; rnd: () => number; pitch?: number },
): number {
  const level = ctx.createGain();
  level.gain.value = Math.max(0, Math.min(1, opts.gain ?? 1));
  level.connect(master);
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, opts.pan));
  panner.connect(level);
  const spread = pitchSpread(name);
  const pitch = opts.pitch ?? 1 + (opts.rnd() * 2 - 1) * spread;
  return RECIPES[name]({ ctx, out: panner, t: opts.t, pitch, step: opts.step, rnd: opts.rnd });
}
