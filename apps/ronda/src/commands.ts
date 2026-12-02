import { RevenantEngineError } from '@revenant/core';
import type { DevicePeerId, EngineSnapshot, MergeRitualSummary } from '@revenant/core';
import { engine } from './engine';
import { PEER_IDS, PEER_NAME } from './format';

// Engine commands the UI issues. Each returns a Promise that rejects with RevenantEngineError, so
// callers wrap them in `attempt` and show the plain sentence it returns.

const PLAIN_MESSAGE = {
  INVALID_PEER: 'That handset does not exist.',
  INVALID_INPUT: 'The update was not accepted. Check the note.',
  NOT_FOUND: 'That post is no longer on the board.',
  PEER_UNDEAD: 'A handset is offline. Raise both signal levers first.',
  MERGE_RITUAL_IN_PROGRESS: 'A merge is in progress. Wait for it to finish.',
} as const;

export function plainMessage(error: unknown): string {
  return error instanceof RevenantEngineError ? PLAIN_MESSAGE[error.code] : 'The command did not finish.';
}

/** Runs a command. Returns null on success, or the plain sentence that says why it failed. */
export async function attempt(command: () => Promise<unknown>): Promise<string | null> {
  try {
    await command();
    return null;
  } catch (error) {
    return plainMessage(error);
  }
}

export function setSignal(peer: DevicePeerId, up: boolean): Promise<void> {
  return up ? engine.restoreSignal(peer) : engine.severSignal(peer);
}

export function resetSeed(): Promise<void> {
  return engine.resetSampleData();
}

/** Why a Merge Ritual cannot start now, as a plain sentence, or null when it can. */
export function mergeBlock(snapshot: EngineSnapshot): string | null {
  if (snapshot.mergeRitualInProgress) return 'A merge is running.';
  const offline = PEER_IDS.filter((peer) => snapshot.peers[peer].soulState === 'undead');
  const [first] = offline;
  if (first === undefined) return null;
  if (offline.length === 2) return 'Both handsets are offline. Raise both signal levers.';
  return `${PEER_NAME[first]} is offline. Raise its signal lever.`;
}

export function runMerge(): Promise<MergeRitualSummary> {
  return engine.triggerMergeRitual();
}

/**
 * The conflict demo. It restores the seed, severs both signals, and logs offline patrol edits on
 * both handsets so that the next Merge Ritual resolves exactly two conflicts:
 *   post-03 status: device-a at clock 18 against device-b at 17, so device-a wins (higher clock).
 *   post-04 status: both at clock 16, so the tie goes to device-b (tie-break).
 * Each post's note is written by one handset only, so notes merge without a conflict. Two more
 * posts (post-05 on A, post-06 on B) change on one handset and merge cleanly. The staging is
 * sequential, so every logical clock above is deterministic.
 */
export async function loadConflictDemo(): Promise<void> {
  await engine.resetSampleData();
  await engine.severSignal('device-a');
  await engine.severSignal('device-b');

  await engine.updateCheckpoint('device-a', 'post-04', { status: 'clear' });
  await engine.updateCheckpoint('device-a', 'post-05', { status: 'clear', note: 'Gang Melati aman, pagar warga terkunci' });
  await engine.updateCheckpoint('device-a', 'post-03', { status: 'clear', note: 'Motor sudah dipindahkan pemilik' });

  await engine.updateCheckpoint('device-b', 'post-04', { status: 'alert', note: 'Dua orang tak dikenal duduk di tribun lapangan' });
  await engine.updateCheckpoint('device-b', 'post-03', { status: 'alert' });
  await engine.updateCheckpoint('device-b', 'post-06', { status: 'clear', note: 'Balai warga terkunci, lampu teras menyala' });
}
