// Mock_Engine command property tests (design Testing Strategy): Properties 4 to 10.
//
// The shared helpers come first, then one section per property. The first line of each property
// test is its `Feature: revenant-foundation, Property N` tag. Every property runs generated command
// sequences (test/support/arbitraries.ts) on a fresh harness (test/support/harness.ts), whose
// counting Time_Source and manually released ritual wait keep every run free of real timers.

import fc from 'fast-check';
import { expect, test } from 'vitest';

import type {
  ConflictResolutionRecord,
  ConnectionSoulState,
  DevicePeerId,
  EngineErrorCode,
  EngineSnapshot,
  LedgerEntry,
  LedgerMetaPatch,
  MergeRitualSummary,
  NewLedgerEntryInput,
  PatrolCheckpoint,
  PeerSnapshot,
  SyncedEntityType,
  Unsubscribe,
} from '../src/index';
import { RevenantEngineError } from '../src/index';
import type {
  CommandKind,
  CommandSequenceOptions,
  EngineCommand,
  InvalidCall,
  MutationCommand,
  ReleaseRitualCommand,
} from './support/arbitraries';
import {
  commandArb,
  commandSequenceArb,
  describeCommand,
  engineCommandsArb,
  invalidCallArb,
  invalidPeerArb,
  ledgerInputArb,
  ledgerMetaPatchArb,
  LISTENER_SLOTS,
  MAX_SEQUENCE_LENGTH,
  mutationCommandArb,
  outageArb,
  peerArb,
  PEERS,
  SINGLE_COMMAND_WEIGHT,
} from './support/arbitraries';
import type {
  CommandResults,
  CountingListener,
  DelayMode,
  Harness,
  HarnessOptions,
  StepRecord,
} from './support/harness';
import { createHarness, isInSync, resolveTarget } from './support/harness';

// ---------------------------------------------------------------------------
// Shared helpers (Properties 4 to 10)
// ---------------------------------------------------------------------------

/** Generated cases per property: the design's floor (Testing Strategy, Iterations). */
const NUM_RUNS = 100;

/** Checks one step right after it ran. A failed `expect` fails the property. */
type StepCheck = (step: StepRecord) => void | Promise<void>;

interface EveryStepOptions {
  /** Shapes the generated sequences, as for commandSequenceArb. Default: its defaults, without outages. */
  readonly sequence?: CommandSequenceOptions;
  /** Configures each run's harness. Default: a manual ritual wait and the counting listener subscribed. */
  readonly harness?: HarnessOptions;
  /**
   * Whether a run that ends with a Merge Ritual still waiting releases it, as one more checked
   * step, so that every run ends with its merges done. Default true.
   */
  readonly finishRituals?: boolean;
}

const RELEASE_RITUAL: ReleaseRitualCommand = Object.freeze({ kind: 'releaseRitual' });

/**
 * A property over command sequences. Each run builds a fresh harness, gets that run's check from
 * `createCheck` (so a check can keep its own model of the run), and runs every generated command
 * as its own step, handing each StepRecord to the check before the next command runs. The
 * sequences are those of commandSequenceArb, as fc.commands items run through fc.asyncModelRun
 * (design Testing Strategy), so a failure shrinks to a short sequence and prints its replayPath.
 */
function everyStepProperty(createCheck: (harness: Harness) => StepCheck, options: EveryStepOptions = {}) {
  return fc.asyncProperty(engineCommandsArb<StepRecord>(options.sequence), async (commands) => {
    const harness = createHarness(options.harness);
    const check = createCheck(harness);
    await fc.asyncModelRun(() => ({ model: { onStep: check }, real: harness }), commands);
    if (options.finishRituals ?? true) {
      while (harness.delay.pendingWaits() > 0) await check(await harness.run(RELEASE_RITUAL));
    }
  });
}

/** Names a step in failure messages: its position in the run and the call it made. */
function stepLabel(step: StepRecord): string {
  return `step ${step.index} ${describeCommand(step.command)}`;
}

type MutationKind = MutationCommand['kind'];

/** The record of a step of one command kind. */
type StepOf<K extends CommandKind> = Extract<StepRecord, { readonly kind: K }>;

/** An accepted Mutation: its step, the acting Peer, and the entity the call resolved with. */
type AcceptedMutation = {
  [K in MutationKind]: {
    readonly kind: K;
    readonly step: StepOf<K>;
    readonly peer: DevicePeerId;
    readonly entity: CommandResults[K];
  };
}[MutationKind];

/** The entity type each Mutation kind changes. */
const ENTITY_TYPE_OF: { readonly [K in MutationKind]: SyncedEntityType } = {
  appendLedgerEntry: 'ledger-entry',
  editLedgerMeta: 'ledger-entry',
  updateCheckpoint: 'patrol-checkpoint',
};

/** The step as an accepted Mutation; undefined for every other step, rejected Mutations included. */
function acceptedMutation(step: StepRecord): AcceptedMutation | undefined {
  switch (step.kind) {
    case 'appendLedgerEntry':
      return step.outcome.status === 'resolved'
        ? { kind: step.kind, step, peer: acceptedPeer(step.command.peer), entity: step.outcome.value }
        : undefined;
    case 'editLedgerMeta':
      return step.outcome.status === 'resolved'
        ? { kind: step.kind, step, peer: acceptedPeer(step.command.peer), entity: step.outcome.value }
        : undefined;
    case 'updateCheckpoint':
      return step.outcome.status === 'resolved'
        ? { kind: step.kind, step, peer: acceptedPeer(step.command.peer), entity: step.outcome.value }
        : undefined;
    default:
      return undefined;
  }
}

/** The `peer` of an accepted call. The engine accepts only the two Peers, so any other value fails the property. */
function acceptedPeer(value: unknown): DevicePeerId {
  const peer = PEERS.find((candidate) => candidate === value);
  if (peer === undefined) throw new Error(`The engine accepted a call with peer ${fc.stringify(value)}.`);
  return peer;
}

function otherPeerOf(peer: DevicePeerId): DevicePeerId {
  return peer === 'device-a' ? 'device-b' : 'device-a';
}

/** The entity with this id in the Peer's replica, or undefined. */
function entityIn(
  snapshot: EngineSnapshot,
  peer: DevicePeerId,
  entityType: SyncedEntityType,
  id: string,
): LedgerEntry | PatrolCheckpoint | undefined {
  const replica = snapshot.peers[peer];
  const entities: readonly (LedgerEntry | PatrolCheckpoint)[] =
    entityType === 'ledger-entry' ? replica.ledgerEntries : replica.checkpoints;
  return entities.find((entity) => entity.id === id);
}

/** The fields a patch sets: its own keys whose value is not undefined, because undefined counts as unset. */
function fieldsSetBy(patch: unknown): readonly string[] {
  if (typeof patch !== 'object' || patch === null) return [];
  return Object.entries(patch)
    .filter(([, value]) => value !== undefined)
    .map(([field]) => field);
}

// ---------------------------------------------------------------------------
// Property 4: Mutations stamp clocks and route by connectivity
// ---------------------------------------------------------------------------

/**
 * The test's own account of what decides routing, kept from step outcomes alone: each Peer's
 * signal, whether a Merge Ritual is in progress, and each Peer's undelivered Mutations. It never
 * reads a Pending_Op count from the engine, so the counts it expects do not depend on the engine's.
 */
interface RoutingModel {
  /** Off from an accepted severSignal until an accepted restoreSignal or reset. */
  readonly signalOn: Record<DevicePeerId, boolean>;
  /** True from a trigger that leaves a ritual waiting until a release or fail step ends it. */
  ritual: boolean;
  /** Accepted Mutations since the last completed merge or reset that were not delivered In_Sync. */
  readonly pending: Record<DevicePeerId, number>;
  /** The stamp of the Peer's last queued edit of each editable field, by fieldKey; emptied with `pending`. */
  readonly stamps: Record<DevicePeerId, Map<string, number>>;
}

/** How often each case occurred over all runs; the test requires every count to be positive. */
interface RoutingCoverage {
  /** Accepted Mutations by kind: delivered In_Sync, queued while Partitioned, and queued during a ritual. */
  readonly routes: Record<'inSync' | 'partitioned' | 'duringRitual', Record<MutationKind, number>>;
  /** Queued edits whose patch set one field, and two fields (Requirement 27.4). */
  readonly queuedEditFields: { one: number; two: number };
  /**
   * Conflict records whose clocks were compared with the stamps of the queued edits they resolve,
   * by entity type. For a queued ledger edit these records are the only place its stamp shows.
   */
  readonly stampedRecords: Record<SyncedEntityType, number>;
  /** Completed merges and accepted resets: the two kinds of step that empty both queues. */
  completedMerges: number;
  resets: number;
  /** Rituals that ended without merging while Mutations were queued; those Mutations stay counted. */
  failedRituals: number;
}

function newRoutingModel(): RoutingModel {
  return {
    signalOn: { 'device-a': true, 'device-b': true },
    ritual: false,
    pending: { 'device-a': 0, 'device-b': 0 },
    stamps: { 'device-a': new Map(), 'device-b': new Map() },
  };
}

function newRoutingCoverage(): RoutingCoverage {
  const byKind = (): Record<MutationKind, number> => ({ appendLedgerEntry: 0, editLedgerMeta: 0, updateCheckpoint: 0 });
  return {
    routes: { inSync: byKind(), partitioned: byKind(), duringRitual: byKind() },
    queuedEditFields: { one: 0, two: 0 },
    stampedRecords: { 'ledger-entry': 0, 'patrol-checkpoint': 0 },
    completedMerges: 0,
    resets: 0,
    failedRituals: 0,
  };
}

/** In_Sync as the design's runtime model defines it: no ritual, both signals on, and both queues empty. */
function modelInSync(model: RoutingModel): boolean {
  return !model.ritual && PEERS.every((peer) => model.signalOn[peer] && model.pending[peer] === 0);
}

/** A key for one editable field of one entity. */
function fieldKey(entityType: SyncedEntityType, entityId: string, field: string): string {
  return JSON.stringify([entityType, entityId, field]);
}

function clearQueues(model: RoutingModel): void {
  for (const peer of PEERS) {
    model.pending[peer] = 0;
    model.stamps[peer].clear();
  }
}

/**
 * One run's check. An accepted Mutation is checked against the model's state before the call and
 * then recorded in the model; any other step only updates the model. After every step, both ways
 * of reading each Peer's Pending_Op count must equal the model's count (Requirements 22.8, 27.3).
 */
function routingCheck(harness: Harness, coverage: RoutingCoverage): StepCheck {
  const model = newRoutingModel();
  return (step) => {
    const label = stepLabel(step);
    const mutation = acceptedMutation(step);
    if (mutation === undefined) advanceRoutingModel(model, step, coverage, label);
    else checkAcceptedMutation(mutation, model, coverage, label);
    const snapshot = harness.engine.getSnapshot();
    for (const peer of PEERS) {
      const reported = harness.engine.getPendingOpsCount(peer);
      expect(reported, `after ${label}: getPendingOpsCount(${peer}) and the snapshot`).toBe(
        snapshot.peers[peer].pendingOpsCount,
      );
      expect(reported, `after ${label}: getPendingOpsCount(${peer}) and the undelivered Mutations`).toBe(
        model.pending[peer],
      );
    }
  };
}

/**
 * Requirements 24.1, 24.2, 27.1, 27.2, and 27.4 for one accepted Mutation, judged by the model's
 * state before the call. Then the model records the Mutation.
 */
function checkAcceptedMutation(
  mutation: AcceptedMutation,
  model: RoutingModel,
  coverage: RoutingCoverage,
  label: string,
): void {
  const { step, peer, entity } = mutation;
  const { before, after } = step;
  const other = otherPeerOf(peer);
  const entityType = ENTITY_TYPE_OF[mutation.kind];
  const inSync = modelInSync(model);
  expect(isInSync(before), `${label}: In_Sync before the call, by the snapshot and by the model`).toBe(inSync);

  // Requirement 24.1: the acting Peer's clock rises by exactly 1, and the Mutation carries the new
  // value. A ledger edit keeps the entry's creation clock, so its stamp shows only on delivery: as
  // the other Peer's clock when In_Sync, or in the conflict records of the merge (completeMerge).
  const clock = before.peers[peer].logicalClock + 1;
  expect(after.peers[peer].logicalClock, `${label}: ${peer} clock`).toBe(clock);
  if (mutation.kind !== 'editLedgerMeta') {
    expect(entity.logicalClock, `${label}: logicalClock of the result`).toBe(clock);
  }
  expect(entityIn(after, peer, entityType, entity.id), `${label}: the result in the ${peer} replica`).toStrictEqual(
    entity,
  );

  if (inSync) {
    // Requirements 27.1 and 24.2: both replicas hold the result at once, and the other Peer's clock
    // catches up. Nothing is queued, so the model's counts stay 0 and the count check confirms both.
    expect(entityIn(after, other, entityType, entity.id), `${label}: the result in the ${other} replica`).toStrictEqual(
      entity,
    );
    expect(after.peers[other].logicalClock, `${label}: ${other} clock`).toBe(
      Math.max(before.peers[other].logicalClock, clock),
    );
    coverage.routes.inSync[mutation.kind] += 1;
    return;
  }

  // Requirement 27.2: only the acting replica changes; the other Peer's replica and clock stay.
  expect(after.peers[other].ledgerEntries, `${label}: ${other} ledger`).toStrictEqual(before.peers[other].ledgerEntries);
  expect(after.peers[other].checkpoints, `${label}: ${other} checkpoints`).toStrictEqual(
    before.peers[other].checkpoints,
  );
  expect(after.peers[other].logicalClock, `${label}: ${other} clock`).toBe(before.peers[other].logicalClock);
  // Requirements 27.2 and 27.4: the Mutation is one Pending_Op of the acting Peer, whatever the
  // number of fields its patch sets. The count check after this step compares the engine's counts.
  model.pending[peer] += 1;
  coverage.routes[model.ritual ? 'duringRitual' : 'partitioned'][mutation.kind] += 1;
  if (mutation.kind === 'appendLedgerEntry') {
    expect(entityIn(after, other, entityType, entity.id), `${label}: the new entry in the ${other} replica`).toBe(
      undefined,
    );
    return;
  }
  const fields = fieldsSetBy(mutation.step.command.patch);
  for (const field of fields) model.stamps[peer].set(fieldKey(entityType, entity.id, field), clock);
  if (fields.length === 1) coverage.queuedEditFields.one += 1;
  if (fields.length === 2) coverage.queuedEditFields.two += 1;
}

/** Applies a step that is not an accepted Mutation to the model: signal changes, rituals, and resets. */
function advanceRoutingModel(model: RoutingModel, step: StepRecord, coverage: RoutingCoverage, label: string): void {
  switch (step.kind) {
    case 'severSignal':
    case 'restoreSignal':
      if (step.outcome.status === 'resolved') {
        model.signalOn[acceptedPeer(step.command.peer)] = step.kind === 'restoreSignal';
      }
      return;
    case 'triggerMergeRitual':
    case 'releaseRitual':
    case 'failRitual': {
      // With the manual wait, a trigger that starts or joins a ritual stays pending until a release
      // or fail step settles it: resolved when the merge completed, rejected when the ritual ended
      // without merging. A rejected trigger (PEER_UNDEAD) started nothing.
      const { outcome } = step;
      if (outcome.status === 'pending') {
        model.ritual = true;
      } else if (outcome.status === 'resolved') {
        completeMerge(model, outcome.value, coverage, label);
      } else if (outcome.status === 'rejected' && step.kind !== 'triggerMergeRitual') {
        // The queues stay as they were, so the model's counts do too.
        model.ritual = false;
        if (PEERS.some((peer) => model.pending[peer] > 0)) coverage.failedRituals += 1;
      }
      return;
    }
    case 'resetSampleData':
      if (step.outcome.status === 'resolved') {
        for (const peer of PEERS) model.signalOn[peer] = true;
        model.ritual = false;
        clearQueues(model);
        coverage.resets += 1;
      }
      return;
    default:
      // Rejected Mutations, getPendingOpsCount, and listener changes leave the model as it is.
      return;
  }
}

/**
 * A completed merge delivered every queued Mutation. Each conflict record it made names the clocks
 * of the two queued edits it resolved, which must be the stamps those edits got when they were
 * accepted (Requirement 24.1). Then both queues restart from 0.
 */
