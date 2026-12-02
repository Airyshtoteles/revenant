// Mock_Engine (design C11): a fully in-memory RevenantEngine that simulates two Peers. Each Peer
// holds one Replica. While the Peers are Partitioned, every accepted Mutation is applied to the
// acting Replica and queued as one Pending_Op; the Merge Ritual delivers both queues and resolves
// Conflicts through the shared Conflict_Resolver. Every object the engine hands out is frozen.
// Wall-clock time comes only from the injected Time_Source and the ritual wait only from the
// injected delay, so identical calls give identical snapshots and tests need no real timers.
// Runtime: ECMAScript built-ins plus setTimeout and queueMicrotask only.

import type {
  CheckpointPatch,
  ConflictRecordOf,
  ConflictResolutionRecord,
  ConnectionSoulState,
  DevicePeerId,
  EditableField,
  EditableFieldValue,
  EngineListener,
  EngineSnapshot,
  EpochMillis,
  LedgerEntry,
  LedgerMetaPatch,
  MergeRitualSummary,
  NewLedgerEntryInput,
  PatrolCheckpoint,
  PeerSnapshot,
  RevenantEngine,
  SyncedEntityType,
  Unsubscribe,
} from './contracts';
import { pickLwwWinner, resolveConflict } from './conflict-resolver';
import type { ConflictInput, FieldEdit } from './conflict-resolver';
import { RevenantEngineError } from './errors';
import { sortCheckpoints, sortLedgerEntries } from './ordering';
import { SEED_LEDGER_ENTRIES, SEED_LOGICAL_CLOCK, SEED_PATROL_CHECKPOINTS } from './seed-data';
import {
  assertPeer,
  editableFieldsOf,
  formatValue,
  validateCheckpointPatch,
  validateEntityId,
  validateLedgerMetaPatch,
  validateNewLedgerEntryInput,
} from './validation';

export interface MockEngineConfig {
  /** Milliseconds both Peers stay resurrecting during a Merge Ritual. Default 1500. Finite and at least 0. */
  readonly mergeRitualDurationMs?: number;
  /** Time_Source: epoch milliseconds. Default () => Date.now(). Must return finite numbers. */
  readonly now?: () => EpochMillis;
  /** Waits for the ritual duration. Default: a setTimeout-based wait. Tests inject a controllable wait. */
  readonly delay?: (ms: number) => Promise<void>;
}

/** Merge_Ritual_Duration when the configuration sets none. */
const DEFAULT_MERGE_RITUAL_DURATION_MS = 1500;

/** Both Peers in a fixed order, so every walk over them is deterministic. */
const PEERS: readonly DevicePeerId[] = Object.freeze(['device-a', 'device-b']);

/** The Conflict_Audit_Log of a new or reset engine. */
const EMPTY_AUDIT_LOG: readonly ConflictResolutionRecord[] = Object.freeze([]);

// ---------------------------------------------------------------------------
// Internal state (design Data Models)
// ---------------------------------------------------------------------------

/** A Peer's signal: on while alive, off while undead. A Merge Ritual shows both Peers resurrecting. */
type Signal = 'on' | 'off';

interface PeerState {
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

type PeerStates = { readonly [P in DevicePeerId]: PeerState };

/** One accepted Mutation not yet delivered to the other Replica. `clock` is its Logical_Clock stamp. */
type PendingOp =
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

interface Ritual {
  /** Settles when the ritual ends; repeated triggerMergeRitual() calls return this same Promise. */
  readonly result: Promise<MergeRitualSummary>;
}

/** The token of one listener registration. An unsubscribe function removes only its own registration. */
type Registration = Readonly<Record<string, never>>;

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

export class MockRevenantEngine implements RevenantEngine {
  readonly #mergeRitualDurationMs: number;
  readonly #now: () => EpochMillis;
  readonly #delay: (ms: number) => Promise<void>;
  /** Registered listeners in registration order. */
  readonly #listeners: Map<EngineListener, Registration>;
  #peers: PeerStates;
  #ritual: Ritual | null;
  /** Frozen; replaced, never mutated, when a ritual adds records. */
  #auditLog: readonly ConflictResolutionRecord[];
  /** Cached frozen snapshot; replaced by every publication. */
  #snapshot: EngineSnapshot;

