import { useSyncExternalStore } from 'react';

// Procedural sound for Ronda, built from the Web Audio API alone: no audio files, no libraries. Cues are
// short and quiet and layered from oscillators and filtered noise. While unmuted, an ultra-low radio
// static hum bed runs, and a low copper resonance holds during a Merge Ritual. Browsers keep audio
// locked until a user gesture, so the first pointer or key press anywhere on the page creates and
// resumes the context; the hum starts when the context runs, and Mute stops every sound at once.

export type SoundCue = 'relay' | 'thud' | 'clunk' | 'whisper' | 'chime';

const STORAGE_KEY = 'ronda:sound-muted';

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
  syncHum();
  if (next) stopResonance();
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
  if (context === null) {
    context = new AudioContext();
    // The hum starts the moment the browser lets the context run.
    context.onstatechange = syncHum;
  }
  if (context.state === 'suspended') void context.resume();
  return context;
}

/** The context, but only while it is actually running (past the autoplay lock). */
function runningContext(): AudioContext | null {
  return context !== null && context.state === 'running' ? context : null;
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
if (typeof document !== 'undefined') {
  // A hidden tab goes quiet; the hum returns with the tab.
  document.addEventListener('visibilitychange', () => syncHum());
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

/** Gain node that swells to `peak` by 40% of `seconds` and fades to silence by the end. */
function swell(ctx: AudioContext, at: number, peak: number, seconds: number): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + seconds * 0.4);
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

/** Sharp relay click on a post check-in: two quick contacts, the second softer, each a tick over a ping. */
function relay(ctx: AudioContext): void {
  const at = ctx.currentTime;
  const contacts: ReadonlyArray<readonly [offset: number, peak: number, pitch: number]> = [
    [0, 0.13, 1500],
    [0.045, 0.07, 1100],
  ];
  for (const [offset, peak, pitch] of contacts) {
    const start = at + offset;
    burst(ctx, { at: start, seconds: 0.02, peak, filter: 'highpass', frequency: 2800 });
    tone(ctx, { type: 'square', from: pitch, at: start, peak: 0.02, seconds: 0.025 });
  }
}

/** Heavy radio button thud for the demo and merge keys: a dropping low tone and a dull noise knock. */
function thud(ctx: AudioContext): void {
  const at = ctx.currentTime;
  tone(ctx, { type: 'sine', from: 96, to: 42, at, peak: 0.22, seconds: 0.2 });
  burst(ctx, { at, seconds: 0.05, peak: 0.12, filter: 'lowpass', frequency: 700 });
}

/** Heavy metal toggle clunk on the Signal switch: a dropping body, two metal hits, and the latch. */
function clunk(ctx: AudioContext): void {
  const at = ctx.currentTime;
  tone(ctx, { type: 'sine', from: 150, to: 52, at, peak: 0.24, seconds: 0.2 });
  burst(ctx, { at, seconds: 0.07, peak: 0.13, filter: 'bandpass', frequency: 1100, q: 5 });
  burst(ctx, { at: at + 0.07, seconds: 0.09, peak: 0.1, filter: 'bandpass', frequency: 760, q: 4 });
  tone(ctx, { type: 'square', from: 320, at: at + 0.005, peak: 0.03, seconds: 0.03 });
}

/**
 * Eerie wind-whistle and whisper sweep when an Alert or an Undead handset brings out the Prowler, the
 * Wraith, or the Lady Wraith. Three thin layers over about 1.9 s: wind through a narrow band that rises
 * and falls, a breath of high noise that pulses like whispering, and a faint whistle with vibrato.
 */
function whisper(ctx: AudioContext): void {
  const at = ctx.currentTime;
  const seconds = 1.9;

  const wind = noiseSource(ctx, seconds + 0.1);
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = 7;
  band.frequency.setValueAtTime(520, at);
  band.frequency.exponentialRampToValueAtTime(1750, at + seconds * 0.55);
  band.frequency.exponentialRampToValueAtTime(640, at + seconds);
  // A band this narrow passes under 1% of the noise power, so the gain is near 1 for a quiet sweep.
  wind.connect(band).connect(swell(ctx, at, 1, seconds)).connect(ctx.destination);
  wind.start(at);

  const breath = noiseSource(ctx, seconds + 0.1);
  const high = ctx.createBiquadFilter();
  high.type = 'highpass';
  high.frequency.value = 3800;
  const pulse = ctx.createGain();
  pulse.gain.value = 0.04;
  const pulseRate = ctx.createOscillator();
  pulseRate.frequency.value = 5.5;
  const pulseDepth = ctx.createGain();
  pulseDepth.gain.value = 0.04;
  pulseRate.connect(pulseDepth).connect(pulse.gain);
  breath.connect(high).connect(pulse).connect(swell(ctx, at, 1, seconds)).connect(ctx.destination);
  breath.start(at);
  pulseRate.start(at);
  pulseRate.stop(at + seconds + 0.1);

  const whistle = ctx.createOscillator();
  whistle.type = 'sine';
  whistle.frequency.setValueAtTime(880, at);
  whistle.frequency.exponentialRampToValueAtTime(1320, at + seconds * 0.5);
  whistle.frequency.exponentialRampToValueAtTime(990, at + seconds);
  const vibrato = ctx.createOscillator();
  vibrato.frequency.value = 5;
  const vibratoDepth = ctx.createGain();
  vibratoDepth.gain.value = 14;
  vibrato.connect(vibratoDepth).connect(whistle.frequency);
  whistle.connect(swell(ctx, at, 0.02, seconds)).connect(ctx.destination);
  whistle.start(at);
  vibrato.start(at);
  whistle.stop(at + seconds + 0.1);
  vibrato.stop(at + seconds + 0.1);
}

/** Low copper chime when a merge ends: a bell with a deep fundamental and quiet inharmonic partials. */
function chime(ctx: AudioContext): void {
  const at = ctx.currentTime;
  const partials: ReadonlyArray<readonly [ratio: number, peak: number, seconds: number]> = [
    [1, 0.11, 1.9],
    [2.76, 0.05, 1.2],
    [5.4, 0.02, 0.7],
  ];
  for (const [ratio, peak, seconds] of partials) {
    tone(ctx, { type: 'sine', from: 196 * ratio, at, peak, seconds });
  }
}

const CUES: Readonly<Record<SoundCue, (ctx: AudioContext) => void>> = { relay, thud, clunk, whisper, chime };

export function playCue(cue: SoundCue): void {
  if (muted) return;
  const ctx = audioContext();
  if (ctx === null) return;
  CUES[cue](ctx);
}

// ---------------------------------------------------------------------------
// Beds: the radio static hum, and the copper resonance of a Merge Ritual
// ---------------------------------------------------------------------------

interface Bed {
  stop(): void;
}

/** A looping bed: `build` wires its sources into `out`. The bed fades in, and `stop` fades it out in 0.6 s. */
function startBed(
  ctx: AudioContext,
  level: number,
  fadeInSeconds: number,
  build: (out: GainNode) => ReadonlyArray<OscillatorNode | AudioBufferSourceNode>,
): Bed {
  const out = ctx.createGain();
  const at = ctx.currentTime;
  out.gain.setValueAtTime(0.0001, at);
  out.gain.exponentialRampToValueAtTime(level, at + fadeInSeconds);
  out.connect(ctx.destination);
  const sources = build(out);
  for (const source of sources) source.start(at);
  return {
    stop: () => {
      const now = ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setValueAtTime(Math.max(out.gain.value, 0.0001), now);
      out.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
      for (const source of sources) source.stop(now + 0.65);
    },
  };
}

let hum: Bed | null = null;
let resonance: Bed | null = null;

/** Night-watch radio static: looped hiss through a wide band over a 50 Hz mains hum, at a whisper of a level. */
function startHum(ctx: AudioContext): Bed {
  // About -43 dBFS for the hiss: just audible in a quiet room, and gone under any other sound.
  return startBed(ctx, 0.03, 2.5, (out) => {
    const hiss = noiseSource(ctx, 2);
    hiss.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1900;
    band.Q.value = 0.5;
    hiss.connect(band).connect(out);
    const mains = ctx.createOscillator();
    mains.type = 'sine';
    mains.frequency.value = 50;
    const mainsLevel = ctx.createGain();
    mainsLevel.gain.value = 0.5;
    mains.connect(mainsLevel).connect(out);
    return [hiss, mains];
  });
}

/** Runs the hum while the sound is on, the context runs, and the tab is visible; stops it otherwise. */
function syncHum(): void {
  const ctx = runningContext();
  const wanted = !muted && !document.hidden;
  if (ctx !== null && wanted && hum === null) {
    hum = startHum(ctx);
  } else if ((ctx === null || !wanted) && hum !== null) {
    hum.stop();
    hum = null;
  }
}

/** A low copper drone: a root, its slightly detuned twin that makes it beat, a fifth, an octave, and a high fifth. */
function startDrone(ctx: AudioContext): Bed {
  const voices: ReadonlyArray<readonly [frequency: number, level: number]> = [
    [110, 0.5],
    [110.7, 0.4],
    [164.81, 0.3],
    [220, 0.22],
    [329.63, 0.1],
  ];
  return startBed(ctx, 0.05, 1.2, (out) =>
    voices.map(([frequency, level]) => {
      const voice = ctx.createOscillator();
      voice.type = 'sine';
      voice.frequency.value = frequency;
      const voiceLevel = ctx.createGain();
      voiceLevel.gain.value = level;
      voice.connect(voiceLevel).connect(out);
      return voice;
    }),
  );
}

/** Low copper resonance for the length of a Merge Ritual. The announcer calls it when the ritual starts. */
export function startResonance(): void {
  const ctx = runningContext();
  if (muted || ctx === null || resonance !== null) return;
  resonance = startDrone(ctx);
}

export function stopResonance(): void {
  resonance?.stop();
  resonance = null;
}
