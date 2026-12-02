// Feature: revenant-foundation — contract type-level tests.
//
// This file is compiled by the Type_Check (`npx tsc --noEmit`) and never run by Vitest:
// vitest.config.ts only includes `test/**/*.test.ts`. It asserts the shape of the Data_Contract
// so a wrong union, key set, field type, or engine signature fails the Type_Check. Every
// `@ts-expect-error` line must produce exactly one error today; an unused directive is itself a
// Type_Check error, which is how a regression is caught.
//
// All contract types import from `../src/index` (Requirement 11.3), the package entry. Sections 6
// and 7 also import the MERGE_POLICY_DECLARATION and MockRevenantEngine values from there; the file
// is never executed, so those value imports only feed the Type_Check and no engine is constructed.
//
// Sections:
//   0. Assertion helpers
//   1. Exact unions (15.1–15.4, 18.2)
//   2. Exact key sets and field types (16.1–16.3, 17.1, 17.2, 18.1, 18.4)
//   3. Patch and input shapes: extra keys rejected (16.5, 16.6, 17.4)
//   4. ConflictResolutionRecord discrimination (18.1, 18.3)
//   5. RevenantEngine members, returns, and parameters (19.1–19.7)
//   6. Merge policy declaration covers every entity type and field (20.5)
//   7. MockRevenantEngine implements RevenantEngine (31.1)

import type {
  CheckpointPatch,
  CheckpointStatus,
  ConflictRecordOf,
  ConflictResolutionRecord,
  ConnectionSoulState,
  DevicePeerId,
  EditableFieldMap,
  EngineListener,
  EngineSnapshot,
  LedgerEntry,
  LedgerEntryType,
  LedgerMetaPatch,
  MergePolicy,
  MergePolicyDeclaration,
  MergePolicyDeclarationFor,
  MergeRitualSummary,
  MockEngineConfig,
  NewLedgerEntryInput,
  PatrolCheckpoint,
  PeerSnapshot,
  RevenantEngine,
  SyncedEntityMap,
  SyncedEntityType,
  Unsubscribe,
} from '../src/index';
import { MERGE_POLICY_DECLARATION, MockRevenantEngine } from '../src/index';

// ---------------------------------------------------------------------------
// 0. Assertion helpers
// ---------------------------------------------------------------------------

/** Exact, invariant type equality: true only when A and B are mutually identical. */
type Equals<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/** Compiles only when the argument is `true`; `Expect<false>` is a Type_Check error. */
type Expect<T extends true> = T;

/** The set of keys that are optional on T (declared with `?`). */
type OptionalKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? K : never }[keyof T];

// ---------------------------------------------------------------------------
// 1. Exact unions (Requirements 15.1–15.4, 18.2)
// ---------------------------------------------------------------------------

export type _Union_ConnectionSoulState = Expect<
  Equals<ConnectionSoulState, 'alive' | 'undead' | 'resurrecting'>
>;
export type _Union_DevicePeerId = Expect<Equals<DevicePeerId, 'device-a' | 'device-b'>>;
export type _Union_MergePolicy = Expect<
  Equals<MergePolicy, 'append-only' | 'lww-logical-clock-audit'>
>;
export type _Union_CheckpointStatus = Expect<
  Equals<CheckpointStatus, 'unvisited' | 'clear' | 'alert'>
>;
export type _Union_LedgerEntryType = Expect<Equals<LedgerEntryType, 'sale' | 'expense'>>;
// entityType is exactly the two synced entity keys (18.2).
export type _Union_SyncedEntityType = Expect<
  Equals<SyncedEntityType, 'ledger-entry' | 'patrol-checkpoint'>
>;
export type _Union_RecordEntityType = Expect<
  Equals<ConflictResolutionRecord['entityType'], 'ledger-entry' | 'patrol-checkpoint'>
>;

// ---------------------------------------------------------------------------
// 2. Exact key sets and field types (Requirements 16.1–16.3, 17.1, 17.2, 18.1, 18.4)
// ---------------------------------------------------------------------------

// LedgerEntry: exact keys, field types, and the single optional field (16.1–16.3).
export type _Keys_LedgerEntry = Expect<
  Equals<
    keyof LedgerEntry,
    'id' | 'amount' | 'type' | 'note' | 'deviceId' | 'logicalClock' | 'createdAt' | 'voided' | 'noteOverride'
  >
