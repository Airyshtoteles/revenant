// Data_Contract: UI-facing types and the RevenantEngine interface. Types only.

export type ConnectionSoulState = 'alive' | 'undead' | 'resurrecting';
export type DevicePeerId = 'device-a' | 'device-b';
export type MergePolicy = 'append-only' | 'lww-logical-clock-audit';
export type CheckpointStatus = 'unvisited' | 'clear' | 'alert';
export type LedgerEntryType = 'sale' | 'expense';

/** Unix epoch milliseconds (UTC) taken from the engine's Time_Source. */
export type EpochMillis = number;

export interface LedgerEntry {
  /** Unique across both replicas. */
  readonly id: string;
  /** Positive whole number of Indonesian Rupiah (IDR). The sign comes from `type`. */
  readonly amount: number;
  readonly type: LedgerEntryType;
  /** Note written at creation. Never changes; corrections go to `noteOverride`. */
  readonly note: string;
  /** Peer that created the entry. */
  readonly deviceId: DevicePeerId;
  /** The creating Peer's Logical_Clock value at creation. */
  readonly logicalClock: number;
  readonly createdAt: EpochMillis;
  /** Editable (lww-logical-clock-audit). */
  readonly voided: boolean;
  /** Editable (lww-logical-clock-audit). Absent until a Peer sets it. */
  readonly noteOverride?: string;
}

export interface PatrolCheckpoint {
  readonly id: string;
  readonly postName: string;
  /** Editable (lww-logical-clock-audit). */
  readonly status: CheckpointStatus;
  /** Editable (lww-logical-clock-audit). */
  readonly note: string;
  /** Peer of the latest applied edit of this checkpoint. */
  readonly deviceId: DevicePeerId;
  /** Logical clock of the latest applied edit of this checkpoint. */
  readonly logicalClock: number;
  /** Time_Source timestamp of the latest applied edit of this checkpoint. */
  readonly updatedAt: EpochMillis;
}

/** Registry of synced entity types. Every entry needs a merge policy (Requirement 20.5). */
export interface SyncedEntityMap {
  'ledger-entry': LedgerEntry;
  'patrol-checkpoint': PatrolCheckpoint;
}
export type SyncedEntityType = keyof SyncedEntityMap;

type EditableFieldsOf<M extends { readonly [E in SyncedEntityType]: keyof SyncedEntityMap[E] }> = M;

/** Fields a command may change after creation. The constraint rejects names that are not entity fields. */
export type EditableFieldMap = EditableFieldsOf<{
  'ledger-entry': 'voided' | 'noteOverride';
  'patrol-checkpoint': 'status' | 'note';
}>;
export type EditableField<E extends SyncedEntityType> = EditableFieldMap[E];
export type EditableFieldValue<E extends SyncedEntityType, F extends EditableField<E>> = Exclude<
  SyncedEntityMap[E][F & keyof SyncedEntityMap[E]],
  undefined
>;

/** Input of appendLedgerEntry: amount, type, and note only. */
export type NewLedgerEntryInput = Pick<LedgerEntry, 'amount' | 'type' | 'note'>;
/** Patch of editLedgerMeta: optional voided and optional noteOverride only. */
export type LedgerMetaPatch = Partial<Pick<LedgerEntry, EditableField<'ledger-entry'>>>;
/** Patch of updateCheckpoint: optional status and optional note only. */
export type CheckpointPatch = Partial<Pick<PatrolCheckpoint, EditableField<'patrol-checkpoint'>>>;

/** One resolved Conflict of one editable field. */
export interface ConflictRecordOf<E extends SyncedEntityType, F extends EditableField<E>> {
  readonly id: string;
  readonly entityType: E;
  readonly entityId: string;
  readonly field: F;
  /** Value of the device-a edit. */
  readonly valueA: EditableFieldValue<E, F>;
  /** Value of the device-b edit. */
  readonly valueB: EditableFieldValue<E, F>;
  /** Logical clock of the device-a edit. */
  readonly clockA: number;
  /** Logical clock of the device-b edit. */
  readonly clockB: number;
  readonly winnerDevice: DevicePeerId;
  readonly winningValue: EditableFieldValue<E, F>;
  readonly policy: MergePolicy;
  readonly reason: string;
  readonly resolvedAt: EpochMillis;
}

/** Discriminated union over (entityType, field). Narrowing on both gives the exact value type. */
export type ConflictResolutionRecord = {
  [E in SyncedEntityType]: { [F in EditableField<E>]: ConflictRecordOf<E, F> }[EditableField<E>];
}[SyncedEntityType];

/** Shape of a merge policy declaration. Editable fields must use lww-logical-clock-audit. */
export type MergePolicyDeclarationFor<
  Entities extends object,
  Editable extends { readonly [E in keyof Entities]: keyof Entities[E] },
> = {
  readonly [E in keyof Entities]: {
    readonly record: MergePolicy;
    readonly fields: {
      readonly [F in keyof Entities[E]]-?: F extends Editable[E] ? 'lww-logical-clock-audit' : MergePolicy;
    };
  };
};
export type MergePolicyDeclaration = MergePolicyDeclarationFor<SyncedEntityMap, EditableFieldMap>;

export interface PeerSnapshot {
  readonly peer: DevicePeerId;
  readonly soulState: ConnectionSoulState;
  /** Canonical order: createdAt, logicalClock, deviceId, id, ascending. */
  readonly ledgerEntries: readonly LedgerEntry[];
  /** Canonical order: id, ascending. */
  readonly checkpoints: readonly PatrolCheckpoint[];
  readonly pendingOpsCount: number;
  readonly logicalClock: number;
}

export interface EngineSnapshot {
  readonly peers: { readonly [P in DevicePeerId]: PeerSnapshot };
  /** Conflict_Audit_Log in creation order. */
  readonly conflictAuditLog: readonly ConflictResolutionRecord[];
  readonly mergeRitualInProgress: boolean;
}

export interface MergeRitualSummary {
  /** Pending_Ops delivered from each Peer by this Merge Ritual. */
  readonly mergedOpsCount: { readonly [P in DevicePeerId]: number };
  /** Records created by this Merge Ritual, in creation order. */
  readonly conflicts: readonly ConflictResolutionRecord[];
}

export type EngineErrorCode =
  | 'INVALID_PEER'
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'PEER_UNDEAD'
  | 'MERGE_RITUAL_IN_PROGRESS';

export type EngineListener = () => void;
export type Unsubscribe = () => void;

/**
 * The engine every Revenant app uses. Command methods return Promises. Consumers read state
 * only through getSnapshot() and subscribe(). A rejected command leaves all state unchanged.
 */
export interface RevenantEngine {
  /** Registers the listener and returns a function that removes it. */
  subscribe(listener: EngineListener): Unsubscribe;
  /** Immutable snapshot; the same reference until the state changes. */
  getSnapshot(): EngineSnapshot;
  severSignal(peer: DevicePeerId): Promise<void>;
  restoreSignal(peer: DevicePeerId): Promise<void>;
  triggerMergeRitual(): Promise<MergeRitualSummary>;
  appendLedgerEntry(peer: DevicePeerId, input: NewLedgerEntryInput): Promise<LedgerEntry>;
  editLedgerMeta(peer: DevicePeerId, entryId: string, patch: LedgerMetaPatch): Promise<LedgerEntry>;
  updateCheckpoint(peer: DevicePeerId, postId: string, patch: CheckpointPatch): Promise<PatrolCheckpoint>;
  getPendingOpsCount(peer: DevicePeerId): number;
  getConflictAuditLog(): readonly ConflictResolutionRecord[];
  resetSampleData(): Promise<void>;
}
