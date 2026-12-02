// Replica model: the state types, entity factories, snapshot builder, seed state, and merge planner
// that every RevenantEngine shares. The Mock_Engine (design C11) keeps this state in memory; the
// Yjs engine (Phase 4) reads it from its documents and writes the merge result back. One planner
// means both engines resolve Conflicts, number records, and order everything the same way.
// Internal: the package entry does not export this module.
// Runtime: ECMAScript built-ins plus setTimeout and queueMicrotask only.

import type {
  CheckpointPatch,
  ConflictRecordOf,
  ConflictResolutionRecord,
  ConnectionSoulState,
  DevicePeerId,
  EditableField,
  EditableFieldValue,
  EngineSnapshot,
  EpochMillis,
  LedgerEntry,
  LedgerMetaPatch,
  MergeRitualSummary,
  PatrolCheckpoint,
  PeerSnapshot,
  SyncedEntityType,
} from './contracts';
import { pickLwwWinner, resolveConflict } from './conflict-resolver';
import type { ConflictInput, FieldEdit } from './conflict-resolver';
import { sortCheckpoints, sortLedgerEntries } from './ordering';
import { SEED_LEDGER_ENTRIES, SEED_LOGICAL_CLOCK, SEED_PATROL_CHECKPOINTS } from './seed-data';
import { editableFieldsOf } from './validation';

/** Merge_Ritual_Duration when the configuration sets none. */
export const DEFAULT_MERGE_RITUAL_DURATION_MS = 1500;

/** Both Peers in a fixed order, so every walk over them is deterministic. */
export const PEERS: readonly DevicePeerId[] = Object.freeze(['device-a', 'device-b']);

/** The Conflict_Audit_Log of a new or reset engine. */
export const EMPTY_AUDIT_LOG: readonly ConflictResolutionRecord[] = Object.freeze([]);

// ---------------------------------------------------------------------------
// Internal state (design Data Models)
// ---------------------------------------------------------------------------

/** A Peer's signal: on while alive, off while undead. A Merge Ritual shows both Peers resurrecting. */
export type Signal = 'on' | 'off';

export interface PeerState {
  signal: Signal;
  /** Logical_Clock. */
  clock: number;
  /** Replica: id to frozen entry. */
  ledger: Map<string, LedgerEntry>;
  /** Replica: id to frozen checkpoint. */
  checkpoints: Map<string, PatrolCheckpoint>;
  /** Accepted, undelivered Mutations in acceptance order. */
  pending: PendingOp[];
}

export type PeerStates = { readonly [P in DevicePeerId]: PeerState };

/** One accepted Mutation not yet delivered to the other Replica. `clock` is its Logical_Clock stamp. */
export type PendingOp =
  | {
      readonly kind: 'append-ledger-entry';
      readonly peer: DevicePeerId;
      readonly clock: number;
      readonly entry: LedgerEntry;
    }
  | {
      readonly kind: 'edit-ledger-meta';
      readonly peer: DevicePeerId;
      readonly clock: number;
      readonly entryId: string;
      readonly patch: LedgerMetaPatch;
    }
  | {
      readonly kind: 'update-checkpoint';
      readonly peer: DevicePeerId;
      readonly clock: number;
      readonly postId: string;
      readonly patch: CheckpointPatch;
      readonly at: EpochMillis;
    };

// ---------------------------------------------------------------------------
// Defaults, seed state, entities, and snapshots
// ---------------------------------------------------------------------------

export function readSystemClock(): EpochMillis {
  return Date.now();
}

export function waitWithTimer(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(() => resolve(), ms);
  });
}

export function otherPeerOf(peer: DevicePeerId): DevicePeerId {
  return peer === 'device-a' ? 'device-b' : 'device-a';
}

/** The construction state of both Peers; resetSampleData() loads it again. Seed entities are frozen and shared. */
export function seedPeerStates(): PeerStates {
  return { 'device-a': seedPeerState(), 'device-b': seedPeerState() };
}