>;
export type _Field_LedgerEntry_id = Expect<Equals<LedgerEntry['id'], string>>;
export type _Field_LedgerEntry_type = Expect<Equals<LedgerEntry['type'], 'sale' | 'expense'>>;
export type _Field_LedgerEntry_deviceId = Expect<Equals<LedgerEntry['deviceId'], DevicePeerId>>;
export type _Field_LedgerEntry_amount = Expect<Equals<LedgerEntry['amount'], number>>;
export type _Field_LedgerEntry_logicalClock = Expect<Equals<LedgerEntry['logicalClock'], number>>;
export type _Field_LedgerEntry_voided = Expect<Equals<LedgerEntry['voided'], boolean>>;
export type _Field_LedgerEntry_noteOverride = Expect<
  Equals<LedgerEntry['noteOverride'], string | undefined>
>;
// `noteOverride` is the only optional field; `voided` and the rest are required (16.3).
export type _Optional_LedgerEntry = Expect<Equals<OptionalKeys<LedgerEntry>, 'noteOverride'>>;

// PatrolCheckpoint: exact keys and field types, no optional fields (17.1, 17.2).
export type _Keys_PatrolCheckpoint = Expect<
  Equals<
    keyof PatrolCheckpoint,
    'id' | 'postName' | 'status' | 'note' | 'deviceId' | 'logicalClock' | 'updatedAt'
  >
>;
export type _Field_PatrolCheckpoint_status = Expect<
  Equals<PatrolCheckpoint['status'], CheckpointStatus>
>;
export type _Field_PatrolCheckpoint_deviceId = Expect<
  Equals<PatrolCheckpoint['deviceId'], DevicePeerId>
>;
export type _Field_PatrolCheckpoint_logicalClock = Expect<
  Equals<PatrolCheckpoint['logicalClock'], number>
>;
export type _Optional_PatrolCheckpoint = Expect<Equals<OptionalKeys<PatrolCheckpoint>, never>>;

// ConflictResolutionRecord: every member carries the 13 fields, with the shared field types (18.1, 18.4).
export type _Keys_ConflictRecord = Expect<
  Equals<
    keyof ConflictResolutionRecord,
    | 'id'
    | 'entityType'
    | 'entityId'
    | 'field'
    | 'valueA'
    | 'valueB'
    | 'clockA'
    | 'clockB'
    | 'winnerDevice'
    | 'winningValue'
    | 'policy'
    | 'reason'
    | 'resolvedAt'
  >
>;
export type _Field_ConflictRecord_winnerDevice = Expect<
  Equals<ConflictResolutionRecord['winnerDevice'], DevicePeerId>
>;
export type _Field_ConflictRecord_policy = Expect<
  Equals<ConflictResolutionRecord['policy'], MergePolicy>
>;
export type _Field_ConflictRecord_clockA = Expect<Equals<ConflictResolutionRecord['clockA'], number>>;
export type _Field_ConflictRecord_clockB = Expect<Equals<ConflictResolutionRecord['clockB'], number>>;
export type _Field_ConflictRecord_resolvedAt = Expect<
  Equals<ConflictResolutionRecord['resolvedAt'], number>
>;

// Each member keeps the full 13-field key set (18.1).
type LedgerConflictMembers = Extract<ConflictResolutionRecord, { entityType: 'ledger-entry' }>;
type CheckpointConflictMembers = Extract<ConflictResolutionRecord, { entityType: 'patrol-checkpoint' }>;
export type _Keys_LedgerConflictMember = Expect<
  Equals<keyof LedgerConflictMembers, keyof ConflictResolutionRecord>
>;
export type _Keys_CheckpointConflictMember = Expect<
  Equals<keyof CheckpointConflictMembers, keyof ConflictResolutionRecord>
>;

// ---------------------------------------------------------------------------
// 3. Patch and input shapes: extra keys rejected (Requirements 16.5, 16.6, 17.4)
// ---------------------------------------------------------------------------

// NewLedgerEntryInput accepts only amount, type, note (16.5).
export type _Keys_NewLedgerEntryInput = Expect<
  Equals<keyof NewLedgerEntryInput, 'amount' | 'type' | 'note'>
