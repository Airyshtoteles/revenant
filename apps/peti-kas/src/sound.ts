import { useSyncExternalStore } from 'react';

// Procedural sound for Peti Kas, built from the Web Audio API alone: no audio files, no libraries.
// Every cue is short and quiet, and each is layered from a few oscillators and filtered noise.
// Browsers keep audio locked until a user gesture, so the first pointer or key press anywhere on the
// page creates and resumes the context, and a cue played later (a chord when a merge ends) is heard.
// Mute silences every cue.

export type SoundCue = 'clack' | 'commit' | 'clink' | 'drawer' | 'thud' | 'chime';

const STORAGE_KEY = 'peti-kas:sound-muted';

function readStoredMute(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

let muted = readStoredMute();
let context: AudioContext | null = null;
const muteListeners = new Set<() => void>();

export function setMuted(next: boolean): void {
  muted = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
  } catch {
    // Storage can be unavailable (private mode). The mute still holds for this session.
  }
  for (const listener of [...muteListeners]) listener();
}

function subscribeMute(listener: () => void): () => void {
  muteListeners.add(listener);
  return () => {
    muteListeners.delete(listener);
  };
}

export function useSoundMuted(): boolean {
  return useSyncExternalStore(subscribeMute, () => muted);
}

function audioContext(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  context ??= new AudioContext();
  if (context.state === 'suspended') void context.resume();
  return context;
}

// Autoplay unlock: gestures create the context and ask it to run. Listening stops once it runs.
const UNLOCK_EVENTS = ['pointerdown', 'pointerup', 'keydown'] as const;

function unlock(): void {
  const ctx = audioContext();
  if (ctx !== null && ctx.state === 'running') {
    for (const type of UNLOCK_EVENTS) window.removeEventListener(type, unlock, true);
  }
}

if (typeof window !== 'undefined') {
  for (const type of UNLOCK_EVENTS) window.addEventListener(type, unlock, { capture: true, passive: true });
}

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

/** A burst of white noise, `seconds` long, as a one-shot source. */
function noiseSource(ctx: AudioContext, seconds: number): AudioBufferSourceNode {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  return source;
}

/** Gain node that jumps to `peak` and decays to silence over `seconds`, starting at `at`. */
function envelope(ctx: AudioContext, at: number, peak: number, seconds: number): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  return gain;
}

interface ToneSpec {
  readonly type: OscillatorType;
  readonly from: number;
  /** Pitch the tone slides to over most of its length. Omit for a steady pitch. */
  readonly to?: number;
  readonly at: number;
  readonly peak: number;
  readonly seconds: number;
}

function tone(ctx: AudioContext, spec: ToneSpec): void {
  const oscillator = ctx.createOscillator();
  oscillator.type = spec.type;
  oscillator.frequency.setValueAtTime(spec.from, spec.at);
  if (spec.to !== undefined) oscillator.frequency.exponentialRampToValueAtTime(spec.to, spec.at + spec.seconds * 0.8);
  oscillator.connect(envelope(ctx, spec.at, spec.peak, spec.seconds)).connect(ctx.destination);
  oscillator.start(spec.at);
  oscillator.stop(spec.at + spec.seconds + 0.02);
}

interface BurstSpec {
  readonly at: number;
  readonly seconds: number;
  readonly peak: number;
  readonly filter: BiquadFilterType;
  readonly frequency: number;
  readonly q?: number;
}

/** Filtered noise with a fast decay: the "tick" of every mechanical cue. */
function burst(ctx: AudioContext, spec: BurstSpec): void {
  const source = noiseSource(ctx, spec.seconds + 0.02);
  const filter = ctx.createBiquadFilter();
  filter.type = spec.filter;
  filter.frequency.value = spec.frequency;
  filter.Q.value = spec.q ?? 1;
  source.connect(filter).connect(envelope(ctx, spec.at, spec.peak, spec.seconds)).connect(ctx.destination);
  source.start(spec.at);
}

// ---------------------------------------------------------------------------
// Cues
// ---------------------------------------------------------------------------

/** Two-layer keycap clack: a bright plastic tick on top, then the low bottom-out knock of the stem. */
function clack(ctx: AudioContext, at: number = ctx.currentTime): void {
  burst(ctx, { at, seconds: 0.035, peak: 0.09, filter: 'bandpass', frequency: 3200, q: 0.9 });
  burst(ctx, { at: at + 0.012, seconds: 0.05, peak: 0.07, filter: 'lowpass', frequency: 900 });
  tone(ctx, { type: 'sine', from: 210, to: 100, at: at + 0.008, peak: 0.1, seconds: 0.07 });
}

