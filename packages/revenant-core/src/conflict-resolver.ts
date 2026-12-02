// Conflict_Resolver: last-writer-wins by logical clock, with one audit record per Conflict.
// Pure functions without engine state. The package entry exports them apart from the Mock_Engine,
// so a Phase 4 engine applies the same rule (Requirement 31.5).

import type {
  ConflictRecordOf,
  DevicePeerId,
  EditableField,
  EditableFieldValue,
  EpochMillis,
  MergePolicy,
  SyncedEntityType,
} from './contracts';
import { RevenantEngineError } from './errors';
import { MERGE_POLICY_DECLARATION } from './merge-policy';

/** One Peer's edit of one field. */
export interface FieldEdit<V> {
  /** Peer that made the edit. */
  readonly peer: DevicePeerId;
  /** The editing Peer's Logical_Clock value when it made the edit. */
  readonly clock: number;
  /** Value the edit wrote into the field. */
  readonly value: V;
}

export interface LwwOutcome<V> {
  /** The chosen edit: one of the two arguments, not a copy. */
  readonly winner: FieldEdit<V>;
  /** True when both clocks were equal and the device-b rule decided. */
  readonly tieBreak: boolean;
}

export interface ConflictInput<E extends SyncedEntityType, F extends EditableField<E>> {
  readonly entityType: E;
  readonly entityId: string;
  readonly field: F;
  /** One edit per Peer, in either order. */
  readonly edits: readonly [FieldEdit<EditableFieldValue<E, F>>, FieldEdit<EditableFieldValue<E, F>>];
  /** Id of the new record. The Mock_Engine passes `conflict-<n>`. */
  readonly id: string;
  /** Time_Source value of the Merge Ritual that found the Conflict. */
  readonly resolvedAt: EpochMillis;
}

/** The Peer whose edit wins when both clocks are equal (Requirement 29.2). */
const TIE_BREAK_PEER = 'device-b' satisfies DevicePeerId;

/**
 * Returns 1 when clock x is higher, -1 when clock y is higher, and 0 when neither is (equal clocks).
 * pickLwwWinner and formatConflictReason share it, so `tieBreak` and the "tie-break" wording agree.
 */
function compareClocks(x: number, y: number): number {
  if (x > y) return 1;
  if (x < y) return -1;
  return 0;
}

function lwwOutcome<V>(winner: FieldEdit<V>, tieBreak: boolean): LwwOutcome<V> {
  return Object.freeze({ winner, tieBreak });
}

/**
 * Higher logical clock wins; equal clocks resolve to device-b. Argument order does not matter.
 * A Peer's clock rises with every operation, so (peer, clock) identifies one edit: when both
 * arguments share peer and clock, the result is the first argument with `tieBreak` false.
 */
export function pickLwwWinner<V>(x: FieldEdit<V>, y: FieldEdit<V>): LwwOutcome<V> {
  const order = compareClocks(x.clock, y.clock);
  // Different clocks: the edit with the higher clock is the last writer (Requirement 29.1).
  if (order !== 0) return lwwOutcome(order > 0 ? x : y, false);
  // Equal clocks from the two Peers: the tie-break rule picks device-b (Requirement 29.2).
  if (x.peer !== y.peer) return lwwOutcome(x.peer === TIE_BREAK_PEER ? x : y, true);
  // Same peer and clock: one edit passed twice, so there is nothing to decide.
  return lwwOutcome(x, false);
}

/** Builds the ConflictResolutionRecord of one Conflict. */
export function resolveConflict<E extends SyncedEntityType, F extends EditableField<E>>(
  input: ConflictInput<E, F>,
): ConflictRecordOf<E, F> {
  // 1. A Conflict is one edit by each Peer with different values; anything else is rejected.
  // 2. Looking the edits up by Peer fills valueA/clockA and valueB/clockB whatever the argument order.
  const editA = input.edits.find((edit) => edit.peer === 'device-a');
  const editB = input.edits.find((edit) => edit.peer === 'device-b');
  if (editA === undefined || editB === undefined) {
    throw new RevenantEngineError('INVALID_INPUT', 'resolveConflict: edits must come from different peers.', 'edits');
  }
  if (editA.value === editB.value) {
    throw new RevenantEngineError('INVALID_INPUT', 'resolveConflict: edits must carry different values.', 'edits');
  }

  // 3. Last-writer-wins by logical clock; equal clocks pick device-b.
  const { winner } = pickLwwWinner(editA, editB);

  // 4. TypeScript cannot index the declaration with the generic `field`, so the policy is read through a
  // string-keyed view. MergePolicyDeclarationFor makes every editable field lww-logical-clock-audit, so
  // the fallback, which noUncheckedIndexedAccess requires, never applies.
  const fieldPolicies: Readonly<Record<string, MergePolicy>> = MERGE_POLICY_DECLARATION[input.entityType].fields;
  const policy = fieldPolicies[input.field] ?? 'lww-logical-clock-audit';

  // 5 and 6. The reason names both clocks and the winner; the record is frozen.
  const record: ConflictRecordOf<E, F> = {
    id: input.id,
    entityType: input.entityType,
    entityId: input.entityId,
    field: input.field,
    valueA: editA.value,
    valueB: editB.value,
    clockA: editA.clock,
    clockB: editB.clock,
    winnerDevice: winner.peer,
    winningValue: winner.value,
    policy,
    reason: formatConflictReason(editA.clock, editB.clock, winner.peer),
    resolvedAt: input.resolvedAt,
  };
  return Object.freeze(record);
}

/** The reason text of a record. It contains "tie-break" exactly when the clocks are equal (Requirement 29.5). */
export function formatConflictReason(clockA: number, clockB: number, winner: DevicePeerId): string {
  const clocks =
    `Last-writer-wins by logical clock: device-a edit at clock ${clockA}, device-b edit at clock ${clockB}.`;
  if (compareClocks(clockA, clockB) === 0) {
    return `${clocks} Equal clocks, so the tie-break rule picks ${TIE_BREAK_PEER}.`;
  }
  return `${clocks} ${winner} wins with the higher clock.`;
}