>;
export const _newInputValid: NewLedgerEntryInput = { amount: 15000, type: 'sale', note: 'malam' };
// @ts-expect-error — `voided` is not part of the appendLedgerEntry input.
export const _newInputExtra: NewLedgerEntryInput = { amount: 1, type: 'sale', note: 'x', voided: true };

// LedgerMetaPatch accepts only optional voided and noteOverride (16.6).
export type _Keys_LedgerMetaPatch = Expect<Equals<keyof LedgerMetaPatch, 'voided' | 'noteOverride'>>;
export const _ledgerPatchValid: LedgerMetaPatch = { voided: true, noteOverride: 'corrected' };
export const _ledgerPatchEmpty: LedgerMetaPatch = {};
// @ts-expect-error — `amount` is append-only, not part of LedgerMetaPatch.
export const _ledgerPatchAmount: LedgerMetaPatch = { amount: 1 };
// @ts-expect-error — `note` is append-only; corrections use `noteOverride`.
export const _ledgerPatchNote: LedgerMetaPatch = { note: 'x' };
// @ts-expect-error — `id` is not editable.
export const _ledgerPatchId: LedgerMetaPatch = { id: 'x' };

// CheckpointPatch accepts only optional status and note (17.4).
export type _Keys_CheckpointPatch = Expect<Equals<keyof CheckpointPatch, 'status' | 'note'>>;
export const _checkpointPatchValid: CheckpointPatch = { status: 'clear', note: 'ok' };
// @ts-expect-error — `postName` is append-only, not part of CheckpointPatch.
export const _checkpointPatchPostName: CheckpointPatch = { postName: 'x' };
// @ts-expect-error — `deviceId` is engine-managed, not part of CheckpointPatch.
export const _checkpointPatchDeviceId: CheckpointPatch = { deviceId: 'device-a' };

// ---------------------------------------------------------------------------
// 4. ConflictResolutionRecord discrimination (Requirements 18.1, 18.3)
// ---------------------------------------------------------------------------

// @ts-expect-error — `status` is not an editable field of `ledger-entry`.
export type _LedgerStatusRecord = ConflictRecordOf<'ledger-entry', 'status'>;

// A well-formed `status` conflict record carries CheckpointStatus values.
export const _statusRecordValid: ConflictRecordOf<'patrol-checkpoint', 'status'> = {
  id: 'conflict-1',
  entityType: 'patrol-checkpoint',
  entityId: 'post-1',
  field: 'status',
  valueA: 'alert',
  valueB: 'clear',
  clockA: 1,
  clockB: 2,
  winnerDevice: 'device-b',
  winningValue: 'clear',
  policy: 'lww-logical-clock-audit',
  reason: 'tie-break',
  resolvedAt: 0,
};
// @ts-expect-error — a `status` conflict carries a CheckpointStatus, not a boolean.
export const _statusRecordValueABoolean: ConflictRecordOf<'patrol-checkpoint', 'status'>['valueA'] = true;

// Narrowing on `entityType` alone leaves `field` exactly that entity's editable fields.
export type _Narrow_Ledger_fields = Expect<
  Equals<LedgerConflictMembers['field'], 'voided' | 'noteOverride'>
>;
export type _Narrow_Checkpoint_fields = Expect<
  Equals<CheckpointConflictMembers['field'], 'status' | 'note'>
>;

// Narrowing on `entityType` and `field` yields the exact value type for the field (18.3).
type LedgerVoidedRecord = Extract<
  ConflictResolutionRecord,
  { entityType: 'ledger-entry'; field: 'voided' }
>;
export type _Narrow_Ledger_voided_valueA = Expect<Equals<LedgerVoidedRecord['valueA'], boolean>>;
export type _Narrow_Ledger_voided_valueB = Expect<Equals<LedgerVoidedRecord['valueB'], boolean>>;
export type _Narrow_Ledger_voided_winning = Expect<
  Equals<LedgerVoidedRecord['winningValue'], boolean>
>;

type LedgerNoteRecord = Extract<
  ConflictResolutionRecord,
  { entityType: 'ledger-entry'; field: 'noteOverride' }
>;
export type _Narrow_Ledger_note_valueA = Expect<Equals<LedgerNoteRecord['valueA'], string>>;

type CheckpointStatusRecord = Extract<
  ConflictResolutionRecord,
  { entityType: 'patrol-checkpoint'; field: 'status' }
>;
export type _Narrow_Checkpoint_status_valueA = Expect<
  Equals<CheckpointStatusRecord['valueA'], CheckpointStatus>