function seedPeerState(): PeerState {
  return {
    signal: 'on',
    clock: SEED_LOGICAL_CLOCK,
    ledger: mapById(SEED_LEDGER_ENTRIES),
    checkpoints: mapById(SEED_PATROL_CHECKPOINTS),
    pending: [],
  };
}

function mapById<T extends { readonly id: string }>(items: readonly T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of items) map.set(item.id, item);
  return map;
}

/**
 * The ledger entry factory: canonical key order, and no `noteOverride` key while it is unset, so
 * deep equality between Replicas never depends on how an entry was built. Unknown keys are dropped.
 */
export function ledgerEntry(fields: LedgerEntry): LedgerEntry {
  const entry: LedgerEntry = {
    id: fields.id,
    amount: fields.amount,
    type: fields.type,
    note: fields.note,
    deviceId: fields.deviceId,
    logicalClock: fields.logicalClock,
    createdAt: fields.createdAt,
    voided: fields.voided,
  };
  const { noteOverride } = fields;
  return Object.freeze(noteOverride === undefined ? entry : { ...entry, noteOverride });
}

/** The checkpoint factory: canonical key order; unknown keys are dropped. */
export function patrolCheckpoint(fields: PatrolCheckpoint): PatrolCheckpoint {
  return Object.freeze({
    id: fields.id,
    postName: fields.postName,
    status: fields.status,
    note: fields.note,
    deviceId: fields.deviceId,
    logicalClock: fields.logicalClock,
    updatedAt: fields.updatedAt,
  });
}

export function buildSnapshot(
  peers: PeerStates,
  ritualInProgress: boolean,
  auditLog: readonly ConflictResolutionRecord[],
): EngineSnapshot {
  return Object.freeze({
    peers: Object.freeze({
      'device-a': buildPeerSnapshot('device-a', peers['device-a'], ritualInProgress),
      'device-b': buildPeerSnapshot('device-b', peers['device-b'], ritualInProgress),
    }),
    conflictAuditLog: auditLog,
    mergeRitualInProgress: ritualInProgress,
  });
}

function buildPeerSnapshot(peer: DevicePeerId, state: PeerState, ritualInProgress: boolean): PeerSnapshot {
  return Object.freeze({
    peer,
    soulState: soulStateOf(state.signal, ritualInProgress),
    ledgerEntries: sortLedgerEntries([...state.ledger.values()]),
    checkpoints: sortCheckpoints([...state.checkpoints.values()]),
    pendingOpsCount: state.pending.length,
    logicalClock: state.clock,
  });
}

function soulStateOf(signal: Signal, ritualInProgress: boolean): ConnectionSoulState {
  if (ritualInProgress) return 'resurrecting';
  return signal === 'on' ? 'alive' : 'undead';
}

// ---------------------------------------------------------------------------
// Merge (completeRitual steps 1 to 4)
// ---------------------------------------------------------------------------

/** The last Pending_Op edit of one field (or of one checkpoint's edit metadata) by each Peer that made one. */
type PeerEdits<V> = { [P in DevicePeerId]?: FieldEdit<V> };

/** Each Peer's last Pending_Op edit of every touched editable field of one entity. */
type EntityEdits<E extends SyncedEntityType> = {
  [F in EditableField<E>]?: PeerEdits<EditableFieldValue<E, F>>;
};

/** Values for some editable fields of one entity: a validated patch, or the merged values. */
type FieldValues<E extends SyncedEntityType> = {
  [F in EditableField<E>]?: EditableFieldValue<E, F>;
};

interface CheckpointEdits {
  readonly fields: EntityEdits<'patrol-checkpoint'>;
  /** The `at` of each Peer's last update: the source of deviceId, logicalClock, and updatedAt. */
  readonly meta: PeerEdits<EpochMillis>;
}

interface ConflictAudit {
  /** Records created by this ritual, in creation order. */
  readonly records: ConflictResolutionRecord[];
  /** Records already in the Conflict_Audit_Log; the next record is conflict-<logLength + records + 1>. */
  readonly logLength: number;
  readonly resolvedAt: EpochMillis;
}

