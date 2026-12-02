// Conflict_Resolver property tests (design C8 and Testing Strategy): Properties 2 and 3.
//
// The shared generators and helpers come first, then one section per property. The first line of
// each property test is its `Feature: revenant-foundation, Property N` tag.

import fc from 'fast-check';
import { expect, test } from 'vitest';
import type {
  CheckpointStatus,
  ConflictInput,
  ConflictResolutionRecord,
  DevicePeerId,
  EditableField,
  EditableFieldValue,
  FieldEdit,
  MergePolicy,
  SyncedEntityType,
} from '../src/index';
import { MERGE_POLICY_DECLARATION, pickLwwWinner, resolveConflict } from '../src/index';

// ---------------------------------------------------------------------------
// Shared generators and helpers (Properties 2 and 3)
// ---------------------------------------------------------------------------

/** A Conflict input of any (entity type, editable field) pair; the edit values have that field's type. */
type AnyConflictInput = {
  [E in SyncedEntityType]: { [F in EditableField<E>]: ConflictInput<E, F> }[EditableField<E>];
}[SyncedEntityType];

/** Logical clocks: non-negative safe integers, mostly small so that counterexamples stay readable. */
const clockArb: fc.Arbitrary<number> = fc.oneof(fc.nat({ max: 40 }), fc.maxSafeNat());

/** Clock pairs. Half are equal, so the tie-break rule is exercised as often as the higher-clock rule. */
const clockPairArb: fc.Arbitrary<[number, number]> = fc.oneof(
  clockArb.map((clock): [number, number] => [clock, clock]),
  fc.tuple(clockArb, clockArb),
);

/** Two values that differ under `===`, as the two edits of a Conflict do. */
function distinctPair<V>(value: fc.Arbitrary<V>): fc.Arbitrary<[V, V]> {
  return fc.tuple(value, value).filter(([x, y]) => x !== y);
}

/**
 * Valid Conflict inputs of one (entity type, field) pair: one edit per Peer with different values,
 * any clocks, ids, and resolution time, and the two edits in either argument order.
 */
function conflictInputArb<E extends SyncedEntityType, F extends EditableField<E>>(
  entityType: E,
  field: F,
  value: fc.Arbitrary<EditableFieldValue<E, F>>,
): fc.Arbitrary<ConflictInput<E, F>> {
  return fc
    .record({
      entityId: fc.string(),
      id: fc.string(),
      resolvedAt: fc.maxSafeNat(),
      values: distinctPair(value),
      clocks: clockPairArb,
      deviceAFirst: fc.boolean(),
    })
    .map(({ entityId, id, resolvedAt, values, clocks, deviceAFirst }): ConflictInput<E, F> => {
      const editA: FieldEdit<EditableFieldValue<E, F>> = { peer: 'device-a', clock: clocks[0], value: values[0] };
      const editB: FieldEdit<EditableFieldValue<E, F>> = { peer: 'device-b', clock: clocks[1], value: values[1] };
      const edits: ConflictInput<E, F>['edits'] = deviceAFirst ? [editA, editB] : [editB, editA];
      return { entityType, entityId, field, edits, id, resolvedAt };
    });
}

/** Valid Conflict inputs over all four editable fields, with values of each field's own type. */
const anyConflictInputArb: fc.Arbitrary<AnyConflictInput> = fc.oneof(
  conflictInputArb('ledger-entry', 'voided', fc.boolean()),
  conflictInputArb('ledger-entry', 'noteOverride', fc.string()),
  conflictInputArb('patrol-checkpoint', 'status', fc.constantFrom<CheckpointStatus>('unvisited', 'clear', 'alert')),
  conflictInputArb('patrol-checkpoint', 'note', fc.string()),
);

/** Calls resolveConflict with the input narrowed to its (entity type, field) pair, so every call is fully typed. */
function resolveAnyConflict(input: AnyConflictInput): ConflictResolutionRecord {
  if (input.entityType === 'ledger-entry') {
    return input.field === 'voided' ? resolveConflict(input) : resolveConflict(input);
  }
  return input.field === 'status' ? resolveConflict(input) : resolveConflict(input);
}

/** The edit of the given Peer. Every generated input holds exactly one edit per Peer. */
function editOf(input: AnyConflictInput, peer: DevicePeerId): FieldEdit<unknown> {
  const [first, second] = input.edits;
  return first.peer === peer ? first : second;
}

// ---------------------------------------------------------------------------
// Property 2: Conflict records follow last-writer-wins by logical clock
// ---------------------------------------------------------------------------

/** The policy MERGE_POLICY_DECLARATION gives the input's field, read through a string-keyed view of `fields`. */
function declaredPolicy(input: AnyConflictInput): MergePolicy | undefined {
  const fieldPolicies: Readonly<Record<string, MergePolicy>> = MERGE_POLICY_DECLARATION[input.entityType].fields;
  return fieldPolicies[input.field];
}

/** The reason text of the design C8 templates, spelled out here instead of calling formatConflictReason. */
function expectedReason(clockA: number, clockB: number, winner: DevicePeerId): string {
  const clocks =
    `Last-writer-wins by logical clock: device-a edit at clock ${clockA}, device-b edit at clock ${clockB}.`;
  return clockA === clockB
    ? `${clocks} Equal clocks, so the tie-break rule picks device-b.`
    : `${clocks} ${winner} wins with the higher clock.`;
}

