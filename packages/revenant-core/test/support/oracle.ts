// The scenario oracle (design Correctness Properties, terms; Properties 13 and 14). From a recorded
// partition scenario alone, it computes what each completed Merge Ritual must do: the conflict
// records, the final value of every editable field in both Replicas, the checkpoint edit metadata,
// and the merged ledger ids. It is the specification the engine is tested against, so it spells out
// the rules instead of reusing engine code, and it imports types only.
//
// Routing (design Engine runtime model, DD-9). A Mutation is delivered live when, before the call,
// no Merge Ritual is in progress, both Peers are alive, and neither Peer has a Pending_Op;
// otherwise it becomes a Pending_Op of the acting Peer. A completed ritual delivers every
// Pending_Op of both Peers.
//
// Merge rule, for each editable field a Pending_Op set:
//   1. Keep each Peer's last edit of the field (its last Pending_Op that set it).
//   2. If both Peers edited the field and the values differ, it is a Conflict: the edit with the
//      higher logical clock wins, and equal clocks pick device-b. Each Conflict gets one record.
//   3. Otherwise (one Peer edited it, or both wrote the same value) that value is applied, with no
//      record.
// Ledger entries are append-only: entries appended through Pending_Ops join both Replicas (union
// by id). A touched checkpoint's deviceId, logicalClock, and updatedAt come from its delivered
// updateCheckpoint with the highest logical clock, device-b on equal clocks, and never produce a
// record. Records are ordered by entity type (ledger-entry, then patrol-checkpoint), entity id
// (UTF-16 code units), and field (voided, noteOverride; status, note), and numbered conflict-<n>
// after the records already in the Conflict_Audit_Log.

import type {
  CheckpointStatus,
  ConflictRecordOf,
  ConflictResolutionRecord,
  DevicePeerId,
  EditableField,
  EditableFieldValue,
  EngineSnapshot,
  EpochMillis,
  PeerSnapshot,
  SyncedEntityType,
} from '../../src/index';
import type { Delivery, RecordedCheckpointUpdate, RecordedMutation, RecordedRitual, RecordedStep } from './scenario';

// ---------------------------------------------------------------------------
// Expectations
// ---------------------------------------------------------------------------

/** A value an editable field can hold. */
export type FieldValue = boolean | string;

/** One Peer's edit of one field: the value it wrote and the Logical_Clock stamp of its call. */
export interface OracleEdit<V = FieldValue> {
  readonly peer: DevicePeerId;
  readonly clock: number;
  readonly value: V;
  /** StepRecord.index of the call. */
  readonly stepIndex: number;
}

/** Each Peer's last Pending_Op edit of one field, for the Peers that made one. */
export type LastEdits<V = FieldValue> = { readonly [P in DevicePeerId]?: OracleEdit<V> };

/** 'conflict': both Peers, different values. 'equal-values': both Peers, the same value. 'one-sided': one Peer. */
export type FieldOutcome = 'conflict' | 'equal-values' | 'one-sided';

/** How a ritual decides one editable field that its Pending_Ops set. */
export interface FieldMergeOf<E extends SyncedEntityType, F extends EditableField<E>> {
  readonly entityType: E;
  readonly entityId: string;
  readonly field: F;
  readonly lastEdits: LastEdits<EditableFieldValue<E, F>>;
  readonly outcome: FieldOutcome;
  /** The value both Replicas must hold after the ritual. */
  readonly value: EditableFieldValue<E, F>;
  /** The winning edit of a Conflict; undefined for the other outcomes. */
  readonly winner: OracleEdit<EditableFieldValue<E, F>> | undefined;
  /** True for a Conflict decided by the equal-clocks rule. */
  readonly tieBreak: boolean;
  /** The record a Conflict must produce; undefined for the other outcomes. */
  readonly record: ConflictRecordOf<E, F> | undefined;
}

/** FieldMergeOf over every (entity type, editable field) pair; narrow on entityType and field. */
export type FieldMerge = {
  [E in SyncedEntityType]: { [F in EditableField<E>]: FieldMergeOf<E, F> }[EditableField<E>];
}[SyncedEntityType];

export interface CheckpointMetadata {
  readonly deviceId: DevicePeerId;
  readonly logicalClock: number;
  readonly updatedAt: EpochMillis;
}

