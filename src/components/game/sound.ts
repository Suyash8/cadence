// Short synthesised cues. No audio files, and silent until the learner does something.

const KEY = "cadence-sound";
let audio: AudioContext | null = null;

export function soundEnabled(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundEnabled(on: boolean): void {
  try {
    window.localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // The toggle still applies for this visit.
  }
}

type Cue = "tap" | "right" | "wrong" | "finish" | "tick";

/** [frequency in Hz, start in seconds, length in seconds] */
const CUES: Record<Cue, ReadonlyArray<readonly [number, number, number]>> = {
  tap: [[520, 0, 0.04]],
  right: [
    [660, 0, 0.09],
    [990, 0.08, 0.16],
  ],
  wrong: [
    [220, 0, 0.12],
    [175, 0.11, 0.2],
  ],
  finish: [
    [523, 0, 0.11],
    [659, 0.11, 0.11],
    [784, 0.22, 0.11],
    [1047, 0.34, 0.34],
  ],
  tick: [[880, 0, 0.03]],
};

/** Each answer in a run plays a semitone higher, so a streak can be heard building. */
export function play(cue: Cue, combo = 0): void {
  if (typeof window === "undefined" || !soundEnabled()) return;
  try {
    audio ??= new AudioContext();
    void audio.resume();
    const lift = cue === "right" ? 2 ** (Math.min(combo, 8) / 12) : 1;
    for (const [freq, start, length] of CUES[cue]) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      const at = audio.currentTime + start;
      osc.type = cue === "wrong" ? "sine" : "triangle";
      osc.frequency.value = freq * lift;
      gain.gain.setValueAtTime(cue === "tap" || cue === "tick" ? 0.04 : 0.12, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + length);
      osc.connect(gain).connect(audio.destination);
      osc.start(at);
      osc.stop(at + length);
    }
  } catch {
    // No audio device: the screen says the same thing.
  }
}

export function buzz(pattern: number | number[]): void {
  if (typeof navigator !== "undefined" && soundEnabled()) navigator.vibrate?.(pattern);
}