/** Paper feed: a quick ratchet of five ticks, each a little softer than the last. */
function feed(ctx: AudioContext, at: number): void {
  for (let i = 0; i < 5; i += 1) {
    const start = at + i * 0.03;
    burst(ctx, { at: start, seconds: 0.012, peak: 0.055 - i * 0.008, filter: 'highpass', frequency: 4200 });
    tone(ctx, { type: 'square', from: 2300 + i * 40, at: start, peak: 0.008, seconds: 0.014 });
  }
}

/** A committed entry: the keycap clack, then the receipt paper feeding. */
function commit(ctx: AudioContext): void {
  const at = ctx.currentTime;
  clack(ctx, at);
  feed(ctx, at + 0.07);
}

/** Metallic coin clink: a hard transient and ringing inharmonic partials, then a second coin touching the first. */
function clink(ctx: AudioContext): void {
  const at = ctx.currentTime;
  const strikes: ReadonlyArray<readonly [offset: number, base: number, peak: number]> = [
    [0, 2870, 0.085],
    [0.075, 3320, 0.06],
  ];
  for (const [offset, base, peak] of strikes) {
    const start = at + offset;
    burst(ctx, { at: start, seconds: 0.012, peak: peak * 0.9, filter: 'highpass', frequency: 6000 });
    tone(ctx, { type: 'sine', from: base, at: start, peak, seconds: 0.34 });
    tone(ctx, { type: 'sine', from: base * 1.5, at: start, peak: peak * 0.6, seconds: 0.22 });
    tone(ctx, { type: 'sine', from: base * 2.31, at: start, peak: peak * 0.3, seconds: 0.12 });
  }
}

/** Heavy cash-drawer thud: a low body drop, a slam of dull noise, the rail rattling, and a small bell. */
function drawer(ctx: AudioContext): void {
  const at = ctx.currentTime;
  tone(ctx, { type: 'sine', from: 118, to: 36, at, peak: 0.28, seconds: 0.3 });
  burst(ctx, { at, seconds: 0.09, peak: 0.16, filter: 'lowpass', frequency: 800 });
  burst(ctx, { at: at + 0.1, seconds: 0.05, peak: 0.05, filter: 'bandpass', frequency: 1900, q: 4 });
  burst(ctx, { at: at + 0.15, seconds: 0.04, peak: 0.035, filter: 'bandpass', frequency: 2300, q: 4 });
  tone(ctx, { type: 'sine', from: 2200, at: at + 0.17, peak: 0.03, seconds: 0.4 });
}

/** Heavy switch thud for the demo and merge keys: a dropping low tone and a dull noise knock. */
function thud(ctx: AudioContext): void {
  const at = ctx.currentTime;
  tone(ctx, { type: 'sine', from: 96, to: 42, at, peak: 0.22, seconds: 0.2 });
  burst(ctx, { at, seconds: 0.05, peak: 0.12, filter: 'lowpass', frequency: 700 });
}

/**
 * Resonant copper chord when a merge ends: three bell notes strummed 45 ms apart. Each note is a
 * fundamental, a slightly detuned twin that makes it beat, and two quiet inharmonic partials.
 */
function chime(ctx: AudioContext): void {
  const at = ctx.currentTime;
  const notes: readonly number[] = [164.81, 246.94, 329.63];
  notes.forEach((base, index) => {
    const start = at + index * 0.045;
    const level = 0.075 - index * 0.012;
    const partials: ReadonlyArray<readonly [ratio: number, peak: number, seconds: number]> = [
      [1, level, 2.6],
      [1.004, level * 0.7, 2.4],
      [2.76, level * 0.4, 1.4],
      [5.4, level * 0.15, 0.8],
    ];
    for (const [ratio, peak, seconds] of partials) {
      tone(ctx, { type: 'sine', from: base * ratio, at: start, peak, seconds });
    }
  });
}

const CUES: Readonly<Record<SoundCue, (ctx: AudioContext) => void>> = { clack, commit, clink, drawer, thud, chime };

export function playCue(cue: SoundCue): void {
  if (muted) return;
  const ctx = audioContext();
  if (ctx === null) return;
  CUES[cue](ctx);
}
