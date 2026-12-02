// Merge_Policy_Declaration and package entry unit tests (design C7, C12, and Testing Strategy).
//
// Requirements 20.1 to 20.4: MERGE_POLICY_DECLARATION gives the records of both synced entity types,
// and every field, the merge policy that design C7 lists. Requirements 11.3 and 31.5: the package
// entry exports the declaration, the three Conflict_Resolver functions, RevenantEngineError, and
// MockRevenantEngine as separate runtime values, so a Phase 4 engine can apply the same rules without
// the Mock_Engine. The Data_Contract types (Requirement 11.3) and Requirement 20.5 are checked at
// compile time in test/contracts.types.ts.

import { describe, expect, it } from 'vitest';

import * as core from '../src/index';
import {
  MERGE_POLICY_DECLARATION,
  MockRevenantEngine,
  RevenantEngineError,
  formatConflictReason,
  pickLwwWinner,
  resolveConflict,
} from '../src/index';
import type { CheckpointStatus, FieldEdit, MergePolicy, MergePolicyDeclaration } from '../src/index';

/**
 * The design C7 listing, field by field. The satisfies check turns a new entity type or field in the
 * Data_Contract into a type error here as well, so this expectation cannot fall behind the contract.
 */
const DESIGN_C7_DECLARATION = {
  'ledger-entry': {
    record: 'append-only',
    fields: {
      id: 'append-only',
      amount: 'append-only',
      type: 'append-only',
      note: 'append-only',
      deviceId: 'append-only',
      logicalClock: 'append-only',
      createdAt: 'append-only',
      voided: 'lww-logical-clock-audit',
      noteOverride: 'lww-logical-clock-audit',
    },
  },
  'patrol-checkpoint': {
    record: 'lww-logical-clock-audit',
    fields: {
      id: 'append-only',
      postName: 'append-only',
      status: 'lww-logical-clock-audit',
      note: 'lww-logical-clock-audit',
      deviceId: 'lww-logical-clock-audit',
      logicalClock: 'lww-logical-clock-audit',
      updatedAt: 'lww-logical-clock-audit',
    },
  },
} as const satisfies MergePolicyDeclaration;

/** The two canonical MergePolicy values, spelled exactly. */
const CANONICAL_POLICIES: readonly MergePolicy[] = ['append-only', 'lww-logical-clock-audit'];

/** The own enumerable keys of all the given objects together, sorted by UTF-16 code units. */
function keysOf(objects: readonly object[]): string[] {
  return [...new Set(objects.flatMap((object) => Object.keys(object)))].sort();
}

/** Paths of the objects in the tree under `value`, itself included, that are not frozen. */
function unfrozenPaths(value: object, path: string): string[] {
  const paths: string[] = Object.isFrozen(value) ? [] : [path];
  for (const [key, nested] of Object.entries(value)) {
    if (typeof nested === 'object' && nested !== null) paths.push(...unfrozenPaths(nested, `${path}.${key}`));
  }
  return paths;
}

describe('MERGE_POLICY_DECLARATION', () => {
  it('assigns a canonical merge policy to both entity types (Requirement 20.1)', () => {
    expect(keysOf([MERGE_POLICY_DECLARATION])).toStrictEqual(['ledger-entry', 'patrol-checkpoint']);
    expect(CANONICAL_POLICIES).toContain(MERGE_POLICY_DECLARATION['ledger-entry'].record);
    expect(CANONICAL_POLICIES).toContain(MERGE_POLICY_DECLARATION['patrol-checkpoint'].record);
  });

  it('makes Ledger_Entry records and their creation fields append-only (Requirement 20.2)', () => {
    expect(MERGE_POLICY_DECLARATION['ledger-entry']).toMatchObject({
      record: 'append-only',
      fields: {
        id: 'append-only',
        amount: 'append-only',
        type: 'append-only',
        note: 'append-only',
        deviceId: 'append-only',
        logicalClock: 'append-only',
        createdAt: 'append-only',
      },
    });
  });

  it('makes the Ledger_Entry fields voided and noteOverride lww-logical-clock-audit (Requirement 20.3)', () => {
    expect(MERGE_POLICY_DECLARATION['ledger-entry'].fields).toMatchObject({
      voided: 'lww-logical-clock-audit',
      noteOverride: 'lww-logical-clock-audit',
    });
  });

  it('makes the Patrol_Checkpoint fields status and note lww-logical-clock-audit (Requirement 20.4)', () => {
    expect(MERGE_POLICY_DECLARATION['patrol-checkpoint'].fields).toMatchObject({
      status: 'lww-logical-clock-audit',
      note: 'lww-logical-clock-audit',
    });
  });

  it('matches the design C7 listing for both entity types and every field', () => {
    expect(MERGE_POLICY_DECLARATION).toStrictEqual(DESIGN_C7_DECLARATION);
  });

  it('declares a policy for exactly the fields of the records the engine hands out', async () => {
    const engine = new MockRevenantEngine();
    const { ledgerEntries, checkpoints } = engine.getSnapshot().peers['device-a'];
    // Seeded entries have no noteOverride key until a Peer sets one, so an edited entry joins them.
    const edited = await engine.editLedgerMeta('device-a', 'seed-ledger-01', { noteOverride: 'Sewa lapak, lunas' });

    const ledgerFields = keysOf([MERGE_POLICY_DECLARATION['ledger-entry'].fields]);
    const checkpointFields = keysOf([MERGE_POLICY_DECLARATION['patrol-checkpoint'].fields]);
    expect(keysOf([...ledgerEntries, edited])).toStrictEqual(ledgerFields);
    expect(keysOf(checkpoints)).toStrictEqual(checkpointFields);
  });

  it('is deeply frozen, so no consumer can change a policy at run time', () => {
    expect(unfrozenPaths(MERGE_POLICY_DECLARATION, 'MERGE_POLICY_DECLARATION')).toStrictEqual([]);
  });
});