/** The edit metadata a ritual writes into one checkpoint that its Pending_Ops updated. */
export interface CheckpointMetadataMerge {
  readonly postId: string;
  /** The delivered updateCheckpoint the metadata comes from (StepRecord.index). */
  readonly stepIndex: number;
  /** True when both Peers' highest updates of this checkpoint carry the same clock, so device-b's was taken. */
  readonly tieBreak: boolean;
  readonly metadata: CheckpointMetadata;
}

export interface LedgerView {
  readonly id: string;
  readonly voided: boolean;
  /** Present only when set, as in the engine's entries. */
  readonly noteOverride?: string;
}

export interface CheckpointView {
  readonly id: string;
  readonly status: CheckpointStatus;
  readonly note: string;
  readonly deviceId: DevicePeerId;
  readonly logicalClock: number;
  readonly updatedAt: EpochMillis;
}

/**
 * The part of a Replica the oracle predicts: every ledger id with the entry's editable fields, and
 * every checkpoint's editable fields and edit metadata, each list ascending by id (UTF-16 code
 * units). replicaView builds the same shape from an engine snapshot.
 */
export interface ReplicaView {
  readonly ledger: readonly LedgerView[];
  readonly checkpoints: readonly CheckpointView[];
}

export interface RitualExpectation {
  /** 0-based position among the completed rituals (RecordedRitual.ordinal). */
  readonly ordinal: number;
  /** The Time_Source value the ritual read when it completed, from the recording. */
  readonly resolvedAt: EpochMillis;
  /** Pending_Ops each Peer delivers: its queued Mutations since the previous completed ritual. */
  readonly mergedOpsCount: { readonly [P in DevicePeerId]: number };
  /** The records the ritual must create, in canonical order. Each `reason` is the design C8 template text. */
  readonly records: readonly ConflictResolutionRecord[];
  /** Every editable field a delivered Pending_Op set, in canonical order. Fields not listed keep their pre-merge value. */
  readonly fields: readonly FieldMerge[];
  /** Every checkpoint a delivered updateCheckpoint touched, ascending by id. Checkpoints not listed keep their metadata. */
  readonly checkpointMetadata: readonly CheckpointMetadataMerge[];
  /** Ids of the entries each Peer appended through Pending_Ops; the other Replica gains them. */
  readonly appendedIds: { readonly [P in DevicePeerId]: readonly string[] };
  /** Every ledger id both Replicas must hold, ascending by UTF-16 code units. */
  readonly ledgerIds: readonly string[];
  /** What both Replicas must hold after the ritual. */
  readonly replica: ReplicaView;
  /** Both Logical_Clocks after the ritual: the greater of the two just before it completed. */
  readonly clock: number;
}

export interface MutationExpectation {
  /** StepRecord.index of the call. */
  readonly stepIndex: number;
  /** The routing the runtime model requires. */
  readonly delivery: Delivery;
  /** For a Pending_Op, the ordinal of the completed ritual that delivers it; undefined when live. */
  readonly ritual: number | undefined;
}

export interface ScenarioExpectation {
  /** One per recorded Mutation, in recording order (parallel to ScenarioRecording.mutations). */
  readonly mutations: readonly MutationExpectation[];
  /** One per completed ritual, in completion order (parallel to ScenarioRecording.rituals). */
  readonly rituals: readonly RitualExpectation[];
  /** The Conflict_Audit_Log after the last step: the initial log, then every ritual's records. */
  readonly auditLog: readonly ConflictResolutionRecord[];
  /** Both Replicas' state after the last step, which ends with a completed ritual. */
  readonly replica: ReplicaView;
}

/** The recording the oracle reads: the initial snapshot and the steps. */
export interface OracleInput {
  readonly initial: EngineSnapshot;
  readonly steps: readonly RecordedStep[];
}

/** Thrown when a recording does not fit the oracle's assumptions, for example a ritual that read no Time_Source value. */
export class OracleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OracleError';
  }
}

// ---------------------------------------------------------------------------
// The oracle
// ---------------------------------------------------------------------------

const PEERS: readonly DevicePeerId[] = ['device-a', 'device-b'];

/** The policy the Merge_Policy_Declaration assigns every editable field (Requirement 20). */
const EDITABLE_FIELD_POLICY = 'lww-logical-clock-audit';

/** Editable fields of one ledger entry. `noteOverride` is undefined while unset. */
interface LedgerFields {
  voided: boolean;
  noteOverride: string | undefined;
}

type CheckpointState = Omit<CheckpointView, 'id'>;