  constructor(config?: MockEngineConfig) {
    // An option set to undefined counts as absent. The checks run before any state exists.
    const durationMs = config?.mergeRitualDurationMs;
    const now = config?.now;
    const delay = config?.delay;
    if (durationMs !== undefined && !(Number.isFinite(durationMs) && durationMs >= 0)) {
      throw new RangeError(
        'MockRevenantEngine: mergeRitualDurationMs must be a finite number of milliseconds, 0 or more; ' +
          `received ${formatValue(durationMs)}.`,
      );
    }
    if (now !== undefined && typeof now !== 'function') {
      throw new TypeError(
        'MockRevenantEngine: now must be a function that returns epoch milliseconds; ' +
          `received ${formatValue(now)}.`,
      );
    }
    if (delay !== undefined && typeof delay !== 'function') {
      throw new TypeError(
        `MockRevenantEngine: delay must be a function that returns a Promise; received ${formatValue(delay)}.`,
      );
    }
    this.#mergeRitualDurationMs = durationMs ?? DEFAULT_MERGE_RITUAL_DURATION_MS;
    this.#now = now ?? readSystemClock;
    this.#delay = delay ?? waitWithTimer;
    this.#listeners = new Map();
    this.#peers = seedPeerStates();
    this.#ritual = null;
    this.#auditLog = EMPTY_AUDIT_LOG;
    this.#snapshot = buildSnapshot(this.#peers, false, this.#auditLog);
  }

  subscribe(listener: EngineListener): Unsubscribe {
    if (typeof listener !== 'function') {
      throw new TypeError(`subscribe: listener must be a function; received ${formatValue(listener)}.`);
    }
    // Subscribing a registered listener changes nothing; both unsubscribe functions remove it.
    let registration = this.#listeners.get(listener);
    if (registration === undefined) {
      registration = Object.freeze({});
      this.#listeners.set(listener, registration);
    }
    const token = registration;
    return () => {
      if (this.#listeners.get(listener) === token) this.#listeners.delete(listener);
    };
  }

  getSnapshot(): EngineSnapshot {
    return this.#snapshot;
  }

  async severSignal(peer: DevicePeerId): Promise<void> {
    this.#setSignal('severSignal', peer, 'off');
  }

  async restoreSignal(peer: DevicePeerId): Promise<void> {
    // Pending_Ops stay queued: live delivery resumes only after the next Merge Ritual (DD-9).
    this.#setSignal('restoreSignal', peer, 'on');
  }

  // Not `async`: a call during a ritual returns that ritual's own Promise (Requirement 28.10).
  triggerMergeRitual(): Promise<MergeRitualSummary> {
    const running = this.#ritual;
    if (running !== null) return running.result;
    const undead = PEERS.filter((peer) => this.#peers[peer].signal === 'off');
    if (undead.length > 0) {
      const subject = undead.length === 1 ? `${undead.join('')} is` : `${undead.join(' and ')} are`;
      const object = undead.length === 1 ? 'its signal' : 'their signals';
      return Promise.reject(
        new RevenantEngineError(
          'PEER_UNDEAD',
          `triggerMergeRitual: ${subject} undead; restore ${object} before the Merge Ritual.`,
        ),
      );
    }
    return this.#startRitual();
  }

  async appendLedgerEntry(peer: DevicePeerId, input: NewLedgerEntryInput): Promise<LedgerEntry> {
    assertPeer(peer, 'appendLedgerEntry');
    const { amount, type, note } = validateNewLedgerEntryInput(input);
    const inSync = this.#isInSync();
    const clock = this.#peers[peer].clock + 1;
    const createdAt = this.#now();
    const entry = ledgerEntry({
      id: `ledger-${peer}-${clock}`,
      amount,
      type,
      note,
      deviceId: peer,
      logicalClock: clock,
      createdAt,
      voided: false,
    });
    this.#commitMutation(peer, inSync, { kind: 'append-ledger-entry', peer, clock, entry }, (replica) => {
      replica.ledger.set(entry.id, entry);
    });
    return entry;
  }

