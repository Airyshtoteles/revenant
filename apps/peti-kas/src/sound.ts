import { useSyncExternalStore } from 'react';

// Tactile sound cues built from the Web Audio API alone: no audio files, no libraries. Every cue is
// short and quiet. Browsers keep an AudioContext suspended until a user gesture, so the context is
// created on the first cue, which is always called from a click or key handler.

export type SoundCue = 'clack' | 'thud' | 'chime';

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

/** Mechanical key clack: a bright noise tick over a short low knock. */
function clack(ctx: AudioContext): void {
  const at = ctx.currentTime;
  const tick = noiseSource(ctx, 0.06);
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 2400;
  band.Q.value = 1.1;
  tick.connect(band).connect(envelope(ctx, at, 0.1, 0.05)).connect(ctx.destination);
  tick.start(at);

  const knock = ctx.createOscillator();
  knock.type = 'sine';
  knock.frequency.setValueAtTime(190, at);
  knock.frequency.exponentialRampToValueAtTime(110, at + 0.04);
  knock.connect(envelope(ctx, at, 0.09, 0.05)).connect(ctx.destination);
  knock.start(at);
  knock.stop(at + 0.06);
}

/** Heavy switch thud: a dropping low tone and a dull noise knock. */
function thud(ctx: AudioContext): void {
  const at = ctx.currentTime;
  const body = ctx.createOscillator();
  body.type = 'sine';
  body.frequency.setValueAtTime(96, at);
  body.frequency.exponentialRampToValueAtTime(42, at + 0.14);
  body.connect(envelope(ctx, at, 0.22, 0.18)).connect(ctx.destination);
  body.start(at);
  body.stop(at + 0.2);

  const knock = noiseSource(ctx, 0.05);
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = 700;
  knock.connect(low).connect(envelope(ctx, at, 0.12, 0.05)).connect(ctx.destination);
  knock.start(at);
}

/** Low copper chime: a bell with a deep fundamental and two quiet inharmonic partials. */
function chime(ctx: AudioContext): void {
  const at = ctx.currentTime;
  const partials: ReadonlyArray<readonly [ratio: number, peak: number, seconds: number]> = [
    [1, 0.11, 1.9],
    [2.76, 0.05, 1.2],
    [5.4, 0.02, 0.7],
  ];
  for (const [ratio, peak, seconds] of partials) {
    const bell = ctx.createOscillator();
    bell.type = 'sine';
    bell.frequency.value = 196 * ratio;
    bell.connect(envelope(ctx, at, peak, seconds)).connect(ctx.destination);
    bell.start(at);
    bell.stop(at + seconds + 0.05);
  }
}

const CUES: Readonly<Record<SoundCue, (ctx: AudioContext) => void>> = { clack, thud, chime };

export function playCue(cue: SoundCue): void {
  if (muted) return;
  const ctx = audioContext();
  if (ctx === null) return;
  CUES[cue](ctx);
}