/** The replay state. Between rituals both Replicas equal `ledger` and `checkpoints` plus their own Pending_Ops. */
interface OracleState {
  readonly alive: { [P in DevicePeerId]: boolean };
  ritualInProgress: boolean;
  /** Each Peer's Pending_Ops in acceptance order. */
  readonly pending: { readonly [P in DevicePeerId]: RecordedMutation[] };
  /** The state both Replicas shared at the last point they were identical, plus every live Mutation since. */
  readonly ledger: Map<string, LedgerFields>;
  readonly checkpoints: Map<string, CheckpointState>;
  readonly clocks: { [P in DevicePeerId]: number };
  /** Records in the Conflict_Audit_Log so far. */
  logLength: number;
}

/** Computes the expectations of a recorded partition scenario. Throws an OracleError when the recording breaks an assumption. */
export function expectScenario(recording: OracleInput): ScenarioExpectation {
  const state = initialState(recording.initial);
  const mutations: MutationExpectation[] = [];
  const rituals: RitualExpectation[] = [];
  for (const step of recording.steps) {
    if (isMutation(step)) {
      mutations.push(applyMutation(state, step, rituals.length));
      continue;
    }
    switch (step.kind) {
      case 'severSignal':
        state.alive[step.peer] = false;
        break;
      case 'restoreSignal':
        state.alive[step.peer] = true;
        break;
      case 'triggerMergeRitual':
        state.ritualInProgress = true;
        break;
      case 'releaseRitual':
        rituals.push(completeRitual(state, step));
        break;
    }
  }
  return Object.freeze({
    mutations: Object.freeze(mutations),
    rituals: Object.freeze(rituals),
    auditLog: Object.freeze([...recording.initial.conflictAuditLog, ...rituals.flatMap((ritual) => ritual.records)]),
    replica: viewOfState(state),
  });
}

/** Routes one accepted Mutation: live into the shared state when In_Sync, otherwise onto the acting Peer's queue. */
function applyMutation(state: OracleState, call: RecordedMutation, completedRituals: number): MutationExpectation {
  const inSync =
    !state.ritualInProgress &&
    PEERS.every((peer) => state.alive[peer] && state.pending[peer].length === 0);
  state.clocks[call.peer] = call.clock;
  if (inSync) {
    const other = otherPeerOf(call.peer);
    state.clocks[other] = Math.max(state.clocks[other], call.clock);
    applyLive(state, call);
  } else {
    state.pending[call.peer].push(call);
  }
  return Object.freeze({
    stepIndex: call.step.index,
    delivery: inSync ? 'live' : 'queued',
    ritual: inSync ? undefined : completedRituals,
  });
}

/** A live Mutation reaches both Replicas at once, so it changes the shared state directly. */
function applyLive(state: OracleState, call: RecordedMutation): void {
  switch (call.kind) {
    case 'appendLedgerEntry':
      state.ledger.set(call.result.id, createdFields());
      return;
    case 'editLedgerMeta': {
      const entry = required(state.ledger.get(call.entryId), `step ${call.step.index} edits entry ${call.entryId}, which the shared state does not hold`);
      const { voided, noteOverride } = call.command.patch;
      if (voided !== undefined) entry.voided = voided;
      if (noteOverride !== undefined) entry.noteOverride = noteOverride;
      return;
    }
    case 'updateCheckpoint': {
      const checkpoint = required(state.checkpoints.get(call.postId), `step ${call.step.index} updates post ${call.postId}, which the shared state does not hold`);
      const { status, note } = call.command.patch;
      state.checkpoints.set(call.postId, {
        ...checkpoint,
        ...(status === undefined ? {} : { status }),
        ...(note === undefined ? {} : { note }),
        ...metadataOf(call),
      });
      return;
    }
  }
}