export interface MergePlan {
  readonly ledgers: { readonly [P in DevicePeerId]: Map<string, LedgerEntry> };
  readonly checkpoints: { readonly [P in DevicePeerId]: Map<string, PatrolCheckpoint> };
  /** Both Logical_Clocks after the merge: the greater of the two. */
  readonly clock: number;
  readonly summary: MergeRitualSummary;
}

/** resolveConflict instantiated for each editable field of one entity type. */
type ConflictResolversOf<E extends SyncedEntityType> = {
  readonly [F in EditableField<E>]: (
    input: ConflictInput<E, F>,
  ) => ConflictRecordOf<E, F> & ConflictResolutionRecord;
};

/**
 * resolveConflict for each (entity type, editable field) pair. Each entry instantiates the generic
 * resolver for one pair, so its record is typed as a member of the ConflictResolutionRecord union:
 * resolveFields can then resolve the fields of any entity type without a type assertion. A new
 * editable field without an entry is a type error.
 */
const CONFLICT_RESOLVERS: { readonly [E in SyncedEntityType]: ConflictResolversOf<E> } = {
  'ledger-entry': { voided: resolveConflict, noteOverride: resolveConflict },
  'patrol-checkpoint': { status: resolveConflict, note: resolveConflict },
};

/**
 * Computes the merged Replicas, the shared Logical_Clock, and the summary from both Peers' state and
 * queues, without changing them, so a failure here leaves the engine as it was.
 */
export function planMerge(peers: PeerStates, logLength: number, resolvedAt: EpochMillis): MergePlan {
  const ledgers = {
    'device-a': new Map(peers['device-a'].ledger),
    'device-b': new Map(peers['device-b'].ledger),
  };
  const checkpoints = {
    'device-a': new Map(peers['device-a'].checkpoints),
    'device-b': new Map(peers['device-b'].checkpoints),
  };

  // Step 1: ledger union by id. Each append reaches the other Replica as created; later edits
  // travel separately, in step 3.
  for (const peer of PEERS) {
    const target = ledgers[otherPeerOf(peer)];
    for (const op of peers[peer].pending) {
      if (op.kind === 'append-ledger-entry' && !target.has(op.entry.id)) target.set(op.entry.id, op.entry);
    }
  }

  // Step 2: walking each queue in order keeps each Peer's last edit per (entity, field), and per
  // checkpoint the Peer's last edit metadata.
  const ledgerEdits = new Map<string, EntityEdits<'ledger-entry'>>();
  const checkpointEdits = new Map<string, CheckpointEdits>();
  for (const peer of PEERS) {
    for (const op of peers[peer].pending) {
      switch (op.kind) {
        case 'append-ledger-entry':
          break;
        case 'edit-ledger-meta':
          noteFieldEdits('ledger-entry', getOrCreate(ledgerEdits, op.entryId, () => ({})), op, op.patch);
          break;
        case 'update-checkpoint': {
          const edits = getOrCreate(checkpointEdits, op.postId, (): CheckpointEdits => ({ fields: {}, meta: {} }));
          noteFieldEdits('patrol-checkpoint', edits.fields, op, op.patch);
          edits.meta[op.peer] = { peer: op.peer, clock: op.clock, value: op.at };
          break;
        }
      }
    }
  }

  // Steps 3 and 4, in canonical order: entity types in registry order, entity ids by UTF-16 code
  // units, fields in guard-map order. Record ids follow this order.
  const audit: ConflictAudit = { records: [], logLength, resolvedAt };
  for (const [entryId, edits] of entriesByCodeUnits(ledgerEdits)) {
    const values = resolveFields('ledger-entry', CONFLICT_RESOLVERS['ledger-entry'], entryId, edits, audit);
    for (const peer of PEERS) {
      const entry = ledgers[peer].get(entryId);
      if (entry !== undefined) ledgers[peer].set(entryId, ledgerEntry({ ...entry, ...values }));
    }
  }
  for (const [postId, edits] of entriesByCodeUnits(checkpointEdits)) {
    const values = resolveFields(
      'patrol-checkpoint',
      CONFLICT_RESOLVERS['patrol-checkpoint'],
      postId,
      edits.fields,
      audit,
    );
    // Step 4: the metadata of the touched checkpoint's edit with the highest clock, device-b on a tie.
    const latest = latestEdit(edits.meta);
    const metadata =
      latest === undefined ? {} : { deviceId: latest.peer, logicalClock: latest.clock, updatedAt: latest.value };
    for (const peer of PEERS) {
      const checkpoint = checkpoints[peer].get(postId);
      if (checkpoint !== undefined) {
        checkpoints[peer].set(postId, patrolCheckpoint({ ...checkpoint, ...values, ...metadata }));
      }
    }
  }

  const conflicts: readonly ConflictResolutionRecord[] = Object.freeze(audit.records);
  return {
    ledgers,
    checkpoints,
    clock: Math.max(peers['device-a'].clock, peers['device-b'].clock),
    summary: Object.freeze({
      mergedOpsCount: Object.freeze({
        'device-a': peers['device-a'].pending.length,
        'device-b': peers['device-b'].pending.length,
      }),
      conflicts,
    }),
  };
}

