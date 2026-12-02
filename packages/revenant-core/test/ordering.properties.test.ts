// Feature: revenant-foundation, Property 1: Canonical order is permutation-independent
// **Validates: Requirements 22.6**
//
// Requirement 22.6: two replicas with identical contents must list them identically. The canonical
// order (design DD-10) sorts ledger entries by createdAt, then logicalClock, then deviceId, then
// id, and checkpoints by id, with strings compared by UTF-16 code units. For any list with
// distinct ids and any permutation of it, each sort must give deep-equal results that ascend by
// those keys, return a new frozen array of the same items, and leave its input in order.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type {
  CheckpointStatus,
  DevicePeerId,
  LedgerEntry,
  LedgerEntryType,
  PatrolCheckpoint,
} from '../src/index';
import { sortCheckpoints, sortLedgerEntries } from '../src/ordering';

/** Sorting is cheap, so each half runs 200 cases, twice the design's floor of 100. */
const NUM_RUNS = 200;

// --- Generators ----------------------------------------------------------------------------------

// Two-value pools make entries tie on every leading key, so each tie-breaker decides many pairs.
// Each number pool straddles a change in digit count, so comparing numbers as strings
// ('1000000000000' < '999999999999', '10' < '9') would put some pairs out of order.
const epochMillisArb = fc.constantFrom(999_999_999_999, 1_000_000_000_000);
const logicalClockArb = fc.constantFrom(9, 10);
const deviceIdArb = fc.constantFrom<DevicePeerId>('device-a', 'device-b');

// Units of unusual ids. By UTF-16 code units 'A' < 'B' < 'a' < 'b' < e-acute (U+00E9), unlike a
// locale order. The MATHEMATICAL BOLD letters A and a (U+1D400, U+1D41A) are surrogate pairs that
// start with the code unit D835, so they sort before the FULLWIDTH letters A and a (U+FF21,
// U+FF41) although their code points are higher. Escapes keep this file ASCII.
const UNUSUAL_ID_UNITS = [
  'a', 'A', 'b', 'B', '0', '-',
  '\u00E9', '\u00C9', '\uFF21', '\uFF41', '\u{1D400}', '\u{1D41A}',
];
const unusualIdArb = fc.string({
  unit: fc.constantFrom(...UNUSUAL_ID_UNITS),
  minLength: 1,
  maxLength: 4,
});

// Three in four ids are unusual strings and the rest use the engine's id formats. Ids are drawn
// independently of the other keys, because the order must hold for any field values.
const ledgerIdArb = fc.oneof(
  { arbitrary: unusualIdArb, weight: 3 },
  {
    arbitrary: fc
      .tuple(deviceIdArb, fc.integer({ min: 1, max: 30 }))
      .map(([peer, clock]) => `ledger-${peer}-${clock}`),
    weight: 1,
  },
);
const checkpointIdArb = fc.oneof(
  { arbitrary: unusualIdArb, weight: 3 },
  {
    arbitrary: fc
      .integer({ min: 1, max: 12 })
      .map((post) => `post-${String(post).padStart(2, '0')}`),
    weight: 1,
  },
);

// Entities are plain frozen objects, and an entry without a noteOverride has no such key: the
// shapes the engine stores.
const ledgerEntryArb = fc
  .record({
    id: ledgerIdArb,
    amount: fc.integer({ min: 1, max: 5_000_000 }),
    type: fc.constantFrom<LedgerEntryType>('sale', 'expense'),
    note: fc.constantFrom('', 'Es teh manis, 3 gelas', 'Gas elpiji 3 kg'),
    deviceId: deviceIdArb,
    logicalClock: logicalClockArb,
    createdAt: epochMillisArb,
    voided: fc.boolean(),
    noteOverride: fc.option(fc.constantFrom('', 'Salah input'), { nil: undefined }),
  })
  .map(({ noteOverride, ...fields }): LedgerEntry =>
    Object.freeze(noteOverride === undefined ? fields : { ...fields, noteOverride }),
  );

const checkpointArb = fc
  .record({
    id: checkpointIdArb,
    postName: fc.constantFrom('Pos Kamling RT 03', 'Masjid Al-Ikhlas', 'Gang Melati'),
    status: fc.constantFrom<CheckpointStatus>('unvisited', 'clear', 'alert'),
    note: fc.constantFrom('', 'Portal dikunci pukul 22.00'),
    deviceId: deviceIdArb,
    logicalClock: logicalClockArb,
    updatedAt: epochMillisArb,
  })
  .map((fields): PatrolCheckpoint => Object.freeze({ ...fields }));

/** A list with distinct ids plus a permutation of it, drawn by fast-check so failures shrink. */
function listAndPermutation<T extends { readonly id: string }>(
  item: fc.Arbitrary<T>,
): fc.Arbitrary<[T[], T[]]> {
  return fc
    .uniqueArray(item, { selector: (value) => value.id, maxLength: 12 })
    .chain((list) =>
      fc.tuple(fc.constant(list), fc.shuffledSubarray(list, { minLength: list.length })),
    );
}