/** One completed Merge Ritual: delivers both queues and returns what the engine must do. */
function completeRitual(state: OracleState, ritual: RecordedRitual): RitualExpectation {
  const resolvedAt = onlyTimeValue(ritual.timeValues, `the Merge Ritual completed at step ${ritual.step.index}`);
  const delivered = { 'device-a': [...state.pending['device-a']], 'device-b': [...state.pending['device-b']] };

  // Ledger union: every entry appended through a Pending_Op joins both Replicas as created.
  const appendedIds = { 'device-a': [] as string[], 'device-b': [] as string[] };
  for (const peer of PEERS) {
    for (const op of delivered[peer]) {
      if (op.kind !== 'appendLedgerEntry') continue;
      appendedIds[peer].push(op.result.id);
      if (!state.ledger.has(op.result.id)) state.ledger.set(op.result.id, createdFields());
    }
  }

  // Rule step 1: each Peer's last edit of each field. A later Pending_Op replaces the Peer's earlier
  // edit of the same field; a patch value of undefined sets nothing.
  const ledgerEdits = new Map<string, { voided: PeerEdits<boolean>; noteOverride: PeerEdits<string> }>();
  const checkpointEdits = new Map<string, { status: PeerEdits<CheckpointStatus>; note: PeerEdits<string> }>();
  const checkpointUpdates = new Map<string, RecordedCheckpointUpdate[]>();
  for (const peer of PEERS) {
    for (const op of delivered[peer]) {
      if (op.kind === 'editLedgerMeta') {
        const edits = getOrCreate(ledgerEdits, op.entryId, () => ({ voided: {}, noteOverride: {} }));
        noteEdit(edits.voided, op.command.patch.voided, op);
        noteEdit(edits.noteOverride, op.command.patch.noteOverride, op);
      } else if (op.kind === 'updateCheckpoint') {
        const edits = getOrCreate(checkpointEdits, op.postId, () => ({ status: {}, note: {} }));
        noteEdit(edits.status, op.command.patch.status, op);
        noteEdit(edits.note, op.command.patch.note, op);
        getOrCreate(checkpointUpdates, op.postId, () => []).push(op);
      }
    }
  }

  // Rule steps 2 and 3, in canonical order: ledger entries before checkpoints, ids by code units,
  // then the fields in order.
  const numbering: RecordNumbering = { next: state.logLength + 1, resolvedAt };
  const fields: FieldMerge[] = [];
  const records: ConflictResolutionRecord[] = [];
  const take = (merge: FieldMerge | undefined): void => {
    if (merge === undefined) return;
    fields.push(merge);
    if (merge.record !== undefined) records.push(merge.record);
  };
  for (const [entryId, edits] of sortedByKey(ledgerEdits)) {
    const entry = required(state.ledger.get(entryId), `a Pending_Op edits entry ${entryId}, which no Replica holds`);
    const voided = settleField('ledger-entry', entryId, 'voided', edits.voided, numbering);
    const noteOverride = settleField('ledger-entry', entryId, 'noteOverride', edits.noteOverride, numbering);
    take(voided);
    take(noteOverride);
    if (voided !== undefined) entry.voided = voided.value;
    if (noteOverride !== undefined) entry.noteOverride = noteOverride.value;
  }
  const checkpointMetadata: CheckpointMetadataMerge[] = [];
  for (const [postId, edits] of sortedByKey(checkpointEdits)) {
    const checkpoint = required(state.checkpoints.get(postId), `a Pending_Op updates post ${postId}, which no Replica holds`);
    const status = settleField('patrol-checkpoint', postId, 'status', edits.status, numbering);
    const note = settleField('patrol-checkpoint', postId, 'note', edits.note, numbering);
    take(status);
    take(note);
    // Edit metadata: the delivered update of this checkpoint with the highest clock, device-b on equal clocks.
    const metadata = metadataMerge(postId, checkpointUpdates.get(postId) ?? []);
    checkpointMetadata.push(metadata);
    state.checkpoints.set(postId, {
      ...checkpoint,
      status: status === undefined ? checkpoint.status : status.value,
      note: note === undefined ? checkpoint.note : note.value,
      ...metadata.metadata,
    });
  }

  // Both clocks become the greater of the two; both queues empty; the log gains the records.
  const clock = Math.max(state.clocks['device-a'], state.clocks['device-b']);
  for (const peer of PEERS) {
    state.clocks[peer] = clock;
    state.pending[peer].length = 0;
  }
  state.ritualInProgress = false;
  state.logLength += records.length;

  const replica = viewOfState(state);
  return Object.freeze({
    ordinal: ritual.ordinal,
    resolvedAt,
    mergedOpsCount: Object.freeze({ 'device-a': delivered['device-a'].length, 'device-b': delivered['device-b'].length }),
    records: Object.freeze(records),
    fields: Object.freeze(fields),
    checkpointMetadata: Object.freeze(checkpointMetadata),
    appendedIds: Object.freeze({
      'device-a': Object.freeze(appendedIds['device-a']),
      'device-b': Object.freeze(appendedIds['device-b']),
    }),
    ledgerIds: Object.freeze(replica.ledger.map((entry) => entry.id)),
    replica,
    clock,
  });
}

// ---------------------------------------------------------------------------
// The merge rule
// ---------------------------------------------------------------------------

type PeerEdits<V> = { [P in DevicePeerId]?: OracleEdit<V> };

