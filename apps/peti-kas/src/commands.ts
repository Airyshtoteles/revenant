import { RevenantEngineError } from '@revenant/core';
import type { DevicePeerId, EngineSnapshot, MergeRitualSummary } from '@revenant/core';
import { engine } from './engine';
import { PEER_IDS, PEER_NAME } from './format';

// Engine commands the UI issues. Each returns a Promise that rejects with RevenantEngineError, so
// callers wrap them in `attempt` and show the plain sentence it returns.

const PLAIN_MESSAGE = {
  INVALID_PEER: 'That handset does not exist.',
  INVALID_INPUT: 'The entry was not accepted. Check the amount and the note.',
  NOT_FOUND: 'That ledger line is no longer there.',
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
 * The conflict demo. It restores the seed ledger, severs both signals, and writes offline edits on
 * both handsets so that the next Merge Ritual resolves two conflicts:
 *   seed-ledger-03 note override: both at clock 16, so the tie goes to device-b.
 *   seed-ledger-05 note override: device-a at clock 18 against device-b at 17, so device-a wins.
 * A third edit (a void on seed-ledger-09) and one new line per handset merge without conflict.
 * The staging is sequential, so every logical clock above is deterministic.
 */
export async function loadConflictDemo(): Promise<void> {
  await engine.resetSampleData();
  await engine.severSignal('device-a');
  await engine.severSignal('device-b');

  await engine.editLedgerMeta('device-a', 'seed-ledger-03', { noteOverride: 'Martabak manis cokelat keju, bayar QRIS' });
  await engine.appendLedgerEntry('device-a', { amount: 18000, type: 'sale', note: 'Teh botol dingin, 3 botol' });
  await engine.editLedgerMeta('device-a', 'seed-ledger-05', { noteOverride: 'Martabak telur spesial, titip Bu Rina' });
  await engine.editLedgerMeta('device-a', 'seed-ledger-09', { voided: true });

  await engine.editLedgerMeta('device-b', 'seed-ledger-03', { noteOverride: 'Martabak manis cokelat keju, utang Pak Dedi' });
  await engine.editLedgerMeta('device-b', 'seed-ledger-05', { noteOverride: 'Martabak telur spesial, bayar tunai' });
  await engine.appendLedgerEntry('device-b', { amount: 9000, type: 'expense', note: 'Kantong plastik, 1 pak' });
}