/** Records the op's edit of each field its patch sets, replacing that Peer's earlier edit of the field. */
function noteFieldEdits<E extends SyncedEntityType>(
  entityType: E,
  edits: EntityEdits<E>,
  op: { readonly peer: DevicePeerId; readonly clock: number },
  patch: FieldValues<E>,
): void {
  for (const field of editableFieldsOf(entityType)) {
    const value = patch[field];
    if (value === undefined) continue;
    const fieldEdits: PeerEdits<EditableFieldValue<E, EditableField<E>>> = edits[field] ?? {};
    fieldEdits[op.peer] = { peer: op.peer, clock: op.clock, value };
    edits[field] = fieldEdits;
  }
}

/**
 * The merged value of each touched field of one entity. Concurrent edits with different values are a
 * Conflict and get one record; a one-sided edit, or concurrent edits with equal values, get none.
 */
function resolveFields<E extends SyncedEntityType>(
  entityType: E,
  resolvers: ConflictResolversOf<E>,
  entityId: string,
  edits: EntityEdits<E>,
  audit: ConflictAudit,
): FieldValues<E> {
  const values: FieldValues<E> = {};
  for (const field of editableFieldsOf(entityType)) {
    const fieldEdits = edits[field];
    if (fieldEdits === undefined) continue;
    const editA = fieldEdits['device-a'];
    const editB = fieldEdits['device-b'];
    if (editA !== undefined && editB !== undefined && editA.value !== editB.value) {
      const resolve = resolvers[field];
      const record = resolve({
        entityType,
        entityId,
        field,
        edits: [editA, editB],
        id: `conflict-${audit.logLength + audit.records.length + 1}`,
        resolvedAt: audit.resolvedAt,
      });
      audit.records.push(record);
      values[field] = record.winningValue;
    } else {
      const edit = editA ?? editB;
      if (edit !== undefined) values[field] = edit.value;
    }
  }
  return values;
}

/** The pickLwwWinner of both Peers' edits, or the only one. */
function latestEdit<V>(edits: PeerEdits<V>): FieldEdit<V> | undefined {
  const editA = edits['device-a'];
  const editB = edits['device-b'];
  if (editA !== undefined && editB !== undefined) return pickLwwWinner(editA, editB).winner;
  return editA ?? editB;
}

function getOrCreate<V>(map: Map<string, V>, key: string, create: () => V): V {
  let value = map.get(key);
  if (value === undefined) {
    value = create();
    map.set(key, value);
  }
  return value;
}

/** Map entries ascending by key in UTF-16 code-unit order (`<` and `>`, never localeCompare). */
function entriesByCodeUnits<V>(map: ReadonlyMap<string, V>): [string, V][] {
  return [...map].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
}