interface RecordNumbering {
  /** n of the next record id, conflict-<n>. */
  next: number;
  readonly resolvedAt: EpochMillis;
}

/** Rule step 1: the op's edit of a field replaces its Peer's earlier edit of that field. */
function noteEdit<V>(edits: PeerEdits<V>, value: V | undefined, op: RecordedMutation): void {
  if (value === undefined) return;
  edits[op.peer] = Object.freeze({ peer: op.peer, clock: op.clock, value, stepIndex: op.step.index });
}

/** Rule steps 2 and 3 for one field; undefined when no Pending_Op set it. */
function settleField<E extends SyncedEntityType, F extends EditableField<E>>(
  entityType: E,
  entityId: string,
  field: F,
  lastEdits: PeerEdits<EditableFieldValue<E, F>>,
  numbering: RecordNumbering,
): FieldMergeOf<E, F> | undefined {
  const editA = lastEdits['device-a'];
  const editB = lastEdits['device-b'];
  const shared = { entityType, entityId, field, lastEdits: Object.freeze({ ...lastEdits }) };
  if (editA === undefined || editB === undefined) {
    const only = editA ?? editB;
    if (only === undefined) return undefined;
    return Object.freeze({ ...shared, outcome: 'one-sided', value: only.value, winner: undefined, tieBreak: false, record: undefined });
  }
  if (editA.value === editB.value) {
    return Object.freeze({ ...shared, outcome: 'equal-values', value: editA.value, winner: undefined, tieBreak: false, record: undefined });
  }
  const { winner, tieBreak } = lastWriterWins(editA, editB);
  const record: ConflictRecordOf<E, F> = Object.freeze({
    id: `conflict-${numbering.next}`,
    entityType,
    entityId,
    field,
    valueA: editA.value,
    valueB: editB.value,
    clockA: editA.clock,
    clockB: editB.clock,
    winnerDevice: winner.peer,
    winningValue: winner.value,
    policy: EDITABLE_FIELD_POLICY,
    reason: conflictReason(editA.clock, editB.clock, winner.peer),
    resolvedAt: numbering.resolvedAt,
  });
  numbering.next += 1;
  return Object.freeze({ ...shared, outcome: 'conflict', value: winner.value, winner, tieBreak, record });
}

/** Last-writer-wins by logical clock: the higher clock wins, and equal clocks pick device-b. */
function lastWriterWins<V>(editA: OracleEdit<V>, editB: OracleEdit<V>): { winner: OracleEdit<V>; tieBreak: boolean } {
  if (editA.clock > editB.clock) return { winner: editA, tieBreak: false };
  if (editB.clock > editA.clock) return { winner: editB, tieBreak: false };
  return { winner: editB, tieBreak: true };
}

/** A checkpoint's metadata: from its delivered update with the highest clock; equal clocks pick device-b. */
function metadataMerge(postId: string, updates: readonly RecordedCheckpointUpdate[]): CheckpointMetadataMerge {
  const highest = Math.max(...updates.map((update) => update.clock));
  const atHighest = updates.filter((update) => update.clock === highest);
  const source = required(
    atHighest.find((update) => update.peer === 'device-b') ?? atHighest[0],
    `post ${postId} has no delivered update`,
  );
  return Object.freeze({
    postId,
    stepIndex: source.step.index,
    tieBreak: atHighest.some((update) => update.peer !== source.peer),
    metadata: metadataOf(source),
  });
}

/**
 * The reason text of a record, written out from the design C8 templates (not taken from the
 * resolver). It names both clocks and the winner, and says "tie-break" exactly when the clocks are equal.
 */
