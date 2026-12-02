// Canonical snapshot order (design DD-10). The order depends only on entity field values, so two
// replicas with identical contents list them identically (Requirement 22.6).

import type { LedgerEntry, PatrolCheckpoint } from './contracts';

/**
 * Ascending comparison with `<` and `>`: numbers by value, strings by UTF-16 code units.
 * Never `localeCompare`, so the order is the same in every runtime and locale.
 */
function compareAscending<T extends number | string>(a: T, b: T): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** Ledger entries ascend by `createdAt`, then `logicalClock`, then `deviceId`, then `id`. */
export function compareLedgerEntries(a: LedgerEntry, b: LedgerEntry): number {
  return (
    compareAscending(a.createdAt, b.createdAt) ||
    compareAscending(a.logicalClock, b.logicalClock) ||
    compareAscending(a.deviceId, b.deviceId) ||
    compareAscending(a.id, b.id)
  );
}

/** Checkpoints ascend by `id`, which is the patrol route order (`post-01` to `post-06`). */
export function compareCheckpoints(a: PatrolCheckpoint, b: PatrolCheckpoint): number {
  return compareAscending(a.id, b.id);
}

/** Returns a new frozen array in canonical order. The input array keeps its order. */
export function sortLedgerEntries(entries: readonly LedgerEntry[]): readonly LedgerEntry[] {
  return Object.freeze([...entries].sort(compareLedgerEntries));
}

/** Returns a new frozen array in canonical order. The input array keeps its order. */
export function sortCheckpoints(checkpoints: readonly PatrolCheckpoint[]): readonly PatrolCheckpoint[] {
  return Object.freeze([...checkpoints].sort(compareCheckpoints));
}