>;
export type _Narrow_Checkpoint_status_winning = Expect<
  Equals<CheckpointStatusRecord['winningValue'], CheckpointStatus>
>;

type CheckpointNoteRecord = Extract<
  ConflictResolutionRecord,
  { entityType: 'patrol-checkpoint'; field: 'note' }
>;
export type _Narrow_Checkpoint_note_valueA = Expect<Equals<CheckpointNoteRecord['valueA'], string>>;

// ---------------------------------------------------------------------------
// 5. RevenantEngine members, returns, and parameters (Requirements 19.1–19.7)
// ---------------------------------------------------------------------------

// Exactly the 11 declared members (19.1).
export type _Keys_RevenantEngine = Expect<
  Equals<
    keyof RevenantEngine,
    | 'subscribe'
    | 'getSnapshot'
    | 'severSignal'
    | 'restoreSignal'
    | 'triggerMergeRitual'
    | 'appendLedgerEntry'
    | 'editLedgerMeta'
    | 'updateCheckpoint'
    | 'getPendingOpsCount'
    | 'getConflictAuditLog'
    | 'resetSampleData'
  >
>;

// subscribe registers a listener and returns an unsubscribe `() => void` (19.2).
export type _Type_EngineListener = Expect<Equals<EngineListener, () => void>>;
export type _Type_Unsubscribe = Expect<Equals<Unsubscribe, () => void>>;
export type _Param_subscribe = Expect<
  Equals<Parameters<RevenantEngine['subscribe']>[0], EngineListener>
>;
export type _Return_subscribe = Expect<Equals<ReturnType<RevenantEngine['subscribe']>, () => void>>;

// getSnapshot, getPendingOpsCount, getConflictAuditLog are synchronous (non-Promise) (19.3).
export type _Return_getSnapshot = Expect<
  Equals<ReturnType<RevenantEngine['getSnapshot']>, EngineSnapshot>
>;
export type _Return_getPendingOpsCount = Expect<
  Equals<ReturnType<RevenantEngine['getPendingOpsCount']>, number>
>;
export type _Return_getConflictAuditLog = Expect<
  Equals<ReturnType<RevenantEngine['getConflictAuditLog']>, readonly ConflictResolutionRecord[]>
>;

// Every Command_Method returns a Promise (19.4).
export type _Return_severSignal = Expect<
  Equals<ReturnType<RevenantEngine['severSignal']>, Promise<void>>
>;
export type _Return_restoreSignal = Expect<
  Equals<ReturnType<RevenantEngine['restoreSignal']>, Promise<void>>
>;
export type _Return_triggerMergeRitual = Expect<
  Equals<ReturnType<RevenantEngine['triggerMergeRitual']>, Promise<MergeRitualSummary>>
>;
export type _Return_appendLedgerEntry = Expect<
  Equals<ReturnType<RevenantEngine['appendLedgerEntry']>, Promise<LedgerEntry>>
>;
export type _Return_editLedgerMeta = Expect<
  Equals<ReturnType<RevenantEngine['editLedgerMeta']>, Promise<LedgerEntry>>
>;
export type _Return_updateCheckpoint = Expect<
  Equals<ReturnType<RevenantEngine['updateCheckpoint']>, Promise<PatrolCheckpoint>>
>;
export type _Return_resetSampleData = Expect<
  Equals<ReturnType<RevenantEngine['resetSampleData']>, Promise<void>>
>;

// Every `peer` parameter is DevicePeerId (19.5).
export type _Param_severSignal_peer = Expect<
  Equals<Parameters<RevenantEngine['severSignal']>[0], DevicePeerId>
>;
export type _Param_restoreSignal_peer = Expect<
  Equals<Parameters<RevenantEngine['restoreSignal']>[0], DevicePeerId>
>;
export type _Param_appendLedgerEntry_peer = Expect<
  Equals<Parameters<RevenantEngine['appendLedgerEntry']>[0], DevicePeerId>
>;
export type _Param_editLedgerMeta_peer = Expect<
  Equals<Parameters<RevenantEngine['editLedgerMeta']>[0], DevicePeerId>
>;
export type _Param_updateCheckpoint_peer = Expect<
  Equals<Parameters<RevenantEngine['updateCheckpoint']>[0], DevicePeerId>
