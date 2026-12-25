/**
 * Recorded sound samples (public/sounds/, cut from the CC0 Versilian Community Sample Library by
 * tools/bake_sounds.py; see public/sounds/CREDITS.md). Each sound has several takes, dealt like a
 * shuffled deck: every take plays once before any plays again, and a take never plays twice in a
 * row, so repeats don't sound the same. Until the files have loaded
 * (or if they can't load), the recipes fall back to their synthesized versions.
 */

/** The takes of each sample set; must match public/sounds/manifest.json (a test checks this). */
export const SAMPLE_FILES = {
  rocks: ["rocks_0.mp3", "rocks_1.mp3", "rocks_2.mp3", "rocks_3.mp3", "rocks_4.mp3", "rocks_5.mp3", "rocks_6.mp3", "rocks_7.mp3", "rocks_8.mp3", "rocks_9.mp3"],
  thud: ["thud_0.mp3", "thud_1.mp3", "thud_2.mp3", "thud_3.mp3", "thud_4.mp3", "thud_5.mp3", "thud_6.mp3"],
  glass: ["glass_0.mp3", "glass_1.mp3", "glass_2.mp3", "glass_3.mp3"],
  swish: ["swish_0.mp3", "swish_1.mp3", "swish_2.mp3", "swish_3.mp3", "swish_4.mp3", "swish_5.mp3"],
  chime_D4: ["chime_D4.mp3"],
  chime_Fs4: ["chime_Fs4.mp3"],
  chime_A4: ["chime_A4.mp3"],
  chime_D5: ["chime_D5.mp3"],
} as const;
export type SampleSet = keyof typeof SAMPLE_FILES;
export const SAMPLE_SETS = Object.keys(SAMPLE_FILES) as SampleSet[];

/** Index of the next take out of n: random, but never the same as the last one (when n > 1). */
export function pickVariant(n: number, last: number, rnd: () => number): number {
  if (n <= 1) return 0;
  if (last < 0 || last >= n) return Math.min(n - 1, Math.floor(rnd() * n));
  const k = Math.min(n - 2, Math.floor(rnd() * (n - 1)));
  return k >= last ? k + 1 : k;
}

/**
 * A shuffled deck of take numbers 0..n-1: deals every take once before dealing any again, and the
 * first card of a new round is never the last card of the round before.
 */
export class Deck {
  private cards: number[] = [];
  last = -1;
  constructor(readonly n: number) {}

  deal(rnd: () => number): number {
    if (this.n <= 1) return (this.last = 0);
    if (!this.cards.length) {
      const c = Array.from({ length: this.n }, (_, i) => i);
      for (let i = c.length - 1; i > 0; i--) {
        const j = Math.min(i, Math.floor(rnd() * (i + 1)));
        [c[i], c[j]] = [c[j], c[i]];
      }
      // cards are dealt from the end: keep the round's first card different from the last one played
      if (c[c.length - 1] === this.last) [c[0], c[c.length - 1]] = [c[c.length - 1], c[0]];
      this.cards = c;
    }
    return (this.last = this.cards.pop()!);
  }
}

/** Something that holds decoded audio (an AudioBuffer in the browser, anything in tests). */
export type Sample = { duration: number };

export class SampleBank {
  private buffers = new Map<SampleSet, Sample[]>();
  private decks = new Map<SampleSet, Deck>();
  /** files picked, newest last (for tests and the curious) */
  picked: string[] = [];

  set(name: SampleSet, takes: Sample[]): void {
    this.buffers.set(name, takes);
  }

  has(name: SampleSet): boolean {
    return (this.buffers.get(name)?.length ?? 0) > 0;
  }

  get loaded(): number {
    return [...this.buffers.values()].reduce((n, b) => n + b.length, 0);
  }

  /** The next take of a set, or null if it isn't loaded. */
  pick(name: SampleSet, rnd: () => number): Sample | null {
    const takes = this.buffers.get(name);
    if (!takes?.length) return null;
    let deck = this.decks.get(name);
    if (!deck || deck.n !== takes.length) this.decks.set(name, (deck = new Deck(takes.length)));
    const i = deck.deal(rnd);
    this.picked.push(SAMPLE_FILES[name][i] ?? `${name}#${i}`);
    if (this.picked.length > 200) this.picked.splice(0, 100);
    return takes[i];
  }
}

/** Raw file bytes, fetched once and shared (decoding needs a context, and each context decodes its own copy). */
let rawFiles: Promise<Map<string, ArrayBuffer>> | null = null;

export function fetchSampleFiles(base: string, fetchFn: typeof fetch = fetch): Promise<Map<string, ArrayBuffer>> {
  if (!rawFiles)
    rawFiles = (async () => {
      const out = new Map<string, ArrayBuffer>();
      const files = SAMPLE_SETS.flatMap((s) => [...SAMPLE_FILES[s]]);
      await Promise.all(
        files.map(async (f) => {
          try {
            const r = await fetchFn(base + f);
            if (r.ok) out.set(f, await r.arrayBuffer());
          } catch {
            /* a missing take just isn't used */
          }
        }),
      );
      return out;
    })();
  return rawFiles;
}

/** Decode every fetched take for one audio context. */
export async function loadBank(ctx: BaseAudioContext, base: string, bank = new SampleBank()): Promise<SampleBank> {
  const raw = await fetchSampleFiles(base);
  for (const s of SAMPLE_SETS) {
    const takes: Sample[] = [];
    for (const f of SAMPLE_FILES[s]) {
      const bytes = raw.get(f);
      if (!bytes) continue;
      try {
        takes.push(await ctx.decodeAudioData(bytes.slice(0)));
      } catch {
        /* an undecodable take just isn't used */
      }
    }
    if (takes.length) bank.set(s, takes);
  }
  return bank;
}
