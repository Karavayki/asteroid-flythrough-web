/**
 * Sound cues: the game logic only says *what happened*; the audio layer (src/audio) decides
 * how it sounds, whether it is muted, and drops repeats that come too fast.
 */
export const SOUND_NAMES = [
  "fire",
  "hit",
  "saucerZap",
  "saucerPass",
  "bump",
  "start",
  "pause",
  "unpause",
  "best",
] as const;
export type SoundName = (typeof SOUND_NAMES)[number];

export interface SoundCue {
  name: SoundName;
  /** stereo position, -1 (left) .. 1 (right) */
  pan: number;
  /** 0..1: quieter when far away */
  gain: number;
  /** some sounds rise in pitch with this: the shot count in a quick run of hits */
  step: number;
}

/** Cues waiting for the audio layer. Capped so that nothing grows when nobody drains it. */
export const MAX_QUEUED = 24;