>;
export type _Param_getPendingOpsCount_peer = Expect<
  Equals<Parameters<RevenantEngine['getPendingOpsCount']>[0], DevicePeerId>
>;

// Remaining command parameters carry the contract input and patch types (16.5, 16.6, 17.4 at call site).
export type _Param_appendLedgerEntry_input = Expect<
  Equals<Parameters<RevenantEngine['appendLedgerEntry']>[1], NewLedgerEntryInput>
>;
export type _Param_editLedgerMeta_entryId = Expect<
  Equals<Parameters<RevenantEngine['editLedgerMeta']>[1], string>
>;
export type _Param_editLedgerMeta_patch = Expect<
  Equals<Parameters<RevenantEngine['editLedgerMeta']>[2], LedgerMetaPatch>
>;
export type _Param_updateCheckpoint_postId = Expect<
  Equals<Parameters<RevenantEngine['updateCheckpoint']>[1], string>
>;
export type _Param_updateCheckpoint_patch = Expect<
  Equals<Parameters<RevenantEngine['updateCheckpoint']>[2], CheckpointPatch>
>;

// EngineSnapshot carries both Peers' per-replica state, the audit log, and the ritual flag (19.6, 19.7).
export type _Keys_EngineSnapshot = Expect<
  Equals<keyof EngineSnapshot, 'peers' | 'conflictAuditLog' | 'mergeRitualInProgress'>
>;
export type _Field_EngineSnapshot_peerKeys = Expect<
  Equals<keyof EngineSnapshot['peers'], DevicePeerId>
>;
export type _Field_EngineSnapshot_peerValue = Expect<
  Equals<EngineSnapshot['peers']['device-a'], PeerSnapshot>
>;
export type _Field_EngineSnapshot_auditLog = Expect<
  Equals<EngineSnapshot['conflictAuditLog'], readonly ConflictResolutionRecord[]>
>;
export type _Field_EngineSnapshot_flag = Expect<
  Equals<EngineSnapshot['mergeRitualInProgress'], boolean>
>;

export type _Keys_PeerSnapshot = Expect<
  Equals<
    keyof PeerSnapshot,
    'peer' | 'soulState' | 'ledgerEntries' | 'checkpoints' | 'pendingOpsCount' | 'logicalClock'
  >
>;
export type _Field_PeerSnapshot_peer = Expect<Equals<PeerSnapshot['peer'], DevicePeerId>>;
export type _Field_PeerSnapshot_soulState = Expect<
  Equals<PeerSnapshot['soulState'], ConnectionSoulState>
>;
export type _Field_PeerSnapshot_ledgerEntries = Expect<
  Equals<PeerSnapshot['ledgerEntries'], readonly LedgerEntry[]>
>;
export type _Field_PeerSnapshot_checkpoints = Expect<
  Equals<PeerSnapshot['checkpoints'], readonly PatrolCheckpoint[]>
>;
export type _Field_PeerSnapshot_pendingOpsCount = Expect<
  Equals<PeerSnapshot['pendingOpsCount'], number>
>;
export type _Field_PeerSnapshot_logicalClock = Expect<Equals<PeerSnapshot['logicalClock'], number>>;

export type _Keys_MergeRitualSummary = Expect<
  Equals<keyof MergeRitualSummary, 'mergedOpsCount' | 'conflicts'>
>;
export type _Field_MergeRitualSummary_counts = Expect<
  Equals<keyof MergeRitualSummary['mergedOpsCount'], DevicePeerId>
>;
export type _Field_MergeRitualSummary_conflicts = Expect<
  Equals<MergeRitualSummary['conflicts'], readonly ConflictResolutionRecord[]>
>;

// ---------------------------------------------------------------------------
// 6. Merge policy declaration covers every entity type and field (Requirement 20.5)
// ---------------------------------------------------------------------------

// merge-policy.ts checks MERGE_POLICY_DECLARATION with `satisfies MergePolicyDeclaration`, which is
// MergePolicyDeclarationFor over the real SyncedEntityMap and EditableFieldMap (asserted first).
// That mapped type needs a policy for every entity type and every field; `-?` makes optional
// fields such as `noteOverride` required too. Each case below extends the real registries by one
// addition, as a developer growing the Data_Contract would, and the unchanged declaration must
// then fail to type-check.
export type _Type_MergePolicyDeclaration = Expect<
  Equals<MergePolicyDeclaration, MergePolicyDeclarationFor<SyncedEntityMap, EditableFieldMap>>
