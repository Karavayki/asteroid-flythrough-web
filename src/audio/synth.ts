/**
 * The sounds themselves, made with the Web Audio API: no sound files, so nothing to license.
 * Gentle on purpose, nothing arcade-like: only sine and soft triangle tones and filtered noise
 * (no square or sawtooth buzz), no wobble or vibrato, every sound eases in and fades out, under
 * 1.5 s, and quiet. Small random changes in pitch keep repeats fresh.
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
const semis = (hz: number, s: number) => hz * 2 ** (s / 12);

/** A soft, round chime: a sine with one faint octave above, fading slowly. */
function chime(v: Voice, hz: number, start: number, dur: number, peak: number): void {
  osc(v, { f: [[0, hz]], start, dur, peak, attack: 0.012 });
  osc(v, { f: [[0, hz * 2]], start, dur: dur * 0.45, peak: peak * 0.12, attack: 0.01 });
}

export const RECIPES: Record<SoundName, Recipe> = {
  fire(v) {
    // a soft "fwip": a sine gliding down through a gentle low-pass, with a breath of air
    const p = v.pitch;
    osc(v, { f: [[0, 880 * p], [0.15, 360 * p]], dur: 0.17, peak: 0.07, attack: 0.008, filter: { type: "lowpass", f: [[0, 2200], [0.15, 700]], q: 0.5 } });
    noise(v, { dur: 0.14, peak: 0.018, attack: 0.01, filter: { type: "bandpass", f: [[0, 2400 * p], [0.14, 1100 * p]], q: 0.8 } });
    return 0.17;
  },
  hit(v) {
    // a muffled, crumbly "whump": low-passed noise falling away, under a soft low thump;
    // quick hits in a row add a quiet rising chime
    const p = v.pitch;
    noise(v, { dur: 0.4, peak: 0.11, attack: 0.008, filter: { type: "lowpass", f: [[0, 1300 * p], [0.38, 180 * p]], q: 0.5 } });
    osc(v, { f: [[0, 105 * p], [0.3, 52 * p]], dur: 0.32, peak: 0.12, attack: 0.008 });
    const step = Math.max(1, v.step);
    if (step > 1) chime(v, semis(587, PENTA[Math.min(step - 2, PENTA.length - 1)]), 0.06, 0.45, 0.035);
    return step > 1 ? 0.51 : 0.4;
  },
  saucerZap(v) {
    // far off and soft: a short airy "shff" with a faint falling tone inside
    noise(v, { dur: 0.24, peak: 0.08, attack: 0.012, filter: { type: "bandpass", f: [[0, 1900 * v.pitch], [0.22, 800 * v.pitch]], q: 1.2 } });
    osc(v, { f: [[0, 660 * v.pitch], [0.2, 430 * v.pitch]], dur: 0.22, peak: 0.04, attack: 0.012 });
    return 0.24;
  },
  saucerPass(v) {
    // a smooth whoosh going by: filtered air that swells and falls in pitch, no warble
    const p = v.pitch;
    noise(v, { dur: 1.1, peak: 0.07, attack: 0.35, filter: { type: "bandpass", f: [[0, 420 * p], [0.45, 1150 * p], [1.05, 380 * p]], q: 1.1 } });
    osc(v, { f: [[0, 340 * p], [1.0, 250 * p]], dur: 1.05, peak: 0.022, attack: 0.4 });
    return 1.1;
  },
  bump(v) {
    // a soft, padded thud on the hull
    osc(v, { f: [[0, 120 * v.pitch], [0.2, 58 * v.pitch]], dur: 0.24, peak: 0.15, attack: 0.008 });
    noise(v, { dur: 0.12, peak: 0.035, attack: 0.008, filter: { type: "lowpass", f: [[0, 600]], q: 0.5 } });
    return 0.24;
  },
  start(v) {
    chime(v, 523, 0, 0.7, 0.06);
    chime(v, 784, 0.14, 0.9, 0.055);
    return 1.04;
  },
  pause(v) {
    osc(v, { f: [[0, 587]], dur: 0.16, peak: 0.05, attack: 0.012 });
    osc(v, { f: [[0, 440]], start: 0.11, dur: 0.22, peak: 0.05, attack: 0.012 });
    return 0.33;
  },
  unpause(v) {
    osc(v, { f: [[0, 440]], dur: 0.16, peak: 0.05, attack: 0.012 });
    osc(v, { f: [[0, 587]], start: 0.11, dur: 0.22, peak: 0.05, attack: 0.012 });
    return 0.33;
  },
  best(v) {
    // a new best score: three soft rising chimes
    [0, 4, 7].forEach((s, i) => chime(v, semis(659, s), i * 0.11, 0.7, 0.04));
    return 0.22 + 0.7;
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