describe('package entry (src/index.ts)', () => {
  it('exports exactly the runtime values listed in design C12 and the Phase 4 engine (Requirement 11.3)', () => {
    // Types are erased at run time, so the namespace holds only values. The internal modules
    // (validation, ordering, seed data, replica model) stay out of the entry.
    const kinds = Object.fromEntries(Object.entries(core).map(([name, value]) => [name, typeof value]));
    expect(kinds).toStrictEqual({
      MERGE_POLICY_DECLARATION: 'object',
      MockRevenantEngine: 'function',
      RevenantEngineError: 'function',
      YjsRevenantEngine: 'function',
      formatConflictReason: 'function',
      pickLwwWinner: 'function',
      resolveConflict: 'function',
    });
  });

  it('exports each of them as a separate value (Requirements 11.3 and 31.5)', () => {
    // No export is an alias of another; in particular the rules are not the Mock_Engine class.
    const values = Object.values(core);
    expect(new Set(values).size).toBe(values.length);
  });

  it('lets code outside the Mock_Engine resolve a Conflict by the shared rules (Requirement 31.5)', () => {
    // No engine is constructed: a Phase 4 engine applies the same rules with these exports alone.
    const editA: FieldEdit<CheckpointStatus> = { peer: 'device-a', clock: 16, value: 'clear' };
    const editB: FieldEdit<CheckpointStatus> = { peer: 'device-b', clock: 16, value: 'alert' };
    expect(pickLwwWinner(editA, editB)).toStrictEqual({ winner: editB, tieBreak: true });

    const record = resolveConflict({
      entityType: 'patrol-checkpoint',
      entityId: 'post-04',
      field: 'status',
      edits: [editA, editB],
      id: 'conflict-1',
      resolvedAt: Date.UTC(2026, 9, 31, 16, 0),
    });
    expect(record).toMatchObject({
      winnerDevice: 'device-b',
      winningValue: 'alert',
      policy: MERGE_POLICY_DECLARATION['patrol-checkpoint'].fields.status,
      reason: formatConflictReason(16, 16, 'device-b'),
    });
  });

  it('exports the RevenantEngineError class that the engine and the resolver throw', async () => {
    // Apps and a Phase 4 engine recognize rejections with instanceof against this export.
    const engine = new MockRevenantEngine();
    const rejection: unknown = await engine
      .editLedgerMeta('device-a', 'ledger-device-a-99', { voided: true })
      .catch((reason: unknown) => reason);
    expect(rejection).toBeInstanceOf(RevenantEngineError);
    expect(rejection).toBeInstanceOf(Error);
    expect(rejection).toMatchObject({ name: 'RevenantEngineError', code: 'NOT_FOUND', field: 'entryId' });

    expect(() =>
      resolveConflict({
        entityType: 'ledger-entry',
        entityId: 'seed-ledger-01',
        field: 'voided',
        // Both edits come from one Peer, so they are no Conflict.
        edits: [
          { peer: 'device-a', clock: 16, value: true },
          { peer: 'device-a', clock: 17, value: false },
        ],
        id: 'conflict-1',
        resolvedAt: 0,
      }),
    ).toThrow(RevenantEngineError);
  });
});