>;

// Positive control: the declaration covers the current registries.
export const _policyDeclarationValid: MergePolicyDeclarationFor<SyncedEntityMap, EditableFieldMap> =
  MERGE_POLICY_DECLARATION;

// A new editable LedgerEntry field, `category`, with no policy.
interface LedgerEntryWithCategory extends LedgerEntry {
  readonly category: string;
}
interface RegistryWithLedgerCategory extends SyncedEntityMap {
  'ledger-entry': LedgerEntryWithCategory;
}
type EditableWithLedgerCategory = Omit<EditableFieldMap, 'ledger-entry'> & {
  'ledger-entry': EditableFieldMap['ledger-entry'] | 'category';
};
// The type arguments meet MergePolicyDeclarationFor's constraints here, outside any directive.
type DeclarationWithLedgerCategory = MergePolicyDeclarationFor<
  RegistryWithLedgerCategory,
  EditableWithLedgerCategory
>;
// Control: the declaration plus a `category` policy is accepted, so the error below comes from the
// missing policy alone.
export const _policyDeclarationNewFieldCovered: DeclarationWithLedgerCategory = {
  ...MERGE_POLICY_DECLARATION,
  'ledger-entry': {
    ...MERGE_POLICY_DECLARATION['ledger-entry'],
    fields: {
      ...MERGE_POLICY_DECLARATION['ledger-entry'].fields,
      category: 'lww-logical-clock-audit',
    },
  },
};
// @ts-expect-error — the new editable field `category` has no policy in `fields`.
export const _policyDeclarationNewField: DeclarationWithLedgerCategory = MERGE_POLICY_DECLARATION;

// A new entity type, `shift-handover`, with no policy.
interface ShiftHandover {
  readonly id: string;
  readonly note: string;
}
interface RegistryWithShiftHandover extends SyncedEntityMap {
  'shift-handover': ShiftHandover;
}
type EditableWithShiftHandover = EditableFieldMap & { 'shift-handover': 'note' };
// The type arguments meet MergePolicyDeclarationFor's constraints here, outside any directive.
type DeclarationWithShiftHandover = MergePolicyDeclarationFor<
  RegistryWithShiftHandover,
  EditableWithShiftHandover
>;
// Control: the declaration plus a `shift-handover` entry is accepted, so the error below comes
// from the missing entry alone.
export const _policyDeclarationNewEntityCovered: DeclarationWithShiftHandover = {
  ...MERGE_POLICY_DECLARATION,
  'shift-handover': {
    record: 'append-only',
    fields: { id: 'append-only', note: 'lww-logical-clock-audit' },
  },
};
// @ts-expect-error — the new entity type `shift-handover` has no entry in the declaration.
export const _policyDeclarationNewEntity: DeclarationWithShiftHandover = MERGE_POLICY_DECLARATION;

// ---------------------------------------------------------------------------
// 7. MockRevenantEngine implements RevenantEngine (Requirement 31.1)
// ---------------------------------------------------------------------------

// src/mock-engine.ts declares `class MockRevenantEngine implements RevenantEngine`, so that class
// declaration fails the Type_Check as soon as the class stops satisfying the interface. The clause
// adds nothing to the class's type, and types compare by structure, so no check in this file can
// see the clause itself. The checks below confirm, through the package entry, what it guarantees.

// The declaration each app's Engine_Composition_Module makes compiles with no constructor argument.
export const engine: RevenantEngine = new MockRevenantEngine();

// The constructor takes one optional MockEngineConfig argument and nothing else.
export type _Param_MockRevenantEngine_constructor = Expect<
  Equals<ConstructorParameters<typeof MockRevenantEngine>, [config?: MockEngineConfig]>
>;

// Every RevenantEngine member exists on the class with exactly the interface's type. `implements`
// and the assignment above test assignability only. That accepts a member with a narrower return
// type or an extra optional parameter and, because method parameters are bivariant, a member with a
// narrower parameter, such as `severSignal(peer: 'device-a')`. Type identity accepts none of these,
// and a missing member fails Pick's `keyof MockRevenantEngine` constraint.
export type _Members_MockRevenantEngine = Expect<
  Equals<Pick<MockRevenantEngine, keyof RevenantEngine>, RevenantEngine>
>;