// --- Oracle: the DD-10 keys, written out without src/ordering.ts --------------------------------

/** Compares strings one UTF-16 code unit at a time; a proper prefix sorts first. */
function compareCodeUnits(a: string, b: string): number {
  const shared = Math.min(a.length, b.length);
  for (let index = 0; index < shared; index += 1) {
    const difference = a.charCodeAt(index) - b.charCodeAt(index);
    if (difference !== 0) return difference;
  }
  return a.length - b.length;
}

type LedgerKey = 'createdAt' | 'logicalClock' | 'deviceId' | 'id';

/** The first DD-10 key on which two entries differ, and their order on it (negative: a first). */
function firstDifferingLedgerKey(
  a: LedgerEntry,
  b: LedgerEntry,
): { readonly key: LedgerKey; readonly order: number } {
  if (a.createdAt !== b.createdAt) {
    return { key: 'createdAt', order: a.createdAt - b.createdAt };
  }
  if (a.logicalClock !== b.logicalClock) {
    return { key: 'logicalClock', order: a.logicalClock - b.logicalClock };
  }
  if (a.deviceId !== b.deviceId) {
    return { key: 'deviceId', order: compareCodeUnits(a.deviceId, b.deviceId) };
  }
  return { key: 'id', order: compareCodeUnits(a.id, b.id) };
}

/** An entry's DD-10 key as JSON, for failure messages. */
function ledgerKeyLabel(entry: LedgerEntry): string {
  return JSON.stringify([entry.createdAt, entry.logicalClock, entry.deviceId, entry.id]);
}

// --- Checks --------------------------------------------------------------------------------------

/** Calls `visit` with each item and the item after it. */
function forEachAdjacentPair<T extends object>(
  items: readonly T[],
  visit: (previous: T, next: T) => void,
): void {
  let previous: T | undefined;
  for (const next of items) {
    if (previous !== undefined) visit(previous, next);
    previous = next;
  }
}

/**
 * Calls `sort` and checks its contract: the input keeps its items in order, and the result is a
 * new frozen array holding the same items.
 */
function sortAndCheck<T>(
  sort: (items: readonly T[]) => readonly T[],
  input: readonly T[],
): readonly T[] {
  const inputBefore = [...input];
  const sorted = sort(input);
  expect(input).toHaveLength(inputBefore.length);
  input.forEach((item, index) => {
    expect(item, `input item ${index} stays in place`).toBe(inputBefore[index]);
  });
  expect(sorted, 'the result is a new array').not.toBe(input);
  expect(Object.isFrozen(sorted), 'the result is frozen').toBe(true);
  expect(sorted).toHaveLength(input.length);
  for (const item of input) expect(sorted).toContain(item);
  return sorted;
}

describe('Property 1: Canonical order is permutation-independent', () => {
  it('ledger entries sort alike in any order, by createdAt, logicalClock, deviceId, id', () => {
    const pairsDecidedBy: Record<LedgerKey, number> = {
      createdAt: 0,
      logicalClock: 0,
      deviceId: 0,
      id: 0,
    };
    fc.assert(
      fc.property(listAndPermutation(ledgerEntryArb), ([list, permutation]) => {
        const sorted = sortAndCheck(sortLedgerEntries, [...list]);
        // The permutation holds equal copies, as a second replica with identical contents would.
        const copies = permutation.map((entry) => Object.freeze({ ...entry }));
        expect(sortAndCheck(sortLedgerEntries, copies)).toStrictEqual(sorted);
        forEachAdjacentPair(sorted, (previous, next) => {
          const { key, order } = firstDifferingLedgerKey(previous, next);
          const label = `${ledgerKeyLabel(previous)} sorts before ${ledgerKeyLabel(next)}`;
          expect(order, label).toBeLessThan(0);
          pairsDecidedBy[key] += 1;
        });
      }),
      { numRuns: NUM_RUNS },
    );
    // Each key decided some adjacent pair, so the pools exercised every tie-breaker.
    const fewestPairs = Math.min(...Object.values(pairsDecidedBy));
    const tally = `pairs decided by key: ${JSON.stringify(pairsDecidedBy)}`;
    expect(fewestPairs, tally).toBeGreaterThan(0);
  });

  it('checkpoints sort alike in any order, by id', () => {
    fc.assert(
      fc.property(listAndPermutation(checkpointArb), ([list, permutation]) => {
        const sorted = sortAndCheck(sortCheckpoints, [...list]);
        const copies = permutation.map((checkpoint) => Object.freeze({ ...checkpoint }));
        expect(sortAndCheck(sortCheckpoints, copies)).toStrictEqual(sorted);
        forEachAdjacentPair(sorted, (previous, next) => {
          const label = `${JSON.stringify(previous.id)} sorts before ${JSON.stringify(next.id)}`;
          expect(compareCodeUnits(previous.id, next.id), label).toBeLessThan(0);
        });
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