export function conflictReason(clockA: number, clockB: number, winner: DevicePeerId): string {
  const clocks = `Last-writer-wins by logical clock: device-a edit at clock ${clockA}, device-b edit at clock ${clockB}.`;
  return clockA === clockB
    ? `${clocks} Equal clocks, so the tie-break rule picks device-b.`
    : `${clocks} ${winner} wins with the higher clock.`;
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

/** The ReplicaView of an engine Replica, to compare with RitualExpectation.replica. */
export function replicaView(replica: PeerSnapshot): ReplicaView {
  return Object.freeze({
    ledger: Object.freeze(
      [...replica.ledgerEntries].sort(byId).map((entry) => ledgerView(entry.id, entry.voided, entry.noteOverride)),
    ),
    checkpoints: Object.freeze(
      [...replica.checkpoints].sort(byId).map((checkpoint) =>
        checkpointView(checkpoint.id, checkpoint),
      ),
    ),
  });
}

function viewOfState(state: OracleState): ReplicaView {
  return Object.freeze({
    ledger: Object.freeze(
      sortedByKey(state.ledger).map(([id, fields]) => ledgerView(id, fields.voided, fields.noteOverride)),
    ),
    checkpoints: Object.freeze(sortedByKey(state.checkpoints).map(([id, checkpoint]) => checkpointView(id, checkpoint))),
  });
}

function ledgerView(id: string, voided: boolean, noteOverride: string | undefined): LedgerView {
  return Object.freeze(noteOverride === undefined ? { id, voided } : { id, voided, noteOverride });
}

function checkpointView(id: string, checkpoint: CheckpointState): CheckpointView {
  return Object.freeze({
    id,
    status: checkpoint.status,
    note: checkpoint.note,
    deviceId: checkpoint.deviceId,
    logicalClock: checkpoint.logicalClock,
    updatedAt: checkpoint.updatedAt,
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** The replay state of an In_Sync start: device-a's Replica is the shared state, and device-b's must equal it. */
function initialState(initial: EngineSnapshot): OracleState {
  const inSync =
    !initial.mergeRitualInProgress &&
    PEERS.every((peer) => initial.peers[peer].soulState === 'alive' && initial.peers[peer].pendingOpsCount === 0);
  if (!inSync) throw new OracleError('expectScenario: the recording must start In_Sync.');
  const viewA = replicaView(initial.peers['device-a']);
  if (JSON.stringify(viewA) !== JSON.stringify(replicaView(initial.peers['device-b']))) {
    throw new OracleError('expectScenario: the recording starts In_Sync with different Replicas.');
  }
  return {
    alive: { 'device-a': true, 'device-b': true },
    ritualInProgress: false,
    pending: { 'device-a': [], 'device-b': [] },
    ledger: new Map(viewA.ledger.map((entry) => [entry.id, { voided: entry.voided, noteOverride: entry.noteOverride }])),
    checkpoints: new Map(viewA.checkpoints.map(({ id, ...checkpoint }) => [id, checkpoint])),
    clocks: { 'device-a': initial.peers['device-a'].logicalClock, 'device-b': initial.peers['device-b'].logicalClock },
    logLength: initial.conflictAuditLog.length,
  };
}

/** A new entry's editable fields (Requirement 25.1): not voided, no noteOverride. */
function createdFields(): LedgerFields {
  return { voided: false, noteOverride: undefined };
}

/** The metadata an updateCheckpoint call writes: its Peer, its clock stamp, and its Time_Source value. */
function metadataOf(call: RecordedCheckpointUpdate): CheckpointMetadata {
  return {
    deviceId: call.peer,
    logicalClock: call.clock,
    updatedAt: onlyTimeValue(call.timeValues, `updateCheckpoint at step ${call.step.index}`),
  };
}

/** The single Time_Source value a call read; the design allows exactly one per checkpoint update and per completed ritual. */
function onlyTimeValue(values: readonly EpochMillis[], what: string): EpochMillis {
  const [value] = values;
  if (values.length !== 1 || value === undefined) {
    throw new OracleError(`expectScenario: ${what} read ${values.length} Time_Source values; the design allows exactly one.`);
  }
  return value;
}

function isMutation(step: RecordedStep): step is RecordedMutation {
  return step.kind === 'appendLedgerEntry' || step.kind === 'editLedgerMeta' || step.kind === 'updateCheckpoint';
}

function otherPeerOf(peer: DevicePeerId): DevicePeerId {
  return peer === 'device-a' ? 'device-b' : 'device-a';
}

function required<T>(value: T | undefined, problem: string): T {
  if (value === undefined) throw new OracleError(`expectScenario: ${problem}.`);
  return value;
}

function getOrCreate<V>(map: Map<string, V>, key: string, create: () => V): V {
  let value = map.get(key);
  if (value === undefined) {
    value = create();
    map.set(key, value);
  }
  return value;
}

/** Compares strings by UTF-16 code units, never by locale. */
function compareCodeUnits(x: string, y: string): number {
  return x < y ? -1 : x > y ? 1 : 0;
}

function byId(x: { readonly id: string }, y: { readonly id: string }): number {
  return compareCodeUnits(x.id, y.id);
}

function sortedByKey<V>(map: ReadonlyMap<string, V>): [string, V][] {
  return [...map].sort(([x], [y]) => compareCodeUnits(x, y));
}