test('Property 2: conflict records follow last-writer-wins by logical clock', () => {
  // Feature: revenant-foundation, Property 2: Conflict records follow last-writer-wins by logical clock
  // **Validates: Requirements 29.1, 29.2, 29.4, 29.5**
  fc.assert(
    fc.property(anyConflictInputArb, (input) => {
      const editA = editOf(input, 'device-a');
      const editB = editOf(input, 'device-b');
      // Requirements 29.1 and 29.2: the higher clock wins, and equal clocks pick device-b.
      const winner: DevicePeerId = editA.clock > editB.clock ? 'device-a' : 'device-b';
      const winningEdit = winner === 'device-a' ? editA : editB;

      const record = resolveAnyConflict(input);

      // Requirement 29.4: each record field comes from its source, and the record has no other fields.
      expect(record).toStrictEqual({
        id: input.id,
        entityType: input.entityType,
        entityId: input.entityId,
        field: input.field,
        valueA: editA.value,
        valueB: editB.value,
        clockA: editA.clock,
        clockB: editB.clock,
        winnerDevice: winner,
        winningValue: winningEdit.value,
        policy: declaredPolicy(input),
        reason: expectedReason(editA.clock, editB.clock, winner),
        resolvedAt: input.resolvedAt,
      });

      // Requirement 29.5: the reason states both clocks and the winner, and says "tie-break" exactly
      // when the clocks are equal. The lookahead stops "clock 1" from matching inside "clock 15".
      expect(record.reason).toMatch(new RegExp(`clock ${editA.clock}(?!\\d)`));
      expect(record.reason).toMatch(new RegExp(`clock ${editB.clock}(?!\\d)`));
      expect(record.reason).toContain(winner);
      expect(record.reason.includes('tie-break')).toBe(editA.clock === editB.clock);
    }),
    { numRuns: 300 },
  );
});

// ---------------------------------------------------------------------------
// Property 3: Conflict resolution is independent of argument order
// ---------------------------------------------------------------------------

/** The same input with its two edits, the same objects, in the other argument order. */
function swapEdits<E extends SyncedEntityType, F extends EditableField<E>>(
  input: ConflictInput<E, F>,
): ConflictInput<E, F> {
  const [first, second] = input.edits;
  return { ...input, edits: [second, first] };
}

/** Calls swapEdits with the input narrowed to its (entity type, field) pair, as resolveAnyConflict does. */
function swapAnyEdits(input: AnyConflictInput): AnyConflictInput {
  if (input.entityType === 'ledger-entry') {
    return input.field === 'voided' ? swapEdits(input) : swapEdits(input);
  }
  return input.field === 'status' ? swapEdits(input) : swapEdits(input);
}

/** Values the pickLwwWinner edits carry. The rule decides by clock and Peer only. */
type EditValue = boolean | string;

/** Field values from a small pool, so that the two edits of a pair often carry equal values. */
const editValueArb = fc.constantFrom<EditValue>(true, false, '', 'clear', 'alert');

const peerArb = fc.constantFrom<DevicePeerId>('device-a', 'device-b');

/**
 * Two edits that differ in Peer or in clock, with any values: equal and different values, both
 * Peers at equal or different clocks, and one Peer at two different clocks. A pair that shares
 * Peer and clock is left out. The engine never produces one, because a Peer's clock rises with
 * every operation, and a rule that ignores values cannot tell its two edits apart.
 */
const editPairArb: fc.Arbitrary<[FieldEdit<EditValue>, FieldEdit<EditValue>]> = fc
  .record({
    peers: fc.tuple(peerArb, peerArb),
    clocks: clockPairArb,
    values: fc.tuple(editValueArb, editValueArb),
  })
  .filter(({ peers, clocks }) => peers[0] !== peers[1] || clocks[0] !== clocks[1])
  .map(({ peers, clocks, values }): [FieldEdit<EditValue>, FieldEdit<EditValue>] => [
    { peer: peers[0], clock: clocks[0], value: values[0] },
    { peer: peers[1], clock: clocks[1], value: values[1] },
  ]);

test('Property 3: conflict resolution is independent of argument order', () => {
  // Feature: revenant-foundation, Property 3: Conflict resolution is independent of argument order
  // **Validates: Requirements 29.10**

  // resolveConflict: the input with its two edits swapped gives a deep-equal record, so the winning
  // value and every other record field are the same in both orders.
  fc.assert(
    fc.property(anyConflictInputArb, (input) => {
      const swapped = swapAnyEdits(input);
      // The swap reversed the edits, so every run compares the two argument orders.
      expect(swapped.edits[0]).toBe(input.edits[1]);
      expect(swapped.edits[1]).toBe(input.edits[0]);

      expect(resolveAnyConflict(swapped)).toStrictEqual(resolveAnyConflict(input));
    }),
    { numRuns: 300 },
  );

  // pickLwwWinner: both argument orders pick the same one of the two edit objects and report the
  // same tieBreak.
  const pairsSeen = {
    equalClocksAcrossPeers: 0,
    differentClocksAcrossPeers: 0,
    differentClocksOfOnePeer: 0,
  };
  fc.assert(
    fc.property(editPairArb, ([x, y]) => {
      const forward = pickLwwWinner(x, y);
      const backward = pickLwwWinner(y, x);
      expect([x, y]).toContain(forward.winner);
      expect(backward.winner).toBe(forward.winner);
      expect(backward.tieBreak).toBe(forward.tieBreak);

      if (x.peer === y.peer) pairsSeen.differentClocksOfOnePeer += 1;
      else if (x.clock === y.clock) pairsSeen.equalClocksAcrossPeers += 1;
      else pairsSeen.differentClocksAcrossPeers += 1;
    }),
    { numRuns: 300 },
  );
  // Each kind of pair occurred, so both the device-b tie-break and the higher-clock rule were run.
  const tally = `pairs seen: ${JSON.stringify(pairsSeen)}`;
  expect(Math.min(...Object.values(pairsSeen)), tally).toBeGreaterThan(0);
});