  async editLedgerMeta(peer: DevicePeerId, entryId: string, patch: LedgerMetaPatch): Promise<LedgerEntry> {
    const method = 'editLedgerMeta';
    assertPeer(peer, method);
    const id = validateEntityId(entryId, 'entryId', method);
    const validPatch = validateLedgerMetaPatch(patch);
    const current = this.#peers[peer].ledger.get(id);
    if (current === undefined) {
      throw new RevenantEngineError(
        'NOT_FOUND',
        `${method}: no ledger entry with entryId ${formatValue(id)} in the ${peer} replica.`,
        'entryId',
      );
    }
    const inSync = this.#isInSync();
    const clock = this.#peers[peer].clock + 1;
    // The entry keeps its creation fields, including logicalClock; the edit's clock travels in the op.
    const entry = ledgerEntry({ ...current, ...validPatch });
    const op: PendingOp = { kind: 'edit-ledger-meta', peer, clock, entryId: id, patch: validPatch };
    this.#commitMutation(peer, inSync, op, (replica) => {
      replica.ledger.set(id, entry);
    });
    return entry;
  }

  async updateCheckpoint(peer: DevicePeerId, postId: string, patch: CheckpointPatch): Promise<PatrolCheckpoint> {
    const method = 'updateCheckpoint';
    assertPeer(peer, method);
    const id = validateEntityId(postId, 'postId', method);
    const validPatch = validateCheckpointPatch(patch);
    const current = this.#peers[peer].checkpoints.get(id);
    if (current === undefined) {
      throw new RevenantEngineError(
        'NOT_FOUND',
        `${method}: no patrol checkpoint with postId ${formatValue(id)} in the ${peer} replica.`,
        'postId',
      );
    }
    const inSync = this.#isInSync();
    const clock = this.#peers[peer].clock + 1;
    const updatedAt = this.#now();
    const checkpoint = patrolCheckpoint({
      ...current,
      ...validPatch,
      deviceId: peer,
      logicalClock: clock,
      updatedAt,
    });
    const op: PendingOp = { kind: 'update-checkpoint', peer, clock, postId: id, patch: validPatch, at: updatedAt };
    this.#commitMutation(peer, inSync, op, (replica) => {
      replica.checkpoints.set(id, checkpoint);
    });
    return checkpoint;
  }

  getPendingOpsCount(peer: DevicePeerId): number {
    assertPeer(peer, 'getPendingOpsCount');
    return this.#peers[peer].pending.length;
  }

  getConflictAuditLog(): readonly ConflictResolutionRecord[] {
    return this.#snapshot.conflictAuditLog;
  }

  async resetSampleData(): Promise<void> {
    this.#assertNoRitual('resetSampleData');
    // The construction state; listeners stay registered.
    this.#peers = seedPeerStates();
    this.#auditLog = EMPTY_AUDIT_LOG;
    this.#publish();
  }

  // --- Commands -------------------------------------------------------------------------------

  #setSignal(method: 'severSignal' | 'restoreSignal', peer: DevicePeerId, signal: Signal): void {
    assertPeer(peer, method);
    this.#assertNoRitual(method);
    const state = this.#peers[peer];
    // Severing an undead Peer or restoring an alive one changes nothing and publishes nothing.
    if (state.signal === signal) return;
    state.signal = signal;
    this.#publish();
  }

  #assertNoRitual(method: 'severSignal' | 'restoreSignal' | 'resetSampleData'): void {
    if (this.#ritual !== null) {
      throw new RevenantEngineError(
        'MERGE_RITUAL_IN_PROGRESS',
        `${method}: a Merge Ritual is in progress; wait for it to finish.`,
      );
    }
  }

  /** In_Sync: no ritual, both signals on, and both queues empty (design Engine runtime model). */
  #isInSync(): boolean {
    return (
      this.#ritual === null &&
      PEERS.every((peer) => this.#peers[peer].signal === 'on' && this.#peers[peer].pending.length === 0)
    );
  }

  /**
   * The commit of the mutation pipeline. Every check has passed, and no step here can fail. `inSync`
   * was read before the change; `put` writes the new entity into one Replica.
   */
  #commitMutation(peer: DevicePeerId, inSync: boolean, op: PendingOp, put: (replica: PeerState) => void): void {
    const actor = this.#peers[peer];
    actor.clock = op.clock;
    put(actor);
    if (inSync) {
      const other = this.#peers[otherPeerOf(peer)];
      put(other);
      other.clock = Math.max(other.clock, op.clock);
    } else {
      // Exactly one Pending_Op per accepted Mutation, whatever the size of its patch.
      actor.pending.push(op);
    }
    this.#publish();
  }

  // --- Merge Ritual ---------------------------------------------------------------------------

  #startRitual(): Promise<MergeRitualSummary> {
    let resolveResult: (summary: MergeRitualSummary) => void = () => {};
    let rejectResult: (reason: unknown) => void = () => {};
    const result = new Promise<MergeRitualSummary>((resolve, reject) => {
      resolveResult = resolve;
      rejectResult = reject;
    });
    // The ritual exists before the publication, so a listener that triggers again gets this result.
    this.#ritual = { result };
    // Both Peers resurrecting, before any Pending_Op is delivered (Requirement 28.1).
    this.#publish();
    const fail = (reason: unknown): void => {
      this.#endRitualWithoutMerge();
      rejectResult(reason);
    };
    let wait: Promise<void>;
    try {
      // Called synchronously, so a timer-based wait starts with the call.
      wait = Promise.resolve(this.#delay(this.#mergeRitualDurationMs));
    } catch (error) {
      fail(error);
      return result;
    }
    wait.then(() => {
      let summary: MergeRitualSummary;
      try {
        summary = this.#completeRitual();
      } catch (error) {
        // Only the Time_Source can throw here, before the merge changes anything.
        fail(error);
        return;
      }
      resolveResult(summary);
    }, fail);
    return result;
  }

  /**
   * completeRitual steps 1 to 6 (design C11). It throws only when the Time_Source throws, and then
   * it has changed nothing.
   */
  #completeRitual(): MergeRitualSummary {
    // One Time_Source call per completed ritual, even when it finds no Conflict.
    const resolvedAt = this.#now();
    const merge = planMerge(this.#peers, this.#auditLog.length, resolvedAt);
    // Step 5: commit.
    for (const peer of PEERS) {
      const state = this.#peers[peer];
      state.ledger = merge.ledgers[peer];
      state.checkpoints = merge.checkpoints[peer];
      state.clock = merge.clock;
      state.pending = [];
    }
    if (merge.summary.conflicts.length > 0) {
      this.#auditLog = Object.freeze([...this.#auditLog, ...merge.summary.conflicts]);
    }
    this.#ritual = null;
    // Step 6.
    this.#publish();
    return merge.summary;
  }

  /** Ends a failed ritual: both Peers alive, queues kept, one publication. The engine never stays resurrecting. */
  #endRitualWithoutMerge(): void {
    this.#ritual = null;
    this.#publish();
  }

  // --- Publication ----------------------------------------------------------------------------

  #publish(): void {
    this.#snapshot = buildSnapshot(this.#peers, this.#ritual !== null, this.#auditLog);
    // Each listener registered when the notification starts is called once, unless its registration
    // ends before its turn. A listener registered meanwhile waits for the next publication.
    for (const [listener, registration] of [...this.#listeners]) {
      if (this.#listeners.get(listener) !== registration) continue;
      try {
        listener();
      } catch (error) {
        // A throwing listener neither stops the others nor fails the command; the error still surfaces.
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Defaults, seed state, entities, and snapshots
// ---------------------------------------------------------------------------

function readSystemClock(): EpochMillis {
  return Date.now();
}

function waitWithTimer(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(() => resolve(), ms);
  });
}

function otherPeerOf(peer: DevicePeerId): DevicePeerId {
  return peer === 'device-a' ? 'device-b' : 'device-a';
}

/** The construction state of both Peers; resetSampleData() loads it again. Seed entities are frozen and shared. */
function seedPeerStates(): PeerStates {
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
function ledgerEntry(fields: LedgerEntry): LedgerEntry {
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
function patrolCheckpoint(fields: PatrolCheckpoint): PatrolCheckpoint {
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

function buildSnapshot(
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

interface MergePlan {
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
function planMerge(peers: PeerStates, logLength: number, resolvedAt: EpochMillis): MergePlan {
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