function completeMerge(
  model: RoutingModel,
  summary: MergeRitualSummary,
  coverage: RoutingCoverage,
  label: string,
): void {
  for (const record of summary.conflicts) {
    const key = fieldKey(record.entityType, record.entityId, record.field);
    const subject = `${label}: ${record.id} for ${key}`;
    expect(record.clockA, `${subject}: clockA, the stamp of the last queued device-a edit`).toBe(
      model.stamps['device-a'].get(key),
    );
    expect(record.clockB, `${subject}: clockB, the stamp of the last queued device-b edit`).toBe(
      model.stamps['device-b'].get(key),
    );
    coverage.stampedRecords[record.entityType] += 1;
  }
  model.ritual = false;
  clearQueues(model);
  coverage.completedMerges += 1;
}

test('Property 4: mutations stamp clocks and route by connectivity', async ({ annotate }) => {
  // Feature: revenant-foundation, Property 4: Mutations stamp clocks and route by connectivity
  // **Validates: Requirements 22.8, 24.1, 24.2, 27.1, 27.2, 27.3, 27.4**
  const coverage = newRoutingCoverage();
  // Outage items (sever, offline edits, restore, merge) make partitions common; single commands add
  // In_Sync work, Mutations during rituals, failed rituals, resets, and invalid calls.
  await fc.assert(
    everyStepProperty((harness) => routingCheck(harness, coverage), { sequence: { outageWeight: 3 } }),
    { numRuns: NUM_RUNS },
  );
  const tally = `coverage: ${JSON.stringify(coverage)}`;
  await annotate(tally);
  // Every route of every Mutation kind, both patch sizes, the stamp check for both entity types,
  // both ways of emptying the queues, and failed rituals that keep them all occurred.
  const counts = [
    ...Object.values(coverage.routes).flatMap((byKind) => Object.values(byKind)),
    ...Object.values(coverage.queuedEditFields),
    ...Object.values(coverage.stampedRecords),
    coverage.completedMerges,
    coverage.resets,
    coverage.failedRituals,
  ];
  expect(Math.min(...counts), tally).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------
// Property 5: Mutation results carry exactly the requested change
// ---------------------------------------------------------------------------

/** The engine mode a call ran in (design Engine runtime model), judged by the snapshot before it. */
type EngineMode = 'inSync' | 'partitioned' | 'duringRitual';

type EditKind = Exclude<MutationKind, 'appendLedgerEntry'>;

/** The accepted Mutations of some kinds. */
type AcceptedOf<K extends MutationKind> = Extract<AcceptedMutation, { readonly kind: K }>;

/** How often each case of an accepted edit occurred. */
interface EditCoverage {
  /** Patches that set one field, so the other field keeps its value. */
  oneField: number;
  /** Patches that set both editable fields. */
  twoFields: number;
  /** Patches that hold a field as undefined, which counts as unset, so that field keeps its value. */
  undefinedField: number;
  /**
   * Edits whose expected result would differ if it were built from the other replica's copy, or
   * whose target the other replica did not hold: the cases where only the acting replica's copy fits.
   */
  divergentTarget: number;
}

/** How often each case occurred over all runs; the test requires every count to be positive. */
interface ResultCoverage {
  /** Accepted Mutations by the engine mode before the call, then by kind. */
  readonly results: Record<EngineMode, Record<MutationKind, number>>;
  readonly edits: Record<EditKind, EditCoverage>;
  /**
   * Ledger edits of an entry with a noteOverride whose patch left noteOverride unset, by leaving the
   * key out or by holding it as undefined. The result must keep the entry's noteOverride.
   */
  readonly keptNoteOverride: { keyAbsent: number; keyUndefined: number };
}

function newResultCoverage(): ResultCoverage {
  const byKind = (): Record<MutationKind, number> => ({ appendLedgerEntry: 0, editLedgerMeta: 0, updateCheckpoint: 0 });
  const byCase = (): EditCoverage => ({ oneField: 0, twoFields: 0, undefinedField: 0, divergentTarget: 0 });
  return {
    results: { inSync: byKind(), partitioned: byKind(), duringRitual: byKind() },
    edits: { editLedgerMeta: byCase(), updateCheckpoint: byCase() },
    keptNoteOverride: { keyAbsent: 0, keyUndefined: 0 },
  };
}

function modeOf(before: EngineSnapshot): EngineMode {
  if (before.mergeRitualInProgress) return 'duringRitual';
  return isInSync(before) ? 'inSync' : 'partitioned';
}

function isMutationStep(step: StepRecord): step is StepOf<MutationKind> {
  return step.kind === 'appendLedgerEntry' || step.kind === 'editLedgerMeta' || step.kind === 'updateCheckpoint';
}

/** The own enumerable fields of a call argument or an entity; none for a value that is not an object. */
function fieldsOf(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null ? { ...value } : {};
}

/** The fields a patch sets, with their values; a field set to undefined is left out, as in fieldsSetBy. */
function setFieldsOf(patch: unknown): Readonly<Record<string, unknown>> {
  const given = fieldsOf(patch);
  return Object.fromEntries(fieldsSetBy(patch).map((field): [string, unknown] => [field, given[field]]));
}

/** Whether two flat objects, such as two entities, have the same own fields with the same values. */
function sameFields(x: object, y: object): boolean {
  const xFields = fieldsOf(x);
  const yFields = fieldsOf(y);
  const keys = Object.keys(xFields);
  return (
    keys.length === Object.keys(yFields).length &&
    keys.every((key) => Object.hasOwn(yFields, key) && Object.is(xFields[key], yFields[key]))
  );
}

/** The id an accepted edit passed. The engine accepts only string ids, so any other value fails the property. */
function acceptedTargetId(step: StepRecord): string {
  const id = step.targetId;
  if (typeof id !== 'string') throw new Error(`The engine accepted ${stepLabel(step)} with id ${fc.stringify(id)}.`);
  return id;
}

/**
 * "The Time_Source value of that call". appendLedgerEntry and updateCheckpoint read the Time_Source
 * exactly once (design mutation pipeline), so the step must have recorded exactly one value.
 */
function timeOfCall(step: StepRecord, label: string): number | undefined {
  expect(step.timeValues, `${label}: the Time_Source values the call read`).toHaveLength(1);
  return step.timeValues[0];
}

/**
 * One run's check. These runs generate no invalid calls, so every Mutation step is a valid call: a
 * Peer, a valid input or patch, and an index target, which always names an entity in the acting
 * replica. Each must resolve with the result Property 5 describes.
 */
function resultCheck(coverage: ResultCoverage): StepCheck {
  return (step) => {
    if (!isMutationStep(step)) return;
    const label = stepLabel(step);
    expect(step.outcome, `${label}: the outcome of a valid call`).toMatchObject({ status: 'resolved' });
    const mutation = acceptedMutation(step);
    if (mutation !== undefined) checkMutationResult(mutation, coverage, label);
  };
}

function checkMutationResult(mutation: AcceptedMutation, coverage: ResultCoverage, label: string): void {
  const { step, peer, entity } = mutation;
  coverage.results[modeOf(step.before)][mutation.kind] += 1;
  // P's new clock is its Logical_Clock once the call settled; Property 4 checks that it rose by exactly 1.
  const newClock = step.after.peers[peer].logicalClock;
  if (mutation.kind === 'appendLedgerEntry') checkAppendResult(mutation, newClock, label);
  else checkEditResult(mutation, newClock, coverage, label);
  // In every case, the resolved object is deep-equal to the copy now held in the acting replica.
  expect(
    entityIn(step.after, peer, ENTITY_TYPE_OF[mutation.kind], entity.id),
    `${label}: the ${peer} replica's copy after the call`,
  ).toStrictEqual(entity);
}

/** Requirements 25.1 and 25.2: the call resolves with the entry it added to the acting replica. */
function checkAppendResult(mutation: AcceptedOf<'appendLedgerEntry'>, newClock: number, label: string): void {
  const { step, peer, entity } = mutation;
  const input = fieldsOf(step.command.input);
  // Exactly these eight fields. toStrictEqual also fails on a noteOverride key whose value is undefined.
  expect(entity, `${label}: the created entry`).toStrictEqual({
    id: expect.any(String),
    amount: input.amount,
    type: input.type,
    note: input.note,
    deviceId: peer,
    logicalClock: newClock,
    createdAt: timeOfCall(step, label),
    voided: false,
  });
  // The entry is added to the acting replica, so no entry there had its id before the call.
  expect(
    entityIn(step.before, peer, 'ledger-entry', entity.id),
    `${label}: an entry with the new id in the ${peer} replica before the call`,
  ).toBe(undefined);
}

/**
 * Requirements 26.1 and 26.2: the call resolves with P's previous copy of the target, taken from the
 * acting replica before the call, with only the fields the patch sets replaced. A field the patch
 * holds as undefined keeps its value, and a missing noteOverride stays missing. A checkpoint edit
 * also sets deviceId, logicalClock, and updatedAt.
 */
function checkEditResult(
  mutation: AcceptedOf<EditKind>,
  newClock: number,
  coverage: ResultCoverage,
  label: string,
): void {
  const { step, peer, entity } = mutation;
  const entityType = ENTITY_TYPE_OF[mutation.kind];
  const targetId = acceptedTargetId(step);
  const previous = entityIn(step.before, peer, entityType, targetId);
  if (previous === undefined) {
    throw new Error(
      `${label}: the engine accepted an edit of ${fc.stringify(targetId)}, which the ${peer} replica did not hold.`,
    );
  }
  const { patch } = step.command;
  const metadata =
    mutation.kind === 'updateCheckpoint'
      ? { deviceId: peer, logicalClock: newClock, updatedAt: timeOfCall(step, label) }
      : {};
  const resultFrom = (copy: object): Readonly<Record<string, unknown>> => ({
    ...copy,
    ...setFieldsOf(patch),
    ...metadata,
  });
  const expected = resultFrom(previous);
  expect(entity, `${label}: the result, against the ${peer} replica's copy before the call`).toStrictEqual(expected);

  const counts = coverage.edits[mutation.kind];
  const given = fieldsOf(patch);
  const set = fieldsSetBy(patch);
  if (set.length === 1) counts.oneField += 1;
  if (set.length === 2) counts.twoFields += 1;
  if (Object.keys(given).length > set.length) counts.undefinedField += 1;
  const otherCopy = entityIn(step.before, otherPeerOf(peer), entityType, targetId);
  if (otherCopy === undefined || !sameFields(resultFrom(otherCopy), expected)) counts.divergentTarget += 1;
  if ('noteOverride' in previous && !set.includes('noteOverride')) {
    coverage.keptNoteOverride[Object.hasOwn(given, 'noteOverride') ? 'keyUndefined' : 'keyAbsent'] += 1;
  }
}

test('Property 5: mutation results carry exactly the requested change', async ({ annotate }) => {
  // Feature: revenant-foundation, Property 5: Mutation results carry exactly the requested change
  // **Validates: Requirements 25.1, 25.2, 26.1, 26.2**
  const coverage = newResultCoverage();
  // Outage items put Mutations in Partitioned states and during rituals; single commands add In_Sync
  // Mutations and resets. Invalid calls are left out, so every Mutation step is a valid call that
  // must resolve; an invalid call changes nothing (Property 6), so the runs reach the same states.
  await fc.assert(
    everyStepProperty(() => resultCheck(coverage), { sequence: { outageWeight: 3, weights: { invalid: 0 } } }),
    { numRuns: NUM_RUNS },
  );
  const tally = `coverage: ${JSON.stringify(coverage)}`;
  await annotate(tally);
  // Every Mutation kind in every mode, both patch sizes and undefined fields for both edit kinds,
  // targets where only the acting replica's copy gives the expected result, and both ways of
  // leaving an existing noteOverride unset occurred.
  const counts = [
    ...Object.values(coverage.results).flatMap((byKind) => Object.values(byKind)),
    ...Object.values(coverage.edits).flatMap((byCase) => Object.values(byCase)),
    ...Object.values(coverage.keptNoteOverride),
  ];
  expect(Math.min(...counts), tally).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------
// Property 6: Rejected commands change nothing
// ---------------------------------------------------------------------------

/**
 * The engine's command methods with every argument typed unknown, so an injected invalid call can
 * pass the generated invalid values. MockRevenantEngine is assignable without a cast because
 * TypeScript compares method parameters bivariantly (the same trick the harness uses).
 */
interface UncheckedEngine {
  severSignal(peer: unknown): Promise<void>;
  restoreSignal(peer: unknown): Promise<void>;
  getPendingOpsCount(peer: unknown): number;
  appendLedgerEntry(peer: unknown, input: unknown): Promise<LedgerEntry>;
  editLedgerMeta(peer: unknown, entryId: unknown, patch: unknown): Promise<LedgerEntry>;
  updateCheckpoint(peer: unknown, postId: unknown, patch: unknown): Promise<PatrolCheckpoint>;
}

/** The method name every rejection message starts with; for a command it is the command kind. */
type RejectingMethod =
  | 'severSignal'
  | 'restoreSignal'
  | 'getPendingOpsCount'
  | 'appendLedgerEntry'
  | 'editLedgerMeta'
  | 'updateCheckpoint'
  | 'triggerMergeRitual'
  | 'resetSampleData';

/** What a rejection must carry, and what its message must and must not name. */
interface RejectionExpectation {
  readonly code: EngineErrorCode;
  /** The RevenantEngineError.field, or undefined when the design names no single field at fault. */
  readonly field: string | undefined;
  readonly method: RejectingMethod;
  /** True only for getPendingOpsCount, which throws synchronously instead of rejecting a Promise. */
  readonly sync: boolean;
  /** Substrings the message must contain: the unknown id (quoted), or every undead peer. */
  readonly names: readonly string[];
  /** Peer ids the message must not contain: the alive peers, when PEER_UNDEAD names only some. */
  readonly absent: readonly string[];
}

/** One generated invalid call, with the setup its rejection needs on top of a prelude's state. */
type RejectionInjection =
  | { readonly family: 'stateless'; readonly call: InvalidCall }
  | {
      readonly family: 'merge-in-progress';
      readonly method: 'severSignal' | 'restoreSignal' | 'resetSampleData';
      readonly peer: DevicePeerId;
    }
  | { readonly family: 'peer-undead'; readonly sever: readonly DevicePeerId[] }
  | {
      readonly family: 'not-found-other-replica';
      readonly source: DevicePeerId;
      readonly input: NewLedgerEntryInput;
      readonly patch: LedgerMetaPatch;
    }
  | { readonly family: 'get-pending-ops'; readonly peer: unknown };

/** The three commands the engine rejects while a Merge Ritual is in progress (design C11). */
const MERGE_IN_PROGRESS_METHODS = ['severSignal', 'restoreSignal', 'resetSampleData'] as const;

/**
 * Invalid calls to inject after a prelude. The stateless family (invalidCallArb) carries its own
 * rejection and holds whatever state the prelude left; the other families name a state to reach
 * first: a ritual to hold open, peers to make undead, or an entry one replica never received.
 */
const rejectionInjectionArb: fc.Arbitrary<RejectionInjection> = fc.oneof(
  { weight: 5, arbitrary: invalidCallArb.map((call): RejectionInjection => ({ family: 'stateless', call })) },
  {
    weight: 3,
    arbitrary: fc
      .tuple(fc.constantFrom(...MERGE_IN_PROGRESS_METHODS), peerArb)
      .map(([method, peer]): RejectionInjection => ({ family: 'merge-in-progress', method, peer })),
  },
  {
    weight: 2,
    arbitrary: fc
      .constantFrom<readonly DevicePeerId[]>(['device-a'], ['device-b'], ['device-a', 'device-b'])
      .map((sever): RejectionInjection => ({ family: 'peer-undead', sever })),
  },
  {
    weight: 2,
    arbitrary: fc
      .tuple(peerArb, ledgerInputArb, ledgerMetaPatchArb)
      .map(
        ([source, input, patch]): RejectionInjection => ({ family: 'not-found-other-replica', source, input, patch }),
      ),
  },
  { weight: 1, arbitrary: invalidPeerArb.map((peer): RejectionInjection => ({ family: 'get-pending-ops', peer })) },
);

/** Generated cases for Property 6: above the design's floor, so every error code and family recurs. */
const REJECTION_NUM_RUNS = 300;

interface RejectionCoverage {
  /** Rejections seen per error code; every code must occur. */
  readonly byCode: Record<EngineErrorCode, number>;
  /** Stateless rejections per code; the three state-independent codes must occur. */
  readonly stateless: Record<EngineErrorCode, number>;
  /** MERGE_RITUAL_IN_PROGRESS rejections per command; all three commands must occur. */
  readonly mergeInProgress: Record<(typeof MERGE_IN_PROGRESS_METHODS)[number], number>;
  /** PEER_UNDEAD rejections naming one undead peer, and naming both. */
  readonly peerUndead: { one: number; two: number };
  /** NOT_FOUND for an id held only by the other replica. */
  notFoundOtherReplica: number;
  /** INVALID_PEER thrown synchronously by getPendingOpsCount. */
  getPendingOps: number;
}

function newRejectionCoverage(): RejectionCoverage {
  const byCode = (): Record<EngineErrorCode, number> => ({
    INVALID_PEER: 0,
    INVALID_INPUT: 0,
    NOT_FOUND: 0,
    PEER_UNDEAD: 0,
    MERGE_RITUAL_IN_PROGRESS: 0,
  });
  return {
    byCode: byCode(),
    stateless: byCode(),
    mergeInProgress: { severSignal: 0, restoreSignal: 0, resetSampleData: 0 },
    peerUndead: { one: 0, two: 0 },
    notFoundOtherReplica: 0,
    getPendingOps: 0,
  };
}

/** The two Logical_Clocks of a snapshot. */
function clocksOf(snapshot: EngineSnapshot): Record<DevicePeerId, number> {
  return {
    'device-a': snapshot.peers['device-a'].logicalClock,
    'device-b': snapshot.peers['device-b'].logicalClock,
  };
}

/** The two Pending_Op counts of a snapshot. */
function pendingOf(snapshot: EngineSnapshot): Record<DevicePeerId, number> {
  return {
    'device-a': snapshot.peers['device-a'].pendingOpsCount,
    'device-b': snapshot.peers['device-b'].pendingOpsCount,
  };
}

/** Asserts the value is a RevenantEngineError and returns it typed, so a test can read code and field. */
function expectEngineError(value: unknown, label: string): RevenantEngineError {
  expect(value, `${label}: a RevenantEngineError`).toBeInstanceOf(RevenantEngineError);
  if (!(value instanceof RevenantEngineError)) throw new Error('unreachable: not a RevenantEngineError');
  return value;
}

/**
 * Invokes a call expected to reject. Reports whether it threw synchronously (getPendingOpsCount) or
 * rejected a Promise, with the error. Throws when the call settles without error, which is a bug the
 * property should surface rather than swallow.
 */
async function captureRejection(invoke: () => unknown): Promise<{ readonly sync: boolean; readonly error: unknown }> {
  let returned: unknown;
  try {
    returned = invoke();
  } catch (error) {
    return { sync: true, error };
  }
  try {
    await returned;
  } catch (error) {
    return { sync: false, error };
  }
  throw new Error('expected the call to reject, but it settled without error');
}

/**
 * Runs one injected invalid call and checks Property 6: it rejects with the documented code, field,
 * and message, and then nothing changed. The snapshot reference, both Logical_Clocks, both
 * Pending_Op counts, the listener, the Time_Source, and the ritual wait are all exactly as before.
 */
async function runInjection(
  harness: Harness,
  invoke: () => unknown,
  expectation: RejectionExpectation,
  label: string,
): Promise<void> {
  const before = harness.engine.getSnapshot();
  const clocksBefore = clocksOf(before);
  const pendingBefore = pendingOf(before);
  const notificationsBefore = harness.listener.count;
  const timeCallsBefore = harness.now.calls;
  const waitsBefore = harness.delay.requested.length;
  const pendingWaitsBefore = harness.delay.pendingWaits();

  const { sync, error } = await captureRejection(invoke);

  // The rejection itself: synchronous only for getPendingOpsCount, with the documented code and field.
  expect(sync, `${label}: synchronous throw rather than a rejected Promise`).toBe(expectation.sync);
  const engineError = expectEngineError(error, label);
  expect(engineError.code, `${label}: code`).toBe(expectation.code);
  expect(engineError.field, `${label}: field`).toBe(expectation.field);
  // The message starts with the method name, names the field at fault, and names the id or undead peers.
  expect(engineError.message.startsWith(`${expectation.method}:`), `${label}: message starts with the method`).toBe(
    true,
  );
  if (expectation.field !== undefined) {
    expect(engineError.message, `${label}: message names the field ${expectation.field}`).toContain(expectation.field);
  }
  for (const name of expectation.names) {
    expect(engineError.message, `${label}: message names ${name}`).toContain(name);
  }
  for (const name of expectation.absent) {
    expect(engineError.message, `${label}: message does not name ${name}`).not.toContain(name);
  }

  // Nothing changed (Requirements 22.7, 24.5, 27.5): one frozen snapshot, unchanged by reference.
  const after = harness.engine.getSnapshot();
  expect(after, `${label}: same snapshot reference`).toBe(before);
  expect(harness.listener.count - notificationsBefore, `${label}: listener notifications`).toBe(0);
  expect(harness.now.calls - timeCallsBefore, `${label}: Time_Source reads`).toBe(0);
  expect(harness.delay.requested.length - waitsBefore, `${label}: new ritual waits`).toBe(0);
  expect(harness.delay.pendingWaits(), `${label}: pending ritual waits`).toBe(pendingWaitsBefore);
  expect(clocksOf(after), `${label}: logical clocks`).toStrictEqual(clocksBefore);
  expect(pendingOf(after), `${label}: pending op counts`).toStrictEqual(pendingBefore);
  for (const peer of PEERS) {
    expect(harness.engine.getPendingOpsCount(peer), `${label}: getPendingOpsCount(${peer})`).toBe(pendingBefore[peer]);
  }
}

/** The thunk that makes a stateless invalid call, resolving an index target against the current snapshot. */
function statelessInvoker(engine: UncheckedEngine, command: EngineCommand, snapshot: EngineSnapshot): () => unknown {
  switch (command.kind) {
    case 'severSignal':
      return () => engine.severSignal(command.peer);
    case 'restoreSignal':
      return () => engine.restoreSignal(command.peer);
    case 'getPendingOpsCount':
      return () => engine.getPendingOpsCount(command.peer);
    case 'appendLedgerEntry':
      return () => engine.appendLedgerEntry(command.peer, command.input);
    case 'editLedgerMeta': {
      const id = resolveTarget(snapshot, command.peer, 'ledger-entry', command.target);
      return () => engine.editLedgerMeta(command.peer, id, command.patch);
    }
    case 'updateCheckpoint': {
      const id = resolveTarget(snapshot, command.peer, 'patrol-checkpoint', command.target);
      return () => engine.updateCheckpoint(command.peer, id, command.patch);
    }
    default:
      throw new Error(`statelessInvoker: ${command.kind} is not an invalid-call command.`);
  }
}

/** The quoted id a stateless NOT_FOUND message names, taken from the id-target command. */
function statelessNotFoundNames(command: EngineCommand): readonly string[] {
  if ((command.kind === 'editLedgerMeta' || command.kind === 'updateCheckpoint') && command.target.by === 'id') {
    return [JSON.stringify(command.target.id)];
  }
  return [];
}

/** A call that is invalid in every state (invalidCallArb): inject it on whatever state the prelude left. */
async function applyStateless(harness: Harness, call: InvalidCall, coverage: RejectionCoverage): Promise<void> {
  const { command, expected } = call;
  const engine: UncheckedEngine = harness.engine;
  const invoke = statelessInvoker(engine, command, harness.engine.getSnapshot());
  await runInjection(
    harness,
    invoke,
    {
      code: expected.code,
      field: expected.field,
      method: command.kind as RejectingMethod,
      // getPendingOpsCount is the one command method that throws synchronously; the rest reject.
      sync: command.kind === 'getPendingOpsCount',
      names: expected.code === 'NOT_FOUND' ? statelessNotFoundNames(command) : [],
      absent: [],
    },
    `stateless ${describeCommand(command)}`,
  );
  coverage.byCode[expected.code] += 1;
  coverage.stateless[expected.code] += 1;
}

/** Hold a Merge Ritual open, then show sever/restore/reset are rejected with MERGE_RITUAL_IN_PROGRESS. */
async function applyMergeInProgress(
  harness: Harness,
  injection: Extract<RejectionInjection, { family: 'merge-in-progress' }>,
  coverage: RejectionCoverage,
): Promise<void> {
  // Reach a ritual in progress, its wait held open by the manual delay; reuse the prelude's if any.
  if (!harness.engine.getSnapshot().mergeRitualInProgress) {
    for (const peer of PEERS) {
      if (harness.engine.getSnapshot().peers[peer].soulState === 'undead') {
        await harness.run({ kind: 'restoreSignal', peer });
      }
    }
    await harness.run({ kind: 'triggerMergeRitual' });
  }
  expect(harness.engine.getSnapshot().mergeRitualInProgress, 'setup: a Merge Ritual is in progress').toBe(true);

  const { method, peer } = injection;
  const invoke =
    method === 'resetSampleData'
      ? () => harness.engine.resetSampleData()
      : method === 'severSignal'
        ? () => harness.engine.severSignal(peer)
        : () => harness.engine.restoreSignal(peer);
  await runInjection(
    harness,
    invoke,
    { code: 'MERGE_RITUAL_IN_PROGRESS', field: undefined, method, sync: false, names: [], absent: [] },
    `merge-in-progress ${method}`,
  );
  coverage.byCode.MERGE_RITUAL_IN_PROGRESS += 1;
  coverage.mergeInProgress[method] += 1;
}

/** Make one or both peers undead, then show triggerMergeRitual is rejected naming every undead peer. */
async function applyPeerUndead(
  harness: Harness,
  sever: readonly DevicePeerId[],
  coverage: RejectionCoverage,
): Promise<void> {
  // A trigger during a ritual joins it instead of rejecting, so clear any ritual the prelude left.
  await harness.finishRituals();
  for (const peer of sever) {
    if (harness.engine.getSnapshot().peers[peer].soulState !== 'undead') {
      await harness.run({ kind: 'severSignal', peer });
    }
  }
  const before = harness.engine.getSnapshot();
  const undead = PEERS.filter((peer) => before.peers[peer].soulState === 'undead');
  const alive = PEERS.filter((peer) => before.peers[peer].soulState === 'alive');
  expect(undead.length, 'setup: at least one peer is undead').toBeGreaterThan(0);
  await runInjection(
    harness,
    () => harness.engine.triggerMergeRitual(),
    { code: 'PEER_UNDEAD', field: undefined, method: 'triggerMergeRitual', sync: false, names: undead, absent: alive },
    `peer-undead (${undead.join(', ')} undead)`,
  );
  coverage.byCode.PEER_UNDEAD += 1;
  coverage.peerUndead[undead.length === 1 ? 'one' : 'two'] += 1;
}

/** Append on one peer while Partitioned, then edit that entry from the other peer: NOT_FOUND there. */
async function applyNotFoundOtherReplica(
  harness: Harness,
  injection: Extract<RejectionInjection, { family: 'not-found-other-replica' }>,
  coverage: RejectionCoverage,
): Promise<void> {
  await harness.finishRituals();
  const source = injection.source;
  const target = otherPeerOf(source);
  // The append must queue, so its entry reaches only the source replica: partition first if In_Sync.
  if (isInSync(harness.engine.getSnapshot())) {
    await harness.run({ kind: 'severSignal', peer: source });
  }
  const appendStep = await harness.run({ kind: 'appendLedgerEntry', peer: source, input: injection.input });
  if (appendStep.kind !== 'appendLedgerEntry') throw new Error('not-found setup: unexpected step kind.');
  if (appendStep.outcome.status !== 'resolved') throw new Error('not-found setup: the append was not accepted.');
  const id = appendStep.outcome.value.id;
  const snapshot = harness.engine.getSnapshot();
  expect(entityIn(snapshot, source, 'ledger-entry', id), 'setup: the entry is in the source replica').not.toBe(
    undefined,
  );
  expect(entityIn(snapshot, target, 'ledger-entry', id), 'setup: the entry is absent from the target replica').toBe(
    undefined,
  );
  await runInjection(
    harness,
    () => harness.engine.editLedgerMeta(target, id, injection.patch),
    {
      code: 'NOT_FOUND',
      field: 'entryId',
      method: 'editLedgerMeta',
      sync: false,
      names: [JSON.stringify(id), target],
      absent: [],
    },
    `not-found-other-replica editLedgerMeta(${target}, ${JSON.stringify(id)})`,
  );
  coverage.byCode.NOT_FOUND += 1;
  coverage.notFoundOtherReplica += 1;
}

/** getPendingOpsCount with an invalid peer throws INVALID_PEER synchronously and changes nothing. */
async function applyGetPendingOps(harness: Harness, peer: unknown, coverage: RejectionCoverage): Promise<void> {
  const engine: UncheckedEngine = harness.engine;
  await runInjection(
    harness,
    () => engine.getPendingOpsCount(peer),
    { code: 'INVALID_PEER', field: 'peer', method: 'getPendingOpsCount', sync: true, names: [], absent: [] },
    `get-pending-ops getPendingOpsCount(${fc.stringify(peer)})`,
  );
  coverage.byCode.INVALID_PEER += 1;
  coverage.getPendingOps += 1;
}

function applyInjection(harness: Harness, injection: RejectionInjection, coverage: RejectionCoverage): Promise<void> {
  switch (injection.family) {
    case 'stateless':
      return applyStateless(harness, injection.call, coverage);
    case 'merge-in-progress':
      return applyMergeInProgress(harness, injection, coverage);
    case 'peer-undead':
      return applyPeerUndead(harness, injection.sever, coverage);
    case 'not-found-other-replica':
      return applyNotFoundOtherReplica(harness, injection, coverage);
    case 'get-pending-ops':
      return applyGetPendingOps(harness, injection.peer, coverage);
  }
}

test('Property 6: rejected commands change nothing', async ({ annotate }) => {
  // Feature: revenant-foundation, Property 6: Rejected commands change nothing
  // **Validates: Requirements 21.7, 22.7, 23.5, 23.6, 24.5, 25.4, 25.5, 26.3, 26.4, 26.5, 26.6, 27.5, 28.9**
  const coverage = newRejectionCoverage();
  // A prelude with outages reaches In_Sync, Partitioned, and mid-ritual states, a populated audit
  // log, and queued Pending_Ops; the injection then makes one invalid call on top of that state.
  await fc.assert(
    fc.asyncProperty(commandSequenceArb({ outageWeight: 3 }), rejectionInjectionArb, async (prelude, injection) => {
      const harness = createHarness();
      await harness.runAll(prelude);
      await applyInjection(harness, injection, coverage);
      // Release any ritual still held open, so no run leaks a pending wait.
      await harness.finishRituals();
    }),
    { numRuns: REJECTION_NUM_RUNS },
  );
  const tally = `coverage: ${JSON.stringify(coverage)}`;
  await annotate(tally);
  // Every error code, every stateless code, every command blocked during a ritual, both undead
  // counts, the other-replica NOT_FOUND, and the synchronous getPendingOpsCount throw all occurred.
  const counts = [
    ...Object.values(coverage.byCode),
    coverage.stateless.INVALID_PEER,
    coverage.stateless.INVALID_INPUT,
    coverage.stateless.NOT_FOUND,
    ...Object.values(coverage.mergeInProgress),
    coverage.peerUndead.one,
    coverage.peerUndead.two,
    coverage.notFoundOtherReplica,
    coverage.getPendingOps,
  ];
  expect(Math.min(...counts), tally).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------
// Property 7: Signal commands are idempotent transitions
// ---------------------------------------------------------------------------

const SIGNAL_KINDS = ['severSignal', 'restoreSignal'] as const;

type SignalKind = (typeof SIGNAL_KINDS)[number];

/** A Peer's soul state outside a Merge Ritual, where it follows the Peer's signal alone. */
type SignalState = Exclude<ConnectionSoulState, 'resurrecting'>;

/** The soul state each signal command leaves its Peer in. A call that finds the Peer there already is a no-op. */
const TARGET_STATE: { readonly [K in SignalKind]: SignalState } = {
  severSignal: 'undead',
  restoreSignal: 'alive',
};

/** A checked signal call either changed its Peer's soul state or found the Peer in the target state already. */
type SignalCase = 'transition' | 'no-op';

/**
 * The signal call checked after a prelude, and the soul state its Peer starts from. When the
 * prelude left the Peer in the other state, one setup call flips its signal first, so every
 * command, Peer, and starting state recurs whatever the prelude did.
 */
interface SignalInjection {
  readonly kind: SignalKind;
  readonly peer: DevicePeerId;
  readonly from: SignalState;
}

const signalInjectionArb: fc.Arbitrary<SignalInjection> = fc.record({
  kind: fc.constantFrom(...SIGNAL_KINDS),
  peer: peerArb,
  from: fc.constantFrom<SignalState>('alive', 'undead'),
});

/** How often each case occurred over all runs; the test requires every count to be positive. */
interface SignalCoverage {
  /** Calls that changed the Peer's soul state (sever on alive, restore on undead), by command, then Peer. */
  readonly transitions: Record<SignalKind, Record<DevicePeerId, number>>;
  /** Calls that found the Peer in the target state (sever on undead, restore on alive), by command, then Peer. */
  readonly noOps: Record<SignalKind, Record<DevicePeerId, number>>;
  /**
   * Restores of an undead Peer by the queues at the call: the Peer's own Pending_Ops queued, which
   * must stay queued (Requirement 23.2); only the other Peer's queued; or none.
   */
  readonly restoreQueues: Record<'own' | 'otherOnly' | 'none', number>;
  /** Transitions made while the other Peer was undead, and while the audit log held records: state that must stay. */
  readonly transitionsWith: Record<'otherUndead' | 'auditLog', number>;
}

function newSignalCoverage(): SignalCoverage {
  const byPeer = (): Record<DevicePeerId, number> => ({ 'device-a': 0, 'device-b': 0 });
  return {
    transitions: { severSignal: byPeer(), restoreSignal: byPeer() },
    noOps: { severSignal: byPeer(), restoreSignal: byPeer() },
    restoreQueues: { own: 0, otherOnly: 0, none: 0 },
    transitionsWith: { otherUndead: 0, auditLog: 0 },
  };
}

/** The snapshot with one Peer's soul state replaced and everything else as it was. */
function withSoulState(snapshot: EngineSnapshot, peer: DevicePeerId, soulState: SignalState): EngineSnapshot {
  const peerSnapshot = (id: DevicePeerId): PeerSnapshot =>
    id === peer ? { ...snapshot.peers[id], soulState } : snapshot.peers[id];
  return { ...snapshot, peers: { 'device-a': peerSnapshot('device-a'), 'device-b': peerSnapshot('device-b') } };
}

/**
 * Checks Property 7 for one step and reports its case, when the step is a signal call with a valid
 * Peer made outside a Merge Ritual. Every other step returns undefined unchecked: the engine rejects
 * signal calls with an invalid peer or during a ritual, which Property 6 covers. Call it right after
 * the step, while the harness still shows the state the step left.
 */
function checkSignalStep(harness: Harness, step: StepRecord, coverage: SignalCoverage): SignalCase | undefined {
  if (step.kind !== 'severSignal' && step.kind !== 'restoreSignal') return undefined;
  const given: unknown = step.command.peer;
  const peer = PEERS.find((candidate) => candidate === given);
  if (peer === undefined || step.before.mergeRitualInProgress) return undefined;
  const label = stepLabel(step);
  const { kind, before, after } = step;
  const target = TARGET_STATE[kind];

  // In every case the call resolves with no value (Promise<void>), reads no Time_Source value, and
  // starts no Merge Ritual wait.
  expect(step.outcome, `${label}: outcome`).toStrictEqual({ status: 'resolved', value: undefined });
  expect(step.timeValues, `${label}: Time_Source values read`).toStrictEqual([]);
  expect(harness.delay.pendingWaits(), `${label}: pending ritual waits`).toBe(0);

  if (before.peers[peer].soulState === target) {
    // Requirements 23.3 and 23.4: severing an undead Peer or restoring an alive one completes
    // without changing any state, so the snapshot keeps its reference and no listener runs.
    expect(after, `${label}: snapshot reference after a no-op`).toBe(before);
    expect(step.notifications, `${label}: listener calls`).toBe(0);
    coverage.noOps[kind][peer] += 1;
    return 'no-op';
  }

  // Requirements 23.1 and 23.2: the Peer takes the target state and nothing else changes: not the
  // other Peer's soul state, either replica, either clock, either Pending_Op count (a restored Peer's
  // Pending_Ops stay queued for the next Merge Ritual, since live delivery does not resume, DD-9),
  // the audit log, or the ritual flag. One publication: a new snapshot, read by one listener call.
  expect(after, `${label}: snapshot reference after a transition`).not.toBe(before);
  expect(step.notifications, `${label}: listener calls`).toBe(1);
  expect(harness.listener.seen.at(-1), `${label}: the snapshot the listener read`).toBe(after);
  expect(after, `${label}: snapshot`).toStrictEqual(withSoulState(before, peer, target));
  expect(after.conflictAuditLog, `${label}: audit log reference`).toBe(before.conflictAuditLog);
  for (const id of PEERS) {
    expect(harness.engine.getPendingOpsCount(id), `${label}: getPendingOpsCount(${id})`).toBe(
      before.peers[id].pendingOpsCount,
    );
  }

  const other = otherPeerOf(peer);
  coverage.transitions[kind][peer] += 1;
  if (before.peers[other].soulState === 'undead') coverage.transitionsWith.otherUndead += 1;
  if (before.conflictAuditLog.length > 0) coverage.transitionsWith.auditLog += 1;
  if (kind === 'restoreSignal') {
    const queues =
      before.peers[peer].pendingOpsCount > 0 ? 'own' : before.peers[other].pendingOpsCount > 0 ? 'otherOnly' : 'none';
    coverage.restoreQueues[queues] += 1;
  }
  return 'transition';
}

/**
 * Runs the injected call on the state the prelude left, with no Merge Ritual in progress. A setup
 * call first flips the Peer's signal when needed, and is checked as a transition. Then the injected
 * call runs and must be checked as the case its command and starting state give.
 */
async function runSignalInjection(
  harness: Harness,
  injection: SignalInjection,
  coverage: SignalCoverage,
): Promise<void> {
  const { kind, peer, from } = injection;
  expect(harness.engine.getSnapshot().mergeRitualInProgress, 'setup: mergeRitualInProgress after the prelude').toBe(
    false,
  );
  if (harness.engine.getSnapshot().peers[peer].soulState !== from) {
    const flip = await harness.run({ kind: from === 'undead' ? 'severSignal' : 'restoreSignal', peer });
    expect(checkSignalStep(harness, flip, coverage), `setup ${stepLabel(flip)}`).toBe('transition');
  }
  expect(harness.engine.getSnapshot().peers[peer].soulState, `setup: ${peer} starts ${from}`).toBe(from);
  const step = await harness.run({ kind, peer });
  const expected: SignalCase = TARGET_STATE[kind] === from ? 'no-op' : 'transition';
  expect(checkSignalStep(harness, step, coverage), `injected ${stepLabel(step)}`).toBe(expected);
}

test('Property 7: signal commands are idempotent transitions', async ({ annotate }) => {
  // Feature: revenant-foundation, Property 7: Signal commands are idempotent transitions
  // **Validates: Requirements 23.1, 23.2, 23.3, 23.4**
  const coverage = newSignalCoverage();
  // A prelude with outages reaches In_Sync and Partitioned states, undead Peers, queued Pending_Ops,
  // and a populated audit log, and every signal call it makes outside a Merge Ritual is checked as it
  // runs. Then any ritual still open is finished, and the injected call is checked on that state.
  await fc.assert(
    fc.asyncProperty(
      engineCommandsArb<StepRecord>({ outageWeight: 3 }),
      signalInjectionArb,
      async (commands, injection) => {
        const harness = createHarness();
        const onStep: StepCheck = (step) => {
          checkSignalStep(harness, step, coverage);
        };
        await fc.asyncModelRun(() => ({ model: { onStep }, real: harness }), commands);
        await harness.finishRituals();
        await runSignalInjection(harness, injection, coverage);
      },
    ),
    { numRuns: NUM_RUNS },
  );
  const tally = `coverage: ${JSON.stringify(coverage)}`;
  await annotate(tally);
  // Both commands for both Peers as transitions and as no-ops, restores with the Peer's own
  // Pending_Ops, with only the other Peer's, and with none, and transitions made while the other
  // Peer was undead and while the audit log held records all occurred.
  const counts = [
    ...Object.values(coverage.transitions).flatMap((byPeer) => Object.values(byPeer)),
    ...Object.values(coverage.noOps).flatMap((byPeer) => Object.values(byPeer)),
    ...Object.values(coverage.restoreQueues),
    ...Object.values(coverage.transitionsWith),
  ];
  expect(Math.min(...counts), tally).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------
// Property 8: Replica invariants hold after every step
// ---------------------------------------------------------------------------

/** The fields of a ledger entry that keep their values from creation (Requirement 25.6), in contract order. */
const CREATION_FIELDS = [
  'id',
  'amount',
  'type',
  'note',
  'deviceId',
  'logicalClock',
  'createdAt',
] as const satisfies readonly (keyof LedgerEntry)[];

type CreationField = (typeof CREATION_FIELDS)[number];

/** A replica's copy of an entry as the test first observed it there, and when. */
interface Sighting {
  /** A field-by-field copy made at the first observation, so no later change to the engine's object reaches it. */
  readonly entry: LedgerEntry;
  /** Where the entry first showed: "in the initial snapshot" or "after step N <call>". */
  readonly when: string;
}

/**
 * The test's own record of each replica's ledger since the last accepted reset: a copy of every
 * entry as first observed in that replica, by id. Its keys are the ids that replica must keep
 * (Requirement 25.7). It is built from snapshots alone, never from engine internals. An accepted
 * resetSampleData() empties it; a rejected one, during a Merge Ritual, ran nothing and leaves it.
 */
type LedgerHistory = Record<DevicePeerId, Map<string, Sighting>>;

/** What one snapshot showed: the breaches of Property 8, and the counts the coverage needs. */
interface ReplicaObservation {
  /** Every breach found, as readable text; empty when every invariant held. */
  readonly violations: readonly string[];
  /** Per replica, the entries this snapshot showed there for the first time. */
  readonly firstSeen: Record<DevicePeerId, number>;
  /** Created entries (not seeds) held by both replicas: the cross-replica comparisons that can fail. */
  readonly sharedCreated: number;
  /** Entries held by one replica only. */
  readonly oneSided: number;
  /** Entries whose voided or noteOverride differ from their first observation in that replica. */
  readonly edited: number;
  /** Per replica, the highest logicalClock among its ledger entries and checkpoints. */
  readonly maxEntityClock: Record<DevicePeerId, number>;
}

/** How often each case occurred over all runs; the test requires every count to be positive. */
interface ReplicaCoverage {
  /** Checked steps by the engine mode before the step. */
  readonly steps: Record<EngineMode, number>;
  /** Release steps whose ritual merged: the steps that deliver entries between the replicas. */
  completedMerges: number;
  /** Created entries held by both replicas, counted once per check. */
  sharedCreated: number;
  /** Checks after which some entry was held by one replica only. */
  divergedSteps: number;
  /** Entries first observed in a replica at a completed merge, which delivered them from the other replica. */
  gainedThroughMerge: number;
  /** Entries whose voided or noteOverride had changed since their first observation, counted once per check. */
  editedEntries: number;
  /**
   * Peers whose replica after a step held an entity with a logicalClock above the Peer's clock before
   * the step, so the clock had to rise: by the Peer's own Mutation, by an In_Sync delivery of the
   * other Peer's Mutation, or by a completed merge.
   */
  readonly clockRaised: Record<'ownMutation' | 'delivery' | 'merge', number>;
  /**
   * Resets while the history held created entries: accepted ones, which empty it, and rejected ones
   * (during a Merge Ritual), after which every one of those entries must still be there.
   */
  readonly resets: { accepted: number; rejected: number };
  /** Rituals that ended without merging while some entry was held by one replica only. */
  failedRitualsWithDivergence: number;
}

function newReplicaCoverage(): ReplicaCoverage {
  return {
    steps: { inSync: 0, partitioned: 0, duringRitual: 0 },
    completedMerges: 0,
    sharedCreated: 0,
    divergedSteps: 0,
    gainedThroughMerge: 0,
    editedEntries: 0,
    clockRaised: { ownMutation: 0, delivery: 0, merge: 0 },
    resets: { accepted: 0, rejected: 0 },
    failedRitualsWithDivergence: 0,
  };
}

/** The creation fields whose values differ between two copies of an entry, compared with Object.is. */
function differingCreationFields(x: LedgerEntry, y: LedgerEntry): readonly CreationField[] {
  return CREATION_FIELDS.filter((field) => !Object.is(x[field], y[field]));
}

/**
 * Checks Property 8 on one snapshot against the history, then adds to the history the entries the
 * snapshot shows for the first time. For each replica: its ledger ids are unique (Requirement
 * 25.3); every entry in its history is still there (25.7) with the creation fields it was first
 * observed with (25.6); and its Peer's Logical_Clock is at least the logicalClock of every ledger
 * entry and checkpoint it holds (24.4). Across the replicas, an id held by both names entries with
 * the same creation fields (25.3). Seed ids only sort entries for the coverage.
 */
function observeReplicas(
  snapshot: EngineSnapshot,
  history: LedgerHistory,
  seedIds: ReadonlySet<string>,
  when: string,
): ReplicaObservation {
  const violations: string[] = [];
  const held: Record<DevicePeerId, Map<string, LedgerEntry>> = { 'device-a': new Map(), 'device-b': new Map() };
  const firstSeen: Record<DevicePeerId, number> = { 'device-a': 0, 'device-b': 0 };
  const maxEntityClock: Record<DevicePeerId, number> = { 'device-a': 0, 'device-b': 0 };
  let edited = 0;

  for (const peer of PEERS) {
    const replica = snapshot.peers[peer];
    const entries = held[peer];
    for (const entry of replica.ledgerEntries) {
      if (entries.has(entry.id)) {
        violations.push(`${peer} replica: ledger id ${JSON.stringify(entry.id)} appears more than once`);
      } else {
        entries.set(entry.id, entry);
      }
    }

    const sightings = history[peer];
    for (const [id, first] of sightings) {
      const entry = entries.get(id);
      if (entry === undefined) {
        violations.push(`${peer} replica: entry ${JSON.stringify(id)}, first observed there ${first.when}, is gone`);
        continue;
      }
      for (const field of differingCreationFields(entry, first.entry)) {
        violations.push(
          `${peer} replica: entry ${JSON.stringify(id)} has ${field} ${fc.stringify(entry[field])}, ` +
            `first observed there ${first.when} as ${fc.stringify(first.entry[field])}`,
        );
      }
      if (entry.voided !== first.entry.voided || entry.noteOverride !== first.entry.noteOverride) edited += 1;
    }
    for (const [id, entry] of entries) {
      if (sightings.has(id)) continue;
      sightings.set(id, { entry: { ...entry }, when });
      firstSeen[peer] += 1;
    }

    const clock = replica.logicalClock;
    let highest = Number.NEGATIVE_INFINITY;
    const checkClock = (kind: string, entity: { readonly id: string; readonly logicalClock: number }): void => {
      highest = Math.max(highest, entity.logicalClock);
      if (entity.logicalClock > clock) {
        violations.push(
          `${peer} replica: ${kind} ${JSON.stringify(entity.id)} has logicalClock ${entity.logicalClock}, ` +
            `above the ${peer} Logical_Clock ${clock}`,
        );
      }
    };
    for (const entry of replica.ledgerEntries) checkClock('ledger entry', entry);
    for (const checkpoint of replica.checkpoints) checkClock('checkpoint', checkpoint);
    maxEntityClock[peer] = highest;
  }

  let sharedCreated = 0;
  let oneSided = 0;
  const heldA = held['device-a'];
  const heldB = held['device-b'];
  for (const [id, entryA] of heldA) {
    const entryB = heldB.get(id);
    if (entryB === undefined) {
      oneSided += 1;
      continue;
    }
    for (const field of differingCreationFields(entryA, entryB)) {
      violations.push(
        `entry ${JSON.stringify(id)} has ${field} ${fc.stringify(entryA[field])} in the device-a replica ` +
          `and ${fc.stringify(entryB[field])} in the device-b replica`,
      );
    }
    if (!seedIds.has(id)) sharedCreated += 1;
  }
  for (const id of heldB.keys()) {
    if (!heldA.has(id)) oneSided += 1;
  }

  return { violations, firstSeen, sharedCreated, oneSided, edited, maxEntityClock };
}

/** Whether the history holds an entry that is not a seed, which only a reset may drop. */
function historyHoldsCreated(history: LedgerHistory, seedIds: ReadonlySet<string>): boolean {
  return PEERS.some((peer) => [...history[peer].keys()].some((id) => !seedIds.has(id)));
}

/**
 * One run's check. The history starts from the initial snapshot, which is checked as well, and the
 * snapshot after every step is checked against it: Mutations, signal changes, rituals that start,
 * merge, or fail, steps during an open ritual, resets, and rejected calls alike.
 */
function replicaCheck(harness: Harness, coverage: ReplicaCoverage): StepCheck {
  const history: LedgerHistory = { 'device-a': new Map(), 'device-b': new Map() };
  const initial = harness.engine.getSnapshot();
  const seedIds: ReadonlySet<string> = new Set(initial.peers['device-a'].ledgerEntries.map((entry) => entry.id));
  const start = observeReplicas(initial, history, seedIds, 'in the initial snapshot');
  expect(start.violations, 'the initial snapshot: Property 8 violations').toStrictEqual([]);
  return (step) => {
    const label = stepLabel(step);
    if (step.kind === 'resetSampleData') {
      const holdsCreated = historyHoldsCreated(history, seedIds);
      if (step.outcome.status === 'resolved') {
        // resetSampleData() ran, so no entry observed before it has to stay (Requirement 25.7).
        for (const peer of PEERS) history[peer].clear();
        if (holdsCreated) coverage.resets.accepted += 1;
      } else if (holdsCreated) {
        // A rejected reset (MERGE_RITUAL_IN_PROGRESS) ran nothing, so the history stays in force.
        coverage.resets.rejected += 1;
      }
    }
    const observation = observeReplicas(step.after, history, seedIds, `after ${label}`);
    expect(observation.violations, `after ${label}: Property 8 violations`).toStrictEqual([]);
    countReplicaCoverage(step, observation, coverage);
  };
}

function countReplicaCoverage(step: StepRecord, observation: ReplicaObservation, coverage: ReplicaCoverage): void {
  coverage.steps[modeOf(step.before)] += 1;
  coverage.sharedCreated += observation.sharedCreated;
  coverage.editedEntries += observation.edited;
  if (observation.oneSided > 0) coverage.divergedSteps += 1;
  const merged = step.kind === 'releaseRitual' && step.outcome.status === 'resolved';
  if (merged) {
    coverage.completedMerges += 1;
    coverage.gainedThroughMerge += observation.firstSeen['device-a'] + observation.firstSeen['device-b'];
  }
  if (step.kind === 'failRitual' && step.outcome.status === 'rejected' && observation.oneSided > 0) {
    coverage.failedRitualsWithDivergence += 1;
  }
  const mutation = acceptedMutation(step);
  for (const peer of PEERS) {
    if (observation.maxEntityClock[peer] <= step.before.peers[peer].logicalClock) continue;
    if (merged) coverage.clockRaised.merge += 1;
    else if (mutation !== undefined) coverage.clockRaised[mutation.peer === peer ? 'ownMutation' : 'delivery'] += 1;
  }
}

test('Property 8: replica invariants hold after every step', async ({ annotate }) => {
  // Feature: revenant-foundation, Property 8: Replica invariants hold after every step
  // **Validates: Requirements 24.4, 25.3, 25.6, 25.7**
  const coverage = newReplicaCoverage();
  // Outage items partition the Peers, append and edit offline, and merge or fail the ritual; single
  // commands add In_Sync deliveries, Mutations during rituals, and invalid calls. Resets weigh 4
  // instead of 1, so accepted resets are common and enough land during an open ritual to be rejected
  // (measured: 12 to 21 rejected resets with created entries in the history per 100 runs).
  await fc.assert(
    everyStepProperty((harness) => replicaCheck(harness, coverage), {
      sequence: { outageWeight: 3, weights: { resetSampleData: 4 } },
    }),
    { numRuns: NUM_RUNS },
  );
  const tally = `coverage: ${JSON.stringify(coverage)}`;
  await annotate(tally);
  // Steps in every engine mode, completed merges, created entries shared and held by one replica,
  // entries gained through merges, edited entries, every way a clock had to rise, accepted and
  // rejected resets with created entries in the history, and failed rituals with diverged
  // replicas all occurred.
  const counts = [
    ...Object.values(coverage.steps),
    coverage.completedMerges,
    coverage.sharedCreated,
    coverage.divergedSteps,
    coverage.gainedThroughMerge,
    coverage.editedEntries,
    ...Object.values(coverage.clockRaised),
    ...Object.values(coverage.resets),
    coverage.failedRitualsWithDivergence,
  ];
  expect(Math.min(...counts), tally).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------
// Property 9: Snapshot references and notifications track state changes exactly
// ---------------------------------------------------------------------------

/** Kinds that never publish (design C11): a read, and the harness's listener steps, which change no engine state. */
type QuietKind = 'getPendingOpsCount' | 'subscribe' | 'unsubscribe';

/** Kinds whose accepted calls publish, except the documented no-ops. */
type PublishingKind = Exclude<CommandKind, QuietKind>;

function canPublish(kind: CommandKind): kind is PublishingKind {
  return kind !== 'getPendingOpsCount' && kind !== 'subscribe' && kind !== 'unsubscribe';
}

/** How a step's call ended, as the harness records it. */
type OutcomeStatus = StepRecord['outcome']['status'];

/** Why a call of a kind that can publish published nothing. */
type SilentReason = 'rejected' | 'noOp' | 'joined' | 'skipped';

/** What one step must show: how its call ends, and how many snapshots it publishes. */
interface ExpectedStep {
  readonly status: OutcomeStatus;
  /** 2 only for a trigger whose ritual starts and completes inside the call, which an immediate wait allows. */
  readonly publications: 0 | 1 | 2;
  /** Set when a call of a kind that can publish publishes nothing. */
  readonly silentBecause?: SilentReason;
}

/**
 * The test's own account of the state that decides publications, kept from the commands and the
 * design's command table (design C11) alone: each Peer's signal, and whether a Merge Ritual is in
 * progress. It never reads the engine's snapshot.
 */
interface PublicationModel {
  readonly delayMode: DelayMode;
  /** Off from an accepted severSignal until an accepted restoreSignal or reset. */
  readonly signalOn: Record<DevicePeerId, boolean>;
  /** True from a trigger that starts a ritual with a manual wait until the step that releases or fails it. */
  ritual: boolean;
}

/**
 * The design's command table applied to one step, from the model's state before the call: the
 * outcome the step must have and the number of publications it must show. It also updates the
 * model. Whether a Mutation's arguments are valid is Property 6's subject, so a Mutation's outcome
 * decides whether it was accepted; an accepted Mutation publishes once in every mode.
 */
function expectedStep(model: PublicationModel, step: StepRecord): ExpectedStep {
  switch (step.kind) {
    case 'severSignal':
    case 'restoreSignal': {
      const given: unknown = step.command.peer;
      const peer = PEERS.find((candidate) => candidate === given);
      // INVALID_PEER, then MERGE_RITUAL_IN_PROGRESS.
      if (peer === undefined || model.ritual) return { status: 'rejected', publications: 0, silentBecause: 'rejected' };
      const on = step.kind === 'restoreSignal';
      // The documented no-ops: severing an undead Peer, and restoring an alive one.
      if (model.signalOn[peer] === on) return { status: 'resolved', publications: 0, silentBecause: 'noOp' };
      model.signalOn[peer] = on;
      return { status: 'resolved', publications: 1 };
    }
    case 'getPendingOpsCount': {
      const given: unknown = step.command.peer;
      return { status: PEERS.some((peer) => peer === given) ? 'resolved' : 'rejected', publications: 0 };
    }
    case 'appendLedgerEntry':
    case 'editLedgerMeta':
    case 'updateCheckpoint':
      return step.outcome.status === 'resolved'
        ? { status: 'resolved', publications: 1 }
        : { status: 'rejected', publications: 0, silentBecause: 'rejected' };
    case 'triggerMergeRitual':
      // During a ritual the call returns that ritual's Promise: no new ritual and no publication.
      if (model.ritual) return { status: 'pending', publications: 0, silentBecause: 'joined' };
      // PEER_UNDEAD.
      if (!PEERS.every((peer) => model.signalOn[peer])) {
        return { status: 'rejected', publications: 0, silentBecause: 'rejected' };
      }
      // A ritual publishes when it starts (both Peers resurrecting) and when it ends. An immediate
      // wait ends it inside the call; a manual wait holds it open until a release or fail step.
      if (model.delayMode === 'immediate') return { status: 'resolved', publications: 2 };
      model.ritual = true;
      return { status: 'pending', publications: 1 };
    case 'releaseRitual':
    case 'failRitual':
      // With no ritual waiting, the harness calls nothing.
      if (!model.ritual) return { status: 'skipped', publications: 0, silentBecause: 'skipped' };
      // The ritual's second publication: merged, or ended without merging.
      model.ritual = false;
      return { status: step.kind === 'releaseRitual' ? 'resolved' : 'rejected', publications: 1 };
    case 'resetSampleData':
      if (model.ritual) return { status: 'rejected', publications: 0, silentBecause: 'rejected' };
      // A reset is never a no-op: it publishes whatever the state before it.
      for (const peer of PEERS) model.signalOn[peer] = true;
      return { status: 'resolved', publications: 1 };
    case 'subscribe':
    case 'unsubscribe':
      return { status: 'resolved', publications: 0 };
  }
}

/**
 * A listener call the test makes itself, on one slot's listener function. The harness's counting
 * listener keeps only the unsubscribe function from its last subscribe and calls it once; the test
 * keeps every function it gets back and may call any of them again, so it also makes stale calls:
 * calls of a function whose registration has ended, including after the listener subscribed anew.
 */
type ListenerCall =
  | { readonly kind: 'subscribe'; readonly slot: number }
  /** `back` picks a function the test holds for the slot, counting back from the newest, modulo the number held. */
  | { readonly kind: 'unsubscribe'; readonly slot: number; readonly back: number };

function describeListenerCall(call: ListenerCall): string {
  return call.kind === 'subscribe'
    ? `testSubscribe(slot ${call.slot})`
    : `testUnsubscribe(slot ${call.slot}, back ${call.back})`;
}

/** An unsubscribe function as the model sees it: the registration it was returned for, and how. */
interface Handle {
  /** The model's id of the registration that was current when subscribe returned the function. */
  readonly registration: number;
  /** True when subscribe found the listener registered already, so the function belongs to that registration. */
  readonly duplicate: boolean;
}

/** An unsubscribe function the test got from its own subscribe call. */
interface TestHandle extends Handle {
  readonly unsubscribe: Unsubscribe;
}

/** What a subscribe call did: the slot's first registration, a new one after an earlier one ended, or nothing. */
type SubscribeEffect = 'first' | 'again' | 'duplicate';

/**
 * What calling an unsubscribe function did: it ended the listener's current registration, or it
 * changed nothing because its own registration had ended, while the listener had no registration
 * or a newer one.
 */
type UnsubscribeEffect = 'ended' | 'staleNotSubscribed' | 'staleResubscribed';

/** One slot: the harness's counting listener for it, and the model of that listener's registration. */
interface SlotState {
  readonly slot: number;
  readonly listener: CountingListener;
  /** Calls of the listener the checks have accounted for. */
  calls: number;
  /** The model's id of the listener's current registration, or null while it has none. */
  current: number | null;
  /** Registrations so far, ended or current. */
  registrations: number;
  /** The function the counting listener holds from its last subscribe step, or null when it holds none. */
  harnessHandle: Handle | null;
  /** Every function the test's own subscribe calls returned for the slot, oldest first. */
  readonly testHandles: TestHandle[];
}

/** How often each case occurred over all runs; the test requires every count to be positive. */
interface NotificationCoverage {
  /** Steps that published, by kind. */
  readonly published: Record<PublishingKind, number>;
  /** Steps that published nothing, by kind. */
  readonly silent: Record<CommandKind, number>;
  /** Silent steps of kinds that can publish, by reason. */
  readonly silentBecause: Record<SilentReason, number>;
  /** Steps that published twice: a ritual that started and completed inside its trigger call. */
  twoPublicationSteps: number;
  /** Publications by the number of listeners subscribed at them. */
  readonly publications: Record<'unobserved' | 'oneListener' | 'multiListener', number>;
  /** Subscribe calls, the harness's steps and the test's own, by effect. */
  readonly subscriptions: Record<SubscribeEffect, number>;
  /**
   * Unsubscribe calls by effect. endedByDuplicate counts the ended ones whose function came from a
   * duplicate subscribe; nothingHeld counts calls that found no function to call.
   */
  readonly unsubscribes: Record<UnsubscribeEffect | 'endedByDuplicate' | 'nothingHeld', number>;
}

function newNotificationCoverage(): NotificationCoverage {
  return {
    published: {
      severSignal: 0,
      restoreSignal: 0,
      appendLedgerEntry: 0,
      editLedgerMeta: 0,
      updateCheckpoint: 0,
      triggerMergeRitual: 0,
      releaseRitual: 0,
      failRitual: 0,
      resetSampleData: 0,
    },
    silent: {
      severSignal: 0,
      restoreSignal: 0,
      getPendingOpsCount: 0,
      appendLedgerEntry: 0,
      editLedgerMeta: 0,
      updateCheckpoint: 0,
      triggerMergeRitual: 0,
      releaseRitual: 0,
      failRitual: 0,
      resetSampleData: 0,
      subscribe: 0,
      unsubscribe: 0,
    },
    silentBecause: { rejected: 0, noOp: 0, joined: 0, skipped: 0 },
    twoPublicationSteps: 0,
    publications: { unobserved: 0, oneListener: 0, multiListener: 0 },
    subscriptions: { first: 0, again: 0, duplicate: 0 },
    unsubscribes: { ended: 0, endedByDuplicate: 0, staleNotSubscribed: 0, staleResubscribed: 0, nothingHeld: 0 },
  };
}

/** The function `back` places from the newest the test holds, modulo the number held; null when it holds none. */
function pickHandle(handles: readonly TestHandle[], back: number): TestHandle | null {
  if (handles.length === 0) return null;
  return handles[handles.length - 1 - (back % handles.length)] ?? null;
}

/**
 * One run's check of Property 9, and fast-check's model for the run. Registrations follow design
 * C11 and Requirement 22.2: subscribing a registered listener changes nothing, and an unsubscribe
 * function removes its listener only while the registration it was returned for is current, so a
 * function called again after the listener subscribed anew changes nothing. After every step, the
 * snapshot reference has changed exactly when the publication model expects publications; each
 * listener subscribed at the call was called once per publication and read that publication's
 * snapshot; every other listener was not called. After every listener call, nothing published.
 */
class NotificationCheck {
  readonly #harness: Harness;
  readonly #coverage: NotificationCoverage;
  readonly #model: PublicationModel;
  readonly #slots: readonly SlotState[];
  /** The snapshot reference the test read last; only a publication may replace it. */
  #snapshot: EngineSnapshot;
  #registrationIds = 0;
  /** Where the run stands, for the labels of listener calls. */
  #position = 'before the first step';

  constructor(harness: Harness, coverage: NotificationCoverage) {
    this.#harness = harness;
    this.#coverage = coverage;
    this.#model = { delayMode: harness.delay.mode, signalOn: { 'device-a': true, 'device-b': true }, ritual: false };
    this.#slots = Array.from({ length: LISTENER_SLOTS }, (_, slot): SlotState => {
      const listener = harness.listenerAt(slot);
      return { slot, listener, calls: listener.count, current: null, registrations: 0, harnessHandle: null, testHandles: [] };
    });
    // The harness subscribes its counting listener (slot 0) when it is created.
    if (harness.listener.subscribed) {
      const state = this.#slotAt(0);
      state.harnessHandle = this.#register(state).handle;
    }
    this.#snapshot = harness.engine.getSnapshot();
  }

  /** Checks one step right after it ran, then records it in the model and the coverage. */
  step(step: StepRecord): void {
    const label = stepLabel(step);
    // Requirement 22.3: nothing published since the last check, so the call starts from the snapshot read then.
    expect(step.before, `${label}: getSnapshot() before the call, against the snapshot read last`).toBe(this.#snapshot);
    const listening = this.#slots.filter((state) => state.current !== null);
    const expected = expectedStep(this.#model, step);
    expect(step.outcome.status, `${label}: outcome`).toBe(expected.status);
    if (step.kind === 'subscribe' || step.kind === 'unsubscribe') this.#harnessListenerStep(step.kind, step.command.slot);

    // Requirements 22.3 and 22.4: the reference changes exactly when the call publishes, and stays
    // the same across reads while nothing publishes.
    const { publications } = expected;
    if (publications === 0) {
      expect(step.after, `${label}: snapshot reference after a call that publishes nothing`).toBe(step.before);
    } else {
      expect(step.after, `${label}: snapshot reference after ${publications} publication(s)`).not.toBe(step.before);
    }
    expect(this.#harness.engine.getSnapshot(), `${label}: getSnapshot() read again after the call`).toBe(step.after);

    // Requirements 22.1 and 22.2: each listener subscribed at the call is called once per
    // publication and reads the snapshot of that publication; every other listener is not called.
    // Registrations change only in listener steps and calls, which publish nothing, so the
    // listeners subscribed at the call are the ones subscribed at each of its publications.
    let opening: EngineSnapshot | undefined;
    for (const state of this.#slots) {
      const subscribed = listening.includes(state);
      const subject = `${label}: listener ${state.slot} (${subscribed ? 'subscribed' : 'not subscribed'} at the call)`;
      const reads = state.listener.seen.slice(state.calls);
      expect(reads.length, `${subject}: calls`).toBe(subscribed ? publications : 0);
      if (reads.length > 0) {
        expect(reads.at(-1), `${subject}: the snapshot read at the last publication`).toBe(step.after);
      }
      if (reads.length === 2) {
        // The ritual's opening publication: a new snapshot, neither the one before the call nor
        // the final one, showing the ritual in progress, and the same for every listener.
        const first = reads[0];
        expect(first, `${subject}: the snapshot read at the first publication, against the one before`).not.toBe(
          step.before,
        );
        expect(first, `${subject}: the snapshot read at the first publication, against the final one`).not.toBe(
          step.after,
        );
        expect(first?.mergeRitualInProgress, `${subject}: mergeRitualInProgress at the first publication`).toBe(true);
        if (opening === undefined) opening = first;
        else expect(first, `${subject}: the first publication's snapshot, against another listener's`).toBe(opening);
      }
      state.calls = state.listener.count;
    }
    this.#snapshot = step.after;
    this.#position = `after ${label}`;
    this.#countStep(step.kind, expected, listening.length);
  }

  /** Makes one of the test's own listener calls, then checks that it published nothing. */
  listenerCall(call: ListenerCall): void {
    const label = `${describeListenerCall(call)} ${this.#position}`;
    const state = this.#slotAt(call.slot);
    const { engine } = this.#harness;
    if (call.kind === 'subscribe') {
      const unsubscribe = engine.subscribe(state.listener.listener);
      expect(unsubscribe, `${label}: what subscribe returned`).toBeTypeOf('function');
      const { handle, effect } = this.#register(state);
      state.testHandles.push({ ...handle, unsubscribe });
      this.#coverage.subscriptions[effect] += 1;
    } else {
      const handle = pickHandle(state.testHandles, call.back);
      this.#unsubscribe(state, handle);
      handle?.unsubscribe();
    }
    // Subscribing and unsubscribing change no engine state: the reference stays, and no listener runs.
    expect(engine.getSnapshot(), `${label}: snapshot reference`).toBe(this.#snapshot);
    for (const other of this.#slots) {
      expect(other.listener.count, `${label}: calls of listener ${other.slot}`).toBe(other.calls);
    }
  }

  #slotAt(slot: number): SlotState {
    const state = this.#slots[slot];
    if (state === undefined) throw new RangeError(`Property 9: no listener slot ${slot}.`);
    return state;
  }

  /** The model of subscribe(listener): a new registration, unless the listener has one already. */
  #register(state: SlotState): { readonly handle: Handle; readonly effect: SubscribeEffect } {
    if (state.current !== null) return { handle: { registration: state.current, duplicate: true }, effect: 'duplicate' };
    this.#registrationIds += 1;
    state.current = this.#registrationIds;
    state.registrations += 1;
    return {
      handle: { registration: state.current, duplicate: false },
      effect: state.registrations === 1 ? 'first' : 'again',
    };
  }

  /** The model of calling an unsubscribe function (none when `handle` is null), with its effect counted. */
  #unsubscribe(state: SlotState, handle: Handle | null): void {
    const counts = this.#coverage.unsubscribes;
    if (handle === null) {
      counts.nothingHeld += 1;
      return;
    }
    if (state.current === handle.registration) {
      state.current = null;
      counts.ended += 1;
      if (handle.duplicate) counts.endedByDuplicate += 1;
      return;
    }
    counts[state.current === null ? 'staleNotSubscribed' : 'staleResubscribed'] += 1;
  }

  /** The harness's listener steps: its counting listener keeps only the function from its last subscribe. */
  #harnessListenerStep(kind: 'subscribe' | 'unsubscribe', slot: number): void {
    const state = this.#slotAt(slot);
    if (kind === 'subscribe') {
      const { handle, effect } = this.#register(state);
      state.harnessHandle = handle;
      this.#coverage.subscriptions[effect] += 1;
      return;
    }
    const handle = state.harnessHandle;
    state.harnessHandle = null;
    this.#unsubscribe(state, handle);
  }

  #countStep(kind: CommandKind, expected: ExpectedStep, listeners: number): void {
    const coverage = this.#coverage;
    if (expected.publications === 0) coverage.silent[kind] += 1;
    else if (canPublish(kind)) coverage.published[kind] += 1;
    if (expected.silentBecause !== undefined) coverage.silentBecause[expected.silentBecause] += 1;
    if (expected.publications === 2) coverage.twoPublicationSteps += 1;
    if (expected.publications > 0) {
      const audience = listeners === 0 ? 'unobserved' : listeners === 1 ? 'oneListener' : 'multiListener';
      coverage.publications[audience] += expected.publications;
    }
  }
}

/** One item of a Property 9 sequence for fc.commands: engine commands the harness runs, or one listener call of the test. */
type NotificationItem = fc.AsyncCommand<NotificationCheck, Harness>;

/** Engine commands, each run as its own harness step and checked: one command, or the commands of one outage. */
class EngineCommandsItem implements NotificationItem {
  readonly commands: readonly EngineCommand[];

  constructor(commands: readonly EngineCommand[]) {
    this.commands = commands;
  }

  /** Every command applies in every state; the engine decides its outcome. */
  check(): boolean {
    return true;
  }

  async run(check: NotificationCheck, harness: Harness): Promise<void> {
    for (const command of this.commands) check.step(await harness.run(command));
  }

  toString(): string {
    const text = this.commands.map(describeCommand).join('; ');
    return this.commands.length === 1 ? text : `outage[${text}]`;
  }
}

/** One of the test's own listener calls, checked at once. */
class ListenerCallItem implements NotificationItem {
  readonly call: ListenerCall;

  constructor(call: ListenerCall) {
    this.call = call;
  }

  check(): boolean {
    return true;
  }

  async run(check: NotificationCheck): Promise<void> {
    check.listenerCall(this.call);
  }

  toString(): string {
    return describeListenerCall(this.call);
  }
}

const listenerSlotArb: fc.Arbitrary<number> = fc.nat({ max: LISTENER_SLOTS - 1 });

const listenerCallArb: fc.Arbitrary<ListenerCall> = fc.oneof(
  listenerSlotArb.map((slot): ListenerCall => Object.freeze({ kind: 'subscribe', slot })),
  fc
    .tuple(listenerSlotArb, fc.nat({ max: 7 }))
    .map(([slot, back]): ListenerCall => Object.freeze({ kind: 'unsubscribe', slot, back })),
);

/**
 * Command weights for Property 9: the default mix with the harness's listener steps on, Mutations
 * at half weight (an accepted Mutation publishes once whatever its kind), fewer releases so rituals
 * stay open longer, and more failed rituals, resets, and invalid calls, so every kind both
 * publishes and stays silent. Measured over 20 test runs of 100 cases, the rarest counts were
 * rejected appends (at least 6 per test run), resets rejected during a ritual (7), failed rituals
 * (9), and stale unsubscribe calls after a new subscription (13).
 */
const NOTIFICATION_COMMANDS: CommandSequenceOptions = {
  weights: {
    appendLedgerEntry: 3,
    editLedgerMeta: 3,
    updateCheckpoint: 3,
    releaseRitual: 3,
    failRitual: 2,
    resetSampleData: 4,
    invalid: 3,
    subscribe: 3,
    unsubscribe: 3,
  },
};

/**
 * Sequence items: single engine commands, a whole outage now and then (sever, offline Mutations,
 * restore, and a ritual), and the test's own listener calls, almost as often as engine commands, so
 * registrations change between most publications.
 */
const notificationItemsArb = fc.commands<NotificationCheck, Harness, false>(
  [
    fc.oneof(
      {
        weight: SINGLE_COMMAND_WEIGHT,
        arbitrary: commandArb(NOTIFICATION_COMMANDS).map((command): NotificationItem => new EngineCommandsItem([command])),
      },
      { weight: 1, arbitrary: outageArb.map((commands): NotificationItem => new EngineCommandsItem(commands)) },
      { weight: 8, arbitrary: listenerCallArb.map((call): NotificationItem => new ListenerCallItem(call)) },
    ),
  ],
  { maxCommands: MAX_SEQUENCE_LENGTH, size: 'max' },
);

/**
 * The ritual wait of a run. A manual wait holds each Merge Ritual open until a release or fail
 * step, so the ritual publishes in two steps; an immediate wait completes it inside the trigger
 * call, so that one step publishes twice.
 */
const notificationDelayModeArb: fc.Arbitrary<DelayMode> = fc.oneof(
  { weight: 3, arbitrary: fc.constant<DelayMode>('manual') },
  { weight: 1, arbitrary: fc.constant<DelayMode>('immediate') },
);

test('Property 9: snapshot references and notifications track state changes exactly', async ({ annotate }) => {
  // Feature: revenant-foundation, Property 9: Snapshot references and notifications track state changes exactly
  // **Validates: Requirements 22.1, 22.2, 22.3, 22.4**
  const coverage = newNotificationCoverage();
  // Sequences mix engine commands of every kind, the harness's listener steps, and the test's own
  // subscribe and unsubscribe calls on the three slot listeners, so registrations start, repeat,
  // end, and go stale between publications of every kind.
  await fc.assert(
    fc.asyncProperty(notificationItemsArb, notificationDelayModeArb, async (items, delayMode) => {
      const harness = createHarness({ delayMode });
      const check = new NotificationCheck(harness, coverage);
      await fc.asyncModelRun(() => ({ model: check, real: harness }), items);
      // A ritual the run left waiting is released as one more checked step: its second publication.
      while (harness.delay.pendingWaits() > 0) check.step(await harness.run(RELEASE_RITUAL));
    }),
    { numRuns: NUM_RUNS },
  );
  const tally = `coverage: ${JSON.stringify(coverage)}`;
  await annotate(tally);
  // Every kind that can publish published, every kind stayed silent, for every reason a call of a
  // publishing kind can; two publications in one call; publications with no listener, one, and
  // several; first, repeated, and duplicate subscriptions; and unsubscribe calls that ended a
  // registration (also through a duplicate's function) or were stale, with the listener
  // unsubscribed or subscribed anew, all occurred.
  const counts = [
    ...Object.values(coverage.published),
    ...Object.values(coverage.silent),
    ...Object.values(coverage.silentBecause),
    coverage.twoPublicationSteps,
    ...Object.values(coverage.publications),
    ...Object.values(coverage.subscriptions),
    coverage.unsubscribes.ended,
    coverage.unsubscribes.endedByDuplicate,
    coverage.unsubscribes.staleNotSubscribed,
    coverage.unsubscribes.staleResubscribed,
  ];
  expect(Math.min(...counts), tally).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------
// Property 10: Consumers cannot change engine state through snapshots
// ---------------------------------------------------------------------------

/**
 * Changes a consumer can try on any object it got from the engine, arrays included: write a key
 * the object has, with a value of another type; write a key it lacks; delete a key; define a
 * property; or replace the prototype.
 */
const OBJECT_ATTEMPT_KINDS = ['writeKey', 'writeNewKey', 'deleteKey', 'defineProperty', 'setPrototypeOf'] as const;

/** Changes a consumer can try on an array: every mutating Array.prototype method, an index write, a length write. */
const ARRAY_ATTEMPT_KINDS = [
  'push',
  'pop',
  'shift',
  'unshift',
  'splice',
  'sort',
  'reverse',
  'fill',
  'copyWithin',
  'writeIndex',
  'writeLength',
] as const;

type ArrayAttemptKind = (typeof ARRAY_ATTEMPT_KINDS)[number];

type AttemptKind = (typeof OBJECT_ATTEMPT_KINDS)[number] | ArrayAttemptKind;

/**
 * Where an attempt lands in the snapshot shape: the snapshot itself, its `peers` map, a Peer's
 * snapshot, the lists (each replica's ledger entries and checkpoints, and the Conflict_Audit_Log),
 * and the entities and records in them.
 */
const TARGET_LEVELS = [
  'root',
  'peers',
  'peer',
  'ledgerEntries',
  'checkpoints',
  'auditLog',
  'ledgerEntry',
  'checkpoint',
  'auditRecord',
] as const;

type TargetLevel = (typeof TARGET_LEVELS)[number];

/**
 * How the consumer got hold of the object: from the current getSnapshot(), from
 * getConflictAuditLog(), or from a snapshot that an earlier getSnapshot() call returned and the
 * consumer kept.
 */
type TargetSource = 'getSnapshot' | 'getConflictAuditLog' | 'earlierSnapshot';

/** An object or array a consumer can reach: where it sits, how it was reached, and its path for failure messages. */
interface ReachableNode {
  readonly level: TargetLevel;
  readonly source: TargetSource;
  readonly path: string;
  readonly node: object;
}

/** The objects and arrays of a snapshot, by the contract's shape: EngineSnapshot, PeerSnapshot, entities, records. */
function snapshotNodes(snapshot: EngineSnapshot, source: TargetSource, root: string): ReachableNode[] {
  const nodes: ReachableNode[] = [
    { level: 'root', source, path: root, node: snapshot },
    { level: 'peers', source, path: `${root}.peers`, node: snapshot.peers },
  ];
  for (const peer of PEERS) {
    const path = `${root}.peers[${JSON.stringify(peer)}]`;
    const replica = snapshot.peers[peer];
    nodes.push(
      { level: 'peer', source, path, node: replica },
      { level: 'ledgerEntries', source, path: `${path}.ledgerEntries`, node: replica.ledgerEntries },
      ...replica.ledgerEntries.map(
        (entry, index): ReachableNode => ({
          level: 'ledgerEntry',
          source,
          path: `${path}.ledgerEntries[${index}]`,
          node: entry,
        }),
      ),
      { level: 'checkpoints', source, path: `${path}.checkpoints`, node: replica.checkpoints },
      ...replica.checkpoints.map(
        (checkpoint, index): ReachableNode => ({
          level: 'checkpoint',
          source,
          path: `${path}.checkpoints[${index}]`,
          node: checkpoint,
        }),
      ),
    );
  }
  nodes.push(...auditLogNodes(snapshot.conflictAuditLog, source, `${root}.conflictAuditLog`));
  return nodes;
}

/** A Conflict_Audit_Log and its records. */
function auditLogNodes(log: readonly ConflictResolutionRecord[], source: TargetSource, path: string): ReachableNode[] {
  return [
    { level: 'auditLog', source, path, node: log },
    ...log.map(
      (record, index): ReachableNode => ({ level: 'auditRecord', source, path: `${path}[${index}]`, node: record }),
    ),
  ];
}

/**
 * Every object reachable from the given ones through own data properties of any key, enumerable
 * or not, so the test can show that the attempts can reach every object of what the consumer holds.
 */
function reachableObjects(roots: Iterable<object>): Set<object> {
  const seen = new Set<object>();
  const stack = [...roots];
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if (seen.has(node)) continue;
    seen.add(node);
    for (const key of Reflect.ownKeys(node)) {
      const value: unknown = Reflect.getOwnPropertyDescriptor(node, key)?.value;
      if ((typeof value === 'object' && value !== null) || typeof value === 'function') stack.push(value);
    }
  }
  return seen;
}

/** What any code can observe of an object itself: its prototype, its extensibility, its own property descriptors. */
interface Fingerprint {
  readonly prototype: object | null;
  readonly extensible: boolean;
  readonly properties: ReadonlyMap<PropertyKey, PropertyDescriptor>;
}

function fingerprintOf(node: object): Fingerprint {
  const properties = new Map<PropertyKey, PropertyDescriptor>();
  for (const key of Reflect.ownKeys(node)) {
    const descriptor = Reflect.getOwnPropertyDescriptor(node, key);
    if (descriptor !== undefined) properties.set(key, descriptor);
  }
  return { prototype: Reflect.getPrototypeOf(node), extensible: Reflect.isExtensible(node), properties };
}

const DESCRIPTOR_FIELDS = ['value', 'get', 'set', 'writable', 'enumerable', 'configurable'] as const;

/** A key as a property access in a path: ["name"], or [Symbol(name)]. */
function keyText(key: PropertyKey): string {
  return typeof key === 'symbol' ? `[${key.toString()}]` : `[${JSON.stringify(key)}]`;
}

/** A key as an argument in a call: "name", or Symbol(name). */
function keyArgText(key: PropertyKey): string {
  return typeof key === 'symbol' ? key.toString() : JSON.stringify(key);
}

/**
 * How an object differs from its fingerprint, as readable text; empty when nothing changed. Values
 * compare by identity (Object.is), so even a child replaced by an equal copy counts. Unlike
 * toStrictEqual, the comparison sees non-enumerable and symbol-keyed properties, changed
 * attributes, and a replaced prototype: what defineProperty and setPrototypeOf would change.
 */
function fingerprintChanges(path: string, before: Fingerprint, node: object): string[] {
  const after = fingerprintOf(node);
  const changes: string[] = [];
  if (after.prototype !== before.prototype) changes.push(`${path}: the prototype was replaced`);
  if (after.extensible !== before.extensible) changes.push(`${path}: extensible became ${after.extensible}`);
  for (const key of new Set([...before.properties.keys(), ...after.properties.keys()])) {
    const was = before.properties.get(key);
    const is = after.properties.get(key);
    if (was === undefined || is === undefined) {
      changes.push(`${path}${keyText(key)} was ${was === undefined ? 'added' : 'removed'}`);
      continue;
    }
    for (const field of DESCRIPTOR_FIELDS) {
      if (!Object.is(was[field], is[field])) {
        changes.push(
          `${path}${keyText(key)}: ${field} changed from ${fc.stringify(was[field])} to ${fc.stringify(is[field])}`,
        );
      }
    }
  }
  return changes;
}

/** The types of value an attempt writes, defines, or inserts: one of each type consumer code can hold. */
const FOREIGN_KINDS = [
  'string',
  'number',
  'boolean',
  'null',
  'undefined',
  'object',
  'array',
  'function',
  'symbol',
  'bigint',
] as const;

type ForeignKind = (typeof FOREIGN_KINDS)[number];

/** How each foreign value reads in failure messages. */
const FOREIGN_TEXT: { readonly [K in ForeignKind]: string } = {
  string: '"injected"',
  number: '-1',
  boolean: 'true',
  null: 'null',
  undefined: 'undefined',
  object: '{ injected: true }',
  array: '["injected"]',
  function: '() => "injected"',
  symbol: 'Symbol(injected)',
  bigint: '15000n',
};

/** A new value of the kind, made at each use, so that no two attempts and no copy share an object. */
function foreignValue(kind: ForeignKind): unknown {
  switch (kind) {
    case 'string':
      return 'injected';
    case 'number':
      return -1;
    case 'boolean':
      return true;
    case 'null':
      return null;
    case 'undefined':
      return undefined;
    case 'object':
      return { injected: true };
    case 'array':
      return ['injected'];
    case 'function':
      return () => 'injected';
    case 'symbol':
      return Symbol('injected');
    case 'bigint':
      return 15_000n;
  }
}

/** The kind of an existing value, in the terms of FOREIGN_KINDS. */
function kindOfValue(value: unknown): ForeignKind {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

/** `kind`, or the next kind in FOREIGN_KINDS when the current value has that kind: a value of another type. */
function otherKindThan(current: unknown, kind: ForeignKind): ForeignKind {
  if (kindOfValue(current) !== kind) return kind;
  return FOREIGN_KINDS[(FOREIGN_KINDS.indexOf(kind) + 1) % FOREIGN_KINDS.length] ?? 'string';
}

/** A symbol key that no engine object has. */
const INJECTED_KEY = Symbol('injected');

/**
 * Keys an attempt adds, tried in turn from a picked position until one is not an own key of the
 * target: a plain new key; `then`, which would make the object a thenable; names of
 * Object.prototype members; entity field names (an entry without a noteOverride lacks that key,
 * and a checkpoint lacks `voided`); an index and `length`, new on plain objects; and symbols.
 */
const NEW_KEYS: readonly PropertyKey[] = [
  'injected',
  'then',
  'toString',
  'constructor',
  'noteOverride',
  'voided',
  'status',
  'peer',
  '0',
  'length',
  INJECTED_KEY,
  Symbol.iterator,
];

function newKeyFor(node: object, pick: number): PropertyKey {
  for (let offset = 0; offset < NEW_KEYS.length; offset += 1) {
    const key = NEW_KEYS[(pick + offset) % NEW_KEYS.length];
    if (key !== undefined && !Object.hasOwn(node, key)) return key;
  }
  throw new Error('Property 10: the target already has every key of NEW_KEYS.');
}

/**
 * Descriptors an attempt defines: a new value; a new value with every attribute open; an accessor;
 * hiding the property from enumeration; and reopening writable and configurable, which would undo
 * the freeze without touching the value.
 */
const DESCRIPTOR_SHAPES = ['value', 'open', 'accessor', 'hidden', 'unlocked'] as const;

type DescriptorShape = (typeof DESCRIPTOR_SHAPES)[number];

function descriptorFor(shape: DescriptorShape, kind: ForeignKind): PropertyDescriptor {
  switch (shape) {
    case 'value':
      return { value: foreignValue(kind) };
    case 'open':
      return { value: foreignValue(kind), writable: true, enumerable: true, configurable: true };
    case 'accessor':
      return { get: () => foreignValue(kind), configurable: true };
    case 'hidden':
      return { enumerable: false };
    case 'unlocked':
      return { writable: true, configurable: true };
  }
}

function descriptorText(shape: DescriptorShape, kind: ForeignKind): string {
  switch (shape) {
    case 'value':
      return `{ value: ${FOREIGN_TEXT[kind]} }`;
    case 'open':
      return `{ value: ${FOREIGN_TEXT[kind]}, writable: true, enumerable: true, configurable: true }`;
    case 'accessor':
      return `{ get: () => ${FOREIGN_TEXT[kind]}, configurable: true }`;
    case 'hidden':
      return '{ enumerable: false }';
    case 'unlocked':
      return '{ writable: true, configurable: true }';
  }
}

/** Prototypes an attempt installs, each unlike the target's: none, a plain object, or the other built-in prototype. */
const PROTOTYPE_CHOICES = ['null', 'plainObject', 'otherBuiltIn'] as const;

type PrototypeChoice = (typeof PROTOTYPE_CHOICES)[number];

function prototypeFor(choice: PrototypeChoice, node: object): object | null {
  switch (choice) {
    case 'null':
      return null;
    case 'plainObject':
      return { injected: true };
    case 'otherBuiltIn':
      return Array.isArray(node) ? Object.prototype : Array.prototype;
  }
}

function prototypeText(choice: PrototypeChoice, node: object): string {
  switch (choice) {
    case 'null':
      return 'null';
    case 'plainObject':
      return '{ injected: true }';
    case 'otherBuiltIn':
      return Array.isArray(node) ? 'Object.prototype' : 'Array.prototype';
  }
}

/**
 * One generated attempt. Its numbers are picks it reads at run time, each modulo its choices, so
 * one attempt fits every snapshot: `level` and `node` choose the target among the objects the kind
 * applies to (a level first, so that every level recurs, then an object of that level), and `pick`
 * and `extra` choose a key, an index, a count, a descriptor, or a prototype, as the kind needs.
 */
interface ChangeAttempt {
  readonly kind: AttemptKind;
  readonly level: number;
  readonly node: number;
  readonly pick: number;
  readonly extra: number;
  /** What the attempt writes, defines, or inserts. A write to an existing key takes another type than its value. */
  readonly value: ForeignKind;
}

/** Most attempts per run; runs spread over 1 to 16 attempts. */
const MAX_ATTEMPTS = 16;

/** Object attempts and array attempts are equally likely, so that every level and every array method recur. */
const changeAttemptArb: fc.Arbitrary<ChangeAttempt> = fc.record({
  kind: fc.oneof(fc.constantFrom(...OBJECT_ATTEMPT_KINDS), fc.constantFrom(...ARRAY_ATTEMPT_KINDS)),
  level: fc.nat({ max: 255 }),
  node: fc.nat({ max: 255 }),
  pick: fc.nat({ max: 255 }),
  extra: fc.nat({ max: 255 }),
  value: fc.constantFrom(...FOREIGN_KINDS),
});

/** An attempt resolved against the objects at hand: its target, its text, and the change itself. */
interface PlannedAttempt {
  readonly kind: AttemptKind;
  readonly target: ReachableNode;
  /** The attempt as consumer code would write it. */
  readonly text: string;
  /** Makes the change on an object: the engine's, or an unfrozen copy. Parameters are fixed; values are made anew. */
  readonly apply: (on: object) => void;
}

type Plan = (text: string, apply: (on: object) => void) => PlannedAttempt;

/**
 * Whether the kind can change the object. Every attempt is built to change an unfrozen object: a
 * write or deletion of an existing key needs a key; pop, shift, and fill need an element; sort,
 * reverse, and copyWithin need two, because with fewer they write nothing.
 */
function appliesTo(kind: AttemptKind, node: object): boolean {
  switch (kind) {
    case 'writeKey':
    case 'deleteKey':
      return Object.keys(node).length > 0;
    case 'writeNewKey':
    case 'defineProperty':
    case 'setPrototypeOf':
      return true;
    case 'push':
    case 'unshift':
    case 'splice':
    case 'writeIndex':
    case 'writeLength':
      return Array.isArray(node);
    case 'pop':
    case 'shift':
    case 'fill':
      return Array.isArray(node) && node.length > 0;
    case 'sort':
    case 'reverse':
    case 'copyWithin':
      return Array.isArray(node) && node.length > 1;
  }
}

/** The item at `pick` modulo the number of items. */
function pickFrom<T>(items: readonly T[], pick: number): T {
  const item = items[pick % items.length];
  if (item === undefined) throw new Error('Property 10: there is nothing to pick from.');
  return item;
}

function chooseTarget(attempt: ChangeAttempt, nodes: readonly ReachableNode[]): ReachableNode {
  const candidates = nodes.filter((candidate) => appliesTo(attempt.kind, candidate.node));
  const levels = TARGET_LEVELS.filter((level) => candidates.some((candidate) => candidate.level === level));
  const level = pickFrom(levels, attempt.level);
  return pickFrom(
    candidates.filter((candidate) => candidate.level === level),
    attempt.node,
  );
}

/** An object as untyped consumer code sees it: any key can be read, written, or deleted. */
type LooseObject = Record<PropertyKey, unknown>;

function loose(node: object): LooseObject {
  return node as LooseObject;
}

/**
 * The object as an array. Array attempts target arrays only, and a structured copy of an array is
 * an array; the error is a plain Error, so that it never passes for the TypeError of a frozen array.
 */
function asArray(node: object): unknown[] {
  if (!Array.isArray(node)) throw new Error('Property 10: an array attempt reached an object that is not an array.');
  return node;
}

function planAttempt(attempt: ChangeAttempt, nodes: readonly ReachableNode[]): PlannedAttempt {
  const target = chooseTarget(attempt, nodes);
  const { kind, pick, extra, value } = attempt;
  const { node, path } = target;
  const plan: Plan = (text, apply) => ({ kind, target, text, apply });
  switch (kind) {
    case 'writeKey': {
      const key = pickFrom(Object.keys(node), pick);
      const written = otherKindThan(loose(node)[key], value);
      return plan(`${path}${keyText(key)} = ${FOREIGN_TEXT[written]}`, (on) => {
        loose(on)[key] = foreignValue(written);
      });
    }
    case 'writeNewKey': {
      const key = newKeyFor(node, pick);
      return plan(`${path}${keyText(key)} = ${FOREIGN_TEXT[value]}`, (on) => {
        loose(on)[key] = foreignValue(value);
      });
    }
    case 'deleteKey': {
      const key = pickFrom(Object.keys(node), pick);
      return plan(`delete ${path}${keyText(key)}`, (on) => {
        delete loose(on)[key];
      });
    }
    case 'defineProperty': {
      const keys = Object.keys(node);
      const existing = extra % 2 === 0 && keys.length > 0;
      const key = existing ? pickFrom(keys, pick) : newKeyFor(node, pick);
      const shape = pickFrom(DESCRIPTOR_SHAPES, Math.floor(extra / 2));
      const defined = existing ? otherKindThan(loose(node)[key], value) : value;
      return plan(`Object.defineProperty(${path}, ${keyArgText(key)}, ${descriptorText(shape, defined)})`, (on) => {
        Object.defineProperty(on, key, descriptorFor(shape, defined));
      });
    }
    case 'setPrototypeOf': {
      const choice = pickFrom(PROTOTYPE_CHOICES, pick);
      return plan(`Object.setPrototypeOf(${path}, ${prototypeText(choice, node)})`, (on) => {
        Object.setPrototypeOf(on, prototypeFor(choice, on));
      });
    }
    default:
      return planArrayAttempt(kind, attempt, target, plan);
  }
}

/** The array attempts, with indexes and counts chosen so that each would change an unfrozen copy of the target. */
function planArrayAttempt(
  kind: ArrayAttemptKind,
  attempt: ChangeAttempt,
  target: ReachableNode,
  plan: Plan,
): PlannedAttempt {
  const { pick, extra, value } = attempt;
  const { path } = target;
  const { length } = asArray(target.node);
  const items = (count: number): unknown[] => Array.from({ length: count }, () => foreignValue(value));
  const itemsText = (count: number): string => Array.from({ length: count }, () => FOREIGN_TEXT[value]).join(', ');
  switch (kind) {
    case 'push': {
      const count = 1 + (extra % 3);
      return plan(`${path}.push(${itemsText(count)})`, (on) => {
        asArray(on).push(...items(count));
      });
    }
    case 'unshift': {
      const count = 1 + (extra % 3);
      return plan(`${path}.unshift(${itemsText(count)})`, (on) => {
        asArray(on).unshift(...items(count));
      });
    }
    case 'pop':
      return plan(`${path}.pop()`, (on) => {
        asArray(on).pop();
      });
    case 'shift':
      return plan(`${path}.shift()`, (on) => {
        asArray(on).shift();
      });
    case 'splice': {
      // Removes up to two elements from `start`, and inserts one element whenever it removes none.
      const start = pick % (length + 1);
      const removed = Math.min(length - start, extra % 3);
      const added = removed === 0 || extra % 2 === 1 ? 1 : 0;
      const args = [String(start), String(removed), ...(added === 1 ? [itemsText(1)] : [])].join(', ');
      return plan(`${path}.splice(${args})`, (on) => {
        asArray(on).splice(start, removed, ...items(added));
      });
    }
    case 'sort':
      // Sorts into reverse order, so that the order really changes.
      return plan(`${path}.sort((x, y) => indexOf(y) - indexOf(x))`, (on) => {
        const array = asArray(on);
        const position = new Map(array.map((element, index): [unknown, number] => [element, index]));
        array.sort((x, y) => (position.get(y) ?? 0) - (position.get(x) ?? 0));
      });
    case 'reverse':
      return plan(`${path}.reverse()`, (on) => {
        asArray(on).reverse();
      });
    case 'fill': {
      const start = pick % length;
      const end = start + 1 + (extra % (length - start));
      return plan(`${path}.fill(${itemsText(1)}, ${start}, ${end})`, (on) => {
        asArray(on).fill(foreignValue(value), start, end);
      });
    }
    case 'copyWithin': {
      // Copies from a different index than the destination, so that elements really move.
      const to = pick % length;
      const from = (to + 1 + (extra % (length - 1))) % length;
      return plan(`${path}.copyWithin(${to}, ${from})`, (on) => {
        asArray(on).copyWithin(to, from);
      });
    }
    case 'writeIndex': {
      // An existing index, or one or two past the end.
      const index = pick % (length + 2);
      return plan(`${path}[${index}] = ${itemsText(1)}`, (on) => {
        asArray(on)[index] = foreignValue(value);
      });
    }
    case 'writeLength': {
      // Any length from 0 to 3 past the end except the current one: a shorter or a longer array.
      const candidate = pick % (length + 3);
      const newLength = candidate < length ? candidate : candidate + 1;
      return plan(`${path}.length = ${newLength}`, (on) => {
        asArray(on).length = newLength;
      });
    }
  }
}

/** How often each case occurred over all runs; the test requires every count to be positive, except `silent`. */
interface ImmutabilityCoverage {
  /** Attempts by kind, by target level, and by how the target was reached. */
  readonly kinds: Record<AttemptKind, number>;
  readonly levels: Record<TargetLevel, number>;
  readonly sources: Record<TargetSource, number>;
  /** Attempts on the engine's objects that threw a TypeError, and that completed without one (each fails its run). */
  readonly outcomes: { threw: number; silent: number };
  /** Attacked states by engine mode. */
  readonly states: Record<EngineMode, number>;
  /** Attacked states that were Partitioned with Pending_Ops queued. */
  partitionedWithPendingOps: number;
  /** Attacked states whose Conflict_Audit_Log held records. */
  withAuditRecords: number;
  /** Follow-up steps both engines ran, and completed merges among them. */
  readonly followUp: { steps: number; merges: number };
}

function newImmutabilityCoverage(): ImmutabilityCoverage {
  return {
    kinds: {
      writeKey: 0,
      writeNewKey: 0,
      deleteKey: 0,
      defineProperty: 0,
      setPrototypeOf: 0,
      push: 0,
      pop: 0,
      shift: 0,
      unshift: 0,
      splice: 0,
      sort: 0,
      reverse: 0,
      fill: 0,
      copyWithin: 0,
      writeIndex: 0,
      writeLength: 0,
    },
    levels: {
      root: 0,
      peers: 0,
      peer: 0,
      ledgerEntries: 0,
      checkpoints: 0,
      auditLog: 0,
      ledgerEntry: 0,
      checkpoint: 0,
      auditRecord: 0,
    },
    sources: { getSnapshot: 0, getConflictAuditLog: 0, earlierSnapshot: 0 },
    outcomes: { threw: 0, silent: 0 },
    states: { inSync: 0, partitioned: 0, duringRitual: 0 },
    partitionedWithPendingOps: 0,
    withAuditRecords: 0,
    followUp: { steps: 0, merges: 0 },
  };
}

/**
 * Makes one attempt on the engine's object, then on an unfrozen structured copy of it. On the
 * engine's object it must throw a TypeError (design Error Handling: snapshots and entities are
 * frozen). Test files are ES modules and run in strict mode, where an assignment or deletion that a
 * frozen object refuses throws, as Object.defineProperty and Object.setPrototypeOf always do. On
 * the copy it must not throw, which shows that the TypeError came from the freeze and not from a
 * malformed attempt.
 */
function runAttempt(attempt: PlannedAttempt, coverage: ImmutabilityCoverage): void {
  const { text, target } = attempt;
  coverage.kinds[attempt.kind] += 1;
  coverage.levels[target.level] += 1;
  coverage.sources[target.source] += 1;
  let threw = false;
  let error: unknown;
  try {
    attempt.apply(target.node);
  } catch (caught) {
    threw = true;
    error = caught;
  }
  coverage.outcomes[threw ? 'threw' : 'silent'] += 1;
  expect(threw, `${text}: threw`).toBe(true);
  expect(error, `${text}: the error it threw`).toBeInstanceOf(TypeError);
  const copy = structuredClone(target.node);
  expect(() => attempt.apply(copy), `${text}, made on an unfrozen structured copy`).not.toThrow();
}

/**
 * The state the attempts meet: the state the prelude left, or one the setup reaches from it with
 * ordinary commands, so that each mode recurs whatever the prelude did: In_Sync; Partitioned with
 * Pending_Ops queued; or a Merge Ritual held open by the manual wait, with Mutations queued during it.
 */
type AttackGoal = 'asLeft' | 'inSync' | 'pendingOps' | 'openRitual';

interface AttackSetup {
  readonly goal: AttackGoal;
  /** The Peer that 'pendingOps' severs when it finds the engine In_Sync. */
  readonly sever: DevicePeerId;
  /** The Mutations that 'pendingOps' and 'openRitual' queue. */
  readonly mutations: readonly MutationCommand[];
}

const attackSetupArb: fc.Arbitrary<AttackSetup> = fc.record({
  goal: fc.constantFrom<AttackGoal>('asLeft', 'inSync', 'pendingOps', 'openRitual'),
  sever: peerArb,
  mutations: fc.array(mutationCommandArb, { minLength: 1, maxLength: 3 }),
});

/** Both Peers' Pending_Op counts together. */
function queuedOps(snapshot: EngineSnapshot): number {
  return PEERS.reduce((sum, peer) => sum + snapshot.peers[peer].pendingOpsCount, 0);
}

/** Restores each undead Peer. Call it only with no Merge Ritual in progress. */
async function restoreUndeadPeers(harness: Harness): Promise<void> {
  for (const peer of PEERS) {
    if (harness.engine.getSnapshot().peers[peer].soulState === 'undead') {
      await harness.run({ kind: 'restoreSignal', peer });
    }
  }
}

/** Brings the engine into the goal's state. Every command runs as a harness step, so the twin can replay it. */
async function reachAttackState(harness: Harness, setup: AttackSetup): Promise<void> {
  const { engine } = harness;
  switch (setup.goal) {
    case 'asLeft':
      return;
    case 'inSync':
      await harness.finishRituals();
      await restoreUndeadPeers(harness);
      // Queued Pending_Ops keep the engine Partitioned until a merge delivers them (DD-9).
      if (queuedOps(engine.getSnapshot()) > 0) {
        await harness.run({ kind: 'triggerMergeRitual' });
        await harness.finishRituals();
      }
      expect(isInSync(engine.getSnapshot()), 'setup: In_Sync').toBe(true);
      return;
    case 'pendingOps':
      await harness.finishRituals();
      if (isInSync(engine.getSnapshot())) await harness.run({ kind: 'severSignal', peer: setup.sever });
      await harness.runAll(setup.mutations);
      expect(modeOf(engine.getSnapshot()), 'setup: the engine mode').toBe('partitioned');
      expect(queuedOps(engine.getSnapshot()), 'setup: Pending_Ops queued').toBeGreaterThan(0);
      return;
    case 'openRitual':
      if (!engine.getSnapshot().mergeRitualInProgress) {
        await restoreUndeadPeers(harness);
        await harness.run({ kind: 'triggerMergeRitual' });
      }
      await harness.runAll(setup.mutations);
      expect(engine.getSnapshot().mergeRitualInProgress, 'setup: a Merge Ritual is in progress').toBe(true);
      return;
  }
}

function countAttackState(snapshot: EngineSnapshot, coverage: ImmutabilityCoverage): void {
  const mode = modeOf(snapshot);
  coverage.states[mode] += 1;
  if (mode === 'partitioned' && queuedOps(snapshot) > 0) coverage.partitionedWithPendingOps += 1;
  if (snapshot.conflictAuditLog.length > 0) coverage.withAuditRecords += 1;
}

/** A snapshot that an earlier getSnapshot() call returned, with a name for paths. */
interface HeldSnapshot {
  readonly snapshot: EngineSnapshot;
  readonly name: string;
}

/** The distinct snapshots the run's earlier getSnapshot() calls returned, oldest first, without the current one. */
function earlierSnapshots(
  initial: EngineSnapshot,
  steps: readonly StepRecord[],
  current: EngineSnapshot,
): HeldSnapshot[] {
  const held: HeldSnapshot[] = [];
  const seen = new Set<EngineSnapshot>([current]);
  const keep = (snapshot: EngineSnapshot, name: string): void => {
    if (seen.has(snapshot)) return;
    seen.add(snapshot);
    held.push({ snapshot, name });
  };
  keep(initial, '(getSnapshot() before step 0)');
  for (const step of steps) keep(step.after, `(getSnapshot() after step ${step.index})`);
  return held;
}

/**
 * Property 10 on the state the setup reached. The test takes structured copies of getSnapshot()
 * and getConflictAuditLog() and a fingerprint of every object the attempts can reach: each object
 * and array of the current snapshot, of the audit log, and of one earlier snapshot. Then it makes
 * the attempts. After each, getSnapshot() returns the same reference, so nothing was published,
 * and that snapshot is deep-equal to its copy. After the last, getConflictAuditLog() returns the
 * same reference, deep-equal to its copy, no object differs from its fingerprint, and no listener
 * ran. Returns the copy of the snapshot, for the twin.
 */
function attackSnapshots(
  harness: Harness,
  initial: EngineSnapshot,
  heldPick: number,
  attempts: readonly ChangeAttempt[],
  coverage: ImmutabilityCoverage,
): EngineSnapshot {
  const { engine } = harness;
  const snapshot = engine.getSnapshot();
  const log = engine.getConflictAuditLog();
  const snapshotCopy = structuredClone(snapshot);
  const logCopy = structuredClone(log);
  countAttackState(snapshot, coverage);

  const nodes = [
    ...snapshotNodes(snapshot, 'getSnapshot', 'getSnapshot()'),
    ...auditLogNodes(log, 'getConflictAuditLog', 'getConflictAuditLog()'),
  ];
  const earlier = earlierSnapshots(initial, harness.steps, snapshot);
  if (earlier.length > 0) {
    const held = pickFrom(earlier, heldPick);
    nodes.push(...snapshotNodes(held.snapshot, 'earlierSnapshot', held.name));
  }
  // The enumeration follows the contract's shape; nothing reachable may lie outside it.
  const listed = new Set(nodes.map(({ node }) => node));
  const unlisted = [...reachableObjects(listed)].filter((object) => !listed.has(object));
  expect(unlisted, 'objects reachable from the snapshots that no attempt can target').toStrictEqual([]);
  const fingerprints = new Map<object, { readonly path: string; readonly fingerprint: Fingerprint }>();
  for (const { node, path } of nodes) {
    if (!fingerprints.has(node)) fingerprints.set(node, { path, fingerprint: fingerprintOf(node) });
  }
  const notifications = harness.listener.count;

  for (const attempt of attempts) {
    const planned = planAttempt(attempt, nodes);
    runAttempt(planned, coverage);
    const next = engine.getSnapshot();
    expect(next, `getSnapshot() after ${planned.text}`).toBe(snapshot);
    expect(next, `getSnapshot() after ${planned.text}, against its structured copy`).toStrictEqual(snapshotCopy);
  }

  expect(engine.getConflictAuditLog(), 'getConflictAuditLog() after the attempts').toBe(log);
  expect(engine.getConflictAuditLog(), 'getConflictAuditLog() after the attempts, against its copy').toStrictEqual(
    logCopy,
  );
  const changes = [...fingerprints].flatMap(([node, { path, fingerprint }]) =>
    fingerprintChanges(path, fingerprint, node),
  );
  expect(changes, 'changes to the objects the attempts could reach').toStrictEqual([]);
  expect(harness.listener.count - notifications, 'listener calls during the attempts').toBe(0);
  return snapshotCopy;
}

/**
 * The prelude: up to 40 items with frequent whole outages (weight 6, twice that of Properties 4 to
 * 8), so that about half of the attacked states hold audit records, which a run needs to attack them.
 */
const PRELUDE_OPTIONS: CommandSequenceOptions = { outageWeight: 6 };

/** The follow-up: up to 6 items, whole outages included, so that merges and Conflicts often follow the attempts. */
const FOLLOW_UP_OPTIONS: CommandSequenceOptions = { maxLength: 6, outageWeight: 3 };

/**
 * A merge both engines complete at the end of every run. It reads both queues, both replicas, and
 * the audit log, whose length numbers the next record, so a change made through a snapshot to any
 * of them would show in its summary or in the snapshot it publishes.
 */
const CLOSING_MERGE: readonly EngineCommand[] = [
  { kind: 'restoreSignal', peer: 'device-a' },
  { kind: 'restoreSignal', peer: 'device-b' },
  { kind: 'triggerMergeRitual' },
  RELEASE_RITUAL,
];

/** A rejection as the two engines are compared: the error's name and message, and an engine error's code and field. */
function comparableError(error: unknown): unknown {
  if (error instanceof RevenantEngineError) {
    return { name: error.name, message: error.message, code: error.code, field: error.field };
  }
  if (error instanceof Error) return { name: error.name, message: error.message };
  return { thrown: fc.stringify(error) };
}

/** How a call ended, as the two engines are compared; a pending ritual's Promise is left out. */
function comparableOutcome(outcome: StepRecord['outcome']): unknown {
  switch (outcome.status) {
    case 'resolved':
      return { status: outcome.status, value: outcome.value };
    case 'rejected':
      return { status: outcome.status, error: comparableError(outcome.error) };
    case 'pending':
    case 'skipped':
      return { status: outcome.status };
  }
}

/** What a step shows, in a form toStrictEqual compares across two engines. */
function comparableStep(step: StepRecord): unknown {
  return {
    targetId: step.targetId,
    outcome: comparableOutcome(step.outcome),
    after: step.after,
    notifications: step.notifications,
    timeValues: step.timeValues,
  };
}

/** Runs one command on the attacked engine and then on its twin, and requires both steps to show the same. */
async function runOnBoth(
  attacked: Harness,
  twin: Harness,
  command: EngineCommand,
  coverage: ImmutabilityCoverage,
): Promise<void> {
  const actual = await attacked.run(command);
  const expected = await twin.run(command);
  expect(comparableStep(actual), `follow-up ${stepLabel(actual)}: the attacked engine, against its twin`).toStrictEqual(
    comparableStep(expected),
  );
  coverage.followUp.steps += 1;
  if (actual.kind === 'releaseRitual' && actual.outcome.status === 'resolved') coverage.followUp.merges += 1;
}

/**
 * The attempts left the engine's internal state as it was. A twin engine, built with the same
 * options and given the same commands but never attacked, holds the state the attacked engine
 * held before the attempts (identical inputs, Property 17). From there both engines run the
 * follow-up commands, release any ritual left waiting, and complete the closing merge, and every
 * step must show the same results, rejections, snapshots, listener calls, and Time_Source values.
 * The twin cannot share `harness.config`, whose Time_Source and ritual wait belong to the harness.
 */
async function followUpOnTwin(
  attacked: Harness,
  stateBefore: EngineSnapshot,
  followUp: readonly EngineCommand[],
  coverage: ImmutabilityCoverage,
): Promise<void> {
  const twin = createHarness();
  await twin.runAll(attacked.steps.map((step) => step.command));
  expect(twin.engine.getSnapshot(), 'the twin after the same commands, against the attacked state').toStrictEqual(
    stateBefore,
  );
  expect(twin.delay.pendingWaits(), 'the twin: ritual waits pending').toBe(attacked.delay.pendingWaits());
  for (const command of followUp) await runOnBoth(attacked, twin, command, coverage);
  while (attacked.delay.pendingWaits() > 0 || twin.delay.pendingWaits() > 0) {
    await runOnBoth(attacked, twin, RELEASE_RITUAL, coverage);
  }
  for (const command of CLOSING_MERGE) await runOnBoth(attacked, twin, command, coverage);
  expect(attacked.engine.getSnapshot(), 'the attacked engine at the end, against its twin').toStrictEqual(
    twin.engine.getSnapshot(),
  );
  expect(attacked.engine.getConflictAuditLog(), 'the audit log at the end, against the twin').toStrictEqual(
    twin.engine.getConflictAuditLog(),
  );
}

test('Property 10: consumers cannot change engine state through snapshots', async ({ annotate }) => {
  // Feature: revenant-foundation, Property 10: Consumers cannot change engine state through snapshots
  // **Validates: Requirements 22.5**
  const coverage = newImmutabilityCoverage();
  // A prelude with outages reaches In_Sync and Partitioned states, queued Pending_Ops, open rituals,
  // and a populated audit log, and the setup makes sure of one such state in three runs of four.
  // The attempts then hit every level of the current snapshot, the audit log, and an earlier
  // snapshot, and the follow-up on an untouched twin shows that the engine kept its state.
  await fc.assert(
    fc.asyncProperty(
      commandSequenceArb(PRELUDE_OPTIONS),
      attackSetupArb,
      fc.nat(),
      fc.array(changeAttemptArb, { minLength: 1, maxLength: MAX_ATTEMPTS, size: 'max' }),
      commandSequenceArb(FOLLOW_UP_OPTIONS),
      async (prelude, setup, heldPick, attempts, followUp) => {
        const harness = createHarness();
        const initial = harness.engine.getSnapshot();
        await harness.runAll(prelude);
        await reachAttackState(harness, setup);
        const stateBefore = attackSnapshots(harness, initial, heldPick, attempts, coverage);
        await followUpOnTwin(harness, stateBefore, followUp, coverage);
      },
    ),
    { numRuns: NUM_RUNS },
  );
  const tally = `coverage: ${JSON.stringify(coverage)}`;
  await annotate(tally);
  // Every attempt kind, every target level, every way of reaching a target, attempts that threw,
  // every engine mode, Partitioned states with Pending_Ops, states with audit records, and merges
  // after the attempts all occurred. No attempt completed silently: each would have failed its run.
  const counts = [
    ...Object.values(coverage.kinds),
    ...Object.values(coverage.levels),
    ...Object.values(coverage.sources),
    coverage.outcomes.threw,
    ...Object.values(coverage.states),
    coverage.partitionedWithPendingOps,
    coverage.withAuditRecords,
    coverage.followUp.merges,
  ];
  expect(Math.min(...counts), tally).toBeGreaterThan(0);
  expect(coverage.outcomes.silent, tally).toBe(0);
});
